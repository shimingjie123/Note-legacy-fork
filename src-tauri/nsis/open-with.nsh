; Note Windows installer hooks.
;
; 1. Advertise Open With for supported documents without taking over defaults.
; 2. Register the right-click context-menu verb "用 Note 打开" for
;    supported note files and for folders (the app also maintains the HKCU
;    copy on every launch, so a moved executable is always tracked).
; 3. Show a data-location page before the finish page so first-time users know
;    where Note stores notes and attachments, and can pick another folder.
;    The chosen folder is written to installer-workspace.txt next to the app's
;    default workspace (%LOCALAPPDATA%\Notes). The app reads that hint on
;    first start only, and never overrides an existing saved selection.

!include "LogicLib.nsh"
!include "nsDialogs.nsh"

Var AxesDataDirPage
Var AxesDataDirEdit
Var AxesDataDirBrowse
Var AxesDataDirValue
Var AxesDataDirEditable
Var AxesDataDirState
Var AxesMenuFileCommand
Var AxesMenuFolderCommand
Var AxesMenuIcon

!macro AxesRegisterContextMenu ROOT
  StrCpy $AxesMenuIcon '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  StrCpy $AxesMenuFileCommand '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  StrCpy $AxesMenuFolderCommand '"$INSTDIR\${MAINBINARYNAME}.exe" "%V"'
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.md\shell\Note" "" "用 Note 打开"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.md\shell\Note" "Icon" "$AxesMenuIcon"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.md\shell\Note\command" "" "$AxesMenuFileCommand"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.markdown\shell\Note" "" "用 Note 打开"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.markdown\shell\Note" "Icon" "$AxesMenuIcon"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.markdown\shell\Note\command" "" "$AxesMenuFileCommand"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.txt\shell\Note" "" "用 Note 打开"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.txt\shell\Note" "Icon" "$AxesMenuIcon"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.txt\shell\Note\command" "" "$AxesMenuFileCommand"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.rtf\shell\Note" "" "用 Note 打开"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.rtf\shell\Note" "Icon" "$AxesMenuIcon"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.rtf\shell\Note\command" "" "$AxesMenuFileCommand"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.drawio\shell\Note" "" "用 Note 打开"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.drawio\shell\Note" "Icon" "$AxesMenuIcon"
  WriteRegStr ${ROOT} "Software\Classes\SystemFileAssociations\.drawio\shell\Note\command" "" "$AxesMenuFileCommand"
  WriteRegStr ${ROOT} "Software\Classes\Directory\shell\Note" "" "用 Note 打开"
  WriteRegStr ${ROOT} "Software\Classes\Directory\shell\Note" "Icon" "$AxesMenuIcon"
  WriteRegStr ${ROOT} "Software\Classes\Directory\shell\Note\command" "" "$AxesMenuFileCommand"
  WriteRegStr ${ROOT} "Software\Classes\Directory\Background\shell\Note" "" "用 Note 打开"
  WriteRegStr ${ROOT} "Software\Classes\Directory\Background\shell\Note" "Icon" "$AxesMenuIcon"
  WriteRegStr ${ROOT} "Software\Classes\Directory\Background\shell\Note\command" "" "$AxesMenuFolderCommand"
!macroend

!macro AxesUnregisterContextMenu ROOT
  DeleteRegKey ${ROOT} "Software\Classes\SystemFileAssociations\.md\shell\Note"
  DeleteRegKey ${ROOT} "Software\Classes\SystemFileAssociations\.markdown\shell\Note"
  DeleteRegKey ${ROOT} "Software\Classes\SystemFileAssociations\.txt\shell\Note"
  DeleteRegKey ${ROOT} "Software\Classes\SystemFileAssociations\.rtf\shell\Note"
  DeleteRegKey ${ROOT} "Software\Classes\SystemFileAssociations\.drawio\shell\Note"
  DeleteRegKey ${ROOT} "Software\Classes\Directory\shell\Note"
  DeleteRegKey ${ROOT} "Software\Classes\Directory\Background\shell\Note"
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  Page custom AxesDataDirPage AxesDataDirLeave
!macroend

