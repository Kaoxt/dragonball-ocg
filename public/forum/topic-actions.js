(() => {
  const {esc}=window.DragonForum;
  const settings='/account/#notifications';
  const icon=path=>`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

  function preferences({button,state,title,category,save}) {
    const dialog=document.createElement('dialog');
    dialog.id='forum-follow-dialog';
    dialog.setAttribute('aria-labelledby','forum-follow-title');
    const choices=[
      ['immediate',category?'A notification for each new topic':'A notification for each new reply'],
      ['daily','One notification per day'],
      ['weekly','One notification per week'],
      ['none','No notifications']
    ];
    const followers=(state.publicFollowers||[]).map(member=>
      `<a href="/forums/#member/${encodeURIComponent(member.memberId)}">${esc(member.author)}</a>`).join(', ');
    dialog.innerHTML=`<form>
      <header><h2 id="forum-follow-title">Follow ${esc(title)}</h2>
        <button type="button" aria-label="Close follow settings">${icon('<path d="m5 5 14 14M19 5 5 19"/>')}</button>
      </header>
      <fieldset><legend>Send me</legend>
        ${choices.map(([value,label])=>`<div class="follow-choice">
          <label><input type="radio" name="frequency" value="${value}" ${value===(state.frequency||'immediate')?'checked':''} required>${label}</label>
          ${value==='immediate'?`<a href="${settings}">Change my default notifications</a>`:''}
        </div>`).join('')}
      </fieldset>
      <div class="follow-visibility">
        <label><input name="publicly" type="checkbox" ${state.publicly?'checked':''}>Let others see that I follow this</label>
        ${followers?`<p>Public followers · ${followers}</p>`:''}
      </div>
      <p class="follow-error" role="alert"></p>
      <footer>
        <a href="${settings}">${icon('<circle cx="12" cy="12" r="3"/><path d="m9 3 1-2h4l1 3 2 1 3-1 2 4-2 2v4l2 2-2 4-3-1-2 1-1 3h-4l-1-3-2-1-3 1-2-4 2-2v-4L2 8l2-4 3 1 2-1Z"/>')} Notification Settings</a>
        ${state.following?'<button type="submit" value="unfollow">Unfollow</button>':''}
        <button type="submit" value="save">${state.following?'Save changes':'Follow'}</button>
      </footer>
    </form>`;
    const form=dialog.querySelector('form');
    const error=form.querySelector('[role=alert]');
    form.querySelector('header button').onclick=()=>dialog.close();
    dialog.onclick=event=>{if(event.target===dialog)dialog.close();};
    dialog.onclose=()=>{
      button.setAttribute('aria-expanded','false');
      dialog.remove();
      if(button.isConnected)button.focus({preventScroll:true});
    };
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
    document.body.append(dialog);
    button.setAttribute('aria-expanded','true');
    dialog.showModal();
  }

  // Keep the reply editor switch and the header in sync, including on failure.
  function connect({button,mirror,state,id,title,category=false,toggle,refresh,authenticated}) {
    const controls=mirror?[button,mirror]:[button];
    if(!authenticated){
      for(const control of controls)control.onclick=()=>location.assign('/account/?next='+encodeURIComponent(location.pathname+location.search+location.hash));
      return;
    }
    async function save(following,options) {
      for(const control of controls)control.disabled=true;
      if(toggle)toggle.disabled=true;
      try{
        const result=await window.DragonForum.api({},{action:category?'categoryFollow':'follow',id,following,...options});
        Object.assign(state,result);
        for(const control of controls){
          control.setAttribute('aria-pressed',String(result.following));
          control.querySelector('[data-follow-label]').textContent=result.following?'Following':'Follow';
          control.querySelector('.forum-follow-count').textContent=result.follower_count||'';
        }
        if(button.isConnected)refresh?.();
      }finally{
        for(const control of controls)control.disabled=false;
        if(toggle){
          toggle.defaultChecked=toggle.checked=!!state.following;
          toggle.disabled=false;
        }
      }
    }
    for(const control of controls)control.onclick=()=>preferences({button:control,state,title,category,save});
    if(toggle)toggle.onchange=()=>save(toggle.checked).catch(error=>{
      if(toggle.isConnected)document.getElementById('forum-error').textContent=error.message;
    });
  }
  window.DragonTopicActions={connect};
})();
