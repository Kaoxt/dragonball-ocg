(() => {
  'use strict';
  const icons = {
    arrow:'M9 6l6 6-6 6', down:'M6 9l6 6 6-6',
    edit:'M13 6H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-7M16 4l4 4M9 12l9-10 4 4-10 9-4 1Z',
    camera:'M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    mail:'M3 5h18v14H3zM3 6l9 7 9-7',
    member:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 6 0 0 1 16 0',
    posts:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4',
    topics:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2ZM8 9h8M8 13h5',
    replies:'M10 5l-7 7 7 7v-4c6 0 9 1 11 5 0-7-3-11-11-11Z',
    likes:'M12 21 3.8 13A5.6 5.6 0 0 1 12 5.3 5.6 5.6 0 0 1 20.2 13Z',
    time:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
    filter:'M3 6h18M6 12h12M9 18h6'
  };
  const icon = key => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg>`;
  const calendar = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'});
  const relative = new Intl.RelativeTimeFormat(undefined,{numeric:'auto'});
  function timestamp(value,joined=false) {
    if (!value || !Number.isFinite(Date.parse(value))) return 'No posts yet';
    const {esc,date} = window.DragonForum;
    const seconds = Math.max(0,Math.floor((Date.now()-Date.parse(value))/1000));
    let label = calendar.format(new Date(value));
    if (!joined && seconds < 604800) {
      const [span,unit] = seconds < 3600 ? [60,'minute'] : seconds < 86400 ? [3600,'hour'] : [86400,'day'];
      label = seconds < 60 ? 'Just now' : relative.format(-Math.floor(seconds/span),unit);
    }
    return `<time datetime="${esc(value)}" title="${esc(date(value))}">${esc(label)}</time>`;
  }

  function entry(post,member,full) {
    const {esc} = window.DragonForum;
    const {render,summary} = window.DragonForumFormat;
    const reply = post.kind === 'reply';
    const href = '/forums/topic/'+Number(post.topic_id)+(reply?'?reply='+Number(post.id):'');
    const action = reply ? 'replied to '+esc(post.topic_author)+'’s topic' : 'started a topic';
    const html = render(post.body);
    // Show what the member wrote first, even if the reply starts with a long quote.
    const excerpt = summary(html.replace(/<blockquote>[\s\S]*?<\/blockquote>/g,''),full?480:155) || summary(html) || 'Shared an image';
    const replies = Number(post.reply_count)||0, likes = Number(post.like_count)||0;
    return `<li class="profile-entry">
      ${window.DragonIssueMedia.avatar(member.author,member.avatar_url)}
      <div>
        <h3><a href="${href}">${esc(post.title)}</a></h3>
        <p class="profile-byline"><strong>${esc(member.author)}</strong> ${action} in <a href="/forums/#list?category=${Number(post.category_id)}">${esc(post.category_name)}</a></p>
        <p class="profile-excerpt">${esc(excerpt)}</p>
        <div class="profile-meta">
          <a href="${href}">${icon('time')}${timestamp(post.created_at)}</a>
          <span>${icon('topics')}${replies} ${replies===1?'reply':'replies'}</span>
          ${likes?`<span class="profile-likes">${icon('likes')}${likes} ${likes===1?'like':'likes'}</span>`:''}
        </div>
      </div>
    </li>`;
  }

  async function editAvatar(button,member) {
    button.setAttribute('aria-busy','true');
    try {
      await Promise.all([
        import('/account/avatar-image.js?v=20261105-free-position'),
        import('/account/avatar-crop.js?v=20261105-free-position'),
        import('/forum/profile-avatar.js?v=20261230-profiles')
      ]);
      if (button.isConnected) window.DragonProfileAvatar.open({name:member.author,avatarUrl:member.avatar_url,memberId:member.member_id});
    } catch {
      if (button.isConnected) document.getElementById('forum-error').textContent='The avatar editor couldn’t load. Please try again.';
    } finally { button.removeAttribute('aria-busy'); }
  }

  function render(root,data,content,pager) {
    const {member:m,activity=[]} = data, {esc} = window.DragonForum;
    const owner = !!data.authenticated && data.myMemberId === m.member_id;
    const name = esc(m.author), id = encodeURIComponent(m.member_id), url = '#member/'+id;
    const full = content !== 'recent';
    const topics = Number(m.topic_count)||0, replies = Number(m.reply_count)||0;
    const filters = {all:'All content',topics:'Topics',replies:'Replies'};
    const heading = {recent:'Recent activity',all:'Everything posted by '+name,topics:'Topics started by '+name,replies:'Replies by '+name}[content];
    const stats = [
      ['posts','Posts',topics+replies,'all'],['topics','Topics',topics,'topics'],
      ['replies','Replies',replies,'replies'],['likes','Likes received',Number(m.likes_received)||0]
    ].map(([key,label,count,filter])=>{
      const row = `${icon(key)}<span>${label}</span><strong>${count.toLocaleString()}</strong>`;
      return filter ? `<a href="${url}?content=${filter}">${row}</a>` : `<div>${row}</div>`;
    }).join('');
    const previous = root.querySelector('#member-profile');
    const filterFocused = document.activeElement?.id === 'profile-filter';
    const paging = previous?.querySelector('.forum-pagination') && full && previous.dataset.content === content;
    document.title = m.author+(full?' – Activity':'')+' | Dragon Ball OCG';
    root.innerHTML = `<div id="member-profile" data-viewer="${esc(data.myMemberId)}" data-content="${content}">
      <nav class="profile-crumbs" aria-label="Forum breadcrumb"><a href="/forums/">Forums</a>${icon('arrow')}<span aria-current="page">${name}</span></nav>
      <section class="profile-panel profile-header" aria-labelledby="profile-name">
        <div class="profile-cover">
          ${owner?`<a class="profile-action" href="/account/#community-profile">${icon('edit')}Edit profile</a>`:
            data.authenticated?`<a class="profile-action" href="#messages?member=${id}">${icon('mail')}Message member</a>`:''}
        </div>
        <div class="profile-identity">
          <div class="profile-portrait">
            ${window.DragonIssueMedia.avatar(m.author,m.avatar_url,m.avatar_color)}
            ${owner?`<button type="button" id="profile-camera" aria-label="Edit avatar" title="Edit avatar" aria-haspopup="dialog">${icon('camera')}</button>`:''}
          </div>
          <div class="profile-name"><h1 id="profile-name" class="page-wordmark">${name}</h1><span>${esc(m.member_group||'Member')}</span></div>
          <a class="profile-action profile-switch" href="${full?url:url+'?content=all'}">${icon(full?'member':'posts')}${full?'View profile':owner?'See my activity':'See activity'}</a>
        </div>
        <dl class="profile-facts">
          <div><dt>Joined</dt><dd>${timestamp(m.created_at,true)}</dd></div>
          <div><dt>Last post</dt><dd>${timestamp(m.last_post_at)}</dd></div>
          <div><dt>Status</dt><dd><span class="profile-dot${m.online?' online':''}"></span>${m.online?'Online':'Offline'}</dd></div>
        </dl>
      </section>
      <div class="profile-body${full?' profile-full':''}">
        ${full?'':`<aside>
          <section class="profile-panel profile-about"><h2>About me</h2>
            ${m.about?`<p>${esc(m.about)}</p>`:owner?'<p><a href="/account/#community-profile">Add a bio</a></p>':'<p class="profile-muted">No bio yet.</p>'}
          </section>
          <div class="profile-panel profile-stats" role="group" aria-label="Forum statistics">${stats}</div>
        </aside>`}
        <section class="profile-panel profile-feed" aria-labelledby="profile-feed-title">
          <div class="profile-feed-head"><h2 id="profile-feed-title" tabindex="-1">${heading}</h2>
            ${full?`<label class="profile-filter">${icon('filter')}<select id="profile-filter" aria-label="Content type">
              ${Object.entries(filters).map(([key,label])=>`<option value="${key}"${key===content?' selected':''}>${label}</option>`).join('')}
            </select>${icon('down')}</label>`:
            data.hasMore?`<a href="${url}?content=all">View all ${icon('arrow')}</a>`:''}
          </div>
          ${activity.length?`<ul>${activity.map(post=>entry(post,m,full)).join('')}</ul>`:
            `<p class="profile-empty">${content==='topics'?'No topics yet.':content==='replies'?'No replies yet.':'No public posts yet.'}</p>`}
          ${full && data.totalPages>1?pager(data,p=>url+'?content='+content+'&page='+p):''}
        </section>
      </div>
    </div>`;
    const camera = root.querySelector('#profile-camera');
    if (camera) camera.onclick = () => editAvatar(camera,m);
    const filter = root.querySelector('#profile-filter');
    if (filter) filter.onchange = () => { location.hash = url+'?content='+filter.value; };
    if (filterFocused) filter?.focus({preventScroll:true});
    else if (paging) root.querySelector('#profile-feed-title').focus();
    else if (!previous || previous.dataset.content !== content) root.querySelector('.profile-crumbs')?.scrollIntoView({block:'nearest'});
  }
  window.DragonMemberProfile = {render};
})();
