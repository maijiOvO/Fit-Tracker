/**
 * 全局 UI 覆盖层：确认对话框、Toast
 * 替代 window.confirm / alert，移动端体验一致。
 */
import React, {
  useMemo,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { X, Check, AlertCircle } from 'lucide-react';
import { Language } from '../../types';
import { Modal, ModalFooter } from '../components/Modal';
import { useBackClose } from '../hooks/useBackClose';
import { isRepeatTap } from '../utils/tap';

export type ToastVariant = 'success' | 'error' | 'info';

interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

/** 停多久；底边剩余时间线（§5.3）按它走完 */
const TOAST_MS = 3500;

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

/**
 * 规则 1（2026-12-08）删前确认的判据：删已存盘的东西先确认；训练中的删改不问（顶栏撤销兜底）；
 * 分不回来的并入要确认，能拆回的不确认。各处删除入口只调 confirmDelete，标题和按钮口径都在这里。
 */
interface DeleteConfirm {
  /** 被删的那一个叫什么，进标题「删除「X」？」 */
  name: string;
  /** 一行影响面：删掉的是什么、牵连到什么 */
  impact: string;
}

interface UiOverlayContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  confirmDelete: (o: DeleteConfirm) => Promise<boolean>;
  toast: (message: string, variant?: ToastVariant) => void;
  /** 收起当前所有 toast（底部面板打开时：toast 会盖住面板底部的按钮，toast-covers-region-menu） */
  dismissToasts: () => void;
}

const UiOverlayContext = createContext<UiOverlayContextValue | null>(null);

export function useUiOverlay(): UiOverlayContextValue {
  const ctx = useContext(UiOverlayContext);
  if (!ctx) {
    throw new Error('useUiOverlay must be used within UiOverlayProvider');
  }
  return ctx;
}

interface UiOverlayProviderProps {
  lang: Language;
  children: React.ReactNode;
}

export const UiOverlayProvider: React.FC<UiOverlayProviderProps> = ({
  lang,
  children,
}) => {
  const isCn = lang === Language.CN;
  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    resolve: (v: boolean) => void;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const dismissToasts = useCallback(() => setToasts([]), []);

  const toast = useCallback((message: string, variant: ToastVariant = 'info') => {
    const id = `toast-${++toastIdRef.current}`;
    // 同一句还挂着就换成新的这条，不叠两条一样的
    setToasts(prev => [...prev.filter(t => t.message !== message).slice(-4), { id, message, variant }]);
    window.setTimeout(() => dismissToast(id), TOAST_MS);
  }, [dismissToast]);

  // 最近一次按下的位置和时刻：确认框打开时记成「打开它的那一下」（X3-02）
  const lastDownRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const openerRef = useRef<{ t: number; x: number; y: number } | null>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      lastDownRef.current = { t: performance.now(), x: e.clientX, y: e.clientY };
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    openerRef.current = lastDownRef.current;
    return new Promise(resolve => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const confirmDelete = useCallback(
    ({ name, impact }: DeleteConfirm) =>
      confirm({
        title: isCn ? `删除「${name}」？` : `Delete "${name}"?`,
        message: impact,
        confirmLabel: isCn ? '删除' : 'Delete',
        danger: true,
      }),
    [confirm, isCn],
  );

  const closeConfirm = useCallback((result: boolean) => {
    setConfirmState(prev => {
      prev?.resolve(result);
      return null;
    });
  }, []);
  /**
   * 确认框的两个键吞连点（X3-02）：手抖连点删除键，第二下落在刚弹出的框里同一点上，不能替人按了「删除」。
   * 键盘 / 读屏的 click 没有坐标（detail 0），照常生效。
   */
  const tapAnswer = (e: React.MouseEvent, result: boolean) => {
    if (e.detail > 0 && isRepeatTap(openerRef.current, { t: performance.now(), x: e.clientX, y: e.clientY })) return;
    closeConfirm(result);
  };
  // 安卓返回键＝取消（确认框总在最上面）
  useBackClose(!!confirmState, () => closeConfirm(false));

  // 弹 / 收一条提示只重画这一层，不带着整个 App
  const value = useMemo(() => ({ confirm, confirmDelete, toast, dismissToasts }), [confirm, confirmDelete, toast, dismissToasts]);

  // 旧值是 text-green-100 / text-red-100（浅色主题下几乎看不见的浅字）。
  // 语义色的 soft 底 + 同色实字，深浅两主题都过 AA（success 5.05/6.22，danger 6.43/5.76）。
  const variantStyles: Record<ToastVariant, string> = {
    success: 'border-success/40 bg-success-soft text-success',
    error: 'border-danger/40 bg-danger-soft text-danger',
    info: 'border-divider bg-card text-primary',
  };

  return (
    <UiOverlayContext.Provider value={value}>
      {children}

      {/* 确认对话框。§6.6：danger 实心基本只在确认弹窗内（例外见 §6.6）——列表里的删除入口一律降级为墨色文字项。 */}
      <Modal
        isOpen={!!confirmState}
        onClose={() => closeConfirm(false)}
        title={confirmState?.options.title}
        size="sm"
        layer="confirm"
        testId="app-confirm"
        showCloseButton={false}
        dismissOnScrim={false}
        footer={
          <ModalFooter
            cancelLabel={confirmState?.options.cancelLabel ?? (isCn ? '取消' : 'Cancel')}
            confirmLabel={confirmState?.options.confirmLabel ?? (isCn ? '确定' : 'OK')}
            onCancel={e => tapAnswer(e, false)}
            onConfirm={e => tapAnswer(e, true)}
            danger={confirmState?.options.danger}
          />
        }
      >
        <p className="text-body text-secondary whitespace-pre-line">
          {confirmState?.options.message}
        </p>
      </Modal>

      {/* Toast 栈。底边让开底栏（h-16 + 安全区）和往上凸 20px 的开练键，再留 12px（审查 D14：原来 bottom-20 压着开练键上半截）。
          训练页没有底栏、换成更高的操作区：按它的实际高度让（--workbench-bottom 已含安全区） */}
      <div
        className="fixed left-0 right-0 z-toast flex flex-col items-center gap-2 px-4 pointer-events-none"
        style={{ bottom: 'max(calc(6rem + env(safe-area-inset-bottom)), calc(var(--workbench-bottom, 0px) + 8px))' }}
        aria-live="polite"
      >
        {toasts.map(item => (
          <div
            key={item.id}
            data-testid="toast"
            className={`pointer-events-auto relative overflow-hidden w-full max-w-md flex items-center gap-3 px-4 py-3 rounded-card border shadow-overlay text-small font-medium anim-toast ${variantStyles[item.variant]}`}
          >
            {item.variant === 'success' && (
              <Check size={18} className="text-success flex-shrink-0" strokeWidth={2.5} />
            )}
            {item.variant === 'error' && (
              <AlertCircle size={18} className="text-danger flex-shrink-0" strokeWidth={2} />
            )}
            <span className="flex-1">{item.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              className="tap-44 p-1 text-tertiary hover:text-primary flex-shrink-0"
              aria-label={isCn ? '关闭' : 'Dismiss'}
              data-testid="toast-close"
            >
              <X size={16} />
            </button>

            {/* §5.3：底边剩余时间线 */}
            <span
              aria-hidden
              data-testid="toast-countdown"
              className="toast-countdown"
              style={{ animationDuration: `${TOAST_MS}ms` }}
            />
          </div>
        ))}
      </div>
    </UiOverlayContext.Provider>
  );
};
