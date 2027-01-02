import {test, expect} from '@playwright/test';

test.use({viewport:{width:390,height:844}});
const forumRed='rgb(202, 16, 51)';
const optionsColor='rgb(38, 45, 52)';

async function mockMessenger(page,alerts={notifications:0,messages:0},subject) {
  let messengerDisabled=false;
  const me={member_id:'reader',author:'Reader',avatar_url:null};
  const member={member_id:'peer',author:'Shine',avatar_url:null};
  const created_at='2026-12-23T12:00:00Z';
  const messages=[{id:17,sender_id:'peer',subject,body:'Play a match tonight?',created_at,read_at:null}];
  const options={folder:'inbox',muted:false};
  const customFolders=[];
  const posts=[];
  await page.route('**/api/auth/session',route=>route.fulfill({json:{
    user:{id:'user',memberId:me.member_id,username:'reader',displayName:me.author}
  }}));
  await page.route('**/api/forum**',route=>{
    const req=route.request(),query=new URL(req.url()).searchParams;
    if(req.method()==='POST'){
      const post=req.postDataJSON();
      expect(post.expectedMemberId).toBe(me.member_id);
      posts.push(post);
      if(post.action==='messageAvailability'){
        messengerDisabled=post.disabled;
        return route.fulfill({json:{ok:true,messengerDisabled}});
      }
      if(post.action==='messageFolder'){
        if(post.operation==='create'){
          const folder={id:'custom-'+(customFolders.length+1),name:post.name};
          customFolders.push(folder);
          return route.fulfill({json:{folder}});
        }
        if(post.operation==='read')messages[0].read_at=created_at;
        else if(post.operation==='empty')messages.length=0;
        return route.fulfill({json:{ok:true}});
      }
      if(post.action==='messageBulk'){
        expect(post.conversations).toEqual([{member:member.member_id,through:messages.at(-1).id}]);
        expect(['mute','unmute']).toContain(post.operation);
        options.muted=post.operation==='mute';
        return route.fulfill({json:{ok:true}});
      }
      expect(post.member).toBe(member.member_id);
      if(post.action==='messagesRead')messages[0].read_at=created_at;
      else if(post.action==='messageSend'){
        const id=messages.at(-1).id+1;
        messages.push({id,sender_id:me.member_id,body:post.body,subject:post.subject,attachments:post.attachments,created_at,read_at:null});
        return route.fulfill({status:201,json:{id}});
      }else{
        expect(post.action).toBe('messageOptions');
        if(post.folder)options.folder=post.folder;
        if('muted' in post)options.muted=post.muted;
        if(post.deleteThrough)messages.length=0;
      }
      return route.fulfill({json:{ok:true}});
    }
    const view=query.get('view');
    if(view==='alerts')return route.fulfill({json:alerts});
    if(view==='messageMembers'){
      return route.fulfill({json:{members:[{...member,member_group:'Member'}]}});
    }
    expect(view).toBe('messages');
    const folderCounts={inbox:0,new:0,drafts:0,all:0};
    for(const {id} of customFolders)folderCounts[id]=0;
    if(messages.length)folderCounts[options.folder]=folderCounts.all=1;
    const data={myMemberId:me.member_id,hasMore:false,customFolders,folderCounts,messengerDisabled,imageUsage:{used:40,limit:2000}};
    if(query.has('member')){
      expect(query.get('member')).toBe(member.member_id);
      return route.fulfill({json:{...data,member,me,...options,latestId:messages.at(-1)?.id,messages}});
    }
    const folder=query.get('folder')||'inbox';
    const visible=messages.length&&(folder==='all'||folder===options.folder);
    const conversations=visible?[{...member,...options,created_at,id:messages.at(-1).id,body:messages.at(-1).body,unread:messages[0].read_at?0:1}]:[];
    const folderSummary={count:conversations.length,unread:conversations[0]?.unread||0,
      through:conversations[0]?.id||0,snapshot:'test-folder'};
    return route.fulfill({json:{...data,folderSummary,conversations}});
  });
  return posts;
}

async function fitsScreen(page) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
}

async function expectStripedConversation(page) {
  for(const selector of ['.pm-top','.pm-overview','.pm-message']){
    await expect(page.locator(selector)).toHaveCSS('background-image',/repeating-linear-gradient/);
  }
}

const folderButton=page=>page.getByRole('button',{name:'Message folder',exact:true});
async function chooseFolder(page,name){
  await folderButton(page).click();
  await page.locator('#pm-folders').getByRole('link',{name,exact:true}).click();
  await expect(folderButton(page)).toContainText(name);
}

test('phone conversation actions share the row evenly and center each icon with its label',async({page})=>{
  await mockMessenger(page);
  await page.goto('/forums/#messages?member=peer');
  const actions=page.locator('.pm-tools .pm-action');
  await expect(actions).toHaveCount(2);
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [320,390,700]){
    await page.setViewportSize({width,height:844});
    await expectStripedConversation(page);
    await expect(page.locator('.pm-list')).toBeHidden();
    const phoneOptionsColor=await page.locator('.pm-options').evaluate(el=>getComputedStyle(el).backgroundColor);
    await expect(page.locator('.pm-back')).toHaveCSS('background-color',phoneOptionsColor);
    const [back,options]=await actions.evaluateAll(elements=>elements.map(el=>{
      const box=el.getBoundingClientRect(),icon=el.querySelector('svg path').getBoundingClientRect();
      const range=document.createRange();
      range.selectNodeContents([...el.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()));
      const label=range.getBoundingClientRect();
      const center=(Math.min(icon.left,label.left)+Math.max(icon.right,label.right))/2;
      return {width:box.width,height:box.height,offset:Math.abs(center-box.left-box.width/2),lines:range.getClientRects().length};
    }));
    expect(Math.abs(back.width-options.width)).toBeLessThan(1);
    expect(back.height).toBe(options.height);
    expect(back.height).toBe(35);
    for(const action of [back,options]){
      expect(action.offset).toBeLessThan(1);
      expect(action.lines).toBe(1);
    }
    await fitsScreen(page);
  }
});

