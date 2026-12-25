/**
 * 器材 / 配件 / 做法名的管理面板（添加动作整理态的「编辑器材」）。
 *
 * 一张表：一行一件，名字 · 阻力 · 用到它的动作数。内置器材的阻力锁定（行内带锁）；点任一行打开它的面板
 * （改名 / 自建的改阻力、转成配件、并入另一件、删除），末行新建。
 * 下面一节「配件」：龙门架上挂的绳、直杆这类，动作 / 做法上可选；不影响重量。
 * 再下面「做法名」：各个动作下手打的做法名。点一个改名（改成已有的名字就在各个动作里合成一个），或转成配件。
 *
 * 只在开着时渲染。返回键一次退一层：挑「并入哪件 / 挂在哪件」→ 那件的面板 → 这张表。
 */
import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, Merge, Plus, Trash2 } from 'lucide-react';
import { ExerciseDefinition, ExerciseVariant, Language } from '../../types';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useBackClose } from '../hooks/useBackClose';
import { equipmentsOf } from '../hooks/useExercisePickerData';
import { variantShownName } from '../utils/equipmentLib';
import { RESISTANCES, RESISTANCE_NAMES, defaultResistance, resistanceSelectable, variantAttrs, type Resistance } from '../utils/exerciseAttrs';
import { plural } from '../utils/format';
import { NameRow } from './NameRow';
import { PanelShell, PanelTitle, panelBtn } from './Panel';

interface NamePanelProps {
  testId: string;
  title: string;
  subtitle: string;
  /** 现名；'' = 新建 */
  initial: string;
  placeholder: string;
  isCn: boolean;
  /** 返回 false = 没成（重名等，已 toast；或会合并、确认框里点了取消），面板留着 */
  onCommit: (name: string) => boolean | Promise<boolean>;
  onClose: () => void;
  children?: React.ReactNode;
}

/**
 * 一件的面板（标题 + 名字输入 + 保存/添加 + 其他操作 + 完成）。
 * 离开即存（2026-12-08）：点「完成」、点遮罩、按返回都走同一条 —— 名字改过就存，重名等被拒就留着面板（已 toast）；
 * 原先只有「完成」存，点遮罩和返回键把改好的名字丢了（region-panel-done-discards-rename、O-01）。
 */
const NamePanel: React.FC<NamePanelProps> = ({ testId, title, subtitle, initial, placeholder, isCn, onCommit, onClose, children }) => {
  const [draft, setDraft] = useState(initial);
  const dirty = !!draft.trim() && draft.trim() !== initial;
  const busy = useRef(false); // 确认框还开着：再点一下别又弹一个
  const save = async () => {
    if (busy.current) return false;
    busy.current = true;
    try {
      return await onCommit(draft.trim());
    } finally {
      busy.current = false;
    }
  };
  const leave = async () => {
    if (dirty && !(await save())) return;
    onClose();
  };
  useBackClose(true, leave);
  return (
    <PanelShell head={<PanelTitle title={title} subtitle={subtitle} />} onClose={leave} closeLabel={isCn ? '完成' : 'Done'} testId={testId}>
      <NameRow
        value={draft}
        onChange={setDraft}
        onSubmit={leave}
        action={initial ? (isCn ? '保存' : 'Save') : isCn ? '添加' : 'Add'}
        disabled={!dirty}
        label={placeholder}
        placeholder={placeholder}
        autoFocus={!initial}
      />
      {children}
    </PanelShell>
  );
};

/** 挑另一件：并入哪件 / 挂在哪件上 */
const TargetPick: React.FC<{ note: string; ids: string[]; onPick: (id: string) => void; testId: string }> = ({ note, ids, onPick, testId }) => {
  const { getTagName } = useExercisePrefs();
  return (
    <div className="space-y-1.5" data-testid={testId}>
      <p className="px-1 text-xs text-secondary">{note}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {ids.map(id => (
          <button
            key={id}
            type="button"
            onClick={() => onPick(id)}
            className="min-h-[40px] px-2 rounded-control text-xs font-bold bg-card text-primary border border-divider active:bg-card-hover truncate"
          >
            {getTagName(id)}
          </button>
        ))}
      </div>
    </div>
  );
};

