const {api,esc,date,submit,memberLabel}=window.DragonForum;
const {renderMessage:rich,plainMentions}=window.DragonForumFormat;
const standardFolders={inbox:'Inbox',new:'New',drafts:'Drafts',all:'All messages'};
const listLink=(folder,page=1,options={},member)=>{
  const query=new URLSearchParams();
  if(member)query.set('member',member);
  if(folder!=='inbox')query.set('folder',folder);
  if(page>1)query.set('page',page);
  if(options.sort&&options.sort!=='recent')query.set('sort',options.sort);
  if(options.filter&&options.filter!=='all')query.set('filter',options.filter);
  if(options.scope&&options.scope!==defaultScope)query.set('scope',options.scope);
  if(options.q)query.set('q',options.q);
  return '#messages'+(query.size?'?'+query:'');
};
const threadLink=(id,folder='inbox',page=1,options)=>listLink(folder,page,options,id);
const profile=id=>'#member/'+encodeURIComponent(id);
const avatar=m=>window.DragonIssueMedia.avatar(m.author,m.avatar_url,m.avatar_color);
const paths={
  addFolder:'M3 6h6l2 2h10v12H3ZM12 11v6m-3-3h6',
  inbox:'M3 14 6 5h12l3 9v5H3ZM3 14h5l2 2h4l2-2h5',
  compose:'M11 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M18 3l3 3-10 10-4 1 1-4Z',
  attach:'M21 10 11 20a6 6 0 1 1-8-9l9-9a4 4 0 0 1 6 6l-9 9a2 2 0 1 1-3-3l9-9',
  down:'m6 9 6 6 6-6', back:'m15 6-6 6 6 6',
  person:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2Z',
  folder:'M3 5h6l2 2h10v13H3Z', trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  bell:'M10 21h4M5 13V9a7 7 0 0 1 14 0v4l2 4H3Z',
  mute:'M3 3l18 18M9 3a7 7 0 0 1 10 6v4M5 8v5l-2 4h14M10 21h4',
  chat:'M21 11.5a8.5 8.5 0 0 1-9 8.5 10 10 0 0 1-4.5-1L3 20.5l1.4-4.3A8 8 0 0 1 3 11.5a9 9 0 0 1 18 0Z',
  settings:'M10 2h4l.5 2.5 2 .9L19 4l2 3.5-2 1.8.4 2.5L22 13l-1 4-2.8-.1-1.8 1.6.1 2.5-4 1-1.2-2.4-2.4-.4L7 21l-3-3 1.3-2.2-.9-2L2 13V9l2.7-.5L6 6.7 5.5 4 9 2.6 10 2ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  sliders:'M3 6h9m4 0h5M3 12h3m4 0h11M3 18h11m4 0h3M16 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM10 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM18 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  check:'m4 12 5 5L20 6',
  read:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM7.5 12l3 3 6-6',
  close:'M6 6l12 12M18 6 6 18'
};
const icon=name=>`<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
function time(value,inline=false){
  const minutes=Math.floor((Date.now()-Date.parse(value))/60000);
  const label=minutes<1?(inline?'just now':'Just now'):minutes<60?minutes+' min ago':minutes<1440?Math.floor(minutes/60)+' hr ago':date(value);
  return `<time datetime="${esc(value)}" title="${esc(date(value))}">${esc(label)}</time>`;
}

const sorts={recent:'Recently Updated',start:'Start Time',replies:'Replies',oldest:'Oldest',member:'Member'};
const filters={all:'All Conversations',started:'Conversations I Started',others:'Conversations Others Started',
  read:'Read',unread:'Unread',muted:'Muted'};
const searchFields={body:'Messages',title:'Title',recipient:'Recipient name',sender:'Sender name'};
const defaultScope='body,title';
const legacyScopes={all:Object.keys(searchFields),messages:['body','title'],members:['recipient','sender']};
const fieldsFor=scope=>Object.hasOwn(legacyScopes,scope)?legacyScopes[scope]:scope.split(',');
const loader=label=>`<div class="page-loader" role="status" aria-label="${label}"></div>`;

function imageStorage({imageUsage}){
  if(!imageUsage?.limit)return '';
  const {used,limit}=imageUsage;
  return `<div class="pm-storage">
    <progress aria-label="Messenger image storage" max="${esc(limit)}" value="${esc(used)}"></progress>
    <span>Used ${Math.floor(100*used/limit)}% of message image storage · ${esc(used)} of ${esc(limit)}</span>
  </div>`;
}

function bindSearchFields(root,scope){
  const toggle=root.querySelector('[data-scope]'),menu=root.querySelector('#pm-search-fields');
  const fields=fieldsFor(scope);
  menu.innerHTML='<h3>Search in…</h3>'+Object.entries(searchFields).map(([key,label])=>
    `<label><input type="checkbox" value="${key}" ${fields.includes(key)?'checked':''}>${label}</label>`
  ).join('');
  const selected=()=>[...menu.querySelectorAll('input:checked')];
  function update(){
    const checked=selected();
    // At least one searchable field must remain selected.
    for(const input of menu.querySelectorAll('input'))input.disabled=input.checked&&checked.length===1;
    toggle.title='Search in '+checked.map(input=>searchFields[input.value]).join(', ');
    toggle.classList.toggle('pm-custom-search',value()!==defaultScope);
  }
  function value(){
    return selected().map(input=>input.value).join(',');
  }
  menu.onchange=update;
  toggle.onclick=()=>openMenu(menu,toggle);
  update();
  return value;
}

function activityTime(value){
  const minutes=Math.floor((Date.now()-Date.parse(value))/60000);
  const [size,unit]=[[525600,'yr'],[43200,'mo'],[10080,'wk'],[1440,'d'],[60,'hr'],[1,'min']].find(([size])=>minutes>=size)||[];
  return `<time datetime="${esc(value)}" title="${esc(date(value))}">${size?Math.floor(minutes/size)+' '+unit:'Now'}</time>`;
}

// Conversations are one per member. Older threads may lack a subject.
// Skip quoted material when previewing the latest reply.
function excerpt(value){
  const text=plainMentions(value).trim();
  return (text.replace(/^>.*$/gm,'').trim()||text).replace(/\[([^\]\n]+)\]\(https?:\/\/[^\s)]+\)/gi,'$1')
    .replace(/(\*\*|\+\+|\*|`)([^\n]+?)\1/g,'$2');
}

function choiceButton(key,label,option){
  return `<button type="button" class="pm-pick" data-${key} aria-label="${label}" aria-description="${option}"
    aria-haspopup="dialog" aria-controls="pm-choices" aria-expanded="false">${label}${icon('down')}</button>`;
}

