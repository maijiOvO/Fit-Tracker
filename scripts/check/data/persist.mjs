/** 落盘与同步：启动迁移、拉取合并期间的写入、馆改名、墓碑和行同一个事务 */
import assert from 'node:assert/strict';
import { mem, t } from '../harness.mjs';
import { D, N, R, idb } from './_env.mjs';
import { SEED, iso, seedWorkout } from './_fixtures.mjs';

// ── 启动迁移碰到坏行不抛（上架审查 gap-r3-2#2）──────────────────────
await t('启动迁移：缺 exerciseTime 的照补，坏行（日期解析不了、exercises 缺失或不是数组）原样跳过，不抛', async () => {
  const ok = { ...SEED[0], exercises: SEED[0].exercises.map(({ exerciseTime: _t, ...e }) => e) };
  const bad = [
    { id: 'bad_date', userId: 'u_solo', date: 'not-a-date', exercises: [{ id: 'x', name: '深蹲', sets: [] }] },
    { id: 'bad_empty', userId: 'u_solo', date: '', exercises: [{ id: 'y', name: '深蹲', sets: [] }] },
    { id: 'bad_none', userId: 'u_solo', date: iso(1) },
    { id: 'bad_null', userId: 'u_solo', date: iso(1), exercises: null },
  ];
  for (const w of [ok, ...bad]) await D.db.save('workouts', w);
  await D.migrateLocalData();
  const rows = new Map((await D.db.getAll('workouts')).map(w => [w.id, w]));
  assert.equal(rows.get(ok.id).exercises[0].exerciseTime, new Date(ok.date).toISOString());
  for (const b of bad) assert.deepEqual(rows.get(b.id), b);
});

// 防：远端拉来的一行缺组 / 缺动作，首页「进行中」那张卡和加动作时找上一次都会抛，整页打不开
await t('读训练：缺的动作 / 组补成空的、行一条不少，能接着用；库里的坏行原样，好行是同一份', async () => {
  const at = new Date().toISOString();
  const bad = [
    { id: 'no_ex', date: iso(2) },
    { id: 'null_ex', date: iso(3), exercises: null },
    { id: 'no_sets', date: iso(1), startTime: at, updatedAt: at, exercises: [{ id: 'a', name: '卧推' }, null, { id: 'b', name: '深蹲', sets: [null, { id: 's', weight: 60, reps: 5 }] }] },
  ];
  for (const w of [SEED[0], ...bad]) await R.db.save('workouts', structuredClone(w));
  const got = new Map((await R.WP.readWorkouts()).map(w => [w.id, w]));
  assert.equal(got.size, 4);
  assert.deepEqual([got.get('no_ex').exercises, got.get('null_ex').exercises], [[], []]);
  assert.deepEqual(got.get('no_sets').exercises.map(e => e.sets.length), [0, 1]);
  assert.deepEqual(got.get(SEED[0].id), SEED[0]);
  const live = R.WP.findInProgress([...got.values()], 'no_sets');
  assert.equal(live.exercises.reduce((n, e) => n + e.sets.length, 0), 1);
  const rows = new Map((await R.db.getAll('workouts')).map(w => [w.id, w]));
  for (const b of bad) assert.deepEqual(rows.get(b.id), b);
});

// 防 scale-perf#1：单机版启动只在迁移写过库时才重读，迁移把「写过」报成没写，界面就停在迁移前的数据直到下次启动
await t('启动迁移：写过库返回 true、库里已改好；再跑一次没东西可改返回 false、库不变', async () => {
  const noTime = { ...SEED[0], id: 'w_notime', exercises: SEED[0].exercises.map(({ exerciseTime: _t, ...e }) => e) };
  const other = { ...SEED[1], id: 'w_other', userId: 'u_someone_else' };
  for (const w of [noTime, other]) await D.db.save('workouts', w);
  assert.equal(await D.migrateRecordsToSoloUserId(), true);
  assert.equal(await D.migrateLocalData(), true);
  const after = new Map((await D.db.getAll('workouts')).map(w => [w.id, w]));
  assert.equal(after.get('w_other').userId, 'u_solo');
  assert.ok(after.get('w_notime').exercises.every(e => e.exerciseTime));
  assert.equal(await D.migrateRecordsToSoloUserId(), false);
  assert.equal(await D.migrateLocalData(), false);
  assert.deepEqual(new Map((await D.db.getAll('workouts')).map(w => [w.id, w])), after);
});

