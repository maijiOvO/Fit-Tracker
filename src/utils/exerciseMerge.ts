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
import { foldedIdIn } from './liftIdentity';
import { normalizeName, ownValue } from './nameIndex';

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

/** 名字算不算同一个（动作、做法、器材、配件、细分同一口径：不分大小写和空格） */
export const sameName = (a: string, b: string): boolean => normalizeName(a) === normalizeName(b);

/** 默认做法没起名时叫的两个词：两种语言都占着 */
export const isStandardWord = (name: string): boolean => sameName(name, '默认') || sameName(name, 'Default');

/**
 * 不在表上、历史记录还按名字认的做法：墓碑，加上被删掉的内置做法。
 * 并回默认 / 并进别的做法的不算（它们的记录已经归到那边了）。
 */
export function goneVariantsOf(builtins: ExerciseDefinition[], t: ExerciseDefinition): ExerciseVariant[] {
  const removed = (builtins.find(d => d.id === t.id)?.variants ?? []).filter(
    v => !(t.variants ?? []).some(x => x.id === v.id) && !t.foldedVariants?.includes(v.id) && !t.variantRedirects?.[v.id],
  );
  return [...removed, ...(t.deletedVariants ?? [])];
}

/**
 * 新建做法：名字撞上删掉的（gone＝goneVariantsOf）就原样接回它，同名不止一条取最后删的那条；都没有才用 newId。
 * 内置做法接回来名字仍是空的，跟着器材走。named：补好名字（比名字用）。
 */
export function planAddVariant(
  own: ExerciseVariant[],
  gone: ExerciseVariant[],
  named: (list: ExerciseVariant[]) => ExerciseVariant[],
  name: string,
  newId: string,
): { list: ExerciseVariant[]; id: string } {
  const back = gone[named(gone).map(v => sameName(v.name, name)).lastIndexOf(true)] ?? { id: newId, name };
  return { list: [...own, back], id: back.id };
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
  return { state: withVariantsIn(builtins, after, targetId, (t.variants ?? []).filter(v => v.id !== variantId)), unmerged };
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
 * to 是默认做法的名字（起过的，或「默认 / Default」）→ 并回默认。删掉的做法叫 to、或「动作名（to）」撞了别的动作 → 这个动作不动，记进 blocked。
 * 被并的是并入生成的（旧记录靠别名认、还要能拆回）就反过来：把另一个并进它、它改名。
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
  labelTaken?: (defId: string, name: string) => string | undefined,
): { state: LibState; moves: [string, string][]; merged: number; skipped: string[]; blocked: string[] } {
  const blocked: string[] = [];
  const toStandard = isStandardWord(to);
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
    const hit = toStandard ? undefined : named(t.variants).find(v => v.id !== variantId && sameName(v.name, to));
    const isMergeMade = (vid: string) => mergedSourcesIn(builtins, cur, defId, vid).length > 0;
    if (!hit && !toStandard && !(t.standardName && sameName(t.standardName, to))) {
      const free = variantNameStatus({
        name: to,
        variants: [],
        deleted: named(goneVariantsOf(builtins, t)),
        labelTaken: labelTaken && (n => labelTaken(defId, n)),
      });
      if (free.kind === 'ok') rename(defId, variantId);
      else blocked.push(defId);
      continue;
    }
    if (!hit) {
      if (isMergeMade(variantId)) {
        skipped.push(defId);
        continue;
      }
      // 「默认」是没起名时的显示，不当名字存（存了切语言不跟着变）
      cur = planFoldVariant(builtins, cur, defId, variantId, toStandard ? '' : to) ?? cur;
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
  return { state: cur, moves, merged, skipped, blocked };
}

/**
 * 并入（2.5 整理用）：source 变成 target 的一个做法（带着 source 的细分和器材），source 从动作库消失。
 * 做法名：source 的名字去掉 target 的名字（「窄距高位下拉」并进「高位下拉」→「窄距」），去完是空的就用全名；
 * 跟 target 现有的做法重名就直接认那个做法，删掉的里有同名的就接回它；撞上默认做法的名字用 source 的全名（再撞就加号）——
 * 不能落到默认上：别名必须指到一个做法 id，指到默认就认不出是并入来的，也拆不回去。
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
  const variants = o.named(t.variants);
  const gone = goneVariantsOf(builtins, t);
  const statusOf = (name: string) => variantNameStatus({ name, variants, deleted: o.named(gone), standardName: t.standardName });
  const liveOf = (name: string) => variants.find(v => sameName(v.name, name));
  let vName = stripped || srcName;
  for (let i = 1; statusOf(vName).kind === 'taken' && !liveOf(vName); i++) vName = i === 1 ? srcName : `${srcName} ${i}`;
  const live = liveOf(vName);
  const status = statusOf(vName);
  const buried = status.kind === 'deleted' ? gone.find(v => v.id === status.id) : undefined;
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
  const known = new Set([...(t.variants ?? []), variant].map(v => v.id));
  /** source 自己的做法并过去之后的 id：和 liftIdentity.variantIdIn 拼的一致 */
  const nested = (id: string) => (known.has(id) ? id : `${vid}/${id}`);
  // source 自己的名字（含曾用名）指向这个做法；早先并进 source 的旧名带上它们在 source 里的那个做法，不然两个动作的历史混成一项
  const aliases = { ...(t.variantAliases ?? {}) };
  for (const [n, id] of Object.entries(s.variantAliases ?? {})) {
    const own = foldedIdIn(id, { folded: s.foldedVariants, redirects: s.variantRedirects });
    aliases[n] = own ? nested(own) : vid;
  }
  for (const n of mergeNamesOf({ ...s, variantAliases: undefined })) aliases[n] = vid;
  let out = live ? st : withVariantsIn(builtins, st, targetId, [...(t.variants ?? []), variant]);
  out = writeDef(out, targetId, { variantAliases: aliases });
  out = { ...out, overrides: { ...out.overrides, [sourceId]: { ...(out.overrides[sourceId] || {}), mergedInto: targetId, hidden: true } } };
  const moves: [string, string][] = [
    [`|${sourceId}|`, `|${targetId}|${vid}`],
    ...(s.variants ?? []).map((v): [string, string] => [`|${sourceId}|${v.id}`, `|${targetId}|${nested(v.id)}`]),
  ];
  return { state: out, moves, srcName, tgtName, variantName: o.named([variant])[0].name };
}

