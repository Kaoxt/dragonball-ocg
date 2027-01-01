import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {promoDirectory,GT_PROMOTIONAL_SET} from '../public/cards/promo-collections.js';
import {setDirectoryHTML,setHeader} from '../public/cards/set-directory.js';
import {renderGatefoldDetail} from '../public/cards/gatefold-detail.js';
import {cardViewImage,isLandscapeCard,thumbnailLayout} from '../public/cards/card-view.js';
import {cardTypeLabel} from '../public/cards/card-types.js';
import {catalog} from '../public/cards/catalog.js';
import {createCardFilters,cardRarity} from '../public/cards/card-filters.js';
import {cardPath,setPath,numberSlug,catalogRoute,catalogSets,browserSets,PROMOTIONAL_SET,promoCategory,cardInSet,comparePromoCategories} from '../public/cards/card-links.js';

// Run the real browser module against a small DOM/history adapter, without a browser process.
const source=readFileSync(new URL('../public/cards/cards.js',import.meta.url),'utf8').replace(/^import .*\n/gm,'');
const html=readFileSync(new URL('../public/cards/index.html',import.meta.url),'utf8');
function browser(path='/cards/',navigatorOverrides={}) {
  class Element {
    constructor(tag='div'){this.tagName=tag;this.children=[];this.options=[];this.value='';this.open=false;this.events={};this.dataset={};}
    add(option){this.options.push(option);}
    append(...children){this.children.push(...children);}
    replaceChildren(...children){this.children=children;if(this.tagName==='select')this.options=children;}
    getAttribute(name){return this[name]??null;}
    setAttribute(name,value){this[name]=value;}
    addEventListener(name,fn){this.events[name]=fn;}
    showModal(){this.open=true;} close(){this.open=false;}
    focus(){this.focused=true;} select(){this.selected=true;} scrollIntoView(){}
  }
  const elements=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(match=>[match[1],new Element()]));
  const directoryHeading=new Element();
  elements['set-grid'].querySelector=selector=>selector==='.set-directory-heading'?directoryHeading:null;
  for(const key of ['set','subset','type','style','series','rarity']){elements[key].tagName='select';elements[key].options=[{value:''}];}
  elements.sort.options=[{value:'number'},{value:'name'}];elements.sort.value='number';
  elements.filters.reset=()=>{for(const key of ['set','subset','type','style','series','rarity'])elements[key].value='';};
  const events={},location={origin:'https://dragonballocg.com',assign(value){this.assigned=value;}};
  const setLocation=path=>{const url=new URL(path,location.origin);location.pathname=url.pathname;location.search=url.search;};
  setLocation(path);
  const window={addEventListener:(name,fn)=>events[name]=fn,matchMedia:()=>({matches:false,addEventListener(){}})};
  const entries=[{path,state:null}];let position=0,removed=0,copied='';
  const move=()=>{setLocation(entries[position].path);events.popstate?.();};
  const history={get state(){return entries[position].state;},
    pushState(state,unused,path){entries.splice(position+1);entries.push({path,state});position++;setLocation(path);},
    replaceState(state,unused,path){entries[position]={path,state};setLocation(path);},
    back(){if(position){position--;move();}},forward(){if(position<entries.length-1){position++;move();}}};
  const document={getElementById:id=>elements[id],createElement:tag=>new Element(tag),createElementNS:(ns,tag)=>new Element(tag),title:''};
  const context=vm.createContext({createCardFilters,cardRarity,numberSlug,promoDirectory,renderGatefoldDetail,cardViewImage,isLandscapeCard,thumbnailLayout,cardTypeLabel,catalog,cardPath,setPath,catalogRoute,catalogSets,browserSets,PROMOTIONAL_SET,promoCategory,cardInSet,comparePromoCategories,document,window,location,history,URL,URLSearchParams,setDirectoryHTML,setHeader,
    Option:class{constructor(text,value){this.text=text;this.value=value;}},
    localStorage:{removeItem(){removed++;}},navigator:{clipboard:{writeText:async value=>{copied=value;}},...navigatorOverrides}});
  vm.runInContext(source,context);
  return {elements,location,history,events,document,removed:()=>removed,copied:()=>copied,
    click:element=>element.onclick({button:0,preventDefault(){}})};
}

const pageSize=54;
const gtPromo=card=>card.game==='Dragon Ball GT'||card.subset==='GT Preview';
const grid=b=>b.elements['card-grid'].children;
const pageLink=(b,n)=>b.elements['pagination-top'].children.find(el=>el['aria-label']===`Page ${n}`);

test('initial pageshow keeps the rendered grid and a cache restore resyncs the URL',()=>{
 const b=browser('/cards/saiyan-saga/'),initial=grid(b);
 assert.ok(initial.length);
 b.events.pageshow({persisted:false});
 assert.equal(grid(b),initial);
 b.history.replaceState(null,'','/cards/trunks-saga/');
 b.events.pageshow({persisted:true});
 assert.match(grid(b)[0].href,/^\/cards\/trunks-saga\//);
});

test('card pages wait for the session before assigning artwork, except the lightweight deck router',async()=>{
 for(const [page,entry] of [['cards/index','/cards/cards.js'],['decks/index','/decks/entry.js'],['decks/shared','/decks/shared.js']]){
  const markup=readFileSync(new URL('../public/'+page+'.html',import.meta.url),'utf8');
  const scripts=[...markup.matchAll(/<script [^>]*src="([^"?]+)/g)].map(match=>match[1]);
  const nav=scripts.indexOf('/account/nav.js');
  assert.ok(nav>=0&&nav<scripts.indexOf('/account/card-page.js'),page);
  assert.ok(!scripts.includes(entry),page);
  assert.equal(markup.includes(' data-router'),page==='decks/index',page);
  assert.ok(markup.includes('rel="modulepreload" data-card-page href="'+entry),page);
 }
 const loader=readFileSync(new URL('../public/account/card-page.js',import.meta.url),'utf8').replace('import(','load(');
 const {promise:ready,resolve}=Promise.withResolvers();
 const imports=[];
 const run=vm.runInNewContext('(async()=>{'+loader+'})()',{
  document:{querySelector:()=>({href:'/cards/cards.js',hasAttribute:()=>false})},
  window:{DragonSession:{ready}},load:url=>imports.push(url)
 });
 await new Promise(setImmediate);
 assert.deepEqual(imports,[]);
 resolve();
 await run;
 assert.deepEqual(imports,['/cards/cards.js']);
});

test('each set loads only its own booster header, including both promo collections',()=>{
 const early=['saiyan','frieza','trunks','androids','cell'];
 const sets=promoDirectory(catalog).sets;
 assert.equal(sets.length,17);
 for(const set of sets){
  const page=browser(set.path);
  const logo=page.elements['collection-logo'];
  const name=set.slug.replace(/-saga$/,'');
  assert.equal(logo.hidden,false,set.name);
  assert.equal(logo.alt,set.name);
  assert.equal(logo.src,`/assets/sets/${name}-booster-header.${early.includes(name)?'svg':'webp'}`);
  assert.equal(logo.className,early.includes(name)?'booster-early':'booster-cover');
  assert.equal(page.elements['collection-name'].hidden,true);
 }
 for(const path of ['/cards/','/cards/all/','/cards/not-a-set/']){
  assert.equal(browser(path).elements['collection-logo'].hidden,true);
 }
});

