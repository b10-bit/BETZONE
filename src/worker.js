// BETZONE - Worker Cloudflare : API + protection admin. Les fichiers du dossier /public sont servis tels quels.
const CATS = ['football-reel', 'football-confiance', 'football-grosse-cote'];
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
    let list = (await listAll(env, 'p:')).filter(p => p.visible && CATS.includes(p.category) && (!cat || p.category === cat));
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
    const list = (await listAll(env, 'p:')).filter(p => CATS.includes(p.category)).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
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


const AUTO_CATEGORIES = []; // publication automatique désactivée : Apple of Fortune renvoie vers Telegram.
const AUTO_CONTENT = {
  'fifa-virtuel': [
    {
      title: 'FIFA virtuel : observer avant de décider',
      description: "Les rencontres FIFA virtuelles sont générées par un système informatique. Sans flux officiel de matchs et de données vérifiables, BETZONE ne publie pas de rencontre, de score ou de cote inventés. Avant toute décision, prenez le temps de lire les informations réellement affichées par la plateforme et gardez à l'esprit qu'un résultat passé ne garantit pas le suivant. Définissez à l'avance une limite de dépense que vous pouvez vous permettre de perdre. Ne misez jamais pour récupérer une perte et faites une pause si vous ressentez de la pression. Cette publication est un rappel de prudence, pas une sélection de pari ni une prédiction. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    },
    {
      title: 'FIFA virtuel : comprendre les limites des statistiques',
      description: "Les statistiques et les résultats précédents peuvent décrire ce qui s'est déjà produit, mais ils ne permettent pas d'affirmer avec certitude ce qui arrivera dans une prochaine rencontre virtuelle. BETZONE ne dispose pas ici d'un flux officiel permettant de vérifier les matchs en cours, les équipes ou les cotes des partenaires. Nous préférons donc ne pas inventer de données. Si vous consultez les informations d'un opérateur, vérifiez-les directement sur sa plateforme et ne confondez pas une tendance passée avec une garantie. Fixez un budget strict, évitez les mises impulsives et arrêtez-vous lorsque votre limite est atteinte. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    },
    {
      title: 'FIFA virtuel : garder le contrôle de son budget',
      description: "Une session de jeu virtuel peut s'enchaîner rapidement et donner envie de prendre des décisions précipitées. Avant de commencer, choisissez une somme maximale consacrée au divertissement et ne la dépassez pas. N'empruntez pas pour jouer, ne touchez pas à l'argent destiné aux dépenses essentielles et ne cherchez pas à compenser une perte par une mise plus élevée. Les informations disponibles peuvent être incomplètes ou changer rapidement ; vérifiez toujours les détails directement auprès de l'opérateur. BETZONE ne présente pas ce contenu comme un pronostic sur une rencontre précise. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    },
    {
      title: 'FIFA virtuel : ne pas confondre tendance et certitude',
      description: "Une série de victoires ou de défaites peut attirer l'attention, mais elle ne constitue pas une preuve qu'un résultat va se répéter. Les rencontres virtuelles dépendent du système de jeu et les données non vérifiées ne doivent pas être utilisées comme certitudes. En l'absence de données officielles en direct, BETZONE ne nomme aucun match et ne fournit aucune cote supposée. Prenez vos décisions sans précipitation, définissez une limite de temps et de dépense, puis respectez-la. Si le jeu cesse d'être un divertissement, faites une pause et demandez de l'aide. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    }
  ],
  'apple-of-fortune': [
    {
      title: 'Apple of Fortune : aucune case sûre à l’avance',
      description: "Apple of Fortune comporte des résultats aléatoires. Aucune méthode, suite de choix ou observation des manches précédentes ne permet de connaître avec certitude la prochaine case. Une série favorable ne rend pas automatiquement le prochain choix plus sûr. Méfiez-vous des systèmes qui promettent une réussite garantie ou prétendent révéler un schéma secret. Si vous choisissez de jouer, fixez avant la session une limite de dépense et une limite de temps. Ne poursuivez pas vos pertes et n'utilisez jamais l'argent nécessaire à vos besoins essentiels. Cette publication explique le risque ; elle ne prédit pas les cases. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    },
    {
      title: 'Apple of Fortune : se méfier des fausses méthodes',
      description: "Les conseils qui promettent de trouver à coup sûr les bonnes cases dans Apple of Fortune ne peuvent pas garantir le résultat d'un jeu aléatoire. Des captures d'écran, des suites de manches ou des témoignages ne prouvent pas qu'une méthode fonctionnera lors de votre prochaine session. Gardez un regard critique sur les prédictions présentées comme certaines. Le choix le plus prudent reste de ne pas jouer avec de l'argent que vous ne pouvez pas perdre. Si vous jouez, établissez une limite stricte à l'avance et arrêtez-vous dès qu'elle est atteinte. Aucun contenu BETZONE ne peut transformer un résultat aléatoire en certitude. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    },
    {
      title: 'Apple of Fortune : fixer ses limites avant la session',
      description: "Avant d'ouvrir une session Apple of Fortune, décidez du montant maximal que vous acceptez de consacrer au jeu et du temps que vous souhaitez y passer. Ces limites doivent être fixées avant de commencer, pas après une victoire ou une perte. N'augmentez pas votre mise pour tenter de récupérer ce qui a été perdu. Les résultats des cases sont aléatoires et les manches précédentes ne révèlent pas la prochaine. Si vous vous sentez frustré, pressé ou incapable de vous arrêter, fermez le jeu et faites une pause. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    },
    {
      title: 'Apple of Fortune : les manches passées ne prédisent pas',
      description: "Il est naturel de chercher des régularités après plusieurs manches, mais une séquence observée ne permet pas de connaître la prochaine issue d'Apple of Fortune. Les résultats sont aléatoires et aucune case ne peut être annoncée comme certaine à l'avance. Les tableaux, astuces ou prédictions diffusés en ligne doivent donc être considérés avec prudence, surtout lorsqu'ils promettent des gains. BETZONE ne prétend pas identifier une case gagnante. Jouer comporte un risque de perte ; choisissez de ne pas jouer si ce risque vous met en difficulté. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    }
  ],
  'crash': [
    {
      title: 'Crash : le prochain multiplicateur est imprévisible',
      description: "Dans un jeu Crash, le multiplicateur auquel une manche s'arrête ne peut pas être annoncé avec certitude à partir des manches précédentes. Une longue série de résultats bas ne signifie pas qu'un résultat élevé doit arriver ensuite. De même, un multiplicateur élevé ne garantit pas que la manche suivante sera similaire. Méfiez-vous des prédictions qui affirment connaître le prochain arrêt ou proposent une méthode infaillible. Si vous jouez, fixez un budget et une durée maximale avant de commencer. N'augmentez pas les mises pour récupérer une perte. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    },
    {
      title: 'Crash : ne pas poursuivre les pertes',
      description: "Après une perte dans un jeu Crash, il peut être tentant d'augmenter la mise pour essayer de retrouver rapidement son argent. Cette réaction peut aggraver les pertes et faire dépasser le budget prévu. Le résultat de la prochaine manche reste imprévisible : aucune série passée ne garantit un multiplicateur futur. La meilleure protection consiste à définir une limite de dépense avant de jouer, à ne jamais emprunter pour miser et à arrêter la session lorsque la limite est atteinte. Une pause est préférable à une décision prise sous le coup de l'émotion. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    },
    {
      title: 'Crash : comprendre les séries de résultats',
      description: "Les séries de multiplicateurs peuvent donner l'impression qu'un schéma se dessine, mais elles ne permettent pas de connaître le résultat de la prochaine manche. Les jeux Crash reposent sur un mécanisme aléatoire et les résultats futurs ne sont pas garantis par les observations passées. Les outils ou personnes qui promettent de prédire chaque manche doivent être abordés avec beaucoup de prudence. BETZONE ne publie pas de multiplicateur futur présenté comme certain. Gardez le jeu dans un cadre de divertissement, avec une limite de temps et d'argent définie à l'avance. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    },
    {
      title: 'Crash : définir une limite avant de jouer',
      description: "Le rythme rapide d'un jeu Crash peut rendre difficile le respect de son budget. Avant toute session, déterminez une somme maximale que vous pouvez perdre sans conséquence sur vos dépenses essentielles, puis arrêtez-vous lorsque cette limite est atteinte. Évitez de jouer lorsque vous êtes fatigué, contrarié ou sous pression. Aucun calcul basé uniquement sur les manches précédentes ne peut garantir le prochain multiplicateur. Ne considérez pas une victoire comme une raison d'augmenter automatiquement votre mise. Si le jeu devient difficile à contrôler, faites une pause et cherchez du soutien. Analyse informative, sans garantie de résultat. Jouez de manière responsable."
    }
  ]
};

async function publishAutomaticAnalysis(env, category, hourSlot) {
  const marker = 'auto:published:' + category + ':' + hourSlot;
  if (await env.BETZONE_KV.get(marker)) return;
  const entries = AUTO_CONTENT[category];
  if (!entries || !entries.length) return;
  const entry = entries[hourSlot % entries.length];
  const date = new Date(hourSlot * 3600000).toISOString().slice(0, 10);
  const created = await createPrediction(env, {
    category,
    title: entry.title,
    description: entry.description,
    date,
    visible: true
  }, false);
  if (created.e) throw new Error(created.e);
  await env.BETZONE_KV.put(marker, created.p.id, { expirationTtl: 259200 });
}

export default {
  async scheduled(controller, env, ctx) {
    if (!env.BETZONE_KV) return;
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
