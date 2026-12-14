; Inno Setup 6 script for the MyTvFlix Server on Windows.
; Built by `npm run package:windows` (scripts/build-windows-package.ts) on Windows, which passes
; /DAppVersion=... and /DAppFiles=<folder with MyTvFlix.exe and ffmpeg.exe>.
;
; Installs for the signed-in user only (no administrator rights), into
; %LOCALAPPDATA%\Programs\MyTvFlix, starts the Server at every sign-in (HKCU Run key) and
; adds Start menu shortcuts. The Server's data (settings, Library, Artwork) lives in
; %APPDATA%\MyTvFlix and is kept when uninstalling.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef AppFiles
  #define AppFiles "..\..\dist\windows\app"
#endif

[Setup]
AppId={{791ADED7-329C-4E1F-A60A-CBE7AEA85F9F}
AppName=MyTvFlix
AppVersion={#AppVersion}
AppPublisher=MyTvFlix
DefaultDirName={autopf}\MyTvFlix
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=MyTvFlix-Setup-{#AppVersion}
UninstallDisplayIcon={app}\MyTvFlix.exe
UninstallDisplayName=MyTvFlix Server
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[Tasks]
Name: "startatlogin"; Description: "Start MyTvFlix when I sign in to Windows (recommended: the TV finds it by itself)"

[Files]
Source: "{#AppFiles}\MyTvFlix.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#AppFiles}\mytvflix.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#AppFiles}\ffmpeg.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#AppFiles}\ffmpeg.LICENSE"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "{#AppFiles}\ffmpeg.README"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "MyTvFlix"; ValueData: """{app}\MyTvFlix.exe"" --background"; Flags: uninsdeletevalue; Tasks: startatlogin

[Icons]
Name: "{autoprograms}\MyTvFlix\MyTvFlix"; Filename: "{app}\MyTvFlix.exe"; Parameters: "--background --open-settings"; IconFilename: "{app}\mytvflix.ico"; Comment: "Start the MyTvFlix Server (if it isn't running) and open its settings page"
Name: "{autoprograms}\MyTvFlix\Uninstall MyTvFlix"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\MyTvFlix.exe"; Parameters: "--background --open-settings"; Description: "Start MyTvFlix now and open its settings page"; Flags: nowait postinstall

[Code]
// Stops any running Server (MyTvFlix.exe or the npm package) before files are replaced or removed.
procedure StopServer();
var
  ResultCode: Integer;
begin
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -WindowStyle Hidden -Command "try { Invoke-RestMethod -UseBasicParsing -Method Post -Uri http://127.0.0.1:8800/api/quit -ContentType ''application/json'' -Body ''{}'' -TimeoutSec 2 | Out-Null } catch {}"',
    '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(500);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM MyTvFlix.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(500);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopServer();
  Result := '';
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then StopServer();
end;
