import {showThread} from '../arena-report-thread.js?v=20261231-forum-reports';

const date = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
const formats = {z:'Z Focused',gt:'GT Focused',expanded:'Expanded',legacy:'Legacy'};
const statuses = {open:'Open',in_progress:'In progress',fixed:'Fixed',closed:'Closed'};
const validId = id => Number.isSafeInteger(id) && id>0;
function node(tag,text,id){
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(id)el.id=id;
  return el;
}
function button(text,id,run){
  const el=node('button',text,id);
  el.type='button';
  el.onclick=run;
  return el;
}
function summary(report){
  return [report.mode==='practice'?'Practice':report.mode==='multiplayer'?'Multiplayer':'',
    formats[report.format],report.turnNumber!=null?'Turn '+report.turnNumber:'',report.phase].filter(Boolean).join(' · ');
}

let dismiss;
export function closeArenaReports(){
  dismiss?.();
  document.getElementById('report-feedback')?.remove();
}
for(const type of ['pagehide','dragon:auth-signed-out','dragon:auth-signed-in']){
  window.addEventListener(type,closeArenaReports);
}

function feedback(text){
  const notice=node('p',null,'report-feedback');
  notice.setAttribute('role','status');
  document.body.append(notice);
  notice.textContent=text;
  setTimeout(()=>notice.remove(),3500);
}

