/* 技能科技树存储层：自动适配「本地 server.py 后端」与「纯静态浏览器存储」两种模式。
 * - 本地服务模式：/__save、/__trees 等接口（数据写在项目 .data/library.json）
 * - 静态模式（GitHub Pages 等）：IndexedDB（不可用时退回 localStorage），首次访问自动内置示例树与数学树
 * 暴露 window.TreeStore，接口全部返回 Promise。
 */
(function (global) {
  'use strict';

  const DB_NAME = 'skill-tree-static-v1';
  const DB_STORE = 'kv';
  const LIB_KEY = 'library';
  const LS_KEY = 'skill-tree-static-library-v1';

  const SEEDS = [
    { path: 'trees/showcase-sample.json', name: '示例技能树', keepProgress: true },
    { path: 'trees/example-kitchen-tree.json', name: '厨房入门（建树示例）', keepProgress: false },
    { path: 'trees/math-from-kindergarten-to-higher.json', name: '数学·从启蒙到高等（究极细化）', keepProgress: false },
    { path: 'trees/math-organized-edition.json', name: '数学·从启蒙到高等（章节整理版）', keepProgress: false, active: true },
  ];

  let mode = null;
  let memLib = null;
  let dbPromise = null;
  let libPromise = null;

  function clone(obj) {
    return obj == null ? obj : JSON.parse(JSON.stringify(obj));
  }

  function nowMs() {
    return Date.now();
  }

  function randId() {
    return 't_' + nowMs().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function validTree(data) {
    return !!(data && typeof data === 'object' && data.version === 1 && Array.isArray(data.nodes)
      && Array.isArray(data.layers) && data.layers.length > 0
      && data.layers.some((L) => L && L.id === 0));
  }

  function resetForImport(data) {
    const copy = clone(data);
    for (const nd of copy.nodes || []) {
      if (!nd || typeof nd !== 'object') continue;
      nd.prof = 0;
      nd.enough = !!nd.isPack || !!nd.isContainer;
    }
    copy.stack = [0];
    for (const L of copy.layers || []) {
      if (!L || typeof L !== 'object') continue;
      L.cam = null;
      L.camT = null;
      L.camLog = 0;
    }
    copy.savedAt = nowMs();
    return copy;
  }

  function prepareSeed(data, keepProgress) {
    const copy = keepProgress ? clone(data) : resetForImport(data);
    copy.stack = [0];
    for (const L of copy.layers || []) {
      if (!L || typeof L !== 'object') continue;
      L.cam = null;
      L.camT = null;
      L.camLog = 0;
    }
    return copy;
  }

  function computeMeta(entry) {
    const data = entry.data || {};
    const nodes = Array.isArray(data.nodes) ? data.nodes : [];
    const layers = Array.isArray(data.layers) ? data.layers : [];
    const normal = nodes.filter((n) => n && !n.isPack);
    const lit = normal.filter((n) => n.enough).length;
    const sum = normal.reduce((s, n) => s + (Number(n.prof) || 0), 0);
    const avg = normal.length ? Math.round((sum / normal.length) * 10) / 10 : 0;
    let actions = 0;
    let packs = 0;
    for (const n of nodes) {
      if (!n) continue;
      if (Array.isArray(n.actions)) actions += n.actions.length;
      if (n.isPack) packs++;
    }
    return {
      id: entry.id,
      name: entry.name || '未命名技能树',
      createdAt: entry.createdAt || 0,
      updatedAt: entry.updatedAt || 0,
      nodeCount: nodes.length,
      layerCount: layers.length,
      lit,
      total: normal.length,
      avgProf: avg,
      actions,
      packs,
    };
  }

  // ---------- 浏览器存储（IndexedDB + localStorage 兜底） ----------
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined') return resolve(null);
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          try { req.result.createObjectStore(DB_STORE); } catch (err) { /* ignore */ }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (err) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function idbGet(key) {
    const db = await openDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readonly');
        const rq = tx.objectStore(DB_STORE).get(key);
        rq.onsuccess = () => resolve(rq.result == null ? null : rq.result);
        rq.onerror = () => resolve(null);
      } catch (err) {
        resolve(null);
      }
    });
  }

  async function idbSet(key, value) {
    const db = await openDB();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (err) {
        resolve(false);
      }
    });
  }

  async function readStoredLib() {
    if (memLib) return memLib;
    let lib = await idbGet(LIB_KEY);
    if (!lib || !Array.isArray(lib.trees)) {
      try {
        const raw = global.localStorage && global.localStorage.getItem(LS_KEY);
        if (raw) lib = JSON.parse(raw);
      } catch (err) { /* ignore */ }
    }
    if (lib && Array.isArray(lib.trees)) {
      lib.activeId = lib.activeId || null;
      memLib = lib;
      return lib;
    }
    return null;
  }

  async function writeStoredLib(lib) {
    memLib = lib;
    const ok = await idbSet(LIB_KEY, lib);
    if (!ok) {
      try {
        if (global.localStorage) global.localStorage.setItem(LS_KEY, JSON.stringify(lib));
      } catch (err) { /* ignore */ }
    }
  }

  async function seedLib() {
    const lib = { version: 1, activeId: null, trees: [], seeded: true };
    const created = [];
    for (const seed of SEEDS) {
      try {
        const res = await fetch(seed.path, { cache: 'no-store' });
        if (!res.ok) continue;
        const data = await res.json();
        if (!validTree(data)) continue;
        const t = nowMs();
        const entry = {
          id: randId(),
          name: seed.name,
          createdAt: t,
          updatedAt: t,
          data: prepareSeed(data, seed.keepProgress),
        };
        lib.trees.push(entry);
        created.push({ entry, active: !!seed.active });
      } catch (err) { /* 静态页面若取不到内置树，就从空库开始 */ }
    }
    const activeSeed = created.find((c) => c.active);
    if (activeSeed) lib.activeId = activeSeed.entry.id;
    else if (created.length) lib.activeId = created[0].entry.id;
    return lib;
  }

  function ensureLib() {
    if (libPromise) return libPromise;
    libPromise = (async () => {
      const stored = await readStoredLib();
      if (stored) return stored;
      const lib = await seedLib();
      await writeStoredLib(lib);
      return lib;
    })().catch((err) => {
      libPromise = null;
      throw err;
    });
    return libPromise;
  }

  let mutex = Promise.resolve();
  function withLib(fn) {
    const run = mutex.then(async () => {
      const lib = await ensureLib();
      const result = await fn(lib);
      await writeStoredLib(lib);
      return result;
    });
    mutex = run.catch(() => {});
    return run;
  }

  // ---------- 模式检测 ----------
  async function ready() {
    if (mode) return mode;
    if (global.location && global.location.protocol === 'file:') {
      mode = 'static';
      return mode;
    }
    try {
      const res = await fetch('/__trees', { cache: 'no-store', headers: { Accept: 'application/json' } });
      if (res.ok) {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json')) {
          const data = await res.json();
          if (data && Array.isArray(data.trees)) {
            mode = 'server';
            return mode;
          }
        }
      }
    } catch (err) { /* ignore */ }
    mode = 'static';
    return mode;
  }

  async function serverJson(url, options) {
    const res = await fetch(url, options);
    if (!res.ok) throw new Error('服务器返回 ' + res.status);
    return { res, data: await res.json() };
  }

  // ---------- 统一 API ----------
  async function getTreeList() {
    const m = await ready();
    if (m === 'server') {
      const { data } = await serverJson('/__trees', { cache: 'no-store' });
      return { activeId: data.activeId || null, trees: Array.isArray(data.trees) ? data.trees : [] };
    }
    const lib = await ensureLib();
    return { activeId: lib.activeId || null, trees: lib.trees.map(computeMeta) };
  }

  async function getSaveData(treeId) {
    const m = await ready();
    if (m === 'server') {
      const url = treeId ? `/__save?tree=${encodeURIComponent(treeId)}` : '/__save';
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('服务器返回 ' + res.status);
      const data = await res.json();
      const tid = res.headers.get('X-Tree-Id') || treeId || null;
      return { data: data || null, treeId: data ? tid : null };
    }
    const lib = await ensureLib();
    const id = treeId || lib.activeId;
    const entry = lib.trees.find((t) => t.id === id) || null;
    if (!entry) return { data: null, treeId: null };
    return { data: clone(entry.data), treeId: entry.id };
  }

  async function saveTreeData(treeId, data, options) {
    const m = await ready();
    if (m === 'server') {
      const url = treeId ? `/__save?tree=${encodeURIComponent(treeId)}` : '/__save';
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        keepalive: !!(options && options.keepalive),
      });
      if (!res.ok) throw new Error('服务器返回 ' + res.status);
      try {
        const js = await res.json();
        return js && typeof js === 'object' ? js : { ok: true };
      } catch (err) {
        return { ok: true };
      }
    }
    return withLib(async (lib) => {
      let entry = null;
      if (treeId) {
        entry = lib.trees.find((t) => t.id === treeId) || null;
        if (!entry) return { ok: false, missing: true };
      } else if (lib.activeId) {
        entry = lib.trees.find((t) => t.id === lib.activeId) || null;
      }
      const t = nowMs();
      const copy = clone(data);
      copy.savedAt = t;
      if (!entry) {
        const id = randId();
        entry = { id, name: '我的技能树', createdAt: t, updatedAt: t, data: copy };
        lib.trees.push(entry);
        if (!lib.activeId) lib.activeId = id;
      } else {
        entry.data = copy;
        entry.updatedAt = t;
      }
      return { ok: true, treeId: entry.id, activeId: lib.activeId };
    });
  }

  async function importTrees(files) {
    const m = await ready();
    if (m === 'server') {
      const { data } = await serverJson('/__trees/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files }),
      });
      if (!data || !data.ok) throw new Error((data && data.error) || '导入失败');
      return data;
    }
    return withLib(async (lib) => {
      const created = [];
      let t = nowMs();
      for (const item of files || []) {
        if (!item || !validTree(item.data)) continue;
        let name = String(item.name || '未命名技能树');
        if (name.toLowerCase().endsWith('.json')) name = name.slice(0, -5);
        name = name.trim().slice(0, 40) || '未命名技能树';
        const data = resetForImport(item.data);
        const entry = { id: randId(), name, createdAt: t, updatedAt: t, data };
        lib.trees.push(entry);
        created.push(entry);
        t += 1;
      }
      if (!created.length) throw new Error('没有有效的技能树文件');
      if (!lib.activeId) lib.activeId = created[0].id;
      return {
        ok: true,
        activeId: lib.activeId,
        imported: created.map(computeMeta),
        trees: lib.trees.map(computeMeta),
      };
    });
  }

  async function activateTree(id) {
    const m = await ready();
    if (m === 'server') {
      const { data } = await serverJson('/__trees/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!data || !data.ok) throw new Error((data && data.error) || '切换失败');
      return data;
    }
    return withLib(async (lib) => {
      const entry = lib.trees.find((t) => t.id === id);
      if (!entry) throw new Error('技能树不存在');
      lib.activeId = entry.id;
      return { ok: true, activeId: lib.activeId };
    });
  }

  async function deleteTree(id) {
    const m = await ready();
    if (m === 'server') {
      const { data } = await serverJson('/__trees/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!data || !data.ok) throw new Error((data && data.error) || '删除失败');
      return data;
    }
    return withLib(async (lib) => {
      const before = lib.trees.length;
      lib.trees = lib.trees.filter((t) => t.id !== id);
      if (lib.trees.length === before) throw new Error('技能树不存在');
      if (lib.activeId === id) lib.activeId = lib.trees.length ? lib.trees[0].id : null;
      return { ok: true, activeId: lib.activeId, trees: lib.trees.map(computeMeta) };
    });
  }

  global.TreeStore = {
    ready,
    getTreeList,
    getSaveData,
    saveTreeData,
    importTrees,
    activateTree,
    deleteTree,
    resetForImport,
  };
})(window);
