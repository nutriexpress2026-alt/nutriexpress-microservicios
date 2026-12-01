# Publica los cambios de NutriExpress con un solo comando (HT-04). Desde la carpeta del proyecto:
#
#   .\publicar "HU-28: qué cambió"
#
# 1. Revisa el estado y el acceso al VPS y a la VM, antes de cambiar nada.
# 2. Guarda los cambios en un commit. Frena si hay claves o archivos que no deben subirse.
# 3. Trae lo que el otro haya subido a GitHub. Si choca con lo suyo, se detiene: nunca pisa nada.
# 4. Prueba y construye lo que cambió. Si algo falla, no sube nada.
# 5. Sube a GitHub y lo instala en la PC, en la VM y en el VPS.
# 6. Comprueba cada lugar y muestra un resumen.
#
# Se puede repetir: sin cambios nuevos, solo instala lo que falte (por ejemplo, el VPS si antes
# no había acceso). Opciones:
#
#   -Simular   muestra qué haría, sin cambiar nada
#   -SinVm     no toca la VM (se actualiza sola la próxima vez que esté encendida)
#   -SinVps    no toca el VPS (queda para la próxima vez)
#
# Funciona con PowerShell 7 y con el de Windows (5.1). Guía: herramientas/PUBLICAR.md.

[CmdletBinding()]
param(
  [Parameter(Position = 0)][string]$Mensaje = '',
  [switch]$Simular,
  [switch]$SinVm,
  [switch]$SinVps
)

$ErrorActionPreference = 'Continue'
$raiz = (Resolve-Path "$PSScriptRoot\..").Path
Set-Location $raiz
try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new() } catch { }

# NX_VPS: el nombre del VPS en ~/.ssh/config, si en esa PC es otro. NX_VPS_WEB y NX_SSH_CONFIG son
# para ensayar contra un servidor de prueba.
$VPS = if ($env:NX_VPS) { $env:NX_VPS } else { 'chatbot-vps' }
$VPS_WEB = if ($env:NX_VPS_WEB) { $env:NX_VPS_WEB } else { 'https://nutriexpress.109-123-254-213.sslip.io' }
$configSsh = if ($env:NX_SSH_CONFIG) { @('-F', $env:NX_SSH_CONFIG) } else { @() }
$VM = 'UbuntuTW'
$VM_WEB = 'http://192.168.56.11:8081'
$SERVICIOS = 'ms-identidad', 'ms-catalogo', 'ms-inventario', 'ms-pedidos', 'ms-pagos', 'ms-ventas', 'ms-reportes'
$MAXIMO_MB = 25
$inicio = Get-Date
$interactivo = -not [Console]::IsInputRedirected
$temporal = Join-Path ([IO.Path]::GetTempPath()) "nutriexpress-publicar-$PID"

# El SSH de Windows (y no el de Git) usa la llave que recuerda Windows.
$carpetaSsh = "$env:WINDIR\System32\OpenSSH"
$ssh = if (Test-Path "$carpetaSsh\ssh.exe") { "$carpetaSsh\ssh.exe" } else { 'ssh' }
$scp = if (Test-Path "$carpetaSsh\scp.exe") { "$carpetaSsh\scp.exe" } else { 'scp' }
$sshAdd = if (Test-Path "$carpetaSsh\ssh-add.exe") { "$carpetaSsh\ssh-add.exe" } else { 'ssh-add' }
$vbox = "$env:ProgramFiles\Oracle\VirtualBox\VBoxManage.exe"

$resumen = [ordered]@{ 'GitHub' = 'sin hacer'; 'Esta PC' = 'sin hacer'; "VM $VM" = 'sin hacer'; 'VPS' = 'sin hacer' }
$hayFallas = $false

function Paso($texto) { Write-Host ''; Write-Host "==> $texto" -ForegroundColor Cyan }
function Bien($texto) { Write-Host "    OK     $texto" -ForegroundColor Green }
function Info($texto) { Write-Host "    $texto" }
function Aviso($texto) { Write-Host "    AVISO  $texto" -ForegroundColor Yellow }

