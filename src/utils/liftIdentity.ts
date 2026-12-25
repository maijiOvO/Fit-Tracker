/**
 * 读取时的动作身份（上架审查第 17 批）：一条记录算哪个动作、哪个做法。
 *
 * 「并入」只在读的时候起作用（历史一条不改）：名字索引把源动作的名字交给目标（nameIndex），
 * variantAliases 把源的名字指到并入生成的那个做法。凡是绕开这两步、另存一份身份的地方都会失联，
 * 所以纪录、liftKey、stableId、馆设置键、底稿、目标和特别关注都从这里取口径。
 * 全是纯函数；绑到一份动作库上在 bindLibrary，ExercisePrefsContext 和 logic-check 都用它。
 */
import type { Exercise, ExerciseDefinition, ExerciseVariant } from '../../types';
import { mergedVariants, mergeOverride } from './exerciseOverride';
import { ownValue } from './nameIndex';
import type { LastHit } from './prefillSource';

/**
 * 源动作自己的做法在并入之后的 id：「并入做法 id/源做法 id」。
 * 不拆开的话，源的「宽握」和目标自己的「宽握」拼出同一个 liftKey，纪录混算（审查 C33#5）。
 * 做法 id 是 `v_时间戳` 或内置的 `eq_xx`，不含「/」；馆设置键按「|」切，也不受它影响。
 */
const NS = '/';

/** 命名空间 id 的前半段（并入做法）；普通 id 原样返回 */
export function variantHead(vid: string): string {
  const i = vid.indexOf(NS);
  return i < 0 ? vid : vid.slice(0, i);
}

/**
 * 一条记录的做法 id。aliases：记录名所属动作的 variantAliases；known：那个动作认得的做法 id（现有的 + 墓碑）。
 * 记录名是并入别名又自带一个目标不认得的 variantId（源自己的做法）→ 命名空间 id；其余照旧：
 * 记录上写了就用，没写按别名认，标准返回 undefined。
 * fold：并掉的做法（见 foldedIdIn），认出来是它们就按并进去的那个。
 */
export function variantIdIn(
  ex: { name: string; variantId?: string },
  aliases: Record<string, string> | undefined,
  known: readonly { id: string }[],
  fold?: VariantFold,
): string | undefined {
  const alias = (aliases && ownValue(aliases, (ex.name || '').trim())) || undefined;
  const id = !ex.variantId ? alias : alias && !known.some(v => v.id === ex.variantId) ? `${alias}${NS}${ex.variantId}` : ex.variantId;
  return id && foldedIdIn(id, fold);
}

/**
 * 一条记录在动作库里算哪个做法。def：按记录名查到的动作，override：它的覆盖层。
 * source：记录名是整个并进来的旧动作时，那个旧动作（mergedSourcesByName）——它早先并过的做法先照它自己的账折一遍，
 * 再拼命名空间 id；目标的账里没有源的做法 id，不折的话整体并入后它们又拆成单独一项（I-02）。
 */
export function variantIdOfDef(
  ex: { name: string; variantId?: string },
  def: ExerciseDefinition,
  override: Partial<ExerciseDefinition> | undefined,
  source?: ExerciseDefinition,
): string | undefined {
  const m = mergeOverride(def, override);
  const aliases = override?.variantAliases ?? def.variantAliases ?? {};
  const own =
    source && ex.variantId && ownValue(aliases, (ex.name || '').trim())
      ? foldedIdIn(ex.variantId, { folded: source.foldedVariants, redirects: source.variantRedirects })
      : ex.variantId;
  return variantIdIn(
    { name: ex.name, variantId: own },
    aliases,
    [...(mergedVariants(def, override) ?? []), ...(m.deletedVariants ?? [])],
    { folded: m.foldedVariants, redirects: m.variantRedirects },
  );
}

/**
 * 整个并进别处的动作，按它们自己的名字（现名和曾用名，不含并进它们的更早的名字）查。
 * 同名的两条一条并进了另一条（合并备份归并的）时认并到最后的那条：账都在它身上。
 */
export function mergedSourcesByName(
  defs: readonly ExerciseDefinition[],
  overrides: Record<string, Partial<ExerciseDefinition>>,
): Map<string, ExerciseDefinition> {
  const out = new Map<string, ExerciseDefinition>();
  for (const d of defs) {
    if (!overrides[d.id]?.mergedInto) continue;
    const m = mergeOverride(d, overrides[d.id]);
    for (const raw of [m.name.cn, m.name.en, ...(m.aliases ?? [])]) {
      const n = (raw || '').trim();
      const held = out.get(n);
      if (n && (!held || overrides[held.id]?.mergedInto === d.id)) out.set(n, m);
    }
  }
  return out;
}

