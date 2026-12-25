#!/usr/bin/env node
/**
 * prefs 读 / 写 / 合并的自检（services/fitlogRemote.ts、services/appPrefs.ts）。
 *
 * prefs 的同步是逐 key 枚举的：readPrefsFromLocalStorage / writePrefsToLocalStorage / mergeFitlogPrefs 三处，
 * 漏掉一处就在同步时静默丢数据，e2e 摸不到（假的成功信号：全绿 ≠ 测到了）。
 * 这里用 esbuild 把模块打成临时 ESM，配一个内存版 localStorage 直接跑断言。
 * 哨兵在 scripts/prefsSentinel.ts（tsc 保证每个 key 都填了）。
 *
 * 用法：node scripts/prefs-check.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'prefs-check-'));
const out = join(dir, 'prefs.mjs');
await build({
  stdin: {
    contents: [
      "export * from './services/fitlogRemote.ts';",
      "export * from './services/appPrefs.ts';",
      "export * from './scripts/prefsSentinel.ts';",
      "export { rigInUnit } from './src/utils/loadable.ts';",
      "export { planMerge } from './src/utils/exerciseMerge.ts';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'silent',
  // 模块顶层读 import.meta.env（API 地址、构建模式）；这里只测纯逻辑，给空的
  define: { 'import.meta.env': '{}' },
});

/** 内存版 localStorage（appStorage 走的就是全局 localStorage） */
const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
  key: i => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
};

const P = await import(pathToFileURL(out).href);
rmSync(dir, { recursive: true, force: true });

let n = 0;
const t = (name, fn) => {
  mem.clear();
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const S = P.PREFS_SENTINEL;
/** 一份「空的」本机 prefs：没打过任何时间戳 */
const empty = () => P.readPrefsFromLocalStorage();

console.log('prefs-check');

// v2.0 的馆档案没有壶铃、固定杠铃两档，v2.1 没有固定杠铃：少补一处就是 undefined 去取整，± 按不动
t('读馆档案：旧档案缺的、坏了的壶铃 / 固定杠铃两档按这个馆的片子单位补默认，设过的照用', () => {
  const inc = { v: 5, u: 'lbs' };
  const old = { plateUnit: 'lbs', plates: [45, 25], cable: inc, machine: inc, dumbbell: inc };
  const gyms = P.resolveAppPrefs({ gyms: { A: old, B: { ...old, plateUnit: 'kg', kettlebell: { v: 'x' }, fixedBar: { v: 10, u: 'lbs' } } } }).gyms;
  assert.deepEqual([gyms.A.kettlebell, gyms.A.fixedBar], [{ v: 5, u: 'lbs' }, { v: 5, u: 'lbs' }]);
  assert.deepEqual([gyms.B.kettlebell, gyms.B.fixedBar], [{ v: 4, u: 'kg' }, { v: 10, u: 'lbs' }]);
});

// 按馆存的八张表在改名、删馆、并动作里各处理一遍：漏一张就把旧馆的设置留下、或者换了馆名找不到
const eightTables = () => ({
  gyms: { F: { plateUnit: 'kg', plates: [20], cable: { v: 5, u: 'kg' }, machine: { v: 5, u: 'kg' }, dumbbell: { v: 2, u: 'kg' } } },
  gymOverrides: { 'F|a|': { v: 5, u: 'kg' }, 'F|a||one': { v: 1, u: 'kg' }, 'G|a|': { v: 9, u: 'kg' } },
  gymKinds: { 'F|a|': 'pin', 'G|a|': 'loaded' },
  gymNotes: { 'F|a|': '座位 4', 'G|a|': '别的' },
  gymTares: { 'F|a|': { v: 20, u: 'kg' }, 'G|a|': { v: 9, u: 'kg' } },
  gymRigs: { 'F|~stack': [{ id: 'r1', v: 5, u: 'kg' }], 'G|~stack': [{ id: 'r9', v: 5, u: 'kg' }] },
  gymRigPick: { 'F|a|': 'r1', 'F|~cable': 'r1', 'G|a|': 'r9' },
  gymAddons: { 'F|~addon': { v: 2.5, u: 'kg', n: 2 }, 'G|~addon': { v: 1, u: 'kg', n: 1 } },
  gymAddonPick: { 'F|a|': 1, 'G|a|': 0 },
});
/** 这个馆还有值的键（墓碑、空列表不算），按表 */
const alive = (p, gym) =>
  Object.fromEntries(Object.entries(p).map(([f, m]) => [f, Object.entries(m).filter(([k, v]) => (k === gym || k.startsWith(`${gym}|`)) && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k.slice(gym.length), v])]));