test('tablet conversations fill the inbox with Message List and Options above the subject',async({page})=>{
  await page.setViewportSize({width:800,height:1100});
  await mockMessenger(page,undefined,'Tournament plans');
  const listRequests=[];
  page.on('request',request=>{
    const params=new URL(request.url()).searchParams;
    if(params.get('view')==='messages'&&!params.has('member'))listRequests.push(request.url());
  });
  await page.goto('/forums/#messages?member=peer&sort=start');
  const back=page.getByRole('link',{name:'Message List'});
  const options=page.getByRole('button',{name:'Options',exact:true});
  const subject=page.getByRole('heading',{name:'Tournament plans'});
  await expect(subject).toBeVisible();
  await expect(folderButton(page)).toHaveText('Inbox');
  await expect(page.getByRole('button',{name:'Compose New'})).toBeVisible();
  await expect(back).toHaveCSS('background-color',optionsColor);
  await expect(options).toHaveCSS('background-color',optionsColor);
  await expect(back).toHaveCSS('color',await options.evaluate(el=>getComputedStyle(el).color));
  await expect(back.locator('svg')).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [701,768,800,959]){
    await page.setViewportSize({width,height:1100});
    await expectStripedConversation(page);
    await expect(page.locator('.pm-sidebar')).toBeHidden();
    const top=await page.locator('.pm-top').boundingBox();
    for(const card of ['.pm-overview','.pm-message']){
      const box=await page.locator(card).boundingBox();
      expect(box.x).toBeCloseTo(top.x,0);
      expect(box.width).toBeCloseTo(top.width,0);
    }
    const left=await back.boundingBox(),right=await options.boundingBox(),title=await subject.boundingBox();
    expect(left.height).toBe(35);
    expect(right.height).toBe(35);
    expect(left.x).toBeCloseTo(title.x,0);
    expect(right.x+right.width).toBeCloseTo(title.x+title.width,0);
    expect(left.y).toBeCloseTo(right.y,0);
    expect(title.y).toBeGreaterThan(left.y+left.height);
    await fitsScreen(page);
  }
  expect(listRequests).toHaveLength(0);
  await page.setViewportSize({width:800,height:1100});
  await page.screenshot({path:test.info().outputPath('tablet-conversation.png')});
  await options.click();
  await expect(page.locator('#pm-options')).toBeInViewport({ratio:1});
  await page.keyboard.press('Escape');
  await back.click();
  await expect(page).toHaveURL(/#messages\?sort=start$/);
  await expect(page.locator('.pm-reader')).toBeHidden();
  await expect(page.locator('.pm-list .pm-entry')).toBeVisible();
  await expect(page.locator('.pm-list')).toHaveCSS('background-image',/repeating-linear-gradient/);
});

test('Inbox opens without a focus box and shows an underline for keyboard navigation',async({page})=>{
  await mockMessenger(page);
  await page.goto('/forums/#messages');
  const folder=folderButton(page);
  const menu=page.locator('#pm-folders');
  await folder.click();
  await expect(menu).toBeVisible();
  await expect(folder).toHaveCSS('outline-style','none');
  await expect(folder).toHaveCSS('text-decoration-line','none');
  for(const name of ['Inbox','New','Drafts','All messages']){
    await expect(menu.getByRole('link',{name,exact:true})).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.getByRole('button',{name:'Compose New'}).press('Shift+Tab');
  await expect(folder).toBeFocused();
  await expect(folder).toHaveCSS('outline-style','none');
  await expect(folder).toHaveCSS('text-decoration-line','underline');
  await folder.press('Enter');
  await menu.getByRole('link',{name:'Drafts',exact:true}).click();
  await expect(folder).toContainText('Drafts');
});

test('unread conversations show the forum glow and a red bottom-left corner until read',async({page})=>{
  await mockMessenger(page);
  await page.goto('/forums/#messages');
  const row=page.locator('.pm-row');
  const badge=row.locator('.pm-activity b');
  const corner=()=>row.evaluate(el=>{
    const css=getComputedStyle(el,'::after');
    return {content:css.content,left:css.left,bottom:css.bottom,red:css.borderLeftColor,
      width:css.borderLeftWidth,height:css.borderTopWidth,top:css.borderTopColor,pointerEvents:css.pointerEvents};
  });
  for(const width of [390,800,1280]){
    await page.setViewportSize({width,height:900});
    await page.mouse.move(0,0);
    await expect(page.locator(width>=960?'.pm-sidebar':'.pm-list')).toHaveCSS('background-image',/repeating-linear-gradient/);
    await expect(row).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(row).toHaveCSS('background-image',/radial-gradient.*255, 255, 255/);
    await expect(row).toHaveCSS('box-shadow','none');
    expect(await corner()).toEqual({content:'""',left:'0px',bottom:'0px',red:forumRed,
      width:'16px',height:'16px',top:'rgba(0, 0, 0, 0)',pointerEvents:'none'});
    await expect(row.locator('strong')).toHaveCSS('font-weight','700');
    await expect(badge).toHaveText('1 new');
    await expect(badge).toHaveCSS('background-color',forumRed);
    await row.hover();
    await expect(row).not.toHaveCSS('background-color',forumRed);
  }
  const checkbox=row.getByRole('checkbox');
  await checkbox.check();
  await expect(row).toHaveCSS('background-color',forumRed);
  await expect(row).toHaveCSS('background-image','none');
  expect((await corner()).content).toBe('none');
  await checkbox.uncheck();
  await expect(row).toHaveCSS('background-image',/radial-gradient/);
  await page.getByRole('button',{name:'Message list options'}).click();
  await page.getByRole('button',{name:'Mark all read'}).click();
  await expect(row).not.toHaveClass(/pm-unread/);
  await expect(row).toHaveCSS('background-image','none');
  await expect(row).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  expect((await corner()).content).toBe('none');
  await expect(badge).toHaveCount(0);
});

test('the two-pane inbox waits for a selection and keeps the active conversation red beside the reader',async({page})=>{
  await page.setViewportSize({width:1280,height:900});
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages');
  const list=page.locator('.pm-list'),reader=page.locator('.pm-reader');
  await expect(reader.getByText('No message selected',{exact:true})).toBeVisible();
  await expect(list.locator('.pm-unread')).toBeVisible();
  await expect(list.locator('[aria-current=page]')).toHaveCount(0);
  expect(posts).toHaveLength(0);
  await list.locator('.pm-entry').click();
  await expect(reader.locator('#message-thread')).toContainText('Play a match tonight?');
  await expect.poll(()=>posts).toContainEqual({action:'messagesRead',member:'peer',expectedMemberId:'reader',through:17});
  const row=list.locator('.pm-row.pm-current');
  await expect(row.locator('.pm-entry[aria-current=page]')).toBeVisible();
  await expect(row).not.toHaveClass(/pm-unread/);
  await expect(row).toHaveCSS('background-color',forumRed);
  await row.hover();
  await expect(row).toHaveCSS('background-color',forumRed);
  await expect(row).toHaveCSS('background-image','none');
  await expect(row.locator('.pm-preview')).toHaveCSS('color','rgb(255, 255, 255)');
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [1280,1024,960]){
    await page.setViewportSize({width,height:900});
    await expectStripedConversation(page);
    await expect(page.locator('.pm-sidebar')).toHaveCSS('background-image',/repeating-linear-gradient/);
    await expect(list).toBeVisible();
    await expect(reader.locator('.pm-back')).toBeHidden();
    const sidebar=await list.boundingBox(),pane=await reader.boundingBox();
    expect(sidebar.x+sidebar.width).toBeLessThanOrEqual(pane.x+1);
    const subject=await reader.locator('.pm-subject').boundingBox();
    const options=await reader.getByRole('button',{name:'Options',exact:true}).boundingBox();
    expect(options.height).toBe(35);
    expect(subject.x+subject.width).toBeLessThanOrEqual(options.x+1);
    expect(Math.max(subject.y,options.y)).toBeLessThan(Math.min(subject.y+subject.height,options.y+options.height));
    await fitsScreen(page);
  }
  await page.setViewportSize({width:959,height:900});
  await expect(list).toBeHidden();
  await expect(page.getByRole('link',{name:'Message List'})).toBeVisible();
  await page.setViewportSize({width:960,height:900});
  await expect(row).toBeVisible();
});

