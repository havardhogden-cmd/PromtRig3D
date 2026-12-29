!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; Remove PromptRig3D app data, local ComfyUI runtime, and downloaded AI models
    ; on genuine uninstall only (never during auto-updates).
    ; User project folders (where exported 3D assets / .prig3d projects live) are untouched.
    RMDir /r "$APPDATA\promptrig3d"
    RMDir /r "$LOCALAPPDATA\promptrig3d-updater"
  ${endIf}
!macroend
