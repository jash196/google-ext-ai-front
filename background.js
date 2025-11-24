// Background script for LocalMatrixAI

chrome.runtime.onInstalled.addListener((details) => {
  console.log('LocalMatrixAI installed', details.reason);
});

chrome.action.onClicked.addListener((tab) => {
  chrome.runtime.openOptionsPage();
});