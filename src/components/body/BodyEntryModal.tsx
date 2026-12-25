/**
 * 单条身体数据：给体重或某一项指标记一条，或者改 / 删旧的一条。一次记几项在 BodyLogModal，两处写库都走 buildBodyBatch。
 */
import React, { useRef, useState } from 'react';
import { Scale, Trash2 } from 'lucide-react';
import { Language, type Measurement, type WeightEntry } from '../../../types';
import { translations } from '../../../translations';
import { db } from '../../../services/db';
import { FITLOG_SOLO_USER_ID } from '../../../services/fitlogSolo';
import { scheduleDebouncedFitlogPush } from '../../../services/fitlogSyncScheduler';
import { useUiOverlay } from '../../contexts/UiOverlayContext';
import { useUserSettingsContext } from '../../contexts/UserSettingsContext';
import { useSave } from '../../hooks/useSave';
import { bodyWeightKg, buildBodyBatch } from '../../utils/bodySeries';
import { localYmd } from '../../utils/dateUtils';
import { formatBodyWeight, unitText } from '../../utils/format';
import { bodyweightRangeD } from '../../utils/load';
import { canonicalMetricName, latestByMetric, moveToLocalDay, notAfterToday } from '../../utils/measurementLog';
import { DateField } from '../DateField';
import { Modal, ModalFooter } from '../Modal';
import { ScrubNumber } from '../ScrubNumber';
import { UnitKey } from '../UnitKey';

/** 记哪一项；带 entry＝改那一条 */
export type BodyEntryTarget = { kind: 'weight'; entry?: WeightEntry } | { kind: 'metric'; name: string; entry?: Measurement };

