/**
 * 器材库的整库改写（2026-12-07）：合并两件器材 / 配件、删之前把名字落到做法上、把做法名转成配件、把器材转成配件。
 * 都是纯函数：算出动作库的新状态（LibState），ExercisePrefsContext 一次写入（同 utils/exerciseMerge）。
 *
 * 「按器材 / 配件建的做法」＝ name 为空、带 equipment 或 attachment 的做法：名字读的时候取配件名、没有再取器材名
 * （context 的 withVariantNames，内置做法一直是这个写法），所以改名、合并时做法名自动跟着走。
 * 历史记录上的 variantName 是当时的快照，不改写。
 *
 * 器材管重量从哪来（取整、选台、馆档案只认它），配件只说明挂的是什么、可以不选（2026-12-08 用户定）。
 */
import type { ExerciseDefinition, ExerciseVariant } from '../../types';
import type { LibState } from './exerciseMerge';
import type { Rig } from './loadable';
import { attrsPatch } from './exerciseAttrs';

const same = (a: string | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

type Layer = Partial<ExerciseDefinition>;

/** 逐条改写动作库里用户能写的那两层（自建动作的定义、内置动作的覆盖层）；没变的保持原引用（commitLib 靠引用判断变没变） */
function mapLayers(st: LibState, f: (layer: Layer, defId: string) => Layer): LibState {
  const customs = st.customs.map(c => f(c, c.id) as ExerciseDefinition);
  const overrides: LibState['overrides'] = {};
  for (const [id, o] of Object.entries(st.overrides)) overrides[id] = f(o, id);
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
 * 把器材（field＝'equipment'）或配件（'attachment'）from 并入 to：动作和做法（含墓碑）上指着 from 的全改指 to，
 * 器材的旧版 APK 读的 tags 镜像一起改。动作 / 做法自己写的阻力不动。按 from 建的做法（无名）名字跟着变成 to 的。
 * 同一个动作里本来就有按 to 建的做法、或动作本身就是 to：按 from 建的那个和它是同一个东西，合成一个
 * （并进那个做法 / 并回默认，同 exerciseMerge.planFoldVariantInto / planFoldVariant），不留两个同名做法。
 * 墓碑里撞上的还是落下 from 的名字（墓碑只管显示）。moves：被并做法的馆设置键段，交给 copyMachineKeysIn。
 */
export function planMergeEquipment(
  st: LibState,
  from: string,
  to: string,
  fromName: string,
  field: 'equipment' | 'attachment',
): { state: LibState; moves: [string, string][] } {
  const moves: [string, string][] = [];
  const point = <T extends Layer | ExerciseVariant>(x: T): T => (field === 'equipment' ? { ...x, equipment: to, tags: [to] } : { ...x, attachment: to });
  const state = mapLayers(st, (layer, defId) => {
    const gone: ExerciseVariant[] = [];
    let folded: string[] = [];
    let redirects: Record<string, string> = {};
    const live = layer.variants;
    let next = mapVariants(layer, (v, list) => {
      if (!same(v[field], from)) return v;
      if (v.name) return point(v);
      const twin = list.find(x => x !== v && !x.name && same(x[field], to));
      if (list === live && (twin || same(layer[field], to))) {
        gone.push(v);
        if (twin) redirects = { ...redirects, [v.id]: twin.id };
        else folded = [...folded, v.id];
        moves.push([`|${defId}|${v.id}`, `|${defId}|${twin?.id ?? ''}`]);
        return v;
      }
      const clash = same(layer[field], to) || !!twin;
      return { ...point(v), ...(clash ? { name: fromName } : {}) };
    });
    if (gone.length) {
      next = {
        ...next,
        variants: next.variants!.filter(v => !gone.includes(v)),
        ...(folded.length ? { foldedVariants: [...(layer.foldedVariants ?? []), ...folded] } : {}),
        ...(Object.keys(redirects).length ? { variantRedirects: { ...(layer.variantRedirects ?? {}), ...redirects } } : {}),
      };
    }
    return same(next[field], from) ? point(next) : next;
  });
  return { state, moves };
}

/** 删器材 / 配件之前：按它建的做法（无名）把它当时的名字落下来，不然删完做法就没名字了 */
export function planBakeEquipmentName(st: LibState, id: string, name: string, field: 'equipment' | 'attachment'): LibState {
  return mapLayers(st, layer => mapVariants(layer, v => (!v.name && same(v[field], id) ? { ...v, name } : v)));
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
 * 把叫这个名字的做法转成「按配件 attachment 建的」：名字清空（以后跟配件名走）、配件指过去。
 * 器材和阻力一概不动：配件不改变重量从哪来。只动 uses 里列的那几条。
 */
export function planVariantsToAttachment(st: LibState, uses: NamedVariantUse['uses'], attachment: string): LibState {
  const hit = (defId: string, v: ExerciseVariant) => uses.some(u => u.defId === defId && u.variantId === v.id);
  return mapLayers(st, (layer, defId) =>
    layer.variants?.some(v => hit(defId, v))
      ? { ...layer, variants: layer.variants.map(v => (hit(defId, v) ? { ...v, name: '', attachment } : v)) }
      : layer,
  );
}

/**
 * 把一件自建器材转成配件（早先把曲杆这类建成了和龙门架平级的器材）：host＝它其实挂在哪件器材上。
 * 动作上的器材是它 → 器材改成 host、配件写它；做法上的器材是它 → 配件写它，器材和动作（转完的）一样就清掉跟动作走，
 * 不一样写 host。阻力按 host 重新取（attrsPatch：锁定的器材不存）。墓碑一样改；无名的做法名字跟配件走，还是这个名字。
 * exerciseEquip：这个动作转之前生效的器材（内置动作覆盖层没写器材时要它）。馆里按它存的台由调用方用 mergeEquipmentRigs 并到 host。
 */
export function planEquipmentToAttachment(st: LibState, id: string, host: string, exerciseEquip: (defId: string) => string): LibState {
  return mapLayers(st, (layer, defId) => {
    const before = layer.equipment ?? exerciseEquip(defId);
    const exAfter = same(before, id) ? host : before;
    const next = mapVariants(layer, v => {
      if (!same(v.equipment, id)) return v;
      const { equipment: _e, resistance: _r, tags: _t, ...rest } = v;
      return same(exAfter, host) ? { ...rest, attachment: id } : { ...rest, ...attrsPatch(host, v.resistance), attachment: id };
    });
    return same(next.equipment, id) ? { ...next, ...attrsPatch(host, next.resistance), attachment: id } : next;
  });
}