function Terminar($codigo) {
  if (Test-Path $temporal) { Remove-Item $temporal -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue }
  exit $codigo
}

function Detener($texto, $queHacer) {
  Write-Host ''
  Write-Host "    SE DETUVO: $texto" -ForegroundColor Red
  foreach ($linea in @($queHacer)) { if ($linea) { Write-Host "    $linea" -ForegroundColor Yellow } }
  Terminar 1
}

function Preguntar($pregunta) {
  if (-not $interactivo) { return $false }
  return (Read-Host "    $pregunta (s/n)") -match '^\s*(s|si|sí|y)\s*$'
}

# Corre un programa con su salida en un archivo. Si falla, muestra el final de esa salida.
function Correr($nombre, [scriptblock]$orden, $carpeta) {
  $registro = Join-Path $temporal "$($nombre -replace '[^\w-]', '_').log"
  if ($carpeta) { Push-Location $carpeta }
  try {
    $global:LASTEXITCODE = 0
    & $orden *> $registro
    $codigo = $LASTEXITCODE
  } finally {
    if ($carpeta) { Pop-Location }
  }
  if ($codigo -eq 0) { Bien $nombre; return $true }
  Write-Host "    FALLA  $nombre" -ForegroundColor Red
  Get-Content $registro -Tail 30 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "      $_" }
  return $false
}

function EnRemoto($equipo, $orden, $espera) {
  if (-not $espera) { $espera = 20 }
  $salida = & $ssh @configSsh -o BatchMode=yes -o "ConnectTimeout=$espera" $equipo $orden 2>$null
  return @{ codigo = $LASTEXITCODE; texto = ((@($salida) -join "`n").Trim()) }
}

function Responde($url, $buenos) {
  $codigo = & curl.exe -s -o NUL -m 12 -w '%{http_code}' $url
  return $buenos -contains $codigo
}

New-Item -ItemType Directory -Force $temporal | Out-Null

# ------------------------------------------------------------------ 1. Revisión
Paso '1/6 Reviso el estado'

foreach ($programa in 'git', 'node', 'npm', 'docker', 'curl.exe') {
  if (-not (Get-Command $programa -ErrorAction SilentlyContinue)) { Detener "falta el programa «$programa»." 'Vea INSTALACION.md.' }
}
$rama = (& git rev-parse --abbrev-ref HEAD)
if ($rama -ne 'main') { Detener "está en la rama «$rama» y se publica desde «main»." 'Cambie de rama con: git switch main' }
$carpetaGit = (& git rev-parse --git-dir)
foreach ($p in 'MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD') {
  if (Test-Path (Join-Path $carpetaGit $p)) { Detener 'Git tiene una mezcla a medio terminar.' 'Termínela o cancélela (git status lo indica) y vuelva a intentarlo.' }
}
& git fetch -q origin main 2>$null
if ($LASTEXITCODE -ne 0) { Detener 'no se pudo consultar GitHub.' 'Revise la conexión a internet.' }
Bien "rama main, GitHub responde (versión $(& git rev-parse --short origin/main))"

& docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) { Detener 'Docker no está encendido.' 'Abra Docker Desktop, espere a que diga que está listo y vuelva a intentarlo.' }
Bien 'Docker encendido'

# El acceso al VPS se revisa antes de cambiar nada.
if ($SinVps) {
  Aviso 'el VPS queda para después (-SinVps)'
  $resumen['VPS'] = 'no se tocó (-SinVps)'
} else {
  $acceso = EnRemoto $VPS 'true'
  if ($acceso.codigo -ne 0 -and $interactivo) {
    $llave = (& $ssh @configSsh -G $VPS 2>$null | Select-String '^identityfile ' | Select-Object -First 1) -replace '^identityfile\s+', ''
    if ($llave) {
      $llave = $llave -replace '^~', $env:USERPROFILE
      if (Test-Path $llave) {
        Info 'Para entrar al VPS hace falta la frase de su llave. No se ve mientras la escribe:'
        & $sshAdd $llave
        if ($LASTEXITCODE -eq 0) { $acceso = EnRemoto $VPS 'true' }
      }
    }
  }
  if ($acceso.codigo -eq 0) {
    Bien 'acceso al VPS'
  } elseif (Preguntar 'No se puede entrar al VPS. ¿Publico en los demás lugares y dejo el VPS para después?') {
    $SinVps = $true
    $resumen['VPS'] = 'sin acceso: queda para después'
  } else {
    Detener 'no se puede entrar al VPS. No se cambió nada.' @(
      'Cargue la llave (herramientas/PUBLICAR.md) o publique en los demás lugares con:',
      '  .\publicar "mensaje" -SinVps')
  }
}

