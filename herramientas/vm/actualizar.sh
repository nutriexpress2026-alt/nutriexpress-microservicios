#!/usr/bin/env bash
# Actualización automática de NutriExpress en la VM UbuntuTW (HT-04).
#
# Trae lo último de `main` en GitHub y despliega **solo lo que cambió**. Se instala
# en /usr/local/sbin/nutriexpress-actualizar y lo corre nutriexpress-actualizar.timer
# cada 2 minutos (también al encender la VM). A mano:
#
#   sudo nutriexpress-actualizar             # si hay algo nuevo en GitHub, lo despliega
#   sudo nutriexpress-actualizar --forzar    # reconstruye todo, haya o no cambios
#
# - El repositorio es público: no hace falta guardar ninguna contraseña de GitHub.
# - Sin internet no hace nada y lo intenta en la vuelta siguiente.
# - Si algo no compila, siguen corriendo los contenedores que había y el código
#   vuelve a la versión desplegada. El mismo commit se intenta hasta 3 veces (la
#   red del laboratorio es lenta); después espera un commit nuevo o --forzar.
# - No borra datos: las bases viven en volúmenes de Docker.
#
# Registro: journalctl -u nutriexpress-actualizar · Historial: /var/lib/nutriexpress-vm/historial
set -euo pipefail

PROYECTO=/opt/nutriexpress
CONFIG=/etc/nutriexpress
ESTADO=/var/lib/nutriexpress-vm
RAMA=main
MAX_INTENTOS=3

[ "$(id -u)" = 0 ] || { echo "Se corre como administrador: sudo nutriexpress-actualizar" >&2; exit 1; }
FORZAR=no
[ "${1:-}" = "--forzar" ] && FORZAR=si

mkdir -p "$ESTADO"
exec 9> "$ESTADO/candado"
flock -n 9 || { echo "Ya hay una actualización en marcha"; exit 0; }
cd "$PROYECTO"

# 1. ¿Hay algo nuevo en GitHub?
if ! timeout 120 git fetch -q origin "+refs/heads/$RAMA:refs/remotes/origin/$RAMA"; then
  echo "No se pudo consultar GitHub (¿sin internet?): se intenta en la próxima vuelta"
  exit 0
fi
NUEVO=$(git rev-parse "refs/remotes/origin/$RAMA")
ANTES=$(cat "$ESTADO/desplegado" 2>/dev/null || true)
[ "$NUEVO" = "$ANTES" ] && [ "$FORZAR" = no ] && exit 0

INTENTADO=""; INTENTOS=0
if [ -f "$ESTADO/intentos" ]; then read -r INTENTADO INTENTOS < "$ESTADO/intentos" || true; fi
[ "$INTENTADO" = "$NUEVO" ] || INTENTOS=0
if [ "${INTENTOS:-0}" -ge "$MAX_INTENTOS" ] && [ "$FORZAR" = no ]; then exit 0; fi
INTENTOS=$((INTENTOS + 1))
echo "$NUEVO $INTENTOS" > "$ESTADO/intentos"
echo "== ${ANTES:0:7} → ${NUEVO:0:7} (intento $INTENTOS): $(git log -1 --format=%s "$NUEVO" | cut -c1-100)"

# 2. Qué cambió. Sin versión anterior, o si se reescribió el historial, se hace todo.
TODO=$FORZAR
CAMBIOS=""
if [ -n "$ANTES" ] && git cat-file -e "${ANTES}^{commit}" 2>/dev/null; then
  CAMBIOS=$(git diff --name-only "$ANTES" "$NUEVO")
else
  TODO=si
fi
cambio() { grep -qE "$1" <<<"$CAMBIOS"; }
if cambio '^docker-compose.*\.yml$'; then TODO=si; fi

git reset -q --hard "$NUEVO"