test('Fusion Saga shows the ready cards in printed number order under its approved banner',()=>{
 const b=browser('/cards/fusion-saga/'),el=b.elements;
 assert.equal(el.set.value,'Fusion Saga');
 assert.equal(el['card-link-error'].hidden,true);
 assert.equal(el['collection-logo'].hidden,false);
 assert.match(el['collection-logo'].src,/fusion-booster-header\.webp/);
 assert.equal(el['collection-name'].hidden,true);
 const ready=catalog.filter(card=>card.set==='Fusion Saga').sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true}));
 const links=ready.map(cardPath);
 assert.equal(el['no-results'].hidden,true);
 assert.equal(el['results-count'].textContent,`Showing 1–${Math.min(pageSize,links.length)} of ${links.length} cards in Fusion Saga`);
 assert.equal(el['pagination-top'].hidden,links.length<=pageSize);
 for(let page=1;page<=Math.ceil(links.length/pageSize);page++){
  const view=page===1?b:browser('/cards/fusion-saga/?page='+page);
  assert.deepEqual(grid(view).map(card=>card.href),links.slice((page-1)*pageSize,page*pageSize));
 }
 b.events.pageshow({persisted:true});b.click(el.clear);
 assert.equal(b.location.pathname,'/cards/fusion-saga/');
 assert.equal(el['collection-logo'].hidden,false);
 assert.equal(browser('/cards/').elements['collection-logo'].hidden,true);
 assert.equal(browser('/cards/majin-buu-saga/').elements['collection-logo'].alt,'Majin Buu Saga');
});

test('Promotional Cards replaces the top promo panel and individual subset options',()=>{
 const root=browser();
 assert.equal(root.elements['promo-subsets-section'],undefined);
 assert.equal(root.elements['related-collections'],undefined);
 assert.equal(root.elements.set.options.filter(o=>o.value==='Promotional Cards').length,1);
 assert.ok(!root.elements.set.options.some(o=>o.value==='Movie 7: Super Android 13'));
 assert.ok(!grid(root).some(el=>el.className==='promo-category-heading'));
 root.elements.set.value='Promotional Cards';root.elements.set.onchange();
 assert.equal(root.location.pathname,'/cards/promotional-cards/');
});

test('promos render in named categories across 54-card pages without duplicates or omissions',()=>{
 const links=[],headings=[];
 const promos=catalog.filter(card=>promoCategory(card)&&!gtPromo(card));
 for(let page=1;page<=Math.ceil(promos.length/pageSize);page++){
  const b=browser(`/cards/promotional-cards/?sort=number&page=${page}`);
  assert.equal(b.elements.set.value,'Promotional Cards');
  assert.equal(b.elements['breadcrumb-current'].textContent,'Promotional Cards');
  assert.equal(b.elements['collection-name'].textContent,'Promotional Cards');
  const children=grid(b),cards=children.filter(el=>el.className==='catalog-card');
  assert.equal(children[0].className,'promo-category-heading');
  assert.equal(cards.length,Math.min(pageSize,promos.length-(page-1)*pageSize));
  links.push(...cards.map(el=>el.href));
  headings.push(...children.filter(el=>el.className==='promo-category-heading').map(el=>el.textContent));
  assert.ok(cards.every(el=>el.children[1].tagName==='h3'));
 }
 assert.equal(links.length,promos.length);
 assert.deepEqual(new Set(links),new Set(promos.map(cardPath)));
 assert.equal(headings[0],'Movie 7');
 for(const category of ['Saiyan Saga Promos','Frieza Saga Promos','Trunks Saga Promos','Androids Saga Promos','Cell Saga Promos','Cell Games Saga Promos','World Games Saga Promos','Cell Games Saga Previews','World Games Saga Previews','Babidi Saga Previews','Fusion Saga Promos'])assert.ok(headings.includes(category));
 assert.deepEqual(links.slice(0,34),Array.from({length:34},(_,i)=>`/cards/movie-7-super-android-13/m${i+1}`));
 for(const card of promos.filter(c=>/^P(?:R)?\d+$/.test(c.number)))assert.ok(links.includes(cardPath(card)));
 assert.ok(!links.includes('/cards/world-games-saga/201'));
});

test('promo subset, filters, pagination, card close and browser history retain the collection',()=>{
 const b=browser('/cards/promotional-cards/?sort=number');
 b.elements.subset.value='Movie 7';b.elements.subset.onchange();
 assert.equal(grid(b).filter(el=>el.className==='catalog-card').length,34);
 assert.equal(b.elements['pagination-top'].hidden,true);
 b.elements.type.value='Main Personality';b.elements.type.onchange();
 const filtered=grid(b).filter(el=>el.className==='catalog-card');
 assert.ok(filtered.length>0&&filtered.length<34);
 const returnPath=b.location.pathname+b.location.search;
 b.click(filtered[0]);assert.equal(b.elements['card-detail'].open,true);
 b.elements['close-detail'].onclick();
 assert.equal(b.location.pathname+b.location.search,returnPath);
 assert.equal(b.elements.subset.value,'Movie 7');assert.equal(b.elements.type.value,'Main Personality');
 assert.equal(grid(b)[0].textContent,'Movie 7');
 b.elements.clear.onclick();
 assert.equal(b.location.pathname,'/cards/promotional-cards/');
 b.click(pageLink(b,2));assert.equal(b.location.search,'?page=2');
 b.history.back();assert.equal(b.location.search,'');
 b.elements.query.value='no such promotional card';b.elements.query.oninput();
 assert.equal(grid(b).length,0);assert.equal(b.elements['no-results'].hidden,false);
});

test('Subset chooser filters promotional categories and preserves selections through card history and refresh',()=>{
 const b=browser('/cards/promotional-cards/?page=3&sort=number');
 assert.equal(b.elements['subset-field'].hidden,false);
 assert.equal(b.elements.subset.disabled,false);
 assert.deepEqual(new Set(b.elements.subset.options.map(option=>option.value)),new Set(['',...catalog.filter(c=>!gtPromo(c)).map(promoCategory)]));
 assert.equal(b.elements.subset.options[1].text,'Movie 7');
 b.elements.subset.value='Movie 7';b.elements.subset.onchange();
 assert.equal(b.elements['results-count'].textContent,'Showing 1–34 of 34 cards in Promotional Cards');
 assert.equal(b.elements['pagination-top'].hidden,true);
 assert.equal(grid(b)[0].textContent,'Movie 7');
 assert.ok(grid(b).slice(1).every(el=>el.href.startsWith('/cards/movie-7-super-android-13/')));
 const url=b.location.pathname+b.location.search;
 assert.equal(new URL(url,'https://dragonballocg.com').searchParams.get('subset'),'Movie 7');
 assert.ok(!b.location.search.includes('page='));
 const refreshed=browser(url);
 assert.equal(refreshed.elements.subset.value,'Movie 7');
 assert.deepEqual(grid(refreshed).slice(1).map(el=>el.href),grid(b).slice(1).map(el=>el.href));
 b.click(grid(b)[1]);b.elements['close-detail'].onclick();
 assert.equal(b.elements.subset.value,'Movie 7');
 assert.equal(b.location.pathname+b.location.search,url);
 b.elements.type.value='Main Personality';b.elements.type.onchange();
 assert.ok(grid(b).length>1&&grid(b).length<35);
 assert.ok(grid(b).slice(1).every(el=>el.children[2].textContent.endsWith(' · Personality')));
 b.elements.clear.onclick();
 assert.equal(b.elements.subset.value,'');
 assert.equal(b.location.pathname,'/cards/promotional-cards/');
 assert.equal(b.location.search,'');
 assert.equal(grid(b).filter(el=>el.className==='catalog-card').length,pageSize);
});

