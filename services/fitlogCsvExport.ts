/**
 * CSV 导出：一行一组，Excel 双击就能打开（设计见 docs/design-backup.md §5）。
 *
 * CSV 只带训练记录：馆档案、计划、目标、体重、身体指标、首选项只在 JSON 备份里。给人看、给 Excel / AI 分析用，
 * 也回答「App 哪天没了，我的记录还在不在」：普通文本，任何软件都读得了；fitlog 自己的导入（fitlogCsvImport）认得这份格式，
 * 训练记录能原样导回来。列的增减要和那边的解析（按表头名认列）一起改。
 *
 * - 固定 19 列之外，速度和自建记录项（custom_*）这次导出里出现过的，在「距离单位」之后各加一列，表头由调用方给（metricHeader：名字加单位）；
 *   没出现过的不加。组合、配件不进 CSV。
 * - 距离写到 3 位小数；没有次数的组（有氧）次数留空，不写 0。
 *
 * - UTF-8 带 BOM：不带的话 Windows Excel 按本地编码读，中文全成乱码。
 * - CRLF 换行、RFC 4180 引号：Excel / Numbers / Google 表格都按这个认。
 * - 文字格以 = + - @ 制表符 回车开头（又不是纯数字）的前面加一个单引号：不加的话表格软件把「- 左肩不舒服」「=1+1」当公式算
 *   （审查 C70）。数值列传 number 进来不走这条，辅助组的 -20 照旧是数。
 * - 系统区域的小数符号是逗号（德、法…）时分隔符换成分号、小数写成 22,5：那边的 Excel 双击才按列分开。
 *   不加 sep= 首行：加了 Excel 就不认 BOM，中文又成乱码。
 * - 日期和时间拆两列，Excel 才会把日期认成日期（拼在一起带 T 的 ISO 它当文本）。
 */
import type { Exercise, SetLog, SubSetLog, WorkoutSession } from '../types';
import { localYmd } from '../src/utils/dateUtils';
import { signedKg } from '../src/utils/load';
import { sessionDurationMin } from '../src/utils/sessionDuration';
import { plateUnitOf } from '../src/utils/plates';
import { KG_TO_LBS } from '../src/constants';
import { pad2 } from '../src/utils/format';

export interface CsvExportHelpers {
  isCn: boolean;
  /** 存的名字 → 当前语言的现名 */
  resolveName: (stored: string) => string;
  /** 一条记录的做法名（ExercisePrefsContext.variantLabel：并入前的记录按别名认，改过名的写现名）；标准返回 '' */
  variantOf: (ex: Exercise) => string;
  /** 动作名 → 部位（已翻译）；不知道返回 '' */
  bodyPartOf: (stored: string) => string;
  /** 动作名 → 细分（已翻译，主细分在前，「 / 」隔开）；没有返回 '' */
  regionsOf: (stored: string) => string;
  /** 老数据没记片子单位时的兜底 */
  fallbackUnit: 'kg' | 'lbs';
  /** 系统区域用逗号当小数点：分隔符换成分号、数值写 22,5 */
  decimalComma: boolean;
  /** 速度 / 自建记录项的列名（名字加单位），按 'speed' 或 'custom_…' 键 */
  metricHeader: (key: string) => string;
}

/** 数值传 number（不加公式前缀，小数符号跟区域）；文字以公式符号开头又不是纯数字的，前面加单引号 */
function cell(v: string | number, decimalComma: boolean): string {
  if (typeof v === 'number') return decimalComma ? String(v).replace('.', ',') : String(v);
  const s = /^[=+\-@\t\r]/.test(v) && !/^[+-]?\d+([.,]\d+)?$/.test(v) ? `'${v}` : v;
  return s.includes(decimalComma ? ';' : ',') || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function localDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return localYmd(d);
}
function localTime(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 这次导出里出现过的速度和自建记录项的键：速度在前，自建项按出现先后。底稿行不算 */
function extraKeys(workouts: WorkoutSession[]): string[] {
  const seen = new Set<string>();
  for (const w of workouts) {
    for (const ex of w.exercises ?? []) {
      for (const s of ex.sets ?? []) {
        if (s.ghost) continue;
        for (const [k, v] of Object.entries(s)) if ((k === 'speed' || k.startsWith('custom_')) && isNum(v)) seen.add(k);
      }
    }
  }
  return [...seen].sort((a, b) => Number(b === 'speed') - Number(a === 'speed'));
}

/** 固定列的表头 [中文, 英文]，按导出的先后排；导入（fitlogCsvImport）按同一张表认列 */
export const CSV_COLUMNS = {
  date: ['日期', 'Date'],
  start: ['开始时间', 'Start Time'],
  minutes: ['训练时长(分)', 'Workout Duration (min)'],
  title: ['训练', 'Workout'],
  gym: ['场地', 'Gym'],
  exercise: ['动作', 'Exercise'],
  variant: ['做法', 'Variant'],
  part: ['部位', 'Body Part'],
  regions: ['细分', 'Region'],
  order: ['组序', 'Set'],
  type: ['类型', 'Type'],
  weight: ['重量', 'Weight'],
  unit: ['单位', 'Unit'],
  kg: ['重量(kg)', 'Weight (kg)'],
  reps: ['次数', 'Reps'],
  seconds: ['时长(秒)', 'Duration (s)'],
  distance: ['距离', 'Distance'],
  distanceUnit: ['距离单位', 'Distance Unit'],
  notes: ['训练备注', 'Workout Notes'],
} as const;

/** 记录项的表头「名字(单位)」。没单位、名字又以括号结尾的补一对空括号：不补的话导回来「握力(左)」拆成名字「握力」、单位「左」 */
export function metricHeaderText(name: string, unit: string, isCn: boolean): string {
  if (!unit && !/[)）]\s*$/.test(name)) return name;
  return isCn ? `${name}(${unit})` : `${name} (${unit})`;
}

