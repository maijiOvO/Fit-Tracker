/** 动作组合：成组、拖动、组合里的先后 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { W } from './_env.mjs';
import { ex, read, tap } from './_fixtures.mjs';

t('动作组合：做完的按实际先后、待做的一个动作接一个动作；点一组只扫它自己那张卡，来回点书签跟着最后做完的那组', () => {
  // 防的错：点 A2 把别的成员的组也记成练过（旧的按轮换混排扫过去）；来回点之后书签不在最后做完的那一组下面；组合里的卡被挪动
  let exs = W.groupExercises([ex('A', [[1, 1], [1, 1], [1, 1]]), ex('B', [[2, 2], [2, 2]])], ['A', 'B']);
  assert.equal(read(exs), '| A1[p] A2[p] A3[p] B1[p] B2[p]');
  exs = tap(exs, 'A2').exs;
  assert.equal(read(exs), 'A1[D] A2[D] | A3[p] B1[p] B2[p]');
  exs = tap(exs, 'B1').exs; // 去做 B：A3 还是待做
  assert.equal(read(exs), 'A1[D] A2[D] B1[D] | A3[p] B2[p]');
  assert.deepEqual(W.pointerSeam(exs), { exId: 'B', gap: 1 });
  exs = tap(exs, 'A3').exs;
  assert.equal(read(exs), 'A1[D] A2[D] B1[D] A3[D] | B2[p]');
  assert.deepEqual(W.pointerSeam(exs), { exId: 'A', gap: 3 });
  // 往回点 B1：在它之后做的（A3）退回，之前的不动
  exs = tap(exs, 'B1').exs;
  assert.equal(read(exs), 'A1[D] A2[D] B1[D] | A3[p] B2[p]');
  assert.deepEqual(exs.map(e => e.id), ['A', 'B'], '组合里的卡不挪');
});

t('动作组合和外面的卡：从外面点进组合只扫被点的那张成员卡；点组合后面的卡，整个组合落在指针上面', () => {
  // 防的错：点进组合时按数组顺序把前面成员的组全记成练过；组合被拆散着挪到指针下面
  let exs = [ex('X', [[9, 9]]), ...W.groupExercises([ex('A', [[1, 1], [1, 1]]), ex('B', [[2, 2]])], ['A', 'B']), ex('Y', [[8, 8]])];
  exs = tap(exs, 'X1').exs;
  exs = tap(exs, 'B1').exs;
  assert.equal(read(exs), 'X1[D] B1[D] | A1[p] A2[p] Y1[p]');
  exs = tap(exs, 'Y1').exs;
  assert.equal(read(exs), 'X1[D] B1[D] A1[D] A2[D] Y1[D] |');
  assert.deepEqual(exs.map(e => e.id), ['X', 'A', 'B', 'Y']);
  // 还没开始就点后面组合里的组：整个组合挪到最前面
  const later = tap([ex('X', [[9, 9]]), ...W.groupExercises([ex('A', [[1, 1]]), ex('B', [[2, 2]])], ['A', 'B'])], 'B1').exs;
  assert.deepEqual(later.map(e => e.id), ['A', 'B', 'X']);
  assert.equal(read(later), 'B1[D] | A1[p] X1[p]');
});

t('拖书签进动作组合：落在成员卡的哪条缝就到那一组下面；拖到成员卡最上面＝从它第一组起、之后做的都退回', () => {
  // 防的错：缝按组合整体的行号算（现在一张成员卡一摞缝），落到别的成员头上
  const fresh = [ex('X', [[9, 9]]), ...W.groupExercises([ex('A', [[1, 1], [1, 1]]), ex('B', [[2, 2], [2, 2]])], ['A', 'B'])];
  assert.equal(read(W.movePointerTo(fresh, 'B', 1)), 'X1[D] B1[D] | A1[p] A2[p] B2[p]');
  let exs = tap(tap(tap(tap(fresh, 'X1').exs, 'A1').exs, 'B1').exs, 'A2').exs;
  assert.equal(read(exs), 'X1[D] A1[D] B1[D] A2[D] | B2[p]');
  // 退回的组按原来做的先后排在没练的最前面（2026-12-07：组合里的组按做的先后画成一条线）
  assert.equal(read(W.movePointerTo(exs, 'B', 0)), 'X1[D] A1[D] | B1[p] A2[p] B2[p]');
  assert.equal(read(W.movePointerTo(exs, 'A', 1)), 'X1[D] A1[D] | B1[p] A2[p] B2[p]');
  assert.equal(read(W.movePointerTo(exs, 'X', 0)), '| X1[p] A1[p] B1[p] A2[p] B2[p]');
});

t('拖一个动作：拖进动作组合、组内换位、拖出组、跨组、跨热身线；组头组尾拖不动', () => {
  // 防的错：组尾和「紧跟在组后」算成同一个落点；拖出后剩一个的组没拆；换组把旧组名带进新组；组里的成员区不一致
  const ids = exs => W.buildCards(exs).map(c => (c.group ? `(${c.exIds.join('')})` : c.exIds[0]) + (exs.find(e => e.id === c.exIds[0]).warm ? '*' : '')).join(' ');
  const one = id => ex(id, [[1, 1]]);
  let exs = W.groupExercises([one('X'), one('A'), one('B'), one('C'), one('Y')], ['A', 'B', 'C']);
  exs = W.renameGroup(exs, exs[1].altGroup, '甲');
  // 行：0 线 1 X 2 组头 3 A 4 B 5 C 6 组尾 7 Y
  assert.deepEqual(W.reorderRows(exs).map(r => r.kind[0] + (r.exId ?? '')).join(' '), 'l eX h eA eB eC t eY');
  assert.equal(ids(W.moveRow(exs, 5, 3)), 'X (CAB) Y', '组内换位');
  const joined = W.moveRow(exs, 7, 5);
  assert.equal(ids(joined), 'X (ABYC)', 'Y 拖到 B 和 C 之间＝进组');
  assert.equal(joined.find(e => e.id === 'Y').altName, '甲');
  assert.equal(ids(W.moveRow(exs, 7, 6)), 'X (ABCY)', '落在组尾上面＝组里最后一个');
  assert.equal(ids(W.moveRow(exs, 1, 6)), '(ABC) X Y', '落在组尾下面＝紧跟在组后');
  const out = W.moveRow(exs, 3, 1);
  assert.equal(ids(out), 'A X (BC) Y', '拖出组');
  assert.equal('altGroup' in out[0] || 'altName' in out[0], false);
  assert.equal(ids(W.moveRow(exs, 4, 0)), 'B* X (AC) Y', '成员拖到线上面＝单独一张热身卡');
  // 两人组拖走一个：组拆掉，名字不留
  // 连带搭档落进本场（placeNewGroup）。防的错：搭档本场已有一张单卡时，新卡的单人组先被拆掉再重组，组名丢了；
  // 三个成员时已有的那张排到最前，不照清单里的先后
  const tag = (id, name) => ({ ...one(id), altGroup: 'gn', ...(name ? { altName: name } : {}) });
  const pair = W.placeNewGroup([one('X'), one('B'), one('Y')], [tag('A', '推胸组')], ['B'], ['A', 'B']);
  assert.deepEqual(pair.map(e => [e.id, e.altGroup, e.altName]), [['X', undefined, undefined], ['A', 'gn', '推胸组'], ['B', 'gn', '推胸组'], ['Y', undefined, undefined]]);
  const trio = W.placeNewGroup([one('B'), one('Y')], [tag('A'), tag('C')], ['B'], ['A', 'B', 'C']);
  assert.deepEqual(trio.map(e => e.id), ['A', 'B', 'C', 'Y'], '成员照清单里的先后，整组落在已有那张的位置');
  assert.deepEqual(W.placeNewGroup([one('X')], [tag('A'), tag('C')], [], ['A', 'C']).map(e => e.id), ['X', 'A', 'C'], '没有已有的搭档：追加在末尾');
  assert.deepEqual(W.placeNewGroup([one('X')], [one('A')], [], ['A']).map(e => [e.id, e.altGroup]), [['X', undefined], ['A', undefined]], '单独一张');
  // 「和哪个交替做」的候选（pairableCards）：只列同一个区的别的卡。防的错：正式卡选了热身卡，整组（连做完的组）跟着进热身区
  const zones = [{ ...one('W'), warm: true }, { ...one('V'), warm: true }, ...W.groupExercises([one('A'), one('B'), one('Y')], ['A', 'B'])];
  assert.deepEqual(W.pairableCards(zones, 'Y').map(c => c.exIds.join('')), ['AB']);
  assert.deepEqual(W.pairableCards(zones, 'W').map(c => c.exIds.join('')), ['V']);
  const solo = W.moveRow(W.groupExercises([one('A'), one('B'), one('Y')], ['A', 'B']), 3, 5);
  assert.equal(ids(solo), 'A Y B');
  assert.equal(solo.some(e => e.altGroup), false);
  // 跨组：从甲组拖到另一个组的第一位，不把「甲」带过去
  let two = W.groupExercises([...exs.filter(e => e.id !== 'X' && e.id !== 'Y'), one('P'), one('Q')], ['P', 'Q']);
  // 行：0 线 1 头 2 A 3 B 4 C 5 尾 6 头 7 P 8 Q 9 尾
  two = W.moveRow(two, 2, 6);
  assert.equal(ids(two), '(BC) (APQ)');
  assert.deepEqual(two.map(e => e.altName ?? '-').join(''), '甲甲---');
  // 组头、组尾、分界线拖不动；拖到原位、越界原样返回
  for (const [f, t2] of [[2, 0], [6, 0], [0, 3], [3, 3], [3, 99]]) assert.equal(W.moveRow(exs, f, t2), exs);
});

t('动作组合的名字：全组一个，新加进来的成员补上，移出 / 拆开 / 只剩一个的不带', () => {
  // 防的错：往起了名的组里加动作后名字只在一部分成员上（换了先后名字就没了）；移出去的单卡还带着组名
  const nameOf = l => l.map(e => `${e.id}:${e.altName ?? '-'}`).join(' ');
  let exs = W.groupExercises([ex('A', [[1, 1]]), ex('B', [[2, 2]]), ex('C', [[3, 3]])], ['A', 'B']);
  const gid = exs[0].altGroup;
  exs = W.renameGroup(exs, gid, '  腹肌撕裂者 ');
  assert.equal(nameOf(exs), 'A:腹肌撕裂者 B:腹肌撕裂者 C:-');
  exs = W.groupExercises(exs, ['A', 'C']);
  assert.equal(nameOf(exs), 'A:腹肌撕裂者 B:腹肌撕裂者 C:腹肌撕裂者');
  assert.equal(nameOf(W.removeFromGroup(exs, 'A')), 'B:腹肌撕裂者 C:腹肌撕裂者 A:-');
  assert.equal(nameOf(W.removeFromGroup(W.removeFromGroup(exs, 'A'), 'B')), 'C:- B:- A:-');
  assert.equal(nameOf(W.splitGroup(exs, gid)), 'A:- B:- C:-');
  assert.equal(nameOf(W.renameGroup(exs, gid, ' ')), 'A:- B:- C:-');
});

t('移出交替 / 拆开：状态原样带走；只剩一个成员的组自动拆掉', () => {
  let exs = W.groupExercises([ex('A', [[1, 1]]), ex('B', [[2, 2]]), ex('C', [[3, 3]])], ['A', 'B', 'C']);
  exs = tap(exs, 'B1').exs; // 按轮换扫过 A1、B1
  exs = W.removeFromGroup(exs, 'B');
  assert.equal(W.buildCards(exs).length, 2);
  assert.equal(exs.find(e => e.id === 'B').sets[0].ghost, false);
  exs = W.removeFromGroup(exs, 'A');
  assert.ok(exs.every(e => !e.altGroup), 'a one-member group should dissolve');
});

t('动作组合 id：同一毫秒里连着建几千个也不撞（审查 gap-4#5）', () => {
  // 防的错：复制为今天 / 从计划开练在同一个同步循环里建几个组，只靠 3 位随机区分，撞了两组被并成一组
  const ids = Array.from({ length: 3000 }, () => W.newGroupId());
  assert.equal(new Set(ids).size, 3000);
});

/* ── 动作组合里做的顺序（2026-12-07：组合里的组按做的先后排成一条线，卡按线切成一段一段画） ── */
const lineOf = exs => W.flatRows(exs).map(r => r.setId).join(' ');
const pairAB = () => W.groupExercises([ex('A', [[1, 1], [2, 2], [3, 3]]), ex('B', [[4, 4], [5, 5]])], ['A', 'B']);

