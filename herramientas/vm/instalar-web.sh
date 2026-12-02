#!/usr/bin/env bash
# Prepara la VM UbuntuTW (192.168.56.11) como servidor web de NutriExpress (HT-04).
# Se corre EN la VM, desde una copia de herramientas/vm:
#
#   sudo bash instalar-web.sh
#
# Se puede repetir: no cambia las contraseñas ya creadas ni borra datos. No toca los
# ejercicios PHP de /var/www/html ni MySQL.
#
#   Windows ─► Apache (80, 443, 8081) ─┬─ /api ─► 127.0.0.1:8090 gateway ─► 7 microservicios
#                                      └─ resto ► 127.0.0.1:3000 portal
#   ms-reportes ─► Postfix de esta VM (25) ──SMTP con TLS──► TecnoCorreo (192.168.56.10)
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd)

REPOSITORIO=https://github.com/nutriexpress2026-alt/nutriexpress-microservicios.git
PROYECTO=/opt/nutriexpress
CONFIG=/etc/nutriexpress
SITIO=nutriexpress.tecnologia.web
WEBMAIL=webmail.tecnologia.web
CORREO=mail.tecnologia.web
IP_CORREO=192.168.56.10

[ "$(id -u)" = 0 ] || { echo "Se corre con sudo" >&2; exit 1; }
docker compose version >/dev/null 2>&1 || {
  echo "Falta Docker: apt install docker.io docker-compose-v2 docker-buildx" >&2; exit 1; }

echo "== 1. Código (main de GitHub) en $PROYECTO"
[ -d "$PROYECTO/.git" ] || git clone -q --branch main "$REPOSITORIO" "$PROYECTO"
git -C "$PROYECTO" log -1 --format='   %h %s' | cut -c1-120

echo "== 2. Contraseñas propias de la VM ($PROYECTO/.env)"
if [ ! -f "$PROYECTO/.env" ]; then
  azar() { openssl rand -hex 24; }
  (umask 077; cat > "$PROYECTO/.env" <<EOF
# Generado por herramientas/vm/instalar-web.sh el $(date +%F). No va al repositorio.
URL_PUBLICA=http://$SITIO

POSTGRES_PASSWORD=$(azar)
IDENTIDAD_CLAVE_BD=$(azar)
CATALOGO_CLAVE_BD=$(azar)
INVENTARIO_CLAVE_BD=$(azar)
VENTAS_CLAVE_BD=$(azar)
PEDIDOS_CLAVE_BD=$(azar)
PAGOS_CLAVE_BD=$(azar)
RABBITMQ_USUARIO=nutriexpress
RABBITMQ_CLAVE=$(azar)
REDIS_CLAVE=$(azar)

# Cobro (HU-27): sin appkey queda en modo Simulado. Para Libélula, poner la appkey de
# PRUEBA de su manual y el correo (detalle en LEEME.md): no puede avisar del pago a
# esta red, así que ms-pagos le pregunta el estado.
PAGO_URL_PUBLICA=http://$SITIO
PAGO_SECRETO_AVISOS=$(azar)
LIBELULA_URL_BASE=
LIBELULA_API_KEY=
LIBELULA_EMAIL_COMERCIO=

# Correo: el Postfix de esta VM, que lo reenvía a TecnoCorreo.
CORREO_REMITENTE="NutriExpress <no-responder@tecnologia.web>"
EOF
  )
  echo "   creado"
else
  echo "   ya existía: no se cambia"
fi

echo "== 3. Actualización automática desde GitHub (cada 2 minutos)"
install -d -m 755 "$CONFIG"
install -m 644 "$AQUI/docker-compose.vm.yml" "$CONFIG/docker-compose.vm.yml"
install -m 755 "$AQUI/actualizar.sh" /usr/local/sbin/nutriexpress-actualizar
cat > /etc/systemd/system/nutriexpress-actualizar.service <<'EOF'
[Unit]
Description=NutriExpress: trae lo último de main en GitHub y despliega lo que cambió
Wants=network-online.target
After=network-online.target docker.service
Requires=docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/nutriexpress-actualizar
# La primera construcción tarda mucho en una VM: sin límite de tiempo.
TimeoutStartSec=infinity
Nice=10
EOF
cat > /etc/systemd/system/nutriexpress-actualizar.timer <<'EOF'
[Unit]
Description=NutriExpress: busca cambios en GitHub cada 2 minutos

[Timer]
OnBootSec=3min
OnUnitInactiveSec=2min
AccuracySec=10s

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload

echo "== 4. Certificado HTTPS de esta VM"
# La clave privada nace y se queda aquí. A TecnoCorreo viaja solo el pedido (web.csr):
# su autoridad lo firma (instalar-correo.sh) y devuelve web.crt, que se deja junto a
# este script. Hace falta HTTPS: Chrome bloquea el http:// de estos nombres, y el
# navegador solo da la ubicación (seguimiento del repartidor) en una página segura.
TLS=/etc/ssl/nutriexpress
install -d -m 755 "$TLS"
if [ ! -f "$TLS/web.key" ]; then
  (umask 077; openssl req -newkey rsa:2048 -nodes -sha256 -keyout "$TLS/web.key" -out "$TLS/web.csr" -subj "/CN=$SITIO" 2>/dev/null)
  chmod 644 "$TLS/web.csr"