function bindChoices(root,options,navigate){
  const menu=root.querySelector('#pm-choices');
  for(const [key,values] of [['sort',sorts],['filter',filters]]){
    const toggle=root.querySelector('[data-'+key+']');
    toggle.onclick=()=>{
      menu.setAttribute('aria-label',toggle.getAttribute('aria-label'));
      menu.innerHTML=Object.entries(values).map(([value,label])=>{
        const checked=options[key]===value;
        const divider=(key==='filter'&&value==='started')||(key==='sort'&&value==='oldest');
        return `${divider?'<hr>':''}<button type="button" value="${value}" aria-pressed="${checked}">
          ${checked?icon('check'):'<span aria-hidden="true"></span>'}${label}</button>`;
      }).join('');
      const buttons=[...menu.querySelectorAll('button')];
      for(const button of buttons)button.onclick=()=>{
        menu.close();
        if(button.value!==options[key])navigate({[key]:button.value});
      };
      menu.onkeydown=e=>{
        const index=buttons.indexOf(document.activeElement);
        const next={Home:0,End:buttons.length-1,ArrowDown:index+1,ArrowUp:index-1};
        if(!Object.hasOwn(next,e.key))return;
        e.preventDefault();
        buttons[(next[e.key]+buttons.length)%buttons.length].focus();
      };
      openMenu(menu,toggle);
      menu.querySelector('[aria-pressed=true]')?.focus();
    };
  }
}
function inbox(data,folder,page,options,member){
  const {sort,filter,scope,q}=options;
  const disabled=!data.conversations.length;
  const entries=data.conversations.map(c=>{
    const opening=excerpt(c.first_body).split('\n')[0],body=c.body?excerpt(c.body):'Shared an image';
    const replies=c.reply_count??0;
    const title=c.subject||(opening&&replies?opening:'Conversation with '+c.author);
    const match=q&&fieldsFor(scope).includes('body')?body.toLowerCase().indexOf(q.toLowerCase()):-1;
    const start=Math.max(0,match-36);
    const preview=(start?'…':'')+body.slice(start,start+250);
    const active=member===c.member_id;
    return `<div class="pm-row${c.unread?' pm-unread':''}${active?' pm-current':''}">
      <a class="pm-entry" ${active?'aria-current="page"':''} href="${esc(threadLink(c.member_id,folder,page,options))}">
        ${avatar(c)}
        <span class="pm-summary">
          <strong>${esc(title)}</strong>
          <span class="pm-preview">${esc(preview)}</span>
          <span class="pm-activity">
            ${activityTime(c.created_at)} · <span>You and ${esc(c.author)}</span>
            ${c.muted?`<span class="pm-muted" title="Notifications off" aria-label="Notifications off" role="img">${icon('mute')}</span>`:''}
            ${c.unread?`<b>${c.unread} new</b>`:''}
            <span class="pm-replies" role="img" aria-label="${replies} ${replies===1?'reply':'replies'}">${icon('chat')}${replies}</span>
          </span>
        </span>
      </a>
      <label class="pm-check"><input type="checkbox" aria-label="Select conversation with ${esc(c.author)}"></label>
    </div>`;
  }).join('');
  return `<section class="pm-list" aria-label="Conversations">
    <div class="pm-toolbar">
      ${choiceButton('sort','Sort by',sorts[sort])}
      ${choiceButton('filter','Filter by',filters[filter])}
      <button class="pm-settings" aria-label="Message list options" title="Message list options" aria-haspopup="dialog" aria-controls="pm-list-options" aria-expanded="false">
        ${icon('settings')}${icon('down')}<span></span>
      </button>
      <div class="pm-select">
        <label class="pm-check"><input type="checkbox" aria-label="Select all conversations on this page" ${disabled?'disabled':''}></label>
        <button type="button" class="pm-pick" data-select aria-label="Select conversations" aria-expanded="false" aria-haspopup="dialog" aria-controls="pm-select-rows">${icon('down')}</button>
      </div>
    </div>
    <form role="search" class="pm-search">
      <button aria-label="Search">${icon('search')}</button>
      <input type="search" maxlength="120" enterkeyhint="search" autocomplete="off" aria-label="Search messages in this folder" placeholder="Search messages in this folder…" value="${esc(q)}">
      <button type="button" data-scope aria-label="Search in" aria-haspopup="dialog" aria-expanded="false" aria-controls="pm-search-fields">${icon('sliders')}</button>
    </form>
    <div class="pm-notice" role="status"></div>
    ${entries||(q||filter!=='all'?`<p class="pm-empty">No matching conversations. <a href="${listLink(folder)}">Clear filters</a></p>`:
      '<p class="pm-empty">No messages in this folder.</p>')}
    ${page>1||data.hasMore?`<div class="pm-pages">
      ${page>1?`<a href="${esc(listLink(folder,page-1,options))}">Previous</a>`:''}
      ${data.hasMore?`<a href="${esc(listLink(folder,page+1,options))}">Next</a>`:''}
    </div>`:''}
    ${imageStorage(data)}
  </section>`;
}

function folderMenu(dialog,folders,folder,summary,filtered,apply){
  const label=folders[folder];
  const {count,unread,through,snapshot}=summary||{};
  dialog.innerHTML=`<div class="pm-heading"><h3 id="pm-folder-title">With '${esc(label)}'</h3>
    <button type="button" data-close aria-label="Close">${icon('close')}</button></div>
    <form>
      ${!summary?'<p class="pm-scope">Reload your messages to use folder actions.</p>':
        filtered&&count?'<p class="pm-scope">These actions include conversations outside the current results.</p>':''}
      <button type="button" data-read ${unread?'':'disabled'}>${icon('read')}Mark all read</button>
      <hr>
      <button type="button" data-empty ${count?'':'disabled'}>${icon('trash')}Empty</button>
      <p data-status role="alert" tabindex="-1"></p>
    </form>`;
  const form=dialog.querySelector('form');
  const handle=dialog.querySelector('.pm-heading button');
  handle.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||!matchMedia('(max-width:700px)').matches)return;
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove=move=>{
      if(handle.hasPointerCapture(move.pointerId))
        dialog.style.translate='0 '+Math.max(0,move.clientY-e.clientY)+'px';
    };
    handle.onlostpointercapture=()=>{
      dialog.style.translate='';
      handle.onpointermove=null;
    };
  };
  const run=operation=>apply(form,{action:'messageFolder',folder,operation,through,count,snapshot},
    operation==='read'?'All messages marked as read.':label+' emptied.');
  form.querySelector('[data-read]').onclick=()=>run('read');
  form.querySelector('[data-empty]').onclick=()=>{
    const scope=folder==='all'?'across all folders':'in '+label;
    dialog.querySelector('h3').textContent='Empty '+label+'?';
    form.innerHTML=`<p>Remove ${count===1?'the conversation':'all '+count+' conversations'} ${esc(scope)} from your account?
      Other members keep their copies. This can’t be undone.</p>
      <div class="pm-confirm"><button type="button" data-close>Cancel</button>
      <button type="button" class="pm-delete">Empty ${esc(label)}</button></div>
      <p data-status role="alert" tabindex="-1"></p>`;
    form.querySelector('[data-close]').focus();
    form.querySelector('.pm-delete').onclick=()=>run('empty');
  };
}

