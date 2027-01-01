import {showReactorProfile} from './reactor-profile.js?v=20270101-reaction-counts';

export {showReactorProfile};

export function showReactionList(trigger,kind,id,reactions,icon){
  const {api,esc}=window.DragonForum;
  const dialog=document.createElement('dialog');
  dialog.id='reaction-details';
  dialog.setAttribute('aria-labelledby','reaction-heading');
  dialog.innerHTML=`<div class="reaction-heading"><h2 id="reaction-heading">See who reacted to this</h2>
    <button type="button" class="site-close" data-dismiss aria-label="Close reaction list" autofocus></button></div>
    <div class="reaction-filters" role="group" aria-label="Filter reactions" hidden></div>
    <div class="reaction-results" aria-live="polite"></div>`;
  const filters=dialog.querySelector('.reaction-filters');
  const results=dialog.querySelector('.reaction-results');
  let request=0;
  function close(member){
    if(dialog.classList.contains('leaving'))return;
    dialog.classList.add('leaving');
    const finish=()=>{
      if(!dialog.open)return;
      dialog.close();
      if(member&&trigger.isConnected)showReactorProfile(member,trigger);
    };
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)finish();
    else setTimeout(finish,200);
  }
  dialog.onclose=()=>{
    dialog.remove();
    if(trigger.isConnected&&!document.querySelector('dialog[open]'))trigger.focus({preventScroll:true});
  };
  dialog.oncancel=event=>{event.preventDefault();close();};
  dialog.onclick=event=>{
    if(event.target.closest('[data-dismiss]'))return close();
    if(event.target===dialog){
      const r=dialog.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close();
    }
    const person=event.target.closest('[data-reactor]');
    if(person)close(person.dataset.reactor);
  };

  function row(person,filter){
    const date=person.created_at?new Date(person.created_at).toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'}):'';
    return `<li><button type="button" data-reactor="${esc(person.member_id)}" aria-haspopup="dialog">
      ${window.DragonIssueMedia.avatar(person.author,person.avatar)}
      <span><strong>${esc(person.author)}</strong>
        <span class="reaction-meta">
          ${filter?'':`<span class="reaction-type" aria-label="${reactions[person.reaction][0]}" role="img">${icon(person.reaction)}</span>`}
          ${date?`<time datetime="${esc(person.created_at)}">${date}</time>`:''}
        </span>
      </span>
    </button></li>`;
  }
  async function load(filter,page=1){
    const current=++request;

    results.innerHTML='<div class="page-loader" role="status" aria-label="Loading reactions"></div>';
    results.scrollTop=0;
    for(const button of filters.children)button.setAttribute('aria-pressed',String(button.dataset.filter===filter));
    try{
      const query={view:'reactions',kind,id,page};
      if(filter)query.reaction=filter;
      const {counts,people,total,pages,page:actualPage}=await api(query);
      page=actualPage;
      if(!dialog.open||current!==request)return;
      const keys=Object.keys(reactions).filter(key=>counts[key]>0);
      // The only reaction may have changed between viewing and tapping the badge.
      if(filter&&!counts[filter]&&total)return load('');
      filters.hidden=!total;
      const restoreFocus=filters.contains(document.activeElement);
      filters.innerHTML=['',...keys].map(key=>
        `<button type="button" data-filter="${key}" aria-pressed="${filter===key}">${key?icon(key)+reactions[key][0]:'All'} (${key?counts[key]:total})</button>`
      ).join('');
      const active=filters.querySelector('[aria-pressed=true]');
      if(restoreFocus)active.focus({preventScroll:true});
      if(!filters.hidden)active.scrollIntoView({block:'nearest',inline:'nearest'});
      results.innerHTML=people.length?`<ul>${people.map(person=>row(person,filter)).join('')}</ul>`:
        '<p>No reactions yet.</p>';
      if(pages>1){
        results.insertAdjacentHTML('beforeend',`<div class="reaction-pages">
          <button type="button" data-page="${page-1}" ${page===1?'disabled':''}>Previous</button>
          <span>${page} of ${pages}</span>
          <button type="button" data-page="${page+1}" ${page>=pages?'disabled':''}>Next</button>
        </div>`);
      }
      results.onclick=event=>{
        const button=event.target.closest('button[data-page]');
        if(button)load(filter,Number(button.dataset.page));
      };
    }catch{
      if(!dialog.open||current!==request)return;
      results.innerHTML='<p>Could not load reactions. <button type="button">Try again</button></p>';
      results.querySelector('button').onclick=()=>load(filter,page);
    }
  }
  filters.onclick=event=>{
    const button=event.target.closest('[data-filter]');
    if(button&&button.getAttribute('aria-pressed')!=='true')load(button.dataset.filter);
  };
  document.body.append(dialog);
  dialog.showModal();
  load(trigger.dataset.breakdown);
}