t('按馆存的八张表：改名整份挪到新名字、旧名字下一个有效值不剩；删馆全清；别的馆不动', () => {
  const raw = eightTables();
  const renamed = { ...raw, ...P.renameGymIn(raw, 'N', raw.gyms.F, 'F') };
  assert.deepEqual(alive(renamed, 'N'), alive(raw, 'F'));
  const none = Object.fromEntries(Object.keys(raw).map(k => [k, []]));
  assert.deepEqual(alive(renamed, 'F'), none);
  assert.deepEqual(alive(renamed, 'G'), alive(raw, 'G'));
  const dropped = { ...raw, ...P.dropGymIn(raw, 'F') };
  assert.deepEqual(alive(dropped, 'F'), none);
  assert.deepEqual(alive(dropped, 'G'), alive(raw, 'G'));
});
t('并动作：按动作存的六张表都复制到目标键上（含 |one），按馆存的加片和台子不动', () => {
  const raw = eightTables();
  const patch = P.copyMachineKeysIn(raw, [['|a|', '|b|v']]);
  const got = f => Object.fromEntries(Object.entries(patch[f] ?? {}).filter(([k]) => k.includes('|b|')));
  assert.deepEqual(got('gymOverrides'), { 'F|b|v': { v: 5, u: 'kg' }, 'F|b|v|one': { v: 1, u: 'kg' }, 'G|b|v': { v: 9, u: 'kg' } });
  for (const f of ['gymKinds', 'gymNotes', 'gymTares', 'gymRigPick', 'gymAddonPick']) assert.deepEqual(got(f), { 'F|b|v': raw[f]['F|a|'], 'G|b|v': raw[f]['G|a|'] }, f);
  assert.deepEqual(Object.keys(patch).sort(), ['gymAddonPick', 'gymKinds', 'gymNotes', 'gymOverrides', 'gymRigPick', 'gymTares']);
});

// 弹窗里点了「默认」和没碰过原来都不写：龙门架跟着馆里上次选的那台走，用的不是亮着的那台
t('新建动作选台：点「默认」记成选过馆默认，不改刻度列表；点一台记住并带动这个馆的龙门架；现给的那台顺手存进列表', () => {
  P.writeAppPrefs({ gymRigPick: { 'F|~cable': 'kg1', 'F|old|': 'kg1' } });
  const rigs = { 'F|~stack': [{ id: 'kg1', v: 5, u: 'kg' }] };
  const at = (cableKey, rig) => P.newRigPatch(rigs, { listKey: 'F|~stack', cableKey, rig }, 'F|new|');
  assert.deepEqual(at('F|~cable', null), { gymRigPick: { 'F|~cable': '', 'F|old|': 'kg1', 'F|new|': '~def' } });
  assert.deepEqual(at(null, null), { gymRigPick: { 'F|~cable': 'kg1', 'F|old|': 'kg1', 'F|new|': '~def' } });
  const lb = { id: 'lb9', v: 10, u: 'lbs' };
  assert.deepEqual(at('F|~cable', lb), { gymRigs: { 'F|~stack': [rigs['F|~stack'][0], lb] }, gymRigPick: { 'F|~cable': 'lb9', 'F|old|': 'kg1', 'F|new|': 'lb9' } });
  assert.equal('gymRigs' in at('F|~cable', rigs['F|~stack'][0]), false);
});

t('每个 key 写进本机再读回来，原样不变', () => {
  P.writePrefsToLocalStorage(S);
  assert.deepEqual(P.readPrefsFromLocalStorage(), S);
});

t('跟一份空的合并（本机是哨兵）：每个 key 原样留下', () => {
  P.writePrefsToLocalStorage(S);
  const local = P.readPrefsFromLocalStorage();
  mem.clear();
  assert.deepEqual(P.mergeFitlogPrefs(local, empty()), S);
});

t('跟一份空的合并（远端是哨兵）：每个 key 都拿到', () => {
  assert.deepEqual(P.mergeFitlogPrefs(empty(), S), S);
});

t('单位：本机刚切过（appPrefs 新），远端整块 prefs 更新但 appPrefs 旧 —— 不被翻回去', () => {
  const local = { ...empty(), unit: 'kg', prefsLastUpdateMs: 100, appPrefs: { unit: 'kg' }, appPrefsUpdatedMs: 900 };
  const remote = { ...empty(), unit: 'lbs', prefsLastUpdateMs: 500, appPrefs: { unit: 'lbs' }, appPrefsUpdatedMs: 300 };
  const m = P.mergeFitlogPrefs(local, remote);
  assert.equal(m.unit, 'kg');
  assert.equal(m.appPrefs.unit, 'kg');
  assert.equal(m.appPrefsUpdatedMs, 900);
});

t('单位：远端是没升级的设备（没有 appPrefs），本机切过 —— 本机赢', () => {
  const local = { ...empty(), unit: 'kg', prefsLastUpdateMs: 100, appPrefs: { unit: 'kg' }, appPrefsUpdatedMs: 900 };
  const remote = { ...empty(), unit: 'lbs', lang: 'en', prefsLastUpdateMs: 5000 };
  const m = P.mergeFitlogPrefs(local, remote);
  assert.equal(m.unit, 'kg');
  // 本机 appPrefs 里没有的字段（语言）照旧口径：整块 prefs 远端新，用远端的
  assert.equal(m.lang, 'en');
});

t('收藏：另一台取消了最后一个（远端空、时间更新）—— 跟着清空；两边都没打过时间戳时空的不盖本机', () => {
  const mine = ts => ({ ...empty(), starredExercises: { 深蹲: 1 }, starredLastUpdateMs: ts });
  assert.deepEqual(P.mergeFitlogPrefs(mine(1000), { ...empty(), starredLastUpdateMs: 2000 }).starredExercises, {});
  assert.deepEqual(P.mergeFitlogPrefs(mine(0), empty()).starredExercises, { 深蹲: 1 });
});

