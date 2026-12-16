import React, { useState, useMemo } from 'react';
import { ActivityHeatmap, HeatmapDay } from './ActivityHeatmap';
import { Camera, ChevronRight, Activity } from 'lucide-react';
import { PrefsSheet } from './PrefsSheet';
import { BackupGlance } from './data/DataSafetySection';
import type { SyncStatus } from '../hooks/useFitlogSync';
import type { SaveHow } from '../../services/fitlogSaveFile';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { Language } from '../../types';
import { hasWorkSets } from '../utils/workbench';
import { unitText } from '../utils/format';
import { useDoneWorkouts, useLiftSummaries } from '../hooks/useLiftSummaries';
import { localYmd } from '../utils/dateUtils';
import { Modal } from './Modal';
import { BodySection } from './body/BodySection';
import type { BodyDetailKey } from './body/BodyDetailSheet';

type HeatmapValue = HeatmapDay;

interface ProfileTabProps {
  avatarUrl: string | undefined;
  lang: Language;
  heatmapData: HeatmapValue[];
  /** 点活跃度里有训练的格子：回首页按时间定位到那一天 */
  onPickDay: (ymd: string) => void;
  onAvatarUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  /** 移除头像（带确认）；只在有头像时出现 */
  onAvatarRemove: () => void;
  /** 身体数据：点开一项的详情 / 记第一条体重 / 一次记几项（add＝新建指标） */
  onOpenBody: (detail: BodyDetailKey) => void;
  onLogWeight: () => void;
  onLogBody: (mode: 'log' | 'add') => void;
  setShowResetAccountModal: (show: boolean) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  /** 开发模式隔离开关，仅开发机可见 */
  devMode?: boolean;
  onToggleDevMode?: () => void;
  onToggleLanguage: () => void;
  /** 首选项「数据」组 */
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  /** 推送这一头：有改动没推 / 推送失败 / 都推上去了 */
  pushState?: 'synced' | 'pending' | 'failed';
  /** 导出 / 导入在忙（自己的状态，不借同步的） */
  dataBusy?: boolean;
  onSync?: () => void;
  onExportData: (how: SaveHow) => void;
  onImportData: () => void;
  /** 首选项「动作库与标签 ›」：打开只管动作库的弹层（整理态） */
  onOpenLibrary: () => void;
  /** 首选项「馆 ›」：App 打开馆档案的管理态 */
  onOpenGyms: () => void;
}