/**
 * 两个动作当成同一个时归并做法表（改名撞上删掉的、备份合并）：lose 的做法里和 keep 的同名的
 *（都没名字、按同一件器材 / 配件建的也算）记进 twins（lose 的 id → keep 的那条），其余在 add 里按原 id 接上。
 * keep 已经认得的 id（在表上、并掉过）两边都不出现。同名的听谁的设置由调用方定。
 */
export function pairVariants(keep: ExerciseDefinition, lose: ExerciseDefinition): { add: ExerciseVariant[]; twins: Record<string, string> } {
  const own = keep.variants ?? [];
  const gear = (v: ExerciseVariant) => `${v.attachment ?? ''}|${v.equipment ?? ''}|${v.resistance ?? ''}`.toLowerCase();
  const twinOf = (v: ExerciseVariant) =>
    own.find(o => (v.name ? sameName(o.name, v.name) : !o.name && gear(o) !== '||' && gear(o) === gear(v)));
  const add: ExerciseVariant[] = [];
  const twins: Record<string, string> = {};
  for (const v of lose.variants ?? []) {
    if (knowsVariant(keep, v.id)) continue;
    const twin = twinOf(v);
    if (twin) twins[v.id] = twin.id;
    else add.push(v);
  }
  return { add, twins };
}

/** 这个动作认得这个做法 id：在表上，或并掉过 */
export const knowsVariant = (d: ExerciseDefinition, id: string): boolean =>
  !!d.variants?.some(v => v.id === id) || !!d.foldedVariants?.includes(id) || !!ownValue(d.variantRedirects, id);

/**
 * 改名撞上已删除的动作（B44）：把正在改名的 source 并进那个已隐藏的 target，当成同一个动作，不出做法标签。
 * 身份留 target 的（id、内置英文名）：摘掉 hidden；source 标 mergedInto 并隐藏，它的全部名字进 target 的曾用名，
 * 历史记录一条不改，按名字解析到 target，没写做法的记录落在 target 的标准做法上。
 * 设置以 source 为准：器材 / 阻力 / 部位 / 细分 / 配件 / 负荷记法盖掉 target 删除前的；默认做法名、选的杠、热身用途 source 设过才盖。
 * source 的做法带去 target：和 target 同名的合成一个（id 留 target 的、器材听 source 的），其余 id 原样；
 * source 的并入别名、折叠记账一并带上。
 * moves：馆设置要复制的键段（「|源 id|…」→「|目标 id|…」）。target 没隐藏、或已并进别处时返回 null（不该走这条）。
 */
