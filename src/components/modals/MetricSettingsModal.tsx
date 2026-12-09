/**
 * 动作设置（卡片 ⋯ → 动作设置）。2026-10-23 按「改的是谁」分三层，每层只管自己那份：
 *
 *   做法 [窄握 ▾]                        单位 kg|lb
 *   ─ 这个动作 · 所有做法、所有馆共用
 *       名称（输入框）  类型 / 部位 / 细分（属性表）  记录哪些数（标签 + 自定义 + 恢复默认）
 *   ─ 做法「窄握」 · 只管这个做法          （只有标准时叫「器材与阻力」）
 *       器材 ›   阻力 ›                    ← 阻力是「自重」＝带正负记（原「负荷记法」并进来）
 *   ─ 在 X 的这一台 · 只在这个馆           （训练里从卡片打开才有）
 *       卡片把这台器械的设置 portal 进来；条件不够时卡片放一句缺什么
 *
 * 做法切换只换编辑对象，不换卡片上的做法。「这一台」只给卡片上正用的做法设（状态在卡片上）。
 * 每项都是点了就存（名称失焦 / 回车存），底栏只有「完成」。和添加动作里的动作面板同一种提交方式（审查 C4）。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { Language } from '../../../types';
import { translations } from '../../../translations';
import { Modal } from '../Modal';
import { STANDARD_METRICS } from '../../constants/exercises';
import { useExercisePrefs } from '../../contexts/ExercisePrefsContext';
import { useWorkoutContext } from '../../contexts/WorkoutContext';
import { useUserSettingsContext } from '../../contexts/UserSettingsContext';
import { addMetricDefPatch, keyedPatch, METRIC_UNIT_MAX, removeMetricDefsPatch, type MetricDir } from '../../../services/appPrefs';
import { mergeOverride } from '../../utils/exerciseOverride';
import { customKeyInUse, customKeysIn, metricUsers, recordedNames, typedMetricKey } from '../../utils/metricDefaults';
import { regionList, variantAttrs } from '../../utils/exerciseAttrs';
import { ExerciseAttrFields, type AttrValue } from '../ExerciseAttrFields';
import { hasRegionSection } from '../RegionChooser';
import { NameEdit } from '../NameEdit';

interface MetricSettingsModalProps {
  open: boolean;
  exerciseName: string | null;
  lang: Language;
  /** 记录项恢复默认（外面先弹确认） */
  onResetMetrics: () => Promise<void> | void;
  /** 关掉了一个记录项（还剩 keep）：外面把工作台上这个动作指针以下、没改过的那一格清掉（上架审查 gap-2#2） */
  onMetricsNarrowed: (name: string, keep: string[]) => void;
  onClose: () => void;
  /** 在这里改了名：外面把打开的名字换成新名（标题、按名字取的记录项跟着对上） */
  onRenamed: (name: string) => void;
  /** 训练里从卡片打开（单卡或动作组合成员）：卡片上正用的做法、这场的馆。不传＝从动作库等处打开，没有「这一台」。 */
  card?: { variantId?: string; gym?: string };
  /** 「这一台」的挂载点：卡片把这台器械的设置行 portal 进来 */
  gymSlotRef?: (el: HTMLElement | null) => void;
  /** 从大图的小药丸进来：打开后滚到「这一台」 */
  focusGym?: boolean;
}

