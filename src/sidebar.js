'use strict';
/* OMA-Browser v29 left bookmark sidebar: resizable (drag right edge),
   open/close from the toolbar button or the ✕ here. Bookmarks come
   from the same localStorage list the shell/settings use. */
(function () {
  const invoke = window.__TAURI__.core.invoke;
  const $ = id => document.getElementById(id);
  const THEMES = ["beige","dark","light","midnight","forest","lavender","graphite","sunset","latte","solar","honey","dawn","mint","ocean","cherry","grape","mocha","sky","rose","olive","coral","indigo","mono"];
  const BM_DEFAULTS = [
    { name: 'BuffSW TreeMap', url: 'https://buffsw.mooo.com', folder: '' },
    { name: 'treemap', url: 'https://treemap.mooo.com', folder: '' },
    { name: 'GitHub', url: 'https://github.com', folder: '' },
  ];
  function loadBookmarks() {
    let raw = null;
    try { raw = localStorage.getItem('bb-bookmarks'); } catch (e) { /* ignore */ }
    if (raw == null) return BM_DEFAULTS.map(b => ({ ...b }));
    let arr = [];
    try { arr = JSON.parse(raw); } catch (e) { /* ignore */ }
    if (!Array.isArray(arr)) return [];
    return arr.filter(b => b && b.url)
      .map(b => ({ name: b.name || b.url, url: b.url, folder: b.folder || '' }));
  }
  function applyTheme() {
    let settings = {};
    try { settings = JSON.parse(localStorage.getItem('bb-settings')) || {}; } catch (e) { /* ignore */ }
    document.body.className = THEMES.includes(settings.theme) && settings.theme !== 'beige' ? settings.theme : '';
    const ko = (localStorage.getItem('bb-lang') || ((navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en')) === 'ko';
    $('title').textContent = ko ? '북마크' : 'Bookmarks';
    $('search').placeholder = ko ? '북마크 검색' : 'Search bookmarks';
    $('close').title = ko ? '북마크 창 닫기' : 'Close bookmark sidebar';
  }
  function render() {
    const q = $('search').value.trim().toLowerCase();
    const bm = loadBookmarks().filter(b => !q
      || (b.name + ' ' + b.url + ' ' + b.folder).toLowerCase().includes(q));
    $('count').textContent = bm.length ? String(bm.length) : '';
    const list = $('list');
    list.innerHTML = '';
    if (!bm.length) {
      const d = document.createElement('div');
      d.className = 'empty';
      d.textContent = (localStorage.getItem('bb-lang') || ((navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en')) === 'ko'
        ? '북마크가 없습니다' : 'No bookmarks';
      list.appendChild(d);
      return;
    }
    let lastFolder = null;
    bm.slice().sort((a, b) => (a.folder || '').localeCompare(b.folder || '')
      || a.name.localeCompare(b.name)).forEach(b => {
      if (b.folder && b.folder !== lastFolder) {
        lastFolder = b.folder;
        const h = document.createElement('div');
        h.className = 'folder';
        h.textContent = b.folder;
        list.appendChild(h);
      }
      const row = document.createElement('div');
      row.className = 'row';
      row.title = b.name + '\n' + b.url;
      try {
        const img = document.createElement('img'); img.loading = 'lazy'; img.decoding = 'async';
        img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
        img.src = 'https://' + new URL(b.url).hostname + '/favicon.ico';
        img.onerror = () => img.remove();
        row.appendChild(img);
      } catch (e) { /* ignore */ }
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = b.name;
      row.appendChild(name);
      const del = document.createElement('button');
      del.className = 'del';
      del.textContent = '✕';
      del.title = '삭제';
      del.onclick = e => {
        e.stopPropagation();
        const all = loadBookmarks().filter(x => x.url !== b.url);
        try { localStorage.setItem('bb-bookmarks', JSON.stringify(all)); } catch (e2) { /* ignore */ }
        render();
      };
      row.appendChild(del);
      row.onclick = e => {
        if (e.ctrlKey || e.metaKey) invoke('tab_open_url', { input: b.url }).catch(() => {});
        else invoke('tab_navigate', { label: '', input: b.url }).catch(() => {});
      };
      row.onauxclick = e => {
        if (e.button === 1) invoke('tab_open_url', { input: b.url }).catch(() => {});
      };
      list.appendChild(row);
    });
  }
  $('search').oninput = render;
  $('close').onclick = () => {
    try {
      const st = JSON.parse(localStorage.getItem('bb-sidebar')) || {};
      st.open = false;
      localStorage.setItem('bb-sidebar', JSON.stringify(st));
    } catch (e) { /* ignore */ }
    invoke('sidebar_set', { open: false }).catch(() => {});
  };
  // Drag the right edge to resize; width persists in bb-sidebar.
  let dragging = false;
  $('drag').addEventListener('mousedown', e => { dragging = true; e.preventDefault(); });
  window.addEventListener('mousemove', e => {
    if (!dragging) return;
    const width = Math.min(480, Math.max(160, e.clientX));
    invoke('sidebar_set', { open: true, width }).catch(() => {});
  });
  window.addEventListener('mouseup', e => {
    if (!dragging) return;
    dragging = false;
    const width = Math.min(480, Math.max(160, e.clientX));
    try {
      const st = JSON.parse(localStorage.getItem('bb-sidebar')) || {};
      st.open = true; st.width = width;
      localStorage.setItem('bb-sidebar', JSON.stringify(st));
    } catch (e2) { /* ignore */ }
    invoke('sidebar_set', { open: true, width }).catch(() => {});
  });
  window.addEventListener('storage', () => { applyTheme(); render(); });
  applyTheme();
  render();
})();
