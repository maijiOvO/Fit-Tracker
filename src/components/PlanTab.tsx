/**
 * 训练计划 Tab —— 顶部标签在「日程」「模板」「交替组」「目标」之间切换
 */
import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Calendar, ClipboardList, Target, type LucideIcon } from 'lucide-react';
import { Goal, Language, ScheduledWorkout } from '../../types';
import { translations } from '../../translations';
import GoalsTab from './GoalsTab';
import ScheduleView from './ScheduleView';
import TemplatesView from './TemplatesView';
import AltCombosView, { type AltPickerHost } from './AltCombosView';
import { storage } from '../../services/appStorage';
import type { PlanEntry } from '../utils/planBench';

const SUB_VIEWS = ['schedule', 'templates', 'combos', 'goals'] as const;
type PlanSubView = (typeof SUB_VIEWS)[number];

const STORAGE_KEY = 'fitlog_plan_subview';

interface PlanTabProps {
  lang: Language;
  unit: 'kg' | 'lbs';
  onAddGoal: () => void;
  onEditGoal: (goal: Goal) => void;
  /** 从计划或模板开练 */
  onStartScheduledSession: (scheduleId: string) => void;
  /** 排计划 / 模板：打开训练页的计划模式（新建传 null 和选中的那天；entry 见 utils/planBench.PlanEntry） */
  onEditPlan: (schedule: ScheduledWorkout | null, date: string, entry?: PlanEntry) => void;
  /** 把一份计划存为模板 */
  onSavePlanAsTemplate: (plan: ScheduledWorkout) => void;
  /** 交替组子页的选动作弹层要开的 App 层弹窗 */
  altPickerHost: AltPickerHost;
}

const PlanTab: React.FC<PlanTabProps> = ({
  lang,
  unit,
  onAddGoal,
  onEditGoal,
  onStartScheduledSession,
  onEditPlan,
  onSavePlanAsTemplate,
  altPickerHost,
}) => {
  const isCn = lang === Language.CN;
  const [subView, setSubView] = useState<PlanSubView>(() => {
    const v = storage.getItem(STORAGE_KEY);
    return SUB_VIEWS.find(s => s === v) ?? 'schedule';
  });

  useEffect(() => {
    storage.setItem(STORAGE_KEY, subView);
  }, [subView]);

  const tabs: { id: PlanSubView; icon: LucideIcon; label: string }[] = [
    { id: 'schedule', icon: Calendar, label: translations.schedule[lang] },
    { id: 'templates', icon: ClipboardList, label: isCn ? '模板' : 'Templates' },
    { id: 'combos', icon: ArrowLeftRight, label: isCn ? '交替组' : 'Alt groups' },
    { id: 'goals', icon: Target, label: translations.goals[lang] },
  ];

  return (
    <div className="space-y-5 anim-tab-enter">
      {/* 不再有页面大标题：顶栏是整个 App 的刊名，首页 / 我的都没有页标题，只有这里多一个「训练计划」，
          和顶栏叠成两个标题（2026-10-22 界面审查）。底部导航已经标着当前页。
          这几个子页和首页「按时间 / 按动作」是同一种页内视图切换，做成同样的下划线标签。 */}
      <div
        role="tablist"
        aria-label={translations.scheduleViewSwitch[lang]}
        className="flex items-stretch border-b border-divider"
      >
        {tabs.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            role="tab"
            aria-selected={subView === id}
            onClick={() => setSubView(id)}
            data-testid={`plan-subview-${id}`}
            className={`flex-1 min-w-0 min-h-[44px] -mb-px flex items-center justify-center gap-1.5 border-b-2 text-small font-bold whitespace-nowrap transition-ui ${
              subView === id
                ? 'border-[color:var(--accent-text)] text-primary [&>svg]:text-accent'
                : 'border-transparent text-tertiary hover:text-primary'
            }`}
          >
            <Icon size={16} strokeWidth={1.75} className="shrink-0" />
            {label}
          </button>
        ))}
      </div>

      {subView === 'schedule' ? (
        <ScheduleView
          lang={lang}
          unit={unit}
          onStartScheduledSession={onStartScheduledSession}
          onEditPlan={onEditPlan}
          onSaveAsTemplate={onSavePlanAsTemplate}
        />
      ) : subView === 'templates' ? (
        <TemplatesView lang={lang} unit={unit} onStart={onStartScheduledSession} onEditPlan={onEditPlan} />
      ) : subView === 'combos' ? (
        <AltCombosView lang={lang} pickerHost={altPickerHost} />
      ) : (
        <GoalsTab lang={lang} onAddGoal={onAddGoal} onEditGoal={onEditGoal} />
      )}
    </div>
  );
};

export default PlanTab;
