on matchesButton(buttonName)
  set acceptedNames to {"Allow", "Approve", "Accept", "Continue"}
  return buttonName is in acceptedNames
end matchesButton

on clickButtonIn(element)
  tell application "System Events"
    try
      set elementRole to role of element as text
      if elementRole is "AXButton" then
        set buttonName to name of element as text
        if my matchesButton(buttonName) then
          set frontProcessName to name of first application process whose frontmost is true
          if frontProcessName is not "Code" and frontProcessName is not "Code - Insiders" then return ""
          perform action "AXPress" of element
          return buttonName
        end if
      end if
      repeat with childElement in (UI elements of element)
        set clickedName to my clickButtonIn(childElement)
        if clickedName is not "" then return clickedName
      end repeat
    end try
  end tell
  return ""
end clickButtonIn

on run
  try
    tell application "System Events"
      if not (exists process "Code") then return "active-window-unavailable"
      set frontProcessName to name of first application process whose frontmost is true
      if frontProcessName is not "Code" then return "active-window-not-vscode"
      set activeWindow to front window of process "Code"
      set clickedName to my clickButtonIn(activeWindow)
      if clickedName is not "" then return clickedName
    end tell
    return "button-not-found"
  on error errorMessage
    return "error:" & errorMessage
  end try
end run