test('every promo subset is selectable, and stale subset parameters cannot hide ordinary set cards',()=>{
 const expected={'Movie 7':34,'Androids Saga Promos':11,'Babidi Saga Previews':7,'Babidi Saga Promos':10,'Majin Buu Saga Promos':10,'Majin Buu Saga Previews':8,'Cell Games Saga Previews':6,'Cell Games Saga Promos':10,'Cell Saga Promos':10,'Frieza Saga Promos':11,'Fusion Saga Promos':10,'Saiyan Saga Promos':7,'Trunks Saga Promos':10,'World Games Saga Previews':7,'World Games Saga Promos':10,
  'Burger King':7,'Cell Games Redemptions':4,'Cell Saga Wrapper Redemptions':4,'X Promos':6,'Trunks Saga Previews':6,'Androids Saga Previews':6,'Cell Saga Previews':6,'Fusion Saga Previews':6,'Kid Buu Saga Previews':6,'Kid Buu Saga Promos':10,'GT Previews':6,'Lost Episodes League Redemption':5,
  'Judge Promos':8,'Androids Redemption':15,'Capsule Corp Power Pack 1':15,
  'Capsule Corp Power Pack 2':28,'Collectors Club':9,'Collectors Tin':4,'Colossal Redemption':11,
  'FUNimation Video Promos':6,'Frieza Redemption':6,'Grand Kai Invitational':1,'Irwin Toys':38,
  'Kraft':10,'Miscellaneous Z Promos':5,'Scoring Zone':6,'Spring 2002 Redemption':3,'Tapkar Redemption':3};
 for(const [category,count] of Object.entries(expected)){
  const b=browser('/cards/promotional-cards/?subset='+encodeURIComponent(category));
  assert.equal(b.elements.subset.value,category);
  assert.equal(grid(b)[0].textContent,category);
  assert.equal(grid(b).length,count+1);
 }
 const bookmarked=browser('/cards/promotional-cards/?subset=Android+Saga+Promos');
 assert.equal(bookmarked.elements.subset.value,'Androids Saga Promos');
 assert.equal(grid(bookmarked).length,12);
 assert.equal(new URLSearchParams(bookmarked.location.search).get('subset'),'Androids Saga Promos');
 const invalid=browser('/cards/promotional-cards/?subset=Missing');
 assert.equal(invalid.elements.subset.value,'');
 assert.equal(invalid.location.search,'');
 for(const path of ['/cards/all/','/cards/saiyan-saga/']){
  const b=browser(path+'?subset=Movie+7');
  assert.equal(b.elements['subset-field'].hidden,true);
  assert.equal(b.elements.subset.disabled,true);
  assert.equal(b.elements.subset.value,'');
  assert.equal(b.location.search,'');
  assert.equal(grid(b).length,pageSize);
 }
});

test('existing Movie 7 set, card, and download links remain usable',()=>{
 const movie=browser('/cards/movie-7-super-android-13/?sort=number');
 assert.equal(movie.elements.set.value,'Promotional Cards');
 assert.equal(grid(movie).length,34);
 assert.ok(grid(movie).some(el=>el.href.endsWith('/m16')));
 const m16=browser('/cards/movie-7-super-android-13/m16');
 assert.equal(m16.elements['card-detail'].open,true);
 assert.equal(m16.elements['detail-name'].textContent,'Super Saiyan Goku');
 assert.equal(m16.elements.download.href,catalog.find(c=>c.id==='movie7-m16-super-saiyan-goku').downloadImage);
});

test('Personality labels appear in filters, result cards and details while legacy filter URLs work',()=>{
 const b=browser('/cards/?type=Main+Personality');
 assert.equal(b.elements.type.options.find(o=>o.value==='Main Personality').textContent,'Personality');
 assert.ok(grid(b).length>0);
 assert.ok(grid(b).every(c=>c.children[2].textContent.endsWith(' · Personality')));
 b.click(grid(b)[0]);
 const fields=b.elements['detail-meta'].children;
 assert.equal(fields[fields.findIndex(c=>c.textContent==='Type')+1].textContent,'Personality');
});

test('Cell Games Saga exposes 142 reviewed cards across three pages and resolves every detail and download',()=>{
 const cards=catalog.filter(c=>c.set==='Cell Games Saga'),b=browser('/cards/cell-games-saga/?sort=number');
 assert.equal(cards.length,142);assert.equal(grid(b).length,pageSize);
 assert.equal(b.elements['results-count'].textContent,'Showing 1–54 of 142 cards in Cell Games Saga');
 assert.equal(b.elements['collection-name'].hidden,true);
 assert.equal(b.elements['collection-logo'].hidden,false);
 assert.equal(b.elements['collection-logo'].alt,'Cell Games Saga');
 assert.match(b.elements['collection-logo'].src,/cell-games-booster-header\.webp/);
 assert.equal(b.elements['collection-name'].textContent,'Cell Games Saga');
 assert.equal(b.elements['pagination-top'].hidden,false);
 assert.deepEqual(grid(b).map(c=>c.href),Array.from({length:pageSize},(_,i)=>`/cards/cell-games-saga/${String(i+1).padStart(3,'0')}`));
 const second=browser('/cards/cell-games-saga/?sort=number&page=2');
 const remaining=Array.from({length:pageSize},(_,i)=>i+55);
 assert.equal(second.elements['results-count'].textContent,'Showing 55–108 of 142 cards in Cell Games Saga');
 assert.deepEqual(grid(second).map(c=>c.href),remaining.map(n=>`/cards/cell-games-saga/${String(n).padStart(3,'0')}`));
 const third=browser('/cards/cell-games-saga/?sort=number&page=3');
 assert.equal(third.elements['results-count'].textContent,'Showing 109–142 of 142 cards in Cell Games Saga');
 const finalNumbers=[...Array.from({length:17},(_,i)=>String(i+109)),...['P1','P2','P3','P4','P5','P6','P7','P8','P9','P10'],...Array.from({length:7},(_,i)=>`PR${i+1}`)];
 assert.deepEqual(grid(third).map(c=>c.href),finalNumbers.map(n=>`/cards/cell-games-saga/${n.toLowerCase()}`));
 for(const card of cards){
  const direct=browser(cardPath(card));assert.equal(direct.elements['card-detail'].open,true);
  assert.equal(direct.elements['download'].href,card.downloadImage);
  assert.equal(catalogRoute(cardPath(card),catalog).card.id,card.id);
 }
});

