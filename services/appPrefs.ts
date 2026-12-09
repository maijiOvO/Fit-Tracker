/**
 * 首选项容器 appPrefs：一个对象、一个时间戳，随 prefs 同步（审查 2026-10-06「首选项 · 同步怎么存」）。
 *
 * 为什么不塞进已有的 prefs 块：customTags / exerciseOverrides 等共用一个 prefsLastUpdateMs、整块比谁新，
 * 在手机上切一次单位，电脑上的标签改动就会被盖掉（反过来单位被翻回去，unit-lang-sync-revert 就是这么来的）。
 * 以后的首选项都往这个对象里加字段，不再新增同步 key；加字段不用动读 / 写 / 合并三处。
 *
 * 单位、语言迁进来了。旧字段 fitlog_unit / fitlog_lang 照写（UserSettingsContext 首帧读它们，
 * 没升级的设备也只认它们），但胜负按这里的时间戳定。
 */
import { storage } from './appStorage';
import { isDemo, isSolo } from './appEnv';
import { Language } from '../types';
import { ADDON_EACH_MAX, ADDON_MAX, foldAddons, type AddonSpec, type GymProfile, type IncSpec, type Rig } from '../src/utils/loadable';

export interface AppPrefs {
  unit?: 'kg' | 'lbs';
  lang?: string;
  /** ±步长（当前重量单位下的数），kg / lbs 共用一个数（2026-10-06 用户定） */
  weightStep?: number;
  /** 手动加一档递减时每档降多少（当前重量单位下的数），同样 kg / lbs 共用 */
  dropStep?: number;
  /** 没配置过、也从没记过的有氧动作默认记哪几项（改它之前，记过的先由 pinCardioMetrics 钉在旧值上；导入的见 mergeImportSeeds） */
  cardioMetrics?: string[];
  /** 距离单位，和重量单位分开。存储固定 km、km/h，显示时换算 */
  distUnit?: 'km' | 'mi';
  /** 每周从周一还是周日开始（热力图、时间线周视图、日历） */
  weekStart?: 'mon' | 'sun';
  /**
   * 「杠铃片」馆档案（2026-10-18）：馆名 → 有哪些片、龙门架 / 器械 / 哑铃各一档多重。
   * 馆名就是训练上记的 WorkoutSession.gym（字面量）。整个对象跟 appPrefs 一起同步，不新增同步键。
   */
  /** 馆档案；'' 是改名留下的墓碑（按馆名合并时压住另一台设备上的旧名，读的时候丢掉） */
  gyms?: Record<string, GymProfile | ''>;
  /** 这个馆的这个动作（某个做法）单独设的一档：键「馆名|动作定义 id|做法 id」 */
  gymOverrides?: Record<string, IncSpec>;
  /**
   * 这个馆的这台器械是插销还是挂片（2026-10-20，design-plates.md「换馆重量」A2）：键同 gymOverrides。
   * 只存和动作库不同的；'' 是「恢复动作库」的墓碑（按键合并时要靠它压住另一边的旧值）。
   */
  gymKinds?: Record<string, GymKind | ''>;
  /** 本馆备注（B）：键同 gymOverrides；'' 是清空的墓碑 */
  gymNotes?: Record<string, string>;
  /**
   * 挂片式器械的自重（滑台 / 史密斯杠，2026-10-20）：键同 gymOverrides，带单位；'' 是清空的墓碑。
   * 默认只做参考；counted 时当空杠算进记录和取整（2026-11-08 用户定：史密斯这种杠上标了重量的，
   * 用户自己选算不算；滑台 / 杠杆器械的「自重」和实际吃到的差远，照旧只做参考）。可以是 0 或负数（带配重平衡的史密斯）。
   */
  gymTares?: Record<string, TareSpec | ''>;
  /**
   * 这个馆存的几种刻度（2026-11-10）：键见 loadable.rigListKey —— 配重片的形式「馆名|~stack」全馆共用，哑铃等「馆名|器材 id」；
   * 2026-11-18 前配重片存在「馆名|器材 id」「馆名|器材 id|动作 id」，读的时候折进来（loadable.rigsOf）。
   * 按键合并（新的一边整张列表赢）；删光＝空数组，照样压住另一边的旧列表。
   */
  gymRigs?: Record<string, Rig[]>;
  /** 这个动作在这个馆上次用的哪一台：键同 gymOverrides，值是台子 id；'' 是「回到馆默认」的墓碑 */
  gymRigPick?: Record<string, string>;
  /** 这个馆的加片（2026-11-30，loadable.AddonSpec）：键「馆名|~addon」，全馆的配重片动作共用；'' 是清掉的墓碑 */
  gymAddons?: Record<string, AddonSpec | ''>;
  /** 这个动作在这个馆挂几块加片：键同 gymOverrides；存 0…上限，读的时候只看是否 >0（用不用加片）；'' 只在改馆名时当墓碑 */
  gymAddonPick?: Record<string, number | ''>;
  /**
   * 「按动作」顶上的特别关注（2026-10-20）：动作的稳定键「定义 id|做法 id」，最多 4 个、按显示顺序。
   * 没设过（undefined）＝自动取三大项；设成空数组＝用户清空了。存 id 不存名字：改名、切语言都不失效。
   */
  featuredLifts?: string[];
  /**
   * 训练目标的手动顺序（2026-12-07）：目标 id，按显示顺序。只管没达成过的那一段；不在表里的按创建先后跟在后面，
   * 已经删掉的 id 留在里面也无妨（读时对不上就跳过）。存这里不存进每条目标：拖一次要抬好几行的 updatedAt，会盖掉另一台对同一条的编辑。
   */
  goalOrder?: string[];
  /** 特别关注按什么算：做过的最重一组，还是估算 1RM（看自己的极限大概在哪） */
  featuredMode?: 'weight' | 'e1rm';
  /**
   * 添加动作时连带上次的交替搭档（2026-11-02）：动作上次是在动作组合里练的，就把同组的其他动作一起建出来、
   * 从计划开练也照上次排成动作组合。不写＝开。关掉只影响这两条路，「再练一次」整场复制照原样。
   */
  inheritAltGroup?: boolean;
  /**
   * 自建记录项的定义（2026-11-29）：键是记录项的键「custom_名字」，所有动作共用（同名＝同一个东西）。
   * 没有这一项＝没设过：按「只记录不比」，记录项设置里标「未设方向」。按键合并，没有删除。
   */
  metricDefs?: Record<string, MetricDef>;
  /**
   * 改一组带动后面的组（2026-11-30 用户定：11-23 删掉的跟随改成每个记录项自己开关）：打开了的记录项的键
   * （weight / reps / duration / distance / speed / custom_名字）。不写＝全关，改一组只改这一组。规则见 workbench.applySetUpdate。
   */
  followMetrics?: string[];
  /**
   * 动作组合清单（2026-12-05）：键是成员签名（utils/altCombos.comboSig），计划页「动作组合」子页管理，选动作时的搭配读它。
   * 训练里这样练过的自动收进来（collectAltCombos）；删掉的留着 gone 的条目，压住更早的历史，之后又这样练了一次才回来。
   * 按条目的 at 合并（mergeAppPrefs），不跟容器时间戳走：自动收录不是用户改首选项，不能借它赢下整块。
   */
  altCombos?: Record<string, AltComboEntry>;
  /**
   * 只出一次的新手指引看过了没有（2026-12-09，src/components/OnboardingTip.tsx 的清单）：键是指引 id，值是点「知道了」的时刻。
   * 按键合并、没有删除：哪台设备上看过，另一台就不再出。
   */
  seenTips?: Record<string, number>;
}

