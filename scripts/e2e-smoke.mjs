// 端到端：关键用户路径，对着跑着的 dev server（默认 http://localhost:3000，E2E_BASE 改地址）。
//
// ── 跑法 ──────────────────────────────────────────────────────────────────────
//   node scripts/e2e-smoke.mjs                         整套：主流程 ∥ 带夹具的几片 ∥ 备份（e2e-backup.mjs），同一个浏览器、各开各的 context
//   E2E_ONLY=seeded-gym node scripts/e2e-smoke.mjs     名字前缀，逗号分隔多个
//   E2E_ONLY=/^timeline/ node ...                      /正则/（可带 flags）；选中的步骤连同它的前置（递归）一起跑
//   E2E_SKIP_BACKUP=1                                  不跑备份那套
//   E2E_SERIAL=1                                       各套一个接一个跑（排查并行下才出的问题）
//   E2E_BASE=http://localhost:3200                     在 worktree 里必须指向 worktree 自己起的 dev server
// 依赖表在下面的 MAIN_STEPS / SEEDED_STEPS（备份的在 e2e-backup.mjs 的 BACKUP_STEPS），规则见 scripts/e2e-plan.mjs。
//
// 这里只走关键路径、盯状态（存储里的数、墓碑、类名、计数、远端快照），不盯文案和样式。
// 纯规则在 scripts/*-check.mjs（npm run check）；手感 / 观感在 docs/manual-check.md（真机手测）。
// 每步耗时收尾时打印（最慢 10 步），也写进 test-artifacts/report.json；失败的那一步留截图。

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { parseOnly, planSuite, enterStep, describeSelection, printSlowest } from './e2e-plan.mjs';
import { BACKUP_STEPS, runBackup } from './e2e-backup.mjs';
import { DEFAULT_API_BASE_URL, readEnv } from './fitlogEnvArgs.mjs';

/** 把 URL 转义成可安全嵌进 RegExp 的字面量。 */
function escapeRe(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BASE = process.env.E2E_BASE || 'http://localhost:3000';

const API_BASE = (
  process.env.E2E_API_BASE ||
  readEnv('VITE_API_URL') ||
  DEFAULT_API_BASE_URL
).replace(/\/$/, '');
const OUT = path.resolve('test-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], consoleErrors: [], pageErrors: [] };

function logStep(name, status, detail, tag = '') {
  const entry = { name, status, detail, ts: new Date().toISOString() };
  report.steps.push(entry);
  const symbol = status === 'pass' ? '✓' : status === 'fail' ? '✗' : '·';
  console.log(`${tag}  ${symbol} ${name}${detail ? ' — ' + detail : ''}`);
  return entry;
}

/**
 * 轮询到 fn() 为真，超时抛错。只用来等「终将成立的正向条件」（PUT 落地、存储写完、元素出现），等完照样断言 ——
 * 条件不成立就超时报错，不会变成永远绿。「不该发生」的断言不能这么等（一进来就成立），那种要等它的起因先发生。
 */
/** 超时过的条件等待（有些调用点 catch 掉、交给后面的断言报错）：收尾时列出来，白等的地方一眼可见 */
const UNTIL_TIMEOUTS = [];
async function until(fn, what, timeout = 5_000, interval = 40) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) {
      UNTIL_TIMEOUTS.push(what);
      throw new Error(`timed out after ${timeout}ms waiting for ${what}`);
    }
    await new Promise(r => setTimeout(r, interval));
  }
}

/**
 * 等页面过三帧：这一次提交的 effect 跑完、effect 里 setState 引起的重渲染也画完。
 * 替换「点完等 300ms 再读界面」那类等渲染的 sleep（约 50ms）；读的东西要是异步写（存储、网络），用 until。
 */
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));

/** 等元素位置稳定（scrollIntoView 可能是平滑滚动）：连续两次取到的框一样 */
async function stableBox(loc) {
  let prev = await loc.boundingBox();
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 40));
    const box = await loc.boundingBox();
    if (box && prev && box.x === prev.x && box.y === prev.y && box.height === prev.height) return box;
    prev = box;
  }
  return prev;
}

/**
 * 长按：真实阈值 500ms（useLongPress：120 静默 + 380 进度线），按 550 留 50ms 余量。
 * 注意 400ms 是删除确认的时长，不是长按阈值。
 */
const HOLD_MS = 550;

/**
 * 动作弹层的连点去重：同一张卡 450ms 内再点不算（ExercisePickerSheet）。这是业务上的时间判定，
 * 不能省 —— 只把「固定等 600ms」改成「从上一次点击算起凑够 470ms」，中间做的读取 / 断言不白等。
 */
const PICK_DEDUPE_MS = 470;
async function paceFrom(t0, ms) {
  const left = t0 + ms - Date.now();
  if (left > 0) await new Promise(r => setTimeout(r, left));
}

/** UiOverlayProvider 自定义确认框（非 window.confirm） */
async function acceptAppConfirm(page) {
  // 只认确认框：底下可能还开着别的面板（按动作详情也是 dialog）
  const dlg = page.locator('[data-testid="app-confirm"] [role="dialog"]');
  await dlg.waitFor({ state: 'visible', timeout: 5_000 });
  await dlg
    .locator('button')
    .filter({ hasText: /^(确定|OK|保存|Save|Delete|删除|结束训练|End workout|并入|Merge|放弃这场|Discard workout|移除|Remove)$/ })
    .last()
    .click();
  await dlg.waitFor({ state: 'detached', timeout: 5_000 });
}

/** 训练页「结束训练」：点一下就结束，不弹任何对话框（2026-11-29 用户定）。弹了就算回退到老行为。唯一的例外是有没起名的新组合（seeded-alt-combos） */
async function endWorkout(page) {
  await page.locator('[data-testid="finish-button"]').click();
  if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) throw new Error('ending a workout should not open a dialog');
}

/**
 * 开练先选馆：点了开练的那一下之后，弹「这场在哪个馆练」就选第一个；一个馆都没有时直接是「新的馆」表单，
 * 起个名存好（就在这个馆开）。没弹（接回进行中的那场之类）就什么都不做。等到选馆弹层关掉、新建页出来才返回。
 */
async function pickStartGym(page, name = 'E2E Gym') {
  const ready = page.locator('[data-testid="finish-button"]');
  const picker = page.locator('[data-testid="gym-picker"]');
  const form = page.locator('[data-testid="gym-profile-form"]');
  await ready.or(picker).or(form).first().waitFor({ timeout: 5_000 });
  if (await form.isVisible().catch(() => false)) {
    // 第一个馆只问名字和片子单位，保存即开练（没有核对单位页）
    await page.locator('[data-testid="gym-profile-name"]').fill(name);
    await page.locator('[data-testid="gym-profile-save"]').click();
    await form.waitFor({ state: 'detached', timeout: 3_000 });
  } else if (await picker.isVisible().catch(() => false)) {
    await picker.locator('[data-testid^="gym-option-"]').first().click();
  }
  await picker.waitFor({ state: 'detached', timeout: 3_000 }).catch(() => {});
  await ready.first().waitFor({ timeout: 5_000 });
}

/**
 * 离开工作台并放弃这场：按返回只离开页面、工作台原样留着（首页顶上「进行中」），再点那一行的「放弃」。
 * 记了组的先弹确认框。asks：断言这场该不该问（不传＝不管）。
 */
async function backAndDiscard(page, { asks } = {}) {
  await page.getByLabel(/^返回$|^Back$/).first().click();
  // 离开训练页＝底栏回来；弹了确认框的话停在训练页、底栏不回来
  await page.locator('nav').first().waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
  if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) {
    throw new Error('back from an in-progress workout should not ask anything any more');
  }
  const row = page.locator('[data-testid="in-progress"]');
  // 返回落在来源页（比如计划页）时，「进行中」那一行在首页：去首页找
  if (!(await row.isVisible().catch(() => false))) {
    await page.locator('nav button', { hasText: /个人记录|Records|Dashboard/ }).click();
  }
  // 空的新训练返回就没了，不留「进行中」：首页画好（底栏在）之后看一眼就够
  if (await row.waitFor({ state: 'visible', timeout: 1_000 }).then(() => true, () => false)) {
    await page.locator('[data-testid="in-progress-discard"]').click();
    // 放弃要么当场生效（行消失），要么弹确认框
    const dlg = page.locator('[data-testid="app-confirm"] [role="dialog"]');
    await until(async () => (await dlg.count()) > 0 || (await row.count()) === 0, 'the discard to apply or to ask');
    const asked = (await dlg.count()) > 0;
    if (asks !== undefined && asked !== asks) throw new Error(`discarding this workout should ${asks ? '' : 'not '}ask first`);
    if (asked) await acceptAppConfirm(page);
    await row.waitFor({ state: 'detached', timeout: 3_000 });
  }
}

async function dismissColophon(page) {
  const colo = page.locator('[data-testid="workout-colophon"]');
  await colo.waitFor({ state: 'visible', timeout: 5_000 });
  await colo.click();
  await colo.waitFor({ state: 'detached', timeout: 3_000 });
}

/**
 * 复位到首页：E2E_ONLY 跳过了中间的步骤时，在 home 步骤前调用（见 e2e-plan.mjs）。整套跑时不会触发。
 * 收掉刊末页 / 弹层，离开训练页并放弃进行中的那场，回到首页。
 */
async function resetHome(page) {
  const colo = page.locator('[data-testid="workout-colophon"]');
  if (await colo.isVisible().catch(() => false)) await colo.click();
  const dlg = page.locator('[role="dialog"]');
  if (await dlg.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 3_000 }).catch(() => {});
  }
  // 弹层常驻挂载、关了只是移出屏幕：按「在不在视口里、能不能点」判断
  const onScreen = sel =>
    page.evaluate(s => {
      const el = document.querySelector(s);
      if (!el || el.closest('.pointer-events-none')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
    }, sel);
  for (const sel of ['[data-testid="picker-sheet-close"]', '[data-testid="prefs-sheet-close"]']) {
    if (await onScreen(sel)) await page.locator(sel).click();
  }
  if (await page.locator('[data-testid="ledger-field-weight"], [data-testid="open-picker-sheet"]').first().isVisible().catch(() => false)) {
    await backAndDiscard(page);
  }
  await page.locator('nav button', { hasText: /个人记录|Records|Dashboard/ }).click();
  const row = page.locator('[data-testid="in-progress"]');
  if (await row.isVisible().catch(() => false)) {
    await page.locator('[data-testid="in-progress-end"]').click();
    if (await colo.isVisible().catch(() => false)) await colo.click();
  }
}

/** 时间线卡片的长按菜单：先居中（贴顶会被吸顶页头盖住），按住过阈值，等菜单项的 350ms 静默期过去再点 */
async function longPress(page, loc, at = 'center') {
  await loc.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const box = await stableBox(loc);
  const x = at === 'top-right' ? box.x + box.width - 60 : box.x + box.width / 2;
  const y = at === 'top-right' ? box.y + 32 : box.y + Math.min(box.height / 2, 30);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(HOLD_MS);
  await page.mouse.up();
}
async function sessionMenu(page, card, itemRe) {
  await longPress(page, card);
  const menu = page.locator('[data-testid="timeline-session-menu"]');
  await menu.waitFor({ state: 'visible', timeout: 3_000 });
  await menu.getByRole('menuitem').filter({ hasText: itemRe }).click();
}

/**
 * 书签热区不盖住相邻行的控件（审查 C42）：取书签上下 60px 内 sel 命中的每个盒子，各取 24×24 网格点做 elementFromPoint，
 * 数有几个点落在 .rest-grab 上；再看色块中心、左 10px、上下 20px 还按得到书签（还拖得起来）。
 * 命中测试只有真浏览器的布局给得出来，下层测不到；一次 evaluate，不加时间。
 */
async function seamCover(page, sel) {
  const r = await page.evaluate(sel => {
    const seam = document.querySelector('[data-rest-seam]');
    if (!seam) return null;
    seam.scrollIntoView({ block: 'center' });
    const y0 = seam.getBoundingClientRect().top;
    const grab = (x, y) => !!document.elementFromPoint(x, y)?.closest('.rest-grab');
    let covered = 0, total = 0;
    for (const el of seam.closest('.ledger-paper').querySelectorAll(sel)) {
      const b = el.getBoundingClientRect();
      if (b.bottom < y0 - 60 || b.top > y0 + 60) continue;
      for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
        total++;
        if (grab(b.left + ((i + 0.5) * b.width) / 24, b.top + ((j + 0.5) * b.height) / 24)) covered++;
      }
    }
    const t = seam.querySelector('.tab').getBoundingClientRect();
    const cx = t.left + t.width / 2, cy = t.top + t.height / 2;
    const miss = [['center', cx, cy], ['left 10', t.left - 10, cy], ['up 20', cx, cy - 20], ['down 20', cx, cy + 20]]
      .filter(([, x, y]) => !grab(x, y))
      .map(([k, x, y]) => `${k} → ${document.elementFromPoint(x, y)?.className || 'nothing'}`);
    return { covered, total, miss };
  }, sel);
  if (!r) throw new Error('no rest bookmark on the page');
  if (!r.total) throw new Error(`no ${sel} next to the rest bookmark`);
  if (r.covered) throw new Error(`the rest bookmark's hit area covers ${r.covered}/${r.total} points of ${sel} next to it`);
  if (r.miss.length) throw new Error(`the rest bookmark tab no longer catches a press: ${r.miss.join('; ')}`);
  return r.total;
}

/**
 * 弹层下拉的三种收尾，只有真实 TouchEvent 序列走得到，下层测不到。都从弹层顶上的横条起手：
 * 拖到一半落下第二指、拖过了关闭线却被系统打断（touchcancel）：回弹归位、不留内联 transform；
 * 内容滚下去以后再拉：照样关得掉，并且完整划出屏外，不留看得见、点不动的半截弹层。
 */
async function sheetPulls(page, sel, scrollSel) {
  const sheet = page.locator(sel);
  const top = () => sheet.evaluate(el => el.getBoundingClientRect().top);
  const top0 = await top();
  const box = await sheet.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  try {
    const x = box.x + box.width / 2, y = box.y + 12;
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([px, py], id) => ({ x: px, y: py, id })) });
    await touch('touchStart', [[x, y]]);
    for (let dy = 10; dy <= 60; dy += 10) await touch('touchMove', [[x, y + dy]]);
    if ((await top()) < top0 + 30) throw new Error(`${sel} did not follow the one-finger pull`);
    await touch('touchStart', [[x, y + 60], [x + 60, y + 240]]);
    await touch('touchMove', [[x, y + 70], [x + 60, y + 250]]);
    await touch('touchEnd', []);
    const back = async why => {
      await until(async () => Math.abs((await top()) - top0) < 1, `${sel} to spring back after ${why}`);
      const inline = await sheet.evaluate(el => el.style.transform);
      if (inline) throw new Error(`${sel} kept an inline transform after ${why}: ${inline}`);
    };
    await back('a second finger landed');
    const pull = async () => {
      await touch('touchStart', [[x, y]]);
      for (let dy = 20; dy <= 160; dy += 20) await touch('touchMove', [[x, y + dy]]);
    };
    await pull();
    await touch('touchCancel', []);
    await back('the system cancelled the pull');
    // 内容滚下去以后，抓着横条照样拉得关
    const scrolled = await sheet.locator(scrollSel).evaluate(el => ((el.scrollTop = 200), el.scrollTop));
    if (!(scrolled > 0)) throw new Error(`${sel} content did not scroll`);
    await pull();
    await touch('touchEnd', []);
  } finally {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await cdp.detach();
  }
  await until(async () => (await top()) >= (await page.evaluate(() => innerHeight)) - 1, `${sel} to slide fully off screen after closing`);
}

/**
 * 步骤依赖表（规则见 scripts/e2e-plan.mjs）。[名字, 直接前置?（省略＝上一步）, { home }?]
 * 主流程从空库走：每条是一条完整的用户路径，只写真正要的前置。
 */
const H = { home: true };
const MAIN_STEPS = [
  ['cold-load', []],
  ['old-webview-gate', []],
  // 落下的那场训练是时间线那条的靶子（finishedWorkoutId）
  ['plan-to-linked-workout', ['cold-load'], H],
  ['timeline-ops', ['plan-to-linked-workout'], H],
  // 卧推的底稿（三行待做）抄的是计划那一场记下的 3 × 10
  ['workout-log-sets', ['plan-to-linked-workout'], H],
  // 全局撤销 / 重做（services/undoJournal.ts）：一下一步，撤销结束训练回到工作台
  ['global-undo', ['cold-load'], H],
  // 配重片刻度轨：只有轨能竖拖、一档一片；重量再大插销也画得出来
  ['add-exercise-after-finish', ['cold-load'], H],
  ['weight-stack-rail', ['cold-load'], H],
  // 同馆存几台器械：卡片上一点就切、刻度跟着换；预设格点一下填进选中的那一行
  ['rig-switch', ['cold-load'], H],
  // 接回「最近结束的那一场」（10 分钟内）：至少要有计划那场
  ['resume-recent-workout', ['plan-to-linked-workout'], H],
  ['no-real-backend-calls', [], { always: true }],
];

/**
 * 带夹具的场景：每片一个干净的 context（各自的夹具和 mock 远端），片与片并行。
 * 片内接着上一条往下走（同一页、同一份远端），每条都从首页开始。
 */
const SEEDED_STEPS = [
  ['seeded-load', []],
  ['seeded-history-edit', ['seeded-load'], H],
  // 编辑旧训练时的全局改动：手上有三份（工作台、放在一边的在练那场、编辑的原样），漏掉哪一份都只在接线上看得出
  ['seeded-edit-global-changes', ['seeded-load'], H],
  ['seeded-sync-contract', ['seeded-load'], H],
  ['seeded-profile-data', ['seeded-load'], H],
  ['seeded-goals', ['seeded-load'], H],
  ['seeded-picker-and-library', ['seeded-load'], H],
  ['seeded-resumed-emptied-keeps-workout', ['seeded-load'], H],
  ['seeded-plan-target-unit', ['seeded-load'], H],
  ['seeded-gym-profile-and-switch', ['seeded-load'], H],
  ['seeded-alt-combos', ['seeded-load'], H],
  ['seeded-lift-detail-delete-last', ['seeded-load'], H],
  ['seeded-narrow-header', ['seeded-load'], H],
];
/** 分片：每片一个 context。按耗时大致摊平 */
const SEEDED_SHARDS = [
  ['seeded-history-edit', 'seeded-sync-contract', 'seeded-profile-data'],
  ['seeded-picker-and-library', 'seeded-resumed-emptied-keeps-workout', 'seeded-alt-combos', 'seeded-goals'],
  ['seeded-plan-target-unit', 'seeded-gym-profile-and-switch', 'seeded-lift-detail-delete-last'],
  // 改视口和语言：单独一片
  ['seeded-narrow-header'],
  // 删做法、改馆名会改到别的步骤用的夹具：单独一片
  ['seeded-edit-global-changes'],
];

const ONLY = parseOnly(process.env.E2E_ONLY);
const MAIN_PLAN = planSuite('主流程', MAIN_STEPS, ONLY);
const SEEDED_PLAN = planSuite('带夹具', SEEDED_STEPS, ONLY);
const BACKUP_PLAN = planSuite('备份', BACKUP_STEPS, process.env.E2E_SKIP_BACKUP ? parseOnly('/^$/') : ONLY);
const timings = new Map([[MAIN_PLAN, []], [SEEDED_PLAN, []]]);
{
  const sharded = SEEDED_SHARDS.flat();
  for (const n of SEEDED_PLAN.names) if (n !== 'seeded-load' && !sharded.includes(n)) throw new Error(`${n} is not in any SEEDED_SHARDS entry`);
}

/**
 * 跑一步。plan 是这一片自己的运行状态（planSuite 的结果按片复制一份：enterStep 记的「上一步 / 跳过没」各片分开）。
 */
async function step(plan, page, name, fn, tag = '') {
  if (!plan.names.includes(name)) throw new Error(`step "${name}" is not declared in ${plan.label} — 先在依赖表里声明`);
  if (!(await enterStep(plan, name, () => resetHome(page)))) return;
  process.stdout.write(`${tag}▶ ${name}\n`);
  const t0 = Date.now();
  let entry;
  try {
    const detail = await fn();
    entry = logStep(name, 'pass', detail, tag);
  } catch (err) {
    entry = logStep(name, 'fail', err.message, tag);
    await page.screenshot({ path: path.join(OUT, `FAIL-${name}.png`) }).catch(() => {});
    throw err;
  } finally {
    const ms = Date.now() - t0;
    timings.get(plan.base ?? plan).push({ name, ms });
    if (entry) entry.ms = ms;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 带夹具的场景
//
// 主流程从空库走，造不出「历史里有一场昨晚 9 点的训练」「两个自建动作原名撞车」这种数据。
// 这里另开干净的 context：远端 mock 在第一次 GET 时吐一份旧格式快照当夹具，App 启动时照常拉取合并，
// 就等于「用户带着这些历史打开 App」。时区钉在 America/Toronto（用户所在地）。
// ─────────────────────────────────────────────────────────────────────────────

const TZ = 'America/Toronto';
const LBS = 2.20462;

/** 多伦多当地「N 天前的 YYYY-MM-DD」 */
function torontoYmd(daysAgo) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  const [y, m, d] = today.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - daysAgo));
  return t.toISOString().slice(0, 10);
}

