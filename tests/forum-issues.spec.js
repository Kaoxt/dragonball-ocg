import {test, expect} from '@playwright/test';

const general = {id:1, section_id:1, name:'Feedback and Suggestions'};
const bugs = {id:13, section_id:1, parent_id:1, name:'Game Bugs and Issues', is_issue_forum:1};

async function forum(page, {admin=false, signedIn=true, status='open', locked=false, reject=false, comments,
  body='The game paused.',canEdit=admin}={}) {
  const author = {author:'Player', member_id:'player', created_at:'2026-12-30T12:00:00Z'};
  const topic = {...author, id:32, title:'Combat paused unexpectedly', body,
    category_id:bugs.id, category_name:bugs.name, issue_status:status, locked, can_edit:canEdit,
    admin_report_comments:comments,
    can_reply:signedIn&&!locked,can_reopen:signedIn&&!locked&&['closed','fixed'].includes(status)};
  const actions=[];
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
    const topics=normal?[{...topic,title:'A regular topic',issue_status:null}]:
      [topic].filter(t=>!query.get('issue')||query.get('issue')===t.issue_status);
    return route.fulfill({json:query.get('view')==='topic'?{...common,topic,replies:[]}:{...common,topics}});
  });
  return actions;
}

test('Arena comments stay private when an admin edits, shares or quotes the public issue',async({page})=>{
  const comment='PrivateDetail <img src="x"> & **literal**\nhttps://example.org/'+'a'.repeat(100);
  const actions=await forum(page,{admin:true,comments:[{id:42,comment},{id:43,comment:'  '}]});
  await page.goto('/forums/#topic/32');
  const post=page.locator('#topic-32');
  const panel=post.getByRole('complementary',{name:'Private Arena reports'});
  await expect(panel.getByText('Admins only')).toBeVisible();
  await expect(panel.locator('strong')).toHaveText('Player comments');
  await expect(panel.locator('p')).toHaveText([comment,'No comment provided']);
  expect(await panel.locator('p').first().innerText()).toBe(comment);
  await expect(panel.locator('p :is(img,strong,a)')).toHaveCount(0);
  for(const id of [42,43])await expect(panel.getByRole('link',{name:'Report #'+id})).toHaveAttribute('href','/admin/#arena-reports/'+id);
  await expect(post.locator('#forum-player-comments + .forum-rich')).toHaveText('The game paused.');
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content','The game paused.');
  await page.setViewportSize({width:320,height:700});
  expect((await panel.locator('p').first().boundingBox()).width).toBeGreaterThan(200);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);

  await post.locator('.forum-post-actions summary').click();
  await post.getByRole('button',{name:'Edit post'}).click();
  await expect(post.locator('.forum-edit-form [name=body]')).toHaveValue('The game paused.');
  await post.getByRole('button',{name:'Cancel'}).click();
  await page.locator('.forum-share-control').click();
  await expect(page.getByLabel('Share link')).toHaveValue(/\/forums\/topic\/32$/);
  expect(await page.locator('#forum-share-sheet').innerHTML()).not.toContain('PrivateDetail');
  await page.keyboard.press('Escape');

  // Even a selection spanning both the private note and the public summary
  // must only quote the public post body.
  await post.locator('.forum-post-main').evaluate(el=>window.getSelection().selectAllChildren(el));
  await post.locator('[data-quote]').click();
  await expect(page.locator('.forum-quoted-post')).toContainText('The game paused.');
  await expect(page.locator('#reply-form')).not.toContainText('PrivateDetail');
  await page.getByRole('button',{name:'Submit Reply'}).click();
  await expect.poll(()=>actions.length).toBe(1);
  expect(actions[0].body).toContain('> The game paused.');
  expect(JSON.stringify(actions)).not.toContain('PrivateDetail');
});

