// The notifications shortcut and Forum AdminCP share the same staff queue.
const {api,esc,date}=window.DragonForum;
const flag='<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22V3m0 1c6-6 9 5 15 0v10c-6 5-9-6-15 0"/></svg>';

export async function reportList(params,{admin=false}={}){
  const before=params.get('before');
  const {reports,next}=await api({view:'reports',...(before?{before}:{})});
  const link=cursor=>admin?'#reports'+(cursor?'?before='+cursor:''):'#notifications?reports=1'+(cursor?'&amp;before='+cursor:'');
  const rows=reports.map(r=>`<li class="post-report">
    <span class="report-icon">${flag}</span>
    <div>
      <a data-report-read="${r.id}" href="/forums/topic/${r.topic_id}${r.reply_id?'?reply='+r.reply_id:''}">${esc(r.title)}</a>
      ${r.unread?'<span class="report-new">New</span>':''}
      <p class="report-meta">Reported by ${esc(r.reporter)} · <time datetime="${esc(r.created_at)}">${date(r.created_at)}</time></p>
      ${r.message?`<p class="forum-report-reason">${esc(r.message)}</p>`:''}
    </div>
  </li>`).join('');
  return `<section class="issue-results post-reports" aria-labelledby="reports-heading">
    <div class="forum-section-title"><h2 id="reports-heading">Reported posts</h2></div>
    ${rows?`<ul>${rows}</ul>`:`<div class="reports-empty" data-reports-empty>${flag}<p>${before?'No older reports.':'No reported posts.'}</p></div>`}
    ${before||next?`<nav class="issue-pagination" aria-label="Reported posts pages">
      ${before?`<a href="${link()}">Latest reports</a>`:''}
      ${next?`<a href="${link(next)}">Older reports</a>`:''}
    </nav>`:''}
  </section>`;
}

export function bindReportLinks(root,current){
  root.querySelectorAll('[data-report-read]').forEach(a=>a.onclick=async event=>{
    event.preventDefault();
    try{
      await api({},{action:'reportRead',id:Number(a.dataset.reportRead)});
      if(current())location.href=a.href;
    }catch(error){
      if(current())document.getElementById('forum-error').textContent=error.message;
    }
  });
}
