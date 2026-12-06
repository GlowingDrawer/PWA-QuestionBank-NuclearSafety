// ---------- boot ----------
applyPrefs();
pendingRestore = readSavedSession();
if (pendingRestore && pendingRestore.finished) pendingRestore = null;
// 刷新/切后台/关页前把状态与会话同步落地，保证续考不丢答案
window.addEventListener('pagehide', () => { stopResumeTimer(); flushState(); flushSession(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { flushState(); flushSession(); }
});
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstallPrompt = e;
  refreshInstallUI();
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  pwaInstalled = true;
  toast('已安装到桌面');
  refreshInstallUI();
});
if (!window.__SINGLE_FILE__ && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
render();
