param(
    [Parameter(Mandatory = $true)][string]$Target,
    [Parameter(Mandatory = $true)][string]$Shortcut,
    [Parameter(Mandatory = $true)][string]$Icon
)

$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($Shortcut)
$link.TargetPath = $Target
$link.IconLocation = $Target + ',0'
$link.Description = 'gmu workbench shortcut'
$link.WorkingDirectory = Split-Path -Parent $Target
$link.Save()

try {
    Add-Type -AssemblyName System.Drawing
    $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($Target)
    if ($ico) {
        $bmp = $ico.ToBitmap()
        $bmp.Save($Icon, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        $ico.Dispose()
    }
} catch {
    # Some executables have no extractable icon. The .lnk is still valid; the
    # workbench falls back to the application's initial letter.
    if (Test-Path -LiteralPath $Icon) { Remove-Item -LiteralPath $Icon -Force -ErrorAction SilentlyContinue }
}