function download(report){
  const link=node('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  link.download='arena-report-'+report.id+'.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

// Safari requires the write to begin inside the click. Only resolve the clipboard
// data after verifying the server's report and its association with this topic.
async function copy(pending,active){
  const text=pending.then(report=>{
    if(!active())throw new DOMException('Closed','AbortError');
    return JSON.stringify(report,null,2);
  });
  if(window.ClipboardItem && navigator.clipboard?.write){
    const blob=text.then(value=>new Blob([value],{type:'text/plain'}));
    blob.catch(()=>{}); // Some browsers reject write() before consuming the data.
    try{
      await navigator.clipboard.write([new ClipboardItem({'text/plain':blob})]);
      return;
    }catch{}
  }
  const value=await text;
  if(active())await navigator.clipboard.writeText(value);
}

function matchDetails(report){
  const details=node('section');
  if(report.lastError){
    const error=node('div',null,'report-error');
    error.append(node('h3','Last error'),node('p',report.lastError,'report-error-text'));
    details.append(error);
  }
  const match=[report.matchId,'Version '+report.version,report.status].filter(Boolean).join(' · ');
  const players=node('ul',null,'report-players');
  for(const [seat,player] of report.players.entries()){
    const row=node('li');
    row.append(node('strong',player.name+(seat===report.seat?' (reporter)':'')),
      node('span',[player.personality,'Level '+player.level,player.anger+' anger',player.stages+' stages',
        player.handCount+' in hand',player.deckCount+' in deck'].join(' · ')));
    players.append(row);
  }
  details.append(node('h3','Match details'),node('p',match,'report-match'),players);
  const log=node('ol',null,'report-log');
  log.tabIndex=0;
  log.setAttribute('aria-label','Game log');
  for(const entry of report.log){
    const row=node('li');
    row.append(node('time',new Date(entry.at).toLocaleTimeString()),node('span',entry.text));
    log.append(row);
  }
  details.append(node('h3','Game log'),report.log.length?log:node('p','No game log entries.'));
  return details;
}

export function openArenaReports({admin=false,ids=[],action='details',trigger,topicId}){
  closeArenaReports();
  const exporting=action==='copy'||action==='download';
  if((exporting&&!admin)||!ids.every(validId)||(!ids.length&&(action!=='list'||topicId)))return;
  const controller=new AbortController();
  const opener=trigger?.closest('.forum-post-actions')?.querySelector('summary')||trigger;
  const dialog=node('dialog',null,'arena-details-dialog');
  dialog.setAttribute('aria-labelledby','report-title');
  dialog.setAttribute('data-nosnippet','');
  const head=node('header'), title=node('h2',null,'report-title');
  const close=button('Close','close-report',()=>dialog.close());
  const status=node('p',null,'report-status'), body=node('div',null,'report-detail');
  status.setAttribute('role','status');
  function loading(label){
    const loader=node('span');
    loader.className='page-loader';
    loader.setAttribute('role','img');
    loader.setAttribute('aria-label',label);
    status.replaceChildren(loader);
  }
  head.append(title,close);
  dialog.append(head,status,body);
  function cleanup(){
    if(controller.signal.aborted)return;
    controller.abort();
    dialog.close();
    dialog.remove();
    dismiss=null;
    if(opener?.isConnected)opener.focus({preventScroll:true});
  }
  dismiss=cleanup;
  dialog.onclose=cleanup;
  dialog.onclick=e=>{if(e.target===dialog)dialog.close();};
  document.body.append(dialog);
  dialog.showModal();
  const endpoint=admin?'/api/admin/arena-reports':'/api/arena-reports';
  let screen=0;
  function show(heading,...children){
    title.textContent=heading;
    status.textContent='';
    body.replaceChildren(...children);
    dialog.scrollTop=0;
    close.focus({preventScroll:true});
    return ++screen;
  }
  async function request(query,options={}){
    const fetchReport=window.DragonNetwork?.fetch||fetch;
    const signal=options.signal?AbortSignal.any([controller.signal,options.signal]):controller.signal;
    const response=await fetchReport(endpoint+(query?'?'+new URLSearchParams(query):''),{
      credentials:'same-origin',cache:'no-store',...options,signal
    });
    const data=await response.json().catch(()=>null);
    if(!response.ok||!data)throw Error(data?.error||'Could not load the report. Please try again.');
    if(data.report&&(data.report.id!==query?.id||(topicId&&data.report.topicId!==topicId))){
      throw Error('This report is no longer linked to this issue.');
    }
    return data;
  }

  function choose(){
    const list=node('ul',null,'arena-report-list');
    const heading=action==='copy'?'Choose a report to copy':action==='download'?'Choose a report to download':'Choose a report';
    for(const id of ids){
      const row=node('li'), select=button(null,null,()=>details(id,action));
      select.dataset.reportId=id;
      select.append(node('strong','Report #'+id));
      row.append(select);
      list.append(row);
    }
    show(heading,list);
  }
  function historyList(){
    const list=node('ul',null,'arena-report-list');
    const more=button('Load older reports','more-reports',()=>load());
    let before;
    const view=show(admin?'Private reports':'My reports',list,more);
    async function load(){
      more.disabled=true;
      more.hidden=!list.childElementCount;
      loading('Loading reports');
      try{
        const {reports,nextBefore}=await request(before?{before}:null);
        if(screen!==view||!dialog.open)return;
        const first=list.childElementCount;
        for(const report of reports){
          const row=node('li'), select=button(null,null,()=>details(report.id));
          select.dataset.reportId=report.id;
          select.append(node('small',['Report #'+report.id,admin&&report.reporter,date.format(report.createdAt),
            statuses[report.issueStatus]].filter(Boolean).join(' · ')),
            node('strong',report.comment||'No comment provided'),node('span',summary(report)));
          row.append(select);
          list.append(row);
        }
        if(first)list.children[first]?.firstElementChild.focus();
        before=nextBefore;
        more.hidden=!before;
        more.textContent='Load older reports';
        status.textContent=list.childElementCount?'':'No reports yet.';
      }catch(error){
        if(screen!==view||!dialog.open)return;
        status.textContent=error.message;
        more.hidden=false;
        more.textContent='Try again';
      }finally{more.disabled=false;}
    }
    load();
  }
  async function details(id,intent='details'){
    const view=show('Arena report #'+id);
    const active=()=>dialog.open&&screen===view;
    if(ids.length>1||!topicId)body.append(button('All reports','back-to-reports',ids.length>1?choose:historyList));
    loading('Loading report');
    try{
      const pending=request({id}).then(data=>{
        if(!active()||!data.report)throw Error('Report unavailable.');
        return data;
      });
      // The discussion is a separate private resource and never enters the export.
      const copying=intent==='copy'?copy(pending.then(data=>data.report),active).then(()=>true,()=>false):null;
      const {report,thread}=await pending;
      if(!active())return;
      status.textContent='';
      if(intent==='download'||copying&&await copying){
        if(!active())return;
        if(intent==='download')download(report);
        cleanup();
        feedback(intent==='download'?'Download started.':'Report copied.');
        return;
      }
      if(!active())return;
      const meta=node('div',null,'report-meta');
      meta.append(node('strong',summary(report)),node('span',[admin&&report.reporter,date.format(report.createdAt),
        statuses[report.issueStatus]].filter(Boolean).join(' · ')));
      if(validId(report.topicId)&&!topicId){
        const link=node('a','View public issue','report-issue-link');
        link.href='/forums/topic/'+report.topicId;
        meta.append(link);
      }
      body.append(meta);
      if(admin){
        const tools=node('div',null,'report-tools');
        const fallback='Clipboard unavailable. Use Download JSON to save this report.';
        if(copying)status.textContent=fallback;
        tools.append(button('Copy report','copy-report',async()=>{
          try{
            await navigator.clipboard.writeText(JSON.stringify(report,null,2));
            if(active())status.textContent='Report copied.';
          }catch{if(active())status.textContent=fallback;}
        }),button('Download JSON','download-report',()=>{
          if(!active())return;
          download(report);
          status.textContent='Download started.';
        }));
        body.append(tools,node('small','Review player details and game logs before sharing.'));
      }
      const comment=node('p',report.comment||'No comment provided','report-comment');
      comment.dir='auto';
      body.append(node('h3','Player comment'),comment);
      if(admin)body.append(matchDetails(report));
      if(thread){
        const host=node('div',null,'report-thread');
        body.append(host);
        showThread(host,id,thread,request,admin);
      }
    }catch(error){
      if(active())status.textContent=error.message;
    }
  }
  if(!ids.length)historyList();
  else if(ids.length>1)choose();
  else details(ids[0],action);
  return dialog;
}
