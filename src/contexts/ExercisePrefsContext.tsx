/**
 * 动作偏好与定制 Context
 * 集中管理所有 localStorage 驱动的「偏好类」状态及其相关 helpers：
 *  - 自定义标签 / 自定义动作 / 动作备注 / 维度配置 / 星标
 *  - 动作覆盖（重命名 / 隐藏 / 修改标签）/ 标签重命名覆盖
 *  - 名称解析 / 标签名解析 / 维度查询 / 标签 + 动作管理函数
 *  - 与远端 snapshot 同步用的 applyPrefsFromSnapshot
 *
 * 该 Context 不依赖 WorkoutContext，所有依赖 workouts 的派生数据由 useExerciseStats 提供。
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo, useRef,
  useState,
  ReactNode,
} from 'react';
import { ExerciseDefinition, ExerciseVariant, Language } from '../../types';
import { translations } from '../../translations';
import { nextTagOverrides, systemTagName } from '../utils/tagRename';
import { BODY_PARTS, BODY_REGIONS, DEFAULT_EXERCISES } from '../constants/exercises';
import { signedLoadIn } from '../utils/load';
import { mergeOverride, mergedName, mergedVariants } from '../utils/exerciseOverride';
import { plural } from '../utils/format';
import {
  BUILTIN_EQUIPMENT,
  attrsPatch,
  defaultResistance,
  effectiveResistance,
  regionList,
  regionsPatch,
  variantAttrs,
  type Resistance,
} from '../utils/exerciseAttrs';
import { migrateCableTags } from '../utils/cableTagMigration';
import { migrateWarmRegions } from '../utils/warmRegionMigration';
import { buildNameIndex, byDisplayName, findNameClash, nameClashText, ownValue, rawKeysIn, type NameClash } from '../utils/nameIndex';
import { fallbackMetricsOf, initialMetricsOf, listedCustomMetrics } from '../utils/metricDefaults';
import {
  canonicalLiftIdIn,
  stableIdIn,
  variantEntryIn,
  mergedChainOf,
  mergedSourcesByName,
  variantIdOfDef,
  variantLabelIn,
} from '../utils/liftIdentity';
import {
  mergeNamesOf,
  mergedSourcesIn,
  orphanMergesIn,
  planAddVariant,
  goneVariantsOf,
  isStandardWord,
  planGearVariant,
  planTagRenamed,
  variantNameStatus,
  planAbsorb,
  planMerge,
  planFoldVariant,
  planFoldVariantInto,
  planRenameVariantsNamed,
  writeDef,
  planRemoveVariant,
  planUnmerge,
  withVariantsIn,
  type LibState,
  sameName,
} from '../utils/exerciseMerge';
import { markPrefsUpdated } from '../../services/fitlogRemote';
import { scheduleDebouncedFitlogPush } from '../../services/fitlogSyncScheduler';
import type { FitlogSyncedPrefs } from '../../services/fitlogSnapshotTypes';
import { useUiOverlay } from './UiOverlayContext';
import { useUserSettingsContext } from './UserSettingsContext';
import { mergeEquipmentRigs, namedVariantUses, planBakeEquipmentName, planEquipmentToAttachment, planMergeEquipment, planVariantsToAttachment, resistancesUsing, tagImpact, type NamedVariantUse, type TagImpact } from '../utils/equipmentLib';
import { storage } from '../../services/appStorage';
import { appPrefsNow, copyMachineKeysIn, readAppPrefs } from '../../services/appPrefs';

/** 删得掉的几类标签：删之前的确认和删之后的提示按它说牵连到什么 */
type DeletableTag = 'bodyPart' | 'region' | 'equipment' | 'attachment';
const TAG_DELETE_TEXT: Record<DeletableTag, { noun: [string, string]; then: [string, string] }> = {
  bodyPart: { noun: ['部位', 'Part'], then: ['回到未分部位', 'move to no part'] },
  region: { noun: ['细分', 'Region'], then: ['回到未细分', 'go back to unassigned'] },
  equipment: { noun: ['器材', 'Gear'], then: ['改为无器材', 'lose their gear'] },
  attachment: { noun: ['配件', 'Attachment'], then: ['改为不用配件', 'lose the attachment'] },
};

/** 「N 个动作、M 个做法」，为零的不写；都是零返回 '' */
function usedText(impact: TagImpact, cn: boolean): string {
  return [
    impact.exercises ? (cn ? `${impact.exercises} 个动作` : `${impact.exercises} ${plural(impact.exercises, 'exercise')}`) : '',
    impact.variants ? (cn ? `${impact.variants} 个做法` : `${impact.variants} ${plural(impact.variants, 'variant')}`) : '',
  ]
    .filter(Boolean)
    .join(cn ? '、' : ' and ');
}

/** 确认框那一段：几句话拼成一行 */
const sentence = (parts: string[], cn: boolean) => parts.filter(Boolean).join(cn ? '；' : '; ') + (cn ? '。' : '.');

export interface CustomTag {
  id: string;
  name: string;
  /**
   * 'regionLayout'：某个部位的细分布局（列的顺序 + 删掉的系统细分），每个部位至多一条，
   * id 固定为 `regionLayout:<部位>`。放进 customTags 是为了不新增 prefs key（四处枚举）。
   */
  category: 'bodyPart' | 'equipment' | 'attachment' | 'region' | 'regionLayout';
  /** category='region' / 'regionLayout' 时：挂在哪个部位下（如 'subChest'） */
  parentPart?: string;
  /** category='bodyPart'：这个自建部位归哪个内置部位（没选过＝未归类；见 partGroupOf） */
  broadPart?: string;
  /** regionLayout：列的顺序（细分 id）；没列到的接在后面按默认。id 为 PART_ORDER_ID 的那条存部位顺序 */
  order?: string[];
  /** regionLayout：删掉（隐藏）的系统细分。动作上的引用不动，自然回未细分；恢复即回来 */
  hidden?: string[];
  /** equipment：这件自建器材的默认阻力（没写 = 不计重）。动作上还能再改 */
  resistance?: Resistance;
}

/** 部位顺序那条 regionLayout 的 id（不挂部位，layoutOf 按 parentPart 找，碰不到它） */
const PART_ORDER_ID = 'regionLayout:partOrder';

/** 动作（或它的某个做法）此刻生效的器材与阻力 */
export interface ExerciseAttrs {
  /** '' = 无器材（含引用的自建器材已被删） */
  equipment: string;
  resistance: Resistance;
  /** 配件：'' = 不用（含引用的配件已被删）。只说明挂的是什么，取整 / 选台不看它；attrsOf 总是给 */
  attachment?: string;
}

interface ExercisePrefsContextValue {
  /** ============ State ============ */
  customTags: CustomTag[];
  customExercises: ExerciseDefinition[];
  /**
   * 备注 / 维度配置 / 收藏都按名字存，存的是「当时」的名字（可能是旧名、可能是另一种语言）。
   * 这里给出去的是【按当前显示名归并过的视图】：键 = resolveName(原键)。
   * 所以读处一律拿 resolveName(...) 去查就对，跟语言、改没改过名都无关；
   * 存储里的原键不动（兼容旧数据），写入走下面的 actions，它们会找回原键。
   */
  exerciseNotes: Record<string, string>;
  exerciseMetricConfigs: Record<string, string[]>;
  starredExercises: Record<string, number>;
  exerciseOverrides: Record<string, Partial<ExerciseDefinition>>;

  /** ============ Helpers（纯函数） ============ */
  resolveName: (storedName: string) => string;
  /** 任意一个名字（原名 / 现名 / 曾用名，中英皆可）→ 它属于的动作定义；库里没有返回 undefined */
  findExerciseDef: (name: string) => ExerciseDefinition | undefined;
  /** 新建 / 改名动作撞没撞名（口径见 utils/nameIndex.findNameClash） */
  nameClashOf: (name: string, exceptId?: string) => NameClash | null;
  /** 部位下的细分：按用户排的列顺序（没排过：系统在前、自建在后），删掉的系统细分不在内 */
  regionsOf: (part: string) => { id: string; custom: boolean }[];
  /** 动作的做法（变体第一层，原练法）；不在库里的名字返回 [] */
  variantsOf: (exerciseName: string) => ExerciseVariant[];
  /**
   * 一条记录的做法 id：记录上写了就用；没写但记录里的名字是并进来的旧动作名 → 按 variantAliases 认；
   * 旧名的记录自带源动作自己的做法 → 「并入做法/源做法」（utils/liftIdentity.variantIdIn）。标准返回 undefined。
   */
  variantIdOf: (ex: { name: string; variantId?: string }) => string | undefined;
  /** 这个名字是并进来的旧动作的名字 → 它在目标上的做法 id；不是返回 undefined */
  mergeAliasOf: (name: string) => string | undefined;
  /** 稳定键「定义 id|做法 id」（库里没有的名字：「name:项目键」）：按动作分组、目标、特别关注都用它 */
  stableIdOf: (ex: { name: string; variantId?: string; variantName?: string }) => string;
  /** 存下来的旧稳定键 → 现在的稳定键（并入、补建自建动作之后，见 utils/liftIdentity.canonicalLiftIdIn） */
  canonicalLiftId: (key: string) => string;
  /** 已成孤儿的并入动作（已合并覆盖层）：做法被删了，来源还挂着 mergedInto */
  orphanMerges: ExerciseDefinition[];
  /**
   * 这个动作（这个做法）是不是按带正负的负荷记（自重类：辅助负、自重 0、负重正）。
   * 2026-10-23 起跟着阻力走：做法实际用的阻力是「自重」就带正负。传记录里的动作（带 variantId）才认得做法。
   */
  signedLoadOf: (ex: string | { name: string; variantId?: string }) => boolean;
  /** 「杠铃片」：这个动作用哪根杠；库里查不到的动作返回 undefined（= 标准杠） */
  barOf: (exerciseName: string) => import('../utils/plates').BarChoice | undefined;
  setBar: (exerciseName: string, bar: import('../utils/plates').BarChoice) => void;
  /** 改一个做法的细分（'' = 跟动作走） */
  updateVariant: (exerciseName: string, id: string, patch: Partial<Omit<ExerciseVariant, 'id'>>) => void;
  /** 改一个做法的器材与阻力（equipment '' = 跟动作走） */
  setVariantAttrs: (exerciseName: string, id: string, equipment: string, resistance?: Resistance) => void;
  /** 全部器材 id：内置在前、自建在后 */
  equipmentIds: string[];
  /** 全部配件 id（都是自建的） */
  attachmentIds: string[];
  /** 改动作（variantId 不给）或某个做法的配件：做法上 undefined＝跟动作走、''＝不用；动作上 '' / undefined＝不用 */
  setAttachment: (exerciseName: string, variantId: string | undefined, attachment: string | undefined) => void;
  /**
   * 动作（已合并覆盖层）或它某个做法此刻生效的器材与阻力：做法写了器材用做法的；
   * 引用的自建器材已被删 → 无器材；阻力按器材锁定 / 默认补齐。
   */
  attrsOf: (ex: ExerciseDefinition, variantId?: string) => ExerciseAttrs;
  /** 内置做法 name 留空（显示器材名）：把这类空名补成当前语言下的器材名 */
  withVariantNames: (list: ExerciseVariant[] | undefined) => ExerciseVariant[];
  /**
   * 并入另一个动作（2.5 整理用）：source 变成 target 的一个做法（带着 source 的细分和器材），source 从动作库消失。
   * 历史记录一条不改：source 的名字从此解析到 target、做法按 variantAliases 认；纪录也就并到 target 的那个做法下。
   * 按名字存的备注 / 记录项 / 收藏留在 source 名下不顶过去；馆设置在这一下复制到目标上（services/appPrefs.copyMachineKeysIn）。
   * 点错了用全局撤销，或在 target 的做法管理里拆回（unmergeExercise）。返回 false＝没并成。
   */
  mergeExerciseInto: (sourceId: string, targetId: string) => boolean;
  /** 并进这个动作、成了它这个做法的旧动作（做法管理里拆回用） */
  mergedSourcesOf: (exerciseName: string, variantId: string) => { id: string; name: string }[];
  /**
   * 把并入的动作拆回成独立动作：清掉它的并入 / 隐藏，目标的 variantAliases 去掉它的名字；做法留在目标上。
   * 并入之后新开的卡记的是目标现名（加动作、计划开练、复制为今天都换成了目标名），那些记录拆回后留在目标上。
   */
  unmergeExercise: (sourceId: string) => void;
  /** 一条记录的练法名：现名优先，练法被删了用墓碑里删时的名字、再退回记录里当时的名字；标准返回 '' */
  variantLabel: (ex: { name: string; variantId?: string; variantName?: string }) => string;
  /** 界面上的做法标签：默认做法在有别的做法时也有名字（见实现处） */
  variantTag: (ex: { name: string; variantId?: string; variantName?: string }) => string;
  standardNameOf: (exerciseName: string) => string;
  /**
   * 「项目键」：现名，带练法时是「现名（练法）」。PR、PR 列表、趋势图、历史筛选都按它分开。
   */
  liftKey: (ex: { name: string; variantId?: string; variantName?: string }) => string;
  /** 部位下被删掉（隐藏）的系统细分，可恢复 */
  hiddenRegionsOf: (part: string) => string[];
  /** 动作（已合并覆盖层）此刻落在哪一列（主细分）；不分细分 / 未细分 / 细分不属于当前部位 → null */
  effectiveRegion: (ex: ExerciseDefinition) => string | null;
  /** 动作的全部细分（主细分在前；次要的可以是别的部位的，删掉的不算）；主细分不成立＝未细分，返回 [] */
  effectiveRegions: (ex: ExerciseDefinition) => string[];
  /**
   * 动作此刻属于哪个部位：系统部位 / 还在的自建部位原样返回；部位为空、或自建部位已被删 → ''（「未分部位」）。
   * 删自建部位不改写动作上的引用，撤销把标签放回来，动作也就回去了（同细分的做法）。
   */
  effectivePart: (ex: ExerciseDefinition) => string;
  getTagName: (tid: string) => string;
  getActiveMetrics: (exerciseName: string) => string[];

