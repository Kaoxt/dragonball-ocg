import {test, expect} from '@playwright/test';

test.use({viewport:{width:390,height:844}});
const forumRed='rgb(202, 16, 51)';

async function mockMessenger(page) {
  const me={member_id:'reader',author:'Reader',avatar_url:null};
  const member={member_id:'peer',author:'Shine',avatar_url:null};
  const created_at='2026-12-23T12:00:00Z';
  const messages=[{id:17,sender_id:'peer',body:'Play a match tonight?',created_at,read_at:null}];
  const options={folder:'inbox',muted:false};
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
      if(post.action==='messageFolder'){
        if(post.operation==='read')messages[0].read_at=created_at;
        else if(post.operation==='empty')messages.length=0;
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
    if(view==='alerts')return route.fulfill({json:{notifications:0,messages:0}});
    if(view==='messageMembers'){
      return route.fulfill({json:{members:[{...member,member_group:'Member'}]}});
    }
    expect(view).toBe('messages');
    const data={myMemberId:me.member_id,hasMore:false};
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

test('conversation actions share the row evenly and center each icon with its label',async({page})=>{
  await mockMessenger(page);
  await page.goto('/forums/#messages?member=peer');
  const actions=page.locator('.pm-tools .pm-action');
  await expect(actions).toHaveCount(2);
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [320,390,800,1280]){
    await page.setViewportSize({width,height:844});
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
    for(const action of [back,options]){
      expect(action.offset).toBeLessThan(1);
      expect(action.lines).toBe(1);
    }
    await fitsScreen(page);
  }
});

test('Inbox opens without a focus box and shows an underline for keyboard navigation',async({page})=>{
  await mockMessenger(page);
  await page.goto('/forums/#messages');
  const folder=page.getByRole('combobox',{name:'Message folder'});
  const heading=page.locator('.pm-folder h2');
  await folder.click();
  await expect(folder).toBeFocused();
  await expect(page.locator('.pm-folder')).toHaveCSS('outline-style','none');
  await expect(heading).toHaveCSS('text-decoration-line','none');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Compose New'}).press('Shift+Tab');
  await expect(folder).toBeFocused();
  await expect(heading).toHaveCSS('text-decoration-line','underline');
  await folder.selectOption('drafts');
  await expect(heading).toHaveText('Drafts');
});

test('unread conversations use solid forum red across the whole row until marked read',async({page})=>{
  await mockMessenger(page);
  await page.goto('/forums/#messages');
  const row=page.locator('.pm-row');
  for(const width of [390,800,1280]){
    await page.setViewportSize({width,height:900});
    await row.hover();
    await expect(row).toHaveCSS('background-color',forumRed);
    await expect(row).toHaveCSS('background-image','none');
    await expect(row).toHaveCSS('box-shadow','none');
    await expect(row).toHaveCSS('border-left-width','0px');
    for(const selector of ['strong','.pm-preview','.pm-activity','.pm-replies']){
      await expect(row.locator(selector)).toHaveCSS('color','rgb(255, 255, 255)');
    }
  }
  await page.getByRole('button',{name:'Message list options'}).click();
  await page.getByRole('button',{name:'Mark all read'}).click();
  await expect(row).not.toHaveCSS('background-color',forumRed);
  await expect(row.locator('.pm-activity b')).toHaveCount(0);
});

test('Inbox gear opens folder actions and requires confirmation before emptying',async({page})=>{
  const posts=await mockMessenger(page);
  await page.goto('/forums/#messages');
  const gear=page.getByRole('button',{name:'Message list options'});
  const menu=page.getByRole('dialog');
  const action=name=>menu.getByRole('button',{name,exact:true});
  const request={action:'messageFolder',folder:'inbox',expectedMemberId:'reader',count:1,through:17,snapshot:'test-folder'};
  await gear.click();
  await expect(menu).toHaveAccessibleName("With 'Inbox'");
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
  await gear.click();
  const menu=page.getByRole('dialog');
  await expect(menu.getByRole('button',{name:'Move to Drafts'})).toBeVisible();
  await expect(menu.getByRole('button',{name:'Empty'})).toHaveCount(0);
  await menu.getByRole('button',{name:'Clear selection'}).click();
  await expect(all).not.toBeChecked();
  await expect(row).not.toBeChecked();
  await page.getByRole('combobox',{name:'Message folder'}).selectOption('all');
  await expect(page.locator('.pm-folder h2')).toHaveText('All messages');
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
  await dialog.locator('[type=file]').setInputFiles({name:'deck.png',mimeType:'image/png',buffer:png});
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
  const folder=page.getByRole('combobox',{name:'Message folder'});
  await expect(folder).toHaveValue('drafts');
  const peer=page.locator('#forum-content a[href*="messages?member=peer"]');
  await expect(peer).toBeVisible();
  await folder.selectOption('new');
  await expect(peer).toBeHidden();
  await folder.selectOption('drafts');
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
  await page.route('**/api/forum?*view=messages',route=>route.fulfill({json:{
    member,me,myMemberId:'reader',folder:'inbox',latestId:70,subject,messages
  }}));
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
  await page.setViewportSize({width:800,height:900});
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
  await picker.setInputFiles(file);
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
