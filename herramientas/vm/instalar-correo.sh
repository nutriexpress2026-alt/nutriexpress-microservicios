#!/usr/bin/env bash
# Prepara la VM TecnoCorreo (192.168.56.10) como servidor de correo de NutriExpress,
# igual que el del VPS (herramientas/vps/CORREO.md) pero en la red local (HT-04).
# Se corre EN la VM, desde una copia de herramientas/vm:
#
#   sudo bash instalar-correo.sh
#
# Se puede repetir. Parte del laboratorio que ya existía (Postfix, Dovecot y BIND
# con el dominio tecnologia.web) y le agrega lo que tiene el VPS. No cambia los
# buzones, sus contraseñas ni sus correos, y los puertos 25, 110 y 143 siguen como
# estaban: las cuentas de Thunderbird del laboratorio no se tocan.
#
# Si junto al script hay un roundcube.sqlite (la base del Roundcube de UbuntuTW), la
# primera vez trae de ahí la libreta y las preferencias de cada usuario.
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd)

DOMINIO=tecnologia.web
SERVIDOR=mail.$DOMINIO
WEBMAIL=webmail.$DOMINIO
IP=192.168.56.10
TLS=/etc/ssl/correo-nutriexpress
ZONA=/etc/bind/db.$DOMINIO
BASE_ROUNDCUBE=/var/lib/dbconfig-common/sqlite3/roundcube/roundcube

