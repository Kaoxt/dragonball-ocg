import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

const general = {id:1, section_id:1, name:'Feedback and Suggestions'};
const bugs = {id:13, section_id:1, parent_id:1, name:'Game Bugs and Issues', is_issue_forum:1};

async function forum(page, {admin=false, signedIn=true, status='open', locked=false, reject=false,
  adminReportIds, myReportIds, legacyComments, replies=[],
  body='The game paused.',canEdit=admin,canManageTopics=false,canManageIssues=false,issueCount=0}={}) {
  const author = {author:'Player', member_id:'player', created_at:'2026-12-30T12:00:00Z'};
  const topic = {...author, id:32, title:'Combat paused unexpectedly', body,
    category_id:bugs.id, category_name:bugs.name, issue_status:status, locked, can_edit:canEdit,
    can_manage_topics:canManageTopics,can_manage_issues:canManageIssues,
    admin_report_ids:adminReportIds,my_report_ids:myReportIds,admin_report_comments:legacyComments,
    can_reply:signedIn&&!locked,can_reopen:signedIn&&!locked&&['closed','fixed'].includes(status)};
  const actions=[];
  await page.route('**/forums/topic/*',route=>route.fulfill({contentType:'text/html',body:readFileSync(new URL('../public/forums/index.html',import.meta.url))}));
  await page.route('**/api/auth/session', route=>route.fulfill({json:{user:null}}));
  await page.route('**/api/forum?*', route=>{
    const req=route.request();
    if(req.method()==='POST'){
      const data=req.postDataJSON();
      actions.push(data);
      if(data.action==='reply')return route.fulfill({status:201,json:{id:37}});
      if(data.action==='topicEdit'&&canEdit){
        Object.assign(topic,{title:data.title,body:data.body});
        return route.fulfill({json:{ok:true,body:topic.body,edited_at:'2026-12-31T11:00:00Z'}});
      }
      if(data.action==='issueReopen'){
        if(reject)return route.fulfill({status:409,json:{error:'The issue is already in progress.'}});
        topic.issue_status='open';
        topic.can_reopen=false;
        return route.fulfill({json:{ok:true,topicId:topic.id,issueStatus:'open'}});
      }
      if(data.action==='topicModerate'&&canManageTopics)return route.fulfill({json:{ok:true}});
      if(data.action==='issueStatus'){
        if(data.status==='closed')return route.fulfill({status:403,json:{error:'Status update refused.'}});
        topic.issue_status=data.status;
        return route.fulfill({json:{ok:true,topicId:topic.id,issueStatus:data.status}});
      }
      if(data.action==='topic'){
        Object.assign(topic,{title:data.title,body:data.body});
        return route.fulfill({status:201,json:{id:topic.id}});
      }
      return route.fulfill({status:400,json:{error:'Unexpected action.'}});
    }
    const query=new URL(req.url()).searchParams;
    const normal=query.get('category')===String(general.id);
    const common={categories:[general,bugs],sections:[{id:1,name:'Community'}],
      isAdmin:admin,authenticated:signedIn,postingOpen:true,canPost:signedIn,replyAuthor:author};
    if(issueCount&&query.get('view')==='list'&&query.get('category')===String(bugs.id)){
      const matches=Array.from({length:issueCount},(_,index)=>({...topic,id:index+1,
        title:'Issue '+String(index+1).padStart(2,'0'),issue_status:index%2?'fixed':'open'}))
        .filter(t=>!query.get('issue')||query.get('issue')===t.issue_status);
      if(query.get('sort')!=='title')matches.reverse();
      const totalPages=Math.ceil(matches.length/25);
      const current=Math.min(Number(query.get('page'))||1,totalPages);
      return route.fulfill({json:{...common,total:matches.length,totalPages,page:current,pageSize:25,
        hasMore:current<totalPages,topics:matches.slice((current-1)*25,current*25)}});
    }
    const topics=normal?[{...topic,title:'A regular topic',issue_status:null}]:
      [topic].filter(t=>!query.get('issue')||query.get('issue')===t.issue_status);
    return route.fulfill({json:query.get('view')==='topic'?{...common,topic,replies}:{...common,topics}});
  });
  return actions;
}

