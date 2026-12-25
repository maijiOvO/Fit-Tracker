/** 撤销日志：寿命、读写失败、步界 */
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { t } from '../harness.mjs';
import { L } from './_env.mjs';

// ── 撤销日志的寿命（上架审查 C97）：切后台再回来，离开超过 10 分钟或跨了本地日期就清空 ────────
t('撤销寿命：离开 9:59 不清、10:01 清；多伦多 23:55 → 次日 00:02 跨了本地日期要清；18:58 → 19:03 跨 UTC 零点但本地同一天不清', () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/Toronto';
  try {
    const at = iso => Date.parse(iso);
    const base = at('2026-11-24T12:00:00-05:00');
    assert.equal(L.undoLogExpired(base, base + 9 * 60_000 + 59_000), false);
    assert.equal(L.undoLogExpired(base, base + 10 * 60_000 + 1_000), true);
    assert.equal(L.undoLogExpired(at('2026-11-23T23:55:00-05:00'), at('2026-11-24T00:02:00-05:00')), true, '按本地日期：跨了午夜');
    assert.equal(L.undoLogExpired(at('2026-11-24T18:58:00-05:00'), at('2026-11-24T19:03:00-05:00')), false, '不按 UTC 日期');
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

// ── 全局撤销的读写失败（上架审查 C17 / C18 / C19）：services/undoJournal.ts 的前像标记、写回失败留步、写回期间 busy ──────
const J = L.undoJournal;
const tickMs = (ms = 0) => new Promise(r => setTimeout(r, ms));
/** 内存版底层：行 / 键，故障可注入。db.ts 导入时注册的是真 IndexedDB，这里把 RawIo 全部覆盖 */
function journalRig() {
  J.clear();
  const rows = new Map();
  const keys = new Map();
  const s = n => (rows.has(n) ? rows.get(n) : (rows.set(n, new Map()), rows.get(n)));
  const ctl = { getFail: 0, failIds: null, getDelay: 0, writeFail: 0, writeGate: null, writeCalled: false, keyFail: null };
  J.setIo({
    getRow: async (st, id) => {
      if (ctl.getDelay) await tickMs(ctl.getDelay);
      if (ctl.failIds?.has(id)) throw new DOMException('read aborted', 'AbortError');
      if (ctl.getFail > 0) {
        ctl.getFail--;
        throw new DOMException('read aborted', 'AbortError');
      }
      const r = s(st).get(id);
      return r ? structuredClone(r) : undefined;
    },
    writeRows: async ops => {
      ctl.writeCalled = true;
      if (ctl.writeGate) await ctl.writeGate;
      if (ctl.writeFail > 0) {
        ctl.writeFail--;
        throw new DOMException('quota', 'QuotaExceededError');
      }
      for (const o of ops) o.row ? s(o.store).set(o.id, structuredClone(o.row)) : s(o.store).delete(o.id);
    },
    getKey: k => (keys.has(k) ? keys.get(k) : null),
    setKey: (k, v) => {
      if (ctl.keyFail === k) return false;
      v === null ? keys.delete(k) : keys.set(k, v);
      return true;
    },
  });
  // 照 db.ts 的 save / delete：先记前像，再写；写失败照样 reject
  let writeFailNext = 0;
  const save = (st, row) =>
    J.track(
      J.recordRows(st, [{ id: row.id, after: row }]).then(() => {
        if (writeFailNext > 0) {
          writeFailNext--;
          throw new Error('write failed');
        }
        s(st).set(row.id, structuredClone(row));
      }),
    );
  const del = (st, id) => J.track(J.recordRows(st, [{ id, after: undefined }]).then(() => void s(st).delete(id)));
  const setItem = (k, v) => {
    J.recordKey(k, v);
    keys.set(k, v);
  };
  const removeItem = k => {
    J.recordKey(k, null);
    keys.delete(k);
  };
  return { s, keys, ctl, save, del, setItem, removeItem, failNextWrite: () => (writeFailNext = 1) };
}
/** 跑完把撤销栈清掉，不留给下一条 */
const tj = (name, fn) =>
  t(name, async () => {
    try {
      await fn();
    } finally {
      J.clear();
    }
  });

await tj('撤销 C17：读前像失败、写入成功 → 整步不撤（不把那场当成原来没有去删），更早的历史一起清掉；读写都失败也不删', async () => {
  const t = journalRig();
  t.s('workouts').set('w1', { id: 'w1', sets: 3, updatedAt: 'a' });
  J.beginStep('早一步');
  await t.save('workouts', { id: 'x', v: 1 });
  J.beginStep('改组数');
  t.ctl.getFail = 1;
  await t.save('workouts', { id: 'w1', sets: 4, updatedAt: 'b' });
  J.beginStep('');
  const r = await J.undo();
  assert.equal(r?.outcome, 'blocked');
  assert.equal(t.s('workouts').get('w1')?.sets, 4);
  assert.ok(t.s('workouts').has('x'), '更早那一步也不撤：撤了会盖掉这一步对同一行的改动');
  assert.equal(J.getState().canUndo, false);

  t.s('workouts').set('w1', { id: 'w1', sets: 3, updatedAt: 'a' });
  J.beginStep('改组数');
  t.ctl.getFail = 1;
  t.failNextWrite();
  await assert.rejects(t.save('workouts', { id: 'w1', sets: 4, updatedAt: 'b' }));
  J.beginStep('');
  await J.undo();
  assert.equal(t.s('workouts').get('w1')?.sets, 3);
});

await tj('撤销 C17：「并入上一场」一步两行，任一行读不到前像 → 整步不撤，深蹲恰好一份、上一场不被删（只跳过那一行会丢组或出重复）', async () => {
  for (const failing of ['w', 'prev']) {
    const t = journalRig();
    t.s('workouts').set('prev', { id: 'prev', ex: ['卧推'] });
    t.s('workouts').set('w', { id: 'w', ex: ['深蹲'] });
    J.beginStep('并入上一场');
    t.ctl.failIds = new Set([failing]);
    await t.save('workouts', { id: 'prev', ex: ['卧推', '深蹲'] });
    await t.del('workouts', 'w');
    J.beginStep('');
    await J.undo();
    const all = [...t.s('workouts').values()].flatMap(r => r.ex);
    assert.equal(all.filter(x => x === '深蹲').length, 1, failing + ' 读失败');
    assert.ok(t.s('workouts').has('prev'), failing + ' 读失败');
  }
});

await tj('撤销：早期没有 updatedAt 的行写回时也盖上现在，另一台合并时取撤销后的值', async () => {
  const t = journalRig();
  t.s('weightLogs').set('w', { id: 'w', weight: 70 });
  J.beginStep('改体重');
  await t.save('weightLogs', { id: 'w', weight: 72, updatedAt: '2026-01-01T00:00:00.000Z' });
  J.beginStep('');
  await J.undo();
  const row = t.s('weightLogs').get('w');
  assert.equal(row.weight, 70);
  assert.ok(row.updatedAt > '2026-01-01');
});

await tj('撤销 C17：删除的前像还没读回这一步就结束了 → 不当成「删了个不存在的」丢掉，撤销把它原样放回', async () => {
  const t = journalRig();
  t.s('workouts').set('g1', { id: 'g1', name: '腿日' });
  t.ctl.getDelay = 20;
  J.beginStep('删训练');
  const p = t.del('workouts', 'g1');
  await tickMs(5);
  J.beginStep('');
  await p;
  t.ctl.getDelay = 0;
  const r = await J.undo();
  assert.ok(r);
  assert.equal(t.s('workouts').get('g1')?.name, '腿日');
});

await tj('撤销 C18：写回失败 → 不抛、报 failed，这一步还在撤销栈、行一行没动（不撤一半）、键没写；再按一次写完，重做也回得去', async () => {
  const t = journalRig();
  t.keys.set('fitlog_app_prefs', 'old');
  for (const i of [1, 2, 3]) t.s('workouts').set('w' + i, { id: 'w' + i, gym: 'old' });
  J.beginStep('改馆名');
  t.setItem('fitlog_app_prefs', 'new');
  for (const i of [1, 2, 3]) await t.save('workouts', { id: 'w' + i, gym: 'new' });
  J.beginStep('');
  t.ctl.writeFail = 1;
  const r = await J.undo();
  assert.equal(r?.outcome, 'failed');
  assert.equal(J.getState().undoLabel, '改馆名');
  assert.deepEqual([1, 2, 3].map(i => t.s('workouts').get('w' + i).gym), ['new', 'new', 'new']);
  assert.equal(t.keys.get('fitlog_app_prefs'), 'new');
  assert.equal((await J.undo())?.outcome, 'done');
  assert.deepEqual([1, 2, 3].map(i => t.s('workouts').get('w' + i).gym), ['old', 'old', 'old']);
  assert.equal(t.keys.get('fitlog_app_prefs'), 'old');
  assert.equal(J.getState().redoLabel, '改馆名');
  await J.redo();
  assert.deepEqual([1, 2, 3].map(i => t.s('workouts').get('w' + i).gym), ['new', 'new', 'new']);
  assert.equal(t.keys.get('fitlog_app_prefs'), 'new');
});

await tj('撤销 C18：键写不回（setKey 返回 false）算没做成，这一步不被挪去重做栈；腾出空间后再按一次写回', async () => {
  const t = journalRig();
  t.keys.set('fitlog_avatar_data_url', 'BIG');
  J.beginStep('删头像');
  t.removeItem('fitlog_avatar_data_url');
  J.beginStep('');
  t.ctl.keyFail = 'fitlog_avatar_data_url';
  assert.equal((await J.undo())?.outcome, 'failed');
  assert.equal(J.getState().undoLabel, '删头像');
  assert.equal(J.getState().canRedo, false);
  t.ctl.keyFail = null;
  await J.undo();
  assert.equal(t.keys.get('fitlog_avatar_data_url'), 'BIG');
});

await tj('撤销 C19：写回期间 busy=true（界面据此挡输入），结束复位；期间 clear() 过的这一步不复活；写回卡死到超时按 failed、busy 撤掉', async () => {
  const t = journalRig();
  t.s('workouts').set('w1', { id: 'w1', sets: 3 });
  J.beginStep('改组数');
  await t.save('workouts', { id: 'w1', sets: 4 });
  J.beginStep('');
  let open;
  t.ctl.writeGate = new Promise(r => (open = r));
  const p = J.undo();
  while (!t.ctl.writeCalled) await tickMs();
  assert.equal(J.getState().busy, true);
  J.clear();
  open();
  await p;
  assert.equal(J.getState().busy, false);
  assert.equal(J.getState().canRedo, false, '清空过的历史不复活');

  const t2 = journalRig();
  J.beginStep('改组数');
  await t2.save('workouts', { id: 'w1', sets: 4 });
  J.beginStep('');
  t2.ctl.writeGate = new Promise(() => {});
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const q = J.undo();
    while (!t2.ctl.writeCalled) await new Promise(r => setImmediate(r));
    mock.timers.tick(60_000);
    const r = await q;
    assert.equal(r?.outcome, 'failed');
    assert.equal(J.getState().busy, false);
    assert.equal(J.getState().undoLabel, '改组数');
  } finally {
    mock.timers.reset();
  }
});

// ── 撤销的步界（上架审查 C07 / C96 / C16）：系统接回不算用户的一步、开着的步一有改动重做就灰、返回键自己开步 ──────
const EMPTY_BENCH = { id: '', exercises: [] };
const LIVE = { id: 'live', exercises: [{ id: 'e1' }, { id: 'e2' }] };
const DRAFT = { id: 'old', exercises: [{ id: 'd1', v: 80 }], finishedAt: '2026-11-14T10:00:00Z' };
/** 工作台 / 编辑态两个状态源：持有对象由用例自己换（照 WorkoutContext / useWorkoutMutations 的 ref） */
function benchRig(bench, mode = { id: null }) {
  const w = { bench, mode };
  const offs = [
    J.registerSource('currentWorkout', { get: () => w.bench, set: v => (w.bench = v) }),
    J.registerSource('editMode', { get: () => w.mode, set: v => (w.mode = v) }),
  ];
  /** 照 restoreInProgress：先换值（ref 同步写），再 rebaseSource */
  const systemRestore = hit => {
    const prev = w.bench;
    w.bench = hit;
    J.rebaseSource('currentWorkout', prev);
    J.touched();
  };
  return { w, systemRestore, off: () => offs.forEach(f => f()) };
}
/** 状态源是模块级登记的：用例结束摘掉，免得后面的用例开步时去读它 */
const tu = (name, fn) =>
  tj(name, async () => {
    journalRig();
    const offs = [];
    try {
      await fn(rig => (offs.push(rig.off), rig));
    } finally {
      offs.forEach(f => f());
    }
  });

await tu('撤销 C07：冷启动时先碰了屏、接回才落定 → 接回不算这一步，撤销键不亮，撤销不把工作台清空', async use => {
  const { w, systemRestore } = use(benchRig(EMPTY_BENCH));
  J.beginStep('我的');
  systemRestore(LIVE);
  await tickMs();
  assert.equal(J.getState().canUndo, false);
  J.beginStep('');
  assert.equal(await J.undo(), null);
  assert.equal(w.bench.id, 'live');
});

await tu('撤销 C07：保存修改后、接回落定前又碰了屏 → 撤一下回到编辑草稿（撤的是「保存修改」，不是那一下碰屏）', async use => {
  const { w, systemRestore } = use(benchRig(DRAFT, { id: 'old' }));
  J.beginStep('保存修改');
  w.bench = { id: 'b-new', exercises: [] };
  w.mode = { id: null };
  J.beginStep('训练计划');
  systemRestore(LIVE);
  J.beginStep('');
  assert.equal(J.getState().undoLabel, '保存修改');
  await J.undo();
  assert.equal(w.bench.id, 'old');
  assert.equal(w.mode.id, 'old');
});

await tu('撤销 C07：接回落在「保存修改」那一步里（没碰屏）→ 算这一步的结果：撤销回编辑草稿，重做回接回后的那场（挪基线必须看这一步动没动过工作台）', async use => {
  const { w, systemRestore } = use(benchRig(DRAFT, { id: 'old' }));
  J.beginStep('保存修改');
  w.bench = { id: 'b-new', exercises: [] };
  w.mode = { id: null };
  systemRestore(LIVE);
  J.beginStep('');
  await J.undo();
  assert.equal(w.bench.id, 'old');
  assert.equal(w.mode.id, 'old');
  await J.redo();
  assert.equal(w.bench.id, 'live');
  assert.equal(w.mode.id, null);
});

await tu('撤销 C96：撤销后开着的步一有改动，重做键当场灰、redo 什么都不写；同一步里改了又改回，收尾后重做回来', async () => {
  const t = journalRig();
  J.beginStep('单位');
  t.setItem('fitlog_unit', 'lbs');
  J.beginStep('');
  await J.undo();
  J.beginStep('语言');
  t.setItem('fitlog_lang', 'en');
  await tickMs();
  assert.equal(J.getState().canRedo, false);
  assert.equal(J.getState().redoLabel, null);
  assert.equal(await J.redo(), null);
  assert.equal(t.keys.has('fitlog_unit'), false);

  const t2 = journalRig();
  t2.keys.set('fitlog_unit', 'kg');
  J.beginStep('单位');
  t2.setItem('fitlog_unit', 'lbs');
  J.beginStep('');
  await J.undo();
  J.beginStep('又点了两下');
  t2.setItem('fitlog_unit', 'lbs');
  t2.setItem('fitlog_unit', 'kg');
  await tickMs();
  assert.equal(J.getState().canRedo, false, '开着、有写入：先灰');
  J.beginStep('');
  assert.equal(J.getState().canRedo, true, '这一步收尾时是空的：重做不该被清掉');
  assert.equal(J.getState().redoLabel, '单位');
});

await tu('撤销 C16：撤销后按返回键退出编辑 → 返回自成一步、重做栈作废，回首页点重做不把旧场草稿写回工作台', async use => {
  const saved = { document: globalThis.document, HTMLElement: globalThis.HTMLElement, window: globalThis.window };
  Object.assign(globalThis, { HTMLElement: class {}, document: { activeElement: null }, window: { setTimeout } });
  try {
    const { w } = use(benchRig(DRAFT, { id: 'old' }));
    J.beginStep('改数');
    w.bench = { ...DRAFT, exercises: [{ id: 'd1', v: 90 }] };
    J.beginStep('');
    await J.undo();
    assert.equal(J.getState().canRedo, true);
    L.handleHardwareBack('返回', () => {
      w.bench = EMPTY_BENCH;
      w.mode = { id: null };
      J.touched(); // 照 WorkoutContext：工作台一换就叫一声
    });
    await tickMs();
    assert.equal(J.getState().canRedo, false);
    assert.equal(await J.redo(), null);
    assert.equal(w.bench.id, '');
  } finally {
    Object.assign(globalThis, saved);
  }
});

await t('db.get（撤销读前像）：一次请求级读错误重试一次就拿到；两次都错才 reject —— 一次瞬时错误不该让整步撤不回', async () => {
  const error = console.error;
  console.error = () => {};
  try {
    const d = new L.FitLogDB();
    let calls = 0;
    let failAll = true;
    d.getStore = async () => ({
      get: id => {
        const req = {};
        const nth = ++calls;
        setTimeout(() => {
          if (failAll || nth === 1) {
            req.error = new DOMException('read aborted', 'AbortError');
            req.onerror?.();
          } else {
            req.result = { id };
            req.onsuccess?.();
          }
        });
        return req;
      },
    });
    await assert.rejects(d.get('workouts', 'a'));
    assert.equal(calls, 2);
    failAll = false;
    calls = 0;
    assert.deepEqual(await d.get('workouts', 'a'), { id: 'a' });
    assert.equal(calls, 2);
  } finally {
    console.error = error;
  }
});