function bindInbox(root,data,folders,folder,options,current,refresh,refine){
  const search=root.querySelector('.pm-search'),input=search.querySelector('input');
  const searchScope=bindSearchFields(root,options.scope);
  const navigate=change=>{
    const next={scope:searchScope(),q:input.value.trim(),page:1,...change};
    if(refine)refine(next);
    else location.hash=listLink(folder,1,{...options,...next});
  };
  if(refine){
    for(const a of root.querySelectorAll('.pm-list :is(.pm-pages,.pm-empty) a')){
      a.onclick=e=>{
        if(e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        e.preventDefault();
        const page=new URLSearchParams(a.hash.split('?')[1]).get('page');
        refine(a.closest('.pm-empty')?{page:1,sort:'recent',filter:'all',scope:defaultScope,q:''}:{page:Number(page)||1});
      };
    }
  }
  search.onsubmit=e=>{e.preventDefault();navigate();};
  input.oninput=e=>{if(!input.value&&options.q&&!e.inputType)navigate();};
  bindChoices(root,options,navigate);

  const rows=data.conversations,checks=[...root.querySelectorAll('.pm-row input')];
  const all=root.querySelector('.pm-select input'),picker=root.querySelector('[data-select]');
  const rowMenu=root.querySelector('#pm-select-rows');
  const toggle=root.querySelector('.pm-settings'),dialog=root.querySelector('#pm-list-options');
  const selected=()=>rows.filter((_,i)=>checks[i].checked);
  function update(){
    const count=selected().length;
    all.indeterminate=count>0&&count<rows.length;
    all.checked=count>0&&count===rows.length;
    toggle.querySelector('span').textContent=count||'';
    toggle.title=count?count+' selected':'Message list options';
  }
  function select(which){
    checks.forEach((box,i)=>{box.checked=which==='all'||(which==='unread'&&rows[i].unread>0)||(which==='read'&&!rows[i].unread);});
    update();
  }
  picker.onclick=()=>{
    rowMenu.innerHTML='<h3>Select rows</h3>'+Object.entries({all:'All',none:'None',unread:'Unread',read:'Read'})
      .map(([key,label])=>`<button type="button" value="${key}">${label}</button>`).join('');
    for(const button of rowMenu.querySelectorAll('button'))button.onclick=()=>{
      select(button.value);
      rowMenu.close();
    };
    openMenu(rowMenu,picker);
  };
  all.onchange=()=>select(all.checked?'all':'none');
  for(const box of checks)box.onchange=update;
  update();
  const apply=(form,change,notice)=>submit(form,async()=>{
    await api({},{...change,expectedMemberId:data.myMemberId});
    window.dispatchEvent(new Event('dragon:alerts'));
    if(!current())return;
    dialog.close();
    if(!await refresh(change))return;
    root.querySelector('.pm-notice').textContent=notice;
    root.querySelector('.pm-settings').focus({preventScroll:true});
  });
  dialog.oncancel=e=>{if(dialog.querySelector('form[data-busy]'))e.preventDefault();};
  toggle.onclick=()=>{
    const picked=selected();
    dialog.classList.toggle('pm-folder-menu',!picked.length);
    if(!picked.length){
      dialog.setAttribute('aria-labelledby','pm-folder-title');
      folderMenu(dialog,folders,folder,data.folderSummary,options.q||options.filter!=='all',apply);
    }else{
      dialog.removeAttribute('aria-labelledby');
      selectionMenu(picked);
    }
    openMenu(dialog,toggle);
  };
  function selectionMenu(picked){
    dialog.innerHTML=`<div class="pm-heading"><h3>${picked.length} selected</h3>
      <button type="button" data-close aria-label="Close">${icon('close')}</button></div>
      <form>
          ${picked.some(c=>c.unread)?`<button type="button" data-op="read">${icon('check')}Mark as read</button>`:''}
          ${picked.some(c=>!c.muted)?`<button type="button" data-op="mute">${icon('mute')}Turn notifications off</button>`:''}
          ${picked.some(c=>c.muted)?`<button type="button" data-op="unmute">${icon('bell')}Turn notifications on</button>`:''}
          <hr>
          ${Object.entries(folders).filter(([key])=>key!=='all'&&picked.some(c=>c.folder!==key)).map(([key,label])=>
            `<button type="button" data-op="move" data-folder="${esc(key)}">${icon('folder')}Move to ${esc(label)}</button>`).join('')}
          <hr><button type="button" data-pick="none">${icon('close')}Clear selection</button>
        <p data-status role="alert" tabindex="-1"></p>
      </form>`;
    const form=dialog.querySelector('form');
    form.onclick=e=>{
      const button=e.target.closest('button');
      if(!button)return;
      const {op,pick,folder}=button.dataset;
      if(pick){select(pick);dialog.close();return;}
      const conversations=picked.map(c=>({member:c.member_id,through:c.id}));
      apply(form,{action:'messageBulk',operation:op,conversations,folder},
        op==='move'?'Moved to '+folders[folder]+'.':
        op==='read'?'Marked as read.':'Notifications turned '+(op==='mute'?'off.':'on.'));
    };
  }
}

const attachmentControls=`<input type="file" hidden multiple accept="image/jpeg,image/png,image/webp" aria-label="Attach private images">
  <div class="pm-images"></div>
  <button type="button" class="pm-attach" title="Up to 4 JPG, PNG or WebP images, 15 MB each">
    ${icon('attach')}<span>Drag files here to attach, or <u>choose files…</u>
      <small>Up to 4 images · 15 MB each</small></span>${icon('folder')}
  </button>`;

function conversation(data,back){
  return `<section class="pm-overview">
    <div class="pm-tools">
      <a class="pm-action pm-back" href="${back}">${icon('back')}Message List</a>
      <button type="button" class="pm-action pm-options" aria-haspopup="dialog" aria-expanded="false" ${data.latestId?'':'disabled'}>Options ${icon('down')}</button>
    </div>
    <h2 class="pm-subject"></h2>
    <div class="pm-count">${icon('person')}2 members in this conversation (including you)</div>
    <div class="pm-members"></div>
    <div class="pm-feedback" role="status"></div>
  </section>
  <div id="message-thread" aria-label="Private messages" role="log" aria-live="polite"></div>
  ${data.messengerDisabled?'<p class="pm-empty">Enable your messenger to reply.</p>':
    data.member.banned||data.member.messengerDisabled?'<p class="pm-empty">This member cannot receive messages.</p>':`
  <form id="reply-form" data-private-message class="issue-form forum-reply-form" aria-label="Private reply">
    <div class="forum-reply-avatar" aria-hidden="true">${avatar(data.me)}</div>
    <div class="forum-reply-field pm-writing">
      <div class="forum-quoted-posts forum-rich"></div>
      <textarea name="body" aria-label="Reply to this conversation" placeholder="Reply to this conversation…" minlength="1" maxlength="5000" rows="5" required></textarea>
      ${attachmentControls}
    </div>
    <div class="forum-multiquote-tray" hidden><button type="button" data-insert-quotes>Quote selected messages</button><button type="button" data-clear-quotes aria-label="Clear quote selection">×</button></div>
    <p data-status class="issue-error" role="status" tabindex="-1"></p>
    <div class="forum-reply-actions"><button type="submit" class="forum-reply-submit" disabled>Submit Reply</button></div>
  </form>`}`;
}

function bindRecipient(form,myId,current){
  const input=form.elements.recipient,chip=form.querySelector('.pm-chip');
  const results=form.querySelector('#member-results'),notice=form.querySelector('.pm-lookup-status');
  let selected=null,members=[],active=-1,version=0,timer;
  function clear(){
    version++;
    clearTimeout(timer);
    active=-1;
    members=[];
    results.hidden=true;
    results.replaceChildren();
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    notice.textContent='';
  }
  function highlight(index){
    active=index;
    [...results.children].forEach((option,i)=>option.setAttribute('aria-selected',String(i===active)));
    const row=results.children[index];
    input.setAttribute('aria-activedescendant',row.id);
    row.scrollIntoView({block:'nearest'});
  }
  function choose(person){
    clear();
    selected=person;
    input.value='';
    input.hidden=input.disabled=!!selected;
    chip.hidden=!selected;
    chip.innerHTML=selected?'<span>'+esc(person.author)+'</span>'+icon('close'):'';
    chip.setAttribute('aria-label',selected?'Remove '+person.author:'Remove recipient');
    (selected?form.elements.subject:input).focus();
  }
  function lookup(){
    clear();
    const q=input.value.trim(),request=version;
    input.setCustomValidity(q?'Select a member from the list.':'');
    if(!q)return;
    timer=setTimeout(async()=>{
      if(!current()||request!==version)return;
      notice.textContent='Searching…';
      try{
        const data=await api({view:'messageMembers',q});
        if(!current()||request!==version)return;
        members=data.members.filter(m=>m.member_id!==myId&&!m.banned&&!m.blocked);
        notice.textContent=members.length?'':'No members found.';
        results.innerHTML=members.map((m,i)=>`<div role="option" id="pm-match-${i}" aria-selected="false">
          ${avatar(m)}<span><strong>${esc(m.author)}</strong>${m.member_group?'<small>'+memberLabel(m.member_group)+'</small>':''}</span></div>`).join('');
        results.hidden=!members.length;
        input.setAttribute('aria-expanded',String(!!members.length));
      }catch(error){
        if(current()&&request===version)notice.textContent=error.message;
      }
    },150);
  }
  input.oninput=lookup;
  input.onfocus=lookup;
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'&&(members.length||notice.textContent)){
      e.preventDefault();clear();return;
    }
    if(e.key==='Enter'){
      e.preventDefault();
      if(members.length)choose(members[Math.max(0,active)]);
      else input.reportValidity();
      return;
    }
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
    e.preventDefault();
    if(!members.length){lookup();return;}
    const step=e.key==='ArrowDown'?1:-1;
    highlight(active<0?(step===1?0:members.length-1):(active+step+members.length)%members.length);
  };
  results.onmousedown=e=>e.preventDefault();
  results.onclick=e=>{
    const option=e.target.closest('[role=option]');
    if(option)choose(members[[...results.children].indexOf(option)]);
  };
  form.addEventListener('focusin',e=>{if(e.target!==input)clear();});
  form.onpointerdown=e=>{if(e.target!==input&&!results.contains(e.target))clear();};
  chip.onclick=()=>choose(null);
  return ()=>selected?.member_id;
}

