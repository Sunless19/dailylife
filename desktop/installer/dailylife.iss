; Inno Setup script for the DailyLife Windows installer. Built by desktop/build.py:
;   iscc /DAppVersion=1.0.0 desktop\installer\dailylife.iss
; Per-user install (no admin prompt) into %LOCALAPPDATA%\Programs\DailyLife. It is listed in
; Settings > Apps and Control Panel > Programs and Features, with an uninstaller.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{6F2B8C1E-3D4A-4E8B-9C21-DA11F7E0A5B3}
AppName=DailyLife
AppVersion={#AppVersion}
AppVerName=DailyLife {#AppVersion}
AppPublisher=Sunless19
AppPublisherURL=https://github.com/Sunless19/dailylife
AppSupportURL=https://github.com/Sunless19/dailylife/issues
AppUpdatesURL=https://github.com/Sunless19/dailylife/releases
AppComments=Tasks for today and for months from now, synced across your devices.
DefaultDirName={localappdata}\Programs\DailyLife
DefaultGroupName=DailyLife
DisableProgramGroupPage=yes
DisableWelcomePage=no
DisableDirPage=yes
DisableReadyPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=DailyLife-Setup-{#AppVersion}
SetupIconFile=..\icon.ico
UninstallDisplayIcon={app}\DailyLife.exe
UninstallDisplayName=DailyLife
WizardStyle=modern
WizardImageFile=wizard-1x.bmp,wizard-2x.bmp
WizardSmallImageFile=small-1x.bmp,small-2x.bmp
Compression=lzma2/ultra
SolidCompression=yes
CloseApplications=force
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
VersionInfoVersion={#AppVersion}
VersionInfoDescription=DailyLife Setup

[Messages]
WelcomeLabel1=Welcome to DailyLife
WelcomeLabel2=Your tasks for today and for months from now, synced between this computer and your phone.%n%nDailyLife lives in the system tray, so reminders pop up even when its window is closed.
FinishedHeadingLabel=DailyLife is ready
FinishedLabel=Sign in with the same account on your phone and other computers to keep everything in sync.%n%nLook for the DailyLife icon in the tray at the bottom right of the taskbar.

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"
Name: "autostart"; Description: "Start DailyLife when I sign in to Windows (recommended for reminders)"; GroupDescription: "Reminders:"

[Files]
Source: "..\dist\DailyLife\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{autoprograms}\DailyLife"; Filename: "{app}\DailyLife.exe"; AppUserModelID: "DailyLife.App"
Name: "{autodesktop}\DailyLife"; Filename: "{app}\DailyLife.exe"; Tasks: desktopicon; AppUserModelID: "DailyLife.App"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "DailyLife"; ValueData: """{app}\DailyLife.exe"" --hidden"; Tasks: autostart

[Run]
Filename: "{app}\DailyLife.exe"; Description: "Open DailyLife now"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/f /im DailyLife.exe"; Flags: runhidden; RunOnceId: "StopApp"
Filename: "{sys}\reg.exe"; Parameters: "delete HKCU\Software\Microsoft\Windows\CurrentVersion\Run /v DailyLife /f"; Flags: runhidden; RunOnceId: "RemoveAutostart"
