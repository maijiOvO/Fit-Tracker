#!/usr/bin/env node
/**
 * 散在各处的纯逻辑：装载取整、纪录、目标、日期、动作库与身份、计划、一场训练的起止、撤销。不起浏览器，只跑函数。
 * 主题在 check/logic/ 下，每个文件一个；骨架在 check/harness.mjs。
 *
 * 用法：node scripts/logic-check.mjs [主题…]，不给主题就全跑
 */
import { runTopics } from './check/harness.mjs';

await runTopics('logic');