fi
if [ -f "$AQUI/web.crt" ]; then install -m 644 "$AQUI/web.crt" "$TLS/web.crt"; fi
if [ -f "$TLS/web.crt" ]; then
  # El certificado tiene que ser el de esta clave: si no, Apache no arrancaría.
  if [ "$(openssl x509 -in "$TLS/web.crt" -noout -pubkey)" = "$(openssl pkey -in "$TLS/web.key" -pubout)" ]; then
    echo "   $(openssl x509 -in "$TLS/web.crt" -noout -enddate)"
  else
    echo "   web.crt no corresponde a la clave de esta VM: se sigue sin HTTPS" >&2
    rm -f "$TLS/web.crt"
  fi
else
  echo "   falta web.crt: firme $TLS/web.csr en TecnoCorreo y vuelva a correr este script"
fi

echo "== 5. Apache: $SITIO (80, 443 y http://192.168.56.11:8081) y reenvío de $WEBMAIL"
a2enmod -q proxy proxy_http
[ -f "$TLS/web.crt" ] && a2enmod -q ssl

# sitio <nombre> <puertos> <https: si|no> <líneas propias>
sitio() {
  echo "<VirtualHost $2>"
  echo "    ServerName $1"
  if [ "$3" = si ]; then
    echo "    SSLEngine on"
    echo "    SSLCertificateFile    $TLS/web.crt"
    echo "    SSLCertificateKeyFile $TLS/web.key"
  fi
  echo "    ProxyPreserveHost On"
  echo "$4"
  echo "    ErrorLog  \${APACHE_LOG_DIR}/${1%%.*}-error.log"
  echo "    CustomLog \${APACHE_LOG_DIR}/${1%%.*}-access.log combined"
  echo "</VirtualHost>"
}
PROXY_NUTRIEXPRESS='    # El gateway responde en JSON con 503 si un servicio está caído: se deja pasar tal cual.
    ProxyTimeout 90
    ProxyPass        /api http://127.0.0.1:8090/api
    ProxyPassReverse /api http://127.0.0.1:8090/api
    ProxyPass        /    http://127.0.0.1:3000/
    ProxyPassReverse /    http://127.0.0.1:3000/'
PROXY_WEBMAIL="    ProxyPass        / http://$IP_CORREO/
    ProxyPassReverse / http://$IP_CORREO/"
{
  echo "# NutriExpress (microservicios). Lo escribe herramientas/vm/instalar-web.sh."
  echo "# Los demás sitios de esta VM (ejercicios PHP) no pasan por aquí."
  echo "Listen 8081"
  sitio "$SITIO" "*:80 *:8081" no "$PROXY_NUTRIEXPRESS"
  [ ! -f "$TLS/web.crt" ] || sitio "$SITIO" "*:443" si "$PROXY_NUTRIEXPRESS"
} > /etc/apache2/sites-available/nutriexpress.conf
{
  echo "# Roundcube vive en TecnoCorreo (herramientas/vm/instalar-correo.sh). Antes estaba"
  echo "# aquí: un equipo que todavía tenga guardada la dirección anterior llega igual."
  sitio "$WEBMAIL" "*:80" no "$PROXY_WEBMAIL"
  [ ! -f "$TLS/web.crt" ] || sitio "$WEBMAIL" "*:443" si "$PROXY_WEBMAIL"
} > /etc/apache2/sites-available/webmail.conf
a2ensite -q nutriexpress webmail
apache2ctl configtest 2>&1 | tail -1
# restart y no reload: abrir el puerto 443 por primera vez lo necesita.
systemctl restart apache2

echo "== 6. Postfix: recibe de los contenedores y reenvía con TLS a $CORREO"
# Escucha también en la red de Docker, pero solo atiende a esta máquina y a sus
# contenedores: para el resto de la red no hay servidor de correo aquí.
postconf -e \
  "inet_interfaces = all" \
  "mynetworks = 127.0.0.0/8 [::ffff:127.0.0.0]/104 [::1]/128 172.16.0.0/12" \
  "smtpd_client_restrictions = permit_mynetworks, reject" \
  "relayhost = [$CORREO]:25" \
  "smtp_tls_security_level = encrypt"
install -d /etc/systemd/system/postfix@.service.d
cat > /etc/systemd/system/postfix@.service.d/arranque-lento.conf <<'EOF'
[Service]
# La VM arranca lento: con los 90 s de fábrica, systemd cortaba a Postfix.
TimeoutStartSec=10min
EOF
systemctl daemon-reload
systemctl restart postfix@-.service
echo "   postfix: $(systemctl is-active postfix@-.service)"

echo "== 7. Primera construcción, en segundo plano (tarda; se sigue con journalctl)"
systemctl enable -q --now nutriexpress-actualizar.timer
systemctl start --no-block nutriexpress-actualizar.service
echo "   journalctl -fu nutriexpress-actualizar"
