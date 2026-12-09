/**
 * 场地选择器（§12.11）+ 馆档案（docs/design-plates.md §3「馆档案」，示意 docs/demos/gym-workbench.html）
 *
 * 候选来自历史训练（最近用过的排最前），不是 prefs 里的一张表 —— 见 src/utils/gyms.ts。
 * 选中即落定关闭：这是个一击操作，不配确认按钮。
 *
 * 每个馆一行「编辑」：这个馆用公斤片还是磅片、有哪些片、龙门架 / 器械 / 哑铃一档多重。
 * 可以反复进（2026-10-18 用户定）。底部「新建馆…」：起名 + 填档案，存好就用这个馆。
 * 已有的馆可以改名（2026-10-21 用户要的）：馆名记在每一场历史训练和这个馆每台器械的设置上，
 * 改名时一起改（App 的 onSaveProfile + services/appPrefs.ts renameGymIn；历史训练整批写、被杀能续见 services/gymRename.ts），按馆比的纪录照样连得上。
 * 改成已有的另一个馆的名字直接拦下；新名字也不能带半角「|」（gymNameIssue）。
 * 删除（2026-12-01 用户定）：练过的馆（含正在练这一场的，gyms.usedGyms）只能并入另一个馆（历史训练改记过去，这个馆的档案、
 * 器械设置和备注丢弃）；一场都没练过的馆可以删。只剩一个练过的馆时没有可并的对象，不给入口。
 * 并入、删馆、删台、删加片都先确认；台和加片即改即存，不跟着表单的保存走（确认框里写明）。
 *
 * 开练先选馆（startMode，2026-10-21 用户定）：开新的一场先问「这场在哪个馆练」，选了 / 存了才开；
 * 一个馆都没有就直接进「新建馆」表单（新用户不用先去别处设馆）。关掉＝这次不开练。
 * 档案表单上返回键 / × 同「回到馆列表 / 先不练了」：直接走，没存的改动不留、不问（2026-11-29 用户定）。
 * 核对单位页上返回键 / × ＝「← 返回修改」：退回表单，草稿原样。
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, MapPin, Plus } from 'lucide-react';
import { Language } from '../../../types';
import { translations } from '../../../translations';
import { Modal } from '../Modal';
import { gymNameIssue, normalizeGym } from '../../utils/gyms';
import { ADDON_EACH_MAX, ADDON_MAX, addonKey, DEFAULT_FIXED_BAR_INC, DEFAULT_KETTLEBELL_INC, defaultProfile, distinctRigs, INC_CHOICES, otherRigGroups, RIG_STEPS, rigInUnit, rigDeleteImpact, rigsOf, rigsPatch, rigUsers, sameSpec, withPlateUnit, type GymProfile, type IncSpec, type Rig } from '../../utils/loadable';
import { useExercisePrefs } from '../../contexts/ExercisePrefsContext';
import { useUserSettingsContext } from '../../contexts/UserSettingsContext';
import { useUiOverlay } from '../../contexts/UiOverlayContext';
import { keyedPatch } from '../../../services/appPrefs';
import { rigLabel, RigName } from '../PlateGlyph';
import { ScrubNumber, listStepFn } from '../ScrubNumber';

import { isStandardPlate, KG_PER_LB, plateSpec, PLATE_SPECS, type PlateUnit } from '../../utils/plates';
import { GYM_INC_MAX, PLATE_MAX, RIG_NUM_MAX } from '../../utils/load';

type IncKey = 'cable' | 'machine' | 'dumbbell' | 'kettlebell' | 'fixedBar';
const INC_ROWS: IncKey[] = ['cable', 'machine', 'dumbbell', 'kettlebell', 'fixedBar'];
/** 后加的档（旧档案没有这一项）按各自的默认 */
const LATE_INC: Partial<Record<IncKey, Record<PlateUnit, IncSpec>>> = { kettlebell: DEFAULT_KETTLEBELL_INC, fixedBar: DEFAULT_FIXED_BAR_INC };

export type PlanKind = 'plan' | 'combo';

