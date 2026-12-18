const CAT = { 'football-reel': 'Ancien football réel', 'football-confiance': 'Football réel – Coupon confiance', 'football-grosse-cote': 'Football réel – Grosse cote' };
let editing = null;
const say = (el, t, ok) => { el.textContent = t; el.className = 'msg ' + (ok ? 'ok' : 'ko'); };
const today = () => new Date().toISOString().slice(0, 10);

async function start() {
  const r = await api('/api/admin/me');
  $('#login').classList.toggle('hidden', r.ok); $('#app').classList.toggle('hidden', !r.ok); $('#logout').classList.toggle('hidden', !r.ok);
  if (r.ok) { resetForm(); loadPreds(); loadProofs(); }
}
$('#lf').addEventListener('submit', async e => {
  e.preventDefault(); const r = await api('/api/admin/login', { method: 'POST', body: { password: e.target.password.value } });
  if (r.ok) { e.target.reset(); start(); } else say($('#lmsg'), r.data.error || 'Erreur', false);
});
$('#logout').addEventListener('click', async e => { e.preventDefault(); await api('/api/admin/logout', { method: 'POST', body: {} }); start(); });

function resetForm() { editing = null; const f = $('#pf'); f.reset(); f.date.value = today(); $('#ftitle').replaceChildren('Ajouter un ', h('span', {}, 'coupon')); $('#fcancel').classList.add('hidden'); }
$('#fcancel').addEventListener('click', resetForm);
$('#pf').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, m = $('#fmsg');
  try {
    const body = { category: f.category.value, date: f.date.value, title: f.title.value, description: f.description.value, visible: f.visible.checked };
    const img = await readImage(f.file.files[0]); if (img) body.image = img;
    const r = editing ? await api('/api/admin/predictions/' + editing, { method: 'PUT', body }) : await api('/api/admin/predictions', { method: 'POST', body });
    if (!r.ok) return say(m, r.data.error || 'Erreur', false);
    say(m, 'Coupon enregistré ✔', true); resetForm(); loadPreds();
  } catch (x) { say(m, x.message, false); }
});

async function loadPreds() {
  const r = await api('/api/admin/predictions'), tb = $('#plist'); tb.replaceChildren();
  for (const p of r.data.items || []) {
    const sel = h('select', { onchange: async () => { const note = sel.value === 'pending' ? '' : prompt('Note de résultat (ex : score final, facultatif)', p.resultNote) ?? p.resultNote; await api('/api/admin/predictions/' + p.id, { method: 'PUT', body: { result: sel.value, resultNote: note } }); loadPreds(); } },
      ...Object.entries(RES).map(([k, v]) => h('option', { value: k, selected: k === p.result }, v)));
    tb.append(h('tr', {}, h('td', {}, fmtDate(p.date)), h('td', {}, CAT[p.category]), h('td', {}, p.title, p.hasImage ? ' 🖼' : ''),
      h('td', {}, h('button', { class: 'btn small ' + (p.visible ? '' : 'ghost'), onclick: async () => { await api('/api/admin/predictions/' + p.id, { method: 'PUT', body: { visible: !p.visible } }); loadPreds(); } }, p.visible ? 'Publié' : 'Masqué')),
      h('td', {}, sel),
      h('td', {}, h('div', { class: 'row' },
        h('button', { class: 'btn small ghost', onclick: () => edit(p.id) }, 'Modifier'),
        h('button', { class: 'btn small danger', onclick: async () => { if (confirm('Supprimer définitivement ?')) { await api('/api/admin/predictions/' + p.id, { method: 'DELETE', headers: { 'content-type': 'application/json' } }); loadPreds(); } } }, 'Suppr.')))));
  }
  if (!tb.children.length) tb.append(h('tr', {}, h('td', { colspan: 6 }, 'Aucun pronostic.')));
}
async function edit(id) {
  const r = await api('/api/admin/predictions/' + id), p = r.data.item, f = $('#pf');
  editing = id; f.category.value = p.category; f.date.value = p.date; f.title.value = p.title; f.description.value = p.description; f.visible.checked = p.visible;
  $('#ftitle').replaceChildren('Modifier le ', h('span', {}, 'coupon')); $('#fcancel').classList.remove('hidden'); say($('#fmsg'), 'Choisis une nouvelle image seulement pour remplacer l\'actuelle.', true); scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadProofs() {
  const r = await api('/api/admin/proofs'), tb = $('#rlist'); tb.replaceChildren();
  const label = { pending: 'En attente', approved: 'Validée', rejected: 'Refusée' };
  for (const p of r.data.items || []) {
    tb.append(h('tr', {}, h('td', {}, new Date(p.createdAt).toLocaleString('fr-FR')), h('td', {}, p.partner), h('td', {}, p.account), h('td', {}, p.contact), h('td', {}, label[p.status]),
      h('td', {}, h('div', { class: 'row' },
        h('button', { class: 'btn small ghost', onclick: () => viewProof(p.id) }, 'Voir'),
        p.status === 'pending' ? [h('button', { class: 'btn small', onclick: () => decide(p.id, 'approve') }, 'Valider'), h('button', { class: 'btn small danger', onclick: () => decide(p.id, 'reject') }, 'Refuser')] : ''))));
  }
  if (!tb.children.length) tb.append(h('tr', {}, h('td', { colspan: 6 }, 'Aucune preuve reçue.')));
}
async function viewProof(id) {
  const r = await api('/api/admin/proofs/' + id), p = r.data.item;
  $('#proofview').replaceChildren(h('div', { class: 'pred' }, h('strong', {}, p.partner + ' – ' + p.account), p.note ? h('p', {}, p.note) : '', h('img', { class: 'shot', src: p.image, alt: 'Preuve' })));
}
async function decide(id, decision) {
  if (!confirm(decision === 'approve' ? 'Valider cette preuve et débloquer le visiteur ?' : 'Refuser cette preuve ?')) return;
  await api('/api/admin/proofs/' + id + '/decision', { method: 'POST', body: { decision } }); $('#proofview').replaceChildren(); loadProofs();
}
start();
