/**
 * 首选项弹层（审查 2026-10-06 第一节第 3 点；demo 是 docs/demos/prefs-sheet.html，2026-10-26 用户拍板第二版结构）。
 *
 * 入口是「我的」页底部一行「首选项 ›」。外壳照 ExercisePickerSheet：整页高、顶部 22px 圆角、抓手、标题、右上 ×，
 * 整张弹层可下拉关闭（hooks/useSheetSwipeClose，和 Modal 的底部弹层同一份）。
 *
 * 分五组：单位与记录 / 手感 / 外观与地区 / 数据 / 账户（只有能切数据环境时才有），按「这一项管什么」分。行的积木在 prefsRows.tsx。
 * 自动备份 / 导出 / 导入是弹层里的二级页（标题栏左侧返回，安卓返回键先回主页）。
 * 跟数据走的（单位、步长、递减、有氧默认、距离单位、语言、周起始日）记进 appPrefs（打时间戳 + 推送）；
 * 跟设备走的（外观、动效、振动、滑动手感、删组撤销）各自存在本机。
 * 界面里不写说明文字（单人自用），导入的后果说明和导入前副本那行是状态，保留。
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, Moon, RefreshCw, Smartphone, Sun, X, AlertCircle } from 'lucide-react';
import { Language } from '../../types';
import { translations } from '../../translations';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useTheme, ThemePreference, AccentPreference } from '../hooks/useTheme';
import { useMotionPreference, MotionPreference } from '../hooks/useMotionPreference';
import { hapticsEnabled, setHapticsEnabled, haptic, H } from '../utils/haptics';
import { scrubAccel, scrubFeel, setScrubAccel, setScrubFeel, ScrubFeel } from '../utils/scrubFeel';
import { clearTapLog, isLostTap, readTapLog, type TapRec } from '../utils/tap';
import { LONGPRESS_TOTAL_MS } from '../hooks/useLongPress';
import { WEIGHT_STEP_OPTIONS, DROP_STEP_OPTIONS } from '../../services/appPrefs';
import { useRollbackImport } from '../hooks/useImportData';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { recordedNames } from '../utils/metricDefaults';
import { readRollback, type RollbackInfo } from '../../services/fitlogBackup';
import type { SaveHow } from '../../services/fitlogSaveFile';
import { localYmd } from '../utils/dateUtils';
import type { SyncStatus } from '../hooks/useFitlogSync';
import { isRemoteConfigured } from '../../services/fitlogRemote';
import { isSolo } from '../../services/appEnv';
import { useGymSwitch } from '../hooks/useGymSwitch';
import { BackupPage, BackupRow, ExportPage, ImportPage } from './data/DataSafetySection';
import { Go, Group, Line, Seg, Stack, Toggle, type Opt } from './prefsRows';
import { useBackClose } from '../hooks/useBackClose';
import { useScrollLock } from '../hooks/useScrollLock';
import { useSheetSwipeClose } from '../hooks/useSheetSwipeClose';
import { plural, unitText } from '../utils/format';
import { copyDiagLog, exportDiagLog, hasDiagLog } from '../../services/fitlogDiag';
import { saveOutcomeText } from './data/flash';
import { useUiOverlay } from '../contexts/UiOverlayContext';

interface PrefsSheetProps {
  open: boolean;
  onClose: () => void;
  syncStatus: SyncStatus;
  pushState?: 'synced' | 'pending' | 'failed';
  dataBusy?: boolean;
  /** 本次启动里上一次完整同步成功的时刻 */
  lastSyncedAt: number | null;
  /** 没配远端 / 正在同步时为 undefined */
  onSync?: () => void;
  onExportData: (how: SaveHow) => void;
  onImportData: () => void;
  onOpenLibrary: () => void;
  /** 首选项「馆 ›」：打开馆档案的管理态（不选馆、不开练） */
  onOpenGyms: () => void;
  /** 切语言走 App 的 handleToggleLanguage：它顺手把选中的纪录项目换成另一语言的名字 */
  onToggleLanguage: () => void;
  onResetAccount: () => void;
  devMode?: boolean;
  /** 仅未锁定的构建传（手机 APK / release 包永远不渲染数据环境一行） */
  onToggleDevMode?: () => void;
}

