/**
 * 格式化工具函数
 */
import { KG_TO_LBS } from '../constants';

/** 名字类输入框的上限（动作组合、器材、做法、自建记录项、模板标题）；动作名和部位并入不在此列 */
export const NAME_MAX = 30;

/** 两位补零 */
export const pad2 = (n: number) => String(n).padStart(2, '0');

/** 重量单位怎么写：内部值是 'lbs'，界面一律写 lb */
export const unitText = (u: string): string => (u === 'lbs' ? 'lb' : u);

/** 取到一位 / 两位小数的数；要文字用 liftDisplay.trimNum */
export const r1 = (v: number): number => Math.round(v * 10) / 10;
export const r2 = (v: number): number => Math.round(v * 100) / 100;

/** 库里的公斤 → 显示单位的数，不取整；反过来是 parseWeight。片子和刻度的换算是另一个常数，走 plates.convert */
export const kgToShown = (kg: number, unit: 'kg' | 'lbs'): number => (unit === 'lbs' ? kg * KG_TO_LBS : kg);

/**
 * 格式化体重值（一位小数）；一组的重量用 setWrite.formatLoad
 */
export const formatBodyWeight = (val: number, unit: 'kg' | 'lbs'): string => {
  return kgToShown(val, unit).toFixed(1);
};

/** 总容量：≥1000 显示 1.2t / 1.2k，否则取整带单位；0 显示「—」 */
export const formatVolume = (kg: number, unit: 'kg' | 'lbs'): string => {
  const v = kgToShown(kg, unit);
  if (v <= 0) return '—';
  if (v >= 1000) return `${(v / 1000).toFixed(1)}${unit === 'lbs' ? 'k' : 't'}`;
  return `${Math.round(v)}${unitText(unit)}`;
};

/**
 * 解析体重值（转换为 kg）
 */
export const parseWeight = (val: number, unit: 'kg' | 'lbs'): number => {
  return unit === 'kg' ? val : val / KG_TO_LBS;
};

/**
 * 秒转换为时分秒对象
 */
export const secondsToHMS = (totalSeconds: number) => {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return { h, m, s };
};

/**
 * 英文单复数。中文不区分，所以调用方形如 `isCn ? '组' : plural(n, 'set')`,
 * 只在英文分支里用。缩写（ex. / sess.）本来就不变形，不要套这个。
 */
export const plural = (n: number, one: string, many: string = one + 's'): string =>
  (n === 1 ? one : many);

/**
 * 打字框里的一串字 → 数（上架审查 C38 / live-walkthrough#1）。全角数字、全角句点、半角 / 全角逗号（逗号做小数点的键盘）、
 * 全角负号先归一，再要求整串是一个完整的数。打到一半的「-」「.」「5.」以外的残串（''、'1.2.3'、'1e3'、'abc'）给 null：调用方这一键不写。
 * 原来框是 type=number 再 Number()：逐键打 5.05 到「5.0」时被改写成「5」，最终存成 55；「62,5」被 Blink 清洗成 625。
 */
export function parseTypedNum(text: string): number | null {
  const s = text
    .trim()
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[．。，,]/g, '.')
    .replace(/[－−]/g, '-');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
