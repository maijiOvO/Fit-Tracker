/**
 * 并入、拆回、删做法、新建做法：先用纯函数算出动作库的新状态（customExercises + exerciseOverrides），
 * ExercisePrefsContext 一次写入（审查第 17 批）。原来 unmergeExercise 拿闭包里的旧 variantAliases 整字段覆盖，
 * 同一次手势里连调两次，第一个来源的名字又被写回去；删做法也只从 variants 里删一条，不管指向它的别名和并入来源。
 *
 * 写法规矩和 context 原来的 writeDefField 一样：自建动作写定义本身，内置动作写覆盖层。
 */
import type { ExerciseDefinition, ExerciseVariant } from '../../types';
import { mergeOverride } from './exerciseOverride';
import { attrsPatch, regionList, regionsPatch, type Resistance } from './exerciseAttrs';
import { ownValue } from './nameIndex';

export interface LibState {
  customs: ExerciseDefinition[];
  overrides: Record<string, Partial<ExerciseDefinition>>;
}

/** 并入时写进目标 variantAliases 的名字（已合并覆盖层的 source）；拆回时按同一份删 */
export function mergeNamesOf(s: ExerciseDefinition): string[] {
  return [s.name.cn, s.name.en, ...(s.aliases ?? []), ...Object.keys(s.variantAliases ?? {})]
    .map(n => (n || '').trim())
    .filter(Boolean);
}

function rawDef(builtins: ExerciseDefinition[], st: LibState, id: string): ExerciseDefinition | undefined {
  return builtins.find(d => d.id === id) ?? st.customs.find(d => d.id === id);
}

function mergedDef(builtins: ExerciseDefinition[], st: LibState, id: string): ExerciseDefinition | undefined {
  const d = rawDef(builtins, st, id);
  return d && mergeOverride(d, st.overrides[id]);
}

/** 写一个动作的字段：自建动作写定义本身，内置动作写覆盖层 */
export function writeDef(st: LibState, id: string, patch: Partial<ExerciseDefinition>): LibState {
  if (st.customs.some(c => c.id === id)) {
    return { ...st, customs: st.customs.map(c => (c.id === id ? { ...c, ...patch } : c)) };
  }
  return { ...st, overrides: { ...st.overrides, [id]: { ...(st.overrides[id] || {}), ...patch } } };
}

/**
 * 写一个动作的做法表。内置做法不在新表里 = 用户删掉了，记进 removedVariants（读时合并就不再补回）；
 * 用户自己的做法删掉时整条（id、名字、器材、细分）进墓碑 deletedVariants，同名新建时接回旧 id（审查 gap-6#7）。
 * 墓碑里已经回到表上的那条随手摘掉。
 */
export function withVariantsIn(
  builtins: ExerciseDefinition[],
  st: LibState,
  defId: string,
  next: ExerciseVariant[],
): LibState {
  const def = rawDef(builtins, st, defId);
  if (!def) return st;
  const isCustom = st.customs.some(c => c.id === defId);
  const before = mergeOverride(def, st.overrides[defId]);
  const builtinIds = isCustom ? [] : (def.variants ?? []).map(v => v.id);
  const dropped = (before.variants ?? []).filter(v => !next.some(n => n.id === v.id) && !builtinIds.includes(v.id));
  const deletedVariants = [...(before.deletedVariants ?? []).filter(v => !next.some(n => n.id === v.id) && !dropped.some(d => d.id === v.id)), ...dropped];
  const tomb = deletedVariants.length ? { deletedVariants } : { deletedVariants: undefined };
  if (isCustom) {
    return { ...st, customs: st.customs.map(c => (c.id === defId ? stripUndef({ ...c, variants: next, ...tomb }) : c)) };
  }
  const removed = builtinIds.filter(id => !next.some(v => v.id === id));
  const cur: Partial<ExerciseDefinition> = { ...(st.overrides[defId] || {}), variants: next, ...tomb };
  if (removed.length) cur.removedVariants = removed;
  else delete cur.removedVariants;
  return { ...st, overrides: { ...st.overrides, [defId]: stripUndef(cur) } };
}