export function planAbsorb(
  builtins: ExerciseDefinition[],
  st: LibState,
  sourceId: string,
  targetId: string,
): { state: LibState; moves: [string, string][] } | null {
  if (sourceId === targetId) return null;
  const s = mergedDef(builtins, st, sourceId);
  const t = mergedDef(builtins, st, targetId);
  if (!s || !t || !t.hidden || t.mergedInto) return null;
  const tNames = [t.name.cn, t.name.en].map(n => normalizeName(n));
  const former = mergeNamesOf(s).filter(n => !tNames.includes(normalizeName(n)));
  const tIds = new Set((t.variants ?? []).map(v => v.id));
  const { add, twins } = pairVariants(t, s);
  const fromSource = new Map(Object.entries(twins).map(([sid, tid]) => [tid, s.variants!.find(v => v.id === sid)!]));
  const table = [...(t.variants ?? []).map(v => (fromSource.has(v.id) ? { ...fromSource.get(v.id)!, id: v.id, name: v.name } : v)), ...add];
  let out = add.length || fromSource.size ? withVariantsIn(builtins, st, targetId, table) : st;
  const after = mergedDef(builtins, out, targetId)!;
  const tombIds = new Set((after.deletedVariants ?? []).map(v => v.id));
  const tombs = [...(after.deletedVariants ?? []), ...(s.deletedVariants ?? []).filter(v => !tombIds.has(v.id) && !tIds.has(v.id))];
  // 器材 / 阻力 / 配件 source 没有也照写（undefined 盖掉 target 旧值），不过 stripUndef
  out = writeDef(out, targetId, {
    ...attrsPatch(s.equipment ?? '', s.resistance),
    category: s.category ?? t.category,
    bodyPart: s.bodyPart ?? t.bodyPart,
    ...regionsPatch(regionList(s)),
    attachment: s.attachment,
    aliases: [...new Set([...(after.aliases ?? []), ...former])],
    signedLoad: s.signedLoad,
    // source 没起默认名时留 target 的，除非带过去的做法就叫那个名字
    standardName: s.standardName ?? (add.some(v => sameName(v.name, t.standardName ?? '')) ? undefined : t.standardName),
    bar: s.bar ?? t.bar,
    ...(s.warmParts?.length ? { warmParts: s.warmParts, warmOnly: s.warmOnly } : {}),
    variantAliases: {
      ...(after.variantAliases ?? {}),
      ...Object.fromEntries(Object.entries(s.variantAliases ?? {}).map(([n, id]) => [n, twins[id] ?? id])),
    },
    foldedVariants: [...new Set([...(after.foldedVariants ?? []), ...(s.foldedVariants ?? [])])],
    variantRedirects: { ...(after.variantRedirects ?? {}), ...(s.variantRedirects ?? {}), ...twins },
    deletedVariants: tombs,
  });
  const { hidden: _gone, ...tRest } = out.overrides[targetId] || {};
  const overrides = { ...out.overrides };
  if (Object.keys(tRest).length) overrides[targetId] = tRest;
  else delete overrides[targetId];
  overrides[sourceId] = { ...(overrides[sourceId] || {}), mergedInto: targetId, hidden: true };
  const moves: [string, string][] = [
    [`|${sourceId}|`, `|${targetId}|`],
    ...(s.variants ?? []).map((v): [string, string] => [`|${sourceId}|${v.id}`, `|${targetId}|${twins[v.id] ?? v.id}`]),
  ];
  return { state: { ...out, overrides }, moves };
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

export type VariantNameStatus =
  | { kind: 'ok' | 'same' | 'taken' }
  | { kind: 'deleted'; id: string }
  | { kind: 'label'; label: string };

/**
 * 一个动作里这个做法名能不能用（新建、改名、跨动作改名共用）。同一动作里做法名唯一：默认、墓碑都算。
 * variants / deleted 是补好名字的做法表和 goneVariantsOf；exceptId 是改名的那条：和它现在的名字一字不差
 * → same（什么都不写，按器材建的做法不被写死成器材名）。labelTaken：「动作名（做法名）」撞了别的动作时给出那个标签。
 */
export function variantNameStatus(o: {
  name: string;
  variants: ExerciseVariant[];
  deleted: ExerciseVariant[];
  standardName?: string;
  exceptId?: string;
  labelTaken?: (name: string) => string | undefined;
}): VariantNameStatus {
  const n = o.name.trim();
  if (o.exceptId && o.variants.some(v => v.id === o.exceptId && v.name === n)) return { kind: 'same' };
  if (isStandardWord(n) || (o.standardName && sameName(n, o.standardName)) || o.variants.some(v => v.id !== o.exceptId && sameName(v.name, n))) {
    return { kind: 'taken' };
  }
  const gone = o.deleted.filter(v => sameName(v.name, n)).pop();
  if (gone) return { kind: 'deleted', id: gone.id };
  const label = o.labelTaken?.(n);
  return label ? { kind: 'label', label } : { kind: 'ok' };
}

/**
 * 按器材（或配件）建一条无名做法。同一件建过又删了就接回旧 id；删过一个手打的同名做法也接回
 * （底稿 / 馆设置 / 稳定键都接回旧记录），它没挂器材的话顺手挂上。
 */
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
  const attrs = 'attachment' in gear ? { attachment: gear.attachment } : attrsPatch(gear.equipment, gear.resistance);
  const typed = o.tombstones.filter(v => v.name && sameName(v.name, o.name)).pop();
  const back = o.tombstones.filter(same).pop() ?? (typed && (typed.equipment || typed.attachment ? typed : { ...typed, ...attrs, name: '' }));
  const v: ExerciseVariant = back ?? { id: o.newId, name: '', ...attrs };
  return { list: [...o.list, v], id: v.id };
}

