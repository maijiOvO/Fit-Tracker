/**
 * 正文 / 标题字体收哪些字：底座 BASE + 固定清单 charset-base.txt + 扫描源码全文。
 * build-fonts.mjs 用它切字体，diff/charset-diff.mjs 用它比两棵树。
 *
 * 本文件和清单放在 scripts/ 下，不在扫描范围里；挪进 src/ 会把自己的字也扫进去。
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** 无论源码里有没有出现，都必须切进去的底座。它同时是数字字体的字表，只给正文用的字放清单。 */
export const BASE =
  // 可打印 ASCII
  Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => String.fromCharCode(0x20 + i)).join('') +
  // 常用符号与箭头
  '°×÷±−–—…·•→←↑↓✓✗≈≥≤™©®' +
  // 中文标点（全角）
  '　。，、；：？！“”‘’（）《》〈〉【】「」『』…—～·﹒／＋－＝％＃＠＆＊' +
  // 全角数字与字母偶尔会从旧数据里漏进来
  '０１２３４５６７８９' +
  // 2026-11-23 精简文案时从源码里消失的字：用户自己起的名字里可能还在用（「战绳」），留在子集里
  '战征您' +
  // 2026-12-06 删掉合并成一张卡的交替卡（简称算法的注释）时消失的字，同上留着
  '甲乙丙';

const SCAN_EXT = new Set(['.ts', '.tsx', '.html']);
const SCAN_DIRS = ['src', 'services'];
const SCAN_FILES = ['translations.ts', 'types.ts', 'App.tsx', 'index.tsx', 'index.html'];

/** 只挑 CJK 与中文标点；ASCII 已由 BASE 兜底，代码里的标识符不用管。 */
const isCjk = (ch) => {
  const cp = ch.codePointAt(0);
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK 统一表意
    (cp >= 0x3400 && cp <= 0x4dbf) || // 扩展 A
    (cp >= 0x3000 && cp <= 0x303f) || // CJK 标点
    (cp >= 0xff00 && cp <= 0xffef) || // 全角
    (cp >= 0x2000 && cp <= 0x206f) // 通用标点（… — ' " 等）
  );
};

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (SCAN_EXT.has(name.slice(name.lastIndexOf('.')))) acc.push(p);
  }
  return acc;
}

export const charsetListPath = (root) => join(root, 'scripts', 'charset-base.txt');

/** root 那棵树会切进正文字体的全部字。没有清单的旧提交按「底座 + 扫描」算，那就是它当时的规则。 */
export function collectCharset(root) {
  const files = [
    ...SCAN_FILES.map((f) => join(root, f)).filter(existsSync),
    ...SCAN_DIRS.map((d) => join(root, d)).filter(existsSync).flatMap((d) => walk(d)),
  ];
  const texts = files.map((f) => readFileSync(f, 'utf8'));
  const list = charsetListPath(root);
  // # 开头的是说明行，里面的字不算
  if (existsSync(list)) texts.push(readFileSync(list, 'utf8').replace(/^#.*$/gm, ''));

  const chars = new Set(BASE);
  for (const text of texts) for (const ch of text) if (isCjk(ch)) chars.add(ch);
  return chars;
}
