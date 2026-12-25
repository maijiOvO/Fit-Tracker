/** 自动备份：保留规则、读回核对、写坏和没权限、清理闸门、和系统交接、默认恢复哪份 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { ROOT, t } from '../harness.mjs';
import { D, S } from './_env.mjs';
import { DAY, FOLDER, SEED, fault, folderFs, iso, seedDb, seedWorkout, useMockFolder, ws } from './_fixtures.mjs';

// ── 保留规则 ─────────────────────────────────────────────────────────
await t('保留：同一天留最新、14 天内每天一份、更早每月留最早一份、超过 12 个月删；用户自己的文件和 dev 环境的不碰', () => {
  const now = new Date(2026, 9, 20, 18, 30);
  const f = (y, mo, d, h = 12, mi = 0, dev = false) => {
    const p = x => String(x).padStart(2, '0');
    const name = `fitlog-${dev ? 'dev-' : ''}backup-${y}-${p(mo)}-${p(d)}-${p(h)}${p(mi)}.json`;
    return { uri: name, name, size: 1, modified: 0 };
  };
  const files = [
    f(2026, 10, 20, 9), f(2026, 10, 20, 18, 30), // 今天两份 → 留 18:30
    f(2026, 10, 7), // 13 天前 → 留
    f(2026, 10, 6), // 14 天前 → 进月度规则
    f(2026, 10, 2), // 10 月最早 → 留，10-06 删
    f(2026, 9, 3), f(2026, 9, 20), // 9 月：留 9-03
    f(2025, 11, 5), // 11 个月前 → 留
    f(2025, 10, 5), // 12 个月前 → 删
    f(2026, 10, 1, 12, 0, true), // dev 环境的不归这里管
    { uri: 'mine.json', name: 'mine.json', size: 1, modified: 0 },
  ];
  const del = D.selectBackupsToDelete(files, now, 'prod').map(x => x.name).sort();
  assert.deepEqual(del, [
    'fitlog-backup-2025-10-05-1200.json',
    'fitlog-backup-2026-09-20-1200.json',
    'fitlog-backup-2026-10-06-1200.json',
    'fitlog-backup-2026-10-20-0900.json',
  ]);
});

// ── 读回核对 ─────────────────────────────────────────────────────────
await t('读回核对：一模一样才算过；少一次训练、截断的文件都判不一致', () => {
  const file = { app: 'Fit Tracker', formatVersion: 2, exportedAt: '2026-10-20T12:00:00.000Z', snapshot: { schemaVersion: 2, workouts: [SEED[0]], prefs: {} } };
  assert.equal(D.verifyReadBack(file, JSON.stringify(file)), null);
  assert.match(D.verifyReadBack(file, JSON.stringify({ ...file, snapshot: { ...file.snapshot, workouts: [] } })), /workouts/);
  assert.equal(D.verifyReadBack(file, JSON.stringify(file).slice(0, 50)), 'not-parseable');
});

// ── 备份：完整快照、写坏 / 没权限算失败 ──────────────────────────────
await t('备份：写的是完整快照（prs / 计划 / prefs / 墓碑都在）；写坏了算失败并删掉坏文件、没权限算失败，恢复后清掉错误', async () => {
  await seedDb();
  useMockFolder();
  const ok = await D.backupNow('first-setup');
  assert.equal(ok.kind, 'ok');
  assert.equal(ok.workouts, 4);
  const names = Object.keys(folderFs());
  assert.equal(names.length, 1);
  assert.match(names[0], /^fitlog-(dev-)?backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
  const snap = JSON.parse(folderFs()[names[0]].text).snapshot;
  for (const k of ['prs', 'scheduledWorkouts', 'prefs', 'tombstones', 'customExerciseDefsFromDb', 'goals', 'weightLogs']) assert.ok(k in snap, `snapshot lacks ${k}`);

  fault('corrupt-write');
  const bad = await D.backupNow('manual');
  assert.equal(bad.kind, 'failed');
  assert.equal(bad.code, 'verify-failed');
  assert.deepEqual(Object.keys(folderFs()), names, 'corrupt file should have been removed');
  assert.equal(D.getBackupStatus().lastError?.code, 'verify-failed');
  assert.equal(D.getBackupStatus().lastOkName, names[0], 'a failed backup must not replace the last good one');

  fault('deny');
  const denied = await D.backupNow('manual');
  assert.equal(denied.kind, 'failed');
  assert.equal(denied.code, 'no-access');

  fault('');
  assert.equal((await D.backupNow('manual')).kind, 'ok');
  assert.equal(D.getBackupStatus().lastError, undefined);
});

// ── 练完的备份没写成要补：标记记在本机，24 小时内也补；恢复后的那份失败了标记也不丢 ──────
await t('备份时机：结束训练那次没写成（进程被杀 / 没权限），下次回前台即使距上次成功不到 24 小时也补写；恢复后的补备份失败了，下次照样补', async () => {
  const until = async (cond, what) => {
    for (let i = 0; i < 100 && !cond(); i++) await new Promise(r => setTimeout(r, 10));
    assert.ok(cond(), what);
  };
  await seedDb();
  useMockFolder();
  assert.equal((await D.backupNow('first-setup')).kind, 'ok');
  await D.db.save('workouts', seedWorkout('new_one', 0, '刚练完', '杠铃深蹲', [[150, 3]]));

  fault('deny');
  D.scheduleAutoBackup();
  await until(() => D.getBackupStatus().lastError, '结束训练那次应该马上开始写（这里写失败）');
  fault('');
  D.maybeDailyBackup();
  await until(() => D.getBackupStatus().lastOkWorkouts === 5, '回前台要补上刚练完那场');
  D.maybeDailyBackup();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(D.getBackupStatus().lastError, undefined);

  D.markBackupPending();
  fault('deny');
  D.maybeDailyBackup();
  await until(() => D.getBackupStatus().lastError, '恢复后的补备份（这里写失败）');
  fault('');
  const before = D.getBackupStatus().lastOkAt;
  await new Promise(r => setTimeout(r, 5));
  D.maybeDailyBackup();
  await until(() => !D.getBackupStatus().lastError && D.getBackupStatus().lastOkAt !== before, '恢复后的补备份失败了，下次要再补');
});

// ── 文件夹授权没了（换机 / 云还原后授权没跟过来）──────────
await t('备份文件夹授权没了：数据没变、24 小时内也要报 no-access（只报一次）；有改动的那次备份也报 no-access 而不是跳过', async () => {
  const until = async (cond, what) => {
    for (let i = 0; i < 100 && !cond(); i++) await new Promise(r => setTimeout(r, 10));
    assert.ok(cond(), what);
  };
  await seedDb();
  useMockFolder();
  assert.equal((await D.backupNow('first-setup')).kind, 'ok');
  const announced = [];
  const on = () => announced.push(1);
  globalThis.window = new EventTarget();
  window.addEventListener(D.AUTO_BACKUP_FAILED_EVENT, on);
  try {
    fault('deny');
    D.maybeDailyBackup();
    await until(() => D.getBackupStatus().lastError?.code === 'no-access', '24 小时内、数据没变也要查授权');
    D.maybeDailyBackup();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(announced.length, 1, '同一原因只报一次');
    const o = await D.backupNow('workout-finished');
    assert.deepEqual([o.kind, o.code], ['failed', 'no-access']);
  } finally {
    fault('');
    delete globalThis.window;
  }
});

// ── 清理按内容放行、写入闸门、默认项 ──
// 文件名里的时间、本机 storage 里的计数都会骗人：重装、恢复较旧的一份、时钟跳变、同一分钟撞名。下面每条造一种。
const p2 = x => String(x).padStart(2, '0');
/** 自动备份的文件名（本地时间；seq = 同一分钟撞名的「 (n)」） */
const autoName = (d, seq = 0) =>
  `fitlog-backup-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${seq ? ` (${seq})` : ''}.json`;
