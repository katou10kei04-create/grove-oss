@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 or later is required.
  pause
  exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0])<24){console.error('Node.js 24 or later is required.');process.exit(1)}"
if errorlevel 1 (
  pause
  exit /b 1
)
if exist "app\server.mjs" goto production
if not exist "node_modules\vite\bin\vite.js" (
  echo Local development dependencies are missing. No download was attempted.
  echo Use an extracted distribution ZIP for daily use.
  pause
  exit /b 1
)
node node_modules\vite\bin\vite.js --host 127.0.0.1 --open
set "GROVE_EXIT_CODE=%ERRORLEVEL%"
goto finish

:production
echo Starting grove at http://127.0.0.1:5173/
echo Keep this window open. Press Ctrl+C to stop.
if defined GROVE_CONFIG_FILE (
  node app\server.mjs --open --config "%GROVE_CONFIG_FILE%"
) else (
  node app\server.mjs --open
)
set "GROVE_EXIT_CODE=%ERRORLEVEL%"
:finish
if not "%GROVE_EXIT_CODE%"=="0" pause
exit /b %GROVE_EXIT_CODE%