/** 多伦多当地 ymd 的 h:m 对应的绝对时刻（夏令时 −4、冬令时 −5，试出来是哪个） */
function torontoAt(ymd, h, m) {
  const [y, mo, d] = ymd.split('-').map(Number);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  for (const off of [4, 5]) {
    const t = new Date(Date.UTC(y, mo - 1, d, h + off, m));
    const p = Object.fromEntries(fmt.formatToParts(t).map(x => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}` === ymd && Number(p.hour) === h) return t;
  }
  throw new Error(`cannot place ${ymd} ${h}:${m} in ${TZ}`);
}

function seedWorkout(id, at, title, exName, sets) {
  const iso = at.toISOString();
  return {
    id,
    userId: 'u_guest',
    date: iso,
    title,
    status: 'completed',
    finishedAt: iso,
    updatedAt: iso,
    exercises: [
      {
        id: `${id}_ex`,
        name: exName,
        category: 'STRENGTH',
        sets: sets.map(([weight, reps], i) => ({ id: `${id}_s${i}`, weight, reps })),
      },
    ],
  };
}

const threeDaysAgo = torontoYmd(3);
const W_HEAT = seedWorkout('seed_heat', torontoAt(torontoYmd(1), 21, 15), 'E2E 昨晚', '杠铃平板卧推', [
  [185 / LBS, 5],
  [185 / LBS, 5],
  [185 / LBS, 5],
]);
// 带秒和毫秒（真实记录都带）：整分钟的种子测不到「原样确定把秒截掉、亮已修改」（审查 C26）
const W_DATE = seedWorkout('seed_date', new Date(torontoAt(threeDaysAgo, 14, 33).getTime() + 27_384), 'E2E 改时间', '哑铃平板卧推', [[20, 10]]);
const W_DEL = seedWorkout('seed_del', torontoAt(torontoYmd(5), 10, 0), 'E2E 待删', '杠铃深蹲', [[60, 5]]);
// 同一个动作的两种交替搭配：最近一次两个动作，更早一次三个。组都起了名：清单只收起了名的（2026-12-08）
const seedAlt = (id, days, names) => ({
  ...seedWorkout(id, torontoAt(torontoYmd(days), 10, 0), 'E2E 交替', names[0], []),
  exercises: names.map((name, i) => ({
    id: `${id}_ex${i}`,
    name,
    category: 'STRENGTH',
    altGroup: `${id}_g`,
    altName: `E2E ${names.length} 个`,
    sets: [{ id: `${id}_s${i}`, weight: 10, reps: 12 }],
  })),
});
const W_ALT_NEW = seedAlt('seed_alt_new', 8, ['悬垂举腿', '平板支撑']);
const W_ALT_OLD = seedAlt('seed_alt_old', 9, ['悬垂举腿', '卷腹', '平板支撑']);
// 左右分记（§12.10：同一动作的两个做法 + 动作组合）：点母行连带进来的要是「左 ⇄ 右」，不是「左 ⇄ 左」（审查 C103）
const W_ALT_LR = {
  ...seedWorkout('seed_alt_lr', torontoAt(torontoYmd(10), 10, 0), 'E2E 左右', '哑铃弯举', []),
  exercises: [['e2e_l', '左', 12.5, 10], ['e2e_r', '右', 15, 8]].map(([variantId, variantName, weight, reps], i) => ({
    id: `seed_alt_lr_ex${i}`,
    name: '哑铃弯举',
    category: 'STRENGTH',
    variantId,
    variantName,
    altGroup: 'seed_alt_lr_g',
    altName: 'E2E 左右',
    sets: [{ id: `seed_alt_lr_s${i}`, weight, reps }],
  })),
};
// 忘了点结束、两天没动的一场：只填了数、没点组号（上架审查 C01）。冷启动要替它收尾，进时间线
const W_STALE = (() => {
  const at = new Date(Date.now() - 2 * 86400000);
  const { status: _s, finishedAt: _f, ...w } = seedWorkout('seed_stale', at, 'E2E 忘了结束', '杠铃硬拉', [[100, 5]]);
  return { ...w, exercises: w.exercises.map(ex => ({ ...ex, sets: ex.sets.map(s => ({ ...s, ghost: true, touched: { weight: true } })) })) };
})();
// 动作名恰好是 JS 原型键（上架审查 C09）：按名字查普通对象会读到继承来的函数，首页、训练页、我的每次打开都崩。
// 夹具里一直带着它们，之后所有带夹具的用例都在这种数据下跑
const DEF_PROTO = { id: '1779000000001', name: { cn: 'constructor', en: 'constructor' }, bodyPart: 'subChest', tags: [], category: 'STRENGTH' };
const W_PROTO = {
  ...seedWorkout('seed_proto', torontoAt(torontoYmd(40), 10, 0), 'E2E 原型键', 'constructor', []),
  exercises: ['constructor', 'toString', '__proto__'].map((name, i) => ({ id: `seed_proto_ex${i}`, name, category: 'STRENGTH', sets: [{ id: `seed_proto_s${i}`, weight: 20, reps: 10 }] })),
};
// 自建动作 C：动作库删除 / 同名新建恢复的靶子
const DEF_C = { id: '1779000000000', name: { cn: 'E2E自建甲', en: 'E2E自建甲' }, bodyPart: 'subChest', tags: [], category: 'STRENGTH' };
// 孤儿并入：丙并进乙成做法 v_m，之后 v_m 被删、丙还挂着 mergedInto（审查 C29 之前删并入做法留下的形态）
const DEF_T = { id: '1779000000002', name: { cn: 'E2E目标乙', en: 'E2E目标乙' }, bodyPart: 'subChest', tags: [], category: 'STRENGTH', variants: [], variantAliases: { E2E并入丙: 'v_m' } };
const DEF_ORPHAN = { id: '1779000000003', name: { cn: 'E2E并入丙', en: 'E2E并入丙' }, bodyPart: 'subChest', tags: [], category: 'STRENGTH' };

// 只在远端有的计划：启动拉取合并进本机库之后，日程页得能看到（计划的 Provider 挂载时读库早于拉取）。
// 已跳过的：首页「今天的计划」只认计划中的，不给别的片添卡
const P_PULLED = {
  id: 'seed_plan_pulled', userId: 'u_guest', date: torontoYmd(0), title: 'E2E 远端计划', bodyParts: [], exercises: [],
  status: 'skipped', createdAt: torontoAt(torontoYmd(1), 9, 0).toISOString(), updatedAt: torontoAt(torontoYmd(1), 9, 0).toISOString(),
};

// 只在远端有的模板（存在计划表里，status 'template'、没有日期）：不算日程里的计划；从它开练、练完，它还是模板
const TPL_EX = 'E2E模板动作';
const T_PULLED = {
  id: 'seed_tpl_pulled', userId: 'u_guest', date: '', title: 'E2E 远端模板', bodyParts: [], status: 'template',
  exercises: [{ id: 'seed_tpl_r0', name: TPL_EX, category: 'STRENGTH', variantId: '', sets: [{ id: 'p0', weight: 20, reps: 10 }], targetSets: 1, targetReps: 10, targetWeight: 20 }],
  createdAt: torontoAt(torontoYmd(1), 9, 0).toISOString(), updatedAt: torontoAt(torontoYmd(1), 9, 0).toISOString(),
};

const seedSnapshot = () => ({
  schemaVersion: 2,
  workouts: [W_HEAT, W_DATE, W_DEL, W_ALT_NEW, W_ALT_OLD, W_ALT_LR, W_STALE, W_PROTO],
  goals: [],
  weightLogs: [],
  customMetrics: [],
  prs: [],
  scheduledWorkouts: [P_PULLED, T_PULLED],
  prefs: {
    customTags: [],
    customExercises: [DEF_C, DEF_PROTO, DEF_T, DEF_ORPHAN],
    exerciseNotes: {},
    starredExercises: {},
    exerciseMetricConfigs: {},
    tagRenameOverrides: {},
    exerciseOverrides: {
      [DEF_ORPHAN.id]: { mergedInto: DEF_T.id, hidden: true },
      cu_dumbbell: { variants: [{ id: 'e2e_l', name: '左' }, { id: 'e2e_r', name: '右' }] },
    },
    starredLastUpdateMs: 0,
    metricsLastUpdateMs: 0,
    prefsLastUpdateMs: Date.now(),
    lang: 'cn',
    unit: 'lbs',
  },
  tombstones: {},
});

/** 开一片：干净的 context + mock 远端 + 页面里的小工具 */
async function openSeeded(browser, escapedRemoteCalls, tag) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    locale: 'zh-CN',
    timezoneId: TZ,
    ignoreHTTPSErrors: true,
  });
  const page = await context.newPage();

  // gets / puts / putAttempts：等「拉取 / 推送真的发生了」用（putAttempts 连被拒的也算）
  const remote = { snapshot: seedSnapshot(), failPuts: false, failGets: false, gets: 0, puts: 0, putAttempts: 0 };
  const apiHostPattern = new RegExp(`^${escapeRe(API_BASE)}(:\\d+)?/api/fitlog/state.*`);
  const escapedApiHost = new RegExp(`^${escapeRe(API_BASE)}(:\\d+)?/.*`);
  await context.route(escapedApiHost, async route => {
    escapedRemoteCalls.push(`${route.request().method()} ${route.request().url()}`);
    return route.abort();
  });
  await context.route(apiHostPattern, async route => {
    const req = route.request();
    if (req.method() === 'GET') {
      remote.gets++;
      if (remote.failGets) return route.abort(); // 模拟「拉取没拿到」（NAS 不通）
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(remote.snapshot) });
    }
    if (req.method() === 'PUT') {
      remote.putAttempts++;
      if (remote.failPuts) return route.abort(); // 模拟「推送没送到」（离线 / NAS 不通）
      remote.puts++;
      try {
        remote.snapshot = JSON.parse(req.postData() || '{}');
      } catch {}
      return route.fulfill({ status: 200, body: 'ok' });
    }
    return route.continue();
  });

  const ignoredConsole = ['SW registration failed', 'Failed to load resource', 'ERR_CONNECTION_TIMED_OUT', 'ERR_NAME_NOT_RESOLVED'];
  // 某条用例故意制造的报错：只在那条用例期间放行
  const expectedConsole = new Set();
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (ignoredConsole.some(s => text.includes(s))) return;
    if ([...expectedConsole].some(s => text.includes(s))) return;
    report.consoleErrors.push(`${tag} ${text}`);
    console.log(`${tag}    [console.error] ${text}`);
  });
  page.on('pageerror', err => {
    report.pageErrors.push(`${tag} ${err}`);
    console.log(`${tag}    [pageerror] ${err}`);
  });

  // 只在第一次打开时清空：后面要 reload 模拟「重开 App」，不能把本机数据一起抹掉
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('__e2e_seeded_clean')) {
        sessionStorage.setItem('__e2e_seeded_clean', '1');
        localStorage.clear();
        indexedDB.databases?.().then(dbs => dbs.forEach(d => d.name && indexedDB.deleteDatabase(d.name)));
      }
    } catch {}
    window.lsKey = key => {
      const env = window.__fitlog?.env?.().env;
      return env === 'dev' ? `dev:${key}` : key;
    };
    // 模拟进程被杀（C28）：置上 window.__simulateKill 后 reload，App 收不到 pagehide / visibilitychange。
    // 普通 reload 两个都会触发，只在那里落盘的实现也能跑绿；必须在页面加载前挂（中途再挂拦不住 pagehide）
    const kill = ev => {
      if (window.__simulateKill) ev.stopImmediatePropagation();
    };
    window.addEventListener('pagehide', kill, true);
    window.addEventListener('visibilitychange', kill, true);
  });

  const card = id => page.locator(`[data-testid="timeline-session-${id}"]`);
  // 种子里的 W_HEAT 全程都在：它出现＝首页（时间线）画好了
  const toDashboard = async () => {
    await page.locator('nav button', { hasText: /个人记录|Records|Dashboard/ }).click();
    await card(W_HEAT.id).waitFor({ state: 'visible', timeout: 5_000 });
  };
  /**
   * 让同步安静下来：取消排队中的防抖推送，再立刻推一次（等这次 PUT 落地）。之后不会再有晚到的 PUT
   * 盖掉接下来往远端塞的夹具。走 window.__fitlog.cancelPendingPush（index.tsx）：从测试里 import 调度器模块不行 ——
   * HMR 之后 App 用的是带 ?t= 的那个实例，按裸 URL import 拿到的是另一个，取消不了 App 的定时器。
   */
  const quiesce = () =>
    page.evaluate(async () => {
      window.__fitlog.cancelPendingPush();
      await window.__fitlog.flush();
    });
  /**
   * 重开 App：reload 之后等启动流程（拉取合并 → 应用 prefs → 重读本地库）走完 ——
   * useFitlogSync 在最后给 <html> 打 data-fitlog-boot="done"。不能拿「时间线卡片出来了」当信号：
   * WorkoutContext 挂载时先从本地库读一遍，卡片比拉取合并早，否定断言会在合并之前判，假绿。
   */
  const relaunch = async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('html[data-fitlog-boot="done"]').waitFor({ state: 'attached', timeout: 15_000 });
    await settle(page); // 重读本地库之后的那次渲染
    await toDashboard();
  };
  const menuOn = async (id, itemRe) => {
    // E2E_ONLY 单挑一步时可能不在首页
    if (!(await card(id).isVisible().catch(() => false))) await toDashboard();
    await sessionMenu(page, card(id), itemRe);
  };
  const readLs = key => page.evaluate(k => JSON.parse(localStorage.getItem(lsKey(k)) || 'null'), key);
  const workoutTombstones = async () => (await readLs('fitlog_tombstones'))?.workouts ?? [];
  const remoteSnap = () =>
    page.evaluate(async () => {
      await window.__fitlog.flush();
      return window.__fitlog.fetchRemote();
    });
  const remoteWorkout = async id => ((await remoteSnap())?.workouts || []).find(w => w.id === id) ?? null;
  const dismissToasts = async () => {
    const dismiss = page.locator('[data-testid="toast-close"]');
    while (await dismiss.count()) await dismiss.first().click({ timeout: 1_000 }).catch(() => {});
  };
  const startWorkout = async () => {
    await page.getByRole('button', { name: /开始训练|Start Workout/ }).first().click();
    await pickStartGym(page);
  };
  const addExercise = async name => {
    await page.locator('[data-testid="open-picker-sheet"]').click();
    const sheet = page.locator('[data-testid="picker-sheet"]');
    await sheet.locator('input[type="text"]').fill(name);
    await sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: name }).first().click();
    await page.locator('[data-testid="picker-sheet-close"]').click();
  };
  const weights = () => page.locator('.ledger-row [data-testid="ledger-field-weight"] input').evaluateAll(els => els.map(e => Number(e.value)));

  return {
    context, page, remote, expectedConsole,
    card, toDashboard, quiesce, relaunch, menuOn, readLs, workoutTombstones, remoteSnap, remoteWorkout, dismissToasts, startWorkout, addExercise, weights,
  };
}

/** 带夹具的每一条：拿到 openSeeded 的工具 */
const SEEDED = {
  'seeded-load': async ({ page, card, readLs }) => {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await card(W_HEAT.id).waitFor({ state: 'visible', timeout: 10_000 });
    const unit = await page.evaluate(() => localStorage.getItem(lsKey('fitlog_unit')));
    if (unit !== 'lbs') throw new Error(`seed unit not applied (${unit})`);
    if (!(await readLs('fitlog_custom_exercises'))?.some(d => d.id === DEF_C.id)) throw new Error('seed custom exercise not applied');
    // C01：过期没结束的那场被收尾成结束的一场，时间线看得见（原来组全是 ghost，读历史的各处都看不见）
    await card(W_STALE.id).waitFor({ state: 'visible', timeout: 5_000 });
    return `seeded ${W_HEAT.id}… , unit ${unit}, tz ${TZ}, stale settled`;
  },

  // 看历史、改旧训练：
  //  set-number-all-one：时间线展开后组号是 1、2、3，不是 1、1、1
  //  datepicker-stale-initial：打开日期选择器不动直接确定，日期不能变（编辑态不亮「已修改」）
  //  edit-history-*：改的是草稿 —— 没改保存键灰着、改了不落库、进程被杀后重开回到编辑页（C28）、返回先问再丢；
  //  「保存修改」才写库，不动日期和 finishedAt、不出刊末页（否则 10 分钟内开练会被问「继续」这场旧训练）
  'seeded-history-edit': async ({ page, card, toDashboard, menuOn, remoteWorkout, dismissToasts, remote, quiesce }) => {
    // 后面「启动接回还没落定就点开练」那一段用：带标记重开时，开头一小段时间里读 workouts 表的结果晚 800 ms 才交回，
    // 并记下这段时间里选馆弹层 / 新用户空状态出没出现过（MutationObserver，不靠等）
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('e2e_slow_workouts')) return;
      sessionStorage.removeItem('e2e_slow_workouts');
      const t0 = performance.now();
      const getAll = IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll = function (...args) {
        const req = getAll.apply(this, args);
        if (this.name !== 'workouts' || performance.now() - t0 > 1_000) return req;
        const onsuccess = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess');
        Object.defineProperty(req, 'onsuccess', {
          configurable: true,
          set: fn => onsuccess.set.call(req, ev => setTimeout(() => fn.call(req, ev), 800)),
        });
        return req;
      };
      window.__e2eSeen = { picker: false, empty: false };
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="gym-picker"], [data-testid="gym-profile-form"]')) window.__e2eSeen.picker = true;
        if (document.body?.textContent?.includes('还没有训练记录')) window.__e2eSeen.empty = true;
      }).observe(document, { childList: true, subtree: true });
    });
    await toDashboard();
    await card(W_HEAT.id).click();
    const nums = card(W_HEAT.id).locator('.set-num');
    await nums.first().waitFor({ state: 'visible', timeout: 3_000 });
    const got = (await nums.allInnerTexts()).map(t => t.trim().match(/^\d+/)?.[0]);
    if (got.join(',') !== '1,2,3') throw new Error(`set numbers ${JSON.stringify(got)}, expected 1,2,3`);
    await card(W_HEAT.id).click(); // 收起

    const editPage = page.locator('text=/编辑训练|Edit workout/');
    const dirty = page.locator('[data-testid="edit-dirty"]');
    const save = page.locator('[data-testid="finish-button"]');
    const reps0 = () => page.locator('.ledger-row').first().locator('[data-testid="ledger-field-reps"] input');
    const repsInDb = async () => (await remoteWorkout(W_DATE.id))?.exercises?.[0]?.sets?.[0]?.reps;
    const openEdit = async () => {
      await menuOn(W_DATE.id, /编辑这场|Edit/);
      await editPage.first().waitFor({ timeout: 5_000 });
    };

    await openEdit();
    await page.getByTitle(/修改训练日期|Change workout date/).click();
    const dlg = page.locator('[role="dialog"]');
    await dlg.waitFor({ state: 'visible', timeout: 3_000 });
    await dlg.getByRole('button', { name: /^(确定|OK)$/ }).click();
    // 「确定」在同一个处理函数里写日期、关弹窗：弹窗没了时「已修改」该亮早就亮了
    await dlg.waitFor({ state: 'detached', timeout: 3_000 });
    if (await dirty.count()) throw new Error('confirming the untouched date picker changed the workout (edit shows 已修改)');
    if (!(await save.isDisabled())) throw new Error('save button is enabled before any change');
    await reps0().fill('99');
    await dirty.waitFor({ state: 'visible', timeout: 3_000 });
    if (await save.isDisabled()) throw new Error('save button still disabled after an edit');
    if ((await repsInDb()) !== 10) throw new Error(`the draft leaked into the db (reps=${await repsInDb()})`);

    // 编辑中进程被杀（上架审查 C28）：重开回到编辑页、改动都在、「已修改」亮着，库里仍是原样。
    // 写槽的 effect、启动接回、restoreInProgress 不顶掉草稿跨三个模块，下层测不到接线
    const draftSlot = async () =>
      page.evaluate(
        name =>
          new Promise((resolve, reject) => {
            const req = indexedDB.open(name);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const r = req.result.transaction('backups').objectStore('backups').get('edit-draft');
              r.onsuccess = () => { resolve(r.result ?? null); req.result.close(); };
              r.onerror = () => reject(r.error);
            };
          }),
        await page.evaluate(() => window.__fitlog.env().db),
      );
    await until(async () => (await draftSlot())?.draft?.exercises?.[0]?.sets?.[0]?.reps === 99, 'the edit draft slot to hold reps 99');
    await page.evaluate(() => (window.__simulateKill = true));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('html[data-fitlog-boot="done"]').waitFor({ state: 'attached', timeout: 15_000 });
    await editPage.first().waitFor({ timeout: 5_000 });
    await dirty.waitFor({ state: 'visible', timeout: 3_000 });
    if ((await reps0().inputValue()) !== '99') throw new Error(`the edit came back without the change (reps=${await reps0().inputValue()})`);
    if ((await repsInDb()) !== 10) throw new Error(`restoring the draft wrote it to the db (reps=${await repsInDb()})`);

    // 改过的编辑页按返回先问（规则 6）：「继续编辑」留在原地，「放弃修改」才丢
    const leaveAsk = page.locator('[data-testid="app-confirm"] [role="dialog"]');
    await page.getByRole('button', { name: /^返回$|^Back$/ }).click();
    await leaveAsk.getByRole('button', { name: /^(继续编辑|Keep editing)$/ }).click();
    await leaveAsk.waitFor({ state: 'detached', timeout: 3_000 });
    if ((await reps0().inputValue()) !== '99') throw new Error('keeping on editing lost the change');
    await page.getByRole('button', { name: /^返回$|^Back$/ }).click();
    await leaveAsk.getByRole('button', { name: /^(放弃修改|Discard changes)$/ }).click();
    await editPage.first().waitFor({ state: 'detached', timeout: 3_000 });
    if ((await repsInDb()) !== 10) throw new Error(`leaving the edit kept the change (reps=${await repsInDb()})`);
    // 放弃过的草稿下次启动不能复活
    await until(async () => (await draftSlot()) === null, 'the discarded edit draft slot to be deleted');

    // 被杀期间原记录在别的设备上改了（D2 审查）：重开时启动拉取把新版合并进来，草稿就不能再接回 ——
    // 接回了，「保存修改」会拿旧字段盖掉那台设备的改动。错在启动接回和启动拉取的先后，跨两个 hook，下层测不到
    await openEdit();
    await reps0().fill('98');
    await dirty.waitFor({ state: 'visible', timeout: 3_000 });
    await until(async () => (await draftSlot())?.draft?.exercises?.[0]?.sets?.[0]?.reps === 98, 'the edit draft slot to hold reps 98');
    await quiesce();
    remote.snapshot = {
      ...remote.snapshot,
      workouts: remote.snapshot.workouts.map(w => (w.id === W_DATE.id ? { ...w, notes: 'E2E 另一台设备', updatedAt: new Date().toISOString() } : w)),
    };
    await page.evaluate(() => (window.__simulateKill = true));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('html[data-fitlog-boot="done"]').waitFor({ state: 'attached', timeout: 15_000 });
    await until(async () => (await draftSlot()) === null, 'the stale edit draft slot to be dropped after the boot pull');
    if (await editPage.first().isVisible()) throw new Error('a draft based on a record the boot pull changed came back to the edit page');
    const merged = await remoteWorkout(W_DATE.id);
    if (merged?.notes !== 'E2E 另一台设备' || merged.exercises[0].sets[0].reps !== 10) {
      throw new Error(`the other device's edit was lost (notes=${merged?.notes}, reps=${merged?.exercises?.[0]?.sets?.[0]?.reps})`);
    }

    await openEdit();
    if ((await reps0().inputValue()) !== '10') throw new Error('discarded edit is still on the bench');
    await reps0().fill('12');
    await dirty.waitFor({ state: 'visible', timeout: 3_000 });
    await save.click();
    await editPage.first().waitFor({ state: 'detached', timeout: 5_000 });
    // 「不该出刊末页」是否定断言：刊末页是结束落库之后才弹，留一个和原来一样的窗口
    await page.waitForTimeout(300);
    if (await page.locator('[data-testid="workout-colophon"]').isVisible().catch(() => false)) throw new Error('saving an edit replayed the colophon');
    const w = await remoteWorkout(W_DATE.id);
    if (w.exercises[0].sets[0].reps !== 12) throw new Error(`save did not write (reps=${w.exercises[0].sets[0].reps})`);
    if (w.finishedAt !== W_DATE.finishedAt) throw new Error(`save moved finishedAt ${W_DATE.finishedAt} → ${w.finishedAt}`);
    const local = await page.evaluate(iso => {
      const d = new Date(iso);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${d.getHours()}:${d.getMinutes()}`;
    }, w.date);
    if (local !== `${threeDaysAgo} 14:33`) throw new Error(`the edit moved the workout to ${local} (was ${threeDaysAgo} 14:33)`);
    await dismissToasts();

    // 编辑旧训练删光动作（上架审查 C90）：保存键照样能点，点了只出去向提示、库里不动、仍在编辑页。
    // 种子里 W_DATE 只有一个动作；按钮的 disabled 和 finishWorkout 的空卡早退各自都会吞掉这一下，下层测不到接线
    await openEdit();
    const exCard = page.locator('.ui-card').filter({ has: page.locator('[data-testid="ledger-field-weight"]') }).first();
    await exCard.getByRole('button', { name: /动作菜单|Exercise menu/ }).click();
    await exCard.getByRole('menuitem', { name: /删除动作|Delete exercise/ }).click();
    await exCard.waitFor({ state: 'detached', timeout: 3_000 });
    await dirty.waitFor({ state: 'visible', timeout: 3_000 });
    if (await save.isDisabled()) throw new Error('save button is disabled after deleting every exercise of a past workout (C90)');
    const toasts = page.locator('[data-testid="toast"]');
    const toasts0 = await toasts.count();
    await save.click();
    await until(async () => (await toasts.count()) > toasts0, 'saving an emptied past workout to explain where to delete it');
    if (!(await editPage.first().isVisible())) throw new Error('saving an emptied past workout left the edit page');
    if ((await remoteWorkout(W_DATE.id))?.exercises?.length !== 1) throw new Error('saving an emptied past workout wrote to the db');
    await page.getByRole('button', { name: /^返回$|^Back$/ }).click();
    await page.locator('[data-testid="app-confirm"] [role="dialog"]').getByRole('button', { name: /^(放弃修改|Discard changes)$/ }).click();
    await editPage.first().waitFor({ state: 'detached', timeout: 3_000 });
    await dismissToasts();

    // 退出编辑同步放回进行中的那场（上架审查 gap-r3-1#1）：编辑页消失的那一次提交里，首页「进行中」就该在。
    // 原来那一次提交里工作台是空场、接回要等一次整表读，空档里点开练会把它顶掉。判的是同一次提交的 DOM，不靠等
    // 复制出来的是和下面要编辑的同一个动作：编辑页里关记录项、改馆名，放在一边的这场也得跟着改（D-01 / D-02）。
    // 错在 App 接线（改的是工作台、没改换下来的那份），下层测不到
    await menuOn(W_DATE.id, /复制为今天的训练|Copy to today/);
    await pickStartGym(page);
    await page.getByRole('button', { name: /^\+?\s*添加组$|Add set/ }).first().click();
    await page.locator('.ledger-row').nth(1).waitFor({ timeout: 3_000 });
    const row0 = page.locator('.ledger-row').first();
    await row0.locator('.set-num').click();
    await row0.and(page.locator('.is-inked')).waitFor({ timeout: 3_000 });
    const gymBtn = page.locator('[data-testid="gym-button"]');
    const gymWas = (await gymBtn.innerText()).trim();
    const gymNew = `${gymWas} 改`;
    const liveRow = async () =>
      page.evaluate(
        name =>
          new Promise((resolve, reject) => {
            const req = indexedDB.open(name);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const r = req.result.transaction('workouts').objectStore('workouts').getAll();
              r.onsuccess = () => { resolve(r.result.find(w => w.status !== 'completed' && !w.finishedAt) ?? null); req.result.close(); };
              r.onerror = () => reject(r.error);
            };
          }),
        await page.evaluate(() => window.__fitlog.env().db),
      );
    await until(async () => (await liveRow())?.exercises?.[0]?.sets?.length === 2, 'the workout in progress to be saved with two sets');
    if (!((await liveRow()).exercises[0].sets[1].weight > 0)) throw new Error('fixture drift: the pending set should carry a weight');
    await page.getByRole('button', { name: /^返回$|^Back$/ }).click();
    await openEdit();
    await reps0().fill('13');
    await dirty.waitFor({ state: 'visible', timeout: 3_000 });
    const editCard = page.locator('.ui-card').filter({ has: page.locator('[data-testid="ledger-field-weight"]') }).first();
    await editCard.getByRole('button', { name: /动作菜单|Exercise menu/ }).click();
    await page.getByRole('menuitem', { name: /动作设置|Exercise settings/ }).click();
    await page.locator('[data-testid="settings-metrics"] button', { hasText: /^(重量|Weight)$/ }).click();
    await page.locator('[data-testid="metric-modal-done"]').click();
    await page.locator('[data-testid="settings-metrics"]').waitFor({ state: 'hidden', timeout: 3_000 });
    await gymBtn.click();
    const options = page.locator('[data-testid="gym-picker"] [data-testid^="gym-option-"]');
    await options.first().waitFor({ timeout: 3_000 });
    const gymIdx = await options.evaluateAll((els, nm) => els.findIndex(e => e.textContent.includes(nm)), gymWas);
    await page.locator(`[data-testid="gym-edit-${gymIdx}"]`).click();
    await page.locator('[data-testid="gym-profile-name"]').fill(gymNew);
    await page.locator('[data-testid="gym-profile-save"]').click();
    await page.locator('[data-testid="gym-review-confirm"]').click();
    await page.locator('[data-testid="gym-profile-form"]').waitFor({ state: 'detached', timeout: 3_000 });
    const picker = page.locator('[data-testid="gym-picker"]');
    if (await picker.isVisible().catch(() => false)) await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'detached', timeout: 3_000 }).catch(() => {});
    await page.evaluate(() => {
      window.__e2eExit = null;
      const editing = () => [...document.querySelectorAll('span')].some(el => /^(编辑训练|Edit workout)$/.test(el.textContent || ''));
      const obs = new MutationObserver(() => {
        if (editing()) return;
        window.__e2eExit = !!document.querySelector('[data-testid="in-progress"]');
        obs.disconnect();
      });
      obs.observe(document.body, { childList: true, subtree: true });
    });
    await save.click();
    await editPage.first().waitFor({ state: 'detached', timeout: 5_000 });
    if ((await page.evaluate(() => window.__e2eExit)) !== true) throw new Error('leaving edit mode left the bench empty for a moment (the workout in progress was not put back in the same commit)');
    await dismissToasts();
    await page.getByRole('button', { name: /开始训练|回到训练|Start Workout|Resume workout/ }).first().click();
    await until(async () => (await gymBtn.innerText()).trim() === gymNew, `the workout page to show the new gym name (D-01)`, 3_000);
    // 动一下让它落盘：库里那行不能被旧副本盖回旧馆名
    await page.getByRole('button', { name: /^\+?\s*添加组$|Add set/ }).first().click();
    await until(async () => (await liveRow())?.exercises?.[0]?.sets?.length === 3, 'the added set to reach the db');
    const aside = await liveRow();
    if (aside.gym !== gymNew) throw new Error(`the put-back workout wrote the old gym name back: ${aside.gym} (D-01)`);
    const left = aside.exercises[0].sets[1].weight;
    if (left !== 0) throw new Error(`weight was turned off while editing, yet the pending set of the workout in progress kept ${left} (D-02)`);
    await page.getByRole('button', { name: /^返回$|^Back$/ }).click();

    // 启动接回还没落定就点开练（上架审查 C06）：不能弹选馆去顶掉进行中的那场，要回到它；加载中不闪新用户的空状态
    await page.evaluate(() => sessionStorage.setItem('e2e_slow_workouts', '1'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /开始训练|Start Workout/ }).first().click();
    const landed = page.locator('[data-testid="finish-button"], [data-testid="gym-picker"], [data-testid="gym-profile-form"]');
    await landed.first().waitFor({ timeout: 8_000 });
    const seen = await page.evaluate(() => window.__e2eSeen);
    if (!seen) throw new Error('fixture drift: the slow-read init script did not run');
    if (seen.picker) throw new Error('tapping start before the in-progress workout was restored opened the gym picker');
    await page.locator('.ledger-row').first().and(page.locator('.is-inked')).waitFor({ timeout: 3_000 });
    await page.locator('html[data-fitlog-boot="done"]').waitFor({ state: 'attached', timeout: 15_000 });
    if (seen.empty) throw new Error('the dashboard flashed the new-user empty state while loading');
    await backAndDiscard(page, { asks: true });
    return 'set nums 1,2,3 · untouched picker clean · draft not persisted · killed edit comes back dirty · discard drops (slot too) · save writes reps only · emptied edit explains, writes nothing · exit puts the live workout back (gym rename and metric off reach it) · start waits for restore';
  },

  // 同步契约：
  //  workout-delete-no-tombstone：推送没送到时删一场，重开 App 拉取旧快照，它不能回来
  //  手动同步：拉取失败时绝不能接着推送（没读到远端就推 = 拿本地盖掉远端）。先跑一遍拉取正常的当对照。
  //  这段放在删除那段前面：推送失败过的删除，重开后会自己补推，补推落在「不该推」的窗口里就分不清是谁推的
  'seeded-edit-global-changes': async ({ page, card, menuOn, remoteWorkout, startWorkout, addExercise, dismissToasts, toDashboard }) => {
    page.setDefaultTimeout(5_000);
    const editPage = page.locator('text=/编辑训练|Edit workout/').first();
    const dirty = page.locator('[data-testid="edit-dirty"]');
    const save = page.locator('[data-testid="finish-button"]');
    const back = page.getByRole('button', { name: /^返回$|^Back$/ }).first();
    const edit = async id => {
      await menuOn(id, /编辑这场|Edit/);
      await editPage.waitFor({ timeout: 5_000 });
    };
    const cardMenu = () => page.getByLabel(/动作菜单|Exercise menu/).first().click();

    // 在练一场「哑铃弯举 · 左」，做完一组
    await startWorkout();
    await addExercise('哑铃弯举');
    await page.locator('.ledger-row .set-num').first().click();
    const bench = () => page.evaluate(async () => (await window.__fitlog.backup.build()).snapshot.workouts.find(w => !w.finishedAt && w.status !== 'completed' && w.exercises?.[0]?.name === '哑铃弯举'));
    await cardMenu();
    await page.locator('[role="menuitem"]', { hasText: /换做法|Switch variant/ }).click();
    await page.locator('[data-testid="variant-option"]', { hasText: '左' }).first().click();
    await until(async () => (await bench())?.exercises[0].variantId === 'e2e_l', 'the live card to take the left variant');
    await back.click();

    // 编辑旧训练时删掉这个做法：旧记录不动、不亮「已修改」；放在一边的那场回到标准
    await edit(W_ALT_LR.id);
    await cardMenu();
    await page.locator('[role="menuitem"]', { hasText: /换做法|Switch variant/ }).waitFor({ timeout: 3_000 });
    // 这个动作只在这场和在练的那场里有：两场都不算历史，菜单里不出「历史」
    if (await page.locator('[data-testid="card-history"]').count()) throw new Error('the workout set aside counts as history while another one is being edited');
    await page.locator('[role="menuitem"]', { hasText: /换做法|Switch variant/ }).click();
    await page.getByLabel(/^(删除|Delete) 左$/).click();
    await acceptAppConfirm(page);
    await until(async () => !(await bench())?.exercises[0].variantId, 'the workout set aside to fall back to the standard variant');
    await page.keyboard.press('Escape');
    if (await dirty.count()) throw new Error('deleting a variant changed the old workout being edited');
    await back.click();
    if ((await remoteWorkout(W_ALT_LR.id)).exercises[0].variantId !== 'e2e_l') throw new Error('the old record lost its variant');

    // 编辑旧训练时给它的馆改名：内容没动，不亮「已修改」；再改一处、被杀，重开接得回来
    const form = page.locator('[data-testid="gym-profile-form"]');
    await edit(W_DATE.id);
    await page.locator('[data-testid="gym-button"]').click();
    await page.locator('[data-testid^="gym-option-"]').first().click();
    await dirty.waitFor({ timeout: 3_000 });
    await save.click();
    await editPage.waitFor({ state: 'detached', timeout: 5_000 });
    await dismissToasts();
    await edit(W_DATE.id);
    await page.locator('[data-testid="gym-button"]').click();
    await page.locator('[data-testid^="gym-edit-"]').first().click();
    await form.waitFor({ timeout: 3_000 });
    await page.locator('[data-testid="gym-profile-name"]').fill('E2E 改名馆');
    await page.locator('[data-testid="gym-profile-save"]').click();
    const confirm = page.locator('[data-testid="gym-review-confirm"]');
    await form.waitFor({ state: 'detached', timeout: 1_500 }).catch(() => {});
    if (await confirm.isVisible()) await confirm.click();
    await until(async () => (await remoteWorkout(W_DATE.id))?.gym === 'E2E 改名馆', 'the edited workout in the db to take the new gym name');
    if (await dirty.count()) throw new Error('renaming the gym marked the untouched edit as changed');
    await page.locator('.ledger-row').first().locator('[data-testid="ledger-field-reps"] input').fill('77');
    await dirty.waitFor({ timeout: 3_000 });
    await settle(page);
    await page.evaluate(() => (window.__simulateKill = true));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('html[data-fitlog-boot="done"]').waitFor({ state: 'attached', timeout: 15_000 });
    await editPage.waitFor({ timeout: 5_000 });
    await dirty.waitFor({ timeout: 3_000 });
    await back.click();
    await page.getByRole('button', { name: /^(放弃修改|Discard changes)$/ }).click();
    await toDashboard();
    await card(W_DATE.id).waitFor({ timeout: 3_000 });
    return 'old record kept its variant, live one released, gym renamed without a false edit, draft survived the kill';
  },

  'seeded-sync-contract': async ({ page, remote, expectedConsole, card, menuOn, relaunch, quiesce, dismissToasts }) => {
    await quiesce();
    const sync = page.locator('[data-testid="header-sync"]');
    const waitIdle = () => page.waitForFunction(() => !document.querySelector('[data-testid="header-sync"]')?.disabled, null, { timeout: 10_000 });
    let before = remote.puts;
    await sync.click();
    await until(() => remote.puts > before, 'the healthy sync to PUT').catch(() => {});
    await waitIdle();
    if (remote.puts <= before) throw new Error('control: sync with a healthy pull did not PUT');
    remote.failGets = true;
    expectedConsole.add('push skipped');
    try {
      before = remote.puts;
      const gets0 = remote.gets;
      await sync.click();
      // 这次拉取被拒之后才轮到「推不推」：先等拉取真的发出去了，再等按钮回到空闲
      await until(() => remote.gets > gets0, 'the sync to attempt a pull');
      await waitIdle();
      // 「不该推」是否定断言：拉取失败后留 1 s 看有没有补推
      await page.waitForTimeout(1_000);
      if (remote.puts !== before) throw new Error(`pull failed but sync still PUT ${remote.puts - before}x`);
      if (!/bg-danger/.test((await sync.getAttribute('class')) || '')) throw new Error('sync button should show the error state after a failed pull');
    } finally {
      remote.failGets = false;
      expectedConsole.delete('push skipped');
    }
    await dismissToasts();

    remote.failPuts = true;
    const attempts0 = remote.putAttempts;
    await menuOn(W_DEL.id, /删除|Delete/);
    await acceptAppConfirm(page); // 删整场要确认（2026-10-25）
    await card(W_DEL.id).waitFor({ state: 'detached', timeout: 3_000 });
    // 删除和墓碑是当场写的：等删除之后那次防抖推送真的试过、被拒
    await until(() => remote.putAttempts > attempts0, 'the debounced push after the delete to be attempted', 8_000);
    if (!(remote.snapshot.workouts || []).some(w => w.id === W_DEL.id)) throw new Error('fixture drift: the server copy should still have the deleted workout');
    await relaunch();
    remote.failPuts = false;
    if (await card(W_DEL.id).count()) throw new Error('deleted workout came back after reload — 推送失败时被拉取复活');
    await dismissToasts();
    return 'failed pull → no PUT; delete survives a failed push + stale pull';
  },

  // 「我的」页的数据：
  //  avatar-bloats-storage：头像缩成小 JPEG、只存一份（current_user 不再带）；旧版存的原图启动时缩一次
  //  lbs 下记一笔体重：按 kg 落库、推到远端（目标值的 kg ↔ lbs 在 logic-check「目标值换算」）
  'seeded-profile-data': async ({ page, remote, relaunch, quiesce, remoteSnap }) => {
    const { default: sharp } = await import('sharp');
    const W = 900, Hh = 700;
    const noise = Buffer.alloc(W * Hh * 3);
    for (let i = 0; i < noise.length; i++) noise[i] = Math.floor(Math.random() * 256); // 真噪声：PNG 压不动，才像相册原图那么大
    const png = await sharp(noise, { raw: { width: W, height: Hh, channels: 3 } }).png().toBuffer();
    const bigDataUrl = `data:image/png;base64,${png.toString('base64')}`;
    const avatarState = () =>
      page.evaluate(() => {
        const a = localStorage.getItem(lsKey('fitlog_avatar_data_url')) || '';
        const u = JSON.parse(localStorage.getItem(lsKey('fitlog_current_user')) || '{}');
        return { len: a.length, jpeg: a.startsWith('data:image/jpeg'), userHasAvatar: 'avatarUrl' in u };
      });
    // 旧数据：两处各一整张原图；一条体重从远端拉下来
    await quiesce();
    const daysAgoIso = d => new Date(Date.now() - d * 86400000).toISOString();
    remote.snapshot = {
      ...remote.snapshot,
      weightLogs: [{ id: 'seed_w1', userId: 'u_guest', weight: 80, date: daysAgoIso(1), unit: 'kg' }],
    };
    await page.evaluate(url => {
      localStorage.setItem(lsKey('fitlog_avatar_data_url'), url);
      const u = JSON.parse(localStorage.getItem(lsKey('fitlog_current_user')) || '{}');
      localStorage.setItem(lsKey('fitlog_current_user'), JSON.stringify({ ...u, avatarUrl: url }));
    }, bigDataUrl);
    await relaunch();
    // 启动时缩旧图是异步的（解码 + 画布）：等存储里换成 JPEG，超时就是没缩
    const legacy = await until(async () => {
      const s = await avatarState();
      return s.jpeg && s;
    }, 'the legacy avatar to be re-encoded on start').catch(() => avatarState());
    if (!legacy.jpeg || legacy.len > 80_000) throw new Error(`legacy avatar not shrunk on start: ${JSON.stringify(legacy)} (was ${bigDataUrl.length} chars)`);
    if (legacy.userHasAvatar) throw new Error('fitlog_current_user still carries a second avatar copy');

    await page.getByRole('button', { name: '记录体重', exact: true }).click();
    const dlg = page.getByRole('dialog');
    await dlg.locator('.scrub-num input').fill('176.4');
    // 补记昨天的体重（日期栏）：存下的是昨天那天，不是今天
    await dlg.locator('[data-testid="weight-date"]').fill(torontoYmd(1));
    await dlg.getByRole('button', { name: '保存' }).click();
    await dlg.waitFor({ state: 'hidden', timeout: 3_000 });
    const logged = ((await remoteSnap())?.weightLogs || []).filter(w => w.id !== 'seed_w1');
    if (logged.length !== 1 || Math.abs(logged[0].weight - 80) > 0.05) throw new Error(`176.4 lbs should reach the remote as one ~80 kg entry, got ${JSON.stringify(logged)}`);

    // 活跃度点读：点一格只选中它；没练的那天没有「看这天」，有训练的那天点「看这天」回首页并落到那一天的卡
    // 没练的那天取四天前：种子在 1 / 2 / 3 / 5 天前都有训练
    await page.locator('nav button', { hasText: /^我的$|^Profile$/ }).click();
    const heatCell = n => page.locator(`[data-testid="heatmap-cell-${torontoYmd(n)}"]`);
    await heatCell(4).click();
    await page.locator(`[data-testid="heatmap-cell-${torontoYmd(4)}"][aria-pressed="true"]`).waitFor({ timeout: 3_000 });
    if (await page.locator('[data-testid="heatmap-jump"]').count()) throw new Error('没练的那天不该有「看这天」');
    await heatCell(1).click();
    await page.locator('[data-testid="heatmap-jump"]').click();
    await page.locator(`[data-testid="timeline-session-${W_HEAT.id}"]`).waitFor({ state: 'visible', timeout: 5_000 });
    const loggedDay = new Date(logged[0].date).toLocaleDateString('en-CA', { timeZone: TZ });
    if (loggedDay !== torontoYmd(1)) throw new Error(`weight back-dated to yesterday should be stored on ${torontoYmd(1)}, got ${loggedDay}`);
    // 新上传：先清掉存的那份，好看出这次上传写了什么
    await page.locator('nav button', { hasText: /^我的$|^Profile$/ }).click();
    await page.evaluate(() => localStorage.removeItem(lsKey('fitlog_avatar_data_url')));
    await page.locator('input[type="file"][accept="image/*"]').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: png });
    const up = await until(async () => {
      const s = await avatarState();
      return s.len > 0 && s;
    }, 'the uploaded avatar to be stored').catch(() => avatarState());
    if (!up.jpeg || up.len > 80_000) throw new Error(`uploaded avatar not shrunk: ${JSON.stringify(up)}`);
    if (up.userHasAvatar) throw new Error('upload wrote a second avatar copy into fitlog_current_user');
    if (!(await page.locator('[data-testid="avatar-button"] img').getAttribute('src'))?.startsWith('data:image/jpeg')) throw new Error('profile does not show the shrunk avatar');
    // 有头像时点头像：先问换一张还是移除；移除要确认，存的是空串墓碑（同步时不被远端的旧头像盖回来）
    await page.locator('[data-testid="avatar-button"]').click();
    await page.locator('[data-testid="avatar-remove"]').click();
    await acceptAppConfirm(page);
    await until(async () => (await avatarState()).len === 0, 'the avatar tombstone');
    if (await page.locator('[data-testid="avatar-button"] img').count()) throw new Error('avatar still shown after removing');
    // 首选项弹层（useSheetSwipeClose，Modal 底部弹层同一份）：下拉的三种收尾，最后一拉关掉它
    await page.locator('[data-testid="prefs-entry"]').click();
    const prefsSheet = page.locator('[data-testid="prefs-sheet"]');
    await until(async () => Math.abs(await prefsSheet.evaluate(el => el.getBoundingClientRect().bottom - innerHeight)) < 1, 'the prefs sheet to finish sliding in');
    await sheetPulls(page, '[data-testid="prefs-sheet"]', '.overflow-y-auto');
    return `avatar legacy ${bigDataUrl.length} → ${legacy.len}, upload → ${up.len}; weight logged ${logged[0].weight.toFixed(2)} kg`;
  },

  // 目标的新建 / 编辑（审查 C72、C74）：表单里的状态和弹窗命中，logic-check 摸不到
  //  连点「保存」、退场中再点：库里只有一条（退场中那一下落不到面板上）
  //  存完再点添加：表单是干净的；编辑切到「每周场数」填个数：存下的是新形状、单位标记跟着类型；清空名字：保存键灰着
  'seeded-goals': async ({ page, toDashboard }) => {
    const goalsInDb = async () =>
      page.evaluate(
        name =>
          new Promise((resolve, reject) => {
            const req = indexedDB.open(name);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const r = req.result.transaction('goals').objectStore('goals').getAll();
              r.onsuccess = () => { resolve(r.result); req.result.close(); };
              r.onerror = () => reject(r.error);
            };
          }),
        await page.evaluate(() => window.__fitlog.env().db),
      );
    // 先记一笔体重：体重目标的当前值从它现算
    await page.getByRole('button', { name: '记录体重', exact: true }).click();
    const wDlg = page.getByRole('dialog');
    await wDlg.locator('.scrub-num input').fill('176');
    await wDlg.getByRole('button', { name: '保存' }).click();
    await wDlg.waitFor({ state: 'detached', timeout: 3_000 });

    await page.locator('nav button', { hasText: /训练计划|Plan/ }).click();
    await page.locator('[data-testid="plan-subview-goals"]').click();
    await page.locator('[data-testid="goal-add"]').click();
    const dlg = page.getByRole('dialog');
    await dlg.waitFor({ state: 'visible' });
    await dlg.locator('input:not(.scrub-num input)').fill('E2E 目标');
    await dlg.getByLabel('目标值').fill('170');
    await page.waitForFunction(() => !document.querySelector('[data-testid="goal-confirm"]')?.disabled);
    // 表单是从底部滑上来的面板：等保存键滑进视口再量它的位置（滑到一半量到的点在屏幕外，手指也点不到）
    await page.waitForFunction(() => {
      const b = document.querySelector('[data-testid="goal-confirm"]').getBoundingClientRect();
      return b.bottom <= innerHeight && document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('[data-testid="goal-confirm"]');
    });

    // 页内点：elementFromPoint 取确定键中心的元素再 click，像真的手指；隔两帧（人连点的间隔，同一毫秒的两下 Date.now() 会撞 id、假绿）再点一下；
    // 然后等面板进入退场（弹窗壳退场期带 pointer-events-none，居中和底部面板两种形态都是），在同一点再点一下：命中的不该是面板里的东西
    const hit = await page.evaluate(async () => {
      const frame = () => new Promise(r => requestAnimationFrame(() => r()));
      const panel = document.querySelector('[role="dialog"]');
      const b = document.querySelector('[data-testid="goal-confirm"]').getBoundingClientRect();
      const x = b.left + b.width / 2, y = b.top + b.height / 2;
      const tap = () => {
        const el = document.elementFromPoint(x, y);
        el?.click();
        return el;
      };
      tap();
      await frame();
      await frame();
      tap();
      const t0 = performance.now();
      while (!panel.classList.contains('pointer-events-none')) {
        if (performance.now() - t0 > 3000) return { leaving: false };
        await frame();
      }
      const el = tap();
      return { leaving: true, inPanel: !!el && panel.contains(el) };
    });
    if (!hit.leaving) throw new Error('add-goal panel never started leaving');
    if (hit.inPanel) throw new Error('a tap during the exit animation still landed inside the panel');
    await dlg.waitFor({ state: 'detached', timeout: 3_000 });
    const saved = await goalsInDb();
    if (saved.length !== 1) throw new Error(`double / exit-time taps should store one goal, got ${saved.length}`);

    // 存完复位（取消保留草稿不在这里测）：名字不是上一次存的（新建先带默认类别的自动名），目标值空着所以存不了
    await page.locator('[data-testid="goal-add"]').click();
    await dlg.waitFor({ state: 'visible' });
    const nameInput = dlg.locator('input:not(.scrub-num input)');
    if ((await nameInput.inputValue()) === 'E2E 目标') throw new Error('add-goal form kept the last saved name');
    if (!(await page.locator('[data-testid="goal-confirm"]').isDisabled())) throw new Error('empty add-goal form can be confirmed');

    // 力量：动作从「添加动作」那套弹层里搜着选，点行就回表单、名字跟着带出来；存下的是稳定键
    await dlg.getByRole('button', { name: '力量' }).click();
    await page.locator('[data-testid="goal-lift"]').click();
    const liftSheet = page.locator('[data-testid="picker-sheet"][aria-label="选动作"]');
    await liftSheet.locator('input').fill('杠铃平板卧推');
    await liftSheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: '杠铃平板卧推' }).first().click();
    await page.waitForFunction(() => document.querySelector('[data-testid="picker-sheet"][aria-label="选动作"]')?.parentElement?.getAttribute('aria-hidden') === 'true');
    await page.waitForFunction(() => document.querySelector('[role="dialog"] input:not(.scrub-num input)')?.value.includes('杠铃平板卧推'));
    await dlg.getByLabel('目标值').fill('120');
    await page.locator('[data-testid="goal-confirm"]').click();
    await dlg.waitFor({ state: 'detached', timeout: 3_000 });
    const lifted = (await goalsInDb()).find(g => g.type === 'strength');
    if (!lifted?.lift?.startsWith('bp_barbell|') || lifted.title !== '杠铃平板卧推') throw new Error(`strength goal is not bound to the picked lift: ${JSON.stringify(lifted)}`);
    const firstEdit = page.locator('[data-testid="goal-card"]', { hasText: 'E2E 目标' }).locator('[data-testid="goal-edit"]');

    // 编辑切到每周场数（各类的目标值不是一种数，切过去要重填）：单位标记跟着类型走，旧形状的字段不再写
    await firstEdit.click();
    await dlg.waitFor({ state: 'visible' });
    await dlg.getByRole('button', { name: '每周场数' }).click();
    if (!(await page.locator('[data-testid="goal-confirm"]').isDisabled())) throw new Error('switching goal type kept the old target value');
    await dlg.getByLabel('目标值').fill('4');
    await page.locator('[data-testid="goal-confirm"]').click();
    await dlg.waitFor({ state: 'detached', timeout: 3_000 });
    const edited = (await goalsInDb()).find(g => g.title === 'E2E 目标');
    if (edited.type !== 'frequency' || edited.unit !== 'times/week' || edited.targetValue !== 4 || 'category' in edited) throw new Error(`edited goal is not a clean frequency goal: ${JSON.stringify(edited)}`);
    // 清空名字：存不进去
    await firstEdit.click();
    await dlg.waitFor({ state: 'visible' });
    await dlg.locator('input:not(.scrub-num input)').fill('');
    if (!(await page.locator('[data-testid="goal-confirm"]').isDisabled())) throw new Error('edit-goal can save an empty name');
    await dlg.getByRole('button', { name: '取消' }).click();
    await dlg.waitFor({ state: 'detached', timeout: 3_000 });
    // 子页记在 storage 里：切回日程，不影响同一片后面的步骤；等它切过去再回首页
    const schedTab = page.locator('[data-testid="plan-subview-schedule"]');
    await schedTab.click();
    await page.waitForFunction(() => document.querySelector('[data-testid="plan-subview-schedule"]')?.getAttribute('aria-selected') === 'true');
    await toDashboard();
    return `1 goal after double + exit taps; edited → ${edited.type}/${edited.unit}`;
  },

  // 选动作 / 动作库：
  //  从动作库删除＝隐藏：先确认（取消不删）、不出撤销条，定义留在 customExercises、覆盖层打 hidden；顶栏全局撤销摘掉，自建列表顺序不变
  //  remove-last-exercise-not-persisted：新训练删光动作 → 这场从库里删掉（写墓碑）；删了再加回来照常落盘
  //  弹层里本次加过的再点一下＝取消；「完成」关弹层；卡头「底稿」点开看上次的几组
  //  hidden-builtin-name-locked：用删掉的动作名新建＝把它恢复出来（不建第二个同名的）
  'seeded-picker-and-library': async ({ page, card, readLs, workoutTombstones, remoteWorkout, dismissToasts, startWorkout }) => {
    const sheet = page.locator('[data-testid="picker-sheet"]');
    const search = sheet.locator('input[type="text"]');
    const menu = page.locator('[data-testid="row-action-menu"]');
    const customIds = async () => ((await readLs('fitlog_custom_exercises')) || []).map(d => d.id).join(',');
    const hidden = async () => !!(await readLs('fitlog_exercise_overrides'))?.[DEF_C.id]?.hidden;
    const deleteFromLibrary = async row => {
      await longPress(page, row);
      await menu.waitFor({ state: 'visible', timeout: 3_000 });
      await menu.getByRole('button', { name: /从动作库删除|Delete from library/ }).click();
      const dlg = page.locator('[data-testid="app-confirm"] [role="dialog"]');
      await until(async () => (await hidden()) || (await dlg.isVisible().catch(() => false)), 'the delete to land or ask');
    };

    const before = await customIds();
    await startWorkout();
    await page.locator('[data-testid="open-picker-sheet"]').click();
    await search.fill('E2E自建甲');
    const row = sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: 'E2E自建甲' }).first();
    await row.waitFor({ state: 'visible', timeout: 3_000 });
    await deleteFromLibrary(row);
    // 规则 1：删已存盘的东西先确认。取消＝原样、动作面板还开着
    if (await hidden()) throw new Error('library delete did not ask first');
    const ask = page.locator('[data-testid="app-confirm"]');
    await ask.getByRole('button', { name: /^(取消|Cancel)$/ }).click();
    await ask.locator('[role="dialog"]').waitFor({ state: 'hidden', timeout: 3_000 });
    if (await hidden()) throw new Error('cancelled library delete still hid it');
    await menu.getByRole('button', { name: /从动作库删除|Delete from library/ }).click();
    await acceptAppConfirm(page);
    await until(hidden, 'the confirmed delete to land');
    if ((await customIds()) !== before) throw new Error('delete removed the custom definition');
    if (!(await hidden())) throw new Error('delete did not mark it hidden');
    if (await row.isVisible().catch(() => false)) throw new Error('hidden exercise still listed');
    if (await page.locator('[data-testid="toast-undo"]').count()) throw new Error('library delete still shows an undo toast');
    // 弹层盖着顶栏：关掉弹层再按全局撤销（顺带：下拉的三种收尾，最后一拉关掉它）
    await search.fill('');
    await search.blur();
    await sheetPulls(page, '[data-testid="picker-sheet"]', 'div.overflow-y-auto.pb-6');
    await page.locator('[data-testid="global-undo"]').last().click();
    await until(async () => !(await hidden()), 'global undo to unhide the deleted exercise');
    if ((await customIds()) !== before) throw new Error('undo changed the custom list order');
    await dismissToasts();

    // 删光动作：已经在空的新训练里
    const exCards = page.locator('.ui-card').filter({ has: page.locator('[data-testid="ledger-field-weight"]') });
    const exCard = exCards.first();
    const addFirst = async () => {
      await page.locator('[data-testid="open-picker-sheet"]').click();
      await sheet.locator('[data-testid="picker-sheet-exercise"]').first().click();
      await page.locator('[data-testid="picker-sheet-close"]').click();
      await exCard.waitFor({ state: 'visible', timeout: 3_000 });
    };
    const removeIt = async () => {
      await exCard.getByRole('button', { name: /动作菜单|Exercise menu/ }).click();
      await exCard.getByRole('menuitem', { name: /删除动作|Delete exercise/ }).click();
      await exCard.waitFor({ state: 'detached', timeout: 3_000 });
    };
    await addFirst();
    const t0 = await workoutTombstones();
    await removeIt();
    const t1 = await until(async () => {
      const t = await workoutTombstones();
      return t.length > t0.length && t;
    }, 'emptying a new workout to write a workout tombstone').catch(() => workoutTombstones());
    const added = t1.filter(x => !t0.includes(x));
    if (added.length !== 1) throw new Error(`emptying a new workout should tombstone it, got ${JSON.stringify(added)}`);
    const wid = added[0];
    if (await page.locator('[data-testid="toast-undo"]').count()) throw new Error('deleting an exercise still shows an undo toast');
    const remoteIds = () =>
      page.evaluate(async () => {
        await window.__fitlog.flush();
        return ((await window.__fitlog.fetchRemote())?.workouts || []).map(w => w.id);
      });
    const ids0 = await remoteIds();
    await addFirst();
    // 工作台落本地库是异步的：等远端（flush 之后）出现一条新的，再判它对不对
    const fresh = await until(async () => {
      const f = (await remoteIds()).filter(id => !ids0.includes(id));
      return f.length && f;
    }, 'the re-added workout to persist').catch(() => []);
    if (fresh.length !== 1 || fresh[0] === wid || (await workoutTombstones()).includes(fresh[0])) {
      throw new Error(`re-adding after emptying should persist under a new id, got ${JSON.stringify(fresh)} (old ${wid})`);
    }
    await removeIt();
    await page.getByLabel(/^返回$|^Back$/).first().click();
    // 离开＝底栏回来；问了什么就先确认
    await page.locator('nav').first().waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
    if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) await acceptAppConfirm(page);
    await card(W_HEAT.id).waitFor({ state: 'visible', timeout: 5_000 });
    if (await card(wid).count()) throw new Error('emptied workout still shows on the timeline');
    if (await remoteWorkout(wid)) throw new Error('emptied workout still in the snapshot');

    // 点一下加一张、再点再加一张（不当成取消）、底部「完成」关弹层；底稿抄自上次 → 卡头点开看那次的几组
    await startWorkout();
    await page.locator('[data-testid="open-picker-sheet"]').click();
    await search.fill('杠铃平板卧推');
    const bench = sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: '杠铃平板卧推' }).first();
    await bench.click();
    let tapAt = Date.now();
    await until(async () => (await exCards.count()) >= 1, 'the tap to add a card');
    await paceFrom(tapAt, PICK_DEDUPE_MS);
    // 过了去重窗口再数：一下加出两张（pointerup + click 各算一次）这时也该露出来了
    if ((await exCards.count()) !== 1) throw new Error(`one tap should add one card, got ${await exCards.count()}`);
    await bench.click(); // 再点＝再加一张
    await until(async () => (await exCards.count()) === 2, 'the second tap to add a second card');
    await page.locator('[data-testid="picker-done"]').click();
    // 弹层常驻挂载、关了只是移出屏幕 + pointer-events-none，isVisible 看不出来，查类名
    await until(() => page.evaluate(() => !!document.querySelector('[data-testid="picker-sheet"]')?.closest('.pointer-events-none')), 'the sheet to close');
    await page.locator('[data-testid="prefill-from"]').first().click();
    await page.locator('[data-testid="prefill-last"]').first().waitFor({ state: 'visible', timeout: 3_000 });

    // 同名新建＝恢复：先从库里删掉 E2E自建甲，再用这个名字新建
    await page.locator('[data-testid="open-picker-sheet"]').click();
    await search.fill('E2E自建甲');
    await row.waitFor({ state: 'visible', timeout: 3_000 });
    await deleteFromLibrary(row);
    await acceptAppConfirm(page);
    await until(hidden, 'the second delete to land');
    await dismissToasts();
    await search.fill('');
    await search.fill('E2E自建甲');
    await sheet.getByRole('button', { name: /新建「E2E自建甲」/ }).click();
    const dlg = page.locator('[role="dialog"]').filter({ has: page.locator('input') }).last();
    await dlg.waitFor({ state: 'visible', timeout: 3_000 });
    await dlg.getByRole('button', { name: /^(保存|Save)$/ }).click();
    // 建好＝弹窗关掉；被拒的话弹窗留着
    await dlg.waitFor({ state: 'detached', timeout: 3_000 }).catch(() => {});
    if (await dlg.isVisible().catch(() => false)) throw new Error('create with a deleted name was refused');
    if (await hidden()) throw new Error('create with a deleted name did not restore it');
    const defs = (await readLs('fitlog_custom_exercises')) || [];
    if (defs.filter(d => d.name.cn === 'E2E自建甲').length !== 1) throw new Error('create with a deleted name made a duplicate definition');
    // 用孤儿并入动作的名字新建＝拆回并加卡。防的错下层测不到：拆回是 setState，同一事件里加卡的闭包还认它是目标的别名，
    // 卡挂到目标名下（第 17 批审查）
    await search.fill('');
    await search.fill('E2E并入丙');
    await sheet.getByRole('button', { name: /新建「E2E并入丙」/ }).click();
    await dlg.waitFor({ state: 'visible', timeout: 3_000 });
    await dlg.getByRole('button', { name: /^(保存|Save)$/ }).click();
    await dlg.waitFor({ state: 'detached', timeout: 3_000 });
    await until(async () => (await exCards.filter({ hasText: 'E2E并入丙' }).count()) === 1, 'the unmerged card to be added');
    if (await exCards.filter({ hasText: 'E2E目标乙' }).count()) throw new Error('create with an orphan merge name added a card under the target');
    if ((await readLs('fitlog_exercise_overrides'))?.[DEF_ORPHAN.id]?.mergedInto) throw new Error('create with an orphan merge name did not unmerge it');
    // 名字面板离开即存（B43）：「离开吞输入」只在 UI 流程里出现，下层测不到。
    // 新建部位后直接点「完成」，名字不丢；器材改名后点遮罩，改的名字存下
    await search.fill('');
    await page.locator('[data-testid="region-arrange"]').click();
    await sheet.locator('[data-testid="edit-parts-open-entry"]').click();
    const parts = page.locator('[data-testid="edit-parts"]');
    await parts.locator('[data-testid="edit-parts-new"]').click();
    await parts.locator('input').fill('E2E新部位');
    await parts.getByRole('button', { name: /^(完成|Done)$/ }).click();
    await parts.waitFor({ state: 'detached', timeout: 3_000 });
    const tags = async () => ((await readLs('fitlog_custom_tags')) || []).map(t => t.name);
    await until(async () => (await tags()).includes('E2E新部位'), 'the new part to survive tapping Done');
    await sheet.getByRole('button', { name: /^(编辑器材|Edit gear)$/ }).click();
    await page.locator('[data-testid="equip-row"]').first().click();
    const equipPanel = page.locator('[data-testid="equip-menu"]');
    const equipInput = equipPanel.locator('input').first();
    await equipInput.fill('E2E改名器材');
    await equipPanel.click({ position: { x: 4, y: 4 } });
    await equipPanel.waitFor({ state: 'detached', timeout: 3_000 });
    await until(async () => (await page.locator('[data-testid="equip-row"]').allTextContents()).some(t => t.includes('E2E改名器材')), 'the scrim tap to save the gear rename');
    await page.locator('[data-testid="arrange-equip"]').click({ position: { x: 4, y: 4 } });
    await page.locator('[data-testid="region-arrange"]').click();
    await page.locator('[data-testid="picker-sheet-close"]').click();
    await backAndDiscard(page);
    return `library delete = hide + undo · emptied ${wid} dropped · tap twice adds twice · same-name create restores · orphan name unmerges · new part survives Done · scrim saves a rename`;
  },

  // 「继续这场」接回来的训练删光动作，不整场删（用户定）：里面是真正练过的组
  'seeded-resumed-emptied-keeps-workout': async ({ page, card, menuOn, workoutTombstones, remoteSnap, remoteWorkout }) => {
    // 先结束一场（复制 W_HEAT、做完一组），它就是「刚结束、能接回」的那场
    await menuOn(W_HEAT.id, /复制为今天的训练|Copy to today/);
    await pickStartGym(page);
    const row0 = page.locator('.ledger-row').first();
    await row0.locator('[data-testid="ledger-field-weight"] input').fill('200');
    await row0.locator('.set-num').click();
    await row0.and(page.locator('.is-inked')).waitFor({ timeout: 3_000 });
    // 结束前的样子：第 1 组做完，其余还是底稿（结束会把有数的底稿记成已做；继续这场要原样接回，B40）
    const ghostsBefore = await page.locator('.ledger-row.is-ghost').count();
    if (ghostsBefore < 1) throw new Error('fixture drift: the copied workout has no draft rows left');
    await endWorkout(page);
    await dismissColophon(page);
    const done = ((await remoteSnap())?.workouts || []).filter(w => w.finishedAt);
    done.sort((a, b) => new Date(b.finishedAt) - new Date(a.finishedAt));
    const latest = done[0];
    if (!latest || latest.id === W_HEAT.id) throw new Error('fixture drift: the copied workout did not finish');

    await menuOn(latest.id, /继续这场|Resume/);
    await page.locator('[data-testid="finish-button"]').first().waitFor({ timeout: 5_000 });
    await until(async () => (await page.locator('.ledger-row.is-ghost').count()) === ghostsBefore, `${ghostsBefore} draft rows back after resume`);
    // 被系统回收后重开：「是接回来的」只剩结束记号认得
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('html[data-fitlog-boot="done"]').waitFor({ state: 'attached', timeout: 15_000 });
    await page.locator('nav [data-testid="nav-fab"], nav button').first().waitFor();
    if (!(await page.locator('.ledger-row').first().isVisible().catch(() => false))) await page.getByRole('button', { name: /回到训练|Back to workout/ }).first().click();
    await page.locator('.ledger-row').first().waitFor({ timeout: 5_000 });
    const t0 = await workoutTombstones();
    const cards = page.locator('.ui-card').filter({ has: page.locator('[data-testid="ledger-field-weight"]') });
    for (let n = await cards.count(); n > 0; n--) {
      const c = cards.first();
      await c.getByRole('button', { name: /动作菜单|Exercise menu/ }).click();
      await c.getByRole('menuitem', { name: /删除动作|Delete exercise/ }).click();
      await until(async () => (await cards.count()) === n - 1, `exercise card #${n} to go away`);
    }
    // 「不该写墓碑」是否定断言，等不到它的结果：删光之后留一个窗口
    await page.waitForTimeout(400);
    const added = (await workoutTombstones()).filter(x => !t0.includes(x));
    if (added.length) throw new Error(`emptying a resumed workout tombstoned ${JSON.stringify(added)} — 整场被删`);
    await page.getByLabel(/^返回$|^Back$/).first().click();
    await page.locator('nav').first().waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {});
    if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) await acceptAppConfirm(page);
    await card(latest.id).waitFor({ state: 'visible', timeout: 5_000 });
    const w = await remoteWorkout(latest.id);
    if (!w || !w.exercises?.length) throw new Error('resumed workout lost its recorded exercises');
    return `workout ${latest.id} kept (${w.exercises.length} exercise)`;
  },

  // 排计划走训练页的计划模式：连续选动作、新建动作进计划不进训练；重量按当前单位（lbs）填、存 kg，改过的卡带逐组目标；
  // 保存的是计划：远端快照的 workouts 里没有计划工作台那一场（往下走到结束训练那条路就会写进去）；
  // 开练底稿按今天的馆就近取整：137 lb 杠铃 → 135（原来的 bug 是把 lb 当 kg 再换一次：135 → 297.62）
  'seeded-plan-target-unit': async ({ page, remote, remoteSnap, quiesce, relaunch, startWorkout, addExercise }) => {
    // 先留一场在练的（加了动作、一组没做）：下面排计划时它被换下工作台，排到一半进程被杀，它得还在
    await startWorkout();
    await addExercise('哑铃弯举');
    await page.getByLabel(/^返回$|^Back$/).first().click();
    await page.locator('[data-testid="in-progress"]').waitFor({ state: 'visible', timeout: 3_000 });
    await page.locator('[data-testid="tab-plan"]').click();
    await page.locator('[data-testid="plan-subview-schedule"]').click();
    // 拉取合并进来的计划（种子里只有远端有）不用重开 App 就在日程页上
    await page.locator(`[data-testid="schedule-item-${P_PULLED.id}"]`).waitFor({ state: 'visible', timeout: 3_000 });
    await page.locator('[data-testid="schedule-add-btn"]').click();
    // 排计划先选馆（和开练同一个弹层）
    await page.locator('[data-testid="gym-picker"]').waitFor({ state: 'visible', timeout: 3_000 });
    await pickStartGym(page);
    const editor = page.locator('[data-testid="plan-editor"]');
    await editor.waitFor({ state: 'visible' });
    // 顶栏切到 kg：磅片馆的卡照旧写 lb，下面填的 137 是磅
    await page.locator('[data-testid="unit-toggle"]').click();
    // 空的计划页按返回、再按顶栏撤销：撤销把编辑态写回来了，人得回到计划页上。留在日程页的话编辑态看不见也出不去，
    // 首页「进行中」跟着没了（换下来的那场既不收尾也不放回）。跳页接在撤销之后的 App 层，下层测不到
    await page.getByLabel(/^返回$|^Back$/).first().click();
    await editor.waitFor({ state: 'detached', timeout: 3_000 });
    await page.locator('[data-testid="global-undo"]').last().click();
    await editor.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {
      throw new Error('undo after leaving an empty plan page left plan mode on without showing the page');
    });
    await page.locator('[data-testid="workout-title-input"]').fill('E2E 计划多选');
    const card = name => page.locator('.ui-card', { has: page.locator('h3', { hasText: name }) }).first();
    await page.locator('[data-testid="open-picker-sheet"]').click();
    const sheet = page.locator('[data-testid="picker-sheet"]');
    const search = sheet.locator('input[type="text"]');
    await search.waitFor({ state: 'visible', timeout: 3_000 });
    const BENCH = '杠铃平板卧推';
    for (const name of [BENCH, '哑铃平板卧推']) {
      await search.fill(name);
      await sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: name }).first().click();
      await card(name).waitFor({ timeout: 5_000 });
    }
    const newName = 'E2E计划新动作';
    await search.fill(newName);
    await sheet.getByRole('button', { name: new RegExp(`新建「${newName}」`) }).click();
    const dlg = page.locator('[role="dialog"]').filter({ has: page.locator('input') }).last();
    await dlg.waitFor({ state: 'visible', timeout: 3_000 });
    await dlg.getByRole('button', { name: /^(保存|Save)$/ }).click();
    await card(newName).waitFor({ timeout: 5_000 });
    await page.locator('[data-testid="picker-done"]').click();
    await card(BENCH).locator('.ledger-row').first().locator('[data-testid="ledger-field-weight"] input').fill('137');
    // 有改动按返回要问：保留草稿再进来接着排。返回键和安卓返回走同一个函数，问不问、清不清草稿是 hook 接线，下层测不到
    await page.getByLabel(/^返回$|^Back$/).first().click();
    const leave = page.locator('[data-testid="plan-leave-panel"]');
    await leave.waitFor({ state: 'visible', timeout: 3_000 });
    await leave.getByRole('button', { name: /^保留草稿$|^Keep draft$/ }).click();
    await editor.waitFor({ state: 'detached', timeout: 3_000 });
    await page.locator('[data-testid="schedule-add-btn"]').click();
    await editor.waitFor({ state: 'visible' });
    // 排到一半进程被杀（收不到 pagehide / visibilitychange）：重开后在练的那场还在首页「进行中」，
    // 再点「安排训练」接回没保存的草稿（名字、动作、改过的数）。草稿改动即存、换下来的那场不被草稿顶掉，跨工作台和计划两个模块，下层测不到
    await page.evaluate(() => (window.__simulateKill = true));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('html[data-fitlog-boot="done"]').waitFor({ state: 'attached', timeout: 15_000 });
    await page.locator('[data-testid="in-progress"]').waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {
      throw new Error('the workout in progress was lost when the app was killed while planning');
    });
    await page.locator('[data-testid="tab-plan"]').click();
    await page.locator('[data-testid="schedule-add-btn"]').click();
    await editor.waitFor({ state: 'visible' });
    const titleBack = await page.locator('[data-testid="workout-title-input"]').inputValue();
    if (titleBack !== 'E2E 计划多选') throw new Error(`the unsaved plan draft did not come back after a kill, title = ${JSON.stringify(titleBack)}`);
    await card(newName).waitFor({ timeout: 3_000 });
    const weightBack = await card(BENCH).locator('.ledger-row').first().locator('[data-testid="ledger-field-weight"] input').inputValue();
    if (weightBack !== '137') throw new Error(`the plan draft came back without the edited weight, got ${weightBack}`);
    // 连点两下保存：第二下落在第一下写库的空档里，不能再存出一份一模一样的（存为模板同理）
    await page.locator('[data-testid="finish-button"]').dblclick();
    await editor.waitFor({ state: 'detached', timeout: 5_000 });

    const item = page.locator('[data-testid^="schedule-item-"]', { hasText: 'E2E 计划多选' }).first();
    await item.waitFor({ state: 'visible', timeout: 5_000 });
    const scheduleId = (await item.getAttribute('data-testid')).replace('schedule-item-', '');
    const saveTpl = page.locator(`[data-testid="schedule-save-template-${scheduleId}"]`);
    // 存为动作组合先过确认面板：默认全选，去掉一个再存，存下来的那一份里没有它；取消什么都不存。
    // 面板和存库之间的接线在 App 层，下层测不到
    const savePanel = page.locator('[data-testid="save-combo-panel"]');
    const saveWithout = async name => {
      await saveTpl.click();
      const boxes = savePanel.locator('[data-testid="save-combo-row"]');
      await boxes.first().waitFor({ timeout: 3_000 });
      if (!(await boxes.evaluateAll(els => els.every(el => el.getAttribute('aria-checked') === 'true')))) throw new Error('every exercise should start checked');
      await boxes.filter({ hasText: name }).click();
      await savePanel.locator('[data-testid="save-combo-confirm"]').click();
      await savePanel.waitFor({ state: 'detached', timeout: 3_000 });
    };
    await saveTpl.click();
    await savePanel.getByRole('button', { name: /^(取消|Cancel)$/ }).click();
    await savePanel.waitFor({ state: 'detached', timeout: 3_000 });
    await saveWithout(newName);
    await page.locator('[data-testid="plan-subview-combos"]').click();
    await page.locator('[data-testid="combo-item"]', { hasText: 'E2E 计划多选' }).waitFor({ timeout: 3_000 });
    await page.locator('[data-testid="plan-subview-schedule"]').click();
    // 同样的选择再存一次（入口按钮点完原地不动）：已经有一份一样的，不再建
    await saveWithout(newName);
    const snap = await remoteSnap();
    const twins = (snap?.scheduledWorkouts || []).filter(s => s.title === 'E2E 计划多选');
    if (twins.map(s => s.status).sort().join() !== 'planned,template') throw new Error(`cancel + two identical saves should leave one plan and one combo, got ${twins.map(s => s.status).join()}`);
    const kept = twins.find(s => s.status === 'template').exercises.map(e => e.name);
    if (kept.includes(newName) || !kept.includes(BENCH)) throw new Error(`the combo should hold the checked exercises only, got ${kept.join(' | ')}`);
    const saved = (snap?.scheduledWorkouts || []).find(s => s.id === scheduleId);
    if (saved?.gym !== 'E2E Gym' || twins.some(s => s.gym !== 'E2E Gym')) throw new Error(`plan and combo should record their gym, got ${twins.map(s => s.gym).join()}`);
    const names = (saved?.exercises || []).map(e => e.name);
    for (const n of [BENCH, '哑铃平板卧推', newName]) if (!names.includes(n)) throw new Error(`plan should keep ${n}, got ${names.join(' | ')}`);
    const row = saved.exercises.find(e => e.name === BENCH);
    const kg = row.targetWeight;
    if (!(Math.abs(kg - 137 / LBS) < 0.01)) throw new Error(`targetWeight should be stored as kg (${(137 / LBS).toFixed(2)}), got ${kg}`);
    if (row.sets?.[0]?.weight !== kg) throw new Error(`an edited card should keep its per-set targets, got ${JSON.stringify(row.sets)}`);
    if ((snap.workouts || []).some(w => String(w.id).startsWith('plan:'))) throw new Error('the plan bench was saved as a workout');
    if ((snap.workouts || []).some(w => (w.exercises || []).some(e => e.name === newName))) throw new Error('created exercise leaked into a workout');

    // 有一场在练时回来改计划、只改名：没动过的卡仍然只存「排了这个动作」。进编辑页和保存时按哪个馆取整是 hook 接线（H-01），下层测不到。
    // 在练这个馆里练过 44 lb（无馆的格子上取整是 45）：按错了馆进编辑页，这张卡就和保存时的重铺对不上
    await quiesce();
    const hist = seedWorkout('seed_plan_hist', torontoAt(torontoYmd(1), 8, 0), 'E2E 计划底稿', '哑铃平板卧推', [[44 / LBS, 10]]);
    hist.gym = 'E2E Gym';
    hist.exercises[0].sets[0].plateUnit = 'lbs';
    remote.snapshot = { ...remote.snapshot, workouts: [...(remote.snapshot.workouts ?? []), hist] };
    await relaunch();
    await page.locator('[data-testid="tab-plan"]').click();
    await page.locator(`[data-testid="schedule-edit-${scheduleId}"]`).click();
    await editor.waitFor({ state: 'visible' });
    await page.locator('[data-testid="workout-title-input"]').fill('E2E 计划改名');
    // 排计划时卡 ⋯ 里也有「历史」（以前做过就有；不判纪录和有没有历史无关）
    const cardMenu = page.getByLabel(/动作菜单|Exercise menu/).first();
    await cardMenu.click();
    await page.locator('[data-testid="card-history"]').first().waitFor({ state: 'visible', timeout: 3_000 });
    await cardMenu.click();
    await page.locator('[data-testid="finish-button"]').click();
    await editor.waitFor({ state: 'detached', timeout: 5_000 });
    const renamed = ((await remoteSnap())?.scheduledWorkouts || []).find(s => s.id === scheduleId);
    const untouched = renamed?.exercises.find(e => e.name === '哑铃平板卧推');
    if (renamed?.title !== 'E2E 计划改名' || !untouched || 'sets' in untouched) throw new Error(`renaming a plan pinned per-set targets on an untouched card: ${JSON.stringify(untouched)}`);

    // 编辑页顶栏换到公斤片的馆再保存：排好的 137 lb 原值不动、不按新馆的片取整。换馆走重铺是 App 层接线，下层测不到
    await page.locator(`[data-testid="schedule-edit-${scheduleId}"]`).click();
    await editor.waitFor({ state: 'visible' });
    await page.locator('[data-testid="gym-button"]').click();
    await page.locator('[data-testid="gym-new"]').click();
    await page.locator('[data-testid="gym-profile-name"]').fill('E2E 公斤馆');
    await page.locator('[data-testid="gym-profile-form"]').getByRole('button', { name: /^公斤片$/ }).click();
    await page.locator('[data-testid="gym-profile-save"]').click();
    await page.locator('[data-testid="gym-review-confirm"]').click();
    await page.locator('[data-testid="gym-profile-form"]').waitFor({ state: 'detached', timeout: 3_000 });
    await page.locator('[data-testid="finish-button"]').click();
    await editor.waitFor({ state: 'detached', timeout: 5_000 });
    const moved = ((await remoteSnap())?.scheduledWorkouts || []).find(s => s.id === scheduleId);
    const movedRow = moved?.exercises.find(e => e.name === BENCH);
    if (moved?.gym !== 'E2E 公斤馆' || Math.abs(movedRow.targetWeight - 137 / LBS) > 0.01) throw new Error(`switching the plan's gym must keep planned weights, got ${moved?.gym} ${movedRow?.targetWeight}`);

    await page.locator(`[data-testid="schedule-start-${scheduleId}"]`).click();
    // 计划的馆排第一，这里手动选回磅片馆
    const startPicker = page.locator('[data-testid="gym-picker"]');
    await startPicker.waitFor({ state: 'visible', timeout: 3_000 });
    if (!/E2E 公斤馆/.test(await startPicker.locator('[data-testid="gym-option-0"]').innerText())) throw new Error("the plan's gym should be listed first when starting it");
    await startPicker.locator('[data-testid^="gym-option-"]', { hasText: 'E2E Gym' }).click();
    await page.locator('[data-testid="finish-button"]').waitFor({ timeout: 5_000 });
    const w0 = await card(BENCH).locator('.ledger-row').first().locator('[data-testid="ledger-field-weight"] input').inputValue();
    if (Number(w0) !== 135) throw new Error(`plan 137 lb should start snapped to 135 lbs, got ${w0}`);
    await backAndDiscard(page);

    // 模板和计划存在同一张表：不出现在日程里；从它开练、练完，它还是模板，这一场不挂计划关联（时间线上不会写「来自计划」）。
    // 开练和结束的接线在 App 层（fromSchedule、结束后回写计划），下层测不到
    await page.locator('[data-testid="tab-plan"]').click();
    if (await page.locator(`[data-testid="schedule-item-${T_PULLED.id}"]`).count()) throw new Error('a template showed up on the schedule');
    await page.locator('[data-testid="plan-subview-combos"]').click();
    await page.locator('[data-testid="combo-item"]', { hasText: T_PULLED.title }).locator('[data-testid="combo-start"]').click();
    await pickStartGym(page);
    await card(TPL_EX).locator('.ledger-row').first().locator('.set-num').click();
    await endWorkout(page);
    await dismissColophon(page);
    const after = await remoteSnap();
    const done = (after?.workouts || []).find(w => (w.exercises || []).some(e => e.name === TPL_EX));
    if (!done?.finishedAt) throw new Error('the workout started from the template was not recorded');
    if (done.fromSchedule) throw new Error(`a workout started from a template should not be linked to a plan, got ${JSON.stringify(done.fromSchedule)}`);
    const tpl = (after.scheduledWorkouts || []).find(s => s.id === T_PULLED.id);
    if (tpl?.status !== 'template' || tpl.linkedWorkoutId || tpl.date) throw new Error(`the template should stay a template, got ${JSON.stringify(tpl)}`);
    // 这一场别留给同片后面的用例
    const histCard = page.locator('[data-testid="timeline-session-seed_plan_hist"]');
    await sessionMenu(page, histCard, /^(删除|Delete)$/);
    await acceptAppConfirm(page);
    await histCard.waitFor({ state: 'detached', timeout: 3_000 });
    const doneCard = page.locator(`[data-testid="timeline-session-${done.id}"]`);
    await sessionMenu(page, doneCard, /^(删除|Delete)$/);
    await acceptAppConfirm(page);
    await doneCard.waitFor({ state: 'detached', timeout: 3_000 });
    await page.locator('[data-testid="tab-plan"]').click();
    // 上面存下的那个组合也别留着：同片后面的用例加它里面的一个动作，会把其余的连带进来
    await page.locator('[data-testid="plan-subview-combos"]').click();
    const leftover = page.locator('[data-testid="combo-item"]', { hasText: 'E2E 计划多选' });
    await leftover.locator('[data-testid="combo-edit"]').click();
    await page.locator('[data-testid="combo-delete"]').click();
    await acceptAppConfirm(page); // 删组合先确认（规则 1）
    await leftover.waitFor({ state: 'detached', timeout: 3_000 });
    await page.locator('[data-testid="plan-subview-schedule"]').click();
    return `pick 2 / create 1 → plan · 137 lbs ↔ ${kg.toFixed(2)} kg · start 135 · template → workout, still a template`;
  },

  // 馆档案：新的馆走档案表单（没起名不让存）；公斤片的馆 → 单位切 kg、底稿吸到公斤片；
  // 改今天这个馆成磅片 → 单位切 lbs，手打的组照原样（60 kg = 132.28 lb，审查 A10），跟着的组吸到 130。
  // 换馆重量（design-plates.md「换馆重量」A）：底稿本馆优先、本馆没练过退回别馆并标明出处、换馆时没动过的卡重挑
  'seeded-gym-profile-and-switch': async ({ page, remote, readLs, relaunch, quiesce, dismissToasts, startWorkout, addExercise, weights, menuOn }) => {
    const gymBtn = page.locator('[data-testid="gym-button"]');
    const picker = page.locator('[data-testid="gym-picker"]');
    const form = page.locator('[data-testid="gym-profile-form"]');
    const unitNow = async () => (await page.locator('[data-testid="unit-toggle"]').innerText()).trim();
    await startWorkout();
    if ((await unitNow()) !== 'lb') await page.locator('[data-testid="unit-toggle"]').click();
    if ((await unitNow()) !== 'lb') throw new Error('could not switch to lbs before the gym test');

    await gymBtn.click();
    await picker.waitFor({ state: 'visible', timeout: 3_000 });
    await page.locator('[data-testid="gym-new"]').click();
    await form.waitFor({ state: 'visible', timeout: 3_000 });
    await page.locator('[data-testid="gym-profile-save"]').click();
    if (!(await form.isVisible())) throw new Error('saving a nameless gym closed the form');
    const gymName = 'E2E 馆';
    await page.locator('[data-testid="gym-profile-name"]').fill(gymName);
    await form.getByRole('button', { name: /^公斤片$/ }).click();
    await page.locator('[data-testid="gym-profile-save"]').click();
    await page.locator('[data-testid="gym-review-confirm"]').click();
    await form.waitFor({ state: 'detached', timeout: 3_000 });
    // 规则 8：顶栏单位只管读，换到公斤片的馆不切它
    if ((await unitNow()) !== 'lb') throw new Error(`picking a kg-plate gym must not switch the top-bar unit, got ${await unitNow()}`);
    if ((await readLs('fitlog_app_prefs'))?.gyms?.[gymName]?.plateUnit !== 'kg') throw new Error('profile not stored in appPrefs.gyms');

    await addExercise('杠铃平板卧推');
    await page.locator('.ledger-row').first().waitFor({ state: 'visible', timeout: 3_000 });
    for (let n = (await weights()).length; n < 3; n++) {
      await page.getByRole('button', { name: /^\+?\s*添加组$|Add set/ }).first().click();
      await until(async () => (await weights()).length > n, 'the added set row');
    }
    const w0 = await weights();
    const onKgGrid = v => v >= 20 && Math.abs((v - 20) / 2.5 - Math.round((v - 20) / 2.5)) < 1e-6;
    if (!onKgGrid(w0[0])) throw new Error(`draft should be snapped onto kg plates, got ${w0[0]}`);
    const first = page.locator('.ledger-row').first().locator('[data-testid="ledger-field-weight"] input');
    await first.click();
    await page.waitForTimeout(80); // 全选放在下一帧
    await page.keyboard.type('60');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    // 顶栏切到 kg 再改馆的片子：下面验卡按馆写 lb、顶栏仍是 kg
    await page.locator('[data-testid="unit-toggle"]').click();
    if ((await unitNow()) !== 'kg') throw new Error('could not switch the top bar to kg');
    // 2026-11-23 用户定：改值只改这一组，下面的组不被带着变
    const w1 = await weights();
    if (w1[0] !== 60 || w1.slice(1).some((w, i) => w !== w0[i + 1])) throw new Error(`typing 60 should change only that set, got ${JSON.stringify(w1)} from ${JSON.stringify(w0)}`);

    await gymBtn.click();
    await picker.waitFor({ state: 'visible', timeout: 3_000 });
    const idx = await picker.locator('[data-testid^="gym-option-"]').evaluateAll((els, nm) => els.findIndex(e => e.textContent.includes(nm)), gymName);
    if (idx < 0) throw new Error('new gym missing from the list');
    await page.locator(`[data-testid="gym-edit-${idx}"]`).click();
    await form.waitFor({ state: 'visible', timeout: 3_000 });
    if ((await page.locator('[data-testid="gym-profile-name"]').inputValue()) !== gymName) throw new Error('editing an existing gym should prefill its name');
    await form.getByRole('button', { name: /^磅片$/ }).click();
    await page.locator('[data-testid="gym-profile-save"]').click();
    // 存之前的单位确认页：某一档和片子单位不一样会标出来，一键改齐；确认了才真的存
    const review = page.locator('[data-testid="gym-profile-review"]');
    await review.waitFor({ state: 'visible', timeout: 3_000 });
    if ((await readLs('fitlog_app_prefs'))?.gyms?.[gymName]?.plateUnit !== 'kg') throw new Error('profile saved before the unit review was confirmed');
    // 核对页上按 ×（和返回键、Esc 同一个 onClose）＝「← 返回修改」：回到表单、草稿还在、不冒过期的「改动还没存」、什么都没存（审查 C52）。
    // review 是表单里的局部状态，弹层的 onClose 看不到它；这层接线下层测不到
    await page.locator('[data-testid="gym-profile"]').getByLabel(/^关闭$|^Close$/).click();
    await review.waitFor({ state: 'detached', timeout: 3_000 });
    await form.waitFor({ state: 'visible', timeout: 3_000 });
    if ((await form.getByRole('button', { name: /^磅片$/ }).getAttribute('aria-pressed')) !== 'true') throw new Error('× on the unit review lost the draft');
    if ((await readLs('fitlog_app_prefs'))?.gyms?.[gymName]?.plateUnit !== 'kg') throw new Error('× on the unit review saved the profile');
    await page.locator('[data-testid="gym-profile-save"]').click();
    await review.waitFor({ state: 'visible', timeout: 3_000 });
    if (await review.locator('[data-testid="gym-review-align"]').count()) throw new Error('all steps follow the plates: nothing to align');
    await review.locator('[data-testid="gym-review-unit-fixedBar-kg"]').click();
    await review.locator('[data-testid="gym-review-align"]').click();
    if (await review.locator('[data-testid="gym-review-align"]').count()) throw new Error('align should clear the mismatch');
    await page.locator('[data-testid="gym-review-confirm"]').click();
    await review.waitFor({ state: 'detached', timeout: 3_000 });
    const savedGym = (await readLs('fitlog_app_prefs'))?.gyms?.[gymName];
    if (savedGym?.fixedBar?.u !== 'lbs' || savedGym?.dumbbell?.u !== 'lbs') throw new Error(`units after review: ${JSON.stringify(savedGym)}`);
    await form.waitFor({ state: 'detached', timeout: 3_000 });
    const onLbGrid = v => v >= 45 && Math.abs((v - 45) / 5 - Math.round((v - 45) / 5)) < 1e-6;
    await until(async () => (await weights()).slice(1).every(onLbGrid), 'the re-round after saving lb plates').catch(() => {});
    const w2 = await weights();
    if ((await unitNow()) !== 'kg') throw new Error(`saving today's gym with lb plates must leave the top bar on kg, got ${await unitNow()}`);
    if (w2[0] !== 132.28 || !w2.slice(1).every(onLbGrid)) throw new Error(`typed set stays 132.28 lb, untouched drafts re-round onto lb plates, got ${JSON.stringify(w2)}`);
    await dismissToasts();
    await backAndDiscard(page);

    // 换馆：乙馆的更近（1 天前），甲馆的更早 —— 今天在甲馆要抄甲馆的 42，不是最近那次的 23。
    // 甲馆每格 5，42 不在格子上：同馆同片原样抄（审查 C45），换去别的馆再切回来（useGymSwitch 重挑）还是 42。
    // 防的是四个调用点有一处没把今天的馆 / 来源馆传进 roundPrefill，下层测不到
    await quiesce();
    const GA = 'E2E 甲馆', GB = 'E2E 乙馆', GC = 'E2E 丙馆';
    const kgGym = machine => ({ plateUnit: 'kg', plates: [25, 20, 15, 10, 5, 2.5, 1.25], cable: { v: 5, u: 'kg' }, machine: { v: machine, u: 'kg' }, dumbbell: { v: 2.5, u: 'kg' } });
    const at = (id, days, gym, w) => ({ ...seedWorkout(id, torontoAt(torontoYmd(days), 9, 0), `E2E ${gym}`, '器械推肩', [[w, 10]]), gym });
    const prefs = remote.snapshot.prefs ?? {};
    remote.snapshot = {
      ...remote.snapshot,
      workouts: [...(remote.snapshot.workouts ?? []), at('seed_gym_a', 3, GA, 42), at('seed_gym_b', 1, GB, 23)],
      prefs: {
        ...prefs,
        appPrefs: { ...(prefs.appPrefs ?? {}), gyms: { ...(prefs.appPrefs?.gyms ?? {}), [GA]: kgGym(5), [GB]: kgGym(1), [GC]: kgGym(5) } },
        appPrefsUpdatedMs: Date.now() + 1000,
      },
    };
    await relaunch();
    await startWorkout();
    const pickGym = async name => {
      await gymBtn.click();
      await picker.waitFor({ state: 'visible', timeout: 3_000 });
      await picker.locator('[data-testid^="gym-option-"]', { hasText: name }).click();
      await picker.waitFor({ state: 'hidden', timeout: 3_000 });
      // 换馆后卡上的底稿按新馆重挑 / 重新取整（effect 里做）：等它画完再读
      await until(async () => (await gymBtn.innerText()).includes(name), `today's gym to read ${name}`);
      await settle(page);
    };
    const prefillGym = async () => ((await page.locator('[data-testid="prefill-gym"]').count()) ? page.locator('[data-testid="prefill-gym"]').innerText() : null);
    await pickGym(GA);
    await addExercise('器械推肩');
    await page.locator('.ledger-row').first().waitFor({ state: 'visible', timeout: 3_000 });
    await settle(page);
    const wA = (await weights()).join();
    if (wA !== '42') throw new Error(`at ${GA} the draft should copy ${GA}'s 42 as is, got ${wA}`);
    if (await prefillGym()) throw new Error('same-gym draft should not name a gym');
    await pickGym(GB);
    const wB = (await weights()).join();
    if (wB !== '23') throw new Error(`switching to ${GB} should re-pick ${GB}'s 23, got ${wB}`);
    await pickGym(GC);
    const wC = (await weights()).join();
    if (wC !== '25') throw new Error(`${GC} (5 kg step) should fall back to ${GB}'s 23 rounded to 25, got ${wC}`);
    if ((await prefillGym()) !== GB) throw new Error(`fallback draft should say it came from ${GB}, got "${await prefillGym()}"`);
    await pickGym(GA);
    const wA2 = (await weights()).join();
    if (wA2 !== '42') throw new Error(`back at ${GA} the re-picked draft should be ${GA}'s 42 again, got ${wA2}`);

    // 删馆（2026-12-01）：练过的乙馆并入甲馆——那场历史训练改记到甲馆并推到远端，乙馆档案留墓碑；没练过的丙馆确认后删（规则 1）。
    // 防的是 App 里那段接线（标记 → 删档案 → 整批改训练 → 推送）漏一环；档案怎么删、被杀怎么续在 prefs-check / data-check
    const editGym = async name => {
      if (!(await picker.isVisible())) await gymBtn.click();
      await picker.waitFor({ state: 'visible', timeout: 3_000 });
      const i = await picker.locator('[data-testid^="gym-option-"]').evaluateAll((els, nm) => els.findIndex(e => e.textContent.includes(nm)), name);
      if (i < 0) throw new Error(`${name} missing from the gym list`);
      await page.locator(`[data-testid="gym-edit-${i}"]`).click();
      await form.waitFor({ state: 'visible', timeout: 3_000 });
    };
    await editGym(GB);
    await page.locator('[data-testid="gym-remove-btn"]').click();
    await page.locator('[data-testid="gym-merge-into"]', { hasText: GA }).click();
    await page.getByRole('button', { name: /^并入$|^Merge$/ }).click();
    await until(async () => (await readLs('fitlog_app_prefs'))?.gyms?.[GB] === '', `${GB}'s profile to be tombstoned`);
    await until(() => remote.snapshot.workouts.find(w => w.id === 'seed_gym_b')?.gym === GA, `${GB}'s workout to reach the remote as ${GA}`);
    if (remote.snapshot.workouts.find(w => w.id === 'seed_gym_a')?.gym !== GA) throw new Error(`${GA}'s own workout changed gym`);
    if (!(await readLs('fitlog_app_prefs'))?.gyms?.[GA]?.plateUnit) throw new Error(`merging into ${GA} dropped its profile`);
    await editGym(GC);
    await page.locator('[data-testid="gym-remove-btn"]').click();
    await page.locator('[data-testid="app-confirm"]').getByRole('button', { name: /^删除$|^Delete$/ }).click();
    await until(async () => (await readLs('fitlog_app_prefs'))?.gyms?.[GC] === '', `${GC} (never used) to be deleted`);
    await picker.waitFor({ state: 'visible', timeout: 3_000 });
    if (await picker.locator('[data-testid^="gym-option-"]', { hasText: GB }).count()) throw new Error(`${GB} still listed after the merge`);
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'hidden', timeout: 3_000 });

    // 正练着一场，从「复制为今天」的选馆弹层里给这个馆改名：新开的那场仍照抄本馆的 42（按旧名找就吸成 40、写「在 甲馆」），
    // 被换下去的那场也跟着叫新名字；一次撤销，档案、历史、正在练的那场一起回去
    const GA2 = `${GA} 新`;
    const gymsInDb = () => page.evaluate(async () => (await window.__fitlog.backup.build()).snapshot.workouts.filter(w => /^E2E 甲馆/.test(w.gym ?? '')).map(w => w.gym));
    await page.getByLabel(/^返回$|^Back$/).first().click();
    await menuOn('seed_gym_a', /复制为今天的训练|Copy to today/);
    await editGym(GA);
    await page.locator('[data-testid="gym-profile-name"]').fill(GA2);
    await page.locator('[data-testid="gym-profile-save"]').click();
    await page.locator('[data-testid="gym-review-confirm"]').click();
    await until(async () => (await gymBtn.innerText()).includes(GA2), 'the copied workout to open at the renamed gym');
    await settle(page);
    if ((await weights()).join() !== '42' || (await prefillGym())) throw new Error(`renaming while starting lost the same-gym draft: ${(await weights()).join()}, from "${await prefillGym()}"`);
    await until(async () => { const g = await gymsInDb(); return g.length >= 3 && g.every(x => x === GA2); }, 'every workout at that gym, the replaced one included, to take the new name');
    await page.locator('[data-testid="global-undo"]').click();
    await until(async () => (await gymsInDb()).every(x => x === GA) && !!(await readLs('fitlog_app_prefs'))?.gyms?.[GA]?.plateUnit, 'one undo to bring the old name back everywhere');
    await until(async () => (await gymBtn.innerText()).trim() === GA, 'the workout in progress to come back at the old name');
    await backAndDiscard(page);
    return `kg gym → kg · typed 60 → lb plates ${w2.join('/')} · ${GA} ${wA} → ${GB} ${wB} → ${GC} ${wC} (from ${GB}) → ${GA} ${wA2}`;
  },

  // 按动作详情里删掉一个动作的最后一条记录、再撤销拿回来：详情不自己弹出来（审查 C91）。
  // 防的是 App 层的选中值活得比数据久（详情开不开只由 lifts.find 推导），跨页状态，下层测不到；
  // 顺带覆盖「详情里删记录 → 全局撤销拿回」这条数据路径
  'seeded-lift-detail-delete-last': async ({ page, remote, quiesce, relaunch, toDashboard }) => {
    const X = 'E2E 孤单动作';
    await quiesce();
    const lone = seedWorkout('seed_lone', torontoAt(torontoYmd(2), 8, 0), 'E2E 孤单', X, [[30, 10]]);
    // 再带一个动作：删 X 不是删整场，问的是「删除这条」那个确认框（规则 1），不是删整场的
    lone.exercises.push({ id: 'seed_lone_ex2', name: '杠铃平板卧推', category: 'STRENGTH', sets: [{ id: 'seed_lone_s2', weight: 50, reps: 5 }] });
    remote.snapshot = { ...remote.snapshot, workouts: [...(remote.snapshot.workouts ?? []), lone] };
    await relaunch();
    const loneHasX = () =>
      page.evaluate(async () => (await window.__fitlog.backup.build()).snapshot.workouts.find(w => w.id === 'seed_lone')?.exercises.some(e => e.id === 'seed_lone_ex') ?? false);
    await page.getByRole('button', { name: /^(按动作|By exercise)$/ }).click();
    const row = page.locator('[data-testid="lift-list"] [data-testid="lift-row"]', { hasText: X });
    const detail = page.locator('[data-testid="lift-detail"]');
    // 列表搜索和选动作弹层同一套：拼音、另一种语言的名字、全角都要中（下层只测得到匹配函数，测不到列表喂没喂对名字、字典到了有没有重建）
    const search = page.locator('[data-testid="lift-search"]');
    const found = () => page.locator('[data-testid="lift-list"] [data-testid="lift-row"]').allInnerTexts();
    for (const [q, name] of [['gudan', X], ['ｂｅｎｃｈ', '杠铃平板卧推']]) {
      await search.fill(q);
      await until(async () => { const r = await found(); return r.some(x => x.includes(name)) && !r.some(x => x.includes(name === X ? '杠铃平板卧推' : X)); }, `searching "${q}" to list only what matches`);
    }
    await search.fill('');
    try {
      await row.locator('button').last().click();
      await detail.waitFor({ state: 'visible', timeout: 3_000 });
      await detail.locator('[data-testid="lift-session"] button[aria-expanded]').first().click();
      await detail.getByRole('button', { name: /^(删除这条|Delete entry)$/ }).click();
      await acceptAppConfirm(page); // 已存盘的记录删前确认（规则 1）
      await detail.waitFor({ state: 'detached', timeout: 3_000 });
      await row.waitFor({ state: 'detached', timeout: 3_000 });
      if (await loneHasX()) throw new Error('deleting the last entry did not remove it from the db');
      // 正向对照：数据真的回来了，下面「详情没弹出来」才有意义
      await page.locator('[data-testid="global-undo"]').click();
      await row.waitFor({ state: 'visible', timeout: 3_000 });
      await until(loneHasX, 'the undone entry back in the db');
      await settle(page);
      if (await detail.count()) throw new Error('the lift detail reopened by itself after its last entry came back');
    } finally {
      // 视图记在 storage 里，会影响同一片后面的步骤（详情若自己弹了出来会挡住切换，先关掉，免得报错被点击超时盖住）
      if (await detail.count()) {
        await page.keyboard.press('Escape');
        await detail.waitFor({ state: 'detached', timeout: 3_000 }).catch(() => {});
      }
      await page.getByRole('button', { name: /^(按时间|Timeline)$/ }).click();
      await toDashboard();
    }
    return `${X}: delete last entry → detail closed · undo → entry back, detail stays closed`;
  },

  // 防三种下层测不到的错：「组合」栏里点的那一行从列表到添加入口的四层传参断掉（断了只加一张，或带错成另一组）；
  // 点动作行把组合一起带了进来（动作行只加自己，2026-12-11）；底部面板改回就地渲染（落进 transform 包装层，被底栏压住）；组合里的卡不是普通动作卡（刊头拖不动、没有 ⋯ 菜单）；
  // 结束训练时没起名的新组合不问就没了 / 起的名字没跟着这一场入册（清单里收不到）
  'seeded-alt-combos': async ({ page, startWorkout, readLs }) => {
    await startWorkout();
    await page.locator('[data-testid="open-picker-sheet"]').click();
    const sheet = page.locator('[data-testid="picker-sheet"]');
    await sheet.locator('input[type="text"]').fill('悬垂举腿');
    const combo = sheet.locator('[data-testid="picker-combo-row"]');
    const members = n =>
      page.waitForFunction(([sel, k]) => document.querySelectorAll(sel).length === k, ['.combo-body > [data-card-key]', n], { timeout: 3_000 });
    await combo.first().waitFor({ timeout: 3_000 });
    if ((await combo.count()) !== 2) throw new Error(`searching a member should list both combos it is in, got ${await combo.count()}`);
    // 点动作行只加这一张，不带组合
    await sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: '悬垂举腿' }).first().click();
    await page.locator('[data-card-key]').first().waitFor({ timeout: 3_000 });
    if (await page.locator('.combo-body > [data-card-key]').count()) throw new Error('tapping an exercise row brought its combo in');
    // 三个成员的那一组（较早的；最近的那组只有两个）。本场已有的那张单卡并进组里，不重复建
    await combo.filter({ hasText: 'E2E 3 个' }).click();
    await members(3);
    if ((await page.locator('[data-card-key^="exercise_"]').count()) !== 3) throw new Error('the solo card already in the session should join the combo, not be duplicated');
    await page.locator('[data-testid="picker-sheet-close"]').click();
    // 弹层关闭动画期间整页盖着一层挡点击的罩子，等它撤掉
    await page.locator('[data-testid="picker-settle"]').waitFor({ state: 'detached', timeout: 3_000 });
    // 起名面板挂在 body 下（审查 navigation-overlays#2）：落在训练页 anim-tab-enter 的 transform 包装层里时，fixed 按整页定位、
    // 被 z-40 的底栏压住，点「取消」会点中底栏（§7.1 第二次被破，第一次是底栏本身）。命中测试只有真浏览器给得出来
    await page.locator('[data-testid="combo-title"]').click();
    const panel = page.locator('[data-testid="alt-name-panel"]');
    await panel.waitFor({ state: 'visible', timeout: 3_000 });
    const hit = await panel.evaluate(el => {
      const cancel = [...el.querySelectorAll('button')].at(-1);
      const r = cancel.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { parentIsBody: el.parentElement === document.body, hitsCancel: !!at && cancel.contains(at), at: at?.outerHTML.slice(0, 80) };
    });
    if (!hit.parentIsBody) throw new Error('the combo name panel is not portaled to <body>');
    if (!hit.hitsCancel) throw new Error(`the name panel's cancel button is covered by: ${hit.at}`);
    await panel.locator('button').last().click();
    await panel.waitFor({ state: 'detached', timeout: 3_000 });
    // 长按组合里一张卡的刊头拖的是这一个动作（按动作排的位置条），拖过组尾＝移出组合。防的错：按下冒到组合的刊头，起的是拖整个组合的那条
    //（成员数不变）；位置条的行号和 workbench.moveRow 对不上
    const first = page.locator('.combo-body > [data-card-key] .masthead-rule').first();
    await first.hover({ position: { x: 40, y: 12 } });
    const fb = await first.boundingBox();
    const name = { x: fb.x, y: fb.y, width: 80, height: 24 };
    await page.mouse.down();
    const strip = page.locator('[data-testid="reorder-strip"]');
    await strip.waitFor({ timeout: 3_000 });
    if ((await strip.locator('li.is-tail').count()) !== 1) throw new Error('holding a member name should open the per-exercise strip (group head + members + tail)');
    const tail = await strip.locator('li.is-tail').boundingBox();
    await page.mouse.move(name.x + name.width / 2, tail.y + tail.height + 30, { steps: 6 });
    await page.mouse.up();
    await members(2);
    // 再从单卡刊头把它拖回组合里（移出来的卡排在组合下面，是最后一张）
    const solo = page.locator('[data-card-key] .masthead-rule').last();
    // hover 等元素停稳：落定后会把挪过的卡平滑卷进视口
    await solo.hover({ position: { x: 40, y: 12 } });
    const sb = await solo.boundingBox();
    await page.mouse.down();
    await strip.waitFor({ timeout: 3_000 });
    const head = await strip.locator('li.is-head').boundingBox();
    await page.mouse.move(sb.x + 40, head.y + head.height * 1.5, { steps: 6 });
    await page.mouse.up();
    await members(3);
    // 组合 ⋯「收起」（整页一个状态）：菜单 → 状态 → 卡片列表上的类 → 本机记忆这条接线（捏合的识别在 logic-check，手感在 manual-check）。
    // 收起只是不画大图，成员卡一张都不能少
    await page.locator('[data-testid="combo-menu"]').click();
    await page.locator('[data-testid="combo-fold"]').click();
    await page.locator('.cards-folded').waitFor({ timeout: 3_000 });
    if ((await page.evaluate(() => localStorage.getItem('fitlog_cards_folded'))) !== '1') throw new Error('collapsing the cards should be remembered on this device');
    await members(3);
    // 收起时卡底没有「添加组」那一行，入口是每个动作最后一组把手左边的「＋」：每张成员卡正好一颗看得见，点了加一组
    const adds = page.locator('.cards-folded .combo-frame [data-testid="set-add"]:visible');
    if ((await adds.count()) !== 3) throw new Error(`a collapsed combo should show one + per member (on its last set), got ${await adds.count()}`);
    const rowsBefore = await page.locator('.combo-frame .ledger-row').count();
    await adds.first().click();
    await page.waitForFunction(n => document.querySelectorAll('.combo-frame .ledger-row').length === n + 1, rowsBefore, { timeout: 3_000 });
    if ((await adds.count()) !== 3) throw new Error('after adding a set the + should move to the new last set, still one per member');
    // ⋯ 菜单往下展开：最后一张卡的菜单每一项都得点得到（不落到底栏后面、不钻到吸顶页头底下）。命中测试只有真浏览器给得出来。
    // 四种状态各验一遍（用户定：不管在不在组合里、展开还是收起，⋯ 和菜单里每一项都要够得着）：收起时卡只剩一行刊头加组行，
    // 菜单几乎整张伸到卡外面。屏幕压矮到菜单在卡头下面放不下。回来的是菜单里有几项，菜单留着开着
    const tall = page.viewportSize();
    const anyCard = '[data-fold-area] [data-card-key]:not([data-combo])';
    const lastMenu = page.locator(anyCard).last().locator('[role="menu"]');
    const lastMenuReachable = async state => {
      await page.setViewportSize({ width: tall.width, height: 660 });
      await page.evaluate(() => void (window.__menuTops = undefined));
      await page.locator(anyCard).last().locator('button[aria-haspopup="menu"]').click();
      const covered = await page.waitForFunction(
        sel => {
          const items = [...[...document.querySelectorAll(sel)].pop().querySelectorAll('[role="menuitem"]')];
          if (!items.length) return null;
          // 等展开动画（裁剪式，没露出来的部分点不到）走完、卷动停稳（连着两帧位置不变）
          if (items[0].parentElement.getAnimations().some(a => a.playState === 'running')) return null;
          const tops = items.map(el => el.getBoundingClientRect().top).join();
          if (window.__menuTops !== tops) return void (window.__menuTops = tops);
          const bad = items.filter(el => {
            const r = el.getBoundingClientRect();
            const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return !at || !el.contains(at);
          });
          return { n: items.length, bad: bad.map(el => el.textContent) };
        },
        anyCard,
        { timeout: 3_000, polling: 'raf' },
      );
      const { n, bad } = await covered.jsonValue();
      await page.setViewportSize(tall);
      if (bad.length) throw new Error(`card menu items are covered / off-screen (${state}): ${JSON.stringify(bad)}`);
      return n;
    };
    // 组合里、收起
    const inComboFolded = await lastMenuReachable('in a combo, collapsed');
    // 「换做法」开得出来：做法弹窗常驻挂着，里面有 hook 写在「没开就不画」后面时，一打开整页报错（2026-12-09 起，12-16 才发现）
    await lastMenu.locator('[role="menuitem"]', { hasText: /换做法|Switch variant/ }).click();
    await page.locator('[data-testid="variant-option"]').first().click();
    await page.locator('[data-testid="variant-option"]').first().waitFor({ state: 'detached', timeout: 3_000 });
    // 组合里、展开
    await page.locator('[data-testid="combo-menu"]').click();
    await page.locator('[data-testid="combo-fold"]').click();
    await page.locator('.cards-folded').waitFor({ state: 'detached', timeout: 3_000 });
    const inCombo = await lastMenuReachable('in a combo, expanded');
    await page.mouse.click(5, 300);
    await lastMenu.waitFor({ state: 'detached', timeout: 3_000 });
    // 拆开：三张单独的卡。展开验一遍，从卡自己的菜单收起（整页一个状态）再验一遍，最后展开回来，别让后面的用例从收起的记忆开始
    await page.locator('[data-testid="combo-menu"]').click();
    await page.locator('[data-testid="combo-split"]').click();
    await page.locator('.combo-frame').waitFor({ state: 'detached', timeout: 3_000 });
    const alone = await lastMenuReachable('on its own, expanded');
    await lastMenu.locator('[data-testid="card-fold"]').click();
    await page.locator('.cards-folded').waitFor({ timeout: 3_000 });
    const aloneFolded = await lastMenuReachable('on its own, collapsed');
    if (inComboFolded !== inCombo || aloneFolded !== alone) {
      throw new Error(`collapsing must not drop menu items: in a combo ${inCombo} → ${inComboFolded}, on its own ${alone} → ${aloneFolded}`);
    }
    await lastMenu.locator('[data-testid="card-fold"]').click();
    await page.locator('.cards-folded').waitFor({ state: 'detached', timeout: 3_000 });
    await backAndDiscard(page);
    // 左右分记的组（审查 C103）：纯函数对了，hook 没把做法传给底稿 / 建卡时连带进来仍是「左 ⇄ 左」，只有走一遍添加入口看得到
    await startWorkout();
    await page.locator('[data-testid="open-picker-sheet"]').click();
    await sheet.locator('input[type="text"]').fill('哑铃弯举');
    await combo.filter({ hasText: 'E2E 左右' }).click();
    await members(2);
    const lr = await page.locator('.combo-body > [data-card-key] .masthead-rule').allTextContents();
    if (!(lr.some(x => x.includes('左')) && lr.some(x => x.includes('右')))) throw new Error(`left/right pair should come in as 左 ⇄ 右, got ${JSON.stringify(lr)}`);
    await page.locator('[data-testid="picker-sheet-close"]').click();
    await page.locator('[data-testid="picker-settle"]').waitFor({ state: 'detached', timeout: 3_000 });
    await backAndDiscard(page);

    // 当场并的组没起名、也没存过：结束时问一次。「回到训练」不结束；起了名再结束，这一场带着名字入册，动作组合页里有它。
    // 接线在结束键、面板、入册和收录之间，下层只测得到各自的纯函数
    const sessions = () =>
      page.locator('[data-testid^="timeline-session-"]:not([data-testid="timeline-session-menu"])').evaluateAll(els => els.map(e => e.getAttribute('data-testid')));
    const hadSessions = await sessions();
    await startWorkout();
    for (const name of ['杠铃平板卧推', '哑铃平板卧推']) {
      await page.locator('[data-testid="open-picker-sheet"]').click();
      await sheet.locator('input[type="text"]').fill(name);
      await sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: name }).first().click();
      await page.locator('[data-testid="picker-sheet-close"]').click();
      await page.locator('[data-testid="picker-settle"]').waitFor({ state: 'detached', timeout: 3_000 });
    }
    // 两张卡都要有一组有数的（有数才入册，做了的成员够两个才问）
    for (const i of [0, 1]) await page.locator('[data-card-key]').nth(i).locator('.ledger-row [data-testid="ledger-field-reps"] input').first().fill('8');
    await page.locator('[data-card-key] button[aria-haspopup="menu"]').first().click();
    await page.locator('[data-testid="alternate-with-next"]').click();
    await members(2);
    const ask = page.locator('[data-testid="unsaved-combos-panel"]');
    await page.locator('[data-testid="finish-button"]').click();
    await ask.waitFor({ state: 'visible', timeout: 3_000 });
    if (!(await ask.locator('[data-testid="unsaved-combos-save"]').isDisabled())) throw new Error('saving a combo without a name should not be possible');
    await ask.locator('button').last().click();
    await ask.waitFor({ state: 'detached', timeout: 3_000 });
    if (!(await page.locator('[data-testid="finish-button"]').isVisible())) throw new Error('closing the combo question should go back to the workout, not end it');
    await page.locator('[data-testid="finish-button"]').click();
    await ask.locator('[data-testid="unsaved-combo-name"]').fill('E2E 临时组');
    await ask.locator('[data-testid="unsaved-combos-save"]').click();
    await dismissColophon(page);
    const fresh = page.locator('[data-testid^="timeline-session-"]:not([data-testid="timeline-session-menu"])' + hadSessions.map(t => `:not([data-testid="${t}"])`).join(''));
    await fresh.first().waitFor({ state: 'visible', timeout: 5_000 });
    await page.waitForFunction(
      k => Object.values(JSON.parse(localStorage.getItem(k) || '{}').altCombos ?? {}).some(e => e.name === 'E2E 临时组' && !e.gone),
      await page.evaluate(() => lsKey('fitlog_app_prefs')),
      { timeout: 3_000 },
    ).catch(() => {
      throw new Error('a combo named at the end of a workout should land in the combo list');
    });
    // 这一场和这个组合别留给同片后面的用例
    await sessionMenu(page, fresh.first(), /^(删除|Delete)$/);
    await acceptAppConfirm(page);
    await fresh.first().waitFor({ state: 'detached', timeout: 3_000 });

    // 动作组合页（原来的模板页和组合页合成的）：收录的那一条浏览时没有改东西的控件；点「编辑」才存成计划表里的一份，
    // 面板里长按拖成员先后、松手就存；删掉之后历史里照它练过的那场不把它带回来。接线在组件和两处存储之间，下层测不到
    await page.locator('[data-testid="tab-plan"]').click();
    await page.locator('[data-testid="plan-subview-combos"]').click();
    const mine = page.locator('[data-testid="combo-item"]', { hasText: 'E2E 临时组' });
    await mine.locator('[data-testid="combo-edit"]').click();
    await page.locator('[data-testid="combo-editor"] [data-testid="combo-delete"]').click();
    await acceptAppConfirm(page); // 删组合先确认（规则 1）
    await mine.waitFor({ state: 'detached', timeout: 3_000 });
    const item = page.locator('[data-testid="combo-item"]', { hasText: '卷腹' });
    await item.waitFor({ timeout: 3_000 });
    const controls = await item.locator('button').evaluateAll(els => els.map(el => el.dataset.testid).sort().join());
    if (controls !== 'combo-edit,combo-schedule,combo-start') throw new Error(`a combo card should only carry start / schedule / edit while browsing, got ${controls}`);
    await item.locator('[data-testid="combo-edit"]').click();
    const editor = page.locator('[data-testid="combo-editor"]');
    const rows = editor.locator('[data-testid="combo-row"]');
    await rows.first().waitFor({ timeout: 3_000 });
    const names = () => rows.evaluateAll(els => els.map(el => el.textContent.replace(/^\d+/, '').trim()));
    const before = await names();
    const r0 = await rows.nth(0).boundingBox();
    const r1 = await rows.nth(1).boundingBox();
    await page.mouse.move(r0.x + 80, r0.y + r0.height / 2);
    await page.mouse.down();
    await page.locator('.reorder-strip').waitFor({ timeout: 3_000 });
    await page.mouse.move(r0.x + 80, r1.y + r1.height / 2 + 6, { steps: 6 });
    await page.mouse.up();
    await page.locator('.reorder-strip').waitFor({ state: 'detached', timeout: 3_000 });
    const want = [before[1], before[0], ...before.slice(2)].join();
    await page.waitForFunction(
      ([sel, w]) => [...document.querySelectorAll(sel)].map(el => el.textContent.replace(/^\d+/, '').trim()).join() === w,
      ['[data-testid="combo-editor"] [data-testid="combo-row"]', want],
      { timeout: 3_000 },
    ).catch(async () => {
      throw new Error(`dragging a member row should swap the first two, got ${JSON.stringify(await names())} from ${JSON.stringify(before)}`);
    });
    await editor.locator('[data-testid="combo-delete"]').click();
    await acceptAppConfirm(page); // 删组合先确认（规则 1）
    await editor.waitFor({ state: 'detached', timeout: 3_000 });
    await item.waitFor({ state: 'detached', timeout: 3_000 });
    const left = Object.entries((await readLs('fitlog_app_prefs'))?.altCombos ?? {}).filter(([k, e]) => k.includes('卷腹') && !e.gone);
    if (left.length) throw new Error(`deleting a combo should leave no live list entry for it, got ${JSON.stringify(left.map(([k]) => k))}`);
    return 'row → group menu, nothing added · older group → all three · name panel portaled · drag out / back in · 左 ⇄ 右 pair keeps both sides · unnamed new combo asked at the end, named → listed · combos page: read-only card → editor drag reorders → delete stays deleted';
  },

  // 窄屏顶栏（审查 C46 / i18n-settings#4）：训练页顶栏中间列被撤销列和结束键挤扁、编辑态折行后 ::before 热区盖住上一行、
  // 首页天周月年在英文 320 宽出屏。热区看不见、被挤压只有真实排版量得出，作者日常的 390 宽中文碰不到这些宽度，下层测不到。
  // 断言：每个控件墨迹中心点下去落在它自己身上（hitSelf）。单独一片：改视口和语言不影响别的用例
  'seeded-narrow-header': async ({ page, remote, quiesce, relaunch, menuOn }) => {
    const W_GYM = { ...seedWorkout('seed_narrow_gym', torontoAt(torontoYmd(3), 18, 0), 'E2E 窄屏', '杠铃深蹲', [[60, 5]]), gym: 'E2E Gym' };
    const setLang = async lang => {
      await quiesce();
      const prefs = remote.snapshot.prefs ?? {};
      remote.snapshot = {
        ...remote.snapshot,
        workouts: [...(remote.snapshot.workouts ?? []).filter(w => w.id !== W_GYM.id), W_GYM],
        prefs: { ...prefs, lang, prefsLastUpdateMs: Date.now() + 1000 },
      };
      await relaunch();
    };
    /** 每个选择器取第一个看得见的元素，量它文字 / 图标的墨迹中心，elementFromPoint 不落在它自己（或子元素）上就记下来 */
    const hitSelf = sels =>
      page.evaluate(list => {
        const bad = [];
        for (const sel of list) {
          const el = [...document.querySelectorAll(sel)].find(e => e.getBoundingClientRect().width > 0);
          if (!el) { bad.push(`${sel}: missing`); continue; }
          const r = document.createRange();
          r.selectNodeContents(el);
          const b = r.getBoundingClientRect();
          const x = b.left + b.width / 2, y = b.top + b.height / 2;
          const hit = document.elementFromPoint(x, y);
          if (!hit || !el.contains(hit)) bad.push(`${sel} @${Math.round(x)},${Math.round(y)} → ${hit?.getAttribute('data-testid') || hit?.getAttribute('aria-label') || hit?.tagName}`);
        }
        return bad;
      }, sels);
    const HEAD = ['[aria-label="返回"], [aria-label="Back"]', '[data-testid="workout-date-button"]', '[data-testid="gym-button"]', '[data-testid="unit-toggle"]', '[data-testid="global-undo"]', '[data-testid="global-redo"]', '[data-testid="finish-button"]'];
    const RIGHT = HEAD.slice(4);
    const expectHits = async (sels, where) => {
      const bad = await hitSelf(sels);
      if (bad.length) throw new Error(`${where}: taps land on the wrong control: ${bad.join(' | ')}`);
    };
    const gymWidth = () => page.locator('[data-testid="gym-button"]').evaluate(e => e.getBoundingClientRect().width);
    const leave = async () => {
      await page.getByRole('button', { name: /^返回$|^Back$/ }).first().click();
      await page.locator('nav').first().waitFor({ state: 'visible', timeout: 3_000 });
    };
    const sized = async w => {
      await page.setViewportSize({ width: w, height: 844 });
      await settle(page);
    };
    const out = [];
    try {
      await setLang('en');
      // a. 首页天周月年：英文 320 宽整组掉到第二行，不出屏
      await sized(320);
      const g = page.locator('[data-testid="timeline-granularity"] button');
      await g.last().waitFor({ state: 'visible', timeout: 3_000 });
      const yRight = await g.last().evaluate(e => e.getBoundingClientRect().right);
      if (yRight > 320) throw new Error(`EN 320: the granularity group runs off screen (Y right edge ${yRight})`);
      await expectHits(['[data-testid="timeline-granularity"] button:last-child', '[data-testid="timeline-granularity"] button:first-child'], 'EN 320 home');

      for (const lang of ['en', 'cn']) {
        if (lang === 'cn') await setLang('cn');
        // b. 训练中，360 宽：结束键在手机上收成两行字，馆按钮留得出一指宽、七个控件各点到自己；
        // 320 宽中间列再挤，撤销、重做、结束也点到自己
        await sized(360);
        await page.getByRole('button', { name: /开始训练|Start workout/i }).first().click();
        await pickStartGym(page);
        await settle(page);
        const gw = await gymWidth();
        out.push(`${lang} gym ${Math.round(gw)}px`);
        if (gw < 44) throw new Error(`${lang} 360 live: the gym button is squeezed to ${Math.round(gw)}px (< 44)`);
        await expectHits(HEAD, `${lang} 360 live`);
        await sized(320);
        await expectHits(RIGHT, `${lang} 320 live`);
        await sized(360);
        await backAndDiscard(page);
        // c. 编辑旧训练（有馆 / 无馆）：折行后点日期不开选馆、点无馆图钉不切单位
        for (const id of [W_GYM.id, W_HEAT.id]) {
          await menuOn(id, /编辑这场|Edit/);
          await page.locator('[data-testid="finish-button"]').waitFor({ timeout: 5_000 });
          await settle(page);
          await expectHits(HEAD, `${lang} 360 edit ${id}`);
          await leave();
        }
      }
    } finally {
      await page.setViewportSize({ width: 390, height: 844 });
    }
    return `EN 320 home fits · ${out.join(' · ')} · live + edit hits all land on their own control`;
  },
};

