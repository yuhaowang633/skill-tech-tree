(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const el = {
    exportName: $('export-name'),
    statNodes: $('stat-nodes'),
    statLit: $('stat-lit'),
    statAvg: $('stat-avg'),
    exportBtn: $('export-btn'),
    exportStatus: $('export-status'),
    fileInput: $('file-input'),
    dropZone: $('drop-zone'),
    preview: $('import-preview'),
    previewCount: $('preview-count'),
    previewList: $('preview-list'),
    confirmImportBtn: $('confirm-import-btn'),
    cancelImportBtn: $('cancel-import-btn'),
    importStatus: $('import-status'),
    libraryCount: $('library-count'),
    treeList: $('tree-list'),
    libraryEmpty: $('library-empty'),
    libraryStatus: $('library-status'),
  };

  const isFile = location.protocol === 'file:';
  const FILE_MSG = '当前是直接打开的本地文件（file://），无法访问本地服务。请先运行 python3 server.py，再打开 http://127.0.0.1:8773/admin.html';

  function friendlyError(prefix, err) {
    if (isFile) return FILE_MSG;
    const m = err && err.message ? err.message : String(err || '');
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) {
      return `${prefix}：无法连接本地服务，请确认 python3 server.py 仍在运行，并通过 http://127.0.0.1:8773/admin.html 打开本页`;
    }
    return `${prefix}：${m}`;
  }

  let activeId = null;
  let trees = [];
  let pendingFiles = [];

  function setStatus(node, msg, kind) {
    node.textContent = msg || '';
    node.classList.remove('ok', 'err');
    if (kind) node.classList.add(kind);
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function formatTime(ms) {
    if (!ms || !Number.isFinite(Number(ms))) return '—';
    const d = new Date(Number(ms));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fileStamp() {
    const d = new Date();
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  function safeFileName(name) {
    return String(name || 'tree').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 32) || 'tree';
  }

  function validateTree(data) {
    if (!data || typeof data !== 'object') throw new Error('不是有效的 JSON 对象');
    if (data.version !== 1) throw new Error('不支持的存档版本');
    if (!Array.isArray(data.nodes) || !Array.isArray(data.layers) || !data.layers.length) {
      throw new Error('缺少节点或层级数据');
    }
    if (!data.layers.some((L) => L && L.id === 0)) throw new Error('缺少主树层级');
    return true;
  }

  function activeTree() {
    return trees.find((t) => t.id === activeId) || null;
  }

  function renderActive() {
    const cur = activeTree();
    if (!cur) {
      el.exportName.textContent = '暂无加载中的技能树';
      el.statNodes.textContent = '—';
      el.statLit.textContent = '—';
      el.statAvg.textContent = '—';
      el.exportBtn.disabled = true;
      return;
    }
    el.exportName.textContent = cur.name;
    el.statNodes.textContent = String(cur.nodeCount);
    el.statLit.textContent = `${cur.lit}/${cur.total}`;
    el.statAvg.textContent = `${cur.avgProf}%`;
    el.exportBtn.disabled = false;
  }

  function renderLibrary() {
    el.libraryCount.textContent = `${trees.length} 条`;
    el.treeList.textContent = '';
    el.libraryEmpty.hidden = trees.length > 0;
    for (const t of trees) {
      const isActive = t.id === activeId;
      const row = document.createElement('div');
      row.className = 'tree-row' + (isActive ? ' active' : '');

      const main = document.createElement('div');
      main.className = 'tree-main';
      const nameLine = document.createElement('div');
      nameLine.className = 'tree-name-line';
      const nameEl = document.createElement('span');
      nameEl.className = 'tree-name';
      nameEl.textContent = t.name;
      nameEl.title = t.name;
      nameLine.appendChild(nameEl);
      if (isActive) {
        const badge = document.createElement('span');
        badge.className = 'tree-current';
        badge.textContent = '当前加载';
        nameLine.appendChild(badge);
      }
      const meta = document.createElement('div');
      meta.className = 'tree-meta';
      const parts = [
        `<b>${t.nodeCount}</b> 节点`,
        `<b>${t.layerCount}</b> 层级`,
        `已点亮 <b>${t.lit}/${t.total}</b>`,
        `平均熟练 <b>${t.avgProf}%</b>`,
      ];
      if (t.packs) parts.push(`${t.packs} 包裹`);
      if (t.actions) parts.push(`${t.actions} 动作`);
      parts.push(`更新于 ${formatTime(t.updatedAt)}`);
      meta.innerHTML = parts.join(' · ');
      main.append(nameLine, meta);

      const actions = document.createElement('div');
      actions.className = 'tree-actions';
      if (!isActive) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'row-btn activate';
        btn.textContent = '设为当前';
        btn.addEventListener('click', () => activateTree(t));
        actions.appendChild(btn);
      }
      const exBtn = document.createElement('button');
      exBtn.type = 'button';
      exBtn.className = 'row-btn';
      exBtn.textContent = '导出';
      exBtn.addEventListener('click', () => exportTree(t, el.libraryStatus));
      actions.appendChild(exBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'row-btn danger';
      delBtn.textContent = '删除';
      let armed = false;
      let armTimer = 0;
      const disarm = () => {
        armed = false;
        delBtn.classList.remove('confirm');
        delBtn.textContent = '删除';
        if (armTimer) { clearTimeout(armTimer); armTimer = 0; }
      };
      delBtn.addEventListener('click', async () => {
        if (!armed) {
          armed = true;
          delBtn.classList.add('confirm');
          delBtn.textContent = '确认删除？';
          armTimer = setTimeout(disarm, 3200);
          return;
        }
        disarm();
        await deleteTree(t);
      });
      actions.appendChild(delBtn);

      row.append(main, actions);
      el.treeList.appendChild(row);
    }
    renderActive();
  }

  async function loadLibrary() {
    try {
      const res = await fetch('/__trees', { cache: 'no-store' });
      const data = await res.json();
      activeId = data.activeId || null;
      trees = Array.isArray(data.trees) ? data.trees : [];
      renderLibrary();
    } catch (err) {
      setStatus(el.libraryStatus, friendlyError('读取技能树库失败', err), 'err');
    }
  }

  async function activateTree(t) {
    setStatus(el.libraryStatus, '');
    try {
      const res = await fetch('/__trees/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: t.id }),
      });
      if (!res.ok) throw new Error('服务器返回 ' + res.status);
      activeId = t.id;
      renderLibrary();
      setStatus(el.libraryStatus, `已把「${t.name}」设为当前，下次打开或刷新主界面会加载它。`, 'ok');
    } catch (err) {
      setStatus(el.libraryStatus, '切换失败：' + err.message, 'err');
    }
  }

  async function deleteTree(t) {
    setStatus(el.libraryStatus, '');
    try {
      const res = await fetch('/__trees/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: t.id }),
      });
      if (!res.ok) throw new Error('服务器返回 ' + res.status);
      const data = await res.json();
      activeId = data.activeId || null;
      trees = Array.isArray(data.trees) ? data.trees : [];
      renderLibrary();
      setStatus(el.libraryStatus, `已删除「${t.name}」。`, 'ok');
    } catch (err) {
      setStatus(el.libraryStatus, '删除失败：' + err.message, 'err');
    }
  }

  async function exportTree(t, statusNode) {
    setStatus(statusNode, '');
    try {
      const res = await fetch(`/__save?tree=${encodeURIComponent(t.id)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!data || !Array.isArray(data.nodes)) throw new Error('这条技能树没有可导出的数据');
      data.app = 'skill-tech-tree';
      data.exportedAt = Date.now();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `skill-tree-${safeFileName(t.name)}-${fileStamp()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setStatus(statusNode, `已导出「${t.name}」：${data.nodes.length} 个节点`, 'ok');
    } catch (err) {
      setStatus(statusNode, friendlyError('导出失败', err), 'err');
    }
  }

  function resetImportPreview() {
    pendingFiles = [];
    el.preview.hidden = true;
    el.previewList.textContent = '';
    el.confirmImportBtn.disabled = false;
    el.dropZone.classList.remove('drag');
  }

  function renderImportPreview() {
    el.previewList.textContent = '';
    el.previewCount.textContent = `${pendingFiles.length} 条`;
    for (const item of pendingFiles) {
      const row = document.createElement('div');
      row.className = 'preview-file-row';
      const nameEl = document.createElement('span');
      nameEl.textContent = item.name;
      nameEl.title = item.name;
      const metaEl = document.createElement('span');
      metaEl.textContent = `${item.data.nodes.length} 节点 · ${item.data.layers.length} 层`;
      row.append(nameEl, metaEl);
      el.previewList.appendChild(row);
    }
    el.preview.hidden = pendingFiles.length === 0;
    el.confirmImportBtn.disabled = pendingFiles.length === 0;
    el.confirmImportBtn.textContent = pendingFiles.length > 1 ? `确认导入 ${pendingFiles.length} 条` : '确认导入';
  }

  async function handleFiles(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    setStatus(el.importStatus, '');
    resetImportPreview();
    const ok = [];
    const errors = [];
    for (const file of files) {
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        validateTree(data);
        ok.push({ name: file.name || 'tree.json', data });
      } catch (err) {
        errors.push(`${file.name}：${err && err.message ? err.message : '文件无效'}`);
      }
    }
    pendingFiles = ok;
    renderImportPreview();
    if (errors.length) {
      setStatus(el.importStatus, '已忽略无法读取的文件：' + errors.join('；'), 'err');
    }
  }

  async function doImport() {
    if (!pendingFiles.length) return;
    el.confirmImportBtn.disabled = true;
    setStatus(el.importStatus, '正在导入…');
    try {
      const payload = { files: pendingFiles.map((f) => ({ name: f.name, data: f.data })) };
      const res = await fetch('/__trees/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || `服务器返回 ${res.status}`);
      const names = (data.imported || []).map((x) => `「${x.name}」`).join('、');
      resetImportPreview();
      await loadLibrary();
      setStatus(el.importStatus, `已导入 ${names}，已加入下方技能树库。点「设为当前」决定下次加载哪条。`, 'ok');
    } catch (err) {
      el.confirmImportBtn.disabled = false;
      setStatus(el.importStatus, friendlyError('导入失败', err), 'err');
    }
  }

  el.exportBtn.addEventListener('click', () => {
    const cur = activeTree();
    if (cur) exportTree(cur, el.exportStatus);
  });
  el.dropZone.addEventListener('click', () => {
    el.fileInput.value = '';
    el.fileInput.click();
  });
  el.dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      el.fileInput.value = '';
      el.fileInput.click();
    }
  });
  el.fileInput.addEventListener('change', () => {
    handleFiles(el.fileInput.files);
    el.fileInput.value = '';
  });
  ['dragenter', 'dragover'].forEach((ev) => {
    el.dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      el.dropZone.classList.add('drag');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    el.dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      el.dropZone.classList.remove('drag');
    });
  });
  el.dropZone.addEventListener('drop', (e) => {
    handleFiles(e.dataTransfer && e.dataTransfer.files);
  });
  el.cancelImportBtn.addEventListener('click', () => {
    resetImportPreview();
    setStatus(el.importStatus, '');
  });
  el.confirmImportBtn.addEventListener('click', doImport);

  if (isFile) {
    el.exportBtn.disabled = true;
    setStatus(el.exportStatus, FILE_MSG, 'err');
    setStatus(el.importStatus, FILE_MSG, 'err');
    setStatus(el.libraryStatus, FILE_MSG, 'err');
  } else {
    loadLibrary();
  }
})();
