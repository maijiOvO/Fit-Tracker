import { db } from './db';
import { undoJournal } from './undoJournal';
import { FITLOG_SOLO_USER_ID } from './fitlogSolo';
import type { FitlogRemoteSnapshot, FitlogSyncedPrefs } from './fitlogSnapshotTypes';
import {
  filterByTombstones,
  mergeTombstoneSets,
  readTombstones,
  TOMBSTONE_ROW_ID,
  tombstoneIdSet,
  writeTombstones,
} from './fitlogTombstones';
import type {
  Goal,
  WeightEntry,
  WorkoutSession,
  PRRecord,
  ExerciseDefinition,
  Measurement,
  ScheduledWorkout,
} from '../types';
import { parseJsonOr, storage } from './appStorage';
import { langOf, mergeAppPrefs, readAppPrefs, resolveAppPrefs, unitOf, writeAppPrefs } from './appPrefs';
import { defaultProfile } from '../src/utils/loadable';
import { getDataEnv, isOffline, statePath } from './appEnv';
import { migrateCableTags } from '../src/utils/cableTagMigration';
import { migrateWarmRegions } from '../src/utils/warmRegionMigration';
import { DEFAULT_EXERCISES } from '../src/constants/exercises';
import { mergeOverride } from '../src/utils/exerciseOverride';
import { buildNameIndex } from '../src/utils/nameIndex';
import { weightOnlyCardio } from '../src/utils/metricDefaults';
import { migrateGoal } from '../src/utils/goalProgress';
import { dropFailureMark } from '../src/utils/setValues';
import { GYM_RENAME_ROW_ID } from './gymRename';

/**
 * 个人服务器默认地址：家庭 NAS，经 Tailscale Funnel 对外暴露。
 *
 * ⚠️ 必须使用主机名，不能换成 Tailscale IP：
 *    Tailscale 按 Host 头路由，直接请求 IP 会返回 404。
 * ⚠️ Funnel = **公网可直达**，不需要设备连着 tailnet。
 *    因此这把 API key 是开放互联网与真实数据之间唯一的东西。
 *
 * 证书为 Let's Encrypt 正式签发，Android 无需 cleartext / 自签白名单。
 *
 * 覆盖方式：在 .env.local 设置 VITE_API_URL（环境变量优先级最高）。
 * 端点路径（state / state-dev）不可用环境变量覆盖 —— 见 services/appEnv.ts。
 * （旧的 fitlog.myronhub.com VPS 已于 2026-08-29 销毁，不再是回滚路径。）
 *
 * 演示构建（demo）与单机发行版（solo）里置空 —— 理由就是上面那条「公网可直达」：
 * 这两种产物都是交到别人手上的，把主机名留在里面等于把个人数据服务器的公网地址
 * 递给每一个拿到包的人，只剩一把 key 挡着。而发行版 APK 比 demo 更糟：
 * key 也会被一起烙进去，解压 assets/public 就能读到。
 * VITE_API_URL 也得放在这个判断里面：.env.local 在每一种构建里都会被 Vite 读进来。
 *
 * 这里直接查 import.meta.env 而不复用 appEnv 的 isDemo() / isSolo()，是刻意的：
 * vite 把这两个变量替换成字面量，三元于是在压缩期折叠、另一支的
 * 字符串被整个丢掉。改成跨模块的函数调用则折不掉 —— 运行时行为一样，
 * 但主机名会原样留在 bundle 里，这层防护当场归零。
 *
 * ⚠️ **改动前后都要 grep 产物**，这是唯一能证明它真的被折掉的手段：
 *    npm run build:solo && grep -r "taild995c6" dist/   ← 必须零命中
 */
const RAW_API_URL =
  import.meta.env.VITE_FITLOG_DEMO === 'true' || import.meta.env.VITE_FITLOG_SOLO === 'true'
    ? ''
    : import.meta.env.VITE_API_URL || 'https://hometj.taild995c6.ts.net';

/**
 * 两套凭据：dev 与 prod 各一把。
 * 服务端把 key 绑定到端点（dev key 只能碰 state-dev，prod key 只能碰 state），
 * 于是即便客户端把路径算错，服务器也会 403 —— 隔离不再依赖客户端算对。
 * 未配置 VITE_API_KEY_DEV 时回落到 VITE_API_KEY，保证升级过程中不中断。
 */
const PROD_API_KEY = import.meta.env.VITE_API_KEY || '';
// 只在 `vite` 开发模式读 dev key：MODE 是构建期常量，release / solo / demo 构建里这一支整段被剔除，
// dev key 不会进 APK（原生 App 本来就锁 prod，见 appEnv.isEnvLocked）。
const DEV_API_KEY =
  (import.meta.env.MODE === 'development' ? import.meta.env.VITE_API_KEY_DEV : undefined) || PROD_API_KEY;

/** 当前数据环境对应的凭据。 */
function apiKey(): string {
  return getDataEnv() === 'dev' ? DEV_API_KEY : PROD_API_KEY;
}

/** 允许 .env 里写裸 IP/域名，自动补 https:// */
function normalizeApiBaseUrl(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t.replace(/\/$/, '');
  return `https://${t.replace(/\/$/, '')}`;
}

const API_BASE_URL = normalizeApiBaseUrl(RAW_API_URL);

export function isRemoteConfigured(): boolean {
  // 断网构建（demo / solo）永不联网：这里返回 false，调度器 / pull / push / 同步按钮
  // 全都顺着既有的 no-op 分支停下，不必在每个调用点各加一次判断。
  // 写成一句：打包时折成 false，后面的同步代码才跟着剔掉
  return !isOffline() && Boolean(API_BASE_URL && apiKey().trim());
}

export function markPrefsUpdated(): void {
  storage.setItem('fitlog_prefs_last_update', String(Date.now()));
}