await t('启动补动作时间：一批写完、不进用户开着的那一步 —— 按撤销只撤用户那一下', async () => {
  const J = D.undoJournal;
  const bare = id => ({ id, userId: 'u_solo', date: iso(400), title: id, exercises: [{ id: `${id}_x`, name: '硬拉', sets: [] }] });
  for (const id of ['o1', 'o2', 'o3']) await D.db.save('workouts', bare(id));
  const seeded = idb.writes('workouts');
  J.beginStep('改单位');
  D.storage.setItem('fitlog_unit', 'lbs');
  await D.migrateLocalData();
  J.beginStep('');
  assert.equal(idb.writes('workouts') - seeded, 1);
  const res = await J.undo();
  assert.deepEqual(res.stores, []);
  assert.ok((await D.db.getAll('workouts')).every(w => w.exercises[0].exerciseTime));
  J.clear();
});

// ── 拉取合并期间本机又存了东西 ──────────
const pullWhile = async (table, act) => {
  const remote = { ...(await N.collectLocalSnapshot()), weightLogs: [{ id: 'far', userId: 'u_solo', weight: 80, date: iso(1), updatedAt: iso(1) }] };
  const { fetch } = globalThis;
  const getAll = N.db.getAll;
  globalThis.fetch = async () => new Response(JSON.stringify(remote), { headers: { 'Content-Type': 'application/json' } });
  let armed = false;
  N.db.getAll = async n => {
    if (n === 'prs') armed = true; // 前面 userId 迁移也整表读，等到真正收快照那一轮
    const rows = await getAll.call(N.db, n);
    if (n === table && armed) await act();
    return rows;
  };
  try {
    return await N.pullAndMergeFitlogRemoteDetailed();
  } finally {
    globalThis.fetch = fetch;
    N.db.getAll = getAll;
  }
};
const near = { id: 'near', userId: 'u_solo', weight: 72, date: iso(0), updatedAt: iso(0) };
const weightIds = async () => (await N.db.getAll('weightLogs')).map(w => w.id).sort();

await t('拉取合并：读完本机之后、换表之前存的一笔体重、写的备注、删的一场都留着，服务器的也进来', async () => {
  await N.db.save('workouts', SEED[0]);
  let once = false;
  const r = await pullWhile('customExercises', async () => {
    if (once) return;
    once = true;
    await N.db.save('weightLogs', near);
    await N.db.delete('workouts', SEED[0].id);
    N.storage.setItem('fitlog_exercise_notes', JSON.stringify({ 硬拉: '新备注' }));
  });
  assert.equal(r.kind, 'merged');
  assert.deepEqual(await weightIds(), ['far', 'near']);
  assert.deepEqual(await N.db.getAll('workouts'), []);
  assert.deepEqual(JSON.parse(N.storage.getItem('fitlog_exercise_notes')), { 硬拉: '新备注' });
});

await t('拉取合并：换表那一刻已经发起、还没落地的写入也不丢', async () => {
  let once = false;
  let going;
  await pullWhile('scheduledWorkouts', async () => {
    if (once) return;
    once = true;
    going = N.db.save('weightLogs', near);
  });
  await going;
  assert.deepEqual(await weightIds(), ['far', 'near']);
});

await t('拉取合并：一直有新写入就放弃这次，不算拉成功（紧接着的推送会盖掉没合并的服务器数据）', async () => {
  let k = 0;
  const r = await pullWhile('customExercises', () => N.db.save('weightLogs', { ...near, id: `n${k++}` }));
  assert.equal(r.kind, 'locked');
  assert.equal((await weightIds()).length, k);
});

await t('改已存的一场里的一张卡：盖新的更新时间，另一台合并时取这份；没结束的旧场不盖（盖了会被自动收尾造出假组）', async () => {
  const cut = w => ({ ...w, exercises: [] });
  await R.db.save('workouts', SEED[0]);
  assert.equal(await R.patchSession(SEED[0].id, cut), true);
  const mine = await R.collectLocalSnapshot();
  assert.deepEqual(R.mergeLocalWithRemote({ ...mine, workouts: [SEED[0]] }, mine).workouts[0].exercises, []);
  const open = { ...SEED[1], status: undefined, finishedAt: undefined };
  await R.db.save('workouts', open);
  await R.patchSession(open.id, cut);
  assert.equal((await R.db.get('workouts', open.id)).updatedAt, open.updatedAt);
  assert.equal(await R.patchSession('没有这场', cut), false);
});

