/**
 * 动作组合清单（appPrefs.altCombos）：收录、列出、改、删。清单是「我有哪些动作组合」的唯一出处 ——
 * 选动作时行下面的动作组合菜单、点行连带的搭档都读它；训练记录只是收录的来源（collectAltCombos）。
 * 进清单的只有起了名字的组合（2026-12-08 用户定：名字＝要留；临时并的组不留）。没名字的在结束训练时问一次（unsavedCombos）。
 * 条目怎么存、怎么跨设备合并见 services/appPrefs.ts。
 */
import { isAltCombo, type AltComboEntry, type AltMember } from '../../services/appPrefs';
import type { Exercise, ScheduledWorkout, WorkoutSession } from '../../types';
import type { AltCombo } from './prefillSource';
import { memberKeys } from './workbench';

type Card = Pick<Exercise, 'name' | 'variantId' | 'variantName'>;
type GroupCard = Card & Pick<Exercise, 'altName'>;
type List = Record<string, AltComboEntry>;

const keyOf = (m: AltMember) => (m.variantId === undefined ? m.name : `${m.name}\u0001${m.variantId}`);

/** 成员签名（清单的键）：和先后无关，[A,B] 和 [B,A] 是同一种搭配 */
const comboSig = (members: AltMember[]) => members.map(keyOf).sort().join('\n');

/**
 * 清单成员按现在的叫法和做法重认。成员的做法有三种：没写＝不分做法（手建的、2026-12-08 之前收的）；'' ＝标准；其余＝指定的做法。
 * 没写的留着不写，除非组里有同名成员（左右分记，只能靠做法分开）或者这个名字已经并进别的动作当了做法。同一个成员出现两次只留第一次。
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
    const vid = variantIdOf(c);
    const m: AltMember =
      dup || c.variantId !== undefined || vid !== undefined
        ? { name: names[i], variantId: vid ?? '', ...(c.variantName ? { variantName: c.variantName } : {}) }
        : { name: names[i] };
    if (seen.has(keyOf(m))) return [];
    seen.add(keyOf(m));
    return [m];
  });
}

/**
 * 训练卡 / 计划行写成成员：一律带做法，没写的就是标准（2026-12-08 用户定：同一练法才算同一个组合，
 * 「宽握卧推 ⇄ 飞鸟」和「卧推 ⇄ 飞鸟」是两种）。
 */
const cardMembers = (cards: Card[], resolveName: (n: string) => string, variantIdOf: (ex: Card) => string | undefined) =>
  comboMembers(cards.map(c => ({ ...c, variantId: variantIdOf(c) ?? '' })), resolveName, variantIdOf);

/** 两组成员是不是同一种搭配：个数一样，逐个对得上（名字一样；两边都写了做法的做法也一样）。和先后无关 */
function sameMembers(a: AltMember[], b: AltMember[]): boolean {
  if (a.length !== b.length) return false;
  const rest = [...b];
  return a.every(m => {
    const i = rest.findIndex(x => x.name === m.name && (x.variantId === undefined || m.variantId === undefined || x.variantId === m.variantId));
    if (i >= 0) rest.splice(i, 1);
    return i >= 0;
  });
}

/** 一条新条目（手动新建 / 改成员 / 调顺序 / 收录）：键和值 */
const comboEntry =(members: AltMember[], at: number, name?: string): [string, AltComboEntry] => [comboSig(members), { members, at, ...(name ? { name } : {}) }];

/**
 * 把已结束的训练里起了名字的动作组合收进清单；没有要改的返回 null（调用方靠它不重复写）。
 * 同一种搭配取 at 大的那条：at＝那场结束的时刻，所以清单里更晚的删除 / 手改压得住更早的训练，之后又起着名字练了一次才盖过去。
 * 只算有做完的组的成员，够两个才成组。先后跟较晚的那一场。
 * 没名字的组不新建条目：清单里有这一种（还在的）就只记一次「最近」，名字留清单里原来的；没有、删过的都不管。
 */
