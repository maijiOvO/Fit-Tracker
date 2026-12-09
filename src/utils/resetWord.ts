import { Language } from '../../types';

/** 重置确认词：中文「重置」，英文「RESET」 */
const resetWord = (lang: Language): string => (lang === Language.CN ? '重置' : 'RESET');

/** 输入框里打的是不是确认词：首尾空白、大小写不计（手机键盘会自动大写、联想会补空格） */
export const resetWordOk = (input: string, lang: Language): boolean => input.trim().toLowerCase() === resetWord(lang).toLowerCase();
