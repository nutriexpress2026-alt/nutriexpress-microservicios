# NutriExpress en las máquinas virtuales del laboratorio (HT-04)

Desde el 30-nov-2026 los microservicios corren también en las dos VMs de VirtualBox del laboratorio, con
el mismo reparto que el VPS (`herramientas/vps/`): una VM **web** y otra que es **solo servidor de
correo**. Reemplaza al monolito que estaba en UbuntuTW.

```
Windows ──► Apache de UbuntuTW (80, 443 y 8081)
              ├─ /api ─► 127.0.0.1:8090  API Gateway (nginx) ─► 7 microservicios (Docker)
              └─ resto ► 127.0.0.1:3000  portal Next.js (Docker)

ms-reportes ──► Postfix de UbuntuTW ──SMTP con TLS──► Postfix de TecnoCorreo ──► buzón (Dovecot)
 (Docker)        192.168.56.11                         192.168.56.10                 ▲
                                                                        Roundcube ───┘
GitHub (main) ──cada 2 minutos──► nutriexpress-actualizar, en UbuntuTW
```

| | UbuntuTW (web) | TecnoCorreo (correo) |
|---|---|---|
| IP y alias SSH | `192.168.56.11`, `ssh UbuntuTW` | `192.168.56.10`, `ssh TecnoCorreo` |
| Qué corre | Los microservicios en `/opt/nutriexpress` (Docker), Apache y un Postfix que solo reenvía | Postfix, Dovecot, Roundcube (Apache) y el DNS de `tecnologia.web` (BIND) |
| Direcciones | `https://nutriexpress.tecnologia.web` o `http://192.168.56.11:8081` | `https://webmail.tecnologia.web` o `http://192.168.56.10` |

En UbuntuTW siguen, sin cambios, los ejercicios PHP de `/var/www/html` y MySQL.

## Direcciones y HTTPS

Chrome bloquea el `http://` de los nombres `.tecnologia.web`, así que los dos sitios tienen HTTPS con un
certificado de la **autoridad del laboratorio** (`/etc/ssl/correo-nutriexpress/ca.crt`, en TecnoCorreo).
Let's Encrypt no sirve: estos nombres solo existen en esta red. Además, el navegador solo da la
ubicación (el seguimiento del repartidor) en una página segura.

Mientras Windows no conozca esa autoridad, el navegador avisa que la conexión no es privada. Para que
confíe, se instala **una vez** la autoridad (`ca.crt`): doble clic → *Instalar certificado* → *Usuario
actual* → *Colocar todos los certificados en el siguiente almacén* → **Entidades de certificación raíz de
confianza**. Está limitada (`nameConstraints`) a `tecnologia.web` y a `192.168.56.x`: no sirve para
suplantar otros sitios. Su clave (`ca.key`) no sale de TecnoCorreo.

## Actualización automática desde GitHub

`nutriexpress-actualizar.timer` corre cada 2 minutos (y unos minutos después de encender la VM):

1. Consulta `main` en GitHub. El repositorio es público: la VM no guarda ninguna contraseña de GitHub.
2. Si hay un commit nuevo, lo baja y reconstruye **solo los servicios que cambiaron**. Un cambio en
   `docs/` no reconstruye nada.
3. Levanta la versión nueva y comprueba que respondan el portal, el gateway y los siete servicios.

**Disco:** la VM tiene 30 GB y quedan unos 4,5 GB libres. Antes de cada construcción, si hay menos de
2 GB se borra la caché de Docker. Si aun así hay menos de 1,2 GB, la actualización se detiene con un
mensaje, porque con el disco lleno PostgreSQL deja de funcionar.

Desde la PC, `.\publicar` hace todo esto y espera el resultado (guía: [`../PUBLICAR.md`](../PUBLICAR.md)).

Si algo no compila, **sigue corriendo la versión anterior** y se intenta de nuevo, hasta 3 veces por
commit. Cuentan los commits **subidos a `main`** (`git push`): un commit que quedó solo en la PC, o en
otra rama, no llega. Si la VM está apagada, se pone al día al encenderla (necesita internet).