test('Androids Saga includes 125 numbered cards, P1–P11 and Cell previews C1–C6 across three pages',()=>{
 const android=catalog.filter(c=>c.set==='Androids Saga');
 assert.equal(android.length,142);
 assert.equal(new Set(android.map(c=>c.number)).size,142);
 for(const n of [...Array.from({length:125},(_,i)=>String(i+1)),...Array.from({length:11},(_,i)=>`P${i+1}`),...Array.from({length:6},(_,i)=>`C${i+1}`)])
  assert.ok(android.some(c=>c.number===n),`Missing Android ${n}`);
 const b=browser('/cards/android-saga/?page=3');
 const expected=[...android].sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true})).slice(108).map(cardPath);
 assert.deepEqual(grid(b).map(c=>c.href),expected);
 assert.equal(b.elements['results-count'].textContent,'Showing 109–142 of 142 cards in Androids Saga');
 assert.equal(android.find(c=>c.number==='P10').width,1484);
 assert.equal(android.find(c=>c.number==='P10').type,'Location');
 for(const c of android.filter(c=>Number(c.number)>=114 && Number(c.number)<=123)){
  assert.equal(c.type,'Main Personality');assert.equal(c.powerStages.length,11);
  assert.equal(c.powerStages.at(-1),0);assert.ok(c.downloadImage);
 }
});

test('Battleground and Location thumbnails are sideways while their details open wide',()=>{
 const b=browser('/cards/androids-saga/');
 const open=(number,layout)=>{
  const tile=grid(b).find(item=>item.href==='/cards/androids-saga/'+number);
  assert.equal(tile.children[0].dataset.layout,layout==='landscape'?'sideways':'portrait');
  b.click(tile);
  assert.equal(b.elements['card-detail'].dataset.layout,layout);
  b.click(b.elements['close-detail']);
 };
 open('007','landscape');
 open('001','portrait');
 open('008','landscape');
 for(const card of catalog.filter(c=>['Battleground','Location'].includes(c.type))){
  assert.equal(thumbnailLayout({id:card.id}),'sideways',card.id);
  assert.equal(isLandscapeCard(card),true,card.id);
 }
});

test('Majin Buu and Movie 8 use V3 unless the viewer opts in to Score, including downloads and saved images',()=>{
 const batch=catalog.filter(c=>c.set==='Majin Buu Saga'||c.set==='Movie 8: Broly – The Legendary Super Saiyan');
 assert.equal(batch.length,253);
 const wide=new Set([160,165,170,175,179,183,188,193,197,198,199,200]);
 const priorMovieImages=batch.filter(c=>c.id.startsWith('movie-8-')&&c.type==='Main Personality');
 assert.equal(priorMovieImages.length,7);
 // The production packager fills this set only after both resolutions are registered.
 const viewer=readFileSync(new URL('../public/cards/card-view.js',import.meta.url),'utf8')
  .replace(/^import .*\n/gm,'').replace(/^export /gm,'')
  .replace('const extraRestorations=new Set([]);','const extraRestorations=new Set(ids);');
 const dataset={},mounted=[],events={},ctx=vm.createContext({catalog,ids:batch.map(c=>c.id),URL,
  document:{documentElement:{dataset},querySelectorAll:()=>mounted},location:{origin:'https://dragonballocg.com'},
  window:{addEventListener:(name,handler)=>{events[name]=handler;}}});
 vm.runInContext(viewer,ctx);
 for(const c of batch){
  const v3wide=c.width>c.height;
  const scoreWide=v3wide||(c.set==='Majin Buu Saga'&&wide.has(+c.number));
  for(const view of ['v3','classic']){
   dataset.cardView=view;
   const expected=(view==='classic'?scoreWide:v3wide)?'sideways':'portrait';
   assert.equal(ctx.thumbnailLayout(c),expected,c.id);
   assert.equal(ctx.thumbnailLayout({id:c.id}),expected,c.id+' saved deck');
  }
  for(const [src,folder] of [[c.image,''],[c.downloadImage,'downloads/']]){
   const print='/assets/cards/restored/'+folder+c.id+'.webp';
   if(priorMovieImages.includes(c)){
    const saved='https://dragonballocg.com/assets/cards/'+folder+c.id+'.webp?v=prior';
    assert.equal(ctx.cardViewImage(saved,'classic'),print);
    assert.equal(ctx.cardViewImage(saved,'v3'),src);
   }
   delete dataset.cardView;
   assert.equal(ctx.cardViewImage(src),src);
   assert.equal(ctx.cardViewImage(print),src);
   assert.equal(ctx.isLandscapeCard(c),v3wide);
   dataset.cardView='classic';
   assert.equal(ctx.cardViewImage(src),print);
   assert.equal(ctx.isLandscapeCard(c),scoreWide);
   assert.equal(ctx.needsLandscapeRotation(print),scoreWide);
   dataset.cardView='v3';
   assert.equal(ctx.cardViewImage(print),src);
   assert.equal(ctx.isLandscapeCard(c),v3wide);
  }
 }
 // Keep mounted thumbnails in portrait slots while detail dialogs open wide.
 for(const c of batch.filter(c=>c.set==='Majin Buu Saga'&&wide.has(+c.number))){
  for(const selector of ['.catalog-card-art','.card-art','.row-name','.shared-card-grid .gallery-card','#card-detail','#card-preview']){
   const frame={id:selector.startsWith('#')?selector.slice(1):'',dataset:{layout:'portrait'}};
   const img={tagName:'IMG',src:c.image,getAttribute(key){return this[key];},setAttribute(key,value){this[key]=value;},
    closest:selectors=>selectors.split(',').includes(selector)?frame:null};
   mounted.push(img);
   for(const view of ['classic','v3']){
    dataset.cardView=view;
    events['dragon:card-view-change']();
    assert.equal(img.src,view==='classic'?'/assets/cards/restored/'+c.id+'.webp':c.image);
    const layout=frame.id?'landscape':'sideways';
    assert.equal(frame.dataset.layout,view==='classic'?layout:'portrait',c.id+' '+selector);
   }
   mounted.pop();
  }
 }
});

test('Cards opens the set directory without fetching a card results grid',()=>{
 const b=browser();
 assert.equal(grid(b).length,0);
 assert.equal(b.elements['set-directory'].hidden,false);
 assert.equal(b.elements['card-browser'].hidden,true);
 assert.equal(b.location.pathname,'/cards/');
 assert.equal(b.document.title,'Card sets | Dragon Ball OCG');
 assert.ok(b.elements['set-grid'].querySelector('.set-directory-heading').children.includes(b.elements['card-total']));
 assert.equal(b.elements['card-count'].textContent,catalog.length.toLocaleString('en-US'));
 assert.equal(b.elements['cards-heading'].children.length,0);
 const markup=b.elements['set-grid'].innerHTML;
 for(const set of browserSets(catalog))assert.equal(markup.includes(`href="${set.path}"`),set.directoryReady !== false,set.name);
 for(const slug of ['saiyan-saga','frieza-saga','trunks-saga'])assert.ok(markup.includes(`${slug}-cover.webp`));
 assert.equal(b.removed(),1);
 b.events.pageshow({persisted:true});assert.equal(grid(b).length,0);
});

