@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 ( echo Node.js is not installed. Get the LTS version from https://nodejs.org/ & start https://nodejs.org/ & pause & exit /b 1 )
echo Removing the broken Electron files...
if exist node_modules\electron rmdir /s /q node_modules\electron
if exist "%LOCALAPPDATA%\electron\Cache" rmdir /s /q "%LOCALAPPDATA%\electron\Cache"
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
echo Reinstalling (this downloads about 100 MB, please wait)...
call npm install
call node node_modules\electron\install.js
if not exist node_modules\electron\path.txt (
  echo Retrying with the default download server...
  set ELECTRON_MIRROR=
  call node node_modules\electron\install.js
)
if not exist node_modules\electron\path.txt (
  echo.
  echo Electron still did not install. Copy the text above and send it to me.
  pause
  exit /b 1
)
echo.
echo Electron is fixed. Now double-click Start_PMPKINS.bat
pause
