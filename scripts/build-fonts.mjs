#!/usr/bin/env node
/**
 * 中文字体子集化 —— 把 fonts/ 下的第三方 TTF 切成「只含本 App 实际用字」的 woff2，
 * 输出到 public/fonts/，Vite 再把它拷进 dist/fonts/。
 *
 * 为什么必须自托管子集（规格 §3「字体工程」）：
 *   1. 走 fonts.googleapis.com = 国内被墙 + 健身房地下室没信号，
 *      而那正是这个 App 的核心场景。sw.js 明确跳过跨域请求，Service Worker 帮不上忙。
 *   2. 完整中文字重 8–24MB，打进 APK 不现实；切成只含实际用字的子集后是几百 KB（Noto Sans SC 约 390KB、得意黑约 186KB）。
 *
 * 收哪些字见 charset.mjs（over-include 是安全方向：多切几个字只多几 KB，
 * 少切一个字就是线上一个豆腐块 □）。新加中文文案后重跑本脚本即可。
 *
 * 幂等：字符集没变就跳过。fonts/ 被 .gitignore 挡着，
 * 新克隆的仓库里源文件不在——此时脚本静默跳过，用仓库里已提交的 woff2 产物。
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';
import { BASE, collectCharset, charsetListPath } from './charset.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = join(ROOT, 'fonts');
const OUT_DIR = join(ROOT, 'public', 'fonts');
const STAMP = join(OUT_DIR, '.charset-hash');

/* ── 1. 字体清单 ─────────────────────────────────────────────── */

const FONTS = [
  {
    file: 'Noto_Sans_SC/NotoSansSC-VariableFont_wght.ttf',
    out: 'noto-sans-sc.woff2',
    // 400/500/600/700 全走同一个可变文件；把轴夹到实际用得到的范围以省体积
    variationAxes: { wght: { min: 400, max: 700, default: 400 } },
    expectAxis: { tag: 'wght', min: 400, max: 700 },
  },
  // 「杠铃片」§2：得意黑（标题）与 Barlow Condensed（数字）
  // 标题里会出现用户自建的动作名，所以得意黑按全站字符集切。
  // 它的许可证（OFL）保留了「Smiley」「得意黑」这两个名字，改过的版本不许沿用：切子集就算改过，所以换个名字
  { file: 'Smiley_Sans/SmileySans-Oblique.ttf', out: 'fitlog-title.woff2', rename: 'Fitlog Title' },
  { file: 'Barlow_Condensed/BarlowCondensed-SemiBold.ttf', out: 'barlow-condensed-600.woff2', latinOnly: true },
  { file: 'Barlow_Condensed/BarlowCondensed-Bold.ttf', out: 'barlow-condensed-700.woff2', latinOnly: true },
];

/* ── 2. 校验：轴有没有活下来 ─────────────────────────────────── */

/**
 * 可变字体的默认实例是最细的一档（Noto Sans SC 默认 wght=100）。
 * 轴一旦在子集化中丢了，全站中文会变成发丝体——现象很像「字体没加载」，
 * 极易误判。所以这里直接读产物的 fvar 表断言。
 */
function readAxes(buf) {
  // woff2 不能直接读表；这里只对 sfnt 用。校验走单独一次 targetFormat:'sfnt'。
  const numTables = buf.readUInt16BE(4);
  let fvar = null;
  for (let i = 0; i < numTables; i++) {
    const o = 12 + i * 16;
    if (buf.toString('latin1', o, o + 4) === 'fvar') fvar = buf.readUInt32BE(o + 8);
  }
  if (fvar === null) return null;
  const axOff = fvar + buf.readUInt16BE(fvar + 4);
  const count = buf.readUInt16BE(fvar + 8);
  const size = buf.readUInt16BE(fvar + 10);
  return Array.from({ length: count }, (_, i) => {
    const o = axOff + i * size;
    return {
      tag: buf.toString('latin1', o, o + 4),
      min: buf.readInt32BE(o + 4) / 65536,
      def: buf.readInt32BE(o + 8) / 65536,
      max: buf.readInt32BE(o + 12) / 65536,
    };
  });
}

/** 读 head.unitsPerEm 与 hhea 的升降部，用来给兜底字体写度量覆写。 */
function readMetrics(buf) {
  const numTables = buf.readUInt16BE(4);
  const t = {};
  for (let i = 0; i < numTables; i++) {
    const o = 12 + i * 16;
    t[buf.toString('latin1', o, o + 4)] = buf.readUInt32BE(o + 8);
  }
  const upem = buf.readUInt16BE(t.head + 18);
  return {
    upem,
    ascent: buf.readInt16BE(t.hhea + 4) / upem,
    descent: Math.abs(buf.readInt16BE(t.hhea + 6)) / upem,
    lineGap: buf.readInt16BE(t.hhea + 8) / upem,
  };
}

/**
 * 换掉字体里写的名字（name 表），版权和许可证那几条原样留着。新表总比原来的短，就地覆盖、不挪别的表。
 */
