'use strict';
// Document library and inventory controls (search, filters, grouping). Uses helpers from the main script.
document.addEventListener('input', e => {
  if (e.target.id !== 'dq' || view.name !== 'docs') return;
  view.dq = e.target.value;
  document.getElementById('docList').innerHTML = docListHtml();
  document.getElementById('docCount').textContent = docList().length + ' of ' + S.documents.length + ' documents';
});
document.addEventListener('click', e => {
  const q = s => e.target.closest(s); let el;
  if (view.name === 'docs' && (el = q('[data-df]'))) { view.df = el.dataset.df; return render(); }
  if (view.name === 'belongings') {
    if ((el = q('[data-bg]'))) { view.bg = el.dataset.bg; return render(); }
    if ((el = q('[data-bf]'))) { view.bf = el.dataset.bf; return render(); }
  }
});
