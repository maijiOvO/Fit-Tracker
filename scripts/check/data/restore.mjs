/** 恢复、合并、重置：回滚副本、被杀后续写、单机版语义、归并同名动作、首选项写满 */
import assert from 'node:assert/strict';
import { mem, t } from '../harness.mjs';
import { D, R, S, idb } from './_env.mjs';
import { DAY, FOLDER, SEED, W, def, ids, iso, mat, seedDb, seedWorkout, srow, strongOf, useMockFolder } from './_fixtures.mjs';

// ── 本机训练数的水位跟着整份改写走（上架审查 C12）──────────────────────
await t('水位：恢复 / 合并 / 重置 / 撤销之后跟着新内容走，丢失标记随恢复成功清掉（不然那次重载会被当成库被清空）', async () => {
  for (const w of SEED) await D.db.save('workouts', w);
  D.LC.recordLocalWorkouts(SEED.length);
  D.storage.setItem('fitlog_local_loss', JSON.stringify({ expected: 4, at: iso(0) }));
  const two = JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(0), snapshot: { schemaVersion: 2, workouts: SEED.slice(0, 2), prefs: {} } });
  await D.applyBackup(D.parseBackupFile(two));
  assert.equal(D.storage.getItem('fitlog_local_workouts'), '2');
  assert.equal(D.LC.readLocalLoss(), null);
  await D.resetAccount();
  assert.equal(D.storage.getItem('fitlog_local_workouts'), '0');
  await D.rollbackImport();
  assert.equal(D.storage.getItem('fitlog_local_workouts'), '2');
});

// ── 合并式恢复 ───────────────────────────────────────────────────────
await t('合并恢复：本机删过的（墓碑）不被旧备份捞回来，本机新练的留着', () => {
  const snap = (workouts, tombstones) => ({
    schemaVersion: 2, workouts, goals: [], weightLogs: [], customMetrics: [], prs: [], customExerciseDefsFromDb: [], scheduledWorkouts: [],
    prefs: {}, tombstones,
  });
  const local = snap([...SEED.filter(w => w.id !== 'seed_del'), seedWorkout('local_new', 0, 'E2E 新练的', '杠铃推举', [[50, 5]])], { workouts: ['seed_del'] });
  const backup = snap(SEED, {});
  const ids = D.mergeLocalWithRemote(local, backup).workouts.map(w => w.id).sort();
  assert.deepEqual(ids, ['local_new', 'seed_a', 'seed_b', 'seed_c']);
});

// 防 C79 整项删除漏写墓碑：personal 下次拉取会把服务器上那几条原样合并回来；也防按大小写一起删掉另一项
await t('身体指标整项删除：只删同名的几条、每条记墓碑，服务器那份合并回来也不复活', async () => {
  const m = (id, name, value) => ({ id, userId: 'u', name, value, unit: 'cm', date: '2026-11-01T08:00:00.000Z', updatedAt: '2026-11-01T08:00:00.000Z' });
  const rows = [m('a', 'Waist', 80), m('b', 'Waist', 79), m('c', 'waist', 81), m('d', '腰围', 78)];
  for (const r of rows) await R.db.save('custom_metrics', r);
  await R.deleteMetric(rows, 'Waist');
  assert.deepEqual((await R.db.getAll('custom_metrics')).map(r => r.id).sort(), ['c', 'd']);
  assert.deepEqual([...(R.T.readTombstones().customMetrics ?? [])].sort(), ['a', 'b']);
  const snap = (customMetrics, tombstones) => ({
    schemaVersion: 2, workouts: [], goals: [], weightLogs: [], customMetrics, prs: [], customExerciseDefsFromDb: [], scheduledWorkouts: [],
    prefs: {}, tombstones,
  });
  const merged = R.mergeLocalWithRemote(snap(await R.db.getAll('custom_metrics'), R.T.readTombstones()), snap(rows, {}));
  assert.deepEqual(merged.customMetrics.map(r => r.id).sort(), ['c', 'd']);
});

const PREFS = (ts, extra = {}) => ({
  customTags: [], customExercises: [], exerciseNotes: {}, starredExercises: {}, exerciseMetricConfigs: {},
  tagRenameOverrides: {}, exerciseOverrides: {}, starredLastUpdateMs: ts, metricsLastUpdateMs: ts, prefsLastUpdateMs: ts,
  avatarDataUrl: null, appPrefsUpdatedMs: ts, ...extra,
});
const tag = (id, name) => ({ id, name, category: 'equipment' });
const snapP = (prefs, workouts = []) => ({
  schemaVersion: 2, workouts, goals: [], weightLogs: [], customMetrics: [], prs: [], customExerciseDefsFromDb: [], scheduledWorkouts: [],
  prefs, tombstones: {},
});
// 本机较新（200）：有自己的标签 / 动作 / 备注 / 馆，本机馆卧推的选台清成了墓碑 ''；备份较旧（100）各有各的
const LOCAL_P = PREFS(200, {
  customTags: [tag('t_local', '本机标签'), tag('t_both', '本机改的名')],
  customExercises: [def('x_local', '本机动作')],
  exerciseNotes: { 卧推: '本机备注' },
  tagRenameOverrides: { a: '本机改名' },
  appPrefs: { unit: 'kg', gyms: { 本机馆: { unit: 'kg' } }, gymRigPick: { '本机馆|bench|': '' }, gymOverrides: { '本机馆|bench|': { step: 2.5 } } },
});
const BACKUP_P = PREFS(100, {
  customTags: [tag('t_both', '备份的旧名'), tag('t_backup', '备份标签')],
  customExercises: [def('x_backup', '备份动作')],
  exerciseNotes: { 卧推: '备份旧备注', 深蹲: '备份备注' },
  tagRenameOverrides: { b: '备份改名' },
  appPrefs: { unit: 'lbs', gyms: { 备份馆: { unit: 'lbs' } }, gymRigPick: { '本机馆|bench|': 'rig_old' }, gymOverrides: { '备份馆|squat|': { step: 5 } } },
});

