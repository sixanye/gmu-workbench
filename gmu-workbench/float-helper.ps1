param(
  [Parameter(Mandatory = $true)][string]$LogoPath,
  [int]$Port = 47653,
  [int]$AutoCloseMs = 0,
  [string]$LogPath = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, PresentationFramework, WindowsBase, System.Windows.Forms

$script:apiBase = "http://127.0.0.1:$Port/gmu-workbench-api"
$script:logPath = $LogPath
$script:closed = $false
$script:restored = $false
$script:panelOpen = $false
$script:panelInitialized = $false
$script:panelOffsetX = 0.0
$script:panelOffsetY = 0.0
$script:lastLogoLeft = 0.0
$script:lastLogoTop = 0.0
$script:lastMessageKey = ''
$script:lastError = ''
$script:sending = $false
$script:minPanelWidth = 340
$script:minPanelHeight = 380
$script:brushConverter = New-Object System.Windows.Media.BrushConverter

function Write-FloatLog([string]$message) {
  if (-not $script:logPath) { return }
  try {
    $line = '[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss.fff'), $message
    Add-Content -LiteralPath $script:logPath -Value $line -Encoding UTF8
  } catch {}
}

function Brush([string]$hex) {
  return $script:brushConverter.ConvertFromString($hex)
}

function Invoke-FloatApi {
  param([string]$Method, [string]$Path, [object]$Payload = $null)
  try {
    $request = [System.Net.HttpWebRequest]::Create($script:apiBase + $Path)
    $request.Method = $Method
    $request.Timeout = 1600
    $request.ReadWriteTimeout = 4000
    $request.Proxy = $null
    if ($null -ne $Payload) {
      $json = $Payload | ConvertTo-Json -Compress -Depth 8
      $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
      $request.ContentType = 'application/json; charset=utf-8'
      $request.ContentLength = $bytes.Length
      $request.Method = 'POST'
      $stream = $request.GetRequestStream()
      try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Close() }
    }
    $response = $request.GetResponse()
    try {
      $reader = New-Object System.IO.StreamReader($response.GetResponseStream(), [System.Text.Encoding]::UTF8)
      try { $text = $reader.ReadToEnd() } finally { $reader.Close() }
    } finally { $response.Close() }
    if ([string]::IsNullOrWhiteSpace($text)) { return $null }
    return ($text | ConvertFrom-Json)
  } catch {
    Write-FloatLog ("api {0} {1}: {2}" -f $Method, $Path, $_.Exception.Message)
    return $null
  }
}

$logoXaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Width="62" Height="62" WindowStyle="None" AllowsTransparency="True"
        Background="Transparent" ShowInTaskbar="False" Topmost="True"
        ResizeMode="NoResize" WindowStartupLocation="Manual"
        Title="gμν 悬浮助手" ShowActivated="False">
  <Window.Resources>
    <DropShadowEffect x:Key="LogoShadow" BlurRadius="16" ShadowDepth="2.5" Direction="270"
                      Opacity="0.36" Color="#16355B"/>
  </Window.Resources>
  <Grid Background="Transparent">
    <Border x:Name="LogoBorder" Width="44" Height="44" CornerRadius="14" BorderThickness="1.2"
            BorderBrush="#00FFFFFF" Effect="{StaticResource LogoShadow}" Cursor="Hand">
      <Border.Background>
        <LinearGradientBrush StartPoint="0,0" EndPoint="1,1">
          <GradientStop Color="#315571" Offset="0"/>
          <GradientStop Color="#152D42" Offset="1"/>
        </LinearGradientBrush>
      </Border.Background>
      <Grid ClipToBounds="True">
        <Ellipse Width="29" Height="29" Margin="0,-10,-8,0" HorizontalAlignment="Right"
                 VerticalAlignment="Top">
          <Ellipse.Fill>
            <RadialGradientBrush>
              <GradientStop Color="#55FFDE9F" Offset="0"/>
              <GradientStop Color="#00FFDE9F" Offset="1"/>
            </RadialGradientBrush>
          </Ellipse.Fill>
        </Ellipse>
        <StackPanel Orientation="Horizontal" HorizontalAlignment="Center"
                    VerticalAlignment="Center" Margin="0,4,0,0">
          <TextBlock Text="g" FontFamily="Georgia" FontStyle="Italic" FontSize="29"
                     Foreground="White" Margin="0,0,-1,0"/>
          <TextBlock Text="μν" FontFamily="Georgia" FontStyle="Italic" FontSize="11"
                     Foreground="#FFE0A4" FontWeight="SemiBold" Margin="0,12,0,0"/>
        </StackPanel>
      </Grid>
    </Border>
  </Grid>