const privateImageId=id=>typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id);
function attachments(ids){
  const links=(ids||[]).filter(privateImageId).map((id,i)=>{
    const url='/api/forum/message-images/'+id;
    return `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="Attached image ${i+1}" loading="lazy"></a>`;
  });
  return links.length?'<div class="pm-images">'+links.join('')+'</div>':'';
}

// Keep drafts local. A failed Send may reuse only this draft's own private uploads.
function privateImages(form,myId,current,validate){
  const picker=form.querySelector('[type=file]'),drop=form.querySelector('.pm-attach');
  const previews=form.querySelector('.pm-images'),status=form.querySelector('[data-status]');
  const images=[];
  let processing=false;
  function update(){
    drop.disabled=processing||!!form.dataset.busy;
    validate();
  }
  async function add(files){
    if(processing||form.dataset.busy||!files.length)return;
    if(images.length+files.length>4){status.textContent='Attach up to four images.';return;}
    processing=true;
    update();
    status.textContent='Preparing images…';
    try{
      for(const file of files){
        const src=await window.DragonIssueMedia.compress(file);
        if(!current())return;
        const image={src};
        images.push(image);
        const tile=document.createElement('button'),preview=document.createElement('img');
        tile.type='button';tile.setAttribute('aria-label','Remove '+file.name);
        preview.src=src;preview.alt='';
        tile.innerHTML=icon('close');tile.prepend(preview);
        tile.onclick=()=>{images.splice(images.indexOf(image),1);tile.remove();status.textContent='';update();};
        previews.append(tile);
      }
      status.textContent='';
    }catch(error){status.textContent=error.message;}
    finally{processing=false;update();}
  }
  form.addEventListener('reset',()=>{
    images.length=0;
    previews.replaceChildren();
    status.textContent='';
    update();
  });
  drop.onclick=()=>picker.click();
  picker.onchange=()=>{add([...picker.files]);picker.value='';};
  form.ondragover=e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();
    drop.classList.add('is-dragging');
  };
  form.ondragleave=e=>{if(!form.contains(e.relatedTarget))drop.classList.remove('is-dragging');};
  form.ondrop=e=>{
    e.preventDefault();
    drop.classList.remove('is-dragging');
    add([...e.dataTransfer.files]);
  };
  async function upload(){
    if(processing)throw new Error('Please wait for the images to finish processing.');
    for(const image of images){
      if(!current())break;
      if(image.id)continue;
      status.textContent='Uploading images…';
      const response=await fetch('/api/forum/message-images',{
        method:'POST',credentials:'same-origin',signal:AbortSignal.timeout(60000),
        headers:{'Content-Type':'image/jpeg','X-Forum-Member':myId},
        body:Uint8Array.from(atob(image.src.split(',')[1]),c=>c.charCodeAt(0))
      });
      const data=await response.json();
      if(!response.ok||!privateImageId(data.id))throw new Error(data.error||'Unable to attach this image.');
      image.id=data.id;
    }
    return images.map(image=>image.id);
  }
  return {upload,get pending(){return processing;},get count(){return images.length;}};
}

