// BETZONE – MODE DÉMO LOCAL (uniquement quand le site est ouvert en double-clic : adresse file://).
// Il imite le serveur dans le navigateur pour tester l'affichage SANS installer Node.js.
// Sur le vrai site (http/https), ce fichier ne fait RIEN : c'est src/worker.js qui travaille.
// ⚠ Pas de vraie sécurité ici : mot de passe de démo « demo », données stockées dans ce navigateur seulement.
(function () {
  if (location.protocol !== 'file:') return;
  const FREE = 5, CATS = ['football-reel', 'fifa-virtuel', 'apple-of-fortune', 'crash'], RES = ['pending', 'won', 'lost', 'void'], PARTNERS = ['1xBet', 'MelBet', 'WinWin Bet'];
  const mem = {};
  const get = (k, d) => { try { const v = localStorage.getItem('bzdemo:' + k); return v ? JSON.parse(v) : d; } catch (e) { return k in mem ? mem[k] : d; } };
  const set = (k, v) => { mem[k] = v; try { localStorage.setItem('bzdemo:' + k, JSON.stringify(v)); } catch (e) { /* mémoire seulement */ } };
  const rid = () => Math.random().toString(16).slice(2, 10) + Math.random().toString(16).slice(2, 10);
  const code = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from({ length: 12 }, () => a[Math.floor(Math.random() * a.length)]).join(''); };
  const R = (data, status = 200) => ({ ok: status < 400, status, data });
  const E = (m, s = 400) => R({ error: m }, s);
  const meta = p => ({ id: p.id, category: p.category, title: p.title, date: p.date, result: p.result, resultNote: p.resultNote || '', hasImage: !!p.image });
  const goodImg = s => typeof s === 'string' && /^data:image\/(png|jpeg|gif|webp);base64,/.test(s) && s.length <= 1500000;

  if (!get('seeded', false)) { // 1 exemple par catégorie, pour voir l'affichage
    const today = new Date().toISOString().slice(0, 10);
    set('preds', CATS.map(c => ({ id: rid(), category: c, title: 'Exemple de démonstration', description: 'Ceci est un exemple affiché en mode démo. Ce n\'est pas un vrai pronostic et rien n\'est garanti.', date: today, visible: true, result: 'pending', resultNote: '', image: null })));
    set('seeded', true);
  }
  const status = () => { const v = get('visitor', { opened: [], unlocked: false }); return { free: FREE, used: v.opened.length, remaining: Math.max(0, FREE - v.opened.length), unlocked: v.unlocked }; };
  const isAdmin = () => get('admin', false) === true;

  window.BZ_DEMO = async function (path, { method = 'GET', body } = {}) {
    body = body || {}; const q = new URLSearchParams(path.split('?')[1] || ''); path = path.split('?')[0];
    const preds = get('preds', []), proofs = get('proofs', []); let m;
    // ---- public
    if (path === '/api/status') return R(status());
    if (path === '/api/predictions' && method === 'GET') {
      const v = get('visitor', { opened: [] }), cat = q.get('category');
      const items = preds.filter(p => p.visible && (!cat || p.category === cat)).sort((a, b) => b.date.localeCompare(a.date)).map(p => ({ ...meta(p), opened: v.opened.includes(p.id) }));
      return R({ status: status(), items });
    }
    if ((m = path.match(/^\/api\/predictions\/(\w+)$/))) {
      const p = preds.find(x => x.id === m[1]); if (!p || !p.visible) return E('Introuvable', 404);
      const v = get('visitor', { opened: [], unlocked: false }), already = v.opened.includes(p.id);
      if (!already && !v.unlocked) { if (v.opened.length >= FREE) return R({ error: 'locked', status: status() }, 402); v.opened.push(p.id); set('visitor', v); }
      return R({ item: { ...meta(p), description: p.description, image: p.image }, status: status() });
    }
    if (path === '/api/proofs' && method === 'POST') {
      if (!PARTNERS.includes(body.partner)) return E('Partenaire invalide');
      if (!String(body.account || '').trim() || !String(body.contact || '').trim()) return E('Identifiant de compte et contact requis');
      if (/mot de passe|password|mdp/i.test(String(body.note || '') + body.account)) return E("N'envoie jamais de mot de passe.");
      if (!goodImg(body.image)) return E("Une capture d'écran valide est requise");
      if (proofs.some(r => r.status === 'pending')) return E('Une preuve est déjà en attente de vérification.');
      proofs.push({ id: rid(), partner: body.partner, account: body.account, contact: body.contact, note: body.note || '', image: body.image, status: 'pending', createdAt: new Date().toISOString() }); set('proofs', proofs);
      return R({ ok: true });
    }
    if (path === '/api/proofs/mine') { const r = proofs.slice().reverse()[0]; return R({ status: status(), proof: r ? { status: r.status, partner: r.partner, code: r.status === 'approved' ? r.code : null } : null }); }
    if (path === '/api/redeem') {
      const c = String(body.code || '').trim().toUpperCase(); if (!proofs.some(r => r.status === 'approved' && r.code === c)) return E('Code invalide', 404);
      set('visitor', { ...get('visitor', { opened: [] }), unlocked: true }); return R({ ok: true });
    }
    // ---- admin (démo : mot de passe « demo »)
    if (path === '/api/admin/login') { if (body.password !== 'demo') return E('Mot de passe incorrect (en démo : demo)', 401); set('admin', true); return R({ ok: true }); }
    if (!isAdmin()) return E('Non autorisé', 401);
    if (path === '/api/admin/me') return R({ ok: true });
    if (path === '/api/admin/logout') { set('admin', false); return R({ ok: true }); }
    if (path === '/api/admin/predictions' && method === 'GET') return R({ items: preds.slice().sort((a, b) => b.date.localeCompare(a.date)).map(p => ({ ...meta(p), visible: p.visible })) });
    if (path === '/api/admin/predictions' && method === 'POST') {
      if (!CATS.includes(body.category)) return E('Catégorie invalide'); if (!String(body.title || '').trim()) return E('Titre requis'); if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || '')) return E('Date invalide');
      if (body.image && !goodImg(body.image)) return E('Image invalide ou trop lourde');
      const p = { id: rid(), category: body.category, title: body.title.trim(), description: body.description || '', date: body.date, visible: body.visible === true, result: 'pending', resultNote: '', image: body.image || null };
      preds.push(p); set('preds', preds); return R({ item: meta(p) });
    }
    if ((m = path.match(/^\/api\/admin\/predictions\/(\w+)$/))) {
      const i = preds.findIndex(x => x.id === m[1]); if (i < 0) return E('Introuvable', 404);
      if (method === 'GET') return R({ item: preds[i] });
      if (method === 'DELETE') { preds.splice(i, 1); set('preds', preds); return R({ ok: true }); }
      if (method === 'PUT') {
        if ('result' in body && !RES.includes(body.result)) return E('Résultat invalide');
        if (body.image && !goodImg(body.image)) return E('Image invalide ou trop lourde');
        Object.assign(preds[i], Object.fromEntries(['category', 'title', 'description', 'date', 'visible', 'result', 'resultNote', 'image'].filter(k => k in body).map(k => [k, body[k]])));
        set('preds', preds); return R({ item: meta(preds[i]) });
      }
    }
    if (path === '/api/admin/proofs' && method === 'GET') return R({ items: proofs.slice().reverse().map(({ image, ...r }) => r) });
    if ((m = path.match(/^\/api\/admin\/proofs\/(\w+)(\/decision)?$/))) {
      const r = proofs.find(x => x.id === m[1]); if (!r) return E('Introuvable', 404);
      if (!m[2]) return R({ item: r });
      if (body.decision === 'approve') { r.status = 'approved'; r.code = r.code || code(); set('visitor', { ...get('visitor', { opened: [] }), unlocked: true }); }
      else if (body.decision === 'reject') r.status = 'rejected'; else return E('Décision invalide');
      set('proofs', proofs); return R({ ok: true, status: r.status, code: r.code || null });
    }
    return E('Route inconnue', 404);
  };
})();
