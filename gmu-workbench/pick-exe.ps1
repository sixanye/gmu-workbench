param(
    [string]$Filter = 'Applications and shortcuts (*.exe;*.lnk)|*.exe;*.lnk|All files (*.*)|*.*',
    [string]$Title = 'Choose an application (.exe) or a shortcut (.lnk)'
)

Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = $Title
$dialog.Filter = $Filter
$dialog.Multiselect = $false
$dialog.CheckFileExists = $true
$dialog.RestoreDirectory = $true
$directory = [Environment]::GetFolderPath('Desktop')
if ($directory -and (Test-Path -LiteralPath $directory)) { $dialog.InitialDirectory = $directory }
if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dialog.FileName
}