test('Find a card matches displayed names and exact card numbers, excluding internal IDs',()=>{
 const b=browser('/cards/majin-buu-saga/?type=Main+Personality');
 const query=b.elements.query;
 query.value='  bUu  ';query.oninput();
 const personalities=catalog.filter(c=>c.set==='Majin Buu Saga'&&c.type==='Main Personality');
 const expected=personalities.filter(c=>c.name.toLowerCase().includes('buu'));
 assert.ok(expected.some(c=>c.name==='Majin Buu, the Rotund'));
 assert.deepEqual(grid(b).map(c=>c.href).sort(),expected.map(cardPath).sort());
 for(const term of ['114','#114']){
  query.value=term;query.oninput();
  assert.deepEqual(grid(b).map(c=>c.href),['/cards/majin-buu-saga/114']);
 }
 for(const term of ['majin-buu-041-bee']){
  query.value=term;query.oninput();
  assert.equal(grid(b).length,0);
 }
 const promos=browser('/cards/promotional-cards/?query=Movie+7');
 assert.equal(grid(promos).filter(c=>c.className==='catalog-card').length,0);
});

test('typing in the directory searches all sets and clearing an unfiltered search restores the covers',()=>{
 const b=browser('/cards/'),el=b.elements;
 assert.equal(el['clear-query'].hidden,true);
 el.query.value='Goku';el.query.oninput();
 assert.equal(b.location.pathname,'/cards/all/');
 assert.equal(b.location.search,'?query=Goku');
 assert.equal(el['set-directory'].hidden,true);
 assert.equal(el['clear-query'].hidden,false);
 assert.ok(grid(b).length);
 b.click(grid(b)[0]);b.history.back();
 assert.equal(el.query.value,'Goku');
 b.click(el['clear-query']);
 assert.equal(el.query.value,'');
 assert.equal(el.query.focused,true);
 assert.equal(el['clear-query'].hidden,true);
 assert.equal(b.location.pathname,'/cards/');
 assert.equal(el['set-directory'].hidden,false);
 assert.equal(grid(b).length,0);
});

test('choosing a set narrows an existing search, and the X preserves the other filters',()=>{
 const b=browser('/cards/'),el=b.elements;
 el.query.value='suspension';el.query.oninput();
 el.type.value='Energy Combat';el.type.onchange();
 el.sort.value='name';el.sort.onchange();
 el.set.value='Frieza Saga';el.set.onchange();
 assert.equal(b.location.pathname,'/cards/frieza-saga/');
 assert.equal(b.location.search,'?query=suspension&type=Energy+Combat&sort=name');
 assert.equal(grid(b).length,1);
 b.click(el['clear-query']);
 assert.equal(b.location.search,'?type=Energy+Combat&sort=name');
 assert.equal(el.set.value,'Frieza Saga');
 assert.equal(grid(b).length,catalog.filter(c=>c.set==='Frieza Saga'&&c.type==='Energy Combat').length);
 b.history.back();
 assert.equal(el.query.value,'suspension');
 assert.equal(el['clear-query'].hidden,false);
 assert.equal(el.set.value,'');
});

test('global card search finds matches across every set and keeps the search on refresh',()=>{
 const b=browser('/cards/all/?query=goku'),el=b.elements;
 assert.equal(el['set-directory'].hidden,true);
 assert.equal(el['card-browser'].hidden,false);
 assert.equal(el['search-options'].open,true);
 assert.equal(el.set.value,'');
 assert.ok(grid(b).length>0);
 const matching=catalog.filter(c=>c.name.toLowerCase().includes('goku'));
 assert.ok(new Set(matching.map(c=>c.set)).size>1);
 assert.deepEqual(grid(b).map(c=>c.href),matching.sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true})).slice(0,pageSize).map(cardPath));
 b.events.pageshow({persisted:true});assert.equal(el.query.value,'goku');
 b.click(grid(b)[0]);b.click(el['close-detail']);
 assert.equal(b.location.pathname,'/cards/all/');assert.equal(el.query.value,'goku');
});

test('every page contains its 54-card slice without omissions or duplicates',()=>{
 const expected=[...catalog].sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true})).map(cardPath),seen=[];
 const b=browser('/cards/all/');
 for(let n=1;n<=Math.ceil(catalog.length/pageSize);n++){
  if(n>1)b.click(pageLink(b,n));
  assert.deepEqual(grid(b).map(c=>c.href),expected.slice((n-1)*pageSize,n*pageSize));
  assert.equal(pageLink(b,n)['aria-current'],'page');
  seen.push(...grid(b).map(c=>c.href));
 }
 assert.deepEqual(seen,expected);
 assert.equal(b.elements['pagination-top'].children.at(-1)['aria-disabled'],'true');
 b.history.back();assert.equal(b.location.search,`?page=${Math.ceil(catalog.length/pageSize)-1}`);
 b.history.forward();assert.equal(b.location.search,`?page=${Math.ceil(catalog.length/pageSize)}`);
});

test('page and filter URLs survive refresh and invalid pages are corrected',()=>{
 const b=browser('/cards/?page=2');const expected=grid(b).map(c=>c.href);
 b.events.pageshow({persisted:true});assert.deepEqual(grid(b).map(c=>c.href),expected);
 assert.deepEqual(grid(browser('/cards/?page=2')).map(c=>c.href),expected);
 for(const page of ['0','-2','NaN','1.5','Infinity','9007199254740992']){
  const invalid=browser('/cards/?page='+page);assert.equal(invalid.location.search,'');assert.equal(grid(invalid).length,pageSize);
 }
 const last=browser('/cards/?page=999');assert.equal(last.location.search,`?page=${Math.ceil(catalog.length/pageSize)}`);
 const filtered=browser('/cards/saiyan-saga/?query=goku&type=Main+Personality&sort=name&page=2');
 assert.equal(filtered.elements.query.value,'goku');assert.equal(filtered.elements.type.value,'Main Personality');
 assert.ok(grid(filtered).every(c=>c.children[1].textContent.toLowerCase().includes('goku')));
 assert.equal(filtered.elements.sort.value,'name');
 const names=grid(filtered).map(c=>c.children[1].textContent);
 assert.deepEqual(names,[...names].sort((a,b)=>a.localeCompare(b)));
});

