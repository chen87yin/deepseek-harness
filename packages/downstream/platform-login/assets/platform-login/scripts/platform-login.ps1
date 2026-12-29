[CmdletBinding()]
param(
  [AllowEmptyString()]
  [string]$ShopId = '',

  [Parameter(Mandatory = $true)]
  [string]$Backends,

  [switch]$ShopSelectionConfirmed,

  [ValidateRange(10, 300)]
  [int]$TimeoutSeconds = 45
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$script:credentialRecord = $null
$script:loginMode = 'unresolved'
$script:windowHandle = [IntPtr]::Zero
$script:backendDefinitions = [ordered]@{
  sycm = [pscustomobject]@{
    Name = 'sycm'
    Label = '生意参谋'
    Url = 'https://sycm.taobao.com/portal/home.htm'
    UrlToken = 'sycm.taobao.com'
    TitleTokens = @('生意参谋')
  }
  wxt = [pscustomobject]@{
    Name = 'wxt'
    Label = '万相台无界'
    Url = 'https://one.alimama.com/index.html'
    UrlToken = 'one.alimama.com'
    TitleTokens = @('万相台', '万相台AI无界')
  }
  bailing = [pscustomobject]@{
    Name = 'bailing'
    Label = '百灵'
    Url = 'https://branding.alimama.com/'
    UrlToken = 'branding.alimama.com'
    TitleTokens = @('百灵')
  }
}
$script:challengePatterns = @(
  [pscustomobject]@{
    Kind = 'slider'
    Pattern = '按住滑块|拖动滑块|向右滑动|滑动验证|滑块验证|完成拼图'
  },
  [pscustomobject]@{
    Kind = 'sms'
    Pattern = '短信验证码已发送|验证码已发送至|请输入短信验证码|请输入验证码|输入验证码'
  },
  [pscustomobject]@{
    Kind = 'device-confirmation'
    Pattern = '设备确认|设备校验|手机确认|手机端确认|请在手机上确认|请使用手机.*确认'
  },
  [pscustomobject]@{
    Kind = 'captcha'
    Pattern = '请完成.*验证|安全验证|身份验证|人机验证|captcha|verify you are human'
  }
)
$script:loginErrorPattern = '账号或密码错误|账号名或密码错误|用户名或密码错误|密码不正确|密码错误|账号不存在|登录失败'

function Write-LoginResult {
  param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('logged-in', 'human-verification-required', 'manual-login-required', 'shop-selection-required', 'failed')]
    [string]$Status,
    [Parameter(Mandatory = $true)]
    [string]$Message,
    [object[]]$Tabs = @(),
    [int]$ExitCode = 0
  )
  $resultShopId = if ([string]::IsNullOrWhiteSpace($ShopId)) { $null } else { $ShopId }
  $payload = [ordered]@{
    status = $Status
    shopId = $resultShopId
    message = $Message
    tabs = @($Tabs)
  }
  [Console]::Out.WriteLine(($payload | ConvertTo-Json -Depth 8 -Compress))
  exit $ExitCode
}

function Get-SafeFailureMessage {
  param([System.Management.Automation.ErrorRecord]$Failure)
  $message = $Failure.Exception.Message
  if ($null -ne $script:credentialRecord) {
    $loginAccount = [string]$script:credentialRecord.loginAccount
    $password = [string]$script:credentialRecord.password
    if ($loginAccount.Length -gt 0) {
      $message = $message.Replace($loginAccount, '[redacted]', [StringComparison]::Ordinal)
    }
    if ($password.Length -gt 0) {
      $message = $message.Replace($password, '[redacted]', [StringComparison]::Ordinal)
    }
  }
  return ($message -replace '[\r\n]+', ' ').Trim()
}

