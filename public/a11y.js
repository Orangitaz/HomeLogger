'use strict';
// Accessibility layer (Phase 5). It improves what the screens already draw, without changing any data or behaviour:
//  - form labels are tied to their fields, unnamed fields and icon-only buttons get names
//  - clickable rows and chips can be reached and used with the keyboard
//  - sheets behave as dialogs: announced, focus moves in, Tab stays inside, Escape closes, focus goes back
//  - the toast is announced
// It runs on whatever appears in the page (a MutationObserver), so every present and future screen gets it.
(function () {
  let uid = 0;
  const CONTROL = 'input:not([type=hidden]),select,textarea';
  const ICON_NAMES = { '×': 'Close', '✕': 'Close', '✖': 'Close', '‹': 'Back', '＋': 'Add', '+': 'Add', '›': 'Open' };
  const NATIVE = /^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/;

  // The root itself counts too (a screen's first node is often the field or row itself).
  const all = (root, sel) => (root.matches(sel) ? [root] : []).concat([...root.querySelectorAll(sel)]);
  function labels(root) {
    for (const l of all(root, 'label:not([for])')) {
      if (l.querySelector(CONTROL)) continue;
      let n = l.nextElementSibling;
      if (!n || n.tagName === 'LABEL') continue;
      const c = n.matches(CONTROL) ? n : n.querySelector(CONTROL);
      if (c && !(n.matches('.chips') || (n.children.length > 3 && !n.matches(CONTROL)))) {
        if (!c.id) c.id = 'a11y-' + (++uid);
        l.htmlFor = c.id;
      } else if (n.matches('.chips,.phs') && !n.hasAttribute('aria-labelledby')) {
        if (!l.id) l.id = 'a11y-' + (++uid);
        n.setAttribute('role', n.getAttribute('role') || 'group'); n.setAttribute('aria-labelledby', l.id);
      }
    }
    for (const c of all(root, CONTROL)) {
      if (c.type === 'file' && c.closest('label')) continue;
      if (c.getAttribute('aria-label') || c.getAttribute('aria-labelledby') || c.closest('label') || (c.labels && c.labels.length)) continue;
      const nm = c.getAttribute('placeholder') || c.title || (c.name || '').replace(/([A-Z])/g, ' $1').toLowerCase();
      if (nm) c.setAttribute('aria-label', nm.charAt(0).toUpperCase() + nm.slice(1));
    }
  }
  function buttons(root) {
    for (const b of all(root, 'button:not([aria-label])')) {
      const t = (b.textContent || '').trim();
      if (!t || ICON_NAMES[t]) { const nm = b.title || ICON_NAMES[t] || (b.classList.contains('fab') ? 'Add' : ''); if (nm) b.setAttribute('aria-label', nm); }
    }
  }
  // Rows and chips that do something when clicked (they carry a data-* hook) become keyboard buttons.
  function clickables(root) {
    for (const e of all(root, '.row:not([role]):not([tabindex]),.chip:not([role]):not([tabindex]),.hero[data-loc]:not([tabindex])')) {
      if (e.querySelector('input,select,textarea,button,a[href]') || e.matches('label')) continue;
      if (![...e.attributes].some(a => a.name.startsWith('data-'))) continue;
      e.setAttribute('role', 'button'); e.tabIndex = 0;
    }
    for (const e of all(root, '[role=button]:not([tabindex]),[role=link]:not([tabindex])')) if (!NATIVE.test(e.tagName)) e.tabIndex = 0;
  }
  function fix(root) { if (!root || root.nodeType !== 1) return; labels(root); buttons(root); clickables(root); }

  // The skip link must not touch the address: the router owns the hash (#app would look like an unknown page).
  document.addEventListener('click', e => { const k = e.target.closest && e.target.closest('a.skip'); if (k) { e.preventDefault(); const m = document.getElementById('app'); if (m) { m.focus(); m.scrollIntoView({ block: 'start' }); } } });

  document.addEventListener('keydown', e => {
    const t = e.target;
    if ((e.key === 'Enter' || e.key === ' ') && t && t.matches && t.matches('[role=button],[role=link]') && !NATIVE.test(t.tagName)) { e.preventDefault(); t.click(); }
  });

  // ---- sheets as dialogs ----
  // Unsaved typing: closing a sheet by Escape, tapping outside it, or the phone's Back button asks first.
  // Save and Cancel buttons close it directly. Only fields with a name count (search boxes and tick-lists do not).
  const markDirty = e => { const t = e.target, bg = t.closest && t.closest('.sheet-bg'); if (bg && t.name && t.type !== 'search' && t.type !== 'file') bg.dataset.dirty = '1'; };
  document.addEventListener('input', markDirty, true); document.addEventListener('change', markDirty, true);
  window.hlCloseSheet = bg => { if (bg.dataset.dirty === '1' && !confirm('Discard what you entered?')) return false; bg.remove(); return true; };
  const sheets = [];   // { bg, opener }
  const focusables = el => [...el.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[tabindex="0"]')].filter(x => !x.disabled && x.offsetParent !== null);
  function openSheet(bg) {
    const sh = bg.querySelector('.sheet'); if (!sh || bg.__a11y) return; bg.__a11y = true;
    const h = sh.querySelector('h3'); sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true');
    if (h) { if (!h.id) h.id = 'a11y-' + (++uid); sh.setAttribute('aria-labelledby', h.id); } else sh.setAttribute('aria-label', 'Details');
    sh.tabIndex = -1;
    sheets.push({ bg, opener: document.activeElement && document.activeElement !== document.body ? document.activeElement : null });
    const first = sh.querySelector('input:not([type=hidden]):not([type=file]),select,textarea');
    // On a phone, auto-focusing a text field pops the keyboard over the form; only do it for forms the person is about to type in.
    (first && matchMedia('(pointer:fine)').matches ? first : sh).focus({ preventScroll: true });
  }
  function closeSheets() {
    for (let i = sheets.length - 1; i >= 0; i--) {
      if (document.body.contains(sheets[i].bg)) continue;
      const s = sheets.splice(i, 1)[0];
      if (!sheets.length && s.opener && document.body.contains(s.opener)) { try { s.opener.focus({ preventScroll: true }); } catch (e) {} }
    }
  }
  document.addEventListener('keydown', e => {
    const live = [...document.querySelectorAll('.sheet-bg')].pop(); if (!live) return;
    const top = sheets.find(x => x.bg === live) || { bg: live };
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); window.hlCloseSheet(top.bg); return; }
    if (e.key === 'Tab') {
      const f = focusables(top.bg.querySelector('.sheet')); if (!f.length) return;
      const a = document.activeElement, i = f.indexOf(a);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === f.length - 1 || i === -1 && !top.bg.contains(a))) { e.preventDefault(); f[0].focus(); }
    }
  }, true);

  const pending = new Set(); let queued = false;
  function flush() {
    queued = false;
    for (const n of pending) {
      if (n.classList && n.classList.contains('sheet-bg')) openSheet(n);
      if (n.classList && n.classList.contains('toast')) { n.setAttribute('role', 'status'); n.setAttribute('aria-live', 'polite'); }
      if (document.body.contains(n)) fix(n);
    }
    pending.clear(); closeSheets();
  }
  new MutationObserver(ms => {
    for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { pending.add(n); if (n.classList.contains('sheet-bg')) openSheet(n); }   // register at once so Escape works the moment a sheet appears
    if (!queued) { queued = true; requestAnimationFrame(flush); }
    if (ms.some(m => m.removedNodes.length)) closeSheets();
  }).observe(document.body, { childList: true, subtree: true });
  window.a11yFix = fix;
  document.addEventListener('DOMContentLoaded', () => fix(document.body));
  fix(document.body);
})();
