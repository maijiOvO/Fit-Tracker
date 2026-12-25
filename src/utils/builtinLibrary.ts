import type { ExerciseDefinition } from '../../types';
import { DEFAULT_EXERCISES, LATE_BUILTINS } from '../constants/exercises';
import { buildNameIndex, normalizeName } from './nameIndex';

const EARLY = DEFAULT_EXERCISES.filter(d => !LATE_BUILTINS.has(d.id));

/**
 * 这份动作库里实际生效的内置动作。后补的那几个（LATE_BUILTINS）撞上用户已经在用的名字就不放进来：
 * 名字索引里内置排在自建前面，放进来会把自建动作的历史、做法、馆设置整批换主人。
 * 「在用的名字」按索引认：自建的现名和原名、改过名的、曾用名、并进别的动作的旧名都算，删掉的也算（重新建时是恢复它）。
 */
export function builtinsFor(customs: ExerciseDefinition[], overrides: Record<string, Partial<ExerciseDefinition>>): ExerciseDefinition[] {
  const taken = new Set([...buildNameIndex(EARLY, customs, overrides).keys()].map(normalizeName));
  const live = DEFAULT_EXERCISES.filter(d => !LATE_BUILTINS.has(d.id) || ![d.name.cn, d.name.en].some(n => taken.has(normalizeName(n))));
  return live.length === DEFAULT_EXERCISES.length ? DEFAULT_EXERCISES : live;
}
