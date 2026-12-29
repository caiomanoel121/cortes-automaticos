Unicode true
RequestExecutionLevel user
Name "Cortes Automáticos - Laboratório 2"
OutFile "..\release\Cortes-Lab-Setup-0.6.0-alpha.2.exe"
InstallDir "$LOCALAPPDATA\Programs\CortesLab"
SetCompressor zlib
!include "MUI2.nsh"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"
Section
  StrCpy $INSTDIR "$INSTDIR\Motor-Alpha2"
  IfFileExists "$INSTDIR\*.*" 0 +3
    MessageBox MB_OK "A pasta de teste já existe. Escolha outro local ou desinstale o laboratório anterior." /SD IDOK
    Abort
  SetOutPath "$INSTDIR"
  File /r "..\release\tauri-stage\*"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$DESKTOP\Cortes - Laboratório Rust 2.lnk" "$INSTDIR\cortes-desktop.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CortesLabAlpha2" "DisplayName" "Cortes Automáticos - Laboratório Rust 2"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CortesLabAlpha2" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
SectionEnd
Section "Uninstall"
  !include "..\release\remove-files.nsh"
  Delete "$INSTDIR\Desinstalar.exe"
  Delete "$DESKTOP\Cortes - Laboratório Rust 2.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CortesLabAlpha2"
  RMDir "$INSTDIR"
SectionEnd
