/**
 * 首选项里旧写法的纠正，依次跑：「健身房器材」→ 龙门架（cableTagMigration）、热身细分 → 热身用途（warmRegionMigration）。
 * 本机启动时、远端和备份落到本机前都走这里。没有要改的返回同一个对象（调用方用 `!==` 判断要不要写回）。
 */
import { migrateCableTags } from './cableTagMigration';
import { migrateWarmRegions } from './warmRegionMigration';

export const migratePrefs = <P extends Parameters<typeof migrateCableTags>[0] & Parameters<typeof migrateWarmRegions>[0]>(p: P): P =>
  migrateWarmRegions(migrateCableTags(p));
