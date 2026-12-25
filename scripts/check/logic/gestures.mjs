/** 手势与输入：横划计步、软键盘、点击与连点、组行打字、菜单摆放、拖动位置条、捏合 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { W } from '../workbench/_env.mjs';
import { L } from './_env.mjs';

// ── 横划计步：接管那一刻从当前位置起算（2026-10-22，原来接管那一下就连走两档）─────────────
t('横划：走够 20px 才接管、接管那一下不算档；之后每 10px 一档；斜着划放手；竖拖（配重片大图）同一套', () => {
  const px = 10;
  const start = { x0: 100, c0: 50, x: 100, acc: 0, engaged: false };
  const run = moves => {
    let tr = start;
    const out = [];
    for (const [p, c] of moves) {
      const r = L.trackScrub(tr, p, c, px);
      if (r.go === 'release') return { released: true, out };
      tr = r.t;
      out.push(...r.detents);
    }
    return { released: false, out, tr };
  };
  assert.equal(L.ENGAGE_PX, 20);
  // 一下拖 22px：原来 22 / 10 = 两档，现在只接管、不走档
  assert.deepEqual(run([[122, 50]]).out, []);
  // 接着再走 10px：一档
  assert.deepEqual(run([[122, 50], [132, 50]]).out, [1]);
  // 手指的真实样子（每次 4px）：在 20 接管，之后 30、40 各一档，48 还差 2px
  const slow = Array.from({ length: 12 }, (_, i) => [100 + (i + 1) * 4, 50]);
  assert.deepEqual(run(slow).out, [1, 1]);
  // 往回拖：负方向
  assert.deepEqual(run([[78, 50], [68, 50], [58, 50]]).out, [-1, -1]);
  // 没过阈值：不接管
  assert.equal(run([[115, 50]]).tr.engaged, false);
  // 斜着划（垂直方向更多）：放手
  assert.equal(run([[110, 75]]).released, true);
});

// 防的是：拖动状态又只有一份、不分手指（审查 C41）。按 useValueScrub 的顺序驱动 scrubGate + trackScrub
t('横划多指：两指同压 / 捏合不走档；起拖后第二指乱动、先抬起不接管也不收尾；丢了 up 下一次主指针照样接上', () => {
  const px = 10;
  const run = (events, d = null) => {
    let net = 0;
    for (const ev of events) {
      const g = L.scrubGate(d && { pid: d.pid, engaged: d.engaged }, ev);
      if (g === 'abort' || g === 'end') d = null;
      else if (g === 'start') d = { pid: ev.pid, x0: ev.x, c0: 50, x: ev.x, acc: 0, engaged: false };
      else if (g === 'track') {
        const r = L.trackScrub(d, ev.x, 50, px);
        if (r.go === 'release') d = null;
        else if (r.go === 'move') {
          d = { ...d, ...r.t };
          net += r.detents.reduce((a, b) => a + b, 0);
        }
      }
    }
    return { net, d };
  };
  const down = (pid, x, primary = pid === 1) => ({ type: 'down', pid, x, primary });
  const move = (pid, x) => ({ type: 'move', pid, x, primary: pid === 1 });
  const up = pid => ({ type: 'up', pid, x: 0, primary: pid === 1 });
  // a. 两指同压一格、原地各自 ±1px 抖动，先抬第二指：一档都不走，抬完没有活动拖动
  const jitter = [];
  for (let i = 0; i < 10; i++) jitter.push(move(1, 100 + (i % 2 ? 1 : -1)), move(2, 160 + (i % 2 ? -1 : 1)));
  const a = run([down(1, 100), down(2, 160), ...jitter, up(2), up(1)]);
  assert.equal(a.net, 0);
  assert.equal(a.d, null);
  // b. 捏合：两指各往外走 8px/步，共 8 步
  const pinch = [];
  for (let i = 1; i <= 8; i++) pinch.push(move(1, 100 - i * 8), move(2, 140 + i * 8));
  assert.equal(run([down(1, 100), down(2, 140), ...pinch, up(1), up(2)]).net, 0);
  // c. 起拖后第二指落下乱动、先抬起：只算第一指的 2 档，第二指抬起不收掉拖动
  const c = run([down(1, 100), move(1, 125), move(1, 135), down(2, 300), move(2, 250), move(1, 145), move(2, 330), up(2)]);
  assert.equal(c.net, 2);
  assert.ok(c.d && c.d.engaged, '第二指抬起后拖动还在');
  // d. 单指对照：3 档
  assert.equal(run([down(1, 100), move(1, 120), move(1, 130), move(1, 140), move(1, 150), up(1)]).net, 3);
  // e. 丢了 up 的旧状态：下一次主指针按下重新开始，从新的按下点起算
  const stale = run([down(1, 100), move(1, 130)]).d;
  const e = run([down(3, 200, true), move(3, 220), move(3, 230), move(1, 400)], stale);
  assert.equal(e.net, 1);
  assert.equal(e.d.pid, 3);
});

// ── 软键盘 ──────────────────────────────
t('软键盘判定：分屏 / 拉矮窗口不算键盘，系统收起键盘后焦点还在也能判收起（navigation-overlays#4 / A9）', () => {
  // 防的错：只看「比见过的最高矮了 150」，分屏把窗口变矮也当成键盘弹起，训练页操作条一直藏着；
  // 反过来若改成「有焦点才算键盘在」，系统收起键盘后焦点不走，操作条又回不来（A9）
  const run = (steps, w0, h0) => {
    let base = { tallest: h0, width: w0 };
    return steps.map(([w, h, typing]) => {
      const r = L.nextKeyboardGuess(base, { width: w, height: h }, typing);
      base = r.next;
      return r.up;
    });
  };
  assert.deepEqual(run([[393, 420, false], [393, 851, false]], 393, 851), [false, false], '① 不打字进分屏、再退出');
  assert.deepEqual(run([[393, 420, false], [393, 160, true], [393, 160, false]], 393, 851), [false, true, false], '② 分屏后打字、再失焦');
  assert.deepEqual(run([[393, 520, true], [393, 851, true], [393, 520, true]], 393, 851), [true, false, true], '③ A9：焦点不走，高度回升即收起');
  assert.deepEqual(run([[851, 393, false], [851, 200, true]], 393, 851), [false, true], '④ 转屏后重新记');
});

// ── 时长横拖 ──────────────────────────────
// 防：时长横拖的档位在 10 分钟分界上走错（10:00 往下掉一整分钟、9:55 甩两档落到 10:05）、不齐的值不先吸档、拖到 0 以下
t('时长横拖一档：10 分钟以内 5 秒、以上 1 分钟；不在档上先吸到那个方向最近的一档；5 秒档往上停在分界，不到 0 以下', () => {
  const d = L.SS.durationStep;
  assert.equal(d(30, 1, 1), 35);
  assert.equal(d(30, -1, 2), 20);
  assert.equal(d(32, 1, 1), 35);
  assert.equal(d(32, -1, 2), 30);
  assert.equal(d(5, -1, 2), 0);
  assert.equal(d(0, -1, 1), 0);
  assert.equal(d(595, 1, 2), 600);
  assert.equal(d(600, -1, 1), 595);
  assert.equal(d(600, 1, 1), 660);
  assert.equal(d(1800, -1, 2), 1680);
  assert.equal(d(1830, 1, 1), 1860);
  assert.equal(d(660, -1, 2), 540);
});

// ── 点击、连点、横拖加速 ──────────────────────────────
t('自判点击：随手点带出的几像素滑动仍算点击；滑远了、按到长按那么久不算', () => {
  const { judgeTap, TAP_SLOP_PX, isLostTap } = L.TAP;
  assert.equal(judgeTap(0, 0, 80, 500), 'tap');
  // 浏览器的触摸容差约 8dp：滑了 10px 它不发 click，这里要接住
  assert.equal(judgeTap(6, 8, 120, 500), 'tap');
  assert.equal(judgeTap(TAP_SLOP_PX + 1, 0, 120, 500), 'moved');
  assert.equal(judgeTap(0, 40, 120, 500), 'moved');
  // 按满长按的时长归长按，哪怕没动
  assert.equal(judgeTap(0, 0, 500, 500), 'held');
  const rec = (o) => ({ at: 0, label: '1', kind: 'touch', move: 3, ms: 90, click: false, saved: false, ...o });
  assert.equal(isLostTap(rec({}), 500), true);
  assert.equal(isLostTap(rec({ click: true }), 500), false);
  assert.equal(isLostTap(rec({ saved: true }), 500), false);
  // 一划翻页 / 长按没发 click 是正常的，不算丢
  assert.equal(isLostTap(rec({ move: 60 }), 500), false);
  assert.equal(isLostTap(rec({ ms: 800 }), 500), false);
});

// 防的是：删除键连点的阈值被改松（误拦故意删相邻行），或改回按 setId / 按组件判（审查 C40）
t('连点删除：同一点 400ms 内的第二下算连点；相邻一行（隔 44px+）、超时、没有上一下都不算', () => {
  const { isRepeatTap } = L.TAP;
  const prev = { t: 0, x: 100, y: 200 };
  assert.equal(isRepeatTap(prev, { t: 120, x: 100, y: 205 }), true);
  assert.equal(isRepeatTap(prev, { t: 399, x: 100, y: 200 }), true);
  assert.equal(isRepeatTap(prev, { t: 400, x: 100, y: 200 }), false);
  assert.equal(isRepeatTap(prev, { t: 120, x: 100, y: 148 }), false);
  assert.equal(isRepeatTap(null, { t: 120, x: 100, y: 200 }), false);
});

// 防的是：吞补发 click 的闸又变回只看时限（安卓不补发时吃掉第一下真点按）或吞过不作废（审查 navigation-overlays#5）
t('吞补发 click：只吞一次；下一次按下作废；过了时限不吞', () => {
  const { newClickSwallow, armSwallow, disarmSwallow, takeSwallow } = L.TAP;
  const s = newClickSwallow();
  assert.equal(takeSwallow(s, 100, 350), false, '没武装不吞');
  armSwallow(s, 0);
  assert.equal(takeSwallow(s, 100, 350), true);
  assert.equal(takeSwallow(s, 150, 350), false, '只吞一次');
  armSwallow(s, 0);
  disarmSwallow(s);
  assert.equal(takeSwallow(s, 100, 350), false, '真点击先有 pointerdown');
  armSwallow(s, 0);
  assert.equal(takeSwallow(s, 351, 350), false, '限时兜底');
});

t('横拖加速：正常手速永远一格；甩过门槛才两格；关掉后多快都一格；门槛跟每格宽度同比例', () => {
  const px = L.SCRUB_FEEL_PX.mid;
  // 0.55 px/ms 是改之前的第二档门槛：正常手速就会跳，现在必须还是一格
  assert.equal(L.scrubTier(0.55, [1, 2], px, true), 1);
  assert.equal(L.scrubTier(L.ACCEL_VELOCITY - 0.01, [1, 2], px, true), 1);
  assert.equal(L.scrubTier(L.ACCEL_VELOCITY, [1, 2], px, true), 2);
  assert.equal(L.scrubTier(9, [1, 2], px, false), 1);
  // 配重片刻度轨只给一档：不跳
  assert.equal(L.scrubTier(9, [1], px, true), 1);
  assert.equal(L.scrubTier(L.ACCEL_VELOCITY, [1, 2], L.SCRUB_FEEL_PX.fine, true), 1);
});

// ── 组行打字（上架审查 C37 / C38 / live-walkthrough#1）────────────────
t('打字解析：全角、逗号做小数点、全角负号都认；打到一半不是完整的数给 null（这一键不写）', () => {
  const ok = { '5.05': 5.05, '0.05': 0.05, '5,05': 5.05, '62，5': 62.5, '５．０５': 5.05, '－5': -5, '22.': 22, '.5': 0.5, ' 12 ': 12 };
  for (const [k, v] of Object.entries(ok)) assert.equal(L.parseTypedNum(k), v, k);
  for (const k of ['', '-', '.', '1.2.3', '1e3', 'abc']) assert.equal(L.parseTypedNum(k), null, k);
});

t('重量格打字按聚焦时的号写（C37）：辅助的组清空再打 25 还是辅助 25；打负数是辅助；空串是 0；残串不写；多打一个 0 夹到上限', () => {
  const w = (text, sign, signed = true) => L.SW.typedWeight(text, sign, 'kg', null, signed);
  assert.deepEqual(w('', -1), { weight: 0, plateUnit: 'kg', bodyweightMode: 'normal' });
  assert.deepEqual(w('25', -1), { weight: 25, plateUnit: 'kg', bodyweightMode: 'assisted' });
  assert.deepEqual(w('-20', 1), { weight: 20, plateUnit: 'kg', bodyweightMode: 'assisted' });
  assert.equal(w('-', -1), null);
  assert.deepEqual(w('62,5', 1, false), { weight: 62.5, plateUnit: 'kg', bodyweightMode: undefined });
  assert.deepEqual(w('600', 1, false), { weight: 500, plateUnit: 'kg', bodyweightMode: undefined });
});

// ── 时间线卡片菜单开在哪（utils/cardMenu）─────────────
{
  // 顶栏底 117、底栏顶 779（390×844 实测），各让 8
  const top = 125, bottom = 771;
  /** 菜单实际落在视口的哪儿 */
  const viewTop = (card, h, s) => (s.top !== undefined ? card.top + s.top : s.up ? card.bottom - L.MENU_INSET - h : card.top + L.MENU_INSET - s.scrollBy);
  const place = (card, h, anchorY) => ({ card, h, s: L.placeCardMenu(card, h, top, bottom, anchorY) });

  t('卡片菜单：下方放得下往下长；放不下往上长；两头都挤就滚页面', () => {
    assert.deepEqual(place({ top: 200, bottom: 400 }, 234, 220).s, { up: false, scrollBy: 0 });
    assert.deepEqual(place({ top: 600, bottom: 700 }, 234, 620).s, { up: true, scrollBy: 0 });
    assert.deepEqual(place({ top: 600, bottom: 700 }, 580, 620).s, { up: false, scrollBy: 600 + 12 + 580 - 771 });
  });

  // 防 X3-01：长卡片顶部滚出了屏幕，菜单还贴着卡片右上角长，前几项在屏外点不到
  t('卡片菜单：卡片顶部已滚到顶栏之上，菜单以点的地方为锚、整份落在看得见的范围里', () => {
    for (const anchorY of [569, 140, 760]) {
      const { card, h, s } = place({ top: -729, bottom: 599 }, 234, anchorY);
      const y = viewTop(card, h, s);
      assert.ok(y >= top && y + h <= bottom, `anchor ${anchorY}: 菜单在 ${y}…${y + h}`);
      assert.equal(s.scrollBy, 0);
    }
    const mid = place({ top: -729, bottom: 599 }, 234, 569);
    assert.equal(viewTop(mid.card, mid.h, mid.s) + mid.h, 569, '放得下就从锚点往上长');
  });
}

