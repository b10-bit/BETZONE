const msg = (el, t, ok) => { el.textContent = t; el.className = 'msg ' + (ok ? 'ok' : 'ko'); };
async function refresh() {
  const r = await api('/api/proofs/mine'), s = $('#state');
  if (r.data.status?.unlocked) { s.replaceChildren('✅ Accès permanent actif sur cet appareil.'); }
  const p = r.data.proof;
  if (p?.status === 'pending') s.replaceChildren('⏳ Ta preuve (' + p.partner + ') est en attente de vérification.');
  if (p?.status === 'rejected') s.replaceChildren('❌ Ta dernière preuve a été refusée. Tu peux en renvoyer une.');
  if (p?.status === 'approved') s.replaceChildren('✅ Validé ! Code de récupération pour tes autres appareils : ', h('span', { class: 'code' }, p.code));
  if (!p && !r.data.status?.unlocked) s.textContent = 'Tu as utilisé tes 5 pronostics gratuits. Suis ces étapes pour un accès permanent gratuit.';
}
const partner = () => document.querySelector('input[name=partner]:checked').value;
function showLink() {
  const u = (window.BETZONE_PARTNERS || {})[partner()];
  $('#plink').classList.toggle('hidden', !u); $('#pnone').classList.toggle('hidden', !!u);
  if (u) $('#plink').href = u;
}
document.querySelectorAll('input[name=partner]').forEach(i => i.addEventListener('change', showLink)); showLink();

$('#proof').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, m = $('#pmsg'); m.textContent = '';
  try {
    const image = await readImage(f.file.files[0]);
    const r = await api('/api/proofs', { method: 'POST', body: { partner: partner(), account: f.account.value, contact: f.contact.value, note: f.note.value, image } });
    if (!r.ok) return msg(m, r.data.error || 'Erreur', false);
    msg(m, 'Preuve envoyée. Reviens plus tard : l\'administrateur la vérifiera.', true); f.reset(); refresh();
  } catch (x) { msg(m, x.message, false); }
});
$('#redeem').addEventListener('submit', async e => {
  e.preventDefault(); const r = await api('/api/redeem', { method: 'POST', body: { code: e.target.code.value } });
  msg($('#rmsg'), r.ok ? 'Accès permanent activé sur cet appareil !' : (r.data.error || 'Erreur'), r.ok); if (r.ok) refresh();
});
refresh();
