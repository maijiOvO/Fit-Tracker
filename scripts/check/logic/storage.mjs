/** 本机存储与同步的判断：库读写失败、丢失标记、合并变没变、备份解析、默认单位、推送失败提示 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';

// ── 落盘失败要看得见（审查 E4 / F2）：db 写路径自己重试一次，仍失败派发事件；之后任意一次写成功复位 ──────
await t('db 写入：rawPut 抛错先重试一次；两次都失败派发 db-write-failed 并照样 reject；之后写成功派发一次 db-write-ok，再成功不重复派发', async () => {
  const events = [];
  globalThis.window = new EventTarget();
  for (const e of ['fitlog:db-write-failed', 'fitlog:db-write-ok']) window.addEventListener(e, () => events.push(e));
  const d = new L.FitLogDB();
  let failures = 1;
  d.rawPut = async () => {
    if (failures-- > 0) throw new Error('QuotaExceededError');
  };
  await d.save('workouts', { id: 'w1' }); // 第一次失败、重试成功：不算失败
  assert.deepEqual(events, []);
  failures = 2;
  await assert.rejects(d.save('workouts', { id: 'w1' }));
  assert.deepEqual(events, ['fitlog:db-write-failed']);
  failures = 2;
  await assert.rejects(d.save('workouts', { id: 'w1' })); // 连着失败：不再派发（只提示一次）
  assert.deepEqual(events, ['fitlog:db-write-failed']);
  await d.save('workouts', { id: 'w1' });
  await d.save('workouts', { id: 'w2' });
  assert.deepEqual(events, ['fitlog:db-write-failed', 'fitlog:db-write-ok']);
  assert.equal(L.dbWriteFailing(), false, '晚挂载的组件靠 getter 读当前状态');
  delete globalThis.window;
});

// ── 本机库读不出 / 被清空要看得见（上架审查 C14 / C12）──────────────────
/** 假 indexedDB：open 的行为由 mode 定；store 只有 getAll */
function fakeIdb(mode, { oldVersion = 8 } = {}) {
  const store = { getAll: () => { const r = {}; setTimeout(() => { r.result = []; r.onsuccess?.(); }); return r; } };
  const db = { version: 8, objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => store }), close() {} };
  return {
    open: () => {
      const req = {};
      setTimeout(() => {
        if (mode === 'error') { req.error = new DOMException('backing store', 'UnknownError'); req.onerror?.(); }
        else if (mode === 'ok') {
          if (oldVersion === 0) req.onupgradeneeded?.({ oldVersion: 0, target: { result: db } });
          req.result = db;
          req.onsuccess?.({ target: { result: db } });
        }
        // 'hang'：永不回调
      });
      return req;
    },
  };
}

await t('读库：开库报错时读 reject、只派发一次 db-read-failed，getter 跟着翻转；之后读成功派发 db-read-ok', async () => {
  const events = [];
  globalThis.window = new EventTarget();
  for (const e of ['fitlog:db-read-failed', 'fitlog:db-read-ok']) window.addEventListener(e, () => events.push(e));
  globalThis.indexedDB = fakeIdb('error');
  const d = new L.FitLogDB();
  await assert.rejects(d.getAll('workouts'));
  await assert.rejects(d.getAll('workouts'));
  assert.deepEqual(events, ['fitlog:db-read-failed']);
  assert.equal(L.dbReadFailing(), true);
  globalThis.indexedDB = fakeIdb('ok');
  assert.deepEqual(await d.getAll('workouts'), []);
  assert.deepEqual(events, ['fitlog:db-read-failed', 'fitlog:db-read-ok']);
  assert.equal(L.dbReadFailing(), false);
  delete globalThis.window;
  delete globalThis.indexedDB;
});

