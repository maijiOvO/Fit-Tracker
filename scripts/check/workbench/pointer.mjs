/** 指针（书签）：点组号、拖书签、挪卡、热身线 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { W } from './_env.mjs';
import { ex, fill, read, tap } from './_fixtures.mjs';

t('一路往下：指针跟着做完走，默认选中指针下面那组', () => {
  let exs = [ex('A', [[50, 10], [50, 10], [50, 10]]), ex('B', [[20, 12], [20, 12]])];
  assert.equal(W.nextPendingRow(exs).setId, 'A1');
  exs = tap(exs, 'A1').exs;
  exs = tap(exs, 'A2').exs;
  assert.equal(read(exs), 'A1[D] A2[D] | A3[p] B1[p] B2[p]');
  assert.equal(W.nextPendingRow(exs).setId, 'A3');
});

t('做了一半去做别的：那张卡挪到当前卡下面，当前卡剩下的组落在指针上面', () => {
  let exs = [ex('A', [[50, 10], [50, 10], [50, 10]]), ex('B', [[20, 12]]), ex('C', [[30, 15], [30, 15]])];
  exs = tap(exs, 'A1').exs;
  exs = tap(exs, 'C1').exs;
  assert.equal(read(exs), 'A1[D] A2[D] A3[D] C1[D] | C2[p] B1[p]');
});

t('还没开始就去做别的：那张卡挪到最前面', () => {
  let exs = [ex('A', [[50, 10], [50, 10]]), ex('B', [[20, 12], [20, 12]])];
  exs = tap(exs, 'B1').exs;
  assert.equal(read(exs), 'B1[D] | B2[p] A1[p] A2[p]');
});

t('往回点：指针落回那一组正下方，它后面的全部退到指针下面，卡片不挪', () => {
  // 防的错：往回点只选中、指针留在原处（2026-11-23 之前的规则），读数和指针对不上
  let exs = [ex('A', [[30, 15], [30, 15], [30, 15]]), ex('B', [[60, 15], [60, 15], [60, 15]])];
  exs = tap(exs, 'A1').exs;
  exs = tap(exs, 'B1').exs;
  assert.equal(W.doneCount(exs), 4);
  const r = tap(exs, 'A2');
  assert.equal(r.outcome, 'moved');
  assert.equal(read(r.exs), 'A1[D] A2[D] | A3[p] B1[p] B2[p] B3[p]');
  assert.equal(W.doneCount(r.exs), 2);
});

t('拖指针：缝上面的一律算练过（全零的也算），下面的一律退回', () => {
  let exs = [ex('A', [[50, 10], [0, 0], [50, 10]])];
  exs = W.movePointerTo(exs, 'A', 3);
  assert.equal(read(exs), 'A1[D] A2[D] A3[D] |');
  exs = W.movePointerTo(exs, 'A', 1);
  assert.equal(read(exs), 'A1[D] | A2[p] A3[p]');
});

t('拖指针到别的卡的最底：跨卡经过的全做完（含改过数的），doneCount 跟着变', () => {
  // 2026-10-29 练手臂：最早的卡 A 一直待做，B、C 点组号做完 → [B, C, A]
  let exs = [ex('A', [[10, 15], [22, 15], [22, 15], [22, 15]]), ex('B', [[14, 12]]), ex('C', [[9, 12]])];
  exs = tap(exs, 'B1').exs;
  exs = tap(exs, 'C1').exs;
  assert.equal(read(exs), 'B1[D] C1[D] | A1[p] A2[p] A3[p] A4[p]');
  assert.equal(W.doneCount(exs), 2);
  // 落在 A 第 1 组之前 ＝ 指针原位（底下那张卡没露出来时最容易吸到这里）：什么都不变
  assert.equal(read(W.movePointerTo(exs, 'A', 0)), read(exs));
  exs = W.movePointerTo(exs, 'A', 4);
  assert.equal(read(exs), 'B1[D] C1[D] A1[D] A2[D] A3[D] A4[D] |');
  assert.equal(W.doneCount(exs), 6);
  assert.equal(read(W.movePointerTo(exs, 'B', 0)), '| B1[p] C1[p] A1[p] A2[p] A3[p] A4[p]');
});

t('点组号：同一张卡里点下面的组，经过的都算练过（全零的也算）、指针落在它正下方', () => {
  let exs = [ex('A', [[50, 10], [0, 0], [55, 8], [60, 6]]), ex('B', [[20, 12]])];
  const r = tap(exs, 'A3');
  assert.equal(r.outcome, 'moved');
  exs = r.exs;
  assert.equal(read(exs), 'A1[D] A2[D] A3[D] | A4[p] B1[p]');
  assert.equal(W.nextPendingRow(exs).setId, 'A4');
});

t('点组号：指针正上方那组再点＝什么都不变；点更上面的组＝指针跟过去', () => {
  let exs = [ex('A', [[50, 10], [50, 10], [50, 10]])];
  exs = tap(exs, 'A3').exs;
  assert.equal(read(exs), 'A1[D] A2[D] A3[D] |');
  const same = tap(exs, 'A3');
  assert.equal(same.outcome, 'select');
  assert.deepEqual(same.exs, exs);
  const back = tap(exs, 'A1');
  assert.equal(back.outcome, 'moved');
  assert.equal(read(back.exs), 'A1[D] | A2[p] A3[p]');
});

t('用户流程：点 1、点 2，回头点 1 改数 → 指针回到 1–2，只有组 1 变；再点 3 照常前进', () => {
  const r = id => ({ exId: 'A', setId: id });
  const w = exs => exs[0].sets.map(s => s.weight).join(' ');
  let exs = [ex('A', [[20, 10], [20, 10], [20, 10], [20, 10]])];
  exs = tap(exs, 'A1').exs;
  exs = tap(exs, 'A2').exs;
  assert.equal(read(exs), 'A1[D] A2[D] | A3[p] A4[p]');
  exs = tap(exs, 'A1').exs;
  assert.equal(read(exs), 'A1[D] | A2[p] A3[p] A4[p]');
  exs = W.applySetUpdate(exs, r('A1'), { weight: 25 });
  exs = W.applySetUpdate(exs, r('A1'), { reps: 12 });
  assert.equal(w(exs), '25 20 20 20');
  assert.equal(exs[0].sets.map(s => s.reps).join(' '), '12 10 10 10');
  // 打字结算也一样
  exs = W.applySetUpdate(exs, r('A1'), { weight: 30, holdFollow: true });
  exs = W.applySetUpdate(exs, r('A1'), { followFrom: { kg: 25 } });
  assert.equal(w(exs), '30 20 20 20');
  // 改指针下面的组 2：后面的 3、4 也不动
  exs = W.applySetUpdate(exs, r('A2'), { weight: 22.5 });
  assert.equal(w(exs), '30 22.5 20 20');
  exs = tap(exs, 'A3').exs;
  assert.equal(read(exs), 'A1[D] A2[D] A3[D] | A4[p]');
});

t('指针的位置：没点过在第一组上方；点哪组就在哪组正下方（往回点、全零的组、另一张卡都一样）', () => {
  let exs = [ex('A', [[20, 10], [20, 10], [20, 10]]), ex('B', [[0, 0], [30, 8]])];
  assert.deepEqual(W.pointerSeam(exs), { exId: 'A', gap: 0 });
  assert.equal(W.doneCount(exs), 0);
  exs = tap(exs, 'A2').exs;
  assert.deepEqual(W.pointerSeam(exs), { exId: 'A', gap: 2 });
  exs = tap(exs, 'A1').exs;
  assert.deepEqual(W.pointerSeam(exs), { exId: 'A', gap: 1 });
  // 另一张卡上没填数的组：指针一样到它下面，读数跟着指针
  exs = tap(exs, 'B1').exs;
  assert.deepEqual(W.pointerSeam(exs), { exId: 'B', gap: 1 });
  assert.equal(read(exs), 'A1[D] A2[D] A3[D] B1[D] | B2[p]');
  assert.equal(W.doneCount(exs), 4);
});

t('点组号：改过数的组做完再退回，仍认得改过（不再被前面的组带着跟）；没改过的退回还是底稿', () => {
  let exs = [ex('A', [[50, 10], [50, 10]])];
  exs = fill(exs, 'A1', { weight: 55, touched: { weight: true }, subSets: [{ weight: 40, reps: 8, touched: { reps: true } }] });
  exs = tap(exs, 'A2').exs;
  assert.equal(read(exs), 'A1[D] A2[D] |');
  exs = W.movePointerTo(exs, 'A', 0); // 书签拖回最上面：A1、A2 退回
  assert.equal(read(exs), '| A1[p] A2[p]');
  assert.deepEqual(exs[0].sets[0].touched, { weight: true }, 'touched survives done → revert');
  assert.deepEqual(exs[0].sets[0].subSets[0].touched, { reps: true }, 'drop-set touched survives done → revert');
  assert.equal(exs[0].sets[1].touched, undefined, 'an untouched draft stays untouched after done → revert');
});

t('点组号：全零的组照样能点，指针落到它下面', () => {
  // 防的错：全零的组点了没反应、弹「还没填数」（2026-11-23 起指针只是位置，不看有没有数）
  let exs = [ex('A', [[50, 10], [0, 0], [50, 10]])];
  exs = tap(exs, 'A1').exs;
  const r = tap(exs, 'A2');
  assert.equal(r.outcome, 'moved');
  assert.equal(read(r.exs), 'A1[D] A2[D] | A3[p]');
});

t('点组号：点别的卡 → 那张卡挪到当前卡下面、指针到被点的组；往回点不挪卡；还没开始就挪到最前', () => {
  let exs = [ex('A', [[50, 10], [50, 10], [50, 10]]), ex('B', [[20, 12]]), ex('C', [[30, 15], [30, 15], [30, 15]])];
  exs = tap(exs, 'A1').exs;
  exs = tap(exs, 'C2').exs;
  assert.equal(read(exs), 'A1[D] A2[D] A3[D] C1[D] C2[D] | C3[p] B1[p]');
  const r = tap(exs, 'A2');
  assert.equal(r.outcome, 'moved');
  assert.equal(read(r.exs), 'A1[D] A2[D] | A3[p] C1[p] C2[p] C3[p] B1[p]');

  let fresh = [ex('A', [[50, 10], [50, 10]]), ex('B', [[20, 12], [20, 12]])];
  fresh = tap(fresh, 'B2').exs;
  assert.equal(read(fresh), 'B1[D] B2[D] | A1[p] A2[p]');
});

t('刚做完的那组＝指针正上方那一组（选中只认它）', () => {
  let exs = [ex('A', [[50, 10], [50, 10]])];
  exs = tap(exs, 'A1').exs;
  exs = tap(exs, 'A2').exs;
  const r1 = W.flatRows(exs)[0];
  const r2 = W.flatRows(exs)[1];
  assert.equal(W.isJustDone(exs, r1), false);
  assert.equal(W.isJustDone(exs, r2), true);
});

t('编辑旧训练点组号：只动被点的这一组，不挪卡、不扫别的组', () => {
  // 练完的训练：记录里的组做完、没有 seq（入册时剥掉）；编辑时在 A 后面加了两组待做
  const rec = (id, sets) => ({ ...ex(id, sets), sets: ex(id, sets).sets.map(({ ghost: _g, ...s }) => ({ ...s, ghost: false })) });
  const base = [rec('A', [[50, 10], [50, 10]]), rec('B', [[20, 12], [20, 12]])];
  base[0].sets.push({ id: 'A3', weight: 55, reps: 8, ghost: true }, { id: 'A4', weight: 0, reps: 0, ghost: true });
  const tapE = (exs, setId) => W.tapSetNumEditing(exs, W.flatRows(exs).find(x => x.setId === setId));
  const ids = exs => exs.map(e => `${e.id}:${e.sets.map(s => s.id).join(',')}`).join(' ');

  // 记录里的组：只选中，数据一点不动
  let r = tapE(base, 'B2');
  assert.equal(r.outcome, 'select');
  assert.equal(r.exs, base);
  // 编辑时加的组（全零的也一样）：原地并进记录的样子；卡和组的顺序不变，别的组（含后面的 B）不动
  assert.equal(tapE(base, 'A4').outcome, 'moved');
  r = tapE(base, 'A3');
  assert.equal(r.outcome, 'moved');
  assert.equal(ids(r.exs), ids(base));
  const a3 = W.findSet(r.exs, { exId: 'A', setId: 'A3' });
  assert.equal(a3.ghost, false);
  assert.ok(a3.seq > 0, 'tapped-done set gets a seq');
  assert.deepEqual(r.exs[1], base[1]);
  assert.deepEqual(r.exs[0].sets.filter(s => s.id !== 'A3'), base[0].sets.filter(s => s.id !== 'A3'));
  // 这次编辑点实的组（有 seq）选过别的再点回来：只选中，不退回（审查 A3：退回的组保存时会被剥掉）
  const r2 = tapE(tapE(r.exs, 'B1').exs, 'A3');
  assert.equal(r2.outcome, 'select');
  assert.equal(r2.exs, r.exs);
});

t('insertDoneCards：并进工作台的做过的卡插在第一张有待做行的卡前面，指针以上仍全是做过的（上架审查 C04）', () => {
  const ex = (id, sets) => ({ id, name: id, category: 'STRENGTH', sets });
  const done = id => ({ id, weight: 60, reps: 5 });
  const ghost = id => ({ id, weight: 60, reps: 5, ghost: true });
  const base = [ex('A', [done('a1'), ghost('a2')]), ex('B', [ghost('b1')])];
  const Z = [ex('Z', [done('z1'), done('z2')])];
  const r = W.insertDoneCards(base, Z);
  assert.deepEqual(r.map(e => e.id), ['Z', 'A', 'B']);
  assert.equal(W.pointerIndex(r), 3, '直接追加时指针跑到 5，A、B 的待做行被挤到指针上面');
  assert.equal(W.doneCount(r), 3);
  assert.deepEqual(W.nextPendingRow(r), { exId: 'A', setId: 'a2' });
  // 整场都做完了：接在最后
  const full = [ex('A', [done('a1')])];
  assert.deepEqual(W.insertDoneCards(full, Z).map(e => e.id), ['A', 'Z']);
});

t('热身区：拖过分区线换区，热身卡始终排最前，动作组合整组一个区', () => {
  const ids = exs => exs.map(e => `${e.id}${e.warm ? '*' : ''}`).join(' ');
  const A = ex('A', [[40, 10]]);
  const B = ex('B', [[60, 8]]);
  const C = ex('C', [[20, 12]]);
  // 位置条：没有热身卡时分区线在第 0 行，卡是 1、2、3
  assert.equal(W.warmCardCount([A, B, C]), 0);
  let exs = W.moveCard([A, B, C], 2, 0);
  assert.equal(ids(exs), 'B* A C', '第 2 行的 B 拖到线上面＝进热身区');
  assert.equal(W.warmCardCount(exs), 1);
  // 现在位置条是 B* | 线 | A C：A 在第 2 行，拖到第 0 行排到热身区最前
  exs = W.moveCard(exs, 2, 0);
  assert.equal(ids(exs), 'A* B* C');
  // 区内换位不换区：A*(0) 拖到第 1 行
  assert.equal(ids(W.moveCard(exs, 0, 1)), 'B* A* C');
  // 拖回线下面＝回正式区，标记整个去掉（不留 warm:false 进库）
  const back = W.moveCard(exs, 0, 3);
  assert.equal(ids(back), 'B* C A');
  assert.equal('warm' in back[2], false);
  // 分区线自己拖不动
  assert.equal(W.moveCard(exs, 2, 0), exs);
  // 正式区里排序和以前一样
  assert.equal(ids(W.moveCard([A, B, C], 1, 3)), 'B C A');
  // 动作组合整组进热身区
  const g = [A, { ...B, altGroup: 'g' }, { ...C, altGroup: 'g' }];
  assert.equal(ids(W.moveCard(g, 2, 0)), 'B* C* A');
  // normalizeGroups：新加的热身卡（追加在末尾）排到热身区末尾；组跟第一个成员的区
  assert.equal(ids(W.normalizeGroups([{ ...A, warm: true }, B, { ...C, warm: true }])), 'A* C* B');
  assert.equal(ids(W.normalizeGroups([A, { ...B, altGroup: 'g' }, { ...C, altGroup: 'g', warm: true }])), 'A B C');
  // 没有热身卡的旧数据原样（同一个数组，不白白换身份）
  const old = [A, B, C];
  assert.equal(W.warmFirst(old), old);
});

t('点组号（B38 B-05）：待做的卡被拖到练过的卡上面，点它的组号不退回下面练过的组', () => {
  // 防的错：点上面那张卡的第 1 组，指针往上挪，下面练过的 2 组全退回待做
  let exs = [ex('A', [[1, 1], [1, 1], [1, 1]]), ex('B', [[2, 2], [2, 2]])];
  exs = tap(exs, 'B2').exs;
  assert.equal(W.doneCount(exs), 2);
  exs = [exs.find(e => e.id === 'A'), exs.find(e => e.id === 'B')].sort((a, b) => (a.id === 'A' ? -1 : 1));
  assert.equal(read(exs), 'A1[p] A2[p] A3[p] B1[D] B2[D] |');
  const r = tap(exs, 'A1');
  assert.equal(W.doneCount(r.exs), 3);
  assert.equal(read(r.exs), 'B1[D] B2[D] A1[D] | A2[p] A3[p]');
});
