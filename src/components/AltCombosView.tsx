/**
 * 计划页「动作组合」子页：常放在一起练的一套动作（2026-12-06 用户定：原来的「模板」和「动作组合」是同一种东西，合成这一页）。
 * 列表见 utils/altCombos.comboItems —— 存在计划表里的一份（status 'template'，能带逐组目标、做法、热身、备注），
 * 加上训练里组合着练过、自动收录进清单的（appPrefs.altCombos）。每一条都能开练、排到某天、添加动作时整个带进训练。
 * 收录的那些一动手（开练 / 排到某天 / 编辑）就存成计划表里的一份（saved），之后的事都落在那一份上。
 *
 * 浏览时卡片上没有改东西的控件（用户定：没有修改意图时不能误触）：改名、调先后（长按拖）、移出、删除在「编辑」面板里，
 * 每一步立即保存；加动作、排逐组目标进训练页的计划模式。删组合先确认（规则 1）；名字不能和别的组合重复（规则 18）。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarPlus, ListPlus, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { Language, ScheduledExercise, ScheduledWorkout } from '../../types';
import { translations } from '../../translations';
import { appPrefsNow } from '../../services/appPrefs';
import { useExercisePrefs, useScheduleContext, useUiOverlay, useUserSettingsContext } from '../contexts';
import { useNotSaved } from '../hooks/useSave';
import { useComboItems } from '../hooks/useAltComboCollector';
import { useCardReorder } from '../hooks/useCardReorder';
import { useDoneWorkouts } from '../hooks/useLiftSummaries';
import { useToday } from '../hooks/useToday';
import { comboItems, comboNameClash, comboTrainedAt, dropAltCombo, hideAltCombosOf, type ComboItem } from '../utils/altCombos';
import { monthDay } from '../utils/dateUtils';
import { NAME_MAX, plural } from '../utils/format';
import { haptic, H } from '../utils/haptics';
import { cleanPlanExercise, linkPlanRow } from '../utils/load';
import { looseRows, newPlanId, newTemplate, planBodyParts, type PlanEntry } from '../utils/planBench';
import { ComboNameTaken, Panel, panelBtn } from './ComboFrame';
import { LongPressAffordance } from './LongPressAffordance';
import { NameEdit } from './NameEdit';
import { PlanRowList } from './PlanRowList';
import { ReorderStrip } from './ReorderStrip';
import { removeTapOk } from '../utils/tap';

interface Props {
  lang: Language;
  unit: 'kg' | 'lbs';
  onStart: (comboId: string) => void;
  onEditPlan: (schedule: ScheduledWorkout | null, date: string, entry?: PlanEntry) => void;
}

const action =
  'min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-btn text-primary border border-divider text-small font-medium active:scale-press-sm transition [&>svg]:text-accent';

/** 一个组合的编辑面板：名字、成员（长按一行抬起后上下拖＝调先后，同编辑部位的列表）、移出、删除；加动作和逐组目标进计划模式 */
const ComboEditor: React.FC<{
  isCn: boolean;
  combo: ScheduledWorkout;
  label: (row: ScheduledExercise) => string;
  deleted: (row: ScheduledExercise) => boolean;
  onRestore: (row: ScheduledExercise) => void;
  nameTaken: (name: string) => boolean;
  onRename: (name: string) => void;
  /** 不算热身的成员改成这样（热身的行原样留在前面） */
  onMembers: (rows: ScheduledExercise[]) => void;
  onOpenBench: () => void;
  onDelete: () => void;
  onClose: () => void;
}> = ({ isCn, combo, label, deleted, onRestore, nameTaken, onRename, onMembers, onOpenBench, onDelete, onClose }) => {
  const members = combo.exercises.filter(r => !r.warm);
  const warm = combo.exercises.length - members.length;
  const [draft, setDraft] = useState(combo.title ?? '');
  const taken = nameTaken(draft);
  const reorder = useCardReorder({
    count: members.length,
    onReorder: (from, to) => {
      const next = members.filter((_, i) => i !== from);
      next.splice(to, 0, members[from]);
      onMembers(next);
    },
  });
  return (
    <Panel
      title={isCn ? '编辑组合' : 'Edit combo'}
      subtitle={isCn ? '长按一行拖动调先后，改了就存' : 'Hold a row to reorder. Changes save as you go.'}
      onClose={onClose}
      cancel={isCn ? '完成' : 'Done'}
      testId="combo-editor"
    >
      <NameEdit isCn={isCn}>
        <input
          className="ui-input flex-1 min-w-0 font-semibold"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={() => !taken && draft.trim() !== (combo.title ?? '') && onRename(draft.trim())}
          placeholder={isCn ? '给这个组合起个名字（可不填）' : 'Name this combo (optional)'}
          maxLength={NAME_MAX}
          enterKeyHint="done"
          data-testid="combo-name-input"
        />
      </NameEdit>
      {taken && <ComboNameTaken isCn={isCn} name={draft} />}
      <div className="rounded-card border border-divider bg-card divide-y divide-divider overflow-hidden">
        <ReorderStrip strip={reorder.strip} rows={members.map(m => ({ kind: 'item' as const, label: label(m) }))} />
        {members.map((m, i) => (
          <div
            key={m.id}
            ref={reorder.itemRef(i)}
            className={`relative min-h-[50px] pl-3.5 pr-1.5 flex items-center gap-2 touch-pan-y select-none${reorder.draggingIdx === i ? ' reorder-lifted' : ''}`}
            {...reorder.handleProps(i)}
            data-testid="combo-row"
          >
            <LongPressAffordance
              active={reorder.pressingIdx === i}
              hint={reorder.hintingIdx === i}
              label={isCn ? '拖动排序' : 'Drag to reorder'}
              hintLabel={isCn ? '按住拖动排序' : 'Hold to reorder'}
              drawMs={reorder.drawMs}
              placement="down"
            />
            <span className="w-5 flex-shrink-0 font-mono text-label text-tertiary tabular-nums">{i + 1}</span>
            <span className="flex-1 min-w-0 truncate py-3 text-small font-semibold text-primary">{label(m)}</span>
            {deleted(m) && (
              <>
                <span className="flex-shrink-0 text-micro font-bold text-tertiary">{isCn ? '已删除' : 'Deleted'}</span>
                <button type="button" onClick={() => onRestore(m)} className="tap-44 flex-shrink-0 px-1 text-small font-medium text-primary active:opacity-60">
                  {isCn ? '恢复' : 'Restore'}
                </button>
              </>
            )}
            {/* 最后一个不给移出：要去掉就删整个组合 */}
            <button
              type="button"
              disabled={members.length <= 1}
              // 移出后下一行补到指下：连点的第二下不再移出它（X3-02）
              onClick={e => removeTapOk(e) && onMembers(members.filter((_, j) => j !== i))}
              aria-label={isCn ? '移出这个组合' : 'Remove from combo'}
              className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-control text-secondary disabled:text-tertiary disabled:opacity-40 active:bg-card-hover"
              data-testid="combo-remove-member"
            >
              <X size={16} />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={onOpenBench}
          className="w-full min-h-[48px] px-3.5 flex items-center gap-1.5 text-small font-bold text-accent active:bg-card-hover"
          data-testid="combo-open-bench"
        >
          <ListPlus size={15} strokeWidth={2.25} />
          {isCn ? '添加动作、排每组的目标' : 'Add exercises, set targets'}
        </button>
      </div>
      {warm > 0 && (
        <p className="px-2 text-xs text-tertiary">
          {isCn ? `另有 ${warm} 个热身动作，在「添加动作、排每组的目标」里改` : `Plus ${warm} ${plural(warm, 'warm-up exercise')}; edit them under "Add exercises, set targets"`}
        </p>
      )}
      <button type="button" className={panelBtn} onClick={onDelete} data-testid="combo-delete">
        <Trash2 size={16} className="text-tertiary" />
        {isCn ? '删除这个组合' : 'Delete this combo'}
      </button>
    </Panel>
  );
};

export const AltCombosView: React.FC<Props> = ({ lang, unit, onStart, onEditPlan }) => {
  const isCn = lang === Language.CN;
  const { changeAppPrefs } = useUserSettingsContext();
  const { templates, addSchedule, updateSchedule, deleteSchedule } = useScheduleContext();
  const { resolveName, variantIdOf, variantTag, findExerciseDef, isDeletedName, restoreLibraryExercise } = useExercisePrefs();
  const { confirmDelete } = useUiOverlay();
  const notSaved = useNotSaved();
  const todayKey = useToday();
  const items = useComboItems();
  const { workouts } = useDoneWorkouts();
  const trained = useMemo(() => comboTrainedAt(items, workouts, resolveName, variantIdOf), [items, workouts, resolveName, variantIdOf]);

  const label = (row: ScheduledExercise) => `${variantTag(row) ? `${variantTag(row)} ` : ''}${resolveName(row.name)}`;
  /** 收录的那一条在卡上列出来的行（只有名字和做法） */
  const memberRows = (item: ComboItem): ScheduledExercise[] =>
    item.entry.members.map((m, i) => ({
      id: `${item.key}#${i}`,
      name: m.name,
      category: 'STRENGTH',
      ...(m.variantId === undefined ? {} : { variantId: m.variantId }),
      ...(m.variantName ? { variantName: m.variantName } : {}),
    }));

  /**
   * 这一条在计划表里的那一份；收录的还没有就现存一份（时刻照清单里的，列表里不挪位置），清单那条标删除。
   * 没存上弹提示、返回 null。连点两下只存一份：第二下拿到的是第一下正在存的那一份。
   */
  const saving = useRef(new Map<string, Promise<ScheduledWorkout | null>>());
  const saved = (item: ComboItem): Promise<ScheduledWorkout | null> => {
    if (item.tpl) return Promise.resolve(item.tpl);
    const going = saving.current.get(item.key);
    if (going) return going;
    const p = store(item);
    saving.current.set(item.key, p);
    return p;
  };
  const store = async (item: ComboItem): Promise<ScheduledWorkout | null> => {
    const rows = memberRows(item).map((row, i) => cleanPlanExercise(linkPlanRow({ ...row, id: `r${i}` }, findExerciseDef(row.name))));
    const tpl = newTemplate({ title: item.entry.name }, rows, newPlanId(), new Date(item.entry.at).toISOString());
    try {
      await addSchedule(tpl);
    } catch (err) {
      notSaved(err);
      return null;
    } finally {
      // 存完就撤掉：留着的话撤销这次编辑之后，再点还是拿到那份已经没了的
      saving.current.delete(item.key);
    }
    changeAppPrefs({ altCombos: dropAltCombo(appPrefsNow().altCombos, item.key, Date.now()) });
    return tpl;
  };

  // 开练按 id 找存着的那一份（App 那边读的是计划表的 state）：刚存下的要等它进了列表再开
  const [starting, setStarting] = useState<string | null>(null);
  useEffect(() => {
    if (starting === null || !templates.some(t => t.id === starting)) return;
    setStarting(null);
    onStart(starting);
  }, [onStart, starting, templates]);

  const [editingId, setEditingId] = useState<string | null>(null);
  // 正编辑的那份没了（撤销、别处删掉）就算关了：不清的话一重做面板自己弹出来。刚存下还没进列表的不算没了
  const listedRef = useRef(templates);
  useEffect(() => {
    const was = listedRef.current;
    listedRef.current = templates;
    setEditingId(id => (id !== null && was.some(t => t.id === id) && !templates.some(t => t.id === id) ? null : id));
  }, [templates]);
  const editing = editingId !== null ? templates.find(t => t.id === editingId) : undefined;
  const write = (t: ScheduledWorkout, patch: Partial<ScheduledWorkout>) => void updateSchedule({ ...t, ...patch }).catch(notSaved);

  return (
    <div className="space-y-3" data-testid="combos-view">
      <div className="flex justify-end">
        <button
          onClick={() => onEditPlan(null, todayKey, { template: true })}
          data-testid="combo-add"
          className="tap-44 flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-btn text-primary border border-divider text-small font-medium active:scale-press-sm transition [&>svg]:text-accent"
        >
          <Plus size={16} strokeWidth={2} />
          {isCn ? '新建' : 'New'}
        </button>
      </div>

      {items.length === 0 ? (
        <div className="ui-card p-6 text-center text-tertiary text-small">
          {isCn
            ? '还没有动作组合。可以在这里新建，把日程里的计划、时间线上练过的一场存成组合；训练里给组合起了名字，结束后也会出现在这里。'
            : 'No combos yet. Create one here, save a plan or a past workout as a combo, or name a combo in a workout and it shows up here when you finish.'}
        </div>
      ) : (
        items.map(item => {
          const rows = item.tpl ? looseRows(item.tpl.exercises) : memberRows(item);
          return (
            <div key={item.key} className="ui-card p-4 space-y-3" data-testid="combo-item">
              {item.entry.name && (
                <h3 className="title-face text-lg text-primary leading-tight break-words" data-testid="combo-name">
                  {item.entry.name}
                </h3>
              )}
              {rows.length === 0 ? (
                <div className="text-xs text-tertiary">{translations.scheduleNoExercises[lang]}</div>
              ) : (
                <PlanRowList
                  rows={rows}
                  gym={item.tpl?.gym}
                  lang={lang}
                  unit={unit}
                  onRemove={row =>
                    void saved(item).then(t => {
                      if (!t) return;
                      const exercises = t.exercises.filter(r => resolveName(r.name) !== resolveName(row.name));
                      write(t, { exercises, bodyParts: planBodyParts(exercises) });
                    })
                  }
                />
              )}
              {item.tpl?.notes && <p className="text-xs text-secondary whitespace-pre-line">{item.tpl.notes}</p>}
              <div className="font-mono text-label text-tertiary tabular-nums">
                {isCn ? `${rows.length} 个动作 · ` : `${rows.length} ${plural(rows.length, 'exercise')} · `}
                {/* 照着练过的写「最近」练的那天；只存过、改过的写改动那天 */}
                {trained.has(item.key) ? (isCn ? '最近 ' : 'last ') : isCn ? '改于 ' : 'edited '}
                {monthDay(new Date(trained.get(item.key) ?? item.entry.at), isCn)}
              </div>
              {/* 次要样式：这一页每张卡都有这几颗，实心强调色留给右下角「开练」（一屏一个主操作） */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => void saved(item).then(t => t && setStarting(t.id))}
                  className={action}
                  data-testid="combo-start"
                >
                  <Play size={14} strokeWidth={2} />
                  {translations.scheduleStartSession[lang]}
                </button>
                <button
                  onClick={() => void saved(item).then(t => t && onEditPlan(null, todayKey, { from: t }))}
                  className={action}
                  data-testid="combo-schedule"
                >
                  <CalendarPlus size={14} strokeWidth={1.75} />
                  {isCn ? '排到某天' : 'Schedule'}
                </button>
                <button
                  type="button"
                  onClick={() => void saved(item).then(t => t && setEditingId(t.id))}
                  className="tap-44 ml-auto inline-flex items-center gap-1 px-2 text-small font-medium text-secondary active:opacity-60"
                  data-testid="combo-edit"
                >
                  <Pencil size={14} strokeWidth={2} />
                  {isCn ? '编辑' : 'Edit'}
                </button>
              </div>
            </div>
          );
        })
      )}

      {editing && (
        <ComboEditor
          isCn={isCn}
          combo={editing}
          label={label}
          deleted={row => isDeletedName(row.name)}
          onRestore={row => {
            const def = findExerciseDef(resolveName(row.name));
            if (def) restoreLibraryExercise(def.id);
          }}
          nameTaken={name => comboNameClash(items, name, { key: editing.id, was: editing.title })}
          onRename={name => write(editing, { title: name || undefined })}
          onMembers={members => {
            const exercises = [...editing.exercises.filter(r => r.warm), ...members];
            write(editing, { exercises, bodyParts: planBodyParts(exercises) });
          }}
          onOpenBench={() => {
            setEditingId(null);
            onEditPlan(editing, todayKey);
          }}
          onDelete={async () => {
            haptic(H.tap);
            const ok = await confirmDelete({
              name: editing.title?.trim() || editing.exercises.filter(r => !r.warm).map(label).join(' + '),
              impact: isCn ? '只删这个组合，练过的记录不受影响。' : 'Only the combo is removed. Your logged workouts stay.',
            });
            if (!ok) return;
            // 删成了再关、再动收录清单
            try {
              await deleteSchedule(editing.id);
            } catch (err) {
              notSaved(err);
              return;
            }
            setEditingId(null);
            const members = comboItems([editing], {}, resolveName, variantIdOf)[0].entry.members;
            changeAppPrefs({ altCombos: hideAltCombosOf(appPrefsNow().altCombos, members, editing.title?.trim(), Date.now()) });
          }}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
};
