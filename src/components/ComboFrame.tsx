/**
 * 动作组合的框（2026-12-06，替掉把几个动作合成一张卡的 AlternatingCard）。
 *
 * 组合只是把几张动作卡框在一起、起个名字：框里是一张张完整的 ExerciseCard（children），调重量、做法、历史、设置都在各自的卡上，
 * 这里一样都不重做。框自己只管七件事：名字、整组拖动（长按刊头）、往里添加动作、组排成轮换 / 逐个、整页收起 / 展开、拆开、全部删除。
 * 动作在组合里的先后、拖进拖出，走成员卡自己刊头上的长按（按动作排的位置条，NewWorkoutTab）。
 * 行序和指针的规则在 utils/workbench 文件头。
 */
import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronsDownUp, ChevronsUpDown, ListOrdered, MoreHorizontal, Pencil, Plus, Repeat, Scissors, Trash2 } from 'lucide-react';
import { useBackClose } from '../hooks/useBackClose';
import { useMenuDismiss } from '../hooks/useMenuDismiss';
import { LongPressAffordance } from './LongPressAffordance';
import { revealMenu } from './ExerciseCard';
import { COMBO_MAX } from '../utils/workbench';
import { haptic, H } from '../utils/haptics';
import { NAME_MAX, plural } from '../utils/format';

export const panelBtn =
  'w-full min-h-[48px] px-4 rounded-card bg-card border border-divider text-small font-bold text-primary flex items-center gap-2.5 active:bg-card-hover transition-colors disabled:opacity-40';

/** 底部面板（同添加动作弹层里的动作面板：bg-inset + 全宽 bg-card 描边按钮）；训练页「组合到…」、起名都用它 */
export const Panel: React.FC<{ title: string; subtitle?: string; onClose: () => void; cancel: string; children: React.ReactNode; testId?: string }> = ({
  title,
  subtitle,
  onClose,
  cancel,
  children,
  testId,
}) => {
  // 只在开着时渲染：挂上就登记一层，返回键先关它
  useBackClose(true, onClose);
  // 自己 portal 到 body：会被渲染进训练页 anim-tab-enter 的 transform 包装层（§7.1），就地渲染时 fixed 按整页定位、
  // 还被 z-40 的底栏压住（点「取消」会点中底栏）
  return createPortal(
    <div className="fixed inset-0 z-[90] bg-scrim flex items-end sm:items-center justify-center anim-fade" onClick={onClose} data-testid={testId}>
      <div
        className="bg-inset border-t sm:border border-divider w-full sm:max-w-sm max-h-[88%] overflow-y-auto rounded-t-sheet sm:rounded-card p-4 space-y-2 shadow-overlay"
        style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
        onClick={e => e.stopPropagation()}
      >
        <p className="px-2 pb-1 text-small font-semibold text-primary">
          {title}
          {subtitle && <span className="block text-xs font-medium text-tertiary">{subtitle}</span>}
        </p>
        {children}
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[48px] px-4 rounded-card text-small font-bold text-secondary flex items-center justify-center active:bg-card-hover transition-colors"
        >
          {cancel}
        </button>
      </div>
    </div>,
    document.body,
  );
};

/** 起名撞上别的组合时写在输入框下面（规则 18：名字不能重复，撞上不让存） */
export const ComboNameTaken: React.FC<{ isCn: boolean; name: string }> = ({ isCn, name }) => (
  <p className="px-2 text-xs font-medium text-danger" role="alert" data-testid="combo-name-taken">
    {isCn ? `已经有叫「${name.trim()}」的动作组合，换个名字` : `A combo named "${name.trim()}" already exists. Pick another name.`}
  </p>
);