await t('合并恢复（备份）：首选项两边独有的标签 / 动作 / 备注 / 馆都留；同 id / 同键取较新那边；较新的墓碑不被旧备份捞回', async () => {
  // 走真的 mergeBackup：本机写进 localStorage，备份走解析，合并后读回
  D.writePrefsToLocalStorage(LOCAL_P);
  const file = JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(5), snapshot: snapP(BACKUP_P) });
  await D.mergeBackup(D.parseBackupFile(file));
  const m = D.readPrefsFromLocalStorage();
  assert.deepEqual(m.customTags.map(x => `${x.id}:${x.name}`).sort(), ['t_backup:备份标签', 't_both:本机改的名', 't_local:本机标签']);
  assert.deepEqual(m.customExercises.map(x => x.id).sort(), ['x_backup', 'x_local']);
  assert.deepEqual(m.exerciseNotes, { 卧推: '本机备注', 深蹲: '备份备注' });
  assert.deepEqual(m.tagRenameOverrides, { a: '本机改名', b: '备份改名' });
  assert.deepEqual(Object.keys(m.appPrefs.gyms).sort(), ['备份馆', '本机馆']);
  assert.equal(m.appPrefs.gymRigPick['本机馆|bench|'], '', '本机较新的墓碑（回到默认）不能被备份里的旧选台捞回');
  assert.deepEqual(Object.keys(m.appPrefs.gymOverrides).sort(), ['备份馆|squat|', '本机馆|bench|']);
  assert.equal(m.unit, 'kg', '单值照旧取较新的一边');
});

await t('合并恢复（备份）：备份那边较新时，同键冲突以备份为准，本机独有的照样留', () => {
  const m = D.mergeLocalWithRemote(snapP(LOCAL_P), snapP({ ...BACKUP_P, prefsLastUpdateMs: 300, appPrefsUpdatedMs: 300 }), { unionPrefs: true }).prefs;
  assert.deepEqual(m.exerciseNotes, { 卧推: '备份旧备注', 深蹲: '备份备注' });
  assert.equal(m.customTags.find(x => x.id === 't_both').name, '备份的旧名');
  assert.ok(m.customTags.some(x => x.id === 't_local'));
  assert.equal(m.appPrefs.gymRigPick['本机馆|bench|'], 'rig_old');
  assert.deepEqual(Object.keys(m.appPrefs.gymOverrides).sort(), ['备份馆|squat|', '本机馆|bench|']);
});

await t('合并恢复（备份）：本机从没打过时间戳（新装）时，本机没有头像不算删掉，用备份里的那张', () => {
  const m = D.mergeLocalWithRemote(snapP(PREFS(0)), snapP(PREFS(0, { avatarDataUrl: 'data:image/png;base64,AA' })), { unionPrefs: true }).prefs;
  assert.equal(m.avatarDataUrl, 'data:image/png;base64,AA');
});

await t('服务端同步（不带 unionPrefs）：首选项仍整块取较新的一边 —— 旧的一边独有的标签 / 备注 / 一档不并进来', () => {
  const m = D.mergeLocalWithRemote(snapP(LOCAL_P), snapP(BACKUP_P)).prefs;
  assert.deepEqual(m.customTags.map(x => x.id), ['t_local', 't_both']);
  assert.deepEqual(m.exerciseNotes, { 卧推: '本机备注' });
  assert.deepEqual(m.tagRenameOverrides, { a: '本机改名' });
  assert.deepEqual(Object.keys(m.appPrefs.gymOverrides), ['本机馆|bench|']);
});

// ── 重置账户 ─────────────────────────────────────────────────────────
await t('重置：先存回滚槽（重置前的样子），清空并给每条记墓碑；撤销把训练带回来、墓碑摘掉、以本机为准推送', async () => {
  for (const w of SEED) await D.db.save('workouts', w);
  D.writePrefsToLocalStorage(LOCAL_P);
  await D.resetAccount();
  assert.equal((await D.db.getAll('workouts')).length, 0);
  const after = await D.collectLocalSnapshot();
  assert.deepEqual([...after.tombstones.workouts].sort(), SEED.map(w => w.id).sort());
  assert.deepEqual(after.prefs.customTags, []);
  assert.equal((await D.readRollback())?.workouts, SEED.length, '重置前的样子要在回滚槽里');

  await D.rollbackImport();
  assert.deepEqual((await D.db.getAll('workouts')).map(w => w.id).sort(), SEED.map(w => w.id).sort());
  const back = await D.collectLocalSnapshot();
  assert.deepEqual(back.tombstones.workouts ?? [], [], '撤销回来的训练还挂着墓碑，下次合并会被服务器那份墓碑再删一次');
  assert.ok(D.isLocalAuthoritative(), '撤销后要以本机为准推（先推不拉），不然启动拉取把服务器上的墓碑并回来');
  assert.ok(back.prefs.customTags.some(x => x.id === 't_local'));
  assert.equal(await D.readRollback(), null, '回滚槽用掉即清空');
});