/** 清单里的一个成员。做法只在组里有同名成员时写（§12.10 左右分记，''＝标准）：不同名的搭档关系跟做法无关 */
export interface AltMember {
  name: string;
  variantId?: string;
  variantName?: string;
}
/** at＝最后一次这样练 / 手改 / 删除的时刻（ms）；成员按轮换的先后；name＝这个组起的名字（「腹肌撕裂者」） */
export interface AltComboEntry {
  members: AltMember[];
  at: number;
  gone?: true;
  name?: string;
}

/** 越大越好 / 越小越好 / 只记录不比（RPE、心率：没有「最好」，不画纪录线） */
export type MetricDir = 'up' | 'down' | 'none';
export interface MetricDef {
  dir: MetricDir;
  /** 只是显示用的文字，不做换算 */
  unit?: string;
}
export const METRIC_UNIT_MAX = 6;

export type GymKind = 'pin' | 'loaded';

/** 特别关注最多几个：三大项占 3 个，留 1 个给自己的重点动作 */
export const MAX_FEATURED = 4;

export const WEIGHT_STEP_OPTIONS = [1, 2.5, 5, 10] as const;
export const DROP_STEP_OPTIONS = [2.5, 5, 10, 15] as const;

/** 读取方一律经过这里拿默认值，AppPrefs 里只存用户改过的 */
const APP_PREF_DEFAULTS = {
  weightStep: 5,
  dropStep: 5,
  cardioMetrics: ['duration', 'distance'],
  distUnit: 'km',
  weekStart: 'mon',
  gyms: {},
  gymOverrides: {},
  gymKinds: {},
  gymNotes: {},
  gymTares: {},
  gymRigs: {},
  gymRigPick: {},
  gymAddons: {},
  gymAddonPick: {},
  followMetrics: [],
  featuredMode: 'weight',
  inheritAltGroup: true,
  metricDefs: {},
  altCombos: {},
  goalOrder: [],
  seenTips: {},
} as const satisfies Omit<Required<AppPrefs>, 'unit' | 'lang' | 'featuredLifts'>;