| Para qué (en UbuntuTW) | Comando |
|---|---|
| Ver qué está haciendo | `journalctl -fu nutriexpress-actualizar` |
| Versiones desplegadas | `cat /var/lib/nutriexpress-vm/historial` |
| Buscar cambios ya | `sudo nutriexpress-actualizar` |
| Reconstruir todo (o reintentar un commit que falló 3 veces) | `sudo nutriexpress-actualizar --forzar` |
| Pausar y reanudar | `sudo systemctl stop nutriexpress-actualizar.timer` / `start` |
| Estado de los contenedores | `sudo docker ps` |
| Registro de un servicio | `sudo docker logs -f nutriexpress-ms-pedidos-1` |

**Cobro con Libélula en modo Real, como el VPS** (desde el 1-dic-2026), pero con la appkey **de prueba**
que Libélula publica en su manual (Manual WooCommerce v2.6, paso 6). Está en el `.env` de la VM (respaldo
del anterior: `/var/backups/nutriexpress-env-antes-libelula-*`). Libélula no puede avisar del pago a esta
red, así que ms-pagos le pregunta el estado mientras el cobro está en pantalla y antes de vencerlo
(15 minutos). Si el cliente paga y cierra la ventana, el cobro se confirma al vencer el plazo.

- Esa appkey es pública: quien tenga el manual ve los cobros hechos con ella. No usar datos personales
  reales ni pagar sus cobros con dinero real.
- Con esta appkey, Libélula no manda la imagen del QR: la pantalla ofrece el botón «Abrir la página de
  pago y escanear su QR». El personal puede usar «Ya me pagó».
- Para volver al modo simulado: como administrador, *Mi perfil → Modo de cobro → Simulado*.

## Correo

Igual que en el VPS (`herramientas/vps/CORREO.md`), con el dominio `tecnologia.web`:

- NutriExpress manda como `no-responder@tecnologia.web`. Las respuestas llegan al buzón `soporte`, igual
  que lo dirigido a `nutriexpress@`, `postmaster@` y `root@`.
- El Postfix de UbuntuTW solo atiende a su propia máquina y a sus contenedores. Guarda en cola y
  reenvía con TLS (`smtp_tls_security_level = encrypt`): si TecnoCorreo está apagado, el correo espera.
- También acepta la dirección corta `usuario@correotecnoweb`, como en el VPS.
- **Roundcube**: se entra con el usuario (`soporte`) y la contraseña de su buzón. También sirve la
  dirección completa, pero Roundcube la toma como otra cuenta, con su propia libreta y preferencias;
  conviene usar siempre el nombre corto. Pasaron la libreta y las preferencias del Roundcube anterior.
  UbuntuTW reenvía `webmail.tecnologia.web` a TecnoCorreo, para los equipos que todavía tengan
  guardada la dirección anterior.
- Cada buzón es un usuario de Linux de TecnoCorreo. Crear uno: `sudo adduser --gecos "" cocina`.

| Puerto de TecnoCorreo | Para qué |
|---|---|
| 25 | Recibir correo. Desde `192.168.56.x` también reenvía, como antes |
| 587 | Enviar con usuario y contraseña (TLS obligatorio); lo usa Roundcube |
| 993 / 995 | Leer por IMAP / POP3 con TLS |
| 143 / 110 | IMAP / POP3 como en el laboratorio: las cuentas de Thunderbird no cambian |

| Para qué (en TecnoCorreo) | Comando |
|---|---|
| ¿Está todo encendido? | `systemctl is-active postfix@- dovecot apache2 named` |
| Ver el correo en vivo | `sudo tail -f /var/log/mail.log` |
| Cola (aquí y en UbuntuTW) | `mailq` · reintentar: `sudo postqueue -f` |

