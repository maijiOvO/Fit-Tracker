#!/usr/bin/env node
/**
 * 工作台「做到哪了」与动作组合的逻辑自检（src/utils/workbench.ts、src/utils/load.ts）。
 *
 * e2e 只走原有的点组号 / ±5 路径，换卡、往回点、动作组合、编辑旧训练、带正负的负荷它都没测到（假的成功信号：全绿 ≠ 测到了）。
 * 这里不起浏览器，用 esbuild 把两个纯函数模块打成临时 ESM 直接跑断言，几百毫秒。
 *
 * 用法：node scripts/workbench-check.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'wb-check-'));
const out = join(dir, 'wb.mjs');
await build({
  stdin: {
    contents:
      "export * from './src/utils/workbench.ts'; export * from './src/utils/load.ts'; export * as L from './src/utils/loadable.ts'; export * as S from './src/utils/scrubFeel.ts'; export * as A from './src/utils/exerciseAttrs.ts'; export * as X from './src/constants/exercises.ts'; export * as SW from './src/utils/setWrite.ts'; export * as V from './src/utils/setValues.ts'; export * as P from './src/utils/plates.ts'; export * as RT from './src/utils/reorderTrail.ts';",
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'silent',
});
const W = await import(pathToFileURL(out).href);
rmSync(dir, { recursive: true, force: true });

let n = 0;
const t = (name, fn) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

/** 动作：name + 每组 [重量, 次数]，全部待做 */
const ex = (id, sets, extra = {}) => ({
  id,
  name: id,
  category: 'STRENGTH',
  sets: sets.map(([w, r], i) => ({ id: `${id}${i + 1}`, weight: w, reps: r, ghost: true })),
  ...extra,
});
/** 一行一行念出来：A1[D] |P| A2[p] … */
const read = exs => {
  const flat = W.flatRows(exs);
  const P = W.pointerIndex(exs);
  return flat
    .map((r, i) => {
      const s = W.findSet(exs, r);
      const st = s.ghost ? 'p' : 'D';
      return `${i === P ? '| ' : ''}${r.setId}[${st}]`;
    })
    .join(' ') + (P === flat.length ? ' |' : '');
};
/** 点组号：指针挪到这一组正下方 */
const tap = (exs, setId) => {
  const r = W.flatRows(exs).find(x => x.setId === setId);
  const res = W.tapSetNum(exs, r);
  return { exs: W.normalizeGroups(res.exs), outcome: res.outcome };
};
const fill = (exs, setId, patch) => exs.map(e => ({ ...e, sets: e.sets.map(s => (s.id === setId ? { ...s, ...patch } : s)) }));

console.log('workbench-check');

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

// ── 递减继承（2026-11-18）─────────────────────────────────────
const chain = exs => exs[0].sets.map(st => [W.signedKg(st, exs[0]), ...(st.subSets ?? []).map(x => W.signedKg(x, exs[0], st))].join('/')).join(' ');
const rA = id => ({ exId: 'A', setId: id });

t('不带正负的卡改重量（补丁带着 bodyweightMode: undefined）：递减档照普通重量平移，不写号、过 0 截住', () => {
  // 防的错：weightFromShown / restoreUpdate 的补丁带 bodyweightMode 键，被当成带正负的平移，档写成辅助、主组降档反而涨
  let exs = [ex('A', [[20, 8]])];
  exs[0].sets[0].subSets = [{ id: 'd1', weight: 10, reps: 8 }];
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 7.5, plateUnit: 'kg', bodyweightMode: undefined });
  assert.equal(chain(exs), '7.5/0');
  assert.equal(exs[0].sets[0].subSets[0].bodyweightMode, undefined);
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 30, bodyweightMode: undefined });
  assert.equal(chain(exs), '30/20');
  assert.equal(exs[0].sets[0].subSets[0].bodyweightMode, undefined);
});

t('平移被 0 截住的档记得本来的差值：母组降下去再升回来，原样回来（不入册）；别的组不动', () => {
  // 防的错：20→10 的递减，母组改成 5 把档截成 0，再改回 20 档成了 15
  let exs = [ex('A', [[20, 8], [10, 8]])];
  exs[0].sets[0].subSets = [{ id: 'd1', weight: 10, reps: 8 }];
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 5 });
  assert.equal(chain(exs), '5/0 10');
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 20 });
  assert.equal(chain(exs), '20/10 10');
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 5 });
  const stripped = W.stripWorkbenchSet(exs[0].sets[0]);
  assert.equal(stripped.subSets[0].want, undefined);
  // 被截住的那一档自己改了数：以后按改的数算，不再回到原来的差值
  exs = W.applySetUpdate(exs, rA('A1'), { subSets: [{ ...exs[0].sets[0].subSets[0], weight: 2, touched: { weight: true } }] });
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 20 });
  assert.equal(chain(exs).split(' ')[0], '20/2');
});

t('手改过的档不跟母组，但母组降到它下面时不翻成递增：贴着母组，母组回去它也回去', () => {
  let exs = [ex('A', [[60, 8]])];
  exs[0].sets[0].subSets = [{ id: 'd1', weight: 45, reps: 8, touched: { weight: true } }, { id: 'd2', weight: 35, reps: 8 }];
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 40 });
  assert.equal(chain(exs), '40/40/15');
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 60 });
  assert.equal(chain(exs), '60/45/35');
  // 递增档反过来：母组升过它时贴着母组
  exs[0].sets[0].subSets = [{ id: 'u1', weight: 70, reps: 8, touched: { weight: true } }];
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 80 });
  assert.equal(chain(exs), '80/80');
});

t('母组只换号（辅助 ⇄ 负重）：自己的递减档保持差值跟过去；别的组不换', () => {
  const a = (id, w, sub) => ({ id, weight: w, reps: 5, ghost: true, bodyweightMode: 'assisted', subSets: [{ id: `${id}d`, weight: sub, reps: 5, bodyweightMode: 'assisted' }] });
  let exs = [{ id: 'A', name: 'A', category: 'STRENGTH', sets: [a('A1', 20, 25), a('A2', 20, 25)] }];
  exs = W.applySetUpdate(exs, rA('A1'), { bodyweightMode: 'weighted' });
  assert.equal(chain(exs), '20/15 -20/-25');
});

t('不带正负的卡：递减档上抄来的旧辅助号在平移时清掉，按看到的数走；带正负的卡照旧按号平移（审查第 19 批）', () => {
  // 防的错：shiftRow 又按「档上有号就带正负」平移 —— 看着是 40 的档，母组 50 → 55 后反倒变成 35，号还一直留着、纪录按 0 比
  const old = (id, w) => ({ id, weight: w, reps: 5, bodyweightMode: 'assisted' });
  let exs = [{ id: 'A', name: 'A', category: 'STRENGTH', sets: [{ id: 'A1', weight: 50, reps: 5, ghost: true, subSets: [old('d1', 40)] }] }];
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 55, bodyweightMode: undefined });
  const [d1] = exs[0].sets[0].subSets;
  assert.equal(d1.weight, 45);
  assert.equal(d1.bodyweightMode, undefined);
  // 改第一档、带下面的档（shiftLowerSubs）：看改的那一档的号认卡，不看下面档自己的旧号
  exs = [{ id: 'A', name: 'A', category: 'STRENGTH', sets: [{ id: 'A1', weight: 60, reps: 5, ghost: true, subSets: [{ id: 'd1', weight: 50, reps: 5 }, old('d2', 40)] }] }];
  exs = W.applySetUpdate(exs, rA('A1'), { subSets: [{ id: 'd1', weight: 45, reps: 5, bodyweightMode: undefined }, old('d2', 40)] });
  const d2 = exs[0].sets[0].subSets[1];
  assert.deepEqual([d2.weight, d2.bodyweightMode], [35, undefined]);
  // 对照：带正负的卡写重量带着号，档按带符号的数平移、号照写（辅助 20 → 15，辅助 25 的档跟到辅助 20）
  const a = { id: 'A1', weight: 20, reps: 5, ghost: true, bodyweightMode: 'assisted', subSets: [old('s1', 25)] };
  exs = W.applySetUpdate([{ id: 'A', name: 'A', category: 'STRENGTH', sets: [a] }], rA('A1'), { weight: 15, bodyweightMode: 'assisted' });
  assert.equal(chain(exs), '-15/-20');
});