function bindCompose(root,myId,current,openEditor,sent){
  const dialog=root.querySelector('#pm-compose');
  dialog.oncancel=e=>{if(dialog.querySelector('form[data-busy]'))e.preventDefault();};
  dialog.onclose=()=>dialog.querySelector('form')?.remove();
  root.querySelector('.pm-top .pm-compose').onclick=()=>{
    const form=document.createElement('form');
    form.setAttribute('data-private-message','');
    const label=(id,name)=>`<label for="${id}">${name}<span class="pm-required" aria-hidden="true">Required</span></label>`;
    form.innerHTML=`<div class="pm-field">
      ${label('pm-to','To')}
      <div class="pm-recipient">
        <input id="pm-to" type="text" name="recipient" role="combobox" aria-autocomplete="list" aria-controls="member-results"
          aria-expanded="false" maxlength="80" required autocomplete="off" placeholder="Type a member’s name">
        <button type="button" class="pm-chip" hidden></button>
        <div id="member-results" role="listbox" aria-label="Matching members" hidden></div>
      </div>
      <div class="pm-lookup-status" role="status"></div>
    </div>
    <div class="pm-field">
      ${label('pm-subject','Subject')}
      <input id="pm-subject" name="subject" required maxlength="160" autocomplete="off">
    </div>
    <div class="pm-field">
      ${label('pm-body','Message')}
      <div class="pm-writing">
        <textarea id="pm-body" name="body" required maxlength="5000" rows="5"></textarea>
        ${attachmentControls}
      </div>
      <p data-status role="status" tabindex="-1"></p>
    </div>
    <div class="pm-send"><button type="submit" class="pm-action pm-compose">Send</button></div>`;
    const active=()=>current()&&form.isConnected&&dialog.open;
    const recipient=bindRecipient(form,myId,active);
    const {body,subject}=form.elements;
    const images=privateImages(form,myId,active,()=>{
      body.required=!images.count;
      form.querySelector('[type=submit]').disabled=images.pending||!!form.dataset.busy;
    });
    form.onsubmit=async e=>{
      e.preventDefault();
      const member=recipient();
      if(!member||!active())return;
      await submit(form,async()=>{
        if(!subject.value.trim()||(!body.value.trim()&&!images.count))throw new Error('Enter a subject and add text or an image.');
        body.readOnly=subject.readOnly=true;
        try{
          const attachments=await images.upload();
          if(!active())return;
          await api({},{action:'messageSend',member,expectedMemberId:myId,subject:subject.value.trim(),body:body.value.trim(),attachments});
        }finally{body.readOnly=subject.readOnly=false;}
        if(!active())return;
        dialog.close();
        sent(member);
      });
    };
    // Leave the keyboard closed on touch screens until a field is tapped.
    form.elements.recipient.autofocus=!matchMedia('(pointer:coarse)').matches;
    dialog.append(form);
    const writing=form.querySelector('.pm-writing');
    writing.insertAdjacentHTML('beforeend',loader('Loading message editor'));
    writing.setAttribute('aria-busy','true');
    dialog.showModal();
    Promise.resolve(openEditor(form)).finally(()=>{
      writing.removeAttribute('aria-busy');
      writing.querySelector('.page-loader')?.remove();
    });
  };
}

// The folder and list pickers use the same menus on phones and desktops. The action
// menus keep their bottom sheets on small screens.
function openMenu(dialog,toggle){
  toggle.setAttribute('aria-expanded','true');
  const anchored=!dialog.classList.contains('pm-actions')||matchMedia('(min-width:701px)').matches;
  dialog.classList.toggle('pm-popover',anchored);
  dialog.showModal();
  function position(){
    if(!dialog.isConnected){observer.disconnect();return;}
    if(!dialog.open||!anchored)return;
    if(!toggle.getClientRects().length){dialog.close();return;}
    const anchor=toggle.getBoundingClientRect(),box=dialog.getBoundingClientRect();
    const left=anchor.left+(anchor.width-box.width)/2;
    const above=anchor.top-box.height-5;
    const below=anchor.bottom+5;
    const top=below+box.height>innerHeight-10&&above>=10?above:below;
    dialog.style.setProperty('--menu-left',Math.max(10,Math.min(left,innerWidth-box.width-10))+'px');
    dialog.style.setProperty('--menu-top',Math.max(10,Math.min(top,innerHeight-box.height-10))+'px');
  }
  const observer=new ResizeObserver(position);
  if(anchored){
    position();
    observer.observe(dialog);
    observer.observe(toggle.closest('#messenger'));
  }
  dialog.onclose=()=>{
    observer.disconnect();
    toggle.setAttribute('aria-expanded','false');
    dialog.classList.remove('pm-popover');
  };
}

function availabilityButton(disabled){
  return `<button type="button" class="pm-availability">${icon(disabled?'chat':'mute')}${disabled?'Enable':'Disable'} my messenger</button>`;
}