await t('启动迁移 userId：读整表的时候不压住撤销日志，这段时间里用户的改动照样能撤（上架审查 C19）', async () => {
  const J = D.undoJournal;
  J.clear();
  await D.db.save('workouts', { id: 'w_solo', userId: 'u_solo', exercises: [] });
  const getAll = D.db.getAll;
  let open;
  const gate = new Promise(r => (open = r));
  D.db.getAll = async n => (await gate, getAll.call(D.db, n));
  try {
    const mig = D.migrateRecordsToSoloUserId();
    await new Promise(r => setTimeout(r));
    J.beginStep('改单位');
    D.storage.setItem('fitlog_unit', 'lbs');
    await new Promise(r => setTimeout(r));
    assert.equal(J.getState().canUndo, true);
    open();
    await mig;
  } finally {
    D.db.getAll = getAll;
    J.clear();
  }
});

// ── 馆改名一次写完、被杀了能续（services/gymRename.ts，上架审查 C49）──────────
// 原来首选项和每场训练各写各的、中间没有「进行中」标记：被杀就停在「档案叫新名字、一部分训练还叫旧名字」
const RENAME_KEY = 'fitlog_gym_renames';
const gymRow = (id, gym) => ({ id, userId: 'u_solo', date: iso(1), title: id, gym, exercises: [] });
const gymsOf = async () => new Map((await D.db.getAll('workouts')).map(w => [w.id, w.gym]));

await t('馆改名续完：标记还在、首选项已挪 —— 库里还叫 A 的整批改成 C（半截已改的不重写），B 不动，标记摘掉；再跑一次什么都不写', async () => {
  const profile = D.defaultProfile('kg');
  D.writeAppPrefs({ gyms: { A: '', C: profile } }, 1);
  D.storage.setItem(RENAME_KEY, JSON.stringify([{ from: 'A', to: 'C', profile }]));
  for (const [id, gym] of [['a1', 'A'], ['a2', 'A'], ['a3', 'C'], ['b1', 'B']]) await D.db.save('workouts', gymRow(id, gym));
  const seeded = idb.writes('workouts');
  assert.equal(await D.resumeGymRenames(), 1);
  assert.deepEqual([...(await gymsOf())].sort(), [['a1', 'C'], ['a2', 'C'], ['a3', 'C'], ['b1', 'B']]);
  assert.equal(idb.writes('workouts') - seeded, 1, '剩下的两场一个事务写完');
  assert.equal(D.storage.getItem(RENAME_KEY), null);
  assert.equal(await D.resumeGymRenames(), 0);
  assert.equal(idb.writes('workouts') - seeded, 1, '幂等：第二次不再写库');
});

await t('馆改名续完：只记下了标记、首选项还没挪 —— 补一次挪档案和器械设置（A 留墓碑、A|… 的键挪到 C|…）', async () => {
  const profile = { ...D.defaultProfile('kg'), dumbbell: { v: 2, u: 'kg' } };
  D.writeAppPrefs({ gyms: { A: D.defaultProfile('kg') }, gymOverrides: { 'A|器械推肩|': { v: 4, u: 'kg' } } }, 1);
  D.storage.setItem(RENAME_KEY, JSON.stringify([{ from: 'A', to: 'C', profile }]));
  await D.db.save('workouts', gymRow('a1', 'A'));
  await D.resumeGymRenames();
  const p = D.readAppPrefs().appPrefs;
  assert.equal(p.gyms.A, '');
  assert.deepEqual(p.gyms.C, profile);
  assert.deepEqual(p.gymOverrides, { 'C|器械推肩|': { v: 4, u: 'kg' } });
  assert.equal((await gymsOf()).get('a1'), 'C');
});

