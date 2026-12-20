(() => {
  'use strict';

  const TAU = Math.PI * 2;
  const ZOOM_MIN = 0.04;
  const ZOOM_MAX = 3.0;

  // 世界边界：自适应当前层级里节点占用的范围（只框住当前看到的这棵树，随层级/增删伸缩）
  const WORLD_PAD = 130;
  const BIG_REACH = 145;
  const SUB_REACH = 100;
  const MIN_WORLD_W = 760;
  const MIN_WORLD_H = 560;
  let world = { l: -380, r: 380, t: -280, b: 280 };

  // 节点层的轻微视差：背景是 340/220，这里只跟一点点
  const PARALLAX_X = 40;
  const PARALLAX_Y = 26;
  let pmx = 0;
  let pmy = 0;
  let tpmx = 0;
  let tpmy = 0;

  const FONT_SANS = '"Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const frac = (x) => x - Math.floor(x);
  const hash = (n) => frac(Math.sin(n) * 43758.5453123);

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function rgba(hex, a) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }

  function mixHex(a, b, t) {
    const A = hexToRgb(a);
    const B = hexToRgb(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }

  // 节点自选颜色：不规定含义，玩家自己决定这个节点有多重要
  const COLORS = ['#bfc7d6', '#f5f8ff', '#60a5fa', '#a78bfa', '#fbbf24', '#f87171'];

  // 熟练度只驱动动效逐级变丰富，不再决定颜色
  const STAGE_THRESHOLDS = [0, 15, 30, 45, 60, 75, 90];

  function stageOf(p) {
    let s = 0;
    for (let i = 0; i < STAGE_THRESHOLDS.length; i++) if (p >= STAGE_THRESHOLDS[i]) s = i;
    return s;
  }

  const sceneCanvas = document.getElementById('scene');
  const nodeCanvas = document.getElementById('node-layer');
  const nctx = nodeCanvas.getContext('2d');

  let W = 0;
  let H = 0;
  let DPR = 1;

  // ---------- 节点尺寸 ----------
  const NODE_R = 44;       // 大节点半径
  const RING_MID = 74;
  const RING_W = 9;
  const RING_HIT_IN = 52;
  const RING_HIT_OUT = 98;
  const RING_MIN_ZOOM = 0.9; // 放大到足够近才允许拖圆环，缩远时防误触

  const BIG_M = { big: true, coreR: NODE_R, ringMid: RING_MID, ringW: RING_W, hitIn: RING_HIT_IN, hitOut: RING_HIT_OUT, starOff: RING_HIT_OUT + 26, haloBase: 152 };
  const SUB_M = { big: false, coreR: 30, ringMid: 54, ringW: 8, hitIn: 34, hitOut: 72, starOff: 92, haloBase: 112 };

  // ---------- 摆放规则 ----------
  const BIG_SPAWN_RADII = [310, 370, 440];
  const BIG_SPAWN_ANGLES = [0, -24, 24, -48, 48, -72, 72, -96, 96, -120, 120];
  const BIG_CLEAR = 215;

  const SUB_SPAWN_RADII = [190, 240, 290];
  const SUB_SPAWN_ANGLES = [0, -45, 45, -90, 90, -135, 135, 180, -22, 22, -67, 67, -112, 112];
  const SUB_CLEAR = 165;

  let nextId = 2;
  let nextLayerId = 1;
  let savedFitNeeded = false;
  function nowMs() { return performance.now(); }

  function makeNode(opts) {
    const t = nowMs();
    return {
      id: nextId++,
      name: opts.name,
      x: opts.x,
      y: opts.y,
      prof: 0,
      shownProf: 0,
      enough: false,
      color: opts.color,
      parents: opts.parents || [],
      actions: Array.isArray(opts.actions) ? opts.actions : [],
      sizeKind: opts.sizeKind || 'skill',
      isTreePack: false,
      bornAt: t,
      edgeAt: t,
      surgeAt: -1e9,
      litPulseAt: -1e9,
      fullAt: -1e9,
    };
  }

  // ---------- 层（每层是一张画布视图） ----------
  let rootLayer = {
    id: 0,
    depth: 0,
    parentLayer: null,
    anchor: null,
    nodes: [],
    set: new Set(),
    enterAt: -1e9,
    merge: { active: false, selected: new Set() },
    cam: { scale: 1, x: 0, y: 0 },
    camT: { scale: 1, x: 0, y: 0 },
    camLog: 0,
  };
  let allLayers = [rootLayer];
  let subLayers = new Map(); // anchor node -> internal layer
  let layerStack = [rootLayer];

  let layer = rootLayer;
  let cam = layer.cam;
  let camT = layer.camT;
  let camLog = 0;

  let root = makeNode({ name: '降世', x: 0, y: 0, color: COLORS[1], parents: [], sizeKind: 'skill' });
  rootLayer.nodes.push(root);
  rootLayer.set.add(root);

  const isAnchor = (n) => n === layer.nodes[0];
  function metricsFor(n) {
    return (isAnchor(n) || n.sizeKind === 'skill') ? BIG_M : SUB_M;
  }

  function setProfTarget(n, p) {
    const np = clamp(p, 0, 100);
    const wasFull = n.prof >= 99.999;
    const beforeStage = stageOf(n.prof);
    n.prof = np;
    const nowFull = np >= 99.999;
    if (nowFull && !wasFull) n.fullAt = nowMs();
    if (stageOf(np) !== beforeStage) n.surgeAt = nowMs();
    scheduleSave();
  }

  // 按当前层级实际节点范围重新计算边界，可收可放
  function updateWorldBounds() {
    if (!layer || !W || !H) return;
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    const anchor = layer.nodes[0];
    for (const n of layer.nodes) {
      const big = n === anchor || n.sizeKind === 'skill' || n.isPack;
      const reach = (big ? BIG_REACH : SUB_REACH) + WORLD_PAD;
      if (n.x - reach < l) l = n.x - reach;
      if (n.x + reach > r) r = n.x + reach;
      if (n.y - reach < t) t = n.y - reach;
      if (n.y + reach > b) b = n.y + reach;
    }
    if (!isFinite(l)) return;
    const cx = (l + r) / 2, cy = (t + b) / 2;
    if (r - l < MIN_WORLD_W) { l = cx - MIN_WORLD_W / 2; r = cx + MIN_WORLD_W / 2; }
    if (b - t < MIN_WORLD_H) { t = cy - MIN_WORLD_H / 2; b = cy + MIN_WORLD_H / 2; }
    if (l === world.l && r === world.r && t === world.t && b === world.b) return;
    world = { l, r, t, b };
    Fragments.setWorld(world.l, world.r, world.t, world.b);
    camT.scale = clamp(camT.scale, minZoom(), ZOOM_MAX);
    clampCam(camT);
    clampCam(cam);
  }

  // ---------- 相机 ----------
  function minZoom() {
    if (!W || !H) return ZOOM_MIN;
    const fit = Math.min(W / (world.r - world.l), H / (world.b - world.t));
    return Math.max(ZOOM_MIN, fit * 0.6);
  }

  function clampCam(c) {
    const s = c.scale;
    const wcx = (world.l + world.r) / 2;
    const wcy = (world.t + world.b) / 2;
    const hw = (world.r - world.l) / 2 - (W / 2) / s;
    const hh = (world.b - world.t) / 2 - (H / 2) / s;
    const cwx = (W / 2 - c.x) / s;
    const cwy = (H / 2 - c.y) / s;
    const nx = hw <= 0 ? wcx : clamp(cwx, wcx - hw, wcx + hw);
    const ny = hh <= 0 ? wcy : clamp(cwy, wcy - hh, wcy + hh);
    c.x = W / 2 - nx * s;
    c.y = H / 2 - ny * s;
    return c;
  }

  function screenOf(n, k) {
    return {
      x: n.x * k + cam.x + pmx * PARALLAX_X,
      y: n.y * k + cam.y + pmy * PARALLAX_Y,
      k,
    };
  }

  function hitTest(e) {
    const k = cam.scale;
    const list = layer.nodes;
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i];
      const m = metricsFor(n);
      const s = screenOf(n, k);
      const rr = Math.hypot((e.clientX - s.x) / k, (e.clientY - s.y) / k);
      if (rr <= m.coreR + 4) return { kind: 'node', node: n };
    }
    if (k >= RING_MIN_ZOOM) {
      for (let i = list.length - 1; i >= 0; i--) {
        const n = list[i];
        if (n.isPack) continue;
        const m = metricsFor(n);
        const s = screenOf(n, k);
        const rr = Math.hypot((e.clientX - s.x) / k, (e.clientY - s.y) / k);
        if (rr >= m.hitIn && rr <= m.hitOut) return { kind: 'ring', node: n };
      }
    }
    return { kind: 'pan' };
  }

  // 鼠标方向换算成从正上方顺时针的度数 [0, 360)
  function ringDeg(e, n) {
    const k = cam.scale;
    const s = screenOf(n, k);
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.hypot(dx, dy) < 16 * k) return null;
    return (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360;
  }

  function ringAngle(e, n) {
    const k = cam.scale;
    const s = screenOf(n, k);
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.hypot(dx, dy) < 16 * k) return null;
    return Math.atan2(dy, dx);
  }

  // 滑块始终落在「圆心 -> 鼠标」射线与圆环的交点上；unwrapped 记录连续角度，两端夹紧不回绕
  function dragRing(e) {
    const a = ringAngle(e, drag.node);
    if (a === null) return;
    let d = a - drag.lastAngle;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    drag.lastAngle = a;
    drag.unwrapped += d * 180 / Math.PI;
    setProfTarget(drag.node, drag.unwrapped / 3.6);
  }

  // ---------- 节点菜单 ----------
  const menuEl = document.getElementById('node-menu');
  const menuKicker = document.getElementById('menu-kicker');
  const menuTitle = document.getElementById('menu-title');
  const menuParent = document.getElementById('menu-parent');
  const menuClose = document.getElementById('menu-close');
  const litToggle = document.getElementById('lit-toggle');
  const litText = document.getElementById('lit-text');
  const swatchesEl = document.getElementById('swatches');
  const menuProf = document.getElementById('menu-prof');
  const deriveBtn = document.getElementById('derive-btn');
  const deriveSelect = document.getElementById('derive-select');
  const enterBtn = document.getElementById('enter-btn');
  const packBtn = document.getElementById('pack-btn');
  const packSelectBtn = document.getElementById('pack-select');
  const packCountEl = document.getElementById('pack-count');
  const actionBtn = document.getElementById('action-btn');
  const actionCountEl = document.getElementById('action-count');
  const embedBtn = document.getElementById('embed-btn');

  let menuOpen = false;
  let menuNode = null;
  let menuSide = 'right';
  let menuRect = null;
  let menuW = 304;
  let menuH = 260;
  let lastProfShown = -1;

  COLORS.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.setProperty('--c', c);
    b.setAttribute('aria-label', '选择颜色 ' + c);
    b.addEventListener('click', () => {
      if (!menuNode) return;
      menuNode.color = c;
      updateMenu();
      scheduleSave();
    });
    swatchesEl.appendChild(b);
  });

  function nodeColors(n) {
    const base = n.color;
    const enough = n.enough;
    return {
      col: enough ? base : mixHex(base, '#4c5261', 0.62),
      light: enough ? mixHex(base, '#ffffff', 0.55) : mixHex(base, '#aeb4c2', 0.55),
    };
  }

  function updateMenu() {
    if (!menuNode) return;
    const [r, g, b] = hexToRgb(menuNode.color);
    menuEl.style.setProperty('--accent', menuNode.color);
    menuEl.style.setProperty('--ar', r);
    menuEl.style.setProperty('--ag', g);
    menuEl.style.setProperty('--ab', b);
    const idx = String(layer.nodes.indexOf(menuNode) + 1).padStart(2, '0');
    const depthTag = layer.depth > 0 ? `L${layer.depth} · ` : '';
    menuKicker.textContent = `${depthTag}SKILL NODE // ${idx}`;
    menuTitle.textContent = menuNode.name;
    if (menuNode.parents.length > 1) {
      menuParent.textContent = '融合自 ' + menuNode.parents.map((p) => `「${p.name}」`).join(' ');
    } else if (menuNode.parents.length === 1 && layer.set.has(menuNode.parents[0])) {
      menuParent.textContent = `源自「${menuNode.parents[0].name}」`;
    } else {
      menuParent.textContent = layer.depth > 0
        ? (layer.isPackLayer && isAnchor(menuNode) ? '包裹基底' : '内部子项')
        : '';
    }
    litToggle.classList.toggle('on', menuNode.enough);
    litText.textContent = menuNode.enough ? '已点亮' : '未点亮';
    const sw = swatchesEl.children;
    for (let i = 0; i < sw.length; i++) sw[i].classList.toggle('active', COLORS[i] === menuNode.color);
    const pct = Math.round(menuNode.shownProf);
    menuProf.textContent = `熟练度 ${pct}%`;
    lastProfShown = pct;
    deriveBtn.disabled = !menuNode.enough;
    deriveBtn.title = menuNode.enough ? '' : '点亮后才能推演新的节点';
    deriveSelect.disabled = !menuNode.enough;
    const anchorLocked = layer.depth > 0 && isAnchor(menuNode) && !layer.isPackLayer;
    enterBtn.disabled = anchorLocked;
    enterBtn.title = anchorLocked ? '当前已在它的内部' : '进入内部（也可以双击节点）';
    const packN = collectSubtree(menuNode).length;
    packBtn.disabled = packN <= 1;
    packBtn.title = packN <= 1 ? '没有可打包的分支' : `打包「${menuNode.name}」及其 ${packN - 1} 个分支节点`;
    packCountEl.textContent = packN > 1 ? String(packN) : '';
    packSelectBtn.disabled = packN <= 1;
    packSelectBtn.title = packN <= 1 ? '没有可打包的分支' : '自选部分分叉进行打包';
    const rootLocked = isAnchor(menuNode);
    deleteBtn.disabled = rootLocked;
    deleteBtn.title = rootLocked ? '根基节点不可删除' : `删除「${menuNode.name}」及其后续分支`;
    const actN = (menuNode.actions || []).length;
    actionCountEl.textContent = actN ? String(actN) : '';
    actionBtn.title = actN ? `这个节点有 ${actN} 个动作` : '给这个节点添加指令、链接或脚本';
    embedBtn.title = '把技能树库里的整棵技能树嵌入成这个节点下面的子节点';
  }

  function measureMenu() {
    menuW = menuEl.offsetWidth || 304;
    menuH = menuEl.offsetHeight || 260;
  }

  function positionMenu() {
    if (!menuNode) return;
    const k = cam.scale;
    const m = metricsFor(menuNode);
    const ns = screenOf(menuNode, k);
    const gap = (m.hitOut + 26) * k + 14;
    let x = ns.x + gap;
    let side = 'right';
    if (x + menuW > W - 12) {
      x = ns.x - gap - menuW;
      side = 'left';
      if (x < 12) {
        x = ns.x + gap;
        side = 'right';
      }
    }
    x = clamp(x, 12, Math.max(12, W - menuW - 12));
    const y = clamp(ns.y - menuH / 2, 12, Math.max(12, H - menuH - 12));
    menuEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    menuSide = side;
    menuEl.classList.toggle('side-left', side === 'left');
    menuRect = { x, y, w: menuW, h: menuH };
  }

  function openMenu(n) {
    menuNode = n;
    menuOpen = true;
    measureMenu();
    updateMenu();
    positionMenu();
    menuEl.classList.add('open');
    menuEl.setAttribute('aria-hidden', 'false');
  }

  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    menuNode = null;
    menuEl.classList.remove('open');
    menuEl.setAttribute('aria-hidden', 'true');
  }

  menuClose.addEventListener('click', closeMenu);
  litToggle.addEventListener('click', () => {
    if (!menuNode) return;
    menuNode.enough = !menuNode.enough;
    if (menuNode.enough) menuNode.litPulseAt = nowMs();
    updateMenu();
    scheduleSave();
  });

  // ---------- 推演 / 合并弹窗 ----------
  const deriveModal = document.getElementById('derive-modal');
  const deriveCard = document.getElementById('derive-card');
  const deriveKicker = deriveModal.querySelector('.menu-kicker');
  const deriveTitle = document.getElementById('derive-title');
  const deriveFrom = document.getElementById('derive-from');
  const deriveName = document.getElementById('derive-name');
  const deriveSwatches = document.getElementById('derive-swatches');
  const deriveClose = document.getElementById('derive-close');
  const deriveCancel = document.getElementById('derive-cancel');
  const deriveConfirm = document.getElementById('derive-confirm');
  const deriveField = document.getElementById('derive-field');
  const deriveColorRow = document.getElementById('derive-color-row');
  const deleteBox = document.getElementById('delete-box');
  const deleteSummary = document.getElementById('delete-summary');
  const deleteToggle = document.getElementById('delete-toggle');
  const deleteToggleText = document.getElementById('delete-toggle-text');
  const deleteList = document.getElementById('delete-list');
  const deleteBtn = document.getElementById('delete-btn');
  const deriveSwatchBtns = [];
  let deriveOpen = false;
  let deriveMode = 'derive';
  let deriveParents = null;
  let deriveColor = COLORS[1];
  let packBase = null;
  let packSubtree = null;
  let deleteTarget = null;
  let deletePlanCache = null;

  function resetModalExtras() {
    deriveConfirm.classList.remove('danger');
    deriveField.hidden = false;
    deriveColorRow.hidden = false;
    deleteBox.hidden = true;
    deleteBox.classList.remove('open');
    deleteList.textContent = '';
    deleteTarget = null;
    deletePlanCache = null;
  }

  function setDeriveColor(c) {
    deriveColor = c;
    const [r, g, b] = hexToRgb(c);
    deriveCard.style.setProperty('--accent', c);
    deriveCard.style.setProperty('--ar', r);
    deriveCard.style.setProperty('--ag', g);
    deriveCard.style.setProperty('--ab', b);
    deriveSwatchBtns.forEach((btn, i) => btn.classList.toggle('active', COLORS[i] === c));
  }

  COLORS.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.setProperty('--c', c);
    b.setAttribute('aria-label', '选择颜色 ' + c);
    b.addEventListener('click', () => setDeriveColor(c));
    deriveSwatches.appendChild(b);
    deriveSwatchBtns.push(b);
  });

  function syncDeriveInput() {
    deriveConfirm.disabled = !deriveName.value.trim();
  }

  function openDerive(parents) {
    resetModalExtras();
    deriveMode = parents.length > 1 ? 'merge' : 'derive';
    packBase = null;
    packSubtree = null;
    deriveParents = parents;
    const isMerge = parents.length > 1;
    deriveKicker.textContent = isMerge ? 'SYNTHESIS // MERGE NODE' : 'PROJECTION // NEW NODE';
    deriveTitle.textContent = isMerge ? '合并推演' : '推演新节点';
    deriveFrom.textContent = isMerge
      ? '融合 ' + parents.map((p) => `「${p.name}」`).join(' + ')
      : `从「${parents[0].name}」向前推演`;
    deriveConfirm.textContent = isMerge ? '启动融合' : '启动推演';
    deriveName.value = '';
    syncDeriveInput();
    setDeriveColor(COLORS[1]);
    closeMenu();
    deriveOpen = true;
    deriveModal.classList.add('open');
    deriveModal.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      if (deriveOpen) deriveName.focus();
    }, 90);
  }

  function openPackModal(base, subset) {
    const subtree = subset && subset.length ? [base, ...subset.filter((n) => n !== base)] : collectSubtree(base);
    if (subtree.length <= 1) return;
    resetModalExtras();
    deriveMode = 'pack';
    packBase = base;
    packSubtree = subtree;
    deriveParents = null;
    deriveKicker.textContent = 'COMPRESS // PACK NODE';
    deriveTitle.textContent = '打包分支';
    deriveFrom.textContent = `将「${base.name}」及 ${subtree.length - 1} 个分支节点压缩为一个包裹`;
    deriveConfirm.textContent = '执行打包';
    deriveName.value = base.name;
    syncDeriveInput();
    setDeriveColor(base.color);
    closeMenu();
    deriveOpen = true;
    deriveModal.classList.add('open');
    deriveModal.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      if (deriveOpen) {
        deriveName.focus();
        deriveName.select();
      }
    }, 90);
  }

  function closeDerive() {
    if (!deriveOpen) return;
    deriveOpen = false;
    deriveMode = 'derive';
    deriveParents = null;
    packBase = null;
    packSubtree = null;
    resetModalExtras();
    deriveModal.classList.remove('open');
    deriveModal.setAttribute('aria-hidden', 'true');
  }

  // ---------- 摆放 ----------
  function isBigLayer() {
    if (layer.isPackLayer) return layer.nodes.some((n) => n.sizeKind === 'skill');
    return layer.depth === 0;
  }

  function isClearAt(x, y) {
    if (isBigLayer()) {
      for (const n of layer.nodes) if (Math.hypot(n.x - x, n.y - y) < BIG_CLEAR) return false;
      return true;
    }
    for (const n of layer.nodes) {
      const m = metricsFor(n);
      const need = m.big ? 185 : SUB_CLEAR;
      if (Math.hypot(n.x - x, n.y - y) < need) return false;
    }
    return true;
  }

  function findSpotAround(ox, oy, radii, angles) {
    for (const r of radii) {
      for (const off of angles) {
        const a = (-90 + off) * Math.PI / 180;
        const x = ox + Math.cos(a) * r;
        const y = oy + Math.sin(a) * r;
        if (isClearAt(x, y)) return { x, y };
      }
    }
    return { x: ox, y: oy - (isBigLayer() ? 520 : 300) };
  }

  function findSpot(parent) {
    if (isBigLayer()) return findSpotAround(parent.x, parent.y, BIG_SPAWN_RADII, BIG_SPAWN_ANGLES);
    return findSpotAround(parent.x, parent.y, SUB_SPAWN_RADII, SUB_SPAWN_ANGLES);
  }

  function findMergeSpot(parents) {
    let ox = 0, oy = 0;
    for (const p of parents) { ox += p.x; oy += p.y; }
    ox /= parents.length; oy /= parents.length;
    if (isBigLayer()) return findSpotAround(ox, oy, [330, 400, 470], BIG_SPAWN_ANGLES);
    return findSpotAround(ox, oy, [210, 260, 310], SUB_SPAWN_ANGLES);
  }

  function panToShow(n) {
    const s = camT.scale;
    const m = 170;
    const sx = n.x * s + camT.x;
    const sy = n.y * s + camT.y;
    if (sx < m) camT.x += m - sx;
    else if (sx > W - m) camT.x -= sx - (W - m);
    if (sy < m) camT.y += m - sy;
    else if (sy > H - m) camT.y -= sy - (H - m);
    clampCam(camT);
  }

  function addToLayer(n) {
    layer.nodes.push(n);
    layer.set.add(n);
    updateWorldBounds();
    panToShow(n);
    if (layerStack.length > 1) renderLayerBar();
    scheduleSave();
    return n;
  }

  function createNode(parent, name, color) {
    const spot = findSpot(parent);
    const n = makeNode({
      name,
      x: spot.x,
      y: spot.y,
      color,
      parents: [parent],
      sizeKind: isBigLayer() ? 'skill' : 'sub',
    });
    return addToLayer(n);
  }

  function createMergedNode(parents, name, color) {
    const spot = findMergeSpot(parents);
    const n = makeNode({
      name,
      x: spot.x,
      y: spot.y,
      color,
      parents: parents.slice(),
      sizeKind: isBigLayer() ? 'skill' : 'sub',
    });
    return addToLayer(n);
  }

  // ---------- 打包 ----------
  function collectSubtree(base) {
    const set = new Set([base]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of layer.nodes) {
        if (set.has(n)) continue;
        if (n.parents.some((p) => set.has(p))) {
          set.add(n);
          grew = true;
        }
      }
    }
    return [base, ...layer.nodes.filter((n) => n !== base && set.has(n))];
  }

  function createPackNode(base, name, color, subset) {
    let subtree;
    if (subset && subset.length) {
      const subSet = new Set(subset);
      subSet.add(base);
      subtree = [base, ...layer.nodes.filter((n) => n !== base && subSet.has(n))];
    } else {
      subtree = collectSubtree(base);
    }
    if (subtree.length <= 1) return null;
    const set = new Set(subtree);
    const extParents = [];
    for (const n of subtree) {
      for (const p of n.parents) {
        if (!set.has(p) && !extParents.includes(p)) extParents.push(p);
      }
    }
    const t = nowMs();
    const packLayer = {
      id: nextLayerId++,
      depth: layer.depth + 1,
      parentLayer: layer,
      anchor: base,
      crumbName: name,
      isPackLayer: true,
      nodes: subtree,
      set,
      redirects: [],
      owner: null,
      enterAt: t,
      merge: { active: false, selected: new Set() },
      cam: null,
      camT: null,
      camLog: 0,
    };
    const packNode = {
      id: nextId++,
      isPack: true,
      name,
      x: base.x,
      y: base.y,
      color,
      parents: extParents,
      sizeKind: base.sizeKind,
      prof: 0,
      shownProf: 0,
      enough: true,
      packLayer,
      bornAt: t,
      edgeAt: t,
      surgeAt: -1e9,
      litPulseAt: t,
      fullAt: -1e9,
    };
    packLayer.owner = packNode;
    allLayers.push(packLayer);
    const nextNodes = [];
    for (const n of layer.nodes) {
      if (n === base) nextNodes.push(packNode);
      else if (!set.has(n)) nextNodes.push(n);
    }
    layer.nodes = nextNodes;
    for (const n of subtree) layer.set.delete(n);
    layer.set.add(packNode);
    // 部分打包：留在外面的子节点，把来自包裹内节点的前置改接到包裹节点
    for (const u of layer.nodes) {
      if (u === packNode || !u.parents.length) continue;
      if (u.parents.some((p) => set.has(p))) {
        packLayer.redirects.push({ node: u, originalParents: u.parents.slice() });
        const nextP = [];
        for (const p of u.parents) {
          const np = set.has(p) ? packNode : p;
          if (!nextP.includes(np)) nextP.push(np);
        }
        u.parents = nextP;
        u.edgeAt = t;
      }
    }
    updateWorldBounds();
    if (layerStack.length > 1) renderLayerBar();
    scheduleSave();
    return packNode;
  }

  // ---------- 删除节点 / 包裹 ----------
  function collectDeletePlan(startNode, startLayer) {
    const nodes = new Set();
    const layers = new Set();
    const ops = [{ node: startNode, layer: startLayer }];
    while (ops.length) {
      const { node, layer: L } = ops.pop();
      if (nodes.has(node)) continue;
      const stack = [node];
      while (stack.length) {
        const cur = stack.pop();
        if (nodes.has(cur)) continue;
        nodes.add(cur);
        for (const other of L.nodes) {
          if (!nodes.has(other) && other.parents.includes(cur)) stack.push(other);
        }
        const sl = subLayers.get(cur);
        if (sl && !layers.has(sl)) {
          layers.add(sl);
          for (const n of sl.nodes) ops.push({ node: n, layer: sl });
        }
        if (cur.isPack && cur.packLayer && !layers.has(cur.packLayer)) {
          layers.add(cur.packLayer);
          for (const n of cur.packLayer.nodes) ops.push({ node: n, layer: cur.packLayer });
        }
      }
    }
    return { nodes, layers };
  }

  function openDeleteModal(node, targetLayer) {
    if (!node || !targetLayer || node === targetLayer.nodes[0]) return;
    const plan = collectDeletePlan(node, targetLayer);
    const entries = [];
    const seen = new Set();
    const addEntries = (L, infoFor) => {
      for (const n of L.nodes) {
        if (!plan.nodes.has(n) || seen.has(n)) continue;
        seen.add(n);
        const info = infoFor(n);
        entries.push({ name: n.name, tag: info.tag, cls: info.cls || '' });
      }
    };
    addEntries(targetLayer, (n) => (n === node
      ? { tag: n.isTreePack ? '嵌套树节点' : n.isPack ? '包裹节点' : '本节点', cls: ' tag-self' }
      : { tag: '后续分支' }));
    for (const L of plan.layers) {
      addEntries(L, () => ({ tag: L.isPackLayer ? '包裹内部' : '内部子项', cls: ' tag-inner' }));
    }
    const layerCount = targetLayer.nodes.filter((n) => plan.nodes.has(n)).length;
    const innerCount = entries.length - layerCount;

    resetModalExtras();
    deriveMode = 'delete';
    deleteTarget = { node, layer: targetLayer };
    deletePlanCache = plan;
    deriveKicker.textContent = node.isTreePack ? 'DANGER // DELETE WORLD' : node.isPack ? 'DANGER // DELETE PACKAGE' : 'DANGER // DELETE NODE';
    deriveTitle.textContent = node.isTreePack ? '删除嵌套树' : node.isPack ? '删除包裹' : '删除节点';
    deriveFrom.textContent = node.isTreePack
      ? `删除嵌套技能树「${node.name}」，其内部结构与之后的分支会一起移除`
      : node.isPack
        ? `删除包裹「${node.name}」，其内部结构与之后的分支会一起移除`
        : `删除「${node.name}」及其之后的整棵树`;
    deleteSummary.textContent = `共涉及 ${entries.length} 个节点：当前层 ${layerCount} 个`
      + (innerCount > 0 ? `，内部/包裹 ${innerCount} 个` : '')
      + '。此操作不可恢复。';
    deleteList.textContent = '';
    for (const e of entries) {
      const row = document.createElement('div');
      row.className = 'delete-item';
      const nameEl = document.createElement('span');
      nameEl.className = 'delete-item-name';
      nameEl.textContent = e.name;
      const tagEl = document.createElement('span');
      tagEl.className = 'delete-tag' + e.cls;
      tagEl.textContent = e.tag;
      row.appendChild(nameEl);
      row.appendChild(tagEl);
      deleteList.appendChild(row);
    }
    deriveConfirm.textContent = '确认删除';
    deriveConfirm.disabled = false;
    deriveConfirm.classList.add('danger');
    deriveField.hidden = true;
    deriveColorRow.hidden = true;
    deleteBox.hidden = false;
    deleteToggleText.textContent = `查看影响详情（${entries.length}）`;
    closeMenu();
    deriveOpen = true;
    deriveModal.classList.add('open');
    deriveModal.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      if (deriveOpen) deriveConfirm.focus();
    }, 90);
  }

  function deleteNodeSubtree(node, targetLayer, snapshot) {
    if (!node || !targetLayer || node === targetLayer.nodes[0]) return;
    const plan = collectDeletePlan(node, targetLayer);
    endLayerInteraction();

    // 被删节点若出现在其它包裹层的外部改接记录里，剔除或回退到包裹基底
    for (const L of allLayers) {
      if (!L.redirects || !L.redirects.length) continue;
      for (const r of L.redirects) {
        const orig = r.originalParents.filter((p) => !plan.nodes.has(p));
        if (!orig.length) {
          const fallback = L.anchor && !plan.nodes.has(L.anchor) ? L.anchor : null;
          if (fallback) orig.push(fallback);
        }
        r.originalParents = orig;
      }
    }

    targetLayer.nodes = targetLayer.nodes.filter((n) => !plan.nodes.has(n));
    for (const n of plan.nodes) targetLayer.set.delete(n);

    for (const [k, L] of subLayers) {
      if (plan.layers.has(L) || plan.nodes.has(k)) subLayers.delete(k);
    }
    allLayers = allLayers.filter((L) => !plan.layers.has(L));

    // 若被删的是当前所在的包裹层（删除包裹），退回上一层并恢复其镜头
    if (plan.layers.has(layer)) {
      const targetIdx = layerStack.indexOf(targetLayer);
      if (targetIdx >= 0) {
        while (layerStack.length > targetIdx + 1) {
          const cur = layerStack.pop();
          cur.cam = null;
          cur.camT = null;
        }
        layer = targetLayer;
        if (!layer.cam) layer.cam = { scale: 1, x: W / 2, y: H / 2 };
        if (!layer.camT) layer.camT = { scale: 1, x: W / 2, y: H / 2 };
        cam = layer.cam;
        camT = layer.camT;
        camLog = Number.isFinite(layer.camLog) ? layer.camLog : Math.log2(cam.scale);
        clampCam(camT);
        clampCam(cam);
      }
    }

    updateWorldBounds();
    renderLayerBar();
    scheduleSave();
    if (snapshot) {
      const count = plan.nodes.size;
      const label = count > 1
        ? `已删除「${node.name}」及 ${count - 1} 个关联节点`
        : `已删除「${node.name}」`;
      pushUndoEntry({ snapshot, label });
    }
  }

  function submitDerive() {
    if (!deriveOpen) return;
    if (deriveMode === 'delete') {
      const target = deleteTarget;
      const snapshot = serializeState();
      closeDerive();
      if (target) deleteNodeSubtree(target.node, target.layer, snapshot);
      return;
    }
    const name = deriveName.value.trim();
    if (!name) return;
    const color = deriveColor;
    if (deriveMode === 'pack') {
      const base = packBase;
      const subset = packSubtree;
      closeDerive();
      if (base) createPackNode(base, name, color, subset);
      return;
    }
    if (!deriveParents) return;
    const parents = deriveParents;
    closeDerive();
    if (parents.length > 1) createMergedNode(parents, name, color);
    else createNode(parents[0], name, color);
  }

  deriveBtn.addEventListener('click', () => {
    if (!menuNode || !menuNode.enough) return;
    openDerive([menuNode]);
  });
  packBtn.addEventListener('click', () => {
    if (!menuNode || menuNode.isPack) return;
    const subtree = collectSubtree(menuNode);
    if (subtree.length <= 1) return;
    openPackModal(menuNode);
  });

  // ---------- 自选分叉打包模式 ----------
  const packBar = document.getElementById('pack-bar');
  const packSelCount = document.getElementById('pack-sel-count');
  const packCancelBtn = document.getElementById('pack-cancel');
  const packGoBtn = document.getElementById('pack-go');

  const packSel = { active: false, base: null, candidates: [], set: new Set(), children: new Map() };

  function updatePackBar() {
    packSelCount.textContent = `已选 ${packSel.set.size} 个`;
    packGoBtn.disabled = packSel.set.size < 2;
    packBar.classList.toggle('show', packSel.active);
    packBar.setAttribute('aria-hidden', packSel.active ? 'false' : 'true');
  }

  function packDescendants(n) {
    const out = [];
    const stack = [...(packSel.children.get(n) || [])];
    while (stack.length) {
      const cur = stack.pop();
      out.push(cur);
      for (const c of packSel.children.get(cur) || []) stack.push(c);
    }
    return out;
  }

  function packAncestors(n) {
    const out = [];
    const seen = new Set();
    const stack = n.parents.filter((p) => packSel.candidates.includes(p));
    while (stack.length) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      out.push(cur);
      for (const p of cur.parents) {
        if (packSel.candidates.includes(p) && !seen.has(p)) stack.push(p);
      }
    }
    return out;
  }

  function startPackSelect(base) {
    const candidates = collectSubtree(base);
    if (candidates.length <= 1) return;
    closeMenu();
    if (layer.merge.active) cancelMerge();
    packSel.active = true;
    packSel.base = base;
    packSel.candidates = candidates;
    packSel.set = new Set(candidates);
    packSel.children = new Map();
    for (const n of candidates) packSel.children.set(n, []);
    for (const n of candidates) {
      for (const p of n.parents) {
        if (packSel.children.has(p)) packSel.children.get(p).push(n);
      }
    }
    updatePackBar();
  }

  function cancelPackSel() {
    if (!packSel.active) return;
    packSel.active = false;
    packSel.base = null;
    packSel.candidates = [];
    packSel.set = new Set();
    packSel.children = new Map();
    updatePackBar();
  }

  function togglePackNode(n) {
    if (!packSel.active) return;
    if (!packSel.candidates.includes(n)) return;
    if (n === packSel.base) return;
    if (packSel.set.has(n)) {
      packSel.set.delete(n);
      for (const d of packDescendants(n)) packSel.set.delete(d);
    } else {
      packSel.set.add(n);
      for (const d of packDescendants(n)) packSel.set.add(d);
      for (const a of packAncestors(n)) packSel.set.add(a);
    }
    updatePackBar();
  }

  packCancelBtn.addEventListener('click', cancelPackSel);
  packGoBtn.addEventListener('click', () => {
    if (!packSel.active || packSel.set.size < 2) return;
    const base = packSel.base;
    const subset = packSel.candidates.filter((n) => packSel.set.has(n));
    cancelPackSel();
    openPackModal(base, subset);
  });

  packSelectBtn.addEventListener('click', () => {
    if (!menuNode || menuNode.isPack) return;
    startPackSelect(menuNode);
  });

  deleteBtn.addEventListener('click', () => {
    if (!menuNode || isAnchor(menuNode)) return;
    openDeleteModal(menuNode, layer);
  });
  deleteToggle.addEventListener('click', () => {
    const open = deleteBox.classList.toggle('open');
    deleteToggleText.textContent = open ? '收起影响详情' : `查看影响详情（${deleteList.children.length}）`;
  });
  deriveName.addEventListener('input', syncDeriveInput);
  deriveName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitDerive();
    }
  });
  deriveConfirm.addEventListener('click', submitDerive);
  deriveCancel.addEventListener('click', closeDerive);
  deriveClose.addEventListener('click', closeDerive);
  deriveModal.addEventListener('pointerdown', (e) => {
    if (e.target === deriveModal) closeDerive();
  });

  // ---------- 提示条 & 撤销删除 ----------
  const appToastEl = document.getElementById('app-toast');
  const undoToastEl = document.getElementById('undo-toast');
  const undoToastText = document.getElementById('undo-toast-text');
  const undoBtn = document.getElementById('undo-btn');
  const undoCloseBtn = document.getElementById('undo-close');
  const undoStack = [];
  let appToastTimer = 0;
  let undoToastTimer = 0;

  function showAppToast(msg, isError = false) {
    appToastEl.textContent = msg;
    appToastEl.classList.toggle('error', !!isError);
    appToastEl.classList.add('show');
    appToastEl.setAttribute('aria-hidden', 'false');
    if (appToastTimer) clearTimeout(appToastTimer);
    appToastTimer = setTimeout(() => {
      appToastTimer = 0;
      appToastEl.classList.remove('show');
      appToastEl.setAttribute('aria-hidden', 'true');
    }, isError ? 4200 : 2600);
  }

  function hideUndoToast() {
    if (undoToastTimer) {
      clearTimeout(undoToastTimer);
      undoToastTimer = 0;
    }
    undoToastEl.classList.remove('show');
    undoToastEl.setAttribute('aria-hidden', 'true');
  }

  function showUndoToast(label) {
    undoToastText.textContent = label;
    undoToastEl.classList.add('show');
    undoToastEl.setAttribute('aria-hidden', 'false');
    if (undoToastTimer) clearTimeout(undoToastTimer);
    undoToastTimer = setTimeout(hideUndoToast, 12000);
  }

  function pushUndoEntry(entry) {
    undoStack.push(entry);
    if (undoStack.length > 20) undoStack.shift();
    showUndoToast(entry.label);
  }

  function restoreSnapshot(snap) {
    endLayerInteraction();
    const ok = applySavedState(snap);
    if (!ok) return false;
    updateWorldBounds();
    camT.scale = clamp(camT.scale, minZoom(), ZOOM_MAX);
    clampCam(camT);
    clampCam(cam);
    renderLayerBar();
    updateMergeBar();
    updatePackBar();
    scheduleSave(300);
    return true;
  }

  function undoLastDelete() {
    if (!undoStack.length) {
      showAppToast('没有可撤销的删除');
      return;
    }
    const entry = undoStack.pop();
    if (restoreSnapshot(entry.snapshot)) {
      hideUndoToast();
      showAppToast('已撤销：' + entry.label.replace(/^已删除/, '恢复'));
    } else {
      undoStack.push(entry);
      showAppToast('撤销失败', true);
    }
  }
  undoBtn.addEventListener('click', undoLastDelete);
  undoCloseBtn.addEventListener('click', hideUndoToast);

  // ---------- 节点动作（指令 / 链接 / 脚本） ----------
  const actionModal = document.getElementById('action-modal');
  const actionKicker = document.getElementById('action-kicker');
  const actionTitle = document.getElementById('action-title');
  const actionFrom = document.getElementById('action-from');
  const actionCloseBtn = document.getElementById('action-close');
  const actionListEl = document.getElementById('action-list');
  const actionEmptyEl = document.getElementById('action-empty');
  const actionAddBtn = document.getElementById('action-add-btn');
  const actionEditor = document.getElementById('action-editor');
  const actionLabelInput = document.getElementById('action-label');
  const actionTypesEl = document.getElementById('action-types');
  const actionBodyInput = document.getElementById('action-body');
  const actionBodyLabel = document.getElementById('action-body-label');
  const actionHint = document.getElementById('action-hint');
  const actionEditCancel = document.getElementById('action-edit-cancel');
  const actionSaveBtn = document.getElementById('action-save');
  const actionTypeBtns = [...actionTypesEl.querySelectorAll('.action-type')];
  const ACTION_TYPE_LABEL = { command: '指令', link: '链接', script: '脚本' };
  let actionOpen = false;
  let actionNode = null;
  let actionEditing = -1;
  let actionType = 'command';

  function newActionId() {
    return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function normalizeUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) {
      if (/^[\w.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(s) || /^localhost(:\d+)?(\/.*)?$/i.test(s)) s = 'https://' + s;
      else return null;
    }
    try {
      const u = new URL(s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.href;
    } catch (err) {
      return null;
    }
  }

  function openExternalLink(raw) {
    const url = normalizeUrl(raw);
    if (!url) throw new Error('链接格式无效');
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function resolveColorArg(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
    const names = {
      '灰': COLORS[0], '白': COLORS[1], '蓝': COLORS[2], '紫': COLORS[3], '金': COLORS[4], '红': COLORS[5],
      gray: COLORS[0], white: COLORS[1], blue: COLORS[2], purple: COLORS[3], gold: COLORS[4], red: COLORS[5],
    };
    if (names[s]) return names[s];
    const k = s.toLowerCase();
    if (names[k]) return names[k];
    const n = Number(s);
    if (Number.isInteger(n) && n >= 1 && n <= COLORS.length) return COLORS[n - 1];
    return null;
  }

  function setNodeLit(node, v) {
    node.enough = !!v;
    if (node.enough) node.litPulseAt = nowMs();
    if (menuOpen && menuNode === node) updateMenu();
    scheduleSave();
  }

  function setNodeColor(node, raw) {
    const c = resolveColorArg(raw);
    if (!c) throw new Error('无效颜色：' + raw);
    node.color = c;
    if (menuOpen && menuNode === node) updateMenu();
    scheduleSave();
  }

  function doActionEnter(node) {
    closeActionModal();
    if (layer.depth > 0 && isAnchor(node) && !layer.isPackLayer) throw new Error('当前已在它的内部');
    pushLayer(node);
  }

  function doActionDerive(node, rawName) {
    const name = String(rawName || '').trim().slice(0, 12);
    if (!name) throw new Error('derive 需要名称');
    closeActionModal();
    createNode(node, name, node.color);
    showAppToast(`已推演「${name}」`);
  }

  function runCommandString(node, raw) {
    const parts = String(raw || '').split(/[;\n；]+/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) throw new Error('指令为空');
    for (const part of parts) {
      const sp = part.search(/\s/);
      const cmd = (sp < 0 ? part : part.slice(0, sp)).toLowerCase();
      const arg = sp < 0 ? '' : part.slice(sp + 1).trim();
      if (cmd === 'lit') setNodeLit(node, true);
      else if (cmd === 'unlit') setNodeLit(node, false);
      else if (cmd === 'toggle') setNodeLit(node, !node.enough);
      else if (cmd === 'prof') {
        const v = Number(arg);
        if (!Number.isFinite(v)) throw new Error('prof 需要一个数字');
        setProfTarget(node, v);
        if (menuOpen && menuNode === node) updateMenu();
        scheduleSave();
      } else if (cmd === 'color') setNodeColor(node, arg);
      else if (cmd === 'open') openExternalLink(arg);
      else if (cmd === 'enter') doActionEnter(node);
      else if (cmd === 'derive') doActionDerive(node, arg);
      else if (cmd === 'toast' || cmd === 'say') showAppToast(arg || '……');
      else throw new Error('未知指令：' + cmd);
    }
  }

  function runScriptOnNode(node, code) {
    const api = {
      node,
      setLit: (v) => setNodeLit(node, v),
      setProf: (p) => {
        const v = Number(p);
        if (!Number.isFinite(v)) throw new Error('setProf 需要数字');
        setProfTarget(node, v);
        scheduleSave();
      },
      setColor: (c) => setNodeColor(node, c),
      rename: (name) => {
        const s = String(name || '').trim();
        if (!s) throw new Error('名称不能为空');
        node.name = s.slice(0, 12);
        scheduleSave();
      },
      toast: (msg) => showAppToast(String(msg)),
      log: (...args) => showAppToast(args.map(String).join(' ')),
      open: (url) => openExternalLink(url),
      save: () => scheduleSave(),
      enter: () => doActionEnter(node),
      derive: (name) => doActionDerive(node, name),
    };
    const fn = new Function('api', '"use strict";\n' + code);
    const res = fn(api);
    if (res !== undefined && res !== null) showAppToast(String(res));
  }

  function executeAction(node, action) {
    if (!node || !action) return;
    try {
      if (action.type === 'link') {
        openExternalLink(action.body);
        showAppToast(`已打开链接：${action.label}`);
      } else if (action.type === 'script') {
        runScriptOnNode(node, action.body);
      } else {
        runCommandString(node, action.body);
      }
    } catch (err) {
      showAppToast('执行失败：' + (err && err.message ? err.message : String(err)), true);
    }
  }

  function renderActionList() {
    const list = (actionNode && actionNode.actions) || [];
    actionKicker.textContent = `NODE ACTIONS // ${list.length} 项`;
    actionListEl.textContent = '';
    actionEmptyEl.hidden = list.length > 0;
    list.forEach((a, i) => {
      const row = document.createElement('div');
      row.className = 'action-row';
      const info = document.createElement('div');
      info.className = 'action-info';
      const nameLine = document.createElement('div');
      nameLine.className = 'action-name-line';
      const nameEl = document.createElement('span');
      nameEl.className = 'action-name';
      nameEl.textContent = a.label;
      const tagEl = document.createElement('span');
      tagEl.className = 'action-tag t-' + a.type;
      tagEl.textContent = ACTION_TYPE_LABEL[a.type] || '指令';
      nameLine.append(nameEl, tagEl);
      const prev = document.createElement('div');
      prev.className = 'action-preview';
      prev.textContent = String(a.body || '').replace(/\s+/g, ' ');
      info.append(nameLine, prev);
      const btns = document.createElement('div');
      btns.className = 'action-row-btns';
      const runB = document.createElement('button');
      runB.type = 'button';
      runB.className = 'action-run';
      runB.textContent = '执行';
      runB.addEventListener('click', () => executeAction(actionNode, a));
      const editB = document.createElement('button');
      editB.type = 'button';
      editB.className = 'action-edit';
      editB.textContent = '编辑';
      editB.addEventListener('click', () => openActionEditor(i));
      const delB = document.createElement('button');
      delB.type = 'button';
      delB.className = 'action-del';
      delB.textContent = '删除';
      delB.addEventListener('click', () => {
        if (!actionNode) return;
        actionNode.actions.splice(i, 1);
        if (actionEditing === i) closeActionEditor();
        renderActionList();
        scheduleSave();
      });
      btns.append(runB, editB, delB);
      row.append(info, btns);
      actionListEl.appendChild(row);
    });
  }

  function setActionType(type) {
    actionType = type;
    actionTypeBtns.forEach((b) => b.classList.toggle('active', b.dataset.type === type));
    if (type === 'link') {
      actionBodyLabel.textContent = '链接地址';
      actionBodyInput.rows = 1;
      actionBodyInput.placeholder = 'https://example.com';
      actionHint.textContent = '执行时会在新标签页打开该链接。';
    } else if (type === 'script') {
      actionBodyLabel.textContent = '脚本内容（JavaScript）';
      actionBodyInput.rows = 4;
      actionBodyInput.placeholder = "api.setProf(80);\napi.setLit(true);\napi.toast('已执行');";
      actionHint.textContent = '点「执行」时才运行。可用 api：node、setLit(v)、setProf(p)、setColor(c)、rename(name)、toast(msg)、open(url)、enter()、derive(name)、save()。';
    } else {
      actionBodyLabel.textContent = '指令内容（用 ; 或换行分隔）';
      actionBodyInput.rows = 3;
      actionBodyInput.placeholder = 'lit; prof 80; color gold; toast 已点亮';
      actionHint.textContent = '支持：lit / unlit / toggle / prof 数值 / color 颜色(#hex、1-6 或 灰白蓝紫金红) / open 链接 / enter / derive 名称 / toast 文本。';
    }
    actionHint.classList.remove('error');
  }

  function openActionEditor(index) {
    actionEditing = index;
    actionEditor.hidden = false;
    actionHint.classList.remove('error');
    const a = index >= 0 ? actionNode.actions[index] : null;
    actionLabelInput.value = a ? a.label : '';
    actionBodyInput.value = a ? a.body : '';
    setActionType(a ? a.type : 'command');
    actionSaveBtn.textContent = a ? '保存修改' : '保存动作';
    setTimeout(() => actionLabelInput.focus(), 40);
  }

  function closeActionEditor() {
    actionEditing = -1;
    actionEditor.hidden = true;
    actionHint.classList.remove('error');
  }

  function openActionModal(node) {
    actionNode = node;
    actionOpen = true;
    closeMenu();
    actionTitle.textContent = `动作 · ${node.name}`;
    actionFrom.textContent = '作者自定义指令、脚本或链接，点「执行」运行';
    closeActionEditor();
    renderActionList();
    actionModal.classList.add('open');
    actionModal.setAttribute('aria-hidden', 'false');
  }

  function closeActionModal() {
    if (!actionOpen) return;
    actionOpen = false;
    actionNode = null;
    closeActionEditor();
    actionModal.classList.remove('open');
    actionModal.setAttribute('aria-hidden', 'true');
  }

  function saveActionFromEditor() {
    if (!actionNode) return;
    const label = actionLabelInput.value.trim() || (actionType === 'link' ? '打开链接' : actionType === 'script' ? '运行脚本' : '执行指令');
    let body = actionBodyInput.value.trim();
    if (!body) {
      actionHint.textContent = actionType === 'link' ? '请填写链接地址' : actionType === 'script' ? '请填写脚本内容' : '请填写指令内容';
      actionHint.classList.add('error');
      return;
    }
    if (actionType === 'link') {
      const fixed = normalizeUrl(body);
      if (!fixed) {
        actionHint.textContent = '链接格式无效，请填写 http(s) 地址';
        actionHint.classList.add('error');
        return;
      }
      body = fixed;
    }
    if (actionType === 'script') {
      try { new Function('api', body); }
      catch (err) {
        actionHint.textContent = '脚本语法错误：' + err.message;
        actionHint.classList.add('error');
        return;
      }
    }
    const item = { id: newActionId(), label: label.slice(0, 16), type: actionType, body };
    if (actionEditing >= 0 && actionNode.actions[actionEditing]) {
      item.id = actionNode.actions[actionEditing].id || item.id;
      actionNode.actions[actionEditing] = item;
    } else {
      actionNode.actions.push(item);
    }
    scheduleSave();
    closeActionEditor();
    renderActionList();
    showAppToast(`已保存动作「${item.label}」`);
  }

  actionBtn.addEventListener('click', () => {
    if (menuNode) openActionModal(menuNode);
  });
  actionCloseBtn.addEventListener('click', closeActionModal);
  actionModal.addEventListener('pointerdown', (e) => {
    if (e.target === actionModal) closeActionModal();
  });
  actionAddBtn.addEventListener('click', () => openActionEditor(-1));
  actionTypeBtns.forEach((b) => b.addEventListener('click', () => setActionType(b.dataset.type)));
  actionEditCancel.addEventListener('click', closeActionEditor);
  actionSaveBtn.addEventListener('click', saveActionFromEditor);

  // 导入后没有保存镜头时，按当前视图自动取景
  function fitCameraToLayer() {
    if (!layer.nodes.length) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of layer.nodes) {
      minX = Math.min(minX, n.x);
      maxX = Math.max(maxX, n.x);
      minY = Math.min(minY, n.y);
      maxY = Math.max(maxY, n.y);
    }
    const pad = 150;
    const bw = (maxX - minX) + pad * 2;
    const bh = (maxY - minY) + pad * 2;
    const s = clamp(Math.min((W - 60) / bw, (H - 140) / bh), minZoom(), Math.min(1, ZOOM_MAX));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    camT.scale = s;
    camT.x = W / 2 - cx * s;
    camT.y = H / 2 + 10 - cy * s;
    clampCam(camT);
    cam.scale = camT.scale;
    cam.x = camT.x;
    cam.y = camT.y;
    camLog = Math.log2(s);
    clampCam(cam);
  }

  // ---------- 嵌入整棵技能树（嵌套树节点） ----------
  const embedModal = document.getElementById('embed-modal');
  const embedCard = document.getElementById('embed-card');
  const embedFrom = document.getElementById('embed-from');
  const embedCloseBtn = document.getElementById('embed-close');
  const embedListEl = document.getElementById('embed-list');
  const embedEmptyEl = document.getElementById('embed-empty');
  const embedNameInput = document.getElementById('embed-name');
  const embedSwatchesEl = document.getElementById('embed-swatches');
  const embedCancelBtn = document.getElementById('embed-cancel');
  const embedConfirmBtn = document.getElementById('embed-confirm');
  const embedSwatchBtns = [];
  let embedOpen = false;
  let embedParent = null;
  let embedTrees = [];
  let embedSelectedId = null;
  let embedColor = COLORS[1];

  function setEmbedColor(c) {
    embedColor = COLORS.includes(c) ? c : COLORS[1];
    const [r, g, b] = hexToRgb(embedColor);
    embedCard.style.setProperty('--accent', embedColor);
    embedCard.style.setProperty('--ar', r);
    embedCard.style.setProperty('--ag', g);
    embedCard.style.setProperty('--ab', b);
    embedSwatchBtns.forEach((btn, i) => btn.classList.toggle('active', COLORS[i] === embedColor));
  }

  COLORS.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.setProperty('--c', c);
    b.setAttribute('aria-label', '选择颜色 ' + c);
    b.addEventListener('click', () => setEmbedColor(c));
    embedSwatchesEl.appendChild(b);
    embedSwatchBtns.push(b);
  });

  function syncEmbedConfirm() {
    embedConfirmBtn.disabled = !(embedOpen && embedSelectedId && embedNameInput.value.trim());
  }

  function renderEmbedList() {
    embedListEl.textContent = '';
    if (!embedTrees.length) {
      embedEmptyEl.hidden = false;
      embedEmptyEl.textContent = '技能树库里还没有其他技能树，先去管理页导入一份吧。';
      embedSelectedId = null;
      syncEmbedConfirm();
      return;
    }
    embedEmptyEl.hidden = true;
    for (const t of embedTrees) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'embed-item' + (embedSelectedId === t.id ? ' active' : '');
      const nameEl = document.createElement('span');
      nameEl.className = 'embed-item-name';
      nameEl.textContent = t.name;
      const metaEl = document.createElement('span');
      metaEl.className = 'embed-item-meta';
      metaEl.textContent = `${t.nodeCount} 节点 · ${t.layerCount} 层`;
      btn.append(nameEl, metaEl);
      btn.addEventListener('click', () => {
        embedSelectedId = t.id;
        embedNameInput.value = t.name.slice(0, 12);
        renderEmbedList();
        syncEmbedConfirm();
      });
      embedListEl.appendChild(btn);
    }
    syncEmbedConfirm();
  }

  async function openEmbedModal(parent) {
    embedParent = parent;
    embedOpen = true;
    embedSelectedId = null;
    embedTrees = [];
    closeMenu();
    embedFrom.textContent = `作为「${parent.name}」的子节点，嵌入一棵完整的技能树`;
    embedListEl.textContent = '';
    embedEmptyEl.hidden = true;
    embedNameInput.value = '';
    setEmbedColor(COLORS[1]);
    syncEmbedConfirm();
    embedModal.classList.add('open');
    embedModal.setAttribute('aria-hidden', 'false');
    try {
      const data = await TreeStore.getTreeList();
      const all = Array.isArray(data.trees) ? data.trees : [];
      embedTrees = all.filter((t) => t.id !== currentTreeId);
      if (embedOpen) renderEmbedList();
    } catch (err) {
      if (embedOpen) {
        embedEmptyEl.hidden = false;
        embedEmptyEl.textContent = '读取技能树库失败：' + (err && err.message ? err.message : '请确认服务在运行');
      }
    }
  }

  function closeEmbedModal() {
    if (!embedOpen) return;
    embedOpen = false;
    embedParent = null;
    embedSelectedId = null;
    embedModal.classList.remove('open');
    embedModal.setAttribute('aria-hidden', 'true');
  }

  function embedTreeSnapshot(src, parent, embedName, color) {
    if (!src || src.version !== 1 || !Array.isArray(src.nodes) || !Array.isArray(src.layers) || !src.layers.length) {
      throw new Error('技能树数据无效');
    }
    const srcTopOld = src.layers.find((L) => L && L.id === 0) || src.layers[0];
    const rootId = (srcTopOld.nodeIds || [])[0];
    const srcRootOld = src.nodes.find((n) => n && n.id === rootId) || src.nodes[0];
    const shiftX = srcRootOld ? -(+srcRootOld.x || 0) : 0;
    const shiftY = srcRootOld ? -(+srcRootOld.y || 0) : 0;
    const nodeMap = new Map();
    const t0 = nowMs() - 100000;
    for (const nd of src.nodes) {
      if (!nd || typeof nd.id !== 'number') continue;
      const prof = clamp(+nd.prof || 0, 0, 100);
      nodeMap.set(nd.id, {
        id: nextId++,
        name: String(nd.name ?? ''),
        x: (+nd.x || 0) + shiftX,
        y: (+nd.y || 0) + shiftY,
        prof,
        shownProf: prof,
        enough: !!nd.enough,
        color: COLORS.includes(nd.color) ? nd.color : COLORS[1],
        parents: [],
        actions: Array.isArray(nd.actions) ? nd.actions.filter((a) => a && a.body).map((a, i) => ({
          id: String(a.id || `a${i}`),
          label: String(a.label || '动作').slice(0, 16),
          type: ['link', 'command', 'script'].includes(a.type) ? a.type : 'command',
          body: String(a.body),
        })) : [],
        sizeKind: nd.sizeKind === 'sub' ? 'sub' : 'skill',
        isPack: !!nd.isPack,
        isTreePack: false,
        packLayer: null,
        _oldParents: Array.isArray(nd.parents) ? nd.parents : [],
        _oldPackLayerId: nd.packLayerId ?? null,
        bornAt: t0, edgeAt: t0, surgeAt: -1e9, litPulseAt: -1e9, fullAt: -1e9,
      });
    }
    for (const nd of nodeMap.values()) {
      nd.parents = nd._oldParents.map((id) => nodeMap.get(id)).filter(Boolean);
      delete nd._oldParents;
    }
    const outerLayer = layer;
    const outerDepth = layer.depth;
    const oldLayerMap = new Map();
    const pairs = [];
    for (const ld of src.layers) {
      if (!ld || typeof ld.id !== 'number') continue;
      const nodes = (ld.nodeIds || []).map((id) => nodeMap.get(id)).filter(Boolean);
      const isTop = ld === srcTopOld;
      const L = {
        id: nextLayerId++,
        depth: outerDepth + 1 + (isTop ? 0 : Math.max(1, +ld.depth || 1)),
        parentLayer: null,
        anchor: null,
        crumbName: isTop ? embedName : (ld.crumbName || null),
        isPackLayer: isTop ? true : !!ld.isPackLayer,
        nodes,
        set: new Set(nodes),
        redirects: (ld.redirects || []).map((r) => ({
          node: nodeMap.get(r.nodeId),
          originalParents: (r.originalParentIds || []).map((id) => nodeMap.get(id)).filter(Boolean),
        })).filter((r) => r.node),
        owner: null,
        enterAt: -1e9,
        merge: { active: false, selected: new Set() },
        cam: null, camT: null, camLog: 0,
      };
      oldLayerMap.set(ld.id, L);
      pairs.push({ old: ld, L });
    }
    if (!pairs.length) throw new Error('技能树没有可嵌入的层级');
    const topPair = pairs.find((p) => p.old === srcTopOld) || pairs[0];
    const topLayer = topPair.L;
    for (const { old: ld, L } of pairs) {
      const isTop = L === topLayer;
      L.parentLayer = isTop ? outerLayer : (oldLayerMap.get(ld.parentLayerId) || null);
      L.anchor = isTop ? (L.nodes[0] || null) : (ld.anchorId != null ? nodeMap.get(ld.anchorId) || null : null);
      if (!isTop) {
        if (!L.isPackLayer && L.anchor) subLayers.set(L.anchor, L);
        if (L.isPackLayer && ld.ownerId != null) {
          const ownerNode = nodeMap.get(ld.ownerId);
          if (ownerNode) {
            ownerNode.isPack = true;
            ownerNode.packLayer = L;
          }
          L.owner = ownerNode || null;
        }
      }
    }
    for (const nd of nodeMap.values()) {
      if (nd.isPack && nd._oldPackLayerId != null) {
        nd.packLayer = oldLayerMap.get(nd._oldPackLayerId) || nd.packLayer;
      }
      delete nd._oldPackLayerId;
    }
    const spot = findSpot(parent);
    const t = nowMs();
    const treeNode = {
      id: nextId++,
      name: embedName,
      x: spot.x,
      y: spot.y,
      prof: 0,
      shownProf: 0,
      enough: true,
      color,
      parents: [parent],
      actions: [],
      sizeKind: isBigLayer() ? 'skill' : 'sub',
      isPack: true,
      isTreePack: true,
      packLayer: topLayer,
      bornAt: t, edgeAt: t, surgeAt: -1e9, litPulseAt: t, fullAt: -1e9,
    };
    topLayer.owner = treeNode;
    for (const { L } of pairs) allLayers.push(L);
    return addToLayer(treeNode);
  }

  async function doEmbedTree() {
    if (!embedOpen || !embedSelectedId || !embedParent) return;
    const name = embedNameInput.value.trim();
    if (!name) return;
    const parent = embedParent;
    const sourceId = embedSelectedId;
    const color = embedColor;
    embedConfirmBtn.disabled = true;
    try {
      const res = await TreeStore.getSaveData(sourceId);
      const data = res && res.data;
      if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.layers)) throw new Error('技能树数据无效');
      const tree = embedTreeSnapshot(data, parent, name.slice(0, 12), color);
      closeEmbedModal();
      showAppToast(`已把整棵树嵌入为「${tree.name}」`);
    } catch (err) {
      embedConfirmBtn.disabled = false;
      showAppToast('嵌入失败：' + (err && err.message ? err.message : String(err)), true);
    }
  }

  embedBtn.addEventListener('click', () => {
    if (menuNode) openEmbedModal(menuNode);
  });
  embedCloseBtn.addEventListener('click', closeEmbedModal);
  embedCancelBtn.addEventListener('click', closeEmbedModal);
  embedModal.addEventListener('pointerdown', (e) => {
    if (e.target === embedModal) closeEmbedModal();
  });
  embedNameInput.addEventListener('input', syncEmbedConfirm);
  embedConfirmBtn.addEventListener('click', doEmbedTree);

  // ---------- 合并推演模式 ----------
  const mergeBar = document.getElementById('merge-bar');
  const mergeCount = document.getElementById('merge-count');
  const mergeCancelBtn = document.getElementById('merge-cancel');
  const mergeGoBtn = document.getElementById('merge-go');

  function updateMergeBar() {
    const sel = layer.merge.selected;
    mergeCount.textContent = `已选 ${sel.size} 个`;
    mergeGoBtn.disabled = sel.size < 2;
    mergeBar.classList.toggle('show', layer.merge.active);
    mergeBar.setAttribute('aria-hidden', layer.merge.active ? 'false' : 'true');
  }

  function startMerge(first) {
    closeMenu();
    if (packSel.active) cancelPackSel();
    layer.merge.active = true;
    layer.merge.selected = new Set([first]);
    updateMergeBar();
  }

  function cancelMerge() {
    layer.merge.active = false;
    layer.merge.selected.clear();
    updateMergeBar();
  }

  function toggleMergeNode(n) {
    if (!layer.merge.active) return;
    const sel = layer.merge.selected;
    if (sel.has(n)) sel.delete(n); else sel.add(n);
    updateMergeBar();
  }

  mergeCancelBtn.addEventListener('click', cancelMerge);
  mergeGoBtn.addEventListener('click', () => {
    if (layer.merge.selected.size < 2) return;
    const parents = layer.nodes.filter((n) => layer.merge.selected.has(n));
    layer.merge.active = false;
    layer.merge.selected.clear();
    updateMergeBar();
    openDerive(parents);
  });

  deriveSelect.addEventListener('click', () => {
    if (!menuNode || !menuNode.enough) return;
    startMerge(menuNode);
  });

  // ---------- 进入内部 / 层级导航 ----------
  const layerBar = document.getElementById('layer-bar');
  const layerCrumbs = document.getElementById('layer-crumbs');
  const layerCount = document.getElementById('layer-count');
  const unpackBtn = document.getElementById('unpack-btn');
  const deletePackBtn = document.getElementById('delete-pack-btn');

  function renderLayerBar() {
    const depth = layerStack.length - 1;
    layerBar.classList.toggle('show', depth > 0);
    layerBar.setAttribute('aria-hidden', depth > 0 ? 'false' : 'true');
    unpackBtn.hidden = !layer.isPackLayer;
    deletePackBtn.hidden = !layer.isPackLayer;
    if (layer.isPackLayer) {
      const isWorld = !!(layer.owner && layer.owner.isTreePack);
      unpackBtn.textContent = isWorld ? '展开' : '解包';
      unpackBtn.title = isWorld ? '把嵌套树展开到当前层' : '解开包裹，还原原来的树';
      deletePackBtn.textContent = isWorld ? '删除嵌套树' : '删除包裹';
      deletePackBtn.title = isWorld ? '删除整个嵌套技能树及其后续分支' : '删除整个包裹及内部节点';
      const up = depth >= 1 ? layerStack[depth - 1] : null;
      const locked = !up || !layer.owner || layer.owner === up.nodes[0];
      deletePackBtn.disabled = locked;
      if (locked) deletePackBtn.title = isWorld ? '根基嵌套树不可删除' : '根基包裹不可删除';
    }
    layerCrumbs.textContent = '';
    if (depth <= 0) return;
    const mk = (label, targetDepth, current) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'crumb' + (current ? ' current' : '');
      b.textContent = label;
      if (!current) b.addEventListener('click', () => gotoDepth(targetDepth));
      return b;
    };
    const sep = () => {
      const s = document.createElement('span');
      s.className = 'crumb-sep';
      s.textContent = '›';
      return s;
    };
    layerCrumbs.appendChild(mk('主树', 0, false));
    for (let i = 1; i <= depth; i++) {
      const L = layerStack[i];
      layerCrumbs.appendChild(sep());
      layerCrumbs.appendChild(mk(L.crumbName || L.anchor.name, i, i === depth));
    }
    layerCount.textContent = `${layer.nodes.length} 项`;
  }

  function saveCamera(L) {
    L.cam = cam;
    L.camT = camT;
    L.camLog = camLog;
  }

  function endLayerInteraction() {
    drag = null;
    nodeCanvas.classList.remove('dragging');
    closeMenu();
    if (embedOpen) closeEmbedModal();
    if (actionOpen) closeActionModal();
    if (packSel.active) cancelPackSel();
    if (layer.merge.active) cancelMerge();
    if (deriveOpen) closeDerive();
  }

  function pushLayer(anchor) {
    endLayerInteraction();
    saveCamera(layer);
    let next = subLayers.get(anchor);
    if (!next) {
      next = {
        id: nextLayerId++,
        depth: layer.depth + 1,
        parentLayer: layer,
        anchor,
        nodes: [anchor],
        set: new Set([anchor]),
        enterAt: -1e9,
        merge: { active: false, selected: new Set() },
        cam: null,
        camT: null,
        camLog: 0,
      };
      subLayers.set(anchor, next);
      allLayers.push(next);
    }
    next.enterAt = nowMs();
    const s = clamp(1, minZoom(), ZOOM_MAX);
    next.cam = { scale: cam.scale, x: cam.x, y: cam.y };
    next.camT = { scale: s, x: W / 2 - anchor.x * s, y: H / 2 - anchor.y * s };
    next.camLog = Math.log2(next.cam.scale);
    layerStack.push(next);
    layer = next;
    cam = layer.cam;
    camT = layer.camT;
    camLog = layer.camLog;
    updateWorldBounds();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of layer.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
    }
    const bw = (maxX - minX) + 300;
    const bh = (maxY - minY) + 300;
    if (layer.nodes.length > 1 && (bw > W - 60 || bh > H - 140)) {
      fitCameraToLayer();
    } else {
      clampCam(camT);
      clampCam(cam);
    }
    renderLayerBar();
    scheduleSave();
  }

  function pushPackLayer(packNode) {
    endLayerInteraction();
    saveCamera(layer);
    const next = packNode.packLayer;
    next.enterAt = nowMs();
    const anchor = next.nodes[0];
    const s = clamp(1, minZoom(), ZOOM_MAX);
    next.cam = { scale: cam.scale, x: cam.x, y: cam.y };
    next.camT = { scale: s, x: W / 2 - anchor.x * s, y: H / 2 - anchor.y * s };
    next.camLog = Math.log2(next.cam.scale);
    layerStack.push(next);
    layer = next;
    cam = layer.cam;
    camT = layer.camT;
    camLog = layer.camLog;
    updateWorldBounds();
    if (layer.owner && layer.owner.isTreePack) {
      fitCameraToLayer();
    } else {
      clampCam(camT);
      clampCam(cam);
    }
    renderLayerBar();
    scheduleSave();
  }

  function popToDepth(targetDepth) {
    if (targetDepth >= layerStack.length - 1) return;
    endLayerInteraction();
    while (layerStack.length - 1 > targetDepth) {
      const cur = layerStack.pop();
      saveCamera(cur);
      cur.cam = null;
      cur.camT = null;
    }
    layer = layerStack[layerStack.length - 1];
    if (!layer.cam) {
      layer.cam = { scale: 1, x: W / 2, y: H / 2 };
      layer.camT = { scale: 1, x: W / 2, y: H / 2 };
      layer.camLog = 0;
    }
    cam = layer.cam;
    camT = layer.camT;
    camLog = layer.camLog;
    updateWorldBounds();
    clampCam(camT);
    clampCam(cam);
    renderLayerBar();
    scheduleSave();
  }

  function unpackCurrentLayer() {
    if (!layer.isPackLayer) return;
    const packLayer = layer;
    const depth = layerStack.length - 1;
    if (depth < 1) return;
    const target = layerStack[depth - 1];
    const packNode = packLayer.owner;
    endLayerInteraction();
    const restored = packLayer.nodes;
    const t = nowMs();

    // 还原被改接到包裹节点上的外部子节点
    if (packLayer.redirects && packLayer.redirects.length) {
      for (const r of packLayer.redirects) {
        r.node.parents = r.originalParents.slice();
        r.node.edgeAt = t;
      }
    }
    const base = packLayer.anchor;
    const idx = target.nodes.indexOf(packNode);
    const nextNodes = [];
    if (idx >= 0) {
      for (let i = 0; i < target.nodes.length; i++) {
        if (i === idx) nextNodes.push(...restored);
        else nextNodes.push(target.nodes[i]);
      }
    } else {
      for (const n of target.nodes) nextNodes.push(n);
      nextNodes.push(...restored);
    }
    target.nodes = nextNodes;
    target.set.delete(packNode);
    for (const n of restored) target.set.add(n);
    // 兜底：仍指向包裹节点的外部连线改回包裹基底
    for (const n of target.nodes) {
      if (n.parents && n.parents.includes(packNode)) {
        const np = [];
        for (const p of n.parents) {
          const q = p === packNode ? base : p;
          if (!np.includes(q)) np.push(q);
        }
        n.parents = np;
        n.edgeAt = t;
      }
    }
    for (const n of restored) {
      if (n !== restored[0]) n.edgeAt = t;
      n.litPulseAt = t;
    }
    layerStack.pop();
    layer = target;
    cam = layer.cam || { scale: 1, x: W / 2, y: H / 2 };
    camT = layer.camT || { scale: 1, x: W / 2, y: H / 2 };
    layer.cam = cam;
    layer.camT = camT;
    layer.camLog = layer.camLog || 0;
    camLog = layer.camLog;
    const ai = allLayers.indexOf(packLayer);
    if (ai >= 0) allLayers.splice(ai, 1);
    updateWorldBounds();
    clampCam(camT);
    clampCam(cam);
    renderLayerBar();
    scheduleSave();
  }

  unpackBtn.addEventListener('click', unpackCurrentLayer);
  deletePackBtn.addEventListener('click', () => {
    if (!layer.isPackLayer || !layer.owner) return;
    const depth = layerStack.length - 1;
    const target = depth >= 1 ? layerStack[depth - 1] : null;
    if (!target || layer.owner === target.nodes[0]) return;
    openDeleteModal(layer.owner, target);
  });

  function gotoDepth(d) {
    if (d === layerStack.length - 1) return;
    popToDepth(d);
  }

  enterBtn.addEventListener('click', () => {
    if (!menuNode) return;
    if (layer.depth > 0 && isAnchor(menuNode) && !layer.isPackLayer) return;
    const target = menuNode;
    pushLayer(target);
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
      const tag = ((e.target && e.target.tagName) || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (deriveOpen || actionOpen || embedOpen) return;
      if (undoStack.length) {
        e.preventDefault();
        undoLastDelete();
      }
      return;
    }
    if (e.key !== 'Escape') return;
    if (embedOpen) closeEmbedModal();
    else if (actionOpen) closeActionModal();
    else if (deriveOpen) closeDerive();
    else if (packSel.active) cancelPackSel();
    else if (layer.merge.active) cancelMerge();
    else if (menuOpen) closeMenu();
    else if (layerStack.length > 1) popToDepth(layerStack.length - 2);
  });

  // 熟练度到达 100% 时的爆发动画：叠加混合 + 合并路径，全程不用 shadowBlur
  function drawFullBurst(n, m, now, sx, sy, kk, col, light, t, detail, hi) {
    const u = (now - n.fullAt) / 2400;
    if (u < 0 || u >= 1) return;
    const e = easeOutCubic(u);
    const fade = 1 - u;
    const lite = detail < 0.5;
    const scale = m.big ? 1 : 0.72;

    nctx.save();
    nctx.globalCompositeOperation = 'lighter';

    // 中心爆闪
    const bloomR = (70 + e * (lite ? 140 : 250)) * kk * scale;
    const bg = nctx.createRadialGradient(sx, sy, 0, sx, sy, bloomR);
    bg.addColorStop(0, rgba('#ffffff', fade * fade * 0.85));
    bg.addColorStop(0.28, rgba(light, fade * fade * 0.55));
    bg.addColorStop(1, rgba(col, 0));
    nctx.fillStyle = bg;
    nctx.beginPath();
    nctx.arc(sx, sy, bloomR, 0, TAU);
    nctx.fill();

    // 冲击波环：外晕 + 亮芯，各一次描边
    const rings = lite ? 1 : 3;
    for (let i = 0; i < rings; i++) {
      const v = clamp(u * (1 + i * 0.12) - i * 0.1, 0, 1);
      if (v <= 0 || v >= 1) continue;
      const ev = easeOutCubic(v);
      const rr = (m.ringMid + 4 + ev * (lite ? 150 : 205) * scale) * kk;
      const a = (1 - v) * 0.85;
      nctx.beginPath();
      nctx.arc(sx, sy, rr, 0, TAU);
      nctx.lineWidth = 8 * kk;
      nctx.strokeStyle = rgba(col, a * 0.2);
      nctx.stroke();
      nctx.lineWidth = 2.4 * kk;
      nctx.strokeStyle = rgba(i === 1 ? '#ffffff' : light, a);
      nctx.stroke();
    }

    if (!lite) {
      // 旋转光刃：长/短各合并成一条路径
      const rays = hi > 0.5 ? 20 : 14;
      const rot = t * 1.1;
      const r0 = (m.ringMid + 14) * kk;
      nctx.lineCap = 'round';
      for (let pass = 0; pass < 2; pass++) {
        const isLong = pass === 0;
        const count = rays / 2;
        const len = (m.hitOut + 20 + e * (isLong ? 130 + hi * 70 : 64 + hi * 30) * scale) * kk;
        nctx.beginPath();
        for (let i = 0; i < count; i++) {
          const a = rot + ((i * 2 + (isLong ? 0 : 1)) / rays) * TAU;
          nctx.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0);
          nctx.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len);
        }
        nctx.lineWidth = (isLong ? 7 : 5) * kk;
        nctx.strokeStyle = rgba(col, fade * fade * (isLong ? 0.16 : 0.1));
        nctx.stroke();
        nctx.lineWidth = (isLong ? 2.2 : 1.3) * kk;
        nctx.strokeStyle = rgba(isLong ? light : col, fade * fade * (isLong ? 0.9 : 0.55));
        nctx.stroke();
      }
      nctx.lineCap = 'butt';

      // 迸射粒子：按组把一圈圆合并进同一条路径，一次填充
      const pCount = hi > 0.5 ? 30 : 20;
      const parts = [];
      for (let i = 0; i < pCount; i++) {
        const seed = i * 23.17 + 11.3;
        const swirl = (i % 2 ? 1 : -1) * e * 0.6;
        const a = hash(seed) * TAU + swirl;
        const r1 = (m.ringMid + 34 + hash(seed + 4.4) * (hi > 0.5 ? 130 : 100) * scale) * kk;
        const rr = (m.ringMid + 8) * kk + (r1 - (m.ringMid + 8) * kk) * e;
        parts.push({
          x: sx + Math.cos(a) * rr,
          y: sy + Math.sin(a) * rr,
          r: (1.2 + hash(seed + 1.9) * (hi > 0.5 ? 2.2 : 1.5)) * kk,
        });
      }
      for (let g = 0; g < 3; g++) {
        nctx.beginPath();
        for (let i = g; i < pCount; i += 3) {
          const p = parts[i];
          nctx.moveTo(p.x + p.r * 2.6, p.y);
          nctx.arc(p.x, p.y, p.r * 2.6, 0, TAU);
        }
        nctx.fillStyle = rgba(g === 0 ? '#ffffff' : light, fade * fade * 0.16);
        nctx.fill();
        nctx.beginPath();
        for (let i = g; i < pCount; i += 3) {
          const p = parts[i];
          nctx.moveTo(p.x + p.r, p.y);
          nctx.arc(p.x, p.y, p.r, 0, TAU);
        }
        nctx.fillStyle = rgba(g === 0 ? '#ffffff' : g === 1 ? light : col, fade * fade * (g === 0 ? 0.95 : 0.8));
        nctx.fill();
      }
    }

    // 节点表面的闪光
    nctx.beginPath();
    nctx.arc(sx, sy, m.coreR * kk, 0, TAU);
    nctx.fillStyle = rgba('#ffffff', fade * fade * 0.3);
    nctx.fill();

    nctx.restore();
  }

  // ---------- 连线绘制 ----------
  function drawEdges(now, k, t) {
    if (k < 0.28) {
      // 远景：把所有依赖线合并成两条路径一次描边，保证超大知识树流畅
      const dimPath = new Path2D();
      const litPath = new Path2D();
      for (const n of layer.nodes) {
        if (!n.parents.length) continue;
        const cs = screenOf(n, k);
        for (const p of n.parents) {
          if (!layer.set.has(p)) continue;
          const ps = screenOf(p, k);
          const target = (p.enough || n.enough) ? litPath : dimPath;
          target.moveTo(ps.x, ps.y);
          target.lineTo(cs.x, cs.y);
        }
      }
      nctx.save();
      nctx.lineCap = 'round';
      nctx.strokeStyle = 'rgba(130, 165, 225, 0.26)';
      nctx.lineWidth = 0.8;
      nctx.stroke(dimPath);
      nctx.strokeStyle = 'rgba(215, 235, 255, 0.5)';
      nctx.lineWidth = 1.1;
      nctx.stroke(litPath);
      nctx.restore();
      return;
    }
    for (const n of layer.nodes) {
      if (!n.parents.length) continue;
      const cs = screenOf(n, k);
      const m = metricsFor(n);
      for (const p of n.parents) {
        if (!layer.set.has(p)) continue;
        const pm = metricsFor(p);
        const ps = screenOf(p, k);
        if (Math.max(ps.x, cs.x) < -60 || Math.min(ps.x, cs.x) > W + 60 || Math.max(ps.y, cs.y) < -60 || Math.min(ps.y, cs.y) > H + 60) continue;
        let dx = cs.x - ps.x;
        let dy = cs.y - ps.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 2) continue;
        dx /= dist;
        dy /= dist;
        const r0 = (pm.coreR + 24) * k;
        const r1 = (m.coreR + 28) * k;
        const x0 = ps.x + dx * r0;
        const y0 = ps.y + dy * r0;
        const x1 = cs.x - dx * r1;
        const y1 = cs.y - dy * r1;
        if (Math.hypot(x1 - x0, y1 - y0) < 6) continue;

        const prog = easeOutCubic(clamp((now - n.edgeAt) / 680, 0, 1));
        const ex = x0 + (x1 - x0) * prog;
        const ey = y0 + (y1 - y0) * prog;
        const pCol = nodeColors(p).col;
        const cCol = nodeColors(n).col;
        const litBoost = (p.enough && n.enough) ? 1 : 0.72;

        nctx.save();
        const grad = nctx.createLinearGradient(x0, y0, x1, y1);
        grad.addColorStop(0, rgba(pCol, 0.4));
        grad.addColorStop(0.55, rgba(mixHex(pCol, cCol, 0.5), 0.68));
        grad.addColorStop(1, rgba(cCol, 0.9));

        nctx.lineCap = 'round';
        nctx.beginPath();
        nctx.moveTo(x0, y0);
        nctx.lineTo(ex, ey);
        nctx.globalAlpha = 0.16 * litBoost;
        nctx.lineWidth = Math.max(3, 8 * k);
        nctx.strokeStyle = grad;
        nctx.stroke();
        nctx.globalAlpha = 1;
        nctx.lineWidth = Math.max(1.05, 1.8 * k);
        nctx.strokeStyle = grad;
        nctx.stroke();

        if (prog > 0.92) {
          // 能量流：沿连线滑行的光点
          const fa = clamp((prog - 0.92) / 0.08, 0, 1);
          const ph = frac(t * 0.5 + n.id * 0.31 + p.id * 0.17);
          const px = x0 + (x1 - x0) * ph;
          const py = y0 + (y1 - y0) * ph;
          nctx.beginPath();
          nctx.arc(px, py, Math.max(2.4, 5.5 * k), 0, TAU);
          nctx.fillStyle = rgba(cCol, 0.22 * fa);
          nctx.fill();
          nctx.beginPath();
          nctx.arc(px, py, Math.max(1.1, 2.1 * k), 0, TAU);
          nctx.fillStyle = rgba('#ffffff', 0.9 * fa);
          nctx.fill();

          // 指向子节点的箭头
          const ah = Math.max(5, 9 * k);
          const aw = Math.max(3, 5 * k);
          nctx.beginPath();
          nctx.moveTo(x1, y1);
          nctx.lineTo(x1 - dx * ah - dy * aw, y1 - dy * ah + dx * aw);
          nctx.lineTo(x1 - dx * ah + dy * aw, y1 - dy * ah - dx * aw);
          nctx.closePath();
          nctx.fillStyle = rgba(cCol, 0.85 * fa);
          nctx.fill();
        } else {
          // 连线生长时的亮头
          nctx.beginPath();
          nctx.arc(ex, ey, 4.2 * k, 0, TAU);
          nctx.fillStyle = rgba('#ffffff', 0.85);
          nctx.fill();
        }
        nctx.restore();
      }
    }
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // 远景简化绘制：超大技能树缩小时只画节点核心、外环与熟练度弧，保证性能与结构可读
  function drawFarNode(n, m, sx, sy, k) {
    const { col, light } = nodeColors(n);
    const dim = packSel.active && !packSel.set.has(n);
    nctx.save();
    nctx.globalAlpha = dim ? 0.25 : 0.94;
    const coreR = Math.max(2.2, m.coreR * k);
    nctx.beginPath();
    nctx.arc(sx, sy, coreR, 0, TAU);
    nctx.fillStyle = rgba(col, 0.85);
    nctx.fill();
    nctx.lineWidth = Math.max(1, 1.4 * k);
    nctx.strokeStyle = rgba(light, 0.9);
    nctx.stroke();
    const ringR = Math.max(coreR + 2.5, m.ringMid * k);
    nctx.beginPath();
    nctx.arc(sx, sy, ringR, 0, TAU);
    nctx.lineWidth = Math.max(1, m.ringW * k * 0.8);
    nctx.strokeStyle = rgba(col, 0.5);
    nctx.stroke();
    if (n.shownProf > 0) {
      nctx.beginPath();
      nctx.arc(sx, sy, ringR, -Math.PI / 2, -Math.PI / 2 + TAU * n.shownProf / 100);
      nctx.strokeStyle = rgba(light, 0.95);
      nctx.stroke();
    }
    if ((layer.merge.active && layer.merge.selected.has(n)) || (packSel.active && packSel.set.has(n))) {
      nctx.beginPath();
      nctx.arc(sx, sy, ringR + 3, 0, TAU);
      nctx.lineWidth = 1.6;
      nctx.strokeStyle = packSel.active ? 'rgba(251,191,36,0.9)' : 'rgba(125,211,252,0.95)';
      nctx.stroke();
    }
    nctx.restore();
  }

  // ---------- 包裹节点绘制 ----------
  function drawPackNode(n, now, k, t, m, sx, sy) {
    let bornAt = n.bornAt;
    const anchorReveal = isAnchor(n) && layer.enterAt > n.bornAt;
    if (anchorReveal) bornAt = layer.enterAt;
    const born = clamp((now - bornAt) / (anchorReveal ? 900 : 1100), 0, 1);
    const ease = easeOutCubic(born);
    const kk = k * (0.88 + 0.12 * ease);
    const alpha = 0.08 + 0.92 * ease;
    const detail = smoothstep(0.55, 0.9, k);
    const blurMul = 0.35 + 0.65 * detail;
    const col = n.color;
    const light = mixHex(n.color, '#ffffff', 0.55);
    const count = n.packLayer.nodes.length;
    const isWorld = !!n.isTreePack;
    const pulse = Math.sin(t * 1.8 + 0.6);

    if (k < 0.3) {
      nctx.save();
      nctx.globalAlpha = 0.95;
      nctx.beginPath();
      nctx.arc(sx, sy, Math.max(3, m.coreR * k), 0, TAU);
      nctx.fillStyle = rgba(col, 0.35);
      nctx.fill();
      nctx.lineWidth = Math.max(1.2, 1.8 * k);
      nctx.strokeStyle = rgba(light, 0.95);
      nctx.stroke();
      nctx.beginPath();
      nctx.arc(sx, sy, Math.max(5, m.ringMid * k), 0, TAU);
      nctx.lineWidth = Math.max(1.2, m.ringW * k * 0.8);
      nctx.strokeStyle = rgba(col, 0.75);
      nctx.stroke();
      nctx.restore();
      return;
    }

    nctx.save();
    nctx.globalAlpha = alpha;

    if (born < 1 && bornAt > 0) {
      nctx.beginPath();
      nctx.arc(sx, sy, (0.35 + 1.75 * ease) * m.ringMid * k, 0, TAU);
      nctx.strokeStyle = rgba(light, (1 - born) * 0.55);
      nctx.lineWidth = 2 * k;
      nctx.shadowColor = rgba(col, 0.9);
      nctx.shadowBlur = 16 * k;
      nctx.stroke();
      nctx.shadowBlur = 0;
    }

    const lf = clamp((now - n.litPulseAt) / 700, 0, 1);
    if (lf < 1) {
      const e = easeOutCubic(lf);
      nctx.beginPath();
      nctx.arc(sx, sy, (m.hitOut + e * 46) * kk, 0, TAU);
      nctx.strokeStyle = rgba(light, (1 - lf) * 0.7 * (0.55 + 0.45 * detail));
      nctx.lineWidth = (2 - lf) * kk;
      nctx.shadowColor = rgba(col, 0.9);
      nctx.shadowBlur = 14 * kk * blurMul;
      nctx.stroke();
      nctx.shadowBlur = 0;
    }

    // 外圈光晕
    const haloAlpha = (0.13 + (0.03 * Math.sin(t * 1.5))) * (0.6 + 0.4 * detail);
    const haloR = (m.haloBase + 6) * kk * (1 + 0.03 * pulse);
    const hg = nctx.createRadialGradient(sx, sy, 22 * kk, sx, sy, haloR);
    hg.addColorStop(0, rgba(col, Math.min(0.5, haloAlpha * 1.35)));
    hg.addColorStop(0.55, rgba(col, haloAlpha * 0.42));
    hg.addColorStop(1, rgba(col, 0));
    nctx.fillStyle = hg;
    nctx.beginPath();
    nctx.arc(sx, sy, haloR, 0, TAU);
    nctx.fill();

    // 外圈轨道 + 旋转弧段
    nctx.beginPath();
    nctx.arc(sx, sy, m.ringMid * kk, 0, TAU);
    nctx.lineWidth = m.ringW * kk;
    nctx.strokeStyle = rgba(col, 0.18);
    nctx.stroke();

    if (detail > 0.02) {
      const orbitR = m.ringMid * kk;
      const spin = t * 0.42 + n.id * 0.7;
      nctx.lineCap = 'round';
      nctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a0 = spin + (i / 3) * TAU;
        nctx.moveTo(sx + Math.cos(a0) * orbitR, sy + Math.sin(a0) * orbitR);
        nctx.arc(sx, sy, orbitR, a0, a0 + 0.9);
      }
      nctx.lineWidth = (m.ringW + 5) * kk;
      nctx.strokeStyle = rgba(col, 0.2 * detail);
      nctx.stroke();
      nctx.lineWidth = 2.6 * kk;
      nctx.strokeStyle = rgba(light, 0.92 * detail);
      nctx.stroke();
      nctx.lineCap = 'butt';
    }

    // 核心
    const core = mixHex('#08152b', col, 0.24);
    const ig = nctx.createRadialGradient(sx - 10 * kk, sy - 12 * kk, 4 * kk, sx, sy, m.coreR * kk);
    ig.addColorStop(0, core);
    ig.addColorStop(1, '#02050d');
    nctx.beginPath();
    nctx.arc(sx, sy, m.coreR * kk, 0, TAU);
    nctx.fillStyle = ig;
    nctx.shadowColor = rgba(col, 0.85);
    nctx.shadowBlur = (16 + pulse * 3) * kk * blurMul;
    nctx.fill();
    nctx.shadowBlur = 0;
    nctx.lineWidth = 2 * kk;
    nctx.strokeStyle = rgba(light, 0.95);
    nctx.stroke();

    // 层叠图标
    const iconTop = sy - m.coreR * 0.52 * kk;
    const step = m.coreR * 0.105 * kk;
    const halfW = m.coreR * 0.2 * kk;
    nctx.lineCap = 'round';
    for (let j = 0; j < 3; j++) {
      const yy = iconTop + j * step;
      nctx.beginPath();
      nctx.moveTo(sx - halfW, yy);
      nctx.lineTo(sx, yy + step * 1.15);
      nctx.lineTo(sx + halfW, yy);
      nctx.lineWidth = (m.big ? 1.8 : 1.5) * kk;
      nctx.strokeStyle = rgba(j === 0 ? '#ffffff' : light, 0.95 - j * 0.24);
      nctx.stroke();
    }
    nctx.lineCap = 'butt';

    // 名称与包裹计数
    const nameLen = [...n.name].length;
    const baseSize = m.big ? 19 : 14;
    const nameSize = nameLen > 8 ? baseSize * 0.65 : nameLen > 5 ? baseSize * 0.8 : baseSize;
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    nctx.font = `700 ${nameSize * kk}px ${FONT_SANS}`;
    nctx.fillStyle = '#f4f9ff';
    nctx.shadowColor = rgba(col, 0.9);
    nctx.shadowBlur = 12 * kk;
    nctx.fillText(n.name, sx, sy + m.coreR * 0.12 * kk, m.coreR * 1.72 * kk);
    nctx.shadowBlur = 0;
    nctx.font = `600 ${(m.big ? 9.6 : 8.2) * kk}px ${FONT_SANS}`;
    nctx.fillStyle = rgba(light, 0.92);
    nctx.fillText(isWorld ? `嵌套树 · ${count} 项` : `包裹 · ${count} 项`, sx, sy + m.coreR * 0.48 * kk);

    // 下方徽标
    const badgeText = isWorld ? `WORLD × ${count}` : `PACK × ${count}`;
    const badgeFont = `700 ${(m.big ? 9.5 : 8.4) * kk}px ${FONT_SANS}`;
    nctx.font = badgeFont;
    const tw = nctx.measureText(badgeText).width;
    const padX = 8 * kk;
    const bh = 16 * kk;
    const badgeY = sy + (m.ringMid + m.ringW / 2 + (m.big ? 16 : 13)) * kk;
    roundRectPath(nctx, sx - tw / 2 - padX, badgeY - bh / 2, tw + padX * 2, bh, 5 * kk);
    nctx.fillStyle = 'rgba(4, 9, 20, 0.82)';
    nctx.fill();
    nctx.lineWidth = 1 * kk;
    nctx.strokeStyle = rgba(col, 0.55);
    nctx.stroke();
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    nctx.fillStyle = rgba(light, 0.96);
    nctx.fillText(badgeText, sx, badgeY + 0.5 * kk);

    nctx.restore();
  }

  // ---------- 单个节点绘制 ----------
  function renderSingle(n, now, k, t) {
    const ns = screenOf(n, k);
    const sx = ns.x;
    const sy = ns.y;
    const m = metricsFor(n);
    const cull = 260 * k;
    if (sx < -cull || sx > W + cull || sy < -cull || sy > H + cull) return;
    if (n.isPack) {
      drawPackNode(n, now, k, t, m, sx, sy);
      return;
    }
    if (k < 0.3) {
      drawFarNode(n, m, sx, sy, k);
      return;
    }

    let bornAt = n.bornAt;
    const anchorReveal = isAnchor(n) && layer.enterAt > n.bornAt;
    if (anchorReveal) bornAt = layer.enterAt;
    const born = clamp((now - bornAt) / (anchorReveal ? 900 : 1100), 0, 1);
    const ease = easeOutCubic(born);
    const kk = k * (0.88 + 0.12 * ease);
    let alpha = 0.08 + 0.92 * ease;
    if (packSel.active && !packSel.set.has(n)) alpha *= 0.3;
    const enough = n.enough;
    const prof = n.shownProf;
    const pct = Math.round(prof);
    const lvl = stageOf(prof);
    const detail = smoothstep(0.55, 0.9, k); // 缩远看不清时简化动效
    const hi = smoothstep(1.2, 1.65, k);     // 拉近观察时启用高精度动效
    const blurMul = 0.35 + 0.65 * detail;
    const { col, light } = nodeColors(n);
    const pulse = Math.sin(t * (1.4 + lvl * 0.35) + 0.8);

    nctx.save();
    nctx.globalAlpha = alpha;

    // 出生时的扩散冲击波
    if (born < 1 && bornAt > 0) {
      nctx.beginPath();
      nctx.arc(sx, sy, (0.35 + 1.75 * ease) * m.ringMid * k, 0, TAU);
      nctx.strokeStyle = rgba(light, (1 - born) * 0.55);
      nctx.lineWidth = 2 * k;
      nctx.shadowColor = rgba(col, 0.9);
      nctx.shadowBlur = 16 * k;
      nctx.stroke();
      nctx.shadowBlur = 0;
    }

    // 跨越熟练度阶段时的扩散光环
    const tf = clamp((now - n.surgeAt) / 750, 0, 1);
    if (tf < 1) {
      const e = easeOutCubic(tf);
      nctx.beginPath();
      nctx.arc(sx, sy, (m.ringMid + 6 + e * 130) * kk, 0, TAU);
      nctx.strokeStyle = rgba(light, (1 - tf) * 0.8 * (0.55 + 0.45 * detail));
      nctx.lineWidth = (2.6 - tf * 1.6) * kk;
      nctx.shadowColor = rgba(col, 0.95);
      nctx.shadowBlur = 20 * kk * blurMul;
      nctx.stroke();
      nctx.shadowBlur = 0;
    }

    // 点亮瞬间的脉冲
    const lf = clamp((now - n.litPulseAt) / 700, 0, 1);
    if (lf < 1) {
      const e = easeOutCubic(lf);
      nctx.beginPath();
      nctx.arc(sx, sy, (m.hitOut + e * 46) * kk, 0, TAU);
      nctx.strokeStyle = rgba(light, (1 - lf) * 0.7 * (0.55 + 0.45 * detail));
      nctx.lineWidth = (2 - lf) * kk;
      nctx.shadowColor = rgba(col, 0.9);
      nctx.shadowBlur = 14 * kk * blurMul;
      nctx.stroke();
      nctx.shadowBlur = 0;
    }

    // 外圈光晕：等级越高越亮，呼吸越明显；缩远时减弱
    const haloAlpha = (0.09 + lvl * 0.025 + (enough ? 0.08 : 0)) * (0.6 + 0.4 * detail);
    const haloR = (m.haloBase + lvl * 7) * kk * (1 + (0.025 + lvl * 0.012) * pulse);
    const hg = nctx.createRadialGradient(sx, sy, 24 * kk, sx, sy, haloR);
    hg.addColorStop(0, rgba(col, Math.min(0.5, haloAlpha * 1.35)));
    hg.addColorStop(0.55, rgba(col, haloAlpha * 0.42));
    hg.addColorStop(1, rgba(col, 0));
    nctx.fillStyle = hg;
    nctx.beginPath();
    nctx.arc(sx, sy, haloR, 0, TAU);
    nctx.fill();

    // 紫级以上：旋转外弧（合并路径 + 双层描边，不用 shadowBlur）
    if (lvl >= 4 && detail > 0.02) {
      const orbitR = (m.hitOut + 12) * kk;
      const segs = lvl === 4 ? 2 : lvl === 5 ? 4 : 6;
      const spin = t * (0.25 + (lvl - 4) * 0.16) + n.id * 0.7;
      const segLen = TAU / (segs * 2.2);
      nctx.lineCap = 'round';
      nctx.beginPath();
      for (let i = 0; i < segs; i++) {
        const a0 = spin + (i / segs) * TAU;
        nctx.moveTo(sx + Math.cos(a0) * orbitR, sy + Math.sin(a0) * orbitR);
        nctx.arc(sx, sy, orbitR, a0, a0 + segLen);
      }
      nctx.lineWidth = 6 * kk;
      nctx.strokeStyle = rgba(col, 0.16 * detail);
      nctx.stroke();
      nctx.lineWidth = 1.5 * kk;
      nctx.strokeStyle = rgba(col, (0.48 + lvl * 0.06) * detail);
      nctx.stroke();
      if (hi > 0.02) {
        const r2 = (m.hitOut + 22) * kk;
        const segs2 = segs + 2;
        nctx.beginPath();
        for (let i = 0; i < segs2; i++) {
          const a0 = -spin * 1.4 + (i / segs2) * TAU;
          nctx.moveTo(sx + Math.cos(a0) * r2, sy + Math.sin(a0) * r2);
          nctx.arc(sx, sy, r2, a0, a0 + segLen * 0.8);
        }
        nctx.lineWidth = 1.2 * kk;
        nctx.strokeStyle = rgba(light, 0.42 * hi);
        nctx.stroke();
      }
      nctx.lineCap = 'butt';
    }

    // 紫级以上：环绕光点（紫 1 个、金 2 个、红 3 个）；拉近再多两颗反向小星
    if (lvl >= 4 && detail > 0.02) {
      const count = lvl - 3;
      const orbitR = (m.ringMid + 22) * kk;
      for (let i = 0; i < count; i++) {
        const a = t * (0.6 + lvl * 0.12) + (i / count) * TAU + n.id * 0.9;
        const ox = sx + Math.cos(a) * orbitR;
        const oy = sy + Math.sin(a) * orbitR;
        nctx.beginPath();
        nctx.arc(ox, oy, 5.5 * kk, 0, TAU);
        nctx.fillStyle = rgba(light, 0.26 * detail);
        nctx.fill();
        nctx.beginPath();
        nctx.arc(ox, oy, 2.4 * kk, 0, TAU);
        nctx.fillStyle = rgba('#ffffff', detail);
        nctx.fill();
      }
      if (hi > 0.02) {
        const n2 = lvl >= 5 ? 3 : 2;
        const r2 = (m.ringMid + 31) * kk;
        for (let i = 0; i < n2; i++) {
          const a = -t * (0.5 + lvl * 0.08) + (i / n2) * TAU + n.id * 0.4;
          const ox = sx + Math.cos(a) * r2;
          const oy = sy + Math.sin(a) * r2;
          nctx.beginPath();
          nctx.arc(ox, oy, 1.9 * kk, 0, TAU);
          nctx.fillStyle = rgba(light, 0.85 * hi);
          nctx.fill();
        }
      }
    }

    // 最高阶段：上升的火星（缩远淡出，拉近多 8 颗）
    if (lvl >= 6 && detail > 0.02) {
      for (let i = 0; i < 18; i++) {
        const vis = i < 10 ? 1 : hi;
        if (vis <= 0.02) continue;
        const seed = i * 17.31 + 3.7 + n.id * 11.7;
        const ph = frac(t * 0.32 + hash(seed));
        const ang = hash(seed + 5.1) * TAU;
        const rr = (m.ringMid - 12 + ph * 88) * kk;
        const ex = sx + Math.cos(ang) * rr;
        const ey = sy + Math.sin(ang) * rr * 0.92 - ph * 26 * kk;
        const ea = Math.sin(Math.PI * ph) * (0.45 + 0.35 * hash(seed + 9.3)) * detail * vis;
        const er = (1.2 + hash(seed + 2.2) * 1.6) * kk;
        nctx.beginPath();
        nctx.arc(ex, ey, er * 2.6, 0, TAU);
        nctx.fillStyle = rgba(col, ea * 0.3);
        nctx.fill();
        nctx.beginPath();
        nctx.arc(ex, ey, er, 0, TAU);
        nctx.fillStyle = rgba(light, ea);
        nctx.fill();
      }
    }

    // 外圈刻度
    const tickR0 = m.ringMid + m.ringW / 2 + 5;
    for (let i = 0; i < 48; i++) {
      const a = -Math.PI / 2 + (i / 48) * TAU;
      const len = i % 4 === 0 ? 6 : 3.5;
      const on = prof > 0 && i / 48 <= prof / 100;
      nctx.beginPath();
      nctx.moveTo(sx + Math.cos(a) * tickR0 * kk, sy + Math.sin(a) * tickR0 * kk);
      nctx.lineTo(sx + Math.cos(a) * (tickR0 + len) * kk, sy + Math.sin(a) * (tickR0 + len) * kk);
      nctx.lineWidth = (i % 4 === 0 ? 1.6 : 1) * kk * (m.big ? 1 : 0.8);
      const tickVis = i % 4 === 0 ? 1 : 0.35 + 0.65 * detail;
      nctx.strokeStyle = on ? rgba(light, 0.82 * tickVis) : rgba(col, 0.2 * tickVis);
      nctx.stroke();
    }

    // 圆环轨道
    nctx.beginPath();
    nctx.arc(sx, sy, m.ringMid * kk, 0, TAU);
    nctx.lineWidth = m.ringW * kk;
    nctx.strokeStyle = rgba(col, 0.15);
    nctx.stroke();

    // 熟练度能量弧
    const startA = -Math.PI / 2;
    const endA = startA + TAU * prof / 100;
    if (prof > 0) {
      nctx.lineCap = 'round';
      nctx.beginPath();
      nctx.arc(sx, sy, m.ringMid * kk, startA, endA);
      nctx.lineWidth = (m.ringW + 6) * kk;
      nctx.strokeStyle = rgba(col, 0.26 + lvl * 0.012);
      nctx.shadowColor = rgba(col, 0.9);
      nctx.shadowBlur = (18 + lvl * 2) * kk * blurMul;
      nctx.stroke();

      const grad = nctx.createLinearGradient(
        sx - m.ringMid * kk, sy - m.ringMid * kk,
        sx + m.ringMid * kk, sy + m.ringMid * kk
      );
      grad.addColorStop(0, col);
      grad.addColorStop(0.5, mixHex(col, '#ffffff', 0.45));
      grad.addColorStop(1, light);
      nctx.beginPath();
      nctx.arc(sx, sy, m.ringMid * kk, startA, endA);
      nctx.lineWidth = m.ringW * kk;
      nctx.strokeStyle = grad;
      nctx.shadowBlur = 10 * kk * blurMul;
      nctx.stroke();

      // 蓝级以上的流光
      if (lvl >= 3 && prof > 4 && detail > 0.05) {
        const span = TAU * prof / 100;
        const sheenLen = Math.min(0.5, span * 0.4);
        const sw = 0.5 - 0.5 * Math.cos(t * (1.1 + lvl * 0.22) + n.id);
        const a0 = startA + (span - sheenLen) * sw;
        nctx.beginPath();
        nctx.arc(sx, sy, m.ringMid * kk, a0, a0 + sheenLen);
        nctx.lineWidth = 2.8 * kk;
        nctx.strokeStyle = rgba('#ffffff', 0.85 * detail);
        nctx.shadowColor = rgba(light, 0.95);
        nctx.shadowBlur = 10 * kk * blurMul;
        nctx.stroke();
      }
      nctx.lineCap = 'butt';
      nctx.shadowBlur = 0;
    }

    // 圆环滑块
    const knobS = m.big ? 1 : 0.8;
    const kn = 1 + (lvl >= 3 ? (0.05 + lvl * 0.02) * pulse : 0);
    const kx = sx + Math.cos(endA) * m.ringMid * kk;
    const ky = sy + Math.sin(endA) * m.ringMid * kk;
    nctx.beginPath();
    nctx.arc(kx, ky, 11 * kk * kn * knobS, 0, TAU);
    nctx.fillStyle = rgba(col, 0.34);
    nctx.fill();
    nctx.beginPath();
    nctx.arc(kx, ky, 5.2 * kk * kn * knobS, 0, TAU);
    nctx.fillStyle = light;
    nctx.shadowColor = rgba(col, 0.95);
    nctx.shadowBlur = 14 * kk * blurMul;
    nctx.fill();
    nctx.shadowBlur = 0;

    // 节点本体
    const core = mixHex('#08152b', col, 0.14 + lvl * 0.035 + (enough ? 0.08 : 0));
    const ig = nctx.createRadialGradient(sx - 12 * kk, sy - 14 * kk, 4 * kk, sx, sy, m.coreR * kk);
    ig.addColorStop(0, core);
    ig.addColorStop(1, '#02050d');
    nctx.beginPath();
    nctx.arc(sx, sy, m.coreR * kk, 0, TAU);
    nctx.fillStyle = ig;
    nctx.shadowColor = rgba(col, 0.85);
    nctx.shadowBlur = (14 + lvl * 3 + (enough ? 10 : 0) + (lvl >= 3 ? pulse * 3 : 0)) * kk * blurMul;
    nctx.fill();
    nctx.shadowBlur = 0;
    nctx.lineWidth = (1.8 + (lvl >= 5 ? 0.4 : 0)) * kk;
    nctx.strokeStyle = rgba(light, enough ? 0.95 : 0.62);
    nctx.stroke();

    // 熟练度满 100% 的常驻光环（合并路径，不用逐条模糊）
    const fullVis = smoothstep(99.3, 100, prof) * detail;
    if (fullVis > 0.02) {
      const rOut = (m.hitOut + 20) * kk;
      nctx.lineCap = 'round';
      nctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a0 = -t * 0.45 + n.id * 0.6 + (i / 3) * TAU;
        nctx.moveTo(sx + Math.cos(a0) * rOut, sy + Math.sin(a0) * rOut);
        nctx.arc(sx, sy, rOut, a0, a0 + 0.55);
      }
      nctx.lineWidth = 5 * kk;
      nctx.strokeStyle = rgba(col, 0.14 * fullVis);
      nctx.stroke();
      nctx.lineWidth = 1.4 * kk;
      nctx.strokeStyle = rgba(light, 0.45 * fullVis);
      nctx.stroke();
      nctx.lineCap = 'butt';
      nctx.beginPath();
      nctx.arc(sx, sy, (m.hitOut + 32) * kk, 0, TAU);
      nctx.strokeStyle = rgba(light, fullVis * (0.14 + 0.12 * Math.sin(t * 2.6)));
      nctx.lineWidth = 1.2 * kk;
      nctx.stroke();
    }

    // 已点亮：节点上方的星标
    if (enough) {
      const starY = sy - m.starOff * kk;
      const sr = 9 * kk * (m.big ? 1 : 0.78) * (1 + 0.1 * Math.sin(t * 2.2));
      const rot = t * 0.25;
      nctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rr = i % 2 === 0 ? sr : sr * 0.34;
        const a = rot - Math.PI / 2 + (i / 8) * TAU;
        const px = sx + Math.cos(a) * rr;
        const py = starY + Math.sin(a) * rr;
        if (i === 0) nctx.moveTo(px, py); else nctx.lineTo(px, py);
      }
      nctx.closePath();
      nctx.fillStyle = light;
      nctx.shadowColor = rgba(col, 0.95);
      nctx.shadowBlur = 14 * kk;
      nctx.fill();
      nctx.shadowBlur = 0;
    }

    // 名称与熟练度
    const nameLen = [...n.name].length;
    const baseSize = m.big ? 20 : 15;
    const nameSize = nameLen > 8 ? baseSize * 0.65 : nameLen > 5 ? baseSize * 0.8 : baseSize;
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    nctx.font = `700 ${nameSize * kk}px ${FONT_SANS}`;
    nctx.fillStyle = '#f2f7ff';
    nctx.shadowColor = rgba(col, 0.9);
    nctx.shadowBlur = (12 + lvl) * kk;
    nctx.fillText(n.name, sx, sy - (m.big ? 7 : 5) * kk, m.coreR * 1.72 * kk);
    nctx.shadowBlur = 0;
    nctx.font = `600 ${(m.big ? 10.5 : 8.5) * kk}px ${FONT_SANS}`;
    nctx.fillStyle = light;
    nctx.fillText(`熟练 ${pct}%`, sx, sy + (m.big ? 14 : 11) * kk);

    // 熟练度到达 100% 时的爆发动画
    drawFullBurst(n, m, now, sx, sy, kk, col, light, t, detail, hi);

    // 合并模式：选中高亮
    if (layer.merge.active) {
      const selected = layer.merge.selected.has(n);
      const baseR = (m.hitOut + 18) * kk;
      nctx.save();
      nctx.lineCap = 'round';
      if (selected) {
        const rot = t * 1.3;
        nctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a0 = rot + (i / 3) * TAU;
          nctx.moveTo(sx + Math.cos(a0) * baseR, sy + Math.sin(a0) * baseR);
          nctx.arc(sx, sy, baseR, a0, a0 + 0.8);
        }
        nctx.lineWidth = 4.5 * kk;
        nctx.strokeStyle = 'rgba(125, 211, 252, 0.26)';
        nctx.stroke();
        nctx.lineWidth = 1.8 * kk;
        nctx.strokeStyle = 'rgba(224, 245, 255, 0.95)';
        nctx.stroke();
        nctx.beginPath();
        nctx.arc(sx, sy, baseR + 8 * kk, 0, TAU);
        nctx.lineWidth = 1.2 * kk;
        nctx.strokeStyle = 'rgba(125, 211, 252, 0.38)';
        nctx.stroke();
      } else {
        nctx.beginPath();
        nctx.arc(sx, sy, baseR, 0, TAU);
        nctx.setLineDash([4 * kk, 7 * kk]);
        nctx.lineWidth = 1.2 * kk;
        nctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
        nctx.stroke();
        nctx.setLineDash([]);
      }
      nctx.restore();
    }

    // 自选打包模式：选中高亮（金色）
    if (packSel.active && packSel.set.has(n)) {
      const baseR = (m.hitOut + 18) * kk;
      const rot = -t * 1.3;
      const isBase = n === packSel.base;
      nctx.save();
      nctx.lineCap = 'round';
      nctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a0 = rot + (i / 3) * TAU;
        nctx.moveTo(sx + Math.cos(a0) * baseR, sy + Math.sin(a0) * baseR);
        nctx.arc(sx, sy, baseR, a0, a0 + 0.8);
      }
      nctx.lineWidth = 4.5 * kk;
      nctx.strokeStyle = 'rgba(251, 191, 36, 0.24)';
      nctx.stroke();
      nctx.lineWidth = 1.8 * kk;
      nctx.strokeStyle = isBase ? 'rgba(255, 239, 196, 0.98)' : 'rgba(255, 214, 120, 0.92)';
      nctx.stroke();
      nctx.beginPath();
      nctx.arc(sx, sy, baseR + 8 * kk, 0, TAU);
      nctx.lineWidth = 1.2 * kk;
      nctx.strokeStyle = isBase ? 'rgba(251, 191, 36, 0.6)' : 'rgba(251, 191, 36, 0.35)';
      nctx.stroke();
      nctx.restore();
    }

    nctx.restore();
  }

  function drawMenuConnector(now, k, t) {
    if (!menuOpen || !menuNode || !menuRect) return;
    const m = metricsFor(menuNode);
    const ns = screenOf(menuNode, k);
    const sx = ns.x;
    const sy = ns.y;
    const { col, light } = nodeColors(menuNode);
    const targetX = menuSide === 'right' ? menuRect.x : menuRect.x + menuRect.w;
    const targetY = menuRect.y + menuRect.h / 2;
    const dx = targetX - sx;
    const dy = targetY - sy;
    const dist = Math.hypot(dx, dy) || 1;
    const startR = (m.hitOut + 12) * k;
    const x0 = sx + (dx / dist) * startR;
    const y0 = sy + (dy / dist) * startR;
    nctx.save();
    const lineGrad = nctx.createLinearGradient(x0, y0, targetX, targetY);
    lineGrad.addColorStop(0, rgba(col, 0.08));
    lineGrad.addColorStop(0.3, rgba(col, 0.55));
    lineGrad.addColorStop(1, rgba(light, 0.9));
    nctx.beginPath();
    nctx.moveTo(x0, y0);
    nctx.lineTo(targetX, targetY);
    nctx.strokeStyle = lineGrad;
    nctx.lineWidth = 1.5;
    nctx.shadowColor = rgba(col, 0.8);
    nctx.shadowBlur = 8;
    nctx.stroke();
    nctx.shadowBlur = 0;
    const ph = frac(t * 0.85);
    const px = x0 + (targetX - x0) * ph;
    const py = y0 + (targetY - y0) * ph;
    nctx.beginPath();
    nctx.arc(px, py, 2.2, 0, TAU);
    nctx.fillStyle = light;
    nctx.shadowColor = rgba(col, 0.95);
    nctx.shadowBlur = 10;
    nctx.fill();
    nctx.shadowBlur = 0;
    nctx.beginPath();
    nctx.arc(targetX, targetY, 3, 0, TAU);
    nctx.fillStyle = light;
    nctx.fill();
    nctx.restore();
  }

  // 远景整层批量绘制：按颜色合并 Path2D，近千节点也只描边几十次
  function drawFarLayer(k) {
    const corePaths = new Map();
    const ringPaths = new Map();
    const progPaths = new Map();
    const cull = 60;
    for (const n of layer.nodes) {
      const ns = screenOf(n, k);
      if (ns.x < -cull || ns.x > W + cull || ns.y < -cull || ns.y > H + cull) continue;
      const m = metricsFor(n);
      const dim = packSel.active && !packSel.set.has(n);
      const { col, light } = nodeColors(n);
      const key = col + '|' + (dim ? 'd' : 'n') + '|' + (n.isPack ? 'p' : 's');
      let cp = corePaths.get(key);
      if (!cp) { cp = new Path2D(); corePaths.set(key, cp); }
      const coreR = Math.max(2.2, m.coreR * k);
      cp.moveTo(ns.x + coreR, ns.y);
      cp.arc(ns.x, ns.y, coreR, 0, TAU);
      let rp = ringPaths.get(key);
      if (!rp) { rp = new Path2D(); ringPaths.set(key, rp); }
      const ringR = Math.max(coreR + 1.8, m.ringMid * k);
      rp.moveTo(ns.x + ringR, ns.y);
      rp.arc(ns.x, ns.y, ringR, 0, TAU);
      if (n.shownProf > 0.4) {
        const pk = light + '|' + ringR.toFixed(1);
        let pp = progPaths.get(pk);
        if (!pp) { pp = new Path2D(); progPaths.set(pk, pp); }
        const a0 = -Math.PI / 2;
        pp.moveTo(ns.x + Math.cos(a0) * ringR, ns.y + Math.sin(a0) * ringR);
        pp.arc(ns.x, ns.y, ringR, a0, a0 + TAU * n.shownProf / 100);
      }
    }
    nctx.save();
    for (const [key, path] of corePaths) {
      const [col, st, kind] = key.split('|');
      nctx.globalAlpha = st === 'd' ? 0.25 : 0.92;
      nctx.fillStyle = rgba(col, kind === 'p' ? 0.45 : 0.86);
      nctx.fill(path);
      if (kind === 'p') {
        nctx.lineWidth = 1.2;
        nctx.strokeStyle = rgba(col, 0.95);
        nctx.stroke(path);
      }
    }
    for (const [key, path] of ringPaths) {
      const [col, st, kind] = key.split('|');
      nctx.globalAlpha = st === 'd' ? 0.22 : 0.88;
      nctx.lineWidth = 1;
      nctx.strokeStyle = rgba(col, kind === 'p' ? 0.8 : 0.5);
      nctx.stroke(path);
    }
    for (const [key, path] of progPaths) {
      const [light] = key.split('|');
      nctx.globalAlpha = 0.95;
      nctx.lineWidth = 1.5;
      nctx.strokeStyle = rgba(light, 0.95);
      nctx.stroke(path);
    }
    if (layer.merge.active || packSel.active) {
      nctx.lineWidth = 1.6;
      nctx.strokeStyle = packSel.active ? 'rgba(251,191,36,0.95)' : 'rgba(125,211,252,0.95)';
      for (const n of layer.nodes) {
        const sel = packSel.active ? packSel.set.has(n) : layer.merge.selected.has(n);
        if (!sel) continue;
        const ns = screenOf(n, k);
        const m = metricsFor(n);
        nctx.beginPath();
        nctx.arc(ns.x, ns.y, Math.max(5, m.ringMid * k + 3), 0, TAU);
        nctx.stroke();
      }
    }
    nctx.restore();
  }

  function renderNodes(now) {
    nctx.clearRect(0, 0, W, H);
    const k = cam.scale;
    const t = now / 1000;
    drawEdges(now, k, t);
    if (k < 0.3) {
      drawFarLayer(k);
    } else {
      for (const n of layer.nodes) renderSingle(n, now, k, t);
    }
    drawMenuConnector(now, k, t);
  }

  // ---------- 交互 ----------
  let drag = null;
  let lastClickNode = null;
  let lastClickTime = 0;

  nodeCanvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const hit = hitTest(e);
    if (hit.kind !== 'node' || packSel.active) {
      lastClickNode = null;
      lastClickTime = 0;
    }
    if (packSel.active) {
      if (hit.kind === 'node') {
        togglePackNode(hit.node);
        return;
      }
      if (hit.kind === 'pan') {
        drag = { id: e.pointerId, mode: 'pan', sx: e.clientX, sy: e.clientY, cx: camT.x, cy: camT.y };
        nodeCanvas.classList.add('dragging');
        try { nodeCanvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      return;
    }
    if (layer.merge.active) {
      if (hit.kind === 'node') {
        if (!hit.node.isPack) toggleMergeNode(hit.node);
        return;
      }
      if (hit.kind === 'pan') {
        drag = { id: e.pointerId, mode: 'pan', sx: e.clientX, sy: e.clientY, cx: camT.x, cy: camT.y };
        nodeCanvas.classList.add('dragging');
        try { nodeCanvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      return;
    }
    if (menuOpen && hit.kind !== 'node') closeMenu();
    if (hit.kind === 'node') {
      drag = { id: e.pointerId, mode: 'node' };
    } else if (hit.kind === 'ring') {
      const n = hit.node;
      let unwrapped = n.prof * 3.6;
      const deg = ringDeg(e, n);
      if (deg !== null) {
        unwrapped = deg;
        // 正上方是 0% 与 100% 重合处：当前接近 100% 时按 100% 算
        if (unwrapped < 5 && n.prof > 50) unwrapped = 360;
        setProfTarget(n, unwrapped / 3.6);
      }
      const a0 = ringAngle(e, n);
      drag = { id: e.pointerId, mode: 'ring', node: n, unwrapped, lastAngle: a0 === null ? -Math.PI / 2 : a0 };
      nodeCanvas.classList.add('dragging');
    } else {
      drag = { id: e.pointerId, mode: 'pan', sx: e.clientX, sy: e.clientY, cx: camT.x, cy: camT.y };
      nodeCanvas.classList.add('dragging');
    }
    try { nodeCanvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });

  nodeCanvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) {
      nodeCanvas.style.cursor = hitTest(e).kind === 'pan' ? '' : 'pointer';
      return;
    }
    if (drag.mode === 'ring') {
      dragRing(e);
    } else if (drag.mode === 'pan') {
      camT.x = drag.cx + (e.clientX - drag.sx);
      camT.y = drag.cy + (e.clientY - drag.sy);
      clampCam(camT);
    }
  });

  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const hit = hitTest(e);
    const mode = drag.mode;
    drag = null;
    nodeCanvas.classList.remove('dragging');
    nodeCanvas.style.cursor = '';
    try { nodeCanvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (!layer.merge.active && mode === 'node' && e.type === 'pointerup' && hit.kind === 'node') {
      if (hit.node.isPack) {
        pushPackLayer(hit.node);
      } else {
        const now = performance.now();
        if (lastClickNode === hit.node && now - lastClickTime < 380) {
          // 双击节点：直接进入内部
          lastClickNode = null;
          lastClickTime = 0;
          closeMenu();
          const locked = layer.depth > 0 && isAnchor(hit.node) && !layer.isPackLayer;
          if (!locked) pushLayer(hit.node);
        } else {
          lastClickNode = hit.node;
          lastClickTime = now;
          if (menuOpen && menuNode === hit.node) closeMenu();
          else openMenu(hit.node);
        }
      }
    }
    if (mode === 'pan') scheduleSave(500);
  }
  nodeCanvas.addEventListener('pointerup', endDrag);
  nodeCanvas.addEventListener('pointercancel', endDrag);

  window.addEventListener('pointermove', (e) => {
    tpmx = e.clientX / W - 0.5;
    tpmy = e.clientY / H - 0.5;
  });

  window.addEventListener('wheel', (e) => {
    e.preventDefault();
    let delta = e.deltaY;
    if (e.deltaMode === 1) delta *= 32;
    else if (e.deltaMode === 2) delta *= 400;
    const factor = Math.exp(-delta * 0.0012);
    const px = e.clientX;
    const py = e.clientY;
    const cur = camT.scale;
    const s2 = clamp(cur * factor, minZoom(), ZOOM_MAX);
    const k = s2 / cur;
    camT.x = px - (px - camT.x) * k;
    camT.y = py - (py - camT.y) * k;
    camT.scale = s2;
    clampCam(camT);
    scheduleSave(600);
  }, { passive: false });

  // ---------- 尺寸 ----------
  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    nodeCanvas.width = Math.floor(W * DPR);
    nodeCanvas.height = Math.floor(H * DPR);
    nodeCanvas.style.width = W + 'px';
    nodeCanvas.style.height = H + 'px';
    nctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    camT.scale = clamp(camT.scale, minZoom(), ZOOM_MAX);
    clampCam(camT);
    clampCam(cam);
    if (menuOpen) {
      measureMenu();
      positionMenu();
    }
  }
  window.addEventListener('resize', resize);

  // ---------- 存档（项目内 .data/tree.json） ----------
  const SAVE_URL = '/__save';
  let saveTimer = 0;
  let saveDirty = false;
  let saveBusy = false;
  let booted = false;
  let currentTreeId = null;

  function saveUrl() {
    return currentTreeId ? `${SAVE_URL}?tree=${encodeURIComponent(currentTreeId)}` : SAVE_URL;
  }

  function serializeState() {
    saveCamera(layer);
    const nodesMap = new Map();
    const addNode = (nd) => {
      if (nodesMap.has(nd.id)) return;
      nodesMap.set(nd.id, {
        id: nd.id,
        name: nd.name,
        x: nd.x,
        y: nd.y,
        prof: nd.prof,
        enough: !!nd.enough,
        color: nd.color,
        parents: nd.parents.map((p) => p.id),
        sizeKind: nd.sizeKind,
        isPack: !!nd.isPack,
        isTreePack: !!nd.isTreePack,
        isContainer: !!nd.isContainer,
        packLayerId: nd.packLayer ? nd.packLayer.id : null,
        actions: (nd.actions || []).map((a) => ({ id: a.id, label: a.label, type: a.type, body: a.body })),
      });
    };
    for (const L of allLayers) {
      for (const n of L.nodes) addNode(n);
      if (L.anchor) addNode(L.anchor);
    }
    for (const L of allLayers) {
      if (!L.redirects) continue;
      for (const r of L.redirects) {
        addNode(r.node);
        for (const p of r.originalParents) addNode(p);
      }
    }
    const layers = allLayers.map((L) => ({
      id: L.id,
      depth: L.depth,
      parentLayerId: L.parentLayer ? L.parentLayer.id : null,
      anchorId: L.anchor ? L.anchor.id : null,
      crumbName: L.crumbName || null,
      isPackLayer: !!L.isPackLayer,
      ownerId: L.isPackLayer && L.owner ? L.owner.id : null,
      nodeIds: L.nodes.map((n) => n.id),
      redirects: L.isPackLayer && L.redirects
        ? L.redirects.map((r) => ({ nodeId: r.node.id, originalParentIds: r.originalParents.map((p) => p.id) }))
        : [],
      cam: L.cam ? { scale: L.cam.scale, x: L.cam.x, y: L.cam.y } : null,
      camT: L.camT ? { scale: L.camT.scale, x: L.camT.x, y: L.camT.y } : null,
      camLog: L.camLog || 0,
    }));
    return {
      version: 1,
      savedAt: Date.now(),
      nodes: [...nodesMap.values()],
      layers,
      stack: layerStack.map((L) => L.id),
    };
  }

  function applySavedState(data) {
    if (!data || data.version !== 1 || !Array.isArray(data.nodes) || !Array.isArray(data.layers) || !data.layers.length) return false;
    savedFitNeeded = false;
    const t = nowMs();
    const nodeMap = new Map();
    for (const nd of data.nodes) {
      if (!nd || typeof nd.id !== 'number') continue;
      const prof = clamp(+nd.prof || 0, 0, 100);
      nodeMap.set(nd.id, {
        id: nd.id,
        name: String(nd.name ?? ''),
        x: +nd.x || 0,
        y: +nd.y || 0,
        prof,
        shownProf: prof,
        enough: !!nd.enough,
        color: COLORS.includes(nd.color) ? nd.color : COLORS[1],
        parents: [],
        _parentIds: Array.isArray(nd.parents) ? nd.parents : [],
        actions: Array.isArray(nd.actions) ? nd.actions.filter((a) => a && typeof a === 'object' && a.body).map((a, i) => ({
          id: String(a.id || `a${i}_${Math.random().toString(36).slice(2, 7)}`),
          label: String(a.label || '动作').slice(0, 16),
          type: ['link', 'command', 'script'].includes(a.type) ? a.type : 'command',
          body: String(a.body),
        })) : [],
        sizeKind: nd.sizeKind === 'sub' ? 'sub' : 'skill',
        isPack: !!nd.isPack,
        isTreePack: !!nd.isTreePack,
        isContainer: !!nd.isContainer,
        packLayer: null,
        _packLayerId: nd.packLayerId ?? null,
        bornAt: t - 100000,
        edgeAt: t - 100000,
        surgeAt: -1e9,
        litPulseAt: -1e9,
        fullAt: -1e9,
      });
    }
    for (const nd of nodeMap.values()) {
      nd.parents = nd._parentIds.map((id) => nodeMap.get(id)).filter(Boolean);
      delete nd._parentIds;
    }
    const layerMap = new Map();
    const layers = [];
    for (const ld of data.layers) {
      if (!ld || typeof ld.id !== 'number') continue;
      const nodes = (ld.nodeIds || []).map((id) => nodeMap.get(id)).filter(Boolean);
      const L = {
        id: ld.id,
        depth: +ld.depth || 0,
        parentLayer: null,
        _parentLayerId: ld.parentLayerId ?? null,
        anchor: ld.anchorId != null ? nodeMap.get(ld.anchorId) || null : null,
        crumbName: ld.crumbName || null,
        isPackLayer: !!ld.isPackLayer,
        nodes,
        set: new Set(nodes),
        redirects: (ld.redirects || []).map((r) => ({
          node: nodeMap.get(r.nodeId),
          originalParents: (r.originalParentIds || []).map((id) => nodeMap.get(id)).filter(Boolean),
        })).filter((r) => r.node),
        owner: null,
        _ownerId: ld.ownerId ?? null,
        enterAt: -1e9,
        merge: { active: false, selected: new Set() },
        cam: ld.cam ? { scale: clamp(+ld.cam.scale || 1, ZOOM_MIN, ZOOM_MAX), x: +ld.cam.x || 0, y: +ld.cam.y || 0 } : null,
        camT: ld.camT ? { scale: clamp(+ld.camT.scale || 1, ZOOM_MIN, ZOOM_MAX), x: +ld.camT.x || 0, y: +ld.camT.y || 0 } : null,
        camLog: +ld.camLog || 0,
      };
      layerMap.set(L.id, L);
      layers.push(L);
    }
    if (!layers.length || !layerMap.has(0)) return false;
    for (const L of layers) {
      L.parentLayer = L._parentLayerId != null ? layerMap.get(L._parentLayerId) || null : null;
      delete L._parentLayerId;
      if (L._ownerId != null) {
        const owner = nodeMap.get(L._ownerId);
        if (owner) {
          L.owner = owner;
          owner.packLayer = L;
        }
      }
      delete L._ownerId;
    }
    for (const nd of nodeMap.values()) {
      if (nd.isPack && nd._packLayerId != null) nd.packLayer = layerMap.get(nd._packLayerId) || null;
      delete nd._packLayerId;
    }
    rootLayer = layerMap.get(0);
    allLayers = layers;
    subLayers = new Map();
    for (const L of layers) {
      if (!L.isPackLayer && L.parentLayer && L.anchor) subLayers.set(L.anchor, L);
    }
    const stack = [];
    for (const id of data.stack || []) {
      const L = layerMap.get(id);
      if (L && !stack.includes(L)) stack.push(L);
    }
    layerStack = [rootLayer];
    for (const L of stack) if (L !== rootLayer) layerStack.push(L);
    layer = layerStack[layerStack.length - 1];
    if (!layer.cam || !layer.camT) savedFitNeeded = true;
    if (!layer.cam) layer.cam = { scale: 1, x: W / 2, y: H / 2 };
    if (!layer.camT) layer.camT = { scale: 1, x: W / 2, y: H / 2 };
    cam = layer.cam;
    camT = layer.camT;
    camLog = Number.isFinite(layer.camLog) ? layer.camLog : Math.log2(cam.scale);
    let maxNodeId = 0;
    for (const nd of nodeMap.values()) if (nd.id > maxNodeId) maxNodeId = nd.id;
    nextId = maxNodeId + 1;
    let maxLayerId = 0;
    for (const L of layers) if (L.id > maxLayerId) maxLayerId = L.id;
    nextLayerId = maxLayerId + 1;
    root = rootLayer.nodes[0] || root;
    return true;
  }

  function scheduleSave(delay = 400) {
    if (!booted) return;
    saveDirty = true;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      flushSave();
    }, delay);
  }

  async function flushSave() {
    if (!saveDirty || saveBusy) return;
    saveBusy = true;
    saveDirty = false;
    try {
      const js = await TreeStore.saveTreeData(currentTreeId, serializeState());
      if (js && js.treeId && !currentTreeId) currentTreeId = js.treeId;
      if (js && js.ok === false && !js.missing) saveDirty = true;
    } catch (err) {
      saveDirty = true;
    } finally {
      saveBusy = false;
      if (saveDirty && !saveTimer) scheduleSave(700);
    }
  }

  function flushOnUnload() {
    if (!booted) return;
    const hadPending = saveDirty || !!saveTimer;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = 0;
    }
    if (!hadPending) return;
    try {
      TreeStore.saveTreeData(currentTreeId, serializeState(), { keepalive: true }).catch(() => {});
      saveDirty = false;
    } catch (err) { /* ignore */ }
  }
  window.addEventListener('pagehide', flushOnUnload);
  window.addEventListener('beforeunload', flushOnUnload);

  // ---------- 主循环 ----------
  let lastT = 0;

  function loop(now) {
    const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
    lastT = now;

    const aC = 1 - Math.exp(-dt * 14);
    const logT = Math.log2(camT.scale);
    camLog += (logT - camLog) * aC;
    cam.scale = Math.pow(2, camLog);
    cam.x += (camT.x - cam.x) * aC;
    cam.y += (camT.y - cam.y) * aC;
    if (Math.abs(logT - camLog) < 5e-4) {
      camLog = logT;
      cam.scale = camT.scale;
    }
    if (Math.abs(camT.x - cam.x) < 0.05) cam.x = camT.x;
    if (Math.abs(camT.y - cam.y) < 0.05) cam.y = camT.y;
    clampCam(cam);

    const aP = 1 - Math.exp(-dt * 9);
    pmx += (tpmx - pmx) * aP;
    pmy += (tpmy - pmy) * aP;

    for (const n of layer.nodes) {
      n.shownProf += (n.prof - n.shownProf) * (1 - Math.exp(-dt * 16));
      if (Math.abs(n.prof - n.shownProf) < 0.04) n.shownProf = n.prof;
    }

    if (menuOpen && menuNode) {
      positionMenu();
      const pct = Math.round(menuNode.shownProf);
      if (pct !== lastProfShown) {
        menuProf.textContent = `熟练度 ${pct}%`;
        lastProfShown = pct;
      }
    }

    Fragments.setCamera(cam.scale, cam.x, cam.y);
    Fragments.render(now);
    renderNodes(now);
    requestAnimationFrame(loop);
  }

  // ---------- 启动 ----------
  Fragments.init(sceneCanvas);
  Fragments.setWorld(world.l, world.r, world.t, world.b);
  resize();
  updateWorldBounds();
  rootLayer.cam = { scale: 1, x: W / 2, y: H / 2 };
  rootLayer.camT = { scale: 1, x: W / 2, y: H / 2 };
  rootLayer.camLog = 0;
  cam = rootLayer.cam;
  camT = rootLayer.camT;
  camLog = 0;
  clampCam(camT);
  clampCam(cam);
  (async () => {
    let loaded = false;
    try {
      const res = await TreeStore.getSaveData();
      if (res && res.data) {
        loaded = applySavedState(res.data);
        if (loaded) currentTreeId = res.treeId || null;
      }
    } catch (err) {
      loaded = false;
    }
    if (loaded) {
      updateWorldBounds();
      if (savedFitNeeded) {
        savedFitNeeded = false;
        fitCameraToLayer();
      } else {
        camT.scale = clamp(camT.scale, minZoom(), ZOOM_MAX);
        clampCam(camT);
        clampCam(cam);
      }
    } else {
      rootLayer.cam = { scale: 1, x: W / 2, y: H / 2 };
      rootLayer.camT = { scale: 1, x: W / 2, y: H / 2 };
      rootLayer.camLog = 0;
      cam = rootLayer.cam;
      camT = rootLayer.camT;
      camLog = 0;
      clampCam(camT);
      clampCam(cam);
      root.bornAt = nowMs();
    }
    renderLayerBar();
    booted = true;
    requestAnimationFrame(loop);
  })();
})();
