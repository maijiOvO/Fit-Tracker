/** data 里两个以上主题用到的造数和假文件夹 */
import { D } from './_env.mjs';

export const DAY = 86400000;
export const iso = daysAgo => new Date(Date.now() - daysAgo * DAY).toISOString();
export function seedWorkout(id, daysAgo, title, exName, sets) {
  const at = iso(daysAgo);
  return {
    id, userId: 'u_solo', date: at, title, status: 'completed', finishedAt: at, updatedAt: at,
    exercises: [{ id: `${id}_ex`, name: exName, category: 'STRENGTH', sets: sets.map(([weight, reps], i) => ({ id: `${id}_s${i}`, weight, reps })) }],
  };
}
export const SEED = [
  seedWorkout('seed_a', 10, 'E2E 推', '杠铃平板卧推', [[100, 5], [100, 5]]),
  seedWorkout('seed_b', 7, 'E2E 腿', '杠铃深蹲', [[140, 3]]),
  seedWorkout('seed_c', 3, 'E2E 拉', '硬拉', [[180, 2], [170, 3], [160, 5]]),
  seedWorkout('seed_del', 2, 'E2E 待删', '杠铃划船', [[60, 8]]),
];

/** mock 文件夹（services/fitlogFolder.ts）：打开、选好文件夹、注入故障、读里面的文件 */
export const FOLDER = { treeUri: 'mock://tree', dirUri: 'mock://primary:Documents/fitlog', dirDocId: 'primary:Documents/fitlog' };
export const useMockFolder = () => {
  localStorage.setItem('fitlog_mock_folder', '1');
  D.setBackupFolder(FOLDER);
};
export const folderFs = () => JSON.parse(localStorage.getItem('fitlog_mock_folder_fs') || '{}');
export const fault = f => (f ? localStorage.setItem('fitlog_mock_folder_fault', f) : localStorage.removeItem('fitlog_mock_folder_fault'));
export const seedDb = async () => {
  for (const w of SEED) await D.db.save('workouts', w);
};
export const ws = ids => ids.map((id, i) => seedWorkout(id, 30 - i, id, '杠铃深蹲', [[100, 5]]));
export const def = (id, cn) => ({ id, name: { en: cn, cn }, category: 'STRENGTH', bodyPart: 'chest', tags: [] });

export const W = (id, daysAgo = 1, sets = [[100, 5]]) => seedWorkout(id, daysAgo, `E2E ${id}`, '杠铃深蹲', sets);
export const ids = async M => (await M.db.getAll('workouts')).map(w => w.id).sort();
/** defs / findByName 和导入弹窗同一套接法（importLookup）：合覆盖层，名字索引认自建动作和并入别名 */
export const importOpts = (plan, customs = [], overrides = {}) => {
  const look = D.importLookup(customs, overrides);
  return {
    unitByExercise: Object.fromEntries(plan.exercises.filter(e => e.needsUnit).map(e => [e.srcName, 'lbs'])),
    includeWarmups: false,
    overCap: 'skip',
    isCn: true,
    userId: 'u_solo',
    defs: look.defs,
    findByName: look.findByName,
  };
};

export const SH = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE';
/** 一行 Strong（逗号版）：日期、标题、动作、组序、重量、次数 */
export const srow = (date, title, ex, order, w, r) => `${date},${title},1h,${ex},${order},${w},${r},0,0,,,`;
export const strongOf = rows => `${SH}\n${rows.join('\n')}\n`;
export const mat = (plan, over = {}) => D.materialize(plan, { ...importOpts(plan), ...over });
