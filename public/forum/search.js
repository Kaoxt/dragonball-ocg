const {esc,rows} = window.DragonForum;

const periods = [
  ['any','Any time'], ['day','Last 24 hours'], ['week','Last week'], ['month','Last month'],
  ['half','Last six months'], ['year','Last year'], ['custom','Custom']
];
const scopes = [['all','Titles and posts'],['titles','Titles only'],['body','Posts only']];
const matches = [['all','All of my search terms'],['any','Any of my search terms']];
const sorts = [['updated','Recently updated'],['start','Newest topics'],['start:asc','Oldest topics'],
  ['views','Most viewed'],['replies','Most replies'],['helpful','Most liked'],['title','Title (A–Z)']];
const defaults = {scope:'all',match:'all',created:'any',updated:'any',sort:'updated'};
const fields = ['q','category','author','scope','match','minReplies','maxReplies','minViews','maxViews',
  'created','createdFrom','createdTo','updated','updatedFrom','updatedTo','sort','direction','page'];

// The hash is shareable. Only carry search controls into the list endpoint.
function filters(params) {
  const clean = new URLSearchParams();
  for (const name of fields) {
    const value = params.get(name)?.trim();
    if (value && defaults[name]!==value) clean.set(name,value);
  }
  for (const group of ['updated','created']) {
    if (clean.get(group)!=='custom') {
      clean.delete(group+'From');
      clean.delete(group+'To');
    }
  }
  if (!clean.size && params.has('q')) clean.set('q','');
  return clean;
}

export function request(params) {
  const query = filters(params);
  if (!query.size) return {view:'categories'};
  return {...Object.fromEntries(query),view:'list',advanced:1,offset:new Date().getTimezoneOffset()};
}

function radioGroup(name,label,choices,value,extra='') {
  return `<fieldset><legend>${label}</legend>${choices.map(([key,text])=>`
    <label class="search-radio"><input type="radio" name="${name}" value="${key}"${key===value?' checked':''}>${text}</label>`).join('')}${extra}</fieldset>`;
}
function range(label,name,query,isDate=false) {
  const names = isDate ? [name+'From',name+'To'] : ['min'+name,'max'+name];
  const bounds = isDate ? ['From','To'] : ['Minimum','Maximum'];
  return `<div class="search-bounds" data-range="${name}"${isDate?' data-dates':''}>${names.map((key,i)=>`
    <label>${bounds[i]}<input aria-label="${label} ${bounds[i].toLowerCase()}" name="${key}" value="${esc(query.get(key))}"
      ${isDate?'type="date"':'type="number" min="0" max="99999999" inputmode="numeric" placeholder="Any"'}></label>`).join('')}</div>`;
}

function advanced(query,categories) {
  const dates = (name,label)=>radioGroup(name,label,periods,query.get(name)||'any',range(label,name,query,true));
  return `<div class="search-grid">
    <label>Forum<select name="category"><option value="">All forums</option>${categories.map(c=>
      `<option value="${c.id}"${c.id===Number(query.get('category'))?' selected':''}>${esc(c.name)}${c.archived?' (archived)':''}</option>`).join('')}</select></label>
    <label>Author<input name="author" maxlength="80" value="${esc(query.get('author'))}" placeholder="Member name"></label>
    <fieldset><legend>Replies</legend>${range('Replies','Replies',query)}</fieldset>
    <fieldset><legend>Views</legend>${range('Views','Views',query)}</fieldset>
    ${radioGroup('scope','Find results in',scopes,query.get('scope')||'all')}
    ${radioGroup('match','Find results that contain',matches,query.get('match')||'all')}
    ${dates('created','Date created')}${dates('updated','Last updated')}
  </div>`;
}

function summary(query,categories) {
  const parts=[];
  if(query.has('category'))parts.push(categories.find(c=>c.id===Number(query.get('category')))?.name);
  if(query.has('author'))parts.push('Author · '+query.get('author'));
  if(query.has('scope'))parts.push(new Map(scopes).get(query.get('scope')));
  if(query.get('match')==='any')parts.push('Any term');
  for (const name of ['Replies','Views']) {
    const lo=query.get('min'+name),hi=query.get('max'+name);
    if(lo||hi)parts.push(name+' '+(hi?(lo||'0')+'–'+hi:lo+'+'));
  }
  for (const name of ['created','updated']) {
    const value=query.get(name);
    if(!value)continue;
    const span=value==='custom'?[query.get(name+'From')||'Start',query.get(name+'To')||'Today'].join(' – '):new Map(periods).get(value);
    parts.push((name==='created'?'Created':'Updated')+' · '+span);
  }
  return parts.filter(Boolean).map(s=>`<span>${esc(s)}</span>`).join('');
}

