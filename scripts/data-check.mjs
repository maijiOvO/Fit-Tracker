#!/usr/bin/env node
/**
 * 数据安全的规则（docs/design-backup.md）：自动备份、恢复与合并、重置、CSV 导入导出、落盘与同步。
 * 浏览器才有的 IndexedDB 和 Capacitor 换成假的；要真页面才走得通的（卸载后从文件夹恢复等）在 e2e-backup.mjs。
 * 主题在 check/data/ 下，每个文件一个；骨架在 check/harness.mjs。
 *
 * 用法：node scripts/data-check.mjs [主题…]，不给主题就全跑
 */
import { runTopics } from './check/harness.mjs';

await runTopics('data');