const fileText = (at, snap) =>
  JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: at.toISOString(), snapshot: { schemaVersion: 2, prefs: {}, workouts: [], ...snap } });
/** 往 mock 文件夹里直接放文件 */
const putFiles = entries => {
  const fs = folderFs();
  for (const [name, text] of entries) fs[name] = { text, modified: Date.now() };
  localStorage.setItem('fitlog_mock_folder_fs', JSON.stringify(fs));
};

// ── 原生层和系统交接处的结果 ──
/** 把上次成功拨到 2 天前，让 daily 真的跑；其余字段原样 */
const ageStatus = () => D.storage.setItem('fitlog_backup_status', JSON.stringify({ ...D.getBackupStatus(), lastOkAt: iso(2) }));

// 防：数据没变就只比指纹、不看文件夹 —— 目录被删 / 改名，或用户删光了备份，界面一直报「上次备份」那个早没了的文件
await t('备份文件夹没了：数据没变也报 folder-missing；用户删光了备份就补写一份、份数按实际；有改动那次报 folder-missing 不是写入失败', async () => {
  await seedDb();
  useMockFolder();
  assert.equal((await D.backupNow('first-setup')).kind, 'ok');

  ageStatus();
  localStorage.setItem('fitlog_mock_folder_fs', '{}');
  const b = await D.backupNow('daily');
  assert.equal(b.kind, 'ok', `删光了备份要补写，实际 ${JSON.stringify(b)}`);
  assert.equal(Object.keys(folderFs()).length, 1);
  assert.equal(D.getBackupStatus().fileCount, 1);

  ageStatus();
  const okName = D.getBackupStatus().lastOkName;
  fault('missing');
  const a = await D.backupNow('daily');
  assert.deepEqual([a.kind, a.code], ['failed', 'folder-missing']);
  assert.equal(D.getBackupStatus().lastError?.code, 'folder-missing');
  assert.equal(D.getBackupStatus().lastOkName, okName);

  await D.db.save('workouts', seedWorkout('new_one', 0, '刚练完', '杠铃深蹲', [[150, 3]]));
  const c = await D.backupNow('workout-finished');
  assert.deepEqual([c.kind, c.code], ['failed', 'folder-missing']);
  fault('');
});