/** 弹层里的页：主页 + 三个二级页（标题栏左侧出返回） */
/**
 * 点按记录（utils/tap）：这台设备最近几十次按在按钮上的那一下。「没触发」＝短按、几乎没动，浏览器却没发 click，
 * 也没被自判点击接住 —— 用来查「随手点了没反应」到底出在哪些控件上。
 */
const TapLogPage: React.FC<{ isCn: boolean }> = ({ isCn }) => {
  const [log, setLog] = useState<TapRec[]>(readTapLog);
  const lost = log.filter(r => isLostTap(r, LONGPRESS_TOTAL_MS));
  const hhmm = (at: number) => new Date(at).toLocaleTimeString(isCn ? 'zh-CN' : 'en-US', { hour12: false });
  const how = (r: TapRec) =>
    isLostTap(r, LONGPRESS_TOTAL_MS)
      ? isCn ? '没触发' : 'lost'
      : r.saved
        ? r.click ? (isCn ? '触发' : 'ok') : isCn ? '触发（浏览器没发，自判接住）' : 'ok (rescued)'
        : r.click ? (isCn ? '触发' : 'ok') : isCn ? '不算点击（滑动 / 长按）' : 'not a tap';
  return (
    <>
      <Group>
        <Line name={isCn ? `最近 ${log.length} 次，没触发 ${lost.length} 次` : `${log.length} recent, ${lost.length} lost`}>
          <button
            type="button"
            className="text-label font-semibold text-accent px-2 min-h-[44px]"
            onClick={() => {
              clearTapLog();
              setLog([]);
            }}
            data-testid="tap-log-clear"
          >
            {isCn ? '清空' : 'Clear'}
          </button>
        </Line>
      </Group>
      <Group>
        {[...log].reverse().map((r, i) => (
          <div key={i} className="py-2.5 flex flex-col gap-0.5" data-testid="tap-log-row">
            <span className={`text-small font-medium ${isLostTap(r, LONGPRESS_TOTAL_MS) ? 'text-danger' : 'text-primary'}`}>
              {r.label} · {how(r)}
            </span>
            <span className="text-label text-tertiary tabular-nums">
              {hhmm(r.at)} · {r.kind} · {r.ms} ms · {r.move} px
            </span>
          </div>
        ))}
      </Group>
    </>
  );
};

type View = 'main' | 'backup' | 'export' | 'import' | 'taps' | 'follow';