  /** ============ Actions ============ */
  toggleMetric: (exerciseName: string, metricKey: string) => void;
  /** 恢复默认记录项；返回恢复成的那一组 */
  resetMetricsToDefault: (exerciseName: string) => string[];
  customMetricKeys: string[];
  /** 这个动作还没配置过记录项才写入（有氧动作第一次加进训练时用首选项「有氧默认记录」） */
  seedMetricsIfUnset: (exerciseName: string, metrics: string[]) => void;
  /** 改首选项「有氧默认记录」之前调：names 里类型是有氧、又没配过记录项的，钉在此刻生效的那组上（审查 gap-5#7） */
  pinCardioMetrics: (names: Iterable<string>) => void;
  toggleStarExercise: (exerciseName: string) => void;
  saveExerciseNote: (name: string, note: string) => void;
  /** 存动作的属性（属性表「保存」）。regions 主细分在前、[] = 未细分；resistance 只在器材允许改时生效 */
  saveExerciseAttrs: (
    exerciseId: string,
    attrs: {
      bodyPart: string;
      regions: string[];
      category: ExerciseDefinition['category'];
      equipment: string;
      resistance?: Resistance;
    },
    /** 这个动作有没有填过数的组（metricDefaults.recordedNames）：有记录的改类型前先把记录项落定 */
    recorded: boolean,
  ) => void;
  /**
   * 返回 false = 没改成（同类标签重名：部位之间、器材之间、同一部位的细分之间，已 toast）。
   * 只有器材 / 配件改名会把做法合成一个时先确认，返回 Promise；部位、细分一定当场给结果。
   */
  renameTag: (id: string, newName: string) => boolean | Promise<boolean>;
  /** 新建自建部位 / 器材，返回新 id；同类重名返回 null（已 toast）。器材带默认阻力；部位归哪个内置部位建完再用 setPartGroup 选 */
  addTag: (category: 'bodyPart' | 'equipment' | 'attachment', name: string, extra?: { resistance?: Resistance }) => string | null;
  /** 改自建部位归哪个内置部位 */
  setPartGroup: (id: string, broadPart: string) => void;
  /** 改自建器材的默认阻力 */
  setEquipmentResistance: (id: string, resistance: Resistance) => void;
  /** 上一次改器材 / 阻力之前的 signedLoadOf，取走就清掉；没改过是 null（LegacySignAsk 拿它比出哪些记录刚变成带正负） */
  takeSignEdit: () => ((ex: { name: string; variantId?: string }) => boolean) | null;
  /** 删自建标签：先确认；返回删没删 */
  deleteTag: (id: string) => Promise<boolean>;
  /** 返回 false = 没改成（重名 / 空名），调用方别关弹窗 */
  renameExercise: (exerciseId: string, newName: string) => boolean;
  /** 从动作库删除＝隐藏（内置 / 自建一样），不弹确认；可在整理的「已删除」里恢复，或用全局撤销 */
  deleteLibraryExercise: (exerciseId: string) => void;
  restoreLibraryExercise: (exerciseId: string) => void;
  isDeletedName: (name: string) => boolean;
  addCustomExercise: (ex: ExerciseDefinition) => void;
  /**
   * 新建自建细分，返回新 id；同一部位下重名返回 null（已 toast）。
   * 撞上这个部位被删掉（隐藏）的系统细分：直接把它恢复，返回它的 id，不再建一个同名的。
   */
  addRegionTag: (part: string, name: string) => string | null;
  /**
   * 练法：新建返回 id（同名返回 null 并 toast；和删掉的做法同名就接回旧 id）、改名（同名 / 改成删掉的做法的名字返回 false）、
   * 删除（不确认；并入生成的做法先拆回并进来的旧动作）
   */
  addVariant: (exerciseName: string, name: string) => string | null;
  /** 按器材建做法：不起名字，名字跟器材走（utils/equipmentLib）；这个动作已有同名做法返回 null 并 toast */
  addVariantByEquipment: (exerciseName: string, equipment: string) => string | null;
  /** 器材库里还没有这件：先建器材（默认阻力＝动作现在的），再按它建做法 */
  addVariantByNewEquipment: (exerciseName: string, name: string) => string | null;
  /** 按配件建做法（不起名字，名字跟配件走；器材跟动作走）。库里没有叫这个名字的配件就先建 */
  addVariantByAttachment: (exerciseName: string, name: string) => string | null;
  /** 器材 / 配件 from（自建）并入同类的 to：先确认；用它的动作、做法（器材还有馆里按它存的那几台）都改指 to，from 从库里消失。返回并没并 */
  mergeEquipment: (from: string, to: string) => Promise<boolean>;
  /** 库里用户起了名字的做法，按名字归拢（器材库「做法名转成器材」的候选） */
  namedVariants: NamedVariantUse[];
  /** 把叫这个名字的做法都转成按配件建的：同名配件已有就指过去，没有就新建；器材不动 */
  variantNameToAttachment: (name: string) => void;
  /** 自建器材 id 转成配件：先确认；用它的动作 / 做法的器材改成 host（它其实挂在哪件器材上），馆里按它存的台并到 host。返回转没转 */
  equipmentToAttachment: (id: string, host: string) => Promise<boolean>;
  /** 叫 from 的做法都改叫 to；哪个动作里已经有叫 to 的就在那个动作里合成一个（utils/exerciseMerge.planRenameVariantsNamed），会合并时先确认。返回改没改成 */
  renameVariantName: (from: string, to: string) => Promise<boolean>;
  renameVariant: (exerciseName: string, id: string, name: string) => boolean;
  removeVariant: (exerciseName: string, id: string) => void;
  renameStandard: (exerciseName: string, name: string) => boolean;
  /** 做法并回默认（into 不给）或并进另一个做法 into：先确认，返回并没并 */
  foldVariant: (exerciseName: string, id: string, into?: string) => Promise<boolean>;
  /** 编辑部位里拖细分换位置：把 from 位挪到 to 位（regionsOf 的下标） */
  reorderRegions: (part: string, from: number, to: number) => void;
  /** 部位按用户排的顺序（编辑部位里拖过才有；没排到的按传进来的顺序接在后面） */
  sortParts: (ids: string[]) => string[];
  /** 编辑部位里拖部位换位置：ids 是此刻列表的顺序 */
  reorderParts: (ids: string[], from: number, to: number) => void;
  /** 热身用途：出现在哪几个部位的热身里、是不是只当热身（warmParts 空＝不当热身） */
  setWarmUse: (exerciseId: string, warmParts: string[], warmOnly: boolean) => void;
  /** 整理里删细分：系统细分＝隐藏、自建细分＝删标签；都先确认，说几个动作回未细分 */
  removeRegion: (part: string, id: string) => void;
  restoreRegion: (part: string, id: string) => void;

  /** 用远端拉下来的 snapshot 全量覆盖偏好（语言/单位/头像由 caller 处理） */
  applyPrefsFromSnapshot: (p: FitlogSyncedPrefs) => void;
}

const ExercisePrefsContext = createContext<ExercisePrefsContextValue | null>(null);

const LS_KEYS = {
  customTags: 'fitlog_custom_tags',
  customExercises: 'fitlog_custom_exercises',
  exerciseNotes: 'fitlog_exercise_notes',
  exerciseMetricConfigs: 'fitlog_metric_configs',
  metricsLastUpdate: 'fitlog_metrics_last_update',
  metricAuto: 'fitlog_metric_auto',
  starredExercises: 'fitlog_starred_exercises',
  starredLastUpdate: 'fitlog_starred_last_update',
  exerciseOverrides: 'fitlog_exercise_overrides',
  tagRenameOverrides: 'fitlog_tag_rename_overrides',
} as const;

/** 系统细分 id → 它所在的部位（自建细分看 CustomTag.parentPart） */
function systemRegionPart(id: string): string | undefined {
  return Object.keys(BODY_REGIONS).find(p => BODY_REGIONS[p].includes(id));
}

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    /* localStorage 可能配额满，忽略 */
  }
}

/** 记录项里哪些原键是 App 自动写的（FitlogSyncedPrefs.metricAutoKeys）：从备份合并时它们让位给备份里配过的 */
function metricAutoNow(): string[] {
  const v = readJSON<unknown>(LS_KEYS.metricAuto, []);
  return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : [];
}

/** 自动写下的原键记上（add），用户自己配的、删掉的摘掉（drop）；同一个键两边都有时以 add 为准 */
function retagMetricAuto(add: string[], drop: string[]): void {
  const cur = metricAutoNow();
  const next = [...new Set([...cur.filter(k => !drop.includes(k)), ...add])];
  if (next.length !== cur.length || next.some((k, i) => k !== cur[i])) writeJSON(LS_KEYS.metricAuto, next);
}

/**
 * 清理 metric 配置中可能存在的空格脏数据（兼容历史数据）
 */
function sanitizeMetricConfigs(
  parsed: Record<string, string[]>,
): { cleaned: Record<string, string[]>; mutated: boolean } {
  let mutated = false;
  // fromEntries 而不是逐个赋值：动作名是 __proto__ 时赋值会改掉对象的原型（C09）
  const cleaned: Record<string, string[]> = Object.fromEntries(
    Object.entries(parsed).flatMap(([exerciseName, metrics]) => {
      if (!Array.isArray(metrics)) return [];
      const cleanedMetrics = metrics
        .map(m => (typeof m === 'string' ? m.trim() : String(m).trim()))
        .filter(m => m.length > 0);
      if (JSON.stringify(metrics) !== JSON.stringify(cleanedMetrics)) mutated = true;
      return [[exerciseName, cleanedMetrics]];
    }),
  );
  return { cleaned, mutated };
}

/**
 * 本机偏好里「健身房器材」→ 龙门架的纠正，启动时做一次（cableTagMigration.ts）。
 * 只写回本机、不推进时间戳：内容和远端迁移后一致，谁先同步都一样。
 */
let cableTagsMigrated = false;
function migrateLocalCableTagsOnce(): void {
  if (cableTagsMigrated) return;
  cableTagsMigrated = true;
  const before = {
    customExercises: readJSON<ExerciseDefinition[]>(LS_KEYS.customExercises, []),
    exerciseOverrides: readJSON<Record<string, Partial<ExerciseDefinition>>>(LS_KEYS.exerciseOverrides, {}),
    customTags: readJSON<CustomTag[]>(LS_KEYS.customTags, []),
    tagRenameOverrides: readJSON<Record<string, string>>(LS_KEYS.tagRenameOverrides, {}),
  };
  const after = migrateWarmRegions(migrateCableTags(before));
  if (after === before) return;
  if (after.customExercises !== before.customExercises) writeJSON(LS_KEYS.customExercises, after.customExercises);
  if (after.customTags !== before.customTags) writeJSON(LS_KEYS.customTags, after.customTags);
  if (after.exerciseOverrides !== before.exerciseOverrides) writeJSON(LS_KEYS.exerciseOverrides, after.exerciseOverrides);
  if (after.tagRenameOverrides !== before.tagRenameOverrides) writeJSON(LS_KEYS.tagRenameOverrides, after.tagRenameOverrides);
}