export function collectAltCombos(
  list: List,
  workouts: WorkoutSession[],
  resolveName: (n: string) => string,
  variantIdOf: (ex: Card) => string | undefined,
): List | null {
  let out = list;
  const put = (sig: string, e: AltComboEntry) => {
    if (out === list) out = { ...list };
    out[sig] = e;
  };
  // 不带做法的条目（见 comboMembers）签名和带做法的对不上，要按成员比；清单一改就重认
  let live: { of: List; rows: ReturnType<typeof liveAltCombos> } | null = null;
  const loose = (members: AltMember[], sig: string) => {
    if (live?.of !== out) live = { of: out, rows: liveAltCombos(out, resolveName, variantIdOf) };
    return live.rows.filter(x => x.sig !== sig && sameMembers(x.entry.members, members));
  };
  for (const w of workouts) {
    if (!w.finishedAt && w.status !== 'completed') continue;
    const at = Date.parse(w.finishedAt || w.date);
    if (!Number.isFinite(at)) continue;
    const groups = new Map<string, GroupCard[]>();
    for (const e of w.exercises ?? []) {
      if (e.altGroup && e.sets?.some(s => !s.ghost)) groups.set(e.altGroup, [...(groups.get(e.altGroup) ?? []), e]);
    }
    for (const cards of groups.values()) {
      const named = cards.find(c => typeof c.altName === 'string' && c.altName.trim())?.altName;
      const [sig, entry] = comboEntry(cardMembers(cards, resolveName, variantIdOf), at, named);
      // 读首选项那一层不认的条目不收（不够两个成员、脏的训练行带来的空名字 / 不是字符串的做法 id）：
      // 写进去读不回来，下一遍还当它是新的，收录就和自己的写入打转
      if (!isAltCombo(entry)) continue;
      const had = out[sig];
      if (had && had.at >= at) continue;
      if (!entry.name) {
        // 照旧模板练的、复制旧训练来的、连带进来的没名字条目：清单里起的名字留着。要去掉名字在清单里改
        if (had && !had.gone) put(sig, had.name ? { ...entry, name: had.name } : entry);
        else if (!had) for (const x of loose(entry.members, sig)) if (x.entry.at < at) put(x.sig, { ...out[x.sig], at });
        continue;
      }
      // 起了名的这一条带着做法；清单里不带做法、成员一样的那条没名字或者同名，就是它的旧样子，让位。
      // 时刻相同也让：那是旧版本从同一场收的（不让就同一个组合列两条，删一条时另一条被 hideAltCombosOf 一起带走）
      for (const x of loose(entry.members, sig)) if (x.entry.at <= at &&(!x.entry.name || x.entry.name === entry.name)) put(x.sig, { ...out[x.sig], at, gone: true });
      put(sig, entry);
    }
  }
  return out === list ? null : out;
}

/**
 * 还在的搭配，最近的在前。成员按现在的叫法和做法重认一遍（和收录同一个口径）：动作改了名、并进了别的动作当做法，
 * 旧条目和新收录的会落到同一个签名上，留 at 大的（它是删除就不列）；重认之后不够两个不同成员的不列。
 * 同一时刻的两条留着的那条赢：调先后时旧键写成删除、新键写进去是同一刻（putAltCombo），撤销重打也是（restampAltCombos）。
 * sig 是这条在清单里的键（改、删用）。
 */
export function liveAltCombos(
  list: List,
  resolveName: (n: string) => string,
  variantIdOf: (ex: Card) => string | undefined,
): { sig: string; entry: AltComboEntry }[] {
  const latest = new Map<string, { sig: string; entry: AltComboEntry }>();
  for (const [sig, e] of Object.entries(list)) {
    const members = comboMembers(e.members, resolveName, variantIdOf);
    if (members.length < 2) continue;
    const now = comboSig(members);
    const had = latest.get(now);
    if (!had || had.entry.at < e.at || (had.entry.at === e.at && had.entry.gone && !e.gone)) latest.set(now, { sig, entry: { ...e, members } });
  }
  return [...latest.values()].filter(x => !x.entry.gone).sort((a, b) => b.entry.at - a.entry.at);
}

/**
 * 用户看到的「动作组合」的一条（2026-12-06 用户定：原来的训练模板和动作组合是同一种东西，合成一个列表）。
 * 两个来源：计划表里存着的一份（tpl，原来的模板：能带逐组目标、做法、热身、备注）和清单里从训练收录的（只有成员和先后）。
 * 清单里的一条只要动过手（编辑、开练、排到某天）就存成计划表里的一份，清单那条标删除；之后清单只管「练过就收进来」。
 * key：列表里认这一条用（存着的＝它的 id，收录的＝签名）；entry.members：不算热身的成员（存着的一份每个都带做法，清单里的见 comboMembers）。
 */
export interface ComboItem {
  key: string;
  entry: AltComboEntry;
  tpl?: ScheduledWorkout;
}

/**
 * 全部动作组合，最近的在前。清单里和存着的某一份成员一样、或者名字一样的不另列（那是照它练出来的：
 * 整套做完签名一样，少做了一个签名不同但框的名字还是它），它的时刻算作那一份的「最近」。
 */
