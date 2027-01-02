(() => {
 const root=document.getElementById('account-content');
 let avatarEditor=null;
 function clearAvatarEditor(){avatarEditor?.dispose();avatarEditor=null;}
 const defaultAvatar=()=>window.DragonDefaultAvatar?.(user?.displayName||user?.username)||'/assets/default-avatar-dragonball.webp?v=20261103-card-back';
 root.addEventListener('error',event=>{const image=event.target;if(image.matches?.('.account-avatar-preview,.settings-identity img')&&image.getAttribute('src')!==defaultAvatar())image.setAttribute('src',defaultAvatar());},true);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let mode=new URLSearchParams(location.search).get('mode')==='register'?'register':'login',ownerCode=new URLSearchParams(location.hash.slice(1)).get('setup')||'',user=null;
 function legacyReportURL(){
  const report=/^#arena-reports(?:\/([1-9]\d{0,14}))?$/.exec(location.hash);
  return report?'/forums/#game-issues?reports=mine'+(report[1]?'&report='+report[1]:''):'';
 }
 function returnPath(value){
  try{
   const url=new URL(value,location.origin);
   if(url.origin===location.origin&&url.pathname.startsWith('/')&&!url.pathname.startsWith('//'))return url.pathname+url.search+url.hash;
  }catch{}
  return '/forums/';
 }
 const query=new URLSearchParams(location.search);
 const next=returnPath(query.get('next')||legacyReportURL()||'/forums/');
 async function api(action,data,signal){
  const r=await (window.DragonNetwork?.fetch || fetch)('/api/auth/'+action,{
   credentials:'same-origin',cache:'no-store',signal,
   ...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
  });
  const result=await r.json();
  if(!r.ok)throw Error(result.error||'Please try again.');
  return result;
 }
 const status='<p class="account-status" role="status" tabindex="-1"></p>';
 function bind(id,action,after){
  const form=document.getElementById(id);
  const protectedAction=['register','login','recover','oauth/complete'].includes(action);
  form.onsubmit=async e=>{
   e.preventDefault();
   const button=form.querySelector('button[type=submit]'),out=form.querySelector('.account-status');
   if(button.disabled)return;
   button.disabled=true;out.textContent='';
   try{
    const data=Object.fromEntries(new FormData(form));
    if(form.elements.acceptedTerms)data.acceptedTerms=form.elements.acceptedTerms.checked;
    if(data.confirmPassword!==undefined&&data.confirmPassword!==data.password)throw Error('Passwords do not match.');
    if(protectedAction)window.DragonSecurity.validate();
    const r=await api(action,data);
    await after(r,out,data);
   }catch(error){
    out.textContent=error.message;out.focus();
    if(protectedAction&&form.isConnected)window.DragonSecurity.reset();
   }finally{button.disabled=protectedAction&&!window.DragonSecurity.canSubmit();}
  };
 }
 function modeURL(target,method){
  const url=new URL(location.href);
  url.searchParams.set('mode',target);
  url.searchParams.delete('oauth');
  if(method)url.searchParams.set('method',method);
  else url.searchParams.delete('method');
  return url.pathname+url.search+url.hash;
 }
 function switchLink(registering){
  return registering?`Existing user? <a href="${esc(modeURL('login'))}">Sign In</a>`
   :`New user? <a href="${esc(modeURL('register'))}">Sign Up</a>`;
 }
 const providerNames={google:'Google',apple:'Apple'};
 const providerIcons={
  email:'<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="2" y="4.5" width="20" height="15" rx="2"/><path d="m3 6 9 7 9-7"/></g>',
  google:'<path fill="currentColor" d="M22.5 12.25c0-.77-.07-1.5-.19-2.18H12v4.11h5.89c-.65 2.71-2.79 4.4-5.89 4.4a6.58 6.58 0 1 1 0-13.16c1.63 0 3.09.59 4.22 1.66l3.14-3.11A10.75 10.75 0 0 0 12 1.1a10.9 10.9 0 1 0 0 21.8c6.35 0 10.5-4.44 10.5-10.65Z"/>',
  apple:'<path fill="currentColor" d="M16.95 1c.18 1.62-.54 3.13-1.48 4.09-.94.96-2.28 1.69-3.63 1.55-.16-1.41.55-2.94 1.45-3.89C14.25 1.74 15.7 1.05 16.95 1Zm2.99 7.79c-1.54.92-2.43 2.27-2.43 4.08 0 2.08 1.18 3.76 3.01 4.48-.37 1.11-.97 2.23-1.63 3.18-.91 1.32-1.94 2.61-3.33 2.59-1.29-.02-1.7-.81-3.28-.81-1.53 0-2.1.8-3.32.83-1.38.03-2.43-1.32-3.33-2.58-2.56-3.68-3.29-9.02-1.14-11.79 1.03-1.32 2.39-2.05 4.11-2.06 1.33 0 2.55.9 3.47.9.94 0 2.62-1.09 4.33-.97 1.21.07 2.62.53 3.54 2.15Z"/>'
 };
 function chooseMethod(){
  const registering=mode==='register';
  const title=registering?'Sign Up':'Sign In';
  document.title=title+' | Dragon Ball OCG';
  clearAvatarEditor();
  window.DragonSecurity.remove();
  const choice=(key,label)=>`<button type="button" data-provider="${key}" ${key==='email'?'':'disabled'}>
   <span class="provider-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24">${providerIcons[key]}</svg></span>
   <span>${label}</span>
  </button>`;
  root.innerHTML=`<section class="account-card account-auth-card" id="auth-choices" aria-labelledby="auth-title">
   <h1 id="auth-title">${title}</h1>
   ${query.get('oauth')==='error'?'<p class="account-status" role="alert">Sign-in did not finish. Please try again or choose another option.</p>':''}
   <div class="provider-options">
    ${choice('email',registering?'Sign up with Email':'Sign in with Email')}
    ${choice('google',registering?'Sign up with Google':'Sign in with Google')}
    ${choice('apple',registering?'Sign Up With Apple':'Sign In With Apple')}
   </div>
   <p id="provider-status" role="status"></p>
   <button type="button" id="retry-providers" hidden>Try again</button>
   <p class="account-switch">${switchLink(registering)}</p>
  </section>`;
  const panel=document.getElementById('auth-choices');
  const out=panel.querySelector('#provider-status'),retry=panel.querySelector('#retry-providers');
  const button=key=>panel.querySelector('[data-provider="'+key+'"]');
  button('email').onclick=()=>location.assign(modeURL(mode,'email'));
  async function availability(){
   retry.hidden=true;
   out.textContent='Checking available options…';
   try{
    const enabled=await api('providers',null,AbortSignal.timeout(10000));
    if(!panel.isConnected)return;
    const providers=Object.keys(providerNames);
    if(providers.some(key=>typeof enabled?.[key]!=='boolean'))throw Error('Invalid provider list.');
    for(const key of providers){
     const option=button(key);
     if(!enabled[key])continue;
     option.disabled=false;
     option.onclick=()=>location.assign('/api/auth/oauth/start?'+new URLSearchParams({provider:key,next}));
    }
    const missing=providers.filter(key=>!enabled[key]).map(key=>providerNames[key]);
    out.textContent=missing.length?missing.join(' and ')+(missing.length===1?' is':' are')+' currently unavailable.':'';
   }catch{
    out.textContent='Could not load Google or Apple. You can still use email.';
    retry.hidden=false;
   }
  }
  retry.onclick=availability;
  availability();
 }
 async function showAccess(){
  if(ownerCode||query.get('method')==='email')return credentials();
  if(query.get('mode')!=='oauth')return chooseMethod();
  root.innerHTML='<p role="status">Checking your sign-in…</p>';
  try{
   const pending=await api('oauth/pending',null,AbortSignal.timeout(10000));
   if(!Object.hasOwn(providerNames,pending.provider))throw Error();
   mode='register';
   credentials(providerNames[pending.provider]);
  }catch{
   root.innerHTML='<section class="account-card"><p role="alert">Your sign-in could not be confirmed. Please start again.</p><a href="/account/">Sign In</a></section>';
  }
 }
 function policyDialog(id,title,body){
  return `<dialog id="${id}" class="signup-policy" aria-labelledby="${id}-title">
   <header>
    <h2 id="${id}-title">${title}</h2>
    <button type="button" aria-label="Close"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
     <path d="M.9 .9 13.1 13.1M13.1 .9 .9 13.1" fill="none" stroke="currentColor" stroke-width="2.4"/>
    </svg></button>
   </header>
   <div class="policy-body" tabindex="0">${body}</div>
  </dialog>`;
 }
 const privacyPolicy=`
  <strong class="policy-name">Privacy Policy</strong>
  <p>Last updated 1 January 2027</p>
  <h3>1. Information We Collect</h3>
  <p>When you use Dragon Ball OCG or create an account, we may collect the following information.</p>
  <ul>
   <li>Your username, display name, email address and any details you add to your profile.</li>
   <li>Account settings, saved decks, game activity, posts, messages and uploads.</li>
   <li>Your IP address, browser information, sign-in times and security checks.</li>
   <li>Information you provide when you contact us.</li>
  </ul>
  <h3>2. How We Use Your Information</h3>
  <p>We use this information to manage your account and provide the following services.</p>
  <ul>
   <li>Keep you signed in, save your preferences and protect your account.</li>
   <li>Let you build decks, play in the Arena and participate in the forums.</li>
   <li>Deliver messages and notifications, including email alerts you opt into.</li>
   <li>Respond to support requests, moderate discussions and prevent spam.</li>
  </ul>
  <p>Your display name, public profile, forum posts and decks you publish can be seen by other visitors. Your account email address is private.</p>
  <h3>3. Third-Party Services</h3>
  <p>Cloudflare hosts Dragon Ball OCG and helps protect it against abuse. We use a session cookie to keep you signed in.</p>
  <p>If you choose Google or Apple sign-in, we receive a verified email address when you register and store a hashed identifier to recognize your account on future visits.</p>
  <ul>
   <li><a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">Cloudflare Privacy Policy</a></li>
   <li><a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google Privacy Policy</a></li>
   <li><a href="https://www.apple.com/legal/privacy/" target="_blank" rel="noopener noreferrer">Apple Privacy Policy</a></li>
  </ul>
  <h3>4. Contact</h3>
  <p>If you have questions about this Privacy Policy or how we handle your personal information, contact us at <a href="mailto:support@dragonballocg.com">support@dragonballocg.com</a>.</p>
  <h3 class="policy-parties">Third Parties</h3>
  <h4>Dragon Ball OCG Spam Defense</h4>
  <p>We limit repeated requests to prevent spam. When a security check is required during registration, sign-in or account recovery, we send your IP address and a verification token to Cloudflare Turnstile to help detect automated requests.</p>
  <p><a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">Spam Defense Privacy Policy</a></p>`;
 function signUp(provider){
  const required='<span class="signup-required" aria-hidden="true">Required</span>';
  return `<section id="signup" class="account-card account-auth-card" aria-labelledby="signup-title">
   <div class="access-heading">
    <h1 id="signup-title">${provider?'Finish Sign Up':'Sign Up'}</h1>
    ${provider?'<p>Choose a display name to continue with '+provider+'.</p>':''}
    <p>${switchLink(true)}</p>
   </div>
   ${ownerCode?'<p>Create your account or sign in to finish setting up your administrator access.</p>':''}
   <form id="credentials-form">
    <div class="signup-field">
     <label for="signup-name">Display Name ${required}</label>
     <input id="signup-name" name="username" autocomplete="username" pattern="[A-Za-z0-9_]{3,24}" minlength="3" maxlength="24" required autocapitalize="none" spellcheck="false" aria-describedby="signup-name-help">
     <small id="signup-name-help">Use 3–24 letters, numbers or underscores.${provider?'':' Sign in with this name or your email.'}</small>
    </div>
    ${provider?'':`<div class="signup-field">
     <label for="signup-email">Email Address ${required}</label>
     <input id="signup-email" name="email" type="email" autocomplete="email" maxlength="254" pattern=".+@.+[.][A-Za-z]{2,63}" required autocapitalize="none" spellcheck="false">
    </div>
    <div class="signup-field">
     <label for="signup-password">Password ${required}</label>
     <input id="signup-password" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required aria-describedby="signup-password-help signup-strength">
     <div id="signup-meter" role="meter" aria-label="Password strength" aria-valuemin="0" aria-valuemax="4" aria-valuenow="0" aria-valuetext="No password entered"></div>
     <div class="signup-strength-row"><small id="signup-password-help">Use at least 8 characters.</small><small id="signup-strength" aria-live="polite"></small></div>
    </div>
    <div class="signup-field">
     <label for="signup-confirm">Confirm Password ${required}</label>
     <input id="signup-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required aria-describedby="signup-match">
     <small id="signup-match" aria-live="polite"></small>
    </div>`}
    <div id="registration-security"></div>
    <div class="signup-agreement">
     <input id="signup-agree" type="checkbox" name="acceptedTerms" aria-labelledby="signup-agreement-text" autocomplete="off" required>
     <span id="signup-agreement-text"><label for="signup-agree">I agree to the</label>
      <button type="button" aria-haspopup="dialog" aria-controls="signup-terms">Terms of Use</button> and
      <button type="button" aria-haspopup="dialog" aria-controls="signup-privacy">Privacy Policy</button></span>
     ${required}
    </div>
    ${status}
    <div class="signup-actions"><button class="primary" type="submit">Create my Account</button></div>
   </form>
  </section>
  ${policyDialog('signup-terms','Registration Terms','<p>All purchases are subject to our License Terms and Conditions and Standards of Service.</p>')}
  ${policyDialog('signup-privacy','Privacy Policy',privacyPolicy)}`;
 }
 function bindSignUp(form){
  for(const trigger of form.querySelectorAll('.signup-agreement button')){
   const dialog=document.getElementById(trigger.getAttribute('aria-controls'));
   trigger.onclick=()=>{
    dialog.showModal();
    dialog.querySelector('.policy-body').scrollTop=0;
   };
   dialog.querySelector('button').onclick=()=>dialog.close();
   dialog.onclose=()=>trigger.focus({preventScroll:true});
  }
  const {password,confirmPassword}=form.elements;
  if(!password)return;
  const meter=form.querySelector('#signup-meter');
  const strength=form.querySelector('#signup-strength');
  const match=form.querySelector('#signup-match');
  function update(){
   // Local guidance only. Keep the server's existing password requirements.
   const value=password.value;
   const simple=new Set(value.toLowerCase()).size<5 || /^(?:password|qwerty|12345678|letmein)/i.test(value);
   const level=!value?0:value.length<8||simple?1:value.length<12?2:value.length<16?3:4;
   const label=value&&value.length<8?'Too short':['','Weak','Fair','Good','Strong'][level];
   meter.setAttribute('aria-valuenow',level);
   meter.setAttribute('aria-valuetext',label||'No password entered');
   if(strength.textContent!==label)strength.textContent=label;
   const mismatch=confirmPassword.value!==''&&confirmPassword.value!==value;
   confirmPassword.setCustomValidity(mismatch?'Passwords do not match.':'');
   confirmPassword.setAttribute('aria-invalid',String(mismatch));
   const message=mismatch?'Passwords do not match.':confirmPassword.value&&password.validity.valid?'Passwords match.':'';
   if(match.textContent!==message)match.textContent=message;
  }
  password.addEventListener('input',update);
  confirmPassword.addEventListener('input',update);
  update();
 }
 function credentials(provider){
  const registering=mode==='register',recovering=mode==='recover';
  document.title=(registering?'Sign Up':recovering?'Recover account':'Sign In')+' | Dragon Ball OCG';
  clearAvatarEditor();
  window.DragonSecurity.remove();
  root.innerHTML=registering?signUp(provider):`
   <section id="signin" class="account-card account-auth-card" aria-labelledby="auth-title">
    <div class="access-heading">
     <h1 id="auth-title">${recovering?'Recover account':'Sign In'}</h1>
     <p>${recovering?'Use the recovery code you saved when you registered.':switchLink(false)}</p>
    </div>
    ${ownerCode?'<p>Sign in to finish setting up your administrator access.</p>':''}
    <form id="credentials-form">
     ${recovering?'<label>Username<input name="username" autocomplete="username" pattern="[A-Za-z0-9_]{3,24}" minlength="3" maxlength="24" required autocapitalize="none" spellcheck="false"></label>'
       :'<label>Username or email<input name="username" autocomplete="username" maxlength="254" required autocapitalize="none" spellcheck="false"></label>'}
     ${recovering?'<label>Recovery code<input name="recoveryCode" autocomplete="off" required maxlength="64" spellcheck="false"></label>':''}
     <label>${recovering?'New password':'Password'}<input name="password" type="password" autocomplete="${recovering?'new-password':'current-password'}" minlength="${recovering?8:1}" maxlength="128" required></label>
     ${recovering?'<small>At least 8 characters. A few memorable words work well.</small><label>Confirm password<input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>':''}
     <div id="registration-security"></div>
     ${status}
     <button class="primary" type="submit">${recovering?'Reset password':'Sign In'}</button>
    </form>
    <button type="button" class="account-text-button" data-mode="${recovering?'login':'recover'}">${recovering?'Back to login':'Forgot your password?'}</button>
   </section>`;
  root.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
   mode=b.dataset.mode;
   credentials();
  });
  const form=document.getElementById('credentials-form');
  if(registering)bindSignUp(form);
  window.DragonSecurity.mount(form,mode);
  bind('credentials-form',provider?'oauth/complete':mode,async result=>{
   const destination=provider?returnPath(result.next||'/forums/'):next;
   if(mode==='recover'){await recovery(result.recoveryCode,()=>{mode='login';credentials();});return;}
   const finish=async()=>{const settingUp=!!ownerCode;try{await claimOwner();window.dispatchEvent(new Event('dragon:auth-signed-in'));location.assign(settingUp?'/account/':destination);}catch(e){root.innerHTML=`<section class="account-card"><h1>Account created</h1><p role="alert">${esc(e.message)}</p><a href="/account/">Continue to your account</a></section>`;}};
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
  issues:'M12 3 2 21h20L12 3Zm0 6v5m0 3v.5',
  manage:'M12 2 3 6v5c0 5 5 9 9 11 4-2 9-6 9-11V6ZM8 12l3 3 5-6',
  next:'m9 6 6 6-6 6'
 };
 const icon=key=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
 const settingsSections=[
  ['overview','Overview'],['community-profile','Profile'],['card-view','Card view'],
  ['password','Password'],['notifications','Notifications']
 ];
 function showSetting(){
  const layout=root.querySelector('.settings-layout');
  if(!layout)return;
  const report=legacyReportURL();
  if(report){location.replace(report);return;}
  const section=settingsSections.find(([id])=>'#'+id===location.hash)?.[0]||'overview';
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
 }
 window.addEventListener('hashchange',showSetting);
 window.addEventListener('pageshow',event=>{if(event.persisted && legacyReportURL())load();});
 window.addEventListener('dragon:auth-signed-out',()=>{if(user){user=null;mode='login';chooseMethod();}});
 async function account(){
  clearAvatarEditor();
  if(ownerCode){try{await claimOwner();user=(await api('session')).user;}catch(e){root.innerHTML=`<section class="account-card"><h1>Owner setup</h1><p role="alert">${esc(e.message)}</p><a href="/account/">Continue to account</a></section>`;return;}}
  const memberUrl=user.memberId?'/forums/#member/'+encodeURIComponent(user.memberId):'';
  const shortcuts=[
   ['/forums/','forum','Forums'],['/forums/#messages','messages','Messages'],
   ['/forums/#followed','followed','Followed topics'],
   ['/forums/#game-issues','issues','Game Bugs and Issues'],
   ...(user.isAdmin?[['/forums/admin/','manage','Manage forums']]:[])
  ];
  const navigation=settingsSections.map(([id,label])=>`<a href="#${id}">${label}</a>`).join('');
  root.innerHTML=`<div class="account-heading settings-heading"><h1 class="page-wordmark"><img src="/assets/news/alternate/headings/settings.svg" alt="Settings" width="237" height="60"></h1><button id="logout" type="button">Log out</button></div>
   <div class="settings-layout"><nav class="settings-nav" aria-label="Account settings">${navigation}</nav>
   <div class="settings-content">
   <section class="account-card" id="overview" aria-label="Overview">
    <div class="settings-identity">
     <img src="${esc(user.avatarUrl||defaultAvatar())}" alt="" width="62" height="62" referrerpolicy="no-referrer">
     <div><strong>${esc(user.displayName)}</strong><p>@${esc(user.username)}${user.isAdmin?' · ADMIN':user.isModerator?' · MOD':''}</p></div>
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
     <p><a href="/forums/#notifications?options=1">Manage email and notification settings</a> · <a href="/forums/#notifications">View all notifications</a></p>
     <h3>New follows</h3>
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
   </div></div>`;
  document.title='Settings | Dragon Ball OCG';
  showSetting();
  bindCardView();
  document.getElementById('logout').onclick=async()=>{try{await api('logout',{});user=null;window.dispatchEvent(new Event('dragon:auth-signed-out'));mode='login';chooseMethod();}catch(e){alert(e.message);}};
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
   const {notificationLink,bindNotificationLinks}=await import('/forum/notification-links.js?v=20270101-notifications');
   box.innerHTML=`<ul class="account-notification-list">${d.notifications.map(n=>`<li>${notificationLink(n,esc)}${n.readAt?'':'<span class="account-badge">New</span>'}</li>`).join('')}</ul><button id="mark-notifications" type="button">Mark all as read</button>`;
   bindNotificationLinks(box,id=>markRead({ids:[id]}),showError);
   box.querySelector('#mark-notifications').onclick=async()=>{
    try{await markRead({all:true});notifications();window.dispatchEvent(new Event('dragon:alerts'));}
    catch(error){showError(error);}
   };
  }catch(error){showError(error);}
 }
 async function load(){try{user=(await api('session')).user;if(user)await account();else await showAccess();}catch(e){root.innerHTML=`<section class="account-card"><h1>Account</h1><p role="alert">${esc(e.message)}</p><button id="retry-account" type="button">Try again</button></section>`;document.getElementById('retry-account').onclick=load;}}
 load();
})();