[ "$(id -u)" = 0 ] || { echo "Se corre con sudo" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== 1. Certificado TLS (autoridad propia del laboratorio: Let's Encrypt no sirve en una red local)"
# La autoridad solo puede firmar nombres de tecnologia.web y direcciones 192.168.56.x
# (nameConstraints): aunque se instale en Windows, no sirve para suplantar otro sitio.
if [ ! -f "$TLS/correo.crt" ]; then
  install -d -m 755 "$TLS"
  (
    umask 077
    cd "$TLS"
    openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 -keyout ca.key -out ca.crt \
      -subj "/CN=Autoridad del laboratorio $DOMINIO" \
      -addext "keyUsage=critical,keyCertSign,cRLSign" \
      -addext "nameConstraints=critical,permitted;DNS:$DOMINIO,permitted;IP:192.168.56.0/255.255.255.0" 2>/dev/null
    openssl req -newkey rsa:2048 -nodes -sha256 -keyout correo.key -out correo.csr -subj "/CN=$SERVIDOR" 2>/dev/null
    printf '%s\n' \
      "basicConstraints=CA:FALSE" "keyUsage=digitalSignature,keyEncipherment" "extendedKeyUsage=serverAuth" \
      "subjectAltName=DNS:$SERVIDOR,DNS:$WEBMAIL,DNS:smtp.$DOMINIO,DNS:imap.$DOMINIO,DNS:$DOMINIO,IP:$IP" > correo.ext
    openssl x509 -req -in correo.csr -CA ca.crt -CAkey ca.key -CAcreateserial -sha256 -days 3650 \
      -extfile correo.ext -out correo.pem 2>/dev/null
    cat correo.pem ca.crt > correo.crt
    rm -f correo.csr correo.ext correo.pem
    chmod 644 ca.crt correo.crt
  )
  echo "   creado"
else
  echo "   ya existía"
fi
# Roundcube comprueba este certificado al enviar: la máquina tiene que confiar en él.
install -m 644 "$TLS/ca.crt" /usr/local/share/ca-certificates/correo-nutriexpress.crt
update-ca-certificates --fresh >/dev/null 2>&1
openssl verify "$TLS/correo.crt" | sed 's/^/   /'
# El de UbuntuTW: firma el pedido web.csr que crea instalar-web.sh (la clave queda allá).
if [ -f "$AQUI/web.csr" ]; then
  extensiones=$(mktemp)
  printf '%s\n' \
    "basicConstraints=CA:FALSE" "keyUsage=digitalSignature,keyEncipherment" "extendedKeyUsage=serverAuth" \
    "subjectAltName=DNS:nutriexpress.$DOMINIO,DNS:$WEBMAIL,DNS:cliente.$DOMINIO,IP:192.168.56.11" > "$extensiones"
  openssl x509 -req -in "$AQUI/web.csr" -CA "$TLS/ca.crt" -CAkey "$TLS/ca.key" -CAcreateserial -sha256 -days 3650 \
    -extfile "$extensiones" -out "$AQUI/web.pem" 2>/dev/null
  openssl verify "$AQUI/web.pem" | sed 's/^/   /'
  cat "$AQUI/web.pem" "$TLS/ca.crt" > "$AQUI/web.crt"
  chmod 644 "$AQUI/web.crt"
  rm -f "$extensiones" "$AQUI/web.pem"
  echo "   web.crt firmado: se copia a UbuntuTW, junto a instalar-web.sh, y se corre otra vez"
fi

echo "== 2. Dovecot: además de 110 y 143, IMAP y POP3 con TLS (993 y 995)"
cat > /etc/dovecot/conf.d/99-nutriexpress.conf <<EOF
# NutriExpress (herramientas/vm/instalar-correo.sh). Se lee al final: manda sobre lo anterior.
ssl = yes
ssl_cert = <$TLS/correo.crt
ssl_key = <$TLS/correo.key
ssl_min_protocol = TLSv1.2

# Se puede entrar como «soporte» o como «soporte@$DOMINIO».
auth_username_format = %Ln

# Postfix le pregunta a Dovecot si el usuario y la contraseña son correctos (puerto 587).
service auth {
  unix_listener /var/spool/postfix/private/auth {
    mode = 0660
    user = postfix
    group = postfix
  }
}
EOF
doveconf -n >/dev/null
systemctl restart dovecot

echo "== 3. Postfix: certificado propio y puerto 587 con TLS y contraseña"
[ -f /etc/postfix/main.cf.antes-nutriexpress ] || cp -p /etc/postfix/main.cf /etc/postfix/main.cf.antes-nutriexpress
[ -f /etc/postfix/master.cf.antes-nutriexpress ] || cp -p /etc/postfix/master.cf /etc/postfix/master.cf.antes-nutriexpress
# correotecnoweb: la dirección corta que acepta NutriExpress (gerencia@correotecnoweb), como en el VPS.
postconf -e \
  "mydestination = \$myhostname, \$mydomain, mail, localhost, correotecnoweb" \
  "smtpd_tls_cert_file = $TLS/correo.crt" \
  "smtpd_tls_key_file = $TLS/correo.key" \
  "smtpd_tls_mandatory_protocols = >=TLSv1.2" \
  "smtpd_tls_auth_only = yes" \
  "smtpd_sasl_type = dovecot" \
  "smtpd_sasl_path = private/auth"
postconf -M "submission/inet=submission inet n - y - - smtpd"
postconf -P \
  "submission/inet/syslog_name=postfix/submission" \
  "submission/inet/smtpd_tls_security_level=encrypt" \
  "submission/inet/smtpd_sasl_auth_enable=yes" \
  "submission/inet/smtpd_client_restrictions=permit_sasl_authenticated,reject" \
  "submission/inet/smtpd_relay_restrictions=permit_sasl_authenticated,reject"
install -d /etc/systemd/system/postfix@.service.d
cat > /etc/systemd/system/postfix@.service.d/arranque-lento.conf <<'EOF'
[Service]
# La VM arranca lento: con los 90 s de fábrica, systemd cortaba a Postfix.
TimeoutStartSec=10min
EOF

echo "== 4. Alias: lo que llega al remitente de NutriExpress se lee en soporte"
for alias in no-responder nutriexpress root; do
  grep -qE "^$alias:" /etc/aliases || echo "$alias: soporte" >> /etc/aliases
done
newaliases
grep -v '^#' /etc/aliases | grep . | sed 's/^/   /'
postfix check
systemctl daemon-reload
systemctl enable -q postfix@-.service 2>/dev/null || true
systemctl restart postfix@-.service

echo "== 5. Roundcube en esta máquina (como en el VPS)"
if ! dpkg -s roundcube-core >/dev/null 2>&1; then
  debconf-set-selections <<'EOF'
roundcube-core roundcube/dbconfig-install boolean true
roundcube-core roundcube/database-type select sqlite3
EOF
  apt-get -qq -o DPkg::Lock::Timeout=900 update
  apt-get -qq -y -o DPkg::Lock::Timeout=900 install apache2 libapache2-mod-php roundcube roundcube-sqlite3 sqlite3 >/var/log/instalar-roundcube.log 2>&1
fi
# La base del Roundcube anterior, una sola vez.
if [ -f "$AQUI/roundcube.sqlite" ] && [ ! -f "$BASE_ROUNDCUBE.antes-nutriexpress" ]; then
  cp -p "$BASE_ROUNDCUBE" "$BASE_ROUNDCUBE.antes-nutriexpress"
  install -o www-data -g www-data -m 660 "$AQUI/roundcube.sqlite" "$BASE_ROUNDCUBE"
  echo "   usuarios traídos: $(sqlite3 "$BASE_ROUNDCUBE" 'select count(*) from users')"
fi
cat > /etc/roundcube/nutriexpress.inc.php <<EOF
<?php
// NutriExpress (herramientas/vm/instalar-correo.sh). Se incluye al final de config.inc.php.
// El servidor se llama igual que en el Roundcube anterior: cada usuario conserva sus preferencias.
\$config['default_host'] = '$SERVIDOR';
\$config['default_port'] = 143;
// Enviar pide el usuario y la contraseña del buzón, por el puerto 587 con TLS.
\$config['smtp_server'] = 'tls://$SERVIDOR';
\$config['smtp_port'] = 587;
\$config['smtp_user'] = '%u';
\$config['smtp_pass'] = '%p';
\$config['mail_domain'] = '$DOMINIO';
\$config['product_name'] = 'Correo $DOMINIO';
\$config['language'] = 'es_ES';
\$config['skin'] = 'elastic';
\$config['create_default_folders'] = true;
\$config['enable_spellcheck'] = false;
EOF
chown root:www-data /etc/roundcube/nutriexpress.inc.php
chmod 640 /etc/roundcube/nutriexpress.inc.php
grep -q nutriexpress.inc.php /etc/roundcube/config.inc.php \
  || printf '\ninclude_once("/etc/roundcube/nutriexpress.inc.php");\n' >> /etc/roundcube/config.inc.php
php -l /etc/roundcube/config.inc.php | sed 's/^/   /'

cat > /etc/apache2/sites-available/webmail.conf <<EOF
# Roundcube (herramientas/vm/instalar-correo.sh): http://$WEBMAIL, o la IP de la VM.
# También por HTTPS, con el certificado del laboratorio (el navegador avisa que no lo conoce).
<VirtualHost *:80>
    ServerName $WEBMAIL
    ServerAlias $SERVIDOR $IP
    DocumentRoot /var/lib/roundcube/public_html
    ErrorLog  \${APACHE_LOG_DIR}/webmail-error.log
    CustomLog \${APACHE_LOG_DIR}/webmail-access.log combined
</VirtualHost>
<VirtualHost *:443>
    ServerName $WEBMAIL
    ServerAlias $SERVIDOR $IP
    DocumentRoot /var/lib/roundcube/public_html
    SSLEngine on
    SSLCertificateFile    $TLS/correo.crt
    SSLCertificateKeyFile $TLS/correo.key
    ErrorLog  \${APACHE_LOG_DIR}/webmail-error.log
    CustomLog \${APACHE_LOG_DIR}/webmail-access.log combined
</VirtualHost>
EOF
a2enmod -q ssl
a2enconf -q roundcube
a2dissite -q 000-default 2>/dev/null || true
a2ensite -q webmail
apache2ctl configtest 2>&1 | tail -1 | sed 's/^/   /'
systemctl enable -q apache2
systemctl restart apache2

echo "== 6. DNS: $WEBMAIL apunta a esta máquina"
if ! grep -qE '^webmail[[:space:]]+IN[[:space:]]+CNAME[[:space:]]+mail([[:space:]]|$)' "$ZONA"; then
  nueva=$(mktemp)
  ahora=$(date +%Y%m%d01)
  # Cambia el alias y sube el número de serie (siempre mayor que el que había).
  awk -v ahora="$ahora" '
    /Serial/ && !hecho { for (i = 1; i <= NF; i++) if ($i ~ /^[0-9]+$/) { n = ($i + 1 > ahora) ? $i + 1 : ahora; sub($i, n); hecho = 1; break } }
    /^webmail[ \t]+IN[ \t]+CNAME/ { print "webmail IN      CNAME   mail        ; Roundcube (TecnoCorreo)"; next }
    { print }' "$ZONA" > "$nueva"
  named-checkzone "$DOMINIO" "$nueva" | tail -1 | sed 's/^/   /'
  [ -f "$ZONA.antes-nutriexpress" ] || cp -p "$ZONA" "$ZONA.antes-nutriexpress"
  cat "$nueva" > "$ZONA"
  rm -f "$nueva"
  rndc reload "$DOMINIO" | sed 's/^/   /'
else
  echo "   ya estaba"
fi

echo "== Estado"
for s in postfix@- dovecot apache2 named; do printf '   %-10s %s\n' "$s" "$(systemctl is-active "$s")"; done
echo "   puertos: $(ss -tlnH | awk '{n = split($4, p, ":"); print p[n]}' | sort -un | grep -xE '25|53|80|110|143|443|587|993|995' | tr '\n' ' ')"