// 防：失败文案按笼统类别给（persist / mkdir / list 都落成「写入失败」）、英文界面出中文（原生 message 原样拼进提示），
// 或者目录没了也不给「重新选择」
await t('备份失败文案只按 code 出：英文里没有中文，权限 / 建目录 / 打开 / 列目录 / 目录没了各说各的；只有没权限、目录没了要重选', () => {
  const codes = ['no-access', 'folder-missing', 'persist-failed', 'mkdir-failed', 'open-failed', 'list-failed', 'create-failed', 'write-failed',
    'read-failed', 'delete-failed', 'unsupported', 'unknown', 'verify-failed', 'no-folder', 'bad-args'];
  for (const c of codes) {
    assert.ok(D.backupErrorText(c, true), `${c} 没有中文文案`);
    assert.doesNotMatch(D.backupErrorText(c, false), /[㐀-鿿]/, `${c} 的英文文案里有中文`);
  }
  for (const c of ['persist-failed', 'mkdir-failed', 'open-failed', 'list-failed', 'folder-missing'])
    assert.notEqual(D.backupErrorText(c, true), D.backupErrorText('write-failed', true), `${c} 落成了「写入失败」`);
  assert.deepEqual(codes.filter(D.needsRepick).sort(), ['folder-missing', 'no-access']);
});

// 防：写坏的 0 字节文件被当成「当天最新 / 当月最早」留下，好备份反被删掉；大小未知（-1）的被当 0 删掉
await t('保留：0 字节的不当代表、直接删；大小未知（-1）的照常参与', () => {
  const f = (mo, d, h, mi, size) => {
    const name = `fitlog-backup-2026-${p2(mo)}-${p2(d)}-${p2(h)}${p2(mi)}.json`;
    return { uri: name, name, size, modified: 0 };
  };
  const files = [
    f(11, 1, 20, 5, 0), f(11, 1, 20, 10, 0), f(11, 1, 20, 15, 0),
    f(11, 2, 12, 0, 4e6), f(11, 6, 12, 0, 4e6), f(11, 12, 12, 0, 4e6), f(11, 20, 12, 0, 4e6),
    f(12, 20, 12, 0, 4e6), f(10, 5, 12, 0, -1),
  ];
  const del = D.selectBackupsToDelete(files, new Date(2026, 11, 20, 18, 0), 'prod').map(x => x.name).sort();
  assert.deepEqual(del, [
    'fitlog-backup-2026-11-01-2005.json', 'fitlog-backup-2026-11-01-2010.json', 'fitlog-backup-2026-11-01-2015.json',
    'fitlog-backup-2026-11-06-1200.json', 'fitlog-backup-2026-11-12-1200.json', 'fitlog-backup-2026-11-20-1200.json',
  ]);
});

// 防：写到一半进程没了，半截文件一直留在文件夹里（原生 catch 不会执行）；或者清理时把核对通过的那份也删了
await t('写到一半进程没了：下次备份先删掉写前标记指着的同名文件（含「 (n)」），不碰上次核对通过的那份和用户自己的文件', async () => {
  await seedDb();
  useMockFolder();
  assert.equal((await D.backupNow('first-setup')).kind, 'ok');
  // 把那份好备份挪到 3 天前（14 天内每天一份，不会被日历规则清掉）
  const fs0 = folderFs();
  const [first] = Object.keys(fs0);
  const good = autoName(new Date(Date.now() - 3 * DAY));
  const half = autoName(new Date(Date.now() - DAY));
  const half1 = half.replace(/\.json$/, ' (1).json');
  localStorage.setItem('fitlog_mock_folder_fs', JSON.stringify({ [good]: fs0[first] }));
  D.storage.setItem('fitlog_backup_status', JSON.stringify({ ...D.getBackupStatus(), lastOkName: good }));
  putFiles([[half, fs0[first].text.slice(0, 40)], [half1, ''], ['mine.json', '{}']]);
  D.storage.setItem('fitlog_backup_writing', half);

  await D.db.save('workouts', seedWorkout('new_one', 0, '刚练完', '杠铃深蹲', [[150, 3]]));
  const o = await D.backupNow('manual');
  assert.equal(o.kind, 'ok');
  const names = Object.keys(folderFs());
  assert.ok(!names.includes(half) && !names.includes(half1), `半截文件还在：${names}`);
  assert.ok(names.includes(good) && names.includes('mine.json') && names.includes(o.name), `该留的没了：${names}`);
  assert.equal(D.storage.getItem('fitlog_backup_writing'), null);

  // 标记正好指着上次核对通过的那份（核对通过后、清标记前没了）：不删
  D.storage.setItem('fitlog_backup_writing', o.name);
  ageStatus();
  assert.equal((await D.backupNow('daily')).kind, 'skipped');
  assert.ok(Object.keys(folderFs()).includes(o.name));
  assert.equal(D.storage.getItem('fitlog_backup_writing'), null);
});

// 防：分享面板 resolve 了、却没报交给了谁（OEM 面板 / 面板被系统收掉），照样报「已导出」
await t('分享结果分四种：报了接收应用 → handed；空串 → unconfirmed；用户取消 → cancelled；别的错往外抛', async () => {
  globalThis.__native = true;
  try {
    const kind = async r => {
      globalThis.__share = async () => r;
      return (await D.saveTextFile('a.json', '{}')).kind;
    };
    assert.equal(await kind({ activityType: 'com.google.android.gm' }), 'handed');
    assert.equal(await kind({ activityType: '' }), 'unconfirmed');
    globalThis.__share = async () => { throw new Error('Share canceled'); };
    assert.equal((await D.saveTextFile('a.json', '{}')).kind, 'cancelled');
    globalThis.__share = async () => { throw new Error('boom'); };
    await assert.rejects(D.saveTextFile('a.json', '{}'), /boom/);
  } finally {
    delete globalThis.__native;
    delete globalThis.__share;
  }
});

