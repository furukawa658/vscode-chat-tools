param(
  [string[]]$ButtonNames = @("Allow", "Approve", "Accept", "Continue")
)

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$accepted = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
foreach ($name in $ButtonNames) {
  if ($name -ine "Allow Always") { [void]$accepted.Add($name) }
}

try {
  $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
  if (-not $focused) {
    Write-Output '{"clicked":false,"reason":"active-window-unavailable"}'
    exit 1
  }
  $window = $focused
  $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  while ($window -and $window.Current.ControlType -ne [System.Windows.Automation.ControlType]::Window) {
    $window = $walker.GetParent($window)
  }
  if (-not $window) {
    Write-Output '{"clicked":false,"reason":"active-window-unavailable"}'
    exit 1
  }
  $processId = $window.Current.ProcessId
  $processName = if ($processId -gt 0) { (Get-Process -Id $processId -ErrorAction SilentlyContinue).ProcessName } else { "" }
  if ($processName -notin @("Code", "Code - Insiders")) {
    Write-Output '{"clicked":false,"reason":"active-window-not-vscode"}'
    exit 1
  }

  $condition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Button
  )
  $buttons = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
  foreach ($button in $buttons) {
    $name = $button.Current.Name
    if (-not $accepted.Contains($name) -or -not $button.Current.IsEnabled -or $name -ieq "Allow Always") { continue }
    $currentFocused = [System.Windows.Automation.AutomationElement]::FocusedElement
    $currentWindow = $currentFocused
    while ($currentWindow -and $currentWindow.Current.ControlType -ne [System.Windows.Automation.ControlType]::Window) {
      $currentWindow = $walker.GetParent($currentWindow)
    }
    if (-not $currentWindow -or -not $window.Equals($currentWindow)) {
      Write-Output '{"clicked":false,"reason":"active-window-changed"}'
      exit 1
    }
    $invoke = $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $invoke.Invoke()
    Write-Output ([pscustomobject]@{ clicked = $true; button = $name } | ConvertTo-Json -Compress)
    exit 0
  }

  Write-Output '{"clicked":false,"reason":"button-not-found"}'
  exit 1
} catch {
  Write-Output ([pscustomobject]@{ clicked = $false; reason = $_.Exception.Message } | ConvertTo-Json -Compress)
  exit 2
}
