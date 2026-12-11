# ToutPharma — Guide de déploiement

Stack : **front** (React/Vite servi par nginx, qui proxifie aussi l'API) +
**backend** (Express + SQLite). Un seul port exposé, pas de CORS à gérer,
les liens PDF envoyés sur WhatsApp passent par le même domaine.

```
Internet ──► front (nginx :80) ──► /api, /uploads ──► backend (:3001)
                    │                                    │
                    └── fichiers statiques React         ├── volume data     (base SQLite)
                                                         └── volume uploads  (images + PDF)
```

## 1. Tester en local

```bash
./scripts/init-env.sh            # génère .env (mot de passe admin, secrets, 2FA)
docker compose up -d --build
# → http://localhost:8080  (admin : http://localhost:8080/admin/login)
```

## 2. Comment fonctionne la CI/CD

- **CI** (`.github/workflows/ci.yml`) à chaque push : lint + build front, tests
  d'intégration backend. Sur `master`, elle publie ensuite les images Docker
  (tags `latest` et `sha-…`) :
  - sur **Docker Hub** — c'est ce registre que le serveur utilise :
    `<DOCKERHUB_USER>/toutpharma-front` et `<DOCKERHUB_USER>/toutpharma-backend`
  - en copie sur GHCR : `ghcr.io/<owner>/<repo>-front` et `-backend`
- **Deploy** (`.github/workflows/deploy.yml`) après une CI verte sur `master`
  (ou à la main : onglet *Actions* → *Deploy* → *Run workflow*) :
  1. vérifie que `ADMIN_PASSWORD` (≥ 12 car.) et `ADMIN_TOKEN_SECRET` (≥ 32 car.)
     sont assez forts — sinon il échoue avant de toucher au serveur ;
  2. copie `docker-compose.prod.yml` dans `/home/<VPS_USERNAME>/toutpharma` ;
  3. **réécrit le `.env` du serveur à partir des secrets GitHub**
     (`IMAGE_PREFIX=<DOCKERHUB_USER>/toutpharma`, `FRONT_PORT=8101`,
     `PUBLIC_URL` = `FRONTEND_URL`) ;
  4. `docker login` sur Docker Hub, `pull`, `up -d`, nettoyage des vieilles images.

> ⚠️ Ne modifiez pas le `.env` à la main sur le serveur : il est écrasé à chaque
> déploiement. Changez le **secret GitHub** correspondant puis relancez *Deploy*.

### Secrets GitHub (Settings → Secrets and variables → Actions)

| Secret | Obligatoire | Rôle |
|---|---|---|
| `VPS_HOST`, `VPS_PORT`, `VPS_USERNAME`, `VPS_SSH_KEY` | oui | Accès SSH au serveur |
| `DOCKERHUB_USER`, `DOCKERHUB_PASSWORD` | oui | Publication (CI) et récupération (VPS) des images — un *access token* Docker Hub plutôt que le mot de passe |
| `FRONTEND_URL` | oui | URL publique du site, ex. `https://toutpharma.sn` (liens images et PDF WhatsApp) |
| `ADMIN_PASSWORD`, `ADMIN_TOKEN_SECRET` | oui | Connexion admin — générés par `./scripts/init-env.sh` |
| `ADMIN_TOTP_SECRET` | recommandé | 2FA admin — généré par `./scripts/init-env.sh` |
| `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_NOTIFY_TO`, `WHATSAPP_TEMPLATE_NAME` | non | Notification WhatsApp via l'API Meta |
| `WHATSAPP_GATEWAY_URL`, `WHATSAPP_GATEWAY_KEY`, `WHATSAPP_GATEWAY_SESSION` | non | Notification WhatsApp via OpenWA (prioritaire sur Meta) |

## 3. Préparer le serveur (une seule fois)

Sur n'importe quel VPS avec Docker (Hetzner, Contabo, OVH, Scaleway…) :

1. Installer Docker + le plugin `docker compose`.
2. Créer l'utilisateur `VPS_USERNAME`, l'ajouter au groupe `docker` et autoriser
   la clé publique correspondant à `VPS_SSH_KEY` dans `~/.ssh/authorized_keys`.
3. Lancer *Deploy* une première fois : le dossier, le `.env` et la stack sont créés
   automatiquement.

**HTTPS** : le front écoute sur le port **8101** du serveur. Placer devant un
reverse-proxy (Caddy, Traefik, nginx) qui gère le certificat et redirige le domaine
vers `localhost:8101` — ou passer par Cloudflare.

### Déploiement manuel (sans GitHub Actions)

```bash
mkdir -p ~/toutpharma && cd ~/toutpharma
# copier docker-compose.prod.yml et .env.deploy.example depuis le repo
cp .env.deploy.example .env
nano .env    # ADMIN_PASSWORD, ADMIN_TOKEN_SECRET, PUBLIC_URL=https://votre-domaine,
             # FRONT_PORT, IMAGE_PREFIX=<DOCKERHUB_USER>/toutpharma
             # (ou ghcr.io/<owner>/<repo> pour les images GHCR)
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

## 4. Déployer une nouvelle version

- **Automatique** : pousser sur `master` → CI verte → *Deploy* relance la stack.
- **Manuel** : onglet *Actions* → *Deploy* → *Run workflow*.
- **Revenir en arrière** : sur le serveur, mettre `TAG=sha-<commit>` dans `.env`
  puis `docker compose -f docker-compose.prod.yml up -d` (le prochain *Deploy*
  remettra `latest`).

## Sauvegardes

Toutes les données vivent dans deux volumes Docker : `toutpharma-data` (base
SQLite : commandes, produits, rendez-vous, ordonnances, paramètres) et
`toutpharma-uploads` (images produits, photos d'ordonnances, PDF de commandes).

### Automatiques (conteneur `backup`)

Le service `backup` de `docker-compose.prod.yml` exécute
[`scripts/backup.sh`](scripts/backup.sh) :

- une sauvegarde **au démarrage** du conteneur, puis **chaque jour à 03:00 UTC**
  (= heure de Dakar) ;
- base : copie à chaud cohérente (`sqlite3 .backup`), vérifiée par
  `PRAGMA integrity_check`, compressée → `db-AAAA-MM-JJ_HHMM.sqlite.gz` ;
- fichiers envoyés → `uploads-AAAA-MM-JJ_HHMM.tar.gz` ;
- **7 jours** conservés dans le volume `toutpharma-backups` (rotation automatique).

Chaque déploiement affiche les dernières sauvegardes dans le journal du workflow
*Deploy* (section « --- Sauvegardes --- »).

> ⚠️ Ces sauvegardes restent **sur le même serveur** : elles protègent d'une
> erreur ou d'une corruption, pas de la perte du VPS. Rapatriez-les
> régulièrement ailleurs (voir ci-dessous). Elles contiennent des **données de
> santé** (ordonnances) : ne les stockez que dans un espace privé.

Commandes utiles (sur le serveur, dans `~/toutpharma`) :

```bash
# état et dernières sauvegardes
docker compose -f docker-compose.prod.yml logs --tail 20 backup

# sauvegarde immédiate (ex. avant une opération risquée)
docker compose -f docker-compose.prod.yml exec backup env BACKUP_ONCE=1 sh /backup.sh

# copier toutes les sauvegardes hors du volume (puis scp vers votre machine)
docker run --rm -v toutpharma_toutpharma-backups:/b -v "$PWD":/out alpine \
  sh -c 'mkdir -p /out/backups && cp /b/* /out/backups/'
```

### Restaurer

```bash
cd ~/toutpharma
F=db-AAAA-MM-JJ_HHMM.sqlite.gz        # fichier choisi dans les logs ci-dessus
docker compose -f docker-compose.prod.yml stop backend
docker run --rm -v toutpharma_toutpharma-data:/data -v toutpharma_toutpharma-backups:/b alpine \
  sh -c "cp /data/database.sqlite /data/database.sqlite.avant-restauration \
         && gunzip -c /b/$F > /data/database.sqlite && chown 1000:1000 /data/database.sqlite"
docker compose -f docker-compose.prod.yml start backend

# fichiers envoyés (images, PDF, ordonnances) :
U=uploads-AAAA-MM-JJ_HHMM.tar.gz
docker run --rm -v toutpharma_toutpharma-uploads:/u -v toutpharma_toutpharma-backups:/b alpine \
  sh -c "tar xzf /b/$U -C /u && chown -R 1000:1000 /u"
```

`1000:1000` est l'utilisateur `node` du conteneur backend (non-root).