/**
 * 整个并进来的旧动作（mergedSourcesByName 查到的），连同它一路并过的中间动作（A 并进 B、B 又并进 C → [A, B]）。
 * 记录的做法 id 是「B 在 C 里的做法/A 在 B 里的做法/A 自己的做法」，每一段的名字在各自那层动作的做法表里。
 */
export function mergedChainOf(
  source: ExerciseDefinition | undefined,
  defs: readonly ExerciseDefinition[],
  overrides: Record<string, Partial<ExerciseDefinition>>,
): ExerciseDefinition[] {
  const out: ExerciseDefinition[] = [];
  for (let cur = source; cur && overrides[cur.id]?.mergedInto && !out.some(d => d.id === cur!.id); ) {
    out.push(cur);
    const next = defs.find(d => d.id === overrides[cur!.id].mergedInto);
    cur = next && mergeOverride(next, overrides[next.id]);
  }
  return out;
}

/** 一个动作并掉的做法：folded 并回了默认，redirects 并进了另一个做法（ExerciseDefinition 上同名字段） */
export interface VariantFold {
  folded?: readonly string[];
  redirects?: Record<string, string>;
}

/**
 * 并掉的做法 id 现在算哪个：沿 redirects 走到头（A 并进 B、B 又并进 C → C），走到并回默认的＝undefined。
 * 没并过的原样返回。防环：走回见过的 id 就停在那里。
 */
export function foldedIdIn(id: string, fold: VariantFold | undefined): string | undefined {
  let cur = id;
  const seen = new Set<string>();
  while (fold?.redirects && !seen.has(cur)) {
    const next = ownValue(fold.redirects, cur);
    if (!next) break;
    seen.add(cur);
    cur = next;
  }
  return fold?.folded?.includes(cur) ? undefined : cur;
}

/**
 * 做法 id → 显示名。variants：现有的做法（已补好内置做法的名字）；deleted：做法墓碑。
 * 现有的优先，被删的取墓碑里删时的名字，再退回记录上当时的名字（老数据没有墓碑）。
 * 命名空间 id 显示「并入做法名 · 源做法名」。sourceVariants：源动作（连着并过几次的每一层，mergedChainOf）的做法表和墓碑，源做法名先从这里取
 * （源里并掉过的做法，记录上还是并掉前的名字），查不到退回记录上的名字。
 */
export function variantLabelIn(
  ex: { variantName?: string },
  vid: string | undefined,
  variants: readonly ExerciseVariant[],
  deleted: readonly ExerciseVariant[] | undefined,
  sourceVariants?: readonly ExerciseVariant[],
): string {
  if (!vid) return '';
  const nameOf = (id: string) => variants.find(v => v.id === id)?.name || deleted?.find(v => v.id === id)?.name || '';
  const head = variantHead(vid);
  if (head !== vid) {
    const own = vid.slice(head.length + 1).split(NS).map(id => sourceVariants?.find(v => v.id === id)?.name || '');
    if (!own[own.length - 1]) own[own.length - 1] = ex.variantName || '';
    return [nameOf(head), ...own].filter(Boolean).join(' · ');
  }
  return nameOf(vid) || ex.variantName || '';
}

/** 做法 id 对应的那一条（取器材 / 阻力用）：命名空间 id 按前半段的并入做法；被删的从墓碑里找 */
export function variantEntryIn(
  vid: string | undefined,
  variants: readonly ExerciseVariant[] | undefined,
  deleted: readonly ExerciseVariant[] | undefined,
): ExerciseVariant | undefined {
  if (!vid) return undefined;
  const id = variantHead(vid);
  return variants?.find(v => v.id === id) ?? deleted?.find(v => v.id === id);
}

/** 稳定键「定义 id|做法 id」；库里没有的名字退回「name:项目键」 */
export function stableIdIn(defId: string | undefined, vid: string | undefined, liftKey: string): string {
  return defId ? `${defId}|${vid ?? ''}` : `name:${liftKey}`;
}