t('组合里的顺序：默认一个做完再做下一个；排成轮换；加的组接在该动作最后一格后面；排回逐个', () => {
  // 防的错：轮换排完加一组落到线尾（做完别的动作才轮到它）；排回逐个后还留着轮换的先后
  let exs = pairAB();
  const gid = exs[0].altGroup;
  assert.equal(lineOf(exs), 'A1 A2 A3 B1 B2');
  assert.equal(W.isAlternating(exs, gid), false);
  exs = W.arrangeGroup(exs, gid, true);
  assert.equal(lineOf(exs), 'A1 B1 A2 B2 A3');
  assert.equal(W.isAlternating(exs, gid), true);
  const more = exs.map(e => (e.id === 'B' ? { ...e, sets: [...e.sets, { id: 'B3', weight: 6, reps: 6, ghost: true }] } : e));
  assert.equal(lineOf(more), 'A1 B1 A2 B2 B3 A3');
  // 新成员没排过：整个排在线尾
  const joined = W.groupExercises([...exs, ex('C', [[7, 7]])], ['A', 'C']);
  assert.equal(lineOf(joined), 'A1 B1 A2 B2 A3 C1');
  exs = W.arrangeGroup(exs, gid, false);
  assert.equal(lineOf(exs), 'A1 A2 A3 B1 B2');
  assert.ok(exs.every(e => e.sets.every(x => x.ord === undefined)), '逐个不留先后号');
});