for(const width of [390,800,1024]){
  test('Sort by and Filter by anchor to the toolbar and show the current choices at '+width+'px',async({page})=>{
    await page.setViewportSize({width,height:width===390?844:1024});
    await mockMessenger(page);
    const split=width>=960;
    await page.goto('/forums/#messages'+(split?'?member=peer':''));
    const draft=page.getByRole('textbox',{name:'Reply to this conversation'});
    if(split)await draft.fill('Unsent reply');
    const menu=page.locator('#pm-choices');
    const button=name=>page.getByRole('button',{name,exact:true});
    const choice=name=>menu.getByRole('button',{name,exact:true});
    async function checkMenu(label,selected){
      const toggle=button(label);
      await expect(toggle).toHaveText(label);
      await expect(toggle).toHaveAttribute('aria-expanded','false');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded','true');
      await expect(menu).toBeInViewport({ratio:1});
      const anchor=await toggle.boundingBox(),box=await menu.boundingBox();
      expect(box.x).toBeLessThan(anchor.x+anchor.width);
      expect(box.x+box.width).toBeGreaterThan(anchor.x);
      expect(Math.abs(box.y-(anchor.y+anchor.height))).toBeLessThan(12);
      await expect(menu.locator('[aria-pressed=true]')).toHaveCount(1);
      const active=choice(selected);
      await expect(active).toHaveAttribute('aria-pressed','true');
      await expect(active).toBeFocused();
      await expect(active).toHaveCSS('background-color',forumRed);
      await expect(active).toHaveCSS('background-image','none');
      await expect(active.locator('svg')).toBeVisible();
      await expect(active.locator('svg')).toHaveCSS('stroke','rgb(255, 255, 255)');
      await fitsScreen(page);
    }
    const menus=[
      ['Sort by',['Recently Updated','Start Time','Replies','Oldest','Member'],'Start Time','sort=start'],
      ['Filter by',['All Conversations','Conversations I Started','Conversations Others Started','Read','Unread','Muted'],
        'Conversations Others Started','sort=start&filter=others']
    ];
    for(const [label,labels,selection,query] of menus){
      await checkMenu(label,labels[0]);
      for(const name of labels)await expect(choice(name)).toBeVisible();
      if(split){
        for(let i=0;i<labels.indexOf(selection);i++)await page.keyboard.press('ArrowDown');
        await expect(choice(selection)).toBeFocused();
        await page.keyboard.press('Enter');
      }else await choice(selection).click();
      await expect(menu).toBeHidden();
      await expect(page).toHaveURL('/forums/#messages?'+(split?'member=peer&':'')+query);
      await expect(page.locator('.pm-list .pm-entry')).toHaveAttribute('href','#messages?member=peer&'+query);
      if(split)await expect(draft).toHaveValue('Unsent reply');
      await checkMenu(label,selection);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(button(label)).toHaveAttribute('aria-expanded','false');
    }
  });
}

