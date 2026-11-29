@echo off
setlocal
cd /d "%~dp0"
if not defined PORT set "PORT=4173"
set "CAMPUS_URL=http://127.0.0.1:%PORT%"
set "CAMPUS_NODE=node.exe"
where node.exe >nul 2>nul
if errorlevel 1 set "CAMPUS_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
"%CAMPUS_NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 22 or 24 and try again.
  pause
  exit /b 1
)

powershell.exe -NoProfile -Command "$u=$env:CAMPUS_URL; $v=& $env:CAMPUS_NODE release.mjs; if($LASTEXITCODE -ne 0 -or $v -notmatch '^[a-f0-9]{64}$'){exit 4}; try{$r=Invoke-RestMethod ($u+'/api/health') -TimeoutSec 2 -ErrorAction Stop}catch{exit 2}; if($r.application -ne 'campus-group-order-assistant' -or $r.buildId -ne $v){exit 2}; try{Start-Process ($u+'/?build='+$v) -ErrorAction Stop}catch{exit 3}; exit 0"
set "PROBE=%ERRORLEVEL%"
if "%PROBE%"=="0" exit /b 0
if "%PROBE%"=="4" (
  echo Could not verify this installation. Check that the project files are complete.
  pause
  exit /b 1
)
if not "%PROBE%"=="2" (
  echo The website is running at %CAMPUS_URL%. Windows could not open the browser automatically.
  pause
  exit /b 1
)

powershell.exe -NoProfile -Command "$listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,[int]$env:PORT);try{$listener.Start()}catch{exit 1}finally{$listener.Stop()}"
if errorlevel 1 (
  echo Port %PORT% has a different or out-of-date website.
  echo Close the old campus website server window, then run this launcher again.
  pause
  exit /b 1
)

start "" /b powershell.exe -NoProfile -Command "$u=$env:CAMPUS_URL; $v=& $env:CAMPUS_NODE release.mjs; if($LASTEXITCODE -ne 0 -or $v -notmatch '^[a-f0-9]{64}$'){exit 4}; for($i=0;$i -lt 25;$i++){try{$r=Invoke-RestMethod ($u+'/api/health') -TimeoutSec 1 -ErrorAction Stop}catch{Start-Sleep -Milliseconds 400; continue}; if($r.application -eq 'campus-group-order-assistant' -and $r.buildId -eq $v){try{Start-Process ($u+'/?build='+$v) -ErrorAction Stop}catch{Write-Host ('Open '+$u+' in your browser.')}; break}; Start-Sleep -Milliseconds 400}"
"%CAMPUS_NODE%" --watch "%~dp0server.mjs"
if errorlevel 1 pause
