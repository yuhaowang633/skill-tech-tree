/* 幽蓝代码碎片背景：作为可复用的片段渲染模块，相机由外部（app.js）注入 */
window.Fragments = (() => {
  'use strict';

  const FONT = '"JetBrains Mono", "Fira Code", "Cascadia Code", "Noto Mono", "DejaVu Sans Mono", monospace';
  const TAU = Math.PI * 2;

  // 视差幅度（z=1 的碎片在鼠标移到屏幕边缘时的最大偏移，px）
  const PARALLAX_X = 340;
  const PARALLAX_Y = 220;
  const PARALLAX_Z_MAX = 1.9;
  const PARALLAX_Z_MIN = 0.25;

  // 世界边界（世界坐标），由外部按整棵树的范围动态设置
  const world = { l: -1800, r: 1800, t: -1200, b: 1200 };

  // 无限世界：每个八度层级都是同一套 440 单位的区块网格，按 2^k 缩放后无限嵌套
  const CHUNK = 440;
  const WORLD_SEED = 0x9e3779b9;

  const SPRITE_LIMIT = 1800;
  const SPRITE_BUILD_MS = 4.5;
  const SPRITE_BUILD_MAX = 72;

  // 区块与层级缓存：加载过的区块留在内存里，回头再经过时直接用
  const CHUNK_BUILD_MS = 4;
  const CHUNK_BUILD_MAX = 72;
  const MAX_CHUNKS_PER_LEVEL = 340;
  const MAX_LEVELS = 7;
  const LOOKAHEAD_FRAMES = 8;
  const WEAK_RING = 2;        // 视野外保留几圈弱加载区块
  const STALE_MS = 15000;     // 闲置超过这么久才允许淘汰
  const BUCKETS = [0.6, 0.85, 1.1, 1.55, 2.2, 3.5];

  // 分辨率上限：像素越多填充越慢，发光的文字在低一点的分辨率下几乎看不出差别
  const MAX_DPR = 1.25;
  const MAX_PIXELS = 2200000;

  // 幽蓝调色盘：越靠后越暗，越靠前越亮
  const PALETTE = [
    ['#1d4ed8', 2],
    ['#2563eb', 4],
    ['#3b82f6', 5],
    ['#60a5fa', 4],
    ['#7dd3fc', 2],
    ['#93c5fd', 3],
    ['#bfdbfe', 1],
  ];
  const PALETTE_TOTAL = PALETTE.reduce((a, p) => a + p[1], 0);

  const SNIPPETS = [
    'const', 'let', 'fn()', '=>', '{}', '[]', 'return;', 'if (x)', 'else', 'null', 'true', 'false',
    '0xFF', '0x7F', '0b0101', 'while (1)', 'for (;;)', 'break;', 'void', 'await', 'async',
    '#include', 'printf()', 'malloc()', 'free()', '->', '::', '&&', '||', '!=', '==', '<=', '>=',
    '++', '--', '<<', '>>', '/* */', '// TODO', '404', '0xDEAD', 'EOF', '\\0', 'exit(0)',
    'try {', '} catch', 'throw', 'new', 'this', 'import', 'export', 'class', 'extends',
    'function()', '=> {}', '0x00', 'NaN', 'undefined', '...', 'yield', 'static', 'main()',
    'segfault', '/dev/null', 'init()', '{ }', '<T>', '?:', 'typedef', 'sizeof', 'struct', 'node *',
  ];

  const MICRO_POOL = [
    '{}', '=>', '::', '&&', '||', '!=', '==', '++', '--', '<<', '>>', '0x00', '0xFF', '...',
    'new', 'let', 'var', 'EOF', 'NaN', '\\0', '<T>', '?:', '->', 'fn()', '[]', '/* */', 'try',
  ];

  const LINES = [
    'while (true) { sleep(0); }',
    'memcpy(dst, src, n);',
    'if (ptr == NULL) abort();',
    'for (i = 0; i < n; i++) sum += a[i];',
    '0x00000000  00 00 00 00',
    'struct node { int next; };',
    'execve("/bin/sh", argv, envp);',
    'signal(SIGSEGV, handler);',
    'typedef unsigned long u64;',
    '/* ghost in the void */',
  ];

  let canvas = null;
  let ctx = null;
  let W = 0;
  let H = 0;
  let DPR = 1;

  // 外部注入的相机视图：屏幕坐标 = 世界坐标 * scale + (x, y)
  const view = { scale: 1, x: 0, y: 0 };

  const levels = new Map();
  let sprites = new Map();
  let spriteBudget = 0;
  let spriteDeadline = 0;
  let spriteEpoch = 0;
  let ensureBudget = 0;
  let ensureDeadline = 0;
  let ensureBacklog = 0;
  let frameNo = 0;
  let frameMs = 0;
  let prevViewX = 0;
  let prevViewY = 0;
  let viewInit = false;

  // 贴图硬盘缓存：由项目内的 server.py 写到 skill-tech-tree/.cache/sprites/，内存淘汰只是卸载
  const CACHE_INDEX = '/__cache/sprites/index';
  const CACHE_SPRITES = '/__cache/sprites';
  let cacheServer = false;
  let diskReady = false;
  let diskMeta = new Map();
  const pendingLoads = new Set();

  function initDiskCache() {
    if (typeof fetch !== 'function') {
      diskReady = true;
      return;
    }
    fetch(CACHE_INDEX, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no index'))))
      .then((obj) => {
        diskMeta = new Map();
        if (obj && typeof obj === 'object') {
          for (const key of Object.keys(obj)) diskMeta.set(key, obj[key]);
        }
        cacheServer = true;
        diskReady = true;
      })
      .catch(() => {
        cacheServer = false;
        diskMeta = new Map();
        diskReady = true;
      });
  }

  function loadViaImg(blob, cb) {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); cb(img); };
    img.onerror = () => { URL.revokeObjectURL(url); cb(null); };
    img.src = url;
  }

  function loadSpriteFromDisk(key) {
    const meta = diskMeta.get(key);
    if (!meta) return;
    pendingLoads.add(key);
    const fail = () => {
      pendingLoads.delete(key);
      diskMeta.delete(key);
    };
    fetch(`${CACHE_SPRITES}/${meta.id}.png`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing'))))
      .then((blob) => new Promise((resolve, reject) => {
        if (typeof createImageBitmap === 'function') {
          createImageBitmap(blob).then(resolve, () => {
            loadViaImg(blob, (img) => (img ? resolve(img) : reject(new Error('decode'))));
          });
        } else {
          loadViaImg(blob, (img) => (img ? resolve(img) : reject(new Error('decode'))));
        }
      }))
      .then((img) => {
        if (sprites.size >= SPRITE_LIMIT) sprites.delete(sprites.keys().next().value);
        sprites.set(key, { canvas: img, w: meta.w, h: meta.h, pad: meta.pad });
        pendingLoads.delete(key);
      })
      .catch(fail);
  }

  // 落盘排队：新贴图先攒着，等空闲时批量 toBlob + 上传，避免首次加载时和渲染抢主线程
  const saveQueue = [];
  let saving = false;
  let saveScheduled = false;

  function scheduleSaves() {
    if (saveScheduled) return;
    saveScheduled = true;
    const kick = () => {
      saveScheduled = false;
      flushSaves();
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(kick, { timeout: 800 });
    else setTimeout(kick, 80);
  }

  function flushSaves() {
    if (saving || !cacheServer || saveQueue.length === 0) return;
    saving = true;
    const batch = saveQueue.splice(0, 8);
    let left = batch.length;
    const finishOne = () => {
      if (--left > 0) return;
      saving = false;
      if (saveQueue.length) scheduleSaves();
    };
    for (const item of batch) {
      let done = false;
      const doneOnce = () => { if (!done) { done = true; finishOne(); } };
      try {
        item.sp.canvas.toBlob((blob) => {
          if (!blob || !cacheServer) return doneOnce();
          const q = new URLSearchParams({
            key: item.key,
            w: String(item.sp.w),
            h: String(item.sp.h),
            pad: String(item.sp.pad),
          });
          fetch(`${CACHE_SPRITES}?${q.toString()}`, {
            method: 'POST',
            headers: { 'Content-Type': 'image/png' },
            body: blob,
          })
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('save failed'))))
            .then((res) => {
              if (res && res.id) diskMeta.set(item.key, { id: res.id, w: item.sp.w, h: item.sp.h, pad: item.sp.pad });
            })
            .catch(() => { /* 落盘失败不影响渲染 */ })
            .then(doneOnce);
        }, 'image/png');
      } catch (err) {
        doneOnce();
      }
    }
  }

  function saveSpriteToDisk(key, sp) {
    if (!cacheServer) return;
    if (saveQueue.length < 6000) saveQueue.push({ key, sp });
    scheduleSaves();
  }

  let mx = 0;
  let my = 0;
  let tmx = 0;
  let tmy = 0;
  let last = 0;

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const frac = (x) => x - Math.floor(x);
  const hash = (n) => frac(Math.sin(n) * 43758.5453123);
  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function mixHex(a, b, t) {
    const A = hexToRgb(a);
    const B = hexToRgb(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function chunkSeed(cx, cy, k) {
    let h = WORLD_SEED ^ Math.imul(cx, 374761393) ^ Math.imul(cy, 668265263) ^ Math.imul(k + 7919, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  }

  function depthScale(z, g) {
    if (z <= 1) return Math.pow(g, 0.65 + 0.55 * z);
    return Math.pow(g, 1.2) * (1 + (z - 1) * 0.55);
  }

  function bucketIndex(ds) {
    for (let i = 0; i < BUCKETS.length; i++) if (ds <= BUCKETS[i]) return i;
    return BUCKETS.length - 1;
  }

  // ---------- 无限世界：区块生成 ----------
  function buildChunk(cx, cy, k) {
    const rng = mulberry32(chunkSeed(cx, cy, k));
    const r = (a, b) => a + (b - a) * rng();
    const pickR = (arr) => arr[(rng() * arr.length) | 0];
    const pickColorR = () => {
      let x = rng() * PALETTE_TOTAL;
      for (const [c, w] of PALETTE) {
        x -= w;
        if (x <= 0) return c;
      }
      return PALETTE[0][0];
    };
    const frags = [];

    function add(kind) {
      let text;
      let z;
      let size;
      let base;
      let glow;
      let rotChance = 0.22;
      let rotAmp = 0.12;

      if (kind === 'micro') {
        text = pickR(MICRO_POOL);
        z = r(0.35, 0.95);
        size = +r(3.4, 6.2).toFixed(1);
        base = 0.34 + z * 0.42;
        glow = 1.4 + z * 3;
      } else if (kind === 'near') {
        text = pickR(SNIPPETS);
        z = r(1.35, 1.9);
        size = +r(9, 14).toFixed(1);
        base = r(0.08, 0.16);
        glow = 10 + z * 8;
        rotChance = 0.5;
        rotAmp = 0.3;
      } else {
        const isLine = rng() < 0.11;
        text = isLine ? pickR(LINES) : pickR(SNIPPETS);
        z = 0.25 + 0.75 * Math.pow(rng(), 1.8);
        size = isLine
          ? Math.round(r(9, 11) + z * 4)
          : Math.max(8, Math.round((8.8 + z * 9) * r(0.85, 1.15)));
        base = (isLine ? 0.14 : 0.28) + z * (isLine ? 0.2 : 0.44) + r(0, 0.08);
        glow = isLine ? 2 + z * 4 : 3 + z * 8;
      }

      const color = pickColorR();
      const rot = rng() < rotChance ? r(-rotAmp, rotAmp) : 0;
      frags.push({
        kind,
        text,
        lx: r(0, CHUNK),
        ly: r(0, CHUNK),
        z,
        size,
        base,
        glow,
        rot,
        cos: rot ? Math.cos(rot) : 1,
        sin: rot ? Math.sin(rot) : 0,
        color,
        core: mixHex(color, '#f0f7ff', kind === 'near' ? 0.45 : 0.6),
        vx: r(-0.5, 0.5) * (2 + Math.min(z, 1) * 4),
        vy: -(3 + Math.min(z, 1) * 8) * r(0.7, 1.3),
        swayAmp: (1.5 + rng() * 4) * Math.min(z, 1.2),
        swaySpeed: r(0.12, 0.5),
        phase: r(0, TAU),
        f1: r(0.6, 2.2),
        f2: r(2.2, 7),
        seed: r(1, 9999),
        stutter: kind === 'near' ? rng() < 0.15 : rng() < 0.3,
        blinkHz: r(0.6, 2.4),
        nextGlitch: r(0.5, 9),
        glitchUntil: 0,
        revealStart: kind === 'near' ? 1.05 + (z - 1.35) * 0.6 : 0,
        sprite: null,
        spriteBucket: -1,
        spriteEpoch: -1,
      });
    }

    for (let i = 0; i < 16; i++) add('normal');
    for (let i = 0; i < 16; i++) add('micro');
    for (let i = 0; i < 3; i++) add('near');

    return { cx, cy, ox: cx * CHUNK, oy: cy * CHUNK, frags, used: 0, lastMs: 0 };
  }

  function ensureLevel(k, g, lookX, lookY) {
    let L = levels.get(k);
    if (!L) {
      L = { chunks: new Map(), used: 0 };
      levels.set(k, L);
    }
    L.used = frameNo;

    const zMax = g >= 1.05 ? PARALLAX_Z_MAX : 1.0;
    const offX = Math.abs(mx) * PARALLAX_X * zMax + 120;
    const offY = Math.abs(my) * PARALLAX_Y * zMax + 120;
    let u0 = (-view.x - offX) / g;
    let u1 = (W - view.x + offX) / g;
    let v0 = (-view.y - offY) / g;
    let v1 = (H - view.y + offY) / g;

    // 沿镜头移动方向往前预取一段
    if (lookX || lookY) {
      const fu0 = u0 - lookX / g;
      const fu1 = u1 - lookX / g;
      const fv0 = v0 - lookY / g;
      const fv1 = v1 - lookY / g;
      u0 = Math.min(u0, fu0);
      u1 = Math.max(u1, fu1);
      v0 = Math.min(v0, fv0);
      v1 = Math.max(v1, fv1);
    }

    const vx0 = Math.floor(u0 / CHUNK);
    const vx1 = Math.floor(u1 / CHUNK);
    const vy0 = Math.floor(v0 / CHUNK);
    const vy1 = Math.floor(v1 / CHUNK);

    // 命中缓存的区块只刷新使用时间；缺失的按离视野中心由近到远补建
    const missing = [];
    const ccx = (vx0 + vx1) / 2;
    const ccy = (vy0 + vy1) / 2;
    const cx0 = vx0 - 1;
    const cx1 = vx1 + 1;
    const cy0 = vy0 - 1;
    const cy1 = vy1 + 1;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = cx + ',' + cy;
        const ch = L.chunks.get(key);
        if (ch) {
          ch.used = frameNo;
          ch.lastMs = frameMs;
        } else {
          missing.push({ cx, cy, key, d: Math.abs(cx - ccx) + Math.abs(cy - ccy) });
        }
      }
    }
    if (missing.length > 1) missing.sort((a, b) => a.d - b.d);
    let left = missing.length;
    for (const m of missing) {
      if (ensureBudget <= 0 || performance.now() > ensureDeadline) break;
      ensureBudget--;
      const ch = buildChunk(m.cx, m.cy, k);
      ch.used = frameNo;
      ch.lastMs = frameMs;
      L.chunks.set(m.key, ch);
      left--;
    }
    ensureBacklog += left;

    // 弱加载外环：视野外多保留几圈区块，核心区补齐后才用余量补建
    const ox0 = cx0 - WEAK_RING;
    const ox1 = cx1 + WEAK_RING;
    const oy0 = cy0 - WEAK_RING;
    const oy1 = cy1 + WEAK_RING;
    const weakMissing = [];
    for (let cy = oy0; cy <= oy1; cy++) {
      for (let cx = ox0; cx <= ox1; cx++) {
        if (cx >= cx0 && cx <= cx1 && cy >= cy0 && cy <= cy1) continue;
        const key = cx + ',' + cy;
        const ch = L.chunks.get(key);
        if (ch) {
          ch.used = frameNo;
          ch.lastMs = frameMs;
        } else {
          weakMissing.push({ cx, cy, key, d: Math.abs(cx - ccx) + Math.abs(cy - ccy) });
        }
      }
    }
    if (left === 0 && weakMissing.length > 0) {
      if (weakMissing.length > 1) weakMissing.sort((a, b) => a.d - b.d);
      for (const m of weakMissing) {
        if (ensureBudget <= 0 || performance.now() > ensureDeadline) break;
        ensureBudget--;
        const ch = buildChunk(m.cx, m.cy, k);
        ch.used = frameNo;
        ch.lastMs = frameMs;
        L.chunks.set(m.key, ch);
      }
    }

    // 淘汰规则：当前视野与弱加载外环不动；其余区块只有离得够远或闲置够久才删除
    if (L.chunks.size > MAX_CHUNKS_PER_LEVEL) {
      const cand = [];
      for (const [key, ch] of L.chunks) {
        if (ch.used === frameNo) continue;
        const dx = Math.max(vx0 - ch.cx, 0, ch.cx - vx1);
        const dy = Math.max(vy0 - ch.cy, 0, ch.cy - vy1);
        const dist = Math.max(dx, dy);
        const idle = frameMs - ch.lastMs;
        if (dist <= WEAK_RING && idle < STALE_MS) continue;
        cand.push([key, dist, idle]);
      }
      cand.sort((a, b) => (b[2] - a[2]) || (b[1] - a[1]));
      let excess = L.chunks.size - MAX_CHUNKS_PER_LEVEL;
      for (let i = 0; i < cand.length && excess > 0; i++, excess--) L.chunks.delete(cand[i][0]);
      // 极端超出硬上限时再按最久未用兜底
      if (L.chunks.size > MAX_CHUNKS_PER_LEVEL) {
        const stale = [];
        for (const [key, ch] of L.chunks) if (ch.used < frameNo) stale.push([key, ch.lastMs]);
        stale.sort((a, b) => a[1] - b[1]);
        let ex2 = L.chunks.size - MAX_CHUNKS_PER_LEVEL;
        for (let i = 0; i < stale.length && ex2 > 0; i++, ex2--) L.chunks.delete(stale[i][0]);
      }
    }
    return L;
  }

  // ---------- 发光文字精灵 ----------
  function buildSprite(text, size, color, core, glow, res) {
    const font = `${size}px ${FONT}`;
    ctx.save();
    ctx.font = font;
    const textW = ctx.measureText(text).width;
    ctx.restore();

    const pad = Math.ceil(glow * 1.5 + 4);
    const w = Math.ceil(textW) + pad * 2;
    const h = Math.ceil(size * 1.7) + pad * 2;

    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.ceil(w * res));
    off.height = Math.max(1, Math.ceil(h * res));
    const o = off.getContext('2d');
    o.setTransform(res, 0, 0, res, 0, 0);
    o.textBaseline = 'middle';
    o.textAlign = 'left';
    o.font = font;

    o.fillStyle = color;
    o.shadowColor = color;
    o.shadowBlur = glow * res * 1.1;
    o.fillText(text, pad, h / 2);
    o.fillText(text, pad, h / 2);

    o.shadowBlur = 0;
    o.globalAlpha = 0.92;
    o.fillStyle = core;
    o.fillText(text, pad, h / 2);

    return { canvas: off, w, h, pad };
  }

  function getSpriteFor(f, ds) {
    const bIdx = bucketIndex(ds);
    // 之前按更高分辨率画好的贴图可以直接缩着用，不必重画
    if (f.sprite && f.spriteEpoch === spriteEpoch && f.spriteBucket >= bIdx) return f.sprite;

    const rk = Math.round(DPR * 1000);
    const key = `${rk}|${bIdx}|${f.kind}|${f.text}|${f.size}|${f.color}|${Math.round(f.glow)}`;
    let sp = sprites.get(key);
    if (sp) {
      // 命中内存缓存：挪到队尾，保持最近用过的留在内存里
      sprites.delete(key);
      sprites.set(key, sp);
    } else if (diskMeta.has(key)) {
      // 内存里没有但项目缓存目录里有：异步读回来，不重算
      if (!pendingLoads.has(key)) loadSpriteFromDisk(key);
      return f.sprite;
    } else {
      if (!diskReady) return f.sprite;
      if (spriteBudget <= 0 || performance.now() > spriteDeadline) return f.sprite;
      spriteBudget--;
      if (sprites.size >= SPRITE_LIMIT) sprites.delete(sprites.keys().next().value);
      sp = buildSprite(f.text, f.size, f.color, f.core, f.glow, DPR * BUCKETS[bIdx]);
      sprites.set(key, sp);
      saveSpriteToDisk(key, sp);
    }
    f.sprite = sp;
    f.spriteBucket = bIdx;
    f.spriteEpoch = spriteEpoch;
    return sp;
  }

  function renderLevel(L, g, w, t, dt) {
    const dpr = DPR;
    const mxOff = Math.abs(mx) * PARALLAX_X * PARALLAX_Z_MAX + 620;
    const myOff = Math.abs(my) * PARALLAX_Y * PARALLAX_Z_MAX + 240;

    for (const ch of L.chunks.values()) {
      const csx = ch.ox * g + view.x;
      const csy = ch.oy * g + view.y;
      const cs = CHUNK * g;
      if (csx + cs + mxOff < 0 || csx - mxOff > W || csy + cs + myOff < 0 || csy - myOff > H) continue;

      for (const f of ch.frags) {
        f.lx += (f.vx + Math.sin(t * f.swaySpeed + f.phase) * f.swayAmp) * dt;
        if (f.lx < 0) f.lx += CHUNK;
        else if (f.lx >= CHUNK) f.lx -= CHUNK;
        f.ly += f.vy * dt;
        if (f.ly < 0) f.ly += CHUNK;
        else if (f.ly >= CHUNK) f.ly -= CHUNK;

        const ds = depthScale(f.z, g);

        let reveal = 1;
        if (f.kind === 'micro') {
          reveal = smoothstep(5.0, 7.5, f.size * ds);
          if (reveal <= 0) continue;
        } else if (f.kind === 'near') {
          reveal = smoothstep(f.revealStart, f.revealStart + 0.35, g);
          if (reveal <= 0) continue;
        }

        const px = (ch.ox + f.lx) * g + view.x + mx * PARALLAX_X * f.z;
        const py = (ch.oy + f.ly) * g + view.y + my * PARALLAX_Y * f.z;
        if (px < -260 || px > W + 260 || py < -130 || py > H + 130) continue;

        let v = 0.6 + 0.3 * Math.sin(t * f.f1 + f.phase) + 0.12 * Math.sin(t * f.f2 + f.phase * 3.7);

        if (f.stutter) {
          const step = Math.floor(t * f.blinkHz + f.seed);
          const r = hash(step * 12.9898 + f.seed * 78.233);
          v = r < 0.24 ? 0.05 + r * 0.6 : 0.72 + 0.34 * Math.sin(t * f.f1 + f.phase);
        }

        let jitter = 0;
        if (t >= f.nextGlitch) {
          f.glitchUntil = t + rand(0.07, 0.5);
          f.nextGlitch = f.glitchUntil + rand(1.4, 8);
        }
        if (t < f.glitchUntil) {
          const gg = hash(Math.floor(t * 45) + f.seed * 17.3);
          v = gg < 0.42 ? gg * 0.35 : 0.95 + gg * 0.75;
          jitter = (hash(Math.floor(t * 30) + f.seed * 3.1) - 0.5) * 6;
        }

        const a = clamp(f.base * (0.2 + v) * reveal * w, 0, 1);
        if (a < 0.025) continue;

        const sp = getSpriteFor(f, ds);
        if (!sp) continue;

        const tx = px + jitter * ds;
        if (f.rot) {
          const sx = dpr * ds * f.cos;
          const sy = dpr * ds * f.sin;
          ctx.setTransform(sx, sy, -sy, sx, dpr * tx, dpr * py);
        } else {
          ctx.setTransform(dpr * ds, 0, 0, dpr * ds, dpr * tx, dpr * py);
        }
        ctx.globalAlpha = a;
        ctx.drawImage(sp.canvas, -sp.pad, -sp.h / 2, sp.w, sp.h);
      }
    }
  }

  function drawBoundary() {
    const s = view.scale;
    const x0 = world.l * s + view.x;
    const x1 = world.r * s + view.x;
    const y0 = world.t * s + view.y;
    const y1 = world.b * s + view.y;

    ctx.save();

    const R = 90;
    const GR = 96;
    const rgb = '59, 130, 246';
    const sL = clamp(1 + Math.min(0, x0) / R, 0, 1);
    const sR = clamp(1 - Math.max(0, W - x1) / R, 0, 1);
    const sT = clamp(1 + Math.min(0, y0) / R, 0, 1);
    const sB = clamp(1 - Math.max(0, H - y1) / R, 0, 1);

    if (sL > 0.01) {
      const g = ctx.createLinearGradient(0, 0, GR, 0);
      g.addColorStop(0, `rgba(${rgb}, ${0.16 * sL})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, GR, H);
    }
    if (sR > 0.01) {
      const g = ctx.createLinearGradient(W - GR, 0, W, 0);
      g.addColorStop(0, `rgba(${rgb}, 0)`);
      g.addColorStop(1, `rgba(${rgb}, ${0.16 * sR})`);
      ctx.fillStyle = g;
      ctx.fillRect(W - GR, 0, GR, H);
    }
    if (sT > 0.01) {
      const g = ctx.createLinearGradient(0, 0, 0, GR);
      g.addColorStop(0, `rgba(${rgb}, ${0.16 * sT})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, GR);
    }
    if (sB > 0.01) {
      const g = ctx.createLinearGradient(0, H - GR, 0, H);
      g.addColorStop(0, `rgba(${rgb}, 0)`);
      g.addColorStop(1, `rgba(${rgb}, ${0.16 * sB})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, H - GR, W, GR);
    }

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.28)';
    ctx.shadowColor = 'rgba(59, 130, 246, 0.9)';
    ctx.shadowBlur = 10 * DPR;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);

    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.7)';
    const L = 24;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + L); ctx.lineTo(x0, y0); ctx.lineTo(x0 + L, y0);
    ctx.moveTo(x1 - L, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + L);
    ctx.moveTo(x1, y1 - L); ctx.lineTo(x1, y1); ctx.lineTo(x1 - L, y1);
    ctx.moveTo(x0 + L, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - L);
    ctx.stroke();

    ctx.restore();
  }

  function resize() {
    if (!canvas) return;
    const oldDPR = DPR;
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    if (W * H * DPR * DPR > MAX_PIXELS) DPR = Math.sqrt(MAX_PIXELS / Math.max(1, W * H));
    if (DPR !== oldDPR) {
      sprites = new Map();
      spriteEpoch++;
    }
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function init(el) {
    canvas = el;
    ctx = canvas.getContext('2d');
    resize();
    initDiskCache();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', (e) => {
      tmx = e.clientX / W - 0.5;
      tmy = e.clientY / H - 0.5;
    });
  }

  function setCamera(scale, x, y) {
    view.scale = scale;
    view.x = x;
    view.y = y;
  }

  function setWorld(l, r, t, b) {
    world.l = l;
    world.r = r;
    world.t = t;
    world.b = b;
  }

  function render(now) {
    if (!ctx) return;
    const t = now / 1000;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    frameMs = performance.now();
    spriteBudget = SPRITE_BUILD_MAX;
    spriteDeadline = frameMs + SPRITE_BUILD_MS;
    ensureBudget = CHUNK_BUILD_MAX;
    ensureDeadline = frameMs + CHUNK_BUILD_MS;
    ensureBacklog = 0;
    frameNo++;

    const aM = 1 - Math.exp(-dt * 9);
    mx += (tmx - mx) * aM;
    my += (tmy - my) * aM;

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);

    const s = view.scale;
    const q = -Math.log2(s);
    const k0 = Math.floor(q);
    const fracQ = q - k0;
    const blend = smoothstep(0, 1, fracQ);
    const g0 = Math.pow(2, -fracQ);
    const passes = [
      { k: k0, g: g0, w: 1 - blend },
      { k: k0 + 1, g: g0 * 2, w: blend },
    ];

    // 快速平移时按镜头速度往前预取
    let lookX = 0;
    let lookY = 0;
    if (viewInit) {
      lookX = clamp((view.x - prevViewX) * LOOKAHEAD_FRAMES, -900, 900);
      lookY = clamp((view.y - prevViewY) * LOOKAHEAD_FRAMES, -700, 700);
    }
    prevViewX = view.x;
    prevViewY = view.y;
    viewInit = true;

    for (const p of passes) {
      if (p.w <= 0.004) continue;
      const L = ensureLevel(p.k, p.g, lookX, lookY);
      renderLevel(L, p.g, p.w, t, dt);
    }

    // 当前视野补齐后还有余力：提前准备好上下相邻的八度层级和它们的贴图，缩放时直接取缓存
    if (ensureBacklog === 0 && ensureBudget > 0) {
      ensureDeadline = Math.max(ensureDeadline, performance.now() + 1.5);
      ensureBudget = Math.min(ensureBudget, 24);
      const neighbors = [
        { k: k0 - 1, warmG: 0.75 },
        { k: k0 + 2, warmG: 1.5 },
      ];
      for (const nb of neighbors) {
        if (ensureBudget <= 0 || performance.now() > ensureDeadline) break;
        const L = ensureLevel(nb.k, nb.warmG, 0, 0);
        for (const ch of L.chunks.values()) {
          if (ch.used !== frameNo) continue;
          if (spriteBudget <= 0 || performance.now() > spriteDeadline) break;
          for (const f of ch.frags) {
            if (f.sprite && f.spriteEpoch === spriteEpoch) continue;
            getSpriteFor(f, depthScale(f.z, nb.warmG));
          }
        }
      }
      ensureBacklog = 0;
    }

    // 层级超出上限时按最久未用淘汰
    if (levels.size > MAX_LEVELS) {
      const arr = [];
      for (const [k, L] of levels) arr.push([k, L.used]);
      arr.sort((a, b) => a[1] - b[1]);
      let excess = levels.size - MAX_LEVELS;
      for (let i = 0; i < arr.length && excess > 0; i++, excess--) levels.delete(arr[i][0]);
    }

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.globalAlpha = 1;
    drawBoundary();
  }

  return { init, setCamera, setWorld, render };
})();
