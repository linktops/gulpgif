chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL("export.html");
  const existing = (await chrome.tabs.query({})).find(t => t.url === url);
  if (existing) {
    await chrome.windows.update(existing.windowId, { focused: true });
    await chrome.tabs.update(existing.id, { active: true });
  } else {
    await chrome.tabs.create({ url });
  }
});
