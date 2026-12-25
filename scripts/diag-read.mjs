#!/usr/bin/env node
/**
 * 读手机导出的诊断日志（首选项 →「导出诊断日志」，原生 DiagLog 写的），按「每次回前台」切段，每段一行，异常的标 [!]。
 *
 *   node scripts/diag-read.mjs <fitlog-diag-*.txt> [--all]
 *
 * 默认只打印异常段和它前后各一段；--all 全打。判读表见 docs/manual-check.md「锁屏回来全灰时怎么取证」。
 * 「异常」= 出帧超过 1 秒或没出帧、探测没回话或往返超过 1 秒、页面说自己 hidden、rAF 不跑、
 * 戳了好几下页面一点没变、连着几下短按没出 click（点不动，看自救到第几档）、窗口截图几乎单色 / 截不到、按了音量键标记、截图单色后自动重画（看救没救回来）、触摸补探后没出帧、整个进程被冻结过、主线程卡住、渲染进程重建、回来后没下文就冷启动、上一个进程被系统结束。
 * 段有两种开头：back to front（从后台回来）、refocus（回来后焦点被系统浮层抢走又拿回来）。
 */
import { readFileSync } from 'node:fs';

const [file, ...flags] = process.argv.slice(2);
if (!file) {
  console.error('用法：node scripts/diag-read.mjs <fitlog-diag-*.txt> [--all]');
  process.exit(1);
}
const all = flags.includes('--all');

const LINE = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}) (.*)$/;
const lines = readFileSync(file, 'utf8').split(/\r?\n/).map(l => l.match(LINE)).filter(Boolean).map(m => ({ at: m[1], msg: m[2] }));

