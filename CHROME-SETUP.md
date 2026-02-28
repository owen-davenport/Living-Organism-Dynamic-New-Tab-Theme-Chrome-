# Chrome Setup (Dynamic New Tab Background)

This project can run as a Chrome extension that replaces your New Tab page.

## Install

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top-right)
3. Click **Load unpacked**
4. Select the project folder (the one containing `manifest.json`).
   - If cloned from GitHub, choose your local clone directory.

## Use

- Open a new tab (`Cmd+T`) to see the live background.
- Keep the extension enabled.
- Use the **Settings** button on the New Tab page to:
  - toggle **Shortcuts**
  - toggle **Bookmarks**
  - pick a per-profile **background color**

## Color Picker + Theme Matching

- The background color picker is the recommended way to match your Chrome profile/theme.
- To match Chrome manually:
  1. Open Chrome New Tab customization (`Customize Chrome` / color theme).
  2. Choose your theme color there.
  3. Open this extension's **Settings** and set the background color picker to a close/identical color.
- Color choice is saved per Chrome profile via extension storage.
- This extension styles only the New Tab page content; Chrome's native browser UI is still controlled by Chrome itself.

## Notes

- This affects only the New Tab page, not arbitrary websites.
- If another extension also overrides New Tab, Chrome will only use one at a time.
- If you update the extension permissions, reload it in `chrome://extensions`.