t('不带正负的卡：母组和档都记着旧辅助号，差值也按看到的数算（横拖 / 打字、改母组 / 改档，D9 审查）', () => {
  // 防的错：差值走 signedKg 读到母组上的旧号 —— 母组 50 → 55 算成 +105（档 40 变 145）、改第一档 50 → 45 算成 +5 或 −95
  // （下一档 40 变 45 或被截到 0），手改过的档被当成递增、拽到母组上。旧版 toGhostSets 抄号时母组和档是一起带号的
  const A = (id, w, extra = {}) => ({ id, weight: w, reps: 5, bodyweightMode: 'assisted', ...extra });
  const mk = (subs, parent = 60) => [{ id: 'A', name: 'A', category: 'STRENGTH', sets: [{ ...A('A1', parent), ghost: true, subSets: subs }] }];
  const plain = exs => exs[0].sets[0].subSets.map(x => `${x.weight}${x.bodyweightMode ? '!' : ''}`).join('/');
  const p = { bodyweightMode: undefined };
  // 横拖 / ± 母组 50 → 55：档 40 → 45
  let exs = W.applySetUpdate(mk([A('d1', 40)], 50), rA('A1'), { weight: 55, ...p });
  assert.equal(plain(exs), '45');
  // 母组打字 50 → 55 再离开：界面传的 base 是看到的 50
  exs = W.applySetUpdate(mk([A('d1', 40)], 50), rA('A1'), { weight: 55, ...p, holdFollow: true });
  exs = W.applySetUpdate(exs, rA('A1'), { followFrom: { kg: 50 } });
  assert.equal(plain(exs), '45');
  // 横拖第一档 50 → 45：60→50→40 变成 60→45→35
  const drag = [{ ...A('d1', 45), ...p }, A('d2', 40)];
  exs = W.applySetUpdate(mk([A('d1', 50), A('d2', 40)]), rA('A1'), { subSets: drag });
  assert.equal(plain(exs), '45/35');
  // 第一档打字 50 → 45 再离开
  exs = W.applySetUpdate(mk([A('d1', 50), A('d2', 40)]), rA('A1'), { subSets: drag, holdFollow: true });
  exs = W.applySetUpdate(exs, rA('A1'), { followFrom: { kg: 50, sub: 0 } });
  assert.equal(plain(exs), '45/35');
  // 手改过的 40 档（递减）：母组 50 → 55 不越过它，原地不动
  exs = W.applySetUpdate(mk([{ id: 'd1', weight: 40, reps: 5, touched: { weight: true } }], 50), rA('A1'), { weight: 55, ...p });
  assert.equal(plain(exs), '40');
});

t('底稿：不带正负的卡不抄组上的旧号（母组、递减档都清），重量按看到的数；带正负的卡号照抄（审查第 19 批）', () => {
  // 防的错：换了器材 / 关了带正负，没动过的底稿组还记着辅助，入册后纪录一直按 0 比
  const last = { id: 'L', weight: 30, reps: 8, bodyweightMode: 'assisted', plateUnit: 'kg', subSets: [{ id: 'Ld', weight: 35, reps: 6, bodyweightMode: 'assisted' }] };
  const [plain] = W.V.toGhostSets([last], 'p', ['weight', 'reps'], false);
  assert.deepEqual(plain, { id: 'p_0', weight: 30, reps: 8, plateUnit: 'kg', subSets: [{ id: 'p_0_sub0', weight: 35, reps: 6, plateUnit: 'kg' }], ghost: true });
  const [signed] = W.V.toGhostSets([last], 'p', ['weight', 'reps'], true);
  assert.deepEqual([signed.bodyweightMode, signed.subSets[0].bodyweightMode], ['assisted', 'assisted']);
});

t('加一档递减：只加在这一组上，别的组不出现这一档', () => {
  let exs = [ex('A', [[60, 8], [60, 8], [70, 6]])];
  exs = W.applySetUpdate(exs, rA('A1'), { subSets: [{ id: 'n1', weight: 50, reps: 8 }] });
  assert.equal(chain(exs), '60/50 60 70');
});

t('手打的数不在格子上：自己的递减档原样平移，不吸到格子；打的数在格子上才照常吸', () => {
  const snapFor = () => kg => Math.round(kg / 2.5) * 2.5;
  let exs = [ex('A', [[60, 8]])];
  exs[0].sets[0].subSets = [{ id: 'd1', weight: 51, reps: 8 }];
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 61.2, holdFollow: true }, snapFor);
  exs = W.applySetUpdate(exs, rA('A1'), { followFrom: { kg: 60 } }, snapFor);
  assert.equal(chain(exs), '61.2/52.2');
  exs = W.applySetUpdate(exs, rA('A1'), { weight: 65, holdFollow: true }, snapFor);
  exs = W.applySetUpdate(exs, rA('A1'), { followFrom: { kg: 61.2 } }, snapFor);
  assert.equal(chain(exs), '65/55');
});

t('改不是最新做完的组：同一组里的递减链照样保持差值，后面组的递减档不动', () => {
  const r = id => ({ exId: 'A', setId: id });
  let exs = [ex('A', [[60, 8], [60, 8], [60, 8]])];
  exs[0].sets.forEach((st, i) => (st.subSets = [{ id: `d${i}a`, weight: 50, reps: 8 }, { id: `d${i}b`, weight: 40, reps: 8 }]));
  exs = tap(exs, 'A2').exs;
  const s0 = exs[0].sets[0];
  exs = W.applySetUpdate(exs, r('A1'), { subSets: [{ ...s0.subSets[0], weight: 45 }, s0.subSets[1]] });
  assert.equal(exs[0].sets.map(st => [st.weight, ...st.subSets.map(x => x.weight)].join('/')).join(' '), '60/45/35 60/50/40 60/50/40');
  // 母组改重量：自己的递减档跟着挪，后面的组不动
  exs = W.applySetUpdate(exs, r('A1'), { weight: 70 });
  assert.equal(exs[0].sets.map(st => [st.weight, ...st.subSets.map(x => x.weight)].join('/')).join(' '), '70/55/45 60/50/40 60/50/40');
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

t('递减档：改某一档的次数、重量，别的组的同一档都不变', () => {
  const r = exs => W.flatRows(exs)[0];
  let exs = [ex('A', [[60, 8], [60, 8]])];
  exs[0].sets.forEach((st, i) => (st.subSets = [{ id: `d${i}`, weight: 50, reps: 8 }]));
  const s0 = exs[0].sets[0];
  exs = W.applySetUpdate(exs, r(exs), { subSets: [{ ...s0.subSets[0], reps: 6 }] });
  assert.deepEqual(exs[0].sets.map(s => s.subSets[0].reps), [6, 8]);
  exs = W.applySetUpdate(exs, r(exs), { subSets: [{ ...exs[0].sets[0].subSets[0], weight: 45 }] });
  assert.deepEqual(exs[0].sets.map(s => s.subSets[0].weight), [45, 50]);
});

t('改回上次：重量改离默认值才给目标；默认值＝上次的数按今天的馆取整；换算零头、切单位后的同一个重量不算改过', () => {
  // 防的错：没改过也亮「改回上次」（切到 lb 后 60 kg 显示成 132.28）；或改回的是没取整的原数
  const set = (weight, ref) => ({ id: 's', weight, reps: 8, ghost: true, ...(ref ? { prefillRef: ref } : {}) });
  const snap = kg => Math.round(kg / 2.5) * 2.5;
  assert.equal(W.SW.restoreKgOf(set(65), 1, 'kg'), undefined, 'first time: nothing to go back to');
  assert.equal(W.SW.restoreKgOf(set(60, { kg: 60, unit: 'kg' }), 1, 'kg', snap), undefined);
  assert.equal(W.SW.restoreKgOf(set(65, { kg: 60, unit: 'kg' }), 1, 'kg', snap), 60);
  // 上次 22 kg、这家馆只能挂 22.5：默认值是 22.5，停在 22.5 或原数 22 都不算改过；改到 25 就改回 22.5（同馆同片 keep 的除外，见下）
  assert.equal(W.SW.restoreKgOf(set(22.5, { kg: 22, unit: 'kg' }), 1, 'kg', snap), undefined);
  assert.equal(W.SW.restoreKgOf(set(22, { kg: 22, unit: 'kg' }), 1, 'kg', snap), undefined);
  assert.equal(W.SW.restoreKgOf(set(25, { kg: 22, unit: 'kg' }), 1, 'kg', snap), 22.5);
  // 防 C45：同馆同片原样抄的（keep）改回原数 14，不是取整后的 15；换过台的（keep:false）照旧回到格子上
  assert.equal(W.SW.restoreKgOf(set(16, { kg: 14, unit: 'kg', keep: true }), 1, 'kg', snap), 14);
  assert.equal(W.SW.restoreKgOf(set(14, { kg: 14, unit: 'kg', keep: true }), 1, 'kg', snap), undefined);
  assert.equal(W.SW.restoreKgOf(set(25, { kg: 22, unit: 'kg', keep: false }), 1, 'kg', snap), 22.5);
  // 顶栏切到 lb：同一个 60 kg 显示成 132.28，不算改过
  assert.equal(W.SW.restoreKgOf(set(60, { kg: 60, unit: 'kg' }), 1, 'lbs'), undefined);
  // 辅助：上次辅助 20，现在辅助 15 → 改回 −20
  assert.equal(W.SW.restoreKgOf({ ...set(15, { kg: -20, unit: 'kg' }), bodyweightMode: 'assisted' }, -1, 'kg'), -20);
  // 改回的写法：带正负的连号一起写，「改过重量」撤掉、别的格子的标记留着
  const u = W.SW.restoreUpdate({ ...set(15), touched: { weight: true, reps: true } }, -20, true);
  assert.deepEqual(u, { weight: 20, bodyweightMode: 'assisted', touched: { reps: true } });
});

t('入册口径（2026-11 用户定）：有数的组都入册，不论点没点过组号；全零的不入册', () => {
  const s = (patch) => ({ id: 'x', weight: 0, reps: 0, ...patch });
  assert.equal(W.willRecord(s({ weight: 60, reps: 8, ghost: true })), true, 'untapped draft with numbers');
  assert.equal(W.willRecord(s({ weight: 60, reps: 8 })), true, 'done');
  assert.equal(W.willRecord(s({ ghost: true, added: true })), false, 'empty added row');
  assert.equal(W.willRecord(s({ ghost: true, touched: { weight: true } })), false, 'touched but all zero');
  assert.equal(W.willRecord(s({})), false, 'done but all zero');
  assert.equal(W.willRecord(s({ ghost: true, subSets: [{ id: 'd', weight: 0, reps: 5 }] })), true, 'only a drop has numbers');
  // 整场：入册的组数＝有数的组数（刊末页的组数从这里来）；只剩全零组的动作整个不入册；工作台标记剥掉
  const exs = [ex('A', [[60, 8], [60, 8], [0, 0]]), ex('B', [[0, 0]])];
  exs[0].sets[0] = { ...exs[0].sets[0], ghost: false, seq: 5, touched: { reps: true } };
  const rec = W.recordedExercises(exs);
  assert.deepEqual(rec.map(e => e.id), ['A']);
  assert.deepEqual(rec[0].sets.map(x => x.id), ['A1', 'A2']);
  assert.ok(rec[0].sets.every(x => !x.ghost && x.seq === undefined && x.touched === undefined));
});

t('入册口径认速度和自定义记录项（上架审查 C21）：只记速度 / RPE / 坡度的组也入册；seq、want、added 都不算数', () => {
  const s = patch => ({ id: 'x', weight: 0, reps: 0, ...patch });
  assert.equal(W.willRecord(s({ speed: 9.5 })), true, 'speed only');
  assert.equal(W.willRecord(s({ custom_高度: 55 })), true, 'custom only');
  assert.equal(W.willRecord(s({ custom_角度: -15 })), true, 'custom may be negative');
  assert.equal(W.willRecord(s({ ghost: true, seq: 1795505657792, want: 60, added: true })), false, 'non-value fields');
  const run = { id: 'T', name: '跑步机', sets: [{ id: 'T1', weight: 0, reps: 0, speed: 10, ghost: false, seq: 3 }, { id: 'T2', weight: 0, reps: 0, speed: 11, ghost: true, touched: { speed: true } }] };
  const rec = W.recordedExercises([run, ex('B', [[100, 5]])]);
  assert.deepEqual(rec.map(e => e.id), ['T', 'B'], '跑步机整个动作不能被丢');
  assert.equal(rec[0].sets.length, 2);
  assert.ok(rec[0].sets.every(x => x.seq === undefined && x.touched === undefined));
});

t('换做法重铺底稿（上架审查 C43）：卡上有做完 / 改过的行就保留在原位、组数不变，不把新做法上次多出来的组接在后面；全是没动过的底稿才整套换', () => {
  const f = n => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, weight: 50, reps: 5, ghost: true }));
  const done = id => ({ id, weight: 60, reps: 8 });
  const draft = id => ({ id, weight: 60, reps: 8, ghost: true });
  assert.deepEqual(W.refillDraft([done('a'), done('b')], f(4)).map(x => x.id), ['a', 'b']);
  assert.deepEqual(W.refillDraft([draft('a'), draft('b')], f(4)).map(x => x.id), ['f0', 'f1', 'f2', 'f3']);
  assert.deepEqual(W.refillDraft([done('a'), draft('b')], f(3)).map(x => x.id), ['a', 'f1']);
  assert.deepEqual(W.refillDraft([{ ...draft('a'), touched: { custom_RPE: true } }, draft('b')], f(2)).map(x => x.id), ['a', 'f1'], '只改了自定义项也算动过');
});