/** 换掉内存库的 replaceStores（第 i 次调用由 impl(i, 原方法, ...参数) 决定），fn 跑完换回 */
const withReplace = async (M, impl, fn) => {
  const orig = M.db.replaceStores;
  let i = 0;
  M.db.replaceStores = (...a) => impl(i++, (...b) => orig.apply(M.db, b), ...a);
  try {
    return await fn();
  } finally {
    M.db.replaceStores = orig;
  }
};
/** 快照里比得上的部分（导出时刻每次不同） */
const state = async M => {
  const { clientExportedAt, ...rest } = await M.collectLocalSnapshot();
  return { ...rest, backups: await M.db.getAll('backups') };
};

await t('重置：回滚槽和清空同一个事务，存不进去（配额满）就中止，数据和首选项一条不动', async () => {
  for (const w of SEED) await D.db.save('workouts', w);
  D.writePrefsToLocalStorage(LOCAL_P);
  const before = await state(D);
  await withReplace(D, async () => { throw new Error('quota'); }, () => assert.rejects(D.resetAccount(), e => /quota/.test(e.message) && e.rolledBack === true));
  assert.deepEqual(await state(D), before);
});

// ── 回滚副本不被失败冲掉（上架审查 C54）──────────────────────────────
const backupOf = workouts => JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(0), snapshot: { schemaVersion: 2, workouts, goals: [], weightLogs: [], customMetrics: [], prs: [], scheduledWorkouts: [], customExerciseDefsFromDb: [], prefs: {} } });

await t('恢复失败、已自动换回（提示「数据未改动」）：上一份回滚副本原样留着，撤销还能回到重置之前', async () => {
  await seedDb();
  await D.resetAccount();
  const before = await D.readRollback();
  await withReplace(D, async (i, orig, ...a) => { if (i === 0) throw new Error('quota'); return orig(...a); },
    () => assert.rejects(D.applyBackup(D.parseBackupFile(backupOf(SEED.slice(0, 1)))), e => e.rolledBack === true));
  const after = await D.readRollback();
  assert.equal(after?.workouts, SEED.length, '副本被这次失败的恢复换掉了');
  assert.equal(after.createdAt, before.createdAt);
  assert.equal((await D.db.getAll('workouts')).length, 0);
});

await t('库提交了、写首选项抛错、换回也失败：留新副本（本次操作之前的样子），撤销能回去', async () => {
  await seedDb();
  await D.resetAccount();
  // 第一次（这次恢复）写成后抛「首选项没写成」；第二次（换回去）配额满
  await withReplace(D, async (i, orig, ...a) => {
    if (i > 0) throw new Error('quota');
    await orig(...a);
    throw new D.PrefsWriteError(new Error('ls'));
  }, () => assert.rejects(D.applyBackup(D.parseBackupFile(backupOf(SEED.slice(0, 1)))), e => e.rolledBack === false));
  assert.equal((await D.readRollback())?.workouts, 0);
  await D.rollbackImport();
  assert.equal((await D.db.getAll('workouts')).length, 0);
});

await t('写到一半被杀（C60）：库那一步没提交，7 张表、首选项、墓碑、回滚槽和写之前一模一样', async () => {
  for (const w of SEED) await S.db.save('workouts', w);
  S.writePrefsToLocalStorage(LOCAL_P);
  S.writeTombstones({ workouts: ['gone'] });
  const before = await state(S);
  await withReplace(S, () => new Promise(() => {}), async () => {
    void S.applyBackup(S.parseBackupFile(backupOf(SEED.slice(0, 1))));
    for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
  });
  assert.deepEqual(await state(S), before);
});

await t('写到一半被杀（C60）：库已提交、首选项没写完 —— 启动时照标记行补写，下次启动删掉标记行', async () => {
  S.writePrefsToLocalStorage(LOCAL_P);
  const pending = { id: 'overwrite-pending', token: 'tk1', prefs: PREFS(500, { exerciseNotes: { 卧推: '标记里的' } }), tombstones: { workouts: ['zz'] } };
  await S.db.save('backups', pending);
  await S.finishPendingOverwrite();
  const p = S.readPrefsFromLocalStorage();
  assert.deepEqual(p.exerciseNotes, { 卧推: '标记里的' });
  assert.equal(p.prefsLastUpdateMs, 500);
  assert.deepEqual((await S.collectLocalSnapshot()).tombstones, { workouts: ['zz'] });
  assert.equal((await S.db.getAll('backups')).length, 1, '补写的这次还没确认落盘，行先留着');
  await S.finishPendingOverwrite();
  assert.deepEqual(await S.db.getAll('backups'), []);
});
const fileNow = async M => JSON.stringify(await M.buildBackupFile());
const putAll = async (M, list) => { for (const w of list) await M.db.save('workouts', w); };