// 防：「保存到手机」用户关掉保存界面却报「已保存」（又一个假成功），或写失败被当成取消吞掉
await t('选位置保存：存好 → saved 且内容原样落下；关掉保存界面 → cancelled、什么都没落；写失败 → 往外抛', async () => {
  const saved = () => JSON.parse(localStorage.getItem('fitlog_mock_saved') || '{}');
  localStorage.removeItem('fitlog_mock_saved');
  const wasOn = localStorage.getItem('fitlog_mock_folder');
  localStorage.setItem('fitlog_mock_folder', '1');
  try {
    assert.equal((await D.saveTextFileAs('b.json', '{"a":1}')).kind, 'saved');
    assert.deepEqual(saved(), { 'b.json': '{"a":1}' });
    fault('cancel');
    assert.equal((await D.saveTextFileAs('c.json', '{}')).kind, 'cancelled');
    assert.deepEqual(Object.keys(saved()), ['b.json'], '取消不落文件');
    fault('deny');
    await assert.rejects(D.saveTextFileAs('d.json', '{}'));
    assert.deepEqual(Object.keys(saved()), ['b.json']);
  } finally {
    fault(null);
    localStorage.removeItem('fitlog_mock_saved');
    if (wasOn === null) localStorage.removeItem('fitlog_mock_folder');
  }
});

// 防：选文件的结果靠「拿回焦点后 400ms 内有没有 change」去猜 —— change 晚到就把选中的文件丢了；只派发 cancel 时永远没结论
await t('选文件只认 input 的事件：晚到的 change 不丢，cancel 立刻给 null；上一次没结论时再选一次，上一次按取消收掉', async () => {
  const win = new EventTarget();
  win.setTimeout = setTimeout;
  const inputs = [];
  globalThis.window = win;
  globalThis.document = {
    createElement: () => {
      const el = new EventTarget();
      Object.assign(el, { style: {}, files: null, click() {}, remove() { el.removed = true; } });
      Object.defineProperty(el, 'onchange', { set: fn => el.addEventListener('change', fn) });
      inputs.push(el);
      return el;
    },
    body: { appendChild() {} },
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const within = (p, ms) => Promise.race([p, sleep(ms).then(() => 'pending')]);
  try {
    const a = D.pickFile('.json');
    win.dispatchEvent(new Event('focus'));
    await sleep(450);
    inputs.at(-1).files = [{ name: 'backup.json' }];
    inputs.at(-1).dispatchEvent(new Event('change'));
    assert.deepEqual(await within(a, 100), { name: 'backup.json' });

    const b = D.pickFile('.json');
    inputs.at(-1).dispatchEvent(new Event('cancel'));
    assert.equal(await within(b, 100), null);
    assert.ok(inputs.at(-1).removed);

    const c1 = D.pickFile('.json');
    const first = inputs.at(-1);
    const c2 = D.pickFile('.json');
    assert.equal(await within(c1, 100), null);
    assert.ok(first.removed);
    inputs.at(-1).dispatchEvent(new Event('cancel'));
    assert.equal(await within(c2, 100), null);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});

// 防：有人改了 purpose 的字面量或事件字段名，进程被回收后补回来的选择结果又被静默丢掉
await t('进程重建后补回的选文件夹结果：按 purpose 分给开启备份 / 恢复；取消、别的插件或方法不认；失败保住 code', () => {
  const folder = { treeUri: 'content://t', dirUri: 'content://t/d', dirDocId: 'primary:Documents/fitlog' };
  const ev = (data, extra = {}) => ({ pluginId: 'FitlogFolder', methodName: 'pickFolder', success: true, data, ...extra });
  assert.deepEqual(D.routeRestoredPick(ev({ ...folder, purpose: 'setup' })), { purpose: 'setup', folder });
  assert.deepEqual(D.routeRestoredPick(ev({ ...folder, purpose: 'restore' })), { purpose: 'restore', folder });
  assert.equal(D.routeRestoredPick(ev({ cancelled: true, purpose: 'setup' })), null);
  assert.equal(D.routeRestoredPick(ev({ ...folder, purpose: 'setup' }, { pluginId: 'Share' })), null);
  assert.equal(D.routeRestoredPick(ev({ ...folder, purpose: 'setup' }, { methodName: 'list' })), null);
  assert.deepEqual(D.routeRestoredPick(ev(undefined, { success: false, error: { code: 'persist-failed', message: 'x' } })), { code: 'persist-failed' });
});

const soloFolder = () => {
  localStorage.setItem('fitlog_mock_folder', '1');
  S.setBackupFolder(FOLDER);
};
const workoutsIn = name => JSON.parse(folderFs()[name].text).snapshot.workouts.map(w => w.id);
const statusOf = () => S.getBackupStatus();
const setStatus = s => S.storage.setItem('fitlog_backup_status', JSON.stringify(s));

// 防：恢复了较旧的一份后，补写那次 / 下一次清理把当天更早、内容更新的那份删掉
await t('新装机恢复较旧的一份：补写不清理；之后当天更早、带着本机没有的训练的那份留着、进 held', async () => {
  soloFolder();
  const now = new Date();
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 21, 0);
  const today = new Date(now.getTime() - 60000);
  const yText = fileText(yest, { workouts: ws(['w1', 'w2', 'w3']) });
  putFiles([[autoName(yest), yText], [autoName(today), fileText(today, { workouts: ws(['w1', 'w2', 'w3', 'w4', 'w5']) })]]);
  await S.applyBackup(S.parseBackupFile(yText));
  const a = await S.backupNow('after-restore');
  assert.deepEqual([a.kind, a.pruned], ['ok', 0], '恢复后的补写只写不清');
  const b = await S.backupNow('manual');
  assert.equal(b.kind, 'ok');
  assert.deepEqual(workoutsIn(autoName(today)), ['w1', 'w2', 'w3', 'w4', 'w5'], '今天更早那份还在');
  assert.ok(folderFs()[autoName(yest)], '昨天那份还在');
  assert.ok(statusOf().held.includes(autoName(today)));
});

// 防：personal 版覆盖时给被换掉的 id 记墓碑，旧机上恢复了较旧的一份后，当天更早那份新备份按内容判「都交代过了」被删。
// 单机版不记这类墓碑，上一条用例已覆盖
await t('personal 覆盖成较旧的一份：比它新的自动备份钉住，之后的清理不删；文件里没写时刻就全钉', async () => {
  localStorage.setItem('fitlog_mock_folder', '1');
  D.setBackupFolder(FOLDER);
  // personal 包的数据环境是 dev，自动备份名带 dev，清理只看同环境的
  const name = d => autoName(d).replace('fitlog-backup-', 'fitlog-dev-backup-');
  const now = new Date();
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 21, 0);
  const today = new Date(now.getTime() - 60000);
  const yText = fileText(yest, { workouts: ws(['w1', 'w2', 'w3']) });
  const tText = fileText(today, { workouts: ws(['w1', 'w2', 'w3', 'w4', 'w5']) });
  await D.applyBackup(D.parseBackupFile(tText)); // 旧机：本机就是今天那份的内容
  putFiles([[name(yest), yText], [name(today), tText]]);
  const older = D.parseBackupFile(yText);
  await D.applyBackup(older);
  await D.pinNewerBackups(older.exportedAt);
  const pins = [name(yest), name(today)];
  assert.deepEqual(D.getBackupStatus().pinned.sort(), pins, '比恢复那份新的都钉上（同一分钟的它自己也算上，多留不多删）');
  assert.equal((await D.backupNow('after-restore')).kind, 'ok');
  const b = await D.backupNow('manual');
  assert.equal(b.kind, 'ok');
  assert.deepEqual(workoutsIn(name(today)), ['w1', 'w2', 'w3', 'w4', 'w5'], '今天更早那份还在');
  assert.deepEqual(D.getBackupStatus().pinned.sort(), pins, '补写和清理之后钉的还在');
  await D.pinNewerBackups(undefined);
  assert.equal(D.getBackupStatus().pinned.length, Object.keys(folderFs()).length, '不知道导出时刻：文件夹里的自动备份全钉');
});