export const PrefsSheet: React.FC<PrefsSheetProps> = ({
  open,
  onClose,
  syncStatus,
  pushState = 'synced',
  dataBusy = false,
  lastSyncedAt,
  onSync,
  onExportData,
  onImportData,
  onOpenLibrary,
  onOpenGyms,
  onToggleLanguage,
  onResetAccount,
  devMode,
  onToggleDevMode,
}) => {
  const { lang, unit, appPrefs, changeAppPrefs } = useUserSettingsContext();
  const [view, setView] = useState<View>('main');
  // 安卓返回键关首选项（审查 B11）；在二级页时先回主页（后登记的在上面）
  useBackClose(open, onClose);
  useScrollLock(open);
  useBackClose(open && view !== 'main', () => setView('main'));
  // 手动切单位只换显示：存的 kg 一个不动，工作台上的组也不重新取整（useGymSwitch，2026-10-21 起）
  const { switchUnit } = useGymSwitch();
  const isCn = lang === Language.CN;
  const t = (cn: string, en: string) => (isCn ? cn : en);
  const { toast } = useUiOverlay();
  const titles: Record<View, string> = {
    main: t('首选项', 'Preferences'),
    backup: t('自动备份', 'Auto backup'),
    export: t('导出', 'Export'),
    import: t('导入', 'Import'),
    taps: t('点按记录', 'Tap log'),
    follow: t('带动后面的组', 'Carry to later sets'),
  };

  const theme = useTheme();
  const motion = useMotionPreference();
  const [haptics, setHaptics] = useState(hapticsEnabled);
  const [feel, setFeel] = useState<ScrubFeel>(scrubFeel);
  const [accel, setAccel] = useState(scrubAccel);

  // 撤销上次恢复、导入或重置：有副本才出这一行
  const rollbackImport = useRollbackImport();
  const [rollback, setRollback] = useState<RollbackInfo | null>(null);
  // 工作台上进行中的那场撤销时保留，不算进「会一起丢掉」的条数
  const { workouts, currentWorkout } = useWorkoutContext();
  const liveId = currentWorkout.id;
  const { pinCardioMetrics, resolveName, customMetricKeys } = useExercisePrefs();
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void readRollback(liveId)
      .then(info => { if (alive) setRollback(info); })
      .catch(() => { /* 读不到就是没有 */ });
    return () => { alive = false; };
  }, [open, liveId]);

  // 「N 分钟前」每分钟走一次
  const [, tick] = useState(0);
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => tick(n => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, [open]);

  // ===== 整张下拉关闭（和 Modal 的底部弹层同一份手势，hooks/useSheetSwipeClose） =====
  const sheetRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const swipe = useSheetSwipeClose(sheetRef, bodyRef, open, onClose);
  // 鼠标只从抓手和头部拖（桌面调试用）；头部的返回 / × 不起拖，否则指针被抓走、点不中按钮
  const dragHandlers = {
    ...swipe,
    onPointerDown: (e: React.PointerEvent) => {
      if (!(e.target as HTMLElement).closest('button')) swipe.onPointerDown(e);
    },
  };
  // 这张弹层关了不卸载：拉走时留下的内联位移 / 透明 / 过渡（划出去那一下）在下次打开前摘掉，交还给 class 的滑入
  useLayoutEffect(() => {
    const el = sheetRef.current;
    if (!open || !el) return;
    el.style.transform = '';
    el.style.opacity = '';
    el.style.transition = '';
    el.style.animation = '';
  }, [open]);

  useEffect(() => {
    if (open) setView('main');
  }, [open]);
  useEffect(() => {
    if (open && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [open, view]);

  // ===== 选项 =====
  const themeOpts: Opt<ThemePreference>[] = [
    { v: 'auto', label: t('跟随系统', 'System'), icon: <Smartphone size={18} strokeWidth={1.75} /> },
    { v: 'light', label: t('浅色', 'Light'), icon: <Sun size={18} strokeWidth={1.75} /> },
    { v: 'dark', label: t('深色', 'Dark'), icon: <Moon size={18} strokeWidth={1.75} /> },
  ];
  // 色点直接用两套的实色值，不走 --accent（那只反映当前选中的一套）；只有色点，名字给读屏
  const dark = theme.resolved === 'dark';
  const accentOpts: { v: AccentPreference; name: string; c: string }[] = [
    { v: 'teal', name: t('青', 'Teal'), c: dark ? '#2BE0C0' : '#12B39A' },
    { v: 'sky', name: t('浅蓝', 'Sky'), c: dark ? '#38BDF8' : '#0EA5E9' },
    { v: 'violet', name: t('紫', 'Violet'), c: dark ? '#7445F0' : '#7C3AED' },
    { v: 'rose', name: t('玫红', 'Rose'), c: dark ? '#E0245C' : '#E11D5C' },
    { v: 'orange', name: t('橙', 'Orange'), c: dark ? '#FF8A3D' : '#F97316' },
  ];
  // 档名自己说清楚（审查 teaching-text-candidates：删掉每档下面那行说明）
  const motionOpts: Opt<MotionPreference>[] = [
    { v: 'auto', label: t('跟随系统', 'System') },
    { v: 'off', label: t('总有动效', 'Always') },
    { v: 'on', label: t('减弱', 'Reduce') },
  ];
  /**
   * 改一组带动后面的组（2026-11-30 用户定）：每个记录项自己开关，规则见 workbench.applySetUpdate。
   * 自建记录项取「记录哪些数」里列的那些，加上已经打开的（打开着就得能关）。
   */
  const followOpts = [
    { v: 'weight', label: t('重量', 'Weight'), sub: t('保持差值：这组 +5，后面的组都 +5', 'Keeps the gaps: +5 here, +5 on every later set') },
    { v: 'reps', label: t('次数', 'Reps') },
    { v: 'duration', label: t('时长', 'Time') },
    { v: 'distance', label: t('距离', 'Distance') },
    { v: 'speed', label: t('速度', 'Speed') },
    ...[...new Set([...customMetricKeys, ...appPrefs.followMetrics])]
      .filter(k => k.startsWith('custom_'))
      .map(k => ({ v: k, label: k.slice('custom_'.length) })),
  ];
  const followOn = followOpts.filter(o => appPrefs.followMetrics.includes(o.v)).length;
  const cardioOpts: Opt<string>[] = [
    { v: 'duration', label: t('时长', 'Time') },
    { v: 'distance', label: t('距离', 'Distance') },
    { v: 'speed', label: t('速度', 'Speed') },
    { v: 'reps', label: t('次数', 'Reps') },
  ];


  const ago = (ms: number) => {
    const m = Math.floor((Date.now() - ms) / 60_000);
    if (m < 1) return t('刚刚', 'just now');
    if (m < 60) return t(`${m} 分钟前`, `${m} min ago`);
    const h = Math.floor(m / 60);
    return t(`${h} 小时前`, `${h} h ago`);
  };
  const syncValue =
    syncStatus === 'syncing' ? (
      <span className="text-label font-semibold text-tertiary flex items-center gap-1.5 whitespace-nowrap">
        <RefreshCw size={14} className="animate-spin" />
        {t('同步中', 'Syncing')}
      </span>
    ) : syncStatus === 'error' || pushState === 'failed' ? (
      <span className="text-label font-semibold text-danger flex items-center gap-1.5 whitespace-nowrap">
        <AlertCircle size={14} />
        {t('同步失败 · 只在本机', 'Sync failed · on this device only')}
      </span>
    ) : pushState === 'pending' ? (
      // 有改动还没推上去（审查 B12：原来只要没报错就写「已同步」）
      <span className="text-label font-semibold text-tertiary flex items-center gap-1.5 whitespace-nowrap">
        <RefreshCw size={14} />
        {t('待同步', 'Pending')}
      </span>
    ) : (
      <span className="text-label font-semibold text-success flex items-center gap-1.5 whitespace-nowrap">
        <Check size={14} strokeWidth={2.5} />
        {lastSyncedAt ? `${t('已同步', 'Synced')} · ${ago(lastSyncedAt)}` : t('已同步', 'Synced')}
      </span>
    );

  return createPortal(
    <div className={`fixed inset-0 z-sheet ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <div
        className={`absolute inset-0 bg-scrim transition-opacity duration-base ease-paper ${open ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <section
        ref={sheetRef}
        className={`absolute inset-x-0 bottom-0 mx-auto max-w-2xl bg-base border-t border-divider rounded-t-sheet shadow-elevated flex flex-col transition-transform duration-page ease-paper ${
          open ? 'translate-y-0' : 'translate-y-[103%]'
        }`}
        style={{ height: '92dvh' }}
        role="dialog"
        aria-label={t('首选项', 'Preferences')}
        data-testid="prefs-sheet"
      >
        <div
          className="flex-shrink-0 pt-2.5 pb-1.5 cursor-grab active:cursor-grabbing select-none"
          style={{ touchAction: 'none' }}
          {...dragHandlers}
        >
          <div className="w-12 h-1.5 rounded-full bg-divider mx-auto" />
        </div>
        <div
          className="flex items-center gap-2.5 px-4 pt-1.5 pb-0.5 flex-shrink-0 select-none cursor-grab active:cursor-grabbing min-h-[52px]"
          style={{ touchAction: 'none' }}
          {...dragHandlers}
        >
          {view !== 'main' && (
            <button
              type="button"
              onClick={() => setView('main')}
              className="-ml-3 -mr-1.5 w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-control text-secondary hover:bg-card-hover active:scale-press-sm transition-ui"
              aria-label={t('返回', 'Back')}
              data-testid="prefs-sheet-back"
            >
              <ChevronLeft size={22} strokeWidth={2} />
            </button>
          )}
          <h2 className="font-display text-lg font-semibold text-primary whitespace-nowrap">{titles[view]}</h2>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto -mr-2.5 w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-control text-secondary hover:bg-card-hover active:scale-press-sm transition-ui"
            aria-label={t('关闭', 'Close')}
            data-testid="prefs-sheet-close"
          >
            <X size={21} />
          </button>
        </div>

        <div
          ref={bodyRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-4 pt-2 space-y-8"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 40px)' }}
        >
          {view === 'follow' && (
            <>
              <p className="px-1 pb-2 text-label text-secondary" data-testid="prefs-follow-note">
                {t(
                  '改一组时，后面未做、未手改的组跟着变。重量保持差值，其余项只带动数值相同的组。',
                  'For each metric turned on, editing a set also changes later sets of the same exercise that are not done yet and were not edited by hand. Weight keeps the gaps; the others only carry to sets that had the same value.',
                )}
              </p>
              <Group>
                {followOpts.map(o => (
                  <Toggle
                    key={o.v}
                    name={o.label}
                    on={appPrefs.followMetrics.includes(o.v)}
                    onChange={on => changeAppPrefs({ followMetrics: on ? [...appPrefs.followMetrics, o.v] : appPrefs.followMetrics.filter(x => x !== o.v) })}
                    testId={`prefs-follow-${o.v}`}
                  />
                ))}
              </Group>
            </>
          )}
          {view === 'main' && (
            <>
              <Group title={t('单位与记录', 'Units & logging')}>
                <Line name={t('重量单位', 'Weight unit')}>
                  <Seg inline num opts={[{ v: 'kg', label: 'kg' }, { v: 'lbs', label: 'lb' }]} value={unit} onPick={v => switchUnit(v as 'kg' | 'lbs')} testId="prefs-unit" />
                </Line>
                <Line name={t('距离单位', 'Distance unit')}>
                  <Seg inline num opts={[{ v: 'km', label: 'km' }, { v: 'mi', label: 'mi' }]} value={appPrefs.distUnit} onPick={v => changeAppPrefs({ distUnit: v as 'km' | 'mi' })} testId="prefs-dist-unit" />
                </Line>
                {/* 有器材的动作按馆档案走（下面「馆」里改）；这两项只管没标器材的动作 */}
                <Stack
                  name={
                    <span className="text-small font-medium text-primary">
                      {t('未标器材的动作', 'Exercises with no gear')}
                      <span className="ml-1.5 font-mono text-small font-semibold text-tertiary">{unitText(unit)}</span>
                    </span>
                  }
                >
                  <div className="grid grid-cols-[36px_1fr] items-center gap-2">
                    <span className="text-label text-tertiary">±</span>
                    <Seg
                      num
                      opts={WEIGHT_STEP_OPTIONS.map(v => ({ v: v as number, label: String(v) }))}
                      value={appPrefs.weightStep}
                      onPick={v => changeAppPrefs({ weightStep: v })}
                      testId="prefs-weight-step"
                    />
                    <span className="text-label text-tertiary">{t('递减', 'Drop')}</span>
                    <Seg
                      num
                      opts={DROP_STEP_OPTIONS.map(v => ({ v: v as number, label: String(v) }))}
                      value={appPrefs.dropStep}
                      onPick={v => changeAppPrefs({ dropStep: v })}
                      testId="prefs-drop-step"
                    />
                  </div>
                </Stack>
                <Stack name={t('有氧默认记录', 'Cardio defaults')}>
                  <Seg
                    opts={cardioOpts}
                    values={appPrefs.cardioMetrics}
                    onPick={v => {
                      const cur = appPrefs.cardioMetrics;
                      const has = cur.includes(v);
                      if (has && cur.length === 1) return; // 至少留一项
                      // 有记录、没配过记录项的有氧动作先钉在旧默认上：不然它们的历史按新默认重读，距离之类的列就藏起来了（审查 gap-5#7）
                      pinCardioMetrics(recordedNames([...workouts, currentWorkout], resolveName));
                      changeAppPrefs({ cardioMetrics: has ? cur.filter(x => x !== v) : cardioOpts.map(o => o.v).filter(x => x === v || cur.includes(x)) });
                    }}
                    testId="prefs-cardio"
                  />
                </Stack>
                <Go
                  name={t('改一组带动后面的组', 'Carry edits to later sets')}
                  value={followOn ? t(`${followOn} 项`, `${followOn} on`) : t('关', 'Off')}
                  onClick={() => setView('follow')}
                  testId="prefs-open-follow"
                />
                <Go name={t('动作库与标签', 'Library & tags')} onClick={onOpenLibrary} testId="prefs-open-library" />
                <Go name={t('馆', 'Gyms')} onClick={onOpenGyms} testId="prefs-open-gyms" />
              </Group>

              <Group title={t('手感', 'Feel')}>
                <Line name={t('滑动手感', 'Scrub feel')}>
                  <Seg
                    inline
                    opts={[
                      { v: 'fine' as ScrubFeel, label: t('细', 'Fine') },
                      { v: 'mid' as ScrubFeel, label: t('中', 'Medium') },
                      { v: 'coarse' as ScrubFeel, label: t('粗', 'Coarse') },
                    ]}
                    value={feel}
                    onPick={v => {
                      setScrubFeel(v);
                      setFeel(v);
                    }}
                  />
                </Line>
                <Toggle
                  name={t('快滑加速', 'Fast-swipe boost')}
                  on={accel}
                  onChange={next => {
                    setScrubAccel(next);
                    setAccel(next);
                  }}
                  testId="prefs-scrub-accel"
                />
                <Toggle
                  name={t('振动反馈', 'Haptics')}
                  on={haptics}
                  onChange={next => {
                    setHapticsEnabled(next);
                    setHaptics(next);
                    if (next) haptic(H.tap);
                  }}
                  testId="prefs-haptics"
                />
                <Line name={t('动效', 'Motion')}>
                  <Seg inline opts={motionOpts} value={motion.preference} onPick={motion.setPreference} />
                </Line>
                {/* 点按记录是自用版查丢点击的诊断，单机版不装也不出（审查 solo-isolation#6） */}
                {!isSolo() && <Go name={t('点按记录', 'Tap log')} onClick={() => setView('taps')} testId="prefs-open-taps" />}
                {/* 锁屏回来灰屏的取证日志（原生 DiagLog）；同样只在自用版出 */}
                {!isSolo() && hasDiagLog() && (
                  <Go
                    name={t('导出诊断日志', 'Export diagnostic log')}
                    chevron={false}
                    onClick={async () => {
                      try {
                        const { message, variant } = saveOutcomeText((await exportDiagLog()).kind, isCn, '');
                        toast(message, variant);
                      } catch (e) {
                        console.error('Diag export failed:', e);
                        toast(t('导出失败', 'Export failed'), 'error');
                      }
                    }}
                    testId="prefs-export-diag"
                  />
                )}
                {/* 灰屏刚发生时不用存文件：最近一段直接进剪贴板，贴给电脑那头 */}
                {!isSolo() && hasDiagLog() && (
                  <Go
                    name={t('复制最近的诊断日志', 'Copy recent diagnostic log')}
                    chevron={false}
                    onClick={async () => {
                      try {
                        const n = await copyDiagLog();
                        toast(t(`已复制最近 ${n} 行`, `Copied the last ${n} lines`), 'success');
                      } catch (e) {
                        console.error('Diag copy failed:', e);
                        toast(t('复制失败，改用导出', 'Copy failed — use export instead'), 'error');
                      }
                    }}
                    testId="prefs-copy-diag"
                  />
                )}
              </Group>

              <Group title={t('外观与地区', 'Appearance & region')}>
                <Stack name={t('外观', 'Appearance')}>
                  <Seg opts={themeOpts} value={theme.preference} onPick={theme.setPreference} />
                </Stack>
                <Line name={t('强调色', 'Accent')}>
                  <div className="flex flex-shrink-0 gap-0.5" data-testid="prefs-accent">
                    {accentOpts.map(o => {
                      const on = theme.accent === o.v;
                      return (
                        <button
                          key={o.v}
                          type="button"
                          aria-pressed={on}
                          aria-label={o.name}
                          onClick={() => theme.setAccent(o.v)}
                          className="w-[34px] h-[34px] flex items-center justify-center rounded-full"
                        >
                          <span
                            className={`w-[22px] h-[22px] rounded-full transition-shadow duration-tap ease-paper ${on ? 'ring-2 ring-primary ring-offset-2 ring-offset-card' : ''}`}
                            style={{ background: o.c }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </Line>
                <Line name={t('语言', 'Language')}>
                  <Seg
                    inline
                    // 语言名用它自己的文字写；标上 lang，读屏按中文念，e2e 的英文模式扫雷也认这个标记
                    opts={[{ v: Language.CN, label: <span lang="zh-CN">中文</span> }, { v: Language.EN, label: 'English' }]}
                    value={lang}
                    onPick={v => v !== lang && onToggleLanguage()}
                    testId="language-toggle"
                  />
                </Line>
                <Line name={t('每周开始于', 'Week starts on')}>
                  <Seg
                    inline
                    opts={[{ v: 'mon', label: t('周一', 'Mon') }, { v: 'sun', label: t('周日', 'Sun') }]}
                    value={appPrefs.weekStart}
                    onPick={v => changeAppPrefs({ weekStart: v as 'mon' | 'sun' })}
                    testId="prefs-week-start"
                  />
                </Line>
              </Group>

              <Group title={t('数据', 'Data')}>
                {/* 没有服务器（单机版 / 演示版）就没有同步这回事：整行不出（审查 B12） */}
                {isRemoteConfigured() && (
                  <Go name={t('同步', 'Sync')} value={syncValue} chevron={false} onClick={onSync} testId="prefs-sync" />
                )}
                <BackupRow onOpen={() => setView('backup')} />
                <Go name={t('导出', 'Export')} onClick={() => setView('export')} testId="prefs-open-export" />
                <Go name={t('导入', 'Import')} onClick={() => setView('import')} testId="prefs-open-import" />
                {rollback && (
                  <Go
                    name={translations.undoImport[lang]}
                    tone="accent"
                    sub={t(
                      `恢复 / 导入 / 重置前的副本 · ${rollback.workouts} 场训练 · ${localYmd(new Date(rollback.createdAt))} · 留 7 天`,
                      `Copy from before restore / import / reset · ${rollback.workouts} ${plural(rollback.workouts, 'workout')} · ${localYmd(new Date(rollback.createdAt))} · kept 7 days`,
                    )}
                    chevron={false}
                    onClick={() => { void rollbackImport(rollback.newer); }}
                    testId="prefs-undo-import"
                  />
                )}
                <Go name={translations.resetAccount[lang]} tone="danger" onClick={onResetAccount} testId="prefs-reset-account" />
              </Group>

              {/* 只剩切数据环境：单机版、真机包都锁了环境，不传 onToggleDevMode，整组不出 */}
              {!isSolo() && onToggleDevMode && (
                <Group title={t('账户', 'Account')}>
                  <Go
                    name={t('数据环境', 'Data environment')}
                    sub={
                      devMode
                        ? t('state-dev · FitLogDB-dev · 与真实数据隔离', 'state-dev · FitLogDB-dev · isolated from real data')
                        : t('state · FitLogDB · 真实用户数据', 'state · FitLogDB · real user data')
                    }
                    value={
                      <span className={`text-label font-semibold px-2.5 py-0.5 rounded-chip ${devMode ? 'bg-warning/15 text-warning' : 'bg-inset text-secondary'}`}>
                        {devMode ? t('开发', 'Dev') : t('用户', 'User')}
                      </span>
                    }
                    chevron={false}
                    onClick={onToggleDevMode}
                  />
                </Group>
              )}
              {/* 只有 scripts/gym-ship.ps1 打的包带这行：和下载页上的戳对一眼，确认装上的是刚打的那个 */}
              {import.meta.env.VITE_BUILD_STAMP && (
                <p className="text-center text-label text-tertiary tabular-nums" data-testid="build-stamp">
                  {import.meta.env.VITE_BUILD_STAMP}
                </p>
              )}
            </>
          )}
          {view === 'backup' && <BackupPage />}
          {view === 'export' && <ExportPage onExportJson={onExportData} busy={dataBusy} />}
          {view === 'import' && <ImportPage onImportJson={onImportData} busy={dataBusy} />}
          {!isSolo() && view === 'taps' && <TapLogPage isCn={lang === Language.CN} />}
        </div>
      </section>
    </div>,
    document.body,
  );
};