interface GymPickerModalProps {
  open: boolean;
  lang: Language;
  /** 用过的场地，最近在前 */
  options: string[];
  /** 当前场地；undefined = 未标 */
  current?: string;
  onClose: () => void;
  /** undefined 表示清掉场地 */
  onPick: (gym: string | undefined) => void;
  /** 各馆的档案（AppPrefs.gyms） */
  profiles?: Record<string, GymProfile>;
  /** 新显示单位：新建档案默认用它的片 */
  unit?: string;
  /** 存档案。isNew：新的馆（存好就用它）；renamedFrom：这次把它从这个名字改了过来 */
  onSaveProfile: (name: string, profile: GymProfile, isNew: boolean, renamedFrom?: string) => void;
  /** 删掉一个馆。into：并入的那个馆（练过的馆必给）；不给＝没练过，只删档案 */
  onRemoveGym: (name: string, into?: string) => void;
  /** 开练前选馆：标题改问「这场在哪个馆练」，没有馆就直接开「新建馆」表单，表单关掉就整个关掉 */
  startMode?: boolean;
  /** 给计划 / 动作组合选馆：标题跟着改，不给「不标馆」 */
  ask?: PlanKind;
  /** 这份计划 / 组合记着的馆：排第一、标出来 */
  pinned?: { gym: string; kind: PlanKind };
  /** 首选项里的「馆」：只管档案。点一行进编辑，不选馆、不动在练的那场；存完回列表 */
  manage?: boolean;
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
/** 单位和片子不一样的有几档（缺的档跟片子走，不算） */
const mixedCount = (g: GymProfile) => INC_ROWS.filter(k => g[k] && g[k]!.u !== g.plateUnit).length;

export const GymPickerModal: React.FC<GymPickerModalProps> = ({
  open,
  lang,
  options,
  current,
  onClose,
  onPick,
  profiles = {},
  unit = 'kg',
  onSaveProfile,
  onRemoveGym,
  startMode = false,
  ask,
  pinned,
  manage = false,
}) => {
  const isCn = lang === Language.CN;
  /** 正在编辑的馆：null＝列表；''＝新的馆 */
  const [editing, setEditing] = useState<string | null>(null);
  /** 表单停在核对单位页时报上来的「退回表单」；返回键 / × 先走它 */
  const reviewBackRef = useRef<(() => void) | null>(null);

  /** 开练时一个馆都没有：直接进新建表单，表单就是整个弹层（关表单＝不开练） */
  const noGyms = options.length === 0 && Object.keys(profiles).length === 0;
  const formOnly = startMode && noGyms;

  useEffect(() => {
    if (open) setEditing(formOnly ? '' : null);
  }, [open]);

  const commit = (gym: string | undefined) => {
    onPick(gym);
    onClose();
  };

  const row =
    'w-full min-h-[48px] px-4 flex items-center gap-3 text-left text-small active:bg-card-hover transition-colors duration-tap ease-paper';

  const known = [...options, ...Object.keys(profiles).filter(g => !options.includes(g))];
  const first = pinned && known.includes(pinned.gym) ? pinned.gym : undefined;
  const allGyms = first ? [first, ...known.filter(g => g !== first)] : known;

  /** 表单自己的「回到馆列表 / 先不练了」：明说要走，不拦；开练时一个馆都没有就没有列表可回，整个关掉 */
  const leaveForm = () => (formOnly ? onClose() : setEditing(null));
  if (editing !== null) {
    return (
      <Modal
        isOpen={open}
        // 返回键 / ×：在核对单位页上＝「← 返回修改」；在表单上同「回到馆列表」
        onClose={() => {
          if (reviewBackRef.current) reviewBackRef.current();
          else leaveForm();
        }}
        title={editing ? (isCn ? `「${editing}」的器材` : `${editing} · gear`) : isCn ? '新的馆' : 'New gym'}
        size="sm"
        variant="sheet"
        layer="modal-2"
        // 不给下拉关：拉走时面板先划出去，在核对单位页上 onClose 只是退回表单、并不关，面板就停在屏幕外下不来；点背景也不关
        dismissOnScrim={false}
        testId="gym-profile"
      >
        <GymProfileForm
          isCn={isCn}
          name={editing}
          initial={profiles[editing] ?? defaultProfile(unit === 'lbs' ? 'lbs' : 'kg')}
          taken={allGyms}
          hasHistory={options.includes(editing)}
          onRemove={into => {
            onRemoveGym(editing, into);
            leaveForm();
          }}
          onBack={leaveForm}
          onReview={back => {
            reviewBackRef.current = back;
          }}
          starting={formOnly}
          first={noGyms}
          onSave={(name, p) => {
            onSaveProfile(name, p, !editing, editing && name !== editing ? editing : undefined);
            if (manage) setEditing(null);
            else onClose();
          }}
        />
      </Modal>
    );
  }

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title={
        ask === 'plan'
          ? isCn ? '这份计划在哪个馆练？' : 'Which gym is this plan for?'
          : ask === 'combo'
            ? isCn ? '这个组合在哪个馆练？' : 'Which gym is this combo for?'
            : startMode ? (isCn ? '这场在哪个馆练？' : 'Where are you training?') : manage ? (isCn ? '馆' : 'Gyms') : (translations.gymPickTitle[lang] as string)
      }
      size="sm"
      variant="sheet"
      layer="modal-2"
      bodyClassName="px-0"
      testId="gym-picker"
    >
      <div className="-mx-4">
        {allGyms.map((g, i) => (
          <div key={g} className="flex items-center">
            <button
              type="button"
              className={`${row} text-primary flex-1 min-w-0`}
              onClick={() => (manage ? setEditing(g) : commit(g))}
              data-testid={`gym-option-${i}`}
            >
              <span className="w-4 flex-shrink-0 text-accent">
                {!manage && g === current ? <Check size={14} strokeWidth={2.5} /> : null}
              </span>
              <MapPin size={13} className="flex-shrink-0 text-tertiary" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 flex flex-col gap-0.5">
                <span className="truncate">{g}</span>
                {/* 片子单位、没建档案、混用、上次 / 绑定放第二行小字：大字号和长馆名下馆名独占第一行，认得出是哪个馆 */}
                <span className="flex flex-wrap gap-x-2 text-micro text-tertiary">
                  {profiles[g] && (
                    <span>{profiles[g].plateUnit === 'lbs' ? (isCn ? '磅片' : 'lb') : isCn ? '公斤片' : 'kg'}</span>
                  )}
                  {/* 馆档案功能之前就在用的馆没有档案：片子单位和取整都退回默认。标出来，点右边进去存一遍就有了 */}
                  {!profiles[g] && (
                    <span className="text-warning" data-testid="gym-no-profile">
                      {isCn ? '未建档案' : 'No profile'}
                    </span>
                  )}
                  {/* 档的单位和片子不一样可以是有意的（kg 馆里一台 lb 的龙门架），只在第二行说明、不报警；存量数据不改 */}
                  {profiles[g] && mixedCount(profiles[g]) > 0 && (
                    <span data-testid="gym-mixed-units">
                      {isCn ? `${mixedCount(profiles[g])} 档是 ${profiles[g].plateUnit === 'lbs' ? 'kg' : 'lb'}` : `${mixedCount(profiles[g])} in ${profiles[g].plateUnit === 'lbs' ? 'kg' : 'lb'}`}
                    </span>
                  )}
                  {g === first ? (
                    <span data-testid="gym-pinned">
                      {pinned!.kind === 'combo' ? (isCn ? '组合' : 'combo') : isCn ? '计划' : 'plan'}
                    </span>
                  ) : g === options[0] && (
                    <span>{translations.gymLastUsed[lang] as string}</span>
                  )}
                </span>
              </span>
            </button>
            {!manage && (
              <button
                type="button"
                className="min-h-[48px] px-4 flex-shrink-0 text-label text-secondary underline underline-offset-2"
                onClick={() => setEditing(g)}
                data-testid={`gym-edit-${i}`}
              >
                {isCn ? '编辑' : 'Edit'}
              </button>
            )}
          </div>
        ))}

        {/* 清掉场地。历史记录本来就没标，这条让「标错了」有退路。 */}
        {current && !ask && !manage && (
          <button type="button" className={`${row} text-tertiary`} onClick={() => commit(undefined)}>
            <span className="w-4 flex-shrink-0" />
            <span>{translations.gymClear[lang] as string}</span>
          </button>
        )}

        <button
          type="button"
          className={`${row} text-primary border-t border-divider mt-2 font-semibold`}
          onClick={() => setEditing('')}
          data-testid="gym-new"
        >
          <Plus size={15} strokeWidth={2.5} className="flex-shrink-0" />
          {isCn ? '新建馆…' : 'New gym…'}
        </button>
      </div>
    </Modal>
  );
};