export const ExercisePrefsProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  migrateLocalCableTagsOnce();
  const { lang, appPrefs, changeAppPrefs } = useUserSettingsContext();
  const { toast, confirm, confirmDelete } = useUiOverlay();

  const [customTags, setCustomTags] = useState<CustomTag[]>(() =>
    readJSON<CustomTag[]>(LS_KEYS.customTags, []),
  );
  const [customExercises, setCustomExercises] = useState<ExerciseDefinition[]>(() =>
    readJSON<ExerciseDefinition[]>(LS_KEYS.customExercises, []),
  );
  const [rawNotes, setExerciseNotes] = useState<Record<string, string>>(() =>
    readJSON<Record<string, string>>(LS_KEYS.exerciseNotes, {}),
  );
  const [rawMetricConfigs, setExerciseMetricConfigs] = useState<
    Record<string, string[]>
  >(() => {
    const parsed = readJSON<Record<string, string[]>>(LS_KEYS.exerciseMetricConfigs, {});
    const { cleaned, mutated } = sanitizeMetricConfigs(parsed);
    if (mutated) writeJSON(LS_KEYS.exerciseMetricConfigs, cleaned);
    return cleaned;
  });
  const [rawStarred, setStarredExercises] = useState<Record<string, number>>(() =>
    readJSON<Record<string, number>>(LS_KEYS.starredExercises, {}),
  );
  const [exerciseOverrides, setExerciseOverrides] = useState<
    Record<string, Partial<ExerciseDefinition>>
  >(() =>
    readJSON<Record<string, Partial<ExerciseDefinition>>>(LS_KEYS.exerciseOverrides, {}),
  );
  const [tagRenameOverrides, setTagRenameOverrides] = useState<Record<string, string>>(
    () => readJSON<Record<string, string>>(LS_KEYS.tagRenameOverrides, {}),
  );

  /** ====================== Helpers ====================== */

  /** 名字索引：一个动作认得的全部名字 → 定义（规则见 utils/nameIndex） */
  const nameIndex = useMemo(
    () => buildNameIndex(DEFAULT_EXERCISES, customExercises, exerciseOverrides),
    [customExercises, exerciseOverrides],
  );

  const findExerciseDef = useCallback(
    (name: string) => nameIndex.get((name || '').trim()),
    [nameIndex],
  );

  /** 器材 / 配件标签在两种语言里的名字，先中后英；改过名 / 自建的只有一个 */
  const tagNamesBoth = useCallback(
    (tid: string): string[] => {
      const lower = tid.toLowerCase();
      const own = tagRenameOverrides[tid] || customTags.find(t => t.id.toLowerCase() === lower)?.name;
      if (own) return [own];
      const key = Object.keys(translations).find(k => k.toLowerCase() === lower);
      const t = key ? (translations as any)[key] : null;
      return t ? [t.cn, t.en] : [];
    },
    [customTags, tagRenameOverrides],
  );

  const nameClashOf = useCallback(
    (name: string, exceptId?: string) =>
      findNameClash(
        {
          index: nameIndex,
          builtins: DEFAULT_EXERCISES,
          customs: customExercises,
          overrides: exerciseOverrides,
          tagNames: tagNamesBoth,
          lang,
        },
        name,
        exceptId,
      ),
    [customExercises, exerciseOverrides, lang, nameIndex, tagNamesBoth],
  );

  /** 存的名字（原名 / 曾用名 / 另一语言名）→ 当前语言下的现名。库里没有的名字原样返回。 */
  const resolveName = useCallback(
    (storedName: string): string => {
      const def = findExerciseDef(storedName);
      if (def) {
        return mergedName(def, exerciseOverrides[def.id])[lang] || storedName;
      }
      return storedName;
    },
    [findExerciseDef, exerciseOverrides, lang],
  );

  const getTagName = useCallback(
    (tid: string): string => {
      if (!tid) return '';
      const lowerId = tid.toLowerCase();
      if (tagRenameOverrides[tid]) return tagRenameOverrides[tid];

      const customTag = customTags.find(
        ct => ct.id === tid || ct.id.toLowerCase() === lowerId,
      );
      if (customTag) return customTag.name;

      const system = systemTagName(tid, lang);
      if (system !== undefined) return system;
      if (/^\d{10,13}$/.test(tid)) return '';
      // 已删除的自建部位 / 器材 / 细分：动作上的引用还在，不能把原始 id「CT_…」露出来
      if (/^(ct|rg)_/i.test(tid)) return '';
      return tid;
    },
    [customTags, tagRenameOverrides, lang],
  );

  const withVariantNames = useCallback(
    (list: ExerciseVariant[] | undefined): ExerciseVariant[] =>
      (list ?? []).map(v => (v.name ? v : { ...v, name: getTagName(v.attachment || v.equipment || '') || v.id })),
    [getTagName],
  );

  const variantsOf = useCallback(
    (exerciseName: string): ExerciseVariant[] => {
      const def = findExerciseDef(exerciseName);
      if (!def) return [];
      return withVariantNames(mergedVariants(def, exerciseOverrides[def.id]));
    },
    [findExerciseDef, exerciseOverrides, withVariantNames],
  );
  /** 写回用的原始做法表（内置做法的 name 保持空，别把补出来的器材名写死） */
  const rawVariantsOf = useCallback(
    (exerciseName: string): ExerciseVariant[] => {
      const def = findExerciseDef(exerciseName);
      if (!def) return [];
      return mergedVariants(def, exerciseOverrides[def.id]) ?? [];
    },
    [findExerciseDef, exerciseOverrides],
  );

  /** 并进来的旧名 → 做法 id（内置写覆盖层、自建写定义本身） */
  const variantAliasesOf = useCallback(
    (def: ExerciseDefinition): Record<string, string> =>
      exerciseOverrides[def.id]?.variantAliases ?? def.variantAliases ?? {},
    [exerciseOverrides],
  );

  /** 做法墓碑（已补好内置器材名的不用：墓碑里只有用户自己的做法，名字都是写死的） */
  const deletedVariantsOf = useCallback(
    (def: ExerciseDefinition) => mergeOverride(def, exerciseOverrides[def.id]).deletedVariants ?? [],
    [exerciseOverrides],
  );

  /** 这个名字是并进来的旧动作的名字：返回它在目标上的做法 id（只认自有键，名字是 constructor 时不读到继承来的函数，C09） */
  const mergeAliasOf = useCallback(
    (name: string): string | undefined => {
      const def = findExerciseDef(name);
      return (def && ownValue(variantAliasesOf(def), (name || '').trim())) || undefined;
    },
    [findExerciseDef, variantAliasesOf],
  );
  const isMergeAlias = useCallback((name: string) => !!mergeAliasOf(name), [mergeAliasOf]);

  const mergedSources = useMemo(
    () => mergedSourcesByName([...DEFAULT_EXERCISES, ...customExercises], exerciseOverrides),
    [customExercises, exerciseOverrides],
  );

  // 口径在 utils/liftIdentity：并入别名又自带源自己的做法 → 命名空间 id（审查 C33#5）
  const variantIdOf = useCallback(
    (ex: { name: string; variantId?: string }) => {
      const def = findExerciseDef(ex.name);
      return def ? variantIdOfDef(ex, def, exerciseOverrides[def.id], mergedSources.get((ex.name || '').trim())) : ex.variantId || undefined;
    },
    [exerciseOverrides, findExerciseDef, mergedSources],
  );

  const variantLabel = useCallback(
    (ex: { name: string; variantId?: string; variantName?: string }) => {
      const def = findExerciseDef(ex.name);
      const chain = mergedChainOf(mergedSources.get((ex.name || '').trim()), [...DEFAULT_EXERCISES, ...customExercises], exerciseOverrides);
      const sourceVariants = chain.flatMap(s => [...withVariantNames(s.variants), ...(s.deletedVariants ?? [])]);
      return variantLabelIn(ex, variantIdOf(ex), variantsOf(ex.name), def ? deletedVariantsOf(def) : undefined, sourceVariants);
    },
    [customExercises, deletedVariantsOf, exerciseOverrides, findExerciseDef, mergedSources, variantIdOf, variantsOf, withVariantNames],
  );

  /** 默认做法的名字：用户起的，没起就是「默认」 */
  const standardNameOf = useCallback(
    (exerciseName: string) => {
      const def = findExerciseDef(exerciseName);
      return (def && mergeOverride(def, exerciseOverrides[def.id]).standardName) || (lang === Language.CN ? '默认' : 'Default');
    },
    [exerciseOverrides, findExerciseDef, lang],
  );

  /**
   * 界面上的做法标签（.variant-tag）：选了做法写做法名；默认做法只在这个动作还有别的做法、或默认起过名时写它的名字，
   * 只有一种做法的动作不带标签。只管显示，身份键仍用 variantLabel / liftKey（默认在那边是空串）。
   */
  const variantTag = useCallback(
    (ex: { name: string; variantId?: string; variantName?: string }) => {
      const v = variantLabel(ex);
      if (v) return v;
      const def = findExerciseDef(ex.name);
      if (!def) return '';
      return variantsOf(ex.name).length || mergeOverride(def, exerciseOverrides[def.id]).standardName ? standardNameOf(ex.name) : '';
    },
    [exerciseOverrides, findExerciseDef, standardNameOf, variantLabel, variantsOf],
  );

  const liftKey = useCallback(
    (ex: { name: string; variantId?: string; variantName?: string }) => {
      const base = resolveName(ex.name).trim();
      const v = variantLabel(ex);
      // 括号而不是「 · 」：时间线副行本来就用「 · 」隔开不同动作，「上斜哑铃卧推 · 宽握」读起来像两个动作（走查实测）
      if (!v) return base;
      return lang === Language.CN ? `${base}（${v}）` : `${base} (${v})`;
    },
    [lang, resolveName, variantLabel],
  );

  // 稳定键「定义 id|做法 id」：并进来的旧名也按 variantIdOf 认到同一个做法
  const stableIdOf = useCallback(
    (ex: { name: string; variantId?: string; variantName?: string }) =>
      stableIdIn(findExerciseDef(ex.name)?.id, variantIdOf(ex), liftKey(ex)),
    [findExerciseDef, liftKey, variantIdOf],
  );

  const canonicalLiftId = useCallback(
    (key: string) =>
      canonicalLiftIdIn(key, {
        stableIdOf,
        known: n => !!findExerciseDef(n),
        mergedNamesOf: id => {
          if (!exerciseOverrides[id]?.mergedInto) return undefined;
          const d = [...DEFAULT_EXERCISES, ...customExercises].find(x => x.id === id);
          return d ? mergeNamesOf(mergeOverride(d, exerciseOverrides[id])) : undefined;
        },
        isAlias: isMergeAlias,
        foldedOf: id => {
          const d = [...DEFAULT_EXERCISES, ...customExercises].find(x => x.id === id);
          const m = d && mergeOverride(d, exerciseOverrides[id]);
          return m && { folded: m.foldedVariants, redirects: m.variantRedirects };
        },
      }),
    [customExercises, exerciseOverrides, findExerciseDef, isMergeAlias, stableIdOf],
  );

  // 原键 → 显示名归并（没有原型的对象：动作名是 constructor 时查不到继承来的函数，上架审查 C09）
  const exerciseNotes = useMemo(() => byDisplayName(rawNotes, resolveName, isMergeAlias), [isMergeAlias, resolveName, rawNotes]);
  const exerciseMetricConfigs = useMemo(
    () => byDisplayName(rawMetricConfigs, resolveName, isMergeAlias),
    [isMergeAlias, resolveName, rawMetricConfigs],
  );
  const starredExercises = useMemo(() => byDisplayName(rawStarred, resolveName, isMergeAlias), [isMergeAlias, resolveName, rawStarred]);

  /** 写入用：这个名字在原始存储里对应的全部键（规则见 utils/nameIndex.rawKeysIn） */
  const rawKeysFor = useCallback(
    (raw: Record<string, unknown>, name: string): string[] => rawKeysIn(raw, name, resolveName, isMergeAlias),
    [isMergeAlias, resolveName],
  );

  const equipmentIds = useMemo(
    () => [...BUILTIN_EQUIPMENT, ...customTags.filter(t => t.category === 'equipment').map(t => t.id)],
    [customTags],
  );

  const attachmentIds = useMemo(() => customTags.filter(t => t.category === 'attachment').map(t => t.id), [customTags]);

  const attrsOf = useCallback(
    (ex: ExerciseDefinition, variantId?: string): ExerciseAttrs => {
      // 命名空间 id 按并入做法取；被删的做法按墓碑里删时的器材（utils/liftIdentity）
      const v = variantEntryIn(variantId, ex.variants, ex.deletedVariants);
      const own = variantAttrs(v);
      let equipment = own ? own.equipment : ex.equipment ?? '';
      let resistance = own ? own.resistance : ex.resistance;
      // 引用的自建器材已被删：当无器材，动作上写的阻力也作废（跟着器材走的）
      if (equipment && !equipmentIds.some(id => id.toLowerCase() === equipment.toLowerCase())) {
        equipment = '';
        resistance = undefined;
      }
      // 配件：做法写了（含 '' 不用）以做法为准，没写跟动作走；引用的配件已被删 → 不用
      const att = (v && v.attachment !== undefined ? v.attachment : ex.attachment) || '';
      const attachment = att && attachmentIds.includes(att) ? att : '';
      return { equipment, resistance: effectiveResistance(equipment, resistance, customTags), attachment };
    },
    [attachmentIds, customTags, equipmentIds],
  );

  // 按显示名查：原先直接拿传进来的名字查原键，中文下设的「跑步机 = 距离/时长/速度」
  // 到英文模式（名字是 Treadmill）就查不到，有氧变回重量 × 次数。
  const layoutOf = useCallback(
    (part: string) => customTags.find(t => t.category === 'regionLayout' && t.parentPart === part),
    [customTags],
  );

  const regionsOf = useCallback(
    (part: string) => {
      const sys = BODY_REGIONS[part] ?? [];
      const lay = layoutOf(part);
      const hidden = new Set(lay?.hidden ?? []);
      const all = [
        ...sys,
        ...customTags.filter(t => t.category === 'region' && t.parentPart === part).map(t => t.id),
      ].filter(id => !hidden.has(id));
      const order = (lay?.order ?? []).filter(id => all.includes(id));
      return [...order, ...all.filter(id => !order.includes(id))].map(id => ({ id, custom: !sys.includes(id) }));
    },
    [customTags, layoutOf],
  );

  const hiddenRegionsOf = useCallback(
    (part: string) => (layoutOf(part)?.hidden ?? []).filter(id => (BODY_REGIONS[part] ?? []).includes(id)),
    [layoutOf],
  );

  const effectiveRegions = useCallback(
    (ex: ExerciseDefinition): string[] => {
      // 有氧 / 自由不分细分（跑步机挂在腿部、划船机挂在背部，不能混进细分列）
      if ((ex.category || 'STRENGTH') !== 'STRENGTH' || !ex.region) return [];
      // 主细分被删了（或部位换了）就算未细分，次要的不顶上来：删细分的提示说的是「回到未细分」
      if (!regionsOf(ex.bodyPart).some(r => r.id === ex.region)) return [];
      // 次要细分可以是别的部位的（2026-10-21 用户定）：哪个部位下还在就算，删掉的才丢
      const parts = [...BODY_PARTS, ...customTags.filter(t => t.category === 'bodyPart').map(t => t.id)];
      const ok = new Set(parts.flatMap(p => regionsOf(p).map(r => r.id)));
      return regionList(ex).filter(r => ok.has(r));
    },
    [customTags, regionsOf],
  );
  const effectiveRegion = useCallback(
    (ex: ExerciseDefinition): string | null => effectiveRegions(ex)[0] ?? null,
    [effectiveRegions],
  );

  const effectivePart = useCallback(
    (ex: ExerciseDefinition): string => {
      const bp = ex.bodyPart || '';
      if (!bp) return '';
      const lower = bp.toLowerCase();
      if (BODY_PARTS.some(p => p.toLowerCase() === lower)) return bp;
      return customTags.some(t => t.category === 'bodyPart' && t.id.toLowerCase() === lower) ? bp : '';
    },
    [customTags],
  );

  /**
   * 没配置过记录项时的默认：有氧按首选项「有氧默认记录」（时长 + 距离），其余重量 × 次数（审查 A17：
   * 原来一律重量 × 次数，有氧点「重置默认」、第一次加之前改一项、全关掉，都会变成重量 × 次数）。
   * 类型按覆盖层之后的：改类型前 saveExerciseAttrs 先把有记录的动作落定，读法变了历史也不被重读（审查 C105）
   */
  const defaultMetricsFor = useCallback(
    (exerciseName: string): string[] => {
      const def = findExerciseDef(exerciseName);
      return fallbackMetricsOf(def && mergeOverride(def, exerciseOverrides[def.id]).category, appPrefsNow().cardioMetrics);
    },
    [exerciseOverrides, findExerciseDef],
  );

  /** 第一次添加时的那组（utils/metricDefaults.initialMetricsOf），按覆盖层之后的类型；null＝跟回落值走 */
  const initialMetricsFor = useCallback(
    (exerciseName: string): string[] | null => {
      const def = findExerciseDef(exerciseName);
      return def ? initialMetricsOf(mergeOverride(def, exerciseOverrides[def.id]), appPrefsNow().cardioMetrics) : null;
    },
    [exerciseOverrides, findExerciseDef],
  );

  const getActiveMetrics = useCallback(
    (exerciseName: string): string[] =>
      exerciseMetricConfigs[resolveName(exerciseName)] || defaultMetricsFor(exerciseName),
    [exerciseMetricConfigs, resolveName, defaultMetricsFor],
  );

  /** ====================== Actions ====================== */

  const toggleMetric = useCallback(
    (exerciseName: string, metricKey: string) => {
      setExerciseMetricConfigs(prev => {
        // 写回这个动作原来就有的那个键（可能是旧名 / 另一语言名），没有才用显示名新开
        // rawKeysFor 只给自有键：没有就是没配过，别去读 prev[名字]（名字是 constructor 会读到继承来的函数）
        const own = rawKeysFor(prev, exerciseName)[0];
        const key = own ?? resolveName(exerciseName);
        const current = (own !== undefined && prev[own]) || defaultMetricsFor(exerciseName);
        const normalizedCurrent = current.map(m => m.trim());
        const normalizedKey = metricKey.trim();
        const isCurrentlySelected = normalizedCurrent.includes(normalizedKey);

        let next: string[];
        if (isCurrentlySelected) {
          const indexToRemove = normalizedCurrent.indexOf(normalizedKey);
          next = current.filter((_, index) => index !== indexToRemove);
        } else {
          next = [...current, metricKey];
        }
        // 全关掉了：留一项（有氧、计时 / 自由类留时长，其余留次数），不然这一行什么都记不了
        if (next.length === 0) next = [(initialMetricsFor(exerciseName) ?? defaultMetricsFor(exerciseName)).includes('duration') ? 'duration' : 'reps'];
        const cleanNext = next.map(m => m.trim()).filter(m => m.length > 0);
        const updated = { ...prev, [key]: cleanNext };
        writeJSON(LS_KEYS.exerciseMetricConfigs, updated);
        // 用户自己点过的就不再算自动写的
        retagMetricAuto([], [key]);
        storage.setItem(LS_KEYS.metricsLastUpdate, String(Date.now()));
        scheduleDebouncedFitlogPush();
        return updated;
      });
    },
    [rawKeysFor, resolveName, defaultMetricsFor, initialMetricsFor],
  );

  /** 这个名字的动作是不是删掉了（并进别的动作的不算：叫法已经跟到目标上） */
  const isDeletedName = useCallback(
    (name: string) => {
      const def = findExerciseDef(resolveName(name));
      const m = def && mergeOverride(def, exerciseOverrides[def.id]);
      return !!m?.hidden && !m.mergedInto;
    },
    [exerciseOverrides, findExerciseDef, resolveName],
  );

  /** 「记录哪些数」和首选项里列的自建项：定义过的和哪个动作开着的（只被已删除动作开着的不列） */
  const customMetricKeys = useMemo(() => {
    const keys = [...new Set<string>([...Object.keys(appPrefs.metricDefs), ...Object.values(exerciseMetricConfigs).flat()])].filter(k => k.startsWith('custom_'));
    return listedCustomMetrics(keys, exerciseMetricConfigs, isDeletedName);
  }, [appPrefs.metricDefs, exerciseMetricConfigs, isDeletedName]);

  /**
   * 恢复默认：删掉这个动作的配置。计时 / 自由类再写回第一次的那组（不然落回重量 × 次数），记成自动写的；
   * 有氧仍只删、跟首选项走（审查 A17）
   */
  const resetMetricsToDefault = useCallback((exerciseName: string) => {
    const def = findExerciseDef(exerciseName);
    const initial = def && mergeOverride(def, exerciseOverrides[def.id]).category !== 'CARDIO' ? initialMetricsFor(exerciseName) : null;
    setExerciseMetricConfigs(prev => {
      const keys = rawKeysFor(prev, exerciseName);
      let updated = { ...prev };
      for (const k of keys) delete updated[k];
      const key = resolveName(exerciseName);
      if (initial) updated = { ...updated, [key]: initial };
      writeJSON(LS_KEYS.exerciseMetricConfigs, updated);
      retagMetricAuto(initial ? [key] : [], keys);
      storage.setItem(LS_KEYS.metricsLastUpdate, String(Date.now()));
      scheduleDebouncedFitlogPush();
      return updated;
    });
    return initial ?? defaultMetricsFor(exerciseName);
  }, [defaultMetricsFor, exerciseOverrides, findExerciseDef, initialMetricsFor, rawKeysFor, resolveName]);

  /**
   * 没有任何原键的动作写上给定的那组（落定 / 种子共用）；一个都没写就原样返回。
   * metrics 由调用方在 setState 之前算好：更新函数可能在之后才跑，那时类型 / 首选项已经是新的了
   */
  const pinUnset = useCallback(
    (prev: Record<string, string[]>, entries: Array<[string, string[]]>) => {
      let updated = prev;
      const written: string[] = [];
      for (const [name, metrics] of entries) {
        if (!metrics.length || rawKeysFor(updated, name).length) continue;
        const key = resolveName(name);
        updated = { ...updated, [key]: [...metrics] };
        written.push(key);
      }
      if (updated === prev) return prev;
      writeJSON(LS_KEYS.exerciseMetricConfigs, updated);
      retagMetricAuto(written, []);
      storage.setItem(LS_KEYS.metricsLastUpdate, String(Date.now()));
      scheduleDebouncedFitlogPush();
      return updated;
    },
    [rawKeysFor, resolveName],
  );

  const seedMetricsIfUnset = useCallback(
    (exerciseName: string, metrics: string[]) => setExerciseMetricConfigs(prev => pinUnset(prev, [[exerciseName, metrics]])),
    [pinUnset],
  );

  const pinCardioMetrics = useCallback(
    (names: Iterable<string>) => {
      const entries: Array<[string, string[]]> = [];
      for (const n of names) {
        const def = findExerciseDef(n);
        if (def && mergeOverride(def, exerciseOverrides[def.id]).category === 'CARDIO') entries.push([n, getActiveMetrics(n)]);
      }
      if (entries.length) setExerciseMetricConfigs(prev => pinUnset(prev, entries));
    },
    [exerciseOverrides, findExerciseDef, getActiveMetrics, pinUnset],
  );

  const toggleStarExercise = useCallback((exerciseName: string) => {
    setStarredExercises(prev => {
      let next = { ...prev };
      const keys = rawKeysFor(prev, exerciseName);
      // 取消收藏要把同一动作的所有原键一起删，否则旧名那个键会让它「取消不掉」
      // 新键用计算键展开写：名字恰好是 __proto__ 时直接赋值会改掉对象的原型，值静默丢掉（C09）
      if (keys.some(k => next[k])) for (const k of keys) delete next[k];
      else next = { ...next, [resolveName(exerciseName)]: Date.now() };
      writeJSON(LS_KEYS.starredExercises, next);
      // 只打收藏自己的时间戳：连整块首选项的一起推到现在，会盖掉别处刚加的动作和备注
      storage.setItem(LS_KEYS.starredLastUpdate, Date.now().toString());
      scheduleDebouncedFitlogPush();
      return next;
    });
  }, [rawKeysFor, resolveName]);

  const saveExerciseNote = useCallback((name: string, note: string) => {
    setExerciseNotes(prev => {
      let next = { ...prev };
      const keys = rawKeysFor(prev, name);
      for (const k of keys) delete next[k];
      if (note.trim()) next = { ...next, [resolveName(name)]: note };
      writeJSON(LS_KEYS.exerciseNotes, next);
      markPrefsUpdated();
      scheduleDebouncedFitlogPush();
      return next;
    });
  }, [rawKeysFor, resolveName]);

  const saveExerciseAttrs = useCallback(
    (
      exerciseId: string,
      a: {
        bodyPart: string;
        regions: string[];
        category: ExerciseDefinition['category'];
        equipment: string;
        resistance?: Resistance;
      },
      recorded: boolean,
    ) => {
      signEditRef.current = signedLoadRef.current;
      const isCustom = customExercises.some(c => c.id === exerciseId);
      // 有记录又没配过记录项的动作，改类型之前先按旧类型落定：没配置时记录项跟类型现算，不落定历史就按新类型重读（审查 C105）
      const def = [...DEFAULT_EXERCISES, ...customExercises].find(d => d.id === exerciseId);
      if (def && recorded && (mergeOverride(def, exerciseOverrides[def.id]).category || 'STRENGTH') !== (a.category || 'STRENGTH')) {
        const name = def.name.cn || def.name.en;
        seedMetricsIfUnset(name, getActiveMetrics(name));
      }
      const patch = {
        bodyPart: a.bodyPart,
        // 全部细分照写（只有一个也写）：内置动作带着次要细分，覆盖层要能把它们盖掉
        ...regionsPatch(a.regions),
        category: a.category,
        ...attrsPatch(a.equipment, a.resistance),
      };
      // 写进 JSON 前去掉 undefined 的 resistance（覆盖层上「写过 equipment」本身就表示整组以这一层为准）
      if (patch.resistance === undefined) delete (patch as Partial<typeof patch>).resistance;
      // 改了器材 / 阻力：旧的「负荷记法」开关作废，以后跟着阻力走。和属性同一次写入（分两次写，后一次会盖掉前一次）
      const before = def && mergeOverride(def, exerciseOverrides[def.id]);
      const rearmed = !!before && (a.equipment !== (before.equipment ?? '') || a.resistance !== before.resistance);
      if (isCustom) {
        setCustomExercises(prev => {
          const next = prev.map(c => {
            if (c.id !== exerciseId) return c;
            const n = { ...c, ...patch };
            if (patch.resistance === undefined) delete n.resistance;
            if (rearmed) delete n.signedLoad;
            return n;
          });
          writeJSON(LS_KEYS.customExercises, next);
          return next;
        });
      } else {
        setExerciseOverrides(prev => {
          const current = { ...(prev[exerciseId] || {}) };
          delete current.resistance;
          if (rearmed) delete current.signedLoad;
          const next = { ...current, ...patch };
          const updated = { ...prev, [exerciseId]: next };
          writeJSON(LS_KEYS.exerciseOverrides, updated);
          return updated;
        });
      }
      markPrefsUpdated();
      scheduleDebouncedFitlogPush();
    },
    [customExercises, exerciseOverrides, getActiveMetrics, seedMetricsIfUnset],
  );

  /** 同一类标签的全部 id（部位 / 器材：系统 + 自建），查重用 */
  const idsOfKind = useCallback(
    (kind: 'bodyPart' | 'equipment' | 'attachment') => [
      ...(kind === 'bodyPart' ? BODY_PARTS : kind === 'equipment' ? BUILTIN_EQUIPMENT : []),
      ...customTags.filter(t => t.category === kind).map(t => t.id),
    ],
    [customTags],
  );
  const kindOfTag = useCallback(
    (id: string): 'bodyPart' | 'equipment' | 'attachment' | null => {
      const lower = id.toLowerCase();
      if (BODY_PARTS.some(p => p.toLowerCase() === lower)) return 'bodyPart';
      if (BUILTIN_EQUIPMENT.some(p => p.toLowerCase() === lower)) return 'equipment';
      const ct = customTags.find(t => t.id.toLowerCase() === lower);
      return ct && (ct.category === 'bodyPart' || ct.category === 'equipment' || ct.category === 'attachment') ? ct.category : null;
    },
    [customTags],
  );
  const dupToast = useCallback(
    (name: string, where?: string) =>
      toast(
        lang === Language.CN ? `${where ?? ''}已经有「${name}」了` : `"${name}" already exists`,
        'error',
      ),
    [lang, toast],
  );

  const addTag = useCallback(
    (category: 'bodyPart' | 'equipment' | 'attachment', name: string, extra?: { resistance?: Resistance }): string | null => {
      const n = name.trim();
      if (!n) return null;
      if (idsOfKind(category).some(t => sameName(getTagName(t), n))) {
        dupToast(n);
        return null;
      }
      const id = `ct_${Date.now()}`;
      const resistance = extra?.resistance;
      const tag: CustomTag = {
        id,
        name: n,
        category,
        ...(category === 'equipment' && resistance ? { resistance } : {}),
      };
      setCustomTags(prev => {
        const next = [...prev, tag];
        writeJSON(LS_KEYS.customTags, next);
        return next;
      });
      markPrefsUpdated();
      scheduleDebouncedFitlogPush();
      return id;
    },
    [dupToast, getTagName, idsOfKind],
  );

  const setPartGroup = useCallback((id: string, broadPart: string) => {
    setCustomTags(prev => {
      const next = prev.map(t => (t.id === id && t.category === 'bodyPart' ? { ...t, broadPart } : t));
      writeJSON(LS_KEYS.customTags, next);
      return next;
    });
    markPrefsUpdated();
    scheduleDebouncedFitlogPush();
  }, []);

  // 改器材 / 阻力的入口（属性、做法属性、自建器材的默认阻力）和动作库的整批改写（commitLib：并入、转配件、并回默认）
  // 动手前记下旧的 signedLoadOf（它定义在后面，经 ref 拿）
  const signedLoadRef = useRef<((ex: { name: string; variantId?: string }) => boolean) | null>(null);
  const signEditRef = useRef<((ex: { name: string; variantId?: string }) => boolean) | null>(null);
  const takeSignEdit = useCallback(() => {
    const before = signEditRef.current;
    signEditRef.current = null;
    return before;
  }, []);

  const setEquipmentResistance = useCallback((id: string, resistance: Resistance) => {
    signEditRef.current = signedLoadRef.current;
    setCustomTags(prev => {
      const next = prev.map(t => (t.id === id && t.category === 'equipment' ? { ...t, resistance } : t));
      writeJSON(LS_KEYS.customTags, next);
      return next;
    });
    markPrefsUpdated();
    scheduleDebouncedFitlogPush();
  }, []);

  /** 覆盖层里写 / 摘 hidden（内置、自建一样；自建动作的定义不再移走，所以能恢复，历史也还认得） */
  const writeHidden = useCallback((exId: string, hidden: boolean) => {
    setExerciseOverrides(prev => {
      const { hidden: _old, ...rest } = prev[exId] || {};
      const updated = { ...prev };
      if (hidden) updated[exId] = { ...rest, hidden: true };
      else if (Object.keys(rest).length) updated[exId] = rest;
      else delete updated[exId];
      writeJSON(LS_KEYS.exerciseOverrides, updated);
      return updated;
    });
    markPrefsUpdated();
    scheduleDebouncedFitlogPush();
  }, []);

  const displayNameOf = useCallback(
    (exId: string) => {
      const def = [...DEFAULT_EXERCISES, ...customExercises].find(d => d.id === exId);
      return def ? mergedName(def, exerciseOverrides[exId])[lang] : '';
    },
    [customExercises, exerciseOverrides, lang],
  );

  /**
   * 从动作库删除（入口先确认）。
   * 原先自建动作会从 customExercises 里移走，撤销窗口一过就再也找不回来；现在统一只打 hidden，
   * 在整理的「已删除」里点一下就恢复。
   */
  const deleteLibraryExercise = useCallback(
    (exId: string) => {
      writeHidden(exId, true);
    },
    [writeHidden],
  );

  /** 动作库现状 → 纯函数算新状态（utils/exerciseMerge）→ 一次写回两张表 */
  const libState: LibState = useMemo(
    () => ({ customs: customExercises, overrides: exerciseOverrides }),
    [customExercises, exerciseOverrides],
  );
  // 只把算出来变了的那几条写进 prev（函数式更新）：同一次手势里前面别的写入（同样是函数式）不会被闭包里的旧表盖掉
  const commitLib = useCallback((next: LibState) => {
    signEditRef.current = signedLoadRef.current;
    const changed = new Map(next.customs.filter(c => !customExercises.includes(c)).map(c => [c.id, c]));
    if (changed.size) {
      setCustomExercises(prev => {
        const list = prev.map(c => changed.get(c.id) ?? c);
        writeJSON(LS_KEYS.customExercises, list);
        return list;
      });
    }
    const keys = [...new Set([...Object.keys(next.overrides), ...Object.keys(exerciseOverrides)])].filter(
      k => next.overrides[k] !== exerciseOverrides[k],
    );
    if (keys.length) {
      setExerciseOverrides(prev => {
        const updated = { ...prev };
        for (const k of keys) {
          if (Object.prototype.hasOwnProperty.call(next.overrides, k)) updated[k] = next.overrides[k];
          else delete updated[k];
        }
        writeJSON(LS_KEYS.exerciseOverrides, updated);
        return updated;
      });
    }
    markPrefsUpdated();
    scheduleDebouncedFitlogPush();
  }, [customExercises, exerciseOverrides]);

  const unmergeToast = useCallback(
    (ids: string[], tail: { cn: string; en: string }) => {
      const names = ids.map(displayNameOf).filter(Boolean);
      if (!names.length) return;
      toast(
        lang === Language.CN
          ? `「${names.join('」「')}」已拆回成独立动作${tail.cn}`
          : `${names.map(n => `"${n}"`).join(', ')} ${names.length > 1 ? 'are' : 'is'} separate again${tail.en}`,
        'info',
      );
    },
    [displayNameOf, lang, toast],
  );

  /** mergeExerciseInto 反过来做：并入后记在目标名下的记录留在目标上（同删做法：记录带着当时的名字） */
  const unmergeExercise = useCallback(
    (sourceId: string) => {
      if (!exerciseOverrides[sourceId]?.mergedInto) return;
      commitLib(planUnmerge(DEFAULT_EXERCISES, libState, [sourceId]));
      unmergeToast([sourceId], { cn: '', en: '' });
    },
    [commitLib, exerciseOverrides, libState, unmergeToast],
  );

  /** 已成孤儿的并入（做法被删了、来源还挂着 mergedInto）：「已删除」托盘列出它们，恢复走拆回（审查 C29） */
  const orphanMerges = useMemo(() => {
    const ids = new Set(orphanMergesIn(DEFAULT_EXERCISES, libState));
    return [...DEFAULT_EXERCISES, ...customExercises].filter(d => ids.has(d.id)).map(d => mergeOverride(d, exerciseOverrides[d.id]));
  }, [customExercises, exerciseOverrides, libState]);

  const restoreLibraryExercise = useCallback(
    (exId: string) => {
      // 并入的动作（只有孤儿会出现在「已删除」里）：恢复就是拆回，清掉 mergedInto 和 hidden
      if (exerciseOverrides[exId]?.mergedInto) {
        unmergeExercise(exId);
        return;
      }
      writeHidden(exId, false);
      toast(lang === Language.CN ? `已恢复「${displayNameOf(exId)}」` : `Restored "${displayNameOf(exId)}"`, 'success');
    },
    [displayNameOf, exerciseOverrides, lang, toast, unmergeExercise, writeHidden],
  );

  /**
   * 改名（第 7 条）。改的是动作库里的名字，历史记录一条都不改写 ——
   * 旧名推进 aliases，名字解析靠它把旧记录认回来；历史 / PR / 图表 / 备注 / 设置 / 收藏跟着走。
   *   - 覆盖层 name 按语言合并（只动当前语言那一个）
   *   - 与别的动作现名 / 曾用名重名 → 拒绝（否则两个动作的历史会被认成一个）
   *   - 备注 / 维度配置 / 收藏的原键搬到新名下（视图本来就认得旧键，搬是为了存储整洁）
   *   - 撞上已删除的动作：当成同一个动作接回来（planAbsorb），不提示
   */
  const renameExercise = useCallback(
    (exerciseId: string, newName: string): boolean => {
      const next = newName.trim();
      const def = [...DEFAULT_EXERCISES, ...customExercises].find(d => d.id === exerciseId);
      if (!def || !next) return false;
      const current = exerciseOverrides[exerciseId] || {};
      const oldName = mergedName(def, current)[lang];
      if (next === oldName) return true;

      const clash = nameClashOf(next, exerciseId);
      if (clash) {
        // 撞上的是已删除的动作：当成同一个动作接回来（B44），不提示；其余照旧拒绝
        const gone = clash.kind === 'current' ? mergeOverride(clash.def, exerciseOverrides[clash.def.id]) : null;
        const plan = gone?.hidden && !gone.mergedInto ? planAbsorb(DEFAULT_EXERCISES, libState, exerciseId, clash.def.id) : null;
        if (!plan) {
          toast(nameClashText(clash, next, lang), 'error');
          return false;
        }
        // 备注 / 记录项 / 收藏：source 有就盖掉 target 删除前的（原键搬到 target 现名下），没有就不动
        const tgtName = mergedName(clash.def, exerciseOverrides[clash.def.id])[lang];
        const swap = <T,>(raw: Record<string, T>): Record<string, T> | null => {
          const mine = rawKeysFor(raw, oldName);
          if (!mine.length) return null;
          const out = { ...raw };
          const val = raw[mine.includes(oldName) ? oldName : mine[0]];
          for (const k of [...mine, ...rawKeysFor(raw, tgtName)]) delete out[k];
          return { ...out, [tgtName]: val };
        };
        const notes = swap(rawNotes);
        const metrics = swap(rawMetricConfigs);
        const starred = swap(rawStarred);
        const machine = copyMachineKeysIn(readAppPrefs().appPrefs, plan.moves);
        commitLib(plan.state);
        if (Object.keys(machine).length) changeAppPrefs(machine);
        if (notes) {
          setExerciseNotes(notes);
          writeJSON(LS_KEYS.exerciseNotes, notes);
        }
        if (metrics) {
          const moved = [...rawKeysFor(rawMetricConfigs, oldName), ...rawKeysFor(rawMetricConfigs, tgtName)];
          const kept = rawKeysFor(rawMetricConfigs, oldName).includes(oldName) ? oldName : rawKeysFor(rawMetricConfigs, oldName)[0];
          retagMetricAuto(metricAutoNow().includes(kept) ? [tgtName] : [], moved);
          setExerciseMetricConfigs(metrics);
          writeJSON(LS_KEYS.exerciseMetricConfigs, metrics);
          storage.setItem(LS_KEYS.metricsLastUpdate, String(Date.now()));
        }
        if (starred) {
          setStarredExercises(starred);
          writeJSON(LS_KEYS.starredExercises, starred);
          storage.setItem(LS_KEYS.starredLastUpdate, String(Date.now()));
        }
        return true;
      }

      // 在改名前的状态下找出要搬的原键（此刻的 resolveName 还认旧名）
      const moveKeys = <T,>(raw: Record<string, T>): Record<string, T> | null => {
        const keys = rawKeysFor(raw, oldName);
        if (!keys.length) return null;
        const out = { ...raw };
        const keep = keys.includes(oldName) ? oldName : keys[0];
        const val = raw[keep];
        for (const k of keys) delete out[k];
        return { ...out, [next]: val };
      };
      const notes = moveKeys(rawNotes);
      const metrics = moveKeys(rawMetricConfigs);
      const starred = moveKeys(rawStarred);

      // 自建动作中英本来是同一个名字：改名两种语言一起改（rename-custom-only-current-lang ——
      // 只改当前语言的话，切到英文还是旧名，还会跟另一个同名动作撞在一起）。内置动作仍按语言改。
      const isCustom = customExercises.some(c => c.id === exerciseId);
      const otherLang = lang === Language.CN ? Language.EN : Language.CN;
      const otherOld = mergedName(def, current)[otherLang];
      // 曾用名：旧名进去、新名出来（改回原来的名字时它就不再是「曾用」）
      const aliases = [
        ...new Set([...(current.aliases ?? []), oldName, ...(isCustom ? [otherOld] : [])]),
      ].filter(a => a && a !== next);
      const name = isCustom
        ? { cn: next, en: next }
        : { ...((current.name as ExerciseDefinition['name']) || {}), [lang]: next };
      const updated = {
        ...exerciseOverrides,
        [exerciseId]: { ...current, name, aliases } as Partial<ExerciseDefinition>,
      };
      setExerciseOverrides(updated);
      writeJSON(LS_KEYS.exerciseOverrides, updated);
      if (notes) {
        setExerciseNotes(notes);
        writeJSON(LS_KEYS.exerciseNotes, notes);
      }
      if (metrics) {
        // 自动标记跟着值搬：搬过去的是 moveKeys 留下的那条，它是自动写的新名也算
        const moved = rawKeysFor(rawMetricConfigs, oldName);
        const kept = moved.includes(oldName) ? oldName : moved[0];
        retagMetricAuto(metricAutoNow().includes(kept) ? [next] : [], moved);
        setExerciseMetricConfigs(metrics);
        writeJSON(LS_KEYS.exerciseMetricConfigs, metrics);
        storage.setItem(LS_KEYS.metricsLastUpdate, String(Date.now()));
      }
      if (starred) {
        setStarredExercises(starred);
        writeJSON(LS_KEYS.starredExercises, starred);
        storage.setItem(LS_KEYS.starredLastUpdate, String(Date.now()));
      }
      markPrefsUpdated();
      scheduleDebouncedFitlogPush();
      return true;
    },
    [
      changeAppPrefs,
      commitLib,
      customExercises,
      exerciseOverrides,
      findExerciseDef,
      lang,
      libState,
      nameClashOf,
      rawKeysFor,
      rawMetricConfigs,
      rawNotes,
      rawStarred,
      toast,
      variantAliasesOf,
    ],
  );

  const addCustomExercise = useCallback((ex: ExerciseDefinition) => {
    setCustomExercises(prev => {
      const next = [ex, ...prev];
      writeJSON(LS_KEYS.customExercises, next);
      return next;
    });
    markPrefsUpdated();
    scheduleDebouncedFitlogPush();
  }, []);

  /** 写某个部位的细分布局（upsert 那一条 regionLayout） */
  const writeLayout = useCallback((part: string, patch: { order?: string[]; hidden?: string[] }) => {
    setCustomTags(prev => {
      const id = `regionLayout:${part}`;
      const cur = prev.find(t => t.id === id);
      const nextTag: CustomTag = { id, name: '', category: 'regionLayout', parentPart: part, ...cur, ...patch };
      const next = cur ? prev.map(t => (t.id === id ? nextTag : t)) : [...prev, nextTag];
      writeJSON(LS_KEYS.customTags, next);
      return next;
    });
    markPrefsUpdated();
    scheduleDebouncedFitlogPush();
  }, []);

  const addRegionTag = useCallback(
    (part: string, name: string): string | null => {
      const n = name.trim();
      if (!n) return null;
      if (regionsOf(part).some(r => sameName(getTagName(r.id), n))) {
        dupToast(n, getTagName(part));
        return null;
      }
      // 撞上删掉的系统细分（duplicate-names-allowed：原先会建出第二个「中缝」）：直接恢复它
      const lay = layoutOf(part);
      const hiddenSys = (lay?.hidden ?? []).find(
        h => (BODY_REGIONS[part] ?? []).includes(h) && sameName(getTagName(h), n),
      );
      if (hiddenSys) {
        writeLayout(part, { hidden: (lay?.hidden ?? []).filter(h => h !== hiddenSys) });
        toast(lang === Language.CN ? `已恢复细分「${n}」` : `Restored "${n}"`, 'success');
        return hiddenSys;
      }
      const id = `rg_${Date.now()}`;
      setCustomTags(prev => {
        const next = [...prev, { id, name: n, category: 'region' as const, parentPart: part }];
        writeJSON(LS_KEYS.customTags, next);
        return next;
      });
      markPrefsUpdated();
      scheduleDebouncedFitlogPush();
      return id;
    },
    [dupToast, getTagName, lang, layoutOf, regionsOf, toast, writeLayout],
  );

  /** 写做法表：自建动作写定义本身、内置动作写覆盖层；删掉的内置做法记 removedVariants、自己的做法进墓碑（utils/exerciseMerge） */
  const writeVariants = useCallback(
    (exerciseName: string, next: ExerciseVariant[]) => {
      const def = findExerciseDef(exerciseName);
      if (def) commitLib(withVariantsIn(DEFAULT_EXERCISES, libState, def.id, next));
    },
    [commitLib, findExerciseDef, libState],
  );

  /** 不在表上、记录还按名字认的做法（原样，name 可能是空的） */
  const goneRawOf = useCallback(
    (def: ExerciseDefinition) => goneVariantsOf(DEFAULT_EXERCISES, mergeOverride(def, exerciseOverrides[def.id])),
    [exerciseOverrides],
  );
  /** 「动作名（做法名）」撞了别的动作：给出那个标签 */
  const variantLabelTaken = useCallback(
    (def: ExerciseDefinition, variant: string): string | undefined => {
      const names = mergedName(def, exerciseOverrides[def.id]);
      return [`${names.cn}（${variant}）`, `${names.en} (${variant})`].find(label => nameClashOf(label, def.id));
    },
    [exerciseOverrides, nameClashOf],
  );
  /** 这个做法名在这个动作里能不能用（口径见 utils/exerciseMerge.variantNameStatus） */
  const variantStatusOf = useCallback(
    (exerciseName: string, name: string, exceptId?: string) => {
      const def = findExerciseDef(exerciseName)!;
      return variantNameStatus({
        name,
        variants: variantsOf(exerciseName),
        deleted: withVariantNames(goneRawOf(def)),
        standardName: mergeOverride(def, exerciseOverrides[def.id]).standardName,
        exceptId,
        labelTaken: n => variantLabelTaken(def, n),
      });
    },
    [exerciseOverrides, findExerciseDef, goneRawOf, variantLabelTaken, variantsOf, withVariantNames],
  );
  /** 这个名字已经被占着：提示并返回 true。删掉的做法不算占着（新建同名就是接回它） */
  const refuseTaken = useCallback(
    (name: string, s: ReturnType<typeof variantStatusOf>): boolean => {
      const cn = lang === Language.CN;
      if (s.kind === 'taken') toast(cn ? `已经有「${name}」这个做法了` : `"${name}" already exists`, 'error');
      else if (s.kind === 'label') toast(cn ? `「${s.label}」已经是一个动作的名字` : `"${s.label}" is already an exercise name`, 'error');
      else return false;
      return true;
    },
    [lang, toast],
  );

  /** 把一个自建标签从表上拿掉（连同它的改名） */
  const dropTag = useCallback((id: string) => {
    setCustomTags(prev => {
      const next = prev.filter(ct => ct.id !== id);
      writeJSON(LS_KEYS.customTags, next);
      return next;
    });
    setTagRenameOverrides(prev => {
      const next = { ...prev };
      delete next[id];
      writeJSON(LS_KEYS.tagRenameOverrides, next);
      return next;
    });
    markPrefsUpdated();
    scheduleDebouncedFitlogPush();
  }, []);

  /** 在用的动作（合并覆盖层、没隐藏、没并走） */
  const liveDefs = useMemo(
    () =>
      [...DEFAULT_EXERCISES, ...customExercises]
        .filter(d => !exerciseOverrides[d.id]?.hidden && !exerciseOverrides[d.id]?.mergedInto)
        .map(d => mergeOverride(d, exerciseOverrides[d.id])),
    [customExercises, exerciseOverrides],
  );

  const deleteTag = useCallback(
    async (id: string) => {
      const tag = customTags.find(ct => ct.id === id);
      if (!tag) return false;
      // 先确认（2026-12-08 规则 1：撤销只在内存里，过期后同名重建接不回原来的 id）。动作上的引用原样留着 ——
      // 细分：effectiveRegion 认不到被删的 id，动作自然回到「未细分」；
      // 部位：effectivePart 认不到，动作落到「未分部位」；器材：getTagName 返回空，不显示，按它存的台馆档案里不再列。
      // 撤销把标签放回原位置，动作和台也就回去了。
      const category = tag.category as DeletableTag;
      const cn = lang === Language.CN;
      const name = getTagName(id);
      const { noun, then } = TAG_DELETE_TEXT[category];
      const impact = tagImpact(liveDefs, appPrefsNow().gymRigs, id, category);
      const used = usedText(impact, cn);
      const ok = await confirmDelete({
        name,
        impact: sentence(
          [
            used ? (cn ? `${used}会${then[0]}` : `${used} will ${then[1]}`) : cn ? '没有动作在用它' : 'No exercise uses it',
            impact.rigs ? (cn ? `各馆给它存的 ${impact.rigs} 台不再列出` : `${impact.rigs} ${plural(impact.rigs, 'saved rig')} will no longer be listed`) : '',
          ],
          cn,
        ),
      });
      if (!ok) return false;
      // 按这件器材 / 配件建的做法（无名）先把名字落下来，不然删完就没名字了
      if (category === 'equipment' || category === 'attachment') commitLib(planBakeEquipmentName(libState, id, category, getTagName));

      dropTag(id);

      // 有几个动作跟着变了在当前页面看不全：说一声（点错了用顶栏的全局撤销，2026-10-25 拆掉撤销条）
      toast(
        cn
          ? `已删除${noun[0]}「${name}」${used ? `，${used}${then[0]}` : ''}`
          : `${noun[1]} "${name}" deleted${used ? ` — ${used} affected` : ''}`,
        'info',
      );
      return true;
    },
    [commitLib, confirmDelete, customTags, dropTag, getTagName, lang, libState, liveDefs, toast],
  );

  /** 会把做法合成一个（记录分不回来）的三条路都先问（§12.5 例外）：器材 / 配件改名、做法名改名、做法并入 */
  const confirmFold = useCallback(
    (title: string, message: string) => confirm({ title, message, confirmLabel: lang === Language.CN ? '合并' : 'Merge', danger: true }),
    [confirm, lang],
  );

  const renameTag = useCallback(
    (id: string, newName: string): boolean | Promise<boolean> => {
      const name = newName.trim();
      if (!name) return false;
      // 细分只在同一部位下查重（「内收」既可以是腿部细分，也可以是别处的东西）；
      // 被删掉（隐藏）的系统细分也算，不然恢复它时就成了两个同名
      const part = systemRegionPart(id) ?? customTags.find(t => t.id === id)?.parentPart;
      if (part) {
        const hiddenSys = (layoutOf(part)?.hidden ?? []).filter(h => (BODY_REGIONS[part] ?? []).includes(h));
        if ([...regionsOf(part).map(r => r.id), ...hiddenSys].some(r => r !== id && sameName(getTagName(r), name))) {
          dupToast(name, getTagName(part));
          return false;
        }
      } else {
        // 部位之间、器材之间不许重名（原先「肩部」能改成「胸部」，部位行出现两个胸部）
        const kind = kindOfTag(id);
        if (kind && idsOfKind(kind).some(t => t.toLowerCase() !== id.toLowerCase() && sameName(getTagName(t), name))) {
          dupToast(name);
          return false;
        }
      }
      // 器材 / 配件改名：按它建的做法跟着换名字，撞上同名做法的合成一个（和改名同一步撤销）
      const kind = kindOfTag(id);
      const gear =
        kind === 'equipment' || kind === 'attachment'
          ? planTagRenamed(DEFAULT_EXERCISES, libState, id, name, list =>
              (list ?? []).map(v => {
                const tag = v.attachment || v.equipment || '';
                return v.name ? v : { ...v, name: tag.toLowerCase() === id.toLowerCase() ? name : getTagName(tag) || v.id };
              }),
            )
          : undefined;
      const cn = lang === Language.CN;
      if (gear?.blocked) {
        const d = liveDefs.find(x => x.id === gear.blocked);
        const owner = d ? mergedName(d, exerciseOverrides[d.id])[lang] : '';
        toast(cn ? `「${owner}」的默认做法就叫「${name}」，换个名字` : `The default variant of "${owner}" is already "${name}"`, 'error');
        return false;
      }
      const apply = () => {
        // 改回内置名＝恢复默认：覆盖删掉，两种语言都回各自的默认名
        const systemName = customTags.some(ct => ct.id.toLowerCase() === id.toLowerCase()) ? undefined : systemTagName(id, lang);
        setTagRenameOverrides(prev => {
          const updated = nextTagOverrides(prev, id, name, systemName);
          writeJSON(LS_KEYS.tagRenameOverrides, updated);
          return updated;
        });
        // 原先两样都没做：改名只活在本机，下次拉远端还会被旧快照盖回去
        markPrefsUpdated();
        scheduleDebouncedFitlogPush();
        return true;
      };
      if (!gear?.merged) return apply();
      return confirmFold(
        cn ? `改成「${name}」？` : `Rename to "${name}"?`,
        cn
          ? `有 ${gear.merged} 个做法已经叫「${name}」，会和按它建的做法合成一个，记录算到一起，之后分不开。`
          : `${gear.merged} ${plural(gear.merged, 'variant')} already named "${name}" will be merged with the one built on it. Their history can't be split back.`,
      ).then(ok => {
        if (!ok) return false;
        commitLib(gear.state);
        const machine = copyMachineKeysIn(readAppPrefs().appPrefs, gear.moves);
        if (Object.keys(machine).length) changeAppPrefs(machine);
        toast(cn ? `已改名，${gear.merged} 个同名做法合成了一个` : `Renamed; ${gear.merged} ${plural(gear.merged, 'same-named variant')} merged`, 'info');
        return apply();
      });
    },
    [changeAppPrefs, commitLib, confirmFold, customTags, dupToast, exerciseOverrides, getTagName, idsOfKind, kindOfTag, lang, layoutOf, libState, liveDefs, regionsOf, toast],
  );

  const addVariant = useCallback(
    (exerciseName: string, name: string): string | null => {
      const n = name.trim();
      if (!n || !findExerciseDef(exerciseName)) return null;
      if (refuseTaken(n, variantStatusOf(exerciseName, n))) return null;
      // 同名的做法删过：接回旧 id（墓碑 / 被删的内置做法），底稿、比上次、馆设置、稳定键都接回旧记录（审查 gap-6#7）
      const plan = planAddVariant(rawVariantsOf(exerciseName), goneRawOf(findExerciseDef(exerciseName)!), withVariantNames, n, `v_${Date.now()}`);
      writeVariants(exerciseName, plan.list);
      return plan.id;
    },
    [findExerciseDef, goneRawOf, refuseTaken, variantStatusOf, rawVariantsOf, withVariantNames, writeVariants],
  );

  /** 写一条按器材（或配件，attachment 给了）建的做法（无名，名字跟它走）；name 只用来查重 */
  const putGearVariant = useCallback(
    (exerciseName: string, equipment: string, name: string, resistance: Resistance | undefined, attachment?: string): string | null => {
      const def = findExerciseDef(exerciseName);
      if (!def || !name) return null;
      if (refuseTaken(name, variantStatusOf(exerciseName, name))) return null;
      const plan = planGearVariant({
        list: rawVariantsOf(exerciseName),
        tombstones: goneRawOf(def),
        gear: attachment ? { attachment } : { equipment, resistance },
        name,
        newId: `v_${Date.now()}`,
      });
      writeVariants(exerciseName, plan.list);
      return plan.id;
    },
    [findExerciseDef, goneRawOf, rawVariantsOf, refuseTaken, variantStatusOf, writeVariants],
  );
  /** 动作自己现在的阻力：配件（直杆、V 把）不改变重量从哪来，按它建的做法、就地新建的器材都沿用这个 */
  const ownResistance = useCallback(
    (exerciseName: string) => {
      const def = findExerciseDef(exerciseName);
      return def ? attrsOf(mergeOverride(def, exerciseOverrides[def.id])).resistance : undefined;
    },
    [attrsOf, exerciseOverrides, findExerciseDef],
  );
  const addVariantByEquipment = useCallback(
    (exerciseName: string, equipment: string): string | null => {
      // 还没设阻力的自建器材：阻力写成动作现在的
      const tag = customTags.find(t => t.category === 'equipment' && t.id.toLowerCase() === equipment.toLowerCase());
      return putGearVariant(exerciseName, equipment, getTagName(equipment), tag && !tag.resistance ? ownResistance(exerciseName) : undefined);
    },
    [customTags, getTagName, ownResistance, putGearVariant],
  );
  const addVariantByNewEquipment = useCallback(
    (exerciseName: string, name: string): string | null => {
      const n = name.trim();
      // 先查做法重名：不然器材建出来了、做法没建成
      if (!n || refuseTaken(n, variantStatusOf(exerciseName, n))) return null;
      const id = addTag('equipment', n, { resistance: ownResistance(exerciseName) });
      // 这一刻新器材还没进状态，名字直接给
      return id && putGearVariant(exerciseName, id, n, undefined);
    },
    [addTag, ownResistance, putGearVariant, refuseTaken, variantStatusOf],
  );

  const addVariantByAttachment = useCallback(
    (exerciseName: string, name: string): string | null => {
      const n = name.trim();
      // 先查做法重名：不然配件建出来了、做法没建成
      if (!n || refuseTaken(n, variantStatusOf(exerciseName, n))) return null;
      const id = attachmentIds.find(a => sameName(getTagName(a), n)) ?? addTag('attachment', n);
      return id && putGearVariant(exerciseName, '', n, undefined, id);
    },
    [addTag, attachmentIds, getTagName, putGearVariant, refuseTaken, variantStatusOf],
  );

  const mergeEquipment = useCallback(
    async (from: string, to: string) => {
      const kind = customTags.find(t => t.id === from)?.category;
      if ((kind !== 'equipment' && kind !== 'attachment') || from.toLowerCase() === to.toLowerCase()) return false;
      const cn = lang === Language.CN;
      const [fromName, toName] = [getTagName(from), getTagName(to)];
      const impact = tagImpact(liveDefs, appPrefsNow().gymRigs, from, kind);
      const used = usedText(impact, cn);
      const resistances = kind === 'equipment' ? resistancesUsing(liveDefs, from, customTags) : [];
      const misfit = resistances.some(r => effectiveResistance(to, r, customTags) !== r);
      const ok = await confirm({
        title: cn ? `把「${fromName}」并入「${toName}」？` : `Merge "${fromName}" into "${toName}"?`,
        message: sentence(
          [
            used ? (cn ? `${used}改用「${toName}」` : `${used} will use "${toName}"`) : cn ? '没有动作在用它' : 'No exercise uses it',
            misfit ? (cn ? `原来的阻力在「${toName}」上用不了，改按它的阻力算重量` : `Their load type does not exist on "${toName}"; its own applies`) : '',
            impact.rigs ? (cn ? `各馆给它存的 ${impact.rigs} 台${misfit ? '里用得上的' : ''}一起过去` : `Saved rigs move along (${impact.rigs})`) : '',
          ],
          cn,
        ),
        confirmLabel: cn ? '并入' : 'Merge',
        danger: true,
      });
      if (!ok) return false;
      const { state, moves } = planMergeEquipment(DEFAULT_EXERCISES, libState, from, to, kind, getTagName, customTags);
      commitLib(state);
      const machine = copyMachineKeysIn(readAppPrefs().appPrefs, moves);
      // 馆里按器材存的台跟着并过去；配件不影响重量，没有台
      if (kind === 'equipment') {
        changeAppPrefs({ ...machine, gymRigs: mergeEquipmentRigs(appPrefsNow().gymRigs, from, to, [...resistances, defaultResistance(from, customTags)], customTags) });
      } else if (Object.keys(machine).length) changeAppPrefs(machine);
      dropTag(from);
      toast(cn ? `「${fromName}」已并入「${toName}」` : `"${fromName}" merged into "${toName}"`, 'info');
      return true;
    },
    [changeAppPrefs, commitLib, confirm, customTags, dropTag, getTagName, lang, libState, liveDefs, toast],
  );

  const namedVariants = useMemo(() => namedVariantUses(liveDefs), [liveDefs]);

  const variantNameToAttachment = useCallback(
    (name: string) => {
      const uses = namedVariants.find(n => n.name === name)?.uses;
      if (!uses?.length) return;
      const id = attachmentIds.find(a => sameName(getTagName(a), name)) ?? addTag('attachment', name);
      if (!id) return;
      commitLib(planVariantsToAttachment(libState, uses, id));
      toast(
        lang === Language.CN ? `「${name}」已转成配件，${uses.length} 个做法改用它` : `"${name}" is now an attachment, used by ${uses.length} ${plural(uses.length, 'variant')}`,
        'info',
      );
    },
    [addTag, attachmentIds, commitLib, getTagName, lang, libState, namedVariants, toast],
  );

  const equipmentToAttachment = useCallback(
    async (id: string, host: string) => {
      if (!customTags.some(t => t.category === 'equipment' && t.id === id) || id.toLowerCase() === host.toLowerCase()) return false;
      const cn = lang === Language.CN;
      const [name, hostName] = [getTagName(id), getTagName(host)];
      const impact = tagImpact(liveDefs, appPrefsNow().gymRigs, id, 'equipment');
      const used = usedText(impact, cn);
      const resistances = resistancesUsing(liveDefs, id, customTags);
      const misfit = resistances.some(r => effectiveResistance(host, r, customTags) !== r);
      const ok = await confirm({
        title: cn ? `把「${name}」转成配件？` : `Turn "${name}" into an attachment?`,
        message: sentence(
          [
            used ? (cn ? `${used}改用「${hostName}」、配件写「${name}」` : `${used} will use "${hostName}" with "${name}" attached`) : cn ? '没有动作在用它' : 'No exercise uses it',
            misfit ? (cn ? `原来的阻力在「${hostName}」上用不了，改按它的阻力算重量` : `Their load type does not exist on "${hostName}"; its own applies`) : '',
            impact.rigs ? (cn ? `各馆给它存的 ${impact.rigs} 台${misfit ? '里用得上的' : ''}归到「${hostName}」` : `Saved rigs move to "${hostName}" (${impact.rigs})`) : '',
          ],
          cn,
        ),
        confirmLabel: cn ? '转成配件' : 'Convert',
        danger: true,
      });
      if (!ok) return false;
      const all = [...DEFAULT_EXERCISES, ...customExercises];
      const exerciseOf = (defId: string) => {
        const d = all.find(x => x.id === defId);
        const merged = d && mergeOverride(d, exerciseOverrides[defId]);
        return { equipment: merged?.equipment ?? '', resistance: merged?.resistance };
      };
      commitLib(planEquipmentToAttachment(libState, id, host, exerciseOf, customTags));
      changeAppPrefs({ gymRigs: mergeEquipmentRigs(appPrefsNow().gymRigs, id, host, [...resistances, defaultResistance(id, customTags)], customTags) });
      setCustomTags(prev => {
        const next = prev.map(t => (t.id === id ? (({ resistance: _r, ...rest }) => ({ ...rest, category: 'attachment' as const }))(t) : t));
        writeJSON(LS_KEYS.customTags, next);
        return next;
      });
      markPrefsUpdated();
      scheduleDebouncedFitlogPush();
      toast(cn ? `「${name}」已转成挂在「${hostName}」上的配件` : `"${name}" is now an attachment on "${hostName}"`, 'info');
      return true;
    },
    [changeAppPrefs, commitLib, confirm, customExercises, customTags, exerciseOverrides, getTagName, lang, libState, liveDefs, toast],
  );

  const renameVariantName = useCallback(
    async (from: string, to: string): Promise<boolean> => {
      const n = to.trim();
      const uses = namedVariants.find(x => x.name === from)?.uses;
      if (!n || !uses?.length) return false;
      if (n === from) return true;
      const r = planRenameVariantsNamed(DEFAULT_EXERCISES, libState, uses, n, withVariantNames, (defId, v) => {
        const d = liveDefs.find(x => x.id === defId);
        return d && variantLabelTaken(d, v);
      });
      const cn = lang === Language.CN;
      if (r.state === libState) {
        toast(
          r.blocked.length
            ? cn ? `没改成：「${n}」在用它的动作里被删过的做法或别的动作占着` : `Not renamed: "${n}" is taken by a deleted variant or another exercise`
            : cn ? `没改成：两边都是并入来的做法，先在做法里拆回一个` : 'Not renamed: both variants came from merged exercises. Split one back first',
          'error',
        );
        return false;
      }
      if (
        r.merged &&
        !(await confirmFold(
          cn ? `把「${from}」改成「${n}」？` : `Rename "${from}" to "${n}"?`,
          cn
            ? `${r.merged} 个动作里已经有「${n}」，两个做法的记录会算成一个，之后分不开。`
            : `${r.merged} ${plural(r.merged, 'exercise')} already ${r.merged === 1 ? 'has' : 'have'} "${n}". The two histories become one and can't be split back.`,
        ))
      ) {
        return false;
      }
      commitLib(r.state);
      const machine = copyMachineKeysIn(readAppPrefs().appPrefs, r.moves);
      if (Object.keys(machine).length) changeAppPrefs(machine);
      const msg = cn
        ? `「${from}」已改成「${n}」${r.merged ? `，${r.merged} 个动作里和原有的「${n}」合成一个` : ''}${r.skipped.length ? `；${r.skipped.length} 个动作两边都是并入来的，没动` : ''}${r.blocked.length ? `；${r.blocked.length} 个动作里这个名字用不了（删过的做法或别的动作占着），没动` : ''}`
        : `"${from}" renamed to "${n}"${r.merged ? `; merged in ${r.merged} ${plural(r.merged, 'exercise')}` : ''}${r.skipped.length ? `; ${r.skipped.length} skipped` : ''}${r.blocked.length ? `; name unavailable in ${r.blocked.length}` : ''}`;
      toast(msg, 'info');
      return true;
    },
    [changeAppPrefs, commitLib, confirmFold, lang, libState, liveDefs, namedVariants, toast, variantLabelTaken, withVariantNames],
  );

  const renameVariant = useCallback(
    (exerciseName: string, id: string, name: string): boolean => {
      const n = name.trim();
      if (!n) return false;
      const status = variantStatusOf(exerciseName, n, id);
      if (status.kind === 'same') return true;
      if (refuseTaken(n, status)) return false;
      if (status.kind === 'deleted') {
        toast(
          lang === Language.CN
            ? `「${n}」是删掉的做法，要接回它的记录请新建同名做法`
            : `"${n}" was a deleted variant — add it as a new variant to bring its history back`,
          'error',
        );
        return false;
      }
      writeVariants(exerciseName, rawVariantsOf(exerciseName).map(v => (v.id === id ? { ...v, name: n } : v)));
      return true;
    },
    [lang, toast, refuseTaken, variantStatusOf, rawVariantsOf, writeVariants],
  );

  /**
   * 删做法（入口先确认）：历史记录带着删时的名字（墓碑），照样能显示、照样单独算 PR。
   * 并入生成的做法先把并进来的旧动作拆回、再删（同一次写入，撤销是一步）：不然那些旧记录没有 variantName，
   * 会整批落进目标的「标准」（审查 C29）。
   */
  const removeVariant = useCallback(
    (exerciseName: string, id: string) => {
      const def = findExerciseDef(exerciseName);
      if (!def || !variantsOf(exerciseName).some(v => v.id === id)) return;
      const { state, unmerged } = planRemoveVariant(DEFAULT_EXERCISES, libState, def.id, id);
      commitLib(state);
      unmergeToast(unmerged, { cn: '，做法已删', en: '; the variant is deleted' });
    },
    [commitLib, findExerciseDef, libState, unmergeToast, variantsOf],
  );

  /** 给默认做法起名 / 改名；空＝改回「默认」。和别的做法重名就拒绝 */
  const renameStandard = useCallback(
    (exerciseName: string, name: string): boolean => {
      const def = findExerciseDef(exerciseName);
      if (!def) return false;
      const n = name.trim();
      if (n === standardNameOf(exerciseName)) return true;
      const reset = !n || isStandardWord(n);
      if (!reset) {
        // 默认做法的名字不进身份键，不用查「动作名（做法名）」
        const status = variantNameStatus({ name: n, variants: variantsOf(exerciseName), deleted: withVariantNames(goneRawOf(def)) });
        if (refuseTaken(n, status)) return false;
        if (status.kind === 'deleted') {
          toast(lang === Language.CN ? `「${n}」是删掉的做法，默认做法不能叫它` : `"${n}" was a deleted variant`, 'error');
          return false;
        }
      }
      commitLib(writeDef(libState, def.id, { standardName: reset ? undefined : n }));
      return true;
    },
    [commitLib, findExerciseDef, goneRawOf, lang, libState, refuseTaken, standardNameOf, toast, variantsOf, withVariantNames],
  );

  /**
   * 做法并回默认（into 不给，utils/exerciseMerge.planFoldVariant）或并进同一个动作的另一个做法（planFoldVariantInto）：
   * 它的记录以后按并进去的那个认；馆里按它存的设置复制过去（目标已有的不覆盖）。分不回来，先确认。
   */
  const foldVariant = useCallback(
    async (exerciseName: string, id: string, into?: string) => {
      const def = findExerciseDef(exerciseName);
      const v = variantsOf(exerciseName).find(x => x.id === id);
      if (!def || !v) return false;
      const next = into
        ? planFoldVariantInto(DEFAULT_EXERCISES, libState, def.id, id, into)
        : planFoldVariant(DEFAULT_EXERCISES, libState, def.id, id, v.name);
      if (!next) return false;
      const cn = lang === Language.CN;
      const target = into ? variantsOf(exerciseName).find(x => x.id === into)!.name : standardNameOf(exerciseName);
      const ok = await confirmFold(
        cn ? `把「${v.name}」并入「${target}」？` : `Merge "${v.name}" into "${target}"?`,
        cn ? `「${v.name}」的记录都会算到「${target}」名下，之后分不开。` : `Its history moves to "${target}" and can't be split back.`,
      );
      if (!ok) return false;
      commitLib(next);
      const machine = copyMachineKeysIn(readAppPrefs().appPrefs, [[`|${def.id}|${id}`, `|${def.id}|${into ?? ''}`]]);
      if (Object.keys(machine).length) changeAppPrefs(machine);
      return true;
    },
    [changeAppPrefs, commitLib, confirmFold, findExerciseDef, lang, libState, standardNameOf, variantsOf],
  );

  const updateVariant = useCallback(
    (exerciseName: string, id: string, patch: Partial<Omit<ExerciseVariant, 'id'>>) => {
      writeVariants(
        exerciseName,
        rawVariantsOf(exerciseName).map(v => {
          if (v.id !== id) return v;
          const next: ExerciseVariant = { ...v, ...patch };
          if (!next.region) delete next.region;
          // 做法只有一个细分就不写 regions（内置做法没有次要细分要盖）
          if (!next.region || (next.regions?.length ?? 0) < 2) delete next.regions;
          if (!next.tags?.length) delete next.tags;
          if (next.resistance === undefined) delete next.resistance;
          if (!next.equipment) delete next.equipment;
          if (next.attachment === undefined) delete next.attachment;
          return next;
        }),
      );
    },
    [rawVariantsOf, writeVariants],
  );

  const setVariantAttrs = useCallback(
    (exerciseName: string, id: string, equipment: string, resistance?: Resistance) => {
      signEditRef.current = signedLoadRef.current;
      // '' = 跟动作走：不留 equipment 键，旧 tags 也清掉（不然旧标签又被换算回来）
      updateVariant(exerciseName, id, { ...attrsPatch(equipment, resistance), ...(equipment ? {} : { equipment: undefined }) });
    },
    [updateVariant],
  );

  const setAttachment = useCallback(
    (exerciseName: string, variantId: string | undefined, attachment: string | undefined) => {
      const def = findExerciseDef(exerciseName);
      if (!def) return;
      if (variantId) updateVariant(exerciseName, variantId, { attachment });
      else commitLib(writeDef(libState, def.id, { attachment: attachment || undefined }));
    },
    [commitLib, findExerciseDef, libState, updateVariant],
  );

  /** 写动作定义上的一个字段：自建动作写定义本身、内置动作写覆盖层 */
  const writeDefField = useCallback(
    (defId: string, patch: Partial<ExerciseDefinition>) => {
      if (customExercises.some(c => c.id === defId)) {
        setCustomExercises(prev => {
          const list = prev.map(c => (c.id === defId ? { ...c, ...patch } : c));
          writeJSON(LS_KEYS.customExercises, list);
          return list;
        });
      } else {
        setExerciseOverrides(prev => {
          const updated = { ...prev, [defId]: { ...(prev[defId] || {}), ...patch } };
          writeJSON(LS_KEYS.exerciseOverrides, updated);
          return updated;
        });
      }
      markPrefsUpdated();
      scheduleDebouncedFitlogPush();
    },
    [customExercises],
  );

  const signedLoadOf = useCallback(
    (ex: string | { name: string; variantId?: string }): boolean => {
      const name = typeof ex === 'string' ? ex : ex.name;
      const def = findExerciseDef(name);
      if (!def) return false;
      const merged = mergeOverride(def, exerciseOverrides[def.id]);
      const vid = typeof ex === 'string' ? undefined : variantIdOf(ex);
      const v = variantEntryIn(vid, merged.variants, merged.deletedVariants);
      return signedLoadIn(merged, variantAttrs(v), attrsOf(merged, vid).resistance);
    },
    [attrsOf, exerciseOverrides, findExerciseDef, variantIdOf],
  );
  signedLoadRef.current = signedLoadOf;

  const barOf = useCallback(
    (exerciseName: string) => {
      const def = findExerciseDef(exerciseName);
      return def ? mergeOverride(def, exerciseOverrides[def.id]).bar : undefined;
    },
    [findExerciseDef, exerciseOverrides],
  );
  const setBar = useCallback(
    (exerciseName: string, bar: import('../utils/plates').BarChoice) => {
      const def = findExerciseDef(exerciseName);
      if (def) writeDefField(def.id, { bar });
    },
    [findExerciseDef, writeDefField],
  );

  const mergeExerciseInto = useCallback(
    (sourceId: string, targetId: string): boolean => {
      const cn = lang === Language.CN;
      const plan = planMerge(DEFAULT_EXERCISES, libState, sourceId, targetId, {
        lang: cn ? 'cn' : 'en',
        named: withVariantNames,
        newId: `v_${Date.now()}`,
      });
      if (!plan) return false;
      commitLib(plan.state);
      // 馆设置按「馆|定义 id|做法 id」存，名字别名够不着：同一次手势里复制到目标上（审查 C31）
      const machine = copyMachineKeysIn(readAppPrefs().appPrefs, plan.moves);
      if (Object.keys(machine).length) changeAppPrefs(machine);
      toast(
        cn
          ? `「${plan.srcName}」已并入「${plan.tgtName}」，成为做法「${plan.variantName}」。之后可在「${plan.tgtName}」的做法里拆回`
          : `"${plan.srcName}" merged into "${plan.tgtName}" as variant "${plan.variantName}". You can split it back under the variants of "${plan.tgtName}"`,
        'info',
      );
      return true;
    },
    [changeAppPrefs, commitLib, lang, libState, toast, withVariantNames],
  );

  const mergedSourcesOf = useCallback(
    (exerciseName: string, variantId: string) => {
      const def = findExerciseDef(exerciseName);
      if (!def) return [];
      return mergedSourcesIn(DEFAULT_EXERCISES, libState, def.id, variantId).map(id => ({ id, name: displayNameOf(id) }));
    },
    [displayNameOf, findExerciseDef, libState],
  );

  const reorderRegions = useCallback(
    (part: string, from: number, to: number) => {
      const ids = regionsOf(part).map(r => r.id);
      if (from === to || !ids[from] || !ids[to]) return;
      ids.splice(to, 0, ids.splice(from, 1)[0]);
      writeLayout(part, { order: ids });
    },
    [regionsOf, writeLayout],
  );

  // 部位顺序借一条 regionLayout 存（id 固定 PART_ORDER_ID、不挂部位），理由同细分布局：不新增 prefs key
  const partOrder = useMemo(() => customTags.find(t => t.id === PART_ORDER_ID)?.order ?? [], [customTags]);
  const sortParts = useCallback(
    (ids: string[]) => {
      const at = (id: string) => {
        const i = partOrder.indexOf(id);
        return i < 0 ? partOrder.length + ids.indexOf(id) : i;
      };
      return [...ids].sort((a, b) => at(a) - at(b));
    },
    [partOrder],
  );
  const reorderParts = useCallback((ids: string[], from: number, to: number) => {
    if (from === to || !ids[from] || !ids[to]) return;
    const order = [...ids];
    order.splice(to, 0, order.splice(from, 1)[0]);
    setCustomTags(prev => {
      const tag: CustomTag = { id: PART_ORDER_ID, name: '', category: 'regionLayout', order };
      const next = prev.some(t => t.id === PART_ORDER_ID) ? prev.map(t => (t.id === PART_ORDER_ID ? tag : t)) : [...prev, tag];
      writeJSON(LS_KEYS.customTags, next);
      return next;
    });
    markPrefsUpdated();
    scheduleDebouncedFitlogPush();
  }, []);

  const setWarmUse = useCallback(
    (exerciseId: string, warmParts: string[], warmOnly: boolean) => {
      writeDefField(exerciseId, { warmParts, warmOnly: warmParts.length > 0 && warmOnly ? true : undefined });
    },
    [writeDefField],
  );

  const restoreRegion = useCallback(
    (part: string, id: string) => {
      writeLayout(part, { hidden: (layoutOf(part)?.hidden ?? []).filter(h => h !== id) });
    },
    [layoutOf, writeLayout],
  );

  const removeRegion = useCallback(
    async (part: string, id: string) => {
      if (!(BODY_REGIONS[part] ?? []).includes(id)) {
        void deleteTag(id); // 自建细分：删标签（确认在 deleteTag 里）
        return;
      }
      const n = tagImpact(liveDefs, appPrefsNow().gymRigs, id, 'region').exercises;
      const name = getTagName(id);
      const cn = lang === Language.CN;
      const ok = await confirmDelete({
        name,
        impact: sentence([n ? (cn ? `${n} 个动作会回到未细分` : `${n} ${plural(n, 'exercise')} will go back to unassigned`) : '', cn ? '系统细分删了能在下面恢复' : 'Built-in regions can be restored below'], cn),
      });
      if (!ok) return;
      writeLayout(part, { hidden: [...new Set([...(layoutOf(part)?.hidden ?? []), id])] });
      toast(
        lang === Language.CN
          ? `已删除细分「${name}」${n ? `，${n} 个动作回到未细分` : ''}`
          : `Region "${name}" deleted${n ? ` — ${n} back to unassigned` : ''}`,
        'info',
      );
    },
    [confirmDelete, deleteTag, getTagName, lang, layoutOf, liveDefs, toast, writeLayout],
  );

  // 内容没变就留住原来的对象：撤销 / 重做、同步重放没碰到首选项时，prefs 里各函数的身份不变，「按动作」的汇总不重算（审查 C36）
  const applyPrefsFromSnapshot = useCallback((raw: FitlogSyncedPrefs) => {
    const p = migrateWarmRegions(migrateCableTags(raw));
    const obj = <T,>(v: unknown): T => (v && typeof v === 'object' ? v : {}) as T;
    const same = <T,>(next: T) => (prev: T): T => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
    setCustomTags(same(Array.isArray(p.customTags) ? p.customTags : []));
    setCustomExercises(same(Array.isArray(p.customExercises) ? p.customExercises : []));
    setExerciseNotes(same(obj<Record<string, string>>(p.exerciseNotes)));
    setStarredExercises(same(obj<Record<string, number>>(p.starredExercises)));
    setExerciseMetricConfigs(same(obj<Record<string, string[]>>(p.exerciseMetricConfigs)));
    setTagRenameOverrides(same(obj<Record<string, string>>(p.tagRenameOverrides)));
    setExerciseOverrides(same(obj<Record<string, Partial<ExerciseDefinition>>>(p.exerciseOverrides)));
  }, []);

  const value: ExercisePrefsContextValue = useMemo(
    () => ({
      customTags,
      customExercises,
      exerciseNotes,
      exerciseMetricConfigs,
      starredExercises,
      exerciseOverrides,
      resolveName,
      findExerciseDef,
      nameClashOf,
      regionsOf,
      hiddenRegionsOf,
      variantsOf,
      variantIdOf,
      mergeAliasOf,
      stableIdOf,
      canonicalLiftId,
      orphanMerges,
      signedLoadOf,
      barOf,
      setBar,
      updateVariant,
      setVariantAttrs,
      equipmentIds,
      attrsOf,
      withVariantNames,
      mergeExerciseInto,
      mergedSourcesOf,
      unmergeExercise,
      variantLabel,
      variantTag,
      standardNameOf,
      liftKey,
      effectiveRegion,
      effectiveRegions,
      effectivePart,
      getTagName,
      getActiveMetrics,
      toggleMetric,
      resetMetricsToDefault,
      customMetricKeys,
      seedMetricsIfUnset,
      pinCardioMetrics,
      toggleStarExercise,
      saveExerciseNote,
      saveExerciseAttrs,
      renameTag,
      deleteTag,
      renameExercise,
      deleteLibraryExercise,
      restoreLibraryExercise,
      isDeletedName,
      addTag,
      setEquipmentResistance,
      takeSignEdit,
      setPartGroup,
      addCustomExercise,
      addRegionTag,
      reorderRegions,
      sortParts,
      reorderParts,
      setWarmUse,
      removeRegion,
      restoreRegion,
      addVariant,
      addVariantByEquipment,
      addVariantByNewEquipment,
      mergeEquipment,
      namedVariants,
      variantNameToAttachment,
      equipmentToAttachment,
      addVariantByAttachment,
      attachmentIds,
      setAttachment,
      renameVariantName,
      renameVariant,
      removeVariant,
      renameStandard,
      foldVariant,
      applyPrefsFromSnapshot,
    }),
    [
      customTags,
      customExercises,
      exerciseNotes,
      exerciseMetricConfigs,
      starredExercises,
      exerciseOverrides,
      resolveName,
      findExerciseDef,
      nameClashOf,
      regionsOf,
      hiddenRegionsOf,
      variantsOf,
      variantIdOf,
      mergeAliasOf,
      stableIdOf,
      canonicalLiftId,
      orphanMerges,
      signedLoadOf,
      barOf,
      setBar,
      updateVariant,
      setVariantAttrs,
      equipmentIds,
      attrsOf,
      withVariantNames,
      mergeExerciseInto,
      mergedSourcesOf,
      unmergeExercise,
      variantLabel,
      variantTag,
      standardNameOf,
      liftKey,
      effectiveRegion,
      effectiveRegions,
      effectivePart,
      getTagName,
      getActiveMetrics,
      toggleMetric,
      resetMetricsToDefault,
      customMetricKeys,
      seedMetricsIfUnset,
      pinCardioMetrics,
      toggleStarExercise,
      saveExerciseNote,
      saveExerciseAttrs,
      renameTag,
      deleteTag,
      renameExercise,
      deleteLibraryExercise,
      restoreLibraryExercise,
      isDeletedName,
      addTag,
      setEquipmentResistance,
      takeSignEdit,
      setPartGroup,
      addCustomExercise,
      addRegionTag,
      reorderRegions,
      sortParts,
      reorderParts,
      setWarmUse,
      removeRegion,
      restoreRegion,
      addVariant,
      addVariantByEquipment,
      addVariantByNewEquipment,
      mergeEquipment,
      namedVariants,
      variantNameToAttachment,
      equipmentToAttachment,
      addVariantByAttachment,
      attachmentIds,
      setAttachment,
      renameVariantName,
      renameVariant,
      removeVariant,
      renameStandard,
      foldVariant,
      applyPrefsFromSnapshot,
    ],
  );

  return (
    <ExercisePrefsContext.Provider value={value}>{children}</ExercisePrefsContext.Provider>
  );
};

export function useExercisePrefs(): ExercisePrefsContextValue {
  const ctx = useContext(ExercisePrefsContext);
  if (!ctx) {
    throw new Error('useExercisePrefs must be used within ExercisePrefsProvider');
  }
  return ctx;
}