t('组合里的顺序：点一组只把它自己那个动作到它为止的拉到指针前，别的成员保持排的先后；轮换从刚做完的下一个动作接着轮', () => {
  // 防的错：跳着点把排在它前面的别的动作也记成练过；重排轮换时又从第一个成员起头（刚做完 A 又排 A）
  let exs = W.arrangeGroup(pairAB(), 'x', true); // 不认识的组：原样
  assert.equal(lineOf(exs), 'A1 A2 A3 B1 B2');
  exs = pairAB();
  const gid = exs[0].altGroup;
  exs = W.arrangeGroup(exs, gid, true);
  exs = tap(exs, 'A1').exs;
  exs = tap(exs, 'B2').exs;
  assert.equal(read(exs), 'A1[D] B1[D] B2[D] | A2[p] A3[p]');
  exs = pairAB();
  exs = tap(exs, 'A1').exs;
  exs = W.arrangeGroup(exs, exs[0].altGroup, true);
  assert.equal(read(exs), 'A1[D] | B1[p] A2[p] B2[p] A3[p]');
});

t('组合里拖书签：线上扫过的组都算练过（不分是哪个动作）；往回拖，退回的组按做的先后排在没练的最前面', () => {
  // 防的错：书签往下拖过别的动作的组，那一组没记上、松手后跳到书签下面；往回拖后退回的组按动作归堆，轮换的先后丢了
  let exs = pairAB();
  exs = W.arrangeGroup(exs, exs[0].altGroup, true); // A1 B1 A2 B2 A3
  exs = W.movePointerTo(exs, 'A', 2, true);
  assert.equal(read(exs), 'A1[D] B1[D] A2[D] | B2[p] A3[p]');
  const seqs = ['A1', 'B1', 'A2'].map(id => W.findSet(exs, { exId: id[0], setId: id }).seq);
  assert.ok(seqs[0] < seqs[1] && seqs[1] < seqs[2], '扫过的组按线上的先后记');
  exs = W.movePointerTo(exs, 'A', 1, true);
  assert.equal(read(exs), 'A1[D] | B1[p] A2[p] B2[p] A3[p]');
  exs = W.movePointerTo(exs, 'B', 0, true);
  assert.equal(read(exs), 'A1[D] | B1[p] A2[p] B2[p] A3[p]', 'B 第一组之前＝线上它前面的都练过');
  // 点组号往回点（不是拖书签）退回的也保持先后
  exs = tap(tap(tap(exs, 'B1').exs, 'A2').exs, 'A1').exs;
  assert.equal(read(exs), 'A1[D] | B1[p] A2[p] B2[p] A3[p]');
});