function results(data,query,pager) {
  const sortKey=(query.get('sort')||'updated')+(query.get('direction')==='asc'?':asc':'');
  const link=page=>{
    const next=new URLSearchParams(query);
    next.set('page',page);
    return '#search?'+next;
  };
  return `<section class="issue-results" aria-labelledby="search-count">
    <div class="search-result-heading">
      <h3 id="search-count" role="status" tabindex="-1">Found ${data.total} ${data.total===1?'result':'results'}</h3>
      <label>Sort by<select id="search-sort">${sorts.map(([key,label])=>
        `<option value="${key}"${key===sortKey?' selected':''}>${label}</option>`).join('')}</select></label>
    </div>
    ${data.topics.length?rows(data.topics,{search:true}):
      '<div class="issue-empty">No matching topics. Try fewer words or <a href="#search">clear the filters</a>.</div>'}
  </section>${pager(data,link)}`;
}

export function render(root,data,params,{forumNavigation,searchIcon,pager,retry}) {
  document.title='Forum Search | Dragon Ball OCG';
  const query=filters(params);
  const searched=!!data.topics;
  const recap=summary(query,data.categories);
  root.innerHTML=forumNavigation(data,null,'Search')+`
    <section id="community-search" aria-labelledby="search-heading">
      <h2 id="search-heading">Search the Community</h2>
      ${query.get('q')?`<p class="search-description">Showing results for “${esc(query.get('q'))}”</p>`:''}
      <form class="issue-card" role="search" aria-label="Forum Search">
        <div class="search-entry">${searchIcon}<input type="search" name="q" aria-label="Search the forums" maxlength="100"
          value="${esc(query.get('q'))}" placeholder="Search topics and replies…" enterkeyhint="search">
          <button type="submit">${searched?'Search again':'Search'}</button>
        </div>
        <div class="search-actions">
          ${searched?'<a href="#search">Clear search</a>':''}
          <button id="search-toggle" type="button" aria-expanded="false" aria-controls="search-options">More search options</button>
        </div>
        <div id="search-options" hidden>
          ${advanced(query,data.categories)}
          <div class="search-footer"><button type="button" id="cancel-search-options">Cancel</button>
            <button type="submit">Search content</button></div>
        </div>
      </form>
      ${recap?`<div class="search-criteria" aria-label="Search criteria">${recap}</div>`:''}
      ${searched?results(data,query,pager):''}
    </section>`;
  const form=root.querySelector('form[role=search]');
  const toggle=form.querySelector('#search-toggle'), options=form.querySelector('#search-options');
  function expand(show) {
    options.hidden=!show;
    toggle.setAttribute('aria-expanded',String(show));
    toggle.textContent=show?'Fewer search options':'More search options';
  }
  function syncRanges() {
    for (const group of form.querySelectorAll('[data-range]')) {
      const [from,to]=group.querySelectorAll('input');
      const dates=group.hasAttribute('data-dates');
      const active=!dates || form.elements[group.dataset.range].value==='custom';
      group.hidden=!active;
      from.disabled=to.disabled=!active;
      from.required=dates&&active&&!to.value;
      to.setCustomValidity(active && from.valueAsNumber>to.valueAsNumber ?
        (dates?'Choose an end date on or after the start date.':'The maximum must be at least the minimum.'):'');
    }
  }
  syncRanges();
  form.addEventListener('input',syncRanges);
  form.addEventListener('invalid',e=>{if(options.contains(e.target))expand(true);},true);
  toggle.onclick=()=>expand(options.hidden);
  form.querySelector('#cancel-search-options').onclick=()=>{
    const text=form.elements.q.value;
    form.reset();
    form.elements.q.value=text;
    syncRanges();
    expand(false);
    toggle.focus();
  };
  function navigate(next) {
    const hash='#search?'+next;
    if(location.hash===hash)retry();
    else location.hash=hash;
  }
  form.onsubmit=e=>{
    e.preventDefault();
    const next=filters(new FormData(form));
    for(const name of ['sort','direction'])if(query.has(name))next.set(name,query.get(name));
    navigate(next);
  };
  const sort=root.querySelector('#search-sort');
  if(sort)sort.onchange=()=>{
    const next=new URLSearchParams(query);
    const [key,direction]=sort.value.split(':');
    next.delete('page');
    next.delete('direction');
    next.set('sort',key);
    if(direction)next.set('direction',direction);
    navigate(next);
  };
  const target=root.querySelector('#search-count')||root.querySelector('#search-heading');
  if(searched)target.focus({preventScroll:true});
  if(target.getBoundingClientRect().top<0)target.scrollIntoView({block:'start'});
}