export type ResolvedAppPrefs = {
  weightStep: number;
  dropStep: number;
  cardioMetrics: string[];
  distUnit: 'km' | 'mi';
  weekStart: 'mon' | 'sun';
  gyms: Record<string, GymProfile>;
  gymOverrides: Record<string, IncSpec>;
  /** 墓碑已滤掉 */
  gymKinds: Record<string, GymKind>;
  gymNotes: Record<string, string>;
  gymTares: Record<string, TareSpec>;
  gymRigs: Record<string, Rig[]>;
  /** 墓碑已滤掉 */
  gymRigPick: Record<string, string>;
  /** 墓碑已滤掉 */
  gymAddons: Record<string, AddonSpec>;
  gymAddonPick: Record<string, number>;
  followMetrics: string[];
  /** null＝没设过，用默认（三大项） */
  featuredLifts: string[] | null;
  featuredMode: 'weight' | 'e1rm';
  goalOrder: string[];
  inheritAltGroup: boolean;
  metricDefs: Record<string, MetricDef>;
  /** 删掉的（gone）还在里面：收录要靠它压住旧历史，列出来给人看的走 utils/altCombos.liveAltCombos */
  altCombos: Record<string, AltComboEntry>;
  seenTips: Record<string, number>;
};

const isUnit = (u: unknown): u is 'kg' | 'lbs' => u === 'kg' || u === 'lbs';

/**
 * 单位 / 语言只认这几种写法（上架审查 i18n-settings#1）：手改或别家的备份里写成 'lb'、'EN' 原样套用，
 * 单位不是 kg/lbs 时每次启动都进错误页。恢复的入口、读存储、写存储都过这一对，认不出就当没有（沿用当前值）。
 */
export function unitOf(u: unknown): 'kg' | 'lbs' | undefined {
  const s = typeof u === 'string' ? u.trim().toLowerCase() : '';
  return s === 'kg' || s === 'kgs' ? 'kg' : s === 'lb' || s === 'lbs' ? 'lbs' : undefined;
}
export function langOf(l: unknown): Language | undefined {
  const s = typeof l === 'string' ? l.trim().toLowerCase() : '';
  return /^en/.test(s) ? Language.EN : s === 'cn' || /^zh/.test(s) ? Language.CN : undefined;
}

/**
 * 界面语言：存过合法值就用它；演示版英文；单机发行版第一次打开按系统语言（中文系统中文，其余英文）；自用版中文。
 * 首帧（UserSettingsContext）和崩溃兜底页共用，英文系统的用户崩了也看英文（上架审查 i18n-settings#3）。推断的不写回存储，改系统语言能跟着变。
 */
export function resolveLang(): Language {
  const saved = langOf(storage.getItem('fitlog_lang'));
  if (saved) return saved;
  if (isDemo()) return Language.EN;
  if (isSolo()) {
    const nav = typeof navigator !== 'undefined' ? navigator.language || '' : '';
    return /^zh/i.test(nav) ? Language.CN : Language.EN;
  }
  return Language.CN;
}

/**
 * 顶栏单位：存过合法值就用它；单机发行版第一次打开看系统地区（美国、利比里亚、缅甸用磅），其余公斤。
 * 新建第一个馆的片子默认跟它。推断的不写回存储：写了就成了「用户选过」，还会进备份和同步。
 */
export function resolveUnit(): 'kg' | 'lbs' {
  // 认不出的值（手改的备份恢复进来的怪东西）当没存过：原样套用每次启动都进错误页（上架审查 i18n-settings#1）
  const saved = unitOf(storage.getItem('fitlog_unit'));
  if (saved) return saved;
  const nav = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  return isSolo() && /[-_](US|LR|MM)\b/i.test(nav) ? 'lbs' : 'kg';
}
const isInc = (c: unknown): c is IncSpec =>
  !!c && typeof c === 'object' && typeof (c as IncSpec).v === 'number' && (c as IncSpec).v > 0 && isUnit((c as IncSpec).u);
/**
 * 换单位前那份（IncSpec.was）：只留刻度字段、坏了就丢掉这一项（丢了只是切回去时按换算，不还原）。
 * 不能留 id / n / 嵌套的 was：SavedRigs 会把还原出来的整份铺到台上
 */
