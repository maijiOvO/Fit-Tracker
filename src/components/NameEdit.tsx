/**
 * 改名字的输入框外面套一层（2026-11-30 用户定：凡是改名字的地方都要有一颗看得见的「保存」，存下并收起键盘）。
 * 输入框聚焦时右边出现「保存」，点它＝让输入框失焦：存不存由各处输入框自己的 onBlur 管（它们本来就在失焦时提交），
 * 这里只负责给出这颗键和收键盘；回车同理。弹窗里自带确定 / 保存键的表单（改名弹窗、馆档案、计划）不用套。
 * 这颗键是行内的小动作，用浅底：实心强调色留给这一屏的主操作（完成 / 结束训练 / 保存修改），一屏只有一个。
 */
import React, { useState } from 'react';

export const NameEdit: React.FC<{ isCn: boolean; className?: string; children: React.ReactNode }> = ({ isCn, className = '', children }) => {
  const [editing, setEditing] = useState(false);
  const leave = () => (document.activeElement as HTMLElement | null)?.blur();
  return (
    <div
      className={`flex items-center gap-2 min-w-0 ${className}`}
      onFocus={e => e.target instanceof HTMLInputElement && setEditing(true)}
      onBlur={e => e.target instanceof HTMLInputElement && setEditing(false)}
      onKeyDown={e => e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.blur()}
    >
      {children}
      {editing && (
        <button
          type="button"
          // 按下时不让输入框先失焦：不然这颗键在松手前就没了，看着像没点上
          onPointerDown={e => e.preventDefault()}
          onMouseDown={e => e.preventDefault()}
          onClick={leave}
          className="flex-shrink-0 min-h-[40px] px-3 rounded-control bg-accent-soft text-accent text-small font-semibold"
          data-testid="name-save"
        >
          {isCn ? '保存' : 'Save'}
        </button>
      )}
    </div>
  );
};
