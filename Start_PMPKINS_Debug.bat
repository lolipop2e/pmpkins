@echo off
cd /d "%~dp0"
echo Close any PMPKINS / Electron windows first (Task Manager > end "electron.exe").
echo Starting with full logging. Keep this window open and send me what it prints.
echo.
call npm start -- --enable-logging
echo.
echo ---- PMPKINS exited (code %errorlevel%) ----
if exist "%APPDATA%\pmpkins-launcher\crash.log" type "%APPDATA%\pmpkins-launcher\crash.log"
if exist "%APPDATA%\PMPKINS Launcher\crash.log" type "%APPDATA%\PMPKINS Launcher\crash.log"
pause
