import {notificationLink, bindNotificationLinks} from './notification-links.js?v=20270101-notifications';
import {bindBrowserAlerts} from '../account/browser-alerts.js';

const {api,author,esc,date,submit}=window.DragonForum;
const icons={
  home:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
  next:'m9 6 6 6-6 6',
  warning:'M12 3 1 21h22ZM12 9v5m0 3v.1',
  gear:'M10 2h4l.5 2.6 2.6 1.5 2.5-.9 2 3.5-2 1.7v3.2l2 1.7-2 3.5-2.5-.9-2.6 1.5L14 22h-4l-.5-2.6-2.6-1.5-2.5.9-2-3.5 2-1.7V10l-2-1.7 2-3.5 2.5.9 2.6-1.5ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z',
  bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  phone:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2ZM5 17h14m-7 2.5h.01',
  mail:'M2 5h20v14H2ZM2 6l10 7 10-7',
  forums:'M15.5 9a6.5 6.5 0 0 1-9.4 5.8L2 16l1.3-4.1A6.5 6.5 0 1 1 15.5 9ZM11 17a6 6 0 0 0 7.2 3l3.8 1-1.2-3.7A6 6 0 0 0 18 9',
  menu:'M4 5h16M4 12h16M4 19h16'
};
const icon=name=>`<svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const errorMessage=error=>{document.getElementById('forum-error').textContent=error.message;};

function page(root,content,section=''){
  document.title=(section||'Notifications')+' | Dragon Ball OCG';
  root.innerHTML=`<div id="notification-center">
    <nav class="notice-path" aria-label="Breadcrumb">
      <a href="/">${icon('home')}Home</a>${icon('next')}
      ${section?`<a href="#notifications">Notifications</a>${icon('next')}<span aria-current="page">${section}</span>`:'<span aria-current="page">Notifications</span>'}
    </nav>
    ${content}
    <nav class="notice-dock" aria-label="Community">
      <a href="/">${icon('home')}Home</a>
      <a href="/forums/">${icon('forums')}Forums</a>
      <a href="#notifications" ${section?'':'aria-current="page"'}>${icon('bell')}Notifications</a>
      <a href="#messages">${icon('mail')}Messages</a>
      <button type="button" data-menu>${icon('menu')}Menu</button>
    </nav>
  </div>`;
  root.querySelector('[data-menu]').onclick=event=>{
    event.stopPropagation();
    const toggle=document.getElementById('nav-toggle');
    window.scrollTo({top:0,behavior:'instant'});
    toggle.focus();
    toggle.click();
  };
  root.querySelector('.notice-dock').addEventListener('click',event=>{
    if(event.target.closest('a')&&!event.ctrlKey&&!event.metaKey)window.scrollTo({top:0,behavior:'instant'});
  });
  window.scrollTo({top:0,behavior:'instant'});
}

function timestamp(value){
  const time=new Date(value),today=new Date(),yesterday=new Date();
  yesterday.setDate(today.getDate()-1);
  const relative=time.toDateString()===today.toDateString()?'Today':time.toDateString()===yesterday.toDateString()?'Yesterday':'';
  const label=relative?relative+' at '+time.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):
    time.toLocaleDateString(undefined,{month:'long',day:'numeric',year:time.getFullYear()===today.getFullYear()?undefined:'numeric'});
  return `<time datetime="${esc(value)}" title="${date(value)}">${label}</time>`;
}

function notificationRow(n){
  return `<li class="notice-row">
    ${author(n.actor,{avatarOnly:true})}
    <div>${notificationLink(n,esc)}
      <div class="notice-when">${timestamp(n.createdAt)}${n.readAt?'':'<span>New</span>'}</div>
    </div>
  </li>`;
}

async function list(root,params,current){
  const data=await api({view:'notifications',...(params.get('cursor')?{cursor:params.get('cursor')}:{})});
  if(!current())return;
  const {notifications,unreadReports,hasMore,nextCursor}=data;
  const unread=data.unreadCount??(notifications.some(n=>!n.readAt)||unreadReports);
  page(root,`<section class="notice-panel">
    <div class="notice-heading"><h1 class="notice-title">Notifications</h1>
      <a class="notice-action" href="#notifications?options=1">${icon('gear')}Settings</a>
    </div>
    ${unreadReports===undefined?'':`<a class="notice-reports" href="#notifications?reports=1">Reported posts · ${unreadReports} unread</a>`}
    ${notifications.length?`<ul>${notifications.map(notificationRow).join('')}</ul>`:'<p class="notice-empty">No notifications yet.</p>'}
    ${unread||hasMore||params.has('cursor')?`<div class="notice-actions">
      ${unread?'<button class="notice-action" id="read-alerts">Mark all as read</button>':''}
      ${params.has('cursor')?'<a href="#notifications">Latest notifications</a>':''}
      ${hasMore?`<a href="#notifications?cursor=${encodeURIComponent(nextCursor)}">Older notifications</a>`:''}
    </div>`:''}
  </section>`);
  bindNotificationLinks(root,id=>api({},{action:'notificationsRead',ids:[id]}),error=>{if(current())errorMessage(error);});
  root.querySelector('#read-alerts')?.addEventListener('click',async event=>{
    const button=event.currentTarget;
    button.disabled=true;
    try{
      await api({},{action:'notificationsRead',all:true});
      window.dispatchEvent(new Event('dragon:alerts'));
      if(current())await list(root,params,current);
    }catch(error){if(current())errorMessage(error);}
    finally{button.disabled=false;}
  });
}

const frequencies={
  immediate:'A notification for each new post',
  daily:'One daily digest',
  weekly:'One weekly digest',
  none:'Do not send me notifications'
};

function preference(title,content){
  return `<details>
    <summary><span><strong>${title}</strong><span class="notice-channel"></span></span>${icon('next')}</summary>
    <div class="notice-options">
      <div class="notice-caption"><h2>${title}</h2><button type="button" class="site-close" aria-label="Close ${title}"></button></div>
      ${content}
    </div>
  </details>`;
}

function channels(key,title,description,link=''){
  return `<section class="notice-group" aria-label="${title}" data-kind="${key}">
    <h3>${title}</h3><p>${description}</p>
    ${key==='messenger'?'':'<label><input type="checkbox" name="list">Notification List</label>'}
    <div class="notice-email-choice">
      <label><input type="checkbox" name="email" disabled>Email</label>
      <button type="button" data-setup hidden>Verify email</button>
    </div>
    ${link}
    <p role="status"></p>
  </section>`;
}

function follows(){
  return preference('Followed Content',`
    <section class="notice-group">
      <h3>Automatically follow content</h3>
      <label><input type="checkbox" name="autoTopic">Automatically follow topics I start</label>
      <label><input type="checkbox" name="autoReply">Automatically follow topics I reply to</label>
      <label><input type="checkbox" name="publicly">Show my name in public follower lists</label>
      <p role="status"></p>
    </section>
    <section class="notice-group" role="radiogroup" aria-labelledby="notice-frequency">
      <h3 id="notice-frequency">How often to notify me about new follows</h3>
      ${Object.entries(frequencies).map(([value,label])=>`<label><input type="radio" name="frequency" value="${value}">${label}</label>`).join('')}
      <p>This won’t change settings for <a href="#followed">content you already follow</a>.</p>
      <p role="status"></p>
    </section>
    ${channels('following','Followed Content','Get updates when someone posts in a forum or topic you follow.')}
    <div class="notice-group">
      <label><input type="checkbox" name="once">Only send one email about followed content until I visit again</label>
      <p role="status"></p>
    </div>`);
}

function deliveryTypes(){
  return `<section class="notice-panel">
    <h2 class="notice-bar">Notification Types Available</h2>
    <div class="notice-types">
      <div class="notice-type">${icon('bell')}<div><h3>Notification List</h3>
        <p>Open the bell in your account menu to see new activity on Dragon Ball OCG.</p></div>
      </div>
      <div class="notice-type">${icon('phone')}<div><h3>Browser Notifications</h3>
        <p>Get alerts for new notifications and messages while you browse Dragon Ball OCG.</p>
        <p data-browser-status role="status"></p>
        <button type="button" class="notice-action" data-browser-alerts hidden>${icon('bell')}<span>Enable browser notifications</span></button></div>
      </div>
      <div class="notice-type">${icon('mail')}<div><h3>Email</h3>
        <p data-address></p>
        <button type="button" class="notice-action" data-stop hidden>Stop all email notifications ${icon('next')}</button>
        <p data-stop-status role="status" tabindex="-1"></p>
        <button type="button" data-change hidden>Change email</button>
        <form id="notice-email" hidden>
          <label>Email address<input type="email" name="address" autocomplete="email" maxlength="254" required></label>
          <label hidden>6-digit code<input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label>
          <button class="notice-action" type="submit">Send verification code</button>
          <button type="button" data-edit hidden>Use a different address or resend</button>
          <p data-status role="status" tabindex="-1"></p>
        </form></div>
      </div>
    </div>
    <dialog aria-labelledby="notice-stop-title">
      ${icon('warning')}<h3 id="notice-stop-title">Stop all email notifications?</h3>
      <div><button type="button" class="notice-action" data-confirm>OK</button>
      <button type="button" class="notice-action" autofocus>Cancel</button></div>
    </dialog>
  </section>`;
}

function updateSummary(details){
  const labels=[];
  if(details.querySelector('[name=list]:checked'))labels.push(`<span>${icon('bell')}Notification List</span>`);
  if(details.querySelector('[name=email]:checked'))labels.push(`<span>${icon('mail')}Email</span>`);
  details.querySelector('.notice-channel').innerHTML=labels.join('')||'Off';
}

async function settings(root,params,current){
  let prefs=await api({view:'notificationPreferences'});
  if(!current())return;
  page(root,`<section class="notice-panel" id="notice-settings">
    <h1 class="notice-title notice-bar">Settings</h1>
    ${preference('Achievements',channels('achievements','Achievements','Get a notification when you earn a new forum rank.'))}
    ${follows()}
    ${preference('Messenger',channels('messenger','Messenger','Get an email when you receive a personal message in a conversation you haven’t muted.',
      '<p><a href="#messages">Open messages</a> · <a href="#messages?filter=muted">Muted conversations</a></p>'))}
    ${preference('Mentions &amp; My Content',
      channels('mentions','Mentions &amp; My Content','Get a notification when someone mentions you or quotes one of your posts.')+
      channels('reactions','Reactions','Get a notification when someone reacts to one of your posts.'))}
    ${preference('Arena',channels('arena','Arena','Get updates about mentions in Lobby Chat and replies to Arena reports.',
      '<p><a href="/forums/#game-issues?reports=mine">View my Arena reports</a></p>'))}
  </section>${deliveryTypes()}`,'Options');

  const panel=root.querySelector('#notice-settings');
  const form=root.querySelector('#notice-email');
  const {address,code}=form.elements;
  const change=root.querySelector('[data-change]');
  const stop=root.querySelector('[data-stop]');
  const dialog=root.querySelector('#notification-center dialog');
  const stopStatus=root.querySelector('[data-stop-status]');
  let returnTo;
  function update(){
    for(const input of panel.querySelectorAll('input')){
      const kind=input.closest('[data-kind]')?.dataset.kind;
      if(input.type==='radio')input.checked=prefs.frequency===input.value;
      else input.checked=kind?prefs.channels[kind][input.name]:prefs[input.name];
      if(input.name==='email')input.disabled=!input.checked&&(!prefs.verified||!prefs.emailAvailable);
    }
    for(const details of panel.querySelectorAll('details'))updateSummary(details);
    for(const setup of panel.querySelectorAll('[data-setup]'))setup.hidden=prefs.verified||!prefs.emailAvailable;
    stop.hidden=!panel.querySelector('[name=email]:checked');
    change.hidden=!prefs.verified||!prefs.emailAvailable||!form.hidden;
    root.querySelector('[data-address]').textContent=!prefs.emailAvailable?'Email notifications are currently unavailable.':
      prefs.verified?'We’ll send selected notifications to '+prefs.address+'.':
      'Verify your address to choose which notifications to receive by email.';
  }

  // Save each change in order. An older response must not reset a checkbox
  // changed while its request was still in flight.
  let queue=Promise.resolve(),pending=0;
  function save(patch,status){
    pending++;
    status.textContent='Saving…';
    queue=queue.then(async()=>{
      if(!current()&&!prefs.memberId)return;
      try{
        prefs=await api({},{action:'notificationPreferences',expectedMemberId:prefs.memberId??undefined,...patch});
        if(!current())return;
        status.classList.remove('notice-error');
        status.textContent=patch.stopEmail?'Email notifications are off.':'Settings saved.';
        if(patch.stopEmail)status.focus();
        else if(patch.channels)stopStatus.textContent='';
      }catch(error){
        if(!current())return;
        status.classList.add('notice-error');
        status.textContent=error.message;
      }finally{
        if(!--pending&&current())update();
      }
    });
  }
  panel.onchange=event=>{
    const input=event.target,group=input.closest('.notice-group'),kind=group.dataset.kind;
    updateSummary(input.closest('details'));
    save(kind?{channels:{[kind]:{[input.name]:input.checked}}}:
      {[input.name]:input.type==='radio'?input.value:input.checked},group.querySelector('[role=status]'));
  };
  for(const close of panel.querySelectorAll('.notice-caption button'))close.onclick=()=>{
    const details=close.closest('details');
    details.open=false;
    details.querySelector('summary').focus();
  };
  stop.onclick=()=>dialog.showModal();
  dialog.querySelector('[autofocus]').onclick=()=>dialog.close();
  dialog.querySelector('[data-confirm]').onclick=()=>{
    dialog.close();
    save({stopEmail:true},stopStatus);
  };

  function verify(pendingAddress){
    form.hidden=false;
    change.hidden=true;
    address.disabled=!!pendingAddress;
    code.disabled=!pendingAddress;
    for(const input of [address,code])input.parentNode.hidden=input.disabled;
    code.value='';
    form.querySelector('[data-edit]').hidden=!pendingAddress;
    form.querySelector('[type=submit]').textContent=pendingAddress?'Verify email':'Send verification code';
    form.querySelector('[data-status]').textContent=pendingAddress?'Enter the code sent to '+pendingAddress+'.':'';
  }
  address.value=prefs.pendingAddress||prefs.address||'';
  if(prefs.emailAvailable&&(!prefs.verified||prefs.pendingAddress))verify(prefs.pendingAddress);
  change.onclick=form.querySelector('[data-edit]').onclick=()=>{
    verify();
    address.focus();
  };
  for(const setup of panel.querySelectorAll('[data-setup]'))setup.onclick=()=>{
    returnTo=setup.closest('.notice-group').querySelector('[name=email]');
    (code.disabled?address:code).focus();
  };
  form.onsubmit=event=>{
    event.preventDefault();
    submit(form,async()=>{
      await queue;
      if(!current())return;
      const sending=code.disabled;
      const result=await api({},{action:'notificationEmail',expectedMemberId:prefs.memberId??undefined,...(sending?{address:address.value.trim()}:{code:code.value})});
      if(!current())return;
      if(sending){
        verify(result.address);
        code.focus();
      }else{
        prefs=result;
        form.hidden=true;
        address.value=prefs.address;
        code.value='';
        update();
        stopStatus.textContent='Email verified. Choose the notifications you’d like to receive.';
        (returnTo||stopStatus).focus();
        returnTo=null;
      }
    });
  };
  update();
  bindBrowserAlerts(root);
}

async function reports(root,params,current){
  const {reportList,bindReportLinks}=await import('./post-reports.js?v=20261231-admin-reports');
  if(!current())return;
  const panel=await reportList(params);
  if(!current())return;
  document.title='Reported posts | Dragon Ball OCG';
  root.innerHTML=`<div id="post-report-view">
    <div class="forum-navigation-row"><nav class="forum-breadcrumbs" aria-label="Forum breadcrumb">
      <a href="/forums/">Home</a><span aria-hidden="true">&gt;</span>
      <a href="#notifications">Notifications</a><span aria-hidden="true">&gt;</span>
      <span aria-current="page">Reported posts</span>
    </nav></div>
    ${panel}
  </div>`;
  bindReportLinks(root,current);
  window.scrollTo({top:0,behavior:'instant'});
}

export async function renderNotifications(root,params,current){
  const render=params.has('reports')?reports:params.has('options')?settings:list;
  try{
    await render(root,params,current);
  }catch(error){
    if(error.status!==401)throw error;
    if(current())page(root,`<section class="notice-panel">
      <div class="notice-heading"><h1 class="notice-title">Notifications</h1></div>
      <p class="notice-empty"><a class="notice-action" href="/account/">Log in to view notifications</a></p>
    </section>`);
  }
}