`systemctl is-active postfix` no sirve para saber si Postfix funciona: en Ubuntu es un envoltorio. La
unidad real es `postfix@-`. Al encender las VMs, systemd la cortaba a los 90 s; ahora tiene 10 minutos
(`/etc/systemd/system/postfix@.service.d/arranque-lento.conf`).

## Instalarlo de nuevo

Los dos scripts se pueden repetir sin perder datos. Cada VM necesita una copia de esta carpeta
(`scp -r herramientas/vm UbuntuTW:`).

1. **UbuntuTW**: `sudo apt install docker.io docker-compose-v2 docker-buildx` y
   `sudo bash instalar-web.sh`. Descarga el proyecto, crea sus contraseñas en `/opt/nutriexpress/.env`,
   configura Apache, Postfix y la actualización, y crea el pedido de certificado
   `/etc/ssl/nutriexpress/web.csr`.
2. **TecnoCorreo**: con `web.csr` junto al script, `sudo bash instalar-correo.sh` lo firma y deja
   `web.crt` en la misma carpeta.
3. **UbuntuTW**: con `web.crt` junto al script, `sudo bash instalar-web.sh` otra vez activa HTTPS.

La primera construcción tarda: descarga las librerías de cada servicio por la red de VirtualBox.

## Encenderlas y que anden rápido

**Encender las VMs con `.\encender-vms`** (desde la carpeta del proyecto, en Windows), no con el botón
*Iniciar* de VirtualBox. Para ver su pantalla: en VirtualBox, clic derecho en la VM → *Mostrar*.

Las dos VMs tenían dos problemas distintos, medidos el 1-dic-2026 en una i5-13420H:

1. **Lentitud: Windows las ponía en los procesadores lentos.** Esa PC tiene 8 procesadores rápidos y 4
   lentos, y las VMs sin ventana quedaban en los lentos mientras los rápidos estaban libres. El modo de
   energía de Windows casi no lo cambia. VirtualBox no deja moverlas ya encendidas, así que
   `encender.ps1` las enciende desde un proceso limitado a los rápidos (los detecta solo).
2. **Pausas y caídas de UbuntuTW: con 2 procesadores virtuales.** Como Docker Desktop usa el hipervisor de
   Windows, VirtualBox corre en un modo compatible (NEM: en `VBox.log`, `VT-x is not available`). Con 2
   procesadores, se quedaba sin responder hasta 158 s al arrancar, y el 1-dic Linux se cayó
   (`Kernel panic - not syncing: Fatal exception in interrupt`). **Con 1, en cuatro arranques: ninguna
   pausa.** TecnoCorreo tiene 2 y no tuvo ninguna. Por qué falla con 2 no quedó demostrado; no es el
   núcleo de Linux (pasó con dos versiones).

| UbuntuTW | Antes | Ahora |
|---|---|---|
| NutriExpress listo después de encenderla | 529 s | unos 2 minutos |
| Peor pausa con el sistema ya listo | 158 s | ninguna de 6 s o más |
| Inventario con «6 meses» | 3 a 7 s | 1,4 a 2,7 s |

**No volver a probar** (`VBoxManage modifyvm UbuntuTW`):

- `--paravirt-provider hyperv`: parece perfecto desde afuera (arranca rápido, sin pausas), pero
  **descontrola el reloj**: dormir 10 s tardaba 2, y Linux creía llevar más de 4 horas encendido a los pocos
  minutos. Las ventas quedarían con la hora equivocada. Al probar un cambio, mirar también por dentro:
  `time ssh UbuntuTW sleep 10` tiene que tardar unos 11 s.
- `--paravirt-provider none`, o 2 procesadores: vuelven las pausas largas.

También se cambió en las dos: la placa de red a `virtio` (las direcciones siguen iguales) y se quitó la
unidad de CD vacía, que el núcleo señalaba en sus avisos de lentitud. Solos no eliminaron las pausas.
TecnoCorreo pasó de 4 a 2 GB de memoria (usa cerca de 1). Para volver a lo anterior, la configuración
original está en `C:\Users\flore\respaldos-vm\configuracion-20261201`.

