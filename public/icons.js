'use strict';
// One small inline SVG icon set (no dependency). Icons follow the text colour, so they work in light and dark themes.
// Used by the app shell first; other screens move over from emoji in the visual-polish phase.
const ICON_PATHS = {
  dashboard: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>',
  house: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5a1 1 0 0 0 1 1H10v-5.5h4v5.5h3.5a1 1 0 0 0 1-1V10"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L10 21a2.1 2.1 0 0 1-3-3l9.7-9.7"/><path d="m14.7 6.3 3-3a4 4 0 0 0-5 5"/>',
  folder: '<path d="M3 7.5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  more: '<circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  // Place icons (the picker in Edit place). Stored on a place as 'ic:<name>'; emoji still work and stay as they are.
  bed: '<path d="M3 18V6"/><path d="M3 14h18v4"/><path d="M21 14v-2.5A2.5 2.5 0 0 0 18.5 9H11v5"/><circle cx="7" cy="11" r="1.5"/>',
  bath: '<path d="M4 12h16v2.5a4.5 4.5 0 0 1-4.5 4.5h-7A4.5 4.5 0 0 1 4 14.5z"/><path d="M6 12V6.5A2.5 2.5 0 0 1 8.5 4 2.5 2.5 0 0 1 11 6"/><path d="m7 19-1 2M17 19l1 2"/>',
  kitchen: '<path d="M5 10h14v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M3 10h18M9 6.5c0-1.2 1-1.3 1-2.5M14 6.5c0-1.2 1-1.3 1-2.5"/>',
  sofa: '<path d="M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3"/><path d="M3 12a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3z"/><path d="M6 17v2M18 17v2"/>',
  car: '<path d="M5 16v-4l2-5h10l2 5v4"/><path d="M3 16h18v2a1 1 0 0 1-1 1h-2v-2H6v2H4a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="13" r=".8"/><circle cx="16.5" cy="13" r=".8"/>',
  tree: '<path d="M12 21v-6"/><path d="M12 3 7 10h3l-4 6h12l-4-6h3z"/>',
  stairs: '<path d="M4 20h4v-4h4v-4h4V8h4"/><path d="M4 20h16"/>',
  door: '<rect x="6" y="3" width="12" height="18" rx="1.5"/><circle cx="15" cy="12.5" r=".9"/>',
  window: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M12 4v16M4 12h16"/>',
  flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .5 1.5 1.5 2 2 2 0-3-.5-5 1-8z"/>',
  drop: '<path d="M12 3.5c3 3.7 6 6.8 6 10.5a6 6 0 0 1-12 0c0-3.7 3-6.8 6-10.5z"/>',
  bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/>',
  thermo: '<path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/>',
  laundry: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="13" r="4"/><path d="M7.5 6.5h1M11 6.5h1"/>',
  box: '<path d="M3.5 8 12 4l8.5 4v9L12 21l-8.5-4z"/><path d="m3.5 8 8.5 4 8.5-4M12 12v9"/>',
  plug: '<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0z"/><path d="M12 16v5"/>',
  wifi: '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r=".8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
};
const ico = (name, cls) => '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (ICON_PATHS[name] || '') + '</svg>';

// What the place icon picker offers, in this order.
const LINE_ICONS = ['house', 'door', 'stairs', 'window', 'bed', 'bath', 'kitchen', 'sofa', 'laundry', 'car', 'tree', 'box', 'flame', 'snow', 'thermo', 'drop', 'bolt', 'plug', 'wifi', 'sun', 'wrench'];
// An icon value as HTML: 'ic:name' draws the line icon, anything else is shown as text (an emoji) and escaped.
const iconHtml = (v, fallback) => { const m = /^ic:([a-z0-9-]+)$/.exec(v || ''); return m && ICON_PATHS[m[1]] ? ico(m[1], 'lic') : escIcon(v || fallback || ''); };
const escIcon = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