// 防：重装后没恢复就选回原来的文件夹，first-setup 写了几场新的，日历规则把旧谱系一口气删掉
await t('重装后没恢复、选回旧文件夹：旧谱系 25 份一份不删、进 held；选之前看得出文件夹里有 25 条本机没有的', async () => {
  soloFolder();
  const old = [];
  for (let d = 40; d >= 16; d--) {
    const at = new Date(Date.now() - d * DAY);
    at.setHours(12, 0, 0, 0);
    old.push([autoName(at), fileText(at, { workouts: ws(Array.from({ length: 41 - d }, (_, i) => `old${i}`)) })]);
  }
  putFiles(old);
  for (const id of ['n1', 'n2', 'n3']) await S.db.save('workouts', seedWorkout(id, 0, id, '硬拉', [[100, 3]]));
  assert.equal(await S.foreignInFolder(FOLDER), 25);
  const first = await S.backupNow('first-setup');
  assert.equal(first.pruned, 0);
  await S.backupNow('first-setup');
  await S.backupNow('first-setup');
  for (const [name] of old) assert.ok(folderFs()[name], `${name} 被删了`);
  const held = statusOf().held;
  assert.ok(held.length >= 16, `每次最多读 8 份，三次下来应留住两轮以上，实际 ${held.length}`);
  assert.ok(held.every(n => old.some(([o]) => o === n)), 'held 里只有旧谱系的');
});

// 防：判据写得太严 —— 正常删过、改过训练的用户从此不再清理，文件夹一天涨一份
await t('同一谱系每天一份、中途删过（有墓碑）改过：照日历清理，held 为空', async () => {
  soloFolder();
  const deleted = new Map([[21, 'w2'], [14, 'w9'], [7, 'w16']]);
  const files = [];
  let tomb = [];
  for (let d = 30; d >= 1; d--) {
    const at = new Date(Date.now() - d * DAY);
    at.setHours(12, 0, 0, 0);
    if (deleted.has(d)) tomb = [...tomb, deleted.get(d)];
    const ids = Array.from({ length: 31 - d }, (_, i) => `w${i + 1}`).filter(id => !tomb.includes(id));
    const rows = ws(ids).map(w => (w.id === 'w5' && d <= 15 ? { ...w, title: '改过', updatedAt: at.toISOString() } : w));
    files.push([autoName(at), fileText(at, { workouts: rows, tombstones: { workouts: tomb } })]);
  }
  putFiles(files);
  const last = JSON.parse(files.at(-1)[1]).snapshot;
  for (const w of last.workouts) await S.db.save('workouts', w);
  S.writeTombstones({ workouts: tomb });
  for (let i = 0; i < 3; i++) assert.equal((await S.backupNow('manual')).kind, 'ok');
  assert.equal(statusOf().held, undefined);
  const left = Object.keys(folderFs()).map(name => ({ uri: `x/${name}`, name, size: 1, modified: 0 }));
  // 只看放进去的 30 份：这一分钟连写三份会复用被删掉的名字（「X」又排到「X (1)」后面），那几份内容相同，删哪份都不丢
  const mine = new Set(files.map(([name]) => name));
  assert.deepEqual(S.selectBackupsToDelete(left).map(f => f.name).filter(n => mine.has(n)), [], '日历规则该删的都删了');
});

