/**
 * 计划页「交替组」子页：交替组清单（appPrefs.altCombos）的管理 —— 新建、起名、加成员、调轮换的先后、移出成员、删除。
 * 训练里交替做过的会自动出现在这里（hooks/useAltComboCollector）；这里的每一条就是选动作时行下面列的搭配、点行连带的搭档。
 * 删除不问：全局撤销兜底（design-ink-and-paper §12.5）。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import { ExerciseDefinition, Language } from '../../types';
import { appPrefsNow, type AltMember } from '../../services/appPrefs';
import { useExercisePrefs, useUiOverlay, useUserSettingsContext } from '../contexts';
import { comboMembers, dropAltCombo, liveAltCombos, putAltCombo } from '../utils/altCombos';
import { monthDay } from '../utils/dateUtils';
import { haptic, H } from '../utils/haptics';
import { GroupNamePanel, Panel, panelBtn } from './AlternatingCard';
import { ExercisePickerSheet, type NewExercisePreset } from './ExercisePickerSheet';

/** 选动作弹层里要开的 App 层弹窗（新建动作只进动作库，建完在弹层里点它） */
export interface AltPickerHost {
  onCreateCustomExercise: (prefilledName?: string, preset?: NewExercisePreset) => void;
  onDeleteExercise: (id: string) => void;
  onOpenNote: (name: string) => void;
  onOpenMetrics: (name: string) => void;
}

interface Props {
  lang: Language;
  pickerHost: AltPickerHost;
}

const same = (a: AltMember, b: AltMember) => a.name === b.name && (a.variantId ?? '') === (b.variantId ?? '');

