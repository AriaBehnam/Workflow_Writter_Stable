// Clicking the toolbar icon opens the editor in a tab, or focuses it if it is already open.
const APP_URL = chrome.runtime.getURL("app.html");

chrome.action.onClicked.addListener(async () => {
  try {
    // getContexts finds our own open pages without needing the "tabs" permission.
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"], documentUrls: [APP_URL] });
    const ctx = contexts && contexts[0];
    if (ctx && ctx.tabId >= 0) {
      await chrome.tabs.update(ctx.tabId, { active: true });
      if (ctx.windowId >= 0) await chrome.windows.update(ctx.windowId, { focused: true });
      return;
    }
  } catch (e) {
    // Older browser without getContexts: just open a new tab.
  }
  await chrome.tabs.create({ url: APP_URL });
});