t('底稿 / 添加组只抄开着的记录项（上架审查 gap-2#2、gap-5#1 #2）：关掉的次数、重量不再藏在组里入册；速度和自定义项照抄；改速度记进 touched', () => {
  const last = { id: 'L', weight: 40, reps: 10, duration: 1800, distance: 5, distanceUnit: 'km', speed: 12, custom_坡度: 3, seq: 9, touched: { reps: true } };
  const cardio = W.V.copyValues(last, ['duration', 'distance', 'speed', 'custom_坡度']);
  assert.deepEqual(cardio, { weight: 0, reps: 0, duration: 1800, distance: 5, distanceUnit: 'km', speed: 12, custom_坡度: 3 });
  assert.deepEqual(W.V.copyValues(last, ['weight', 'reps']), { weight: 40, reps: 10 });
  const ghosts = W.V.toGhostSets([last, { id: 'g', weight: 1, reps: 1, ghost: true }], 'p', ['reps'], false);
  assert.deepEqual(ghosts, [{ id: 'p_0', weight: 0, reps: 10, ghost: true }], '底稿只抄开着的、先滤掉 ghost');
  assert.deepEqual(W.SW.markTouched({ id: 's', weight: 0, reps: 0, ghost: true }, { speed: 11 }).touched, { speed: true });
  assert.deepEqual(W.SW.markTouched({ id: 's', weight: 0, reps: 0, ghost: true }, { custom_RPE: 8 }).touched, { custom_RPE: true });
});

t('训练中关掉记录项（上架审查 gap-2#2）：目标动作指针以下、没改过的那一格清掉；做完的行、改过的格子、别的动作不动；没变化返回原数组', () => {
  const exs = [
    { id: 'A', name: '农夫行走', sets: [{ id: 'a0', weight: 40, reps: 20, distance: 30 }, { id: 'a1', weight: 40, reps: 20, distance: 30, ghost: true }, { id: 'a2', weight: 40, reps: 25, distance: 30, ghost: true, touched: { reps: true } }] },
    { id: 'B', name: '深蹲', sets: [{ id: 'b0', weight: 100, reps: 5, ghost: true }] },
  ];
  const out = W.V.pruneDraftToMetrics(exs, e => e.name === '农夫行走', ['weight', 'distance']);
  assert.deepEqual(out[0].sets.map(s => s.reps), [20, 0, 25], '做完的不动、没改过的清掉、改过的留着');
  assert.equal(out[1], exs[1], '别的动作原样');
  assert.equal(W.V.pruneDraftToMetrics(exs, e => e.name === '农夫行走', ['weight', 'reps', 'distance']), exs, '没变化不换对象');
});

// 防：关掉次数 / 重量只清母组，递减档里的旧数照样入册、下一场再抄出来
t('训练中关掉记录项：没改过的递减档一起清（重量连号和参考一起），手改过的那一格留着；两项都关时没改过的档整个去掉', () => {
  const sub = (id, extra = {}) => ({ id, weight: 30, reps: 8, bodyweightMode: 'assisted', prefillRef: { kg: -30, unit: 'kg' }, draftAuto: true, ...extra });
  const exs = [{ id: 'A', name: '引体', sets: [{ id: 'a1', weight: 0, reps: 0, duration: 30, ghost: true, subSets: [sub('d1'), sub('d2', { touched: { reps: true } })] }] }];
  const noReps = W.V.pruneDraftToMetrics(exs, () => true, ['weight', 'duration'])[0].sets[0].subSets;
  assert.deepEqual(noReps.map(x => [x.weight, x.reps]), [[30, 0], [30, 8]]);
  const noWeight = W.V.pruneDraftToMetrics(exs, () => true, ['reps', 'duration'])[0].sets[0].subSets;
  assert.deepEqual(noWeight[0], { id: 'd1', weight: 0, reps: 8 });
  const none = W.V.pruneDraftToMetrics(exs, () => true, ['duration'])[0].sets[0].subSets;
  assert.deepEqual(none.map(x => x.id), ['d2']);
  assert.equal(W.V.pruneDraftToMetrics(exs, () => true, ['weight', 'reps', 'duration']), exs, '没变化不换对象');
});