function bindFolders(root,folders,counts,owner,current,disabled){
  const toggle=root.querySelector('.pm-folder'),menu=root.querySelector('#pm-folders');
  const add=root.querySelector('#pm-add-folder'),form=add.querySelector('form');
  const input=form.elements.folderName;
  const confirm=root.querySelector('#pm-availability');
  function changeAvailability(){
    menu.close();
    confirm.querySelector('[data-status]').textContent='';
    confirm.showModal();
  }
  root.querySelector('.pm-top .pm-availability').onclick=changeAvailability;
  const setting=confirm.querySelector('form');
  setting.onsubmit=e=>{
    e.preventDefault();
    submit(setting,async()=>{
      await api({},{action:'messageAvailability',expectedMemberId:owner,disabled:!disabled});
      if(current())location.reload();
    });
  };
  function show(){
    const selected=toggle.dataset.folder;
    menu.innerHTML=availabilityButton(disabled)+'<hr>'+Object.entries(folders).map(([key,label])=>
      `<a href="${esc(listLink(key))}" aria-description="${esc(counts[key]??0)} conversation${counts[key]===1?'':'s'}" ${key===selected?'aria-current="true"':''}>
        <span>${esc(label)}</span><small aria-hidden="true">${esc(counts[key]??0)}</small></a>`
    ).join('')+`<hr><button type="button">${icon('addFolder')}Add Folder</button>`;
    menu.querySelector('.pm-availability').onclick=changeAvailability;
    menu.querySelector('button:last-child').onclick=()=>{
      menu.close();
      form.reset();
      form.querySelector('[data-status]').textContent='';
      add.showModal();
      input.focus();
    };
    openMenu(menu,toggle);
  }
  toggle.onclick=show;
  menu.addEventListener('click',e=>{if(e.target.closest('a'))menu.close();});
  form.onsubmit=e=>{
    e.preventDefault();
    submit(form,async()=>{
      const {folder}=await api({},{action:'messageFolder',operation:'create',expectedMemberId:owner,name:input.value.trim()});
      if(!current())return;
      folders[folder.id]=folder.name;
      counts[folder.id]=0;
      add.close();
      show();
      menu.querySelector('[href="'+listLink(folder.id)+'"]').focus();
    });
  };
}

export async function renderMessenger(root,params,current,quotes){
  const member=params.get('member'),page=Math.max(1,parseInt(params.get('page'),10)||1);
  const requested=params.get('folder'),before=params.get('before');
  const options={
    sort:params.get('sort')||'recent',filter:params.get('filter')||'all',
    scope:params.get('scope')||defaultScope,q:(params.get('q')||'').trim().slice(0,120)
  };
  const listRequest={view:'messages',folder:requested||'inbox',page,...options};
  const data=await api(member?{view:'messages',member,...(before?{before}:{})}:listRequest);
  if(!current())return;
  const folders={...standardFolders},counts={...data.folderCounts};
  const addFolders=result=>{
    for(const item of result.customFolders||[])folders[item.id]=item.name;
    Object.assign(counts,result.folderCounts);
  };
  addFolders(data);
  let folder=Object.hasOwn(folders,requested)?requested:data.folder||'inbox';
  const back=()=>listLink(folder,listRequest.page,listRequest);
  const link=()=>threadLink(member,folder,listRequest.page,listRequest);
  if(!member&&page>1&&!data.conversations.length){
    location.replace(listLink(folder,1,options));
    return;
  }
  document.title='Messages | Dragon Ball OCG';
  root.innerHTML=`<div id="messenger" data-owner="${esc(data.myMemberId)}">
    <div class="pm-top">
      <button type="button" class="pm-folder" aria-label="Message folder" aria-haspopup="dialog" aria-controls="pm-folders" aria-expanded="false" data-folder="${esc(folder)}">
        <span data-folder-label>${esc(folders[folder])}</span>${icon('down')}
      </button>
      ${availabilityButton(data.messengerDisabled)}
      <button type="button" class="pm-action pm-compose" aria-haspopup="dialog" ${data.messengerDisabled?'disabled':''}>${icon('compose')}Compose New</button>
    </div>
    <div class="pm-workspace${member?' pm-open':''}">
      <div class="pm-sidebar"></div>
      <div class="pm-reader">${member?conversation(data,esc(back())):`
        <div class="pm-placeholder">${icon('inbox')}No message selected</div>`}</div>
    </div>
    <dialog class="pm-dialog" id="pm-compose" aria-labelledby="pm-compose-title">
      <div class="pm-heading"><h3 id="pm-compose-title">Compose New</h3><button type="button" data-close aria-label="Close">${icon('close')}</button></div>
    </dialog>
    <dialog id="pm-availability" class="pm-dialog" aria-labelledby="pm-availability-title">
      <form>
        <h3 id="pm-availability-title">${data.messengerDisabled?'Enable':'Disable'} my messenger?</h3>
        <p>${data.messengerDisabled?'You’ll be able to send and receive private messages again.':
          'You won’t be able to send or receive private messages until you enable your messenger again. Existing messages will stay in your folders.'}</p>
        <p>Changing this setting reloads your inbox. Any unsent reply will be lost.</p>
        <p data-status role="alert" tabindex="-1"></p>
        <div class="pm-confirm"><button type="button" data-close autofocus>Cancel</button>
          <button type="submit" class="pm-action">${data.messengerDisabled?'Enable':'Disable'}</button></div>
      </form>
    </dialog>
    <dialog id="pm-folders" class="pm-dialog" aria-label="Message folders"></dialog>
    <dialog id="pm-choices" class="pm-dialog"></dialog>
    <dialog id="pm-search-fields" class="pm-dialog" aria-label="Search in"></dialog>
    <dialog id="pm-select-rows" class="pm-dialog" aria-label="Select rows"></dialog>
    <dialog id="pm-add-folder" class="pm-dialog" aria-labelledby="pm-add-title">
      <div class="pm-heading"><h3 id="pm-add-title">Add Folder</h3><button type="button" data-close aria-label="Close">${icon('close')}</button></div>
      <form>
        <input aria-label="Folder name" name="folderName" placeholder="Enter a folder name" maxlength="40" autocomplete="off" required pattern=".*\\S.*">
        <p data-status role="alert" tabindex="-1"></p>
        <footer><button type="submit">Add Folder</button></footer>
      </form>
    </dialog>
    <dialog id="pm-list-options" class="pm-dialog pm-actions" aria-label="Message list options"></dialog>
    <dialog id="pm-options" class="pm-dialog pm-actions" aria-label="Conversation options"></dialog>
  </div>`;
  const messenger=root.querySelector('#messenger'),sidebar=messenger.querySelector('.pm-sidebar');
  const active=()=>current()&&messenger.isConnected;
  bindFolders(messenger,folders,counts,data.myMemberId,active,data.messengerDisabled);
  for(const dialog of messenger.querySelectorAll('.pm-dialog')){
    dialog.oncancel=e=>{if(dialog.querySelector('form[data-busy]'))e.preventDefault();};
    dialog.addEventListener('click',e=>{
      if(dialog.querySelector('form[data-busy]'))return;
      if(e.target.closest('[data-close]'))dialog.close();
      if(e.target!==dialog)return;
      const rect=dialog.getBoundingClientRect();
      if(e.clientY<rect.top||e.clientY>rect.bottom||e.clientX<rect.left||e.clientX>rect.right)dialog.close();
    });
  }

  // Redraw only the list after a move or a folder action. The conversation
  // owns the draft, attachments and poll timer for as long as this route lives.
  let version=0,listed,readThrough=0;
  function markRow(id){
    readThrough=Math.max(readThrough,id);
    const row=listed?.conversations.find(c=>c.member_id===member);
    if(!row?.unread||row.id>readThrough)return;
    if(listed.folderSummary)listed.folderSummary.unread=Math.max(0,listed.folderSummary.unread-row.unread);
    row.unread=0;
    const el=sidebar.querySelector('.pm-current');
    el?.classList.remove('pm-unread');
    el?.querySelector('.pm-activity b')?.remove();
  }
  function showList(result){
    listed=result;
    addFolders(result);
    sidebar.parentElement.classList.toggle('pm-no-mail',!member&&result.folderCounts?.all===0);
    sidebar.innerHTML=inbox(result,folder,listRequest.page,listRequest,member);
    if(member)markRow(readThrough);
    bindInbox(messenger,result,folders,folder,listRequest,active,updateList,member?refine:null);
  }
  async function loadList(){
    const request=++version;
    sidebar.innerHTML=loader('Loading conversations');
    try{
      const result=await api({...listRequest,folder});
      if(!active()||request!==version)return false;
      if(result.myMemberId!==data.myMemberId){messenger.remove();location.reload();return false;}
      if(listRequest.page>1&&!result.conversations.length){
        if(member)return refine({page:1});
        location.replace(listLink(folder,1,listRequest));return false;
      }
      showList(result);
      return true;
    }catch{
      if(active()&&request===version){
        sidebar.innerHTML='<div class="pm-empty" role="alert">Unable to load conversations. <button type="button">Retry</button></div>';
        sidebar.querySelector('button').onclick=loadList;
      }
      return false;
    }
  }
  function syncLinks(){
    messenger.querySelector('.pm-back').href=back();
    for(const a of messenger.querySelectorAll('#message-thread .pm-pages a')){
      const cursor=new URLSearchParams(a.hash.split('?')[1]).get('before');
      a.href=link()+(cursor?'&before='+encodeURIComponent(cursor):'');
    }
    quotes.replaceRoute(link()+(before?'&before='+encodeURIComponent(before):''));
  }
  function refine(change){
    Object.assign(listRequest,change);
    syncLinks();
    return loadList();
  }
  function moved(next){
    counts[data.folder]=Math.max(0,(counts[data.folder]||0)-1);
    counts[next]=(counts[next]||0)+1;
    data.folder=folder=next;
    Object.assign(listRequest,{page:1,q:'',filter:'all'});
    const toggle=messenger.querySelector('.pm-folder');
    toggle.dataset.folder=folder;
    toggle.querySelector('[data-folder-label]').textContent=folders[folder];
    syncLinks();
  }
  async function updateList(change){
    if(member&&change?.operation==='empty'){
      location.hash=back();return false;
    }
    if(member&&change?.conversations?.some(c=>c.member===member)){
      if(change.operation==='move')moved(change.folder);
      if(['mute','unmute'].includes(change.operation))data.muted=change.operation==='mute';
    }
    if(member&&!listed&&!sidebar.getClientRects().length)return false;
    return loadList();
  }
  if(member){
    // Single-pane layouts only fetch the conversation. Populate the sidebar if the
    // window subsequently expands, without replacing the active editor.
    if(sidebar.getClientRects().length)loadList();
    else{
      const observer=new ResizeObserver(()=>{
        if(!active()||sidebar.getClientRects().length){
          observer.disconnect();
          if(active())loadList();
        }
      });
      observer.observe(sidebar);
    }
  }else showList(data);
  const refresh=member&&bindConversation(messenger,member,data,before,active,quotes,link,
    {folders,moved,updateList,markRow,addFolders});
  bindCompose(messenger,data.myMemberId,active,quotes.openEditor,peer=>{
    if(member===peer&&!before)refresh();
    else location.hash=threadLink(peer);
  });
}