for (const [label, M] of [['单机', S], ['personal', D]]) {
  await t(`合并恢复（${label}）：备份带的墓碑不删本机还在的行、也不落进本机；本机墓碑照样挡住备份的行；如实报新增 / 挡下几场`, async () => {
    await putAll(M, [W('a'), W('n')]);
    M.writeTombstones({ workouts: ['x'] });
    const B1 = await fileNow(M);
    idb.reset();
    mem.clear();
    await putAll(M, [W('a'), W('x')]);
    M.writeTombstones({ workouts: ['n'] });
    const r = await M.mergeBackup(M.parseBackupFile(B1));
    assert.deepEqual(await ids(M), ['a', 'x'], 'x 是本机撤销删除救回来的，被备份的墓碑删掉了');
    assert.deepEqual((await M.collectLocalSnapshot()).tombstones.workouts, ['n']);
    assert.equal(r.added, 0);
    assert.equal(r.blocked, 1);
  });
}

await t('单机：存 a b c → 重置 → 记 new1 → 从重置前的备份合并：四场都在，没有墓碑（C10 A）', async () => {
  await putAll(S, [W('a'), W('b'), W('c')]);
  const B0 = await fileNow(S);
  await S.resetAccount();
  await putAll(S, [W('new1', 0)]);
  const r = await S.mergeBackup(S.parseBackupFile(B0));
  assert.deepEqual(await ids(S), ['a', 'b', 'c', 'new1']);
  assert.deepEqual((await S.collectLocalSnapshot()).tombstones.workouts ?? [], []);
  assert.equal(r.added, 3);
});

await t('单机：误用旧备份覆盖后再合并新备份，六场都在；合并 → 撤销 → 再合并结果一样（C10 B）', async () => {
  const six = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'].map((id, i) => W(id, 10 - i));
  await putAll(S, six);
  const Bnew = S.parseBackupFile(await fileNow(S));
  await S.applyBackup(S.parseBackupFile(backupOf(six.slice(0, 3))));
  await S.mergeBackup(Bnew);
  assert.deepEqual(await ids(S), six.map(w => w.id));
  await S.rollbackImport();
  assert.deepEqual(await ids(S), ['w1', 'w2', 'w3']);
  await S.mergeBackup(Bnew);
  assert.deepEqual(await ids(S), six.map(w => w.id));
});

await t('单机：重置 → 记 new1 → 备份 → 撤销重置 → 合并那份备份：a b c new1 都在（C10 C，原来是空库）', async () => {
  await putAll(S, [W('a'), W('b'), W('c')]);
  await S.resetAccount();
  await putAll(S, [W('new1', 0)]);
  const Bz = await fileNow(S);
  await S.rollbackImport();
  await S.mergeBackup(S.parseBackupFile(Bz));
  assert.deepEqual(await ids(S), ['a', 'b', 'c', 'new1']);
});

const GYM = (plates, cable = { v: 5, u: 'kg' }, plateUnit = 'kg') => ({ plateUnit, plates, cable, machine: { v: 5, u: plateUnit }, dumbbell: { v: 2.5, u: plateUnit } });
await t('单机：覆盖成旧备份后合并新备份，按真实的改动时刻取新 —— 改过的组、备注、片都是新的；反过来合并旧的不退回（gap-1#2）', async () => {
  const t1 = Date.now() - 5 * DAY;
  const w1 = W('w1', 6);
  await putAll(S, [w1]);
  S.writePrefsToLocalStorage(PREFS(t1, { exerciseNotes: { 卧推: '旧备注' }, appPrefs: { gyms: { 铁馆: GYM([20, 10]) } } }));
  const B1 = await fileNow(S);
  const t2 = t1 + DAY;
  await putAll(S, [{ ...W('w1', 6, [[105, 6]]), updatedAt: new Date(t2).toISOString() }, W('w_eve', 0)]);
  S.writePrefsToLocalStorage(PREFS(t2, { exerciseNotes: { 卧推: '新备注' }, appPrefs: { gyms: { 铁馆: GYM([25, 20, 10]) } } }));
  const B2 = await fileNow(S);
  idb.reset();
  mem.clear();
  await S.applyBackup(S.parseBackupFile(B1));
  await S.mergeBackup(S.parseBackupFile(B2));
  const check = async () => {
    const w = (await S.db.getAll('workouts')).find(x => x.id === 'w1');
    assert.deepEqual(w.exercises[0].sets.map(s => [s.weight, s.reps]), [[105, 6]]);
    const p = S.readPrefsFromLocalStorage();
    assert.equal(p.exerciseNotes.卧推, '新备注');
    assert.deepEqual(p.appPrefs.gyms.铁馆.plates, [25, 20, 10]);
    assert.deepEqual(await ids(S), ['w1', 'w_eve']);
  };
  await check();
  await S.mergeBackup(S.parseBackupFile(B1));
  await check();
});