function withCleanWas<T extends IncSpec>(c: T): T {
  if (c.was === undefined) return c;
  const { was, ...rest } = c;
  if (!isInc(was)) return rest as T;
  const num = (x: unknown) => (typeof x === 'number' && x > 0 ? x : undefined);
  const s = num(was.s);
  const e = num(was.e);
  return { ...rest, was: { v: was.v, u: was.u, ...(s ? { s } : {}), ...(e ? { e } : {}) } } as T;
}
/** 同步回来的档案缺字段 / 坏字段时整条丢掉（宁可用默认档位也不要拿 NaN 去取整） */
function cleanGyms(raw: unknown): Record<string, GymProfile> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, GymProfile> = {};
  for (const [name, g] of Object.entries(raw as Record<string, any>)) {
    if (!g || !isUnit(g.plateUnit) || !Array.isArray(g.plates) || !isInc(g.cable) || !isInc(g.machine) || !isInc(g.dumbbell)) continue;
    const plates = g.plates.filter((p: unknown) => typeof p === 'number' && p > 0);
    if (!plates.length) continue;
    out[name] = {
      plateUnit: g.plateUnit,
      plates,
      cable: withCleanWas(g.cable),
      machine: withCleanWas(g.machine),
      dumbbell: withCleanWas(g.dumbbell),
      // 壶铃一档是后加的：旧档案没有，坏了也只丢这一项
      ...(isInc(g.kettlebell) ? { kettlebell: withCleanWas(g.kettlebell) } : {}),
      ...(isInc(g.fixedBar) ? { fixedBar: withCleanWas(g.fixedBar) } : {}),
    };
  }
  return out;
}
function cleanOverrides(raw: unknown): Record<string, IncSpec> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, c]) => isInc(c))) as Record<string, IncSpec>;
}
/** 台子列表：坏的那一台丢掉，别的照留 */
function cleanRigs(raw: unknown): Record<string, Rig[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, Rig[]> = {};
  for (const [k, list] of Object.entries(raw as Record<string, unknown>))
    if (Array.isArray(list))
      out[k] = list
        .filter((r): r is Rig => isInc(r) && isText((r as Rig).id))
        .map(withCleanWas);
  return out;
}

/** 按键表：只留合法值，墓碑 '' 当作没有 */
function cleanKeyed<T>(raw: unknown, ok: (v: unknown) => v is T): Record<string, T> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([, v]) => v !== '' && ok(v))) as Record<string, T>;
}
const isStamp = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isGymKind = (v: unknown): v is GymKind => v === 'pin' || v === 'loaded';
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
/** 加片：每块的上限按它自己的单位（设置的框用同一个数，框里填得进的这里都留得住，上架审查 gap-3#5） */
const isAddon = (v: unknown): v is AddonSpec => {
  const a = v as AddonSpec;
  return !!a && typeof a === 'object' && isUnit(a.u) && typeof a.v === 'number' && a.v > 0 && a.v <= ADDON_EACH_MAX[a.u] && Number.isInteger(a.n) && a.n >= 1 && a.n <= ADDON_MAX;
};
const isAddonCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= ADDON_MAX;
const isMetricDef = (v: unknown): v is MetricDef => {
  const d = v as MetricDef;
  return !!d && typeof d === 'object' && (d.dir === 'up' || d.dir === 'down' || d.dir === 'none') && (d.unit === undefined || (isText(d.unit) && d.unit.length <= METRIC_UNIT_MAX));
};
export const isAltCombo = (v: unknown): v is AltComboEntry => {
  const e = v as AltComboEntry;
  return (
    !!e && typeof e === 'object' && Number.isFinite(e.at) && (e.gone === undefined || e.gone === true) && (e.name === undefined || typeof e.name === 'string') &&
    Array.isArray(e.members) && e.members.length >= 2 &&
    e.members.every(m => !!m && isText(m.name) && (m.variantId === undefined || typeof m.variantId === 'string') && (m.variantName === undefined || typeof m.variantName === 'string'))
  );
};
/** 挂片式器械的自重：v / u 同 IncSpec（可为 0 或负数）；counted＝算进记录（没有＝只做参考） */
export interface TareSpec extends IncSpec {
  counted?: boolean;
}
/** 器械自重的上限（按这一项自己的单位）：PlateGlyph 的自重框用同一个数，框里填得进的这里都留得住（上架审查 gap-3#5） */
export const TARE_MAX = 500;
const isTare = (c: unknown): c is TareSpec =>
  !!c && typeof c === 'object' && Number.isFinite((c as IncSpec).v) && Math.abs((c as IncSpec).v) <= TARE_MAX && isUnit((c as IncSpec).u);

