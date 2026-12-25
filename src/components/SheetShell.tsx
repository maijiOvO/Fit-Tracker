/**
 * 整页高的大弹层外壳（添加动作、首选项）：遮罩、滑入滑出的面板、抓手、头部那一行，加上下拉关闭、返回键、锁背景滚动。
 * 常驻挂载，open 只切显隐。不挂 body：由调用方决定（首选项自己 portal）。
 */
import React, { useRef } from 'react';
import { useBackClose } from '../hooks/useBackClose';
import { useScrollLock } from '../hooks/useScrollLock';
import { useSheetSwipeClose } from '../hooks/useSheetSwipeClose';

interface Props {
  open: boolean;
  onClose: () => void;
  layer: 'z-sheet' | 'z-modal-2';
  /** 面板里会上下滚的几块：下拉时先让它们滚回顶 */
  scrollRefs: React.RefObject<HTMLElement | null>[];
  /** 头部一行：标题和两侧的键。除了键，整行都能按住下拉 */
  head: React.ReactNode;
  /** 面板本身的属性：高度、位置、读屏名、测试标识 */
  panel: Pick<React.HTMLAttributes<HTMLElement>, 'style' | 'role' | 'aria-label' | 'onPointerDownCapture'> & { 'data-testid': string };
  children: React.ReactNode;
  /** 叠在面板上面的小面板 */
  overlays?: React.ReactNode;
}

export const SheetShell: React.FC<Props> = ({ open, onClose, layer, scrollRefs, head, panel, children, overlays }) => {
  const sheetRef = useRef<HTMLElement>(null);
  const drag = useSheetSwipeClose(sheetRef, scrollRefs, open, onClose);
  // 安卓返回键（审查 B11）。里面叠的面板、二级页由调用方登记，都比这一层晚
  useBackClose(open, onClose);
  useScrollLock(open);
  return (
    <div className={`fixed inset-0 ${layer} ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <div className={`absolute inset-0 bg-scrim transition-opacity duration-base ease-paper ${open ? 'opacity-100' : 'opacity-0'}`} onClick={onClose} />
      <section
        ref={sheetRef}
        className={`absolute inset-x-0 bottom-0 mx-auto max-w-2xl bg-base border-t border-divider rounded-t-sheet shadow-page flex flex-col overflow-hidden transition-transform duration-[calc(var(--dur-page)*var(--move))] ease-paper ${
          open ? 'translate-y-0' : 'translate-y-[103%]'
        }`}
        {...panel}
      >
        <div className="flex-shrink-0 pt-2.5 pb-1.5 cursor-grab active:cursor-grabbing select-none" style={{ touchAction: 'none' }} {...drag}>
          <div className="w-12 h-1.5 rounded-full bg-divider mx-auto" />
        </div>
        <div
          className="flex items-center gap-2.5 px-4 pt-1.5 pb-0.5 flex-shrink-0 select-none cursor-grab active:cursor-grabbing min-h-[52px]"
          style={{ touchAction: 'none' }}
          {...drag}
        >
          {head}
        </div>
        {children}
      </section>
      {overlays}
    </div>
  );
};