await t('单机：本机逐条删过的，合并旧备份不捞回，墓碑照旧（§3.1）', async () => {
  await putAll(S, [W('a'), W('del')]);
  const old = await fileNow(S);
  await S.db.delete('workouts', 'del');
  S.writeTombstones({ workouts: ['del'] });
  const r = await S.mergeBackup(S.parseBackupFile(old));
  assert.deepEqual(await ids(S), ['a']);
  assert.deepEqual((await S.collectLocalSnapshot()).tombstones.workouts, ['del']);
  assert.equal(r.blocked, 1);
});

await t('单机：新装后种下的默认值（默认馆档案、有氧记录项）合并时让给备份里设过的；本机真改过、较新的照旧赢（gap-1#3）', async () => {
  const old = Date.now() - 30 * DAY;
  const ironLbs = GYM([45, 25, 10], { v: 7.5, u: 'lbs', s: 12.5 }, 'lbs');
  const run = ['duration', 'distance', 'speed', 'custom_坡度'];
  const file = JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(30), snapshot: snapP(PREFS(old, { exerciseMetricConfigs: { 跑步机: run }, appPrefs: { gyms: { 铁馆: ironLbs } } })) });
  const now = Date.now();
  S.writePrefsToLocalStorage(PREFS(now, { exerciseMetricConfigs: { 跑步机: ['duration', 'distance'] }, appPrefs: { gyms: { 铁馆: S.defaultProfile('kg') } } }));
  await S.mergeBackup(S.parseBackupFile(file));
  let p = S.readPrefsFromLocalStorage();
  assert.deepEqual(p.appPrefs.gyms.铁馆, ironLbs);
  assert.deepEqual(p.exerciseMetricConfigs.跑步机, run);

  mem.clear();
  S.writePrefsToLocalStorage(PREFS(now, { exerciseMetricConfigs: { 跑步机: ['duration'] }, appPrefs: { gyms: { 铁馆: GYM([25, 20]) } } }));
  await S.mergeBackup(S.parseBackupFile(file));
  p = S.readPrefsFromLocalStorage();
  assert.deepEqual(p.appPrefs.gyms.铁馆.plates, [25, 20]);
  assert.deepEqual(p.exerciseMetricConfigs.跑步机, ['duration']);
});

// 防第 19 批风险 2：导入种子打的是「现在」的时间戳，按较新取会把备份里配好的记录项盖掉；本机原有的配置不能被标成自动的
await t('单机：导入写下的记录项种子记成自动的，之后合并旧备份时让给备份里配过的；本机原有的配置照旧按较新', async () => {
  const old = Date.now() - 30 * DAY;
  const file = JSON.stringify({
    app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(30),
    snapshot: snapP(PREFS(old, { exerciseMetricConfigs: { 平板支撑: ['weight', 'duration'], 卧推: ['weight', 'reps', 'custom_x'] } })),
  });
  S.writePrefsToLocalStorage(PREFS(old + DAY, { exerciseMetricConfigs: { 卧推: ['weight', 'reps'] } }));
  await S.addImportedRecords({ source: 'hevy', workouts: [W('imp_auto', 20)], newDefs: [], metricSeeds: { 平板支撑: ['duration'], 卧推: ['reps'] }, metricDefs: {} }, 'skip');
  let p = S.readPrefsFromLocalStorage();
  assert.deepEqual(p.metricAutoKeys, ['平板支撑']);
  assert.deepEqual(p.exerciseMetricConfigs.卧推, ['weight', 'reps']);
  await S.mergeBackup(S.parseBackupFile(file));
  p = S.readPrefsFromLocalStorage();
  assert.deepEqual(p.exerciseMetricConfigs.平板支撑, ['weight', 'duration']);
  assert.deepEqual(p.exerciseMetricConfigs.卧推, ['weight', 'reps']);
  assert.deepEqual(p.metricAutoKeys, []);
});

// 防 K-01：归并同名自建动作只搬了做法表，本机做过的做法并入全部失效、做法弹窗里还列不出来；两边同名做法并排出两个
await t('合并时归并同名自建动作：本机的做法并入照样生效，两边同名的做法合成一个，并进来的旧动作改指留下那条', async () => {
  const NAME = '合并臀桥';
  const bk = { ...def('1000', NAME), variants: [{ id: 'b_one', name: '单腿' }, { id: 'b_pause', name: '暂停' }] };
  const local = {
    ...def('2000', NAME),
    variants: [{ id: 'l_pause', name: '暂停' }],
    foldedVariants: ['l_foot'],
    variantRedirects: { l_stop: 'l_pause' },
    variantAliases: { 臀推: 'l_pause' },
    standardName: '双腿',
  };
  S.writePrefsToLocalStorage(PREFS(200, {
    customExercises: [local, def('2500', '臀推')],
    exerciseOverrides: { 2500: { mergedInto: '2000', hidden: true } },
    appPrefs: { gymNotes: { '铁馆|2000|l_pause': '垫高' }, featuredLifts: ['2000|l_stop'] },
  }));
  await S.mergeBackup(S.parseBackupFile(JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(3), snapshot: snapP(PREFS(100, { customExercises: [bk] })) })));
  const p = S.readPrefsFromLocalStorage();
  const keep = p.customExercises.find(d => d.id === '1000');
  assert.deepEqual(keep.variants.map(v => v.id), ['b_one', 'b_pause']);
  assert.deepEqual(keep.variantRedirects, { l_stop: 'l_pause', l_pause: 'b_pause' });
  assert.deepEqual(keep.foldedVariants, ['l_foot']);
  assert.deepEqual(keep.variantAliases, { 臀推: 'l_pause' });
  assert.equal(keep.standardName, '双腿');
  assert.equal(p.exerciseOverrides['2500'].mergedInto, '1000', '拆回走的是「并进了谁」，得指着留下那条');
  assert.deepEqual(p.appPrefs.gymNotes, { '铁馆|1000|b_pause': '垫高' });
});

