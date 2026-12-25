/**
 * 首选项弹层（审查 2026-10-06 第一节第 3 点；demo 是 docs/demos/prefs-sheet.html，2026-10-26 用户拍板第二版结构）。
 *
 * 入口是「我的」页底部一行「首选项 ›」。外壳、下拉关闭、返回键在 SheetShell（和添加动作弹层同一份）。
 *
 * 分六组：单位与记录 / 手感 / 外观与地区 / 数据 / 账户（只有能切数据环境时才有）/ 关于，按「这一项管什么」分。行的积木在 prefsRows.tsx。
 * 自动备份 / 导出 / 导入 / 开源许可是弹层里的二级页（标题栏左侧返回，安卓返回键先回主页）。
 * 跟数据走的（单位、步长、递减、有氧默认、距离单位、语言、周起始日）记进 appPrefs（打时间戳 + 推送）；
 * 跟设备走的（外观、动效、振动、滑动手感、删组撤销）各自存在本机。
 * 界面里不写说明文字（单人自用），导入的后果说明和导入前副本那行是状态，保留。
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Check, ChevronLeft, Moon, Smartphone, Sun, X } from 'lucide-react';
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
import { useImportData, useRollbackImport } from '../hooks/useImportData';
import { useExportData } from '../hooks/useExportData';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { recordedNames } from '../utils/metricDefaults';
import { readRollback, type RollbackInfo } from '../../services/fitlogBackup';
import { localYmd } from '../utils/dateUtils';
import type { SyncStatus } from '../hooks/useFitlogSync';
import type { SyncState } from '../../services/fitlogRemoteSync';
import { syncView } from './syncView';
import { isRemoteConfigured } from '../../services/fitlogRemote';
import { isSolo } from '../../services/appEnv';
import { BackupPage, BackupRow, ExportPage, ImportPage } from './data/DataSafetySection';
import { Go, Group, Line, Seg, Stack, Toggle, type Opt } from './prefsRows';
import { useBackClose } from '../hooks/useBackClose';
import { SheetShell } from './SheetShell';
import { LicensesPage } from './LicensesPage';
import { plural, unitText } from '../utils/format';
import { copyDiagLog, exportDiagLog, hasDiagLog } from '../../services/fitlogDiag';
import { saveOutcomeText } from './data/flash';
import { useUiOverlay } from '../contexts/UiOverlayContext';

interface PrefsSheetProps {
  open: boolean;
  onClose: () => void;
  syncStatus: SyncStatus;
  pushState: SyncState;
  /** 导出 / 导入在忙：状态在 App（这一页切走会卸载） */
  dataBusy: boolean;
  setDataBusy: (busy: boolean) => void;
  /** 本次启动里上一次完整同步成功的时刻 */
  lastSyncedAt: number | null;
  /** 没配远端 / 正在同步时为 undefined */
  onSync?: () => void;
  onOpenLibrary: () => void;
  /** 首选项「馆 ›」：打开馆档案的管理态（不选馆、不开练） */
  onOpenGyms: () => void;
  onResetAccount: () => void;
  devMode?: boolean;
  /** 仅未锁定的构建传（手机 APK / release 包永远不渲染数据环境一行） */
  onToggleDevMode?: () => void;
}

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

/** 弹层里的页：主页 + 几个二级页（标题栏左侧出返回） */
type View = 'main' | 'backup' | 'export' | 'import' | 'taps' | 'follow' | 'licenses';

