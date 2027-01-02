(() => {
  'use strict';
  const icons = {
    arrow:'M9 6l6 6-6 6', down:'M6 9l6 6 6-6',
    edit:'M13 6H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-7M16 4l4 4M9 12l9-10 4 4-10 9-4 1Z',
    cover:'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M17 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
    camera:'M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    mail:'M3 5h18v14H3zM3 6l9 7 9-7',
    member:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 6 0 0 1 16 0',
    settings:'M10 2h4l1 3 2 1 3-.5 2 3.5-2 2v2l2 2-2 3.5-3-.5-2 1-1 3h-4l-1-3-2-1-3 .5L2 15l2-2v-2L2 9l2-3.5L7 6l2-1ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
    posts:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4',
    topics:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2ZM8 9h8M8 13h5',
    replies:'M10 5l-7 7 7 7v-4c6 0 9 1 11 5 0-7-3-11-11-11Z',
    solutions:'M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 7h6V5a3 3 0 0 0-6 0ZM8 14l3 3 5-6',
    time:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
    filter:'M3 6h18M6 12h12M9 18h6'
  };
  const icon = key => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg>`;
  const statIcons = {
    posts:'M12 3C6 3 1.5 6.9 1.5 11.6c0 2.1.9 4 2.5 5.5-.3 1.4-1.2 2.7-2.4 3.9a.5.5 0 0 0 .4.8c2.7-.1 4.8-.8 6.5-1.9 1.1.3 2.3.5 3.5.5 6 0 10.5-4 10.5-8.8S18 3 12 3Z',
    solutions:'M8 4a4.2 4.2 0 0 1 8 0h1.5A2.5 2.5 0 0 1 20 6.5v14a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 20.5v-14A2.5 2.5 0 0 1 6.5 4ZM13.4 5a1.4 1.4 0 1 0-2.8 0 1.4 1.4 0 1 0 2.8 0ZM7 14l4 4 6.5-6.5L16 10l-5 5-2.5-2.5Z',
    reputation:'M2 10h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1Zm6 0c2.7-2.1 4-4 4-6.4A1.6 1.6 0 0 1 13.6 2c3 0 3.2 3.3 1.7 6.5H21a2.2 2.2 0 0 1 1 4.2c.9 1.5.3 3.1-1.2 3.6.8 1.4.1 3-1.4 3.4A2.1 2.1 0 0 1 17.3 22H14c-2.5 0-4.3-1-6-2Z',
    followers:'M7.5 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm15 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM16 10a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM0 15a5 5 0 0 1 6.6-4.8c0 1.5.7 3 1.7 4H8a8 8 0 0 0-2.7 1.7H1a1 1 0 0 1-1-.9Zm24 0a5 5 0 0 0-6.6-4.8c0 1.5-.7 3-1.7 4h.3a8 8 0 0 1 2.7 1.7H23a1 1 0 0 0 1-.9ZM5 20.8c0-3.2 3-5.4 7-5.4s7 2.2 7 5.4A1.2 1.2 0 0 1 17.8 22H6.2A1.2 1.2 0 0 1 5 20.8Z'
  };
  const statIcon = key => `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd"><path d="${statIcons[key]}"/></svg>`;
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
    const replies = Number(post.reply_count)||0;
    return `<li class="profile-entry">
      ${window.DragonIssueMedia.avatar(member.author,member.avatar_url)}
      <div>
        <h3><a href="${href}">${esc(post.title)}</a></h3>
        <p class="profile-byline"><strong>${esc(member.author)}</strong> ${action} in <a href="/forums/#list?category=${Number(post.category_id)}">${esc(post.category_name)}</a></p>
        <p class="profile-excerpt">${esc(excerpt)}</p>
        <div class="profile-meta">
          <a href="${href}">${icon('time')}${timestamp(post.created_at)}</a>
          <span>${icon('topics')}${replies} ${replies===1?'reply':'replies'}</span>
        </div>
      </div>
    </li>`;
  }

  async function edit(button,member,kind) {
    if (button.hasAttribute('aria-busy')) return;
    button.setAttribute('aria-busy','true');
    try {
      const editor = import('/forum/profile-avatar.js?v=20261230-covers');
      const files = [editor];
      if (kind !== 'profile') files.push(import('/account/avatar-image.js?v=20261105-free-position'));
      if (kind === 'avatar') files.push(import('/account/avatar-crop.js?v=20261105-free-position'));
      const cover = kind==='cover' && import('/forum/profile-cover.js?v=20261230-covers');
      await Promise.all([...files,cover]);
      if (!button.isConnected || button.closest('#forum-content[aria-busy="true"]')) return;
      const props = {name:member.author,memberId:member.member_id};
      if (kind === 'cover') window.DragonProfileAvatar.editCover({...props,coverUrl:member.cover_url},(await cover).coverEditor);
      else if (kind === 'avatar') window.DragonProfileAvatar.open({...props,avatarUrl:member.avatar_url});
      else window.DragonProfileAvatar.editProfile({...props,about:member.about || ''});
    } catch {
      if (button.isConnected) document.getElementById('forum-error').textContent='The editor couldn’t load. Please try again.';
    } finally { button.removeAttribute('aria-busy'); }
  }

  function expand(button,open) {
    button.setAttribute('aria-expanded',String(open));
    button.nextElementSibling.inert = !open;
  }
  // One set of dismissal handlers across hash navigation and account changes.
  function dismiss(event) {
    if (event.type==='keydown' && event.key!=='Escape') return;
    const expanded = document.querySelectorAll('#member-profile button[aria-expanded="true"]');
    for (const button of expanded) {
      if (event.type==='keydown') {
        event.stopPropagation(); // Escape belongs to this menu, not the site navigation.
        expand(button,false);
        button.focus({preventScroll:true});
      } else if (!button.parentElement.contains(event.target)) expand(button,false);
    }
  }
  document.addEventListener('click',dismiss);
  document.addEventListener('focusin',dismiss);
  document.addEventListener('keydown',dismiss,true);

  function followerSummary(member) {
    const {esc} = window.DragonForum;
    const total = Number(member.follower_count)||0, hidden = Number(member.anonymous_count)||0;
    const avatars = (member.public_followers||[]).slice(0,6).map(f =>
      `<a href="#member/${encodeURIComponent(f.member_id)}" title="${esc(f.author)}" aria-label="${esc(f.author)}">${window.DragonIssueMedia.avatar(f.author,f.avatar_url,f.avatar_color)}</a>`
    ).join('');
    return `${statIcon('followers')}<span>${total.toLocaleString()} ${total===1?'Follower':'Followers'}${hidden?`<small>(${hidden.toLocaleString()} Anonymous)</small>`:''}</span>
      ${avatars?`<span class="profile-follower-avatars">${avatars}</span>`:''}`;
  }

  function followControls(member) {
    const {following,following_publicly:visible} = member;
    return `<button type="button" id="profile-follow" aria-controls="profile-follow-options" aria-expanded="false" aria-pressed="${!!following}">${following?'Following':'Follow'}${icon('down')}</button>
      <div id="profile-follow-options" inert>
        <button type="button" data-member-follow="private" ${following&&!visible?'disabled':''}>Follow privately</button>
        <button type="button" data-member-follow="public" ${following&&visible?'disabled':''}>Follow publicly</button>
        ${following?'<button type="button" data-member-follow="off">Unfollow</button>':''}
      </div><div role="alert"></div>`;
  }

  function bindFollow(root,member) {
    const controls = root.querySelector('.profile-follow-controls');
    if (!controls) return;
    const toggle = controls.querySelector('#profile-follow');
    toggle.onclick = () => expand(toggle,toggle.getAttribute('aria-expanded')!=='true');
    for (const button of controls.querySelectorAll('[data-member-follow]')) {
      button.onclick = async () => {
        if (controls.hasAttribute('aria-busy')) return;
        controls.setAttribute('aria-busy','true');
        const option = button.dataset.memberFollow;
        try {
          const state = await window.DragonForum.api({}, {
            action:'memberFollow',id:member.member_id,following:option!=='off',publicly:option==='public'
          });
          if (!controls.isConnected) return;
          const refocus = controls.contains(document.activeElement);
          Object.assign(member,state);
          root.querySelector('.profile-followers').innerHTML = followerSummary(member);
          controls.innerHTML = followControls(member);
          bindFollow(root,member);
          if (refocus) controls.querySelector('#profile-follow').focus({preventScroll:true});
        } catch (error) {
          controls.querySelector('[role=alert]').textContent = error.message;
        } finally { controls.removeAttribute('aria-busy'); }
      };
    }
  }

  function visitors(data) {
    const {esc} = window.DragonForum;
    const rows = (data.recentVisitors || []).map(v => {
      const avatar = window.DragonIssueMedia.avatar(v.author,v.avatar_url,v.avatar_color);
      return `<li><a href="#member/${encodeURIComponent(v.member_id)}">${avatar}<span>${esc(v.author)}</span>${timestamp(v.visited_at)}</a></li>`;
    }).join('');
    return `<section class="profile-panel profile-visitors" aria-labelledby="visitor-heading">
      <div class="profile-feed-head">
        <h2 id="visitor-heading">Recent Profile Visitors</h2>
        ${data.visitorsEnabled?'<button type="button" class="site-close" aria-label="Turn off profile visits" title="Turn off profile visits"></button>':''}
      </div>
      ${!data.visitorsEnabled?`<div class="profile-empty">Profile visits are off.<button type="button" class="visitor-enable">Turn on profile visits</button></div>`
        :rows?`<ul>${rows}</ul>`:'<p class="profile-empty">There are no recent visitors to show.</p>'}
      <div role="alert"></div>
    </section>`;
  }

  function bindVisitors(root,data) {
    const panel = root.querySelector('.profile-visitors');
    const toggle = panel?.querySelector('button');
    if (!toggle) return;
    toggle.onclick = async () => {
      const enabled = !data.visitorsEnabled;
      const notice = enabled
        ? 'Turn on profile visits? You can see who visits you, and other members can see when you visit them.'
        : 'Turn off profile visits? This clears your visitor list and removes you from other members’ lists. New visits won’t be recorded until you turn this back on.';
      if (!window.confirm(notice)) return;
      toggle.disabled = true;
      try {
        await window.DragonForum.api({}, {action:'profileVisitors',enabled,expectedMemberId:data.myMemberId});
        if (!panel.isConnected) return;
        data.visitorsEnabled = enabled;
        data.recentVisitors = [];
        panel.outerHTML = visitors(data);
        bindVisitors(root,data);
        root.querySelector('.profile-visitors button')?.focus({preventScroll:true});
      } catch (error) {
        panel.querySelector('[role=alert]').textContent = error.message;
        toggle.disabled = false;
      }
    };
  }

  // Keep the member header on screen while the ranked post dates load.
  function loadingRanks(root,key,params) {
    const profile = root.querySelector('#member-profile');
    if (!profile || profile.dataset.member !== key) return;
    profile.dataset.content = 'loading';
    profile.querySelector('.profile-body').outerHTML =
      '<div class="profile-body profile-loading"><div class="page-loader" role="status" aria-label="Loading ranks"></div></div>';
    const link = profile.querySelector('.profile-switch');
    link.href = '#member/'+key+(params.get('preview')==='1'?'?preview=1':'');
    link.innerHTML = icon('member')+'View profile';
    // Let the cover finish shrinking even when the response is already here.
    return Promise.allSettled(profile.querySelector('.profile-cover').getAnimations().map(a=>a.finished));
  }

  function render(root,data,content,pager,params,rankPanel) {
    const {member:m,activity=[]} = data, {esc} = window.DragonForum;
    const mine = !!data.authenticated && data.myMemberId === m.member_id;
    const preview = mine && params.get('preview') === '1';
    const owner = mine && !preview;
    const name = esc(m.author), id = encodeURIComponent(m.member_id), url = '#member/'+id;
    const viewUrl = (filter='recent',asGuest=preview) => {
      const args = new URLSearchParams();
      if (filter !== 'recent') args.set('content',filter);
      if (asGuest) args.set('preview','1');
      return url+(args.toString()?'?'+args:'');
    };
    const cover = /^\/api\/covers\/[0-9a-f-]{36}$/.test(m.cover_url || '') ? m.cover_url : '';
    const full = content !== 'recent';
    const topics = Number(m.topic_count)||0, replies = Number(m.reply_count)||0;
    const ranks = content === 'ranks';
    const showVisitors = owner && typeof data.visitorsEnabled === 'boolean';
    const filters = {all:'All content',topics:'Topics',replies:'Replies',solutions:'Solutions'};
    const heading = {recent:'Recent activity',all:'Everything posted by '+name,topics:'Topics started by '+name,replies:'Replies by '+name,solutions:'Solutions by '+name}[content];
    const previous = root.querySelector('#member-profile');
    const same = previous?.dataset.member === id && previous.dataset.viewer === (data.myMemberId || '');
    const identity = JSON.stringify([!!data.authenticated,preview,m.author,m.member_group,m.avatar_url,cover]);
    const filterFocused = same && previous.querySelector('.profile-filter')?.contains(document.activeElement);
    const paging = same && previous.querySelector('.forum-pagination') && full && previous.dataset.content === content;
    const switchLabel = icon(full?'member':'posts')+(full?'View profile':owner?'See my activity':'See activity');
    const switchUrl = viewUrl(full?'recent':'all');
    const facts = `
          <div><dt>Joined</dt><dd>${timestamp(m.created_at,true)}</dd></div>
          <div><dt>Last post</dt><dd>${timestamp(m.last_post_at)}</dd></div>
          <div><dt>Status</dt><dd><span class="profile-dot${m.online?' online':''}"></span>${m.online?'Online':'Offline'}</dd></div>`;
    document.title = m.author+(ranks?' – Rank Progress':full?' – Activity':'')+' | Dragon Ball OCG';
    const body = ranks ? rankPanel.progress(topics+replies,data.rankDates || [],name,timestamp)
      : `<div class="profile-body${full?' profile-full':''}">
        ${full?`<div class="profile-panel profile-filter">
          <button type="button" id="profile-filter" aria-expanded="false" aria-controls="profile-filter-options">
            ${icon('filter')}Content type<span>${filters[content]}</span>${icon('down')}
          </button>
          <div id="profile-filter-options" inert><div>
            ${Object.entries(filters).map(([key,label])=>`<a href="${esc(viewUrl(key))}"${key===content?' aria-current="page"':''}>${icon(key==='all'?'posts':key)}${label}</a>`).join('')}
          </div></div>
        </div>`:''}
        ${full?'':`<aside class="profile-overview${showVisitors?' has-visitors':''}">
          <section class="profile-panel profile-about"><h2>About me</h2>
            ${m.about?`<p>${esc(m.about)}</p>`:owner?'<p><button type="button" data-editor="profile" aria-haspopup="dialog">Add a bio</button></p>':'<p class="profile-muted">No bio yet.</p>'}
          </section>
          ${rankPanel.overview(topics+replies,esc(viewUrl('ranks')))}
          <div class="profile-panel profile-stats" role="group" aria-label="Forum statistics">
            <a href="${esc(viewUrl('all'))}">${statIcon('posts')}<span>Posts<small>Find content</small></span><strong>${(topics+replies).toLocaleString()}</strong></a>
            <a href="${esc(viewUrl('solutions'))}">${statIcon('solutions')}<span>Solutions<small>See all answers</small></span><strong>${(Number(m.solution_count)||0).toLocaleString()}</strong></a>
            <div>${statIcon('reputation')}<span>Reputation<small>Reactions received</small></span><strong data-profile-reputation>${(Number(m.likes_received)||0).toLocaleString()}</strong></div>
            <div class="profile-followers">${followerSummary(m)}</div>
            ${!mine && data.authenticated && data.canPost?`<div class="profile-follow-controls">${followControls(m)}</div>`:''}
          </div>
          ${showVisitors?visitors(data):''}
        </aside>`}
        <section class="profile-panel profile-feed" aria-labelledby="profile-feed-title">
          <div class="profile-feed-head"><h2 id="profile-feed-title" tabindex="-1">${heading}</h2>
            ${!full && data.hasMore?`<a href="${esc(viewUrl('all'))}">View all ${icon('arrow')}</a>`:''}
          </div>
          ${activity.length?`<ul>${activity.map(post=>entry(post,m,full)).join('')}</ul>`:
            `<p class="profile-empty">${content==='topics'?'No topics yet.':content==='replies'?'No replies yet.':content==='solutions'?'No accepted answers yet.':'No public posts yet.'}</p>`}
          ${full && data.totalPages>1?pager(data,p=>viewUrl(content)+'&page='+p):''}
        </section>
      </div>`;
    // Keep the cover, avatar and focused switch in place when only the view changes.
    if (same && previous.dataset.content !== content && previous.identity === identity) {
      previous.dataset.content = content;
      const link = previous.querySelector('.profile-switch');
      link.href = switchUrl;
      link.innerHTML = switchLabel;
      previous.querySelector('.profile-facts').innerHTML = facts;
      previous.querySelector('.profile-body').outerHTML = body;
    } else {
      root.innerHTML = `<div id="member-profile" data-member="${id}" data-viewer="${esc(data.myMemberId || '')}" data-content="${content}">
      <nav class="profile-crumbs" aria-label="Forum breadcrumb"><a href="/forums/">Forums</a>${icon('arrow')}<span aria-current="page">${name}</span>
        ${mine?`<a class="profile-preview" href="${esc(viewUrl(content,!preview))}">${preview?'Exit preview':'Public view'}</a>`:''}</nav>
      <section class="profile-panel profile-header" aria-labelledby="profile-name">
        <div class="profile-cover">
          ${cover?`<img class="profile-cover-image" alt="" src="${esc(cover)}">`:''}
          ${owner?`<div class="profile-edit">
            <button type="button" class="profile-action" id="profile-edit-toggle" aria-controls="profile-edit-options" aria-expanded="false">${icon('edit')}Edit profile${icon('down')}</button>
            <div id="profile-edit-options" inert>
              <button type="button" data-editor="avatar" aria-haspopup="dialog">${icon('camera')}Edit avatar</button>
              <button type="button" data-editor="cover" aria-haspopup="dialog">${icon('cover')}Change cover</button>
              <button type="button" data-editor="profile" aria-haspopup="dialog">${icon('edit')}Edit profile</button>
              <a href="/account/">${icon('settings')}Account settings</a>
            </div>
          </div>`:
            data.authenticated && !mine?`<a class="profile-action" href="#messages?member=${id}">${icon('mail')}Message member</a>`:''}
        </div>
        <div class="profile-identity">
          <div class="profile-portrait">
            ${window.DragonIssueMedia.avatar(m.author,m.avatar_url,m.avatar_color)}
            ${owner?`<button type="button" id="profile-camera" aria-label="Edit avatar" title="Edit avatar" aria-haspopup="dialog">${icon('camera')}</button>`:''}
          </div>
          <div class="profile-name"><h1 id="profile-name" class="page-wordmark">${name}</h1><span>${window.DragonForum.memberLabel(m.member_group)}</span></div>
          <a class="profile-action profile-switch" href="${esc(switchUrl)}">${switchLabel}</a>
        </div>
        <dl class="profile-facts">${facts}</dl>
      </section>
      ${body}
    </div>`;
      const profile = root.querySelector('#member-profile');
      if (profile) profile.identity = identity;
    }
    if (!full && showVisitors) bindVisitors(root,data);
    const page = root.querySelector('#member-profile');
    if (page && data.authenticated && data.myMemberId && !mine) {
      // A member may land on a rank or activity link first. Count only the
      // first overview they open, without delaying the page on the visit write.
      page.visitSent = same && previous.visitSent;
      if (!full && !page.visitSent) {
        page.visitSent = true;
        window.DragonForum.api({}, {action:'profileVisit',id:m.member_id,expectedMemberId:data.myMemberId})
          .catch(()=>{ page.visitSent=false; });
      }
    }
    const camera = root.querySelector('#profile-camera');
    const toggle = root.querySelector('#profile-edit-toggle');
    if (camera) camera.onclick = () => edit(camera,m,'avatar');
    if (toggle && params.get('edit')==='cover') {
      // Consume the Settings shortcut so saving or reloading won't reopen the dialog.
      history.replaceState(history.state,'',viewUrl(content));
      toggle.focus({preventScroll:true});
      edit(toggle,m,'cover');
    }
    for (const button of root.querySelectorAll('button[data-editor]')) {
      button.onclick = () => {
        const trigger = button.closest('#profile-edit-options') ? toggle : button;
        if (trigger === toggle) {
          expand(toggle,false);
          toggle.focus({preventScroll:true});
        }
        edit(trigger,m,button.dataset.editor);
      };
    }
    if (!full) bindFollow(root,m);
    for (const button of root.querySelectorAll('#profile-edit-toggle, #profile-filter')) {
      button.onclick = () => expand(button,button.getAttribute('aria-expanded')!=='true');
    }
    const filter = root.querySelector('#profile-filter');
    const selected = root.querySelector('#profile-filter-options [aria-current]');
    if (selected) selected.onclick = event => {
      if (selected.hash !== location.hash) return;
      event.preventDefault();
      expand(filter,false);
      filter.focus({preventScroll:true});
    };
    if (ranks) root.querySelector('#rank-title')?.focus({preventScroll:true});
    if (filterFocused) filter?.focus({preventScroll:true});
    else if (paging) root.querySelector('#profile-feed-title').focus();
    else if (!same) root.querySelector('.profile-crumbs')?.scrollIntoView({block:'nearest'});
  }
  window.DragonMemberProfile = {render,loadingRanks,loadRanks:()=>import('./rank-panel.js?v=20270101-reactions')};
})();