await t('合并时两边各一条同名自建动作：归成 id 较老的那条，做法、本馆设置、特别关注跟过去，不建同名做法；本机原有的重名不碰（C34）', async () => {
  const NAME = '测试臀桥';
  const v1 = { id: 'v1', name: '窄距' };
  // 备份里的目标是旧形状（旧版导出的）：进门换成新形状，按 lbs 存的目标值换成 kg；绑着被并掉那条的键跟到留下的那条
  const oldGoal = (id, exerciseName) => ({ id, type: 'strength', title: '臀桥', label: '臀桥', category: 'strength', dataSource: 'auto', startDate: iso(9), currentValue: 0, targetValue: 220.462, unit: 'lbs', autoUpdateRule: { sourceType: 'workouts', calculation: 'max', exerciseName } });
  const file = JSON.stringify({
    app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(3),
    snapshot: { ...snapP(PREFS(100, { customExercises: [{ ...def('1000', NAME), variants: [v1] }], appPrefs: { gymKinds: { '铁馆|1000|v1': 'pin' }, featuredLifts: ['1000|v1'] } })), goals: [oldGoal('g1', '1000|v1'), oldGoal('g2', '2000|')] },
  });
  S.writePrefsToLocalStorage(PREFS(200, { customExercises: [def('2000', NAME)], appPrefs: { gymNotes: { '铁馆|2000|': '本机备注' }, featuredLifts: ['2000|'] } }));
  await S.mergeBackup(S.parseBackupFile(file));
  const p = S.readPrefsFromLocalStorage();
  assert.equal(S.buildNameIndex(S.DEFAULT_EXERCISES, p.customExercises, p.exerciseOverrides).get(NAME).id, '1000');
  assert.equal(p.exerciseOverrides['2000'].mergedInto, '1000');
  const keep = p.customExercises.find(d => d.id === '1000');
  assert.ok(!(keep.variants ?? []).some(v => v.name === NAME), '不该建出同名做法');
  assert.deepEqual(p.appPrefs.gymNotes, { '铁馆|1000|': '本机备注' });
  // 特别关注整块取较新的一边（本机），里面指向本机那条的键换到留下的那条
  assert.deepEqual(p.appPrefs.featuredLifts, ['1000|']);
  const goals = Object.fromEntries((await S.db.getAll('goals')).map(g => [g.id, g]));
  assert.equal(goals.g1.lift, '1000|v1');
  assert.equal(goals.g2.lift, '1000|');
  assert.equal(goals.g1.unit, 'kg');
  assert.ok(Math.abs(goals.g1.targetValue - 100) < 1e-9);
  for (const k of ['autoUpdateRule', 'label', 'category', 'dataSource', 'currentValue']) assert.ok(!(k in goals.g1), k);

  mem.clear();
  idb.reset();
  S.writePrefsToLocalStorage(PREFS(200, { customExercises: [def('3000', '悍马卧推'), def('3001', '悍马卧推')] }));
  await S.mergeBackup(S.parseBackupFile(JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(3), snapshot: snapP(PREFS(100)) })));
  assert.deepEqual(S.readPrefsFromLocalStorage().exerciseOverrides, {});

  // 从动作库删掉的（只打 hidden，定义还在）不参与配对：否则较老的已删那条赢，正在用的被藏，两条都看不见
  for (const [bk, loc, gone] of [['4000', '5000', '4000'], ['6000', '5500', '5500']]) {
    mem.clear();
    idb.reset();
    const hid = (id) => (id === gone ? { exerciseOverrides: { [id]: { hidden: true } } } : {});
    S.writePrefsToLocalStorage(PREFS(200, { customExercises: [def(loc, '删过的臀桥')], ...hid(loc) }));
    await S.mergeBackup(S.parseBackupFile(JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(3), snapshot: snapP(PREFS(100, { customExercises: [def(bk, '删过的臀桥')], ...hid(bk) })) })));
    const o = S.readPrefsFromLocalStorage().exerciseOverrides;
    const using = gone === bk ? loc : bk;
    assert.ok(!o[using]?.hidden && !o[using]?.mergedInto, `正在用的 ${using} 不该被藏`);
    assert.ok(!o[gone]?.mergedInto, `已删的 ${gone} 不该被配对`);
  }
});

