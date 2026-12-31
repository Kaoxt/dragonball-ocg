import {element} from './presentation.js?v=20261228-formats';
import {toolModel,drawProbability} from './tool-model.js?v=20270101-draw';

const icons={
  tools:'M21 6.5a6 6 0 0 1-7.7 7.8l-6.6 6.6a2.6 2.6 0 0 1-3.6-3.6l6.6-6.6A6 6 0 0 1 17.5 3l-4.1 4.1 3.5 3.5L21 6.5Z',
  stats:'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
  poster:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 5-6 4 4M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  printer:'M6 9V3h12v6M6 18H3V9h18v9h-3M6 14h12v7H6zM17 11.5h1',
  qr:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4v4m-7-2v2h2m5-7v.1M6.5 6.5h.1m10.9 0h.1M6.5 17.5h.1',
  duplicate:'M9 9h12v12H9zM5 15H3V3h12v2',
  link:'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l2-2',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  comments:'M4 4h16v13H9l-5 4zM8 9h8m-8 4h5',
  open:'M13 3h8v8m0-8L10 14M9 5H3v16h16v-6',
  chevron:'m6 9 6 6 6-6', close:'m5 5 14 14M19 5 5 19'
};
function icon(key,css='') {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  for (const [name,value] of Object.entries({class:css,viewBox:'0 0 24 24',width:19,height:19,fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(name,value);
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',icons[key]);
  svg.append(path);
  return svg;
}

const loadPoster = () => import('./deck-poster.js?v=20261231-preview');
const tools={stats:'Statistics',poster:'Deck Image',printer:'Proxy Printer'};
export function setupDeckTools(menu,getDeck,getAuthor,share) {
  const summary=element('summary'),list=element('div','action-popover');
  summary.append(icon('tools'),element('span','','Tools'),icon('chevron','menu-chevron'));
  for (const [key,title] of Object.entries(tools)) {
    const button=element('button','',title);
    button.type='button';
    button.dataset.tool=key;
    button.setAttribute('aria-haspopup','dialog');
    button.prepend(icon(key));
    button.onclick=()=>{
      menu.open=false;
      summary.focus({preventScroll:true});
      openTool(key,getDeck(),getAuthor());
    };
    list.append(button);
  }
  if (share) {
    const shareIcon=share.querySelector('summary svg');
    for (const id of ['native-share','tile-share']) {
      document.getElementById(id).prepend(shareIcon.cloneNode(true));
    }
    const extra=element('div','deck-secondary-actions');
    for (const [id,key] of [['import-deck-image','qr'],['duplicate-deck','duplicate']]) {
      const button=document.getElementById(id);
      button.prepend(icon(key));
      extra.append(button);
    }
    list.append(extra);
    for (const [id,key] of Object.entries({'share-deck':'link','export-deck-image':'qr','export-deck':'download','published-deck':'open','deck-comments':'comments'})) {
      document.getElementById(id).prepend(icon(key));
    }
  }
  menu.replaceChildren(summary,list);
  // Warm the small renderer when Tools opens, without requesting any cards.
  menu.addEventListener('toggle',()=>{if(menu.open)void loadPoster().catch(()=>{});});
  const menus=[menu,share,document.getElementById('new-menu')].filter(Boolean);
  for (const current of menus) {
    current.ontoggle=()=>{
      if(!current.open)return;
      for(const other of menus)if(other!==current)other.open=false;
      // Reveal the menu above the mobile tab bar, keeping its trigger in view.
      current.querySelector('.action-popover').scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    };
    current.addEventListener('click',event=>{if(event.target.closest('button,a'))current.open=false;});
    document.addEventListener('click',event=>{if(!current.contains(event.target))current.open=false;});
    document.addEventListener('keydown',event=>{
      if (event.key==='Escape' && current.open) {
        current.open=false;
        current.querySelector('summary').focus();
      }
    });
  }
}

async function openTool(key,deck,author) {
  const dialog=element('dialog'),header=element('div','deck-tool-heading');
  dialog.id='deck-tool-dialog';
  dialog.dataset.tool=key;
  const heading=element('h2','',tools[key]);
  heading.id='deck-tool-title';
  dialog.setAttribute('aria-labelledby',heading.id);
  const close=element('button','site-close');
  close.type='button';
  close.setAttribute('aria-label','Close '+tools[key]);
  close.append(icon('close','site-close-icon'));
  close.onclick=()=>dialog.close();
  const controller=new AbortController();
  dialog.onclose=()=>{controller.abort();dialog.remove();};
  header.append(icon(key),heading,close);
  const body=element('div','deck-tool-body');
  dialog.append(header,body);
  document.body.append(dialog);
  dialog.showModal();
  try {
    const model=toolModel(deck,author);
    if (key==='stats') return statistics(body,model);
    body.append(element('p','','Loading '+tools[key]+'…'));
    const module=await (key==='poster' ? loadPoster() : import('./proxy-printer.js'));
    if (!dialog.open) return;
    body.replaceChildren();
    await module.mount(body,model,controller.signal);
  } catch (error) {
    if (dialog.open) body.replaceChildren(element('p','','Unable to open '+tools[key]+'. '+error.message));
  }
}

const count=rows=>rows.reduce((n,row)=>n+row.qty,0);
function breakdown(title,rows,key) {
  const group=element('section','deck-stat-group');
  const heading=element('h4','',title),total=count(rows);
  heading.append(element('strong','',total));
  group.append(heading);
  const amounts=new Map();
  for (const row of rows) amounts.set(row[key],(amounts.get(row[key]) || 0)+row.qty);
  for (const [label,qty] of amounts) {
    const line=element('div','deck-stat-line');
    line.append(element('span','',label),element('b','',qty));
    group.append(line);
  }
  if (!total) group.append(element('p','','No cards'));
  return group;
}
function statistics(root,model) {
  const starting=model.rows.filter(row=>row.zone==='starting' && row.role!=='Backer');
  const life=model.rows.filter(row=>row.zone==='life');
  const side=model.rows.filter(row=>row.zone==='sensei');
  const total=count(life),size=count(starting)+total;
  const title=element('div','deck-stat-title');
  title.append(element('strong','',model.name),element('span','',[model.format,size+(size===1?' card':' cards')].filter(Boolean).join(' · ')));
  const summary=element('div','deck-stat-breakdown');
  summary.append(breakdown('Starting cards',starting,'role'),breakdown('Life Deck',life,'type'),breakdown('Sensei Deck',side,'type'));
  root.append(title,element('h3','','Deck Breakdown'),summary);
  if (model.deck.backer || side.length) {
    const backer=model.deck.backer ? ' · Backer — '+model.rows.find(row=>row.role==='Backer').name : '';
    root.append(element('p','','Only starting cards and the Life Deck count toward the deck total.'+backer));
  }
  root.append(element('h3','','First Draw Probabilities'));
  if (!total) {
    root.append(element('p','','Add cards to the Life Deck to see draw probabilities.'));
    return;
  }
  const {drawSizes}=model;
  root.append(element('p','',drawSizes.includes(6)
    ? 'Chance of seeing at least one copy in the first three or six cards of a shuffled Life Deck. Expanded and Focused GT let you reorder the top six before drawing three.'
    : 'Focused Z draws the top three cards of the Life Deck. Each percentage shows the chance of drawing at least one copy.'));
  const table=element('table','deck-odds');
  table.setAttribute('aria-label','First draw probabilities');
  const head=table.createTHead().insertRow();
  for (const label of ['Life Deck','Qty',...drawSizes.map(n=>n===3?'Draw 3':'Top 6')]) head.append(element('th','',label));
  const body=table.createTBody();
  for (const card of life.sort((a,b)=>b.qty-a.qty || a.name.localeCompare(b.name))) {
    const tr=body.insertRow(),name=element('th','',card.name);
    name.scope='row';
    name.append(element('small','',[card.set,card.number!=null && '#'+card.number].filter(Boolean).join(' ')));
    tr.append(name,element('td','',card.qty));
    for (const draws of drawSizes) {
      const probability=drawProbability(total,card.qty,draws);
      tr.append(element('td','',(probability*100).toFixed(2)+'%'));
    }
  }
  root.append(table);
}