await t('开库挂住：超时后读以 TimeoutError reject，下一次读重新开库（不卡在同一个 open 上）', async () => {
  globalThis.window = new EventTarget();
  const realTimeout = globalThis.setTimeout;
  let opens = 0;
  const idb = fakeIdb('hang');
  globalThis.indexedDB = { open: (...a) => { opens++; return idb.open(...a); } };
  // 计时器立即到点（只缩短超时，fake 自己的回调照常）
  globalThis.setTimeout = (fn, ms, ...rest) => realTimeout(fn, ms >= 1000 ? 0 : ms, ...rest);
  try {
    const d = new L.FitLogDB();
    await assert.rejects(d.getAll('workouts'), e => e?.name === 'TimeoutError');
    await assert.rejects(d.getAll('workouts'), e => e?.name === 'TimeoutError');
    assert.equal(opens, 2);
  } finally {
    globalThis.setTimeout = realTimeout;
    delete globalThis.window;
    delete globalThis.indexedDB;
  }
});

await t('库是这次新建的（被系统清掉 / 数据损坏重建）而本机记着有训练：记下丢失标记；新装、重置过（水位 0）、正常升级都不记', async () => {
  globalThis.window = new EventTarget();
  const lost = [];
  window.addEventListener('fitlog:local-loss', () => lost.push(1));
  const run = async (watermark, oldVersion) => {
    localStorage.clear();
    if (watermark != null) L.storage.setItem('fitlog_local_workouts', String(watermark));
    globalThis.indexedDB = fakeIdb('ok', { oldVersion });
    await new L.FitLogDB().getAll('workouts');
    return L.LC.readLocalLoss();
  };
  try {
    assert.equal((await run(5, 0))?.expected, 5);
    assert.equal(lost.length, 1);
    assert.equal(await run(null, 0), null, '新装');
    assert.equal(await run(0, 0), null, '重置过');
    assert.equal(await run(5, 8), null, '正常打开');
  } finally {
    localStorage.clear();
    delete globalThis.window;
    delete globalThis.indexedDB;
  }
});

// ── 拉取合并有没有改动本机（审查 E7 / D9）：判错成「没变」远端改动落不了地，判错成「变了」撤销历史白丢 ──
t('拉取合并：本机已含远端一切判「没变」；远端多一行 / 新一版 / 墓碑 / 首选项更新判「变了」；合并本身不写本机', () => {
  const w = (id, updatedAt = '2026-10-01T00:00:00.000Z', title = id) => ({ id, date: updatedAt, updatedAt, title, exercises: [] });
  // 本机首选项的形状照 readPrefsFromLocalStorage：每个键都在
  const P = {
    customTags: [], customExercises: [], exerciseNotes: { a: 'x' }, starredExercises: { s: true }, exerciseMetricConfigs: {}, tagRenameOverrides: {}, exerciseOverrides: {},
    starredLastUpdateMs: 100, metricsLastUpdateMs: 100, prefsLastUpdateMs: 100, lang: undefined, unit: 'kg', avatarDataUrl: null,
    appPrefs: { gyms: { A: {} }, unit: 'kg' }, appPrefsUpdatedMs: 100,
  };
  const snap = (workouts, tombstones = {}, prefs = P) => ({
    schemaVersion: 2, workouts, goals: [], weightLogs: [], customMetrics: [], prs: [], customExerciseDefsFromDb: [], scheduledWorkouts: [],
    prefs, tombstones,
  });
  const changed = (local, remote) => L.FR.mergeChangesLocal(local, L.FR.mergeLocalWithRemote(local, remote));
  localStorage.removeItem('fitlog_tombstones');
  const local = snap([w('a'), w('b'), w('c')], { workouts: ['gone'] });
  // 远端是本机的旧子集；首选项内容相同、键顺序不同、头像缺省 vs null
  assert.equal(changed(local, snap([w('a'), w('b')], {}, { appPrefsUpdatedMs: 100, appPrefs: { unit: 'kg', gyms: { A: {} } }, exerciseNotes: { a: 'x' }, prefsLastUpdateMs: 50 })), false);
  assert.equal(changed(local, snap([w('a'), w('b'), w('c'), w('d')])), true, 'remote row');
  assert.equal(changed(local, snap([w('a', '2026-10-02T00:00:00.000Z', '改过')])), true, 'newer remote version');
  assert.equal(changed(local, snap([], { workouts: ['a'] })), true, 'remote tombstone hides a local row');
  assert.equal(changed(local, snap([], { goals: ['g_x'] })), true, 'tombstone set grows');
  assert.equal(changed(local, snap([], {}, { ...P, prefsLastUpdateMs: 200, exerciseNotes: { a: 'y' } })), true, 'newer remote prefs');
  assert.equal(changed(local, snap([], {}, { ...P, appPrefs: { gyms: { A: {}, B: {} }, unit: 'kg' }, appPrefsUpdatedMs: 50 })), true, 'older remote still adds a gym');
  assert.equal(localStorage.getItem('fitlog_tombstones'), null, 'mergeLocalWithRemote must not write tombstones itself');
});