// 防：拆掉本机 lastOkWorkouts 基线时，把「一次删光」这道防线也一起拆了（重装后基线是 0）
await t('内容版缩水保险：候选记录数比新备份多一倍以上，即使都有墓碑也不删', async () => {
  soloFolder();
  const ids = Array.from({ length: 10 }, (_, i) => `w${i}`);
  const earlier = new Date(Date.now() - 2 * 60000);
  putFiles([[autoName(earlier), fileText(earlier, { workouts: ws(ids) })]]);
  for (const w of ws(ids).slice(0, 2)) await S.db.save('workouts', w);
  S.writeTombstones({ workouts: ids.slice(2) });
  assert.equal((await S.backupNow('manual')).kind, 'ok');
  assert.ok(folderFs()[autoName(earlier)]);
  assert.deepEqual(statusOf().held, [autoName(earlier)]);
});

// 防 K-14：重置后，重置前的旧备份都被判成「含这台手机没有的记录」永久保留，首选项一直挂红字
await t('重置之后：重置前写的旧备份不再因含本机没有的记录被留着、不计入已保留，按日历该删的删掉；分界之后写的照旧留（K-14）', async () => {
  soloFolder();
  const m = new Date();
  m.setDate(1);
  m.setMonth(m.getMonth() - 3);
  const at = d => new Date(m.getFullYear(), m.getMonth(), d, 12, 0);
  const old = [10, 11, 12].map(d => [autoName(at(d)), fileText(at(d), { workouts: ws(['o1', 'o2', 'o3']) })]);
  putFiles(old);
  await S.resetAccount();
  S.markBackupBoundary();
  await S.db.save('workouts', seedWorkout('n1', 0, 'n1', '硬拉', [[100, 3]]));
  assert.equal((await S.backupNow('manual')).kind, 'ok');
  assert.ok(folderFs()[old[0][0]], '当月最早那份按日历留');
  for (const [name] of old.slice(1)) assert.ok(!folderFs()[name], `${name} 该被日历清掉`);
  assert.equal(statusOf().held, undefined);
});

await t('重置之后记一场、再有一份分界之后写的含额外记录的备份：照旧留着、照旧计数（K-14 防修过头）', async () => {
  soloFolder();
  await S.resetAccount();
  // 分界定在 3 分钟前：下面那份 2 分钟前写的在分界之后（分界本身由 markBackupBoundary 记，下一条用例看）
  setStatus({ ...statusOf(), boundaryAt: new Date(Date.now() - 3 * 60000).toISOString() });
  await S.db.save('workouts', seedWorkout('n1', 0, 'n1', '硬拉', [[100, 3]]));
  const extra = new Date(Date.now() - 2 * 60000);
  putFiles([[autoName(extra), fileText(extra, { workouts: ws(['x1', 'x2']) })]]);
  assert.equal((await S.backupNow('manual')).kind, 'ok');
  assert.ok(folderFs()[autoName(extra)]);
  assert.deepEqual(statusOf().held, [autoName(extra)]);
});

await t('整份覆盖成功后也记分界时刻，并清掉已留着的旧备份名；换备份文件夹时分界作废（K-14）', async () => {
  soloFolder();
  setStatus({ held: ['a.json'] });
  const parsed = S.parseBackupFile(fileText(new Date(), { workouts: ws(['a']) }));
  await S.applyBackup(parsed);
  await S.pinNewerBackups(parsed.exportedAt);
  const s = statusOf();
  assert.ok(Math.abs(Date.parse(s.boundaryAt) - Date.now()) < 5000);
  assert.equal(s.held, undefined);
  S.setBackupFolder({ ...FOLDER, dirUri: 'mock://primary:Download', dirDocId: 'primary:Download' });
  assert.equal(statusOf().boundaryAt, undefined);
});

// 防：选文件夹 / 恢复后 / 手动绕过「空就不写」，0 场文件排到恢复列表最前面
await t('没有任何用户数据：选文件夹、恢复后、手动都不写', async () => {
  soloFolder();
  for (const r of ['first-setup', 'after-restore', 'manual']) {
    const o = await S.backupNow(r);
    assert.deepEqual([o.kind, o.why], ['skipped', 'empty'], r);
  }
  assert.deepEqual(Object.keys(folderFs()), []);
});

const until = async (cond, what) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(cond(), what);
};