t('单位：另一台设备后切的（远端 appPrefs 新）—— 远端赢', () => {
  const local = { ...empty(), unit: 'kg', appPrefs: { unit: 'kg', lang: 'cn' }, appPrefsUpdatedMs: 300 };
  const remote = { ...empty(), unit: 'lbs', appPrefs: { unit: 'lbs' }, appPrefsUpdatedMs: 900 };
  const m = P.mergeFitlogPrefs(local, remote);
  assert.equal(m.unit, 'lbs');
  // 远端对象里没有的字段用本机的补
  assert.equal(m.appPrefs.lang, 'cn');
});

t('两边都没有 appPrefs：单位 / 语言按旧口径（整块 prefs 的时间戳）', () => {
  const m = P.mergeFitlogPrefs(
    { ...empty(), unit: 'kg', prefsLastUpdateMs: 100 },
    { ...empty(), unit: 'lbs', prefsLastUpdateMs: 200 },
  );
  assert.equal(m.unit, 'lbs');
  assert.equal(m.appPrefs, undefined);
});

t('合并后的 prefsLastUpdateMs 写回本机（原先不写，本机一旦落后就永远输）', () => {
  const m = P.mergeFitlogPrefs({ ...empty(), prefsLastUpdateMs: 100 }, { ...empty(), prefsLastUpdateMs: 700 });
  P.writePrefsToLocalStorage(m);
  assert.equal(P.readPrefsFromLocalStorage().prefsLastUpdateMs, 700);
});

t('recordAppPrefs：并进已有对象、打新时间戳', () => {
  P.writeAppPrefs({ unit: 'kg', lang: 'cn' }, 5);
  P.recordAppPrefs({ unit: 'lbs' });
  const r = P.readAppPrefs();
  assert.deepEqual(r.appPrefs, { unit: 'lbs', lang: 'cn' });
  assert.ok(r.appPrefsUpdatedMs > 5);
});

t('器械形式 / 本馆备注按键合并：另一台设备只是后切了单位，不会用旧表盖掉这边新设的', () => {
  const local = { unit: 'kg', gymKinds: { 'A|leg_press|': 'pin' }, gymNotes: { 'A|leg_press|': '凳子 3' } };
  const remote = { unit: 'lbs', gymNotes: { 'B|leg_press|': '挂钩 5' } };
  const m = P.mergeAppPrefs(local, 100, remote, 200);
  assert.equal(m.appPrefs.unit, 'lbs');
  assert.deepEqual(m.appPrefs.gymKinds, { 'A|leg_press|': 'pin' });
  assert.deepEqual(m.appPrefs.gymNotes, { 'A|leg_press|': '凳子 3', 'B|leg_press|': '挂钩 5' });
});

t('新手指引看过的标记：另一台设备只是后改了别的首选项，这边看过的不会丢；读出来坏值丢掉、点过的才算看过（只出一次）', () => {
  const local = { unit: 'kg', seenTips: { setNumber: 111 } };
  const remote = { unit: 'lbs', seenTips: { weightCard: 222 } };
  const m = P.mergeAppPrefs(local, 100, remote, 200);
  assert.deepEqual(m.appPrefs.seenTips, { setNumber: 111, weightCard: 222 });
  const r = P.resolveAppPrefs({ seenTips: { a: 5, b: 'x', c: 0, d: null } });
  assert.deepEqual(r.seenTips, { a: 5 });
  assert.deepEqual(P.resolveAppPrefs(undefined).seenTips, {});
  // 在存储里的原表上加一条：之前的不丢
  P.writeAppPrefs({ seenTips: { setNumber: 111 } }, 5);
  const patch = P.keyedPatch('seenTips', 'dragSet', 333);
  assert.deepEqual(patch.seenTips, { setNumber: 111, dragSet: 333 });
});

t('器械形式 / 本馆备注删除写墓碑：新的一边删了，旧的一边的值不复活；读出来当作没有', () => {
  const older = { gymKinds: { 'A|x|': 'loaded' }, gymNotes: { 'A|x|': '旧备注' } };
  const newer = { gymKinds: { 'A|x|': '' }, gymNotes: { 'A|x|': '' } };
  const m = P.mergeAppPrefs(newer, 300, older, 100);
  assert.deepEqual(m.appPrefs.gymKinds, { 'A|x|': '' });
  const r = P.resolveAppPrefs(m.appPrefs);
  assert.deepEqual(r.gymKinds, {});
  assert.deepEqual(r.gymNotes, {});
});

t('空载按键合并、可以是 0 / 负数；坏值（NaN、没单位）读的时候丢掉', () => {
  const m = P.mergeAppPrefs({ gymTares: { 'A|leg_press|': { v: 34, u: 'kg' } } }, 100, { unit: 'kg', gymTares: { 'B|smith|': { v: -7.5, u: 'lbs' } } }, 200);
  assert.deepEqual(m.appPrefs.gymTares, { 'A|leg_press|': { v: 34, u: 'kg' }, 'B|smith|': { v: -7.5, u: 'lbs' } });
  const r = P.resolveAppPrefs({ gymTares: { a: { v: 0, u: 'kg' }, b: '', c: { v: NaN, u: 'kg' }, d: { v: 5 }, e: { v: 25, u: 'lbs', counted: true } } });
  assert.deepEqual(r.gymTares, { a: { v: 0, u: 'kg' }, e: { v: 25, u: 'lbs', counted: true } }, '算进记录的标记跟着值一起存');
});

