/**
 * data 这套测的模块：四份包都跑真的 services/db.ts，共用一个内存库；浏览器才有的（IndexedDB、Capacitor）换成假的。
 * 要测还没列在这里的导出，在对应那份的 entry 里加一行。
 */
import { beforeEachCase, bundle, mem } from '../harness.mjs';
import { memIndexedDB } from '../../memIndexedDB.mjs';

/**
 * 整份自检的「现在」从当天中午走起：用例会造「几分钟前写的备份」，零点前后真实时钟会把它们推到昨天。
 * 只平移、不冻住：有用例靠前后两次时刻不同判断写过没有。要在下面载入打好的包之前换掉。
 * 用 Proxy 而不是子类：structuredClone 出来的 Date 仍然 instanceof Date，parse / UTC 原样透传。
 */
const noonShift = new Date().setHours(12, 0, 0, 0) - Date.now();
const RealDate = Date;
const shiftedNow = () => RealDate.now() + noonShift;
globalThis.Date = new Proxy(RealDate, {
  construct: (T, args) => (args.length ? new T(...args) : new T(shiftedNow())),
  get: (T, key) => (key === 'now' ? shiftedNow : T[key]),
});

export const idb = memIndexedDB();
globalThis.indexedDB = idb.indexedDB;

const stubs = {
  name: 'stub-browser',
  setup(b) {
    b.onResolve({ filter: /^@capacitor\/core$/ }, () => ({ path: 'capacitor', namespace: 'stub' }));
    b.onResolve({ filter: /^@capacitor\/(filesystem|share)$/ }, a => ({ path: a.path.slice('@capacitor/'.length), namespace: 'stub' }));
    // isNativePlatform 读全局开关：saveTextFile 的原生分支（分享）要能测；getPlatform 一直是 web，文件夹照旧走 mock
    b.onLoad({ filter: /^capacitor$/, namespace: 'stub' }, () => ({
      contents: `export const Capacitor = { isNativePlatform: () => !!globalThis.__native, getPlatform: () => 'web' };
        export const registerPlugin = () => new Proxy({}, { get: () => () => { throw new Error('native plugin used in data-check'); } });`,
      loader: 'js',
    }));
    b.onLoad({ filter: /^filesystem$/, namespace: 'stub' }, () => ({
      contents: `export const Filesystem = { writeFile: async () => ({}), getUri: async () => ({ uri: 'file:///cache/x' }) };
        export const Directory = { Cache: 'CACHE' }; export const Encoding = { UTF8: 'utf8' };`,
      loader: 'js',
    }));
    b.onLoad({ filter: /^share$/, namespace: 'stub' }, () => ({ contents: `export const Share = { share: o => globalThis.__share(o) };`, loader: 'js' }));
  },
};

const SERVICES = [
  "export * from './services/fitlogAutoBackup.ts';",
  "export { buildWorkoutsCsv, metricHeaderText } from './services/fitlogCsvExport.ts';",
  "export { parseImportCsv, decodeImportCsv, materialize, importLookup, mergeImportSeeds, previewMatches, planImportWrite } from './services/fitlogCsvImport.ts';",
  "export { signedKg, signedLoadIn } from './src/utils/load.ts';",
  "export { effectiveResistance } from './src/utils/exerciseAttrs.ts';",
  "export { mergeLocalWithRemote, collectLocalSnapshot, readPrefsFromLocalStorage, writePrefsToLocalStorage } from './services/fitlogRemote.ts';",
  "export { applyBackup, mergeBackup, parseBackupFile, resetAccount, readRollback, rollbackImport, addImportedRecords, buildBackupFile, finishPendingOverwrite, localDataSummary, backupFileName, compareForOverwrite } from './services/fitlogBackup.ts';",
  "export { PrefsWriteError } from './services/fitlogRemote.ts';",
  "export { writeTombstones, readTombstones } from './services/fitlogTombstones.ts';",
  "export { defaultProfile } from './src/utils/loadable.ts';",
  "export { readText as folderReadText, writeText as folderWriteText, routeRestoredPick } from './services/fitlogFolder.ts';",
  "export { saveTextFile, saveTextFileAs } from './services/fitlogSaveFile.ts';",
  "export { pickFile } from './services/fitlogPickFile.ts';",
  "export { backupErrorText, needsRepick } from './src/components/data/flash.ts';",
  "export { migrateLocalData, migrateRecordsToSoloUserId, pinWeightOnlyCardio } from './services/fitlogRemote.ts';",
  "export { undoJournal } from './services/undoJournal.ts';",
  "export * as LC from './services/localCensus.ts';",
  "export { storage } from './services/appStorage.ts';",
  "export { isLocalAuthoritative } from './services/fitlogRemoteSync.ts';",
  "export { db } from './services/db';",
  "export { DEFAULT_EXERCISES } from './src/constants/exercises.ts';",
  "export { buildNameIndex } from './src/utils/nameIndex.ts';",
  "export { planMerge } from './src/utils/exerciseMerge.ts';",
  "export { resumeGymRenames, renameGymRows, markGymRename, unmarkGymRename } from './services/gymRename.ts';",
  "export { readAppPrefs, writeAppPrefs } from './services/appPrefs.ts';",
  "export { prSetsOf } from './src/utils/prRecords.ts';",
];
/** 照 personal 构建打（有服务器的那套：整份改写记墓碑、刷时间戳） */
export const D = await bundle(SERVICES, { plugins: [stubs] });
/** 照单机构建打：单机版的恢复语义（上架审查 C10 那批） */
export const S = await bundle(SERVICES, { env: { VITE_FITLOG_SOLO: 'true' }, plugins: [stubs] });
/** 配了服务器的自用版：拉取合并 */
export const N = await bundle(
  [
    "export { db } from './services/db.ts';",
    "export { storage } from './services/appStorage.ts';",
    "export { collectLocalSnapshot } from './services/fitlogRemote.ts';",
    "export { pullAndMergeFitlogRemoteDetailed } from './services/fitlogRemoteSync.ts';",
  ],
  { env: { VITE_API_URL: 'http://nas.test', VITE_API_KEY: 'k' } },
);
/** 单机构建，只带库、撤销、墓碑和工作台落盘：测事务和被杀 */
export const R = await bundle(
  [
    "export { db } from './services/db.ts';",
    "export { undoJournal } from './services/undoJournal.ts';",
    "export * as T from './services/fitlogTombstones.ts';",
    "export * as FB from './services/fitlogBackup.ts';",
    "export * from './services/sessionWrite.ts';",
    "export * as WP from './services/workbenchPersist.ts';",
    "export { storage } from './services/appStorage.ts';",
    "export { deleteMetric } from './services/metricDelete.ts';",
    "export { renameGymRows } from './services/gymRename.ts';",
    "export { signLegacySets } from './src/utils/load.ts';",
    "export { collectLocalSnapshot, mergeLocalWithRemote } from './services/fitlogRemote.ts';",
  ],
  { env: { VITE_FITLOG_SOLO: 'true' } },
);

beforeEachCase(() => {
  mem.clear();
  idb.reset();
  R.undoJournal.clear();
});
