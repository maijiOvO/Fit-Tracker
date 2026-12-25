/**
 * 工作台的「做到哪了」与动作组合（2026-10，demo：docs/demos/set-pointer-alternating.html）
 *
 * 一条规则：全场一个指针，指针以上算练过的，以下是还没练到的（2026-11-23 用户定：不要单独的「做完」，
 * 加了的组就当要做，练到哪只看指针）。
 *   - 组上只记它在指针哪一边：ghost=false 在上面，ghost=true 在下面。指针的位置由它推出来（最后一条
 *     ghost=false 的行之后），所以删组之后它自己落在对的地方，重开工作台（App 被回收）也接得上。
 *     「继续这场」不靠这条推：手动结束时本机留了结束前的工作台快照，10 分钟内原样接回（sessionDate.resumeSource），没有快照才接入册的记录。
 *   - 点组号 / 拖书签＝把指针挪到那儿：上面的行一律记成练过（全零的也算，它只是位置），下面的一律退回。
 *     没点过任何组时指针在第一组上方。训练中的读数（已做几组、卡头容量、实时纪录）只数指针以上的。
 *   - 入不入册另看 willRecord：有数就入册，和指针无关（2026-11 用户定）；不想记的组删掉。
 *   - 旧数据里的 skipped 标记一律当指针以下读，挪指针时顺手剥掉。
 *
 * 动作组合（Exercise.altGroup 相同、在数组里挨着；altName＝组合的名字）把几个动作框在一起，框里的卡和框外的是同一个组件。
 * 组合和单卡的不同：
 *   - 排序、挪动时整个组合是一块（buildCards 的一张「卡」）；
 *   - 组合里的组排成一条线（cardRows）：练过的按实际做的先后（seq），没练的按排的先后（ord）。画的时候照这条线
 *     把每个动作的卡切成一段一段（cardSegments），从上到下就是做的先后，指针只有一个、书签在最后练过那一组下面；
 *   - 没练的那一段只认「第几个轮到哪个动作」：轮到某个动作时做的是它自己 sets 里下一个没练的组，
 *     所以同一个动作的组号在线上永远是顺的，ord 排乱了、缺了都画得出来；
 *   - 点一组：只把它自己那个动作到它为止的组拉到指针前，别的成员保持排的先后（跳着做不把别人记成练过）；
 *     拖书签：线上扫过的都算练过、往回拖的都退回，退回的按做的先后排在没练的最前面；
 *   - 排的先后可以改：整个排成轮换 / 逐个（arrangeGroup），或拖一组（moveLineRow）。进行中的训练改的是没练的那截；
 *     编辑练完的训练全是练过的组，改的是练过的那截；
 *   - 做的先后进历史（recordedExercises）：入册时线上第几个记成 seq，没练的那截的 ord 剥掉。
 * 单个动作的行序＝sets 数组的顺序；拖一组（moveSetRow）换的就是数组里的位置，哪一截能拖同组合。
 *
 * 全部是纯函数：输入 exercises，输出新的 exercises。UI（NewWorkoutTab）只管调用和渲染。
 */
import type { Exercise, SetLog, SubSetLog, WorkoutSession } from '../../types';
import { fromSignedKg, setSign, signedKg } from './load';
import { isValueKey, setHasValue, setIsDraft } from './setValues';

const isPending = (s: SetLog): boolean => !!s.ghost;

/** 这张卡有没有做完的组 */
export const cardHasDone = (ex: Pick<Exercise, 'sets'>): boolean => (ex.sets ?? []).some(s => !s.ghost);

/** 一场里有没有真正做完的组（全是底稿 / 跳过的不算数据） */
export function hasDoneSets(w: Pick<WorkoutSession, 'exercises'>): boolean {
  return (w.exercises ?? []).some(cardHasDone);
}

/**
 * 时间线卡片副行（「练了啥」）：正式区前三个动作，同一个动作只写一次；整场只有热身才列热身。
 * keyOf 是动作的显示名（带做法），由调用方给。
 */
export function timelineHeadNames(w: Pick<WorkoutSession, 'exercises'>, keyOf: (ex: Exercise) => string): string[] {
  const cards = w.exercises ?? [];
  const work = cards.filter(ex => !ex.warm);
  return [...new Set((work.length ? work : cards).map(keyOf))].slice(0, 3);
}

/** 一场里有没有做完的正式组：只做了热身卡的那场不算一次训练（频次目标数的是这个，2026-12-07 用户定） */
export function hasWorkSets(w: Pick<WorkoutSession, 'exercises'>): boolean {
  return (w.exercises ?? []).some(ex => !ex.warm && cardHasDone(ex));
}

export interface WorkbenchCard {
  /** 单个动作＝动作 id；动作组合＝'g:' + 组 id */
  key: string;
  group?: string;
  exIds: string[];
}

export interface RowRef {
  exId: string;
  setId: string;
}

/**
 * 换做法 / 换馆重铺底稿（上架审查 C43）：卡上做完、亲手动过、手加过、计划目标的行（setIsDraft 为假）留在原位，其余底稿原位换成新做法的；
 * 新做法上次多出来的组不接在后面（原来接上去，结束时作为有数的底稿记进这场）；新做法比卡短时多出来的行照留（卡上有保留行就不删短）。
 * 换进来的行沿用原位置的先后号（ord）：轮换着做的组合换做法后还是轮换。一行保留的都没有，就整套换成 fill（也沿用 ord）。
 */
export function refillDraft(sets: SetLog[], fill: SetLog[]): SetLog[] {
  const at = (s: SetLog | undefined, f: SetLog): SetLog => (s?.ord !== undefined ? { ...f, ord: s.ord } : f);
  if (sets.every(setIsDraft)) return fill.map((f, i) => at(sets[i], f));
  return sets.map((s, i) => (!setIsDraft(s) || !fill[i] ? s : at(s, fill[i])));
}

const setWarm = (e: Exercise, warm: boolean): Exercise => {
  if (!!e.warm === warm) return e;
  const { warm: _w, ...rest } = e;
  return (warm ? { ...rest, warm: true } : rest) as Exercise;
};

/** 热身区的卡排在最前（区内顺序不变）；已经排好的回同一个数组 */
export function warmFirst(exs: Exercise[]): Exercise[] {
  const cut = exs.findIndex(e => !e.warm);
  if (cut < 0 || !exs.slice(cut).some(e => e.warm)) return exs;
  return [...exs.filter(e => e.warm), ...exs.filter(e => !e.warm)];
}

/**
 * 把动作组合成员挪到一起（以第一个成员的位置为准），只剩一个成员的组拆掉；
 * 动作组合整组在一个区（跟第一个成员），热身区的卡排在最前。
 * 组名（altName）全组一个：跟第一个有名字的成员，新加进来的成员补上；不在组里的卡不带。
 */
/** 先后号只在组合里有意义：出了组合还带着，再进别的组合会按旧先后乱排 */
function dropOrd(e: Exercise): Exercise {
  if (!e.sets.some(s => s.ord !== undefined)) return e;
  return { ...e, sets: e.sets.map(({ ord: _o, ...s }) => s as SetLog) };
}

function dropSeq(e: Exercise): Exercise {
  return { ...e, sets: e.sets.map(({ seq: _q, ...s }) => s as SetLog) };
}

/**
 * 编辑旧训练时补进来的卡（加进组合的新成员）：待做的行记成做过的，和编辑态加一组（addSetTo）一样。
 * 不发 seq：没号的接在线尾，之后能排轮换、拖先后（编辑态改的是练过的那截）。
 */
export function logAsDone(e: Exercise): Exercise {
  return { ...e, sets: e.sets.map(s => (s.ghost ? (({ fromGhost: _fg, skipped: _sk, ...r }) => ({ ...r, ghost: false }))(s) : s)) };
}

/** 编辑旧训练：组合里不留待做的组。不管从哪条路并进来的，都算补记做过的；没有待做的就原样返回 */
export function doneInGroups(exs: Exercise[]): Exercise[] {
  return exs.some(e => e.altGroup && e.sets.some(isPending)) ? exs.map(e => (e.altGroup ? logAsDone(e) : e)) : exs;
}

export function normalizeGroups(exs: Exercise[]): Exercise[] {
  const count = new Map<string, number>();
  for (const e of exs) if (e.altGroup) count.set(e.altGroup, (count.get(e.altGroup) ?? 0) + 1);
  const nameOf = new Map<string, string>();
  for (const e of exs) if (e.altGroup && e.altName && !nameOf.has(e.altGroup)) nameOf.set(e.altGroup, e.altName);
  const cleaned = exs.map(e => {
    if (e.altGroup && (count.get(e.altGroup) ?? 0) >= 2) {
      const name = nameOf.get(e.altGroup);
      if (e.altName === name) return e;
      const { altName: _n, ...rest } = e;
      return (name ? { ...rest, altName: name } : rest) as Exercise;
    }
    if (!e.altGroup && !e.altName) return dropOrd(e);
    const { altGroup: _g, altName: _n, ...rest } = e;
    return dropOrd(rest as Exercise);
  });
  const out: Exercise[] = [];
  const placed = new Set<string>();
  for (const e of cleaned) {
    if (!e.altGroup) {
      out.push(e);
      continue;
    }
    if (placed.has(e.altGroup)) continue;
    placed.add(e.altGroup);
    out.push(...cleaned.filter(x => x.altGroup === e.altGroup).map(x => setWarm(x, !!e.warm)));
  }
  return warmFirst(out);
}

