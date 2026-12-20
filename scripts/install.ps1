# Installiert VVPS für den aktuellen Benutzer: Programm nach %LOCALAPPDATA%\Programs\VVPS,
# Startmenü-Eintrag, Dateityp .vvps und der Skill "vvps" für Claude (Browser-Betrieb).
# Aufruf aus dem Repo:  powershell -File scripts\install.ps1 [-Exe <Pfad zur vvps.exe>] [-Start]
param(
  [string]$Exe = '',
  [switch]$Start
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
if (-not $Exe) {
  $Exe = Join-Path $repo 'src-tauri\target\release\vvps.exe'
  if ($env:CARGO_TARGET_DIR) { $Exe = Join-Path $env:CARGO_TARGET_DIR 'release\vvps.exe' }
}
if (-not (Test-Path $Exe)) { throw "Keine vvps.exe unter $Exe. Erst bauen: npx tauri build --no-bundle" }

$dir = Join-Path $env:LOCALAPPDATA 'Programs\VVPS'
New-Item -ItemType Directory -Force $dir | Out-Null
# Ein VVPS ohne Fenster (Betrieb im Chat) wird beendet, damit sich die Datei ersetzen lässt; alles ist
# gespeichert. Ein VVPS-Fenster bleibt offen, dann bricht die Installation ab.
$installed = Join-Path $dir 'vvps.exe'
$web = Join-Path $env:USERPROFILE '.vvps\web.json'
if ((Test-Path $web) -and (Get-Process vvps -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $installed })) {
  try {
    $w = Get-Content $web -Raw | ConvertFrom-Json
    $port = 47800
    if ($w.port) { $port = $w.port }
    $api = "http://127.0.0.1:$port/api"
    $head = @{ 'x-vvps-token' = $w.token }
    $info = Invoke-RestMethod -Method Post -Uri "$api/ping" -Headers $head -Body '{}' -ContentType 'application/json' -TimeoutSec 5
    $running = Get-Process -Id $info.pid -ErrorAction SilentlyContinue
    if ($info.headless -and $running -and $running.Path -eq $installed) {
      Invoke-RestMethod -Method Post -Uri "$api/quit" -Headers $head -Body '{}' -ContentType 'application/json' -TimeoutSec 5 | Out-Null
      $running.WaitForExit(15000) | Out-Null
      "VVPS ohne Fenster beendet (PID $($info.pid))."
    }
  } catch { }
}
# Läuft VVPS gerade, lässt sich die Datei nicht ersetzen.
try { Copy-Item $Exe (Join-Path $dir 'vvps.exe') -Force } catch { throw 'Ein VVPS-Fenster ist noch offen. Bitte zuerst schließen und noch einmal aufrufen.' }
Copy-Item (Join-Path $repo 'src-tauri\icons\icon.ico') (Join-Path $dir 'icon.ico') -Force
$exe = Join-Path $dir 'vvps.exe'

$lnk = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\VVPS.lnk'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($lnk)
$link.TargetPath = $exe
$link.WorkingDirectory = $dir
$link.IconLocation = (Join-Path $dir 'icon.ico')
$link.Description = 'Visual Video Production Suite'
$link.Save()

$cls = 'HKCU:\Software\Classes'
New-Item -Path "$cls\.vvps" -Force | Out-Null
Set-ItemProperty -Path "$cls\.vvps" -Name '(default)' -Value 'VVPS.Project'
New-Item -Path "$cls\.vvps\OpenWithProgids" -Force | Out-Null
New-ItemProperty -Path "$cls\.vvps\OpenWithProgids" -Name 'VVPS.Project' -Value '' -PropertyType String -Force | Out-Null
New-Item -Path "$cls\VVPS.Project" -Force | Out-Null
Set-ItemProperty -Path "$cls\VVPS.Project" -Name '(default)' -Value 'VVPS-Projekt'
New-Item -Path "$cls\VVPS.Project\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path "$cls\VVPS.Project\DefaultIcon" -Name '(default)' -Value ('"' + (Join-Path $dir 'icon.ico') + '"')
New-Item -Path "$cls\VVPS.Project\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$cls\VVPS.Project\shell\open\command" -Name '(default)' -Value ('"' + $exe + '" "%1"')
Add-Type -Namespace Win32 -Name Shell -MemberDefinition '[System.Runtime.InteropServices.DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, int f, System.IntPtr a, System.IntPtr b);'
[Win32.Shell]::SHChangeNotify(0x08000000, 0, [System.IntPtr]::Zero, [System.IntPtr]::Zero)

# Skill für Claude: startet VVPS im Browser-Bereich von Claude Desktop.
$skill = Join-Path $env:USERPROFILE '.claude\skills\vvps'
New-Item -ItemType Directory -Force $skill | Out-Null
Copy-Item (Join-Path $repo 'skills\vvps\SKILL.md') (Join-Path $skill 'SKILL.md') -Force

"Programm:  $exe"
"Startmenü: $(Test-Path $lnk)"
"Skill:     $skill"
if ($Start) { Start-Process $exe; "Gestartet." }
