/**
 * 把一份动作库绑成读取口径：一个名字是哪个动作、一条记录算哪种做法、叫什么、身份键是什么。
 * 规则都在 liftIdentity / nameIndex / exerciseOverride，这里只管接线：ExercisePrefsContext 和 logic-check 用同一份，用例绿了才等于产品接对了。
 * 拆成几段是为了身份不乱换：bindDefs 只跟动作库走，bindNames 加语言，bindLabels 再加标签名。改一个标签不该让 resolveName 换身份（按它缓存的力量史会整份重算）。
 */
import { Language, type ExerciseDefinition, type ExerciseVariant } from '../../types';
import { variantShownName } from './equipmentLib';
import { mergeNamesOf } from './exerciseMerge';
import { mergedName, mergedVariants, mergeOverride } from './exerciseOverride';
import { canonicalLiftIdIn, mergedChainOf, mergedSourcesByName, stableIdIn, variantIdOfDef, variantLabelIn } from './liftIdentity';
import { buildNameIndex, ownValue } from './nameIndex';

type LiftRef = { name: string; variantId?: string; variantName?: string };
type Overrides = Record<string, Partial<ExerciseDefinition>>;

export function bindDefs(builtins: ExerciseDefinition[], customs: ExerciseDefinition[], overrides: Overrides) {
  const all = [...builtins, ...customs];
  /** 名字索引：一个动作认得的全部名字 → 定义（规则见 utils/nameIndex） */
  const nameIndex = buildNameIndex(builtins, customs, overrides);
  const mergedSources = mergedSourcesByName(all, overrides);

  const findDef = (name: string) => nameIndex.get((name || '').trim());
  /** 盖上覆盖层之后的定义：一份动作库里每个动作只合一次 */
  const mergedDefs = new Map<ExerciseDefinition, ExerciseDefinition>();
  const merge = (def: ExerciseDefinition): ExerciseDefinition => {
    const m = mergedDefs.get(def) ?? mergeOverride(def, overrides[def.id]);
    mergedDefs.set(def, m);
    return m;
  };
  const mergedDefOf = (name: string) => {
    const def = findDef(name);
    return def && merge(def);
  };
  const mergedDefById = (id: string) => {
    const def = all.find(d => d.id === id);
    return def && merge(def);
  };
  /** 写回用的原始做法表（内置做法的 name 保持空，别把补出来的器材名写死） */
  const rawVariantsOf = (exerciseName: string): ExerciseVariant[] => {
    const def = findDef(exerciseName);
    if (!def) return [];
    return mergedVariants(def, overrides[def.id]) ?? [];
  };
  /** 并进来的旧名 → 做法 id（内置写覆盖层、自建写定义本身） */
  const variantAliasesOf = (def: ExerciseDefinition): Record<string, string> => overrides[def.id]?.variantAliases ?? def.variantAliases ?? {};
  /** 这个名字是并进来的旧动作的名字：返回它在目标上的做法 id（只认自有键，名字是 constructor 时不读到继承来的函数，C09） */
  const mergeAliasOf = (name: string): string | undefined => {
    const def = findDef(name);
    return (def && ownValue(variantAliasesOf(def), (name || '').trim())) || undefined;
  };
  // 口径在 utils/liftIdentity：并入别名又自带源自己的做法 → 命名空间 id（审查 C33#5）
  const variantIdOf = (ex: LiftRef) => {
    const def = findDef(ex.name);
    return def ? variantIdOfDef(ex, def, overrides[def.id], mergedSources.get((ex.name || '').trim())) : ex.variantId || undefined;
  };
  return {
    all,
    overrides,
    nameIndex,
    findDef,
    merge,
    mergedDefOf,
    mergedDefById,
    rawVariantsOf,
    variantAliasesOf,
    mergeAliasOf,
    isMergeAlias: (name: string) => !!mergeAliasOf(name),
    /** 名字来自并进来的动作时，源头那条链（近的在前） */
    sourceChainOf: (name: string) => mergedChainOf(mergedSources.get((name || '').trim()), all, overrides),
    variantIdOf,
  };
}

