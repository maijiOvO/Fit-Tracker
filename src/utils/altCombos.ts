/**
 * 交替组清单（appPrefs.altCombos）：收录、列出、改、删。清单是「我有哪些交替组」的唯一出处 ——
 * 选动作时行下面的搭配、点行连带的搭档都读它；训练记录只是收录的来源（collectAltCombos）。
 * 条目怎么存、怎么跨设备合并见 services/appPrefs.ts。
 */
import type { AltComboEntry, AltMember } from '../../services/appPrefs';
import type { Exercise, WorkoutSession } from '../../types';
import type { AltCombo } from './prefillSource';
import { memberKeys } from './workbench';

type Card = Pick<Exercise, 'name' | 'variantId' | 'variantName'>;
type List = Record<string, AltComboEntry>;

const keyOf = (m: AltMember) => (m.variantId === undefined ? m.name : `${m.name}\u0001${m.variantId}`);

/** 成员签名（清单的键）：和先后无关，[A,B] 和 [B,A] 是同一种搭配 */
const comboSig =(members: AltMember[]) => members.map(keyOf).sort().join('\n');

/**
 * 几张卡写成清单成员：名字按现在的叫法；做法只在有同名成员时带（左右分记），其余的不带 ——
 * 「宽握卧推 ⇄ 飞鸟」和「卧推 ⇄ 飞鸟」是同一种搭配。同一个成员出现两次只留第一次。
 */
export function comboMembers(
  cards: Card[],
  resolveName: (n: string) => string,
  variantIdOf: (ex: Card) => string | undefined,
): AltMember[] {
  const names = cards.map(c => resolveName(c.name));
  const seen = new Set<string>();
  return cards.flatMap((c, i) => {
    const dup = names.indexOf(names[i]) !== names.lastIndexOf(names[i]);
    const m: AltMember = dup ? { name: names[i], variantId: variantIdOf(c) ?? '', ...(c.variantName ? { variantName: c.variantName } : {}) } : { name: names[i] };
    if (seen.has(keyOf(m))) return [];
    seen.add(keyOf(m));
    return [m];
  });
}

/** 一条新条目（手动新建 / 改成员 / 调顺序 / 收录）：键和值 */
const comboEntry =(members: AltMember[], at: number): [string, AltComboEntry] => [comboSig(members), { members, at }];

/**
 * 把已结束的训练里交替做过的搭配收进清单；没有要改的返回 null（调用方靠它不重复写）。
 * 同一种搭配取 at 大的那条：at＝那场结束的时刻，所以清单里更晚的删除 / 手改压得住更早的训练，之后又这样练了一次才盖过去。
 * 只算有做完的组的成员，够两个才成组。
 */
export function collectAltCombos(
  list: List,
  workouts: WorkoutSession[],
  resolveName: (n: string) => string,
  variantIdOf: (ex: Card) => string | undefined,
): List | null {
  let out = list;
  for (const w of workouts) {
    if (!w.finishedAt && w.status !== 'completed') continue;
    const at = Date.parse(w.finishedAt || w.date);
    if (!Number.isFinite(at)) continue;
    const groups = new Map<string, Exercise[]>();
    for (const e of w.exercises ?? []) {
      if (e.altGroup && e.sets?.some(s => !s.ghost)) groups.set(e.altGroup, [...(groups.get(e.altGroup) ?? []), e]);
    }
    for (const cards of groups.values()) {
      const members = comboMembers(cards, resolveName, variantIdOf);
      if (members.length < 2) continue;
      const [sig, entry] = comboEntry(members, at);
      const had = out[sig];
      if (had && had.at >= at) continue;
      if (out === list) out = { ...list };
      out[sig] = entry;
    }
  }
  return out === list ? null : out;
}

/**
 * 还在的搭配，最近的在前。名字按现在的叫法重认一遍：动作改了名，旧条目和新收录的会落到同一个签名上，留 at 大的
 *（它是删除就不列）。sig 是这条在清单里的键（改、删用）。
 */
