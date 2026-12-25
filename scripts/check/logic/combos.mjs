/** 动作组合清单：收录、改名、重名、连带 */
import assert from 'node:assert/strict';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';

// ── 动作组合清单（utils/altCombos，2026-12-05）─────────
{
  const id = n => n;
  const vid = e => e.variantId;
  const lbl = e => (e.variantId ? `${e.name}（${e.variantName}）` : e.name);
  const set = { id: 's', reps: 5 };
  const card = (name, g, extra = {}) => ({ id: `${name}@${g}`, name, category: 'STRENGTH', sets: [set], altGroup: g, ...extra });
  const done = (wid, at, exercises) => ({ id: wid, date: at, finishedAt: at, status: 'completed', exercises });
  const ms = s => Date.parse(s);

  const S = name => ({ name, variantId: '' });
  /** 清单里的一条；键＝成员签名（altCombos.comboSig 没导出，存储里就是这个样子） */
  const combo = (members, at, name) => ({
    [members.map(m => (m.variantId === undefined ? m.name : `${m.name}\u0001${m.variantId}`)).sort().join('\n')]: { members, at, ...(name ? { name } : {}) },
  });
  const namesOf = hits => hits.map(c => c.workout.exercises.map(e => e.name + (e.variantId ? `/${e.variantId}` : '')).join('+'));

  t('动作组合清单 · 收录：只收起了名字的组合，跑两遍第二遍没变化；没名字的不新建条目；删过的不被更早的训练带回，之后起着名字又练了一次才回来', () => {
    // 防的错：临时并的组（没名字）结束后也进了列表；每次列表变化都重写清单（和自己的写入打转）；清单里删掉的下次启动又从历史里冒出来
    const N = { altName: '推胸' }, M = { altName: '手臂' };
    const w1 = done('w1', '2026-11-01T10:00:00Z', [
      card('卧推', 'g', N), card('飞鸟', 'g', N), card('深蹲', 'solo'),
      card('弯举', 'h', M), card('下压', 'h', { ...M, sets: [{ id: 'x', reps: 5, ghost: true }] }),
      card('硬拉', 'u'), card('划船', 'u'),
    ]);
    const open = { id: 'open', date: '2026-11-05T10:00:00Z', exercises: [card('引体', 'g', N), card('臂屈伸', 'g', N)] };
    const l1 = L.AC.collectAltCombos({}, [open, w1], id, vid);
    assert.deepEqual(Object.values(l1), [{ members: [S('卧推'), S('飞鸟')], at: ms('2026-11-01T10:00:00Z'), name: '推胸' }], '没名字的组、只有一个成员做完的组、没结束的那场都不收');
    assert.equal(L.AC.collectAltCombos(l1, [open, w1], id, vid), null, '第二遍没有变化');
    const sig = Object.keys(l1)[0];
    const dropped = L.AC.dropAltCombo(l1, sig, ms('2026-11-02T00:00:00Z'));
    assert.equal(L.AC.collectAltCombos(dropped, [w1], id, vid), null, '删掉之后，更早的训练不把它带回来');
    assert.deepEqual(L.AC.liveAltCombos(dropped, id, vid), [], '删掉的不列');
    const bare = done('w2', '2026-11-03T10:00:00Z', [card('飞鸟', 'k'), card('卧推', 'k')]);
    assert.equal(L.AC.collectAltCombos(dropped, [bare, w1], id, vid), null, '删掉之后没起名又这样练了一次：不回来');
    const w3 = done('w3', '2026-11-04T10:00:00Z', [card('飞鸟', 'k', N), card('卧推', 'k', N)]);
    const back = L.AC.collectAltCombos(dropped, [w3, w1], id, vid);
    assert.deepEqual(back[sig], { members: [S('飞鸟'), S('卧推')], at: ms('2026-11-04T10:00:00Z'), name: '推胸' }, '起着名字又练了一次：回来，先后按这一次');
  });

  // 防 K-10：撤销「保存并结束训练」后拿撤销前的训练列表重收，刚起名的组合又被写回
  t('动作组合清单 · 撤销结束训练：按写回后的训练重收，刚起名的组合不回来；再结束一次照收', () => {
    const N = { altName: '推拉' };
    const cards = [card('卧推', 'g', N), card('划船', 'g', N)];
    const finished = done('w', '2026-11-01T10:00:00Z', cards);
    const open = { id: 'w', date: '2026-11-01T10:00:00Z', exercises: cards };
    const before = L.AC.collectAltCombos({}, [finished], id, vid);
    const next = L.AC.recollectAfterUndo(before, {}, [open], id, vid, ms('2026-11-01T10:01:00Z'));
    assert.deepEqual(L.AC.liveAltCombos(next, id, vid), []);
    const again = L.AC.collectAltCombos(next, [done('w', '2026-11-01T10:05:00Z', cards)], id, vid);
    assert.equal(L.AC.liveAltCombos(again, id, vid).length, 1);
  });

  t('动作组合清单 · 成员带做法：换了做法是另一种搭配；同名的（左右分记）铺给选动作的样子接得上点行连带搭档', () => {
    // 防的错：「宽握卧推 ⇄ 飞鸟」和「卧推 ⇄ 飞鸟」并成一条（2026-12-08 用户定：同一练法才算同一个组合）；
    // 「左 ⇄ 右」存下来塌成一个成员、连带进来变成「左 ⇄ 左」
    const lr = done('lr', '2026-11-01T10:00:00Z', [
      card('哑铃弯举', 'g', { id: 'L', variantId: 'vl', variantName: '左', altName: '弯举' }),
      card('哑铃弯举', 'g', { id: 'R', variantId: 'vr', variantName: '右', altName: '弯举' }),
    ]);
    const bf = done('bf', '2026-11-02T10:00:00Z', [card('卧推', 'g', { variantId: 'wide', variantName: '宽握', altName: '宽推' }), card('飞鸟', 'g', { altName: '宽推' })]);
    const std = done('std', '2026-11-03T10:00:00Z', [card('卧推', 'g', { altName: '推胸' }), card('飞鸟', 'g', { altName: '推胸' })]);
    const list = L.AC.collectAltCombos({}, [std, bf, lr], id, vid);
    assert.deepEqual(
      Object.values(list).sort((a, b) => b.at - a.at).map(e => e.members),
      [
        [S('卧推'), S('飞鸟')],
        [{ name: '卧推', variantId: 'wide', variantName: '宽握' }, S('飞鸟')],
        [{ name: '哑铃弯举', variantId: 'vl', variantName: '左' }, { name: '哑铃弯举', variantId: 'vr', variantName: '右' }],
      ],
    );
    const by = L.AC.altCombosFromItems(L.AC.comboItems([], list, id, vid), () => false);
    assert.deepEqual(namesOf(by.filter(h => h.ex.name === '卧推')), ['卧推+飞鸟', '卧推/wide+飞鸟'], '最近的在前');
    assert.deepEqual(namesOf(by.filter(h => h.ex.name === '哑铃弯举')), ['哑铃弯举/vl+哑铃弯举/vr'], '同名组只列一次');
    const hit = by.find(h => h.ex.name === '哑铃弯举');
    const slots = L.altPartners(hit, { name: '哑铃弯举', variantId: 'vr', variantName: '右' }, id, lbl);
    assert.deepEqual(slots.map(s => [s.member.variantId, s.self, s.byVariant]), [['vl', false, true], ['vr', true, true]], '点「右」占右的位置，搭档是「左」');
  });

  t('动作组合 · 连带只认起过名的；已删除的成员不当搭档，剩不到两个就不连带；开练跳过已删除的行', () => {
    // 防的错：没名字的整场组合点一个动作带出一串；点组合里的另一个动作把删掉的带回来；从组合 / 计划开练又建出删掉的动作
    const gone = n => n === '臂屈伸';
    const list = {
      ...combo([{ name: '卧推' }, { name: '飞鸟' }], 100),
      ...combo([{ name: '卧推' }, { name: '下压' }, { name: '臂屈伸' }], 200, '推'),
      ...combo([{ name: '弯举' }, { name: '臂屈伸' }], 300, '手臂'),
    };
    const untitled = { id: 't1', status: 'template', updatedAt: '2026-11-01T00:00:00Z', exercises: [{ id: 'r0', name: '深蹲' }, { id: 'r1', name: '腿举' }] };
    const by = L.AC.altCombosFromItems(L.AC.comboItems([untitled], list, id, vid), gone);
    assert.deepEqual(namesOf(by), ['卧推+下压'], '删掉的成员不带；剩不到两个的、没名字的不列');
    const rows = [{ id: 'a', name: '卧推' }, { id: 'b', name: '臂屈伸', warm: true }, { id: 'c', name: '臂屈伸' }];
    assert.deepEqual(L.PB.startableRows(rows, gone), { rows: [rows[0]], skipped: ['臂屈伸'] });
  });

  t('动作组合 · 结束训练时要问的：没名字、对不上任何一个存过的组合；成员一样就算存过，不看先后、组数；换做法、多一个、少一个都算新的', () => {
    // 防的错：照存过的组合练也被问一遍；临时换了做法 / 多带一个动作的被当成存过的不问；热身组、只做了一个成员的也来问
    const row = (name, extra = {}) => ({ id: name, name, category: 'STRENGTH', variantId: '', ...extra });
    const tpl = { id: 't1', title: '练腿日', status: 'template', date: '', exercises: [row('慢跑', { warm: true }), row('深蹲'), row('腿举')], updatedAt: '2026-11-01T00:00:00Z' };
    const list = {
      ...combo([{ name: '卧推' }, { name: '飞鸟' }], 100),
      ...combo([{ name: '弯举', variantId: 'v1' }, S('下压')], 200, '手臂'),
    };
    const items = L.AC.comboItems([tpl], list, id, vid);
    const ask = cards => L.AC.unsavedCombos(cards, items, id, vid).map(c => [c.gid, c.members.map(m => m.name + (m.variantId ? `/${m.variantId}` : '')).join('+')]);
    assert.deepEqual(ask([card('腿举', 'a', { sets: [set, set, set] }), card('深蹲', 'a')]), [], '存着的一份：先后、组数不同也算它');
    assert.deepEqual(ask([card('飞鸟', 'a', { variantId: 'x' }), card('卧推', 'a')]), [], '清单里不带做法的旧条目：不分做法');
    assert.deepEqual(ask([card('弯举', 'a', { variantId: 'v1' }), card('下压', 'a')]), []);
    assert.deepEqual(ask([card('弯举', 'a'), card('下压', 'a')]), [['a', '弯举+下压']], '换了做法');
    assert.deepEqual(ask([card('深蹲', 'a'), card('腿举', 'a'), card('腿弯举', 'a')]), [['a', '深蹲+腿举+腿弯举']], '多一个');
    assert.deepEqual(ask([card('深蹲', 'a'), card('硬拉', 'b'), card('划船', 'b'), card('腿举', 'a', { sets: [{ id: 'x', reps: 5, ghost: true }] })]), [['b', '硬拉+划船']], '只做了一个成员的不问');
    assert.deepEqual(ask([card('硬拉', 'b', { altName: '拉' }), card('划船', 'b', { altName: '拉' })]), [], '起了名的不问（收录会带走）');
    assert.deepEqual(ask([card('硬拉', 'b', { warm: true }), card('划船', 'b', { warm: true })]), [], '热身区的不问');
  });

  t('动作组合清单 · 名字跟着收录、旧条目让位；撤销写回旧样子后变了的条目时刻改成现在、被写没的补一条删除', () => {
    // 防的错：撤销之后服务器上较新的条目在下次拉取把撤销盖回去
    const A = { name: '卧推' }, B = { name: '飞鸟' }, C = { name: '划船' };
    const l0 = combo([A, B], 100);
    const [sig] = Object.keys(l0);
    // 组名：训练里起的名字跟着收进来，铺回选动作那边的卡上带着
    // 防的错：起了名的组结束后清单里没名字，下次整组带进来又是没名字的十几个动作
    const named = L.AC.collectAltCombos({}, [done('wn', '2026-11-02T10:00:00Z', [card('卧推', 'g', { altName: '推胸组' }), card('飞鸟', 'g', { altName: '推胸组' })])], id, vid);
    assert.equal(Object.values(named)[0].name, '推胸组');
    assert.deepEqual(L.AC.altCombosFromItems(L.AC.comboItems([], named, id, vid), () => false)[0].workout.exercises.map(e => e.altName), ['推胸组', '推胸组']);
    // 防的错：之后照旧模板 / 复制旧训练练了一场（组上没名字），清单里起的名字被抹掉
    const plain = L.AC.collectAltCombos(named, [done('wp', '2026-11-05T10:00:00Z', [card('飞鸟', 'g'), card('卧推', 'g')])], id, vid);
    assert.deepEqual(Object.values(plain)[0], { members: [S('飞鸟'), S('卧推')], at: ms('2026-11-05T10:00:00Z'), name: '推胸组' }, '没带名字的训练：先后跟这一场，名字留着');
    // 清单里不带做法的条目（手建的、旧版本收的）照它练了一场没起名：只记一次「最近」，成员原样
    assert.deepEqual(L.AC.collectAltCombos(l0, [done('wl', '2026-11-05T10:00:00Z', [card('飞鸟', 'g'), card('卧推', 'g')])], id, vid), { [sig]: { members: [A, B], at: ms('2026-11-05T10:00:00Z') } });
    // 起了名再练：收成带做法的一条，不带做法又没名字的那条让位
    const up = L.AC.collectAltCombos(l0, [done('wu', '2026-11-05T10:00:00Z', [card('飞鸟', 'g', { altName: '推' }), card('卧推', 'g', { altName: '推' })])], id, vid);
    assert.deepEqual(L.AC.liveAltCombos(up, id, vid).map(x => [x.entry.name, x.entry.members]), [['推', [S('飞鸟'), S('卧推')]]]);
    // 防的错：旧版本从同一场收过的不带做法的那条（时刻和这一场一样）不让位，列表里同一个组合出现两条，
    // 删其中一条时 hideAltCombosOf 按成员把另一条一起删掉（2026-12-08「腹肌撕裂者」两条、删一条全没了）
    const wSame = done('ws', '2026-11-05T10:00:00Z', [card('飞鸟', 'g', { altName: '推' }), card('卧推', 'g', { altName: '推' })]);
    const oldSame = { [sig]: { members: [A, B], at: ms('2026-11-05T10:00:00Z'), name: '推' } };
    assert.deepEqual(L.AC.liveAltCombos(L.AC.collectAltCombos(oldSame, [wSame], id, vid), id, vid).map(x => x.entry.members), [[S('飞鸟'), S('卧推')]], '同一场收过的旧条目让位，只剩一条');
    const changed = { ...L.AC.dropAltCombo(l0, sig, 300), ...combo([A, C], 300) };
    assert.deepEqual(changed[sig], { members: [A, B], at: 300, gone: true });
    assert.deepEqual(L.AC.liveAltCombos(changed, id, vid).map(x => x.entry.members), [[A, C]]);
    const [sigAC] = Object.keys(changed).filter(k => k !== sig);
    // 旧签名留成删除、新签名写进去的清单，撤销后存储写回 l0 的样子
    const undone = L.AC.restampAltCombos(changed, l0, 999);
    assert.deepEqual(undone, { [sig]: { members: [A, B], at: 999 }, [sigAC]: { members: [A, C], at: 999, gone: true } });
    assert.equal(L.AC.restampAltCombos(l0, l0, 999), null, '没动到清单的撤销不写');
    // 撤销别的首选项时顺带被写没的自动收录条目：按历史重收出来的和撤销前一模一样（时刻取自训练，不取现在），不会被重打成删除
    const w = done('w', '2026-11-01T10:00:00Z', [card('卧推', 'g', { altName: '推' }), card('飞鸟', 'g', { altName: '推' })]);
    const had = L.AC.collectAltCombos({}, [w], id, vid);
    assert.equal(L.AC.restampAltCombos(had, L.AC.collectAltCombos({}, [w], id, vid), 999), null);
  });

  t('动作组合清单 · 动作改了名：旧条目和新收录的落到同一个搭配上，只列较新的那条；较新的是删除就不列', () => {
    // 防的错：改名后同一个搭配在管理页和选动作弹层里各出现两次
    const renamed = n => (n === '平板卧推' ? '卧推' : n);
    const oldE = combo([{ name: '平板卧推' }, { name: '飞鸟' }], 100);
    const both = { ...oldE, ...combo([{ name: '飞鸟' }, { name: '卧推' }], 200) };
    assert.deepEqual(L.AC.liveAltCombos(both, renamed, vid).map(x => x.entry.members), [[{ name: '飞鸟' }, { name: '卧推' }]]);
    const [newSig] = Object.keys(both).filter(k => !(k in oldE));
    assert.deepEqual(L.AC.liveAltCombos(L.AC.dropAltCombo(both, newSig, 300), renamed, vid), []);
  });

  t('动作组合清单 · 改名后同一个搭配有两条、时刻一样：留着的赢过删除；撤销再重做也还在', () => {
    // 防的错：清单的键是存下时的名字，旧版本改名后调先后会留下「旧键删除、新键留着」两条同一个时刻，按现名重认时删除那条赢，整组消失
    //（没练过的手建组从历史里收不回来）。撤销 / 重做重打时刻也是两条同一刻
    const renamed = n => (n === '卧推' ? '平板卧推' : n);
    const live = l => L.AC.liveAltCombos(l, renamed, vid).map(x => x.entry.members.map(m => m.name));
    const l0 = combo([{ name: '卧推' }, { name: '飞鸟' }], 100);
    const [{ sig, entry }] = L.AC.liveAltCombos(l0, renamed, vid);
    const moved = { ...L.AC.dropAltCombo(l0, sig, 200), ...combo([entry.members[1], entry.members[0]], 200) };
    assert.deepEqual(live(moved), [['飞鸟', '平板卧推']]);
    const undone = L.AC.restampAltCombos(moved, l0, 300);
    assert.deepEqual(live(undone), [['平板卧推', '飞鸟']], '撤销');
    assert.deepEqual(live(L.AC.restampAltCombos(undone, moved, 400)), [['飞鸟', '平板卧推']], '重做');
  });

  t('动作组合清单 · 成员并进了另一个成员当做法：旧条目按「同名带做法」重认，和重新收录的是同一条；并入前删掉的不复活', () => {
    // 防的错：旧条目只换名字，变成「A ⇄ A」的幽灵条（点它连带出两张标准做法的 A），和重新收录的「A ⇄ A（B）」并排；
    // 删除留在旧签名上，压不住重新收录的那条
    const merged = n => (n === '窄握卧推' ? '卧推' : n);
    const mvid = e => (e.name === '窄握卧推' ? 'vNarrow' : e.variantId);
    const live = l => L.AC.liveAltCombos(l, merged, mvid).map(x => x.entry.members.map(m => [m.name, m.variantId]));
    const hand = combo([{ name: '卧推' }, { name: '窄握卧推' }], ms('2026-11-02T00:00:00Z'));
    const w = done('w', '2026-11-01T10:00:00Z', [card('卧推', 'g'), card('窄握卧推', 'g')]);
    const kept = L.AC.collectAltCombos(hand, [w], merged, mvid) ?? hand;
    assert.deepEqual(live(kept), [[['卧推', ''], ['卧推', 'vNarrow']]], '只列一条，没有「卧推 ⇄ 卧推」');
    const dropped = L.AC.dropAltCombo(hand, Object.keys(hand)[0], ms('2026-11-03T00:00:00Z'));
    assert.deepEqual(live(L.AC.collectAltCombos(dropped, [w], merged, mvid) ?? dropped), [], '并入前删掉的，更早的训练带不回来');
    // 重认之后不够两个不同成员的条目不列
    assert.deepEqual(L.AC.liveAltCombos({ x: { members: [{ name: '窄握卧推' }, { name: '窄握卧推' }], at: 1 } }, merged, mvid), []);
  });

  t('动作组合 · 存着的一份和清单合成一个列表：照它练出来的不另列，时刻算它的最近；删掉它，照它练过的不再冒出来', () => {
    // 防的错：从一个组合开练、少做了一个动作，列表里多出一条同名的；删掉组合后历史里那几场马上又被收录回来
    const row = (name, extra = {}) => ({ id: name, name, category: 'STRENGTH', variantId: '', ...extra });
    const tpl = { id: 't1', title: '练腿日', status: 'template', date: '', exercises: [row('慢跑', { warm: true }), row('深蹲'), row('腿举'), row('腿弯举')], updatedAt: '2026-11-01T00:00:00Z' };
    const A = { name: '深蹲' }, B = { name: '腿举' }, C = { name: '腿弯举' }, D = { name: '卧推' }, E = { name: '飞鸟' };
    const list = {
      ...combo([A, B, C], ms('2026-11-05T00:00:00Z'), '练腿日'),
      ...combo([A, B], ms('2026-11-08T00:00:00Z'), '练腿日'),
      ...combo([D, E], ms('2026-11-03T00:00:00Z'), '推胸'),
    };
    const items = L.AC.comboItems([tpl], list, id, vid);
    assert.deepEqual(items.map(x => [x.tpl?.id ?? 'loose', x.entry.members.map(m => m.name).join('+')]), [['t1', '深蹲+腿举+腿弯举'], ['loose', '卧推+飞鸟']], '热身不算成员；同签名、同名的清单条目不另列');
    assert.equal(items[0].entry.at, ms('2026-11-08T00:00:00Z'), '最近＝照它练的最后一次');
    assert.deepEqual(L.AC.altCombosFromItems(items, () => false).map(h => h.workout.exercises.map(e => e.name).join('+')), ['深蹲+腿举+腿弯举', '卧推+飞鸟'], '选动作时两种来源都能连带');
    const hidden = L.AC.hideAltCombosOf(list, items[0].entry.members, '练腿日', ms('2026-11-09T00:00:00Z'));
    assert.deepEqual(L.AC.comboItems([], hidden, id, vid).map(x => x.entry.members.map(m => m.name).join('+')), ['卧推+飞鸟'], '删掉之后同签名、同名的都不列');
    const old = done('w', '2026-11-06T10:00:00Z', ['深蹲', '腿举', '腿弯举'].map(n => card(n, 'g', { altName: '练腿日' })));
    // 不带做法、没名字的旧条目和它成员一样：也算照它练出来的，删它时一起走
    const legacy = combo([A, B, C], 5);
    assert.equal(L.AC.comboItems([tpl], legacy, id, vid).length, 1);
    assert.equal(L.AC.comboItems([], L.AC.hideAltCombosOf(legacy, items[0].entry.members, '练腿日', 9), id, vid).length, 0);
    assert.equal(L.AC.collectAltCombos(hidden, [old], id, vid), null, '更早照它练的那场带不回来');
    assert.equal(L.AC.comboItems([], L.AC.hideAltCombosOf({}, [A, B, C], undefined, 5), id, vid).length, 0, '清单里本来没有这条也压得住');
    assert.equal(L.AC.altCombosFromItems(L.AC.comboItems([{ ...tpl, exercises: [row('深蹲')] }], {}, id, vid), () => false).length, 0, '只有一个动作的没有可连带的');
  });

  t('动作组合 · 照它练的不另收：名字被另一份占着、成员又有重合的（少做一个、换一个）只记它的最近；删掉它之后不借这几场回来', () => {
    // 防的错：组合名字不能重复（规则 18），可从收录的那一条开练、少做一个，结束后清单里就多出一条同名的
    const N = { altName: '推胸' };
    const w1 = done('w1', '2026-11-01T10:00:00Z', ['卧推', '飞鸟', '臂屈伸'].map(n => card(n, 'g', N)));
    const w2 = done('w2', '2026-11-03T10:00:00Z', ['卧推', '飞鸟'].map(n => card(n, 'g', N)));
    const l = L.AC.collectAltCombos({}, [w2, w1], id, vid);
    assert.deepEqual(Object.values(l).map(e => [e.members.length, e.name, e.at]), [[3, '推胸', ms('2026-11-03T10:00:00Z')]]);
    assert.equal(L.AC.collectAltCombos(l, [w2, w1], id, vid), null, '第二遍没有变化');
    const hidden = L.AC.hideAltCombosOf(l, Object.values(l)[0].members, '推胸', ms('2026-11-05T00:00:00Z'));
    assert.equal(L.AC.collectAltCombos(hidden, [w2, w1], id, vid), null, '删掉之后不冒出来');
    // 一个成员都不重合的同名组是另一套，照收（起名处现在拦着，只剩旧数据 / 别的设备来的；启动时加后缀）
    const other = done('w3', '2026-11-06T10:00:00Z', ['弯举', '下压'].map(n => card(n, 'h', N)));
    assert.equal(L.AC.liveAltCombos(L.AC.collectAltCombos(l, [other, w2, w1], id, vid), id, vid).length, 2);
  });

  t('动作组合 · 重名：起名 / 改名撞上列表里另一份算撞（前后空格不算区别）；和自己、没改名的框、成员一样的那一份不算', () => {
    // 防的错：两个组合同名，认领和删除按名字走，编辑一个另一个消失、删一个连带删光（C-10）
    const row = name => ({ id: name, name, category: 'STRENGTH', variantId: '' });
    const tpl = { id: 't1', title: '超级组', status: 'template', date: '', exercises: [row('卧推'), row('飞鸟')], updatedAt: '2026-11-01T00:00:00Z' };
    const list = combo([S('弯举'), S('下压')], 200, '手臂');
    const items = L.AC.comboItems([tpl], list, id, vid);
    const clash = (name, self) => L.AC.comboNameClash(items, name, self);
    assert.equal(clash('超级组'), true);
    assert.equal(clash(' 超级组 '), true);
    assert.equal(clash('手臂'), true, '清单里单列的也算');
    assert.equal(clash('超级组2'), false);
    assert.equal(clash(''), false);
    assert.equal(clash('超级组', { key: 't1' }), false, '改名时和自己同名');
    assert.equal(clash('超级组', { key: 'gX', was: '超级组' }), false, '从组合开练、名字没改的框');
    assert.equal(clash('手臂', { key: 't1' }), true, '改成另一份的名字');
    assert.equal(clash('超级组', { members: [S('飞鸟'), S('卧推')] }), false, '训练里同一套动作起它的名字＝就是它');
    assert.equal(clash('超级组', { members: [S('飞鸟'), S('卧推')], saving: true }), true, '另存一份会多出一个同名的');
    assert.equal(clash('手臂', { members: [S('下压'), S('弯举')], saving: true }), false, '清单里成员一样的那条会被新存的一份认走');
    // 本场里别的框也占名字
    const frames = L.AC.frameItems([card('硬拉', 'f1', { altName: '拉' }), card('划船', 'f1', { altName: '拉' }), card('深蹲', 'f2')], id, vid);
    assert.deepEqual(frames.map(x => [x.key, x.entry.name]), [['f1', '拉']]);
    assert.equal(L.AC.comboNameClash(frames, '拉', { key: 'f2' }), true);
  });

  t('动作组合 · 存量同名加后缀：最早的一份不动，其余按时刻改「X 2」「X 3」；照它记的清单条目跟着改；跑两遍不变、旧训练盖不回旧名', () => {
    // 防的错：存量同名的照样互相吞并；两台设备加出两套后缀；收录器拿旧训练里的名字把后缀盖回去
    const row = name => ({ id: name, name, category: 'STRENGTH', variantId: '' });
    const tpl = (tid, names, at, title = '超级组') => ({ id: tid, title, status: 'template', date: '', exercises: names.map(row), createdAt: at, updatedAt: at });
    const apply = (tpls, r) => tpls.map(x => r.templates.find(n => n.id === x.id) ?? x);
    const a = tpl('ta', ['卧推', '飞鸟'], '2026-11-01T00:00:00Z');
    const b = tpl('tb', ['弯举', '下压'], '2026-11-02T00:00:00Z');
    const w = done('w', '2026-11-03T10:00:00Z', ['硬拉', '划船'].map(n => card(n, 'g', { altName: '超级组' })));
    const list = L.AC.collectAltCombos({}, [w], id, vid);
    // 两份存着的 + 一条清单里的：清单那条名字被存着的认着（不另列），不改
    const r = L.AC.dedupeComboNames([b, a], list, id, vid);
    assert.deepEqual(apply([a, b], r).map(x => [x.id, x.title, x.updatedAt]), [['ta', '超级组', a.updatedAt], ['tb', '超级组 2', b.updatedAt]]);
    assert.equal(r.list, list);
    assert.equal(L.AC.dedupeComboNames(apply([a, b], r), r.list, id, vid), null, '跑两遍不变');
    // 清单里三条同名（结束面板起出来的）
    const named = (wid, at, names) => done(wid, at, names.map(n => card(n, wid, { altName: '超级组' })));
    const ws = [named('w1', '2026-11-01T10:00:00Z', ['卧推', '飞鸟']), named('w2', '2026-11-02T10:00:00Z', ['弯举', '下压']), named('w3', '2026-11-03T10:00:00Z', ['硬拉', '划船'])];
    const three = Object.assign({}, ...ws.map(x => combo(x.exercises.map(e => S(e.name)), Date.parse(x.finishedAt), '超级组')));
    const taken = { ...three, ...combo([S('深蹲'), S('腿举')], 5, '超级组 2') };
    const r2 = L.AC.dedupeComboNames([], taken, id, vid);
    const names = l => L.AC.comboItems([], l, id, vid).sort((x, y) => x.entry.at - y.entry.at).map(x => x.entry.name);
    assert.deepEqual(names(r2.list), ['超级组 2', '超级组', '超级组 3', '超级组 4'], '已经占着的号跳过');
    assert.equal(L.AC.collectAltCombos(r2.list, ws, id, vid), null, '旧训练里的名字盖不回去');
    assert.equal(L.AC.dedupeComboNames([], r2.list, id, vid), null);
    // 删掉其中一份，另外两份还在（加后缀之前同样一步会连带删光）
    const clean = L.AC.dedupeComboNames([], three, id, vid).list;
    const first = L.AC.comboItems([], clean, id, vid).find(x => x.entry.name === '超级组');
    assert.equal(L.AC.comboItems([], L.AC.hideAltCombosOf(clean, first.entry.members, first.entry.name, 9e12), id, vid).length, 2);
    // 存着的一份改了名，清单里照它记的那条（成员一样）跟着改
    const aList = combo([S('弯举'), S('下压')], 100, '超级组');
    const r3 = L.AC.dedupeComboNames([a, b], aList, id, vid);
    assert.deepEqual(Object.values(r3.list).map(e => [e.name, e.at]), [['超级组 2', 100]]);
  });

  t('动作组合 · 带进训练时不算热身的成员框成一个组、组名是它的名字；存的那一份里不分组', () => {
    // 防的错：从组合开练出来是一张张散卡（或者把热身也框进去）；旧模板里嵌着的小组各自成框
    const rows = [{ id: 'a', name: '慢跑', warm: true }, { id: 'b', name: '深蹲', altGroup: 'old', altName: '旧' }, { id: 'c', name: '腿举', altGroup: 'old', altName: '旧' }, { id: 'd', name: '腿弯举' }];
    const framed = L.PB.comboRows({ id: 't1', title: ' 练腿日 ', exercises: rows });
    assert.deepEqual(framed.map(r => [r.name, r.altGroup ?? '', r.altName ?? '']), [['慢跑', '', ''], ['深蹲', 't1', '练腿日'], ['腿举', 't1', '练腿日'], ['腿弯举', 't1', '练腿日']]);
    assert.deepEqual(L.PB.comboRows({ id: 't2', exercises: rows.slice(0, 2) }).map(r => r.altGroup ?? ''), ['', ''], '只有一个成员不成框');
    assert.deepEqual(L.PB.looseRows(rows).map(r => 'altGroup' in r || 'altName' in r), [false, false, false, false]);
  });

  t('兜底标题不当组合名（B42 C-03）：「训练 日期」的标题不预填成名字、从组合开练也当没写；自己起的名字原样', () => {
    // 防的错：结束面板 / 存为组合把兜底标题当名字，从组合开练出来的新训练标题带着旧日期、框名是「训练 2026/12/8」
    for (const t0 of ['训练 2026/12/8', 'Workout Dec 8, 2026']) assert.equal(L.userTitle(t0), '', t0);
    assert.equal(L.userTitle(' 练腿日 '), '练腿日');
    assert.equal(L.userTitle(undefined), '');
    const rows = [{ id: 'b', name: '深蹲' }, { id: 'c', name: '腿举' }];
    const framed = L.PB.comboRows({ id: 't1', title: '训练 2026/12/8', exercises: rows });
    assert.deepEqual(framed.map(r => [r.altGroup ?? '', r.altName ?? '']), [['t1', ''], ['t1', '']], '照样成框，只是没有名字');
  });

  t('动作组合清单 · 收录出来的条目读首选项那一层都认：脏的训练行（名字是空白、做法 id 不是字符串）不收', () => {
    // 防的错：写进去的条目读的时候被丢掉，收录每次都当它是新的 —— 写、重读、再写，一直转，推送也一直被往后推
    const dirty = done('d', '2026-11-01T10:00:00Z', [
      card('  ', 'g'), card('飞鸟', 'g'),
      card('弯举', 'h', { id: 'a', variantId: 5 }), card('弯举', 'h', { id: 'b', variantId: 'vr' }),
      card('卧推', 'k', { altName: '推拉' }), card('划船', 'k', { altName: '推拉' }),
    ]);
    const out = L.AC.collectAltCombos({}, [dirty], id, vid);
    assert.deepEqual(Object.values(out).map(e => e.members), [[S('卧推'), S('划船')]]);
    assert.deepEqual(L.AP.resolveAppPrefs({ altCombos: out }).altCombos, out, '读回来一条不少');
    assert.equal(L.AC.collectAltCombos(L.AP.resolveAppPrefs({ altCombos: out }).altCombos, [dirty], id, vid), null, '第二遍没有变化');
  });

  t('计划行读进来：远端来的行缺身体部位 / 动作表时补成空数组', () => {
    // 防的错：模板页、日程卡直接读 bodyParts.length，缺字段的一行让整页崩（备份那条路有规整，拉取没有）
    const r = L.LD.cleanPlanRow({ id: 't', date: '', status: 'template', createdAt: 'x', updatedAt: 'x' });
    assert.deepEqual([r.bodyParts, r.exercises], [[], []]);
    assert.deepEqual(L.LD.cleanPlanRow({ id: 't', bodyParts: ['chest'], exercises: [{ id: 'e', name: '卧推', targetSets: 0 }] }).bodyParts, ['chest']);
  });
}
