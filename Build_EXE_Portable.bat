@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js LTS is needed ONLY to build the .exe, once.
  start https://nodejs.org/
  pause
  exit /b 1
)
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
echo Installing build tools...
call npm install
if errorlevel 1 (
  echo First try failed. Retrying with the default download server...
  set ELECTRON_MIRROR=
  set ELECTRON_BUILDER_BINARIES_MIRROR=
  call npm install
  if errorlevel 1 ( echo npm install failed. & pause & exit /b 1 )
)
echo Building the single-file .exe...
call npm run dist:portable
if errorlevel 1 ( echo Build failed. Right-click this file and choose Run as administrator, then try again. & pause & exit /b 1 )
echo Done. Opening the dist folder.
start "" "%~dp0dist"
pause
