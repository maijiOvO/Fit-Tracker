/**
 * 器材库的整库改写（2026-12-07）：合并两件器材 / 配件、删之前把名字落到做法上、把做法名转成配件、把器材转成配件。
 * 都是纯函数：算出动作库的新状态（LibState），ExercisePrefsContext 一次写入（同 utils/exerciseMerge）。
 *
 * 「按器材 / 配件建的做法」＝ name 为空、带 equipment 或 attachment 的做法：名字读的时候取配件名、没有再取器材名
 * （context 的 withVariantNames，内置做法一直是这个写法），所以改名、合并时做法名自动跟着走。
 * 历史记录上的 variantName 是当时的快照，不改写。
 *
 * 器材管重量从哪来（取整、选台、馆档案只认它），配件只说明挂的是什么、可以不选（2026-12-08 用户定）。
 * 所以一个按它们建的做法是什么，要看「生效的器材 + 生效的配件」两样：只有一样相同不算同一个。
 */
import type { ExerciseDefinition, ExerciseVariant } from '../../types';
import { planFoldVariant, planFoldVariantInto, type LibState } from './exerciseMerge';
import { mergeOverride } from './exerciseOverride';
import type { LoadKind } from '../hooks/useLoadKind';
import { rigListKey, type Rig } from './loadable';
import { attrsPatch, effectiveResistance, variantAttrs, type EquipmentDefs, type Resistance } from './exerciseAttrs';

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

/** 摘掉旧的「负荷记法」开关（只有动作这一层有）；没有的保持原引用 */
function dropSignedLoad<T extends Layer | ExerciseVariant>(x: T): T {
  if (!('signedLoad' in x)) return x;
  const { signedLoad: _old, ...rest } = x;
  return rest as T;
}

type Field = 'equipment' | 'attachment';
type TagName = (id: string) => string;

/** 做法在列表上叫什么：自己的名字，没有就配件名、再没有器材名 */
export const variantShownName = (v: ExerciseVariant, tagName: TagName) => v.name || tagName(v.attachment || v.equipment || '');

/** 这个名字被占了就在后面加号 */
function freeName(name: string, taken: Set<string>): string {
  let out = name;
  for (let n = 2; taken.has(out); n++) out = `${name} ${n}`;
  return out;
}

/**
 * 把器材（field＝'equipment'）或配件（'attachment'）from 并入 to：动作和做法（含墓碑）上指着 from 的全改指 to，
 * 器材的旧版 APK 读的 tags 镜像一起改。器材并入时原来生效的阻力带到动作 / 做法自己身上（目标的默认阻力不同才写；
 * 目标是锁定阻力的器材就按它的）。按 from 建的做法（无名）名字跟着变成 to 的。
 * 改完之后器材、配件、阻力三样都和默认、或和另一个按 to 建的做法一样的，合成一个（并回默认 / 并进那个做法，
 * exerciseMerge.planFoldVariant / planFoldVariantInto）；动作本身是 from 时，早就按 to 建的那个也并回默认，两个方向结果一样。
 * 只有几样相同的各自保留；改指向后和别的做法撞名、或和默认只差阻力的落下 from 的名字。墓碑里撞上的同样落名（墓碑只管显示）。
 * defs：自建器材的定义（默认阻力要查它）。moves：被并做法的馆设置键段，交给 copyMachineKeysIn。
 */
