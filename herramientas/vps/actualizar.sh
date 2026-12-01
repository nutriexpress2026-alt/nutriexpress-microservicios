#!/usr/bin/env bash
# Actualiza NutriExpress en el VPS (HT-04). Lo corre `publicar` desde la PC:
#
#   bash actualizar.sh <commit> <paquete.tgz> <sha256 del paquete> [--forzar]
#
# El paquete es `git archive` de un commit que ya está en GitHub. Está pensado para que
# un error nunca deje el sitio a medias:
#
#   1. Comprueba el paquete y el disco, y respalda las bases, el código y el .env. Si el
#      respaldo no se puede leer, no sigue.
#   2. Copia el código y aparta los archivos que ya no existen. (Descomprimir encima no
#      los borra: un componente viejo hacía fallar la construcción del portal.)
#   3. Construye solo lo que cambió, de a una imagen. Mientras tanto, la versión
#      anterior sigue funcionando. Si algo no se construye, se deja todo como estaba.
#   4. Cambia de versión y comprueba que respondan el portal y los siete servicios. Si
#      alguno no responde, vuelve solo a la versión anterior.
#
# No borra ni reemplaza datos, no toca el .env ni el modo de cobro, y solo usa los
# contenedores e imágenes de NutriExpress: el servidor se comparte con otros proyectos.
set -euo pipefail

COMMIT=${1:?falta el commit}
PAQUETE=${2:?falta el paquete}
SUMA=${3:?falta el sha256 del paquete}
FORZAR=${4:-}
PROYECTO=${NX_PROYECTO:-/opt/nutriexpress}
RESPALDOS=${NX_RESPALDOS:-/opt/respaldos-nutriexpress}
PAUSA=${NX_PAUSA:-5}
DISCO_MINIMO_MB=3000

[[ $COMMIT =~ ^[0-9a-f]{40}$ ]] || { echo "ERROR: «$COMMIT» no es un commit" >&2; exit 2; }
[ -f "$PROYECTO/.env" ] || { echo "ERROR: falta $PROYECTO/.env. La primera instalación es con desplegar.sh" >&2; exit 2; }

exec 9> "$PROYECTO/.actualizando"
flock -n 9 || { echo "ERROR: ya hay otra actualización en marcha" >&2; exit 3; }

ANTES=$(cat "$PROYECTO/.desplegado" 2>/dev/null || true)
if [ "$ANTES" = "$COMMIT" ] && [ "$FORZAR" != --forzar ]; then
  echo "== El VPS ya está en ${COMMIT:0:7}"
  rm -f "$PAQUETE"
  exit 0
fi

# ------------------------------------------------------------------ 1. Comprobaciones
echo "== 1/5 Comprobaciones (${ANTES:0:7}${ANTES:+ → }${COMMIT:0:7})"
echo "$SUMA  $PAQUETE" | sha256sum -c --quiet - || { echo "ERROR: el paquete llegó dañado" >&2; exit 4; }
libre_mb() { df --output=avail -BM "$PROYECTO" | tail -1 | tr -dc '0-9'; }
[ "$(libre_mb)" -ge "$DISCO_MINIMO_MB" ] || {
  echo "ERROR: quedan $(libre_mb) MB en el disco y hacen falta $DISCO_MINIMO_MB. No se cambió nada" >&2; exit 5; }

TRABAJO=$(mktemp -d)
trap 'rm -rf "$TRABAJO"' EXIT
NUEVO=$TRABAJO/nuevo
mkdir "$NUEVO"
tar xzf "$PAQUETE" -C "$NUEVO"
for hace_falta in docker-compose.yml docker-compose.prod.yml gateway/nginx.conf frontend/Dockerfile servicios; do
  [ -e "$NUEVO/$hace_falta" ] || { echo "ERROR: al paquete le falta $hace_falta" >&2; exit 4; }
done

# Siempre con los dos archivos: con uno solo, las bases quedarían abiertas a internet.
compose() { docker compose --project-directory "$PROYECTO" -f "$PROYECTO/docker-compose.yml" -f "$PROYECTO/docker-compose.prod.yml" "$@" < /dev/null; }
modo_de_cobro() { compose exec -T postgres psql -U postgres -d pagos_db -At -c "SELECT valor FROM configuracion WHERE clave = 'MODO_COBRO'" 2>/dev/null || echo "desconocido"; }
MODO_ANTES=$(modo_de_cobro)