interface Props {
  /** 动作库里还在的动作（已合并覆盖层） */
  merged: ExerciseDefinition[];
  equipIds: string[];
  /** 点「在用的动作」里的一行：这张先关，再开那个动作的面板 */
  onOpenExercise: (id: string) => void;
  onClose: () => void;
}

export const GearPanel: React.FC<Props> = ({ merged, equipIds, onOpenExercise, onClose }) => {
  const {
    resolveName,
    getTagName,
    renameTag,
    addTag,
    setEquipmentResistance,
    customTags,
    deleteTag,
    mergeEquipment,
    namedVariants,
    variantNameToAttachment,
    renameVariantName,
    attachmentIds,
    equipmentToAttachment,
  } = useExercisePrefs();
  const { lang } = useUserSettingsContext();
  const isCn = lang === Language.CN;
  /** 打开着哪一件；id ''＝新建 */
  const [menu, setMenu] = useState<{ kind: 'equipment' | 'attachment'; id: string } | null>(null);
  /** 那件面板里的哪一屏：merge＝挑并入哪一件；host＝自建器材转成配件，挑它挂在哪件器材上 */
  const [screen, setScreen] = useState<'main' | 'merge' | 'host'>('main');
  /** 做法名面板：点了「做法名」里的哪一个 */
  const [nameMenu, setNameMenu] = useState<string | null>(null);
  const [namesOpen, setNamesOpen] = useState(false);
  /** 新建器材时先选的默认阻力（建好才落盘） */
  const [newEquipRes, setNewEquipRes] = useState<Resistance>('none');
  const closeMenu = () => {
    setMenu(null);
    setScreen('main');
  };
  useBackClose(true, onClose);
  // 挑另一件是第二屏：返回键先退回那件的面板（要比 NamePanel 晚登记）
  useBackClose(screen !== 'main', () => setScreen('main'));

  /**
   * 用到某件器材 / 配件 / 某个做法名的是哪些动作（2026-12-08 用户要的：只有个数，看不出是哪些）：
   * 一行一个「动作 · 做法」，动作本身用到的不带做法。点一行关掉器材表、打开那个动作的动作面板，找出来就能就地改。
   */
  const usedBy = (hit: (ex: ExerciseDefinition, v?: ExerciseVariant) => boolean) =>
    merged.flatMap(ex => [...(hit(ex) ? [{ ex, v: undefined as ExerciseVariant | undefined }] : []), ...(ex.variants ?? []).filter(v => hit(ex, v)).map(v => ({ ex, v }))]);
  const usedByGear = (id: string, field: 'equipment' | 'attachment') => {
    const lower = id.toLowerCase();
    return usedBy((ex, v) =>
      field === 'attachment'
        ? (v ? v.attachment : ex.attachment) === id
        : ((v ? variantAttrs(v)?.equipment : ex.equipment) ?? '').toLowerCase() === lower,
    );
  };
  const renderUsedBy = (rows: { ex: ExerciseDefinition; v?: ExerciseVariant }[]) => (
    <div className="pt-1 space-y-1.5" data-testid="used-by">
      <p className="px-2 text-label text-secondary">
        {/* 数的是动作（同一个动作两个做法都在用算一个），和列表行上的「n 个动作」对得上 */}
        {isCn ? `在用的动作 · ${new Set(rows.map(r => r.ex.id)).size}` : `Used by · ${new Set(rows.map(r => r.ex.id)).size}`}
      </p>
      {rows.length ? (
        <div className="ui-list">
          {rows.map(({ ex, v }) => (
            <button
              key={`${ex.id}|${v?.id ?? ''}`}
              type="button"
              onClick={() => {
                onClose();
                onOpenExercise(ex.id);
              }}
              className="w-full min-h-[44px] px-3.5 flex items-center gap-2 text-left active:bg-card-hover"
              data-testid="used-by-row"
            >
              <span className="min-w-0 truncate text-small font-semibold text-primary">{resolveName(ex.name[lang])}</span>
              {v && (
                <span className="min-w-0 truncate text-xs text-secondary">
                  · {variantShownName(v, getTagName)}
                </span>
              )}
              <ChevronRight size={15} className="ml-auto flex-shrink-0 text-tertiary" />
            </button>
          ))}
        </div>
      ) : (
        <p className="px-2 text-xs text-tertiary">{isCn ? '还没有动作在用' : 'Not used yet'}</p>
      )}
    </div>
  );

  /**
   * 自建器材还没设过阻力（阻力功能之前建的老器材）：用它的动作按「不计重」算、只显示裸数，
   * 列表和面板里标黄「未设阻力」，别显示成像是选过的「不计重」
   */
  const resUnset = (id: string) =>
    /^ct_/i.test(id) && !customTags.find(t => t.category === 'equipment' && t.id.toLowerCase() === id.toLowerCase())?.resistance;
  const uses = namedVariants.find(n => n.name === nameMenu)?.uses ?? [];

  const id = menu?.id ?? '';
  const label = id ? getTagName(id) : '';
  const same = (a: string) => a.toLowerCase() === id.toLowerCase();
  const custom = /^ct_/i.test(id);
  const done = (ok: boolean) => {
    if (ok) closeMenu();
  };
  const mergePick = (ids: string[], testId: string) => (
    <TargetPick
      note={isCn ? `用「${label}」的动作和做法都改用：` : `Everything using "${label}" will use:`}
      ids={ids.filter(x => !same(x) && getTagName(x))}
      onPick={x => void mergeEquipment(id, x).then(done)}
      testId={testId}
    />
  );
  const removeKey = (text: string) => (
    <button type="button" onClick={() => void deleteTag(id).then(done)} className={panelBtn}>
      <Trash2 size={16} className="text-tertiary" />
      {text}
    </button>
  );

  return (
    <>
      <PanelShell head={<PanelTitle title={isCn ? '器材' : 'Gear'} />} onClose={onClose} closeLabel={isCn ? '完成' : 'Done'} testId="arrange-equip">
        <div className="ui-list">
          {equipIds.map(id => {
            const label = getTagName(id);
            if (!label) return null;
            const n = merged.filter(ex => equipmentsOf(ex).includes(id.toLowerCase())).length;
            const res = defaultResistance(id, customTags);
            const locked = !resistanceSelectable(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMenu({ kind: 'equipment', id })}
                className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left active:bg-card-hover"
                data-testid="equip-row"
              >
                <span className="flex-shrink-0 max-w-[55%] truncate text-small font-semibold text-primary">{label}</span>
                <span className="flex-1 min-w-0 truncate text-xs text-secondary flex items-center gap-1">
                  {resUnset(id) ? (
                    <span className="text-warning font-semibold">{isCn ? '未设阻力' : 'Load not set'}</span>
                  ) : (
                    RESISTANCE_NAMES[res][isCn ? 'cn' : 'en']
                  )}
                  {locked && <Lock size={11} className="flex-shrink-0 text-tertiary" aria-label={isCn ? '随器材' : 'Set by gear'} />}
                </span>
                <span className="flex-shrink-0 text-xs tabular-nums text-tertiary">{n ? (isCn ? `${n} 个动作` : `${n} ex.`) : '—'}</span>
                <ChevronRight size={15} className="flex-shrink-0 text-tertiary" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setNewEquipRes('none');
              setMenu({ kind: 'equipment', id: '' });
            }}
            aria-label={isCn ? '新建器材' : 'New gear'}
            className="w-full min-h-[44px] px-3.5 flex items-center gap-2 text-small font-bold text-accent active:bg-card-hover"
          >
            <Plus size={14} strokeWidth={2.5} />
            {isCn ? '新建器材' : 'New gear'}
          </button>
        </div>
        <p className="px-1 pt-2 pb-1 text-small font-semibold text-primary">
          {isCn ? '配件' : 'Attachments'}
          <span className="block text-xs font-medium text-tertiary">
            {isCn ? '挂在器材上的绳、直杆、曲杆这类。动作和做法上可以不选，不影响重量。' : 'Ropes, bars and handles. Optional; they never change the load.'}
          </span>
        </p>
        <div className="ui-list" data-testid="attachment-list">
          {attachmentIds.map(id => {
            const label = getTagName(id);
            if (!label) return null;
            const n = merged.filter(ex => ex.attachment === id || (ex.variants ?? []).some(v => v.attachment === id)).length;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMenu({ kind: 'attachment', id })}
                className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left active:bg-card-hover"
                data-testid="attachment-row"
              >
                <span className="flex-1 min-w-0 truncate text-small font-semibold text-primary">{label}</span>
                <span className="flex-shrink-0 text-xs tabular-nums text-tertiary">{n ? (isCn ? `${n} 个动作` : `${n} ex.`) : '—'}</span>
                <ChevronRight size={15} className="flex-shrink-0 text-tertiary" />
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMenu({ kind: 'attachment', id: '' })}
            className="w-full min-h-[44px] px-3.5 flex items-center gap-2 text-small font-bold text-accent active:bg-card-hover"
          >
            <Plus size={14} strokeWidth={2.5} />
            {isCn ? '新建配件' : 'New attachment'}
          </button>
        </div>
        {namedVariants.length > 0 && (
          <div className="ui-list" data-testid="equip-from-names">
            <button
              type="button"
              onClick={() => setNamesOpen(o => !o)}
              aria-expanded={namesOpen}
              className="w-full min-h-[44px] px-3.5 flex items-center gap-2 text-left text-small font-semibold text-secondary active:bg-card-hover"
            >
              <span className="flex-1">{isCn ? '做法名' : 'Variant names'}</span>
              <ChevronDown size={15} className={`text-tertiary ${namesOpen ? 'rotate-180' : ''}`} />
            </button>
            {namesOpen && (
              <>
                <p className="px-3.5 py-2 text-xs text-tertiary">
                  {isCn
                    ? '各个动作里起的做法名。点一个可以改名：改成已有的名字，两个就合成一个，记录跟着过去。杆子、把手这类可以转成配件。'
                    : 'Names you gave variants. Rename one; renaming to an existing name merges them. Bars and handles can become attachments.'}
                </p>
                {namedVariants.map(nv => (
                  <button
                    key={nv.name}
                    type="button"
                    onClick={() => setNameMenu(nv.name)}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-3 text-left active:bg-card-hover"
                    data-testid="equip-from-name"
                  >
                    <span className="flex-1 min-w-0 truncate text-small font-semibold text-primary">{nv.name}</span>
                    <span className="flex-shrink-0 text-xs tabular-nums text-tertiary">
                      {isCn ? `${nv.uses.length} 个做法` : `${nv.uses.length} ${plural(nv.uses.length, 'variant')}`}
                    </span>
                    <ChevronRight size={15} className="flex-shrink-0 text-tertiary" />
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </PanelShell>

      {menu?.kind === 'attachment' && (
        <NamePanel
          key={id || 'new-att'}
          testId="attachment-menu"
          title={id ? label : isCn ? '新建配件' : 'New attachment'}
          subtitle={isCn ? '配件' : 'Attachment'}
          initial={label}
          placeholder={isCn ? '配件名称' : 'Attachment name'}
          isCn={isCn}
          onCommit={name => (id ? renameTag(id, name) : !!addTag('attachment', name))}
          onClose={closeMenu}
        >
          {id && screen === 'main' && attachmentIds.length > 1 && (
            <button type="button" onClick={() => setScreen('merge')} className={panelBtn} data-testid="attachment-merge">
              <Merge size={16} className="text-tertiary" />
              {isCn ? '并入另一个配件' : 'Merge into another'}
            </button>
          )}
          {screen === 'merge' && mergePick(attachmentIds, 'attachment-merge-targets')}
          {id && removeKey(isCn ? '删除配件' : 'Delete attachment')}
          {id && screen === 'main' && renderUsedBy(usedByGear(id, 'attachment'))}
        </NamePanel>
      )}

      {/* 做法名面板：改名（改成已有的名字＝在各个动作里合成一个）/ 转成配件 */}
      {nameMenu && (
        <NamePanel
          key={nameMenu}
          testId="variant-name-menu"
          title={nameMenu}
          subtitle={
            isCn
              ? `做法名 · ${uses.length} 个动作在用`
              : `Variant name · used by ${uses.length}`
          }
          initial={nameMenu}
          placeholder={isCn ? '做法名' : 'Variant name'}
          isCn={isCn}
          onCommit={name => renameVariantName(nameMenu, name)}
          onClose={() => setNameMenu(null)}
        >
          <p className="px-2 text-xs text-tertiary">
            {isCn ? '改成已有的做法名，两个就合成一个。' : 'Renaming to an existing name merges the two.'}
          </p>
          <button
            type="button"
            onClick={() => {
              variantNameToAttachment(nameMenu);
              setNameMenu(null);
            }}
            className={panelBtn}
            data-testid="variant-name-to-attachment"
          >
            <Plus size={16} className="text-tertiary" />
            {isCn ? '转成配件（杆子、把手这类）' : 'Make it an attachment'}
          </button>
          {renderUsedBy(
            uses.flatMap(u => {
              const ex = merged.find(d => d.id === u.defId);
              const v = ex?.variants?.find(x => x.id === u.variantId);
              return ex && v ? [{ ex, v }] : [];
            }),
          )}
        </NamePanel>
      )}

      {menu?.kind === 'equipment' && (
        <NamePanel
          key={id || 'new'}
          testId="equip-menu"
          title={id ? label : isCn ? '新建器材' : 'New gear'}
          subtitle={isCn ? '器材' : 'Gear'}
          initial={label}
          placeholder={isCn ? '器材名称' : 'Gear name'}
          isCn={isCn}
          onCommit={name => (id ? renameTag(id, name) : !!addTag('equipment', name, { resistance: newEquipRes }))}
          onClose={closeMenu}
        >
          {/* 阻力：自建器材（含新建）可选，决定用它的动作默认怎么取整；内置器材只显示 */}
          {(() => {
            const selectable = !id || custom;
            const unset = !!id && resUnset(id);
            const cur = unset ? null : id ? defaultResistance(id, customTags) : newEquipRes;
            const resName = (r: Resistance) => RESISTANCE_NAMES[r][isCn ? 'cn' : 'en'];
            if (!selectable) {
              return (
                <p className="px-2 py-1 text-xs text-tertiary" data-testid="equip-resistance">
                  {isCn ? '阻力：' : 'Load: '}{resName(defaultResistance(id, customTags))}
                  {resistanceSelectable(id) ? (isCn ? '（默认）' : ' (default)') : ''}
                </p>
              );
            }
            return (
              <div className="px-1 pt-1 space-y-1.5" data-testid="equip-resistance">
                <p className="px-1 text-label text-secondary">{isCn ? '默认阻力' : 'Default load'}</p>
                {unset && (
                  <p className="px-1 text-xs text-warning">
                    {isCn ? '未设阻力：按不计重记，只显示数字' : 'Not set: shown as plain numbers'}
                  </p>
                )}
                <div className="grid grid-cols-3 gap-1.5">
                  {RESISTANCES.map(r => (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={cur === r}
                      onClick={() => (id ? setEquipmentResistance(id, r) : setNewEquipRes(r))}
                      className={`min-h-[40px] min-w-0 px-2 py-1 rounded-control text-xs font-bold leading-tight [overflow-wrap:anywhere] transition-ui ${
                        cur === r ? 'bg-accent-soft text-accent' : 'bg-card text-secondary active:bg-card-hover'
                      }`}
                    >
                      {resName(r)}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}
          {custom && screen === 'main' && (
            <button type="button" onClick={() => setScreen('host')} className={panelBtn} data-testid="equip-to-attachment">
              <Merge size={16} className="text-tertiary" />
              {isCn ? '其实是配件（挂在别的器材上）' : 'Turn into an attachment'}
            </button>
          )}
          {screen === 'host' && (
            <TargetPick
              note={
                isCn
                  ? `「${label}」挂在哪件器材上？用它的动作和做法改成用那件器材、配件写「${label}」，重量按那件器材算。`
                  : `Which gear does "${label}" go on? Exercises using it switch to that gear with this as the attachment.`
              }
              ids={equipIds.filter(e => !same(e) && getTagName(e))}
              onPick={e => void equipmentToAttachment(id, e).then(done)}
              testId="equip-host-targets"
            />
          )}
          {custom && screen === 'main' && (
            <button type="button" onClick={() => setScreen('merge')} className={panelBtn} data-testid="equip-merge">
              <Merge size={16} className="text-tertiary" />
              {isCn ? '并入另一个器材' : 'Merge into other gear'}
            </button>
          )}
          {screen === 'merge' && mergePick(equipIds, 'equip-merge-targets')}
          {custom && removeKey(isCn ? '删除器材' : 'Delete gear')}
          {id && screen === 'main' && renderUsedBy(usedByGear(id, 'equipment'))}
        </NamePanel>
      )}
    </>
  );
};