function Find-GoogleChrome {
  $configured = $env:DSH_CHROME_PATH
  if (-not [string]::IsNullOrWhiteSpace($configured) -and (Test-Path -LiteralPath $configured -PathType Leaf)) {
    return $configured
  }

  $candidates = @(
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )
  foreach ($candidate in $candidates) {
    if (-not [string]::IsNullOrWhiteSpace($candidate) -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
      return $candidate
    }
  }

  foreach ($registryPath in @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe'
  )) {
    try {
      $entry = Get-ItemProperty -LiteralPath $registryPath -ErrorAction Stop
      $value = [string]$entry.'(default)'
      if (-not [string]::IsNullOrWhiteSpace($value) -and (Test-Path -LiteralPath $value -PathType Leaf)) {
        return $value
      }
    } catch {
      $null = $_
    }
  }
  return $null
}

function Get-VisibleChromeHandles {
  $processIds = [int[]]@(Get-Process chrome -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  if ($processIds.Count -eq 0) {
    return @()
  }
  return @([PlatformLoginNative]::ChromeWindows($processIds))
}

function Get-ChromeWindowHandle {
  foreach ($handle in @(Get-VisibleChromeHandles)) {
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    if (@(Get-TabItems -Root $root).Count -gt 0) {
      return [IntPtr]$handle
    }
  }
  return [IntPtr]::Zero
}

function Start-ChromeWindow {
  param(
    [Parameter(Mandatory = $true)]
    [string]$ChromePath,
    [Parameter(Mandatory = $true)]
    [string]$Url
  )
  $before = @(Get-VisibleChromeHandles)
  $arguments = @('--hide-crash-restore-bubble', '--new-window', $Url)
  Start-Process -FilePath $ChromePath -ArgumentList $arguments | Out-Null

  $deadline = [DateTimeOffset]::UtcNow.AddSeconds(30)
  while ([DateTimeOffset]::UtcNow -lt $deadline) {
    $fresh = @(
      Get-Process chrome -ErrorAction SilentlyContinue |
        Where-Object {
          $_.MainWindowHandle -ne 0 -and
          $before -notcontains [long]$_.MainWindowHandle
        } |
        Sort-Object StartTime -Descending
    )
    if ($fresh.Count -gt 0) {
      return [IntPtr]$fresh[0].MainWindowHandle
    }
    Start-Sleep -Milliseconds 150
  }
  throw 'Google Chrome 窗口未能打开'
}

function Open-ChromeTab {
  param(
    [Parameter(Mandatory = $true)]
    [string]$ChromePath,
    [Parameter(Mandatory = $true)]
    [pscustomobject]$Definition,
    [Parameter(Mandatory = $true)]
    [System.Windows.Automation.AutomationElement]$Root
  )
  $beforeCount = @(Get-TabItems -Root $Root).Count
  Start-Process -FilePath $ChromePath -ArgumentList @('--new-tab', $Definition.Url) -ErrorAction Stop | Out-Null
  $deadline = [DateTimeOffset]::UtcNow.AddSeconds(15)
  while ([DateTimeOffset]::UtcNow -lt $deadline) {
    if (@(Get-TabItems -Root $Root).Count -gt $beforeCount) {
      Start-Sleep -Milliseconds 500
      return
    }
    $url = Get-AddressValue -Root $Root
    $title = [string]$Root.Current.Name
    if (Test-BackendUrl -Definition $Definition -Url $url -Title $title) {
      Start-Sleep -Milliseconds 500
      return
    }
    Start-Sleep -Milliseconds 150
  }
  throw 'Google Chrome 未能打开所需的后台标签页'
}

function Wait-StableTabCount {
  param([Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root)
  $lastCount = -1
  $stableSince = [DateTimeOffset]::UtcNow
  $deadline = [DateTimeOffset]::UtcNow.AddSeconds(8)
  while ([DateTimeOffset]::UtcNow -lt $deadline) {
    $count = @(Get-TabItems -Root $Root).Count
    if ($count -ne $lastCount) {
      $lastCount = $count
      $stableSince = [DateTimeOffset]::UtcNow
    } elseif (([DateTimeOffset]::UtcNow - $stableSince).TotalMilliseconds -ge 1200) {
      return
    }
    Start-Sleep -Milliseconds 200
  }
}

function Get-TabItems {
  param([Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root)
  $typeCondition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::TabItem
  )
  $browserTabCondition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
    'view_20'
  )
  $condition = New-Object System.Windows.Automation.AndCondition($typeCondition, $browserTabCondition)
  $collection = $Root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
  $items = [System.Collections.Generic.List[System.Windows.Automation.AutomationElement]]::new()
  for ($i = 0; $i -lt $collection.Count; $i++) {
    $items.Add($collection.Item($i))
  }
  return $items.ToArray()
}

function Select-Tab {
  param(
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root,
    [Parameter(Mandatory = $true)][int]$Index
  )
  $tabs = @(Get-TabItems -Root $Root)
  if ($Index -lt 0 -or $Index -ge $tabs.Count) {
    throw '所需的 Chrome 标签页已关闭'
  }
  $pattern = $tabs[$Index].GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
  $pattern.Select()
  Start-Sleep -Milliseconds 450
}

function Get-AddressValue {
  param([Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root)
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
    'view_1012'
  )
  $address = $Root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
  if ($null -eq $address) {
    return ''
  }
  try {
    $pattern = $address.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    return [string]$pattern.Current.Value
  } catch {
    return ''
  }
}

function Find-ByAutomationId {
  param(
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root,
    [Parameter(Mandatory = $true)][string]$AutomationId
  )
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
    $AutomationId
  )
  return $Root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
}