# La VM: si está en esta PC y apagada, se enciende (usando solo los procesadores rápidos).
$vmAqui = (Test-Path $vbox) -and ((& $vbox list vms 2>$null) -match "^`"$VM`"")
if ($SinVm) {
  Aviso 'la VM no se toca (-SinVm)'
  $resumen["VM $VM"] = 'no se tocó (-SinVm): se actualiza sola al encenderla'
} elseif (-not $vmAqui) {
  Info "la VM $VM no está en esta PC: se actualiza sola cuando esté encendida"
  $SinVm = $true
  $resumen["VM $VM"] = 'no está en esta PC: se actualiza sola al encenderla'
} else {
  $estadoVm = ((& $vbox showvminfo $VM --machinereadable) | Select-String '^VMState=') -replace 'VMState=|"', ''
  if ($estadoVm -eq 'running') {
    Bien "la VM $VM está encendida"
  } elseif ($Simular) {
    Info "la VM $VM está apagada: se encendería"
  } else {
    Info "la VM $VM está apagada: la enciendo (tarda varios minutos en estar lista)"
    & "$PSScriptRoot\vm\encender.ps1" -Vm $VM -Silencioso | Out-Null
  }
}

# ------------------------------------------------------------------ 2. Guardar
Paso '2/6 Guardo los cambios'

# Lo que nunca se sube, aunque alguien lo agregue por error.
function Prohibido($ruta) {
  $nombre = Split-Path $ruta -Leaf
  if ($nombre -match '^\.env(\..+)?$' -and $nombre -notmatch '^\.env\.(example|test)$') { return 'archivo de contraseñas' }
  if ($nombre -match '\.(pem|key|pfx|p12|ppk|dump|kdbx)$' -or $nombre -match '^(id_rsa|id_ed25519|vps_).*' -or $nombre -eq 'cuentas.json') { return 'llave, respaldo o cuentas' }
  if ($ruta -match '^herramientas/poblar/trabajo/' -or $ruta -match '^docs/analisis-tecnico-') { return 'archivo de trabajo local' }
  return $null
}

$pendientes = @(& git -c core.quotepath=off status --porcelain --untracked-files=all | Where-Object { $_ } | ForEach-Object {
  $r = $_.Substring(3).Trim('"'); if ($r -match ' -> ') { $r = ($r -split ' -> ')[1].Trim('"') }; $r
})
# Un archivo prohibido que Git todavía no conoce no se toca: solo se deja afuera.
$afuera = @($pendientes | Where-Object { (Prohibido $_) -and -not (& git ls-files -- $_) })
$guardar = @($pendientes | Where-Object { $afuera -notcontains $_ })
foreach ($r in $afuera) { Aviso "no se sube $r ($(Prohibido $r))" }

foreach ($r in $guardar) {
  $motivo = Prohibido $r
  if ($motivo) { Detener "$r no se debe subir ($motivo)." "Quítelo con: git restore --staged -- `"$r`"" }
  $archivo = Join-Path $raiz $r
  if (Test-Path -LiteralPath $archivo -PathType Leaf) {
    $tamano = (Get-Item -LiteralPath $archivo).Length
    if ($tamano -gt $MAXIMO_MB * 1MB) { Detener "$r pesa $([Math]::Round($tamano / 1MB)) MB (máximo: $MAXIMO_MB MB)." 'GitHub no es lugar para archivos tan grandes.' }
    if ($tamano -lt 2MB -and (Select-String -LiteralPath $archivo -Pattern '-----BEGIN (RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----', '^\s*(LIBELULA_API_KEY|POSTGRES_PASSWORD|RABBITMQ_CLAVE|REDIS_CLAVE)\s*=\s*[A-Za-z0-9+/_-]{16,}\s*$' -Quiet -ErrorAction SilentlyContinue)) {
      Detener "$r tiene una clave adentro." 'Quítela de ese archivo antes de publicar.'
    }
  }
}

