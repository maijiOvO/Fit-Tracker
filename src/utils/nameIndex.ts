/**
 * 动作名字索引：一个动作认得的全部名字 → 定义（ExercisePrefsContext 的 findExerciseDef / resolveName 都查它）。
 */
import type { ExerciseDefinition } from '../../types';
import { mergeOverride, mergedName } from './exerciseOverride';
import { normalizeSearch } from './exerciseSearch';

/**
 * 自建动作的稳定次序：id 从新到旧。id 是 Date.now() 的十进制串，按数值比；
 * 不是纯数字的（理论上没有）退到字符串比较，保证次序只由 id 决定、与数组顺序无关。
 */
function newestCustomFirst(a: ExerciseDefinition, b: ExerciseDefinition): number {
  const na = /^\d+$/.test(a.id) ? Number(a.id) : NaN;
  const nb = /^\d+$/.test(b.id) ? Number(b.id) : NaN;
  if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return nb - na;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/**
 * 四轮登记、先到先得：现名（覆盖层）→ 原名（中英）→ 已并入动作的全部名字（归并入目标）→ 曾用名。
 * 现名优先，是为了曾用名和别的动作现名撞车时，以现名为准。
 *
 * 同一轮里撞名（name-index-order-dependent：真实数据里两个自建动作原名都是「悍马卧推」）
 * 不能看自建列表的数组顺序 —— 「从动作库删除再撤销」会改顺序，历史就整批换了主人。
 * 规则写死：内置在前（常量顺序），自建按 id 从新到旧（id 是创建时刻）。
 * 选「新到旧」是因为自建列表一直是新建插在最前，现存数据的解析结果因此一个都不变。
 */
export function buildNameIndex(
  builtins: ExerciseDefinition[],
  customExercises: ExerciseDefinition[],
  exerciseOverrides: Record<string, Partial<ExerciseDefinition>>,
): Map<string, ExerciseDefinition> {
  const m = new Map<string, ExerciseDefinition>();
  const all = [...builtins, ...[...customExercises].sort(newestCustomFirst)];
  // 已并入别的动作的：名字全交给那个动作（mergeExerciseInto），自己不再登记
  const merged = all.filter(d => exerciseOverrides[d.id]?.mergedInto);
  const defs = all.filter(d => !exerciseOverrides[d.id]?.mergedInto);
  const put = (n: string | undefined, d: ExerciseDefinition) => {
    const k = (n || '').trim();
    if (k && !m.has(k)) m.set(k, d);
  };
  for (const d of defs) {
    const over = exerciseOverrides[d.id];
    put(over?.name?.cn, d);
    put(over?.name?.en, d);
  }
  for (const d of defs) {
    put(d.name.cn, d);
    put(d.name.en, d);
  }
  // 并进来的名字排在还在库里的动作的原名之后：被并入的动作的原名 / 曾用名撞上别人的原名时归还在库里的那个
  //（真实数据：改过名的「曲肘蝴蝶机」原名悍马卧推，并进别处后不能把另一个「悍马卧推」的历史带走）
  const live = new Map(defs.map(d => [d.id, d]));
  for (const d of merged) {
    // 连环并入（A→B 之后 B→C）：A 只记着 B，沿链走到还在库里的那个；成环（数据坏了）就不登记
    let target: ExerciseDefinition | undefined;
    const seen = new Set<string>();
    for (let id = exerciseOverrides[d.id]?.mergedInto; id && !seen.has(id); id = exerciseOverrides[id]?.mergedInto) {
      seen.add(id);
      target = live.get(id);
      if (target) break;
    }
    if (!target) continue;
    const over = exerciseOverrides[d.id];
    for (const n of [over?.name?.cn, over?.name?.en, d.name.cn, d.name.en, ...(d.aliases ?? []), ...(over?.aliases ?? [])]) {
      put(n, target);
    }
  }
  for (const d of defs) {
    for (const a of d.aliases ?? []) put(a, d);
    for (const a of exerciseOverrides[d.id]?.aliases ?? []) put(a, d);
  }
  return m;
}

/**
 * 按名字查的普通对象只认自有键（上架审查 C09）：动作名恰好是 constructor / toString 时，`obj[name]` 读到的是继承来的函数，
 * getActiveMetrics 拿它当数组 .includes 就崩，而且首页、训练页、我的、目标每次打开都崩。
 * 不用 Object.hasOwn：它从 Chrome 93 才有，旧 WebView 上每页都会崩。
 */
export function ownValue<T>(obj: Record<string, T> | undefined, key: string): T | undefined {
  return obj && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

/**
 * 原键 → 显示名归并（备注 / 收藏 / 记录项三张表）。同一动作有多个原键时，键名正好等于显示名的那个说了算。
 * 结果是没有原型的对象：查 constructor 得到 undefined，名字是 __proto__ 也只是普通的自有键（C09）。
 * 并入别名（isAlias）的键跳过：那是被并进来的旧动作自己的备注 / 记录项 / 收藏，不顶到目标上，拆回就原样回去（审查 C32）。
 */
export function byDisplayName<T>(
  raw: Record<string, T>,
  resolveName: (name: string) => string,
  isAlias: (name: string) => boolean,
): Record<string, T> {
  const out: Record<string, T> = Object.create(null);
  for (const [k, v] of Object.entries(raw)) {
    if (isAlias(k)) continue;
    const d = resolveName(k);
    if (!(d in out) || k === d) out[d] = v;
  }
  return out;
}

/** 写入用：这个名字在原始存储里对应的全部键（同一动作的旧名 / 另一语言名都算，并入别名不算，理由同上） */
export function rawKeysIn(
  raw: Record<string, unknown>,
  name: string,
  resolveName: (name: string) => string,
  isAlias: (name: string) => boolean,
): string[] {
  const d = resolveName(name);
  return Object.keys(raw).filter(k => !isAlias(k) && (k === name || resolveName(k) === d));
}

export interface NameClashInput {
  index: Map<string, ExerciseDefinition>;
  builtins: ExerciseDefinition[];
  customs: ExerciseDefinition[];
  overrides: Record<string, Partial<ExerciseDefinition>>;
  /** 器材 / 配件标签在两种语言里的名字（按器材建的做法没有自己的名字） */
  tagNames: (id: string) => string[];
  lang: 'cn' | 'en';
}

export interface NameClash {
  def: ExerciseDefinition;
  kind: 'current' | 'otherLang' | 'former' | 'merged' | 'label';
  /** 撞上的那个动作在当前语言下的现名 */
  name: string;
  otherName?: string;
  variant?: string;
}

/**
 * 查重认「同名」的写法（和搜索同一口径：全半角、大小写、撇号不算，空白合并）。
 * 只给新建 / 改名查重和按名恢复用：历史记录仍按原样的名字解析（buildNameIndex）。
 */
export const normalizeName = (s: string): string => normalizeSearch(s || '').replace(/\s+/g, ' ').trim();

/** 「名字（做法）」标签：括号两边的空格不算 */
const labelKey = (s: string): string => normalizeName(s).replace(/ ?([()]) ?/g, '$1');

/** 一个动作的全部做法（连删掉的：历史记录还带着它们的名字），每个做法给出两种语言里叫什么 */
function variantNamesOf(i: NameClashInput, d: ExerciseDefinition): string[][] {
  const m = mergeOverride(d, i.overrides[d.id]);
  return [...(m.variants ?? []), ...(m.deletedVariants ?? [])]
    .map(v => (v.name ? [v.name] : i.tagNames(v.attachment || v.equipment || '')))
    .filter(names => names.length);
}

/**
 * 新建 / 改名撞没撞名（exceptId＝改名的那个动作自己，改成自己的另一种写法放行）。两层：
 *   1. 别的动作认得的任何名字（现名、另一语言名、曾用名、并进来的名字）；改名时还有并进自己的旧名（拆回后会同名）。
 *   2. 别的动作的「名字（做法）」标签 —— 纪录和 PB 按这个标签分项目，同名会混算（上架审查 E-02）。
 *      改名时反过来也查：自己的做法在新名字下拼出的标签不能是别人的动作名。
 */
export function findNameClash(i: NameClashInput, typed: string, exceptId?: string): NameClash | null {
  const t = typed.trim();
  const key = normalizeName(t);
  if (!key) return null;
  const other = i.lang === 'cn' ? 'en' : 'cn';
  const namesOf = (d: ExerciseDefinition) => mergedName(d, i.overrides[d.id]);
  const hidden = (d: ExerciseDefinition) => !!mergeOverride(d, i.overrides[d.id]).hidden;
  const aliasesOf = (d: ExerciseDefinition) => i.overrides[d.id]?.variantAliases ?? d.variantAliases ?? {};
  const clash = (def: ExerciseDefinition, kind: NameClash['kind'], extra?: Partial<NameClash>): NameClash => ({
    def,
    kind,
    name: namesOf(def)[i.lang] || t,
    ...extra,
  });

  const exact = i.index.get(t);
  let def = exact && exact.id !== exceptId ? exact : undefined;
  if (!def) {
    // 归一后同名的不止一个（旧版建出过只差大小写的）：还在库里的优先，不去恢复删掉的那个
    for (const [k, d] of i.index) {
      if (d.id === exceptId || (normalizeName(k) !== key && labelKey(k) !== labelKey(t))) continue;
      if (!def || (hidden(def) && !hidden(d))) def = d;
      if (!hidden(def)) break;
    }
  }
  if (def) {
    const names = namesOf(def);
    if (normalizeName(names[i.lang]) === key) return clash(def, 'current');
    if (normalizeName(names[other]) === key) return clash(def, 'otherLang', { otherName: names[other] });
    return clash(def, Object.keys(aliasesOf(def)).some(n => normalizeName(n) === key) ? 'merged' : 'former');
  }

  const all = [...i.builtins, ...i.customs];
  const self = exceptId ? all.find(d => d.id === exceptId) : undefined;
  if (self) {
    const names = namesOf(self);
    const isOwnName = [names.cn, names.en].some(n => normalizeName(n) === key);
    if (!isOwnName && Object.keys(aliasesOf(self)).some(n => normalizeName(n) === key)) return clash(self, 'merged');
  }

  const want = labelKey(t);
  for (const d of all) {
    if (d.id === exceptId || i.overrides[d.id]?.mergedInto) continue;
    const names = namesOf(d);
    for (const v of variantNamesOf(i, d)) {
      if (![names.cn, names.en].some(n => v.some(x => labelKey(`${n}(${x})`) === want))) continue;
      return clash(d, 'label', { variant: i.lang === 'cn' ? v[0] : v[v.length - 1] });
    }
  }

  if (self) {
    const labels = new Set(variantNamesOf(i, self).flatMap(v => v.map(x => labelKey(`${t}(${x})`))));
    for (const [k, d] of i.index) {
      if (d.id !== exceptId && labels.has(labelKey(k))) return clash(d, 'current');
    }
  }
  return null;
}

/** 撞名时的提示 */
export function nameClashText(c: NameClash, typed: string, lang: 'cn' | 'en'): string {
  const t = typed.trim();
  const cn = lang === 'cn';
  switch (c.kind) {
    case 'current':
      return cn ? `已经有「${c.name}」了` : `"${c.name}" already exists`;
    case 'otherLang':
      return cn ? `已经有「${c.name}」（英文名 ${c.otherName}）` : `"${c.name}" already exists (Chinese name: ${c.otherName})`;
    case 'former':
      return cn ? `「${t}」是「${c.name}」以前的名字` : `"${t}" is a former name of "${c.name}"`;
    case 'merged':
      return cn ? `「${t}」已并进「${c.name}」当做法` : `"${t}" was merged into "${c.name}" as a variant`;
    case 'label':
      return cn ? `「${t}」就是「${c.name}」的「${c.variant}」做法` : `"${t}" is the "${c.variant}" variant of "${c.name}"`;
  }
}

/** 热身栏里建的动作挂在哪些部位：没选部位就全挂上（只挂一个，练别的部位那天找不到它） */
export function warmPartsFor(bodyPart: string, allParts: string[]): string[] {
  return bodyPart ? [bodyPart] : [...allParts];
}
