(() => {
  const {esc}=window.DragonForum;
  const settings='/account/#notifications';
  function openDialog(button,title,content,showSettings) {
    const dialog=document.createElement('dialog');
    dialog.id='forum-follow-dialog';
    dialog.setAttribute('aria-labelledby','forum-follow-title');
    if(showSettings)dialog.className='forum-followers';
    dialog.innerHTML=`<header><h2 id="forum-follow-title">${esc(title)}</h2>
      <button type="button" class="site-close" aria-label="Close ${showSettings?'follower list':'follow settings'}"></button>
    </header>${content}`;
    dialog.querySelector('.site-close').onclick=()=>dialog.close();
    dialog.onclick=event=>{if(event.target===dialog)dialog.close();};
    dialog.onclose=()=>{
      button.setAttribute('aria-expanded','false');
      dialog.remove();
      if(!button.isConnected)return;
      if(dialog.returnValue==='settings')showSettings();
      // Unfollowing the last subscriber removes the count that opened us.
      else if(button.matches('.forum-follow-count:empty'))button.previousElementSibling.focus({preventScroll:true});
      else button.focus({preventScroll:true});
    };
    document.body.append(dialog);
    button.setAttribute('aria-expanded','true');
    dialog.showModal();
    return dialog;
  }

  function followedAt(value) {
    const date=new Date(value);
    if(!value||!Number.isFinite(date.getTime()))return '';
    const minutes=Math.max(0,Math.floor((Date.now()-date)/60000));
    const hours=Math.floor(minutes/60);
    const label=!minutes?'Just now':minutes<60?`${minutes} minute${minutes===1?'':'s'} ago`:
      hours<24?`${hours} hour${hours===1?'':'s'} ago`:
      date.toLocaleDateString('en-US',{month:'long',day:'numeric',year:date.getFullYear()===new Date().getFullYear()?undefined:'numeric'});
    return `<time datetime="${date.toISOString()}" title="${esc(window.DragonForum.date(value))}">${esc(label)}</time>`;
  }

  function followers(button,{id,category,following,save,showSettings}) {
    const dialog=openDialog(button,'Who follows this',`
      <div class="follower-list" aria-live="polite"></div>
      ${following?`<p class="follow-error" role="alert"></p>
      <footer><button type="button" data-unfollow>Unfollow</button>
        <button type="button" data-settings>Follow settings</button></footer>`:''}`,showSettings);
    if(following){
      const unfollow=dialog.querySelector('[data-unfollow]');
      const edit=dialog.querySelector('[data-settings]');
      edit.onclick=()=>dialog.close('settings');
      unfollow.onclick=async()=>{
        edit.disabled=unfollow.disabled=true;
        try{
          await save(false,{});
          dialog.close();
        }catch(error){
          dialog.querySelector('[role=alert]').textContent=error.message;
          edit.disabled=unfollow.disabled=false;
        }
      };
    }
    const list=dialog.querySelector('.follower-list');
    // Only the fresh public page may supply names, avatars and dates. The
    // aggregate number also includes people who chose to follow privately.
    async function load(page){
      list.textContent='Loading followers…';
      try{
        const result=await window.DragonForum.api({view:'followers',scope:category?'category':'topic',id,page});
        if(!dialog.open||!button.isConnected)return;
        page=result.page||page;
        const rows=result.publicFollowers.map(member=>
          `<li><a href="/forums/#member/${encodeURIComponent(member.memberId)}" aria-label="${esc(member.author)}">
            ${window.DragonIssueMedia.avatar(member.author,member.avatar_url,member.avatar_color)}
            <span>${esc(member.author)}${followedAt(member.followed_at)}</span>
          </a></li>`).join('');
        list.innerHTML=rows?`<ul>${rows}</ul>`:'<p>No public followers yet.</p>';
        if(result.totalPages>1){
          list.insertAdjacentHTML('beforeend',`<nav aria-label="Follower pages">
            <button type="button" ${page<=1?'disabled':''} data-page="-1">Previous</button>
            <span>${page} of ${Number(result.totalPages)}</span>
            <button type="button" ${page>=result.totalPages?'disabled':''} data-page="1">Next</button></nav>`);
          for(const item of list.querySelectorAll('[data-page]'))item.onclick=()=>load(page+Number(item.dataset.page));
        }
        dialog.scrollTop=0;
      }catch{
        list.innerHTML='<p>Unable to load followers. <button type="button">Retry</button></p>';
        list.querySelector('button').onclick=()=>load(page);
      }
    }
    load(1);
  }

  function preferences({button,state,title,category,save}) {
    const choices=[
      ['immediate',category?'A notification for each new topic':'A notification for each new reply'],
      ['daily','One notification per day'],
      ['weekly','One notification per week'],
      ['none','No notifications']
    ];
    const dialog=openDialog(button,'Follow '+title,`<form>
      <fieldset><legend>Send me</legend>
        ${choices.map(([value,label])=>`<div class="follow-choice">
          <label><input type="radio" name="frequency" value="${value}" ${value===(state.frequency||'immediate')?'checked':''} required>${label}</label>
          ${value==='immediate'?`<a href="${settings}">Change my default notifications</a>`:''}
        </div>`).join('')}
      </fieldset>
      <div class="follow-visibility">
        <label><input name="publicly" type="checkbox" ${state.publicly?'checked':''}>Let others see that I follow this</label>
      </div>
      <p class="follow-error" role="alert"></p>
      <footer>
        ${state.following?'<button type="submit" value="unfollow">Unfollow</button>':''}
        <button type="submit" value="save">${state.following?'Save changes':'Follow'}</button>
        <a href="${settings}">Notification Settings</a>
      </footer>
    </form>`);
    const form=dialog.querySelector('form');
    const error=form.querySelector('[role=alert]');
    form.onsubmit=async event=>{
      event.preventDefault();
      if(button.disabled)return;
      const following=event.submitter?.value!=='unfollow';
      const options=following?{frequency:form.elements.frequency.value,publicly:form.elements.publicly.checked}:{};
      const controls=form.querySelectorAll('input,button[type=submit]');
      controls.forEach(item=>item.disabled=true);
      error.textContent='';
      try{
        await save(following,options);
        dialog.close();
      }catch(e){
        error.textContent=e.message;
        controls.forEach(item=>item.disabled=false);
        error.scrollIntoView({block:'nearest'});
      }
    };
  }

  // Keep the reply editor switch and the header in sync, including on failure.
  function connect({button,mirror,state,id,title,category=false,toggle,refresh,authenticated}) {
    const controls=mirror?[button,mirror]:[button];
    const counters=controls.map(control=>control.nextElementSibling).filter(Boolean);
    const buttons=[...controls,...counters];
    function updateCount(control,count){
      if(!control.nextElementSibling)return;
      control.nextElementSibling.textContent=count||'';
      control.nextElementSibling.setAttribute('aria-description',`${count} follower${count===1?'':'s'}`);
    }
    async function save(following,options) {
      for(const control of buttons)control.disabled=true;
      if(toggle)toggle.disabled=true;
      try{
        const result=await window.DragonForum.api({},{action:category?'categoryFollow':'follow',id,following,...options});
        Object.assign(state,result);
        for(const control of controls){
          control.setAttribute('aria-pressed',String(result.following));
          control.querySelector('[data-follow-label]').textContent=result.following?'Following':'Follow';
          updateCount(control,result.follower_count);
        }
        if(button.isConnected)refresh?.();
      }finally{
        for(const control of buttons)control.disabled=false;
        if(toggle){
          toggle.defaultChecked=toggle.checked=!!state.following;
          toggle.disabled=false;
        }
      }
    }
    for(const control of controls){
      const showSettings=()=>preferences({button:control,state,title,category,save});
      const showList=event=>followers(event.currentTarget,{id,category,following:authenticated&&state.following&&!control.disabled,save,showSettings});
      updateCount(control,Number(state.follower_count)||0);
      if(control.nextElementSibling)control.nextElementSibling.onclick=showList;
      control.onclick=event=>{
        if(!authenticated)location.assign('/account/?next='+encodeURIComponent(location.pathname+location.search+location.hash));
        else if(state.following)showList(event);
        else showSettings();
      };
    }
    if(!authenticated)return;
    if(toggle)toggle.onchange=()=>save(toggle.checked).catch(error=>{
      if(toggle.isConnected)document.getElementById('forum-error').textContent=error.message;
    });
  }
  window.DragonTopicActions={connect};
})();