test('admins can edit the public description without publishing the private comments',async({page})=>{
  await page.setViewportSize({width:320,height:740});
  const comments=[{id:42,comment:'PrivateDetail'}];
  const actions=await forum(page,{admin:true,comments});
  await page.goto('/forums/#topic/32');
  const post=page.locator('#topic-32');
  const edit=post.getByRole('button',{name:'Edit public description'});
  await expect(edit).toHaveAccessibleDescription(/Leave out names and private details/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await edit.click();
  const editor=post.locator('.forum-edit-form');
  const body=editor.locator('[name=body]');
  await expect(body).toBeFocused();
  await expect(body).toHaveValue('The game paused.');
  await expect(editor.locator('[name=title]')).toHaveValue('Combat paused unexpectedly');
  await expect(editor).not.toContainText('PrivateDetail');
  await editor.getByRole('button',{name:'Cancel'}).click();
  await expect(edit).toBeFocused();
  await edit.click();
  const description='Combat pauses after selecting a card from the Life Deck.';
  await body.fill(description);
  await editor.getByRole('button',{name:'Save changes'}).click();
  await expect(post.locator('[data-edit-saved]')).toHaveText('Changes saved.');
  await expect(post.locator('.forum-rich')).toHaveText(description);
  await expect(post.locator('#forum-player-comments')).toContainText('PrivateDetail');
  await expect(edit).toBeFocused();
  expect(actions).toHaveLength(1);
  expect(actions[0]).toMatchObject({action:'topicEdit',id:32,title:'Combat paused unexpectedly',body:description});
  expect(JSON.stringify(actions)).not.toContain('PrivateDetail');
  for(const signedIn of [false,true]){
    await forum(page,{signedIn,body:actions[0].body});
    await page.reload();
    await expect(post.locator('.forum-rich')).toHaveText(description);
    await expect(post.getByText(description,{exact:true})).toHaveCount(1);
    await expect(post).not.toContainText('PrivateDetail');
    await expect(edit).toHaveCount(0);
  }
});

test('only admins viewing a linked issue see player comments',async({page})=>{
  const comments=[{id:3,comment:'PrivateDetail'}];
  await forum(page,{admin:true,comments,canEdit:false});
  await page.goto('/forums/#topic/32');
  await expect(page.locator('#forum-player-comments strong')).toHaveText('Player comment');
  await expect(page.getByRole('button',{name:'Edit public description'})).toHaveCount(0);
  for(const settings of [{comments},{admin:true,comments,status:null},{admin:true,comments:[]},{admin:true}]){
    await forum(page,settings);
    await page.reload();
    await expect(page.locator('#topic-32 .forum-rich')).toHaveText('The game paused.');
    await expect(page.locator('#forum-player-comments')).toHaveCount(0);
    await expect(page.locator('#forum-content')).not.toContainText('PrivateDetail');
  }
});

test('members can submit a public bug report with the usual editor on mobile',async({page})=>{
  await page.setViewportSize({width:360,height:740});
  const actions=await forum(page);
  await page.goto('/forums/#list?category=13');
  await expect(page.locator('.forum-topic-row .forum-issue-status')).toHaveText('Open');
  await page.getByRole('button',{name:'Report a bug'}).click();
  const form=page.locator('#new-topic-form');
  await expect(form.getByRole('button',{name:'Preview'})).toBeVisible();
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
  await page.getByRole('button',{name:'Reply to this topic'}).click();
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
  await page.getByRole('button',{name:'Start New Topic'}).click();
  await expect(page.getByRole('heading',{name:'New discussion'})).toBeVisible();
  await expect(page.getByLabel('What did you expect?')).toHaveCount(0);
  await page.goto('/forums/#list?category=13&new=1');
  await expect(page.getByLabel('What did you expect?')).toBeVisible();
  await forum(page,{signedIn:false});
  await page.reload();
  await expect(page.getByRole('link',{name:'Sign in to report a bug'})).toHaveAttribute('href',/next=.*category%3D13/);
  await expect(page.locator('#new-topic-form')).toHaveCount(0);
});