// ── 备份文件版本（审查 E10）：更新版本 App 写的备份不能被半懂地接受 ──
t('备份解析：formatVersion / schemaVersion 比本版新的拒绝（newer-version）；本版和缺 schemaVersion 的照收', () => {
  const file = (fv, sv) => JSON.stringify({ app: 'Fit Tracker', formatVersion: fv, exportedAt: 'x', snapshot: { ...(sv == null ? {} : { schemaVersion: sv }), workouts: [] } });
  assert.equal(L.FB.parseBackupFile(file(2, 2)).legacy, false);
  assert.equal(L.FB.parseBackupFile(file(2, null)).legacy, false);
  assert.throws(() => L.FB.parseBackupFile(file(3, 2)), e => e instanceof L.FB.BackupParseError && e.message === 'newer-version');
  assert.throws(() => L.FB.parseBackupFile(file(2, 3)), e => e instanceof L.FB.BackupParseError && e.message === 'newer-version');
});

// ── 恢复的入口逐行规整（上架审查 C08 / i18n-settings#1）：坏行进了库，App 每次启动都停在错误页 ──
const v2File = snapshot => JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: '2026-11-20T10:00:00.000Z', snapshot });
t('备份解析：坏行逐行规整或跳过，组 id 补得确定，单位语言只认合法值，跳过几条如实报', () => {
  const snap = {
    schemaVersion: 2,
    workouts: [
      { id: 'w1', date: '2026-11-01T10:00:00.000Z', title: 'ok', exercises: [{ id: 'e1', name: '深蹲', sets: [{ id: 's1', weight: 60, reps: 5 }] }] },
      { id: 'w2', date: '2026-11-02T10:00:00.000Z', title: 'a', exercises: null },
      { id: 'w3', date: '2026-11-03T10:00:00.000Z', title: 'b' },
      {
        id: 'w4', date: '2026-11-04T10:00:00.000Z', title: 'c',
        exercises: [
          { id: 'e4a', name: 5, sets: [null, { weight: '60', reps: 'x', subSets: [null, { weight: 10 }] }] },
          { id: 'e4b', sets: [] },
          { id: 'e4c', name: '卧推', sets: { a: 1 } },
        ],
      },
      { id: 'w5', date: 'not-a-date', exercises: [] },
      { id: 'w6', date: '', exercises: [] },
      { date: '2026-11-05T10:00:00.000Z', exercises: [] },
      null,
    ],
    goals: [], prs: [], scheduledWorkouts: [], customExerciseDefsFromDb: [],
    weightLogs: [{ id: 'b1', date: '2026-11-01T00:00:00.000Z', weight: 70, unit: 'LB' }, { id: 'b2', date: '2026-11-01T00:00:00.000Z' }],
    customMetrics: [{ id: 'm1', name: '腰围', value: null, unit: 'cm', date: '2026-11-01T00:00:00.000Z' }],
    prefs: { customTags: { a: 1 }, customExercises: [{ id: 'd1', name: { cn: '自建', en: '' } }, { id: 'd2' }], unit: 'lb', lang: 'EN', appPrefs: { unit: 'LBS', lang: 'fr' } },
  };
  const p = L.FB.parseBackupFile(v2File(snap));
  const s = p.snapshot;
  assert.deepEqual(s.workouts.map(w => w.id), ['w1', 'w2', 'w3', 'w4']);
  for (const w of s.workouts) {
    assert.ok(Array.isArray(w.exercises), w.id);
    for (const ex of w.exercises) for (const set of ex.sets) assert.equal(typeof set.id, 'string');
  }
  const w4 = s.workouts[3];
  assert.deepEqual(w4.exercises.map(e => e.name), ['5', '卧推']);
  assert.deepEqual(w4.exercises[0].sets, [{ id: 'e4a_s1', weight: 60, subSets: [{ id: 'e4a_s1_d1', weight: 10 }] }]);
  assert.deepEqual(w4.exercises[1].sets, []);
  assert.deepEqual(L.FB.parseBackupFile(v2File(snap)).snapshot.workouts, s.workouts, '同一份文件解析两遍，补的 id 一样（合并时不出重复）');
  assert.deepEqual(s.weightLogs.map(b => b.id), ['b1']);
  assert.deepEqual(s.customMetrics, []);
  assert.deepEqual(s.prefs.customTags, []);
  assert.deepEqual(s.prefs.customExercises.map(d => d.name), [{ cn: '自建', en: '自建' }]);
  assert.equal(s.prefs.unit, 'lbs');
  assert.equal(s.prefs.lang, 'en');
  assert.deepEqual(s.prefs.appPrefs, { unit: 'lbs' });
  // 跳过：w5、w6、没 id 的、null（4）+ 没名字的动作（1）+ b2、m1（2）+ d2（1）
  assert.equal(p.skipped, 8);
  assert.equal(p.counts.workouts, 4);
});

