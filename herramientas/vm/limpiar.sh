#!/usr/bin/env bash
# Limpia una VM del laboratorio (UbuntuTW o TecnoCorreo) sin tocar lo que usa (HT-04):
#
#   sudo bash limpiar.sh
#
# Borra solo lo que sobra o se puede volver a bajar: instaladores ya usados, versiones viejas
# de los programas snap, núcleos viejos (conserva el que está en uso y el anterior), registros
# antiguos y, en UbuntuTW, las imágenes de Docker sin nombre que ningún contenedor usa.
#
# No toca: los microservicios ni sus datos, los buzones, Postfix, Dovecot, Roundcube, el DNS,
# Apache, los ejercicios PHP, MySQL, los respaldos de /var/backups ni el escritorio. Las
# actualizaciones de seguridad automáticas siguen. Se puede repetir.
set -uo pipefail
[ "$(id -u)" = 0 ] || { echo "Se corre como administrador: sudo bash limpiar.sh" >&2; exit 1; }
# LANGUAGE también: con «es_BO», snap escribe «desactivado» aunque LC_ALL sea C.
export DEBIAN_FRONTEND=noninteractive LC_ALL=C LANG=C LANGUAGE=

libre_mb() { df --output=avail -BM / | tail -1 | tr -dc '0-9'; }
ANTES=$(libre_mb)
servicios() { systemctl list-units --type=service --state=running --no-legend --plain | awk '{print $1}' | grep -E '^(apache2|mysql|docker|containerd|postfix@-|dovecot|named|ssh)\.service$' | sort; }
SERVICIOS=$(servicios)
echo "== $(hostname): $ANTES MB libres"

echo "== 1. Instaladores ya usados"
apt-get clean

echo "== 2. Paquetes que ya nadie usa y núcleos viejos"
# Solo se quita si toda la lista es de este tipo. Si aparece otra cosa, se deja para revisarla.
QUITAR=$(apt-get -s autoremove 2>/dev/null | awk '/^Remv/ {print $2}')
CONOCIDOS='^(linux-(image|headers|modules|modules-extra|tools|hwe-[0-9.]+-(headers|tools))-[0-9].*|libfwupd.*|libgcab.*|libsmbios.*|libreoffice-ogltrans|libllvm[0-9]+.*|libflashrom.*|libftdi.*)$'
OTROS=$(grep -vE "$CONOCIDOS" <<<"$QUITAR" | grep -v '^$' || true)
if [ -z "$QUITAR" ]; then
  echo "   no hay"
elif [ -n "$OTROS" ]; then
  echo "   no se quita nada: aparecieron paquetes para revisar: $(paste -sd' ' <<<"$OTROS")"
elif grep -q "$(uname -r)" <<<"$QUITAR"; then
  echo "   no se quita nada: la lista incluye el núcleo en uso"
else
  apt-get -y -q autoremove > /tmp/limpiar-apt.log 2>&1 && echo "   $(wc -l <<<"$QUITAR") paquetes quitados" || { echo "   ERROR:"; tail -5 /tmp/limpiar-apt.log; }
  rm -f /tmp/limpiar-apt.log
fi
echo "   núcleos: $(dpkg -l 'linux-image-[0-9]*' 2>/dev/null | awk '/^ii/ {print $2}' | sed 's/linux-image-//' | paste -sd' ') (en uso: $(uname -r))"

echo "== 3. Versiones viejas de los programas snap"
if command -v snap > /dev/null; then
  snap set system refresh.retain=2 2>/dev/null || true
  n=0
  while read -r nombre revision; do
    [ -n "$nombre" ] && snap remove "$nombre" --revision="$revision" > /dev/null 2>&1 && n=$((n + 1))
  done < <(snap list --all 2>/dev/null | awk '/disabled/ {print $1, $3}')
  echo "   $n quitadas"
fi

echo "== 4. Registros antiguos (se guardan los últimos 120 MB)"
mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=150M\n' > /etc/systemd/journald.conf.d/nutriexpress.conf
journalctl --rotate > /dev/null 2>&1
journalctl --vacuum-size=120M > /dev/null 2>&1
echo "   quedan $(du -sh /var/log/journal 2>/dev/null | cut -f1)"

if command -v docker > /dev/null; then
  echo "== 5. Docker: imágenes sin nombre que ningún contenedor usa"
  docker image prune -f | tail -1
fi

echo "== 6. Ajustes"
# Si Linux se cae (kernel panic), la VM se reinicia sola en vez de quedar trabada para siempre.
echo 'kernel.panic = 20' > /etc/sysctl.d/90-nutriexpress-reinicio.conf
sysctl -q -p /etc/sysctl.d/90-nutriexpress-reinicio.conf
echo "   si el núcleo se cae, se reinicia a los $(sysctl -n kernel.panic) s"
# El aviso gráfico de actualizaciones llegó a usar el 70 % de un procesador durante 40
# minutos. Se apaga solo ese aviso: las de seguridad se siguen instalando solas.
for casa in /home/*; do
  usuario=$(basename "$casa")
  [ -d "$casa" ] && id "$usuario" > /dev/null 2>&1 || continue
  install -d -o "$usuario" -g "$(id -gn "$usuario")" "$casa/.config" "$casa/.config/autostart"
  printf '[Desktop Entry]\nType=Application\nName=update-notifier\nExec=update-notifier\nHidden=true\n' > "$casa/.config/autostart/update-notifier.desktop"
  chown "$usuario:$(id -gn "$usuario")" "$casa/.config/autostart/update-notifier.desktop"
done
[ -f /etc/update-manager/release-upgrades ] && sed -i 's/^Prompt=.*/Prompt=never/' /etc/update-manager/release-upgrades
echo "   aviso gráfico de actualizaciones apagado; seguridad automática: $(systemctl is-enabled unattended-upgrades 2>/dev/null)"

DESPUES=$(libre_mb)
echo "== Listo: $DESPUES MB libres (se liberaron $((DESPUES - ANTES)) MB)"
if [ "$(servicios)" = "$SERVICIOS" ]; then
  echo "   siguen funcionando los mismos servicios: $(paste -sd' ' <<<"$SERVICIOS" | sed 's/\.service//g')"
else
  echo "   ATENCIÓN: cambiaron los servicios encendidos:"
  diff <(echo "$SERVICIOS") <(servicios)
fi