/**
 * 远端调用失败的分类结果。
 *
 * 服务端把 key 绑定到端点、并校验环境标记之后，多了两个语义明确的错误码，
 * 它们和"网络不通"是完全不同的问题，必须分开提示 —— 否则一律显示
 * "请检查网络"会把配置错误引到完全错误的排查方向上。
 */
export type RemoteFailureKind =
  | 'forbidden-endpoint'  // 403：这把 key 无权访问该端点
  | 'env-mismatch'        // 409：环境标记与端点不符，服务端拒绝写入
  | 'http'                // 其它非 2xx
  | 'unreachable'         // 根本没连上（手机没网 / NAS 或家里网络掉线）
  | 'env-guard';          // 客户端硬守卫拦下：本机环境与目标端点不符

export class RemoteError extends Error {
  constructor(
    message: string,
    readonly kind: RemoteFailureKind,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'RemoteError';
  }
}

/**
 * 把一个非 2xx 响应翻译成带分类的错误。
 *
 * ⚠️ 不变量：services/ 里【抛出去】的 Error.message 一律用英文。
 * 用户看到的那句话由 UI 按 kind 从 translations 里取（App.tsx 的 push-failed 监听），
 * message 只是给控制台看的诊断。中文写在这里的话，英文模式下会被原样拼进
 * 「Sync failed: …」——这正是 2026-08-28 那次全局英文体检查出来的一处。
 * console.* 不受这条约束：那是纯开发信息，不进 UI。
 */
async function toRemoteError(resp: Response, method: string, path: string): Promise<RemoteError> {
  const body = await resp.text().catch(() => '');
  const tail = body ? `: ${body.substring(0, 200)}` : '';
  if (resp.status === 403) {
    return new RemoteError(
      `${method} ${path} 403 — this API key is not allowed on that endpoint${tail}`,
      'forbidden-endpoint',
      403,
    );
  }
  if (resp.status === 409) {
    return new RemoteError(
      `${method} ${path} 409 — env marker does not match the endpoint; the server refused the write${tail}`,
      'env-mismatch',
      409,
    );
  }
  return new RemoteError(`${method} ${path} ${resp.status}${tail}`, 'http', resp.status);
}

/**
 * 所有远端读写的唯一出口。
 *
 * 收口的意义：路径与环境的一致性只需要在这一个地方断言。
 * 任何新增的 fetch 都必须经过这里，否则绕过守卫 —— 这是刻意的。
 */
