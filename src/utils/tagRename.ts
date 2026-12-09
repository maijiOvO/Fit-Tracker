/**
 * 内置部位 / 器材改名：改名表是 id → 一个字符串，两种语言共用（改成别的名字两种语言都显示它）。
 * 改回当前语言的默认名＝恢复默认：这条覆盖删掉，两种语言都回各自的默认名；不然默认名被当成用户名存死，
 * 换了语言还是旧语言的字。
 */
import type { Language } from '../../types';
import { translations } from '../../translations';

/** 内置标签在这种语言下的默认名；不是内置的返回 undefined */
export function systemTagName(tid: string, lang: Language): string | undefined {
  const lower = tid.toLowerCase();
  const key = Object.keys(translations).find(k => k.toLowerCase() === lower);
  return key ? (translations as unknown as Record<string, Record<string, string>>)[key][lang] : undefined;
}

/** 改名后的覆盖表。systemName：这个标签的内置默认名（自建标签没有，传 undefined）；新名等于它就删掉这条覆盖 */
export function nextTagOverrides(prev: Record<string, string>, id: string, name: string, systemName: string | undefined): Record<string, string> {
  const next = { ...prev };
  if (systemName !== undefined && name === systemName) delete next[id];
  else next[id] = name;
  return next;
}