// 防：并馆中途被杀，续完时按改名处理——把 A 的档案和器械设置挪到 C 上，盖掉 C 自己的
await t('并馆续完：只记下了标记、首选项还没动 —— A 留墓碑、A|… 的键丢掉，C 的档案和设置原样；训练改记到 C', async () => {
  const cProf = { ...D.defaultProfile('kg'), dumbbell: { v: 2, u: 'kg' } };
  D.writeAppPrefs({ gyms: { A: D.defaultProfile('lbs'), C: cProf }, gymOverrides: { 'A|器械推肩|': { v: 10, u: 'lbs' }, 'A|腿举|': { v: 20, u: 'lbs' }, 'C|器械推肩|': { v: 4, u: 'kg' } } }, 1);
  D.storage.setItem(RENAME_KEY, JSON.stringify([{ from: 'A', to: 'C', profile: cProf, merge: true }]));
  await D.db.save('workouts', gymRow('a1', 'A'));
  await D.resumeGymRenames();
  const p = D.readAppPrefs().appPrefs;
  assert.equal(p.gyms.A, '');
  assert.deepEqual(p.gyms.C, cProf);
  assert.deepEqual(p.gymOverrides, { 'C|器械推肩|': { v: 4, u: 'kg' } });
  assert.equal((await gymsOf()).get('a1'), 'C');
});

// 防：改名 / 并馆只改训练，计划和动作组合还指着旧馆名——下次编辑当成馆删了、开练选馆排不到前面
await t('馆改名续完：计划和动作组合记的馆一起改，别的馆的不动', async () => {
  const profile = D.defaultProfile('kg');
  D.writeAppPrefs({ gyms: { A: '', C: profile } }, 1);
  D.storage.setItem(RENAME_KEY, JSON.stringify([{ from: 'A', to: 'C', profile }]));
  const at = iso(1); // 只取一次：断言要比「原样没动」，两次取会差出几毫秒
  const row = (id, gym, status = 'planned') => ({ id, userId: 'u_solo', date: '', status, gym, exercises: [], bodyParts: [], createdAt: at, updatedAt: at });
  for (const r of [row('p1', 'A'), row('t1', 'A', 'template'), row('p2', 'B')]) await D.db.save('scheduledWorkouts', r);
  await D.resumeGymRenames();
  const got = new Map((await D.db.getAll('scheduledWorkouts')).map(r => [r.id, r]));
  assert.deepEqual(['p1', 't1', 'p2'].map(id => got.get(id).gym), ['C', 'C', 'B']);
  assert.ok(got.get('p1').updatedAt > at, '要带新的 updatedAt，同步才认这次改动');
  assert.equal(got.get('p2').updatedAt, at);
});

await t('馆改名写库：整批写失败一场都不改、标记留着下次续；改名只调一次整批写，工作台上那场（skipId）不在里面', async () => {
  const profile = D.defaultProfile('kg');
  D.writeAppPrefs({ gyms: { A: '', C: profile } }, 1);
  D.storage.setItem(RENAME_KEY, JSON.stringify([{ from: 'A', to: 'C', profile }]));
  for (const id of ['a1', 'a2', 'live']) await D.db.save('workouts', gymRow(id, 'A'));
  const saveMany = D.db.saveMany;
  D.db.saveMany = async () => {
    throw new Error('QuotaExceededError');
  };
  try {
    await assert.rejects(D.resumeGymRenames(), /QuotaExceededError/);
  } finally {
    D.db.saveMany = saveMany;
  }
  assert.deepEqual([...(await gymsOf()).values()], ['A', 'A', 'A']);
  assert.equal(JSON.parse(D.storage.getItem(RENAME_KEY)).length, 1);
  // 前一次失败不卡住后面的改名链
  let rows;
  D.db.saveMany = async (n, r) => {
    rows = r;
    return saveMany.call(D.db, n, r);
  };
  try {
    assert.equal(await D.renameGymRows('A', 'C', 'live'), 2);
  } finally {
    D.db.saveMany = saveMany;
  }
  assert.deepEqual(rows.map(w => w.id).sort(), ['a1', 'a2']);
  assert.equal((await gymsOf()).get('live'), 'A');
});