/** 热身区有几张卡（动作组合算一张）＝位置条上分界线排第几 */
export function warmCardCount(exs: Exercise[]): number {
  const m = byId(exs);
  return buildCards(exs).filter(c => m.get(c.exIds[0])?.warm).length;
}

/**
 * 拖动排序（§12.7）：from / to 是位置条上的行号 —— 每张卡一行，热身卡之后多一行分界线。
 * 卡落在分界线上面就进热身区，下面就回正式区（动作组合整组一起）；分界线自己拖不动。
 */
export function moveCard(exs: Exercise[], from: number, to: number): Exercise[] {
  const m = byId(exs);
  const cs = buildCards(exs);
  const cut = warmCardCount(exs);
  const order: (WorkbenchCard | null)[] = [...cs.slice(0, cut), null, ...cs.slice(cut)];
  const [moved] = order.splice(from, 1);
  if (!moved) return exs;
  order.splice(to, 0, moved);
  const line = order.indexOf(null);
  return order.flatMap((c, i) => (c ? c.exIds.map(id => setWarm(m.get(id)!, i < line)) : []));
}

/**
 * 位置条按动作排的行（长按单卡刊头、动作组合里的动作名）：单卡一行；动作组合＝组头、各成员、组尾；热身卡之后一行分界线。
 * 组尾单占一行：「组里最后一个」和「紧跟在组后面」才是两个落点。
 */
export type ReorderRow = { kind: 'ex'; exId: string } | { kind: 'head' | 'tail'; gid: string } | { kind: 'line' };

export function reorderRows(exs: Exercise[]): ReorderRow[] {
  const cs = buildCards(exs);
  const cut = warmCardCount(exs);
  const rows: ReorderRow[] = [];
  cs.forEach((c, i) => {
    if (i === cut) rows.push({ kind: 'line' });
    const members = c.exIds.map(exId => ({ kind: 'ex' as const, exId }));
    if (c.group) rows.push({ kind: 'head', gid: c.group }, ...members, { kind: 'tail', gid: c.group });
    else rows.push(...members);
  });
  if (cut === cs.length) rows.push({ kind: 'line' });
  return rows;
}

/**
 * 拖一个动作（from / to 是 reorderRows 的行号）：落在组头和组尾之间＝进那个组、排在那一位；落在外面＝单独一张卡
 *（原来的组只剩一个就拆掉）；落在分界线上面＝热身区。组头、组尾、分界线自己拖不动。往满员的组合里拖＝原样返回。
 */
/** 这一拖是不是把动作拖进一个已经满员的别的组合（moveRow 会原样返回；调用方据此给一句提示） */
export function rowDropFull(exs: Exercise[], from: number, to: number): boolean {
  const rows = reorderRows(exs);
  const moved = rows[from];
  if (moved?.kind !== 'ex' || to < 0 || to >= rows.length) return false;
  rows.splice(from, 1);
  rows.splice(to, 0, moved);
  let gid: string | undefined;
  for (const r of rows) {
    if (r === moved) break;
    if (r.kind === 'head') gid = r.gid;
    else if (r.kind !== 'ex') gid = undefined;
  }
  return !!gid && exs.find(e => e.id === moved.exId)?.altGroup !== gid && comboFull(exs, gid);
}

/**
 * 模板工作台（整台非热身的卡就是这个组合）里这一拖会不会让正式区超过 COMBO_MAX：热身卡拖到分界线下面。
 * 只拦「变多」：已经超过的旧组合里换位、往热身区拖都不拦。
 */
export function templateDropFull(exs: Exercise[], from: number, to: number, byRow: boolean): boolean {
  const formal = (list: Exercise[]) => list.filter(e => !e.warm).length;
  const next = byRow ? moveRow(exs, from, to) : moveCard(exs, from, to);
  return formal(next) > COMBO_MAX && formal(next) > formal(exs);
}

export function moveRow(exs: Exercise[], from: number, to: number, editing = false): Exercise[] {
  const rows = reorderRows(exs);
  const moved = rows[from];
  if (moved?.kind !== 'ex' || to === from || to < 0 || to >= rows.length || rowDropFull(exs, from, to)) return exs;
  rows.splice(from, 1);
  rows.splice(to, 0, moved);
  const m = byId(exs);
  let gid: string | undefined;
  let joined: string | undefined;
  let warm = true;
  const out: Exercise[] = [];
  for (const r of rows) {
    if (r.kind === 'line') warm = false;
    else if (r.kind !== 'ex') gid = r.kind === 'head' ? r.gid : undefined;
    else {
      const e = setWarm(m.get(r.exId)!, warm);
      if (r !== moved || e.altGroup === gid) out.push(e);
      else {
        // 换了组：旧组名不带走（排在新组第一个时会被 normalizeGroups 当成新组的名字），新组的名字由它补；
        // 旧组合里的先后号也不带走，按落点重排（下面）。编辑旧训练时 seq 是记录里的局部号（1…n），跨组合不能比：一起剥掉
        const { altGroup: _g, altName: _n, ...rest } = editing ? dropSeq(dropOrd(e)) : dropOrd(e);
        out.push((gid ? { ...rest, altGroup: gid } : rest) as Exercise);
        joined = gid;
      }
    }
  }
  const res = normalizeGroups(out);
  // 拖进的组合本来就是轮换着做的：新成员排在落点上，一起轮；逐个做的不用动（没有先后号的接在线尾）
  return joined && isAlternating(exs, joined, editing) ? arrangeGroup(res, joined, true, editing) : res;
}

export function buildCards(exs: Exercise[]): WorkbenchCard[] {
  const cards: WorkbenchCard[] = [];
  for (const e of exs) {
    const last = cards[cards.length - 1];
    if (e.altGroup && last?.group === e.altGroup) {
      last.exIds.push(e.id);
      continue;
    }
    cards.push(e.altGroup ? { key: `g:${e.altGroup}`, group: e.altGroup, exIds: [e.id] } : { key: e.id, exIds: [e.id] });
  }
  // 只剩一个成员的「组」按单个动作算（normalize 之前的中间态）
  return cards.map(c => (c.group && c.exIds.length < 2 ? { key: c.exIds[0], exIds: c.exIds } : c));
}

/**
 * 把另一场做过的动作并进工作台这场（上架审查 C04）：插在第一张还有待做行的卡前面，
 * 指针以上仍全是做过的行；整场都做完了就接在最后。
 */
export function insertDoneCards(base: Exercise[], incoming: Exercise[]): Exercise[] {
  const card = buildCards(base).find(c => base.some(e => c.exIds.includes(e.id) && e.sets.some(isPending)));
  if (!card) return [...base, ...incoming];
  const at = base.findIndex(e => e.id === card.exIds[0]);
  return [...base.slice(0, at), ...incoming, ...base.slice(at)];
}

const byId = (exs: Exercise[]) => new Map(exs.map(e => [e.id, e]));

const membersOf = (card: WorkbenchCard, exs: Exercise[]): Exercise[] => {
  const m = byId(exs);
  return card.exIds.map(id => m.get(id)).filter(Boolean) as Exercise[];
};

/**
 * 线分两截，读法一样：练过的那截（done）先后号是 seq，没练的那截是 ord。
 * 每一截只认「第几个轮到哪个动作」，轮到谁就拿它 sets 里这一截的下一组。
 */
const inPart = (s: SetLog, done: boolean): boolean => isPending(s) !== done;
const rankOf = (s: SetLog, done: boolean): number | undefined => (done ? s.seq : s.ord);

/** 按「第几个轮到哪个动作」（动作 id 的排列）取出这一截的组 */
function takeRows(members: Exercise[], turns: string[], done: boolean): RowRef[] {
  const queue = new Map(members.map(ex => [ex.id, ex.sets.filter(s => inPart(s, done))]));
  const taken = new Map<string, number>();
  return turns.map(id => {
    const k = taken.get(id) ?? 0;
    taken.set(id, k + 1);
    return { exId: id, setId: String(queue.get(id)![k].id) };
  });
}

/**
 * 这一截轮到谁：有先后号的按先后号；没有的接在同一动作最后一格后面，整个动作都没有就按成员先后排在这一截的末尾。
 * 练过的没有先后号：旧记录、一个做完再做下一个的记录、编辑旧训练时补的组。
 */