export function liveAltCombos(list: List, resolveName: (n: string) => string): { sig: string; entry: AltComboEntry }[] {
  const latest = new Map<string, { sig: string; entry: AltComboEntry }>();
  for (const [sig, e] of Object.entries(list)) {
    const members = e.members.map(m => ({ ...m, name: resolveName(m.name) }));
    const now = comboSig(members);
    const had = latest.get(now);
    if (!had || had.entry.at < e.at) latest.set(now, { sig, entry: { ...e, members } });
  }
  return [...latest.values()].filter(x => !x.entry.gone).sort((a, b) => b.entry.at - a.entry.at);
}

/**
 * 清单里的搭配铺成选动作那边认的样子（键：动作名；每个名字下最近的在前，第 0 种＝点行连带的那一种）。
 * 成员是只有名字和做法的空卡（没有组、没有类型）：底稿和类型由调用方按它最近一次的记录、按动作库去取。
 * 同名组（左 ⇄ 右）在这个名字下只列一次，挂在排在前面的那个成员上。labelOf：调用方传 liftKey。
 */
export function altCombosFromList(
  list: List,
  resolveName: (n: string) => string,
  labelOf: (ex: Exercise) => string,
): Map<string, AltCombo[]> {
  const out = new Map<string, AltCombo[]>();
  for (const { sig, entry } of liveAltCombos(list, resolveName)) {
    const exercises = entry.members.map(
      (m, i): Exercise => ({
        id: `${sig}#${i}`,
        name: m.name,
        category: '',
        sets: [],
        altGroup: sig,
        ...(m.variantId === undefined ? {} : { variantId: m.variantId }),
        ...(m.variantName ? { variantName: m.variantName } : {}),
      }),
    );
    const workout = { id: `combo:${sig}`, date: new Date(entry.at).toISOString(), exercises } as WorkoutSession;
    const keys = memberKeys(exercises, e => e.name, labelOf);
    const listed = new Set<string>();
    exercises.forEach((ex, i) => {
      if (listed.has(ex.name)) return;
      listed.add(ex.name);
      out.set(ex.name, [...(out.get(ex.name) ?? []), { ex, workout, mates: keys.filter((_, j) => j !== i) }]);
    });
  }
  return out;
}

/** 删一条：留一条 gone 的压住旧历史（见 collectAltCombos）。清单里没有这条就原样返回 */
export function dropAltCombo(list: List, sig: string, at: number): List {
  const e = list[sig];
  return e ? { ...list, [sig]: { ...e, at, gone: true } } : list;
}

/**
 * 改一条（成员或先后）：成员变了签名就变，旧签名留成删除、新签名写进去；只调先后签名不变，原地换。
 * sig 传 null＝新建。
 */
export function putAltCombo(list: List, sig: string | null, members: AltMember[], at: number): List {
  const [next, entry] = comboEntry(members, at);
  const base = sig !== null && sig !== next ? dropAltCombo(list, sig, at) : list;
  return { ...base, [next]: entry };
}

/**
 * 撤销 / 重做把清单写回了旧样子之后（before＝写回前，after＝写回后）：变了的条目时刻改成现在，被写没的条目补一条删除。
 * 清单按条目的 at 合并，不重打的话服务器上那份较新的会在下次拉取时把撤销盖回去。没有变化返回 null。
 * after 要先过一遍 collectAltCombos：撤销日志记的是整份首选项，撤销哪一步首选项都会顺带把这期间自动收录的条目写没，
 * 先收回来，剩下的差别才是用户手改的那几条（不先收，它们会被当成用户删的，从此收不回来）。
 */
export function restampAltCombos(before: List, after: List, at: number): List | null {
  let out = after;
  for (const sig of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = after[sig];
    const b = before[sig];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if (out === after) out = { ...after };
    out[sig] = a ? { ...a, at } : { ...b, at, gone: true };
  }
  return out === after ? null : out;
}
