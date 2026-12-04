@echo off
setlocal
cd /d "%~dp0"
echo HuituAI API - independent Windows service installation
echo.
fltmc >nul 2>&1
if errorlevel 1 (
  echo Right-click this file and select Run as administrator.
  goto :failed
)
if not exist ".env" (
  echo Configure the local .env first. See README.md. Existing server .env can be copied here.
  goto :failed
)
if not exist "runtime\node.exe" goto :missing
if not exist "HuituAI.Api.exe" goto :missing
if not exist "dist\main.js" goto :missing
if not exist "node_modules" goto :missing
"runtime\node.exe" --check "dist\main.js"
if errorlevel 1 goto :failed
"runtime\node.exe" -e "try{const c=require('./dist/config.js');c.validateConfig();if([c.cfg.jwt,c.cfg.encryption,c.cfg.adminPassword].some(v=>v.startsWith('REPLACE_')))throw new Error('Replace placeholder credentials in .env first.')}catch(e){console.error(e.message);process.exit(1)}"
if errorlevel 1 goto :failed
sc query HuituAI.Api >nul 2>&1
if not errorlevel 1 (
  echo A service with this name is already installed. Nothing was changed.
  echo Check its existing executable path below before updating or moving the installation:
  sc qc HuituAI.Api
  goto :failed
)
if not exist ".local" mkdir ".local"
if not exist ".local\service-logs" mkdir ".local\service-logs"
icacls "%~dp0." /grant "*S-1-5-19:(OI)(CI)RX" >nul
if errorlevel 1 goto :failed
icacls "%~dp0.local" /grant "*S-1-5-19:(OI)(CI)M" /T >nul
if errorlevel 1 goto :failed
icacls "%~dp0.env" /inheritance:r /grant:r "*S-1-5-32-544:F" "*S-1-5-18:F" "*S-1-5-19:R" >nul
if errorlevel 1 goto :failed
"HuituAI.Api.exe" install
if errorlevel 1 goto :failed
"HuituAI.Api.exe" start
if errorlevel 1 goto :failed
"HuituAI.Api.exe" status
echo.
echo Service installed. Verify http://127.0.0.1:3001/api/health in the server browser.
echo If it is not responding, check .local\service-logs and .local\logs.
echo You can close this window; Windows manages the API service.
pause
exit /b 0
:missing
echo Incomplete API package. Extract the entire archive before installing.
:failed
pause
exit /b 1
