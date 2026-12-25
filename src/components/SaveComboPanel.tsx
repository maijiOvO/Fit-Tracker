/**
 * 「存为动作组合」的确认面板（2026-12-06 用户定）：时间线上练过的一场、日程里的一份计划，存之前先让人挑要哪些动作。
 * 默认全选；名字预填来源的名字，可改可空。点「存为动作组合」才存，取消 / 点遮罩 / 返回键什么都不存。
 * 只选一个也能存（能开练、能排到某天，只是不成框）。
 */
import React, { useState } from 'react';
import { Check } from 'lucide-react';
import type { ScheduledExercise } from '../../types';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useComboItems } from '../hooks/useAltComboCollector';
import { cardMembers, comboNameClash } from '../utils/altCombos';
import { newTemplate, planRev } from '../utils/planBench';
import { ComboNameTaken, Panel } from './ComboFrame';
import { NAME_MAX } from '../utils/format';
import { COMBO_MAX } from '../utils/workbench';

interface Props {
  isCn: boolean;
  title: string;
  /** 来源的备注（跟着存进去） */
  notes?: string;
  rows: ScheduledExercise[];
  onSave: (title: string, rows: ScheduledExercise[]) => void;
  onClose: () => void;
}

export const SaveComboPanel: React.FC<Props> = ({ isCn, title, notes, rows, onSave, onClose }) => {
  const { resolveName, variantIdOf, variantTag } = useExercisePrefs();
  const items = useComboItems();
  const [name, setName] = useState(title);
  /** 没勾的行（按下标认：同一个动作在这一场里可以出现两次） */
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const picked = rows.filter((_, i) => !off.has(i));
  // 热身行不算组合的成员（planBench.comboRows）
  const members = picked.filter(r => !r.warm).length;
  const tooMany = members > COMBO_MAX;
  // 和已有的一模一样那份不算撞名：照常点下去，由保存那边说「已经有一个一样的」
  const draft = newTemplate({ title: name, notes }, picked, '', '');
  const taken = comboNameClash(
    items.filter(x => !x.tpl || planRev(x.tpl) !== planRev(draft)),
    name,
    { members: cardMembers(picked.filter(r => !r.warm), resolveName, variantIdOf), saving: true },
  );
  const toggle = (i: number) =>
    setOff(prev => {
      const next = new Set(prev);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  return (
    <Panel
      title={isCn ? '存为动作组合' : 'Save as a combo'}
      subtitle={isCn ? '默认全选，点一行去掉不要的' : 'Everything is selected; tap a row to leave it out.'}
      onClose={onClose}
      cancel={isCn ? '取消' : 'Cancel'}
      testId="save-combo-panel"
    >
      <input
        className="ui-input w-full font-semibold"
        value={name}
        onChange={e => setName(e.target.value)}
        placeholder={isCn ? '给这个组合起个名字（可不填）' : 'Name this combo (optional)'}
        maxLength={NAME_MAX}
        enterKeyHint="done"
        onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
        data-testid="save-combo-name"
      />
      {taken && <ComboNameTaken isCn={isCn} name={name} />}
      <div className="rounded-card border border-divider bg-card divide-y divide-divider overflow-hidden">
        {rows.map((r, i) => {
          const on = !off.has(i);
          return (
            <button
              key={i}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(i)}
              className="w-full min-h-[48px] px-3.5 flex items-center gap-3 text-left active:bg-card-hover"
              data-testid="save-combo-row"
            >
              <span
                className={`w-5 h-5 flex-shrink-0 rounded-chip border flex items-center justify-center ${
                  on ? 'bg-accent border-transparent text-on-accent' : 'border-divider text-transparent'
                }`}
              >
                <Check size={14} strokeWidth={3} />
              </span>
              <span className={`flex-1 min-w-0 truncate text-small font-semibold ${on ? 'text-primary' : 'text-tertiary'}`}>
                {variantTag(r) && <span className="variant-tag">{variantTag(r)}</span>}
                {resolveName(r.name)}
              </span>
              {r.warm && <span className="flex-shrink-0 text-xs text-tertiary">{isCn ? '热身' : 'Warm-up'}</span>}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        disabled={picked.length === 0 || tooMany || taken}
        onClick={() => onSave(name.trim(), picked)}
        className="w-full min-h-[48px] px-4 rounded-card bg-accent text-on-accent text-small font-bold flex items-center justify-center disabled:opacity-40 active:scale-press-sm transition"
        data-testid="save-combo-confirm"
      >
        {tooMany
          ? isCn ? `最多 ${COMBO_MAX} 个动作（现在选了 ${members} 个）` : `Up to ${COMBO_MAX} exercises (${members} picked)`
          : isCn ? `存为动作组合（${picked.length} 个动作）` : `Save combo (${picked.length})`}
      </button>
    </Panel>
  );
};