export function resolveAppPrefs(raw: AppPrefs | undefined): ResolvedAppPrefs {
  const num = (v: unknown, d: number) => (typeof v === 'number' && v > 0 ? v : d);
  // 11-30 前挂在形式上的加片先折成馆的（另一台没升级的设备同步过来的也走这里）
  const p = raw && foldAddons(raw);
  return {
    weightStep: num(p?.weightStep, APP_PREF_DEFAULTS.weightStep),
    dropStep: num(p?.dropStep, APP_PREF_DEFAULTS.dropStep),
    cardioMetrics:
      Array.isArray(p?.cardioMetrics) && p.cardioMetrics.length
        ? p.cardioMetrics
        : [...APP_PREF_DEFAULTS.cardioMetrics],
    distUnit: p?.distUnit === 'mi' ? 'mi' : 'km',
    weekStart: p?.weekStart === 'sun' ? 'sun' : 'mon',
    gyms: cleanGyms(p?.gyms),
    gymOverrides: cleanOverrides(p?.gymOverrides),
    gymKinds: cleanKeyed(p?.gymKinds, isGymKind),
    gymNotes: cleanKeyed(p?.gymNotes, isText),
    gymTares: cleanKeyed(p?.gymTares, isTare),
    gymRigs: cleanRigs(p?.gymRigs),
    gymRigPick: cleanKeyed(p?.gymRigPick, isText),
    gymAddons: cleanKeyed(p?.gymAddons, isAddon),
    gymAddonPick: cleanKeyed(p?.gymAddonPick, isAddonCount),
    followMetrics: Array.isArray(p?.followMetrics) ? p.followMetrics.filter(isText) : [],
    featuredLifts: Array.isArray(p?.featuredLifts)
      ? p.featuredLifts.filter((k): k is string => typeof k === 'string').slice(0, MAX_FEATURED)
      : null,
    featuredMode: p?.featuredMode === 'e1rm' ? 'e1rm' : 'weight',
    goalOrder: Array.isArray(p?.goalOrder) ? p.goalOrder.filter(isText) : [],
    inheritAltGroup: p?.inheritAltGroup !== false,
    metricDefs: cleanKeyed(p?.metricDefs, isMetricDef),
    altCombos: cleanKeyed(p?.altCombos, isAltCombo),
    seenTips: cleanKeyed(p?.seenTips, isStamp),
  };
}

const KEY = 'fitlog_app_prefs';
const TS_KEY = 'fitlog_app_prefs_last_update';

export function readAppPrefs(): { appPrefs?: AppPrefs; appPrefsUpdatedMs: number } {
  let appPrefs: AppPrefs | undefined;
  try {
    const raw = storage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) appPrefs = parsed as AppPrefs;
  } catch {
    appPrefs = undefined;
  }
  const appPrefsUpdatedMs = Number.parseInt(storage.getItem(TS_KEY) || '0', 10) || 0;
  return { appPrefs, appPrefsUpdatedMs };
}

export function writeAppPrefs(appPrefs: AppPrefs | undefined, appPrefsUpdatedMs: number): void {
  resolvedCache = null;
  if (appPrefs) storage.setItem(KEY, JSON.stringify(appPrefs));
  else storage.removeItem(KEY);
  if (appPrefsUpdatedMs) storage.setItem(TS_KEY, String(appPrefsUpdatedMs));
  else storage.removeItem(TS_KEY);
}

let resolvedCache: ResolvedAppPrefs | null = null;

/**
 * 当前生效的首选项（带默认值）。给拿不到 React context 的纯函数用（格式化、单位标签）；
 * 组件里用 UserSettingsContext 的 appPrefs，改了才会重渲染。
 */
export function appPrefsNow(): ResolvedAppPrefs {
  if (!resolvedCache) resolvedCache = resolveAppPrefs(readAppPrefs().appPrefs);
  return resolvedCache;
}

/** 切数据环境后存储换了一套，缓存作废 */
export function invalidateAppPrefsCache(): void {
  resolvedCache = null;
}

/**
 * 改按键表（gymKinds / gymNotes / gymTares / gymRigPick / gymAddons / gymAddonPick / metricDefs）里的一条：在**存储里的原表**上改（保留墓碑），value 为 '' 表示删除。
 * 原来没有这个键、又要删 → 不写墓碑（另一边也没有）。返回给 changeAppPrefs 的补丁。
 */
export function keyedPatch<F extends 'gymKinds' | 'gymNotes' | 'gymTares' | 'gymRigPick' | 'gymAddons' | 'gymAddonPick' | 'metricDefs' | 'seenTips'>(
  field: F,
  key: string,
  value: string | number | TareSpec | AddonSpec | MetricDef,
): Pick<AppPrefs, F> {
  const raw = (readAppPrefs().appPrefs?.[field] ?? {}) as Record<string, unknown>;
  const next = { ...raw };
  if (value === '' && !(key in raw)) return { [field]: next } as Pick<AppPrefs, F>;
  next[key] = value;
  return { [field]: next } as Pick<AppPrefs, F>;
}

/**
 * 动作设置「自定义」表单新添一项时写定义的补丁。内置项没有定义；同名定义已经有了就不写（X1-01）：
 * 单位和方向是这一项在所有动作上共用的，改它只走点已有项进去的编辑表单（那里写明影响几个动作）。
 */