// 防：添加组把上一组递减档整个展开，关掉的次数、待做标记（want / signWas）跟着进新的一组
t('添加组：照上一组的值，递减档只抄开着的项、换新 id、不带工作台标记；没有上一组就是一行空的', () => {
  const last = {
    id: 'L', weight: 60, reps: 8, plateUnit: 'lbs', seq: 5, touched: { weight: true }, prefillRef: { kg: 60, unit: 'kg' },
    subSets: [{ id: 'Ld', weight: 50, reps: 6, plateUnit: 'lbs', want: 48, signWas: 'assisted', checkWeight: true, touched: { reps: true } }],
  };
  assert.deepEqual(W.V.nextSetFrom(last, 'n', ['weight'], 'kg', true), {
    id: 'n', weight: 60, reps: 0, plateUnit: 'kg', ghost: true, added: true, subSets: [{ id: 'n_sub0', weight: 50, reps: 0, plateUnit: 'kg' }],
  });
  assert.equal('subSets' in W.V.nextSetFrom(last, 'n', ['duration'], 'kg', true), false, '重量次数都关着：递减档不抄');
  assert.deepEqual(W.V.nextSetFrom(undefined, 'n', ['weight'], 'kg', false), { id: 'n', weight: 0, reps: 0, ghost: false, added: true });
});

// 防：大图自己写的认号规则把「卡上辅助、组上写着 normal」的旧组当成负重，一拖就改了号
t('认号只有一份：组上写了按组，normal 往卡上找；递减档跟母组；不带正负一律当正数', () => {
  const card = { ...ex('A', [[30, 8], [0, 8]]), instanceConfig: { bodyweightMode: 'assisted' } };
  card.sets[0].bodyweightMode = 'normal';
  assert.equal(W.SW.rowSign(card, card.sets[0]), -1);
  assert.equal(W.SW.rowSign(card, card.sets[1]), -1, '0 的组沿用上一组');
  assert.equal(W.SW.rowSign(card, { id: 'd', weight: 20, reps: 5 }, card.sets[0]), -1);
  assert.equal(W.SW.rowSign(card, { id: 'd', weight: 20, reps: 5, bodyweightMode: 'weighted' }, card.sets[0]), 1);
  assert.equal(W.SW.rowSign(null, { ...card.sets[0], bodyweightMode: 'assisted' }), 1);
});

// 防：次数关着时手动加的一档带着看不见的次数入册；两个入口（长按组号、操作条）各算各的
t('手动加一档：从上一行走一档，接着最后一档走；关着的重量 / 次数写 0', () => {
  const card = ex('A', [[20, 8]]);
  card.sets[0].bodyweightMode = 'assisted';
  const o = { unit: 'kg', rounder: null, dropStep: 5 };
  const bare = ({ id: _id, ...x }) => x;
  const row = card.sets[0];
  assert.deepEqual(bare(W.SW.nextSubSet(row, -1, { ...o, signedCard: card, metrics: ['weight', 'reps'] })), { weight: 25, plateUnit: 'kg', bodyweightMode: 'assisted', reps: 8 });
  assert.deepEqual(bare(W.SW.nextSubSet({ ...row, bodyweightMode: undefined }, -1, { ...o, signedCard: null, metrics: ['weight'] })), { weight: 15, plateUnit: 'kg', bodyweightMode: undefined, reps: 0 });
  assert.deepEqual(bare(W.SW.nextSubSet(row, -1, { ...o, signedCard: card, metrics: ['reps'] })), { weight: 0, reps: 8 });
  const two = { ...row, subSets: [{ id: 'd', weight: 25, reps: 5 }] };
  assert.equal(W.SW.nextSubSet(two, -1, { ...o, signedCard: card, metrics: ['weight', 'reps'] }).weight, 30);
});

// 防：「越小越好」的自建项清空存成 0，变成永远破不了的纪录
t('打字：自建项清空＝没记（undefined），打 0 就是 0；次数清空照旧是 0；打到一半的不写', () => {
  assert.equal(W.SW.typedValue('custom_用时', ''), undefined);
  assert.equal(W.SW.typedValue('custom_用时', '0'), 0);
  assert.equal(W.SW.typedValue('reps', ' '), 0);
  assert.equal(W.SW.typedValue('custom_用时', '-'), null);
});

// 防：0.25 的步长被收成一位小数，走成 0.5 → 0.8 → 1.1
t('横拖一档：步长 0.25 连走落在 0.25 的格子上；换算残留第一档先取整', () => {
  let v = 0.25;
  const seen = [];
  for (let i = 0; i < 6; i++) seen.push((v = W.S.nextScrubValue(v, 1, 0.25, true)));
  assert.deepEqual(seen, [0.5, 0.75, 1, 1.25, 1.5, 1.75]);
  assert.equal(W.S.nextScrubValue(132.28, 1, 1, false), 133);
  assert.equal(W.S.nextScrubValue(132.28, -1, 1, false), 132);
  assert.equal(W.S.nextScrubValue(1.23, 1, 0.1, false, 0.1), 1.3);
});

t('改值只改这一组（2026-11-23 用户定）：重量、次数、时长、正负号，别的组一律不变', () => {
  // 防的错：改第 1 组把后面没动过的组一起带着变（10-15 起的「保持差值」），真机上要逐组改回去
  const r = exs => W.flatRows(exs)[0];
  let exs = [ex('A', [[60, 8], [65, 6], [60, 8]])];
  exs = W.applySetUpdate(exs, r(exs), { weight: 70, touched: { weight: true } });
  exs = W.applySetUpdate(exs, r(exs), { reps: 10 });
  assert.deepEqual(exs[0].sets.map(s => s.weight), [70, 65, 60]);
  assert.deepEqual(exs[0].sets.map(s => s.reps), [10, 6, 8]);
  // 指针上面的组改值同样不带
  exs = [ex('A', [[60, 8], [60, 8]])];
  exs[0].sets[0].ghost = false;
  exs = W.applySetUpdate(exs, r(exs), { weight: 65 });
  assert.deepEqual(exs[0].sets.map(s => s.weight), [65, 60]);
  // 时长
  exs = [ex('A', [[0, 0], [0, 0]])];
  exs[0].sets.forEach(st => (st.duration = 30));
  exs = W.applySetUpdate(exs, r(exs), { duration: 45 });
  assert.deepEqual(exs[0].sets.map(s => s.duration), [45, 30]);
  // 正负号
  exs = [ex('A', [[20, 8], [20, 8]])];
  exs[0].sets.forEach(st => (st.bodyweightMode = 'assisted'));
  exs = W.applySetUpdate(exs, r(exs), { bodyweightMode: 'weighted' });
  assert.deepEqual(exs[0].sets.map(s => s.bodyweightMode), ['weighted', 'assisted']);
});

t('改值带 snapFor：被母组带着平移的递减档吸到能挂的，被改的那组照原样，别的组不动', () => {
  const r = exs => W.flatRows(exs)[0];
  const snap5 = () => kg => Math.round(kg / 5) * 5;
  let exs = [ex('A', [[60, 8], [62, 8]])];
  exs[0].sets[0].subSets = [{ id: 'a1s', weight: 50, reps: 6 }];
  exs[0].sets[1].subSets = [{ id: 'a2s', weight: 52, reps: 6 }];
  exs = W.applySetUpdate(exs, r(exs), { weight: 63 }, snap5);
  assert.deepEqual(exs[0].sets.map(s => s.weight), [63, 62], 'edited set keeps 63');
  assert.equal(exs[0].sets[0].subSets[0].weight, 55, 'own drop 53 → 55');
  assert.equal(exs[0].sets[1].subSets[0].weight, 52);
  // snapFor 返回 null（纯数字的动作）：纯平移
  let plain = [ex('A', [[60, 8]])];
  plain[0].sets[0].subSets = [{ id: 'p1', weight: 51, reps: 6 }];
  plain = W.applySetUpdate(plain, r(plain), { weight: 63 }, () => null);
  assert.equal(plain[0].sets[0].subSets[0].weight, 54);
});

t('改值清 draftAuto：被改的组；递减档按 id 比，删掉中间一档不误判后面的', () => {
  const r = exs => W.flatRows(exs)[0];
  let exs = [ex('A', [[60, 8]])];
  exs[0].sets[0] = { ...exs[0].sets[0], draftAuto: true, checkWeight: true };
  const w = W.applySetUpdate(exs, r(exs), { weight: 65 });
  assert.equal(w[0].sets[0].draftAuto, false);
  assert.equal(w[0].sets[0].checkWeight, false);
  assert.equal(W.applySetUpdate(exs, r(exs), { reps: 10 })[0].sets[0].draftAuto, true, 'reps edit keeps draftAuto');

  const subs = [
    { id: 's1', weight: 50, reps: 6, draftAuto: true },
    { id: 's2', weight: 40, reps: 6, draftAuto: true },
  ];
  exs = [ex('A', [[60, 8]])];
  exs[0].sets[0].subSets = subs;
  // 删掉第一档：s2 前移到下标 0，但没改过 → 还是 draftAuto
  const del = W.applySetUpdate(exs, r(exs), { subSets: [subs[1]] });
  assert.equal(del[0].sets[0].subSets[0].id, 's2');
  assert.equal(del[0].sets[0].subSets[0].draftAuto, true);
  // 改 s2（最后一档）的重量：只有 s2 清掉（改 s1 会带着 s2 平移，s2 也清）
  const ed = W.applySetUpdate(exs, r(exs), { subSets: [subs[0], { ...subs[1], weight: 35 }] });
  assert.deepEqual(ed[0].sets[0].subSets.map(s => s.draftAuto), [true, false]);
});