for(const width of [320,1280])test('issue lists page by 25 and preserve filters and sorting at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:800});
  await forum(page,{issueCount:51}); // 26 open, 25 fixed
  await page.goto('/forums/#list?category=13');
  const rows=page.locator('.forum-topic-row');
  const pagers=page.getByRole('navigation',{name:'Topic pages'});
  const top=pagers.first(),bottom=pagers.last();
  const filter=page.getByLabel('Filter by issue status');
  async function checkPage(current,total,first,step=-1){
    const offset=(current-1)*25,end=Math.min(offset+25,total);
    const titles=Array.from({length:end-offset},(_,i)=>'Issue '+String(first+i*step).padStart(2,'0'));
    await expect(rows.locator('h3 a')).toHaveText(titles);
    const span=offset+1===end?end:(offset+1)+'–'+end;
    const range=total>25?span+' of ':'';
    const count=page.locator('.forum-issue-count');
    await expect(count).toHaveText(range+total+' issues 25 per page');
    await expect(count).toBeVisible();
    const single=page.locator('.forum-one-page');
    if(total>25){
      const label='Page '+current+' of '+Math.ceil(total/25);
      await expect(single).toHaveCount(0);
      await expect(pagers.locator('.forum-page-select span')).toHaveText([label,label]);
      await expect(top).toBeVisible();
      await expect(bottom).toBeVisible();
    }else{
      await expect(pagers).toHaveCount(0);
      await expect(single).toHaveText('Page 1 of 1');
      await expect(single).toBeVisible();
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await checkPage(1,51,51);
  expect((await top.boundingBox()).y).toBeLessThan((await rows.first().boundingBox()).y);
  expect((await bottom.boundingBox()).y).toBeGreaterThan((await rows.last().boundingBox()).y);
  await bottom.getByRole('link',{name:'Next page'}).click();
  await checkPage(2,51,26);
  await expect(rows.first()).toBeInViewport();
  await top.getByLabel('Go to topic page').selectOption({label:'Page 3 of 3'});
  await checkPage(3,51,1);
  await expect(pagers.getByRole('link',{name:'Next page'})).toHaveCount(0);

  await filter.selectOption('open');
  await checkPage(1,26,51,-2);
  await top.getByRole('link',{name:'Next page'}).click();
  await checkPage(2,26,1);
  await page.locator('.forum-sort summary').click();
  await page.getByRole('button',{name:'Title',exact:true}).click();
  await checkPage(1,26,1,2);
  await bottom.getByRole('link',{name:'Next page'}).click();
  await checkPage(2,26,51);
  await expect(filter).toHaveValue('open');
  await expect(page.locator('[data-sort="title"]')).toHaveAttribute('aria-pressed','true');
  await filter.selectOption('fixed');
  await checkPage(1,25,2,2);
  await expect(rows.locator('[data-issue-status="fixed"]')).toHaveCount(25);
});

test('only the public issue is displayed, quoted and shared even with a legacy admin response',async({page})=>{
  const comment='PrivateDetail <img src="x"> & **literal**\nhttps://example.org/'+'a'.repeat(100);
  const actions=await forum(page,{admin:true,adminReportIds:[42,43],legacyComments:[{id:42,comment},{id:43,comment:'  '}]});
  await page.goto('/forums/#topic/32');
  const post=page.locator('#topic-32');
  await expect(post.locator('.forum-rich')).toHaveText('The game paused.');
  await expect(post.locator('#forum-player-comments,[data-report-ref],#forum-public-help')).toHaveCount(0);
  await expect(post).not.toContainText(/PrivateDetail|Admins only|Player comment|Edit public description/);
  await expect(post.locator('[data-edit]')).toHaveCount(1);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content','The game paused.');
  await page.setViewportSize({width:320,height:700});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);

  await post.locator('.forum-post-actions summary').click();
  await post.getByRole('button',{name:'Edit post'}).click();
  await expect(post.locator('.forum-edit-form [name=body]')).toHaveValue('The game paused.');
  await post.getByRole('button',{name:'Cancel'}).click();
  await page.locator('.forum-topic-shortcuts .forum-share-control').click();
  await expect(page.getByLabel('Share link')).toHaveValue(/\/forums\/topic\/32$/);
  expect(await page.locator('#forum-share-sheet').innerHTML()).not.toContain('PrivateDetail');
  await page.keyboard.press('Escape');

  await post.locator('.forum-post-main').evaluate(el=>window.getSelection().selectAllChildren(el));
  await post.locator('[data-quote]').click();
  await expect(page.locator('.forum-quoted-post')).toContainText('The game paused.');
  await expect(page.locator('#reply-form')).not.toContainText('PrivateDetail');
  await page.getByRole('button',{name:'Submit Reply'}).click();
  await expect.poll(()=>actions.length).toBe(1);
  expect(actions[0].body).toContain('> The game paused.');
  expect(JSON.stringify(actions)).not.toContain('PrivateDetail');
});

