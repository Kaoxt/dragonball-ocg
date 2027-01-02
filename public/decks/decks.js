import {setupBuilderSearch} from './builder-search.js?v=20270101';
import {setupLibrary} from './library.js?v=20261231-menu';
import {setupDeckTools} from './deck-tools.js?v=20261231-share';
import {renderGatefoldDetail, renderPersonalityRules} from '../cards/gatefold-detail.js';
import {gatefoldPair, gatefoldLabel, gatefoldStackError} from '../cards/gatefolds.js';
import {cardViewImage,isLandscapeCard,thumbnailLayout} from '../cards/card-view.js';
import {gtBackers} from '../cards/gt-backers.js';
import {cardTypeLabel} from '../cards/card-types.js';
import {personalityStackError, samePersonalityCharacter} from '../cards/personality-identity.js';
import {expandedRuling, deckAdditionError, hiTechAllies, isHiTechPersonality, startsInSenseiDeck, assertDeckEligible, assertTokuiRestrictions} from './eligibility.js?v=20270101-crd';
import {openCardPreview} from './card-preview.js?v=20261226-landscape';
import {setupDeckImages} from './deck-image.js?v=20270101-crd';
import {catalog} from '../cards/catalog.js';
import {sortedDecks} from './gallery.js?v=20261228-avatars';
import {assertBuilderFormat, builderCards, builderFormatError, deckFormatLabel, isDeckFormat} from './format.js?v=20270101-crd';
import {deckAvatars} from './avatars.js?v=20261228-avatars';
import {portrait,portraitCover} from './presentation.js?v=20270101-deck-ball';
import {validateFormat} from '../arena-formats.js?v=20270101-crd';
import {parseDeck} from '../game.js?v=20270101-playmats';
import {createDeck, readDecks, snapshot, count, exportDeck, addCard, selectBacker, removePersonality, removalTarget, deckSize, deckLimit, refreshPersonalityMetadata, deckPlaymat} from './store.js?v=20270101-playmats';
import {PLAYMATS} from '../arena-playmats.js';
import {backerOptions, moveToBacker} from './backer-options.js?v=20261231-folders';
const catalogById = new Map(catalog.map(card => [card.id, card]));
const $ = id => document.getElementById(id);
const node = (tag, text, className) => { const el=document.createElement(tag); if(text!==undefined)el.textContent=text;if(className)el.className=className;return el; };
const button = (text, label, action, className='') => {const b=node('button',text,className);b.type='button';b.setAttribute('aria-label',label);b.onclick=action;return b;};
const workspace=$('deck-workspace');
export async function initialize(result,showLogin){
const {data,userId:syncUser}=result;
let shares=result.shares||{},topics=result.topics||{};
let syncVersion=result.version,syncBusy=false,syncDirty=false,syncBlocked=false,syncTimer;
let visible=48,previewCard,messageTimer,destinationType='',browserReady=false;
function lockBuilder(){syncBlocked=true;syncDirty=false;clearTimeout(syncTimer);for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();showLogin();}
window.addEventListener('dragon:auth-signed-out',lockBuilder);
for(const saved of data.decks){
 refreshPersonalityMetadata(saved);
 // Older single copies may omit qty. Normalize them before any +/- action.
 for(const pile of [saved.cards,saved.senseiDeck])for(const card of pile)card.qty??=1;
}
const requestedDeck=new URLSearchParams(location.search).get('deck');
let deck=data.decks.find(d=>d.id===(requestedDeck||data.active))||data.decks[0]||createDeck();
function message(text){$('builder-message').textContent=text;clearTimeout(messageTimer);messageTimer=setTimeout(()=>$('builder-message').textContent='',4500);}
async function syncDecks(){
 if(!syncUser||syncBusy||syncBlocked||!syncDirty)return;
 syncBusy=true;syncDirty=false;$('save-status').textContent='Saving to account…';
 renderSharing();
 let succeeded=false,retry=true;
 try{const response=await (window.DragonNetwork?.fetch || fetch)('/api/decks',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:syncUser,version:syncVersion,data,listPublic:true})});const result=await response.json();if(response.status===401){lockBuilder();return;}if(!response.ok){retry=response.status>=500;if([400,401,409,413].includes(response.status))syncBlocked=true;throw Error(result.error||'Unable to sync decks.');}syncVersion=result.version;shares=result.shares||{};topics=result.topics||{};succeeded=true;renderSharing();$('save-status').textContent=syncDirty?'Saving to account…':'Saved';}
 catch(e){syncDirty=true;$('save-status').textContent=e.message+' Your edits remain here; export a backup.';message(e.message+' Your edits remain here; open Builder to export a backup.');}
 finally{syncBusy=false;renderSharing();if(syncDirty&&!syncBlocked&&retry)syncTimer=setTimeout(syncDecks,succeeded?0:5000);}
}
function save(touch=true){
 if(!syncUser||workspace.inert)return;
 data.active=data.decks.some(d=>d.id===deck.id)?deck.id:null;syncDirty=true;
 if(touch&&data.active){const now=new Date().toISOString();deck.createdAt||=now;deck.updatedAt=now;}
 $('save-status').textContent=syncBlocked?'Sync paused — export changes and reload':'Saving to account…';
 renderSharing();
 clearTimeout(syncTimer);syncTimer=setTimeout(syncDecks,400);
}
function coverArt(avatar){
 const art=node('span',undefined,'deck-cover');
 art.append(portrait(avatar || {}));
 if(avatar)art.title=avatar.label;
 return art;
}
const folders=setupLibrary({
 data, initial:new URLSearchParams(location.search).get('folder') || (requestedDeck?deck.folderId:null),
 render:library, message, save, blocked:()=>syncBlocked,
 create(format,folderId){
  deck=createDeck(format);
  if(folderId)deck.folderId=folderId;
  data.decks.push(deck);
  refreshBuilderFormat();
  changed();
  showView('builder');
  $('deck-tab').click();
  $('deck-name').select();
 }
});
function library(focusDeckId){
 let focusButton;
 $('deck-tiles').replaceChildren(...sortedDecks(folders.list(),$('deck-sort').value).map(d=>{
  const tile=node('article',undefined,'deck-tile'),open=node('a',undefined,'deck-tile-open');
  open.href='/decks/?view=builder&deck='+encodeURIComponent(d.id);
  open.setAttribute('aria-label',`Open ${d.name||'Untitled deck'}`);
  open.onclick=event=>{if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();selectDeck(d);showView('builder');};
  const {selected}=deckAvatars(d);
  const copy=node('span',undefined,'deck-tile-copy');copy.append(node('strong',d.name||'Untitled deck'));
  const stamp=Date.parse(d.updatedAt||d.createdAt||'');
  if(Number.isFinite(stamp))copy.append(node('span',new Date(stamp).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}),'deck-date'));
  const size=deckSize(d),visibility=d.visibility==='public'?'Public':d.visibility==='unlisted'?'Unlisted':'Private';
  const meta=[size+(size===1?' card':' cards'),deckFormatLabel(d)];
  const summary=node('span',meta.filter(Boolean).join(' · '),'deck-tile-meta');
  summary.append(node('span',' · '+visibility,'deck-visibility'));
  copy.append(summary);
  if(d.backer)copy.append(node('span','GT Backer · '+d.backer.name,'deck-tile-meta'));
  const cover=portraitCover({...selected,mastery:catalogById.get(d.mastery?.id)});
  cover.classList.add('deck-cover');
  if(selected)cover.title=selected.label;
  open.append(cover,copy);
  tile.append(open);
  const options=button('⋮',`Options for ${d.name||'Untitled deck'}`,()=>{selectDeck(d);$('tile-actions-title').textContent=d.name||'Untitled deck';$('tile-actions-dialog').showModal();},'deck-tile-options');
  if(focusDeckId===d.id)focusButton=options;
  tile.append(options);return tile;
 }));
 focusButton?.focus();
}
function closeMenus(){for(const id of ['share-menu','tools-menu'])$(id).open=false;}
function showView(view,updateURL=true){
 if($('playmat-dialog').open)$('playmat-dialog').close();
 if(view==='builder'&&!data.decks.some(d=>d.id===deck.id)){
  showView('library',false);
  history.replaceState(null,'',folders.url);
  folders.choose();
  return;
 }
 closeMenus();
 $('deck-gallery').hidden=view!=='library';$('builder-view').hidden=view!=='builder';
 for(const name of ['public','library','builder'])$(name+'-tab').setAttribute('aria-current',name===view?'page':'false');
 document.title=(view==='library'?'My Decks':deck.name||'Untitled deck')+' | Dragon Ball OCG';
 if(updateURL){const url=view==='library'?folders.url:'/decks/?view=builder&deck='+encodeURIComponent(deck.id);history.pushState(null,'',url);window.scrollTo(0,0);}
 if(view==='library')library();
 else if(!browserReady)browse();
}
function selectDeck(next){deck=next;refreshBuilderFormat();renderDeck();renderCounts();}
function openCover(){
 closeMenus();
 const {choices,selected}=deckAvatars(deck);
 $('cover-title').textContent=choices.length===1?'Deck avatar':'Choose avatar';
 $('cover-empty').hidden=choices.length>0;
 $('cover-note').hidden=!choices.length;
 $('cover-options').replaceChildren(...choices.map(avatar=>{
  const choice=button('',`Use ${avatar.label} as deck avatar`,()=>{
   $('cover-dialog').close();
   if(avatar.id===selected.id)return;
   deck.avatarId=avatar.id;
   delete deck.coverCardId;
   changed();
   if(!$('deck-gallery').hidden)library(deck.id);
  },'cover-choice');
  choice.setAttribute('aria-pressed',String(avatar.id===selected.id));
  choice.append(coverArt(avatar),node('strong',avatar.label));
  return choice;
 }));
 $('cover-dialog').showModal();
}
function changed(){
 if(deck.backer){try{gtBackers.validateDeck(deck);}catch{deck.backer=null;message('The Backer was cleared because it no longer matches this Main Personality or style.');}}
 if(!gtBackers.needsBacker(deck)&&deck.personalities.length===6&&!deck.personalities[5])deck.personalities.length=5;
 if(deck.avatarId && deckAvatars(deck).selected?.id!==deck.avatarId)delete deck.avatarId;
 save();renderDeck();renderCounts();
}
function senseiWarning(){
 const capacity=catalogById.get(deck.sensei?.id)?.senseiDeckSize,side=count(deck.senseiDeck);
 return Number.isInteger(capacity)&&side>capacity?`${deck.sensei.name} allows ${capacity} Sensei Deck cards. You have ${side}.`:'';
}
// A shared copy limit can block a new card while permitting a transfer.
// Check both piles together before changing either one in the saved deck.
function senseiTransfer(card){
 const index=deck.cards.findIndex(c=>c.id===card.id);
 if(index<0)return null;
 const draft=structuredClone(deck);
 const copy=draft.cards[index];
 if(copy.qty>1)copy.qty--;
 else draft.cards.splice(index,1);
 try{addCard(draft,card,'senseiDeck');}catch{return null;}
 return {cards:draft.cards,senseiDeck:draft.senseiDeck};
}
function add(c,destination=$('destination').value,move=false){
 try{
  if(move){
   const transfer=senseiTransfer(c);
   if(!transfer)throw new Error('This copy cannot be moved to the Sensei Deck.');
   Object.assign(deck,transfer);
  }else addCard(deck,c,destination);
  changed();
  const pair=gatefoldPair(c);
  const toSensei=destination==='senseiDeck'||(destination==='auto'&&startsInSenseiDeck(c));
  const status=pair?'Added '+gatefoldLabel(pair)+' · Levels 1 and 2':(move?'Moved ':'Added ')+c.name+(toSensei?' to Sensei Deck':'');
  message(status);
  if($('card-preview').open){
   const warning=toSensei&&senseiWarning();
   updatePreviewEligibility(warning?status+'. '+warning:status);
  }
 }catch(e){message(e.message);$('preview-status').textContent=e.message;}
}
function previewFace(card){
 if(deck.personalities.some(p=>p?.id===card.id)){
  try{return gtBackers.preview(card,deck);}catch(e){message(e.message);}
 }
 return card;
}
function openPreview(c){previewCard=c;const shown=previewFace(c);$('card-preview').dataset.layout=isLandscapeCard(shown)?'landscape':'portrait';$('preview-image').src=cardViewImage(shown.image);$('preview-image').alt=c.name;$('preview-name').textContent=c.name;$('preview-meta').textContent=[c.set,c.number&&`#${c.number}`].filter(Boolean).join(' · ');$('preview-type').textContent=[cardTypeLabel(c.type),c.style,c.level&&`Level ${c.level}`].filter(Boolean).join(' · ');renderPersonalityRules($('preview-rules'),shown,document);renderGatefoldDetail($('preview-gatefold'),c,document);$('download-composite').hidden=!shown.backerId;$('download-composite').href=shown.backerId?shown.downloadImage:'#';$('download-composite').download=c.id+'-with-backer.svg';updatePreviewEligibility();$('card-preview').showModal();}
function updatePreviewEligibility(status=''){
 const destination=$('destination').value;
 const senseiOnly=destination==='senseiDeck'||(destination==='auto'&&startsInSenseiDeck(previewCard));
 const startingOnly=['Mastery','Sensei'].includes(previewCard.type)||isHiTechPersonality(previewCard)||
  previewCard.canBeAlly===false||deck.personalities.some(p=>samePersonalityCharacter(p,previewCard));
 const blocked=builderFormatError(previewCard,deck);
 const error=senseiOnly?'':blocked||deckAdditionError(previewCard,destination,deck.tokui,deck);
 const senseiError=startingOnly?'':blocked||deckAdditionError(previewCard,'senseiDeck',deck.tokui,deck);
 const pair=gatefoldPair(previewCard);
 $('preview-add').hidden=senseiOnly;
 $('preview-add').textContent=pair && ['auto','personalities'].includes(destination)?'Add Both Levels':'Add card';
 $('preview-add').disabled=Boolean(error) || !!pair?.every(face=>deck.personalities[face.level-1]?.id===face.id);
 const sensei=$('preview-add-sensei'),move=Boolean(senseiError&&senseiTransfer(previewCard));
 sensei.hidden=startingOnly;
 sensei.disabled=Boolean(senseiError)&&!move;
 sensei.textContent=move?'Move to Sensei Deck':'Add to Sensei Deck';
 sensei.onclick=()=>add(previewCard,'senseiDeck',move);
 const reason=move?'Copy limit reached. You can move one copy from your Life Deck.':error||senseiError;
 $('preview-status').textContent=status||reason||(senseiOnly&&startingOnly?'This card cannot go in the Sensei Deck.':expandedRuling(previewCard,deck));
}
function totalFor(id){return [...deck.cards,...deck.senseiDeck,...deck.personalities.filter(Boolean),deck.mastery,deck.sensei].filter(c=>c?.id===id).reduce((n,c)=>n+(c.qty||1),0);}
function removeFromBrowser(c){const target=removalTarget(deck,c,$('destination').value);if(!target)return;remove(target.zone,target.card,target.index);}
function renderCounts(){
 const destination=$('destination').value;
 document.querySelectorAll('.remove-card').forEach(b=>{
  const copies=totalFor(b.dataset.id);
  b.disabled=!removalTarget(deck,{id:b.dataset.id},destination);
  b.textContent=copies+' in deck';
  b.title=b.disabled?b.textContent:'Remove one copy';
  b.setAttribute('aria-label',(b.disabled?'':'Remove one ')+catalogById.get(b.dataset.id).name+', '+b.textContent);
 });
 document.querySelectorAll('.add-card').forEach(button=>{
  const card=catalogById.get(button.dataset.id);
  const error=builderFormatError(card,deck)||deckAdditionError(card,destination,deck.tokui,deck);
  button.disabled=Boolean(error);
  button.title=error;
  const pair=gatefoldPair(card);
  if (!error && pair && ['auto','personalities'].includes(destination)) {
    const complete=pair.every(face=>deck.personalities[face.level-1]?.id===face.id);
    button.disabled=complete;
    button.textContent=complete?'Pair Added':'+ Add Pair';
    button.title='Add both matching Hi-Tech levels';
    return;
  }
  button.textContent=card.banned?'Banned':error?'Blocked':'+ Add';
 });
}
function chooseDestination(destination, reveal=false){
 $('destination').value=destination;
 const label={personalities:'Personality',mastery:'Mastery',sensei:'Sensei'}[destination];
 const type=label?[...$('type').options].find(option=>cardTypeLabel(option.value)===label)?.value:'';
 if(type)$('type').value=type;
 else if(destinationType&&$('type').value===destinationType)$('type').value='';
 destinationType=type||'';
 visible=48;browse();
 if(previewCard)updatePreviewEligibility();
 if(reveal){
  $('cards-tab').click();
  if(type)searchPanel.showFilters(true);
  $(type?'type':'query').focus({preventScroll:true});
  $('browse-panel').scrollIntoView({block:'start'});
 }
}
// Rebuild the browser only on a format change. Keep compatible filters, and
// release filters (such as a Z-only set) that would hide every result.
let cardPool, poolFormat;
function refreshBuilderFormat(){
 if(cardPool && poolFormat===deck.format)return;
 poolFormat=deck.format;
 cardPool=builderCards(catalog,deck);
 searchPanel.updatePool(cardPool);
 for(const key of ['set','style','type']){
  const select=$(key),previous=select.value;
  const values=new Set(cardPool.map(c=>c[key]).filter(Boolean));
  select.options.length=1;
  for(const value of [...values].sort())select.add(new Option(key==='type'?cardTypeLabel(value):value,value));
  select.value=values.has(previous)?previous:'';
 }
 if(destinationType!==$('type').value)destinationType='';
 visible=48;
 browserReady=false;
}
function browse(){
 browserReady=true;
 const cards=searchPanel.matchingCards(cardPool);
 $('results').textContent=`${cards.length} card${cards.length===1?'':'s'}`;$('empty-results').hidden=cards.length>0;$('more-cards').hidden=cards.length<=visible;
 $('card-grid').replaceChildren(...cards.slice(0,visible).map(c=>{
  const article=node('article',undefined,'browse-card'),art=button('',`Preview ${c.name}, ${c.set} #${c.number}`,()=>openPreview(c),'card-art');
  const img=node('img');art.dataset.layout=thumbnailLayout(c);
  img.src=cardViewImage(c.image);img.alt=c.name;img.loading='lazy';img.width=1070;img.height=1470;art.append(img);
  art.title=c.name+' · '+c.set+' #'+c.number;
  const addButton=button('+ Add',`Add ${c.name}, ${c.set} #${c.number}`,()=>add(c),'add-card search-angle');addButton.dataset.id=c.id;
  const removeButton=button('',`Remove one ${c.name}, ${c.set} #${c.number}`,()=>removeFromBrowser(c),'remove-card');removeButton.dataset.id=c.id;
  const actions=node('div',undefined,'browse-card-actions');actions.append(removeButton,addButton);
  article.append(art,node('h2',c.name),node('p',`${c.set} #${c.number} · ${cardTypeLabel(c.type)}${c.level?' · L'+c.level:''}`),actions);return article;
 }));renderCounts();
}
function remove(zone,c,index){
 if(zone==='personalities')removePersonality(deck,index);
 else if(zone==='backer')selectBacker(deck,null);
 else if(['mastery','sensei'].includes(zone))deck[zone]=null;
 else{c.qty--;if(c.qty<=0)deck[zone]=deck[zone].filter(x=>x.id!==c.id);}
 changed();
 const pair=zone==='personalities'&&gatefoldPair(c);
 message(zone==='backer'?'Cleared the GT Backer.':pair?'Removed '+gatefoldLabel(pair):'Removed one '+c.name);
}
function row(c,zone,index){
 const card=catalogById.get(c.id)||c;
 const el=node('div',undefined,'deck-row');
 const title=button('',`Preview ${c.name}`,event=>openCardPreview(previewFace(card),event.currentTarget),'row-name');
 title.setAttribute('aria-haspopup','dialog');
 title.title=[c.name,card.set,card.number&&`#${card.number}`].filter(Boolean).join(' · ');
 if(card.image){
  const img=node('img',undefined,'row-thumbnail');
  img.alt='';img.loading='lazy';img.decoding='async';
  img.onerror=()=>img.remove();
  title.dataset.layout=thumbnailLayout(card);
  img.src=cardViewImage(zone==='personalities'?previewFace(card).image:card.image);title.append(img);
 }
 title.append(node('span',c.name,'row-title'));el.append(title);
 const controls=node('div',undefined,'quantity');
 if(zone==='cards'||zone==='senseiDeck'){
 controls.append(button('−',`Remove one ${c.name}`,()=>remove(zone,c,index),'small-control'),node('span',c.qty||1,'copies'),button('+',`Add one ${c.name}`,()=>{try{addCard(deck,c,zone);changed();}catch(e){message(e.message);}},'small-control'));
 }else controls.append(button('×',zone==='backer'?'Clear GT Backer':`Remove ${c.name}`,()=>remove(zone,c,index),'small-control'));
 el.append(controls);return el;
}
// Keep the first row compact until the player asks for all the Life Deck cards.
// Limit displayed rows only. Totals, checks and saving always use the full deck.
const previewSize=5;
let fullLife=false;
function renderLife(){
 const toggle=$('expand-life');
 toggle.hidden=deck.cards.length<=previewSize||$('deck-panel').dataset.layout==='list';
 toggle.setAttribute('aria-expanded',String(fullLife));
 toggle.textContent=fullLife?'Show fewer cards':`Show all ${count(deck.cards)} cards`;
 renderGroups('cards',$('life-list'),'Add cards from Search to start your Life Deck.',!toggle.hidden&&!fullLife);
}
$('expand-life').onclick=()=>{fullLife=!fullLife;renderLife();if(!fullLife)$('expand-life').scrollIntoView({block:'nearest'});};
$('choose-personality').onclick=()=>chooseDestination('personalities',true);
$('add-life').onclick=()=>chooseDestination('cards',true);
function renderGroups(zone,container,empty,compact=false){
 const categories=new Map();
 for(const card of deck[zone]){
  const type=cardTypeLabel(catalogById.get(card.id)?.type||card.type);
  const label=type==='Personality'?'Allies':type||'Other';
  if(!categories.has(label))categories.set(label,[]);
  categories.get(label).push(card);
 }
 container.dataset.compact=String(compact);
 let remaining=previewSize;
 const groups=[];
 for(const label of [...categories.keys()].sort()){
  if(compact&&!remaining)break;
  const cards=categories.get(label).sort((a,b)=>a.name.localeCompare(b.name));
  const section=node('section',undefined,'deck-category');
  const rows=node('div',undefined,'category-cards');
  const visibleCards=compact?cards.slice(0,remaining):cards;
  if(compact){
   section.setAttribute('style','--slots:'+visibleCards.length);
   remaining-=visibleCards.length;
  }
  rows.append(...visibleCards.map(c=>row(c,zone)));
  section.append(node('h3',`${label} (${count(cards)})`),rows);
  groups.push(section);
 }
 container.replaceChildren(...(groups.length?groups:[node('p',empty,'list-empty')]));
}
function renderSharing(){
 $('deck-visibility').value=deck.visibility||'private';$('deck-visibility').disabled=!syncUser;
 const ready=!!syncUser&&['public','unlisted'].includes(deck.visibility)&&!syncDirty&&!syncBusy&&!!shares[deck.id];
 $('share-deck').disabled=!ready;$('native-share').disabled=!ready;
 $('native-share').hidden=typeof navigator.share!=='function';
 const topic=topics[deck.id];
 $('published-deck').hidden=!ready;
 $('deck-comments').hidden=!ready||!topic;
 if(ready)$('published-deck').href=shareURL();
 if(ready&&topic)$('deck-comments').href='/forums/topic/'+topic;
 $('share-note').textContent=deck.visibility==='public'?
   (ready&&!topic?'Discussion unavailable. Your share link still works.':'Public decks appear in Decks and Forums. Anyone can download a copy.'):
   deck.visibility==='unlisted'?'Anyone with the link can view and download this deck.':'Only you can see this deck. Public lists it in Decks and Forums.';
 $('save-deck').disabled=syncBusy||syncBlocked;
}
function renderBacker(){
 const panel=$('gt-backer-panel');panel.hidden=!gtBackers.needsBacker(deck);
 if(panel.hidden)return;
 const options=backerOptions(deck),select=$('gt-backer');
 select.replaceChildren(new Option('Choose a Backer',''),...options.map(o=>new Option(o.label,o.value)));
 select.value=deck.backer?.id||'';
 select.onchange=()=>{
  const choice=options.find(o=>o.value===select.value);
  try{
   if(choice?.source)moveToBacker(deck,choice.card,choice.source);
   else selectBacker(deck,choice?.card||null);
   changed();
   if(choice?.source)message('Moved '+deck.backer.name+' to Main Personality as the GT Backer.');
  }catch(e){message(e.message);renderBacker();}
 };
 // Older saves may include both the Backer and an ordinary copy. Let the
 // player resolve that ambiguity without silently rewriting their decks.
 const moves=$('backer-moves');
 moves.replaceChildren();
 for(const [zone,label] of [['senseiDeck','Sensei Deck'],['cards','Life Deck']]){
  const copy=deck[zone].find(c=>c.id===deck.backer?.id);
  if(!copy)continue;
  const text='Remove one extra copy from '+label;
  moves.append(button(text,text,()=>remove(zone,copy),'quiet-button'));
 }
 $('gt-backer-note').textContent=deck.backer?'This Backer uses no Life or Sensei Deck slot. Extra copies count normally.':options.length?'Choose one Backer for all GT Hi-Tech levels. It uses no Life or Sensei Deck slot.':'No Backers match this Main Personality and Tokui-Waza.';
}
function renderPlaymat(){
 const mat=deckPlaymat(deck);
 $('playmat-preview').src=mat.src;
 $('playmat-name').textContent=mat.name;
 $('choose-playmat').setAttribute('aria-label','Change Arena playmat, '+mat.name);
}
function openPlaymats(){
 closeMenus();
 const selected=deckPlaymat(deck);
 $('playmat-options').replaceChildren(...PLAYMATS.map(mat=>{
  const choice=node('label'),radio=node('input'),image=node('img');
  radio.type='radio';radio.name='playmat';radio.value=mat.id;radio.checked=mat.id===selected.id;
  image.src=mat.src;image.alt='';
  choice.append(radio,image,node('span',mat.name));
  return choice;
 }));
 $('playmat-dialog').showModal();
 $('playmat-options').querySelector(':checked').focus();
}
function renderDeck(){
 renderPlaymat();
 $('builder-format').textContent=deckFormatLabel(deck);
 const {choices,selected}=deckAvatars(deck);
 const action=choices.length===1?'View avatar':'Change avatar';
 $('builder-cover').replaceChildren(portraitCover(selected||{}));
 $('choose-cover').setAttribute('aria-label',selected?action+', '+selected.label:'Choose deck avatar');
 $('tile-cover').textContent=action;
 renderBacker();
 renderSharing();
 $('deck-name').value=deck.name;
 $('deck-name-copy').textContent=deck.name||'Untitled deck';
 $('tokui').value=deck.tokui;
 const emblem=$('tokui-icon');
 emblem.hidden=!$('tokui').value;
 if(!emblem.hidden)emblem.src='/assets/deck-covers/'+$('tokui').value.toLowerCase()+'.webp';
 const total=deckSize(deck),life=count(deck.cards),starting=total-life;
 $('deck-total').textContent=`${total} ${total===1?'card':'cards'}`;
 $('life-count').textContent=life;
 $('starting-count').textContent=starting;
 const side=count(deck.senseiDeck);
 const senseiSection=$('sensei-section');
 if(senseiSection.dataset.deck!==deck.id){
  senseiSection.open=false;
  fullLife=false;
 }else if(side&&!Number($('sensei-count').textContent))senseiSection.open=true;
 senseiSection.dataset.deck=deck.id;
 $('sensei-count').textContent=side;
 $('choose-personality').hidden=deck.personalities.every(Boolean);
 $('personalities').replaceChildren(...deck.personalities.map((c,i)=>{const slot=node('div',undefined,'mp-slot');slot.append(node('span',i+1,'level-number'));slot.append(c?row(c,'personalities',i):button('Choose a personality',`Choose a level ${i+1} personality`,()=>chooseDestination('personalities',true),'row-name empty-slot'));return slot;}));
 if(deck.backer){
  const slot=node('div',undefined,'mp-slot mp-backer');
  slot.append(node('span','Backer','backer-label'),row(deck.backer,'backer'));
  $('personalities').append(slot);
 }
 const extras=[['mastery','Mastery'],['sensei','Sensei']];
 $('starting-extras').replaceChildren(...extras.map(([key,label])=>{
  const el=node('div',undefined,'extra-row');
  if(deck[key])el.dataset.caption=deck[key].name.replace(/ (Mastery|Sensei)$/i,'');
  el.append(node('span',label,'extra-label'),deck[key]?row(deck[key],key):button(`Choose a ${key}`,`Choose a ${label}`,()=>chooseDestination(key,true),'row-name empty-slot'));
  return el;
 }));
 renderLife();
 renderGroups('senseiDeck',$('sensei-list'),'Open a card in Search and choose “Add to Sensei Deck”.');
 const checks=hiTechAllies(deck).map(({card,zone})=>`${card.name}: remove this Hi-Tech Personality from the ${zone==='cards'?'Life Deck':'Sensei Deck'}; it cannot be an Ally.`);
 try{gtBackers.validateDeck(deck,{required:true});}catch(e){checks.push(e.message);}
 const gatefoldError=gatefoldStackError(deck.personalities);if(gatefoldError)checks.push(gatefoldError);
 const stack=deck.personalities.filter(Boolean);
 if(new Set(stack.map(c=>c.id)).size!==stack.length)checks.push('Remove duplicate Main Personality cards: use each card only once.');
 const stackError=personalityStackError(stack);if(stackError)checks.push(stackError);
 if(total<50||total>deckLimit(deck))checks.push(`Deck size: ${total} of 50–${deckLimit(deck)} cards (${life} Life Deck + ${starting} starting cards).`);
 const warning=senseiWarning();
 if(warning)checks.push(warning);
 const last=deck.personalities.findLastIndex(Boolean);
 if(last<2||deck.personalities.slice(0,last+1).some(c=>!c))checks.push('Choose consecutive Main Personality levels starting at level 1 (at least three).');
 if(deck.personalities.some((c,i)=>c?.level&&c.level!==i+1))checks.push('One or more personalities are in the wrong level slot.');
 try{assertBuilderFormat(deck);}catch(e){checks.push(e.message);}
 if(!checks.length){
  try{
   const parsed=parseDeck(exportDeck(deck));
   if(isDeckFormat(deck.format))validateFormat(parsed,deck.format);
   else checks.push(...parsed.warnings);
  }catch(e){checks.push(e.message);}
 }else{if(!deck.cards.length)checks.push('Add cards to your Life Deck.');if(deck.senseiDeck.length&&!deck.sensei)checks.push('Choose a Sensei for your Sensei Deck.');}
 $('checks-summary').textContent=`Deck checks${checks.length?' · '+checks.length+' to review':''}`;
 $('checks-summary').append(node('i'));
 $('checks').replaceChildren(...(checks.length?checks:['Basic tabletop checks passed. Review card-specific restrictions.']).map(t=>node('li',t)));
}
const searchPanel=setupBuilderSearch(document,key=>{
 if(key==='type')destinationType='';
 visible=48;
 browse();
});
refreshBuilderFormat();
$('destination').onchange=()=>chooseDestination($('destination').value);
$('more-cards').onclick=()=>{visible+=48;browse();};
$('deck-name').oninput=()=>{deck.name=$('deck-name').value.slice(0,70);$('deck-name-copy').textContent=deck.name||'Untitled deck';save();library();};$('deck-name').onblur=()=>{if(!deck.name.trim()){deck.name='Untitled deck';save();library();renderDeck();}};
$('deck-visibility').onchange=()=>{
 const visibility=$('deck-visibility').value;
 const error=visibility==='public' && gatefoldStackError(deck.personalities);
 if(error){$('deck-visibility').value=deck.visibility||'private';message(error);return;}
 deck.visibility=visibility;changed();
};
const shareURL=()=>location.origin+'/decks/shared.html?id='+encodeURIComponent(shares[deck.id]);
$('share-deck').onclick=async()=>{if($('share-deck').disabled)return;try{await navigator.clipboard.writeText(shareURL());message('Share link copied');}catch{window.prompt('Copy your public deck link',shareURL());}closeMenus();};
$('native-share').onclick=async()=>{if($('native-share').disabled)return;try{await navigator.share({title:deck.name,url:shareURL()});}catch(e){if(e.name!=='AbortError')message('Unable to share. Use Copy share link instead.');}closeMenus();};
$('export-deck').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(exportDeck(deck),null,2)],{type:'application/json'}));const link=node('a');link.href=url;link.download=(deck.name.replace(/[^a-z0-9_-]+/gi,'-')||'deck')+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);closeMenus();};
$('tokui').onchange=()=>{
 const next=$('tokui').value;
 try { assertTokuiRestrictions(deck,next); }
 catch(error) { $('tokui').value=deck.tokui;message(error.message);return; }
 deck.tokui=next;changed();
};
$('duplicate-deck').onclick=()=>{if(data.decks.length>=100){message('You have reached 100 decks. Remove a deck before duplicating another.');return;}try{assertDeckEligible(deck);}catch(e){message(e.message);return;}deck=structuredClone(deck);deck.id=crypto.randomUUID();deck.visibility='private';deck.createdAt=new Date().toISOString();deck.name=(deck.name+' copy').slice(0,70);data.decks.push(deck);changed();library();showView('builder');message('Deck duplicated');};
function confirmDeletion(){$('delete-name').textContent=`“${deck.name||'Untitled deck'}” will be removed from ${syncUser?'your account':'this browser'}.`;$('delete-dialog').showModal();}
$('cancel-delete').onclick=()=>$('delete-dialog').close();
$('confirm-delete').onclick=()=>{data.decks=data.decks.filter(d=>d.id!==deck.id);deck=data.decks[0]||createDeck();refreshBuilderFormat();save(false);renderDeck();renderCounts();library();$('delete-dialog').close();showView('library');message('Deck deleted');};
$('close-preview').onclick=()=>$('card-preview').close();$('preview-add').onclick=()=>add(previewCard);
function setDeckLayout(layout){
 $('deck-panel').dataset.layout=layout;
 for(const name of ['grid','list'])$('builder-'+name).setAttribute('aria-pressed',String(layout===name));
}
const layoutKey='dragon-deck-layout';
setDeckLayout('grid');
try{if(localStorage.getItem(layoutKey)==='list')setDeckLayout('list');}catch{ /* Storage may be disabled. */ }
for(const layout of ['grid','list'])$('builder-'+layout).onclick=()=>{
 setDeckLayout(layout);
 renderLife();
 try{localStorage.setItem(layoutKey,layout);}catch{ /* Keep the choice for this page. */ }
};
for(const view of ['cards','deck'])$(view+'-tab').onclick=()=>{
 const layout=document.querySelector('.builder-layout');
 if(layout.dataset.view===view)return;
 layout.dataset.view=view;
 for(const v of ['cards','deck'])$(v+'-tab').setAttribute('aria-pressed',String(v===view));
 if(window.matchMedia?.('(max-width: 1100px)').matches)window.scrollTo(0,0);
};
$('library-tab').onclick=e=>{
 e.preventDefault();
 // Leave through the same workspace so a pending autosave keeps its draft.
 if(syncDirty&&!syncBusy&&!syncBlocked){clearTimeout(syncTimer);void syncDecks();}
 showView('library');
 $('gallery-title').focus({preventScroll:true});
};
$('builder-tab').onclick=e=>{e.preventDefault();showView('builder');};
$('empty-new-deck').onclick=()=>$('new-deck').click();
$('gallery-import').onclick=()=>$('import-deck-image').click();
if(new URLSearchParams(location.search).get('import')==='1'){
 $('gallery-import').classList.add('deck-action');
}
$('save-deck').onclick=()=>{save(false);clearTimeout(syncTimer);syncDecks();};
$('choose-cover').onclick=openCover;
$('choose-playmat').onclick=openPlaymats;
$('cancel-playmat').onclick=()=>$('playmat-dialog').close();
$('playmat-form').onsubmit=()=>{
 const selected=$('playmat-form').elements.playmat.value;
 if(selected===deckPlaymat(deck).id)return;
 if(selected==='classic')delete deck.playmat;
 else deck.playmat=selected;
 renderPlaymat();
 save();
};
$('close-cover').onclick=()=>$('cover-dialog').close();
$('close-tile-actions').onclick=()=>$('tile-actions-dialog').close();
for(const action of ['edit','cover','move','share','qr','duplicate','delete'])$('tile-'+action).onclick=()=>{
 $('tile-actions-dialog').close();
 if(action==='edit')showView('builder');
 else if(action==='cover')openCover();
 else if(action==='move')folders.move(deck);
 else if(action==='qr')$('export-deck-image').click();
 else if(action==='share'){showView('builder');$('share-menu').open=true;$('share-menu').querySelector('summary').focus();}
 else if(action==='delete')confirmDeletion();
 else $('duplicate-deck').click();
};
$('deck-sort').onchange=library;
for(const layout of ['grid','list'])$('gallery-'+layout).onclick=()=>{$('deck-tiles').dataset.layout=layout;for(const name of ['grid','list'])$('gallery-'+name).setAttribute('aria-pressed',String(name===layout));};
setupDeckTools($('tools-menu'),()=>deck,()=>{
 const profile=window.DragonSession?.profile;
 return profile?.displayName || profile?.username || '';
},$('share-menu'));
window.addEventListener('popstate',()=>{const params=new URLSearchParams(location.search),next=data.decks.find(d=>d.id===params.get('deck'));folders.restore(params.get('folder')||next?.folderId);if(next)selectDeck(next);showView(params.get('view')==='builder'||next?'builder':'library',false);});
const syncNote=document.querySelector('.storage-note');
syncNote.textContent='Autosaved to your account across devices. Download the deck QR code from Share to keep a backup.';
let browserData;
try { browserData=readDecks(); } catch { /* Browser storage is optional for account decks. */ }
if(browserData?.decks.some(d=>d.cards.length||d.personalities.some(Boolean)||d.mastery||d.sensei)){
 const importButton=button('Import browser decks','Import decks saved in this browser',()=>{
  if(syncBlocked){message('Account sync is paused. Reload before importing.');return;}
  const ids=new Set(data.decks.map(d=>d.id)),additions=[];
  try{
   for(const saved of browserData.decks){
    if(ids.has(saved.id))continue;
    if(ids.size>=100)throw Error('You can save up to 100 decks. Remove a deck before importing.');
    const copy={...structuredClone(saved),visibility:'private',folderId:folders.id};
    // Historical display labels such as "Expanded" are not a fixed format.
    if(!isDeckFormat(copy.format))delete copy.format;
    assertBuilderFormat(copy);
    assertDeckEligible(copy);
    additions.push(copy);
    ids.add(copy.id);
   }
  }catch(e){message(e.message);return;}
  if(!additions.length){message('These browser decks are already in your account.');return;}
  data.decks.push(...additions);
  deck=additions.at(-1);
  refreshBuilderFormat();
  changed();
  if(!$('builder-view').hidden&&!browserReady)browse();
  library();
  message(`Imported ${additions.length} browser decks`);
 });
 syncNote.after(importButton);
}
window.addEventListener('beforeunload',event=>{if(syncUser&&(syncDirty||syncBusy)){event.preventDefault();event.returnValue='';}});
workspace.hidden=false;workspace.inert=false;
renderDeck();
if(new URLSearchParams(location.search).get('new')==='1'){
 history.replaceState(null,'',folders.url);
 showView('library',false);
 $('new-deck').click();
}
else showView(requestedDeck||new URLSearchParams(location.search).get('view')==='builder'?'builder':'library',false);


const images=setupDeckImages({catalog,getDeck:()=>deck,onImport:imported=>{if(syncBlocked)throw Error('Account sync is paused. Export your changes and reload before importing.');if(data.decks.length>=100)throw Error('You have reached 100 decks. Remove a deck before importing another.');assertDeckEligible(imported);imported.folderId=folders.id;data.decks.push(imported);deck=imported;refreshBuilderFormat();changed();library();showView('builder');$('deck-tab').click();message('Imported as a new private deck');}});

$('deck-loading').hidden=true;
const params=new URLSearchParams(location.search);
if(params.get('view')==='library'&&params.get('copy')){
 const id=params.get('copy');
 history.replaceState(null,'','/decks/?view=library');
 await images.previewSharedCopy(id);
}
}