/** 跑一片：自己的 context、自己的计划状态 */
async function runSeededShard(browser, escapedRemoteCalls, names, i) {
  const want = ['seeded-load', ...names].filter(n => SEEDED_PLAN.run.has(n));
  if (!names.some(n => SEEDED_PLAN.run.has(n))) return;
  const tag = `[seeded#${i + 1}]`;
  const plan = { ...SEEDED_PLAN, base: SEEDED_PLAN, lastRun: null, skipped: false, run: new Set(want) };
  const s = await openSeeded(browser, escapedRemoteCalls, tag);
  try {
    for (const n of SEEDED_PLAN.names) {
      if (n === 'seeded-load' || names.includes(n)) await step(plan, s.page, n, () => SEEDED[n](s), tag);
    }
  } finally {
    await s.context.close();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 主流程
// ─────────────────────────────────────────────────────────────────────────────

async function mainFlow(browser, escapedRemoteCalls) {
  if (!MAIN_PLAN.run.size) return;
  const plan = { ...MAIN_PLAN, base: MAIN_PLAN };
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, // iPhone-ish portrait
    deviceScaleFactor: 2,
    colorScheme: 'light',
    locale: 'zh-CN',
    ignoreHTTPSErrors: true, // 个人服务器走自签证书
  });
  const page = await context.newPage();
  const tag = '[main]';

  // mock 远端：拦下所有打 VITE_API_URL 的请求，GET 回最近一次 PUT 的快照。跑 e2e 不需要连 Tailscale。
  const remoteState = { snapshot: null };
  const apiHostPattern = new RegExp(`^${escapeRe(API_BASE)}(:\\d+)?/api/fitlog/state.*`);
  // 兜底：任何没被显式 mock 掉的、指向真实后端的请求一律 abort 并记下（no-real-backend-calls 判它）。
  // ⚠️ Playwright 按注册顺序的倒序匹配路由，所以兜底必须最先注册。
  const escapedApiHost = new RegExp(`^${escapeRe(API_BASE)}(:\\d+)?/.*`);
  await context.route(escapedApiHost, async route => {
    escapedRemoteCalls.push(`${route.request().method()} ${route.request().url()}`);
    return route.abort();
  });
  await context.route(apiHostPattern, async route => {
    const req = route.request();
    if (req.method() === 'GET') {
      if (!remoteState.snapshot) return route.fulfill({ status: 404, body: 'not found' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(remoteState.snapshot) });
    }
    if (req.method() === 'PUT') {
      try {
        remoteState.snapshot = JSON.parse(req.postData() || '{}');
      } catch {}
      return route.fulfill({ status: 200, body: 'ok' });
    }
    return route.continue();
  });

  // 'e2e: storage full'：global-undo 故意让 IndexedDB 写不进时打的报错（只有这条用例会带这个标记）
  const ignoredConsole = ['SW registration failed', 'Failed to load resource', 'ERR_CONNECTION_TIMED_OUT', 'ERR_NAME_NOT_RESOLVED', 'e2e: storage full'];
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (ignoredConsole.some(s => text.includes(s))) return;
    report.consoleErrors.push(`${tag} ${text}`);
    console.log(`${tag}    [console.error] ${text}`);
  });
  page.on('pageerror', err => {
    report.pageErrors.push(`${tag} ${err}`);
    console.log(`${tag}    [pageerror] ${err}`);
  });

  await page.addInitScript(() => {
    try {
      localStorage.clear();
      indexedDB.databases?.().then(dbs => dbs.forEach(d => d.name && indexedDB.deleteDatabase(d.name)));
    } catch {}
    // localStorage 按数据环境分区（services/appStorage.ts）：断言必须走同一套命名空间
    window.lsKey = key => {
      const env = window.__fitlog?.env?.().env;
      return env === 'dev' ? `dev:${key}` : key;
    };
  });

  const s = (name, fn) => step(plan, page, name, fn, tag);
  const remoteSnap = () =>
    page.evaluate(async () => {
      await window.__fitlog.flush();
      return window.__fitlog.fetchRemote();
    });
  const toDashboard = () => page.locator('nav button', { hasText: /个人记录|Records|Dashboard/ }).click();
  const newWorkoutPage = page.locator('[data-testid="finish-button"]');
  /** plan-to-linked-workout 落下的那场训练，时间线那条拿它当靶子 */
  let finishedWorkoutId = null;

  try {
    await s('cold-load', async () => {
      await page.goto(BASE, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('header', { timeout: 15_000 });
      await page.waitForSelector('nav button', { timeout: 15_000 });
      // index.html 的 WebView 闸门在这份 Chromium 上误拦，所有人都会打不开 App：这里给一句明确的失败
      if (await page.evaluate(() => document.documentElement.hasAttribute('data-webview-gate'))) throw new Error('webview gate blocked a current Chromium');
      // 防 C73：空首页（新装还没练过）原来连唯一的「记录体重」入口也没有。按名字取，和完整视图体重卡上那颗同名、互斥
      const logWeight = page.getByRole('button', { name: /^(记录体重|Log weight)$/ });
      await logWeight.first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
      if ((await logWeight.count()) !== 1) throw new Error(`empty dashboard should offer exactly one "log weight" button, got ${await logWeight.count()}`);
      return `title="${await page.title()}"`;
    });

    // 系统 WebView 太旧（上架审查 startup-compat#1）：缺 Array.prototype.at（80–91 档训练页一加动作就崩）时，
    // 只留闸门的提示：React 不挂（会把提示盖掉）、字体守卫不装（它可能 reload）。这层接线只有真页面里看得到
    await s('old-webview-gate', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      try {
        await ctx.route(url => !url.href.startsWith(BASE), route => route.abort());
        await ctx.addInitScript(() => { delete Array.prototype.at; });
        const p = await ctx.newPage();
        await p.goto(BASE, { waitUntil: 'domcontentloaded' });
        await p.waitForFunction(() => document.documentElement.getAttribute('data-webview-gate') === 'blocked', null, { timeout: 10_000 });
        await p.waitForLoadState('load');
        const got = await p.evaluate(async () => {
          await document.fonts.ready;
          const root = document.getElementById('root');
          return { kids: root.children.length, notice: !!root.querySelector('[data-webview-gate-notice]'), header: !!document.querySelector('header'), fontRetry: sessionStorage.getItem('fitlog_font_retry') };
        });
        if (got.kids !== 1 || !got.notice || got.header) throw new Error(`gate notice was replaced: ${JSON.stringify(got)}`);
        if (got.fontRetry) throw new Error('font guard ran on a blocked WebView');
        return 'blocked, notice kept';
      } finally {
        await ctx.close();
      }
    });

    // 计划 → 开练 → 结束：训练记录带上 fromSchedule.scheduleId，计划标完成并关联到这一场（plan-session-leaks-schedule-id），
    // 都推到了远端
    await s('plan-to-linked-workout', async () => {
      const title = 'E2E_PLAN_' + Date.now();
      const BENCH = '杠铃平板卧推';
      await page.locator('nav button', { hasText: /训练计划|Plan/ }).click();
      await page.locator('[data-testid="schedule-add-btn"]').click();
      await pickStartGym(page);
      // 排计划就是训练页的计划模式：标题、选动作弹层、保存键都是训练页那一套
      const editor = page.locator('[data-testid="plan-editor"]');
      await editor.waitFor({ state: 'visible' });
      // 新建计划和开练一样先问部位；这里要自己起名，点「其他」
      await page.locator('[data-testid="body-part-other"]').click({ timeout: 3_000 });
      await page.locator('[data-testid="workout-title-input"]').fill(title);
      await page.locator('[data-testid="schedule-date-input"]').fill(new Date().toLocaleDateString('en-CA'));
      await page.locator('[data-testid="open-picker-sheet"]').click();
      const sheet = page.locator('[data-testid="picker-sheet"]');
      await sheet.locator('input[type="text"]').fill('E2E Bench Press');
      await sheet.getByRole('button', { name: /新建「E2E Bench Press」|New "E2E Bench Press"/ }).click();
      const dlg = page.locator('[role="dialog"]').filter({ has: page.locator('input') }).last();
      await dlg.waitFor({ state: 'visible', timeout: 3_000 });
      await dlg.getByRole('button', { name: /^(保存|Save)$/ }).click();
      await page.locator('.ui-card h3', { hasText: 'E2E Bench Press' }).first().waitFor({ timeout: 5_000 });
      // 再排一个逐组的：卧推 3 组 × 10 次。开练后这三组带着数待做，结束时照样入册 —— 也是 workout-log-sets 要的那份卧推历史
      await sheet.locator('input[type="text"]').fill(BENCH);
      await sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: BENCH }).first().click();
      const benchCard = page.locator('.ui-card', { has: page.locator('h3', { hasText: BENCH }) }).first();
      await benchCard.waitFor({ timeout: 5_000 });
      await page.locator('[data-testid="picker-done"]').click();
      await benchCard.locator('.ledger-row').first().locator('[data-testid="ledger-field-reps"] input').fill('10');
      for (const n of [2, 3]) {
        await benchCard.getByRole('button', { name: /^\+?\s*添加组$|Add set/ }).click();
        await until(async () => (await benchCard.locator('.ledger-row').count()) === n, `set ${n} to join the planned card`);
      }
      await page.locator('[data-testid="finish-button"]').click();
      await editor.waitFor({ state: 'detached', timeout: 5_000 });
      const item = page.locator('[data-testid^="schedule-item-"]', { hasText: title }).first();
      await item.waitFor({ state: 'visible', timeout: 5_000 });
      const scheduleId = (await item.getAttribute('data-testid')).replace('schedule-item-', '');

      // 从计划开练后撤销，再练完一场无关的：计划仍是计划中，那场也不标「来自计划」
      await page.locator(`[data-testid="schedule-start-${scheduleId}"]`).click();
      await pickStartGym(page);
      await page.locator('.ui-card h3', { hasText: BENCH }).first().waitFor({ timeout: 5_000 });
      await page.locator('[data-testid="global-undo"]').last().click();
      await page.locator('.ui-card h3', { hasText: BENCH }).first().waitFor({ state: 'detached', timeout: 5_000 });
      await page.locator('[data-testid="open-picker-sheet"]').click();
      await sheet.locator('input[type="text"]').fill('杠铃划船');
      await sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: '杠铃划船' }).first().click({ timeout: 5_000 });
      await page.locator('[data-testid="picker-done"]').click();
      await page.locator('.ledger-row').first().locator('[data-testid="ledger-field-reps"] input').fill('5');
      await page.locator('[data-testid="finish-button"]').click();
      await dismissColophon(page);
      const undone = await remoteSnap();
      const planNow = (undone?.scheduledWorkouts || []).find(x => x.id === scheduleId);
      if (planNow?.status !== 'planned' || (undone.workouts || []).some(x => x.fromSchedule?.scheduleId === scheduleId)) {
        throw new Error(`an unrelated workout took over the plan after undo: ${JSON.stringify({ status: planNow?.status, linked: planNow?.linkedWorkoutId })}`);
      }
      await page.locator('nav button', { hasText: /训练计划|Plan/ }).click();

      await page.locator(`[data-testid="schedule-start-${scheduleId}"]`).click();
      await pickStartGym(page);
      const names = await page.locator('.ui-card h3').allInnerTexts();
      if (!names.some(n => n.includes('E2E Bench Press'))) throw new Error(`planned exercise not on the bench: ${names.join(' | ')}`);
      // 计划里的组是待做：填个次数、点组号做完（有数就入册，点组号只管指针和选中）
      const firstRow = page.locator('.ledger-row').first();
      await firstRow.locator('[data-testid="ledger-field-reps"] input').fill('5');
      // 没手动点过时不默认选中（组号空心）；点指针下面那组待做必须做完，不能当成「再点选中的组」吞掉
      if (((await firstRow.getAttribute('class')) || '').includes('is-selected')) throw new Error('fresh workout: first set should not be selected before any tap');
      await firstRow.locator('.set-num').click();
      await firstRow.and(page.locator('.is-inked')).waitFor({ timeout: 3_000 }).catch(() => {
        throw new Error('tapping the to-do set under the pointer did not mark it done');
      });
      // 结束写库期间改一组（上架审查 C94）：结束那一行刚交给 IndexedDB，紧接着同步改次数，自动落盘不能把已结束的记录盖回未结束。
      // 挂在 put 上而不是等时间：修之前必红（finishedAt 为空、次数变成 7）。计划铺的组有数、在指针下面，照样入册
      await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
          const req = put.apply(this, args);
          if (args[0]?.status === 'completed' && args[0]?.finishedAt) {
            IDBObjectStore.prototype.put = put;
            const input = document.querySelector('.ledger-row [data-testid="ledger-field-reps"] input');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '7');
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          return req;
        };
        document.querySelector('[data-testid="finish-button"]').click();
      });
      await dismissColophon(page);

      const snap = await remoteSnap();
      const w = (snap?.workouts || []).find(x => x.fromSchedule?.scheduleId === scheduleId);
      if (!w) throw new Error('no workout linked to the schedule on the remote');
      if (!w.finishedAt || w.status !== 'completed') throw new Error(`an edit during the finish write reopened the workout: ${JSON.stringify({ finishedAt: w.finishedAt, status: w.status })}`);
      if (w.exercises[0].sets[0].reps !== 5) throw new Error(`the finished record took an edit made after confirming (reps=${w.exercises[0].sets[0].reps})`);
      const benchReps = (w.exercises.find(e => e.name === BENCH)?.sets || []).map(x => x.reps);
      if (benchReps.join() !== '10,10,10') throw new Error(`the plan's per-set targets (3 × 10) should be recorded as planned, got ${JSON.stringify(benchReps)}`);
      if (typeof snap.schemaVersion !== 'number') throw new Error('snapshot.schemaVersion missing');
      const sched = (snap.scheduledWorkouts || []).find(x => x.id === scheduleId);
      if (sched?.status !== 'completed' || sched?.linkedWorkoutId !== w.id) {
        throw new Error(`schedule should be completed & linked to ${w.id}, got ${JSON.stringify({ status: sched?.status, linked: sched?.linkedWorkoutId })}`);
      }
      finishedWorkoutId = w.id;
      return `schedule ${scheduleId} → workout ${w.id}, linked on the remote`;
    });

    // 时间线操作层：长按菜单（松手那一下的 click 被吞掉）、删除＝确认后删、顶栏全局撤销拿回来（墓碑跟着写 / 摘）、
    // 复制为今天（每一组都是底稿，§12.6）、并入上一场 + 全局撤销
    await s('timeline-ops', async () => {
      if (!finishedWorkoutId) throw new Error('no finished workout to work on');
      await toDashboard();
      const cardOf = id => page.locator(`[data-testid="timeline-session-${id}"]`);
      const card = cardOf(finishedWorkoutId);
      await card.waitFor({ state: 'visible', timeout: 5_000 });
      const menu = page.locator('[data-testid="timeline-session-menu"]');
      const tombstones = async () => (await page.evaluate(() => JSON.parse(localStorage.getItem(lsKey('fitlog_tombstones')) || 'null')))?.workouts ?? [];

      // 刻意按在菜单将要出现的那一片（右上角）：菜单在手指底下长出来，松手那一下的 click 正好落在第一项上
      await longPress(page, card, 'top-right');
      await menu.waitFor({ state: 'visible', timeout: 3_000 });
      if ((await menu.getByRole('menuitem').count()) < 3) throw new Error('session menu has fewer than 3 items');
      if (await card.evaluate(el => el.className.includes('ring-accent'))) throw new Error('long-press release leaked a click and expanded the card');
      if (await newWorkoutPage.first().isVisible().catch(() => false)) throw new Error('长按松手误触了菜单第一项 —— 直接进了编辑页');
      if (!(await menu.isVisible())) throw new Error('menu closed on the release click');

      // 不等 350ms 静默期：点菜单项带着自己的 pointerdown，补发 click 的窗口当场作废（审查 navigation-overlays#5）
      await menu.getByRole('menuitem').filter({ hasText: /删除|Delete/ }).click();
      // 删整场要确认（§12.5 通则 3 的例外名单）
      await acceptAppConfirm(page);
      await card.waitFor({ state: 'detached', timeout: 5_000 });
      if (!(await tombstones()).includes(finishedWorkoutId)) throw new Error('deleting a workout wrote no tombstone');
      if (await page.locator('[data-testid="toast-undo"]').count()) throw new Error('workout delete still shows an undo toast');
      await page.locator('header [data-testid="global-undo"]').click();
      await card.waitFor({ state: 'visible', timeout: 5_000 });
      if ((await tombstones()).includes(finishedWorkoutId)) throw new Error('undo left the tombstone behind');

      await sessionMenu(page, card, /复制为今天的训练|Copy to today/);
      await pickStartGym(page);
      // 红线（§12.6）：复制来的组必须是底稿，不能静默变成数据
      const ghost = await page.locator('.ledger-row.is-ghost').count();
      if (!ghost) throw new Error('copied workout has no draft rows');
      if (await page.locator('.ledger-row.is-inked').count()) throw new Error('copied sets must all be drafts');
      // 做完一组再结束：造出真正的第二场，给「并入上一场」用
      await page.locator('.ledger-row .set-num').first().click();
      await endWorkout(page);
      await dismissColophon(page);

      const cards = page.locator('[data-testid^="timeline-session-"]');
      await until(async () => (await cards.count()) >= 2, 'the copied session to show on the timeline');
      const before = await cards.count();
      const mergedId = await cards.first().getAttribute('data-testid');
      await sessionMenu(page, cards.first(), /并入上一场|Merge into previous/);
      await acceptAppConfirm(page); // 分不回来的并入先确认（规则 1）
      await page.locator(`[data-testid="${mergedId}"]`).waitFor({ state: 'detached', timeout: 3_000 });
      if ((await cards.count()) !== before - 1) throw new Error(`expected ${before - 1} cards after merge, got ${await cards.count()}`);
      await page.locator('header [data-testid="global-undo"]').click();
      await page.locator(`[data-testid="${mergedId}"]`).waitFor({ state: 'visible', timeout: 5_000 });
      if ((await cards.count()) !== before) throw new Error(`undo did not restore the card count (${await cards.count()} vs ${before})`);
      return `menu release swallowed · delete (confirm) + global undo (tombstone) · copy ${ghost} drafts · merge ${before} → ${before - 1} → ${before}`;
    });

    // 开练 → 加杠铃 → 记组：
    //  横拖改值（§12.3）用真实指针事件 —— 合成 dispatchEvent 进不了 pointer capture 那条路径
    //  换算残留（61.24）：拖动的第一档先吸到杠铃网格（5 kg 一档）；打字不取整；长按组号加递减档 = snap(61.24 − 5)
    //  点组号做完 / 再点退回（改过的格子仍认得）；±5 走这件器材的一档；打字替换旧值、回车时带着下面没动过的底稿吸到能挂的；
    //  删组单击即删、不出撤销条；训练卡改名撞上另一个动作的名字被拒、旧名记成曾用名
    await s('workout-log-sets', async () => {
      await toDashboard();
      await page.getByRole('button', { name: /开始训练|Start Workout/ }).click();
      await pickStartGym(page);
      // 刚结束过一场也不再问「继续刚才那场？」（接回走时间线长按菜单）
      if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) throw new Error('FAB must not ask about the just-finished workout any more');
      // 「放弃这场」什么都没记（没练过的动作，组是空的）：一点就放弃、不问（规则 12）。记了组要问的那半在 backAndDiscard
      await page.locator('[data-testid="open-picker-sheet"]').click();
      await page.locator('[data-testid="picker-sheet"] input[type="text"]').fill('保加利亚');
      await page.locator('[data-testid="picker-sheet-exercise"]').first().click();
      await page.locator('[data-testid="picker-sheet-close"]').click();
      await page.locator('[data-testid="picker-settle"]').waitFor({ state: 'detached' });
      await page.locator('[data-testid="workout-discard"]').click();
      await page.getByRole('button', { name: /开始训练|Start Workout/ }).waitFor({ timeout: 3_000 });
      if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) throw new Error('discarding a workout with nothing recorded should not ask');
      if (await page.locator('[data-testid="in-progress"]').count()) throw new Error('the discarded workout is still in progress');
      await page.getByRole('button', { name: /开始训练|Start Workout/ }).click();
      await pickStartGym(page);
      await page.locator('[data-testid="open-picker-sheet"]').click();
      const sheet = page.locator('[data-testid="picker-sheet"]');
      await sheet.locator('input[type="text"]').fill('杠铃平板卧推');
      await sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: '杠铃平板卧推' }).first().click();
      await page.locator('[data-testid="picker-sheet-close"]').click();
      // 弹层滑出期间整层有透明挡板（C35），底层鼠标手势要等它拆掉
      await page.locator('[data-testid="picker-settle"]').waitFor({ state: 'detached' });

      const reps = page.locator('[data-testid="ledger-field-reps"]').first();
      await reps.waitFor({ state: 'visible', timeout: 5_000 });
      const repsIn = reps.locator('input');
      const r0 = Number((await repsIn.inputValue()) || 0);
      const rb = await reps.boundingBox();
      await page.mouse.move(rb.x + 8, rb.y + rb.height / 2);
      await page.mouse.down();
      for (let dx = 14; dx <= 74; dx += 10) await page.mouse.move(rb.x + 8 + dx, rb.y + rb.height / 2);
      await page.mouse.up();
      const r1 = Number((await repsIn.inputValue()) || 0);
      if (!(r1 > r0) || !Number.isInteger(r1)) throw new Error(`reps scrub ${r0} → ${r1}`);

      const weight = page.locator('[data-testid="ledger-field-weight"]').first();
      const wIn = weight.locator('input');
      await wIn.fill('61.24');
      if ((await wIn.inputValue()) !== '61.24') throw new Error('typing must keep the residue');
      // 慢拖：每次 move 隔开足够久，速度留在 ×1 档（按下到第一次移动只隔一两毫秒会算成「猛甩」）
      const slow = async dxs => {
        const box = await weight.boundingBox();
        const x0 = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x0, y);
        await page.mouse.down();
        await page.waitForTimeout(80);
        for (const dx of dxs) {
          await page.mouse.move(x0 + dx, y);
          await page.waitForTimeout(80);
        }
        await page.mouse.up();
        await page.waitForTimeout(350);
        return Number(await wIn.inputValue());
      };
      // 接管阈值 20px（scrubFeel.ENGAGE_PX），接管那一刻不算档，之后每 14px 一档（滑动手感「中」）
      const right1 = await slow([22, 36]);
      if (right1 !== 65) throw new Error(`61.24 dragged right one detent should snap up to 65, got ${right1}`);
      const left2 = await slow([-22, -36, -50]);
      if (left2 !== 55) throw new Error(`65 dragged left two detents should be 55, got ${left2}`);
      await wIn.fill('61.24');
      const nb = await page.locator('.ledger-row .set-num').first().boundingBox();
      await page.mouse.move(nb.x + nb.width / 2, nb.y + nb.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(HOLD_MS);
      await page.mouse.up();
      const sub = page.locator('[data-testid="subset-field-weight"] input').first();
      await sub.waitFor({ state: 'visible', timeout: 3_000 });
      if (Number(await sub.inputValue()) !== 55) throw new Error(`drop set default should be snap(61.24 − 5) = 55, got ${await sub.inputValue()}`);

      const rows = page.locator('.ledger-row');
      const row0 = rows.first();
      const cls = async r => (await r.getAttribute('class')) || '';
      if ((await cls(row0)).includes('is-inked')) throw new Error('editing values marked the row done — 改值必须只改值');
      const edited = await row0.locator('.ledger-field.is-edited').count();
      if (edited < 1) throw new Error('edited cells on a to-do row are not marked is-edited');
      await row0.locator('.set-num').click();
      if (!(await cls(row0)).includes('is-inked')) throw new Error('tapping the set number did not mark it done');
      if (!(await cls(row0)).includes('is-selected')) throw new Error('the set just tapped done is not the selected one');
      // 再点刚做完、已选中的组：跟点完那一刻比，什么都不变（做完的行本来就不带 is-edited）
      // 只比状态类：is-inkin / is-entering 是 700ms 的动画类，由 effect 在点完之后才挂上，负载高时第一次读不到、第二次读到（偶发红）
      const stateCls = async row => (await cls(row)).split(/\s+/).filter(c => c !== 'is-inkin' && c !== 'is-entering').join(' ');
      const doneCls = await stateCls(row0);
      const doneEdited = await row0.locator('.ledger-field.is-edited').count();
      await row0.locator('.set-num').click();
      if ((await stateCls(row0)) !== doneCls) throw new Error(`tapping the selected set changed it: ${doneCls} → ${await stateCls(row0)}`);
      if ((await row0.locator('.ledger-field.is-edited').count()) !== doneEdited) throw new Error('re-tapping the selected set changed the is-edited marks');

      const seamPts = await seamCover(page, '.set-num, [data-testid="ledger-field-weight"] input');

      const steps = page.locator('[data-testid="weight-step"]');
      if ((await steps.count()) !== 1) throw new Error(`expected exactly one ±5 strip, got ${await steps.count()}`);
      const plus = steps.getByRole('button', { name: /重量加|Weight \+/ });
      if (!/(^|\D)5 kg/.test((await plus.getAttribute('aria-label')) || '')) throw new Error('barbell + should step by the smallest pair (5 kg)');
      const w0 = Number(await wIn.inputValue());
      await plus.click();
      const w1 = Number(await wIn.inputValue());
      const want = 20 + Math.floor((w0 - 20) / 5 + 1e-6) * 5 + 5;
      if (Math.abs(w1 - want) > 0.011) throw new Error(`+ went ${w0} → ${w1}, want ${want}`);

      const n0 = await rows.count();
      await page.getByRole('button', { name: /^\+?\s*添加组$|Add set/ }).first().click();
      await until(async () => (await rows.count()) > n0, 'the added set row');
      const row1 = rows.nth(1);
      if ((await cls(row1)).includes('is-inked')) throw new Error('a freshly added set started as done');
      const w0in = row0.locator('[data-testid="ledger-field-weight"] input');
      const w1in = row1.locator('[data-testid="ledger-field-weight"] input');
      const belowBefore = await w1in.inputValue();
      await w0in.click();
      await page.waitForTimeout(80); // 全选放在下一帧
      // 逗号做小数点、小数点后第一位是 0（上架审查 C38 / live-walkthrough#1）：type=number 时会被逐键改写成 62.5、625 或夹成 500
      await page.keyboard.type('62,05');
      if ((await w0in.inputValue()) !== '62,05') throw new Error(`typing into a cell should replace it and keep the text, got ${await w0in.inputValue()}`);
      await page.keyboard.press('Enter');
      if ((await w0in.inputValue()) !== '62.05') throw new Error(`a typed weight must stay as typed, got ${await w0in.inputValue()}`);
      // 2026-11-23 用户定：改值只改这一组，下面的组不被带着变（规则在 workbench-check 里）
      if ((await w1in.inputValue()) !== belowBefore) throw new Error(`the set below must not follow a typed weight, got ${await w1in.inputValue()} from ${belowBefore}`);
      if ((await page.evaluate(() => document.activeElement?.getAttribute('data-metric'))) !== 'reps') throw new Error('Enter in the weight cell should focus reps');
      await page.keyboard.press('Enter');

      // 连点删组（审查 C40）：删的是下面还有行的那一行，下一行补到指下，第二下不该再删一行
      const n1 = await rows.count();
      if (n1 < 2) throw new Error(`need two set rows to test a double tap on delete, got ${n1}`);
      await rows.nth(n1 - 2).locator('[data-testid="set-remove"]').dblclick();
      await until(async () => (await rows.count()) === n1 - 1, 'the set row to be removed (a double tap must remove only one)');
      // 删的是最后一组：页脚「添加组」上移到指下，第二下不该把组加回来。落点取决于真实布局，下层测不到
      if (n1 - 1 < 2) {
        await page.getByRole('button', { name: /添加组|Add set/ }).first().click();
        await until(async () => (await rows.count()) === n1, 'a set to be added before the last-row double tap');
      }
      const n2 = await rows.count();
      await page.waitForTimeout(450); // 和上一次删除拉开，免得这次第一下被当成连点
      await rows.nth(n2 - 1).locator('[data-testid="set-remove"]').dblclick();
      await page.waitForTimeout(150);
      if ((await rows.count()) !== n2 - 1) throw new Error(`a double tap on the last set's delete should leave ${n2 - 1} rows, got ${await rows.count()}`);
      if (await page.locator('[data-testid="toast-undo"]').count()) throw new Error('deleting a set still shows an undo toast');

      const card = page.locator('.ui-card').filter({ has: page.locator('[data-testid="ledger-field-weight"]') }).first();
      const title = card.locator('h3').first();
      const before = (await title.textContent())?.trim();
      // 菜单开着时点菜单外：只收菜单，这一下不落到底下的删组键（X3-03；吞事件在 node 层测不到）
      const kept = await rows.count();
      await card.getByRole('button', { name: /动作菜单|Exercise menu/ }).click();
      const openMenu = card.getByRole('menu');
      await openMenu.waitFor({ state: 'visible', timeout: 3_000 });
      const bare = await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="set-remove"]')].findIndex(b => {
          const r = b.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !!hit && b.contains(hit);
        }),
      );
      if (bare < 0) throw new Error('no delete-set button left uncovered by the card menu');
      await page.locator('[data-testid="set-remove"]').nth(bare).click();
      await openMenu.waitFor({ state: 'detached', timeout: 3_000 });
      if ((await rows.count()) !== kept) throw new Error(`tapping outside the open card menu deleted a set (${kept} → ${await rows.count()})`);

      // 改名走 ⋯ → 动作设置 → 名称输入框（就地改，回车或失焦就存；重名被拒、输入框留着草稿）
      await card.getByRole('button', { name: /动作菜单|Exercise menu/ }).click();
      await card.getByRole('menuitem', { name: /动作设置|Settings/ }).click();
      const renameIn = page.locator('[data-testid="settings-rename"]');
      await renameIn.waitFor({ state: 'visible', timeout: 3_000 });
      await renameIn.fill('哑铃平板卧推');
      await renameIn.press('Enter');
      await until(async () => (await page.locator('[data-testid="toast"]').count()) > 0, 'the duplicate rename to be rejected');
      if ((await title.textContent())?.trim() !== before) throw new Error("renaming to another exercise's name was accepted");
      if ((await renameIn.inputValue()) !== '哑铃平板卧推') throw new Error('a rejected rename should keep the draft in the input');
      const fresh = 'E2E 改名卧推';
      await renameIn.fill(fresh);
      await renameIn.press('Enter');
      await until(async () => (await title.textContent())?.trim() === fresh, 'card title to follow the rename');
      const settingsDone = page.getByRole('dialog').getByRole('button', { name: /^(完成|Done)$/ });
      if (await settingsDone.count()) {
        await settingsDone.click();
        await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 3_000 });
      }
      const aliases = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem(lsKey('fitlog_exercise_overrides')) || '{}')).flatMap(o => o.aliases || []));
      if (!aliases.includes(before)) throw new Error(`old name "${before}" not kept as alias`);
      await backAndDiscard(page);
      return `reps ${r0}→${r1} · 61.24 → ${right1} → ${left2}, drop 55 · done/re-tap noop · + ${w0}→${w1} · 77, set below holds · rename (clash rejected, alias kept) · bookmark clear of ${seamPts} cell points`;
    });

    await s('global-undo', async () => {
      await toDashboard();
      await page.getByRole('button', { name: /开始训练|Start Workout/ }).click();
      await pickStartGym(page);
      await page.locator('[data-testid="open-picker-sheet"]').click();
      const sheet = page.locator('[data-testid="picker-sheet"]');
      // 按曾用名也搜得到：workout-log-sets 可能已经把它改了名
      await sheet.locator('input[type="text"]').fill('杠铃平板卧推');
      await sheet.locator('[data-testid="picker-sheet-exercise"]').first().click();
      await page.locator('[data-testid="picker-sheet-close"]').click();

      const rows = page.locator('.ledger-row');
      const undo = page.locator('[data-testid="undo-redo"]').last().locator('[data-testid="global-undo"]');
      const redo = page.locator('[data-testid="undo-redo"]').last().locator('[data-testid="global-redo"]');
      const wIn = page.locator('[data-testid="ledger-field-weight"] input').first();
      const state = async () => `${await rows.count()} rows · w=${await wIn.inputValue()} · inked=${await page.locator('.ledger-row.is-inked').count()}`;
      const settle = () => page.waitForTimeout(250);
      // 前面的用例结束时有数的组都入册（D3），底稿可能不止一行：删到只剩一行再开始数步
      // 用回车按删除键：这里只是备料，接连删最后一行时下一个删除键会被夹回同一坐标，400ms 内的点按会被当成连点拦下（审查 C40）；
      // 键盘触发的 click 不参与连点判定
      for (let n = await rows.count(); n > 1; n--) {
        await rows.nth(n - 1).locator('[data-testid="set-remove"]').press('Enter');
        await until(async () => (await rows.count()) === n - 1, 'the extra draft row to be removed');
      }

      await wIn.click();
      await page.waitForTimeout(80); // 全选放在下一帧
      await page.keyboard.type('60');
      await page.keyboard.press('Enter');
      await settle();
      await page.getByRole('button', { name: /^\+?\s*添加组$|Add set/ }).first().click();
      await settle();
      await rows.first().locator('.set-num').click();
      await settle();
      const done = await state();
      if (done !== '2 rows · w=60 · inked=1') throw new Error(`setup: ${done}`);

      // 一下一步往回撤：做完 → 添加组 → 打的 60（打字连回车是一步）
      const seen = [];
      for (let i = 0; i < 3; i++) {
        await undo.click();
        await settle();
        seen.push(await state());
      }
      const wantBack = ['2 rows · w=60 · inked=0', '1 rows · w=60 · inked=0'];
      if (seen[0] !== wantBack[0] || seen[1] !== wantBack[1] || seen[2].startsWith('1 rows · w=60'))
        throw new Error(`undo steps: ${seen.join(' | ')}`);
      if (!(await redo.isEnabled())) throw new Error('redo disabled after undo');
      for (let i = 0; i < 3; i++) {
        await redo.click();
        await settle();
      }
      if ((await state()) !== done) throw new Error(`redo did not come back: ${await state()}`);
      if (await redo.isEnabled()) throw new Error('redo still enabled at the newest step');
      // 撤销 / 重做不弹提示（用户定）：底部只留没做成的报错
      if (await page.locator('[data-testid="toast"]', { hasText: /已撤销|已重做|Undone|Redone/ }).count()) throw new Error('undo / redo still shows a toast');

      // 结束训练 → 首页 → 撤销：那场回到工作台，做完的组还在
      // 第 2 组是「添加组」手加的、没点做完：有数就入册（willRecord），不问，刊末页数 2 组
      await endWorkout(page);
      await page.locator('[data-testid="colophon-sets"]').waitFor({ state: 'visible', timeout: 5_000 });
      const colSets = (await page.locator('[data-testid="colophon-sets"]').innerText()).trim();
      if (colSets !== '2') throw new Error(`colophon set count ${colSets}: the hand-added pending set was dropped at finish`);
      await dismissColophon(page);
      await page.locator('nav').first().waitFor({ state: 'visible', timeout: 3_000 });
      // 写回失败（上架审查 C18）：界面接线下层测不到 —— 这一步留着（按钮标签不变）、弹没撤成；还原后再按一次能走完
      const headerUndo = page.locator('header [data-testid="global-undo"]');
      const labelBefore = await headerUndo.getAttribute('aria-label');
      await page.evaluate(() => {
        const P = IDBObjectStore.prototype;
        window.__realIdb = { put: P.put, delete: P.delete };
        P.put = P.delete = () => {
          throw new DOMException('e2e: storage full', 'QuotaExceededError');
        };
      });
      try {
        await headerUndo.click();
        await page.locator('[data-testid="toast"]', { hasText: /没撤成|Couldn't undo/ }).waitFor({ timeout: 3_000 });
      } finally {
        await page.evaluate(() => Object.assign(IDBObjectStore.prototype, window.__realIdb));
      }
      if ((await headerUndo.getAttribute('aria-label')) !== labelBefore) throw new Error(`failed undo moved the step: ${await headerUndo.getAttribute('aria-label')}`);
      await headerUndo.click();
      await page.locator('[data-testid="finish-button"]').waitFor({ timeout: 3_000 });
      await settle();
      if ((await page.locator('.ledger-row.is-inked').count()) !== 1) throw new Error(`undo finish: ${await state()}`);
      await backAndDiscard(page);

      // 撤回第一次切单位（上架审查 C80）：键没了，单位按钮要回到 kg。撤销 → fitlog:local-restored → context 按存储重读
      // 是跨模块的接线，仓库里没有比 e2e 更低的 React 层测试。前置：删掉单位键（这套 e2e 一直是 kg）
      await page.evaluate(() => localStorage.removeItem(lsKey('fitlog_unit')));
      const unitBtn = page.locator('[data-testid="header-unit-toggle"]');
      await unitBtn.click();
      await until(async () => (await unitBtn.textContent()) === 'lb', 'the unit toggle to switch to lb');
      await headerUndo.click();
      await until(async () => (await page.evaluate(() => localStorage.getItem(lsKey('fitlog_unit')))) === null, 'undo to remove the unit key');
      await until(async () => (await unitBtn.textContent()) === 'kg', 'the unit toggle to follow storage back to kg after undo');
      return `${seen.join(' → ')} · redo ×3 · undo finish → back on the bench · undo first unit switch → kg`;
    });

    // 同一次运行里练完再编辑这场、补加动作（上架审查 C22）：弹层打开时要复位上一次的点选记录。
    // 原来点本场已有的 ×1 行会走「取消」分支，静默删掉已记录的那张卡
    await s('add-exercise-after-finish', async () => {
      await toDashboard();
      await page.getByRole('button', { name: /开始训练|Start Workout/ }).click();
      await pickStartGym(page);
      await page.locator('[data-testid="open-picker-sheet"]').click();
      const sheet = page.locator('[data-testid="picker-sheet"]');
      await sheet.locator('input[type="text"]').fill('高位下拉');
      await sheet.locator('[data-testid="picker-sheet-exercise"]').first().click();
      await page.locator('[data-testid="picker-sheet-close"]').click();
      const wIn = page.locator('[data-testid="ledger-field-weight"] input').first();
      await wIn.click();
      await page.waitForTimeout(80);
      await page.keyboard.type('40');
      await page.keyboard.press('Enter');
      await endWorkout(page);
      await dismissColophon(page);
      const latest = page.locator('[data-testid^="timeline-session-"]:not([data-testid="timeline-session-menu"])').first();
      await sessionMenu(page, latest, /^(编辑这场|Edit workout)$/);
      await page.locator('[data-testid="open-picker-sheet"]').click();
      await sheet.waitFor({ state: 'visible', timeout: 5_000 });
      await sheet.locator('input[type="text"]').fill('高位下拉');
      await sheet.locator('[data-testid="picker-sheet-exercise"]').first().click();
      // 点本场已有的那一行＝再加一张；原来记了数的那张还在
      await page.locator('[data-testid="picker-sheet-close"]').click();
      await until(async () => (await page.locator('[data-testid="ledger-field-weight"] input').count()) > 0, 'the recorded card to stay');
      if ((await page.locator('[data-testid="ledger-field-weight"] input').first().inputValue()) !== '40') throw new Error('the recorded set changed after tapping its row in the picker');
      await backAndDiscard(page);
      return 'tapping the existing row kept the recorded card';
    });

    // 配重片（PinStackGlyph）：只有右侧刻度轨能竖拖改重量，图上别处拖不改（2026-10-25，原来正中一条 pan-x 被翻页误触）；
    // 一档＝一片＝12px、不跳档；原来画的片数封顶 30，重量一大插销那片没画、数字也没了
    await s('weight-stack-rail', async () => {
      await toDashboard();
      await page.getByRole('button', { name: /开始训练|Start Workout/ }).click();
      await pickStartGym(page);
      await page.locator('[data-testid="open-picker-sheet"]').click();
      const sheet = page.locator('[data-testid="picker-sheet"]');
      await sheet.locator('input[type="text"]').fill('高位下拉');
      await sheet.locator('[data-testid="picker-sheet-exercise"]').first().click();
      await page.locator('[data-testid="picker-sheet-close"]').click();

      const wIn = page.locator('[data-testid="ledger-field-weight"] input').first();
      const typeW = async n => {
        await wIn.click();
        await page.waitForTimeout(80);
        await page.keyboard.type(String(n));
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
      };
      await typeW(45);
      const inc = Number((await page.locator('[data-testid="stack-chip"]').innerText()).match(/\+\s*([\d.]+)/)?.[1]);
      if (!(inc > 0)) throw new Error('stack chip shows no step');
      const w = async () => Number(await wIn.inputValue());
      const drag = async (box, dy) => {
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        for (let d = 4; d <= Math.abs(dy); d += 4) await page.mouse.move(x, y + Math.sign(dy) * d);
        await page.mouse.up();
        await page.waitForTimeout(150);
      };
      const w0 = await w();
      // 轨上往下 44px：8px 接管，之后 36px＝三片
      await drag(await page.locator('[data-testid="hero-rail"]').boundingBox(), 44);
      const w1 = await w();
      if (Math.abs(w1 - (w0 + 3 * inc)) > 1e-6) throw new Error(`rail drag ${w0} → ${w1}, want +3 × ${inc}`);
      // 图上（片子那一摞）同样拖：不改
      await drag(await page.locator('.pin-win').boundingBox(), 44);
      if ((await w()) !== w1) throw new Error(`dragging the stack itself changed the weight: ${w1} → ${await w()}`);
      // 很重（远超 30 片）：插销那片和数字都还在
      await typeW(inc * 60);
      const label = page.locator('.pin-label');
      if (!(await label.isVisible()) || !(await label.innerText()).startsWith(String(inc * 60)))
        throw new Error(`heavy stack lost its pin label: ${await label.count()}`);
      // 切顶栏单位：有自己单位的器械整卡按器械单位写（D1，2026-11 用户定），插销旁的数、单位和组行都不变
      const unitNow = async () => (await page.locator('[data-testid="unit-toggle"]').innerText()).trim();
      const u0 = await unitNow();
      const unitTxt0 = (await label.locator('small').innerText()).trim();
      await page.locator('[data-testid="unit-toggle"]').click();
      await page.waitForTimeout(200);
      const u1 = await unitNow();
      const unitTxt = (await label.locator('small').innerText()).trim();
      if (u1 === u0 || unitTxt !== unitTxt0) throw new Error(`pin label unit should stay ${unitTxt0} after switching ${u0} → ${u1}: ${unitTxt}`);
      if ((await w()) !== inc * 60) throw new Error(`machine card row should stay in the machine unit after switching ${u0} → ${u1}: ${await w()}`);
      // 换算预览（2026-11-16）：顶栏单位和器械单位不一样时，重量下面标出顶栏单位下的数；一样就不标
      const lab = u => (/lb/i.test(u) ? 'lb' : 'kg');
      const alt = page.locator('.ledger-row [data-testid="alt-load"]').first();
      const altWant = lab(u1) !== lab(unitTxt0);
      if (altWant ? !(await alt.innerText().catch(() => '')).endsWith(` ${lab(u1)}`) : (await alt.count()) > 0)
        throw new Error(`conversion preview with top unit ${u1} on a ${unitTxt0} machine: ${await alt.count() ? await alt.innerText() : '(none)'}`);
      await page.locator('[data-testid="unit-toggle"]').click();
      if (altWant ? (await alt.count()) > 0 : !(await alt.innerText().catch(() => '')).endsWith(` ${lab(u0)}`))
        throw new Error(`conversion preview should flip with the top unit (${u1} → ${u0}): ${await alt.count() ? await alt.innerText() : '(none)'}`);
      await page.locator('[data-testid="unit-toggle"]').click();
      await page.waitForTimeout(200);
      // 切了顶栏单位还能连着拖：下三片、上三片，每片都按器械上的格子走（2026-10-25 用户报：切 kg 后拖不动 / 只走一下）
      const rail = await page.locator('[data-testid="hero-rail"]').boundingBox();
      await drag(rail, 44);
      const g1 = await w();
      await drag(rail, -44);
      const g2 = await w();
      if (Math.abs(g1 - inc * 63) > 1e-6 || Math.abs(g2 - inc * 60) > 1e-6)
        throw new Error(`after switching to ${u1}, rail drag ${inc * 60} → ${g1} → ${g2}, want ${inc * 63} → ${inc * 60}`);
      await page.locator('[data-testid="unit-toggle"]').click();
      await backAndDiscard(page);
      return `rail +3 plates (${w0} → ${w1}) · stack drag ignored · ${inc * 60} still labelled · ${u0} → ${u1} leaves the card in ${unitTxt0} · rail ±3 plates`;
    });

    // 同馆存几台（2026-11-10）：卡片大图上方「＋」加一台 → 设置里换单位、点预设 → 回卡片一点切回默认、再一点切回来；
    // 列表存 gymRigs[馆|器材]、这个动作选的哪一台存 gymRigPick（明确选回默认记 '~def'；「馆|~cable」是龙门架上次选的，不是动作）
    await s('rig-switch', async () => {
      await toDashboard();
      await page.getByRole('button', { name: /开始训练|Start Workout/ }).click();
      await pickStartGym(page);
      await page.locator('[data-testid="open-picker-sheet"]').click();
      const sheet = page.locator('[data-testid="picker-sheet"]');
      await sheet.locator('input[type="text"]').fill('高位下拉');
      await sheet.locator('[data-testid="picker-sheet-exercise"]').first().click();
      await page.locator('[data-testid="picker-sheet-close"]').click();
      const hero = page.locator('[data-testid="load-hero"]').first();
      const chip = hero.locator('[data-testid="stack-chip"]');
      const t0 = (await chip.innerText()).trim();
      if (!/^(默认|Default)/.test(t0)) throw new Error(`fresh exercise should sit on the gym default: ${t0}`);
      const u0 = /lb/.test(t0) ? 'lbs' : 'kg';
      const other = u0 === 'kg' ? 'lbs' : 'kg';
      await hero.locator('[data-testid="rig-add"]').click();
      const face = page.locator('[data-testid="settings-gym"]');
      await face.locator(`[data-testid="gym-machine-unit-${other}"]`).click();
      // 预设：默认填「每格」；点一下「最轻一格」那行再点预设，填的是最轻一格
      await face.locator('[data-testid="stack-preset-2.5"]').click();
      await face.locator('[data-testid="stack-start-row"] > span').first().click();
      await face.locator('[data-testid="stack-preset-5"]').click();
      const num = async id => Number(await face.locator(`[data-testid="${id}-scrub"] input`).inputValue());
      // 点完到输入框换成新值隔着一次渲染：立刻读会读到旧值（报错里再读一遍又是对的）。等到两格都到位，超时才算错。
      const stackSettled = async (step, start, what) => {
        await page.waitForFunction(([st, sa]) => {
          const v = id => Number(document.querySelector(`[data-testid="settings-gym"] [data-testid="${id}-scrub"] input`)?.value);
          return v('stack-step') === st && v('stack-start') === sa;
        }, [step, start], { timeout: 3_000 }).catch(async () => {
          throw new Error(`${what}: step ${await num('stack-step')} start ${await num('stack-start')}（要 ${step} / ${start}）`);
        });
      };
      await stackSettled(2.5, 5, 'presets');
      // ＋ 也在预设里跳：5 → 10，每格不跟着变
      await face.locator('[data-testid="stack-start-inc"]').click();
      await stackSettled(2.5, 10, 'start +');
      await face.locator('[data-testid="stack-preset-5"]').click();
      await page.locator('[data-testid="metric-modal-done"]').click();
      await page.waitForTimeout(200);
      const want = other === 'kg' ? 'kg' : 'lb';
      const t1 = (await chip.innerText()).trim();
      if (!t1.includes(`5 + 2.5 ${want}`)) throw new Error(`new machine chip: ${t1}`);
      const prefs = () => page.evaluate(() => JSON.parse(localStorage.getItem(lsKey('fitlog_app_prefs')) || '{}'));
      const rigs = Object.entries((await prefs()).gymRigs ?? {}).filter(([k]) => k.startsWith('E2E Gym|'));
      if (rigs.length !== 1 || rigs[0][1].length !== 1) throw new Error(`gymRigs: ${JSON.stringify(rigs)}`);
      const rig = rigs[0][1][0];
      if (rig.v !== 2.5 || rig.s !== 5 || rig.u !== other) throw new Error(`stored machine: ${JSON.stringify(rig)}`);
      const pick = async () => Object.entries((await prefs()).gymRigPick ?? {}).filter(([k]) => k.startsWith('E2E Gym|') && k !== 'E2E Gym|~cable').map(([, v]) => v).join(',');
      if ((await pick()) !== rig.id) throw new Error(`gymRigPick: ${await pick()}`);
      // 卡面只留和眼下这台同单位的：另一种单位的默认不在卡面上，进设置一点切回默认，再一点切回来
      const offUnit = () => hero.locator('[data-testid="rig-chip"]').count();
      if (await offUnit()) throw new Error('the card face should not offer the other-unit default');
      await chip.click();
      await face.locator('[data-testid="rig-chip"]').first().click();
      await page.waitForTimeout(150);
      if ((await chip.innerText()).trim() !== t0 || (await pick()) !== '~def') throw new Error(`back to default: ${await chip.innerText()} / pick "${await pick()}"`);
      if (await offUnit()) throw new Error('the card face should not offer the other-unit machine');
      await face.locator('[data-testid="rig-chip"]').first().click();
      await page.waitForTimeout(150);
      if ((await chip.innerText()).trim() !== t1 || (await pick()) !== rig.id) throw new Error(`back to the machine: ${await chip.innerText()}`);
      await page.locator('[data-testid="metric-modal-done"]').click();
      await page.waitForTimeout(200);
      // 加片是馆的、不跟着形式走：设置里填每块多重；大图下那一行常驻，写着这一组挂几块，− / ＋ 少挂 / 多挂一块；
      // 这个动作还没开加片时写「不用」，点 ＋ 就开上（开关存 gymAddonPick）
      //（馆里没设过时那一行是去设置的入口）
      const addn = hero.locator('[data-testid="hero-addon-count"]');
      if ((await addn.count()) || !(await hero.locator('[data-testid="hero-addon-unset"]').count())) throw new Error('without add-ons the row should be the setup entry');
      await chip.click();
      const addIn = face.locator('[data-testid="stack-addon-scrub"] input');
      await addIn.fill('1');
      await addIn.press('Enter');
      await page.locator('[data-testid="metric-modal-done"]').click();
      await page.waitForTimeout(200);
      const stored = async () => (await prefs()).gymAddons?.['E2E Gym|~addon'];
      const hung = async () => Object.entries((await prefs()).gymAddonPick ?? {}).filter(([k]) => k.startsWith('E2E Gym|')).map(([, v]) => v).join(',');
      if (JSON.stringify(await stored()) !== JSON.stringify({ v: 1, u: other, n: 1 })) throw new Error(`add-on stored: ${JSON.stringify(await stored())}`);
      if ((await chip.innerText()).trim() !== t1) throw new Error(`add-ons should not change the stack chip: ${await chip.innerText()}`);
      const wIn = page.locator('[data-testid="ledger-field-weight"] input').first();
      const wNow = async () => Number(await wIn.inputValue());
      await wIn.click();
      await page.waitForTimeout(80);
      await page.keyboard.type('10');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      const addDec = hero.locator('[data-testid="hero-addon-dec"]');
      const addInc = hero.locator('[data-testid="hero-addon-inc"]');
      if (!/不用|off/i.test(await addn.innerText()) || !(await addDec.isDisabled())) throw new Error(`add-ons off: ${await addn.innerText()}`);
      await addInc.click();
      await page.waitForTimeout(150);
      if ((await wNow()) !== 11 || !/1 \/ 1/.test(await addn.innerText()) || !(await addInc.isDisabled()) || (await hung()) !== '1') throw new Error(`add-on +1: ${await wNow()} / ${await addn.innerText()} / hung ${await hung()}`);
      await addDec.click();
      await page.waitForTimeout(150);
      if ((await wNow()) !== 10 || !/0 \/ 1/.test(await addn.innerText()) || (await hung()) !== '1') throw new Error(`add-on −1: ${await wNow()} / ${await addn.innerText()} / hung ${await hung()}`);
      const rigNow = async () => Object.entries((await prefs()).gymRigs ?? {}).filter(([k]) => k.startsWith('E2E Gym|'))[0][1][0];
      // 卡上这台换单位再换回，每格还是 15（上架审查 C48）。下层 rigInUnit 的往返测得到，测不到的是接线：
      // setMachineUnit 若把 curSpec 拼的那份（不带换单位前的 was）交出去，切回来就按换算变成 10
      const rigSettled = async (want, what) => {
        await page.waitForFunction(([v, u]) => {
          const all = JSON.parse(localStorage.getItem(lsKey('fitlog_app_prefs')) || '{}').gymRigs ?? {};
          const r = Object.entries(all).filter(([k]) => k.startsWith('E2E Gym|'))[0]?.[1]?.[0];
          return r && (v === undefined || r.v === v) && r.u === u;
        }, want, { timeout: 3_000 }).catch(async () => {
          throw new Error(`${what}: ${JSON.stringify(await rigNow())}（要 ${JSON.stringify(want)}）`);
        });
      };
      await chip.click();
      const stepIn = face.locator('[data-testid="stack-step-scrub"] input');
      await stepIn.fill('15');
      await stepIn.press('Enter');
      await rigSettled([15, other], 'step 15');
      await face.locator(`[data-testid="gym-machine-unit-${u0}"]`).click();
      await rigSettled([undefined, u0], 'unit there');
      await face.locator(`[data-testid="gym-machine-unit-${other}"]`).click();
      await rigSettled([15, other], 'unit back');
      await page.locator('[data-testid="metric-modal-done"]').click();
      // 馆档案里就地改（立刻生效）：加片一共几块、存的形式的单位；存之前的单位确认页上也列着形式
      await page.locator('[data-testid="gym-button"]').click();
      await page.locator('[data-testid="gym-edit-0"]').click();
      const gform = page.locator('[data-testid="gym-profile-form"]');
      await gform.locator('[data-testid="gym-rig-edit"]').first().click();
      await gform.locator('[data-testid="gym-addon-count"] button').nth(2).click();
      await page.waitForTimeout(150);
      if ((await stored())?.n !== 3) throw new Error(`gym form add-on count: ${JSON.stringify(await stored())}`);
      await gform.locator('[data-testid="gym-rig-unit"] button').nth(u0 === 'kg' ? 0 : 1).click();
      await page.waitForTimeout(150);
      if ((await rigNow()).u !== u0) throw new Error(`gym form rig unit: ${JSON.stringify(await rigNow())}`);
      await page.locator('[data-testid="gym-profile-save"]').click();
      const rv = page.locator('[data-testid="gym-profile-review"]');
      if (!(await rv.locator('[data-testid="gym-rig-edit"]').count())) throw new Error('unit review should list the saved stack formats');
      await page.locator('[data-testid="gym-review-confirm"]').click();
      await rv.waitFor({ state: 'detached', timeout: 3_000 });
      await backAndDiscard(page);
      return `${t0} ⇄ ${t1} · presets fill the selected row · gymRigs / gymRigPick stored · add-on plates hung from the hero · unit round trip keeps step 15 · stack format edited in the gym form`;
    });

    // 防误结束拆场的另一半：「继续这场」把刚结束的那场接回工作台 —— 同一条记录、finishedAt 清掉
    await s('resume-recent-workout', async () => {
      await toDashboard();
      const done = ((await remoteSnap())?.workouts || []).filter(w => w.finishedAt);
      done.sort((a, b) => new Date(b.finishedAt) - new Date(a.finishedAt));
      const resumeId = done[0]?.id;
      if (!resumeId) throw new Error('fixture drift: no finished workout to resume');

      // 误结束之后又新开了一场（上架审查 C05）：开一场、加个动作、做一组，按返回留在工作台上。
      // 接线（读哪份工作台、先换工作台再删、墓碑）下层测不到，吸收规则本身在 logic-check
      await page.getByRole('button', { name: /开始训练|Start Workout/ }).click();
      await pickStartGym(page);
      await page.locator('[data-testid="open-picker-sheet"]').click();
      const sheet = page.locator('[data-testid="picker-sheet"]');
      await sheet.locator('input[type="text"]').fill('杠铃平板卧推');
      await sheet.locator('[data-testid="picker-sheet-exercise"]').first().click();
      await page.locator('[data-testid="picker-sheet-close"]').click();
      const wIn = page.locator('[data-testid="ledger-field-weight"] input').first();
      await wIn.click();
      await page.waitForTimeout(80); // 全选放在下一帧
      await page.keyboard.type('50');
      await page.keyboard.press('Enter');
      await page.locator('.ledger-row').first().locator('.set-num').click();
      let liveW = null;
      await until(async () => {
        liveW = ((await remoteSnap())?.workouts || []).find(x => !x.finishedAt && x.id !== resumeId && x.exercises?.some(e => e.sets?.some(st => !st.ghost)));
        return !!liveW;
      }, 'the new workout with a done set to reach the db');
      await page.getByLabel(/^返回$|^Back$/).first().click();
      await page.locator('nav').first().waitFor({ state: 'visible', timeout: 3_000 });
      await toDashboard();

      const rcard = page.locator(`[data-testid="timeline-session-${resumeId}"]`);
      await rcard.waitFor({ state: 'visible', timeout: 5_000 });
      await longPress(page, rcard);
      const rmenu = page.locator('[data-testid="timeline-session-menu"]');
      await rmenu.waitFor({ state: 'visible', timeout: 3_000 });
      await page.waitForTimeout(400);
      const resumeItem = rmenu.locator('[data-testid="timeline-resume"]');
      if (!(await resumeItem.isVisible().catch(() => false))) throw new Error('「继续这场」missing from the menu of a workout finished minutes ago');
      await resumeItem.click();
      await page.locator('[data-testid="ledger-field-weight"]').first().waitFor({ state: 'visible', timeout: 5_000 });
      const w = ((await remoteSnap())?.workouts || []).find(x => x.id === resumeId);
      if (!w) throw new Error(`resumed workout ${resumeId} vanished from the snapshot`);
      if (w.finishedAt) throw new Error(`finishedAt not cleared on resume: ${w.finishedAt}`);
      // 新开那场并进来了：不问、两场的动作卡都在训练页上，库里只剩接回的这场，新开那场写了墓碑
      if (await page.locator('[role="dialog"]').isVisible().catch(() => false)) throw new Error('resuming over a workout in progress asked for confirmation');
      const cardKey = (s, e) => (e.altGroup && s.exercises.filter(x => x.altGroup === e.altGroup).length > 1 ? `g:${e.altGroup}` : e.id);
      const liveEx = liveW.exercises.map(e => e.id);
      if (!liveEx.every(id => w.exercises.some(e => e.id === id))) throw new Error('the workout in progress was not merged into the resumed one');
      for (const e of [w.exercises[0], liveW.exercises[0]]) {
        if (!(await page.locator(`[data-card-key="${cardKey(w, e)}"]`).count())) throw new Error(`card ${e.id} missing from the workbench after resume`);
      }
      const snapAfter = (await remoteSnap())?.workouts || [];
      if (snapAfter.some(x => x.id === liveW.id)) throw new Error('the merged-in workout is still in the db as its own session');
      const tombs = (await page.evaluate(() => JSON.parse(localStorage.getItem(lsKey('fitlog_tombstones')) || 'null')))?.workouts ?? [];
      if (!tombs.includes(liveW.id)) throw new Error('the merged-in workout got no tombstone');
      // 接回来之后的改动照常落盘：结束写库时挂的落盘闸（C94）换过别的场就放开了，同一 id 回到工作台不能还拦着
      await page.locator('.ledger-row').first().locator('[data-testid="ledger-field-reps"] input').fill('9');
      await until(
        async () => ((await remoteSnap())?.workouts || []).find(x => x.id === resumeId)?.exercises?.[0]?.sets?.[0]?.reps === 9,
        'an edit after resuming to reach the db',
      );
      return `resumed ${resumeId}, finishedAt cleared, workout in progress ${liveW.id} merged in, edits persist`;
    });
  } finally {
    await context.close();
  }
  return plan;
}

