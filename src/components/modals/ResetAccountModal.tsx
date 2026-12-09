import React from 'react';
import { Trash2 } from 'lucide-react';
import { Language } from '../../../types';
import { translations } from '../../../translations';
import { Modal, ModalFooter } from '../Modal';
import { useWorkoutContext } from '../../contexts/WorkoutContext';
import { workbenchDropNote } from '../data/flash';
import { isOffline } from '../../../services/appEnv';
import { getBackupFolder } from '../../../services/fitlogAutoBackup';
import { resetWordOk } from '../../utils/resetWord';

interface ResetAccountModalProps {
  open: boolean;
  lang: Language;
  resetConfirmText: string;
  setResetConfirmText: (s: string) => void;
  isResetting: boolean;
  onClose: () => void;
  /** confirm 按钮点击：内部会判断输入是否匹配 */
  onConfirmRequested: () => void;
}

export const ResetAccountModal: React.FC<ResetAccountModalProps> = ({
  open,
  lang,
  resetConfirmText,
  setResetConfirmText,
  isResetting,
  onClose,
  onConfirmRequested,
}) => {
  const isCn = lang === Language.CN;
  const { currentWorkout } = useWorkoutContext();
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      showCloseButton={false}
      dismissOnScrim={false}
      size="md"
      footer={
        // §6.6：danger 实心只给确认键。这里是不可逆动作，还必须先手打确认词。
        <ModalFooter
          cancelLabel={translations.resetCancel[lang]}
          confirmLabel={isResetting ? translations.resetInProgress[lang] : translations.resetConfirm[lang]}
          onCancel={onClose}
          onConfirm={onConfirmRequested}
          confirmDisabled={isResetting || !resetWordOk(resetConfirmText, lang)}
          danger
          confirmIcon={
            isResetting ? (
              <span className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />
            ) : (
              <Trash2 size={16} strokeWidth={2} />
            )
          }
        />
      }
    >
      <div className="text-center mb-6">
        <Trash2 size={28} strokeWidth={1.75} className="text-danger mx-auto mb-4" />
        <h2 className="font-display text-h2 text-primary mb-3">
          {translations.resetAccountWarning[lang]}
        </h2>
        <p className="text-body text-secondary whitespace-pre-line">
          {translations.resetAccountDesc[lang]}
        </p>
        {/* 下面几句对着实际行为写：单机版连删过、并过的记号一起清（resetAccount），备份文件夹里的文件不删、之后按日历清（fitlogAutoBackup 的分界时刻） */}
        <p className="text-body text-secondary mt-3">
          {isOffline()
            ? isCn
              ? '删过、并过的记号也一起清掉：之后再导入同一份文件，那些训练会全部回来。'
              : 'Marks for deleted and merged workouts are cleared too: importing the same file again brings all of them back.'
            : isCn
              ? '服务器上的数据也会按这台手机清空。'
              : 'The copy on the server is cleared to match this phone.'}
        </p>
        {getBackupFolder() && (
          <p className="text-body text-secondary mt-3">
            {isCn
              ? '备份文件夹里的文件这次不删；重置前的旧备份之后按日历照常清理。'
              : 'Files in the backup folder are not deleted now; backups made before the reset are cleaned up on the usual schedule afterwards.'}
          </p>
        )}
        {/* 重置前先存回滚槽（services/fitlogBackup.ts resetAccount） */}
        <p className="text-body text-secondary mt-3">
          {isCn
            ? '7 天内可在首选项撤销。'
            : 'A copy is saved first; within 7 days, "Undo last restore, import or reset" in Preferences brings it back.'}
          {currentWorkout.exercises.length > 0 && (isCn ? '' : ' ') + workbenchDropNote(isCn)}
        </p>
      </div>
      <label className="block text-label font-medium text-secondary mb-1.5">
        {translations.resetConfirmText[lang]}
      </label>
      <input
        type="text"
        value={resetConfirmText}
        onChange={e => setResetConfirmText(e.target.value)}
        placeholder={translations.resetConfirmPlaceholder[lang]}
        className="ui-input"
        autoFocus
        autoCapitalize="characters"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
      />
    </Modal>
  );
};