# ------------------------------------------------------------------ 2. Respaldo
RESPALDO=$RESPALDOS/antes-de-${COMMIT:0:7}-$(date +%Y%m%d-%H%M%S)
echo "== 2/5 Respaldo en $RESPALDO"
mkdir -p "$RESPALDO"
chmod 700 "$RESPALDO"
compose exec -T postgres pg_dumpall -U postgres | gzip > "$RESPALDO/postgres.sql.gz"
compose exec -T mongo mongodump --quiet --archive --gzip --db reportes > "$RESPALDO/mongo-reportes.archive.gz"
zcat "$RESPALDO/postgres.sql.gz" | tail -5 | grep -q 'dump complete' || { echo "ERROR: el respaldo de PostgreSQL está incompleto. No se cambió nada" >&2; exit 6; }
[ -s "$RESPALDO/mongo-reportes.archive.gz" ] || { echo "ERROR: el respaldo de MongoDB está vacío. No se cambió nada" >&2; exit 6; }
mkdir "$RESPALDO/codigo"
tar cf - -C "$PROYECTO" --exclude=node_modules --exclude=.next --exclude=dist --exclude=.git --exclude=herramientas/poblar/trabajo . \
  | tar xf - -C "$RESPALDO/codigo"
chmod -R go-rwx "$RESPALDO"
echo "   $(du -sh "$RESPALDO" | cut -f1)"

# ------------------------------------------------------------------ 3. Código
# Solo las carpetas que entran en las imágenes. No se mira el resto: en el servidor hay
# archivos que no están en GitHub (el .env, el trabajo de herramientas/poblar).
CARPETAS=(frontend/src frontend/public frontend/tests frontend/e2e gateway)
for s in "$NUEVO"/servicios/ms-*; do
  CARPETAS+=("servicios/$(basename "$s")/src" "servicios/$(basename "$s")/prisma")
done

listar() {
  local base=$1 c
  for c in "${CARPETAS[@]}"; do
    [ -d "$base/$c" ] && (cd "$base" && find "$c" -type f ! -name '.env' ! -name '.env.*' -print)
  done | sort
}

# Deja el código del proyecto igual que el de la carpeta indicada.
poner_codigo() {
  local origen=$1
  comm -23 <(listar "$PROYECTO") <(listar "$origen") > "$TRABAJO/sobran"
  while IFS= read -r archivo; do
    echo "   ya no existe: $archivo"
    rm -f "$PROYECTO/$archivo"
  done < "$TRABAJO/sobran"
  (cd "$origen" && tar cf - --exclude='.env' --exclude='.desplegado*' --exclude='.actualizando' .) | tar xf - -C "$PROYECTO"
}

cambio() {
  [ "$FORZAR" = --forzar ] || ! diff -rq --exclude=node_modules --exclude=.next --exclude=dist --exclude='.env*' \
    "$PROYECTO/$1" "$NUEVO/$1" > /dev/null 2>&1
}

CONSTRUIR=()
for s in "$NUEVO"/servicios/ms-*; do
  n=$(basename "$s")
  if cambio "servicios/$n" || ! docker image inspect "nutriexpress-$n" > /dev/null 2>&1; then CONSTRUIR+=("$n"); fi
done
# La configuración de Docker Compose puede cambiar los datos con que se construye el portal.
if cambio frontend || cambio docker-compose.yml || cambio docker-compose.prod.yml \
  || ! docker image inspect nutriexpress-frontend > /dev/null 2>&1; then CONSTRUIR+=(frontend); fi
REINICIAR_GATEWAY=no
if cambio gateway; then REINICIAR_GATEWAY=si; fi

echo "== 3/5 Código nuevo"
echo "   se construye: ${CONSTRUIR[*]:-nada}"
for n in ${CONSTRUIR[@]+"${CONSTRUIR[@]}"}; do
  if docker image inspect "nutriexpress-$n:latest" > /dev/null 2>&1; then
    docker tag "nutriexpress-$n:latest" "nutriexpress-$n:anterior"
  fi
done

