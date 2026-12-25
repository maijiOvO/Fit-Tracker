/**
 * 场地（§12.11）—— 候选列表全部从历史训练现算，不落 prefs。
 *
 * 理由见 types.ts 里 WorkoutSession.gym 的注释：prefs 的合并是逐 key 枚举的
 * （services/fitlogRemote.ts mergeFitlogPrefs），新增一个 key 要同时改四处，
 * 漏一处就是每次同步静默丢数据。场地这种低频、字面量、可从既有数据派生的东西
 * 不值得引入那个风险面。
 */
import { isFinished } from './workbench';
import { WorkoutSession } from '../../types';

/** 空白 / 纯空格一律当没填 */
export function normalizeGym(raw: string | undefined | null): string | undefined {
  const t = (raw ?? '').trim();
  return t ? t : undefined;
}

/**
 * 新建 / 改名时馆名哪里不行：空的、和另一个已有的馆重名、带半角「|」。
 * 「|」是馆档案各张表的键里馆名和器材的分隔符：「力健」和「力健|二楼」的键前缀分不开，改一个会清掉 / 挪走另一个的设置（上架审查 C51）。
 * 只拦有变化的名字：存量带「|」的馆（自用版、旧备份恢复来的）照样能存档案，也能改成不带「|」的名字。全角「｜」放行。
 * 不在 normalizeGym 里替换：它也用来读历史训练上的馆名，一替换就和 workouts.gym 对不上。
 */
export function gymNameIssue(raw: string, current: string, taken: string[]): 'empty' | 'taken' | 'pipe' | null {
  const n = normalizeGym(raw);
  if (!n) return 'empty';
  if (n !== current && taken.includes(n)) return 'taken';
  if (n !== current && n.includes('|')) return 'pipe';
  return null;
}

/**
 * 用过的场地，按「最近一次使用」倒序。
 * workouts 由 WorkoutContext 按 date 倒序给出；这里不再排序，直接按遇到的先后去重，
 * 于是列表天然就是「最近用的排最前」——选择器里最常点的那个永远在第一行。
 */
function listGyms(workouts: WorkoutSession[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of workouts) {
    const g = normalizeGym(w.gym);
    if (g && !seen.has(g)) {
      seen.add(g);
      out.push(g);
    }
  }
  return out;
}

/**
 * 练过的馆（删馆时只能并入）：历史训练的，加上正在练、已经有动作的那一场的（首场还没结束，历史里可能还没有它）。
 */
export function usedGyms(workouts: WorkoutSession[], live: WorkoutSession | null | undefined): string[] {
  return listGyms(live && !isFinished(live) && live.exercises?.length ? [live, ...workouts] : workouts);
}

/** 卡上记的底稿来源馆从 from 换成 to（to 不给＝清掉）；没有一张是 from 的就原样返回 */
export function movePrefillGym(w: WorkoutSession, from: string, to: string | undefined): WorkoutSession {
  const exs = w.exercises ?? [];
  if (!exs.some(e => e.prefillGym === from)) return w;
  return { ...w, exercises: exs.map(e => (e.prefillGym === from ? { ...e, prefillGym: to } : e)) };
}

/** 馆改了名，这一场跟着换：场的馆和卡上记的来源馆一起。和它无关就原样返回 */
export function renameGymOn(w: WorkoutSession, from: string, to: string): WorkoutSession {
  const next = movePrefillGym(w, from, to);
  return next.gym === from ? { ...next, gym: to } : next;
}
