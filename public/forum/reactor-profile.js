import {ranks,rankProgress} from './ranks.js?v=20270101-ranks';
import {badge} from './rank-badges.js?v=20270101-flat-badges';

const calendar=new Intl.DateTimeFormat(undefined,{month:'long',day:'numeric',year:'numeric'});
function day(value,fallback){
  return Number.isFinite(Date.parse(value))?calendar.format(new Date(value)):fallback;
}

function preview({member,authenticated,myMemberId}){
  const {esc}=window.DragonForum;
  const id=encodeURIComponent(member.member_id);
  const href='/forums/#member/'+id;
  const cover=/^\/api\/covers\/[0-9a-f-]{36}$/.test(member.cover_url||'')?member.cover_url:'';
  const posts=(Number(member.topic_count)||0)+(Number(member.reply_count)||0);
  const {index,current}=rankProgress(posts);
  const previous=ranks.slice(0,index).map(({name},i)=>`<span title="${name}">${badge(i)}</span>`).slice(-5).join('');
  const options=authenticated?`<details>
    <summary>Options</summary>
    <div>${myMemberId===member.member_id?'<a href="/account/">Account settings</a>':`<a href="/forums/#messages?member=${id}">Message member</a>`}
      <a href="${href}?content=ranks">Rank progress</a></div>
  </details>`:'';
  return `<div class="reactor-card">
    <div class="reactor-cover">${cover?`<img src="${esc(cover)}" alt="">`:''}</div>
    <div class="reactor-identity">
      ${window.DragonIssueMedia.avatar(member.author,member.avatar_url,member.avatar_color)}
      <div><h2>${esc(member.author)}</h2><span>${esc(member.member_group||'Member')}</span></div>
      ${options}
    </div>
    <dl class="reactor-dates">
      <div><dt>Joined</dt><dd>${day(member.created_at,'Unknown')}</dd></div>
      <div><dt>Last post</dt><dd>${day(member.last_post_at,'No posts yet')}</dd></div>
    </dl>
    <dl class="reactor-stats">
      <div><dt>Posts</dt><dd>${posts.toLocaleString()}</dd></div>
      <div><dt>Reputation</dt><dd>${(Number(member.likes_received)||0).toLocaleString()}</dd></div>
      <div><dt>Badges</dt><dd>${index+1}</dd></div>
    </dl>
    <a class="reactor-rank" href="${href}?content=ranks" title="View rank progress">
      ${badge(index)} ${current.name}<span>${previous}</span>
    </a>
    <div class="reactor-actions">
      <a href="${href}?content=all"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" fill="none"><circle cx="10" cy="10" r="7"/><path d="M15 15l7 7"/></svg>Find Content</a>
      <a href="${href}">View Profile<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" fill="none"><path d="M3 12h18m-8-8 8 8-8 8"/></svg></a>
    </div>
  </div>`;
}

export async function showReactorProfile(id,trigger){
  if(document.getElementById('reactor-profile')||!trigger.isConnected)return;
  const dialog=document.createElement('dialog');
  dialog.id='reactor-profile';
  dialog.setAttribute('aria-label','Member preview');
  dialog.innerHTML='<button type="button" class="site-close" aria-label="Close member preview" autofocus></button><div></div>';
  const content=dialog.lastElementChild;
  const close=()=>dialog.close();
  const events=new AbortController();
  for(const event of ['pagehide','popstate','hashchange','dragon:auth-signed-out','dragon:auth-signed-in']){
    window.addEventListener(event,close,{signal:events.signal});
  }
  dialog.onclose=()=>{
    events.abort();
    dialog.remove();
    if(trigger.isConnected)trigger.focus({preventScroll:true});
  };
  dialog.onclick=event=>{
    if(event.target===dialog||event.target.closest('.site-close'))return close();
    const options=dialog.querySelector('details[open]');
    if(options&&!options.contains(event.target))options.open=false;
  };
  dialog.onkeydown=event=>{
    if(event.key!=='Escape')return;
    event.stopPropagation();
    const options=dialog.querySelector('details[open]');
    if(options){
      event.preventDefault();
      options.open=false;
      options.querySelector('summary').focus();
    }
  };
  document.body.append(dialog);
  dialog.showModal();
  async function load(){
    content.innerHTML='<div class="page-loader" role="status" aria-label="Loading member preview"></div>';
    try{
      // Only the full profile records visits. This preview is read-only.
      const [data]=await Promise.all([
        window.DragonForum.api({view:'member',id,content:'recent'}),
        new Promise(resolve=>setTimeout(resolve,160))
      ]);
      if(!dialog.open)return;
      content.innerHTML=preview(data);
      const image=content.querySelector('.reactor-cover img');
      if(image)image.onerror=()=>image.remove();
    }catch{
      if(!dialog.open)return;
      content.innerHTML='<div class="reactor-error" role="alert">Could not load this profile.<button type="button">Try again</button></div>';
      content.querySelector('button').onclick=load;
    }
  }
  await load();
}