async function remoteFetch(
  method: 'GET' | 'PUT',
  path: string,
  body?: unknown,
  timeoutMs?: number,
): Promise<Response> {
  // 🔒 硬守卫：断网构建（demo / solo）一个请求都不许发出去。
  //    isRemoteConfigured() 已经让所有调用点 no-op，这里是第二道 ——
  //    前者是约定（新增调用点可能忘了查），后者是保证（唯一出口拦得死）。
  //    第三道在原生层：solo 变体的 AndroidManifest 直接删掉 INTERNET 权限，
  //    就算前两道都被绕过，系统也不会放行 —— 见 android/app/src/solo/。
  if (isOffline()) {
    throw new RemoteError(
      `[fitlog] blocked: offline build attempted ${method} ${path}`,
      'env-guard',
    );
  }

  const env = getDataEnv();
  const pathIsDev = path.endsWith('-dev');

  // 🔒 硬守卫：环境与端点必须匹配。宁可让开发时的请求直接抛错，
  //    也不能让一次写入落到另一个环境的数据上。
  if (env === 'dev' && !pathIsDev) {
    throw new RemoteError(
      `[fitlog] blocked: dev env tried to reach the prod endpoint ${method} ${path}`,
      'env-guard',
    );
  }
  if (env === 'prod' && pathIsDev) {
    throw new RemoteError(
      `[fitlog] blocked: prod env tried to reach the dev endpoint ${method} ${path}`,
      'env-guard',
    );
  }

  return fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey()}`,
      // 服务端据此二次校验；与 key 绑定的端点不符则拒绝写入
      'X-Fitlog-Env': env,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
  });
}

/**
 * 拉取结果要分清三种「没拿到快照」：
 *   - empty：服务端明确说没有（404）—— 可以放心把本地推上去当初始数据
 *   - failed：网络断了 / 5xx / 响应读不出来 / 版本或环境对不上 —— 远端可能有数据，只是这次没看到
 * 两者都折成 null 的话，调用方只能当成「远端是空的」去推送，拿本地盖掉一份它根本没读到的远端。
 */
export type RemoteSnapshotResult =
  | { status: 'ok'; snapshot: FitlogRemoteSnapshot }
  | { status: 'empty' }
  | { status: 'failed'; reason: 'unreachable' | 'incompatible' };

/** 只要快照本身、不关心为什么没拿到时用；要决定能不能推送的，用 fetchRemoteSnapshotResult */
export async function fetchRemoteSnapshot(): Promise<FitlogRemoteSnapshot | null> {
  const r = await fetchRemoteSnapshotResult();
  return r.status === 'ok' ? r.snapshot : null;
}

export async function fetchRemoteSnapshotResult(): Promise<RemoteSnapshotResult> {
  if (!isRemoteConfigured()) return { status: 'empty' };

  const path = statePath();
  try {
    // 20 秒超时（审查 A26）：NAS / 隧道挂住时 GET 一直不回，启动拉取和之后每次推送前的拉取都会被它卡死
    const response = await remoteFetch('GET', path, undefined, 20000);
    if (response.status === 404) return { status: 'empty' };
    if (!response.ok) throw await toRemoteError(response, 'GET', path);
    const data = (await response.json()) as FitlogRemoteSnapshot;
    if (!data || data.schemaVersion !== 2) {
      console.error(`[fitlog] 远端快照版本不认识（schemaVersion=${data?.schemaVersion}），不应用也不覆盖`);
      return { status: 'failed', reason: 'incompatible' };
    }

    // 快照自带环境烙印时必须与当前环境一致。
    // 旧快照没有 env 字段 → 放行（向后兼容），一旦服务端开始回写就自动生效。
    if (data.env && data.env !== getDataEnv()) {
      console.error(
        `[fitlog] 已拒绝应用快照：快照标记为 ${data.env}，当前环境为 ${getDataEnv()}`,
      );
      return { status: 'failed', reason: 'incompatible' };
    }
    return { status: 'ok', snapshot: data };
  } catch (e) {
    // 配置类错误（key 用错端点 / 环境标记写反）必须冒泡出去让用户看见，
    // 静默返回 null 会让 App 表现得像"远端没有数据"，掩盖真正的问题。
    if (e instanceof RemoteError && (e.kind === 'forbidden-endpoint' || e.kind === 'env-mismatch')) {
      console.error('[fitlog]', e.message);
      throw e;
    }
    console.warn('[fitlog] fetch remote snapshot failed:', e);
    return { status: 'failed', reason: 'unreachable' };
  }
}

export async function putRemoteSnapshot(snapshot: FitlogRemoteSnapshot): Promise<void> {
  if (!isRemoteConfigured()) return;
  const path = statePath();
  const payload: FitlogRemoteSnapshot = {
    ...snapshot,
    env: getDataEnv(),
    clientExportedAt: new Date().toISOString(),
  };
  try {
    const response = await remoteFetch('PUT', path, payload, 15000);
    if (!response.ok) throw await toRemoteError(response, 'PUT', path);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[fitlog] 远端推送快照失败:', msg);
    throw err;
  }
}

function entityUpdatedMs(w: WorkoutSession): number {
  const ts = w.updatedAt || w.createdAt || w.date;
  return new Date(ts).getTime();
}

function goalUpdatedMs(g: Goal): number {
  return new Date(g.updatedAt || g.createdAt || 0).getTime();
}

/** 改过的记录带 updatedAt（2026-10-22 起，审查 A26）：改了数的那份赢，不再按记录日期比（改一下永远和原来一样新） */
function weightUpdatedMs(w: WeightEntry): number {
  return new Date(w.updatedAt || w.date).getTime();
}

function metricUpdatedMs(m: Measurement): number {
  return new Date(m.updatedAt || m.createdAt || m.date).getTime();
}

function prUpdatedMs(p: PRRecord): number {
  return new Date(p.date).getTime();
}

function scheduleUpdatedMs(s: ScheduledWorkout): number {
  return new Date(s.updatedAt || s.createdAt || s.date).getTime();
}

function mergeByIdPreferNewer<T extends { id: string }>(
  local: T[],
  remote: T[],
  getTs: (x: T) => number,
): T[] {
  const map = new Map<string, T>();
  for (const x of local) map.set(x.id, x);
  for (const y of remote) {
    const prev = map.get(y.id);
    if (!prev) map.set(y.id, y);
    else map.set(y.id, getTs(y) > getTs(prev) ? y : prev);
  }
  return [...map.values()];
}

/**
 * 备注 / 标签 / 自建动作 / 覆盖层共用一个时间戳（prefsLastUpdateMs），所以整块取一边（prefs-deleted-keys-resurrect）。
 *
 * 原先取并集：对象是 {...输方, ...赢方}，数组赢方为空时回落到输方。删除在并集里表达不出来 ——
 * 离线清掉的备注、删掉的最后一个自建标签，推送没落地时，下次拉取又被输方那份带回来。
 *
 * 只有本机从没打过时间戳（新装、本地存储被清）才退回并集、远端优先：那时本机的空不是「删光了」，
 * 是「还没有」，整块取本机会把服务器上的数据冲掉。
 * 代价：两台设备都离线改过 prefs 时，输的那边新加的键会丢（单人主要在一台手机上用，取这个）。
 */
function pickObject<T extends Record<string, unknown>>(local: T, remote: T, localWins: boolean, union: boolean): T {
  if (union) return localWins ? ({ ...remote, ...local } as T) : ({ ...local, ...remote } as T);
  return localWins ? local : remote;
}

function pickArray<T>(local: T[], remote: T[], localWins: boolean, union: boolean): T[] {
  if (union) {
    if (localWins) return local.length ? local : remote;
    return remote.length ? remote : local;
  }
  return localWins ? local : remote;
}

/**
 * 合并选项。unionPrefs：从备份合并恢复（mergeBackup）用 —— 首选项按 id / 键取并集、同一条以较新的一边为准，
 * 「两边都留」（2026-11-14 用户定）。服务端同步不传：仍整块取新的一边（见上面 pickObject 的注释）。
 * 墓碑（'' ＝改名 / 清空 / 回到默认）也是一个值，照样按较新的一边取；删键表达的删除会被另一边带回来。
 */
export interface MergeOptions {
  unionPrefs?: boolean;
}

/** 按 id 取并集，同 id 以较新的一边为准；顺序照较新的一边，另一边独有的接在后面 */
function unionById<T extends { id: string }>(newer: T[], older: T[]): T[] {
  const ids = new Set(newer.map(x => x.id));
  return [...newer, ...older.filter(x => !ids.has(x.id))];
}

/**
 * 记录项按键合并（从备份合并恢复用）。自动写下的（metricAutoKeys）让位给另一边配过的，不看时间戳：
 * 自动写入都打「现在」的时间戳，按较新取会把备份里真正配好的盖掉（上架审查 gap-1#3、第 19 批风险 2）。
 * 两边都是或都不是自动的，按较新的一边。没有标记的旧数据：本机那条还等于有氧默认就当自动的（第 10 批的口径）
 */
function mergeMetricConfigs(
  local: FitlogSyncedPrefs,
  remote: FitlogSyncedPrefs,
  localNewer: boolean,
): { configs: Record<string, string[]>; auto: string[] } {
  const l = local.exerciseMetricConfigs ?? {};
  const r = remote.exerciseMetricConfigs ?? {};
  const lAuto = new Set(local.metricAutoKeys ?? []);
  const rAuto = new Set(remote.metricAutoKeys ?? []);
  const seeded = stableJson(resolveAppPrefs(local.appPrefs).cardioMetrics);
  const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  const configs: Record<string, string[]> = {};
  const auto: string[] = [];
  for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
    let fromLocal: boolean;
    if (!has(r, k)) fromLocal = true;
    else if (!has(l, k)) fromLocal = false;
    else {
      const la = lAuto.has(k) || stableJson(l[k]) === seeded;
      const ra = rAuto.has(k);
      fromLocal = la === ra ? localNewer : ra;
    }
    configs[k] = fromLocal ? l[k] : r[k];
    if ((fromLocal ? lAuto : rAuto).has(k)) auto.push(k);
  }
  return { configs, auto };
}

export function mergeFitlogPrefs(
  localLs: FitlogSyncedPrefs,
  remote: FitlogSyncedPrefs,
  opts: MergeOptions = {},
): FitlogSyncedPrefs {
  let finalStarred = localLs.starredExercises;
  let finalMetricConfigs = localLs.exerciseMetricConfigs;
  let finalMetricAuto = localLs.metricAutoKeys;

  const localStarTs = typeof localLs.starredLastUpdateMs === 'number' ? localLs.starredLastUpdateMs : 0;
  const remoteStarTs = typeof remote.starredLastUpdateMs === 'number' ? remote.starredLastUpdateMs : 0;
  if (
    remote.starredExercises &&
    typeof remote.starredExercises === 'object' &&
    // 取消了最后一个收藏也得能同步过来；时间一样（包括两边都没打过）时空的不盖本机
    (remoteStarTs > localStarTs || (remoteStarTs === localStarTs && Object.keys(remote.starredExercises).length > 0))
  ) {
    finalStarred = remote.starredExercises;
  }

  const localMetTs =
    typeof localLs.metricsLastUpdateMs === 'number' ? localLs.metricsLastUpdateMs : 0;
  const remoteMetTs =
    typeof remote.metricsLastUpdateMs === 'number' ? remote.metricsLastUpdateMs : 0;
  if (remote.exerciseMetricConfigs && typeof remote.exerciseMetricConfigs === 'object' && remoteMetTs >= localMetTs) {
    finalMetricConfigs = remote.exerciseMetricConfigs;
    finalMetricAuto = remote.metricAutoKeys;
  }

  const localPrefsTs = localLs.prefsLastUpdateMs ?? 0;
  const remotePrefsTs = remote.prefsLastUpdateMs ?? 0;
  const localWins = localPrefsTs >= remotePrefsTs;
  // 本机从没打过时间戳：退回并集（见 pickObject 上面的注释）。localWins 此时只在远端也是 0 时成立
  const union = localPrefsTs === 0;

  // 单位 / 语言按 appPrefs 自己的时间戳定胜负（unit-lang-sync-revert）；两边都还没有 appPrefs 时退回整块的旧口径
  const app = mergeAppPrefs(
    localLs.appPrefs,
    localLs.appPrefsUpdatedMs ?? 0,
    remote.appPrefs,
    remote.appPrefsUpdatedMs ?? 0,
  );

  if (opts.unionPrefs) {
    // 星标 / 记录项各有各的时间戳，各按各的判较新
    const starLocalNewer = localStarTs >= remoteStarTs;
    const metLocalNewer = localMetTs >= remoteMetTs;
    const byKey = <T extends object>(l: T | undefined, r: T | undefined, localNewer: boolean): T =>
      (localNewer ? { ...(r ?? {}), ...(l ?? {}) } : { ...(l ?? {}), ...(r ?? {}) }) as T;
    const byId = <T extends { id: string }>(l: T[] | undefined, r: T[] | undefined): T[] =>
      localWins ? unionById(l ?? [], r ?? []) : unionById(r ?? [], l ?? []);
    // 馆档案、器械形式、备注、空载、台子、选台 mergeAppPrefs 已经按键合并；只有「这个馆这个动作的一档」还是整块取新的
    const appLocalNewer = !(remote.appPrefs && (!localLs.appPrefs || (remote.appPrefsUpdatedMs ?? 0) > (localLs.appPrefsUpdatedMs ?? 0)));
    const appPrefs =
      app.appPrefs && (localLs.appPrefs?.gymOverrides || remote.appPrefs?.gymOverrides)
        ? { ...app.appPrefs, gymOverrides: byKey(localLs.appPrefs?.gymOverrides, remote.appPrefs?.gymOverrides, appLocalNewer) }
        : app.appPrefs;
    // 新装后自动写下的默认值在这里降权（上架审查 gap-1#3）：它们的时间戳是「现在」，按较新取会把备份里真正设过的盖掉。
    // 同名馆的档案：本机那一条还等于默认（没动过）就用备份的。记录项见 mergeMetricConfigs
    const localGyms = localLs.appPrefs?.gyms;
    const backupGyms = remote.appPrefs?.gyms;
    if (appPrefs?.gyms && localGyms && backupGyms) {
      const gyms = { ...appPrefs.gyms };
      for (const [name, g] of Object.entries(backupGyms)) {
        const mine = Object.prototype.hasOwnProperty.call(localGyms, name) ? localGyms[name] : undefined;
        if (!g || !mine) continue;
        const clean = resolveAppPrefs({ gyms: { [name]: mine } }).gyms[name];
        if (clean && stableJson(clean) === stableJson(defaultProfile(clean.plateUnit))) gyms[name] = g;
      }
      appPrefs.gyms = gyms;
    }
    const metrics = mergeMetricConfigs(localLs, remote, metLocalNewer);
    return {
      customTags: byId(localLs.customTags, remote.customTags),
      customExercises: byId(localLs.customExercises, remote.customExercises),
      exerciseNotes: byKey(localLs.exerciseNotes, remote.exerciseNotes, localWins),
      starredExercises: byKey(localLs.starredExercises, remote.starredExercises, starLocalNewer),
      exerciseMetricConfigs: metrics.configs,
      metricAutoKeys: metrics.auto,
      tagRenameOverrides: byKey(localLs.tagRenameOverrides, remote.tagRenameOverrides, localWins),
      exerciseOverrides: byKey(localLs.exerciseOverrides, remote.exerciseOverrides, localWins),
      starredLastUpdateMs: Math.max(localStarTs, remoteStarTs),
      metricsLastUpdateMs: Math.max(localMetTs, remoteMetTs),
      prefsLastUpdateMs: Math.max(localPrefsTs, remotePrefsTs),
      lang: app.appPrefs?.lang ?? (localWins ? (localLs.lang ?? remote.lang) : (remote.lang ?? localLs.lang)),
      unit: app.appPrefs?.unit ?? (localWins ? (localLs.unit ?? remote.unit) : (remote.unit ?? localLs.unit)),
      // 头像只有一张，谈不上并集：取较新的一边。'' 是删掉的墓碑（不被另一边捞回来），null 是从没设过 ——
      // 本机没设过就用备份那张，不看时间戳（gap-1#3：新手机上动过任何首选项，本机就「较新」，头像原来恢复不回来）
      avatarDataUrl:
        localLs.avatarDataUrl == null
          ? (remote.avatarDataUrl ?? localLs.avatarDataUrl)
          : localWins
            ? localLs.avatarDataUrl
            : (remote.avatarDataUrl ?? localLs.avatarDataUrl),
      appPrefs,
      appPrefsUpdatedMs: app.appPrefsUpdatedMs,
    };
  }

  return {
    customTags: pickArray(localLs.customTags ?? [], remote.customTags ?? [], localWins, union),
    customExercises: pickArray(localLs.customExercises ?? [], remote.customExercises ?? [], localWins, union),
    exerciseNotes: pickObject(
      (localLs.exerciseNotes ?? {}) as Record<string, string>,
      (remote.exerciseNotes ?? {}) as Record<string, string>,
      localWins,
      union,
    ),
    starredExercises: finalStarred,
    exerciseMetricConfigs: finalMetricConfigs,
    metricAutoKeys: finalMetricAuto,
    tagRenameOverrides: pickObject(
      (localLs.tagRenameOverrides ?? {}) as Record<string, string>,
      (remote.tagRenameOverrides ?? {}) as Record<string, string>,
      localWins,
      union,
    ),
    exerciseOverrides: pickObject(
      (localLs.exerciseOverrides ?? {}) as Record<string, Partial<ExerciseDefinition>>,
      (remote.exerciseOverrides ?? {}) as Record<string, Partial<ExerciseDefinition>>,
      localWins,
      union,
    ),
    starredLastUpdateMs: Math.max(localStarTs, remoteStarTs),
    metricsLastUpdateMs: Math.max(localMetTs, remoteMetTs),
    prefsLastUpdateMs: Math.max(localPrefsTs, remotePrefsTs),
    lang: app.appPrefs?.lang ?? (localWins ? (localLs.lang ?? remote.lang) : (remote.lang ?? localLs.lang)),
    unit: app.appPrefs?.unit ?? (localWins ? (localLs.unit ?? remote.unit) : (remote.unit ?? localLs.unit)),
    // 头像同理：本机删了头像（null）不再回落取远端那张
    avatarDataUrl: union
      ? (localWins
        ? (localLs.avatarDataUrl ?? remote.avatarDataUrl)
        : (remote.avatarDataUrl ?? localLs.avatarDataUrl))
      : (localWins ? localLs.avatarDataUrl : remote.avatarDataUrl),
    appPrefs: app.appPrefs,
    appPrefsUpdatedMs: app.appPrefsUpdatedMs,
  };
}

export function readPrefsFromLocalStorage(): FitlogSyncedPrefs {
  return {
    customTags: parseJsonOr(storage.getItem('fitlog_custom_tags'), []),
    customExercises: parseJsonOr(storage.getItem('fitlog_custom_exercises'), []),
    exerciseNotes: parseJsonOr(storage.getItem('fitlog_exercise_notes'), {}),
    starredExercises: parseJsonOr(storage.getItem('fitlog_starred_exercises'), {}),
    exerciseMetricConfigs: parseJsonOr(storage.getItem('fitlog_metric_configs'), {}),
    metricAutoKeys: stringList(parseJsonOr(storage.getItem('fitlog_metric_auto'), [])),
    tagRenameOverrides: parseJsonOr(storage.getItem('fitlog_tag_rename_overrides'), {}),
    exerciseOverrides: parseJsonOr(storage.getItem('fitlog_exercise_overrides'), {}),
    starredLastUpdateMs: Number.parseInt(storage.getItem('fitlog_starred_last_update') || '0', 10) || 0,
    metricsLastUpdateMs: Number.parseInt(storage.getItem('fitlog_metrics_last_update') || '0', 10) || 0,
    prefsLastUpdateMs: Number.parseInt(storage.getItem('fitlog_prefs_last_update') || '0', 10) || 0,
    // 存储里已经是坏值（旧版恢复进来的 'lb' 之类）的设备，读的时候就归一：升级后自愈
    lang: langOf(storage.getItem('fitlog_lang')),
    unit: unitOf(storage.getItem('fitlog_unit')),
    avatarDataUrl: storage.getItem('fitlog_avatar_data_url'),
    ...readAppPrefs(),
  };
}

export function writePrefsToLocalStorage(raw: FitlogSyncedPrefs): void {
  // 远端（或备份）里还是旧数据时，落到本机前就纠正：「健身房器材」→ 龙门架（cableTagMigration.ts）、
  // 热身细分 → 热身用途（warmRegionMigration.ts）
  const p = migrateWarmRegions(migrateCableTags(raw));
  storage.setItem('fitlog_custom_tags', JSON.stringify(p.customTags ?? []));
  storage.setItem('fitlog_custom_exercises', JSON.stringify(p.customExercises ?? []));
  storage.setItem('fitlog_exercise_notes', JSON.stringify(p.exerciseNotes ?? {}));
  storage.setItem('fitlog_starred_exercises', JSON.stringify(p.starredExercises ?? {}));
  storage.removeItem('fitlog_rest_prefs');
  storage.setItem('fitlog_metric_configs', JSON.stringify(p.exerciseMetricConfigs ?? {}));
  storage.setItem('fitlog_metric_auto', JSON.stringify(p.metricAutoKeys ?? []));
  storage.setItem('fitlog_tag_rename_overrides', JSON.stringify(p.tagRenameOverrides ?? {}));
  storage.setItem('fitlog_exercise_overrides', JSON.stringify(p.exerciseOverrides ?? {}));
  storage.setItem('fitlog_starred_last_update', String(p.starredLastUpdateMs || 0));
  storage.setItem('fitlog_metrics_last_update', String(p.metricsLastUpdateMs || 0));
  // 合并后的时间戳写回本机：原先不写，本机一旦比远端旧就永远旧，之后每次合并都输（unit-lang-sync-revert）
  storage.setItem('fitlog_prefs_last_update', String(p.prefsLastUpdateMs || 0));
  writeAppPrefs(p.appPrefs, p.appPrefsUpdatedMs ?? 0);
  // 认不出的单位 / 语言不写，沿用当前值（恢复、合并、撤销、拉取共用这一个写口）
  const lang = langOf(p.lang);
  const unit = unitOf(p.unit);
  if (lang) storage.setItem('fitlog_lang', lang);
  if (unit) storage.setItem('fitlog_unit', unit);
  // '' 照存（删掉头像的墓碑，读的各处当「没有头像」）；null / 缺省是从没设过
  if (typeof p.avatarDataUrl === 'string') storage.setItem('fitlog_avatar_data_url', p.avatarDataUrl);
  else storage.removeItem('fitlog_avatar_data_url');
}

/**
 * 启动时的一次性补字段：训练补 exerciseTime（没有 instanceConfig 的读时按标准算，见 exerciseConfig.getLoadMode），目标换成现在的形状（goalProgress.migrateGoal）。
 * 逐行做，坏行（exercises 不是数组、日期解析不了）原样跳过：原来一行抛错整段中止，
 * 而它跟三处刷新挂在一起，之后撤销 / 重做、改目标都不刷新界面（上架审查 gap-r3-2#2）。
 * 返回写过库没有：单机版启动只在写过时才重读（各 Provider 挂载时已经读过一遍，审查 scale-perf#1）。
 */
export async function migrateLocalData(): Promise<boolean> {
  const userId = FITLOG_SOLO_USER_ID;
  let wrote = false;
  const [rawW, allG] = await Promise.all([db.getAll<WorkoutSession>('workouts'), db.getAll<Goal>('goals')]);

  // 力竭标记不记了：库里旧行上的键清掉，往后的快照、备份里都没有。和下面换目标形状一样不进撤销日志、不抬 updatedAt
  const allW = rawW.map(dropFailureMark);
  const unmarked = allW.filter((w, i) => w !== rawW[i]);
  if (unmarked.length) {
    await undoJournal.withoutJournal(() => db.saveMany('workouts', unmarked));
    wrote = true;
  }

  const timed: WorkoutSession[] = [];
  for (const workout of allW) {
    if (workout.userId !== userId || !Array.isArray(workout.exercises)) continue;
    const t = new Date(workout.date).getTime();
    if (!workout.date || Number.isNaN(t)) continue;
    if (!workout.exercises.some(ex => !ex?.exerciseTime)) continue;
    const at = new Date(t).toISOString();
    timed.push({ ...workout, exercises: workout.exercises.map(ex => (ex?.exerciseTime ? ex : { ...ex, exerciseTime: at })) });
  }
  if (timed.length) {
    await undoJournal.withoutJournal(() => db.saveMany('workouts', timed));
    wrote = true;
  }

  // 目标：读的时候已经过 migrateGoal（GoalsContext），这里把库里的行也换掉，往后的快照、备份都是新形状。
  // 不是用户动作：不进撤销日志，也不抬 updatedAt（和远端平手时取本机，不会来回覆盖）
  const movedGoals = allG.map(migrateGoal).filter((g, i) => g !== allG[i]);
  if (movedGoals.length) {
    await undoJournal.withoutJournal(() => db.saveMany('goals', movedGoals));
    wrote = true;
  }
  return wrote;
}

/**
 * 只按重量 × 次数记过的有氧动作，把那组记录项写下来（metricDefaults.weightOnlyCardio），历史才显示得出。
 * 写过一次就算配置过，之后启动不再碰。要看全部历史才判得准，由调用方保证拉取没失败。返回写过没有
 */
export function pinWeightOnlyCardio(workouts: WorkoutSession[], cardio: string[]): boolean {
  const p = readPrefsFromLocalStorage();
  const overrides = p.exerciseOverrides ?? {};
  const configs = p.exerciseMetricConfigs ?? {};
  const index = buildNameIndex(DEFAULT_EXERCISES, p.customExercises ?? [], overrides);
  const names = weightOnlyCardio(workouts, configs, cardio, name => {
    const def = index.get(name.trim());
    return def && mergeOverride(def, overrides[def.id]).category === 'CARDIO' ? def.id : null;
  });
  if (!names.length) return false;
  storage.setItem('fitlog_metric_configs', JSON.stringify({ ...configs, ...Object.fromEntries(names.map(n => [n, ['weight', 'reps']])) }));
  // 自动写的：从备份合并时让位给备份里配过的
  storage.setItem('fitlog_metric_auto', JSON.stringify([...new Set([...(p.metricAutoKeys ?? []), ...names])]));
  storage.setItem('fitlog_metrics_last_update', String(Date.now()));
  return true;
}

/** 返回写过库没有（同 migrateLocalData） */
export async function migrateRecordsToSoloUserId(): Promise<boolean> {
  const solo = FITLOG_SOLO_USER_ID;
  const stale = <T extends { id: string; userId?: string }>(items: T[]) =>
    items.filter(item => item.userId && item.userId !== 'u_guest' && item.userId !== solo);
  // 整表读放在 withoutJournal 外面：它包着的那段时间全局都不记撤销，启动时用户的第一下改动会漏记（上架审查 C19）
  const fixes: [string, { id: string; userId?: string }[]][] = [
    ['workouts', stale(await db.getAll<WorkoutSession>('workouts'))],
    ['goals', stale(await db.getAll<Goal>('goals'))],
    ['weightLogs', stale(await db.getAll<WeightEntry>('weightLogs'))],
    ['custom_metrics', stale(await db.getAll<Measurement>('custom_metrics'))],
  ];
  if (!fixes.some(([, items]) => items.length)) return false;
  // 数据迁移不是用户动作，不进撤销日志
  await undoJournal.withoutJournal(async () => {
    for (const [store, items] of fixes) for (const item of items) await db.save(store, { ...item, userId: solo });
  });
  return true;
}

export async function collectLocalSnapshot(): Promise<FitlogRemoteSnapshot> {
  const prefs = readPrefsFromLocalStorage();
  const tombstones = readTombstones();
  const workouts = await db.getAll<WorkoutSession>('workouts');
  const goals = await db.getAll<Goal>('goals');
  const weightLogs = await db.getAll<WeightEntry>('weightLogs');
  const customMetrics = await db.getAll<Measurement>('custom_metrics');
  const prs = await db.getAll<PRRecord>('prs');
  const customExerciseDefsFromDb = await db.getAll<ExerciseDefinition>('customExercises');
  const scheduledWorkouts = await db.getAll<ScheduledWorkout>('scheduledWorkouts');

  return {
    schemaVersion: 2,
    clientExportedAt: new Date().toISOString(),
    workouts,
    goals,
    weightLogs,
    customMetrics,
    prs,
    customExerciseDefsFromDb,
    scheduledWorkouts,
    prefs,
    tombstones,
  };
}

function mergeEntityList<T extends { id: string }>(
  local: T[],
  remote: T[],
  getTs: (x: T) => number,
  deleted: Set<string>,
): T[] {
  return filterByTombstones(mergeByIdPreferNewer(local, remote, getTs), deleted);
}

/** 纯函数：只算合并结果，不写本机。墓碑随 writeSnapshotLocally 一起落地 */
export function mergeLocalWithRemote(
  local: FitlogRemoteSnapshot,
  remote: FitlogRemoteSnapshot,
  opts: MergeOptions = {},
): FitlogRemoteSnapshot {
  // 本机活着的行不该有本机墓碑（旧版撤销删除后被杀会留下）：摘掉，不拿它删本机这条
  const own = { ...(local.tombstones ?? readTombstones()) };
  const alive: [keyof typeof own, ({ id: string }[] | undefined)][] = [
    ['workouts', local.workouts],
    ['goals', local.goals],
    ['weightLogs', local.weightLogs],
    ['customMetrics', local.customMetrics],
    ['prs', local.prs],
    ['customExerciseDefs', local.customExerciseDefsFromDb],
    ['scheduledWorkouts', local.scheduledWorkouts],
  ];
  for (const [key, rows] of alive) {
    const ids = new Set((rows ?? []).map(r => r.id));
    if (own[key]?.some(id => ids.has(id))) own[key] = own[key]!.filter(id => !ids.has(id));
  }
  const tombstones = mergeTombstoneSets(own, remote.tombstones ?? {});

  const mergedPrefs = mergeFitlogPrefs(local.prefs, remote.prefs, opts);
  return {
    schemaVersion: 2,
    clientExportedAt: new Date().toISOString(),
    // 旧记录上的力竭标记进门就丢（本机这边启动时也清过，这里兜的是还没清的那一次和远端 / 备份）
    workouts: mergeEntityList(
      local.workouts.map(dropFailureMark),
      remote.workouts.map(dropFailureMark),
      entityUpdatedMs,
      tombstoneIdSet(tombstones, 'workouts'),
    ),
    // 远端、备份里可能还是旧形状（旧版设备写的）：进门先换
    goals: mergeEntityList(local.goals.map(migrateGoal), remote.goals.map(migrateGoal), goalUpdatedMs, tombstoneIdSet(tombstones, 'goals')),
    weightLogs: mergeEntityList(
      local.weightLogs,
      remote.weightLogs,
      weightUpdatedMs,
      tombstoneIdSet(tombstones, 'weightLogs'),
    ),
    customMetrics: mergeEntityList(
      local.customMetrics,
      remote.customMetrics,
      metricUpdatedMs,
      tombstoneIdSet(tombstones, 'customMetrics'),
    ),
    prs: mergeEntityList(local.prs, remote.prs, prUpdatedMs, tombstoneIdSet(tombstones, 'prs')),
    customExerciseDefsFromDb: filterByTombstones(
      mergeExerciseDefs(local.customExerciseDefsFromDb || [], remote.customExerciseDefsFromDb || []),
      tombstoneIdSet(tombstones, 'customExerciseDefs'),
    ),
    scheduledWorkouts: mergeEntityList(
      local.scheduledWorkouts || [],
      remote.scheduledWorkouts || [],
      scheduleUpdatedMs,
      tombstoneIdSet(tombstones, 'scheduledWorkouts'),
    ),
    prefs: mergedPrefs,
    tombstones,
  };
}

/** 存储 / 快照里的字符串数组：不是数组读成空的，混进来的别的值丢掉 */
function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** 键排好序的 JSON；null 与缺省当成一样（本机读出来的头像是 null，合并结果里可能是 undefined） */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter(k => o[k] != null)
      .sort()
      .map(k => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

const SNAPSHOT_TABLES = ['workouts', 'goals', 'weightLogs', 'customMetrics', 'prs', 'customExerciseDefsFromDb', 'scheduledWorkouts'] as const;

/**
 * 合并结果和本机原样有没有不同（任何一行、首选项、墓碑）。没有不同，拉取就什么都没带来：
 * 不必整库重写，撤销历史也仍然对得上本机（审查 E7 / D9）。拿不准一律算「变了」。
 */
export function mergeChangesLocal(local: FitlogRemoteSnapshot, merged: FitlogRemoteSnapshot): boolean {
  for (const k of SNAPSHOT_TABLES) {
    const a = (local[k] ?? []) as { id: string }[];
    const b = (merged[k] ?? []) as { id: string }[];
    if (a.length !== b.length) return true;
    const byId = new Map(a.map(x => [x.id, x]));
    for (const row of b) {
      const mine = byId.get(row.id);
      if (!mine || (mine !== row && stableJson(mine) !== stableJson(row))) return true;
    }
  }
  if (stableJson(local.prefs) !== stableJson(merged.prefs)) return true;
  const tomb = (t: FitlogRemoteSnapshot['tombstones']) =>
    stableJson(Object.fromEntries(Object.entries(t ?? {}).filter(([, ids]) => ids?.length).map(([key, ids]) => [key, [...(ids ?? [])].sort()])));
  return tomb(local.tombstones) !== tomb(merged.tombstones);
}

function mergeExerciseDefs(
  local: ExerciseDefinition[],
  remote: ExerciseDefinition[],
): ExerciseDefinition[] {
  const map = new Map<string, ExerciseDefinition>();
  for (const l of local) map.set(l.id, l);
  for (const r of remote) map.set(r.id, r);
  return [...map.values()];
}

/** 写到一半的标记：backups 表里这一行 + localStorage 里同一个 token（见 writeSnapshotLocally / finishPendingOverwrite） */
export const OVERWRITE_PENDING_ID = 'overwrite-pending';
export const OVERWRITE_TOKEN_KEY = 'fitlog_overwrite_token';
export interface OverwritePendingRow {
  id: typeof OVERWRITE_PENDING_ID;
  token: string;
  prefs: FitlogSyncedPrefs;
  tombstones: FitlogRemoteSnapshot['tombstones'] | null;
}

/**
 * 整份写进本机（恢复 / 导入 / 撤销 / 重置 / 同步拉取共用，上架审查 C60）：
 *   1. 7 张表 + extra（回滚槽）+ 一行「写到一半」的标记（带这次的首选项和墓碑）在一个事务里提交 —— 进程在这时被杀，库原样；
 *   2. 提交后才写 localStorage 的首选项、墓碑和同一个 token。在这两步之间被杀，下次启动 finishPendingOverwrite
 *      照标记补写首选项和墓碑，不会停在「库是新的、设置是旧的」。
 * 原来先写首选项、再每张表各一个事务，中途被杀就是新旧混合，下次合并再把混合的那份当真。
 */
export async function writeSnapshotLocally(
  snapshot: FitlogRemoteSnapshot,
  extra: { put?: [string, unknown][]; del?: [string, string][] } = {},
): Promise<void> {
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const pending: OverwritePendingRow = { id: OVERWRITE_PENDING_ID, token, prefs: snapshot.prefs, tombstones: snapshot.tombstones ?? null };
  await db.replaceStores(
    [
      ['workouts', snapshot.workouts],
      ['goals', snapshot.goals],
      ['weightLogs', snapshot.weightLogs],
      ['custom_metrics', snapshot.customMetrics],
      ['prs', snapshot.prs],
      ['customExercises', snapshot.customExerciseDefsFromDb || []],
      ['scheduledWorkouts', snapshot.scheduledWorkouts || []],
    ],
    // 整份重写后，旧的改名标记、墓碑标记不能再补到新的这份上
    {
      put: [...(extra.put ?? []), ['backups', pending]],
      del: [...(extra.del ?? []), ['backups', GYM_RENAME_ROW_ID], ['backups', TOMBSTONE_ROW_ID]],
    },
  );
  try {
    writeOverwritePrefs(pending);
  } catch (err) {
    throw new PrefsWriteError(err);
  }
}

/** 整份改写的后一半：首选项、墓碑、最后记 token。任何一个键写不进去就抛，token 不记，标记行留着下次启动补 */
export function writeOverwritePrefs(row: OverwritePendingRow): void {
  storage.mustWrite(() => {
    writePrefsToLocalStorage(row.prefs);
    if (row.tombstones) writeTombstones(row.tombstones);
    storage.setItem(OVERWRITE_TOKEN_KEY, row.token);
  });
}

/** 库已经提交、写 localStorage 时抛的：调用方据此知道库已经是新的（要换回去得再整份写一次） */
export class PrefsWriteError extends Error {
  constructor(readonly cause: unknown) {
    super(`prefs write failed after db commit: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'PrefsWriteError';
  }
}