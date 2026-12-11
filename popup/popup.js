'use strict';

const defaults = { enabled: true, collapseMedia: true };
const settings = Object.keys(defaults);
const fields = Object.fromEntries([...settings, 'masked'].map(key => [key, document.getElementById(key)]));
const status = document.getElementById('status');
let activeTabId;

function showTabState(state) {
  fields.masked.disabled = !state;
  fields.masked.checked = Boolean(state?.masked);
  status.textContent = state ? '' : '打開或重新整理 Threads 分頁後才能使用。';
}

async function getTabState() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTabId = tab?.id;
  if (activeTabId === undefined) return undefined;
  return chrome.tabs.sendMessage(activeTabId, { type: 'tec:get-state' }).catch(() => undefined);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const key of settings) {
    if (key in changes) fields[key].checked = changes[key].newValue ?? defaults[key];
  }
});

for (const key of settings) {
  fields[key].addEventListener('change', async () => {
    const value = fields[key].checked;
    try {
      await chrome.storage.local.set({ [key]: value });
    } catch {
      fields[key].checked = !value;
      status.textContent = '無法儲存設定，請再試一次。';
    }
  });
}

fields.masked.addEventListener('change', async () => {
  const value = fields.masked.checked;
  fields.masked.disabled = true;
  const state = await chrome.tabs.sendMessage(activeTabId, {
    type: 'tec:set-mask',
    value
  }).catch(() => undefined);
  showTabState(state);
});

window.addEventListener('focus', () => {
  getTabState().then(showTabState).catch(() => showTabState(undefined));
});

async function start() {
  const [preferences, state] = await Promise.all([chrome.storage.local.get(defaults), getTabState()]);
  for (const key of settings) {
    fields[key].checked = preferences[key];
    fields[key].disabled = false;
  }
  showTabState(state);
}

start().catch(() => {
  status.textContent = '無法讀取設定，請重新打開這個面板。';
});
