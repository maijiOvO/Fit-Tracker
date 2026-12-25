/** logic 这套测的模块：打成一个包 L。要测还没列在这里的导出，在 entry 里加一行 */
import { beforeEachCase, bundle, mem } from '../harness.mjs';

// useLoadRounder / useLoadKind 顶上引了 React context：这里只用它们导出的纯函数，context 换成空壳
const stubContexts = {
  name: 'stub-contexts',
  setup(b) {
    b.onResolve({ filter: /\/contexts\// }, a => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'const no = () => { throw new Error("context used in logic-check"); }; export const useExercisePrefs = no; export const useUserSettingsContext = no; export const useWorkoutContext = no;',
      loader: 'js',
    }));
  },
};

// 构建开关做成运行时可改的对象：要测单机发行版分支的用例临时往里塞
globalThis.__logicEnv = {};
export const L = await bundle(
  [
    "export * from './src/utils/weightSummary.ts';",
    "export { stampsInUnit } from './src/utils/prDetect.ts';",
    "export { isPristineDraftCard, findLastIn, findLastAltGroup, planRowPicks, vsLastSession, sourceCards, prefillSourceLookup, bestSetIn } from './src/utils/prefillSource.ts';",
    "export { migrateCableTags } from './src/utils/cableTagMigration.ts';",
    "export { migrateWarmRegions } from './src/utils/warmRegionMigration.ts';",
    "export { partGroupOf, liftGroupOf, LIFT_GROUP_ORDER } from './src/utils/partGroup.ts';",
    "export { makeRounder, ownUnitOf, cardUnitOf, roundPrefill, reRoundPending, snapUntouched, snapForNewVariant } from './src/hooks/useLoadRounder.ts';",
    "export * as A from './src/utils/exerciseAttrs.ts';",
    "export * as EQ from './src/utils/equipmentLib.ts';",
    "export { mergeOverride, mergedName } from './src/utils/exerciseOverride.ts';",
    "export { detectPRs } from './src/utils/prDetect.ts';",
    "export * as R from './src/utils/prRecords.ts';",
    "export * as LDS from './src/utils/liftDisplay.ts';",
    "export { buildLiftSummaries, trendPoints, gymChoices, inGym, latestGymView, chartMetricsFor, featuredStats, featuredIds, hasBest, sessionMetric, metricBest } from './src/utils/liftHistory.ts';",
    "export { doneWorkoutsOf, liftSummariesFor } from './src/hooks/useLiftSummaries.ts';",
    "export * as G from './src/utils/goalProgress.ts';",
    "export * as TR from './src/utils/tagRename.ts';",
    "export * as PL from './src/utils/plates.ts';",
    "export { stripWorkbenchSet, toRecorded, settledSession, editKey, userTitle } from './src/utils/workbench.ts';",
    "export * as S from './src/utils/exerciseSearch.ts';",
    "export { trackScrub, scrubGate, ENGAGE_PX } from './src/utils/scrubFeel.ts';",
    "export * as CF from './src/utils/pinchTrack.ts';",
    "export { buildHeatmapDays, heatmapCells, heatmapWeekRows, heatmapMonthRows, heatScaleStep, weekStreak } from './src/utils/heatmapDays.ts';",
    "export { timelineLimitFor } from './src/utils/timelineFocus.ts';",
    "export { buildNameIndex, byDisplayName, findNameClash, ownValue, rawKeysIn, warmPartsFor } from './src/utils/nameIndex.ts';",
    "export * as LI from './src/utils/liftIdentity.ts';",
    "export * as BL from './src/utils/bindLibrary.ts';",
    "export * as EM from './src/utils/exerciseMerge.ts';",
    "export { DEFAULT_EXERCISES, LATE_BUILTINS } from './src/constants/exercises.ts';",
    "export { builtinsFor } from './src/utils/builtinLibrary.ts';",
    "export * as GY from './src/utils/gyms.ts';",
    "export { rowLastSession, browseRank, liveEquips, matchAxis } from './src/hooks/useExercisePickerData.ts';",
    "export { translations } from './translations.ts';",
    "export { sessionDurationMin } from './src/utils/sessionDuration.ts';",
    "export { benchModeOf } from './src/utils/benchMode.ts'; export { historyCutoff, sessionsBefore, redateLiveSession, redateEdited, isBackdated, undoLogExpired, canResumeFinished, resumeSource, restampStaleStart, settleStart, STALE_START_MS } from './src/utils/sessionDate.ts';",
    "export { resolvePickedDate, stepMinute, msToNextLocalMidnight, monthDay, clockText, dateTimeText, shortDate } from './src/utils/dateUtils.ts';",
    "export { nextKeyboardGuess } from './src/utils/keyboardGuess.ts';",
    "export { isDefaultTitle, retitleForDate, recordedTitle } from './src/utils/workbench.ts';",
    "export { handleHardwareBack } from './src/hooks/useBackClose.ts';",
    "export { planMergeIntoPrevious, mergeableIds, absorbIntoResumed } from './src/utils/sessionMerge.ts';",
    "export * as SS from './src/utils/setStep.ts';",
    "export * as SW from './src/utils/setWrite.ts';",
    "export { metricUnitLabel } from './src/utils/exerciseConfig.ts';",
    "export { formatVolume } from './src/utils/format.ts';",
    "export { applySetUpdate, timelineHeadNames } from './src/utils/workbench.ts';",
    "export { distFromDisplay, roundShown } from './src/utils/exerciseConfig.ts';",
    "export * as MD from './src/utils/metricDefaults.ts';",
    "export { parseTypedNum } from './src/utils/format.ts';",
    "export * as LD from './src/utils/load.ts';",
    "export * as LB from './src/utils/loadable.ts';",
    "export { boundDetent, heroFocus, scrubTier, ACCEL_VELOCITY, SCRUB_FEEL_PX } from './src/utils/scrubFeel.ts';",
    "export * as TAP from './src/utils/tap.ts';",
    "export { FitLogDB, dbReadFailing, dbWriteFailing } from './services/db.ts';",
    "export * as LC from './services/localCensus.ts';",
    "export * as WP from './services/workbenchPersist.ts';",
    "export * as PD from './src/utils/planDrafts.ts';",
    "export * as PB from './src/utils/planBench.ts';",
    "export { plateWords } from './src/utils/plates.ts';",
    "export * as AC from './src/utils/altCombos.ts';",
    "export { placeCardMenu, MENU_INSET } from './src/utils/cardMenu.ts';",
    "export * as FR from './services/fitlogRemote.ts';",
    "export * as FB from './services/fitlogBackup.ts';",
    "export * as FS from './services/fitlogSyncScheduler.ts';",
    "export * as ML from './src/utils/measurementLog.ts';",
    "export * as BS from './src/utils/bodySeries.ts';",
    "export * as CW from './src/utils/chartWindow.ts';",
    "export * as AP from './services/appPrefs.ts';",
    "export { storage } from './services/appStorage.ts';",
    "export { undoJournal } from './services/undoJournal.ts';",
    "export { PREFS_SENTINEL } from './scripts/prefsSentinel.ts';",
    "export { resetWordOk } from './src/utils/resetWord.ts';",
    "export { Language } from './types.ts';",
  ],
  { env: 'globalThis.__logicEnv', plugins: [stubContexts] },
);

beforeEachCase(() => {
  mem.clear();
  L.undoJournal.clear();
});