t('动作组合清单按条目的时刻合并：较新的删除压住旧条目、较新的条目盖过旧删除，跟哪边的容器新无关；坏条目读的时候丢掉', () => {
  // 防的错：另一台设备只是切了下单位，就用它那张旧清单把这边刚删的带回来 / 把这边刚收录的盖掉
  const A = { members: [{ name: '卧推' }, { name: '飞鸟' }], at: 100 };
  const goneA = { ...A, at: 200, gone: true };
  const B = { members: [{ name: '弯举' }, { name: '下压' }], at: 150 };
  let m = P.mergeAppPrefs({ altCombos: { a: goneA } }, 10, { unit: 'lbs', altCombos: { a: A, b: B } }, 999);
  assert.equal(m.appPrefs.unit, 'lbs', '容器照旧是新的一边赢');
  assert.deepEqual(m.appPrefs.altCombos, { a: goneA, b: B });
  const A2 = { members: [{ name: '飞鸟' }, { name: '卧推' }], at: 300 };
  m = P.mergeAppPrefs({ unit: 'kg', altCombos: { a: goneA } }, 999, { altCombos: { a: A2 } }, 10);
  assert.deepEqual(m.appPrefs.altCombos, { a: A2 });
  const r = P.resolveAppPrefs({ altCombos: { ok: A, gone: goneA, one: { members: [{ name: 'x' }], at: 1 }, noAt: { members: A.members }, bad: '', badGone: { ...A, gone: false } } });
  assert.deepEqual(r.altCombos, { ok: A, gone: goneA });
  // 脏条目不参加合并：本机某键是 null 时一比就抛（之后每次拉取都失败）；远端一条缺成员的大时刻条目会压掉这边好的那条
  m = P.mergeAppPrefs({ altCombos: { a: null, b: B } }, 10, { altCombos: { a: A, b: { at: 9e9 } } }, 20);
  assert.deepEqual(m.appPrefs.altCombos, { a: A, b: B });
});

t('自建记录项的定义：按键合并；方向不认识、单位不是字的读的时候丢掉，没设过的项读不到（＝未设方向）', () => {
  const m = P.mergeAppPrefs({ metricDefs: { custom_RPE: { dir: 'none' } } }, 100, { metricDefs: { custom_配速: { dir: 'down', unit: '分/km' } } }, 200);
  assert.deepEqual(m.appPrefs.metricDefs, { custom_RPE: { dir: 'none' }, custom_配速: { dir: 'down', unit: '分/km' } });
  const r = P.resolveAppPrefs({ metricDefs: { a: { dir: 'up' }, b: { dir: 'sideways' }, c: { dir: 'down', unit: 5 }, d: '', e: { unit: '级' } } });
  assert.deepEqual(r.metricDefs, { a: { dir: 'up' } });
  assert.deepEqual(P.resolveAppPrefs(undefined).metricDefs, {});
});

t('keyedPatch：在存储里的原表上改（保留墓碑）；原来没有的键删除时不写墓碑', () => {
  P.writeAppPrefs({ gymNotes: { 'A|x|': '', 'A|y|': '留着' } }, 5);
  assert.deepEqual(P.keyedPatch('gymNotes', 'A|z|', '新的'), { gymNotes: { 'A|x|': '', 'A|y|': '留着', 'A|z|': '新的' } });
  assert.deepEqual(P.keyedPatch('gymNotes', 'B|q|', ''), { gymNotes: { 'A|x|': '', 'A|y|': '留着' } });
  assert.deepEqual(P.keyedPatch('gymNotes', 'A|y|', ''), { gymNotes: { 'A|x|': '', 'A|y|': '' } });
});

// 防（X1-01）：在另一个动作上「添加」同名记录项，把它全局的单位和方向改掉
t('自定义表单新添一项：同名定义已经有了就不写（沿用原单位和方向），删掉过的能重建，内置项不写定义', () => {
  P.writeAppPrefs({ metricDefs: { custom_RPE: { dir: 'down', unit: 'x' }, custom_旧: '' } }, 5);
  assert.deepEqual(P.addMetricDefPatch('custom_RPE', { dir: 'up' }), {});
  assert.deepEqual(P.addMetricDefPatch('custom_旧', { dir: 'up' }).metricDefs.custom_旧, { dir: 'up' });
  assert.deepEqual(P.addMetricDefPatch('custom_新', { dir: 'none' }).metricDefs.custom_RPE, { dir: 'down', unit: 'x' });
  assert.deepEqual(P.addMetricDefPatch('weight', { dir: 'up' }), {});
});

