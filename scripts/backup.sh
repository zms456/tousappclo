#!/bin/sh
# Respaldo de la base. Copiar la carpeta de salida fuera del servidor.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
file="backups/tousapp-$(date +%Y%m%d-%H%M).dump"
docker compose exec -T db pg_dump -U tousapp -Fc tousapp > "$file.tmp"
# Comprueba que el archivo se pueda leer antes de darlo por bueno
docker compose exec -T db pg_restore --list < "$file.tmp" > /dev/null
mv "$file.tmp" "$file"
docker compose exec -T api sh -c 'mkdir -p /data/fotos && tar -C /data -cz fotos' > "${file%.dump}-fotos.tar.gz"
find backups -name 'tousapp-*.tar.gz' -mtime +14 -delete
find backups -name 'tousapp-*.dump' -mtime +14 -delete
echo "Respaldo creado: $file"