// 防：「空」只看训练条数 —— 只记体重 / 围度的用户永远不自动备份
await t('只有体重 / 围度、0 场训练：每日备份照写，当天更早、内容已覆盖的那份删掉', async () => {
  soloFolder();
  const wl = [1, 2, 3].map(i => ({ id: `wl${i}`, userId: 'u', weight: 80 + i, unit: 'kg', date: iso(i) }));
  for (const r of wl) await S.db.save('weightLogs', r);
  for (const i of [1, 2]) await S.db.save('custom_metrics', { id: `m${i}`, userId: 'u', name: '腰围', value: 80, unit: 'cm', date: iso(i) });
  const earlier = new Date(Date.now() - 2 * 60000);
  putFiles([[autoName(earlier), fileText(earlier, { weightLogs: wl })]]);
  setStatus({ lastOkAt: new Date(Date.now() - 25 * 3600000).toISOString() });
  const before = statusOf().lastOkAt;
  S.maybeDailyBackup();
  await until(() => statusOf().lastOkAt !== before, '要写一份');
  assert.equal(JSON.parse(folderFs()[statusOf().lastOkName].text).snapshot.weightLogs.length, 3);
  assert.equal(folderFs()[autoName(earlier)], undefined, '内容已被覆盖的那份删掉');
});

// 防：指纹手列字段，改一条旧围度的值指纹不变，每日备份当成「没变」跳过
await t('指纹按内容：只改一条旧围度的值，每日备份也写新的一份', async () => {
  soloFolder();
  const m = { id: 'm1', userId: 'u', name: '腰围', value: 80, unit: 'cm', date: iso(30), updatedAt: iso(30) };
  await S.db.save('custom_metrics', m);
  await S.db.save('workouts', SEED[0]);
  assert.equal((await S.backupNow('manual')).kind, 'ok');
  await S.db.save('custom_metrics', { ...m, value: 78, updatedAt: iso(29) });
  setStatus({ ...statusOf(), lastOkAt: new Date(Date.now() - 25 * 3600000).toISOString() });
  const before = statusOf().lastOkAt;
  S.maybeDailyBackup();
  await until(() => statusOf().lastOkAt !== before, '改了值要写');
  assert.equal(JSON.parse(folderFs()[statusOf().lastOkName].text).snapshot.customMetrics[0].value, 78);
});

// 防：上次成功的时刻在未来（时钟调快过又调回）时，每日备份要等到那一刻才恢复
await t('上次成功在 3 天后：照样按到期写', async () => {
  soloFolder();
  await S.db.save('workouts', SEED[0]);
  setStatus({ lastOkAt: new Date(Date.now() + 3 * DAY).toISOString(), fingerprint: 'x' });
  S.maybeDailyBackup();
  await until(() => Object.keys(folderFs()).length === 1, '要写一份');
});

// 防：同一分钟撞名按名字比 —— 「X (1)」排在「X」前面被当成旧的删掉，「(10)」排在「(2)」前面
await t('同一分钟撞名：按序号数字比新旧', () => {
  const now = new Date();
  const at = new Date(now.getTime() - 5 * 60000);
  const f = name => ({ uri: name, name, size: 1, modified: 0 });
  const del = files => D.selectBackupsToDelete(files.map(f), now, 'prod').map(x => x.name);
  assert.deepEqual(del([autoName(at), autoName(at, 1)]), [autoName(at)]);
  assert.deepEqual(del([autoName(at, 2), autoName(at, 10)]), [autoName(at, 2)]);
});

// 防：默认项取「名字最新 / 修改时间最新 / 第一份读得出的」—— 空的、时间在未来的、拷贝过的旧导出当了默认
await t('恢复默认项：跳过空的、未来的、读不出的；按 exportedAt 排；带本机没有的记录的优先；同一分钟序号大的在前', () => {
  const now = Date.now();
  const H = 3600000;
  const e = (k, o) => ({ k, file: { uri: k, name: k, size: 1, modified: 0 }, seq: 0, dev: false, ...o });
  const list = [
    e('empty', { at: now - H, exportedAt: now - H, records: 0 }),
    e('future', { at: now - 5 * H, exportedAt: now + 30 * DAY, records: 5 }),
    e('bad', { at: now - H / 2, bad: true }),
    e('copied', { at: now, exportedAt: now - 3 * DAY, records: 5 }),
    e('same0', { at: now - 2 * DAY, records: 3 }),
    e('same1', { at: now - 2 * DAY, seq: 1, records: 3 }),
    e('real', { at: now - 2 * H, exportedAt: now - 2 * H, records: 6 }),
  ];
  assert.equal(D.pickDefaultBackup(list, now).k, 'real');
  const foreign = list.map(x => (x.k.startsWith('same') ? { ...x, foreign: 2 } : x));
  assert.equal(D.pickDefaultBackup(foreign, now).k, 'same1');
  assert.equal(D.pickDefaultBackup(list.filter(x => ['empty', 'future', 'bad'].includes(x.k)), now).k, 'future');
});

// 防：从别的文件夹恢复一份，悄悄把以后的备份目的地改到那里；换了文件夹沿用旧的 held / pinned 判定
await t('恢复用的文件夹：已有能用的不改；没权限 / 没设过才换；换文件夹清掉 held / pinned', async () => {
  soloFolder();
  const B = { ...FOLDER, dirUri: 'mock://primary:Download', dirDocId: 'primary:Download' };
  setStatus({ held: ['a.json'], pinned: ['b.json'] });
  assert.equal(await S.adoptRestoreFolder(B), false);
  assert.equal(S.getBackupFolder().dirUri, FOLDER.dirUri);
  assert.equal(await S.adoptRestoreFolder({ ...FOLDER, treeUri: 'mock://tree2' }), true);
  assert.deepEqual([statusOf().held, statusOf().pinned], [['a.json'], ['b.json']], '同一个文件夹不清');
  fault('deny');
  assert.equal(await S.adoptRestoreFolder(B), true);
  fault('');
  assert.equal(S.getBackupFolder().dirUri, B.dirUri);
  assert.deepEqual([statusOf().held, statusOf().pinned], [undefined, undefined]);
  S.storage.removeItem('fitlog_backup_folder');
  assert.equal(await S.adoptRestoreFolder(FOLDER), true);
  assert.equal(S.getBackupFolder().dirUri, FOLDER.dirUri);
});

