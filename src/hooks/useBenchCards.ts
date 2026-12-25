/**
 * 往工作台上放卡、挪卡、换做法：选动作弹层加一张 / 加进组合 / 整组加入，拖动排序落定，换做法和删做法后回到标准。
 * 换了区、换了做法而整张还是底稿的卡在这里重铺。删动作在 useWorkoutMutations（删光一场新训练要连库一起删）。
 */
import { useCallback } from 'react';
import { Exercise, Language, WorkoutSession } from '../../types';
import type { NamedCombo } from '../utils/altCombos';
import { useWorkoutContext } from '../contexts/WorkoutContext';
import { useUserSettingsContext } from '../contexts/UserSettingsContext';
import { useUiOverlay } from '../contexts/UiOverlayContext';
import { useExercisePrefs } from '../contexts/ExercisePrefsContext';
import { appPrefsNow } from '../../services/appPrefs';
import { seedMetricsOf } from '../utils/metricDefaults';
import { mergeOverride } from '../utils/exerciseOverride';
import { ExerciseCategory } from '../constants/exercises';
import { COMBO_MAX, comboFull, groupExercises, doneInGroups, moveCard as moveCardIn, moveRow, newGroupId, placeCards, refillDraft, rowDropFull, templateDropFull } from '../utils/workbench';
import { setIsDraft } from '../utils/setValues';
import { useCardPrefill } from './useCardPrefill';
import { useLoadRounder, roundPrefill, snapForNewVariant } from './useLoadRounder';
import { usesSignedLoad } from '../utils/load';
import { draftFrom, isPristineDraftCard, scopeOf, withSource, type PrefillSource } from '../utils/prefillSource';
import { switchedCardIdentity } from '../utils/liftIdentity';
import { historyCutoff } from '../utils/sessionDate';
import type { BenchMode } from '../utils/benchMode';

/** 从动作库里点中的一条 */
export type PickedExercise = { id: string; name: { en: string; cn: string }; category?: ExerciseCategory };

export interface AddExerciseOpts {
  /** 加进这个动作组合（动作组合卡的「添加动作」）：本场已经有这个动作的单独卡片就把那张并进来，已经在组里就不重复加 */
  altGroup?: string | null;
  /** 直接用这个做法（细分格里点的是某个做法的小卡） */
  variantId?: string;
  /** 加进热身区（从弹层的「热身」栏点的）：底稿抄上一次的热身卡 */
  warm?: boolean;
  /** 真的新建了卡片才回调 */
  onCreated?: () => void;
}

