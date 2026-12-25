# Copia de seguridad diaria de la base real de gym-panel, en esta PC.
#
#   -Clave       pide usuario y contraseña de la base y los guarda para este usuario de Windows
#                (la contraseña, cifrada). El usuario está en Supabase > Connect > Session pooler.
#   -Programar   deja la copia programada todos los días a las 22:30 (o al prender la PC)
#   (sin nada)   hace una copia ahora
#
# Las copias traen datos personales de los socios: no van a GitHub ni se comparten.
# Cómo restaurar: docs/copias.md
param(
  [switch]$Clave,
  [switch]$Programar,
  [string]$Carpeta = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Copias CAREF'),
  [string]$Servidor = 'aws-0-sa-east-1.pooler.supabase.com',
  [int]$Puerto = 5432,
  [string]$Ssl = 'require'
)
$ErrorActionPreference = 'Stop'
$guardar = 30
$archivoClave = Join-Path $Carpeta 'clave.xml'
$registro = Join-Path $Carpeta 'registro.txt'
$bin = Join-Path $Carpeta 'herramientas'
New-Item -ItemType Directory -Force $Carpeta | Out-Null

if ($Clave) {
  # Export-Clixml cifra con la cuenta de Windows: el archivo no sirve en otra PC ni con otro usuario.
  $u = Read-Host 'Usuario de la base (postgres.xxxx)'
  if (-not $u) { throw 'No escribiste el usuario.' }
  $s = Read-Host 'Contraseña de la base (no se ve al escribir o pegar)' -AsSecureString
  if ($s.Length -eq 0) { throw 'No escribiste ninguna contraseña.' }
  New-Object Management.Automation.PSCredential($u, $s) | Export-Clixml $archivoClave
  Write-Host 'Contraseña guardada.'
}

if ($Programar) {
  $accion = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  $hora = New-ScheduledTaskTrigger -Daily -At '22:30'
  # StartWhenAvailable: si la PC estaba apagada a esa hora, la hace al prenderla.
  $ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 10) -ExecutionTimeLimit (New-TimeSpan -Hours 1)
  Register-ScheduledTask -TaskName 'Copia de la base CAREF' -Action $accion -Trigger $hora -Settings $ajustes -Description 'Copia diaria de la base de gym-panel en Documentos\Copias CAREF' -Force | Out-Null
  Write-Host 'Programada todos los días a las 22:30.'
  return
}

$final = Join-Path $Carpeta ("caref-{0:yyyy-MM-dd-HHmmss}.dump" -f (Get-Date))
$temporal = "$final.incompleta"
try {
  if (-not (Test-Path $archivoClave)) { throw 'Falta la contraseña: corré este script con -Clave.' }
  $acceso = Import-Clixml $archivoClave
  $env:PGPASSWORD = $acceso.GetNetworkCredential().Password
  $env:PGSSLMODE = $Ssl
  $env:PGCONNECT_TIMEOUT = '30'

  # En PowerShell 5.1, con Stop, cualquier aviso del programa cortaría el script: se mira el código de salida.
  $ErrorActionPreference = 'Continue'
  $salida = & "$bin\pg_dump.exe" -h $Servidor -p $Puerto -U $($acceso.UserName) -d postgres -w -Fc -n public -n private -n backups -n auth -f $temporal 2>&1
  $codigo = $LASTEXITCODE
  $indice = if ($codigo -eq 0) { & "$bin\pg_restore.exe" --list $temporal 2>&1 }
  $ErrorActionPreference = 'Stop'
  if ($codigo -ne 0) { throw "pg_dump falló: $salida" }

  # Una copia sin estas tablas no sirve: no puede contar como buena ni desplazar a las anteriores.
  foreach ($t in 'public members', 'public memberships', 'public payments', 'public cash_closings', 'auth users') {
    if (-not ($indice -match "TABLE DATA $t ")) { throw "La copia salió sin la tabla $t." }
  }
  Move-Item $temporal $final
  Get-ChildItem $Carpeta -Filter 'caref-*.dump' | Sort-Object Name -Descending | Select-Object -Skip $guardar | Remove-Item
  $linea = "{0:yyyy-MM-dd HH:mm} OK {1} ({2:N0} KB)" -f (Get-Date), (Split-Path $final -Leaf), ((Get-Item $final).Length / 1KB)
  Add-Content $registro $linea -Encoding UTF8
  Write-Host $linea
}
catch {
  Remove-Item $temporal -ErrorAction SilentlyContinue
  Add-Content $registro ("{0:yyyy-MM-dd HH:mm} ERROR {1}" -f (Get-Date), $_.Exception.Message) -Encoding UTF8
  # Un corte de internet suelto no molesta; dos días sin copia, sí.
  $ultima = Get-ChildItem $Carpeta -Filter 'caref-*.dump' | Sort-Object Name | Select-Object -Last 1
  if (-not $ultima -or $ultima.LastWriteTime -lt (Get-Date).AddDays(-2)) {
    (New-Object -ComObject WScript.Shell).Popup("No se pudo copiar la base del gym, y no hay ninguna copia de los últimos dos días.`n`n$($_.Exception.Message)", 600, 'Copia de la base CAREF', 48) | Out-Null
  }
  Write-Host "ERROR: $($_.Exception.Message)"
  exit 1
}
finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