export function comboItems(
  templates: ScheduledWorkout[],
  list: List,
  resolveName: (n: string) => string,
  variantIdOf: (ex: Card) => string | undefined,
): ComboItem[] {
  const saved = templates.map(tpl => {
    const members = cardMembers(tpl.exercises.filter(r => !r.warm), resolveName, variantIdOf);
    const name = tpl.title?.trim();
    return { tpl, members, name, at: Date.parse(tpl.updatedAt) || 0 };
  });
  const loose: ComboItem[] = [];
  for (const { sig, entry } of liveAltCombos(list, resolveName, variantIdOf)) {
    const owner = saved.find(s => sameMembers(s.members, entry.members)) ?? (entry.name ? saved.find(s => s.name === entry.name) : undefined);
    if (owner) owner.at = Math.max(owner.at, entry.at);
    else loose.push({ key: sig, entry });
  }
  return [
    ...saved.map(({ tpl, members, name, at }): ComboItem => ({ key: tpl.id, tpl, entry: { members, at, ...(name ? { name } : {}) } })),
    ...loose,
  ].sort((a, b) => b.entry.at - a.entry.at);
}

/**
 * 结束训练时要问「存不存」的组合（2026-12-08 用户定）：没名字、不在热身区、做了的成员够两个，
 * 而且和哪一个存过的组合成员都不一样 —— 多一个、少一个、换了做法都算新的；先后、组数、记录项不看。
 * 起了名的不在这里：收录会把它带进清单。cards：这一场要入册的卡。
 */
export function unsavedCombos(
  cards: Exercise[],
  items: ComboItem[],
  resolveName: (n: string) => string,
  variantIdOf: (ex: Card) => string | undefined,
): { gid: string; members: AltMember[] }[] {
  const groups = new Map<string, Exercise[]>();
  for (const e of cards) {
    if (e.altGroup && !e.warm && e.sets?.some(s => !s.ghost)) groups.set(e.altGroup, [...(groups.get(e.altGroup) ?? []), e]);
  }
  return [...groups].flatMap(([gid, g]) => {
    if (g.some(c => c.altName?.trim())) return [];
    const members = cardMembers(g, resolveName, variantIdOf);
    return members.length < 2 || items.some(x => sameMembers(x.entry.members, members)) ? [] : [{ gid, members }];
  });
}

/**
 * 删掉存着的一份之后：清单里照它练出来的那些（成员一样的、名字一样的）一起标删除，成员一样的那条没有也补一条删除 ——
 * 不然它一删，历史里照它练过的那几场马上又被收录进来。之后又这样练了一次才回来（同 dropAltCombo）。
 */
export function hideAltCombosOf(list: List, members: AltMember[], name: string | undefined, at: number): List {
  let out = list;
  const drop = (sig: string, e: AltComboEntry) => {
    if (out === list) out = { ...list };
    out[sig] = { ...e, at, gone: true };
  };
  for (const [sig, e] of Object.entries(list)) if (!e.gone && ((name && e.name === name) || sameMembers(e.members, members))) drop(sig, e);
  if (members.length >= 2) drop(comboSig(members), { members, at });
  return out;
}

/**
 * 组合铺成选动作那边认的样子（键：动作名；每个名字下最近的在前；只有一种时点行连带的就是它，几种时选动作列表让用户在菜单里选）。
 * 成员是只有名字和做法的空卡（没有组、没有类型）：底稿和类型由调用方按它最近一次的记录、按动作库去取。
 * 同名组（左 ⇄ 右）在这个名字下只列一次，挂在排在前面的那个成员上。labelOf：调用方传 liftKey。
 * 能连带的只有起了名字的（2026-12-08 用户定）；动作库里删掉了的成员跳过，剩不到两个就没有可连带的。
 */
export function altCombosFromItems(
  items: ComboItem[],
  labelOf: (ex: Exercise) => string,
  isDeleted: (name: string) => boolean,
): Map<string, AltCombo[]> {
  const out = new Map<string, AltCombo[]>();
  for (const { key: sig, entry } of items) {
    if (!entry.name) continue;
    const members = entry.members.filter(m => !isDeleted(m.name));
    if (members.length < 2) continue;
    const exercises = members.map(
      (m, i): Exercise => ({
        id: `${sig}#${i}`,
        name: m.name,
        category: '',
        sets: [],
        altGroup: sig,
        altName: entry.name,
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
 * sig 传 null＝新建。不够两个成员不写（写进去读的时候会被丢掉，旧的那条却已经标成删除）。
 * name：这一条的名字，空的＝没有名字（改成员、调先后时调用方把原来的名字传回来）。
 */
export function putAltCombo(list: List, sig: string | null, members: AltMember[], at: number, name?: string): List {
  if (members.length < 2) return list;
  const [next, entry] = comboEntry(members, at, name?.trim());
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
