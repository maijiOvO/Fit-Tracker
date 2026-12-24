/**
 * 有事务语义的内存 IndexedDB，data-check 和 diff/pure-diff 共用：两边都跑真的 services/db.ts，不另写一份 db 的桩 ——
 * 桩和产品各写各的，db.ts 加了方法桩没跟上，用到它的用例就变成「两边都抛错」。
 * 事务排队执行，请求写在暂存上，全部做完才落下；中途抛错或 abort 就整笔丢掉。
 * 产品靠得住的几样要和真库一样会报错：每个库名各一份数据和版本号；缺主键的行 put 当场抛 DataError；没建过的表抛 NotFoundError；
 * 关掉的连接抛 InvalidStateError；getAll 按主键排序。
 */
export function memIndexedDB() {
  /** 库名 → { version, stores: 表名 → (主键 → 行), conns } */
  const dbs = new Map();
  const ctl = { failDelete: null, failPut: null };
  const writes = new Map();
  let chain = Promise.resolve();

  const fail = (name, message) => new DOMException(message, name);
  const keyOf = id => {
    if (typeof id === 'string' || (typeof id === 'number' && !Number.isNaN(id))) return id;
    throw fail('DataError', `not a valid key: ${String(id)}`);
  };
  /** 数字排在字符串前面，同类按大小（字符串按码元） */
  const byKey = ([a], [b]) => (typeof a === typeof b ? (a < b ? -1 : 1) : typeof a === 'number' ? -1 : 1);

  function connect(database) {
    const { stores } = database;
    let closed = false;
    const conn = {
      get version() {
        return database.version;
      },
      objectStoreNames: { contains: n => stores.has(n) },
      createObjectStore: n => void stores.set(n, new Map()),
      close: () => {
        closed = true;
        database.conns.delete(conn);
      },
      transaction(names, mode) {
        if (closed) throw fail('InvalidStateError', 'connection is closed');
        const scope = [names].flat();
        for (const n of scope) if (!stores.has(n)) throw fail('NotFoundError', `no object store: ${n}`);
        const queue = [];
        let staged;
        let aborted = false;
        const tx = { error: null, abort: () => void (aborted = true) };
        const request = run => {
          const req = {};
          queue.push(() => {
            req.result = run();
            req.onsuccess?.({ target: req });
          });
          return req;
        };
        tx.objectStore = name => {
          if (!scope.includes(name)) throw fail('NotFoundError', `not in this transaction: ${name}`);
          const rows = () => staged.get(name);
          return {
            transaction: tx,
            get: id => {
              const key = keyOf(id);
              return request(() => structuredClone(rows().get(key)));
            },
            getAll: () => request(() => structuredClone([...rows()].sort(byKey).map(([, row]) => row))),
            put: row => {
              const key = keyOf(row?.id);
              const copy = structuredClone(row);
              return request(() => {
                if (ctl.failPut === key) throw new Error('killed');
                rows().set(key, copy);
              });
            },
            delete: id => {
              const key = keyOf(id);
              return request(() => {
                if (ctl.failDelete === key) throw new Error('killed');
                rows().delete(key);
              });
            },
            clear: () => request(() => void rows().clear()),
          };
        };
        chain = chain.then(
          () =>
            new Promise(done =>
              setImmediate(() => {
                staged = new Map(scope.map(n => [n, new Map(stores.get(n))]));
                try {
                  while (queue.length && !aborted) queue.shift()();
                } catch (err) {
                  aborted = true;
                  tx.error = err;
                }
                if (aborted) tx.onabort?.();
                else {
                  if (mode === 'readwrite') {
                    for (const [n, m] of staged) {
                      stores.set(n, m);
                      writes.set(n, (writes.get(n) ?? 0) + 1);
                    }
                  }
                  tx.oncomplete?.();
                }
                done();
              }),
            ),
        );
        return tx;
      },
    };
    database.conns.add(conn);
    return conn;
  }

  return {
    ctl,
    /** 像系统清掉了存储：库都没了，开着的连接收到 onclose，下一次读写重开、重建 */
    reset: () => {
      const conns = [...dbs.values()].flatMap(d => [...d.conns]);
      dbs.clear();
      for (const c of conns) {
        c.close();
        c.onclose?.();
      }
      ctl.failDelete = ctl.failPut = null;
      writes.clear();
    },
    /** 这张表落下过几笔写事务（「一个事务写完」「第二次不再写」靠它数），不分库 */
    writes: store => writes.get(store) ?? 0,
    /** 排着的事务全跑完 */
    idle: async () => {
      for (let seen; seen !== chain; ) await (seen = chain);
    },
    /** 「库名/表名」→ 行 */
    dump: () =>
      Object.fromEntries([...dbs].flatMap(([name, d]) => [...d.stores].map(([n, m]) => [`${name}/${n}`, structuredClone([...m].sort(byKey).map(([, row]) => row))]))),
    indexedDB: {
      open: (name, version = 1) => {
        const req = {};
        setImmediate(() => {
          if (!dbs.has(name)) dbs.set(name, { version: 0, stores: new Map(), conns: new Set() });
          const database = dbs.get(name);
          if (version < database.version) {
            req.error = fail('VersionError', `requested ${version} < existing ${database.version}`);
            req.onerror?.({ target: req });
            return;
          }
          const oldVersion = database.version;
          if (version > oldVersion) for (const c of [...database.conns]) c.onversionchange?.();
          const conn = connect(database);
          req.result = conn;
          if (version > oldVersion) {
            database.version = version;
            req.onupgradeneeded?.({ oldVersion, target: req });
          }
          req.onsuccess?.({ target: req });
        });
        return req;
      },
    },
  };
}
