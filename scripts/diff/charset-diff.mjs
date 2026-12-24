// 比两棵树的正文字体字符集（取字规则见 scripts/charset.mjs，两棵树都按当前这份规则算）。
// A 有 B 没有的字会从字体子集里消失：界面或用户起的名字里用到它，真机上就退回系统字。
// 用法：node scripts/diff/charset-diff.mjs <treeA> <treeB>
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { collectCharset, charsetListPath } from '../charset.mjs';
import { parseArgs, tree } from './_paths.mjs';

const { pos } = parseArgs(process.argv.slice(2), { positional: 2, usage: 'usage: node scripts/diff/charset-diff.mjs <treeA> <treeB>' });
const [A, B] = pos.map(tree);
for (const t of [A, B]) {
  // 路径写错时只剩底座字，两边都写错就会报「零差异」
  if (!existsSync(join(t, 'translations.ts'))) { console.error(`[charset] 不是 fitlog 的树：${t}`); process.exit(2); }
}
const a = collectCharset(A), b = collectCharset(B);
const size = (t, set) => `${set.size}${existsSync(charsetListPath(t)) ? '' : '（无清单）'}`;
const gone = [...a].filter(c => !b.has(c)), added = [...b].filter(c => !a.has(c));
console.log(`[charset] A=${size(A, a)} B=${size(B, b)} · A 有 B 没有：${gone.length ? gone.join('') : '（无）'} · B 新增：${added.length ? added.join('') : '（无）'}`);
process.exit(gone.length ? 1 : 0);