Function AxesDataDirPage
  !insertmacro MUI_HEADER_TEXT "数据保存位置" "请确认 Note 保存笔记与附件的文件夹"

  nsDialogs::Create 1018
  Pop $AxesDataDirPage
  ${If} $AxesDataDirPage == error
    Abort
  ${EndIf}

  StrCpy $AxesDataDirValue "$LOCALAPPDATA\Notes"
  StrCpy $AxesDataDirEditable "1"
  StrCpy $AxesDataDirState "fresh"

  ; Never override a workspace the user already picked inside the app.
  ${If} ${FileExists} "$LOCALAPPDATA\Notes\workspace-selection-v2"
  ${OrIf} ${FileExists} "$LOCALAPPDATA\Notes\workspace-selection-v1"
    StrCpy $AxesDataDirEditable "0"
    StrCpy $AxesDataDirState "selection"
  ${ElseIf} ${FileExists} "$LOCALAPPDATA\Notes\notes.sqlite"
  ${OrIf} ${FileExists} "$LOCALAPPDATA\Notes\installer-workspace.txt"
    StrCpy $AxesDataDirEditable "0"
    StrCpy $AxesDataDirState "existing"
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 12u "Note 会把笔记数据库与全部附件保存在下面这个文件夹："
  Pop $0

  ${NSD_CreateText} 0 16u 74% 14u "$AxesDataDirValue"
  Pop $AxesDataDirEdit
  ${NSD_CreateButton} 77% 15.5u 23% 15u "浏览…"
  Pop $AxesDataDirBrowse
  ${NSD_OnClick} $AxesDataDirBrowse AxesDataDirBrowseClick

  ${If} $AxesDataDirEditable == "0"
    EnableWindow $AxesDataDirEdit 0
    EnableWindow $AxesDataDirBrowse 0
  ${EndIf}

  ${If} $AxesDataDirState == "selection"
    ${NSD_SetText} $AxesDataDirEdit "（沿用应用内已设置的数据位置）"
    ${NSD_CreateLabel} 0 62u 100% 70u "检测到已经设置过数据保存位置，本次安装会沿用该位置，不会改动您的数据。$\r$\n$\r$\n如需查看或更改，请打开 Note，在「设置 → 数据与备份 → 存储位置」中操作。"
    Pop $0
  ${ElseIf} $AxesDataDirState == "existing"
    ${NSD_SetText} $AxesDataDirEdit "（沿用已有的数据文件夹）"
    ${NSD_CreateLabel} 0 62u 100% 70u "检测到已有数据，将保留原来的保存位置，不会改动您的数据。$\r$\n$\r$\n如需查看或更改，请打开 Note，在「设置 → 数据与备份 → 存储位置」中操作。"
    Pop $0
  ${Else}
    ${NSD_CreateLabel} 0 44u 100% 88u "所有笔记、附件和备份都保存在这个文件夹中：$\r$\n• 建议选择空间充足、方便备份的位置（例如 D:\NoteData）；$\r$\n• 以后可在 Note 的「设置 → 数据与备份 → 存储位置」查看或更改；$\r$\n• 重装、升级或卸载 Note 都不会删除这个文件夹里的数据。"
    Pop $0
  ${EndIf}

  nsDialogs::Show
FunctionEnd

Function AxesDataDirBrowseClick
  nsDialogs::SelectFolderDialog "选择 Note 数据保存文件夹" "$AxesDataDirValue"
  Pop $0
  ${If} $0 != "error"
  ${AndIf} $0 != ""
    StrCpy $AxesDataDirValue $0
    ${NSD_SetText} $AxesDataDirEdit "$AxesDataDirValue"
  ${EndIf}
FunctionEnd

Function AxesDataDirLeave
  ${If} $AxesDataDirEditable != "1"
    Return
  ${EndIf}

  ${NSD_GetText} $AxesDataDirEdit $AxesDataDirValue
  ${If} $AxesDataDirValue == ""
    MessageBox MB_OK|MB_ICONEXCLAMATION "请选择一个文件夹用于保存 Note 的数据。"
    Abort
  ${EndIf}
  StrCpy $0 $AxesDataDirValue 1 1
  ${If} $0 != ":"
    MessageBox MB_OK|MB_ICONEXCLAMATION "请输入完整的文件夹路径（例如 D:\NoteData）。"
    Abort
  ${EndIf}

  ; Create the folder now so permission problems surface during setup.
  CreateDirectory "$LOCALAPPDATA\Notes"
  CreateDirectory "$AxesDataDirValue"
  ${IfNot} ${FileExists} "$AxesDataDirValue\*.*"
    MessageBox MB_OK|MB_ICONSTOP "无法创建文件夹：$\r$\n$AxesDataDirValue$\r$\n$\r$\n请检查路径是否正确，或选择其他位置。"
    Abort
  ${EndIf}

  Delete "$LOCALAPPDATA\Notes\installer-workspace.txt"
  ${If} $AxesDataDirValue != "$LOCALAPPDATA\Notes"
    ClearErrors
    FileOpen $0 "$LOCALAPPDATA\Notes\installer-workspace.txt" w
    ${If} $0 != ""
      FileWriteUTF16LE /BOM $0 "$AxesDataDirValue"
      FileClose $0
    ${EndIf}
  ${EndIf}
FunctionEnd

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".drawio" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".md" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".markdown" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".txt" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".rtf" ""
  !insertmacro AxesRegisterContextMenu SHCTX
  !insertmacro AxesRegisterContextMenu HKCU
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe"
  ; Remove the Open With entry left behind by the pre-rename Note.exe builds.
  DeleteRegKey SHCTX "Software\Classes\Applications\Note.exe"
  DeleteRegKey HKCU "Software\Classes\Applications\Note.exe"
  !insertmacro AxesUnregisterContextMenu SHCTX
  !insertmacro AxesUnregisterContextMenu HKCU
!macroend