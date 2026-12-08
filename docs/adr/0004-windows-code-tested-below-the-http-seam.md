# Test Windows-only code below the HTTP seam

Server tests go through the HTTP API only (test seam 1), with one exception: Windows-only code (the tray script generation, Windows path rules and the packaging steps) is tested by calling its functions directly. The tests run on the Mac, which has no PowerShell and no drive letters, so this behaviour can't be reached through a real Server there. Do not take this as leave to test other Server code below the HTTP seam; the rest of the Windows behaviour is checked by hand on the laptop.