function turnsOf(members: Exercise[], done: boolean): string[] {
  const ranked: { id: string; rank: number }[] = [];
  for (const ex of members)
    for (const s of ex.sets) {
      const rank = rankOf(s, done);
      if (inPart(s, done) && rank !== undefined) ranked.push({ id: ex.id, rank });
    }
  // sort 稳定：先后号相同的保持成员、组的先后
  const turns = ranked.sort((a, b) => a.rank - b.rank).map(x => x.id);
  for (const ex of members)
    for (const s of ex.sets) {
      if (!inPart(s, done) || rankOf(s, done) !== undefined) continue;
      const at = turns.lastIndexOf(ex.id);
      if (at < 0) turns.push(ex.id);
      else turns.splice(at + 1, 0, ex.id);
    }
  return turns;
}

/** 轮换着排：从 after（刚做完的那个动作）的下一个成员起，一轮一轮，没组了的跳过 */
function altTurns(members: Exercise[], after: string | undefined, done: boolean): string[] {
  const left = new Map(members.map(ex => [ex.id, ex.sets.filter(s => inPart(s, done)).length]));
  let ids = members.map(ex => ex.id);
  const cut = after ? ids.indexOf(after) : -1;
  if (cut >= 0) ids = [...ids.slice(cut + 1), ...ids.slice(0, cut + 1)];
  const turns: string[] = [];
  while (ids.some(id => left.get(id)! > 0))
    for (const id of ids)
      if (left.get(id)! > 0) {
        turns.push(id);
        left.set(id, left.get(id)! - 1);
      }
  return turns;
}

/** 一张卡（单个动作 / 整个动作组合）的行序＝这张卡里做的先后：指针按它算，组合也按它切段画（规则见文件头） */
function cardRows(card: WorkbenchCard, exs: Exercise[]): RowRef[] {
  const members = membersOf(card, exs);
  if (!card.group || members.length < 2) {
    const ex = members[0];
    return ex ? ex.sets.map(s => ({ exId: ex.id, setId: String(s.id) })) : [];
  }
  return [...takeRows(members, turnsOf(members, true), true), ...takeRows(members, turnsOf(members, false), false)];
}

/** 把组合里一截的组按 line 的先后写回去：各动作 sets 里这一截的那几格按线上的先后重排（数跟着走），并记下先后号 */
function writeLine(exs: Exercise[], card: WorkbenchCard, line: RowRef[], done: boolean): Exercise[] {
  const at = new Map(line.map((r, i) => [`${r.exId}|${r.setId}`, i]));
  const ids = new Set(card.exIds);
  return exs.map(e => {
    if (!ids.has(e.id)) return e;
    const rank = (s: SetLog) => at.get(`${e.id}|${s.id}`)!;
    const part = e.sets.filter(s => inPart(s, done)).sort((a, b) => rank(a) - rank(b));
    let k = 0;
    return {
      ...e,
      sets: e.sets.map(s => {
        if (!inPart(s, done)) return s;
        const x = part[k++];
        // seq 从 1 起：nextSeq 把 0 当没有
        return done ? { ...x, seq: rank(x) + 1 } : { ...x, ord: rank(x) };
      }),
    };
  });
}

const groupCard = (exs: Exercise[], gid: string) => buildCards(exs).find(c => c.group === gid);
const partRows = (card: WorkbenchCard, exs: Exercise[], done: boolean) => cardRows(card, exs).filter(r => inPart(findSet(exs, r)!, done));
const lastDoneEx = (card: WorkbenchCard, exs: Exercise[]) => partRows(card, exs, true).at(-1)?.exId;
/** 轮换从谁起头：没练的那截接着刚做完的往下轮；练过的那截（编辑旧训练）从第一个成员起 */
const altStart = (card: WorkbenchCard, exs: Exercise[], done: boolean) => (done ? undefined : lastDoneEx(card, exs));

/**
 * 组合里的组整个重排：alt＝轮换着做，否则一个做完再做下一个（去掉先后号）。
 * 排的是没练的那截；done＝排练过的那截（编辑练完的训练，那里没有没练的组）。
 */
export function arrangeGroup(exs: Exercise[], gid: string, alt: boolean, done = false): Exercise[] {
  const card = groupCard(exs, gid);
  if (!card) return exs;
  if (!alt) return exs.map(e => (e.altGroup === gid ? (done ? dropSeq(e) : dropOrd(e)) : e));
  const members = membersOf(card, exs);
  const turns = altTurns(members, altStart(card, exs, done), done);
  return turns.length ? writeLine(exs, card, takeRows(members, turns, done), done) : exs;
}

/** 这一截现在是不是轮换着排的（至少两个动作有组） */
export function isAlternating(exs: Exercise[], gid: string, done = false): boolean {
  const card = groupCard(exs, gid);
  if (!card) return false;
  const members = membersOf(card, exs);
  const turns = turnsOf(members, done);
  const alt = altTurns(members, altStart(card, exs, done), done);
  return new Set(turns).size > 1 && turns.every((id, i) => id === alt[i]);
}

/** 拖一组：from / to 是它在这个组合这一截里排第几（另一截的不参与） */
export function moveLineRow(exs: Exercise[], gid: string, from: number, to: number, done = false): Exercise[] {
  const card = groupCard(exs, gid);
  if (!card) return exs;
  const line = partRows(card, exs, done);
  if (from === to || !line[from] || !line[to]) return exs;
  const [moved] = line.splice(from, 1);
  line.splice(to, 0, moved);
  return writeLine(exs, card, line, done);
}

/**
 * 单个动作的卡里拖一组：from / to 是它在这张卡这一截里排第几（哪一截同 moveLineRow）。
 * 单卡的先后就是 sets 的顺序，不记先后号。排计划时组合里的成员也走这里：计划不存组合里做的先后。
 */
export function moveSetRow(exs: Exercise[], exId: string, from: number, to: number, done = false): Exercise[] {
  const ex = exs.find(e => e.id === exId);
  const part = ex?.sets.filter(s => inPart(s, done)) ?? [];
  if (!ex || from === to || !part[from] || !part[to]) return exs;
  const [moved] = part.splice(from, 1);
  part.splice(to, 0, moved);
  let k = 0;
  const sets = ex.sets.map(s => (inPart(s, done) ? part[k++] : s));
  return exs.map(e => (e === ex ? { ...e, sets } : e));
}

export interface CardSegment {
  exId: string;
  /** 这一段画这个动作 sets 里的哪几组（下标） */
  idxs: number[];
  /** 这个动作的第一段（带完整卡头） */
  head: boolean;
}

/** 一张卡按行序切成的段：连着做的同一个动作一段。单个动作就是一段；组合里一个组都没有的成员也占一段（卡头和「添加组」得有地方放） */
export function cardSegments(card: WorkbenchCard, exs: Exercise[]): CardSegment[] {
  const m = byId(exs);
  const segs: CardSegment[] = [];
  for (const r of cardRows(card, exs)) {
    const idx = m.get(r.exId)!.sets.findIndex(s => String(s.id) === r.setId);
    const last = segs[segs.length - 1];
    if (last?.exId === r.exId) last.idxs.push(idx);
    else segs.push({ exId: r.exId, idxs: [idx], head: false });
  }
  for (const id of card.exIds) if (!segs.some(s => s.exId === id)) segs.push({ exId: id, idxs: [], head: false });
  for (const id of card.exIds) segs.find(s => s.exId === id)!.head = true;
  return segs;
}

export function flatRows(exs: Exercise[]): (RowRef & { cardKey: string })[] {
  return buildCards(exs).flatMap(c => cardRows(c, exs).map(r => ({ ...r, cardKey: c.key })));
}

export function findSet(exs: Exercise[], r: RowRef): SetLog | undefined {
  return exs.find(e => e.id === r.exId)?.sets.find(s => String(s.id) === r.setId);
}

/** 全场点过几组＝指针进度（底栏计数、拖书签的落定提示共用；不是入册数，入册看 willRecord） */
export function doneCount(exs: Exercise[]): number {
  return exs.reduce((n, e) => n + e.sets.filter(s => !isPending(s)).length, 0);
}

/** 指针以上有几行（全场扁平序）＝最后一条「不是待做」的行之后 */
export function pointerIndex(exs: Exercise[]): number {
  const flat = flatRows(exs);
  for (let i = flat.length - 1; i >= 0; i--) {
    const s = findSet(exs, flat[i]);
    if (s && !isPending(s)) return i + 1;
  }
  return 0;
}

/** 指针画在哪个动作的第几条缝（gap=0 是它第一组之前，gap=k 是第 k 组之后）：指针正上方那一组的下面 */
export function pointerSeam(exs: Exercise[]): { exId: string; gap: number } | null {
  if (!exs.length) return null;
  const P = pointerIndex(exs);
  const flat = flatRows(exs);
  if (P === 0) {
    // 第一张卡是组合：线上第一组不一定是第一个成员的
    const first = exs[0].altGroup ? exs.find(e => e.id === flat[0]?.exId) : undefined;
    return { exId: first && first.altGroup === exs[0].altGroup ? first.id : exs[0].id, gap: 0 };
  }
  const r = flat[P - 1];
  const ex = exs.find(e => e.id === r.exId)!;
  return { exId: r.exId, gap: ex.sets.findIndex(x => String(x.id) === r.setId) + 1 };
}