export function planMergeEquipment(
  builtins: ExerciseDefinition[],
  st: LibState,
  from: string,
  to: string,
  field: Field,
  tagName: TagName,
  defs: EquipmentDefs,
): { state: LibState; moves: [string, string][] } {
  const equipOf = (v: ExerciseVariant, d: ExerciseDefinition) => variantAttrs(v)?.equipment || d.equipment || '';
  const attachOf = (v: ExerciseVariant, d: ExerciseDefinition) => v.attachment ?? d.attachment ?? '';
  /** 并完之后的阻力：器材并入时，原来的阻力带到目标上（目标装得下就保留，装不下按目标自己的） */
  const resAfter = (equipment: string, resistance: Resistance | undefined) =>
    field === 'equipment' && same(equipment, from)
      ? effectiveResistance(to, effectiveResistance(from, resistance, defs), defs)
      : effectiveResistance(equipment, resistance, defs);
  /** 做法（undefined＝动作自己）并完之后的阻力 */
  const resOf = (v: ExerciseVariant | undefined, d: ExerciseDefinition) => {
    const own = variantAttrs(v);
    return own ? resAfter(own.equipment, own.resistance) : resAfter(d.equipment || '', d.resistance);
  };
  /** 另一维的生效值（并器材时是配件，并配件时是器材） */
  const other = (v: ExerciseVariant, d: ExerciseDefinition) => (field === 'equipment' ? attachOf(v, d) : equipOf(v, d)).toLowerCase();
  const otherOfDefault = (d: ExerciseDefinition) => ((field === 'equipment' ? d.attachment : d.equipment) ?? '').toLowerCase();
  /** 和默认 / 另一个做法比：另一维加并完之后的阻力也都一样才算同一个 */
  const shape = (v: ExerciseVariant, d: ExerciseDefinition) => `${other(v, d)}|${resOf(v, d)}`;
  const shapeOfDefault = (d: ExerciseDefinition) => `${otherOfDefault(d)}|${resOf(undefined, d)}`;

  // 按改之前的样子定下谁并进谁（into ''＝默认），再记下哪些做法的显示名会跟着变
  const folds: { defId: string; variantId: string; into: string }[] = [];
  const renamed: { defId: string; variantId: string; apart: boolean }[] = [];
  /** 动作自己（合并后）要带的阻力：动作本身用 from 的才有 */
  const exResistance = new Map<string, Resistance | undefined>();
  for (const raw of [...builtins, ...st.customs]) {
    const d = mergeOverride(raw, st.overrides[raw.id]);
    const wasFrom = same(d[field], from);
    if (wasFrom) exResistance.set(raw.id, d.resistance);
    for (const v of d.variants ?? []) {
      const isFrom = same(v[field], from);
      if (v.name || !(isFrom || (wasFrom && same(v[field], to)))) continue;
      const withDefault = wasFrom || same(d[field], to);
      if (withDefault && shape(v, d) === shapeOfDefault(d)) {
        folds.push({ defId: raw.id, variantId: v.id, into: '' });
        continue;
      }
      if (!isFrom) continue;
      const twin = d.variants!.find(x => !x.name && same(x[field], to) && shape(x, d) === shape(v, d));
      if (twin) folds.push({ defId: raw.id, variantId: v.id, into: twin.id });
      // 器材和配件都和默认一样、只有阻力不同而留下来的：落下原来的名字，不然列表上它和默认一个名字
      else if (variantShownName(v, tagName) === tagName(from)) renamed.push({ defId: raw.id, variantId: v.id, apart: withDefault && other(v, d) === otherOfDefault(d) });
    }
  }

  // 换了器材，旧的「负荷记法」开关作废，以后跟着阻力走（同 saveExerciseAttrs）
  const point = <T extends Layer | ExerciseVariant>(x: T, resistance: Resistance | undefined): T => {
    if (field !== 'equipment') return { ...x, attachment: to };
    const keep = effectiveResistance(to, effectiveResistance(from, resistance, defs), defs);
    return { ...dropSignedLoad(x), equipment: to, tags: [to], ...(keep !== effectiveResistance(to, x.resistance, defs) ? { resistance: keep } : {}) };
  };
  let state = mapLayers(st, (layer, defId) => {
    const next = mapVariants(layer, (v, list) => {
      if (!same(v[field], from)) return v;
      const buried = !v.name && list === layer.deletedVariants && (same(layer[field], to) || list.some(x => x !== v && !x.name && same(x[field], to)));
      return { ...point(v, v.resistance), ...(buried ? { name: tagName(from) } : {}) };
    });
    return same(next[field], from) ? point(next, exResistance.has(defId) ? exResistance.get(defId) : next.resistance) : next;
  });

  const moves: [string, string][] = [];
  for (const { defId, variantId, into } of folds) {
    const next = into ? planFoldVariantInto(builtins, state, defId, variantId, into) : planFoldVariant(builtins, state, defId, variantId, '');
    if (!next) continue;
    state = next;
    moves.push([`|${defId}|${variantId}`, `|${defId}|${into}`]);
  }

  // 改指向后跟别的做法撞名（带配件的和带器材的同名、起过同样的名字），或和默认只差阻力：落下原来的名字区分
  for (const { defId, variantId, apart } of renamed) {
    const raw = builtins.find(d => d.id === defId) ?? state.customs.find(d => d.id === defId)!;
    const list = mergeOverride(raw, state.overrides[defId]).variants ?? [];
    const v = list.find(x => x.id === variantId)!;
    const taken = new Set(list.filter(x => x !== v).map(x => variantShownName(x, tagName)));
    if (!apart && !taken.has(variantShownName(v, tagName))) continue;
    const name = freeName(tagName(from), taken);
    state = mapLayers(state, (layer, id) => (id === defId ? mapVariants(layer, x => (x.id === variantId ? { ...x, name } : x)) : layer));
  }
  return { state, moves };
}