export function addMetricDefPatch(key: string, def: MetricDef): Pick<AppPrefs, 'metricDefs'> {
  return !key.startsWith('custom_') || readAppPrefs().appPrefs?.metricDefs?.[key] ? {} : keyedPatch('metricDefs', key, def);
}

/** 清掉几项自建记录项的定义（写墓碑，另一台设备的旧定义合并不回来），「带动后面的组」里的开关一起摘掉 */
export function removeMetricDefsPatch(keys: string[]): Pick<AppPrefs, 'metricDefs' | 'followMetrics'> {
  const stored = readAppPrefs().appPrefs;
  const defs: Record<string, unknown> = { ...(stored?.metricDefs ?? {}) };
  for (const k of keys) if (defs[k]) defs[k] = '';
  const follow = stored?.followMetrics ?? [];
  return {
    metricDefs: defs as Record<string, MetricDef>,
    ...(follow.some(k => keys.includes(k)) ? { followMetrics: follow.filter(k => !keys.includes(k)) } : {}),
  };
}

/**
 * 新建动作时就选好在这个馆用哪一台（2026-11-10）：还没存的那台（弹窗里现给的另一种单位）顺手存进列表。
 * machineKey：馆|动作|做法。返回给 changeAppPrefs 的补丁。
 */
export function rigPickPatch(rigs: Record<string, Rig[]>, listKey: string, rig: Rig, machineKey: string): Pick<AppPrefs, 'gymRigs' | 'gymRigPick'> {
  const list = rigs[listKey] ?? [];
  return {
    gymRigs: { ...rigs, [listKey]: list.some(r => r.id === rig.id) ? list : [...list, rig] },
    ...keyedPatch('gymRigPick', machineKey, rig.id),
  };
}

/**
 * 存一个馆的档案（renamedFrom：这次顺手把它从这个名字改过来，2026-10-21 用户要的改名）。
 * 在**存储里的原表**上改：上下文里的馆表是洗过的、没有墓碑，拿它整张写回会把墓碑冲掉。
 * 改名时：档案挪到新名字、旧名字留墓碑 ''；这个馆每台器械的设置（键 `馆|动作|做法`）一起挪到新名字，
 * 一档多重整块取新的一边、直接改键；器械形式 / 本馆备注 / 空载 / 选的哪一台按键合并，旧键写墓碑压住另一台设备上的旧值；
 * 存的几台（键 `馆|~stack` / `馆|器材`，以及 2026-11-18 前的 `馆|器材|动作`）挪到新名字，旧键留空列表。
 * 纯函数（raw 由调用方给），prefs-check 直接测；历史训练上的馆名由调用方另改。
 * 前提：馆名不含半角「|」（gymNameIssue 拦），否则「A」改名会把「A|B」的设置当成自己的一起挪走。
 */
export function renameGymIn(
  raw: AppPrefs | undefined,
  name: string,
  profile: GymProfile,
  renamedFrom?: string,
): Pick<AppPrefs, 'gyms'> & Partial<Pick<AppPrefs, 'gymOverrides' | 'gymKinds' | 'gymNotes' | 'gymTares' | 'gymRigs' | 'gymRigPick' | 'gymAddons' | 'gymAddonPick'>> {
  const gyms: Record<string, GymProfile | ''> = { ...(raw?.gyms ?? {}), [name]: profile };
  if (!renamedFrom || renamedFrom === name) return { gyms };
  gyms[renamedFrom] = '';
  const pre = `${renamedFrom}|`;
  const moved = (k: string) => `${name}|${k.slice(pre.length)}`;
  const overrides: Record<string, IncSpec> = {};
  for (const [k, v] of Object.entries(raw?.gymOverrides ?? {})) overrides[k.startsWith(pre) ? moved(k) : k] = v;
  const rekey = <T,>(src: Record<string, T | ''> | undefined) => {
    const out: Record<string, T | ''> = { ...(src ?? {}) };
    for (const [k, v] of Object.entries(src ?? {})) {
      if (!k.startsWith(pre)) continue;
      out[k] = '';
      if (v !== '') out[moved(k)] = v;
    }
    return out;
  };
  const rigs: Record<string, Rig[]> = { ...(raw?.gymRigs ?? {}) };
  for (const [k, v] of Object.entries(raw?.gymRigs ?? {})) {
    if (!k.startsWith(pre)) continue;
    rigs[k] = [];
    if (v.length) rigs[moved(k)] = v;
  }
  return {
    gyms,
    gymOverrides: overrides,
    gymKinds: rekey(raw?.gymKinds) as AppPrefs['gymKinds'],
    gymNotes: rekey(raw?.gymNotes) as AppPrefs['gymNotes'],
    gymTares: rekey(raw?.gymTares) as AppPrefs['gymTares'],
    gymRigs: rigs,
    gymRigPick: rekey(raw?.gymRigPick) as AppPrefs['gymRigPick'],
    gymAddons: rekey(raw?.gymAddons) as AppPrefs['gymAddons'],
    gymAddonPick: rekey(raw?.gymAddonPick) as AppPrefs['gymAddonPick'],
  };
}

