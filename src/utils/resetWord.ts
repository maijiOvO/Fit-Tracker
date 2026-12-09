import { Language } from '../../types';

/** 重置确认词：中文「重置」，英文「RESET」 */
export const resetWord = (lang: Language): string => (lang === Language.CN ? '重置' : 'RESET');

/** 输入框里打的是不是确认词 */
export const resetWordOk = (input: string, lang: Language): boolean => input === resetWord(lang);