</Window>
'@

$panelXaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Width="424" Height="580" MinWidth="340" MinHeight="380"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        ShowInTaskbar="False" Topmost="True" ResizeMode="NoResize"
        WindowStartupLocation="Manual" ShowActivated="True"
        Title="gμν AI 对话" FontFamily="Microsoft YaHei UI">
  <Window.Resources>
    <Style x:Key="PillButton" TargetType="{x:Type Button}">
      <Setter Property="Foreground" Value="#FFFFFF"/>
      <Setter Property="Background" Value="#355BE0"/>
      <Setter Property="FontFamily" Value="Microsoft YaHei UI"/>
      <Setter Property="FontSize" Value="12"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Padding" Value="14,7"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Focusable" Value="False"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="{x:Type Button}">
            <Border x:Name="Bd" Background="{TemplateBinding Background}" CornerRadius="9"
                    Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="Bd" Property="Opacity" Value="0.86"/>
              </Trigger>
              <Trigger Property="IsPressed" Value="True">
                <Setter TargetName="Bd" Property="Opacity" Value="0.72"/>
              </Trigger>
              <Trigger Property="IsEnabled" Value="False">
                <Setter TargetName="Bd" Property="Opacity" Value="0.42"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>
  <Grid Background="Transparent">
    <Border x:Name="PanelCard" Margin="12" CornerRadius="20" Background="#FCFEFF"
            BorderBrush="#D7E3EF" BorderThickness="1">
      <Border.Effect>
        <DropShadowEffect BlurRadius="34" ShadowDepth="8" Direction="270" Opacity="0.28" Color="#193852"/>
      </Border.Effect>
      <Grid>
        <Grid.RowDefinitions>
          <RowDefinition Height="Auto"/>
          <RowDefinition Height="Auto"/>
          <RowDefinition Height="*"/>
          <RowDefinition Height="Auto"/>
          <RowDefinition Height="Auto"/>
        </Grid.RowDefinitions>

        <Grid Grid.Row="0" Margin="18,15,16,10">
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="Auto"/>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="Auto"/>
          </Grid.ColumnDefinitions>
          <Border Width="35" Height="35" CornerRadius="11" Background="#254862" VerticalAlignment="Center">
            <Grid ClipToBounds="True">
              <Ellipse Width="22" Height="22" Margin="0,-8,-7,0" HorizontalAlignment="Right" VerticalAlignment="Top">
                <Ellipse.Fill>
                  <RadialGradientBrush>
                    <GradientStop Color="#66FFDE9F" Offset="0"/>
                    <GradientStop Color="#00FFDE9F" Offset="1"/>
                  </RadialGradientBrush>
                </Ellipse.Fill>
              </Ellipse>
              <StackPanel Orientation="Horizontal" HorizontalAlignment="Center" VerticalAlignment="Center" Margin="0,3,0,0">
                <TextBlock Text="g" FontFamily="Georgia" FontStyle="Italic" FontSize="23" Foreground="White"/>
                <TextBlock Text="μν" FontFamily="Georgia" FontStyle="Italic" FontSize="9" Foreground="#FFE0A4" Margin="0,10,0,0"/>
              </StackPanel>
            </Grid>
          </Border>
          <StackPanel Grid.Column="1" Margin="10,0,0,0" VerticalAlignment="Center">
            <TextBlock Text="AI 对话" FontSize="15" FontWeight="SemiBold" Foreground="#203D50"/>
            <TextBlock Text="DSH · DIRECT CHAT" FontSize="8" Foreground="#8A9EAD" Margin="1,2,0,0"/>
          </StackPanel>
          <Border Grid.Column="2" CornerRadius="10" Background="#EDF6F3" Padding="8,4" VerticalAlignment="Center">
            <StackPanel Orientation="Horizontal">
              <Ellipse x:Name="StatusDot" Width="6" Height="6" Fill="#59B887" Margin="0,0,5,0" VerticalAlignment="Center"/>
              <TextBlock x:Name="StatusText" Text="连接中" FontSize="9.2" Foreground="#3C7A64" VerticalAlignment="Center"/>
            </StackPanel>
          </Border>
        </Grid>

        <Border Grid.Row="1" Margin="16,0,16,8" CornerRadius="10" Background="#F1F6FB" Padding="10,7">
          <DockPanel LastChildFill="True">
            <TextBlock DockPanel.Dock="Left" Text="当前会话" FontSize="9" Foreground="#7D94A5" VerticalAlignment="Center" Margin="0,0,8,0"/>
            <TextBlock x:Name="SessionTitle" Text="正在读取当前会话…" FontSize="10.2" Foreground="#34536A"
                       TextTrimming="CharacterEllipsis" VerticalAlignment="Center"/>
          </DockPanel>
        </Border>

        <ScrollViewer x:Name="MessagesScroll" Grid.Row="2" Margin="9,0,3,0"
                      VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Disabled">
          <StackPanel x:Name="MessagesPanel" Margin="7,3,7,3"/>
        </ScrollViewer>

        <Border Grid.Row="3" Margin="14,8,14,0" CornerRadius="14" Background="#FFFFFF"
                BorderBrush="#D4E2EE" BorderThickness="1" Padding="10,8,10,7">
          <Grid>
            <Grid.RowDefinitions>
              <RowDefinition Height="Auto"/>
              <RowDefinition Height="Auto"/>
            </Grid.RowDefinitions>
            <Grid Grid.Row="0" MinHeight="52" MaxHeight="96">
              <TextBox x:Name="InputBox" BorderThickness="0" Background="Transparent" Padding="1"
                       FontSize="12.3" Foreground="#203C50" CaretBrush="#355BE0" AcceptsReturn="True"
                       TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" VerticalContentAlignment="Top"
                       MinHeight="52" MaxHeight="92" UndoLimit="30"/>
              <TextBlock x:Name="ComposerHint" Text="继续问当前 DSH 会话…" Foreground="#A1B1BD"
                         FontSize="12.3" Margin="3,2,0,0" IsHitTestVisible="False"/>
            </Grid>
            <DockPanel Grid.Row="1" Margin="0,5,0,0" LastChildFill="False">
              <TextBlock DockPanel.Dock="Left" Text="Enter 发送 · Shift+Enter 换行" FontSize="8.5"
                         Foreground="#9AABB8" VerticalAlignment="Center"/>
              <Button x:Name="StopButton" DockPanel.Dock="Right" Content="停止" Background="#EAF0F6"
                      Foreground="#4A657B" Margin="6,0,0,0" Padding="11,5" Visibility="Collapsed"
                      Style="{StaticResource PillButton}"/>
              <Button x:Name="SendButton" DockPanel.Dock="Right" Content="发送" Margin="6,0,0,0"
                      Padding="15,5" Style="{StaticResource PillButton}"/>
            </DockPanel>
          </Grid>
        </Border>

        <TextBlock x:Name="FootnoteText" Grid.Row="4" Margin="18,7,18,11" FontSize="8.3" Foreground="#97A9B6"
                   TextWrapping="Wrap" Text="拖动边界可缩放 · 按住 gμν 拖动移动 · 双击 gμν 回到工作台"/>
      </Grid>
    </Border>

    <Thumb x:Name="ResizeLeft" Width="8" HorizontalAlignment="Left" VerticalAlignment="Stretch" Margin="8,26,0,24" Background="Transparent" Cursor="SizeWE" Tag="L" Focusable="False" Opacity="0"/>
    <Thumb x:Name="ResizeRight" Width="8" HorizontalAlignment="Right" VerticalAlignment="Stretch" Margin="0,26,8,24" Background="Transparent" Cursor="SizeWE" Tag="R" Focusable="False" Opacity="0"/>
    <Thumb x:Name="ResizeTop" Height="8" HorizontalAlignment="Stretch" VerticalAlignment="Top" Margin="26,8,26,0" Background="Transparent" Cursor="SizeNS" Tag="T" Focusable="False" Opacity="0"/>
    <Thumb x:Name="ResizeBottom" Height="8" HorizontalAlignment="Stretch" VerticalAlignment="Bottom" Margin="26,0,26,8" Background="Transparent" Cursor="SizeNS" Tag="B" Focusable="False" Opacity="0"/>
    <Thumb x:Name="ResizeTopLeft" Width="14" Height="14" HorizontalAlignment="Left" VerticalAlignment="Top" Margin="6,6,0,0" Background="Transparent" Cursor="SizeNWSE" Tag="LT" Focusable="False" Opacity="0"/>
    <Thumb x:Name="ResizeTopRight" Width="14" Height="14" HorizontalAlignment="Right" VerticalAlignment="Top" Margin="0,6,6,0" Background="Transparent" Cursor="SizeNESW" Tag="RT" Focusable="False" Opacity="0"/>
    <Thumb x:Name="ResizeBottomLeft" Width="14" Height="14" HorizontalAlignment="Left" VerticalAlignment="Bottom" Margin="6,0,0,6" Background="Transparent" Cursor="SizeNESW" Tag="LB" Focusable="False" Opacity="0"/>
    <Thumb x:Name="ResizeBottomRight" Width="14" Height="14" HorizontalAlignment="Right" VerticalAlignment="Bottom" Margin="0,0,6,6" Background="Transparent" Cursor="SizeNWSE" Tag="RB" Focusable="False" Opacity="0"/>
  </Grid>