/**
 * 删掉一个馆的档案和它每台器械的设置（并入另一个馆也走它：目标馆的档案和设置原样，源馆的不挪过去——
 * 两个馆的片子、刻度本来就不一样，挪过去只会盖掉目标馆调好的）。档案和各张按键表写墓碑压住另一台设备上的旧值，
 * 存的几台留空列表，gymOverrides 整块取新的一边、直接删键。纯函数，同 renameGymIn；历史训练上的馆名由调用方另改。
 */
export function dropGymIn(raw: AppPrefs | undefined, name: string): ReturnType<typeof renameGymIn> {
  const pre = `${name}|`;
  const tomb = <T,>(src: Record<string, T | ''> | undefined) =>
    Object.fromEntries(Object.entries(src ?? {}).map(([k, v]) => [k, k.startsWith(pre) ? '' : v])) as Record<string, T | ''>;
  return {
    gyms: { ...(raw?.gyms ?? {}), [name]: '' },
    gymOverrides: Object.fromEntries(Object.entries(raw?.gymOverrides ?? {}).filter(([k]) => !k.startsWith(pre))),
    gymKinds: tomb(raw?.gymKinds) as AppPrefs['gymKinds'],
    gymNotes: tomb(raw?.gymNotes) as AppPrefs['gymNotes'],
    gymTares: tomb(raw?.gymTares) as AppPrefs['gymTares'],
    gymRigs: Object.fromEntries(Object.entries(raw?.gymRigs ?? {}).map(([k, v]) => [k, k.startsWith(pre) ? [] : v])),
    gymRigPick: tomb(raw?.gymRigPick) as AppPrefs['gymRigPick'],
    gymAddons: tomb(raw?.gymAddons) as AppPrefs['gymAddons'],
    gymAddonPick: tomb(raw?.gymAddonPick) as AppPrefs['gymAddonPick'],
  };
}

/**
 * 并入动作时把源动作的馆设置复制到目标上（审查 C31）：键「馆|定义 id|做法 id」（gymOverrides 还有「…|one」）里的
 * 「|源 id|做法」换成 moves 给的「|目标 id|做法」，其余原样。只复制不移动：源键留着，拆回时自然恢复，不写反向迁移；
 * 墓碑 '' 不复制；目标键已有值不覆盖。gymRigs 按全馆或器材存，跟动作无关，不用动。
 * 纯函数，同 renameGymIn；用户点并入的那次手势里调一次（不在启动时迁移，「读时合并，不写迁移」的既定做法）。
 */
export function copyMachineKeysIn(
  raw: AppPrefs | undefined,
  moves: [string, string][],
): Partial<Pick<AppPrefs, 'gymOverrides' | 'gymKinds' | 'gymNotes' | 'gymTares' | 'gymRigPick' | 'gymAddonPick'>> {
  const to = new Map(moves);
  const moved = (k: string): string | null => {
    const i = k.indexOf('|');
    if (i < 0) return null;
    const one = k.endsWith('|one') && k.split('|').length === 4 ? '|one' : '';
    const seg = k.slice(i, k.length - one.length);
    const dst = to.get(seg);
    return dst ? k.slice(0, i) + dst + one : null;
  };
  const copy = <T,>(src: Record<string, T> | undefined) => {
    if (!src) return undefined;
    let out: Record<string, T> | undefined;
    for (const [k, v] of Object.entries(src)) {
      const nk = moved(k);
      if (!nk || (v as unknown) === '' || Object.prototype.hasOwnProperty.call(src, nk)) continue;
      out ??= { ...src };
      out[nk] = v;
    }
    return out;
  };
  const patch: ReturnType<typeof copyMachineKeysIn> = {};
  const o = copy(raw?.gymOverrides);
  if (o) patch.gymOverrides = o;
  const k = copy(raw?.gymKinds);
  if (k) patch.gymKinds = k;
  const n = copy(raw?.gymNotes);
  if (n) patch.gymNotes = n;
  const t = copy(raw?.gymTares);
  if (t) patch.gymTares = t;
  const p = copy(raw?.gymRigPick);
  if (p) patch.gymRigPick = p;
  const a = copy(raw?.gymAddonPick);
  if (a) patch.gymAddonPick = a;
  return patch;
}

/** 存一个馆的档案（可带改名）：读存储里的原表，返回给 changeAppPrefs 的补丁 */
/** 同 gymSavePatch：在存储里的原表上删（保留别的墓碑） */
export function gymDropPatch(name: string) {
  return dropGymIn(readAppPrefs().appPrefs, name);
}