/** 加上语言 */
export function bindNames({ findDef, mergedDefOf, overrides }: ReturnType<typeof bindDefs>, lang: Language) {
  return {
    /** 存的名字（原名 / 曾用名 / 另一语言名）→ 当前语言下的现名。库里没有的名字原样返回。 */
    resolveName: (storedName: string): string => {
      const def = findDef(storedName);
      if (def) {
        return mergedName(def, overrides[def.id])[lang] || storedName;
      }
      return storedName;
    },
    /** 默认做法的名字：用户起的，没起就是「默认」 */
    standardNameOf: (exerciseName: string) => mergedDefOf(exerciseName)?.standardName || (lang === Language.CN ? '默认' : 'Default'),
  };
}

/** 无名的做法（内置的、按器材 / 配件建的）补上器材或配件的名字 */
export const variantNamer =
  (getTagName: (id: string) => string) =>
  (list: ExerciseVariant[] | undefined): ExerciseVariant[] =>
    (list ?? []).map(v => (v.name ? v : { ...v, name: variantShownName(v, getTagName) || v.id }));

/** 再加上补名（withVariantNames＝variantNamer）：做法叫什么、身份键 */
export function bindLabels(
  { overrides, findDef, mergedDefOf, mergedDefById, rawVariantsOf, isMergeAlias, sourceChainOf, variantIdOf }: ReturnType<typeof bindDefs>,
  { resolveName, standardNameOf }: ReturnType<typeof bindNames>,
  withVariantNames: ReturnType<typeof variantNamer>,
  lang: Language,
) {
  const variantsOf = (exerciseName: string): ExerciseVariant[] => withVariantNames(rawVariantsOf(exerciseName));

  /** 做法墓碑不用补名字：墓碑里只有用户自己的做法，名字都是写死的 */
  const variantLabel = (ex: LiftRef) => {
    const def = mergedDefOf(ex.name);
    const sourceVariants = sourceChainOf(ex.name).flatMap(s => [...withVariantNames(s.variants), ...(s.deletedVariants ?? [])]);
    return variantLabelIn(ex, variantIdOf(ex), variantsOf(ex.name), def && (def.deletedVariants ?? []), sourceVariants);
  };

  /**
   * 界面上的做法标签（.variant-tag）：选了做法写做法名；默认做法只在这个动作还有别的做法、或默认起过名时写它的名字，
   * 只有一种做法的动作不带标签。只管显示，身份键仍用 variantLabel / liftKey（默认在那边是空串）。
   */
  const variantTag = (ex: LiftRef) => {
    const v = variantLabel(ex);
    if (v) return v;
    const def = mergedDefOf(ex.name);
    if (!def) return '';
    return variantsOf(ex.name).length || def.standardName ? standardNameOf(ex.name) : '';
  };

  const liftKey = (ex: LiftRef) => {
    const base = resolveName(ex.name).trim();
    const v = variantLabel(ex);
    // 括号而不是「 · 」：时间线副行本来就用「 · 」隔开不同动作，「上斜哑铃卧推 · 宽握」读起来像两个动作（走查实测）
    if (!v) return base;
    return lang === Language.CN ? `${base}（${v}）` : `${base} (${v})`;
  };

  // 稳定键「定义 id|做法 id」：并进来的旧名也按 variantIdOf 认到同一个做法
  const stableIdOf = (ex: LiftRef) => stableIdIn(findDef(ex.name)?.id, variantIdOf(ex), liftKey(ex));

  const canonicalLiftId = (key: string) =>
    canonicalLiftIdIn(key, {
      stableIdOf,
      known: n => !!findDef(n),
      mergedNamesOf: id => {
        if (!overrides[id]?.mergedInto) return undefined;
        const d = mergedDefById(id);
        return d && mergeNamesOf(d);
      },
      isAlias: isMergeAlias,
      foldedOf: id => {
        const m = mergedDefById(id);
        return m && { folded: m.foldedVariants, redirects: m.variantRedirects };
      },
    });

  return { variantsOf, variantLabel, variantTag, liftKey, stableIdOf, canonicalLiftId };
}