function renameFont(src, family) {
  const buf = Buffer.from(src);
  const dir = Array.from({ length: buf.readUInt16BE(4) }, (_, i) => 12 + i * 16).find((o) => buf.toString('latin1', o, o + 4) === 'name');
  const off = buf.readUInt32BE(dir + 8);
  const len = buf.readUInt32BE(dir + 12);
  const strings = off + buf.readUInt16BE(off + 4);
  const own = { 1: family, 2: 'Regular', 3: `${family} Regular`, 4: `${family} Regular`, 6: `${family.replace(/ /g, '')}-Regular` };
  // 0 版权、13 / 14 许可证
  const recs = [];
  for (let i = 0; i < buf.readUInt16BE(off + 2); i++) {
    const o = off + 6 + i * 12;
    const [platform, encoding, lang, id, size, at] = [0, 2, 4, 6, 8, 10].map((d) => buf.readUInt16BE(o + d));
    if (platform === 3 && lang === 0x409 && [0, 13, 14].includes(id)) recs.push([encoding, id, Buffer.from(buf.subarray(strings + at, strings + at + size))]);
  }
  for (const [id, text] of Object.entries(own)) recs.push([1, Number(id), Buffer.from(text, 'utf16le').swap16()]);
  recs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const head = Buffer.alloc(6 + recs.length * 12);
  head.writeUInt16BE(recs.length, 2);
  head.writeUInt16BE(head.length, 4);
  let at = 0;
  recs.forEach(([encoding, id, data], i) => {
    [3, encoding, 0x409, id, data.length, at].forEach((v, k) => head.writeUInt16BE(v, 6 + i * 12 + k * 2));
    at += data.length;
  });
  const table = Buffer.concat([head, ...recs.map((r) => r[2])]);
  if (table.length > len) throw new Error(`[fonts] ${family}: 新的名字表比原来长，放不下`);
  buf.fill(0, off, off + len);
  table.copy(buf, off);
  buf.writeUInt32BE(table.length, dir + 12);
  return buf;
}

/* ── 3. 跑 ───────────────────────────────────────────────────── */

const kb = (n) => `${(n / 1024).toFixed(1)}KB`;

async function main() {
  if (!existsSync(SRC_DIR)) {
    console.log('[fonts] 未找到 fonts/ 源目录，跳过子集化（沿用已提交的 public/fonts/*.woff2）');
    return;
  }
  const missing = FONTS.filter((f) => !existsSync(join(SRC_DIR, f.file)));
  if (missing.length) {
    console.log(`[fonts] 缺少源文件，跳过：${missing.map((m) => m.file).join(', ')}`);
    return;
  }

  mkdirSync(OUT_DIR, { recursive: true });
  // 清单丢了照样能切，只是悄悄少几百个字，所以在这里拦
  if (!existsSync(charsetListPath(ROOT))) throw new Error(`[fonts] 缺少固定字清单 ${charsetListPath(ROOT)}`);
  const charset = [...collectCharset(ROOT)].sort().join('');
  const hash = createHash('sha256').update(charset).update(JSON.stringify(FONTS)).digest('hex');
  const allOutputsExist = FONTS.every((f) => existsSync(join(OUT_DIR, f.out)));

  if (allOutputsExist && existsSync(STAMP) && readFileSync(STAMP, 'utf8').trim() === hash) {
    console.log(`[fonts] 字符集未变（${[...charset].length} 字），跳过`);
    return;
  }

  console.log(`[fonts] 字符集 ${[...charset].length} 字，开始子集化…`);
  const metrics = {};

  for (const f of FONTS) {
    const raw = readFileSync(join(SRC_DIR, f.file));
    const src = f.rename ? renameFont(raw, f.rename) : raw;
    const text = f.latinOnly ? BASE : charset;
    const opts = f.variationAxes ? { variationAxes: f.variationAxes } : {};

    if (f.expectAxis) {
      // 先切一份 sfnt 只为读 fvar 断言轴还在
      const probe = await subsetFont(src, text, { ...opts, targetFormat: 'sfnt' });
      const axes = readAxes(probe);
      const ax = axes?.find((a) => a.tag === f.expectAxis.tag);
      if (!ax) {
        throw new Error(
          `[fonts] ${f.out}: 子集化把 ${f.expectAxis.tag} 轴切没了。` +
            `可变字体的默认实例是最细一档，轴丢了会让全站中文变成发丝体。`,
        );
      }
      if (ax.min > f.expectAxis.min || ax.max < f.expectAxis.max) {
        throw new Error(
          `[fonts] ${f.out}: ${ax.tag} 轴范围 ${ax.min}–${ax.max}，` +
            `覆盖不了需要的 ${f.expectAxis.min}–${f.expectAxis.max}`,
        );
      }
      metrics[f.out] = readMetrics(probe);
      console.log(`  ✓ ${f.out} 轴校验 ${ax.tag} ${ax.min}–${ax.max}（默认 ${ax.def}）`);
    }

    const woff2 = await subsetFont(src, text, { ...opts, targetFormat: 'woff2' });
    writeFileSync(join(OUT_DIR, f.out), woff2);
    console.log(`  ${f.out.padEnd(24)} ${kb(src.length).padStart(9)} → ${kb(woff2.length)}`);
  }

  writeFileSync(STAMP, hash + '\n');

  const m = metrics['noto-sans-sc.woff2'];
  if (m) {
    console.log(
      `[fonts] Noto Sans SC 度量：ascent ${(m.ascent * 100).toFixed(1)}% ` +
        `descent ${(m.descent * 100).toFixed(1)}% lineGap ${(m.lineGap * 100).toFixed(1)}%` +
        `（index.css 的兜底 @font-face 覆写值取自这里）`,
    );
  }
  console.log('[fonts] 完成');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
