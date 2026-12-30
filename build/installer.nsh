!include "WordFunc.nsh"

!macro customInit
  ${IfNot} ${Silent}
  ${AndIfNot} ${isUpdated}
    StrCpy $R2 "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    IfFileExists "$R2" 0 cortesSetupContinue
    ClearErrors
    GetDLLVersion "$R2" $R3 $R4
    IfErrors cortesSetupContinue
    IntOp $R5 $R3 >> 16
    IntOp $R6 $R3 & 0xFFFF
    IntOp $R7 $R4 >> 16
    IntOp $R8 $R4 & 0xFFFF
    ${VersionCompare} "$R5.$R6.$R7.$R8" "${VERSION}.0" $R9
    ${If} $R9 == "0"
      MessageBox MB_YESNOCANCEL|MB_ICONQUESTION|MB_DEFBUTTON1 "O Cortes Automáticos ${VERSION} já está instalado nesta pasta.$\r$\n$\r$\nEscolha Sim para abrir o aplicativo$\r$\nEscolha Não para reinstalar$\r$\nEscolha Cancelar para fechar esta janela" IDYES cortesSetupOpen IDNO cortesSetupContinue
      Quit
      cortesSetupOpen:
      ClearErrors
      ExecShell "open" "$R2" "" SW_SHOWNORMAL
      ${If} ${Errors}
        MessageBox MB_OK|MB_ICONEXCLAMATION "Não consegui abrir o Cortes Automáticos. Use o atalho no menu Iniciar ou na Área de Trabalho."
      ${EndIf}
      Quit
    ${EndIf}
  ${EndIf}
  cortesSetupContinue:
!macroend
!macro customInstall
  ${If} ${FileExists} "$newStartMenuLink"
    CreateShortCut "$newStartMenuLink" "$INSTDIR\Iniciar.exe" "" "$INSTDIR\resources\logo-c-fatiado.ico" 0
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  ${EndIf}
  ${If} ${FileExists} "$newDesktopLink"
    CreateShortCut "$newDesktopLink" "$INSTDIR\Iniciar.exe" "" "$INSTDIR\resources\logo-c-fatiado.ico" 0
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  ${EndIf}
!macroend
