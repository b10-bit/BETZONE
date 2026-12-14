// BETZONE – code partagé + affichage des pages de catégories
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs = {}, ...kids) { // crée un élément en toute sécurité (pas d'injection HTML)
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v); }
  for (const k of kids.flat()) e.append(k instanceof Node ? k : document.createTextNode(String(k ?? '')));
  return e;
}
async function api(path, opts = {}) {
  if (window.BZ_DEMO) return window.BZ_DEMO(path, { method: opts.method || 'GET', body: opts.body }); // ouverture locale (file://)
  const o = { credentials: 'same-origin', ...opts };
  if (opts.body && typeof opts.body !== 'string') { o.body = JSON.stringify(opts.body); o.headers = { 'content-type': 'application/json' }; }
  const r = await fetch(path, o);
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}
// Lit une image ; les JPG/PNG sont réduits (max 1100 px). Les GIF sont gardés tels quels (animation conservée, 1 Mo max).
function readImage(file) {
  return new Promise((res, rej) => {
    if (!file) return res(null);
    const fr = new FileReader();
    fr.onerror = () => rej(new Error('Lecture impossible'));
    fr.onload = () => {
      if (file.type === 'image/gif') return file.size > 1_000_000 ? rej(new Error('GIF trop lourd (1 Mo max)')) : res(fr.result);
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return rej(new Error('Format non supporté'));
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1100 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => rej(new Error('Image illisible'));
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
const RES = { pending: 'En attente', won: 'Gagné', lost: 'Perdu', void: 'Annulé' };
const fmtDate = d => { const [y, m, j] = d.split('-'); return `${j}/${m}/${y}`; };

(function categoryPage() {
  const cat = document.body.dataset.category;
  if (!cat) return;
  const list = $('#list'), counter = $('#counter');
  const setCounter = s => { counter.replaceChildren(s.unlocked ? h('b', {}, 'Accès permanent actif') : h('span', {}, 'Gratuits restants : ', h('b', {}, `${s.remaining}/${s.free}`))); };

  function lockedBox() {
    return h('div', { class: 'notice warn' }, h('strong', {}, 'Limite gratuite atteinte. '), 'Tu as utilisé tes 5 pronostics gratuits. ', h('a', { href: 'debloquer.html' }, 'Débloquer l\'accès permanent →'));
  }
  function card(p) {
    const body = h('div');
    const open = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      open.disabled = true;
      const r = await api('/api/predictions/' + p.id);
      if (r.status === 402) { body.replaceChildren(lockedBox()); open.remove(); return; }
      if (!r.ok) { open.disabled = false; body.replaceChildren(h('p', { class: 'msg ko' }, 'Erreur de chargement')); return; }
      setCounter(r.data.status); open.remove();
      const it = r.data.item;
      body.replaceChildren(it.description ? h('p', { class: 'desc' }, it.description) : '', it.image ? h('img', { class: 'shot', src: it.image, alt: 'Image du pronostic' }) : '');
    } }, p.opened ? 'Revoir' : 'Voir le pronostic');
    return h('article', { class: 'pred' },
      h('div', { class: 'top' }, h('strong', {}, p.title), h('span', { class: 'tag ' + p.result }, RES[p.result])),
      h('div', { class: 'date' }, 'Publié le ' + fmtDate(p.date)),
      p.resultNote ? h('div', { class: 'date' }, 'Résultat : ' + p.resultNote) : '',
      h('div', { style: 'margin-top:10px' }, open), body);
  }
  (async () => {
    const r = await api('/api/predictions?category=' + cat);
    if (!r.ok) return list.replaceChildren(h('p', { class: 'msg ko' }, 'Impossible de charger les pronostics.'));
    setCounter(r.data.status);
    list.replaceChildren(...(r.data.items.length ? r.data.items.map(card) : [h('p', { class: 'counter' }, 'Aucun pronostic publié pour le moment.')]));
  })();
})();

// Bandeau d'avertissement en mode démo local (jamais affiché sur le vrai site)
if (window.BZ_DEMO) document.addEventListener('DOMContentLoaded', () => {
  const b = h('div', { class: 'demo-banner' }, '🧪 MODE DÉMO LOCAL : les données restent dans ce navigateur et la sécurité n\'est pas réelle. Mot de passe admin de démo : « demo ». Le vrai site (Cloudflare) utilise un serveur sécurisé.');
  document.body.prepend(b);
});
