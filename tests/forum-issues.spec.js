import {test, expect} from '@playwright/test';

const general = {id:1, section_id:1, name:'Feedback and Suggestions'};
const bugs = {id:13, section_id:1, parent_id:1, name:'Game Bugs and Issues', is_issue_forum:1};

async function forum(page, {admin=false, signedIn=true}={}) {
  const author = {author:'Player', member_id:'player', created_at:'2026-12-30T12:00:00Z'};
  const topic = {...author, id:32, title:'Combat paused unexpectedly', body:'The game paused.',
    category_id:bugs.id, category_name:bugs.name, issue_status:'open'};
  const actions=[];
  await page.route('**/api/auth/session', route=>route.fulfill({json:{user:null}}));
  await page.route('**/api/forum?*', route=>{
    const req=route.request();
    if(req.method()==='POST'){
      const data=req.postDataJSON();
      actions.push(data);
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
  await expect(page.locator('.forum-topic-title .forum-issue-status')).toHaveText('Open');
  await expect(page.getByLabel('Issue status')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('admin status changes persist in topic lists and rejected changes roll back',async({page})=>{
  const actions=await forum(page,{admin:true});
  await page.goto('/forums/#list?category=13');
  await page.getByRole('link',{name:'Combat paused unexpectedly'}).click();
  const status=page.getByRole('combobox',{name:'Issue status'});
  await expect(status).toHaveValue('open');
  await page.setViewportSize({width:320,height:710});
  await status.selectOption('in_progress');
  await expect(page.locator('[data-issue-status=in_progress]')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await status.selectOption('closed');
  await expect(status).toHaveValue('in_progress');
  await expect(page.locator('#issue-status-feedback')).toHaveText('Status update refused.');
  await status.selectOption('fixed');
  await expect(page.locator('[data-issue-status=fixed]')).toBeVisible();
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