// 防（F-05）：定义清掉了但没写墓碑（另一台设备的旧定义合并回来），或「带动后面的组」里还挂着它
t('清掉记录项定义：写墓碑、带动开关一起摘掉，别的原样', () => {
  P.writeAppPrefs({ metricDefs: { custom_a: { dir: 'up' }, custom_b: { dir: 'up' } }, followMetrics: ['weight', 'custom_a'] }, 5);
  assert.deepEqual(P.removeMetricDefsPatch(['custom_a']), { metricDefs: { custom_a: '', custom_b: { dir: 'up' } }, followMetrics: ['weight'] });
});

t('馆改名：档案挪到新名字、旧名留墓碑；这个馆每台器械的设置一起挪，别的馆不动', () => {
  const prof = { plateUnit: 'kg', plates: [20, 10, 5, 2.5], cable: { v: 5, u: 'kg' }, machine: { v: 5, u: 'kg' }, dumbbell: { v: 2.5, u: 'kg' } };
  const raw = {
    gyms: { 楼下: prof, 江边: prof },
    gymOverrides: { '楼下|lat_pulldown|': { v: 5, u: 'kg', s: 12.5 }, '江边|lat_pulldown|': { v: 10, u: 'kg' } },
    gymKinds: { '楼下|leg_press|': 'pin', '楼下|smith|': '' },
    gymNotes: { '楼下|leg_press|': '凳子 3', '江边|leg_press|': '挂钩 5' },
    gymTares: { '楼下|leg_press|': { v: 30, u: 'kg' } },
  };
  const p = P.renameGymIn(raw, '公司楼下', prof, '楼下');
  assert.deepEqual(Object.keys(p.gyms).sort(), ['公司楼下', '楼下', '江边'].sort());
  assert.equal(p.gyms['楼下'], '');
  assert.deepEqual(p.gymOverrides, { '公司楼下|lat_pulldown|': { v: 5, u: 'kg', s: 12.5 }, '江边|lat_pulldown|': { v: 10, u: 'kg' } });
  assert.deepEqual(p.gymKinds, { '楼下|leg_press|': '', '楼下|smith|': '', '公司楼下|leg_press|': 'pin' });
  assert.deepEqual(p.gymNotes, { '楼下|leg_press|': '', '公司楼下|leg_press|': '凳子 3', '江边|leg_press|': '挂钩 5' });
  assert.deepEqual(p.gymTares, { '楼下|leg_press|': '', '公司楼下|leg_press|': { v: 30, u: 'kg' } });
  // 读出来：旧名字没了
  const r = P.resolveAppPrefs({ ...raw, ...p });
  assert.deepEqual(Object.keys(r.gyms).sort(), ['公司楼下', '江边'].sort());
  assert.deepEqual(Object.keys(r.gymNotes).sort(), ['公司楼下|leg_press|', '江边|leg_press|'].sort());
  // 不改名＝只存档案
  assert.deepEqual(Object.keys(P.renameGymIn(raw, '楼下', prof)), ['gyms']);
});

t('存的几台：坏的那台丢掉；按「馆|器材」合并，新的一边整张列表赢、删光（空数组）压住旧的；选的哪一台按键合并带墓碑', () => {
  const lb = { id: 'a', v: 5, u: 'lbs', s: 12.5 };
  const kg = { id: 'b', v: 2.5, u: 'kg', s: 5, n: '靠窗' };
  const r = P.resolveAppPrefs({
    gymRigs: { 'A|tagCable': [lb, kg, { id: '', v: 5, u: 'kg' }, { id: 'c', v: 0, u: 'kg' }, { id: 'd', v: 5 }], 'A|x': 'nope' },
    gymRigPick: { 'A|row|': 'b', 'A|fly|': '' },
  });
  assert.deepEqual(r.gymRigs, { 'A|tagCable': [lb, kg] });
  assert.deepEqual(r.gymRigPick, { 'A|row|': 'b' });
  const older = { gymRigs: { 'A|tagCable': [lb, kg], 'A|tagDumbbell': [lb] }, gymRigPick: { 'A|row|': 'a', 'A|fly|': 'b' } };
  const newer = { gymRigs: { 'A|tagCable': [kg], 'A|tagDumbbell': [], 'B|tagCable': [lb] }, gymRigPick: { 'A|row|': '', 'A|curl|': 'b' } };
  for (const [a, am, b, bm] of [[newer, 300, older, 100], [older, 100, newer, 300]]) {
    const m = P.resolveAppPrefs(P.mergeAppPrefs(a, am, b, bm).appPrefs);
    assert.deepEqual(m.gymRigs, { 'A|tagCable': [kg], 'A|tagDumbbell': [], 'B|tagCable': [lb] });
    assert.deepEqual(m.gymRigPick, { 'A|fly|': 'b', 'A|curl|': 'b' });
  }
});

t('馆改名：存的几台、选的哪一台一起挪到新名字，旧键留空列表 / 墓碑', () => {
  const prof = { plateUnit: 'kg', plates: [20], cable: { v: 5, u: 'kg' }, machine: { v: 5, u: 'kg' }, dumbbell: { v: 2.5, u: 'kg' } };
  const rig = { id: 'a', v: 2.5, u: 'kg', s: 5 };
  const raw = { gyms: { 楼下: prof }, gymRigs: { '楼下|tagCable': [rig], '江边|tagCable': [rig] }, gymRigPick: { '楼下|row|': 'a', '江边|row|': 'a' } };
  const p = P.renameGymIn(raw, '公司楼下', prof, '楼下');
  assert.deepEqual(p.gymRigs, { '楼下|tagCable': [], '公司楼下|tagCable': [rig], '江边|tagCable': [rig] });
  assert.deepEqual(p.gymRigPick, { '楼下|row|': '', '公司楼下|row|': 'a', '江边|row|': 'a' });
});

