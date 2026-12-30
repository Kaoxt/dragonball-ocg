(() => {
  'use strict';
  const {esc,api,date,author,rows,submit}=window.DragonForum;
  const $=id=>document.getElementById(id),root=$('forum-content');
  const status='<p data-status class="issue-error" role="alert" tabindex="-1"></p>';
  const tabs={overview:'Overview',sections:'Sections',categories:'Forums',topics:'Topics',members:'Members'};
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
    const links=Object.entries(tabs).map(([key,label])=>
      `<a href="#${key}"${tab===key?' aria-current="page"':''}>${label}</a>`).join('');
    return `<nav class="admin-tabs" aria-label="Forum administration">${links}</nav>
      <p id="admin-feedback" tabindex="-1" role="status"></p>`;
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
      ${['topics','replies','members'].map(key=>`<div><dt>${key[0].toUpperCase()+key.slice(1)}</dt>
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
    const actions=[
      ['sections','Sections','Group and reorder forums under headings.','M3 4h18v5H3zM3 13h8v7H3zM15 13h6v7h-6z'],
      ['categories','Forums','Create, organize or archive forums.','M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18'],
      ['topics','Topics &amp; news','Moderate discussions and announcements.','M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2ZM8 9h8M8 13h5'],
      ['members','Members','Find members and manage forum bans.','M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 3a4 4 0 0 1 0 8M18 14a5 5 0 0 1 4 5v2']
    ];
    return `${stats(data)}
      <section class="admin-panel"><h2>Forum tools</h2>
        <div class="admin-actions">${actions.map(([tab,label,note,path])=>
          `<a href="#${tab}">
            <svg width="22" height="22" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>
            <span><strong>${label}</strong>${note}</span>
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

  function members(data){
    return data.members.map(m=>`<article class="admin-panel admin-member">
      <div class="issue-meta">${author(m)}<span>${m.topic_count+m.reply_count} posts · Joined ${date(m.created_at)}</span>
        ${m.banned?'<span class="issue-badge">Banned from forum</span>':''}
      </div>
      <p class="issue-body">${esc(m.about||'No bio yet.')}</p>
      <form class="issue-form" data-member="${esc(m.member_id)}">
        <label><input type="checkbox" name="banned" ${m.banned?'checked':''}>Ban from posting and messaging</label>
        <label><input type="checkbox" name="clearAbout">Clear bio</label>
        <button type="submit">Save member</button>${status}
      </form>
    </article>`).join('')||'<p class="admin-panel issue-empty">No members found.</p>';
  }

  function search(data,tab,params){
    const topics=tab==='topics';
    return `<form id="admin-search" class="admin-panel admin-search">
        <label>Search ${tab}<input type="search" name="q" maxlength="80" value="${esc(params.get('q'))}" placeholder="${topics?'Discussion title':'Display name'}"></label>
        <button type="submit">Search</button>
        ${topics?'<p class="issue-note">Open a topic to move, pin or lock it, or to hide, restore or delete posts. Announcements appear on News. Hidden topics are included here.</p>':''}
      </form>
      ${topics?`<div class="issue-results">${rows(data.topics)}</div>`:members(data)}
      ${paging(data,tab,params)}`;
  }

  async function load({saved=false}={}){
    const n=++version,[raw,query='']=location.hash.slice(1).split('?');
    const tab=Object.hasOwn(tabs,raw)?raw:'overview',params=new URLSearchParams(query);
    root.setAttribute('aria-busy','true');
    $('forum-error').textContent='';
    try{
      const data=await api({...Object.fromEntries(params),view:tab==='topics'?'list':'admin',...(tab==='topics'?{moderation:1}:{})});
      if(n!==version)return;
      const body=tab==='overview'?overview(data):tab==='sections'||tab==='categories'?structure(data,tab):search(data,tab,params);
      root.innerHTML=chrome(tab)+`<div class="admin-tab-content">${body}</div>`;
      bind($('posting-settings'),f=>({action:'settings',postingOpen:f.postingOpen==='on'}));
      root.querySelectorAll('[data-section]').forEach(form=>bind(form,f=>({...f,action:'section',id:form.dataset.section||null,position:Number(f.position)})));
      root.querySelectorAll('[data-category]').forEach(form=>bind(form,f=>({...f,action:'category',id:form.dataset.category||null,position:Number(f.position),sectionId:f.sectionId?Number(f.sectionId):undefined,archived:f.archived==='on',readOnly:f.readOnly==='on'})));
      root.querySelectorAll('[data-member]').forEach(form=>bind(form,f=>({action:'memberModerate',id:form.dataset.member,banned:f.banned==='on',clearAbout:f.clearAbout==='on'})));
      const filter=root.querySelector('#admin-search');
      if(filter)filter.onsubmit=e=>{e.preventDefault();location.hash=tab+'?'+new URLSearchParams(new FormData(e.currentTarget));};
      if(saved){
        $('admin-feedback').textContent='Changes saved.';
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
  window.addEventListener('dragon:auth-signed-out',load);
  window.addEventListener('dragon:auth-signed-in',load);
  load();
})();