export const PrefsSheet: React.FC<PrefsSheetProps> = ({
  open,
  onClose,
  syncStatus,
  pushState = 'synced',
  dataBusy,
  setDataBusy,
  lastSyncedAt,
  onSync,
  onOpenLibrary,
  onOpenGyms,
  onResetAccount,
  devMode,
  onToggleDevMode,
}) => {
  const { lang, changeLang, unit, changeUnit, appPrefs, changeAppPrefs } = useUserSettingsContext();
  const [view, setView] = useState<View>('main');
  // 在二级页时返回键先回主页（关首选项那一层由 SheetShell 登记，比它早）
  useBackClose(open && view !== 'main', () => setView('main'));
  const isCn = lang === Language.CN;
  const t = (cn: string, en: string) => (isCn ? cn : en);
  const { toast } = useUiOverlay();
  const exportData = useExportData(setDataBusy);
  const importData = useImportData(setDataBusy);
  const titles: Record<View, string> = {
    main: t('首选项', 'Preferences'),
    backup: t('自动备份', 'Auto backup'),
    export: t('导出', 'Export'),
    import: t('导入', 'Import'),
    taps: t('点按记录', 'Tap log'),
    follow: t('带动后面的组', 'Carry to later sets'),
    licenses: t('开源许可', 'Open-source licenses'),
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

  // 装的是哪一版：问系统，不写死在网页里，和装的包永远对得上。浏览器里没有安装包，这一行不出
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    if (Capacitor.isNativePlatform()) void CapApp.getInfo().then(i => setVersion(`${i.version} (${i.build})`));
  }, []);

  const bodyRef = useRef<HTMLDivElement>(null);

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
  // 只有色点，名字给读屏；颜色读 --hue-*（index.css），不走 --accent（那只反映当前选中的一套）
  const accentOpts: { v: AccentPreference; name: string }[] = [
    { v: 'teal', name: t('青', 'Teal') },
    { v: 'sky', name: t('浅蓝', 'Sky') },
    { v: 'violet', name: t('紫', 'Violet') },
    { v: 'rose', name: t('玫红', 'Rose') },
    { v: 'orange', name: t('橙', 'Orange') },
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
    { v: 'weight', label: t('重量', 'Weight') },
    { v: 'reps', label: t('次数', 'Reps') },
    { v: 'duration', label: t('时长', 'Duration') },
    { v: 'distance', label: t('距离', 'Distance') },
    { v: 'speed', label: t('速度', 'Speed') },
    ...[...new Set([...customMetricKeys, ...appPrefs.followMetrics])]
      .filter(k => k.startsWith('custom_'))
      .map(k => ({ v: k, label: k.slice('custom_'.length) })),
  ];
  const followOn = followOpts.filter(o => appPrefs.followMetrics.includes(o.v)).length;
  const cardioOpts: Opt<string>[] = [
    { v: 'duration', label: t('时长', 'Duration') },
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
  const sync = syncView(syncStatus, pushState);
  const syncValue = (
    <span className={`text-label font-semibold ${sync.tone} flex items-center gap-1.5 whitespace-nowrap`}>
      <sync.Icon size={14} className={sync.spin ? 'animate-spin' : ''} strokeWidth={sync.Icon === Check ? 2.5 : 2} />
      {t(sync.cn, sync.en)}
      {sync.Icon === Check && lastSyncedAt ? ` · ${ago(lastSyncedAt)}` : ''}
    </span>
  );

  return createPortal(
    <SheetShell
      open={open}
      onClose={onClose}
      layer="z-sheet"
      scrollRefs={[bodyRef]}
      panel={{ style: { height: '92dvh' }, role: 'dialog', 'aria-label': t('首选项', 'Preferences'), 'data-testid': 'prefs-sheet' }}
      head={
        <>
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
          <h2 className="text-lg font-semibold text-primary whitespace-nowrap">{titles[view]}</h2>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto -mr-2.5 w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-control text-secondary hover:bg-card-hover active:scale-press-sm transition-ui"
            aria-label={t('关闭', 'Close')}
            data-testid="prefs-sheet-close"
          >
            <X size={21} />
          </button>
        </>
      }
    >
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
                  <Seg inline num opts={[{ v: 'kg', label: 'kg' }, { v: 'lbs', label: 'lb' }]} value={unit} onPick={changeUnit} testId="prefs-unit" />
                </Line>
                <Line name={t('距离单位', 'Distance unit')}>
                  <Seg inline num opts={[{ v: 'km', label: 'km' }, { v: 'mi', label: 'mi' }]} value={appPrefs.distUnit} onPick={v => changeAppPrefs({ distUnit: v })} testId="prefs-dist-unit" />
                </Line>
                {/* 有重量刻度的动作（杠铃、哑铃、配重片）± 按馆档案走，下面「馆」里改；这一项只管其余的 */}
                <Stack
                  name={
                    <span className="text-small font-medium text-primary">
                      {t('没有重量刻度的动作 ±', 'Exercises without increments ±')}
                      <span className="ml-1.5 font-mono text-small font-semibold text-tertiary">{unitText(unit)}</span>
                    </span>
                  }
                >
                  <Seg
                    num
                    opts={WEIGHT_STEP_OPTIONS.map(v => ({ v: v as number, label: String(v) }))}
                    value={appPrefs.weightStep}
                    onPick={v => changeAppPrefs({ weightStep: v })}
                    testId="prefs-weight-step"
                  />
                </Stack>
                {/* 递减对所有动作生效：有重量刻度的减完再落到能挂的那一格（setStep.ts） */}
                <Stack
                  name={
                    <span className="text-small font-medium text-primary">
                      {t('递减每档 · 所有动作', 'Drop per step · all exercises')}
                      <span className="ml-1.5 font-mono text-small font-semibold text-tertiary">{unitText(unit)}</span>
                    </span>
                  }
                >
                  <Seg
                    num
                    opts={DROP_STEP_OPTIONS.map(v => ({ v: v as number, label: String(v) }))}
                    value={appPrefs.dropStep}
                    onPick={v => changeAppPrefs({ dropStep: v })}
                    testId="prefs-drop-step"
                  />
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
                            style={{ background: `var(--hue-${o.v})` }}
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
                    onPick={v => v !== lang && changeLang(v)}
                    testId="language-toggle"
                  />
                </Line>
                <Line name={t('每周开始于', 'Week starts on')}>
                  <Seg
                    inline
                    opts={[{ v: 'mon', label: t('周一', 'Mon') }, { v: 'sun', label: t('周日', 'Sun') }]}
                    value={appPrefs.weekStart}
                    onPick={v => changeAppPrefs({ weekStart: v })}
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
              <Group title={t('关于', 'About')}>
                {version && (
                  <Line name={t('版本', 'Version')}>
                    <span className="text-label font-medium text-tertiary tabular-nums" data-testid="app-version">{version}</span>
                  </Line>
                )}
                <Go name={titles.licenses} onClick={() => setView('licenses')} testId="prefs-open-licenses" />
              </Group>
              {/* 只有 scripts/gym-ship.ps1 打的包带这行：和下载页上的戳对一眼，确认装上的是刚打的那个 */}
              {import.meta.env.VITE_BUILD_STAMP && (
                <p className="text-center text-label text-tertiary tabular-nums" data-testid="build-stamp">
                  {import.meta.env.VITE_BUILD_STAMP}
                </p>
              )}
            </>
          )}
          {view === 'licenses' && <LicensesPage isCn={isCn} />}
          {view === 'backup' && <BackupPage />}
          {view === 'export' && <ExportPage onExportJson={exportData} busy={dataBusy} />}
          {view === 'import' && <ImportPage onImportJson={importData} busy={dataBusy} />}
          {!isSolo() && view === 'taps' && <TapLogPage isCn={lang === Language.CN} />}
        </div>
    </SheetShell>,
    document.body,
  );
};
