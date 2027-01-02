(() => {
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // Short-lived, page-local reuse makes Back immediate without persisting account data.
  const readCache=new Map(),pendingReads=new Map();
  const reusableViews=new Set(['news','newsTopic','newsLegacy','categories','section','list','topic','member','followed']);
  function clearReadCache(){readCache.clear();pendingReads.clear();}
  function clearTopicLists(){
    for(const cache of [readCache,pendingReads]){
      for(const key of cache.keys()){
        if(['categories','section','list','followed'].includes(new URLSearchParams(key).get('view')))cache.delete(key);
      }
    }
  }
  window.addEventListener('dragon:auth-signed-out',clearReadCache);
  window.addEventListener('dragon:auth-signed-in',clearReadCache);
  async function api(params={},data,{reuse=false}={}){
    if(data)clearReadCache();
    const query=new URLSearchParams(params);query.sort();
    const key=query.toString(),cacheable=!data&&reuse&&reusableViews.has(params.view);
    if(cacheable){
      const cached=readCache.get(key);
      if(cached&&cached.expires>Date.now())return structuredClone(cached.value);
      readCache.delete(key);
      if(pendingReads.has(key))return structuredClone(await pendingReads.get(key));
    }
    const request=(async()=>{
      try{
        const response=await (window.DragonNetwork?.fetch || fetch)('/api/forum?'+key,{credentials:'same-origin',cache:'no-store',...(!data?{signal:AbortSignal.timeout(15000)}:{}),...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
        const result=await response.json().catch(()=>{throw Error('Unable to load the response. Please try again.');});
        if(!response.ok)throw Object.assign(Error(result.error||'Unable to connect. Please try again.'),{status:response.status});
        // Opening a topic also advances the reader's position. Back must
        // refresh both forum badges and unread topic lists.
        if(data)clearReadCache();
        else if(result.authenticated&&result.topic)clearTopicLists();
        return result;
      }catch(error){
        if(['AbortError','TimeoutError'].includes(error.name))throw Error('The connection took too long. Please try again.');
        throw error;
      }
    })();
    if(!cacheable)return request;
    pendingReads.set(key,request);
    try{
      const value=await request;
      // Ignore late responses if this read was cleared or replaced.
      if(pendingReads.get(key)===request){
        while(readCache.size>=8)readCache.delete(readCache.keys().next().value);
        readCache.set(key,{value:structuredClone(value),expires:Date.now()+15000});
      }
      return value;
    }finally{if(pendingReads.get(key)===request)pendingReads.delete(key);}
  }
  const date=value=>new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
  const author=(m,{avatarOnly=false}={})=>`<a class="forum-author" aria-label="${esc(m.author)}" href="/forums/#member/${encodeURIComponent(m.member_id)}">${window.DragonIssueMedia.avatar(m.author,m.avatar_url,m.avatar_color)}${avatarOnly?'':`<span>${esc(m.author)}</span>`}</a>`;
  const flagIcon=(label,path)=>`<span class="forum-status-icon" role="img" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg></span>`;
  const issueStatuses={open:'Open',in_progress:'In progress',fixed:'Fixed',closed:'Closed'};
  function issueBadge(value,editable=false){
    if(!Object.hasOwn(issueStatuses,value))return '';
    const status=`<svg class="forum-issue-mark" aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="10" cy="10" r="8"/><circle class="issue-open" cx="10" cy="10" r="2" fill="currentColor"/>
      <path class="issue-progress" d="M10 5.5V10l3 2"/><path class="issue-fixed" d="m6 10 2.5 2.5L14 7"/>
      <path class="issue-closed" d="M6.5 10h7"/>
    </svg><span data-issue-label>${issueStatuses[value]}</span>`;
    if(!editable)return `<span class="forum-issue-status" data-issue-status="${value}">${status}</span>`;
    const options=Object.entries(issueStatuses).map(([key,label])=>
      `<option value="${key}"${value===key?' selected':''}>${label}</option>`).join('');
    return `<label class="forum-issue-status" data-issue-status="${value}">
      ${status}<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>
      <select id="issue-status" aria-label="Issue status">${options}</select>
    </label>`;
  }
  const pinned=t=>t.pinned?flagIcon('Pinned','<path fill="currentColor" stroke="none" d="M7 2h10a1.5 1.5 0 0 1 0 3h-.5l.7 6.2c1.7.9 2.8 2.3 2.8 4.3h-7l-.5 6a.5.5 0 0 1-1 0l-.5-6H4c0-2 1.1-3.4 2.8-4.3L7.5 5H7a1.5 1.5 0 0 1 0-3Z"/>'):'';
  const otherFlags=t=>`${t.locked?flagIcon('Locked','<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>'):''}${t.hidden?'<span class="issue-badge">Hidden</span>':''}`;
  const flags=t=>pinned(t)+otherFlags(t);
  const icons={
    posts:'<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/>',
    views:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    likes:'<path d="M7 10v10H3V10h4Zm0 0 4-8a3 3 0 0 1 3 3v4h5a2 2 0 0 1 2 2.4l-1.4 7A2 2 0 0 1 17.6 20H7"/>'
  };
  const statIcon=kind=>`<svg class="forum-stat-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[kind]}</svg>`;
  const stat=(kind,value,label)=>`<span class="forum-icon-stat" title="${esc(label)}" aria-label="${Number(value)||0} ${esc(label)}">${statIcon(kind)}<span>${Number(value)||0}</span></span>`;
  function listTitle({title,deck_format}) {
    if(!deck_format)return title;
    // Some earlier decks already include a hand-written format suffix.
    const base=title.replace(/\s+[-–—·]\s*(?:expanded|focused (?:z|gt)|(?:z|gt|score) focused)\s*$/i,'');
    return base+' - '+deck_format;
  }
  const rows=(topics,{search=false}={})=>topics.length?topics.map(t=>{
    const reply=search?t.matched_reply_id:t.first_unread;
    const forum=search?`<span>·</span><a href="/forums/#list?category=${t.category_id}">${esc(t.category_name)}</a>${reply?'<span class="search-reply">Matching reply</span>':''}`:'';
    return `<article class="issue-row forum-topic-row"><a class="forum-topic-avatar" href="/forums/#member/${encodeURIComponent(t.member_id)}" aria-label="${esc(t.author)}">${window.DragonIssueMedia.avatar(t.author,t.avatar_url,t.avatar_color)}</a><div class="issue-row-main"><h3>${otherFlags(t)}<a href="/forums/topic/${t.id}${reply?'?reply='+reply:''}">${t.unread?'<span class="forum-unread" role="img" aria-label="Unread" title="Unread"></span>':''}${esc(listTitle(t))}</a>${pinned(t)}${issueBadge(t.issue_status)}${t.unread_count?`<span class="issue-badge">${t.unread_count} new</span>`:''}</h3><div class="issue-meta forum-topic-started"><a href="/forums/#member/${encodeURIComponent(t.member_id)}">${esc(t.author)}</a><span>·</span><time datetime="${esc(t.created_at)}">${date(t.created_at)}</time>${forum}</div></div><div class="forum-topic-counts">${stat('views',t.view_count,'views')}${stat('posts',t.reply_count,'replies')}</div></article>`;
  }).join(''):'<div class="issue-empty">No discussions yet.</div>';
  async function submit(form,fn){
    if(form.dataset.busy)return;form.dataset.busy='1';const buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
    const status=form.querySelector('[data-status]');if(status)status.textContent='';
    try{await fn();}catch(e){if(status){status.textContent=e.message;status.focus();}else throw e;}finally{delete form.dataset.busy;buttons.forEach(b=>b.disabled=false);}
  }
  function readRoute(url) {
    if (url.hash) {
      const [path, query] = url.hash.slice(1).split('?');
      const [view, key] = path.split('/');
      return {view, key, params:new URLSearchParams(query)};
    }
    const topic = /^\/(?:forums\/topic|news)\/([1-9]\d{0,14})\/?$/.exec(url.pathname);
    const params = new URLSearchParams(url.search);
    params.delete('design');
    return topic ? {view:'topic', key:topic[1], params} : {view:'', params:new URLSearchParams()};
  }
  // Only shorten display labels. Permissions and member filters use the full group names.
  const staffLabel=group=>group==='Administrator'?'ADMIN':group==='Moderator'?'MOD':'';
  const memberLabel=group=>staffLabel(group)||esc(group||'Member');
  window.DragonForum={esc,api,date,author,flags,issueBadge,issueStatuses,rows,submit,stat,readRoute,staffLabel,memberLabel};
})();


