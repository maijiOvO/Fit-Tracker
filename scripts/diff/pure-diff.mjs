// 纯函数对照：两棵树各用 esbuild 打成一个包，同一批输入（固定种子生成）喂两边，深比较输出。
// 用法：node scripts/diff/pure-diff.mjs <treeA> <treeB> [--seed N] [--per 8] [--out dir]
//
// 两类探针：
//  1. 随机喂参数：对每个导出函数读 fn.toString() 的形参名，按名字挑输入池，采样若干组实参调用。
//     实参按 A 的签名配，B 的签名变了就按形参名对上再喂。允许抛错，但一次都没跑出结果的函数会列出来。
//  2. 定向探针：取整 / 工作台 / 合并 / 纪录 / 力量史 / 导入导出 / 存盘等，用构造好的真实形状输入，联网版和单机版各跑一遍。
//     任一边要了没有导出的函数、两边都抛错、或者 need() 说该有内容的结果是空的，这条探针就什么也没比到 —— 判失败，得先改探针。
// 时间、随机数、定时器都钉死；services/db.ts 是真的，下面垫内存 IndexedDB。localStorage 和库每个探针前重置，跑完的内容也当输出比。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { memIndexedDB } from '../memIndexedDB.mjs';
import { requireFromRoot, parseArgs, tree, outDir } from './_paths.mjs';

const { pos: [treeA, treeB], opts } = parseArgs(process.argv.slice(2), {
  positional: 2, usage: 'usage: node scripts/diff/pure-diff.mjs <treeA> <treeB> [--seed N] [--per 8] [--out dir]',
  flags: { seed: '20261026', per: '8', out: '' },
});
const SEED = Number(opts.seed);
const PER = Number(opts.per);
const OUT = outDir('pure', opts.out);
fs.mkdirSync(OUT, { recursive: true });

// 形参名没有合适的池时，随机实参可能把某个循环喂成停不下来：限住内存在子进程里跑，爆了说得出停在哪个函数
const AT = path.join(OUT, 'pure-at.txt');
const HEAP = '--max-old-space-size=1500';
if (!process.execArgv.includes(HEAP)) {
  fs.writeFileSync(AT, '打包');
  const { status } = spawnSync(process.execPath, [HEAP, ...process.argv.slice(1)], { stdio: 'inherit' });
  if (status !== 0 && fs.readFileSync(AT, 'utf8') !== '跑完') console.log(`✗ 没跑完（退出码 ${status}），停在 ${fs.readFileSync(AT, 'utf8')}：内存爆掉多半是形参池缺了它要的那种值`);
  process.exit(status ?? 1);
}

// ───────────────────────── 1. 打包 ─────────────────────────
// 不碰 DOM / 原生的模块都收。某棵树里没有的文件当成空模块：导出算「没有了」，点名要它的定向探针会判失败
const MODULES = {
  W: 'src/utils/workbench.ts', L: 'src/utils/loadable.ts', P: 'src/utils/plates.ts', LD: 'src/utils/liftDisplay.ts',
  LH: 'src/utils/liftHistory.ts', F: 'src/utils/format.ts', D: 'src/utils/dateUtils.ts', EC: 'src/utils/exerciseConfig.ts',
  LO: 'src/utils/load.ts', G: 'src/utils/gyms.ts', HM: 'src/utils/heatmapDays.ts', NI: 'src/utils/nameIndex.ts',
  PR: 'src/utils/prRecords.ts', PD: 'src/utils/prDetect.ts', PF: 'src/utils/prefillSource.ts',
  EA: 'src/utils/exerciseAttrs.ts', EO: 'src/utils/exerciseOverride.ts', ES: 'src/utils/exerciseSearch.ts', SF: 'src/utils/scrubFeel.ts',
  WS: 'src/utils/weightSummary.ts', CT: 'src/utils/cableTagMigration.ts', AC: 'src/utils/altCombos.ts', LI: 'src/utils/liftIdentity.ts',
  SW: 'src/utils/setWrite.ts', SV: 'src/utils/setValues.ts', SS: 'src/utils/setStep.ts', SM: 'src/utils/sessionMerge.ts',
  SD: 'src/utils/sessionDate.ts', DU: 'src/utils/sessionDuration.ts', EM: 'src/utils/exerciseMerge.ts', EL: 'src/utils/equipmentLib.ts',
  GP: 'src/utils/goalProgress.ts', BS: 'src/utils/bodySeries.ts', PB: 'src/utils/planBench.ts', PLD: 'src/utils/planDrafts.ts',
  ML: 'src/utils/measurementLog.ts', MD: 'src/utils/metricDefaults.ts', WR: 'src/utils/warmRegionMigration.ts', TR: 'src/utils/tagRename.ts',
  PG: 'src/utils/partGroup.ts', CF: 'src/utils/cardFold.ts', PT: 'src/utils/pinchTrack.ts', CM: 'src/utils/cardMenu.ts', CW: 'src/utils/chartWindow.ts',
  RT: 'src/utils/reorderTrail.ts', RW: 'src/utils/resetWord.ts', SCF: 'src/utils/scheduleFocus.ts', TF: 'src/utils/timelineFocus.ts',
  TP: 'src/utils/tap.ts', KG: 'src/utils/keyboardGuess.ts', HA: 'src/utils/hash.ts',
  AP: 'services/appPrefs.ts', AE: 'services/appEnv.ts', AS: 'services/appStorage.ts', FR: 'services/fitlogRemote.ts',
  RS: 'services/fitlogRemoteSync.ts', FT: 'services/fitlogTombstones.ts', FB: 'services/fitlogBackup.ts', AB: 'services/fitlogAutoBackup.ts',
  CE: 'services/fitlogCsvExport.ts', CI: 'services/fitlogCsvImport.ts', GR: 'services/gymRename.ts', MDEL: 'services/metricDelete.ts',
  SWR: 'services/sessionWrite.ts', WP: 'services/workbenchPersist.ts', FM: 'services/finishMarks.ts', LC: 'services/localCensus.ts',
  UJ: 'services/undoJournal.ts', DB: 'services/db.ts',
  LR: 'src/hooks/useLoadRounder.ts', LK: 'src/hooks/useLoadKind.ts', GS: 'src/hooks/useGymSwitch.ts',
  CX: 'src/constants/exercises.ts', CO: 'src/constants/index.ts',
};
/** 要真网络 / 真 DOM，或会改掉模块里记着的环境：不随机喂 */
const NO_FUZZ = new Set([
  'AE.setDataEnv', 'RS.switchDataEnv', 'TP.installTapLog', 'DB.db', 'DB.FitLogDB', 'UJ.undoJournal',
  'RS.pullAndMergeFitlogRemoteDetailed', 'RS.pushFitlogRemoteSnapshot',
  'FR.fetchRemoteSnapshot', 'FR.fetchRemoteSnapshotResult', 'FR.putRemoteSnapshot',
]);

/** 单机版的重置 / 恢复语义和联网版不一样：也打一份，只跑定向探针 */
const VARIANTS = { '': {}, 'solo/': { VITE_FITLOG_SOLO: 'true' } };

