/** 示例训练：data-check 往内存库里放，e2e-backup 往页面里放，同一批。时刻在调用时现算（data-check 平移过「现在」）。 */
const iso = daysAgo => new Date(Date.now() - daysAgo * 86400000).toISOString();

/** 一场做完的训练，一个动作；sets 是 [kg, 次数] */
export function seedWorkout(id, daysAgo, title, exName, sets) {
  const at = iso(daysAgo);
  return {
    id, userId: 'u_solo', date: at, title, status: 'completed', finishedAt: at, updatedAt: at,
    exercises: [{ id: `${id}_ex`, name: exName, category: 'STRENGTH', sets: sets.map(([weight, reps], i) => ({ id: `${id}_s${i}`, weight, reps })) }],
  };
}

/** 四场：推 / 腿 / 拉，加一场给「删掉它」用的 */
export const seedWorkouts = () => [
  seedWorkout('seed_a', 10, 'E2E 推', '杠铃平板卧推', [[100, 5], [100, 5]]),
  seedWorkout('seed_b', 7, 'E2E 腿', '杠铃深蹲', [[140, 3]]),
  seedWorkout('seed_c', 3, 'E2E 拉', '硬拉', [[180, 2], [170, 3], [160, 5]]),
  seedWorkout('seed_del', 2, 'E2E 待删', '杠铃划船', [[60, 8]]),
];