/**
 * 器材 / 配件改名：按它建的做法（无名、名字跟它走）改完会和同动作里别的做法同名的，合成一个 ——
 * 跟器材走的那条留下（并入生成的并不掉，就反过来并进它）；删掉的同名做法的记录一起归过来。
 * 撞上默认做法的名字不合（并进默认会换掉这些记录的器材和阻力）：blocked 给出那个动作，调用方拒绝改名。
 * named：按改名之后的叫法补好名字。moves 同 planMerge。
 */
export function planTagRenamed(
  builtins: ExerciseDefinition[],
  st: LibState,
  tagId: string,
  name: string,
  named: (list: ExerciseVariant[] | undefined) => ExerciseVariant[],
): { state: LibState; moves: [string, string][]; merged: number; blocked?: string } {
  let cur = st;
  const moves: [string, string][] = [];
  let merged = 0;
  const tied = (v: ExerciseVariant) => !v.name && (v.attachment || v.equipment || '').toLowerCase() === tagId.toLowerCase();
  for (const { id: defId } of [...builtins, ...st.customs]) {
    if (st.overrides[defId]?.mergedInto) continue;
    const t = mergedDef(builtins, st, defId);
    const keep = t?.variants?.find(tied);
    if (!t || !keep) continue;
    if (isStandardWord(name) || (t.standardName && sameName(t.standardName, name))) return { state: st, moves: [], merged: 0, blocked: defId };
    const isMergeMade = (vid: string) => mergedSourcesIn(builtins, cur, defId, vid).length > 0;
    let kept = keep.id;
    const fold = (from: string, into: string) => {
      const next = planFoldVariantInto(builtins, cur, defId, from, into);
      if (!next) return;
      cur = next;
      moves.push([`|${defId}|${from}`, `|${defId}|${into}`]);
      merged++;
    };
    for (const dup of named(t.variants).filter(v => v.id !== keep.id && sameName(v.name, name))) {
      if (!isMergeMade(dup.id)) fold(dup.id, kept);
      else if (!isMergeMade(kept)) {
        fold(kept, dup.id);
        kept = dup.id;
      }
    }
    const gone = goneVariantsOf(builtins, t);
    for (const g of named(gone).filter(v => sameName(v.name, name))) {
      const back = gone.find(v => v.id === g.id)!;
      cur = withVariantsIn(builtins, cur, defId, [...(mergedDef(builtins, cur, defId)!.variants ?? []), back]);
      fold(g.id, kept);
    }
  }
  return { state: cur, moves, merged };
}