// 防：现名只看覆盖层里写的那种语言，改过名的动作拿没跟着改的英文原名去配，被并进另一个动作
await t('合并时归并同名自建动作：按现在显示的名字配，旧覆盖层只写了一种语言的不拿原名去撞；只差大小写空格的算同名', async () => {
  const run = async (local, backup, overrides = {}) => {
    mem.clear();
    idb.reset();
    S.writePrefsToLocalStorage(PREFS(200, { customExercises: [local], exerciseOverrides: overrides }));
    await S.mergeBackup(S.parseBackupFile(JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(3), snapshot: snapP(PREFS(100, { customExercises: [backup] })) })));
    return S.readPrefsFromLocalStorage().exerciseOverrides;
  };
  const renamed = await run(def('2000', '悍马推胸'), def('1000', '悍马推胸'), { 2000: { name: { cn: '曲肘夹胸' } } });
  assert.ok(!renamed['2000'].mergedInto && !renamed['1000'], '已经改名的不该被并掉');
  assert.equal((await run(def('2000', 'Hack Press'), def('1000', 'hack press ')))['2000']?.mergedInto, '1000');
});

// 防：「馆|动作|做法|one」四段的键没跟着换动作 id，单边挂片的设置丢了
await t('合并时归并同名自建动作：单边挂片的设置（|one 的键）跟到留下的那条', async () => {
  mem.clear();
  idb.reset();
  const inc = { v: 5, u: 'kg' };
  S.writePrefsToLocalStorage(PREFS(200, { customExercises: [def('2000', '单边臀桥')], appPrefs: { gymOverrides: { '铁馆|2000||one': inc, '铁馆|2000|': inc } } }));
  await S.mergeBackup(S.parseBackupFile(JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(3), snapshot: snapP(PREFS(100, { customExercises: [def('1000', '单边臀桥')] })) })));
  assert.deepEqual(S.readPrefsFromLocalStorage().appPrefs.gymOverrides, { '铁馆|1000||one': inc, '铁馆|1000|': inc });
});

await t('撤销导入：之后补记的旧日期训练算进「会丢」，进行中那场不算、撤销后保留这期间记的组、回滚槽清掉（C62）', async () => {
  const live1 = W('w_live', 0, [[100, 5]]);
  await putAll(S, [live1]);
  await S.addImportedRecords({ source: 'strong', workouts: [W('imp', 20)], newDefs: [], metricSeeds: {}, metricDefs: {} }, 'skip');
  const live3 = { ...live1, exercises: [{ ...live1.exercises[0], sets: [[100, 5], [100, 5], [100, 5]].map(([weight, reps], i) => ({ id: `l${i}`, weight, reps })) }] };
  await putAll(S, [live3]);
  await putAll(S, [{ ...W('w_back', 3), id: `w_back_${Date.now()}`, createdAt: iso(0), updatedAt: iso(0) }]);
  assert.equal((await S.readRollback('w_live')).newer, 1);
  await S.rollbackImport(live3);
  const ws = await S.db.getAll('workouts');
  assert.deepEqual(ws.map(w => w.id), ['w_live']);
  assert.equal(ws[0].exercises[0].sets.length, 3);
  assert.equal(await S.readRollback(), null);
});

await t('本机有没有数据按各表数：只有体重 / 只有馆也算有；只有语言单位和种下的记录项算空（C68）', () => {
  const has = s => Object.values(S.localDataSummary(s)).some(n => n > 0);
  assert.equal(has({ ...snapP(PREFS(0)), weightLogs: [{ id: 'b1', weight: 70, date: iso(1) }] }), true);
  assert.equal(has(snapP(PREFS(0, { appPrefs: { gyms: { 铁馆: GYM([20]) } } }))), true);
  assert.equal(has(snapP(PREFS(0, { appPrefs: { lang: 'cn', unit: 'kg', gyms: { 旧名: '' } }, exerciseMetricConfigs: { 跑步机: ['duration', 'distance'] } }))), false);
});

// ── 备份文件夹里带 BOM 的文件（上架审查 C65）─────────────────────────
await t('备份文件夹里被外部工具存成带 BOM 的 .json 照样读得出', async () => {
  useMockFolder();
  const { uri } = await D.folderWriteText(FOLDER, 'FitTracker_auto_x.json', '﻿' + backupOf(SEED));
  const text = await D.folderReadText(uri);
  assert.equal(D.parseBackupFile(text).counts.workouts, SEED.length);
});

// ── 重置留下什么 ──────────────────────────────
// 确认框写着「语言、单位和主题保留」，距离单位却变回公里
await t('重置账户：距离单位和语言、重量单位一起留下，别的首选项清掉', async () => {
  D.storage.setItem('fitlog_app_prefs', JSON.stringify({ unit: 'lbs', distUnit: 'mi', weekStart: 0 }));
  await D.resetAccount();
  assert.deepEqual(D.readPrefsFromLocalStorage().appPrefs, { unit: 'lbs', distUnit: 'mi' });
});