test('search, type, style, sort and Reset return to page one; empty results hide pagination',()=>{
 for(const key of ['query','type','style','sort']){
  const b=browser('/cards/?page=3'),el=b.elements;
  el[key].value={query:'goku',type:'Physical Combat',style:'Orange',sort:'name'}[key];
  (key==='query'?el[key].oninput:el[key].onchange)();
  assert.ok(!b.location.search.includes('page='));assert.ok(grid(b).length<=pageSize);
 }
 const b=browser('/cards/?page=3'),el=b.elements;
 el.query.value='no-such-card-ever';el.query.oninput();
 assert.equal(grid(b).length,0);assert.equal(el['no-results'].hidden,false);assert.equal(el['pagination-top'].hidden,true);
 b.click(el.clear);assert.equal(grid(b).length,pageSize);assert.equal(b.location.search,'');
});

test('set pages and Reset stay within their set; small sets hide pagination',()=>{
 const b=browser('/cards/frieza-saga/'),el=b.elements;
 const count=catalog.filter(c=>c.set==='Frieza Saga').length;
 assert.equal(el.set.value,'Frieza Saga');assert.equal(el.sort.value,'number');
 const expected=catalog.filter(c=>c.set==='Frieza Saga').sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true})).slice(0,pageSize).map(cardPath);
 assert.deepEqual(grid(b).map(c=>c.href),expected);
 assert.equal(grid(b).length,Math.min(pageSize,count));assert.equal(el['pagination-top'].hidden,count<=pageSize);
 el.query.value='suspension';el.query.oninput();assert.equal(grid(b).length,1);
 b.events.pageshow({persisted:true});assert.equal(el.query.value,'suspension');
 el.sort.value='name';el.sort.onchange();
 assert.equal(new URLSearchParams(b.location.search).get('sort'),'name');
 b.events.pageshow({persisted:true});assert.equal(el.sort.value,'name');
 b.click(el.clear);assert.equal(el.set.value,'Frieza Saga');assert.equal(el.sort.value,'number');
 assert.equal(b.location.search,'');assert.deepEqual(grid(b).map(c=>c.href),expected);
 el.set.value='Saiyan Saga';el.set.onchange();assert.equal(b.location.pathname,'/cards/saiyan-saga/');
 el.set.value='';el.set.onchange();assert.equal(b.location.pathname,'/cards/all/');
});

test('card modal preserves page, set and filters through Close, Back and Forward',async()=>{
 const b=browser('/cards/?sort=name&page=3'),el=b.elements;
 const before=grid(b).map(c=>c.href);b.click(grid(b)[0]);
 assert.equal(el['card-detail'].open,true);
 await el['share-card'].onclick();assert.equal(b.copied(),'https://dragonballocg.com'+before[0]);
 b.history.back();assert.equal(el['card-detail'].open,false);assert.equal(b.location.search,'?sort=name&page=3');
 assert.deepEqual(grid(b).map(c=>c.href),before);
 b.history.forward();assert.equal(el['card-detail'].open,true);b.click(el['close-detail']);
 assert.deepEqual(grid(b).map(c=>c.href),before);assert.equal(b.location.search,'?sort=name&page=3');
 const filtered=browser('/cards/frieza-saga/?query=rapid+deflection');
 filtered.click(grid(filtered)[0]);filtered.history.back();assert.equal(filtered.elements.query.value,'rapid deflection');
 const direct=browser('/cards/frieza-saga/011');direct.click(direct.elements['close-detail']);
 assert.equal(direct.location.pathname,'/cards/frieza-saga/');assert.equal(direct.elements['card-detail'].open,false);
});

test('all-cards links keep their own route and pagination',()=>{
 const b=browser('/cards/all/?page=2');assert.equal(grid(b).length,pageSize);
 assert.equal(b.location.pathname,'/cards/all/');assert.equal(b.location.search,'?page=2');
});

test('Trunks Saga shows all 216 cards across four full pages, with its wordmark and working detail links',()=>{
 const b=browser('/cards/trunks-saga/?sort=number'),el=b.elements;
 assert.equal(grid(b).length,pageSize);
 assert.equal(el['collection-logo'].hidden,false);
 assert.equal(el['collection-logo'].src,'/assets/sets/trunks-booster-header.svg');
 assert.equal(el['collection-logo'].alt,'Trunks Saga');
 assert.equal(el['pagination-top'].hidden,false);
 assert.deepEqual(grid(b).map(c=>c.href),Array.from({length:pageSize},(_,i)=>`/cards/trunks-saga/${String(i+1).padStart(3,'0')}`));
 b.click(grid(b)[2]);
 assert.equal(el['card-detail'].open,true);
 assert.equal(b.location.pathname,'/cards/trunks-saga/003');
 b.click(el['close-detail']);
 b.click(pageLink(b,2));
 assert.equal(grid(b).length,pageSize);
 assert.deepEqual(grid(b).map(c=>c.href),Array.from({length:pageSize},(_,i)=>`/cards/trunks-saga/${String(i+55).padStart(3,'0')}`));
 b.click(grid(b)[17]);
 assert.equal(el['card-detail'].open,true);
 assert.equal(b.location.pathname,'/cards/trunks-saga/072');
 b.click(el['close-detail']);
 b.click(pageLink(b,3));
 assert.equal(grid(b).length,pageSize);
 assert.deepEqual(grid(b).map(c=>c.href),Array.from({length:pageSize},(_,i)=>`/cards/trunks-saga/${String(i+109).padStart(3,'0')}`));
 b.click(grid(b).at(-1));
 assert.equal(el['card-detail'].open,true);
 assert.equal(b.location.pathname,'/cards/trunks-saga/162');
 b.click(el['close-detail']);
 b.click(pageLink(b,4));
 assert.equal(grid(b).length,pageSize);
 const lastNumbers=[...Array.from({length:38},(_,i)=>163+i),...Array.from({length:10},(_,i)=>'p'+(i+1)),...Array.from({length:6},(_,i)=>'pre'+(i+1))];
 assert.deepEqual(grid(b).map(c=>c.href),lastNumbers.map(n=>'/cards/trunks-saga/'+n));
 assert.equal(pageLink(b,5),undefined);
 assert.equal(el['pagination-bottom'].children.at(-1)['aria-disabled'],'true');
 b.click(grid(b).at(-7));
 assert.equal(el['card-detail'].open,true);
 assert.equal(b.location.pathname,'/cards/trunks-saga/p10');
});


test('Android set shows its banner through refresh and hides it outside that set',()=>{
 const b=browser('/cards/android-saga/'),el=b.elements;
 assert.equal(el.set.value,'Androids Saga');
 assert.equal(el['collection-logo'].hidden,false);
 assert.equal(el['collection-logo'].src,'/assets/sets/androids-booster-header.svg');
 assert.equal(el['collection-name'].hidden,true);
 assert.equal(el['collection-logo'].alt,'Androids Saga');
 const expected=catalog.filter(c=>c.set==='Androids Saga').sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true})).slice(0,pageSize).map(cardPath);
 assert.ok(expected.length>0);assert.deepEqual(grid(b).map(c=>c.href),expected);
 b.events.pageshow({persisted:true});assert.equal(el['collection-logo'].hidden,false);
 assert.equal(browser('/cards/').elements['collection-logo'].hidden,true);
 assert.equal(browser('/cards/trunks-saga/').elements['collection-logo'].alt,'Trunks Saga');
});