test('desktop search and sorting update the sidebar without dropping a reply',async({page})=>{
  await page.setViewportSize({width:1280,height:850});
  await mockMessenger(page);
  await page.goto('/forums/#messages?member=peer');
  const draft=page.getByRole('textbox',{name:'Reply to this conversation'});
  await draft.fill('Still writing');
  const search=page.getByRole('searchbox',{name:'Search messages in this folder'});
  await search.fill('match');
  await search.press('Enter');
  await expect(page).toHaveURL(/#messages\?member=peer&q=match$/);
  await expect(page.locator('.pm-list input[type=search]')).toHaveValue('match');
  const sort=page.getByRole('button',{name:'Sort by',exact:true});
  await sort.click();
  await page.locator('#pm-choices').getByRole('button',{name:'Oldest',exact:true}).click();
  await expect(page).toHaveURL(/#messages\?member=peer&sort=oldest&q=match$/);
  await expect(page.locator('.pm-list .pm-entry')).toHaveAttribute('href','#messages?member=peer&sort=oldest&q=match');
  await expect(sort).toHaveText('Sort by');
  await expect(draft).toHaveValue('Still writing');
  await folderButton(page).click();
  const menu=page.locator('#pm-folders');
  for(const [width,height] of [[844,390],[390,844],[1024,768],[800,390],[390,800]]){
    await page.setViewportSize({width,height});
    await expect(menu).toBeInViewport({ratio:1});
    await expect(page.locator('.pm-list')).toBeVisible({visible:width>=960});
    await fitsScreen(page);
  }
  await page.keyboard.press('Escape');
  await expect(draft).toHaveValue('Still writing');
  await page.getByRole('link',{name:'Message List'}).click();
  await expect(page).toHaveURL(/#messages\?sort=oldest&q=match$/);
  await expect(search).toHaveValue('match');
});

test('desktop list and conversation menus stay independent and muting keeps the draft',async({page})=>{
  await page.setViewportSize({width:1280,height:900});
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages?member=peer');
  const draft=page.getByRole('textbox',{name:'Reply to this conversation'});
  await draft.fill('Work in progress');
  const gear=page.getByRole('button',{name:'Message list options'});
  const options=page.getByRole('button',{name:'Options',exact:true});
  const listMenu=page.locator('#pm-list-options'),threadMenu=page.locator('#pm-options');
  await gear.click();
  await expect(listMenu).toHaveAccessibleName("With 'Inbox'");
  await expect(listMenu.getByRole('button',{name:'Empty',exact:true})).toBeVisible();
  await expect(threadMenu).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(gear).toHaveAttribute('aria-expanded','false');
  await options.click();
  await expect(listMenu).toBeHidden();
  await expect(threadMenu.getByRole('button',{name:'Delete conversation'})).toBeVisible();
  await threadMenu.getByRole('button',{name:'Turn notifications off'}).click();
  await expect(options).toHaveAttribute('aria-expanded','false');
  const row=page.locator('.pm-row.pm-current');
  await expect(row.getByRole('img',{name:'Notifications off'})).toBeVisible();
  await expect(draft).toHaveValue('Work in progress');
  await row.getByRole('checkbox').check();
  await gear.click();
  await expect(listMenu.getByRole('button',{name:'Empty',exact:true})).toHaveCount(0);
  await listMenu.getByRole('button',{name:'Turn notifications on'}).click();
  await expect(listMenu).toBeHidden();
  await expect(row.locator('.pm-muted')).toHaveCount(0);
  await expect(draft).toHaveValue('Work in progress');
  await options.click();
  await expect(threadMenu.getByRole('button',{name:'Turn notifications off'})).toBeVisible();
  await page.keyboard.press('Escape');
  expect(posts.filter(p=>p.action!=='messagesRead')).toEqual([
    {action:'messageOptions',member:'peer',expectedMemberId:'reader',muted:true},
    {action:'messageBulk',operation:'unmute',expectedMemberId:'reader',conversations:[{member:'peer',through:17}]}
  ]);
});

for(const width of [390,1280]){
  test('create a folder from a conversation and move messages into it at '+width+'px',async({page})=>{
    await page.setViewportSize({width,height:900});
    const posts=await mockMessenger(page);
    await page.goto('/forums/#messages?member=peer');
    const draft=page.getByRole('textbox',{name:'Reply to this conversation'});
    await draft.fill('Save this for later');
    await folderButton(page).click();
    const menu=page.locator('#pm-folders'),add=page.locator('#pm-add-folder');
    await menu.getByRole('button',{name:'Add Folder',exact:true}).click();
    await expect(menu).toBeHidden();
    const name='Decks & Trades';
    await add.getByRole('textbox',{name:'Folder name'}).fill(name);
    await add.getByRole('button',{name:'Add Folder',exact:true}).click();
    await expect(add).toBeHidden();
    const created=menu.getByRole('link',{name,exact:true});
    await expect(created).toBeFocused();
    await expect(created.locator('small')).toHaveText('0');
    await expect(page).toHaveURL(/#messages\?member=peer$/);
    await page.keyboard.press('Escape');
    await expect(draft).toHaveValue('Save this for later');
    await page.getByRole('button',{name:'Options',exact:true}).click();
    await page.locator('#pm-options').getByRole('button',{name,exact:true}).click();
    await expect(page.locator('#pm-options')).toBeHidden();
    await expect(folderButton(page)).toContainText(name);
    await expect(draft).toHaveValue('Save this for later');
    expect(posts.filter(p=>p.action!=='messagesRead')).toEqual([
      {action:'messageFolder',operation:'create',expectedMemberId:'reader',name},
      {action:'messageOptions',member:'peer',expectedMemberId:'reader',folder:'custom-1'}
    ]);
    await folderButton(page).click();
    await expect(created.locator('small')).toHaveText('1');
    const inbox=menu.getByRole('link',{name:'Inbox',exact:true});
    await expect(inbox.locator('small')).toHaveText('0');
    await inbox.click();
    await expect(page.locator('.pm-list')).toContainText('No messages in this folder.');
    await chooseFolder(page,name);
    await expect(page.locator('.pm-list .pm-entry')).toContainText('Play a match tonight?');
    await expect(page).toHaveURL(/#messages\?folder=custom-1$/);
    await fitsScreen(page);
  });
}

test('Inbox gear opens folder actions and requires confirmation before emptying',async({page})=>{
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages');
  const gear=page.getByRole('button',{name:'Message list options'});
  const menu=page.getByRole('dialog');
  const action=name=>menu.getByRole('button',{name,exact:true});
  const request={action:'messageFolder',folder:'inbox',expectedMemberId:'reader',count:1,through:17,snapshot:'test-folder'};
  await gear.click();
  await expect(menu).toHaveAccessibleName("With 'Inbox'");
  await expect(menu).toHaveCSS('transform','none');
  const bounds=await menu.boundingBox();
  expect(bounds.width).toBe(390);
  expect(bounds.y+bounds.height).toBeCloseTo(844,0);
  await action('Mark all read').click();
  await expect(menu).toBeHidden();
  await expect(page.locator('.pm-unread')).toHaveCount(0);
  expect(posts).toEqual([{...request,operation:'read'}]);
  await gear.click();
  await expect(action('Mark all read')).toBeDisabled();
  await action('Empty').click();
  await expect(menu).toContainText('Other members keep their copies');
  await expect(action('Cancel')).toBeFocused();
  await action('Cancel').click();
  expect(posts).toHaveLength(1);
  await expect(page.locator('.pm-row')).toHaveCount(1);
  await gear.click();
  await action('Empty').click();
  await action('Empty Inbox').click();
  await expect(page.getByText('No messages in this folder.')).toBeVisible();
  expect(posts).toEqual([{...request,operation:'read'},{...request,operation:'empty'}]);
  await gear.click();
  await expect(action('Empty')).toBeDisabled();
  await fitsScreen(page);
});

test('Inbox checkboxes keep separate actions for selected conversations',async({page})=>{
  await page.setViewportSize({width:1280,height:900});
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages');
  const gear=page.getByRole('button',{name:'Message list options'});
  const all=page.getByRole('checkbox',{name:'Select all conversations on this page'});
  const row=page.getByRole('checkbox',{name:'Select conversation with Shine'});
  await all.check();
  await expect(row).toBeChecked();
  await expect(page.locator('.pm-row')).toHaveCSS('background-color',forumRed);
  await gear.click();
  const menu=page.getByRole('dialog');
  await expect(menu.getByRole('button',{name:'Move to Drafts'})).toBeVisible();
  await expect(menu.getByRole('button',{name:'Empty'})).toHaveCount(0);
  await menu.getByRole('button',{name:'Clear selection'}).click();
  await expect(all).not.toBeChecked();
  await expect(row).not.toBeChecked();
  await expect(page.locator('.pm-row')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(page.locator('.pm-row')).toHaveCSS('background-image',/radial-gradient/);
  await chooseFolder(page,'All messages');
  await gear.click();
  await menu.getByRole('button',{name:'Empty'}).click();
  await expect(menu).toContainText('across all folders');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  expect(posts).toHaveLength(0);
});

test('compose opens a private conversation with forum typography and supports quoting a reply',async({page})=>{
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages');
  const compose=page.getByRole('button',{name:'Compose New'});
  await expect(compose).toHaveCSS('background-color',forumRed);
  await expect(page.locator('.pm-activity b')).toHaveCSS('background-color',forumRed);
  await compose.click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('combobox',{name:'To'}).fill('Shi');
  await dialog.getByRole('option',{name:/Shine/}).click();
  await expect(dialog.getByRole('button',{name:'Remove Shine'})).toBeVisible();
  await expect(dialog.getByLabel('Subject')).toBeFocused();
  await dialog.getByLabel('Subject').fill('Battle plans');
  await dialog.getByRole('textbox',{name:'Message',exact:true}).fill('Let’s play tonight.');
  await expect(dialog.getByRole('button',{name:'Bold'})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Tag a member'})).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Send',exact:true})).toHaveCSS('background-color',forumRed);
  await dialog.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page).toHaveURL(/#messages\?member=peer$/);
  await expect(dialog).toBeHidden();
  const heading=page.locator('.pm-overview h2');
  const name=page.locator('.pm-members a strong').filter({hasText:'Shine'});
  const font=await page.locator('.forum-shell').evaluate(el=>getComputedStyle(el).fontFamily);
  for(const el of [heading,name]){
    await expect(el).toHaveCSS('font-family',font);
    await expect(el).toHaveCSS('text-transform','none');
    await expect(el).toHaveCSS('transform','none');
  }
  await expect(name).toHaveText('Shine');
  await expect(heading).toHaveText('Battle plans');
  await expect(page.getByText('Battle plans',{exact:true})).toHaveCount(1);
  await expect.poll(()=>posts).toContainEqual({action:'messagesRead',member:'peer',expectedMemberId:'reader',through:18});
  const message=page.locator('article').filter({hasText:'Play a match tonight?'});
  await expect(message).toHaveCSS('background-image',/repeating-linear-gradient/);
  await expect(page.getByRole('link',{name:'Message List'})).toHaveCSS('background-image','none');
  await message.getByRole('button',{name:'Quote',exact:true}).click();
  const editor=page.locator('[data-private-message]');
  await expect(editor.locator('.forum-quoted-post')).toContainText('Play a match tonight?');
  await expect(editor.locator('.forum-quoted-post a')).toHaveCount(0);
  await expect(editor.getByRole('button',{name:'Bold'})).toBeVisible();
  await expect(editor.getByLabel('Attach private images')).toHaveCount(1);
  await editor.locator('textarea').fill('See you at eight.');
  await fitsScreen(page);
  const send=editor.getByRole('button',{name:/send|submit reply/i});
  await expect(send).toHaveCSS('background-color',forumRed);
  await send.click();
  await expect(page.locator('article').filter({hasText:'See you at eight.'}).locator('blockquote')).toContainText('Play a match tonight?');
  expect(posts.findLast(p=>p.action==='messageSend').body).toContain('See you at eight.');
  await expect(editor.locator('textarea')).toHaveValue('');
  await fitsScreen(page);
});

test('recipient lookup ignores stale results and picks only an available member by keyboard',async({page})=>{
  await page.setViewportSize({width:800,height:1024});
  const posts=await mockMessenger(page);
  let release;
  const old=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/forum?*view=messageMembers',async route=>{
    const q=new URL(route.request().url()).searchParams.get('q');
    if(q==='Jar')await old;
    const matches=q==='Jar'?[{member_id:'stale',author:'Old result'}]:[
      {member_id:'reader',author:'Self'}, {member_id:'blocked',author:'Blocked',banned:true},
      {member_id:'peer',author:'Shine <&>',member_group:'Moderator'}];
    await route.fulfill({json:{members:matches}});
  });
  await page.goto('/forums/#messages');
  await page.getByRole('button',{name:'Compose New'}).click();
  const dialog=page.getByRole('dialog'),to=dialog.getByRole('combobox',{name:'To'});
  const request=page.waitForRequest('**/api/forum?q=Jar&view=messageMembers');
  await to.fill('Jar');await request;
  await to.fill('Shi');
  await expect(dialog.getByRole('option')).toHaveCount(1);
  const response=page.waitForResponse('**/api/forum?q=Jar&view=messageMembers');
  release();await response;
  await expect(dialog.getByRole('option')).toContainText('Shine <&>');
  await expect(dialog.getByRole('option').locator('small')).toHaveText('MOD');
  await expect(dialog.getByRole('option').locator('.issue-avatar')).toBeVisible();
  await dialog.screenshot({path:test.info().outputPath('compose-results.png')});
  await to.press('ArrowDown');
  await expect(to).toHaveAttribute('aria-activedescendant','pm-match-0');
  await to.press('Enter');
  await dialog.getByRole('button',{name:'Remove Shine <&>'}).click();
  await expect(to).toBeFocused();
  await to.fill('Shi');
  await expect(dialog.getByRole('option')).toBeVisible();
  await to.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('option')).toHaveCount(0);
  await dialog.getByLabel('Subject').fill('No selected recipient');
  await dialog.getByRole('textbox',{name:'Message',exact:true}).fill('Not sent');
  await dialog.getByRole('button',{name:'Send',exact:true}).click();
  expect(posts).toHaveLength(0);
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await expect(dialog).toBeHidden();
});

test('private compose keeps attachments local until send and reuses uploaded IDs on retry',async({page})=>{
  const posts=await mockMessenger(page),uploads=[];
  const id='11111111-1111-4111-8111-111111111111';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  await page.route('**/api/forum/message-images**',route=>{
    const request=route.request();
    if(request.method()==='GET')return route.fulfill({body:png,contentType:'image/png'});
    uploads.push(request.headers());
    return route.fulfill({json:{id},status:201});
  });
  let retry=true;
  await page.route('**/api/forum?*',route=>{
    if(retry&&route.request().method()==='POST'){
      retry=false;
      return route.fulfill({status:400,json:{error:'Try sending again.'}});
    }
    return route.fallback();
  });
  await page.goto('/forums/#messages');
  await page.getByRole('button',{name:'Compose New'}).click();
  const dialog=page.getByRole('dialog'),send=dialog.getByRole('button',{name:'Send',exact:true});
  await dialog.getByRole('combobox',{name:'To'}).fill('Shi');
  await dialog.getByRole('option').click();
  await dialog.getByLabel('Subject').fill('Deck image');
  await dialog.getByRole('textbox',{name:'Message',exact:true}).fill('Check this out.');
  await dialog.locator('.pm-attach').evaluate((target,bytes)=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(bytes)],'sample.png',{type:'image/png'}));
    target.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}));
  },[...png]);
  await dialog.getByRole('button',{name:'Remove sample.png'}).click();
  const chooser=page.waitForEvent('filechooser');
  await dialog.getByRole('button',{name:'Insert image'}).click();
  await (await chooser).setFiles({name:'deck.png',mimeType:'image/png',buffer:png});
  await expect(dialog.getByRole('button',{name:'Remove deck.png'})).toBeVisible();
  expect(uploads).toHaveLength(0);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await dialog.screenshot({path:test.info().outputPath('compose-draft.png')});
  await send.click();
  await expect(dialog).toContainText('Try sending again.');
  await send.click();
  await expect(page.locator('.pm-message .pm-images img')).toHaveAttribute('src','/api/forum/message-images/'+id);
  expect(uploads).toEqual([expect.objectContaining({'content-type':'image/jpeg','x-forum-member':'reader'})]);
  expect(posts[0]).toEqual({action:'messageSend',member:'peer',expectedMemberId:'reader',subject:'Deck image',body:'Check this out.',attachments:[id]});
});

