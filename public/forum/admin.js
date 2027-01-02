(() => {
  'use strict';
  const {esc,api,date,author,rows,submit}=window.DragonForum;
  const $=id=>document.getElementById(id),root=$('forum-content');
  const status='<p data-status class="issue-error" role="alert" tabindex="-1"></p>';
  const tabs={overview:'Dashboard',members:'Members',moderators:'Moderators',categories:'Forums',sections:'Sections',topics:'Topics & news',reports:'Reported posts'};
  const icons={
    overview:'M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z',
    members:'M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 3a4 4 0 0 1 0 8M18 14a5 5 0 0 1 4 5v2',
    moderators:'M12 2 3.5 5v6c0 5 4.5 9 8.5 11 4-2 8.5-6 8.5-11V5ZM8.5 12l2.5 2.5 4.5-5',
    categories:'M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
    sections:'M3 4h18v5H3zM3 14h18v5H3z',
    topics:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2ZM8 9h8M8 13h5',
    reports:'M5 22V3m0 1c6-6 9 5 15 0v10c-6 5-9-6-15 0',
    issues:'M12 7v6m0 4h.01M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
    search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2.5 5.5L22 22',
    menu:'M3 6h18M3 12h18M3 18h18',
    close:'M6 6l12 12M6 18 18 6'
  };
  const icon=key=>`<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg>`;
  const rights=[
    ['edit','Edit posts','Edit topic titles, post content and replies.'],
    ['reports','Review reports','Read and mark reported forum posts as reviewed.'],
    ['topics','Manage topics','Pin or lock discussions.'],
    ['issues','Manage issues','Update the status of game bugs and issues.']
  ];
  let version=0;

  function bind(form,build){
    form?.addEventListener('submit',e=>{
      e.preventDefault();
      if(!form.reportValidity())return;
      submit(form,async()=>{
        await api({},build(Object.fromEntries(new FormData(form))));
        if(form.isConnected)await load({saved:true});
      });
    });
  }

  function chrome(tab){
    const link=key=>`<a href="#${key}"${tab===key?' aria-current="page"':''}>${icon(key)}${esc(tabs[key])}</a>`;
    return `<div class="admin-sidebar">
      <button type="button" id="admin-menu" aria-expanded="false" aria-controls="admin-links">${icon('menu')}${esc(tabs[tab])}</button>
      <div id="admin-links"><nav class="admin-tabs" aria-label="Forum administration">
        ${link('overview')}
        <span>People</span>${link('members')}${link('moderators')}
        <span>Community</span>${link('categories')}${link('sections')}${link('topics')}
        <span>Moderation</span>
        ${link('reports')}
        <a href="/forums/#game-issues">${icon('issues')}Game Bugs and Issues</a>
      </nav></div>
    </div>`;
  }


  function paging(data,tab,params){
    if(!data.hasMore&&(data.page||1)<=1)return '';
    const href=page=>'#'+tab+'?'+esc(new URLSearchParams({...Object.fromEntries(params),page}));
    return `<nav class="issue-pagination" aria-label="Admin pages">
      ${data.page>1?`<a href="${href(data.page-1)}">Previous</a>`:''}
      <span>Page ${data.page}</span>
      ${data.hasMore?`<a href="${href(data.page+1)}">Next</a>`:''}
    </nav>`;
  }

  function stats(data){
    return `<dl class="admin-panel admin-counts" aria-label="Forum totals">
      ${['members','moderators','topics','replies'].map(key=>`<div><dt>${key[0].toUpperCase()+key.slice(1)}</dt>
        <dd>${(Number(data.stats[key])||0).toLocaleString()}</dd></div>`).join('')}
    </dl>`;
  }

  function postingSettings(data){
    return `<section class="admin-panel admin-settings"><h2>Forum settings</h2>
      <form id="posting-settings" class="issue-form">
        <div><label><input type="checkbox" name="postingOpen" aria-describedby="posting-help" ${data.postingOpen?'checked':''}>Allow members to post</label>
          <p class="issue-note" id="posting-help">When off, members can read discussions and only administrators can post.</p>
        </div>
        <button type="submit">Save settings</button>${status}
      </form>
    </section>`;
  }

  function overview(data){
    const links=[
      ['members','Members','Find accounts and manage forum bans.'],
      ['moderators','Moderators','Assign moderators and choose their permissions.'],
      ['categories','Forums','Create, organize or archive forums.'],
      ['sections','Sections','Group and reorder forums under headings.'],
      ['topics','Topics &amp; news','Review discussions and announcements.'],
      ['reports','Reported posts','Review posts flagged by members.']
    ];
    return `${stats(data)}${searchForm('members',new URLSearchParams(),true)}
      <section class="admin-panel"><h2>Forum tools</h2>
        <div class="admin-actions">${links.map(([key,label,note])=>
          `<a href="#${key}">
            ${icon(key)}<span><strong>${label}</strong>${note}</span>
          </a>`).join('')}
        </div>
      </section>${postingSettings(data)}`;
  }


  function editor(item,data,forum){
    const parent=forum&&data.categories.find(c=>c.id===item.parent_id);
    const label=forum?'forum':'section';
    const group=parent?`Subforum of ${esc(parent.name)}`:esc(data.sections.find(s=>s.id===item.section_id)?.name);
    const summary=item.id?
      `<span>${esc(item.name)}${group?`<small>${group}</small>`:''}</span>${item.archived?'<span class="issue-badge">Archived</span>':''}`:
      `Add a ${label}`;
    return `<details ${item.id?'':'open'}><summary>${summary}</summary>
      <form class="issue-form" data-${forum?'category':'section'}="${item.id||''}">
        <label>Name<input name="name" maxlength="60" required value="${esc(item.name)}"></label>
        <label>Order<input type="number" name="position" min="-9999" max="9999" required value="${item.position||0}"></label>
        <label>Description<input name="description" maxlength="240" value="${esc(item.description)}"></label>
        ${forum&&!parent?`<label>Section<select name="sectionId" required>${data.sections.map(s=>
          `<option value="${s.id}" ${s.id===(item.section_id||data.sections[0]?.id)?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label>`:''}
        ${forum?`<label><input type="checkbox" name="readOnly" ${item.id===4||item.read_only?'checked':''} ${item.id===4?'disabled':''}>${item.id===4?'Only administrators can publish announcements':'Only admins can start topics'}</label>
          <label><input type="checkbox" name="archived" ${item.archived?'checked':''}>Archive forum and keep existing discussions</label>`:''}
        ${status}<button type="submit">${item.id?'Save':'Add'} ${label}</button>
      </form>
    </details>`;
  }

  function structure(data,tab){
    const forum=tab==='categories';
    return `${forum?stats(data):''}<div class="admin-editors">
      <section class="admin-panel"><h2>${tabs[tab]}</h2>
        <p class="issue-note">${forum?'Select a forum to edit its details.':'Create headings here, then assign forums in <a href="#categories">Forums</a>.'} Lower order numbers appear first.</p>
        ${data[tab].map(item=>editor(item,data,forum)).join('')}
      </section>
      <section class="admin-panel">${editor({},data,forum)}</section>
    </div>${forum?postingSettings(data):''}`;
  }

  function members(data,tab){
    return '<div class="admin-directory">'+(data.members.map(m=>{
      const moderator=m.member_group==='Moderator';
      const managed=m.member_group!=='Administrator'&&m.username!==null;
      const grants=rights.filter(([name])=>m.permissions?.includes(name)).map(([,title])=>title);
      return `<article class="admin-panel admin-member">
        <div class="admin-person">
          <div class="admin-identity">${author(m)}
            <span class="admin-group${moderator?' staff':''}">${window.DragonForum.memberLabel(m.member_group)}</span>
            ${m.banned?'<span class="issue-badge">Banned from forum</span>':''}
          </div>
          <p class="issue-note">${m.username?'@'+esc(m.username)+' · ':''}${m.topic_count+m.reply_count} posts · Joined ${date(m.created_at)}</p>
          ${grants.length?`<p class="admin-grants">${grants.join(' · ')}</p>`:''}
        </div>
        ${m.can_assign_moderator?`<button type="button" data-permissions="${esc(m.member_id)}" aria-haspopup="dialog">${icon('moderators')}${moderator?'Edit permissions':'Make moderator'}</button>`:''}
        ${managed?`<details><summary>Member settings</summary>
          <p class="issue-body">${esc(m.about||'No bio yet.')}</p>
          <form class="issue-form" data-member="${esc(m.member_id)}">
            <label><input type="checkbox" name="banned" ${m.banned?'checked':''}>Ban from posting and messaging</label>
            <label><input type="checkbox" name="clearAbout">Clear bio</label>
            <button type="submit">Save member</button>${status}
            ${moderator?'<p class="issue-note">Banning a moderator also removes their permissions.</p>':''}
          </form>
        </details>`:''}
      </article>`;
    }).join('')||`<p class="admin-panel issue-empty">No ${tab==='moderators'?'moderators':'members'} found.</p>`)+'</div>';
  }

  function permissionsDialog(m){
    const dialog=document.createElement('dialog');
    dialog.id='moderator-access';
    dialog.setAttribute('aria-labelledby','access-title');
    const existing=m.member_group==='Moderator';
    dialog.innerHTML=`<form class="issue-form">
      <header><h2 id="access-title">${existing?'Edit permissions':'Make moderator'}</h2>
        <button type="button" data-close aria-label="Close">${icon('close')}</button></header>
      <div class="admin-person">${author(m)}<span>@${esc(m.username)}</span></div>
      <p class="issue-note">These permissions apply across the forums. Site administration and private Arena reports stay restricted.</p>
      <fieldset><legend>Forum permissions</legend>
        ${rights.map(([key,title,help])=>`<label><input type="checkbox" name="permissions" value="${key}" ${m.permissions?.includes(key)?'checked':''}>
          <span>${title}<small>${help}</small></span></label>`).join('')}
      </fieldset>
      <p class="confirm-removal" hidden>Remove ${esc(m.author)} as a moderator? They will lose all moderator permissions.</p>
      ${status}
      <footer>${existing?'<button type="button" data-remove>Remove moderator</button>':''}
        <button type="button" data-back>Cancel</button><button type="submit">Save permissions</button></footer>
    </form>`;
    root.append(dialog);
    const form=dialog.querySelector('form'),remove=form.querySelector('[data-remove]');
    let removing=false;
    function mode(confirming){
      removing=confirming;
      form.querySelector('fieldset').hidden=confirming;
      form.querySelector('.confirm-removal').hidden=!confirming;
      form.querySelector('[data-status]').textContent='';
      remove.hidden=confirming;
      form.querySelector('button[type=submit]').textContent=confirming?'Confirm removal':'Save permissions';
      (confirming?form.querySelector('[data-back]'):remove).focus();
    }
    if(remove)remove.onclick=()=>mode(true);
    form.querySelector('[data-back]').onclick=()=>removing?mode(false):dialog.close();
    form.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(form.dataset.busy)e.preventDefault();};
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=e=>{
      e.preventDefault();
      submit(form,async()=>{
        const permissions=removing?[]:new FormData(form).getAll('permissions');
        if(!removing&&!permissions.length)throw Error('Select at least one permission.'+(existing?' To revoke all permissions, use Remove moderator.':''));
        await api({},{action:'memberPermissions',id:m.member_id,permissions});
        if(dialog.isConnected){
          dialog.close();
          await load({saved:removing?'Moderator access removed.':'Moderator permissions saved.'});
        }
      });
    };
    dialog.showModal();
  }

  function searchForm(tab,params,quick=false){
    const topics=tab==='topics',moderators=tab==='moderators';
    const groups={all:'All members',admins:'Administrators',moderators:'Moderators',banned:'Banned members'};
    const title=topics?'Search topics':moderators?'Search moderators':'Find a member';
    return `<form id="admin-search" class="admin-panel admin-search">
      <label>${title}<span class="admin-query">${icon('search')}<input type="search" name="q" maxlength="80" value="${esc(params.get('q'))}" placeholder="${topics?'Discussion title':'Username or display name'}"></span></label>
      ${tab==='members'&&!quick?`<label>Group<select name="group">${Object.entries(groups).map(([id,name])=>`<option value="${id}"${params.get('group')===id?' selected':''}>${name}</option>`).join('')}</select></label>`:''}
      <button type="submit">Search</button>
      ${topics?'<p class="issue-note">Open a topic to move, pin or lock it, or to hide, restore or delete posts. Hidden topics are included here.</p>':''}
      ${moderators?'<a href="#members" class="admin-add">Find a member to add as moderator →</a>':''}
    </form>`;
  }

  function search(data,tab,params){
    return `${searchForm(tab,params)}
      ${tab==='topics'?`<div class="issue-results">${rows(data.topics)}</div>`:members(data,tab)}
      ${paging(data,tab,params)}`;
  }

  async function load({saved=false}={}){
    const n=++version,[raw,query='']=location.hash.slice(1).split('?');
    const tab=Object.hasOwn(tabs,raw)?raw:'overview',params=new URLSearchParams(query);
    root.setAttribute('aria-busy','true');
    $('forum-error').textContent='';
    try{
      const data=await api({...Object.fromEntries(params),view:tab==='topics'?'list':'admin',...(tab==='topics'?{moderation:1}:tab==='moderators'?{group:'moderators'}:{})});
      if(n!==version)return;
      let body,reportTools;
      if(tab==='reports'){
        reportTools=await import('./post-reports.js?v=20261231-admin-reports');
        if(n!==version)return;
        body=await reportTools.reportList(params,{admin:true});
        if(n!==version)return;
      }else{
        body=tab==='overview'?overview(data):tab==='sections'||tab==='categories'?structure(data,tab):search(data,tab,params);
      }
      $('admin-current').textContent=tabs[tab];
      document.title=tabs[tab]+' | Forum AdminCP | Dragon Ball OCG';
      root.innerHTML=chrome(tab)+`<div class="admin-tab-content"><p id="admin-feedback" tabindex="-1" role="status"></p>${body}</div>`;
      reportTools?.bindReportLinks(root,()=>n===version);
      const menu=$('admin-menu');
      menu.onclick=()=>menu.setAttribute('aria-expanded',String(menu.getAttribute('aria-expanded')!=='true'));
      root.querySelectorAll('[data-permissions]').forEach(button=>{
        const member=data.members.find(m=>String(m.member_id)===button.dataset.permissions);
        button.onclick=()=>permissionsDialog(member);
      });
      bind($('posting-settings'),f=>({action:'settings',postingOpen:f.postingOpen==='on'}));
      root.querySelectorAll('[data-section]').forEach(form=>bind(form,f=>({...f,action:'section',id:form.dataset.section||null,position:Number(f.position)})));
      root.querySelectorAll('[data-category]').forEach(form=>bind(form,f=>({...f,action:'category',id:form.dataset.category||null,position:Number(f.position),sectionId:f.sectionId?Number(f.sectionId):undefined,archived:f.archived==='on',readOnly:f.readOnly==='on'})));
      root.querySelectorAll('[data-member]').forEach(form=>bind(form,f=>({action:'memberModerate',id:form.dataset.member,banned:f.banned==='on',clearAbout:f.clearAbout==='on'})));
      const filter=root.querySelector('#admin-search');
      if(filter)filter.onsubmit=e=>{e.preventDefault();location.hash=(tab==='overview'?'members':tab)+'?'+new URLSearchParams(new FormData(e.currentTarget));};
      if(saved){
        $('admin-feedback').textContent=typeof saved==='string'?saved:'Changes saved.';
        $('admin-feedback').focus();
      }
    }catch(e){
      if(n!==version)return;
      root.innerHTML='<a href="/account/?next=%2Fforums%2Fadmin%2F">Sign in with your administrator account</a><p><button id="retry-admin">Try again</button></p>';
      $('forum-error').textContent=e.message;
      $('retry-admin').onclick=load;
    }finally{
      if(n===version)root.removeAttribute('aria-busy');
    }
  }
  window.addEventListener('hashchange',load);
  function refreshAdmin(){root.innerHTML='';load();}
  let owner=window.DragonSession?.accountId;
  window.addEventListener('dragon:session-member',()=>{
    const next=window.DragonSession?.accountId;
    if(owner&&next!==owner)refreshAdmin();
    owner=next;
  });
  window.addEventListener('dragon:auth-signed-out',refreshAdmin);
  window.addEventListener('dragon:auth-signed-in',refreshAdmin);
  window.addEventListener('pagehide',()=>{version++;root.innerHTML='';});
  window.addEventListener('pageshow',event=>{if(event.persisted)refreshAdmin();});
  load();
})();
