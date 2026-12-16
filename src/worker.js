// BETZONE - Worker Cloudflare : API + protection admin. Les fichiers du dossier /public sont servis tels quels.
const CATS = ['football-reel', 'fifa-virtuel', 'apple-of-fortune', 'crash'];
const RESULTS = ['pending', 'won', 'lost', 'void'];
const PARTNERS = ['1xBet', 'MelBet', 'WinWin Bet'];
const FREE_LIMIT = 5;
const MAX_IMG = 1_500_000; // caractères max d'une image encodée
const enc = new TextEncoder();

const json = (d, s = 200, h = {}) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store', ...h } });
const err = (m, s = 400) => json({ error: m }, s);
const rid = (n = 12) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const code = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return [...crypto.getRandomValues(new Uint8Array(12))].map(b => a[b % a.length]).join(''); };
const cookies = r => Object.fromEntries((r.headers.get('cookie') || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, v.join('=')]));
const cookie = (n, v, age, url) => `${n}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}`;

async function hmac(secret, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const safeEq = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };

async function isAdmin(req, env) {
  if (!env.SESSION_SECRET) return false;
  const [exp, sig] = (cookies(req).bz_admin || '').split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEq(sig, await hmac(env.SESSION_SECRET, 'admin.' + exp));
}

const getJ = async (env, k) => { const v = await env.BETZONE_KV.get(k); return v ? JSON.parse(v) : null; };
const putJ = (env, k, v, o) => env.BETZONE_KV.put(k, JSON.stringify(v), o);
async function listAll(env, prefix) {
  const out = []; let cursor;
  do {
    const r = await env.BETZONE_KV.list({ prefix, cursor, limit: 1000 });
    for (const k of r.keys) { const v = await getJ(env, k.name); if (v) out.push(v); }
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor && out.length < 1000);
  return out;
}