/**
 * 目标 / 特别关注里存的旧稳定键 → 现在的稳定键（审查 C30）。读时规范化，不改写存的值：
 *   - 「name:X」：X 后来进了动作库（补建成自建动作）→ 按 X 现算；
 *   - 「源 id|v」：源已并入别处 → 拿源的一个并入别名当记录名现算（连环并入沿链找目标，名字索引已经做了）；
 *     改名接回删掉的动作（planAbsorb）留下的是曾用名不是并入别名，没有别名时拿一个还认得的名字；
 *   - 「id|v」：v 已并回默认 → 「id|」，并进了另一个做法 w → 「id|w」；
 *   - 其余原样。
 * mergedOf：已并入别处的动作的全部名字（没并入返回 undefined）；isAlias：这个名字现在是不是并入别名。
 */
export function canonicalLiftIdIn(
  key: string,
  o: {
    stableIdOf: (ex: { name: string; variantId?: string }) => string;
    known: (name: string) => boolean;
    mergedNamesOf: (defId: string) => string[] | undefined;
    isAlias: (name: string) => boolean;
    /** 这个动作并掉的做法 */
    foldedOf: (defId: string) => VariantFold | undefined;
  },
): string {
  if (key.startsWith('name:')) {
    const n = key.slice('name:'.length);
    return o.known(n) ? o.stableIdOf({ name: n }) : key;
  }
  const i = key.indexOf('|');
  if (i < 0) return key;
  const names = o.mergedNamesOf(key.slice(0, i));
  const n = names?.find(o.isAlias) ?? names?.find(o.known);
  const v = key.slice(i + 1);
  if (!n) {
    if (!v) return key;
    const to = foldedIdIn(v, o.foldedOf(key.slice(0, i)));
    return to === v ? key : key.slice(0, i + 1) + (to ?? '');
  }
  return o.stableIdOf(v ? { name: n, variantId: v } : { name: n });
}

/**
 * 新卡的名字、做法和底稿来源（审查 gap-2#1、gap-2#4）。加动作、计划开练、交替搭档、复制为今天同一个口径：
 *   - 名字是并入别名：卡名换成目标现名，做法显式写成别名推出的那个（命名空间 id 取前半段，做法表里只有它），
 *     底稿先找这个旧动作自己的上一次，再找这个做法的；
 *   - 上一条的做法已经不在做法表里（被删，或是命名空间 id）：按标准铺，底稿改抄标准的上一次。
 * 底稿先按做法 id 找；这个做法还没练过，就借这个动作最近一次的（不分做法），标 borrowed（2026-12-07 用户定：
 * 换做法不用从头试重量）。借来的只当底稿的数：卡的做法不跟它走，组上标「确认一下重量」（useCardPrefill.buildExercise）。
 */
export function cardSourceFor(o: {
  name: string;
  /** 调用方指定的做法（弹层里点的那个，'' = 标准）；不指定按上一次 */
  variantId?: string;
  aliasOf: (name: string) => string | undefined;
  resolveName: (name: string) => string;
  /** 这个做法 id 还在做法表里 */
  live: (vid: string) => boolean;
  /** null＝不分做法，''＝标准 */
  findLast: (vid: string | null) => LastHit | null;
  variantIdOf: (ex: Exercise) => string | undefined;
}): { name: string; variantId?: string; last: LastHit | null } {
  const alias = o.aliasOf(o.name);
  const name = alias ? o.resolveName(o.name) : o.name;
  const any = () => o.findLast(null);
  const of = (vid: string, latest = any()): LastHit | null => o.findLast(vid) ?? (latest && { ...latest, borrowed: true });
  // 指定的做法（'' = 标准）不查表：弹层里刚建的做法这一刻还没进状态
  if (o.variantId !== undefined) return { name, ...(o.variantId ? { variantId: o.variantId } : {}), last: of(o.variantId) };
  if (alias) {
    const head = variantHead(alias);
    return o.live(head) ? { name, variantId: head, last: o.findLast(alias) ?? of(head) } : { name, last: of('') };
  }
  const last = any();
  const vid = last ? o.variantIdOf(last.ex) : undefined;
  if (vid && !o.live(vid)) return { name, last: of('', last) };
  return { name, ...(vid ? { variantId: vid } : {}), last };
}

/**
 * 换做法时卡片自己的身份（switchExerciseVariant 抽出来的那一段）：卡名是并入别名时一并换成目标现名，
 * 不然选「标准」也会被别名认回并入的那个做法（审查 gap-2#1①）。
 */
export function switchedCardIdentity(
  ex: { name: string },
  variantId: string | undefined,
  aliasOf: (name: string) => string | undefined,
  resolveName: (name: string) => string,
): { name: string; variantId?: string } {
  const name = aliasOf(ex.name) ? resolveName(ex.name) : ex.name;
  return variantId ? { name, variantId } : { name };
}