test('mobile options update notifications and folders, and require confirmation to delete',async({page})=>{
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages?member=peer');
  const dialog=page.getByRole('dialog');
  const options=page.getByRole('button',{name:'Options',exact:true});
  const action=name=>dialog.getByRole('button',{name,exact:true});
  const updates=()=>posts.filter(p=>p.action==='messageOptions');
  for(const [label,change] of [['Turn notifications off',{muted:true}],['Turn notifications on',{muted:false}],['New',{folder:'new'}],['Drafts',{folder:'drafts'}]]){
    await options.click();
    await expect(action(label)).toBeVisible();
    await expect(dialog).toHaveCSS('background-image',/repeating-linear-gradient/);
    await expect.poll(()=>dialog.evaluate(el=>innerHeight-el.getBoundingClientRect().bottom)).toBeLessThan(44);
    await fitsScreen(page);
    await action(label).click();
    await expect(dialog).toBeHidden();
    await expect.poll(()=>updates().at(-1)).toEqual({action:'messageOptions',member:'peer',expectedMemberId:'reader',...change});
  }
  await page.getByRole('link',{name:'Message List'}).click();
  const folder=folderButton(page);
  await expect(folder).toContainText('Drafts');
  const peer=page.locator('#forum-content a[href*="messages?member=peer"]');
  await expect(peer).toBeVisible();
  await chooseFolder(page,'New');
  await expect(peer).toBeHidden();
  await chooseFolder(page,'Drafts');
  await peer.click();
  await options.click();
  await action('Delete conversation').click();
  await action('Cancel').click();
  await expect(dialog).toBeHidden();
  expect(updates()).toHaveLength(4);
  await options.click();
  await action('Delete conversation').click();
  await action('Delete conversation').click();
  await expect(folder).toBeVisible();
  await expect(peer).toHaveCount(0);
  expect(updates().at(-1)).toEqual({action:'messageOptions',member:'peer',expectedMemberId:'reader',deleteThrough:17});
  await fitsScreen(page);
});