export const MetricSettingsModal: React.FC<MetricSettingsModalProps> = ({
  open,
  exerciseName,
  lang,
  onResetMetrics,
  onMetricsNarrowed,
  onClose,
  onRenamed,
  card,
  gymSlotRef,
  focusGym,
}) => {
  const {
    getActiveMetrics,
    toggleMetric,
    exerciseMetricConfigs,
    customMetricKeys,
    findExerciseDef,
    exerciseOverrides,
    variantsOf,
    attrsOf,
    saveExerciseAttrs,
    setVariantAttrs,
    setAttachment,
    clearSignedLoad,
    signedLoadOf,
    standardNameOf,
    renameExercise,
    resolveName,
    regionsOf,
  } = useExercisePrefs();
  const isCn = lang === Language.CN;
  const isOpen = open && !!exerciseName;
  const name = exerciseName ?? '';
  const def = name ? findExerciseDef(name) : undefined;

  // 正在改的做法（undefined＝标准）。每次打开从卡片上正用的那个开始
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  // 自建记录项的表单：新建（key 为空）和改已有的（名字不能改，它就是键）同一张
  const [customForm, setCustomForm] = useState<{ key?: string; name: string; unit: string; dir: MetricDir | null } | null>(null);
  const { appPrefs, changeAppPrefs } = useUserSettingsContext();
  const metricDefs = appPrefs.metricDefs;
  const [shownFor, setShownFor] = useState<string | null>(null);
  const shownName = def ? resolveName(name) : name;
  const [nameDraft, setNameDraft] = useState(shownName);
  // 按动作认：在这里改了名，外面换成新名时不算重新打开（正在改的做法等不清掉）
  const openKey = isOpen ? (def?.id ?? exerciseName) : null;
  if (openKey !== shownFor) {
    setShownFor(openKey);
    setEditing(card?.variantId);
    setMenuOpen(false);
    setCustomForm(null);
    // 上次重名被拒、没改就关掉的草稿不留到下一次
    setNameDraft(shownName);
  }

  const gymRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!isOpen || !focusGym) return;
    // 卡片拿到挂载点后下一轮才渲染进来，弹窗还在进场动画里（滚了也被吞），所以等内容到了、动画过了再滚
    let tries = 0;
    let t = window.setTimeout(function tick() {
      const el = gymRef.current;
      if (el?.querySelector('.metric-gym-slot')?.childElementCount) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      else if (++tries < 10) t = window.setTimeout(tick, 60);
    }, 260);
    return () => window.clearTimeout(t);
  }, [isOpen, focusGym]);

  const merged = def ? mergeOverride(def, exerciseOverrides[def.id]) : undefined;
  const variants = merged ? variantsOf(name) : [];
  const v = editing ? variants.find(x => x.id === editing) : undefined;
  // 做法被删了（或从别处带进来的 id 认不出）：按标准
  const editingId = v?.id;
  const cardio = merged?.category === 'CARDIO';
  const activeMetrics = name ? getActiveMetrics(name) : [];
  const { workouts, currentWorkout } = useWorkoutContext();
  const allWorkouts = useMemo(() => [...workouts, currentWorkout], [workouts, currentWorkout]);
  // 历史里记过数的自定义项：关掉以后照样列着，能点回来（审查 gap-5#8）；没记过数的错字项关掉就消失
  const historyCustoms = useMemo(() => (name ? customKeysIn(allWorkouts, resolveName, name) : []), [allWorkouts, resolveName, name]);
  const metricName = (m: string) => translations[m as keyof typeof translations]?.[lang] || m.replace('custom_', '');
  const customKeys = Array.from(new Set([...activeMetrics, ...historyCustoms])).filter(m => m.startsWith('custom_'));
  /** 自定义项还有没有别处在用（别的动作开着、哪一场记过数）：没有的话关掉时定义一起删 */
  const customInUse = (m: string) => customKeyInUse(m, allWorkouts, exerciseMetricConfigs, resolveName, name);
  /** 在这个动作上关掉一项（记录项那排 chip 和自定义表单的删除共用） */
  const turnOff = (m: string) => {
    toggleMetric(name, m);
    // 没人用了的自定义项：定义一起删，打错字建的不会永远留在首选项的列表里
    if (m.startsWith('custom_') && !customInUse(m)) changeAppPrefs(removeMetricDefsPatch([m]));
    // 关掉的不是最后一项（最后一项关不掉，toggleMetric 会留一项）：工作台上藏着的旧值跟着清
    if (activeMetrics.length > 1) onMetricsNarrowed(name, activeMetrics.filter(x => x !== m));
  };
  /** 正在改的这一项几个动作在用（改单位 / 方向时写明） */
  const editKeyNow = customForm?.key;
  const editUsers = useMemo(
    () => (editKeyNow ? metricUsers(editKeyNow, exerciseMetricConfigs, allWorkouts, resolveName).size : 0),
    [editKeyNow, exerciseMetricConfigs, allWorkouts, resolveName],
  );
  const dirLabel = (d: MetricDir) =>
    d === 'up' ? (isCn ? '越大越好' : 'Higher is better') : d === 'down' ? (isCn ? '越小越好' : 'Lower is better') : isCn ? '只记录不比' : 'Just log';

  /* ── 名称：输入框，失焦 / 回车存（同动作面板） ── */
  useEffect(() => setNameDraft(shownName), [shownName]);
  const commitRename = () => {
    const next = nameDraft.trim();
    if (!def || !next || next === shownName) {
      setNameDraft(shownName);
      return;
    }
    // 重名会被拒（已 toast），输入框留着让人改
    if (renameExercise(def.id, next)) onRenamed(next);
  };

  const variantLabel = (id: string | undefined) =>
    id ? variants.find(x => x.id === id)?.name ?? '' : standardNameOf(name);

  /* ── 动作本身的属性：第一层改类型 / 部位 / 细分，第二层「标准」改器材 / 阻力 ── */
  const exAttrs: AttrValue | null = merged
    ? {
        category: merged.category || 'STRENGTH',
        bodyPart: merged.bodyPart || '',
        regions: regionList(merged),
        equipment: merged.equipment ?? '',
        resistance: merged.resistance,
        attachment: merged.attachment ?? '',
      }
    : null;
  const own = variantAttrs(v);
  const effective = merged ? attrsOf(merged, editingId) : null;
  const signedNow = name ? signedLoadOf({ name, variantId: editingId }) : false;
  const byResistance = effective?.resistance === 'bodyweight';
  const attrRows = cardio ? (['equipment'] as const) : (['equipment', 'resistance', 'attachment'] as const);

  /** 动作这一层的类型 / 部位 / 细分：部位换了、细分没跟着选，存成未细分（细分只认当前部位下的，同动作面板） */
  const savePart = (nv: AttrValue) => {
    if (!def || !exAttrs) return;
    const regions = hasRegionSection(nv.bodyPart, nv.category, regionsOf) ? nv.regions : [];
    saveExerciseAttrs(def.id, { ...exAttrs, category: nv.category, bodyPart: nv.bodyPart, regions }, recordedNames(allWorkouts, resolveName).has(resolveName(name)));
  };
  const saveStandard = (nv: AttrValue) => {
    if (!def || !exAttrs) return;
    // 配件单独存，不碰器材 / 阻力（也就不用作废「负荷记法」）
    if ((nv.attachment ?? '') !== exAttrs.attachment) return setAttachment(name, undefined, nv.attachment);
    if (nv.equipment === exAttrs.equipment && nv.resistance === exAttrs.resistance) return;
    // 不改类型，用不着落定记录项
    saveExerciseAttrs(def.id, { ...exAttrs, equipment: nv.equipment, resistance: nv.resistance }, false);
    // 改了动作的器材 / 阻力：旧的「负荷记法」开关作废，以后跟着阻力走
    clearSignedLoad(name);
  };
  const saveVariant = (nv: AttrValue) => {
    if (!v) return;
    if (nv.attachment !== v.attachment) return setAttachment(name, v.id, nv.attachment);
    if (nv.equipment === (own?.equipment ?? '') && nv.resistance === own?.resistance) return;
    setVariantAttrs(name, v.id, nv.equipment, nv.resistance);
  };

  const sectionHead = (title: string, note?: string, aside?: React.ReactNode) => (
    <div className="metric-sec-head">
      <b>{title}</b>
      {note && <small>{note}</small>}
      {aside}
    </div>
  );

  /* ── 这一台 ── */
  // 卡上的做法先按做法表认：编辑旧训练时记录上本来就带着已删的做法，认不出就当标准（不然提示里括号是空的，审查 gap-2#4）
  const cardVid = card?.variantId && variants.some(x => x.id === card.variantId) ? card.variantId : undefined;
  const onCardVariant = cardVid === editingId;
  const gymNote =
    card && !onCardVariant
      ? isCn
        ? `这一台跟卡片上的做法（${variantLabel(cardVid)}）走。要设「${variantLabel(editingId)}」，先在卡片上换到它。`
        : `Machine settings follow the card's variant (${variantLabel(cardVid)}). Switch the card to "${variantLabel(editingId)}" to set them.`
      : null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isCn ? '动作设置' : 'Exercise settings'}
      subtitle={exerciseName || undefined}
      size="sm"
      layer="modal-2"
      bodyClassName="overflow-y-auto max-h-[70vh] custom-scrollbar !pt-0"
      footer={
        <button
          type="button"
          onClick={onClose}
          data-testid="metric-modal-done"
          className="w-full min-h-[52px] rounded-control bg-accent text-on-accent font-semibold transition-opacity duration-tap ease-paper"
        >
          {isCn ? '完成' : 'Done'}
        </button>
      }
    >
      <div className="metric-modal">
        {/* 顶栏：改哪个做法，随内容滚时钉在上面。原来还有全局显示单位开关，和「这台的片子」挤在一张表里像是在给动作设单位，删了（2026-11-03 用户定），顶栏的 KG 按钮本来就在 */}
        {variants.length > 0 && (
          <div className="metric-topbar">
            {variants.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  className="metric-variant-btn"
                  onClick={() => setMenuOpen(o => !o)}
                  aria-haspopup="listbox"
                  aria-expanded={menuOpen}
                  data-testid="settings-variant"
                >
                  <span className="text-tertiary font-normal">{isCn ? '做法' : 'Variant'}</span>
                  {variantLabel(editingId)}
                  <ChevronDown size={14} className="text-tertiary" />
                </button>
                {menuOpen && (
                  <div role="listbox" className="metric-variant-menu anim-reveal">
                    {[undefined, ...variants.map(x => x.id)].map(id => (
                      <button
                        key={id ?? ''}
                        type="button"
                        role="option"
                        aria-selected={id === editingId}
                        className={id === editingId ? 'is-on' : ''}
                        onClick={() => {
                          setEditing(id);
                          setMenuOpen(false);
                        }}
                      >
                        <Check size={14} className={id === editingId ? '' : 'invisible'} />
                        {variantLabel(id)}
                        {card && (card.variantId || undefined) === id && (
                          <small>{isCn ? '卡片正用' : 'On the card'}</small>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── 第一层：这个动作 ── */}
        <section className="metric-sec">
          {sectionHead(isCn ? '这个动作' : 'This exercise', merged ? (isCn ? '所有做法、所有馆共用' : 'Every variant and gym') : undefined)}
          {def && (
            <NameEdit isCn={isCn} className="mb-2">
              <input
                className="ui-input flex-1 min-w-0 font-semibold"
                value={nameDraft}
                onChange={e => setNameDraft(e.target.value)}
                onBlur={commitRename}
                enterKeyHint="done"
                aria-label={isCn ? '动作名称' : 'Exercise name'}
                data-testid="settings-rename"
              />
            </NameEdit>
          )}
          {exAttrs && (
            <ExerciseAttrFields lang={lang} flat rows={['category', 'part', 'region']} value={exAttrs} onChange={savePart} testId="settings-edit-tags" />
          )}

          <div className="metric-sub-head">
            <span>{isCn ? '记录哪些数' : 'Track'}</span>
            <button type="button" className="metric-link" onClick={onResetMetrics} data-testid="settings-reset-metrics">
              {isCn ? '恢复默认' : 'Reset'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2" data-testid="settings-metrics">
            {Array.from(new Set([...STANDARD_METRICS, ...activeMetrics, ...historyCustoms, ...customMetricKeys])).map(m => {
              const on = activeMetrics.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={on}
                  onClick={() => (on ? turnOff(m) : toggleMetric(name, m))}
                  className={`metric-chip ${on ? 'is-on' : ''}`}
                >
                  {on && <Check size={14} strokeWidth={2.5} />}
                  {metricName(m)}
                </button>
              );
            })}
            <button
              type="button"
              className="metric-chip is-add"
              aria-expanded={!!customForm && !customForm.key}
              onClick={() => setCustomForm(f => (f && !f.key ? null : { name: '', unit: '', dir: null }))}
              data-testid="settings-add-metric"
            >
              <Plus size={14} />
              {isCn ? '自定义' : 'Custom'}
            </button>
          </div>
          {/* 自建记录项各自的单位和方向：没设过方向的标出来（按只记录不比算），点开补 */}
          {customKeys.length > 0 && (
            <div className="mt-2 flex flex-col" data-testid="settings-custom-defs">
              {customKeys.map(k => {
                const d = metricDefs[k];
                return (
                  <button
                    key={k}
                    type="button"
                    // 名字独占一行：单位和方向排在同一行时，大字号英文下名字被挤没（M-17）
                    className="min-h-[44px] py-1 flex flex-col justify-center text-left"
                    onClick={() => setCustomForm({ key: k, name: metricName(k), unit: d?.unit ?? '', dir: d?.dir ?? null })}
                  >
                    <span className="w-full truncate text-small text-primary">{metricName(k)}</span>
                    <span className={`w-full truncate text-micro ${d ? 'text-tertiary' : 'text-warning'}`}>
                      {d ? [d.unit, dirLabel(d.dir)].filter(Boolean).join(' · ') : isCn ? '未设方向' : 'No direction'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {customForm && (
            <form
              className="flex flex-col gap-2 mt-2"
              data-testid="settings-custom-form"
              onSubmit={e => {
                e.preventDefault();
                const n = customForm.name.trim();
                if (!n || !customForm.dir) return;
                const key = customForm.key ?? typedMetricKey(n);
                const u = customForm.unit.trim();
                const def = { dir: customForm.dir, ...(u ? { unit: u } : {}) };
                const patch = customForm.key ? keyedPatch('metricDefs', key, def) : addMetricDefPatch(key, def);
                if (Object.keys(patch).length) changeAppPrefs(patch);
                if (!customForm.key && !activeMetrics.includes(key)) toggleMetric(name, key);
                setCustomForm(null);
              }}
            >
              <div className="flex gap-2">
                <input
                  className="ui-input flex-1 min-w-0"
                  placeholder={translations.dimensionPlaceholder[lang]}
                  value={customForm.name}
                  disabled={!!customForm.key}
                  onChange={e => setCustomForm({ ...customForm, name: e.target.value })}
                  aria-label={isCn ? '自定义记录项' : 'Custom metric'}
                  autoFocus={!customForm.key}
                />
                {/* 定宽用 flex-basis：.ui-input 的 width:100% 压过 w-[92px]，名字框会被挤成 0 宽、拼音逐字上屏倒着存（M-02） */}
                <input
                  className="ui-input flex-[0_0_92px] min-w-0"
                  placeholder={isCn ? '单位，可不填' : 'Unit'}
                  maxLength={METRIC_UNIT_MAX}
                  value={customForm.unit}
                  onChange={e => setCustomForm({ ...customForm, unit: e.target.value })}
                  aria-label={isCn ? '单位' : 'Unit'}
                />
              </div>
              {editUsers > 1 && (
                <p className="text-micro text-tertiary">
                  {isCn ? `单位和方向是这一项的，记它的 ${editUsers} 个动作一起变` : `Unit and direction belong to the metric: ${editUsers} exercises use it`}
                </p>
              )}
              <div className="flex gap-2">
                {(['up', 'down', 'none'] as const).map(d => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={customForm.dir === d}
                    onClick={() => setCustomForm({ ...customForm, dir: d })}
                    className={`metric-chip flex-1 justify-center ${customForm.dir === d ? 'is-on' : ''}`}
                  >
                    {dirLabel(d)}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3">
                {/* 删除挨着这一项的表单（§6.6）：没别处在用就连定义删掉，否则只是这个动作不记了、历史和别的动作照旧。
                    已经关着、只因为历史里记过数才列出来的没有这颗键：没什么可删的 */}
                {customForm.key && activeMetrics.includes(customForm.key) ? (
                  <button
                    type="button"
                    className="min-h-[36px] text-small font-semibold text-secondary"
                    onClick={() => {
                      turnOff(customForm.key!);
                      setCustomForm(null);
                    }}
                    data-testid="settings-custom-remove"
                  >
                    {customInUse(customForm.key) ? (isCn ? '这个动作不记这项了' : 'Stop tracking here') : isCn ? '删除这一项' : 'Delete metric'}
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={!customForm.name.trim() || !customForm.dir}
                  className="px-3 min-h-[36px] text-small font-bold text-accent disabled:opacity-40"
                >
                  {customForm.key ? (isCn ? '保存' : 'Save') : isCn ? '添加' : 'Add'}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* ── 第二层：做法（器材 / 阻力） ── */}
        {merged && exAttrs && effective && (
          <section className="metric-sec" data-testid="settings-variant-attrs">
            {variants.length === 0
              ? sectionHead(isCn ? '器材与阻力' : 'Gear & load')
              : editingId
                ? sectionHead(isCn ? `做法「${variantLabel(editingId)}」` : `Variant "${variantLabel(editingId)}"`, isCn ? '只管这个做法' : 'This variant only')
                : sectionHead(isCn ? '做法「标准」' : 'Variant "Standard"', isCn ? '＝动作本身，别的做法默认跟它走' : 'The exercise itself; others follow it')}
            {v ? (
              <ExerciseAttrFields
                key={v.id}
                lang={lang}
                flat
                rows={attrRows}
                variant={{ inherited: attrsOf(merged), regions: [] }}
                value={{ ...exAttrs, regions: [], equipment: own?.equipment ?? '', resistance: own?.resistance, attachment: v.attachment }}
                onChange={saveVariant}
              />
            ) : (
              <ExerciseAttrFields key="std" lang={lang} flat rows={attrRows} value={exAttrs} onChange={saveStandard} />
            )}
            {!cardio && (signedNow || byResistance) && (
              <p className="metric-note" data-testid="settings-signed-note">
                {signedNow === byResistance
                  ? isCn
                    ? '带正负记：辅助记负数，纯自重记 0，负重记正数。'
                    : 'Signed load: assisted is negative, bodyweight 0, weighted positive.'
                  : signedNow
                    ? isCn
                      ? '按以前的设置带正负记。改一下器材或阻力，就改成跟着阻力走。'
                      : 'Signed load from an older setting. Changing gear or load hands it back to the load type.'
                    : isCn
                      ? '按以前的设置记普通重量。改一下器材或阻力，就改成跟着阻力走。'
                      : 'Plain weight from an older setting. Changing gear or load hands it back to the load type.'}
              </p>
            )}
          </section>
        )}

        {/* ── 第三层：这一台（训练里从卡片打开才有；有氧没有器械刻度） ── */}
        {card && !cardio && (
          <section className="metric-sec" ref={gymRef} data-testid="settings-gym">
            {sectionHead(
              card.gym ? (isCn ? `在 ${card.gym} 的这一台` : `This machine at ${card.gym}`) : isCn ? '这一台器械' : 'This machine',
              isCn ? '只在这个馆' : 'This gym only',
            )}
            {gymNote && <p className="metric-note">{gymNote}</p>}
            {/* 挂载点一直在（卡片的 portal 不用跟着做法切换重挂），不是卡片上的做法时藏起来 */}
            <div className="metric-gym-slot" hidden={!!gymNote} ref={gymSlotRef} />
          </section>
        )}
      </div>
    </Modal>
  );
};
