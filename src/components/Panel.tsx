/**
 * 底部小面板的外壳：bg-inset 面板 + 标题 + 内容 + 最下面一颗文字键。
 *   - PanelShell：只画壳，就地渲染。叠在添加动作弹层里的几张（动作面板、编辑部位、器材）用它：
 *     挂到 body 会盖过更上层的弹窗。返回键由调用方登记，壳里不登记，否则要按两次
 *   - Panel：训练页 / 计划页用的完整面板，挂到 body、锁背景滚动、登记返回键
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { useBackClose } from '../hooks/useBackClose';
import { useScrollLock } from '../hooks/useScrollLock';

/** 面板里的整宽描边按钮。删除也用它：不上危险色（design-ink-and-paper §6.6） */
export const panelBtn =
  'w-full min-h-[48px] px-4 rounded-card bg-card border border-divider text-small font-bold text-primary flex items-center gap-2.5 active:bg-card-hover transition-colors disabled:opacity-40';

export const PanelTitle: React.FC<{ title: string; subtitle?: string }> = ({ title, subtitle }) => (
  <p className="px-2 pb-1 text-small font-semibold text-primary">
    {title}
    {subtitle && <span className="block text-xs font-medium text-tertiary">{subtitle}</span>}
  </p>
);

interface ShellProps {
  /** 标题那一行（多数是 PanelTitle；动作面板是名字输入框） */
  head: React.ReactNode;
  /** 点遮罩、点最下面那颗键都走它 */
  onClose: () => void;
  closeLabel: string;
  testId?: string;
  /** 铺满整个视口（Panel）；不传＝铺满所在的弹层 */
  fixed?: boolean;
  /** 遮罩那一层的捕获事件：动作面板要在最外层吞掉长按松手补发的 click */
  capture?: Pick<React.DOMAttributes<HTMLDivElement>, 'onPointerDownCapture' | 'onClickCapture'>;
  children: React.ReactNode;
}

export const PanelShell: React.FC<ShellProps> = ({ head, onClose, closeLabel, testId, fixed, capture, children }) => (
  <div
    className={`${fixed ? 'fixed z-panel' : 'absolute z-10'} inset-0 bg-scrim flex items-end sm:items-center justify-center anim-fade`}
    {...capture}
    onClick={onClose}
    data-testid={testId}
  >
    <div
      className="bg-inset border-t sm:border border-divider w-full sm:max-w-sm max-h-[88%] overflow-y-auto rounded-t-sheet sm:rounded-card p-4 space-y-2 shadow-overlay"
      style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
      onClick={e => e.stopPropagation()}
    >
      {head}
      {children}
      <button
        type="button"
        onClick={onClose}
        className="w-full min-h-[48px] px-4 rounded-card text-small font-bold text-secondary flex items-center justify-center active:bg-card-hover transition-colors"
      >
        {closeLabel}
      </button>
    </div>
  </div>
);

/** 只在开着时渲染：挂上就登记返回键 */
export const Panel: React.FC<{ title: string; subtitle?: string; onClose: () => void; cancel: string; children: React.ReactNode; testId?: string }> = ({
  title,
  subtitle,
  onClose,
  cancel,
  children,
  testId,
}) => {
  useBackClose(true, onClose);
  useScrollLock(true);
  // 挂到 body：会被渲染进训练页 anim-tab-enter 的 transform 包装层（§7.1），就地渲染时 fixed 按整页定位、
  // 还被 z-40 的底栏压住（点「取消」会点中底栏）
  return createPortal(
    <PanelShell fixed head={<PanelTitle title={title} subtitle={subtitle} />} onClose={onClose} closeLabel={cancel} testId={testId}>
      {children}
    </PanelShell>,
    document.body,
  );
};
