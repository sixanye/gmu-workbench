param(
  [ValidateSet('minimize', 'restore')]
  [string]$Action = 'restore'
)

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class GmuDshWin {
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
}
"@

$proc = Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue |
  Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $proc) { exit 0 }

if ($Action -eq 'minimize') {
  [GmuDshWin]::ShowWindowAsync($proc.MainWindowHandle, 6) | Out-Null
} else {
  [GmuDshWin]::ShowWindowAsync($proc.MainWindowHandle, 9) | Out-Null
  Start-Sleep -Milliseconds 140
  [GmuDshWin]::BringWindowToTop($proc.MainWindowHandle) | Out-Null
  [GmuDshWin]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
}