export function gymSavePatch(name: string, profile: GymProfile, renamedFrom?: string) {
  return renameGymIn(readAppPrefs().appPrefs, name, profile, renamedFrom);
}

/** 用户改了某项首选项：并进对象、打时间戳。推送由调用方排（scheduleDebouncedFitlogPush） */
export function recordAppPrefs(patch: AppPrefs): void {
  const { appPrefs } = readAppPrefs();
  // 顺手把 11-30 前挂在形式上的加片写成馆的：不然这次改掉 / 删掉那种形式，折出来的加片就跟着没了
  writeAppPrefs(foldAddons({ ...(appPrefs ?? {}), ...patch }), Date.now());
}

/**
 * 系统改动作组合清单（自动收录、撤销后重打时刻）：只换这一张表，容器时间戳不动。
 * 用户在计划页手改走 changeAppPrefs。两条路写进去的条目都自带 at，合并只看它。
 */
export function writeAltCombos(altCombos: Record<string, AltComboEntry>): void {
  const { appPrefs, appPrefsUpdatedMs } = readAppPrefs();
  writeAppPrefs({ ...(appPrefs ?? {}), altCombos }, appPrefsUpdatedMs);
}

/**
 * 合并两边的 appPrefs：时间戳新的一方整体赢，它没有的字段用另一方的补（旧设备的对象字段可能更少）。
 * 两边都没有 → undefined（调用方退回旧口径）。
 */
export function mergeAppPrefs(
  local: AppPrefs | undefined,
  localMs: number,
  remote: AppPrefs | undefined,
  remoteMs: number,
): { appPrefs?: AppPrefs; appPrefsUpdatedMs: number } {
  if (!local && !remote) return { appPrefs: undefined, appPrefsUpdatedMs: Math.max(localMs, remoteMs) };
  const remoteWins = !!remote && (!local || remoteMs > localMs);
  const appPrefs: AppPrefs = remoteWins ? { ...(local ?? {}), ...remote } : { ...(remote ?? {}), ...local };
  // 馆档案按馆名合并（同名冲突新的一边赢）：appPrefs 整块按时间戳取一边，另一台设备只是切了下单位，
  // 就会用它那张旧表把这边新加的馆整张盖掉（2026-10-18 审查）。馆档案没有删除；改名在旧名字上留墓碑 ''，
  // 新的一边带着墓碑就压住另一边的旧档案（读的时候 cleanGyms 丢掉 ''）。
  // gymOverrides 有「恢复馆默认」（删键），并集会把删掉的复活，所以仍整块取新的一边。
  if (local?.gyms || remote?.gyms) {
    const older = remoteWins ? local?.gyms : remote?.gyms;
    const newer = remoteWins ? remote?.gyms : local?.gyms;
    appPrefs.gyms = { ...(older ?? {}), ...(newer ?? {}) };
  }
  // 器械形式、本馆备注、空载同理按键合并（2026-10-20）；它们有删除，删除写成墓碑 ''，按键比时照样压住旧的一边。
  // 存的几台、选的哪一台也一样（2026-11-10）：台子按「馆|器材」整张列表取新的一边，删光是空数组。
  // 自建记录项的定义同理（两台设备各定义了一个，不能互相盖掉）
  for (const f of ['gymKinds', 'gymNotes', 'gymTares', 'gymRigs', 'gymRigPick', 'gymAddons', 'gymAddonPick', 'metricDefs', 'seenTips'] as const) {
    if (!local?.[f] && !remote?.[f]) continue;
    const older = remoteWins ? local?.[f] : remote?.[f];
    const newer = remoteWins ? remote?.[f] : local?.[f];
    (appPrefs as Record<string, unknown>)[f] = { ...(older ?? {}), ...(newer ?? {}) };
  }
  // 动作组合清单按条目的 at 取新的（删除也是一条带 at 的条目），跟哪边的容器新无关：
  // 另一台设备只是切了下单位，不能用它那张旧清单把这边刚删的带回来，也不能把这边刚收录的盖掉
  // 两边先各自洗一遍（同读首选项那一层）：脏条目不参加比较 —— 某键是 null 一比就抛、之后每次拉取都失败；
  // 缺成员的条目时刻再大也不能压掉另一边好的那条
  if (local?.altCombos || remote?.altCombos) {
    const out = cleanKeyed(remote?.altCombos, isAltCombo);
    for (const [k, e] of Object.entries(cleanKeyed(local?.altCombos, isAltCombo))) {
      const r = out[k];
      if (!r || !(r.at > e.at)) out[k] = e;
    }
    appPrefs.altCombos = out;
  }
  return { appPrefs, appPrefsUpdatedMs: Math.max(localMs, remoteMs) };
}