t('改某一档的重量：同一组里下面没改过的档保持差值一起挪，别的组不动；打字中途不带、打完结算', () => {
  const r = exs => W.flatRows(exs)[0];
  const mk = () => {
    const exs = [ex('A', [[60, 8], [60, 8]])];
    exs[0].sets.forEach((st, i) => (st.subSets = [{ id: `d${i}a`, weight: 50, reps: 8 }, { id: `d${i}b`, weight: 40, reps: 8 }]));
    return exs;
  };
  const w = exs => exs[0].sets.map(st => [st.weight, ...st.subSets.map(x => x.weight)].join('/')).join(' ');
  let exs = mk();
  const s0 = exs[0].sets[0];
  // ± / 横拖：一步到位
  assert.equal(w(W.applySetUpdate(exs, r(exs), { subSets: [{ ...s0.subSets[0], weight: 45 }, s0.subSets[1]] })), '60/45/35 60/50/40');
  // 下面那档改过（touched）：不动
  exs = mk();
  exs[0].sets[0].subSets[1].touched = { weight: true };
  const t0 = exs[0].sets[0];
  assert.equal(w(W.applySetUpdate(exs, r(exs), { subSets: [{ ...t0.subSets[0], weight: 45 }, t0.subSets[1]] })).split(' ')[0], '60/45/40');
  // 打字：中途只改这一格，打完按总差值结算
  exs = mk();
  exs = W.applySetUpdate(exs, r(exs), { subSets: [{ ...s0.subSets[0], weight: 45 }, s0.subSets[1]], holdFollow: true });
  assert.equal(w(exs), '60/45/40 60/50/40');
  exs = W.applySetUpdate(exs, r(exs), { followFrom: { kg: 50, sub: 0 } });
  assert.equal(w(exs), '60/45/35 60/50/40');
});

t('loadable：就近取整、等距取轻、不规则片、空杠下限、跨 0、哑铃下限', () => {
  const L = W.L;
  const kg = { unit: 'kg', plates: [25, 20, 15, 10, 5, 2.5, 1.25], bar: 20, inc: 5 };
  // 等距取轻
  assert.equal(L.nearest('plates', 21.25, kg), 20);
  assert.equal(L.nearest('plates', 21.3, kg), 22.5);
  assert.equal(L.nearest('pin', 12.5, kg), 10);
  assert.equal(L.snap('pin', 12.5, kg), 10);
  assert.equal(L.snap('plates', 22.5, kg), 22.5, 'loadable stays');
  assert.equal(L.snap('plain', 12.34, kg), 12.34);
  // 不规则片 [25, 20]：60 往上一下是 70（不是跳到 100）；65 等距取轻 60
  const odd = { ...kg, plates: [25, 20] };
  assert.equal(L.stepTo('plates', 60, 1, 1, odd), 70);
  assert.equal(L.stepTo('plates', 70, -1, 1, odd), 60);
  assert.equal(L.nearest('plates', 65, odd), 60);
  assert.equal(L.isLoadable('plates', 80, odd), false);
  // 杠铃到空杠为止
  assert.equal(L.nearest('plates', 10, kg), 20);
  assert.equal(L.stepTo('plates', 20, -1, 1, kg), 20);
  assert.equal(L.stepTo('plates', 20, 1, 1, kg), 22.5, 'one step = smallest pair');
  // 不在格子上：第一下先落到那个方向最近能挂的
  assert.equal(L.stepTo('plates', 61, 1, 1, kg), 62.5);
  assert.equal(L.stepTo('plates', 61, -1, 1, kg), 60);
  // 带正负：辅助按一档、负重按最小片；跨过 0 不出 -0
  assert.ok(Object.is(L.stepTo('signed', -5, 1, 1, kg), 0));
  assert.equal(L.stepTo('signed', 0, 1, 1, kg), 1.25);
  assert.equal(L.stepTo('signed', 0, -1, 1, kg), -5);
  assert.equal(L.nearest('signed', -7.4, kg), -5);
  // 哑铃：最轻那一对就是下限
  const db = { ...kg, inc: 2.5 };
  assert.equal(L.nearest('pair', 1, db), 2.5);
  assert.equal(L.stepTo('pair', 2.5, -1, 1, db), 2.5);
  assert.equal(L.stepTo('pair', 2.5, 1, 1, db), 5);
});