const AltCombosView: React.FC<Props> = ({ lang, pickerHost }) => {
  const isCn = lang === Language.CN;
  const { appPrefs, changeAppPrefs } = useUserSettingsContext();
  const { resolveName, variantIdOf, variantsOf, liftKey } = useExercisePrefs();
  const { toast } = useUiOverlay();
  const combos = useMemo(() => liveAltCombos(appPrefs.altCombos, resolveName, variantIdOf), [appPrefs.altCombos, resolveName, variantIdOf]);

  /** 弹层开着时正在凑的成员：sig＝往哪一条里加（null＝新建），kept＝打开时已有的那几个（弹层里点不掉） */
  const [picking, setPicking] = useState<{ sig: string | null; kept: number; cards: AltMember[] } | null>(null);
  const [memberFor, setMemberFor] = useState<{ sig: string; i: number } | null>(null);

  const label = (m: AltMember) => (m.variantId === undefined ? m.name : liftKey(m));
  /**
   * 写进清单：成员按现在的叫法和「同名才带做法」的口径重整一遍；重整后不够两个就不写。
   * 在存储里的现表上改（同 keyedPatch）：拉取、自动收录刚写进存储而这一页还没重读时，不拿旧的 state 把它们盖掉
   */
  const save = (sig: string | null, cards: AltMember[], rename?: { name: string }) => {
    const members = comboMembers(cards, resolveName, variantIdOf);
    const list = appPrefsNow().altCombos;
    // 改成员、调先后不动名字：把这一条原来的名字传回去
    const name = rename ? rename.name : sig !== null ? list[sig]?.name : undefined;
    if (members.length >= 2) changeAppPrefs({ altCombos: putAltCombo(list, sig, members, Date.now(), name) });
  };
  const [namingSig, setNamingSig] = useState<string | null>(null);
  const naming = namingSig !== null ? combos.find(c => c.sig === namingSig) : undefined;

  const pick = (ex: ExerciseDefinition, variantId: string | undefined) => {
    if (!picking) return;
    const name = resolveName(ex.name[lang]);
    const card: AltMember = variantId ? { name, variantId, variantName: variantsOf(name).find(v => v.id === variantId)?.name } : { name };
    const at = picking.cards.findIndex(c => same(c, card));
    if (at >= 0 && at < picking.kept) {
      toast(isCn ? `「${label(card)}」已经在这个交替组里了` : `"${label(card)}" is already in the group`, 'info');
      return;
    }
    // 这次加的再点一下＝取消（同训练页的弹层）
    setPicking({ ...picking, cards: at >= 0 ? picking.cards.filter((_, i) => i !== at) : [...picking.cards, card] });
  };

  const closePicker = () => {
    const p = picking;
    setPicking(null);
    if (!p || p.cards.length === p.kept) return;
    if (p.cards.length < 2) {
      toast(isCn ? '交替组至少要两个动作，这次没有保存' : 'A group needs at least two exercises; nothing was saved', 'info');
      return;
    }
    save(p.sig, p.cards);
  };

  // 弹层开着时 App 被切到后台（之后可能被系统回收）：这次选的够成组就先落下来，和关弹层同一条路；
  // 还不够两个的留在弹层里，回来接着选
  const closeRef = useRef(closePicker);
  closeRef.current = closePicker;
  const committable = !!picking && picking.cards.length >= 2 && picking.cards.length !== picking.kept;
  useEffect(() => {
    if (!committable) return;
    const onHide = () => {
      if (document.visibilityState === 'hidden') closeRef.current();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
    };
  }, [committable]);

  const addedCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of picking?.cards ?? []) {
      const key = c.name.toLowerCase();
      out[key] = (out[key] || 0) + 1;
      if (c.variantId) out[`${key}::${c.variantId}`] = (out[`${key}::${c.variantId}`] || 0) + 1;
    }
    return out;
  }, [picking]);

  const open = memberFor && combos.find(c => c.sig === memberFor.sig);
  const members = open ? open.entry.members : [];

  return (
    <div className="space-y-3" data-testid="alt-combos-view">
      <div className="flex items-center justify-between gap-3">
        <p className="text-small text-secondary">
          {isCn ? '交替着做的几个动作。选动作时可以整组带进训练或计划。' : 'Exercises you alternate. Pick one and the group can come along.'}
        </p>
        <button
          onClick={() => setPicking({ sig: null, kept: 0, cards: [] })}
          data-testid="alt-combo-add"
          className="tap-44 flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-btn text-primary border border-divider text-small font-medium active:scale-press-sm transition [&>svg]:text-accent"
        >
          <Plus size={16} strokeWidth={2} />
          {isCn ? '新建' : 'New'}
        </button>
      </div>

      {combos.length === 0 ? (
        <div className="ui-card p-6 text-center text-tertiary text-small">
          {isCn ? '还没有交替组。训练里把两个动作交替着做，结束后会自动出现在这里。' : 'No groups yet. Alternate two exercises in a workout and the group shows up here.'}
        </div>
      ) : (
        combos.map(({ sig, entry }) => (
          <div key={sig} className="ui-card p-4 space-y-3" data-testid="alt-combo-item">
            {entry.name && <h3 className="title-face text-lg text-primary leading-tight break-words" data-testid="alt-combo-name">{entry.name}</h3>}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
              {entry.members.map((m, i) => (
                <React.Fragment key={`${m.name}|${m.variantId ?? ''}`}>
                  {i > 0 && <span className="text-tertiary">⇄</span>}
                  <button
                    type="button"
                    onClick={() => setMemberFor({ sig, i })}
                    className="min-h-[36px] px-2.5 rounded-chip bg-inset border border-divider text-small font-semibold text-primary active:bg-card-hover transition-colors"
                    data-testid="alt-combo-member"
                  >
                    {label(m)}
                  </button>
                </React.Fragment>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-label text-tertiary tabular-nums">
                {isCn ? '最近' : 'Last'} {monthDay(new Date(entry.at), isCn)}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setNamingSig(sig)}
                  className="tap-44 inline-flex items-center gap-1 px-2 text-small font-medium text-secondary active:opacity-60"
                  data-testid="alt-combo-rename"
                >
                  <Pencil size={14} strokeWidth={2} />
                  {entry.name ? (isCn ? '改名' : 'Rename') : isCn ? '起名' : 'Name'}
                </button>
                <button
                  type="button"
                  onClick={() => setPicking({ sig, kept: entry.members.length, cards: entry.members })}
                  className="tap-44 inline-flex items-center gap-1 px-2 text-small font-medium text-secondary active:opacity-60"
                  data-testid="alt-combo-add-member"
                >
                  <Plus size={15} strokeWidth={2} />
                  {isCn ? '加动作' : 'Add'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic(H.tap);
                    changeAppPrefs({ altCombos: dropAltCombo(appPrefsNow().altCombos, sig, Date.now()) });
                  }}
                  className="tap-44 inline-flex items-center justify-center px-2 text-tertiary active:opacity-60"
                  aria-label={isCn ? '删除这个交替组' : 'Delete this group'}
                  data-testid="alt-combo-delete"
                >
                  <Trash2 size={16} strokeWidth={1.75} />
                </button>
              </div>
            </div>
          </div>
        ))
      )}

      {open && memberFor && members[memberFor.i] && (
        <Panel
          title={label(members[memberFor.i])}
          subtitle={isCn ? `第 ${memberFor.i + 1} 个 · 共 ${members.length} 个` : `${memberFor.i + 1} of ${members.length}`}
          onClose={() => setMemberFor(null)}
          cancel={isCn ? '取消' : 'Cancel'}
          testId="alt-combo-member-panel"
        >
          <div className="flex gap-2">
            {([-1, 1] as const).map(d => {
              const to = memberFor.i + d;
              return (
                <button
                  key={d}
                  type="button"
                  className={`${panelBtn} justify-center`}
                  disabled={to < 0 || to >= members.length}
                  onClick={() => {
                    const next = [...members];
                    [next[memberFor.i], next[to]] = [next[to], next[memberFor.i]];
                    // 只换先后：签名不变，面板跟着这个成员走
                    save(memberFor.sig, next);
                    setMemberFor({ sig: memberFor.sig, i: to });
                  }}
                >
                  {d < 0 ? <><ChevronLeft size={16} /> {isCn ? '左移' : 'Left'}</> : <>{isCn ? '右移' : 'Right'} <ChevronRight size={16} /></>}
                </button>
              );
            })}
          </div>
          {/* 剩两个时不给移出：一个动作不成组，要去掉就删整条 */}
          <button
            type="button"
            className={panelBtn}
            disabled={members.length <= 2}
            onClick={() => {
              save(memberFor.sig, members.filter((_, i) => i !== memberFor.i));
              setMemberFor(null);
            }}
            data-testid="alt-combo-remove-member"
          >
            <X size={16} className="text-tertiary" />
            {isCn ? '移出这个交替组' : 'Remove from group'}
          </button>
        </Panel>
      )}

      {naming && (
        <GroupNamePanel isCn={isCn} name={naming.entry.name ?? ''} onSave={name => save(naming.sig, naming.entry.members, { name })} onClose={() => setNamingSig(null)} />
      )}

      {/* 自己 portal 到 body：计划页外面包着 anim-tab-enter 的 transform，就地渲染 fixed 会按这一页定位 */}
      {createPortal(
        <ExercisePickerSheet
          open={!!picking}
          targetLabel={picking ? picking.cards.slice(0, picking.kept).map(label).join(' ⇄ ') || (isCn ? '新的交替组' : 'a new group') : null}
          onClose={closePicker}
          addedCounts={addedCounts}
          sessionAdded={picking ? picking.cards.length - picking.kept : 0}
          onPickExercise={pick}
          onCreateCustomExercise={pickerHost.onCreateCustomExercise}
          onDeleteExercise={pickerHost.onDeleteExercise}
          onOpenNote={pickerHost.onOpenNote}
          onOpenMetrics={pickerHost.onOpenMetrics}
        />,
        document.body,
      )}
    </div>
  );
};

export default AltCombosView;