if ($guardar.Count -eq 0) {
  Bien 'no hay cambios sin guardar'
} elseif ($Simular) {
  Info "se guardarían $($guardar.Count) archivos:"
  $guardar | Select-Object -First 20 | ForEach-Object { Info "  $_" }
  if ($guardar.Count -gt 20) { Info "  ... y $($guardar.Count - 20) más" }
} else {
  $guardar | Select-Object -First 12 | ForEach-Object { Info $_ }
  if ($guardar.Count -gt 12) { Info "... y $($guardar.Count - 12) más" }
  if (-not $Mensaje -and $interactivo) { $Mensaje = Read-Host '    ¿Qué cambió? (por ejemplo, «HU-28: filtro por sucursal»)' }
  if (-not $Mensaje.Trim()) { Detener 'falta decir qué cambió. No se guardó nada.' 'Use: .\publicar "HU-28: qué cambió"' }
  $lista = Join-Path $temporal 'archivos.txt'
  [IO.File]::WriteAllText($lista, (($guardar -join "`0") + "`0"), [System.Text.UTF8Encoding]::new($false))
  & git add -A "--pathspec-from-file=$lista" --pathspec-file-nul 2>$null
  if ($LASTEXITCODE -ne 0) { Detener 'Git no pudo preparar los cambios.' 'Revise con: git status' }
  $textoCommit = Join-Path $temporal 'mensaje.txt'
  [IO.File]::WriteAllText($textoCommit, $Mensaje.Trim() + "`n", [System.Text.UTF8Encoding]::new($false))
  & git commit -q -F $textoCommit
  if ($LASTEXITCODE -ne 0) { Detener 'Git no pudo guardar el commit.' 'Revise con: git status' }
  Bien "guardado: $(& git log -1 --format='%h %s')"
}

# ------------------------------------------------------------------ 3. Juntar
Paso '3/6 Traigo lo que haya en GitHub'
$porTraer = [int](& git rev-list --count HEAD..origin/main)
if ($porTraer -eq 0) {
  Bien 'no hay nada nuevo'
} elseif ($Simular) {
  Info "se traerían $porTraer commits"
} else {
  if (& git status --porcelain --untracked-files=no) { Detener 'quedaron cambios sin guardar.' 'Revise con: git status' }
  & git rebase -q origin/main *> $null
  if ($LASTEXITCODE -ne 0) {
    & git rebase --abort *> $null
    Detener 'sus cambios chocan con los que hay en GitHub. No se subió nada y su commit sigue guardado en esta PC.' @(
      'Pídale a Claude que los junte, o hágalo con: git pull --rebase origin main')
  }
  Bien "$porTraer commits traídos"
}

$commit = (& git rev-parse HEAD)
$corto = $commit.Substring(0, 7)
$porSubir = [int](& git rev-list --count origin/main..HEAD)
$cambiados = @(& git -c core.quotepath=off diff --name-only origin/main HEAD)
if ($Simular) { $cambiados = @($cambiados + $guardar | Sort-Object -Unique) }

# ------------------------------------------------------------------ 4. Probar y construir
Paso '4/6 Pruebo y construyo lo que cambió'
$servicios = @($SERVICIOS | Where-Object { $s = $_; $cambiados | Where-Object { $_ -like "servicios/$s/*" } })
$portal = [bool]($cambiados | Where-Object { $_ -like 'frontend/*' })
$config = [bool]($cambiados | Where-Object { $_ -match '^(docker-compose.*\.yml|gateway/|herramientas/vm/docker-compose)' })
$guiones = @($cambiados | Where-Object { $_ -like '*.sh' -and (Test-Path -LiteralPath (Join-Path $raiz $_)) })

