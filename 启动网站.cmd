@echo off
setlocal
cd /d "%~dp0"
set "NODE=node.exe"
where node.exe >nul 2>nul
if errorlevel 1 set "NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
"%NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 22 or 24 and try again.
  pause
  exit /b 1
)
if not defined PORT set "PORT=4173"
start "" /b powershell.exe -NoProfile -Command "$u='http://127.0.0.1:'+ $env:PORT; for($i=0;$i -lt 25;$i++){try{$r=Invoke-WebRequest ($u+'/') -UseBasicParsing -TimeoutSec 1; if($r.Content -match 'Campus Group Order Assistant'){Start-Process $u; break}}catch{}; Start-Sleep -Milliseconds 400}"
"%NODE%" server.mjs
if errorlevel 1 pause