/** 段：从「back to front」到下一次 pause / create；冷启动单独成段 */
const segs = [];
let cur = null;
const open = (at, kind) => {
  cur = { at, kind, frame: null, noFrame: false, probes: [], sent: 0, touchSent: 0, touchFrames: [], snaps: [], heals: [], unsticks: [], stale: 0, vols: 0, touches: 0, ups: 0, cancels: 0, backs: 0, events: [], firstTouch: null, openAtPause };
  openAtPause = false;
  cur.snaps.push(...preSnaps);
  paused = false;
  preSnaps = [];
  segs.push(cur);
};
/** 上一次进后台时手指还没抬起（pause touch-open）：记到下一段头上，那一段才是可能点不动的 */
let openAtPause = false;
/** 恢复时那张截图（snap -）落在 back to front 之前：先攒着，开段时并进去 */
let preSnaps = [];
let paused = false;
for (const { at, msg } of lines) {
  if (msg.startsWith('create ')) {
    open(at, 'cold');
    cur.events.push(msg);
    continue;
  }
  if (msg === 'back to front' || msg === 'refocus') {
    open(at, msg === 'refocus' ? 'refocus' : 'resume');
    continue;
  }
  if (msg === 'pause touch-open') openAtPause = true;
  if (msg === 'touch closed at pause') openAtPause = 'closed';
  if (msg.startsWith('pause')) paused = true;
  if (!cur) continue;
  let m;
  if ((m = msg.match(/^frame (\d+)ms$/))) cur.frame = +m[1];
  else if (msg.startsWith('no frame')) cur.noFrame = true;
  else if (/^probe \d+ sent/.test(msg)) {
    cur.sent++;
    if (msg.endsWith(' touch')) cur.touchSent++;
  } else if ((m = msg.match(/^probe \d+ frame (\d+)ms$/))) cur.touchFrames.push(+m[1]);
  else if ((m = msg.match(/^probe (\d+) rtt=(\d+)ms (.*)$/))) {
    let body = null;
    try {
      body = JSON.parse(m[3]);
    } catch {
      body = { raw: m[3] };
    }
    cur.probes.push({ n: +m[1], rtt: +m[2], ...body });
  } else if (/^touch up /.test(msg)) cur.ups++;
  else if (/^touch cancel /.test(msg)) cur.cancels++;
  else if ((m = msg.match(/^touch \+(\d+)ms/))) {
    cur.touches++;
    if (cur.firstTouch === null) cur.firstTouch = +m[1];
  } else if (msg === 'key back') cur.backs++;
  else if (msg === 'key vol') cur.vols++;
  else if (msg.startsWith('stale touch ')) cur.stale++;
  else if ((m = msg.match(/^unstick (.*)$/))) cur.unsticks.push(m[1]);
  // 重画之后的下一张截图就是它的结果
  else if ((m = msg.match(/^heal (\d) (\w+)$/))) cur.heals.push({ how: m[2], next: cur.snaps.length });
  else if ((m = msg.match(/^snap (\S+) (.*)$/))) {
    const u = m[2].match(/^uni=(\d+) dom=(#\w+) mid=(#\w+)$/);
    (m[1] === '-' && paused ? preSnaps : cur.snaps).push(u ? { at: m[1], uni: +u[1], dom: u[2], mid: u[3] } : { at: m[1], err: m[2] });
  }
  else if (/^(render gone|terminate|recreate|rescue skipped|prev exit|trim |no bridge|stall |main blocked|main back|env )/.test(msg)) cur.events.push(msg);
}

/** 和 MainActivity 的 FLAT_UNI 同一个数：改一处两处一起改 */
const SNAP_UNI = 97;

/** 不算异常的退出：手动清后台、装新包、渲染进程用完回收 */
const BENIGN_EXIT = /reason=(USER_REQUESTED|PACKAGE_)|SwipeUpClean|ISOLATED NOT NEEDED/;

/**
 * 只按「页面画没画、回没回话」判异常。开弹窗、按返回键、戳得多都是正常操作，单独出现不标（2026-11-28 第一份真机日志里全是这种误报）。
 * 唯一的例外是「戳了好几下、页面一点没变」：网页在画但点不动，正是要抓的那种。
 * 同类的还有：原生收到按下、网页却没收到 touchstart；上次进后台时手指还按着没收尾。
 */
function judge(s, next) {
  const why = [];
  if (s.kind !== 'cold') {
    if (s.noFrame) why.push('6 秒没出帧');
    else if (s.frame === null && s.sent > 0) why.push('一直没出帧');
    else if (s.frame > 1000) why.push(`出帧慢 ${s.frame}ms`);
    const lost = s.sent - s.probes.length;
    if (lost > 0) why.push(`${lost}/${s.sent} 次探测没回话`);
    const slow = s.probes.filter(p => p.rtt > 1000);
    if (slow.length) why.push(`${slow.length} 次探测往返超 1 秒（最慢 ${Math.max(...slow.map(p => p.rtt))}ms）`);
    if (s.probes.some(p => p.v && p.v !== 'visible')) why.push('页面说自己不在前台（visibilityState≠visible）');
    if (s.probes.some(p => p.raf === 0)) why.push('有两次探测之间 rAF 没跑');
    const looks = new Set(s.probes.map(p => `${p.c}|${p.fx}|${p.dlg}`));
    if (s.touches + s.backs >= 4 && s.probes.length >= 3 && looks.size === 1) {
      why.push(`戳了 ${s.touches} 下、返回 ${s.backs} 次，页面一点没变（中心=${s.probes[0].c}${s.probes[0].fx ? ` fixed=${s.probes[0].fx}` : ''}）`);
    }
    // 网页侧计数（2026-11-30 起的包才有 t）：取最后一次探测，它是回前台以来的累计
    const t = s.probes.findLast(p => p.t)?.t;
    if (t && s.touches >= 3 && t.ts === 0) why.push(`原生记到 ${s.touches} 次按下，网页一次 touchstart 都没收到（触摸没进网页）`);
    // 补探（第 15 次定时探测之后按下才发，2026-12-01 起的包）带一帧：没出帧 = 触摸时渲染那头冻住了
    const noTouchFrame = s.touchSent - s.touchFrames.length;
    if (noTouchFrame > 0) why.push(`${noTouchFrame}/${s.touchSent} 次触摸补探没出帧`);
    const slowFrames = s.touchFrames.filter(ms => ms > 1000);
    if (slowFrames.length) why.push(`${slowFrames.length} 次触摸补探出帧超 1 秒（最慢 ${Math.max(...slowFrames)}ms）`);
    // 窗口截图（2026-12-01 起的包）：单色占比 ≥ SNAP_UNI 当作整屏没内容；阈值按真机正常页面的 uni 再校
    const flat = s.snaps.filter(x => x.uni >= SNAP_UNI);
    if (flat.length) why.push(`窗口截图 ${flat.length}/${s.snaps.length} 张几乎单色（${flat.map(x => `${x.at} ${x.uni}% ${x.dom}`).join('，')}）`);
    // 恢复瞬间那张（snap -）窗口多半还没有 surface，截不到是常态，不算
    const bad = s.snaps.filter(x => x.err && x.at !== '-');
    if (bad.length) why.push(`窗口截图 ${bad.length} 张没截到（${bad.map(x => `${x.at} ${x.err}`).join('，')}；err=3 没数据 / 4 窗口无效）`);
    for (const h of s.heals) {
      const after = s.snaps[h.next];
      const res = !after ? '之后没截到图' : after.err ? `之后截图失败 ${after.err}` : after.uni >= SNAP_UNI ? `之后还是单色 ${after.uni}%，没救回` : `之后恢复了（单色 ${after.uni}%）`;
      why.push(`自动重画（${h.how}）：${res}`);
    }
    // 点不动（2026-12-07 起的包）：dd = 连着几下短按浏览器没出 click，到 2 下原生层就开始救（MainActivity.unstick）
    const dead = Math.max(0, ...s.probes.map(p => p.t?.dd ?? 0));
    if (dead >= 2 || s.unsticks.length) {
      const ok = s.unsticks.some(u => u.startsWith('ok after'));
      const steps = s.unsticks.filter(u => /^\d/.test(u)).map(u => u.replace(/ dd=\d+$/, ''));
      why.push(`点不动：连着 ${dead} 下短按没出 click${steps.length ? `；自救 ${steps.join(' → ')}${ok ? '，之后 click 回来了' : /recreate$/.test(steps.at(-1)) ? '' : '，之后没见 click 回来'}` : '，没触发自救'}`);
    }
    if (s.stale) why.push(`残留触点：${s.stale} 次手指全抬起后，网页还认为有触点按着`);
    if (s.vols) why.push(`你按了 ${s.vols} 次音量键标记灰屏`);
    if (s.openAtPause) why.push(s.openAtPause === 'closed' ? '上次进后台时手指还按着，原生层当场补了取消' : '上次进后台时手指还按着、没收到抬起 / 取消');
    if (next?.kind === 'cold') why.push('这段之后没有正常进后台，下一条就是冷启动');
  }
  if (s.events.some(e => /^(render gone|terminate|recreate)/.test(e))) why.push('渲染进程被结束 / 重建');
  // 心跳线程（2026-12-01 起的包）：stall = 整个 App 进程停过（系统冻结），main blocked = 原生主线程卡住，这两种时候探测和触摸都记不下
  const stalls = s.events.filter(e => e.startsWith('stall ')).map(e => +e.match(/\d+/)[0]);
  if (stalls.length) why.push(`整个 App 进程停过 ${stalls.length} 次（最长 ${Math.max(...stalls)}ms），像是被系统冻结`);
  if (s.events.some(e => e.startsWith('main blocked'))) why.push('原生主线程卡住过（这期间探测和触摸日志都是空的）');
  if (s.kind === 'cold') {
    const bad = s.events.filter(e => e.startsWith('prev exit') && !BENIGN_EXIT.test(e));
    if (bad.length) why.push(`上一个进程不是你清掉的，是被系统结束的（${bad.length} 条）`);
  }
  return why;
}

/** ApplicationExitInfo.REASON_*（安卓 11+）：灰屏后要清后台那种，看这里分清是系统杀的、ANR、冻结还是手动清的 */
const EXIT_REASON = ['UNKNOWN', 'EXIT_SELF', 'SIGNALED', 'LOW_MEMORY', 'CRASH', 'CRASH_NATIVE', 'ANR', 'INITIALIZATION_FAILURE', 'PERMISSION_CHANGE',
  'EXCESSIVE_RESOURCE_USAGE', 'USER_REQUESTED（清后台 / 划掉）', 'USER_STOPPED（强行停止）', 'DEPENDENCY_DIED', 'OTHER', 'FREEZER（被冻结后杀掉）',
  'PACKAGE_STATE_CHANGE', 'PACKAGE_UPDATED（装新包）'];
for (const s of segs) s.events = s.events.map(e => e.replace(/reason=(\d+)/, (_, n) => `reason=${EXIT_REASON[+n] ?? n}`));

const fmt = s => {
  const rtts = s.probes.map(p => p.rtt);
  const unis = s.snaps.filter(x => !x.err).map(x => x.uni);
  const last = s.probes.at(-1);
  const parts = [
    s.at.slice(5, 19),
    ({ cold: "冷启动", resume: "回前台", refocus: "焦点回来" })[s.kind],
    s.kind !== "cold" ? (s.noFrame ? '无帧' : s.frame === null ? '帧?' : `帧 ${s.frame}ms`) : '',
    s.sent ? `探测 ${s.probes.length}/${s.sent} 往返≤${rtts.length ? Math.max(...rtts) : '-'}ms` : '',
    unis.length ? `截图 ${unis.length} 张 单色占比 ${Math.min(...unis)}–${Math.max(...unis)}%` : '',
    s.touchSent ? `补探出帧 ${s.touchFrames.length}/${s.touchSent}` : '',
    last ? `${last.v ?? '?'} 中心=${last.c ?? '?'}${last.fx ? ` fixed=${last.fx}` : ''}` : '',
    // 抬起 / 取消、网页计数是 2026-11-30 起的包才记的，旧日志不显示，免得「抬 0」被误读成没收尾
    s.touches || s.backs ? `触摸 ${s.touches}${s.ups + s.cancels || last?.t ? `（抬 ${s.ups} 消 ${s.cancels}）` : ''} 返回 ${s.backs}` : '',
    last?.t ? `网页 ts${last.t.ts} te${last.t.te} tc${last.t.tc} click${last.t.ck}${last.t.mt > 1 ? ` 同时 ${last.t.mt} 指` : ''}${last.lt ? ` 末次=${last.lt}` : ''}` : '',
  ];
  return parts.filter(Boolean).join('  ');
};

const flagged = segs.map((s, i) => judge(s, segs[i + 1]));
const show = new Set();
segs.forEach((_, i) => {
  if (all || flagged[i].length) [i - 1, i, i + 1].forEach(j => j >= 0 && j < segs.length && show.add(j));
});

console.log(`${file}\n共 ${lines.length} 行，${segs.filter(s => s.kind === 'resume').length} 次回前台，${segs.filter(s => s.kind === 'refocus').length} 次焦点回来，${segs.filter(s => s.kind === 'cold').length} 次冷启动，异常 ${flagged.filter(w => w.length).length} 段`);
console.log('');
let prev = -2;
for (const i of [...show].sort((a, b) => a - b)) {
  if (i !== prev + 1) console.log('  …');
  const s = segs[i];
  console.log(`${flagged[i].length ? '[!]' : '   '} ${fmt(s)}`);
  for (const w of flagged[i]) console.log(`      - ${w}`);
  if (flagged[i].length) for (const e of s.events) console.log(`      · ${e}`);
  prev = i;
}
