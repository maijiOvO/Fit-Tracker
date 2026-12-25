# 文档索引

- [`positioning.md`](positioning.md) —— 产品定位：给谁、刻意是什么 / 不是什么、竞品留下的空白（fitlog 已在做的四件事）。做新功能前先对一遍。
- [`design-plates.md`](design-plates.md) —— 「杠铃片」视觉规格：色彩令牌、字体、器材画法、馆档案与就近取整、换馆重量。视觉的唯一事实来源。
- [`design-ink-and-paper.md`](design-ink-and-paper.md) —— 交互与动效规格：动效令牌、触觉、WebView 工程约束、长按 / 横拖 / 撤销等操作层手势、纪录判定。代码注释里的 §x.y 指它。
- [`design-backup.md`](design-backup.md) —— 数据安全：自动备份、重装恢复、CSV 导出、Strong / Hevy 导入。
- [`release-signing.md`](release-signing.md) —— 正式签名包与发版清单（少做、易错，每次照着走）。
- [`manual-check.md`](manual-check.md) —— 真机手测清单：脚本判断不了的手感、观感、动画。
- [`gray-screen.md`](gray-screen.md) —— 锁屏回来全灰 / 点不动：当场怎么取证、诊断日志怎么判读。
- [`../scripts/diff/README.md`](../scripts/diff/README.md) —— 重构期「行为不变」对照：产物 diff、纯函数对照、字符集、界面对照；日常不用，大改时比主仓与分支。
- [`competitors/`](competitors/README.md) —— 6 款竞品的实测报告、记录开销计分标准与汇总对比。
- [`demos/`](demos/) —— 交互示意 HTML，代码注释里引用的那几份。
- [`screenshots/`](screenshots/) —— README 用的截图清单。
- [`dev_notes_during_gym.txt`](dev_notes_during_gym.txt) —— 健身房热修日志：按日期记流水，是「文档只写现状」的例外；由 gym-hotfix 技能在每次热修后追加。
- [`audit-2026-12-08.md`](audit-2026-12-08.md) —— 上架前功能审查报告（solo 发行版，中英文）：按 P1–P3 列出的发现、复现步骤、核验结论和改法方向；也是「文档只写现状」的例外，修到相关条目时对照它。

代码注释里的「审查 Xnn」编号出自已删除的审查文档，原文用 `git show 5efbb9d^:docs/archive/audit-2026-10-06.md` 查（同目录还有 `audit-2026-10-06-details.md`、`audit-2026-10-11-interaction-cost.md`）。
