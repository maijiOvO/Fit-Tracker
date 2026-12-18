/**
 * 一次记几项身体数据：体重和每项指标各一行，填了哪几项存哪几项，共用一个日期。
 * 量围度通常一次量好几处，原来每项都要「点开 → 记录 → 填 → 保存」走一遍。
 * 新指标也在这里建：点一个常见项（或自己起名）就多出一行，填了数才真的建出来。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Language } from '../../../types';
import { translations } from '../../../translations';
import { db } from '../../../services/db';
import { FITLOG_SOLO_USER_ID } from '../../../services/fitlogSolo';
import { scheduleDebouncedFitlogPush } from '../../../services/fitlogSyncScheduler';
import { useUiOverlay } from '../../contexts/UiOverlayContext';
import { useUserSettingsContext } from '../../contexts/UserSettingsContext';
import { bodyWeightKg, buildBodyBatch, isWeightName, presetChoices } from '../../utils/bodySeries';
import { localYmd } from '../../utils/dateUtils';
import { NAME_MAX, formatBodyWeight, unitText } from '../../utils/format';
import { bodyweightRangeD } from '../../utils/load';
import { canonicalMetricName, latestByMetric } from '../../utils/measurementLog';
import { trimNum } from '../../utils/liftDisplay';
import { Modal, ModalFooter } from '../Modal';
import { ScrubNumber } from '../ScrubNumber';
import { UnitKey } from '../UnitKey';

const WEIGHT = '\u0000weight';

interface BodyLogModalProps {
  /** 'add'：打开就展开「添加指标」那一块（从「新建指标」进来） */
  open: false | 'log' | 'add';
  onClose: () => void;
}

