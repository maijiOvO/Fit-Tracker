/** 同步状态长什么样：顶栏的键和首选项「同步」那一行读同一份 */
import { AlertCircle, Check, RefreshCw, type LucideIcon } from 'lucide-react';
import type { SyncState } from '../../services/fitlogRemoteSync';
import type { SyncStatus } from '../hooks/useFitlogSync';

interface SyncView {
  Icon: LucideIcon;
  spin?: boolean;
  tone: string;
  cn: string;
  en: string;
}

export function syncView(status: SyncStatus, push: SyncState): SyncView {
  if (status === 'syncing') return { Icon: RefreshCw, spin: true, tone: 'text-accent', cn: '同步中', en: 'Syncing' };
  // 手动点的同步没成：用户在等结果，要显眼
  if (status === 'error') return { Icon: AlertCircle, tone: 'text-danger', cn: '同步失败 · 只在本机', en: 'Sync failed · on this device only' };
  // 后台推送没推上去、还没推：改动在本机是安全的，用中性色（审查 E1），但不能打绿勾
  if (push === 'failed') return { Icon: RefreshCw, tone: 'text-tertiary', cn: '没推上去 · 只在本机', en: 'Not uploaded · on this device only' };
  if (push === 'pending') return { Icon: RefreshCw, tone: 'text-tertiary', cn: '待同步', en: 'Pending' };
  return { Icon: Check, tone: 'text-success', cn: '已同步', en: 'Synced' };
}
