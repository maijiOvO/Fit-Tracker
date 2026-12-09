/**
 * 动作搜索：分词 + 中英双名 + 拼音（全拼/首字母）+ 中文子序列 + 标签名
 *
 * 纯函数模块，给 useExercisePickerData（选动作弹层：训练页、计划编辑器）用。
 *
 * 打分规则（每个 token 取最高命中，token 间 AND，总分为各 token 之和）：
 *   中文名前缀 100 > 中文名包含 82 > 英文名前缀 74 > 英文名包含 66
 *   > 拼音全拼前缀 62 > 全拼包含 56 > 首字母前缀 54 > 首字母包含 48
 *   > 中文子序列 42（如「杠铃卧推」命中「杠铃平板卧推」）
 *   > 标签/部位名包含 30（如「胸」带出所有胸部动作）
 *
 * 英文不计空格 / 连字符 / 间隔号（2026-10-22，审查 C）：pushup 找得到 Push-ups、pull up 找得到 Pull-up；
 * 复数 s 可有可无（dips → Chest Dip）；词首字母也认（bss → Bulgarian Split Squat），
 * 再加几条健身房里的通用缩写（rdl、ohp…，ABBR）。归一化后的命中排在英文名包含之后（60 / 58）。
 *
 * 拼音字典（pinyin-pro，三百多 KB）不进首屏（审查 F11）：loadPinyin 第一次被调到才去拿，
 * 拿到之前中文名的拼音字段留空（中文 / 英文 / 子序列照样命中），调用方拿到后重建一次索引。
 */
type PinyinFn = typeof import('pinyin-pro').pinyin;
let pinyinFn: PinyinFn | null = null;
let pinyinLoading: Promise<void> | null = null;

export const pinyinLoaded = () => pinyinFn !== null;

/** 载入拼音字典；chunk 拿不到（离线包缺文件）就当没有拼音，下次再试 */
export function loadPinyin(): Promise<void> {
  pinyinLoading ??= import('pinyin-pro').then(
    m => {
      pinyinFn = m.pinyin;
    },
    () => {
      pinyinLoading = null;
    },
  );
  return pinyinLoading;
}

export interface ExerciseSearchEntry {
  /** 中文名（小写） */
  cn: string;
  /** 英文名（小写） */
  en: string;
  /** 中文名拼音全拼（小写，无声调） */
  py: string;
  /** 中文名拼音首字母（小写） */
  pyi: string;
  /** 标签/部位候选：显示名 + 各自拼音全拼/首字母（全小写） */
  tagCandidates: string[];
  /** 英文名去掉空格 / 连字符 / 间隔号（pushups） */
  enFlat: string;
  /** 英文名每个词的首字母（bss），带上缩写表展开（rdl / ohp） */
  enInitials: string[];
}

/**
 * 查询和索引两侧都先过这一道（上架审查 C104）：NFKC（全角字母数字 → 半角）、小写、去掉撇号。
 * 原来全角输入（全角模式、粘贴）一律「没有匹配的动作」；输入法组字途中把「wo'tui」写进输入框也搜不到；Farmer's 要打撇号才中。
 */