function stripUndef<T extends object>(o: T): T {
  const out = { ...o } as Record<string, unknown>;
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out as T;
}

/**
 * 新建做法：名字撞上墓碑里的做法就接回它（同名不止一条取最后删的那条），带回器材和细分；
 * 撞上被删的内置做法就把它放回表上（removedVariants 由 withVariantsIn 重算）。都没有才用 newId。
 * builtinRemoved：这个动作被删掉的内置做法，name 已补成当前语言的器材名。
 */
export function planAddVariant(
  own: ExerciseVariant[],
  tombstones: ExerciseVariant[] | undefined,
  builtinRemoved: ExerciseVariant[],
  name: string,
  newId: string,
): { list: ExerciseVariant[]; tombstones: ExerciseVariant[]; id: string } {
  const tomb = [...(tombstones ?? [])];
  for (let i = tomb.length - 1; i >= 0; i--) {
    if (tomb[i].name !== name) continue;
    const [back] = tomb.splice(i, 1);
    return { list: [...own, back], tombstones: tomb, id: back.id };
  }
  const builtin = builtinRemoved.find(v => v.name === name);
  if (builtin) return { list: [...own, { ...builtin, name: '' }], tombstones: tomb, id: builtin.id };
  return { list: [...own, { id: newId, name }], tombstones: tomb, id: newId };
}

/** 改名改成墓碑里的名字：拒绝（要接回旧记录就新建同名做法；改过去会和墓碑里那条分成两个同名的） */
export function variantRenameBlocked(tombstones: ExerciseVariant[] | undefined, name: string): boolean {
  return !!tombstones?.some(v => v.name === name);
}

/** 拆回若干个并入的动作：一次算完，目标的 variantAliases 去掉它们全部的名字 */
export function planUnmerge(builtins: ExerciseDefinition[], st: LibState, sourceIds: string[]): LibState {
  let out = st;
  for (const sid of sourceIds) {
    const tgtId = out.overrides[sid]?.mergedInto;
    const s = mergedDef(builtins, out, sid);
    const t = tgtId ? mergedDef(builtins, out, tgtId) : undefined;
    if (!s || !t || !tgtId) continue;
    const aliases = { ...(t.variantAliases ?? {}) };
    for (const n of mergeNamesOf(s)) delete aliases[n];
    out = writeDef(out, tgtId, { variantAliases: aliases });
    const { mergedInto: _m, hidden: _h, ...rest } = out.overrides[sid] || {};
    out = { ...out, overrides: { ...out.overrides, [sid]: rest } };
  }
  return out;
}

/** 并进 target 的这个做法的旧动作（只看直接并进来的一层） */
export function mergedSourcesIn(builtins: ExerciseDefinition[], st: LibState, targetId: string, variantId: string): string[] {
  const t = mergedDef(builtins, st, targetId);
  if (!t) return [];
  const aliases = t.variantAliases ?? {};
  return [...builtins, ...st.customs]
    .filter(d => st.overrides[d.id]?.mergedInto === targetId)
    .filter(d => mergeNamesOf(mergeOverride(d, st.overrides[d.id])).some(n => aliases[n] === variantId))
    .map(d => d.id);
}

/**
 * 删做法（审查 C29）：并入生成的做法先把并进来的旧动作全部拆回，再删 —— 不然靠别名认做法的旧记录
 * 不带 variantName，「删做法后按记录里的名字单独显示」对它们不起作用，整批并进目标的「标准」。
 * 返回拆回了哪几个（toast 用）。
 */
export function planRemoveVariant(
  builtins: ExerciseDefinition[],
  st: LibState,
  targetId: string,
  variantId: string,
): { state: LibState; unmerged: string[] } {
  const unmerged = mergedSourcesIn(builtins, st, targetId, variantId);
  const after = planUnmerge(builtins, st, unmerged);
  const t = mergedDef(builtins, after, targetId);
  if (!t) return { state: st, unmerged: [] };
  const raw = mergeOverride(rawDef(builtins, after, targetId)!, after.overrides[targetId]).variants ?? [];
  return { state: withVariantsIn(builtins, after, targetId, raw.filter(v => v.id !== variantId)), unmerged };
}