export const BodyEntryModal: React.FC<{ target: BodyEntryTarget | null; onClose: () => void }> = ({ target, onClose }) => {
  const { lang, unit, measurements, reloadFromIndexedDb } = useUserSettingsContext();
  const { confirmDelete } = useUiOverlay();
  const isCn = lang === Language.CN;
  const run = useSave();
  /** 退场动画里 target 已经是 null：留着上一个，标题和表单不闪 */
  const [shown, setShown] = useState<BodyEntryTarget>({ kind: 'weight' });
  const [value, setValue] = useState<number | null>(null);
  const [metricUnit, setMetricUnit] = useState('');
  const [date, setDate] = useState('');
  /** 体重这一格的数对应的精确 kg：编辑时是那一条的原值，切单位时是切之前换出来的（bodyWeightKg） */
  const anchorKg = useRef<number | null>(null);

  // 每次打开都重新填：渲染时就填好，输入框挂上时已经是对的数
  const [prev, setPrev] = useState<BodyEntryTarget | null>(null);
  if (target !== prev) {
    setPrev(target);
    if (target) {
      setShown(target);
      setDate(localYmd(target.entry ? new Date(target.entry.date) : new Date()));
      if (target.kind === 'weight') {
        anchorKg.current = target.entry?.weight ?? null;
        setValue(target.entry ? Number(formatBodyWeight(target.entry.weight, unit)) : null);
      } else {
        setValue(target.entry?.value ?? null);
        // 新记的跟这个指标最近一条用的单位走（腰围记 cm 的下次还是 cm）
        setMetricUnit((target.entry ?? latestByMetric(measurements).find(m => m.name === target.name))?.unit ?? '');
      }
    }
  }

  const { entry } = shown;

  const save = async () => {
    if (value == null || !date) return;
    const now = new Date();
    const batch = buildBodyBatch(
      {
        ymd: date,
        weight: shown.kind === 'weight' ? value : null,
        unit,
        anchorKg: anchorKg.current,
        // 只差大小写的并到已有那项（审查 C79）
        values: shown.kind === 'metric' ? [{ name: canonicalMetricName(measurements, shown.name), unit: metricUnit, value }] : [],
      },
      now,
      FITLOG_SOLO_USER_ID,
    );
    // 改旧的一条：还是那个 id；日期没动就保留原来的时刻
    const old = entry && { id: entry.id, date: moveToLocalDay(entry.date, notAfterToday(date, now)) };
    const write = () =>
      batch.weight ? db.save('weightLogs', { ...batch.weight, ...old }) : db.save('custom_metrics', { ...batch.rows[0], ...old });
    if (!(await run(write, reloadFromIndexedDb))) return;
    scheduleDebouncedFitlogPush();
    onClose();
  };

  const remove = async () => {
    if (!entry) return;
    const day = localYmd(new Date(entry.date));
    const ok = await confirmDelete({
      name:
        shown.kind === 'weight'
          ? `${isCn ? '体重' : 'Body weight'} ${formatBodyWeight(shown.entry!.weight, unit)} ${unitText(unit)}`
          : `${shown.name} ${shown.entry!.value} ${shown.entry!.unit}`.trim(),
      impact: isCn ? `只删 ${day} 记的这一条。` : `Only the entry logged on ${day} is removed.`,
    });
    if (!ok) return;
    if (!(await run(() => db.delete(shown.kind === 'weight' ? 'weightLogs' : 'custom_metrics', entry.id), reloadFromIndexedDb))) return;
    scheduleDebouncedFitlogPush();
    onClose();
  };

  /** 单位键切之前：把已填的体重换成新单位下的写法 */
  const convert = (next: 'kg' | 'lbs') => {
    if (value == null) return;
    anchorKg.current = bodyWeightKg(value, unit, anchorKg.current);
    setValue(Number(formatBodyWeight(anchorKg.current, next)));
  };

  const title =
    shown.kind === 'weight'
      ? entry
        ? isCn ? '编辑体重' : 'Edit weight'
        : translations.logWeight[lang]
      : entry
        ? isCn ? `编辑${shown.name}` : `Edit ${shown.name}`
        : isCn ? `记录${shown.name}` : `Log ${shown.name}`;

  return (
    <Modal
      isOpen={!!target}
      onClose={onClose}
      title={title}
      size="sm"
      dismissOnScrim={false}
      testId="body-entry"
      footer={
        <ModalFooter
          cancelLabel={translations.cancel[lang]}
          confirmLabel={translations.save[lang]}
          onCancel={onClose}
          onConfirm={save}
          confirmDisabled={value == null || !date}
          confirmTestId="body-entry-save"
        />
      }
    >
      <div className="space-y-4">
        {shown.kind === 'weight' ? (
          // 体重是「数据」，走 data-lg 数字字体而不是普通输入框字号（§3）
          <label className="flex items-center gap-3 px-4 py-3 bg-inset border border-divider rounded-control focus-within:border-accent">
            <Scale size={20} strokeWidth={1.75} className="text-tertiary flex-shrink-0" />
            <ScrubNumber
              // 切了单位重新挂一次：autoFocus 把焦点和键盘拿回来，接着就能打新单位下的数
              key={unit}
              value={value}
              onCommit={setValue}
              allowEmpty
              live
              min={bodyweightRangeD(unit)[0]}
              max={bodyweightRangeD(unit)[1]}
              decimals={1}
              steps={[0.1, 0.5]}
              placeholder="0.0"
              autoFocus
              ariaLabel={unitText(unit)}
              fill
              className="flex-1"
              inputClassName="text-data-lg font-mono placeholder:text-tertiary"
            />
            <UnitKey onSwitch={convert} />
          </label>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="ui-section-label block mb-1">{isCn ? '数值' : 'Value'}</span>
              <ScrubNumber
                value={value}
                onCommit={setValue}
                allowEmpty
                live
                rejectInvalid
                decimals={1}
                steps={[0.1, 0.5]}
                placeholder="0.0"
                ariaLabel={isCn ? '数值' : 'Value'}
                fill
                className="ui-input"
              />
            </div>
            <div>
              <span className="ui-section-label block mb-1">{isCn ? '单位' : 'Unit'}</span>
              {/* 新记一条跟这一项的单位走、不给改（一条写成别的单位，曲线和变化量就断开，审查 I-07）；
                  改旧记录时留着能改：记错单位的那一条靠这里纠正 */}
              {entry ? (
                <input
                  className="ui-input"
                  value={metricUnit}
                  onChange={e => setMetricUnit(e.target.value)}
                  placeholder="cm"
                  autoCapitalize="off"
                />
              ) : (
                <div className="ui-input text-secondary" data-testid="measure-unit-fixed">{metricUnit || '—'}</div>
              )}
            </div>
          </div>
        )}
        <DateField isCn={isCn} value={date} onChange={setDate} testId={shown.kind === 'weight' ? 'weight-date' : 'measure-date'} />
        {/* 删除只在这里：历史列表里一行一个删除键，点偏一下就没了（2026-11-16 丢过一条） */}
        {entry && (
          <button
            type="button"
            onClick={remove}
            className="tap-44 flex items-center gap-1.5 text-small font-medium text-secondary"
            data-testid="body-entry-delete"
          >
            <Trash2 size={14} /> {isCn ? '删除这条' : 'Delete entry'}
          </button>
        )}
      </div>
    </Modal>
  );
};