</Window>
'@

try {
  $script:logoWindow = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader ([xml]$logoXaml)))
  $script:panel = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader ([xml]$panelXaml)))
  $wa = [System.Windows.SystemParameters]::WorkArea
  $script:logoWindow.Left = [Math]::Max($wa.Left, $wa.Left + $wa.Width * 0.72 - 31)
  $script:logoWindow.Top = [Math]::Max($wa.Top, $wa.Top + $wa.Height * 0.58 - 31)
  $script:lastLogoLeft = $script:logoWindow.Left
  $script:lastLogoTop = $script:logoWindow.Top
  $script:logoWindow.ToolTip = "单击打开/关闭 AI 对话`n按住拖动移动位置`n双击回到工作台"
  $script:logoBorder = $script:logoWindow.FindName('LogoBorder')
  $script:statusText = $script:panel.FindName('StatusText')
  $script:statusDot = $script:panel.FindName('StatusDot')
  $script:sessionTitle = $script:panel.FindName('SessionTitle')
  $script:messagesScroll = $script:panel.FindName('MessagesScroll')
  $script:messagesPanel = $script:panel.FindName('MessagesPanel')
  $script:inputBox = $script:panel.FindName('InputBox')
  $script:composerHint = $script:panel.FindName('ComposerHint')
  $script:sendButton = $script:panel.FindName('SendButton')
  $script:stopButton = $script:panel.FindName('StopButton')
  $script:footnote = $script:panel.FindName('FootnoteText')
  Write-FloatLog ("loaded; workarea={0},{1} {2}x{3}" -f $wa.Left, $wa.Top, $wa.Width, $wa.Height)

  function Initialize-PanelPosition {
    if ($script:panelInitialized) { return }
    $area = [System.Windows.SystemParameters]::WorkArea
    $pw = $script:panel.Width
    $ph = $script:panel.Height
    $gap = 12.0
    $rightSpace = $area.Right - ($script:logoWindow.Left + $script:logoWindow.Width) - $gap
    $leftSpace = $script:logoWindow.Left - $area.Left - $gap
    if ($rightSpace -ge $pw) { $pl = $script:logoWindow.Left + $script:logoWindow.Width + $gap }
    elseif ($leftSpace -ge $pw) { $pl = $script:logoWindow.Left - $pw - $gap }
    else {
      if ($rightSpace -ge $leftSpace) { $pl = $script:logoWindow.Left + $script:logoWindow.Width + $gap }
      else { $pl = $script:logoWindow.Left - $pw - $gap }
      $pl = [Math]::Min([Math]::Max($pl, $area.Left + 6), $area.Right - $pw - 6)
    }
    $pt = $script:logoWindow.Top + $script:logoWindow.Height - $ph
    $pt = [Math]::Min([Math]::Max($pt, $area.Top + 6), $area.Bottom - $ph - 6)
    $script:panel.Left = $pl
    $script:panel.Top = $pt
    $script:panelInitialized = $true
    Write-FloatLog ("initial panel at {0},{1} size {2}x{3}" -f $pl, $pt, $pw, $ph)
  }

  function Update-SendControls {
    if ($null -eq $script:sendButton) { return }
    $hasText = ($script:inputBox.Text.Trim().Length -gt 0)
    $script:sendButton.IsEnabled = ($hasText -and (-not $script:sending) -and $script:inputBox.IsEnabled)
    $script:composerHint.Visibility = if ($script:inputBox.Text.Length -eq 0) { [System.Windows.Visibility]::Visible } else { [System.Windows.Visibility]::Collapsed }
  }

  function Add-ChatBubble([string]$role, [string]$message, [bool]$pending) {
    $bubble = New-Object System.Windows.Controls.Border
    $bubble.CornerRadius = [System.Windows.CornerRadius]::new(14)
    $bubble.Padding = [System.Windows.Thickness]::new(11, 7, 11, 7)
    $bubble.Margin = [System.Windows.Thickness]::new(7, 4, 7, 4)
    $bubble.BorderThickness = [System.Windows.Thickness]::new(0)
    if ($role -eq 'user') {
      $bubble.Background = Brush '#3D5FE4'
      $bubble.HorizontalAlignment = [System.Windows.HorizontalAlignment]::Right
      $bubble.MaxWidth = [Math]::Max(190, $script:panel.Width - 118)
      $foreground = '#FFFFFF'
      if ($pending) { $bubble.Opacity = 0.78 }
    } else {
      $bubble.Background = Brush '#EDF4FA'
      $bubble.HorizontalAlignment = [System.Windows.HorizontalAlignment]::Left
      $bubble.MaxWidth = [Math]::Max(200, $script:panel.Width - 104)
      $foreground = '#29475A'
    }
    $textBlock = New-Object System.Windows.Controls.TextBlock
    $textBlock.Text = $message
    $textBlock.TextWrapping = [System.Windows.TextWrapping]::Wrap
    $textBlock.FontSize = 12.2
    $textBlock.LineHeight = 20.5
    $textBlock.Foreground = Brush $foreground
    if ($pending) { $textBlock.Text = $message + "`n发送中…" }
    $bubble.Child = $textBlock
    [void]$script:messagesPanel.Children.Add($bubble)
  }

  function Add-ChatNotice([string]$message) {
    $note = New-Object System.Windows.Controls.TextBlock
    $note.Text = $message
    $note.TextWrapping = [System.Windows.TextWrapping]::Wrap
    $note.FontSize = 10.8
    $note.LineHeight = 19
    $note.Foreground = Brush '#8DA0AE'
    $note.Margin = [System.Windows.Thickness]::new(14, 18, 14, 8)
    $note.TextAlignment = [System.Windows.TextAlignment]::Center
    [void]$script:messagesPanel.Children.Add($note)
  }

  function Paint-Messages($widget) {
    $signature = (($widget.messages | ForEach-Object { '{0}|{1}|{2}' -f $_.role, $_.pending, $_.text }) -join "`n") + '##' + $widget.running + '##' + $widget.connected + '##' + $widget.error
    if ($signature -eq $script:lastMessageKey) { return }
    $script:lastMessageKey = $signature
    $script:messagesPanel.Children.Clear()
    if ($widget.error) {
      Add-ChatNotice $widget.error
    } elseif (-not $widget.connected) {
      Add-ChatNotice '没有连接到当前 DSH 会话。请双击 logo 回到工作台，切换到会话后重新打开。'
    } else {
      $messages = @($widget.messages)
      if ($messages.Count -eq 0 -and (-not $widget.running)) {
        Add-ChatNotice '这个会话还没有消息。在下方输入，直接继续当前 DSH 对话。'
      } else {
        if ($messages.Count -ge 20) { Add-ChatNotice '仅显示当前会话最近的 20 条消息。' }
        foreach ($message in $messages) {
          $isPending = $false
          if ($message.pending) { $isPending = $true }
          Add-ChatBubble ([string]$message.role) ([string]$message.text) $isPending
        }
        if ($widget.running) {
          $thinking = New-Object System.Windows.Controls.Border
          $thinking.CornerRadius = [System.Windows.CornerRadius]::new(14)
          $thinking.Background = Brush '#EDF4FA'
          $thinking.Padding = [System.Windows.Thickness]::new(11, 7, 11, 7)
          $thinking.Margin = [System.Windows.Thickness]::new(7, 4, 7, 4)
          $thinking.HorizontalAlignment = [System.Windows.HorizontalAlignment]::Left
          $t = New-Object System.Windows.Controls.TextBlock
          $t.Text = '正在回复…'
          $t.FontSize = 11.5
          $t.Foreground = Brush '#688396'
          $thinking.Child = $t
          [void]$script:messagesPanel.Children.Add($thinking)
        }
      }
    }
    try { $script:messagesScroll.ScrollToEnd() } catch {}
  }

  function Set-Footnote([string]$text) {
    if ($text -ne $script:lastError) {
      $script:lastError = $text
      $script:footnote.Foreground = if ($text) { Brush '#B0664B' } else { Brush '#97A9B6' }
    }
    $script:footnote.Text = if ($text) { $text } else { '拖动边界可缩放 · 按住 gμν 拖动移动 · 双击 gμν 回到工作台' }
  }

  function Refresh-FloatPanel {
    if ($script:closed) { return }
    $widget = Invoke-FloatApi -Method 'GET' -Path '/float/widget'
    if ($null -eq $widget) {
      if ($script:panelOpen) {
        $script:statusText.Text = '未连接'
        $script:statusDot.Fill = Brush '#D08A6A'
        Set-Footnote '工作台服务暂未响应…'
      }
      return
    }
    if ($widget.active -eq $false) {
      $script:closed = $true
      try { $script:panel.Close() } catch {}
      try { $script:logoWindow.Close() } catch {}
      return
    }
    $connected = [bool]$widget.connected
    $running = [bool]$widget.running
    $script:statusText.Text = if (-not $connected) { '未连接' } elseif ($running) { '回复中' } else { '已连接' }
    $script:statusDot.Fill = if (-not $connected) { Brush '#D08A6A' } elseif ($running) { Brush '#E1A458' } else { Brush '#59B887' }
    $script:sessionTitle.Text = if ($widget.title) { [string]$widget.title } else { '当前 DSH 会话' }
    $script:inputBox.IsEnabled = $connected
    Update-SendControls
    if ($script:panelOpen) {
      Paint-Messages $widget
      if ($widget.error) { Set-Footnote ([string]$widget.error) } else { Set-Footnote '' }
      if ($null -ne $widget.running) { $script:stopButton.Visibility = if ($running) { [System.Windows.Visibility]::Visible } else { [System.Windows.Visibility]::Collapsed } }
    }
  }

  function Set-PanelOpen([bool]$open) {
    if ($script:closed) { return }
    if ($open) {
      Initialize-PanelPosition
      $script:panel.Show()
      $script:panelOpen = $true
      $script:panel.Activate() | Out-Null
      [System.Windows.Input.Keyboard]::Focus($script:inputBox) | Out-Null
      $script:panel.UpdateLayout()
      Write-FloatLog ("panel shown at {0},{1} size {2}x{3}" -f $script:panel.Left, $script:panel.Top, $script:panel.Width, $script:panel.Height)
    } else {
      $script:panel.Hide()
      $script:panelOpen = $false
      Write-FloatLog 'panel hidden'
    }
    $null = Invoke-FloatApi -Method 'POST' -Path '/float/panel' -Payload @{ open = $script:panelOpen }
    if ($open) { Refresh-FloatPanel }
  }

  function Toggle-Panel {
    if ($script:closed) { return }
    Set-PanelOpen (-not $script:panelOpen)
  }

  function Restore-Workbench {
    if ($script:closed) { return }
    $script:closed = $true
    $script:restored = $true
    Write-FloatLog 'restore requested by double-click'
    $null = Invoke-FloatApi -Method 'POST' -Path '/float/restored' -Payload @{}
    try { $script:panel.Close() } catch {}
    try { $script:logoWindow.Close() } catch {}
  }

  $script:logoWindow.Add_LocationChanged({
    try {
      if ($script:closed) { return }
      $dx = $script:logoWindow.Left - $script:lastLogoLeft
      $dy = $script:logoWindow.Top - $script:lastLogoTop
      if ($script:panelInitialized -and (([Math]::Abs($dx) -gt 0.01) -or ([Math]::Abs($dy) -gt 0.01))) {
        $script:panel.Left = $script:panel.Left + $dx
        $script:panel.Top = $script:panel.Top + $dy
      }
      $script:lastLogoLeft = $script:logoWindow.Left
      $script:lastLogoTop = $script:logoWindow.Top
    } catch { Write-FloatLog ("location changed error: " + $_.Exception.Message) }
  })

  $script:clickTimer = $null
  $script:logoWindow.Add_MouseLeftButtonDown({
    param($sender, $eventArgs)
    try {
      if ($script:closed) { return }
      if ($eventArgs.ClickCount -ge 2) {
        if ($script:clickTimer) { $script:clickTimer.Stop(); $script:clickTimer = $null }
        $eventArgs.Handled = $true
        Restore-Workbench
        return
      }
      $beforeX = $script:logoWindow.Left
      $beforeY = $script:logoWindow.Top
      try { $script:logoWindow.DragMove() } catch {}
      if (([Math]::Abs($script:logoWindow.Left - $beforeX) -gt 1.5) -or ([Math]::Abs($script:logoWindow.Top - $beforeY) -gt 1.5)) {
        Write-FloatLog ("logo dragged to {0},{1}" -f $script:logoWindow.Left, $script:logoWindow.Top)
        return
      }
      if ($script:clickTimer) { $script:clickTimer.Stop() }
      $script:clickTimer = New-Object System.Windows.Threading.DispatcherTimer
      $script:clickTimer.Interval = [TimeSpan]::FromMilliseconds([System.Windows.Forms.SystemInformation]::DoubleClickTime)
      $script:clickTimer.Add_Tick({
        try {
          if ($script:clickTimer) { $script:clickTimer.Stop(); $script:clickTimer = $null }
          Toggle-Panel
        } catch { Write-FloatLog ("click timer error: " + $_.Exception.Message) }
      })
      $script:clickTimer.Start()
      $eventArgs.Handled = $true
    } catch { Write-FloatLog ("logo click error: " + $_.Exception.Message) }
  })

  $script:panel.Add_KeyDown({
    param($sender, $eventArgs)
    if ($eventArgs.Key -eq [System.Windows.Input.Key]::Escape) {
      $eventArgs.Handled = $true
      Set-PanelOpen $false
    }
  })

  $script:inputBox.Add_TextChanged({
    try { Update-SendControls } catch { Write-FloatLog ("text changed error: " + $_.Exception.Message) }
  })

  $script:inputBox.Add_PreviewKeyDown({
    param($sender, $eventArgs)
    try {
      if ($eventArgs.Key -eq [System.Windows.Input.Key]::Enter) {
        $mods = [System.Windows.Input.Keyboard]::Modifiers
        if (($mods -band [System.Windows.Input.ModifierKeys]::Shift) -eq 0) {
          $eventArgs.Handled = $true
          Send-FloatPrompt
        }
      }
    } catch { Write-FloatLog ("key down error: " + $_.Exception.Message) }
  })

  function Send-FloatPrompt {
    if ($script:sending -or $script:closed) { return }
    $text = ''
    if ($script:inputBox.Text) { $text = $script:inputBox.Text.Trim() }
    if (-not $text) { return }
    if (-not $script:inputBox.IsEnabled) { return }
    $script:sending = $true
    Update-SendControls
    Set-Footnote '正在发送到当前 DSH 会话…'
    $result = Invoke-FloatApi -Method 'POST' -Path '/float/prompt' -Payload @{ text = $text }
    $script:sending = $false
    if ($null -ne $result -and $result.ok -eq $true) {
      $script:inputBox.Text = ''
      Set-Footnote ''
      $script:inputBox.Focus() | Out-Null
      Write-FloatLog 'prompt accepted'
      Refresh-FloatPanel
    } else {
      $err = '发送失败'
      if ($null -ne $result -and $result.error) { $err = [string]$result.error }
      elseif ($null -eq $result) { $err = '发送失败：工作台服务未响应' }
      Set-Footnote $err
      Write-FloatLog ("prompt failed: " + $err)
      Update-SendControls
    }
  }

  $script:sendButton.Add_Click({ try { Send-FloatPrompt } catch { Write-FloatLog ("send click error: " + $_.Exception.Message) } })
  $script:stopButton.Add_Click({
    try {
      $result = Invoke-FloatApi -Method 'POST' -Path '/float/cancel' -Payload @{}
      if ($null -eq $result -or $result.ok -ne $true) {
        if ($result -and $result.error) { Set-Footnote ([string]$result.error) }
      }
      Refresh-FloatPanel
    } catch { Write-FloatLog ("stop click error: " + $_.Exception.Message) }
  })

  $script:resizeHandler = {
    param($sender, $eventArgs)
    try {
      $tag = [string]$sender.Tag
      $dx = [double]$eventArgs.HorizontalChange
      $dy = [double]$eventArgs.VerticalChange
      $w = [double]$script:panel.Width
      $h = [double]$script:panel.Height
      $l = [double]$script:panel.Left
      $t = [double]$script:panel.Top
      $newW = $w
      $newH = $h
      $newL = $l
      $newT = $t
      if ($tag.Contains('L')) {
        $newW = $w - $dx
        if ($newW -lt $script:minPanelWidth) { $newW = [double]$script:minPanelWidth }
        $newL = $l + ($w - $newW)
      } elseif ($tag.Contains('R')) {
        $newW = $w + $dx
        if ($newW -lt $script:minPanelWidth) { $newW = [double]$script:minPanelWidth }
      }
      if ($tag.Contains('T')) {
        $newH = $h - $dy
        if ($newH -lt $script:minPanelHeight) { $newH = [double]$script:minPanelHeight }
        $newT = $t + ($h - $newH)
      } elseif ($tag.Contains('B')) {
        $newH = $h + $dy
        if ($newH -lt $script:minPanelHeight) { $newH = [double]$script:minPanelHeight }
      }
      if (([Math]::Abs($newW - $w) -gt 0.01) -or ([Math]::Abs($newH - $h) -gt 0.01) -or ([Math]::Abs($newL - $l) -gt 0.01) -or ([Math]::Abs($newT - $t) -gt 0.01)) {
        $script:panel.Width = $newW
        $script:panel.Height = $newH
        $script:panel.Left = $newL
        $script:panel.Top = $newT
      }
    } catch { Write-FloatLog ("resize error: " + $_.Exception.Message) }
  }
  foreach ($name in @('ResizeLeft','ResizeRight','ResizeTop','ResizeBottom','ResizeTopLeft','ResizeTopRight','ResizeBottomLeft','ResizeBottomRight')) {
    $thumb = $script:panel.FindName($name)
    if ($thumb) { $thumb.Add_DragDelta($script:resizeHandler) }
  }

  $script:pollTimer = New-Object System.Windows.Threading.DispatcherTimer
  $script:pollTimer.Interval = [TimeSpan]::FromMilliseconds(520)
  $script:pollTimer.Add_Tick({
    try {
      if ($script:closed) { return }
      if ($script:panelOpen) { Refresh-FloatPanel }
      else {
        $status = Invoke-FloatApi -Method 'GET' -Path '/float/status'
        if ($null -ne $status -and $status.active -eq $false) {
          $script:closed = $true
          try { $script:panel.Close() } catch {}
          try { $script:logoWindow.Close() } catch {}
        }
      }
    } catch { Write-FloatLog ("poll error: " + $_.Exception.Message) }
  })
  $script:pollTimer.Start()

  if ($AutoCloseMs -gt 0) {
    $script:autoTimer = New-Object System.Windows.Threading.DispatcherTimer
    $script:autoTimer.Interval = [TimeSpan]::FromMilliseconds($AutoCloseMs)
    $script:autoTimer.Add_Tick({
      try {
        $script:autoTimer.Stop()
        if (-not $script:closed) { $script:closed = $true; $script:restored = $true; $null = Invoke-FloatApi -Method 'POST' -Path '/float/restored' -Payload @{}; try { $script:logoWindow.Close() } catch {} }
      } catch {}
    })
    $script:autoTimer.Start()
  }

  Write-FloatLog 'helper ready'
  [void]$script:logoWindow.ShowDialog()
} catch {
  Write-FloatLog ("fatal: " + $_.Exception.ToString())
}
finally {
  $script:closed = $true
  try { if ($script:pollTimer) { $script:pollTimer.Stop() } } catch {}
  try { if ($script:panel) { $script:panel.Close() } } catch {}
  Write-FloatLog 'helper exited'
}
