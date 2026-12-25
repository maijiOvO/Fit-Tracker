#!/usr/bin/env node
/**
 * 散在各处的纯逻辑自检：体重 30 天基线 / 变化、PR 判定（刊末页 / 训练中 / 历史同一份口径）与印章换单位、
 * 底稿抄哪一场、龙门架标签迁移、递减档取整保持方向、按馆的片子单位取整、单边挂片、动作属性的器材 ⇄ 阻力联动、
 * 覆盖层合并、动作组合改记到别的动作、搜索归一化、热力图按本地日期归日、撞名动作的解析、配重片拖动的下限、文案表的英文不缺不漏。
 *
 * 这些规则原先只有 e2e 里一个数据点在守（一条用例造一次夹具、看一个数），边界情况（都在 30 天内、
 * 本馆没练过、带器材标签的 tagGym、有氧……）一条都没测。这里照 workbench-check / prefs-check 的写法：
 * esbuild 打成临时 ESM、node:assert 直接跑，不起浏览器，一秒内跑完。e2e 留着那个数据点当「接线接上了」的证明。
 *
 * 用法：node scripts/logic-check.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { mock } from 'node:test';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'logic-check-'));
const out = join(dir, 'logic.mjs');

// useLoadRounder / useLoadKind 顶上引了 React context：这里只用它们导出的纯函数，context 换成空壳
const stubContexts = {
  name: 'stub-contexts',
  setup(b) {
    b.onResolve({ filter: /\/contexts\// }, a => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'const no = () => { throw new Error("context used in logic-check"); }; export const useExercisePrefs = no; export const useUserSettingsContext = no; export const useWorkoutContext = no;',
      loader: 'js',
    }));
  },
};

globalThis.__logicEnv = {};
await build({
  stdin: {
    contents: [
      "export * from './src/utils/weightSummary.ts';",
      "export { stampsInUnit } from './src/utils/prDetect.ts';",
      "export { isPristineDraftCard, findLastIn, findLastAltGroup, planRowPicks, vsLastSession, sourceCards, prefillSourceLookup, bestSetIn } from './src/utils/prefillSource.ts';",
      "export { migrateCableTags } from './src/utils/cableTagMigration.ts';",
      "export { migrateWarmRegions } from './src/utils/warmRegionMigration.ts';",
      "export { partGroupOf, liftGroupOf, LIFT_GROUP_ORDER } from './src/utils/partGroup.ts';",
      "export { makeRounder, ownUnitOf, cardUnitOf, roundPrefill, reRoundPending, snapUntouched, snapForNewVariant } from './src/hooks/useLoadRounder.ts';",
      "export * as A from './src/utils/exerciseAttrs.ts';",
      "export * as EQ from './src/utils/equipmentLib.ts';",
      "export { mergeOverride, mergedName } from './src/utils/exerciseOverride.ts';",
      "export { detectPRs } from './src/utils/prDetect.ts';",
      "export * as R from './src/utils/prRecords.ts';",
      "export * as LDS from './src/utils/liftDisplay.ts';",
      "export { buildLiftSummaries, trendPoints, gymChoices, inGym, latestGymView, chartMetricsFor, featuredStats, featuredIds, hasBest, sessionMetric, metricBest } from './src/utils/liftHistory.ts';",
      "export { doneWorkoutsOf, liftSummariesFor } from './src/hooks/useLiftSummaries.ts';",
      "export * as G from './src/utils/goalProgress.ts';",
      "export * as TR from './src/utils/tagRename.ts';",
      "export * as PL from './src/utils/plates.ts';",
      "export { stripWorkbenchSet, toRecorded, settledSession, editKey, userTitle } from './src/utils/workbench.ts';",
      "export * as S from './src/utils/exerciseSearch.ts';",
      "export { trackScrub, scrubGate, ENGAGE_PX } from './src/utils/scrubFeel.ts';",
      "export * as CF from './src/utils/pinchTrack.ts';",
      "export { buildHeatmapDays, heatmapCells, heatmapWeekRows, heatmapMonthRows, heatScaleStep, weekStreak } from './src/utils/heatmapDays.ts';",
      "export { timelineLimitFor } from './src/utils/timelineFocus.ts';",
      "export { buildNameIndex, byDisplayName, findNameClash, ownValue, rawKeysIn, warmPartsFor } from './src/utils/nameIndex.ts';",
      "export * as LI from './src/utils/liftIdentity.ts';",
      "export * as EM from './src/utils/exerciseMerge.ts';",
      "export { DEFAULT_EXERCISES } from './src/constants/exercises.ts';",
      "export * as GY from './src/utils/gyms.ts';",
      "export { rowLastSession, browseRank, liveEquips } from './src/hooks/useExercisePickerData.ts';",
      "export { translations } from './translations.ts';",
      "export { sessionDurationMin } from './src/utils/sessionDuration.ts';",
      "export { benchModeOf } from './src/utils/benchMode.ts'; export { historyCutoff, sessionsBefore, redateLiveSession, redateEdited, isBackdated, undoLogExpired, canResumeFinished, resumeSource, restampStaleStart, settleStart, STALE_START_MS } from './src/utils/sessionDate.ts';",
      "export { resolvePickedDate, stepMinute, msToNextLocalMidnight, monthDay, clockText, dateTimeText, shortDate } from './src/utils/dateUtils.ts';",
      "export { nextKeyboardGuess } from './src/utils/keyboardGuess.ts';",
      "export { isDefaultTitle, retitleForDate, recordedTitle } from './src/utils/workbench.ts';",
      "export { handleHardwareBack } from './src/hooks/useBackClose.ts';",
      "export { planMergeIntoPrevious, mergeableIds, absorbIntoResumed } from './src/utils/sessionMerge.ts';",
      "export * as SS from './src/utils/setStep.ts';",
      "export * as SW from './src/utils/setWrite.ts';",
      "export { metricUnitLabel } from './src/utils/exerciseConfig.ts';",
      "export { formatVolume } from './src/utils/format.ts';",
      "export { applySetUpdate, timelineHeadNames } from './src/utils/workbench.ts';",
      "export { distFromDisplay, roundShown } from './src/utils/exerciseConfig.ts';",
      "export * as MD from './src/utils/metricDefaults.ts';",
      "export { parseTypedNum } from './src/utils/format.ts';",
      "export * as LD from './src/utils/load.ts';",
      "export * as LB from './src/utils/loadable.ts';",
      "export { boundDetent, heroFocus, scrubTier, ACCEL_VELOCITY, SCRUB_FEEL_PX } from './src/utils/scrubFeel.ts';",
      "export * as TAP from './src/utils/tap.ts';",
      "export { FitLogDB, dbReadFailing, dbWriteFailing } from './services/db.ts';",
      "export * as LC from './services/localCensus.ts';",
      "export * as WP from './services/workbenchPersist.ts';",
      "export * as PD from './src/utils/planDrafts.ts';",
      "export * as PB from './src/utils/planBench.ts';",
      "export { plateWords } from './src/utils/plates.ts';",
      "export * as AC from './src/utils/altCombos.ts';",
      "export { placeCardMenu, MENU_INSET } from './src/utils/cardMenu.ts';",
      "export * as FR from './services/fitlogRemote.ts';",
      "export * as FB from './services/fitlogBackup.ts';",
      "export * as FS from './services/fitlogSyncScheduler.ts';",
      "export * as ML from './src/utils/measurementLog.ts';",
      "export * as BS from './src/utils/bodySeries.ts';",
      "export * as CW from './src/utils/chartWindow.ts';",
      "export * as AP from './services/appPrefs.ts';",
      "export { storage } from './services/appStorage.ts';",
      "export { undoJournal } from './services/undoJournal.ts';",
      "export { PREFS_SENTINEL } from './scripts/prefsSentinel.ts';",
      "export { resetWordOk } from './src/utils/resetWord.ts';",
      "export { Language } from './types.ts';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'silent',
  plugins: [stubContexts],
  // 构建开关做成运行时可改的对象：要测单机发行版分支的用例临时往里塞
  define: { 'import.meta.env': 'globalThis.__logicEnv' },
});

/** 内存版 localStorage（appPrefs 顶层会读） */
const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
  key: i => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
};

const L = await import(pathToFileURL(out).href);
rmSync(dir, { recursive: true, force: true });

let n = 0;
const t = (name, fn) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const DAY = 86400000;
const NOW = Date.UTC(2026, 9, 21, 12);
const ago = d => new Date(NOW - d * DAY).toISOString();
const K = 2.20462;
const LB = 0.45359237;

// ── 体重 30 天基线（Dashboard 的「-4.4 lbs · 30天」）────────────────────
t('体重基线：取截止点之前最近的一次，不是最早那条；顺序打乱也一样', () => {
  const w = (d, kg) => ({ date: ago(d), weight: kg });
  const s = L.weightBaseline([w(90, 90), w(1, 80), w(35, 82), w(20, 81)], NOW);
  assert.equal(s.latest.weight, 80);
  assert.equal(s.baseline.weight, 82, '35 天前那次（82）才是 30 天前那一刻最近的一次，不是 90 天前的 90');
});
t('体重基线：都在 30 天内退到最早一条；正好 30 天算在截止点之前；只有一条时基线就是它自己', () => {
  const w = (d, kg) => ({ date: ago(d), weight: kg });
  assert.equal(L.weightBaseline([w(3, 79), w(10, 81), w(29, 83)], NOW).baseline.weight, 83);
  assert.equal(L.weightBaseline([w(1, 79), w(30, 84), w(31, 85)], NOW).baseline.weight, 84);
  const one = L.weightBaseline([w(5, 70)], NOW);
  assert.equal(one.baseline, one.latest);
  assert.equal(L.weightBaseline([], NOW), null);
});

// ── PR 印章换单位（pr-stamp-kg-labeled-lbs）──────────────────────────
t('印章换单位：lbs 下重量 / 容量换算，次数、距离、速度、时长不换；kg 下原样返回', () => {
  // 防的错（后三种）：C85 有氧的牌按重量乘 2.2，5 km 写成 11
  const stamps = [
    { kind: 'weight', exercise: '卧推', prev: 185 / K, next: 200 / K, delta: 15 / K, unitLabel: '' },
    { kind: 'volume', exercise: '卧推', prev: 1000, next: 1200, delta: 200, unitLabel: '' },
    { kind: 'reps', exercise: '引体', prev: 8, next: 10, delta: 2, unitLabel: '' },
    { kind: 'distance', exercise: '跑步机', prev: 5, next: 5.5, delta: 0.5, unitLabel: '' },
    { kind: 'speed', exercise: '跑步机', prev: 10, next: 11, delta: 1, unitLabel: '' },
    { kind: 'duration', exercise: '平板支撑', prev: 60, next: 90, delta: 30, unitLabel: '' },
  ];
  assert.equal(L.stampsInUnit(stamps, 'kg'), stamps);
  const lb = L.stampsInUnit(stamps, 'lbs');
  assert.deepEqual([lb[0].prev, lb[0].next, lb[0].delta].map(v => Math.round(v * 10) / 10), [185, 200, 15]);
  assert.equal(Math.round(lb[1].next), Math.round(1200 * K));
  assert.deepEqual(lb[2], stamps[2], 'reps are not a weight');
  assert.deepEqual(lb.slice(3), stamps.slice(3), 'cardio stays in km / km/h / s');
});

// ── 底稿抄哪一场（换馆重量 A）────────────────────────────────────────
t('底稿来源：本馆优先，本馆没练过退回最近一次；没标馆取最近；跳过只有底稿的、跳过指定那场', () => {
  const ex = (name, sets, variantId) => ({ id: `${name}${variantId ?? ''}`, name, category: 'STRENGTH', variantId, sets });
  const done = w => ({ id: 's', weight: w, reps: 10 });
  const ghost = w => ({ id: 'g', weight: w, reps: 10, ghost: true });
  const W = (id, gym, exs) => ({ id, gym, date: '', exercises: exs });
  // 新的在前
  const ws = [
    W('w_ghost', 'A', [ex('推肩', [ghost(99)])]),
    W('w_b', 'B', [ex('推肩', [done(23)])]),
    W('w_a', 'A', [ex('推肩', [done(40)])]),
    W('w_a_old', 'A', [ex('推肩', [done(35)])]),
  ];
  const id = s => s;
  // 交替成员的标签：不同名的只按名字（这几条防不同名搭配的口径被同名组的修法带偏）
  const nm = e => e.name;
  const vOf = e => e.variantId;
  assert.equal(L.findLastIn(ws, id, vOf, '推肩', null, undefined, 'A').workout.id, 'w_a', 'same gym first');
  assert.equal(L.findLastIn(ws, id, vOf, '推肩', null, undefined, 'B').workout.id, 'w_b');
  assert.equal(L.findLastIn(ws, id, vOf, '推肩', null, undefined, 'C').workout.id, 'w_b', 'never trained at C → latest anywhere');
  assert.equal(L.findLastIn(ws, id, vOf, '推肩').workout.id, 'w_b', 'no gym → latest');
  assert.equal(L.findLastIn(ws, id, vOf, '推肩', null, 'w_a', 'A').workout.id, 'w_a_old', 'skipWorkoutId');
  assert.equal(L.findLastIn(ws, id, vOf, '深蹲'), null);
  // 连带交替搭档：上一次单练了，也要找到更早那次交替做的那场（2026-11-02 用户指出）；只在组里但没搭档的、只有底稿的不算
  const alt = (name, g, sets) => ({ ...ex(name, sets), altGroup: g });
  const wa = [
    W('solo_last', 'A', [ex('举腿', [done(0)])]),
    W('alt_ghost', 'A', [alt('举腿', 'g2', [ghost(0)]), alt('卷腹', 'g2', [done(0)])]),
    W('alt_ok', 'A', [alt('卷腹', 'g1', [done(0)]), alt('举腿', 'g1', [done(0)])]),
    W('lonely', 'A', [alt('举腿', 'g0', [done(0)])]),
  ];
  assert.equal(L.findLastAltGroup(wa, id, '举腿').workout.id, 'alt_ok', 'skip the solo session and the ghost-only one');
  assert.equal(L.findLastAltGroup(wa.filter(w => w.id !== 'alt_ok'), id, '举腿'), null, 'a group with no other member does not count');
  assert.equal(L.findLastAltGroup(wa, id, '深蹲'), null);
  // 做法：'' = 标准做法，别的做法不算
  const wv = [W('v1', 'A', [ex('推肩', [done(30)], 'wide')]), W('v0', 'A', [ex('推肩', [done(20)])])];
  assert.equal(L.findLastIn(wv, id, vOf, '推肩', '', undefined, 'A').workout.id, 'v0');
  assert.equal(L.findLastIn(wv, id, vOf, '推肩', 'wide', undefined, 'A').workout.id, 'v1');
  assert.equal(L.findLastIn(wv, id, vOf, '推肩', null, undefined, 'A').workout.id, 'v1', 'null = any variant');
  // 名字按 resolveName 认（改过名的动作）
  assert.equal(L.findLastIn([W('r', 'A', [ex('旧名', [done(10)])])], n => (n === '旧名' ? '新名' : n), vOf, '新名').workout.id, 'r');
});

// ── 左右分记（§12.10：同一动作的两个做法 + 动作组合）：成员按「名字（做法）」认（审查 C103 / gap-4#2 / gap-4#3）──────────
const lrFixture = () => {
  const id = s => s;
  const vOf = e => e.variantId;
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const C = (cid, name, v, vn, sets, g) => ({ id: cid, name, category: 'STRENGTH', ...(v ? { variantId: v, variantName: vn } : {}), sets, ...(g ? { altGroup: g } : {}) });
  const W = (wid, days, exs) => ({ id: wid, gym: '', date: ago(days), exercises: exs });
  const curl = (cid, v, sets, g) => C(cid, '哑铃弯举', v, v === 'L' ? '左' : v === 'R' ? '右' : '中', sets, g);
  const w_lr = W('w_lr', 10, [curl('lr_l', 'L', [S(12, 10)], 'g1'), curl('lr_r', 'R', [S(14, 8)], 'g1')]);
  const w_r = W('w_r', 2, [curl('r_solo', 'R', [S(15, 8)])]);
  const w_bf = W('w_bf', 5, [C('bf_b', '卧推', 'wide', '宽握', [S(30, 10)], 'g2'), C('bf_f', '哑铃飞鸟', '', '', [S(10, 12)], 'g2')]);
  const w_bench = W('w_bench', 1, [C('bench', '卧推', '', '', [S(60, 5)])]);
  return { id, vOf, S, C, W, curl, w_lr, w_r, w_bf, w_bench };
};

t('左右分记：左、右各抄各自最近一次的数（审查 C103；整组加入的成员怎么认见文末「整组加入」）', () => {
  const { id, vOf, w_lr, w_r, w_bf, w_bench } = lrFixture();
  const ws = [w_bench, w_r, w_bf, w_lr];
  assert.equal(L.findLastIn(ws, id, vOf, '哑铃弯举', 'L').ex.sets[0].weight, 12, '搭档「左」抄左自己的数');
  assert.equal(L.findLastIn(ws, id, vOf, '哑铃弯举', 'R').ex.sets[0].weight, 15, '交替之后单练过右：右抄 15');
});

t('计划开练：同名两行对上次的左 / 右；「卧推、深蹲、卧推」不把两段卧推并成一组；单行和不同名组同现状（审查 gap-4#3）', () => {
  // 防的错：每行都取上一场第一张同名卡、同名的几行拿到同一个组键 —— 情形 A 开出来是「左 ⇄ 左」，情形 B 两段卧推被并成动作组合、计划顺序丢了
  const { id, vOf, S, W, curl, w_lr, w_bf, w_bench } = lrFixture();
  const picks = (names, ws) => L.planRowPicks(names, ws, id, vOf, n => L.findLastIn(ws, id, vOf, n, null));
  const groupsOf = ps => ps.map(p => (p.group ? 'G' : '-')).join('');
  const lr = ['哑铃弯举', '哑铃弯举'];
  const a = picks(lr, [w_lr]);
  assert.deepEqual(a.map(p => p.variantId), ['L', 'R']);
  assert.equal(groupsOf(a), 'GG');
  assert.equal(a[0].group, a[1].group);
  const wl = W('w_l', 1, [curl('l_solo', 'L', [S(13, 10)])]);
  const a2 = picks(lr, [wl, w_lr]);
  assert.deepEqual([a2.map(p => p.variantId), groupsOf(a2)], [['L', 'R'], 'GG'], '交替之后单练过左');
  const sep = W('w_sep', 1, [curl('s_l', 'L', [S(12, 10)]), curl('s_r', 'R', [S(14, 8)])]);
  const a3 = picks(lr, [sep]);
  assert.deepEqual([a3.map(p => p.variantId), groupsOf(a3)], [['L', 'R'], '--'], '没交替做过、上一场左右两张卡');
  const a4 = picks([...lr, '哑铃弯举'], [w_lr]);
  assert.deepEqual([a4.map(p => p.variantId), groupsOf(a4)], [['L', 'R', 'R'], 'GG-'], '三行：第三行对到同一张旧卡，不进组');
  assert.equal(groupsOf(picks(['卧推', '深蹲', '卧推'], [w_bf])), '---', '情形 B');
  assert.equal(groupsOf(picks(['卧推', '哑铃飞鸟', '卧推'], [w_bf])), 'GG-', '计划里带飞鸟');
  assert.deepEqual(picks(['卧推'], [w_bench, w_bf]), [{}], '单行：不指定做法、不成组，同现状');
});

t('底稿来源：命中那场同项目的几张卡按卡序都收进来（别的做法不收）；只铺一张抄合起来的，铺几张一一对应', () => {
  // 防的错：gap-4#1 只抄第一张（并入后热身卡 40×10、60×8 顶掉正式组 80×5×3）；
  // 也防本批修法自己的回归：计划排两行开练时每行各铺出全部组、行数翻倍
  const C = (id, sets, variantId) => ({ id, name: '卧推', category: 'STRENGTH', sets, ...(variantId ? { variantId } : {}) });
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const w = { id: 'p', date: ago(2), gym: '', exercises: [
    C('a', [S(40, 10), S(60, 8)]), C('x', [S(30, 12)], '哑铃'), C('b', [S(80, 5), S(80, 5), S(80, 5)]), C('g', [{ ...S(90, 1), ghost: true }]),
  ] };
  const vOf = e => e.variantId;
  const ids = xs => xs.map(e => e.id);
  const std = L.findLastIn([w], n => n, vOf, '卧推', '');
  assert.deepEqual([std.ex.id, ids(std.exs)], ['a', ['a', 'b']], 'ghost-only card not collected');
  assert.deepEqual(ids(L.findLastIn([w], n => n, vOf, '卧推', null).exs), ['a', 'b'], 'any variant: only the hit card\'s variant');
  assert.deepEqual(ids(L.findLastIn([w], n => n, vOf, '卧推', '哑铃').exs), ['x']);
  assert.deepEqual(ids(L.sourceCards(std, 0, 1)), ['a', 'b']);
  assert.deepEqual([0, 1].map(k => ids(L.sourceCards(std, k, 2))), [['a'], ['b']]);
  const one = L.findLastIn([{ ...w, exercises: [C('a', [S(100, 5)])] }], n => n, vOf, '卧推', '');
  assert.deepEqual([0, 1].map(k => ids(L.sourceCards(one, k, 2))), [['a'], ['a']], 'last time one card: both rows copy it (as before)');
});

t('刊末页「比上次」：每个动作这场与上一场的最好一组（最重，同重比次数，递减档也算）；底稿、全零、没上一场的不列', () => {
  // 防的错：拿第一组或最后一组比（热身 / 递减把对比带偏），把底稿行当成做过，带正负的动作按绝对值比（辅助 20 比辅助 10「重」）
  const S = (w, r, extra = {}) => ({ id: `${w}x${r}`, weight: w, reps: r, ...extra });
  const bench = { id: 'b', name: '卧推', category: 'STRENGTH', sets: [S(60, 10), S(80, 8), S(80, 6), S(90, 1, { ghost: true })] };
  const pull = { id: 'p', name: '引体', category: 'STRENGTH', sets: [S(10, 8, { bodyweightMode: 'assisted' }), S(5, 6, { bodyweightMode: 'assisted' })] };
  const fresh = { id: 'f', name: '新动作', category: 'STRENGTH', sets: [S(20, 10)] };
  const empty = { id: 'e', name: '空', category: 'STRENGTH', sets: [S(0, 0)] };
  const last = {
    卧推: { id: 'lb', name: '卧推', category: 'STRENGTH', sets: [S(80, 7), S(70, 10, { subSets: [{ id: 's', weight: 82.5, reps: 2 }] })] },
    引体: { id: 'lp', name: '引体', category: 'STRENGTH', sets: [S(10, 8, { bodyweightMode: 'assisted' })] },
    空: { id: 'le', name: '空', category: 'STRENGTH', sets: [S(50, 5)] },
  };
  const findLast = e => (last[e.name] ? { ex: last[e.name], workout: { id: 'w0', date: '', exercises: [] } } : null);
  const got = L.vsLastSession([bench, pull, fresh, empty], {
    keyOf: e => e.name, findLast, ruleOf: e => L.R.prRuleFor(['weight', 'reps'], e.name === '引体', false, []), gym: undefined,
  });
  assert.deepEqual(got, [
    { key: '卧推', now: { kg: 80, reps: 8 }, last: { kg: 82.5, reps: 2 } },
    { key: '引体', now: { kg: -5, reps: 6 }, last: { kg: -10, reps: 8 } },
  ]);
});

t('刊末页「比上次」：一个项目一行，同场同项目的几张卡合起来比；标签带做法；器械退回别的馆比时带出馆名', () => {
  // 防的错：gap-4#1 / gap-6#5 只拿第一张卡比（并入后的热身卡 60×8 当成上次、退阶卡单列一行去比上次的正式组）；
  // gap-6#6 器械本馆没练过退回 A馆 比，却不写是哪个馆
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const C = (id, name, sets, variantId) => ({ id, name, category: 'STRENGTH', sets, ...(variantId ? { variantId } : {}) });
  const W = (id, d, gym, exs) => ({ id, date: ago(d), gym, exercises: exs });
  const vOf = e => e.variantId;
  const keyOf = e => (e.variantId ? `${e.name}（${e.variantId}）` : e.name);
  const run = (ws, now, extra = {}) => L.vsLastSession(now, {
    keyOf, ruleOf: () => L.R.prRuleFor(['weight', 'reps'], false, false, []), gym: '',
    findLast: e => L.findLastIn(ws, n => n, vOf, e.name, vOf(e) ?? '', 'now', extra.prefer?.(e)), ...extra,
  }).map(r => [r.key, `${r.now.kg}x${r.now.reps}`, `${r.last.kg}x${r.last.reps}`, r.lastGym ?? null]);
  // a：上一场并入后有两张卧推（热身卡 + 正式卡）
  const merged = W('p', 2, '', [C('a', '卧推', [S(40, 10), S(60, 8)]), C('b', '卧推', [S(80, 5), S(80, 5), S(80, 5)])]);
  assert.deepEqual(run([merged], [C('n', '卧推', [S(80, 5)])]), [['卧推', '80x5', '80x5', null]]);
  // b：两场都是正式 + 退阶（同做法）
  const prev = W('p2', 3, '', [C('a2', '卧推', [S(100, 5)]), C('b2', '卧推', [S(60, 10)])]);
  assert.deepEqual(run([prev], [C('n1', '卧推', [S(100, 5)]), C('n2', '卧推', [S(60, 10)])]), [['卧推', '100x5', '100x5', null]]);
  // c：标准、哑铃各一张 → 两行，标签带做法
  const p3 = W('p3', 3, '', [C('x', '罗马尼亚硬拉', [S(100, 8)]), C('y', '罗马尼亚硬拉', [S(30, 12)], '哑铃')]);
  assert.deepEqual(run([p3], [C('m', '罗马尼亚硬拉', [S(90, 8)]), C('k', '罗马尼亚硬拉', [S(25, 12)], '哑铃')]), [
    ['罗马尼亚硬拉', '90x8', '100x8', null],
    ['罗马尼亚硬拉（哑铃）', '25x12', '30x12', null],
  ]);
  // d：器械上一场只在 A馆、今天在 B馆 → 写 A馆；杠铃不写；同馆的器械也不写
  const a = W('a', 5, 'A馆', [C('x', '腿举', [S(200, 10)]), C('z', '卧推', [S(100, 5)])]);
  const machine = { ruleOf: e => L.R.prRuleFor(['weight', 'reps'], false, e.name === '腿举', []), prefer: e => (e.name === '腿举' ? 'B馆' : undefined) };
  assert.deepEqual(run([a], [C('y', '腿举', [S(100, 10)]), C('q', '卧推', [S(100, 5)])], { ...machine, gym: 'B馆' }), [
    ['腿举', '100x10', '200x10', 'A馆'],
    ['卧推', '100x5', '100x5', null],
  ]);
  assert.deepEqual(run([a], [C('y', '腿举', [S(100, 10)])], { ...machine, gym: 'A馆', prefer: () => 'A馆' }), [['腿举', '100x10', '200x10', null]]);
});

t('卡头「上次」：按底稿记下的来源卡列组；没记来源卡的旧草稿按做法取那场全部同项目卡；同一键回同一个对象', () => {
  // 防的错（gap-6#3）：按「日期 + 名字」取那场第一张同名卡 —— 哑铃做法的底稿点开写的是杠铃那张 100×8；复制为今天的第二张卡列的是第一张的组
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const prev = { id: 'p', date: ago(2), exercises: [
    { id: 'bb', name: '罗马尼亚硬拉', category: 'STRENGTH', sets: [S(100, 8), S(100, 8)] },
    { id: 'db', name: '罗马尼亚硬拉', category: 'STRENGTH', variantId: '哑铃', sets: [S(30, 12), S(30, 12)] },
  ] };
  const copy = { id: 'c', date: ago(3), exercises: [
    { id: 'm1', name: '卧推', category: 'STRENGTH', sets: [S(100, 5)] },
    { id: 'm2', name: '卧推', category: 'STRENGTH', sets: [S(60, 10)] },
  ] };
  const look = L.prefillSourceLookup([prev, copy], n => n, e => e.variantId);
  const kgs = h => h?.sets.map(s => s.weight);
  assert.deepEqual(kgs(look({ name: '罗马尼亚硬拉', variantId: '哑铃', prefillFrom: prev.date, prefillIds: ['db'] })), [30, 30]);
  assert.deepEqual(kgs(look({ name: '罗马尼亚硬拉', variantId: '哑铃', prefillFrom: prev.date })), [30, 30], 'old draft without prefillIds: by variant');
  assert.deepEqual(kgs(look({ name: '卧推', prefillFrom: copy.date, prefillIds: ['m2'] })), [60], 'second copied card sees its own source card');
  const a = { name: '卧推', prefillFrom: copy.date, prefillIds: ['m1', 'm2'] };
  assert.deepEqual(kgs(look(a)), [100, 60], 'several source cards: in card order');
  assert.equal(look(a), look({ ...a }), 'same key → same object (F4: card memo)');
  // 并入上一场后那场日期变了：按 id 还找得到
  assert.deepEqual(kgs(look({ name: '卧推', prefillFrom: ago(9), prefillIds: ['m2'] })), [60], 'merged session moved date: fall back to ids');
});

// ── 龙门架标签迁移（cableTagMigration）──────────────────────────────
t('龙门架迁移：tagGym → tagCable；已有器材标签只摘掉 tagGym；有氧不动；「龙门架」改名摘掉', () => {
  const p = {
    customExercises: [
      { id: 'c1', name: { cn: '下压', en: '下压' }, bodyPart: 'subArms', tags: ['tagGym'], category: 'STRENGTH' },
      { id: 'c2', name: { cn: '杠铃X', en: '杠铃X' }, bodyPart: 'subArms', tags: ['tagGym', 'tagBarbell'], category: 'STRENGTH' },
      { id: 'c3', name: { cn: '椭圆机', en: '椭圆机' }, bodyPart: 'subLegs', tags: ['tagGym'], category: 'CARDIO' },
    ],
    exerciseOverrides: { face_pull_cable: { tags: ['tagGym'] }, run_tread: { tags: ['tagGym'] } },
    tagRenameOverrides: { tagGym: '龙门架', tagBarbell: '杠' },
    other: 1,
  };
  const m = L.migrateCableTags(p);
  assert.notEqual(m, p);
  assert.deepEqual(m.customExercises.map(d => d.tags), [['tagCable'], ['tagBarbell'], ['tagGym']]);
  assert.deepEqual(m.exerciseOverrides.face_pull_cable.tags, ['tagCable']);
  assert.deepEqual(m.exerciseOverrides.run_tread.tags, ['tagGym'], 'built-in cardio (treadmill) stays');
  assert.deepEqual(m.tagRenameOverrides, { tagBarbell: '杠' });
  assert.equal(m.other, 1);
  // 别的改名不算龙门架：留着；cable 开头的英文名也摘
  assert.deepEqual(L.migrateCableTags({ tagRenameOverrides: { tagGym: '健身房' } }).tagRenameOverrides, { tagGym: '健身房' });
  assert.deepEqual(L.migrateCableTags({ tagRenameOverrides: { tagGym: 'Cable station' } }).tagRenameOverrides, {});
  // 做法里的标签也纠正
  const v = L.migrateCableTags({ customExercises: [{ id: 'v', name: { cn: 'v', en: 'v' }, tags: ['tagCable'], variants: [{ id: 'x', tags: ['tagGym'] }], category: 'STRENGTH' }] });
  assert.deepEqual(v.customExercises[0].variants[0].tags, ['tagCable']);
  // 没有要改的：原样返回同一个对象（调用方靠 !== 决定写不写回）
  const clean = { customExercises: [p.customExercises[1]].map(d => ({ ...d, tags: ['tagBarbell'] })), tagRenameOverrides: {} };
  assert.equal(L.migrateCableTags(clean), clean);
});

// ── 热身细分 → 热身用途（warmRegionMigration）────────────────────────
t('热身迁移：主细分是热身＝只当热身；兼着热身＝训练 + 热身；做法 / 布局里的热身细分摘掉；可反复跑', () => {
  const p = {
    customExercises: [
      // 只放在热身列：只当热身，热身部位＝胸
      { id: 'c1', name: { cn: '扩胸', en: '扩胸' }, bodyPart: 'subChest', region: 'chestWarm', regions: ['chestWarm'], category: 'STRENGTH' },
      // 主细分热身、还兼内侧：内侧顶上来当主，训练 + 热身
      { id: 'c2', name: { cn: '蝴蝶机', en: '蝴蝶机' }, bodyPart: 'subChest', region: 'chestWarm', regions: ['chestWarm', 'chestInner', 'shFront'], category: 'STRENGTH' },
      // 主细分正常、兼着背的热身：训练 + 热身（背）
      { id: 'c3', name: { cn: '划船', en: '划船' }, bodyPart: 'subBack', region: 'backMid', regions: ['backMid', 'backWarm'], category: 'STRENGTH', variants: [{ id: 'v1', name: '宽', region: 'backWarm', regions: ['backWarm'] }] },
    ],
    // 内置动作的覆盖层：拖进过热身列
    exerciseOverrides: { pushup: { region: 'chestWarm', regions: ['chestWarm'] }, bp_barbell: { bar: 'std' } },
    customTags: [{ id: 'regionLayout:subChest', name: '', category: 'regionLayout', parentPart: 'subChest', order: ['chestWarm', 'chestMid'], hidden: ['chestWarm', 'chestOuter'] }],
    tagRenameOverrides: { chestWarm: '热身活动', chestMid: '胸中' },
    other: 1,
  };
  const m = L.migrateWarmRegions(p);
  const [c1, c2, c3] = m.customExercises;
  assert.deepEqual([c1.region, c1.regions, c1.warmParts, c1.warmOnly], ['', [], ['subChest'], true]);
  assert.deepEqual([c2.region, c2.regions, c2.warmParts, c2.warmOnly], ['chestInner', ['chestInner', 'shFront'], ['subChest'], undefined]);
  assert.deepEqual([c3.region, c3.regions, c3.warmParts, c3.warmOnly], ['backMid', ['backMid'], ['subBack'], undefined]);
  assert.deepEqual([c3.variants[0].region, c3.variants[0].regions], ['', []], 'variant falls back to the exercise');
  assert.deepEqual(m.exerciseOverrides.pushup, { region: '', regions: [], warmParts: ['subChest'], warmOnly: true });
  assert.equal(m.exerciseOverrides.bp_barbell, p.exerciseOverrides.bp_barbell, 'untouched override keeps identity');
  assert.deepEqual([m.customTags[0].order, m.customTags[0].hidden], [['chestMid'], ['chestOuter']]);
  assert.deepEqual(m.tagRenameOverrides, { chestMid: '胸中' });
  assert.equal(m.other, 1);
  // 已经是热身用途的再跑一遍：原样返回同一个对象
  assert.equal(L.migrateWarmRegions(m), m);
  // 已有 warmParts 的并上去、不重复
  const u = L.migrateWarmRegions({ customExercises: [{ id: 'u', name: { cn: 'u', en: 'u' }, bodyPart: 'subChest', region: 'chestMid', regions: ['chestMid', 'shWarm'], warmParts: ['subChest'] }] });
  assert.deepEqual(u.customExercises[0].warmParts, ['subChest', 'subShoulder']);
  // 什么都没有：同一个对象
  const clean = { customExercises: [p.customExercises[2]].map(d => ({ ...d, regions: ['backMid'], variants: [] })) };
  assert.equal(L.migrateWarmRegions(clean), clean);
});

// ── 部位归哪个内置部位（partGroupOf）：按部位分组的历史记录靠它放自建部位 ──
t('partGroupOf: 内置原样、自建看 broadPart、坏数据当其他', () => {
  const tags = [
    { id: 'ct_1', name: '前臂', category: 'bodyPart', broadPart: 'subArms' },
    { id: 'ct_2', name: '老部位', category: 'bodyPart' },
    { id: 'ct_3', name: '乱填', category: 'bodyPart', broadPart: 'ct_1' },
    // 细分的 parentPart 不算：只有 bodyPart 标签的 broadPart 才是归属
    { id: 'rg_1', name: '上背', category: 'region', parentPart: 'subBack', broadPart: 'subBack' },
  ];
  assert.equal(L.partGroupOf('subLegs', tags), 'subLegs');
  // 防的错：自建部位的归属没读到，掉进「其他」
  assert.equal(L.partGroupOf('ct_1', tags), 'subArms');
  // 防的错：老数据没选过归属、远端来的值指向自建部位或不存在的部位，被当成一个大类单独成组
  assert.equal(L.partGroupOf('ct_2', tags), '');
  assert.equal(L.partGroupOf('ct_3', tags), '');
  assert.equal(L.partGroupOf('rg_1', tags), '');
  // 防的错：部位已被删，还按删前的归属归组
  assert.equal(L.partGroupOf('ct_9', tags), '');
  // 防的错：老数据的小写部位 id 认不出，掉进「其他」
  assert.equal(L.partGroupOf('subchest', tags), 'subChest');
});

t('liftGroupOf: 按动作列表的分组（定义叠覆盖层、做法跟动作、其他兜底）', () => {
  const defs = {
    bp: { id: 'bp', bodyPart: 'subChest', category: 'STRENGTH' },
    fa: { id: 'fa', bodyPart: 'ct_1', category: 'STRENGTH' },
    run: { id: 'run', bodyPart: 'subLegs', category: 'CARDIO' },
    burpee: { id: 'burpee', bodyPart: 'subFullBody' },
    bare: { id: 'bare', category: 'STRENGTH' },
  };
  const tags = [{ id: 'ct_1', category: 'bodyPart', broadPart: 'subArms' }];
  const g = id => L.liftGroupOf(id, x => defs[x], tags);
  assert.equal(g('bp|'), 'subChest');
  // 防的错：带做法的稳定键没拆对，做法单独掉进「其他」
  assert.equal(g('bp|v_smith'), 'subChest');
  // 防的错：自建部位的动作没按建时选的大类归组
  assert.equal(g('fa|'), 'subArms');
  // 防的错：有氧按挂的部位混进力量组（跑步机挂在腿部）；全身 / 没分部位 / 手填名 / 库里没有的没兜进「其他」
  assert.deepEqual([g('run|'), g('burpee|'), g('bare|'), g('name:随便练练'), g('gone|')], ['', '', '', '', '']);
  // 组序是用户定的：胸 肩 背 腿 核心 手臂 其他
  assert.deepEqual(L.LIFT_GROUP_ORDER, ['subChest', 'subShoulder', 'subBack', 'subLegs', 'subCore', 'subArms', '']);
});

// ── 递减档取整保持方向（useLoadRounder.keepSubOrder）─────────────────
const pinInfo = { kind: 'pin', stack: 'machine', libKind: 'pin', defId: 'press_machine_shoulder' };
const lbCtx = (inc, start = 0) => ({ unit: 'lbs', plates: [45, 35, 25, 10, 5, 2.5], bar: 45, inc, start });
const ex1 = { id: 'e', name: '器械推肩', category: 'STRENGTH', sets: [] };
const dropSet = (main, drop) => ({ id: 's', weight: main * LB, reps: 9, ghost: true, subSets: [{ weight: drop * LB, reps: 6 }] });
const lbsOf = s => [s.weight, ...(s.subSets ?? []).map(x => x.weight)].map(kg => Math.round(kg * K * 100) / 100);

const kgCtx = { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5, start: 0 };
// 防：换到不带正负的做法时先取整后收号，「辅助 30」吸成 0
t('换做法：剩下的「辅助 30」底稿换到不带正负的器材按看到的 30 记（递减档一起），改回来还认得号', () => {
  const row = { id: 's', weight: 30, reps: 8, ghost: true, bodyweightMode: 'assisted', subSets: [{ id: 'd', weight: 35, reps: 5, bodyweightMode: 'assisted' }] };
  const [s] = L.snapForNewVariant([row], ex1, L.makeRounder(pinInfo, 'kg', kgCtx, false));
  assert.deepEqual([s.weight, s.bodyweightMode, s.signWas, s.checkWeight], [30, undefined, 'assisted', true]);
  assert.deepEqual([s.subSets[0].weight, s.subSets[0].bodyweightMode], [35, undefined]);
});

// 防：旧版计划只存正数的目标重量，参考值丢了辅助的号，换馆 / 改回计划就变成负重
t('旧计划的目标重量：带正负的卡按上次最近一组有重量的号写，换馆、改回计划都不翻号；不带的卡不写号', () => {
  const sr = L.makeRounder({ kind: 'signed', stack: 'machine', libKind: 'signed', defId: 'pullup' }, 'kg', kgCtx, true);
  const rows = [{ id: 'a', weight: 35, reps: 8, bodyweightMode: 'assisted' }, { id: 'b', weight: 0, reps: 8, bodyweightMode: 'normal' }];
  const row = { id: 'p', reps: 8, ghost: true, ...L.PB.planWeight(30, { ...ex1, sets: rows }, sr) };
  assert.deepEqual([row.weight, row.bodyweightMode, row.prefillRef.kg, row.prefillRef.plan], [30, 'assisted', -30, true]);
  assert.equal(L.SW.restoreKgOf(row, -1, 'kg', sr.snapKg), undefined, '一格没动不出「改回计划」');
  assert.equal(L.reRoundPending([row], ex1, sr, 'B')[0].bodyweightMode, 'assisted');
  assert.equal(L.PB.planWeight(30, ex1, sr).bodyweightMode, 'weighted', '没练过按负重');
  const plain = L.PB.planWeight(30, { ...ex1, sets: rows }, L.makeRounder(pinInfo, 'kg', kgCtx, false));
  assert.deepEqual([plain.weight, 'bodyweightMode' in plain, plain.prefillRef.kg], [30, false, 30]);
});

// 防：开了加片的配重片上，递减 / 递增档走出格子或方向反了；关掉加片吸回插销格子时递减链被吸平或反向
t('加片 × 递减档：下一档落在加片格子上、方向对；开着加片原样留，关掉后吸回插销格子仍逐档变轻 / 变重', () => {
  const ctx = on => ({ ...lbCtx(2.5, 2.5), addon: { each: 1.5, max: 2, on } });
  const rOn = L.makeRounder(pinInfo, 'lbs', ctx(true), false);
  const rOff = L.makeRounder(pinInfo, 'lbs', ctx(false), false);
  assert.equal(L.SS.nextDropShown(60.5, -1, rOn, 5, false), 55.5);
  assert.equal(L.SS.nextDropShown(59, -1, rOn, 5, false), 54);
  assert.equal(L.SS.nextDropShown(57.5, 1, rOn, 2.5, false), 60);
  const chain = (...w) => ({ id: 's', weight: w[0] * LB, reps: 9, ghost: true, subSets: w.slice(1).map((x, i) => ({ id: `d${i}`, weight: x * LB, reps: 6 })) });
  assert.deepEqual(lbsOf(L.snapUntouched([chain(60.5, 55.5, 50.5)], ex1, rOn)[0]), [60.5, 55.5, 50.5]);
  assert.deepEqual(lbsOf(L.snapUntouched([chain(60.5, 55.5, 50.5)], ex1, rOff)[0]), [60, 55, 50]);
  assert.deepEqual(lbsOf(L.snapUntouched([chain(57.5, 59, 60.5)], ex1, rOff)[0]), [57.5, 60, 62.5]);
});
t('递减档保持方向：22 → 16.6 lb 在每格 10 的插销上两档都会吸成 20，递减必须仍然更轻（→ 10）', () => {
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  const [s] = L.roundPrefill([dropSet(22, 16.6)], ex1, r);
  assert.deepEqual(lbsOf(s), [20, 10]);
  assert.ok(s.draftAuto && s.subSets[0].draftAuto);
});
t('递减档保持方向：最轻 12.5 · 每格 5 —— 从原值铺 22 / 16.6 → 22.5 / 17.5；卡上的 20 / 10 再吸 → 17.5 / 12.5（等距取轻）；挪不动（已到最轻）的照原样；改过的递减档不管', () => {
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(5, 12.5), false);
  assert.deepEqual(lbsOf(L.roundPrefill([dropSet(22, 16.6)], ex1, r)[0]), [22.5, 17.5]);
  assert.deepEqual(lbsOf(L.snapUntouched([dropSet(20, 10)], ex1, r)[0]), [17.5, 12.5]);
  // 没动过的底稿换刻度：从上一次的原值（prefillRef）重算，不从已经取整过的数再换
  const [drafted] = L.roundPrefill([dropSet(22, 16.6)], ex1, L.makeRounder(pinInfo, 'lbs', lbCtx(10), false));
  assert.deepEqual(lbsOf(L.reRoundPending([drafted], ex1, r)[0]), [22.5, 17.5]);
  // 母组本来就在最轻一格：递减档挪不到更轻，留在 12.5（不能吸到格子外面）
  assert.deepEqual(lbsOf(L.roundPrefill([dropSet(12.5, 10)], ex1, r)[0]), [12.5, 12.5]);
  // 改过的递减档：snapUntouched 不碰它
  const touched = { ...dropSet(22, 16.6) };
  touched.subSets = [{ ...touched.subSets[0], touched: { weight: true } }];
  const [u] = L.snapUntouched([touched], ex1, r);
  assert.equal(u.subSets[0], touched.subSets[0]);
});
// ── 选中组操作条的 ± / 递减一档（固定在底栏上方，和组行上原来那一行同一套算法）────────
t('± 一档：纯数字走首选项步长、换算残留不取整、普通重量下限 0、带正负的跨过 0；有馆档案先吸到那个方向最近能挂的', () => {
  assert.equal(L.SS.bumpShown(61.24, 1, null, 5, false, 'kg'), 66.24);
  assert.equal(L.SS.bumpShown(3, -1, null, 5, false, 'kg'), 0);
  assert.equal(L.SS.bumpShown(3, -1, null, 5, true, 'kg'), -2);
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  assert.equal(L.SS.bumpShown(22, 1, r, 5, false, 'lbs'), 30);
  assert.equal(L.SS.bumpShown(22, -1, r, 5, false, 'lbs'), 20);
  // 键上的数：在格子上写一档；不在格子上（换算残留）也写一档，不写「离格子还差多少」
  assert.equal(L.SS.stepShown(20, 1, r, 5, false, 'lbs'), 10);
  assert.equal(L.SS.stepShown(22, 1, r, 5, false, 'lbs'), 10);
  assert.equal(L.SS.stepShown(61.24, 1, null, 5, false, 'kg'), 5);
});
t('递减一档：纯数字 ∓ 递减步长（残留先取整）、下限 0、带正负可降进辅助；有馆档案 ∓ 一格，吸回原处按能挂的下一个走，最轻一格不动', () => {
  assert.equal(L.SS.nextDropShown(61.24, -1, null, 5, false), 56);
  assert.equal(L.SS.nextDropShown(61.24, 1, null, 5, false), 67);
  assert.equal(L.SS.nextDropShown(2, -1, null, 5, false), 0);
  assert.equal(L.SS.nextDropShown(2, -1, null, 5, true), -3);
  assert.equal(L.SS.nextDropShown(20, -1, L.makeRounder(pinInfo, 'lbs', lbCtx(10), false), 5, false), 10);
  // 2026-11-18 用户定：有馆档案的器材也减「递减每档」（卡的单位下的 5），再吸到能挂的；不是只减一格（每格 2.5 时只降 2.5）
  assert.equal(L.SS.nextDropShown(20, -1, L.makeRounder(pinInfo, 'lbs', lbCtx(2.5), false), 5, false), 15);
  assert.equal(L.SS.nextDropShown(20, 1, L.makeRounder(pinInfo, 'lbs', lbCtx(2.5), false), 5, false), 25);
  assert.equal(L.SS.nextDropShown(12.5, -1, L.makeRounder(pinInfo, 'lbs', lbCtx(5, 12.5), false), 5, false), 12.5);
});

// 防的错（规则 9）：卡面、底栏、换算小字各写一份 ± 号或缩写；英文单位 lbs / lb 混着写
t('带正负的重量用文字写：辅助 / 负重 / 自重，不用 ± 号；磅一律写 lb（内部值仍是 lbs）', () => {
  assert.equal(L.SW.signedLoadText(-30, true, 'kg'), '辅助 30 kg');
  assert.equal(L.SW.signedLoadText(10, true, 'kg'), '负重 10 kg');
  assert.equal(L.SW.signedLoadText(0, true, 'kg'), '自重');
  assert.equal(L.SW.signedLoadText(-66.14, false, 'lbs'), 'Assisted 66.14 lb');
  assert.equal(L.SW.signedLoadText(22.5, false), 'Weighted 22.5');
  assert.equal(L.SW.signedLoadText(0, false, 'lbs'), 'Bodyweight');
  assert.equal(L.metricUnitLabel('weight', 'kg', true, 'assisted'), 'kg');
  assert.equal(L.metricUnitLabel('weight', 'lbs', false), 'lb');
  assert.equal(L.LDS.metricUnit('weight', 'lbs'), 'lb');
  assert.equal(L.formatVolume(100, 'lbs'), '220lb');
});

// ── 显示值写回一组（setWrite）：组行、底栏操作条、大图三处共用，防一处改了另两处还是旧口径 ──
t('写回一组：显示值 ⇄ 存储 kg（两位小数去尾零；lb 换回 kg；有取整器存格子的精确 kg；带正负写号；按显示单位夹上限）', () => {
  assert.equal(L.SW.formatLoad(62.25, 'kg'), '62.25');
  assert.equal(L.SW.formatLoad(20, 'kg'), '20');
  assert.equal(L.SW.formatLoad(100 * LB, 'lbs'), '100');
  assert.equal(L.SW.shownWeight(10, -1, 'kg'), -10);
  // 不带正负写的是普通重量：bodyweightMode 写成 undefined，清掉底稿抄来的旧号（gap-2#5）
  assert.deepEqual(L.SW.weightFromShown(62.5, 'kg', null, false), { weight: 62.5, plateUnit: 'kg', bodyweightMode: undefined });
  const lb = L.SW.weightFromShown(100, 'lbs', null, false);
  assert.equal(lb.plateUnit, 'lbs');
  assert.ok(Math.abs(lb.weight - 100 / 2.20462) < 1e-9);
  assert.deepEqual(L.SW.weightFromShown(-10, 'kg', null, true), { weight: 10, plateUnit: 'kg', bodyweightMode: 'assisted' });
  assert.equal(L.SW.weightFromShown(0, 'kg', null, true).bodyweightMode, 'normal');
  assert.equal(L.SW.weightFromShown(5, 'kg', null, true).bodyweightMode, 'weighted');
  assert.equal(L.SW.weightFromShown(9999, 'kg', null, false).weight, 500);
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  const w = L.SW.weightFromShown(30, 'lbs', r, false);
  assert.deepEqual([w.weight, w.plateUnit], [r.kgOfD(30), r.unit]);
});
// 防 gap-2#5 修法自带的回退：改器材后不带正负的卡上打 / 改回的重量还挂着旧辅助号，新记的组一直按 0 比，再也不出纪录
t('写回一组：不带正负的卡写重量（打字、改回上次）时清掉组上旧的辅助号', () => {
  const old = { id: 's', weight: 30, reps: 8, bodyweightMode: 'assisted' };
  const typed = { ...old, ...L.SW.weightFromShown(45, 'kg', null, false) };
  assert.equal(typed.weight, 45);
  assert.equal(typed.bodyweightMode, undefined);
  const back = { ...old, ...L.SW.restoreUpdate(old, 40, false) };
  assert.equal(back.weight, 40);
  assert.equal(back.bodyweightMode, undefined);
  // 带正负的照旧写号
  assert.equal(L.SW.restoreUpdate(old, -40, true).bodyweightMode, 'assisted');
});
t('换算预览：卡按器械单位写、顶栏是另一种单位时给一位小数的换算；同单位、空重量不给', () => {
  assert.equal(L.SW.altLoadLabel(50, 'kg', 'lbs'), '= 110.2 lb');
  assert.equal(L.SW.altLoadLabel(100 * LB, 'lbs', 'kg'), '= 45.4 kg');
  assert.equal(L.SW.altLoadLabel(20, 'lbs', 'kg'), '= 20 kg');
  assert.equal(L.SW.altLoadLabel(50, 'kg', 'kg'), '');
  assert.equal(L.SW.altLoadLabel(50, 'lbs', 'lbs'), '');
  assert.equal(L.SW.altLoadLabel(0, 'kg', 'lbs'), '');
});
t('写回一组：待做组改了哪个值字段就记进 touched（含号），plateUnit 不算；做完的组原样不记', () => {
  const ghost = { id: 'g', weight: 20, reps: 8, ghost: true, touched: { reps: true } };
  assert.deepEqual(L.SW.markTouched(ghost, { weight: 10, plateUnit: 'kg', bodyweightMode: 'assisted' }).touched, { reps: true, weight: true, bodyweightMode: true });
  assert.deepEqual(L.SW.markTouched(ghost, { subSets: [] }).touched, { reps: true, subSets: true });
  const u = { plateUnit: 'kg' };
  assert.equal(L.SW.markTouched(ghost, u), u);
  const done = { id: 'd', weight: 20, reps: 8 };
  const u2 = { weight: 10 };
  assert.equal(L.SW.markTouched(done, u2), u2);
});

t('递减档保持方向：递增档（比上一档重）吸到同一格时往重的方向挪', () => {
  const r = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  const s = { id: 's', weight: 18 * LB, reps: 9, ghost: true, subSets: [{ weight: 23.4 * LB, reps: 6 }] };
  assert.deepEqual(lbsOf(L.reRoundPending([s], ex1, r)[0]), [20, 30]);
});
// 防 C50：两档吸到同一格时不挪、方向丢了；写回照显示值换成近似 kg
t('递减档保持方向：吸到同一格时挪到下一格 —— kg 杠铃 62.5 / 60 → 60 / 55，lb 插销 22 / 16.6 → 20 / 10；存格子的精确 kg（上架审查 C50）', () => {
  const kgPlates = L.LB.platesIn(L.LB.defaultProfile('kg'), 'kg');
  const bar = L.makeRounder({ kind: 'plates' }, 'kg', { unit: 'kg', plates: kgPlates, bar: 20, inc: 5 }, false);
  const [s] = L.roundPrefill([{ id: 's', weight: 62.5, reps: 5, plateUnit: 'kg', subSets: [{ id: 'd', weight: 60, reps: 5 }] }], ex1, bar);
  assert.deepEqual([s.weight, s.subSets[0].weight], [60, 55]);
  const pin = L.makeRounder(pinInfo, 'lbs', lbCtx(10), false);
  const [p] = L.roundPrefill([{ ...dropSet(22, 16.6), ghost: undefined, plateUnit: 'lbs' }], ex1, pin);
  assert.deepEqual(lbsOf(p), [20, 10]);
  assert.equal(p.subSets[0].weight, 10 / K, '10 lb 那一格的精确 kg');
});

// 防 C45：同馆同片的底稿被吸到格子上（手打的 14 变 15 入册、出假纪录）；以及原样抄漏到别的馆 / 别的片子 / 没标馆
const kgProf = () => L.LB.defaultProfile('kg');
const kgRounders = () => {
  const prof = kgProf();
  const c = inc => ({ unit: 'kg', plates: prof.plates, bar: 20, inc });
  return {
    db: L.makeRounder({ kind: 'pair' }, 'kg', c(prof.dumbbell.v), false),
    bar: L.makeRounder({ kind: 'plates' }, 'kg', c(5), false),
    cable: L.makeRounder({ kind: 'pin', stack: 'cable' }, 'kg', { ...c(prof.cable.v), start: 0 }, false),
  };
};
const exAtA = { id: 'e', name: 'x', category: 'STRENGTH', sets: [], prefillGym: 'A' };
const lastSet = (kg, u = 'kg') => [{ id: 's', weight: kg, reps: 8, plateUnit: u }];
t('底稿同馆同片原样抄：默认 kg 档案下上次的 14 / 62.5 / 32.5 不取整、带 keep，递减档一起；别的馆、上次挂磅片、没标馆照旧取整（上架审查 C45）', () => {
  const { db, bar, cable } = kgRounders();
  const [d] = L.roundPrefill(lastSet(14), exAtA, db, 'A');
  assert.deepEqual([d.weight, d.prefillRef.keep], [14, true]);
  assert.equal(L.roundPrefill(lastSet(62.5), exAtA, bar, 'A')[0].weight, 62.5);
  assert.equal(L.roundPrefill(lastSet(32.5), exAtA, cable, 'A')[0].weight, 32.5);
  const [dd] = L.roundPrefill([{ ...lastSet(14)[0], subSets: [{ id: 'd', weight: 11, reps: 6 }] }], exAtA, db, 'A');
  assert.deepEqual([dd.weight, dd.subSets[0].weight, dd.subSets[0].prefillRef.keep], [14, 11, true]);
  const [b] = L.roundPrefill(lastSet(14), exAtA, db, 'B');
  assert.deepEqual([b.weight, b.prefillRef.keep], [15, undefined], '别的馆');
  assert.equal(L.roundPrefill(lastSet(62.5), exAtA, bar, 'B')[0].weight, 60);
  assert.equal(L.roundPrefill(lastSet(32.5), exAtA, cable, 'B')[0].weight, 30);
  assert.equal(L.roundPrefill(lastSet(30 / K, 'lbs'), exAtA, db, 'A')[0].weight, 12.5, '上次挂的是磅片，今天是 kg 格子');
  assert.equal(L.roundPrefill(lastSet(14), { ...exAtA, prefillGym: undefined }, db, undefined)[0].weight, 15, '没标馆');
});
t('底稿重新取整的三种来路：换馆按新馆算、回来源馆又是原数；换台（gym=null）吸到新刻度并记 keep:false，之后同馆也不回原数（上架审查 C45）', () => {
  const { db } = kgRounders();
  const [s] = L.roundPrefill(lastSet(14), exAtA, db, 'A');
  const g = { ...s, ghost: true };
  assert.equal(L.reRoundPending([g], exAtA, db, 'A')[0].weight, 14, '同馆（存档案 / 开练切单位）');
  const atB = L.reRoundPending([g], exAtA, db, 'B')[0];
  assert.deepEqual([atB.weight, atB.prefillRef.keep], [15, undefined]);
  assert.equal(L.reRoundPending([atB], exAtA, db, 'A')[0].weight, 14, '回到来源馆');
  const rig4 = L.makeRounder({ kind: 'pair' }, 'kg', { unit: 'kg', plates: kgProf().plates, bar: 20, inc: 4 }, false);
  const regrid = L.reRoundPending([g], exAtA, rig4, null)[0];
  assert.deepEqual([regrid.weight, regrid.prefillRef.keep], [12, false], '14 在每格 4 上 → 12（等距取轻）');
  const back = L.reRoundPending([regrid], exAtA, rig4, 'A')[0];
  assert.deepEqual([back.weight, back.prefillRef.keep], [12, false], '换过台的同馆再重算也按格子');
});
t('改算进记录的器械自重（snapUntouched）也是这一台的刻度变了：原样抄的底稿记 keep:false，之后存同馆档案不跳回原数；手打过的只摘 keep（D1 审查）', () => {
  const prof = kgProf();
  const loaded = tare => L.makeRounder({ kind: 'loaded' }, 'kg', { unit: 'kg', plates: prof.plates, bar: 0, inc: 0, ...(tare ? { tare } : {}) }, false);
  const [s] = L.roundPrefill(lastSet(63), exAtA, loaded(), 'A');
  assert.deepEqual([s.weight, s.prefillRef.keep], [63, true], '前提：同馆原样抄');
  const [a] = L.snapUntouched([{ ...s, ghost: true }], exAtA, loaded(25), 25);
  assert.equal(a.prefillRef.keep, false, '吸过格子就不再按原数');
  assert.equal(L.reRoundPending([a], exAtA, loaded(25), 'A')[0].prefillRef.keep, false, '之后存甲馆档案也不跳回原数');
  const [t2] = L.snapUntouched([{ ...s, ghost: true, weight: 70, touched: { weight: true } }], exAtA, loaded(25), 25);
  assert.deepEqual([t2.weight, t2.prefillRef.keep], [70, false]);
});

// ── 热力图按本地日期归日（heatmap-utc-day）────────────────────────────
t('热力图：多伦多昨晚 21:15 练的归在昨天（UTC 已经是今天）；只有底稿的场、还在练的那一场不算', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/Toronto';
  try {
    // 2026-10-20 21:15 EDT = 2026-10-21 01:15Z
    const w = (id, iso, sets, extra = {}) => ({ id, date: iso, exercises: [{ name: 'x', sets }], ...extra });
    const done = [{ weight: 80, reps: 5 }, { weight: 80, reps: 5 }];
    const days = L.buildHeatmapDays(L.doneWorkoutsOf([
      w('a', '2026-10-21T01:15:00.000Z', done, { finishedAt: '2026-10-21T02:00:00.000Z' }),
      w('g', '2026-10-21T15:00:00.000Z', [{ weight: 80, reps: 5, ghost: true }], { finishedAt: '2026-10-21T16:00:00.000Z' }),
      w('cur', '2026-10-21T16:00:00.000Z', done),
    ], 'cur'));
    assert.deepEqual(days, [{ date: '2026-10-20', sets: 2, sessions: 1 }]);
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

// 防：规则 13（只热身的那场不算一次训练）只落在频次目标 —— 活跃度里这天着色、连续周数涨、点了跳到一张只有热身的卡
t('热力图：只做了热身的日子不画；同一天正式 + 只热身，场数 1、组数含两场的热身', () => {
  const w = (id, iso, ex) => ({ id, date: iso, finishedAt: iso, exercises: ex });
  const set = { weight: 20, reps: 10 };
  const warmOnly = [{ name: '卧推', warm: true, sets: [set, set] }];
  const workAndWarm = [{ name: '卧推', warm: true, sets: [set, set, set] }, { name: '卧推', sets: [set, set] }];
  const days = L.buildHeatmapDays([
    w('a', '2026-10-20T12:00:00', warmOnly),
    w('b', '2026-10-21T08:00:00', warmOnly),
    w('c', '2026-10-21T18:00:00', workAndWarm),
  ]);
  assert.deepEqual(days, [{ date: '2026-10-21', sets: 7, sessions: 1 }]);
});

// 防：点格子跳到时间线那天，那天在第 60 场之后（时间线先只挂 60 场）→ 卡没挂上、滚不到
t('时间线定位：要展开到包含那天最老一场的位置；那天没训练得 0；不要求输入有序', () => {
  const dates = Array.from({ length: 100 }, (_, i) => new Date(2026, 5, 1, 12 + 0, 0).getTime() - i * 86_400_000).map(ms => new Date(ms).toISOString());
  const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  assert.equal(L.timelineLimitFor(dates, day(new Date(dates[69]))), 70, '第 70 场那天要展开到 70');
  assert.equal(L.timelineLimitFor([...dates].reverse(), day(new Date(dates[0]))), 1, '输入倒序也一样');
  assert.equal(L.timelineLimitFor(dates, '2020-01-01'), 0);
  // 同一天两场：展开到更老的那场
  assert.equal(L.timelineLimitFor([dates[0], new Date(new Date(dates[0]).getTime() - 3600_000).toISOString(), dates[1]], day(new Date(dates[0]))), 2);
});

// ── 撤销日志的寿命（上架审查 C97）：切后台再回来，离开超过 10 分钟或跨了本地日期就清空 ────────
t('撤销寿命：离开 9:59 不清、10:01 清；多伦多 23:55 → 次日 00:02 跨了本地日期要清；18:58 → 19:03 跨 UTC 零点但本地同一天不清', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/Toronto';
  try {
    const at = iso => Date.parse(iso);
    const base = at('2026-11-24T12:00:00-05:00');
    assert.equal(L.undoLogExpired(base, base + 9 * 60_000 + 59_000), false);
    assert.equal(L.undoLogExpired(base, base + 10 * 60_000 + 1_000), true);
    assert.equal(L.undoLogExpired(at('2026-11-23T23:55:00-05:00'), at('2026-11-24T00:02:00-05:00')), true, '按本地日期：跨了午夜');
    assert.equal(L.undoLogExpired(at('2026-11-24T18:58:00-05:00'), at('2026-11-24T19:03:00-05:00')), false, '不按 UTC 日期');
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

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

// ── 撞名动作的解析（name-index-order-dependent）────────────────────────
t('名字索引：两个自建动作原名都是「悍马卧推」、一个改名成「曲肘蝴蝶机」—— 历史归现名还叫悍马卧推的那个，与自建列表顺序无关', () => {
  const def = (id, cn) => ({ id, name: { cn, en: cn }, bodyPart: 'subChest', tags: [], category: 'STRENGTH' });
  const A = def('1781149667255', '悍马卧推'); // 后建的
  const B = def('1779420343792', '悍马卧推'); // 早年建的，后来改名
  const over = { [B.id]: { name: { cn: '曲肘蝴蝶机', en: '曲肘蝴蝶机' } } };
  for (const order of [[B, A], [A, B]]) {
    const idx = L.buildNameIndex([], order, over);
    assert.equal(idx.get('悍马卧推')?.id, A.id);
    assert.equal(idx.get('曲肘蝴蝶机')?.id, B.id);
  }
  // 都没改名：同名按 id 从新到旧，先到的是后建的那个
  assert.equal(L.buildNameIndex([], [B, A], {}).get('悍马卧推')?.id, A.id);
});
t('名字索引：把改过名的那个（原名悍马卧推）并进别的动作，「悍马卧推」仍归还在库里的 A，不被并入目标认走', () => {
  const def = (id, cn) => ({ id, name: { cn, en: cn }, bodyPart: 'subChest', tags: [], category: 'STRENGTH' });
  const A = def('1781149667255', '悍马卧推');
  const B = def('1779420343792', '悍马卧推');
  const T = def('1770000000000', '蝴蝶机夹胸');
  const over = { [B.id]: { name: { cn: '曲肘蝴蝶机', en: '曲肘蝴蝶机' }, mergedInto: T.id, hidden: true } };
  const idx = L.buildNameIndex([], [A, B, T], over);
  assert.equal(idx.get('悍马卧推')?.id, A.id);
  assert.equal(idx.get('曲肘蝴蝶机')?.id, T.id);
});
t('名字索引：连环并入 A→B→C 之后，A 的名字沿链解析到 C（不成孤儿）；成环时不登记、不死循环', () => {
  const def = (id, cn) => ({ id, name: { cn, en: cn }, bodyPart: 'subBack', tags: [], category: 'STRENGTH' });
  const A = def('3', '窄距高位下拉');
  const B = def('2', '宽握高位下拉');
  const C = def('1', '高位下拉');
  const over = { [A.id]: { mergedInto: B.id, hidden: true }, [B.id]: { mergedInto: C.id, hidden: true } };
  const idx = L.buildNameIndex([], [A, B, C], over);
  assert.equal(idx.get('窄距高位下拉')?.id, C.id);
  assert.equal(idx.get('宽握高位下拉')?.id, C.id);
  const loop = { [A.id]: { mergedInto: B.id }, [B.id]: { mergedInto: A.id } };
  assert.equal(L.buildNameIndex([], [A, B, C], loop).get('窄距高位下拉'), undefined);
});

// ── 添加动作行的「上次」与点行铺的底稿同一场（审查 C1）─────────────────────
t('添加动作行：小灰字的来源场次 = 点行铺底稿的来源（不分做法取最近、带出做法；器械本馆优先）', () => {
  const ex = (id, sets, variantId) => ({ id, name: '高位下拉', category: 'STRENGTH', sets, ...(variantId ? { variantId } : {}) });
  const w = (id, d, gym, e) => ({ id, date: ago(d), gym, exercises: [e] });
  // 新的在前（WorkoutContext 的顺序）：B 馆 3 天前宽握、A 馆 10 天前宽握、A 馆 20 天前标准
  const ws = [
    w('b-wide', 3, 'B', ex('e1', [{ weight: 70, reps: 8 }], 'v_wide')),
    w('a-wide', 10, 'A', ex('e2', [{ weight: 60, reps: 10 }], 'v_wide')),
    w('a-std', 20, 'A', ex('e3', [{ weight: 50, reps: 12 }])),
  ];
  const vidOf = e => e.variantId;
  const lifts = L.buildLiftSummaries({
    workouts: ws,
    stableIdOf: e => `def|${e.variantId ?? ''}`,
    liftKey: e => `${e.name}|${e.variantId ?? ''}`,
    resolveName: n => n,
    signedLoadOf: () => false,
    getActiveMetrics: () => ['weight', 'reps'],
  });
  const byId = new Map(lifts.map(l => [l.stableId, l]));
  for (const [vid, gym] of [[undefined, 'A'], [undefined, undefined], ['v_wide', 'A'], ['', 'A']]) {
    const prefill = L.findLastIn(ws, n => n, vidOf, '高位下拉', vid ?? null, undefined, gym);
    const row = L.rowLastSession(ws, byId, n => n, vidOf, v => v === 'v_wide', { id: 'def', name: '高位下拉' }, vid, undefined, gym);
    assert.equal(row?.session.workoutId, prefill?.workout.id, `vid=${vid} gym=${gym}`);
    assert.equal(row?.variantId, prefill && (vidOf(prefill.ex) || undefined));
  }
  // 母行在 A 馆：写的是 A 馆 10 天前的宽握 60×10，不是标准做法 20 天前、也不是 B 馆 3 天前
  const r = L.rowLastSession(ws, byId, n => n, vidOf, v => v === 'v_wide', { id: 'def', name: '高位下拉' }, undefined, undefined, 'A');
  assert.deepEqual([r.session.workoutId, r.variantId, r.session.top.kg], ['a-wide', 'v_wide', 60]);
});

t('添加动作行：补记旧训练时「上次」截到那一场之前，和点行铺的底稿同一场；上一场同项目两张卡时照样找得到、top 合起来算', () => {
  // 防的错：C102 行上不收 before，补记 20 天前那场时写的是 2 天前的深蹲，点下去铺的却是 30 天前的；
  // 逐场数据合卡后 exerciseId 只是第一张，按 exerciseId 匹配会把第二张命中的那场漏掉
  const C = (id, name, sets) => ({ id, name, category: 'STRENGTH', sets });
  const S = (w, r) => ({ id: `${w}x${r}`, weight: w, reps: r });
  const ws = [
    { id: 'w2', date: ago(2), exercises: [C('d2', '深蹲', [S(120, 5)]), C('h2', '硬拉', [S(150, 3)])] },
    { id: 'w20', date: ago(20), exercises: [C('b20', '卧推', [S(50, 5)])] },
    { id: 'w30', date: ago(30), exercises: [C('d30', '深蹲', [S(60, 5)])] },
  ];
  const P = { stableIdOf: e => `${e.name}|`, liftKey: e => e.name, resolveName: n => n, signedLoadOf: () => false, getActiveMetrics: () => ['weight', 'reps'] };
  const byId = new Map(L.buildLiftSummaries({ workouts: ws, ...P }).map(l => [l.stableId, l]));
  const row = (name, before) =>
    L.rowLastSession(ws, byId, n => n, e => e.variantId, () => false, { id: name, name }, undefined, 'w20', undefined, before)?.session.workoutId ?? null;
  const prefill = (name, before) => L.findLastIn(ws, n => n, e => e.variantId, name, null, 'w20', undefined, before)?.workout.id ?? null;
  assert.deepEqual([row('深蹲', ws[1].date), row('硬拉', ws[1].date)], ['w30', null]);
  assert.deepEqual([row('深蹲', ws[1].date), row('硬拉', ws[1].date)], [prefill('深蹲', ws[1].date), prefill('硬拉', ws[1].date)]);
  assert.equal(row('深蹲'), 'w2', 'no before: latest');
  // 上一场两张卧推（热身 + 正式）
  const wm = [{ id: 'm', date: ago(3), exercises: [C('a', '卧推', [S(40, 10), S(60, 8)]), C('b', '卧推', [S(80, 5), S(80, 5)])] }];
  const byM = new Map(L.buildLiftSummaries({ workouts: wm, ...P }).map(l => [l.stableId, l]));
  const r = L.rowLastSession(wm, byM, n => n, e => e.variantId, () => false, { id: '卧推', name: '卧推' }, undefined, undefined, undefined);
  assert.deepEqual([r.session.workoutId, r.session.top], ['m', { kg: 80, reps: 5 }]);
});

// ── 配重片拖动的下限（用户报：改了最轻一格还能拖到更轻）────────────────────
t('配重片：一路往轻拖不会轻过最轻一格；最轻一格和每格对齐（15 / 每格 5）照样是下限', () => {
  for (const [start, from] of [[12.5, 22.5], [15, 30]]) {
    const r = L.makeRounder(pinInfo, 'lbs', lbCtx(5, start), false);
    let v = from;
    for (let i = 0; i < 12; i++) v = r.stepToD(v, -1);
    assert.equal(v, start);
    assert.equal(r.snapD(start - 5), start);
  }
});

// ── 文案表的英文（英文界面漏翻：结束确认框的单位、弹窗关闭按钮的 aria-label 都漏过）────────
t('translations.ts：每个 key 都有英文，英文里没有汉字（组件里写死的中文不在这里，归真机手测）', () => {
  const CJK = /[一-鿿]/;
  const bad = Object.entries(L.translations).filter(([, v]) => {
    const en = [].concat(v?.en ?? []);
    return !en.length || en.some(x => typeof x !== 'string' || !x.trim() || CJK.test(x));
  });
  assert.deepEqual(bad.map(([k]) => k), []);
});

// ── 动作属性：器材 ⇄ 阻力联动（exercise-attrs-gear-and-load 那条 e2e 的规则）────
t('动作属性：固定器械默认配重片、可改成杠铃片；杠铃只在杠铃片 / 固定杠铃之间选；写入时选不到的阻力不存', () => {
  const { A } = L;
  assert.equal(A.defaultResistance(A.EQ_MACHINE, []), 'stack');
  assert.ok(A.resistanceSelectable(A.EQ_MACHINE));
  assert.equal(A.effectiveResistance(A.EQ_MACHINE, 'plates', []), 'plates');
  assert.equal(A.effectiveResistance(A.EQ_MACHINE, undefined, []), 'stack');
  // 2026-10-21 起杠铃可选「固定杠铃」（原来锁定杠铃片）：只在这两种之间选，别的阻力读写都不认
  assert.ok(A.resistanceSelectable(A.EQ_BARBELL));
  assert.deepEqual(A.resistanceChoices(A.EQ_BARBELL), ['plates', 'fixedBar']);
  assert.equal(A.effectiveResistance(A.EQ_BARBELL, 'stack', []), 'plates', 'barbell cannot be a weight stack');
  assert.equal(A.effectiveResistance(A.EQ_BARBELL, 'fixedBar', []), 'fixedBar');
  assert.deepEqual(A.attrsPatch(A.EQ_BARBELL, 'stack'), { equipment: A.EQ_BARBELL, resistance: undefined, tags: [A.EQ_BARBELL] });
  assert.deepEqual(A.attrsPatch(A.EQ_BARBELL, 'fixedBar'), { equipment: A.EQ_BARBELL, resistance: 'fixedBar', tags: [A.EQ_BARBELL] });
  assert.deepEqual(A.attrsPatch(A.EQ_DUMBBELL, 'stack'), { equipment: A.EQ_DUMBBELL, resistance: undefined, tags: [A.EQ_DUMBBELL] });
  assert.deepEqual(A.attrsPatch(A.EQ_MACHINE, 'plates'), { equipment: A.EQ_MACHINE, resistance: 'plates', tags: [A.EQ_MACHINE] });
  // 自建器材：看它自己设的阻力，没设按不计重；可以在动作上改
  const defs = [{ id: 'myRack', category: 'equipment', resistance: 'plates' }];
  assert.equal(A.defaultResistance('myRack', defs), 'plates');
  assert.equal(A.defaultResistance('gone', defs), 'none');
  assert.ok(A.resistanceSelectable('myRack'));
  assert.equal(A.defaultResistance('', defs), 'none');
});

// ── 覆盖层合并：名字按语言合并、曾用名取并集 ─────────────────────────
t('覆盖层合并：只改了中文名时英文名留着；曾用名两边取并集；没有覆盖层时原样', () => {
  const def = { id: 'd', name: { cn: '卧推', en: 'Bench' }, aliases: ['平板卧推'], equipment: 'tagBarbell', category: 'STRENGTH' };
  const m = L.mergeOverride(def, { name: { cn: '杠铃卧推' }, aliases: ['卧推', '平板卧推'] });
  assert.deepEqual(m.name, { cn: '杠铃卧推', en: 'Bench' });
  assert.deepEqual(m.aliases.sort(), ['卧推', '平板卧推']);
  assert.equal(m.equipment, 'tagBarbell');
  assert.equal(L.mergeOverride(def, undefined), def);
});

t('en-duplicate-renamed：中英原名相同的自建动作，旧覆盖层只写了中文 —— 英文也用新名，不再和另一个同名动作撞', () => {
  const def = { id: '1779420343792', name: { cn: '悍马卧推', en: '悍马卧推' }, category: 'STRENGTH' };
  const over = { name: { cn: '曲肘蝴蝶机' } };
  assert.deepEqual(L.mergedName(def, over), { cn: '曲肘蝴蝶机', en: '曲肘蝴蝶机' });
  assert.deepEqual(L.mergeOverride(def, over).name, { cn: '曲肘蝴蝶机', en: '曲肘蝴蝶机' });
  // 只写了英文的也一样
  assert.deepEqual(L.mergedName(def, { name: { en: 'Pec deck' } }), { cn: 'Pec deck', en: 'Pec deck' });
  // 两种都写过：各用各的
  assert.deepEqual(L.mergedName(def, { name: { cn: '夹胸', en: 'Pec deck' } }), { cn: '夹胸', en: 'Pec deck' });
  // 内置（中英原名不同）：只改中文时英文照旧
  const builtin = { id: 'b', name: { cn: '卧推', en: 'Bench' } };
  assert.deepEqual(L.mergedName(builtin, { name: { cn: '杠铃卧推' } }), { cn: '杠铃卧推', en: 'Bench' });
});

// ── PR 判定（2026-10-22 重做，utils/prRecords：刊末页 / 训练中 PB 标 / 历史纪录点同一份）─────────
{
  const exOf = (name, sets, extra = {}) => ({ id: `e_${name}_${Math.random()}`, name, category: 'STRENGTH', sets, ...extra });
  const st = (weight, reps, extra = {}) => ({ id: `s${Math.random()}`, weight, reps, ...extra });
  const W = (id, date, gym, exs) => ({ id, userId: 'u', date, title: '', gym, exercises: exs });
  const id = x => x;
  const base = {
    resolveName: id,
    getActiveMetrics: () => ['weight', 'reps'],
    unitLabel: 'kg',
    keyOf: e => e.name,
    isSigned: e => L.LD.usesSignedLoad(e, false),
    gymScoped: () => false,
  };
  const pr = (history, session, opts = {}) => L.detectPRs({ ...base, history, session, ...opts });

  t('PR：旧卡标过辅助、现在不带正负的动作，结束页和历史页按同一套比法判纪录', () => {
    // 防的错：结束页只看本场的卡，报「估算 1RM」；历史页看全部场次，标的是「次数」
    const signedLoadOf = e => L.LD.usesSignedLoad(e, false);
    const h = [
      W('a', ago(14), 'A', [exOf('引体', [st(30, 8)], { instanceConfig: { bodyweightMode: 'assisted' } })]),
      W('b', ago(7), 'A', [exOf('引体', [st(50, 8)])]),
    ];
    const now = W('n', ago(0), 'A', [exOf('引体', [st(50, 10)])]);
    const lift = L.buildLiftSummaries({ workouts: [...h, now], stableIdOf: e => e.name, liftKey: e => e.name, resolveName: id, signedLoadOf, getActiveMetrics: base.getActiveMetrics })[0];
    assert.deepEqual(lift.sessions.at(-1).records, ['reps']);
    assert.equal(pr(h, now, { isSigned: signedLoadOf }).stamps[0]?.kind, 'reps');
    // 热身卡上的旧标记不参与
    const warm = [{ ...h[0], exercises: [{ ...h[0].exercises[0], warm: true }] }, h[1]];
    assert.equal(pr(warm, now, { isSigned: signedLoadOf }).stamps[0]?.kind, 'e1rm');
  });

  t('PR：硬拉 260 → 262.5 就算（不再要 1%）；最大重量优先于其他几种', () => {
    const h = [W('h', ago(7), 'A', [exOf('硬拉', [st(260, 1)])])];
    const r = pr(h, W('n', ago(0), 'A', [exOf('硬拉', [st(262.5, 1)])]));
    assert.equal(r.stamps.length, 1);
    assert.equal(r.stamps[0].kind, 'weight');
    assert.equal(r.stamps[0].next, 262.5);
    // 只多 0.005 kg（换算噪声）不算
    assert.equal(pr(h, W('n', ago(0), 'A', [exOf('硬拉', [st(260.005, 1)])])).stamps.length, 0);
  });

  t('PR：估算 1RM —— 105×1 之后做 100×5 是 1RM 纪录；反过来 100×5 之后 105×1 是最大重量', () => {
    const a = pr([W('h', ago(7), '', [exOf('卧推', [st(105, 1)])])], W('n', ago(0), '', [exOf('卧推', [st(100, 5)])]));
    assert.equal(a.stamps[0].kind, 'e1rm');
    assert.equal(Math.round(a.stamps[0].next * 10) / 10, 116.7);
    const b = pr([W('h', ago(7), '', [exOf('卧推', [st(100, 5)])])], W('n', ago(0), '', [exOf('卧推', [st(105, 1)])]));
    assert.equal(b.stamps[0].kind, 'weight');
    // 11 次以上不估 1RM
    assert.equal(L.R.e1rmOf(100, 11), null);
    assert.equal(L.R.e1rmOf(100, 1), 100);
  });

  t('PR：次数纪录 —— 同样重量做得更多；被历史上更重更多的组盖住就不算', () => {
    const h = [W('h', ago(7), '', [exOf('深蹲', [st(100, 5), st(80, 12)])])];
    // 80 × 14：最大重量没破、14 次不估 1RM，次数纪录比单组容量硬
    const r = pr(h, W('n', ago(0), '', [exOf('深蹲', [st(80, 14)])]));
    assert.equal(r.stamps[0].kind, 'reps');
    assert.equal(r.stamps[0].prev, 12);
    assert.equal(r.stamps[0].next, 14);
    assert.equal(r.stamps[0].atKg, 80);
    // 90 × 5：被 100 × 5 盖住，什么都不算
    assert.equal(pr(h, W('n', ago(0), '', [exOf('深蹲', [st(90, 5)])])).stamps.length, 0);
  });

  t('PR：自重引体（没有重量这一项）8 → 12 次就是纪录；带正负的按 0 kg 记也一样', () => {
    const bw = { getActiveMetrics: () => ['reps'] };
    const r = pr([W('h', ago(7), '', [exOf('引体', [st(0, 8)])])], W('n', ago(0), '', [exOf('引体', [st(0, 12)])]), bw);
    assert.equal(r.stamps[0].kind, 'reps');
    assert.equal(r.stamps[0].unitLabel, '');
    const signed = { isSigned: () => true };
    const r2 = pr(
      [W('h', ago(7), '', [exOf('引体', [st(0, 8, { bodyweightMode: 'normal' })])])],
      W('n', ago(0), '', [exOf('引体', [st(0, 12, { bodyweightMode: 'normal' })])]),
      signed,
    );
    assert.equal(r2.stamps[0].kind, 'reps');
    assert.equal(r2.stamps[0].atKg, 0);
  });

  t('PR：辅助引体 −30×8 → −30×12 是次数纪录；少用辅助（−20×8）也算；别的馆的辅助量不拿来比', () => {
    const signed = { isSigned: () => true };
    const h = [W('h', ago(7), 'A', [exOf('辅助引体', [st(30, 8, { bodyweightMode: 'assisted' })])])];
    const r = pr(h, W('n', ago(0), 'A', [exOf('辅助引体', [st(30, 12, { bodyweightMode: 'assisted' })])]), signed);
    assert.equal(r.stamps[0].kind, 'reps');
    assert.equal(r.stamps[0].atKg, -30);
    assert.equal(pr(h, W('n', ago(0), 'A', [exOf('辅助引体', [st(20, 8, { bodyweightMode: 'assisted' })])]), signed).stamps[0].kind, 'reps');
    // B 馆第一次练辅助：A 馆的辅助量不能比 → 等于没有历史
    assert.equal(pr(h, W('n', ago(0), 'B', [exOf('辅助引体', [st(30, 12, { bodyweightMode: 'assisted' })])]), signed).stamps.length, 0);
    // 第一次挂上负重（之前只有辅助）就是最大重量纪录
    const w = pr(h, W('n', ago(0), 'A', [exOf('辅助引体', [st(5, 5, { bodyweightMode: 'weighted' })])]), signed);
    assert.equal(w.stamps[0].kind, 'weight');
  });

  t('PR：器械只在同一个馆里比 —— A 馆 80，B 馆 50 → 60 在 B 馆算纪录；历史纪录点同一口径', () => {
    const machine = { gymScoped: () => true };
    const ws = [
      W('a1', ago(30), 'A', [exOf('腿举', [st(80, 10)])]),
      W('b1', ago(20), 'B', [exOf('腿举', [st(50, 10)])]),
    ];
    // B 馆第一次：没有 B 馆的历史，不算
    assert.equal(pr([ws[0]], ws[1], machine).stamps.length, 0);
    const b2 = W('b2', ago(10), 'B', [exOf('腿举', [st(60, 10)])]);
    const r = pr(ws, b2, machine);
    assert.equal(r.stamps[0].kind, 'weight');
    assert.equal(r.stamps[0].prev, 50);
    // 历史里（Dashboard / 详情 / 特别关注）同一口径：b2 那一场有纪录点，b1 没有
    const lifts = L.buildLiftSummaries({
      workouts: [...ws, b2],
      stableIdOf: e => e.name,
      liftKey: e => e.name,
      resolveName: id,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
      gymScoped: () => true,
    });
    const pts = L.trendPoints(lifts[0].sessions, 'weight');
    assert.deepEqual(pts.map(p => [p.gym, p.pr]), [['A', false], ['B', false], ['B', true]]);
  });

  // 防 gap-2#5：改器材后不带正负了，组上还记着辅助号 —— 辅助 40 被当成 40 kg 比，出假 PB、1RM 和趋势反着走
  t('PR：不带正负的动作里，组上记着辅助的按 0 kg 比；负重照算', () => {
    const asst = kg => st(kg, 8, { bodyweightMode: 'assisted' });
    const ws = [
      W('h1', ago(30), '', [exOf('引体', [asst(40)])]),
      W('h2', ago(20), '', [exOf('引体', [asst(35)])]),
      W('h3', ago(10), '', [exOf('引体', [asst(30)])]),
    ];
    const today = W('n', ago(0), '', [exOf('引体', [asst(45)])]);
    assert.deepEqual(pr(ws, today, { isSigned: () => false }).stamps, []);
    const lifts = L.buildLiftSummaries({
      workouts: [...ws, today],
      stableIdOf: e => e.name,
      liftKey: e => e.name,
      resolveName: id,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
    });
    assert.equal(lifts[0].best.weight.value, 0);
    assert.equal(lifts[0].best.e1rm, null);
    assert.deepEqual(lifts[0].sessions.map(s => s.records), [[], [], [], []]);
    // 负重的组照样按它的重量比：负重 5×5 之后负重 10×5 是重量纪录 5 → 10
    const wt = kg => st(kg, 5, { bodyweightMode: 'weighted' });
    const withWt = [...ws, W('h4', ago(5), '', [exOf('引体', [wt(5)])])];
    const hit = pr(withWt, W('n2', ago(0), '', [exOf('引体', [wt(10)])]), { isSigned: () => false }).stamps[0];
    assert.deepEqual([hit?.kind, hit?.prev, hit?.next], ['weight', 5, 10]);
  });

  // 审查 G4：判定按馆，展示也得按馆 —— 否则 B 馆破的纪录点落在 A 馆 200 的纪录线下面
  t('按馆比的器械：A 馆 200、B 馆 120 → 130 —— B 馆视图的最好是 130、阶梯线不含 A 馆；列表取最近的馆；牌上带馆', () => {
    const ws = [
      W('a1', ago(40), 'A', [exOf('腿举', [st(200, 8)])]),
      W('u1', ago(30), '', [exOf('腿举', [st(90, 8)])]),
      W('b1', ago(20), 'B', [exOf('腿举', [st(120, 8)])]),
      W('b2', ago(10), 'B', [exOf('腿举', [st(130, 8)])]),
    ];
    const summaries = gymScoped => L.buildLiftSummaries({
      workouts: ws,
      stableIdOf: e => e.name,
      liftKey: e => e.name,
      resolveName: id,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
      gymScoped,
    })[0];
    const lift = summaries(() => true);
    // 最近练的馆在前；没标馆的旧训练也是一项，否则这些场次从视图里消失
    assert.deepEqual(L.gymChoices(lift), ['B', '', 'A']);
    const b = L.inGym(lift, 'B');
    assert.equal(b.best.weight.value, 130);
    assert.deepEqual(b.sessions.map(s => s.workoutId), ['b1', 'b2']);
    assert.deepEqual(L.trendPoints(b.sessions, 'weight').map(p => p.best), [120, 130]);
    assert.equal(L.inGym(lift, '').best.weight.value, 90);
    assert.equal(L.latestGymView(lift).best.weight.value, 130);
    // 跨馆比的动作不分馆
    const free = summaries(() => false);
    assert.deepEqual(L.gymChoices(free), []);
    assert.equal(L.latestGymView(free).best.weight.value, 200);
    const machine = { gymScoped: () => true };
    assert.equal(pr(ws.slice(0, 3), ws[3], machine).stamps[0].gym, 'B');
    assert.equal(pr(ws.slice(0, 3), ws[3]).stamps.length, 0, '跨馆比：130 没过 200');
  });

  // 审查 Gm0：逐场「最好一组」和纪录判定同一份组（递减 / 递增档也算）
  t('逐场最好一组含递增档；次数图只在全场最多次数真涨了才标 PR', () => {
    const build = workouts => L.buildLiftSummaries({
      workouts,
      stableIdOf: e => e.name,
      liftKey: e => e.name,
      resolveName: id,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
    })[0];
    const up = build([
      W('h', ago(9), '', [exOf('卧推', [st(100, 5)])]),
      W('n', ago(0), '', [exOf('卧推', [st(100, 5, { subSets: [{ id: 'x', weight: 105, reps: 2 }] })])]),
    ]);
    const n = up.sessions[1];
    assert.deepEqual(n.records.includes('weight'), true);
    assert.equal(n.top.kg, 105, '破纪录的是递增档，逐场行写的也得是它');
    assert.equal(up.best.weight.value, 105);
    // 历史 40×15、80×8，本场 80×9：是次数纪录，但全场最多次数（15）没涨 —— 次数图上不标
    const reps = build([
      W('h', ago(9), '', [exOf('深蹲', [st(40, 15), st(80, 8)])]),
      W('n', ago(0), '', [exOf('深蹲', [st(80, 9)])]),
    ]);
    assert.equal(reps.sessions[1].records.includes('reps'), true);
    assert.deepEqual(L.trendPoints(reps.sessions, 'reps').map(p => p.pr), [false, false]);
  });

  t('PR：自由重量跨馆比 —— A 馆 100，B 馆 95 不算、102.5 算；没历史不算；最多 2 枚牌', () => {
    const h = [W('a', ago(9), 'A', [exOf('卧推', [st(100, 5)])])];
    assert.equal(pr(h, W('n', ago(0), 'B', [exOf('卧推', [st(95, 5)])])).stamps.length, 0);
    assert.equal(pr(h, W('n', ago(0), 'B', [exOf('卧推', [st(102.5, 5)])])).stamps[0].kind, 'weight');
    assert.equal(pr([], W('n', ago(0), 'B', [exOf('卧推', [st(102.5, 5)])])).stamps.length, 0);
    const many = ['甲', '乙', '丙'];
    const hh = [W('h', ago(9), '', many.map(n => exOf(n, [st(50, 5)])))];
    const r = pr(hh, W('n', ago(0), '', many.map(n => exOf(n, [st(55, 5)]))));
    assert.equal(r.stamps.length, 1);
    assert.equal(r.extraCount, 2);
  });

  t('PR：底稿行不算；训练中的 PB 标指向破纪录的那一组（同一个 findRecords）', () => {
    const h = [W('h', ago(9), '', [exOf('卧推', [st(100, 5), st(120, 1, { ghost: true })])])];
    const rule = L.R.prRuleFor(['weight', 'reps'], false, false, []);
    const hist = L.R.prSetsOf(h[0].exercises[0], '', false);
    assert.equal(hist.length, 1, 'ghost row is not a fact');
    const cur = exOf('卧推', [st(95, 5), st(102.5, 3), st(105, 1, { ghost: true })]);
    const top = L.R.findRecords(rule, hist, L.R.prSetsOf(cur, '', false), '')[0];
    assert.equal(top.kind, 'weight');
    assert.equal(top.at, 1);
  });

  // 同一场里同一项目有几张卡（计划排两行、并入上一场、复制为今天）：按场合起来，不按卡（审查 C84 / gap-4#1）
  const C = (id, name, sets, extra = {}) => ({ id, name, category: 'STRENGTH', sets, ...extra });
  const multi = () => {
    const h = W('h', ago(9), '', [C('h1', '卧推', [st(100, 5)])]);
    const w1 = W('w1', ago(1), '', [C('a', '卧推', [st(105, 3)]), C('b', '卧推', [st(102.5, 5)]), C('c', '卧推', [st(20, 10)], { variantId: '哑铃' })]);
    return { h, w1 };
  };
  const buildMulti = workouts => L.buildLiftSummaries({
    workouts,
    stableIdOf: e => `${e.name}|${e.variantId ?? ''}`,
    liftKey: e => (e.variantId ? `${e.name}（${e.variantId}）` : e.name),
    resolveName: id,
    signedLoadOf: () => false,
    getActiveMetrics: () => ['weight', 'reps'],
  });

  t('按动作历史：同场同项目两张卡合成一场（场数、纪录点、PR 标按场）；别的做法不并进来；首场就排两行没有纪录', () => {
    // 防的错：C84 / gap-4#1 按卡算场 —— 「N 场」多算、同一天两个点、同场两行都标 PR、首场第二张卡拿第一张当历史「破纪录」
    const { h, w1 } = multi();
    const lifts = buildMulti([w1, h]);
    const bench = lifts.find(l => l.key === '卧推');
    assert.deepEqual(bench.sessions.map(s => [s.workoutId, s.exerciseIds, s.records[0] ?? null]), [['h', ['h1'], null], ['w1', ['a', 'b'], 'weight']]);
    assert.equal(bench.sessions[1].sets.length, 2);
    assert.deepEqual(bench.sessions[1].top, { kg: 105, reps: 3 });
    assert.deepEqual(L.trendPoints(bench.sessions, 'weight').map(p => p.pr), [false, true]);
    assert.deepEqual(lifts.find(l => l.key === '卧推（哑铃）').sessions.map(s => s.exerciseIds), [['c']]);
    const w0 = W('w0', ago(1), '', [C('a', '卧推', [st(100, 5), st(100, 5)]), C('b', '卧推', [st(105, 3)])]);
    const first = buildMulti([w0])[0];
    assert.equal(first.sessions.length, 1);
    assert.deepEqual(first.sessions[0].records, []);
    assert.equal(L.trendPoints(first.sessions, 'weight').some(p => p.pr), false);
  });

  t('刊末页：同一项目两张卡只出一枚牌，和按动作历史那场的纪录同一种', () => {
    // 防的错：C84 刊末页同一动作出两枚牌（105 一枚、102.5×5 的 1RM 又一枚）
    const { h, w1 } = multi();
    const r = pr([h], w1, { keyOf: e => (e.variantId ? `${e.name}（${e.variantId}）` : e.name) });
    assert.deepEqual(r.stamps.map(s => [s.exercise, s.kind, s.prev, s.next]), [['卧推', 'weight', 100, 105]]);
    assert.equal(r.extraCount, 0);
    assert.equal(r.stamps[0].kind, buildMulti([w1, h]).find(l => l.key === '卧推').sessions[1].records[0]);
  });

  t('训练中 PB 标：同一项目几张卡合起来只标一行（纪录在别的卡上就不标这张；并列标卡序在前的）', () => {
    // 防的错：C84 训练中两张卡各自和历史比，两张都亮 PB
    const pool = { rule: L.R.prRuleFor(['weight', 'reps'], false, false, []), history: [{ kg: 100, reps: 5, gym: '' }], gym: '' };
    const strip = c => L.R.prSetsOf(c, '', false).map(({ at: _a, ...x }) => x);
    const at = (own, before, after) => L.R.recordAtAmong(pool.rule, pool.history, L.R.prSetsOf(own, '', false), { before: before.flatMap(strip), after: after.flatMap(strip) }, '');
    const A = C('a', '卧推', [st(105, 3)]);
    const B = C('b', '卧推', [st(102.5, 5)]);
    assert.deepEqual([at(A, [], [B]), at(B, [A], [])], [0, -1]);
    const B2 = C('b', '卧推', [st(60, 10), st(107.5, 1)]);
    assert.deepEqual([at(A, [], [B2]), at(B2, [A], [])], [-1, 1]);
    const B3 = C('b', '卧推', [st(105, 3)]);
    assert.deepEqual([at(A, [], [B3]), at(B3, [A], [])], [0, -1]);
    assert.equal(L.R.recordAtAmong(pool.rule, pool.history, L.R.prSetsOf(B, '', false), undefined, ''), 0, 'no peers: as before');
  });

  t('PR：记次数的动作里次数为 0 的组不算举起来了（120×0 不落牌、不当「最重」、不压住之后的 105×5）；不记次数的负重平板照按重量比', () => {
    // 防的错：C81 有数就入册的 120×0 被判成最大重量纪录，列表 / 目标的「最重」写 120，之后真正的 105×5 反而不算；
    // 修过头：一律要求次数 > 0，「重量 + 时长」的负重平板（次数本来就是 0）从此不出纪录
    const h = [W('h', ago(9), '', [exOf('卧推', [st(100, 5)])])];
    const zero = W('z', ago(5), '', [exOf('卧推', [st(120, 0)])]);
    assert.equal(pr(h, zero).stamps.length, 0);
    const lift = L.buildLiftSummaries({
      workouts: [...h, zero], stableIdOf: e => e.name, liftKey: e => e.name, resolveName: id, signedLoadOf: () => false, getActiveMetrics: () => ['weight', 'reps'],
    })[0];
    assert.equal(lift.best.weight.value, 100);
    assert.equal(lift.sessions[1].top, null);
    const r = pr([...h, zero], W('n', ago(0), '', [exOf('卧推', [st(105, 5)])]));
    assert.deepEqual([r.stamps[0]?.kind, r.stamps[0]?.prev], ['weight', 100]);
    const plank = { getActiveMetrics: () => ['weight', 'duration'] };
    const p = pr([W('h', ago(9), '', [exOf('负重平板', [st(30, 0, { duration: 60 })])])], W('n', ago(0), '', [exOf('负重平板', [st(35, 0, { duration: 60 })])]), plank);
    assert.equal(p.stamps[0]?.kind, 'weight');
  });

  t('刊末页「比上次」：记次数的动作不拿次数为 0 的组当这场最好的一组', () => {
    // 防的错：C81 在「比上次」里重现 —— 本场 [120×0, 100×6] 写成「120×0 比上次 100×5」
    const last = exOf('卧推', [st(100, 5)]);
    const got = L.vsLastSession([exOf('卧推', [st(120, 0), st(100, 6)])], {
      keyOf: e => e.name, findLast: () => ({ ex: last, workout: { id: 'w0', date: '', exercises: [] } }),
      ruleOf: () => L.R.prRuleFor(['weight', 'reps'], false, false, []), gym: '',
    });
    assert.deepEqual(got[0].now, { kg: 100, reps: 6 });
  });

  t('PR：kg、lb 各打一位小数，跨单位手打同一个重量不算纪录；单边加一片 0.25 lb 小片照算', () => {
    // 防的错：C83 容差 0.01 kg 比一位小数的换算差小 —— 换个单位把上次的重量原样打一遍，就落最大重量 / 单组容量的牌；
    // 修过头：容差放到挡掉真实的最小加重
    const rule = L.R.prRuleFor(['weight', 'reps'], false, false, []);
    const P = (kg, reps) => ({ kg, reps, gym: '' });
    const kinds = (h, c) => L.R.findRecords(rule, h, c, '').map(x => x.kind);
    assert.deepEqual(kinds([P(100, 5)], [P(220.5 / K, 5)]), []);
    assert.deepEqual(kinds([P(225 / K, 10)], [P(102.06, 10)]), []);
    assert.deepEqual(kinds([P(225 / K, 5)], [P(102.1, 5)]), []);
    assert.deepEqual(kinds([P(102.0, 5)], [P(225 / K, 5)]), []);
    assert.equal(kinds([P(260, 1)], [P(262.5, 1)])[0], 'weight');
    assert.equal(kinds([P(10, 10)], [P(10 + 0.25 / K, 10)])[0], 'weight');
  });

  const sumOf = (workouts, metrics) =>
    L.buildLiftSummaries({ workouts, stableIdOf: e => e.name, liftKey: e => e.name, resolveName: id, signedLoadOf: () => false, getActiveMetrics: () => metrics })[0];

  t('PR：平板支撑（只记时长）60 → 90 秒落「最长」牌、历史点同一结论；以前没记过时长不算', () => {
    // 防的错：C85 只记时长的动作刊末页永远不落牌、训练中不标 PB，历史图上却标着 PR
    const plank = { getActiveMetrics: () => ['duration'] };
    const h = [W('h', ago(9), '', [exOf('平板支撑', [st(0, 0, { duration: 60 })])])];
    const n = W('n', ago(0), '', [exOf('平板支撑', [st(0, 0, { duration: 90 })])]);
    const r = pr(h, n, plank);
    assert.deepEqual([r.stamps[0]?.kind, r.stamps[0]?.prev, r.stamps[0]?.next, r.stamps[0]?.unitLabel], ['duration', 60, 90, '']);
    assert.deepEqual(L.trendPoints(sumOf([...h, n], ['duration']).sessions, 'duration').map(p => p.pr), [false, true]);
    assert.equal(pr([W('h', ago(9), '', [exOf('平板支撑', [st(0, 0, { duration: 0 })])])], n, plank).stamps.length, 0);
  });

  t('自建记录项按方向比：越小越好取最小、纪录线往下走；只记录不比的没有最好、不标纪录', () => {
    // 防的错：自建项一律按越大越好 —— 配速、心率这类数变大了反倒标 PR、「最佳」卡写着最差的一次
    const M = ['custom_配速'];
    L.AP.writeAppPrefs({ metricDefs: { custom_配速: { dir: 'down' } } }, 1);
    const run = (wid, d, ...vs) => W(wid, ago(d), '', [exOf('跑步', vs.map(v => st(0, 0, { custom_配速: v })), { category: 'CARDIO' })]);
    const lift = sumOf([run('a', 30, 6, 5.8), run('b', 20, 5.5), run('c', 10, 5.9)], M);
    const k = 'custom_配速';
    assert.deepEqual(lift.sessions.map(s => L.sessionMetric(s, k, 'down')), [5.8, 5.5, 5.9], '一场里取最小的那组');
    assert.deepEqual(lift.sessions.map(s => L.sessionMetric(s, k, 'up')), [6, 5.5, 5.9]);
    const down = L.trendPoints(lift.sessions, k, 'down');
    assert.deepEqual(down.map(p => [p.best, p.pr]), [[5.8, false], [5.5, true], [5.5, false]]);
    assert.deepEqual(L.trendPoints(lift.sessions, k, 'up').map(p => [p.best, p.pr]), [[6, false], [6, false], [6, false]]);
    assert.deepEqual(L.trendPoints(lift.sessions, k, 'none').map(p => p.pr), [false, false, false]);
    assert.equal(L.metricBest(lift.sessions, k, 'down').v, 5.5);
    assert.equal(L.metricBest(lift.sessions, k, 'up').v, 6);
    assert.equal(L.metricBest(lift.sessions, k, 'none'), null);
    assert.deepEqual([L.hasBest(lift, k, 'down'), L.hasBest(lift, k, 'none')], [true, false]);
    L.AP.writeAppPrefs(undefined, 0);
  });

  const withDef = (dir, fn) => {
    L.AP.writeAppPrefs({ metricDefs: { custom_用时: { dir, unit: '秒' } } }, 1);
    try {
      fn();
    } finally {
      L.AP.writeAppPrefs(undefined, 0);
    }
  };
  const timed = (wid, d, ...vs) => W(wid, ago(d), '', [exOf('腿屈伸', vs.map(v => st(0, 0, { custom_用时: v })))]);
  const UT = { getActiveMetrics: () => ['custom_用时'] };

  t('PR：只开自建项的动作按方向判 —— 越小越好 30 → 26 → 22 后两场落牌、32 不落；只记录不比的不判；记 0 算有值、没记不算', () => {
    // 防的错：J-03 详情按方向标 PR，组行 / 刊末页 / 热力图都不认；越小越好的项把「没记」当 0 就永远是纪录
    withDef('down', () => {
      const a = timed('a', 30, 30), b = timed('b', 20, 26), c = timed('c', 10, 22);
      const hit = pr([a], b, UT).stamps[0];
      assert.deepEqual([hit?.kind, hit?.prev, hit?.next, hit?.unitLabel], ['custom_用时', 30, 26, '']);
      assert.equal(pr([a, b], c, UT).stamps[0]?.kind, 'custom_用时');
      assert.equal(pr([a, b], timed('c', 10, 32), UT).stamps.length, 0);
      assert.deepEqual(sumOf([a, b, c], ['custom_用时']).sessions.map(s => s.records), [[], ['custom_用时'], ['custom_用时']]);
      assert.equal(pr([a], timed('z', 5, 0), UT).stamps[0]?.next, 0, '记了 0');
      assert.equal(pr([a], W('n', ago(5), '', [exOf('腿屈伸', [st(0, 8)])]), UT).stamps.length, 0, '没记这一项');
      assert.equal(L.stampsInUnit([hit], 'lbs')[0].next, 26, '不是重量，不换算');
      assert.equal(L.R.recordAtAmong(L.R.prRuleFor(['custom_用时'], false, false, []), L.R.prSetsOf(a.exercises[0], '', false), L.R.prSetsOf(b.exercises[0], '', false), undefined, ''), 0, '训练中组行');
      const vs = L.vsLastSession(c.exercises, {
        keyOf: e => e.name, findLast: () => ({ ex: b.exercises[0], workout: b }),
        ruleOf: () => L.R.prRuleFor(['custom_用时'], false, false, []), gym: '',
      });
      assert.equal(vs.length, 1, '刊末页「比上次」列得出来');
      assert.equal(L.LDS.metricsTail(vs[0].now, ['custom_用时'], 'kg', 'cn'), '用时 22 秒');
      assert.equal(L.LDS.recordLabel('custom_用时', 'cn'), '用时');
    });
    withDef('up', () => {
      assert.equal(pr([timed('a', 30, 30)], timed('b', 20, 32), UT).stamps[0]?.kind, 'custom_用时');
      assert.equal(pr([timed('a', 30, 30)], timed('b', 20, 26), UT).stamps.length, 0);
    });
    withDef('none', () => {
      assert.equal(pr([timed('a', 30, 30)], timed('b', 20, 26), UT).stamps.length, 0);
      assert.equal(pr([timed('a', 30, 30)], timed('b', 20, 36), UT).stamps.length, 0);
    });
  });

  t('特别关注：自建项按方向出最好成绩；只记录不比的写最近一次、不报破纪录', () => {
    // 防的错：J-01 越小越好的项把最差的一次当「最好成绩」，还报「刚破纪录」
    const ws = [timed('a', 30, 30), timed('b', 20, 26), timed('c', 10, 32)];
    withDef('down', () => {
      const f = L.featuredStats(sumOf(ws, ['custom_用时']), 'custom_用时');
      assert.deepEqual([f.best, f.first, f.prCount], [26, 30, 1]);
    });
    withDef('none', () => {
      const f = L.featuredStats(sumOf(ws, ['custom_用时']), 'custom_用时');
      assert.deepEqual([f.best, f.first, f.prCount, f.lastPrTs], [32, 32, 0, null]);
    });
  });

  t('PR：距离、速度按显示精度比 —— mi 下原样重打的换算零头不算纪录，km 下 5.0 → 5.1 仍算', () => {
    // 防的错：M-01 mi 显示下把 3.11 原样打一遍，库里的 km 从 5 变 5.00506，落「3.11 → 3.11 最远 mi」的牌
    const M = ['duration', 'distance'];
    const run = (km, d) => W(`r${d}`, ago(d), '', [exOf('跑步机', [st(0, 0, { distance: km, duration: 1800 })], { category: 'CARDIO' })]);
    const kinds = (a, b) => pr([run(a, 9)], run(b, 0), { getActiveMetrics: () => M }).stamps.map(s => s.kind);
    L.AP.writeAppPrefs({ distUnit: 'mi' }, 1);
    try {
      const back = L.distFromDisplay('distance', 3.11);
      assert.ok(back > 5.005);
      assert.deepEqual(kinds(5, back), []);
      assert.deepEqual(kinds(5, L.distFromDisplay('distance', 3.12)), ['distance']);
    } finally {
      L.AP.writeAppPrefs(undefined, 0);
    }
    assert.deepEqual(kinds(5, 5.1), ['distance']);
  });

  t('特别关注：并回 / 并入之后两个键指到同一个动作，只剩一张卡', () => {
    // 防的错：J-05 同一个动作两张一模一样的卡，白占一个名额
    const lifts = [{ stableId: 'sq|', ids: ['sq|'] }, { stableId: 'bp|', ids: ['bp|'] }];
    const canon = k => (k === 'sq|v_pause' ? 'sq|' : k);
    assert.deepEqual(L.featuredIds(lifts, canon, ['sq|', 'bp|', 'sq|v_pause']), ['sq|', 'bp|']);
  });

  t('PR：跑步机定 5 km 越跑越快落「最快」、定 30 分钟跑更远落「最远」；跑慢了、跑短了不算，时长变长不再标纪录', () => {
    // 防的错：gap-5#4 有氧只按「越大越好」比 —— 定距离越跑越快永远不算进步，跑慢了（时长变长）反倒在历史图上标 PR；
    // 详情图默认看时长 / 距离，进步看不出来
    const M = ['duration', 'distance'];
    const cardio = { getActiveMetrics: () => M };
    const run = (wid, d, km, min) => W(wid, ago(d), '', [exOf('跑步机', [st(0, 0, { distance: km, duration: min * 60 })], { category: 'CARDIO' })]);
    const ws = [run('a', 40, 5, 30), run('b', 30, 5, 28), run('c', 20, 5, 26), run('d', 10, 5, 32)];
    assert.equal(pr(ws.slice(0, 2), ws[2], cardio).stamps[0]?.kind, 'speed');
    assert.equal(pr(ws.slice(0, 3), ws[3], cardio).stamps.length, 0);
    const lift = sumOf(ws, M);
    assert.deepEqual(L.chartMetricsFor(lift, M), ['speed', 'duration', 'distance']);
    assert.deepEqual(L.chartMetricsFor(lift, ['duration', 'distance', 'speed']), ['speed', 'duration', 'distance'], '记了速度也排第一');
    assert.deepEqual(L.trendPoints(lift.sessions, 'speed').map(p => p.pr), [false, true, true, false]);
    assert.deepEqual(L.trendPoints(lift.sessions, 'duration').map(p => p.pr), [false, false, false, false]);
    assert.equal(L.featuredStats(lift, 'speed').prCount, 2);
    assert.deepEqual([L.hasBest(lift, 'duration'), L.hasBest(lift, 'speed'), L.hasBest(sumOf(ws, ['duration']), 'duration')], [false, true, true]);
    assert.equal(pr([run('a', 9, 5, 30)], run('n', 0, 5.5, 30), cardio).stamps[0]?.kind, 'distance');
    assert.equal(pr([run('a', 9, 5, 30)], run('n', 0, 3, 20), cardio).stamps.length, 0);
    assert.equal(pr([run('a', 9, 0, 30)], run('n', 0, 5, 30), cardio).stamps.length, 0, '以前没记距离');
  });

  t('PR：椭圆机（有氧默认记时长 + 距离）从没填过距离：按时长比，图、纪录卡、特别关注照常有；填过距离才改看均速', () => {
    // 防的错：D5 审查 —— 只看记录项配置就派生均速、把时长踢出纪录，只记时长的有氧（椭圆机、划船机）
    // 详情图空白、纪录卡一张没有、列表大数「—」、特别关注卡被滤掉，从此不会有任何纪录
    const M = ['duration', 'distance'];
    const ell = (wid, d, min, km = 0) => W(wid, ago(d), '', [exOf('椭圆机', [st(0, 0, { duration: min * 60, distance: km })], { category: 'CARDIO' })]);
    const ws = [ell('a', 30, 20), ell('b', 20, 25), ell('c', 10, 30)];
    const lift = sumOf(ws, M);
    assert.deepEqual(L.chartMetricsFor(lift, M), ['duration', 'distance']);
    assert.equal(L.hasBest(lift, 'duration'), true);
    assert.deepEqual(L.trendPoints(lift.sessions, 'duration').map(p => p.pr), [false, true, true]);
    assert.equal(L.featuredStats(lift, 'duration')?.prCount, 2);
    assert.equal(pr(ws.slice(0, 2), ws[2], { getActiveMetrics: () => M }).stamps[0]?.kind, 'duration');
    const sets = ws.flatMap(w => w.exercises.flatMap(e => L.R.prSetsOf(e, '', false)));
    assert.deepEqual(L.R.prRuleFor(M, false, false, sets).cardio, ['duration']);
    // 有一场填了距离：按记了距离的动作看（均速排第一，时长不再算纪录）
    const withKm = [...ws, ell('d', 5, 30, 4)];
    assert.equal(L.chartMetricsFor(sumOf(withKm, M), M)[0], 'speed');
    assert.equal(L.hasBest(sumOf(withKm, M), 'duration'), false);
  });

  t('刊末页「比上次」：有氧按距离挑这场最好的一组，带上时长、距离，写成「30:00 5 km」', () => {
    // 防的错：C85 跑步机的组重量、次数都是 0，「比上次」挑不出组，整行不列
    const M = ['duration', 'distance'];
    const last = exOf('跑步机', [st(0, 0, { distance: 5, duration: 1800 })]);
    const got = L.vsLastSession([exOf('跑步机', [st(0, 0, { distance: 3, duration: 1200 }), st(0, 0, { distance: 5, duration: 1680 })])], {
      keyOf: e => e.name, findLast: () => ({ ex: last, workout: { id: 'w0', date: '', exercises: [] } }),
      ruleOf: () => L.R.prRuleFor(M, false, false, L.R.prSetsOf(last, '', false)), gym: '',
    });
    assert.deepEqual(got[0].now, { kg: 0, reps: 0, duration: 1680, distance: 5, speed: (5 * 3600) / 1680 });
    assert.equal(L.LDS.metricsTail(got[0].last, M, 'kg', 'cn'), '30:00 5 km');
  });
}

// ── 指标的写法（审查 gap-5#9 / C83 / gap-5#6）────────────────────────
t('显示：距离 / 速度留两位小数、重量仍一位；按写出来的精度取整再算增量，不出「+0 lbs」', () => {
  // 防的错：gap-5#9 0.05 km 写成 0.1、0.025 写成 0、1.25 写成 1.3；C83 特别关注 lbs 下 100.0172 比起步 100 写「+0 lbs」
  const F = (m, v) => L.LDS.formatMetric(m, v, 'kg');
  assert.deepEqual([F('distance', 0.05), F('distance', 0.025), F('distance', 1.25), F('speed', 11.538), F('weight', 1.25)], ['0.05', '0.03', '1.25', '11.54', '1.3']);
  const R = L.roundShown;
  assert.equal(R('weight', 100.0172) - R('weight', 100), 0);
  assert.equal(R('weight', 102.5) - R('weight', 100), 2.5);
  assert.equal(R('duration', 89.6), 90);
});

t('卡头「上次」：只写记录项里有的 —— 有氧写「30:00 5 km」不写 0×0，重量 + 时长不出 ×0', () => {
  // 防的错：gap-5#6 ExerciseCard / AlternatingCard 固定拼「重量×次数」，跑步机的上次写成「0×0 kg」
  const line = (load, set, metrics) => L.LDS.lastSetLine(load, set, metrics, 'kg', 'cn');
  assert.equal(line('0', { id: 'a', duration: 1800, distance: 5 }, ['duration', 'distance']), '30:00 5 km');
  assert.equal(line('100', { id: 'b', weight: 100, reps: 5 }, ['weight', 'reps']), '100×5');
  assert.equal(line('30', { id: 'c', weight: 30, duration: 60 }, ['weight', 'duration']), '30 1:00');
});

// 防 J-10：记录项里没开「重量」、只记次数的动作，刊末页比上次写「0×16」、卡头眉批写「×16」
t('只记次数的动作（没开重量）：刊末页 / 选动作弹层写「16 次」、卡头眉批写「16、14」，不出「0×」和孤零零的「×」', () => {
  const set = (id, reps) => ({ id, reps });
  const only = ['reps'];
  const b = L.bestSetIn([{ id: 'e', name: '卷腹', sets: [set('a', 16), set('b', 14)] }], false, only);
  assert.equal(L.LDS.bestSetText(b, only, 'kg', false, true, 'cn'), '16 次');
  assert.equal(L.LDS.bestSetText(b, only, 'kg', false, false, 'en'), '16 reps');
  assert.equal(L.LDS.formatSet({ kg: 0, reps: 16 }, 'kg', false, true, false), '16 次');
  assert.equal(L.LDS.formatSet({ kg: 0, reps: 0 }, 'kg', false, true, false), '', '次数也没记就什么都不写');
  assert.equal(L.LDS.formatSet({ kg: 0, reps: 16 }, 'kg', true, true, false), '16 次', '带号的自重动作关掉重量：不写「自重×16」');
  const line = s => L.LDS.lastSetLine('0', s, only, 'kg', 'cn');
  assert.deepEqual([line(set('a', 16)), line(set('b', 14))], ['16', '14']);
  assert.equal(L.LDS.lastSetLine('100', { id: 'c', weight: 100, reps: 5 }, ['weight', 'reps'], 'kg', 'cn'), '100×5', '重量 + 次数照旧');
  assert.equal(L.LDS.formatSet({ kg: 100, reps: 5 }, 'kg', false, true), '100×5', '默认照旧');
});

// 防 J-14：时间线副行拿热身卡顶掉正式动作 —— 热身区的卡排在前面，「练了啥」全是热身
t('时间线副行：跳过热身、同名只写一次、取正式区前三个；整场只有热身才列热身', () => {
  const ex = (name, warm) => ({ id: name + (warm ? 'w' : ''), name, ...(warm ? { warm: true } : {}), sets: [] });
  const keyOf = e => e.name;
  const w = (...xs) => ({ exercises: xs });
  assert.deepEqual(L.timelineHeadNames(w(ex('划船', true), ex('卧推'), ex('深蹲'), ex('卧推'), ex('硬拉'), ex('推举')), keyOf), ['卧推', '深蹲', '硬拉']);
  assert.deepEqual(L.timelineHeadNames(w(ex('划船', true), ex('开合跳', true), ex('划船', true)), keyOf), ['划船', '开合跳'], '只有热身：列热身并去重');
  assert.deepEqual(L.timelineHeadNames(w(), keyOf), []);
});

// 防真机测试：选动作弹层每行的「上次」写最重那组的重量 × 次数，只记时长的平板支撑写成「上次 自重」
t('选动作弹层的「上次」：挑法、写法同刊末页 —— 平板写撑得最久的「1:30」，有氧「30:00 5 km」，力量照旧最重一组「100×5」', () => {
  const ex = sets => ({ id: 'e', name: 'x', sets: sets.map((s, i) => ({ id: `s${i}`, ...s })) });
  const line = (cards, signed, metrics) => {
    const b = L.bestSetIn(cards, signed, metrics);
    return b && L.LDS.bestSetText(b, metrics, 'kg', signed, true, 'cn');
  };
  assert.equal(line([ex([{ duration: 60 }, { duration: 90 }, { duration: 75 }])], true, ['duration']), '1:30');
  assert.equal(line([ex([{ duration: 1500, distance: 4 }, { duration: 1800, distance: 5 }])], false, ['duration', 'distance']), '30:00 5 km');
  assert.equal(line([ex([{ weight: 90, reps: 8 }]), ex([{ weight: 100, reps: 3 }, { weight: 100, reps: 5 }])], false, ['weight', 'reps']), '100×5');
  assert.equal(line([ex([{ weight: 30, duration: 60 }, { weight: 20, duration: 90 }])], false, ['weight', 'duration']), '30 1:00');
});

// 防 M-06：内置部位改名后填回默认名，覆盖还留着 —— 「胸」改成「胸部」再改回「胸」，英文界面还是写「胸」
t('内置标签改名：改成别的名字两种语言共用；改回当前语言的默认名＝删掉这条覆盖；别的 id 的覆盖不动；自建标签没有默认名', () => {
  assert.equal(L.TR.systemTagName('chestUpper', 'cn'), '上胸');
  assert.equal(L.TR.systemTagName('CHESTUPPER', 'en'), 'Upper', 'id 不分大小写，按语言取');
  assert.equal(L.TR.systemTagName('ct_123', 'cn'), undefined);
  const other = { chestLower: '胸下沿' };
  const renamed = L.TR.nextTagOverrides(other, 'chestUpper', '上胸部', '上胸');
  assert.deepEqual(renamed, { chestLower: '胸下沿', chestUpper: '上胸部' });
  assert.deepEqual(L.TR.nextTagOverrides(renamed, 'chestUpper', '上胸', '上胸'), { chestLower: '胸下沿' }, '填回默认名：覆盖删掉');
  assert.deepEqual(L.TR.nextTagOverrides({}, 'ct_1', '自建', undefined), { ct_1: '自建' });
  assert.equal(Object.keys(renamed).length, 2, '没改原对象');
});

// 防 I-09：目标的自动名按建时的语言存死 —— 英文界面里「体重」被当成自己起的名字、换类别时标题不跟着换
t('目标自动名：旧目标里任一语言的自动名读成「没起过名」，显示按当前语言；自己起的名、力量目标的名字不动', () => {
  const goal = (type, title) => ({ id: 'g', userId: 'u', type, title, targetValue: 70, unit: type === 'weight' ? 'kg' : type === 'frequency' ? 'times/week' : 'kg', startDate: ago(5), createdAt: ago(5), updatedAt: ago(5) });
  assert.equal(L.G.migrateGoal(goal('weight', '体重')).title, '');
  assert.equal(L.G.migrateGoal(goal('weight', 'Body weight')).title, '');
  assert.equal(L.G.migrateGoal(goal('frequency', '每周训练')).title, '');
  assert.equal(L.G.migrateGoal(goal('weight', '减到 70')).title, '减到 70');
  assert.equal(L.G.migrateGoal(goal('weight', '每周训练')).title, '每周训练', '别的类别的自动名不算');
  assert.equal(L.G.migrateGoal(goal('strength', '体重')).title, '体重', '力量目标的名字是动作名，不碰');
  const auto = L.G.migrateGoal(goal('weight', '体重'));
  assert.equal(L.G.goalTitleOf(auto, 'en'), 'Body weight');
  assert.equal(L.G.goalTitleOf(auto, 'cn'), '体重');
  assert.equal(L.G.goalTitleOf(goal('weight', '减到 70'), 'en'), '减到 70');
  assert.equal(L.G.goalTitleOf(goal('measure', ''), 'en'), '', '身体指标没有语言相关的自动名');
  assert.equal(L.G.isLangAutoTitle('weight', 'Body weight'), true);
  assert.equal(L.G.isLangAutoTitle('weight', ''), false);
});

// ── 目标：迁移、现算、达成、排序（2026-12-07 改造）──────────────────────────
// 防：旧形状的目标读进来算错单位；旧版设备把新形状的行写回来之后再换算一次，目标值静默变小
t('目标迁移：lbs 的目标值换成 kg 并改标记，再迁一次不动；旧字段剥掉、绑定搬到 lift；已是新形状的原样返回同一个对象', () => {
  const old = {
    id: 'g', userId: 'u', type: 'strength', category: 'strength', title: '', label: ' 卧推 225 ', targetValue: 225, currentValue: 0, unit: 'lbs',
    startDate: ago(30), dataSource: 'auto', autoUpdateRule: { sourceType: 'workouts', calculation: 'max', exerciseName: 'S|' }, createdAt: ago(30), updatedAt: ago(3),
  };
  const a = L.G.migrateGoal(old);
  assert.equal(a.unit, 'kg');
  assert.ok(Math.abs(a.targetValue * 2.20462 - 225) < 1e-9);
  assert.equal(a.title, '卧推 225');
  assert.equal(a.lift, 'S|');
  assert.equal(a.metric, 'weight');
  assert.equal(a.updatedAt, ago(3), '迁移不抬 updatedAt：否则会盖掉另一台的编辑');
  for (const k of ['label', 'category', 'dataSource', 'currentValue', 'autoUpdateRule']) assert.ok(!(k in a), k);
  assert.equal(L.G.migrateGoal(a), a, '幂等，且返回同一个对象（同步的「没变」快路径靠它）');
  // 旧版设备编辑后回写：新字段都在，又带回了旧字段；unit 仍是 kg → 不再换算
  const back = L.G.migrateGoal({ ...a, category: 'strength', dataSource: 'auto', label: a.title, currentValue: 0 });
  assert.equal(back.targetValue, a.targetValue);
  assert.ok(!('category' in back));
});
t('目标迁移：体重目标留下的 times/week 落成 kg；频次写 times/week；比次数的力量目标不换算；残留旧类型不动类型；坏的目标值置 0；没有 startDate 取 createdAt', () => {
  const base = { id: 'g', userId: 'u', title: 'x', targetValue: 75, createdAt: ago(9), updatedAt: ago(2) };
  assert.equal(L.G.migrateGoal({ ...base, type: 'weight', unit: 'times/week', startDate: ago(9) }).unit, 'kg');
  assert.equal(L.G.migrateGoal({ ...base, type: 'frequency', unit: 'kg', startDate: ago(9) }).unit, 'times/week');
  const reps = L.G.migrateGoal({ ...base, type: 'strength', lift: 'P|', metric: 'reps', unit: 'lbs', targetValue: 15, startDate: ago(9) });
  assert.equal(reps.targetValue, 15);
  assert.equal(reps.unit, 'reps');
  const m = L.G.migrateGoal({ ...base, type: 'measure', measure: { name: '腰围', unit: 'cm' }, unit: 'kg', startDate: ago(9) });
  assert.equal(m.unit, 'cm');
  assert.equal(L.G.migrateGoal({ ...base, type: 'custom', unit: 'km', startDate: ago(9) }).type, 'custom');
  assert.equal(L.G.migrateGoal({ ...base, type: 'weight', unit: 'kg', targetValue: NaN, startDate: ago(9) }).targetValue, 0);
  assert.equal(L.G.migrateGoal({ ...base, type: 'weight', unit: 'kg' }).startDate, ago(9));
});
// 防：编辑一个没动过的目标，按显示单位取整后的数存回去，目标值一点点漂
t('目标值换算：100 lb 存成 kg 再显示回来还是 100；没改过的显示值存回原来的 kg', () => {
  const kg = L.G.targetFromShown(100, 'lbs');
  assert.equal(L.LDS.trimNum(kg * 2.20462, 2), '100');
  assert.equal(L.G.targetFromShown(135.03, 'lbs', 61.25), 61.25, '61.25 kg 在 lb 下显示 135.03，原样保存不漂');
  assert.ok(Math.abs(L.G.targetFromShown(140, 'lbs', 61.25) * 2.20462 - 140) < 1e-9);
  assert.equal(L.G.targetFromShown(45.36, 'kg', kg), kg);
  assert.equal(L.G.targetFromShown(50, 'kg', kg), 50);
});
t('目标进度：体重 80 → 75 刚建是 0、到 77.5 是一半、过了封顶；增重同理；起点不明、起点就是目标不画', () => {
  assert.equal(L.G.goalProgress(80, 80, 75), 0);
  assert.equal(L.G.goalProgress(77.5, 80, 75), 0.5);
  assert.equal(L.G.goalProgress(74, 80, 75), 1);
  assert.equal(L.G.goalProgress(82, 80, 75), 0, '反方向不出负数');
  assert.equal(L.G.goalProgress(110, 100, 120), 0.5);
  assert.equal(L.G.goalProgress(-15, -30, 0), 0.5, '辅助 −30 → 自重');
  assert.equal(L.G.goalProgress(80, null, 75), null);
  assert.equal(L.G.goalProgress(75, 75, 75), null);
});
// 防：力量目标的条和旁边的「102 / 120」对不上（从起点算刚建是空的）；往下走的、数轴过 0 的改成从 0 算后一建就满 / 除以 0
t('进度条从哪算起：力量从 0，带号的重量、体重、身体指标从起点', () => {
  assert.equal(L.G.progressBase({ type: 'strength', metric: 'weight' }, 102, false), 0);
  assert.equal(L.G.progressBase({ type: 'strength', metric: 'reps' }, 8, true), 0);
  assert.equal(L.G.progressBase({ type: 'strength', metric: 'weight' }, -30, true), -30);
  assert.equal(L.G.progressBase({ type: 'weight' }, 85.7, false), 85.7);
  assert.equal(L.G.progressBase({ type: 'measure' }, null, false), null);
  assert.equal(L.G.goalProgress(102, L.G.progressBase({ type: 'strength', metric: 'weight' }, 102, false), 120), 0.85);
});

/** 手搭的按动作汇总：[几天前, kg, 次数, 馆] */
const goalLift = (rows, over = {}) => {
  const sessions = rows
    .map(([d, kg, reps, gym]) => ({
      ts: new Date(ago(d)).getTime(), date: ago(d), gym, sets: [],
      top: { kg, reps }, mostReps: { kg, reps }, e1rm: over.signed ? null : { kg, reps, value: kg * (1 + reps / 30) },
    }))
    .sort((a, b) => a.ts - b.ts);
  const best = pick => sessions.reduce((b, s) => (pick(s) != null && (!b || pick(s) > b.value) ? { value: pick(s), ts: s.ts } : b), null);
  return {
    key: '动作', stableId: 'S|', ids: ['S|'], baseName: '动作', signed: false, machine: false, loaded: true, rule: { tracksWeight: true, cardio: [] },
    sessions, lastTs: sessions[sessions.length - 1].ts,
    best: { weight: best(s => s.top.kg), e1rm: over.signed ? null : best(s => s.e1rm.value), reps: best(s => s.mostReps.reps) },
    ...over,
  };
};
const goalOf = over => ({ id: 'g', userId: 'u', type: 'strength', title: 'x', targetValue: 100, unit: 'kg', startDate: ago(10), createdAt: ago(10), updatedAt: ago(10), lift: 'S|', metric: 'weight', ...over });
const viewOf = (g, data = {}) => L.G.goalView(g, { lifts: [], workouts: [], weightEntries: [], measurements: [], canonical: k => k, inLibrary: () => false, signedUnlogged: () => false, metricsOf: () => ['weight', 'reps'], now: new Date(NOW), ...data });

// 同一个 225 lb 手记、旧版导入两种换算差 1e-4 kg：旧判据 1e-6 把练到的目标判成没到
t('目标达成：重量差在换算误差里（不到 1 克）算到了，差 0.01 kg 不算', () => {
  const at = v => viewOf({ id: 'g', type: 'weight', title: 'x', targetValue: 225 / 2.20462, unit: 'kg', startDate: ago(10) }, { weightEntries: [{ id: 'a', date: ago(20), weight: 90 }, { id: 'b', date: ago(1), weight: v }] }).done;
  assert.equal(at(225 * 0.45359237), true);
  assert.equal(at(225 / 2.20462 - 0.01), false);
});

// 目标表单的「现在」原来取这一项最新一条、单位不同就空着，目标卡取同单位的最新一条
t('目标表单的「现在」和目标卡一致：最近一条换了单位时，取绑着的那个单位的最新一条', () => {
  const m = (id, d, value, unit, name = '腰围') => ({ id, name, value, unit, date: ago(d) });
  const measurements = [m('b', 5, 80, 'CM'), m('a', 9, 82, 'cm'), m('c', 1, 31, 'in')];
  const measure = { name: '腰围', unit: 'cm' };
  const card = viewOf({ id: 'g', type: 'measure', title: 'x', targetValue: 75, unit: 'cm', startDate: ago(10), measure }, { measurements });
  assert.equal(card.current, 80);
  assert.equal(L.G.latestMeasure(measurements, measure), 80);
  assert.equal(L.G.latestMeasure(measurements, { name: '臀围', unit: 'cm' }), undefined);
});

t('身体记录不能记到将来：晚于今天的按今天，今天和以前的原样', () => {
  const now = new Date(2026, 10, 20, 9);
  assert.deepEqual(['2026-11-21', '2026-11-20', '2026-11-02'].map(d => L.ML.notAfterToday(d, now)), ['2026-11-20', '2026-11-20', '2026-11-02']);
});

t('力量目标：最重一组 / 估算 1RM / 最多次数各取各的；起点是建目标那一刻之前的最好', () => {
  const lifts = [goalLift([[20, 80, 5], [5, 90, 3], [2, 85, 8]])];
  const w = viewOf(goalOf({}), { lifts });
  assert.equal(w.current, 90);
  assert.equal(w.start, 80);
  assert.equal(w.gym, undefined, '跨馆比的动作不写馆名');
  const e = viewOf(goalOf({ metric: 'e1rm' }), { lifts });
  assert.equal(e.current, 85 * (1 + 8 / 30));
  assert.equal(e.start, 80 * (1 + 5 / 30));
  const r = viewOf(goalOf({ metric: 'reps', targetValue: 10, unit: 'reps' }), { lifts });
  assert.equal(r.current, 8);
  assert.equal(r.start, 5);
});
// 防：建目标后换了馆，新馆在建目标之前没练过 → 起点成 0，进度条一下跳到大半
t('力量目标：分馆的器械看最近那个馆并报馆名；新馆在建目标前没练过，起点取这个馆之后最早的一场', () => {
  const lifts = [goalLift([[30, 60, 8, 'A'], [20, 70, 8, 'A'], [6, 40, 8, 'B'], [1, 45, 8, 'B']], { machine: true })];
  const v = viewOf(goalOf({ targetValue: 50 }), { lifts });
  assert.equal(v.gym, 'B');
  assert.equal(v.current, 45);
  assert.equal(v.start, 40);
  assert.equal(L.G.goalProgress(v.current, v.start, 50), 0.5);
});
t('力量目标：带号的动作按带号的数轴（辅助 −30 → −15）；找不到动作 / 没绑动作 / 残留旧类型报 missing', () => {
  const lifts = [goalLift([[20, -30, 8], [3, -15, 8]], { signed: true })];
  const v = viewOf(goalOf({ targetValue: 0 }), { lifts });
  assert.equal(v.current, -15);
  assert.equal(v.start, -30);
  assert.equal(viewOf(goalOf({ lift: 'Q|' }), { lifts }).missing, true);
  assert.equal(viewOf(goalOf({ lift: undefined }), { lifts }).missing, true);
  assert.equal(viewOf(goalOf({ type: 'custom' }), { lifts }).missing, true);
});
t('可选的力量指标：负重动作 重量 + 估算 1RM + 次数；从没加过负重的自重动作次数排第一；带号的不给估算 1RM', () => {
  assert.deepEqual(L.G.goalMetricsFor(goalLift([[2, 80, 5]]), ['weight', 'reps']), ['weight', 'e1rm', 'reps']);
  assert.equal(L.G.goalMetricsFor(goalLift([[2, 0, 12]], { signed: true, loaded: false }), ['weight', 'reps'])[0], 'reps');
  assert.deepEqual(L.G.goalMetricsFor(goalLift([[2, -20, 8]], { signed: true }), ['weight', 'reps']), ['weight', 'reps']);
  assert.deepEqual(L.G.goalMetricsFor(goalLift([[2, 80, 5]], { rule: { tracksWeight: false, cardio: [] } }), ['duration', 'distance']), []);
});
// 防：达成算在最近那个馆上 → 换个馆练一次，已达成的目标又回到进行中
t('达成：建目标之后第一次到目标值的那场；之后掉下来仍算；换了馆也不取消；建目标之前就到过的不算', () => {
  const day = d => new Date(ago(d)).getTime();
  const a = viewOf(goalOf({ targetValue: 90 }), { lifts: [goalLift([[20, 80, 5], [6, 90, 3], [2, 85, 8]])] });
  assert.equal(a.achievedAt, day(6));
  assert.equal(a.done, true);
  const b = viewOf(goalOf({ targetValue: 70 }), { lifts: [goalLift([[8, 70, 8, 'A'], [1, 40, 8, 'B']], { machine: true })] });
  assert.equal(b.achievedAt, day(8));
  assert.equal(b.current, 40, '卡上的数仍是最近那个馆的');
  const c = viewOf(goalOf({ targetValue: 80 }), { lifts: [goalLift([[20, 80, 5], [2, 75, 5]])] });
  assert.equal(c.achievedAt, null);
  assert.equal(c.done, false);
});
t('体重目标：当前值是日期最新的一次（kg）；起点取建目标之前最近的一次，之前没有取之后最早的；减重越过目标那条记达成，反弹仍算', () => {
  const e = (d, kg) => ({ id: String(d), userId: 'u', date: ago(d), weight: kg });
  const g = goalOf({ type: 'weight', targetValue: 75, lift: undefined, metric: undefined });
  const a = viewOf(g, { weightEntries: [e(1, 78), e(20, 80), e(40, 85)] });
  assert.equal(a.current, 78);
  assert.equal(a.start, 80);
  assert.equal(a.achievedAt, null);
  assert.equal(viewOf({ ...g, startDate: ago(60) }, { weightEntries: [e(1, 78), e(40, 85)] }).start, 85);
  const b = viewOf(g, { weightEntries: [e(20, 80), e(6, 74.8), e(1, 76)] });
  assert.equal(b.achievedAt, new Date(ago(6)).getTime());
  assert.equal(b.current, 76);
  const none = viewOf(g, {});
  assert.equal(none.current, null);
  assert.equal(none.missing, undefined, '没记过体重不是「要重设」');
});
// 防：cm 和 in 的记录混在一起比；只差大小写的同一项认不出来
t('身体指标目标：只和同名（不分大小写）同单位的记录比', () => {
  const m = (d, name, value, unit) => ({ id: name + d, userId: 'u', name, value, unit, date: ago(d) });
  const g = goalOf({ type: 'measure', targetValue: 80, unit: 'cm', lift: undefined, metric: undefined, measure: { name: '腰围', unit: 'cm' } });
  const rows = [m(20, '腰围', 86, 'cm'), m(4, '腰围', 82, 'cm'), m(1, '腰围', 32, 'in'), m(2, '臂围', 36, 'cm')];
  const v = viewOf(g, { measurements: rows });
  assert.equal(v.current, 82);
  assert.equal(v.start, 86);
  assert.equal(viewOf({ ...g, measure: { name: 'Waist', unit: 'cm' } }, { measurements: [m(3, 'waist', 84, 'cm')] }).current, 84);
  assert.equal(viewOf(g, { measurements: [m(20, '腰围', 86, 'cm'), m(3, '腰围', 79.5, 'cm')] }).achievedAt, new Date(ago(3)).getTime());
});
// 防：只做了热身卡的那场也算一次训练
t('频次目标：本周（周一起）练了几场，上周日那场不算；只有热身卡、只有底稿的那场不算；够数是本周达成，不记达成日期', () => {
  // NOW 是 2026-10-21（周三）
  const work = { id: 'e', name: 'x', sets: [{ id: 's', weight: 60, reps: 5 }] };
  const w = (d, exercises = [work]) => ({ id: d, date: d, exercises });
  const ws = [
    w('2026-10-18T10:00:00'),
    w('2026-10-19T08:00:00'),
    w('2026-10-20T08:00:00', [{ ...work, warm: true }]),
    w('2026-10-20T19:00:00', [{ ...work, sets: [{ id: 's', ghost: true }] }]),
    w('2026-10-21T08:00:00'),
    w('2026-10-21T18:00:00'),
  ];
  const now = new Date('2026-10-21T20:00:00');
  assert.equal(L.G.workoutsThisWeek(ws, now), 3);
  const v = viewOf(goalOf({ type: 'frequency', targetValue: 3, unit: 'times/week', lift: undefined, metric: undefined }), { workouts: ws, now });
  assert.equal(v.current, 3);
  assert.equal(v.done, true);
  assert.equal(v.achievedAt, null);
});
t('目标排序：进行中的按手动顺序，不在顺序表里的按创建先后排在后面；达成过的沉到后面、新达成的在前；频次够数不沉', () => {
  const g = (id, d) => ({ id, createdAt: ago(d) });
  const at = { c: 5, d: 9 };
  const r = L.G.orderGoals([g('a', 9), g('b', 8), g('c', 7), g('d', 6), g('e', 5), g('f', 4)], ['e', 'gone', 'a'], x => at[x.id] ?? null);
  assert.deepEqual(r.active.map(x => x.id), ['e', 'a', 'b', 'f']);
  assert.deepEqual(r.achieved.map(x => x.id), ['d', 'c']);
});
// 防：编辑里换了绑的动作 / 指标 / 类型，起点还按旧日期去算新动作的成绩；没绑动作、空名字、0 目标存得进去
t('目标成形：单位标记跟类型走，无关的绑定清掉；换了绑定重设起点，只改名字和目标值不动；存得下的条件', () => {
  const fresh = { id: 'n', userId: 'u', now: ago(0) };
  const d = over => ({ type: 'strength', title: ' 卧推 ', target: 100, lift: 'S|', metric: 'weight', ...over });
  const a = L.G.buildGoal(d({}), null, fresh);
  assert.deepEqual([a.id, a.title, a.unit, a.startDate, a.lift, a.metric], ['n', '卧推', 'kg', ago(0), 'S|', 'weight']);
  const prev = { ...a, id: 'p', startDate: ago(30), createdAt: ago(30) };
  const b = L.G.buildGoal(d({ target: 110, title: '卧推 110' }), prev, fresh);
  assert.deepEqual([b.id, b.startDate, b.createdAt, b.updatedAt, b.targetValue], ['p', ago(30), ago(30), ago(0), 110]);
  assert.equal(L.G.buildGoal(d({ metric: 'reps', target: 12 }), prev, fresh).startDate, ago(0));
  assert.equal(L.G.buildGoal(d({ metric: 'reps', target: 12 }), prev, fresh).unit, 'reps');
  assert.equal(L.G.buildGoal(d({ lift: 'T|' }), prev, fresh).startDate, ago(0));
  const f = L.G.buildGoal(d({ type: 'frequency', target: 4 }), prev, fresh);
  assert.deepEqual([f.unit, f.lift, f.metric, f.startDate], ['times/week', undefined, undefined, ago(0)]);
  const m = L.G.buildGoal(d({ type: 'measure', target: 80, measure: { name: '腰围', unit: 'cm' } }), null, fresh);
  assert.deepEqual([m.unit, m.measure.name, m.lift], ['cm', '腰围', undefined]);
  for (const bad of [d({ title: '  ' }), d({ target: 0 }), d({ target: null }), d({ target: -5 }), d({ lift: undefined }), d({ type: 'measure' }), d({ type: 'custom' })]) {
    assert.equal(L.G.canSaveGoal(bad, false), false, JSON.stringify(bad));
  }
  assert.equal(L.G.canSaveGoal(d({}), false), true);
  assert.equal(L.G.canSaveGoal(d({ target: 0 }), true), true, '带号的动作比重量：0 ＝ 自重，负数 ＝ 辅助');
  assert.equal(L.G.canSaveGoal(d({ type: 'weight', lift: undefined }), false), true);
});
// 防：给库里有、还没练过的动作定的目标被当成「绑的动作找不到了」；没成绩时可比的项和练过之后对不上
t('没练过的动作也能定目标：库里有就不算 missing、当前值空着，练了第一场起点就是那一场；可比的项按记录项和带不带号定', () => {
  const v = viewOf(goalOf({ lift: 'N|' }), { inLibrary: k => k === 'N|' });
  assert.deepEqual([v.missing, v.current, v.start, v.done, v.achievedAt], [undefined, null, null, false, null]);
  assert.equal(viewOf(goalOf({ lift: 'Q|' }), { inLibrary: k => k === 'N|' }).missing, true);
  const after = viewOf(goalOf({}), { lifts: [goalLift([[3, 60, 5], [1, 70, 5]])], inLibrary: () => true });
  assert.deepEqual([after.start, after.current], [60, 70]);
  assert.deepEqual(L.G.goalMetricsForUnlogged(['weight', 'reps'], false), ['weight', 'reps']);
  assert.deepEqual(L.G.goalMetricsForUnlogged(['weight', 'reps'], true), ['reps', 'weight']);
  assert.deepEqual(L.G.goalMetricsForUnlogged(['reps', 'rpe'], false), ['reps']);
  assert.deepEqual(L.G.goalMetricsForUnlogged(['duration', 'distance'], false), []);
});
// 防：点母行绑成了默认做法，而这个动作一直练的是别的做法 → 目标卡永远「还没有记录」
t('选动作 → 稳定键：做法行绑那个做法；母行绑最近练的那个做法，没练过绑默认；别的动作的记录不串过来', () => {
  const lifts = [{ stableId: 'S|a', lastTs: 5 }, { stableId: 'S|', lastTs: 3 }, { stableId: 'SX|b', lastTs: 99 }];
  assert.equal(L.G.liftKeyForPick('S', undefined, lifts), 'S|a');
  assert.equal(L.G.liftKeyForPick('S', '', lifts), 'S|');
  assert.equal(L.G.liftKeyForPick('S', 'c', lifts), 'S|c');
  assert.equal(L.G.liftKeyForPick('T', undefined, lifts), 'T|');
});
// 防：选了动作自动带出名字，再换类别 / 换动作名字还是旧的（体重目标叫「卧推」）；手动起的名字被自动名盖掉
t('目标的自动名字：力量＝动作、身体指标＝那一项、体重和每周场数各有叫法；名字没动过才跟着换', () => {
  assert.equal(L.G.autoGoalTitle({ type: 'weight' }, undefined, 'cn'), '体重');
  assert.equal(L.G.autoGoalTitle({ type: 'frequency' }, '卧推', 'cn'), '每周训练');
  assert.equal(L.G.autoGoalTitle({ type: 'strength' }, '卧推', 'cn'), '卧推');
  assert.equal(L.G.autoGoalTitle({ type: 'strength' }, undefined, 'cn'), '');
  assert.equal(L.G.autoGoalTitle({ type: 'measure', measure: { name: '腰围', unit: 'cm' } }, undefined, 'cn'), '腰围');
  assert.equal(L.G.autoGoalTitle({ type: 'measure' }, undefined, 'cn'), '');
  assert.equal(L.G.followTitle('卧推', '卧推', '体重'), '体重');
  assert.equal(L.G.followTitle('  ', '卧推', '体重'), '体重');
  assert.equal(L.G.followTitle('冲 100', '卧推', '体重'), '冲 100');
});

// ── 体重变化那一行（审查 A22）──────────────────────────────────────
t('体重变化：最新一次超过 30 天不显示；基线就是最新那条不显示；跨度按实际天数（30 天以上也是）；先取整再定号', () => {
  const w = (d, kg) => ({ date: ago(d), weight: kg });
  assert.equal(L.weightDelta([w(40, 80), w(70, 82)], 'kg', NOW), null);
  assert.equal(L.weightDelta([w(3, 80)], 'kg', NOW), null);
  const d = L.weightDelta([w(2, 80), w(14, 81)], 'kg', NOW);
  assert.equal(d.delta, -1);
  assert.equal(d.days, 12);
  assert.equal(L.weightDelta([w(1, 80), w(40, 82)], 'lbs', NOW).delta, -4.4);
  assert.equal(L.weightDelta([w(1, 80.02), w(10, 80)], 'kg', NOW).delta, 0);
  // 防 C86：30 天前的基线离得再远也被夹成「· 30天」，398 天的变化写成 30 天
  assert.equal(L.weightDelta([w(400, 80), w(2, 75)], 'kg', NOW).days, 398);
  assert.equal(L.weightDelta([w(33, 80), w(2, 79)], 'kg', NOW).days, 31);
});

// ── 底稿：给旧训练补加动作只抄那一场之前的（审查 A11）────────────────
t('底稿来源：before 之后练的不算', () => {
  const ws = [
    { id: 'new', gym: 'A', date: ago(1), exercises: [{ id: 'x', name: '推肩', sets: [{ id: 's', weight: 40, reps: 8 }] }] },
    { id: 'old', gym: 'A', date: ago(20), exercises: [{ id: 'y', name: '推肩', sets: [{ id: 's', weight: 30, reps: 8 }] }] },
  ];
  assert.equal(L.findLastIn(ws, x => x, () => undefined, '推肩', null, undefined, undefined, ago(10)).workout.id, 'old');
  assert.equal(L.findLastIn(ws, x => x, () => undefined, '推肩').workout.id, 'new');
});

// ── 按馆的片子单位取整（审查 A9）、换馆不重新取整手打的数（A10）、单边挂片 ─────────
t('取整：按这个馆的公斤片走格子；手打过的组换馆时不动', () => {
  const ctx = { unit: 'kg', plates: [20, 15, 10, 5, 2.5], bar: 20, inc: 5 };
  const r = L.makeRounder({ kind: 'plates' }, 'kg', ctx, false);
  assert.equal(r.unit, 'kg');
  assert.equal(r.snapD(61.2), 60);
  // 往上一下＝最小一对 2.5
  assert.equal(r.stepToD(60, 1), 65);
  assert.ok(r.loadableD(65));
  assert.equal(r.snapKg(61.2), 60);
  const ex = { id: 'e', name: '卧推', category: 'STRENGTH', sets: [] };
  const sets = [
    { id: 'a', weight: 61, reps: 5, ghost: true, touched: { weight: true } },
    { id: 'b', weight: 61, reps: 5, ghost: true },
  ];
  const out = L.reRoundPending(sets, ex, L.makeRounder({ kind: 'plates' }, 'kg', ctx, false));
  assert.equal(out[0].weight, 61, 'typed value is kept');
  assert.equal(out[1].weight, 60);
});
t('组行 / 大图拿到的是两位小数的显示值，连着拖每一下都要走一格、落在格子上（2026-10-25 用户报：拖不动 / 只能走一下）', () => {
  // 照 SetCapsule：存 kg → 显示两位小数 → stepToD → 写回
  const walk = (r, kg, dir, n) => {
    const seen = [];
    for (let i = 0; i < n; i++) {
      const d = r.toD(kg);
      const next = r.stepToD(d, dir);
      assert.notEqual(next, d, `第 ${i + 1} 下没动（${d}）`);
      kg = r.kgOfD(next);
      seen.push(Math.round(kg * K * 1000) / 1000);
    }
    return { kg, seen };
  };
  const pin = L.makeRounder(pinInfo, 'lbs', lbCtx(10, 10), false);
  const up = walk(pin, 100 / K, 1, 8);
  assert.deepEqual(up.seen, [110, 120, 130, 140, 150, 160, 170, 180]);
  assert.deepEqual(walk(pin, up.kg, -1, 8).seen, [170, 160, 150, 140, 130, 120, 110, 100]);
  // 走到的格子也认得出「挂得出」（大图不弹两档）
  assert.ok(pin.loadableD(pin.toD(150 / K)));
  // 杠铃（磅片，最小一对 2.5）、哑铃（每对 5 lb）同理
  const bar = L.makeRounder({ kind: 'plates' }, 'lbs', lbCtx(5), false);
  assert.deepEqual(walk(bar, 135 / K, 1, 4).seen, [140, 145, 150, 155]);
  assert.deepEqual(walk(bar, 225 / K, -1, 4).seen, [220, 215, 210, 205]);
  const db = L.makeRounder({ kind: 'pair' }, 'lbs', lbCtx(5), false);
  assert.deepEqual(walk(db, 50 / K, -1, 4).seen, [45, 40, 35, 30]);
  // 10 kg 短杠在磅片馆：格子带三位以上小数，显示的两位小数差一点
  const short = L.makeRounder({ kind: 'plates' }, 'lbs', { ...lbCtx(5), bar: 22.046 }, false);
  assert.deepEqual(walk(short, 22.046 / K, 1, 4).seen, [27.05, 32.05, 37.05, 42.05]);
});
t('kgOfD：格子上的显示值存成格子的精确 kg；不在格子上的（手打的）照打的存', () => {
  const pin = L.makeRounder(pinInfo, 'lbs', lbCtx(10, 10), false);
  assert.equal(pin.kgOfD(110), 110 / K);
  assert.equal(pin.kgOfD(110.005), 110 / K);
  assert.equal(pin.kgOfD(112.5), 112.5 / K);
});
t('一台器械一种片：配重片 / 哑铃按这一台（或馆档案里这一类）自己的单位定格子；杠铃 / 挂片按馆的片子', () => {
  const lbGym = { plateUnit: 'lbs', plates: [45, 25, 10, 5, 2.5], cable: { v: 5, u: 'kg', s: 5 }, machine: { v: 10, u: 'lbs' }, dumbbell: { v: 5, u: 'lbs' } };
  const cable = { kind: 'pin', stack: 'cable' };
  assert.equal(L.ownUnitOf(cable, lbGym, undefined), 'kg', '馆档案里龙门架设的是 kg');
  assert.equal(L.ownUnitOf({ kind: 'pin', stack: 'machine' }, lbGym, undefined), 'lbs');
  assert.equal(L.ownUnitOf(cable, lbGym, { v: 10, u: 'lbs' }), 'lbs', '这一台单独设的单位优先');
  assert.equal(L.ownUnitOf({ kind: 'plates' }, lbGym, undefined), null);
  assert.equal(L.ownUnitOf({ kind: 'loaded' }, lbGym, undefined), null);
  assert.equal(L.ownUnitOf(cable, undefined, undefined), null, '没设档案跟显示单位走');
  // lb 馆里一台 kg 的龙门架（5 起、每格 5 kg）：走的是 kg 格子
  const r = L.makeRounder(cable, 'kg', { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5, start: 5 }, false);
  assert.equal(r.stepToD(r.toD(20), 1), 25);
  assert.equal(r.kgOfD(25), 25);
  assert.equal(r.stepToD(25, -1), 20);
});
t('cardSetsUnit：没馆的卡按组上记的片子写（计划编辑页、清掉馆的训练），空卡才跟顶栏', () => {
  const U = L.PL.cardSetsUnit;
  assert.equal(U([{ weight: 135 / K, plateUnit: 'lbs' }], 'kg'), 'lbs');
  assert.equal(U([{ weight: 60, plateUnit: 'kg' }], 'lbs'), 'kg');
  assert.equal(U([{ weight: 0 }, { weight: 135 / K, plateUnit: 'lbs' }], 'kg'), 'lbs', '热身空组跳过');
  assert.equal(U([{ weight: 185 / K }], 'kg'), 'lbs', '旧数据没记单位按重量推断');
  assert.equal(U([{ weight: 0, prefillRef: { kg: 0, unit: 'lbs' } }], 'kg'), 'lbs');
  assert.equal(U([{ weight: 0 }], 'lbs'), 'lbs');
  assert.equal(U([], 'kg'), 'kg');
});
t('卡面单位（规则 8）：器械自己的 → 这个馆的片子 → 没馆时组上记的 → 顶栏；± 键一档恒为 5 lb', () => {
  const kgGym = { plateUnit: 'kg', plates: [20, 10, 5, 2.5], cable: { v: 5, u: 'kg' }, machine: { v: 5, u: 'kg' } };
  const lbGym = { ...kgGym, plateUnit: 'lbs' };
  const cable = { kind: 'pin', stack: 'cable' };
  const lbSet = [{ weight: 135 / K, plateUnit: 'lbs' }];
  assert.equal(L.cardUnitOf(cable, kgGym, { v: 5, u: 'lbs' }, { sets: [] }, 'kg'), 'lbs', '这一台设的是 lb');
  assert.equal(L.cardUnitOf(cable, kgGym, undefined, { sets: lbSet }, 'lbs'), 'kg', 'kg 器械在 lb 顶栏下仍写 kg');
  assert.equal(L.cardUnitOf({ kind: 'plates' }, lbGym, undefined, { sets: [] }, 'kg'), 'lbs', 'kg 顶栏在 lb 馆练杠铃写 lb');
  assert.equal(L.cardUnitOf({ kind: 'plates' }, kgGym, undefined, { sets: lbSet }, 'lbs'), 'kg', '有馆时按馆，不按组上记的');
  assert.equal(L.cardUnitOf({ kind: 'signed' }, kgGym, undefined, { sets: [] }, 'lbs'), 'kg');
  assert.equal(L.cardUnitOf({ kind: 'plates' }, undefined, undefined, { sets: lbSet }, 'kg'), 'lbs', '没馆按组上记的片子');
  assert.equal(L.cardUnitOf(cable, undefined, undefined, { sets: [] }, 'lbs'), 'lbs', '没馆没组跟顶栏');
  // 换成 kg 显示时键上在 2.26 / 2.27 之间跳（审查 B9 核实）；按器械单位就是整数
  const r = L.makeRounder(cable, L.cardUnitOf(cable, kgGym, { v: 5, u: 'lbs' }, { sets: [] }, 'kg'), lbCtx(5, 10), false);
  let d = 110;
  for (let i = 0; i < 4; i++) {
    assert.equal(L.SS.stepShown(d, 1, r, 5, false, 'lbs'), 5, `${d} lb 上键写 5`);
    d = L.SS.bumpShown(d, 1, r, 5, false, 'lbs');
  }
  assert.equal(d, 130);
  assert.equal(r.kgOfD(130), 130 / K, '存的仍是精确 kg');
});
t('单边挂片：总重＝一边的片，一档＝最小一片', () => {
  const ctx = { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 0, inc: 5 };
  const two = L.makeRounder({ kind: 'loaded' }, 'kg', ctx, false);
  const one = L.makeRounder({ kind: 'loaded' }, 'kg', { ...ctx, oneSide: true }, false);
  assert.equal(two.snapD(26), 25, 'both sides: pairs of 2.5 → 25');
  assert.equal(one.snapD(26), 25);
  assert.equal(one.snapD(23.5), 22.5, 'one side: 20 + 2.5');
  assert.equal(two.stepD(25), 5);
  assert.equal(one.stepD(25), 2.5);
  assert.equal(one.stepToD(25, 1), 27.5);
});
t('挂片器械填了自重：当空杠算进总重（记的数＝自重 + 片子），比空杠轻的吸到空杠；没填只算片子（2026-11-08 用户定）', () => {
  const ctx = { unit: 'lbs', plates: [45, 35, 25, 10, 5, 2.5], bar: 45, inc: 10 };
  const bare = L.makeRounder({ kind: 'loaded' }, 'lbs', ctx, false);
  const smith = L.makeRounder({ kind: 'loaded' }, 'lbs', { ...ctx, tare: 25 }, false);
  assert.equal(bare.snapD(70), 70, '没填：35 + 35');
  assert.equal(smith.snapD(95), 95, '25 的杠 + 35 + 35');
  assert.ok(smith.loadableD(70), '25 + 22.5 × 2 也挂得出');
  assert.equal(smith.snapD(20), 25, '比空杠轻的吸到空杠');
  assert.equal(smith.stepToD(0, 1), 25, '空着往上第一下是空杠');
  assert.equal(smith.stepToD(25, -1), 25, '空杠往下不动');
  assert.equal(smith.stepToD(25, 1), 30);
  assert.deepEqual(smith.bracketD(96), { lo: 95, hi: 100 });
  // 带配重平衡的史密斯：自重可以是负数
  const cb = L.makeRounder({ kind: 'loaded' }, 'lbs', { ...ctx, tare: -5 }, false);
  assert.equal(cb.snapD(65), 65, '-5 + 35 + 35');
  // 自重不影响别的画法
  assert.equal(L.makeRounder({ kind: 'plates' }, 'lbs', { ...ctx, tare: 25 }, false).snapD(135), 135, '杠铃还是按空杠 45');
});
t('填 / 改 / 清空自重：没做完、没改过的组挂的片不变、数字连自重一起增减（递减档一起）；做完的、改过的、空着的不动', () => {
  const ctx = { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5 };
  const ex = { id: 'e', name: '史密斯推肩', sets: [] };
  const sets = [
    { id: 'a', weight: 40, reps: 8 },
    { id: 'b', weight: 40, reps: 8, ghost: true },
    { id: 'c', weight: 42, reps: 8, ghost: true, touched: { weight: true } },
    { id: 'd', weight: 0, reps: 8, ghost: true },
    { id: 'e', weight: 40, reps: 8, ghost: true, subSets: [{ id: 'e1', weight: 30, reps: 8 }] },
  ];
  const withTare = L.makeRounder({ kind: 'loaded' }, 'kg', { ...ctx, tare: 15 }, false);
  const out = L.snapUntouched(sets, ex, withTare, 15);
  assert.deepEqual(out.map(s => s.weight), [40, 55, 42, 0, 55]);
  assert.equal(out[4].subSets[0].weight, 45);
  const bare = L.makeRounder({ kind: 'loaded' }, 'kg', ctx, false);
  assert.deepEqual(L.snapUntouched(out, ex, bare, -15).map(s => s.weight), [40, 40, 42, 0, 40], '清空：减回去');
  assert.equal(L.snapUntouched(out, ex, bare, -15)[4].subSets[0].weight, 30);
});

// ── 动作组合改记到别的动作：剥掉原动作的「上次」参考、号按目标动作重写（审查 A7）──────────
// ── 搜索归一化（审查 C）───────────────────────────────────────────
t('搜索：pushup / pull up / dips / rdl / ohp / bss 都找得到；中文照旧', () => {
  const e = (cn, en) => L.S.buildSearchEntry(cn, en, []);
  const hit = (entry, q) => L.S.scoreEntry(entry, L.S.tokenize(q)) > 0;
  assert.ok(hit(e('俯卧撑', 'Push-ups'), 'pushup'));
  assert.ok(hit(e('加重引体向上', 'Weighted Pull-up'), 'pullup'));
  assert.ok(hit(e('加重引体向上', 'Weighted Pull-up'), 'pull up'));
  assert.ok(hit(e('胸部双杠臂屈伸', 'Chest Dip'), 'dips'));
  assert.ok(hit(e('罗马尼亚硬拉', 'Romanian Deadlift'), 'rdl'));
  assert.ok(hit(e('杠铃推举', 'Overhead Press'), 'ohp'));
  assert.ok(hit(e('保加利亚分腿蹲', 'Bulgarian Split Squat'), 'bss'));
  assert.ok(hit(e('杠铃推举', 'Overhead Press'), '推举'));
  assert.ok(!hit(e('杠铃推举', 'Overhead Press'), 'squat'));
});

// ── 拼音字典不进首屏（审查 F11）：载入前拼音字段留空、不缓存，载入后重建就有 ─────────────
t('搜索：拼音字典载入前中文照样命中、拼音不命中且不把空结果缓存住', () => {
  const hit = (q, tags = []) => L.S.scoreEntry(L.S.buildSearchEntry('杠铃卧推', 'Bench Press', tags), L.S.tokenize(q)) > 0;
  assert.ok(hit('卧推'));
  assert.ok(hit('bench'));
  assert.ok(!hit('wotui'));
});
await L.S.loadPinyin();
t('搜索：拼音字典载入后全拼 / 首字母 / 标签拼音都命中（载入前那次没缓存空拼音）', () => {
  const hit = (q, tags = []) => L.S.scoreEntry(L.S.buildSearchEntry('杠铃卧推', 'Bench Press', tags), L.S.tokenize(q)) > 0;
  assert.ok(hit('wotui'));
  assert.ok(hit('glwt'));
  assert.ok(hit('xiongbu', ['胸部']));
});

t('搜索归一化（上架审查 C104）：全角字母、带撇号的拼音组字、英文撇号都能命中', () => {
  const hit = (q, cn = '杠铃卧推', en = 'Bench Press', tags = []) => L.S.scoreEntry(L.S.buildSearchEntry(cn, en, tags), L.S.tokenize(q)) > 0;
  for (const q of ["wo'tui", 'ｗｏｔｕｉ', 'ＷＴ', 'ｂｅｎｃｈ', 'gang’ling']) assert.ok(hit(q), q);
  assert.ok(hit("xiong'bu", '杠铃卧推', 'Bench Press', ['胸部']));
  for (const q of ["farmer's", 'farmers', 'fw']) assert.ok(hit(q, '农夫行走', "Farmer's Walk"), q);
  assert.ok(hit('rdl', 'ＲＤＬ', ''), '全角自建名');
});

// ── 分部位浏览的组内顺序（审查 C2）─────────────────────────────────
t('浏览排序：收藏（星多在前）→ 练过的按上次练的时间倒序 → 没练过的照库序', () => {
  const items = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id }));
  const star = { e: 2, c: 1 };
  const last = { b: 100, d: 300, c: 999 };
  const rank = L.browseRank(items, x => star[x.id], x => last[x.id] ?? 0);
  const order = [...items].sort((x, y) => rank.get(x.id) - rank.get(y.id)).map(x => x.id);
  assert.deepEqual(order, ['e', 'c', 'd', 'b', 'a', 'f']);
});

// ── 旧覆盖层只有 region（审查 A15）──────────────────────────────────
t('覆盖层合并：旧覆盖层只改了主细分，定义原来的主细分不再混成次要细分', () => {
  const def = { id: 'sq', name: { cn: '深蹲', en: 'Squat' }, region: 'legQuad', regions: ['legQuad', 'legGlute'], category: 'STRENGTH' };
  const m = L.mergeOverride(def, { region: 'legGlute' });
  assert.equal(m.region, 'legGlute');
  assert.deepEqual(m.regions, ['legGlute']);
  const m2 = L.mergeOverride(def, { region: 'legHam', regions: ['legHam', 'legQuad'] });
  assert.deepEqual(m2.regions, ['legHam', 'legQuad'], 'new-style override keeps its own list');
});

// ── 横划计步：接管那一刻从当前位置起算（2026-10-22，原来接管那一下就连走两档）─────────────
t('横划：走够 20px 才接管、接管那一下不算档；之后每 10px 一档；斜着划放手；竖拖（配重片大图）同一套', () => {
  const px = 10;
  const start = { x0: 100, c0: 50, x: 100, acc: 0, engaged: false };
  const run = moves => {
    let tr = start;
    const out = [];
    for (const [p, c] of moves) {
      const r = L.trackScrub(tr, p, c, px);
      if (r.go === 'release') return { released: true, out };
      tr = r.t;
      out.push(...r.detents);
    }
    return { released: false, out, tr };
  };
  assert.equal(L.ENGAGE_PX, 20);
  // 一下拖 22px：原来 22 / 10 = 两档，现在只接管、不走档
  assert.deepEqual(run([[122, 50]]).out, []);
  // 接着再走 10px：一档
  assert.deepEqual(run([[122, 50], [132, 50]]).out, [1]);
  // 手指的真实样子（每次 4px）：在 20 接管，之后 30、40 各一档，48 还差 2px
  const slow = Array.from({ length: 12 }, (_, i) => [100 + (i + 1) * 4, 50]);
  assert.deepEqual(run(slow).out, [1, 1]);
  // 往回拖：负方向
  assert.deepEqual(run([[78, 50], [68, 50], [58, 50]]).out, [-1, -1]);
  // 没过阈值：不接管
  assert.equal(run([[115, 50]]).tr.engaged, false);
  // 斜着划（垂直方向更多）：放手
  assert.equal(run([[110, 75]]).released, true);
});

// 防的是：拖动状态又只有一份、不分手指（审查 C41）。按 useValueScrub 的顺序驱动 scrubGate + trackScrub
t('横划多指：两指同压 / 捏合不走档；起拖后第二指乱动、先抬起不接管也不收尾；丢了 up 下一次主指针照样接上', () => {
  const px = 10;
  const run = (events, d = null) => {
    let net = 0;
    for (const ev of events) {
      const g = L.scrubGate(d && { pid: d.pid, engaged: d.engaged }, ev);
      if (g === 'abort' || g === 'end') d = null;
      else if (g === 'start') d = { pid: ev.pid, x0: ev.x, c0: 50, x: ev.x, acc: 0, engaged: false };
      else if (g === 'track') {
        const r = L.trackScrub(d, ev.x, 50, px);
        if (r.go === 'release') d = null;
        else if (r.go === 'move') {
          d = { ...d, ...r.t };
          net += r.detents.reduce((a, b) => a + b, 0);
        }
      }
    }
    return { net, d };
  };
  const down = (pid, x, primary = pid === 1) => ({ type: 'down', pid, x, primary });
  const move = (pid, x) => ({ type: 'move', pid, x, primary: pid === 1 });
  const up = pid => ({ type: 'up', pid, x: 0, primary: pid === 1 });
  // a. 两指同压一格、原地各自 ±1px 抖动，先抬第二指：一档都不走，抬完没有活动拖动
  const jitter = [];
  for (let i = 0; i < 10; i++) jitter.push(move(1, 100 + (i % 2 ? 1 : -1)), move(2, 160 + (i % 2 ? -1 : 1)));
  const a = run([down(1, 100), down(2, 160), ...jitter, up(2), up(1)]);
  assert.equal(a.net, 0);
  assert.equal(a.d, null);
  // b. 捏合：两指各往外走 8px/步，共 8 步
  const pinch = [];
  for (let i = 1; i <= 8; i++) pinch.push(move(1, 100 - i * 8), move(2, 140 + i * 8));
  assert.equal(run([down(1, 100), down(2, 140), ...pinch, up(1), up(2)]).net, 0);
  // c. 起拖后第二指落下乱动、先抬起：只算第一指的 2 档，第二指抬起不收掉拖动
  const c = run([down(1, 100), move(1, 125), move(1, 135), down(2, 300), move(2, 250), move(1, 145), move(2, 330), up(2)]);
  assert.equal(c.net, 2);
  assert.ok(c.d && c.d.engaged, '第二指抬起后拖动还在');
  // d. 单指对照：3 档
  assert.equal(run([down(1, 100), move(1, 120), move(1, 130), move(1, 140), move(1, 150), up(1)]).net, 3);
  // e. 丢了 up 的旧状态：下一次主指针按下重新开始，从新的按下点起算
  const stale = run([down(1, 100), move(1, 130)]).d;
  const e = run([down(3, 200, true), move(3, 220), move(3, 230), move(1, 400)], stale);
  assert.equal(e.net, 1);
  assert.equal(e.d.pid, 3);
});

// ── 训练时长（刊末页 / 时间线 / CSV 同一口径）──────────────────────────
t('训练时长：finishedAt − startTime 按整分截断（计时器的读法，不四舍五入）；不到 1 分（补记）和超过 12 小时（忘了结束）都不显示；没 finishedAt 的退回导入写的 duration 秒；什么都没有就没有', () => {
  const T0 = '2026-10-21T18:00:00.000Z';
  const plus = (min, sec = 0) => new Date(Date.parse(T0) + min * 60000 + sec * 1000).toISOString();
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(47, 20) }), 47);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(47, 40) }), 47);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(0, 50) }), null);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(12 * 60 + 1) }), null);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(12 * 60) }), 720);
  // finishedAt 在 startTime 之前（改过日期的脏数据）：不编
  assert.equal(L.sessionDurationMin({ startTime: plus(10), finishedAt: T0 }), null);
  // Strong / Hevy 导入只有 duration（秒），没有 finishedAt 时用它；有 finishedAt 时以时间差为准
  assert.equal(L.sessionDurationMin({ startTime: T0, duration: 65 * 60 }), 65);
  assert.equal(L.sessionDurationMin({ startTime: T0, finishedAt: plus(47), duration: 65 * 60 }), 47);
  assert.equal(L.sessionDurationMin({ duration: 30 }), null);
  assert.equal(L.sessionDurationMin({ startTime: T0 }), null);
  assert.equal(L.sessionDurationMin({}), null);
});

// ── 日期 / 时刻（上架审查 C23–C27 / C78 / C95）──────────────────────────
const withTZ = (tz, fn) => {
  const was = process.env.TZ;
  process.env.TZ = tz;
  try {
    fn();
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
};

t('不带年的短日期：英文写月份缩写，中文保持 3/4（i18n-settings#7）', () => {
  // 防的错：英文写成「3/4」，美式和欧式读者读成两个不同的日子；或有人把中文「统一」成「3月4日」，破了 design-plates 的规格
  const d = new Date(2026, 2, 4);
  assert.equal(L.monthDay(d, false), 'Mar 4');
  assert.ok(!L.monthDay(d, false).includes('/'));
  assert.equal(L.monthDay(d, true), '3/4');
});

t('软键盘判定：分屏 / 拉矮窗口不算键盘，系统收起键盘后焦点还在也能判收起（navigation-overlays#4 / A9）', () => {
  // 防的错：只看「比见过的最高矮了 150」，分屏把窗口变矮也当成键盘弹起，训练页操作条一直藏着；
  // 反过来若改成「有焦点才算键盘在」，系统收起键盘后焦点不走，操作条又回不来（A9）
  const run = (steps, w0, h0) => {
    let base = { tallest: h0, width: w0 };
    return steps.map(([w, h, typing]) => {
      const r = L.nextKeyboardGuess(base, { width: w, height: h }, typing);
      base = r.next;
      return r.up;
    });
  };
  assert.deepEqual(run([[393, 420, false], [393, 851, false]], 393, 851), [false, false], '① 不打字进分屏、再退出');
  assert.deepEqual(run([[393, 420, false], [393, 160, true], [393, 160, false]], 393, 851), [false, true, false], '② 分屏后打字、再失焦');
  assert.deepEqual(run([[393, 520, true], [393, 851, true], [393, 520, true]], 393, 851), [true, false, true], '③ A9：焦点不走，高度回升即收起');
  assert.deepEqual(run([[851, 393, false], [851, 200, true]], 393, 851), [false, true], '④ 转屏后重新记');
});

t('日期选择器的确定值：同一分钟原样确定不算改；选到未来夹到现在；夹完和初值同一分钟也不算改（C26 / C25）', () => {
  const initial = new Date(2026, 10, 24, 10, 3, 27, 384);
  const at = (mo, d, h, mi, s = 0) => new Date(2026, mo, d, h, mi, s);
  assert.equal(L.resolvePickedDate(initial, at(10, 24, 10, 3), at(10, 24, 12, 0)), null, '原样确定');
  assert.equal(L.resolvePickedDate(initial, at(10, 24, 18, 0), at(10, 24, 10, 3, 50)), null, '夹到 now 后与初值同一分钟');
  const now = at(10, 24, 10, 30, 12);
  assert.equal(L.resolvePickedDate(initial, at(10, 24, 18, 0), now)?.getTime(), now.getTime(), '今天晚些时候 → now');
  assert.equal(L.resolvePickedDate(initial, at(11, 15, 9, 0), now)?.getTime(), now.getTime(), '下个月 → now');
  assert.equal(L.resolvePickedDate(initial, at(10, 20, 8, 0), now)?.getTime(), at(10, 20, 8, 0).getTime(), '过去的原样');
});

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
  assert.equal(Date.parse(m.endTime) - Date.parse(w.endTime), delta);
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

t('本周场数：零点拨夏令时那天，周一零点到一点练的那场也算；24 小时制两种语言一样', () => {
  const set = { id: 's', weight: 60, reps: 5 };
  const at = d => ({ date: d.toISOString(), exercises: [{ id: 'e', name: '卧推', category: 'STRENGTH', sets: [set] }] });
  // 圣地亚哥 2026-09-06（周日）零点拨到 01:00；开罗 2026-04-24（周五）同理
  for (const [tz, mon, now] of [['America/Santiago', [2026, 7, 31], [2026, 8, 6]], ['Africa/Cairo', [2026, 3, 20], [2026, 3, 24]], ['Asia/Shanghai', [2026, 7, 31], [2026, 8, 6]]])
    withTZ(tz, () => {
      const ws = [at(new Date(...mon, 0, 30)), at(new Date(mon[0], mon[1], mon[2] - 1, 23, 30))];
      assert.equal(L.G.workoutsThisWeek(ws, new Date(...now, 12)), 1, tz);
    });
  assert.equal(L.clockText(new Date(2026, 11, 7, 18, 9)), '18:09');
  assert.equal(L.clockText(new Date(2026, 11, 7, 0, 5)), '00:05', '零点不写成 24:05');
  assert.equal(L.dateTimeText(new Date(2026, 11, 7, 18, 9), true), '2026年12月7日 18:09');
  assert.equal(L.dateTimeText(new Date(2026, 11, 7, 18, 9), false), 'Dec 7, 2026, 18:09');
  assert.equal(L.dateTimeText('坏的', false), 'Invalid Date, NaN:NaN', '读不出的日期不抛');
});

t('连续周数：这周没练不断，隔一周就断', () => {
  const day = date => ({ date, sets: 3, sessions: 1 });
  assert.equal(L.weekStreak([day('2026-11-02'), day('2026-11-15'), day('2026-11-16')], '2026-11-24'), 3);
  assert.equal(L.weekStreak([day('2026-11-02'), day('2026-11-16')], '2026-11-24'), 1);
  assert.equal(L.weekStreak([day('2026-11-08')], '2026-11-24'), 0);
});

t('热力图网格按日期键：午夜拨夏令时的时区里今天那格在、一行不缺；上海照旧 98 格从 08-24 起（C24）', () => {
  const nextKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
  for (const [tz, today] of [['America/Santiago', '2026-11-24'], ['Africa/Cairo', '2026-04-27']]) {
    withTZ(tz, () => {
      const cells = L.heatmapCells([], today);
      const past = cells.filter(c => !c.future);
      assert.equal(past[past.length - 1].date, today, `${tz} 最后一个非未来格是今天`);
      assert.equal(cells.filter(c => c.isToday).length, 1, `${tz} 恰好一个今天`);
      assert.equal(cells.length % 7, 0, `${tz} 整行`);
      for (let i = 1; i < cells.length; i++) assert.equal(cells[i].date, nextKey(cells[i - 1].date), `${tz} 第 ${i} 格连续`);
    });
  }
  withTZ('Asia/Shanghai', () => {
    const cells = L.heatmapCells([{ date: '2026-11-20', sets: 10, sessions: 1 }], '2026-11-24');
    assert.equal(cells.length, 98);
    assert.equal(cells[0].date, '2026-08-24');
    assert.equal(cells.find(c => c.date === '2026-11-20').level, 2);
  });
});

t('热力图周刻度：一周归七天里占多数的那个月，跨年那周不另起一行；「每周开始于」周日时整周跟着挪', () => {
  const day = date => ({ date, sets: 10, sessions: 1 });
  withTZ('Asia/Shanghai', () => {
    // 防的错：按一周第一天归月（11/30–12/6 会落到 11 月那行）、跨年那一周多出一行只有一格的「1 月」
    const rows = L.heatmapWeekRows([day('2026-11-30'), day('2026-12-02'), day('2026-12-31'), day('2027-01-02')], '2027-01-02', new Set(['2026-12-02']));
    assert.deepEqual(rows.map(r => r.key), ['2026-12']);
    const [dec] = rows;
    assert.deepEqual(dec.cells.map(c => c.start), ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
    assert.deepEqual({ ...dec.cells[0] }, { start: '2026-11-30', end: '2026-12-06', days: 2, sets: 20, prDays: 1, level: 2, lastDay: '2026-12-02', current: false });
    assert.equal(dec.cells[4].current, true, '今天（1/2）落在 12/28 那一周');
    assert.equal(dec.cells[4].lastDay, '2027-01-02');
    // 行尾按日历月：12/2、12/31 两天；11/30 和 1/2 不是 12 月的
    assert.equal(dec.days, 2);
  });
  withTZ('Asia/Shanghai', () => {
    L.AP.writeAppPrefs({ weekStart: 'sun' }, 1);
    try {
      const rows = L.heatmapWeekRows([day('2026-11-03'), day('2026-11-29'), day('2026-12-05')], '2026-12-18', new Set());
      const dec = rows.find(r => r.key === '2026-12');
      assert.equal(dec.cells[0].start, '2026-11-29', '周日开头：11/29–12/5 是 12 月的第一周');
      assert.equal(dec.cells[0].days, 2);
      assert.equal(rows.find(r => r.key === '2026-11').cells.at(-1).end, '2026-11-28');
    } finally {
      L.AP.writeAppPrefs(undefined, 0);
    }
  });
});

t('热力图周刻度：最多往回 12 个月、没练过也有本月一行；今天以后的不算；午夜拨夏令时的时区里周周相接', () => {
  const day = (date, sets = 10) => ({ date, sets, sessions: 1 });
  withTZ('Asia/Shanghai', () => {
    assert.deepEqual(L.heatmapWeekRows([], '2026-12-18', new Set()).map(r => r.key), ['2026-12']);
    const rows = L.heatmapWeekRows([day('2024-03-05'), day('2026-12-19')], '2026-12-18', new Set());
    assert.equal(rows.length, 12);
    assert.equal(rows[0].key, '2026-01');
    // 防的错：补录到明天的那场让本周先亮起来（日刻度不画未来格）
    assert.equal(rows.at(-1).cells.at(-1).days, 0);
    // 分档：一周 1 / 2 / 3 / 4 天以上
    const lv = n => L.heatmapWeekRows(['14', '15', '16', '17', '18'].slice(0, n).map(d => day(`2026-12-${d}`)), '2026-12-18', new Set()).at(-1).cells.at(-1).level;
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(lv), [0, 1, 2, 3, 4, 4]);
  });
  const nextKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
  for (const [tz, today] of [['America/Santiago', '2026-11-24'], ['Africa/Cairo', '2026-04-27']]) {
    withTZ(tz, () => {
      const cells = L.heatmapWeekRows([day('2025-01-01')], today, new Set()).flatMap(r => r.cells);
      for (let i = 1; i < cells.length; i++) assert.equal(cells[i].start, nextKey(cells[i - 1].end), `${tz} 第 ${i} 周接着上一周`);
      assert.equal(cells.at(-1).current, true, `${tz} 最后一格是本周`);
    });
  }
});

t('热力图月刻度：从第一次训练那年排到今年，没到的月份留空；月末取对（闰年 2 月）；一个月 1–4 / 5–8 / 9–12 / 13 天以上分四档', () => {
  const day = date => ({ date, sets: 5, sessions: 1 });
  const dec = n => Array.from({ length: n }, (_, i) => day(`2026-12-${String(i + 1).padStart(2, '0')}`));
  withTZ('Asia/Shanghai', () => {
    const rows = L.heatmapMonthRows([day('2024-02-29'), day('2024-03-01'), ...dec(5)], '2026-12-18', new Set(['2026-12-03']));
    assert.deepEqual(rows.map(r => r.key), ['2024', '2025', '2026']);
    assert.deepEqual({ ...rows[0].cells[1] }, { start: '2024-02-01', end: '2024-02-29', days: 1, sets: 5, prDays: 0, level: 1, lastDay: '2024-02-29', current: false });
    assert.equal(rows[0].days, 2);
    assert.equal(rows[1].days, 0);
    assert.deepEqual({ ...rows[2].cells[11] }, { start: '2026-12-01', end: '2026-12-31', days: 5, sets: 25, prDays: 1, level: 2, lastDay: '2026-12-05', current: true });
    const mid = L.heatmapMonthRows([], '2026-06-15', new Set())[0].cells;
    assert.deepEqual(mid.map(c => c === null), [false, false, false, false, false, false, true, true, true, true, true, true]);
    const lv = n => L.heatmapMonthRows(dec(n), '2026-12-18', new Set())[0].cells[11].level;
    assert.deepEqual([0, 1, 4, 5, 8, 9, 12, 13, 18].map(lv), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});

// 防的是：方向写反，或者在最粗 / 最细那档再捏一下走出档位表（档位变成 undefined，热力图整块画不出来）
t('热力图捏合换档：捏合往粗走一档、张开往细走一档，到头不动', () => {
  assert.deepEqual(['day', 'week', 'month'].map(s => L.heatScaleStep(s, 'in')), ['week', 'month', 'month']);
  assert.deepEqual(['day', 'week', 'month'].map(s => L.heatScaleStep(s, 'out')), ['day', 'day', 'week']);
});

t('到下一个本地零点：圣地亚哥那天的零点不存在也是 30 分钟；上海 23:59:30 是 30 秒（C78 的定时器）', () => {
  withTZ('America/Santiago', () => assert.equal(L.msToNextLocalMidnight(new Date(2026, 8, 5, 23, 30)), 30 * 60_000));
  withTZ('Asia/Shanghai', () => assert.equal(L.msToNextLocalMidnight(new Date(2026, 10, 24, 23, 59, 30)), 30_000));
});

t('分钟吸格：0..59 往上 / 往下都落在 5 分钟的格子上；3↓0、0↓55、58↑0（C27）', () => {
  for (let m = 0; m < 60; m++) for (const dir of [1, -1]) {
    const r = L.stepMinute(m, dir);
    assert.ok(r >= 0 && r < 60 && r % 5 === 0, `${m} ${dir} → ${r}`);
  }
  assert.equal(L.stepMinute(3, -1), 0);
  assert.equal(L.stepMinute(0, -1), 55);
  assert.equal(L.stepMinute(58, 1), 0);
  assert.equal(L.stepMinute(55, 1), 0);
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

t('底稿和「上次」看到哪天为止：旧训练、补录的场只看它之前；排计划、编辑组合、正常在练看全部（5）', () => {
  const day = '2026-11-01T10:00:00.000Z';
  const live = { id: 'a', date: day, startTime: day, exercises: [] };
  const backdated = { id: 'a', date: day, exercises: [] };
  const cut = (w, benchId) => L.historyCutoff(w, L.benchModeOf(benchId));
  assert.equal(cut(live, null), undefined);
  assert.equal(cut(backdated, null), day);
  assert.equal(cut(live, 'a'), day, '旧训练带着 startTime 也算');
  assert.equal(cut(backdated, L.PB.planBenchId(null)), undefined);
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

// ── 器械与重量（2026-11-13）：上限、最重一格、大图只写待做 / 选中的组、换台不漂、固定器械按动作分台 ──────────
t('重量上限按显示单位夹：500 kg / 1100 lb，带正负 ±300 kg（660 lb），普通重量不低于 0；体重 20~300 kg（44~660 lb）', () => {
  assert.equal(L.LD.clampLoadD(1000, 'kg', false), 500);
  assert.equal(L.LD.clampLoadD(2000, 'lbs', false), 1100);
  assert.equal(L.LD.clampLoadD(137.5, 'kg', false), 137.5);
  assert.equal(L.LD.clampLoadD(-5, 'kg', false), 0);
  assert.equal(L.LD.clampLoadD(-400, 'kg', true), -300);
  assert.equal(L.LD.clampLoadD(700, 'lbs', true), 660);
  assert.equal(L.LD.clampBodyweightD(0, 'kg'), 20);
  assert.equal(L.LD.clampBodyweightD(750, 'kg'), 300);
  assert.equal(L.LD.clampBodyweightD(181.5, 'lbs'), 181.5);
  assert.equal(L.LD.clampBodyweightD(7, 'lbs'), 44);
});
t('拖动到顶 / 到底：落在边界上，已经在边界就原地（不震不回调）；超限的旧数据往回拖照常走、往外拖不动', () => {
  assert.equal(L.boundDetent(495, 505, 1, 0, 500), 500);
  assert.equal(L.boundDetent(500, 505, 1, 0, 500), 500);
  assert.equal(L.boundDetent(600, 602.5, 1, 0, 500), 600);
  assert.equal(L.boundDetent(600, 597.5, -1, 0, 500), 597.5);
  assert.equal(L.boundDetent(2.5, -2.5, -1, 0, 500), 0);
  assert.equal(L.boundDetent(0, -2.5, -1, 0, 500), 0);
});
// 防：时长横拖的档位在 10 分钟分界上走错（10:00 往下掉一整分钟、9:55 甩两档落到 10:05）、不齐的值不先吸档、拖到 0 以下
t('时长横拖一档：10 分钟以内 5 秒、以上 1 分钟；不在档上先吸到那个方向最近的一档；5 秒档往上停在分界，不到 0 以下', () => {
  const d = L.SS.durationStep;
  assert.equal(d(30, 1, 1), 35);
  assert.equal(d(30, -1, 2), 20);
  assert.equal(d(32, 1, 1), 35);
  assert.equal(d(32, -1, 2), 30);
  assert.equal(d(5, -1, 2), 0);
  assert.equal(d(0, -1, 1), 0);
  assert.equal(d(595, 1, 2), 600);
  assert.equal(d(600, -1, 1), 595);
  assert.equal(d(600, 1, 1), 660);
  assert.equal(d(1800, -1, 2), 1680);
  assert.equal(d(1830, 1, 1), 1860);
  assert.equal(d(660, -1, 2), 540);
});
t('配重片最重一格：± / 拖动到它为止，自动取整吸到它；不在格子上的最重一格按它以下最近的一格算', () => {
  const r = L.makeRounder(pinInfo, 'lbs', { ...lbCtx(5, 12.5), end: 52.5 }, false);
  assert.equal(r.stepToD(47.5, 1), 52.5);
  assert.equal(r.stepToD(52.5, 1), 52.5);
  assert.equal(r.stepToD(42.5, 1, 4), 52.5);
  assert.equal(r.snapD(60), 52.5);
  assert.equal(r.stepToD(52.5, -1), 47.5);
  const odd = L.makeRounder(pinInfo, 'lbs', { ...lbCtx(5, 12.5), end: 50 }, false);
  assert.equal(odd.stepToD(47.5, 1), 47.5);
  // 手打的超过最重一格照原样记（不是自动生成的）
  assert.equal(r.loadableD(60), false);
});
t('大图画哪一组、能不能写：选中的组 → 第一组待做（能写）；全做完又没选中画最后一组但不能写；选中做完的组能写', () => {
  const done = [{ id: 'a' }, { id: 'b' }];
  const half = [{ id: 'a' }, { id: 'b', ghost: true }, { id: 'c', ghost: true }];
  assert.deepEqual(L.heroFocus(done, null), { idx: 1, live: false });
  assert.deepEqual(L.heroFocus(done, 'a'), { idx: 0, live: true });
  assert.deepEqual(L.heroFocus(half, null), { idx: 1, live: true });
  assert.deepEqual(L.heroFocus(half, 'zz'), { idx: 1, live: true });
  assert.deepEqual(L.heroFocus([], null), { idx: -1, live: false });
});
t('换台：没动过的底稿从上一次的原值重取整，lb 台 ⇄ kg 台来回切回到原值；填过自重平移过的底稿之后从当前值算', () => {
  const ex = { id: 'e', name: '器械推肩', sets: [] };
  const lbRig = L.makeRounder(pinInfo, 'lbs', lbCtx(5, 12.5), false);
  const kgRig = L.makeRounder(pinInfo, 'kg', { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5, start: 0 }, false);
  const [s0] = L.roundPrefill([{ id: 's', weight: 17.5 * LB, reps: 8, ghost: true }], ex, lbRig);
  const back = L.reRoundPending(L.reRoundPending([s0], ex, kgRig), ex, lbRig);
  assert.equal(Math.round(back[0].weight * K * 100) / 100, 17.5);
  // 自重平移过：不再是从上一次纯换算来的
  const ctx = { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5 };
  const loaded = { id: 'e', name: '史密斯推肩', sets: [] };
  const bare = L.makeRounder({ kind: 'loaded' }, 'kg', ctx, false);
  const [p] = L.roundPrefill([{ id: 'p', weight: 40, reps: 8, ghost: true }], loaded, bare);
  const shifted = L.snapUntouched([p], loaded, L.makeRounder({ kind: 'loaded' }, 'kg', { ...ctx, tare: 15 }, false), 15);
  assert.equal(shifted[0].draftAuto, false);
  assert.equal(L.reRoundPending(shifted, loaded, L.makeRounder({ kind: 'loaded' }, 'kg', { ...ctx, tare: 15, oneSide: true }, false))[0].weight, 55);
});
t('配重片形式全馆一份（馆|~stack）：龙门架和固定器械看到同一份；旧键里的读的时候折进来；第一次存就整份落进新键、旧键清空', () => {
  const mach = { kind: 'pin', equipment: 'tagMachine', defId: 'leg_ext' };
  const cable = { kind: 'pin', equipment: 'tagCable', defId: 'pulldown' };
  assert.equal(L.LB.rigListKey('A', mach), 'A|~stack');
  assert.equal(L.LB.rigListKey('A', cable), 'A|~stack');
  assert.equal(L.LB.rigListKey('A', { kind: 'pair', equipment: 'tagDumbbell', defId: 'db_press' }), 'A|tagDumbbell');
  const r1 = { id: 'r1', v: 5, u: 'lbs', s: 12.5 };
  const r2 = { id: 'r2', v: 10, u: 'kg' };
  const r3 = { id: 'r3', v: 5, u: 'lbs', s: 2.5 };
  const db = { id: 'd1', v: 2.5, u: 'kg' };
  // 升级前的样子：龙门架共用一份、腿屈伸自己一份、11-13 前固定器械共用的一份；哑铃、别的馆不相干
  const old = { 'A|tagCable': [r1], 'A|tagMachine|leg_ext': [r3], 'A|tagMachine': [r2, r1], 'A|tagDumbbell': [db], 'B|tagCable': [{ id: 'x', v: 1, u: 'kg' }] };
  const ids = list => list.map(r => r.id).sort();
  // 新动作（没选过台）在哪种器材上都看到全馆的三种，同一个 id 只算一次
  assert.deepEqual(ids(L.LB.rigsOf(old, 'A', mach, undefined)), ['r1', 'r2', 'r3']);
  assert.deepEqual(ids(L.LB.rigsOf(old, 'A', cable, undefined)), ['r1', 'r2', 'r3']);
  assert.deepEqual(L.LB.rigsOf(old, 'A', { kind: 'pair', equipment: 'tagDumbbell' }, undefined), [db]);
  // 自定义器材的旧键认不出是不是配重片：只接这个动作选着的那一台
  const custom = { kind: 'pin', equipment: 'tag_custom', defId: 'c' };
  const withCustom = { ...old, 'A|tag_custom': [{ id: 'c1', v: 4, u: 'kg' }, { id: 'c2', v: 6, u: 'kg' }] };
  assert.deepEqual(ids(L.LB.rigsOf(withCustom, 'A', custom, 'c2')), ['c2', 'r1', 'r2', 'r3']);
  assert.deepEqual(ids(L.LB.rigsOf(withCustom, 'A', mach, undefined)), ['r1', 'r2', 'r3']);
  // 删掉 r2 存一次：新键只有剩下的两种，旧的配重片键清空（不清的话 r2 下次读又从旧键折回来）；哑铃、别的馆不动
  const saved = L.LB.rigsPatch(old, 'A', mach, [r1, r3]);
  assert.deepEqual(saved['A|~stack'], [r1, r3]);
  assert.deepEqual([saved['A|tagCable'], saved['A|tagMachine|leg_ext'], saved['A|tagMachine']], [[], [], []]);
  assert.deepEqual(saved['A|tagDumbbell'], [db]);
  assert.equal(saved['B|tagCable'].length, 1);
  assert.deepEqual(ids(L.LB.rigsOf(saved, 'A', cable, undefined)), ['r1', 'r3']);
  // 哑铃照旧只写自己的键
  assert.deepEqual(L.LB.rigsPatch(old, 'A', { kind: 'pair', equipment: 'tagDumbbell' }, []), { ...old, 'A|tagDumbbell': [] });
  // 各动作各建过一份同样刻度的：药丸排只出一枚，选着的那枚优先；起了名的各算各的
  const twin = { id: 't', v: 5, u: 'lbs', s: 12.5 };
  const named = { id: 'n', v: 5, u: 'lbs', s: 12.5, n: '高位下拉' };
  assert.deepEqual(ids(L.LB.distinctRigs([r1, twin, named, r2], '')), ['n', 'r1', 'r2']);
  assert.deepEqual(ids(L.LB.distinctRigs([r1, twin, named, r2], 't')), ['n', 'r2', 't']);
});

t('一级入口的药丸排只留和眼下这台同单位的：另一种单位的（含没存过台时那枚候选）要进设置才切得到', () => {
  const ids = l => l.map(r => r.id);
  const def = { id: '', v: 10, u: 'lbs' };
  const lb = { id: 'a', v: 5, u: 'lbs', s: 2.5 };
  const kg = { id: 'b', v: 5, u: 'kg' };
  const alt = { id: '~alt', v: 5, u: 'kg' };
  // 在默认（lb）上：kg 的那台和 kg 候选都不出
  assert.deepEqual(ids(L.LB.faceRigs([def, lb, kg], '', false)), ['', 'a']);
  assert.deepEqual(ids(L.LB.faceRigs([def, alt], '', false)), ['']);
  // 选着 kg 的那台：lb 的默认和 lb 的台不出，自己留着
  assert.deepEqual(ids(L.LB.faceRigs([def, lb, kg], 'b', false)), ['b']);
  // 选中的不在列表里（不该发生）：原样给，别把一排清空
  assert.deepEqual(ids(L.LB.faceRigs([def, kg], 'gone', false)), ['', 'b']);
  // 这个动作自己还没选过台：存过的台不分单位都出（lb 馆里的 kg 龙门架一点就定），没存的候选照旧不出
  assert.deepEqual(ids(L.LB.faceRigs([def, lb, kg], '', true)), ['', 'a', 'b']);
  assert.deepEqual(ids(L.LB.faceRigs([def, lb, kg], 'b', true)), ['', 'a', 'b']);
  assert.deepEqual(ids(L.LB.faceRigs([def, alt], '', true)), ['']);
});

// 10 lb 的加片在 kg 卡上改块数，按 kg 重存成 4.55 kg
t('改加片：只改块数时每块的重量和单位原样；改每块按给的单位存、块数留着；清空写墓碑；没有加片时改块数不凭空建一份', () => {
  const cur = { v: 10, u: 'lbs', n: 2 };
  assert.deepEqual(L.LB.nextAddon(cur, { n: 3 }), { v: 10, u: 'lbs', n: 3 });
  assert.deepEqual(L.LB.nextAddon(cur, { each: 1.25, u: 'kg' }), { v: 1.25, u: 'kg', n: 2 });
  assert.deepEqual(L.LB.nextAddon(undefined, { each: 2.5, u: 'kg' }), { v: 2.5, u: 'kg', n: 1 });
  assert.equal(L.LB.nextAddon(cur, { each: null, u: 'kg' }), '');
  assert.equal(L.LB.nextAddon(undefined, { n: 3 }), '');
});

t('龙门架动作在这个馆没选过台：跟这个馆龙门架上次选的那台；自己选过的（含明确选馆默认）、旧的按动作设置、固定器械都不跟', () => {
  const cable = { kind: 'pin', stack: 'cable' };
  const ck = L.LB.cablePickKey('F', cable);
  assert.equal(ck, 'F|~cable');
  // 固定器械每台不一样、挂片 / 哑铃没有这回事、没标馆：都没有这个键
  assert.equal(L.LB.cablePickKey('F', { kind: 'pin', stack: 'machine' }), null);
  assert.equal(L.LB.cablePickKey('F', { kind: 'loaded', stack: 'cable' }), null);
  assert.equal(L.LB.cablePickKey(undefined, cable), null);
  const picks = { 'F|row|': 'kg1', 'F|fly|': L.LB.DEF_RIG, 'F|~cable': 'kg1', 'G|~cable': 'lb9' };
  // 第一次在 F 练的龙门架动作、同一个动作的另一种做法：跟 kg 那台，算没选过
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|curl|', ck, false), { id: 'kg1', own: false });
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|row|v2', ck, false), { id: 'kg1', own: false });
  // 自己选过的照自己的；明确选过馆默认的不被带走
  assert.deepEqual(L.LB.rigPickOf({ ...picks, 'F|row|': 'lb2' }, 'F|row|', ck, false), { id: 'lb2', own: true });
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|fly|', ck, false), { id: '', own: true });
  // 旧的按动作设置排在跟来的前面；固定器械（没有键）、这个馆龙门架没选过：馆默认
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|curl|', ck, true), { id: '', own: true });
  assert.deepEqual(L.LB.rigPickOf(picks, 'F|press|', null, false), { id: '', own: false });
  assert.deepEqual(L.LB.rigPickOf(picks, 'H|curl|', L.LB.cablePickKey('H', cable), false), { id: '', own: false });
});

t('固定器械上挂哑铃 / 壶铃的台存在「馆|tagMachine~画法」：不再被当成配重片旧键折进配重片、也不被存配重片清掉（上架审查 gap-3#2）', () => {
  const db = { id: 'd1', v: 2, u: 'kg' };
  const st = { id: 's1', v: 5, u: 'kg', s: 5 };
  const pairM = { kind: 'pair', equipment: 'tagMachine' };
  const bellM = { kind: 'bell', equipment: 'tagMachine' };
  const pinC = { kind: 'pin', equipment: 'tagCable' };
  const all = L.LB.rigsPatch({ 'A|~stack': [st] }, 'A', pairM, [db]);
  assert.equal(L.LB.rigListKey('A', pairM), 'A|tagMachine~pair');
  assert.deepEqual(L.LB.rigsOf(all, 'A', pinC, undefined).map(r => r.id), ['s1']);
  const after = L.LB.rigsPatch(all, 'A', pinC, [st]);
  assert.deepEqual(L.LB.rigsOf(after, 'A', pairM, 'd1'), [db]);
  assert.deepEqual(L.LB.rigsOf(all, 'A', bellM, undefined), []);
});

t('名字作键的表只认自有键（上架审查 C09）：动作名是 constructor / toString 查不到继承来的函数，__proto__ 是普通的键', () => {
  const resolveMap = new Map([['Bench Press', '卧推']]);
  const resolveName = n => resolveMap.get(n) ?? n;
  const raw = JSON.parse('{"__proto__":["reps"],"卧推":["weight"],"Bench Press":["weight","reps"]}');
  const t2 = L.byDisplayName(raw, resolveName, () => false);
  for (const k of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', '__defineGetter__']) assert.equal(t2[k], undefined, k);
  assert.deepEqual(t2['__proto__'], ['reps']);
  assert.ok(Object.keys(t2).includes('__proto__'));
  assert.deepEqual(t2['卧推'], ['weight'], '键名正好等于显示名的那个说了算');
  assert.equal(L.ownValue(JSON.parse('{}'), 'constructor'), undefined);
  assert.equal(L.ownValue(JSON.parse('{"__proto__":"v1"}'), '__proto__'), 'v1');
});

t('馆名不能新带半角「|」（上架审查 C51：「力健」和「力健|二楼」的键前缀分不开）；全角放行，存量名字不改时照样能存', () => {
  assert.equal(L.GY.gymNameIssue('力健|二楼', '', ['力健']), 'pipe');
  assert.equal(L.GY.gymNameIssue('新|名', '老馆', ['老馆']), 'pipe');
  assert.equal(L.GY.gymNameIssue('力健｜二楼', '', []), null);
  assert.equal(L.GY.gymNameIssue('老馆|A', '老馆|A', ['老馆|A']), null);
  assert.equal(L.GY.gymNameIssue('  ', '', []), 'empty');
  assert.equal(L.GY.gymNameIssue('力健', '', ['力健']), 'taken');
});

// 防：加片按动作记块数、各组互相牵连（11-30 真机：第 3 组挂 2 块后第 4 组加不上、只挂 1 块的 59 被吸成 58、± 走出 58 / 55.5 的怪步）
t('配重片加片：开了就是更细的格子「插销格子 + 0…一共几块」，各组各挂各的；没开就是插销的格子；插销至少插在最轻一格；大图拆成插销 + 挂得最少的几块', () => {
  const base = { unit: 'lbs', plates: [], bar: 0, inc: 5, start: 5 };
  const use = (on, more = {}) => ({ ...base, ...more, addon: { each: 1.5, max: 2, on } });
  const walk = (ctx, n) => {
    const out = [5];
    while (out.length < n) out.push(L.LB.stepTo('pin', out.at(-1), 1, 1, ctx));
    return out;
  };
  // 5 + 5 lb、每块 1.5、两块
  assert.deepEqual(walk(use(true), 6), [5, 6.5, 8, 10, 11.5, 13]);
  assert.deepEqual(walk(use(false), 4), [5, 10, 15, 20], '没开加片：就是插销的格子');
  // 真机那一场：2.5 + 2.5 lb。挂 0 / 1 / 2 块的组同时都在格子上，谁挂多少不影响别的组
  const cable = { unit: 'lbs', plates: [], bar: 0, inc: 2.5, start: 2.5, addon: { each: 1.5, max: 2, on: true } };
  for (const w of [57.5, 59, 60.5]) assert.equal(L.LB.isLoadable('pin', w, cable), true, `${w} 挂得出`);
  assert.equal(L.LB.nearest('pin', 59.2, cable), 59, '只挂 1 块的 59 不会被吸成 58');
  assert.deepEqual(L.LB.splitStack(57.5, cable), { pin: 57.5, add: [] });
  assert.deepEqual(L.LB.splitStack(59, cable), { pin: 57.5, add: [1.5] });
  assert.deepEqual(L.LB.splitStack(60.5, cable), { pin: 57.5, add: [1.5, 1.5] });
  assert.deepEqual(L.LB.splitStack(60, cable), { pin: 60, add: [] }, '插销到得了的不算挂');
  assert.deepEqual(L.LB.splitStack(61.2, cable), { pin: 61.2, add: [] }, '拆不出来就全算插销');
  // 插销至少插在最轻一格：只挂加片不算一个重量
  assert.deepEqual(L.LB.bracket('pin', 3, use(true)), { lo: 5, hi: 5 });
  assert.equal(L.LB.stepTo('pin', 5, -1, 1, use(true)), 5);
  // 最重一格 50：往上只剩 50 + 1 块、50 + 2 块
  const capped = use(true, { end: 50 });
  assert.deepEqual(L.LB.bracket('pin', 51, capped), { lo: 50, hi: 51.5 });
  assert.deepEqual(L.LB.bracket('pin', 80, capped), { lo: 53, hi: 53 });
  assert.equal(L.LB.stepTo('pin', 53, 1, 1, capped), 53);
  // 馆的加片换到这台的单位按实重换算；块数存的是开关
  assert.deepEqual(L.LB.addonIn({ v: 1.25, u: 'kg', n: 2 }, 2, 'lbs'), { each: 2.75, max: 2, on: true });
  assert.deepEqual(L.LB.addonIn({ v: 1.25, u: 'kg', n: 2 }, 0, 'kg'), { each: 1.25, max: 2, on: false });
  assert.equal(L.LB.addonIn(undefined, 1, 'lbs'), undefined);
});

const ta = async (name, fn) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};

// ── 落盘失败要看得见（审查 E4 / F2）：db 写路径自己重试一次，仍失败派发事件；之后任意一次写成功复位 ──────
await ta('db 写入：rawPut 抛错先重试一次；两次都失败派发 db-write-failed 并照样 reject；之后写成功派发一次 db-write-ok，再成功不重复派发', async () => {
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

await ta('读库：开库报错时读 reject、只派发一次 db-read-failed，getter 跟着翻转；之后读成功派发 db-read-ok', async () => {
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

await ta('开库挂住：超时后读以 TimeoutError reject，下一次读重新开库（不卡在同一个 open 上）', async () => {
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

await ta('库是这次新建的（被系统清掉 / 数据损坏重建）而本机记着有训练：记下丢失标记；新装、重置过（水位 0）、正常升级都不记', async () => {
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

// ── 编辑旧训练的草稿槽（上架审查 C28）：被杀后重开只接回「还对得上原记录、真改过」的草稿，坏槽不让启动崩 ──────────
t('编辑草稿槽：对得上原记录且改过才接回；原记录被改 / 没了 / 槽坏了 / 没改动都不接回；删光动作的草稿也接回', () => {
  // 防的错：不校验就接回，会把启动迁移改过的原记录盖回旧样子（旧数据复活）、坏行让启动抛错、没改动也停在编辑页
  const orig = {
    id: 'w1', title: '腿日', date: '2026-11-20T09:00:00.000Z', gym: '甲馆', notes: '备注', tags: [],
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

t('计划草稿：坏 JSON、旧弹窗留下的草稿（存的是计划行，不是卡）、exercises 形状不对的条目跳过，不抛；写一条不动别的，删到空就移除键', () => {
  // 防的错：草稿从 localStorage 读回来直接放上工作台 —— 一条坏的让计划打不开，旧格式的行（没有 sets）放上去训练页直接崩
  const ok = { v: 3, rev: '', title: 't', date: '2026-11-24', exercises: [{ id: 'x', name: '深蹲', category: 'STRENGTH', sets: [] }], notes: '' };
  assert.deepEqual(L.PD.parsePlanDrafts('{bad'), {});
  assert.deepEqual(L.PD.parsePlanDrafts(null), {});
  assert.deepEqual(L.PD.parsePlanDrafts('[1]'), {});
  const old = { unit: 'kg', title: 't', date: '2026-11-24', exercises: [{ id: 'x', name: '深蹲', targetSets: 3 }], notes: '' };
  const got = L.PD.parsePlanDrafts(JSON.stringify({ a: ok, b: old, c: { ...ok, exercises: 'x' }, d: { ...ok, exercises: [null] }, e: 3, f: { ...ok, exercises: [{ id: 'x', name: '深蹲' }] } }));
  assert.deepEqual(Object.keys(got), ['a']);
  localStorage.clear();
  L.PD.writePlanDraft('a', ok);
  L.PD.writePlanDraft('new', { ...ok, title: 'n' });
  L.PD.writePlanDraft('a', null);
  assert.equal(L.PD.readPlanDraft('new')?.title, 'n');
  assert.equal(L.PD.readPlanDraft('a'), undefined);
  L.PD.writePlanDraft('new', null);
  assert.equal(localStorage.getItem(L.PD.PLAN_DRAFTS_KEY), null);
});

// 防：版本里算进了状态 / updatedAt —— 计划卡上点一下「标为已跳过」、或者照计划练完标了完成，没保存的草稿就再也接不回；
//     版本里漏了内容 —— 别的设备把这份计划改了，本机的旧草稿照样接回来、保存时盖掉那边的改动
t('计划草稿的版本：只跟内容走（名字、日期、备注、各行）；状态、计划关联、updatedAt 变了不算', () => {
  const row = { id: 'r0', name: '深蹲', category: 'STRENGTH', variantId: '' };
  const p = { id: 'sw_1', date: '2026-12-08', title: '腿日', notes: '', exercises: [row], status: 'planned', updatedAt: 'a' };
  const rev = L.PB.planRev(p);
  assert.equal(L.PB.planRev({ ...p, status: 'skipped', updatedAt: 'b' }), rev);
  assert.equal(L.PB.planRev({ ...p, status: 'completed', linkedWorkoutId: 'w1', updatedAt: 'c' }), rev);
  assert.equal(L.PB.planRev(JSON.parse(JSON.stringify(p))), rev, '存取一趟不变');
  for (const over of [{ title: '腿' }, { date: '2026-12-09' }, { notes: 'x' }, { exercises: [] }, { exercises: [{ ...row, sets: [{ id: 'p0', weight: 100, reps: 5 }] }] }, { exercises: [row, { ...row, id: 'r1' }] }])
    assert.notEqual(L.PB.planRev({ ...p, ...over }), rev, JSON.stringify(over));
});

// 防：清过头 —— 新建到一半的草稿（不对着哪一行）被当成没主的清掉；漏清 —— 删掉的计划 / 模板留下的草稿永远占着存储
t('清计划草稿：对的那一份、当底的那份模板不在了才清；纯新建的、还在的不动', () => {
  const d = { v: 3, rev: '', title: '', date: '2026-12-05', exercises: [], notes: '' };
  localStorage.clear();
  const keys = ['new', 'tpl:new', 'sw_a', 'tpl:sw_t', 'new+sw_t', 'sw_gone', 'tpl:sw_gone2', 'new+sw_gone2'];
  for (const k of keys) L.PD.writePlanDraft(k, d);
  const left = () => keys.filter(k => L.PD.readPlanDraft(k));
  assert.equal(left().length, keys.length);
  L.PD.prunePlanDrafts(new Set(['sw_a', 'sw_t']));
  assert.deepEqual(left(), ['new', 'tpl:new', 'sw_a', 'tpl:sw_t', 'new+sw_t']);
  L.PD.prunePlanDrafts(new Set());
  assert.deepEqual(left(), ['new', 'tpl:new']);
  localStorage.clear();
});

// ── 忘了结束的训练要真的过期（审查 Fm0）：内容没变的自动落盘不重写、不刷新 updatedAt ──────────
await ta('工作台落盘：接回来的那场只切后台 / 列表刷新不重写；改了内容才写并刷新 updatedAt；写失败下次同一份照原 updatedAt 重写；13 小时没改过的不再接回', async () => {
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

// ── 一台器械换单位 / 关设置时收掉白加的台（审查 B4、B5）──────────────────
/** 去掉换单位前那份（IncSpec.was）：换算值照旧比，记没记 was 由 C48 那条管 */
const noWas = ({ was: _w, ...rest }) => rest;
t('换这一台的单位：最轻一格没单独设过（＝一档）跟新的一档走，不出现「11 + 10 lb」；设过的按实重换算；最重一格照换', () => {
  assert.deepEqual(noWas(L.LB.rigInUnit({ v: 5, u: 'kg', s: 5 }, 'lbs')), { v: 10, u: 'lbs', s: undefined, e: undefined });
  assert.deepEqual(noWas(L.LB.rigInUnit({ v: 5, u: 'kg' }, 'lbs')), { v: 10, u: 'lbs', s: undefined, e: undefined });
  assert.deepEqual(noWas(L.LB.rigInUnit({ v: 2.5, u: 'kg', s: 5, e: 50 }, 'lbs')), { v: 5, u: 'lbs', s: 11, e: 110.25 });
  assert.deepEqual(noWas(L.LB.rigInUnit({ v: 5, u: 'lbs', s: 12.5 }, 'kg')), { v: 2.5, u: 'kg', s: 5.65, e: undefined });
});
// 防 C48：换单位只做单向换算（吸到最近的档位），换过去再换回来回不到原值
t('换这一台的单位再换回：中间没改过就原样还原（12.5 起每格 5、每格 15、最重 200……）；改过的按改过的换算（上架审查 C48）', () => {
  const clean = x => Object.fromEntries(Object.entries(noWas(x)).filter(([, v]) => v !== undefined));
  const specs = [
    { v: 5, u: 'lbs', s: 12.5 }, { v: 15, u: 'lbs' }, { v: 5, u: 'lbs', s: 12.5, e: 200 },
    { v: 15, u: 'kg' }, { v: 20, u: 'kg' }, { v: 1, u: 'kg', s: 3 }, { v: 2.5, u: 'kg', s: 5, e: 50 },
  ];
  for (const c of specs) {
    const back = L.LB.rigInUnit(L.LB.rigInUnit(c, c.u === 'kg' ? 'lbs' : 'kg'), c.u);
    assert.deepEqual(clean(back), c, JSON.stringify(c));
    assert.equal(back.was, undefined, '还原出来的不再挂着 was');
  }
  // 记下的只有刻度字段：台的 id / 名字不能进 was（馆档案「存的形式」会把补丁铺到每一台刻度一样的上）
  assert.deepEqual(L.LB.rigInUnit({ id: 'r1', n: '左边', v: 15, u: 'lbs' }, 'kg').was, { v: 15, u: 'lbs' });
  // 换过去之后把每格改成 10 kg 再换回：按改过的换算（20 lb、起始按实重），不拿旧的那份盖掉
  const edited = { ...L.LB.rigInUnit({ v: 5, u: 'lbs', s: 12.5 }, 'kg'), v: 10 };
  const back = L.LB.rigInUnit(edited, 'lbs');
  assert.equal(back.v, 20);
  assert.notEqual(back.s, 12.5);
});

t('关设置时收台：只收「＋」出来、没起名、和默认或前面某台一模一样的；选着它的改指那一台；配重片没设最轻一格按一档比', () => {
  const def = { v: 5, u: 'kg' };
  const a = { id: 'a', v: 5, u: 'kg', s: 5 };
  const b = { id: 'b', v: 10, u: 'lbs' };
  const b2 = { id: 'b2', v: 10, u: 'lbs', s: 10 };
  const named = { id: 'n', v: 5, u: 'kg', s: 5, n: '左边' };
  const fresh = new Set(['a', 'b2', 'n']);
  assert.deepEqual(L.LB.dropTwins([a, b, b2, named], fresh, def, 'b2', true), { list: [b, named], pick: 'b' });
  assert.deepEqual(L.LB.dropTwins([a], fresh, def, 'a', true), { list: [], pick: '' });
  // 不是这次加的（别的动作可能选着它）不动
  assert.deepEqual(L.LB.dropTwins([a, b, b2], new Set(), def, 'a', true), { list: [a, b, b2], pick: 'a' });
  // 改过刻度的留着
  const a2 = { ...a, v: 2.5 };
  assert.deepEqual(L.LB.dropTwins([a2], fresh, def, 'a', true), { list: [a2], pick: 'a' });
  // 不是配重片：没有最轻一格，s 不补
  assert.deepEqual(L.LB.dropTwins([{ id: 'a', v: 2.5, u: 'kg' }], fresh, { v: 2.5, u: 'kg' }, 'a', false), { list: [], pick: '' });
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

t('身体指标改日期：同一天原样返回（不动钟点、不改写原串）；换一天落在那天、钟点照旧', () => {
  const base = new Date(2026, 10, 16, 0, 49, 9, 434).toISOString();
  assert.equal(L.ML.moveToLocalDay(base, '2026-11-16'), base);
  const moved = new Date(L.ML.moveToLocalDay(base, '2026-06-11'));
  assert.deepEqual(
    [moved.getFullYear(), moved.getMonth(), moved.getDate(), moved.getHours(), moved.getMinutes(), moved.getSeconds()],
    [2026, 5, 11, 0, 49, 9],
  );
});

t('身体指标卡面：按记录日期取最新，后补记的旧日期不顶上来；变化量对上一条；单位不同 / 只有一条不出', () => {
  const m = (id, name, value, unit, date) => ({ id, userId: 'u', name, value, unit, date });
  // 39 先录、37 是后来补记到 6 月的（id 更大）：卡面仍是 39
  const out = L.ML.latestByMetric([
    m('3', '臂围', 39, 'cm', '2026-11-16T05:49:09.434Z'),
    m('9', '臂围', 37, 'cm', '2026-06-11T10:31:50.495Z'),
    m('1', '身高', 184, 'cm', '2026-05-22T07:40:19.466Z'),
    m('4', '腰围', 31.5, 'in', '2026-07-01T00:00:00.000Z'),
    m('5', '腰围', 80.3, 'cm', '2026-08-01T00:00:00.000Z'),
    m('6', '体脂', 15.2, '%', '2026-08-01T00:00:00.000Z'),
    m('7', '体脂', 14.9, '%', '2026-09-01T00:00:00.000Z'),
  ]);
  assert.deepEqual(out.map(x => [x.name, x.value, x.delta]), [
    ['身高', 184, null],
    ['臂围', 39, 2],
    ['腰围', 80.3, null],
    ['体脂', 14.9, -0.3],
  ]);
});

// 防 C76：图表把 cm 和 in 的点画在同一根线上（38、15.2、39 连成锯齿），和卡面的 delta 规则不一致
t('身体指标图表：按日期排，只留和最新一条同单位的点；全部同单位时全留', () => {
  const m = (id, value, unit, date) => ({ id, userId: 'u', name: '臂围', value, unit, date });
  const mixed = [m('a', 38, 'cm', '2026-06-01T00:00:00Z'), m('b', 15.2, 'in', '2026-08-01T00:00:00Z'), m('c', 39, 'cm', '2026-07-01T00:00:00Z')];
  const s1 = L.BS.metricPoints(mixed, '臂围');
  assert.equal(s1.unit, 'in');
  assert.deepEqual(s1.points.map(p => p.v), [15.2]);
  const s2 = L.BS.metricPoints([...mixed, m('d', 15.4, 'in', '2026-09-01T00:00:00Z')], '臂围');
  assert.deepEqual(s2.points.map(p => p.v), [15.2, 15.4]);
  const same = [m('a', 38, 'cm', '2026-06-01T00:00:00Z'), m('c', 39, 'cm', '2026-07-01T00:00:00Z'), m('b', 37, 'cm', '2026-05-01T00:00:00Z')];
  assert.deepEqual(L.BS.metricPoints(same, '臂围').points.map(p => p.v), [37, 38, 39]);
});

// 防 C79：输入 waist 另起一项、和已有的 Waist 分成两张卡；整项改名没有入口
t('身体指标名字：只差大小写 / 空白的并到已有那项；整项改名只动那一项的行、id 不变；改成同名不写库', () => {
  const m = (id, name) => ({ id, userId: 'u', name, value: 1, unit: 'cm', date: '2026-06-01T00:00:00Z' });
  const ms = [m('1', 'Waist'), m('2', '腰围'), m('3', 'waist'), m('4', 'waist'), m('5', '臂围')];
  assert.equal(L.ML.canonicalMetricName(ms, ' WAIST '), 'Waist');
  assert.equal(L.ML.canonicalMetricName(ms, '臂围 '), '臂围');
  assert.equal(L.ML.canonicalMetricName(ms, '小腿'), '小腿');
  const now = '2026-11-24T00:00:00.000Z';
  const rename = (from, to) => L.ML.metricRename(ms, [], from, to, now).rows;
  const out = rename('waist', 'WAIST');
  assert.deepEqual(out.map(r => [r.id, r.name, r.updatedAt]), [['3', 'Waist', now], ['4', 'Waist', now]]);
  assert.deepEqual(rename('腰围', '腰围 '), []);
  assert.deepEqual(rename('腰围', '   '), [], '空名字不写');
});

// 防 I-07：卡面把 cm / CM 都写成 CM，曲线、变化量、目标却当成两种单位，一条大小写不同整段历史就从图上消失
t('身体指标单位：比较不分大小写和首尾空白（变化量、曲线、目标三处同一口径），存下来的字符串不动', () => {
  const m = (id, value, unit, day) => ({ id, userId: 'u', name: '腰围', value, unit, date: `2026-06-0${day}T00:00:00Z` });
  const ms = [m('a', 86, 'cm', 1), m('b', 85, ' cm', 2), m('c', 84, 'CM', 3)];
  const [glance] = L.ML.latestByMetric(ms);
  assert.deepEqual([glance.delta, glance.unit], [-1, 'CM']);
  assert.deepEqual(L.BS.metricPoints(ms, '腰围').points.map(p => p.v), [86, 85, 84]);
  const goal = { id: 'g', userId: 'u', type: 'measure', title: '腰围', measure: { name: '腰围', unit: 'cm' }, targetValue: 84, unit: 'cm', startDate: '2026-06-01T12:00:00Z' };
  assert.deepEqual([viewOf(goal, { measurements: ms }).current, viewOf(goal, { measurements: ms }).done], [84, true]);
  // 表单里点回同一项（现在最新一条写的是 CM）不算换了绑定，起点不重算
  const saved = L.G.buildGoal({ ...L.G.draftOf(goal), measure: { name: '腰围', unit: 'CM' } }, goal, { id: 'x', userId: 'u', now: '2026-07-01T00:00:00Z' });
  assert.equal(saved.startDate, goal.startDate);
});

// 防 I-04 / I-11：改名、并入只改记录不改目标，卡上变成「还没有记录」、已达成也没了；并入拆不回却不问
t('身体指标整项改名：绑这一项的目标同一步改指过去（自动名跟着换、起点不动）；撞上已有指标报出并入的两边条数', () => {
  const m = (id, name, value, day) => ({ id, userId: 'u', name, value, unit: 'cm', date: `2026-06-0${day}T00:00:00Z` });
  const goal = (id, name, title) => ({ id, userId: 'u', type: 'measure', title, measure: { name, unit: 'cm' }, targetValue: 84, unit: 'cm', startDate: '2026-06-01T12:00:00Z', updatedAt: '2026-06-01T12:00:00Z' });
  const ms = [m('1', '腰围', 86, 1), m('2', '腰围', 84, 2), m('3', '臂围', 39, 1)];
  const goals = [goal('g1', '腰围', '腰围'), goal('g2', '腰围', '夏天前'), goal('g3', '臂围', '臂围'), { id: 'g4', type: 'weight', title: '腰围', targetValue: 70 }];
  const now = '2026-12-08T00:00:00.000Z';

  const renamed = L.ML.metricRename(ms, goals, '腰围', '腰', now);
  assert.deepEqual(renamed.goals.map(g => [g.id, g.measure.name, g.title, g.startDate, g.updatedAt]), [
    ['g1', '腰', '腰', '2026-06-01T12:00:00Z', now],
    ['g2', '腰', '夏天前', '2026-06-01T12:00:00Z', now],
  ]);
  assert.equal(renamed.merge, null);
  const after = ms.map(x => renamed.rows.find(r => r.id === x.id) ?? x);
  assert.deepEqual([viewOf(renamed.goals[0], { measurements: after }).current, viewOf(renamed.goals[0], { measurements: after }).done], [84, true]);

  const merged = L.ML.metricRename(ms, goals, '腰围', ' 臂围', now);
  assert.deepEqual(merged.merge, { into: '臂围', fromCount: 2, intoCount: 1 });
  assert.deepEqual(merged.goals.map(g => g.measure.name), ['臂围', '臂围']);

  // 历史数据里「Waist」「waist」是两项：改一项不把绑另一项的目标带走
  const two = [m('1', 'Waist', 86, 1), m('2', 'waist', 84, 2)];
  assert.deepEqual(L.ML.metricRename(two, [goal('a', 'Waist', 'x'), goal('b', 'waist', 'y')], 'waist', 'Hip', now).goals.map(g => g.id), ['b']);
});

// 防 I-04：指标整项删掉后目标卡写「还没有记录」，让人以为再记一条就好
t('身体指标目标：那一项一条记录都没有了报 missing；有记录只是单位对不上的仍是「还没有记录」', () => {
  const goal = { id: 'g', userId: 'u', type: 'measure', title: '腰围', measure: { name: '腰围', unit: 'cm' }, targetValue: 84, unit: 'cm', startDate: '2026-06-01T12:00:00Z' };
  assert.equal(viewOf(goal, { measurements: [] }).missing, true);
  const inch = viewOf(goal, { measurements: [{ id: '1', name: '腰围', value: 33, unit: 'in', date: '2026-06-02T00:00:00Z' }] });
  assert.deepEqual([inch.missing, inch.current], [undefined, null]);
});


// ---- 身体数据：区间读数、均线、一次记几项（src/utils/bodySeries.ts）----
const bp = (day, v, id = `p${day}`) => ({ id, ts: new Date(2026, 0, 1, 8).getTime() + day * 86400000, v });

// 防：区间变化拿窗口外的旧记录当起点（3 个月的变化里混进半年前的数）；只有一条时写成「变化 0」
t('身体数据区间读数：变化＝窗口里末条 − 首条，窗口外的不算；只有一条不出变化；没有记录＝ null', () => {
  const pts = [bp(0, 90), bp(100, 82), bp(110, 81.26), bp(120, 80.5)];
  const s = L.BS.windowStats(pts, bp(95, 0).ts, Infinity);
  assert.deepEqual([s.change, s.days, s.min, s.max], [-1.5, 20, 80.5, 82]);
  assert.equal(L.BS.windowStats(pts, bp(115, 0).ts, Infinity).change, null);
  assert.equal(L.BS.windowStats(pts, bp(200, 0).ts, Infinity), null);
});

// 防：每周变化用「末 − 首」算，最后一天的波动就把一个月的速度带偏；点太少、隔太短时也照给
t('身体数据每周变化：按整段的斜率算，不被最后一条带偏；不足 3 条或隔不到 14 天不给', () => {
  // 每天 −0.1，最后一条突然 +1：斜率仍接近 −0.7 / 周，末 − 首会算成 −0.4
  const pts = Array.from({ length: 29 }, (_, d) => bp(d, 80 - d * 0.1));
  pts[28] = bp(28, 80 - 2.8 + 1);
  const w = L.BS.windowStats(pts, 0, Infinity).perWeek;
  assert.ok(w <= -0.5 && w >= -0.7, `每周 ${w}`);
  assert.equal(L.BS.windowStats([bp(0, 80), bp(20, 79)], 0, Infinity).perWeek, null, '只有两条');
  assert.equal(L.BS.windowStats([bp(0, 80), bp(5, 79.5), bp(10, 79)], 0, Infinity).perWeek, null, '隔 10 天');
  assert.equal(L.BS.windowStats([bp(0, 80), bp(7, 79.5), bp(14, 79)], 0, Infinity).perWeek, -0.5);
});

// 防：一周称一次的人也画均线（和原线重合，白占一根线）；均线把 7 天以前的也平均进去
t('身体数据 7 天均线：每点＝往前 7 天内各次的平均；画出来的那段称得不密（不足 8 条、多数点 7 天内凑不齐 3 次）不画', () => {
  const daily = Array.from({ length: 10 }, (_, d) => bp(d, d % 2 ? 81 : 80));
  const m = L.BS.trailingMean(daily, 0, Infinity);
  assert.equal(m.length, 10);
  assert.equal(m[0], 80);
  assert.equal(m[1], 80.5);
  // 第 9 天的窗口是第 2–9 天（8 条：4 条 80、4 条 81），第 0、1 天已经出窗
  assert.equal(m[9], 80.5);
  assert.equal(L.BS.trailingMean(daily.slice(0, 7), 0, Infinity), null, '不足 8 条');
  assert.equal(L.BS.trailingMean(Array.from({ length: 10 }, (_, i) => bp(i * 8, 80 + i)), 0, Infinity), null, '8 天一称');
  assert.equal(L.BS.trailingMean(Array.from({ length: 10 }, (_, i) => bp(i * 4, 80 + i)), 0, Infinity), null, '4 天一称：7 天内只有两次');
  assert.ok(L.BS.trailingMean(Array.from({ length: 12 }, (_, i) => bp(i * 2, 80 + i)), 0, Infinity), '隔天称：画');
  // 以前一个月称一次、最近 10 天天天称：只看最近这段有均线（第一个点的平均带上窗口之前的那条不算数），看全部没有
  const mixed = [...Array.from({ length: 12 }, (_, i) => bp(i * 30, 85)), ...Array.from({ length: 10 }, (_, i) => bp(400 + i, 80))];
  assert.equal(L.BS.trailingMean(mixed, 0, Infinity), null);
  const recent = L.BS.trailingMean(mixed, bp(400, 0).ts, Infinity);
  assert.deepEqual([recent.length, recent[21]], [22, 80]);
});

// 防：图拖回到去年那一段，上面的「变化 / 最低 / 最高」还把今年的记录算进去；均线画不画还看着窗口右边之外的点
t('身体数据读数跟着窗口两头走：窗口右边之外的记录不进变化、高低和每周；均线密不密只看窗口里这一段', () => {
  const pts = [bp(0, 90), bp(10, 88), bp(20, 86), bp(30, 84), bp(100, 60)];
  const s = L.BS.windowStats(pts, bp(5, 0).ts, bp(35, 0).ts);
  assert.deepEqual([s.change, s.days, s.min, s.max, s.perWeek], [-4, 20, 84, 88, -1.4]);
  assert.equal(L.BS.windowStats(pts, bp(40, 0).ts, bp(90, 0).ts), null, '拖到中间那段空档');
  // 前 10 天天天称、之后一个月称一次：只看前 10 天有均线，窗口拖到后面稀的那段没有
  const mixed = [...Array.from({ length: 10 }, (_, i) => bp(i, 80)), ...Array.from({ length: 12 }, (_, i) => bp(40 + i * 30, 85))];
  assert.ok(L.BS.trailingMean(mixed, 0, bp(9, 1).ts), '只看密的那段');
  assert.equal(L.BS.trailingMean(mixed, 0, Infinity), null, '看全部');
  assert.equal(L.BS.trailingMean(mixed, bp(30, 0).ts, Infinity), null, '只看稀的那段');
});

// 防：窗口外的点进了图（只能靠裁切挡住，裁切会把贴着右边缘的线尾读数切掉一半）；线在窗口里凭空开始；补点被当成一次记录来点读
t('趋势图窗口里的那一串：点全在窗口里，线出窗口的地方在边上补一个插值点；补点不算记录；有均线时补点只带均线；最后一条压在右边上时它就是线尾', () => {
  const pts = [bp(0, 80), bp(10, 82), bp(20, 81), bp(30, 85)];
  const at = d => bp(d, 0).ts;
  const s = L.BS.windowSeries(pts, null, at(5), at(25));
  assert.deepEqual(s.data.map(d => [d.ts, d.val, d.edge]), [[at(5), 81, true], [at(10), 82, undefined], [at(20), 81, undefined], [at(25), 83, true]]);
  assert.deepEqual([s.shown.map(d => d.val), s.lastIndex], [[82, 81], 2]);
  // 窗口落在两条记录之间：没有记录，线照样穿过去
  const gap = L.BS.windowSeries(pts, null, at(12), at(18));
  assert.deepEqual([gap.data.map(d => Math.round(d.val * 10) / 10), gap.shown.length, gap.lastIndex], [[81.8, 81.2], 0, -1]);
  // 最后一条正好在窗口右边上：右边不补点，线尾读数挂在这一条上
  const tail = L.BS.windowSeries(pts, null, at(25), at(30));
  assert.deepEqual([tail.data.map(d => d.val), tail.lastIndex, tail.data[1].edge], [[83, 85], 1, undefined]);
  assert.deepEqual(L.BS.windowSeries(pts, null, at(40), at(50)).data, [], '最后一条之后：没有线');
  const m = L.BS.windowSeries(pts, [80, 81, 81, 82], at(5), at(25));
  assert.deepEqual(m.data.map(d => [d.val, d.avg]), [[undefined, 80.5], [82, 81], [81, 81], [undefined, 81.5]]);
  assert.ok(s.data.every(d => d.ts >= at(5) && d.ts <= at(25)), '有点落在窗口外');
});

// 防：预计日期拿半年前的速度估（或跟着图上的窗口跳）；方向反了还硬算出一个日期；两条记录、两个月没称也敢估；速度慢到一年开外还写出某年某月某日
t('体重目标预计哪天到：只按最近 4 周的斜率从最新一条往后推；方向反了或没在动＝到不了；记录不够、最近没称、已经到了、一年开外都不说', () => {
  const now = bp(60, 0).ts;
  // 前 30 天每天 −0.5，最近 28 天每天 −0.1：只按后面这段。最新一条是第 60 天的 81.2
  const pts = [...Array.from({ length: 30 }, (_, d) => bp(d, 100 - d * 0.5)), ...Array.from({ length: 29 }, (_, d) => bp(32 + d, 84 - d * 0.1))];
  const eta = L.BS.goalEta(pts, 79.2, now);
  assert.equal(eta.kind, 'eta');
  assert.equal(Math.round((eta.ts - bp(60, 0).ts) / 86400000), 20, '还差 2、每天 0.1 → 20 天后');
  assert.deepEqual(L.BS.goalEta(pts, 90, now), { kind: 'away' }, '在减，目标却在上面');
  assert.deepEqual(L.BS.goalEta(Array.from({ length: 29 }, (_, d) => bp(32 + d, 80)), 79, now), { kind: 'away' }, '没在动');
  assert.equal(L.BS.goalEta(pts.slice(-2), 79.2, now), null, '只有两条');
  assert.equal(L.BS.goalEta(pts.slice(-10), 79.2, now), null, '隔不到 14 天');
  assert.equal(L.BS.goalEta(pts, 79.2, bp(120, 0).ts), null, '最近 4 周没称');
  assert.equal(L.BS.goalEta(pts, 81.2, now), null, '已经到了');
  // 一年以内才给日期：再远的，多半是把称重的日常起伏当成了走向（每周不到 0.1 推出一年半后的某一天）
  assert.equal(L.BS.goalEta(pts, 51.2, now).kind, 'eta', '还差 30、每天 0.1 → 300 天');
  assert.equal(L.BS.goalEta(pts, 31.2, now), null, '还差 50 → 500 天，一年开外');
});

// ---- 趋势图的时间窗口（src/utils/chartWindow.ts）----
const CW_DAY = 86400000;
const CW_NOW = new Date(2026, 11, 16, 12).getTime();

// 防：拖到头之后窗口被挤窄（越拖越放大）；捏到底缩成一条缝或放大到没有记录的年份；手指按着的那一天从指下滑走
t('时间窗口摆放：按住的时刻跟着手指走；出界整段推回、宽度不变；宽度夹在最窄宽度（身体一周、动作一个月）和全部之间', () => {
  const bounds = { start: CW_NOW - 400 * CW_DAY, end: CW_NOW, minSpan: L.CW.SPAN_WEEK };
  const w = L.CW.placeWindow(30 * CW_DAY, CW_NOW - 100 * CW_DAY, 0.5, bounds);
  assert.deepEqual([w.start, w.end], [CW_NOW - 115 * CW_DAY, CW_NOW - 85 * CW_DAY]);
  // 往右拖过了今天：停在今天，还是 30 天宽
  const right = L.CW.placeWindow(30 * CW_DAY, CW_NOW - 5 * CW_DAY, 0.1, bounds);
  assert.deepEqual([right.start, right.end], [CW_NOW - 30 * CW_DAY, CW_NOW]);
  const left = L.CW.placeWindow(30 * CW_DAY, bounds.start + CW_DAY, 0.9, bounds);
  assert.deepEqual([left.start, left.end], [bounds.start, bounds.start + 30 * CW_DAY]);
  // 捏到底：一周；张到头：全部
  const tight = L.CW.placeWindow(CW_DAY, CW_NOW - 100 * CW_DAY, 0.5, bounds);
  assert.equal(tight.end - tight.start, 7 * CW_DAY);
  assert.equal(tight.start + 3.5 * CW_DAY, CW_NOW - 100 * CW_DAY, '缩到底时按住的时刻还在指下');
  const lift = L.CW.placeWindow(CW_DAY, CW_NOW - 100 * CW_DAY, 0.5, { ...bounds, minSpan: L.CW.SPAN_MONTH });
  assert.equal(lift.end - lift.start, 30 * CW_DAY, '动作图缩到底是一个月');
  assert.deepEqual(L.CW.placeWindow(9999 * CW_DAY, CW_NOW - 100 * CW_DAY, 0.5, bounds), { start: bounds.start, end: bounds.end });
});

// 防：刚记了两条的人点「1 年」，图上是一整年的空白加右下角两个点；只记了一条时窗口宽度是 0（除零）
t('时间窗口档位：比记录还长的档位只到最早那条之前一点；记录不足一周也有一周宽；档位都截止到现在', () => {
  const b = L.CW.windowBounds(CW_NOW - 50 * CW_DAY, CW_NOW, L.CW.SPAN_WEEK);
  const whole = { start: CW_NOW - 52 * CW_DAY, end: CW_NOW };
  assert.deepEqual(L.CW.presetWindow('1y', b), whole);
  assert.deepEqual(L.CW.presetWindow('all', b), whole);
  assert.deepEqual(L.CW.presetWindow('1m', b), { start: CW_NOW - 30 * CW_DAY, end: CW_NOW });
  assert.deepEqual(L.CW.presetWindow('1w', b), { start: CW_NOW - 7 * CW_DAY, end: CW_NOW });
  const fresh = L.CW.windowBounds(CW_NOW - 3600000, CW_NOW, L.CW.SPAN_WEEK);
  assert.equal(fresh.end - fresh.start, 7 * CW_DAY);
  assert.deepEqual(L.CW.presetWindow('3m', fresh), { start: fresh.start, end: fresh.end });
  const liftFresh = L.CW.windowBounds(CW_NOW - 3600000, CW_NOW, L.CW.SPAN_MONTH);
  assert.equal(liftFresh.end - liftFresh.start, 30 * CW_DAY, '只练过一场的动作也有一个月宽');
});

// 防：刻度按窗口等分（拖动时刻度不动、字在换）；窗口一宽刻度挤成一排；跨年看不出是哪一年
t('时间轴刻度：落在日历上、拖动不换位置；一周到十年都是 2–6 个且都在窗口里；月刻度一月带年份', () => {
  const mid = t0 => new Date(t0).getHours() === 0 && new Date(t0).getMinutes() === 0;
  for (const days of [7, 10, 30, 60, 91, 183, 365, 800, 2000, 3650]) {
    const win = { start: CW_NOW - days * CW_DAY, end: CW_NOW };
    const { ticks } = L.CW.calendarTicks(win, true);
    assert.ok(ticks.length >= 2 && ticks.length <= 6, `${days} 天：${ticks.length} 个刻度`);
    assert.ok(ticks.every(x => x >= win.start && x <= win.end && mid(x)), `${days} 天：刻度出界或不在零点`);
  }
  // 往回拖 3 天：两个窗口都看得到的那几天，刻度是同一批
  const a = L.CW.calendarTicks({ start: CW_NOW - 30 * CW_DAY, end: CW_NOW }, true).ticks;
  const b = L.CW.calendarTicks({ start: CW_NOW - 33 * CW_DAY, end: CW_NOW - 3 * CW_DAY }, true).ticks;
  const shared = a.filter(x => x <= CW_NOW - 3 * CW_DAY);
  assert.ok(shared.length >= 2 && shared.every(x => b.includes(x)), '拖动后刻度换了位置');
  assert.ok(a.every(x => new Date(x).getDay() === 1), '按周的刻度落在周一');
  const year = L.CW.calendarTicks({ start: new Date(2025, 9, 1).getTime(), end: new Date(2026, 3, 1).getTime() }, true);
  assert.deepEqual(year.ticks.map(year.format), ['11月', '26年1月', '3月']);
  const week = L.CW.calendarTicks({ start: new Date(2026, 11, 9, 12).getTime(), end: CW_NOW }, false);
  assert.deepEqual(week.ticks.map(week.format), ['Dec 10', 'Dec 12', 'Dec 14', 'Dec 16']);
});

t('身体数据列表：每条比更早那条的变化按 id 取，最早一条没有；带号写法负号用 −、取整后是 0 就写 0', () => {
  const d = L.BS.stepDeltas([bp(0, 80, 'a'), bp(1, 80.3, 'b'), bp(2, 79.9, 'c')]);
  assert.deepEqual([d.get('a'), d.get('b'), d.get('c')], [undefined, 0.3, -0.4]);
  assert.deepEqual([L.BS.signed1(1.24), L.BS.signed1(-0.5), L.BS.signed1(-0.04)], ['+1.2', '−0.5', '0']);
});

// 防：体重点按 kg 画进 lb 的图；指标把换过单位之前的点也带上
t('身体数据的点：体重按顶栏单位换算、从早到晚；指标只留和最新一条同单位的', () => {
  const w = L.BS.weightPoints([
    { id: '2', userId: 'u', weight: 81, date: '2026-03-02T00:00:00.000Z' },
    { id: '1', userId: 'u', weight: 80, date: '2026-03-01T00:00:00.000Z' },
  ], 'lbs');
  assert.deepEqual(w.map(p => p.id), ['1', '2']);
  assert.ok(Math.abs(w[0].v - 176.37) < 0.01);
  const m = (id, value, unit, date) => ({ id, userId: 'u', name: '腰围', value, unit, date });
  const s = L.BS.metricPoints([m('1', 31.5, 'in', '2026-03-01T00:00:00.000Z'), m('2', 80, 'cm', '2026-04-01T00:00:00.000Z'), m('3', 79, 'CM', '2026-05-01T00:00:00.000Z')], '腰围');
  assert.deepEqual([s.unit, s.points.map(p => p.v)], ['CM', [80, 79]]);
});

// 防：详情里的目标线认错目标（别的指标、别的单位）；体重目标值按 kg 存，这里不换算
t('身体数据的目标线：体重取体重目标，指标按名字（不分大小写）和单位认；几个都对得上取最近建的', () => {
  const g = (id, type, targetValue, createdAt, measure) => ({ id, userId: 'u', type, title: '', targetValue, unit: 'kg', startDate: createdAt, createdAt, updatedAt: createdAt, measure });
  const goals = [
    g('1', 'weight', 80, '2026-01-01T00:00:00.000Z'),
    g('2', 'weight', 78, '2026-02-01T00:00:00.000Z'),
    g('3', 'measure', 85, '2026-01-01T00:00:00.000Z', { name: 'Waist', unit: 'cm' }),
    g('4', 'measure', 33, '2026-03-01T00:00:00.000Z', { name: 'waist', unit: 'in' }),
  ];
  assert.equal(L.BS.seriesTarget(goals, 'weight'), 78);
  assert.equal(L.BS.seriesTarget(goals, { name: 'waist', unit: 'CM' }), 85);
  assert.equal(L.BS.seriesTarget(goals, { name: '臂围', unit: 'cm' }), null);
});

// 防 N-02：在指标里另建一项「体重」，和首页的体重分成两份；切了语言同一项又被当成没建过
t('常见指标：建过的（两种语言的名字都算）不再给；长度单位跟顶栏；「体重」不是指标', () => {
  const cn = L.BS.presetChoices(['Waist', '体脂 '], true, 'kg');
  assert.ok(!cn.some(p => p.name === '腰围' || p.name === '体脂'));
  assert.deepEqual(cn[0], { name: '胸围', unit: 'cm' });
  const en = L.BS.presetChoices([], false, 'lbs');
  assert.deepEqual([en[0], en[1]], [{ name: 'Body fat', unit: '%' }, { name: 'Waist', unit: 'in' }]);
  assert.deepEqual(['体重', ' Weight ', 'Bodyweight', '腰围'].map(L.ML.isWeightName), [true, true, true, false]);
});

// 防：一次记几项时 id 相撞只存下一条；补记的日期各条不一致；lb 用户的体重按 kg 存进去
t('一次记几项：各条同一个日期、id 互不相同；体重夹到范围后存 kg；没填体重就不出体重那条；将来的日期按今天', () => {
  const now = new Date(2026, 11, 11, 9, 30, 0, 0);
  const b = L.BS.buildBodyBatch(
    { ymd: '2026-12-01', weight: 180, unit: 'lbs', values: [{ name: '腰围', unit: ' cm ', value: 80 }, { name: '体脂', unit: '%', value: 15 }] },
    now,
    'u',
  );
  assert.ok(Math.abs(b.weight.weight - 180 * LB) < 1e-3);
  const day = new Date(b.weight.date);
  assert.deepEqual([day.getMonth(), day.getDate(), day.getHours(), day.getMinutes()], [11, 1, 9, 30]);
  assert.deepEqual(b.rows.map(r => [r.name, r.value, r.unit, r.date === b.weight.date]), [['腰围', 80, 'cm', true], ['体脂', 15, '%', true]]);
  assert.equal(new Set([b.weight.id, ...b.rows.map(r => r.id)]).size, 3);
  const none = L.BS.buildBodyBatch({ ymd: '2027-01-01', weight: null, unit: 'kg', values: [{ name: '腰围', unit: 'cm', value: 80 }] }, now, 'u');
  assert.equal(none.weight, null);
  assert.equal(none.rows[0].date, now.toISOString());
  assert.ok(Math.abs(L.BS.buildBodyBatch({ ymd: '2026-12-11', weight: 5, unit: 'kg', values: [] }, now, 'u').weight.weight - 20) < 1e-9, '5 kg 夹到 20');
});

// 防：弹窗里切单位看一眼再存，154 lb 被磨成 69.9 kg（回头显示 154.1 lb）；或者认回过头，手改过的数被旧值盖掉
t('填体重时切单位：数没再改就认回切之前的精确值，改过就按新填的算', () => {
  const kg = L.BS.bodyWeightKg(154, 'lbs');
  assert.ok(Math.abs(kg - 154 * LB) < 1e-3);
  // 切到 kg 显示成 69.9，原样存：还是 154 lb 那个数
  assert.equal(L.BS.bodyWeightKg(69.9, 'kg', kg), kg);
  // 切回 lb 显示成 154，也认回
  assert.equal(L.BS.bodyWeightKg(154, 'lbs', kg), kg);
  // 在 kg 下改成了 70：按 70 存
  assert.equal(L.BS.bodyWeightKg(70, 'kg', kg), 70);
  assert.ok(Math.abs(L.BS.bodyWeightKg(155, 'lbs', kg) - 155 * LB) < 1e-3);
  // 一次记几项的那张表走同一条路
  const now = new Date(2026, 11, 16, 9, 0, 0, 0);
  assert.equal(L.BS.buildBodyBatch({ ymd: '2026-12-16', weight: 69.9, unit: 'kg', anchorKg: kg, values: [] }, now, 'u').weight.weight, kg);
  assert.equal(L.BS.buildBodyBatch({ ymd: '2026-12-16', weight: 69.9, unit: 'kg', values: [] }, now, 'u').weight.weight, 69.9);
});

t('自判点击：随手点带出的几像素滑动仍算点击；滑远了、按到长按那么久不算', () => {
  const { judgeTap, TAP_SLOP_PX, isLostTap } = L.TAP;
  assert.equal(judgeTap(0, 0, 80, 500), 'tap');
  // 浏览器的触摸容差约 8dp：滑了 10px 它不发 click，这里要接住
  assert.equal(judgeTap(6, 8, 120, 500), 'tap');
  assert.equal(judgeTap(TAP_SLOP_PX + 1, 0, 120, 500), 'moved');
  assert.equal(judgeTap(0, 40, 120, 500), 'moved');
  // 按满长按的时长归长按，哪怕没动
  assert.equal(judgeTap(0, 0, 500, 500), 'held');
  const rec = (o) => ({ at: 0, label: '1', kind: 'touch', move: 3, ms: 90, click: false, saved: false, ...o });
  assert.equal(isLostTap(rec({}), 500), true);
  assert.equal(isLostTap(rec({ click: true }), 500), false);
  assert.equal(isLostTap(rec({ saved: true }), 500), false);
  // 一划翻页 / 长按没发 click 是正常的，不算丢
  assert.equal(isLostTap(rec({ move: 60 }), 500), false);
  assert.equal(isLostTap(rec({ ms: 800 }), 500), false);
});

// 防的是：删除键连点的阈值被改松（误拦故意删相邻行），或改回按 setId / 按组件判（审查 C40）
t('连点删除：同一点 400ms 内的第二下算连点；相邻一行（隔 44px+）、超时、没有上一下都不算', () => {
  const { isRepeatTap } = L.TAP;
  const prev = { t: 0, x: 100, y: 200 };
  assert.equal(isRepeatTap(prev, { t: 120, x: 100, y: 205 }), true);
  assert.equal(isRepeatTap(prev, { t: 399, x: 100, y: 200 }), true);
  assert.equal(isRepeatTap(prev, { t: 400, x: 100, y: 200 }), false);
  assert.equal(isRepeatTap(prev, { t: 120, x: 100, y: 148 }), false);
  assert.equal(isRepeatTap(null, { t: 120, x: 100, y: 200 }), false);
});

// 防的是：吞补发 click 的闸又变回只看时限（安卓不补发时吃掉第一下真点按）或吞过不作废（审查 navigation-overlays#5）
t('吞补发 click：只吞一次；下一次按下作废；过了时限不吞', () => {
  const { newClickSwallow, armSwallow, disarmSwallow, takeSwallow } = L.TAP;
  const s = newClickSwallow();
  assert.equal(takeSwallow(s, 100, 350), false, '没武装不吞');
  armSwallow(s, 0);
  assert.equal(takeSwallow(s, 100, 350), true);
  assert.equal(takeSwallow(s, 150, 350), false, '只吞一次');
  armSwallow(s, 0);
  disarmSwallow(s);
  assert.equal(takeSwallow(s, 100, 350), false, '真点击先有 pointerdown');
  armSwallow(s, 0);
  assert.equal(takeSwallow(s, 351, 350), false, '限时兜底');
});

t('横拖加速：正常手速永远一格；甩过门槛才两格；关掉后多快都一格；门槛跟每格宽度同比例', () => {
  const px = L.SCRUB_FEEL_PX.mid;
  // 0.55 px/ms 是改之前的第二档门槛：正常手速就会跳，现在必须还是一格
  assert.equal(L.scrubTier(0.55, [1, 2], px, true), 1);
  assert.equal(L.scrubTier(L.ACCEL_VELOCITY - 0.01, [1, 2], px, true), 1);
  assert.equal(L.scrubTier(L.ACCEL_VELOCITY, [1, 2], px, true), 2);
  assert.equal(L.scrubTier(9, [1, 2], px, false), 1);
  // 配重片刻度轨只给一档：不跳
  assert.equal(L.scrubTier(9, [1], px, true), 1);
  assert.equal(L.scrubTier(L.ACCEL_VELOCITY, [1, 2], L.SCRUB_FEEL_PX.fine, true), 1);
});

// ── 组行打字（上架审查 C37 / C38 / live-walkthrough#1）────────────────
t('打字解析：全角、逗号做小数点、全角负号都认；打到一半不是完整的数给 null（这一键不写）', () => {
  const ok = { '5.05': 5.05, '0.05': 0.05, '5,05': 5.05, '62，5': 62.5, '５．０５': 5.05, '－5': -5, '22.': 22, '.5': 0.5, ' 12 ': 12 };
  for (const [k, v] of Object.entries(ok)) assert.equal(L.parseTypedNum(k), v, k);
  for (const k of ['', '-', '.', '1.2.3', '1e3', 'abc']) assert.equal(L.parseTypedNum(k), null, k);
});

t('重量格打字按聚焦时的号写（C37）：辅助的组清空再打 25 还是辅助 25；打负数是辅助；空串是 0；残串不写；多打一个 0 夹到上限', () => {
  const w = (text, sign, signed = true) => L.SW.typedWeight(text, sign, 'kg', null, signed);
  assert.deepEqual(w('', -1), { weight: 0, plateUnit: 'kg', bodyweightMode: 'normal' });
  assert.deepEqual(w('25', -1), { weight: 25, plateUnit: 'kg', bodyweightMode: 'assisted' });
  assert.deepEqual(w('-20', 1), { weight: 20, plateUnit: 'kg', bodyweightMode: 'assisted' });
  assert.equal(w('-', -1), null);
  assert.deepEqual(w('62,5', 1, false), { weight: 62.5, plateUnit: 'kg', bodyweightMode: undefined });
  assert.deepEqual(w('600', 1, false), { weight: 500, plateUnit: 'kg', bodyweightMode: undefined });
});

t('计划目标值规整（上架审查 C77）：组数 / 次数取整、小于 1 当没写，组数最多 30，次数不设上限；目标重量夹到 500 kg，非正数 / 非数当没写', () => {
  const c = pe => L.LD.cleanPlanExercise(pe);
  assert.equal(c({ targetSets: 0.7 }).targetSets, 1);
  assert.equal(c({ targetSets: 2.5 }).targetSets, 3);
  assert.equal(c({ targetSets: 3000 }).targetSets, L.LD.PLAN_SETS_MAX);
  assert.ok(!('targetSets' in c({ targetSets: 0.4 })));
  assert.equal(c({ targetReps: 9.6 }).targetReps, 10);
  assert.equal(c({ targetReps: 9999 }).targetReps, 9999);
  assert.equal(c({ targetWeight: 1000 }).targetWeight, 500);
  for (const w of [-5, NaN, '12']) assert.ok(!('targetWeight' in c({ targetWeight: w })), String(w));
  assert.deepEqual(c({ name: '卧推', targetSets: 3, targetReps: 8, targetWeight: 60 }), { name: '卧推', targetSets: 3, targetReps: 8, targetWeight: 60 });
});

// 防：计划里手打的行没有部位 / 器材、类型停在下拉框的默认 —— 开练时按力量记，计划卡片上也不显示部位
t('计划手打的行按名字认回库里的动作：部位 / 类型 / 器材照库里的；从库里选的行、库里没有的名字原样', () => {
  const link = L.LD.linkPlanRow;
  const row = { id: 'a', name: '跑步', category: 'STRENGTH', targetSets: 3 };
  assert.deepEqual(link(row, { bodyPart: 'subLegs', category: 'CARDIO', equipment: 'tagMachine' }), { ...row, category: 'CARDIO', bodyPart: 'subLegs', tags: ['tagMachine'] });
  assert.deepEqual(link(row, { bodyPart: '', equipment: '' }), row);
  assert.equal(link(row, undefined), row);
  const picked = { ...row, bodyPart: 'subChest' };
  assert.equal(link(picked, { bodyPart: 'subLegs', category: 'CARDIO' }), picked);
});

t('器材筛选只认还在器材格里的（上架审查 C98）：删掉的器材不再暗中筛人；都还在就原样返回', () => {
  assert.deepEqual([...L.liveEquips(new Set(['barbell', 'gone']), ['Barbell', 'Dumbbell'])], ['barbell']);
  const all = new Set(['barbell']);
  assert.equal(L.liveEquips(all, ['Barbell']), all);
  assert.equal(L.liveEquips(new Set(['gone']), ['Barbell']).size, 0);
});

t('并入上一场（上架审查 C04）：前一场是工作台那场时并进工作台那份（不是库里的旧副本），不拷结束时刻；只有待做行也算前一场', () => {
  const day = (d, hm) => new Date(`2026-11-${d}T${hm}:00`).toISOString();
  const done = id => ({ id, weight: 60, reps: 5 });
  const ghost = id => ({ id, weight: 60, reps: 5, ghost: true });
  const ex = (id, sets) => ({ id, name: id, category: 'STRENGTH', sets });
  const OLD = { id: 'OLD', date: day(15, '10:00'), finishedAt: day(15, '11:00'), exercises: [ex('o', [done('o1')])] };
  const P_db = { id: 'P', title: '今天', date: day(20, '10:00'), exercises: [ex('a', [done('a1')])] };
  const Z = { id: 'Z', date: day(20, '10:20'), finishedAt: day(20, '10:40'), endTime: day(20, '10:40'), exercises: [ex('z', [done('z1'), done('z2')])] };
  const live = { ...P_db, exercises: [ex('a', [done('a1'), done('a2')])] };
  const all = [Z, P_db, OLD];

  const r = L.planMergeIntoPrevious(all, Z, live);
  assert.equal(r.live, true);
  assert.equal(r.merged.id, 'P');
  const ids = r.merged.exercises.flatMap(e => e.sets.map(s => s.id));
  assert.deepEqual(ids.sort(), ['a1', 'a2', 'z1', 'z2'], '取的是工作台那份（a2 只在工作台上）');
  assert.ok(!('finishedAt' in r.merged) && !('endTime' in r.merged), '进行中的那场合并后仍未结束');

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

// ── 全局撤销的读写失败（上架审查 C17 / C18 / C19）：services/undoJournal.ts 的前像标记、写回失败留步、写回期间 busy ──────
const J = L.undoJournal;
const tickMs = (ms = 0) => new Promise(r => setTimeout(r, ms));
/** 内存版底层：行 / 键，故障可注入。db.ts 导入时注册的是真 IndexedDB，这里把 RawIo 全部覆盖 */
function journalRig() {
  J.clear();
  const rows = new Map();
  const keys = new Map();
  const s = n => (rows.has(n) ? rows.get(n) : (rows.set(n, new Map()), rows.get(n)));
  const ctl = { getFail: 0, failIds: null, getDelay: 0, writeFail: 0, writeGate: null, writeCalled: false, keyFail: null };
  J.setIo({
    getRow: async (st, id) => {
      if (ctl.getDelay) await tickMs(ctl.getDelay);
      if (ctl.failIds?.has(id)) throw new DOMException('read aborted', 'AbortError');
      if (ctl.getFail > 0) {
        ctl.getFail--;
        throw new DOMException('read aborted', 'AbortError');
      }
      const r = s(st).get(id);
      return r ? structuredClone(r) : undefined;
    },
    writeRows: async ops => {
      ctl.writeCalled = true;
      if (ctl.writeGate) await ctl.writeGate;
      if (ctl.writeFail > 0) {
        ctl.writeFail--;
        throw new DOMException('quota', 'QuotaExceededError');
      }
      for (const o of ops) o.row ? s(o.store).set(o.id, structuredClone(o.row)) : s(o.store).delete(o.id);
    },
    getKey: k => (keys.has(k) ? keys.get(k) : null),
    setKey: (k, v) => {
      if (ctl.keyFail === k) return false;
      v === null ? keys.delete(k) : keys.set(k, v);
      return true;
    },
  });
  // 照 db.ts 的 save / delete：先记前像，再写；写失败照样 reject
  let writeFailNext = 0;
  const save = (st, row) =>
    J.track(
      J.recordRows(st, [{ id: row.id, after: row }]).then(() => {
        if (writeFailNext > 0) {
          writeFailNext--;
          throw new Error('write failed');
        }
        s(st).set(row.id, structuredClone(row));
      }),
    );
  const del = (st, id) => J.track(J.recordRows(st, [{ id, after: undefined }]).then(() => void s(st).delete(id)));
  const setItem = (k, v) => {
    J.recordKey(k, v);
    keys.set(k, v);
  };
  const removeItem = k => {
    J.recordKey(k, null);
    keys.delete(k);
  };
  return { s, keys, ctl, save, del, setItem, removeItem, failNextWrite: () => (writeFailNext = 1) };
}
const tj = async (name, fn) => {
  const warn = console.warn;
  const error = console.error;
  console.warn = () => {};
  console.error = () => {};
  try {
    await ta(name, fn);
  } finally {
    console.warn = warn;
    console.error = error;
    J.clear();
  }
};

await tj('撤销 C17：读前像失败、写入成功 → 整步不撤（不把那场当成原来没有去删），更早的历史一起清掉；读写都失败也不删', async () => {
  const t = journalRig();
  t.s('workouts').set('w1', { id: 'w1', sets: 3, updatedAt: 'a' });
  J.beginStep('早一步');
  await t.save('workouts', { id: 'x', v: 1 });
  J.beginStep('改组数');
  t.ctl.getFail = 1;
  await t.save('workouts', { id: 'w1', sets: 4, updatedAt: 'b' });
  J.beginStep('');
  const r = await J.undo();
  assert.equal(r?.outcome, 'blocked');
  assert.equal(t.s('workouts').get('w1')?.sets, 4);
  assert.ok(t.s('workouts').has('x'), '更早那一步也不撤：撤了会盖掉这一步对同一行的改动');
  assert.equal(J.getState().canUndo, false);

  t.s('workouts').set('w1', { id: 'w1', sets: 3, updatedAt: 'a' });
  J.beginStep('改组数');
  t.ctl.getFail = 1;
  t.failNextWrite();
  await assert.rejects(t.save('workouts', { id: 'w1', sets: 4, updatedAt: 'b' }));
  J.beginStep('');
  await J.undo();
  assert.equal(t.s('workouts').get('w1')?.sets, 3);
});

await tj('撤销 C17：「并入上一场」一步两行，任一行读不到前像 → 整步不撤，深蹲恰好一份、上一场不被删（只跳过那一行会丢组或出重复）', async () => {
  for (const failing of ['w', 'prev']) {
    const t = journalRig();
    t.s('workouts').set('prev', { id: 'prev', ex: ['卧推'] });
    t.s('workouts').set('w', { id: 'w', ex: ['深蹲'] });
    J.beginStep('并入上一场');
    t.ctl.failIds = new Set([failing]);
    await t.save('workouts', { id: 'prev', ex: ['卧推', '深蹲'] });
    await t.del('workouts', 'w');
    J.beginStep('');
    await J.undo();
    const all = [...t.s('workouts').values()].flatMap(r => r.ex);
    assert.equal(all.filter(x => x === '深蹲').length, 1, failing + ' 读失败');
    assert.ok(t.s('workouts').has('prev'), failing + ' 读失败');
  }
});

await tj('撤销：早期没有 updatedAt 的行写回时也盖上现在，另一台合并时取撤销后的值', async () => {
  const t = journalRig();
  t.s('weightLogs').set('w', { id: 'w', weight: 70 });
  J.beginStep('改体重');
  await t.save('weightLogs', { id: 'w', weight: 72, updatedAt: '2026-01-01T00:00:00.000Z' });
  J.beginStep('');
  await J.undo();
  const row = t.s('weightLogs').get('w');
  assert.equal(row.weight, 70);
  assert.ok(row.updatedAt > '2026-01-01');
});

await tj('撤销 C17：删除的前像还没读回这一步就结束了 → 不当成「删了个不存在的」丢掉，撤销把它原样放回', async () => {
  const t = journalRig();
  t.s('workouts').set('g1', { id: 'g1', name: '腿日' });
  t.ctl.getDelay = 20;
  J.beginStep('删训练');
  const p = t.del('workouts', 'g1');
  await tickMs(5);
  J.beginStep('');
  await p;
  t.ctl.getDelay = 0;
  const r = await J.undo();
  assert.ok(r);
  assert.equal(t.s('workouts').get('g1')?.name, '腿日');
});

await tj('撤销 C18：写回失败 → 不抛、报 failed，这一步还在撤销栈、行一行没动（不撤一半）、键没写；再按一次写完，重做也回得去', async () => {
  const t = journalRig();
  t.keys.set('fitlog_app_prefs', 'old');
  for (const i of [1, 2, 3]) t.s('workouts').set('w' + i, { id: 'w' + i, gym: 'old' });
  J.beginStep('改馆名');
  t.setItem('fitlog_app_prefs', 'new');
  for (const i of [1, 2, 3]) await t.save('workouts', { id: 'w' + i, gym: 'new' });
  J.beginStep('');
  t.ctl.writeFail = 1;
  const r = await J.undo();
  assert.equal(r?.outcome, 'failed');
  assert.equal(J.getState().undoLabel, '改馆名');
  assert.deepEqual([1, 2, 3].map(i => t.s('workouts').get('w' + i).gym), ['new', 'new', 'new']);
  assert.equal(t.keys.get('fitlog_app_prefs'), 'new');
  assert.equal((await J.undo())?.outcome, 'done');
  assert.deepEqual([1, 2, 3].map(i => t.s('workouts').get('w' + i).gym), ['old', 'old', 'old']);
  assert.equal(t.keys.get('fitlog_app_prefs'), 'old');
  assert.equal(J.getState().redoLabel, '改馆名');
  await J.redo();
  assert.deepEqual([1, 2, 3].map(i => t.s('workouts').get('w' + i).gym), ['new', 'new', 'new']);
  assert.equal(t.keys.get('fitlog_app_prefs'), 'new');
});

await tj('撤销 C18：键写不回（setKey 返回 false）算没做成，这一步不被挪去重做栈；腾出空间后再按一次写回', async () => {
  const t = journalRig();
  t.keys.set('fitlog_avatar_data_url', 'BIG');
  J.beginStep('删头像');
  t.removeItem('fitlog_avatar_data_url');
  J.beginStep('');
  t.ctl.keyFail = 'fitlog_avatar_data_url';
  assert.equal((await J.undo())?.outcome, 'failed');
  assert.equal(J.getState().undoLabel, '删头像');
  assert.equal(J.getState().canRedo, false);
  t.ctl.keyFail = null;
  await J.undo();
  assert.equal(t.keys.get('fitlog_avatar_data_url'), 'BIG');
});

await tj('撤销 C19：写回期间 busy=true（界面据此挡输入），结束复位；期间 clear() 过的这一步不复活；写回卡死到超时按 failed、busy 撤掉', async () => {
  const t = journalRig();
  t.s('workouts').set('w1', { id: 'w1', sets: 3 });
  J.beginStep('改组数');
  await t.save('workouts', { id: 'w1', sets: 4 });
  J.beginStep('');
  let open;
  t.ctl.writeGate = new Promise(r => (open = r));
  const p = J.undo();
  while (!t.ctl.writeCalled) await tickMs();
  assert.equal(J.getState().busy, true);
  J.clear();
  open();
  await p;
  assert.equal(J.getState().busy, false);
  assert.equal(J.getState().canRedo, false, '清空过的历史不复活');

  const t2 = journalRig();
  J.beginStep('改组数');
  await t2.save('workouts', { id: 'w1', sets: 4 });
  J.beginStep('');
  t2.ctl.writeGate = new Promise(() => {});
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const q = J.undo();
    while (!t2.ctl.writeCalled) await new Promise(r => setImmediate(r));
    mock.timers.tick(60_000);
    const r = await q;
    assert.equal(r?.outcome, 'failed');
    assert.equal(J.getState().busy, false);
    assert.equal(J.getState().undoLabel, '改组数');
  } finally {
    mock.timers.reset();
  }
});

// ── 撤销的步界（上架审查 C07 / C96 / C16）：系统接回不算用户的一步、开着的步一有改动重做就灰、返回键自己开步 ──────
const EMPTY_BENCH = { id: '', exercises: [] };
const LIVE = { id: 'live', exercises: [{ id: 'e1' }, { id: 'e2' }] };
const DRAFT = { id: 'old', exercises: [{ id: 'd1', v: 80 }], finishedAt: '2026-11-14T10:00:00Z' };
/** 工作台 / 编辑态两个状态源：持有对象由用例自己换（照 WorkoutContext / useWorkoutMutations 的 ref） */
function benchRig(bench, mode = { id: null }) {
  const w = { bench, mode };
  const offs = [
    J.registerSource('currentWorkout', { get: () => w.bench, set: v => (w.bench = v) }),
    J.registerSource('editMode', { get: () => w.mode, set: v => (w.mode = v) }),
  ];
  /** 照 restoreInProgress：先换值（ref 同步写），再 rebaseSource */
  const systemRestore = hit => {
    const prev = w.bench;
    w.bench = hit;
    J.rebaseSource('currentWorkout', prev);
    J.touched();
  };
  return { w, systemRestore, off: () => offs.forEach(f => f()) };
}
/** 状态源是模块级登记的：用例结束摘掉，免得后面的用例开步时去读它 */
const tu = (name, fn) =>
  tj(name, async () => {
    journalRig();
    const offs = [];
    try {
      await fn(rig => (offs.push(rig.off), rig));
    } finally {
      offs.forEach(f => f());
    }
  });

await tu('撤销 C07：冷启动时先碰了屏、接回才落定 → 接回不算这一步，撤销键不亮，撤销不把工作台清空', async use => {
  const { w, systemRestore } = use(benchRig(EMPTY_BENCH));
  J.beginStep('我的');
  systemRestore(LIVE);
  await tickMs();
  assert.equal(J.getState().canUndo, false);
  J.beginStep('');
  assert.equal(await J.undo(), null);
  assert.equal(w.bench.id, 'live');
});

await tu('撤销 C07：保存修改后、接回落定前又碰了屏 → 撤一下回到编辑草稿（撤的是「保存修改」，不是那一下碰屏）', async use => {
  const { w, systemRestore } = use(benchRig(DRAFT, { id: 'old' }));
  J.beginStep('保存修改');
  w.bench = { id: 'b-new', exercises: [] };
  w.mode = { id: null };
  J.beginStep('训练计划');
  systemRestore(LIVE);
  J.beginStep('');
  assert.equal(J.getState().undoLabel, '保存修改');
  await J.undo();
  assert.equal(w.bench.id, 'old');
  assert.equal(w.mode.id, 'old');
});

await tu('撤销 C07：接回落在「保存修改」那一步里（没碰屏）→ 算这一步的结果：撤销回编辑草稿，重做回接回后的那场（挪基线必须看这一步动没动过工作台）', async use => {
  const { w, systemRestore } = use(benchRig(DRAFT, { id: 'old' }));
  J.beginStep('保存修改');
  w.bench = { id: 'b-new', exercises: [] };
  w.mode = { id: null };
  systemRestore(LIVE);
  J.beginStep('');
  await J.undo();
  assert.equal(w.bench.id, 'old');
  assert.equal(w.mode.id, 'old');
  await J.redo();
  assert.equal(w.bench.id, 'live');
  assert.equal(w.mode.id, null);
});

await tu('撤销 C96：撤销后开着的步一有改动，重做键当场灰、redo 什么都不写；同一步里改了又改回，收尾后重做回来', async () => {
  const t = journalRig();
  J.beginStep('单位');
  t.setItem('fitlog_unit', 'lbs');
  J.beginStep('');
  await J.undo();
  J.beginStep('语言');
  t.setItem('fitlog_lang', 'en');
  await tickMs();
  assert.equal(J.getState().canRedo, false);
  assert.equal(J.getState().redoLabel, null);
  assert.equal(await J.redo(), null);
  assert.equal(t.keys.has('fitlog_unit'), false);

  const t2 = journalRig();
  t2.keys.set('fitlog_unit', 'kg');
  J.beginStep('单位');
  t2.setItem('fitlog_unit', 'lbs');
  J.beginStep('');
  await J.undo();
  J.beginStep('又点了两下');
  t2.setItem('fitlog_unit', 'lbs');
  t2.setItem('fitlog_unit', 'kg');
  await tickMs();
  assert.equal(J.getState().canRedo, false, '开着、有写入：先灰');
  J.beginStep('');
  assert.equal(J.getState().canRedo, true, '这一步收尾时是空的：重做不该被清掉');
  assert.equal(J.getState().redoLabel, '单位');
});

await tu('撤销 C16：撤销后按返回键退出编辑 → 返回自成一步、重做栈作废，回首页点重做不把旧场草稿写回工作台', async use => {
  const saved = { document: globalThis.document, HTMLElement: globalThis.HTMLElement, window: globalThis.window };
  Object.assign(globalThis, { HTMLElement: class {}, document: { activeElement: null }, window: { setTimeout } });
  try {
    const { w } = use(benchRig(DRAFT, { id: 'old' }));
    J.beginStep('改数');
    w.bench = { ...DRAFT, exercises: [{ id: 'd1', v: 90 }] };
    J.beginStep('');
    await J.undo();
    assert.equal(J.getState().canRedo, true);
    L.handleHardwareBack('返回', () => {
      w.bench = EMPTY_BENCH;
      w.mode = { id: null };
      J.touched(); // 照 WorkoutContext：工作台一换就叫一声
    });
    await tickMs();
    assert.equal(J.getState().canRedo, false);
    assert.equal(await J.redo(), null);
    assert.equal(w.bench.id, '');
  } finally {
    Object.assign(globalThis, saved);
  }
});

await ta('db.get（撤销读前像）：一次请求级读错误重试一次就拿到；两次都错才 reject —— 一次瞬时错误不该让整步撤不回', async () => {
  const error = console.error;
  console.error = () => {};
  try {
    const d = new L.FitLogDB();
    let calls = 0;
    let failAll = true;
    d.getStore = async () => ({
      get: id => {
        const req = {};
        const nth = ++calls;
        setTimeout(() => {
          if (failAll || nth === 1) {
            req.error = new DOMException('read aborted', 'AbortError');
            req.onerror?.();
          } else {
            req.result = { id };
            req.onsuccess?.();
          }
        });
        return req;
      },
    });
    await assert.rejects(d.get('workouts', 'a'));
    assert.equal(calls, 2);
    failAll = false;
    calls = 0;
    assert.deepEqual(await d.get('workouts', 'a'), { id: 'a' });
    assert.equal(calls, 2);
  } finally {
    console.error = error;
  }
});

// ── 动作身份（上架审查第 17 批）：并入、删做法、同名重建之后，读时别名之外的地方也认得出同一个动作 ──────────
/** 照 ExercisePrefsContext 的接法，把一份动作库状态绑成读取口径（全走 utils/liftIdentity 的纯函数） */
function identity(st, builtins = []) {
  const idx = L.buildNameIndex(builtins, st.customs, st.overrides);
  const def = n => idx.get((n || '').trim());
  const m = d => L.mergeOverride(d, st.overrides[d.id]);
  const aliases = d => st.overrides[d.id]?.variantAliases ?? d.variantAliases ?? {};
  const aliasOf = n => {
    const d = def(n);
    return (d && L.ownValue(aliases(d), (n || '').trim())) || undefined;
  };
  const sources = L.LI.mergedSourcesByName([...builtins, ...st.customs], st.overrides);
  const source = n => sources.get((n || '').trim());
  const vid = ex => {
    const d = def(ex.name);
    return d ? L.LI.variantIdOfDef(ex, d, st.overrides[d.id], source(ex.name)) : ex.variantId || undefined;
  };
  const label = ex => {
    const d = def(ex.name);
    const chain = L.LI.mergedChainOf(source(ex.name), [...builtins, ...st.customs], st.overrides);
    return L.LI.variantLabelIn(ex, vid(ex), d ? m(d).variants ?? [] : [], d ? m(d).deletedVariants : undefined, chain.flatMap(s => [...(s.variants ?? []), ...(s.deletedVariants ?? [])]));
  };
  const resolve = n => {
    const d = def(n);
    return d ? L.mergedName(d, st.overrides[d.id]).cn : n;
  };
  const liftKey = ex => (label(ex) ? `${resolve(ex.name)}（${label(ex)}）` : resolve(ex.name));
  const stableId = ex => L.LI.stableIdIn(def(ex.name)?.id, vid(ex), liftKey(ex));
  const all = [...builtins, ...st.customs];
  const canonical = key =>
    L.LI.canonicalLiftIdIn(key, {
      stableIdOf: stableId,
      known: n => !!def(n),
      mergedNamesOf: id => {
        const d = all.find(x => x.id === id);
        return d && st.overrides[id]?.mergedInto ? L.EM.mergeNamesOf(m(d)) : undefined;
      },
      isAlias: n => !!aliasOf(n),
      foldedOf: id => {
        const d = all.find(x => x.id === id);
        return d && { folded: m(d).foldedVariants, redirects: m(d).variantRedirects };
      },
    });
  return { def, vid, label, resolve, liftKey, stableId, aliasOf, aliases, canonical, isAlias: n => !!aliasOf(n) };
}
const idDef = (id, cn, variants) => ({ id, name: { cn, en: cn }, bodyPart: 'subChest', tags: [], category: 'STRENGTH', ...(variants ? { variants } : {}) });
const mergeIn = (st, src, tgt, newId) => L.EM.planMerge([], st, src, tgt, { lang: 'cn', named: l => l ?? [], newId }).state;
const summariesOf = (I, ws) =>
  L.buildLiftSummaries({
    workouts: ws,
    stableIdOf: I.stableId,
    liftKey: I.liftKey,
    resolveName: I.resolve,
    signedLoadOf: () => false,
    getActiveMetrics: () => ['weight', 'reps'],
  });
const oneSet = (id, d, ex, kg) => ({ id, date: ago(d), exercises: [{ id: `${id}_e`, category: 'STRENGTH', sets: [{ id: `${id}_s`, weight: kg, reps: 5 }], ...ex }] });

/** T「杠铃平板卧推」自带宽握 v_t；S「史密斯卧推」自带宽握 v_a；S 并入 T 成做法 v_m */
const benchMerged = () =>
  mergeIn({ customs: [idDef('T', '杠铃平板卧推', [{ id: 'v_t', name: '宽握' }]), idDef('S', '史密斯卧推', [{ id: 'v_a', name: '宽握' }])], overrides: {} }, 'S', 'T', 'v_m');
const benchWs = [
  oneSet('w1', 1, { name: '杠铃平板卧推', variantId: 'v_t', variantName: '宽握' }, 60),
  oneSet('w2', 2, { name: '史密斯卧推', variantId: 'v_a', variantName: '宽握' }, 90),
  oneSet('w3', 3, { name: '史密斯卧推' }, 100),
];

// 防 I-02：整体并入只认源动作现有的做法，早先并回默认 / 并进别的做法的又拆成单独一项，目标的「已达成」跟着没了
t('整体并入：源动作早先并过的做法照样算一个（并回默认的、并进别的做法的、连环并入都是），目标仍达成', () => {
  let st = {
    customs: [idDef('T', '平板卧推'), idDef('S', '窄距卧推', [{ id: 'v_w', name: '宽握' }, { id: 'v_s', name: '停顿' }, { id: 'v_p', name: '暂停' }])],
    overrides: {},
  };
  st = L.EM.planFoldVariant([], st, 'S', 'v_w', '宽握');
  st = L.EM.planFoldVariantInto([], st, 'S', 'v_s', 'v_p');
  const ws = [
    oneSet('w1', 20, { name: '窄距卧推', variantId: 'v_w', variantName: '宽握' }, 80),
    oneSet('w2', 15, { name: '窄距卧推' }, 72),
    oneSet('w3', 10, { name: '窄距卧推', variantId: 'v_s', variantName: '停顿' }, 60),
    oneSet('w4', 5, { name: '窄距卧推', variantId: 'v_p', variantName: '暂停' }, 65),
  ];
  const check = (st, into, head, tail) => {
    const I = identity(st);
    assert.deepEqual(ws.map(w => I.vid(w.exercises[0])), [head, head, tail, tail]);
    assert.equal(I.liftKey(ws[2].exercises[0]), I.liftKey(ws[3].exercises[0]));
    const lifts = summariesOf(I, ws);
    assert.equal(lifts.length, 2);
    const goal = { id: 'g', type: 'strength', unit: 'kg', startDate: ago(30), targetValue: 78, lift: 'S|v_w', metric: 'weight' };
    const view = L.G.goalView(goal, { lifts, workouts: [], weightEntries: [], measurements: [], canonical: I.canonical, inLibrary: () => false, metricsOf: () => ['weight', 'reps'], now: new Date(NOW) });
    assert.deepEqual([view.current, view.done], [80, true]);
    assert.equal(I.canonical('S|v_s'), `${into}|${tail}`);
  };
  const merged = mergeIn(st, 'S', 'T', 'v_m');
  check(merged, 'T', 'v_m', 'v_m/v_p');
  // 目标又整个并进第三个动作：记录名还是最早那个动作的，账也按它的算
  check(mergeIn({ ...merged, customs: [...merged.customs, idDef('U', '卧推架卧推')] }, 'T', 'U', 'v_n'), 'U', 'v_n/v_m', 'v_n/v_m/v_p');
});

t('并入：做法带走源动作生效的器材和阻力，跟目标一样才跟动作走', () => {
  const variantOf = (s, tg) => {
    const st = mergeIn({ customs: [{ ...idDef('T', '高位下拉'), ...tg }, { ...idDef('S', '器械高位下拉'), ...s }], overrides: {} }, 'S', 'T', 'v_m');
    return st.customs.find(d => d.id === 'T').variants.find(v => v.id === 'v_m');
  };
  // 防的错：源只有旧 tags（没有 equipment 字段）时按原始字段比，当成没器材，并进来做法丢了器材（现在靠 mergeOverride 换算）
  assert.equal(variantOf({ tags: ['tagMachine'] }, { equipment: 'tagCable', tags: ['tagCable'] }).equipment, 'tagMachine');
  // 防的错：同器材不同阻力（挂片器械并进配重片器械）没写在做法上，历史按配重片画
  const v = variantOf({ equipment: 'tagMachine', resistance: 'plates' }, { equipment: 'tagMachine', resistance: 'stack' });
  assert.deepEqual([v.equipment, v.resistance], ['tagMachine', 'plates']);
  // 器材阻力都一样：做法不写，跟着动作走
  assert.equal(variantOf({ tags: ['tagMachine'] }, { equipment: 'tagMachine' }).equipment, undefined);
});

// 防 C33#5：源动作自带的做法和目标的同名做法拼出同一个项目键，纪录混算（宽握两场、最好 90）
t('并入后：源自带的「宽握」和目标自己的「宽握」分开算纪录，源的标准落在并入做法上', () => {
  const I = identity(benchMerged());
  const lifts = summariesOf(I, benchWs);
  assert.equal(lifts.length, 3);
  const by = Object.fromEntries(lifts.map(l => [l.stableId, l]));
  assert.equal(by['T|v_t'].best.weight.value, 60);
  assert.equal(by['T|v_t'].sessions.length, 1);
  assert.equal(by['T|v_m/v_a'].best.weight.value, 90);
  assert.equal(by['T|v_m'].best.weight.value, 100);
  assert.equal(by['T|v_m/v_a'].key, '杠铃平板卧推（史密斯卧推 · 宽握）');
});

// 防 C30：目标 / 特别关注存的旧稳定键在并入、补建自建动作之后找不到，目标卡静默变成 0 / 目标
t('旧稳定键规范化：并入源「S|」「S|v_a」、连环并入、手填名补建成自建动作；目标绑的动作找不到时明说 missing', () => {
  const st = benchMerged();
  const I = identity(st);
  assert.equal(I.canonical('S|'), 'T|v_m');
  assert.equal(I.canonical('S|v_a'), 'T|v_m/v_a');
  assert.equal(I.canonical('T|v_t'), 'T|v_t');
  // 连环并入 A→B→C：A 的旧键落在 C 上 A 的名字指向的那个做法
  let chain = { customs: [idDef('3', '窄距高位下拉'), idDef('2', '宽握高位下拉'), idDef('1', '高位下拉')], overrides: {} };
  chain = mergeIn(chain, '3', '2', 'vB');
  chain = mergeIn(chain, '2', '1', 'vC');
  const IC = identity(chain);
  assert.equal(IC.canonical('3|'), IC.stableId({ name: '窄距高位下拉' }));
  assert.equal(IC.canonical('3|'), '1|vC/vB');
  // 手填的「name:X」：后来补建成自建动作 X
  assert.equal(identity({ customs: [], overrides: {} }).canonical('name:哑铃耸肩'), 'name:哑铃耸肩');
  assert.equal(identity({ customs: [idDef('X', '哑铃耸肩')], overrides: {} }).canonical('name:哑铃耸肩'), 'X|');
  // 目标进度：绑「S|」= 那一组（源的标准）的最好成绩；绑一个已经不存在的键 → missing，不是 0
  const lifts = summariesOf(I, benchWs);
  const goal = lift => ({ id: 'g', type: 'strength', unit: 'kg', startDate: ago(30), targetValue: 120, lift, metric: 'weight' });
  const data = { lifts, workouts: [], weightEntries: [], measurements: [], canonical: I.canonical, inLibrary: () => false, metricsOf: () => ['weight', 'reps'], now: new Date(NOW) };
  const hit = L.G.goalView(goal('S|'), data);
  assert.equal(hit.current, 100);
  assert.equal(hit.missing, undefined);
  const gone = L.G.goalView(goal('Q|'), data);
  assert.equal(gone.missing, true);
});

// 防 C32：被并动作按名字存的记录项 / 备注 / 收藏被 byDisplayName 用源的键顶到目标上，拆回后也搬不回去
t('并入后：源的记录项 / 备注 / 收藏不顶到目标上，读写都不认源的键；目标有自己的键时以它为准', () => {
  const st = mergeIn({ customs: [idDef('PW', '加重引体向上'), idDef('PU', 'Pull Up')], overrides: {} }, 'PU', 'PW', 'v_m1');
  const I = identity(st);
  for (const raw of [{ 'Pull Up': ['reps'] }, { 'Pull Up': '握距窄' }, { 'Pull Up': 1700000000000 }]) {
    const view = L.byDisplayName(raw, I.resolve, I.isAlias);
    assert.equal(view['加重引体向上'], undefined, '回落默认（记录项）/ 没有备注 / 没收藏');
    assert.deepEqual(L.rawKeysIn(raw, '加重引体向上', I.resolve, I.isAlias), []);
    assert.deepEqual(L.rawKeysIn(raw, 'Pull Up', I.resolve, I.isAlias), []);
  }
  const both = { 'Pull Up': ['reps'], 加重引体向上: ['weight', 'reps'] };
  assert.deepEqual(L.byDisplayName(both, I.resolve, I.isAlias)['加重引体向上'], ['weight', 'reps']);
  assert.deepEqual(L.rawKeysIn(both, '加重引体向上', I.resolve, I.isAlias), ['加重引体向上']);
  // 没有自己的键时新写入落在目标的显示名上（toggleMetric：own ?? resolveName）
  assert.equal(I.resolve('Pull Up'), '加重引体向上');
});

// 防：并回默认后旧记录还按原做法单独算（纪录、底稿、列表各一份）；做法进了墓碑、同名新建又接回被并掉的 id；绑在它身上的目标失联
t('做法并回默认：带这个 id 的记录按默认认、稳定键和默认同一个；做法从表上消失且不进墓碑；默认没起名就用它的名字；存的旧稳定键读成默认的', () => {
  const st0 = { customs: [idDef('T', '坐姿单手划船', [{ id: 'v_low', name: '靠下' }, { id: 'v_up', name: '靠上' }])], overrides: {} };
  const st = L.EM.planFoldVariant([], st0, 'T', 'v_low', '靠下');
  const T = st.customs.find(d => d.id === 'T');
  assert.deepEqual(T.variants.map(v => v.id), ['v_up']);
  assert.deepEqual(T.deletedVariants ?? [], []);
  assert.deepEqual(T.foldedVariants, ['v_low']);
  assert.equal(T.standardName, '靠下');
  const I = identity(st);
  const old = { name: '坐姿单手划船', variantId: 'v_low', variantName: '靠下' };
  assert.equal(I.vid(old), undefined);
  assert.equal(I.label(old), '');
  assert.equal(I.stableId(old), I.stableId({ name: '坐姿单手划船' }));
  assert.equal(I.vid({ name: '坐姿单手划船', variantId: 'v_up' }), 'v_up');
  assert.equal(I.canonical('T|v_low'), 'T|');
  assert.equal(I.canonical('T|v_up'), 'T|v_up');
  // 默认已经有名字：不被并进来的做法名顶掉
  const named = { customs: [{ ...st0.customs[0], standardName: '老做法' }], overrides: {} };
  assert.equal(L.EM.planFoldVariant([], named, 'T', 'v_low', '靠下').customs[0].standardName, '老做法');
  // 表上没有的做法：不动
  assert.equal(L.EM.planFoldVariant([], st0, 'T', 'v_x', 'x'), null);
  // 同名再建是一个新做法，不接回并掉的 id
  assert.equal(L.EM.planAddVariant(T.variants, T.deletedVariants ?? [], l => l, '靠下', 'v_new').id, 'v_new');
});
// 防：同一根杆子起了两个名字，合并后旧记录还单独算一份（纪录、底稿、列表各一份）；被并的进墓碑、同名再建接回；连环合并认不到头；写成环卡死
t('做法并进另一个做法：带它的记录按目标认、稳定键同一个；被并的不进墓碑；早先并进它的改指目标；环不卡死', () => {
  const st0 = { customs: [idDef('T', '绳索弯举', [{ id: 'a', name: '90°曲杆' }, { id: 'b', name: '短曲杆' }, { id: 'c', name: '直杆' }])], overrides: {} };
  const st = L.EM.planFoldVariantInto([], st0, 'T', 'a', 'b');
  const T = st.customs.find(d => d.id === 'T');
  assert.deepEqual(T.variants.map(v => v.id), ['b', 'c']);
  assert.deepEqual(T.deletedVariants ?? [], []);
  assert.deepEqual(T.variantRedirects, { a: 'b' });
  const I = identity(st);
  const old = { name: '绳索弯举', variantId: 'a', variantName: '90°曲杆' };
  assert.equal(I.vid(old), 'b');
  assert.equal(I.label(old), '短曲杆');
  assert.equal(I.stableId(old), I.stableId({ name: '绳索弯举', variantId: 'b' }));
  assert.equal(I.canonical('T|a'), 'T|b');
  assert.equal(I.canonical('T|c'), 'T|c');
  // 再把 b 并进 c：a 也写平指到 c
  const st2 = L.EM.planFoldVariantInto([], st, 'T', 'b', 'c');
  assert.deepEqual(st2.customs[0].variantRedirects, { a: 'c', b: 'c' });
  assert.equal(identity(st2).vid(old), 'c');
  // 再把 c 并回默认：沿链走到 c、c 在 folded 里 → 默认
  const st3 = L.EM.planFoldVariant([], st2, 'T', 'c', '直杆');
  assert.equal(identity(st3).vid(old), undefined);
  assert.equal(identity(st3).canonical('T|a'), 'T|');
  // 同一个、不在表上：不动
  assert.equal(L.EM.planFoldVariantInto([], st0, 'T', 'a', 'a'), null);
  assert.equal(L.EM.planFoldVariantInto([], st0, 'T', 'a', 'x'), null);
  // 环：停在走回的地方，不卡死
  assert.equal(L.LI.foldedIdIn('a', { redirects: { a: 'b', b: 'a' } }), 'a');
});
// 防：跨动作改做法名时，某个动作里已有同名做法 → 一个动作下两个同名做法（选哪个都对不上纪录）；默认就叫这个名字时同理；
// 并入生成的做法被并掉后旧记录（靠别名认）和「拆回」都丢了
t('按做法名跨动作改名：没撞名的改名；撞名的在那个动作里合成一个（含默认）；并入生成的反过来留它、改它的名；两个都是并入生成的跳过', () => {
  let st = {
    customs: [
      idDef('A', '绳索弯举', [{ id: 'a1', name: '90°曲杆' }, { id: 'a2', name: '短曲杆' }]),
      idDef('B', '绳索下压', [{ id: 'b1', name: '90°曲杆' }]),
      { ...idDef('C', '划船', [{ id: 'c1', name: '90°曲杆' }]), standardName: '短曲杆' },
      idDef('D', '高位下拉'),
      idDef('S', '短曲杆高位下拉'),
    ],
    overrides: {},
  };
  st = L.EM.planMerge([], st, 'S', 'D', { lang: 'cn', named: l => l ?? [], newId: 'd2' }).state;
  st = L.EM.writeDef(st, 'D', { variants: [{ id: 'd1', name: '90°曲杆' }, ...st.customs.find(d => d.id === 'D').variants] });
  assert.equal(st.customs.find(d => d.id === 'D').variants[1].name, '短曲杆');
  const uses = [['A', 'a1'], ['B', 'b1'], ['C', 'c1'], ['D', 'd1']].map(([defId, variantId]) => ({ defId, variantId }));
  const r = L.EM.planRenameVariantsNamed([], st, uses, '短曲杆', l => l ?? []);
  const def = id => r.state.customs.find(d => d.id === id);
  assert.deepEqual(def('A').variants.map(v => [v.id, v.name]), [['a2', '短曲杆']]);
  assert.deepEqual(def('A').variantRedirects, { a1: 'a2' });
  assert.deepEqual(def('B').variants.map(v => [v.id, v.name]), [['b1', '短曲杆']]);
  assert.deepEqual([def('C').variants, def('C').foldedVariants], [[], ['c1']]);
  // D：d2 是并入生成的 → d1 并进 d2，d2 不动
  assert.deepEqual(def('D').variants.map(v => [v.id, v.name]), [['d2', '短曲杆']]);
  assert.deepEqual(def('D').variantRedirects, { d1: 'd2' });
  assert.equal(r.merged, 3);
  assert.deepEqual(r.moves, [['|A|a1', '|A|a2'], ['|C|c1', '|C|'], ['|D|d1', '|D|d2']]);
  assert.deepEqual(r.skipped, []);
  // 被改名的那个是并入生成的、撞上的不是：反过来并，它改名
  const st2 = L.EM.planRenameVariantsNamed([], st, [{ defId: 'D', variantId: 'd2' }], '90°曲杆', l => l ?? []).state;
  assert.deepEqual(st2.customs.find(d => d.id === 'D').variants.map(v => [v.id, v.name]), [['d2', '90°曲杆']]);
  assert.deepEqual(st2.customs.find(d => d.id === 'D').variantRedirects, { d1: 'd2' });
});
// 防 C29：删掉并入生成的做法只滤 variants，别名指向死 id、来源还挂着 mergedInto，旧记录整批落进目标的「标准」
t('删并入生成的做法：一次拆回全部来源（别名、mergedInto、hidden 都清掉），做法进墓碑；名字各自解析回自己', () => {
  let st = { customs: [idDef('T', '高位下拉'), idDef('S1', '窄距高位下拉'), idDef('S2', '高位下拉（窄距）')], overrides: {} };
  st = mergeIn(st, 'S1', 'T', 'v_m');
  st = mergeIn(st, 'S2', 'T', 'v_other');
  assert.equal(st.customs.find(d => d.id === 'T').variantAliases['高位下拉（窄距）'], 'v_m', '同名做法直接认那一个');
  const { state, unmerged } = L.EM.planRemoveVariant([], st, 'T', 'v_m');
  assert.deepEqual(unmerged.sort(), ['S1', 'S2']);
  const T = state.customs.find(d => d.id === 'T');
  assert.deepEqual(Object.keys(T.variantAliases), []);
  assert.equal(T.variants.some(v => v.id === 'v_m'), false);
  assert.deepEqual(T.deletedVariants.map(v => [v.id, v.name]), [['v_m', '窄距']]);
  for (const s of ['S1', 'S2']) {
    assert.equal(state.overrides[s].mergedInto, undefined);
    assert.equal(state.overrides[s].hidden, undefined);
  }
  const idx = L.buildNameIndex([], state.customs, state.overrides);
  assert.equal(idx.get('窄距高位下拉').id, 'S1');
  assert.equal(idx.get('高位下拉（窄距）').id, 'S2');
  // 孤儿（这批之前删并入做法留下的）认得出来：mergedInto 还在、别名指向的做法没了
  const orphan = { ...st, customs: st.customs.map(d => (d.id === 'T' ? { ...d, variants: [] } : d)) };
  assert.deepEqual(L.EM.orphanMergesIn([], orphan).sort(), ['S1', 'S2']);
  assert.deepEqual(L.EM.orphanMergesIn([], st), []);
});

// 防 gap-6#7：删做法后同名重建得到新 id，liftKey / PR 按名字算、底稿 / 馆设置 / 稳定键按 id 算，两套口径分叉
t('同名新建做法：接回墓碑里最后删的那条（带回器材）；改名改成墓碑里的名字被拒；删掉的内置做法同名新建就放回去', () => {
  const tomb = [{ id: 'v_older', name: '宽握' }, { id: 'v_old', name: '宽握', equipment: 'tagDumbbell' }];
  const r = L.EM.planAddVariant([], tomb, l => l, '宽握', 'v_new');
  assert.equal(r.id, 'v_old');
  assert.equal(r.list[0].equipment, 'tagDumbbell');
  assert.equal(L.EM.planAddVariant([], tomb, l => l, '窄握', 'v_new').id, 'v_new');
  assert.equal(L.EM.variantNameStatus({ name: '宽握', variants: [], deleted: tomb }).kind, 'deleted');
  assert.equal(L.EM.variantNameStatus({ name: '窄握', variants: [], deleted: tomb }).kind, 'ok');
  // 删一个自己的做法 → 进墓碑；接回后墓碑里摘掉
  const st0 = { customs: [idDef('C', '划船', [{ id: 'v1', name: '宽握', equipment: 'tagCable' }])], overrides: {} };
  const del = L.EM.withVariantsIn([], st0, 'C', []);
  assert.deepEqual(del.customs[0].deletedVariants, [{ id: 'v1', name: '宽握', equipment: 'tagCable' }]);
  const back = L.EM.planAddVariant([], del.customs[0].deletedVariants, l => l, '宽握', 'v_new');
  assert.equal(L.EM.withVariantsIn([], del, 'C', back.list).customs[0].deletedVariants, undefined);
  // 内置做法（罗马尼亚硬拉的哑铃）删掉后同名新建：放回原 id，removedVariants 摘掉
  const rdl = { customs: [], overrides: { romanian_deadlift: { variants: [], removedVariants: ['eq_db'] } } };
  const add = L.EM.planAddVariant([], [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }], l => l.map(v => ({ ...v, name: '哑铃' })), '哑铃', 'v_new');
  assert.equal(add.id, 'eq_db');
  const after = L.EM.withVariantsIn(L.DEFAULT_EXERCISES, rdl, 'romanian_deadlift', add.list);
  assert.equal(after.overrides.romanian_deadlift.removedVariants, undefined);
});

// 防 gap-2#4、gap-2#1②：新卡沿用上一次已删的做法（下一场又带回来）；旧计划存的并入别名配上标准的底稿
t('新卡的来源（cardSourceFor）：上次的做法已删 → 按标准、抄标准的上一次；名字是并入别名 → 换成目标名、写明做法、按它找底稿', () => {
  const rdlWs = [
    oneSet('r1', 1, { name: '罗马尼亚硬拉', variantId: 'eq_db', variantName: '哑铃' }, 22.5),
    oneSet('r2', 5, { name: '罗马尼亚硬拉' }, 60),
  ];
  const a = L.LI.cardSourceFor({
    name: '罗马尼亚硬拉',
    aliasOf: () => undefined,
    resolveName: n => n,
    live: () => false,
    findLast: v => L.findLastIn(rdlWs, n => n, e => e.variantId, '罗马尼亚硬拉', v),
    variantIdOf: e => e.variantId,
  });
  assert.equal(a.variantId, undefined);
  assert.equal(a.last.ex.sets[0].weight, 60);
  const st = mergeIn({ customs: [idDef('T', '高位下拉'), idDef('S', '窄距高位下拉')], overrides: {} }, 'S', 'T', 'v_m');
  const I = identity(st);
  const ws = [oneSet('p1', 1, { name: '高位下拉' }, 60), oneSet('p2', 5, { name: '窄距高位下拉' }, 45)];
  const b = L.LI.cardSourceFor({
    name: '窄距高位下拉',
    aliasOf: I.aliasOf,
    resolveName: I.resolve,
    live: v => (st.customs.find(d => d.id === 'T').variants ?? []).some(x => x.id === v),
    findLast: v => L.findLastIn(ws, I.resolve, I.vid, '窄距高位下拉', v),
    variantIdOf: I.vid,
  });
  assert.deepEqual([b.name, b.variantId, b.last.ex.sets[0].weight], ['高位下拉', 'v_m', 45]);
});

// 防：合并器材后还有动作 / 做法 / 墓碑指着已经不存在的器材（显示成无器材、取整变不计重）；合并让一个动作下出现两个同名做法；
// 没碰到的动作被换了引用（commitLib 靠引用判断，会把整库重写一遍）
t('器材库 · 合并：动作、做法、墓碑都改指目标，tags 镜像跟着；同动作已有按目标建的做法时两个合成一个；动作本身就是目标时并回默认；没用到的条目保持原引用', () => {
  const untouched = { id: 'c0', name: { cn: '深蹲', en: '' }, bodyPart: '', equipment: 'tagBarbell' };
  const st = {
    customs: [
      untouched,
      { id: 'c1', name: { cn: '推肩', en: '' }, bodyPart: '', equipment: 'ct_b', tags: ['ct_b'], resistance: 'plates' },
      { id: 'c2', name: { cn: '卧推', en: '' }, bodyPart: '', equipment: 'tagBarbell', variants: [{ id: 'v1', name: '', equipment: 'ct_a' }, { id: 'v2', name: '', equipment: 'ct_b' }] },
    ],
    overrides: { sq: { variants: [{ id: 'v3', name: '', equipment: 'CT_B' }], deletedVariants: [{ id: 'v4', name: '旧', equipment: 'ct_b' }] } },
  };
  const nameOf = x => ({ ct_a: '史密斯架', ct_b: '史密斯机' })[x] ?? '';
  const { state: out, moves } = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, st, 'ct_b', 'ct_a', 'equipment', nameOf, []);
  assert.equal(out.customs[0], untouched);
  assert.deepEqual([out.customs[1].equipment, out.customs[1].tags, out.customs[1].resistance], ['ct_a', ['ct_a'], 'plates']);
  // 同一个动作里按 ct_a 建的已经有了：按 ct_b 建的那个就是它，合成一个，记录跟过去
  assert.deepEqual(out.customs[2].variants.map(v => [v.id, v.name, v.equipment]), [['v1', '', 'ct_a']]);
  assert.deepEqual(out.customs[2].variantRedirects, { v2: 'v1' });
  assert.deepEqual(moves, [['|c2|v2', '|c2|v1']]);
  assert.deepEqual([out.overrides.sq.variants[0].equipment, out.overrides.sq.variants[0].name, out.overrides.sq.deletedVariants[0].equipment], ['ct_a', '', 'ct_a']);
  assert.ok(!JSON.stringify(out).toLowerCase().includes('ct_b'));
  const own = { customs: [{ id: 'c3', name: { cn: '下压', en: '' }, bodyPart: '', equipment: 'ct_a', variants: [{ id: 'v5', name: '', equipment: 'ct_b' }] }], overrides: {} };
  const r = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, own, 'ct_b', 'ct_a', 'equipment', nameOf, []);
  assert.deepEqual([r.state.customs[0].variants, r.state.customs[0].foldedVariants, r.moves], [[], ['v5'], [['|c3|v5', '|c3|']]]);
});

// 防：删掉器材后按它建的做法没了名字（读成 id）；别的器材的无名做法被误写名字
t('器材库 · 删器材前落名：按它建的无名做法写上器材当时的名字，别的不动', () => {
  const st = { customs: [{ id: 'c', name: { cn: 'x', en: '' }, bodyPart: '', variants: [{ id: 'a', name: '', equipment: 'ct_a' }, { id: 'b', name: '', equipment: 'tagDumbbell' }, { id: 'c', name: '窄握', equipment: 'ct_a' }] }], overrides: {} };
  assert.deepEqual(L.EQ.planBakeEquipmentName(st, 'ct_a', 'equipment', x => (x === 'ct_a' ? '直杆' : '')).customs[0].variants.map(v => v.name), ['直杆', '', '窄握']);
});

// 防：合并器材后馆里按它存的那几台丢了（键还挂在旧器材上，读不到）；配重片全馆那一份、别的馆别的器材被动到
t('器材库 · 合并时馆里的台跟着走：「馆|器材」「馆|器材~画法」并到目标的键下，同 id 不重复，别的键不动', () => {
  const r = (id, v) => ({ id, v, u: 'kg' });
  const out = L.EQ.mergeEquipmentRigs(
    { 'A|ct_b': [r('1', 2), r('2', 4)], 'A|ct_a': [r('2', 4), r('3', 5)], 'A|ct_b~pair': [r('4', 1)], 'A|~stack': [r('5', 5)], 'B|tagDumbbell': [r('6', 2)] },
    'ct_b', 'ct_a', ['dumbbell'], [{ id: 'ct_a', category: 'equipment', resistance: 'dumbbell' }],
  );
  assert.deepEqual(Object.keys(out).sort(), ['A|ct_a', 'A|~stack', 'B|tagDumbbell']);
  assert.deepEqual(out['A|ct_a'].map(x => x.id), ['2', '3', '1', '4']);
});

// 防：做法名转配件后器材 / 阻力被改（重量的取整、选台变了）；同名以外的做法、墓碑被改；并入生成的做法（用户自己起的名）没列进候选
t('器材库 · 做法名转配件：候选按名字归拢（并入生成的也算，无名的不算）；转完名字清空、配件指过去，器材和阻力原样', () => {
  const defs = [
    { id: 'd1', name: { cn: '弯举', en: '' }, bodyPart: '', variants: [{ id: 'a', name: '直杆' }, { id: 'm', name: '直杆' }, { id: 'n', name: '', equipment: 'tagDumbbell' }], variantAliases: { 直杆弯举: 'm' } },
    { id: 'd2', name: { cn: '下压', en: '' }, bodyPart: '', variants: [{ id: 'b', name: '直杆', equipment: 'tagMachine', resistance: 'plates' }, { id: 'c', name: '单臂' }] },
  ];
  const uses = L.EQ.namedVariantUses(defs);
  assert.deepEqual(uses.map(u => [u.name, u.uses.length]), [['直杆', 3], ['单臂', 1]]);
  const tomb = [{ id: 'z', name: '直杆' }];
  const st = { customs: [{ ...defs[1], deletedVariants: tomb }], overrides: { d1: { variants: defs[0].variants } } };
  const out = L.EQ.planVariantsToAttachment(st, uses[0].uses, 'ct_bar');
  assert.deepEqual(out.overrides.d1.variants[0], { id: 'a', name: '', attachment: 'ct_bar' });
  assert.deepEqual(out.customs[0].variants[0], { id: 'b', name: '', equipment: 'tagMachine', resistance: 'plates', attachment: 'ct_bar' });
  assert.deepEqual([out.customs[0].variants[1], out.customs[0].deletedVariants, out.overrides.d1.variants[2]], [defs[1].variants[1], tomb, defs[0].variants[2]]);
});

// 防：早先建成器材的杆子转配件后，用它的动作 / 做法还按那件「器材」取整（不是龙门架那一档）；做法该跟动作走的写死了器材；墓碑漏改
t('器材库 · 器材转配件：动作上是它 → 器材改宿主、配件写它；做法上是它 → 配件写它，器材和动作一样就跟动作走，不一样写宿主', () => {
  const st = {
    customs: [
      { id: 'c1', name: { cn: '曲杆弯举', en: '' }, bodyPart: '', equipment: 'ct_ez', tags: ['ct_ez'], resistance: 'stack' },
      { id: 'c2', name: { cn: '绳索弯举', en: '' }, bodyPart: '', equipment: 'tagCable', variants: [{ id: 'v1', name: '', equipment: 'ct_ez', resistance: 'stack', tags: ['ct_ez'] }], deletedVariants: [{ id: 'v9', name: '旧', equipment: 'ct_ez' }] },
      { id: 'c3', name: { cn: '器械弯举', en: '' }, bodyPart: '', equipment: 'tagMachine', variants: [{ id: 'v2', name: '曲杆', equipment: 'ct_ez' }] },
    ],
    overrides: { cable_curl: { variants: [{ id: 'v3', name: '', equipment: 'ct_ez' }] } },
  };
  const out = L.EQ.planEquipmentToAttachment(st, 'ct_ez', 'tagCable', id => ({ equipment: id === 'cable_curl' ? 'tagCable' : '' }), []);
  assert.deepEqual(out.customs[0], { ...st.customs[0], equipment: 'tagCable', tags: ['tagCable'], resistance: undefined, attachment: 'ct_ez' });
  assert.deepEqual(out.customs[1].variants, [{ id: 'v1', name: '', attachment: 'ct_ez' }]);
  assert.deepEqual(out.customs[1].deletedVariants, [{ id: 'v9', name: '旧', attachment: 'ct_ez' }]);
  assert.deepEqual(out.customs[2].variants, [{ id: 'v2', name: '曲杆', equipment: 'tagCable', resistance: undefined, tags: ['tagCable'], attachment: 'ct_ez' }]);
  assert.deepEqual(out.overrides.cable_curl.variants, [{ id: 'v3', name: '', attachment: 'ct_ez' }]);
  // 转完：生效的器材是龙门架（取整按龙门架那一档）
  const m = L.mergeOverride(out.customs[1], undefined);
  assert.equal(L.A.variantAttrs(m.variants[0]), null);
});

// 防：配件合并时同一动作里两个按配件建的做法没合成一个（两个同名做法）；配件合并误动了器材字段 / tags 镜像
t('器材库 · 配件合并：做法和动作改指目标配件；同动作已有按目标建的做法时合成一个；器材和 tags 不动', () => {
  const st = { customs: [{ id: 'c', name: { cn: 'x', en: '' }, bodyPart: '', equipment: 'tagCable', tags: ['tagCable'], attachment: 'ct_a', variants: [{ id: 'v1', name: '', attachment: 'ct_b' }, { id: 'v2', name: '', attachment: 'ct_c' }, { id: 'v3', name: '窄握', attachment: 'ct_b' }] }], overrides: {} };
  const nameOf = x => ({ ct_a: '直杆', ct_b: '90°曲杆', ct_c: '曲杆' })[x] ?? '';
  const r = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, st, 'ct_b', 'ct_c', 'attachment', nameOf, []);
  const c = r.state.customs[0];
  assert.deepEqual(c.variants, [{ id: 'v2', name: '', attachment: 'ct_c' }, { id: 'v3', name: '窄握', attachment: 'ct_c' }]);
  assert.deepEqual([c.variantRedirects, c.equipment, c.tags, c.attachment], [{ v1: 'v2' }, 'tagCable', ['tagCable'], 'ct_a']);
  // 动作本身就是目标配件 → 并回默认
  const r2 = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, st, 'ct_b', 'ct_a', 'attachment', nameOf, []);
  assert.deepEqual(r2.state.customs[0].foldedVariants, ['v1']);
});

// 做法的身份＝器材 + 配件两维（2026-12-08）：下面三条都造另一维非空的形状
{
  const tags = { ct_g2: '龙门架2', ct_ga: '龙门架A', ct_s2: '史密斯2', ct_bar: '直杆', ct_v: 'V把', ct_grip: '直把', ct_curl: '曲杆', ct_ez: 'EZ 杆', ct_x: '奥杆', tagCable: '龙门架', tagBarbell: '杠铃' };
  const tagName = x => tags[x] ?? '';
  const def = (id, eq, variants, extra = {}) => ({ id, name: { cn: id, en: '' }, bodyPart: '', equipment: eq, tags: [eq], ...extra, variants });
  const merge = (st, from, to, field) => L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, st, from, to, field, tagName, []);
  const bake = (st, id, field) => L.EQ.planBakeEquipmentName(st, id, field, tagName);
  const shown = d => (d.variants ?? []).map(v => [v.id, v.name || tagName(v.attachment || v.equipment || '')]);

  // 防：删器材把按配件取名的做法全落成器材名，两个做法撞名后纪录和目标混算（I-01）
  t('器材库 · 删器材 / 配件前落名：配件还在的不落；落的是显示名；同动作撞名加号区分', () => {
    const st = { customs: [def('pull', 'tagCable', [
      { id: 'a', name: '', equipment: 'ct_g2', attachment: 'ct_bar' },
      { id: 'b', name: '', equipment: 'ct_g2', attachment: 'ct_v' },
      { id: 'c', name: '', equipment: 'ct_g2' },
      { id: 'd', name: '龙门架2', equipment: 'ct_ga' },
    ])], overrides: {} };
    assert.deepEqual(shown(bake(st, 'ct_g2', 'equipment').customs[0]), [['a', '直杆'], ['b', 'V把'], ['c', '龙门架2 2'], ['d', '龙门架2']]);
    assert.deepEqual(bake(st, 'ct_g2', 'equipment').customs[0].variants.slice(0, 2).map(v => v.name), ['', '']);
    // 删配件：名字就是从它来的，落配件名，不是器材名
    assert.deepEqual(shown(bake(st, 'ct_bar', 'attachment').customs[0])[0], ['a', '直杆']);
  });

  // 防：器材或配件不同的做法被并成一个，记录算到别的器材名下、拆不回（I-03）
  t('器材库 · 合并：器材和配件两样都一样才并成一个做法，否则只改指向、各自保留，撞名落原名', () => {
    // 例 1：只按器材建的，和「同一目标器材 + 直杆」不是一个
    const r1 = merge({ customs: [def('p1', 'tagCable', [{ id: 'g2', name: '', equipment: 'ct_g2' }, { id: 'bar', name: '', equipment: 'ct_ga', attachment: 'ct_bar' }])], overrides: {} }, 'ct_g2', 'ct_ga', 'equipment');
    assert.deepEqual(shown(r1.state.customs[0]), [['g2', '龙门架A'], ['bar', '直杆']]);
    assert.deepEqual([r1.state.customs[0].variantRedirects, r1.moves], [undefined, []]);
    // 例 2：动作本身就是目标器材，带配件的做法不并回默认
    const r2 = merge({ customs: [def('p2', 'ct_ga', [{ id: 'bar', name: '', equipment: 'ct_g2', attachment: 'ct_bar' }])], overrides: {} }, 'ct_g2', 'ct_ga', 'equipment');
    assert.deepEqual([r2.state.customs[0].variants.map(v => [v.id, v.equipment, v.attachment]), r2.state.customs[0].foldedVariants], [[['bar', 'ct_ga', 'ct_bar']], undefined]);
    // 例 3：并配件时器材不同的不并；改指向后撞名的那个落原名
    const r3 = merge({ customs: [def('curl', 'tagCable', [{ id: 'sm', name: '', equipment: 'ct_s2', attachment: 'ct_bar' }, { id: 'grip', name: '', attachment: 'ct_grip' }])], overrides: {} }, 'ct_bar', 'ct_grip', 'attachment');
    assert.deepEqual(r3.state.customs[0].variants.map(v => [v.id, v.name, v.equipment, v.attachment]), [['sm', '直杆', 'ct_s2', 'ct_grip'], ['grip', '', undefined, 'ct_grip']]);
    assert.equal(r3.state.customs[0].variantRedirects, undefined);
  });

  // 防：两个方向合并结果不同 —— 动作本身是被并的那件时留下两个同器材做法（K-06）
  t('器材库 · 合并两个方向一致：动作本身是被并的器材 / 配件时，按目标建的做法并回默认；内置动作按它自带的器材认', () => {
    const own = () => ({ customs: [def('c', 'ct_curl', [{ id: 'ez', name: '', equipment: 'ct_ez' }])], overrides: {} });
    for (const [from, to] of [['ct_curl', 'ct_ez'], ['ct_ez', 'ct_curl']]) {
      const r = merge(own(), from, to, 'equipment');
      assert.deepEqual([r.state.customs[0].variants, r.state.customs[0].foldedVariants, r.moves], [[], ['ez'], [['|c|ez', '|c|']]], `${from} → ${to}`);
    }
    const att = () => ({ customs: [def('c', 'tagCable', [{ id: 'g', name: '', attachment: 'ct_grip' }], { attachment: 'ct_bar' })], overrides: {} });
    for (const [from, to] of [['ct_bar', 'ct_grip'], ['ct_grip', 'ct_bar']]) assert.deepEqual(merge(att(), from, to, 'attachment').state.customs[0].foldedVariants, ['g'], `${from} → ${to}`);
    // 内置动作的器材写在内置定义里，覆盖层只有做法
    const st = { customs: [], overrides: { cu_barbell: { variants: [{ id: 'x', name: '', equipment: 'ct_x' }] } } };
    assert.deepEqual(merge(st, 'ct_x', 'tagBarbell', 'equipment').state.overrides.cu_barbell.foldedVariants, ['x']);
  });
}

// 防：并入时原来的阻力被目标默认悄悄盖掉（挂片的史密斯并进固定器械后变成配重片，F-04）；
// 阻力不同的做法被并回默认丢了区别；目标是锁定阻力的器材时误写一个装不下的值
t('器材库 · 并入器材带走阻力：和目标默认不同的写到动作 / 做法上；阻力不同的做法不并回默认，落原名区分；目标阻力锁定的不写', () => {
  const defs = [{ id: 'ct_s', category: 'equipment', resistance: 'plates' }];
  const nameOf = x => ({ ct_s: '史密斯机', tagMachine: '固定器械', tagCable: '龙门架' })[x] ?? '';
  const mk = () => ({
    customs: [
      { id: 'c1', name: { cn: '史密斯卧推', en: '' }, bodyPart: '', equipment: 'ct_s', tags: ['ct_s'] },
      { id: 'c2', name: { cn: '器械推', en: '' }, bodyPart: '', equipment: 'tagMachine', variants: [
        { id: 'v1', name: '', equipment: 'ct_s', tags: ['ct_s'] },
        { id: 'v2', name: '', equipment: 'ct_s', resistance: 'stack', tags: ['ct_s'] },
      ] },
    ],
    overrides: {},
  });
  const m = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, mk(), 'ct_s', 'tagMachine', 'equipment', nameOf, defs).state;
  assert.deepEqual([m.customs[0].equipment, m.customs[0].resistance], ['tagMachine', 'plates']);
  assert.deepEqual(m.customs[1].variants.map(v => [v.id, v.equipment, v.resistance, v.name]), [['v1', 'tagMachine', 'plates', '史密斯机']]);
  assert.deepEqual(m.customs[1].foldedVariants, ['v2']);
  const c = L.EQ.planMergeEquipment(L.DEFAULT_EXERCISES, mk(), 'ct_s', 'tagCable', 'equipment', nameOf, defs).state;
  assert.equal(c.customs[0].resistance, undefined);
});

// 防：并入后台落在固定器械的旧配重片键里被当成配重片形式、存一次就清掉（F-04）；装不下的画法的台被误挪
t('器材库 · 并入后馆里的台按画法换键：固定器械上的非配重片台落「馆|tagMachine~画法」；目标装不下这种画法的留在原键', () => {
  const r = id => ({ id, v: 10, u: 'kg' });
  const defs = [{ id: 'ct_ez', category: 'equipment', resistance: 'fixedBar' }];
  const gym = () => ({ 'A|ct_ez': [r('1')], 'A|~stack': [r('5')] });
  const to = target => L.EQ.mergeEquipmentRigs(gym(), 'ct_ez', target, ['fixedBar'], defs);
  assert.deepEqual(Object.keys(to('tagMachine')).sort(), ['A|tagMachine~fixed', 'A|~stack']);
  assert.deepEqual(Object.keys(to('tagBarbell')).sort(), ['A|tagBarbell', 'A|~stack']);
  assert.deepEqual(Object.keys(to('tagCable')).sort(), ['A|ct_ez', 'A|~stack']);
  // 用的是配重片：旧的配重片键照旧并到目标键；认不出是哪种台的不往固定器械的旧配重片键里塞
  assert.deepEqual(Object.keys(L.EQ.mergeEquipmentRigs(gym(), 'ct_ez', 'tagMachine', ['stack'], defs)).sort(), ['A|tagMachine', 'A|~stack']);
  assert.deepEqual(Object.keys(L.EQ.mergeEquipmentRigs(gym(), 'ct_ez', 'tagMachine', ['plates'], defs)).sort(), ['A|ct_ez', 'A|~stack']);
});

// 防：器材转配件后阻力被丢（带来的阻力和宿主默认不同要写上）；做法阻力和动作不同时误并回「跟动作走」
t('器材库 · 器材转配件带走阻力：宿主可选阻力时写上原来的；做法阻力和动作不同的不改成跟动作走', () => {
  const defs = [{ id: 'ct_x', category: 'equipment', resistance: 'plates' }];
  const st = {
    customs: [
      { id: 'c1', name: { cn: '甲', en: '' }, bodyPart: '', equipment: 'ct_x', tags: ['ct_x'] },
      { id: 'c2', name: { cn: '乙', en: '' }, bodyPart: '', equipment: 'tagMachine', variants: [{ id: 'v1', name: '', equipment: 'ct_x', tags: ['ct_x'] }] },
      { id: 'c3', name: { cn: '丙', en: '' }, bodyPart: '', equipment: 'ct_x', tags: ['ct_x'], variants: [{ id: 'v2', name: '', equipment: 'ct_x', tags: ['ct_x'] }] },
    ],
    overrides: {},
  };
  const out = L.EQ.planEquipmentToAttachment(st, 'ct_x', 'tagMachine', () => ({ equipment: '' }), defs);
  assert.deepEqual([out.customs[0].equipment, out.customs[0].resistance, out.customs[0].attachment], ['tagMachine', 'plates', 'ct_x']);
  assert.deepEqual(out.customs[1].variants.map(v => [v.equipment, v.resistance, v.attachment]), [['tagMachine', 'plates', 'ct_x']]);
  assert.deepEqual(out.customs[2].variants.map(v => [v.equipment, v.attachment]), [[undefined, 'ct_x']]);
});

// 防：删 / 并入确认框里的数不全（只数动作不数做法、不数台）
t('器材库 · tagImpact：动作、做法（器材看 equipment、配件看 attachment）、各馆按它存的台都数到；旧的「馆|器材|动作」键不算', () => {
  const r = id => ({ id, v: 10, u: 'kg' });
  const defs = [
    { id: 'd1', equipment: 'ct_a', variants: [{ id: 'v1', name: '', equipment: 'ct_a' }, { id: 'v2', name: '', attachment: 'ct_t' }] },
    { id: 'd2', equipment: 'tagMachine', attachment: 'ct_t', variants: [{ id: 'v3', name: '', equipment: 'ct_a' }, { id: 'v4', name: 'x', equipment: 'CT_A' }] },
    { id: 'd3', equipment: 'tagMachine' },
  ];
  const rigs = { 'A|ct_a': [r('1'), r('2')], 'B|ct_a~pair': [r('3')], 'A|ct_a|d1': [r('4')], 'A|~stack': [r('5')] };
  assert.deepEqual(L.EQ.tagImpact(defs, rigs, 'ct_a', 'equipment'), { exercises: 1, variants: 3, rigs: 3 });
  assert.deepEqual(L.EQ.tagImpact(defs, rigs, 'ct_t', 'attachment'), { exercises: 1, variants: 1, rigs: 0 });
});

// 防：删掉的器材存的台在馆档案里显示成原始 id（F-08）
t('馆档案 · 「存的台」只列器材还在的键：已删器材的键（含「~画法」键）不列，数据不删', () => {
  const r = id => ({ id, v: 10, u: 'kg' });
  const all = { 'A|ct_gone': [r('1')], 'A|ct_gone~pair': [r('2')], 'A|ct_live': [r('3')], 'A|tagMachine~fixed': [r('4')], 'A|~pair': [r('5')] };
  const live = eq => eq !== 'ct_gone';
  assert.deepEqual(L.LB.otherRigGroups(all, 'A', new Set(), live).map(g => g.key).sort(), ['A|ct_live', 'A|tagMachine~fixed', 'A|~pair']);
});

// 防：没练过的新做法铺成空行（换做法要从头试重量）；借来的那条把自己的做法带到新卡上
t('新卡的来源（cardSourceFor）：指定的做法没练过 → 借这个动作最近一次的并标 borrowed，做法不跟它走；练过就抄自己的', () => {
  const ws = [
    oneSet('n1', 1, { name: '高位下拉', variantId: 'wide', variantName: '宽握' }, 50),
    oneSet('n2', 5, { name: '高位下拉' }, 60),
  ];
  const src = variantId => L.LI.cardSourceFor({
    name: '高位下拉',
    variantId,
    aliasOf: () => undefined,
    resolveName: n => n,
    live: () => true,
    findLast: v => L.findLastIn(ws, n => n, e => e.variantId, '高位下拉', v),
    variantIdOf: e => e.variantId,
  });
  const fresh = src('v_new');
  assert.deepEqual([fresh.variantId, fresh.last.borrowed, fresh.last.ex.sets[0].weight], ['v_new', true, 50]);
  const own = src('');
  assert.deepEqual([own.variantId, own.last.borrowed, own.last.ex.sets[0].weight], [undefined, undefined, 60]);
  const never = L.LI.cardSourceFor({ name: '深蹲', variantId: 'x', aliasOf: () => undefined, resolveName: n => n, live: () => true, findLast: () => null, variantIdOf: e => e.variantId });
  assert.equal(never.last, null, '哪种做法都没练过：没有底稿');
});

// 防 gap-2#1①③：卡名是并入别名时选「标准」被别名认回并入做法；改名改成并进自己的旧动作的名字，拆回后两个同名
t('换做法与改名：并入别名的卡切到标准后名字换成目标名、读出来是标准；改名成并入源的名字被拒', () => {
  const st = mergeIn({ customs: [idDef('T', '高位下拉'), idDef('S', '窄距高位下拉')], overrides: {} }, 'S', 'T', 'v_m');
  const I = identity(st);
  const card = L.LI.switchedCardIdentity({ name: '窄距高位下拉' }, undefined, I.aliasOf, I.resolve);
  assert.equal(card.name, '高位下拉');
  assert.equal(I.vid(card), undefined);
  const T = st.customs.find(d => d.id === 'T');
  const clash = name =>
    L.findNameClash(
      { index: L.buildNameIndex([], st.customs, st.overrides), builtins: [], customs: st.customs, overrides: st.overrides, tagNames: () => [], lang: 'cn' },
      name,
      T.id,
    );
  assert.equal(clash('窄距高位下拉')?.kind, 'merged');
  assert.equal(clash('坐姿下拉'), null);
});

// ── 记录项落定要用的查询（utils/metricDefaults）────────────────────────────
// 防：把 0/0 空行当成记录，没练过的动作改有氧也被钉成重量 × 次数；漏掉训练中已有数的组，训练中改类型不落定（C105）
t('有记录的动作：只看有数的组（进行中那场的底稿行有数也算），旧名记到现名上', () => {
  const ex = (name, sets) => ({ id: name, name, category: 'STRENGTH', sets });
  const done = { id: 'w1', userId: 'u', date: ago(3), title: '', exercises: [ex('卧推', [{ id: 'a', weight: 60, reps: 5 }]), ex('Bench Old', [{ id: 'c', weight: 50, reps: 5 }])] };
  const live = {
    id: 'w2', userId: 'u', date: ago(0), title: '',
    exercises: [ex('农夫走', [{ id: 'b', weight: 70, reps: 6, ghost: true }]), ex('空的', [{ id: 'd', weight: 0, reps: 0 }])],
  };
  const got = L.MD.recordedNames([done, live], n => (n === 'Bench Old' ? '杠铃卧推' : n));
  assert.deepEqual([...got].sort(), ['农夫走', '卧推', '杠铃卧推'].sort());
});
// 防 gap-5#8：关掉的自定义项从选项里消失，历史上记的那一列再也点不回来
t('自定义记录项：这个动作历史里记过数的都列出来，0 和别的动作的不算', () => {
  const w = {
    id: 'w', userId: 'u', date: ago(1), title: '',
    exercises: [
      { id: 'e1', name: '跑步机', category: 'CARDIO', sets: [{ id: 's1', weight: 0, reps: 0, custom_坡度: 3, custom_心率: 0 }] },
      { id: 'e2', name: '划船', category: 'STRENGTH', sets: [{ id: 's2', weight: 0, reps: 0, custom_x: 5 }] },
    ],
  };
  assert.deepEqual(L.MD.customKeysIn([w], n => n, '跑步机'), ['custom_坡度']);
});
// 防：打错字建的自定义项关掉后定义永远留着（首选项「改一组带动后面的组」里删不掉）；也防删过头——别的动作开着、或历史里记过数的定义被删，方向 / 单位丢了
t('自定义记录项：关掉后没人用了才删定义（别的动作开着、任何一场记过数都算在用；自己这个动作的开关不算）', () => {
  const w = { id: 'w', userId: 'u', date: ago(1), title: '', exercises: [{ id: 'e1', name: '跑步机', category: 'CARDIO', sets: [{ id: 's1', weight: 0, reps: 0, custom_坡度: 3, custom_错字: 0 }] }] };
  const same = n => (n === 'Treadmill' ? '跑步机' : n);
  assert.equal(L.MD.customKeyInUse('custom_错字', [w], { 跑步机: ['duration', 'custom_错字'] }, same, '跑步机'), false, '只有自己开着、记的是 0');
  assert.equal(L.MD.customKeyInUse('custom_错字', [w], { Treadmill: ['custom_错字'] }, same, '跑步机'), false, '旧名下的配置还是自己');
  assert.equal(L.MD.customKeyInUse('custom_错字', [w], { 划船: ['custom_错字'] }, same, '跑步机'), true, '别的动作开着');
  assert.equal(L.MD.customKeyInUse('custom_坡度', [w], {}, same, '划船'), true, '历史里记过数');
});
// 防（X1-01）：打内置项的名字建出一个同名的自定义项，两颗一样的「重量」
t('「自定义」里打的名字：撞内置记录项（中英文、不分大小写）就是那一项，否则是自定义项', () => {
  assert.deepEqual(['重量', 'Reps', 'weight', '时长', 'RPE'].map(L.MD.typedMetricKey), ['weight', 'reps', 'weight', 'duration', 'custom_RPE']);
});

// 防（F-05）两头：恢复默认 / 删动作后没人用的定义删不掉、到处列着；或删过头——记过数、别的动作开着的定义没了，方向和单位丢了
t('自定义记录项清理与列出：没动作开着、也没记过数的才清；只被已删除动作开着的不列但不清', () => {
  const w = { id: 'w', userId: 'u', date: ago(1), title: '', exercises: [{ id: 'e1', name: '跑步机', category: 'CARDIO', sets: [{ id: 's1', weight: 0, reps: 0, custom_坡度: 3, custom_握历: 0 }] }] };
  const keys = ['custom_握历', 'custom_坡度', 'custom_别的'];
  const configs = { 深蹲: ['weight'], 划船: ['custom_别的'] };
  assert.deepEqual(L.MD.unusedCustomMetrics(keys, configs, [w]), ['custom_握历']);
  const listed = L.MD.listedCustomMetrics(['custom_a', 'custom_b', 'custom_c'], { 已删: ['custom_a', 'custom_b'], 在用: ['custom_b'] }, n => n === '已删');
  assert.deepEqual(listed, ['custom_b', 'custom_c']);
});

// 防：改单位 / 方向时说错影响几个动作（旧名和现名各算一次、只在历史里记过的漏掉）
t('这一项几个动作在用：开着的和记过数的合在一起，旧名并到现名', () => {
  const w = { id: 'w', userId: 'u', date: ago(1), title: '', exercises: [{ id: 'e1', name: '划船', category: 'STRENGTH', sets: [{ id: 's1', weight: 0, reps: 0, custom_x: 5 }] }] };
  const users = L.MD.metricUsers('custom_x', { Treadmill: ['custom_x'], 跑步机: ['custom_x'], 深蹲: ['weight'] }, [w], n => (n === 'Treadmill' ? '跑步机' : n));
  assert.deepEqual([...users].sort(), ['划船', '跑步机']);
});

// 防 gap-5#3：平板支撑、瑜伽第一次加进来只能记重量 × 次数；也防有人把计时默认塞进回落值，把按重量 × 次数记过的历史重读掉
t('记录项默认：计时 / 自由类第一次给时长，有氧跟首选项，农夫行走不给；回落值不变', () => {
  const byId = id => {
    const d = L.DEFAULT_EXERCISES.find(x => x.id === id);
    assert.ok(d, id);
    return d;
  };
  const cardio = ['duration', 'speed'];
  for (const id of ['plank', 'side_plank', 'yoga_flow', 'ball_basket', 'stretch_all', 'hiit_session']) {
    assert.deepEqual(L.MD.initialMetricsOf(byId(id), cardio), ['duration'], id);
  }
  assert.deepEqual(L.MD.initialMetricsOf({ id: '1732', name: { cn: '自建拉伸', en: '自建拉伸' }, category: 'FREE' }, cardio), ['duration']);
  assert.equal(L.MD.initialMetricsOf(byId('bp_barbell'), cardio), null);
  assert.equal(L.MD.initialMetricsOf(byId('farmer_walk'), cardio), null);
  assert.deepEqual(L.MD.initialMetricsOf(byId('run_tread'), cardio), cardio);
  assert.deepEqual(L.MD.initialMetricsOf(L.mergeOverride(byId('plank'), { category: 'CARDIO' }), cardio), cardio);
  assert.deepEqual(L.MD.fallbackMetricsOf(byId('plank').category, cardio), ['weight', 'reps']);
  // 返回的是新数组：调用方拿去写配置，不能和常量共用一个对象
  const a = L.MD.initialMetricsOf(byId('plank'), cardio);
  a.push('x');
  assert.deepEqual(L.MD.initialMetricsOf(byId('plank'), cardio), ['duration']);
});
// 防 D4 审查#1：补录 / 编辑旧训练加平板支撑时只看那一场之前的，漏掉之后按重量 × 次数记的，种下时长把那些历史重读掉
// 防 D4 审查#2：配过记录项（带重量的平板支撑）还按「第一次」给时长，计划开练把目标重量、次数丢掉
t('种子记录项：任何一场记过数就不种（含那一场自己和之后的），配置过的不种', () => {
  const plank = L.DEFAULT_EXERCISES.find(x => x.id === 'plank');
  const cardio = ['duration', 'speed'];
  const id = n => n;
  const w = (wid, d, sets) => ({ id: wid, userId: 'u', date: ago(d), title: '', exercises: [{ id: wid + 'e', name: '平板支撑', category: 'STRENGTH', sets }] });
  const later = w('w20', 5, [{ id: 's', weight: 10, reps: 1 }]);
  const backfill = { id: 'w10', userId: 'u', date: ago(15), title: '', exercises: [] };
  assert.equal(L.MD.seedMetricsOf(plank, '平板支撑', [backfill, later], id, {}, cardio), null, '之后的场记过');
  assert.equal(L.MD.seedMetricsOf(plank, '平板支撑', [later], id, {}, cardio), null, '编辑的就是记过的那一场');
  assert.deepEqual(L.MD.seedMetricsOf(plank, '平板支撑', [backfill, w('w0', 1, [{ id: 'z', weight: 0, reps: 0 }])], id, {}, cardio), ['duration']);
  assert.equal(L.MD.seedMetricsOf(plank, '平板支撑', [backfill], id, { 平板支撑: ['weight', 'reps', 'duration'] }, cardio), null, '配置过');
  assert.equal(L.MD.seedMetricsOf(plank, 'Plank', [backfill], n => (n === 'Plank' ? '平板支撑' : n), { 平板支撑: ['duration'] }, cardio), null, '配置按现名找');
});

// ── 逐场纪录改累计式、汇总全 App 共用一份（审查 C36 / scale-perf#2）────────────
{
  // 神谕：改累计式之前那份朴素的 findRecords，原样冻结在这里（每场把此前全部组从头扫一遍）
  const TOL = 0.1;
  const maxBy = (xs, f) => xs.reduce((b, x) => (b === undefined || f(x) > f(b) ? x : b), undefined);
  const oracle = (rule, history, current, gym) => {
    const g = gym ?? '';
    const past = history.filter(s => (rule.machine || (rule.signed && s.kg < 0) ? s.gym === g : true));
    const now = current.filter(s => s.reps > 0 || s.kg !== 0 || s.sec > 0 || s.km > 0 || s.kmh > 0);
    if (!past.length || !now.length) return [];
    const hits = [];
    // 距离、速度按写出来的两位小数比（默认公里）
    const cv = (s, k) => (k === 'duration' ? s.sec : L.roundShown(k, k === 'distance' ? s.km : s.kmh));
    const tolC = { distance: 0.005, speed: 0.005, duration: 0.5 };
    for (const k of rule.cardio) {
      const prev = Math.max(0, ...past.map(s => cv(s, k)));
      const best = maxBy(now, s => cv(s, k));
      if (prev > 0 && cv(best, k) > prev + tolC[k]) hits.push({ kind: k, prev, next: cv(best, k), at: best.at });
    }
    const sorted = () => hits.sort((a, b) => L.R.recordRank(a.kind) - L.R.recordRank(b.kind));
    if (!rule.tracksWeight) {
      if (rule.tracksReps) {
        const prev = Math.max(...past.map(s => s.reps));
        const best = maxBy(now, s => s.reps);
        if (best.reps > prev) hits.push({ kind: 'reps', prev, next: best.reps, at: best.at });
      }
      return sorted();
    }
    const loadOf = s => (rule.signed ? Math.max(0, s.kg) : s.kg);
    const lifted = s => s.reps > 0 || !(rule.signed || rule.tracksReps);
    const pastW = past.filter(lifted);
    const nowW = now.filter(s => lifted(s) && s.kg > 0);
    if (pastW.length && nowW.length) {
      const prev = Math.max(...pastW.map(loadOf));
      const best = maxBy(nowW, loadOf);
      if (loadOf(best) > prev + TOL && (prev > 0 || rule.signed)) hits.push({ kind: 'weight', prev, next: loadOf(best), at: best.at });
    }
    if (!rule.signed) {
      const pastE = past.map(s => L.R.e1rmOf(s.kg, s.reps)).filter(v => v != null);
      const nowE = now.map(s => ({ s, v: L.R.e1rmOf(s.kg, s.reps) })).filter(x => x.v != null);
      if (pastE.length && nowE.length) {
        const prev = Math.max(...pastE);
        const best = maxBy(nowE, x => x.v);
        if (best.v > prev + TOL * (1 + best.s.reps / 30)) hits.push({ kind: 'e1rm', prev, next: best.v, at: best.s.at });
      }
    }
    const fresh = now.filter(c => c.reps > 0 && !past.some(p => p.kg >= c.kg - TOL && p.reps >= c.reps));
    if (fresh.length) {
      const c = fresh.reduce((b, x) => (x.kg > b.kg + TOL || (Math.abs(x.kg - b.kg) <= TOL && x.reps > b.reps) ? x : b));
      const prev = Math.max(0, ...past.filter(p => p.kg >= c.kg - TOL).map(p => p.reps));
      hits.push({ kind: 'reps', prev, next: c.reps, atKg: c.kg, at: c.at });
    }
    if (!rule.signed) {
      const vol = s => Math.max(0, s.kg) * s.reps;
      const prev = Math.max(...past.map(vol));
      const best = maxBy(now, vol);
      if (prev > 0 && vol(best) > prev + TOL * best.reps) hits.push({ kind: 'volume', prev, next: vol(best), at: best.at });
    }
    return sorted();
  };

  // 固定种子的随机数据：自由重量 / 器械（按馆）/ 带号（辅助负、负重正、0）/ 只记次数 / 不记次数，
  // 底稿行、递减递增档、0 次的组、TOL 附近的浮点噪声、跨单位手打（102.06 / 102.1）、同一天两场、输入乱序
  let seed = 23;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = xs => xs[Math.floor(rnd() * xs.length)];
  const N_LIFT = 24;
  const metricsOf = i => (i % 6 === 0 ? ['reps'] : i % 6 === 1 ? ['weight', 'duration'] : i % 6 === 3 ? ['duration', 'distance'] : ['weight', 'reps']);
  const signedLift = i => i % 4 === 1 || i % 6 === 0;
  const machineLift = i => i % 3 === 2;
  const name = i => `动作${i}`;
  const idx = nm => Number(nm.slice(2));
  // 重量随场次慢慢往上走（纪录才会一直有人破）；三成照抄这个动作最近用过的重量再加一点噪声，专挑容差边上
  const recent = new Map();
  const kgOf = (i, progress) => {
    const used = recent.get(i) ?? [];
    if (used.length && rnd() < 0.35) return pick(used) + pick([0, 0.04, 0.099, 0.1, 0.101, -0.04]);
    let kg = Math.round((20 + 80 * progress + pick([-10, -5, 0, 0, 2.5, 5])) / 2.5) * 2.5;
    if (rnd() < 0.15) kg = Math.round(kg * K) / 10 / K * 10; // 按 lb 打的一位小数（102.06 一类）
    recent.set(i, [kg, ...used].slice(0, 6));
    return kg;
  };
  const mode = () => pick(['assisted', 'weighted', 'normal', undefined]);
  const set = (i, j, progress) => {
    const s = { id: `s${j}`, weight: kgOf(i, progress), reps: pick([0, 1, 3, 5, 5, 6, 8, 10, 12]), ...(signedLift(i) ? { bodyweightMode: mode() } : {}) };
    // 时长、距离（有氧 / 计时的纪录）：随机打，带容差边上的值；不记这些项的动作照样带着，判定不该看
    s.duration = pick([0, 600, 900, 900.4, 1200, 1500, 1800]) + Math.floor(rnd() * 600);
    s.distance = Math.round(rnd() * 1000) / 100 + pick([0, 0, 0.004, 0.006]);
    if (rnd() < 0.08) s.ghost = true;
    if (rnd() < 0.15) s.subSets = [{ weight: Math.max(0, s.weight + pick([-20, -10, 5])), reps: pick([0, 4, 8]), ...(signedLift(i) ? { bodyweightMode: mode() } : {}) }];
    return s;
  };
  const randomWorkouts = count => {
    const ws = [];
    for (let k = 0; k < count; k++) {
      const day = Math.floor(k * 0.8); // 每 5 场里约有一天练两场
      const exs = [];
      const n = 2 + Math.floor(rnd() * 4);
      for (let e = 0; e < n; e++) {
        const i = Math.floor(rnd() * N_LIFT);
        const sets = Array.from({ length: 1 + Math.floor(rnd() * 5) }, (_, j) => set(i, j, k / count));
        exs.push({ id: `w${k}e${e}`, name: name(i), category: 'STRENGTH', sets });
      }
      ws.push({ id: `w${k}`, date: new Date(NOW - (2000 - day) * DAY).toISOString(), gym: pick(['A', 'B', '', undefined]), exercises: exs });
    }
    // 打乱：WorkoutContext 是新的在前，导入 / 合并进来的不保证顺序
    for (let k = ws.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [ws[k], ws[j]] = [ws[j], ws[k]];
    }
    return ws;
  };
  const params = {
    stableIdOf: e => e.name,
    liftKey: e => e.name,
    resolveName: nm => nm,
    signedLoadOf: e => signedLift(idx(e.name)),
    getActiveMetrics: nm => metricsOf(idx(nm)),
    gymScoped: e => machineLift(idx(e.name)),
  };

  t('逐场纪录：累计判定和逐场重判一模一样', () => {
    // 防的错：C36 把逐场重扫改成累计摘要时把口径改错（前沿查询漏了容差、辅助组进了全局分区、并列时先到先得变成后到）——
    // 历史纪录点、特别关注「刚破纪录」、热力图、刊末页 PB 牌会一起错
    const lifts = L.buildLiftSummaries({ workouts: randomWorkouts(600), ...params });
    const kinds = new Map();
    let sessions = 0;
    for (const lift of lifts) {
      const rule = L.R.prRuleFor(metricsOf(idx(lift.baseName)), lift.signed, lift.machine,
        lift.sessions.flatMap(s => s.cards.flatMap(c => L.R.prSetsOf(c, s.gym, lift.signed))));
      const hist = [];
      for (const s of lift.sessions) {
        const cur = s.cards.flatMap(c => L.R.prSetsOf(c, s.gym, lift.signed));
        const want = oracle(rule, hist, cur, s.gym);
        assert.deepEqual(s.records, want.map(h => h.kind), `${lift.key} ${s.workoutId}`);
        // prDetect / ExerciseCard 走的 findRecords：整份 RecordHit（prev / next / at / atKg）一样，换个馆判也一样
        for (const g of [s.gym, 'A', 'B', '']) assert.deepEqual(L.R.findRecords(rule, hist, cur, g), oracle(rule, hist, cur, g), `${lift.key} ${s.workoutId} @${g}`);
        for (const h of want) kinds.set(h.kind, (kinds.get(h.kind) ?? 0) + 1);
        hist.push(...cur);
        sessions++;
      }
    }
    assert.ok(sessions > 1500, `sessions ${sessions}`);
    // 数据得真把四种纪录都造出来，否则比对的是一堆空数组
    for (const k of ['weight', 'e1rm', 'reps', 'volume', 'distance', 'speed', 'duration']) assert.ok((kinds.get(k) ?? 0) > 5, `${k}: ${kinds.get(k)}`);
  });

  t('单个动作 8000 场的汇总耗时随场次线性涨', () => {
    // 防的错：C36 的根因退回来 —— 每场把此前全部组从头扫，单个动作 O(场次²)，2000 场切一次页要一秒。
    // 两边差 16 倍：累计式的比值在 16 上下，从头扫的过百，上限 40 离两头都远。
    // 500 场那边一次采样连跑 16 遍、两边交替取样，机器忙时受的干扰才对等
    const one = count =>
      Array.from({ length: count }, (_, k) => ({
        id: `p${k}`,
        date: new Date(NOW - (count - k) * DAY).toISOString(),
        exercises: [{ id: `p${k}e`, name: '动作2', category: 'STRENGTH', sets: Array.from({ length: 6 }, (_, j) => ({ id: `s${j}`, weight: 40 + Math.floor(rnd() * 120) / 2, reps: 1 + Math.floor(rnd() * 12) })) }],
      }));
    const p = { ...params, gymScoped: () => false };
    const time = (ws, reps) => {
      const t0 = performance.now();
      for (let k = 0; k < reps; k++) L.buildLiftSummaries({ workouts: ws, ...p });
      return (performance.now() - t0) / reps;
    };
    const few = one(500);
    const many = one(8000);
    time(few, 16); // 预热
    let tFew = Infinity;
    let tMany = Infinity;
    for (let r = 0; r < 5; r++) {
      tFew = Math.min(tFew, time(few, 16));
      tMany = Math.min(tMany, time(many, 1));
    }
    const ratio = tMany / tFew;
    assert.ok(ratio < 40, `t8000 / t500 = ${ratio.toFixed(1)}`);
  });

  t('做完的训练：进行中那场开 / 关、换了新数组但内容没变，都返回同一个数组（汇总不重算）', () => {
    // 防的错：C36 加第一个动作、冷启动接回进行中那场时 inProgress 翻转，过滤结果没变却换了新数组，全部历史整份重判
    const done = id => ({ id, date: ago(3), exercises: [{ id: `${id}e`, name: '卧推', sets: [{ id: 's', weight: 60, reps: 5 }] }] });
    const a = done('a'), b = done('b'), c = done('c');
    const fresh = { id: '新场id', date: ago(0), exercises: [{ id: 'x', name: '卧推', sets: [{ id: 's', weight: 60, reps: 5, ghost: true }] }] };
    const all = [fresh, a, b, c];
    const first = L.doneWorkoutsOf(all, undefined);
    assert.deepEqual(first.map(w => w.id), ['a', 'b', 'c']);
    assert.equal(L.doneWorkoutsOf(all, '新场id'), first);
    assert.equal(L.doneWorkoutsOf([...all], '新场id'), first);
    // 进行中那场有做完的组：在 all 里时要排除，不排除就是另一个结果
    const live = { ...fresh, exercises: [{ ...fresh.exercises[0], sets: [{ id: 's', weight: 60, reps: 5 }] }] };
    assert.equal(L.doneWorkoutsOf([live, a, b, c], live.id), first);
    assert.deepEqual(L.doneWorkoutsOf([live, a, b, c], undefined).map(w => w.id), ['新场id', 'a', 'b', 'c']);
    const b2 = { ...b };
    const changed = L.doneWorkoutsOf([fresh, a, b2, c], undefined);
    assert.notEqual(changed, first);
    assert.equal(changed[1], b2);
  });

  t('按动作汇总：只换星标 / 备注不重算，换了汇总真正用到的（liftKey、动作覆盖层）才重算', () => {
    // 防的错：scale-perf#2 拿整个 prefs 当缓存键，点星、存备注、特别关注每一下都把全部历史整份重判
    const ws = L.doneWorkoutsOf(randomWorkouts(20), undefined);
    const def = { id: 'd', name: { cn: '动作2', en: 'Lift 2' }, category: 'STRENGTH', resistance: 'stack', equipment: 'machine' };
    const prefs = {
      findExerciseDef: nm => (nm === '动作2' ? def : undefined),
      variantIdOf: () => undefined,
      liftKey: e => e.name,
      stableIdOf: e => e.name,
      resolveName: nm => nm,
      signedLoadOf: () => false,
      getActiveMetrics: () => ['weight', 'reps'],
      attrsOf: d => ({ equipment: d.equipment, resistance: d.resistance }),
      exerciseOverrides: {},
      starredExercises: {},
      exerciseNotes: {},
    };
    const out = L.liftSummariesFor(ws, prefs);
    assert.equal(out.find(l => l.key === '动作2').machine, true, 'gymScoped built from the library lookup');
    assert.equal(L.liftSummariesFor(ws, { ...prefs, starredExercises: { 动作2: 1 }, exerciseNotes: { 动作2: 'x' } }), out);
    assert.notEqual(L.liftSummariesFor(ws, { ...prefs, liftKey: e => e.name }), out);
    const again = L.liftSummariesFor(ws, prefs);
    assert.notEqual(L.liftSummariesFor(ws, { ...prefs, exerciseOverrides: {} }), again);
    // 防的错：有氧的记录项读首选项、getActiveMetrics 身份不变 —— 改了有氧记哪几项，比哪几种有氧纪录（prRuleFor）却还是旧的（审查 C85）
    const cached = L.liftSummariesFor(ws, prefs);
    assert.equal(L.liftSummariesFor(ws, prefs), cached);
    L.AP.writeAppPrefs({ cardioMetrics: ['duration'] }, 1);
    try {
      assert.notEqual(L.liftSummariesFor(ws, prefs), cached);
    } finally {
      L.AP.writeAppPrefs(undefined, 0);
    }
  });
}

// ── 热身区的卡（types.Exercise.warm）────────────────────────────────
t('热身卡：不进纪录和逐场数据、不算容量；底稿热身只抄热身、正式只抄正式', () => {
  const C = (id, name, sets, warm) => ({ id, name, category: 'STRENGTH', sets: sets.map(([weight, reps], i) => ({ id: `${id}${i}`, weight, reps })), ...(warm ? { warm: true } : {}) });
  const W = (id, date, exs) => ({ id, date, exercises: exs });
  const vOf = e => e.variantId;
  // 新的在前。w2：卧推热身 40、正式 80；w1：只有正式 75；w0：只当热身做过的绕环
  const ws = [
    W('w2', '2026-11-20T10:00:00Z', [C('h', '卧推', [[40, 10], [50, 5]], true), C('f', '卧推', [[80, 5]])]),
    W('w1', '2026-11-10T10:00:00Z', [C('f1', '卧推', [[75, 5]])]),
    W('w0', '2026-11-01T10:00:00Z', [C('r', '绕环', [[0, 20]], true), C('h0', '卧推', [[90, 1]], true)]),
  ];
  assert.deepEqual(L.R.prSetsOf(ws[0].exercises[0], '', false), [], '热身卡的组不参与任何纪录比较');
  assert.equal(L.R.prSetsOf(ws[0].exercises[1], '', false).length, 1);
  const lifts = L.buildLiftSummaries({
    workouts: ws,
    stableIdOf: e => e.name,
    liftKey: e => e.name,
    resolveName: n => n,
    signedLoadOf: () => false,
    getActiveMetrics: () => ['weight', 'reps'],
  });
  assert.deepEqual(lifts.map(l => l.key), ['卧推'], '只当热身做过的动作不出现在纪录里');
  const bench = lifts[0];
  assert.deepEqual(bench.sessions.map(s => s.workoutId), ['w1', 'w2'], 'w0 那场卧推只有热身卡：不算一场');
  assert.equal(bench.best.weight.value, 80, '热身区里的 90 不是最佳');
  assert.deepEqual(bench.sessions[1].exerciseIds, ['f']);
  // 结束训练的 PB 牌：热身卡里比历史重的不触发
  const pr = L.detectPRs({ resolveName: n => n, keyOf: e => e.name, isSigned: () => false, gymScoped: () => false, getActiveMetrics: () => ['weight', 'reps'], unitLabel: 'kg', history: [ws[1]], session: W('now', '2026-11-25T10:00:00Z', [C('x', '卧推', [[100, 1]], true)]) });
  assert.equal(pr.stamps.length, 0);
  // 底稿
  const last = (warm, skip) => L.findLastIn(ws, n => n, vOf, '卧推', '', skip, undefined, undefined, warm);
  assert.deepEqual(last(true).exs.map(e => e.id), ['h'], '热身卡抄上一次的热身卡');
  assert.deepEqual(last(false).exs.map(e => e.id), ['f'], '正式卡不把热身的 40 / 50 合进底稿');
  assert.deepEqual(last(true, 'w2').exs.map(e => e.id), ['h0'], 'w1 没做热身：跳过它找更早的热身');
  assert.equal(L.findLastIn(ws, n => n, vOf, '绕环', ''), null, '只当热身做过的，加到正式区没有底稿');
  assert.equal(L.findLastIn(ws.slice(1, 2), n => n, vOf, '卧推', '', undefined, undefined, undefined, true), null, '没当热身做过：不借正式组的重量');
});

// ── 计划 ⇄ 工作台（utils/planBench）：计划编辑页就是训练页，卡片和计划行互相转 ─────────────────
const benchCard = (id, name, sets, extra = {}) => ({ id, name, category: 'STRENGTH', sets, ...extra });
const benchSet = (id, weight, reps, extra = {}) => ({ id, weight, reps, ghost: true, ...extra });

// 防：底稿标记（ghost / prefillRef / draftAuto / touched / seq …）跟着计划进库、同步到别的设备，开练时被当成「已经取整过 / 已经动过」
t('工作台 → 计划行：组上只留值，工作台标记一个不带（递减档一样）；做法没写记成标准，动作组合 / 热身跟着卡走', () => {
  const marks = { prefillRef: { kg: 60, unit: 'kg' }, draftAuto: true, touched: { weight: true }, seq: 3, added: true, want: 61, checkWeight: true };
  const [row, warm] = L.PB.benchToPlan(
    [
      benchCard('a', '卧推', [benchSet('s0', 60, 8, { ...marks, plateUnit: 'kg', subSets: [{ id: 'x', weight: 40, reps: 6, prefillRef: { kg: 40, unit: 'kg' }, draftAuto: true, touched: { reps: true } }] }), benchSet('s1', 60, 6)], { altGroup: 'g1', bodyPart: 'subChest', tags: ['tagBarbell'], prefillFrom: '2026-11-01', prefillIds: ['z'], instanceConfig: { bodyweightMode: 'none' } }),
      benchCard('b', '绕环', [benchSet('t0', 0, 10)], { warm: true, variantId: 'v1', variantName: '左' }),
    ],
    null,
  );
  assert.deepEqual(row.sets, [
    { id: 'p0', weight: 60, reps: 8, plateUnit: 'kg', subSets: [{ id: 'p0_sub0', weight: 40, reps: 6 }] },
    { id: 'p1', weight: 60, reps: 6 },
  ]);
  assert.deepEqual([row.variantId, row.altGroup, row.bodyPart, row.tags, row.instanceConfig], ['', 'g1', 'subChest', ['tagBarbell'], { bodyweightMode: 'none' }]);
  assert.ok(!('prefillFrom' in row) && !('prefillIds' in row) && !('warm' in row));
  // 摘要给旧客户端和计划卡：组数 + 第一组
  assert.deepEqual([row.targetSets, row.targetReps, row.targetWeight], [2, 8, 60]);
  assert.deepEqual([warm.warm, warm.variantId, warm.variantName, warm.targetSets, warm.targetReps, 'targetWeight' in warm], [true, 'v1', '左', 1, 10, false]);
});

// 防两头：没动过的卡把排计划那天的参考值钉死（开练时不跟最新记录）；动过的卡没存下来（开练时用户的改动没了）
t('没改的卡不存逐组目标（开练跟当时的历史）；改一个数、删一组、换自重类型都存', () => {
  const base = () => benchCard('a', '卧推', [benchSet('s0', 60, 8, { prefillRef: { kg: 60, unit: 'kg' }, draftAuto: true }), benchSet('s1', 60, 8)], { instanceConfig: { bodyweightMode: 'none' } });
  // 重铺出来的那份 id 不一样、标记不一样：只比值
  const fresh = [benchCard('zz', '卧推', [benchSet('q0', 60, 8), benchSet('q1', 60, 8)], { instanceConfig: { bodyweightMode: 'none' } })];
  const save = card => L.PB.benchToPlan([card], fresh)[0];
  const same = save(base());
  assert.ok(!('sets' in same) && !('targetSets' in same) && !('targetReps' in same) && !('targetWeight' in same) && !('instanceConfig' in same), JSON.stringify(same));
  assert.equal(same.variantId, '');
  const edited = base();
  edited.sets[1] = { ...edited.sets[1], reps: 6, touched: { reps: true } };
  assert.equal(save(edited).sets.length, 2);
  assert.deepEqual(save(edited).sets.map(s => s.reps), [8, 6]);
  const shorter = base();
  shorter.sets = shorter.sets.slice(0, 1);
  assert.equal(save(shorter).targetSets, 1);
  assert.ok(save({ ...base(), instanceConfig: { bodyweightMode: 'assisted' } }).sets, '换了自重类型');
  // 重铺的张数对不上（不该发生）：全部照卡上的存，不猜
  assert.ok(L.PB.benchToPlan([base(), base()], fresh).every(r => r.sets));
});

// 防：旧版客户端只认 target*，它改了组数 / 次数 / 重量后同步回来，新端还照旧的逐组目标铺，用户在手机上改的白改
t('读计划行：逐组目标的摘要和 target* 对不上（旧客户端改过）就丢掉逐组目标；对得上、形状对才留', () => {
  const c = pe => L.LD.cleanPlanExercise(pe);
  const sets = [{ id: 'p0', weight: 60, reps: 8 }, { id: 'p1', weight: 55, reps: 8 }];
  const row = { id: 'a', name: '卧推', category: 'STRENGTH', variantId: '', sets, ...L.LD.planSummary(sets) };
  assert.deepEqual(c(row), row);
  for (const patch of [{ targetSets: 3 }, { targetReps: 10 }, { targetWeight: 62.5 }, { targetWeight: undefined }]) {
    const got = c({ ...row, ...patch });
    assert.ok(!('sets' in got), JSON.stringify(patch));
    assert.equal(got.variantId, '', '做法是行上的，留着');
  }
  for (const bad of [[], 'x', [null], [{ id: 'p0', weight: '60', reps: 8 }]]) assert.ok(!('sets' in c({ ...row, sets: bad })), JSON.stringify(bad));
  // 有氧 / 辅助：摘要里没有重量，两边都没有就算对上
  const cardio = [{ id: 'p0', weight: 0, reps: 0, duration: 600 }];
  assert.deepEqual(L.LD.planSummary(cardio), { targetSets: 1 });
  assert.ok(c({ id: 'r', name: '跑步', category: 'CARDIO', sets: cardio, targetSets: 1 }).sets);
});

// 防：有逐组目标的行开练时又叠上历史底稿（行数变成上一次的），或铺成做完的组（不点组号就直接入册）
t('有逐组目标的行开练：组数就是计划的、全是待做、id 不撞；按今天的馆取整并标成计划来的；不取整（进编辑页）时原样', () => {
  const plan = [{ id: 'p0', weight: 22 * LB, reps: 9, subSets: [{ id: 'p0_sub0', weight: 16.6 * LB, reps: 6 }] }, { id: 'p1', weight: 22 * LB, reps: 8 }, { id: 'p2', weight: 0, reps: 12 }];
  const card = { ...ex1, id: 'card' };
  const raw = L.PB.planCardSets(plan, card, null, undefined, ['weight', 'reps']);
  assert.deepEqual(raw.map(s => [s.id, s.ghost, s.weight, s.reps]), [['card_p0', true, 22 * LB, 9], ['card_p1', true, 22 * LB, 8], ['card_p2', true, 0, 12]]);
  assert.equal(raw[0].subSets[0].id, 'card_p0_sub0');
  assert.ok(raw.every(s => !s.prefillRef));
  const snapped = L.PB.planCardSets(plan, card, L.makeRounder(pinInfo, 'lbs', lbCtx(10), false), 'G', ['weight', 'reps']);
  assert.equal(snapped.length, 3);
  assert.ok(snapped.every(s => s.ghost && s.prefillRef?.plan === true), '计划来的：切单位从计划的数重算，眉批写「计划 x」');
  assert.equal(new Set(snapped.map(s => s.id)).size, 3);
  assert.equal(lbsOf(snapped[0])[0] % 10, 0, '按这个馆的格子取整');
  assert.equal(snapped[0].subSets[0].prefillRef.plan, true);
});

// 防（C-01）：做法并进别的做法 / 并回默认之后，计划和组合行上还存着旧 id，被当成「已删」改按上一次铺，保存一次组合指定的做法就丢了
t('计划行的做法 id：并进别的做法的跟过去、并回默认的算标准、真删了的才不指定；旧动作名算目标上那个做法', () => {
  const known = [{ id: 'v_wide' }, { id: 'v_pause' }, { id: 'va' }, { id: 'v_gone' }, { id: 'v_std' }];
  const variantIdOf = ex => L.LI.variantIdIn(ex, { 旧卧推: 'va' }, known, { folded: ['v_std'], redirects: { v_wide: 'v_pause' } });
  const live = id => id === 'v_pause' || id === 'va';
  const of = (variantId, name = '卧推') => L.PB.planVariantOf({ name, variantId }, variantIdOf, live);
  assert.equal(of('v_wide'), 'v_pause', '并进另一个做法');
  assert.equal(of('v_std'), '', '并回默认');
  assert.equal(of('v_gone'), undefined, '真删了');
  assert.equal(of(''), '', '标准');
  assert.equal(of(undefined), undefined, '旧行没写做法：照历史推');
  assert.equal(of('', '旧卧推'), 'va', '旧动作并进来了：它的标准现在是那个做法');
});

// 防（J-04）：同名热身行占了序号，两张正式卡都抄上一场第二张卡（100×5×3 那张没了）
t('计划里同名行：热身和正式各数各的，正式第 k 行抄上一场第 k 张同项目卡', () => {
  const rows = [{ name: '卧推', warm: true }, { name: '卧推' }, { name: '深蹲' }, { name: '卧推' }];
  const slot = i => L.PB.planSlot(rows, i, n => n, () => '');
  assert.deepEqual([slot(0), slot(1), slot(3)], [{ index: 0, count: 1 }, { index: 0, count: 2 }, { index: 1, count: 2 }]);
  const hit = { ex: { id: 'a' }, exs: [{ id: 'a' }, { id: 'b' }], workout: {} };
  assert.deepEqual(L.sourceCards(hit, slot(1).index, slot(1).count).map(x => x.id), ['a']);
  // 热身 + 一行正式：正式那行抄那场合起来的全部组
  const two = L.PB.planSlot([rows[0], rows[1]], 1, n => n, () => '');
  assert.deepEqual(L.sourceCards(hit, two.index, two.count).map(x => x.id), ['a', 'b']);
});

// 防（H-05）：关掉的记录项照计划里的数铺进组、结束时看不见地入册，打开记录项后冒出来
t('逐组目标只铺开着的记录项：关了重量，母组和递减档的重量、正负号都不带；两项全关递减档也不要', () => {
  const plan = [{ id: 'p0', weight: 10, reps: 8, bodyweightMode: 'weighted', plateUnit: 'kg', duration: 30, subSets: [{ id: 'p0_sub0', weight: 5, reps: 4, bodyweightMode: 'weighted' }] }];
  const card = { ...ex1, id: 'card' };
  const [reps] = L.PB.planCardSets(plan, card, null, undefined, ['reps']);
  assert.deepEqual([reps.weight, reps.reps, reps.bodyweightMode, reps.plateUnit, reps.duration, reps.ghost], [0, 8, undefined, undefined, undefined, true]);
  assert.deepEqual([reps.subSets[0].weight, reps.subSets[0].reps, reps.subSets[0].bodyweightMode], [0, 4, undefined]);
  const [timed] = L.PB.planCardSets(plan, card, null, undefined, ['duration']);
  assert.deepEqual([timed.weight, timed.reps, timed.duration, 'subSets' in timed], [0, 0, 30, false]);
  const [all] = L.PB.planCardSets(plan, card, null, undefined, ['weight', 'reps'], true);
  assert.deepEqual([all.weight, all.bodyweightMode, all.subSets[0].weight, all.subSets[0].bodyweightMode], [10, 'weighted', 5, 'weighted']);
});

// 防：计划编辑沿用编辑旧训练的比较键（只看会入册的组）—— 刚加的没练过的动作只有一行空组，被当成没改，保存键灰着存不了
t('计划改没改：加一张只有空组的卡、改标题 / 日期 / 备注、拆动作组合、挪进热身都算改；底稿标记和 id 变了不算', () => {
  const w = (over = {}) => ({ id: 'plan:new', title: '', date: L.PB.planDateIso('2026-12-05'), notes: '', exercises: [], ...over });
  const k = L.PB.planBenchKey;
  const empty = benchCard('a', '新动作', [benchSet('s0', 0, 0)]);
  assert.notEqual(k(w({ exercises: [empty] })), k(w()));
  const two = [benchCard('a', '内收', [benchSet('s0', 40, 12)], { altGroup: 'g' }), benchCard('b', '外展', [benchSet('t0', 40, 12)], { altGroup: 'g' })];
  const base = k(w({ exercises: two }));
  assert.equal(k(w({ exercises: two.map((e, i) => ({ ...e, id: `z${i}`, sets: e.sets.map(s => ({ ...s, id: 'q', prefillRef: { kg: 40, unit: 'kg' }, draftAuto: true })) })) })), base);
  for (const over of [{ title: 'x' }, { notes: 'x' }, { date: L.PB.planDateIso('2026-12-06') }, { gym: 'B' }]) assert.notEqual(k(w({ exercises: two, ...over })), base, JSON.stringify(over));
  assert.notEqual(k(w({ exercises: two.map(({ altGroup: _g, ...e }) => e) })), base, '拆开');
  // 动作组合只比谁和谁一组：组 id 每次铺卡都换，接回的草稿带着旧 id，不能因此一直算改过
  assert.equal(k(w({ exercises: two.map(e => ({ ...e, altGroup: 'other' })) })), base, '组 id 换了、分组没变');
  const four = [...two, ...two.map(e => ({ ...e, id: e.id + '2', altGroup: 'h' }))];
  assert.notEqual(k(w({ exercises: four.map(e => ({ ...e, altGroup: 'g' })) })), k(w({ exercises: four })), '两组并成一组');
  assert.notEqual(k(w({ exercises: [{ ...two[0], warm: true }, two[1]] })), base, '挪进热身');
  // 草稿键：新建 / 已有计划往返
  const id = L.PB.planBenchId({ id: 'sw_1_a@b', status: 'planned' });
  assert.equal(L.PB.planScheduleIdOf(L.PB.planDraftKeyOf(id)), 'sw_1_a@b');
  assert.equal(L.PB.planScheduleIdOf(L.PB.planDraftKeyOf(L.PB.planBenchId(null))), null);
  assert.equal(L.PB.planDraftKeyOf('1796504910953'), null, '普通训练的 id 不是计划工作台');
  assert.equal(L.PB.planDraftKeyOf(null), null);
});

// 防：从模板排到某天，保存时把那份模板当成要改的那一份写回去（模板变成一份带日期的计划）；编辑模板认不出来，存成排在今天的计划
t('模板的草稿键：认得出是模板；新建模板、从模板排到某天都是新建，不指向存着的哪一份', () => {
  const key = (s, e) => L.PB.planDraftKeyOf(L.PB.planBenchId(s, e));
  const tpl = { id: 'sw_9_t', status: 'template' };
  assert.equal(L.PB.planIsTemplate(key(tpl)), true);
  assert.equal(L.PB.planScheduleIdOf(key(tpl)), 'sw_9_t');
  assert.equal(L.PB.planIsTemplate(key(null, { template: true })), true);
  assert.equal(L.PB.planScheduleIdOf(key(null, { template: true })), null);
  const seeded = key(null, { from: 'sw_9_t' });
  assert.equal(L.PB.planIsTemplate(seeded), false, '排出来的是计划');
  assert.equal(L.PB.planScheduleIdOf(seeded), null, '保存是新建一份，不写回模板');
  assert.notEqual(seeded, key(null), '和「安排训练」的新建草稿分槽');
  assert.equal(L.PB.planIsTemplate(key({ ...tpl, status: 'planned' })), false);
});

// 防：已完成的计划改了日期，原样保留 completed 和 linkedWorkoutId —— 新日子上显示「已完成」却没练过，原日子上那场练过的记录失去计划
t('保存计划的去向：已完成改日期＝另排一份（计划中、无关联训练）；跳过改日期回计划中；同一天照旧', () => {
  const done = { date: '2026-12-01', status: 'completed', linkedWorkoutId: 'w1' };
  assert.deepEqual(L.PB.planSaveOf(done, '2026-12-05', false), { fork: true, status: 'planned', linkedWorkoutId: undefined });
  assert.deepEqual(L.PB.planSaveOf(done, '2026-12-01', false), { fork: false, status: 'completed', linkedWorkoutId: 'w1' }, '同一天改别的：仍是那份');
  assert.deepEqual(L.PB.planSaveOf({ ...done, status: 'skipped', linkedWorkoutId: undefined }, '2026-12-05', false), { fork: false, status: 'planned', linkedWorkoutId: undefined });
  assert.deepEqual(L.PB.planSaveOf({ ...done, status: 'planned', linkedWorkoutId: undefined }, '2026-12-05', false), { fork: false, status: 'planned', linkedWorkoutId: undefined });
  assert.deepEqual(L.PB.planSaveOf(undefined, '2026-12-05', false), { fork: false, status: 'planned', linkedWorkoutId: undefined }, '新建');
  assert.deepEqual(L.PB.planSaveOf(done, '', true), { fork: false, status: 'template', linkedWorkoutId: undefined });
});

// 防：把练过的一场存成模板时带上了那天的数 —— 模板钉死在旧数上，之后每次开练都不跟最新记录
t('存为模板：练过的一场只存排了哪些动作，不带逐组目标；模板没有日期和计划关联', () => {
  const cards = [
    benchCard('a', '内收', [benchSet('s0', 40, 12)], { altGroup: 'g', variantId: 'v1', variantName: '单腿' }),
    benchCard('b', '外展', [benchSet('t0', 45, 10)], { altGroup: 'g', warm: true }),
  ];
  const rows = L.PB.benchToPlan(cards, null).map(L.PB.barePlanRow);
  assert.deepEqual(rows.map(r => [r.name, r.variantId, r.altGroup, !!r.warm]), [['内收', 'v1', 'g', false], ['外展', '', 'g', true]]);
  for (const r of rows) for (const k of ['sets', 'targetSets', 'targetReps', 'targetWeight', 'instanceConfig']) assert.equal(k in r, false, k);
  const tpl = L.PB.newTemplate({ title: ' 腿日 ', notes: '' }, rows, 'sw_1_x', '2026-12-05T10:00:00.000Z');
  assert.deepEqual([tpl.status, tpl.date, tpl.title, tpl.notes, tpl.linkedWorkoutId], ['template', '', '腿日', undefined, undefined]);
  assert.equal('gym' in tpl, false);
  assert.equal(L.PB.newTemplate({ title: '腿日', gym: 'fit4less' }, rows, 'sw_2_x', '2026-12-05T10:00:00.000Z').gym, 'fit4less', '组合记着来源的馆');
});

t('计划用哪个馆：按顺序取第一个还在的，删掉的馆不算（得重新选）', () => {
  assert.equal(L.PB.knownGym(['删掉的', undefined, 'B'], ['A', 'B']), 'B');
  assert.equal(L.PB.knownGym(['A', 'B'], ['A', 'B']), 'A');
  assert.equal(L.PB.knownGym([undefined, '删掉的'], ['A']), undefined);
});

// 防：计划编辑页按别的片子取整、或者改一格就把取整值落库——135 lb 存进计划再开练变成 130（作者真机报）
t('计划往返：lb 馆的历史铺进编辑页原样，只改次数存下来，回这个馆开练还是 135 / 225 / 245；kg 馆开练按它的片取整一次', () => {
  const lb = L.makeRounder({ kind: 'plates' }, 'lbs', lbCtx(5), false);
  const kg = L.makeRounder({ kind: 'plates' }, 'kg', { unit: 'kg', plates: [20, 15, 10, 5, 2.5], bar: 20, inc: 5 }, false);
  const hist = [135, 225, 245].map((n, i) => ({ id: `h${i}`, weight: n / K, reps: 5, plateUnit: 'lbs' }));
  const card = { id: 'c', name: '硬拉', category: 'STRENGTH', sets: [], prefillGym: 'F' };
  const fresh = { ...card, sets: L.roundPrefill(hist, card, lb, 'F') };
  const edited = { ...card, sets: fresh.sets.map((s, i) => (i ? s : { ...s, reps: 8 })) };
  const [row] = L.PB.benchToPlan([edited], [fresh]);
  const shown = (r, gym, f) => L.PB.planCardSets(row.sets, card, r, gym, ['weight', 'reps']).map(s => Math.round(s.weight * f * 100) / 100);
  assert.deepEqual(shown(lb, 'F', K), [135, 225, 245]);
  assert.deepEqual(shown(kg, 'G', 1), [60, 100, 110]);
  const ref = L.PB.planCardSets(row.sets, card, kg, 'G', ['weight', 'reps'])[0].prefillRef;
  assert.deepEqual([ref.unit, ref.plan], ['lbs', true]);
});

// ── 动作组合清单（utils/altCombos，2026-12-05）─────────
{
  const id = n => n;
  const vid = e => e.variantId;
  const set = { id: 's', reps: 5 };
  const card = (name, g, extra = {}) => ({ id: `${name}@${g}`, name, category: 'STRENGTH', sets: [set], altGroup: g, ...extra });
  const done = (wid, at, exercises) => ({ id: wid, date: at, finishedAt: at, status: 'completed', exercises });
  const ms = s => Date.parse(s);

  const S = name => ({ name, variantId: '' });
  /** 清单里的一条；键＝成员签名（altCombos.comboSig 没导出，存储里就是这个样子） */
  const combo = (members, at, name) => ({
    [members.map(m => (m.variantId === undefined ? m.name : `${m.name}\u0001${m.variantId}`)).sort().join('\n')]: { members, at, ...(name ? { name } : {}) },
  });
  const namesOf = combos => combos.map(c => c.members.map(e => e.name + (e.variantId ? `/${e.variantId}` : '')).join('+'));

  t('动作组合清单 · 收录：只收起了名字的组合，跑两遍第二遍没变化；没名字的不新建条目；删过的不被更早的训练带回，之后起着名字又练了一次才回来', () => {
    // 防的错：临时并的组（没名字）结束后也进了列表；每次列表变化都重写清单（和自己的写入打转）；清单里删掉的下次启动又从历史里冒出来
    const N = { altName: '推胸' }, M = { altName: '手臂' };
    const w1 = done('w1', '2026-11-01T10:00:00Z', [
      card('卧推', 'g', N), card('飞鸟', 'g', N), card('深蹲', 'solo'),
      card('弯举', 'h', M), card('下压', 'h', { ...M, sets: [{ id: 'x', reps: 5, ghost: true }] }),
      card('硬拉', 'u'), card('划船', 'u'),
    ]);
    const open = { id: 'open', date: '2026-11-05T10:00:00Z', exercises: [card('引体', 'g', N), card('臂屈伸', 'g', N)] };
    const l1 = L.AC.collectAltCombos({}, [open, w1], id, vid);
    assert.deepEqual(Object.values(l1), [{ members: [S('卧推'), S('飞鸟')], at: ms('2026-11-01T10:00:00Z'), name: '推胸' }], '没名字的组、只有一个成员做完的组、没结束的那场都不收');
    assert.equal(L.AC.collectAltCombos(l1, [open, w1], id, vid), null, '第二遍没有变化');
    const sig = Object.keys(l1)[0];
    const dropped = L.AC.dropAltCombo(l1, sig, ms('2026-11-02T00:00:00Z'));
    assert.equal(L.AC.collectAltCombos(dropped, [w1], id, vid), null, '删掉之后，更早的训练不把它带回来');
    assert.deepEqual(L.AC.liveAltCombos(dropped, id, vid), [], '删掉的不列');
    const bare = done('w2', '2026-11-03T10:00:00Z', [card('飞鸟', 'k'), card('卧推', 'k')]);
    assert.equal(L.AC.collectAltCombos(dropped, [bare, w1], id, vid), null, '删掉之后没起名又这样练了一次：不回来');
    const w3 = done('w3', '2026-11-04T10:00:00Z', [card('飞鸟', 'k', N), card('卧推', 'k', N)]);
    const back = L.AC.collectAltCombos(dropped, [w3, w1], id, vid);
    assert.deepEqual(back[sig], { members: [S('飞鸟'), S('卧推')], at: ms('2026-11-04T10:00:00Z'), name: '推胸' }, '起着名字又练了一次：回来，先后按这一次');
  });

  // 防 K-10：撤销「保存并结束训练」后拿撤销前的训练列表重收，刚起名的组合又被写回
  t('动作组合清单 · 撤销结束训练：按写回后的训练重收，刚起名的组合不回来；再结束一次照收', () => {
    const N = { altName: '推拉' };
    const cards = [card('卧推', 'g', N), card('划船', 'g', N)];
    const finished = done('w', '2026-11-01T10:00:00Z', cards);
    const open = { id: 'w', date: '2026-11-01T10:00:00Z', exercises: cards };
    const before = L.AC.collectAltCombos({}, [finished], id, vid);
    const next = L.AC.recollectAfterUndo(before, {}, [open], id, vid, ms('2026-11-01T10:01:00Z'));
    assert.deepEqual(L.AC.liveAltCombos(next, id, vid), []);
    const again = L.AC.collectAltCombos(next, [done('w', '2026-11-01T10:05:00Z', cards)], id, vid);
    assert.equal(L.AC.liveAltCombos(again, id, vid).length, 1);
  });

  t('动作组合清单 · 成员带做法：换了做法是另一种搭配；同名的（左右分记）铺给选动作的样子接得上点行连带搭档', () => {
    // 防的错：「宽握卧推 ⇄ 飞鸟」和「卧推 ⇄ 飞鸟」并成一条（2026-12-08 用户定：同一练法才算同一个组合）；
    // 「左 ⇄ 右」存下来塌成一个成员、连带进来变成「左 ⇄ 左」
    const lr = done('lr', '2026-11-01T10:00:00Z', [
      card('哑铃弯举', 'g', { id: 'L', variantId: 'vl', variantName: '左', altName: '弯举' }),
      card('哑铃弯举', 'g', { id: 'R', variantId: 'vr', variantName: '右', altName: '弯举' }),
    ]);
    const bf = done('bf', '2026-11-02T10:00:00Z', [card('卧推', 'g', { variantId: 'wide', variantName: '宽握', altName: '宽推' }), card('飞鸟', 'g', { altName: '宽推' })]);
    const std = done('std', '2026-11-03T10:00:00Z', [card('卧推', 'g', { altName: '推胸' }), card('飞鸟', 'g', { altName: '推胸' })]);
    const list = L.AC.collectAltCombos({}, [std, bf, lr], id, vid);
    assert.deepEqual(
      Object.values(list).sort((a, b) => b.at - a.at).map(e => e.members),
      [
        [S('卧推'), S('飞鸟')],
        [{ name: '卧推', variantId: 'wide', variantName: '宽握' }, S('飞鸟')],
        [{ name: '哑铃弯举', variantId: 'vl', variantName: '左' }, { name: '哑铃弯举', variantId: 'vr', variantName: '右' }],
      ],
    );
    const by = L.AC.namedCombos(L.AC.comboItems([], list, id, vid), () => false);
    assert.deepEqual(namesOf(by.filter(c => c.members[0].name === '卧推')), ['卧推+飞鸟', '卧推/wide+飞鸟'], '最近的在前');
    assert.deepEqual(namesOf(by.filter(c => c.members[0].name === '哑铃弯举')), ['哑铃弯举/vl+哑铃弯举/vr'], '同名组只列一次');
  });

  t('动作组合 · 连带只认起过名的；已删除的成员不当搭档，剩不到两个就不连带；开练跳过已删除的行', () => {
    // 防的错：没名字的整场组合点一个动作带出一串；点组合里的另一个动作把删掉的带回来；从组合 / 计划开练又建出删掉的动作
    const gone = n => n === '臂屈伸';
    const list = {
      ...combo([{ name: '卧推' }, { name: '飞鸟' }], 100),
      ...combo([{ name: '卧推' }, { name: '下压' }, { name: '臂屈伸' }], 200, '推'),
      ...combo([{ name: '弯举' }, { name: '臂屈伸' }], 300, '手臂'),
    };
    const untitled = { id: 't1', status: 'template', updatedAt: '2026-11-01T00:00:00Z', exercises: [{ id: 'r0', name: '深蹲' }, { id: 'r1', name: '腿举' }] };
    const by = L.AC.namedCombos(L.AC.comboItems([untitled], list, id, vid), gone);
    assert.deepEqual(namesOf(by), ['卧推+下压'], '删掉的成员不带；剩不到两个的、没名字的不列');
    const rows = [{ id: 'a', name: '卧推' }, { id: 'b', name: '臂屈伸', warm: true }, { id: 'c', name: '臂屈伸' }];
    assert.deepEqual(L.PB.startableRows(rows, gone), { rows: [rows[0]], skipped: ['臂屈伸'] });
  });

  t('动作组合 · 结束训练时要问的：没名字、对不上任何一个存过的组合；成员一样就算存过，不看先后、组数；换做法、多一个、少一个都算新的', () => {
    // 防的错：照存过的组合练也被问一遍；临时换了做法 / 多带一个动作的被当成存过的不问；热身组、只做了一个成员的也来问
    const row = (name, extra = {}) => ({ id: name, name, category: 'STRENGTH', variantId: '', ...extra });
    const tpl = { id: 't1', title: '练腿日', status: 'template', date: '', exercises: [row('慢跑', { warm: true }), row('深蹲'), row('腿举')], updatedAt: '2026-11-01T00:00:00Z' };
    const list = {
      ...combo([{ name: '卧推' }, { name: '飞鸟' }], 100),
      ...combo([{ name: '弯举', variantId: 'v1' }, S('下压')], 200, '手臂'),
    };
    const items = L.AC.comboItems([tpl], list, id, vid);
    const ask = cards => L.AC.unsavedCombos(cards, items, id, vid).map(c => [c.gid, c.members.map(m => m.name + (m.variantId ? `/${m.variantId}` : '')).join('+')]);
    assert.deepEqual(ask([card('腿举', 'a', { sets: [set, set, set] }), card('深蹲', 'a')]), [], '存着的一份：先后、组数不同也算它');
    assert.deepEqual(ask([card('飞鸟', 'a', { variantId: 'x' }), card('卧推', 'a')]), [], '清单里不带做法的旧条目：不分做法');
    assert.deepEqual(ask([card('弯举', 'a', { variantId: 'v1' }), card('下压', 'a')]), []);
    assert.deepEqual(ask([card('弯举', 'a'), card('下压', 'a')]), [['a', '弯举+下压']], '换了做法');
    assert.deepEqual(ask([card('深蹲', 'a'), card('腿举', 'a'), card('腿弯举', 'a')]), [['a', '深蹲+腿举+腿弯举']], '多一个');
    assert.deepEqual(ask([card('深蹲', 'a'), card('硬拉', 'b'), card('划船', 'b'), card('腿举', 'a', { sets: [{ id: 'x', reps: 5, ghost: true }] })]), [['b', '硬拉+划船']], '只做了一个成员的不问');
    assert.deepEqual(ask([card('硬拉', 'b', { altName: '拉' }), card('划船', 'b', { altName: '拉' })]), [], '起了名的不问（收录会带走）');
    assert.deepEqual(ask([card('硬拉', 'b', { warm: true }), card('划船', 'b', { warm: true })]), [], '热身区的不问');
  });

  t('动作组合清单 · 名字跟着收录、旧条目让位；撤销写回旧样子后变了的条目时刻改成现在、被写没的补一条删除', () => {
    // 防的错：撤销之后服务器上较新的条目在下次拉取把撤销盖回去
    const A = { name: '卧推' }, B = { name: '飞鸟' }, C = { name: '划船' };
    const l0 = combo([A, B], 100);
    const [sig] = Object.keys(l0);
    // 组名：训练里起的名字跟着收进来，铺回选动作那边的卡上带着
    // 防的错：起了名的组结束后清单里没名字，下次整组带进来又是没名字的十几个动作
    const named = L.AC.collectAltCombos({}, [done('wn', '2026-11-02T10:00:00Z', [card('卧推', 'g', { altName: '推胸组' }), card('飞鸟', 'g', { altName: '推胸组' })])], id, vid);
    assert.equal(Object.values(named)[0].name, '推胸组');
    assert.deepEqual(L.AC.namedCombos(L.AC.comboItems([], named, id, vid), () => false)[0].name, '推胸组');
    // 防的错：之后照旧模板 / 复制旧训练练了一场（组上没名字），清单里起的名字被抹掉
    const plain = L.AC.collectAltCombos(named, [done('wp', '2026-11-05T10:00:00Z', [card('飞鸟', 'g'), card('卧推', 'g')])], id, vid);
    assert.deepEqual(Object.values(plain)[0], { members: [S('飞鸟'), S('卧推')], at: ms('2026-11-05T10:00:00Z'), name: '推胸组' }, '没带名字的训练：先后跟这一场，名字留着');
    // 清单里不带做法的条目（手建的、旧版本收的）照它练了一场没起名：只记一次「最近」，成员原样
    assert.deepEqual(L.AC.collectAltCombos(l0, [done('wl', '2026-11-05T10:00:00Z', [card('飞鸟', 'g'), card('卧推', 'g')])], id, vid), { [sig]: { members: [A, B], at: ms('2026-11-05T10:00:00Z') } });
    // 起了名再练：收成带做法的一条，不带做法又没名字的那条让位
    const up = L.AC.collectAltCombos(l0, [done('wu', '2026-11-05T10:00:00Z', [card('飞鸟', 'g', { altName: '推' }), card('卧推', 'g', { altName: '推' })])], id, vid);
    assert.deepEqual(L.AC.liveAltCombos(up, id, vid).map(x => [x.entry.name, x.entry.members]), [['推', [S('飞鸟'), S('卧推')]]]);
    // 防的错：旧版本从同一场收过的不带做法的那条（时刻和这一场一样）不让位，列表里同一个组合出现两条，
    // 删其中一条时 hideAltCombosOf 按成员把另一条一起删掉（2026-12-08「腹肌撕裂者」两条、删一条全没了）
    const wSame = done('ws', '2026-11-05T10:00:00Z', [card('飞鸟', 'g', { altName: '推' }), card('卧推', 'g', { altName: '推' })]);
    const oldSame = { [sig]: { members: [A, B], at: ms('2026-11-05T10:00:00Z'), name: '推' } };
    assert.deepEqual(L.AC.liveAltCombos(L.AC.collectAltCombos(oldSame, [wSame], id, vid), id, vid).map(x => x.entry.members), [[S('飞鸟'), S('卧推')]], '同一场收过的旧条目让位，只剩一条');
    const changed = { ...L.AC.dropAltCombo(l0, sig, 300), ...combo([A, C], 300) };
    assert.deepEqual(changed[sig], { members: [A, B], at: 300, gone: true });
    assert.deepEqual(L.AC.liveAltCombos(changed, id, vid).map(x => x.entry.members), [[A, C]]);
    const [sigAC] = Object.keys(changed).filter(k => k !== sig);
    // 旧签名留成删除、新签名写进去的清单，撤销后存储写回 l0 的样子
    const undone = L.AC.restampAltCombos(changed, l0, 999);
    assert.deepEqual(undone, { [sig]: { members: [A, B], at: 999 }, [sigAC]: { members: [A, C], at: 999, gone: true } });
    assert.equal(L.AC.restampAltCombos(l0, l0, 999), null, '没动到清单的撤销不写');
    // 撤销别的首选项时顺带被写没的自动收录条目：按历史重收出来的和撤销前一模一样（时刻取自训练，不取现在），不会被重打成删除
    const w = done('w', '2026-11-01T10:00:00Z', [card('卧推', 'g', { altName: '推' }), card('飞鸟', 'g', { altName: '推' })]);
    const had = L.AC.collectAltCombos({}, [w], id, vid);
    assert.equal(L.AC.restampAltCombos(had, L.AC.collectAltCombos({}, [w], id, vid), 999), null);
  });

  t('动作组合清单 · 动作改了名：旧条目和新收录的落到同一个搭配上，只列较新的那条；较新的是删除就不列', () => {
    // 防的错：改名后同一个搭配在管理页和选动作弹层里各出现两次
    const renamed = n => (n === '平板卧推' ? '卧推' : n);
    const oldE = combo([{ name: '平板卧推' }, { name: '飞鸟' }], 100);
    const both = { ...oldE, ...combo([{ name: '飞鸟' }, { name: '卧推' }], 200) };
    assert.deepEqual(L.AC.liveAltCombos(both, renamed, vid).map(x => x.entry.members), [[{ name: '飞鸟' }, { name: '卧推' }]]);
    const [newSig] = Object.keys(both).filter(k => !(k in oldE));
    assert.deepEqual(L.AC.liveAltCombos(L.AC.dropAltCombo(both, newSig, 300), renamed, vid), []);
  });

  t('动作组合清单 · 改名后同一个搭配有两条、时刻一样：留着的赢过删除；撤销再重做也还在', () => {
    // 防的错：清单的键是存下时的名字，旧版本改名后调先后会留下「旧键删除、新键留着」两条同一个时刻，按现名重认时删除那条赢，整组消失
    //（没练过的手建组从历史里收不回来）。撤销 / 重做重打时刻也是两条同一刻
    const renamed = n => (n === '卧推' ? '平板卧推' : n);
    const live = l => L.AC.liveAltCombos(l, renamed, vid).map(x => x.entry.members.map(m => m.name));
    const l0 = combo([{ name: '卧推' }, { name: '飞鸟' }], 100);
    const [{ sig, entry }] = L.AC.liveAltCombos(l0, renamed, vid);
    const moved = { ...L.AC.dropAltCombo(l0, sig, 200), ...combo([entry.members[1], entry.members[0]], 200) };
    assert.deepEqual(live(moved), [['飞鸟', '平板卧推']]);
    const undone = L.AC.restampAltCombos(moved, l0, 300);
    assert.deepEqual(live(undone), [['平板卧推', '飞鸟']], '撤销');
    assert.deepEqual(live(L.AC.restampAltCombos(undone, moved, 400)), [['飞鸟', '平板卧推']], '重做');
  });

  t('动作组合清单 · 成员并进了另一个成员当做法：旧条目按「同名带做法」重认，和重新收录的是同一条；并入前删掉的不复活', () => {
    // 防的错：旧条目只换名字，变成「A ⇄ A」的幽灵条（点它连带出两张标准做法的 A），和重新收录的「A ⇄ A（B）」并排；
    // 删除留在旧签名上，压不住重新收录的那条
    const merged = n => (n === '窄握卧推' ? '卧推' : n);
    const mvid = e => (e.name === '窄握卧推' ? 'vNarrow' : e.variantId);
    const live = l => L.AC.liveAltCombos(l, merged, mvid).map(x => x.entry.members.map(m => [m.name, m.variantId]));
    const hand = combo([{ name: '卧推' }, { name: '窄握卧推' }], ms('2026-11-02T00:00:00Z'));
    const w = done('w', '2026-11-01T10:00:00Z', [card('卧推', 'g'), card('窄握卧推', 'g')]);
    const kept = L.AC.collectAltCombos(hand, [w], merged, mvid) ?? hand;
    assert.deepEqual(live(kept), [[['卧推', ''], ['卧推', 'vNarrow']]], '只列一条，没有「卧推 ⇄ 卧推」');
    const dropped = L.AC.dropAltCombo(hand, Object.keys(hand)[0], ms('2026-11-03T00:00:00Z'));
    assert.deepEqual(live(L.AC.collectAltCombos(dropped, [w], merged, mvid) ?? dropped), [], '并入前删掉的，更早的训练带不回来');
    // 重认之后不够两个不同成员的条目不列
    assert.deepEqual(L.AC.liveAltCombos({ x: { members: [{ name: '窄握卧推' }, { name: '窄握卧推' }], at: 1 } }, merged, mvid), []);
  });

  t('动作组合 · 存着的一份和清单合成一个列表：照它练出来的不另列，时刻算它的最近；删掉它，照它练过的不再冒出来', () => {
    // 防的错：从一个组合开练、少做了一个动作，列表里多出一条同名的；删掉组合后历史里那几场马上又被收录回来
    const row = (name, extra = {}) => ({ id: name, name, category: 'STRENGTH', variantId: '', ...extra });
    const tpl = { id: 't1', title: '练腿日', status: 'template', date: '', exercises: [row('慢跑', { warm: true }), row('深蹲'), row('腿举'), row('腿弯举')], updatedAt: '2026-11-01T00:00:00Z' };
    const A = { name: '深蹲' }, B = { name: '腿举' }, C = { name: '腿弯举' }, D = { name: '卧推' }, E = { name: '飞鸟' };
    const list = {
      ...combo([A, B, C], ms('2026-11-05T00:00:00Z'), '练腿日'),
      ...combo([A, B], ms('2026-11-08T00:00:00Z'), '练腿日'),
      ...combo([D, E], ms('2026-11-03T00:00:00Z'), '推胸'),
    };
    const items = L.AC.comboItems([tpl], list, id, vid);
    assert.deepEqual(items.map(x => [x.tpl?.id ?? 'loose', x.entry.members.map(m => m.name).join('+')]), [['t1', '深蹲+腿举+腿弯举'], ['loose', '卧推+飞鸟']], '热身不算成员；同签名、同名的清单条目不另列');
    assert.equal(items[0].entry.at, ms('2026-11-08T00:00:00Z'), '最近＝照它练的最后一次');
    assert.deepEqual(L.AC.namedCombos(items, () => false).map(c => c.members.map(m => m.name).join('+')), ['深蹲+腿举+腿弯举', '卧推+飞鸟'], '选动作时两种来源都能连带');
    const hidden = L.AC.hideAltCombosOf(list, items[0].entry.members, '练腿日', ms('2026-11-09T00:00:00Z'));
    assert.deepEqual(L.AC.comboItems([], hidden, id, vid).map(x => x.entry.members.map(m => m.name).join('+')), ['卧推+飞鸟'], '删掉之后同签名、同名的都不列');
    const old = done('w', '2026-11-06T10:00:00Z', ['深蹲', '腿举', '腿弯举'].map(n => card(n, 'g', { altName: '练腿日' })));
    // 不带做法、没名字的旧条目和它成员一样：也算照它练出来的，删它时一起走
    const legacy = combo([A, B, C], 5);
    assert.equal(L.AC.comboItems([tpl], legacy, id, vid).length, 1);
    assert.equal(L.AC.comboItems([], L.AC.hideAltCombosOf(legacy, items[0].entry.members, '练腿日', 9), id, vid).length, 0);
    assert.equal(L.AC.collectAltCombos(hidden, [old], id, vid), null, '更早照它练的那场带不回来');
    assert.equal(L.AC.comboItems([], L.AC.hideAltCombosOf({}, [A, B, C], undefined, 5), id, vid).length, 0, '清单里本来没有这条也压得住');
    assert.equal(L.AC.namedCombos(L.AC.comboItems([{ ...tpl, exercises: [row('深蹲')] }], {}, id, vid), () => false).length, 0, '只有一个动作的没有可连带的');
  });

  t('动作组合 · 照它练的不另收：名字被另一份占着、成员又有重合的（少做一个、换一个）只记它的最近；删掉它之后不借这几场回来', () => {
    // 防的错：组合名字不能重复（规则 18），可从收录的那一条开练、少做一个，结束后清单里就多出一条同名的
    const N = { altName: '推胸' };
    const w1 = done('w1', '2026-11-01T10:00:00Z', ['卧推', '飞鸟', '臂屈伸'].map(n => card(n, 'g', N)));
    const w2 = done('w2', '2026-11-03T10:00:00Z', ['卧推', '飞鸟'].map(n => card(n, 'g', N)));
    const l = L.AC.collectAltCombos({}, [w2, w1], id, vid);
    assert.deepEqual(Object.values(l).map(e => [e.members.length, e.name, e.at]), [[3, '推胸', ms('2026-11-03T10:00:00Z')]]);
    assert.equal(L.AC.collectAltCombos(l, [w2, w1], id, vid), null, '第二遍没有变化');
    const hidden = L.AC.hideAltCombosOf(l, Object.values(l)[0].members, '推胸', ms('2026-11-05T00:00:00Z'));
    assert.equal(L.AC.collectAltCombos(hidden, [w2, w1], id, vid), null, '删掉之后不冒出来');
    // 一个成员都不重合的同名组是另一套，照收（起名处现在拦着，只剩旧数据 / 别的设备来的；启动时加后缀）
    const other = done('w3', '2026-11-06T10:00:00Z', ['弯举', '下压'].map(n => card(n, 'h', N)));
    assert.equal(L.AC.liveAltCombos(L.AC.collectAltCombos(l, [other, w2, w1], id, vid), id, vid).length, 2);
  });

  t('动作组合 · 重名：起名 / 改名撞上列表里另一份算撞（前后空格不算区别）；和自己、没改名的框、成员一样的那一份不算', () => {
    // 防的错：两个组合同名，认领和删除按名字走，编辑一个另一个消失、删一个连带删光（C-10）
    const row = name => ({ id: name, name, category: 'STRENGTH', variantId: '' });
    const tpl = { id: 't1', title: '超级组', status: 'template', date: '', exercises: [row('卧推'), row('飞鸟')], updatedAt: '2026-11-01T00:00:00Z' };
    const list = combo([S('弯举'), S('下压')], 200, '手臂');
    const items = L.AC.comboItems([tpl], list, id, vid);
    const clash = (name, self) => L.AC.comboNameClash(items, name, self);
    assert.equal(clash('超级组'), true);
    assert.equal(clash(' 超级组 '), true);
    assert.equal(clash('手臂'), true, '清单里单列的也算');
    assert.equal(clash('超级组2'), false);
    assert.equal(clash(''), false);
    assert.equal(clash('超级组', { key: 't1' }), false, '改名时和自己同名');
    assert.equal(clash('超级组', { key: 'gX', was: '超级组' }), false, '从组合开练、名字没改的框');
    assert.equal(clash('手臂', { key: 't1' }), true, '改成另一份的名字');
    assert.equal(clash('超级组', { members: [S('飞鸟'), S('卧推')] }), false, '训练里同一套动作起它的名字＝就是它');
    assert.equal(clash('超级组', { members: [S('飞鸟'), S('卧推')], saving: true }), true, '另存一份会多出一个同名的');
    assert.equal(clash('手臂', { members: [S('下压'), S('弯举')], saving: true }), false, '清单里成员一样的那条会被新存的一份认走');
    // 本场里别的框也占名字
    const frames = L.AC.frameItems([card('硬拉', 'f1', { altName: '拉' }), card('划船', 'f1', { altName: '拉' }), card('深蹲', 'f2')], id, vid);
    assert.deepEqual(frames.map(x => [x.key, x.entry.name]), [['f1', '拉']]);
    assert.equal(L.AC.comboNameClash(frames, '拉', { key: 'f2' }), true);
  });

  t('动作组合 · 存量同名加后缀：最早的一份不动，其余按时刻改「X 2」「X 3」；照它记的清单条目跟着改；跑两遍不变、旧训练盖不回旧名', () => {
    // 防的错：存量同名的照样互相吞并；两台设备加出两套后缀；收录器拿旧训练里的名字把后缀盖回去
    const row = name => ({ id: name, name, category: 'STRENGTH', variantId: '' });
    const tpl = (tid, names, at, title = '超级组') => ({ id: tid, title, status: 'template', date: '', exercises: names.map(row), createdAt: at, updatedAt: at });
    const apply = (tpls, r) => tpls.map(x => r.templates.find(n => n.id === x.id) ?? x);
    const a = tpl('ta', ['卧推', '飞鸟'], '2026-11-01T00:00:00Z');
    const b = tpl('tb', ['弯举', '下压'], '2026-11-02T00:00:00Z');
    const w = done('w', '2026-11-03T10:00:00Z', ['硬拉', '划船'].map(n => card(n, 'g', { altName: '超级组' })));
    const list = L.AC.collectAltCombos({}, [w], id, vid);
    // 两份存着的 + 一条清单里的：清单那条名字被存着的认着（不另列），不改
    const r = L.AC.dedupeComboNames([b, a], list, id, vid);
    assert.deepEqual(apply([a, b], r).map(x => [x.id, x.title, x.updatedAt]), [['ta', '超级组', a.updatedAt], ['tb', '超级组 2', b.updatedAt]]);
    assert.equal(r.list, list);
    assert.equal(L.AC.dedupeComboNames(apply([a, b], r), r.list, id, vid), null, '跑两遍不变');
    // 清单里三条同名（结束面板起出来的）
    const named = (wid, at, names) => done(wid, at, names.map(n => card(n, wid, { altName: '超级组' })));
    const ws = [named('w1', '2026-11-01T10:00:00Z', ['卧推', '飞鸟']), named('w2', '2026-11-02T10:00:00Z', ['弯举', '下压']), named('w3', '2026-11-03T10:00:00Z', ['硬拉', '划船'])];
    const three = Object.assign({}, ...ws.map(x => combo(x.exercises.map(e => S(e.name)), Date.parse(x.finishedAt), '超级组')));
    const taken = { ...three, ...combo([S('深蹲'), S('腿举')], 5, '超级组 2') };
    const r2 = L.AC.dedupeComboNames([], taken, id, vid);
    const names = l => L.AC.comboItems([], l, id, vid).sort((x, y) => x.entry.at - y.entry.at).map(x => x.entry.name);
    assert.deepEqual(names(r2.list), ['超级组 2', '超级组', '超级组 3', '超级组 4'], '已经占着的号跳过');
    assert.equal(L.AC.collectAltCombos(r2.list, ws, id, vid), null, '旧训练里的名字盖不回去');
    assert.equal(L.AC.dedupeComboNames([], r2.list, id, vid), null);
    // 删掉其中一份，另外两份还在（加后缀之前同样一步会连带删光）
    const clean = L.AC.dedupeComboNames([], three, id, vid).list;
    const first = L.AC.comboItems([], clean, id, vid).find(x => x.entry.name === '超级组');
    assert.equal(L.AC.comboItems([], L.AC.hideAltCombosOf(clean, first.entry.members, first.entry.name, 9e12), id, vid).length, 2);
    // 存着的一份改了名，清单里照它记的那条（成员一样）跟着改
    const aList = combo([S('弯举'), S('下压')], 100, '超级组');
    const r3 = L.AC.dedupeComboNames([a, b], aList, id, vid);
    assert.deepEqual(Object.values(r3.list).map(e => [e.name, e.at]), [['超级组 2', 100]]);
  });

  t('动作组合 · 带进训练时不算热身的成员框成一个组、组名是它的名字；存的那一份里不分组', () => {
    // 防的错：从组合开练出来是一张张散卡（或者把热身也框进去）；旧模板里嵌着的小组各自成框
    const rows = [{ id: 'a', name: '慢跑', warm: true }, { id: 'b', name: '深蹲', altGroup: 'old', altName: '旧' }, { id: 'c', name: '腿举', altGroup: 'old', altName: '旧' }, { id: 'd', name: '腿弯举' }];
    const framed = L.PB.comboRows({ id: 't1', title: ' 练腿日 ', exercises: rows });
    assert.deepEqual(framed.map(r => [r.name, r.altGroup ?? '', r.altName ?? '']), [['慢跑', '', ''], ['深蹲', 't1', '练腿日'], ['腿举', 't1', '练腿日'], ['腿弯举', 't1', '练腿日']]);
    assert.deepEqual(L.PB.comboRows({ id: 't2', exercises: rows.slice(0, 2) }).map(r => r.altGroup ?? ''), ['', ''], '只有一个成员不成框');
    assert.deepEqual(L.PB.looseRows(rows).map(r => 'altGroup' in r || 'altName' in r), [false, false, false, false]);
  });

  t('兜底标题不当组合名（B42 C-03）：「训练 日期」的标题不预填成名字、从组合开练也当没写；自己起的名字原样', () => {
    // 防的错：结束面板 / 存为组合把兜底标题当名字，从组合开练出来的新训练标题带着旧日期、框名是「训练 2026/12/8」
    for (const t0 of ['训练 2026/12/8', 'Workout Dec 8, 2026']) assert.equal(L.userTitle(t0), '', t0);
    assert.equal(L.userTitle(' 练腿日 '), '练腿日');
    assert.equal(L.userTitle(undefined), '');
    const rows = [{ id: 'b', name: '深蹲' }, { id: 'c', name: '腿举' }];
    const framed = L.PB.comboRows({ id: 't1', title: '训练 2026/12/8', exercises: rows });
    assert.deepEqual(framed.map(r => [r.altGroup ?? '', r.altName ?? '']), [['t1', ''], ['t1', '']], '照样成框，只是没有名字');
  });

  t('动作组合清单 · 收录出来的条目读首选项那一层都认：脏的训练行（名字是空白、做法 id 不是字符串）不收', () => {
    // 防的错：写进去的条目读的时候被丢掉，收录每次都当它是新的 —— 写、重读、再写，一直转，推送也一直被往后推
    const dirty = done('d', '2026-11-01T10:00:00Z', [
      card('  ', 'g'), card('飞鸟', 'g'),
      card('弯举', 'h', { id: 'a', variantId: 5 }), card('弯举', 'h', { id: 'b', variantId: 'vr' }),
      card('卧推', 'k', { altName: '推拉' }), card('划船', 'k', { altName: '推拉' }),
    ]);
    const out = L.AC.collectAltCombos({}, [dirty], id, vid);
    assert.deepEqual(Object.values(out).map(e => e.members), [[S('卧推'), S('划船')]]);
    assert.deepEqual(L.AP.resolveAppPrefs({ altCombos: out }).altCombos, out, '读回来一条不少');
    assert.equal(L.AC.collectAltCombos(L.AP.resolveAppPrefs({ altCombos: out }).altCombos, [dirty], id, vid), null, '第二遍没有变化');
  });

  t('计划行读进来：远端来的行缺身体部位 / 动作表时补成空数组', () => {
    // 防的错：模板页、日程卡直接读 bodyParts.length，缺字段的一行让整页崩（备份那条路有规整，拉取没有）
    const r = L.LD.cleanPlanRow({ id: 't', date: '', status: 'template', createdAt: 'x', updatedAt: 'x' });
    assert.deepEqual([r.bodyParts, r.exercises], [[], []]);
    assert.deepEqual(L.LD.cleanPlanRow({ id: 't', bodyParts: ['chest'], exercises: [{ id: 'e', name: '卧推', targetSets: 0 }] }).bodyParts, ['chest']);
  });
}

// ── 新建 / 改名动作查重（utils/nameIndex.findNameClash，上架审查 E-01 ~ E-04）──────────
{
  const clashIn = (o = {}) => {
    const customs = o.customs ?? [];
    const overrides = o.overrides ?? {};
    const tags = { tagMachine: ['固定器械', 'Machine'], tagDumbbell: ['哑铃', 'Dumbbell'] };
    const input = {
      index: L.buildNameIndex(L.DEFAULT_EXERCISES, customs, overrides),
      builtins: L.DEFAULT_EXERCISES,
      customs,
      overrides,
      tagNames: id => tags[id] ?? [],
      lang: o.lang ?? 'cn',
    };
    return (name, exceptId) => L.findNameClash(input, name, exceptId);
  };
  const custom = (id, name, extra) => ({ id, name: { cn: name, en: name }, bodyPart: 'subBack', category: 'STRENGTH', ...extra });

  // 防：删掉的 Deadlift 用小写重建成第二个动作；中文界面搜 deadlift 建出和硬拉重复的
  t('查重：大小写、全角、多余空格都认得出同一个动作（删掉的也认）', () => {
    for (const overrides of [{}, { dl_barbell: { hidden: true } }]) {
      const c = clashIn({ overrides });
      for (const typed of ['Deadlift', 'deadlift', '  DEADLIFT ', 'Ｄｅａｄｌｉｆｔ', 'romanian   deadlift']) {
        assert.equal(c(typed)?.def.id, typed.includes('romanian') ? 'romanian_deadlift' : 'dl_barbell', typed);
      }
      assert.equal(c('Deadliftt'), null);
    }
    // 只差大小写的两个都在（旧版留下的）：认还在库里的那个，不去恢复删掉的
    assert.equal(clashIn({ customs: [custom('1', 'deadlift')], overrides: { dl_barbell: { hidden: true } } })('DEADLIFT')?.def.id, '1');
  });

  // 防：自建「提踵（固定器械）」和提踵的这个做法算成同一个项目（纪录、PB 按显示名分组）
  t('查重：别的动作的「名字（做法）」标签算占用，两种语言、全半角括号、删掉的做法都算', () => {
    const c = clashIn({
      customs: [custom('1', '高位下拉甲', { variants: [{ id: 'v1', name: '宽握' }], deletedVariants: [{ id: 'v2', name: '窄握' }] })],
    });
    for (const typed of ['Calf Raise (Machine)', 'calf raise(machine)', '提踵（固定器械）', '提踵 (固定器械)', '高位下拉甲（宽握）', '高位下拉甲(窄握)']) {
      assert.equal(c(typed)?.kind, 'label', typed);
    }
    assert.deepEqual([c('Calf Raise (Machine)').def.id, c('高位下拉甲（宽握）').variant], ['calf_raise', '宽握']);
    assert.equal(c('提踵（宽握）'), null, '没有这个做法就不占');
  });

  // 防：中文界面把英文名说成「以前的名字」；并进来的名字也说成曾用名
  t('查重：撞的是现名 / 另一语言名 / 曾用名 / 并入名，分得开', () => {
    const overrides = {
      dl_barbell: { aliases: ['老硬拉'] },
      2: { mergedInto: '1', hidden: true },
      1: { variants: [{ id: 'vm', name: '窄距' }], variantAliases: { 窄距高位下拉甲: 'vm' } },
    };
    const c = clashIn({ customs: [custom('1', '高位下拉甲'), custom('2', '窄距高位下拉甲')], overrides });
    assert.deepEqual([c('硬拉').kind, c('Deadlift').kind, c('老硬拉').kind, c('窄距高位下拉甲').kind], ['current', 'otherLang', 'former', 'merged']);
    assert.deepEqual([c('Deadlift').name, c('Deadlift').otherName], ['硬拉', 'Deadlift']);
    assert.equal(c('窄距高位下拉甲').name, '高位下拉甲');
    assert.equal(clashIn({ lang: 'en' })('硬拉').kind, 'otherLang');
  });

  // 防：改名查重连自己的另一种写法也拦（Squat → squat 改不了）；改成并进自己的旧名放行
  t('改名查重（exceptId）：改成自己的另一种写法放行，别人的名字和标签、并进自己的名字照拦', () => {
    const overrides = { 2: { mergedInto: '1', hidden: true }, 1: { variantAliases: { 'Narrow Pull': 'vm' } } };
    const c = clashIn({ customs: [custom('1', '高位下拉甲'), custom('2', 'Narrow Pull'), custom('3', 'Zed Row', { variants: [{ id: 'z', name: 'Wide' }] })], overrides });
    assert.equal(c('deadlift', 'dl_barbell'), null);
    assert.equal(c('narrow pull', '1')?.kind, 'merged');
    assert.equal(c('DEADLIFT', '1')?.def.id, 'dl_barbell');
    assert.equal(c('zed row (wide)', '1')?.kind, 'label');
    // 改过去以后，自己的做法拼出来的标签撞上别人的动作名，也拦
    assert.equal(clashIn({ customs: [custom('1', '甲', { variants: [{ id: 'v', name: '宽握' }] }), custom('2', '乙（宽握）')] })('乙', '1')?.def.id, '2');
  });

  // 防：热身栏里没选部位新建的动作只挂在胸，练腿那天找不到
  t('热身栏新建：没选部位挂到全部部位，选了就只挂那一个', () => {
    assert.deepEqual(L.warmPartsFor('', ['subChest', 'subLegs']), ['subChest', 'subLegs']);
    assert.deepEqual(L.warmPartsFor('subLegs', ['subChest', 'subLegs']), ['subLegs']);
  });
}

// ── 做法名唯一（utils/exerciseMerge，上架审查 F-03 / F-06）────────────────────────
{
  const status = o => L.EM.variantNameStatus({ variants: [], deleted: [], ...o });
  const gearNames = { dbell: '哑铃', smith: '史密斯', rope: '绳索' };
  const named = l => (l ?? []).map(v => (v.name ? v : { ...v, name: gearNames[v.attachment || v.equipment] ?? v.id }));
  const defOf = (st, id) => st.customs.find(d => d.id === id);

  // 防：两个做法都叫「默认」；活的做法和删掉的做法同名；按器材建的做法原样保存后名字被写死
  t('做法名：「默认 / Default」两种语言都占着，删掉的同名要接回，和现在的名字一样什么都不写', () => {
    for (const name of ['默认', 'Default', 'default']) assert.equal(status({ name }).kind, 'taken', name);
    const variants = [{ id: 'a', name: 'Wide' }, { id: 'g', name: '哑铃' }];
    assert.equal(status({ name: 'wide ', variants }).kind, 'taken');
    assert.deepEqual(status({ name: '窄握', deleted: [{ id: 'x', name: '窄握' }] }), { kind: 'deleted', id: 'x' });
    assert.equal(status({ name: '哑铃', variants, exceptId: 'g' }).kind, 'same');
    assert.equal(status({ name: '直杆', variants, standardName: '直杆' }).kind, 'taken');
    assert.deepEqual(status({ name: '宽握', labelTaken: n => (n === '宽握' ? '下拉（宽握）' : undefined) }), { kind: 'label', label: '下拉（宽握）' });
    assert.equal(status({ name: '宽握', variants }).kind, 'ok');
  });

  // 防：删掉手打的「哑铃」再打「哑铃」走器材路径生成新 id，旧记录接不回
  t('按器材建做法：删过手打的同名做法就接回它的 id；删过按同一件器材建的优先', () => {
    const plan = tombstones => L.EM.planGearVariant({ list: [], tombstones, gear: { equipment: 'dbell' }, name: '哑铃', newId: 'v_new' });
    const back = plan([{ id: 'old', name: '哑铃', region: 'r1' }]);
    assert.deepEqual([back.id, back.list[0].equipment, back.list[0].region], ['old', 'dbell', 'r1']);
    assert.equal(plan([{ id: 'old', name: '哑铃' }, { id: 'gear', name: '', equipment: 'dbell' }]).id, 'gear');
    assert.equal(plan([{ id: 'other', name: '杠铃' }]).id, 'v_new');
  });

  // 防：跨动作改做法名改成「默认」出两个「默认」；改成删过的名字，记录分成两条同名的线
  t('跨动作改做法名：改成「默认」并回默认做法；撞删掉的做法的动作不动并计数', () => {
    const st = {
      customs: [idDef('D', '下压', [{ id: 'd1', name: '直杆' }]), { ...idDef('E', '划船', [{ id: 'e1', name: '直杆' }]), deletedVariants: [{ id: 'eX', name: '宽握' }] }],
      overrides: {},
    };
    const toStd = L.EM.planRenameVariantsNamed([], st, [{ defId: 'D', variantId: 'd1' }], '默认', named);
    assert.deepEqual(defOf(toStd.state, 'D').variants, []);
    assert.deepEqual(defOf(toStd.state, 'D').foldedVariants, ['d1']);
    assert.equal(defOf(toStd.state, 'D').standardName, undefined);
    const dead = L.EM.planRenameVariantsNamed([], st, [{ defId: 'D', variantId: 'd1' }, { defId: 'E', variantId: 'e1' }], '宽握', named);
    assert.deepEqual([dead.blocked, defOf(dead.state, 'E').variants[0].name, defOf(dead.state, 'D').variants[0].name], [['E'], '直杆', '宽握']);
  });

  // 防：器材改名后同一个动作里出现两个「史密斯」，纪录按名字混算、底稿按 id 分开
  t('器材 / 配件改名撞上同名做法：合成一个（跟器材走的那条留下），删掉的同名记录一起归过来；默认做法占着就不让改', () => {
    const st = {
      customs: [
        idDef('A', '卧推', [{ id: 'g', name: '', equipment: 'smith' }, { id: 'h', name: '史密斯' }]),
        { ...idDef('B', '深蹲', [{ id: 'g2', name: '', equipment: 'smith' }]), deletedVariants: [{ id: 'dead', name: '史密斯' }] },
        idDef('C', '弯举', [{ id: 'k', name: '史密斯' }]),
      ],
      overrides: {},
    };
    const r = L.EM.planTagRenamed([], st, 'smith', '史密斯', named);
    assert.equal(r.blocked, undefined);
    assert.deepEqual(defOf(r.state, 'A').variants.map(v => v.id), ['g']);
    assert.deepEqual(defOf(r.state, 'A').variantRedirects, { h: 'g' });
    assert.deepEqual([defOf(r.state, 'B').variantRedirects, defOf(r.state, 'B').deletedVariants], [{ dead: 'g2' }, []]);
    assert.equal(defOf(r.state, 'C'), st.customs[2], '没用这件器材的动作不动');
    assert.deepEqual([r.merged, r.moves], [2, [['|A|h', '|A|g'], ['|B|dead', '|B|g2']]]);
    const std = { customs: [{ ...idDef('A', '卧推', [{ id: 'g', name: '', equipment: 'smith' }]), standardName: '史密斯' }], overrides: {} };
    assert.equal(L.EM.planTagRenamed([], std, 'smith', '史密斯', named).blocked, 'A');
  });
}

// ── 带不带正负只看阻力（上架审查 F-02 / F-01 / F-07）──────────────────────────
{
  const builtin = id => L.DEFAULT_EXERCISES.find(d => d.id === id);
  const signedOf = (def, own = null) => {
    const eq = own?.equipment ?? def.equipment ?? '';
    return L.LD.signedLoadIn(def, own, L.A.effectiveResistance(eq, own ? own.resistance : def.resistance, []));
  };

  // 防：配重片的读数存成「负重 +40」，不估 1RM、器械纪录不分馆，还冒出假的负重纪录
  t('内置自重动作改成固定器械 + 配重片后不带正负；没动过的照样带', () => {
    for (const id of ['chest_dip', 'pushup', 'pu_weighted']) {
      assert.equal(signedOf(builtin(id)), true, id);
      assert.equal(signedOf({ ...builtin(id), equipment: 'tagMachine' }), false, `${id} 改器材`);
    }
    assert.equal(signedOf(builtin('pu_weighted'), { equipment: 'tagMachine', resistance: 'stack' }), false, '辅助器械做法');
    // 从没写过器材的旧自建动作：定义上的自重类型照认
    assert.equal(signedOf({ id: 'c', name: { cn: 'x', en: 'x' }, exerciseConfig: { bodyweightType: 'assisted' } }), true);
  });

  // 防：卡上旧的「负重」标记压过阻力（加重引体的器械做法照样带号）；反过来把旧的辅助当成加重
  t('卡上的旧标记：只有辅助还算数（读旧记录），「负重」不再让卡带号', () => {
    assert.equal(L.LD.usesSignedLoad({ instanceConfig: { bodyweightMode: 'weighted' } }, false), false);
    assert.equal(L.LD.usesSignedLoad({ instanceConfig: { bodyweightMode: 'assisted' } }, false), true);
    assert.equal(L.LD.usesSignedLoad({}, true), true);
  });

  // 防：buildExercise 不再把旧标记抄到新卡上以后，整场一个号的旧辅助记录铺成加重
  t('整场一个号的旧记录抄进新卡前，号落到每一组上', () => {
    const sets = [{ id: 'a', weight: 20, reps: 5 }, { id: 'b', weight: 5, reps: 5, bodyweightMode: 'weighted' }, { id: 'c', weight: 0, reps: 9 }];
    assert.deepEqual(L.LD.signedSetsOf({ instanceConfig: { bodyweightMode: 'assisted' }, sets }).map(s => s.bodyweightMode), ['assisted', 'weighted', undefined]);
    assert.equal(L.LD.signedSetsOf({ sets }), sets);
  });

  // 防：计划里排的「辅助 50」在改成配重片的卡上铺成辅助（按 0 入册）
  t('按计划开练：不带正负的卡不抄计划里的号，看到 50 就是 50', () => {
    const plan = [{ id: 'p0', weight: 50, reps: 8, bodyweightMode: 'assisted', subSets: [{ id: 'p0_sub0', weight: 40, reps: 6, bodyweightMode: 'assisted' }] }];
    const card = { ...ex1, id: 'card' };
    const [plain] = L.PB.planCardSets(plan, card, null, undefined, ['weight', 'reps'], false);
    assert.deepEqual([plain.weight, plain.bodyweightMode, plain.subSets[0].weight, plain.subSets[0].bodyweightMode], [50, undefined, 40, undefined]);
    const [signed] = L.PB.planCardSets(plan, card, null, undefined, ['weight', 'reps'], true);
    assert.deepEqual([signed.bodyweightMode, signed.subSets[0].bodyweightMode], ['assisted', 'assisted']);
  });

  // 防：辅助类动作改成配重片后，辅助组被截成 0，「−10 kg」的目标被判已达成
  t('带号的目标绑的动作现在不带正负：需要重设，不判达成、不算进度', () => {
    const lifts = [goalLift([[20, 0, 8], [3, 0, 8]])];
    const v = viewOf(goalOf({ targetValue: -10 }), { lifts });
    assert.deepEqual([v.resign, v.done, v.achievedAt, v.current], [true, false, null, null]);
    assert.equal(L.G.orderGoals([goalOf({ targetValue: -10 })], [], () => v.achievedAt).achieved.length, 0);
    assert.equal(viewOf(goalOf({ targetValue: 0 }), { lifts: [], inLibrary: () => true, signedUnlogged: () => false }).resign, true, '还没练过的同样');
    assert.equal(viewOf(goalOf({ targetValue: 0 }), { lifts: [], inLibrary: () => true, signedUnlogged: () => true }).resign, undefined);
    assert.equal(viewOf(goalOf({ targetValue: 10 }), { lifts }).resign, undefined, '正数目标两种记法下是同一个意思');
  });
}

// ── 时间线卡片菜单开在哪（utils/cardMenu）─────────────
{
  // 顶栏底 117、底栏顶 779（390×844 实测），各让 8
  const top = 125, bottom = 771;
  /** 菜单实际落在视口的哪儿 */
  const viewTop = (card, h, s) => (s.top !== undefined ? card.top + s.top : s.up ? card.bottom - L.MENU_INSET - h : card.top + L.MENU_INSET - s.scrollBy);
  const place = (card, h, anchorY) => ({ card, h, s: L.placeCardMenu(card, h, top, bottom, anchorY) });

  t('卡片菜单：下方放得下往下长；放不下往上长；两头都挤就滚页面', () => {
    assert.deepEqual(place({ top: 200, bottom: 400 }, 234, 220).s, { up: false, scrollBy: 0 });
    assert.deepEqual(place({ top: 600, bottom: 700 }, 234, 620).s, { up: true, scrollBy: 0 });
    assert.deepEqual(place({ top: 600, bottom: 700 }, 580, 620).s, { up: false, scrollBy: 600 + 12 + 580 - 771 });
  });

  // 防 X3-01：长卡片顶部滚出了屏幕，菜单还贴着卡片右上角长，前几项在屏外点不到
  t('卡片菜单：卡片顶部已滚到顶栏之上，菜单以点的地方为锚、整份落在看得见的范围里', () => {
    for (const anchorY of [569, 140, 760]) {
      const { card, h, s } = place({ top: -729, bottom: 599 }, 234, anchorY);
      const y = viewTop(card, h, s);
      assert.ok(y >= top && y + h <= bottom, `anchor ${anchorY}: 菜单在 ${y}…${y + h}`);
      assert.equal(s.scrollBy, 0);
    }
    const mid = place({ top: -729, bottom: 599 }, 234, 569);
    assert.equal(viewTop(mid.card, mid.h, mid.s) + mid.h, 569, '放得下就从锚点往上长');
  });
}

// ── 改值入口收口（上架审查 A-02 / A-07 / A-08 / B-03）─────────────
{
  const card = sets => [{ id: 'e', name: '卧推', category: 'STRENGTH', sets }];
  const ref = id => ({ exId: 'e', setId: id });

  // 防 A-02：时长弹窗不带动后面的组、能存超过一天、没改也记一笔
  t('时长弹窗确认：跟横拖同一个带动开关、夹在一天以内、同值原样返回', () => {
    const exs = card(['a', 'b', 'c'].map(id => ({ id, weight: 0, reps: 0, duration: 60, ghost: true })));
    const on = new Set(['duration']);
    const durations = x => x[0].sets.map(s => s.duration);
    assert.deepEqual(durations(L.SW.writeDuration(exs, ref('a'), 90, on)), [90, 90, 90]);
    assert.deepEqual(durations(L.SW.writeDuration(exs, ref('a'), 90, new Set())), [90, 60, 60]);
    assert.equal(L.SW.writeDuration(exs, ref('a'), 99999, new Set())[0].sets[0].duration, 86399);
    assert.equal(L.SW.writeDuration(exs, ref('b'), 60, on), exs);
  });

  // 防 A-08：走不动的键照样亮着（按了记一笔空改动）；超过上限的旧值按「+」反而变轻
  t('± 一档：走不动时步长是 0；超过上限的旧值只拦上行', () => {
    const bar = L.makeRounder({ kind: 'plates' }, 'kg', { unit: 'kg', plates: [20, 10, 5, 2.5, 1.25], bar: 20, inc: 2.5 }, false);
    assert.equal(L.SS.stepShown(20, -1, bar, 5, false, 'kg'), 0, '空杠往下走不动');
    assert.ok(L.SS.stepShown(20, 1, bar, 5, false, 'kg') > 0);
    assert.equal(L.SS.stepShown(0, -1, null, 5, false, 'kg'), 0, '0 往下走不动');
    assert.equal(L.SS.stepShown(0, -1, null, 5, true, 'kg'), 5, '带正负的能走到辅助');
    const shown = L.SW.shownWeight(500, 1, 'lbs');
    assert.equal(L.SS.bumpShown(shown, 1, null, 5, false, 'lbs'), shown);
    assert.equal(L.SS.stepShown(shown, 1, null, 5, false, 'lbs'), 0);
    assert.equal(L.SS.bumpShown(shown, -1, null, 5, false, 'lbs'), Math.round((shown - 5) * 100) / 100);
    assert.ok(L.SW.weightFromShown(shown - 1, 'lbs', null, false, shown).weight > 499, '往下改一点不能被夹回上限');
    assert.equal(L.SW.weightFromShown(shown + 50, 'lbs', null, false, shown).weight, L.SW.weightFromShown(shown, 'lbs', null, false, shown).weight, '上行拦在原值');
    assert.equal(L.SW.shownWeight(L.SW.weightFromShown(1200, 'lbs', null, false).weight, 1, 'lbs'), 1100, '没超过的照旧夹在上限');
  });

  // 防 A-07：距离 / 速度能存负数
  t('距离、速度不写负数', () => {
    assert.equal(L.distFromDisplay('distance', -3), 0);
    assert.equal(L.distFromDisplay('speed', -1), 0);
    assert.equal(L.distFromDisplay('custom_x', -2), -2);
  });

  // 防 B-03：点「改成能挂的」时别的组自己的递减档被冻住，和母组的差值变了
  t('改成能挂的：别的组的递减档跟着母组平移、差值不变且能挂，后面的组不被再带一次', () => {
    const r = L.makeRounder({ kind: 'plates' }, 'kg', { unit: 'kg', plates: [20, 10, 5, 2.5], bar: 20, inc: 5 }, false);
    const set = id => ({ id, weight: 61.25, reps: 5, ghost: true, subSets: [{ id: `${id}d`, weight: 51.25, reps: 5 }] });
    let exs = card([set('a'), set('b'), set('c')]);
    const writes = L.SW.snapOthers(exs[0].sets, 0, 60 - 61.25, s => L.SW.shownWeight(s.weight, 1, 'kg'), 'kg', r, false);
    assert.equal(writes.length, 2);
    exs = L.applySetUpdate(exs, ref('b'), writes[0].patch, () => r.snapKg, new Set(['weight']));
    assert.deepEqual([exs[0].sets[1].weight, exs[0].sets[1].subSets[0].weight], [60, 50]);
    assert.equal(exs[0].sets[2].weight, 61.25, '后面的组由它自己那一笔写');
  });
}

// 防 F-13：动作改成带正负后补记旧组的号 —— 只动这个动作做过的、没号的、有重量的组
t('改成带正负：旧组补号只动命中的动作，底稿 / 已有号 / 0 重量不动，再跑一次没有变化', () => {
  const s = (id, weight, more = {}) => ({ id, weight, reps: 5, ...more });
  const w = (id, name, sets, more = {}) => ({ id, exercises: [{ id: `${id}e`, name, sets, ...more }] });
  const rows = [
    w('a', '引体向上', [
      s('1', 20, { subSets: [s('d', 10), s('z', 0), s('w', 5, { bodyweightMode: 'weighted' })] }),
      s('2', 0),
      s('3', 15, { bodyweightMode: 'weighted' }),
      s('4', 15, { ghost: true }),
      s('5', 0, { subSets: [s('d5', 10)] }),
    ]),
    w('b', '卧推', [s('6', 60)]),
    w('c', '引体向上', [s('7', 20)], { instanceConfig: { bodyweightMode: 'assisted' } }),
  ];
  const hit = ex => ex.name === '引体向上';
  const out = L.LD.signLegacySets(rows, hit, 'assisted');
  assert.deepEqual(out.rows.map(r => r.id), ['a']);
  assert.equal(out.sets, 2);
  const got = out.rows[0].exercises[0].sets;
  assert.deepEqual(got.map(x => x.bodyweightMode), ['assisted', undefined, 'weighted', undefined, undefined]);
  assert.deepEqual(got[0].subSets.map(x => x.bodyweightMode), ['assisted', undefined, 'weighted']);
  assert.equal(got[4].subSets[0].bodyweightMode, 'assisted');
  assert.equal(got[0].weight, 20, '数本身不动');
  assert.deepEqual(L.LD.signLegacySets(out.rows, hit, 'weighted'), { rows: [], sets: 0 });
});

// 防 G-10：kg 片馆里 lb 刻度的辅助器械，一档被换成 4.54 kg 再吸到 5 kg 格上
t('辅助器械的单位跟这个馆固定器械一档：辅助卡按它建格，负重卡照旧按片子单位', () => {
  const gym = { ...L.LB.defaultProfile('kg'), machine: { v: 10, u: 'lbs' } };
  const info = { kind: 'signed', stack: 'machine', equipment: 'tagMachine' };
  const set = (weight, bodyweightMode) => ({ id: 's', weight, reps: 8, bodyweightMode });
  const unit = (sets, more = {}, i = info, ov) => L.cardUnitOf(i, gym, ov, { sets, ...more }, 'kg');
  const lbKg = 0.45359237;
  assert.equal(unit([set(80 * lbKg, 'assisted')]), 'lbs');
  assert.equal(unit([set(20, undefined)], { instanceConfig: { bodyweightMode: 'assisted' } }), 'lbs', '旧记录整卡一个号');
  assert.equal(unit([set(0, 'normal')]), 'lbs', '辅助器械还没填数');
  assert.equal(unit([set(0, 'normal')], {}, { kind: 'signed', stack: 'machine' }), 'kg', '单杠引体没填数');
  assert.equal(unit([set(10, 'weighted')]), 'kg');
  assert.equal(unit([set(20, 'assisted'), set(5, 'weighted')]), 'kg', '过了自重那一头挂的是片子');
  assert.equal(unit([set(20, 'assisted')], {}, info, { v: 2.5, u: 'kg' }), 'kg', '这一台单独设的优先');

  const u = unit([set(80 * lbKg, 'assisted')]);
  const r = L.makeRounder(info, u, { unit: u, plates: L.LB.platesIn(gym, u), bar: 0, inc: L.LB.incIn(gym.machine, u), start: 0 }, true);
  assert.equal(r.stepD(-80), 10);
  assert.equal(r.stepToD(-80, 1), -70);
  assert.ok(r.loadableD(-80));
  assert.ok(Math.abs(r.toD(r.snapKg(r.kgOfD(-80))) + 80) < 0.01, '−80 lb 在格子上，取整不动');
});

// ── 计划卡、组合卡的摘要 ──────────────────────────────────────────────
t('计划卡摘要：次数、重量不同写区间，配片按最重一组；辅助写文字；计时 / 有氧写时长距离；没有逐组目标的照旧', () => {
  // 防的错：H-03 只写第一组（60→80→100 写成 60）；M-09 平板、跑步机退化成「3×」「1×」
  const row = (sets, more = {}) => ({ id: 'r', name: 'x', category: 'STRENGTH', sets: sets.map((s, i) => ({ id: `p${i}`, weight: 0, reps: 0, ...s })), ...more });
  const sum = (r, unit = 'kg') => L.PB.planRowSummary(r, unit, 'cn');
  const up = sum(row([{ weight: 60, reps: 5 }, { weight: 80, reps: 5 }, { weight: 100, reps: 5 }]));
  assert.deepEqual(up, { text: '3×5 · 60→100kg', topKg: 100 });
  assert.equal(sum(row([{ weight: 60, reps: 5 }, { weight: 60, reps: 5 }, { weight: 60, reps: 3 }])).text, '3×3–5 · 60kg');
  assert.equal(sum(row([{ weight: 100 / K, reps: 5 }, { weight: 135 / K, reps: 5 }]), 'lbs').text, '2×5 · 100→135lb');
  const assisted = sum(row([{ weight: 30, reps: 8, bodyweightMode: 'assisted' }, { weight: 20, reps: 8, bodyweightMode: 'assisted' }]));
  assert.deepEqual(assisted, { text: '2×8 · 辅助 30→20 kg', topKg: 0 });
  assert.equal(sum(row([{ weight: 5, reps: 8, bodyweightMode: 'weighted' }])).text, '1×8 · 负重 5 kg');
  assert.equal(sum(row([{ weight: 10, reps: 8, bodyweightMode: 'assisted' }, { weight: 5, reps: 8, bodyweightMode: 'weighted' }])).text, '2×8 · 辅助 10 kg→负重 5 kg');
  assert.equal(sum(row([{ duration: 60 }, { duration: 60 }, { duration: 60 }])).text, '3×1:00');
  assert.equal(sum(row([{ duration: 60 }, { duration: 120 }])).text, '2×1:00–2:00');
  L.AP.writeAppPrefs({ distUnit: 'mi' }, 1);
  assert.equal(sum(row([{ duration: 1500, distance: L.distFromDisplay('distance', 2) }])).text, '25:00 · 2 mi');
  L.AP.writeAppPrefs(undefined, 0);
  assert.equal(sum({ id: 'r', name: 'x', category: 'STRENGTH' }).text, '');
  assert.equal(sum({ id: 'r', name: 'x', category: 'STRENGTH', targetSets: 3, targetReps: 10, targetWeight: 40 }).text, '3×10 · 40kg');
  assert.equal(sum(row([{}])).text, '1×');
});

t('配片文字：七到十片照样写汉字，超过十片写数字', () => {
  // 防的错：G-07 汉字表只到「六」，七片写成「7片蓝 20」
  const words = n => L.plateWords(Array(n).fill(20), 'kg', true);
  assert.deepEqual([words(2), words(7), words(10), words(11)], ['两片蓝 20', '七片蓝 20', '十片蓝 20', '11 片蓝 20']);
});

t('组合卡的「最近」：只算照着练过的那天；只存过、改过没练过的没有', () => {
  // 防的错：H-06 把这一份的改动时刻写成「最近」
  const card = (name, more = {}) => ({ id: name, name, sets: [{ id: 's', weight: 20, reps: 8 }], ...more });
  const item = (key, name, names) => ({ key, entry: { members: names.map(n => ({ name: n, variantId: '' })), at: 9e12, ...(name ? { name } : {}) } });
  const done = (d, exs) => ({ id: `w${d}`, date: ago(d), finishedAt: ago(d), exercises: exs });
  const group = (g, names, more = {}) => names.map(n => card(n, { altGroup: g, ...more }));
  const items = [item('a', '推胸组', ['卧推', '飞鸟']), item('b', undefined, ['划船', '下拉']), item('c', '腿', ['深蹲', '腿弯举'])];
  const got = L.AC.comboTrainedAt(items, [
    done(9, group('g1', ['卧推', '飞鸟', '臂屈伸'], { altName: '推胸组' })),
    done(5, group('g2', ['下拉', '划船'])),
    done(3, group('g3', ['卧推'], { altName: '推胸组' })),
    done(1, [card('深蹲'), card('腿弯举')]),
  ], n => n, e => e.variantId);
  assert.deepEqual([got.get('a'), got.get('b'), got.has('c')], [Date.parse(ago(3)), Date.parse(ago(5)), false]);
});

t('计划卡配片和开练同一口径：这一台的杠重 / 单边 / 器械自重，挂不整先吸到开练会填的数；只有杠铃、挂片器械画', () => {
  // 防的错：G-01 女子杠、短杠按 20 kg 标准杠画；G-05 「最接近」向下取、开练却进一档；G-06 单边和器械自重不算
  const rounder = (kind, ctx, unit = 'kg') =>
    L.makeRounder({ kind, stack: 'machine', libKind: kind }, unit, { unit, plates: L.LB.defaultProfile(unit).plates, bar: 20, inc: 2.5, ...ctx }, false);
  const side = (kg, r) => {
    const p = L.PB.planPlates(kg, r);
    return p && [p.perSide, p.startKg === null ? null : Math.round(p.startKg * 100) / 100];
  };
  assert.deepEqual(side(60, rounder('plates', { bar: 15 })), [[20, 2.5], null]);
  assert.deepEqual(side(135 / K, rounder('plates', { bar: 25 }, 'lbs')), [[45, 10], null]);
  assert.deepEqual(side(40, rounder('loaded', { oneSide: true })), [[20, 20], null]);
  assert.deepEqual(side(75, rounder('loaded', { tare: 15 })), [[20, 10], null]);
  assert.deepEqual(side(63, rounder('plates', {})), [[20, 2.5], 65]);
  assert.equal(side(20, rounder('pair', {})), null);
  assert.equal(side(20, rounder('plates', {})), null, '只有空杠');
  assert.equal(side(60, null), null);
});

t('删台前数谁在用：别的动作自己选的算数、眼下这张卡不算；龙门架「上次选的」另记（没选过的跟着它）', () => {
  // 防的错：G-02 只给配重片数「别的动作在用」，哑铃台两个动作在用也直接删、一句话不说
  const picks = { '铁馆|bp_dumbbell|': 'r1', '铁馆|ohp_dumbbell|': 'r1', '铁馆|~cable': 'c1', '铁馆|fly|': 'c1', '家|bp_dumbbell|': 'r1' };
  assert.deepEqual(L.LB.rigUsers(picks, '铁馆', 'r1', '铁馆|bp_dumbbell|'), { count: 1, cable: false });
  assert.deepEqual(L.LB.rigUsers(picks, '铁馆', 'r1'), { count: 2, cable: false });
  assert.deepEqual(L.LB.rigUsers(picks, '铁馆', 'c1', '铁馆|fly|'), { count: 0, cable: true });
  assert.deepEqual(L.LB.rigUsers(picks, '铁馆', 'x'), { count: 0, cable: false });
});

t('练过的馆：正在练的这场的馆也算；空工作台、已结束的不另算', () => {
  // 防的错：G-03 首场还在练的馆当成没练过，能直接删掉
  const done = [{ gym: '乙', exercises: [] }];
  const live = (more = {}) => ({ gym: '甲', exercises: [{ id: 'e' }], ...more });
  assert.deepEqual(L.GY.usedGyms(done, live()), ['甲', '乙']);
  assert.deepEqual(L.GY.usedGyms(done, live({ exercises: [] })), ['乙']);
  assert.deepEqual(L.GY.usedGyms(done, live({ finishedAt: 'x' })), ['乙']);
  assert.deepEqual(L.GY.usedGyms(done, undefined), ['乙']);
});

t('力量目标比的那一项这个动作不记：报它只记什么，不当成「还没有记录」', () => {
  // 防的错：M-03 平板支撑绑了次数目标、开练只记时长，卡上一直写「还没有记录」
  const only = { metricsOf: () => ['duration'] };
  const g = goalOf({ metric: 'reps', targetValue: 10, unit: 'reps' });
  assert.deepEqual(viewOf(g, { inLibrary: () => true, ...only }).only, ['duration'], '没练过');
  const timed = goalLift([[3, 0, 0]]);
  timed.best = {};
  assert.deepEqual(viewOf(g, { lifts: [timed], ...only }).only, ['duration'], '练过，只记了时长');
  assert.equal(viewOf(g, { inLibrary: () => true }).only, undefined, '记次数的没练过就是没记录');
  assert.deepEqual(viewOf(goalOf({ metric: 'e1rm' }), { inLibrary: () => true, metricsOf: () => ['weight'] }).only, ['weight'], '估算 1RM 要重量和次数都记');
  const old = viewOf(g, { lifts: [goalLift([[3, 40, 8]])], ...only });
  assert.equal(old.current, 8, '以前记过次数的照常显示');
  assert.equal(old.only, undefined);
});

t('入册标题：首尾空白去掉，只剩空白算没写、补「训练 日期」', () => {
  // 防的错：X1-04 纯空格标题原样入库，时间线上是一条空白标题
  const at = '2026-12-08T10:00:00';
  assert.equal(L.recordedTitle('   ', true, at), '训练 2026/12/8');
  assert.equal(L.recordedTitle('练胸 ', true, at), '练胸');
  assert.equal(L.recordedTitle('', true, at), '训练 2026/12/8');
});

t('借来的底稿（换做法没练过、checkWeight）同馆同片也按新器材取整、不写 prefillRef（B38 A-03）', () => {
  // 防的错：keepOf 把借来的当成同做法原样抄，杠铃做法上 24 kg 的哑铃重量挂不出来还不提醒取整
  const { bar } = kgRounders();
  const borrowed = [{ ...lastSet(24)[0], checkWeight: true, subSets: [{ id: 'd', weight: 21, reps: 6 }] }];
  const [s] = L.roundPrefill(borrowed, exAtA, bar, 'A');
  assert.equal(s.weight, 25, '24 吸到杠铃能挂的 25');
  assert.equal(s.prefillRef, undefined);
  assert.equal(s.subSets[0].prefillRef, undefined);
  assert.equal(s.checkWeight, true);
  const [own] = L.roundPrefill(lastSet(24), exAtA, bar, 'A');
  assert.deepEqual([own.weight, own.prefillRef.keep], [24, true], '自己做法的上次照旧原样抄');
});
t('没动过的底稿卡（B38 B-02）：手加过组、来自计划的卡不算，换馆 / 换区不重铺它', () => {
  // 防的错：加过组的卡、计划编辑页铺出的目标行被当成「全是没动过的底稿」整套换掉
  const d = id => ({ id, weight: 60, reps: 8, ghost: true });
  assert.equal(L.isPristineDraftCard([d('a'), d('b')]), true);
  assert.equal(L.isPristineDraftCard([d('a'), { ...d('b'), added: true }]), false);
  assert.equal(L.isPristineDraftCard([{ ...d('a'), fromPlan: true }]), false);
  assert.equal(L.isPristineDraftCard([{ ...d('a'), prefillRef: { kg: 60, unit: 'kg', plan: true } }]), false);
});

// 防：A 并进 B 成做法、B 再并进 C，两个动作的历史混成一项（纪录、列表、底稿都分不开）
t('连着并入两次：最里层动作和中间动作的记录各算各的，标签写全，旧稳定键、旧名开卡都跟着', () => {
  let st = { customs: [idDef('C', '哑铃弯举'), idDef('B', '弯举'), idDef('A', '窄距弯举')], overrides: {} };
  st = mergeIn(st, 'A', 'B', 'v_a');
  st = mergeIn(st, 'B', 'C', 'v_b');
  const I = identity(st);
  assert.equal(I.vid({ name: '弯举' }), 'v_b');
  assert.equal(I.vid({ name: '窄距弯举' }), 'v_b/v_a');
  // 中间动作名下、写明那个做法的记录，和最里层动作自己的记录是同一项
  assert.equal(I.vid({ name: '弯举', variantId: 'v_a', variantName: '窄距' }), 'v_b/v_a');
  assert.match(I.label({ name: '窄距弯举' }), / · 窄距$/);
  assert.equal(summariesOf(I, [oneSet('a', 1, { name: '窄距弯举' }, 30), oneSet('b', 2, { name: '弯举' }, 40)]).length, 2);
  assert.equal(I.canonical('A|'), I.stableId({ name: '窄距弯举' }));
  assert.equal(I.canonical('B|v_a'), I.stableId({ name: '窄距弯举' }));
  // 计划里存的旧名开卡：做法表里没有带斜杠的 id，按前半段认，底稿仍抄它自己的上一次
  const card = L.LI.cardSourceFor({
    name: '窄距弯举', aliasOf: n => I.aliases(I.def(n))[n], resolveName: I.resolve, live: v => v === 'v_b',
    findLast: v => (v === 'v_b/v_a' ? { ex: { name: '窄距弯举' } } : null), variantIdOf: I.vid,
  });
  assert.deepEqual([card.name, card.variantId, card.last?.ex.name, card.last?.borrowed], ['哑铃弯举', 'v_b', '窄距弯举', undefined]);
  // 拆回第二次：恢复原样
  assert.equal(identity(L.EM.planUnmerge([], st, ['B'])).stableId({ name: '窄距弯举' }), 'B|v_a');
});

// 防：并入时做法重名逐字比，只差大小写的、撞上默认名的、撞上删掉的内置做法的都会另建一个同名做法
t('并入：同名做法不分大小写和空格；撞上默认做法的名字改用全名；撞上删掉的内置做法接回它', () => {
  const lib = (tgt, src) => ({ customs: [{ ...idDef('T', '卧推'), ...tgt }, idDef('S', src)], overrides: {} });
  const variantsAfter = st => mergeIn(st, 'S', 'T', 'v_new').customs[0].variants;
  assert.deepEqual(variantsAfter(lib({ variants: [{ id: 'v1', name: 'Close Grip' }] }, 'close grip 卧推')).map(v => v.id), ['v1']);
  assert.deepEqual(variantsAfter(lib({ standardName: '宽握' }, '宽握卧推')), [{ id: 'v_new', name: '宽握卧推' }]);
  assert.deepEqual(variantsAfter(lib({}, '默认卧推')), [{ id: 'v_new', name: '默认卧推' }]);
  const builtin = [idDef('T', '卧推', [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }])];
  const named = l => (l ?? []).map(v => (v.name ? v : { ...v, name: '哑铃' }));
  const st = { customs: [idDef('S', '哑铃卧推')], overrides: { T: { variants: [], removedVariants: ['eq_db'] } } };
  const r = L.EM.planMerge(builtin, st, 'S', 'T', { lang: 'cn', named, newId: 'v_new' });
  assert.equal(r.state.overrides.T.removedVariants, undefined, '接回之后不再算删掉的');
  assert.deepEqual(r.state.overrides.T.variants, [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }]);
  assert.equal(r.state.overrides.T.variantAliases['哑铃卧推'], 'eq_db');
  assert.equal(r.variantName, '哑铃');
});

// 防：并掉的内置做法不算「删掉的」，同名新建要给新 id，不然新做法的记录又被认成默认的
t('新建做法：撞上并回默认的内置做法给新 id；撞上删掉的内置做法接回它（名字留空，跟着器材走）', () => {
  const builtin = [idDef('T', '卧推', [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }])];
  const named = l => (l ?? []).map(v => (v.name ? v : { ...v, name: '哑铃' }));
  const add = over => L.EM.planAddVariant([], L.EM.goneVariantsOf(builtin, L.mergeOverride(builtin[0], over)), named, '哑铃', 'v_new');
  assert.deepEqual(add({ variants: [], removedVariants: ['eq_db'], foldedVariants: ['eq_db'] }), { list: [{ id: 'v_new', name: '哑铃' }], id: 'v_new' });
  assert.deepEqual(add({ variants: [], removedVariants: ['eq_db'] }), { list: [{ id: 'eq_db', name: '', equipment: 'tagDumbbell' }], id: 'eq_db' });
});

// 防：器材并走、转成配件之后，旧的「负荷记法」开关还压着新阻力
t('器材并入 / 转成配件：动作上旧的负荷记法开关一起摘掉，没用到这件器材的不动', () => {
  const st = { customs: [{ ...idDef('X', '甲'), equipment: 'ct_b', signedLoad: true }, { ...idDef('Y', '乙'), equipment: 'tagCable', signedLoad: true }], overrides: {} };
  const defs = [{ id: 'ct_b', category: 'equipment', resistance: 'stack' }];
  const flags = s => s.customs.map(c => c.signedLoad);
  assert.deepEqual(flags(L.EQ.planMergeEquipment([], st, 'ct_b', 'tagMachine', 'equipment', id => id, defs).state), [undefined, true]);
  assert.deepEqual(flags(L.EQ.planEquipmentToAttachment(st, 'ct_b', 'tagCable', id => ({ equipment: id === 'X' ? 'ct_b' : 'tagCable' }), defs)), [undefined, true]);
});

// 防：身体指标改名绕过新建时的拦截，造出第二份体重
t('身体指标改名：不能改成体重（中英、大小写、空格都认）；早先就叫体重的能改走', () => {
  const ms = [{ id: '1', name: '腰围', unit: 'cm', value: 80, date: ago(1) }, { id: '2', name: '体重', unit: 'kg', value: 70, date: ago(1) }];
  const to = (from, name) => L.ML.metricRename(ms, [], from, name, ago(0));
  for (const n of ['体重', ' 体重 ', 'Weight', 'body weight']) assert.deepEqual([to('腰围', n).rows, to('腰围', n).refused], [[], true], n);
  assert.equal(to('体重', '晨重').rows.length, 1);
});

// ── 改名撞上已删除的动作（B44）：当成同一个动作接回来 ─────────────────────────────
const absorbSt = () => ({
  customs: [
    { ...idDef('A', '史密斯卧推', [{ id: 'va', name: '窄握' }]), equipment: 'tagSmith', aliases: ['旧史密斯'] },
    { ...idDef('B', '杠铃卧推', [{ id: 'vb', name: '宽握' }]), equipment: 'tagBarbell', resistance: 'fixedBar' },
  ],
  overrides: { B: { hidden: true } },
});
t('改名撞已删除动作：B 摘掉隐藏、A 并进 B，两个名字（含 A 的曾用名）都解析到 B，A 的做法在 B 上认得', () => {
  const r = L.EM.planAbsorb([], absorbSt(), 'A', 'B');
  assert.ok(r);
  const { state } = r;
  const mB = L.mergeOverride(state.customs.find(c => c.id === 'B'), state.overrides.B);
  assert.equal(!!mB.hidden, false);
  assert.equal(state.overrides.A.mergedInto, 'B');
  assert.equal(state.overrides.A.hidden, true);
  assert.deepEqual(mB.variants.map(v => v.id).sort(), ['va', 'vb']);
  const idx = L.buildNameIndex([], state.customs, state.overrides);
  for (const n of ['杠铃卧推', '史密斯卧推', '旧史密斯']) assert.equal(idx.get(n)?.id, 'B', n);
  assert.equal(mB.name.cn, '杠铃卧推');
  // 没写做法的 A 的记录落在标准做法上；写了 A 自己做法 id 的认 B 上带过来的那个
  const vid = ex => L.LI.variantIdOfDef(ex, state.customs.find(c => c.id === 'B'), state.overrides.B);
  assert.equal(vid({ name: '史密斯卧推' }), undefined);
  assert.equal(vid({ name: '史密斯卧推', variantId: 'va' }), 'va');
  assert.deepEqual(r.moves, [['|A|', '|B|'], ['|A|va', '|B|va']]);
});
t('改名撞已删除动作：设置以 A 为准（器材 / 阻力盖掉 B 旧的，A 没有阻力就清掉）', () => {
  const st = absorbSt();
  st.customs[0] = { ...st.customs[0], equipment: 'tagDumbbell' };
  const { state } = L.EM.planAbsorb([], st, 'A', 'B');
  const mB = L.mergeOverride(state.customs.find(c => c.id === 'B'), state.overrides.B);
  assert.equal(mB.equipment, 'tagDumbbell');
  assert.equal(mB.resistance, undefined);
});
// 防：接回来时默认做法名、选的杠、热身用途丢了；两边同名的做法并排留成两个；旧的负荷记法开关从 B 带出来
t('改名撞已删除动作：默认名 / 杠 / 热身用途跟 A 走，A 没设的留 B 的；同名做法合成一个；负荷记法只认 A 的', () => {
  const st = absorbSt();
  st.customs[0] = { ...st.customs[0], standardName: '平底', bar: 'smith', warmParts: ['subChest'], warmOnly: true, variants: [{ id: 'va', name: '宽握 ', equipment: 'tagMachine' }] };
  st.customs[1] = { ...st.customs[1], standardName: '老名', bar: 'std', signedLoad: true };
  const r = L.EM.planAbsorb([], st, 'A', 'B');
  const mB = L.mergeOverride(r.state.customs.find(c => c.id === 'B'), r.state.overrides.B);
  assert.deepEqual([mB.standardName, mB.bar, mB.warmParts, mB.warmOnly, mB.signedLoad], ['平底', 'smith', ['subChest'], true, undefined]);
  assert.deepEqual(mB.variants, [{ id: 'vb', name: '宽握', equipment: 'tagMachine' }]);
  assert.deepEqual(r.moves, [['|A|', '|B|'], ['|A|va', '|B|vb']]);
  assert.equal(L.LI.variantIdOfDef({ name: '史密斯卧推', variantId: 'va' }, r.state.customs.find(c => c.id === 'B'), r.state.overrides.B), 'vb');
  const plain = absorbSt();
  plain.customs[1] = { ...plain.customs[1], standardName: '老名', bar: 'std' };
  const b2 = L.EM.planAbsorb([], plain, 'A', 'B').state.customs.find(c => c.id === 'B');
  assert.deepEqual([b2.standardName, b2.bar], ['老名', 'std']);
});
// 防：接回来以后绑着 A 的目标、特别关注找不到动作
t('改名撞已删除动作：存着的 A 的旧稳定键换算到 B，带做法的也对', () => {
  const I = identity(L.EM.planAbsorb([], absorbSt(), 'A', 'B').state);
  assert.equal(I.canonical('A|'), 'B|');
  assert.equal(I.canonical('A|va'), 'B|va');
});
t('改名撞已删除动作：B 没删除（或已并进别处）不走这条，返回 null（防修过头：撞活动作仍然拒绝）', () => {
  const st = absorbSt();
  assert.equal(L.EM.planAbsorb([], { ...st, overrides: {} }, 'A', 'B'), null);
  assert.equal(L.EM.planAbsorb([], { ...st, overrides: { B: { hidden: true, mergedInto: 'X' } } }, 'A', 'B'), null);
  assert.equal(L.EM.planAbsorb([], st, 'A', 'A'), null);
});

// 防 M-07：确认词在两处各自严格比对，手机键盘自动大写 / 末尾带空格就点不了确认，说明里写的「RESET」「重置」又让人以为打对了
t('重置确认词：trim 后不分大小写；少一个字母、别的词不过', () => {
  const ok = (s, lang) => L.resetWordOk(s, lang);
  for (const s of ['RESET', 'reset', 'Reset', ' RESET ', 'rEsEt\n']) assert.ok(ok(s, L.Language.EN), JSON.stringify(s));
  for (const s of ['重置', ' 重置', '重置 ']) assert.ok(ok(s, L.Language.CN), JSON.stringify(s));
  for (const s of ['rese', 'resets', '', 'RE SET']) assert.ok(!ok(s, L.Language.EN), JSON.stringify(s));
  for (const s of ['重', '重置了', '']) assert.ok(!ok(s, L.Language.CN), JSON.stringify(s));
  assert.ok(!ok('重置', L.Language.EN) && !ok('reset', L.Language.CN), '各用各的词');
});

// 防的是：捏合收起被别的两指情形误触发，或者该出的时候不出（utils/pinchTrack；usePinch 每个 touch 事件喂一次屏上全部触点）
t('组合捏合：相向 / 相背过门槛各出一次，斜着也认；一指不动、两指同向、第一指先滚起来、没过门槛、第三指、抬起一指都不出', () => {
  const P = (id, x, y) => ({ id, x, y });
  const run = frames => {
    let tr = null;
    const fires = [];
    for (const f of frames) {
      const r = L.CF.pinchTrack(tr, f);
      tr = r.next;
      if (r.fire) fires.push(r.fire);
    }
    return { fires, tr };
  };
  const closing = k => [P(1, 100, 100 + k), P(2, 110, 300 - k)];
  const opening = k => [P(1, 100, 200 - k), P(2, 110, 260 + k)];
  // a. 先一指、后一指落下，竖着合拢：过门槛出一次 in，继续捏不再出
  assert.deepEqual(run([[P(1, 100, 100)], closing(0), closing(10), closing(20), closing(30), closing(40), closing(50)]).fires, ['in']);
  // b. 两指同一帧落下、张开：out
  assert.deepEqual(run([opening(0), opening(15), opening(30), opening(45)]).fires, ['out']);
  // c. 斜着捏（拇指加食指天然是斜的）：只看间距，照认
  assert.deepEqual(run([[P(1, 100, 100), P(2, 200, 200)], [P(1, 115, 115), P(2, 185, 185)], [P(1, 125, 125), P(2, 175, 175)]]).fires, ['in']);
  // d. 握手机的拇指搭在屏边不动，另一指滚了 100px：间距变了 80 多也不出
  assert.deepEqual(run([[P(1, 20, 600)], [P(1, 20, 600), P(2, 200, 300)], [P(1, 20, 600), P(2, 200, 350)], [P(1, 21, 601), P(2, 200, 400)]]).fires, []);
  // e. 两指同向滑：间距不变
  assert.deepEqual(run([closing(0), [P(1, 100, 180), P(2, 110, 380)], [P(1, 100, 260), P(2, 110, 460)]]).fires, []);
  // f. 第一指已经滚出去了第二指才落下：这一手作废，之后怎么捏都不出
  const f = run([[P(1, 100, 100)], [P(1, 100, 100 + L.CF.PINCH_JOIN_PX + 1)], [P(1, 100, 111), P(2, 110, 311)], [P(1, 100, 151), P(2, 110, 271)], [P(1, 100, 171), P(2, 110, 251)]]);
  assert.deepEqual(f.fires, []);
  assert.equal(f.tr.phase, 'void');
  // g. 各走 20：间距只变 40，没过门槛
  assert.deepEqual(run([closing(0), closing(20)]).fires, []);
  // h. 捏到一半落下第三指，或抬起一指后剩下那指接着走：不出
  assert.deepEqual(run([closing(0), closing(20), [...closing(20), P(3, 300, 300)], [...closing(50), P(3, 300, 300)], closing(50)]).fires, []);
  assert.deepEqual(run([closing(0), closing(20), [closing(20)[0]], [P(1, 100, 260)], closing(50)]).fires, []);
  // i. 手指全抬起就复位：作废的一手之后，下一手照常
  assert.deepEqual(run([[P(1, 100, 100)], [P(1, 100, 150)], closing(0), closing(50), [], closing(0), closing(50)]).fires, ['in']);
});

// ── 训练页 hook 的底稿口径（useWorkoutMutations / useGymSwitch 当普通函数跑）────────────────────────
// 上面测的是各个纯函数；「调用处漏传一个条件」（同馆、热身、只看那天之前）只有真的走一遍 hook 才看得见，出过四次。
const hookDir = mkdtempSync(join(tmpdir(), 'logic-hooks-'));
const hookOut = join(hookDir, 'hooks.mjs');
const anyExport = expr => `module.exports = Object.create(new Proxy({}, { get: (_, k) => (k === '__esModule' ? true : ${expr}) }));`;
const HOOK_STUBS = {
  ctx: anyExport("() => { const v = globalThis.__hookRig.ctx[String(k)]; if (!v) throw new Error('context used: ' + String(k)); return v; }"),
  // 每次「渲染」从头数格子；effect 不跑
  react: anyExport("k === 'useState' || k === 'useRef' ? v => globalThis.__hookRig[k](v) : k === 'useMemo' ? f => f() : k === 'useCallback' ? f => f : () => {}"),
};
await build({
  stdin: {
    contents: "export { useWorkoutMutations } from './src/hooks/useWorkoutMutations.ts'; export { useGymSwitch } from './src/hooks/useGymSwitch.ts';",
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: hookOut,
  logLevel: 'silent',
  define: { 'import.meta.env': '{}' },
  plugins: [{
    name: 'stub-hooks',
    setup(b) {
      b.onResolve({ filter: /contexts\// }, () => ({ path: 'ctx', namespace: 'hook-stub' }));
      b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'hook-stub' }));
      b.onLoad({ filter: /.*/, namespace: 'hook-stub' }, a => ({ contents: HOOK_STUBS[a.path], loader: 'js' }));
    },
  }],
});
const HK = await import(pathToFileURL(hookOut).href);
rmSync(hookDir, { recursive: true, force: true });

/** 动作库：推胸机 / 划船机 / 夹胸机是插销（按馆），卧推是杠铃（不按馆）。历史里的做法 gone 是删掉了的 */
const HOOK_DEFS = [
  { id: 'press', name: { cn: '推胸机', en: 'Press' }, variants: [{ id: 'narrow', name: '窄握' }, { id: 'left', name: '左' }, { id: 'right', name: '右' }] },
  { id: 'row', name: { cn: '划船机', en: 'Row' } },
  { id: 'fly', name: { cn: '夹胸机', en: 'Fly' } },
  { id: 'bench', name: { cn: '卧推', en: 'Bench' }, barbell: true },
].map(d => ({ category: 'STRENGTH', bodyPart: 'subChest', tags: [], variants: [], ...d }));
/** 工作台上是 bench、历史是 workouts（新的在前）的一套 hook。editing＝编辑旧训练；editingId 可以换成编辑组合的那种 id */
function hookRig({ workouts, bench, editing = false, editingId = bench.id }) {
  const slots = [];
  let at = 0;
  const rig = {
    bench,
    toasts: [],
    useState: init => {
      const i = at++;
      slots[i] ??= { v: typeof init === 'function' ? init() : init };
      return [slots[i].v, v => (slots[i].v = typeof v === 'function' ? v(slots[i].v) : v)];
    },
    useRef: init => (slots[at++] ??= { current: init }),
  };
  const defOf = name => HOOK_DEFS.find(d => d.name.cn === name);
  const setCurrentWorkout = v => (rig.bench = typeof v === 'function' ? v(rig.bench) : v);
  rig.ctx = {
    useExercisePrefs: {
      findExerciseDef: defOf, variantsOf: name => defOf(name)?.variants ?? [], resolveName: s => s, exerciseOverrides: {}, exerciseMetricConfigs: {},
      variantIdOf: e => e.variantId || undefined,
      liftKey: e => (e.variantId ? `${e.name}（${e.variantName ?? e.variantId}）` : e.name),
      getActiveMetrics: () => ['weight', 'reps'], signedLoadOf: () => false, mergeAliasOf: () => undefined, isDeletedName: () => false,
      seedMetricsIfUnset() {}, barOf: () => undefined,
      attrsOf: d => (d.barbell ? { equipment: 'tagBarbell', resistance: 'plates' } : { equipment: 'tagMachine', resistance: 'stack' }),
    },
    useUserSettingsContext: { unit: 'kg', lang: L.Language.CN, appPrefs: { gyms: {}, gymOverrides: {}, gymKinds: {}, gymTares: {}, gymRigs: {}, gymRigPick: {}, gymAddons: {}, gymAddonPick: {} } },
    useUiOverlay: { toast: m => rig.toasts.push(m), confirm: async () => true, confirmDelete: async () => true },
    useScheduleContext: { schedules: [] },
    useWorkoutContext: {
      workouts, get currentWorkout() { return rig.bench; }, setCurrentWorkout, whenHydrated: async () => {}, getLiveWorkbench: () => null,
      createNewWorkout: () => ({ id: 'copy', date: ago(0), startTime: ago(0), exercises: [] }), setDraftWorkoutId() {}, replaceWorkbench: setCurrentWorkout,
    },
  };
  /** 重新「渲染」一次再取 hook */
  const render = use => {
    globalThis.__hookRig = rig;
    at = 0;
    return use();
  };
  const mutations = () => render(() => HK.useWorkoutMutations({ setActiveTab() {}, getPreviousTab: () => 'dashboard', whenBooted: async () => {} }));
  if (editing) mutations().setEditingWorkoutId(editingId);
  return {
    get bench() { return rig.bench; },
    toasts: rig.toasts,
    mutations,
    add: (name, opts) => mutations().addExerciseToWorkout(defOf(name), opts),
    copy: async (id, gym) => (await mutations().handleCopyWorkoutToToday(id)).make(gym),
    gymTo: gym => render(HK.useGymSwitch).switchGym(rig.bench, editing ? 'edit' : 'live', gym),
  };
}
const hCard = (id, name, kgs, extra = {}) => ({ id, name, category: 'STRENGTH', sets: kgs.map((kg, i) => ({ id: `${id}_${i}`, weight: kg, reps: 10, plateUnit: 'kg' })), ...extra });
const hPast = (id, days, gym, exercises) => ({ id, date: ago(days), startTime: ago(days), finishedAt: ago(days), gym, exercises });
const hBench = (exercises, extra = {}) => ({ id: 'now', date: ago(0), startTime: ago(0), gym: 'A', exercises, ...extra });
const kgsOf = e => e.sets.map(s => s.weight);
const srcOf = e => [e.prefillFrom, e.prefillGym, e.prefillIds];
/** 没动过的底稿卡：按 kgs 铺、出处写 from 那一场 */
const hDraft = (id, name, kgs, from, extra = {}) => {
  const c = hCard(id, name, kgs, { ...(from ? { prefillFrom: from.date, prefillGym: from.gym, prefillIds: ['old'] } : {}), ...extra });
  return { ...c, sets: c.sets.map(s => ({ ...s, ghost: true, draftAuto: true, prefillRef: { kg: s.weight, unit: 'kg' } })) };
};

await tj('复制为今天 · 做法已删的卡回到标准：标准上一次有几张卡就都抄；来源排了两张的一一对应，不各铺全部组', async () => {
  // 防的错：只抄标准上一次的第一张卡，并过场 / 排了两行的那几组丢了
  const std = hPast('std', 5, 'A', [hCard('p1', '推胸机', [40, 45]), hCard('p2', '推胸机', [50])]);
  const gone = (id, kg) => hCard(id, '推胸机', [kg], { variantId: 'gone', variantName: '旧' });
  const one = hPast('one', 2, 'A', [gone('g1', 80)]);
  const two = hPast('two', 1, 'A', [gone('g2', 80), gone('g3', 85)]);
  const rig = hookRig({ workouts: [two, one, std], bench: hBench([]) });
  const [solo] = (await rig.copy('one', 'A')).exercises;
  assert.deepEqual([kgsOf(solo), srcOf(solo)], [[40, 45, 50], [std.date, 'A', ['p1', 'p2']]]);
  const pair = (await rig.copy('two', 'A')).exercises;
  assert.deepEqual(pair.map(kgsOf), [[40, 45], [50]]);
  assert.deepEqual(pair.map(e => e.prefillIds), [['p1'], ['p2']]);
});

await tj('底稿 · 各入口故意不同的地方：复制抄点的那场、换馆来源没变只取整、换做法留住做过的行、拖过热身线不借别区的数', async () => {
  // 防的错：把几处铺底稿合成一份时，把这些有意的差别一起抹平
  const newer = hPast('newer', 1, 'A', [hCard('n1', '推胸机', [70])]);
  const older = hPast('older', 9, 'A', [hCard('o1', '推胸机', [40, 45]), hCard('o2', '推胸机', [50])]);
  const inB = hPast('inB', 4, 'B', [hCard('b1', '推胸机', [60]), hCard('b2', '推胸机', [65]), hCard('b3', '卧推', [90])]);
  // 复制：照点的那一场、一张对一张，不是最近一次，也不合并
  const copied = (await hookRig({ workouts: [newer, inB, older], bench: hBench([]) }).copy('older', 'A')).exercises;
  assert.deepEqual(copied.map(e => [kgsOf(e), ...srcOf(e)]), [[[40, 45], older.date, 'A', ['o1']], [[50], older.date, 'A', ['o2']]]);
  // 复制：做法删了、标准也没练过，留着复制来的数，标「确认一下重量」
  const lone = hPast('lone', 2, 'A', [hCard('l1', '推胸机', [80], { variantId: 'gone' })]);
  const [kept] = (await hookRig({ workouts: [lone], bench: hBench([]) }).copy('lone', 'A')).exercises;
  assert.deepEqual([kgsOf(kept), kept.sets[0].checkWeight, kept.variantId, kept.prefillFrom], [[80], true, undefined, lone.date]);

  // 换馆：器械按新馆重挑、两张一一对应；真重量的不重挑；来源没变的只重新取整
  const swap = hookRig({
    workouts: [newer, inB, older],
    bench: hBench([hDraft('d1', '推胸机', [70], newer), hDraft('d2', '推胸机', [70], newer), hDraft('d3', '卧推', [100], newer)]),
  }).gymTo('B').exercises;
  assert.deepEqual(swap.map(e => [kgsOf(e), e.prefillFrom, e.prefillIds]), [[[60], inB.date, ['b1']], [[65], inB.date, ['b2']], [[100], newer.date, ['old']]]);
  const same = hookRig({ workouts: [inB], bench: hBench([hDraft('d1', '推胸机', [62], inB)]) }).gymTo('B').exercises[0];
  assert.deepEqual([kgsOf(same), same.sets[0].id, same.prefillIds], [[62], 'd1_0', ['old']], '同一场：行还是原来的行，不重抄成 60');
  // 换馆：做过一组的卡不重挑
  const begun = hDraft('d1', '推胸机', [70, 70], newer);
  delete begun.sets[0].ghost;
  assert.equal(hookRig({ workouts: [inB], bench: hBench([begun]) }).gymTo('B').exercises[0].prefillFrom, newer.date);

  // 换做法：做过的行留在原位，其余换成新做法同位置的那组，不接上多出来的
  const narrow = hPast('nar', 3, 'A', [hCard('v1', '推胸机', [20, 25, 30], { variantId: 'narrow' })]);
  const variant = (workouts, card, vid) => {
    const rig = hookRig({ workouts, bench: hBench([card]) });
    rig.mutations().switchExerciseVariant(card.id, vid);
    return rig.bench.exercises[0];
  };
  const mixed = variant([narrow], begun, 'narrow');
  assert.deepEqual([kgsOf(mixed), !!mixed.sets[0].ghost, srcOf(mixed)], [[70, 25], false, [narrow.date, 'A', ['v1']]]);
  // 新做法没练过、一组都没动：借这个动作最近一次的，标「确认一下重量」、不留「上次」参考
  const lent = variant([newer], hDraft('d1', '推胸机', [30], older), 'narrow');
  assert.deepEqual([kgsOf(lent), lent.sets[0].checkWeight, lent.sets[0].prefillRef, lent.prefillFrom], [[70], true, undefined, newer.date]);
  // 新做法没练过、已经做了一组：不借，剩下的留着，出处也不动
  const stay = variant([inB], begun, 'narrow');
  assert.deepEqual([kgsOf(stay), stay.sets[1].checkWeight, stay.prefillFrom], [[70, 70], true, newer.date]);

  // 拖过热身线：那个区没练过这个做法就是空行，不借正式组、也不借别的做法
  const drag = hookRig({
    workouts: [newer, hPast('w', 5, 'A', [hCard('w1', '推胸机', [15], { variantId: 'narrow', warm: true })])],
    bench: hBench([hDraft('h1', '划船机', [10], older, { warm: true }), hDraft('d1', '推胸机', [70], newer)]),
  });
  drag.mutations().moveCard(2, 0, false); // 位置条：划船机、分界线、推胸机
  const moved = drag.bench.exercises.find(e => e.id === 'd1');
  assert.deepEqual([moved.warm, kgsOf(moved), srcOf(moved)], [true, [0], [undefined, undefined, undefined]]);
});

await tj('底稿 · 每个入口都带全条件：同一个馆优先、热身只抄热身、改旧训练只看那天之前', async () => {
  // 防的错：哪个入口漏传一个条件（换做法、复制漏过热身，换馆漏过日期，复制漏过本馆）
  const at = (id, days, gym, kg, warmKg, v) =>
    hPast(id, days, gym, [hCard(`${id}w`, '推胸机', [warmKg], { warm: true, ...(v ? { variantId: v } : {}) }), hCard(`${id}m`, '推胸机', [kg], v ? { variantId: v } : {})]);
  const past = [at('later', 1, 'A', 95, 35), at('laterN', 1, 'A', 90, 30, 'narrow'), at('other', 5, 'B', 85, 25), at('otherN', 5, 'B', 80, 20, 'narrow'), at('mine', 8, 'A', 60, 15), at('mineN', 8, 'A', 55, 10, 'narrow')];
  const old = { id: 'edit', date: ago(3), startTime: ago(3), finishedAt: ago(3) };
  const rigOf = (exercises, gym = 'A') => hookRig({ workouts: past, bench: hBench(exercises, { ...old, gym }), editing: true });
  for (const warm of [false, true]) {
    const zone = warm ? { warm: true } : {};
    const draft = (extra = {}) => hDraft('d1', '推胸机', [1], null, { ...zone, ...extra });
    const added = rigOf([]);
    added.add('推胸机', { variantId: '', warm });
    assert.deepEqual(kgsOf(added.bench.exercises[0]), [warm ? 15 : 60], '加动作');
    const switched = rigOf([draft()]);
    switched.mutations().switchExerciseVariant('d1', 'narrow');
    assert.deepEqual(kgsOf(switched.bench.exercises[0]), [warm ? 10 : 55], '换做法');
    assert.deepEqual(kgsOf(rigOf([draft()], 'B').gymTo('A').exercises[0]), [warm ? 15 : 60], '换馆');
    const dragged = rigOf([hDraft('x', '划船机', [1], null, { warm: true }), hDraft('d1', '推胸机', [1], null, warm ? {} : { warm: true })]);
    dragged.mutations().moveCard(warm ? 2 : 1, warm ? 0 : 2, false);
    assert.deepEqual(kgsOf(dragged.bench.exercises.find(e => e.id === 'd1')), [warm ? 15 : 60], '拖过热身线');
    // 复制为今天：抄到今天，没有「那天之前」
    const src = hPast('src', 6, 'B', [hCard('s1', '推胸机', [77], { ...zone, variantId: 'gone' })]);
    const [c] = (await hookRig({ workouts: [at('b0', 0.5, 'B', 85, 25), ...past, src], bench: hBench([]) }).copy('src', 'A')).exercises;
    assert.deepEqual(kgsOf(c), [warm ? 35 : 95], '复制为今天');
  }
});

/** 点「组合」栏的一行：members 是 [名字, 做法]，做法不写＝不分做法 */
const addCombo = (rig, members) =>
  rig.mutations().addComboToWorkout({ key: 'x', name: '推', at: 0, members: members.map(([name, variantId]) => ({ name, ...(variantId === undefined ? {} : { variantId }) })) });
await tj('整组加入 · 每个成员都用组合里写明的做法，不看它排第几；没写做法的、做法已删的按上一次', async () => {
  // 防的错：只有第一个成员按组合里的做法建，其余的按各自上一次的 —— 「划船 ⇄ 窄握推胸」加进来是「划船 ⇄ 标准推胸」
  const past = [hPast('w1', 1, 'A', [hCard('p1', '推胸机', [70])]), hPast('w2', 5, 'A', [hCard('p2', '推胸机', [40], { variantId: 'narrow' })])];
  const rows = (...members) => {
    const rig = hookRig({ workouts: past, bench: hBench([]) });
    addCombo(rig, members);
    return rig.bench.exercises.map(e => [e.name, e.variantId ?? '', kgsOf(e)[0]]);
  };
  assert.deepEqual(rows(['划船机'], ['推胸机', 'narrow']), [['划船机', '', 0], ['推胸机', 'narrow', 40]]);
  assert.deepEqual(rows(['推胸机', 'narrow'], ['划船机']), [['推胸机', 'narrow', 40], ['划船机', '', 0]]);
  assert.deepEqual(rows(['划船机'], ['推胸机']), [['划船机', '', 0], ['推胸机', '', 70]]);
  assert.deepEqual(rows(['划船机'], ['推胸机', 'gone']), [['划船机', '', 0], ['推胸机', '', 70]]);
});
await tj('整组加入 · 成员本场都有时并现成的单卡、不多建一张；热身卡和别的组里的不并，再点一次是再加一整组', async () => {
  // 防的错：每个成员本场都有过，就拿第一个成员当「自己」再建一张，单卡留在外面、组里多一张重复的
  const rigOf = (exercises, extra) => hookRig({ workouts: [], bench: hBench(exercises), ...extra });
  const shape = rig => {
    const gids = [...new Set(rig.bench.exercises.map(e => e.altGroup).filter(Boolean))];
    return rig.bench.exercises.map(e => `${e.id.startsWith('exercise_') ? '新' : e.id}${e.warm ? '*' : ''}${e.altGroup ? gids.indexOf(e.altGroup) + 1 : ''}`).join(' ');
  };
  const pair = [['推胸机'], ['划船机']];
  const press = hDraft('p', '推胸机', [40]), row = hDraft('r', '划船机', [30]), other = hDraft('x', '卧推', [60]);
  const both = rigOf([row, other, press]);
  assert.ok(addCombo(both, pair));
  assert.equal(shape(both), 'p1 r1 x', '照组合里的先后，整组落在最靠前那张的位置');
  assert.deepEqual(both.bench.exercises.map(e => e.altName), ['推', '推', undefined]);
  addCombo(both, pair);
  assert.equal(shape(both), 'p1 r1 x 新2 新2', '再点一次');
  const one = rigOf([press, other]);
  addCombo(one, pair);
  assert.equal(shape(one), 'p1 新1 x');
  // 一个只在热身区、一个是单卡：热身的留在热身区，另建一张；单卡并进来
  const warm = rigOf([{ ...row, warm: true }, press]);
  addCombo(warm, pair);
  assert.equal(shape(warm), 'r* p1 新1');
  // 左右分记：同名成员按做法认
  const left = rigOf([hDraft('l', '推胸机', [20], null, { variantId: 'left' })]);
  addCombo(left, [['推胸机', 'left'], ['推胸机', 'right']]);
  assert.equal(shape(left), 'l1 新1');
  assert.deepEqual(left.bench.exercises.map(e => e.variantId), ['left', 'right']);
  // 上一次练的是标准，也建出「左 ⇄ 右」、各抄各的数，不是「标准 ⇄ 右」（审查 C103）
  const sides = hookRig({
    workouts: [hPast('s', 1, 'A', [hCard('s0', '推胸机', [90])]), hPast('lr', 5, 'A', [hCard('sl', '推胸机', [15], { variantId: 'left' }), hCard('sr', '推胸机', [20], { variantId: 'right' })])],
    bench: hBench([]),
  });
  addCombo(sides, [['推胸机', 'left'], ['推胸机', 'right']]);
  assert.deepEqual(sides.bench.exercises.map(e => [e.variantId, ...kgsOf(e)]), [['left', 15], ['right', 20]]);
  // 不同名的组：本场那张换了做法也认名字并进来
  const other2 = rigOf([hDraft('n', '推胸机', [20], null, { variantId: 'narrow' })]);
  addCombo(other2, [['推胸机', ''], ['划船机', '']]);
  assert.equal(shape(other2), 'n1 新1');
  // 编辑旧训练：加进组的都算做过的
  const edit = rigOf([press, row], { editing: true });
  addCombo(edit, pair);
  assert.deepEqual([shape(edit), edit.bench.exercises.some(e => e.sets.some(s => s.ghost))], ['p1 r1', false]);
  // 编辑动作组合：整台就是这个组合，已有的不动、缺的补上，不另成组；加完超过上限一张都不加
  const template = rigOf([press], { editing: true, editingId: L.PB.planBenchId({ id: 't1', status: 'template' }) });
  addCombo(template, pair);
  assert.equal(shape(template), 'p 新');
  const crowd = Array.from({ length: 15 }, (_, i) => hDraft(`c${i}`, '卧推', [60]));
  const full = rigOf(crowd, { editing: true, editingId: L.PB.planBenchId({ id: 't1', status: 'template' }) });
  assert.equal(addCombo(full, pair), '');
  assert.deepEqual([full.bench.exercises.length, full.toasts.length], [15, 1]);
});

console.log(`\nlogic-check: ${n} passed`);
