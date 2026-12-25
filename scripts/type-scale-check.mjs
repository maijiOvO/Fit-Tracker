#!/usr/bin/env node
/**
 * 字号阶梯守卫：全站只用 index.css 里 --fs-* 那九档（2026-10-22 界面审查）。
 *
 * 拦三种写法：
 *   - className 里手写的 text-[Npx]
 *   - 行内样式和图表属性里的 fontSize 数字，不等于阶梯里任何一档的（图表库只收数字，写不了 var；算出来的值不管）
 *   - CSS 里写死像素的 font-size 和 font 简写里的字号（要写 var(--fs-…)）
 * 图形上的字（印章、片子数字、账本按列宽自适应的数字）确实不在阶梯上：CSS 在同一行写注释「阶梯外：原因」放行。
 *
 * 用法：node scripts/type-scale-check.mjs
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const LADDER = [...readFileSync(join(ROOT, 'index.css'), 'utf8').matchAll(/--fs-[\w-]+:\s*([0-9.]+)px/g)].map(m => Number(m[1]));
if (!LADDER.length) throw new Error('index.css 里没读到 --fs-* 字号阶梯');

const files = [join(ROOT, 'App.tsx')];
const walk = d => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.tsx?$/.test(e.name)) files.push(p);
  }
};
walk(join(ROOT, 'src'));

const bad = [];
for (const f of files) {
  const rel = relative(ROOT, f).replace(/\\/g, '/');
  readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    for (const m of line.match(/\btext-\[[0-9.]+(px|rem|em)\]/g) || []) {
      bad.push(`${rel}:${i + 1}  ${m}`);
    }
    for (const [, n, unit = ''] of line.matchAll(/\bfontSize(?:=|:\s*)\{?\s*['"]?([0-9.]+)(px|rem|em)?\b/g)) {
      if ((unit && unit !== 'px') || !LADDER.includes(Number(n))) bad.push(`${rel}:${i + 1}  fontSize ${n}${unit}`);
    }
  });
}
for (const css of ['index.css', 'plates.css']) {
  readFileSync(join(ROOT, css), 'utf8').split('\n').forEach((line, i) => {
    // font 简写里的字号也要拦（以前只认 font-size，简写里写死的十几处一直漏着）。
    // 「/」后面那个是行高，不算字号。
    const fixed = /font-size:\s*[0-9.]+(px|rem|em)/.test(line)
      || /\bfont:[^;]*?(?<![/\w.-])[0-9.]+(px|rem|em)/.test(line);
    if (fixed && !line.includes('阶梯外')) {
      bad.push(`${css}:${i + 1}  ${line.trim()}`);
    }
  });
}

if (bad.length) {
  console.error('字号不在阶梯上（改用 text-micro / label / small / body / h2 / data-md / data-lg / headline / data-xl，或 var(--fs-…)）：');
  for (const b of bad) console.error('  ' + b);
  process.exit(1);
}
console.log('== 字号阶梯：通过 ==');
