Unicode true
RequestExecutionLevel user
Name "Cortes Automáticos - Laboratório 6"
OutFile "..\release\Cortes-Lab-Setup-0.6.0-alpha.6.exe"
InstallDir "$LOCALAPPDATA\Programs\CortesLab"
SetCompressor zlib
!include "MUI2.nsh"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"
Section
  StrCpy $INSTDIR "$INSTDIR\Motor-Alpha6"
  IfFileExists "$INSTDIR\*.*" 0 +3
    MessageBox MB_OK "A pasta de teste já existe. Escolha outro local ou desinstale o laboratório anterior." /SD IDOK
    Abort
  SetOutPath "$INSTDIR"
  File /r "..\release\tauri-stage6\*"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$DESKTOP\Cortes - Laboratório Rust 6.lnk" "$INSTDIR\cortes-desktop.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CortesLabAlpha6" "DisplayName" "Cortes Automáticos - Laboratório Rust 6"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CortesLabAlpha6" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
SectionEnd
Section "Uninstall"
  !include "..\release\remove-files.nsh"
  Delete "$INSTDIR\Desinstalar.exe"
  Delete "$DESKTOP\Cortes - Laboratório Rust 6.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CortesLabAlpha6"
  RMDir "$INSTDIR"
SectionEnd
