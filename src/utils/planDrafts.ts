/**
 * 计划编辑页（训练页的计划模式）没保存的草稿（审查 D5 / 上架审查 C28）：按返回键离开、或者 App 被系统回收 / 划掉，再打开同一份接着排。
 * 存的是工作台上那几张卡的原样。存 localStorage 而不是 IndexedDB：进编辑页那一下要同步读；计划草稿丢最后几秒可以接受
 * （训练编辑草稿不行，见 workbenchPersist 的 EDIT_DRAFT_ID）。
 * 不进撤销日志（JOURNALED_KEYS 没有它）；覆盖恢复 / 重置时跟着丢（WorkoutContext.discardWorkbenchWith）。
 * 键＝在排哪一份（utils/planBench 的草稿键）。对的那一份后来内容变了的草稿不接（rev 对不上）；那一份删掉了的，启动时清掉（prunePlanDrafts）。
 */
import type { Exercise } from '../../types';
import { storage } from '../../services/appStorage';
import { planDraftRowOf } from './planBench';

export const PLAN_DRAFTS_KEY = 'fitlog_plan_drafts';

/** date：'YYYY-MM-DD' 本地日期（同 ScheduledWorkout.date）。rev：开始排时那一份的内容版本（planBench.planRev），新建是空串 */
export interface PlanDraft {
  v: 3;
  rev: string;
  title: string;
  date: string;
  exercises: Exercise[];
  notes: string;
  /** 草稿里选着的馆 */
  gym?: string;
  /** 开头选的部位：添加动作弹层默认停的那一栏 */
  focusPart?: string;
}

const isPlanDraft = (d: unknown): d is PlanDraft => {
  if (!d || typeof d !== 'object') return false;
  const x = d as Record<string, unknown>;
  return (
    x.v === 3 &&
    typeof x.rev === 'string' &&
    typeof x.title === 'string' &&
    typeof x.date === 'string' &&
    typeof x.notes === 'string' &&
    Array.isArray(x.exercises) &&
    x.exercises.every(
      e => !!e && typeof e === 'object' && typeof (e as Exercise).id === 'string' && typeof (e as Exercise).name === 'string' && Array.isArray((e as Exercise).sets),
    )
  );
};

/** 存着的草稿表：坏 JSON、形状不对的条目（含旧格式的草稿）跳过，不抛 */
export function parsePlanDrafts(raw: string | null): Record<string, PlanDraft> {
  let all: unknown;
  try {
    all = JSON.parse(raw ?? 'null');
  } catch {
    return {};
  }
  if (!all || typeof all !== 'object' || Array.isArray(all)) return {};
  return Object.fromEntries(Object.entries(all).filter(([, d]) => isPlanDraft(d))) as Record<string, PlanDraft>;
}

export const readPlanDraft = (key: string): PlanDraft | undefined => parsePlanDrafts(storage.getItem(PLAN_DRAFTS_KEY))[key];

/** 写入 / 删掉（null）一条，其余原样留着 */
export function writePlanDraft(key: string, draft: PlanDraft | null): void {
  const all = parsePlanDrafts(storage.getItem(PLAN_DRAFTS_KEY));
  if (draft) all[key] = draft;
  else if (!(key in all)) return;
  else delete all[key];
  if (Object.keys(all).length) storage.setItem(PLAN_DRAFTS_KEY, JSON.stringify(all));
  else storage.removeItem(PLAN_DRAFTS_KEY);
}

/**
 * 清掉再也打不开的草稿：它对的那一份计划 / 模板、或者当底的那份模板已经不在库里（删了、别的设备删了）。
 * 启动读完计划表调一次 —— 删除当下不清：紧接着撤销删除，草稿还接得回。liveIds：库里现有的计划 / 模板 id。
 */
export function prunePlanDrafts(liveIds: Set<string>): void {
  const all = parsePlanDrafts(storage.getItem(PLAN_DRAFTS_KEY));
  const dead = Object.keys(all).filter(key => {
    const row = planDraftRowOf(key);
    return row !== null && !liveIds.has(row);
  });
  for (const key of dead) writePlanDraft(key, null);
}
