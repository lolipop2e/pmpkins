@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js LTS is required. Install it from https://nodejs.org/ then run this file again.
  start https://nodejs.org/
  pause
  exit /b 1
)
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
echo Installing PMPKINS components (one time, may take a few minutes)...
call npm install
if errorlevel 1 (
  echo.
  echo First try failed. Retrying with the default download server...
  set ELECTRON_MIRROR=
  set ELECTRON_BUILDER_BINARIES_MIRROR=
  call npm install
  if errorlevel 1 ( echo. & echo Installation failed. Check your internet, then run this file again. & pause & exit /b 1 )
)

rem Newer npm versions skip package install scripts, so the Electron runtime is downloaded here explicitly.
if not exist node_modules\electron\path.txt (
  echo Downloading the Electron runtime...
  set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
  call node node_modules\electron\install.js
  if not exist node_modules\electron\path.txt (
    echo Retrying with the default download server...
    set ELECTRON_MIRROR=
    call node node_modules\electron\install.js
  )
)
if not exist node_modules\electron\path.txt (
  echo.
  echo The Electron download did not finish. Check your internet and run this file again.
  pause
  exit /b 1
)
echo Done. Now double-click Start_PMPKINS.bat
pause
