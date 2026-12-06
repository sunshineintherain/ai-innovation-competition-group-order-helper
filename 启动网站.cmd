@echo off
setlocal
chcp 65001 >nul 2>nul
title Campus Group Order Assistant

pushd "%~dp0" >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Could not access the project directory.
  pause
  exit /b 1
)

set "CAMPUS_NODE="
set "CAMPUS_NODE_OLD="

call :find_node
if defined CAMPUS_NODE goto :node_ready

echo.
if defined CAMPUS_NODE_OLD goto :node_too_old

echo [ERROR] Node.js was not found on this computer.
echo Please install Node.js 22 or 24 LTS from: https://nodejs.org/
echo After installation, close this window and double-click this launcher again.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Write-Host ([regex]::Unescape('\u3010\u9519\u8bef\u3011\u672a\u68c0\u6d4b\u5230 Node.js \u8fd0\u884c\u73af\u5883\u3002')); Write-Host ([regex]::Unescape('\u8bf7\u524d\u5f80 https://nodejs.org/ \u5b89\u88c5 Node.js 22 \u6216 24 LTS \u7248\u672c\uff0c\u5b89\u88c5\u5b8c\u6210\u540e\u91cd\u65b0\u53cc\u51fb\u542f\u52a8\u3002'))" 2>nul
echo.
pause
popd >nul 2>nul
exit /b 1

:node_too_old
echo [ERROR] Found Node.js, but its version is too old.
echo Detected executable: "%CAMPUS_NODE_OLD%"
"%CAMPUS_NODE_OLD%" -e "console.log('Detected version: '+process.version+' (Node.js 20+ required; 22 or 24 LTS recommended).'); console.log('\u3010\u9519\u8bef\u3011\u68c0\u6d4b\u5230\u7684 Node.js \u7248\u672c\u8fc7\u4f4e\uff1a'+process.version+'\uff08\u9700\u8981 Node.js 20 \u53ca\u4ee5\u4e0a\uff0c\u63a8\u8350 22 \u6216 24 LTS\uff1b\u65e7\u7248\u672c\u4e0d\u652f\u6301 --watch \u7b49\u7279\u6027\uff09\u3002'); console.log('Download / \u4e0b\u8f7d\u5730\u5740: https://nodejs.org/')" 2>nul
echo.
pause
popd >nul 2>nul
exit /b 1

:node_ready
if not exist "%~dp0launch.mjs" goto :missing_files
if not exist "%~dp0server.mjs" goto :missing_files

"%CAMPUS_NODE%" "%~dp0launch.mjs"
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  pause
)
popd >nul 2>nul
exit /b %EXIT_CODE%

:missing_files
echo [ERROR] Missing required project files (launch.mjs or server.mjs).
echo Please re-extract the complete project archive and try again.
"%CAMPUS_NODE%" -e "console.log('\u3010\u9519\u8bef\u3011\u7f3a\u5c11\u5fc5\u8981\u7684\u9879\u76ee\u6587\u4ef6\uff08launch.mjs \u6216 server.mjs\uff09\uff0c\u8bf7\u786e\u8ba4\u5df2\u5b8c\u6574\u89e3\u538b\u538b\u7f29\u5305\u540e\u91cd\u8bd5\u3002')" 2>nul
echo.
pause
popd >nul 2>nul
exit /b 1

:find_node
if defined CAMPUS_NODE_BIN call :try_node "%CAMPUS_NODE_BIN%"
if defined CAMPUS_NODE exit /b 0

for /f "delims=" %%I in ('where node.exe 2^>nul') do call :try_node "%%~I"
if defined CAMPUS_NODE exit /b 0

call :try_node "%ProgramFiles%\nodejs\node.exe"
call :try_node "%ProgramFiles(x86)%\nodejs\node.exe"
call :try_node "%LOCALAPPDATA%\Programs\nodejs\node.exe"
if defined NVM_SYMLINK call :try_node "%NVM_SYMLINK%\node.exe"
if defined FNM_MULTISHELL_PATH call :try_node "%FNM_MULTISHELL_PATH%\node.exe"
if defined VOLTA_HOME call :try_node "%VOLTA_HOME%\bin\node.exe"
call :try_node "%LOCALAPPDATA%\Volta\bin\node.exe"
call :try_node "%USERPROFILE%\.volta\bin\node.exe"
call :try_node "%USERPROFILE%\scoop\shims\node.exe"
call :try_node "%USERPROFILE%\scoop\apps\nodejs\current\node.exe"
call :try_node "%USERPROFILE%\scoop\apps\nodejs-lts\current\node.exe"
if defined CAMPUS_NODE exit /b 0

if defined NVM_HOME call :scan_dir_node "%NVM_HOME%" "v*" "node.exe"
call :scan_dir_node "%APPDATA%\nvm" "v*" "node.exe"
call :scan_dir_node "%LOCALAPPDATA%\fnm_multishells" "*" "node.exe"
call :scan_dir_node "%APPDATA%\fnm\node-versions" "v*" "installation\node.exe"
call :scan_dir_node "%USERPROFILE%\.fnm\node-versions" "v*" "installation\node.exe"
if defined CAMPUS_NODE exit /b 0

call :try_node "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
call :try_node "%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
exit /b 0

:scan_dir_node
if defined CAMPUS_NODE exit /b 0
if not exist "%~1" exit /b 0
for /d %%D in ("%~1\%~2") do call :try_node "%%~D\%~3"
exit /b 0

:try_node
if defined CAMPUS_NODE exit /b 0
if "%~1"=="" exit /b 0
if not exist "%~1" exit /b 0
"%~1" -e "var m=parseInt(process.versions.node.split('.')[0],10);process.exit(m>=20?0:42)" >nul 2>nul
set "TRY_RC=%ERRORLEVEL%"
if "%TRY_RC%"=="0" set "CAMPUS_NODE=%~1"
if "%TRY_RC%"=="0" exit /b 0
if "%TRY_RC%"=="42" if not defined CAMPUS_NODE_OLD set "CAMPUS_NODE_OLD=%~1"
exit /b 0
