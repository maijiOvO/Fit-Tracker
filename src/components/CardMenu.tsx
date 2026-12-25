/**
 * 卡片菜单（动作卡 ⋯、组合 ⋯、时间线长按）的外壳和菜单项。
 * 开关、点外面收起（useMenuDismiss）、返回键由各处自己管；点了一项要做什么也由各处包：
 * 时间线的必须走 runMenuAction（长按松手带出的点击会落在刚长出来的菜单项上）。
 * 位置有两套规则：训练页的用 revealMenu 把页面卷到菜单露全，时间线的用 utils/cardMenu 算开在哪。
 */
import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { scrollBehavior } from '../utils/motion';

/**
 * 训练页菜单的 ref：一挂上就把整张菜单卷到吸顶页头和底栏之间。菜单往下展开，卡在屏幕下半截时后几项会落到底栏后面
 *（删除在最后一项，正好点不到）。两条栏量实际的（data-workbench-top / -bottom，底栏带不带操作条高度不一样）。
 * --menu-clear：菜单下面垫出底栏那么高（index.css .card-menu::after）——最后一张卡很矮时页面本来卷不了那么远。
 * 放在模块顶层：身份不变，只在挂上那一下跑，开着菜单时不跟人的滚动较劲。
 */
export const revealMenu = (el: HTMLElement | null) => {
  if (!el) return;
  const top = (document.querySelector('[data-workbench-top]')?.getBoundingClientRect().bottom ?? 0) + 8;
  const bottom = (document.querySelector('[data-workbench-bottom]')?.getBoundingClientRect().top ?? window.innerHeight) - 8;
  el.style.setProperty('--menu-clear', `${window.innerHeight - bottom}px`);
  const r = el.getBoundingClientRect();
  // 菜单比两条栏之间还高：顶对齐，前几项先露出来
  const dy = Math.min(r.bottom - bottom, r.top - top);
  if (dy > 0) window.scrollBy({ top: dy, behavior: scrollBehavior() });
};

/** className 写位置、宽度和字号（菜单项的字号跟着它） */
export const CardMenu: React.FC<{ menuRef: React.Ref<HTMLDivElement>; className: string; style?: React.CSSProperties; testId?: string; children: React.ReactNode }> = ({
  menuRef,
  className,
  style,
  testId,
  children,
}) => (
  <div ref={menuRef} role="menu" data-testid={testId} className={`anim-reveal absolute z-20 py-1 bg-card border border-divider rounded-card shadow-overlay ${className}`} style={style}>
    {children}
  </div>
);

interface ItemProps {
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  /** 上面隔一道线（删除那一项）。不上危险色：§6.6 */
  apart?: boolean;
  testId?: string;
  children: React.ReactNode;
}

export const CardMenuItem: React.FC<ItemProps> = ({ icon: Icon, onClick, disabled, apart, testId, children }) => (
  <button
    type="button"
    role="menuitem"
    disabled={disabled}
    onClick={onClick}
    className={`w-full min-h-[44px] px-4 flex items-center gap-3 text-left text-primary active:bg-card-hover disabled:opacity-40${apart ? ' border-t border-divider mt-1 pt-1' : ''}`}
    data-testid={testId}
  >
    <Icon size={16} strokeWidth={1.75} className="text-tertiary" />
    {children}
  </button>
);