function Get-LoginForm {
  param([Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root)
  $account = Find-ByAutomationId -Root $Root -AutomationId 'fm-login-id'
  $password = Find-ByAutomationId -Root $Root -AutomationId 'fm-login-password'
  if ($null -eq $account -or $null -eq $password) {
    return $null
  }
  return [pscustomobject]@{
    Account = $account
    Password = $password
  }
}

function Test-TextPattern {
  param(
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root,
    [Parameter(Mandatory = $true)][string]$Pattern
  )
  $elements = $Root.FindAll(
    [System.Windows.Automation.TreeScope]::Descendants,
    [System.Windows.Automation.Condition]::TrueCondition
  )
  for ($i = 0; $i -lt $elements.Count; $i++) {
    $name = [string]$elements.Item($i).Current.Name
    if (-not [string]::IsNullOrWhiteSpace($name) -and $name -match $Pattern) {
      return $true
    }
  }
  return $false
}

function Get-HumanVerificationKind {
  param([Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root)
  $elements = $Root.FindAll(
    [System.Windows.Automation.TreeScope]::Descendants,
    [System.Windows.Automation.Condition]::TrueCondition
  )
  $visibleNames = [System.Collections.Generic.List[string]]::new()
  for ($i = 0; $i -lt $elements.Count; $i++) {
    $element = $elements.Item($i)
    try {
      $current = $element.Current
      $name = [string]$current.Name
      $isOffscreen = [bool]$current.IsOffscreen
      $rect = $current.BoundingRectangle
    } catch [System.Windows.Automation.ElementNotAvailableException] {
      # The page changed between enumeration and reading an element; there is no text left to classify.
      continue
    }
    if ([string]::IsNullOrWhiteSpace($name) -or $isOffscreen) {
      continue
    }
    if ($rect.IsEmpty -or $rect.Width -le 0 -or $rect.Height -le 0) {
      continue
    }
    $visibleNames.Add($name)
  }
  foreach ($definition in $script:challengePatterns) {
    foreach ($name in $visibleNames) {
      if ($name -match $definition.Pattern) {
        return $definition.Kind
      }
    }
  }
  return $null
}

function Get-HumanVerificationLabel {
  param([AllowNull()][AllowEmptyString()][string]$Kind)
  switch ($Kind) {
    'slider' { return '滑块验证' }
    'sms' { return '短信验证' }
    'device-confirmation' { return '设备确认' }
    'captcha' { return '验证码或安全验证' }
    default { return '人工验证' }
  }
}

function Test-BackendUrl {
  param(
    [Parameter(Mandatory = $true)][pscustomobject]$Definition,
    [Parameter(Mandatory = $true)]
    [AllowEmptyString()]
    [string]$Url,
    [Parameter(Mandatory = $true)]
    [AllowEmptyString()]
    [string]$Title
  )
  $decoded = $Url
  try {
    $decoded = [Uri]::UnescapeDataString([Uri]::UnescapeDataString($Url))
  } catch {
    $decoded = $Url
  }
  if ($decoded.IndexOf($Definition.UrlToken, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
    return $true
  }
  foreach ($token in $Definition.TitleTokens) {
    if ($Title.IndexOf($token, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      return $true
    }
  }
  return $false
}

function Test-LoginPage {
  param(
    [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Url,
    [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Title
  )
  if ($Title -match '登录|login') {
    return $true
  }
  $decoded = $Url
  try {
    $decoded = [Uri]::UnescapeDataString([Uri]::UnescapeDataString($Url))
  } catch {
    $decoded = $Url
  }
  return $decoded -match '(?:^|/)(?:custom/)?login(?:\.|/|$)'
}

function Select-BackendTab {
  param(
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root,
    [Parameter(Mandatory = $true)][pscustomobject]$Definition,
    [Parameter(Mandatory = $true)][int]$TimeoutSeconds,
    [switch]$Optional
  )
  $deadline = [DateTimeOffset]::UtcNow.AddSeconds($TimeoutSeconds)
  while ([DateTimeOffset]::UtcNow -lt $deadline) {
    $tabCount = @(Get-TabItems -Root $Root).Count
    for ($index = $tabCount - 1; $index -ge 0; $index--) {
      try {
        Select-Tab -Root $Root -Index $index
      } catch {
        break
      }
      $url = Get-AddressValue -Root $Root
      $title = [string]$Root.Current.Name
      if (Test-BackendUrl -Definition $Definition -Url $url -Title $title) {
        return $index
      }
    }
    Start-Sleep -Milliseconds 300
  }
  if ($Optional) {
    return -1
  }
  throw "未找到 $($Definition.Label) 对应的 Chrome 标签页"
}

function Test-SuccessPage {
  param(
    [Parameter(Mandatory = $true)][pscustomobject]$Definition,
    [Parameter(Mandatory = $true)]
    [AllowEmptyString()]
    [string]$Url,
    [Parameter(Mandatory = $true)]
    [AllowEmptyString()]
    [string]$Title
  )
  $normalizedUrl = $Url
  if ($normalizedUrl -notmatch '^[A-Za-z][A-Za-z0-9+.-]*://') {
    $normalizedUrl = "https://$normalizedUrl"
  }
  $parsed = $null
  if (-not [Uri]::TryCreate($normalizedUrl, [UriKind]::Absolute, [ref]$parsed)) {
    return $false
  }
  if ($parsed.Scheme -ne 'https' -and $parsed.Scheme -ne 'http') {
    return $false
  }
  switch ($Definition.Name) {
    'sycm' {
      return $parsed.Host.Equals('sycm.taobao.com', [StringComparison]::OrdinalIgnoreCase) -and
        $parsed.AbsolutePath.IndexOf('/portal/home.htm', [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
        $parsed.AbsolutePath.IndexOf('/custom/login.htm', [StringComparison]::OrdinalIgnoreCase) -lt 0
    }
    'wxt' {
      return $parsed.Host.Equals('one.alimama.com', [StringComparison]::OrdinalIgnoreCase) -and
        $Title.Contains('_万相台AI无界', [StringComparison]::OrdinalIgnoreCase)
    }
    'bailing' {
      return $parsed.Host.Equals('branding.alimama.com', [StringComparison]::OrdinalIgnoreCase)
    }
    default {
      return $false
    }
  }
}

function Test-SuccessContent {
  param(
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root,
    [Parameter(Mandatory = $true)][pscustomobject]$Definition,
    [Parameter(Mandatory = $true)]
    [AllowEmptyString()]
    [string]$Title
  )
  switch ($Definition.Name) {
    'sycm' {
      return $Title.Contains('生意参谋', [StringComparison]::OrdinalIgnoreCase) -and
        (Test-TextPattern -Root $Root -Pattern '数据概览|店铺概况')
    }
    'wxt' {
      return $Title.Contains('_万相台AI无界', [StringComparison]::OrdinalIgnoreCase)
    }
    'bailing' {
      return $Title.Contains('百灵', [StringComparison]::OrdinalIgnoreCase) -and
        $Title.IndexOf('登录', [StringComparison]::OrdinalIgnoreCase) -lt 0
    }
    default {
      return $false
    }
  }
}

function Get-ControlCenter {
  param([Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Element)
  $rect = $Element.Current.BoundingRectangle
  if ($rect.IsEmpty -or $rect.Width -le 0 -or $rect.Height -le 0) {
    throw '登录控件不在可见区域内'
  }
  return [pscustomobject]@{
    X = [int][Math]::Round($rect.Left + ($rect.Width / 2))
    Y = [int][Math]::Round($rect.Top + ($rect.Height / 2))
  }
}

function Invoke-HumanClick {
  param(
    [Parameter(Mandatory = $true)][pscustomobject]$Center,
    [ValidateRange(35, 150)]
    [int]$HoldMs = 65
  )
  [PlatformLoginNative]::SmoothMove($Center.X, $Center.Y) | Out-Null
  [PlatformLoginNative]::ClickAt($Center.X, $Center.Y, $HoldMs) | Out-Null
}

function Find-LoginButton {
  param(
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root,
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Password
  )
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Button
  )
  $buttons = $Root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
  $passwordRect = $Password.Current.BoundingRectangle
  $best = $null
  $bestScore = [double]::PositiveInfinity
  for ($i = 0; $i -lt $buttons.Count; $i++) {
    $button = $buttons.Item($i)
    $name = ([string]$button.Current.Name -replace '\s+', '')
    if ($name -notmatch '^(立即)?登录$' -or -not $button.Current.IsEnabled -or $button.Current.IsOffscreen) {
      continue
    }
    $buttonRect = $button.Current.BoundingRectangle
    if ($buttonRect.IsEmpty -or $buttonRect.Width -le 0 -or $buttonRect.Height -le 0) {
      continue
    }
    $leftDelta = [Math]::Abs($buttonRect.Left - $passwordRect.Left)
    $verticalGap = $buttonRect.Top - $passwordRect.Bottom
    if ($leftDelta -le ([Math]::Max(24, $passwordRect.Width * 0.25)) -and
      $verticalGap -ge -10 -and $verticalGap -le 140) {
      $score = $leftDelta + [Math]::Abs($verticalGap - 32)
      if ($score -lt $bestScore) {
        $best = $button
        $bestScore = $score
      }
    }
  }
  return $best
}

function Wait-BackendReady {
  param(
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root,
    [Parameter(Mandatory = $true)][pscustomobject]$Definition,
    [Parameter(Mandatory = $true)][int]$TimeoutSeconds,
    [switch]$AfterSubmit
  )
  $deadline = [DateTimeOffset]::UtcNow.AddSeconds($TimeoutSeconds)
  $successSince = $null
  while ([DateTimeOffset]::UtcNow -lt $deadline) {
    $verificationKind = Get-HumanVerificationKind -Root $Root
    if ($null -ne $verificationKind) {
      return [pscustomobject]@{
        State = 'human-verification-required'
        Form = $null
        Verification = $verificationKind
      }
    }

    $form = Get-LoginForm -Root $Root
    if ($null -ne $form) {
      $successSince = $null
      if ($AfterSubmit) {
        if (Test-TextPattern -Root $Root -Pattern $script:loginErrorPattern) {
          return [pscustomobject]@{ State = 'rejected'; Form = $null; Verification = $null }
        }
        Start-Sleep -Milliseconds 400
        continue
      }
      return [pscustomobject]@{ State = 'login-form'; Form = $form; Verification = $null }
    }

    $url = Get-AddressValue -Root $Root
    $title = [string]$Root.Current.Name
    if ($script:loginMode -eq 'manual' -and (Test-LoginPage -Url $url -Title $title)) {
      return [pscustomobject]@{ State = 'manual-login-required'; Form = $null; Verification = $null }
    }
    if ((Test-SuccessPage -Definition $Definition -Url $url -Title $title) -or
      (Test-SuccessContent -Root $Root -Definition $Definition -Title $title)) {
      if ($null -eq $successSince) {
        $successSince = [DateTimeOffset]::UtcNow
      } elseif (([DateTimeOffset]::UtcNow - $successSince).TotalSeconds -ge 2.0) {
        $formAfterWait = Get-LoginForm -Root $Root
        if ($null -eq $formAfterWait) {
          return [pscustomobject]@{ State = 'logged-in'; Form = $null; Verification = $null }
        }
      }
    } else {
      $successSince = $null
    }

    if (Test-TextPattern -Root $Root -Pattern $script:loginErrorPattern) {
      return [pscustomobject]@{ State = 'rejected'; Form = $null; Verification = $null }
    }
    Start-Sleep -Milliseconds 400
  }
  return [pscustomobject]@{ State = 'timeout'; Form = $null; Verification = $null }
}

function Submit-LoginForm {
  param(
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root,
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Account,
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Password
  )
  $loginAccount = [string]$script:credentialRecord.loginAccount
  $accountPattern = $Account.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  $accountPattern.SetValue('')
  Start-Sleep -Milliseconds 80

  $accountCenter = Get-ControlCenter -Element $Account
  Invoke-HumanClick -Center $accountCenter -HoldMs 65
  Start-Sleep -Milliseconds 120
  $typedAccount = [PlatformLoginNative]::PostText($script:windowHandle, $loginAccount, 20, 50)
  if ($typedAccount -ne $loginAccount.Length) {
    throw '登录账号未能完整输入'
  }
  Start-Sleep -Milliseconds 80

  $accountAfter = $Account.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  if ($accountAfter.Current.Value -ne $loginAccount) {
    throw '登录账号未能写入登录表单'
  }

  [PlatformLoginNative]::PressVk(0x1B) | Out-Null
  Start-Sleep -Milliseconds 180

  $passwordField = Find-ByAutomationId -Root $Root -AutomationId 'fm-login-password'
  if ($null -eq $passwordField) {
    throw '密码输入框已消失'
  }
  $passwordText = [string]$script:credentialRecord.password
  $passwordCenter = Get-ControlCenter -Element $passwordField
  Invoke-HumanClick -Center $passwordCenter -HoldMs 65
  Start-Sleep -Milliseconds 110
  $typedPassword = [PlatformLoginNative]::TypeText($passwordText, 20, 50)
  if ($typedPassword -ne $passwordText.Length) {
    throw '登录密码未能完整输入'
  }
  Start-Sleep -Milliseconds 100

  $button = Find-LoginButton -Root $Root -Password $passwordField
  if ($null -ne $button) {
    $buttonCenter = Get-ControlCenter -Element $button
    Invoke-HumanClick -Center $buttonCenter -HoldMs 70
  } else {
    [PlatformLoginNative]::PressVk(0x0D) | Out-Null
  }
}

function Invoke-BackendLogin {
  param(
    [Parameter(Mandatory = $true)][System.Windows.Automation.AutomationElement]$Root,
    [Parameter(Mandatory = $true)][pscustomobject]$Definition,
    [Parameter(Mandatory = $true)][int]$TimeoutSeconds
  )
  $tabIndex = Select-BackendTab -Root $Root -Definition $Definition -TimeoutSeconds $TimeoutSeconds
  [PlatformLoginNative]::Focus($script:windowHandle) | Out-Null

  $ready = Wait-BackendReady -Root $Root -Definition $Definition -TimeoutSeconds $TimeoutSeconds
  if ($ready.State -eq 'logged-in') {
    return [pscustomobject]@{
      backend = $Definition.Name
      label = $Definition.Label
      tabIndex = $tabIndex
      status = 'logged-in'
    }
  }
  if ($ready.State -eq 'human-verification-required') {
    return [pscustomobject]@{
      backend = $Definition.Name
      label = $Definition.Label
      tabIndex = $tabIndex
      status = 'human-verification-required'
      verification = $ready.Verification
    }
  }
  if ($ready.State -eq 'rejected') {
    return [pscustomobject]@{
      backend = $Definition.Name
      label = $Definition.Label
      tabIndex = $tabIndex
      status = 'credentials-rejected'
    }
  }
  if ($ready.State -eq 'manual-login-required') {
    return [pscustomobject]@{
      backend = $Definition.Name
      label = $Definition.Label
      tabIndex = $tabIndex
      status = 'manual-login-required'
    }
  }
  if ($ready.State -ne 'login-form') {
    return [pscustomobject]@{
      backend = $Definition.Name
      label = $Definition.Label
      tabIndex = $tabIndex
      status = 'timeout'
    }
  }
  if ($script:loginMode -eq 'manual') {
    return [pscustomobject]@{
      backend = $Definition.Name
      label = $Definition.Label
      tabIndex = $tabIndex
      status = 'manual-login-required'
    }
  }

  Submit-LoginForm -Root $Root -Account $ready.Form.Account -Password $ready.Form.Password
  $outcome = Wait-BackendReady -Root $Root -Definition $Definition -TimeoutSeconds $TimeoutSeconds -AfterSubmit
  $status = switch ($outcome.State) {
    'logged-in' { 'logged-in' }
    'human-verification-required' { 'human-verification-required' }
    'rejected' { 'credentials-rejected' }
    default { 'timeout' }
  }
  return [pscustomobject]@{
    backend = $Definition.Name
    label = $Definition.Label
    tabIndex = $tabIndex
    status = $status
    verification = $outcome.Verification
  }
}

try {
  if ($env:OS -ne 'Windows_NT') {
    Write-LoginResult -Status 'failed' -Message '平台登录 Skill 当前仅支持 Windows' -ExitCode 1
  }

  $requestedNames = @()
  foreach ($part in ($Backends -split ',')) {
    $name = $part.Trim().ToLowerInvariant()
    if ($name.Length -eq 0) {
      continue
    }
    if (-not $script:backendDefinitions.Contains($name)) {
      Write-LoginResult -Status 'failed' -Message "不支持的后台：$name" -ExitCode 1
    }
    if ($requestedNames -notcontains $name) {
      $requestedNames += $name
    }
  }
  if ($requestedNames.Count -eq 0) {
    Write-LoginResult -Status 'failed' -Message '至少需要一个后台名称' -ExitCode 1
  }
  $ShopId = $ShopId.Trim()
  if ($ShopId.Length -gt 0 -and $ShopId -notmatch '^[A-Za-z0-9._:-]+$') {
    Write-LoginResult -Status 'failed' -Message '店铺标识格式无效' -ExitCode 1
  }

  $nodeCommand = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($null -eq $nodeCommand) {
    throw '未找到 Node.js，无法读取多店配置'
  }
  $storeScript = Join-Path $PSScriptRoot 'shop-store.mjs'
  $storeArguments = @($storeScript, 'resolve', 'taobao-tmall')
  if ($ShopId.Length -gt 0) {
    $storeArguments += $ShopId
  }
  $resolvedLines = @(& $nodeCommand.Source @storeArguments 2>$null)
  if ($LASTEXITCODE -ne 0 -or $resolvedLines.Count -eq 0) {
    throw '无法读取多店配置'
  }
  $resolution = (($resolvedLines -join "`n") | ConvertFrom-Json)
  switch ([string]$resolution.kind) {
    'manual-login' {
      $script:loginMode = 'manual'
    }
    'selection-required' {
      Write-LoginResult -Status 'shop-selection-required' -Message "同一平台配置了多个店铺，请先让用户确认本次登录使用的店铺" -ExitCode 4
    }
    'configured' {
      if ($resolution.platformId -ne 'taobao-tmall') {
        Write-LoginResult -Status 'failed' -Message '当前登录 Skill 仅支持淘宝天猫平台的数据后台' -ExitCode 1
      }
      if ([int]$resolution.samePlatformShopCount -gt 1 -and -not $ShopSelectionConfirmed) {
        Write-LoginResult -Status 'shop-selection-required' -Message "同一平台配置了多个店铺，请先让用户确认本次登录使用的店铺" -ExitCode 4
      }
      $script:loginMode = 'configured'
      $script:credentialRecord = $resolution
    }
    default {
      throw '多店配置返回了不支持的登录方式'
    }
  }

  $chromePath = Find-GoogleChrome
  if ($null -eq $chromePath) {
    Write-LoginResult -Status 'failed' -Message '未检测到 Google Chrome' -ExitCode 1
  }

  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  Add-Type -Path (Join-Path $PSScriptRoot 'PlatformLoginNative.cs')

  $definitions = @($requestedNames | ForEach-Object { $script:backendDefinitions[$_] })
  $urls = @($definitions | ForEach-Object { $_.Url })
  $script:windowHandle = Get-ChromeWindowHandle
  $definitionsToOpen = $definitions
  if ($script:windowHandle -eq [IntPtr]::Zero) {
    $script:windowHandle = Start-ChromeWindow -ChromePath $chromePath -Url $urls[0]
    $definitionsToOpen = @($definitions | Select-Object -Skip 1)
  }
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($script:windowHandle)
  Wait-StableTabCount -Root $root
  foreach ($definition in $definitionsToOpen) {
    [PlatformLoginNative]::Focus($script:windowHandle) | Out-Null
    $existingTab = Select-BackendTab -Root $root -Definition $definition -TimeoutSeconds 2 -Optional
    if ($existingTab -lt 0) {
      Open-ChromeTab -ChromePath $chromePath -Definition $definition -Root $root
    }
  }
  Wait-StableTabCount -Root $root

  $results = @()
  foreach ($definition in $definitions) {
    $result = Invoke-BackendLogin -Root $root -Definition $definition -TimeoutSeconds $TimeoutSeconds
    $results += $result
    if ($result.status -ieq 'human-verification-required') {
      Select-Tab -Root $root -Index $result.tabIndex
      [PlatformLoginNative]::Focus($script:windowHandle) | Out-Null
      $verificationLabel = Get-HumanVerificationLabel -Kind $result.verification
      Write-LoginResult -Status 'human-verification-required' -Message "请在 Chrome 的$($definition.Label)标签页完成$verificationLabel后继续" -Tabs $results -ExitCode 3
    }
    if ($result.status -ieq 'manual-login-required') {
      Select-Tab -Root $root -Index $result.tabIndex
      [PlatformLoginNative]::Focus($script:windowHandle) | Out-Null
      Write-LoginResult -Status 'manual-login-required' -Message "未找到多店配置，请在 Chrome 的$($definition.Label)标签页手动登录后继续" -Tabs $results -ExitCode 5
    }
    if ($result.status -ieq 'credentials-rejected') {
      Write-LoginResult -Status 'failed' -Message '多店配置中的账号或密码被平台拒绝，请检查后重试' -Tabs $results -ExitCode 1
    }
    if ($result.status -ieq 'timeout') {
      Write-LoginResult -Status 'failed' -Message "$($definition.Label)登录超时，请检查网络或打开的后台页面" -Tabs $results -ExitCode 1
    }
  }

  Write-LoginResult -Status 'logged-in' -Message '所需平台后台已登录，标签页已保留' -Tabs $results -ExitCode 0
} catch {
  $safeMessage = Get-SafeFailureMessage -Failure $_
  if ([string]::IsNullOrWhiteSpace($safeMessage)) {
    $safeMessage = '平台登录失败'
  }
  Write-LoginResult -Status 'failed' -Message $safeMessage -ExitCode 1
} finally {
  if ($null -ne $script:credentialRecord) {
    $script:credentialRecord.loginAccount = ''
    $script:credentialRecord.password = ''
    $script:credentialRecord = $null
  }
}
