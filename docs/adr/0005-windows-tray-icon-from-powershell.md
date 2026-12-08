# Windows tray icon from a hidden PowerShell script

Node has no tray API, so on Windows the Server shows its tray icon by starting a hidden PowerShell script that uses Windows Forms (`NotifyIcon`), passed with `-EncodedCommand`. This needs no extra binary in the package, and encoding the script keeps non-English paths intact. The known risk is that some antivirus heuristics flag hidden, encoded PowerShell. If that happens on the laptop, the fallback is a small native tray helper program instead of the script.