// Capture the last message at open time. A new reply arriving under the
// confirmation sheet must not be included in the deletion.
function bindOptions(root,data,current,write,{folders,moved,updateList}){
  const dialog=root.querySelector('#pm-options'), toggle=root.querySelector('.pm-options');
  const close='<button type="button" data-close aria-label="Close">'+icon('close')+'</button>';
  toggle.onclick=()=>{
    const through=data.latestId;
    dialog.innerHTML=`<div class="pm-heading"><h3>Move to…</h3>${close}</div>
      <form>
        ${Object.entries(folders).filter(([key])=>key!==data.folder&&key!=='all').map(([key,label])=>
          `<button type="button" data-move="${esc(key)}">${icon('folder')}${esc(label)}</button>`).join('')}
        <hr>
        <button type="button" data-mute>${icon(data.muted?'bell':'mute')}Turn notifications ${data.muted?'on':'off'}</button>
        <button type="button" data-delete>${icon('trash')}Delete conversation</button>
        <p data-status role="alert"></p>
      </form>`;
    const form=dialog.querySelector('form');
    const apply=change=>submit(form,async()=>{
      await write({action:'messageOptions',...change});
      if(!current())return;
      dialog.close();
      window.dispatchEvent(new Event('dragon:alerts'));
      if(change.deleteThrough){location.hash=listLink(data.folder);return;}
      if(change.folder)moved(change.folder);
      else data.muted=change.muted;
      updateList();
      root.querySelector('.pm-feedback').textContent=change.folder?'Moved to '+folders[data.folder]+'.':
        'Notifications turned '+(data.muted?'off.':'on.');
    });
    for(const button of form.querySelectorAll('[data-move]')){
      button.onclick=()=>apply({folder:button.dataset.move});
    }
    form.querySelector('[data-mute]').onclick=()=>apply({muted:!data.muted});
    form.querySelector('[data-delete]').onclick=()=>{
      dialog.querySelector('h3').textContent='Delete conversation?';
      form.innerHTML=`<p>This removes the conversation from your messages only. The other member keeps their copy.</p>
        <div class="pm-confirm"><button type="button" data-close>Cancel</button>
        <button type="button" class="pm-delete">Delete conversation</button></div>
        <p data-status role="alert"></p>`;
      form.querySelector('[data-close]').focus();
      form.querySelector('.pm-delete').onclick=()=>apply({deleteThrough:through});
    };
    openMenu(dialog,toggle);
  };
}