test('Cell Saga promos appear in type filters and expose exact display and download images',()=>{
 const promos=catalog.filter(c=>c.set==='Cell Saga'&&/^P\d+$/.test(c.number));
 assert.equal(promos.length,10);
 const set=browser('/cards/cell-saga/');
 assert.equal(set.elements['results-count'].textContent,'Showing 1–54 of 216 cards in Cell Saga');
 for(const card of promos){
  const filtered=browser('/cards/cell-saga/?query='+encodeURIComponent(card.name)+'&type='+encodeURIComponent(card.type));
  assert.ok(grid(filtered).some(el=>el.href===cardPath(card)),card.name);
  const direct=browser('/cards/cell-saga/'+card.number);
  assert.equal(direct.elements['card-detail'].open,true);
  assert.equal(direct.elements['detail-image'].src,card.image);
  assert.equal(direct.elements.download.href,card.downloadImage);
 }
});

test('Share opens native sharing for the active card and leaves the clipboard untouched',async()=>{
 const shared=[];
 const b=browser('/cards/android-saga/p3',{share:async data=>shared.push(data)});
 await b.elements['share-card'].onclick();
 assert.equal(shared.length,1);
 assert.equal(shared[0].title,'A Burst of Energy');
 assert.equal(shared[0].url,'https://dragonballocg.com/cards/androids-saga/p3');
 assert.equal(b.copied(),'');
 assert.equal(b.elements['share-status'].textContent,'');
 b.elements['close-detail'].onclick();b.click(grid(b)[0]);
 await b.elements['share-card'].onclick();
 assert.equal(shared[1].url,'https://dragonballocg.com'+b.location.pathname);
});

test('cancelling native Share does not copy a link or show an error',async()=>{
 const b=browser('/cards/android-saga/p3',{share:async()=>{throw Object.assign(new Error('Cancelled'),{name:'AbortError'});}});
 await b.elements['share-card'].onclick();
 assert.equal(b.copied(),'');assert.equal(b.elements['share-status'].textContent,'');
});

test('unavailable sharing falls back to copying, then a selectable URL when clipboard is blocked',async()=>{
 const share=async()=>{throw Object.assign(new Error('Blocked'),{name:'NotAllowedError'});};
 const b=browser('/cards/android-saga/p3',{share});
 await b.elements['share-card'].onclick();
 assert.equal(b.copied(),'https://dragonballocg.com/cards/androids-saga/p3');
 assert.equal(b.elements['share-status'].textContent,'Link copied.');
 const blocked=browser('/cards/android-saga/p3',{clipboard:undefined});
 await blocked.elements['share-card'].onclick();
 assert.equal(blocked.elements['share-status'].textContent,'Copy this link: https://dragonballocg.com/cards/androids-saga/p3');
});

test('expanded Hi-Tech details group both printed levels and mark each separate power',()=>{
 for(const [number,types] of [[159,['constant','attack']],[164,['attack','constant']],[169,['attack','attack']],[174,['attack','constant']],[187,['constant','constant']],[192,['block','constant']],[197,['constant','power','constant','block']],[199,['constant','attack','attack','attack']]]){
  for(const selected of [number,number+1]){
   const {elements}=browser('/cards/majin-buu-saga/'+selected);
   const detail=elements['detail-gatefold'].children[0];
   assert.deepEqual(detail.children.filter(c=>c.tagName==='img').map(c=>c.src),[number,number+1].map(n=>'/assets/gatefolds/buu-'+n+'.jpg'));
   const headings=detail.children.filter(c=>c.tagName==='h3').map(c=>c.textContent);
   assert.deepEqual(headings,['Level 1 · #'+number,'Level 2 · #'+(number+1)]);
   const rows=detail.children.filter(c=>c.tagName==='p');
   assert.deepEqual(rows.map(row=>row.children[0]?.className?.split(' ')[1]?.replace('gatefold-','')||'power'),types);
   assert.ok(rows.every(row=>typeof row.children.at(-1)==='string' && row.children.at(-1).length>10));
   assert.deepEqual(rows.filter(row=>row.className.includes('gatefold-separate-attack')).map(row=>row.children.at(-1)),number===199?['Energy attack costing 2 stages. DAMAGE: 5 life cards.']:[]);
  }
 }
 assert.equal(browser('/cards/majin-buu-saga/179').elements['detail-gatefold'].hidden,true);
});

test('GT Promotional Cards lists only GT releases across pages and preserves card and subset links',()=>{
 const expected=catalog.filter(c=>promoCategory(c)&&gtPromo(c));
 const links=[];
 for(let page=1;page<=Math.ceil(expected.length/pageSize);page++){
  const b=browser('/cards/gt-promotional-cards/?page='+page);
  assert.equal(b.elements.set.value,GT_PROMOTIONAL_SET);
  assert.equal(b.elements['collection-logo'].hidden,false);
  assert.equal(b.elements['subset-field'].hidden,false);
  assert.deepEqual(new Set(b.elements.subset.options.map(o=>o.value)),new Set(['',...expected.map(promoCategory)]));
  links.push(...grid(b).filter(el=>el.className==='catalog-card').map(el=>el.href));
 }
 assert.equal(links.length,expected.length);
 assert.deepEqual(new Set(links),new Set(expected.map(cardPath)));
 const preview=browser('/cards/promotional-cards/?subset=GT+Previews');
 assert.equal(preview.location.pathname,'/cards/gt-promotional-cards/');
 assert.equal(preview.elements.subset.value,'GT Previews');
 const card=grid(preview)[1];
 assert.match(card.href,/^\/cards\/kid-buu-saga\/pre/);
 preview.click(card);preview.elements['close-detail'].onclick();
 assert.equal(preview.elements.set.value,GT_PROMOTIONAL_SET);
 assert.equal(preview.elements.subset.value,'GT Previews');
});

