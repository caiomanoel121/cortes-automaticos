Unicode true
RequestExecutionLevel user
Name "Cortes Automáticos - Laboratório 10"
OutFile "..\release\Cortes-Lab-Setup-0.6.0-alpha.10.exe"
InstallDir "$LOCALAPPDATA\Programs\CortesLab"
SetCompressor zlib
!include "MUI2.nsh"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"
Section
  StrCpy $INSTDIR "$INSTDIR\Motor-Alpha10"
  IfFileExists "$INSTDIR\*.*" 0 +3
    MessageBox MB_OK "A pasta de teste já existe. Escolha outro local ou desinstale o laboratório anterior." /SD IDOK
    Abort
  SetOutPath "$INSTDIR"
  File /r "..\release\tauri-stage10\*"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$DESKTOP\Cortes - Laboratório Rust 10.lnk" "$INSTDIR\cortes-desktop.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CortesLabAlpha10" "DisplayName" "Cortes Automáticos - Laboratório Rust 10"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CortesLabAlpha10" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
SectionEnd
Section "Uninstall"
  ; With the app open Windows locks the executable. Stop before removing the uninstaller.
  ClearErrors
  Delete "$INSTDIR\cortes-desktop.exe"
  IfErrors 0 +3
    MessageBox MB_OK "Feche o Cortes Automáticos antes de desinstalar." /SD IDOK
    Abort
  !include "..\release\remove-files.nsh"
  Delete "$INSTDIR\Desinstalar.exe"
  Delete "$DESKTOP\Cortes - Laboratório Rust 10.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CortesLabAlpha10"
  RMDir "$INSTDIR"
SectionEnd