// 防 L-02：单机版重置只清数据不清墓碑，重置后再导入同一份文件，删过、并过的场被墓碑挡着回不来
await t('单机重置连墓碑一起清：导入 4 场、删 1、并 1 → 重置 → 再导同一份，4 场全回、墓碑为空；撤销重置墓碑跟着回来（L-02）', async () => {
  const plan = D.parseImportCsv(strongOf([1, 2, 3, 4].map(d => srow(`2024-03-0${d} 18:00:00`, `T${d}`, 'Squat (Barbell)', 1, 100, 5))));
  await S.addImportedRecords(mat(plan), 'skip');
  const gone = (await S.db.getAll('workouts')).slice(0, 2).map(w => w.id);
  for (const id of gone) await S.db.delete('workouts', id);
  S.writeTombstones({ workouts: gone });
  await S.resetAccount();
  assert.deepEqual((await S.collectLocalSnapshot()).tombstones?.workouts ?? [], []);
  await S.rollbackImport();
  assert.deepEqual([...(await S.collectLocalSnapshot()).tombstones.workouts].sort(), [...gone].sort());
  await S.resetAccount();
  await S.addImportedRecords(mat(plan), 'skip');
  assert.equal((await S.db.getAll('workouts')).length, 4);
});

// ── 恢复的写入安全（上架审查 K-03、K-09）──────────────────────────
// 防 K-03：崩溃页那条撤销不带进行中那场。工作台指针只在 IDB 的行里、localStorage 里没有
await t('崩溃页撤销：进行中那场（指针只在库里）撤完还在，这期间记的组不丢', async () => {
  for (const w of SEED) await R.db.save('workouts', w);
  await R.FB.applyBackup(R.FB.parseBackupFile(backupOf(SEED.slice(0, 1))));
  const now = new Date().toISOString();
  const live = { id: 'w_live', userId: 'u_solo', date: now, startTime: now, updatedAt: now, title: '', exercises: [{ id: 'le', name: '硬拉', sets: [{ id: 'ls0', weight: 100, reps: 5 }] }] };
  await R.WP.writeBench(live);
  assert.equal(R.storage.getItem('fitlog_active_workout'), null);
  await R.FB.rollbackFromCrash();
  const ws = await R.db.getAll('workouts');
  assert.deepEqual(ws.map(w => w.id).sort(), [...SEED.map(w => w.id), 'w_live'].sort());
  assert.equal(ws.find(w => w.id === 'w_live').exercises[0].sets.length, 1);
});

/** localStorage 写某些值时报配额满，跑完还原 */
const withQuota = async (full, fn) => {
  const orig = localStorage.setItem;
  localStorage.setItem = (k, v) => {
    if (full(k, String(v))) throw new Error('QuotaExceededError');
    orig(k, v);
  };
  try {
    await fn();
  } finally {
    localStorage.setItem = orig;
  }
};
const bigBackup = () => JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: iso(0), snapshot: { schemaVersion: 2, workouts: SEED.slice(0, 1), goals: [], weightLogs: [], customMetrics: [], prs: [], scheduledWorkouts: [], customExerciseDefsFromDb: [], prefs: { exerciseNotes: { 卧推: '新备注' }, appPrefs: { gyms: { 大馆: GYM([20]) } }, appPrefsUpdatedMs: 900 } } });

// 防 K-09：首选项写不进去被吞掉、照报成功，馆档案永久缺失
await t('恢复时首选项写满：报失败，库和首选项换回原样，回滚槽放回上一份', async () => {
  await seedDb();
  await D.resetAccount();
  D.writePrefsToLocalStorage(LOCAL_P);
  const slot = await D.readRollback();
  const before = await D.collectLocalSnapshot();
  await withQuota((k, v) => k.endsWith('fitlog_app_prefs') && v.includes('大馆'),
    () => assert.rejects(D.applyBackup(D.parseBackupFile(bigBackup())), e => e.rolledBack === true));
  const after = await D.collectLocalSnapshot();
  assert.deepEqual(after.workouts, before.workouts);
  assert.deepEqual(after.prefs.exerciseNotes, before.prefs.exerciseNotes);
  assert.deepEqual(after.prefs.appPrefs, before.prefs.appPrefs);
  assert.deepEqual(await D.readRollback(), slot);
});

await t('启动补写首选项时又写满：不记「写完了」，标记行留到下次', async () => {
  S.writePrefsToLocalStorage(LOCAL_P);
  await S.db.save('backups', { id: 'overwrite-pending', token: 'tk2', prefs: PREFS(500, { exerciseNotes: { 卧推: '标记里的' } }), tombstones: null });
  await withQuota(k => k.endsWith('fitlog_exercise_notes'), () => assert.rejects(S.finishPendingOverwrite()));
  await S.finishPendingOverwrite();
  assert.deepEqual(S.readPrefsFromLocalStorage().exerciseNotes, { 卧推: '标记里的' });
});

await t('设置写不进去是常驻状态：下一次写成时补上；后来删掉的键不被补写复活', async () => {
  await withQuota(k => k.endsWith('a_key') || k.endsWith('b_key'), async () => {
    D.storage.setItem('a_key', '1');
    D.storage.setItem('b_key', '2');
  });
  assert.equal(D.storage.writeFailing(), true);
  D.storage.removeItem('b_key');
  D.storage.setItem('c_key', '3');
  assert.equal(D.storage.getItem('a_key'), '1');
  assert.equal(D.storage.getItem('b_key'), null);
  assert.equal(D.storage.writeFailing(), false);
});
