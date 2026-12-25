/**
 * 动作（或做法）改成带正负以后问一次：以前没号的组是辅助还是负重（规则 9）。
 * 常挂在 App 上，不管从哪个入口改的器材 / 阻力（动作设置、做法、动作面板、器材库）。
 * 整批补号落在点答案的那一步里，撤销一次全回去。
 */
import React, { useEffect, useState } from 'react';
import { Language, type Exercise, type WorkoutSession } from '../../../types';
import { db } from '../../../services/db';
import { scheduleDebouncedFitlogPush } from '../../../services/fitlogSyncScheduler';
import { useExercisePrefs } from '../../contexts/ExercisePrefsContext';
import { useUiOverlay } from '../../contexts/UiOverlayContext';
import { useWorkoutContext } from '../../contexts/WorkoutContext';
import { useSave } from '../../hooks/useSave';
import { signLegacySets } from '../../utils/load';
import { loadWord } from '../../utils/setWrite';
import { plural } from '../../utils/format';
import { panelBtn } from '../ComboFrame';
import { Modal } from '../Modal';

export const LegacySignAsk: React.FC<{
  lang: Language;
  bench: WorkoutSession;
  /** 在练的那场（工作台上，或编辑时放在一边）：它跟着工作台落盘，不整批写 */
  liveId: string | undefined;
  /** 工作台、放在一边的那场、编辑时的原样一起改 */
  mapBenches: (fn: (w: WorkoutSession) => WorkoutSession) => void;
}> = ({ lang, bench, liveId, mapBenches }) => {
  const isCn = lang === Language.CN;
  const { signedLoadOf, takeSignEdit, stableIdOf, resolveName } = useExercisePrefs();
  const { workouts, refreshFromDb } = useWorkoutContext();
  const { toast } = useUiOverlay();
  const save = useSave();
  const [ask, setAsk] = useState<{ keys: Set<string>; sets: number; name: string } | null>(null);

  // 只在 signedLoadOf 换了的时候比（改动落地的那次渲染）
  useEffect(() => {
    const before = takeSignEdit();
    if (!before) return;
    const keys = new Set<string>();
    const actions = new Set<string>();
    let name = '';
    const flipped = (ex: Exercise) => {
      if (before(ex) || !signedLoadOf(ex)) return false;
      keys.add(stableIdOf(ex));
      name = resolveName(ex.name);
      actions.add(name);
      return true;
    };
    const { sets } = signLegacySets([bench, ...workouts.filter(w => w.id !== bench.id)], flipped, 'assisted');
    if (!sets) return;
    // 一下翻了好几个动作（器材库改阻力）：各动作的旧组未必是同一种，只说一声不批量改
    if (actions.size > 1) {
      toast(
        isCn
          ? `${actions.size} 个动作改成分辅助和负重记了，以前的组没动（按负重算）`
          : `${actions.size} exercises now record assisted / weighted. Earlier sets are unchanged (counted as weighted)`,
        'info',
      );
      return;
    }
    setAsk({ keys, sets, name });
  }, [signedLoadOf]);

  const answer = async (mode: 'assisted' | 'weighted') => {
    if (!ask) return;
    const hit = (ex: Exercise) => ask.keys.has(stableIdOf(ex));
    const stamp = new Date().toISOString();
    // 正在编辑的旧训练照样写：这一问答的是全部历史，不跟着放弃修改一起丢
    const rows = signLegacySets(workouts.filter(w => w.id !== liveId), hit, mode).rows.map(w => ({ ...w, updatedAt: stamp }));
    // 历史写成了才改工作台、关弹窗：没写成的话两边口径不一样，这一问也不会再来第二次
    if (!(await save(() => db.saveMany('workouts', rows), refreshFromDb))) return;
    mapBenches(w => signLegacySets([w], hit, mode).rows[0] ?? w);
    setAsk(null);
    if (rows.length) scheduleDebouncedFitlogPush();
  };

  return (
    <Modal
      isOpen={!!ask}
      onClose={() => setAsk(null)}
      title={ask ? (isCn ? `以前的 ${ask.sets} 组怎么算？` : `How should ${ask.sets} earlier ${plural(ask.sets, 'set')} count?`) : undefined}
      size="sm"
      layer="confirm"
      testId="legacy-sign-ask"
      showCloseButton={false}
      dismissOnScrim={false}
    >
      {ask && (
        <div className="space-y-2">
          <p className="text-body text-secondary">
            {isCn
              ? `「${ask.name}」以前记的这些重量没写是辅助还是负重，不改就按负重算。`
              : `These ${ask.name} sets don't say assisted or weighted. Left as is, they count as weighted.`}
          </p>
          <button type="button" className={panelBtn} onClick={() => void answer('assisted')} data-testid="legacy-sign-assisted">
            {loadWord(-1, isCn)}
          </button>
          <button type="button" className={panelBtn} onClick={() => void answer('weighted')} data-testid="legacy-sign-weighted">
            {loadWord(1, isCn)}
          </button>
          <button type="button" className={panelBtn} onClick={() => setAsk(null)}>
            {isCn ? '先不改' : 'Leave as is'}
          </button>
        </div>
      )}
    </Modal>
  );
};
