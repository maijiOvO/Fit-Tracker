/** 改值：递减档跟随、入册口径、记录项开关、带动后面的组、换做法、负荷的号 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { W } from './_env.mjs';
import { ex, fill, tap } from './_fixtures.mjs';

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

// ── 改值只改这一组、入册口径、记录项开关 ──────────────────────────────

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
  // 递减档的次数、重量：别的组的同一档不变
  exs = [ex('A', [[60, 8], [60, 8]])];
  exs[0].sets.forEach((st, i) => (st.subSets = [{ id: `d${i}`, weight: 50, reps: 8 }]));
  const s0 = exs[0].sets[0];
  exs = W.applySetUpdate(exs, r(exs), { subSets: [{ ...s0.subSets[0], reps: 6 }] });
  assert.deepEqual(exs[0].sets.map(s => s.subSets[0].reps), [6, 8]);
  exs = W.applySetUpdate(exs, r(exs), { subSets: [{ ...exs[0].sets[0].subSets[0], weight: 45 }] });
  assert.deepEqual(exs[0].sets.map(s => s.subSets[0].weight), [45, 50]);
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

// ── 负荷的号 ──────────────────────────────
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

// ── 带动后面的组 ──────────────────────────────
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

// ── 换做法 ──────────────────────────────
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

t('删一组：剩下没练的组记成动过的（换馆 / 换做法重铺不把删掉的铺回来），练过的和别的动作不碰；删一档只删那一档', () => {
  let exs = [ex('A', [[60, 8], [60, 8], [60, 8]]), ex('B', [[40, 8]])];
  exs[0].sets[0].ghost = false;
  exs[0].sets[1].subSets = [{ id: 'd1', weight: 50, reps: 8 }, { id: 'd2', weight: 40, reps: 8 }];
  const cut = W.removeSet(exs, rA('A3'));
  assert.deepEqual(cut[0].sets.map(s => [s.id, !!s.added]), [['A1', false], ['A2', true]]);
  assert.equal(cut[1], exs[1]);
  exs = W.removeSubSet(exs, rA('A2'), 'd1');
  assert.deepEqual(exs[0].sets.map(s => s.subSets?.map(x => x.id)), [undefined, ['d2'], undefined]);
});