t('组合里拖一组：换到别的动作的组之间只改先后；越过同一动作的组时数跟着走（组号按位置重排）；练过的不动', () => {
  // 防的错：拖过同一个动作的另一组后线上先后变了、卡上的数却没换位；拖动把练过的组卷进去
  let exs = pairAB();
  const gid = exs[0].altGroup;
  exs = W.moveLineRow(exs, gid, 3, 1);
  assert.equal(lineOf(exs), 'A1 B1 A2 A3 B2');
  exs = W.moveLineRow(exs, gid, 3, 0);
  assert.equal(lineOf(exs), 'A3 A1 B1 A2 B2');
  assert.deepEqual(exs[0].sets.map(x => x.id), ['A3', 'A1', 'A2']);
  exs = tap(exs, 'A3').exs;
  exs = W.moveLineRow(exs, gid, 3, 0); // 没练的第 4 个（B2）拖到没练的最前
  assert.equal(read(exs), 'A3[D] | B2[p] A1[p] B1[p] A2[p]');
  assert.deepEqual(exs[1].sets.map(x => x.id), ['B2', 'B1']);
  assert.equal(W.moveLineRow(exs, gid, 0, 9), exs, '落点不在线上：原样');
});

t('组合里的顺序：指针在最上面时书签画在线上第一组所属的动作；卡按线切段，每个动作的第一段带卡头', () => {
  // 防的错：线上第一组是第二个成员的，书签却画在第一个成员卡顶（没练的组跑到书签上面）；没有组的成员整张卡不见了
  let exs = pairAB();
  const gid = exs[0].altGroup;
  exs = W.moveLineRow(exs, gid, 3, 0); // B1 A1 A2 A3 B2
  assert.deepEqual(W.pointerSeam(exs), { exId: 'B', gap: 0 });
  const segs = l => W.cardSegments(W.buildCards(l)[0], l).map(x => `${x.exId}${x.idxs.join('')}${x.head ? 'h' : ''}`).join(' ');
  assert.equal(segs(exs), 'B0h A012h B1');
  assert.equal(segs(pairAB()), 'A012h B01h');
  const empty = W.groupExercises([ex('A', [[1, 1]]), ex('B', [])], ['A', 'B']);
  assert.equal(segs(empty), 'A0h Bh');
  assert.equal(segs([ex('S', [[1, 1], [2, 2]])]), 'S01h');
});

t('组合里的顺序：没有先后号的练过的组按成员先后排；先后号不出组合、不进历史', () => {
  // 防的错：编辑一场练完的组合训练（入册时先后号已剥掉）被画成一轮一轮的碎段；移出组合的卡带着旧先后，再组合时乱序
  const done = l => l.map(e => ({ ...e, sets: e.sets.map(x => ({ ...x, ghost: false })) }));
  assert.equal(lineOf(done(pairAB())), 'A1 A2 A3 B1 B2');
  let exs = pairAB();
  const gid = exs[0].altGroup;
  exs = W.arrangeGroup(exs, gid, true);
  assert.ok(W.removeFromGroup(exs, 'A').every(e => e.sets.every(x => x.ord === undefined)));
  assert.ok(W.splitGroup(exs, gid).length === 2 && W.normalizeGroups(W.splitGroup(exs, gid)).every(e => e.sets.every(x => x.ord === undefined)));
  assert.equal(W.stripWorkbenchSet(exs[0].sets[1]).ord, undefined);
});