# Desde aquí, si algo falla se deja todo como estaba.
volver_atras() {
  echo "== Se vuelve a la versión anterior"
  poner_codigo "$RESPALDO/codigo" > /dev/null || true
  for n in ${CONSTRUIR[@]+"${CONSTRUIR[@]}"}; do
    if docker image inspect "nutriexpress-$n:anterior" > /dev/null 2>&1; then
      docker tag "nutriexpress-$n:anterior" "nutriexpress-$n:latest"
    fi
  done
}
CAMBIADO=no
fallar() {
  trap - ERR
  echo "ERROR: $1" >&2
  volver_atras
  if [ "$CAMBIADO" = si ]; then
    compose up -d 2>&1 | tail -2 || true
    if [ "$REINICIAR_GATEWAY" = si ]; then compose up -d --no-deps --force-recreate gateway 2>&1 | tail -1 || true; fi
    if esperar_a_todos; then
      echo "   la versión anterior responde bien"
    else
      echo "   ATENCIÓN: la versión anterior tampoco responde:$FALTAN" >&2
    fi
  else
    echo "   no se llegó a cambiar de versión: la anterior siguió funcionando"
  fi
  echo "   respaldo: $RESPALDO" >&2
  exit 7
}
trap 'fallar "falló la línea $LINENO"' ERR

poner_codigo "$NUEVO"

# ------------------------------------------------------------------ 4. Imágenes
echo "== 4/5 Construcción (la versión anterior sigue funcionando)"
compose config -q || fallar "la configuración de Docker Compose no es válida"
for n in ${CONSTRUIR[@]+"${CONSTRUIR[@]}"}; do
  echo "   $n ($(date +%T))"
  if ! compose --progress plain build "$n" > "$RESPALDO/construccion-$n.log" 2>&1; then
    tail -25 "$RESPALDO/construccion-$n.log" >&2
    fallar "$n no se construyó"
  fi
done

# ------------------------------------------------------------------ 5. Cambio de versión
# Sin sesión, un servicio vivo contesta 200, 401 o 404; uno caído, el 502 o 503 del gateway.
RUTAS=(http://127.0.0.1:3000/ http://127.0.0.1:8090/api/auth/clave-publica http://127.0.0.1:8090/api/catalogo
       http://127.0.0.1:8090/api/stock http://127.0.0.1:8090/api/pedidos http://127.0.0.1:8090/api/pagos
       http://127.0.0.1:8090/api/ventas http://127.0.0.1:8090/api/reportes)
FALTAN=""
responde() {
  local codigo
  codigo=$(curl -s -o /dev/null -m 8 -w '%{http_code}' "$1" || true)
  case "$codigo" in 000|5*) return 1 ;; *) return 0 ;; esac
}
# Dos vueltas seguidas sin fallas: una sola puede caer justo entre dos reinicios.
esperar_a_todos() {
  local seguidas=0 ruta
  for _ in $(seq 1 48); do
    FALTAN=""
    for ruta in "${RUTAS[@]}"; do responde "$ruta" || FALTAN+=" ${ruta#http://127.0.0.1}"; done
    if [ -z "$FALTAN" ]; then seguidas=$((seguidas + 1)); else seguidas=0; fi
    [ "$seguidas" -ge 2 ] && return 0
    sleep "$PAUSA"
  done
  return 1
}

echo "== 5/5 Cambio de versión"
CAMBIADO=si
compose up -d 2>&1 | tail -2
# El gateway busca la dirección de cada servicio cada 10 segundos: solo se crea de nuevo
# si cambió su configuración, que es un archivo montado.
if [ "$REINICIAR_GATEWAY" = si ]; then compose up -d --no-deps --force-recreate gateway 2>&1 | tail -1; fi
esperar_a_todos || fallar "la versión nueva no responde:$FALTAN"

MODO_DESPUES=$(modo_de_cobro)
trap - ERR
echo "$COMMIT" > "$PROYECTO/.desplegado"
echo "$(date '+%F %T') $COMMIT" >> "$PROYECTO/.desplegado.historial"
rm -f "$PAQUETE"
# Solo lo que dejó sin nombre esta actualización. Nada de `docker image prune`: en este
# servidor también limpiaría las imágenes de los otros proyectos.
for id in $(docker images -q --filter dangling=true --filter 'label=com.docker.compose.project=nutriexpress' 2>/dev/null); do
  docker rmi "$id" > /dev/null 2>&1 || true
done
if [ "$MODO_ANTES" = "$MODO_DESPUES" ]; then
  echo "   modo de cobro: $MODO_DESPUES (sin cambios)"
else
  echo "   ATENCIÓN: el modo de cobro pasó de $MODO_ANTES a $MODO_DESPUES" >&2
fi
echo "== NutriExpress del VPS al día en ${COMMIT:0:7} (disco libre: $(libre_mb) MB, respaldo: $RESPALDO)"