/** 给动作组合起名（训练页的框；计划页的组合清单在编辑面板里就地改）。存空的＝去掉名字 */
const GroupNamePanel: React.FC<{ isCn: boolean; name: string; nameTaken: (name: string) => boolean; onSave: (name: string) => void; onClose: () => void }> = ({ isCn, name, nameTaken, onSave, onClose }) => {
  const [draft, setDraft] = useState(name);
  const taken = nameTaken(draft);
  return (
    <Panel
      title={isCn ? '给这个组合起个名字' : 'Name this combo'}
      subtitle={isCn ? '留空就不起名' : 'Leave empty for no name'}
      onClose={onClose}
      cancel={isCn ? '取消' : 'Cancel'}
      testId="alt-name-panel"
    >
      <form
        className="space-y-2"
        onSubmit={e => {
          e.preventDefault();
          if (taken) return;
          onSave(draft.trim());
          onClose();
        }}
      >
        <input
          autoFocus
          value={draft}
          onChange={e => setDraft(e.target.value)}
          maxLength={NAME_MAX}
          enterKeyHint="done"
          className="w-full min-h-[48px] px-4 rounded-card bg-card border border-divider text-body text-primary outline-none focus:border-accent"
          aria-label={isCn ? '组合的名字' : 'Combo name'}
          data-testid="alt-name-input"
        />
        {taken && <ComboNameTaken isCn={isCn} name={draft} />}
        <button type="submit" disabled={taken} className={`${panelBtn} justify-center`} data-testid="alt-name-save">
          {isCn ? '保存' : 'Save'}
        </button>
      </form>
    </Panel>
  );
};

interface Props {
  /** 起的名字；没起名时刊头写「动作组合」 */
  name: string;
  /** 组合里几个动作 */
  count: number;
  /** 指针以上几组 / 一共几组（排计划时只写一共几组） */
  done: number;
  total: number;
  plan: boolean;
  isCn: boolean;
  /** 这个名字被别的组合占了没有 */
  nameTaken: (name: string) => boolean;
  onRename: (name: string) => void;
  onAddMember: () => void;
  onSplit: () => void;
  /** 组合连同里面的动作一起删 */
  onDeleteAll: () => void;
  /** 组现在是不是轮换着排的（进行中看没练的，编辑练完的训练看练过的）；onArrange(true)＝排成轮换，false＝一个做完再做下一个。排计划时不传（没有做的先后） */
  alternating: boolean;
  onArrange?: (alt: boolean) => void;
  /** 这一页收起了没有（utils/cardFold，整页一个状态）：这里只管菜单里那一项写「收起」还是「展开」 */
  folded: boolean;
  onFold: (on: boolean) => void;
  /** 长按刊头拖整个组合（按卡排的位置条） */
  dragHandle?: {
    handlers: React.DOMAttributes<HTMLElement>;
    pressing: boolean;
    hinting: boolean;
    drawMs: number;
  };
  children: React.ReactNode;
}