/** mapStashedBench：放在一边的那场进行中训练也跟着改（删做法时） */
export function useBenchCards(mode: BenchMode, mapStashedBench: (fn: (w: WorkoutSession) => WorkoutSession) => unknown) {
  const settingsCtx = useUserSettingsContext();
  const { toast } = useUiOverlay();
  const { resolveName, getActiveMetrics, liftKey, variantsOf, variantIdOf, mergeAliasOf, signedLoadOf, seedMetricsIfUnset, findExerciseDef, exerciseOverrides, exerciseMetricConfigs } = useExercisePrefs();
  const { workouts, currentWorkout, setCurrentWorkout } = useWorkoutContext();
  const rounderFor = useLoadRounder();
  const { lastFor, pickSource, buildExercise } = useCardPrefill();
  const lang = settingsCtx.lang;
  const isCn = lang === Language.CN;

  const comboFullMsg = isCn ? `一个动作组合最多 ${COMBO_MAX} 个动作` : `A combo holds up to ${COMBO_MAX} exercises`;

  /**
   * 工作台上要加的一张新卡，还没放上去。底稿预填（§12.6）：上次的每一组以 ghost 行躺进来 —— 点组号照抄、改哪格记哪格，没描实的结束时整行丢弃。
   * 指定了做法就找这个做法上次的那几组；它还没练过就借这个动作最近一次的，标「确认一下重量」（cardSourceFor）。
   * 找上一次的范围（scopeOf）：跳过这一场自己（它也存在 workouts 里），旧训练、补录的场只抄那之前的。
   */
  const newCard = useCallback(
    (card: Pick<Exercise, 'name' | 'variantId' | 'warm'>, category: string | undefined): Exercise => {
      const src = pickSource(card, scopeOf(currentWorkout, mode));
      const built = buildExercise(
        src.name,
        category || 'STRENGTH',
        src.last,
        // 旧训练和补录的场：动作时间落在那一场的时刻上，不是现在
        historyCutoff(currentWorkout, mode) ?? new Date().toISOString(),
        src.variantId ? { id: src.variantId } : undefined,
        currentWorkout.gym,
      );
      return card.warm ? { ...built, warm: true } : built;
    },
    [buildExercise, currentWorkout.date, currentWorkout.gym, currentWorkout.id, currentWorkout.startTime, mode, pickSource],
  );
  /**
   * 第一次加进来（没配置过记录项、哪个做法都没记过）：有氧按首选项「有氧默认记录」，平板支撑这类计时动作和自由类记时长（initialMetricsOf）。
   * 记过的不动 —— 划船机被当器械记成 65×12 的那种必须保持重量 × 次数（审查 cardio-default-metrics）。
   * 记没记过看全部训练，不像底稿那样跳过这一场、只看 before 之前（seedMetricsOf）。
   * 记过之后的几个口子各自落定：改类型（saveExerciseAttrs）、改有氧默认（pinCardioMetrics）、导入（mergeImportSeeds）。
   */
  const seedFirstMetrics = useCallback(
    (def: Pick<PickedExercise, 'id' | 'category'>, name: string) => {
      const initial = seedMetricsOf(def, name, [...workouts, currentWorkout], resolveName, exerciseMetricConfigs, appPrefsNow().cardioMetrics);
      if (initial) seedMetricsIfUnset(name, initial);
    },
    [currentWorkout, exerciseMetricConfigs, resolveName, seedMetricsIfUnset, workouts],
  );
  /** 把卡放上工作台（placeCards）。首次添加动作、没有 id，说明是全新的训练：先分配 id */
  const putOnBench = useCallback(
    (cards: Exercise[]) =>
      setCurrentWorkout((p: WorkoutSession) => {
        const base = p.id ? p : { ...p, id: Date.now().toString(), startTime: p.startTime || new Date().toISOString() };
        const placed = placeCards(base.exercises || [], cards, mode === 'edit');
        return { ...base, exercises: mode === 'edit' ? doneInGroups(placed) : placed };
      }),
    [mode, setCurrentWorkout],
  );
  /** 编辑动作组合：成员不带 altGroup（整台非热身的卡就是这个组合），上限在这里数。再加 n 张放不下就说一声 */
  const templateFull = useCallback(
    (n: number) => {
      if (mode !== 'combo' || (currentWorkout.exercises ?? []).filter(e => !e.warm).length + n <= COMBO_MAX) return false;
      toast(comboFullMsg, 'info');
      return true;
    },
    [comboFullMsg, currentWorkout.exercises, mode, toast],
  );

  const addExerciseToWorkout = useCallback(
    (ex: PickedExercise, opts: AddExerciseOpts = {}) => {
      const exerciseName = ex.name[lang];
      const resolvedTarget = resolveName(exerciseName);
      // 点的是某个做法：按名字 + 做法认（左右分记的「右」能加进有「左」的组，审查 gap-4#2）；点母行照旧按名字
      const already = (currentWorkout.exercises ?? []).filter(
        e => resolveName(e.name) === resolvedTarget && (opts.variantId === undefined || (variantIdOf(e) ?? '') === opts.variantId),
      );

      // 加进动作组合：已经在组里 → 不重复加；本场已有单独卡片 → 并进来；否则新加一张进组
      if (opts.altGroup) {
        const gid = opts.altGroup;
        const inGroup = already.find(e => e.altGroup === gid);
        if (inGroup) {
          const label = opts.variantId === undefined ? resolvedTarget : liftKey(inGroup);
          toast(isCn ? `「${label}」已经在这个组合里了` : `"${label}" is already in the combo`, 'info');
          return inGroup.id;
        }
        // 界面上满员的组合「添加动作」已经置灰，这里兜的是弹层开着时组合被别的路径加满
        if (comboFull(currentWorkout.exercises ?? [], gid)) {
          toast(comboFullMsg, 'info');
          return '';
        }
        // 只并同一个区的：整组的区跟第一个成员，热身卡排在最前，把它并进正式组会让整组（连做完的组）变成热身
        const groupWarm = (currentWorkout.exercises ?? []).some(e => e.altGroup === gid && e.warm);
        const single = already.find(e => !e.altGroup && !!e.warm === groupWarm);
        if (single) {
          setCurrentWorkout((p: WorkoutSession) => {
            const list = p.exercises ?? [];
            const members = list.filter(e => e.altGroup === gid).map(e => e.id);
            const joined = groupExercises(list, [...members, single.id], mode === 'edit');
            return { ...p, exercises: mode === 'edit' ? doneInGroups(joined) : joined };
          });
          return single.id;
        }
      }

      const card = newCard({ name: exerciseName, variantId: opts.variantId, warm: opts.warm }, ex.category);
      seedFirstMetrics(ex, exerciseName);
      // 编辑一个动作组合时整张工作台就是这个组合，不另成组
      const placed = opts.altGroup && mode !== 'combo' ? { ...card, altGroup: opts.altGroup } : card;
      if (!opts.warm && templateFull(1)) return '';
      opts.onCreated?.();
      putOnBench([placed]);
      return placed.id;
    },
    [comboFullMsg, currentWorkout.exercises, mode, isCn, lang, liftKey, newCard, putOnBench, resolveName, seedFirstMetrics, setCurrentWorkout, templateFull, toast, variantIdOf],
  );

  /**
   * 整组加入：逐个成员看，本场有它的正式单卡就并进来，没有就新建一张，都是一个新的组，先后照组合里的。
   * 热身卡不并（整组会跟着它进热身区），已经在别的组里的也不并（再点一次是再加一整组，点几下加几张）。
   * 编辑动作组合时整台就是这个组合：已有的不动，缺的补上，不另成组。
   */
  const addComboToWorkout = useCallback(
    (combo: NamedCombo) => {
      const bench = currentWorkout.exercises ?? [];
      const names = combo.members.map(m => resolveName(m.name));
      const has = (n: string) => bench.some(e => resolveName(e.name) === n);
      const tag = { altGroup: newGroupId(), altName: combo.name };
      const built = new Set<string>();
      const cards = combo.members.map((m, i) => {
        // 组里同名的（左右分记）只能靠做法分：按名字认会塌成「左 ⇄ 左」（审查 C103）
        const dup = names.indexOf(names[i]) !== names.lastIndexOf(names[i]);
        // 组合里写明的做法照用；动作库里删了的就不指定，按上一次
        const vid = dup ? (variantIdOf(m) ?? '') : m.variantId && !variantsOf(m.name).some(v => v.id === m.variantId) ? undefined : m.variantId;
        const single = bench.find(e => !e.warm && !e.altGroup && resolveName(e.name) === names[i] && (!dup || (variantIdOf(e) ?? '') === vid));
        if (single) return { ...single, ...tag };
        const raw = findExerciseDef(m.name);
        const def = raw && mergeOverride(raw, exerciseOverrides[raw.id]);
        const card = newCard({ name: m.name, variantId: vid }, def?.category);
        // 默认记录项只给本场没出现过的第一个成员写
        if (def && names.findIndex(n => !has(n)) === i) seedFirstMetrics(def, m.name);
        built.add(card.id);
        return { ...card, ...tag };
      });
      const fresh = cards.filter(c => built.has(c.id));
      if (mode === 'combo') {
        if (!fresh.length || templateFull(fresh.length)) return '';
        putOnBench(fresh.map(({ altGroup: _g, altName: _n, ...c }) => c));
      } else putOnBench(cards);
      return (fresh[0] ?? cards[0]).id;
    },
    [currentWorkout.exercises, exerciseOverrides, findExerciseDef, mode, newCard, putOnBench, resolveName, seedFirstMetrics, templateFull, variantIdOf, variantsOf],
  );

  /**
   * 拖动排序落定（§12.7）。换了区、还全是没动过的底稿的卡，底稿换成那个区上一次的；那个区没练过就是一行空的待做
   *（正式组的重量不借给热身，反过来也一样）。有做完 / 改过的组的卡原样带过去。
   */
  const moveCard = useCallback(
    (from: number, to: number, byRow: boolean) => {
      // 往满员的组合里拖：moveRow 原样返回，这里说一句为什么没动
      if (byRow && rowDropFull(currentWorkout.exercises ?? [], from, to)) {
        toast(comboFullMsg, 'info');
        return;
      }
      // 模板工作台里热身卡拖进正式区：整台非热身的卡就是这个组合，同样不超过上限
      if (mode === 'combo' && templateDropFull(currentWorkout.exercises ?? [], from, to, byRow)) {
        toast(comboFullMsg, 'info');
        return;
      }
      setCurrentWorkout((p: WorkoutSession) => {
        const list = p.exercises ?? [];
        const was = new Map(list.map(e => [e.id, !!e.warm]));
        const exercises = (byRow ? moveRow(list, from, to, mode === 'edit') : moveCardIn(list, from, to)).map(e => {
          if (was.get(e.id) === !!e.warm || !isPristineDraftCard(e.sets)) return e;
          const vid = variantIdOf(e);
          // 不借别的做法、也不借另一个区的：没练过就是空行
          const hit = lastFor({ name: e.name, variantId: vid, warm: e.warm }, scopeOf(p, mode))(vid ?? '');
          const fresh = buildExercise(e.name, e.category, hit, e.exerciseTime ?? p.date, vid ? { id: vid } : undefined, p.gym);
          return { ...withSource(e, fresh), sets: fresh.sets };
        });
        // 换区重铺出来的又是待做行，所以放在最后
        return { ...p, exercises: mode === 'edit' ? doneInGroups(exercises) : exercises };
      });
    },
    [buildExercise, comboFullMsg, currentWorkout.exercises, lastFor, mode, setCurrentWorkout, toast, variantIdOf],
  );

  /**
   * 切换一张卡的做法（变体第一层）。variantId 为 undefined＝标准。
   * 这张卡还全是底稿（一组都没做完、也没改过）时，底稿换成这个做法上次的那几组；
   * 这个做法从没练过 → 借这个动作最近一次的那几组（不分做法），标「确认一下重量」。
   * 已经有做完 / 改过的组：只换标签，不动组。
   */
  const switchVariantOn = useCallback(
    (p: WorkoutSession, exerciseId: string, variantId: string | undefined, name: string | undefined, at: BenchMode): WorkoutSession => {
      const exs = p.exercises ?? [];
      const idx = exs.findIndex(e => e.id === exerciseId);
      if (idx < 0) return p;
      const ex = exs[idx];
      // 卡名是并入别名：名字一并换成目标现名，不然选「标准」也会被别名认回并入的做法（审查 gap-2#1①）
      const cardName = switchedCardIdentity(ex, variantId, mergeAliasOf, resolveName).name;
      if ((variantIdOf(ex) || undefined) === (variantId || undefined)) {
        if (cardName === ex.name) return p;
        const copy = [...exs];
        copy[idx] = { ...ex, name: cardName, ...(variantId ? { variantId } : {}) };
        return { ...p, exercises: copy };
      }
      const variantName = variantId
        ? name || variantsOf(ex.name).find(v => v.id === variantId)?.name
        : undefined;
      /**
       * 2026-10-18（馆档案）：做完的、改过的组不动；没动过的底稿按新做法上一次的组重填（做法可能换了器材：
       * 杠铃 → 哑铃，原来的数没法用）。新做法没练过：全是底稿 → 借这个动作最近一次的那几组、标「确认一下重量」
       * （2026-12-07 用户定，一律借；哪种做法都没练过才是一行空的待做）；
       * 已经有做完 / 改过的 → 剩下的底稿留着，按新做法的器材取整。
       * 卡上有做完 / 改过的行时组数不变（上架审查 C43：原来把新做法上次多出来的组接在后面，结束时作为有数的底稿入册；
       * 新做法比卡短也不删行）。「改过」含速度 / 自定义项、手加过 / 删过组、计划目标（setValues.setIsDraft）。
       */
      const kept = ex.sets.filter(st => !setIsDraft(st));
      const nextEx = { ...ex, name: cardName, ...(variantId ? { variantId } : { variantId: undefined }) } as Exercise;
      const r = rounderFor(nextEx, p.gym);
      let sets = ex.sets;
      let source: PrefillSource = ex;
      const lastOf = lastFor({ name: ex.name, variantId, warm: ex.warm }, scopeOf(p, at));
      const own = lastOf(variantId ?? '');
      // 新做法没练过、卡上全是底稿：借这个动作最近一次的（不分做法），标「确认一下重量」
      const lent = own || kept.length ? null : lastOf(null);
      const hit = own ?? (lent && { ...lent, borrowed: true });
      const stamp = Date.now();
      if (hit) {
        // 做完 / 改过的组留在原来的位置（审查 A6：原来全挪到最前面），其余位置换成新做法上一次同位置的那组（refillDraft）
        // 新做法上一场这个项目的全部卡合起来（同 buildExercise）
        const fill = draftFrom(hit, nextEx, {
          idPrefix: `${stamp}`,
          metrics: getActiveMetrics(ex.name),
          signed: usesSignedLoad(nextEx, signedLoadOf(nextEx)),
          round: (ghosts, card) => roundPrefill(ghosts, card, r, p.gym),
        });
        source = fill.source;
        // 新做法比卡短时多出来的底稿行照留，按新器材取整（refillDraft 不删短）
        const old = new Set(ex.sets);
        sets = refillDraft(ex.sets, fill.sets).map(st => (r && old.has(st) && setIsDraft(st) ? snapForNewVariant([st], nextEx, r)[0] : st));
        if (!sets.length) sets = [{ id: `${stamp}`, weight: 0, reps: 0, ghost: true }];
      } else if (!kept.length) {
        sets = [{ id: `${stamp}`, weight: 0, reps: 0, ghost: true }];
        source = {};
      } else if (r) {
        sets = snapForNewVariant(ex.sets, nextEx, r);
      }
      const { variantId: _v, variantName: _n, ...rest } = withSource(ex, source);
      const next: Exercise = { ...rest, name: cardName, ...(variantId ? { variantId, variantName } : {}), sets };
      const copy = [...exs];
      copy[idx] = next;
      return { ...p, exercises: copy };
    },
    [getActiveMetrics, lastFor, mergeAliasOf, resolveName, rounderFor, variantIdOf, variantsOf, signedLoadOf],
  );

  const switchExerciseVariant = useCallback(
    (exerciseId: string, variantId: string | undefined, name?: string) =>
      setCurrentWorkout(p => switchVariantOn(p, exerciseId, variantId, name, mode)),
    [mode, setCurrentWorkout, switchVariantOn],
  );

  /**
   * 动作库或卡片做法弹窗里删掉一个做法（审查 gap-2#4）：还没练完的卡当场回到标准，和卡片自己弹窗里点「标准」一样；
   * 放在一边的那场也一起改。编辑旧训练不动：那是记录，留着原来的做法（标签从删除记录里取名字），和别的历史一样。
   * 只看卡上写明的 variantId：靠并入别名认出的卡不用管 —— 删并入做法会先拆回，那些卡自己就回到了原来的动作。
   */
  const releaseVariant = (exerciseName: string, variantId: string) => {
    const target = resolveName(exerciseName);
    const release = (w: WorkoutSession, at: BenchMode) =>
      (w.exercises ?? [])
        .filter(ex => ex.variantId === variantId && resolveName(ex.name) === target)
        .reduce((p, ex) => switchVariantOn(p, ex.id, undefined, undefined, at), w);
    if (mode !== 'edit') setCurrentWorkout(w => release(w, mode));
    mapStashedBench(w => release(w, 'live'));
  };

  return { addExerciseToWorkout, addComboToWorkout, moveCard, switchExerciseVariant, releaseVariant };
}
