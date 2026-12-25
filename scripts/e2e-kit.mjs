/**
 * e2e 共用的助手（e2e-smoke.mjs / e2e-backup.mjs）：开 context（白名单 + mock 远端）、等条件、开练、加动作、读库、卸载。
 * 只放两处以上用到的；某条用例自己的步骤留在用例里。
 */

export const BASE = (process.env.E2E_BASE || 'http://localhost:3000').replace(/\/$/, '');
const ORIGIN = new URL(BASE).origin;

// ───────────────────────── 等 ─────────────────────────

/** 超时过的条件等待（有些调用点 catch 掉、交给后面的断言报错）：收尾时列出来，白等的地方一眼可见 */
export const UNTIL_TIMEOUTS = [];
/**
 * 轮询到 fn() 为真，超时抛错。只用来等「终将成立的正向条件」（PUT 落地、存储写完、元素出现），等完照样断言 ——
 * 条件不成立就超时报错，不会变成永远绿。「不该发生」的断言不能这么等（一进来就成立），那种要等它的起因先发生。
 */
export async function until(fn, what, timeout = 5_000, interval = 40) {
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
export const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));

// ───────────────────────── context 与网络 ─────────────────────────

/**
 * 开一个 context。网络是白名单：被测页面自己的地址、data: / blob: 放行，同步接口接到 remote 上，
 * 其余一律拦掉并记进 escaped（no-real-backend-calls 判它）。App 配成连哪个后端都一样，所以不用猜它的地址。
 *
 * remote：同步接口怎么回，不传＝连不上（离线）。
 *   { snapshot, failGets, failPuts } 可以中途改；gets / puts / putAttempts 记次数（putAttempts 连被拒的也算）。snapshot 空着 GET 回 404。
 */
export async function openContext(browser, { escaped, remote, ...options }) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', ...options });
  // Playwright 按注册顺序倒着匹配：兜底必须最先注册
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    escaped.push(`${route.request().method()} ${url.href}`);
    return route.abort();
  });
  await context.route(/\/api\/fitlog\/state/, route => {
    const req = route.request();
    if (!remote) return route.abort();
    if (req.method() === 'GET') {
      remote.gets++;
      if (remote.failGets) return route.abort();
      if (!remote.snapshot) return route.fulfill({ status: 404, body: 'not found' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(remote.snapshot) });
    }
    if (req.method() === 'PUT') {
      remote.putAttempts++;
      if (remote.failPuts) return route.abort();
      remote.puts++;
      try {
        remote.snapshot = JSON.parse(req.postData() || '{}');
      } catch {}
      return route.fulfill({ status: 200, body: 'ok' });
    }
    return route.fallback();
  });
  return context;
}

export const mockRemote = (snapshot = null) => ({ snapshot, failPuts: false, failGets: false, gets: 0, puts: 0, putAttempts: 0 });

const IGNORED_CONSOLE = ['SW registration failed', 'Failed to load resource', 'ERR_CONNECTION_TIMED_OUT', 'ERR_NAME_NOT_RESOLVED'];
/** console.error 和没接住的异常记进 report。expected：故意制造的报错（Set，用例可以中途加减） */
export function watchErrors(page, report, tag, expected = new Set()) {
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if ([...IGNORED_CONSOLE, ...expected].some(s => text.includes(s))) return;
    report.consoleErrors.push(`${tag} ${text}`);
    console.log(`${tag}    [console.error] ${text}`);
  });
  page.on('pageerror', err => {
    report.pageErrors.push(`${tag} ${err}`);
    console.log(`${tag}    [pageerror] ${err}`);
  });
}

// ───────────────────────── 训练页 ─────────────────────────

/**
 * 开练先选馆：点了开练的那一下之后，弹「这场在哪个馆练」就选第一个；一个馆都没有时直接是「新的馆」表单，
 * 起个名存好（就在这个馆开）。没弹（接回进行中的那场之类）就什么都不做。等到选馆弹层关掉、新建页出来才返回。
 */
export async function pickStartGym(page, name = 'E2E Gym') {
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

/** 首页点「开始训练」、选好馆，停在训练页 */
export async function startWorkout(page) {
  await page.getByRole('button', { name: /开始训练|Start workout/i }).first().click();
  await pickStartGym(page);
}

/** 关掉选动作弹层。滑出期间整层有透明挡板（C35），底层的鼠标手势要等它拆掉 */
export async function closePicker(page) {
  await page.locator('[data-testid="picker-sheet-close"]').click();
  await page.locator('[data-testid="picker-settle"]').waitFor({ state: 'detached', timeout: 3_000 });
}

/** 训练页打开选动作弹层、搜 search、点第一行、关掉。row：行上要有的字，默认就是搜的那串；动作可能改过名的传 '' */
export async function addExercise(page, search, row = search) {
  await page.locator('[data-testid="open-picker-sheet"]').click();
  const sheet = page.locator('[data-testid="picker-sheet"]');
  await sheet.locator('input[type="text"]').fill(search);
  await sheet.locator('[data-testid="picker-sheet-exercise"]', { hasText: row }).first().click();
  await closePicker(page);
}

/** 点进组行的一格、打字、回车。点进去的全选放在下一帧（inputKeys.selectOnFocus）：等那一帧过了再打，不然打到一半又被全选 */
export async function typeInCell(page, input, text) {
  await input.click();
  await settle(page);
  await page.keyboard.type(String(text));
  await page.keyboard.press('Enter');
}

// ───────────────────────── 本机库 ─────────────────────────

/** 直接读 App 正在用的那个库：给 id 是一行（没有就 null），不给是整张表 */
export const readDb = (page, table, id) =>
  page.evaluate(
    ([table, id]) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open(window.__fitlog.env().db);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const store = req.result.transaction(table).objectStore(table);
          const r = id === undefined ? store.getAll() : store.get(id);
          r.onsuccess = () => { resolve(r.result ?? null); req.result.close(); };
          r.onerror = () => reject(r.error);
        };
      }),
    [table, id],
  );

/** 只删库、localStorage 留着：系统清掉了 WebView 的库 */
export const dropDatabases = page =>
  page.evaluate(async () => {
    const dbs = (await indexedDB.databases?.()) ?? [];
    await Promise.all(dbs.map(d => new Promise(r => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = r; })));
  });

/** 照卸载来：App 自己的数据全没了，公共目录里的备份文件（mock 文件夹）还在 */
export async function simulateUninstall(page) {
  await page.evaluate(() => {
    const keep = ['fitlog_mock_folder', 'fitlog_mock_folder_fs'].map(k => [k, localStorage.getItem(k)]);
    localStorage.clear();
    for (const [k, v] of keep) localStorage.setItem(k, v);
  });
  await dropDatabases(page);
}