export const ComboFrame: React.FC<Props> = ({ name, count, done, total, plan, isCn, nameTaken, onRename, onAddMember, onSplit, onDeleteAll, alternating, onArrange, folded, onFold, dragHandle, children }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useBackClose(menuOpen, () => setMenuOpen(false));
  useMenuDismiss(menuOpen, menuRef, () => setMenuOpen(false));
  const menuItem = 'w-full min-h-[44px] px-4 flex items-center gap-3 text-left text-body text-primary active:bg-card-hover';
  const pick = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
  };

  return (
    <div className="combo-frame" data-testid="combo-frame">
      <div className="combo-head relative touch-pan-y" {...(dragHandle?.handlers ?? {})}>
        {dragHandle && (
          <LongPressAffordance
            active={dragHandle.pressing}
            hint={dragHandle.hinting}
            label={isCn ? '拖动整个组合' : 'Drag the combo'}
            hintLabel={isCn ? '按住拖动整个组合' : 'Hold to move the combo'}
            drawMs={dragHandle.drawMs}
            placement="down"
          />
        )}
        <div className="min-w-0 flex-1">
          {/* 点名字＝起名 / 改名；按满拖整个组合（data-reorder-ok，见 useCardReorder 文件头） */}
          <button type="button" onClick={() => setNaming(true)} className="marginalia title-face block max-w-full truncate text-left text-lg text-primary" data-testid="combo-title" data-reorder-ok>
            {name || (isCn ? '动作组合' : 'Combo')}
          </button>
          <p className="mt-0.5 font-mono text-label text-tertiary tabular-nums">
            <span className="font-sans font-medium text-accent">{isCn ? '组合' : 'Combo'}</span> · {isCn ? `${count} 个动作` : `${count} ${plural(count, 'exercise')}`} ·{' '}
            <span className="text-primary font-semibold">{plan ? total : done}</span>
            {!plan && done < total && `/${total}`}
            {isCn ? ' 组' : ` ${plural(plan || done < total ? total : done, 'set')}`}
          </p>
        </div>
        <div className="relative -mr-1" ref={menuRef}>
          <button
            type="button"
            onClick={() => {
              haptic(H.tap);
              setMenuOpen(o => !o);
            }}
            className="w-11 h-11 flex items-center justify-center text-tertiary rounded-control active:bg-card-hover"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={isCn ? '组合菜单' : 'Combo menu'}
            data-testid="combo-menu"
          >
            <MoreHorizontal size={20} strokeWidth={1.75} />
          </button>
          {menuOpen && (
            <div role="menu" ref={revealMenu} className="card-menu anim-reveal absolute right-0 top-full z-20 mt-1 w-48 py-1 bg-card border border-divider rounded-card shadow-overlay">
              <button type="button" role="menuitem" className={`${menuItem} disabled:opacity-40`} disabled={count >= COMBO_MAX} onClick={pick(onAddMember)} data-testid="combo-add-member">
                <Plus size={16} strokeWidth={1.75} className="text-tertiary" />
                {count >= COMBO_MAX ? (isCn ? `已满 ${COMBO_MAX} 个` : `Full (${COMBO_MAX})`) : isCn ? '添加动作' : 'Add exercise'}
              </button>
              {onArrange && (
                <button type="button" role="menuitem" className={menuItem} onClick={pick(() => onArrange(!alternating))} data-testid="combo-arrange">
                  {alternating ? <ListOrdered size={16} strokeWidth={1.75} className="text-tertiary" /> : <Repeat size={16} strokeWidth={1.75} className="text-tertiary" />}
                  {alternating ? (isCn ? '一个一个做' : 'One at a time') : isCn ? '轮换着做' : 'Alternate'}
                </button>
              )}
              <button type="button" role="menuitem" className={menuItem} onClick={pick(() => onFold(!folded))} data-testid="combo-fold">
                {folded ? <ChevronsUpDown size={16} strokeWidth={1.75} className="text-tertiary" /> : <ChevronsDownUp size={16} strokeWidth={1.75} className="text-tertiary" />}
                {folded ? (isCn ? '全部展开' : 'Expand all') : isCn ? '全部收起' : 'Collapse all'}
              </button>
              <button type="button" role="menuitem" className={menuItem} onClick={pick(() => setNaming(true))} data-testid="combo-rename">
                <Pencil size={16} strokeWidth={1.75} className="text-tertiary" />
                {name ? (isCn ? '改名' : 'Rename') : isCn ? '起个名字' : 'Name it'}
              </button>
              <button type="button" role="menuitem" className={menuItem} onClick={pick(onSplit)} data-testid="combo-split">
                <Scissors size={16} strokeWidth={1.75} className="text-tertiary" />
                {isCn ? '拆开' : 'Split'}
              </button>
              {/* 和动作卡菜单的「删除动作」同一个位置、同一种分隔；点了就删，点错了用顶栏的撤销 */}
              <button type="button" role="menuitem" className={`${menuItem} border-t border-divider mt-1 pt-1`} onClick={pick(onDeleteAll)} data-testid="combo-delete-all">
                <Trash2 size={16} strokeWidth={1.75} className="text-tertiary" />
                {isCn ? '全部删除' : 'Delete all'}
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="combo-body">{children}</div>
      {naming && <GroupNamePanel isCn={isCn} name={name} nameTaken={nameTaken} onSave={onRename} onClose={() => setNaming(false)} />}
    </div>
  );
};