test('conversation subjects survive paging and messages scroll with the whole page',async({page})=>{
  await mockMessenger(page);
  const subject='League <questions> & answers';
  const member={member_id:'peer',author:'Shine'},me={member_id:'reader',author:'Reader'};
  const messages=Array.from({length:15},(_,i)=>({
    id:i+1,sender_id:'peer',body:'Message '+i,created_at:'2026-12-24T12:00:00Z',read_at:'2026-12-25T12:00:00Z'
  }));
  messages[0].subject='Earlier discussion';
  await page.route('**/api/forum?*view=messages',route=>{
    if(!new URL(route.request().url()).searchParams.has('member'))return route.fallback();
    return route.fulfill({json:{member,me,myMemberId:'reader',folder:'inbox',latestId:70,subject,messages}});
  });
  await page.goto('/forums/#messages?member=peer&before=16');
  await expect(page.locator('.pm-overview h2')).toHaveText(subject);
  await expect(page.locator('.pm-earlier-subject')).toHaveText('Earlier discussion');
  const thread=page.locator('#message-thread');
  await expect(thread).toHaveCSS('overflow-y','visible');
  await expect(thread).toHaveCSS('max-height','none');
  await expect(page.getByText('Latest messages')).toBeVisible();
  await expect(page.locator('.pm-overview')).toBeInViewport();
  await thread.locator('article').last().scrollIntoViewIfNeeded();
  await expect(page.locator('.pm-overview')).not.toBeInViewport();
  expect(await thread.evaluate(el=>el.scrollTop)).toBe(0);
  await fitsScreen(page);
});