/**
 * 删器材 / 配件之前：名字取自它的做法（无名）把显示名落下来，不然删完就没名字了。带着还在的配件的做法名字取自配件，
 * 删器材不影响它。落下的名字在这个动作里已经有了就加号。
 */
export function planBakeEquipmentName(st: LibState, id: string, field: Field, tagName: TagName): LibState {
  const bakes = (v: ExerciseVariant) => !v.name && same(v[field], id) && !(field === 'equipment' && !!v.attachment && !!tagName(v.attachment));
  return mapLayers(st, layer => {
    const taken = new Set((layer.variants ?? []).filter(v => !bakes(v)).map(v => variantShownName(v, tagName)));
    return mapVariants(layer, (v, list) => {
      if (!bakes(v)) return v;
      if (list !== layer.variants) return { ...v, name: tagName(id) };
      const name = freeName(tagName(id), taken);
      taken.add(name);
      return { ...v, name };
    });
  });
}

/** 能存成「台」的几种阻力和它们的画法（配重片的形式全馆一份，不在这里） */
const RIG_KINDS: [Resistance, LoadKind][] = [
  ['fixedBar', 'fixed'],
  ['dumbbell', 'pair'],
  ['kettlebell', 'bell'],
];

/**
 * 馆里按器材存的那几台（gymRigs 键「馆|器材」「馆|器材~画法」）跟着并到 to：新键按台所属的画法用 rigListKey 算
 * （固定器械上挂哑铃 / 壶铃 / 固定杠铃的存在「馆|tagMachine~画法」，直接拼「馆|tagMachine」会被当成旧的配重片键折进配重片）；
 * id 相同的不重复收。used：用着 from 的动作 / 做法生效的阻力加 from 自己的默认，台属于哪种画法看它。
 * 用的是配重片的（11-18 前的旧配重片键）照旧并到「馆|to」。目标装不下用到的画法（阻力是锁定的别的）、
 * 或认不出是哪种台的（现在按挂片 / 不计重用着）留在原键：器材没了就不再列，撤销能放回。
 */
export function mergeEquipmentRigs(gymRigs: Record<string, Rig[]>, from: string, to: string, used: Resistance[], defs: EquipmentDefs): Record<string, Rig[]> {
  const fits = (r: Resistance) => effectiveResistance(to, r, defs) === r;
  const kindsUsed = RIG_KINDS.filter(([r]) => used.includes(r));
  const out: Record<string, Rig[]> = {};
  const moved: [string, Rig[]][] = [];
  for (const [key, list] of Object.entries(gymRigs)) {
    const i = key.indexOf('|');
    const [eq, kind] = key.slice(i + 1).split('~');
    if (i < 0 || !same(eq, from)) {
      out[key] = list;
      continue;
    }
    const gym = key.slice(0, i);
    const kinds = (kind === undefined ? kindsUsed : RIG_KINDS.filter(([, k]) => k === kind)).filter(([r]) => fits(r)).map(([, k]) => k);
    if (kind === undefined && !kindsUsed.length && used.includes('stack')) moved.push([`${gym}|${to}`, list]);
    else if (!kinds.length) out[key] = list;
    else for (const k of kinds) moved.push([rigListKey(gym, { kind: k, equipment: to }) ?? key, list]);
  }
  for (const [key, list] of moved) {
    const have = out[key] ?? [];
    out[key] = [...have, ...list.filter(r => !have.some(h => h.id === r.id))];
  }
  return out;
}

