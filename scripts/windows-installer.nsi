!include "MUI2.nsh"

; The app is always x64. Prefer a native installer stub when the toolchain supplies one.
!if /FileExists "${NSISDIR}\Stubs\lzma_solid-amd64-unicode"
  Target amd64-unicode
!else
  Unicode true
!endif
SetCompressor /SOLID lzma
RequestExecutionLevel user
Name "ASCII Art Screensaver"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\ASCII Art Screensaver"
!define APPKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ASCIIArtScreensaver"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_WELCOMEPAGE_TEXT "Install Screensaver ${VERSION} for your Windows account. Close Screensaver before upgrading.$\r$\n$\r$\nMade by @cameradesuyo on Instagram"
!define MUI_FINISHPAGE_RUN "$INSTDIR\screensaver.exe"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "ASCII Art Screensaver"
VIAddVersionKey "FileDescription" "ASCII Art Screensaver Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Made by @cameradesuyo on Instagram"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Install"
  SetShellVarContext current
  SetRegView 64
  SetOutPath "$INSTDIR"
  File /r "${APP}\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\ASCII Art Screensaver.lnk" "$INSTDIR\screensaver.exe"
  WriteRegStr HKCU "${APPKEY}" "DisplayName" "ASCII Art Screensaver"
  WriteRegStr HKCU "${APPKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${APPKEY}" "DisplayIcon" "$INSTDIR\screensaver.exe"
  WriteRegStr HKCU "${APPKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APPKEY}" "Publisher" "@cameradesuyo on Instagram"
  WriteRegStr HKCU "${APPKEY}" "URLInfoAbout" "https://github.com/oushima/ascii-art-screensaver"
  WriteRegStr HKCU "${APPKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${APPKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APPKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  IfFileExists "$INSTDIR\screensaver.exe" 0 continue
  ClearErrors
  Delete "$INSTDIR\screensaver.exe"
  IfErrors 0 continue
  MessageBox MB_OK|MB_ICONEXCLAMATION "Quit Screensaver in the system tray and try again." /SD IDOK
  Abort
  continue:
  Delete "$SMPROGRAMS\ASCII Art Screensaver.lnk"
  DeleteRegKey HKCU "${APPKEY}"
  ; Remove only the shipped files. Keep unrelated files and user settings.
  !include "${FILELIST}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