test('Fusion, Kid Buu and their companion promos switch both image sizes together without changing V3 defaults',()=>{
 const fusion=catalog.filter(c=>c.set==='Fusion Saga'||c.set==='Cosmic Anthology'||
  (c.set==='Broly Movie Promos'&&/^B[1-4]$/.test(c.number)));
 const kidBuu=catalog.filter(c=>['Kid Buu Saga','Movie 9: Bojack Unbound','Collectors Tin'].includes(c.set));
 assert.equal(fusion.length,181);
 assert.equal(kidBuu.length,181);
 const batch=[...fusion,...kidBuu];
 const registered=new Set(JSON.parse(readFileSync(new URL('../tools/deployment/restored-score.json',import.meta.url))).cards.map(c=>c.id));
 const wide=new Set(['fusion-061-majin-buus-stomach','fusion-109-majin-buus-new-house','cosmic-anthology-ca20-tree-of-might',
  'movie-9-bojack-unbound-002-krillins-smoothness-drill',
  'movie-9-bojack-unbound-003-trunks-the-weaponsmaster',
  'movie-9-bojack-unbound-012-snake-way',
  'movie-9-bojack-unbound-018-master-roshis-gawking-drill']);
 const viewer=readFileSync(new URL('../public/cards/card-view.js',import.meta.url),'utf8')
  .replace(/^import .*\n/gm,'').replace(/^export /gm,'')
  .replace('const extraRestorations=new Set([]);','const extraRestorations=new Set(ids);');
 const dataset={},ctx=vm.createContext({catalog,ids:registered,URL,
  document:{documentElement:{dataset}},location:{origin:'https://dragonballocg.com'}});
 vm.runInContext(viewer,ctx);
 for(const c of batch){
  assert.ok(registered.has(c.id),c.id);
  for(const [source,folder] of [[c.image,''],[c.downloadImage,'downloads/']]){
   const print='/assets/cards/restored/'+folder+c.id+'.webp';
   const saved='/assets/cards/classic/'+folder+c.id+'.jpg';
   delete dataset.cardView;
   assert.equal(ctx.cardViewImage(source),source);
   assert.equal(ctx.cardViewImage(print),source);
   assert.equal(ctx.isLandscapeCard(c),c.width>c.height,c.id);
   dataset.cardView='classic';
   assert.equal(ctx.isLandscapeCard(c),wide.has(c.id),c.id);
   if(c.id.startsWith('movie-9-')&&source.includes('-art-review.webp')){
    assert.equal(ctx.cardViewImage('/assets/cards/'+folder+c.id+'.webp'),print);
   }
   assert.equal(ctx.cardViewImage(source),print);
   assert.equal(ctx.cardViewImage(saved),print);
   assert.equal(ctx.needsLandscapeRotation(print),wide.has(c.id),c.id);
   assert.equal(ctx.thumbnailLayout({id:c.id}),wide.has(c.id)?'sideways':'portrait');
   dataset.cardView='v3';
   assert.equal(ctx.isLandscapeCard(c),c.width>c.height,c.id);
   assert.equal(ctx.cardViewImage(print),source);
   assert.equal(ctx.cardViewImage(saved),source);
   assert.equal(ctx.needsLandscapeRotation(source),false);
  }
 }
});

test('Straining Defense Move shows the selected printing’s category without changing the catalog',()=>{
 const card=catalog.find(c=>c.id==='frieza-023-straining-defense-move');
 const b=browser(cardPath(card));
 const type=()=>b.elements['detail-meta'].children[3].textContent;
 assert.equal(type(),'Event');
 b.document.documentElement={dataset:{cardView:'classic'}};
 b.events['dragon:card-view-change']();
 assert.equal(type(),'Combat');
 b.document.documentElement.dataset.cardView='v3';
 b.events['dragon:card-view-change']();
 assert.equal(type(),'Event');
 assert.equal(card.type,'Event');
});

test('Rarity, type and direction survive pagination, card details and removal from the summary',()=>{
 const b=browser('/cards/trunks-saga/'),el=b.elements;
 const choose=(key,value)=>b.click(el[key+'-choices'].children.find(button=>button.value===value));
 choose('rarity','Rare');
 choose('type','Main Personality');
 assert.ok(el['cards-breadcrumbs'].children.includes(el['card-total']));
 assert.equal(el['card-count'].textContent,'6');
 assert.equal(el['card-count-label'].textContent,'of 216 cards');
 assert.equal(el['filter-count'].textContent,'3');
 assert.equal(el['series-label'].textContent,'Dragon Ball Z');
 b.click(el.order);
 assert.equal(b.location.search,'?type=Main+Personality&rarity=Rare&order=desc');
 const links=grid(b).map(c=>c.href);
 assert.equal(links[0],'/cards/trunks-saga/155');
 assert.equal(links.at(-1),'/cards/trunks-saga/150');
 b.click(grid(b)[1]);b.history.back();
 assert.deepEqual(grid(b).map(c=>c.href),links);
 b.click(el['filter-chips'].children.find(chip=>chip['aria-label']==='Remove Personality'));
 assert.equal(el.type.value,'');
 assert.equal(el.rarity.value,'Rare');
 assert.equal(el['filter-count'].textContent,'2');
 b.click(el['filter-chips'].children.find(chip=>chip['aria-label']==='Remove Trunks Saga'));
 assert.equal(b.location.pathname,'/cards/all/');
 assert.ok(el['cards-breadcrumbs'].children.includes(el['card-total']));
 assert.equal(el['cards-heading'].children.length,0);
 assert.equal(el.series.value,'');
 b.click(pageLink(b,2));
 assert.equal(b.location.search,'?rarity=Rare&order=desc&page=2');
 b.click(el['reset-chips']);
 assert.equal(b.location.search,'');
 assert.equal(el['applied-filters'].hidden,true);
});

test('Every card has a selectable rarity, including the original Saiyan run and its Hi-Tech cards',()=>{
 const b=browser('/cards/saiyan-saga/'),el=b.elements;
 const rarities=[...el['rarity-choices'].children,...el['other-rarities'].children].map(button=>button.value);
 assert.deepEqual(new Set(catalog.map(cardRarity)),new Set(rarities));
 const counts=Object.groupBy(catalog.filter(c=>c.set==='Saiyan Saga'),cardRarity);
 assert.deepEqual(Object.fromEntries(Object.entries(counts).map(([key,cards])=>[key,cards.length])),
   {Common:60,Uncommon:97,Starter:21,'Hi-Tech':7,Rare:61,'Ultra Rare':4,Promo:7});
 const special=browser('/cards/saiyan-saga/?rarity=Hi-Tech');
 assert.equal(special.elements['other-rarities'].hidden,false);
 assert.equal(grid(special).length,7);
 const svg=readFileSync(new URL('../public/cards/rarity.svg',import.meta.url),'utf8');
 assert.equal(svg.match(/<polygon id="star"/g).length,1);
 for(let n=1;n<=7;n++){
  const symbol=svg.split('id="stars-'+n+'"')[1].split('</symbol>')[0];
  assert.equal(symbol.match(/<use href="#star"/g).length,n);
  assert.doesNotMatch(symbol,/scale\(/);
 }
});

test('Series filters include GT previews and clear an incompatible set or promo subset',()=>{
 const b=browser('/cards/promotional-cards/?subset=Movie+7'),el=b.elements;
 b.click(el['series-choices'].children.find(button=>button.value==='Dragon Ball GT'));
 assert.equal(b.location.pathname,'/cards/all/');
 assert.equal(b.location.search,'?series=Dragon+Ball+GT');
 assert.equal(el.subset.value,'');
 assert.equal(el.set.value,'');
 const gtCount=Number(el['card-count'].textContent.replaceAll(',',''));
 const directory=promoDirectory(catalog);
 assert.equal(gtCount,catalog.filter(card=>directory.includes(card,GT_PROMOTIONAL_SET)||directory.sets.some(set=>set.name===card.set&&set.series==='Dragon Ball GT')).length);
 b.click(el['series-choices'].children.find(button=>button.value==='Dragon Ball Z'));
 assert.equal(Number(el['card-count'].textContent.replaceAll(',',''))+gtCount,catalog.length);
 const invalid=browser('/cards/all/?rarity=Unknown&order=something&series=Other');
 assert.equal(invalid.location.search,'');
});