/** 默认选中：指针下面第一条待做 */
export function nextPendingRow(exs: Exercise[]): RowRef | null {
  const flat = flatRows(exs);
  const P = pointerIndex(exs);
  for (let i = P; i < flat.length; i++) {
    const s = findSet(exs, flat[i]);
    if (s && isPending(s)) return { exId: flat[i].exId, setId: flat[i].setId };
  }
  return null;
}

/** 新的先后号：比现有的都大（时间戳，跨重开也单调） */
export function nextSeq(exs: Exercise[]): number {
  let max = 0;
  for (const e of exs) for (const s of e.sets) if (s.seq && s.seq > max) max = s.seq;
  return Math.max(Date.now(), max + 1);
}

/**
 * 做完：剥掉工作台上的待做标记。改过的格子（touched，含递减档的）留着 —— 做完的组上它不显示也不参与跟随，
 * 只为拖书签退回待做时还认得「这组改过数」，不再被前面的组带着跟；入册时 recordedExercises 统一剥掉。
 */
function asDone(s: SetLog, seq: number): SetLog {
  const { fromGhost: _fg, skipped: _sk, ...rest } = s;
  return { ...rest, ghost: false, seq };
}

function patchSet(exs: Exercise[], r: RowRef, fn: (s: SetLog) => SetLog): Exercise[] {
  return exs.map(e =>
    e.id !== r.exId ? e : { ...e, sets: e.sets.map(s => (String(s.id) === r.setId ? fn(s) : s)) },
  );
}

/** 加一组接在最后；make 拿到这个动作和它原来的最后一组 */
export function addSet(exs: Exercise[], exId: string, make: (ex: Exercise, last: SetLog | undefined) => SetLog): Exercise[] {
  return exs.map(e => (e.id !== exId ? e : { ...e, sets: [...e.sets, make(e, e.sets[e.sets.length - 1])] }));
}

/** 删一组：剩下没练的组标 added，这张卡不再当没动过的底稿 */
export function removeSet(exs: Exercise[], r: RowRef): Exercise[] {
  return exs.map(e =>
    e.id === r.exId ? { ...e, sets: e.sets.filter(s => String(s.id) !== r.setId).map(s => (s.ghost ? { ...s, added: true } : s)) } : e,
  );
}

/** 删一档递减 / 递增 */
export const removeSubSet = (exs: Exercise[], r: RowRef, subId: string): Exercise[] =>
  patchSet(exs, r, s => ({ ...s, subSets: (s.subSets ?? []).filter(x => x.id !== subId) }));

/** 把一张卡（它的全部成员）整块挪到数组的 at 位置（at 按挪走之后的数组算） */
function moveCardBlock(exs: Exercise[], card: WorkbenchCard, at: (rest: Exercise[]) => number): Exercise[] {
  const ids = new Set(card.exIds);
  const block = exs.filter(e => ids.has(e.id));
  const rest = exs.filter(e => !ids.has(e.id));
  const i = Math.max(0, Math.min(at(rest), rest.length));
  return [...rest.slice(0, i), ...block, ...rest.slice(i)];
}

/** rowCard 整张挪到当前卡下面；还没开始（没有当前卡）就挪到最前面 */
function bringCardToPointer(exs: Exercise[], rowCard: WorkbenchCard, ptrCard: WorkbenchCard | null): Exercise[] {
  if (!ptrCard) return moveCardBlock(exs, rowCard, () => 0);
  const lastId = ptrCard.exIds[ptrCard.exIds.length - 1];
  return moveCardBlock(exs, rowCard, rest => rest.findIndex(e => e.id === lastId) + 1);
}

/** 指针此刻所在的卡（它正上方那一行所在的卡）；指针在最上面时为 null */
function pointerCard(exs: Exercise[]): WorkbenchCard | null {
  const P = pointerIndex(exs);
  if (P === 0) return null;
  const key = flatRows(exs)[P - 1].cardKey;
  return buildCards(exs).find(c => c.key === key) ?? null;
}

export type TapOutcome =
  /** 指针挪到了这一组正下方 */
  | 'moved'
  /** 指针本来就在这一组下面（编辑旧训练时点记录里的组也是）：只选中，什么都不改 */
  | 'select'
  | 'noop';

export interface TapResult {
  exs: Exercise[];
  outcome: TapOutcome;
}

/**
 * 点组号：**指针落到这一组正下方**，往回点也一样（2026-11-23 用户定：点哪组指针就在哪组下面，没有别的逻辑）。
 * 点的是指针下面、另一张卡上的组（练一半换动作）：那张卡整张挪到当前卡下面（还没开始就挪到最前），
 * 卡片顺序就是实际练的顺序；当前卡剩下的组跟着落在指针上面。动作组合整个算一张卡：组合里来回点不挪卡，
 * 也不碰别的成员（movePointerTo）。
 * 选中（组号实心、操作条改哪一组）由 UI 记：被点的那组就是选中的。
 */
export function tapSetNum(exs: Exercise[], r: RowRef): TapResult {
  const at = flatRows(exs).findIndex(x => x.exId === r.exId && x.setId === r.setId);
  if (at < 0) return { exs, outcome: 'noop' };
  const P = pointerIndex(exs);
  if (at === P - 1) return { exs, outcome: 'select' };
  let next = exs;
  // 待做的卡被拖到练过的卡上面时，它的待做行在指针上面：也整张挪到指针处再标做完，不把下面练过的组退回待做（B38 B-05）
  if (at >= P || isPending(findSet(exs, r)!)) {
    const cards = buildCards(exs);
    const rowCard = cards.find(c => c.exIds.includes(r.exId))!;
    const ptrCard = pointerCard(exs);
    if ((ptrCard ?? cards[0]).key !== rowCard.key) next = bringCardToPointer(exs, rowCard, ptrCard);
  }
  const idx = next.find(e => e.id === r.exId)!.sets.findIndex(x => String(x.id) === r.setId);
  return { exs: movePointerTo(next, r.exId, idx + 1), outcome: 'moved' };
}

/**
 * 编辑旧训练时点组号（2026-10-15）：**只动被点的这一组，不挪卡、不动别的组。**
 * 练完的训练没有「练到哪了」：指针停在最后一组下面，套 tapSetNum 会把点到的旧组当成「指针往上挪」——
 * 后面的组全退到指针下面，页面上像没练过。记录里的组只选中，用来改数；编辑时新加的组点一下并进记录的样子。
 */
export function tapSetNumEditing(exs: Exercise[], r: RowRef): TapResult {
  const s = findSet(exs, r);
  if (!s) return { exs, outcome: 'noop' };
  if (!s.ghost) return { exs, outcome: 'select' };
  return { exs: patchSet(exs, r, x => asDone(x, nextSeq(exs))), outcome: 'moved' };
}

/**
 * 改值时随 updates 一起传的标记（不落进组里）：
 *   - holdFollow：打字中途。只改这一格，这组自己的递减档先不动 —— 打 150 会先经过 1、15，
 *     逐键平移会让下面的档一路跳，减到 0 以下还会被截掉，差值就丢了。
 *   - followFrom：打完（离开输入框 / 回车）。按「聚焦时的值 → 现在的值」的总差值平移一次。
 *     sub 是递减档下标，不写＝母组。
 *   - followVal：重量以外的格子打完。按「聚焦时的值 → 现在的值」带一次后面的组（打 12 会先经过 1，逐键带会把原来是 1 的组吸进来）。
 * 横拖和 ±5 每档都是小步，不带标记，逐档实时带。
 */
export type SetUpdate = Partial<SetLog> & {
  holdFollow?: boolean;
  followFrom?: { kg: number; sub?: number };
  followVal?: { key: string; from: number };
  /** 只管这一组：自己的递减链照常保持差值，后面的组不带（「改成能挂的」逐组各写一笔，setWrite.snapOthers） */
  noCarry?: boolean;
};

/**
 * 改一组的值：默认**只改这一组，别的组一律不变**（2026-11-23 用户定，真机练下来改一组带动后面几组反而要逐组改回去）。
 * 首选项里按记录项打开「带动后面的组」（2026-11-30 用户定，follow＝打开了的记录项的键）之后，这个动作里后面
 * 「在指针下面、这一格没手改过」的组跟着变，跟着变的不记 touched：
 *   - 重量：保持差值，这组 +5 后面都 +5，原值不同的也跟（金字塔整体平移），各自带着自己的递减档；空着的组（0）不跟。
 *   - 次数、时长、距离、速度、自建记录项：原值和这组改之前一样才跟。
 *   - 改的是做完的组、它后面还有做完的组时一律不跟（回头改组 1 的手误不该带着组 3、4 挪）。
 *   - 改某一档递减、只换号（辅助 ⇄ 负重）不带后面的组。
 *
 * 同一组里的递减链仍然保持差值：
 *   - 母组重量变了，它自己的递减档一起挪（60→55→50 改成 70 → 70→65→60）；档上手改过的重量不动。
 *   - 只换号（辅助 ⇄ 负重），自己的档保持差值跟过去。
 *   - 改第 j 档的重量，它下面没改过的档一起挪（60→50→40 改第一档成 45 → 60→45→35）。
 */