/**
 * 做法并回默认：做法从表上拿掉、不留墓碑（同名再建是新做法，不接回这个 id），id 记进 foldedVariants，
 * 之后带这个 id 的记录读成默认做法（liftIdentity.variantIdIn）。默认还没起名就用这个做法的名字。
 * name：做法的显示名（内置做法的名字是读时补的器材名，由调用方给）。表上没有这个做法返回 null。
 * 并入生成的做法不走这里（调用方先拦：它的旧记录靠别名认，要先拆回）。
 */
export function planFoldVariant(
  builtins: ExerciseDefinition[],
  st: LibState,
  targetId: string,
  variantId: string,
  name: string,
): LibState | null {
  const t = mergedDef(builtins, st, targetId);
  if (!t || !(t.variants ?? []).some(v => v.id === variantId)) return null;
  const out = withVariantsIn(builtins, st, targetId, (t.variants ?? []).filter(v => v.id !== variantId));
  const tomb = (mergedDef(builtins, out, targetId)!.deletedVariants ?? []).filter(v => v.id !== variantId);
  return writeDef(out, targetId, {
    deletedVariants: tomb,
    foldedVariants: [...new Set([...(t.foldedVariants ?? []), variantId])],
    ...(t.standardName || !name ? {} : { standardName: name }),
  });
}

/**
 * 做法并进同一个动作的另一个做法（同一根杆子起了两个名字，2026-12-08）：from 从表上拿掉、不进墓碑，
 * redirects[from] = into，之后带 from 的记录按 into 认（liftIdentity.foldedIdIn），历史记录不改写。
 * 早先并进 from 的也改指 into（读时本来会沿链走，写平免得链越拉越长）。into 的名字、细分、器材不动。
 * 两个是同一个、或有一个不在表上 → null。并入生成的 from 不走这里（同 planFoldVariant，调用方先拦）。
 */
export function planFoldVariantInto(
  builtins: ExerciseDefinition[],
  st: LibState,
  targetId: string,
  fromId: string,
  intoId: string,
): LibState | null {
  const t = mergedDef(builtins, st, targetId);
  const list = t?.variants ?? [];
  if (!t || fromId === intoId || !list.some(v => v.id === fromId) || !list.some(v => v.id === intoId)) return null;
  const out = withVariantsIn(builtins, st, targetId, list.filter(v => v.id !== fromId));
  const tomb = (mergedDef(builtins, out, targetId)!.deletedVariants ?? []).filter(v => v.id !== fromId);
  const flat = Object.fromEntries(Object.entries(t.variantRedirects ?? {}).map(([k, v]) => [k, v === fromId ? intoId : v]));
  return writeDef(out, targetId, { deletedVariants: tomb, variantRedirects: { ...flat, [fromId]: intoId } });
}

/**
 * 跨动作按做法名改名（器材库「做法名」，2026-12-08）：uses 里的做法都改叫 to。
 * 某个动作里已经有叫 to 的做法 → 在这个动作里两个合成一个（planFoldVariantInto），不留两个同名的；
 * 默认做法就叫 to → 并回默认。被并的是并入生成的（旧记录靠别名认、还要能拆回）就反过来：把另一个并进它、它改名。
 * 两个都是并入生成的：这个动作跳过，记进 skipped。
 * named：补好名字的做法表（内置做法、按器材 / 配件建的做法，名字是读时补的）。
 * moves：要把馆设置复制过去的键段（同 planMerge），调用方交给 copyMachineKeysIn。
 */
