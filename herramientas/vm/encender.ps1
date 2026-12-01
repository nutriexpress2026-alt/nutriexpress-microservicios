# Enciende las VMs del laboratorio, sin ventana, usando solo los procesadores rápidos (HT-04).
#
#   .\encender-vms                      las dos
#   .\herramientas\vm\encender.ps1 -Vm UbuntuTW
#
# Por qué: los procesadores Intel con núcleos rápidos y lentos (P y E). A los programas sin
# ventana, Windows los suele poner en los lentos, y las VMs quedaban ahí mientras los rápidos
# estaban libres. Medido el 1-dic en una i5-13420H, sin cambiar nada más: UbuntuTW pasó de 529 s a
# unos 85 s hasta tener NutriExpress listo, y abrir un programa adentro, de ~25 ms a 3 ms.
#
# VirtualBox no deja cambiarlo con la VM encendida. Por eso se enciende desde un proceso que
# ya está limitado a los rápidos: la VM lo hereda. Si todos los núcleos son iguales, la enciende
# normal. Para ver su pantalla: VirtualBox > clic derecho en la VM > Mostrar.

[CmdletBinding()]
param(
  [string[]]$Vm = @('TecnoCorreo', 'UbuntuTW'),
  [switch]$Silencioso
)

$vb = "$env:ProgramFiles\Oracle\VirtualBox"
function Decir($texto, $color) {
  if ($Silencioso) { return }
  if ($color) { Write-Host $texto -ForegroundColor $color } else { Write-Host $texto }
}
if (-not (Test-Path "$vb\VBoxManage.exe")) { Write-Host 'VirtualBox no está instalado en esta PC.' -ForegroundColor Red; exit 1 }

if (-not ('NutriExpress.Nucleos' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace NutriExpress {
  public static class Nucleos {
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetSystemCpuSetInformation(byte[] datos, int largo, out int usado, IntPtr proceso, int opciones);
    // Un bit por procesador de la clase más rápida. Cero: todos son iguales (o no se pudo saber).
    public static long Rapidos() {
      int n;
      GetSystemCpuSetInformation(null, 0, out n, IntPtr.Zero, 0);
      if (n <= 0) return 0;
      var b = new byte[n];
      if (!GetSystemCpuSetInformation(b, n, out n, IntPtr.Zero, 0)) return 0;
      int mejor = -1, peor = 256;
      for (int i = 0; i < n; i += BitConverter.ToInt32(b, i)) {
        if (BitConverter.ToInt16(b, i + 12) != 0) return 0; // Más de 64 procesadores: se deja como está.
        mejor = Math.Max(mejor, b[i + 18]);
        peor = Math.Min(peor, b[i + 18]);
      }
      if (mejor == peor) return 0;
      long mascara = 0;
      for (int i = 0; i < n; i += BitConverter.ToInt32(b, i))
        if (b[i + 18] == mejor) mascara |= 1L << b[i + 14];
      return mascara;
    }
  }
}
'@
}

$rapidos = [NutriExpress.Nucleos]::Rapidos()
function Estado($nombre) { ((& "$vb\VBoxManage.exe" showvminfo $nombre --machinereadable 2>$null) | Select-String '^VMState=') -replace 'VMState=|"', '' }

$fallas = 0
foreach ($nombre in $Vm) {
  $estado = Estado $nombre
  if (-not $estado) { Decir "$nombre no existe en esta PC" 'Yellow'; continue }
  if ($estado -eq 'running') { Decir "$nombre ya estaba encendida"; continue }

  $este = Get-Process -Id $PID
  $antes = $este.ProcessorAffinity
  try {
    if ($rapidos) { $este.ProcessorAffinity = [IntPtr]$rapidos }
    Start-Process -FilePath "$vb\VBoxHeadless.exe" -ArgumentList '--startvm', $nombre, '--vrde', 'off' -WindowStyle Hidden
  } finally {
    $este.ProcessorAffinity = $antes
  }

  $limite = (Get-Date).AddSeconds(60)
  do { Start-Sleep -Milliseconds 800; $estado = Estado $nombre } while ($estado -ne 'running' -and (Get-Date) -lt $limite)
  if ($estado -eq 'running') {
    Decir "$nombre encendida$(if ($rapidos) { ' con los procesadores rápidos' })" 'Green'
  } else {
    Write-Host "$nombre no se pudo encender (estado: $estado). Pruebe desde la ventana de VirtualBox." -ForegroundColor Red
    $fallas++
  }
}
if (-not $Silencioso -and -not $fallas) { Decir 'En un par de minutos están listas: http://192.168.56.11:8081 (NutriExpress) y http://192.168.56.10 (correo)' }
exit $fallas
