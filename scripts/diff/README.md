# scripts/diff —— 重构期「行为不变」对照（不进 `check` / `e2e`，日常不用）

A、B 是两棵树（主仓 vs 工作树），先在同一提交上跑一遍必须零差异，再比重构前后；两棵树的 `.env.local` 要一样（VITE_* 会烙进产物），产物落 `test-artifacts/diff/`（已 gitignore）。
- `node scripts/diff/build-diff.mjs <A> <B>`：各 `vite build --minify false`，去哈希后逐文件比产物。自检：把 `src/constants/index.ts` 的 `KG_TO_LBS` 改一位小数 → 红。
- `node scripts/diff/net-diff.mjs`：把 build-diff 落下的差异行跨 chunk 抵消，只列净删 / 净增；不判红绿，是 build-diff 红了之后看「到底改了什么」的放大镜。
- `node scripts/diff/pure-diff.mjs <A> <B> [--seed N] [--per 8]`：esbuild 把不碰 DOM / 原生的 utils / services / hook 打成包（联网版、单机版各一份），固定种子夹具做随机喂参数 + 定向探针，比返回值、被改动的入参、localStorage 和内存 IndexedDB 终态。几秒跑完，差异 0 且没有失效探针才退出 0。
  - 「失效的定向探针」：任一边要了没有导出的函数、两边都抛错，或探针里 `need('说明', 条件)` 说该有内容的结果在 A 上是空的 —— 等于没比，先改探针再看结果。探针点名的函数被删 / 改名 / 收回模块内部时，换成走得到同一段逻辑、两边都有的入口；真没这个功能了就删掉那条；只是改名用 `'新名' in M.模块` 挑。没被点名的导出删了只列进「B 里不再有的导出」，不拦。输入形状喂错时产品多半不抛错、只回空结果，新加探针时给关键的几样写上 `need`。
  - 「每次都抛错、也没有定向探针碰过」的函数没比到，要动它先补一条。新增纯逻辑模块要登记进脚本开头的 `MODULES`；新形参名在 `POOLS` 里配真实形状的值（日期串喂成别的字会让热力图停不下来）。
  - 自检：B 用一份拷贝，逐个改坏，都要退出 1 —— `KG_TO_LBS` 改一位小数；`fitlogRemote.mergeByIdPreferNewer` 不比时间直接取远端；`workbench.altTurns` 的轮换起点错一位；`flatRows` 改名（要报失效探针）；`toGhostSets` 不看 `signed` 就带上正负号；`sessionMerge.canMergeInto` 不拦不同馆；`fitlogAutoBackup.selectBackupsToDelete` 的 14 天窗口改成 1 天；`fitlogRemote.weightUpdatedMs` 不看 `updatedAt`；`workbench.applySetUpdate` 里 `carryWeight` 直接 return；`useLoadRounder` 不传 `oneSide`；`services/db.ts` 的库名写死。
- `node scripts/diff/charset-diff.mjs <A> <B>`：按 `scripts/charset.mjs`（底座 + 固定清单 + 扫描源码）比两棵树的正文字体字符集，A 有 B 没有的字就是会从字体子集里消失的字；没有清单的旧树按底座 + 扫描算。只比字，规则或字体清单本身改了看 `public/fonts/.charset-hash`。自检：从 B 的清单和源码里都删掉「味」→ 红；只删源码里的 → 绿。
- `node scripts/diff/ui-diff.mjs http://localhost:3000 http://localhost:3200`：Playwright 同一套操作走两个 dev server（远端全 mock，不碰 NAS），比页面文本 / DOM 结构 / localStorage / 快照。自检：改一处 `data-testid` 或文案 → 红。
  改样式时加 `--styles 1`：同一元素的计算样式也比，深色再跑一次 `--scheme dark`。弹窗里的样子不在这 21 步里，要另外看。
- 两个 dev server（PowerShell）：主仓 `npm --prefix <主仓路径> run dev`（3000，即 `.claude/launch.json` 的 fitlog-dev）；工作树里 `npm run dev -- --port 3200`（fitlog-dev-alt）。3100 是开发库（fitlog-devdb）的，不拿来跑对照。
- 比不了的：手势 / 拖动手感、动画、Service Worker 缓存、真机字体渲染 —— 这些照 `docs/manual-check.md` 人看。
