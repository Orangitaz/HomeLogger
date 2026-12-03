'use strict';
// Phone reminders (Android app only). The page hands the phone a short list of dates; the phone shows one
// notification a day at the chosen hour, even when the app is closed. The server does the same job for
// the TrueNAS install (Settings -> Reminders), so this card only appears in the phone app.
const NOTIFY = () => LOCAL && typeof AndroidBridge.setReminders === 'function';
const notifyCfg = () => { try { return Object.assign({ on: false, hour: 8, lead: 7 }, JSON.parse(localStorage.getItem('hl-notify') || '{}')); } catch (e) { return { on: false, hour: 8, lead: 7 }; } };
function notifyItems() {
  const out = [];
  for (const t of S.tasks || []) if (HLSchedule.valid(t.nextDue)) out.push({ id: t.id, k: 't', t: t.title, d: t.nextDue, q: t.snoozedUntil || '', l: t.remindDays !== undefined && t.remindDays !== '' ? +t.remindDays : -1 });
  for (const d of S.documents || []) if (HLSchedule.valid(d.expires)) out.push({ id: d.id, k: 'd', t: d.title, d: d.expires });
  for (const x of S.appliances || []) if (x.state !== 'retired' && HLSchedule.valid(x.warrantyEnd)) out.push({ id: x.id, k: 'w', t: x.name, d: x.warrantyEnd });
  return out;
}
function pushReminders() {
  if (!NOTIFY()) return;
  try { const c = notifyCfg(); AndroidBridge.setReminders(JSON.stringify({ on: !!c.on, hour: c.hour, lead: c.lead, items: notifyItems() })); } catch (e) { /* the phone keeps its last list */ }
}
function notifyCardHtml() {
  if (!NOTIFY()) return '';
  const c = notifyCfg(), st = AndroidBridge.notifyState();
  const note = !c.on ? 'Off.' : st === 'ok' ? 'On. You get one notification a day when something is coming up, due or overdue.' : st === 'ask' ? 'Android needs your permission first. Tap “Allow notifications”.' : 'Notifications are blocked for HomeLogger. Turn them on in Android Settings → Apps → HomeLogger → Notifications.';
  return `<h2>Reminders on this phone</h2><div class="card" id="notifyCard"><label class="pick"><input type="checkbox" id="ntOn" ${c.on ? 'checked' : ''}><span>Notify me about due tasks, expiring documents and warranties</span></label>
    <div class="two" style="margin-top:8px"><div style="flex:1"><label>At</label><select id="ntHour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === +c.hour ? ' selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select></div>
    <div style="flex:1"><label>Days ahead</label><input id="ntLead" type="number" min="0" max="60" value="${esc(c.lead)}"></div></div>
    <div class="small" id="ntNote" style="margin-top:6px">${esc(note)}</div>
    <div class="actions" style="margin-bottom:0">${st === 'ask' ? '<button class="btn" id="ntAllow">Allow notifications</button>' : ''}<button class="btn sec" id="ntTest">Send a test</button></div></div>`;
}
function saveNotify() {
  const c = { on: document.getElementById('ntOn').checked, hour: parseInt(document.getElementById('ntHour').value, 10) || 0, lead: Math.min(60, Math.max(0, parseInt(document.getElementById('ntLead').value, 10) || 0)) };
  try { localStorage.setItem('hl-notify', JSON.stringify(c)); } catch (e) {}
  if (c.on && AndroidBridge.notifyState() === 'ask') AndroidBridge.askNotifyPermission();
  pushReminders();
  setTimeout(() => { if (view.name === 'settings') render(); }, c.on ? 600 : 0);
}
document.addEventListener('change', e => { if (['ntOn', 'ntHour', 'ntLead'].includes(e.target.id)) saveNotify(); });
document.addEventListener('click', e => {
  if (e.target.closest('#ntAllow')) { AndroidBridge.askNotifyPermission(); setTimeout(() => render(), 1500); }
  if (e.target.closest('#ntTest')) { AndroidBridge.testNotification(); toast(AndroidBridge.notifyState() === 'ok' ? 'Sent' : 'Notifications are not allowed yet'); }
});