function participants(data){
  return [data.me,data.member].map(person=>{
    const last=data.messages.findLast(row=>row.sender_id!==person.member_id);
    const receipt=last?.read_at?'Read '+time(last.read_at,true):last?'Not read yet':
      person.member_id===data.myMemberId?'You':'Member';
    return `<a class="pm-person" href="${profile(person.member_id)}">${avatar(person)}
      <span><strong>${esc(person.author)}</strong><small>${receipt}</small></span></a>`;
  }).join('');
}

function bindConversation(root,member,data,before,current,{bindQuoting,quoteControls,openEditor},link,mailbox){
  const write=change=>api({},{member,expectedMemberId:data.myMemberId,...change});
  const thread=root.querySelector('#message-thread'), form=root.querySelector('#reply-form');
  const input=form?.elements.body, send=form?.querySelector('[type=submit]');
  const quotes={replies:[]};
  const quoting=form&&bindQuoting(form,quotes,validate);
  const active=()=>current()&&form.isConnected;
  const images=form&&privateImages(form,data.myMemberId,active,validate);
  function validate(){
    const body=quoting.message();
    input.required=!images.count&&!quoting.message('');
    input.setCustomValidity(body.length>input.maxLength?'Shorten your reply or remove a quote.':'');
    send.disabled=!!form.dataset.busy||images.pending||(!body.trim()&&!images.count)||!input.validity.valid;
  }
  bindOptions(root,data,current,write,mailbox);
  const people=root.querySelector('.pm-members'),heading=root.querySelector('.pm-subject');
  let lastIds,version=0;
  function show(result){
    data.messages=result.messages;
    data.latestId=result.latestId;
    root.querySelector('.pm-options').disabled=!data.latestId;
    people.innerHTML=participants(data);
    const ids=data.messages.map(m=>m.id).join(',');
    if(ids===lastIds)return;
    if(lastIds!==undefined)mailbox.updateList();
    // The latest subject may be on another page. Keep earlier topic changes
    // visible inline when two members have used Compose more than once.
    const latest=data.messages.findLast(row=>row.subject);
    const subject=result.subject||latest?.subject;
    const opening=excerpt(result.first_body||'').split('\n')[0];
    heading.textContent=subject||(opening.length>160?opening.slice(0,159)+'…':opening)||'Conversation with '+data.member.author;
    lastIds=ids;
    const pages=(result.hasMore?`<a href="${esc(link())}&amp;before=${data.messages[0].id}">Older messages</a>`:'')+
      (before?`<a href="${esc(link())}">Latest messages</a>`:'');
    quotes.replies=data.messages.map(row=>({...row,author:(row.sender_id===data.myMemberId?data.me:data.member).author}));
    const messages=quotes.replies.map(row=>{
      const sender=row.sender_id===data.myMemberId?data.me:data.member;
      return `<article class="pm-message">
        <div class="pm-byline">
          <a class="pm-person" href="${profile(sender.member_id)}">${avatar(sender)}
            <span><strong>${esc(sender.author)}</strong><small>${time(row.created_at)}</small></span></a>
          ${row.body?`<details class="forum-post-actions"><summary aria-label="Message actions"><span class="forum-action-icon" aria-hidden="true"></span></summary>
            <div class="forum-action-menu"><button type="button" data-copy="${row.id}">Copy message</button></div>
          </details>`:''}
        </div>
        ${row.subject&&(row.id!==latest?.id||row.subject!==subject)?`<h3 class="pm-earlier-subject">${esc(row.subject)}</h3>`:''}
        <div class="forum-rich">${rich(row.body)}</div>
        ${attachments(row.attachments)}
        ${form&&row.body?quoteControls(row,'message'):''}
      </article>`;
    }).join('');
    thread.innerHTML=(pages?'<div class="pm-pages">'+pages+'</div>':'')+(messages||'<p class="pm-empty">Start your conversation below.</p>');
    quoting?.bindButtons();
  }
  thread.onclick=async e=>{
    const button=e.target.closest('[data-copy]');
    if(!button)return;
    const row=data.messages.find(m=>String(m.id)===button.dataset.copy);
    const feedback=root.querySelector('.pm-feedback');
    try{await navigator.clipboard.writeText(row.body);feedback.textContent='Message copied.';}
    catch{feedback.textContent='Select the message text to copy it.';}
  };
  // There can be unread messages before the 50 visible rows.
  let markedThrough=0;
  async function mark(){
    const rows=data.messages,through=rows.at(-1)?.id;
    if(!through||through<=markedThrough)return;
    await write({action:'messagesRead',through});
    markedThrough=Math.max(markedThrough,through);
    if(!current())return;
    mailbox.markRow(markedThrough);
    if(rows===data.messages){
      for(const m of rows)if(m.sender_id===member&&!m.read_at)m.read_at=new Date().toISOString();
      people.innerHTML=participants(data);
    }
    window.dispatchEvent(new Event('dragon:alerts'));
  }
  async function refresh(){
    const request=++version;
    const result=await api({view:'messages',member});
    if(!current()||request!==version)return;
    if(result.myMemberId!==data.myMemberId){root.replaceChildren();location.reload();return;}
    mailbox.addFolders(result);
    show(result);
    await mark();
  }
  if(form){
    openEditor(form);
    form.addEventListener('input',validate);
    form.onsubmit=async e=>{
      e.preventDefault();
      if(send.disabled)return;
      await submit(form,async()=>{
        input.readOnly=true;
        try{
          const body=quoting.message();
          const attachments=await images.upload();
          if(!active())return;
          await write({action:'messageSend',body,attachments});
        }finally{input.readOnly=false;}
        if(!active())return;
        form.reset();
        input.dispatchEvent(new Event('input',{bubbles:true}));
        if(before){location.hash=link();return;}
        try{
          await refresh();
          if(current())thread.lastElementChild?.scrollIntoView({block:'nearest'});
        }catch{form.querySelector('[data-status]').textContent='Message sent. Reload to see the latest replies.';}
      });
      validate();
    };
  }
  show(data);
  mark().catch(()=>{}); // Failed read receipts are retried on refresh.
  async function poll(){
    if(!current())return;
    if(!document.hidden&&!form?.dataset.busy){
      try{await refresh();}catch{/* Keep the draft intact and retry on the next poll. */}
    }
    if(current())setTimeout(poll,15000);
  }
  if(!before)setTimeout(poll,15000);
  return async()=>{
    try{
      await refresh();
      if(current())thread.lastElementChild?.scrollIntoView({block:'nearest'});
    }catch{
      if(current())root.querySelector('.pm-feedback').textContent='Message sent. Reload to see the latest replies.';
    }
  };
}