/**
 * 「杠铃片」馆档案（2026-10-18）：被母组带着平移的递减档，平移完再吸到最近能挂的重量。
 * 给的是带符号 kg → 带符号 kg；不传（纯数字的动作、workbench-check）就是纯平移。
 * 被改的那一行自己照原样（打的数照原样记）。
 */
export type SnapFor = (ex: Exercise) => ((kgSigned: number) => number) | null;

export function applySetUpdate(exs: Exercise[], r: RowRef, raw: SetUpdate, snapFor?: SnapFor, follow?: ReadonlySet<string>): Exercise[] {
  const { holdFollow, followFrom, followVal, noCarry, ...updates } = raw;
  return exs.map(e => {
    if (e.id !== r.exId) return e;
    const snap = snapFor?.(e) ?? undefined;
    const i = e.sets.findIndex(s => String(s.id) === r.setId);
    if (i < 0) return e;
    const before = e.sets[i];
    const edited = { ...before, ...updates };
    // 用户改了重量 / 号：这一组不再是「从上一次纯换算来的」—— 切单位时从当前值换，不回到上一次的原值。
    // 只看 touched 不够：做完会剥掉 touched，退回之后又成了「没改过」（审查 2026-10-18）
    if ('weight' in updates || 'bodyweightMode' in updates) {
      edited.draftAuto = false;
      edited.checkWeight = false;
      delete edited.want;
    }
    if (updates.subSets) {
      // 按 id 比：删掉中间一档后后面的档整体前移，按下标比会把没改过的档误判成改过
      const old = new Map((before.subSets ?? []).map(o => [o.id, o] as const));
      edited.subSets = updates.subSets.map(sub => {
        const o = old.get(sub.id);
        if (!o || (o.weight === sub.weight && o.bodyweightMode === sub.bodyweightMode)) return sub;
        const { want: _w, ...rest } = sub;
        return { ...rest, draftAuto: false, checkWeight: false };
      });
    }
    const sets = [...e.sets];
    sets[i] = edited;

    // 带动后面的组（见上）：只动在指针下面、这一格没手改过的
    const frozen = !before.ghost && e.sets.slice(i + 1).some(x => !x.ghost);
    const carries = (key: string) => !!follow?.has(key) && !frozen && !noCarry;
    const carryWeight = (shift: number, signed: boolean, snapF?: (kg: number) => number) => {
      if (!shift || !carries('weight')) return;
      for (let k = i + 1; k < sets.length; k++) {
        const s = sets[k];
        if (!s.ghost || s.touched?.weight || (!signed && !(Number(s.weight) > 0) && s.want === undefined)) continue;
        sets[k] = shiftSubs(shiftRow(s, shift, e, signed, undefined, snapF), s, shift, e, signed, snapF);
      }
    };
    const valueOf = (s: SetLog, key: string) => Number((s as unknown as Record<string, unknown>)[key]) || 0;
    const carryValue = (key: string, from: number) => {
      const to = valueOf(edited, key);
      if (from === to || !carries(key)) return;
      for (let k = i + 1; k < sets.length; k++) {
        const s = sets[k];
        if (s.ghost && !s.touched?.[key] && valueOf(s, key) === from) sets[k] = { ...s, [key]: to };
      }
    };
    if (followVal) {
      carryValue(followVal.key, followVal.from);
      return { ...e, sets };
    }

    // 打完结算：值已经在打字时写进去了，这里只按总差值带这一组自己的递减档（和后面的组）
    if (followFrom) {
      if (followFrom.sub === undefined) {
        const signed = !!edited.bodyweightMode;
        const kg = rowKg(signed, edited, e);
        sets[i] = shiftSubs(edited, edited, kg - followFrom.kg, e, signed, typedSnap(snap, kg), followFrom.kg);
        carryWeight(kg - followFrom.kg, signed, typedSnap(snap, kg));
      } else {
        const j = followFrom.sub;
        const sub = edited.subSets?.[j];
        if (sub) {
          const signed = sub.bodyweightMode !== undefined;
          const kg = rowKg(signed, sub, e, edited);
          const oldKgs = rowKgs(edited, e, signed);
          oldKgs[j + 1] = followFrom.kg;
          sets[i] = shiftLowerSubs(edited, j, kg - followFrom.kg, e, signed, oldKgs, typedSnap(snap, kg));
        }
      }
      return { ...e, sets };
    }

    // 重量的变化量（rowKg：带正负的卡按带符号的 kg，跨过 0 也算得对；不带的按看到的数）：这一组的递减档平移这么多
    // 带号＝带正负的卡写的：不带正负的卡补丁里是 bodyweightMode: undefined（清旧号），不能按 in 算成带正负
    const signedUpd = updates.bodyweightMode !== undefined;
    const shift = 'weight' in updates && !holdFollow ? rowKg(signedUpd, edited, e) - rowKg(signedUpd, before, e) : 0;
    if (shift) sets[i] = shiftSubs(edited, before, shift, e, signedUpd, snap);
    carryWeight(shift, signedUpd, snap);
    if (!holdFollow) for (const key of Object.keys(updates)) if (key !== 'weight' && isValueKey(key)) carryValue(key, valueOf(before, key));
    if (signedUpd && !('weight' in updates)) {
      // 只换号：自己的递减档保持差值跟过去（辅助 20 → 辅助 25 换成负重 20 → 负重 15），不是留在原地差出 45
      sets[i] = shiftSubs(edited, before, signedKg(edited, e) - signedKg(before, e), e, true, snap);
    }
    if (updates.subSets && !holdFollow) sets[i] = cascadeEditedSub(sets[i], before, e, snap);
    return { ...e, sets };
  });
}

/** 改了某一档的重量：同一组里它下面没改过的档保持差值一起挪（2026-10-25 用户定：60→50→40 改第一档成 45 → 60→45→35） */
function cascadeEditedSub(s: SetLog, before: SetLog, ex: Exercise, snap?: (kg: number) => number): SetLog {
  const olds = before.subSets ?? [];
  const subs = s.subSets ?? [];
  if (olds.length !== subs.length) return s;
  const j = subs.findIndex((nu, k) => olds[k].id === nu.id && signedKg(nu, ex, s) !== signedKg(olds[k], ex, before));
  if (j < 0) return s;
  const signed = subs[j].bodyweightMode !== undefined;
  const shift = rowKg(signed, subs[j], ex, s) - rowKg(signed, olds[j], ex, before);
  return shiftLowerSubs(s, j, shift, ex, signed, rowKgs(before, ex, signed), snap);
}

/**
 * 一组里第 j 档下面、重量没改过的档平移 shift（同一组的递减链保持差值）。
 * 带不带正负看改的那一档：带正负的卡写重量总带着号，不带的卡写的是 bodyweightMode: undefined（setWrite.weightFromShown）
 */
function shiftLowerSubs(
  s: SetLog, j: number, shift: number, ex: Exercise, signed: boolean, oldKgs: number[], snap?: (kg: number) => number,
): SetLog {
  if (!shift || !s.subSets) return s;
  const subSets = s.subSets.map((sub, k) =>
    k <= j || sub.touched?.weight ? sub : shiftRow(sub, shift, ex, signed, s, snap),
  );
  return holdTouchedSubs({ ...s, subSets }, oldKgs, ex, signed, j + 1);
}

/**
 * 一行的 kg，差值、平移、比方向都在这个数上算。带正负的卡：带符号的 kg；不带的卡：看到的数，
 * 组上从底稿抄来的旧号不算（D9 审查：按 signedKg 算，母组还记着辅助 50 时改成 55，差值成了 105，档 40 跳到 145）
 */
const rowKg = (signed: boolean, x: SetLog | SubSetLog, ex: Exercise, parent?: SetLog): number =>
  signed ? signedKg(x, ex, parent) : Number(x.weight) || 0;

/** 一组各行的 kg（rowKg）：[母组, 第 1 档, 第 2 档 …] */
const rowKgs = (s: SetLog, ex: Exercise, signed: boolean): number[] =>
  [rowKg(signed, s, ex), ...(s.subSets ?? []).map(x => rowKg(signed, x, ex, s))];

/** 手打的数不在格子上（snap 会挪它）：跟着的组原样平移，不吸格 —— 打 61.2 后面就是 61.2，不是 61.25（2026-11-18 用户定） */
const typedSnap = (snap: ((kg: number) => number) | undefined, typedKg: number) =>
  snap && Math.abs(snap(typedKg) - typedKg) < 1e-6 ? snap : undefined;

