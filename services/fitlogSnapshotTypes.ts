import type { Resistance } from '../src/utils/exerciseAttrs';
import type {
  ExerciseDefinition,
  Goal,
  Language,
  PRRecord,
  ScheduledWorkout,
  WeightEntry,
  WorkoutSession,
  Measurement,
} from '../types';
import type { AppPrefs } from './appPrefs';

/** 已删除实体 ID（多端同步时防止「删了又回来」） */
export interface FitlogTombstones {
  workouts?: string[];
  goals?: string[];
  weightLogs?: string[];
  customMetrics?: string[];
  prs?: string[];
  customExerciseDefs?: string[];
  scheduledWorkouts?: string[];
}

/** 自建标签，连同按部位存的细分布局 */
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

/**
 * 与 UI / localStorage / 服务端同步的首选项（原 Supabase user_configs）
 */
export interface FitlogSyncedPrefs {
  customTags: CustomTag[];
  customExercises: ExerciseDefinition[];
  exerciseNotes: Record<string, string>;
  starredExercises: Record<string, number>;
  exerciseMetricConfigs: Record<string, string[]>;
  /**
   * exerciseMetricConfigs 里由 App 自动写下的原键（第一次添加的种子、改类型 / 改有氧默认前的落定、恢复默认写回、导入种子）。
   * 从备份合并时这些让位给另一边配过的（mergeFitlogPrefs）；用户在记录项设置里点过就摘掉。旧快照没有＝都当用户配的
   */
  metricAutoKeys?: string[];
  tagRenameOverrides: Record<string, string>;
  exerciseOverrides: Record<string, Partial<ExerciseDefinition>>;
  /** 毫秒时间戳，用于与原逻辑一致地合并 starred / metricConfigs */
  starredLastUpdateMs: number;
  metricsLastUpdateMs: number;
  /** 其它 prefs 块的最后本地修改时间 */
  prefsLastUpdateMs?: number;
  lang?: Language | string;
  unit?: 'kg' | 'lbs';
  avatarDataUrl?: string | null;
  /** 首选项容器（services/appPrefs.ts）：自带时间戳，不跟上面整块的 prefsLastUpdateMs 走 */
  appPrefs?: AppPrefs;
  appPrefsUpdatedMs?: number;
}

/**
 * PUT/GET `/api/fitlog/state` 的 JSON 体（你的服务端只需持久化这段 JSON）
 */
export interface FitlogRemoteSnapshot {
  schemaVersion: 2;
  /**
   * 数据环境烙印。写入时由客户端盖章，读取时双向校验：
   * 客户端拒绝应用 env 不符的快照，服务端拒绝 env 与端点不符的写入。
   * 旧快照没有这个字段 → 视为兼容放行。
   */
  env?: 'dev' | 'prod';
  /** 客户端生成以便做简单合并参考 */
  clientExportedAt?: string;
  workouts: WorkoutSession[];
  goals: Goal[];
  weightLogs: WeightEntry[];
  customMetrics: Measurement[];
  prs: PRRecord[];
  /** IndexedDB 中的自定义动作库 */
  customExerciseDefsFromDb?: ExerciseDefinition[];
  /** 训练计划（日程） */
  scheduledWorkouts?: ScheduledWorkout[];
  prefs: FitlogSyncedPrefs;
  tombstones?: FitlogTombstones;
}

/** 七张记录表各自叫什么：库里的表名、快照里的字段、墓碑里的键（就是这里的键）。少写一张编译不过 */
const TABLES = {
  workouts: { store: 'workouts', snap: 'workouts' },
  goals: { store: 'goals', snap: 'goals' },
  weightLogs: { store: 'weightLogs', snap: 'weightLogs' },
  customMetrics: { store: 'custom_metrics', snap: 'customMetrics' },
  prs: { store: 'prs', snap: 'prs' },
  customExerciseDefs: { store: 'customExercises', snap: 'customExerciseDefsFromDb' },
  scheduledWorkouts: { store: 'scheduledWorkouts', snap: 'scheduledWorkouts' },
} as const satisfies Record<keyof FitlogTombstones, { store: string; snap: keyof FitlogRemoteSnapshot }>;

export const RECORD_TABLES = (Object.keys(TABLES) as (keyof FitlogTombstones)[]).map(tomb => ({ tomb, ...TABLES[tomb] }));
