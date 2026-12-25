import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { Language, type ExerciseDefinition } from '../../../types';
import { appPrefsNow, newRigPatch } from '../../../services/appPrefs';
import { translations } from '../../../translations';
import { Modal, ModalFooter } from '../Modal';
import { ExerciseCategory, STANDARD_METRICS } from '../../constants/exercises';
import { attrsPatch, EQ_CABLE, effectiveResistance, regionsPatch, type Resistance } from '../../utils/exerciseAttrs';
import { ExerciseAttrFields } from '../ExerciseAttrFields';
import { RigChips } from '../PlateGlyph';
import { useExercisePrefs } from '../../contexts/ExercisePrefsContext';
import { useUiOverlay } from '../../contexts/UiOverlayContext';
import { useUserSettingsContext } from '../../contexts/UserSettingsContext';
import { gymMachineKey, loadKindOf } from '../../hooks/useLoadKind';
import { cablePickKey, defaultProfile, distinctRigs, gymSpecOf, newRigId, rigKind, rigListKey, rigPickOf, rigsOf, type Rig } from '../../utils/loadable';
import { metricLabel } from '../../utils/liftDisplay';
import { mergeOverride } from '../../utils/exerciseOverride';
import { fallbackMetricsOf, initialMetricsOf } from '../../utils/metricDefaults';
import { nameClashText, normalizeName, warmPartsFor } from '../../utils/nameIndex';
import type { NewExercisePreset } from '../ExercisePickerSheet';

/** 新建时点过的那一台：rig＝null 是点了「默认」；没碰过整个是 null，建的时候什么都不记（换了器材回到没碰过）。listKey＝馆|器材，cableKey 见 cablePickKey */
export interface NewExerciseRig {
  listKey: string;
  cableKey: string | null;
  rig: Rig | null;
}

/** 照什么预填：带过来的名字，和弹层眼下停的部位 / 细分 / 有氧栏、只筛了一样的器材（审查 A16 / C5：原来一律清空成力量、无部位） */
export interface NewExerciseStart {
  name?: string;
  preset?: NewExercisePreset;
}

/** 正在填的那一份 */
interface Draft {
  name: string;
  category: ExerciseCategory;
  bodyPart: string;
  /** 细分，主细分在前；[] = 未细分 */
  regions: string[];
  /** 器材与阻力（2026-10-20 起单选；resistance 不写 = 跟器材默认） */
  equip: { equipment: string; resistance?: Resistance; attachment?: string };
  rig: NewExerciseRig | null;
  /** 从添加动作的「热身」栏点的新建：建出来挂上热身用途 */
  warm: boolean;
  /** 记录哪些数：null＝没动过，跟这个类型的默认走（力量：重量 × 次数）；换类型时清回 null */
  metrics: string[] | null;
}

const draftOf = ({ name, preset }: NewExerciseStart): Draft => {
  const cat = preset?.category;
  return {
    name: name?.trim() || '',
    category: cat === 'CARDIO' || cat === 'FREE' || cat === 'OTHER' ? cat : 'STRENGTH',
    bodyPart: preset?.bodyPart ?? '',
    // 细分：竖栏正停在哪个细分组就带上那一组（new-ex-no-part-prefill）
    regions: preset?.regions ?? [],
    equip: { equipment: preset?.equipment ?? '' },
    rig: null,
    warm: !!preset?.warm,
    metrics: null,
  };
};

interface AddCustomExerciseModalProps {
  open: boolean;
  lang: Language;
  /** 每次打开给一个新对象：换了对象就照它重新起草 */
  start: NewExerciseStart;
  /**
   * 这场训练的馆（加进训练时才给）：器材有自己的刻度（配重片 / 哑铃 / 壶铃 / 固定杠铃）就多一行「用哪一台」，
   * 建的时候直接选对——原来只能先按馆默认的单位建出来，再进动作设置改（2026-11-10 用户报）。
   */
  gym?: string;
  onClose: () => void;
  /** 建好的（或撞名恢复出来的）动作；warm＝从热身栏进来的 */
  onCreated: (ex: ExerciseDefinition, warm: boolean) => void;
  /** 撞上并入孤儿、刚拆回来的动作：要等拆回生效后的那次渲染才能用，所以和 onCreated 分开 */
  onUnmerged: (ex: ExerciseDefinition, warm: boolean) => void;
}