t('组合里做的先后进历史：入册时记下线上的先后，再入册一遍不变；一个做完再做下一个的不记', () => {
  // 防的错：轮换着练完的一场，保存后再打开变回一个动作一堆；没改的旧记录打开就被判成「已修改」
  let exs = pairAB();
  const gid = exs[0].altGroup;
  exs = W.movePointerTo(W.arrangeGroup(exs, gid, true), 'A', 2, true); // A1 B1 A2 | B2 A3
  const rec = W.recordedExercises(exs);
  assert.equal(lineOf(rec), 'A1 B1 A2 B2 A3');
  assert.ok(rec.every(e => e.sets.every(x => !x.ghost && x.ord === undefined)));
  assert.deepEqual(W.recordedExercises(rec), rec);
  const plain = W.recordedExercises(W.movePointerTo(pairAB(), 'A', 2, true));
  assert.ok(plain.every(e => e.sets.every(x => x.seq === undefined)), '逐个做的不留先后号');
});

t('编辑练完的训练：组合里练过的组也能排成轮换 / 逐个、拖一组；编辑时补的组接在该动作最后一格后面', () => {
  // 防的错：编辑旧训练时「轮换着做」「拖一组」只认没练的组，全是练过的组就什么都不动
  const done = l => l.map(e => ({ ...e, sets: e.sets.map(x => ({ ...x, ghost: false })) }));
  let exs = done(pairAB());
  const gid = exs[0].altGroup;
  assert.equal(W.arrangeGroup(exs, gid, true), exs, '进行中的训练不排练过的组');
  assert.equal(W.isAlternating(exs, gid, true), false);
  exs = W.arrangeGroup(exs, gid, true, true);
  assert.equal(lineOf(exs), 'A1 B1 A2 B2 A3');
  assert.equal(W.isAlternating(exs, gid, true), true);
  exs = W.moveLineRow(exs, gid, 4, 0, true);
  assert.equal(lineOf(exs), 'A3 A1 B1 A2 B2');
  assert.deepEqual(exs[0].sets.map(x => x.id), ['A3', 'A1', 'A2']);
  const more = exs.map(e => (e.id === 'A' ? { ...e, sets: [...e.sets, { id: 'A4', weight: 6, reps: 6 }] } : e));
  assert.equal(lineOf(more), 'A3 A1 B1 A2 A4 B2');
  assert.equal(lineOf(W.recordedExercises(more)), 'A3 A1 B1 A2 A4 B2');
  exs = W.arrangeGroup(exs, gid, false, true);
  assert.equal(lineOf(exs), 'A3 A1 A2 B1 B2');
  assert.ok(exs.every(e => e.sets.every(x => x.seq === undefined)));
});

t('单个动作的卡里拖一组：进行中只排没练的那几组，编辑练完的训练排练过的；数跟着组走，另一截和别的卡不动', () => {
  // 防的错：from / to 按整张卡的下标算，拖的不是手指按的那一组；拖动把指针以上练过的组卷进去（书签跟着乱）
  let exs = [ex('S', [[1, 1], [2, 2], [3, 3], [4, 4]]), ex('T', [[9, 9]])];
  exs = tap(exs, 'S1').exs;
  assert.equal(read(exs), 'S1[D] | S2[p] S3[p] S4[p] T1[p]');
  const moved = W.moveSetRow(exs, 'S', 2, 0); // 没练的第 3 个（S4）拖到没练的最前
  assert.equal(read(moved), 'S1[D] | S4[p] S2[p] S3[p] T1[p]');
  assert.equal(moved[0].sets[1].weight, 4);
  assert.equal(moved[1], exs[1]);
  assert.equal(W.moveSetRow(exs, 'S', 0, 3), exs, '落点不在这一截：原样');
  assert.equal(W.moveSetRow(exs, 'S', 0, 1, true), exs, '进行中练过的只有一组，没处可拖');
  const done = exs.map(e => ({ ...e, sets: e.sets.map(x => ({ ...x, ghost: false })) }));
  assert.deepEqual(W.moveSetRow(done, 'S', 0, 3, true)[0].sets.map(x => x.id), ['S2', 'S3', 'S4', 'S1']);
  assert.equal(W.moveSetRow(done, 'S', 0, 3), done, '不带 done 不排练过的组');
});