test('admins edit a linked issue through the usual post actions',async({page})=>{
  await page.setViewportSize({width:320,height:740});
  const actions=await forum(page,{admin:true,adminReportIds:[42],legacyComments:[{id:42,comment:'PrivateDetail'}]});
  await page.goto('/forums/#topic/32');
  const post=page.locator('#topic-32');
  const menu=post.locator('.forum-post-actions summary');
  await menu.click();
  await post.getByRole('button',{name:'Edit post'}).click();
  const editor=post.locator('.forum-edit-form');
  const body=editor.locator('[name=body]');
  await expect(body).toHaveValue('The game paused.');
  await expect(editor.locator('[name=title]')).toHaveValue('Combat paused unexpectedly');
  await expect(editor.locator('[name=title]')).toBeFocused();
  await expect(editor).not.toContainText('PrivateDetail');
  const description='Combat pauses after selecting a card from the Life Deck.';
  await body.fill(description);
  await editor.getByRole('button',{name:'Save changes'}).click();
  await expect(post.locator('[data-edit-saved]')).toHaveText('Changes saved.');
  await expect(post.locator('.forum-rich')).toHaveText(description);
  await expect(post).not.toContainText('PrivateDetail');
  await expect(menu).toBeFocused();
  expect(actions).toHaveLength(1);
  expect(actions[0]).toMatchObject({action:'topicEdit',id:32,title:'Combat paused unexpectedly',body:description});
  expect(JSON.stringify(actions)).not.toContain('PrivateDetail');
  for(const signedIn of [false,true]){
    await forum(page,{signedIn,body:actions[0].body});
    await page.reload();
    await expect(post.locator('.forum-rich')).toHaveText(description);
    await expect(post.getByText(description,{exact:true})).toHaveCount(1);
    await expect(post).not.toContainText('PrivateDetail');
    await expect(post.locator('[data-edit]')).toHaveCount(0);
  }
});

test('everyone sees the same issue, match context, public replies and status without private report data',async({page})=>{
  const summary='I could not select a card from my deck.';
  const context='Practice · Z Focused · Turn 15 · Combat';
  const replies=[{id:33,member_id:'other',author:'Other',created_at:'2026-12-31T00:00:00Z',body:'I see this on mobile too.'}];
  const requests=[];
  await page.route(/\/api\/(?:admin\/)?arena-reports\b/,route=>{requests.push(route.request().url());return route.abort();});
  for(const settings of [{admin:true,adminReportIds:[42]},{myReportIds:[42]},{},{signedIn:false}]){
    await forum(page,{...settings,body:summary+'\n\n'+context,replies,canEdit:false});
    await page.goto('/forums/topic/32');
    const post=page.locator('#topic-32');
    await expect(post.locator('.forum-rich')).toContainText(summary);
    await expect(post.locator('.forum-rich')).toContainText(context);
    await expect(post.getByText(summary,{exact:true})).toHaveCount(1);
    await expect(page.locator('#reply-33 .forum-rich')).toHaveText(replies[0].body);
    await expect(page.locator('[data-issue-label]')).toHaveText('Open');
    await expect(post.locator('#forum-player-comments,[data-edit]')).toHaveCount(0);
    await expect(post.locator('[data-arena-action]')).toHaveText(settings.admin
      ? ['Match details','Copy report','Download JSON'] : settings.myReportIds ? ['My report'] : []);
    expect(requests).toEqual([]);
  }
});

