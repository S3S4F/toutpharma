#!/bin/sh
# Sauvegarde quotidienne de ToutPharma — tourne dans le conteneur « backup »
# de docker-compose.prod.yml (image alpine). Voir DEPLOIEMENT.md › Sauvegardes.
#
# - base SQLite : copie à chaud cohérente (API .backup de SQLite, sûre même
#   pendant que le backend écrit), vérifiée par PRAGMA integrity_check, gzip ;
# - fichiers envoyés (images, PDF de commandes, photos d'ordonnances) : tar.gz ;
# - une sauvegarde au démarrage du conteneur, puis chaque jour à BACKUP_HOUR_UTC ;
# - rotation : les fichiers de plus de KEEP_DAYS jours sont supprimés ;
# - copie HORS SERVEUR (facultative) vers Cloudflare R2 : chaque fichier est
#   chiffré (AES-256, openssl, phrase secrète BACKUP_PASSPHRASE) avant envoi,
#   et les copies de plus de R2_KEEP_DAYS jours sont supprimées du bucket.
#   Variables : R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID,
#   R2_SECRET_ACCESS_KEY, BACKUP_PASSPHRASE (toutes vides = copie désactivée).
#
# Sauvegarde immédiate à la main :
#   docker compose -f docker-compose.prod.yml exec backup env BACKUP_ONCE=1 sh /backup.sh

DATA_DB=${DATA_DB:-/data/database.sqlite}
UPLOADS_DIR=${UPLOADS_DIR:-/uploads}
BACKUP_DIR=${BACKUP_DIR:-/backups}
KEEP_DAYS=${KEEP_DAYS:-7}
BACKUP_HOUR_UTC=${BACKUP_HOUR_UTC:-3}
R2_KEEP_DAYS=${R2_KEEP_DAYS:-30}
R2_PREFIX=${R2_PREFIX:-toutpharma}

command -v sqlite3 >/dev/null 2>&1 || apk add --no-cache sqlite >/dev/null
mkdir -p "$BACKUP_DIR"

# --- Copie hors serveur (Cloudflare R2) --------------------------------------
offsite=0
if [ -n "$R2_ACCOUNT_ID$R2_BUCKET$R2_ACCESS_KEY_ID$R2_SECRET_ACCESS_KEY$BACKUP_PASSPHRASE" ]; then
    if [ -z "$R2_ACCOUNT_ID" ] && [ -z "$R2_ENDPOINT" ] || [ -z "$R2_BUCKET" ] \
        || [ -z "$R2_ACCESS_KEY_ID" ] || [ -z "$R2_SECRET_ACCESS_KEY" ]; then
        echo "ATTENTION : configuration R2 incomplète — copie hors serveur désactivée"
    elif [ "${#BACKUP_PASSPHRASE}" -lt 16 ]; then
        echo "ATTENTION : BACKUP_PASSPHRASE trop courte (16 caractères minimum) — copie hors serveur désactivée"
    else
        command -v rclone >/dev/null 2>&1 && command -v openssl >/dev/null 2>&1 \
            || apk add --no-cache rclone openssl >/dev/null
        # Remote « r2 » défini par variables d'environnement (aucun fichier de
        # configuration, aucun secret écrit sur le disque).
        export RCLONE_CONFIG_R2_TYPE=s3
        export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
        export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
        export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
        export RCLONE_CONFIG_R2_ENDPOINT="${R2_ENDPOINT:-https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com}"
        export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
        offsite=1
        echo "Copie hors serveur activée : R2 (bucket ${R2_BUCKET}, ${R2_KEEP_DAYS} jours)"
    fi
fi

# Chiffre puis envoie un fichier vers R2. Les erreurs détaillées de rclone vont
# dans /tmp/r2.log (pas dans le journal du conteneur, visible dans GitHub Actions).
upload_offsite() {
    src=$1
    enc="/tmp/$(basename "$src").enc"
    openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt \
        -pass env:BACKUP_PASSPHRASE -in "$src" -out "$enc" 2>>/tmp/r2.log \
        && rclone copyto "$enc" "r2:$R2_BUCKET/$R2_PREFIX/$(basename "$enc")" \
            --retries 3 --low-level-retries 5 2>>/tmp/r2.log
    status=$?
    rm -f "$enc"
    return $status
}

backup() {
    ts=$(date -u +%Y-%m-%d_%H%M)
    ok=1

    if [ -f "$DATA_DB" ]; then
        db_out="$BACKUP_DIR/db-$ts.sqlite"
        # .timeout : attend jusqu'à 10 s si le backend écrit à cet instant.
        if sqlite3 "$DATA_DB" ".timeout 10000" ".backup '$db_out'" \
            && [ "$(sqlite3 "$db_out" 'PRAGMA integrity_check;')" = "ok" ]; then
            gzip -f "$db_out"
        else
            rm -f "$db_out"
            echo "[$ts] ERREUR : copie de la base impossible ou corrompue"
            ok=0
        fi
    else
        echo "[$ts] ERREUR : base introuvable ($DATA_DB)"
        ok=0
    fi

    if ! tar czf "$BACKUP_DIR/uploads-$ts.tar.gz" -C "$UPLOADS_DIR" .; then
        rm -f "$BACKUP_DIR/uploads-$ts.tar.gz"
        echo "[$ts] ERREUR : archive des fichiers envoyés impossible"
        ok=0
    fi

    # -mtime +N = plus de N+1 jours : on garde donc KEEP_DAYS jours.
    find "$BACKUP_DIR" -type f -mtime +"$((KEEP_DAYS - 1))" -delete

    [ "$ok" = 1 ] && echo "[$ts] sauvegarde OK"

    if [ "$offsite" = 1 ]; then
        : > /tmp/r2.log
        r2_ok=1
        for f in "$BACKUP_DIR/db-$ts.sqlite.gz" "$BACKUP_DIR/uploads-$ts.tar.gz"; do
            [ -f "$f" ] || continue
            upload_offsite "$f" || r2_ok=0
        done
        # Rotation côté R2 (âge = date d'envoi).
        rclone delete "r2:$R2_BUCKET/$R2_PREFIX" --min-age "${R2_KEEP_DAYS}d" 2>>/tmp/r2.log || r2_ok=0
        if [ "$r2_ok" = 1 ]; then
            echo "[$ts] copie hors serveur (R2) OK"
        else
            echo "[$ts] ERREUR : copie hors serveur (R2) impossible — détail : docker compose -f docker-compose.prod.yml exec backup cat /tmp/r2.log"
            ok=0
        fi
    fi
    ls -lh "$BACKUP_DIR" | tail -n +2
    return $((1 - ok))
}

if [ -n "$BACKUP_ONCE" ]; then
    backup
    exit $?
fi

# docker stop envoie SIGTERM : on s'arrête proprement au lieu d'attendre le SIGKILL.
trap 'exit 0' TERM INT

backup
while true; do
    now=$(date -u +%s)
    delay=$(( (BACKUP_HOUR_UTC * 3600 - now % 86400 + 86400) % 86400 ))
    [ "$delay" -eq 0 ] && delay=86400
    sleep "$delay" &
    wait $!
    backup
done
