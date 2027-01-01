import {element,link,deckURL,portrait,portraitCover,byline,mastery,comments} from './presentation.js?v=20261231-deck-views';
import {deckFormatLabels} from './format-labels.js';

const batchSize=8;
const icon=path=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const caret=icon('m6 9 6 6 6-6');

function row(deck){
  const item=element('article','pd-row');
  const info=element('div','pd-title');
  const meta=byline(deck);
  if(deck.format)meta.append(' · '+deck.format);
  info.append(link(deck.title,deckURL(deck.share_id),'pd-open'),meta);
  item.append(info,mastery(deck),element('span','pd-count',deck.card_count),deck.topic_id?comments(deck):element('span','pd-comments','—'),portrait(deck));
  return item;
}

function tile(deck){
  const item=element('article','directory-tile');
  const cover=portraitCover(deck);
  const open=link(deck.title,deckURL(deck.share_id),'pd-open');
  const info=byline(deck);
  open.title=[deck.title,info.textContent,cover.title].filter(Boolean).join('\n');
  const count=deck.card_count+(deck.card_count===1?' card':' cards');
  const meta=element('span','directory-meta',[count,deck.format].filter(Boolean).join(' · '));
  item.append(cover,open,meta,info);
  if(deck.topic_id){
    const thread=comments(deck);
    thread.classList.toggle('has-replies',deck.comments>0);
    cover.append(thread);
  }
  return item;
}