// ── 组合捏合 ──────────────────────────────
// 防的是：捏合收起被别的两指情形误触发，或者该出的时候不出（utils/pinchTrack；usePinch 每个 touch 事件喂一次屏上全部触点）
t('组合捏合：相向 / 相背过门槛各出一次，斜着也认；一指不动、两指同向、第一指先滚起来、没过门槛、第三指、抬起一指都不出', () => {
  const P = (id, x, y) => ({ id, x, y });
  const run = frames => {
    let tr = null;
    const fires = [];
    for (const f of frames) {
      const r = L.CF.pinchTrack(tr, f);
      tr = r.next;
      if (r.fire) fires.push(r.fire);
    }
    return { fires, tr };
  };
  const closing = k => [P(1, 100, 100 + k), P(2, 110, 300 - k)];
  const opening = k => [P(1, 100, 200 - k), P(2, 110, 260 + k)];
  // a. 先一指、后一指落下，竖着合拢：过门槛出一次 in，继续捏不再出
  assert.deepEqual(run([[P(1, 100, 100)], closing(0), closing(10), closing(20), closing(30), closing(40), closing(50)]).fires, ['in']);
  // b. 两指同一帧落下、张开：out
  assert.deepEqual(run([opening(0), opening(15), opening(30), opening(45)]).fires, ['out']);
  // c. 斜着捏（拇指加食指天然是斜的）：只看间距，照认
  assert.deepEqual(run([[P(1, 100, 100), P(2, 200, 200)], [P(1, 115, 115), P(2, 185, 185)], [P(1, 125, 125), P(2, 175, 175)]]).fires, ['in']);
  // d. 握手机的拇指搭在屏边不动，另一指滚了 100px：间距变了 80 多也不出
  assert.deepEqual(run([[P(1, 20, 600)], [P(1, 20, 600), P(2, 200, 300)], [P(1, 20, 600), P(2, 200, 350)], [P(1, 21, 601), P(2, 200, 400)]]).fires, []);
  // e. 两指同向滑：间距不变
  assert.deepEqual(run([closing(0), [P(1, 100, 180), P(2, 110, 380)], [P(1, 100, 260), P(2, 110, 460)]]).fires, []);
  // f. 第一指已经滚出去了第二指才落下：这一手作废，之后怎么捏都不出
  const f = run([[P(1, 100, 100)], [P(1, 100, 100 + L.CF.PINCH_JOIN_PX + 1)], [P(1, 100, 111), P(2, 110, 311)], [P(1, 100, 151), P(2, 110, 271)], [P(1, 100, 171), P(2, 110, 251)]]);
  assert.deepEqual(f.fires, []);
  assert.equal(f.tr.phase, 'void');
  // g. 各走 20：间距只变 40，没过门槛
  assert.deepEqual(run([closing(0), closing(20)]).fires, []);
  // h. 捏到一半落下第三指，或抬起一指后剩下那指接着走：不出
  assert.deepEqual(run([closing(0), closing(20), [...closing(20), P(3, 300, 300)], [...closing(50), P(3, 300, 300)], closing(50)]).fires, []);
  assert.deepEqual(run([closing(0), closing(20), [closing(20)[0]], [P(1, 100, 260)], closing(50)]).fires, []);
  // i. 手指全抬起就复位：作废的一手之后，下一手照常
  assert.deepEqual(run([[P(1, 100, 100)], [P(1, 100, 150)], closing(0), closing(50), [], closing(0), closing(50)]).fires, ['in']);
});