test('a private draft survives new arrivals and is cleared when accounts change',async({page})=>{
  await page.setViewportSize({width:1280,height:900});
  await page.clock.install();
  await mockMessenger(page);
  await page.goto('/forums/#messages?member=peer');
  const input=page.getByRole('textbox',{name:'Reply to this conversation'});
  await input.fill('Unsent draft');
  await page.route('**/api/forum?*view=messages',async route=>{
    if(!new URL(route.request().url()).searchParams.has('member'))return route.fallback();
    const member={member_id:'peer',author:'Shine'};
    const me={member_id:'reader',author:'Reader'};
    await route.fulfill({json:{member,me,myMemberId:'reader',folder:'inbox',latestId:18,messages:[
      {id:18,sender_id:'peer',body:'New message',created_at:new Date().toISOString(),read_at:null}
    ]}});
  });
  await page.clock.fastForward(15100);
  await expect(page.locator('#message-thread')).toContainText('New message');
  await expect(input).toHaveValue('Unsent draft');
  await page.route('**/api/forum?*view=messages',route=>route.fulfill({status:401,json:{error:'Sign in to view messages.'}}));
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
  await page.evaluate(()=>{
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('#forum-error')).toHaveText('Sign in to view messages.');
  await expect(page.locator('#messenger')).toHaveCount(0);
});


test('private replies keep local images through a failed send, then clear them after success',async({page})=>{
  const posts=await mockMessenger(page),uploads=[],sends=[];
  const id='22222222-2222-4222-8222-222222222222';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const file={name:'photo.png',mimeType:'image/png',buffer:png};
  await page.route('**/api/forum/images**',()=>{throw new Error('Private uploads must never use a public image route');});
  await page.route('**/api/forum/message-images**',route=>{
    const req=route.request();
    if(req.method()==='GET')return route.fulfill({body:png,contentType:'image/png'});
    uploads.push(req.headers());
    return route.fulfill({json:{id},status:201});
  });
  await page.route('**/api/forum?*',route=>{
    const req=route.request();
    if(req.method()==='POST'&&req.postDataJSON().action==='messageSend'){
      sends.push(req.postDataJSON());
      if(sends.length===1)return route.fulfill({status:503,json:{error:'Try again.'}});
    }
    return route.fallback();
  });
  await page.setViewportSize({width:799,height:900});
  await page.goto('/forums/#messages?member=peer');
  const form=page.getByRole('form',{name:'Private reply'});
  const picker=form.getByLabel('Attach private images'),send=form.getByRole('button',{name:'Submit Reply'});
  await expect(form.getByRole('button',{name:'Bold'})).toBeVisible();
  await expect(form.locator('.forum-reply-avatar')).toBeVisible();
  await expect(form.locator('.forum-reply-avatar .issue-avatar')).toHaveCSS('width','45px');
  const editorBox=await form.locator('.pm-writing').boundingBox(),sendBox=await send.boundingBox();
  expect(editorBox.width).toBeGreaterThan(500);
  expect(sendBox.y).toBeGreaterThan(editorBox.y+editorBox.height);
  expect(sendBox.x+sendBox.width).toBeCloseTo(editorBox.x+editorBox.width,0);
  await expect(send).toBeDisabled();
  await picker.setInputFiles(Array(5).fill(file));
  await expect(form).toContainText('Attach up to four images.');
  await expect(form.locator('.pm-images button')).toHaveCount(0);
  const chooser=page.waitForEvent('filechooser');
  await form.getByRole('button',{name:'Insert image'}).click();
  await (await chooser).setFiles(file);
  await form.getByRole('button',{name:'Remove photo.png'}).click();
  await expect(send).toBeDisabled();
  await form.locator('.pm-attach').evaluate((target,bytes)=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(bytes)],'screenshot.png',{type:'image/png'}));
    target.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}));
  },[...png]);
  await expect(form.getByRole('button',{name:'Remove screenshot.png'})).toBeVisible();
  await expect(send).toHaveCSS('background-color',forumRed);
  expect(uploads).toHaveLength(0);
  await fitsScreen(page);
  await form.screenshot({path:test.info().outputPath('private-reply.png')});
  await page.setViewportSize({width:320,height:720});
  await expect(form.locator('.forum-reply-avatar')).toBeHidden();
  expect((await form.locator('.pm-writing').boundingBox()).width).toBeGreaterThan(230);
  await fitsScreen(page);
  await send.click();
  await expect(form).toContainText('Try again.');
  await expect(form.locator('.pm-images img')).toHaveCount(1);
  await send.click();
  await expect(page.locator('.pm-message .pm-images img')).toHaveAttribute('src','/api/forum/message-images/'+id);
  await expect(form.locator('.pm-images img')).toHaveCount(0);
  await expect(send).toBeDisabled();
  expect(uploads).toEqual([expect.objectContaining({'content-type':'image/jpeg','x-forum-member':'reader'})]);
  expect(sends).toHaveLength(2);
  expect(posts.findLast(p=>p.action==='messageSend')).toEqual({action:'messageSend',member:'peer',expectedMemberId:'reader',body:'',attachments:[id]});
  await form.locator('textarea').fill('Another reply');
  await send.click();
  await expect(page.locator('article').last()).toContainText('Another reply');
  expect(sends.at(-1).attachments).toEqual([]);
});