await t('馆连着改名、前一次写库失败：A→B 标记还挂着时改 B→C，库里还叫 A 的也改成 C，两条标记一起摘；后来又改的 C→A 不被顺手摘', async () => {
  const profile = D.defaultProfile('kg');
  D.writeAppPrefs({ gyms: { A: '', B: '', C: profile } }, 1);
  D.storage.setItem(RENAME_KEY, JSON.stringify([{ from: 'A', to: 'B', profile }, { from: 'B', to: 'C', profile }, { from: 'C', to: 'A', profile }]));
  for (const [id, gym] of [['a1', 'A'], ['b1', 'B'], ['x1', 'X']]) await D.db.save('workouts', gymRow(id, gym));
  assert.equal(await D.renameGymRows('B', 'C'), 2);
  D.unmarkGymRename({ from: 'B', to: 'C' });
  assert.deepEqual([...(await gymsOf())].sort(), [['a1', 'C'], ['b1', 'C'], ['x1', 'X']]);
  assert.deepEqual(
    JSON.parse(D.storage.getItem(RENAME_KEY)).map(m => `${m.from}→${m.to}`),
    ['C→A'],
  );
});

// 防：改名后几百毫秒内被杀，localStorage 的首选项和标记没落盘、库里训练却已改名（真机复现）——靠和训练同事务写进库的标记补回首选项
await t('馆改名：事务提交后 localStorage 整批没落盘 —— 下次启动按库里的标记补回首选项；再下次确认落盘后清掉标记，不再重做', async () => {
  const profile = { ...D.defaultProfile('kg'), dumbbell: { v: 2, u: 'kg' } };
  D.writeAppPrefs({ gyms: { A: D.defaultProfile('kg') } }, 1);
  const before = { ...Object.fromEntries(Object.entries({ ...localStorage })) };
  await D.db.save('workouts', gymRow('a1', 'A'));
  D.markGymRename({ from: 'A', to: 'C', profile });
  D.writeAppPrefs({ gyms: { A: '', C: profile } }, 2);
  await D.renameGymRows('A', 'C');
  D.unmarkGymRename({ from: 'A', to: 'C' });
  localStorage.clear();
  for (const [k, v] of Object.entries(before)) localStorage.setItem(k, v);
  assert.equal(await D.resumeGymRenames(), 1);
  const p = D.readAppPrefs().appPrefs;
  assert.equal(p.gyms.A, '');
  assert.deepEqual(p.gyms.C, profile);
  assert.equal((await gymsOf()).get('a1'), 'C');
  assert.equal(await D.resumeGymRenames(), 0);
  assert.deepEqual(await D.db.getAll('backups'), []);
});

// ── 墓碑跟它保护的行同一个事务落盘（B14：K-18 / K-05）。localStorage 晚落盘，「被杀」＝把它退回某一刻、库照旧 ──────
const disk = () => new Map(mem);
const killTo = snapshot => {
  mem.clear();
  for (const [k, v] of snapshot) mem.set(k, v);
};
/** 下次启动：index.tsx 挂 React 之前跑的收尾 */
const reboot = async () => {
  await R.FB.finishPendingOverwrite();
  await R.FB.finishPendingTombstones();
};
const tombs = () => R.T.readTombstones().workouts ?? [];
const rowIds = async () => (await R.db.getAll('workouts')).map(w => w.id).sort();
const mergeFrom = async rows => {
  const local = await R.collectLocalSnapshot();
  const merged = R.mergeLocalWithRemote(local, { ...local, workouts: rows, tombstones: {} }, { unionPrefs: true });
  return merged.workouts.map(w => w.id).sort();
};
const removeAsApp = id => R.db.delete('workouts', id);

await t('墓碑：删除 → 过一会儿撤销 → localStorage 落盘前被杀 → 重开后这场没有墓碑，合并旧备份不删它（K-18）', async () => {
  for (const w of SEED) await R.db.save('workouts', w);
  R.undoJournal.beginStep('删训练');
  await removeAsApp('seed_a');
  R.undoJournal.beginStep('');
  const written = disk(); // 删除时写的墓碑已经落盘
  await R.undoJournal.undo();
  assert.deepEqual(tombs(), []);
  killTo(written);
  await reboot();
  assert.ok((await rowIds()).includes('seed_a'));
  assert.deepEqual(tombs(), [], '撤销回来的这场还挂着墓碑');
  assert.ok((await mergeFrom(SEED)).includes('seed_a'), '合并恢复把本机这场删掉了');
});

