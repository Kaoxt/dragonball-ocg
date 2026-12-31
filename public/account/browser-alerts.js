// A browser permission covers the entire origin. The opt-in belongs to one
// account on this device and stores no message content or unread counts.
const key=id=>'dragon:browser-alerts:'+id;
const scope='/account/alerts/';
const enabled=id=>localStorage.getItem(key(id))==='on';

export async function bindBrowserAlerts(root){
  const button=root.querySelector('[data-browser-alerts]');
  const status=root.querySelector('[data-browser-status]');
  if(!window.Notification?.requestPermission || !navigator.serviceWorker ||
     !window.ServiceWorkerRegistration?.prototype.showNotification){
    status.textContent='Browser notifications are unavailable on this device.';
    return;
  }
  await window.DragonSession?.ready;
  const id=window.DragonSession?.accountId;
  if(!id || !button.isConnected)return;
  function render(){
    const on=enabled(id);
    const blocked=Notification.permission==='denied';
    button.hidden=blocked&&!on;
    button.classList.toggle('is-enabled',on);
    button.querySelector('span').textContent=on?'Turn off browser notifications':'Enable browser notifications';
    if(blocked)status.textContent='Allow notifications in your browser’s site settings to receive alerts.';
  }
  try{render();}catch{
    status.textContent='Allow site storage to save this setting.';
    return;
  }
  button.onclick=async()=>{
    button.disabled=true;
    status.textContent='';
    try{
      if(id!==window.DragonSession.accountId){
        status.textContent='Your account changed. Reload to update these settings.';
        return;
      }
      // Honor the displayed action even if another tab changed the preference.
      if(button.classList.contains('is-enabled')){
        localStorage.removeItem(key(id));
        status.textContent='Browser notifications are off.';
      }else{
        if(Notification.permission!=='granted' && await Notification.requestPermission()!=='granted'){
          status.textContent='Browser notifications are off.';
          render();
          return;
        }
        // Mobile browsers require showNotification on a worker registration.
        // Its scope excludes all site pages. No push subscription is created.
        await navigator.serviceWorker.register('/account/notifications-worker.js',{scope});
        if(!button.isConnected || id!==window.DragonSession.accountId)return;
        localStorage.setItem(key(id),'on');
        status.textContent='Browser notifications are on while you browse this site.';
      }
      render();
    }catch{
      status.textContent='Could not save browser notifications. Check your site permissions and try again.';
    }finally{button.disabled=false;}
  };
}

export async function showBrowserAlert(id,notification){
  if(!id || !enabled(id) || Notification.permission!=='granted')return;
  const worker=await navigator.serviceWorker.getRegistration(scope);
  if(!worker?.active || worker.scope!==new URL(scope,location.href).href ||
     document.hidden || id!==window.DragonSession.accountId || !enabled(id))return;
  await worker.showNotification('Dragon Ball OCG',{
    body:notification?'You have a new notification.':'You have a new message.',
    tag:'dragon-community',data:notification?'notifications':'messages'
  });
}