/** 新建动作：名字 + 跟「部位与器材」同一张属性表 */
export const AddCustomExerciseModal: React.FC<AddCustomExerciseModalProps> = ({ open, lang, start, gym, onClose, onCreated, onUnmerged }) => {
  const isCn = lang === Language.CN;
  const { appPrefs, changeAppPrefs, unit } = useUserSettingsContext();
  const prefs = useExercisePrefs();
  const { customTags, customMetricKeys } = prefs;
  const { toast } = useUiOverlay();
  const [draft, setDraft] = useState(() => draftOf(start));
  const [draftedFrom, setDraftedFrom] = useState(start);
  if (draftedFrom !== start) {
    setDraftedFrom(start);
    setDraft(draftOf(start));
  }
  const edit = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));
  const metrics =
    draft.metrics ??
    initialMetricsOf({ id: '', category: draft.category }, appPrefsNow().cardioMetrics) ??
    fallbackMetricsOf(draft.category, appPrefsNow().cardioMetrics);
  const equipment = draft.equip.equipment;
  const kind = loadKindOf({ equipment, resistance: effectiveResistance(equipment, draft.equip.resistance, customTags) }, false);
  const listKey = rigListKey(gym, { kind, equipment });
  const stack = equipment === EQ_CABLE ? 'cable' : 'machine';
  const profile = (gym && appPrefs.gyms[gym]) || defaultProfile(unit);
  const gymSpec = rigKind(kind) ? gymSpecOf(profile, kind, stack) : null;
  // 这件器材在这个馆一台都没存过：现给一台另一种单位的（lb 馆里的 kg 龙门架），选了才存
  const otherId = useMemo(newRigId, [listKey]);
  const cableKey = cablePickKey(gym, { kind, stack });
  const stored = rigsOf(appPrefs.gymRigs, gym, { kind, equipment }, undefined);
  // 没碰过时亮实际会用的那台：龙门架跟这个馆上次选的，其余馆默认
  const follow = rigPickOf(appPrefs.gymRigPick, '', cableKey, false).id;
  const rigSel = draft.rig ? draft.rig.rig?.id ?? '' : stored.some(r => r.id === follow) ? follow : '';
  const saved = distinctRigs(stored, rigSel);
  const rigList: Rig[] =
    gymSpec && rigKind(kind)
      ? [
          { ...gymSpec, id: '' },
          ...saved,
          ...(saved.length ? [] : [{ ...gymSpecOf(defaultProfile(gymSpec.u === 'kg' ? 'lbs' : 'kg'), kind, stack), id: otherId }]),
        ]
      : [];

  const toggleMetric = (m: string) => {
    const next = metrics.includes(m) ? metrics.filter(x => x !== m) : [...metrics, m];
    // 最后一项关不掉：一项都不记的动作，组行什么都填不了
    if (next.length) edit({ metrics: next });
  };
  const close = () => {
    edit({ rig: null });
    onClose();
  };
  const save = () => {
    const { name, bodyPart, regions, equip, rig, warm } = draft;
    if (!name.trim()) return;
    // 撞名就拒绝（口径见 utils/nameIndex.findNameClash），弹窗留着改
    // 撞上已成孤儿的并入动作（它的做法在目标上被删了）：拆回成独立动作交出去，历史还挂在它身上（审查 C29）
    const typedKey = normalizeName(name);
    const orphan = prefs.orphanMerges.find(d => [d.name.cn, d.name.en, ...(d.aliases ?? [])].some(n => normalizeName(n) === typedKey));
    if (orphan) {
      prefs.unmergeExercise(orphan.id);
      onUnmerged({ ...orphan, hidden: false, mergedInto: undefined }, warm);
      // 三条出路都把名字清掉：弹窗退场那一小段里再点一下「保存」不会又建一次
      edit({ name: '' });
      return;
    }
    const found = prefs.nameClashOf(name);
    const clash = found?.def;
    // 撞上的是删掉（隐藏）的动作：把它恢复出来接着用，历史、PR 都还挂在它身上（hidden-builtin-name-locked）
    if (clash && found.kind !== 'label' && prefs.exerciseOverrides[clash.id]?.hidden) {
      prefs.restoreLibraryExercise(clash.id);
      const restored = mergeOverride(clash, { ...prefs.exerciseOverrides[clash.id], hidden: false });
      onCreated(restored, warm);
      edit({ name: '' });
      return;
    }
    if (found) {
      toast(nameClashText(found, name, lang), 'error');
      return;
    }
    const ex: ExerciseDefinition = {
      id: Date.now().toString(),
      name: { en: name.trim(), cn: name.trim() },
      bodyPart,
      ...attrsPatch(equip.equipment, equip.resistance),
      ...(equip.attachment ? { attachment: equip.attachment } : {}),
      category: draft.category,
      ...(regions.length ? regionsPatch(regions) : {}),
      // 热身栏里建的：挂在选的部位上（没选部位就全部部位），训练用途照留
      ...(warm ? { warmParts: warmPartsFor(bodyPart, prefs.partIds) } : {}),
    };
    prefs.addCustomExercise(ex);
    // 弹窗里选过就按选的；没动过时有氧按首选项「有氧默认记录」、自由类按时长先定好（不然交给计划的、动作库里看的都还是重量 × 次数）
    const initial = draft.metrics ?? initialMetricsOf(ex, appPrefsNow().cardioMetrics);
    if (initial) prefs.seedMetricsIfUnset(ex.name.cn, initial);

    // 建的时候就选了在这个馆用哪一台：先记下，加进训练时取整器已经按它算（换器材时弹窗已经把选的清掉）
    const machineKey = gymMachineKey(gym, { defId: ex.id });
    if (machineKey && rig) changeAppPrefs(newRigPatch(appPrefs.gymRigs, rig, machineKey));

    onCreated(ex, warm);
    edit({ name: '', bodyPart: '', equip: { equipment: '' }, regions: [], rig: null });
  };

  return (
    <Modal
      isOpen={open}
      onClose={close}
      title={translations.addCustomExercise[lang]}
      size="md"
      layer="modal-2"
      dismissOnScrim={false}
      bodyClassName="overflow-y-auto max-h-[70vh] custom-scrollbar space-y-5"
      footer={
        <ModalFooter
          cancelLabel={isCn ? '取消' : 'Cancel'}
          confirmLabel={translations.save[lang]}
          onCancel={close}
          onConfirm={save}
          confirmDisabled={!draft.name.trim()}
        />
      }
    >
      <div className="space-y-2">
        <label className="text-micro font-semibold text-secondary px-1">
          {isCn ? '动作名称' : 'Exercise name'}
        </label>
        <input
          className="ui-input"
          value={draft.name}
          onChange={e => edit({ name: e.target.value })}
          placeholder={translations.exerciseNamePlaceholder[lang]}
          autoFocus
        />
      </div>

      <ExerciseAttrFields
        lang={lang}
        testId="new-exercise-attrs"
        value={{
          category: draft.category,
          bodyPart: draft.bodyPart,
          regions: draft.regions,
          equipment,
          resistance: draft.equip.resistance,
          attachment: draft.equip.attachment ?? '',
        }}
        onChange={v =>
          edit({
            ...(v.category !== draft.category ? { category: v.category, metrics: null } : {}),
            bodyPart: v.bodyPart,
            regions: v.regions,
            // 换了器材 / 阻力，台子列表就不是同一份了
            ...(v.equipment !== equipment || v.resistance !== draft.equip.resistance ? { rig: null } : {}),
            equip: { equipment: v.equipment, resistance: v.resistance, attachment: v.attachment },
          })
        }
      />

      {/* 记录哪些数：和动作设置里那一排同一份选项（标准项 + 已经建过的自建项）；新的自建项建好动作后在动作设置里加 */}
      <div className="space-y-2" data-testid="new-exercise-metrics">
        <label className="text-micro font-semibold text-secondary px-1">{isCn ? '记录哪些数' : 'Track'}</label>
        <div className="flex flex-wrap gap-2">
          {[...STANDARD_METRICS, ...customMetricKeys].map(m => {
            const on = metrics.includes(m);
            return (
              <button key={m} type="button" aria-pressed={on} onClick={() => toggleMetric(m)} className={`metric-chip ${on ? 'is-on' : ''}`}>
                {on && <Check size={14} strokeWidth={2.5} />}
                {metricLabel(m, lang)}
              </button>
            );
          })}
        </div>
      </div>

      {listKey && rigList.length > 0 && (
        <div className="space-y-2" data-testid="new-exercise-rig">
          <label className="text-micro font-semibold text-secondary px-1">
            {isCn ? `在 ${gym} 用哪一台` : `Machine at ${gym}`}
          </label>
          <RigChips
            kind={kind}
            isCn={isCn}
            list={rigList}
            sel={rigSel}
            onPick={id => {
              edit({ rig: { listKey, cableKey, rig: (id && rigList.find(r => r.id === id)) || null } });
            }}
          />
        </div>
      )}
    </Modal>
  );
};
