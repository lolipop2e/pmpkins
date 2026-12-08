@echo off
rem Clears the Windows icon cache so the PMPKINS icon (P) shows everywhere instead of the old one.
echo Clearing the Windows icon cache. The taskbar will flash once.
ie4uinit.exe -ClearIconCache
taskkill /f /im explorer.exe >nul 2>nul
del /a /q "%localappdata%\IconCache.db" >nul 2>nul
del /a /f /q "%localappdata%\Microsoft\Windows\Explorer\iconcache*" >nul 2>nul
del /a /f /q "%localappdata%\Microsoft\Windows\Explorer\thumbcache*" >nul 2>nul
start explorer.exe
echo Done. If the icon is still old, restart the PC once.
pause
