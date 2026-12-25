/** 动作库：标签和热身迁移、部位、撞名、器材 ⇄ 阻力、覆盖层、搜索、排序、查重 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { W } from '../workbench/_env.mjs';
import { L } from './_env.mjs';

// ── 龙门架标签迁移（cableTagMigration）──────────────────────────────
t('龙门架迁移：tagGym → tagCable；已有器材标签只摘掉 tagGym；有氧不动；「龙门架」改名摘掉', () => {
  const p = {
    customExercises: [
      { id: 'c1', name: { cn: '下压', en: '下压' }, bodyPart: 'subArms', tags: ['tagGym'], category: 'STRENGTH' },
      { id: 'c2', name: { cn: '杠铃X', en: '杠铃X' }, bodyPart: 'subArms', tags: ['tagGym', 'tagBarbell'], category: 'STRENGTH' },
      { id: 'c3', name: { cn: '椭圆机', en: '椭圆机' }, bodyPart: 'subLegs', tags: ['tagGym'], category: 'CARDIO' },
    ],
    exerciseOverrides: { face_pull_cable: { tags: ['tagGym'] }, run_tread: { tags: ['tagGym'] } },
    tagRenameOverrides: { tagGym: '龙门架', tagBarbell: '杠' },
    other: 1,
  };
  const m = L.migrateCableTags(p);
  assert.notEqual(m, p);
  assert.deepEqual(m.customExercises.map(d => d.tags), [['tagCable'], ['tagBarbell'], ['tagGym']]);
  assert.deepEqual(m.exerciseOverrides.face_pull_cable.tags, ['tagCable']);
  assert.deepEqual(m.exerciseOverrides.run_tread.tags, ['tagGym'], 'built-in cardio (treadmill) stays');
  assert.deepEqual(m.tagRenameOverrides, { tagBarbell: '杠' });
  assert.equal(m.other, 1);
  // 别的改名不算龙门架：留着；cable 开头的英文名也摘
  assert.deepEqual(L.migrateCableTags({ tagRenameOverrides: { tagGym: '健身房' } }).tagRenameOverrides, { tagGym: '健身房' });
  assert.deepEqual(L.migrateCableTags({ tagRenameOverrides: { tagGym: 'Cable station' } }).tagRenameOverrides, {});
  // 做法里的标签也纠正
  const v = L.migrateCableTags({ customExercises: [{ id: 'v', name: { cn: 'v', en: 'v' }, tags: ['tagCable'], variants: [{ id: 'x', tags: ['tagGym'] }], category: 'STRENGTH' }] });
  assert.deepEqual(v.customExercises[0].variants[0].tags, ['tagCable']);
  // 没有要改的：原样返回同一个对象（调用方靠 !== 决定写不写回）
  const clean = { customExercises: [p.customExercises[1]].map(d => ({ ...d, tags: ['tagBarbell'] })), tagRenameOverrides: {} };
  assert.equal(L.migrateCableTags(clean), clean);
});

// ── 热身细分 → 热身用途（warmRegionMigration）────────────────────────
t('热身迁移：主细分是热身＝只当热身；兼着热身＝训练 + 热身；做法 / 布局里的热身细分摘掉；可反复跑', () => {
  const p = {
    customExercises: [
      // 只放在热身列：只当热身，热身部位＝胸
      { id: 'c1', name: { cn: '扩胸', en: '扩胸' }, bodyPart: 'subChest', region: 'chestWarm', regions: ['chestWarm'], category: 'STRENGTH' },
      // 主细分热身、还兼内侧：内侧顶上来当主，训练 + 热身
      { id: 'c2', name: { cn: '蝴蝶机', en: '蝴蝶机' }, bodyPart: 'subChest', region: 'chestWarm', regions: ['chestWarm', 'chestInner', 'shFront'], category: 'STRENGTH' },
      // 主细分正常、兼着背的热身：训练 + 热身（背）
      { id: 'c3', name: { cn: '划船', en: '划船' }, bodyPart: 'subBack', region: 'backMid', regions: ['backMid', 'backWarm'], category: 'STRENGTH', variants: [{ id: 'v1', name: '宽', region: 'backWarm', regions: ['backWarm'] }] },
    ],
    // 内置动作的覆盖层：拖进过热身列
    exerciseOverrides: { pushup: { region: 'chestWarm', regions: ['chestWarm'] }, bp_barbell: { bar: 'std' } },
    customTags: [{ id: 'regionLayout:subChest', name: '', category: 'regionLayout', parentPart: 'subChest', order: ['chestWarm', 'chestMid'], hidden: ['chestWarm', 'chestOuter'] }],
    tagRenameOverrides: { chestWarm: '热身活动', chestMid: '胸中' },
    other: 1,
  };
  const m = L.migrateWarmRegions(p);
  const [c1, c2, c3] = m.customExercises;
  assert.deepEqual([c1.region, c1.regions, c1.warmParts, c1.warmOnly], ['', [], ['subChest'], true]);
  assert.deepEqual([c2.region, c2.regions, c2.warmParts, c2.warmOnly], ['chestInner', ['chestInner', 'shFront'], ['subChest'], undefined]);
  assert.deepEqual([c3.region, c3.regions, c3.warmParts, c3.warmOnly], ['backMid', ['backMid'], ['subBack'], undefined]);
  assert.deepEqual([c3.variants[0].region, c3.variants[0].regions], ['', []], 'variant falls back to the exercise');
  assert.deepEqual(m.exerciseOverrides.pushup, { region: '', regions: [], warmParts: ['subChest'], warmOnly: true });
  assert.equal(m.exerciseOverrides.bp_barbell, p.exerciseOverrides.bp_barbell, 'untouched override keeps identity');
  assert.deepEqual([m.customTags[0].order, m.customTags[0].hidden], [['chestMid'], ['chestOuter']]);
  assert.deepEqual(m.tagRenameOverrides, { chestMid: '胸中' });
  assert.equal(m.other, 1);
  // 已经是热身用途的再跑一遍：原样返回同一个对象
  assert.equal(L.migrateWarmRegions(m), m);
  // 已有 warmParts 的并上去、不重复
  const u = L.migrateWarmRegions({ customExercises: [{ id: 'u', name: { cn: 'u', en: 'u' }, bodyPart: 'subChest', region: 'chestMid', regions: ['chestMid', 'shWarm'], warmParts: ['subChest'] }] });
  assert.deepEqual(u.customExercises[0].warmParts, ['subChest', 'subShoulder']);
  // 什么都没有：同一个对象
  const clean = { customExercises: [p.customExercises[2]].map(d => ({ ...d, regions: ['backMid'], variants: [] })) };
  assert.equal(L.migrateWarmRegions(clean), clean);
});

// ── 部位归哪个内置部位（partGroupOf）：按部位分组的历史记录靠它放自建部位 ──
t('partGroupOf: 内置原样、自建看 broadPart、坏数据当其他', () => {
  const tags = [
    { id: 'ct_1', name: '前臂', category: 'bodyPart', broadPart: 'subArms' },
    { id: 'ct_2', name: '老部位', category: 'bodyPart' },
    { id: 'ct_3', name: '乱填', category: 'bodyPart', broadPart: 'ct_1' },
    // 细分的 parentPart 不算：只有 bodyPart 标签的 broadPart 才是归属
    { id: 'rg_1', name: '上背', category: 'region', parentPart: 'subBack', broadPart: 'subBack' },
  ];
  assert.equal(L.partGroupOf('subLegs', tags), 'subLegs');
  // 防的错：自建部位的归属没读到，掉进「其他」
  assert.equal(L.partGroupOf('ct_1', tags), 'subArms');
  // 防的错：老数据没选过归属、远端来的值指向自建部位或不存在的部位，被当成一个大类单独成组
  assert.equal(L.partGroupOf('ct_2', tags), '');
  assert.equal(L.partGroupOf('ct_3', tags), '');
  assert.equal(L.partGroupOf('rg_1', tags), '');
  // 防的错：部位已被删，还按删前的归属归组
  assert.equal(L.partGroupOf('ct_9', tags), '');
  // 防的错：老数据的小写部位 id 认不出，掉进「其他」
  assert.equal(L.partGroupOf('subchest', tags), 'subChest');
});

t('liftGroupOf: 按动作列表的分组（定义叠覆盖层、做法跟动作、其他兜底）', () => {
  const defs = {
    bp: { id: 'bp', bodyPart: 'subChest', category: 'STRENGTH' },
    fa: { id: 'fa', bodyPart: 'ct_1', category: 'STRENGTH' },
    run: { id: 'run', bodyPart: 'subLegs', category: 'CARDIO' },
    burpee: { id: 'burpee', bodyPart: 'subFullBody' },
    bare: { id: 'bare', category: 'STRENGTH' },
  };
  const tags = [{ id: 'ct_1', category: 'bodyPart', broadPart: 'subArms' }];
  const g = id => L.liftGroupOf(id, x => defs[x], tags);
  assert.equal(g('bp|'), 'subChest');
  // 防的错：带做法的稳定键没拆对，做法单独掉进「其他」
  assert.equal(g('bp|v_smith'), 'subChest');
  // 防的错：自建部位的动作没按建时选的大类归组
  assert.equal(g('fa|'), 'subArms');
  // 防的错：有氧按挂的部位混进力量组（跑步机挂在腿部）；全身 / 没分部位 / 手填名 / 库里没有的没兜进「其他」
  assert.deepEqual([g('run|'), g('burpee|'), g('bare|'), g('name:随便练练'), g('gone|')], ['', '', '', '', '']);
  // 组序是用户定的：胸 肩 背 腿 核心 手臂 其他
  assert.deepEqual(L.LIFT_GROUP_ORDER, ['subChest', 'subShoulder', 'subBack', 'subLegs', 'subCore', 'subArms', '']);
});

// ── 撞名动作的解析（name-index-order-dependent）────────────────────────
t('名字索引：两个自建动作原名都是「悍马卧推」、一个改名成「曲肘蝴蝶机」—— 历史归现名还叫悍马卧推的那个，与自建列表顺序无关', () => {
  const def = (id, cn) => ({ id, name: { cn, en: cn }, bodyPart: 'subChest', tags: [], category: 'STRENGTH' });
  const A = def('1781149667255', '悍马卧推'); // 后建的
  const B = def('1779420343792', '悍马卧推'); // 早年建的，后来改名
  const over = { [B.id]: { name: { cn: '曲肘蝴蝶机', en: '曲肘蝴蝶机' } } };
  for (const order of [[B, A], [A, B]]) {
    const idx = L.buildNameIndex([], order, over);
    assert.equal(idx.get('悍马卧推')?.id, A.id);
    assert.equal(idx.get('曲肘蝴蝶机')?.id, B.id);
  }
  // 都没改名：同名按 id 从新到旧，先到的是后建的那个
  assert.equal(L.buildNameIndex([], [B, A], {}).get('悍马卧推')?.id, A.id);
});
t('名字索引：把改过名的那个（原名悍马卧推）并进别的动作，「悍马卧推」仍归还在库里的 A，不被并入目标认走', () => {
  const def = (id, cn) => ({ id, name: { cn, en: cn }, bodyPart: 'subChest', tags: [], category: 'STRENGTH' });
  const A = def('1781149667255', '悍马卧推');
  const B = def('1779420343792', '悍马卧推');
  const T = def('1770000000000', '蝴蝶机夹胸');
  const over = { [B.id]: { name: { cn: '曲肘蝴蝶机', en: '曲肘蝴蝶机' }, mergedInto: T.id, hidden: true } };
  const idx = L.buildNameIndex([], [A, B, T], over);
  assert.equal(idx.get('悍马卧推')?.id, A.id);
  assert.equal(idx.get('曲肘蝴蝶机')?.id, T.id);
});
t('名字索引：连环并入 A→B→C 之后，A 的名字沿链解析到 C（不成孤儿）；成环时不登记、不死循环', () => {
  const def = (id, cn) => ({ id, name: { cn, en: cn }, bodyPart: 'subBack', tags: [], category: 'STRENGTH' });
  const A = def('3', '窄距高位下拉');
  const B = def('2', '宽握高位下拉');
  const C = def('1', '高位下拉');
  const over = { [A.id]: { mergedInto: B.id, hidden: true }, [B.id]: { mergedInto: C.id, hidden: true } };
  const idx = L.buildNameIndex([], [A, B, C], over);
  assert.equal(idx.get('窄距高位下拉')?.id, C.id);
  assert.equal(idx.get('宽握高位下拉')?.id, C.id);
  const loop = { [A.id]: { mergedInto: B.id }, [B.id]: { mergedInto: A.id } };
  assert.equal(L.buildNameIndex([], [A, B, C], loop).get('窄距高位下拉'), undefined);
});

// ── 动作属性：器材 ⇄ 阻力联动（exercise-attrs-gear-and-load 那条 e2e 的规则）────
t('动作属性：固定器械默认配重片、可改成杠铃片；杠铃只在杠铃片 / 固定杠铃之间选；写入时选不到的阻力不存', () => {
  const { A } = L;
  assert.equal(A.defaultResistance(A.EQ_MACHINE, []), 'stack');
  assert.ok(A.resistanceSelectable(A.EQ_MACHINE));
  assert.equal(A.effectiveResistance(A.EQ_MACHINE, 'plates', []), 'plates');
  assert.equal(A.effectiveResistance(A.EQ_MACHINE, undefined, []), 'stack');
  // 2026-10-21 起杠铃可选「固定杠铃」（原来锁定杠铃片）：只在这两种之间选，别的阻力读写都不认
  assert.ok(A.resistanceSelectable(A.EQ_BARBELL));
  assert.deepEqual(A.resistanceChoices(A.EQ_BARBELL), ['plates', 'fixedBar']);
  assert.equal(A.effectiveResistance(A.EQ_BARBELL, 'stack', []), 'plates', 'barbell cannot be a weight stack');
  assert.equal(A.effectiveResistance(A.EQ_BARBELL, 'fixedBar', []), 'fixedBar');
  assert.deepEqual(A.attrsPatch(A.EQ_BARBELL, 'stack'), { equipment: A.EQ_BARBELL, resistance: undefined, tags: [A.EQ_BARBELL] });
  assert.deepEqual(A.attrsPatch(A.EQ_BARBELL, 'fixedBar'), { equipment: A.EQ_BARBELL, resistance: 'fixedBar', tags: [A.EQ_BARBELL] });
  assert.deepEqual(A.attrsPatch(A.EQ_DUMBBELL, 'stack'), { equipment: A.EQ_DUMBBELL, resistance: undefined, tags: [A.EQ_DUMBBELL] });
  assert.deepEqual(A.attrsPatch(A.EQ_MACHINE, 'plates'), { equipment: A.EQ_MACHINE, resistance: 'plates', tags: [A.EQ_MACHINE] });
  // 自建器材：看它自己设的阻力，没设按不计重；可以在动作上改
  const defs = [{ id: 'myRack', category: 'equipment', resistance: 'plates' }];
  assert.equal(A.defaultResistance('myRack', defs), 'plates');
  assert.equal(A.defaultResistance('gone', defs), 'none');
  assert.ok(A.resistanceSelectable('myRack'));
  assert.equal(A.defaultResistance('', defs), 'none');
});

// ── 覆盖层合并：名字按语言合并、曾用名取并集 ─────────────────────────
t('覆盖层合并：只改了中文名时英文名留着；曾用名两边取并集；没有覆盖层时原样', () => {
  const def = { id: 'd', name: { cn: '卧推', en: 'Bench' }, aliases: ['平板卧推'], equipment: 'tagBarbell', category: 'STRENGTH' };
  const m = L.mergeOverride(def, { name: { cn: '杠铃卧推' }, aliases: ['卧推', '平板卧推'] });
  assert.deepEqual(m.name, { cn: '杠铃卧推', en: 'Bench' });
  assert.deepEqual(m.aliases.sort(), ['卧推', '平板卧推']);
  assert.equal(m.equipment, 'tagBarbell');
  assert.equal(L.mergeOverride(def, undefined), def);
});

t('en-duplicate-renamed：中英原名相同的自建动作，旧覆盖层只写了中文 —— 英文也用新名，不再和另一个同名动作撞', () => {
  const def = { id: '1779420343792', name: { cn: '悍马卧推', en: '悍马卧推' }, category: 'STRENGTH' };
  const over = { name: { cn: '曲肘蝴蝶机' } };
  assert.deepEqual(L.mergedName(def, over), { cn: '曲肘蝴蝶机', en: '曲肘蝴蝶机' });
  assert.deepEqual(L.mergeOverride(def, over).name, { cn: '曲肘蝴蝶机', en: '曲肘蝴蝶机' });
  // 只写了英文的也一样
  assert.deepEqual(L.mergedName(def, { name: { en: 'Pec deck' } }), { cn: 'Pec deck', en: 'Pec deck' });
  // 两种都写过：各用各的
  assert.deepEqual(L.mergedName(def, { name: { cn: '夹胸', en: 'Pec deck' } }), { cn: '夹胸', en: 'Pec deck' });
  // 内置（中英原名不同）：只改中文时英文照旧
  const builtin = { id: 'b', name: { cn: '卧推', en: 'Bench' } };
  assert.deepEqual(L.mergedName(builtin, { name: { cn: '杠铃卧推' } }), { cn: '杠铃卧推', en: 'Bench' });
});

// ── 内置标签改名 ──────────────────────────────
// 防 M-06：内置部位改名后填回默认名，覆盖还留着 —— 「胸」改成「胸部」再改回「胸」，英文界面还是写「胸」
t('内置标签改名：改成别的名字两种语言共用；改回当前语言的默认名＝删掉这条覆盖；别的 id 的覆盖不动；自建标签没有默认名', () => {
  assert.equal(L.TR.systemTagName('chestUpper', 'cn'), '上胸');
  assert.equal(L.TR.systemTagName('CHESTUPPER', 'en'), 'Upper', 'id 不分大小写，按语言取');
  assert.equal(L.TR.systemTagName('ct_123', 'cn'), undefined);
  const other = { chestLower: '胸下沿' };
  const renamed = L.TR.nextTagOverrides(other, 'chestUpper', '上胸部', '上胸');
  assert.deepEqual(renamed, { chestLower: '胸下沿', chestUpper: '上胸部' });
  assert.deepEqual(L.TR.nextTagOverrides(renamed, 'chestUpper', '上胸', '上胸'), { chestLower: '胸下沿' }, '填回默认名：覆盖删掉');
  assert.deepEqual(L.TR.nextTagOverrides({}, 'ct_1', '自建', undefined), { ct_1: '自建' });
  assert.equal(Object.keys(renamed).length, 2, '没改原对象');
});

// ── 搜索归一化 ───────────────────────────────────────────
t('搜索：pushup / pull up / dips / rdl / ohp / bss 都找得到；中文照旧', () => {
  const e = (cn, en) => L.S.buildSearchEntry(cn, en, []);
  const hit = (entry, q) => L.S.scoreEntry(entry, L.S.tokenize(q)) > 0;
  assert.ok(hit(e('俯卧撑', 'Push-ups'), 'pushup'));
  assert.ok(hit(e('加重引体向上', 'Weighted Pull-up'), 'pullup'));
  assert.ok(hit(e('加重引体向上', 'Weighted Pull-up'), 'pull up'));
  assert.ok(hit(e('胸部双杠臂屈伸', 'Chest Dip'), 'dips'));
  assert.ok(hit(e('罗马尼亚硬拉', 'Romanian Deadlift'), 'rdl'));
  assert.ok(hit(e('杠铃推举', 'Overhead Press'), 'ohp'));
  assert.ok(hit(e('保加利亚分腿蹲', 'Bulgarian Split Squat'), 'bss'));
  assert.ok(hit(e('杠铃推举', 'Overhead Press'), '推举'));
  assert.ok(!hit(e('杠铃推举', 'Overhead Press'), 'squat'));
});

// ── 拼音字典不进首屏：载入前拼音字段留空、不缓存，载入后重建就有 ─────────────
t('搜索：拼音字典载入前中文照样命中、拼音不命中且不把空结果缓存住', () => {
  const hit = (q, tags = []) => L.S.scoreEntry(L.S.buildSearchEntry('杠铃卧推', 'Bench Press', tags), L.S.tokenize(q)) > 0;
  assert.ok(hit('卧推'));
  assert.ok(hit('bench'));
  assert.ok(!hit('wotui'));
});
await L.S.loadPinyin();
t('搜索：拼音字典载入后全拼 / 首字母 / 标签拼音都命中（载入前那次没缓存空拼音）', () => {
  const hit = (q, tags = []) => L.S.scoreEntry(L.S.buildSearchEntry('杠铃卧推', 'Bench Press', tags), L.S.tokenize(q)) > 0;
  assert.ok(hit('wotui'));
  assert.ok(hit('glwt'));
  assert.ok(hit('xiongbu', ['胸部']));
});

t('搜索归一化（上架审查 C104）：全角字母、带撇号的拼音组字、英文撇号都能命中', () => {
  const hit = (q, cn = '杠铃卧推', en = 'Bench Press', tags = []) => L.S.scoreEntry(L.S.buildSearchEntry(cn, en, tags), L.S.tokenize(q)) > 0;
  for (const q of ["wo'tui", 'ｗｏｔｕｉ', 'ＷＴ', 'ｂｅｎｃｈ', 'gang’ling']) assert.ok(hit(q), q);
  assert.ok(hit("xiong'bu", '杠铃卧推', 'Bench Press', ['胸部']));
  for (const q of ["farmer's", 'farmers', 'fw']) assert.ok(hit(q, '农夫行走', "Farmer's Walk"), q);
  assert.ok(hit('rdl', 'ＲＤＬ', ''), '全角自建名');
});

// ── 分部位浏览的组内顺序 ─────────────────────────────────
t('浏览排序：收藏（星多在前）→ 练过的按上次练的时间倒序 → 没练过的照库序', () => {
  const items = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id }));
  const star = { e: 2, c: 1 };
  const last = { b: 100, d: 300, c: 999 };
  const rank = L.browseRank(items, x => star[x.id], x => last[x.id] ?? 0);
  const order = [...items].sort((x, y) => rank.get(x.id) - rank.get(y.id)).map(x => x.id);
  assert.deepEqual(order, ['e', 'c', 'd', 'b', 'a', 'f']);
});

// ── 旧覆盖层只有 region ──────────────────────────────────
t('覆盖层合并：旧覆盖层只改了主细分，定义原来的主细分不再混成次要细分', () => {
  const def = { id: 'sq', name: { cn: '深蹲', en: 'Squat' }, region: 'legQuad', regions: ['legQuad', 'legGlute'], category: 'STRENGTH' };
  const m = L.mergeOverride(def, { region: 'legGlute' });
  assert.equal(m.region, 'legGlute');
  assert.deepEqual(m.regions, ['legGlute']);
  const m2 = L.mergeOverride(def, { region: 'legHam', regions: ['legHam', 'legQuad'] });
  assert.deepEqual(m2.regions, ['legHam', 'legQuad'], 'new-style override keeps its own list');
});

// ── 以名字作键的表、器材筛选 ──────────────────────────────
t('名字作键的表只认自有键（上架审查 C09）：动作名是 constructor / toString 查不到继承来的函数，__proto__ 是普通的键', () => {
  const resolveMap = new Map([['Bench Press', '卧推']]);
  const resolveName = n => resolveMap.get(n) ?? n;
  const raw = JSON.parse('{"__proto__":["reps"],"卧推":["weight"],"Bench Press":["weight","reps"]}');
  const t2 = L.byDisplayName(raw, resolveName, () => false);
  for (const k of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', '__defineGetter__']) assert.equal(t2[k], undefined, k);
  assert.deepEqual(t2['__proto__'], ['reps']);
  assert.ok(Object.keys(t2).includes('__proto__'));
  assert.deepEqual(t2['卧推'], ['weight'], '键名正好等于显示名的那个说了算');
  assert.equal(L.ownValue(JSON.parse('{}'), 'constructor'), undefined);
  assert.equal(L.ownValue(JSON.parse('{"__proto__":"v1"}'), '__proto__'), 'v1');
});

t('器材筛选只认还在器材格里的（上架审查 C98）：删掉的器材不再暗中筛人；都还在就原样返回', () => {
  assert.deepEqual([...L.liveEquips(new Set(['barbell', 'gone']), ['Barbell', 'Dumbbell'])], ['barbell']);
  const all = new Set(['barbell']);
  assert.equal(L.liveEquips(all, ['Barbell']), all);
  assert.equal(L.liveEquips(new Set(['gone']), ['Barbell']).size, 0);
});

// ── 新建 / 改名动作查重（utils/nameIndex.findNameClash，上架审查 E-01 ~ E-04）──────────
{
  const clashIn = (o = {}) => {
    const customs = o.customs ?? [];
    const overrides = o.overrides ?? {};
    const tags = { tagMachine: ['固定器械', 'Machine'], tagDumbbell: ['哑铃', 'Dumbbell'] };
    const input = {
      index: L.buildNameIndex(L.DEFAULT_EXERCISES, customs, overrides),
      builtins: L.DEFAULT_EXERCISES,
      customs,
      overrides,
      tagNames: id => tags[id] ?? [],
      lang: o.lang ?? 'cn',
    };
    return (name, exceptId) => L.findNameClash(input, name, exceptId);
  };
  const custom = (id, name, extra) => ({ id, name: { cn: name, en: name }, bodyPart: 'subBack', category: 'STRENGTH', ...extra });

  // 防：删掉的 Deadlift 用小写重建成第二个动作；中文界面搜 deadlift 建出和硬拉重复的
  t('查重：大小写、全角、多余空格都认得出同一个动作（删掉的也认）', () => {
    for (const overrides of [{}, { dl_barbell: { hidden: true } }]) {
      const c = clashIn({ overrides });
      for (const typed of ['Deadlift', 'deadlift', '  DEADLIFT ', 'Ｄｅａｄｌｉｆｔ', 'romanian   deadlift']) {
        assert.equal(c(typed)?.def.id, typed.includes('romanian') ? 'romanian_deadlift' : 'dl_barbell', typed);
      }
      assert.equal(c('Deadliftt'), null);
    }
    // 只差大小写的两个都在（旧版留下的）：认还在库里的那个，不去恢复删掉的
    assert.equal(clashIn({ customs: [custom('1', 'deadlift')], overrides: { dl_barbell: { hidden: true } } })('DEADLIFT')?.def.id, '1');
  });

  // 防：自建「提踵（固定器械）」和提踵的这个做法算成同一个项目（纪录、PB 按显示名分组）
  t('查重：别的动作的「名字（做法）」标签算占用，两种语言、全半角括号、删掉的做法都算', () => {
    const c = clashIn({
      customs: [custom('1', '高位下拉甲', { variants: [{ id: 'v1', name: '宽握' }], deletedVariants: [{ id: 'v2', name: '窄握' }] })],
    });
    for (const typed of ['Calf Raise (Machine)', 'calf raise(machine)', '提踵（固定器械）', '提踵 (固定器械)', '高位下拉甲（宽握）', '高位下拉甲(窄握)']) {
      assert.equal(c(typed)?.kind, 'label', typed);
    }
    assert.deepEqual([c('Calf Raise (Machine)').def.id, c('高位下拉甲（宽握）').variant], ['calf_raise', '宽握']);
    assert.equal(c('提踵（宽握）'), null, '没有这个做法就不占');
  });

  // 防：中文界面把英文名说成「以前的名字」；并进来的名字也说成曾用名
  t('查重：撞的是现名 / 另一语言名 / 曾用名 / 并入名，分得开', () => {
    const overrides = {
      dl_barbell: { aliases: ['老硬拉'] },
      2: { mergedInto: '1', hidden: true },
      1: { variants: [{ id: 'vm', name: '窄距' }], variantAliases: { 窄距高位下拉甲: 'vm' } },
    };
    const c = clashIn({ customs: [custom('1', '高位下拉甲'), custom('2', '窄距高位下拉甲')], overrides });
    assert.deepEqual([c('硬拉').kind, c('Deadlift').kind, c('老硬拉').kind, c('窄距高位下拉甲').kind], ['current', 'otherLang', 'former', 'merged']);
    assert.deepEqual([c('Deadlift').name, c('Deadlift').otherName], ['硬拉', 'Deadlift']);
    assert.equal(c('窄距高位下拉甲').name, '高位下拉甲');
    assert.equal(clashIn({ lang: 'en' })('硬拉').kind, 'otherLang');
  });

  // 防：改名查重连自己的另一种写法也拦（Squat → squat 改不了）；改成并进自己的旧名放行
  t('改名查重（exceptId）：改成自己的另一种写法放行，别人的名字和标签、并进自己的名字照拦', () => {
    const overrides = { 2: { mergedInto: '1', hidden: true }, 1: { variantAliases: { 'Narrow Pull': 'vm' } } };
    const c = clashIn({ customs: [custom('1', '高位下拉甲'), custom('2', 'Narrow Pull'), custom('3', 'Zed Row', { variants: [{ id: 'z', name: 'Wide' }] })], overrides });
    assert.equal(c('deadlift', 'dl_barbell'), null);
    assert.equal(c('narrow pull', '1')?.kind, 'merged');
    assert.equal(c('DEADLIFT', '1')?.def.id, 'dl_barbell');
    assert.equal(c('zed row (wide)', '1')?.kind, 'label');
    // 改过去以后，自己的做法拼出来的标签撞上别人的动作名，也拦
    assert.equal(clashIn({ customs: [custom('1', '甲', { variants: [{ id: 'v', name: '宽握' }] }), custom('2', '乙（宽握）')] })('乙', '1')?.def.id, '2');
  });

  // 防：热身栏里没选部位新建的动作只挂在胸，练腿那天找不到
  t('热身栏新建：没选部位挂到全部部位，选了就只挂那一个', () => {
    assert.deepEqual(L.warmPartsFor('', ['subChest', 'subLegs']), ['subChest', 'subLegs']);
    assert.deepEqual(L.warmPartsFor('subLegs', ['subChest', 'subLegs']), ['subLegs']);
  });
}

// ── 细分与部位 ──────────────────────────────
t('细分多选：region 是主细分，regions 补次要的；「主练」把选中的提到最前', () => {
  const A = W.A;
  assert.deepEqual(A.regionList({ region: 'legQuad', regions: ['legQuad', 'legGlute'] }), ['legQuad', 'legGlute']);
  assert.deepEqual(A.regionList({ region: 'legGlute', regions: ['legQuad', 'legGlute'] }), ['legGlute', 'legQuad']); // 旧版 APK 只改了 region
  assert.deepEqual(A.regionList({ region: '', regions: ['legQuad'] }), []); // 没有主细分＝未细分
  assert.deepEqual(A.regionList({ region: 'legHam' }), ['legHam']); // 旧数据
  assert.deepEqual(A.regionsPatch(['a', 'b', 'a', '']), { region: 'a', regions: ['a', 'b'] });
  assert.deepEqual(A.regionsPatch([]), { region: '', regions: [] });
  assert.deepEqual(A.movePrimary(['legQuad', 'legGlute'], 'legGlute'), ['legGlute', 'legQuad']);
  assert.deepEqual(A.toggleRegion(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(A.toggleRegion(['a', 'b'], 'a'), ['b']); // 去掉主细分，下一个顶上
  assert.deepEqual(A.toggleRegion(['a'], 'a'), ['a']); // 最后一个去不掉
});

t('内置复合动作：主细分是自己部位的，次要细分可以跨部位但都得是存在的细分', () => {
  const X = W.X;
  const all = new Set(Object.values(X.BODY_REGIONS).flat());
  let multi = 0;
  for (const d of X.DEFAULT_EXERCISES) {
    if (!d.regions) continue;
    multi++;
    assert.equal(d.regions[0], d.region, d.id);
    assert.ok(X.BODY_REGIONS[d.bodyPart].includes(d.region), `${d.id}: 主细分 ${d.region} 不在 ${d.bodyPart} 下`);
    for (const r of d.regions) assert.ok(all.has(r), `${d.id}: 没有 ${r} 这个细分`);
    assert.equal(new Set(d.regions).size, d.regions.length, d.id);
  }
  for (const id of Object.keys(X.REGIONS_ALSO)) assert.ok(X.REGION_OF[id], `${id} 没有主细分`);
  assert.ok(multi >= 40, `只有 ${multi} 个动作带次要细分`);
  const dl = X.DEFAULT_EXERCISES.find(d => d.id === 'dl_barbell');
  assert.deepEqual(dl.regions.slice(0, 3), ['backLower', 'legGlute', 'legHam']); // 用户点名：下背 + 臀 + 腿后侧
});

t('跨部位多选：自己部位的排前面，主细分永远是自己部位的', () => {
  const A = W.A;
  const own = ['backLats', 'backLower'];
  assert.deepEqual(A.toggleRegion([], 'legGlute', own), []); // 还没主细分，别的部位的挂不上
  assert.deepEqual(A.toggleRegion(['backLower'], 'legGlute', own), ['backLower', 'legGlute']);
  assert.deepEqual(A.toggleRegion(['backLower', 'legGlute'], 'backLats', own), ['backLower', 'backLats', 'legGlute']);
  assert.deepEqual(A.toggleRegion(['backLower', 'legGlute'], 'backLower', own), ['backLower', 'legGlute']); // 自己部位的最后一个去不掉
  assert.deepEqual(A.toggleRegion(['backLower', 'backLats', 'legGlute'], 'backLower', own), ['backLats', 'legGlute']);
  assert.deepEqual(A.toggleRegion(['backLower', 'legGlute'], 'legGlute', own), ['backLower']);
});

// 防：补内置动作时和用户早就自建的同名，历史、做法、馆设置整批换到内置那个头上
t('后补的内置动作撞上用户在用的名字就不放进来：现名、原名、并走的旧名、删掉的都算；没撞的照放', () => {
  const custom = (id, name) => ({ id, name: { cn: name, en: name }, bodyPart: 'subChest', category: 'STRENGTH' });
  const lateIn = (customs, overrides = {}) => L.builtinsFor(customs, overrides).filter(d => L.LATE_BUILTINS.has(d.id)).map(d => d.id);
  const ownerOf = (name, customs, overrides = {}) => L.buildNameIndex(L.builtinsFor(customs, overrides), customs, overrides).get(name)?.id;
  assert.equal(L.builtinsFor([], {}), L.DEFAULT_EXERCISES);
  const mine = [custom('1', '蝴蝶机夹胸')];
  assert.equal(ownerOf('蝴蝶机夹胸', mine), '1');
  assert.equal(lateIn(mine).length, L.LATE_BUILTINS.size - 1);
  assert.equal(ownerOf('蝴蝶机夹胸', mine, { 1: { name: { cn: '夹胸甲', en: '夹胸甲' } } }), '1', '改过名，旧记录还叫原名');
  assert.equal(ownerOf('蝴蝶机夹胸', mine, { 1: { hidden: true } }), '1', '删掉的');
  assert.equal(ownerOf('蝴蝶机夹胸', mine, { 1: { mergedInto: 'fly_cable' } }), 'fly_cable', '并进别的动作的');
  assert.equal(ownerOf('器械划船', [], { row_barbell: { name: { cn: '器械划船', en: 'Row X' } } }), 'row_barbell', '内置改成这个名字的');
  assert.ok(!lateIn([custom('2', 'machine  ROW')]).includes('row_machine'), '只差大小写和空格');
  assert.ok(lateIn([custom('3', '反向蝴蝶机甲')]).includes('rear_fly_machine'));
});

// 防：「全部」页把跑步机算进腿部，点进腿部栏却没有
t('选动作的部位：有细分的部位只算力量动作，全身照旧什么都算；拿来热身的仍在那个部位', () => {
  const inPart = (id, v, extra) => L.matchAxis({ ...L.DEFAULT_EXERCISES.find(d => d.id === id), ...extra }, { kind: 'part', v });
  assert.equal(inPart('bike_stat', 'subLegs'), false);
  assert.equal(inPart('rower', 'subBack'), false);
  assert.equal(inPart('sq_barbell', 'subLegs'), true);
  assert.equal(inPart('swim', 'subFullBody'), true);
  assert.equal(inPart('bike_stat', 'subLegs', { warmParts: ['subLegs'] }), true);
});