export function planRenameVariantsNamed(
  builtins: ExerciseDefinition[],
  st: LibState,
  uses: { defId: string; variantId: string }[],
  to: string,
  named: (list: ExerciseVariant[] | undefined) => ExerciseVariant[],
): { state: LibState; moves: [string, string][]; merged: number; skipped: string[] } {
  let cur = st;
  const moves: [string, string][] = [];
  let merged = 0;
  const skipped: string[] = [];
  const rename = (defId: string, vid: string) => {
    const t = mergedDef(builtins, cur, defId)!;
    cur = withVariantsIn(builtins, cur, defId, (t.variants ?? []).map(v => (v.id === vid ? { ...v, name: to } : v)));
  };
  for (const { defId, variantId } of uses) {
    const t = mergedDef(builtins, cur, defId);
    if (!t || !(t.variants ?? []).some(v => v.id === variantId)) continue;
    const hit = named(t.variants).find(v => v.id !== variantId && v.name === to);
    const isMergeMade = (vid: string) => mergedSourcesIn(builtins, cur, defId, vid).length > 0;
    if (!hit && t.standardName !== to) {
      rename(defId, variantId);
      continue;
    }
    if (!hit) {
      if (isMergeMade(variantId)) {
        skipped.push(defId);
        continue;
      }
      cur = planFoldVariant(builtins, cur, defId, variantId, to) ?? cur;
      moves.push([`|${defId}|${variantId}`, `|${defId}|`]);
    } else if (!isMergeMade(variantId)) {
      cur = planFoldVariantInto(builtins, cur, defId, variantId, hit.id) ?? cur;
      moves.push([`|${defId}|${variantId}`, `|${defId}|${hit.id}`]);
    } else if (!isMergeMade(hit.id)) {
      cur = planFoldVariantInto(builtins, cur, defId, hit.id, variantId) ?? cur;
      rename(defId, variantId);
      moves.push([`|${defId}|${hit.id}`, `|${defId}|${variantId}`]);
    } else {
      skipped.push(defId);
      continue;
    }
    merged++;
  }
  return { state: cur, moves, merged, skipped };
}

/**
 * 并入（2.5 整理用）：source 变成 target 的一个做法（带着 source 的细分和器材），source 从动作库消失。
 * 做法名：source 的名字去掉 target 的名字（「窄距高位下拉」并进「高位下拉」→「窄距」），去完是空的就用全名；
 * 跟 target 现有的做法重名就直接认那个做法，墓碑里有同名的就接回它。
 * moves：馆设置要复制的键段（「|源 id|做法」→「|目标 id|做法」），和 liftIdentity.variantIdIn 的命名空间同一规则。
 */
export function planMerge(
  builtins: ExerciseDefinition[],
  st: LibState,
  sourceId: string,
  targetId: string,
  o: { lang: 'cn' | 'en'; named: (list: ExerciseVariant[] | undefined) => ExerciseVariant[]; newId: string },
): { state: LibState; moves: [string, string][]; srcName: string; tgtName: string; variantName: string } | null {
  if (sourceId === targetId) return null;
  const s = mergedDef(builtins, st, sourceId);
  const t = mergedDef(builtins, st, targetId);
  if (!s || !t) return null;
  const srcName = s.name[o.lang] || s.name.cn;
  const tgtName = t.name[o.lang] || t.name.cn;
  const stripped = srcName.split(tgtName).join('').replace(/^[\s·()（）-]+|[\s·()（）-]+$/g, '');
  const vName = stripped || srcName;
  const live = o.named(t.variants).find(v => v.name === vName);
  const buried = live ? undefined : [...(t.deletedVariants ?? [])].reverse().find(v => v.name === vName);
  const existing = live ?? buried;
  const vid = existing?.id ?? o.newId;
  const sameRegionPart = (s.bodyPart || '').toLowerCase() === (t.bodyPart || '').toLowerCase();
  // s / t 是叠过覆盖层的（mergeOverride 已把旧 tags 换成 equipment）。同器材不同阻力（挂片器械并进配重片器械）
  // 也得写在做法上，不然并进来的历史按目标的阻力画
  const ownAttrs = !!s.equipment && (s.equipment !== t.equipment || (s.resistance ?? '') !== (t.resistance ?? ''));
  const variant: ExerciseVariant = existing ?? stripUndef({
    id: vid,
    name: vName,
    ...(sameRegionPart && s.region
      ? regionList(s).length > 1 ? regionsPatch(regionList(s)) : { region: s.region }
      : {}),
    // 器材：source 的跟 target 一样就跟动作走，不一样才写在做法上
    ...(ownAttrs ? attrsPatch(s.equipment!, s.resistance) : {}),
  });
  // source 认得的全部名字（含曾用名、它自己并进来的旧名）都指向这个做法
  const aliases = { ...(t.variantAliases ?? {}), ...Object.fromEntries(mergeNamesOf(s).map(n => [n, vid])) };
  const rawT = mergeOverride(rawDef(builtins, st, targetId)!, st.overrides[targetId]).variants ?? [];
  let out = live ? st : withVariantsIn(builtins, st, targetId, [...rawT, variant]);
  out = writeDef(out, targetId, { variantAliases: aliases });
  out = { ...out, overrides: { ...out.overrides, [sourceId]: { ...(out.overrides[sourceId] || {}), mergedInto: targetId, hidden: true } } };
  const known = new Set([...(t.variants ?? []), variant].map(v => v.id));
  const moves: [string, string][] = [
    [`|${sourceId}|`, `|${targetId}|${vid}`],
    ...(s.variants ?? []).map((v): [string, string] => [
      `|${sourceId}|${v.id}`,
      known.has(v.id) ? `|${targetId}|${v.id}` : `|${targetId}|${vid}/${v.id}`,
    ]),
  ];
  return { state: out, moves, srcName, tgtName, variantName: variant.name };
}

