(() => {
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const icon=path=>'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
 const chevron=icon('m6 9 6 6 6-6'),message=icon('M21 11a8 8 0 0 1-8 8H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z'),bell=icon('M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4');
 const search=icon('M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5');
 const book=icon('M12 6C9 4 6 4 2 4v15c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2Zm0 0v15');
 const settings=icon('M10 2h4l.5 2.6 2.6 1.5 2.5-.9 2 3.5-2 1.7v3.2l2 1.7-2 3.5-2.5-.9-2.6 1.5L14 22h-4l-.5-2.6-2.6-1.5-2.5.9-2-3.5 2-1.7v-3.2l-2-1.7 2-3.5 2.5.9 2.6-1.5ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z');
 const person=icon('M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-1a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v1');
 const edit=icon('M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M9 15l1-4 8-8a2.1 2.1 0 0 1 3 3l-8 8-4 1Zm7.5-10.5 3 3');
 const bookmark=icon('M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.8L5 21Z');
 const envelope=icon('M4.5 4.5h15A2.5 2.5 0 0 1 22 7v10a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 17V7a2.5 2.5 0 0 1 2.5-2.5ZM3 6.5l7.9 6a1.85 1.85 0 0 0 2.2 0l7.9-6');
 const signIn=icon('M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M3 12h12m-5-5 5 5-5 5');
 const signOut=icon('M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M9 12h12m-5-5 5 5-5 5');
 const signInLink='<a id="account-nav" class="account-nav-link" href="/account/">'+signIn+'Sign In</a>';
 const mobileMenu=window.matchMedia('(max-width:899px), (max-width:1200px) and (orientation:portrait)');
 const isMobileMenu=()=>mobileMenu.matches;
 // Keep one set of alert links in keyboard order, including when a tablet rotates.
 function syncAccountMode(){
  closeNotifications();
  const menu=document.querySelector('.account-dropdown');
  if(!menu)return;
  const mobile=isMobileMenu();
  menu.open=mobile;
  const shortcuts=menu.parentElement.querySelector('.account-shortcuts');
  const links=menu.querySelector('#community-nav-alerts');
  const profileUrl=esc(menu.querySelector('.account-menu-profile').getAttribute('href'));
  const rulesLink='<a href="/rulebook/">'+book+'<span>Rules</span></a>';
  const searchLink='<a href="/forums/#search">'+search+'<span>Forum Search</span></a>';
  const messages='<a href="/forums/#messages" title="Messages">'+(mobile?message:envelope)+'<span>Messages</span></a>';
  const notifications='<a href="/forums/#notifications" title="Notifications">'+bell+'<span>Notifications</span></a>';
  shortcuts.innerHTML=mobile?'':notifications+messages;
  if(!mobile){
   const button=shortcuts.firstElementChild;
   button.setAttribute('aria-expanded','false');
   button.onclick=toggleNotifications;
   button.onkeydown=event=>{
    if(!event.repeat&&(event.key==='Enter'||event.key===' '||event.key==='ArrowDown'&&!notificationMenu))toggleNotifications(event);
   };
  }
  links.innerHTML=mobile?messages+notifications+rulesLink+searchLink:`
   <a href="${profileUrl}">${person}Profile</a>
   <a href="/account/#community-profile">${edit}Edit Profile</a>
   <a href="/account/">${settings}Account Settings</a>
   <hr>
   <a href="/forums/#followed">${bookmark}Followed Topics</a>
   ${searchLink}${rulesLink}`;
  renderAlerts(lastAlerts||{});
 }
 mobileMenu.addEventListener('change',syncAccountMode);
 const cacheKey='dragon:nav-preview';
 let identity='', authVersion=0, sessionKnown=false, away=false;
 let sessionPending=false, sessionQueued=false, alertsPending=false, alertsQueued=false, visitQueued=false;
 const cachePreview=value=>{try{if(value)sessionStorage.setItem(cacheKey,JSON.stringify(value));else sessionStorage.removeItem(cacheKey);}catch{}};
 const defaultAvatar=name=>window.DragonDefaultAvatar?.(name)||document.documentElement.dataset.defaultAvatar||'/assets/default-avatar-dragonball.webp?v=20261103-card-back';
 const safeAvatar=(value,name)=>{if(/^\/api\/avatars\/[0-9a-f-]{36}$/.test(value||''))return value;try{const url=new URL(value);if(url.protocol==='https:')return url.href;}catch{}return defaultAvatar(name);};
 // Share the first account check with card pages. A superseded request must
 // never unblock them with the previous account's artwork.
 let ready,profile=null,accountId=null,lastAlerts=null;
 window.DragonSession={
  ready:new Promise(resolve=>{ready=resolve;}),
  get profile(){return profile;},
  get accountId(){return accountId;}
 };
 function preview(){
  try{return JSON.parse(sessionStorage.getItem(cacheKey));}catch{return null;}
 }
 function showCardView(view){
  ready();
  clearTimeout(fallbackTimer);
  const design=view==='classic'?'classic':'v3';
  if(document.documentElement.dataset.cardView===design)return;
  document.documentElement.dataset.cardView=design;
  window.dispatchEvent(new Event('dragon:card-view-change'));
 }
 // Keep public pages usable on a stalled connection. Only use a tab's
 // preview on failure, never in place of a successful session response.
 function fallback(){
  if(!document.documentElement.dataset.cardView)showCardView(preview()?.cardView);
 }
 const fallbackTimer=setTimeout(fallback,6000);
 window.addEventListener('dragon:card-view-saved',event=>{
  authVersion++;
  showCardView(event.detail);
  const cached=preview();
  if(cached?.name)cachePreview({...cached,cardView:event.detail});
  refreshSession(true);
 });
 function initialPreview(){
  const cached=preview();
  if(typeof cached?.name!=='string'||!cached.name.trim())return signInLink;
  const name=cached.name.slice(0,100);
  return '<a class="account-loading-preview" href="/account/" aria-label="Checking account" aria-busy="true"><img src="'+esc(safeAvatar(cached?.avatar,cached?.avatarName||name))+'" width="30" height="30" alt="" referrerpolicy="no-referrer"><span>'+esc(name)+'</span>'+chevron+'</a>';
 }
 async function refreshSession(changed=false){
  const nav=document.getElementById('site-navigation');if(!nav){fallback();return;}if(sessionPending){if(changed)sessionQueued=true;return;}sessionPending=true;const version=authVersion;
  let actions=document.getElementById('account-nav-actions');
  if(!actions){actions=document.createElement('div');actions.id='account-nav-actions';actions.className='account-nav-actions';actions.innerHTML=initialPreview();nav.append(actions);}
  try{
   const response=await (window.DragonNetwork?.fetch || fetch)('/api/auth/session',{credentials:'same-origin',cache:'no-store'});if(version!==authVersion)return;if(!response.ok)return;
   const {user}=await response.json();if(version!==authVersion)return;
   sessionKnown=true;
   accountId=user?.id??null;
   profile=user?{username:user.username,displayName:user.displayName,avatarUrl:user.avatarUrl}:null;
   window.dispatchEvent(new CustomEvent('dragon:session-member',{detail:user?.memberId??null}));
   showCardView(user?.cardView);
   if(!user){showSignedOut(actions);return;}
   actions.classList.add('is-signed-in');
   const raw=user.username||user.displayName||'',name=raw.charAt(0).toUpperCase()+raw.slice(1);
   const avatarName=name;
   const avatar=safeAvatar(user.avatarUrl,avatarName);
   cachePreview({name,avatarName,avatar:avatar.startsWith('data:')?'':avatar,cardView:user.cardView});
   const key=JSON.stringify([user.id,user.memberId,user.username,user.displayName,user.avatarUrl,user.isAdmin]);
   if(identity!==key){
    identity=key;
    lastAlerts=null;
    const publicProfile=user.memberId?'/forums/#member/'+encodeURIComponent(user.memberId)+'?preview=1':'/account/#community-profile';
    actions.innerHTML=`<details class="account-dropdown">
     <summary id="account-nav" aria-label="Account: ${esc(name)}"><img class="account-trigger-avatar" src="${esc(avatar)}" width="30" height="30" alt="" referrerpolicy="no-referrer"><span class="account-trigger-name">${esc(name)}</span>${chevron}</summary>
     <div class="account-dropdown-panel">
      <a class="account-menu-profile" href="${esc(publicProfile)}"><img src="${esc(avatar)}" width="48" height="48" alt="" referrerpolicy="no-referrer"><span><strong>${esc(name)}</strong><small>${user.isAdmin?'Administrator':'Member'}</small></span></a>
      <div class="account-menu-tools">
       <a class="account-settings" href="/account/">${settings}Settings</a>
      </div>
      <div id="community-nav-alerts"></div>
      <div class="account-menu-footer">
       ${user.isAdmin?'<a class="account-menu-admin" href="/admin/">'+person+'Admin</a>':''}
       <button type="button" id="nav-logout">${signOut}Sign Out</button>
      </div>
      <p id="account-menu-error" role="alert" hidden></p>
     </div>
    </details><div class="account-shortcuts"></div>`;
    syncAccountMode();
    actions.querySelectorAll('img').forEach(image=>{image.onerror=()=>{image.onerror=null;image.hidden=false;image.src=defaultAvatar(avatarName);};});
    document.getElementById('nav-logout').onclick=async e=>{
     const button=e.currentTarget;button.disabled=true;const error=document.getElementById('account-menu-error');
     try{const r=await (window.DragonNetwork?.fetch || fetch)('/api/auth/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('Unable to sign out. Please try again.');window.dispatchEvent(new Event('dragon:auth-signed-out'));}
     catch(e){error.hidden=false;error.textContent=e.message;button.disabled=false;}
    };
   }
   refreshAlerts(true);
  }catch{/* Keep the last usable account menu during a temporary failure. */}
  finally{
   sessionPending=false;
   if(version===authVersion)fallback();
   const preview=actions.querySelector('.account-loading-preview');
   if(preview){preview.removeAttribute('aria-busy');preview.setAttribute('aria-label','Account');}
   if(sessionQueued){sessionQueued=false;queueMicrotask(()=>refreshSession());}
  }
 }
 function renderAlerts(counts){
   const count=n=>Math.max(0,Math.floor(Number(n)||0));
   // Update just the counts so polling never removes the focused shortcut.
   const fa=document.getElementById('forum-alerts');
   if(fa){fa.hidden=false;fa.replaceChildren();}
   for(const key of ['messages','notifications']){
    const link=document.querySelector('#account-nav-actions a[href="/forums/#'+key+'"]');
    const value=count(counts[key]);
    let badge=link.querySelector('.account-badge');
    if(value){
     if(!badge){badge=document.createElement('span');badge.className='account-badge';link.append(badge);}
     badge.textContent=String(value);
    }else badge?.remove();
    if(fa){
     const copy=link.cloneNode(true);
     copy.removeAttribute('aria-expanded');
     copy.removeAttribute('aria-controls');
     fa.append(copy);
    }
   }
   const toggle=document.getElementById('nav-toggle'),total=count(counts.messages)+count(counts.notifications);
   let mobile=document.getElementById('mobile-alert-count');if(toggle&&total){if(!mobile){mobile=document.createElement('span');mobile.id='mobile-alert-count';mobile.className='account-badge';toggle.append(mobile);}mobile.textContent=String(total);}else mobile?.remove();
 }
 async function refreshAlerts(visit=false){
  if(!identity)return;
  // Background badge checks must not reset "once until I visit again".
  if(visit===true)visitQueued=true;
  if(document.hidden)return;
  if(alertsPending){alertsQueued=true;return;}
  alertsPending=true;
  const version=authVersion,owner=identity;
  const headers=visitQueued?{'X-Notification-Visit':'1'}:{};
  visitQueued=false;
  try{
   const response=await (window.DragonNetwork?.fetch || fetch)('/api/forum?view=alerts',{headers,credentials:'same-origin',cache:'no-store'});
   if(version!==authVersion || owner!==identity)return;
   if(response.status===401){refreshSession();return;}
   if(!response.ok)return;
   const counts=await response.json();
   if(version!==authVersion || owner!==identity)return;
   renderAlerts(counts);
   // The first successful poll for each account establishes a baseline.
   const before=lastAlerts;
   lastAlerts=counts;
   if(before && (counts.notifications>before.notifications || counts.messages>before.messages)
      && window.Notification?.permission==='granted'){
    const {showBrowserAlert}=await import('./browser-alerts.js');
    if(version===authVersion && owner===identity)await showBrowserAlert(accountId,counts.notifications>before.notifications);
   }
  }catch{/* Keep the last known counts on a temporary error. */}
  finally{
   alertsPending=false;
   if(alertsQueued){alertsQueued=false;queueMicrotask(refreshAlerts);}
  }
 }
 // The bell remains a real link on mobile and for opening in another tab.
 let notificationMenu;
 function closeNotifications(){
  if(!notificationMenu)return;
  const {panel,button,controller}=notificationMenu;
  notificationMenu=null;
  controller.abort();
  panel.remove();
  button.setAttribute('aria-expanded','false');
  button.removeAttribute('aria-controls');
 }
 function toggleNotifications(event){
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||isMobileMenu())return;
  event.preventDefault();
  if(notificationMenu)return closeNotifications();
  const button=event.currentTarget,panel=document.createElement('section');
  panel.id='account-bell-panel';
  panel.setAttribute('aria-label','Notifications');
  panel.innerHTML=`<div class="bell-heading"><strong>Notifications</strong>
    <a href="/forums/#notifications?options=1">${settings}Settings</a></div>
   <div class="bell-feed" aria-live="polite"></div>
   <a class="bell-all" href="/forums/#notifications">View all notifications</a>`;
  button.setAttribute('aria-controls',panel.id);
  button.setAttribute('aria-expanded','true');
  button.closest('#account-nav-actions').append(panel);
  const controller=new AbortController();
  notificationMenu={panel,button,controller};
  if(event.type==='keydown'||!event.detail)panel.querySelector('a').focus({preventScroll:true});
  loadNotifications(panel,controller.signal);
 }
 async function loadNotifications(panel,signal){
  const feed=panel.querySelector('.bell-feed');
  feed.innerHTML='<div class="bell-loading" role="status" aria-label="Loading notifications"></div>';
  const request=window.DragonNetwork?.fetch || fetch;
  const options={credentials:'same-origin',cache:'no-store'};
  const retry=()=>{
   if(signal.aborted)return;
   feed.innerHTML='<div class="bell-empty" role="alert">Could not load notifications. <button type="button">Try again</button></div>';
   feed.querySelector('button').onclick=()=>loadNotifications(panel,signal);
  };
  try{
   const [links,data]=await Promise.all([
    import('/forum/notification-links.js?v=20270101-notifications'),
    request('/api/forum?view=notifications',{...options,signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])})
     .then(response=>{if(!response.ok)throw Error();return response.json();}),
    // Keep even a cached response from flashing a single frame of the spinner.
    new Promise(resolve=>setTimeout(resolve,160))
   ]);
   if(signal.aborted)return;
   const reports=data.unreadReports?`<a class="bell-reports" href="/forums/#notifications?reports=1">Reported posts · ${esc(data.unreadReports)} unread</a>`:'';
   const rows=data.notifications.map(n=>{
    const name=n.actor.author,avatar=safeAvatar(n.actor.avatar_url,name);
    const time=new Date(n.createdAt);
    const date=time.toDateString()===new Date().toDateString()
     ?'Today at '+time.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})
     :time.toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'});
    return `<li class="bell-item${n.readAt?'':' unread'}">
     <img src="${esc(avatar)}" width="28" height="28" alt="" referrerpolicy="no-referrer">
     <div>${links.notificationLink(n,esc)}<time datetime="${esc(n.createdAt)}">${date}${n.readAt?'':' · New'}</time></div></li>`;
   });
   feed.innerHTML=reports+(rows.length?`<ul>${rows.join('')}</ul>`:reports?'':'<p class="bell-empty">No notifications yet.</p>');
   feed.querySelectorAll('img').forEach((img,index)=>{
    img.onerror=()=>{img.onerror=null;img.src=defaultAvatar(data.notifications[index].actor.author);};
   });
   links.bindNotificationLinks(feed,async id=>{
    const response=await request('/api/forum',{...options,method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'notificationsRead',ids:[id]})});
    if(signal.aborted||!response.ok)throw Error();
    closeNotifications();
   },retry);
  }catch{retry();}
 }
 for(const name of ['pagehide','popstate','hashchange','dragon:auth-signed-in'])window.addEventListener(name,closeNotifications);
 document.addEventListener('focusin',event=>{
  if(notificationMenu&&!notificationMenu.panel.contains(event.target)&&!notificationMenu.button.contains(event.target))closeNotifications();
 });
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&notificationMenu){
   event.stopImmediatePropagation();
   const {button}=notificationMenu;
   closeNotifications();
   button.focus();
  }
 },true);
 function showSignedOut(actions){
  closeNotifications();
  identity='';
  visitQueued=false;
  profile=null;
  accountId=lastAlerts=null;
  cachePreview(null);
  showCardView('v3');
  if(actions){
   actions.classList.remove('is-signed-in');
   actions.innerHTML=signInLink;
  }
  document.getElementById('mobile-alert-count')?.remove();
  const alerts=document.getElementById('forum-alerts');
  if(alerts){alerts.hidden=true;alerts.replaceChildren();}
 }
 document.addEventListener('click',e=>{
  if(notificationMenu&&!notificationMenu.button.contains(e.target)
     &&(!notificationMenu.panel.contains(e.target)||e.target.closest('a:not([data-notification])')))closeNotifications();
  // Forum inbox links can change only the hash, leaving the open menu over the inbox.
  const alert=e.target.closest('.account-dropdown-panel a');
  if(isMobileMenu()){
   if(alert)document.querySelector('#nav-toggle[aria-expanded="true"]')?.click();
  }else if(alert||!e.target.closest('.account-dropdown')){
   document.querySelector('.account-dropdown')?.removeAttribute('open');
  }
 });
 document.addEventListener('keydown',e=>{const menu=document.querySelector('.account-dropdown[open]');if(e.key==='Escape'&&menu&&!isMobileMenu()){e.stopImmediatePropagation();menu.open=false;menu.querySelector('summary').focus();}},true);
 window.addEventListener('dragon:alerts',refreshAlerts);
 window.addEventListener('dragon:auth-signed-in',()=>{authVersion++;cachePreview(null);refreshSession(true);});
 window.addEventListener('dragon:auth-signed-out',()=>{
  authVersion++;
  showSignedOut(document.getElementById('account-nav-actions'));
  refreshSession(true);
 });
 function resume(){
  if(document.hidden || !away)return;
  away=false;
  refreshSession();
 }
 window.addEventListener('blur',()=>{away=true;});
 window.addEventListener('focus',resume);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)away=true;else resume();});
 window.addEventListener('pageshow',event=>{
  if(!event.persisted)return;
  // Back/forward can restore a frozen page from before a preference change.
  const cached=preview();
  if(cached?.cardView)showCardView(cached.cardView);
  away=true;
  resume();
 });
 setInterval(()=>{
  if(document.hidden)return;
  if(!sessionKnown)refreshSession();
  else refreshAlerts();
 },30000);
 refreshSession();
})();