export const ProfileTab: React.FC<ProfileTabProps> = ({
  avatarUrl,
  lang,
  heatmapData,
  onPickDay,
  onAvatarUpload,
  onAvatarRemove,
  onOpenBody,
  onLogWeight,
  onLogBody,
  setShowResetAccountModal,
  fileInputRef,
  devMode,
  onToggleDevMode,
  onToggleLanguage,
  syncStatus,
  lastSyncedAt,
  pushState,
  dataBusy,
  onSync,
  onExportData,
  onImportData,
  onOpenLibrary,
  onOpenGyms,
}) => {
  const isCn = lang === Language.CN;
  // 单机只有一个人：名字随语言（存的 username 只是占位）
  const myName = isCn ? '我' : 'Me';
  const { unit, appPrefs } = useUserSettingsContext();
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [avatarMenu, setAvatarMenu] = useState(false);

  // 「杠铃片」阶段二：热力图镁粉点，口径和「按动作」同一个钩子
  const { workouts: doneWorkouts } = useDoneWorkouts();
  const lifts = useLiftSummaries(doneWorkouts);
  const prDays = useMemo(() => {
    const out = new Set<string>();
    for (const l of lifts) for (const s of l.sessions) if (s.records.length) out.add(localYmd(new Date(s.date)));
    return out;
  }, [lifts]);

  return (
    <div className="space-y-6 anim-tab-enter">
      {/* 身份只是页头，一行就够；累计训练跟它同行，不再单占一张卡 */}
      <div className="flex items-center gap-4">
        {/* 没头像：点了直接选图；有头像：先问换一张还是移除 */}
        <div className="relative flex-shrink-0 cursor-pointer" onClick={() => (avatarUrl ? setAvatarMenu(true) : fileInputRef.current?.click())} data-testid="avatar-button">
          <input type="file" ref={fileInputRef} onChange={onAvatarUpload} className="hidden" accept="image/*" />
          <div className="w-14 h-14 bg-accent rounded-full flex items-center justify-center overflow-hidden">
            {avatarUrl ? (
              <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
            ) : (
              <span className="text-data-md font-display text-on-accent">
                {myName.charAt(0).toUpperCase()}
              </span>
            )}
          </div>
          <div className="absolute -bottom-0.5 -right-0.5 bg-card text-secondary p-1 rounded-full ring-2 ring-base">
            <Camera size={10} />
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="font-display text-display-sm text-primary truncate">{myName}</h2>
        </div>
        <div className="flex-shrink-0 text-right">
          {/* 空场和只做了热身的场不算一次训练（规则 13） */}
          <div className="font-mono text-data-md text-primary tabular-nums">{doneWorkouts.filter(hasWorkSets).length}</div>
          <div className="text-micro text-tertiary">{lang === Language.CN ? '累计训练' : 'Workouts'}</div>
        </div>
      </div>

      {/* Training Heatmap */}
      <div className="w-full bg-card border border-divider rounded-card p-5">
        {/* 「近3个月」那个角标去掉了：范围随展开/收起变化，写死会说谎；
            实际范围由热力图自己的摘要行报（§3：中文不 uppercase、不加字距）。 */}
        <div className="flex items-center gap-2 mb-3 px-1">
          <Activity size={13} className="text-accent" strokeWidth={1.75} />
          <h3 className="text-label font-medium text-secondary">
            {lang === Language.CN ? '训练活跃度' : 'Activity'}
          </h3>
        </div>
        
        <ActivityHeatmap
          days={heatmapData}
          lang={lang}
          prDays={prDays}
          onPickDay={day => onPickDay(day.date)}
        />
      </div>

      <BodySection onOpen={onOpenBody} onLogWeight={onLogWeight} onLog={onLogBody} />

      <Modal isOpen={avatarMenu} onClose={() => setAvatarMenu(false)} title={lang === Language.CN ? '头像' : 'Avatar'} size="sm">
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="ui-btn-secondary w-full py-3"
            data-testid="avatar-change"
            onClick={() => {
              setAvatarMenu(false);
              fileInputRef.current?.click();
            }}
          >
            {lang === Language.CN ? '换一张' : 'Choose another'}
          </button>
          <button
            type="button"
            className="ui-btn-secondary w-full py-3"
            data-testid="avatar-remove"
            onClick={() => {
              setAvatarMenu(false);
              onAvatarRemove();
            }}
          >
            {lang === Language.CN ? '移除头像' : 'Remove avatar'}
          </button>
        </div>
      </Modal>

      {/* 备份状态留在一级页面上：数据在哪、上次备份是什么时候，一眼能看到（docs/positioning.md） */}
      <BackupGlance />

      {/* 首选项入口（原设置卡搬进了弹层）。右侧是当前值摘要，是状态不是说明 */}
      <div className="ui-card">
        <button
          type="button"
          onClick={() => setPrefsOpen(true)}
          className="w-full p-4 flex justify-between items-center gap-3 rounded-card active:bg-card-hover transition-colors duration-tap ease-paper"
          data-testid="prefs-entry"
        >
          <span className="font-bold text-primary whitespace-nowrap">{isCn ? '首选项' : 'Preferences'}</span>
          <span className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-secondary">
            <span className="truncate">
              {`±${appPrefs.weightStep} ${unitText(unit)} · ${isCn ? '递减' : 'drop'} −${appPrefs.dropStep} · ${isCn ? '中文' : 'English'}`}
            </span>
            <ChevronRight size={18} className="text-tertiary flex-shrink-0" />
          </span>
        </button>
      </div>

      <PrefsSheet
        open={prefsOpen}
        onClose={() => setPrefsOpen(false)}
        syncStatus={syncStatus}
        lastSyncedAt={lastSyncedAt}
        pushState={pushState}
        dataBusy={dataBusy}
        onSync={onSync}
        onExportData={onExportData}
        onImportData={onImportData}
        onOpenLibrary={() => {
          setPrefsOpen(false);
          onOpenLibrary();
        }}
        onOpenGyms={onOpenGyms}
        onToggleLanguage={onToggleLanguage}
        onResetAccount={() => setShowResetAccountModal(true)}
        devMode={devMode}
        onToggleDevMode={onToggleDevMode}
      />
    </div>
  );
};

export default ProfileTab;
