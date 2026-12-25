/** logic 里两个以上主题用到的造数和常量 */
import { L } from './_env.mjs';

export const DAY = 86400000;
export const NOW = Date.UTC(2026, 9, 21, 12);
export const ago = d => new Date(NOW - d * DAY).toISOString();
export const K = 2.20462;
export const LB = 0.45359237;

export const pinInfo = { kind: 'pin', stack: 'machine', libKind: 'pin', defId: 'press_machine_shoulder' };
export const lbCtx = (inc, start = 0) => ({ unit: 'lbs', plates: [45, 35, 25, 10, 5, 2.5], bar: 45, inc, start });
export const ex1 = { id: 'e', name: '器械推肩', category: 'STRENGTH', sets: [] };
export const lbsOf = s => [s.weight, ...(s.subSets ?? []).map(x => x.weight)].map(kg => Math.round(kg * K * 100) / 100);

/** 手搭的按动作汇总：[几天前, kg, 次数, 馆] */
export const goalLift = (rows, over = {}) => {
  const sessions = rows
    .map(([d, kg, reps, gym]) => ({
      ts: new Date(ago(d)).getTime(), date: ago(d), gym, sets: [],
      top: { kg, reps }, mostReps: { kg, reps }, e1rm: over.signed ? null : { kg, reps, value: kg * (1 + reps / 30) },
    }))
    .sort((a, b) => a.ts - b.ts);
  const best = pick => sessions.reduce((b, s) => (pick(s) != null && (!b || pick(s) > b.value) ? { value: pick(s), ts: s.ts } : b), null);
  return {
    key: '动作', stableId: 'S|', ids: ['S|'], baseName: '动作', signed: false, machine: false, loaded: true, rule: { tracksWeight: true, cardio: [] },
    sessions, lastTs: sessions[sessions.length - 1].ts,
    best: { weight: best(s => s.top.kg), e1rm: over.signed ? null : best(s => s.e1rm.value), reps: best(s => s.mostReps.reps) },
    ...over,
  };
};
export const goalOf = over => ({ id: 'g', userId: 'u', type: 'strength', title: 'x', targetValue: 100, unit: 'kg', startDate: ago(10), createdAt: ago(10), updatedAt: ago(10), lift: 'S|', metric: 'weight', ...over });
export const viewOf = (g, data = {}) => L.G.goalView(g, { lifts: [], workouts: [], weightEntries: [], measurements: [], canonical: k => k, inLibrary: () => false, signedUnlogged: () => false, metricsOf: () => ['weight', 'reps'], now: new Date(NOW), ...data });