Si el núcleo se cae, la VM **se reinicia sola a los 20 segundos** (antes quedaba trabada, con los
procesadores al máximo, hasta que alguien la apagara).

## Limpieza

`sudo bash limpiar.sh` en cada VM (copiarlo con `scp herramientas/vm/limpiar.sh UbuntuTW:`). Borra lo que
sobra o se puede volver a bajar: instaladores, versiones viejas de snap, núcleos viejos (deja el que está en
uso y el anterior), registros antiguos e imágenes de Docker sin nombre. Si `apt` quiere quitar un paquete que
no conoce, no quita ninguno. Al terminar comprueba que sigan los mismos servicios. Apaga solo el aviso
gráfico de actualizaciones, que llegó a usar el 70 % de un procesador; las de seguridad siguen solas.

El 1-dic, UbuntuTW pasó de 1,8 a 4,5 GB libres, y TecnoCorreo, de 16,5 a 17,7. **Con menos de 2 GB, cada
actualización borra la caché de Docker** y tiene que bajar de nuevo las librerías: es mucho más lenta y,
si falla la descarga, se repite.

## Convivencia con la PC

- VirtualBox usa el puerto **8080** de Windows para el reenvío «WEB» de UbuntuTW (los ejercicios PHP). Es
  el mismo puerto del gateway de `docker compose up` en la PC: con UbuntuTW encendida, el gateway de la
  PC no puede abrirlo. Para usar los dos a la vez, cambiar el puerto del anfitrión de esa regla (por
  ejemplo, a 8088) en VirtualBox: *Configuración → Red → Adaptador 1 → Reenvío de puertos*.
- Entre las dos pueden usar unos 6 GB de memoria.
- Para saber si la VM está trabada, hay que medir **desde afuera** (por ejemplo, pedir `/api/health` cada
  3 s) **y revisar el reloj por dentro**. Los avisos `GuestHeartBeat` de `VBox.log` no alcanzan: se escriben
  recién cuando la pausa termina, y a veces faltan. Si está trabada del todo, la pantalla
  (`VBoxManage controlvm UbuntuTW screenshotpng pantalla.png`) muestra los últimos mensajes de Linux.
- **El gateway se reinicia solo si cambió su configuración.** Vuelve a buscar la dirección de cada
  servicio cada 10 s, así que no hace falta en cada actualización. El 1-dic, justo después de ese
  reinicio, Docker siguió reiniciándolo (37 veces, salida 137, `cannot delete running task`) y la API
  quedó intermitente unos 20 minutos. Si vuelve a pasar durante una actualización, se crea de nuevo.
- **Si Windows se suspende, las VMs se detienen y al volver tienen la hora atrasada** hasta que consultan
  el servidor de hora (en UbuntuTW, hasta 34 minutos). Mientras tanto, lo que se registre queda con la hora
  equivocada. Para corregirla ya, en las dos: `sudo systemctl restart systemd-timesyncd`.

## Respaldos del 30-nov-2026 y vuelta atrás

| Qué | Dónde |
|---|---|
| Monolito: código con su historial de Git, `.env`, base (`pg_dump`), servicios y configuración de Apache, Postfix y Roundcube | `/var/backups/monolito-nutriexpress-20261130/` en UbuntuTW (solo root) |
| Configuración y buzones de TecnoCorreo antes del cambio | `/var/backups/correo-antes-20261130/` en TecnoCorreo (solo root) |
| Copia de los dos | `C:\Users\flore\respaldos-vm\20261130` (fuera de OneDrive: tiene claves) |

El 1-dic-2026 se cargaron en la VM los datos de demostración de la PC (seis meses). Los que tenía antes
están en `/var/backups/nutriexpress-vm-antes-de-cargar-20261201-005605/` (solo root).

Las instantáneas de VirtualBox `antes-microservicios-20261130` se borraron el 30-nov-2026, con todo
conforme: hacían más lentas las VMs. Para volver atrás quedan estos respaldos.