t('动作组合成员上限：合完超过 COMBO_MAX 的并组 / 拖进 / 新建进组都原样返回，恰好满员的照做', () => {
  // 防的错：只拦了一个入口（比如菜单），拖动或连带搭档照样能把组合撑过上限；把「恰好满」也拦掉；已经超限的旧组合被拆或拖不动
  const one = id => ex(id, [[1, 1]]);
  const M = W.COMBO_MAX;
  const idsN = (n, p = 'm') => Array.from({ length: n }, (_, i) => `${p}${i}`);
  const size = (exs, gid) => exs.filter(e => e.altGroup === gid).length;
  const nearly = W.groupExercises([...idsN(M - 1).map(one), one('X'), one('Y')], idsN(M - 1));
  const gid = nearly[0].altGroup;
  const full = W.groupExercises(nearly, ['m0', 'X']);
  assert.equal(size(full, gid), M, '第 M 个加得进');
  assert.equal(W.groupExercises(full, ['m0', 'Y']), full, '满了再并：原样返回');
  // 另一个组合的成员往满员的组合里并：也不并
  const twoG = W.groupExercises([...full, one('P'), one('Q')], ['P', 'Q']);
  assert.equal(W.groupExercises(twoG, ['m0', 'P']), twoG);
  // 拖动：行＝0 线 1 头 2..M+1 成员 M+2 尾 M+3 Y
  assert.equal(W.moveRow(full, M + 3, 3), full, '往满员的组合里拖：原样返回');
  assert.equal(W.moveRow(full, 3, 2).filter(e => e.altGroup === gid).map(e => e.id).slice(0, 2).join(' '), 'm1 m0', '满员的组合里换位照常');
  assert.equal(size(W.moveRow(full, 2, M + 3), gid), M - 1, '从满员的组合里拖出去照常');
  // 新建进组（添加动作）
  const tag = id => ({ ...one(id), altGroup: gid });
  assert.equal(size(W.placeNewGroup(nearly, [tag('N')], [], []), gid), M);
  assert.equal(W.placeNewGroup(full, [tag('N')], [], []), full, '满了再新建进组：原样返回');
  const tagNew = id => ({ ...one(id), altGroup: 'gnew' });
  assert.equal(size(W.placeNewGroup([one('X')], idsN(M + 1, 'n').map(tagNew), [], []), 'gnew'), M + 1, '清单里超限的旧条目整组带进来：照常');
  assert.equal(W.rowDropFull(full, M + 3, 3), true);
  assert.equal(W.rowDropFull(full, 3, 2), false);
  assert.deepEqual(W.pairableCards(full, 'Y').map(c => c.exIds.length), [], '满员的组合不在「和…组合」的候选里');
  assert.deepEqual(W.pairableCards(nearly, 'Y').map(c => c.exIds.length), [M - 1, 1]);
  // 已经超限的旧组合：照常规整、组内照常挪，不拆不截
  const old = idsN(M + 2, 'o').map(id => ({ ...one(id), altGroup: 'gold' }));
  assert.equal(size(W.normalizeGroups(old), 'gold'), M + 2);
  assert.equal(size(W.moveRow(old, 3, 2), 'gold'), M + 2);
  assert.equal(W.comboFull(full, gid), true);
  assert.equal(W.comboFull(nearly, gid), false);
});

t('组合成员的标记：字母按位置 A B C…，颜色五种循环', () => {
  // 防的错：第 6 个成员取到不存在的第 6 种颜色（没有色带）；字母跟着颜色一起循环，两个成员同一个字母
  assert.deepEqual(W.memberMark(0), { letter: 'A', slot: 1 });
  assert.deepEqual(W.memberMark(4), { letter: 'E', slot: 5 });
  assert.deepEqual(W.memberMark(5), { letter: 'F', slot: 1 });
  assert.deepEqual(W.memberMark(14), { letter: 'O', slot: 5 });
});

t('换做法重铺底稿保留每个位置的先后号（B38 B-01）：轮换着做的组合里换掉的行沿用原位置的 ord，不退成一个做完再一个', () => {
  // 防的错：refillDraft 换掉的新行没有 ord，轮换组合变成「一个动作做完再做下一个」
  let exs = W.groupExercises([ex('A', [[1, 1], [1, 1], [1, 1]]), ex('B', [[2, 2], [2, 2], [2, 2]])], ['A', 'B']);
  const gid = exs[0].altGroup;
  exs = W.arrangeGroup(exs, gid, true);
  const fresh = [0, 1, 2].map(i => ({ id: `n${i}`, weight: 9, reps: 9, ghost: true }));
  exs = exs.map(e => (e.id === 'A' ? { ...e, sets: W.refillDraft(e.sets, fresh) } : e));
  assert.deepEqual(exs[0].sets.map(s => s.ord), [0, 2, 4]);
  assert.equal(W.isAlternating(exs, gid), true);
  assert.deepEqual(W.refillDraft([{ id: 'a', weight: 1, reps: 1, ghost: true, ord: 3 }], fresh.slice(0, 1)).map(s => s.ord), [3], '全是底稿整套换也带 ord');
});