// ── 起拖、大图拖动方向 ──────────────────────────────
t('起拖：走够 20px 且顺着拖动方向的位移大于另一方向；斜着划也认，偏另一方向才放手', () => {
  const S = W.S;
  assert.equal(S.scrubEngage(12, 0), 'wait'); // 原来 12 就起拖，手滑一下就改了重量
  assert.equal(S.scrubEngage(19, 5), 'wait');
  assert.equal(S.scrubEngage(20, 0), 'engage');
  assert.equal(S.scrubEngage(-24, 10), 'engage');
  assert.equal(S.scrubEngage(24, 16), 'engage'); // 拇指斜着划（曾经按 1.5 倍判成放手，这一下什么都不发生）
  assert.equal(S.scrubEngage(22, 21), 'engage');
  assert.equal(S.scrubEngage(20, 20), 'release'); // 正 45° 不归这一格
  assert.equal(S.scrubEngage(4, 30), 'release'); // 翻页
  // 竖拖（配重片大图）：along＝竖向，同一条规则
  assert.equal(S.scrubEngage(30, 8), 'engage');
  assert.equal(S.scrubEngage(8, 30), 'release');
});

t('大图拖动方向：配重片竖拖，其余横拖（用户纠正：纵向排布就竖着滑）', () => {
  const S = W.S;
  assert.equal(S.heroScrubAxis('pin'), 'y');
  for (const k of ['plates', 'loaded', 'pair', 'bell', 'fixed', 'signed', undefined]) assert.equal(S.heroScrubAxis(k), 'x', String(k));
});

