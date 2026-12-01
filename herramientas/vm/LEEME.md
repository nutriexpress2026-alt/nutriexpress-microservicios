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

**Disco:** la VM tiene 30 GB y quedan unos 3,5 GB libres. Antes de cada construcción, si hay menos de
2 GB se borra la caché de Docker. Si aun así hay menos de 1,2 GB, la actualización se detiene con un
mensaje, porque con el disco lleno PostgreSQL deja de funcionar.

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

El cobro queda en modo **Simulado**: Libélula no podría avisar del pago a una dirección que solo existe
en esta red.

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

## Convivencia con la PC

- VirtualBox usa el puerto **8080** de Windows para el reenvío «WEB» de UbuntuTW (los ejercicios PHP). Es
  el mismo puerto del gateway de `docker compose up` en la PC: con UbuntuTW encendida, el gateway de la
  PC no puede abrirlo. Para usar los dos a la vez, cambiar el puerto del anfitrión de esa regla (por
  ejemplo, a 8088) en VirtualBox: *Configuración → Red → Adaptador 1 → Reenvío de puertos*.
- Las dos VMs pueden usar unos 8 GB de memoria.
- **UbuntuTW va lenta, y a ratos se congela, cuando construye o levanta todo por primera vez** (la
  pausa más larga duró casi 4 minutos). En esta PC está activo el hipervisor de Windows (lo necesita Docker
  Desktop) y VirtualBox pasa a un modo compatible más lento: en `VBox.log` se ve como
  `Attempting fall back to NEM: VT-x is not available`. No era falta de memoria ni de disco. La causa
  exacta de las pausas no quedó demostrada. Ya con todo arriba no se repitió (medido desde Windows el
  30-nov, con 2 procesadores): respondió entre el 98 % y el 100 % de las consultas en reposo, con 8 usuarios
  a la vez, al reiniciar RabbitMQ y durante una actualización.
- Para saber si la VM está congelada, hay que medir **desde afuera** (por ejemplo, pedir `/api/health` cada
  3 s). Los avisos `GuestHeartBeat` de `VBox.log` no alcanzan: se escriben recién cuando la pausa termina,
  y también aparecen cuando la VM sigue respondiendo.
- **Una actualización grande tarda.** La del 1-dic (los siete servicios y el portal) tardó unos 45 minutos
  en construirse; mientras tanto, la versión anterior siguió respondiendo. Después, la API quedó caída o
  intermitente unos 20 minutos: tras el cambio de versión, Docker reiniciaba el gateway sin parar (salida
  137, sin falta de memoria, con `cannot delete running task` en su registro). Los servicios no tenían
  problemas. Se arregló sola en el segundo intento. Por qué Docker perdió la cuenta de ese contenedor no
  quedó demostrado. Para ver si vuelve a pasar:
  `sudo docker inspect -f '{{.RestartCount}}' nutriexpress-gateway-1`.
- **Si Windows se suspende, las VMs se detienen y al volver tienen la hora atrasada** hasta que consultan
  el servidor de hora (en UbuntuTW, hasta 34 minutos). Mientras tanto, lo que se registre queda con la hora
  equivocada. Para corregirla ya, en las dos: `sudo systemctl restart systemd-timesyncd`.
- **Al encender** (medido reiniciando las dos a la vez): TecnoCorreo queda lista en unos 3 min 30 s y
  NutriExpress, en unos 7 minutos. RabbitMQ es el último; los servicios se conectan solos.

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