/* ── 一个馆的档案：新建 / 编辑同一张表 ── */

/**
 * 这个馆存下来的刻度（gymRigs）：配重片形式（2026-11-18，loadable.rigListKey，全馆一份）和哑铃 / 壶铃 / 固定杠铃的「台」。
 * 点一行展开就地改（2026-11-24 用户定：药丸上看得到的数这里都能改——最轻一格、每格 / 每档、单位）；
 * 别的动作还在用的形式在动作卡上删不掉（那里只是「这个动作不用了」），要删到这里来。
 * 改和删都立刻生效（不跟着表单的「保存」）：用着它的动作下次取整就按新的；删了的回到馆默认。
 * 「台」带自己的单位、档案那几行管不到它，所以也列在这里（lb 馆里一台 kg 的固定杠铃只能在这儿看见）。
 */
const KIND_NAME: Record<string, { cn: string; en: string }> = {
  '~pair': { cn: '哑铃', en: 'Dumbbells' },
  '~bell': { cn: '壶铃', en: 'Kettlebells' },
  '~fixed': { cn: '固定杠铃', en: 'Fixed barbells' },
};
/**
 * 这个馆的加片（2026-11-30 用户定，loadable.AddonSpec）：另挂在配重片摞子上的小片，全馆的配重片动作共用一份，
 * 每个动作挂几块在动作卡上拨。和存的形式一样立刻生效（不跟着表单的「保存」）；单位没设过时跟片子的单位。
 */
const GymAddon: React.FC<{ gym: string; isCn: boolean; plateUnit: PlateUnit }> = ({ gym, isCn, plateUnit }) => {
  const { appPrefs, changeAppPrefs } = useUserSettingsContext();
  const spec = appPrefs.gymAddons[addonKey(gym)];
  const u = spec?.u ?? plateUnit;
  const { confirmDelete } = useUiOverlay();
  const write = async (v: number, n: number) => {
    if (!(v > 0 && n > 0) && spec) {
      const impact = isCn
        ? '这个馆所有配重片动作都不再带加片。立即删除，不跟着表单保存。'
        : "No stack exercise at this gym will have add-on plates. Removed right away, not on Save.";
      if (!(await confirmDelete({ name: isCn ? '加片' : 'Add-on plates', impact }))) return;
    }
    changeAppPrefs(keyedPatch('gymAddons', addonKey(gym), v > 0 && n > 0 ? { v: Math.round(v * 100) / 100, u, n } : ''));
  };
  const label = isCn ? '加片每块' : 'Add-on plate';
  return (
    <div className="gym-field" data-testid="gym-addon">
      <span className="flex items-center justify-between gap-2 text-label text-secondary">
        {isCn ? '配重片的加片' : 'Add-on plates for stacks'}
        {spec && (
          <button type="button" className="min-h-[44px] px-2 font-semibold text-secondary" onClick={() => write(0, 0)} data-testid="gym-addon-remove">
            {isCn ? '删除' : 'Delete'}
          </button>
        )}
      </span>
      <div className="gym-row">
        <span className="text-label text-secondary">{label}</span>
        <div className="gym-inc-stepper">
          <ScrubNumber
            value={spec?.v ?? null}
            onCommit={n => n !== (spec?.v ?? null) && write(n ?? 0, spec?.n ?? 1)}
            min={0.1}
            max={ADDON_EACH_MAX[u]}
            stepFn={listStepFn(RIG_STEPS)}
            steps={[1, 2, 3]}
            allowEmpty
            placeholder="—"
            testId="gym-addon-each"
            ariaLabel={label}
          />
          <small className="text-label text-tertiary">{u === 'kg' ? 'kg' : 'lb'}</small>
        </div>
      </div>
      {spec && (
        <div className="gym-row">
          <span className="text-label text-secondary">{isCn ? '加片有几块' : 'How many'}</span>
          <span className="gym-seg" role="group" data-testid="gym-addon-count">
            {Array.from({ length: ADDON_MAX }, (_, i) => i + 1).map(c => (
              <button key={c} type="button" className={`min-h-[34px] min-w-[40px] px-3 text-label font-semibold ${spec.n === c ? 'seg-on' : 'text-secondary'}`} aria-pressed={spec.n === c} aria-label={isCn ? `${c} 块` : `${c} plates`} onClick={() => spec.n !== c && write(spec.v, c)}>
                {c}
              </button>
            ))}
          </span>
        </div>
      )}
    </div>
  );
};