export const BodyLogModal: React.FC<BodyLogModalProps> = ({ open, onClose }) => {
  const { lang, unit, weightEntries, measurements, reloadFromIndexedDb } = useUserSettingsContext();
  const { toast } = useUiOverlay();
  const isCn = lang === Language.CN;

  const [date, setDate] = useState(() => localYmd(new Date()));
  /** 各行填的数：键是指标名，体重用 WEIGHT */
  const [values, setValues] = useState<Record<string, number | null>>({});
  /** 这一次新加的指标行（还没有记录） */
  const [added, setAdded] = useState<{ name: string; unit: string }[]>([]);
  const [adding, setAdding] = useState(false);
  const [custom, setCustom] = useState({ name: '', unit: '' });
  /** 正在存：写库的空档里第二下「保存」不再多记一份。只在 finally 里放开 */
  const savingRef = useRef(false);
  /** 体重那一格切单位前换出来的精确 kg（bodyWeightKg）：切过去看一眼再存，不把 154 lb 存成 69.9 kg */
  const anchorKg = useRef<number | null>(null);

  // 每次打开都是一张新表
  useEffect(() => {
    if (!open) return;
    setDate(localYmd(new Date()));
    setValues({});
    anchorKg.current = null;
    setAdded([]);
    setAdding(open === 'add');
    setCustom({ name: '', unit: '' });
  }, [open]);

  const metrics = useMemo(() => latestByMetric(measurements), [measurements]);
  const lastWeight = useMemo(
    () => [...weightEntries].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0],
    [weightEntries],
  );
  const names = [...metrics.map(m => m.name), ...added.map(a => a.name)];
  const presets = presetChoices(names, isCn, unit);

  const addRow = (rawName: string, rawUnit: string) => {
    const name = canonicalMetricName(measurements, rawName).slice(0, NAME_MAX);
    if (!name) return;
    if (isWeightName(name)) {
      toast(isCn ? '体重在第一行记' : 'Weight has its own row at the top', 'error');
      return;
    }
    // 已经有这一行了（建过的指标、或刚加的）：不再多出一行
    if (!names.some(n => n.toLowerCase() === name.toLowerCase())) setAdded(a => [...a, { name, unit: rawUnit.trim() }]);
    setCustom({ name: '', unit: '' });
  };

  const filled = Object.values(values).some(v => v != null);

  const save = async () => {
    if (!filled || !date || savingRef.current) return;
    savingRef.current = true;
    try {
      const batch = buildBodyBatch(
        {
          ymd: date,
          weight: values[WEIGHT] ?? null,
          unit,
          anchorKg: anchorKg.current,
          values: [...metrics, ...added].flatMap(m => (values[m.name] == null ? [] : [{ name: m.name, unit: m.unit, value: values[m.name]! }])),
        },
        new Date(),
        FITLOG_SOLO_USER_ID,
      );
      // 体重和各项指标跨两张表，一个事务写完：中途被杀不会只存下一半
      await db.saveMany('custom_metrics', batch.rows, batch.weight ? [{ store: 'weightLogs', id: batch.weight.id, row: { ...batch.weight } }] : []);
      await reloadFromIndexedDb();
      scheduleDebouncedFitlogPush();
      onClose();
    } catch (error: any) {
      toast((isCn ? '保存失败：' : 'Save failed: ') + (error?.message || error), 'error');
    } finally {
      savingRef.current = false;
    }
  };

  /** 体重行的单位键：已填的数换成新单位下的写法 */
  const convertWeight = (next: 'kg' | 'lbs') => {
    const n = values[WEIGHT];
    if (n == null) return;
    anchorKg.current = bodyWeightKg(n, unit, anchorKg.current);
    setValues(v => ({ ...v, [WEIGHT]: Number(formatBodyWeight(anchorKg.current!, next)) }));
  };

  const row = (key: string, label: string, unitLabel: string, last: string | undefined, weight: boolean) => (
    <label key={key} className="grid grid-cols-[minmax(0,1fr)_7.5rem_2.75rem] items-center gap-3 py-1.5" data-testid="body-log-row">
      <span className="text-small font-medium text-primary truncate">{label}</span>
      <ScrubNumber
        value={values[key] ?? null}
        onCommit={n => setValues(v => ({ ...v, [key]: n }))}
        allowEmpty
        live
        rejectInvalid={!weight}
        min={weight ? bodyweightRangeD(unit)[0] : undefined}
        max={weight ? bodyweightRangeD(unit)[1] : undefined}
        decimals={1}
        steps={[0.1, 0.5, 1, 5]}
        // 占位写上次的数：照着它改，也看得出这一项上次是多少
        placeholder={last ?? '0.0'}
        ariaLabel={label}
        fill
        className="ui-input"
      />
      {weight ? <UnitKey onSwitch={convertWeight} /> : <span className="text-xs text-tertiary truncate">{unitLabel}</span>}
    </label>
  );

  return (
    <Modal
      isOpen={!!open}
      onClose={onClose}
      title={isCn ? '记录身体数据' : 'Log body data'}
      variant="sheet"
      dismissOnScrim={false}
      testId="body-log"
      footer={
        <ModalFooter
          cancelLabel={translations.cancel[lang]}
          confirmLabel={translations.save[lang]}
          onCancel={onClose}
          onConfirm={save}
          confirmDisabled={!filled || !date}
          confirmTestId="body-log-save"
        />
      }
    >
      <label className="block mb-3">
        <span className="ui-section-label block mb-1">{isCn ? '日期' : 'Date'}</span>
        <input
          type="date"
          className="ui-input font-mono"
          value={date}
          max={localYmd(new Date())}
          onChange={e => setDate(e.target.value)}
          data-testid="body-log-date"
        />
      </label>

      <div className="divide-y divide-divider">
        {row(WEIGHT, isCn ? '体重' : 'Weight', unitText(unit), lastWeight && formatBodyWeight(lastWeight.weight, unit), true)}
        {metrics.map(m => row(m.name, m.name, m.unit, trimNum(m.value), false))}
        {added.map(a => row(a.name, a.name, a.unit, undefined, false))}
      </div>

      {adding ? (
        <div className="mt-4 pt-4 border-t border-divider" data-testid="body-log-add">
          <span className="ui-section-label block mb-2">{isCn ? '添加指标' : 'Add a metric'}</span>
          {presets.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {presets.map(p => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => addRow(p.name, p.unit)}
                  className="tap-44 px-2.5 py-1 rounded-chip text-xs font-medium bg-inset text-secondary"
                  data-testid="body-preset"
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-2">
            <input
              className="ui-input"
              value={custom.name}
              maxLength={NAME_MAX}
              onChange={e => setCustom({ ...custom, name: e.target.value })}
              placeholder={isCn ? '自己起名' : 'Custom name'}
              data-testid="body-custom-name"
            />
            <input
              className="ui-input"
              value={custom.unit}
              maxLength={8}
              onChange={e => setCustom({ ...custom, unit: e.target.value })}
              placeholder={isCn ? '单位' : 'Unit'}
              autoCapitalize="off"
              data-testid="body-custom-unit"
            />
            <button
              type="button"
              onClick={() => addRow(custom.name, custom.unit)}
              disabled={!custom.name.trim()}
              className="ui-btn-secondary tap-44 px-3 py-2 text-small font-semibold flex-shrink-0 disabled:opacity-40"
              data-testid="body-custom-add"
            >
              {isCn ? '添加' : 'Add'}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="tap-44 mt-3 flex items-center gap-1 text-small font-semibold text-accent"
          data-testid="body-log-more"
        >
          <Plus size={16} strokeWidth={2} />
          {isCn ? '添加指标' : 'Add a metric'}
        </button>
      )}
    </Modal>
  );
};