/** 返回整份 CSV 文本（含 BOM）和行数（不含表头） */
export function buildWorkoutsCsv(workouts: WorkoutSession[], h: CsvExportHelpers): { text: string; rows: number } {
  const sep = h.decimalComma ? ';' : ',';
  const extra = extraKeys(workouts);
  const head = Object.values(CSV_COLUMNS).map(([cn, en]) => (h.isCn ? cn : en));
  // 额外的列插在「距离单位」之后、「训练备注」之前
  const lines: string[] = [[...head.slice(0, -1), ...extra.map(k => h.metricHeader(k)), head[head.length - 1]].map(v => cell(v, h.decimalComma)).join(sep)];
  // 日期、排序都按 date：那是 App 里看到、用户改过的那个时刻；startTime 只用来算时长（审查 C23：
  // 以前读 startTime，编辑时只改过 date 的旧记录导出成原来那天）
  const sorted = [...workouts].sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  for (const w of sorted) {
    const when = w.date;
    // 整场的时长重复写在每一行上，和「训练备注」同一做法：Excel 里按日期筛就是一场
    const base: (string | number)[] = [localDate(when), localTime(when), sessionDurationMin(w) ?? '', w.title ?? '', w.gym ?? ''];
    for (const ex of w.exercises ?? []) {
      const name = h.resolveName(ex.name);
      const exCols = [name, h.variantOf(ex), h.bodyPartOf(ex.name), h.regionsOf(ex.name)];
      let n = 0;
      for (const s of ex.sets ?? []) {
        if (s.ghost) continue; // 底稿行不是事实
        n++;
        lines.push(row(base, exCols, String(n), ex.warm ? (h.isCn ? '热身' : 'Warm-up') : h.isCn ? '正式' : 'Working', s, ex, undefined, w, h, extra));
        (s.subSets ?? []).forEach((sub, i) => {
          lines.push(row(base, exCols, `${n}.${i + 1}`, h.isCn ? '递减' : 'Drop', sub, ex, s, w, h, extra));
        });
      }
    }
  }
  return { text: '﻿' + lines.join('\r\n') + '\r\n', rows: lines.length - 1 };
}

function row(
  base: (string | number)[],
  exCols: string[],
  order: string,
  type: string,
  s: SetLog | SubSetLog,
  ex: Exercise,
  parent: SetLog | undefined,
  w: WorkoutSession,
  h: CsvExportHelpers,
  extra: string[],
): string {
  const kg = signedKg(s, ex, parent);
  const unit = plateUnitOf(parent ? { weight: s.weight, plateUnit: s.plateUnit ?? parent.plateUnit } : s, h.fallbackUnit);
  const shown = unit === 'lbs' ? kg * KG_TO_LBS : kg;
  const full = s as SetLog;
  const hasLoad = kg !== 0 || (s.reps ?? 0) > 0;
  return [
    ...base,
    ...exCols,
    order,
    type,
    hasLoad ? round2(shown) : '',
    hasLoad ? (unit === 'lbs' ? 'lb' : 'kg') : '',
    hasLoad ? round2(kg) : '',
    // 没有次数的组（有氧）留空，不写 0
    (s.reps ?? 0) > 0 ? s.reps : '',
    full.duration ?? '',
    isNum(full.distance) ? round3(full.distance) : '',
    full.distance != null ? full.distanceUnit ?? 'km' : '',
    ...extra.map(k => {
      const v = (s as unknown as Record<string, unknown>)[k];
      return isNum(v) ? v : '';
    }),
    w.notes ?? '',
  ]
    .map(v => cell(v, h.decimalComma))
    .join(h.decimalComma ? ';' : ',');
}

export function csvFileName(isCn: boolean): string {
  const d = localYmd(new Date());
  return isCn ? `fitlog-训练记录-${d}.csv` : `fitlog-workouts-${d}.csv`;
}
