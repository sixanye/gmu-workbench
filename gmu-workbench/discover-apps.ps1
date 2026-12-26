param(
    [string]$ResolvePath = '',
    [int]$Max = 160
)

$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

function New-ShortcutInfo([string]$ShortcutPath) {
    $target = ''
    $launchArgs = ''
    $workDir = ''
    try {
        $wsh = New-Object -ComObject WScript.Shell
        $sc = $wsh.CreateShortcut($ShortcutPath)
        if ($sc.TargetPath) { $target = [string]$sc.TargetPath }
        if ($sc.Arguments) { $launchArgs = [string]$sc.Arguments }
        if ($sc.WorkingDirectory) { $workDir = [string]$sc.WorkingDirectory }
    } catch {}

    # MSI-advertised shortcuts can have an empty WScript TargetPath. The Shell
    # link object resolves those (for example Adobe Illustrator on this machine).
    if (-not $target -or -not (Test-Path -LiteralPath $target -PathType Leaf)) {
        try {
            $shell = New-Object -ComObject Shell.Application
            $folder = $shell.NameSpace((Split-Path -Parent $ShortcutPath))
            $item = $folder.ParseName((Split-Path -Leaf $ShortcutPath))
            if ($item) {
                $link = $item.GetLink
                if ($link) {
                    $resolved = [string]$link.Target.Path
                    if ($resolved) { $target = $resolved }
                    if (-not $launchArgs -and $link.Arguments) { $launchArgs = [string]$link.Arguments }
                }
            }
        } catch {}
    }

    if (-not $target -or -not (Test-Path -LiteralPath $target -PathType Leaf)) {
        return [pscustomobject]@{ ok = $false; error = '快捷方式没有解析到存在的目标' }
    }
    if ([IO.Path]::GetExtension($target).ToLowerInvariant() -ne '.exe') {
        return [pscustomobject]@{ ok = $false; error = '目标不是 .exe 程序' }
    }
    return [pscustomobject]@{
        ok = $true
        name = [IO.Path]::GetFileNameWithoutExtension($ShortcutPath)
        target = (Resolve-Path -LiteralPath $target).Path
        arguments = $launchArgs
        workingDirectory = $workDir
    }
}

if ($ResolvePath) {
    $info = New-ShortcutInfo -ShortcutPath $ResolvePath
    $info | ConvertTo-Json -Compress -Depth 4
    exit 0
}

$sources = @(
    @{ Name = '桌面'; Path = [Environment]::GetFolderPath('Desktop'); Rank = 0 },
    @{ Name = '公共桌面'; Path = [Environment]::GetFolderPath('CommonDesktopDirectory'); Rank = 1 },
    @{ Name = '开始菜单'; Path = [Environment]::GetFolderPath('Programs'); Rank = 2 },
    @{ Name = '所有用户开始菜单'; Path = [Environment]::GetFolderPath('CommonPrograms'); Rank = 3 }
)
$skip = '^(?:uninstall|uninst|卸载|remove |help|readme|release notes|license|manual|documentation|修复|repair|update|check for updates|activate|deactivate|安装|激活|反激活|帮助|文档)|\b(?:kernel|uninstaller|readme|documentation)\b|安装向导|\bsetup\b'
$rows = @()
$seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)

foreach ($source in $sources) {
    if (-not $source.Path -or -not (Test-Path -LiteralPath $source.Path -PathType Container)) { continue }
    $links = Get-ChildItem -LiteralPath $source.Path -Filter '*.lnk' -File -Recurse -ErrorAction SilentlyContinue
    foreach ($file in $links) {
        if ($file.BaseName -match $skip) { continue }
        $info = New-ShortcutInfo -ShortcutPath $file.FullName
        if (-not $info.ok) { continue }
        if ($info.arguments -and $info.arguments.Trim()) { continue }
        if (-not $seen.Add($info.target)) { continue }
        $rows += [pscustomobject]@{
            name = $file.BaseName
            target = $info.target
            source = $source.Name
            _rank = $source.Rank
        }
    }
}

$sorted = @($rows | Sort-Object @{ Expression = { $_._rank } }, @{ Expression = { $_.name.ToLowerInvariant() } } | Select-Object -First $Max)
$result = @($sorted | ForEach-Object { [pscustomobject]@{ name = $_.name; target = $_.target; source = $_.source } })
ConvertTo-Json -InputObject $result -Compress -Depth 4
