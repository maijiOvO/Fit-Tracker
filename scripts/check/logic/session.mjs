/** 一场训练的起止：时长、改日期、补录、草稿槽、自动收尾、并入上一场、继续这场 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';

// 防真机第 25 批：「继续这场」只看 finishedAt 离现在多近 —— 编辑旧训练把日期改到今天晚些时候，finishedAt 被压到现在，旧场冒出「继续这场」
t('继续这场：只给这台设备上刚点结束、结束时刻没再改过的场；改日期被压到现在的旧场不给', () => {
  const at = iso => Date.parse(iso);
  const now = at('2026-11-25T04:45:00Z');
  const old = { id: 'old', date: '2026-11-23T23:30:00Z', startTime: '2026-11-23T23:30:00Z', finishedAt: '2026-11-24T00:30:00Z', title: '', exercises: [] };
  const edited = L.redateEdited(old, new Date(at('2026-11-25T04:55:00Z')), new Date(now));
  assert.equal(edited.finishedAt, new Date(now).toISOString(), '前提：redateEdited 把 finishedAt 压到现在');
  const a = { id: 'a', finishedAt: '2026-11-25T04:38:00.000Z' };
  const b = { id: 'b', finishedAt: '2026-11-25T04:40:00.000Z' };
  assert.equal(L.canResumeFinished(edited, [a, b], now), false, '刚点结束的是别的场');
  assert.equal(L.canResumeFinished(edited, [{ id: 'old', finishedAt: old.finishedAt }], now), false, '这场以前点过结束，结束时刻后来被改了');
  assert.equal(L.canResumeFinished(edited, [], now), false, '本机没记过');
  assert.equal(L.canResumeFinished(a, [a, b], now), true, '结束 A 之后又结束了 B，A 照样能接回');
  assert.equal(L.canResumeFinished(b, [a, b], at('2026-11-25T04:50:01Z')), false, '过了 10 分钟');
});

t('继续这场接回哪一份（B40 D-03）：快照的 id 和 finishedAt 都对得上、没过 10 分钟就接结束前的工作台，否则接入册的记录', () => {
  // 防的错：接回的是入册后的记录，底稿全成了已做、指针到底、空卡没了
  const at = iso => Date.parse(iso);
  const rec = { id: 'w1', date: '2026-12-08T10:00:00Z', title: 'T', finishedAt: '2026-12-08T11:00:00.000Z', exercises: [{ id: 'recorded' }] };
  const bench = [{ id: 'bench1' }, { id: 'bench2' }];
  const row = { id: 'finish-bench:w1', finishedAt: rec.finishedAt, exercises: bench };
  const now = at('2026-12-08T11:05:00Z');
  assert.deepEqual(L.resumeSource(rec, row, now).exercises, bench);
  assert.equal(L.resumeSource(rec, row, now).title, 'T', '记录上的别的字段照用记录的');
  assert.equal(L.resumeSource(rec, { ...row, finishedAt: '2026-12-08T10:59:00.000Z' }, now), rec, '结束时刻对不上（后来改过 / 又结束过一次）');
  assert.equal(L.resumeSource(rec, { ...row, id: 'finish-bench:w2' }, now), rec, '不是这一场的');
  assert.equal(L.resumeSource(rec, row, at('2026-12-08T11:10:01Z')), rec, '过了 10 分钟');
  assert.equal(L.resumeSource(rec, undefined, now), rec, '没有快照（旧版本结束的、本机没留）');
});

// ── 训练时长（刊末页 / 时间线 / CSV 同一口径）──────────────────────────
t('训练时长：finishedAt − startTime 按整分截断（计时器的读法，不四舍五入）；不到 1 分（补记）和超过 12 小时（忘了结束）都不显示；没 finishedAt 的退回旧版导入写的 duration 秒；什么都没有就没有', () => {
  const T0 = '2026-10-21T18:00:00.000Z';
  const plus = (min, sec = 0) => new Date(Date.parse(T0) + min * 60000 + sec * 1000).toISOString();
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(47, 20) }), 47);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(47, 40) }), 47);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(0, 50) }), null);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(12 * 60 + 1) }), null);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(12 * 60) }), 720);
  // finishedAt 在 startTime 之前（改过日期的脏数据）：不编
  assert.equal(L.sessionDurationMin({ startTime: plus(10), finishedAt: T0 }), null);
  // v2.1.0 / v2.2.0：导入时写 duration，对刚练完的导入场点「继续」会摘掉 finishedAt；之后没再结束的场只剩 duration。有 finishedAt 时以时间差为准
  assert.equal(L.sessionDurationMin({ startTime: T0, duration: 65 * 60 }), 65);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(47), duration: 65 * 60 }), 47);
  assert.equal(L.sessionDurationMin({ duration: 30 }), null);
  assert.equal(L.sessionDurationMin({ startTime: T0 }), null);
  assert.equal(L.sessionDurationMin({}), null);
});

// ── 改日期、兜底标题 ──────────────────────────────
t('编辑态改日期整场平移：date / startTime 同一分钟不漂、finishedAt / 动作时间同一平移量、时长不变、兜底标题换日期；选「现在」整场不晚于现在（C23 / C25 / C95）', () => {
  const w = {
    id: 'w', title: '训练 2026/11/20',
    date: '2026-11-20T10:03:27.120Z', startTime: '2026-11-20T10:03:27.118Z',
    finishedAt: '2026-11-20T11:15:59.000Z', endTime: '2026-11-20T11:15:59.000Z',
    exercises: [{ id: 'e1', exerciseTime: '2026-11-20T10:05:00.000Z', sets: [] }, { id: 'e2', sets: [] }],
  };
  const now = new Date('2026-11-24T12:00:00.000Z');
  assert.equal(L.sessionDurationMin(w), 72);
  const picked = new Date(2026, 9, 15, 18, 3);
  const m = L.redateEdited(w, picked, now);
  const hm = iso => { const d = new Date(iso); return `${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`; };
  assert.equal(hm(m.date), '10-15 18:3');
  assert.equal(hm(m.startTime), '10-15 18:3', 'startTime 不显示成早一分钟');
  const delta = Date.parse(m.date) - Date.parse(w.date);
  assert.equal(Date.parse(m.finishedAt) - Date.parse(w.finishedAt), delta);
  assert.ok(!('endTime' in m), '旧版导入写的 endTime 不留着过时值');
  assert.equal(Date.parse(m.exercises[0].exerciseTime) - Date.parse(w.exercises[0].exerciseTime), delta);
  assert.equal(m.exercises[1].exerciseTime, undefined);
  assert.equal(L.sessionDurationMin(m), 72);
  assert.equal(m.title, '训练 2026/10/15');
  const toNow = L.redateEdited(w, now, now);
  assert.ok(Date.parse(toNow.finishedAt) <= now.getTime(), 'finishedAt 不落在未来');
  assert.ok(Date.parse(toNow.date) <= now.getTime());
  assert.equal(L.sessionDurationMin(toNow), 72);
  assert.equal(L.redateEdited({ ...w, title: '练胸' }, picked, now).title, '练胸');
});

t('编辑态改日期：离 date 超过 12 小时的时刻（补录的 finishedAt、旧版改过日期分叉的 startTime）不拖住平移，选的日期照样生效（C25 审查）', () => {
  const L0 = (mo, d, h, mi = 0) => new Date(2026, mo - 1, d, h, mi);
  const iso = (...a) => L0(...a).toISOString();
  const hm = s => { const d = new Date(s); return `${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`; };
  const now = L0(11, 24, 21);
  // 11-24 20:00 训练中补录到 11-10 18:00：没有 startTime，结束时 finishedAt 写成录入那一刻
  const backfill = {
    id: 'b', title: '练腿', date: iso(11, 10, 18), finishedAt: iso(11, 24, 20), endTime: iso(11, 24, 20),
    exercises: [{ id: 'e', exerciseTime: iso(11, 10, 18, 5), sets: [] }],
  };
  const b = L.redateEdited(backfill, L0(11, 15, 18), now);
  assert.equal(hm(b.date), '11-15 18:0', '选的日期生效');
  assert.equal(hm(b.exercises[0].exerciseTime), '11-15 18:5');
  assert.ok(Date.parse(b.finishedAt) <= now.getTime(), 'finishedAt 不落在未来');
  // 往前挪：同一段一起平移
  const back = L.redateEdited(backfill, L0(11, 5, 18), now);
  assert.equal(hm(back.date), '11-5 18:0');
  assert.equal(Date.parse(back.finishedAt), Date.parse(backfill.finishedAt) - 5 * 86_400_000);
  // 实际 11-20 练、旧版只把 date 改到了 10-15：现在改到 11-22
  const forked = {
    id: 'f', title: '练背', date: iso(10, 15, 18), startTime: iso(11, 20, 18), finishedAt: iso(11, 20, 19, 12),
    exercises: [{ id: 'e', exerciseTime: iso(11, 20, 18, 5), sets: [] }],
  };
  const f = L.redateEdited(forked, L0(11, 22, 18), now);
  assert.equal(hm(f.date), '11-22 18:0', '选的日期生效');
  assert.ok(Date.parse(f.startTime) <= now.getTime() && Date.parse(f.finishedAt) <= now.getTime());
  assert.equal(L.sessionDurationMin(f), 72, '时长不变');
  // 选「现在」：整场贴着 date 的时刻照样不晚于现在
  const toNow = L.redateEdited(backfill, now, now);
  assert.ok(Date.parse(toNow.exercises[0].exerciseTime) <= now.getTime());
});

t('兜底标题：中英两种格式都认、不看当前语言，自定义标题不认；换日期保持原来的语言（C95）', () => {
  assert.equal(L.isDefaultTitle('训练 2026/11/23'), true);
  assert.equal(L.isDefaultTitle('Workout Nov 23, 2026'), true);
  for (const s of ['练胸', '训练 A', '', undefined, 'Workout A']) assert.equal(L.isDefaultTitle(s), false, String(s));
  const d = new Date(2026, 9, 15, 18, 0);
  assert.equal(L.retitleForDate('Workout Nov 23, 2026', d), 'Workout Oct 15, 2026');
  assert.equal(L.retitleForDate('训练 2026/11/23', d), '训练 2026/10/15');
  assert.equal(L.retitleForDate('练胸', d), '练胸');
});

t('接回来的场改日期：兜底标题换成新日期、自己起的不动；动作时间不跑到将来，开练时刻就是选的那一刻（67）', () => {
  const now = new Date(2026, 10, 13, 15, 5);
  const w = {
    id: 'r', title: L.recordedTitle('', true, new Date(2026, 10, 12, 14, 0).toISOString()), date: new Date(2026, 10, 12, 14, 0).toISOString(),
    exercises: [{ id: 'e1', exerciseTime: new Date(2026, 10, 12, 14, 10).toISOString(), sets: [] }, { id: 'e2', exerciseTime: new Date(2026, 10, 12, 15, 0).toISOString(), sets: [] }],
  };
  const picked = new Date(2026, 10, 13, 14, 30);
  const r = L.redateLiveSession(w, picked, now);
  assert.equal(r.title, L.recordedTitle('', true, picked.toISOString()));
  assert.equal(r.date, picked.toISOString());
  assert.deepEqual(r.exercises.map(e => e.exerciseTime), [new Date(2026, 10, 13, 14, 40).toISOString(), now.toISOString()]);
  assert.equal(L.redateLiveSession({ ...w, title: '推日' }, picked, now).title, '推日');
});

// ── 补录（训练中把这场改到过去）──────────────────────────
t('补录：挪到过去后不显示时长（结束时刻减录入时刻不是练了多久）、动作时间跟着平移；判纪录 / 期号 / 上次只看这场日期之前的', () => {
  const live = {
    id: 'now', title: '', date: '2026-11-13T10:00:00.000Z', startTime: '2026-11-13T10:00:00.000Z',
    exercises: [{ id: 'e1', exerciseTime: '2026-11-13T10:05:00.000Z', sets: [] }, { id: 'e2', sets: [] }],
  };
  assert.equal(L.isBackdated(live), false);
  const NOW_LIVE = new Date('2026-11-13T10:30:00.000Z');
  const moved = L.redateLiveSession(live, new Date('2026-11-12T18:00:00.000Z'), NOW_LIVE);
  assert.equal(moved.date, '2026-11-12T18:00:00.000Z');
  assert.equal(moved.exercises[0].exerciseTime, '2026-11-12T18:05:00.000Z');
  assert.equal(moved.exercises[1].exerciseTime, undefined);
  assert.equal(L.isBackdated(moved), true);
  assert.equal(L.sessionDurationMin({ ...moved, finishedAt: '2026-11-13T10:12:00.000Z' }), null);
  // 再挪一次：从挪过的时刻接着平移
  assert.equal(L.redateLiveSession(moved, new Date('2026-11-11T18:00:00.000Z'), NOW_LIVE).exercises[0].exerciseTime, '2026-11-11T18:05:00.000Z');
  // 没分到 id 的空工作台不算补录
  assert.equal(L.isBackdated({ id: '', date: live.date, exercises: [] }), false);
  const ws = [
    { id: 'later', date: '2026-11-12T20:00:00.000Z' },
    { id: 'moved', date: '2026-11-12T18:00:00.000Z' },
    { id: 'earlier', date: '2026-11-10T18:00:00.000Z' },
  ];
  assert.deepEqual(L.sessionsBefore(ws, { id: 'moved', date: '2026-11-12T18:00:00.000Z' }).map(w => w.id), ['earlier']);
});

t('开练时刻重打：选馆后隔夜 / 隔几小时才第一次做组或改数，date / startTime 改成那一刻、动作时间挪过去，不算补录；其余情况原样返回同一个对象（C87）', () => {
  const L0 = (mo, d, h, mi = 0) => new Date(2026, mo - 1, d, h, mi);
  const iso = (...a) => L0(...a).toISOString();
  const ghosts = id => [{ id: id + '1', weight: 60, reps: 8, ghost: true }, { id: id + '2', weight: 60, reps: 8, ghost: true }];
  // 昨天 22:00 选了馆、铺好底稿卡；第二张是今早 06:58 才加的
  const prev = {
    id: 'w', title: '', date: iso(11, 23, 22), startTime: iso(11, 23, 22),
    exercises: [{ id: 'a', exerciseTime: iso(11, 23, 22, 1), sets: ghosts('a') }, { id: 'b', exerciseTime: iso(11, 24, 6, 58), sets: ghosts('b') }],
  };
  const now = L0(11, 24, 7).getTime();
  const withSet = (w, patch) => ({ ...w, exercises: [{ ...w.exercises[0], sets: [{ ...w.exercises[0].sets[0], ...patch }, w.exercises[0].sets[1]] }, ...w.exercises.slice(1)] });
  // 改了第一组的次数（还是底稿，记了 touched）
  const touched = withSet(prev, { reps: 10, touched: { reps: true } });
  const r = L.restampStaleStart(prev, touched, now, null);
  assert.equal(r.date, new Date(now).toISOString());
  assert.equal(r.startTime, r.date);
  assert.deepEqual(r.exercises.map(e => e.exerciseTime), [r.date, r.date], '动作时间挪到新的开练时刻：昨晚加的不留在前一天，今早加的也不平移到未来');
  assert.equal(r.exercises[0].sets[0].reps, 10, '这一下的改动照样在');
  assert.equal(L.isBackdated(r), false, '不是补录');
  assert.equal(L.sessionDurationMin({ ...r, finishedAt: new Date(now + 50 * 60_000).toISOString() }), 50);
  // 只点组号描实（ghost:false、没有 touched）同样算第一次动手
  assert.equal(L.restampStaleStart(prev, withSet(prev, { ghost: false }), now, null).startTime, new Date(now).toISOString());
  // 以下都原样返回同一个对象
  const same = (p, n, at, why) => assert.equal(L.restampStaleStart(p, n, at, null), n, why);
  same(prev, { ...prev, exercises: [...prev.exercises, { id: 'c', sets: ghosts('c') }] }, now, '只加一张全是底稿的卡');
  same(r, withSet(r, { weight: 62.5, touched: { reps: true, weight: true } }), now + 5 * 60_000, '重打之后再改');
  same(touched, withSet(touched, { ghost: false }), now, '之前已经改过数');
  same(prev, touched, Date.parse(prev.startTime) + 20 * 60_000, '开练 20 分钟内');
  same(prev, touched, Date.parse(prev.startTime) + L.STALE_START_MS - 1, '差 1 毫秒不到阈值');
  const backfilled = L.redateLiveSession(prev, L0(11, 20, 18), L0(12, 31, 0));
  same(backfilled, withSet(backfilled, { reps: 10, touched: { reps: true } }), now, '补录的场（没有 startTime）');
  same(prev, { ...touched, id: 'other' }, now, '换了一场');
  same({ ...prev, id: '' }, { ...touched, id: '' }, now, '没分到 id 的空工作台');
});

t('开练时刻只在第一次动手时重打：做过组后又全退回底稿（书签拖过头、删掉唯一做过组的卡）再做，不再重打；撤销第一次动手后再做照样重打（D6 审查）', () => {
  const L0 = (h, mi = 0) => new Date(2026, 10, 24, h, mi);
  const ghost = { id: 's1', weight: 60, reps: 8, ghost: true };
  const base = { id: 'w', title: '', date: L0(18).toISOString(), startTime: L0(18).toISOString(), exercises: [{ id: 'a', exerciseTime: L0(18, 1).toISOString(), sets: [ghost] }] };
  const at = (sets, w = base) => ({ ...w, exercises: [{ ...w.exercises[0], sets }] });
  // WorkoutContext 每换一次工作台就 settleStart 一次；这里按同样的顺序走
  const settleSeq = (s, ws) => ws.reduce((acc, w) => L.settleStart(w, acc), s);
  let settled = settleSeq(null, [base]);
  // 18:05 点组号描实第一组：不到阈值，不重打，开练时刻就此定下
  const done = at([{ ...ghost, ghost: false }]);
  assert.equal(L.restampStaleStart(base, done, L0(18, 5).getTime(), settled), done);
  settled = settleSeq(settled, [done]);
  // 19:10 书签拖到第一张卡顶上：全部退回底稿（值保留、没有 touched）；19:11 再描实
  const reverted = at([ghost]);
  settled = settleSeq(settled, [reverted]);
  const redone = at([{ ...ghost, ghost: false }]);
  assert.equal(L.restampStaleStart(reverted, redone, L0(19, 11).getTime(), settled), redone, '做过组之后全退回底稿再做：开练时刻和动作时间都不动');
  // 选馆隔夜才第一次描实：重打；撤销这一下（工作台整份换回去，开练时刻也回去）后再描实，照样重打成新的那一刻
  const stale = { ...base, date: L0(6).toISOString(), startTime: L0(6).toISOString() };
  let s2 = settleSeq(null, [stale]);
  const first = L.restampStaleStart(stale, at([{ ...ghost, ghost: false }], stale), L0(9).getTime(), s2);
  assert.equal(first.startTime, L0(9).toISOString());
  s2 = settleSeq(s2, [first, stale]);
  assert.equal(L.restampStaleStart(stale, at([{ ...ghost, ghost: false }], stale), L0(9, 2).getTime(), s2).startTime, L0(9, 2).toISOString(), '撤销了第一次动手，再做才是第一次');
});

// ── 编辑旧训练的草稿槽（上架审查 C28）：被杀后重开只接回「还对得上原记录、真改过」的草稿，坏槽不让启动崩 ──────────
t('编辑草稿槽：对得上原记录且改过才接回；原记录被改 / 没了 / 槽坏了 / 没改动都不接回；删光动作的草稿也接回', () => {
  // 防的错：不校验就接回，会把启动迁移改过的原记录盖回旧样子（旧数据复活）、坏行让启动抛错、没改动也停在编辑页
  const orig = {
    id: 'w1', title: '腿日', date: '2026-11-20T09:00:00.000Z', gym: '甲馆', notes: '备注',
    exercises: [{ id: 'e1', name: '深蹲', sets: [{ id: 's1', weight: 100, reps: 5 }] }],
  };
  const draft = structuredClone(orig);
  draft.exercises[0].sets[0].reps = 6;
  const row = { id: L.WP.EDIT_DRAFT_ID, base: L.editKey(orig), draft };
  assert.equal(L.WP.resumableEditDraft(row, orig)?.draft.exercises[0].sets[0].reps, 6);
  const changed = structuredClone(orig);
  changed.exercises[0].sets[0].reps = 7;
  assert.equal(L.WP.resumableEditDraft(row, changed), null, '原记录后来被改过');
  assert.equal(L.WP.resumableEditDraft(row, undefined), null, '原记录没了');
  for (const bad of [null, 'x', { draft }, { base: 1, draft }, { base: row.base, draft: { ...draft, exercises: 'x' } }, { base: row.base, draft: { exercises: [] } }]) {
    assert.equal(L.WP.resumableEditDraft(bad, orig), null, `坏槽 ${JSON.stringify(bad)?.slice(0, 40)}`);
  }
  assert.equal(L.WP.resumableEditDraft({ ...row, draft: structuredClone(orig) }, orig), null, '草稿没改动');
  assert.ok(L.WP.resumableEditDraft({ ...row, draft: { ...draft, exercises: [] } }, orig), '删光动作的草稿');
  // 槽要经过 IndexedDB 的结构化克隆 / JSON 往返，比较键不能因此变
  assert.equal(L.editKey(JSON.parse(JSON.stringify(orig))), row.base);
  assert.equal(L.editKey(structuredClone(orig)), row.base);
});

// 防：比较键的算法一变（比如把没人写的 tags 从里面去掉），升级那一刻没保存的编辑全部对不上、被清掉。base 是旧版真存进槽里的字串，不现算
t('编辑草稿槽：旧版存下的 base 照样认得出，升级不丢没保存的编辑', () => {
  const orig = {
    id: 'w1', title: '腿日', date: '2026-11-20T09:00:00.000Z', gym: '甲馆', notes: '', duration: 0, tags: ['subLegs'],
    exercises: [{ id: 'e1', name: '跑步机', category: 'CARDIO', tags: ['tagMachine'], sets: [{ id: 's1', weight: 0, reps: 0, distance: 5, distanceUnit: 'km' }] }],
  };
  const base = '{"date":"2026-11-20T09:00:00.000Z","exercises":[{"category":"CARDIO","id":"e1","name":"跑步机","sets":[{"distance":5,"distanceUnit":"km","id":"s1","reps":0,"weight":0}],"tags":["tagMachine"]}],"gym":"甲馆","notes":"","tags":["subLegs"],"title":"腿日"}';
  const plain = '{"date":"2026-11-20T09:00:00.000Z","exercises":[{"category":"CARDIO","id":"e1","name":"跑步机","sets":[{"distance":5,"distanceUnit":"km","id":"s1","reps":0,"weight":0}],"tags":["tagMachine"]}],"gym":"甲馆","notes":"","tags":[],"title":"腿日"}';
  const edited = w => ({ ...w, notes: '改过' });
  assert.ok(L.WP.resumableEditDraft({ base, draft: edited(orig) }, orig), '带旧字段的场');
  const { tags: _t, duration: _d, ...now } = orig;
  assert.ok(L.WP.resumableEditDraft({ base: plain, draft: edited(now) }, now), '不带 tags 的场');
});

// ── 忘了结束的训练要真的过期（审查 Fm0）：内容没变的自动落盘不重写、不刷新 updatedAt ──────────
await t('工作台落盘：接回来的那场只切后台 / 列表刷新不重写；改了内容才写并刷新 updatedAt；写失败下次同一份照原 updatedAt 重写；13 小时没改过的不再接回', async () => {
  const H = 3600000;
  const at = h => new Date(Date.now() - h * H).toISOString();
  const writes = [];
  let fail = false;
  const saver = L.WP.createWorkbenchSaver(async w => {
    writes.push(w);
    if (fail) throw new Error('quota');
  });
  const ex = [{ id: 'e', name: '深蹲', sets: [] }];
  const old = { id: 'w_old', date: at(14), startTime: at(14), updatedAt: at(11), exercises: ex };
  saver.adopt(old);
  saver.save(old); // 切后台
  saver.save(old); // 列表刷新让 App 的落盘 effect 再跑一次
  assert.equal(writes.length, 0, '内容没变不该写');
  // 库里那份因此停在 13 小时前：不再接回（哪怕它是记着的 activeId）
  assert.equal(L.WP.findInProgress([{ ...old, updatedAt: at(13) }], 'w_old'), null);
  assert.equal(L.WP.findInProgress([old], 'w_old')?.id, 'w_old');

  const edited = { ...old, notes: '改了' };
  saver.save(edited);
  assert.equal(writes.length, 1);
  assert.ok(Date.now() - Date.parse(writes[0].updatedAt) < 1000, '改了内容 → updatedAt 是现在');
  await Promise.resolve();
  saver.save(edited);
  assert.equal(writes.length, 1, '同一份写成功后不再写');

  fail = true;
  const edited2 = { ...edited, notes: '又改' };
  saver.save(edited2);
  await new Promise(r => setTimeout(r, 0));
  fail = false;
  saver.save(edited2); // 上次没写进去：重写，updatedAt 不变
  assert.equal(writes.length, 3);
  assert.equal(writes[2].updatedAt, writes[1].updatedAt);
  // 过期按保存器记下的最后改动判（内存那份的 updatedAt 不随落盘刷新）
  assert.equal(saver.lastChange('w_old'), Date.parse(writes[2].updatedAt));
  assert.equal(saver.lastChange('别的'), null);
});

// ── 未结束的训练没人收尾（上架审查 C01 / C02 / C03）──────────────────
t('接回只认工作台上那一场：被顶下来的另一场哪怕刚改过也不接；没记过 activeId（旧版升级）才认 12 小时内开练的', () => {
  const H = 3600000;
  const at = h => new Date(Date.now() - h * H).toISOString();
  const ex = [{ id: 'e', name: '深蹲', sets: [{ id: 's', weight: 60, reps: 5 }] }];
  const A = { id: 'A', date: at(3), startTime: at(3), updatedAt: at(0), exercises: ex };
  const B = { id: 'B', date: at(1), startTime: at(1), updatedAt: at(0.5), exercises: ex };
  assert.equal(L.WP.findInProgress([A, B], 'B')?.id, 'B');
  assert.equal(L.WP.findInProgress([A], 'B'), null);
  assert.equal(L.WP.findInProgress([A], null)?.id, 'A');
});

t('该自动收尾的：没结束、有动作、不是工作台那场、闲置满 12 小时；11 小时 59 分的不算；2026-11-14 之前的旧行不碰', () => {
  const H = 3600000;
  const now = Date.now();
  const at = h => new Date(now - h * H).toISOString();
  const ex = [{ id: 'e', name: '深蹲', sets: [{ id: 's', weight: 60, reps: 5, ghost: true }] }];
  const rows = [
    { id: 'old13', date: at(14), updatedAt: at(13), exercises: ex },
    { id: 'edge', date: at(14), updatedAt: new Date(now - 12 * H + 60000).toISOString(), exercises: ex },
    { id: 'bench', date: at(14), updatedAt: at(13), exercises: ex },
    { id: 'done', date: at(14), updatedAt: at(13), finishedAt: at(13), exercises: ex },
    { id: 'empty', date: at(14), updatedAt: at(13), exercises: [] },
    { id: 'legacy', date: '2026-10-31T10:00:00Z', updatedAt: '2026-10-31T11:00:00Z', exercises: ex },
  ];
  assert.deepEqual(L.WP.staleRows(rows, 'bench', now).map(w => w.id), ['old13']);
  assert.equal(L.WP.isStale(now - 12 * H + 60000, now), false);
  assert.equal(L.WP.isStale(now - 12 * H, now), true);
});

t('馆改名落到一场训练上：场的馆和底稿来源馆一起换，别的馆不动；无关的场原样返回；并馆只换来源馆', () => {
  const w = { id: 'w', gym: '旧馆', exercises: [{ id: 'a', prefillGym: '旧馆' }, { id: 'b', prefillGym: '别的馆' }, { id: 'c' }] };
  const n = L.GY.renameGymOn(w, '旧馆', '新馆');
  assert.equal(n.gym, '新馆');
  assert.deepEqual(n.exercises.map(e => e.prefillGym), ['新馆', '别的馆', undefined]);
  assert.equal(L.GY.renameGymOn(w, '没去过', 'x'), w, '无关的场换了对象会多出一步撤销');
  const elsewhere = { ...w, gym: '别的馆' };
  assert.equal(L.GY.renameGymOn(elsewhere, '旧馆', '新馆').gym, '别的馆');
  const merged = L.GY.movePrefillGym(w, '旧馆', '目标馆');
  assert.equal(merged.gym, '旧馆', '场的馆留给换馆那一步，不然没做完的组不按目标馆取整');
  assert.equal(merged.exercises[0].prefillGym, '目标馆');
});

t('入册口径手动结束和自动收尾共用：全零行丢掉、工作台标记剥掉、空标题拿缺省；一组可入册的都没有是 null', () => {
  const typed = { id: 's1', weight: 60, reps: 5, ghost: true, touched: { weight: true }, prefillRef: { kg: 55, unit: 'kg' }, draftAuto: false };
  const zero = { id: 's2', weight: 0, reps: 0, ghost: true };
  const draft = { id: 's3', weight: 50, reps: 8, ghost: true, prefillRef: { kg: 50, unit: 'kg' }, draftAuto: true };
  const w = { id: 'w', title: '', date: '2026-11-20T10:00:00.000Z', fromSchedule: { scheduleId: 'p1' }, exercises: [{ id: 'e', name: '深蹲', sets: [typed, zero, draft] }] };
  const r = L.toRecorded(w, { isCn: true });
  assert.equal(r.exercises[0].sets.length, 2);
  for (const s of r.exercises[0].sets) {
    assert.equal(s.ghost, false);
    for (const k of ['touched', 'prefillRef', 'draftAuto']) assert.ok(!(k in s), k + ' 该剥掉');
  }
  assert.match(r.title, /^训练 /);
  assert.deepEqual(r.fromSchedule, { scheduleId: 'p1' });
  assert.equal(L.toRecorded({ ...w, exercises: [{ id: 'e', name: '深蹲', sets: [zero] }] }, { isCn: true }), null);
});

// 防规则 5（2026-12-08）被改回去：自动收尾和手动结束口径分叉，加进来没点组号的组整场被删
t('自动收尾和手动结束同一口径：只有原样底稿的场照数入册、结束时刻＝最后改动、计划标记带着；一组有数的都没有才删', () => {
  const lastChange = Date.parse('2026-11-20T10:30:00.000Z');
  const draft = { id: 's1', weight: 50, reps: 8, ghost: true, draftAuto: true };
  const zero = { id: 's2', weight: 0, reps: 0, ghost: true };
  const w = {
    id: 'w', title: '', date: '2026-11-20T10:00:00.000Z', fromSchedule: { scheduleId: 'p1' },
    exercises: [{ id: 'e', name: '深蹲', sets: [draft, zero] }],
  };
  const r = L.settledSession(w, lastChange, { isCn: true });
  assert.equal(r?.status, 'completed');
  assert.equal(r.finishedAt, '2026-11-20T10:30:00.000Z');
  assert.deepEqual(r.exercises[0].sets.map(s => [s.id, s.ghost]), [['s1', false]]);
  assert.deepEqual(r.fromSchedule, { scheduleId: 'p1' });
  assert.equal(L.settledSession({ ...w, exercises: [{ id: 'e', name: '深蹲', sets: [zero] }] }, lastChange, { isCn: true }), null);
});

// ── 并入上一场、继续这场 ──────────────────────────────
t('并入上一场（上架审查 C04）：前一场是工作台那场时并进工作台那份（不是库里的旧副本），不拷结束时刻；只有待做行也算前一场', () => {
  const day = (d, hm) => new Date(`2026-11-${d}T${hm}:00`).toISOString();
  const done = id => ({ id, weight: 60, reps: 5 });
  const ghost = id => ({ id, weight: 60, reps: 5, ghost: true });
  const ex = (id, sets) => ({ id, name: id, category: 'STRENGTH', sets });
  const OLD = { id: 'OLD', date: day(15, '10:00'), finishedAt: day(15, '11:00'), exercises: [ex('o', [done('o1')])] };
  const P_db = { id: 'P', title: '今天', date: day(20, '10:00'), exercises: [ex('a', [done('a1')])] };
  const Z = { id: 'Z', date: day(20, '10:20'), finishedAt: day(20, '10:40'), exercises: [ex('z', [done('z1'), done('z2')])] };
  const live = { ...P_db, exercises: [ex('a', [done('a1'), done('a2')])] };
  const all = [Z, P_db, OLD];

  const r = L.planMergeIntoPrevious(all, Z, live);
  assert.equal(r.live, true);
  assert.equal(r.merged.id, 'P');
  const ids = r.merged.exercises.flatMap(e => e.sets.map(s => s.id));
  assert.deepEqual(ids.sort(), ['a1', 'a2', 'z1', 'z2'], '取的是工作台那份（a2 只在工作台上）');
  assert.ok(!('finishedAt' in r.merged), '进行中的那场合并后仍未结束');

  // 工作台那场只有待做行：目标仍是它，不能跳到 5 天前那场
  const idle = { ...P_db, exercises: [ex('a', [ghost('a1')])] };
  const r2 = L.planMergeIntoPrevious(all, Z, idle);
  assert.equal(r2.live, true);
  assert.equal(r2.into.id, 'P');

  // 没有工作台那场：照旧并进库里的前一场，结束时刻取两场里较晚的
  const r3 = L.planMergeIntoPrevious(all, Z, null);
  assert.equal(r3.live, false);
  assert.equal(r3.merged.id, 'P');
  assert.equal(r3.merged.finishedAt, Z.finishedAt);
  assert.deepEqual(r3.merged.exercises.map(e => e.id), ['a', 'z']);
  // 前面什么都没有
  assert.equal(L.planMergeIntoPrevious([OLD], OLD, null), null);
});

// 防 C92：并入只拼动作，被并那场的整场备注、「按计划」标记、馆丢掉；隔天 / 跨馆的两场也给并
t('并入上一场（上架审查 C92）：被并那场的备注接在后面、计划标记和馆前一场没有就带过来；隔 12 小时以上或跨馆不给并', () => {
  const at = (d, hm) => new Date(`2026-11-${d}T${hm}:00`).toISOString();
  const ex = id => ({ id, name: id, category: 'STRENGTH', sets: [{ id: id + '1', weight: 60, reps: 5 }] });
  const P = { id: 'P', title: '六天前', gym: '甲', notes: '前一场备注', date: at(10, '09:00'), startTime: '09:00', finishedAt: at(10, '10:00'), exercises: [ex('a')] };
  const W = { id: 'W', title: '另一个', notes: '被并那场的备注', fromSchedule: { scheduleId: 'plan1' }, date: at(10, '10:02'), finishedAt: at(10, '10:40'), exercises: [ex('b')] };
  const m = L.planMergeIntoPrevious([P, W], W, null).merged;
  assert.equal(m.notes, '前一场备注\n被并那场的备注');
  assert.equal(m.fromSchedule.scheduleId, 'plan1');
  assert.equal(m.gym, '甲');
  assert.deepEqual(m.exercises.map(e => e.id), ['a', 'b'], '前一场的动作在前');
  assert.equal(m.finishedAt, W.finishedAt);
  assert.deepEqual([m.id, m.date, m.title, m.startTime], ['P', P.date, '六天前', '09:00'], '日期、标题、开练时刻是前一场的（本意）');
  const mg = (p, w) => L.planMergeIntoPrevious([p, w], w, null).merged;
  assert.equal(mg({ ...P, notes: undefined }, W).notes, '被并那场的备注', '前一场没备注取被并那场的');
  assert.equal(mg(P, { ...W, notes: '  \n ' }).notes, '前一场备注', '被并那场备注全空白：前一场原样');
  assert.equal(mg({ ...P, fromSchedule: { scheduleId: 'own' } }, W).fromSchedule.scheduleId, 'own', '前一场自己有计划标记就留它的');
  assert.equal(mg({ ...P, gym: undefined }, { ...W, gym: '乙' }).gym, '乙', '前一场没标馆取被并那场的');
  // 工作台那场同样带上
  const live = { ...P, finishedAt: undefined, notes: undefined };
  assert.equal(L.planMergeIntoPrevious([live, W], W, live).merged.notes, '被并那场的备注');

  // 能不能并：同馆 62 分钟 ✓；同馆 3 天 ✗；跨馆 1 小时 ✗；一边没标馆 ✓；跨零点 15 分钟 ✓
  const ok = (pd, wd, pg, wg) => {
    const p = { ...P, gym: pg, date: pd };
    const w = { ...W, gym: wg, date: wd };
    return L.planMergeIntoPrevious([p, w], w, null) !== null;
  };
  assert.equal(ok(at(10, '09:00'), at(10, '10:02'), '甲', '甲'), true);
  assert.equal(ok(at(10, '09:00'), at(13, '09:00'), '甲', '甲'), false);
  assert.equal(ok(at(10, '09:00'), at(10, '10:00'), '甲', '乙'), false);
  assert.equal(ok(at(10, '09:00'), at(10, '10:00'), '甲', undefined), true);
  assert.equal(ok(at(10, '23:50'), at(11, '00:05'), '甲', '甲'), true);
  // 补录的前一场：date 是 20 号、finishedAt 是 23 号 → 和 21 号那场仍不给并（按 date 比，不按 finishedAt）
  const backfill = { ...P, id: 'B', date: at(20, '09:00'), finishedAt: at(23, '12:00') };
  const next = { ...W, id: 'N', date: at(21, '09:00') };
  assert.equal(L.planMergeIntoPrevious([backfill, next], next, null), null);

  // 时间线给不给这一项：和上面同一个挑法；最早那场没有；没练过的场不算前一场
  const Q = { ...W, id: 'Q', date: at(13, '09:00') };
  const G = { id: 'G', date: at(13, '08:30'), exercises: [{ ...ex('g'), sets: [{ id: 'g1', ghost: true }] }] };
  const ids = L.mergeableIds([Q, W, P, G, backfill, next]);
  assert.deepEqual([...ids].sort(), ['W'], 'W 紧跟 P；Q 前面只有没练过的 G 和三天前的 W；N 前一场是隔一天的补录场 B');
});

// 防 C05：「继续这场」把误结束后新开的那场拆成单独一场（或吸收的条件放宽到补录 / 更早的场，把别的训练吞进来）
t('继续这场（上架审查 C05）：工作台上是误结束后新开的那场就并进被接回的那场；补录的、开得更早的不并', () => {
  const at = hm => new Date(`2026-11-20T${hm}:00`).toISOString();
  const ex = (id, sets) => ({ id, name: id, category: 'STRENGTH', sets });
  const w = {
    id: 'W', title: '腿', gym: '甲', date: at('10:00'), startTime: at('10:00'), finishedAt: at('10:40'), status: 'completed',
    exercises: [ex('w', [{ id: 'w1', weight: 60, reps: 5 }, { id: 'w2', weight: 60, reps: 5 }])],
  };
  const live = {
    id: 'L', title: '新的一场', gym: '甲', notes: '新开那场的备注', fromSchedule: { scheduleId: 'plan-live' },
    date: at('10:43'), startTime: at('10:43'),
    exercises: [ex('l', [{ id: 'l1', weight: 40, reps: 8 }, { id: 'l2', weight: 40, reps: 8, ghost: true }])],
  };
  const r = L.absorbIntoResumed(w, live);
  assert.equal(r.id, 'W');
  assert.ok(!('finishedAt' in r) && !('status' in r), '接回后不再是已结束的');
  assert.deepEqual(r.exercises.flatMap(e => e.sets.map(s => s.id)), ['w1', 'w2', 'l1', 'l2'], '被接回那场的组在前，新开那场的接在后面');
  assert.equal(r.exercises[1].sets[1].ghost, true, '新开那场的待做行仍是待做');
  assert.deepEqual([r.date, r.startTime, r.title], [w.date, w.startTime, '腿'], '开练时刻、标题是被接回那场的');
  assert.equal(r.notes, '新开那场的备注');
  assert.equal(r.fromSchedule.scheduleId, 'plan-live', '被接回那场没有计划标记：取新开那场的');
  assert.equal(L.absorbIntoResumed({ ...w, fromSchedule: { scheduleId: 'own' } }, live).fromSchedule.scheduleId, 'own', '被接回那场自己有就留它的');

  // 不并：新开那场是补录的（没有开练时刻）；开得比被接回那场还早
  assert.equal(L.absorbIntoResumed(w, { ...live, startTime: undefined }), null);
  assert.equal(L.absorbIntoResumed(w, { ...live, date: at('09:30'), startTime: at('09:30') }), null);
  // 被接回的是补录场（没有开练时刻，finishedAt 是录入那一刻，10 分钟内也给「继续这场」）：今天新开的那场不能被吞进几天前
  const { startTime: _s, ...backfilled } = w;
  assert.equal(L.absorbIntoResumed({ ...backfilled, date: new Date('2026-11-18T18:00:00').toISOString(), finishedAt: at('10:40') }, live), null, '补录场接回时不吞今天这场');
  // 同一时刻开的仍算「之后」（date 不早于）
  assert.ok(L.absorbIntoResumed(w, { ...live, date: w.date }));

  // 接回的是结束前的快照，带着没做的组：新开那场练过的卡插在它们前面、没练过的排最后，不然没做的组全落在指针以上被跳过
  const g = (id, ghost = true) => ({ id, weight: 60, reps: 5, ...(ghost ? { ghost: true } : {}) });
  const snap = { ...w, exercises: [ex('a', [g('a1', false)]), ex('b', [g('b1'), g('b2')]), ex('c', [g('c1')])] };
  const fresh = { ...live, exercises: [ex('x', [g('x1', false)]), ex('y', [g('y1')])] };
  const back = L.absorbIntoResumed(snap, fresh);
  assert.deepEqual(back.exercises.flatMap(e => e.sets.map(s => s.id)), ['a1', 'x1', 'b1', 'b2', 'c1', 'y1']);
});

// 防 K-05 的放大：旧版并到一半被杀留下两场并存，再点一次「并入上一场」同一张卡进两遍（卡 id、组 id 都重复）
t('并入 / 吸收：已经并进去过的卡不再加一份；那场后来多记的组另起一张补上，备注不接两遍', () => {
  const at = hm => new Date(`2026-11-20T${hm}:00`).toISOString();
  const set = id => ({ id, weight: 60, reps: 5 });
  const ex = (id, sets) => ({ id, name: id, category: 'STRENGTH', sets });
  const B = { id: 'B', notes: '备注', date: at('11:00'), startTime: at('11:00'), finishedAt: at('11:30'), exercises: [ex('b', [set('b1'), set('b2')])] };
  const A = { id: 'A', notes: '前\n备注', date: at('10:00'), startTime: at('10:00'), finishedAt: at('11:30'), exercises: [ex('a', [set('a1')]), ex('b', [set('b1'), set('b2')])] };
  const again = L.planMergeIntoPrevious([A, B], B, null).merged;
  assert.deepEqual(again.exercises.map(e => e.id), ['a', 'b']);
  assert.equal(again.notes, '前\n备注');
  const more = { ...B, exercises: [ex('b', [set('b1'), set('b2'), set('b3')])] };
  const extra = L.planMergeIntoPrevious([A, more], more, null).merged.exercises;
  assert.deepEqual(extra.flatMap(e => e.sets.map(s => s.id)), ['a1', 'b1', 'b2', 'b3']);
  assert.equal(new Set(extra.map(e => e.id)).size, extra.length, '卡 id 不重复');
  const live = { ...B, id: 'L', finishedAt: undefined };
  assert.deepEqual(L.absorbIntoResumed(A, live).exercises.map(e => e.id), ['a', 'b']);
});

// ── 入册标题 ──────────────────────────────
t('入册标题：首尾空白去掉，只剩空白算没写、补「训练 日期」', () => {
  // 防的错：X1-04 纯空格标题原样入库，时间线上是一条空白标题
  const at = '2026-12-08T10:00:00';
  assert.equal(L.recordedTitle('   ', true, at), '训练 2026/12/8');
  assert.equal(L.recordedTitle('练胸 ', true, at), '练胸');
  assert.equal(L.recordedTitle('', true, at), '训练 2026/12/8');
});