if ($servicios.Count -eq 0 -and -not $portal -and -not $config -and $guiones.Count -eq 0) {
  Bien 'no cambió nada que haya que probar'
} elseif ($Simular) {
  Info "servicios: $(if ($servicios) { $servicios -join ', ' } else { 'ninguno' }) | portal: $(if ($portal) { 'sí' } else { 'no' }) | configuración: $(if ($config) { 'sí' } else { 'no' }) | guiones: $($guiones.Count)"
} else {
  $todoBien = $true

  if ($guiones.Count) {
    $bash = @("$env:ProgramFiles\Git\bin\bash.exe", "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
    foreach ($g in $guiones) {
      if (-not $bash) { break }
      # Se revisa lo guardado en el commit, que es lo que llega a los servidores: ahí Git ya le
      # puso los finales de línea de Linux, aunque la copia de esta PC tenga los de Windows.
      $copia = Join-Path $temporal 'guion.sh'
      & cmd.exe /d /c "git cat-file -p `"HEAD:$g`" > `"$copia`""
      if (-not (Correr "guion $g" { & $bash -n $copia })) { $todoBien = $false }
      elseif ([IO.File]::ReadAllText($copia).Contains("`r`n")) {
        Write-Host "    FALLA  $g se guardó con finales de línea de Windows (revise .gitattributes)" -ForegroundColor Red
        $todoBien = $false
      }
    }
  }

  if ($config) {
    $urlAntes = $env:URL_PUBLICA
    $env:URL_PUBLICA = 'https://prueba.local'
    if (-not (Correr 'configuración de Docker (PC)' { & docker compose config -q })) { $todoBien = $false }
    if (-not (Correr 'configuración de Docker (servidores)' { & docker compose -f docker-compose.yml -f docker-compose.prod.yml -f herramientas/vm/docker-compose.vm.yml config -q })) { $todoBien = $false }
    $env:URL_PUBLICA = $urlAntes
  }

  # Las pruebas de los servicios usan las bases de la PC, que no chocan con la VM.
  $encendidos = @()
  if ($todoBien -and $servicios.Count) {
    $gestores = 'postgres', 'mongo', 'redis', 'rabbitmq'
    $yaEstaban = @(& docker compose ps --services --status running 2>$null)
    $encendidos = @($gestores | Where-Object { $yaEstaban -notcontains $_ })
    if (-not (Correr 'bases de datos para las pruebas' { & docker compose up -d --wait $gestores })) { $todoBien = $false }
  }
  foreach ($s in $servicios) {
    if (-not $todoBien) { break }
    $carpeta = Join-Path $raiz "servicios\$s"
    if (-not (Test-Path "$carpeta\node_modules") -or ($cambiados -contains "servicios/$s/package-lock.json")) {
      if (-not (Correr "${s}: librerías" { & npm ci --no-audit --no-fund } $carpeta)) { $todoBien = $false; break }
    }
    if ((Test-Path "$carpeta\prisma\schema.prisma") -and ($cambiados -contains "servicios/$s/prisma/schema.prisma")) {
      if (-not (Correr "${s}: cliente de la base" { & npx --no-install prisma generate } $carpeta)) { $todoBien = $false; break }
    }
    if (-not (Correr "${s}: revisión del código" { & npx --no-install tsc --noEmit } $carpeta)) { $todoBien = $false; break }
    if (-not (Correr "${s}: pruebas" { & npx --no-install vitest run } $carpeta)) { $todoBien = $false; break }
    if (-not (Correr "${s}: construcción" { & docker compose build $s })) { $todoBien = $false; break }
  }
  # Se deja como estaba: si las bases estaban apagadas, se apagan.
  if ($encendidos.Count) { & docker compose stop $encendidos *> $null }

  if ($todoBien -and $portal) {
    $carpeta = Join-Path $raiz 'frontend'
    if (-not (Test-Path "$carpeta\node_modules") -or ($cambiados -contains 'frontend/package-lock.json')) {
      if (-not (Correr 'portal: librerías' { & npm ci --no-audit --no-fund } $carpeta)) { $todoBien = $false }
    }
    if ($todoBien) { $todoBien = Correr 'portal: revisión del código' { & npx --no-install tsc --noEmit } $carpeta }
    if ($todoBien) { $todoBien = Correr 'portal: pruebas' { & npx --no-install vitest run } $carpeta }
    if ($todoBien) { $todoBien = Correr 'portal: construcción' { & npm run build } $carpeta }
  }
  if (-not $todoBien) {
    Detener "algo falló (arriba está el detalle). No se subió nada: los demás lugares siguen igual.$(if ($porSubir) { " El commit $corto quedó guardado solo en esta PC." })" @(
      'Corrija el error y vuelva a ejecutar el comando: lo nuevo se suma a lo que ya está guardado.')
  }
}

# Después de las pruebas no debe quedar nada distinto de lo que se sube.
if (-not $Simular -and (& git status --porcelain --untracked-files=no)) {
  Detener 'durante las pruebas cambió un archivo del proyecto. No se subió nada.' 'Revise con: git status'
}

# ------------------------------------------------------------------ 5. Subir e instalar
Paso '5/6 Subo a GitHub e instalo'
if ($Simular) {
  Info "se subirían $porSubir commits a GitHub$(if ($guardar.Count) { ', más uno con los cambios sin guardar' })"
  $destinos = @('la PC') + $(if (-not $SinVm) { 'la VM' }) + $(if (-not $SinVps) { 'el VPS' }) | Where-Object { $_ }
  Info "y se instalaría la misma versión en: $($destinos -join ', ')"
  Write-Host ''
  Write-Host 'Solo fue una simulación: no se cambió nada.' -ForegroundColor Green
  Terminar 0
}

if ($porSubir -gt 0) {
  & git push -q origin main 2>&1 | Out-File "$temporal\push.log"
  if ($LASTEXITCODE -ne 0) {
    Get-Content "$temporal\push.log" -Tail 8 | ForEach-Object { Info $_ }
    Detener 'GitHub no aceptó la subida. El commit sigue guardado en esta PC.' 'Si alguien subió algo justo ahora, vuelva a ejecutar el comando.'
  }
  & git fetch -q origin main 2>$null
}
if ((& git rev-parse origin/main) -ne $commit) { Detener 'GitHub no quedó con esta versión.' 'Vuelva a ejecutar el comando.' }
Bien "GitHub tiene la versión $corto"
$resumen['GitHub'] = "al día ($corto)"

# --- Esta PC
# Las imágenes se construyen si falta alguna o si su código cambió después de construirla.
$viejas = @()
foreach ($s in $SERVICIOS) {
  $creada = (& docker image inspect -f '{{.Created}}' "nutriexpress-$s" 2>$null)
  $cambio = (& git log -1 --format=%cI -- "servicios/$s")
  if (-not $creada -or ([datetimeoffset]::Parse($cambio) -gt [datetimeoffset]::Parse($creada))) { $viejas += $s }
}
$pcBien = $true
if ($viejas.Count) { $pcBien = Correr "PC: construyo $($viejas -join ', ')" { & docker compose build $viejas } }
if ($pcBien) {
  if (@(& docker compose ps --services --status running 2>$null) -contains 'gateway') {
    $pcBien = Correr 'PC: instalo la versión nueva' { & docker compose up -d }
  } else {
    # Apagado (por ejemplo, porque la VM usa el puerto 8080): queda listo para encenderlo.
    $pcBien = Correr 'PC: queda lista para encender' { & docker compose up --no-start }
  }
}
if ($pcBien) {
  $resumen['Esta PC'] = "al día ($corto)"
  if ($portal) { Aviso 'si el portal de la PC está abierto (npx next start), ciérrelo y ábralo otra vez' }
} else {
  $hayFallas = $true
  $resumen['Esta PC'] = 'FALLÓ (detalle arriba)'
}

# --- VPS: va antes de esperar a la VM, que tarda más.
function Instalar-Vps {
  $estado = EnRemoto $VPS 'cat /opt/nutriexpress/.desplegado 2>/dev/null'
  if ($estado.codigo -ne 255 -and $estado.texto -eq $commit) {
    if (Responde "$VPS_WEB/api/auth/clave-publica" @('200')) { Bien "el VPS ya está en $corto"; return "al día ($corto)" }
    Aviso 'el VPS ya tiene esta versión, pero no responde: la instalo otra vez'
  }
  $paquete = "$temporal\nutriexpress-$corto.tgz"
  & git -c core.autocrlf=false archive --format=tar.gz -o $paquete $commit -- . ':(exclude)docs'
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $paquete)) { return 'FALLÓ: no se pudo armar el paquete' }
  $suma = (Get-FileHash $paquete -Algorithm SHA256).Hash.ToLower()
  $destino = "/tmp/nutriexpress-$corto.tgz"
  Info "VPS: mando la versión ($([Math]::Round((Get-Item $paquete).Length / 1MB, 1)) MB)"
  & $scp @configSsh -q -o BatchMode=yes -o ConnectTimeout=20 $paquete "${VPS}:$destino"
  if ($LASTEXITCODE -ne 0) { return 'FALLÓ: no se pudo mandar el paquete (el VPS sigue como estaba)' }

  # Corre aparte de la conexión: si se corta internet a mitad, termina igual en el servidor.
  $remoto = 'd=$HOME/.nutriexpress-publicar; mkdir -p $d && chmod 700 $d && tar xzf PAQUETE -C $d herramientas/vps/actualizar.sh && ' +
  '{ setsid nohup bash $d/herramientas/vps/actualizar.sh COMMIT PAQUETE SUMA FORZAR > $d/CORTO.log 2>&1 < /dev/null & p=$!; ' +
  'tail --pid=$p -n +1 -f $d/CORTO.log; wait $p; }'
  $forzar = if ($estado.texto -eq $commit) { '--forzar' } else { '' }
  $remoto = $remoto.Replace('PAQUETE', $destino).Replace('COMMIT', $commit).Replace('SUMA', $suma).Replace('CORTO', $corto).Replace('FORZAR', $forzar)
  Info 'VPS: respaldo, construcción e instalación (varios minutos)'
  & $ssh @configSsh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=20 $VPS $remoto 2>&1 | ForEach-Object { Write-Host "      $_" }
  $codigo = $LASTEXITCODE
  if ($codigo -ne 0) {
    # Puede ser una falla o que se haya cortado la conexión, y el código de SSH no alcanza para
    # saberlo. Se le pregunta al VPS si sigue trabajando y se espera su resultado.
    $avisado = $false
    $limite = (Get-Date).AddMinutes(45)
    while ($true) {
      $fin = EnRemoto $VPS "cat /opt/nutriexpress/.desplegado 2>/dev/null; pgrep -f '[a]ctualizar.sh $commit' > /dev/null && echo SIGUE; echo RESPONDE"
      $responde = $fin.texto -match 'RESPONDE'
      if ($responde -and $fin.texto -notmatch 'SIGUE') { break }
      if ((Get-Date) -ge $limite) { return 'sin confirmar: se cortó la conexión y no se supo el resultado. Repita el comando en unos minutos' }
      if (-not $avisado) {
        Aviso 'se cortó la conexión con el VPS, pero la instalación sigue allá. Espero el resultado'
        $avisado = $true
      }
      Start-Sleep -Seconds 15
    }
    if ($fin.texto -match "(?m)^$commit\s*$") {
      $codigo = 0
    } elseif ($avisado) {
      Info 'VPS: así terminó allá:'
      (EnRemoto $VPS "tail -12 `$HOME/.nutriexpress-publicar/$corto.log").texto -split "`n" | ForEach-Object { Write-Host "      $_" }
    }
  }
  if ($codigo -ne 0) { return 'FALLÓ (detalle arriba): el VPS sigue con la versión anterior' }
  if (-not (Responde "$VPS_WEB/" @('200'))) { return "instalado ($corto), pero la página pública no responde" }
  if (-not (Responde "$VPS_WEB/api/auth/clave-publica" @('200'))) { return "instalado ($corto), pero la API pública no responde" }
  Bien "VPS: $VPS_WEB responde con la versión $corto"
  return "al día ($corto)"
}
if (-not $SinVps) {
  $resultado = @(Instalar-Vps)[-1]
  $resumen['VPS'] = $resultado
  if ($resultado -notlike 'al día*') { $hayFallas = $true; Aviso "VPS: $resultado" }
}