t('拖动作进别的组合（B38 B-01）：先后号跟着落点走，不带着旧组合的先后', () => {
  // 防的错：轮换组合甲的 A 带着 ord 拖进逐个做的组合乙，乙的先后被打乱；拖进轮换的乙，A 不进轮换
  let two = W.groupExercises([ex('A', [[1, 1], [1, 1], [1, 1]]), ex('B', [[1, 1], [1, 1], [1, 1]]), ex('C', [[1, 1], [1, 1]]), ex('D', [[1, 1], [1, 1]])], ['A', 'B']);
  two = W.groupExercises(two, ['C', 'D']);
  const ga = two[0].altGroup;
  const gb = two[2].altGroup;
  two = W.arrangeGroup(two, ga, true);
  const lineOf = (exs, gid) => W.flatRows(exs).filter(r => r.cardKey === `g:${gid}`).map(r => r.setId).join(' ');
  const into = (exs, gid) => {
    const rows = W.reorderRows(exs);
    return W.moveRow(exs, rows.findIndex(r => r.kind === 'ex' && r.exId === 'A'), rows.findIndex(r => r.kind === 'tail' && r.gid === gid) - 1);
  };
  const seq = into(two, gb);
  assert.equal(lineOf(seq, gb), 'C1 C2 D1 D2 A1 A2 A3', '逐个做的组合：A 排在末位');
  assert.ok(seq.find(e => e.id === 'A').sets.every(s => s.ord === undefined));
  let alt = W.groupExercises([ex('A', [[1, 1], [1, 1], [1, 1]]), ex('B', [[1, 1], [1, 1], [1, 1]]), ex('C', [[1, 1], [1, 1]]), ex('D', [[1, 1], [1, 1]])], ['A', 'B']);
  alt = W.groupExercises(alt, ['C', 'D']);
  alt = W.arrangeGroup(W.arrangeGroup(alt, alt[0].altGroup, true), alt[2].altGroup, true);
  const mixed = into(alt, alt[2].altGroup);
  assert.equal(lineOf(mixed, mixed.find(e => e.id === 'C').altGroup), 'C1 D1 A1 C2 D2 A2 A3', '轮换的组合：A 轮进末位');
  assert.equal(W.isAlternating(mixed, mixed.find(e => e.id === 'C').altGroup), true);
});

/** 编辑旧训练：记录里的组按线上第几个记成 seq（1…n），不是时间戳；组都是做完的 */
const doneSets = (id, seqs) => seqs.map((q, i) => ({ id: `${id}${i + 1}`, weight: 1, reps: 1, ...(q ? { seq: q } : {}) }));
const recorded = (id, seqs) => ({ id, name: id, category: 'STRENGTH', sets: doneSets(id, seqs) });

t('拆开组合按线上先后排，补过组（没有 seq）的动作不排到最前（B41 C-07）', () => {
  // 防的错：splitGroup 按 seq ?? 0，补记的组没号就被当成最早，B 排到 A 前面
  const exs = W.groupExercises([recorded('B', [2, 4, 0]), recorded('A', [1, 3])], ['B', 'A']);
  const gid = exs[0].altGroup;
  assert.equal(W.flatRows(exs).map(r => r.setId).join(' '), 'A1 B1 A2 B2 B3', '前提：线上 A 在 B 前');
  assert.deepEqual(W.splitGroup(exs, gid).map(e => e.id), ['A', 'B']);
});

t('编辑态移出组合 / 拖出组合再并进别的组合：seq 一起剥掉，接在线尾；进行中那场（时间戳 seq）照旧带着（B41 C-08）', () => {
  // 防的错：移出只剥 ord 不剥 seq，A 的局部号 1、2 和别的组合的 1…3 比，并进去排在最前
  const mk = () => {
    let e = W.groupExercises([recorded('A', [1, 3]), recorded('B', [2])], ['A', 'B']);
    return W.groupExercises([...e, recorded('C', [1, 2]), recorded('D', [3])], ['C', 'D']);
  };
  const lineOfG = (exs, id) => W.flatRows(exs).filter(r => r.cardKey === `g:${exs.find(e => e.id === id).altGroup}`).map(r => r.setId).join(' ');
  const left = W.removeFromGroup(mk(), 'A', true);
  assert.ok(left.find(e => e.id === 'A').sets.every(s => s.seq === undefined && s.ord === undefined));
  assert.equal(lineOfG(W.groupExercises(left, ['C', 'D', 'A']), 'C'), 'C1 C2 D1 A1 A2', '并进别的组合排在线尾');
  // 拖出：从位置条上把 A 拖到最底下＝单独一张卡
  const base = mk();
  const rows = W.reorderRows(base);
  const out = W.moveRow(base, rows.findIndex(r => r.kind === 'ex' && r.exId === 'A'), rows.length - 1, true);
  assert.ok(out.find(e => e.id === 'A').sets.every(s => s.seq === undefined));
  // 拖进另一个组合的末位
  const toD = W.moveRow(base, rows.findIndex(r => r.kind === 'ex' && r.exId === 'A'), rows.findIndex(r => r.kind === 'tail' && r.gid === base[2].altGroup) - 1, true);
  assert.equal(toD.find(e => e.id === 'A').altGroup, base[2].altGroup, '前提：A 进了另一个组合');
  assert.ok(toD.find(e => e.id === 'A').sets.every(s => s.seq === undefined));
  assert.equal(lineOfG(toD, 'C'), 'C1 C2 D1 A1 A2', '落在末位、接在线尾');
  // 进行中那场的 seq 是时间戳，跨组合可比：照旧带着
  assert.deepEqual(W.removeFromGroup(mk(), 'A').find(e => e.id === 'A').sets.map(s => s.seq), [1, 3]);
});

