/**
 * 结束训练时问一次：这一场里没起名、也对不上任何一个存过的组合，要不要留（2026-12-08 用户定）。
 * 名字＝要留：填了名字的那几个带着名字入册，收录把它们带进动作组合清单（utils/altCombos）；没填的只记在这一场里。
 * 关掉（取消、点遮罩、返回键）＝回到训练，不结束。哪些组合要问由 unsavedCombos 定。
 */
import React, { useState } from 'react';
import type { AltMember } from '../../services/appPrefs';
import { Panel, panelBtn } from './ComboFrame';

interface Props {
  isCn: boolean;
  combos: { gid: string; members: AltMember[] }[];
  /** 结束训练。names：组 id → 起的名字，只有填了的；空的＝一个都不存 */
  onFinish: (names: Record<string, string>) => void;
  onClose: () => void;
}

export const UnsavedCombosPanel: React.FC<Props> = ({ isCn, combos, onFinish, onClose }) => {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const names: Record<string, string> = {};
  for (const { gid } of combos) {
    const n = (drafts[gid] ?? '').trim();
    if (n) names[gid] = n;
  }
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
      cancel={isCn ? '回到训练' : 'Back to workout'}
      testId="unsaved-combos-panel"
    >
      <form
        className="space-y-2"
        onSubmit={e => {
          e.preventDefault();
          if (Object.keys(names).length) onFinish(names);
        }}
      >
        {combos.map(({ gid, members }, i) => (
          <label key={gid} className="block space-y-1">
            <span className="block px-2 text-xs font-medium text-secondary">
              {members.map(m => (m.variantName ? `${m.name}（${m.variantName}）` : m.name)).join(' ⇄ ')}
            </span>
            <input
              autoFocus={i === 0}
              value={drafts[gid] ?? ''}
              onChange={e => setDrafts(d => ({ ...d, [gid]: e.target.value }))}
              maxLength={30}
              enterKeyHint="done"
              placeholder={isCn ? '组合的名字' : 'Combo name'}
              className="w-full min-h-[48px] px-4 rounded-card bg-card border border-divider text-body text-primary outline-none focus:border-accent placeholder:text-tertiary"
              data-testid="unsaved-combo-name"
            />
          </label>
        ))}
        <button type="submit" disabled={!Object.keys(names).length} className={`${panelBtn} justify-center`} data-testid="unsaved-combos-save">
          {isCn ? '保存并结束训练' : 'Save and end workout'}
        </button>
        <button type="button" onClick={() => onFinish({})} className={`${panelBtn} justify-center`} data-testid="unsaved-combos-skip">
          {isCn ? '不保存，结束训练' : 'End without saving'}
        </button>
      </form>
    </Panel>
  );
};