export const normalizeSearch = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/['’‘＇`]/g, '');

/** 搜索里不算数的分隔：空格、连字符、间隔号、下划线 */
const flatSearch = (s: string) => s.toLowerCase().replace(/[\s\-‐–—·・_]/g, '');

/** 常见缩写 → 英文名里要出现的词（都小写、按词首字母对不上的那几个） */
const ABBR: Record<string, string> = {
  rdl: 'romanian deadlift',
  sldl: 'stiff leg deadlift',
  ohp: 'overhead press',
  db: 'dumbbell',
  bb: 'barbell',
  kb: 'kettlebell',
};

const CJK_RE = /[一-鿿]/;

/** pinyin-pro 结果缓存（动作名 / 标签名数量有限，常驻缓存即可） */
const pinyinCache = new Map<string, { py: string; pyi: string }>();

function pinyinOf(text: string): { py: string; pyi: string } {
  const cached = pinyinCache.get(text);
  if (cached) return cached;
  let out: { py: string; pyi: string };
  if (!CJK_RE.test(text)) {
    // 无中文：拼音即原文（小写去空格），避免调用开销
    const flat = text.toLowerCase().replace(/\s+/g, '');
    out = { py: flat, pyi: flat };
  } else if (!pinyinFn) {
    // 字典还没到：留空、不进缓存，到了重建索引时再算
    return { py: '', pyi: '' };
  } else {
    out = {
      py: pinyinFn(text, { toneType: 'none', type: 'array' }).join('').toLowerCase(),
      pyi: pinyinFn(text, { pattern: 'first', toneType: 'none', type: 'array' }).join('').toLowerCase(),
    };
  }
  pinyinCache.set(text, out);
  return out;
}

export function buildSearchEntry(nameCnRaw: string, nameEnRaw: string, tagNames: string[]): ExerciseSearchEntry {
  const nameCn = normalizeSearch(nameCnRaw || '');
  const { py, pyi } = pinyinOf(nameCn);
  const tagCandidates: string[] = [];
  for (const raw of tagNames) {
    if (!raw) continue;
    const t = normalizeSearch(raw);
    tagCandidates.push(t);
    const tp = pinyinOf(t);
    if (tp.py && tp.py !== t) tagCandidates.push(tp.py);
    if (tp.pyi && tp.pyi !== t) tagCandidates.push(tp.pyi);
  }
  const en = normalizeSearch(nameEnRaw || '');
  const words = en.split(/[\s\-‐–—·・_/()]+/).filter(Boolean);
  const initials = words.map(w => w[0]).join('');
  const abbrs = Object.entries(ABBR).filter(([, full]) => en.includes(full)).map(([a]) => a);
  return {
    cn: nameCn,
    en,
    py,
    pyi,
    tagCandidates,
    enFlat: flatSearch(en),
    enInitials: initials.length >= 2 ? [initials, ...abbrs] : abbrs,
  };
}

/** needle 是否为 hay 的子序列（字符按序出现，可不连续） */
function isSubsequence(needle: string, hay: string): boolean {
  if (!needle) return true;
  let i = 0;
  for (const ch of hay) {
    if (ch === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return false;
}

export function tokenize(query: string): string[] {
  // 括号也算分隔：照纪录列表上的「名字（做法）」整串搜得到那个做法
  return normalizeSearch(query).split(/[\s()]+/).filter(Boolean);
}

function scoreToken(entry: ExerciseSearchEntry, tok: string): number {
  if (entry.cn.startsWith(tok)) return 100;
  if (entry.cn.includes(tok)) return 82;
  if (entry.en.startsWith(tok)) return 74;
  if (entry.en.includes(tok)) return 66;
  const flat = flatSearch(tok);
  if (flat && !CJK_RE.test(flat)) {
    // 复数可有可无：dips 找 Chest Dip
    const sing = flat.length > 3 && flat.endsWith('s') ? flat.slice(0, -1) : flat;
    if (entry.enFlat && (entry.enFlat.includes(flat) || entry.enFlat.includes(sing))) return 60;
    if ((entry.enInitials ?? []).some(x => x.startsWith(flat))) return 58;
  }
  if (entry.py && entry.py.startsWith(tok)) return 62;
  if (entry.py && entry.py.includes(tok)) return 56;
  if (entry.pyi && entry.pyi.startsWith(tok)) return 54;
  if (entry.pyi && entry.pyi.includes(tok)) return 48;
  if (CJK_RE.test(tok) && isSubsequence(tok, entry.cn)) return 42;
  for (const c of entry.tagCandidates) {
    if (c.includes(tok)) return 30;
  }
  return 0;
}

/** 0 = 不匹配；>0 = 匹配分（越大越靠前） */
export function scoreEntry(entry: ExerciseSearchEntry, tokens: string[]): number {
  if (tokens.length === 0) return 1;
  let total = 0;
  for (const tok of tokens) {
    const s = scoreToken(entry, tok);
    if (s === 0) return 0;
    total += s;
  }
  return total;
}
