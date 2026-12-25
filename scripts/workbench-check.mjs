#!/usr/bin/env node
/**
 * 训练页工作台的逻辑：指针、改值和递减档、动作组合（src/utils/workbench.ts 和它用到的几个模块）。
 * e2e 只走点组号和改数，其余边界在这里。
 * 主题在 check/workbench/ 下，每个文件一个；骨架在 check/harness.mjs。
 *
 * 用法：node scripts/workbench-check.mjs [主题…]，不给主题就全跑
 */
import { runTopics } from './check/harness.mjs';

await runTopics('workbench');