export function showDirectory(params){
  const root=document.getElementById('public-gallery');
  const workspace=document.getElementById('deck-workspace');
  for(const id of ['deck-access','deck-gallery','builder-view'])document.getElementById(id).hidden=true;
  document.getElementById('public-tab').setAttribute('aria-current','page');
  document.getElementById('library-tab').removeAttribute('aria-current');
  document.title='Public Decks | Dragon Ball OCG';
  root.hidden=false;workspace.inert=false;workspace.hidden=false;
  const create=link('','/decks/?view=builder&new=1','directory-action directory-new');
  create.innerHTML=icon('M12 5v14M5 12h14')+'New deck';
  workspace.querySelector('.builder-heading').append(create);
  root.innerHTML=`<div class="directory-toolbar">
    <div class="directory-search search-entry">${icon('M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5')}
      <input type="search" maxlength="100" aria-label="Search decks or players" placeholder="Search decks or players" aria-keyshortcuts="/" autocomplete="off">
      <kbd aria-hidden="true">/</kbd>
    </div>
    <select id="directory-sort" aria-label="Sort public decks"><option value="">Newest first</option><option value="comments">Most replies</option><option value="name">Name</option></select>
    <button id="directory-order" class="directory-action" type="button" aria-label="Reverse sort order" title="Reverse sort order">${icon('M6 3v18m-4-4 4 4 4-4M13 5h9m-9 5h6m-6 5h3')}</button>
    <button id="directory-toggle" class="directory-action" type="button" aria-controls="directory-filters" aria-expanded="false">
      ${icon('M3 5h8m4 0h6M3 12h2m4 0h12M3 19h11m4 0h3M13 3v4M7 10v4M16 17v4')}
      Filters<span hidden></span>${caret}
    </button>
    <div id="directory-filters" hidden>
      <select aria-label="Filter by style"><option value="">All styles</option>
        <option>Black</option><option>Blue</option><option>Freestyle</option><option>Namekian</option><option>Non-Tokui-Waza</option><option>Orange</option><option>Red</option><option>Saiyan</option>
      </select>
      <select aria-label="Filter by format"><option value="">All formats</option></select>
      <button class="directory-action" type="button">Reset filters</button>
    </div>
  </div>
  <div class="directory-views" role="group" aria-label="Public deck display">
    <button class="directory-action" type="button" data-view="list" aria-label="List view" title="List view">${icon('M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01')}</button>
    <button class="directory-action" type="button" data-view="grid" aria-label="Grid view" title="Grid view">${icon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z')}</button>
  </div>
  <div class="pd-status" role="status"></div><div class="pd-results"></div><nav class="pd-pages" aria-label="Public deck pages"></nav>`;
  const [search,sort,style,format]=root.querySelectorAll('input,select');
  root.querySelector('.directory-search').onclick=()=>search.focus();
  const direction=root.querySelector('#directory-order'),toggle=root.querySelector('#directory-toggle');
  const filters=root.querySelector('#directory-filters'),badge=toggle.querySelector('span');
  for(const [key,label] of Object.entries(deckFormatLabels))format.add(new Option(label,key));
  const status=root.querySelector('.pd-status'),results=root.querySelector('.pd-results'),pages=root.querySelector('.pd-pages');
  const loader=document.getElementById('deck-loading');
  status.after(loader);
  search.value=params.get('q')||'';
  for(const [key,field] of [['style',style],['format',format],['sort',sort]]){
    const value=params.get(key);
    if(value && Array.from(field.options).some(option=>option.value===value))field.value=value;
  }
  let reversed=params.get('order')==='reverse';
  let timer,request;
  function setFilters(open){
    filters.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
  }
  setFilters(Boolean(style.value||format.value));
  toggle.onclick=()=>setFilters(filters.hidden);
  document.addEventListener('keydown',event=>{
    if(event.key!=='/'||event.ctrlKey||event.metaKey||event.altKey||event.defaultPrevented)return;
    if(event.target.isContentEditable||event.target.matches('input,select,textarea')||document.querySelector('dialog[open]'))return;
    event.preventDefault();search.focus();search.select();
  });

  // Layout is a display preference. Keep the API query and loaded pages intact.
  const visible=[],views=root.querySelectorAll('.directory-views button');
  function appendDecks(decks){
    const list=results.dataset.layout==='list';
    if(list&&decks.length&&!results.firstChild){
      const head=element('div','pd-row pd-head');
      for(const label of ['Deck','Mastery','Cards','Discussion','Main Personality'])head.append(element('span','',label));
      results.append(head);
    }
    const items=decks.map(list?row:tile);
    results.append(...items);
    return items[0];
  }
  function setLayout(layout){
    results.dataset.layout=layout;
    for(const button of views)button.setAttribute('aria-pressed',String(button.dataset.view===layout));
    results.replaceChildren();
    appendDecks(visible);
  }
  function updateURL(query){
    const url=new URLSearchParams(query);
    if(results.dataset.layout==='grid')url.set('layout','grid');
    else url.delete('layout');
    history.replaceState(null,'','/decks/?'+url);
  }
  setLayout(params.get('layout')==='grid'?'grid':'list');
  for(const button of views)button.onclick=()=>{
    if(button.dataset.view===results.dataset.layout)return;
    setLayout(button.dataset.view);
    updateURL(location.search);
  };

  // Fetch another page only when all its predecessors are visible.
  function showBatch(data,offset,firstPage){
    const next=offset+batchSize;
    const batch=data.decks.slice(offset,next);
    const moveFocus=pages.contains(document.activeElement);
    visible.push(...batch);
    const first=appendDecks(batch);
    pages.replaceChildren();
    if(firstPage>1){
      const previous=element('button','directory-action','Previous');
      previous.onclick=()=>{load(firstPage-1);root.scrollIntoView();search.focus({preventScroll:true});};
      pages.append(previous);
    }
    const left=data.decks.length-next;
    if(left>0||data.hasMore){
      const more=element('button','directory-action','Load more'+(data.hasMore?'':' ('+left+')'));
      more.insertAdjacentHTML('beforeend',caret);
      more.onclick=()=>left>0?showBatch(data,next,firstPage):load(data.page+1,firstPage);
      pages.append(more);
    }
    if(moveFocus)first?.querySelector('.pd-open').focus({preventScroll:true});
  }

  async function load(page=1,firstPage=page){
    request?.abort();
    request=new AbortController();
    const {signal}=request;
    const query=new URLSearchParams({view:'public'});
    if(search.value.trim())query.set('q',search.value.trim());
    if(style.value)query.set('style',style.value);
    if(format.value)query.set('format',format.value);
    if(sort.value)query.set('sort',sort.value);
    if(reversed)query.set('order','reverse');
    if(firstPage>1)query.set('page',firstPage);
    updateURL(query);
    if(page>1)query.set('page',page);
    const active=Number(!!style.value)+Number(!!format.value);
    badge.hidden=!active;badge.textContent=String(active);
    direction.setAttribute('aria-pressed',String(reversed));
    const labels=reversed?['Oldest first','Fewest replies','Name (Z–A)']:['Newest first','Most replies','Name'];
    labels.forEach((text,i)=>sort.options[i].textContent=text);
    status.replaceChildren();
    results.setAttribute('aria-busy','true');
    loader.hidden=false;
    pages.inert=true;
    try{
      const response=await (window.DragonNetwork?.fetch||fetch)('/api/decks?list=1&'+query,{cache:'no-store',signal});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Unable to load decks.');
      if(signal.aborted)return;
      if(page===firstPage){visible.length=0;results.replaceChildren();}
      if(!data.decks.length&&!results.childElementCount){
        status.textContent=search.value||style.value||format.value?'No matching decks. Try a different search or filter.':'No public decks yet. Choose Public in the builder’s Share menu to list a deck.';
      }
      showBatch(data,0,firstPage);
    }catch{
      if(signal.aborted)return;
      status.textContent='Unable to load public decks. ';
      const retry=element('button','directory-action','Try again');retry.onclick=()=>load(page,firstPage);status.append(retry);
    }finally{
      if(!signal.aborted){
        loader.hidden=true;
        results.removeAttribute('aria-busy');
        pages.inert=false;
      }
    }
  }
  function refresh(){clearTimeout(timer);load();}
  search.oninput=()=>{clearTimeout(timer);request?.abort();pages.inert=true;timer=setTimeout(refresh,220);};
  style.onchange=format.onchange=refresh;
  sort.onchange=()=>{reversed=false;refresh();};
  direction.onclick=()=>{reversed=!reversed;refresh();};
  filters.querySelector('button').onclick=()=>{style.value=format.value='';refresh();};
  load(Math.min(10000,Math.max(1,parseInt(params.get('page'),10)||1)));
}