const SavedRigs: React.FC<{ gym: string; isCn: boolean; plateUnit: PlateUnit }> = ({ gym, isCn, plateUnit }) => {
  const { appPrefs, changeAppPrefs } = useUserSettingsContext();
  const { getTagName, equipmentIds } = useExercisePrefs();
  const { confirmDelete } = useUiOverlay();
  const [open, setOpen] = useState<string | null>(null);
  const pin = { kind: 'pin' as const };
  const stacks = rigsOf(appPrefs.gymRigs, gym, pin, undefined);
  const stackIds = new Set(stacks.map(r => r.id));
  const others = otherRigGroups(appPrefs.gymRigs, gym, stackIds, eq => equipmentIds.some(id => id.toLowerCase() === eq.toLowerCase()));
  if (!stacks.length && !others.length) return null;
  const usedBy = (ids: string[]) => {
    const each = ids.map(id => rigUsers(appPrefs.gymRigPick, gym, id));
    return { count: each.reduce((n, u) => n + u.count, 0), cable: each.some(u => u.cable) };
  };
  const ul = (u: PlateUnit) => (u === 'kg' ? 'kg' : 'lb');
  const presetFn = listStepFn(RIG_STEPS);
  const segBtn = (on: boolean) => `min-h-[34px] px-3 text-label font-semibold ${on ? 'seg-on' : 'text-secondary'}`;
  const unitSeg = (r: Rig, write: (patch: Partial<IncSpec>) => void) => (
    <span className="gym-seg" role="group" data-testid="gym-rig-unit">
      {(['kg', 'lbs'] as const).map(x => (
        <button key={x} type="button" className={segBtn(r.u === x)} aria-pressed={r.u === x} onClick={() => r.u !== x && write(rigInUnit(r, x))}>
          {ul(x)}
        </button>
      ))}
    </span>
  );
  const num = (label: string, value: number | null, onCommit: (n: number | null) => void, u: PlateUnit, testId: string, opts: { allowEmpty?: boolean; placeholder?: string; max?: number } = {}) => (
    <div className="gym-row">
      <span className="text-label text-secondary">{label}</span>
      <div className="gym-inc-stepper">
        <ScrubNumber value={value} onCommit={n => n !== value && onCommit(n)} min={0.1} max={RIG_NUM_MAX} stepFn={presetFn} steps={[1, 2, 3]} testId={testId} ariaLabel={label} {...opts} />
        <small className="text-label text-tertiary">{ul(u)}</small>
      </div>
    </div>
  );
  const head = (r: Rig, label: string, users: { count: number; cable: boolean }, onRemove: () => void) => (
    <div className="gym-row">
      <button type="button" className="flex-1 min-w-0 text-left text-small text-primary min-h-[44px]" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} data-testid="gym-rig-edit">
        {label}
        <small className={`block text-micro ${r.u !== plateUnit ? 'text-warning' : 'text-tertiary'}`}>
          {isCn ? (users.count ? `${users.count} 个动作在用` : '没有动作在用') : users.count ? `${users.count} in use` : 'Unused'}
          {r.u !== plateUnit && (isCn ? ' · 和片子的单位不一样' : ' · differs from the plates')}
        </small>
      </button>
      <button
        type="button"
        className="text-label font-semibold text-secondary px-2 min-h-[44px]"
        onClick={async () => {
          const impact = rigDeleteImpact(users, false, isCn) + (isCn ? '立即删除，不跟着表单保存。' : ' Removed right away, not on Save.');
          if (await confirmDelete({ name: label, impact })) onRemove();
        }}
        data-testid="gym-stack-form-remove"
      >
        {isCn ? '删除' : 'Delete'}
      </button>
    </div>
  );
  const r2 = (n: number) => Math.round(n * 100) / 100;
  /** 空名字＝去掉 n 这个键（没起名的按刻度当名字、刻度一样的算同一种） */
  const withName = (x: Rig, n: string): Rig => {
    const { n: _old, ...rest } = x;
    return n ? { ...rest, n } : rest;
  };
  /** 起名和卡片上「这一台」的名字是同一个字段：在哪儿看到这一台，就能在哪儿改名（§6.6） */
  const nameRow = (r: Rig, onName: (n: string) => void) => (
    <div className="gym-row">
      <span className="text-label text-secondary">{isCn ? '名字' : 'Name'}</span>
      <RigName key={r.id} name={r.n ?? ''} isCn={isCn} onName={n => n !== (r.n ?? '') && onName(n)} />
    </div>
  );
  return (
    <>
      {stacks.length > 0 && (
        <div className="gym-field" data-testid="gym-stack-forms">
          <span className="text-label text-secondary">{isCn ? '存的配重片形式' : 'Saved stack formats'}</span>
          {distinctRigs(stacks, '').map(r => {
            // 刻度一样、没起名的几份在这里算一种：一起数、一起改、一起删
            const twins = stacks.filter(x => x.id === r.id || (!x.n && !r.n && sameSpec(x, r)));
            const save = (list: Rig[]) => changeAppPrefs({ gymRigs: rigsPatch(appPrefs.gymRigs, gym, pin, list) });
            // 显式给 undefined 的键（清掉最轻一格）存之前去掉
            const write = (patch: Partial<IncSpec>) =>
              save(stacks.map(x => (twins.includes(x) ? (Object.fromEntries(Object.entries({ ...x, ...patch }).filter(([, v]) => v !== undefined)) as unknown as Rig) : x)));
            return (
              <div key={r.id} className="gym-field">
                {head(r, rigLabel(r, 'pin', isCn), usedBy(twins.map(x => x.id)), () => save(stacks.filter(x => !twins.includes(x))))}
                {open === r.id && (
                  <div className="gym-field gym-rig-editor" data-testid="gym-rig-editor">
                    {/* 只改点开的这一份：刻度一样的几份里起了名的那份就不再算同一种 */}
                    {nameRow(r, n => save(stacks.map(x => (x.id === r.id ? withName(x, n) : x))))}
                    <div className="gym-row">
                      <span className="text-label text-secondary">{isCn ? '单位' : 'Unit'}</span>
                      {unitSeg(r, write)}
                    </div>
                    {num(isCn ? '最轻一格' : 'Lightest', r.s && r.s > 0 ? r.s : r.v, v => v !== null && v > 0 && write({ s: r2(v) }), r.u, 'gym-rig-start')}
                    {num(isCn ? '每格' : 'Step', r.v, v => v !== null && v > 0 && write({ v: r2(v), ...(r.s && r.s > 0 ? {} : { s: r.v }) }), r.u, 'gym-rig-step')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {others.map(g => {
        const write = (id: string, patch: Partial<IncSpec> | null) =>
          changeAppPrefs({
            gymRigs: {
              ...appPrefs.gymRigs,
              [g.key]: appPrefs.gymRigs[g.key].flatMap(x => (x.id !== id ? [x] : patch ? [{ id: x.id, ...(x.n ? { n: x.n } : {}), v: x.v, u: x.u, ...patch } as Rig] : [])),
            },
          });
        const rename = (id: string, n: string) =>
          changeAppPrefs({ gymRigs: { ...appPrefs.gymRigs, [g.key]: appPrefs.gymRigs[g.key].map(x => (x.id !== id ? x : withName(x, n))) } });
        // 键是「器材」「~画法」，或固定器械上的「tagMachine~画法」（rigListKey）：后者写成「固定器械 · 哑铃」
        const kindName = (k: string) => (KIND_NAME[k] ? (isCn ? KIND_NAME[k].cn : KIND_NAME[k].en) : '');
        const [eqPart, kindPart] = g.eq.startsWith('~') ? ['', g.eq] : [g.eq.split('~')[0], g.eq.includes('~') ? '~' + g.eq.split('~')[1] : ''];
        const title = [eqPart && getTagName(eqPart), kindPart && (kindName(kindPart) || kindPart)].filter(Boolean).join(' · ');
        return (
          <div key={g.key} className="gym-field" data-testid="gym-other-rigs">
            <span className="text-label text-secondary">{isCn ? `存的「${title}」` : `Saved: ${title}`}</span>
            {g.list.map(r => (
              <div key={r.id} className="gym-field">
                {head(r, r.n || `${isCn ? '每档' : 'Step'} ${r2(r.v)} ${ul(r.u)}`, usedBy([r.id]), () => write(r.id, null))}
                {open === r.id && (
                  <div className="gym-field gym-rig-editor" data-testid="gym-rig-editor">
                    {nameRow(r, n => rename(r.id, n))}
                    <div className="gym-row">
                      <span className="text-label text-secondary">{isCn ? '单位' : 'Unit'}</span>
                      {unitSeg(r, patch => write(r.id, { v: patch.v, u: patch.u, ...(patch.was ? { was: patch.was } : {}) }))}
                    </div>
                    {num(isCn ? '每档' : 'Step', r.v, v => v !== null && v > 0 && write(r.id, { v: r2(v) }), r.u, 'gym-rig-step')}
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </>
  );
};

function GymProfileForm({
  isCn,
  name,
  initial,
  taken,
  onBack,
  onSave,
  onReview,
  hasHistory,
  onRemove,
  starting = false,
  first,
}: {
  isCn: boolean;
  /** ''＝新的馆（要起名） */
  name: string;
  initial: GymProfile;
  taken: string[];
  onBack: () => void;
  onSave: (name: string, p: GymProfile) => void;
  /** 这个馆练过没有：练过＝只能并入另一个馆，没有＝能删 */
  hasHistory: boolean;
  onRemove: (into?: string) => void;
  /** 进 / 出核对单位页时报一次：在核对页上给「退回表单」，不在报 null（卸载时也报 null） */
  onReview: (back: (() => void) | null) => void;
  /** 开练前一个馆都没有、直接进的这张表：存好就开练，退出就是这次先不练 */
  starting?: boolean;
  /**
   * 一个馆都还没有（2026-12-08 用户定）：只问馆名和片子单位，其余折进「更多器材设置」，不过核对单位页。
   */
  first: boolean;
}) {
  const [more, setMore] = useState(false);
  const [p, setP] = useState<GymProfile>(() => JSON.parse(JSON.stringify(initial)));
  const [nm, setNm] = useState(name);
  const [err, setErr] = useState('');
  /** 正在挑并入哪个馆 */
  const [merging, setMerging] = useState(false);
  const others = taken.filter(g => g !== name);
  /** 点了「下一步」：先过一遍单位确认页（2026-11-24 用户定），那里确认了才真的存 */
  const [review, setReview] = useState(false);
  useEffect(() => {
    onReview(review ? () => setReview(false) : null);
    return () => onReview(null);
  }, [review]);

  const { confirm, confirmDelete } = useUiOverlay();
  const { appPrefs } = useUserSettingsContext();
  const notes = Object.keys(appPrefs.gymNotes).filter(k => k.startsWith(`${name}|`)).length;
  const setUnit = async (u: PlateUnit) => {
    if (p.plateUnit === u) return;
    // 片子挑过（点掉过、加过自定义片）才问：换单位会清回标准片，重挑得一片片点（2026-11-30 用户定，表单没存也问）
    const std = defaultProfile(p.plateUnit).plates;
    const picked = p.plates.length !== std.length || p.plates.some(w => !std.includes(w));
    if (
      picked &&
      !(await confirm({
        message: isCn
          ? `换成${u === 'kg' ? '公斤' : '磅'}片，这个馆挑好的片子（点掉的、自定义的）会全部换回${u === 'kg' ? '公斤' : '磅'}的标准片，要重新一片片挑。`
          : `Switching to ${u === 'kg' ? 'kg' : 'lb'} plates resets the plates you picked here (removed and custom ones) to the standard ${u === 'kg' ? 'kg' : 'lb'} set.`,
        confirmLabel: isCn ? '换' : 'Switch',
      }))
    )
      return;
    // 片子表重置、跟着馆走的各档一起换单位，单独设成别的单位的那档不动（utils/loadable withPlateUnit）
    setP(withPlateUnit(p, u));
    setCu(u);
  };
  const togglePlate = (w: number) => {
    const has = p.plates.includes(w);
    // 至少留一种片：一片都没有就什么都挂不上
    if (has && p.plates.length <= 1) return;
    setP({ ...p, plates: has ? p.plates.filter(x => x !== w) : [...p.plates, w].sort((a, b) => b - a) });
  };
  /**
   * 自定义片（2026-10-20 用户定，方案 A）：一律按馆的单位存，四舍五入到 0.05；
   * 片子自己是另一种单位（kg 馆里的 45 lb 片）就在这里换算好（= 20.4 kg），不做 kg / lb 混挂。
   */
  const [cw, setCw] = useState('');
  const [cu, setCu] = useState<PlateUnit>(initial.plateUnit);
  const cwNum = Number.parseFloat(cw.replace(',', '.'));
  /** 一片最重 PLATE_MAX（馆的单位）；输入框的上限按这片自己的单位换算（kg 馆里填 lb 片最多 220） */
  const customMax = cu === p.plateUnit ? PLATE_MAX : Math.floor(cu === 'lbs' ? PLATE_MAX / KG_PER_LB : PLATE_MAX * KG_PER_LB);
  const customIn = (() => {
    if (!(cwNum > 0)) return null;
    const v = cu === p.plateUnit ? cwNum : cu === 'lbs' ? cwNum * KG_PER_LB : cwNum / KG_PER_LB;
    const r = Math.round(v * 20) / 20;
    return r > 0 && r <= PLATE_MAX ? r : null;
  })();
  const addCustom = () => {
    if (customIn === null) return;
    if (!p.plates.includes(customIn)) setP({ ...p, plates: [...p.plates, customIn].sort((a, b) => b - a) });
    setCw('');
  };
  const customPlates = p.plates.filter(w => !isStandardPlate(p.plateUnit, w));
  // 壶铃 / 固定杠铃一档是后加的，旧档案没有这一项 → 按默认
  const incOf = (key: IncKey): IncSpec => p[key] ?? LATE_INC[key]![p.plateUnit];
  const stepInc = (key: IncKey, d: 1 | -1) => {
    const c = incOf(key);
    // 打过表外的数（3）：按大小走到表里紧挨着的那一格（审查 C：原来从表头算起，3 点 ＋ 跳成 1）
    setP({ ...p, [key]: { ...c, v: listStepFn(INC_CHOICES[c.u])(c.v, d, 1) } });
  };
  // 换这一档的单位＝换成那种单位的默认，最轻一格一起清掉（器械上印的是新单位，旧的那格换算过来不是整数）
  const setIncUnit = (key: IncKey, u: PlateUnit) => {
    const c = incOf(key);
    if (c.u === u) return;
    const def = defaultProfile(u)[key] ?? LATE_INC[key]![u];
    setP({ ...p, [key]: { u, v: def.v } as IncSpec });
  };
  /**
   * 龙门架 / 固定器械的最轻一格（审查 B6：12.5 lb 起、每格 5 的龙门架设在馆默认上，就不用每个动作各存一台）。
   * 空着＝从一档起。取整和换单位都已认 s（profileIn / withPlateUnit）。
   */
  const setStart = (key: 'cable' | 'machine', n: number | null) => {
    const { s: _old, ...c } = incOf(key);
    setP({ ...p, [key]: n !== null && n > 0 && n <= RIG_NUM_MAX ? { ...c, s: Math.round(n * 100) / 100 } : c });
  };

  const save = () => {
    const n = normalizeGym(nm) ?? '';
    // 空名、新建撞上已有的馆 / 改名改成另一个已有的馆（不做合并）、新名字带半角「|」：都拦下（gymNameIssue）
    const issue = gymNameIssue(nm, name, taken);
    if (issue === 'empty') {
      setErr(isCn ? '先给这个馆起个名字' : 'Give this gym a name first');
      return;
    }
    if (issue === 'taken') {
      setErr(
        name
          ? isCn ? `已有「${n}」，换个名字` : `"${n}" already exists — pick another name`
          : isCn ? `已有「${n}」，请回列表编辑它` : `"${n}" already exists — edit it from the list`,
      );
      return;
    }
    if (issue === 'pipe') {
      setErr(isCn ? '馆名里不能有「|」' : "Gym names can't contain |");
      return;
    }
    if (first) onSave(n, p);
    else setReview(true);
  };
  /** 单位和片子不一样的档。可以是有意的（kg 馆里一台 lb 的龙门架），所以只标出来、不拦 */
  const offKeys = INC_ROWS.filter(k => incOf(k).u !== p.plateUnit);
  const unitName = (u: PlateUnit) => (u === 'kg' ? 'kg' : 'lb');

  const seg = (on: boolean) =>
    `min-h-[34px] px-3 text-label font-semibold ${on ? 'seg-on' : 'text-secondary'}`;
  const inc = (key: IncKey, label: string) => (
    <div className="gym-field">
      <div className="gym-row">
      <span className="text-label text-secondary">{label}</span>
      <div className="gym-inc-stepper">
        <button type="button" onClick={() => stepInc(key, -1)} aria-label={isCn ? '轻一点' : 'Smaller'}>−</button>
        <ScrubNumber
          value={incOf(key).v}
          onCommit={n => n !== null && n > 0 && n <= GYM_INC_MAX && setP({ ...p, [key]: { ...incOf(key), v: n } })}
          min={0.25}
          max={GYM_INC_MAX}
          stepFn={listStepFn(INC_CHOICES[incOf(key).u])}
          steps={[1, 2, 4]}
          testId={`gym-inc-${key}`}
          ariaLabel={label}
        />
        <button type="button" onClick={() => stepInc(key, 1)} aria-label={isCn ? '重一点' : 'Bigger'}>＋</button>
        <span className="gym-seg" role="group">
          <button type="button" className={seg(incOf(key).u === 'kg')} aria-pressed={incOf(key).u === 'kg'} onClick={() => setIncUnit(key, 'kg')}>kg</button>
          <button type="button" className={seg(incOf(key).u === 'lbs')} aria-pressed={incOf(key).u === 'lbs'} onClick={() => setIncUnit(key, 'lbs')}>lb</button>
        </span>
      </div>
      </div>
      {(key === 'cable' || key === 'machine') && (
        <div className="gym-row">
          <span className="text-label text-secondary">{isCn ? '最轻一格' : 'Lightest'}</span>
          <div className="gym-inc-stepper">
            <ScrubNumber
              value={incOf(key).s ?? null}
              onCommit={n => setStart(key, n)}
              allowEmpty
              min={0.1}
              max={RIG_NUM_MAX}
              // 空着时从 min 起拖：第一档落在一档本身（不是 0.1 + 一档）
              stepFn={(v, d, m) => (v < incOf(key).v - 1e-9 ? incOf(key).v : Math.max(incOf(key).v, v + d * m * incOf(key).v))}
              steps={[1, 2, 4]}
              placeholder={fmt(incOf(key).v)}
              testId={`gym-start-${key}`}
              ariaLabel={isCn ? `${label}最轻一格` : `${label} lightest`}
            />
            <small className="text-label text-tertiary">{incOf(key).u === 'kg' ? 'kg' : 'lb'}</small>
          </div>
        </div>
      )}
    </div>
  );

  if (review) {
    const rowLabel: Record<IncKey, string> = isCn
      ? { cable: '龙门架', machine: '固定器械', dumbbell: '哑铃', kettlebell: '壶铃', fixedBar: '固定杠铃' }
      : { cable: 'Cable machine', machine: 'Machines', dumbbell: 'Dumbbells', kettlebell: 'Kettlebells', fixedBar: 'Fixed barbells' };
    const unitSeg = (u: PlateUnit, set: (x: PlateUnit) => void, testId: string) => (
      <span className="gym-seg" role="group" data-testid={testId}>
        {(['kg', 'lbs'] as const).map(x => (
          <button key={x} type="button" className={seg(u === x)} aria-pressed={u === x} onClick={() => set(x)} data-testid={`${testId}-${x}`}>
            {unitName(x)}
          </button>
        ))}
      </span>
    );
    return (
      <div className="gym-form" data-testid="gym-profile-review">
        <p className="text-small text-primary font-semibold">{isCn ? `核对「${normalizeGym(nm)}」每类器材的单位` : `Check the unit of each kind of gear at ${normalizeGym(nm)}`}</p>
        <p className="text-micro text-tertiary">
          {isCn ? '动作卡上的数和 ± 一档都按这里的单位。改单位会把那一档换成该单位的常见值。' : 'Card numbers and ± steps follow these units. Changing a unit resets that step to its common value.'}
        </p>
        <div className="gym-row">
          <span className="text-label text-secondary">
            {isCn ? '杠铃片' : 'Plates'}
            <small className="block text-micro text-tertiary">{p.plates.map(fmt).join(' · ')}</small>
          </span>
          {unitSeg(p.plateUnit, setUnit, 'gym-review-plates')}
        </div>
        {INC_ROWS.map(k => {
          const c = incOf(k);
          const off = c.u !== p.plateUnit;
          return (
            <div key={k} className="gym-row" data-testid={`gym-review-${k}`}>
              <span className="text-label text-secondary">
                {rowLabel[k]}
                <small className={`block text-micro ${off ? 'text-warning' : 'text-tertiary'}`}>
                  {isCn ? `一档 ${fmt(c.v)} ${unitName(c.u)}` : `Step ${fmt(c.v)} ${unitName(c.u)}`}
                  {off && (isCn ? ' · 和片子的单位不一样' : ' · differs from the plates')}
                </small>
              </span>
              {unitSeg(c.u, u => setIncUnit(k, u), `gym-review-unit-${k}`)}
            </div>
          );
        })}
        {offKeys.length > 0 && (
          <button
            type="button"
            className="w-full min-h-[44px] text-label font-semibold text-accent"
            onClick={() => setP(offKeys.reduce<GymProfile>((q, k) => ({ ...q, [k]: defaultProfile(p.plateUnit)[k] ?? LATE_INC[k]![p.plateUnit] }), p))}
            data-testid="gym-review-align"
          >
            {isCn ? `这 ${offKeys.length} 档都改成 ${unitName(p.plateUnit)}` : `Switch these ${offKeys.length} to ${unitName(p.plateUnit)}`}
          </button>
        )}
        {name && <SavedRigs gym={name} isCn={isCn} plateUnit={p.plateUnit} />}
        {name && <GymAddon gym={name} isCn={isCn} plateUnit={p.plateUnit} />}
        <button type="button" className="ui-btn-primary w-full min-h-[48px] mt-2" onClick={() => onSave(normalizeGym(nm), p)} data-testid="gym-review-confirm">
          {name ? (isCn ? '保存' : 'Save') : starting ? (isCn ? '保存并开练' : 'Save and start') : isCn ? '保存并使用' : 'Save and use'}
        </button>
        <button type="button" className="w-full min-h-[44px] text-label text-secondary" onClick={() => setReview(false)} data-testid="gym-review-back">
          {isCn ? '← 返回修改' : '← Back to edit'}
        </button>
      </div>
    );
  }

  return (
    <div className="gym-form" data-testid="gym-profile-form">
      {/* 编辑已有的馆也能改名：历史训练和器械设置上的馆名一起改 */}
      <label className="gym-field">
        <span className="text-label text-secondary">{isCn ? '馆名' : 'Name'}</span>
        <input
          className="ui-input"
          value={nm}
          onChange={e => {
            setNm(e.target.value);
            setErr('');
          }}
          placeholder={isCn ? '如：公司楼下' : 'e.g. Office gym'}
          autoComplete="off"
          data-testid="gym-profile-name"
        />
      </label>
      {/* 删除挨着馆名（§6.6）。不放进上面的 label：点「馆名」两个字会变成点它 */}
      {name && (!hasHistory || others.length > 0) && (
        <div className="gym-field" data-testid="gym-remove">
          {merging ? (
            <>
              <span className="text-label text-secondary">
                {isCn ? `并入哪个馆？「${name}」的训练都改记到那边` : `Merge into which gym? Workouts at "${name}" move there`}
              </span>
              {others.map(g => (
                <button
                  key={g}
                  type="button"
                  className="min-h-[44px] px-3 rounded-control border border-divider text-left text-small text-primary active:bg-card-hover"
                  onClick={async () => {
                    // 合不回去：并过去的训练和那边原有的分不开了，这个馆的档案也没了（§12.5 通则 3 规则 1）
                    if (
                      await confirm({
                        message: isCn
                          ? `把「${name}」并入「${g}」？「${name}」的训练都改记到「${g}」，它的片子和器械设置丢掉${notes ? `，本馆备注 ${notes} 条会删除` : ''}。并了就分不回来。`
                          : `Merge "${name}" into "${g}"? Its workouts move to "${g}" and its plates and machine settings are dropped${notes ? `, along with ${notes} gym ${notes === 1 ? 'note' : 'notes'}` : ''}. This can't be split back.`,
                        confirmLabel: isCn ? '并入' : 'Merge',
                        danger: true,
                      })
                    )
                      onRemove(g);
                  }}
                  data-testid="gym-merge-into"
                >
                  {g}
                </button>
              ))}
              <button type="button" className="tap-44 self-end text-label font-semibold text-secondary" onClick={() => setMerging(false)}>
                {isCn ? '不并了' : 'Cancel'}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="tap-44 self-end text-label font-semibold text-secondary"
              onClick={async () => {
                if (hasHistory) return setMerging(true);
                const impact = isCn
                  ? `这个馆的片子和器械设置一起删掉${notes ? `，本馆备注 ${notes} 条也删除` : ''}。立即删除，不跟着表单保存。`
                  : `Its plates and machine settings are deleted${notes ? `, along with ${notes} gym ${notes === 1 ? 'note' : 'notes'}` : ''}. Removed right away, not on Save.`;
                if (await confirmDelete({ name, impact })) onRemove();
              }}
              data-testid="gym-remove-btn"
            >
              {hasHistory ? (isCn ? '并入另一个馆…' : 'Merge into another gym…') : isCn ? '删除这个馆' : 'Delete this gym'}
            </button>
          )}
        </div>
      )}
      <div className="gym-row">
        <span className="text-label text-secondary">{isCn ? '片子' : 'Plates'}</span>
        <span className="gym-seg" role="group">
          <button type="button" className={seg(p.plateUnit === 'kg')} aria-pressed={p.plateUnit === 'kg'} onClick={() => setUnit('kg')}>
            {isCn ? '公斤片' : 'kg plates'}
          </button>
          <button type="button" className={seg(p.plateUnit === 'lbs')} aria-pressed={p.plateUnit === 'lbs'} onClick={() => setUnit('lbs')}>
            {isCn ? '磅片' : 'lb plates'}
          </button>
        </span>
      </div>
      {first && (
        <button type="button" className="tap-44 self-start text-label font-semibold text-secondary" aria-expanded={more} onClick={() => setMore(!more)} data-testid="gym-more">
          {isCn ? '更多器材设置' : 'More gear settings'} {more ? '▴' : '▾'}
        </button>
      )}
      {(!first || more) && (
      <>
      <div className="gym-field">
        <span className="text-label text-secondary">{isCn ? '点亮这个馆有的片（划掉的没有）' : 'Light up the plates this gym has (crossed out = none)'}</span>
        <div className="gym-chips">
          {PLATE_SPECS[p.plateUnit].map(s => (
            <button
              key={s.w}
              type="button"
              aria-pressed={p.plates.includes(s.w)}
              onClick={() => togglePlate(s.w)}
              data-testid={`gym-plate-${s.w}`}
            >
              <i className={`plate-${s.token}`} style={{ height: s.dia >= 400 ? 22 : 14 }} />
              {fmt(s.w)}
            </button>
          ))}
          {customPlates.map(w => {
            const sp = plateSpec(p.plateUnit, w);
            return (
              <button
                key={`c${w}`}
                type="button"
                aria-pressed
                onClick={() => togglePlate(w)}
                aria-label={isCn ? `删除自定义片 ${fmt(w)}` : `Remove custom plate ${fmt(w)}`}
                data-testid={`gym-plate-custom-${w}`}
              >
                {sp && <i className={`plate-${sp.token}`} style={{ height: sp.dia >= 400 ? 22 : 14 }} />}
                {fmt(w)} ×
              </button>
            );
          })}
        </div>
      </div>
      <div className="gym-field">
        <span className="text-label text-secondary">
          {isCn ? '加一种片（八角片、自带的微调片…）' : 'Add a plate (odd sizes, your own micro plates…)'}
        </span>
        {/* 输入框吃剩下的宽度，单位和「添加」按自己的宽度排（原来 fill 的输入框占满整行，lb 被裁、「添加」竖成两行） */}
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <ScrubNumber
              value={cw.trim() === '' || !Number.isFinite(Number.parseFloat(cw)) ? null : Number.parseFloat(cw)}
              onCommit={n => setCw(n === null ? '' : String(n))}
              allowEmpty
              live
              min={0.05}
              max={customMax}
              steps={cu === 'kg' ? [0.25, 0.5, 1, 2.5] : [0.5, 1, 2.5, 5]}
              placeholder={p.plateUnit === 'kg' ? '0.5' : '51'}
              ariaLabel={isCn ? '这片多重' : 'Plate weight'}
              testId="gym-custom-weight"
              fill
              className="ui-input"
            />
          </div>
          <span className="gym-seg flex-none" role="group" aria-label={isCn ? '这片自己的单位' : 'This plate is in'}>
            <button type="button" className={seg(cu === 'kg')} aria-pressed={cu === 'kg'} onClick={() => setCu('kg')}>kg</button>
            <button type="button" className={seg(cu === 'lbs')} aria-pressed={cu === 'lbs'} onClick={() => setCu('lbs')} data-testid="gym-custom-unit-lbs">lb</button>
          </span>
          <button
            type="button"
            disabled={customIn === null}
            onClick={addCustom}
            className="flex-none min-h-[36px] px-3 whitespace-nowrap text-label font-semibold text-accent disabled:text-tertiary"
            data-testid="gym-custom-add"
          >
            {isCn ? '添加' : 'Add'}
          </button>
        </div>
        {customIn !== null && cu !== p.plateUnit && (
          <p className="text-micro text-tertiary" data-testid="gym-custom-converted">
            {isCn
              ? `按这个馆的单位记：= ${fmt(customIn)} ${p.plateUnit === 'kg' ? 'kg' : 'lb'}`
              : `Saved in this gym's unit: = ${fmt(customIn)} ${p.plateUnit === 'kg' ? 'kg' : 'lb'}`}
          </p>
        )}
      </div>
      {inc('cable', isCn ? '龙门架一档' : 'Cable machine step')}
      {inc('machine', isCn ? '固定器械一档' : 'Machine step')}
      {name && <SavedRigs gym={name} isCn={isCn} plateUnit={p.plateUnit} />}
        {name && <GymAddon gym={name} isCn={isCn} plateUnit={p.plateUnit} />}
      {inc('dumbbell', isCn ? '哑铃一档' : 'Dumbbell step')}
      {inc('kettlebell', isCn ? '壶铃一档' : 'Kettlebell step')}
      {inc('fixedBar', isCn ? '固定杠铃一档' : 'Fixed barbell step')}
      </>
      )}
      {err && <p className="text-label text-warning">{err}</p>}
      <button type="button" className="ui-btn-primary w-full min-h-[48px] mt-2" onClick={save} data-testid="gym-profile-save">
        {!first ? (isCn ? '下一步' : 'Next') : starting ? (isCn ? '保存并开练' : 'Save and start') : isCn ? '保存并使用' : 'Save and use'}
      </button>
      <button type="button" className="w-full min-h-[44px] text-label text-secondary" onClick={onBack}>
        {starting ? (isCn ? '取消' : 'Cancel') : isCn ? '← 回到馆列表' : '← Back to gyms'}
      </button>
    </div>
  );
}
