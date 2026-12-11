#!/bin/sh
# Sauvegarde quotidienne de ToutPharma — tourne dans le conteneur « backup »
# de docker-compose.prod.yml (image alpine). Voir DEPLOIEMENT.md › Sauvegardes.
#
# - base SQLite : copie à chaud cohérente (API .backup de SQLite, sûre même
#   pendant que le backend écrit), vérifiée par PRAGMA integrity_check, gzip ;
# - fichiers envoyés (images, PDF de commandes, photos d'ordonnances) : tar.gz ;
# - une sauvegarde au démarrage du conteneur, puis chaque jour à BACKUP_HOUR_UTC ;
# - rotation : les fichiers de plus de KEEP_DAYS jours sont supprimés.
#
# Sauvegarde immédiate à la main :
#   docker compose -f docker-compose.prod.yml exec backup env BACKUP_ONCE=1 sh /backup.sh

DATA_DB=${DATA_DB:-/data/database.sqlite}
UPLOADS_DIR=${UPLOADS_DIR:-/uploads}
BACKUP_DIR=${BACKUP_DIR:-/backups}
KEEP_DAYS=${KEEP_DAYS:-7}
BACKUP_HOUR_UTC=${BACKUP_HOUR_UTC:-3}

command -v sqlite3 >/dev/null 2>&1 || apk add --no-cache sqlite >/dev/null
mkdir -p "$BACKUP_DIR"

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
