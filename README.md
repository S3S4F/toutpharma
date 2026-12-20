# 💊 ToutPharma

**Plateforme de vente d'équipements pharmaceutiques et médicaux** pour les pharmacies,
hôpitaux et cliniques (Dakar, Sénégal).

Le client parcourt le catalogue, constitue son panier et envoie sa demande : elle est
**enregistrée en base**, un **bon de commande PDF** est généré côté serveur, et un
message **WhatsApp pré-rempli** (avec le lien du PDF) part vers la pharmacie.
Modèle B2B « tout sur devis » : aucun prix n'est affiché au client — vous recontactez
chaque client avec un devis personnalisé.

[![CI](https://github.com/S3S4F/toutpharma/actions/workflows/ci.yml/badge.svg)](https://github.com/S3S4F/toutpharma/actions/workflows/ci.yml)

---

## 📦 Contenu du dépôt

| Dossier | Rôle | Stack |
|---|---|---|
| [`toutpharma/`](toutpharma/) | Site vitrine + boutique + **administration** | React 18, Vite, Tailwind CSS |
| [`toutpharma-backend/`](toutpharma-backend/) | API REST | Node.js, Express, SQLite |
| [`docs/`](docs/) | Spécifications et plans | — |

> Une refonte Next.js/PostgreSQL avait été amorcée : elle est conservée sur la
> branche [`feat/toutpharma-v2`](https://github.com/S3S4F/toutpharma/tree/feat/toutpharma-v2)
> comme référence pour une future migration.

---

## ✨ Fonctionnalités

### Côté client (boutique)
- 🛍️ **Catalogue** d'équipements médicaux par catégories, avec filtres et recherche
- 🔎 **Fiche produit** (`/equipements/:id`) : référence fabricant, unité de vente,
  description complète, **fiche technique PDF** téléchargeable
- 📋 **Tout sur devis** : aucun prix affiché, flexibilité tarifaire totale
- 🛒 **Panier de demande** : quantités, coordonnées (nom + téléphone)
- ✅ **Commande fiable** : enregistrée en base *avant* l'envoi WhatsApp — aucune
  demande perdue, numéro séquentiel `CMD-AAAA-NNNN`
- 🔁 **Recommander** en 1 clic : les dernières commandes sont gardées dans le
  navigateur du client (aucun compte, rien côté serveur), coordonnées pré-remplies
- 📄 **Bon de commande PDF** généré côté serveur (avec références et unités) et lié
  dans le message WhatsApp
- 💬 **Envoi WhatsApp** pré-rempli vers le numéro de la pharmacie (configurable)
- 📸 **Envoi d'ordonnance** en photo (préparation en pharmacie)
- 📅 **Prise de rendez-vous** (vaccination, conseils…)

### Côté administration (`/admin`)
- 🔐 Connexion par mot de passe, **token signé (HMAC)** vérifié sur toutes les routes
- 📊 **Tableau de bord** : commandes à traiter, totaux, raccourcis
- 📦 **Suivi des commandes** : pipeline *Reçue → Client contacté → Devis envoyé →
  Confirmée → Livrée / Annulée*, recherche et filtres, **notes internes**,
  bouton WhatsApp direct vers le client, retéléchargement du PDF
- 🧾 **Devis retour** : depuis une commande, devis chiffré pré-rempli avec le prix
  interne des produits (lignes, livraison, validité modifiables), PDF avec TVA
  optionnelle, envoi au client sur WhatsApp en un clic (statut → *Devis envoyé*)
- 🛠️ **Produits** : création, **modification**, suppression, upload d'images,
  référence fabricant, unité de vente, fiche technique PDF (10 Mo max),
  prix interne (jamais montré au client)
- 📅 **Rendez-vous** et 📋 **ordonnances** avec statuts modifiables
- ⚙️ **Paramètres** : numéro WhatsApp de réception **modifiable sans toucher au code**,
  ouverture/fermeture forcée de la boutique, adresse et TVA des devis

---

## 🚀 Démarrage rapide

### Option A — Docker (recommandé)

```bash
./scripts/init-env.sh            # génère .env (mot de passe admin, secrets, 2FA)
docker compose up -d --build
```

(Ou à la main : `cp .env.deploy.example .env` puis éditer les valeurs.)

→ Site : **http://localhost:8080** · Admin : **http://localhost:8080/admin/login**

Un seul port exposé : nginx sert le front **et** proxifie `/api` + `/uploads`
vers le backend (pas de CORS, liens PDF publics sur le même domaine).

### Option B — Développement local

**Backend** (port 3001) :
```bash
cd toutpharma-backend
npm install
cp .env.example .env             # ADMIN_PASSWORD, ADMIN_TOKEN_SECRET, PUBLIC_URL
node server.js
```

**Frontend** (port 5173) :
```bash
cd toutpharma
npm install
npm run dev
```

---

## ⚙️ Variables d'environnement

| Variable | Où | Description |
|---|---|---|
| `ADMIN_PASSWORD` | backend | Mot de passe de l'administration (**obligatoire en prod**) |
| `ADMIN_TOKEN_SECRET` | backend | Secret de signature des tokens de session (**obligatoire en prod**) |
| `PUBLIC_URL` | backend | URL publique du site — sert aux liens images + **PDF WhatsApp** (ex. `https://toutpharma.sn`) |
| `DB_PATH` | backend | Chemin de la base SQLite (défaut `./database.sqlite`, volume Docker en prod) |
| `PORT` | backend | Port de l'API (défaut `3001`) |
| `VITE_API_URL` | front (build) | URL de l'API ; **chaîne vide = même origine** (mode Docker/nginx) |
| `FRONT_PORT` | compose | Port exposé par nginx (défaut `8080` en local, `80` en prod) |

Modèle complet : [`.env.deploy.example`](.env.deploy.example).

---

## 🔌 API (aperçu)

| Méthode | Route | Accès | Description |
|---|---|---|---|
| `GET` | `/api/products` | public | Catalogue |
| `POST/PUT/DELETE` | `/api/products[/:id]` | admin | Gestion produits |
| `POST` | `/api/upload-datasheet` | admin | Envoi d'une fiche technique PDF (champ `file`) |
| `POST` | `/api/orders` | public (rate-limité) | Créer une commande → PDF + lien WhatsApp |
| `GET/PATCH` | `/api/orders[/:id]` | admin | Liste, statut, notes internes |
| `GET/PUT` | `/api/orders/:id/quote` | admin | Devis retour : brouillon pré-rempli / génération du PDF |
| `POST` | `/api/appointments` | public | Prendre rendez-vous |
| `GET/PATCH` | `/api/appointments[/:id]` | admin | Suivi des rendez-vous |
| `POST` | `/api/prescriptions` | public | Envoyer une ordonnance (photo) |
| `GET/PATCH` | `/api/prescriptions[/:id]` | admin | Suivi des ordonnances (données de santé — jamais publiques) |
| `GET` | `/api/settings` | public | Numéro WhatsApp, horaires |
| `PUT` | `/api/settings` | admin | Modifier numéro WhatsApp / ouverture |
| `GET` | `/api/status` | public | Ouvert / Fermé |
| `GET` | `/api/stats` | admin | Statistiques du tableau de bord |
| `POST` | `/api/login` | public | Connexion admin → token |

Les routes admin exigent l'en-tête `Authorization: Bearer <token>`.
Uploads limités à 5 Mo, images uniquement.

---

## 🔄 CI/CD

À chaque push (`.github/workflows/ci.yml`) :
1. **Front** : `eslint` + `vite build`
2. **Backend** : vérification syntaxe + test de fumée (le serveur démarre et répond)
3. Sur `master` : build et publication des images Docker (tags `latest` + `sha-…`) sur
   **Docker Hub** (registre utilisé par le serveur) et en copie sur GHCR :
   - `<DOCKERHUB_USER>/toutpharma-front` · `<DOCKERHUB_USER>/toutpharma-backend`
   - `ghcr.io/s3s4f/toutpharma-front` · `ghcr.io/s3s4f/toutpharma-backend`

Le workflow **Deploy** (`.github/workflows/deploy.yml`) se connecte ensuite au VPS
en SSH, copie `docker-compose.prod.yml`, **réécrit le `.env` du serveur à partir des
secrets GitHub** puis relance la stack — automatiquement après une CI verte sur
`master`, ou à la main depuis l'onglet *Actions*.

Secrets GitHub requis : `VPS_HOST`, `VPS_PORT`, `VPS_USERNAME`, `VPS_SSH_KEY`,
`DOCKERHUB_USER`, `DOCKERHUB_PASSWORD`, `FRONTEND_URL`, `ADMIN_PASSWORD`,
`ADMIN_TOKEN_SECRET` (+ optionnels `ADMIN_TOTP_SECRET` et `WHATSAPP_*`).
`./scripts/init-env.sh` génère les secrets admin et affiche la liste complète.

**Guide de mise en production complet : [DEPLOIEMENT.md](DEPLOIEMENT.md)**
(VPS, domaine, HTTPS, sauvegardes des volumes). Le dépôt est aussi compatible avec
les plateformes type **Openship / Coolify / Dokploy** : elles consomment le
`docker-compose.yml` tel quel.

---

## 🛡️ Qualité & sécurité

Processus de développement appliqué à chaque évolution :

1. **Revue de code** avant fusion (dont une revue multi-agents « ultra » sur les gros changements)
2. **Tests d'intégration** backend (node:test) : uploads, confidentialité des ordonnances,
   prix côté serveur, numérotation concurrente, rate limits — **obligatoires en CI**
3. **Lint + build front** obligatoires en CI ; images Docker construites uniquement si tout est vert
4. **Dependabot** : mises à jour npm / GitHub Actions / Docker hebdomadaires
5. Signalement de vulnérabilités : voir [SECURITY.md](SECURITY.md)

Mesures en production : mots de passe/secrets forts **exigés au démarrage**, token HMAC,
rate limits par endpoint (dont anti-bruteforce login), ordonnances servies uniquement
authentifié, uploads re-encodés (sharp → WebP), SQL paramétré, prix jamais acceptés du
client, en-têtes **CSP / X-Frame-Options / nosniff / Referrer-Policy / Permissions-Policy**,
CORS fermé par défaut, conteneurs non-root, volumes de données isolés.

## 🗂️ Données & sauvegardes

Toutes les données vivent dans **deux volumes Docker** :

- `toutpharma-data` → base SQLite (commandes, produits, RDV, ordonnances, paramètres)
- `toutpharma-uploads` → images produits, photos d'ordonnances, **PDF des commandes**

En production, le conteneur `backup` les **sauvegarde chaque jour** (base + fichiers,
7 jours conservés) et, si configuré, envoie une **copie chiffrée hors serveur**
vers Cloudflare R2 (30 jours conservés). Mise en place, contrôle et restauration :
[DEPLOIEMENT.md](DEPLOIEMENT.md#sauvegardes).

---

## 💬 Notification WhatsApp automatique (optionnelle)

À chaque commande, la pharmacie peut recevoir un WhatsApp automatiquement
(en plus du message wa.me envoyé par le client). Deux fournisseurs, au choix,
par simples variables d'environnement (vides = désactivé) :

| Option | Variables | À savoir |
|---|---|---|
| **API officielle Meta Cloud** | `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_NOTIFY_TO` (+ `WHATSAPP_TEMPLATE_NAME`) | Zéro risque de ban ; nécessite un compte Meta Business |
| **Passerelle [OpenWA](https://github.com/rmyndharis/OpenWA) auto-hébergée** | `WHATSAPP_GATEWAY_URL`, `WHATSAPP_GATEWAY_KEY`, `WHATSAPP_GATEWAY_SESSION`, `WHATSAPP_NOTIFY_TO` | **Sans Meta** ; ⚠️ clients non officiels → risque de ban du numéro **émetteur** : utiliser un numéro secondaire dédié, jamais le numéro principal |

L'échec d'une notification ne bloque jamais la commande (déjà persistée en base).

## 🧭 Feuille de route

- [x] **Notification WhatsApp automatique** à la pharmacie (Meta Cloud ou OpenWA)
- [x] **2FA admin (TOTP)** optionnelle — `npm run totp-setup`
- [x] Bouton « **Recommander** » : rejouer une commande précédente en 1 clic
- [x] **Fiches produit enrichies** : référence fabricant, unité de vente, fiche technique PDF
- [x] **Devis retour** : devis chiffré en PDF depuis l'admin (TVA réglable, envoi WhatsApp au client)
- [ ] Acompte **Wave / Orange Money**
- [ ] Reprise de la **v2 Next.js** (SEO serveur, PostgreSQL — branche `feat/toutpharma-v2`)
  une fois le modèle validé

---

## 📄 Licence

Projet privé — tous droits réservés.
