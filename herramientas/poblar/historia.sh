#!/usr/bin/env bash
# La historia de NutriExpress de punta a punta (ver LEEME.md):
#
#   1. respalda las bases (PostgreSQL y MongoDB);
#   2. apaga ms-reportes: es el único que manda correos, y los clientes de la
#      historia son inventados (sus avisos no deben salir);
#   3. si NX_CATALOGO=1, carga antes el catálogo de poblar.mjs (sin stock);
#   4. corre historia.mjs (todo por la API del gateway);
#   5. lleva a su hora simulada lo creado (mover-fechas.sql), vuelve el modo de
#      cobro que había, vacía la cola de eventos de ms-reportes y lo enciende:
#      al arrancar arma su copia de ventas y pedidos completa, sin avisos.
#
# El paso 5 se hace aunque la historia se corte a la mitad.
#
# En la PC (con docker compose up):     bash herramientas/poblar/historia.sh
# En el VPS:  NX_COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml" \
#             NX_EN_HOST=1 NX_URL=http://127.0.0.1:8090/api bash herramientas/poblar/historia.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
export MSYS_NO_PATHCONV=1 # Git Bash en Windows: que no reescriba /tmp/... ni /poblar

AQUI=herramientas/poblar
TRABAJO=$AQUI/trabajo
read -ra C <<< "${NX_COMPOSE:-docker compose}"
mkdir -p "$TRABAJO/aplicados"
chmod 700 "$TRABAJO" 2>/dev/null || true

paso() { printf '\n== %s\n' "$*"; }
ahora_bd() { "${C[@]}" exec -T postgres date -u '+%F %T.%3N'; }

if [ -z "${NX_CLAVE:-}" ]; then
  read -rsp "Contraseña de ${NX_USUARIO:-admin}: " NX_CLAVE
  echo
fi
export NX_CLAVE

# Correr un script de Node: en el VPS con el Node del servidor; en la PC dentro
# de un contenedor de la misma red, para que su reloj sea el de las bases.
correr_node() {
  if [ "${NX_EN_HOST:-0}" = 1 ]; then
    (cd "$AQUI" && node "$@")
  else
    local raiz red
    raiz=$(pwd -W 2>/dev/null || pwd)
    red=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$("${C[@]}" ps -q gateway)" | awk '{print $1}')
    docker run --rm --network "$red" -v "$raiz/$AQUI:/poblar" -w /poblar \
      -e NX_URL=http://gateway/api -e NX_CLAVE -e NX_USUARIO -e NX_DESDE -e NX_HASTA -e NX_SEMILLA -e NX_SOLO_CATALOGO \
      node:24-slim node "$@"
  fi
}

aplicar_fechas() {
  [ -s "$TRABAJO/segmentos.csv" ] || return 0
  echo "Moviendo las fechas de $(wc -l < "$TRABAJO/segmentos.csv") llamadas…"
  "${C[@]}" cp "$TRABAJO/segmentos.csv" postgres:/tmp/poblada-segmentos.csv || return 1
  "${C[@]}" exec -T postgres psql -q -U postgres -f - < "$AQUI/mover-fechas.sql" || return 1
  if [ -f "$TRABAJO/ajustes.sql" ]; then
    "${C[@]}" exec -T postgres psql -q -U postgres -f - < "$TRABAJO/ajustes.sql" || return 1
    rm -f "$TRABAJO/ajustes.sql"
  fi
  mv "$TRABAJO/segmentos.csv" "$TRABAJO/aplicados/segmentos-$(date +%Y%m%d-%H%M%S).csv"
}

terminar() {
  paso "5. Fechas, cobro y ms-reportes"
  if ! aplicar_fechas; then
    echo "!! No se pudieron mover las fechas: trabajo/segmentos.csv queda para reintentarlo (bash $AQUI/historia.sh lo aplica antes de seguir)"
  fi
  if [ -f "$TRABAJO/restaurar-cobro.sql" ]; then
    "${C[@]}" exec -T postgres psql -q -U postgres -f - < "$TRABAJO/restaurar-cobro.sql" \
      && mv "$TRABAJO/restaurar-cobro.sql" "$TRABAJO/cobro-original.json" "$TRABAJO/aplicados/" 2>/dev/null
    echo "Modo de cobro: el de antes de la historia"
  fi
  "${C[@]}" exec -T rabbitmq rabbitmqctl -q purge_queue ms-reportes.eventos >/dev/null && echo "Cola ms-reportes.eventos vacía"
  "${C[@]}" start ms-reportes >/dev/null
  for _ in $(seq 1 45); do
    if "${C[@]}" logs --since 3m ms-reportes 2>/dev/null | grep -q "copia de pedidos"; then break; fi
    sleep 2
  done
  "${C[@]}" logs --since 3m ms-reportes 2>/dev/null | grep "copia de" || echo "(ms-reportes todavía arma su copia: mírelo con logs ms-reportes)"
}

# Una corrida anterior que se cortó antes de mover sus fechas: primero eso.
aplicar_fechas || { echo "No se pudieron mover las fechas pendientes"; exit 1; }

paso "1. Respaldo"
DESTINO="${NX_RESPALDO:-$TRABAJO/respaldo}-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DESTINO" && chmod 700 "$DESTINO"
"${C[@]}" exec -T postgres pg_dumpall -U postgres | gzip > "$DESTINO/postgres.sql.gz" || exit 1
"${C[@]}" exec -T mongo mongodump --quiet --archive --gzip --db reportes > "$DESTINO/mongo-reportes.archive.gz" || exit 1
chmod 600 "$DESTINO"/*
echo "En $DESTINO ($(du -sh "$DESTINO" | cut -f1))"

paso "2. ms-reportes apagado mientras dure la historia"
"${C[@]}" stop ms-reportes >/dev/null || exit 1
trap terminar EXIT

if [ "${NX_CATALOGO:-0}" = 1 ]; then
  paso "3. Catálogo (poblar.mjs, sin stock)"
  # Lo que crea queda con fecha del 25 de mayo, antes de que el local abriera.
  echo "$(ahora_bd),2026-05-25 14:00:00.000" > "$TRABAJO/segmentos.csv"
  NX_SOLO_CATALOGO=1 correr_node poblar.mjs || exit 1
  echo "$(ahora_bd),2026-05-25 14:00:30.000" >> "$TRABAJO/segmentos.csv"
  aplicar_fechas || exit 1
fi

paso "4. La historia"
correr_node historia.mjs
