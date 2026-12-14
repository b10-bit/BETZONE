# BETZONE – Guide d'installation (débutant)

## Structure
```
betzone/
├─ wrangler.jsonc        ← configuration Cloudflare (1 ligne à modifier : l'ID KV)
├─ package.json
├─ src/worker.js         ← le « serveur » : API, quota gratuit, admin sécurisé
└─ public/               ← le site visible
   ├─ index.html, football-reel.html, fifa-virtuel.html,
   │  apple-of-fortune.html, crash.html, debloquer.html
   ├─ admin/index.html   ← espace administrateur (/admin/)
   ├─ css/style.css      ← couleurs et design (variables en haut du fichier)
   ├─ js/app.js, unlock.js, admin.js
   ├─ js/demo-api.js     ← MODE DÉMO local (double-clic), inactif sur le vrai site
   ├─ js/config.js       ← TES liens partenaires (1xBet, MelBet, WinWin Bet)
   └─ images/            ← les 5 GIF
```

## Étape 0 – Voir le site sur ton PC, SANS rien installer (Node.js inutile)
1. **Décompresse le ZIP** (clic droit → Extraire tout). Ne travaille pas depuis l'aperçu du ZIP.
2. Ouvre le dossier `public` et fais un **double-clic sur `index.html`** (Chrome, Edge ou Firefox).
3. Tu vois tout le site : design, GIF, 4 catégories, déblocage, admin (`public/admin/index.html`, mot de passe de démo : **demo**).

Un bandeau jaune « MODE DÉMO LOCAL » s'affiche : les données restent dans ton navigateur et **la sécurité n'est pas réelle**. C'est uniquement pour tester l'affichage et le parcours. Le vrai serveur sécurisé (quota côté serveur, mot de passe admin protégé) ne fonctionne qu'une fois déployé sur Cloudflare (étapes 1 à 5) : tu n'as **pas besoin de Node.js** pour cela, Cloudflare construit le site pour toi.

## Étape 1 – Créer les comptes (gratuits)
1. Compte GitHub : https://github.com
2. Compte Cloudflare : https://dash.cloudflare.com (le plan gratuit suffit ; ne choisis aucune option payante).

## Étape 2 – Mettre le projet sur GitHub
1. Sur GitHub : **New repository** → nom `betzone` → **Private** → Create.
2. Clique **uploading an existing file**, glisse TOUT le contenu du dossier `betzone` (dossiers `src` et `public` inclus, avec `wrangler.jsonc` et `package.json`), puis **Commit changes**.

## Étape 3 – Créer le stockage (KV, gratuit)
1. Cloudflare → **Storage & Databases → KV → Create** → nom `betzone-kv`.
2. Copie l'**ID** du namespace.
3. Dans GitHub, ouvre `wrangler.jsonc`, remplace `REMPLACE_PAR_TON_ID_KV` par cet ID, puis Commit.

## Étape 4 – Déployer
1. Cloudflare → **Workers & Pages → Create → Import a repository (GitHub)** → choisis `betzone`.
2. Nom du Worker : `betzone` (même nom que dans `wrangler.jsonc`). Commande de déploiement par défaut : `npx wrangler deploy`. Clique **Deploy**.
3. Ton site est en ligne sur `https://betzone.<ton-compte>.workers.dev`.

## Étape 5 – Définir les secrets (OBLIGATOIRE pour l'admin)
Worker `betzone` → **Settings → Variables and Secrets → Add** → type **Secret** :
| Nom | Valeur |
|---|---|
| `ADMIN_PASSWORD` | un mot de passe long et unique |
| `SESSION_SECRET` | une longue phrase aléatoire (40+ caractères) |
| `INGEST_KEY` | (facultatif) clé pour l'automatisation future |

Puis **Deploy**. Va sur `/admin/` et connecte-toi. Sans ces secrets, l'admin refuse toute connexion.

## Utilisation
- **Ajouter un pronostic** : `/admin/` → formulaire (catégorie, titre, description, date, image/GIF/capture de coupon). Coche « Publier » ou laisse masqué.
- **Résultat** : dans la liste, change le menu « Résultat » (Gagné / Perdu / Annulé).
- **Preuves de déblocage** : section en bas de l'admin → « Voir », puis **Valider** ou **Refuser**. À la validation, le visiteur est débloqué et reçoit un code de récupération (pour ses autres appareils).
- **Liens partenaires** : édite `public/js/config.js`.
- **Couleurs** : variables `--neon`, `--bg` en haut de `public/css/style.css`.

## Test du VRAI serveur sur ton ordinateur (facultatif, avancé)
Seulement si tu veux tester le serveur sécurisé en local : installe Node.js (https://nodejs.org, version LTS), puis dans le dossier : `npm install`, copie `.dev.vars.example` en `.dev.vars` (mets un mot de passe), puis `npm run dev` → http://localhost:8787

## Automatisation future (FIFA virtuel, Apple of Fortune, Crash)
L'endpoint `POST /api/ingest` (en-tête `x-api-key: <INGEST_KEY>`, JSON `category, title, description, date`) crée des pronostics **masqués** : tu relis et publies depuis l'admin. Aucune analyse automatique n'existe encore : il faudra écrire ce script (ou un cron Worker). Ne jamais présenter de statistiques inventées.

## Limites à connaître
- Le quota « 5 gratuits » est lié à un cookie du navigateur : un visiteur qui efface ses cookies ou change d'appareil retrouve 5 pronostics. Sans inscription, il n'existe pas de moyen parfait.
- Les images sont stockées dans KV (gratuit, 25 Mo max par valeur ; ~1000 écritures/jour en plan gratuit). Pour beaucoup d'images, il faudra R2 (nécessite une carte bancaire) : demande-moi d'abord.
- Le texte et l'image d'un pronostic sont protégés par le quota ; son titre, sa date et son résultat sont publics.
- Vérifie la législation sur les paris et la publicité de bookmakers dans ton pays, et lis les conditions d'affiliation de chaque partenaire.