t('馆改名同步：新的一边带墓碑，另一台设备上的旧名档案不复活', () => {
  const prof = { plateUnit: 'kg', plates: [20], cable: { v: 5, u: 'kg' }, machine: { v: 5, u: 'kg' }, dumbbell: { v: 2.5, u: 'kg' } };
  const older = { gyms: { 楼下: prof } };
  const newer = { gyms: { 楼下: '', 公司楼下: prof } };
  for (const [a, am, b, bm] of [[newer, 300, older, 100], [older, 100, newer, 300]]) {
    const m = P.mergeAppPrefs(a, am, b, bm);
    assert.deepEqual(Object.keys(P.resolveAppPrefs(m.appPrefs).gyms), ['公司楼下']);
  }
});

// 防：删馆 / 并馆把源馆的器械设置挪到目标馆上盖掉目标的；防漏删一张表，另一台设备同步回来又把这个馆的设置带回来
t('删馆（并入另一个馆也走它）：档案留墓碑，这个馆每张表的键都写墓碑，别的馆一个不动', () => {
  const prof = { plateUnit: 'kg', plates: [20, 10, 5, 2.5], cable: { v: 5, u: 'kg' }, machine: { v: 5, u: 'kg' }, dumbbell: { v: 2.5, u: 'kg' } };
  const rig = { id: 'r1', v: 5, u: 'kg' };
  const raw = {
    gyms: { 楼下: prof, 江边: prof },
    gymOverrides: { '楼下|lat_pulldown|': { v: 5, u: 'kg' }, '江边|lat_pulldown|': { v: 10, u: 'kg' } },
    gymKinds: { '楼下|leg_press|': 'pin', '江边|leg_press|': 'loaded' },
    gymNotes: { '楼下|leg_press|': '凳子 3', '江边|leg_press|': '挂钩 5' },
    gymTares: { '楼下|leg_press|': { v: 30, u: 'kg' } },
    gymRigs: { '楼下|~stack': [rig], '江边|~stack': [rig] },
    gymRigPick: { '楼下|lat_pulldown|': 'r1', '江边|lat_pulldown|': 'r1' },
    gymAddons: { '楼下|~addon': { v: 1, u: 'kg', n: 2 } },
    gymAddonPick: { '楼下|curl|': 1 },
  };
  const p = P.dropGymIn(raw, '楼下');
  assert.deepEqual(p.gyms, { 楼下: '', 江边: prof });
  assert.deepEqual(p.gymOverrides, { '江边|lat_pulldown|': { v: 10, u: 'kg' } });
  assert.deepEqual(p.gymKinds, { '楼下|leg_press|': '', '江边|leg_press|': 'loaded' });
  assert.deepEqual(p.gymNotes, { '楼下|leg_press|': '', '江边|leg_press|': '挂钩 5' });
  assert.deepEqual(p.gymTares, { '楼下|leg_press|': '' });
  assert.deepEqual(p.gymRigs, { '楼下|~stack': [], '江边|~stack': [rig] });
  assert.deepEqual(p.gymRigPick, { '楼下|lat_pulldown|': '', '江边|lat_pulldown|': 'r1' });
  assert.deepEqual(p.gymAddons, { '楼下|~addon': '' });
  assert.deepEqual(p.gymAddonPick, { '楼下|curl|': '' });
  assert.deepEqual(Object.keys(P.resolveAppPrefs({ ...raw, ...p }).gyms), ['江边']);
});

t('gymSavePatch 读存储里的原表：之后再存别的馆，改名墓碑还在', () => {
  const prof = { plateUnit: 'kg', plates: [20], cable: { v: 5, u: 'kg' }, machine: { v: 5, u: 'kg' }, dumbbell: { v: 2.5, u: 'kg' } };
  P.writeAppPrefs({ gyms: { 楼下: '', 公司楼下: prof } }, 7);
  assert.deepEqual(P.gymSavePatch('江边', prof).gyms, { 楼下: '', 公司楼下: prof, 江边: prof });
});

// prefs-deleted-keys-resurrect：备注 / 标签 / 覆盖层整块取时间戳新的一边，删掉的不再被并集带回来
t('本机离线清掉一条备注（本机新）：远端的旧备注不复活', () => {
  const local = { ...empty(), prefsLastUpdateMs: 900, exerciseNotes: {} };
  const remote = { ...empty(), prefsLastUpdateMs: 500, exerciseNotes: { 龙门架夹胸: '下胸，单边重量' } };
  assert.deepEqual(P.mergeFitlogPrefs(local, remote).exerciseNotes, {});
});

