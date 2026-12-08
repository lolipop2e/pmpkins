@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org/ then run this file again.
  start https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules\electron\path.txt (
  echo First run: installing components. Please wait...
  call Install_Dependencies.bat
  if not exist node_modules\electron\path.txt ( echo Install did not finish. Run Install_Dependencies.bat again. & pause & exit /b 1 )
)
echo Starting PMPKINS...
call npm start
if errorlevel 1 ( echo. & echo PMPKINS closed with an error. Copy the text above and send it to me. & pause )
