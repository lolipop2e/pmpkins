; After installing, tell Windows the icons changed so Explorer, the taskbar and the Programs list stop showing the old (F) icon.
!macro customInstall
  nsExec::Exec '"$SYSDIR\ie4uinit.exe" -ClearIconCache'
  nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
