#!/usr/bin/env bash
# Génère tous les secrets locaux de ToutPharma et écrit :
#   - ./.env                    (docker compose, dev et prod)
#   - ./toutpharma-backend/.env (lancement du backend sans Docker)
# Usage : ./scripts/init-env.sh [--force]
# Les tokens Meta / OpenWA ne peuvent pas être générés ici : voir .env.deploy.example.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -e .env && "${1:-}" != "--force" ]]; then
  echo "❌ .env existe déjà. Relancer avec --force pour l'écraser." >&2
  exit 1
fi

ADMIN_PASSWORD=$(openssl rand -base64 30 | tr -d '/+=' | cut -c1-24)
ADMIN_TOKEN_SECRET=$(openssl rand -hex 32)
TOTP_OUT=$(cd toutpharma-backend && node scripts/totp-setup.js)
ADMIN_TOTP_SECRET=$(printf '%s\n' "$TOTP_OUT" | sed -n 's/^ADMIN_TOTP_SECRET=//p')
OTPAUTH=$(printf '%s\n' "$TOTP_OUT" | grep '^otpauth://')
GH_USER=$(git remote get-url origin 2>/dev/null | sed -E 's#.*github.com[:/]([^/]+)/([^/.]+).*#\1#' | tr 'A-Z' 'a-z')
GH_REPO=$(git remote get-url origin 2>/dev/null | sed -E 's#.*github.com[:/]([^/]+)/([^/.]+).*#\2#' | tr 'A-Z' 'a-z')
IMAGE_PREFIX="ghcr.io/${GH_USER:-mon-user}/${GH_REPO:-mon-repo}"

sed -e "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=$ADMIN_PASSWORD|" \
    -e "s|^ADMIN_TOKEN_SECRET=.*|ADMIN_TOKEN_SECRET=$ADMIN_TOKEN_SECRET|" \
    -e "s|^ADMIN_TOTP_SECRET=.*|ADMIN_TOTP_SECRET=$ADMIN_TOTP_SECRET|" \
    -e "s|^IMAGE_PREFIX=.*|IMAGE_PREFIX=$IMAGE_PREFIX|" \
    .env.deploy.example > .env

cat > toutpharma-backend/.env <<ENV
PORT=3001
PUBLIC_URL=http://localhost:3001
ADMIN_PASSWORD=$ADMIN_PASSWORD
ADMIN_TOKEN_SECRET=$ADMIN_TOKEN_SECRET
ADMIN_TOTP_SECRET=$ADMIN_TOTP_SECRET
ENV
chmod 600 .env toutpharma-backend/.env

QR_URL="https://quickchart.io/qr?text=$(node -e 'console.log(encodeURIComponent(process.argv[1]))' "$OTPAUTH")"

cat <<MSG

✅ Secrets générés et écrits dans .env et toutpharma-backend/.env (droits 600, ignorés par git).

Mot de passe admin  : $ADMIN_PASSWORD
   → à conserver dans un gestionnaire de mots de passe.

2FA (Google Authenticator) : « Ajouter » → scanner ce QR code :
   $QR_URL
   ou saisir la clé manuellement : $ADMIN_TOTP_SECRET

Secrets GitHub à créer (Settings → Secrets → Actions) pour le déploiement auto :
   ADMIN_PASSWORD, ADMIN_TOKEN_SECRET, ADMIN_TOTP_SECRET  → valeurs ci-dessus / dans .env
   VPS_HOST, VPS_PORT, VPS_USERNAME, VPS_SSH_KEY, FRONTEND_URL, DOCKERHUB_USER, DOCKERHUB_PASSWORD

Reste à faire à la main (services externes, optionnel) :
   PUBLIC_URL=https://votre-domaine   dans .env avant la prod
   WhatsApp Meta  : WHATSAPP_CLOUD_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_NOTIFY_TO
   ou OpenWA      : WHATSAPP_GATEWAY_URL, WHATSAPP_GATEWAY_KEY, WHATSAPP_GATEWAY_SESSION
MSG