t('力竭标记不记了：旧备份、远端和本机旧记录进门时丢掉组上的 toFailure，别的键原样；没有这个键的行回原对象', () => {
  // 防的错：只在一处入口丢，另一处（恢复备份 / 另一台旧版设备推上来的快照）又把它带回库里，下次导出、同步接着传
  const set = extra => ({ id: 's', weight: 60, reps: 5, plateUnit: 'kg', ...extra });
  const w = (id, extra) => ({ id, date: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z', title: 't', exercises: [{ id: 'e', name: '深蹲', sets: [set(extra), set({ id: 's2' })] }] });
  const snap = ws => ({ schemaVersion: 2, clientExportedAt: 'x', workouts: ws, goals: [], weightLogs: [], customMetrics: [], prs: [], scheduledWorkouts: [], customExerciseDefsFromDb: [], prefs: L.PREFS_SENTINEL, tombstones: {} });
  const old = w('a', { toFailure: true });
  const clean = w('b', {});
  assert.deepEqual(L.FB.parseBackupFile(v2File(snap([old]))).snapshot.workouts[0].exercises[0].sets, [set({}), set({ id: 's2' })]);
  const merged = L.FR.mergeLocalWithRemote(snap([old, clean]), snap([w('c', { toFailure: false })]));
  assert.ok(merged.workouts.every(x => x.exercises[0].sets.every(st => !('toFailure' in st))));
  assert.equal(merged.workouts.length, 3);
  assert.equal(merged.workouts.find(x => x.id === 'b'), clean);
});

t('备份解析：合法的完整快照原样通过（展开后只覆盖个别键，不按白名单重拼；未知字段留着），一条不跳', () => {
  const w = {
    id: 'w', date: '2026-11-01T10:00:00.000Z', title: 't', gym: 'G', focusPart: 'x', fromSchedule: { scheduleId: 'p' }, extra: 1,
    exercises: [{
      id: 'e', name: '深蹲', variantId: 'v', altGroup: 'g', exerciseTime: '2026-11-01T10:00:00.000Z',
      sets: [{ id: 's', weight: 60, reps: 5, plateUnit: 'kg', subSets: [{ id: 'd', weight: 50, reps: 3 }] }],
    }],
  };
  const snap = {
    schemaVersion: 2, clientExportedAt: 'x', topUnknown: { a: 1 }, workouts: [w], goals: [{ id: 'g1', type: 'weight', title: 'x', targetValue: 75, unit: 'kg', startDate: '2026-11-01T00:00:00.000Z', extra: 1 }],
    weightLogs: [{ id: 'b', weight: 70, date: '2026-11-01T00:00:00.000Z', unit: 'kg' }],
    customMetrics: [{ id: 'm', name: '腰围', value: 80, unit: 'cm', date: '2026-11-01T00:00:00.000Z' }],
    prs: [{ id: 'pr' }], scheduledWorkouts: [{ id: 'sc', exercises: [], bodyParts: [] }], customExerciseDefsFromDb: [],
    prefs: L.PREFS_SENTINEL, tombstones: { workouts: ['old'] },
  };
  const p = L.FB.parseBackupFile(v2File(snap));
  assert.deepEqual(p.snapshot, snap);
  assert.equal(p.skipped, 0);
  assert.equal(p.exportedAt, '2026-11-20T10:00:00.000Z');
});

t('备份解析：旧格式要带本 App 的标记（改名前导出的 FitLog AI 也认），单位归一', () => {
  const legacy = app => JSON.stringify({ ...(app ? { app } : {}), exportDate: 'x', data: { workouts: [] }, settings: { unit: 'LB', language: 'cn' } });
  assert.throws(() => L.FB.parseBackupFile(legacy(null)), e => e instanceof L.FB.BackupParseError && e.message === 'not-a-backup');
  assert.equal(L.FB.parseBackupFile(legacy('FitLog AI')).legacy, true);
  const p = L.FB.parseBackupFile(legacy('Fit Tracker'));
  assert.equal(p.snapshot.prefs.unit, 'lbs');
  assert.equal(p.snapshot.prefs.appPrefs.unit, 'lbs');
});

t('单位、语言只认合法值：存储里已有的坏值读出来自愈，写首选项时认不出的不写；兜底页和首帧用同一个语言判断', () => {
  assert.equal(L.AP.unitOf('LB'), 'lbs');
  assert.equal(L.AP.unitOf('kgs'), 'kg');
  assert.equal(L.AP.unitOf('stone'), undefined);
  assert.equal(L.AP.langOf('EN'), 'en');
  assert.equal(L.AP.langOf('zh-CN'), 'cn');
  assert.equal(L.AP.langOf('fr'), undefined);
  localStorage.clear();
  L.storage.setItem('fitlog_unit', 'lb');
  L.storage.setItem('fitlog_lang', 'fr');
  const r = L.FR.readPrefsFromLocalStorage();
  assert.equal(r.unit, 'lbs');
  assert.equal(r.lang, undefined);
  assert.equal(L.AP.resolveLang(), 'cn', '存的语言认不出：按默认（自用版中文）');
  L.storage.setItem('fitlog_lang', 'EN');
  assert.equal(L.AP.resolveLang(), 'en');
  L.storage.setItem('fitlog_lang', 'cn');
  L.FR.writePrefsToLocalStorage({ ...L.PREFS_SENTINEL, unit: 'LBS', lang: 'fr' });
  assert.equal(L.storage.getItem('fitlog_unit'), 'lbs');
  assert.equal(L.storage.getItem('fitlog_lang'), 'cn', '认不出的语言不写，沿用当前值');
  localStorage.clear();
});

t('默认单位（G-04）：存过的照用；单机发行版第一次打开看系统地区，用磅的给磅；推断值不写回', () => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const lang = l => Object.defineProperty(globalThis, 'navigator', { value: { language: l }, configurable: true });
  localStorage.clear();
  try {
    globalThis.__logicEnv.VITE_FITLOG_SOLO = 'true';
    for (const [l, want] of [['en-US', 'lbs'], ['es-US', 'lbs'], ['en-LR', 'lbs'], ['my-MM', 'lbs'], ['en-GB', 'kg'], ['zh-CN', 'kg'], ['en', 'kg'], ['', 'kg']]) {
      lang(l);
      assert.equal(L.AP.resolveUnit(), want, `solo、没存过、${l || '没有地区'}`);
    }
    lang('en-US');
    L.AP.resolveUnit();
    assert.equal(L.storage.getItem('fitlog_unit'), null, '推断的不写回存储');
    L.storage.setItem('fitlog_unit', 'kg');
    assert.equal(L.AP.resolveUnit(), 'kg', '存过就用存的');
    localStorage.clear();
    delete globalThis.__logicEnv.VITE_FITLOG_SOLO;
    assert.equal(L.AP.resolveUnit(), 'kg', '不是单机发行版：公斤');
  } finally {
    delete globalThis.__logicEnv.VITE_FITLOG_SOLO;
    Object.defineProperty(globalThis, 'navigator', nav);
    localStorage.clear();
  }
});

t('默认距离单位和每周起始日：单机版没存过看系统地区，两张地区表和重量的不同；存过照用；推断值不写回', () => {
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const lang = l => Object.defineProperty(globalThis, 'navigator', { value: { language: l }, configurable: true });
  const pick = p => {
    const r = L.AP.resolveAppPrefs(p);
    return [r.distUnit, r.weekStart];
  };
  localStorage.clear();
  try {
    globalThis.__logicEnv.VITE_FITLOG_SOLO = 'true';
    for (const [l, want] of [['en-US', ['mi', 'sun']], ['en-GB', ['mi', 'mon']], ['en-CA', ['km', 'sun']], ['ja-JP', ['km', 'sun']], ['zh-Hant-TW', ['km', 'sun']], ['my-MM', ['km', 'mon']], ['zh-CN', ['km', 'mon']], ['de-DE', ['km', 'mon']], ['en', ['km', 'mon']], ['', ['km', 'mon']]]) {
      lang(l);
      assert.deepEqual(pick(undefined), want, `solo、没存过、${l || '没有地区'}`);
    }
    lang('en-US');
    assert.deepEqual(pick({ distUnit: 'km', weekStart: 'mon' }), ['km', 'mon'], '存过就用存的');
    L.AP.invalidateAppPrefsCache();
    assert.equal(L.AP.appPrefsNow().distUnit, 'mi');
    assert.equal(L.storage.getItem('fitlog_app_prefs'), null, '推断的不写回存储');
    delete globalThis.__logicEnv.VITE_FITLOG_SOLO;
    assert.deepEqual(pick(undefined), ['km', 'mon'], '自用版不推断');
  } finally {
    delete globalThis.__logicEnv.VITE_FITLOG_SOLO;
    Object.defineProperty(globalThis, 'navigator', nav);
    localStorage.clear();
    L.AP.invalidateAppPrefsCache();
  }
});

// ── 后台推送失败的提示（审查 E1）：没网时一次离线期间只报一次，推上去之后再失败才再报；配置错误每次都报 ──
t('推送失败提示：网络类失败在推成功前只报一次；403 / 409 / env-guard 每次都报', () => {
  const R = L.FS.shouldAnnouncePushFailure;
  L.FS.notePushSucceeded();
  assert.equal(R('unreachable'), true);
  assert.equal(R('unreachable'), false);
  assert.equal(R('http'), false);
  assert.equal(R('forbidden-endpoint'), true);
  assert.equal(R('env-mismatch'), true);
  assert.equal(R('env-guard'), true);
  L.FS.notePushSucceeded();
  assert.equal(R('http'), true);
});

// ── 重置确认词 ──────────────────────────────
// 防 M-07：确认词在两处各自严格比对，手机键盘自动大写 / 末尾带空格就点不了确认，说明里写的「RESET」「重置」又让人以为打对了
t('重置确认词：trim 后不分大小写；少一个字母、别的词不过', () => {
  const ok = (s, lang) => L.resetWordOk(s, lang);
  for (const s of ['RESET', 'reset', 'Reset', ' RESET ', 'rEsEt\n']) assert.ok(ok(s, L.Language.EN), JSON.stringify(s));
  for (const s of ['重置', ' 重置', '重置 ']) assert.ok(ok(s, L.Language.CN), JSON.stringify(s));
  for (const s of ['rese', 'resets', '', 'RE SET']) assert.ok(!ok(s, L.Language.EN), JSON.stringify(s));
  for (const s of ['重', '重置了', '']) assert.ok(!ok(s, L.Language.CN), JSON.stringify(s));
  assert.ok(!ok('重置', L.Language.EN) && !ok('reset', L.Language.CN), '各用各的词');
});