/**
 * 已经成了孤儿的并入（审查 C29 的存量）：mergedInto 还在，可目标上它的名字指向的做法已经没了
 * （这批之前删并入做法不先拆回）。「已删除」托盘列出它们，恢复就走拆回。
 */
export function orphanMergesIn(builtins: ExerciseDefinition[], st: LibState): string[] {
  return [...builtins, ...st.customs]
    .filter(d => {
      const tgtId = st.overrides[d.id]?.mergedInto;
      const t = tgtId ? mergedDef(builtins, st, tgtId) : undefined;
      if (!t) return false;
      const ids = new Set((t.variants ?? []).map(v => v.id));
      const vid = mergeNamesOf(mergeOverride(d, st.overrides[d.id])).map(n => ownValue(t.variantAliases, n)).find(Boolean);
      return !vid || !ids.has(vid);
    })
    .map(d => d.id);
}

export type VariantNameStatus = { kind: 'ok' } | { kind: 'taken' } | { kind: 'deleted'; id: string } | { kind: 'label'; label: string };

/** 一个动作里这个做法名能不能用。variants / deleted 是补好名字的做法表和墓碑 */
export function variantNameStatus(o: {
  name: string;
  variants: ExerciseVariant[];
  deleted: ExerciseVariant[];
  standardName?: string;
  exceptId?: string;
  lang: 'cn' | 'en';
}): VariantNameStatus {
  const n = o.name.trim();
  const std = o.lang === 'cn' ? '默认' : 'Default';
  if (n === std || n === o.standardName || o.variants.some(v => v.id !== o.exceptId && v.name === n)) return { kind: 'taken' };
  const gone = o.deleted.filter(v => v.name === n).pop();
  return gone ? { kind: 'deleted', id: gone.id } : { kind: 'ok' };
}

/** 按器材（或配件）建一条无名做法：同一件建过又删了就接回旧 id */
export function planGearVariant(o: {
  list: ExerciseVariant[];
  tombstones: ExerciseVariant[];
  gear: { attachment: string } | { equipment: string; resistance?: Resistance };
  name: string;
  newId: string;
}): { list: ExerciseVariant[]; id: string } {
  const { gear } = o;
  const same =
    'attachment' in gear
      ? (v: ExerciseVariant) => !v.name && v.attachment === gear.attachment
      : (v: ExerciseVariant) => !v.name && (v.equipment ?? '').toLowerCase() === gear.equipment.toLowerCase();
  const fresh: ExerciseVariant =
    'attachment' in gear
      ? { id: o.newId, name: '', attachment: gear.attachment }
      : { id: o.newId, name: '', ...attrsPatch(gear.equipment, gear.resistance) };
  const v = o.tombstones.filter(same).pop() ?? fresh;
  return { list: [...o.list, v], id: v.id };
}
