(() => {
  const {esc,api,date,author,flags,issueBadge,issueStatuses,rows,submit,stat,readRoute}=window.DragonForum,$=id=>document.getElementById(id),root=$('forum-content');
  const newsPage=root.dataset.news==='true';
  const newsHome = newsPage ? $('news-home') : null;
  const forumURL = document.currentScript?.src;
  const pageKey = forumURL ? new URL(forumURL).searchParams.get('v') : null;
  const newsModule = './alternate-news.js?v=' + encodeURIComponent(pageKey || '20261210-saiyan-news-banner');
  const forumPage=newsPage?null:root.closest('.secondary-page');
  const pageActions=$('forum-page-actions');
  const directoryBar=newsPage?null:$('forum-directory-bar');
  if(directoryBar){
    $('forum-directory-search').onsubmit=event=>{
      event.preventDefault();
      const query=event.currentTarget.elements.q.value.trim();
      location.hash=query?'search?'+new URLSearchParams({q:query}):'search';
    };
  }
  function showDirectory(view,params){
    if(!directoryBar)return;
    const visible=!view||view==='followed'||(view==='list'&&!params.has('category'));
    $('forum-directory-hero').hidden=directoryBar.hidden=!visible;
    for(const tab of directoryBar.querySelectorAll('[data-view]')){
      if(visible&&tab.dataset.view===view)tab.setAttribute('aria-current','page');
      else tab.removeAttribute('aria-current');
    }
  }
  function directoryActions(d){
    if(!directoryBar)return;
    $('forum-following').href=d.authenticated?'#followed':'/account/?next='+encodeURIComponent('/forums/#followed');
    pageActions.innerHTML=newTopicButton(d);
  }
  const pagePath=newsPage?'/':'/forums/';
  let version=0;
  let alternateView;
  let refreshDiscussion;
  let lastRoute;
  function normalizeURL(url) {
    if (!url.hash) return url;
    const {view,key,params} = readRoute(url);
    if (view === 'topic' && /^[1-9]\d{0,14}$/.test(key)) {
      url.pathname = (newsPage ? '/news/' : '/forums/topic/') + key;
      url.hash = '';
      url.searchParams.delete('reply');
      url.searchParams.delete('comments');
      for (const [name,value] of params) url.searchParams.set(name,value);
    } else if (url.pathname !== pagePath) {
      url.pathname = pagePath;
      url.searchParams.delete('reply');
      url.searchParams.delete('comments');
    }
    return url;
  }
  function locationChanged({fromTopicFooter=false}={}) {
    const url = normalizeURL(new URL(location.href));
    if (url.href !== location.href) history.replaceState(history.state, '', url);
    if (lastRoute === url.href) return;
    lastRoute = url.href;
    load({fromTopicFooter});
  }
  // Keep the decoded news artwork when opening a story and leave modified clicks native.
  root.addEventListener('click',event=>{
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    const link=event.target.closest('a[href]');
    if(!link||link.target||link.hasAttribute('download')||link.hasAttribute('data-topic-retry'))return;
    const url=new URL(link.href,location.href),current=new URL(location.href);
    const detail=newsPage ? /^\/news\/[1-9]\d{0,14}\/?$/ : /^\/forums\/topic\/[1-9]\d{0,14}\/?$/;
    if(url.origin!==current.origin || (url.pathname!==pagePath && !detail.test(url.pathname)))return;
    if([...url.searchParams.keys()].some(name=>!['design','reply','comments'].includes(name)))return;
    if(!url.searchParams.has('design') && current.searchParams.has('design'))url.searchParams.set('design',current.searchParams.get('design'));
    normalizeURL(url);
    event.preventDefault();
    if(url.href!==current.href){
      // An article opened from the archive should lead back to the same category.
      let state=null;
      if(newsPage&&current.hash==='#all-news'&&detail.test(url.pathname))state={fromNewsCategory:history.state?.newsCategory||'latest'};
      if(newsPage&&url.hash==='#all-news'&&history.state?.fromNewsCategory)state={newsCategory:history.state.fromNewsCategory};
      history.pushState(state,'',url);
    }
    locationChanged({fromTopicFooter:!!link.closest?.('.forum-topic-footer')});
  });
  const backIcon='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7M5 12h14"/></svg>';
  const back=(href=pagePath,label=newsPage?'All news':'All forums')=>`<a class="forum-back" href="${href}">${backIcon}<span>${esc(label)}</span></a>`;
  const releaseField=(value='')=>`<label>GitHub release URL (optional)<input name="releaseUrl" type="url" maxlength="2048" placeholder="https://github.com/owner/repo/releases/tag/v1.0" value="${esc(value)}"></label>`;
  const releaseLink=post=>post.category_id===4&&post.github_release_url?`<a class="news-github-link" href="${esc(post.github_release_url)}" target="_blank" rel="noopener noreferrer">Open on GitHub <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg></a>`:'';
  const articleLink=post=>{
    const match=post.body.match(/\[([^\]]+)\]\(https:\/\/dragonballocg\.com(\/(?:decks|cards|rulebook)\/)\)/);
    return match?`<a href="${esc(match[2])}">${esc(match[1])} <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg></a>`:'';
  };
  const {render:rich, plainMentions, topicPreview, NEWS_CATEGORIES}=window.DragonForumFormat;
  const newsField=(value='site-updates')=>`<label>News category<select name="newsCategory" required>
    ${Object.entries(NEWS_CATEGORIES).map(([key,label])=>`<option value="${key}"${key===value?' selected':''}>${esc(label)}</option>`).join('')}
  </select></label>`;
  function updatePreview(topic) {
    if (!document.head) return;
    const head=document.head;
    if (!topic && !head.querySelector('link[rel="canonical"],meta[name="robots"]')) return;
    for (const tag of head.querySelectorAll('link[rel="canonical"],meta[property^="og:"],meta[name="twitter:card"],meta[name="description"],meta[name="robots"]')) tag.remove();
    if (topic?.hidden) head.insertAdjacentHTML('beforeend','<meta name="robots" content="noindex">');
    else if (topic) {
      const path=(newsPage?'/news/':'/forums/topic/')+topic.id;
      head.insertAdjacentHTML('beforeend',topicPreview(topic,location.origin,path).head);
    } else if (newsPage) head.insertAdjacentHTML('beforeend','<meta name="description" content="News from Dragon Ball OCG.">');
  }
  let editorLoading;
  function openEditor(form) {
    if (!form) return;
    if (window.DragonForumEditor) { window.DragonForumEditor.attach(form); return; }
    if (!editorLoading) {
      editorLoading = import('./editor.js?v=' + encodeURIComponent(pageKey || 'community'))
        .then(({createEditor}) => { window.DragonForumEditor = createEditor(window); })
        .finally(() => { editorLoading = null; });
    }
    return editorLoading.then(()=>{
      if (form.isConnected) window.DragonForumEditor.attach(form);
    }).catch(()=>{
      const status=form.querySelector('[data-status]');
      if (!form.isConnected || !status || status.querySelector('button')) return;
      status.textContent='Formatting tools could not load. ';
      const retry=document.createElement('button');
      retry.type='button'; retry.textContent='Try again';
      retry.onclick=()=>{status.textContent='';openEditor(form);};
      status.append(retry);
    });
  }
  root.addEventListener('focusin',event=>{
    const input=event.target;
    if(!input.matches('textarea[name="body"]'))return;
    if(input.form?.classList.contains('is-compact')){
      input.form.classList.remove('is-compact');
      input.removeAttribute('placeholder');
    }
    openEditor(input.form);
  });
  const removable=(post,d)=>d.isAdmin;
  const deleteButton=(post,d,kind)=>removable(post,d)?`<button type="button" class="forum-delete" data-delete="${kind}" data-id="${post.id}">Delete</button>`:'';
  let arenaReports;
  const reportTools=()=>import('./arena-reports.js?v='+encodeURIComponent(pageKey||'issues'));
  function openReports(options){
    // Use the original click's user activation for clipboard and downloads.
    if(arenaReports)return arenaReports.openArenaReports(options);
    const current=version;
    reportTools().then(module=>{
      if(current!==version)return;
      arenaReports=module;
      module.openArenaReports(options);
    }).catch(()=>{if(current===version)$('forum-error').textContent='Unable to load report tools. Please try again.';});
  }
  function reportIds(d){
    if(!d.authenticated||newsPage||!d.topic?.issue_status)return [];
    const ids=d.isAdmin?d.topic.admin_report_ids:d.topic.my_report_ids;
    return Array.isArray(ids)?ids.filter(id=>Number.isSafeInteger(id)&&id>0):[];
  }
  function reportActions(d){
    if(!reportIds(d).length)return '';
    return `<div class="forum-report-tools" data-nosnippet>
      <button type="button" data-arena-action="details" aria-haspopup="dialog">${d.isAdmin?'Match details':'My report'}</button>
      ${d.isAdmin?`<button type="button" data-arena-action="copy">Copy report</button>
      <button type="button" data-arena-action="download">Download JSON</button>`:''}
    </div>`;
  }
  const postActions=(post,d,kind)=>{
    if(newsPage && kind==='topic')return '';
    const solution=kind==='reply'&&!newsPage&&canWrite(d)&&d.myMemberId===d.topic.member_id&&
      post.member_id!==d.myMemberId&&!post.hidden&&!d.topic.hidden&&!d.topic.locked&&d.topic.category_id!==(d.announcementsCategoryId??4)
        ?`<button type="button" data-solution="${post.id}">${post.id===d.topic.solution_id?'Remove solution':'Mark as solution'}</button>`:'';
    const report=d.canPost&&!d.topic.hidden&&!post.hidden?`<button type="button" data-report="${kind}" data-id="${post.id}">Report</button>`:'';
    const edit=post.can_edit?`<button type="button" data-edit="${kind}" data-id="${post.id}">Edit post</button>`:'';
    let manage='';
    if(d.isAdmin||(kind==='topic'&&post.can_manage_topics)){
      manage=kind==='topic'?'<button type="button" id="manage-topic-toggle" aria-expanded="false" aria-controls="topic-management">Manage</button>':
        `<button type="button" data-reply="${post.id}" data-hidden="${post.hidden?0:1}">${post.hidden?'Restore':'Hide'}</button>`;
      manage+=deleteButton(post,d,kind);
    }
    return `<details class="forum-post-actions"><summary aria-label="Post actions" title="Post actions"><span class="forum-action-icon" aria-hidden="true"></span></summary>
      <div class="forum-action-menu" role="group" aria-label="Post actions">${kind==='topic'?reportActions(d):''}${report}<button type="button" data-share="${kind}" data-id="${post.id}">Share this post</button>${solution}${edit}${manage}</div></details>`;
  };
  const menuSelector='.forum-post-actions, .forum-sort';
  function closeMenus(except=null){root.querySelectorAll(menuSelector).forEach(menu=>{if(menu.open&&menu!==except)menu.open=false;});}
  // Fit the disclosure to the available side without scrolling the post away.
  function fitPostMenu(menu){
    const panel=menu.querySelector('.forum-action-menu');
    const button=menu.querySelector('summary').getBoundingClientRect();
    const header=document.querySelector('.site-header')?.getBoundingClientRect();
    const above=button.top-Math.max(0,header?.bottom||0)-12;
    const below=innerHeight-button.bottom-12;
    const up=panel.scrollHeight+2>below && above>below;
    menu.classList.toggle('opens-up',up);
    menu.style.setProperty('--menu-room',Math.max(60,Math.floor(up?above:below))+'px');
  }
  root.addEventListener('toggle',event=>{
    const menu=event.target;
    if(menu.open&&menu.matches('.forum-topic-page .forum-post-bar>.forum-post-actions'))fitPostMenu(menu);
  },true);
  window.addEventListener('resize',()=>{
    const menu=root.querySelector('.forum-topic-page .forum-post-bar>.forum-post-actions[open]');
    if(menu)fitPostMenu(menu);
  });
  document.addEventListener('click',event=>{
    const menu=event.target.closest(menuSelector);
    closeMenus(menu);
    if(menu&&event.target.closest('button')){menu.open=false;if(menu.contains(document.activeElement))menu.querySelector('summary').focus();}
  });
  root.addEventListener('keydown',event=>{
    const menu=event.target.closest(menuSelector);
    if(menu?.open&&event.key==='Escape'){
      event.preventDefault();
      event.stopPropagation(); // The mobile navigation also handles Escape.
      menu.open=false;
      menu.querySelector('summary').focus({preventScroll:true});
    }
  });
  document.addEventListener('focusin',event=>closeMenus(event.target.closest(menuSelector)));
  function editedNote(post,kind){
    if(!post.edited_at||post.edit_hidden||(kind==='topic'&&post.category_id===4))return '';
    const day=new Date(post.edited_at).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'});
    // Older posts only record a timestamp. The editor may have been a moderator.
    const byline=post.edited_by?` by <bdi>${esc(post.edited_by)}</bdi>`:'';
    return `<p class="forum-edited-note">
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
        <path d="M9.5 4.5H5a3.5 3.5 0 0 0-3.5 3.5v11A3.5 3.5 0 0 0 5 22.5h11a3.5 3.5 0 0 0 3.5-3.5v-4.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
        <path d="m16.5 3.7 3.8 3.8-8.6 8.6-4.1 1a.8.8 0 0 1-1-1l1-4.1Zm1.1-1.1L19 .9a2 2 0 0 1 2.8 0l1.3 1.3a2 2 0 0 1 0 2.8l-1.7 1.4Z"/>
      </svg>
      <span>Edited <time datetime="${esc(post.edited_at)}" title="${esc(date(post.edited_at))}">${day}</time>${byline}</span>
    </p>`;
  }
  function postHeader(post,d,kind){
    const name=`<a class="forum-post-bar-author" href="/forums/#member/${encodeURIComponent(post.member_id)}">${esc(post.author)}</a>`;
    const avatar=author(post,{avatarOnly:true});
    const actions=postActions(post,d,kind);
    const role=window.DragonForum.staffLabel(post.member_group);
    const badge=role?`<span class="forum-role-badge">${role}</span>`:'';
    // The legacy News article has its own two-column layout.
    if(newsPage){
      return `<header class="forum-post-bar">${name}<div class="forum-post-meta"><span class="forum-post-date">${topicDate(post.created_at,'Posted ')}</span>${actions}</div></header><aside class="forum-post-author">${avatar}<div class="forum-author-stats">${stat('posts',post.post_count,'posts')}</div>${badge}</aside>`;
    }
    const posted=new Date(post.created_at).toLocaleString('en-US',{month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
    return `<header class="forum-post-bar">
      <div class="forum-post-author">
        ${avatar}
        <div class="forum-post-byline">
          <div class="forum-post-name">${name}${badge}</div>
          <time class="forum-post-date" datetime="${esc(post.created_at)}">${esc(posted)}</time>
          ${kind==='reply'&&post.hidden?'<span class="issue-badge">Hidden</span>':''}
        </div>
      </div>
      ${actions}
    </header>`;
  }
  function manageTopic(post,d){
    if(!d.isAdmin&&!post.can_manage_topics)return '';
    const controls=d.isAdmin?['pinned','locked','hidden']:['pinned','locked'];
    return `<section id="topic-management" class="forum-management" hidden><h3>Manage discussion</h3>
      <form id="moderate-topic" class="issue-form">
        ${d.isAdmin?`<label>Category<select name="categoryId">${options(d.categories,post.category_id)}</select></label>`:''}
        <div class="forum-controls">${controls.map(k=>`<label><input type="checkbox" name="${k}" ${post[k]?'checked':''}>${k[0].toUpperCase()+k.slice(1)}</label>`).join('')}</div>
        ${status}<button class="forum-management-save">Save changes</button>
      </form></section>`;
  }
  const postHtml=(post,d,kind)=>`<article class="forum-post" id="${kind}-${post.id}">${postHeader(post,d,kind)}<div class="forum-post-main">${kind==='topic'?manageTopic(post,d):''}
    ${kind==='reply'?`<span class="solution-badge" ${d.topic.solution_id===post.id?'':'hidden'}>✓ Solution</span>`:''}
    <div class="forum-rich">${rich(post.body)}</div>${kind==='topic'?`<div data-release-link>${releaseLink(post)}</div>`:''}<div data-edited-note>${editedNote(post,kind)}</div>${socialFooter(post,d,kind)}</div></article>`;
  const postUrl=(kind,id,topicId)=>location.origin+'/forums/topic/'+topicId+(kind==='reply'?'?reply='+id:'');
  const quoteControls=(post,kind)=>`<div class="forum-quote-controls">
    <button type="button" data-multiquote="${kind}" data-id="${post.id}" aria-label="Select post by ${esc(post.author)} to quote" aria-pressed="false"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path class="quote-plus" d="M10 3v14M3 10h14"/><path class="quote-check" d="m3 10 4.5 4.5L17 5"/></g></svg></button>
    <button type="button" data-quote="${kind}" data-id="${post.id}"><svg viewBox="0 0 20 16" width="15" height="12" fill="currentColor" aria-hidden="true"><path d="M8 1C3.6 2.6 1 5.7 1 10v4h7V7H5c.3-1.9 1.6-3.3 3.8-4.2Zm10 0c-4.4 1.6-7 4.7-7 9v4h7V7h-3c.3-1.9 1.6-3.3 3.8-4.2Z"/></svg> Quote</button></div>`;
  // Keep the same art in the 32px picker and the smaller badges below each post.
  const reactions = {
    like:['Like',120,`
      <circle cx="60" cy="60" r="58" fill="#2678a6" stroke="#195e83" stroke-width="4"/>
      <path d="M60.5 96 29 65Q23 59 23 52V49C23 37 30 31 41 31Q50 31 60.5 40.5 71 31 80 31C91 31 98 37 98 49V52Q98 59 92 65Z"/>`],
    thanks:['Thanks',120,`
      <circle cx="60" cy="60" r="58" fill="#9c62ad" stroke="#764388" stroke-width="4"/>
      <path d="M42 41H28Q25 41 25 46C25 57 37 64 48 64M78 41H92Q95 41 95 46C95 57 83 64 72 64" fill="none" stroke="white" stroke-width="5.5"/>
      <path d="M40 32Q40 26 46 26H74Q80 26 80 32C80 52 77 63 69 68L66 71Q65 73 65 77Q65 84 72 84C77 84 80 87 80 92Q80 95 77 95H43Q40 95 40 92C40 87 43 84 48 84Q55 84 55 77Q55 73 54 71L51 68C43 63 40 52 40 32Z"/>`],
    haha:['Haha',120,`
      <circle cx="60" cy="60" r="58" fill="#ffcd23" stroke="#92711e" stroke-width="4"/>
      <path d="M24 40Q34 27 40 27T56 40M64 40Q74 27 80 27T96 40" fill="none" stroke="#322312" stroke-width="5.5" stroke-linecap="round"/>
      <path fill="#322312" d="M17 64Q15 55 27 58Q60 64 93 58Q105 55 103 64C99 91 81 107 60 107S21 91 17 64Z"/>
      <path fill="#ff5559" d="M25 86Q60 80 95 86C86 100 74 107 60 107S34 100 25 86Z"/>`],
    agree:['Agree',660,`
      <circle cx="330" cy="330" r="330" fill="#659f43"/>
      <path d="M163 313H225V252H266V313H328V355H266V416H225V355H163ZM368 273C397 262 426 241 435 213H472V450H426V280Q402 303 368 314Z"/>`],
    celebrate:['Celebrate',100,`
      <circle cx="50" cy="50" r="47.4" stroke="#f5b700" stroke-width="5" fill="#1b2a4a"/>
      <text text-anchor="middle" dominant-baseline="central" font-size="56" font-family="Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, emoji, sans-serif" x="50" y="50">🎉</text>`]
  };
  function reactionIcon(key){
    const [,size,art]=reactions[key];
    return `<svg aria-hidden="true" viewBox="0 0 ${size} ${size}" width="32" height="32" fill="white">${art}</svg>`;
  }
  const myReaction=post=>post.reaction ?? (post.liked?'like':null);
  function reactionContent(post,d,kind){
    const selected=myReaction(post);
    const badges=Object.keys(reactions).filter(key=>post.reaction_counts
      ?post.reaction_counts[key]>0:post.reactions?.includes(key)||selected===key);
    const count=post.like_count||badges.length;
    const people=(post.reactors||[]).slice(0,3);
    const extra=count-people.length;
    const names=people.map((person,i)=>{
      const separator=!i?'':i===people.length-1&&!extra?' and ':', ';
      return separator+`<button type="button" data-reactor="${esc(person.member_id)}" aria-haspopup="dialog">${esc(person.author)}</button>`;
    }).join('');
    const target=`data-kind="${kind}" data-id="${post.id}" aria-haspopup="dialog"`;
    const others=extra>0?` <span>and <button type="button" class="reaction-others" ${target} data-breakdown="">${extra} ${extra===1?'other':'others'}</button></span>`:'';
    const preview=names?`<span class="reaction-people">${names}${others}</span>`:'';
    function pill(keys,n){
      const label=keys.map(key=>reactions[key][0]).join(', ');
      return `<button type="button" class="reaction-summary" ${target} data-breakdown="${keys.length===1?keys[0]:''}"
        aria-label="See who reacted to this (${n}): ${label}" title="See who reacted to this">
        <span class="reaction-pill"><span class="reaction-badges">${keys.map(reactionIcon).join('')}</span>${n}</span>
      </button>`;
    }
    // Cached topic responses from before per-type counts only have the total.
    const totals=post.reaction_counts?badges.map(key=>pill([key],post.reaction_counts[key])).join('')
      :badges.length?pill(badges,count):'';
    const own=d.myMemberId&&d.myMemberId===post.member_id;
    const blocked=!d.authenticated?'Sign in to react':
      !d.canPost||post.hidden||d.topic.hidden?'Reactions unavailable':'';
    const label=blocked||(selected?'Change reaction ('+reactions[selected][0]+')':'React to this post');
    const picker=own?'':`
      <button type="button" class="reaction-trigger" data-react="${kind}" data-id="${post.id}" aria-label="${label}" title="${label}" aria-expanded="false" ${blocked?'disabled':''}>
        <svg class="reaction-ball" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" fill="currentColor">
          <circle cx="9" cy="9" r="8" fill="none" stroke="currentColor" stroke-width="1.75"/>
          <path d="M9 3.6 10.55 7l3.7.42-2.74 2.54.74 3.65L9 11.76l-3.25 1.85.74-3.65-2.74-2.54L7.45 7Z"/>
        </svg>
        <svg width="7" height="4" viewBox="0 0 7 4" aria-hidden="true" fill="currentColor"><path d="M.6 0h5.8q1 0 .3.8L4 3.7q-.5.6-1 0L.3.8Q-.4 0 .6 0Z"/></svg>
      </button>`;
    return preview+(totals||picker?`<span class="reaction-totals">${totals}${picker}</span>`:'');
  }

  const reactionControl=(post,d,kind)=>`<div class="post-reactions">${reactionContent(post,d,kind)}</div>`;

  // A single menu lives outside post cards so it can open past their clipped edges.
  let reactionMenu;
  function closeReactions(restore=false){
    if(!reactionMenu)return;
    const {menu,trigger,events}=reactionMenu;
    reactionMenu=null;
    events.abort();
    menu.remove();
    trigger.setAttribute('aria-expanded','false');
    trigger.removeAttribute('aria-controls');
    if(restore&&trigger.isConnected)trigger.focus({preventScroll:true});
  }
  function openReactions(trigger,post,d){
    if(reactionMenu?.trigger===trigger)return closeReactions(true);
    closeReactions();
    const menu=document.createElement('div'),events=new AbortController();
    reactionMenu={trigger,menu,events};
    menu.id='reaction-picker';
    menu.setAttribute('role','group');
    menu.setAttribute('aria-label','Choose a reaction');
    const selected=myReaction(post);
    menu.innerHTML=Object.entries(reactions).map(([key,[label]])=>
      `<button type="button" data-choice="${key}" aria-pressed="${selected===key}">${reactionIcon(key)}${label}</button>`
    ).join('')+(selected?'<button type="button" data-choice="">Remove reaction</button>':'');
    trigger.setAttribute('aria-expanded','true');
    trigger.setAttribute('aria-controls',menu.id);
    document.body.append(menu);
    function position(){
      const box=trigger.getBoundingClientRect();
      if(!trigger.isConnected||box.bottom<=0||box.top>=innerHeight)return closeReactions();
      const below=innerHeight-box.bottom-12,above=box.top-12;
      const up=below<menu.scrollHeight+2&&above>below;
      menu.style.maxHeight=Math.max(44,up?above:below)+'px';
      menu.style.top=(up?box.top-menu.offsetHeight-4:box.bottom+4)+'px';
      menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,box.right-menu.offsetWidth+6))+'px';
    }
    position();
    const buttons=[...menu.querySelectorAll('button')];
    const outside=event=>{if(!menu.contains(event.target)&&!trigger.contains(event.target))closeReactions();};
    const options={signal:events.signal,capture:true};
    document.addEventListener('pointerdown',outside,options);
    document.addEventListener('focusin',outside,options);
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();closeReactions(true);
      }else if(['ArrowUp','ArrowDown','Home','End'].includes(event.key)){
        event.preventDefault();
        const next=buttons.indexOf(document.activeElement)+(event.key==='ArrowDown'?1:-1);
        buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:(next+buttons.length)%buttons.length].focus();
      }else if(event.key==='Tab'&&document.activeElement===(event.shiftKey?buttons[0]:buttons.at(-1))){
        // Continue in document order at the original post.
        closeReactions(true);
      }
    },options);
    window.addEventListener('resize',position,options);
    window.addEventListener('scroll',position,options);
    (menu.querySelector('[aria-pressed=true]')||buttons[0]).focus({preventScroll:true});
    menu.onclick=async event=>{
      const button=event.target.closest('button');
      if(!button)return;
      const kind=trigger.dataset.react,choice=button.dataset.choice||null;
      closeReactions(true);
      trigger.setAttribute('aria-busy','true');
      try{
        const result=await api({},{action:'react',kind,id:post.id,reaction:choice});
        if(!trigger.isConnected)return;
        Object.assign(post,result);
        const group=trigger.closest('.post-reactions');
        const focused=document.activeElement===trigger;
        group.innerHTML=reactionContent(post,d,kind);
        if(choice)group.querySelector(`[data-breakdown="${choice}"] .reaction-pill`)?.classList.add('reaction-added');
        if(focused)group.querySelector('[data-react]').focus({preventScroll:true});
      }catch(error){
        if(trigger.isConnected){$('forum-error').textContent=error.message;$('forum-error').focus();}
      }finally{trigger.removeAttribute('aria-busy');}
    };
  }

  function bindSolutions(d){
    const controls=root.querySelectorAll('[data-solution]');
    for(const button of controls)button.onclick=async()=>{
      const id=Number(button.dataset.solution);
      controls.forEach(b=>b.disabled=true);
      try{
        const result=await api({},{action:'solution',id,accepted:d.topic.solution_id!==id});
        if(!button.isConnected)return;
        d.topic.solution_id=result.solution_id;
        for(const control of controls){
          const accepted=Number(control.dataset.solution)===result.solution_id;
          control.textContent=accepted?'Remove solution':'Mark as solution';
          control.closest('.forum-post').querySelector('.solution-badge').hidden=!accepted;
        }
      }catch(error){
        if(button.isConnected){$('forum-error').textContent=error.message;$('forum-error').focus();}
      }finally{controls.forEach(b=>b.disabled=false);}
    };
  }
  const socialFooter=(post,d,kind)=>`<footer class="forum-post-footer">${!newsPage&&canReply(d)?quoteControls(post,kind):''}${reactionControl(post,d,kind)}</footer>`;
  function bindSocial(d){
    bindSolutions(d);
    root.querySelectorAll('.post-reactions').forEach(group=>group.onclick=async event=>{
      const detail=event.target.closest('[data-reactor],[data-breakdown]');
      if(detail){
        if(detail.hasAttribute('aria-busy'))return;
        detail.setAttribute('aria-busy','true');
        try{
          const {showReactorProfile,showReactionList}=await import('./reaction-details.js?v=20270102-staff-star');
          if(!detail.isConnected||document.querySelector('dialog[open]'))return;
          if(detail.dataset.reactor)return showReactorProfile(detail.dataset.reactor,detail);
          showReactionList(detail,detail.dataset.kind,detail.dataset.id,reactions,reactionIcon);
        }catch{
          $('forum-error').textContent='Could not open reactions. Please try again.';
          $('forum-error').focus();
        }finally{detail.removeAttribute('aria-busy');}
        return;
      }
      const trigger=event.target.closest('[data-react]');
      if(!trigger||trigger.disabled||trigger.hasAttribute('aria-busy'))return;
      const post=trigger.dataset.react==='topic'?d.topic:d.replies.find(r=>String(r.id)===trigger.dataset.id);
      if(post)openReactions(trigger,post,d);
    });
    root.querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>openReport(b));
    root.querySelectorAll('[data-share]').forEach(button=>button.onclick=async()=>{
      const kind=button.dataset.share;
      const url=newsPage&&kind==='topic'?location.origin+'/news/'+d.topic.id:postUrl(kind,button.dataset.id,d.topic.id);
      const title=d.topic.title;
      if(!newsPage){
        try{
          const {openShareSheet}=await import('./share-sheet.js?v='+encodeURIComponent(pageKey||'20261224-mobile-topics'));
          if(button.isConnected)openShareSheet({url,title,trigger:button});
          return;
        }catch{} // Keep native sharing usable if the share panel cannot load.
      }
      try{
        if(navigator.share)await navigator.share({title,url});
        else if(navigator.clipboard){await navigator.clipboard.writeText(url);button.title='Link copied';}
        else window.prompt('Copy this post link',url);
      }catch(e){if(e.name!=='AbortError')window.prompt('Copy this post link',url);}
    });
  }
  function openReport(button){
    const trigger=button.closest('details').querySelector('summary');
    const dialog=document.createElement('dialog');
    dialog.className='forum-dialog forum-report-dialog';
    dialog.setAttribute('aria-labelledby','report-title');
    dialog.innerHTML=`<form>
      <header><h2 id="report-title">Report</h2><button type="button" data-close aria-label="Close report">×</button></header>
      <div class="forum-report-fields"><div class="forum-report-input">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.8 8.3 10 10 0 0 1-4-.9L3 21l1.6-4.5A7.6 7.6 0 0 1 3 11.5a9 8.3 0 0 1 18 0Z"/></svg>
        <textarea aria-label="Report message (optional)" name="message" rows="2" maxlength="1000" placeholder="Optionally enter a message with your report."></textarea></div>
        <p data-status class="issue-error" role="alert" tabindex="-1"></p></div>
      <footer><button type="submit">Submit Report</button></footer></form>`;
    root.append(dialog);
    const form=dialog.querySelector('form');
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.onclose=()=>{dialog.remove();if(trigger.isConnected)trigger.focus();};
    dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
    bindPost(form,f=>({action:'report',kind:button.dataset.report,id:button.dataset.id,message:f.message}),()=>{
      dialog.querySelector('.forum-report-fields').innerHTML='<p role="status">Your report was sent to the moderation team.</p>';
      const done=document.createElement('button');
      done.type='button';done.textContent='Done';done.onclick=()=>dialog.close();
      form.querySelector('footer').replaceChildren(done);done.focus();
    });
    dialog.showModal();
  }
  function bindDeletes(d){root.querySelectorAll('[data-delete]').forEach(button=>button.onclick=async()=>{
    const kind=button.dataset.delete;
    if(!confirm(kind==='topic'?'Delete this discussion and all its replies? This cannot be undone.':'Delete this reply? This cannot be undone.'))return;
    button.disabled=true;
    try{await api({},{action:kind+'Delete',id:button.dataset.id});if(kind==='topic')location.assign(newsPage?'/':'/forums/#list?category='+d.topic.category_id);else await load();}catch(e){$('forum-error').textContent=e.message;$('forum-error').focus();button.disabled=false;}
  });}
  function bindEdits(d){root.querySelectorAll('[data-edit]').forEach(button=>button.onclick=()=>{
    const kind=button.dataset.edit,post=kind==='topic'?d.topic:d.replies.find(r=>String(r.id)===button.dataset.id);
    if(!post)return;
    const article=button.closest('article');
    const panel=article.querySelector('.forum-post-main,.news-comment-body');if(panel.querySelector('.forum-edit-form'))return;
    const management=panel.querySelector('#topic-management');
    if(management&&!management.hidden){
      management.hidden=true;
      $('manage-topic-toggle').setAttribute('aria-expanded','false');
    }
    panel.querySelector('[data-edit-saved]')?.remove();
    const body=panel.querySelector('.forum-rich');body.hidden=true;
    button.hidden=true;
    const form=document.createElement('form');form.className='issue-form forum-edit-form';
    form.innerHTML=`${kind==='topic'?`<label class="forum-title-field">Title<input name="title" minlength="${post.deck?1:5}" maxlength="160" required value="${esc(post.title)}"></label>`:''}<label>Message<textarea name="body" minlength="2" maxlength="10000" rows="8" required>${esc(post.body)}</textarea></label>${post.deck?'<p class="issue-note">This edits the forum post only. The linked deck and its cards will stay unchanged.</p>':''}${kind==='topic'&&d.isAdmin&&post.category_id===4?newsField(post.news_category ?? 'site-updates')+releaseField(post.github_release_url):''}${d.isStaff&&!(kind==='topic'&&post.category_id===4)?'<label class="forum-hide-edit"><input type="checkbox" name="hideEdit">Hide the “Edited” note for this change</label>':''}${status}<div class="issue-form-actions"><button type="button" data-cancel-edit>Cancel</button><button class="issue-primary">Save changes</button></div>`;
    body.after(form);openEditor(form);
    form.elements[kind==='topic'?'title':'body'].focus();
    function closeEditor(){
      form.remove();body.hidden=false;
      button.hidden=false;
      (button.closest('.forum-post-actions')?.querySelector('summary')||button).focus();
    }
    form.querySelector('[data-cancel-edit]').onclick=closeEditor;
    bindPost(form,f=>({...f,hideEdit:f.hideEdit==='on',action:kind+'Edit',id:post.id}),async result=>{
      Object.assign(post,Object.fromEntries(new FormData(form)),{edited_at:result.edited_at,edited_by:result.edited_by,edit_hidden:result.edit_hidden});
      if(result.body!==undefined)post.body=result.body;
      if(result.title!==undefined)post.title=result.title;
      if(post.deck)post.deck_body_override=result.deck_body_override;
      panel.querySelector('[data-edited-note]').innerHTML=editedNote(post,kind);
      if(kind==='topic'&&d.isAdmin&&post.category_id===4){post.news_category=post.newsCategory;post.github_release_url=post.releaseUrl;panel.querySelector('[data-release-link]').innerHTML=releaseLink(post);}
      const message=body.querySelector('[data-deck-message]')||body;
      message.innerHTML=rich(post.body);
      if(post.deck)message.hidden=!post.deck_body_override;
      closeEditor();
      if(kind==='topic'){updatePreview(post);root.querySelector('.forum-topic-name').textContent=post.title;if(!newsPage)root.querySelector('.forum-breadcrumbs [aria-current=page]').textContent=post.title;document.title=post.title+(newsPage?' | News':' | Forums')+' | Dragon Ball OCG';}
      const saved=document.createElement('p');saved.className='issue-note';saved.setAttribute('role','status');saved.textContent='Changes saved.';panel.querySelector('[data-edit-saved]')?.remove();saved.dataset.editSaved='1';body.after(saved);
    });
  });}
  const searchIcon='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>';
  function forumNavigation(d,category=null,title='',section=d.section){
    const forum=category&&(d.categories||[]).find(c=>c.id===category.id)||category;
    section=section||(d.sections||[]).find(s=>s.id===forum?.section_id);
    const crumbs=[{name:'Home',href:'/forums/'}];
    if(section)crumbs.push({name:section.name,href:'/forums/#section/'+section.id});
    const parent=forum?.parent_id&&d.categories.find(c=>c.id===forum.parent_id);
    if(parent)crumbs.push({name:parent.name,href:'/forums/#list?category='+parent.id});
    if(forum)crumbs.push({name:forum.name,href:'/forums/#list?category='+forum.id});
    if(title)crumbs.push({name:title});
    const guest=!d.authenticated && !(title==='Search' && !forum);
    return `${guest?`<p class="issue-note forum-sign-in-note">${note(d)}</p>`:''}<div class="forum-navigation-row"><nav class="forum-breadcrumbs" aria-label="Forum breadcrumb">${crumbs.map((c,i)=>`${i?'<span aria-hidden="true">&gt;</span>':''}${i===crumbs.length-1?`<span aria-current="page">${esc(c.name)}</span>`:`<a href="${c.href}">${esc(c.name)}</a>`}`).join('')}</nav>${!guest?'':`<a href="/forums/#search${forum?'?category='+forum.id:''}" class="forum-search-toggle" aria-label="Forum Search">${searchIcon}</a>`}</div>`;
  }
  // Use the seeded forum IDs even when staff rename a board.
  const deckForumId=2;
  const newDeckUrl='/decks/?view=builder&new=1';
  const allowsTopics=(d,c)=>!c.archived&&(d.isAdmin||(!c.read_only&&c.id!==(d.announcementsCategoryId??4)));
  const creationUrl=c=>c.id===deckForumId?newDeckUrl:'/forums/#list?category='+c.id+'&new=1';
  function newTopicButton(d,category,inTopic=false){
    if(category&&!allowsTopics(d,category))return '';
    const bug=category?.is_issue_forum,deck=category?.id===deckForumId;
    const signIn=bug&&!d.authenticated&&d.postingOpen;
    if(!signIn&&(!d.authenticated||!canWrite(d)))return '';
    const label=bug?alertIcon+(signIn?'Sign in to report an error':'Report an error')
      :deck?deckIcon+'New Deck':composeIcon+'Start new topic';
    if(inTopic||deck||signIn){
      const href=signIn?'/account/?next='+encodeURIComponent(creationUrl(category)):creationUrl(category);
      const attrs=inTopic?`class="forum-create-link"${bug||deck?'':' data-start-topic'}`:'id="new-topic" class="forum-start-topic"';
      return `<a ${attrs} href="${esc(href)}">${label}</a>`;
    }
    return `<button type="button" id="new-topic" class="forum-start-topic">${label}</button>`;
  }
  const forumName=(c,childActivity=false)=>esc(c.name)+(c.has_new||childActivity?'&nbsp;<span class="latest-new">New</span>':'');
  function subforums(categories,parentId){
    const children=categories.filter(c=>c.parent_id===parentId);
    if(!children.length)return '';
    return `<nav class="issue-results forum-subforums" aria-label="Subforums">${children.map(c=>`
      <a class="issue-row forum-subforum" href="#list?category=${c.id}">
        <img src="/favicon.svg?v=20261029-optical-star" width="34" height="34" alt="">
        <span class="issue-row-main"><strong>${forumName(c)}</strong>${c.archived?' <span class="issue-badge">Archived</span>':''}
          ${c.description?`<span class="issue-note">${esc(c.description)}</span>`:''}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
      </a>`).join('')}</nav>`;
  }
  function issueCount({total,page,pageSize,totalPages}){
    if(!Number.isInteger(total)||!pageSize)return '';
    const first=(page-1)*pageSize+1,last=Math.min(page*pageSize,total);
    const range=totalPages>1?(first===last?first:first+'–'+last)+' of ':'';
    return `<span class="forum-issue-count" role="status"><strong>${range}${total} ${total===1?'issue':'issues'}</strong> <span>${pageSize} per page</span></span>`;
  }
  function forumHeader(d,category,title,description){
    const statusFilter=category?.is_issue_forum
      ? '<select id="issue-filter" aria-label="Filter by issue status"><option value="">All statuses</option>'+
        Object.entries(issueStatuses).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')+'</select>' : '';
    const historyButton=statusFilter&&d.authenticated
      ? `<button type="button" id="report-history" aria-haspopup="dialog">${d.isAdmin?'Report history':'My reports'}</button>`:'';
    const newTopic=statusFilter+(statusFilter?issueCount(d):'')+historyButton+newTopicButton(d,category);
    const heading=`<h2>${esc(title)}</h2>`;
    const summary=description?`<p>${esc(description)}</p>`:'';
    if(!category)return `<header class="issue-card forum-list-heading"><div class="forum-list-title-row">${heading}${newTopic}</div>${summary}</header>`;
    return `<header class="issue-card forum-list-heading forum-category-heading">
      <div class="forum-list-title-row">
        <div class="forum-category-copy">${heading}${summary}</div>
        ${followButton('category',d,d.categoryFollow||{})}
      </div>
      ${subforums(d.categories,category.id)}
      ${newTopic?`<div class="forum-category-follow-row">${newTopic}</div>`:''}
    </header>`;
  }
  const memberStatistics=d=>`<section class="issue-results forum-member-statistics" aria-labelledby="member-statistics-heading"><div class="forum-section-title"><h2 id="member-statistics-heading">Member Statistics</h2></div><div class="forum-member-statistics-body"><dl class="forum-community-totals">${[['members','Total Members'],['topics','Topics'],['posts','Posts']].map(([key,label])=>`<div><dt>${label}</dt><dd>${(Number(d.stats?.[key])||0).toLocaleString()}</dd></div>`).join('')}</dl><div class="forum-newest-member">${d.newestMember?`<a class="forum-newest-avatar" href="#member/${encodeURIComponent(d.newestMember.member_id)}" aria-label="${esc(d.newestMember.author)}">${window.DragonIssueMedia.avatar(d.newestMember.author,d.newestMember.avatar_url,d.newestMember.avatar_color)}</a><div><p class="forum-newest-label">Newest Member</p><a class="forum-newest-name" href="#member/${encodeURIComponent(d.newestMember.member_id)}">${esc(d.newestMember.author)}</a><p class="issue-note">Joined <time datetime="${esc(d.newestMember.created_at)}">${date(d.newestMember.created_at)}</time></p></div>`:'<p class="issue-note">No members yet.</p>'}</div></div></section>`;
  // New, renamed or admin-defined boards keep a discussion icon by default.
  const boardIcons={
    talk:'M21 11.5a9 9 0 0 1-13 8.1L3 21l1.4-5.1A9 9 0 1 1 21 11.5Z',
    announce:'M3 10h4l12-5v14L7 14H3Z M7 10v4m-2 0 2 6h3l-2-5m14-5v4',
    cards:'M10 4h9a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM6 6l-4 1 3 14h1m6-8 2.5-3.5L17 13l-2.5 3Z',
    help:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0Zm-12.4-3a3 3 0 1 1 4.1 2.8c-1 .5-1.2.9-1.2 2.1M12 17h.01',
    users:'M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 20v-1c0-3 3-4.5 8-4.5s8 1.5 8 4.5v1M18 5a3.5 3.5 0 0 1 0 6m2 4c2 1 2 2 2 4',
    flag:'M5 21V4m0 0c5-5 9 5 15 0v10c-6 5-10-5-15 0',
    coffee:'M3 7h14v7a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6ZM17 8h2a3 3 0 0 1 0 6h-2M6 2v2m4-2v2m4-2v2',
  };
  function boardIcon(c){
    const type=c.is_issue_forum?'flag':c.id===4?'announce':c.id===2?'cards':
      /introduc|welcome/i.test(c.name)?'users':/off[ -]?topic/i.test(c.name)?'coffee':
      /feedback|issues/i.test(c.name)?'flag':/questions|rulings/i.test(c.name)?'help':'talk';
    return `<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${boardIcons[type]}"/></svg>`;
  }
  function sectionTitle(name){
    const art=name==='Dragon Ball OCG'?'ocg':name==='Community'?'people':null;
    return art?`<img src="/assets/news/ocg-r03/${art}.svg" alt="${esc(name)}" width="${art==='ocg'?417:287}" height="60">`:esc(name);
  }
  const categoryRow=(c,childActivity)=>`<article class="forum-category"><div class="forum-category-icon" aria-hidden="true">${boardIcon(c)}</div><div class="forum-category-main"><h3><a href="#list?category=${c.id}">${forumName(c,childActivity)}</a>${c.archived?' <span class="issue-badge">Archived</span>':''}</h3><p>${esc(c.description)}</p></div><div class="forum-category-count"><strong>${c.topic_count+c.reply_count}</strong><span>posts</span></div>${c.latest_id?`<div class="forum-latest forum-category-activity"><a href="/forums/topic/${c.latest_id}" title="${esc(c.latest_title)}">${esc(c.latest_title)}</a><span>${date(c.latest_at)}</span></div>`:'<span class="issue-note forum-category-activity">No discussions yet</span>'}</article>`;
  function categoriesView(d){
    const activeParents=new Set(d.categories.filter(c=>c.parent_id&&c.has_new).map(c=>c.parent_id));
    const groups=d.section?[d.section]:(d.sections||[{id:1,name:'Dragon Ball OCG'}]);
    if(d.section)document.title=d.section.name+' | Forums | Dragon Ball OCG';
    const heading=d.section||!pageActions?forumHeader(d,null,d.section?.name||'Forums',d.section?.description):'';
    if(!d.section)directoryActions(d);
    root.innerHTML=`${d.section?forumNavigation(d):''}${heading}${d.authenticated&&note(d)?`<p class="issue-note">${note(d)}</p>`:''}<div id="forum-list" class="forum-sections">${groups.map(section=>{
      const forums=d.categories.filter(c=>!c.parent_id&&(c.section_id||1)===section.id);
      return `<section class="issue-results forum-group" aria-label="${esc(section.name)}">${d.section?'':`<div class="forum-section-title"><h2><a class="forum-section-link" href="#section/${section.id}">${sectionTitle(section.name)}</a></h2>${section.description?`<p class="forum-section-description">${esc(section.description)}</p>`:''}</div>`}${forums.map(c=>categoryRow(c,activeParents.has(c.id))).join('')||'<p class="forum-section-empty issue-note">No forums in this section yet.</p>'}</section>`;
    }).join('')}</div>${d.section?'':memberStatistics(d)}`;
    if($('new-topic'))$('new-topic').onclick=()=>newTopic(d);
  }
  const options=(cats,value,filter=false,admin=false)=>cats.filter(c=>!filter||(!c.archived&&(c.id!==4&&!c.read_only||admin))).map(c=>`<option value="${c.id}" ${Number(value)===c.id?'selected':''}>${esc(c.name)}${c.archived?' (archived)':''}</option>`).join('');
  const pager=(data,link)=>{
    if(!data.totalPages)return `<nav class="issue-pagination" aria-label="Discussion pages">${data.page>1?`<a href="${link(data.page-1)}">← Previous</a>`:''}<span>Page ${data.page}</span>${data.hasMore?`<a href="${link(data.page+1)}">Next →</a>`:''}</nav>`;
    if(data.totalPages<=1)return '';
    const current=Number(data.page),total=Number(data.totalPages);
    const pageLink=(p,label,description,style='')=>`<a href="${esc(link(p))}" aria-label="${description}"${style?` class="${style}"`:''}${p===current?' aria-current="page"':''}>${label}</a>`;
    // Match the Card Library window, keeping both ends reachable on long lists.
    const start=Math.max(1,Math.min(current-1,total-2));
    const numbers=[];
    let last=0;
    for(const p of new Set([1,start,start+1,Math.min(total,start+2),total])){
      if(p>last+1)numbers.push('<span class="forum-page-gap" aria-hidden="true">…</span>');
      numbers.push(pageLink(p,p,'Page '+p));
      last=p;
    }
    const previous=current>1?pageLink(current-1,'Previous','Previous page','forum-page-prev'):'<span aria-disabled="true">Previous</span>';
    const next=current<total?pageLink(current+1,'Next','Next page','forum-page-next'):'<span aria-disabled="true">Next</span>';
    return `<nav class="forum-pagination" aria-label="Topic pages">
      <div class="forum-page-links">${previous}${numbers.join('')}${next}</div>
      <label class="forum-page-select"><span>Page ${current} of ${total}</span><select aria-label="Go to topic page">${Array.from({length:total},(_,i)=>`<option value="${esc(link(i+1))}" ${i+1===current?'selected':''}>Page ${i+1} of ${total}</option>`).join('')}</select></label>
    </nav>`;
  };
  root.addEventListener('change',event=>{if(event.target.matches('.forum-page-select select'))location.hash=event.target.value;});
  const status='<p data-status class="issue-error" role="alert" tabindex="-1"></p>';
  const canWrite=d=>d.canPost&&(d.postingOpen||d.isAdmin);
  const note=d=>!d.authenticated?`<a href="/account/?next=${encodeURIComponent(location.pathname+location.search+location.hash)}">Sign in</a> to join the conversation.`:!d.canPost?'Posting is disabled for your account.':!d.postingOpen?'The forum is temporarily read-only.':'';
  function bindPost(form,data,success,settled){
    form?.addEventListener('submit',async event=>{
      event.preventDefault();
      if(!form.reportValidity()||form.dataset.busy)return;
      await submit(form,async()=>{
        const result=await api({},data(Object.fromEntries(new FormData(form))));
        await success(result);
      });
      settled?.();
    });
  }
  function bugReport({title,categoryId,body,expected,steps}){
    if(body.trim().length<2||expected.trim().length<2)throw Error('Describe what happened and what you expected.');
    const sections=['**What happened**\n'+body.trim(),'**Expected result**\n'+expected.trim()];
    if(steps.trim())sections.push('**Steps to reproduce**\n'+steps.trim());
    return {action:'topic',categoryId,title,body:sections.join('\n\n')};
  }
  function createTopicData(fields,bug,autoTopic){
    const {followTopic,...data}=fields;
    const post=bug?bugReport(data):{...data,action:newsPage?'news':'topic'};
    if(followTopic==='on'||autoTopic)post.followTopic=followTopic==='on';
    return post;
  }
  function newTopic(d,{returnHome=false}={}){
    if($('new-topic-form')||!canWrite(d))return;
    const categoryId=newsPage?d.announcementsCategoryId:d.selectedCategory;
    if(!categoryId){
      if($('choose-topic-category'))return;
      const chooser=document.createElement('section');chooser.id='choose-topic-category';chooser.className='issue-card';chooser.innerHTML='<h2>Choose a category</h2><div class="forum-category-choices">'+d.categories.filter(c=>allowsTopics(d,c)).map(c=>`<a href="${esc(creationUrl(c))}">${esc(c.name)}${c.id===deckForumId?' · New Deck':''}</a>`).join('')+'</div>';$('forum-list').before(chooser);return;
    }

    const category=newsPage?null:d.categories.find(c=>c.id===categoryId);
    if(newsPage?!d.isAdmin:!category||!allowsTopics(d,category))return;
    if(categoryId===deckForumId){location.replace(newDeckUrl);return;}
    const bug=category?.is_issue_forum;
    const heading=bug?'Report an error':newsPage?'Publish news':'New discussion';
    const section=document.createElement('section');
    section.className='issue-card';
    section.innerHTML=`<form id="new-topic-form" class="issue-form${bug?' forum-bug-form':''}">
      <div class="forum-compose-heading"><h2>${heading}</h2>
        <button type="button" id="cancel-topic" aria-label="Cancel" title="Cancel">${topicIcon('<path d="M6 6l12 12M18 6 6 18"/>')}</button>
      </div><input type="hidden" name="categoryId" value="${categoryId}">
      <label class="forum-title-field"><span>${bug?'Issue summary':'Title'}${requiredFlag}</span><input name="title" minlength="5" maxlength="160" required placeholder="${bug?'Summarize the issue in a few words':'What would you like to discuss?'}"></label>
      ${bug?`<label>What happened?<textarea name="body" minlength="2" maxlength="6000" rows="5" required placeholder="Include any cards, effects or game phases involved."></textarea></label>
        <label>What did you expect?<textarea name="expected" minlength="2" maxlength="1800" rows="3" required></textarea></label>
        <label>Steps to reproduce (optional)<textarea name="steps" maxlength="1800" rows="3" placeholder="What did you do just before the issue appeared?"></textarea></label>`
        :`<label class="forum-message-label" for="topic-message">Message${requiredFlag}</label>
          <textarea id="topic-message" name="body" minlength="2" maxlength="10000" rows="6" required></textarea>`}
      ${d.isAdmin&&Number(categoryId)===4?newsField()+releaseField():''}
      ${bug?'<p class="issue-note">This report will be public. Leave out private information, including in screenshots.</p>':
        Number(categoryId)===4?'<p class="issue-note">Announcements are visible to everyone. Only administrators can start topics here.</p>':''}
      ${status}
      ${newsPage?'':`<div class="forum-create-follow"><label class="forum-reply-follow"><input type="checkbox" role="switch" name="followTopic" ${d.autoTopic?'checked':''}>Follow topic</label></div>`}
      <div class="forum-submit-topic"><button type="submit" class="issue-primary">${bug?'Submit report':'Submit Topic'}</button></div>
    </form>`;
    const form=section.querySelector('form');
    $('forum-list').before(section);
    $('cancel-topic').onclick=()=>{section.remove();$('new-topic')?.focus();};
    openEditor(form);
    form.elements.title.focus();
    bindPost(form,f=>createTopicData(f,bug,d.autoTopic&&!newsPage),r=>{
      if(returnHome)location.replace('/');
      else location.hash='topic/'+r.id;
    });
  }
  const topicSorts=[
    ['updated','Recently Updated','Last post date'],['title','Title','Title'],
    ['start','Start Date','Start date'],['views','Most Viewed','Views'],
    ['helpful','Most Helpful','Topic reactions'],['replies','Most Replies','Replies']
  ];
  const customSort=params=>['direction','filter','lastReply'].some(key=>params.has(key));
  function sortLink(params,settings){
    const query=new URLSearchParams(params);
    for(const key of ['page','new','sort','direction','filter','lastReply'])query.delete(key);
    for(const [key,value] of Object.entries(settings))query.set(key,value);
    return '#list?'+query;
  }
  function topicToolbar(d,category,params,pages){
    const selected=customSort(params)?'custom':params.get('sort')||'updated';
    const check='<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 10 4.5 4.5L17 5"/></svg>';
    const label=check+'<span aria-live="polite">Mark forum as read</span>';
    const mark=d.authenticated
      ? `<button type="button" class="forum-mark-read" title="Mark every topic in this forum as read">${label}</button>`
      : `<a class="forum-mark-read" href="/account/?next=${encodeURIComponent(location.pathname+location.search+location.hash)}" title="Sign in to mark this forum as read">${label}</a>`;
    const choices=[...topicSorts,['custom','Custom']].map(([value,name])=>`
      <button type="button" data-sort="${value}" aria-pressed="${value===selected}"${value==='custom'?' aria-haspopup="dialog"':''}>
        ${value===selected?check:'<span aria-hidden="true"></span>'}${name}
      </button>`).join('');
    return `<div class="forum-topic-toolbar">
      ${pages}
      <div class="forum-topic-tools">
        ${category?.is_issue_forum&&d.totalPages===1?'<span class="forum-one-page">Page 1 of 1</span>':''}
        ${category?mark:''}
        <details class="forum-sort"><summary>Sort By</summary>
          <div class="forum-sort-options" role="group" aria-label="Sort topics">${choices}</div>
        </details>
      </div>
    </div>`;
  }
  function openCustomSort(d,params,trigger){
    const dialog=document.createElement('dialog');
    dialog.className='forum-dialog forum-sort-dialog';
    dialog.setAttribute('aria-labelledby','forum-sort-title');
    const field=(label,key,choices)=>`<label>${label}<select name="${key}">${choices.map(([value,name,disabled])=>
      `<option value="${value}"${disabled?' disabled':''}${params.get(key)===value?' selected':''}>${esc(name)}</option>`).join('')}</select></label>`;
    const filters=[['all','All'],['unanswered','Topics with no replies']];
    if(d.authenticated)filters.push(['unread','Unread topics'],['mine','Topics I started'],['participated','Topics I posted in'],['followed','Topics I follow']);
    const ranges=[['any','Anytime'],['today','Today'],...[5,7,10,15,20,25,30,60,90].map(n=>[String(n),'Last '+n+' Days'])];
    if(d.authenticated)ranges.push(['login',d.lastLogin?'My Last Login ('+date(d.lastLogin)+')':'My Last Login',!d.lastLogin]);
    dialog.innerHTML=`<form>
      <header><h2 id="forum-sort-title">Custom Sort</h2><button type="button" data-close aria-label="Close custom sort">×</button></header>
      ${field('Filter','filter',filters)}
      ${field('Sort By','sort',topicSorts.map(([key,,name])=>[key,name]))}
      ${field('Sort Direction','direction',[['desc','Descending'],['asc','Ascending']])}
      ${field('Last Reply','lastReply',ranges)}
      <footer><button type="submit">Search</button></footer>
    </form>`;
    const form=dialog.querySelector('form'),{sort,direction}=form.elements;
    function updateDirection(){
      const [down,up]=sort.value==='title'?['Z to A','A to Z']:
        ['updated','start'].includes(sort.value)?['newest first','oldest first']:['highest first','lowest first'];
      direction.options[0].textContent='Descending ('+down+')';
      direction.options[1].textContent='Ascending ('+up+')';
    }
    if(!params.has('direction')&&sort.value==='title')direction.value='asc';
    sort.onchange=updateDirection;
    updateDirection();
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.onclick=event=>{if(event.target===dialog)dialog.close();};
    dialog.onclose=()=>{dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});};
    form.onsubmit=event=>{
      event.preventDefault();
      dialog.close();
      location.hash=sortLink(params,Object.fromEntries(new FormData(form)));
    };
    root.append(dialog);
    dialog.showModal();
  }
  function bindTopicToolbar(d,category,params){
    const menu=root.querySelector('.forum-sort');
    if(!menu)return;
    menu.ontoggle=()=>{
      if(menu.open)menu.querySelector('.forum-sort-options').scrollIntoView({block:'nearest'});
    };
    menu.querySelector('.forum-sort-options').onclick=event=>{
      const choice=event.target.closest('[data-sort]');
      if(!choice)return;
      const sort=choice.dataset.sort;
      if(sort==='custom')openCustomSort(d,params,menu.querySelector('summary'));
      else location.hash=sortLink(params,{sort});
    };
    const mark=root.querySelector('button.forum-mark-read');
    if(mark)mark.onclick=async()=>{
      mark.disabled=true;
      const current=version;
      try{
        await api({},{action:'markForumRead',id:category.id});
        if(current!==version)return;
        if(params.get('filter')==='unread'){
          await load();
          if(version!==current+1)return;
        }
        else root.querySelectorAll('.forum-unread').forEach(dot=>dot.remove());
        const button=root.querySelector('button.forum-mark-read');
        if(button){
          button.querySelector('span').textContent='Forum marked as read';
          button.removeAttribute('title');
          button.disabled=true;
        }
      }catch(e){
        if(mark.isConnected){mark.disabled=false;$('forum-error').textContent=e.message;$('forum-error').focus();}
      }
    };
  }
  function listView(d,params){
    const category=d.categories.find(c=>c.id===Number(params.get('category')));d.selectedCategory=category?.id;
    const directory=directoryBar&&!directoryBar.hidden;
    if(directory)directoryActions(d);
    const previousToolbar=root.querySelector('.forum-topic-toolbar');
    const fromBottom=previousToolbar&&previousToolbar.getBoundingClientRect().bottom<0;
    const pageParams=new URLSearchParams(params);
    pageParams.delete('new');
    const link=p=>(d.followingView?'#followed?':'#list?')+new URLSearchParams({...Object.fromEntries(pageParams),page:p});
    const pages=d.totalPages>1?pager(d,link):'';
    const title=d.followingView?'Followed topics':category?.name||'Recent topics';
    const toolbar=d.followingView?'':topicToolbar(d,category,params,pages);
    const topics=!d.topics.length&&params.has('issue')
      ?`<div class="issue-empty">No issues match these filters. <a href="#list?category=${category?.id||''}">Show all issues</a></div>`
      :!d.topics.length&&customSort(params)
      ?`<div class="issue-empty">No topics match these filters. <a href="${esc(sortLink(params,{sort:'updated'}))}">Clear filters</a></div>`
      :rows(d.topics);
    const heading=directory?`<h2 class="forum-feed-title">${esc(title)}</h2>`:forumHeader(d,category,title,category?.description||'The latest conversations from every category.');
    root.innerHTML=`${directory?'':forumNavigation(d,category,category?'':title)}${heading}${d.authenticated&&note(d)?`<p class="issue-note">${note(d)}</p>`:''}${params.get('q')?`<p class="issue-note">Search results for “${esc(params.get('q'))}”</p>`:''}
      <div id="forum-list" class="issue-results forum-topic-list">${toolbar}${topics}</div>${pages}`;
    if(category?.is_issue_forum){
      const historyButton=$('report-history');
      if(historyButton)historyButton.onclick=()=>openReports({admin:d.isAdmin,action:'list',trigger:historyButton});
      const filter=$('issue-filter');
      filter.value=params.get('issue')||'';
      filter.onchange=()=>{
        const query=new URLSearchParams(pageParams);
        query.delete('page');
        if(filter.value)query.set('issue',filter.value);
        else query.delete('issue');
        location.hash='list?'+query;
      };
    }
    if(toolbar){
      bindTopicToolbar(d,category,params);
      if(fromBottom)root.querySelector('.forum-topic-toolbar').scrollIntoView({block:'start'});
    }
    const create=$('new-topic');
    if(create?.tagName==='BUTTON')create.onclick=()=>newTopic(d);
    if(params.get('new')==='1'&&category)newTopic(d);
    if(params.get('new')==='admin-news'&&d.isAdmin&&category?.id===(d.announcementsCategoryId??4)){
      newTopic(d,{returnHome:true});
    }
    if(category)window.DragonTopicActions.connect({
      button:$('follow-category'),state:d.categoryFollow||{},id:category.id,title:category.name,
      category:true,authenticated:d.authenticated,refresh:params.get('filter')==='followed'?load:null
    });

  }
  function replyHtml(r,d){
    if(!newsPage)return postHtml(r,d,'reply');
    return `<article class="news-comment" id="reply-${r.id}">
      ${window.DragonIssueMedia.avatar(r.author,r.avatar_url,r.avatar_color)}
      <div class="news-comment-info">
        <a href="/forums/#member/${encodeURIComponent(r.member_id)}">${esc(r.author)}</a>
        <time datetime="${esc(r.created_at)}">${date(r.created_at)}</time>
        ${r.hidden?'<span class="issue-badge">Hidden</span>':''}
      </div>
      <div class="news-comment-actions">
        ${reactionControl(r,d,'reply')}
        ${postActions(r,d,'reply')}
      </div>
      <div class="news-comment-body">
        <div class="forum-rich">${rich(r.body)}</div>
        <div data-edited-note>${editedNote(r,'reply')}</div>
      </div>
    </article>`;
  }
  function bindModeration(){root.querySelectorAll('[data-reply]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api({},{action:'replyModerate',id:b.dataset.reply,hidden:b.dataset.hidden==='1'});await load();}catch(e){$('forum-error').textContent=e.message;b.disabled=false;}});}
  const canReply=d=>canWrite(d)&&d.topic.can_reply!==false&&(!d.topic.locked||d.isAdmin)&&!d.topic.hidden;
  function discussionHtml(d,params){
    const t=d.topic;
    const heading=newsPage?`<h2 id="discussion-heading">Comments <span class="issue-badge">${t.reply_count}</span></h2>`:'';
    let composer='';
    if(canReply(d)){
      const label=newsPage?'Add a comment':'Add a reply';
      composer=`<form id="reply-form" class="issue-form forum-reply-form is-compact" aria-label="${newsPage?'Comment editor':'Reply editor'}">
        <div class="forum-reply-avatar" aria-hidden="true">${window.DragonIssueMedia.avatar(d.replyAuthor?.author,d.replyAuthor?.avatar_url)}</div>
        <div class="forum-reply-field">
          <svg class="forum-reply-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-9 8.5 10 10 0 0 1-4.5-1L3 20.5l1.4-4.3A8 8 0 0 1 3 11.5a9 9 0 0 1 18 0Z"/></svg>
          ${newsPage?'':'<div class="forum-quoted-posts forum-rich"></div>'}
          <textarea id="reply-body" placeholder="Reply to this topic…" aria-label="${label}" name="body" minlength="2" maxlength="10000" rows="8" required></textarea>
        </div>
        ${status}
        ${newsPage?'':`<div class="forum-multiquote-tray" hidden>
          <button type="button" data-insert-quotes>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 3C4.6 3 1 5.9 1 9.5c0 1.8.9 3.4 2.4 4.6L2 18l5-2.2 2 .2c4.4 0 8-2.9 8-6.5S13.4 3 9 3Z"/><path d="M18.6 9.1c.4 4.9-4.3 8.5-9.5 8.5A8.6 8.6 0 0 0 15 20l2.2-.2L22 22l-1.4-3.9c4-3.2 2.7-7.3-2-9Z"/></svg>
            <span data-quote-count aria-live="polite">Quote selected posts</span>
          </button>
          <button type="button" data-clear-quotes aria-label="Clear quote selection">
            <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
          </button>
        </div>`}
        <div class="forum-reply-actions">
          <label class="forum-reply-follow"><input type="checkbox" role="switch" id="reply-follow" ${t.following||d.autoReply?'checked':''}>Follow topic</label>
          <button type="submit" class="forum-reply-submit" disabled>${newsPage?'Post Comment':'Submit Reply'}</button>
        </div>
      </form>`;
    }else if(t.hidden||t.locked||d.authenticated||newsPage||params.has('comments')){
      composer=`<p class="issue-note">${t.hidden?'This discussion is hidden.':t.locked?'This discussion is locked.':note(d)}</p>`;
    }
    return `${heading}
      <div id="forum-replies">${d.replies.map(r=>replyHtml(r,d)).join('')||(newsPage?'<p class="discussion-empty">No comments yet.</p>':'')}</div>
      <button type="button" id="more-replies" ${d.hasMore?'':'hidden'}>${newsPage?'Load more comments':'Load more replies'}</button>
      ${composer}`;
  }
  const topicIcon=path=>`<svg class="topic-action-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const requiredFlag='<small aria-hidden="true" class="forum-required">Required</small>';
  const composeIcon=topicIcon('<path d="M11 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M18 3l3 3-10 10-4 1 1-4Z"/>');
  const deckIcon=topicIcon('<rect x="7" y="3" width="14" height="17" rx="2"/><path d="M3 7v12a3 3 0 0 0 3 3h10M11 11.5h6M14 8.5v6"/>');
  const alertIcon=topicIcon('<path stroke="#fff" d="M10.3 4a2 2 0 0 1 3.4 0l8.1 14a2 2 0 0 1-1.7 3H3.9a2 2 0 0 1-1.7-3ZM12 9v4m0 3.6v.1"/>');
  const replyIcon=topicIcon('<path fill="currentColor" stroke="none" d="M10.8 3a1 1 0 0 0-1.1.2l-8 7a1 1 0 0 0 0 1.6l8 7A1 1 0 0 0 11.4 18v-4c5.2 0 8.3 1.6 10.1 6.3.3.8 1.5.6 1.5-.3C23 12 19.8 7.5 11.4 7V4a1 1 0 0 0-.6-1Z"/>');
  const shareIcon=topicIcon('<g stroke="none" fill="currentColor"><circle cx="18" cy="5" r="4"/><circle cx="6" cy="12" r="4"/><circle cx="18" cy="19" r="4"/></g><path d="M6 12 18 5M6 12l12 7" fill="none" stroke="currentColor" stroke-width="2.75"/>');
  const followIcon=topicIcon('<path d="M12 2v2m6 6a6 6 0 0 0-12 0c0 4-1 6-2 7h16c-1-1-2-3-2-7ZM10 20q2 3 4 0"/>');
  function followButton(kind,d,state){
    const disabled=state.hidden||d.authenticated&&!d.canPost;
    const count=Number(state.follower_count)||'';
    const control=`<button type="button" id="follow-${kind}" class="forum-follow-control" aria-pressed="${!!state.following}"
      ${d.authenticated?'aria-haspopup="dialog" aria-expanded="false"':'title="Sign in to follow"'} ${disabled?'disabled':''}>
      ${newsPage?'':followIcon}<span data-follow-label>${state.following?'Following':'Follow'}</span>
      ${newsPage?`<span class="forum-follow-count" title="Followers">${count}</span>`:''}
    </button>`;
    if(newsPage)return control;
    return `<span class="forum-follow-group">${control}<button type="button" class="forum-follow-count"
      aria-haspopup="dialog" aria-expanded="false" title="Who follows this" aria-label="Who follows this">${count}</button></span>`;
  }
  function topicDate(value,prefix=''){
    const full=date(value);
    if(newsPage)return `<time datetime="${esc(value)}">${prefix}${full}</time>`;
    const posted=new Date(value);
    const year=posted.getFullYear()===new Date().getFullYear()?undefined:'numeric';
    const desktop=posted.toLocaleDateString('en-US',{month:'long',day:'numeric',year});
    const short=posted.toLocaleDateString(undefined,{month:'short',day:'numeric',year});
    return `<time datetime="${esc(value)}" title="${esc(full)}"><span class="topic-full-date">${desktop}</span><span class="mobile-topic-only">${short}</span></time>`;
  }
  function issueControls(d){
    const t=d.topic;
    const canManage=d.isAdmin||t.can_manage_issues;
    const badge=issueBadge(t.issue_status,canManage);
    if(!badge)return '';
    const reopen=!canManage&&d.authenticated&&canReply(d)&&t.can_reopen&&['fixed','closed'].includes(t.issue_status);
    return `<div class="forum-issue-controls">
      <span class="forum-issue-caption">Status</span>${badge}
      ${reopen?`<button type="button" id="issue-reopen">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/></svg>Reopen issue</button>`:''}
      <span id="issue-status-feedback" role="status" class="forum-sr-only"></span>
    </div>`;
  }
  function topicFooter(d){
    const t=d.topic,next=d.nextUnreadTopicId;
    const back=topicIcon('<path d="M20 12H4m7-7-7 7 7 7"/>');
    const forward=topicIcon('<path d="M4 12h16m-7-7 7 7-7 7"/>');
    const label=`Next unread topic${forward}`;
    const nextLink=Number.isSafeInteger(next)&&next>0&&next!==t.id
      ? `<a href="/forums/topic/${next}">${label}</a>`
      : d.authenticated?`<span role="link" aria-disabled="true" title="No unread topics in this forum">${label}</span>`:'';
    return `<footer class="forum-topic-footer">
      <nav aria-label="Topic navigation">
        <a href="/forums/#list?category=${t.category_id}">${back}Go to topic listing</a>
        ${nextLink}
      </nav>
    </footer>`;
  }
  function topicView(d,params){
    const t=d.topic;document.title=t.title+(newsPage?' | News':' | Forums')+' | Dragon Ball OCG';
    const category=!newsPage&&d.categories.find(c=>c.id===t.category_id);
    const create=category?newTopicButton(d,category,true):'';
    const replyLabel=newsPage?'Reply':replyIcon+'Reply to this topic';
    const signIn='/account/?next='+encodeURIComponent(location.pathname+location.search+location.hash);
    const guestReply=!newsPage&&!d.authenticated&&!t.hidden&&!t.locked&&d.postingOpen;
    const share=newsPage?'':`<button type="button" class="forum-share-control" aria-expanded="false" data-share="topic" data-id="${t.id}" aria-haspopup="dialog">${shareIcon}Share</button>`;
    const shortcuts=`<div class="forum-topic-shortcuts">${share}${followButton('topic',d,t)}</div>`;
    const reply=canReply(d)?`<button type="button" class="forum-reply-shortcut" id="jump-to-reply">${replyLabel}</button>`
      :guestReply?`<a href="${signIn}" class="forum-reply-shortcut mobile-topic-only">${replyIcon}Sign in to reply</a>`:'';
    const actions=(newsPage?shortcuts:'')+create+reply;
    root.innerHTML=`${newsPage?`<nav class="forum-breadcrumbs" aria-label="Discussion navigation">${back()}<span aria-hidden="true">/</span><a href="${newsPage?'/forums/topic/'+t.id:'#list?category='+t.category_id}">${newsPage?'View in Announcements':esc(t.category_name)}</a></nav>`:forumNavigation(d,{id:t.category_id,name:t.category_name},t.title)}
      <div class="topic-header-wrap">
        <header class="forum-topic-heading">
          <div class="forum-topic-title"><h2 class="forum-topic-name">${esc(t.title)}</h2><div class="issue-meta">${flags(t)}</div></div>
          ${newsPage?'':shortcuts}
          <div class="forum-topic-details">
            <div class="forum-topic-byline">
              ${window.DragonIssueMedia.avatar(t.author,t.avatar_url,t.avatar_color)}
              <div class="forum-topic-author-info"><span class="forum-topic-author-line"><a href="/forums/#member/${encodeURIComponent(t.member_id)}">${esc(t.author)}</a></span><span class="forum-topic-date">${topicDate(t.created_at)} in <a href="/forums/#list?category=${t.category_id}">${esc(t.category_name)}</a></span></div>
            </div>
            ${issueControls(d)}
          </div>
        </header>
        ${actions?`<div class="forum-topic-reply-row">${actions}</div>`:''}
      </div>
      ${postHtml(t,d,'topic')}${discussionHtml(d,params)}${newsPage?'':topicFooter(d)}`;
    if(t.deck&&!newsPage){
      // The formatted message and live deck have separate containers. An edit
      // must preserve the card list even if its module is still loading.
      const body=$('topic-'+t.id).querySelector('.forum-rich');
      const message=document.createElement('div'),attachment=document.createElement('div');
      message.dataset.deckMessage='';
      message.append(...body.childNodes);
      message.hidden=!t.deck_body_override;
      const view=document.createElement('a');
      view.href='/decks/shared.html?id='+encodeURIComponent(t.deck.share_id);
      view.textContent='View deck';
      view.className='deck-text-link';
      attachment.append([t.deck.title,t.deck.format].filter(Boolean).join(' · '),' · ',view);
      body.append(message,attachment);
      import('/decks/presentation.js?v=20261228-formats').then(async({forumDeck})=>{
        await window.DragonSession?.ready;
        if(attachment.isConnected)attachment.replaceChildren(forumDeck(t.deck));
      }).catch(()=>{}); // The plain link still works if the enhanced list cannot load.
    }
    if(t.issue_status&&($('issue-status')||$('issue-reopen')))bindIssueStatus(t);
    if(t.issue_status&&!newsPage){
      const ids=reportIds(d);
      if(ids.length)reportTools().then(module=>{arenaReports=module;}).catch(()=>{});
      root.querySelectorAll('[data-arena-action]').forEach(button=>{
        button.onclick=()=>{
          const trigger=button.closest('details')?.querySelector('summary')||button;
          openReports({admin:d.isAdmin,ids,action:button.dataset.arenaAction,topicId:t.id,trigger});
        };
      });
    }
    if($('manage-topic-toggle'))$('manage-topic-toggle').onclick=()=>{const panel=$('topic-management');panel.hidden=!panel.hidden;$('manage-topic-toggle').setAttribute('aria-expanded',String(!panel.hidden));};
    if($('jump-to-reply'))$('jump-to-reply').onclick=e=>{e.preventDefault();$('reply-form').scrollIntoView({block:'center',behavior:'smooth'});$('reply-form').querySelector('textarea').focus();};
    bindPost($('moderate-topic'),f=>({action:'topicModerate',id:t.id,pinned:f.pinned==='on',locked:f.locked==='on',...(d.isAdmin?{categoryId:f.categoryId,hidden:f.hidden==='on'}:{})}),load);
    bindDiscussion(d,params);
  }
  function bindIssueStatus(topic){
    const select=$('issue-status'),reopen=$('issue-reopen'),feedback=$('issue-status-feedback');
    const control=select||reopen;
    const badge=control.closest('.forum-issue-controls').querySelector('[data-issue-status]');
    async function update(){
      if(control.disabled)return;
      const status=select?select.value:'open';
      control.disabled=true;
      feedback.className='forum-sr-only';
      feedback.textContent='Saving status…';
      try{
        const data=select?{action:'issueStatus',topicId:topic.id,status}:{action:'issueReopen',topicId:topic.id};
        const result=await api({},data);
        if(result.issueStatus!==status)throw Error('Could not update the issue status.');
        topic.issue_status=status;
        badge.dataset.issueStatus=status;
        badge.querySelector('[data-issue-label]').textContent=issueStatuses[status];
        feedback.textContent=reopen?'Issue reopened.':'Issue status updated.';
        // Update just the status. Reloading the discussion would discard a draft reply.
        if(reopen){
          topic.can_reopen=false;
          reopen.remove();
          badge.tabIndex=-1;
          badge.focus({preventScroll:true});
        }
      }catch(error){
        if(select)select.value=topic.issue_status;
        feedback.className='issue-error';
        feedback.textContent=error.message;
      }finally{control.disabled=false;}
    }
    control.addEventListener(select?'change':'click',update);
  }
  function bindTopicFollow(topic,authenticated){
    const top=$('follow-topic'),toggle=$('reply-follow');
    if(top&&!newsPage)return window.DragonTopicActions.connect({
      button:top,state:topic,id:topic.id,title:topic.title,toggle,authenticated
    });
    async function setFollowing(following){
      if(top)top.disabled=true;
      if(toggle)toggle.disabled=true;
      try{
        const result=await api({},{action:'follow',id:topic.id,following});
        Object.assign(topic,result);
        if(top){
          top.setAttribute('aria-pressed',String(result.following));
          top.querySelector('[data-follow-label]').textContent=result.following?'Following':'Follow';
          top.querySelector('.forum-follow-count').textContent=result.follower_count;
        }
      }catch(error){
        if(top?.isConnected||toggle?.isConnected)$('forum-error').textContent=error.message;
      }finally{
        if(top)top.disabled=false;
        if(toggle){
          toggle.defaultChecked=toggle.checked=!!topic.following;
          toggle.disabled=false;
        }
      }
    }
    if(top)top.onclick=()=>setFollowing(!topic.following);
    if(toggle)toggle.onchange=()=>setFollowing(toggle.checked);
  }
  function bindQuoting(form,d,updateSubmit){
    const selected=new Map(), included=new Map();
    const input=form.elements.body, tray=form.querySelector('.forum-multiquote-tray');
    const insert=tray.querySelector('[data-insert-quotes]'), cards=form.querySelector('.forum-quoted-posts');
    const countLabel=insert.querySelector('[data-quote-count]')||insert;
    const status=form.querySelector('[data-status]');
    const minLength=input.minLength;
    const message=(draft=input.value)=>[...included.values(),draft].filter(Boolean).join('\n\n');
    function updateSelection(){
      tray.hidden=!selected.size;
      countLabel.textContent='Quote '+selected.size+' '+(selected.size===1?'post':'posts');
      root.querySelectorAll('[data-multiquote]').forEach(b=>{
        const active=selected.has(b.dataset.multiquote+'-'+b.dataset.id);
        b.setAttribute('aria-pressed',String(active));
      });
    }
    function paintCards(){
      cards.innerHTML=[...included].map(([key,source])=>`<div class="forum-quoted-post">${rich(source)}
        <button type="button" data-remove-quote="${key}" aria-label="Remove quote">×</button></div>`).join('');
      input.required=!included.size;input.minLength=included.size?0:minLength;
      updateSubmit();
    }
    function add(posts){
      if(input.readOnly||form.dataset.busy)return;
      const additions=new Map();
      for(const [key,{post,kind}] of posts){
        if(included.has(key))continue;
        const name=post.author.replace(/[\[\]\r\n]/g,' ');
        const attribution='On '+date(post.created_at)+', '+name+' wrote:';
        const header=kind==='message'?'> '+attribution:
          '> ['+attribution+']('+postUrl(kind,post.id,d.topic.id).slice(location.origin.length)+')';
        additions.set(key,header+'\n'+post.body.split(/\r\n?|\n/).map(line=>'> '+line).join('\n'));
      }
      const combined=[...included.values(),...additions.values(),input.value].filter(Boolean).join('\n\n');
      if(included.size+additions.size>10 || combined.length>input.maxLength){
        const alert=$('forum-error');
        alert.textContent=included.size+additions.size>10?'Quote up to 10 posts per reply.':'These quotes exceed the reply length limit. Select fewer posts or shorten your draft.';
        alert.focus();return;
      }
      for(const [key,source] of additions)included.set(key,source);
      for(const key of posts.keys())selected.delete(key);
      $('forum-error').textContent='';status.textContent='';
      updateSelection();paintCards();input.focus();input.scrollIntoView({block:'center'});
    }
    function bindButtons(){
      root.querySelectorAll('[data-quote],[data-multiquote]').forEach(b=>b.onclick=()=>{
        const kind=b.dataset.quote||b.dataset.multiquote;
        const post=kind==='topic'?d.topic:d.replies.find(r=>String(r.id)===b.dataset.id);
        const key=kind+'-'+post.id;
        if(b.hasAttribute('data-quote')){add(new Map([[key,{post,kind}]]));return;}
        if(selected.has(key))selected.delete(key);else selected.set(key,{post,kind});
        updateSelection();
      });
      updateSelection();
    }
    insert.onclick=()=>add(selected);
    tray.querySelector('[data-clear-quotes]').onclick=()=>{
      const first=root.querySelector('[data-multiquote][aria-pressed=true]');
      selected.clear();updateSelection();first?.focus({preventScroll:true});
    };
    cards.onclick=e=>{
      const b=e.target.closest('[data-remove-quote]');if(!b||form.dataset.busy)return;
      included.delete(b.dataset.removeQuote);paintCards();input.focus();
    };
    form.addEventListener('reset',()=>{selected.clear();included.clear();updateSelection();paintCards();});
    return {message,bindButtons};
  }
  function bindDiscussion(d,params){
    const t=d.topic,route=version;
    const form=$('reply-form');
    const more=$('more-replies');
    const replies=$('forum-replies');
    bindTopicFollow(t,d.authenticated);
    const body=form?.elements.body;
    const send=form?.querySelector('[type="submit"]');
    let quoting;
    const updateSubmit=()=>{
      if(!send)return;
      const message=quoting?.message()??body.value;
      body.setCustomValidity(quoting&&message.length>body.maxLength?'Shorten your reply or remove a quote.':'');
      send.disabled=body.readOnly||!!form.dataset.busy||message.trim().length<2||!body.validity.valid;
    };
    if(form){
      if(!newsPage)quoting=bindQuoting(form,d,updateSubmit);
      form.addEventListener('input',updateSubmit);
      updateSubmit();
    }
    function bindActions(){
      bindModeration();bindDeletes(d);bindEdits(d);bindSocial(d);quoting?.bindButtons();
    }
    bindActions();
    async function appendReplies(){
      const after=d.replies.at(-1)?.id||0;
      const page=await api({view:newsPage?'newsTopic':'topic',id:t.id,after});
      if(route!==version)return;
      if(page.replies.length){
        replies.querySelector('.discussion-empty')?.remove();
        replies.insertAdjacentHTML('beforeend',page.replies.map(r=>replyHtml(r,page)).join(''));
        d.replies.push(...page.replies);
        bindActions();
      }
      d.hasMore=page.hasMore;
      more.hidden=!page.hasMore;
      if(newsPage)$('discussion-heading').querySelector('.issue-badge').textContent=page.topic.reply_count;
    }
    // A tab may have been away while someone posted on the other surface.
    // Append only unseen replies so an in-progress draft stays intact.
    let pending;
    function readNext(){
      if(!pending){
        more.disabled=true;
        pending=appendReplies().finally(()=>{pending=null;more.disabled=false;});
      }
      return pending;
    }
    refreshDiscussion=()=>{
      if(!d.hasMore&&!form?.dataset.busy)readNext().catch(()=>{}); // Retry on the next visit.
    };
    more.onclick=async()=>{
      const label=more.textContent;
      more.innerHTML=`<span class="page-loader" role="status" aria-label="${newsPage?'Loading comments':'Loading replies'}"></span>`;
      try{await readNext();}
      catch(e){
        if(route===version){$('forum-error').textContent=e.message;$('forum-error').focus();}
      }finally{more.textContent=label;}
    };
    bindPost(form,f=>({...f,body:quoting?.message(f.body)??f.body,action:'reply',id:t.id,
      ...(d.autoReply&&!$('reply-follow').checked?{followTopic:false}:{})}),async result=>{
      if(route!==version)return;
      const message=document.createElement('p');
      message.className='issue-note';message.setAttribute('role','status');
      message.textContent=newsPage?'Your comment was posted.':'Your reply was posted.';
      if(!newsPage){
        await load();
        $('reply-form')?.before(message);
        return;
      }
      // The write succeeded. Keep the article and already loaded pages in place.
      form.reset();
      form.querySelector('textarea').dispatchEvent(new Event('input',{bubbles:true}));
      try{
        if(pending)await pending;
        if(route===version&&!$('reply-'+result.id))await readNext();
      }catch{ /* A successful post still has a permanent link if the read fails. */ }
      if(route!==version)return;
      const posted=$('reply-'+result.id);
      if(!posted){
        const link=document.createElement('a');
        link.href=postUrl('reply',result.id,t.id);
        link.textContent='View your comment';
        message.append(' ',link);
      }
      $('comment-confirmation')?.remove();
      message.id='comment-confirmation';
      form.before(message);
      (posted||message).scrollIntoView({block:'center'});
    },updateSubmit);
    const target=params.get('reply');
    if(target)$('reply-'+target)?.scrollIntoView({block:'center'});
    else if(params.has('comments')){
      const heading=newsPage?$('discussion-heading'):(replies.firstElementChild||form||replies);
      heading.tabIndex=-1;heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'});
    }
  }
  const newsArticle=t=>{
      const fullBody=rich(t.body);
      // Use only an image already accepted and escaped by the shared renderer.
      const leadImage=fullBody.match(/<a class="forum-post-image"[^>]*><img[^>]*><\/a>/)?.[0]||'';
      const articleBody=leadImage?fullBody.replace(leadImage,'<span class="news-image-slot" data-news-image-slot></span>'):fullBody;
      const readable=plainMentions(t.body);
      const plain=readable.replace(/!\[([^\]\n]*)\]\(\/api\/forum\/images\/[0-9a-f-]{36}\)/gi,'').replace(/\[([^\]]+)\]\(https?:[^)]+\)/g,'$1').replace(/[*+`>#]/g,'').trim();
      const excerpt=plain.replace(/\s+/g,' ').trim();
      const preview=excerpt.length>640?excerpt.slice(0,640).replace(/\s+\S*$/,'')+'…':excerpt;
      return `<article class="release news-article news-post" id="news-${t.id}"><div class="news-entry-content"><div class="release-tag">Dragon Ball Online</div><h2><a href="/news/${t.id}">${esc(t.title)}</a></h2><div class="release-meta">${date(t.created_at)} · <span class="latest-category">${esc(NEWS_CATEGORIES[t.news_category] || NEWS_CATEGORIES['site-updates'])}</span></div><div class="news-preview" data-summary>${leadImage?`<div class="forum-rich news-preview-image">${leadImage}</div>`:''}${plain?`<p class="release-summary">${esc(preview)}</p>`:''}</div><div class="forum-rich news-full" id="news-body-${t.id}" hidden>${articleBody}</div></div><div class="release-actions post-actions"><button type="button" class="read-more" data-expand aria-expanded="false" aria-controls="news-body-${t.id}"><span data-expand-label>Show More</span><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m7 10 5 5 5-5"/></svg></button>${articleLink(t)}${releaseLink(t)}<a class="news-comment-link" href="/forums/topic/${t.id}?comments=1" aria-label="${t.reply_count} ${t.reply_count===1?'comment':'comments'} on ${esc(t.title)}" title="View comments"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/></svg><span aria-hidden="true">${t.reply_count}</span></a></div></article>`;
  };
  function newsView(d){
    root.innerHTML=`<div id="forum-list">${d.articles.map(newsArticle).join('')||'<p>No news posts yet.</p>'}</div>${d.hasMore?'<div class="news-load-more-wrap"><button type="button" id="more-news" class="news-load-more" aria-controls="forum-list">Load More</button></div><p id="news-load-status" class="sr-only" role="status"></p>':''}`;
    if($('post-news')){$('post-news').hidden=!d.isAdmin;$('post-news').onclick=()=>newTopic(d);}
    bindNewsExpand();
    let page=d.page;const route=version,seen=new Set(d.articles.map(t=>t.id));
    const moreButton=$('more-news');
    if(moreButton)moreButton.onclick=async()=>{
      if(moreButton.disabled)return;
      moreButton.disabled=true;moreButton.textContent='Loading…';$('forum-error').textContent='';
      try{
        const more=await api({view:'news',page:page+1});
        if(route!==version)return;
        const articles=more.articles.filter(t=>!seen.has(t.id));
        $('forum-list').insertAdjacentHTML('beforeend',articles.map(newsArticle).join(''));
        articles.forEach(t=>seen.add(t.id));page=more.page;
        moreButton.hidden=!more.hasMore;moreButton.parentElement.hidden=!more.hasMore;
        $('news-load-status').textContent=articles.length+' more '+(articles.length===1?'story':'stories')+' loaded.';
        bindNewsExpand();
        if(articles.length)$('news-'+articles[0].id).querySelector('h2 a').focus({preventScroll:true});
      }catch(e){if(route===version)$('forum-error').textContent=e.message;}
      finally{moreButton.disabled=false;moreButton.textContent='Load More';}
    };
  }
  function bindNewsExpand(){
    root.querySelectorAll('[data-expand]').forEach(button=>button.onclick=()=>{
      const article=button.closest('article'),full=article.querySelector('.news-full'),preview=article.querySelector('[data-summary]'),show=full.hidden;
      const cover=article.querySelector('.news-preview-image'),slot=full.querySelector('[data-news-image-slot]');
      // Keep the already-decoded image node in both states, in its original article position.
      if(cover&&slot){
        const image=(show?cover:slot).querySelector('.forum-post-image');
        if(image)(show?slot:cover).append(image);
      }
      full.hidden=!show;preview.hidden=show;
      button.querySelector('[data-expand-label]').textContent=show?'Show Less':'Show More';
      button.setAttribute('aria-expanded',String(show));
    });
  }
  async function load({fromTopicFooter=false}={}){
    closeReactions();
    $('reaction-details')?.close?.();
    $('reactor-profile')?.close?.();
    arenaReports?.closeArenaReports();
    document.getElementById('profile-avatar-dialog')?.close?.();
    document.getElementById('profile-edit-dialog')?.close?.();
    document.getElementById('profile-cover-dialog')?.close?.();
    if(pageActions)pageActions.textContent='';
    if($('post-news'))$('post-news').hidden=true;
    alternateView?.abort();
    refreshDiscussion=undefined;
    const current=++version;
    if(!newsPage)document.querySelectorAll?.('#forum-share-sheet[open],#forum-follow-dialog[open],#deck-card-lightbox[open]').forEach(dialog=>dialog.close());
    $('forum-error').textContent='';
    let {view,key,params}=readRoute(location);
    if(current===1)showDirectory(view,params);
    if(view!=='topic' && view!=='archive')updatePreview(null);
    const busyRegion=newsHome && !view && newsHome.isConnected ? newsHome.querySelector('.latest-track') : root;
    root.removeAttribute('aria-busy');
    busyRegion.setAttribute('aria-busy','true');
    // Preserve the current page until the new one is ready. Initial loads,
    // messages and the member rank transition already have a loading area.
    const changingPage=!newsPage&&current>1;
    if(changingPage){
      root.querySelector('#forum-transition')?.remove();
      if(view!=='messages'&&!(view==='member'&&params.get('content')==='ranks')&&!root.querySelector('.page-loader')){
        root.insertAdjacentHTML('afterbegin','<div id="forum-transition" class="page-loader" role="status" aria-label="Loading forum content"></div>');
      }
    }
    const applyLayout=()=>{
      showDirectory(view,params);
      forumPage?.classList.toggle('forum-topic-page',view==='topic');
      forumPage?.classList.toggle('forum-list-page',view==='list'||view==='followed'||view==='search');
      if(newsPage)document.body.classList.toggle('news-detail-page',view==='topic'||view==='archive');
    };
    try{
      // Resolve the seeded board even if renamed. Private threads can outlive their public topic.
      if(!newsPage&&view==='game-issues'){
        const overview=await api({view:'categories'});
        if(current!==version)return;
        const board=overview.categories.find(c=>c.is_issue_forum&&!c.archived&&
          !overview.categories.some(parent=>parent.id===c.parent_id&&parent.archived));
        const scope=params.get('reports'),report=params.get('report');
        const admin=scope==='admin',requested=admin||scope==='mine';
        if(requested&&!overview.authenticated){
          location.replace('/account/?next='+encodeURIComponent(location.pathname+location.hash));
          return;
        }
        let data=overview;
        if(board){
          view='list';
          params=new URLSearchParams({category:board.id});
          data=await api({view,category:board.id});
          if(current!==version)return;
          applyLayout();listView(data,params);
          document.title=board.name+' | Forums | Dragon Ball OCG';
        }else{
          applyLayout();categoriesView(data);
          $('forum-error').textContent='The Game Bugs and Issues forum is currently unavailable.';
        }
        history.replaceState(null,'',board?'#list?'+params:pagePath);
        lastRoute=location.href;
        if(requested){
          if(admin&&!data.isAdmin){$('forum-error').textContent='Administrator access required.';return;}
          const ids=/^[1-9]\d{0,14}$/.test(report)?[Number(report)]:[];
          openReports({admin,ids,action:ids.length?'details':'list',trigger:$('report-history')});
        }
        return;
      }
      if(!newsPage&&view==='search'){
        const search=await import('./search.js?v='+encodeURIComponent(pageKey || 'community'));
        if(current!==version)return;
        const data=await api(search.request(params));
        if(current!==version)return;
        applyLayout();
        search.render(root,data,params,{forumNavigation,searchIcon,pager,retry:load});
        return;
      }
      if(!newsPage&&['messages','notifications'].includes(view)){
        if(view==='messages'){
          root.innerHTML='<div class="page-loader pm-loading" role="status" aria-label="Loading messages"></div>';
        }
        await import('./inbox.js?v='+encodeURIComponent(pageKey || 'community'));
        if(current!==version)return;
        // A sidebar change can update the link without reloading an open draft.
        const replaceRoute=hash=>{
          if(current!==version)return;
          history.replaceState(history.state,'',hash);
          lastRoute=location.href;
        };
        applyLayout();await window.DragonInbox.render(root,view,params,()=>current===version,{bindQuoting,quoteControls,openEditor,replaceRoute});return;
      }
      // The public feed already contains the complete article. Show it while
      // the topic request checks for edits, deletion or a visibility change.
      let displayedArticle;
      if(newsHome && view==='topic' && !params.has('reply') && root.querySelector('a.latest-story')){
        const {articleInFeed,renderNewsArticle}=await import(newsModule);
        if(current!==version)return;
        const cached=articleInFeed(root,key);
        if(cached?.article){
          displayedArticle=cached.article;
          applyLayout();
          renderNewsArticle(root,displayedArticle,{rich,date,esc,back,releaseLink},cached.thumbnail);
        }
      }
      const requestParams=Object.fromEntries(params);
      let rankPanel,rankTransition;
      if(!newsPage && view==='member'){
        if(!window.DragonMemberProfile)await import('./profile.js?v=20270102-staff-star');
        if(current!==version)return;
        delete requestParams.preview;
        delete requestParams.edit;
        // Old paged profile links pointed to the member's topics.
        if(!['all','topics','replies','solutions','ranks'].includes(requestParams.content))requestParams.content=params.has('page')?'topics':'recent';
        if(requestParams.content==='ranks')rankTransition=window.DragonMemberProfile.loadingRanks(root,key,params);
        if(['recent','ranks'].includes(requestParams.content))rankPanel=window.DragonMemberProfile.loadRanks();
      }
      if(view==='list'&&params.get('lastReply')==='today'){
        const midnight=new Date();
        midnight.setHours(0,0,0,0);
        requestParams.offset=midnight.getTimezoneOffset();
      }
      const request=api({...requestParams,view:newsPage?(view==='topic'?'newsTopic':view==='archive'?'newsLegacy':'news'):(view==='topic'||view==='member'||view==='followed'||view==='section'?view:!view?'categories':'list'),...(key?{id:key}:{})},undefined,{reuse:view!=='member'&&(current===1||view!=='topic'&&view!=='archive')});
      const [data,ranks]=await Promise.all([request,rankPanel,rankTransition]);
      if(current!==version)return;
      if (data.topic) updatePreview(data.topic);
      // Keep the old layout stable until the new route is ready to paint.
      applyLayout();document.title=(newsPage?'News':'Forums')+' | Dragon Ball OCG';
      if(newsPage){
        if(document.documentElement?.dataset.siteVariant==='v3'){
          const {renderAlternateNews,renderNewsArticle}=await import(newsModule);
          if(current!==version)return;
          if(view==='topic'||view==='archive'){
            if(params.has('reply')){
              location.replace('/forums/topic/'+data.topic.id+'?reply='+encodeURIComponent(params.get('reply')));
              return;
            }
            const fields=['title','body','author','member_id','created_at','category_id','news_category','github_release_url'];
            if(!displayedArticle || fields.some(field=>displayedArticle[field]!==data.topic[field])){
              renderNewsArticle(root,data.topic,{rich,date,esc,back,releaseLink});
            }else document.title=data.topic.title+' | News | Dragon Ball OCG';
            root.insertAdjacentHTML('beforeend',`<section class="story-discussion" aria-labelledby="discussion-heading">${discussionHtml(data,params)}</section>`);
            bindDiscussion(data,params);
            return;
          }
          alternateView=new AbortController();
          renderAlternateNews(root,data,{home:newsHome,archive:view==='all-news',rich,date,api,signal:alternateView.signal});
          if($('post-news')){$('post-news').hidden=!data.isAdmin;$('post-news').onclick=()=>newTopic(data);}
        }else if(view==='topic'||view==='archive')topicView(data,params);
        else newsView(data);
      }
      else if(view==='topic')topicView(data,params);
      else if(view==='member')window.DragonMemberProfile.render(root,data,requestParams.content,pager,params,ranks);
      else if(!view||view==='section')categoriesView(data);
      else listView(data,params);
      if(fromTopicFooter){
        // Open long discussions at the heading without changing history or reply anchors.
        const heading=root.querySelector('.forum-topic-name,.forum-list-heading h2');
        if(heading){
          heading.tabIndex=-1;
          heading.focus({preventScroll:true});
          heading.scrollIntoView({block:'center',behavior:'instant'});
        }
      }
    }catch(e){
      if(current!==version)return;
      if(view==='topic'||view==='archive')updatePreview({hidden:true});
      $('forum-error').textContent=e.message;
      if(newsHome && !view){
        applyLayout();
        newsHome.hidden=false;
        if(root.firstElementChild!==newsHome || newsHome.nextElementSibling)root.replaceChildren(newsHome);
        const retry=document.createElement('button');
        retry.type='button';retry.textContent='Try again';retry.onclick=load;
        newsHome.querySelector('.latest-track').replaceChildren(retry);
        for(const control of newsHome.querySelectorAll('.latest-prev,.latest-next'))control.hidden=true;
      }else{
        const reset=view==='search'?'<a href="#search">Clear search</a>':view==='list'&&params.has('issue')
          ? '<a href="#list">Clear filters</a>'
          :view==='list'&&(customSort(params)||params.has('sort'))
          ?`<a href="${esc(sortLink(params,{sort:'updated'}))}">Clear filters</a>`:'';
        root.innerHTML=back()+'<p><button id="retry-forum">Try again</button> '+reset+'</p>';
        $('retry-forum').onclick=load;
      }
    }finally{
      if(current===version){
        if(changingPage)root.querySelector('#forum-transition')?.remove();
        busyRegion.removeAttribute('aria-busy');
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshDiscussion?.();});
  window.addEventListener('pageshow',event=>{if(event.persisted)refreshDiscussion?.();});
  window.addEventListener('hashchange',locationChanged);window.addEventListener('popstate',locationChanged);
  function accountChanged(){
    root.querySelector('.forum-report-tools')?.remove();
    $('report-history')?.remove();
    $('messenger')?.remove();
    $('notification-center')?.remove();
    $('post-report-view')?.remove();
    load();
  }
  let notificationOwner=window.DragonSession?.accountId;
  window.addEventListener('dragon:session-member',event=>{
    const accountId=window.DragonSession?.accountId;
    const inboxChanged=($('notification-center')||$('post-report-view'))&&accountId!==notificationOwner;
    const reportsChanged=notificationOwner&&accountId!==notificationOwner&&
      ($('arena-details-dialog')||$('report-history')||root.querySelector('.forum-report-tools'));
    notificationOwner=accountId;
    const messenger=$('messenger');
    const profile=$('member-profile');
    if(inboxChanged||reportsChanged||(messenger&&messenger.dataset.owner!==event.detail)||(profile&&profile.dataset.viewer!==(event.detail||'')))accountChanged();
  });
  window.addEventListener('dragon:auth-signed-out',accountChanged);window.addEventListener('dragon:auth-signed-in',accountChanged);locationChanged();
})();