await t('墓碑：删除、重做删除后墓碑还没落盘就被杀 → 重开后墓碑在，合并旧备份不把它带回来', async () => {
  for (const w of SEED) await R.db.save('workouts', w);
  const before = disk();
  R.undoJournal.beginStep('删训练');
  await removeAsApp('seed_a');
  R.undoJournal.beginStep('');
  killTo(before);
  await reboot();
  assert.deepEqual(tombs(), ['seed_a']);
  assert.ok(!(await mergeFrom(SEED)).includes('seed_a'));
  // 确认落过盘的下一次启动清掉标记行，之后不再重放
  await reboot();
  assert.equal((await R.db.getAll('backups')).length, 0);

  R.undoJournal.clear();
  R.undoJournal.beginStep('删训练');
  await removeAsApp('seed_b');
  R.undoJournal.beginStep('');
  await R.undoJournal.undo();
  const undone = disk();
  await R.undoJournal.redo();
  killTo(undone);
  await reboot();
  assert.ok(tombs().includes('seed_b'), '重做删掉的这场没有墓碑');
});

await t('墓碑：本机还活着的行不被本机墓碑删掉（已经留下残余墓碑的手机）', async () => {
  for (const w of SEED) await R.db.save('workouts', w);
  R.T.writeTombstones({ workouts: ['seed_a', 'seed_zz'] });
  const ids = await mergeFrom([...SEED, { ...SEED[0], id: 'seed_zz' }]);
  assert.ok(ids.includes('seed_a'));
  assert.ok(!ids.includes('seed_zz'), '本机没有的、记过墓碑的照旧不捞回');
});

await t('并入 / 吸收：合并后那行和被并那行的删除是一个事务，中途断掉两行都没变（K-05）', async () => {
  for (const w of SEED) await R.db.save('workouts', w);
  const merged = { ...SEED[0], exercises: [...SEED[0].exercises, ...SEED[1].exercises] };
  idb.ctl.failDelete = 'seed_b';
  await assert.rejects(R.writeAbsorbed(merged, 'seed_b', false));
  const rows = await R.db.getAll('workouts');
  assert.equal(rows.find(w => w.id === 'seed_a').exercises.length, 1, '合并后那行先写进去了');
  assert.ok(rows.some(w => w.id === 'seed_b'));
  assert.deepEqual(tombs(), []);
});

// ── 工作台指针、计划状态和训练行同一个事务（B16：K-19 / K-11） ──────────────────────
const openSession = (id, extra = {}) => ({
  id, userId: 'u_solo', date: iso(0), startTime: iso(0), updatedAt: new Date().toISOString(),
  exercises: [{ id: `${id}_ex`, name: '杠铃深蹲', sets: [{ id: `${id}_s`, weight: 60, reps: 5 }] }], ...extra,
});
const inProgress = async () => R.WP.findInProgress(await R.db.getAll('workouts'), await R.WP.readActiveId())?.id ?? null;

await t('工作台指针：开练写第一组后 localStorage 没落盘就被杀 → 重开照样接回这场（K-19）', async () => {
  await R.WP.writeBench(openSession('prev', { finishedAt: iso(0), status: 'completed' }));
  const onDisk = disk(); // 盘上记的还是上一场
  await R.WP.writeBench(openSession('now'));
  killTo(onDisk);
  assert.equal(await inProgress(), 'now');
});

await t('工作台指针：旧版本只记在 localStorage 的照样认；整份改写摘掉后失败能放回', async () => {
  await R.db.save('workouts', openSession('old'));
  await R.db.save('workouts', openSession('other'));
  R.storage.setItem('fitlog_active_workout', 'old');
  assert.equal(await R.WP.readActiveId(), 'old');
  await R.WP.writeBench(openSession('now'));
  const restore = await R.WP.dropActiveId();
  assert.equal(await R.WP.readActiveId(), null);
  await restore();
  assert.equal(await R.WP.readActiveId(), 'now');
});

const PLAN = { id: 'plan1', date: '2026-12-01', status: 'planned', title: '腿', exercises: [], createdAt: iso(1), updatedAt: iso(1) };
const planNow = async () => (await R.db.getAll('scheduledWorkouts'))[0];

