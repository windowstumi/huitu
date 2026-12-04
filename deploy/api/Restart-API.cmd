@echo off
setlocal
cd /d "%~dp0"
fltmc >nul 2>&1
if errorlevel 1 (
  echo Right-click and Run as administrator.
  pause
  exit /b 1
)
echo Restart only after running image tasks have completed.
choice /m "Restart API now"
if errorlevel 2 exit /b 0
"HuituAI.Api.exe" restart
"HuituAI.Api.exe" status
pause
