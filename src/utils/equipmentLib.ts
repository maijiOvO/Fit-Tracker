/**
 * 器材库的整库改写（2026-12-07）：合并两件器材、删器材前把名字落到做法上、把做法名转成器材。
 * 都是纯函数：算出动作库的新状态（LibState），ExercisePrefsContext 一次写入（同 utils/exerciseMerge）。
 *
 * 「按器材建的做法」＝ name 为空、带 equipment 的做法：名字读的时候取器材名（context 的 withVariantNames，
 * 内置做法一直是这个写法），所以器材改名、合并，做法名自动跟着走。历史记录上的 variantName 是当时的快照，不改写。
 */
import type { ExerciseDefinition, ExerciseVariant } from '../../types';
import type { LibState } from './exerciseMerge';
import type { Rig } from './loadable';
import { attrsPatch, type Resistance } from './exerciseAttrs';

const same = (a: string | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

type Layer = Partial<ExerciseDefinition>;

/** 逐条改写动作库里用户能写的那两层（自建动作的定义、内置动作的覆盖层）；没变的保持原引用（commitLib 靠引用判断变没变） */
function mapLayers(st: LibState, f: (layer: Layer) => Layer): LibState {
  const customs = st.customs.map(c => f(c) as ExerciseDefinition);
  const overrides: LibState['overrides'] = {};
  for (const [id, o] of Object.entries(st.overrides)) overrides[id] = f(o);
  return { customs, overrides };
}

function mapVariants(layer: Layer, f: (v: ExerciseVariant, list: ExerciseVariant[]) => ExerciseVariant): Layer {
  let changed = false;
  const run = (list: ExerciseVariant[] | undefined) =>
    list?.map(v => {
      const n = f(v, list);
      if (n !== v) changed = true;
      return n;
    });
  const variants = run(layer.variants);
  const deletedVariants = run(layer.deletedVariants);
  return changed ? { ...layer, ...(variants ? { variants } : {}), ...(deletedVariants ? { deletedVariants } : {}) } : layer;
}

/**
 * 把器材 from 并入 to：动作和做法（含墓碑）上指着 from 的全改指 to，旧版 APK 读的 tags 镜像一起改。
 * 动作 / 做法自己写的阻力不动。按器材建的做法（无名）名字跟着变成 to 的；
 * 同一个动作里已经有一个按 to 建的做法时，这条把 from 的名字落下来，免得一个动作下两个同名做法。
 */
export function planMergeEquipment(st: LibState, from: string, to: string, fromName: string): LibState {
  return mapLayers(st, layer => {
    const withVariants = mapVariants(layer, (v, list) => {
      if (!same(v.equipment, from)) return v;
      const clash = !v.name && (same(layer.equipment, to) || list.some(x => x !== v && !x.name && same(x.equipment, to)));
      return { ...v, equipment: to, tags: [to], ...(clash ? { name: fromName } : {}) };
    });
    return same(withVariants.equipment, from) ? { ...withVariants, equipment: to, tags: [to] } : withVariants;
  });
}

/** 删器材之前：按它建的做法（无名）把器材当时的名字落下来，不然删完做法就没名字了 */
export function planBakeEquipmentName(st: LibState, id: string, name: string): LibState {
  return mapLayers(st, layer => mapVariants(layer, v => (!v.name && same(v.equipment, id) ? { ...v, name } : v)));
}

/** 馆里按器材存的那几台（gymRigs 键「馆|器材」「馆|器材~画法」）跟着并过去；id 相同的不重复收 */
export function mergeEquipmentRigs(gymRigs: Record<string, Rig[]>, from: string, to: string): Record<string, Rig[]> {
  const out: Record<string, Rig[]> = {};
  const moved: [string, Rig[]][] = [];
  for (const [key, list] of Object.entries(gymRigs)) {
    const i = key.indexOf('|');
    const rest = key.slice(i + 1);
    const [eq, kind] = rest.split('~');
    if (i < 0 || !same(eq, from)) out[key] = list;
    else moved.push([`${key.slice(0, i)}|${to}${kind === undefined ? '' : `~${kind}`}`, list]);
  }
  for (const [key, list] of moved) {
    const have = out[key] ?? [];
    out[key] = [...have, ...list.filter(r => !have.some(h => h.id === r.id))];
  }
  return out;
}

/** 一个起了名字的做法名在库里的分布：哪些动作的哪个做法叫这个名字 */
export interface NamedVariantUse {
  name: string;
  uses: { defId: string; variantId: string }[];
}

/**
 * 能转成器材的做法名：用户自己起了名字的做法，按名字归拢，用得多的在前。
 * 并入生成的做法也算：它的名字是并入那一下用户起的（「直杆二头弯举」并进来叫「直杆」）。
 * defs：已合并覆盖层、没隐藏的动作。
 */
export function namedVariantUses(defs: ExerciseDefinition[]): NamedVariantUse[] {
  const by = new Map<string, NamedVariantUse>();
  for (const d of defs) {
    for (const v of d.variants ?? []) {
      const name = (v.name || '').trim();
      if (!name) continue;
      const hit = by.get(name) ?? { name, uses: [] };
      hit.uses.push({ defId: d.id, variantId: v.id });
      by.set(name, hit);
    }
  }
  return [...by.values()].sort((a, b) => b.uses.length - a.uses.length);
}

/**
 * 把叫这个名字的做法转成「按器材 equipment 建的」：名字清空（以后跟器材名走）、器材指过去。
 * 阻力写成转之前实际生效的那个（resistanceOf），重量的取整和画法不变 —— 配件（直杆、V 把）不改变重量从哪来。
 * 只动 uses 里列的那几条。
 */
export function planVariantsToEquipment(
  st: LibState,
  uses: NamedVariantUse['uses'],
  equipment: string,
  resistanceOf: (defId: string, variantId: string) => Resistance,
): LibState {
  const hit = (defId: string, v: ExerciseVariant) => uses.some(u => u.defId === defId && u.variantId === v.id);
  const convert = <T extends Layer>(defId: string, layer: T): T =>
    layer.variants?.some(v => hit(defId, v))
      ? { ...layer, variants: layer.variants.map(v => (hit(defId, v) ? { ...v, name: '', ...attrsPatch(equipment, resistanceOf(defId, v.id)) } : v)) }
      : layer;
  return {
    customs: st.customs.map(c => convert(c.id, c)),
    overrides: Object.fromEntries(Object.entries(st.overrides).map(([id, o]) => [id, convert(id, o)])),
  };
}