test('members can submit a public bug report with the usual editor on mobile',async({page})=>{
  await page.setViewportSize({width:360,height:740});
  const actions=await forum(page);
  await page.goto('/forums/#list?category=13');
  await expect(page.locator('.forum-topic-row .forum-issue-status')).toHaveText('Open');
  const report=page.getByRole('button',{name:'Report an error'});
  await expect(report.locator('svg path')).toHaveCSS('stroke','rgb(255, 255, 255)');
  await report.click();
  const form=page.locator('#new-topic-form');
  await form.getByRole('button',{name:'More formatting'}).click();
  await expect(form.getByRole('button',{name:'Preview'})).toBeVisible();
  await page.keyboard.press('Escape');
  await form.getByLabel('Issue summary').fill('Draw animation repeats');
  await form.getByLabel('What happened?').fill('The hand appeared twice.');
  await form.getByRole('button',{name:'Submit report'}).click();
  expect(actions).toHaveLength(0);
  await form.getByLabel('What did you expect?').fill('One draw.');
  await form.getByLabel('Steps to reproduce').fill('Enter combat.');
  await form.getByRole('button',{name:'Submit report'}).click();
  await expect(page.locator('.forum-topic-name')).toHaveText('Draw animation repeats');
  expect(actions).toEqual([{action:'topic',categoryId:'13',title:'Draw animation repeats',
    body:'**What happened**\nThe hand appeared twice.\n\n**Expected result**\nOne draw.\n\n**Steps to reproduce**\nEnter combat.'}]);
  await expect(page.locator('.forum-topic-details .forum-issue-status')).toHaveText('Open');
  await expect(page.getByLabel('Issue status')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('admin status changes persist in topic lists and rejected changes roll back',async({page})=>{
  const actions=await forum(page,{admin:true});
  await page.goto('/forums/#list?category=13');
  await page.getByRole('link',{name:'Combat paused unexpectedly'}).click();
  const status=page.getByRole('combobox',{name:'Issue status'});
  await expect(status).toHaveValue('open');
  await status.focus();
  const statusBox=page.locator('label.forum-issue-status');
  await expect(statusBox).toHaveCSS('outline-offset','-2px');
  await expect(statusBox).toHaveCSS('border-top-color','rgb(202, 16, 51)');
  expect((await page.locator('.forum-issue-controls').boundingBox()).height).toBeLessThanOrEqual(44);
  await page.setViewportSize({width:320,height:710});
  await status.selectOption('in_progress');
  await expect(page.locator('[data-issue-status=in_progress]')).toBeVisible();
  await expect(page.locator('[data-issue-label]')).toHaveText('In progress');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await status.selectOption('closed');
  await expect(status).toHaveValue('in_progress');
  await expect(page.locator('#issue-status-feedback')).toHaveText('Status update refused.');
  await status.selectOption('fixed');
  await expect(page.locator('[data-issue-status=fixed]')).toBeVisible();
  await expect(page.getByRole('button',{name:'Reply to this topic'})).toBeEnabled();
  expect(actions).toEqual(['in_progress','closed','fixed'].map(status=>({action:'issueStatus',topicId:32,status})));
  await page.goBack();
  await expect(page.locator('.forum-topic-row .forum-issue-status')).toHaveText('Fixed');
  const filter=page.getByLabel('Filter by issue status');
  await filter.selectOption('open');
  await expect(page.getByText('No issues match these filters.',{exact:false})).toBeVisible();
  await filter.selectOption('fixed');
  await expect(page.locator('.forum-topic-row .forum-issue-status')).toHaveText('Fixed');
  await expect(filter).toHaveValue('fixed');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const status of ['fixed','closed'])test('members can reply to a '+status+' issue and reopen it without losing their draft', async({page})=>{
  await page.setViewportSize({width:status==='fixed'?320:1280,height:800});
  const actions=await forum(page,{status});
  await page.goto('/forums/#list?category=13');
  await page.getByRole('link',{name:'Combat paused unexpectedly'}).click();
  const reopen=page.getByRole('button',{name:'Reopen issue'});
  await expect(reopen).toBeVisible();
  await expect(page.getByLabel('Issue status')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const create=page.getByRole('link',{name:'Report an error'}),replyButton=page.getByRole('button',{name:'Reply to this topic'});
  await expect(create).toHaveAttribute('href','/forums/#list?category=13&new=1');
  await expect(create.locator('svg')).toBeVisible();
  await expect(replyButton.locator('svg')).toBeVisible();
  const upper=await create.boundingBox(),lower=await replyButton.boundingBox();
  if(page.viewportSize().width<=700){
    expect(upper.y+upper.height).toBeLessThanOrEqual(lower.y);
  }else{
    expect(upper.x+upper.width).toBeLessThanOrEqual(lower.x);
    expect(Math.abs(upper.y+upper.height/2-lower.y-lower.height/2)).toBeLessThan(2);
  }
  await replyButton.click();
  const reply=page.locator('#reply-body');
  await reply.fill('I can still reproduce this on my phone.');
  await expect(page.getByRole('button',{name:'Submit Reply'})).toBeEnabled();
  expect(actions).toHaveLength(0);
  await reopen.click();
  await expect(reopen).toHaveCount(0);
  await expect(page.locator('.forum-topic-details [data-issue-label]')).toHaveText('Open');
  await expect(reply).toHaveValue('I can still reproduce this on my phone.');
  expect(actions).toEqual([{action:'issueReopen',topicId:32}]);
  await page.goBack();
  await expect(page.locator('.forum-topic-row .forum-issue-status')).toHaveText('Open');
});

test('reopening reflects permissions and a failed request keeps the status and draft', async({page})=>{
  await forum(page,{status:'fixed',reject:true});
  await page.goto('/forums/#topic/32');
  const reopen=page.getByRole('button',{name:'Reopen issue'});
  await page.locator('#reply-body').fill('Another example');
  await reopen.click();
  await expect(page.locator('#issue-status-feedback')).toHaveText('The issue is already in progress.');
  await expect(page.locator('[data-issue-label]')).toHaveText('Fixed');
  await expect(page.locator('#reply-body')).toHaveValue('Another example');
  await expect(reopen).toBeEnabled();
  for(const settings of [{locked:true},{signedIn:false}]){
    await forum(page,{status:'closed',...settings});
    await page.goto('/forums/#topic/32');
    await expect(page.locator('[data-issue-label]')).toHaveText('Closed');
    await expect(page.locator('#reply-form')).toHaveCount(0);
    await expect(reopen).toHaveCount(0);
  }
});

test('the bug form is restricted to the designated category and signed-in posters',async({page})=>{
  await forum(page);
  await page.goto('/forums/#list?category=1');
  await expect(page.locator('.forum-issue-status')).toHaveCount(0);
  await page.getByRole('button',{name:'Start new topic'}).click();
  await expect(page.getByRole('heading',{name:'New discussion'})).toBeVisible();
  await expect(page.getByLabel('What did you expect?')).toHaveCount(0);
  await page.goto('/forums/#list?category=13&new=1');
  await expect(page.getByLabel('What did you expect?')).toBeVisible();
  await forum(page,{signedIn:false});
  await page.reload();
  await expect(page.getByRole('link',{name:'Sign in to report an error'})).toHaveAttribute('href',/next=.*category%3D13/);
  await expect(page.locator('#new-topic-form')).toHaveCount(0);
});

test('forum report loaders use the shared spinner and clear on error and retry',async({page})=>{
  await forum(page);
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/arena-reports*',async route=>{
    await pending;
    await route.fulfill({status:403,json:{error:'Report unavailable.'}});
  });
  await page.goto('/forums/#list?category=13');
  await page.locator('#report-history').click();
  const dialog=page.locator('#arena-details-dialog');
  const loader=dialog.locator('.page-loader');
  try{
    await expect(loader).toHaveAccessibleName('Loading reports');
    const animation=()=>loader.evaluate(el=>getComputedStyle(el,'::before').animationName);
    expect(await animation()).toContain('loader-spin');
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect.poll(animation).not.toContain('loader-spin');
  }finally{release();}
  await expect(dialog.locator('#report-status')).toHaveText('Report unavailable.');
  await expect(loader).toHaveCount(0);
  await page.route('**/api/arena-reports*',route=>route.fulfill({json:{reports:[]}}));
  await dialog.getByRole('button',{name:'Try again'}).click();
  await expect(dialog.locator('#report-status')).toHaveText('No reports yet.');
  await expect(loader).toHaveCount(0);
});

for(const grouped of [false,true])test('opening post exports only the selected Arena report '+(grouped?'from grouped matches':'directly'),async({page})=>{
  await page.setViewportSize({width:grouped?1280:390,height:800});
  const report={id:42,comment:'Test issue',topicId:32,createdAt:Date.UTC(2026,11,30),mode:'practice',format:'z',
    matchId:'selected',turnNumber:15,phase:'Combat',version:269,status:'playing',seat:0,
    players:[],log:[{at:Date.UTC(2026,11,30),text:'A battle event'}]};
  const thread={comments:[{createdAt:report.createdAt,author:'Admin',body:'Private conversation text'}]};
  await forum(page,{admin:true,adminReportIds:grouped?[41,42]:[42]});
  const requests=[];
  await page.route('**/api/admin/arena-reports*',route=>{
    requests.push(new URL(route.request().url()).searchParams.get('id'));
    return route.fulfill({json:{report,thread}});
  });
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.reportCopy=text;}}}));
  await page.goto('/forums/#topic/32');
  const menu=page.locator('#topic-32 .forum-post-actions');
  const open=async name=>{
    await menu.locator('summary').click();
    await menu.getByRole('button',{name,exact:true}).click();
    if(grouped){
      await expect(page.locator('#arena-report-list button')).toHaveText(['Report #41','Report #42']);
      await page.locator('[data-report-id="42"]').click();
    }
  };
  await expect(menu).toBeVisible();
  expect(requests).toEqual([]);
  await open('Copy report');
  await expect.poll(()=>page.evaluate(()=>JSON.parse(window.reportCopy||'null'))).toEqual(report);
  const download=page.waitForEvent('download');
  await open('Download JSON');
  const file=await download;
  expect(file.suggestedFilename()).toBe('arena-report-42.json');
  expect(JSON.parse(readFileSync(await file.path(),'utf8'))).toEqual(report);
  await open('Match details');
  const dialog=page.locator('#arena-details-dialog');
  await expect(dialog.locator('#report-match')).toContainText('selected');
  await expect(dialog.locator('#report-log')).toContainText('A battle event');
  await expect(dialog.locator('.report-thread')).toContainText('Private conversation text');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(requests).toEqual(['42','42','42']);
  await expect(page.locator('#topic-32 .forum-rich')).not.toContainText('Private conversation text');
  await expect(page).toHaveURL(/\/forums\/topic\/32$/);
});

test('limited moderators can update statuses and pin topics without administrator controls',async({page})=>{
  const actions=await forum(page,{canManageTopics:true,canManageIssues:true,status:'fixed'});
  await page.goto('/forums/#topic/32');
  await expect(page.locator('#issue-reopen')).toHaveCount(0);
  await page.locator('#issue-status').selectOption('in_progress');
  await expect(page.locator('[data-issue-label]')).toHaveText(/in progress/i);
  const menu=page.locator('#topic-32 .forum-post-actions');
  await menu.locator('summary').click();
  await expect(menu.locator('[data-edit],[data-delete],[data-arena-action]')).toHaveCount(0);
  await menu.getByRole('button',{name:'Manage',exact:true}).click();
  const panel=page.locator('#moderate-topic');
  await expect(panel.locator('select,input[name="hidden"]')).toHaveCount(0);
  await panel.getByLabel('Pinned').check();
  await panel.getByRole('button',{name:'Save changes'}).click();
  await expect.poll(()=>actions.filter(a=>a.action==='topicModerate')).toEqual([{action:'topicModerate',id:32,pinned:true,locked:false}]);
  expect(actions.find(a=>a.action==='issueStatus')).toEqual({action:'issueStatus',topicId:32,status:'in_progress'});
});
