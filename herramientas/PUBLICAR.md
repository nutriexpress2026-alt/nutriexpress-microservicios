# Publicar los cambios con un solo comando (HT-04)

Desde la carpeta del proyecto, en PowerShell:

```powershell
.\publicar "HU-28: qué cambió"
```

Guarda los cambios, los prueba, los sube a GitHub y los instala en **esta PC, la VM UbuntuTW y el VPS**.
Al final muestra cómo quedó cada lugar. Docker Desktop tiene que estar encendido.

| Opción | Para qué |
|---|---|
| `-Simular` | Muestra qué haría, sin cambiar nada |
| `-SinVps` | Deja el VPS para después |
| `-SinVm` | Deja la VM para después (se actualiza sola cuando esté encendida) |

## Qué hace, en orden

1. **Revisa el estado** antes de cambiar nada: que esté en `main`, que GitHub y Docker respondan y que se
   pueda entrar al VPS. Si la VM está apagada, la enciende.
2. **Guarda los cambios** en un commit. Se detiene si encuentra una clave dentro de un archivo o uno de
   más de 25 MB. Los `.env`, las llaves y los archivos de trabajo quedan afuera.
3. **Trae lo que el otro subió.** Si los dos cambiaron lo mismo, se detiene sin pisar nada: el commit
   queda guardado en la PC y hay que juntar los cambios a mano (o pedírselo a Claude).
4. **Prueba y construye lo que cambió**: revisión del código, pruebas e imagen de cada servicio, y lo
   mismo con el portal. **Si algo falla, no sube nada.**
5. **Sube a GitHub** (nunca con `--force`) **e instala.** La PC queda lista, el VPS se actualiza con
   `herramientas/vps/actualizar.sh` y la VM toma el cambio de GitHub, como siempre.
6. **Comprueba** que respondan el portal y la API de la VM y del VPS, y muestra el resumen.

**Se puede repetir sin riesgo.** Sin cambios nuevos, solo instala donde falte. Si algo falló a mitad (por
ejemplo, no había acceso al VPS), se corrige y se ejecuta `.\publicar` otra vez.

Los datos no se publican: cada lugar conserva los suyos, sus contraseñas y su modo de cobro.

## Acceso al VPS (una sola vez en cada PC)

El VPS se abre con una llave SSH protegida por una frase. `publicar` la pide si hace falta, pero es más
cómodo que Windows la recuerde (también después de reiniciar):

```powershell
& "$env:WINDIR\System32\OpenSSH\ssh-add.exe" "$env:USERPROFILE\.ssh\vps_chatbot"
```

Para que deje de recordarla: el mismo comando con `-d` antes de la ruta. En `~/.ssh/config`, el VPS se llama
`chatbot-vps` (si en esa PC tiene otro nombre, se indica con `$env:NX_VPS`) y su `IdentityFile` tiene que
ser la llave que ese servidor acepta.

## Si algo falla

| Mensaje | Qué hacer |
|---|---|
| **no se puede entrar al VPS** | Cargar la llave (arriba), o publicar lo demás con `-SinVps` |
| **sus cambios chocan con los que hay en GitHub** | No se subió nada. Juntarlos con `git pull --rebase origin main`, o pedírselo a Claude, y repetir |
| **algo falló… No se subió nada** | Arriba está el error. Se corrige y se repite: lo nuevo se suma al commit guardado |
| **VPS: FALLÓ… sigue con la versión anterior** | El sitio no se quedó sin servicio. El detalle está arriba y el respaldo, en `/opt/respaldos-nutriexpress/antes-de-…` |
| **se cortó la conexión con el VPS** | Nada: la instalación sigue en el servidor y el comando espera el resultado |
| **VM: FALLÓ en 3 intentos** | La VM sigue con la versión anterior. Ver el motivo en la VM: `journalctl -u nutriexpress-actualizar` |

## Qué protege cada lugar

- **VPS.** Antes de cambiar algo, respalda las seis bases, MongoDB, el código y el `.env`, y comprueba que
  el respaldo se pueda leer. Construye con la versión anterior funcionando. Si la nueva no responde,
  vuelve sola a la anterior. Solo usa lo de NutriExpress: el servidor se comparte con otros proyectos.
- **VM.** Se actualiza sola desde GitHub, como cuando sube cambios la otra PC: el comando no necesita
  permisos de administrador en ella, solo espera y comprueba el resultado. Si algo no se construye,
  sigue con la versión anterior, y lo intenta hasta 3 veces.

## Cómo se probó (1-dic-2026)

Sin tocar nada real: con un GitHub de prueba, programas de mentira y un servidor SSH en un contenedor, en
PowerShell 7 y en el de Windows (5.1). Se provocaron las fallas: errores de tipos, pruebas o construcción,
llaves y archivos grandes, cambios que chocan, GitHub que rechaza, el VPS sin respuesta, una construcción
que falla en el servidor y la conexión cortada a mitad de la instalación. `vps/actualizar.sh` se ensayó
además con un respaldo incompleto, un paquete dañado, poco disco, dos actualizaciones a la vez y una
versión nueva que no responde.