t('编辑态加进组合的成员记成做过的：不是底稿行、没有 seq 接在线尾、参与轮换，也拖得动（B41 C-06）', () => {
  // 防的错：新成员是底稿行（ghost），编辑态只排练过的那截，它进不了轮换也没有把手
  let exs = W.groupExercises([recorded('A', [1, 3]), recorded('B', [2, 4])], ['A', 'B']);
  const gid = exs[0].altGroup;
  const fresh = W.logAsDone({ ...ex('N', [[5, 5], [5, 5]]), altGroup: gid });
  assert.ok(fresh.sets.every(s => !s.ghost && s.seq === undefined));
  exs = [...exs, fresh];
  assert.equal(W.flatRows(exs).map(r => r.setId).join(' '), 'A1 B1 A2 B2 N1 N2', '接在线尾');
  const alt = W.arrangeGroup(exs, gid, true, true);
  assert.equal(W.flatRows(alt).map(r => r.setId).join(' '), 'A1 B1 N1 A2 B2 N2', '进轮换');
  assert.equal(W.moveLineRow(exs, gid, 4, 0, true).find(e => e.id === 'N').sets[0].seq, 1, '拖得动');
});

t('模板工作台热身卡拖进正式区也拦 15 个上限（B42 C-05）', () => {
  // 防的错：只拦了往里加动作，把热身卡拖到线下面能让正式区超过 COMBO_MAX
  const full = Array.from({ length: W.COMBO_MAX }, (_, i) => ex(`F${i}`, [[1, 1]]));
  const warmCard = ex('W', [[1, 1]], { warm: true });
  const exs = [warmCard, ...full];
  const rows = W.reorderRows(exs);
  const line = rows.findIndex(r => r.kind === 'line');
  assert.equal(W.templateDropFull(exs, 0, line, false), true, '按卡排：拖到分界线下面');
  const rowFrom = rows.findIndex(r => r.kind === 'ex' && r.exId === 'W');
  assert.equal(W.templateDropFull(exs, rowFrom, line + 1, true), true, '按动作排');
  assert.equal(W.templateDropFull([warmCard, ...full.slice(1)], 0, line, false), false, '14 个时放得下');
  assert.equal(W.templateDropFull(exs, line + 1, 0, false), false, '正式卡拖进热身区不拦（正式区只会变少）');
});

t('编辑旧训练时并进组合：点过组号的单卡接在线尾，不跳到最前；组合里原来的先后不动；并完没有待做的组', () => {
  // 防的错：单卡上点出来的 seq 是 1、2…，直接和组合里的比就排到最前面；菜单并入和「组合」栏整组加进来是两条路
  const seq = (e, ...ns) => ({ ...e, sets: e.sets.map((s, i) => ({ ...s, ghost: false, seq: ns[i] })) });
  const line = exs => W.flatRows(exs).map(r => r.setId).join(' ');
  const pair = W.groupExercises([ex('A', [[1, 1], [1, 1]]), ex('B', [[2, 2], [2, 2]])], ['A', 'B']);
  const done = [seq(pair[0], 1, 3), seq(pair[1], 2, 4)];
  const single = seq(ex('C', [[3, 3], [3, 3]]), 1, 2);
  assert.equal(line(W.groupExercises([...done, single], ['A', 'B', 'C'], true)), 'A1 B1 A2 B2 C1 C2');
  const fresh = { ...seq(ex('D', [[4, 4], [4, 4]])), altGroup: 'g9' };
  assert.equal(line(W.placeNewGroup([single], [fresh], ['C'], ['D', 'C'], true)), 'D1 D2 C1 C2');
  // 进行中的训练里号是真实先后，照留
  assert.ok(W.groupExercises([...done, single], ['A', 'B', 'C']).find(e => e.id === 'C').sets.every(s => s.seq));

  const joined = W.doneInGroups(W.groupExercises([...done, ex('E', [[5, 5]]), ex('F', [[6, 6]])], ['A', 'B', 'E'], true));
  assert.deepEqual(joined.map(e => [e.id, e.sets.some(s => s.ghost)]), [['A', false], ['B', false], ['E', false], ['F', true]], '单独的卡保持待做');
  assert.equal(W.doneInGroups(joined), joined, '没有待做的原样返回');
});