test('the inbox search and row pickers stay by the trigger and keep the selected fields',async({page})=>{
  await page.setViewportSize({width:800,height:1100});
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages');
  await expect(page.getByRole('progressbar',{name:'Messenger image storage'})).toHaveAttribute('value','40');
  const search=page.getByRole('searchbox');
  await search.fill('Shine');
  await page.getByRole('button',{name:'Search in',exact:true}).click();
  const menu=page.getByRole('dialog',{name:'Search in'});
  const field=name=>menu.getByRole('checkbox',{name,exact:true});
  for(const name of ['Messages','Title'])await expect(field(name)).toBeChecked();
  for(const name of ['Recipient name','Sender name'])await expect(field(name)).not.toBeChecked();
  await field('Sender name').check();
  await field('Messages').uncheck();
  await field('Title').uncheck();
  await expect(field('Sender name')).toBeDisabled();
  await page.keyboard.press('Escape');
  await search.press('Enter');
  await expect(page).toHaveURL(/scope=sender&q=Shine$/);
  await expect(search).toHaveValue('Shine');
  const picker=page.getByRole('button',{name:'Select conversations',exact:true});
  const row=page.getByRole('checkbox',{name:'Select conversation with Shine'});
  for(const name of ['All','None']){
    await picker.click();
    const dialog=page.getByRole('dialog',{name:'Select rows'});
    const box=await dialog.boundingBox(),anchor=await picker.boundingBox();
    expect(box.y).toBeCloseTo(anchor.y+anchor.height+5,0);
    await dialog.getByRole('button',{name,exact:true}).click();
    await expect(row).toBeChecked({checked:name==='All'});
  }
  expect(posts).toEqual([]);
});

test('Compose New uses the shared loader until the editor is ready, with required flags on the right',async({page})=>{
  let finish;
  const ready=new Promise(resolve=>{finish=resolve;});
  await mockMessenger(page);
  await page.route('**/forum/editor.js*',async route=>{await ready;await route.continue();});
  await page.setViewportSize({width:800,height:1100});
  await page.goto('/forums/#messages');
  await page.getByRole('button',{name:'Compose New'}).click();
  const dialog=page.locator('#pm-compose');
  const loader=dialog.locator('.page-loader');
  try{
    await expect(loader).toBeVisible();
    expect(await loader.evaluate(el=>getComputedStyle(el,'::before').animationName)).toContain('loader-spin');
    await expect(dialog.locator('.pm-required')).toHaveCount(3);
    for(const label of await dialog.locator('.pm-field > label').all()){
      const flag=label.locator('.pm-required');
      await expect(flag).toHaveText('Required');
      await expect(flag).toHaveCSS('text-transform','uppercase');
      const a=await label.boundingBox(), b=await flag.boundingBox();
      expect(a.x+a.width).toBeCloseTo(b.x+b.width,0);
    }
  }finally{finish();}
  await expect(dialog.locator('.pm-editor')).toBeVisible();
  await expect(loader).toHaveCount(0);
  await fitsScreen(page);
});

test('disabling messenger needs confirmation and can be reversed from the folder menu',async({page})=>{
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages');
  for(const action of ['Cancel','Disable','Enable']){
    await page.getByRole('button',{name:'Message folder'}).click();
    await page.locator('#pm-folders').getByRole('button',{name:/my messenger/}).click();
    const confirm=page.locator('#pm-availability');
    await expect(confirm.getByRole('button',{name:'Cancel'})).toBeFocused();
    await confirm.getByRole('button',{name:action,exact:true}).click();
    if(action==='Cancel')expect(posts).toEqual([]);
    else{
      await expect(confirm).toBeHidden();
      const compose=page.getByRole('button',{name:'Compose New'});
      if(action==='Disable')await expect(compose).toBeDisabled();
      else await expect(compose).toBeEnabled();
    }
  }
  expect(posts.map(p=>p.disabled)).toEqual([true,false]);
});

test('header alert counts use a compact badge and keep room for multiple digits',async({page})=>{
  const alerts={notifications:1,messages:12};
  await mockMessenger(page,alerts);
  await page.goto('/forums/#messages');
  const total=page.locator('#nav-toggle #mobile-alert-count');
  await expect(total).toHaveText('13');
  for(const width of [390,800,1280]){
    await page.setViewportSize({width,height:960});
    const badges=page.locator(width===1280?'.account-shortcuts .account-badge':'#community-nav-alerts .account-badge');
    await expect(badges).toHaveText(width===1280?['1','12']:['12','1']);
    for(const badge of [total,...await badges.all()]){
      await expect(badge).toHaveCSS('font-size','11px');
      await expect(badge).toHaveCSS('height','17px');
      await expect(badge).toHaveCSS('border-radius','3px');
      await expect(badge).toHaveCSS('font-variant-numeric','tabular-nums');
    }
  }
});

test('Compose New and conversation replies use the topic toolbar and render the same draft', async ({page})=>{
  await page.setViewportSize({width:800,height:1024});
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages');
  await page.getByRole('button',{name:'Compose New'}).click();
  const dialog=page.getByRole('dialog'),box=dialog.locator('.forum-visual');
  await dialog.getByRole('combobox',{name:'To'}).fill('Shi');
  await dialog.getByRole('option',{name:/Shine/}).click();
  await dialog.getByLabel('Subject').fill('Hello');
  const press=name=>dialog.getByRole('button',{name,exact:true}).click();
  await press('Insert');
  await press('Ordered List');
  await page.keyboard.type('One');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Two');
  await expect(box.locator('li')).toHaveText(['One','Two']);
  await expect(dialog.getByRole('button',{name:'Insert image'})).toBeVisible();
  await press('Send');
  await expect(page.locator('.pm-message ol li')).toHaveText(['One','Two']);
  expect(posts.findLast(p=>p.action==='messageSend').body).toBe('1. One\n2. Two');
  const reply=page.locator('#reply-form');
  await reply.locator('textarea').focus();
  await reply.getByRole('button',{name:'Text color'}).click();
  await reply.getByRole('button',{name:'Red',exact:true}).click();
  await page.keyboard.type('Hello');
  await expect(reply.locator('.forum-visual .pm-color-red')).toContainText('Hello');
  await expect(reply.locator('textarea')).toHaveValue('[color=red]Hello[/color]');
});
