/**
 * 训练计划 Tab —— 顶部标签在「日程」「动作组合」「目标」之间切换
 */
import React, { useEffect, useState } from 'react';
import { Calendar, ClipboardList, Target, type LucideIcon } from 'lucide-react';
import { Language, ScheduledWorkout } from '../../types';
import { translations } from '../../translations';
import { GoalsTab } from './GoalsTab';
import { ScheduleView } from './ScheduleView';
import { AltCombosView } from './AltCombosView';
import { storage } from '../../services/appStorage';
import { PLAN_SUBVIEW_KEY } from '../utils/scheduleFocus';
import type { PlanEntry } from '../utils/planBench';

const SUB_VIEWS = ['schedule', 'combos', 'goals'] as const;
type PlanSubView = (typeof SUB_VIEWS)[number];


interface PlanTabProps {
  lang: Language;
  unit: 'kg' | 'lbs';
  /** 从计划或动作组合开练 */
  onStartScheduledSession: (scheduleId: string) => void;
  /** 排计划 / 动作组合：打开训练页的计划模式（新建传 null 和选中的那天；entry 见 utils/planBench.PlanEntry） */
  onEditPlan: (schedule: ScheduledWorkout | null, date: string, entry?: PlanEntry) => void;
  /** 把一份计划存为动作组合 */
  onSavePlanAsTemplate: (plan: ScheduledWorkout) => void;
}

const PlanTab: React.FC<PlanTabProps> = ({
  lang,
  unit,
  onStartScheduledSession,
  onEditPlan,
  onSavePlanAsTemplate,
}) => {
  const isCn = lang === Language.CN;
  const [subView, setSubView] = useState<PlanSubView>(() => {
    const v = storage.getItem(PLAN_SUBVIEW_KEY);
    // 'templates'：原来的「模板」子页，并进了动作组合
    return v === 'templates' ? 'combos' : (SUB_VIEWS.find(s => s === v) ?? 'schedule');
  });

  useEffect(() => {
    storage.setItem(PLAN_SUBVIEW_KEY, subView);
  }, [subView]);

  const tabs: { id: PlanSubView; icon: LucideIcon; label: string }[] = [
    { id: 'schedule', icon: Calendar, label: translations.schedule[lang] },
    { id: 'combos', icon: ClipboardList, label: isCn ? '动作组合' : 'Combos' },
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
      ) : subView === 'combos' ? (
        <AltCombosView lang={lang} unit={unit} onStart={onStartScheduledSession} onEditPlan={onEditPlan} />
      ) : (
        <GoalsTab lang={lang} />
      )}
    </div>
  );
};

export default PlanTab;