// 防 L-07：覆盖确认只报备份里的条数，用旧备份盖掉新数据时看不出来
await t('覆盖确认的对比：备份最后一场早于本机 → older；同一天、本机空库、备份空库的边界；带出两边的场数和最后一场', () => {
  const snap = (...ds) => ({ ...JSON.parse(fileText(new Date(), {})).snapshot, workouts: ds.map((d, i) => ({ id: `w${i}`, date: d })) });
  const parsed = (...ds) => D.parseBackupFile(JSON.stringify({ app: 'Fit Tracker', formatVersion: 2, exportedAt: '2026-11-01T10:00:00.000Z', snapshot: snap(...ds) }));
  const cmp = (b, l) => D.compareForOverwrite(parsed(...b), snap(...l));
  const d = (m, day, h = 12) => new Date(2026, m - 1, day, h).toISOString();
  const older = cmp([d(10, 20)], [d(10, 20), d(11, 5)]);
  assert.deepEqual([older.older, older.backupCount, older.localCount, older.backupLast, older.localLast], [true, 1, 2, d(10, 20), d(11, 5)]);
  assert.equal(older.backupAt, '2026-11-01T10:00:00.000Z');
  assert.equal(cmp([d(11, 5)], [d(10, 20)]).older, false, '备份更新');
  assert.equal(cmp([d(11, 5, 8)], [d(11, 5, 20)]).older, false, '同一天不算旧，不管几点');
  assert.equal(cmp([d(10, 1)], []).older, false, '本机空库没有可比的');
  assert.equal(cmp([], []).older, false);
  const empty = cmp([], [d(11, 5)]);
  assert.deepEqual([empty.older, empty.backupLast, empty.backupCount], [true, null, 0], '备份里一场都没有、本机有：算旧');
});

// 防：读到过期的回滚副本就当场删掉 —— 时钟调快过一次，副本就永远没了
await t('回滚副本过期只读成没有、不删；时间回到期限内又读得到', async () => {
  const row = { id: 'pre-import', createdAt: iso(8), snapshot: { workouts: [SEED[0]] } };
  await S.db.save('backups', row);
  assert.equal(await S.readRollback(), null);
  assert.equal((await S.db.getAll('backups')).length, 1);
  await S.db.save('backups', { ...row, createdAt: iso(1) });
  assert.equal((await S.readRollback())?.workouts, 1);
});

// 防：「重置」之后旧训练一直留在手机里；反过来删得太早，撤销就没了
await t('启动清理回滚副本：满 30 天才删；没到的、时间读不出来的留着', async () => {
  const left = async createdAt => {
    await S.db.save('backups', { id: 'pre-import', createdAt, snapshot: { workouts: [SEED[0]] } });
    await S.sweepOldRollback();
    return (await S.db.getAll('backups')).length;
  };
  assert.equal(await left(iso(29)), 1);
  assert.equal(await left('not-a-date'), 1);
  assert.equal(await left(iso(31)), 0);
});

// 防：手动导出的文件名用 UTC 日期，多伦多晚上 8 点后导出的写成第二天
await t('手动导出文件名按本地日期', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/Toronto';
  try {
    assert.equal(S.backupFileName(new Date(2026, 10, 23, 20, 30)), 'fitlog-export-2026-11-23.json');
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

// 防：手动导出名被改成自动备份的格式（fitlog-backup-…），存进备份文件夹后被保留规则当自动备份清掉；旧名 FitTracker_Backup_* 同理不能被认成自动备份
await t('手动导出名（新旧两种）不被自动备份的名字规则认出，保留规则不会动它们', () => {
  for (const name of [S.backupFileName(new Date(2026, 10, 23)), 'FitTracker_Backup_2026-11-23.json', 'fitlog-export-2026-11-23.json']) {
    assert.equal(S.parseAutoBackupName({ uri: 'u', name, size: 10, modified: 0 }), null, name);
  }
});

await t('安卓清单：系统云备份 / 旧版整机备份都排除 WebView 目录（重装不被还原成旧数据，C58）；设备直传不排除', async () => {
  const { readFileSync } = await import('node:fs');
  const main = join(ROOT, 'android/app/src/main');
  const manifest = readFileSync(join(main, 'AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  assert.match(manifest, /android:fullBackupContent="@xml\/backup_rules"/);
  const rules = readFileSync(join(main, 'res/xml/data_extraction_rules.xml'), 'utf8');
  assert.match(rules, /<cloud-backup>[\s\S]*<exclude domain="root" path="app_webview\/"\s*\/>[\s\S]*<\/cloud-backup>/);
  assert.doesNotMatch(rules, /<device-transfer>[\s\S]*app_webview/);
  assert.match(readFileSync(join(main, 'res/xml/backup_rules.xml'), 'utf8'), /<exclude domain="root" path="app_webview\/"\s*\/>/);
});