# Lo que se instaló desde herramientas/vm se pone al día con el repositorio.
poner_al_dia() {
  local origen="herramientas/vm/$1" destino=$2 permisos=$3
  if [ -f "$origen" ] && ! cmp -s "$origen" "$destino"; then
    install -m "$permisos" "$origen" "$destino"
    echo "   $destino al día"
  fi
}
# La configuración de la VM puede cambiar cómo se construye: se revisan todas las
# imágenes, pero solo si de verdad es distinta de la instalada.
if [ -f herramientas/vm/docker-compose.vm.yml ] && ! cmp -s herramientas/vm/docker-compose.vm.yml "$CONFIG/docker-compose.vm.yml"; then
  TODO=si
fi
poner_al_dia docker-compose.vm.yml "$CONFIG/docker-compose.vm.yml" 644
poner_al_dia actualizar.sh /usr/local/sbin/nutriexpress-actualizar 755

COMPOSE=(docker compose --project-directory "$PROYECTO" -f docker-compose.yml -f docker-compose.prod.yml -f "$CONFIG/docker-compose.vm.yml")

# Antes de tocar los contenedores: si algo falla, el código vuelve a lo desplegado.
fallar() {
  echo "ERROR: $1" >&2
  if [ -n "$ANTES" ] && git cat-file -e "${ANTES}^{commit}" 2>/dev/null; then git reset -q --hard "$ANTES"; fi
  echo "Sigue corriendo la versión anterior (intento $INTENTOS de $MAX_INTENTOS)" >&2
  exit 1
}