// ── 拖动时的位置条 ──────────────────────────────
t('位置条的原位线：缝在原来上下家之间，另一头在被拖行的中心', () => {
  // 5 行 0…4，拖第 2 行。落定后的顺序里原来的上家是第 1 行、下家是第 3 行
  const shown = (from, to) => {
    const o = [0, 1, 2, 3, 4].filter(i => i !== from);
    o.splice(to, 0, from);
    return o;
  };
  for (const [from, to] of [[2, 4], [2, 3], [2, 0], [2, 1], [4, 0], [0, 4], [4, 3], [0, 1]]) {
    const { seam, end } = W.RT.originTrail(from, to);
    const o = shown(from, to);
    // 缝的上一行是原来的上家、下一行是原来的下家（被拖的行自己夹在中间时跳过它）
    const above = o.slice(0, seam).filter(i => i !== from).at(-1);
    const below = o.slice(seam).filter(i => i !== from)[0];
    assert.equal(above, from > 0 ? from - 1 : undefined, `${from}→${to} 缝上面`);
    assert.equal(below, from < 4 ? from + 1 : undefined, `${from}→${to} 缝下面`);
    // 被拖的行不夹在缝和上下家之间：缝紧贴着上下家
    assert.ok(o[seam - 1] !== from && o[seam] !== from, `${from}→${to} 缝不贴着被拖的行`);
    assert.equal(end, to + 0.5);
  }
  assert.equal(W.RT.originTrail(2, 2), null, '回到原位不画');
});

