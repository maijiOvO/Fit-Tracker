/** 名字输入框 + 右边一颗实色小键（新建 / 改名）。回车＝点那颗键；键灰着时回车也不动 */
import React from 'react';
import { NAME_MAX } from '../utils/format';

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  /** 键上的字 */
  action: string;
  disabled: boolean;
  label: string;
  /** 改名时框里已经有字，不用提示 */
  placeholder?: string;
  autoFocus?: boolean;
  testId?: string;
  actionTestId?: string;
  /** 键后面再放一颗（改做法名的「取消」） */
  children?: React.ReactNode;
}

export const NameRow: React.FC<Props> = ({ value, onChange, onSubmit, action, disabled, label, placeholder, autoFocus, testId, actionTestId, children }) => (
  <div className="flex gap-2">
    <input
      className="ui-input flex-1 min-w-0"
      maxLength={NAME_MAX}
      value={value}
      onChange={e => onChange(e.target.value)}
      onKeyDown={e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (!disabled) onSubmit();
      }}
      placeholder={placeholder}
      aria-label={label}
      autoFocus={autoFocus}
      data-testid={testId}
    />
    <button
      type="button"
      onClick={onSubmit}
      disabled={disabled}
      className="flex-shrink-0 px-4 rounded-control bg-accent text-on-accent font-semibold disabled:opacity-40"
      data-testid={actionTestId}
    >
      {action}
    </button>
    {children}
  </div>
);