t('存的几台：选中的台 → 以前按动作单独设的 → 馆默认；选的台删了＝没选；只有自带器材的画法能存', () => {
  const L = W.L;
  const lb = { id: 'a', v: 5, u: 'lbs', s: 12.5 };
  const kg = { id: 'b', v: 2.5, u: 'kg', s: 5 };
  const own = { v: 10, u: 'lbs' };
  assert.equal(L.machineSpecOf([lb, kg], 'b', own), kg, 'picked rig beats the per-exercise override');
  assert.equal(L.machineSpecOf([lb, kg], '', own), own, 'no pick → the old per-exercise override');
  assert.equal(L.machineSpecOf([lb], 'b', own), own, 'picked rig was deleted → as if not picked');
  assert.equal(L.machineSpecOf([lb], 'b', undefined), undefined, 'nothing → gym default');
  assert.equal(L.machineSpecOf(undefined, 'b', undefined), undefined);
  assert.equal(L.rigListKey('A', { kind: 'pin', equipment: 'tagCable' }), 'A|~stack', 'stack formats are one list per gym');
  assert.equal(L.rigListKey('A', { kind: 'pair' }), 'A|~pair', 'no equipment → by kind');
  assert.equal(L.rigListKey('A', { kind: 'loaded', equipment: 'tagMachine' }), null, 'plate-loaded uses the gym plates');
  assert.equal(L.rigListKey('A', { kind: 'signed', equipment: 'x' }), null);
  assert.equal(L.rigListKey(undefined, { kind: 'pin', equipment: 'tagCable' }), null, 'no gym, nowhere to remember');
  assert.ok(L.sameSpec({ v: 5, u: 'kg' }, { v: 5, u: 'kg', s: 0 }));
  assert.ok(!L.sameSpec({ v: 5, u: 'kg', s: 5 }, { v: 5, u: 'kg' }));
  assert.ok(!L.sameSpec({ v: 5, u: 'kg' }, { v: 5, u: 'lbs' }));
  const prof = { plateUnit: 'lbs', plates: [45], cable: { v: 5, u: 'lbs', s: 12.5 }, machine: { v: 10, u: 'lbs' }, dumbbell: { v: 5, u: 'lbs' } };
  assert.deepEqual(L.gymSpecOf(prof, 'pin', 'cable'), { v: 5, u: 'lbs', s: 12.5 });
  assert.deepEqual(L.gymSpecOf(prof, 'pin', 'machine'), { v: 10, u: 'lbs' });
  // 每格不再限于档位表：15 kg 一格照样落在格子上
  assert.deepEqual(L.bracket('pin', 40, { unit: 'kg', plates: [], bar: 0, inc: 15, start: 5 }), { lo: 35, hi: 50 });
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

t('带正负的负荷：号按组、没写按动作实例；辅助不算容量', () => {
  const inst = { id: 'X', name: 'X', category: 'STRENGTH', sets: [], instanceConfig: { bodyweightMode: 'weighted' } };
  assert.equal(W.signedKg({ weight: 10, bodyweightMode: 'assisted' }, inst), -10);
  assert.equal(W.signedKg({ weight: 10 }, inst), 10); // 旧数据：组上没写，按实例的负重
  assert.deepEqual(W.fromSignedKg(-5), { weight: 5, bodyweightMode: 'assisted' });
  assert.deepEqual(W.fromSignedKg(0), { weight: 0, bodyweightMode: 'normal' });
  assert.equal(W.setVolumeKg({ weight: 20, reps: 10, bodyweightMode: 'assisted' }, null), 0);
  assert.equal(
    W.setVolumeKg({ weight: 10, reps: 5, bodyweightMode: 'weighted', subSets: [{ weight: 5, reps: 5, bodyweightMode: 'assisted' }] }, null),
    50,
  );
});

t('重量是 0 的组没有号：打正数沿用前面最近一组有重量的号，第 1 组按动作实例', () => {
  // 防的错：0 的组打 5 一律按卡片旧标记记（上一组是辅助 20，这一组打 5 却记成负重 5）
  const e = ex('P', [[20, 8], [0, 8], [0, 8]], { instanceConfig: { bodyweightMode: 'weighted' } });
  e.sets[0].bodyweightMode = 'assisted';
  e.sets[1].bodyweightMode = 'normal';
  assert.equal(W.carrySign(e, e.sets[1]), -1);
  assert.equal(W.carrySign(e, e.sets[2]), -1, '隔着一组 0 也往前找');
  const first = ex('Q', [[0, 8], [10, 8]], { instanceConfig: { bodyweightMode: 'assisted' } });
  assert.equal(W.carrySign(first, first.sets[0]), -1, '第 1 组回落到动作实例');
  // 有重量但没写号的旧数据：照旧按动作实例
  const old = ex('R', [[20, 8], [10, 8]], { instanceConfig: { bodyweightMode: 'weighted' } });
  old.sets[0].bodyweightMode = 'assisted';
  assert.equal(W.carrySign(old, old.sets[1]), 1);
});

t('动作组合 id：同一毫秒里连着建几千个也不撞（审查 gap-4#5）', () => {
  // 防的错：复制为今天 / 从计划开练在同一个同步循环里建几个组，只靠 3 位随机区分，撞了两组被并成一组
  const ids = Array.from({ length: 3000 }, () => W.newGroupId());
  assert.equal(new Set(ids).size, 3000);
});

t('自定义片（按馆的单位存）：20.4 kg 的 45 lb 片、0.5 kg 微调片都按原值参与取整和配片', () => {
  const L = W.L;
  // kg 馆里只有一对 45 lb 片（存 20.4）+ 标准小片：20 杠 + 2×20.4 = 60.8 能挂，不能被当成 20.5 算成 61
  const ctx = { unit: 'kg', plates: [20.4, 5, 2.5, 1.25], bar: 20, inc: 5 };
  assert.ok(L.isLoadable('plates', 60.8, ctx));
  assert.ok(!L.isLoadable('plates', 61, ctx));
  assert.deepEqual(L.sidePlates(20.4, ctx.plates, 'kg'), [20.4]);
  assert.equal(L.snap('plates', 61, ctx), 60.8);
  // 馆里没有 1.25、自带 0.5 kg 微调片：一次加 1 kg（每边 0.5），不是一对 2.5 的 5 kg
  const micro = { unit: 'kg', plates: [20, 10, 5, 2.5, 0.5], bar: 20, inc: 5 };
  assert.equal(L.stepTo('plates', 60, 1, 1, micro), 61);
  // lb 馆的 51 lb 八角片：挂片式器械只算片子，两片 = 102
  assert.ok(L.isLoadable('loaded', 102, { unit: 'lbs', plates: [51, 45, 25], bar: 45, inc: 10 }));
});

t('起拖：走够 20px 且顺着拖动方向的位移大于另一方向；斜着划也认，偏另一方向才放手', () => {
  const S = W.S;
  assert.equal(S.scrubEngage(12, 0), 'wait'); // 原来 12 就起拖，手滑一下就改了重量
  assert.equal(S.scrubEngage(19, 5), 'wait');
  assert.equal(S.scrubEngage(20, 0), 'engage');
  assert.equal(S.scrubEngage(-24, 10), 'engage');
  assert.equal(S.scrubEngage(24, 16), 'engage'); // 拇指斜着划（曾经按 1.5 倍判成放手，这一下什么都不发生）
  assert.equal(S.scrubEngage(22, 21), 'engage');
  assert.equal(S.scrubEngage(20, 20), 'release'); // 正 45° 不归这一格
  assert.equal(S.scrubEngage(4, 30), 'release'); // 翻页
  // 竖拖（配重片大图）：along＝竖向，同一条规则
  assert.equal(S.scrubEngage(30, 8), 'engage');
  assert.equal(S.scrubEngage(8, 30), 'release');
});

t('大图拖动方向：配重片竖拖，其余横拖（用户纠正：纵向排布就竖着滑）', () => {
  const S = W.S;
  assert.equal(S.heroScrubAxis('pin'), 'y');
  for (const k of ['plates', 'loaded', 'pair', 'bell', 'fixed', 'signed', undefined]) assert.equal(S.heroScrubAxis(k), 'x', String(k));
});

t('配重片：最轻一格钉住后改每格，起点不跟着变', () => {
  const L = W.L;
  // 没设最轻一格：下限就是一档（5 → 5、10、15…）
  assert.deepEqual(L.bracket('pin', 7, { unit: 'kg', plates: [], bar: 0, inc: 5 }), { lo: 5, hi: 10 });
  // 每格从 5 改成 2.5、最轻一格按显示的 5 存下（ExerciseCard.setStack 存 s=5）：5、7.5、10…
  assert.deepEqual(L.bracket('pin', 6, { unit: 'kg', plates: [], bar: 0, inc: 2.5, start: 5 }), { lo: 5, hi: 7.5 });
  assert.deepEqual(L.bracket('pin', 3, { unit: 'kg', plates: [], bar: 0, inc: 2.5, start: 5 }), { lo: 5, hi: 5 });
});

t('固定杠铃：杠铃上能选，一根一个总重、按馆的一档走，没有杆重和配片', () => {
  const { A, L } = W;
  assert.deepEqual(A.resistanceChoices('tagBarbell'), ['plates', 'fixedBar']);
  assert.equal(A.effectiveResistance('tagBarbell', undefined, []), 'plates');
  assert.equal(A.effectiveResistance('tagBarbell', 'fixedBar', []), 'fixedBar');
  assert.equal(A.effectiveResistance('tagBarbell', 'stack', []), 'plates'); // 杠铃选不了配重片
  assert.equal(A.effectiveResistance('tagDumbbell', 'fixedBar', []), 'dumbbell'); // 哑铃锁定
  assert.deepEqual(L.gymSpecOf(L.defaultProfile('kg'), 'fixed', 'machine'), { v: 2.5, u: 'kg' });
  assert.deepEqual(L.gymSpecOf(L.defaultProfile('lbs'), 'fixed', 'machine'), { v: 5, u: 'lbs' });
  const ctx = { unit: 'kg', plates: [20, 2.5], bar: 20, inc: 2.5 };
  assert.equal(L.snap('fixed', 31, ctx), 30); // 不算杆重、不按片子凑
  assert.equal(L.stepTo('fixed', 30, 1, 1, ctx), 32.5);
  assert.equal(L.stepTo('fixed', 2.5, -1, 1, ctx), 2.5); // 最轻一根就是一档
  assert.equal(L.stepOf('fixed', 30, ctx), 2.5);
});

t('默认片：kg 2.5–20、lb 2.5–45，kg 杠铃一下 5 kg', () => {
  const L = W.L;
  assert.deepEqual(L.defaultProfile('kg').plates, [20, 15, 10, 5, 2.5]);
  assert.deepEqual(L.defaultProfile('lbs').plates, [45, 35, 25, 10, 5, 2.5]);
  assert.equal(L.stepOf('plates', 60, { unit: 'kg', plates: L.platesIn(undefined, 'kg'), bar: 20, inc: 5 }), 5);
});

t('细分多选：region 是主细分，regions 补次要的；「主练」把选中的提到最前', () => {
  const A = W.A;
  assert.deepEqual(A.regionList({ region: 'legQuad', regions: ['legQuad', 'legGlute'] }), ['legQuad', 'legGlute']);
  assert.deepEqual(A.regionList({ region: 'legGlute', regions: ['legQuad', 'legGlute'] }), ['legGlute', 'legQuad']); // 旧版 APK 只改了 region
  assert.deepEqual(A.regionList({ region: '', regions: ['legQuad'] }), []); // 没有主细分＝未细分
  assert.deepEqual(A.regionList({ region: 'legHam' }), ['legHam']); // 旧数据
  assert.deepEqual(A.regionsPatch(['a', 'b', 'a', '']), { region: 'a', regions: ['a', 'b'] });
  assert.deepEqual(A.regionsPatch([]), { region: '', regions: [] });
  assert.deepEqual(A.movePrimary(['legQuad', 'legGlute'], 'legGlute'), ['legGlute', 'legQuad']);
  assert.deepEqual(A.toggleRegion(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(A.toggleRegion(['a', 'b'], 'a'), ['b']); // 去掉主细分，下一个顶上
  assert.deepEqual(A.toggleRegion(['a'], 'a'), ['a']); // 最后一个去不掉
});

t('内置复合动作：主细分是自己部位的，次要细分可以跨部位但都得是存在的细分', () => {
  const X = W.X;
  const all = new Set(Object.values(X.BODY_REGIONS).flat());
  let multi = 0;
  for (const d of X.DEFAULT_EXERCISES) {
    if (!d.regions) continue;
    multi++;
    assert.equal(d.regions[0], d.region, d.id);
    assert.ok(X.BODY_REGIONS[d.bodyPart].includes(d.region), `${d.id}: 主细分 ${d.region} 不在 ${d.bodyPart} 下`);
    for (const r of d.regions) assert.ok(all.has(r), `${d.id}: 没有 ${r} 这个细分`);
    assert.equal(new Set(d.regions).size, d.regions.length, d.id);
  }
  for (const id of Object.keys(X.REGIONS_ALSO)) assert.ok(X.REGION_OF[id], `${id} 没有主细分`);
  assert.ok(multi >= 40, `只有 ${multi} 个动作带次要细分`);
  const dl = X.DEFAULT_EXERCISES.find(d => d.id === 'dl_barbell');
  assert.deepEqual(dl.regions.slice(0, 3), ['backLower', 'legGlute', 'legHam']); // 用户点名：下背 + 臀 + 腿后侧
});

t('跨部位多选：自己部位的排前面，主细分永远是自己部位的', () => {
  const A = W.A;
  const own = ['backLats', 'backLower'];
  assert.deepEqual(A.toggleRegion([], 'legGlute', own), []); // 还没主细分，别的部位的挂不上
  assert.deepEqual(A.toggleRegion(['backLower'], 'legGlute', own), ['backLower', 'legGlute']);
  assert.deepEqual(A.toggleRegion(['backLower', 'legGlute'], 'backLats', own), ['backLower', 'backLats', 'legGlute']);
  assert.deepEqual(A.toggleRegion(['backLower', 'legGlute'], 'backLower', own), ['backLower', 'legGlute']); // 自己部位的最后一个去不掉
  assert.deepEqual(A.toggleRegion(['backLower', 'backLats', 'legGlute'], 'backLower', own), ['backLats', 'legGlute']);
  assert.deepEqual(A.toggleRegion(['backLower', 'legGlute'], 'legGlute', own), ['backLower']);
});

/** 去掉换单位前那份（IncSpec.was）和显式的 undefined：换算出来的值照旧比，记没记 was 由专门的用例管 */
const noWas = x => Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== 'was' && v !== undefined));

t('loadable.withPlateUnit：切馆的片子单位，跟着旧片子单位走的各档一起换，单独设成别的单位的保留', () => {
  const L = W.L;
  // 新馆按显示单位 kg 起的档案，切成磅片：五档都没动过 → 就是一份 lb 的默认档案（壶铃 4 kg → 5 lb，不是表里最近的 10 lb）
  const lb = L.withPlateUnit(L.defaultProfile('kg'), 'lbs');
  assert.deepEqual(lb, L.defaultProfile('lbs'));
  // 改过的档按实重取档位表里最近的：哑铃 2 kg ≈ 4.4 lb → 5；已经单独设成 lb 的龙门架原样保留；
  // kg 的机器一档带起始点 → 单位、一档和起始一起换
  const mixed = { ...L.defaultProfile('kg'), dumbbell: { v: 2, u: 'kg' }, cable: { v: 10, u: 'lbs', s: 12.5 }, machine: { v: 5, u: 'kg', s: 10 } };
  const m = L.withPlateUnit(mixed, 'lbs');
  assert.deepEqual(noWas(m.dumbbell), { v: 5, u: 'lbs' });
  assert.deepEqual(m.cable, { v: 10, u: 'lbs', s: 12.5 }, '单独设过的保留');
  assert.equal(m.machine.u, 'lbs');
  assert.equal(m.machine.v, 10);
  assert.equal(m.machine.s, Math.round(10 * 2.20462 * 20) / 20, '起始按实重换算');
  // 换回 kg：刚才跟着换成 lb 的又跟着回来，原本就是 lb 的龙门架照旧不动（它在 lb 馆里是「跟着走」的，所以也换）
  const back = L.withPlateUnit(m, 'kg');
  assert.equal(back.cable.u, 'kg');
  assert.equal(back.machine.u, 'kg');
  // 同单位切同单位：原样
  assert.deepEqual(L.withPlateUnit(mixed, 'kg'), mixed);
});

// 防 C48：切片子单位只做单向换算（吸到最近的档位），来回切一次各档就回不到原值
t('loadable.withPlateUnit：磅片馆切成公斤片再切回来，改过的各档原样还原，片子表照旧重置成标准片（上架审查 C48）', () => {
  const L = W.L;
  const p = { ...L.defaultProfile('lbs'), plates: [45, 25, 10, 5, 2.5, 1.25], cable: { v: 5, u: 'lbs', s: 12.5 }, machine: { v: 15, u: 'lbs' }, dumbbell: { v: 2.5, u: 'lbs' } };
  const back = L.withPlateUnit(L.withPlateUnit(p, 'kg'), 'lbs');
  for (const k of ['cable', 'machine', 'dumbbell', 'kettlebell', 'fixedBar']) assert.deepEqual(noWas(back[k]), p[k], k);
  // 还原出来的不再挂着 was；片子表按「换馆重量」D 重置，自定义的 1.25 不回来
  assert.equal(back.cable.was, undefined);
  assert.deepEqual(back.plates, W.P.DEFAULT_PLATES.lbs);
});

// 防 C47：stepTo 探 0.001，比格子经 r2 带来的偏差（≤ 0.005）还小，下一格被认回同一格、± 卡住不动
t('loadable.stepTo：换算过来的短杠、手打三位小数的每格，± 一格一格走，不卡住（上架审查 C47）', () => {
  const L = W.L;
  const kgPlates = L.platesIn(L.defaultProfile('kg'), 'kg');
  const lbPlates = L.platesIn(L.defaultProfile('lbs'), 'lbs');
  const stuckAt = (bars, c0) => {
    const stuck = [];
    for (const [w, bar] of bars) {
      const c = { ...c0, bar };
      const g = L.stepTo('plates', L.stepTo('plates', bar, 1, 1, c), 1, 1, c);
      if (L.stepTo('plates', g, -1, 1, c) >= g) stuck.push(`${w}−`);
      if (L.stepTo('plates', g, 1, 1, c) <= g) stuck.push(`${w}+`);
    }
    return stuck;
  };
  // 公斤短杠在磅片馆：1–30 kg 每 0.5 一根（原来 23 根卡「−」、23 根卡「＋」）；ctx.bar 就是 barWeight 换算出来的值
  const kgBars = Array.from({ length: 59 }, (_, i) => 1 + i * 0.5).map(w => [w, W.P.barWeight({ kind: 'short', weight: w, unit: 'kg' }, 'lbs')]);
  assert.equal(kgBars[18][1], 10 / 0.45359237, '短杠按实重换算、不取整（这正是偏差的来源）');
  assert.deepEqual(stuckAt(kgBars, { unit: 'lbs', plates: lbPlates, inc: 10 }), []);
  // 反方向：10–60 lb 的磅短杠在公斤片馆
  const lbBars = Array.from({ length: 51 }, (_, i) => 10 + i).map(w => [w, W.P.barWeight({ kind: 'short', weight: w, unit: 'lbs' }, 'kg')]);
  assert.deepEqual(stuckAt(lbBars, { unit: 'kg', plates: kgPlates, inc: 5 }), []);
  // 插销手打每格 2.333：往上一格一格走，再原路走回来（原来卡在 7）
  const c = { unit: 'kg', plates: kgPlates, bar: 20, inc: 2.333, start: 0 };
  let x = L.stepTo('pin', 2.333, 1, 1, c);
  const seen = [x];
  for (let i = 0; i < 4; i++) seen.push((x = L.stepTo('pin', x, 1, 1, c)));
  for (let i = 0; i < 4; i++) seen.push((x = L.stepTo('pin', x, -1, 1, c)));
  assert.deepEqual(seen, [4.67, 7, 9.33, 11.67, 14, 11.67, 9.33, 7, 4.67]);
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

// 防：没打开的记录项也被带着变；重量被压平成同一个数；空着的组被带出一个重量；次数把原值不同的组吸进来；手改过的格子被盖掉
t('带动后面的组（首选项按记录项打开）：重量保持差值、空着的组不跟；次数原值相同才跟；手改过的格子不跟；没打开的不跟', () => {
  const r = id => ({ exId: 'A', setId: id });
  const w = exs => exs[0].sets.map(s => s.weight).join(' ');
  const reps = exs => exs[0].sets.map(s => s.reps).join(' ');
  const F = new Set(['weight', 'reps']);
  let exs = [ex('A', [[20, 10], [25, 10], [0, 8], [30, 10]])];
  exs = tap(exs, 'A1').exs;
  exs = W.applySetUpdate(exs, r('A1'), { weight: 25 }, undefined, F);
  assert.equal(w(exs), '25 30 0 35');
  exs = W.applySetUpdate(exs, r('A1'), { reps: 12 }, undefined, F);
  assert.equal(reps(exs), '12 12 8 12');
  // 被带着变的仍算没改过，之后还跟
  assert.ok(!exs[0].sets[1].touched);
  // 只开了重量：次数不跟
  exs = W.applySetUpdate(exs, r('A1'), { reps: 9 }, undefined, new Set(['weight']));
  assert.equal(reps(exs), '9 12 8 12');
  // 手改过重量的组 2 不跟，组 4 照跟
  exs = fill(exs, 'A2', { touched: { weight: true } });
  exs = W.applySetUpdate(exs, r('A1'), { weight: 20 }, undefined, F);
  assert.equal(w(exs), '20 30 0 30');
  // 打字：中途不带，打完按总差值带一次（先经过 2、27 不能逐键带）
  exs = W.applySetUpdate(exs, r('A1'), { weight: 2, holdFollow: true }, undefined, F);
  exs = W.applySetUpdate(exs, r('A1'), { weight: 27, holdFollow: true }, undefined, F);
  assert.equal(w(exs), '27 30 0 30');
  exs = W.applySetUpdate(exs, r('A1'), { followFrom: { kg: 20 } }, undefined, F);
  assert.equal(w(exs), '27 30 0 37');
  // 次数打字同理：9 → 1 → 12，打完才带，带的是原来等于 9 的；原来就是 12 的组 2 不算被带
  exs = fill(exs, 'A4', { reps: 9 });
  exs = W.applySetUpdate(exs, r('A1'), { reps: 1, holdFollow: true }, undefined, F);
  exs = W.applySetUpdate(exs, r('A1'), { reps: 15, holdFollow: true }, undefined, F);
  assert.equal(reps(exs), '15 12 8 9');
  exs = W.applySetUpdate(exs, r('A1'), { followVal: { key: 'reps', from: 9 } }, undefined, F);
  assert.equal(reps(exs), '15 12 8 15');
  // 自建记录项和别的一样：原值相同才跟
  exs = exs.map(e => ({ ...e, sets: e.sets.map((s, i) => ({ ...s, custom_坡度: i === 2 ? 3 : 5 })) }));
  exs = W.applySetUpdate(exs, r('A1'), { custom_坡度: 6 }, undefined, new Set(['custom_坡度']));
  assert.equal(exs[0].sets.map(s => s.custom_坡度).join(' '), '6 6 3 6');
  // 别的动作不受影响；指针上面的组不跟
  exs = [ex('A', [[20, 10], [20, 10], [20, 10]]), ex('B', [[20, 10]])];
  exs = tap(exs, 'A2').exs;
  exs = W.applySetUpdate(exs, r('A2'), { weight: 30 }, undefined, F);
  assert.equal(w(exs), '20 30 30');
  assert.equal(exs[1].sets[0].weight, 20);
});

t('位置条的原位线：缝在原来上下家之间，另一头在被拖行的中心', () => {
  // 5 行 0…4，拖第 2 行。落定后的顺序里原来的上家是第 1 行、下家是第 3 行
  const shown = (from, to) => {
    const o = [0, 1, 2, 3, 4].filter(i => i !== from);
    o.splice(to, 0, from);
    return o;
  };
  for (const [from, to] of [[2, 4], [2, 3], [2, 0], [2, 1], [4, 0], [0, 4], [4, 3], [0, 1]]) {
    const { seam, end } = W.RT.originTrail(from, to);
    const o = shown(from, to);
    // 缝的上一行是原来的上家、下一行是原来的下家（被拖的行自己夹在中间时跳过它）
    const above = o.slice(0, seam).filter(i => i !== from).at(-1);
    const below = o.slice(seam).filter(i => i !== from)[0];
    assert.equal(above, from > 0 ? from - 1 : undefined, `${from}→${to} 缝上面`);
    assert.equal(below, from < 4 ? from + 1 : undefined, `${from}→${to} 缝下面`);
    // 被拖的行不夹在缝和上下家之间：缝紧贴着上下家
    assert.ok(o[seam - 1] !== from && o[seam] !== from, `${from}→${to} 缝不贴着被拖的行`);
    assert.equal(end, to + 0.5);
  }
  assert.equal(W.RT.originTrail(2, 2), null, '回到原位不画');
});

t('位置条放不下（45 行、屏高 844）：手指停在下缘几帧后落得到最后一格；没挪过 10px 落点不变（B39 A-01）', () => {
  // 防的错：位置条溢出时钉在顶端不滚，行距压到 26px 也只够得着前 32 格；手指抖 3px 就换了位置
  const n = 45;
  const vh = 844;
  const pitch = W.RT.stripPitch(n, vh);
  assert.equal(pitch, 26);
  const y0 = 300;
  let top = W.RT.stripTopFor(y0, 20, n, vh, pitch);
  assert.equal(W.RT.slotAt(vh - 5, top, n, pitch) < n - 1, true, '不滚的话下缘够不着最后一格');
  for (let f = 0; f < 200; f++) top = W.RT.scrollStripTop(top, vh - 5, n, vh, pitch);
  assert.equal(W.RT.slotAt(vh - 5, top, n, pitch), n - 1);
  for (let f = 0; f < 400; f++) top = W.RT.scrollStripTop(top, 5, n, vh, pitch);
  assert.equal(W.RT.slotAt(5, top, n, pitch), 0, '回到上缘够得着第一格');
  assert.equal(W.RT.scrollStripTop(100, vh - 5, 10, vh, 40), 100, '放得下的不滚');
  assert.equal(W.RT.dragEngaged(300, 303), false);
  assert.equal(W.RT.dragEngaged(300, 311), true);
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

// 防（F-07）：训练中把阻力改成配重片，底稿还记着辅助 50，不改数描实后按 0 入册；改回自重时辅助又变成加重
t('带号口径变了：没动过的底稿和递减档清号按看到的数记，改回来号还在；描实过的、手改过的不动', () => {
  const sets = [
    { id: 'a', weight: 50, reps: 8, bodyweightMode: 'assisted' },
    { id: 'b', weight: 50, reps: 8, bodyweightMode: 'assisted', ghost: true, draftAuto: true, prefillRef: { kg: -50, unit: 'kg' }, subSets: [{ id: 'b1', weight: 40, reps: 6, bodyweightMode: 'assisted' }] },
    { id: 'c', weight: 45, reps: 8, bodyweightMode: 'assisted', ghost: true, touched: { weight: true } },
  ];
  const plain = W.reghostForSign(sets, false);
  assert.deepEqual(plain.map(s => [s.weight, s.bodyweightMode]), [[50, 'assisted'], [50, undefined], [45, 'assisted']]);
  assert.deepEqual([plain[1].subSets[0].weight, plain[1].subSets[0].bodyweightMode, plain[1].prefillRef.kg], [40, undefined, 50]);
  assert.equal(plain[0], sets[0]);
  assert.equal(W.reghostForSign(plain, false), plain, '没有可清的：原样返回，不产生写入');
  const back = W.reghostForSign(plain, true);
  assert.deepEqual([back[1].bodyweightMode, back[1].subSets[0].bodyweightMode, back[1].prefillRef.kg], ['assisted', 'assisted', -50]);
  assert.equal('signWas' in back[1], false);
  assert.equal(W.reghostForSign(sets, true), sets);
  assert.equal('signWas' in W.stripWorkbenchSet(plain[1]), false, '不入册');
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

t('换做法重铺底稿：有保留行时 fill 比卡短也不删行；加过组、来自计划的行不当没动过的底稿（B38 B-02）', () => {
  // 防的错：4 行里有 1 行做完、fill 只有 2 行，剩下的待做行被删到只剩 2 行；加过的组 / 计划目标被整套换掉
  const f = n => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, weight: 50, reps: 5, ghost: true }));
  const d = id => ({ id, weight: 60, reps: 8, ghost: true });
  const done = { id: 'a', weight: 60, reps: 8 };
  assert.deepEqual(W.refillDraft([done, d('b'), d('c'), d('d')], f(2)).map(x => x.id), ['a', 'f1', 'c', 'd']);
  assert.deepEqual(W.refillDraft([d('a'), { ...d('b'), added: true }], f(1)).map(x => x.id), ['f0', 'b'], '手加的组是保留行，其余位置照换');
  assert.deepEqual(W.refillDraft([{ ...d('a'), fromPlan: true }, d('b')], f(2)).map(x => x.id), ['a', 'f1'], '计划目标是保留行');
  assert.deepEqual(W.refillDraft([{ ...d('a'), prefillRef: { kg: 60, unit: 'kg', plan: true } }, d('b')], f(2)).map(x => x.id), ['a', 'f1'], '开练铺的计划目标也是');
  assert.equal(W.V.setIsDraft(d('x')), true);
  for (const s of [done, { ...d('x'), added: true }, { ...d('x'), fromPlan: true }, { ...d('x'), touched: { reps: true } }]) assert.equal(W.V.setIsDraft(s), false);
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

console.log(`== ${n} passed ==`);