t('本机删掉最后一个自建标签（空数组、本机新）：不回落取远端那组', () => {
  const tag = { id: 't1', name: { cn: '激活背阔', en: 'Lat activation' }, category: 'bodyPart' };
  const local = { ...empty(), prefsLastUpdateMs: 900, customTags: [], tagRenameOverrides: {} };
  const remote = { ...empty(), prefsLastUpdateMs: 500, customTags: [tag], tagRenameOverrides: { t1: '背阔' } };
  const m = P.mergeFitlogPrefs(local, remote);
  assert.deepEqual(m.customTags, []);
  assert.deepEqual(m.tagRenameOverrides, {});
});

t('远端新：整块用远端的，本机多出来的旧覆盖层不混进去', () => {
  const local = { ...empty(), prefsLastUpdateMs: 100, exerciseOverrides: { a: { hidden: true } } };
  const remote = { ...empty(), prefsLastUpdateMs: 700, exerciseOverrides: { b: { hidden: true } } };
  assert.deepEqual(P.mergeFitlogPrefs(local, remote).exerciseOverrides, { b: { hidden: true } });
});

t('本机删了头像（本机新）：不回落取远端那张', () => {
  const local = { ...empty(), prefsLastUpdateMs: 900, avatarDataUrl: null };
  const remote = { ...empty(), prefsLastUpdateMs: 500, avatarDataUrl: 'data:image/png;base64,AAAA' };
  assert.equal(P.mergeFitlogPrefs(local, remote).avatarDataUrl, null);
});

t('本机从没打过时间戳（新装 / 存储被清）：仍取并集，空的本机不冲掉远端', () => {
  const remote = { ...empty(), prefsLastUpdateMs: 0, exerciseNotes: { 深蹲: '宽站距' }, customTags: [{ id: 't1' }] };
  const m = P.mergeFitlogPrefs(empty(), remote);
  assert.deepEqual(m.exerciseNotes, { 深蹲: '宽站距' });
  assert.deepEqual(m.customTags, [{ id: 't1' }]);
});

// 防第 19 批风险 2：种子 / 落定 / 导入种子都打「现在」的时间戳，按较新取会把备份里配好的盖掉；反过来备份里自动写的也不能盖掉本机配过的
t('从备份合并记录项：自动写的让位给另一边配过的，不看时间戳；两边同类按较新；标记跟着被选中的那条走', () => {
  const U = { unionPrefs: true };
  const local = {
    ...empty(), metricsLastUpdateMs: 900,
    exerciseMetricConfigs: { 平板支撑: ['duration'], 卧推: ['weight', 'reps', 'custom_x'], 瑜伽: ['duration'], 拉伸: ['duration'], 本机独有: ['reps'] },
    metricAutoKeys: ['平板支撑', '瑜伽', '本机独有'],
  };
  const backup = {
    ...empty(), metricsLastUpdateMs: 100,
    exerciseMetricConfigs: { 平板支撑: ['weight', 'duration'], 卧推: ['weight', 'reps'], 瑜伽: ['duration', 'reps'], 拉伸: ['duration', 'distance'] },
    metricAutoKeys: ['瑜伽', '拉伸'],
  };
  const m = P.mergeFitlogPrefs(local, backup, U);
  assert.deepEqual(m.exerciseMetricConfigs.平板支撑, ['weight', 'duration'], '本机自动、备份配过：备份赢，哪怕旧');
  assert.deepEqual(m.exerciseMetricConfigs.卧推, ['weight', 'reps', 'custom_x'], '两边都配过：较新的本机赢');
  assert.deepEqual(m.exerciseMetricConfigs.瑜伽, ['duration'], '两边都是自动的：较新的本机赢');
  assert.deepEqual(m.exerciseMetricConfigs.拉伸, ['duration'], '本机配过、备份自动：本机赢');
  assert.deepEqual([...m.metricAutoKeys].sort(), ['本机独有', '瑜伽'].sort());
  // 备份较新也一样：本机配过的不被备份里自动写的盖掉
  const m2 = P.mergeFitlogPrefs({ ...local, metricsLastUpdateMs: 100 }, { ...backup, metricsLastUpdateMs: 900 }, U);
  assert.deepEqual(m2.exerciseMetricConfigs.拉伸, ['duration']);
  assert.deepEqual(m2.exerciseMetricConfigs.瑜伽, ['duration', 'reps']);
  // 服务端同步（不带 unionPrefs）仍整块取新的一边，标记跟着那一块
  assert.deepEqual(P.mergeFitlogPrefs(local, backup).metricAutoKeys, local.metricAutoKeys);
  assert.deepEqual(P.mergeFitlogPrefs({ ...local, metricsLastUpdateMs: 1 }, backup).metricAutoKeys, backup.metricAutoKeys);
});

t('加片每块、器械自重的上限：界面框里填得进的，清洗层都留得住（上架审查 gap-3#5）', () => {
  const addon = v => P.resolveAppPrefs({ gymAddons: { 'G|~addon': { v, u: 'lbs', n: 2 } } }).gymAddons['G|~addon'];
  assert.deepEqual(addon(110), { v: 110, u: 'lbs', n: 2 }, 'lb 的加片 110 留下');
  assert.equal(addon(110.5), undefined, '超过上限照样丢');
  const tare = v => P.resolveAppPrefs({ gymTares: { k: { v, u: 'lbs' } } }).gymTares.k;
  assert.deepEqual(tare(P.TARE_MAX), { v: P.TARE_MAX, u: 'lbs' });
  assert.equal(tare(P.TARE_MAX + 0.5), undefined);
});

