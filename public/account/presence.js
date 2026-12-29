// Only the active page checks in. Never send which page the visitor is reading.
// An open Arena lobby already checks in when fetching messages.
(() => {
  const lobby = document.getElementById('lobby');
  let timer, pending = false;
  async function checkIn() {
    clearTimeout(timer);
    if (document.hidden || (lobby && !lobby.hidden) || pending) return;
    pending = true;
    try {
      await fetch('/api/arena-lobby?presence=1', {
        cache:'no-store', credentials:'same-origin', referrerPolicy:'no-referrer',
        priority:'low', signal:AbortSignal.timeout(10000)
      });
    } catch { /* Retry on the next heartbeat without interrupting the page. */ }
    finally {
      pending = false;
      if (!document.hidden) timer = setTimeout(checkIn,18000);
    }
  }
  if (lobby) new MutationObserver(checkIn).observe(lobby,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',checkIn);
  window.addEventListener('dragon:auth-signed-in',checkIn);
  window.addEventListener('dragon:auth-signed-out',checkIn);
  checkIn();
})();