await t('结束带计划的训练：训练和计划是一个事务，计划写不进去时两边都没变（K-11）', async () => {
  await R.db.save('scheduledWorkouts', PLAN);
  await R.db.save('workouts', openSession('w1', { fromSchedule: { scheduleId: 'plan1' } }));
  const done = openSession('w1', { fromSchedule: { scheduleId: 'plan1' }, finishedAt: iso(0), status: 'completed' });
  idb.ctl.failPut = 'plan1';
  await assert.rejects(R.writeFinished(done, false));
  assert.equal((await R.db.getAll('workouts'))[0].finishedAt, undefined, '训练先记成结束了');
  idb.ctl.failPut = null;
  await R.writeFinished(done, false);
  assert.deepEqual([(await planNow()).status, (await planNow()).linkedWorkoutId], ['completed', 'w1']);
  // 自动收尾不改指已经完成的计划；手动结束按最新的这场记
  await R.writeFinished({ ...done, id: 'w2' }, true);
  assert.equal((await planNow()).linkedWorkoutId, 'w1');
});

await t('删掉完成过计划的训练：删除和计划退回是一个事务；撤销两边一起回来（K-11）', async () => {
  await R.db.save('scheduledWorkouts', { ...PLAN, status: 'completed', linkedWorkoutId: 'w1' });
  await R.db.save('workouts', openSession('w1', { finishedAt: iso(0), status: 'completed' }));
  idb.ctl.failPut = 'plan1';
  await assert.rejects(R.removeSession('w1'));
  assert.equal((await R.db.getAll('workouts')).length, 1, '训练先删掉了');
  assert.deepEqual(tombs(), []);
  idb.ctl.failPut = null;
  R.undoJournal.beginStep('删训练');
  await R.removeSession('w1');
  R.undoJournal.beginStep('');
  assert.deepEqual([(await planNow()).status, (await planNow()).linkedWorkoutId], ['planned', undefined]);
  await R.undoJournal.undo();
  assert.deepEqual([(await planNow()).status, (await R.db.getAll('workouts')).length, tombs()], ['completed', 1, []]);
});

// ── 馆改名的历史训练归到发起它的那一步（上架审查 K-04）──────────────
/** 照改名的手势：开一步、改首选项、发起整批改训练（它要先读两次库，行晚一步才落） */
const startRename = async () => {
  R.storage.setItem('fitlog_app_prefs', '{"gym":"旧馆"}');
  await R.db.save('workouts', { ...SEED[0], gym: '旧馆' });
  R.undoJournal.beginStep('改名');
  R.storage.setItem('fitlog_app_prefs', '{"gym":"新馆"}');
  return { rows: R.renameGymRows('旧馆', '新馆') };
};
const renamed = async () => [R.storage.getItem('fitlog_app_prefs'), (await R.db.getAll('workouts'))[0].gym];

await t('撤销馆改名：训练行落地前又点了别处，撤销那一步时档案和历史训练一起回去', async () => {
  const { rows } = await startRename();
  R.undoJournal.beginStep('别处');
  await rows;
  await R.undoJournal.undo();
  assert.deepEqual(await renamed(), ['{"gym":"旧馆"}', '旧馆']);
  await R.undoJournal.redo();
  assert.deepEqual(await renamed(), ['{"gym":"新馆"}', '新馆']);
});

await t('撤销馆改名：训练行落地前就按撤销，等它落下再整步撤回', async () => {
  const { rows } = await startRename();
  const undone = R.undoJournal.undo();
  await rows;
  await undone;
  assert.deepEqual(await renamed(), ['{"gym":"旧馆"}', '旧馆']);
});

// 防 F-13：旧组补号分成几次写，撤销一次只退得回一部分
await t('旧组补号整批是一步：撤销一次全部回到没号', async () => {
  const rows = ['p1', 'p2'].map((id, i) => seedWorkout(id, i + 1, '背', '引体向上', [[20, 5]]));
  await R.db.saveMany('workouts', rows);
  const modes = async () => (await R.db.getAll('workouts')).map(w => w.exercises[0].sets[0].bodyweightMode ?? '').sort();
  R.undoJournal.beginStep('补号');
  await R.db.saveMany('workouts', R.signLegacySets(rows, () => true, 'assisted').rows);
  R.undoJournal.beginStep('');
  assert.deepEqual(await modes(), ['assisted', 'assisted']);
  await R.undoJournal.undo();
  assert.deepEqual(await modes(), ['', '']);
});
