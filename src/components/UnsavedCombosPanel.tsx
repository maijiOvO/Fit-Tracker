/**
 * 结束训练时问一次：这一场里没起名、也对不上任何一个存过的组合，要不要留（2026-12-08 用户定）。
 * 名字＝要留：填了名字的那几个带着名字入册，收录把它们带进动作组合清单（utils/altCombos）；没填的只记在这一场里。
 * 关掉（取消、点遮罩、返回键）＝回到训练，不结束。哪些组合要问由 unsavedCombos 定。
 */
import React, { useRef, useState } from 'react';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { NAME_MAX } from '../utils/format';
import type { AltMember } from '../../services/appPrefs';
import { ComboNameTaken } from './ComboFrame';
import { Panel, panelBtn } from './Panel';

interface Props {
  isCn: boolean;
  combos: { gid: string; members: AltMember[] }[];
  /** 这个名字被存过的组合、或这一场里别的框占了没有 */
  nameTaken: (name: string) => boolean;
  /** 结束训练。names：组 id → 起的名字，只有填了的；空的＝一个都不存 */
  onFinish: (names: Record<string, string>) => void;
  onClose: () => void;
  /** 在训练页点的结束：取消键叫「回到训练」；从首页结束进行中的训练时它只是取消 */
  fromWorkout: boolean;
}

export const UnsavedCombosPanel: React.FC<Props> = ({ isCn, combos, nameTaken, onFinish, onClose, fromWorkout }) => {
  const { liftKey } = useExercisePrefs();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const names: Record<string, string> = {};
  /** 撞名的那几格：撞已有的，或者撞上面某一格填的 */
  const taken = new Set<string>();
  for (const { gid } of combos) {
    const n = (drafts[gid] ?? '').trim();
    if (!n) continue;
    if (nameTaken(n) || Object.values(names).includes(n)) taken.add(gid);
    names[gid] = n;
  }
  const ready = Object.keys(names).length > 0 && taken.size === 0;
  const many = combos.length > 1;
  return (
    <Panel
      title={isCn ? (many ? '这几个组合要留着吗' : '这个组合要留着吗') : many ? 'Keep these combos?' : 'Keep this combo?'}
      subtitle={
        isCn
          ? `起了名字的收进「动作组合」，以后可以整组带进训练${many ? '；没起名的只记在这一场里' : ''}`
          : `Named combos go to your Combos list so you can add them as a set later${many ? '; unnamed ones stay in this workout only' : ''}`
      }
      onClose={onClose}
      cancel={fromWorkout ? (isCn ? '回到训练' : 'Resume workout') : isCn ? '取消' : 'Cancel'}
      testId="unsaved-combos-panel"
    >
      <form
        className="space-y-2"
        onSubmit={e => {
          e.preventDefault();
          if (ready) onFinish(names);
        }}
      >
        {combos.map(({ gid, members }, i) => (
          <label key={gid} className="block space-y-1">
            <span className="block px-2 text-xs font-medium text-secondary">
              {members.map(m => liftKey(m)).join(' ⇄ ')}
            </span>
            <input
              ref={el => {
                inputs.current[i] = el;
              }}
              autoFocus={i === 0}
              value={drafts[gid] ?? ''}
              onChange={e => setDrafts(d => ({ ...d, [gid]: e.target.value }))}
              maxLength={NAME_MAX}
              // 回车在前几格是去下一格，最后一格回车才提交（不然填完第一个名字回车就把训练结束了）
              enterKeyHint={i < combos.length - 1 ? 'next' : 'done'}
              onKeyDown={e => {
                if (e.key !== 'Enter' || i >= combos.length - 1) return;
                e.preventDefault();
                inputs.current[i + 1]?.focus();
              }}
              placeholder={isCn ? '组合的名字' : 'Combo name'}
              className="w-full min-h-[48px] px-4 rounded-card bg-card border border-divider text-body text-primary outline-none focus:border-accent placeholder:text-tertiary"
              data-testid="unsaved-combo-name"
            />
            {taken.has(gid) && <ComboNameTaken isCn={isCn} name={names[gid]} />}
          </label>
        ))}
        <button type="submit" disabled={!ready} className={`${panelBtn} justify-center`} data-testid="unsaved-combos-save">
          {isCn ? '留下组合，结束训练' : many ? 'Keep combos, end workout' : 'Keep combo, end workout'}
        </button>
        <button type="button" onClick={() => onFinish({})} className={`${panelBtn} justify-center`} data-testid="unsaved-combos-skip">
          {isCn ? '组合不留，结束训练' : many ? 'Drop combos, end workout' : 'Drop combo, end workout'}
        </button>
      </form>
    </Panel>
  );
};
