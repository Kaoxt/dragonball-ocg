import {element,link,deckURL,portrait,byline,mastery,comments} from './presentation.js?v=20261228-avatars';
import {deckFormatLabels} from './format-labels.js';

function row(deck){
  const item=element('article','pd-row');
  const info=element('div','pd-title');
  const meta=byline(deck);
  if(deck.format)meta.append(' · '+deck.format);
  info.append(link(deck.title,deckURL(deck.share_id),'pd-open'),meta);
  item.append(info,mastery(deck),element('span','pd-count',deck.card_count),comments(deck),portrait(deck));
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
  root.innerHTML=`<div class="pd-tools">
    <input type="search" maxlength="100" aria-label="Search decks or players" placeholder="Search decks or players">
    <select aria-label="Filter by style"><option value="">All styles</option>
      <option>Black</option><option>Blue</option><option>Freestyle</option><option>Namekian</option><option>Non-Tokui-Waza</option><option>Orange</option><option>Red</option><option>Saiyan</option>
    </select>
    <select aria-label="Filter by format"><option value="">All formats</option></select>
    <select aria-label="Sort public decks"><option value="">Newest first</option><option value="comments">Most discussed</option><option value="name">Name</option></select>
    <a class="pd-new" href="/decks/?view=builder&amp;new=1">＋ New deck</a>
  </div><div class="pd-status" role="status"></div><div class="pd-results"></div><nav class="pd-pages" aria-label="Public deck pages"></nav>`;
  const [search,style,format,sort]=root.querySelectorAll('input,select');
  for(const [key,label] of Object.entries(deckFormatLabels))format.add(new Option(label,key));
  const status=root.querySelector('.pd-status'),results=root.querySelector('.pd-results'),pages=root.querySelector('.pd-pages');
  const loader=document.getElementById('deck-loading');
  status.after(loader);
  search.value=params.get('q')||'';
  style.value=params.get('style')||'';
  const initialFormat=params.get('format');
  if(Object.hasOwn(deckFormatLabels,initialFormat))format.value=initialFormat;
  sort.value=params.get('sort')||'';
  let timer,request;
  async function load(page=1){
    request?.abort();
    request=new AbortController();
    const {signal}=request;
    const query=new URLSearchParams({view:'public'});
    if(search.value.trim())query.set('q',search.value.trim());
    if(style.value)query.set('style',style.value);
    if(format.value)query.set('format',format.value);
    if(sort.value)query.set('sort',sort.value);
    if(page>1)query.set('page',page);
    history.replaceState(null,'','/decks/?'+query);
    status.replaceChildren();
    results.setAttribute('aria-busy','true');
    loader.hidden=false;
    pages.inert=true;
    try{
      const response=await (window.DragonNetwork?.fetch||fetch)('/api/decks?list=1&'+query,{cache:'no-store',signal});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Unable to load decks.');
      if(signal.aborted)return;
      results.replaceChildren();
      pages.replaceChildren();
      status.textContent=data.decks.length?'':search.value||style.value||format.value?'No matching decks. Try a different search or filter.':'No public decks yet. Choose Public in the builder’s Share menu to list a deck.';
      if(data.decks.length){
        const table=element('div','pd-surface'),head=element('div','pd-row pd-head');
        for(const label of ['Deck','Mastery','Cards','Discussion','Main Personality'])head.append(element('span','',label));
        table.append(head,...data.decks.map(row));results.append(table);
      }
      for(const [label,target] of [['Previous',data.page-1],['Next',data.page+1]]){
        if(target<1||target>data.page&&!data.hasMore)continue;
        const button=element('button','',label);
        button.onclick=()=>{load(target);root.scrollIntoView();search.focus({preventScroll:true});};
        pages.append(button);
      }
    }catch{
      if(signal.aborted)return;
      results.replaceChildren();
      pages.replaceChildren();
      status.textContent='Unable to load public decks. ';
      const retry=element('button','','Try again');retry.onclick=()=>load(page);status.append(retry);
    }finally{
      if(!signal.aborted){
        loader.hidden=true;
        results.removeAttribute('aria-busy');
        pages.inert=false;
      }
    }
  }
  search.oninput=()=>{clearTimeout(timer);request?.abort();pages.inert=true;timer=setTimeout(()=>load(),220);};
  sort.onchange=style.onchange=format.onchange=()=>{clearTimeout(timer);load();};
  load(Math.min(10000,Math.max(1,parseInt(params.get('page'),10)||1)));
}