// 防 C31：并入动作后馆设置（配片、插销 / 挂片、本馆备注、空载、选的那一台）按「馆|定义 id|做法 id」存，名字别名够不着，全丢
t('并入动作：源动作的馆设置复制到目标的并入做法上（含 |one、源自带的做法），墓碑不复制、目标已有的不覆盖、源键原样', () => {
  const raw = {
    gymTares: { 'G|S|': { v: 20, u: 'kg', counted: true } },
    gymNotes: { 'G|S|': '座椅调到4', 'G|T|v_m': 'keep', 'G|X|': '无关' },
    gymKinds: { 'G|S|': 'loaded', 'H|S|': '' },
    gymRigPick: { 'G|S|': 'rig1' },
    gymOverrides: { 'G|S|': { v: 5, u: 'kg' }, 'G|S||one': { v: 1.25, u: 'kg' }, 'G|S|v_a': { v: 2.5, u: 'kg' } },
  };
  const moves = [['|S|', '|T|v_m'], ['|S|v_a', '|T|v_m/v_a']];
  // 补丁只带有变化的表（gymNotes 这里没有要复制的：目标已经有了），套上去再看
  const p = { ...raw, ...P.copyMachineKeysIn(raw, moves) };
  assert.deepEqual(p.gymTares['G|T|v_m'], { v: 20, u: 'kg', counted: true });
  assert.equal(p.gymNotes['G|T|v_m'], 'keep', '目标已有的不覆盖');
  assert.equal(p.gymKinds['G|T|v_m'], 'loaded');
  assert.equal(p.gymKinds['H|T|v_m'], undefined, '墓碑不复制');
  assert.equal(p.gymRigPick['G|T|v_m'], 'rig1');
  assert.deepEqual(p.gymOverrides['G|T|v_m'], { v: 5, u: 'kg' });
  assert.deepEqual(p.gymOverrides['G|T|v_m|one'], { v: 1.25, u: 'kg' });
  assert.deepEqual(p.gymOverrides['G|T|v_m/v_a'], { v: 2.5, u: 'kg' });
  // 源键和无关键原样（拆回时自然恢复）
  assert.equal(p.gymNotes['G|S|'], '座椅调到4');
  assert.equal(p.gymNotes['G|X|'], '无关');
  assert.deepEqual(p.gymOverrides['G|S|v_a'], { v: 2.5, u: 'kg' });
  // planMerge 给出的正好是这两条：源的标准 → 并入做法，源自带的做法 → 命名空间 id（和 liftIdentity.variantIdIn 同一规则）
  const def = (id, cn, variants) => ({ id, name: { cn, en: cn }, bodyPart: 'subChest', tags: [], category: 'STRENGTH', ...(variants ? { variants } : {}) });
  const plan = P.planMerge([], { customs: [def('T', '杠铃平板卧推'), def('S', '史密斯卧推', [{ id: 'v_a', name: '宽握' }])], overrides: {} }, 'S', 'T', {
    lang: 'cn',
    named: l => l ?? [],
    newId: 'v_m',
  });
  assert.deepEqual(plan.moves, moves);
});

// 防：升级后以前设在某种形式上的加片消失、用着它的动作不再挂；或者旧数据再同步过来时把清掉的加片、改过的块数盖回去
t('11-30 前挂在形式上的加片（Rig.a）读进来折成馆的加片 + 各动作挂几块，形式上不再带；设过的、记过块数的不被旧数据盖回去；改馆名一起挪', () => {
  const spec = { v: 1.5, u: 'lbs', n: 2 };
  const raw = {
    gymRigs: { 'G|~stack': [{ id: 'a', v: 5, u: 'lbs' }, { id: 'b', v: 2.5, u: 'lbs', s: 2.5, a: [1.5, 1.5] }] },
    gymRigPick: { 'G|curl|': 'b', 'G|row|': 'a', 'H|curl|': 'b' },
  };
  const r = P.resolveAppPrefs(raw);
  assert.deepEqual(r.gymAddons, { 'G|~addon': spec });
  assert.deepEqual(r.gymAddonPick, { 'G|curl|': 2 }, '只有选着那种形式、又在这个馆的动作挂上');
  assert.deepEqual(r.gymRigs['G|~stack'][1], { id: 'b', v: 2.5, u: 'lbs', s: 2.5 });
  const kept = P.resolveAppPrefs({ ...raw, gymAddons: { 'G|~addon': '' }, gymAddonPick: { 'G|curl|': 0 } });
  assert.deepEqual(kept.gymAddons, {});
  assert.deepEqual(kept.gymAddonPick, { 'G|curl|': 0 });
  const moved = P.renameGymIn({ gymAddons: { 'G|~addon': spec }, gymAddonPick: { 'G|curl|': 1 } }, 'G2', {}, 'G');
  assert.deepEqual(moved.gymAddons, { 'G|~addon': '', 'G2|~addon': spec });
  assert.deepEqual(moved.gymAddonPick, { 'G|curl|': '', 'G2|curl|': 1 });
});

console.log(`== ${n} passed ==`);