function cleanImage(s) {
  if (!s) return null;
  if (typeof s !== 'string' || !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(s) || s.length > MAX_IMG) return false;
  return s;
}
function cleanPrediction(b, partial = false) {
  const o = {};
  if (!partial || 'category' in b) { if (!CATS.includes(b.category)) return { e: 'Catégorie invalide' }; o.category = b.category; }
  if (!partial || 'title' in b) { const t = String(b.title || '').trim(); if (!t || t.length > 120) return { e: 'Titre requis (120 caractères max)' }; o.title = t; }
  if (!partial || 'description' in b) { const d = String(b.description || '').trim(); if (d.length > 5000) return { e: 'Description trop longue' }; o.description = d; }
  if (!partial || 'date' in b) { const d = String(b.date || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { e: 'Date invalide (AAAA-MM-JJ)' }; o.date = d; }
  if ('visible' in b) o.visible = b.visible === true;
  if ('result' in b) { if (!RESULTS.includes(b.result)) return { e: 'Résultat invalide' }; o.result = b.result; }
  if ('resultNote' in b) o.resultNote = String(b.resultNote || '').trim().slice(0, 500);
  return { o };
}
const meta = p => ({ id: p.id, category: p.category, title: p.title, date: p.date, result: p.result, resultNote: p.resultNote || '', hasImage: !!p.hasImage });

async function createPrediction(env, b, forceHidden) {
  const { o, e } = cleanPrediction(b);
  if (e) return { e };
  const img = cleanImage(b.image);
  if (img === false) return { e: 'Image invalide ou trop lourde (PNG/JPG/GIF/WebP, 1,5 Mo max)' };
  const id = rid(8);
  const p = { result: 'pending', resultNote: '', ...o, id, visible: forceHidden ? false : b.visible === true, hasImage: !!img, createdAt: new Date().toISOString() };
  await putJ(env, 'p:' + id, p);
  if (img) await env.BETZONE_KV.put('i:' + id, img);
  return { p };
}

async function visitor(req, env, url) {
  let vid = cookies(req).bz_vid, fresh = false;
  if (!/^[a-f0-9]{24}$/.test(vid || '')) { vid = rid(12); fresh = true; }
  const state = (await getJ(env, 'v:' + vid)) || { opened: [], unlocked: false };
  const setCookie = fresh ? { 'set-cookie': cookie('bz_vid', vid, 31536000, url) } : {};
  return { vid, state, setCookie };
}

async function handlePublic(req, env, url, path) {
  const v = await visitor(req, env, url);
  const H = v.setCookie;
  const status = { free: FREE_LIMIT, used: v.state.opened.length, remaining: Math.max(0, FREE_LIMIT - v.state.opened.length), unlocked: v.state.unlocked };

  if (path === '/api/status' && req.method === 'GET') return json(status, 200, H);

  if (path === '/api/predictions' && req.method === 'GET') {
    const cat = url.searchParams.get('category');
    let list = (await listAll(env, 'p:')).filter(p => p.visible && (!cat || p.category === cat));
    list.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
    return json({ status, items: list.map(p => ({ ...meta(p), opened: v.state.opened.includes(p.id) })) }, 200, H);
  }

  let m = path.match(/^\/api\/predictions\/([a-f0-9]{16})$/);
  if (m && req.method === 'GET') {
    const p = await getJ(env, 'p:' + m[1]);
    if (!p || !p.visible) return err('Introuvable', 404);
    const already = v.state.opened.includes(p.id);
    if (!already && !v.state.unlocked) {
      if (v.state.opened.length >= FREE_LIMIT) return json({ error: 'locked', status }, 402, H);
    }
    if (!already && !v.state.unlocked) { v.state.opened.push(p.id); await putJ(env, 'v:' + v.vid, v.state); }
    const image = p.hasImage ? await env.BETZONE_KV.get('i:' + p.id) : null;
    const st = { ...status, used: v.state.opened.length, remaining: Math.max(0, FREE_LIMIT - v.state.opened.length) };
    return json({ item: { ...meta(p), description: p.description, image }, status: st }, 200, H);
  }

  if (path === '/api/proofs' && req.method === 'POST') {
    const b = await req.json().catch(() => null);
    if (!b) return err('Requête invalide');
    if (!PARTNERS.includes(b.partner)) return err('Partenaire invalide');
    const account = String(b.account || '').trim(), contact = String(b.contact || '').trim();
    if (!account || account.length > 100 || !contact || contact.length > 100) return err('Identifiant de compte et contact requis');
    if (/mot de passe|password|mdp/i.test(String(b.note || '') + account)) return err('N\'envoie jamais de mot de passe.');
    const image = cleanImage(b.image);
    if (!image) return err('Une capture d\'écran valide est requise (PNG/JPG/WebP, 1,5 Mo max)');
    const mine = (await listAll(env, 'r:')).filter(r => r.vid === v.vid);
    if (mine.some(r => r.status === 'pending')) return err('Une preuve est déjà en attente de vérification.');
    if (mine.length >= 5) return err('Trop de demandes. Contacte l\'administrateur.');
    const id = rid(8);
    await putJ(env, 'r:' + id, { id, vid: v.vid, partner: b.partner, account, contact, note: String(b.note || '').slice(0, 500), image, status: 'pending', createdAt: new Date().toISOString() });
    return json({ ok: true }, 200, H);
  }

  if (path === '/api/proofs/mine' && req.method === 'GET') {
    const mine = (await listAll(env, 'r:')).filter(r => r.vid === v.vid).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return json({ status, proof: mine ? { status: mine.status, partner: mine.partner, code: mine.status === 'approved' ? mine.code : null } : null }, 200, H);
  }

  if (path === '/api/redeem' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const c = String(b.code || '').trim().toUpperCase();
    const rl = 'rl:redeem:' + v.vid, n = Number(await env.BETZONE_KV.get(rl)) || 0;
    if (n >= 10) return err('Trop d\'essais, réessaie plus tard.', 429);
    await env.BETZONE_KV.put(rl, String(n + 1), { expirationTtl: 3600 });
    const hit = /^[A-Z0-9]{12}$/.test(c) && await getJ(env, 'c:' + c);
    if (!hit) return err('Code invalide', 404);
    v.state.unlocked = true; await putJ(env, 'v:' + v.vid, v.state);
    return json({ ok: true }, 200, H);
  }
  return null;
}

async function handleAdmin(req, env, url, path) {
  if (path === '/api/admin/login' && req.method === 'POST') {
    if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return err('Administrateur non configuré (secrets manquants).', 500);
    const ip = req.headers.get('cf-connecting-ip') || 'x', rl = 'rl:login:' + ip, n = Number(await env.BETZONE_KV.get(rl)) || 0;
    if (n >= 5) return err('Trop de tentatives. Réessaie dans 15 minutes.', 429);
    const b = await req.json().catch(() => ({}));
    const ok = safeEq(await hmac(env.SESSION_SECRET, 'pw.' + String(b.password || '')), await hmac(env.SESSION_SECRET, 'pw.' + env.ADMIN_PASSWORD));
    if (!ok) { await env.BETZONE_KV.put(rl, String(n + 1), { expirationTtl: 900 }); return err('Mot de passe incorrect', 401); }
    const exp = Date.now() + 12 * 3600 * 1000;
    return json({ ok: true }, 200, { 'set-cookie': cookie('bz_admin', exp + '.' + await hmac(env.SESSION_SECRET, 'admin.' + exp), 43200, url) });
  }
  if (!(await isAdmin(req, env))) return err('Non autorisé', 401);
  if (req.method !== 'GET' && !(req.headers.get('content-type') || '').includes('application/json')) return err('Type de contenu invalide', 415);

  if (path === '/api/admin/me') return json({ ok: true });
  if (path === '/api/admin/logout') return json({ ok: true }, 200, { 'set-cookie': cookie('bz_admin', '', 0, url) });

  if (path === '/api/admin/predictions' && req.method === 'GET') {
    const list = (await listAll(env, 'p:')).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
    return json({ items: list.map(p => ({ ...meta(p), visible: p.visible })) });
  }
  if (path === '/api/admin/predictions' && req.method === 'POST') {
    const b = await req.json().catch(() => null); if (!b) return err('Requête invalide');
    const r = await createPrediction(env, b, false); return r.e ? err(r.e) : json({ item: meta(r.p) });
  }
  let m = path.match(/^\/api\/admin\/predictions\/([a-f0-9]{16})$/);
  if (m) {
    const p = await getJ(env, 'p:' + m[1]); if (!p) return err('Introuvable', 404);
    if (req.method === 'GET') return json({ item: { ...p, image: p.hasImage ? await env.BETZONE_KV.get('i:' + p.id) : null } });
    if (req.method === 'DELETE') { await env.BETZONE_KV.delete('p:' + p.id); await env.BETZONE_KV.delete('i:' + p.id); return json({ ok: true }); }
    if (req.method === 'PUT') {
      const b = await req.json().catch(() => null); if (!b) return err('Requête invalide');
      const { o, e } = cleanPrediction(b, true); if (e) return err(e);
      if ('image' in b) {
        if (b.image === null) { await env.BETZONE_KV.delete('i:' + p.id); o.hasImage = false; }
        else { const img = cleanImage(b.image); if (!img) return err('Image invalide ou trop lourde'); await env.BETZONE_KV.put('i:' + p.id, img); o.hasImage = true; }
      }
      const np = { ...p, ...o }; await putJ(env, 'p:' + p.id, np); return json({ item: meta(np) });
    }
  }
  if (path === '/api/admin/proofs' && req.method === 'GET') {
    const list = (await listAll(env, 'r:')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return json({ items: list.map(({ image, vid, ...r }) => r) });
  }
  m = path.match(/^\/api\/admin\/proofs\/([a-f0-9]{16})(\/decision)?$/);
  if (m) {
    const r = await getJ(env, 'r:' + m[1]); if (!r) return err('Introuvable', 404);
    if (!m[2] && req.method === 'GET') return json({ item: { ...r, vid: undefined } });
    if (m[2] && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      if (b.decision === 'approve') {
        r.status = 'approved'; r.code = r.code || code();
        await putJ(env, 'c:' + r.code, { proof: r.id });
        const vs = (await getJ(env, 'v:' + r.vid)) || { opened: [], unlocked: false };
        vs.unlocked = true; await putJ(env, 'v:' + r.vid, vs);
      } else if (b.decision === 'reject') r.status = 'rejected';
      else return err('Décision invalide');
      await putJ(env, 'r:' + r.id, r); return json({ ok: true, status: r.status, code: r.code || null });
    }
  }
  return err('Route inconnue', 404);
}


const AUTO_CATEGORIES = ['fifa-virtuel', 'apple-of-fortune', 'crash'];
const AUTO_TOPICS = {
  'fifa-virtuel': [
    'Comment lire les cotes sans inventer de match ni de résultat',
    'Comprendre la variance des matchs FIFA virtuels',
    'Éviter les décisions impulsives pendant une session',
    'Gérer son budget sur les jeux virtuels'
  ],
  'apple-of-fortune': [
    'Comprendre le caractère aléatoire des cases',
    'Fixer une limite de perte avant une session',
    'Pourquoi aucune méthode ne garantit une case sûre',
    'Savoir faire une pause et arrêter une session'
  ],
  'crash': [
    'Pourquoi le prochain multiplicateur est imprévisible',
    'Fixer une limite de perte et respecter son budget',
    'Éviter de poursuivre les pertes',
    'Comprendre pourquoi les manches sont indépendantes'
  ]
};

async function publishAutomaticAnalysis(env, category, hourSlot) {
  const marker = 'auto:published:' + category + ':' + hourSlot;
  if (await env.BETZONE_KV.get(marker)) return;
  const topics = AUTO_TOPICS[category];
  const topic = topics[hourSlot % topics.length];
  const date = new Date(hourSlot * 3600000).toISOString().slice(0, 10);
  const generated = await env.AI.run('@cf/google/gemma-4-26b-a4b-it', {
    messages: [
      { role: 'system', content: 'Tu es le rédacteur pédagogique de BETZONE. Tu écris en français clair, sans promesse de gain. Tu ne prétends jamais prédire un jeu aléatoire.' },
      { role: 'user', content: 'Rédige une publication courte et originale pour la catégorie ' + category + '. Sujet : ' + topic + '. Retourne uniquement un objet JSON avec les champs title (titre de 5 à 12 mots) et description (120 à 220 mots). Règles impératives : ne cite aucun match, aucune équipe, aucune cote réelle, aucun multiplicateur à venir, aucun chiffre statistique inventé. Pour FIFA virtuel, ne crée pas de faux matchs ou résultats. Pour Apple of Fortune et Crash, explique que les résultats sont aléatoires et non prévisibles. Donne des conseils de prudence et de gestion du budget, sans inciter à augmenter les mises. Termine par : « Analyse informative, sans garantie de résultat. Jouez de manière responsable. »' }
    ],
    max_tokens: 300,
    temperature: 0.7
  });

  let raw = String(generated?.response || '').trim();
  raw = raw.replace(/^\x60\x60\x60(?:json)?\s*/i, '').replace(/\s*\x60\x60\x60$/, '');
  let data;
  try { data = JSON.parse(raw); } catch { data = { title: '', description: raw }; }
  const title = String(data.title || '').trim().slice(0, 120);
  const description = String(data.description || '').trim().slice(0, 5000);
  if (!title || description.length < 80) throw new Error('Réponse IA incomplète pour ' + category);

  const created = await createPrediction(env, { category, title, description, date, visible: true }, false);
  if (created.e) throw new Error(created.e);
  await env.BETZONE_KV.put(marker, created.p.id, { expirationTtl: 259200 });
}

export default {
  async scheduled(controller, env, ctx) {
    if (!env.BETZONE_KV || !env.AI) return;
    const hourSlot = Math.floor(controller.scheduledTime / 3600000);
    for (const category of AUTO_CATEGORIES) {
      try { await publishAutomaticAnalysis(env, category, hourSlot); }
      catch (e) { console.error('BETZONE auto-publication error:', category, e?.message || e); }
    }
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '') || '/';
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);
    if (!env.BETZONE_KV) return err('Stockage KV non configuré', 500);
    try {
      if (path === '/api/ingest' && req.method === 'POST') { // pour l'automatisation future : crée des brouillons MASQUÉS
        if (!env.INGEST_KEY || !safeEq(req.headers.get('x-api-key') || '', env.INGEST_KEY)) return err('Non autorisé', 401);
        const b = await req.json().catch(() => null); if (!b) return err('Requête invalide');
        const r = await createPrediction(env, b, true); return r.e ? err(r.e) : json({ item: meta(r.p), note: 'Créé masqué : à valider dans /admin/' });
      }
      const r = path.startsWith('/api/admin/') ? await handleAdmin(req, env, url, path) : await handlePublic(req, env, url, path);
      return r || err('Route inconnue', 404);
    } catch (e) { return err('Erreur serveur', 500); }
  },
};