const T0 = Date.now();
const run = async () => {
  console.log(`\n== e2e against ${BASE} ==\n`);
  describeSelection([MAIN_PLAN, SEEDED_PLAN, BACKUP_PLAN], ONLY);

  // E2E_CHROMIUM：本机装的 Playwright 浏览器版本和 node_modules 里的对不上时，指向已有的那份可执行文件
  const browser = await chromium.launch({ headless: true, executablePath: process.env.E2E_CHROMIUM || undefined });
  /** 逃逸到真实后端的请求（应当恒为空） */
  const escapedRemoteCalls = [];
  // 先让 dev server 把整张模块图转译一遍：刚重启时五个 context 同时冷启动，首页 10 s 都画不出来（实测踩过）。
  // 这一下不连后端：所有非本机请求直接拒掉
  {
    const warm = await browser.newContext();
    await warm.route(url => !url.href.startsWith(BASE), route => route.abort());
    const p = await warm.newPage();
    await p.goto(BASE, { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('header', { timeout: 60_000 });
    await warm.close();
  }
  const suites = [
    () => mainFlow(browser, escapedRemoteCalls),
    ...SEEDED_SHARDS.map((names, i) => () => runSeededShard(browser, escapedRemoteCalls, names, i)),
    () => runBackup(browser, BACKUP_PLAN),
  ];
  // 各套各开各的 context、互不相干：并行跑。一套失败不拦别的套，收尾一起报
  const settled = process.env.E2E_SERIAL
    ? await suites.reduce(async (acc, f) => [...(await acc), await f().then(v => ({ status: 'fulfilled', value: v }), e => ({ status: 'rejected', reason: e }))], Promise.resolve([]))
    : await Promise.allSettled(suites.map(f => f()));
  const backup = settled.at(-1).status === 'fulfilled' ? settled.at(-1).value : { results: [], pageErrors: [], failed: true, timings: [] };
  report.backup = backup.results;
  if (backup.failed) report.steps.push({ name: 'backup', status: 'fail', detail: backup.results.find(r => r.status === 'fail')?.detail });
  for (const e of backup.pageErrors) report.pageErrors.push(`[backup] ${e}`);
  for (const r of settled) if (r.status === 'rejected' && !report.steps.some(x => x.status === 'fail')) report.steps.push({ name: 'crash', status: 'fail', detail: String(r.reason?.stack || r.reason) });

  // 数据隔离断言：e2e 全程不得有任何请求真的打到后端
  if (MAIN_PLAN.run.has('no-real-backend-calls')) {
    const entry = logStep('no-real-backend-calls', escapedRemoteCalls.length ? 'fail' : 'pass',
      escapedRemoteCalls.length ? `有 ${escapedRemoteCalls.length} 个请求逃逸到真实后端: ${escapedRemoteCalls.slice(0, 5).join(', ')}` : 'all backend traffic mocked');
    entry.ms = 0;
  }

  report.escapedRemoteCalls = escapedRemoteCalls;
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();

  const failed = report.steps.filter(s => s.status === 'fail');
  const bPass = backup.results.filter(r => r.status === 'pass').length;
  console.log(`\n== summary: ${report.steps.length - failed.length}/${report.steps.length} passed · backup ${bPass}/${backup.results.length} ==`);
  for (const f of failed) console.log(`   ✗ ${f.name} — ${f.detail}`);
  console.log(`   console.error count: ${report.consoleErrors.length}`);
  console.log(`   page errors: ${report.pageErrors.length}`);
  console.log(`   wall clock: ${((Date.now() - T0) / 1000).toFixed(1)}s`);
  if (UNTIL_TIMEOUTS.length) console.log(`   条件等待超时 ${UNTIL_TIMEOUTS.length} 次（白等了）：${UNTIL_TIMEOUTS.join(' | ')}`);
  printSlowest('主流程', timings.get(MAIN_PLAN));
  printSlowest('带夹具', timings.get(SEEDED_PLAN));
  printSlowest('备份', backup.timings);
  if (failed.length || report.consoleErrors.length || report.pageErrors.length) process.exit(1);
};

run().catch(err => {
  console.error('e2e crashed:', err);
  fs.writeFileSync(path.join(OUT, 'crash.txt'), String(err.stack || err));
  process.exit(1);
});