t('位置条放不下（45 行、屏高 844）：手指停在下缘几帧后落得到最后一格；没挪过 10px 落点不变（B39 A-01）', () => {
  // 防的错：位置条溢出时钉在顶端不滚，行距压到 26px 也只够得着前 32 格；手指抖 3px 就换了位置
  const n = 45;
  const vh = 844;
  const pitch = W.RT.stripPitch(n, vh);
  assert.equal(pitch, 26);
  const y0 = 300;
  let top = W.RT.stripTopFor(y0, 20, n, vh, pitch);
  assert.equal(W.RT.slotAt(vh - 5, top, n, pitch) < n - 1, true, '不滚的话下缘够不着最后一格');
  for (let f = 0; f < 200; f++) top = W.RT.scrollStripTop(top, vh - 5, n, vh, pitch);
  assert.equal(W.RT.slotAt(vh - 5, top, n, pitch), n - 1);
  for (let f = 0; f < 400; f++) top = W.RT.scrollStripTop(top, 5, n, vh, pitch);
  assert.equal(W.RT.slotAt(5, top, n, pitch), 0, '回到上缘够得着第一格');
  assert.equal(W.RT.scrollStripTop(100, vh - 5, 10, vh, 40), 100, '放得下的不滚');
  assert.equal(W.RT.dragEngaged(300, 303), false);
  assert.equal(W.RT.dragEngaged(300, 311), true);
});