/**
 * 手改过的档不跟着平移，但上一行越过它时不让方向翻过来（母组降到递减档下面，标签会变成「递增」）：
 * 贴着上一行，本来的数记在 want 里，上一行让开了就回去（2026-11-18）。只看第 from 档及以后。
 * oldKgs＝改之前各行的数（rowKgs），用来认它本来是递减还是递增。
 */
function holdTouchedSubs(next: SetLog, oldKgs: number[], ex: Exercise, signedCard: boolean, from = 0): SetLog {
  if (!next.subSets?.length || oldKgs.length !== next.subSets.length + 1) return next;
  let prevNew = rowKg(signedCard, next, ex);
  let changed = false;
  const subSets = next.subSets.map((sub, k) => {
    const cur = rowKg(signedCard, sub, ex, next);
    let out = sub;
    if (k >= from && sub.touched?.weight) {
      const target = sub.want ?? cur;
      // 正贴着上一行（有 want）：本来的方向＝它想去的那一边的反面
      const dir = sub.want !== undefined ? -Math.sign(sub.want - oldKgs[k]) : Math.sign(cur - oldKgs[k]);
      const crossed = dir !== 0 && Math.sign(target - prevNew) === -dir;
      const v = crossed ? prevNew : target;
      if (v !== cur || crossed !== (sub.want !== undefined)) {
        const { want: _w, ...rest } = sub;
        const signed = signedCard && (!!sub.bodyweightMode || !!next.bodyweightMode || v < 0);
        // 不带正负的卡：档上的旧号一并清掉（同 shiftRow）
        const w = signed ? fromSignedKg(v) : { weight: Math.max(0, v), bodyweightMode: undefined };
        out = { ...rest, ...w, ...(crossed ? { want: target } : {}) };
        changed = true;
      }
    }
    prevNew = rowKg(signedCard, out, ex, next);
    return out;
  });
  return changed ? { ...next, subSets } : next;
}

/**
 * 一组（或一档）的重量平移 shift（带符号的 kg）：带正负的负荷连号一起写，普通重量不低于 0。
 * 被 0 截住的记下本来该是多少（want，工作台专用）：20→10 的递减，母组改成 5 再改回 20，档回到 10 而不是 15。
 * signed：这一下是不是带正负的卡写的。不带的卡上，档上从底稿抄来的旧号一并清掉、按看到的数平移
 * （原来按号平移：母组 50 → 55，记着辅助 40 的档反倒变成 35；2026-11-24 作者定，审查第 19 批）。
 */
function shiftRow<T extends SetLog | SubSetLog>(
  x: T, shift: number, ex: Exercise, signed: boolean, parent?: SetLog, snap?: (kg: number) => number,
): T {
  const { want, ...rest } = x;
  // 被带着平移过就不再是「从上一次纯换算来的」：切单位时从当前值重算，不再回到上一次的原值
  if (signed) {
    const target = (want ?? signedKg(x, ex, parent)) + shift;
    return { ...rest, ...fromSignedKg(snap ? snap(target) : target), draftAuto: false } as T;
  }
  const { bodyweightMode: _b, ...plain } = rest;
  const target = (want ?? (Number(x.weight) || 0)) + shift;
  if (target < 0) return { ...plain, weight: 0, draftAuto: false, want: target } as T;
  return { ...plain, weight: Math.max(0, snap ? snap(target) : target), draftAuto: false } as T;
}

/**
 * 带正负的动作里一组的号（审查 C6）：组上写了按组；重量是 0 的组（没有号可言）沿用这个动作里
 * 前面最近一组有重量的号 —— 0 的组打正数，辅助 20 后面接着记辅助；前面都没有重量按动作实例（旧数据整场一个号）。
 */
export function carrySign(ex: Exercise, s: SetLog): -1 | 1 {
  if (Number(s.weight) > 0) return setSign(s, ex);
  const i = ex.sets.findIndex(x => x.id === s.id);
  for (let k = i - 1; k >= 0; k--) if (Number(ex.sets[k].weight) > 0) return setSign(ex.sets[k], ex);
  return setSign(s, ex);
}

/**
 * 母组从 prev 变成 next：没改过重量的递减档平移 shift；改过的不动，除非母组越过了它（holdTouchedSubs）。
 * oldParentKg：prev 已经是新值时（打字结算）另给。
 */
function shiftSubs(
  next: SetLog, prev: SetLog, shift: number, ex: Exercise, signed: boolean, snap?: (kg: number) => number, oldParentKg?: number,
): SetLog {
  if (!shift || !next.subSets?.length) return next;
  const oldKgs = rowKgs(prev, ex, signed);
  if (oldParentKg !== undefined) oldKgs[0] = oldParentKg;
  const subSets = next.subSets.map(sub => (sub.touched?.weight ? sub : shiftRow(sub, shift, ex, signed, prev, snap)));
  return holdTouchedSubs({ ...next, subSets }, oldKgs, ex, signed);
}

export function isJustDone(exs: Exercise[], r: RowRef): boolean {
  const P = pointerIndex(exs);
  if (P === 0) return false;
  const f = flatRows(exs)[P - 1];
  const s = findSet(exs, r);
  return !!s && !s.ghost && f.exId === r.exId && f.setId === r.setId;
}

/**
 * 把指针挪到某个动作的第 gap 条缝（点组号、拖书签共用）：这张卡前面的卡一律记成练过，后面的卡一律退回（值保留）。
 * 全零的行也照记 —— 它只表示指针在哪一边，入不入册另看 willRecord。这张卡自己：
 *   - 单个动作：缝上面的记成练过，下面的退回。
 *   - 动作组合里的成员：缝上面那一组还没练 → 这个动作到它为止的组记成练过，别的成员不动（组合里可以来回做）；
 *     那一组练过了（往回挪）→ 组合里在它之后做的都退回；gap 0 → 从这个动作第一组起、之后做的都退回。
 *     sweep（拖书签）：按组合的线算，缝上面的一律练过、下面的一律退回，和单个动作一样。
 * 组合里退回的组按原来做的先后排在没练的最前面（keepReturnedOrder）。
 */
export function movePointerTo(exs: Exercise[], exId: string, gap: number, sweep = false): Exercise[] {
  const cards = buildCards(exs);
  const ci = cards.findIndex(c => c.exIds.includes(exId));
  const ex = exs.find(e => e.id === exId);
  if (ci < 0 || !ex) return exs;
  const card = cards[ci];
  const before = new Set(cards.slice(0, ci).flatMap(c => c.exIds));
  const keyOf = (id: string, st: SetLog) => `${id}|${st.id}`;
  let above: Set<string>;
  const rows = cardRows(card, exs);
  if (!card.group) above = new Set(ex.sets.slice(0, gap).map(st => keyOf(exId, st)));
  else if (sweep) {
    const target = ex.sets[Math.max(0, gap - 1)];
    const at = target ? rows.findIndex(r => r.exId === exId && r.setId === String(target.id)) : -1;
    above = new Set(rows.slice(0, at < 0 ? 0 : gap > 0 ? at + 1 : at).map(r => `${r.exId}|${r.setId}`));
  } else {
    const doneRows = rows.filter(r => !isPending(findSet(exs, r)!));
    const target = gap > 0 ? ex.sets[gap - 1] : ex.sets.find(st => !isPending(st));
    const at = target ? doneRows.findIndex(r => r.exId === exId && r.setId === String(target.id)) : -1;
    const kept = gap > 0 && at < 0 ? doneRows : doneRows.slice(0, at < 0 ? doneRows.length : gap > 0 ? at + 1 : at);
    above = new Set(kept.map(r => `${r.exId}|${r.setId}`));
    if (gap > 0 && at < 0) for (const st of ex.sets.slice(0, gap)) above.add(keyOf(exId, st));
  }
  // 先后号按行序发：前面的卡先，这张卡里按它的线（组合里书签扫过几个动作时，记下的先后就是线上的先后）
  let seq = nextSeq(exs);
  const seqOf = new Map<string, number>();
  for (const e of exs) if (before.has(e.id)) for (const st of e.sets) if (isPending(st)) seqOf.set(keyOf(e.id, st), seq++);
  for (const r of rows) if (above.has(`${r.exId}|${r.setId}`) && isPending(findSet(exs, r)!)) seqOf.set(`${r.exId}|${r.setId}`, seq++);
  const up = (id: string, st: SetLog) => (isPending(st) ? asDone(st, seqOf.get(keyOf(id, st))!) : st);
  const down = (st: SetLog): SetLog => {
    if (isPending(st)) return st;
    const { seq: _q, skipped: _sk, ...rest } = st;
    return { ...rest, ghost: true };
  };
  const inCard = new Set(card.exIds);
  const next = exs.map(e => {
    const sets = e.sets.map(st => (before.has(e.id) || (inCard.has(e.id) && above.has(keyOf(e.id, st))) ? up(e.id, st) : down(st)));
    return sets.every((st, i) => st === e.sets[i]) ? e : { ...e, sets };
  });
  return keepReturnedOrder(exs, next);
}