/** 用着这件器材的动作 / 做法生效的阻力（去重）。defs：已合并覆盖层的动作 */
export function resistancesUsing(defs: ExerciseDefinition[], id: string, tags: EquipmentDefs): Resistance[] {
  const out = new Set<Resistance>();
  for (const d of defs) {
    if (same(d.equipment, id)) out.add(effectiveResistance(id, d.resistance, tags));
    for (const v of d.variants ?? []) {
      const own = variantAttrs(v);
      if (own && same(own.equipment, id)) out.add(effectiveResistance(id, own.resistance, tags));
    }
  }
  return [...out];
}

/** 删 / 并入一个标签会牵连多少：用它的动作数、做法数（做法自己写了它的，器材看 variant.equipment、配件看 variant.attachment）、各馆按它存的台数 */
export interface TagImpact {
  exercises: number;
  variants: number;
  rigs: number;
}

/** defs：在用的动作（已合并覆盖层、没隐藏、没并走）；gymRigs 只对器材算 */
export function tagImpact(
  defs: ExerciseDefinition[],
  gymRigs: Record<string, Rig[]>,
  id: string,
  category: 'bodyPart' | 'region' | 'equipment' | 'attachment',
): TagImpact {
  const ownOf = (d: ExerciseDefinition) => ({ bodyPart: d.bodyPart, region: d.region, equipment: d.equipment, attachment: d.attachment })[category];
  const ofVariant = (v: ExerciseVariant) => (category === 'equipment' ? variantAttrs(v)?.equipment : category === 'attachment' ? v.attachment : undefined);
  let rigs = 0;
  if (category === 'equipment') {
    for (const [key, list] of Object.entries(gymRigs)) {
      const rest = key.slice(key.indexOf('|') + 1);
      if (key.includes('|') && !rest.includes('|') && same(rest.split('~')[0], id)) rigs += list.length;
    }
  }
  return {
    exercises: defs.filter(d => same(ownOf(d), id)).length,
    variants: defs.reduce((n, d) => n + (d.variants ?? []).filter(v => same(ofVariant(v), id)).length, 0),
    rigs,
  };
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
 * 动作上的器材是它 → 器材改成 host、配件写它；做法上的器材是它 → 配件写它，器材和阻力都和动作（转完的）一样就清掉跟动作走，
 * 不一样写 host。阻力：它原来生效的带到 host 上（attrsPatch：host 是锁定阻力的器材就不存，按 host 自己的）。
 * 墓碑一样改；无名的做法名字跟配件走，还是这个名字。
 * exerciseOf：这个动作转之前（合并覆盖层后）的器材和阻力（内置动作覆盖层没写器材时要它）。
 * 馆里按它存的台由调用方用 mergeEquipmentRigs 并到 host。
 */
export function planEquipmentToAttachment(
  st: LibState,
  id: string,
  host: string,
  exerciseOf: (defId: string) => { equipment: string; resistance?: Resistance },
  defs: EquipmentDefs,
): LibState {
  const carried = (r: Resistance | undefined) => effectiveResistance(id, r, defs);
  return mapLayers(st, (layer, defId) => {
    const ex = exerciseOf(defId);
    const before = layer.equipment ?? ex.equipment;
    const exAfter = same(before, id) ? host : before;
    const exResistance = same(before, id) ? effectiveResistance(host, carried(ex.resistance), defs) : effectiveResistance(before, ex.resistance, defs);
    const next = mapVariants(layer, v => {
      if (!same(v.equipment, id)) return v;
      const { equipment: _e, resistance: _r, tags: _t, ...rest } = v;
      const keepsExercise = same(exAfter, host) && effectiveResistance(host, carried(v.resistance), defs) === exResistance;
      return keepsExercise ? { ...rest, attachment: id } : { ...rest, ...attrsPatch(host, carried(v.resistance)), attachment: id };
    });
    return same(next.equipment, id) ? { ...dropSignedLoad(next), ...attrsPatch(host, carried(ex.resistance)), attachment: id } : next;
  });
}
