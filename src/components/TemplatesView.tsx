/**
 * 计划页「模板」子页：不排日期、能反复用的一套动作（status 'template' 的计划行，见 utils/planBench）。
 * 开练＝照模板铺一场今天的训练，模板本身不变；排到某天＝照它新建一份计划（进计划模式选日期、保存）。
 * 新建和编辑用训练页的计划模式；计划卡和时间线上练过的训练也能存为模板。
 * 删除不问：全局撤销兜底（design-ink-and-paper §12.5）。
 */
import React from 'react';
import { CalendarPlus, Edit2, Play, Plus, Trash2 } from 'lucide-react';
import { Language, ScheduledWorkout } from '../../types';
import { translations } from '../../translations';
import { useScheduleContext } from '../contexts';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useToday } from '../hooks/useToday';
import type { PlanEntry } from '../utils/planBench';
import PlanRowList from './PlanRowList';

interface Props {
  lang: Language;
  unit: 'kg' | 'lbs';
  onStart: (templateId: string) => void;
  onEditPlan: (schedule: ScheduledWorkout | null, date: string, entry?: PlanEntry) => void;
}

const action =
  'min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-btn text-primary border border-divider text-small font-medium active:scale-press-sm transition [&>svg]:text-accent';

const TemplatesView: React.FC<Props> = ({ lang, unit, onStart, onEditPlan }) => {
  const isCn = lang === Language.CN;
  const { templates, deleteSchedule } = useScheduleContext();
  const { getTagName } = useExercisePrefs();
  const todayKey = useToday();

  return (
    <div className="space-y-3" data-testid="templates-view">
      <div className="flex items-center justify-between gap-3">
        <p className="text-small text-secondary">
          {isCn ? '常练的一套动作。可以直接开练，也可以排到某一天。' : 'Workouts you repeat. Start one now or put it on a day.'}
        </p>
        <button
          onClick={() => onEditPlan(null, todayKey, { template: true })}
          data-testid="template-add"
          className="tap-44 flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-control bg-btn text-primary border border-divider text-small font-medium active:scale-press-sm transition [&>svg]:text-accent"
        >
          <Plus size={16} strokeWidth={2} />
          {isCn ? '新建' : 'New'}
        </button>
      </div>

      {templates.length === 0 ? (
        <div className="ui-card p-6 text-center text-tertiary text-small">
          {isCn
            ? '还没有模板。可以在这里新建，也可以把日程里的计划、时间线上练过的一场存为模板。'
            : 'No templates yet. Create one here, or save a plan or a past workout as a template.'}
        </div>
      ) : (
        templates.map(t => (
          <div key={t.id} className="ui-card p-4 space-y-3" data-testid="template-item">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h4 className="font-semibold text-primary truncate">{t.title || (isCn ? '未命名模板' : 'Untitled template')}</h4>
                {t.bodyParts.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {t.bodyParts.map(tag => ({ tag, name: getTagName(tag) })).filter(p => p.name).map(p => (
                      <span key={p.tag} className="text-micro font-normal px-2 py-0.5 rounded-chip bg-inset text-secondary">
                        {p.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  onClick={() => onEditPlan(t, todayKey)}
                  aria-label={isCn ? '编辑模板' : 'Edit template'}
                  data-testid="template-edit"
                  className="tap-44 p-2 text-tertiary hover:text-accent hover:bg-accent-soft rounded-chip transition-colors"
                >
                  <Edit2 size={16} strokeWidth={1.75} />
                </button>
                <button
                  onClick={() => void deleteSchedule(t.id)}
                  aria-label={isCn ? '删除模板' : 'Delete template'}
                  data-testid="template-delete"
                  className="tap-44 p-2 text-tertiary active:bg-card-hover rounded-chip transition-colors"
                >
                  <Trash2 size={16} strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {t.exercises.length === 0 ? (
              <div className="text-xs text-tertiary">{translations.scheduleNoExercises[lang]}</div>
            ) : (
              <PlanRowList rows={t.exercises} lang={lang} unit={unit} />
            )}

            {t.notes && <p className="text-xs text-secondary whitespace-pre-line">{t.notes}</p>}

            {/* 次要样式：这一页每张卡都有这两颗，实心强调色留给右下角「开练」（一屏一个主操作） */}
            <div className="flex items-center gap-3 pt-1">
              <button onClick={() => onStart(t.id)} className={action} data-testid="template-start">
                <Play size={14} strokeWidth={2} />
                {translations.scheduleStartSession[lang]}
              </button>
              <button onClick={() => onEditPlan(null, todayKey, { from: t })} className={action} data-testid="template-schedule">
                <CalendarPlus size={14} strokeWidth={1.75} />
                {isCn ? '排到某天' : 'Schedule'}
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
};

export default TemplatesView;
