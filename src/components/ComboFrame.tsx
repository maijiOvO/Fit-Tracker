/**
 * 动作组合的框（2026-12-06，替掉把几个动作合成一张卡的 AlternatingCard）。
 *
 * 组合只是把几张动作卡框在一起、起个名字：框里是一张张完整的 ExerciseCard（children），调重量、做法、历史、设置都在各自的卡上，
 * 这里一样都不重做。框自己只管七件事：名字、整组拖动（长按刊头）、往里添加动作、组排成轮换 / 逐个、整页收起 / 展开、拆开、全部删除。
 * 动作在组合里的先后、拖进拖出，走成员卡自己刊头上的长按（按动作排的位置条，NewWorkoutTab）。
 * 行序和指针的规则在 utils/workbench 文件头。
 */
import React, { useRef, useState } from 'react';
import { ChevronsDownUp, ChevronsUpDown, ListOrdered, MoreHorizontal, Pencil, Plus, Repeat, Scissors, Trash2 } from 'lucide-react';
import { useBackClose } from '../hooks/useBackClose';
import { useMenuDismiss } from '../hooks/useMenuDismiss';
import { LongPressAffordance } from './LongPressAffordance';
import { CardMenu, CardMenuItem, revealMenu } from './CardMenu';
import { COMBO_MAX } from '../utils/workbench';
import { comboTakenText } from '../utils/altCombos';
import { haptic, H } from '../utils/haptics';
import { NAME_MAX, plural } from '../utils/format';
import { Panel, panelBtn } from './Panel';

/** 起名撞上别的组合时写在输入框下面（规则 18：名字不能重复，撞上不让存） */
export const ComboNameTaken: React.FC<{ isCn: boolean; name: string }> = ({ isCn, name }) => (
  <p className="px-2 text-xs font-medium text-danger" role="alert" data-testid="combo-name-taken">
    {comboTakenText(name.trim(), isCn)}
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
  dragHandle: {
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
  const pick = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
  };

  return (
    <div className="combo-frame" data-testid="combo-frame">
      <div className="combo-head relative touch-pan-y" {...dragHandle.handlers}>
        <LongPressAffordance
          active={dragHandle.pressing}
          hint={dragHandle.hinting}
          label={isCn ? '拖动整个组合' : 'Drag the combo'}
          hintLabel={isCn ? '按住拖动整个组合' : 'Hold to move the combo'}
          drawMs={dragHandle.drawMs}
          placement="down"
        />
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
            <CardMenu menuRef={revealMenu} className="card-menu right-0 top-full mt-1 w-48 text-body">
              <CardMenuItem icon={Plus} disabled={count >= COMBO_MAX} onClick={pick(onAddMember)} testId="combo-add-member">
                {count >= COMBO_MAX ? (isCn ? `已满 ${COMBO_MAX} 个` : `Full (${COMBO_MAX})`) : isCn ? '添加动作' : 'Add exercise'}
              </CardMenuItem>
              {onArrange && (
                <CardMenuItem icon={alternating ? ListOrdered : Repeat} onClick={pick(() => onArrange(!alternating))} testId="combo-arrange">
                  {alternating ? (isCn ? '一个一个做' : 'One at a time') : isCn ? '轮换着做' : 'Alternate'}
                </CardMenuItem>
              )}
              <CardMenuItem icon={folded ? ChevronsUpDown : ChevronsDownUp} onClick={pick(() => onFold(!folded))} testId="combo-fold">
                {folded ? (isCn ? '全部展开' : 'Expand all') : isCn ? '全部收起' : 'Collapse all'}
              </CardMenuItem>
              <CardMenuItem icon={Pencil} onClick={pick(() => setNaming(true))} testId="combo-rename">
                {name ? (isCn ? '改名' : 'Rename') : isCn ? '起个名字' : 'Name it'}
              </CardMenuItem>
              <CardMenuItem icon={Scissors} onClick={pick(onSplit)} testId="combo-split">
                {isCn ? '拆开' : 'Split'}
              </CardMenuItem>
              {/* 和动作卡菜单的「删除动作」同一个位置、同一种分隔；点了就删，点错了用顶栏的撤销 */}
              <CardMenuItem icon={Trash2} apart onClick={pick(onDeleteAll)} testId="combo-delete-all">
                {isCn ? '全部删除' : 'Delete all'}
              </CardMenuItem>
            </CardMenu>
          )}
        </div>
      </div>
      <div className="combo-body">{children}</div>
      {naming && <GroupNamePanel isCn={isCn} name={name} nameTaken={nameTaken} onSave={onRename} onClose={() => setNaming(false)} />}
    </div>
  );
};
