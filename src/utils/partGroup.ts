import type { ExerciseDefinition } from '../../types';
import { BODY_PARTS } from '../constants/exercises';

type Tag = { id: string; category: string; broadPart?: string };

/**
 * 部位归到哪个内置大类（胸 / 肩 / 背 / 臂 / 腿 / 核心 / 全身）：内置部位就是自己；
 * 自建部位看它的归属 broadPart（整理态里选，setPartGroup）。没选过、选的不是内置部位、部位已被删 → ''，调用方当「其他」。
 */
export const partGroupOf = (part: string, customTags: readonly Tag[]): string => {
  // 老数据里的部位 id 有小写的（effectivePart 也按不分大小写认）
  const builtin = BODY_PARTS.find(p => p.toLowerCase() === part.toLowerCase());
  if (builtin) return builtin;
  const broad = customTags.find(t => t.category === 'bodyPart' && t.id === part)?.broadPart ?? '';
  return BODY_PARTS.includes(broad) ? broad : '';
};

/** 「按动作」列表的组序（2026-11-28 用户定：胸 肩 背 腿 核心 手臂 其他）；'' ＝ 其他 */
export const LIFT_GROUP_ORDER = ['subChest', 'subShoulder', 'subBack', 'subLegs', 'subCore', 'subArms', ''];

/**
 * 「按动作」列表里一个动作归哪组（LiftSummary.stableId「定义 id|做法 id」）。做法跟动作走。
 * 进「其他」的：全身、有氧 / 自由、没分部位的、归属不明的自建部位、库里查不到的手填名（name:…）。
 * defOf 给的是叠过覆盖层的定义：内置动作改过部位按改后的算。
 */
export const liftGroupOf = (stableId: string, defOf: (id: string) => ExerciseDefinition | undefined, customTags: readonly Tag[]): string => {
  if (stableId.startsWith('name:')) return '';
  const def = defOf(stableId.split('|')[0]);
  if (!def || (def.category || 'STRENGTH') !== 'STRENGTH') return '';
  const g = partGroupOf(def.bodyPart || '', customTags);
  return g === 'subFullBody' ? '' : g;
};