/** 组合里从练过退回没练的组：按原来做的先后排在这个组合没练的最前面（不然退回的按动作归堆，排好的先后就丢了） */
function keepReturnedOrder(prev: Exercise[], next: Exercise[]): Exercise[] {
  let out = next;
  for (const card of buildCards(next)) {
    if (!card.group) continue;
    const stillPending = (r: RowRef) => isPending(findSet(next, r)!);
    const rows = cardRows(card, prev).filter(stillPending);
    const back = rows.filter(r => !isPending(findSet(prev, r)!));
    if (back.length) out = writeLine(out, card, [...back, ...rows.filter(r => !back.includes(r))], false);
  }
  return out;
}

/* ── 动作组合 ─────────────────────────────────────────────── */

let groupSeq = 0;
// 带自增计数：复制为今天、从计划开练在同一个同步循环里连着建几个组，时间戳相同，只靠 3 位随机会撞号、两组被并成一组（审查 gap-4#5）。
// 前面的 `_` 防随机段不足 3 位时和计数拼在一起撞号
export const newGroupId = () => `alt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}_${(groupSeq++).toString(36)}`;

/**
 * 一个动作组合最多几个成员（2026-12-08 用户定：十几个动作的腹肌循环要放得下）。只拦「往里加」：
 * 已经超过的旧组合照常打开、照常练，不拆不截。
 */
export const COMBO_MAX = 15;

export const comboFull = (exs: Exercise[], gid: string): boolean => exs.filter(e => e.altGroup === gid).length >= COMBO_MAX;

/** 成员色只有五种（五套强调色，index.css 的 --member-1..5），超过五个成员时循环；字母不循环，所以字母才是唯一的那个 */
const MEMBER_COLORS = 5;

/** 组合里第 i 个成员（从 0 数）的标记：字母和第几种颜色。跟着位置走，不存进数据 */
export const memberMark = (i: number): { letter: string; slot: number } => ({
  letter: String.fromCharCode(65 + i),
  slot: (i % MEMBER_COLORS) + 1,
});

/**
 * 把几个动作合成一个动作组合（已经在组里的沿用那个组）。成员挨着放在最靠前那个的位置，顺序按数组原顺序。
 * 合完超过 COMBO_MAX＝原样返回。
 * editing＝编辑旧训练：新并进来的把 seq 剥掉，接在线尾。它单独一张时点出来的号没法和组合里的比（同 moveRow）；组合里原有的不动。
 */
export function groupExercises(exs: Exercise[], exIds: string[], editing = false): Exercise[] {
  const ids = new Set(exIds);
  const existing = exs.find(e => ids.has(e.id) && e.altGroup)?.altGroup;
  const gid = existing ?? newGroupId();
  // 已在组里的成员连同整组一起算
  const all = new Set([...ids, ...exs.filter(e => e.altGroup && e.altGroup === existing).map(e => e.id)]);
  // 往里加才拦：已经超限的旧组合原样重排不算
  if (all.size > COMBO_MAX && all.size > exs.filter(e => e.altGroup && e.altGroup === existing).length) return exs;
  const first = exs.findIndex(e => all.has(e.id));
  const members = exs
    .filter(e => all.has(e.id))
    .map(e => ({ ...(editing && !(existing && e.altGroup === existing) ? dropSeq(e) : e), altGroup: gid }));
  const rest = exs.filter(e => !all.has(e.id));
  const at = exs.slice(0, first).filter(e => !all.has(e.id)).length;
  return normalizeGroups([...rest.slice(0, at), ...members, ...rest.slice(at)]);
}

/**
 * 「和哪个组合」的候选：和这张卡同一个区的别的卡。整组的区跟第一个成员、热身卡排在最前，
 * 正式卡和热身卡成组会让整组（连做完的组）变成热身。合起来超过 COMBO_MAX 的不列。
 */
export function pairableCards(exs: Exercise[], exId: string): WorkbenchCard[] {
  const warm = !!exs.find(e => e.id === exId)?.warm;
  const own = buildCards(exs).find(c => c.exIds.includes(exId))?.exIds.length ?? 1;
  return buildCards(exs).filter(
    c => !c.exIds.includes(exId) && !!exs.find(e => e.id === c.exIds[0])?.warm === warm && c.exIds.length + own <= COMBO_MAX,
  );
}

/**
 * 加进来的卡落进本场：cards 按组合里的先后，已经带好组 id 和组名；本场已有的（按卡 id 认）并进这个组，
 * 整组放在最靠前那张已有的位置，一张已有的都没有就追加在末尾。只有一张、不带组 id 的就是加一张单卡。
 * 往本场已有的组合里加、合完超过 COMBO_MAX＝原样返回（一张都不加）。editing 同 groupExercises。
 */
export function placeCards(exs: Exercise[], cards: Exercise[], editing = false): Exercise[] {
  const { altGroup, altName } = cards[0];
  const here = new Map(exs.map(e => [e.id, e]));
  // 往本场已有的组合里加才拦；新的组 id 是打开清单里现成的组合，超限的旧条目照常带进来
  const had = altGroup ? exs.filter(e => e.altGroup === altGroup).length : 0;
  if (had && had + cards.filter(c => here.get(c.id)?.altGroup !== altGroup).length > COMBO_MAX) return exs;
  const ids = new Set(cards.map(c => c.id));
  const at = exs.findIndex(e => ids.has(e.id));
  // 已有的取本场此刻那张，只换组 id 和组名
  const members = cards.map(c => {
    const own = here.get(c.id);
    return own ? { ...(editing ? dropSeq(own) : own), altGroup, ...(altName ? { altName } : {}) } : c;
  });
  const rest = exs.filter(e => !ids.has(e.id));
  return normalizeGroups(at < 0 ? [...rest, ...members] : [...rest.slice(0, at), ...members, ...rest.slice(at)]);
}

/** 给动作组合起名 / 改名；空的＝去掉名字 */
export function renameGroup(exs: Exercise[], gid: string, name: string): Exercise[] {
  const altName = name.trim();
  return exs.map(e => {
    if (e.altGroup !== gid) return e;
    const { altName: _n, ...rest } = e;
    return (altName ? { ...rest, altName } : rest) as Exercise;
  });
}

/**
 * 移出组合：这个动作的组带着状态变回一张单独的卡，放在动作组合下面。
 * editing＝编辑旧训练：seq 是记录里的局部号，出了组合再并进别的组合没法和人家比，一起剥掉（进行中的 seq 是时间戳，带着）。
 */
export function removeFromGroup(exs: Exercise[], exId: string, editing = false): Exercise[] {
  const ex = exs.find(e => e.id === exId);
  if (!ex?.altGroup) return exs;
  const gid = ex.altGroup;
  const { altGroup: _g, altName: _n, ...bare } = ex;
  const single = editing ? dropSeq(bare as Exercise) : bare;
  const rest = exs.filter(e => e.id !== exId);
  const lastIdx = rest.map(e => e.altGroup).lastIndexOf(gid);
  rest.splice(lastIdx + 1, 0, single as Exercise);
  return normalizeGroups(rest);
}

/** 拆开：每个成员还原成单独的卡，按各自第一次出现在这张卡的线（cardRows）上的先后排；editing 同 removeFromGroup */
export function splitGroup(exs: Exercise[], gid: string, editing = false): Exercise[] {
  const members = exs.filter(e => e.altGroup === gid);
  if (!members.length) return exs;
  const card = groupCard(exs, gid);
  const line = card ? cardRows(card, exs) : [];
  const first = (e: Exercise) => {
    const at = line.findIndex(r => r.exId === e.id);
    return at < 0 ? Number.POSITIVE_INFINITY : at;
  };
  const ordered = [...members]
    .sort((a, b) => first(a) - first(b))
    .map(e => {
      const { altGroup: _g, altName: _n, ...rest } = e;
      return (editing ? dropSeq(rest as Exercise) : rest) as Exercise;
    });
  const at = exs.findIndex(e => e.altGroup === gid);
  const rest = exs.filter(e => e.altGroup !== gid);
  return [...rest.slice(0, at), ...ordered, ...rest.slice(at)];
}

/**
 * 这组结束训练 / 保存修改时入不入册（2026-11 用户定）：卡上有数的组都入册，不论点没点过组号；全零的不入册。
 * 组号的「做完」只管指针和选中。不想记的组删掉（行尾删除）。
 */
export function willRecord(s: SetLog): boolean {
  // 值字段表在 setValues：速度、自定义记录项也算数（上架审查 C21）
  return setHasValue(s);
}

