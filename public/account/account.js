(() => {
 const root=document.getElementById('account-content');
 let avatarEditor=null;
 function clearAvatarEditor(){avatarEditor?.dispose();avatarEditor=null;}
 const defaultAvatar=()=>window.DragonDefaultAvatar?.(user?.displayName||user?.username)||'/assets/default-avatar-dragonball.webp?v=20261103-card-back';
 root.addEventListener('error',event=>{const image=event.target;if(image.matches?.('.account-avatar-preview,.settings-identity img')&&image.getAttribute('src')!==defaultAvatar())image.setAttribute('src',defaultAvatar());},true);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let mode=new URLSearchParams(location.search).get('mode')==='register'?'register':'login',ownerCode=new URLSearchParams(location.hash.slice(1)).get('setup')||'',user=null;
 const reportPath=/^#arena-reports(?:\/([1-9]\d{0,14}))?$/;
 const next=(()=>{try{const u=new URL(new URLSearchParams(location.search).get('next')||(reportPath.test(location.hash)?'/account/'+location.hash:'/forums/'),location.origin);return u.origin===location.origin?u.pathname+u.search+u.hash:'/forums/';}catch{return '/forums/';}})();
 async function api(action,data){const r=await (window.DragonNetwork?.fetch || fetch)('/api/auth/'+action,{credentials:'same-origin',cache:'no-store',...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});const result=await r.json();if(!r.ok)throw Error(result.error||'Please try again.');return result;}
 const status='<p class="account-status" role="status" tabindex="-1"></p>';
 function bind(id,action,after){const form=document.getElementById(id);form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('button[type=submit]'),out=form.querySelector('.account-status');button.disabled=true;out.textContent='';try{const data=Object.fromEntries(new FormData(form));if(data.confirmPassword!==undefined&&data.confirmPassword!==data.password)throw Error('Passwords do not match.');if(['register','login','recover'].includes(action))window.DragonSecurity.validate();const r=await api(action,data);await after(r,out,data);}catch(e){out.textContent=e.message;out.focus();if(['register','login','recover'].includes(action))window.DragonSecurity.reset();}finally{button.disabled=['register','login','recover'].includes(action)&&!window.DragonSecurity.canSubmit();}};}
 function credentials(){
  document.title='Account | Dragon Ball OCG';
  clearAvatarEditor();
  window.DragonSecurity.remove();
  root.innerHTML=`<div class="account-auth-heading"><h1>${mode==='register'?'Register':mode==='recover'?'Recover account':'Log in'}</h1><p>${ownerCode?'Create your account or log in to finish setting up your administrator access.':mode==='register'?'One account for your profile and the forums.':mode==='recover'?'Use the recovery code you saved when you registered.':'Welcome back. Log in to share decks and join the conversation.'}</p></div><section class="account-card account-auth-card" aria-label="Account access">${mode!=='recover'?`<div class="account-tabs" role="group" aria-label="Account action"><button type="button" data-mode="login" aria-pressed="${mode==='login'}">Log in</button><button type="button" data-mode="register" aria-pressed="${mode==='register'}">Register</button></div>`:''}<form id="credentials-form"><label>Username<input name="username" autocomplete="username" pattern="[A-Za-z0-9_]{3,24}" minlength="3" maxlength="24" required autocapitalize="none" spellcheck="false"></label>${mode==='register'?'<small>3–24 letters, numbers, or underscores.</small>':''}${mode==='recover'?'<label>Recovery code<input name="recoveryCode" autocomplete="off" required maxlength="64" spellcheck="false"></label>':''}<label>${mode==='recover'?'New password':'Password'}<input name="password" type="password" autocomplete="${mode==='login'?'current-password':'new-password'}" minlength="${mode==='login'?1:8}" maxlength="128" required></label>${mode!=='login'?'<small>At least 8 characters. A few memorable words work well.</small><label>Confirm password<input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>':''}<div id="registration-security"></div>${status}<button class="primary" type="submit">${mode==='register'?'Create account':mode==='recover'?'Reset password':'Log in'}</button></form><button type="button" class="account-text-button" data-mode="${mode==='recover'?'login':'recover'}">${mode==='recover'?'Back to login':'Forgot your password?'}</button></section>`;
  root.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;credentials();});
  window.DragonSecurity.mount(document.getElementById('credentials-form'),mode);
  bind('credentials-form',mode,async result=>{
   if(mode==='recover'){await recovery(result.recoveryCode,()=>{mode='login';credentials();});return;}
   const finish=async()=>{const settingUp=!!ownerCode;try{await claimOwner();window.dispatchEvent(new Event('dragon:auth-signed-in'));location.assign(settingUp?'/account/':next);}catch(e){root.innerHTML=`<section class="account-card"><h1>Account created</h1><p role="alert">${esc(e.message)}</p><a href="/account/">Continue to your account</a></section>`;}};
   if(result.recoveryCode)await recovery(result.recoveryCode,finish);else await finish();
  });
 }
 async function claimOwner(){if(!ownerCode)return;await api('claim-owner',{code:ownerCode});ownerCode='';history.replaceState(null,'','/account/');}
 async function recovery(code,done){
  clearAvatarEditor();
  window.DragonSecurity.remove();
  root.innerHTML=`<section class="account-card"><span class="eyebrow">KEEP THIS SOMEWHERE SAFE</span><h1>Save your recovery code</h1><p>This code lets you reset your password. It replaces any previous recovery code. We do not send password-reset emails.</p><code class="recovery-code">${esc(code)}</code><button id="download-recovery" type="button">Download recovery code</button><label class="account-check"><input id="saved-recovery" type="checkbox"> I saved my recovery code.</label><button id="continue-account" class="primary" type="button" disabled>Continue</button></section>`;
  document.getElementById('download-recovery').onclick=()=>{const url=URL.createObjectURL(new Blob(['Dragon Ball Online — recovery code\n'+code+'\nKeep this private.\n'],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download='dragonball-recovery-code.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  const b=document.getElementById('continue-account');document.getElementById('saved-recovery').onchange=e=>b.disabled=!e.target.checked;b.onclick=done;
 }
 function bindCardView(){
  const choices=document.querySelectorAll('#card-view input[name=card-design]');
  const out=document.querySelector('#card-view [role=status]');
  const owner=user.id;
  function select(view){
   for(const choice of choices)choice.checked=choice.value===(view==='classic'?'classic':'v3');
  }
  select(user.cardView);
  for(const choice of choices)choice.onchange=async()=>{
   if(!choice.checked||choice.disabled)return;
   for(const input of choices)input.disabled=true;
   out.textContent='Saving…';
   try{
    const saved=await api('card-view',{userId:owner,cardView:choice.value});
    if(user?.id!==saved.userId||!choice.isConnected)return;
    user.cardView=saved.cardView;
    select(saved.cardView);
    out.textContent='Card view saved.';
    window.dispatchEvent(new CustomEvent('dragon:card-view-saved',{detail:saved.cardView}));
   }catch(error){
    select(user?.cardView);
    out.textContent=error.message;
   }finally{
    for(const input of choices)input.disabled=false;
    if(document.activeElement===document.body&&choice.isConnected)choice.focus({preventScroll:true});
   }
  };
 }
 const paths={
  view:'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  forum:'M4 4h12v10H8l-5 4V5zm6 14h6l5 3V9h-1',
  messages:'M3 5h18v14H3zM3 6l9 7 9-7',
  followed:'M6 3h12v18l-6-4-6 4z',
  manage:'M12 2 3 6v5c0 5 5 9 9 11 4-2 9-6 9-11V6ZM8 12l3 3 5-6',
  next:'m9 6 6 6-6 6'
 };
 const icon=key=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
 const settingsSections=[
  ['overview','Overview'],['community-profile','Profile'],['card-view','Card view'],
  ['password','Password'],['notifications','Notifications'],['arena-reports','Arena reports']
 ];
 function showSetting(){
  const layout=root.querySelector('.settings-layout');
  if(!layout)return;
  const report=reportPath.exec(location.hash);
  const section=report?'arena-reports':settingsSections.find(([id])=>'#'+id===location.hash)?.[0]||'overview';
  for(const link of layout.querySelectorAll('.settings-nav a')){
   const active=link.hash==='#'+section;
   if(active)link.setAttribute('aria-current','page');
   else link.removeAttribute('aria-current');
   document.getElementById(link.hash.slice(1)).hidden=!active;
  }
  // Only fetch the inbox when the user opens it, including direct links.
  if(section==='notifications' && document.getElementById('account-notifications').hasAttribute('data-unloaded')){
   notifications();
   followPreferences();
  }
  const reports=document.getElementById('my-reports');
  reports.replaceChildren();
  if(report){
   // A new mount for each URL keeps late responses out of other conversations.
   const mount=document.createElement('div');
   reports.append(mount);
   import('/arena-report-thread.js?v=20261231-issues')
    .then(({showMyReports})=>mount.isConnected && showMyReports(mount,Number(report[1])))
    .catch(error=>{mount.textContent=error.message;});
  }
 }
 window.addEventListener('hashchange',showSetting);
 window.addEventListener('pagehide',()=>document.getElementById('my-reports')?.replaceChildren());
 window.addEventListener('pageshow',event=>{if(event.persisted && reportPath.test(location.hash))load();});
 window.addEventListener('dragon:auth-signed-out',()=>{if(user){user=null;credentials();}});
 async function account(){
  clearAvatarEditor();
  if(ownerCode){try{await claimOwner();user=(await api('session')).user;}catch(e){root.innerHTML=`<section class="account-card"><h1>Owner setup</h1><p role="alert">${esc(e.message)}</p><a href="/account/">Continue to account</a></section>`;return;}}
  const memberUrl=user.memberId?'/forums/#member/'+encodeURIComponent(user.memberId):'';
  const shortcuts=[
   ['/forums/','forum','Forums'],['/forums/#messages','messages','Messages'],
   ['/forums/#followed','followed','Followed topics'],
   ...(user.isAdmin?[['/forums/admin/','manage','Manage forums']]:[])
  ];
  const navigation=settingsSections.map(([id,label])=>`<a href="#${id}">${label}</a>`).join('');
  root.innerHTML=`<div class="account-heading settings-heading"><h1 class="page-wordmark"><img src="/assets/news/alternate/headings/settings.svg" alt="Settings" width="237" height="60"></h1><button id="logout" type="button">Log out</button></div>
   <div class="settings-layout"><nav class="settings-nav" aria-label="Account settings">${navigation}</nav>
   <div class="settings-content">
   <section class="account-card" id="overview" aria-label="Overview">
    <div class="settings-identity">
     <img src="${esc(user.avatarUrl||defaultAvatar())}" alt="" width="62" height="62" referrerpolicy="no-referrer">
     <div><strong>${esc(user.displayName)}</strong><p>@${esc(user.username)}${user.isAdmin?' · Administrator':''}</p></div>
     ${user.memberId?`<a class="settings-public" href="${memberUrl}?preview=1">${icon('view')}Public profile</a>`:'<a class="settings-public" href="#community-profile">Set up profile</a>'}
    </div>
    <div class="settings-shortcuts">
     ${shortcuts.map(([href,key,label])=>`<a href="${href}">${icon(key)}${label}${icon('next')}</a>`).join('')}
    </div>
   </section>
   <section class="account-card" id="card-view" hidden><h2 id="card-view-title">Card view</h2>
    <div class="card-designs" role="radiogroup" aria-labelledby="card-view-title" aria-describedby="card-view-help">
     <label><img data-fixed-card-view loading="lazy" width="1060" height="1484" alt="" src="/assets/cards/restored/saiyan-002-orange-one-knuckle-punch.webp?view=classic">
      <span><input type="radio" name="card-design" value="classic">Original Template</span></label>
     <label><img data-fixed-card-view loading="lazy" width="1060" height="1484" alt="" src="/assets/cards/saiyan-002-orange-one-knuckle-punch.webp">
      <span><input type="radio" name="card-design" value="v3">Dragon Ball OCG Template</span></label>
    </div>
    <p id="card-view-help">Original Template uses updated artwork in the original Score layout. Cards awaiting conversion keep their restored image where available.</p>${status}
   </section>
   <section class="account-card" id="community-profile" hidden><h2>Your profile</h2>${memberUrl?`<a class="settings-cover" href="${memberUrl}?edit=cover">Change profile cover</a>`:''}<form id="avatar-form" class="account-avatar-form"><img class="account-avatar-preview" src="${esc(user.avatarUrl||defaultAvatar())}" alt="Your avatar" width="72" height="72"><div class="account-avatar-fields"><label>Avatar image<input id="avatar-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" required aria-describedby="avatar-help"></label><small id="avatar-help">PNG, JPG, or WebP up to 20 MB. Choose your crop before uploading. GIF up to 500 KB.</small><div class="avatar-crop-editor" hidden><p id="avatar-crop-help">Drag the image in any direction. Zoom out or choose Fit whole image to keep more inside the circle. You can also focus the preview and use the arrow keys.</p><div class="avatar-crop-frame"><canvas width="640" height="640" tabindex="0" role="img" aria-label="Avatar crop preview" aria-describedby="avatar-crop-help"></canvas></div><label class="avatar-crop-zoom">Zoom <output for="avatar-crop-zoom">100%</output><input id="avatar-crop-zoom" data-crop-zoom type="range" min="0.25" max="3" step="any" value="1"></label><small data-crop-quality></small><div class="account-form-actions"><button data-crop-fit type="button">Fit whole image</button><button data-crop-reset type="button">Center image</button><button data-crop-cancel type="button">Cancel</button></div></div>${status}<div class="account-form-actions"><button type="submit">Upload avatar</button>${user.avatarUrl?'<button id="remove-avatar" type="button">Remove avatar</button>':''}</div></div></form><hr><form id="profile-form"><label>Display name<input name="displayName" value="${esc(user.displayName)}" minlength="3" maxlength="40" required></label><label>Avatar image URL (optional)<input name="avatarUrl" type="url" placeholder="https://…" value="${esc(user.avatarUrl?.startsWith('/api/avatars/')?'':user.avatarUrl)}" maxlength="2048"></label><label>About me<textarea name="about" rows="3" maxlength="1000">${esc(user.about)}</textarea></label>${status}<button type="submit" class="primary">Save profile</button></form></section><section class="account-card" id="password" hidden><h2>Change password</h2><form id="password-form"><label>Current password<input name="currentPassword" type="password" autocomplete="current-password" required></label><label>New password<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label><label>Confirm new password<input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label><small>This signs out your other sessions and gives you a new recovery code.</small>${status}<button type="submit">Change password</button></form></section><section class="account-card" id="notifications" hidden><h2>Notifications</h2>
    <form id="follow-preferences">
     <h3>Forum notification settings</h3>
     <p>These defaults apply to new follows. You can change them for individual forums and topics.</p>
     <label>Send me<select name="frequency" disabled>
      <option value="immediate">A notification for each new post</option>
      <option value="daily">One notification per day</option>
      <option value="weekly">One notification per week</option>
      <option value="none">No notifications</option>
     </select></label>
     <label class="follow-default-visibility"><input type="checkbox" name="publicly" disabled>Show my name in public follower lists</label>
     <div><button type="submit" disabled>Save settings</button>${status}</div>
    </form>
    <h3>Recent notifications</h3><div id="account-notifications" data-unloaded><div class="page-loader" role="status" aria-label="Loading notifications"></div></div></section>
   <section class="account-card" id="arena-reports" hidden><h2>Arena reports</h2><div id="my-reports"></div></section>
   </div></div>`;
  document.title='Settings | Dragon Ball OCG';
  showSetting();
  bindCardView();
  document.getElementById('logout').onclick=async()=>{try{await api('logout',{});user=null;window.dispatchEvent(new Event('dragon:auth-signed-out'));credentials();}catch(e){alert(e.message);}};
  const avatarForm=document.getElementById('avatar-form'),fileInput=document.getElementById('avatar-file');
  const editor=avatarEditor=window.DragonAvatarCrop.mount(avatarForm);
  avatarForm.onsubmit=async event=>{
   event.preventDefault();
   const file=fileInput.files[0],out=avatarForm.querySelector('.account-status'),button=avatarForm.querySelector('[type=submit]');
   if(!file||button.disabled||!editor.ready)return;
   editor.setBusy(true);out.textContent='Preparing image…';
   try{
    const image=await editor.prepare();out.textContent='Uploading…';
    const response=await (window.DragonNetwork?.fetch || fetch)('/api/auth/avatar',{method:'POST',credentials:'same-origin',headers:{'Content-Type':image.type},body:image});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(result.error||'Upload failed. Please try again.');
    if(!result.avatarUrl)throw Error('The upload could not be confirmed. Please try again.');
    user.avatarUrl=result.avatarUrl;window.dispatchEvent(new Event('dragon:auth-signed-in'));await account();
    document.querySelector('#avatar-form .account-status').textContent='Avatar uploaded.';
   }catch(error){out.textContent=error.message;out.focus();}
   finally{editor.setBusy(false);}
  };
  document.getElementById('remove-avatar')?.addEventListener('click',async event=>{event.currentTarget.disabled=true;try{await api('avatar-remove',{});user.avatarUrl='';window.dispatchEvent(new Event('dragon:auth-signed-in'));await account();}catch(e){avatarForm.querySelector('.account-status').textContent=e.message;event.target.disabled=false;}});
  bind('profile-form','profile',(_,out,data)=>{
   user.displayName=data.displayName.trim();
   user.about=data.about;
   document.querySelector('.settings-identity strong').textContent=user.displayName;
   out.textContent='Profile saved.';
   window.dispatchEvent(new Event('dragon:auth-signed-in'));
  });
  bind('password-form','password',r=>recovery(r.recoveryCode,load));
 }
 function followPreferences(){
  const form=document.getElementById('follow-preferences');
  if(form.dataset.ready)return;
  form.dataset.ready='true';
  const request=window.DragonNetwork?.fetch || fetch;
  const {frequency,publicly}=form.elements,button=form.querySelector('button'),message=form.querySelector('[role=status]');
  let loaded=false;
  async function update(){
   button.disabled=frequency.disabled=publicly.disabled=true;
   message.textContent=loaded?'Saving…':'Loading settings…';
   try{
    const response=await request(loaded?'/api/forum':'/api/forum?view=followPreferences',loaded?
     {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      action:'followPreferences',frequency:frequency.value,publicly:publicly.checked
     })}:{cache:'no-store'});
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.frequency)throw Error(result.error||'Could not load notification settings.');
    frequency.value=result.frequency;
    publicly.checked=result.publicly;
    message.textContent=loaded?'Settings saved.':'';
    loaded=true;
   }catch(error){message.textContent=error.message;}
   finally{
    button.disabled=false;
    button.textContent=loaded?'Save settings':'Try again';
    frequency.disabled=publicly.disabled=!loaded;
   }
  }
  form.onsubmit=event=>{event.preventDefault();if(!button.disabled)update();};
  update();
 }
 async function notifications(){
  const box=document.getElementById('account-notifications');
  box.removeAttribute('data-unloaded');
  const showError=error=>{box.textContent=error.message;box.setAttribute('data-unloaded','');};
  const request=window.DragonNetwork?.fetch || fetch;
  const markRead=async selection=>{
   const response=await request('/api/forum',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'notificationsRead',...selection})});
   if(!response.ok)throw Error((await response.json()).error || 'Could not mark notifications as read.');
  };
  try{
   const r=await request('/api/forum?view=notifications',{cache:'no-store'});
   const d=await r.json();if(!r.ok)throw Error(d.error);
   if(!d.notifications.length){box.innerHTML='<p>No notifications yet. Mentions, quotes and updates from your follows will appear here.</p>';return;}
   const {notificationLink,bindNotificationLinks}=await import('/forum/notification-links.js?v=20261231-follow');
   box.innerHTML=`<ul class="account-notification-list">${d.notifications.map(n=>`<li>${notificationLink(n,esc)}${n.readAt?'':'<span class="account-badge">New</span>'}</li>`).join('')}</ul><button id="mark-notifications" type="button">Mark all as read</button>`;
   bindNotificationLinks(box,id=>markRead({ids:[id]}),showError);
   box.querySelector('#mark-notifications').onclick=async()=>{
    try{await markRead({all:true});notifications();window.dispatchEvent(new Event('dragon:alerts'));}
    catch(error){showError(error);}
   };
  }catch(error){showError(error);}
 }
 async function load(){try{user=(await api('session')).user;if(user)await account();else credentials();}catch(e){root.innerHTML=`<section class="account-card"><h1>Account</h1><p role="alert">${esc(e.message)}</p><button id="retry-account" type="button">Try again</button></section>`;document.getElementById('retry-account').onclick=load;}}
 load();
})();