async function bundle(treeDir, tag, env) {
  const { build } = requireFromRoot('esbuild'); // vite 自带的那份
  const out = path.join(OUT, `bundle-${tag}.mjs`);
  const has = Object.entries(MODULES).filter(([, f]) => fs.existsSync(path.join(treeDir, f)));
  // 用 CommonJS + Proxy 给导出：两棵树从 context / react 里各 import 什么名字都打得过
  const anyExport = expr => `module.exports = Object.create(new Proxy({}, { get: (_, k) => (k === '__esModule' ? true : ${expr}) }));`;
  const stub = (name, contents) => [name, contents];
  const STUBS = [
    // 探针把 context 的值放在 globalThis.__ctx 里，hook 就当普通函数跑
    [/contexts\//, ...stub('ctx', anyExport(`() => { const v = globalThis.__ctx?.[String(k)]; if (!v) throw new Error('context used: ' + String(k)); return v(); }`))],
    [/^react$/, ...stub('react', anyExport(`k === 'useCallback' ? f => f : k === 'useMemo' ? f => f() : undefined`))],
    [/^@capacitor\//, ...stub('cap', `export const Capacitor = { isNativePlatform: () => false, getPlatform: () => 'web' };
      export const registerPlugin = () => new Proxy({}, { get: () => () => { throw new Error('native plugin used'); } });
      export const Filesystem = {}; export const Share = {}; export const App = {}; export const Directory = {}; export const Encoding = {};`)],
  ];
  await build({
    stdin: { contents: has.map(([ns, f]) => `export * as ${ns} from './${f}';`).join('\n'), resolveDir: treeDir, loader: 'ts' },
    bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error',
    define: { 'import.meta.env': JSON.stringify(env) },
    plugins: [{
      name: 'stubs',
      setup(b) {
        for (const [filter] of STUBS) b.onResolve({ filter }, () => ({ path: STUBS.find(s => s[0] === filter)[1], namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: STUBS.find(s => s[1] === a.path)[2], loader: 'js' }));
      },
    }],
  });
  const mod = await import(pathToFileURL(out).href);
  return Object.fromEntries(Object.keys(MODULES).map(ns => [ns, mod[ns] ?? {}]));
}

// ───────────────────────── 2. 钉死环境 ─────────────────────────
const FIXED_NOW = Date.UTC(2026, 9, 26, 15, 30, 0); // 2026-10-26 15:30:00Z
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...a) { if (a.length === 0) super(FIXED_NOW); else super(...a); }
  static now() { return FIXED_NOW; }
}
globalThis.Date = FixedDate;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
let rnd = mulberry32(SEED);
Math.random = () => rnd();

const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
  key: i => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
const idb = memIndexedDB();
globalThis.indexedDB = idb.indexedDB;
globalThis.window = globalThis;
globalThis.dispatchEvent = () => true;
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
Object.defineProperty(globalThis, 'navigator', { value: { vibrate: () => true, language: 'zh-CN' }, configurable: true });
globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
globalThis.fetch = async () => { throw new Error('network used'); };
// 定时器不响：去抖的保存不该落到后面探针的头上。真要等定时器的探针会让 node 以「顶层 await 没等到」非 0 退出，不会悄悄过
globalThis.setTimeout = globalThis.setInterval = () => 0;
// 产品自己兜住再打印的错（写库失败、坏数据）：喂坏参数时成百上千条，结果里已经比到了
console.error = console.warn = console.info = () => {};

// ───────────────────────── 3. 夹具（纯数据，两边同一份） ─────────────────────────
const CN_NAMES = ['杠铃平板卧推', '哑铃平板卧推', '深蹲', '硬拉', '加重引体向上', '高位下拉', '器械推胸', '壶铃摇摆', 'E2E自建甲', '悍马卧推'];
const GYMS = [undefined, 'A馆', 'B馆', ' a馆 '];
const UNITS = ['kg', 'lbs'];
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const maybe = (p, v) => (rnd() < p ? v : undefined);
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const iso = (daysAgo, h = 18, m = 5) => new RealDate(FIXED_NOW - daysAgo * 86400000 + ((h - 15) * 60 + m) * 60000).toISOString();

function genSet(i, opts = {}) {
  const w = pick([0, 2.5, 20, 40, 60, 62.5, 80, 100, 102.06, 135 / 2.20462, 185 / 2.20462, 225 / 2.20462, -20, -30, 12.5]);
  return strip({
    id: `s${i}`, weight: w, reps: pick([0, 1, 3, 5, 8, 10, 12, 20]),
    plateUnit: maybe(0.5, pick(UNITS)), ghost: maybe(opts.ghostP ?? 0.2, true), seq: maybe(0.3, FIXED_NOW - i * 1000),
    bodyweightMode: maybe(0.2, pick(['normal', 'weighted', 'assisted'])), duration: maybe(0.15, pick([30, 60, 90])),
    prefillRef: maybe(0.2, { kg: w, unit: pick(UNITS), plan: maybe(0.3, true) }), draftAuto: maybe(0.2, true),
    touched: maybe(0.2, { weight: true }),
    subSets: maybe(0.2, [strip({ id: `s${i}_d1`, weight: Math.max(0, w - 10), reps: 8, ghost: maybe(0.3, true) })]),
  });
}
function genExercise(i, opts = {}) {
  const n = opts.nSets ?? 1 + Math.floor(rnd() * 4);
  return strip({
    id: `ex${i}`, name: opts.name ?? pick(CN_NAMES), category: 'STRENGTH',
    sets: Array.from({ length: n }, (_, k) => genSet(i * 10 + k, opts)),
    variantId: maybe(0.2, 'v1'), altGroup: maybe(0.2, 'alt_x'), exerciseTime: maybe(0.5, iso(opts.daysAgo ?? 1)),
    tags: maybe(0.3, [pick(['tagBarbell', 'tagDumbbell', 'tagMachine', 'tagCable', 'tagBodyweight'])]), warm: maybe(0.15, true),
  });
}
function genWorkout(i, opts = {}) {
  const d = opts.daysAgo ?? i * 2;
  const t = iso(d);
  return strip({
    id: `w${i}`, userId: pick(['u_solo', 'u_solo', 'u_guest']), date: t, title: `训练 ${i}`,
    status: opts.status ?? pick(['completed', 'completed', 'completed', 'draft']), finishedAt: maybe(0.9, t), updatedAt: t,
    gym: maybe(0.6, pick(GYMS.filter(Boolean))),
    exercises: Array.from({ length: 1 + Math.floor(rnd() * 3) }, (_, k) => genExercise(i * 10 + k, { daysAgo: d })),
  });
}
const WORKOUTS = Array.from({ length: 24 }, (_, i) => genWorkout(i));
const SESSION = genWorkout(99, { daysAgo: 0, status: 'completed' });
const EXS = Array.from({ length: 5 }, (_, i) => genExercise(i, { ghostP: 0.4 }));
const EXS_ALT = EXS.map((e, i) => (i < 2 ? { ...e, altGroup: 'alt_q' } : e));
const SETS = EXS.flatMap(e => e.sets);
const ROWS = EXS.flatMap(e => e.sets.map(s => ({ exId: e.id, setId: s.id })));
const DEF_C = { id: '1779000000000', name: { cn: 'E2E自建甲', en: 'E2E自建甲' }, bodyPart: 'subChest', tags: [], category: 'STRENGTH' };
const DEF_D = { id: '1779000000001', name: { cn: '悍马卧推', en: 'Hammer Press' }, bodyPart: 'subChest', tags: ['tagMachine'], category: 'STRENGTH', regions: ['subChest'] };
const GYM_KG = { plateUnit: 'kg', plates: [25, 20, 15, 10, 5, 2.5, 1.25], cable: { v: 5, u: 'kg' }, machine: { v: 5, u: 'kg', s: 7.5 }, dumbbell: { v: 2.5, u: 'kg' }, kettlebell: { v: 4, u: 'kg' }, fixedBar: { v: 2.5, u: 'kg' } };
const GYM_LB = { plateUnit: 'lbs', plates: [45, 35, 25, 10, 5, 2.5], cable: { v: 10, u: 'lbs', s: 12.5 }, machine: { v: 10, u: 'lbs' }, dumbbell: { v: 5, u: 'lbs' }, kettlebell: { v: 8, u: 'lbs' }, fixedBar: { v: 5, u: 'lbs' } };
/** kg 片子、器械却是 lb 的馆 */
const GYM_MIX = { ...GYM_KG, cable: { v: 10, u: 'lbs' }, machine: { v: 10, u: 'lbs' }, dumbbell: { v: 5, u: 'lbs' } };
const APP_PREFS = { gyms: { 'A馆': GYM_KG, 'B馆': GYM_LB }, gymKinds: { 'A馆|hammer': 'pin' }, gymNotes: {}, gymTares: {}, weekStart: 'mon', featured: ['sq_barbell|'] };
const PREFS = (ts) => ({
  customTags: [{ id: 'ct1', name: '器械甲', category: 'equipment' }], customExercises: [DEF_C, DEF_D],
  exerciseNotes: { 深蹲: '注意呼吸' }, starredExercises: { 深蹲: ts, 硬拉: ts - 1 },
  exerciseMetricConfigs: { 深蹲: ['weight', 'reps'] }, tagRenameOverrides: {}, exerciseOverrides: { sq_barbell: { name: { cn: '深蹲', en: 'Squat' } } },
  starredLastUpdateMs: ts, metricsLastUpdateMs: ts, prefsLastUpdateMs: ts, lang: 'cn', unit: 'kg', appPrefs: APP_PREFS, appPrefsUpdatedMs: ts,
});
const SNAP = (ts, ws, extra = {}) => ({ schemaVersion: 2, clientExportedAt: new RealDate(ts).toISOString(), workouts: ws, goals: [], weightLogs: [{ id: 'wl1', date: iso(3), weight: 70 }], customMetrics: [], prs: [], scheduledWorkouts: [], prefs: PREFS(ts), ...extra });
const LOCAL = SNAP(FIXED_NOW - 1000, WORKOUTS.slice(0, 16), { tombstones: { workouts: ['w20'] } });
const REMOTE = SNAP(FIXED_NOW - 5000, WORKOUTS.slice(8).map(w => (w.id === 'w10' ? { ...w, title: '远端改过', updatedAt: iso(0) } : w)), { tombstones: { workouts: ['w3'], goals: ['g1'] } });
const STRONG = `Date;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;Distance;Seconds;Notes;Workout Notes;RPE
2024-03-14 18:05:12;Push;1h 5m;Bench Press (Barbell);W;135;10;0;0;;;
2024-03-14 18:05:12;Push;1h 5m;Bench Press (Barbell);1;225;5;0;0;;;8
2024-03-14 18:05:12;Push;1h 5m;Bench Press (Barbell);D;185;8;0;0;;;
2024-03-14 18:05:12;Push;1h 5m;Bench Press (Barbell);Rest Timer;0;0;0;90;;;
2024-03-16 09:00:00;Legs;45m;Squat (Barbell);1;315;3;0;0;;;
2024-03-16 09:00:00;Legs;45m;Strong Only Machine;F;50;12;0;0;;;
2024-03-18 09:00:00;Push;45m;Bench Press (Barbell);1;200;5;0;0;;;
2024-03-18 09:00:00;Push;45m;Bench Press (Barbell);W;135;10;0;0;;;
2024-03-18 09:00:00;Push;45m;Bench Press (Barbell);D;95;12;0;0;;;
2024-03-18 09:00:00;Push;45m;Bench Press (Barbell);2;9999;5;0;0;;;
2024-03-18 09:00:00;Push;45m;Running (Treadmill);1;0;0;5000;1500;;;
`;
const HEVY = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"
"Upper","18 Oct 2025, 08:47","18 Oct 2025, 09:50","","Bench Press (Barbell)","","",0,"normal",185,5,,,
"Upper","18 Oct 2025, 08:47","18 Oct 2025, 09:50","","Squat (Barbell)","","",0,"warmup",135,8,,,
"Arms","20 Oct 2025, 08:47","20 Oct 2025, 09:50","","Bicep Curl (Dumbbell)","0","",0,"normal",30,12,,,
"Arms","20 Oct 2025, 08:47","20 Oct 2025, 09:50","","Triceps Pushdown","0","",0,"normal",60,12,,,
"Arms","20 Oct 2025, 08:47","20 Oct 2025, 09:50","","Treadmill","","",0,"normal",,,2,1200,
`;
const BACKUP_V2 = JSON.stringify({ app: 'fitlog', formatVersion: 2, exportedAt: iso(1), snapshot: LOCAL });
const BACKUP_LEGACY = JSON.stringify({ app: 'fitlog', exportDate: iso(10), data: { workouts: WORKOUTS.slice(0, 3), weightLogs: [] }, settings: { unit: 'lbs' } });
const LIFT_NAMES = [...CN_NAMES, '罗马尼亚硬拉', '双杠臂屈伸'];
const KINDS = ['plates', 'loaded', 'pin', 'pair', 'bell', 'fixed', 'signed', 'plain'];
const INFO = (kind, extra = {}) => ({ kind, stack: pick(['cable', 'machine']), libKind: kind, defId: 'hammer', variantId: maybe(0.3, 'v1'), ...extra });
const CTX_KG = { unit: 'kg', plates: GYM_KG.plates, bar: 20, inc: 2.5 };
const CTX_LB = { unit: 'lbs', plates: GYM_LB.plates, bar: 45, inc: 5, start: 12.5 };
const CTX_ONE = { ...CTX_KG, oneSide: true };
const NUMS = [0, 1, 2.5, 7.5, 12.5, 20, 22.68, 40, 61.23, 62.5, 100, 102.06, 135, 185, 1000, -20, -2.5, 0.4, 1e6, NaN];
const SMALL = [0, 1, 2, 3, 5, 8, 10, 12, 15, 30, 60, 3599, 3600, 7261];
const STRS = ['', '卧推', 'wotui', 'wt', 'bench', 'Bench Press (Barbell)', '杠铃平板卧推', 'E2E自建甲', '  深蹲 ', 'pull up', 'rdl', '悍马卧推'];
const METRICS = ['weight', 'reps', 'duration', 'distance', 'speed', 'score', 'time', 'e1rm', 'volume'];
const TOKENS = STRS.map(s => s.toLowerCase().split(/\s+/).filter(Boolean));
/** 日期给真实形状：热力图从今天往回铺格子，喂进不是日期的字会一直铺下去 */
const DAYS = [...new Set(WORKOUTS.map(w => w.date.slice(0, 10)))].sort().map((date, i) => ({ date, sets: (i * 7) % 31, sessions: 1 + (i % 2) }));
const OVERRIDES = {
  sq_barbell: { name: { cn: '深蹲', en: 'Squat' }, variants: [{ id: 'v1', name: '宽握', regions: ['subQuad'] }], removedVariants: ['eq_machine'], deletedVariants: [{ id: 'v9', name: '旧做法' }] },
  [DEF_C.id]: { mergedInto: DEF_D.id },
};
const TAGS = [
  { id: 'tagBarbell', name: '杠铃', category: 'equipment' }, { id: 'tagDumbbell', name: '哑铃', category: 'equipment' }, { id: 'tagMachine', name: '器械', category: 'equipment' },
  { id: 'tagCable', name: '绳索', category: 'equipment' }, { id: 'tagKettlebell', name: '壶铃', category: 'equipment' }, { id: 'tagBodyweight', name: '自重', category: 'equipment' },
  { id: 'ct1', name: '器械甲', category: 'equipment', resistance: 'stack' }, { id: 'ct2', name: '宽把', category: 'attachment' },
];
const LIB = { customs: [DEF_C, DEF_D], overrides: OVERRIDES };
const PLANS = [
  { id: 'plan1', userId: 'u_solo', date: '2026-10-26', title: '推日', gym: 'A馆', status: 'completed', linkedWorkoutId: 'w1', bodyParts: ['subChest'], createdAt: iso(9), updatedAt: iso(2), exercises: [{ id: 'r1', name: '杠铃平板卧推', category: 'STRENGTH', targetSets: 3, targetReps: 5, targetWeight: 100 }] },
  { id: 'tpl1', userId: 'u_solo', date: '', title: '胸背超级组', gym: 'B馆', status: 'template', bodyParts: [], createdAt: iso(20), updatedAt: iso(20), exercises: [{ id: 'r2', name: '杠铃平板卧推', category: 'STRENGTH', altGroup: 'g1', altName: '胸背' }, { id: 'r3', name: '高位下拉', category: 'STRENGTH', altGroup: 'g1', altName: '胸背', sets: [{ id: 'x', weight: 40, reps: 10 }] }] },
];
const MEASURES = [
  ...[[60, 80], [30, 79.5], [7, 78], [1, 77.2]].map(([d, value], i) => ({ id: `m${i}`, userId: 'u_solo', name: '腰围', unit: 'cm', value, date: iso(d), updatedAt: iso(d) })),
  { id: 'm9', userId: 'u_solo', name: 'Waist', unit: 'in', value: 31, date: iso(3), updatedAt: iso(3) },
];
const WEIGHTS = [40, 30, 12, 5, 3, 0].map((d, i) => ({ id: `e${i}`, userId: 'u_solo', date: iso(d), weight: 72 - i * 0.4 }));
const goal = (id, d, extra) => ({ id, userId: 'u_solo', title: '', unit: 'kg', startDate: iso(40), createdAt: iso(d), updatedAt: iso(d), ...extra });
const GOALS = [
  goal('g1', 40, { type: 'strength', title: '深蹲 160', targetValue: 160, lift: 'sq_barbell|', metric: 'weight' }),
  goal('g2', 39, { type: 'weight', targetValue: 68 }),
  goal('g3', 38, { type: 'frequency', title: '一周三练', targetValue: 3, unit: '次' }),
  goal('g4', 37, { type: 'measure', targetValue: 75, unit: 'cm', measure: { name: '腰围', unit: 'cm' } }),
];
const COMBOS = {
  a: { members: [{ name: '杠铃平板卧推' }, { name: '高位下拉' }], at: FIXED_NOW - 5e6, name: '胸背' },
  b: { members: [{ name: '硬拉' }, { name: '加重引体向上' }], at: FIXED_NOW - 9e6, gone: true },
};
const POINTS = WEIGHTS.map(w => ({ id: w.id, ts: +new RealDate(w.date), val: w.weight }));
/** 自动备份文件夹：同一天两份、同一分钟两份、14 天内外、同月两份、满 12 个月前后、0 字节、另一个数据环境、用户自己放的 */
const BACKUP_FILES = [
  ['fitlog-backup-2026-10-26-0930.json'], ['fitlog-backup-2026-10-26-1130.json'], ['fitlog-backup-2026-10-26-1200.json', 0], ['fitlog-backup-2026-10-20-1000.json'], ['fitlog-backup-2026-10-20-1000 (1).json'],
  ['fitlog-backup-2026-10-15-1000.json'], ['fitlog-backup-2026-10-10-1000.json'], ['fitlog-backup-2026-10-04-1000.json'], ['fitlog-backup-2026-08-02-1000.json'], ['fitlog-backup-2026-08-20-1000.json'], ['fitlog-backup-2025-11-03-1000.json'],
  ['fitlog-backup-2025-10-03-1000.json'], ['fitlog-backup-2024-01-05-1000.json'], ['fitlog-dev-backup-2026-10-25-0800.json'], ['fitlog-dev-backup-2026-10-25-0930.json'], ['fitlog-dev-backup-2026-08-20-1000.json'], ['mine.json'],
].map(([name, size = 900], i) => ({ name, uri: `u${i}`, size, modified: FIXED_NOW - i * 864e5 }));
const PRSETS = [[60, 8, 'A馆', 5], [100, 5, 'A馆', 4], [102.5, 3, 'B馆', 3], [100, 6, 'A馆', 2], [80, 12, '', 1]].map(([kg, reps, gym, d]) => ({ kg, reps, sec: 0, km: 0, kmh: 0, gym, at: FIXED_NOW - d * 864e5 }));
const nameOf = n => String(n ?? '').trim();

// 形参名 → 输入池。同一个名字在不同函数里意思不同的混着放：喂错的那次抛错就是了
const POOLS = {
  exs: [EXS, EXS_ALT, [], SESSION.exercises], exercises: [EXS, []], members: [EXS_ALT.slice(0, 2)],
  ex: [...EXS, SESSION.exercises[0]], exercise: [...EXS], e: [...EXS],
  sets: [SETS, [], EXS[0].sets], current: [SETS.slice(0, 3)], s: [...SETS, ...STRS], set: [...SETS], parent: [undefined, ...SETS.slice(0, 2)],
  workouts: [WORKOUTS, [], WORKOUTS.slice(0, 3)], session: [SESSION, ...WORKOUTS.slice(0, 2)], w: [...WORKOUTS.slice(0, 4), ...NUMS], workout: [...WORKOUTS.slice(0, 3)],
  unit: UNITS, u: UNITS, du: UNITS, plateUnit: UNITS, display: UNITS, targetUnit: UNITS, sourceUnit: UNITS, fallback: UNITS, fallbackUnit: UNITS,
  kg: NUMS, kgSigned: NUMS, v: NUMS, val: NUMS, side: NUMS, total: NUMS, cur: NUMS, d: [...NUMS, new RealDate(FIXED_NOW), new RealDate(iso(40))], n: SMALL, reps: SMALL, weight: NUMS, bar: [20, 45, 0, 10, 15],
  seconds: SMALL, totalSeconds: SMALL, sec: SMALL, h: SMALL, m: SMALL, mult: [1, 2, 5], dir: [1, -1], inc: [2.5, 5, 1, 0.5], step: [2.5, 5], tol: [0.01, 0.5],
  gym: GYMS, lang: ['cn', 'en'], isCn: [true, false], signed: [true, false], signedByDef: [true, false], bool: [true, false], scoped: [true, false],
  r: ROWS, rule: ['weight', 'e1rm', 'reps', 'volume'], kind: KINDS, metric: METRICS, metricName: METRICS, metricCount: [1, 2, 3, 4], firstCol: [36, 48],
  ctx: [CTX_KG, CTX_LB, CTX_ONE], info: KINDS.map(k => INFO(k)), tokens: TOKENS, query: STRS, text: [...STRS, STRONG, HEVY], name: STRS, needle: STRS, hay: STRS, nameCn: STRS, nameEn: STRS, tagNames: [[], ['杠铃', '胸']],
  stored: STRS, id: STRS, tid: STRS, tag: ['tagBarbell', 'tagOutdoor', 'ct1', 'subChest', 'x'], equipment: ['tagBarbell', 'tagDumbbell', 'tagMachine', 'tagCable', 'tagBodyweight', 'tagBand', 'ct1', ''], tags: [[], ['tagBarbell'], ['tagMachine', 'tagCable'], undefined], defId: ['sq_barbell', 'hammer', undefined],
  date: [new RealDate(FIXED_NOW), new RealDate(iso(40)), new RealDate(iso(0, 3))], date1: [new RealDate(FIXED_NOW)], date2: [new RealDate(FIXED_NOW), new RealDate(iso(1))], time: [iso(1), '', 'garbage'], ts: [FIXED_NOW, FIXED_NOW - 86400000 * 40, 0], month: [0, 1, 9, 11], year: [2024, 2026],
  own: [undefined, ['subChest']], target: ['subChest', 'subBack'], layer: [undefined, { equipment: 'tagMachine' }],
  p: [PREFS(FIXED_NOW), {}, ...NUMS.slice(0, 4)], localLs: [PREFS(FIXED_NOW), PREFS(FIXED_NOW - 9e5)], next: [LOCAL], before: [REMOTE, iso(2), undefined],
  profile: [GYM_KG, GYM_LB], c: [GYM_KG.cable, GYM_LB.machine, ...NUMS.slice(0, 6)], plates: [GYM_KG.plates, GYM_LB.plates, []], disabled: [[], [25]], over: [undefined, { name: { cn: '深蹲', en: 'Squat' } }, { variants: [{ id: 'v1', name: { cn: '宽握', en: 'Wide' } }] }],
  builtins: [[DEF_D]], customExercises: [[DEF_C, DEF_D], []], exerciseOverrides: [{}, { [DEF_C.id]: { mergedInto: DEF_D.id } }], names: [['深蹲', '哑铃卧推', '加重引体向上'], []], stamps: [[]], kgToLbs: [2.20462],
  parsed: [], t: [{ x0: 0, c0: 0, x: 0, acc: 0, engaged: false }, { x0: 0, c0: 0, x: 30, acc: 3, engaged: true }], px: [10, 14, 7], engagePx: [20], along: NUMS.slice(0, 8), across: NUMS.slice(0, 8),
  files: [BACKUP_FILES, BACKUP_FILES.slice(0, 4), []],
  file: [...BACKUP_FILES.slice(0, 3), { name: 'x.json', uri: 'u', size: 9, modified: FIXED_NOW }, LOCAL], expected: [LOCAL], env: ['dev', 'prod'], when: [new RealDate(FIXED_NOW)], f: [{ kind: 'mock', path: 'Documents/fitlog' }], store: ['workouts', 'goals'],
  pattern: [10, [10, 20]], delimiter: [';', ','], header: [], o: [], a: NUMS, b: NUMS, x: NUMS, y: NUMS, value: NUMS, lo: NUMS, hi: NUMS, idx: SMALL, i: SMALL, str: STRS, lift: [], acc: NUMS,
  // 日期与图表窗口
  days: [DAYS, DAYS.slice(0, 3), []], todayKey: ['2026-10-26', '2026-10-01', '2026-03-29'], prDays: [new Set(), new Set(DAYS.slice(0, 4).map(d => d.date))], ymd: ['2026-10-26', '2026-10-01', '2026-02-28'],
  dates: [WORKOUTS.map(x => x.date)], scale: ['day', 'week', 'month'], picked: [new RealDate(iso(2)), new RealDate(iso(0, 9))], initial: [new RealDate(iso(1))], baseIso: [iso(5), iso(0)], nowIso: [iso(0)], nowMs: [FIXED_NOW], hiddenAt: [FIXED_NOW - 6e5, FIXED_NOW - 6e4],
  now: [FIXED_NOW, new RealDate(FIXED_NOW), iso(0)], win: [{ start: FIXED_NOW - 90 * 864e5, end: FIXED_NOW }], span: [7 * 864e5, 90 * 864e5], bounds: [{ start: FIXED_NOW - 400 * 864e5, end: FIXED_NOW, minSpan: 7 * 864e5, maxSpan: 400 * 864e5 }],
  anchorTs: [FIXED_NOW - 30 * 864e5], anchorFrac: [0, 0.5, 1], firstTs: [FIXED_NOW - 400 * 864e5], minSpan: [7 * 864e5], start: [0, 7.5, 12.5, undefined, FIXED_NOW - 30 * 864e5], end: [FIXED_NOW], range: ['1w', '1m', '3m', '6m', '1y', 'all', 'week', 'month'],
  // 查动作库的那些回调
  resolveName: [nameOf], stableIdOf: [x => x.name], liftKey: [x => `${x.name}|${x.variantId ?? ''}`], keyOf: [x => `${x.name}|${x.variantId ?? ''}`], variantIdOf: [x => x.variantId], labelOf: [x => x.variantName ?? ''], variantAt: [x => x.variantId], lastOf: [() => null], canonical: [k => k],
  isDeleted: [n => n === '硬拉', () => false], isTarget: [e => e.name !== '硬拉'], live: [null, SESSION, () => true], achievedAt: [g => (g.id === 'g2' ? FIXED_NOW - 1e6 : null)], tagName: [id => TAGS.find(x => x.id === id)?.name ?? id], named: [vs => vs ?? []], exerciseOf: [() => ({ equipment: 'tagMachine', resistance: 'stack' })],
  altHit: [{ ex: EXS_ALT[0], workout: { ...WORKOUTS[1], exercises: EXS_ALT } }], hit: [{ ex: EXS[0], workout: { ...WORKOUTS[1], exercises: EXS }, exs: [EXS[0]] }, e => /深蹲/.test(e.name)],
  // 工作台
  snapFor: [undefined, () => kg => Math.round(kg / 2.5) * 2.5], follow: [undefined, new Set(), new Set(['weight', 'reps'])], snapKg: [undefined, kg => Math.round(kg / 5) * 5], updates: [{ weight: 50 }, { reps: 9, ghost: false }], editing: [true, false], done: [true, false], alt: [true, false], byRow: [true, false], sweep: [true, false], on: [true, false],
  gid: ['alt_q'], exId: EXS.map(e => e.id), exIds: [EXS.slice(0, 2).map(e => e.id), EXS.map(e => e.id)], joinIds: [[EXS[2].id]], order: [EXS.map(e => e.id), ['g2', 'g1']], incoming: [WORKOUTS[2].exercises, WORKOUTS.slice(0, 2)], base: [EXS, EXS_ALT], fresh: [EXS.slice(3), { id: 'gNew', userId: 'u_solo', now: iso(0) }], fill: [EXS[1].sets], gap: [0, 1, 2],
  card: [{ key: 'ex0', exIds: ['ex0'] }, EXS[0]], cards: [EXS, EXS_ALT], from: [...UNITS, 0, 1, 2], to: [...UNITS, 0, 1, 2], idPrefix: ['p'], raw: [...GYMS, ...STRS, BACKUP_V2, '{"a":1}', { weight: 55 }, { reps: 9, holdFollow: true }], shown: NUMS, sign: [1, -1], rounder: [null], weightStep: [2.5, 5], dropStep: [0.2, 0.1], signedWeight: [true, false],
  // 动作库
  metrics: [['weight', 'reps'], ['reps', 'duration'], ['duration', 'distance']], activeMetrics: [['weight', 'reps'], ['weight'], ['duration', 'distance']], cardio: [['duration', 'distance']], configs: [{ 深蹲: ['weight', 'custom_甲'], 硬拉: ['reps'] }], key: ['custom_甲', 'sq_barbell|', 'name:卧推'], keys: [['custom_甲', 'custom_乙']], typed: STRS, k: ['weight', 'duration', 'custom_甲', 1, 3], part: ['subChest', 'chest', 'x'], customTags: [TAGS], defOf: [() => DEF_D], candidates: [[undefined, 'B馆']], gyms: [['A馆', 'B馆']], isAlias: [n => n === '硬拉'], stableId: ['name:x', 'sq_barbell|'], ids: [['sq_barbell|', '硬拉'], new Set(['w1'])],
  st: [LIB, { customs: [], overrides: {} }], sourceId: [DEF_C.id], targetId: [DEF_D.id, 'sq_barbell'], sourceIds: [[DEF_C.id]], def: [DEF_C, DEF_D], defs: [TAGS, [DEF_C, DEF_D]], overrides: [OVERRIDES, {}], override: [undefined, OVERRIDES.sq_barbell], variants: [OVERRIDES.sq_barbell.variants, []], deleted: [undefined, OVERRIDES.sq_barbell.deletedVariants],
  vid: ['v1', 'v9', undefined, 'x:v1'], variantId: ['v1', undefined], uses: [[{ defId: 'sq_barbell', variantId: 'v1' }]], used: [['stack', 'plates']], customs: [[DEF_C, DEF_D]], fold: [undefined, { folded: ['v1'] }], field: ['equipment', 'attachment'], category: ['STRENGTH', 'CARDIO', 'equipment', 'region'],
  // 计划、组合、目标、身体数据
  templates: [PLANS.slice(1)], items: [[], [{ key: 'k1', entry: COMBOS.a }, { key: 'k2', entry: COMBOS.b, tpl: PLANS[1] }]], schedule: [null, ...PLANS], row: [PLANS[0].exercises[0], PLANS[1].exercises[1]], sig: ['a', 'zz'], at: [FIXED_NOW], draftKey: ['tpl:x', 'plan1'], benchId: [null, 'plan:plan1', 'w1'], planSets: [SETS.slice(0, 3)],
  rows: [PLANS[1].exercises, [{ id: 'w1', name: '硬拉' }]], list: [[], ['subChest'], ['subChest', 'subBack'], COMBOS, OVERRIDES.sq_barbell.variants], measurements: [MEASURES, []], entries: [WEIGHTS, WEIGHTS.slice(0, 1), []], points: [POINTS, POINTS.slice(0, 2), []], mean: [null, POINTS.map(q => q.val)], goals: [GOALS, []], g: GOALS, goal: GOALS, type: ['strength', 'weight', 'frequency', 'measure'],
  // 馆、器械、存盘
  gymRigs: [{ 'A馆|tagMachine|stack': [{ id: 'rig_a', v: 5, u: 'kg', s: 5 }] }], rigs: [[{ id: 'rig_a', v: 5, u: 'kg' }, { id: 'rig_b', v: 10, u: 'lbs', n: '左边那台' }], undefined], spec: [undefined, GYM_KG.machine, GYM_LB.cable], picks: [{ 'A馆|hammer|': 'rig_a' }], taken: [['A馆', 'B馆']],
  history: [PRSETS, WORKOUTS], snapshot: [LOCAL], merged: [LOCAL], marks: [[{ store: 'workouts', id: 'w1', on: true }]], prev: [undefined, null, { id: 'overwrite-tombstones', token: 't', marks: [] }], local: [LOCAL, PREFS(FIXED_NOW)], remote: [REMOTE, PREFS(FIXED_NOW - 5000), PREFS(FIXED_NOW + 5000)], localMs: [FIXED_NOW], remoteMs: [FIXED_NOW - 1, FIXED_NOW + 1],
};
const GENERIC = [EXS, SETS[0], EXS[0], WORKOUTS, SESSION, 'kg', 60, '卧推', true, undefined, null, {}, [], ROWS[0]];
/** 夹具两边共用：谁改了入参，后面的探针就全歪了。冻住，喂给产品的是拷贝 */
function freeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v) && !(v instanceof RealDate)) { Object.freeze(v); Object.values(v).forEach(freeze); }
  return v;
}
[POOLS, GENERIC, SNAP, LOCAL, REMOTE, WORKOUTS, SESSION, EXS, EXS_ALT, PLANS, MEASURES, GOALS, COMBOS, LIB, APP_PREFS, BACKUP_FILES].forEach(freeze);
/** 拷贝一整组实参：几个实参指着同一个对象的，拷完还指着同一个 */
function clone(v, seen = new Map()) {
  if (!v || typeof v !== 'object') return v;
  if (seen.has(v)) return seen.get(v);
  if (v instanceof RealDate) return new RealDate(+v);
  const out = Array.isArray(v) ? [] : v instanceof Map ? new Map() : v instanceof Set ? new Set() : {};
  seen.set(v, out);
  if (v instanceof Map) v.forEach((x, k) => out.set(k, clone(x, seen)));
  else if (v instanceof Set) v.forEach(x => out.add(x));
  else for (const k of Object.keys(v)) out[k] = clone(v[k], seen);
  return out;
}

const bareName = param => param.replace(/^\.\.\./, '').replace(/=[\s\S]*$/, '').trim().replace(/^_/, '');
function poolFor(param) {
  const name = bareName(param);
  if (/^[{[]/.test(name)) return [undefined];
  // 打包时撞名的形参会被加上数字尾巴（db2、unit3）
  return POOLS[name] ?? POOLS[name.replace(/\d+$/, '')] ?? GENERIC;
}
function paramsOf(fn) {
  const src = fn.toString();
  const one = src.match(/^(?:async\s*)?([\w$]+)\s*=>/);
  if (one) return [one[1]];
  const out = []; let depth = 0, cur = '';
  for (const ch of src.slice(src.indexOf('(') + 1)) {
    if (ch === ')' && depth === 0) break;
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

// ───────────────────────── 4. 结果归一化 ─────────────────────────
const errOf = e => ({ __err: String(e?.message ?? e) });
function tryCall(f, ...a) { try { return norm(f(...a), 0, true); } catch (e) { return errOf(e); } }
// 层数只防循环引用：整份快照里一组的重量在第 7 层，写浅了就比不到
function norm(v, depth = 0, noFn = false) {
  if (depth > 16) return '[deep]';
  if (typeof v === 'function') return noFn ? '[fn]' : { __fn: [tryCall(v, 60), tryCall(v, 102.06), tryCall(v, -20), tryCall(v, 60, 1), tryCall(v, 60, -1, 2), tryCall(v, 0), tryCall(v, clone(SETS[0])), tryCall(v, clone(EXS[0])), tryCall(v, '深蹲')] };
  if (typeof v === 'number') return Number.isNaN(v) ? 'NaN' : Object.is(v, -0) ? 0 : v;
  if (v === undefined) return '__undef';
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof RealDate) return Number.isNaN(+v) ? 'Date(NaN)' : `Date(${v.toISOString()})`;
  if (v instanceof Map) return { __map: [...v.entries()].map(([k, x]) => [norm(k, depth + 1, noFn), norm(x, depth + 1, noFn)]) };
  if (v instanceof Set) return { __set: [...v].map(x => norm(x, depth + 1, noFn)) };
  if (Array.isArray(v)) return v.map(x => norm(x, depth + 1, noFn));
  const o = {};
  for (const k of Object.keys(v).sort()) o[k] = norm(v[k], depth + 1, noFn);
  return o;
}

// ───────────────────────── 5. 跑探针 ─────────────────────────
/** 两边各有哪些导出、每个函数喂哪几组实参：按 A 的签名配一次，两边喂同一组 */
function fuzzPlan(MA, MB) {
  const plan = [], removed = [], added = [], resigned = [];
  for (const ns of Object.keys(MODULES)) {
    for (const fname of [...new Set([...Object.keys(MA[ns]), ...Object.keys(MB[ns])])].sort()) {
      const id = `${ns}.${fname}`;
      if (!(fname in MB[ns])) { removed.push(id); continue; }
      if (!(fname in MA[ns])) { added.push(id); continue; }
      const a = MA[ns][fname], b = MB[ns][fname];
      if (NO_FUZZ.has(id) || /^class\b/.test(String(a)) || /^use[A-Z]/.test(fname)) continue;
      if (typeof a !== 'function' || typeof b !== 'function') { plan.push({ id, ns, fname }); continue; }
      const pa = paramsOf(a).map(bareName), pb = paramsOf(b).map(bareName);
      // 同名的对上再喂；个数没变只是改了名字的，按位置喂；A 没有的新形参给 undefined
      const byName = pa.length !== pb.length || pb.every(p => pa.includes(p));
      const remap = pb.map((p, i) => (byName ? pa.indexOf(p) : i));
      if (pa.join() !== pb.join()) resigned.push(`${id}(${pa.join(', ')}) → (${pb.join(', ')})`);
      const pools = pa.map(poolFor);
      rnd = mulberry32(SEED ^ hash(id)); // 每个函数独立采样，增删别的导出不会改它拿到的实参
      const seen = new Set(), calls = [];
      for (let i = 0; i < (pa.length ? PER : 1); i++) {
        const picks = pools.map(p => Math.floor(rnd() * p.length));
        if (seen.has(picks.join())) continue;
        seen.add(picks.join());
        const args = pools.map((p, j) => p[picks[j]]);
        calls.push({ a: args, b: remap.map(j => args[j]) });
      }
      plan.push({ id, ns, fname, calls });
    }
  }
  return { plan, removed, added, resigned };
}

async function runProbes(M, variant, plan, side) {
  const out = {};
  const prefix = M.AE.storagePrefix();
  const record = async (name, fn, extra = {}) => {
    mem.clear();
    mem.set(`${prefix}fitlog_app_prefs`, JSON.stringify({ appPrefs: APP_PREFS, appPrefsUpdatedMs: FIXED_NOW - 100 }));
    mem.set(`${prefix}fitlog_tombstones`, JSON.stringify({ workouts: ['w20'] }));
    mem.set(`${prefix}fitlog_starred_exercises`, JSON.stringify({ 深蹲: FIXED_NOW - 10 }));
    globalThis.__ctx = undefined;
    idb.reset();
    M.UJ.undoJournal?.clear();
    M.AP.invalidateAppPrefsCache?.();
    rnd = mulberry32(SEED ^ hash(name));
    let res;
    try { res = norm(await fn()); } catch (e) { res = errOf(e); }
    await idb.idle();
    out[name] = { res, ls: Object.fromEntries([...mem.entries()].sort()), db: norm(Object.fromEntries(Object.entries(idb.dump()).filter(([, rows]) => rows.length))), ...extra };
  };

  for (const { id, ns, fname, calls } of plan) {
    fs.writeFileSync(AT, id);
    const f = M[ns][fname];
    if (!calls) { await record(`${id}:const`, () => f); continue; }
    for (const [i, call] of calls.entries()) {
      const extra = {};
      await record(`${id}#${i}`, async () => {
        const args = clone(call[side]);
        const before = JSON.stringify(norm(args, 0, true));
        try { return await f(...args); } finally {
          const after = JSON.stringify(norm(args, 0, true));
          if (after !== before) extra.mutatedArgs = after;
        }
      }, extra);
    }
  }

  // 记下每条定向探针要了哪些函数、哪些这棵树没导出：探针里自己 catch 掉的也逃不过
  const touched = new Set();
  let missing, hollow;
  const watched = Object.fromEntries(Object.keys(MODULES).map(ns => [ns, new Proxy(M[ns], {
    get(t, k) {
      if (typeof k !== 'string' || k === 'then') return t[k];
      touched.add(`${ns}.${k}`);
      if (!(k in t)) missing.add(`${ns}.${k}`);
      return t[k];
    },
  })]));
  await directed(watched, async (name, fn) => {
    missing = new Set();
    hollow = [];
    fs.writeFileSync(AT, `定向探针 ${variant}${name}`);
    await record(`@${variant}${name}`, fn);
    Object.assign(out[`@${variant}${name}`], { missing: [...missing], hollow });
  }, (what, ok) => { if (!ok) hollow.push(what); });
  return { out, touched };
}
function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h >>> 0; }

// ───────────────────────── 6. 定向探针 ─────────────────────────
/** 动作库那一圈查询（ExercisePrefsContext 里接线的那几个），按夹具里的自建动作和改过的内置动作给真结果 */
function libOf(M) {
  const index = M.NI.buildNameIndex(M.CX.DEFAULT_EXERCISES, LIB.customs, OVERRIDES);
  const findExerciseDef = n => index.get(nameOf(n));
  const merged = n => { const def = findExerciseDef(n); return def && M.EO.mergeOverride(def, OVERRIDES[def.id]); };
  const variantIdOf = ex => { const def = findExerciseDef(ex.name); return def ? M.LI.variantIdOfDef(ex, def, OVERRIDES[def.id]) : ex.variantId || undefined; };
  const attrsOf = (def, vid) => {
    const own = M.EA.variantAttrs(M.LI.variantEntryIn(vid, def.variants, def.deletedVariants));
    const equipment = (own ?? def).equipment ?? '';
    return { equipment, resistance: M.EA.effectiveResistance(equipment, (own ?? def).resistance, TAGS), attachment: '' };
  };
  const signedLoadOf = ex => {
    const def = merged(ex.name ?? ex);
    if (!def) return false;
    const vid = ex.name ? variantIdOf(ex) : undefined;
    return M.LO.signedLoadIn(def, M.EA.variantAttrs(M.LI.variantEntryIn(vid, def.variants, def.deletedVariants)), attrsOf(def, vid).resistance);
  };
  const liftKey = ex => `${nameOf(ex.name)}|${ex.variantName ?? ''}`;
  const lib = {
    findExerciseDef, variantIdOf, attrsOf, signedLoadOf, liftKey, exerciseOverrides: OVERRIDES, resolveName: nameOf,
    stableIdOf: ex => M.LI.stableIdIn(findExerciseDef(ex.name)?.id, variantIdOf(ex), liftKey(ex)),
    getActiveMetrics: n => (/摇摆/.test(n) ? ['weight', 'duration'] : /跑步/.test(n) ? ['distance', 'duration'] : /罗马尼亚/.test(n) ? ['weight', 'reps', 'custom_甲'] : ['weight', 'reps']),
    barOf: n => merged(n)?.bar,
  };
  return { ...lib, gymScoped: ex => M.LK.gymScopedIn(ex, lib) };
}
const LIFTS = (M, lib, workouts = WORKOUTS) => M.LH.buildLiftSummaries({ workouts, ...lib });
const cross = (a, b) => a.flatMap(x => b.map(y => [x, y]));
/** 一张卡：做完的、没动过的底稿、手打过的底稿、带递减组的底稿都有 */
const draftCard = (id, name, extra = {}) => ({
  id, name, category: 'STRENGTH', prefillGym: 'A馆', prefillFrom: iso(6), ...extra,
  sets: [
    { id: `${id}_1`, weight: 60, reps: 8, seq: 1, plateUnit: 'kg' },
    { id: `${id}_2`, weight: 61.23, reps: 8, ghost: true, draftAuto: true, plateUnit: 'lbs', prefillRef: { kg: 61.23, unit: 'lbs' } },
    { id: `${id}_3`, weight: 63.7, reps: 6, ghost: true, touched: { weight: true }, prefillRef: { kg: 62.5, unit: 'kg', keep: true } },
    { id: `${id}_4`, weight: 62.5, reps: 5, ghost: true, draftAuto: true, prefillRef: { kg: 62.5, unit: 'kg', plan: true }, subSets: [{ id: `${id}_d1`, weight: 51, reps: 8, draftAuto: true, prefillRef: { kg: 51, unit: 'kg' } }, { id: `${id}_d2`, weight: 50, reps: 8, touched: { reps: true } }] },
    { id: `${id}_5`, weight: 20, reps: 10, ghost: true, added: true, bodyweightMode: 'assisted' },
  ],
});
const BENCH = [draftCard('c1', '杠铃平板卧推'), draftCard('c2', '器械推胸'), draftCard('c3', '加重引体向上'), draftCard('c4', '高位下拉', { altGroup: 'alt_b', altName: '背' }), draftCard('c5', '哑铃平板卧推', { altGroup: 'alt_b', altName: '背' })];
const LIVE = { id: 'live', userId: 'u_solo', date: iso(0, 14), startTime: iso(0, 14), title: '训练', gym: 'A馆', exercises: BENCH, updatedAt: iso(0, 15) };
/** 按时刻排好的三场：后两场挨着，能并 */
const past = (id, h, extra = {}) => ({ id, userId: 'u_solo', date: iso(0, h), startTime: iso(0, h), finishedAt: iso(0, h + 1), status: 'completed', title: id, updatedAt: iso(0, h + 1), exercises: [draftCard(`${id}_a`, '硬拉')], ...extra });
const DAY3 = [past('p1', 6), past('p2', 11, { notes: '左肩酸', gym: 'A馆', exercises: [draftCard('p1_a', '硬拉', { warm: true }), draftCard('p2_b', '深蹲')] }), past('p3', 12, { notes: '赶时间', fromSchedule: { scheduleId: 'plan1' } })];
const card = (id, name, sets, extra = {}) => ({ id, name, category: 'STRENGTH', sets: sets.map((s, i) => ({ id: `${id}_${i}`, reps: 0, weight: 0, ...s })), ...extra });
/** 纪录的历史和本场：本场几个动作都破（重量、次数、更快、更少辅助、更低的自建项），热身卡比正式组重得多、不能算进去 */
const PR_HISTORY = [[9, 0], [6, 1], [3, 2]].map(([d, k]) => past(`pr${d}`, 18 - d * 24, { gym: k === 1 ? 'B馆' : 'A馆', exercises: [
  card(`h${d}_w`, '深蹲', [{ weight: 300, reps: 10 }], { warm: true }), card(`h${d}_a`, '深蹲', [{ weight: 100 + k * 5, reps: 5 }]), card(`h${d}_b`, '硬拉', [{ weight: 140, reps: 3 + k }]),
  card(`h${d}_c`, '跑步机', [{ distance: 5, duration: 1800 - k * 60 }, ...(k ? [{ distance: 3, duration: 1200, speed: 9.5 }] : [])]), card(`h${d}_d`, '罗马尼亚硬拉', [{ weight: 80, reps: 8, custom_甲: 9 - k }, { weight: 80, reps: 8, custom_甲: 12 }]),
  card(`h${d}_e`, '加重引体向上', [{ weight: 20 - k * 5, reps: 5, bodyweightMode: 'assisted' }, { weight: 5, reps: 3, bodyweightMode: 'weighted' }]), card(`h${d}_f`, '器械推胸', [{ weight: 60 + k * 10, reps: 8 }]),
  card(`h${d}_g`, '哑铃平板卧推', [{ weight: 60, reps: 8 }], { warm: true }),
] }));
const PR_NOW = past('prNow', 14, { gym: 'A馆', exercises: [
  card('n_a', '深蹲', [{ weight: 120, reps: 5 }]), card('n_b', '硬拉', [{ weight: 100, reps: 20 }]), card('n_c', '跑步机', [{ distance: 5, duration: 1500 }]), card('n_d', '罗马尼亚硬拉', [{ weight: 80, reps: 8, custom_甲: 4 }]),
  card('n_e', '加重引体向上', [{ weight: 5, reps: 6, bodyweightMode: 'assisted' }]), card('n_f', '器械推胸', [{ weight: 75, reps: 8 }]), card('n_g', '加重引体向上', [{ weight: 10, reps: 3, bodyweightMode: 'weighted' }]),
] });
/** 换馆重挑底稿：两个馆在补录那天前后都练过，每场两张同名卡、重量不同 */
const SWITCH_HISTORY = [[2, 'B馆', 90], [3, 'A馆', 80], [8, 'B馆', 50], [9, 'A馆', 40]].map(([d, gym, kg]) => past(`sw${d}`, 12 - d * 24, { gym, exercises: [0, 1].map(k => card(`sw${d}_${k}`, '器械推胸', [{ weight: kg + k * 15, reps: 8, plateUnit: 'kg' }])) }));
const pristineCard = (id, name) => { const c = draftCard(id, name); return { ...c, sets: c.sets.slice(1, 2) }; };
const TWINS = [pristineCard('t1', '器械推胸'), pristineCard('t2', '器械推胸')];
/** 带动后面的组：一张不带正负、一张带正负。中间那组挂着没动过的档和手改过的档，后面有手改过的、空着的 */
const FOLLOW_CARDS = [
  card('fw', '杠铃平板卧推', [
    { weight: 55, reps: 8, seq: 1 }, { weight: 60, reps: 8, seq: 2 },
    { weight: 60, reps: 8, duration: 30, ghost: true, subSets: [{ id: 'fw_d1', weight: 50, reps: 8 }, { id: 'fw_d2', weight: 40, reps: 8, touched: { weight: true } }] },
    { weight: 60, reps: 8, duration: 30, ghost: true, subSets: [{ id: 'fw_d3', weight: 45, reps: 8 }] }, { weight: 62.5, reps: 8, ghost: true, touched: { weight: true } }, { weight: 0, reps: 8, ghost: true }, { weight: 70, reps: 6, ghost: true, touched: { reps: true } },
  ]),
  card('fs', '加重引体向上', [
    { weight: 10, reps: 8, seq: 1, bodyweightMode: 'weighted' }, { weight: 5, reps: 8, seq: 2, bodyweightMode: 'weighted' },
    { weight: 10, reps: 8, ghost: true, bodyweightMode: 'weighted', subSets: [{ id: 'fs_d1', weight: 5, reps: 8, bodyweightMode: 'weighted' }, { id: 'fs_d2', weight: 5, reps: 8, bodyweightMode: 'assisted', touched: { weight: true } }] },
    { weight: 5, reps: 8, ghost: true, bodyweightMode: 'assisted' }, { weight: 7.5, reps: 8, ghost: true, bodyweightMode: 'weighted' },
  ]),
];
/** 取整要认的几种来历：借来的数、换过台的、在这台原样抄的 */
const REF_CARD = { id: 'rf', name: '器械推胸', category: 'STRENGTH', prefillGym: 'A馆', sets: [
  { checkWeight: true, prefillRef: undefined }, { prefillRef: { kg: 61.23, unit: 'lbs', keep: false } }, { prefillRef: { kg: 61.23, unit: 'lbs', keep: true } },
  { prefillRef: { kg: 61.23, unit: 'kg' }, subSets: [{ id: 'rf_d', weight: 41, reps: 8, draftAuto: true, prefillRef: { kg: 41, unit: 'kg', keep: false } }] },
].map((s, i) => ({ id: `rf_${i}`, weight: 61.23, reps: 8, ghost: true, draftAuto: true, plateUnit: 'lbs', prefillRef: { kg: 61.23, unit: 'lbs' }, ...s })) };
/** 全是辅助的卡：单位跟那台辅助器械，不跟片子 */
const ASSIST_CARD = { id: 'as', name: '加重引体向上', category: 'STRENGTH', prefillGym: 'A馆', sets: [{ id: 'as_1', weight: 20, reps: 8, ghost: true, draftAuto: true, bodyweightMode: 'assisted', prefillRef: { kg: -20, unit: 'kg' } }] };
[BENCH, LIVE, DAY3, PR_HISTORY, PR_NOW, SWITCH_HISTORY, TWINS, FOLLOW_CARDS, REF_CARD, ASSIST_CARD].forEach(freeze);

const PREFS_CTX = (extra = {}) => ({ gyms: { 'A馆': GYM_KG, 'B馆': GYM_LB, 'C馆': GYM_MIX }, gymOverrides: {}, gymKinds: {}, gymTares: {}, gymRigs: {}, gymRigPick: {}, gymAddons: {}, gymAddonPick: {}, ...extra });
/** 把 hook 当普通函数跑：context 的值从这里取 */
const withCtx = (lib, unit, appPrefs = PREFS_CTX(), workouts = WORKOUTS) => {
  globalThis.__ctx = {
    useExercisePrefs: () => lib,
    useUserSettingsContext: () => ({ unit, appPrefs, changeUnit() {} }),
    useWorkoutContext: () => ({ workouts }),
  };
};

/**
 * 探针只能经 M.模块.函数 拿产品里的东西：要了没导出的会被记下来判失败。
 * 改名 / 挪地方的函数两边都要跑得动时，用 `'新名字' in M.模块` 挑（问 in 不算「要」）。
 * need('说明', 条件)：这条探针在 A 上必须真的走到要比的那段。输入形状喂错时产品多半不抛错、只回空结果，两边一样空也是差异 0。
 */
async function directed(M, probe, need) {
  // ── 取整 ──
  for (const kind of KINDS) for (const [ci, ctx] of [CTX_KG, CTX_LB, CTX_ONE, { ...CTX_KG, start: 7.5, end: 80, addon: { each: 2.5, max: 2, on: true } }].entries()) for (const signed of [false, true]) {
    await probe(`LR.makeRounder[${kind},${ci},${signed}]`, () => {
      const du = ctx.unit;
      const r = M.LR.makeRounder({ kind, stack: 'machine', libKind: kind, defId: 'hammer' }, ctx.unit, ctx, signed);
      const sample = [0, 1, 2.5, 7.5, 12.5, 20, 22.68, 40, 61.23, 62.5, 100, 102.06, 135, 185, -20, -2.5, 0.4];
      const all = f => sample.map(v => f(v));
      return {
        toD: all(r.toD), kgOfD: all(r.kgOfD), snapD: all(r.snapD), loadableD: all(r.loadableD), stepD: all(r.stepD), bracketD: all(r.bracketD), snapKg: all(r.snapKg),
        stepTo: all(v => [r.stepToD(v, 1), r.stepToD(v, -1), r.stepToD(v, 1, 3), r.stepToD(v, -1, 2)]),
        withTare: all(M.LR.withTare(r, 12).snapD), withKind: all(M.LR.withKind(r, 'loaded').snapD),
        bump: cross(sample, [1, -1]).map(([v, dir]) => [M.SS.bumpShown(v, dir, r, 2.5, signed, du), M.SS.stepShown(v, dir, r, 2.5, signed, du), M.SS.nextDropShown(v, dir, r, 0.2, signed)]),
        shown: all(v => M.SW.weightFromShown(v, du, r, signed)), typed: ['', '62.5', '60,5', '-20', 'x', '999999'].map(s => M.SW.typedWeight(s, 1, du, r, signed)),
      };
    });
  }
  const rounderCases = {
    平常: undefined,
    按馆改过: { gymKinds: { 'A馆|press_machine_chest|': 'loaded' }, gymOverrides: { 'B馆|lat_pulldown|': { v: 7, u: 'kg', s: 3 } }, gymAddons: { 'A馆|~addon': { v: 2.5, u: 'kg', n: 2 } }, gymAddonPick: { 'A馆|lat_pulldown|': 2 } },
    单边自重和台: {
      gymKinds: { 'A馆|press_machine_chest|': 'loaded', 'C馆|press_machine_chest|': 'loaded', [`A馆|${DEF_D.id}|`]: 'loaded' }, gymOverrides: { 'A馆|press_machine_chest||one': { v: 1 } },
      gymTares: { [`A馆|${DEF_D.id}|`]: { v: 12, u: 'kg', counted: true }, 'C馆|press_machine_chest|': { v: 30, u: 'lbs' } },
      gymRigs: { 'A馆|~stack': [{ id: 'rig_c', v: 7, u: 'kg', s: 3, e: 45 }], 'B馆|~stack': [{ id: 'rig_e', v: 15, u: 'lbs', s: 10, e: 100 }] }, gymRigPick: { 'A馆|~cable': 'rig_c', 'B馆|press_machine_chest|': 'rig_e' },
    },
  };
  for (const [name, extra] of Object.entries(rounderCases)) for (const unit of UNITS) {
    await probe(`LR.useLoadRounder[${name},${unit}]`, () => {
      withCtx(libOf(M), unit, PREFS_CTX(extra));
      const rounderFor = M.LR.useLoadRounder(), cardUnit = M.LR.useCardUnit();
      const rows = cross([...LIFT_NAMES.map(n => draftCard('k', n)), ASSIST_CARD], ['A馆', 'B馆', 'C馆', undefined]).map(([c, gym]) => {
        const r = rounderFor(c, gym);
        return { n: c.name, gym, kind: r?.info, ctx: r?.ctx, unit: cardUnit(c, gym), snap: r && [60, 61.23, 100].map(r.snapKg) };
      });
      for (const key of { 按馆改过: ['addon'], 单边自重和台: ['oneSide', 'tare', 'end'] }[name] ?? []) need(`有取整器带 ${key}`, rows.some(r => r.ctx?.[key]));
      return rows;
    });
    // 换馆 / 改单位：没做完的组按新馆重新取整、重挑底稿，做完的不动
    await probe(`GS.switchGym[${name},${unit}]`, () => {
      withCtx(libOf(M), unit, PREFS_CTX(extra));
      const { switchGym: sw } = M.GS.useGymSwitch();
      const switchGym = (w, gym, gyms) => (sw.length > 3 ? sw(w, 'live', gym, gyms) : sw(w, gym, gyms));
      const pristine = { ...LIVE, exercises: BENCH.map(e => ({ ...e, sets: e.sets.slice(1, 2) })) };
      return [LIVE, pristine].flatMap(w => [switchGym(w, 'B馆'), switchGym(w, undefined), switchGym(w, 'A馆'), switchGym(w, 'A馆', { 'A馆': GYM_LB })]);
    });
    await probe(`GS.补录和同名卡[${name},${unit}]`, () => {
      withCtx(libOf(M), unit, PREFS_CTX(extra), SWITCH_HISTORY);
      const { switchGym: sw } = M.GS.useGymSwitch(), switchGym = (w, gym) => (sw.length > 3 ? sw(w, 'live', gym) : sw(w, gym)), { startTime: _s, ...backdated } = { ...LIVE, id: 'bd', date: iso(5), exercises: TWINS };
      const res = [backdated, { ...LIVE, exercises: TWINS }, { ...LIVE, exercises: TWINS.slice(0, 1) }].map(w => switchGym(w, 'B馆'));
      const from = w => w.exercises.map(e => e.prefillIds?.join());
      need('补录的场和今天的场抄自不同的两场', from(res[0])[0] !== from(res[1])[0]);
      need('两张同名卡各抄各的', from(res[1])[0] !== from(res[1])[1]);
      return res;
    });
    await probe(`LR.组级取整[${name},${unit}]`, () => {
      withCtx(libOf(M), unit, PREFS_CTX(extra));
      const rounderFor = M.LR.useLoadRounder();
      return cross([...BENCH, REF_CARD, ASSIST_CARD], ['A馆', 'B馆', 'C馆']).map(([e, gym]) => {
        const r = rounderFor(e, gym);
        return {
          prefill: M.LR.roundPrefill(M.SV.toGhostSets(e.sets.map(s => ({ ...s, ghost: false })), 'p', ['weight', 'reps'], r.signed), e, r, gym), asIs: M.LR.roundPrefill(e.sets, e, r, gym), pending: M.LR.reRoundPending(e.sets, e, r, gym), regrid: M.LR.reRoundPending(e.sets, e, r, null),
          variant: M.LR.snapForNewVariant(e.sets, e, r), untouched: M.LR.snapUntouched(e.sets, e, r), shifted: M.LR.snapUntouched(e.sets, e, r, 5),
          others: M.SW.snapOthers(e.sets, 1, 1.25, s => r.toD(s.weight), unit, r, r.signed), plan: M.PB.planCardSets(e.sets, e, r, gym, ['weight', 'reps'], r.signed), plates: M.PB.planPlates(62.5, r),
        };
      });
    });
  }
  await probe('L.器械档案', () => {
    const info = { kind: 'pin', stack: 'machine', equipment: 'tagMachine', defId: 'hammer' };
    const key = M.L.rigListKey('A馆', info), rigs = { [key]: [{ id: 'rig_a', v: 5, u: 'kg' }, { id: 'rig_b', v: 10, u: 'lbs', n: '左边' }] };
    return [key, M.L.rigsOf(rigs, 'A馆', info, 'rig_b'), M.L.otherRigGroups(rigs, 'A馆', info), M.L.machineSpecOf(rigs[key], 'rig_b', undefined), M.L.rigsPatch(rigs, 'A馆', info, rigs[key].slice(1)), M.L.dropTwins(rigs[key], new Set(['rig_b']), null, 'rig_a', true), UNITS.map(u => ('platesIn' in M.L ? M.L.platesIn(GYM_LB, u) : M.L.profileIn(GYM_LB, u).plates)), UNITS.map(u => M.L.withPlateUnit(GYM_KG, u))];
  });

  // ── 工作台 ──
  const follow = new Set(['duration', 'weight', 'reps']);
  const snapFor = () => kg => Math.round(kg / 2.5) * 2.5;
  for (const [i, exs] of [EXS, EXS_ALT, SESSION.exercises, BENCH].entries()) {
    await probe(`W.flow[${i}]`, () => {
      const cards = M.W.buildCards(exs), flat = M.W.flatRows(exs), seq = [];
      let cur = exs;
      for (const r of flat.slice(0, 8)) {
        cur = M.W.applySetUpdate(cur, r, { weight: 55 }, snapFor, follow);
        seq.push(cur, M.W.tapSetNum(cur, r), M.W.tapSetNumEditing(cur, r), M.W.isJustDone(cur, r), M.W.pointerIndex(cur), M.W.pointerSeam(cur), M.W.nextPendingRow(cur), M.W.findSet(cur, r));
        cur = M.W.applySetUpdate(cur, r, { reps: 9, holdFollow: true });
        cur = M.W.applySetUpdate(cur, r, { ghost: false });
      }
      const grouped = M.W.groupExercises(cur, exs.slice(0, 2).map(e => e.id));
      const gid = grouped[0]?.altGroup;
      return {
        cards, segments: cards.map(c => M.W.cardSegments(c, exs)), flat, seq, final: cur, grouped, split: M.W.splitGroup(grouped, gid), out: M.W.removeFromGroup(grouped, exs[0].id), renamed: M.W.renameGroup(grouped, gid, '胸背'),
        rows: M.W.flatRows(grouped), straight: M.W.arrangeGroup(grouped, gid, false), alternating: M.W.arrangeGroup(grouped, gid, true), isAlt: M.W.isAlternating(grouped, gid), normalized: M.W.normalizeGroups(cur), stripped: cur.flatMap(e => e.sets.map(s => M.W.stripWorkbenchSet(s))),
        moves: cross(cards.map((_, k) => k), cards.map((_, k) => k)).map(([a, b]) => [M.W.moveCard(exs, a, b), M.W.moveRow(exs, a, b), M.W.moveRow(exs, a, b, true)]),
        pointer: cross(exs.map(e => e.id), [0, 1, 2]).map(([id, gap]) => [M.W.movePointerTo(cur, id, gap), M.W.movePointerTo(cur, id, gap, true)]),
        recorded: M.W.recordedExercises(cur), toRecorded: M.W.toRecorded({ ...LIVE, exercises: cur }, { isCn: true }), settled: M.W.settledSession({ ...LIVE, exercises: cur }, FIXED_NOW, { isCn: false }), warmFirst: M.W.warmFirst(cur), done: M.W.doneCount(cur), seqNo: M.W.nextSeq(cur),
      };
    });
    await probe(`W.insertDoneCards[${i}]`, () => {
      const incoming = [draftCard('new1', '硬拉'), draftCard('new2', '深蹲', { altGroup: 'g9' })];
      return [M.W.insertDoneCards(exs, incoming), M.W.insertDoneCards(exs.map(e => ({ ...e, sets: e.sets.map(({ ghost: _g, ...s }) => s) })), incoming), M.W.insertDoneCards([], incoming), M.W.insertDoneCards(exs.slice(2), incoming)];
    });
  }
  // 改一组：后面的组跟不跟、自己的递减档怎么挪。每一步接着上一步改，压过手改的档之后再让开，看它回不回得去
  const typed = (from, to, sub) => (sub === undefined
    ? [{ ...to, holdFollow: true }, { followFrom: { kg: from } }]
    : [s => ({ subSets: s.subSets?.map((x, i) => (i === sub ? { ...x, ...to } : x)), holdFollow: true }), { followFrom: { kg: from, sub } }]);
  const EDITS = [
    {
      加: [{ weight: 65 }], 压过手改的档再让开: [{ weight: 35 }, { weight: 30 }, { weight: 60 }], 打字: typed(60, { weight: 35 }), 打字带回: [...typed(60, { weight: 35 }), ...typed(35, { weight: 61.2 })], 打档: typed(50, { weight: 45 }, 0), 打档越过: typed(50, { weight: 30 }, 0),
      次数: [{ reps: 10 }], 打次数: [{ reps: 1, holdFollow: true }, { reps: 12, holdFollow: true }, { followVal: { key: 'reps', from: 8 } }], 时长: [{ duration: 45 }], 只管自己: [{ weight: 70, noCarry: true }],
    },
    {
      加: [{ weight: 15, bodyweightMode: 'weighted' }], 跨过零: [{ weight: 10, bodyweightMode: 'assisted' }, { weight: 10, bodyweightMode: 'weighted' }], 只换号: [{ bodyweightMode: 'assisted' }],
      打字: typed(10, { weight: 10, bodyweightMode: 'assisted' }), 打档: typed(5, { weight: 10, bodyweightMode: 'assisted' }, 0), 次数: [{ reps: 10 }],
    },
  ];
  for (const [ci, c] of FOLLOW_CARDS.entries()) for (const keys of [[], ['weight'], ['reps'], ['weight', 'reps', 'duration']]) for (const snap of [undefined, snapFor]) {
    await probe(`W.带动[${ci},${keys.join('+') || '不带'},${snap ? '吸格' : '平移'}]`, () => {
      const run = (i, steps) => steps.reduce((exs, step) => M.W.applySetUpdate(exs, { exId: c.id, setId: c.sets[i].id }, typeof step === 'function' ? step(exs[0].sets[i]) : step, snap, new Set(keys)), [c]);
      const res = Object.fromEntries(Object.entries(EDITS[ci]).map(([name, steps]) => [name, [0, 1, 2, 3].map(i => run(i, steps)[0].sets)]));
      const last = c.sets.length - 1;
      if (keys.includes('weight')) need('改重量带动了最后一组', res.加[2][last].weight !== c.sets[last].weight);
      if (keys.includes('reps')) need('改次数带动了后面的组', res.次数[2][3].reps !== c.sets[3].reps);
      need('有手改过的档被压住', res.打字[2][2].subSets[1].want !== undefined);
      return res;
    });
  }
  // 动作组合行序：最后做完的一组落在不同成员上，待做行的轮换起点必须跟着变
  const altCases = [
    [[{ seq: 1 }, { ghost: true }], [{ seq: 2 }, { ghost: true }]],
    [[{ seq: 5 }, { ghost: true }, { ghost: true }], [{ seq: 2 }, { seq: 3 }, { ghost: true }], [{ seq: 4 }, { ghost: true }]],
    [[{}, { ghost: true }], [{ seq: 9 }, { ghost: true }], [{}, {}, { ghost: true }]],
    [[{ ghost: true }], [{ ghost: true }, { ghost: true }]],
    [[{ seq: 3 }, { seq: 1 }], [{ seq: 2 }]],
    [[{ ghost: true, ord: 1 }, { ghost: true, ord: 2 }], [{ ghost: true, ord: 3 }, { ghost: true, ord: 4 }]],
  ];
  for (const [ci, members] of altCases.entries()) {
    const gid = `alt_c${ci}`;
    const exs = members.map((sets, mi) => ({ id: `alt${mi}`, name: CN_NAMES[mi], category: 'STRENGTH', altGroup: gid, sets: sets.map((s, k) => ({ id: `a${mi}_${k}`, weight: 40 + k, reps: 8, ...s })) }));
    await probe(`W.组合行序[${ci}]`, () => {
      const cards = M.W.buildCards(exs), flat = M.W.flatRows(exs), walk = [];
      let cur = exs;
      for (let i = 0; i < 6; i++) { const r = M.W.nextPendingRow(cur); if (!r) break; walk.push(r); cur = M.W.tapSetNum(cur, r).exs; }
      return {
        cards, segments: cards.map(c => M.W.cardSegments(c, exs)), flat, taps: flat.map(r => M.W.tapSetNum(exs, r)), walk, final: cur, pointer: M.W.pointerIndex(exs), seam: M.W.pointerSeam(exs), moved: M.W.movePointerTo(exs, exs[0].id, 1),
        arranged: cross([true, false], [true, false]).map(([alt, done]) => { const next = M.W.arrangeGroup(exs, gid, alt, done); return [next, M.W.flatRows(next), M.W.isAlternating(next, gid, done)]; }),
        lines: cross([0, 1, 2], [0, 1, 2]).map(([a, b]) => M.W.flatRows(M.W.moveLineRow(exs, gid, a, b))), rows: M.W.moveSetRow(exs, 'alt1', 0, 1),
        // 把成员拖出组合、把外面的卡拖进来：编辑旧训练时连记录里的先后号一起剥掉
        dragged: cross([true, false], cross([0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5, 6])).map(([editing, [a, b]]) => M.W.moveRow([...exs, card('solo', '深蹲', [{ weight: 50, reps: 5, seq: 7 }])], a, b, editing)),
      };
    });
  }
  await probe('SV.底稿', () => BENCH.concat(EXS).map(e => ({
    ghosts: cross([['weight', 'reps'], ['reps'], ['duration'], ['weight', 'custom_甲']], [true, false]).map(([m, signed]) => M.SV.toGhostSets(e.sets.map((s, i) => ({ ...s, ghost: i === 0, custom_甲: 3, duration: 30 })), 'g', m, signed)),
    flags: e.sets.map(s => [M.SV.setActedOn(s), M.SV.setIsDraft(s), M.SV.setHasValue(s), M.SV.rowEdited(s), M.SV.copyValues(s, ['weight', 'reps', 'duration'])]),
    pruned: M.SV.pruneDraftToMetrics([e], () => true, ['reps']), failure: M.SV.dropFailureMark({ exercises: [{ ...e, sets: e.sets.map(s => ({ ...s, toFailure: true })) }] }), reghost: [true, false].map(s => M.W.reghostForSign(e.sets, s)),
  })));
  await probe('SW.写一组', () => BENCH.map(e => e.sets.map(s => [
    cross([1, -1], UNITS).map(([sign, u]) => M.SW.restoreKgOf(s, sign, u, kg => Math.round(kg / 2.5) * 2.5)), [true, false].map(signed => M.SW.restoreUpdate(s, -62.5, signed)),
    M.SW.markTouched(s, { weight: 70, subSets: [] }), M.SW.writeDuration(BENCH, { exId: e.id, setId: s.id }, 90, follow), UNITS.map(u => [M.SW.formatLoad(s.weight, u), M.SW.altLoadLabel(s.weight, 'kg', u)]),
  ])));

  // ── 库 ──
  if (!M.AE.isEnvLocked()) {
    await probe('DB.两个环境各一个库', async () => {
      const was = M.AE.getDataEnv(), other = was === 'dev' ? 'prod' : 'dev', ids = async () => (await M.DB.db.getAll('workouts')).map(w => w.id);
      try {
        await M.DB.db.saveMany('workouts', WORKOUTS.slice(0, 2));
        const steps = [await ids()];
        M.AE.setDataEnv(other);
        await M.DB.db.reopen();
        steps.push(await ids());
        await M.DB.db.save('workouts', WORKOUTS[5]);
        steps.push(await ids());
        // 漏了 reopen 也不能写到另一个环境的库里
        M.AE.setDataEnv(was);
        await M.DB.db.save('workouts', WORKOUTS[6]);
        steps.push(await ids(), idb.dump());
        need('切了环境看不到原来的', steps[0].length === 2 && steps[1].length === 0 && steps[3].length === 3);
        return steps;
      } finally {
        M.AE.setDataEnv(was);
        await M.DB.db.reopen();
      }
    });
  }
  // 坏行当场抛：整批不落，排在前面的清空也不能提交
  await probe('DB.坏行和没有的表', async () => {
    const { db } = M.DB, tried = async run => { try { return await run(); } catch (e) { return { name: e?.name, err: String(e?.message ?? e) }; } };
    await db.saveMany('goals', GOALS);
    const steps = [
      await tried(() => db.save('goals', { title: '没有 id' })), await tried(() => db.replaceStores([['goals', [{ id: 'g' }, { title: '没有 id' }]]])), await tried(() => db.saveMany('goals', [{ id: 'g' }, { title: '没有 id' }])),
      await tried(() => db.save('workout', { id: '1' })), await tried(() => db.getAll('没有的表')),
    ];
    need('没有 id 的行写不进去、没有的表报错', steps.map(x => x?.name).join() === 'DataError,DataError,DataError,NotFoundError,NotFoundError');
    return [steps, await db.getAll('goals')];
  });

  // ── 并场、日期、存盘 ──
  await probe('SM.并场', () => ({
    into: DAY3.flatMap(w => [M.SM.planMergeIntoPrevious(DAY3, w, null, iso(0)), M.SM.planMergeIntoPrevious(DAY3, w, { ...LIVE, date: iso(0, 11) }, iso(0)), M.SM.planMergeIntoPrevious([...DAY3, ...WORKOUTS], w, null, iso(0))]),
    otherGym: M.SM.planMergeIntoPrevious(DAY3, { ...DAY3[2], gym: 'B馆' }, null, iso(0)),
    far: M.SM.planMergeIntoPrevious([past('old', -30), past('new', 12)], past('new', 12), null, iso(0)),
    absorb: DAY3.flatMap(w => [M.SM.absorbIntoResumed(w, LIVE, iso(0)), M.SM.absorbIntoResumed(w, { ...LIVE, startTime: undefined }, iso(0)), M.SM.absorbIntoResumed(LIVE, w, iso(0))]),
    ids: [M.SM.mergeableIds(DAY3), M.SM.mergeableIds([...DAY3, ...WORKOUTS]), M.SM.mergeableIds([...DAY3, past('b', 13, { gym: 'B馆' })])],
  }));
  await probe('SD.日期', () => [...DAY3, LIVE].map(w => [
    M.SD.redateLiveSession(w, new RealDate(iso(3)), new RealDate(FIXED_NOW)), M.SD.redateEdited(w, new RealDate(iso(3)), new RealDate(FIXED_NOW)), M.SD.isBackdated(w), M.SD.settleStart(w, null), M.SD.restampStaleStart(w, { ...w, exercises: BENCH }, FIXED_NOW, null),
    M.SD.sessionsBefore(DAY3, w).map(x => x.id), [6e4, 9e5].map(ms => M.SD.canResumeFinished(w, [{ id: w.id, finishedAt: w.finishedAt }], +new RealDate(w.finishedAt ?? 0) + ms)), M.SD.resumeSource(w, { id: `finish-bench:${w.id}`, finishedAt: w.finishedAt, exercises: BENCH }, +new RealDate(w.finishedAt ?? 0) + 6e4), M.DU.sessionDurationMin(w),
  ]));
  const seedRows = async (extra = []) => {
    await M.DB.db.saveMany('workouts', [...WORKOUTS.slice(0, 6), ...DAY3, ...extra]);
    await M.DB.db.saveMany('scheduledWorkouts', PLANS);
  };
  /** 一步写完、撤销、重做，每一步的库都比 */
  const undoable = async write => {
    const J = M.UJ.undoJournal, steps = [];
    J.beginStep('这一步');
    steps.push(await write(), idb.dump());
    J.beginStep('');
    steps.push(await J.undo(), idb.dump(), M.FT.readTombstones(), await J.redo(), idb.dump(), M.FT.readTombstones());
    return steps;
  };
  await probe('SWR.结束', async () => { await seedRows(); return undoable(() => M.SWR.writeFinished({ ...LIVE, status: 'completed', finishedAt: iso(0), fromSchedule: { scheduleId: 'plan1' } }, false, M.FM.finishBenchOps('live', iso(0), BENCH))); });
  await probe('SWR.系统收尾', async () => { await seedRows(); await M.SWR.writeFinished({ ...LIVE, fromSchedule: { scheduleId: 'plan1' } }, true); });
  await probe('SWR.删训练', async () => { await seedRows(); return undoable(() => M.SWR.removeSession('w1')); });
  await probe('SWR.并场', async () => { await seedRows(); return undoable(() => M.SWR.writeAbsorbed({ ...DAY3[1], title: '并过' }, 'p3', true)); });
  await probe('GR.馆改名', async () => {
    await seedRows();
    const m = { from: 'A馆', to: 'C馆', profile: GYM_KG };
    M.GR.markGymRename(m);
    const steps = await undoable(() => M.GR.renameGymRows('A馆', 'C馆', 'p2'));
    M.GR.unmarkGymRename(m);
    return steps;
  });
  await probe('GR.续完', async () => { await seedRows(); M.GR.markGymRename({ from: 'A馆', to: 'B馆', profile: GYM_LB, merge: true }); return [await M.GR.resumeGymRenames(), await M.GR.resumeGymRenames()]; });
  await probe('MDEL.删围度', async () => { await M.DB.db.saveMany('custom_metrics', MEASURES); return undoable(() => M.MDEL.deleteMetric(MEASURES, '腰围')); });
  await probe('WP.工作台落盘', async () => {
    await M.WP.writeBench(LIVE);
    const id = await M.WP.readActiveId(), list = [LIVE, ...DAY3, { ...LIVE, id: 'stale', updatedAt: iso(2), startTime: iso(2), date: iso(2) }];
    const back = await M.WP.dropActiveId();
    const gone = await M.WP.readActiveId();
    await back();
    const draft = { id: M.WP.EDIT_DRAFT_ID, base: M.W.editKey(DAY3[0]), draft: { ...DAY3[0], title: '改过' } };
    return [id, gone, await M.WP.readActiveId(), M.WP.findInProgress(list, id), M.WP.findInProgress(list, null), M.WP.staleRows(list, id, FIXED_NOW), M.WP.resumableEditDraft(draft, DAY3[0]), M.WP.resumableEditDraft(draft, DAY3[1])];
  });

  // ── 合并、备份 ──
  const seedLocal = () => M.FR.writeSnapshotLocally(LOCAL);
  const parse = snap => M.FB.parseBackupFile(JSON.stringify({ app: 'fitlog', formatVersion: 2, exportedAt: iso(1), snapshot: snap }));
  // 七张表各两条：同 id、同一个记录日期、两边都改过，一条本机改得晚、一条远端改得晚；两边各删过对面还有的一条。各自还活着的一行也挂着自己的墓碑
  const SIDES = ['本机', '远端'];
  const conflict = (ts, side) => {
    const other = SIDES.find(x => x !== side), stamp = late => iso(late === side ? 0 : 1);
    const rows = (base, patch, by = 'updatedAt') => [...SIDES.map(late => ({ ...base, id: `${base.id}_${late}晚`, ...patch, [by]: stamp(late) })), { ...base, id: `${base.id}_${other}删了`, ...patch }];
    const mine = side === '本机';
    const tables = {
      workouts: rows(WORKOUTS[2], { title: `改在${side}` }), goals: rows(GOALS[0], { targetValue: mine ? 150 : 170 }), weightLogs: rows(WEIGHTS[1], { weight: mine ? 70 : 71 }), customMetrics: rows(MEASURES[1], { value: mine ? 80 : 81 }),
      prs: rows({ id: 'pr1', exerciseName: '深蹲' }, { date: iso(9), weight: mine ? 100 : 101 }, 'date'), customExerciseDefs: rows(DEF_C, { name: { cn: side, en: side } }), scheduledWorkouts: rows(PLANS[0], { title: `改在${side}` }),
    };
    const { customExerciseDefs, ...lists } = tables;
    const tombstones = Object.fromEntries(Object.entries(tables).map(([k, list]) => [k, [list[2].id.replace(other, side), list[0].id]]));
    return SNAP(ts, [], { ...lists, customExerciseDefsFromDb: customExerciseDefs, tombstones });
  };
  await probe('FR.mergeLocalWithRemote', () => [M.FR.mergeLocalWithRemote(LOCAL, REMOTE), M.FR.mergeLocalWithRemote(REMOTE, LOCAL)]);
  // 同一条两边都改过，取改得晚的；两个方向都要对
  await probe('FR.同一条取新', () => {
    const a = conflict(FIXED_NOW - 9e5, '本机'), b = conflict(FIXED_NOW, '远端'), bare = x => ({ ...x, tombstones: {} });
    const plain = M.FR.mergeLocalWithRemote(bare(a), bare(b)), deleted = M.FR.mergeLocalWithRemote(a, b);
    for (const k of ['workouts', 'goals', 'weightLogs', 'customMetrics', 'prs', 'scheduledWorkouts']) {
      const shown = r => ({ workouts: r.title, scheduledWorkouts: r.title, goals: r.targetValue, customMetrics: r.value })[k] ?? r.weight;
      need(`${k} 两边各赢一条`, shown(plain[k][0]) !== shown(plain[k][1]));
      need(`${k} 删过的没回来`, deleted[k].length < plain[k].length);
    }
    return [plain, M.FR.mergeLocalWithRemote(bare(b), bare(a)), M.FR.mergeLocalWithRemote(a, b), M.FR.mergeLocalWithRemote(b, a), M.FR.mergeChangesLocal(a, M.FR.mergeLocalWithRemote(a, b)), M.FR.mergeChangesLocal(a, a)];
  });
  await probe('FR.mergeFitlogPrefs', () => {
    const empty = { customTags: [], customExercises: [], exerciseNotes: {}, starredExercises: {}, exerciseMetricConfigs: {}, tagRenameOverrides: {}, exerciseOverrides: {}, starredLastUpdateMs: 0, metricsLastUpdateMs: 0 };
    const other = { ...PREFS(FIXED_NOW), customTags: [{ id: 'ct9', name: '新器械', category: 'equipment' }], exerciseNotes: { 深蹲: '远端备注' }, starredExercises: { 深蹲: -FIXED_NOW }, exerciseMetricConfigs: { 深蹲: ['reps'] } };
    // 新装后自动写下的：默认的馆档案、自动种的记录项，时间戳都比备份新
    const fresh = { ...PREFS(FIXED_NOW), appPrefs: { ...APP_PREFS, gyms: { 'A馆': M.L.defaultProfile('kg'), 'B馆': GYM_LB } }, exerciseMetricConfigs: { 深蹲: ['weight'], 硬拉: ['reps'] }, metricAutoKeys: ['深蹲'] };
    const backup = { ...PREFS(FIXED_NOW - 9e5), exerciseMetricConfigs: { 深蹲: ['weight', 'duration'], 硬拉: ['weight'], 卧推: ['weight'] }, metricAutoKeys: ['硬拉', '卧推'], appPrefs: { ...APP_PREFS, gyms: { 'A馆': GYM_MIX, 'B馆': GYM_KG } }, avatarDataUrl: 'data:x' };
    // 本机从没打过时间戳，却已经有内容
    const unstamped = { ...empty, exerciseNotes: { 硬拉: '本机备注' }, exerciseOverrides: { hammer: { bar: 10 } }, tagRenameOverrides: { ct1: '本机名' }, customTags: [{ id: 'ct8', name: '本机标签', category: 'equipment' }] };
    return cross([[PREFS(FIXED_NOW - 9e5), other], [other, PREFS(FIXED_NOW - 9e5)], [empty, other], [unstamped, other], [unstamped, empty], [fresh, backup], [backup, fresh]], [{}, { unionPrefs: true }]).map(([[a, b], opts]) => M.FR.mergeFitlogPrefs(a, b, opts));
  });
  await probe('FR.首选项读写', () => { M.FR.writePrefsToLocalStorage(PREFS(FIXED_NOW)); return M.FR.readPrefsFromLocalStorage(); });
  await probe('FR.本机快照', async () => { await seedLocal(); return [await M.FR.collectLocalSnapshot(), await M.FR.migrateLocalData(), await M.FR.migrateRecordsToSoloUserId(), await M.FR.collectLocalSnapshot()]; });
  await probe('FB.parse', () => [BACKUP_V2, BACKUP_LEGACY, '{}', 'x', '{"snapshot":{}}', JSON.stringify({ app: 'fitlog', formatVersion: 2, exportedAt: iso(1), snapshot: { ...LOCAL, tombstones: { workouts: ['w20', 3, null], goals: 'g1' } } })].map(t => { try { const p = M.FB.parseBackupFile(t); return { p, last: M.FB.lastWorkoutDate(p), cmp: M.FB.compareForOverwrite(p, LOCAL), sum: M.FB.localDataSummary(p.snapshot) }; } catch (e) { return { err: String(e?.message ?? e), code: e?.code }; } }));
  // 整份换成备份（联网版：时间戳刷成现在、被换掉的记墓碑）再撤回来
  await probe('FB.覆盖再撤', async () => { await seedLocal(); return [await M.FB.applyBackup(parse(REMOTE)), idb.dump(), M.FT.readTombstones(), await M.FB.readRollback(), await M.FB.rollbackImport(), await M.FR.collectLocalSnapshot()]; });
  await probe('FB.合并备份', async () => { await seedLocal(); return [await M.FB.mergeBackup(parse(REMOTE)), await M.FR.collectLocalSnapshot()]; });
  await probe('FB.重置', async () => { await seedLocal(); return [await M.FB.resetAccount(), await M.FR.collectLocalSnapshot(), await M.FB.rollbackImport(), await M.FR.collectLocalSnapshot()]; });
  await probe('FB.同名自建并一', () => M.FB.dedupeSameNameCustoms({ ...LOCAL, prefs: { ...LOCAL.prefs, customExercises: [DEF_C, { ...DEF_C, id: '1779000000002' }, DEF_D] } }, new Set([DEF_C.id, DEF_D.id]), new Set(['1779000000002'])));
  // 自动备份：文件名、没变不写、变了再写、清理和读回核对都在这一串里
  await probe('AB.写到文件夹', async () => {
    mem.set('fitlog_mock_folder', '1');
    M.AB.setBackupFolder({ treeUri: 'mock://tree', dirUri: 'mock://primary:Documents/fitlog', dirDocId: 'primary:Documents/fitlog' });
    const files = () => Object.keys(JSON.parse(mem.get('fitlog_mock_folder_fs') ?? '{}'));
    const log = [await M.AB.backupNow('daily')];
    await seedLocal();
    log.push(await M.AB.backupNow('daily'), files(), await M.AB.backupNow('daily'), files());
    await M.DB.db.save('workouts', DAY3[0]);
    log.push(await M.AB.backupNow('workout-finished'), files(), await M.AB.backupNow('manual'), files(), M.AB.getBackupStatus());
    return log;
  });
  await probe('AB.名字与清理', () => {
    const file = JSON.parse(BACKUP_V2), parsed = BACKUP_FILES.map(f => M.AB.parseAutoBackupName(f)), del = ['prod', 'dev'].map(env => M.AB.selectBackupsToDelete(BACKUP_FILES, new RealDate(FIXED_NOW), env));
    const backups = M.AB.listBackups(BACKUP_FILES);
    // 读过内容的：最新那份在未来、次新的空着、再往后的没有本机缺的记录，再旧些的才有
    const read = backups.map((b, i) => ({ ...b, exportedAt: i ? b.at : FIXED_NOW + 3 * 864e5, records: i === 1 ? 0 : 5, foreign: i > 3 && i < 7 ? 2 : 0, bad: i === 4 }));
    const picks = [read, read.map(b => ({ ...b, foreign: 0 })), read.map(b => ({ ...b, records: 0 })), read.slice(0, 1), backups].map(list => M.AB.pickDefaultBackup(list, FIXED_NOW));
    const fewer = JSON.stringify({ ...file, snapshot: { ...file.snapshot, workouts: file.snapshot.workouts.slice(1) } });
    const verify = [BACKUP_V2, fewer, BACKUP_LEGACY, '{}', 'x'].map(x => M.AB.verifyReadBack(file, x));
    need('认得出备份名', parsed.filter(Boolean).length === BACKUP_FILES.length - 1);
    need('两个环境都有该删的', del.every(list => list.length));
    need('有本机缺的记录的那份优先', picks[0] && picks[0].at !== picks[1].at);
    need('条数不同读得出', verify[0] === null && /workouts/.test(verify[1] ?? ''));
    return { parsed, del, backups, ordered: M.AB.orderBackups(read), picks, uncovered: [M.AB.uncoveredRecords(LOCAL, REMOTE), M.AB.uncoveredRecords(REMOTE, LOCAL)], verify };
  });
  // 清理要读内容：交代过的删，带着本机没有的记录的、大一倍的、读不出的留着；恢复旧备份后比它新的钉住
  await probe('AB.清理旧备份', async () => {
    mem.set('fitlog_mock_folder', '1');
    M.AB.setBackupFolder({ treeUri: 'mock://tree', dirUri: 'mock://primary:Documents/fitlog', dirDocId: 'primary:Documents/fitlog' });
    await seedLocal();
    const gone = Array.from({ length: 50 }, (_, i) => `gone${i}`);
    M.FT.writeTombstones({ workouts: gone });
    const text = ws => JSON.stringify({ app: 'fitlog', formatVersion: 2, exportedAt: iso(40), snapshot: SNAP(FIXED_NOW - 40 * 864e5, ws) });
    const covered = text(WORKOUTS.slice(0, 2));
    const old = { '2026-09-02': covered, '2026-09-05': covered, '2026-09-06': text([{ ...WORKOUTS[0], id: '本机没有' }]), '2026-09-07': text(gone.map(id => ({ ...WORKOUTS[0], id }))), '2026-09-08': '坏的', '2026-09-09': '', '2024-01-05': covered };
    const folder = () => JSON.parse(mem.get('fitlog_mock_folder_fs') ?? '{}'), files = () => Object.keys(folder());
    const put = days => mem.set('fitlog_mock_folder_fs', JSON.stringify({ ...folder(), ...Object.fromEntries(cross(Object.entries(days), ['', 'dev-']).map(([[day, t], env]) => [`fitlog-${env}backup-${day}-1000.json`, { text: t, modified: FIXED_NOW }])) }));
    put(old);
    const first = await M.AB.backupNow('daily'), log = [first, files(), M.AB.getBackupStatus()];
    need('清掉了交代过的，留下了没交代的', first.pruned > 0 && first.held > 0);
    put({ '2026-08-20': covered, '2026-08-21': covered });
    await M.AB.pinNewerBackups(new RealDate(2026, 7, 20, 12).toISOString());
    log.push(M.AB.getBackupStatus());
    need('钉住了更新的', M.AB.getBackupStatus().pinned?.length > 0);
    log.push(await M.AB.backupNow('after-restore'), files());
    await M.DB.db.save('workouts', DAY3[0]);
    log.push(await M.AB.backupNow('daily'), files(), M.AB.getBackupStatus());
    return log;
  });
  await probe('FT.墓碑', () => {
    M.FT.writeTombstones({ workouts: ['w1'], goals: ['g9'] });
    const t = M.FT.readTombstones(), row = M.FT.nextTombstoneRow(undefined, [{ store: 'workouts', id: 'w2', on: true }, { store: 'workouts', id: 'w1', on: false }]);
    M.FT.applyTombstoneRow(row);
    return { t, row, after: M.FT.readTombstones(), merged: M.FT.mergeTombstoneSets(t, REMOTE.tombstones), filtered: M.FT.filterByTombstones(WORKOUTS, M.FT.tombstoneIdSet(t, 'workouts')) };
  });
  await probe('AP.首选项', () => {
    const { AP } = M;
    AP.recordAppPrefs(AP.gymSavePatch('C馆', GYM_LB));
    AP.recordAppPrefs(AP.keyedPatch('gymKinds', 'C馆|hammer', 'loaded'));
    AP.recordAppPrefs(AP.gymSavePatch('D馆', GYM_LB, 'C馆'));
    AP.recordAppPrefs(AP.gymDropPatch('B馆'));
    AP.writeAltCombos(COMBOS);
    const other = { gyms: { 'E馆': GYM_KG, 'A馆': '' }, gymNotes: { 'A馆|hammer|': 'x' }, altCombos: { b: { ...COMBOS.b, at: FIXED_NOW, gone: undefined } } };
    return [AP.appPrefsNow(), AP.readAppPrefs(), AP.resolveAppPrefs(undefined), cross([-1, 1], [APP_PREFS, { ...APP_PREFS, altCombos: COMBOS }]).map(([d, p]) => AP.mergeAppPrefs(p, FIXED_NOW, other, FIXED_NOW + d)), AP.dropGymIn(APP_PREFS, 'A馆'), AP.copyMachineKeysIn(APP_PREFS, [['hammer', 'press']])];
  });

  // ── 认动作 ──
  await probe('NI.名字', () => {
    const over = { ...OVERRIDES, 1779000000002: { name: { cn: '曲肘蝴蝶机', en: 'Pec Deck' } } }, customs = [DEF_C, DEF_D, { ...DEF_C, id: '1779000000002' }];
    const index = M.NI.buildNameIndex(M.CX.DEFAULT_EXERCISES, customs, over);
    return [index, STRS.concat('Pec Deck', '深蹲').map(s => { const c = M.NI.findNameClash({ index, builtins: M.CX.DEFAULT_EXERCISES, customs, overrides: over, tagNames: () => [], lang: 'cn' }, s); return c && [c, M.NI.nameClashText(c, s, 'cn'), M.NI.nameClashText(c, s, 'en')]; })];
  });
  await probe('LI.做法与身份', () => {
    const lib = libOf(M), sq = lib.findExerciseDef('深蹲'), over = { variants: [{ id: 'v2', name: '窄' }], foldedVariants: ['v3'], variantRedirects: { v1: 'v2' }, variantAliases: { 旧深蹲: 'v2' } };
    const exs = ['v1', 'v2', 'v3', undefined].map(variantId => ({ name: '深蹲', variantId })).concat({ name: '旧深蹲' });
    return [
      exs.map(ex => [lib.variantIdOf(ex), lib.stableIdOf(ex), M.LI.variantIdOfDef(ex, sq, over)]), ['v1', 'v2', 'v3'].map(id => M.LI.foldedIdIn(id, { folded: over.foldedVariants, redirects: over.variantRedirects })), M.LI.mergedSourcesByName(LIB.customs, OVERRIDES),
      ['name:硬拉', 'name:没这个', 'sq_barbell|v1', 'sq_barbell|', `${DEF_C.id}|`].map(key => M.LI.canonicalLiftIdIn(key, { stableIdOf: lib.stableIdOf, known: n => !!lib.findExerciseDef(n), mergedNamesOf: id => (id === DEF_C.id ? ['E2E自建甲'] : undefined), isAlias: n => n === 'E2E自建甲', foldedOf: () => ({ folded: ['v1'] }) })),
      cross(['v1', undefined], [true, false]).map(([variantId, on]) => M.LI.cardSourceFor({ name: '深蹲', variantId, aliasOf: () => undefined, resolveName: nameOf, live: () => on, variantIdOf: lib.variantIdOf, findLast: vid => M.PF.findLastIn(WORKOUTS, nameOf, lib.variantIdOf, '深蹲', vid) })),
    ];
  });
  await probe('LK.形式', () => { const lib = libOf(M); return LIFT_NAMES.map(n => { const def = lib.findExerciseDef(n), attrs = def && lib.attrsOf(def); return [n, attrs, attrs && [true, false].map(s => M.LK.loadKindOf(attrs, s)), lib.signedLoadOf({ name: n }), lib.gymScoped({ name: n, sets: [] })]; }); });
  await probe('EM.合并与做法', () => {
    const B = M.CX.DEFAULT_EXERCISES, named = v => v ?? [], st = { customs: [DEF_C, DEF_D], overrides: { sq_barbell: OVERRIDES.sq_barbell } };
    const merged = M.EM.planMerge(B, st, DEF_C.id, 'sq_barbell', { lang: 'cn', named, newId: 'vNew' });
    return {
      merged, twice: M.EM.planMerge(B, merged.state, DEF_D.id, 'sq_barbell', { lang: 'en', named, newId: 'vNew2' }), unmerged: M.EM.planUnmerge(B, merged.state, [DEF_C.id]), sources: M.EM.mergedSourcesIn(B, merged.state, 'sq_barbell', 'vNew'), removed: M.EM.planRemoveVariant(B, merged.state, 'sq_barbell', 'v1'),
      folded: M.EM.planFoldVariant(B, st, 'sq_barbell', 'v1', '深蹲'), into: M.EM.planFoldVariantInto(B, merged.state, 'sq_barbell', 'v1', merged.state.overrides.sq_barbell?.variants?.at(-1)?.id), absorbed: M.EM.planAbsorb(B, st, DEF_C.id, DEF_D.id),
      renamed: M.EM.planRenameVariantsNamed(B, st, [{ defId: 'sq_barbell', variantId: 'v1' }], '超宽', named), added: M.EM.planAddVariant(OVERRIDES.sq_barbell.variants, OVERRIDES.sq_barbell.deletedVariants, named, '旧做法', 'vX'), orphans: M.EM.orphanMergesIn(B, LIB), tag: M.EM.planTagRenamed(B, st, 'ct1', '新名', named),
      names: ['宽握', '旧做法', '默认', '新的'].map(name => M.EM.variantNameStatus({ name, variants: OVERRIDES.sq_barbell.variants, deleted: OVERRIDES.sq_barbell.deletedVariants })), gear: M.EM.planGearVariant({ list: [], tombstones: [], gear: { attachment: 'ct2' }, name: '宽把', newId: 'vG' }),
    };
  });
  await probe('EL.器材合并', () => {
    const B = M.CX.DEFAULT_EXERCISES, name = id => TAGS.find(t => t.id === id)?.name ?? id, rigs = { 'A馆|ct1|stack': [{ id: 'r1', v: 5, u: 'kg' }], 'A馆|tagMachine|stack': [{ id: 'r2', v: 10, u: 'lbs' }] };
    const st = { customs: [{ ...DEF_C, equipment: 'ct1' }, { ...DEF_D, equipment: 'tagMachine', variants: [{ id: 'va', name: '', equipment: 'ct1' }] }], overrides: {} }, defs = [...st.customs, ...B];
    const used = M.EL.resistancesUsing(defs, 'ct1', TAGS);
    return [M.EL.planMergeEquipment(B, st, 'ct1', 'tagMachine', 'equipment', name, TAGS), M.EL.planBakeEquipmentName(st, 'ct1', 'equipment', name), used, M.EL.mergeEquipmentRigs(rigs, 'ct1', 'tagMachine', used, TAGS), M.EL.tagImpact(defs, rigs, 'ct1', 'equipment'), M.EL.namedVariantUses(defs).slice(0, 20), M.EL.planEquipmentToAttachment(st, 'ct1', 'tagMachine', () => ({ equipment: 'ct1', resistance: 'stack' }), TAGS)];
  });

  // ── 纪录与力量史 ──
  await probe('PD.detectPRs', () => {
    const lib = libOf(M);
    M.AP.recordAppPrefs({ metricDefs: { custom_甲: { dir: 'down' } } });
    const run = (session, history) => M.PD.detectPRs({ session, history, editingWorkoutId: null, unitLabel: 'kg', keyOf: lib.stableIdOf, isSigned: lib.signedLoadOf, ...lib });
    // 以前只做过辅助，第一次挂上负重：从自重 0 算起
    const onlyAssisted = PR_HISTORY.map(w => ({ ...w, exercises: w.exercises.filter(e => e.name === '加重引体向上').map(e => ({ ...e, sets: e.sets.slice(0, 1) })) }));
    // 一场破一堆的只上一枚、其余合并计数；逐个动作单拎出来看得到各自破的是哪一种
    const many = run(PR_NOW, PR_HISTORY), each = PR_NOW.exercises.map(e => run({ ...PR_NOW, exercises: [e] }, PR_HISTORY));
    need('一场破了三项以上', many.extraCount >= 2);
    need('重量、次数、最快、自建项都破过', ['weight', 'reps', 'speed', 'custom_甲'].every(k => each.some(r => r.stamps[0]?.kind === k)));
    return [many, each, run({ ...PR_NOW, exercises: PR_NOW.exercises.slice(2, 4) }, PR_HISTORY), run(PR_NOW, PR_HISTORY.slice(0, 1)), run({ ...PR_NOW, exercises: PR_NOW.exercises.slice(6) }, onlyAssisted)].concat(cross([SESSION, LIVE, WORKOUTS[2]], UNITS).map(([session, unitLabel]) => { const r = M.PD.detectPRs({ session, history: WORKOUTS, editingWorkoutId: session.id === 'w2' ? 'w2' : null, unitLabel, keyOf: lib.stableIdOf, isSigned: lib.signedLoadOf, ...lib }); return [r, M.PD.stampsInUnit(r.stamps, unitLabel, 2.20462), M.PD.sessionSummary(session)]; }));
  });
  await probe('PR.findRecords', () => cross([['weight', 'reps'], ['weight'], ['reps'], ['duration', 'distance']], [true, false]).flatMap(([metrics, signed]) => ['深蹲', '硬拉', '加重引体向上'].map(n => {
    const setsOf = w => w.exercises.filter(e => e.name === n).flatMap(e => M.PR.prSetsOf(e, w.gym, signed));
    const hist = WORKOUTS.slice(4).flatMap(setsOf).concat(PRSETS), cur = WORKOUTS.slice(0, 4).flatMap(setsOf).concat({ ...PRSETS[2], kg: 110 });
    const rule = M.PR.prRuleFor(metrics, signed, false, [...hist, ...cur]);
    return [rule, M.PR.findRecords(rule, hist, cur, 'A馆'), M.PR.findRecords({ ...rule, machine: true }, hist, cur, 'B馆'), M.PR.recordAtAmong(rule, hist, cur, undefined, 'A馆')];
  })));
  await probe('LH.热身有氧自建项', () => {
    M.AP.recordAppPrefs({ metricDefs: { custom_甲: { dir: 'down' } } });
    const lifts = LIFTS(M, libOf(M), [PR_NOW, ...PR_HISTORY]);
    need('重量、最快、自建项都破过纪录', ['weight', 'speed', 'custom_甲'].every(k => lifts.some(l => l.sessions.some(s => s.records.includes(k)))));
    return lifts.map(l => ({ l, per: ['weight', 'reps', 'distance', 'duration', 'speed', 'custom_甲'].map(m => [M.LH.trendPoints(l.sessions, m), M.LH.metricBest(l.sessions, m, 'down'), ['up', 'down'].map(dir => l.sessions.map(s => M.LH.sessionMetric(s, m, dir)))]) }));
  });
  await probe('LH.flow', () => LIFTS(M, libOf(M)).map(l => ({
    l, metrics: M.LH.chartMetricsFor(l, ['weight', 'reps']), gyms: M.LH.gymChoices(l), byGym: M.LH.gymChoices(l).map(g => M.LH.inGym(l, g)), latest: M.LH.latestGymView(l), goals: M.GP.goalMetricsFor(l, ['weight', 'reps']),
    per: ['weight', 'e1rm', 'reps', 'volume'].map(m => [M.LH.trendPoints(l.sessions, m), M.LH.metricBest(l.sessions, m, 'up'), M.LH.hasBest(l, m), M.LH.bestAsOf(l, m, FIXED_NOW - 864e5 * 5), M.LH.featuredStats(l, m), l.sessions.map(s => [M.LH.sessionMetric(s, m), M.LH.sessionMetricSet(s, m)])]),
  })));
  await probe('PF.上次', () => {
    const lib = libOf(M), lookup = M.PF.prefillSourceLookup(WORKOUTS, nameOf, lib.variantIdOf), rule = M.PR.prRuleFor(['weight', 'reps'], false, false, []);
    const last = n => M.PF.findLastIn(WORKOUTS, nameOf, lib.variantIdOf, n, null, 'w0', 'A馆', iso(3));
    return [CN_NAMES.map(last), CN_NAMES.map(n => M.PF.findLastIn(WORKOUTS, nameOf, lib.variantIdOf, n)), BENCH.map(e => [lookup({ ...e, prefillFrom: WORKOUTS[1].date }), M.PF.isPristineDraftCard(e.sets), M.PF.isPristineDraftCard(e.sets.slice(1, 2)), M.PF.bestSetIn([e], false, ['weight', 'reps'])]), M.PF.vsLastSession(BENCH, { keyOf: lib.stableIdOf, findLast: e => last(e.name), ruleOf: () => rule, gym: 'A馆' })];
  });
  await probe('AC.组合', () => {
    const lib = libOf(M), ws = WORKOUTS.map(w => ({ ...w, exercises: w.exercises.map(e => ({ ...e, altGroup: 'x', altName: w.id === 'w2' ? '推拉' : undefined })) })).concat({ ...LIVE, status: 'completed', finishedAt: iso(0) });
    const list = M.AC.collectAltCombos(COMBOS, ws, nameOf, lib.variantIdOf), items = M.AC.comboItems(PLANS.slice(1), list, nameOf, lib.variantIdOf), sig = Object.keys(list)[0];
    return [list, items, M.AC.liveAltCombos(list, nameOf, lib.variantIdOf), M.AC.comboTrainedAt(items, ws, nameOf, lib.variantIdOf), M.AC.dedupeComboNames(PLANS.slice(1), { ...list, z: { ...COMBOS.a, name: '胸背' } }, nameOf, lib.variantIdOf), M.AC.unsavedCombos(BENCH, items, nameOf, lib.variantIdOf), M.AC.frameItems(BENCH, nameOf, lib.variantIdOf), M.AC.comboNameClash(items, '胸背'), M.AC.dropAltCombo(list, sig, FIXED_NOW), M.AC.hideAltCombosOf(list, COMBOS.a.members, undefined, FIXED_NOW), M.AC.restampAltCombos(COMBOS, list, FIXED_NOW), M.AC.recollectAfterUndo(COMBOS, list, ws.slice(0, 3), nameOf, lib.variantIdOf, FIXED_NOW)];
  });

  // ── 导入导出 ──
  const importCsv = (M, text, o) => {
    const plan = M.CI.parseImportCsv(text), look = M.CI.importLookup(LIB.customs, OVERRIDES);
    const r = M.CI.materialize(plan, { unitByExercise: Object.fromEntries(plan.exercises.filter(e => e.needsUnit).map(e => [e.srcName, 'lbs'])), includeWarmups: false, overCap: 'skip', isCn: true, userId: 'u_solo', ...look, ...o });
    return { plan, r, preview: M.CI.previewMatches(plan, look.defs, look.findByName, true), write: ['skip', 'replace'].map(mode => M.CI.planImportWrite(r.workouts, { workouts: [...WORKOUTS, r.workouts[0]], tombstonedIds: [r.workouts.at(-1).id] }, r.source, mode)) };
  };
  await probe('CI.strong', () => {
    const res = [importCsv(M, STRONG), importCsv(M, STRONG, { includeWarmups: true, overCap: 'keep', isCn: false })];
    need('有超上限的组', res[0].r.overCapSets > 0);
    need('有记了距离的组', res[0].r.workouts.some(w => w.exercises.some(e => e.sets.some(s => s.distance))));
    return res;
  });
  await probe('CI.hevy', () => {
    const res = importCsv(M, HEVY, { includeWarmups: true, isCn: false });
    need('有超级组', res.r.workouts.some(w => w.exercises.some(e => e.altGroup)));
    return res;
  });
  await probe('CI.坏文件', () => ['', 'a,b\n1,2', STRONG.split('\n')[0]].map(t => { try { return M.CI.parseImportCsv(t); } catch (e) { return { code: e?.code, err: String(e?.message ?? e) }; } }));
  await probe('FB.导入写库', async () => { await seedLocal(); const { r } = importCsv(M, STRONG); return [await M.FB.addImportedRecords(r, 'skip'), await M.FB.addImportedRecords(r, 'replace'), await M.FB.readRollback()]; });
  await probe('CE.buildWorkoutsCsv', () => [[true, 'kg'], [false, 'lbs']].map(([isCn, fallbackUnit]) => M.CE.buildWorkoutsCsv([...WORKOUTS, ...DAY3], { isCn, resolveName: nameOf, variantOf: ex => ex.variantName ?? '', bodyPartOf: () => '胸', regionsOf: n => (n.includes('卧推') ? '上胸 / 中胸' : ''), fallbackUnit })));
  // 自己导出的再导回来
  await probe('CSV.来回', () => importCsv(M, M.CE.buildWorkoutsCsv(WORKOUTS, { isCn: false, resolveName: nameOf, variantOf: () => '', bodyPartOf: () => '', regionsOf: () => '', fallbackUnit: 'kg' }).text).r);

  // ── 目标、身体数据、计划、热力图 ──
  await probe('GP.目标', () => {
    const lib = libOf(M), data = { lifts: LIFTS(M, lib), inLibrary: () => true, signedUnlogged: () => false, metricsOf: () => ['weight', 'reps'], workouts: WORKOUTS, weightEntries: WEIGHTS, measurements: MEASURES, canonical: k => k, now: new RealDate(FIXED_NOW) };
    return [GOALS.map(g => [M.GP.migrateGoal(g), M.GP.goalView(g, data), M.GP.draftOf(g, ''), M.GP.canSaveGoal(M.GP.draftOf(g, '')), M.GP.buildGoal({ ...M.GP.draftOf(g, ''), target: 99 }, g, { id: 'n', userId: 'u_solo', now: iso(0) })]), M.GP.migrateGoal({ ...GOALS[0], lift: undefined, metric: undefined, label: '深蹲', category: 'x', currentValue: 3 }), M.GP.orderGoals(GOALS, ['g3', 'g1'], g => (g.id === 'g2' ? 5 : null)), M.GP.autoGoalTitle({ type: 'strength' }, '深蹲', { weight: '体重', frequency: '频率' })];
  });
  await probe('BS.身体数据', () => {
    const [from, to] = [FIXED_NOW - 45 * 864e5, FIXED_NOW], mean = M.BS.trailingMean(POINTS, from, to);
    return [UNITS.map(u => M.BS.weightPoints(WEIGHTS, u)), M.BS.metricPoints(MEASURES, '腰围'), M.BS.windowStats(POINTS, from, to), [68, 75].map(t => M.BS.goalEta(POINTS, t, FIXED_NOW)), mean, M.BS.windowSeries(POINTS, mean, from, to), M.BS.stepDeltas(POINTS), M.BS.seriesTarget(GOALS, 'weight'), M.BS.seriesTarget(GOALS, { name: '腰围', unit: 'cm' }), UNITS.map(unit => M.BS.buildBodyBatch({ ymd: '2026-10-20', weight: 155.5, unit, anchorKg: 70.5, values: [{ name: '腰围', unit: 'cm', value: 77 }] }, new RealDate(FIXED_NOW), 'u_solo')), M.ML.metricRename(MEASURES, GOALS, 'Waist', '腰围', iso(0)), M.ML.metricRename(MEASURES, GOALS, '腰围', '腹围', iso(0)), M.ML.latestByMetric(MEASURES), M.WS.weightBaseline(WEIGHTS), M.WS.weightDelta(WEIGHTS)];
  });
  await probe('CW.图表窗口', () => M.CW.BODY_RANGES.map(range => { const b = M.CW.windowBounds(FIXED_NOW - 400 * 864e5, FIXED_NOW, 7 * 864e5), win = M.CW.presetWindow(range, b); return [win, M.CW.placeWindow(30 * 864e5, win.start, 0.5, b), [true, false].map(isCn => { const t = M.CW.calendarTicks(win, isCn); return t.ticks.map(x => [x, t.format(x)]); })]; }));
  await probe('PB.计划', () => {
    const lib = libOf(M), rows = M.PB.benchToPlan(BENCH, null), tpl = M.PB.newTemplate({ title: '推', gym: 'A馆' }, rows, 'tplN', iso(0));
    return [rows, M.PB.benchToPlan(BENCH, BENCH.slice(0, 2)), tpl, M.PB.comboRows(tpl), M.PB.startableRows(rows, n => n === '器械推胸'), PLANS.map(p => [M.PB.planRev(p), M.PB.planBenchId(p), M.PB.planSaveOf(p, '2026-10-26', false), M.PB.planSaveOf(p, '2026-11-01', true)]), rows.map((r, i) => [M.PB.planRowSummary(r, 'lbs', 'cn'), M.PB.planVariantOf(r, lib.variantIdOf, () => true), M.PB.planSlot(rows, i, nameOf, x => x.variantId)]), M.PF.planRowPicks(CN_NAMES, WORKOUTS, nameOf, () => '', lib.variantIdOf, () => null), M.PB.planBenchKey(LIVE)];
  });
  await probe('HM.热力图', () => { const days = M.HM.buildHeatmapDays([...WORKOUTS, SESSION, { id: 'bad', date: 'garbage', exercises: null }], SESSION.id), pr = new Set(days.slice(0, 3).map(d => d.date)); return [days, M.HM.heatmapCells(days, '2026-10-26'), M.HM.heatmapWeekRows(days, '2026-10-26', pr), M.HM.heatmapMonthRows(days, '2026-10-26', pr)]; });
  await probe('MD.指标', () => { const ws = [{ ...SESSION, exercises: [{ ...EXS[0], name: '深蹲', sets: [{ id: 'q', weight: 1, reps: 1, custom_甲: 3 }] }] }], cfg = { 深蹲: ['weight', 'custom_甲'], 硬拉: ['custom_乙'] }; return [M.MD.metricUsers('custom_甲', cfg, ws, nameOf), M.MD.customKeyInUse('custom_甲', ws, {}, nameOf, '硬拉'), M.MD.unusedCustomMetrics(['custom_甲', 'custom_丙'], cfg, ws), M.MD.listedCustomMetrics(['custom_甲', 'custom_乙'], cfg, n => n === '硬拉'), M.MD.customKeysIn(ws, nameOf, '深蹲'), M.MD.seedMetricsOf(DEF_D, '悍马卧推', ws, nameOf, cfg, ['duration'])]; });

  // ── 其余 ──
  await probe('零碎', () => {
    const lib = libOf(M), rule = { key: 'custom_甲', dir: 'down' };
    return [
      M.D.localYmd(new RealDate(iso(2))), M.W.memberKeys(EXS, e => e.name, e => e.id), [0, 2].map(n => M.L.rigDeleteImpact({ count: n, cable: true }, true, true)), M.LH.featuredIds(LIFTS(M, lib), k => k, M.LH.BIG_THREE), M.PR.customOf({ ...PRSETS[0], custom: { custom_甲: 0 } }, rule), M.PR.customBeats(1, 2, rule),
      M.NI.byDisplayName({ 深蹲: 1, 硬拉: 2 }, n => `${n}!`, n => n === '硬拉'), M.NI.rawKeysIn({ 深蹲: 1, 硬拉: 2 }, '深蹲', nameOf, () => false), M.LI.switchedCardIdentity({ name: '深蹲' }, 'v1', () => undefined, nameOf), M.EM.mergeNamesOf({ ...DEF_D, aliases: ['悍马'] }), M.ML.sameUnit(' CM', 'cm'), M.PB.barePlanRow(PLANS[0].exercises[0]),
      M.FB.hasUserData(LOCAL), M.CI.decodeImportCsv(new TextEncoder().encode(STRONG)),
    ];
  });
  // 整份改写提交完库、还没写首选项就被杀：下次启动照标记补写
  await probe('FB.补写', async () => {
    await M.DB.db.save('backups', { id: M.FR.OVERWRITE_PENDING_ID, token: 't1', prefs: PREFS(FIXED_NOW), tombstones: { workouts: ['zz'] } });
    await M.FB.finishPendingOverwrite();
    const once = [M.FR.readPrefsFromLocalStorage(), M.FT.readTombstones(), idb.dump()];
    await M.FB.finishPendingOverwrite();
    M.FR.writeOverwritePrefs({ token: 't2', prefs: PREFS(FIXED_NOW - 9e5), tombstones: null });
    return [once, idb.dump(), M.FR.readPrefsFromLocalStorage()];
  });
  // 删除提交了、localStorage 还没落盘就被杀：第一次启动照标记行补写，第二次认出落过了、删掉那行
  await probe('FB.补墓碑', async () => {
    await M.DB.db.save('backups', { id: M.FT.TOMBSTONE_ROW_ID, token: 't1', marks: [{ store: 'workouts', id: 'zz', on: true }, { store: 'workouts', id: 'w20', on: false }] });
    const steps = [];
    for (let i = 0; i < 3; i++) { await M.FB.finishPendingTombstones(); steps.push(M.FT.readTombstones(), idb.dump()); }
    return steps;
  });
  await probe('FB.崩溃页撤销', async () => { await seedLocal(); await M.FB.applyBackup(parse(REMOTE)); await M.WP.writeBench(LIVE); return [await M.FB.rollbackFromCrash(), await M.FR.collectLocalSnapshot()]; });
  await probe('SF.trackScrub', () => { let t = { x0: 0, c0: 0, x: 0, acc: 0, engaged: false }; const log = []; for (const [p, c] of [[5, 1], [19, 2], [21, 3], [31, 3], [52, 4], [60, 30], [40, 4], [10, 2]]) { const r = M.SF.trackScrub(t, p, c, 10); t = r.t; log.push(r); } return log; });
  await probe('ES.search', () => { const entries = CN_NAMES.map((n, i) => M.ES.buildSearchEntry(n, ['bench press', 'db bench', 'squat', 'deadlift', 'pull up', 'lat pulldown', 'chest press', 'kb swing', 'custom', 'hammer press'][i], ['杠铃'])); return STRS.map(q => { const toks = M.ES.tokenize(q); return entries.map(e => M.ES.scoreEntry(e, toks)); }); });
  await probe('EO.mergeOverride', () => [undefined, { name: { cn: '深蹲' } }, { regions: ['subQuad'], variants: [{ id: 'v1', name: '宽' }] }].map(o => M.EO.mergeOverride(DEF_D, o)));
  await probe('LO.补号', () => [M.LO.signLegacySets(WORKOUTS, ex => /引体/.test(ex.name), 'assisted'), M.LO.signLegacySets(DAY3, () => true, 'weighted'), M.LO.planSummary(BENCH[0].sets), M.LO.linkPlanRow(PLANS[1].exercises[1], undefined), M.LO.cleanPlanExercise({ ...PLANS[1].exercises[1], targetSets: 99, sets: [{ id: 'x', weight: 1e9, reps: -3 }] })]);
  await probe('CT.migrateCableTags', () => [M.CT.migrateCableTags(clone(PREFS(FIXED_NOW))), M.WR.migrateWarmRegions(clone(PREFS(FIXED_NOW)))]);
  await probe('LD.format', () => METRICS.flatMap(m => UNITS.flatMap(u => NUMS.slice(0, 12).map(v => [M.LD.formatMetric(m, v, u), M.LD.toDisplay(m, v, u), M.LD.metricUnit(m, u), M.LD.formatShown(m, v), M.LD.formatLoad(v, u, true, true)]))));
  await probe('D.week', () => ['mon', 'sun'].map(ws => { M.AP.recordAppPrefs({ weekStart: ws }); return { ws, idx: [0, 1, 2, 3, 4, 5, 6].map(i => M.D.dayOfWeekIndex(new RealDate(2026, 9, 19 + i))), rot: M.D.rotateWeekdays(['日', '一', '二', '三', '四', '五', '六']), first: M.D.getFirstDayOfMonth(9, 2026) }; }));
}

// ───────────────────────── 7. 跑两边、比 ─────────────────────────
const errored = r => !!r?.res?.__err;
/** 只打第一处不同附近：整份结果动辄几万字，截开头看不到差在哪 */
function excerpt(a, b) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const cut = s => s.slice(Math.max(0, i - 80), i + 160);
  return `    A: …${cut(a)}\n    B: …${cut(b)}`;
}

const RA = {}, RB = {}, touched = new Set();
let plan;
for (const [variant, env] of Object.entries(VARIANTS)) {
  const tag = variant ? '-solo' : '';
  const MA = await bundle(tree(treeA), `A${tag}`, env);
  const MB = await bundle(tree(treeB), `B${tag}`, env);
  plan ??= fuzzPlan(MA, MB);
  for (const [M, side, into] of [[MA, 'a', RA], [MB, 'b', RB]]) {
    const { out, touched: t } = await runProbes(M, variant, variant ? [] : plan.plan, side);
    Object.assign(into, out);
    t.forEach(x => touched.add(x));
  }
}

const diffs = [], dead = [], thrown = new Map();
for (const k of Object.keys(RA)) {
  const { hollow = [], ...a } = RA[k], { hollow: _h, ...b } = RB[k];
  const isDirected = k[0] === '@';
  if (isDirected && (a.missing.length || b.missing.length)) {
    dead.push(`${k.slice(1)}：${[['A', a], ['B', b]].filter(([, r]) => r.missing.length).map(([t, r]) => `${t} 里没有导出 ${r.missing.join('、')}`).join('；')}`);
    continue;
  }
  if (isDirected && errored(a) && errored(b)) { dead.push(`${k.slice(1)}：两边都抛错 —— ${a.res.__err}`); continue; }
  // 只看 A：B 上变空而 A 没有，是行为差异，下面会比出来
  if (hollow.length) { dead.push(`${k.slice(1)}：没走到要比的那段 —— ${hollow.join('、')}`); continue; }
  if (!isDirected) {
    const fn = k.replace(/[#:].*$/, '');
    thrown.set(fn, (thrown.get(fn) ?? true) && errored(a) && errored(b));
  }
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) diffs.push(`~ ${k}\n${excerpt(sa, sb)}`);
}
fs.writeFileSync(path.join(OUT, 'pure-A.json'), JSON.stringify(RA));
fs.writeFileSync(path.join(OUT, 'pure-B.json'), JSON.stringify(RB));

const alwaysThrown = [...thrown].filter(([, all]) => all).map(([fn]) => fn);
const uncompared = alwaysThrown.filter(fn => !touched.has(fn));
const count = [...Object.keys(RA)].filter(k => k[0] === '@').length;
console.log(diffs.slice(0, 40).join('\n'));
if (diffs.length > 40) console.log(`…… 还有 ${diffs.length - 40} 处`);
if (plan.removed.length) console.log(`B 里不再有的导出（应与本批删除清单一致）：${plan.removed.join(', ')}`);
if (plan.added.length) console.log(`B 里新增的导出（没有旧的可比）：${plan.added.join(', ')}`);
if (plan.resigned.length) console.log(`签名变了，按形参名对上再喂的：\n  ${plan.resigned.join('\n  ')}`);
if (alwaysThrown.length) console.log(`随机喂参数时每次都抛错、靠定向探针比的：${alwaysThrown.filter(fn => touched.has(fn)).join(', ') || '无'}`);
if (uncompared.length) console.log(`随机喂参数时每次都抛错、也没有定向探针碰过的（等于没比，动到它们先补探针）：${uncompared.join(', ')}`);
if (dead.length) console.log(`✗ 这些定向探针什么也没比到，先改 pure-diff.mjs 里的探针再看结果：\n  ${dead.join('\n  ')}`);
console.log(`== 探针 ${Object.keys(RA).length} 个（定向 ${count} 个）· 行为差异 ${diffs.length} 个 · 失效的定向探针 ${dead.length} 个 ==`);
fs.writeFileSync(AT, '跑完');
process.exit(diffs.length || dead.length ? 1 : 0);