/**
 * 入册的样子：只留 willRecord 的组，剥掉工作台标记；一组都不剩的动作整个丢掉，只剩一个成员的动作组合拆掉。
 * prefillFrom / prefillGym / prefillIds 只服务工作台眉批；fromGhost（已停写）、touched、added 都是工作台上的标记，不跟进历史。
 * 动作组合里做的先后进历史（2026-12-08）：入册的组都算练过，线上第几个就记成 seq（从 1 起），编辑这场时照它画、照它改；
 * 一个做完再做下一个的不记（和旧记录一个样子，打开不会被判成改过）。组合外的组不带 seq。
 * 结束训练、保存修改、判「编辑态改没改」共用这一份；刊末页的组数也从它来。
 */
export function recordedExercises(exercises: Exercise[] | undefined): Exercise[] {
  const kept = normalizeGroups(
    (exercises ?? []).map(ex => ({ ...ex, sets: (ex.sets ?? []).filter(willRecord) })).filter(ex => ex.sets.length > 0),
  );
  const turn = new Map<string, number>();
  for (const card of buildCards(kept)) {
    if (!card.group) continue;
    const line = cardRows(card, kept);
    const plain = membersOf(card, kept).flatMap(ex => ex.sets.map(() => ex.id));
    if (line.every((r, i) => r.exId === plain[i])) continue;
    line.forEach((r, i) => turn.set(`${r.exId}|${r.setId}`, i + 1));
  }
  return kept.map(ex => {
    const { prefillFrom: _pf, prefillGym: _pg, prefillIds: _pi, ...rest } = ex;
    return {
      ...rest,
      sets: ex.sets.map(s => {
        const { fromGhost: _fg, touched: _t, ...bare } = stripWorkbenchSet({ ...s, ghost: false });
        const seq = turn.get(`${ex.id}|${s.id}`);
        const set = seq ? { ...bare, seq } : bare;
        return set.subSets?.length ? { ...set, subSets: set.subSets.map(({ touched: _st, ...sub }) => sub) } : set;
      }),
    };
  });
}

/** 键排好序、去掉 undefined 和 ghost:false 的 JSON：工作台改了又改回去时，对象的键序 / 显式 false 会变，内容没变 */
function stableJson(v: unknown): string {
  return JSON.stringify(v, (k, val) => {
    if (k === 'ghost' && !val) return undefined;
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return Object.fromEntries(Object.keys(val).sort().map(key => [key, (val as Record<string, unknown>)[key]]));
    }
    return val;
  });
}

/** 编辑旧训练「改没改」的比较键：只看会进库的东西（recordedExercises）。编辑草稿槽也拿它认原记录变没变（resumableEditDraft） */
export function editKey(w: WorkoutSession): string {
  return stableJson({
    title: w.title ?? '',
    date: w.date,
    gym: w.gym ?? null,
    notes: w.notes ?? '',
    // 现在没人写 tags，但草稿槽里存着旧版算出的键：去掉这一项，升级那一刻没保存的编辑就接不回了
    tags: w.tags ?? [],
    exercises: recordedExercises(w.exercises),
  });
}

/**
 * 没选部位、也没手打标题时的兜底标题。
 *
 * 原先写死 `Workout ${new Date().toLocaleDateString()}`：中文模式下刊头是英文单词，
 * 而日期又跟着【浏览器】的 locale 走而不是 App 的语言设置 —— 两头都不对。
 * 现在词和日期都由 lang 决定。标题是存进库里的数据，之后不再随语言切换而变，
 * 这符合「记下来的就是当时那句」的直觉。
 */
function defaultWorkoutTitle(isCn: boolean, now: Date = new Date()): string {
  return isCn
    ? `训练 ${now.toLocaleDateString('zh-CN')}`
    : `Workout ${now.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })}`;
}

const DEFAULT_TITLE_CN = /^训练\s+\d{4}\/\d{1,2}\/\d{1,2}$/;
const DEFAULT_TITLE_EN = /^Workout\s+[A-Za-z]{3,4}\.?\s+\d{1,2},\s+\d{4}$/;

/**
 * 是不是 defaultWorkoutTitle 生成的兜底标题（审查 C95）。只认格式、不按日期精确比对 ——
 * 换过时区的设备上，存下的日期和按现在时区重算的对不上；中英两种都认，不看当前界面语言
 */
export const isDefaultTitle = (title: string | undefined): boolean =>
  !!title && (DEFAULT_TITLE_CN.test(title) || DEFAULT_TITLE_EN.test(title));

/** 这场结束了没有。旧记录有的只写了 status */
export const isFinished = (w: Pick<WorkoutSession, 'finishedAt' | 'status'>): boolean => !!w.finishedAt || w.status === 'completed';

/** 用户自己起的标题：兜底格式的（isDefaultTitle）算没写，其余去首尾空白。组合名、开练标题别把「训练 日期」当成名字 */
export const userTitle = (title: string | undefined): string => (isDefaultTitle(title) ? '' : (title ?? '').trim());

/** 改了日期，兜底标题跟着换成新日期（保持原来的语言）；用户自己起的标题原样返回 */
export const retitleForDate = (title: string, date: Date): string =>
  isDefaultTitle(title) ? defaultWorkoutTitle(DEFAULT_TITLE_CN.test(title), date) : title;

/** 入册的标题（结束、自动收尾、保存编辑）：首尾空白去掉，没写的补兜底「训练 日期」 */
export const benchEndedText = (title: string, isCn: boolean): string =>
  isCn ? `进行中的「${title}」已结束，记进时间线` : `"${title}" has been finished and saved to your timeline`;
export const recordedTitle = (title: string, isCn: boolean, date: string): string => title?.trim() || defaultWorkoutTitle(isCn, new Date(date));

/**
 * 一场要入册的样子（不含 status / finishedAt，由写库的一方补）：只留 willRecord 的组、补缺省标题和日期；按哪条计划练的（fromSchedule）在这场身上，原样带着。
 * 一组可入册的都没有就是 null。手动结束和自动收尾（WorkoutContext.settle*）共用这一份，口径不会分叉。
 */
export function toRecorded(w: WorkoutSession, opts: { isCn: boolean }): WorkoutSession | null {
  const exercises = recordedExercises(w.exercises);
  if (exercises.length === 0) return null;
  const date = w.date || new Date().toISOString();
  return {
    ...w,
    exercises,
    title: recordedTitle(w.title, opts.isCn, date),
    date,
  };
}

/**
 * 没点结束的场自动收尾后的样子：和手动结束同一个 toRecorded，结束时刻＝最后改动；null＝一组有数的都没有，删掉。
 * 规则 5（2026-12-08）：开了场就走也照数记，不看有没有点过组号。
 */
export function settledSession(w: WorkoutSession, lastChange: number, opts: { isCn: boolean }): WorkoutSession | null {
  const rec = toRecorded(w, opts);
  if (!rec) return null;
  return { ...rec, status: 'completed', finishedAt: new Date(lastChange).toISOString(), updatedAt: new Date().toISOString() };
}

/** 剥掉组和递减档共有的工作台标记（types.WorkbenchFields） */
function stripFields<T extends SetLog | SubSetLog>(x: T) {
  const { prefillRef: _pr, draftAuto: _da, checkWeight: _cw, want: _wa, signWas: _sw, ...rest } = x;
  return rest;
}

export function stripWorkbenchSet<T extends SetLog>(s: T): T {
  const { skipped: _sk, seq: _q, ord: _o, added: _ad, fromPlan: _fp, ...rest } = stripFields(s);
  return (rest.subSets?.length ? { ...rest, subSets: rest.subSets.map(stripFields) } : rest) as T;
}

/**
 * 这张卡带不带正负变了（训练中改了器材 / 阻力、换了做法）：没做完、重量没手改过的组（递减档一起）跟着改。
 * 不带了：号收进 signWas、prefillRef 取绝对值，看到 50 就记 50；改回带正负时原样拿回来
 * —— 设置里换器材、再把阻力点回自重是两下，中间那一下不能把辅助变成加重。没有可改的返回原数组。
 */
export function reghostForSign(sets: SetLog[], signed: boolean): SetLog[] {
  let changed = false;
  const flip = <T extends SetLog | SubSetLog>(x: T): T => {
    if (x.touched?.weight) return x;
    const from = signed ? x.signWas : x.bodyweightMode;
    if (!from) return x;
    changed = true;
    const { bodyweightMode: _b, signWas: _w, ...rest } = x;
    const dir = signed && from === 'assisted' ? -1 : 1;
    return {
      ...rest,
      ...(signed ? { bodyweightMode: from } : { signWas: from }),
      ...(x.prefillRef ? { prefillRef: { ...x.prefillRef, kg: dir * Math.abs(x.prefillRef.kg) } } : {}),
    } as T;
  };
  const next = sets.map(s => {
    if (!s.ghost) return s;
    const row = flip(s);
    return row.subSets?.length ? { ...row, subSets: row.subSets.map(flip) } : row;
  });
  return changed ? next : sets;
}
