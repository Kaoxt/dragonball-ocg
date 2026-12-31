import {notificationLink, bindNotificationLinks} from './notification-links.js?v=20261231-follow';
import {bindBrowserAlerts} from '../account/browser-alerts.js';

const {api,author,esc,date,submit}=window.DragonForum;
const icons={
  home:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
  next:'m9 6 6 6-6 6',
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

function preference(title,channel,content,iconName='bell'){
  return `<details>
    <summary><span><strong>${title}</strong><span class="notice-channel">${icon(iconName)}${channel}</span></span>${icon('next')}</summary>
    <div class="notice-options">${content}</div>
  </details>`;
}

const frequencies={immediate:'Every new post',daily:'Daily digest',weekly:'Weekly digest',none:'No notifications'};
async function settings(root,params,current){
  const prefs=await api({view:'followPreferences'});
  if(!current())return;
  page(root,`<section class="notice-panel">
    <h1 class="notice-title notice-bar">Settings</h1>
    ${preference('Followed Content','<span data-frequency></span>',`
      <form id="notice-follows">
        <label>Notifications for new follows<select name="frequency">
          ${Object.entries(frequencies).map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}
        </select></label>
        <label><input type="checkbox" name="publicly">Show my name in public follower lists</label>
        <div><button class="notice-action" type="submit">Save settings</button> <span data-status role="status" tabindex="-1"></span></div>
      </form>
      <p>Existing follows keep their own settings. <a href="#followed">Manage followed content</a></p>`)}
    ${preference('Messenger','Messages',`
      <p>Open a conversation to turn its notifications on or off.</p>
      <a href="#messages">Open messages</a> · <a href="#messages?filter=muted">Muted conversations</a>`,'mail')}
    ${preference('Mentions &amp; My Content','Notification List',`
      <p>You’ll see a notification when someone mentions you or quotes one of your posts.</p>
      <a href="#notifications">View notifications</a>`)}
    ${preference('Arena Reports','Notification List',`
      <p>Replies and updates to your Arena reports appear in your notification list.</p>
      <a href="/forums/#game-issues?reports=mine">View my Arena reports</a>`)}
  </section>
  <section class="notice-panel">
    <h2 class="notice-bar">Notification Types Available</h2>
    <div class="notice-type">${icon('bell')}<div><h3>Notification List</h3>
      <p>Open the bell in your account menu to see new activity on Dragon Ball OCG.</p></div>
    </div>
    <div class="notice-type">${icon('phone')}<div><h3>Browser Notifications</h3>
      <p>Get alerts for new notifications and messages while you browse Dragon Ball OCG.</p>
      <p data-browser-status role="status"></p></div>
      <button type="button" class="notice-action" data-browser-alerts hidden>${icon('bell')}<span>Enable browser notifications</span></button>
    </div>
    <div class="notice-type">${icon('mail')}<div><h3>Email</h3>
      <p>Dragon Ball OCG doesn’t send forum notifications by email.</p></div>
    </div>
  </section>`,'Options');
  const form=root.querySelector('#notice-follows');
  const {frequency,publicly}=form.elements;
  function update(saved){
    frequency.value=saved.frequency;
    publicly.checked=saved.publicly;
    root.querySelector('[data-frequency]').textContent=(saved.frequency==='none'?'':'Notification List · ')+frequencies[saved.frequency];
  }
  update(prefs);
  form.onsubmit=event=>{
    event.preventDefault();
    submit(form,async()=>{
      const data={action:'followPreferences',frequency:frequency.value,publicly:publicly.checked};
      frequency.disabled=publicly.disabled=true;
      try{
        const saved=await api({},data);
        if(!current())return;
        update(saved);
        form.querySelector('[data-status]').textContent='Settings saved.';
      }finally{frequency.disabled=publicly.disabled=false;}
    });
  };
  bindBrowserAlerts(root);
}

async function reports(root,params,current){
  const data=await api({view:'reports',...(params.get('before')?{before:params.get('before')}:{})});
  if(!current())return;
  const rows=data.reports.map(r=>`<li class="notice-report">
    <a data-report-read="${r.id}" href="/forums/topic/${r.topic_id}${r.reply_id?'?reply='+r.reply_id:''}"><strong>${esc(r.title)}</strong></a>
    <div class="notice-when">Reported by ${esc(r.reporter)} · ${timestamp(r.created_at)}${r.unread?'<span>New</span>':''}</div>
    ${r.message?`<p class="forum-report-reason">${esc(r.message)}</p>`:''}</li>`).join('');
  page(root,`<section class="notice-panel"><h1 class="notice-title notice-bar">Reported posts</h1>
    ${rows?`<ul>${rows}</ul>`:'<p class="notice-empty">No reported posts.</p>'}
    ${data.next?`<a class="notice-reports" href="#notifications?reports=1&amp;before=${data.next}">Older reports</a>`:''}</section>`,'Reported posts');
  root.querySelectorAll('[data-report-read]').forEach(a=>a.onclick=async event=>{
    event.preventDefault();
    try{
      await api({},{action:'reportRead',id:Number(a.dataset.reportRead)});
      if(current())location.href=a.href;
    }catch(error){if(current())errorMessage(error);}
  });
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