# 3. Construir de a una imagen (todas juntas agotan la memoria y la descarga de npm).
LISTA=$("${COMPOSE[@]}" config --format json | python3 -c '
import json, os, sys
for nombre, servicio in json.load(sys.stdin)["services"].items():
    if servicio.get("build"):
        print(nombre, os.path.relpath(servicio["build"]["context"], sys.argv[1]))
' "$PROYECTO") || fallar "docker-compose no es válido"
[ -n "$LISTA" ] || fallar "docker-compose no tiene servicios para construir"

# Con el disco lleno, PostgreSQL y Docker fallan: antes de cada construcción se mide y,
# si queda poco, se libera la caché que no usa ninguna imagen. Con la caché, cambiar el
# código de un servicio ocupa poco; sin ella, hay que bajar otra vez sus librerías (~1 GB).
libre_mb() { df --output=avail -BM / | tail -1 | tr -dc '0-9'; }
asegurar_disco() {
  if [ "$(libre_mb)" -lt 2000 ]; then
    docker image prune -f >/dev/null
    docker builder prune -f >/dev/null 2>&1 || true
  fi
  [ "$(libre_mb)" -ge 1200 ] || fallar "quedan $(libre_mb) MB libres en el disco y hacen falta al menos 1200 para construir"
}

while read -r nombre carpeta; do
  if [ "$TODO" = si ] || cambio "^$carpeta/" || ! docker image inspect "nutriexpress-$nombre" >/dev/null 2>&1; then
    asegurar_disco
    echo "== construyendo $nombre ($(date +%T))"
    if ! "${COMPOSE[@]}" --progress plain build "$nombre" > "$ESTADO/construccion.log" 2>&1 < /dev/null; then
      tail -25 "$ESTADO/construccion.log" >&2
      fallar "$nombre no se construyó (detalle en $ESTADO/construccion.log)"
    fi
  fi
done <<<"$LISTA"
"${COMPOSE[@]}" pull -q --policy missing --ignore-buildable < /dev/null || fallar "no se pudieron descargar las imágenes de los gestores"

# 4. PostgreSQL primero: su script inicial crea los usuarios con las contraseñas de
#    desarrollo y aquí se cambian por las del .env (repetirlo no hace daño). Se
#    espera por TCP: mientras prepara la base por primera vez, solo atiende por el socket.
set -a; . ./.env; set +a
"${COMPOSE[@]}" up -d postgres < /dev/null
until "${COMPOSE[@]}" exec -T postgres pg_isready -q -h 127.0.0.1 -U postgres < /dev/null; do sleep 2; done
for par in identidad:IDENTIDAD_CLAVE_BD catalogo:CATALOGO_CLAVE_BD inventario:INVENTARIO_CLAVE_BD \
           ventas:VENTAS_CLAVE_BD pedidos:PEDIDOS_CLAVE_BD pagos:PAGOS_CLAVE_BD; do
  variable=${par#*:}
  echo "ALTER ROLE ${par%%:*} PASSWORD '${!variable}';"
done | "${COMPOSE[@]}" exec -T postgres psql -q -v ON_ERROR_STOP=1 -U postgres

# 5. Todo lo demás. El gateway vuelve a buscar la dirección de cada servicio cada 10
#    segundos (resolver, en su nginx.conf), así que no hace falta reiniciarlo en cada
#    actualización. El 1-dic, justo después de reiniciarlo, Docker lo siguió reiniciando
#    solo. Se crea de nuevo si cambió su configuración: es un archivo montado, y el
#    contenedor seguiría leyendo el anterior.
"${COMPOSE[@]}" up -d --remove-orphans < /dev/null
recrear_gateway() { "${COMPOSE[@]}" up -d --no-deps --force-recreate gateway < /dev/null; }
if [ "$FORZAR" = si ] || cambio '^gateway/'; then recrear_gateway; fi
reinicios_gateway() { docker inspect -f '{{.RestartCount}}' nutriexpress-gateway-1 2>/dev/null || echo 0; }
REINICIOS=$(reinicios_gateway)

# 6. ¿Responde cada servicio? Sin sesión, uno vivo contesta 200, 401 o 404; uno
#    caído, el 503 del gateway.
responde() {
  local codigo
  codigo=$(curl -s -o /dev/null -m 8 -w '%{http_code}' "$1" || true)
  case "$codigo" in 000|5*) return 1 ;; *) return 0 ;; esac
}
RUTAS=(http://127.0.0.1:3000/ http://127.0.0.1:8090/api/auth/clave-publica http://127.0.0.1:8090/api/catalogo
       http://127.0.0.1:8090/api/stock http://127.0.0.1:8090/api/pedidos http://127.0.0.1:8090/api/pagos
       http://127.0.0.1:8090/api/ventas http://127.0.0.1:8090/api/reportes)
FALTAN=""
for vuelta in $(seq 1 60); do
  FALTAN=""
  for ruta in "${RUTAS[@]}"; do responde "$ruta" || FALTAN+=" ${ruta#http://127.0.0.1}"; done
  [ -z "$FALTAN" ] && break
  # Si Docker lo está reiniciando sin parar, crearlo de nuevo (una vez) corta el ciclo. No
  # guarda datos.
  if [ "$vuelta" -ge 6 ] && [ "$REINICIOS" != listo ] && [ "$(reinicios_gateway)" -ge $((REINICIOS + 3)) ]; then
    echo "== el gateway se reiniciaba sin parar: se crea de nuevo"
    recrear_gateway
    REINICIOS=listo
  fi
  sleep 5
done
if [ -n "$FALTAN" ]; then
  "${COMPOSE[@]}" ps --format 'table {{.Service}}\t{{.State}}\t{{.Status}}' >&2
  echo "ERROR: la versión nueva está arriba, pero no responde:$FALTAN" >&2
  exit 1
fi

# 7. Listo: se anota y se libera el disco de las imágenes viejas.
echo "$NUEVO" > "$ESTADO/desplegado"
rm -f "$ESTADO/intentos"
echo "$(date '+%F %T') $NUEVO $(git log -1 --format='%an: %s' | cut -c1-160)" >> "$ESTADO/historial"
docker image prune -f >/dev/null
# La caché se queda mientras haya 2 GB libres. (Un tope de tamaño no sirve: también
# cuenta las capas que comparten las imágenes y terminaba borrando toda la caché útil.)
docker buildx prune -f --min-free-space 2gb >/dev/null 2>&1 || true
echo "== NutriExpress al día en ${NUEVO:0:7} (disco libre: $(df -h --output=avail / | tail -1 | tr -d ' '))"