# --- VM: revisa GitHub sola cada 2 minutos. Aquí se espera a que termine.
function Esperar-Vm {
  $limite = (Get-Date).AddMinutes(100)
  $ultimo = ''
  $sinRespuesta = 0
  while ((Get-Date) -lt $limite) {
    $e = EnRemoto $VM 'cat /var/lib/nutriexpress-vm/desplegado; systemctl is-active nutriexpress-actualizar.service; cat /var/lib/nutriexpress-vm/intentos 2>/dev/null; journalctl -u nutriexpress-actualizar.service -n 40 -o cat --no-pager 2>/dev/null | grep ^== | tail -1' 30
    $lineas = @($e.texto -split "`n" | ForEach-Object { $_.Trim() })
    if ($e.codigo -eq 255 -or -not $lineas[0]) {
      $sinRespuesta++
      if ($sinRespuesta -eq 6) { Aviso 'la VM no responde hace un rato; sigo esperando' }
      if ($sinRespuesta -ge 60) { return 'FALLÓ: la VM dejó de responder (se actualiza sola al volver)' }
      Start-Sleep -Seconds 15
      continue
    }
    $sinRespuesta = 0
    if ($lineas[0] -eq $commit -and $lineas[1] -ne 'activating') {
      for ($k = 0; $k -lt 12; $k++) {
        if ((Responde "$VM_WEB/" @('200')) -and (Responde "$VM_WEB/api/auth/clave-publica" @('200')) -and (Responde "$VM_WEB/api/reportes/ventas" @('401'))) {
          Bien "VM: $VM_WEB responde con la versión $corto"
          return "al día ($corto)"
        }
        Start-Sleep -Seconds 10
      }
      return "instalada ($corto), pero $VM_WEB no responde"
    }
    $intento = $lineas | Where-Object { $_ -match "^$commit (\d+)$" } | ForEach-Object { [int]($_ -split ' ')[1] } | Select-Object -First 1
    if ($intento -ge 3 -and $lineas[1] -eq 'failed') { return 'FALLÓ en 3 intentos: la VM sigue con la versión anterior (en la VM: journalctl -u nutriexpress-actualizar)' }
    $avance = $lineas | Where-Object { $_ -like '==*' } | Select-Object -Last 1
    if ($avance -and $avance -ne $ultimo) { Info "VM: $($avance.Substring(0, [Math]::Min(100, $avance.Length)))"; $ultimo = $avance }
    Start-Sleep -Seconds 15
  }
  return 'sigue actualizándose después de 100 minutos (termina sola)'
}
if (-not $SinVm) {
  Info 'VM: espero a que tome el cambio desde GitHub (revisa cada 2 minutos)'
  $resultado = @(Esperar-Vm)[-1]
  $resumen["VM $VM"] = $resultado
  if ($resultado -notlike 'al día*') { $hayFallas = $true; Aviso "VM: $resultado" }
}

# ------------------------------------------------------------------ 6. Resumen
Paso '6/6 Resumen'
foreach ($lugar in $resumen.Keys) {
  $texto = $resumen[$lugar]
  $color = if ($texto -like 'al día*') { 'Green' } elseif ($texto -match '^(FALLÓ|instalad|sin confirmar)') { 'Red' } else { 'Yellow' }
  Write-Host ("    {0,-14} {1}" -f $lugar, $texto) -ForegroundColor $color
}
$minutos = [Math]::Round(((Get-Date) - $inicio).TotalMinutes, 1)
Write-Host ''
if ($hayFallas) {
  Write-Host "Terminó con fallas en $minutos minutos. Cuando las corrija, vuelva a ejecutar .\publicar: solo instala lo que falte." -ForegroundColor Red
  Terminar 1
}
Write-Host "Listo en $minutos minutos." -ForegroundColor Green
Terminar 0
