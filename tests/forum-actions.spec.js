import {test,expect} from '@playwright/test';

const category={id:1,name:'General Discussion',section_id:1};
const followingColors=['rgb(85, 91, 100)','none','rgb(255, 255, 255)'];
const actionColors=control=>control.evaluate(el=>{
  const style=getComputedStyle(el);
  return [style.backgroundColor,style.backgroundImage,style.color];
});
const topic={id:15,category_id:1,category_name:category.name,member_id:'player',author:'Player',
  title:'Card play & deck ideas',body:'Example body',created_at:'2026-12-30T12:00:00Z'};

async function forums(page,{path='#list?category=1',notifications=[],pinned=false,followerCount=0,followers,guest=false,replies=[]}={}){
  const unreadCount=()=>notifications.filter(n=>!n.readAt).length;
  const defaults={frequency:'weekly',publicly:false};
  const states={follow:{...defaults,follower_count:followerCount},categoryFollow:{...defaults,follower_count:followerCount}};
  const actions=[];
  const user={id:'member',username:'reader',displayName:'Reader',memberId:'reader-profile',cardView:'v3'};
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user:guest?null:user}}));
  await page.route('**/api/forum**',route=>{
    const request=route.request();
    const query=new URL(request.url()).searchParams;
    if(request.method()==='POST'){
      const data=request.postDataJSON();
      actions.push(data);
      if(data.action==='topic')return route.fulfill({status:201,json:{id:topic.id}});
      if(data.action==='notificationsRead'&&data.all===true){
        for(const notice of notifications)notice.readAt ||= new Date().toISOString();
        return route.fulfill({json:{unreadCount:unreadCount()}});
      }
      if(data.action==='followPreferences'){
        Object.assign(defaults,{frequency:data.frequency,publicly:data.publicly});
        return route.fulfill({json:defaults});
      }
      if(!states[data.action])return route.fulfill({status:400,json:{error:'Unexpected request'}});
      if(data.frequency==='daily')return route.fulfill({status:403,json:{error:'Unable to save this choice.'}});
      const state=states[data.action];
      Object.assign(state,data.following?{frequency:data.frequency,publicly:data.publicly}:defaults,
        {following:data.following,follower_count:followerCount+Number(data.following),
          publicFollowers:data.following&&data.publicly?[{author:'Reader',memberId:'reader-profile'}]:[]});
      return route.fulfill({json:state});
    }
    if(query.get('view')==='alerts')return route.fulfill({json:{notifications:unreadCount(),messages:0}});
    if(query.get('view')==='followers'){
      const categoryScope=query.get('scope')==='category',page=Number(query.get('page'));
      expect(query.get('scope')).toBe(categoryScope?'category':'topic');
      expect(query.get('id')).toBe(String(categoryScope?category.id:topic.id));
      const all=[...(followers||[]),...((categoryScope?states.categoryFollow:states.follow).publicFollowers||[])];
      return route.fulfill({json:{publicFollowers:all.slice((page-1)*20,page*20),page,total:all.length,totalPages:Math.ceil(all.length/20)}});
    }
    if(query.get('view')==='followPreferences')return route.fulfill({json:defaults});
    if(query.get('view')==='notifications')return route.fulfill({json:{notifications,unreadCount:unreadCount(),hasMore:false}});
    return route.fulfill({json:{
      sections:[{id:1,name:'Community'}],categories:[category],topics:[{...topic,pinned}],replies,
      topic:{...topic,pinned,...states.follow},nextUnreadTopicId:17,categoryFollow:states.categoryFollow,
      authenticated:!guest,postingOpen:true,canPost:!guest,replyAuthor:topic
    }});
  });
  await page.goto('/forums/'+path);
  return actions;
}

for(const width of [390,1280])test(`new topic title uses the site red focus ring at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});
  await forums(page);
  await expect(page.locator('#new-topic')).toHaveCSS('height','44px');
  await page.getByRole('button',{name:'Start new topic'}).click();
  expect(await page.locator('#cancel-topic').evaluate(el=>getComputedStyle(el,'::before').color)).toBe('rgb(255, 255, 255)');
  const title=page.getByRole('textbox',{name:'Title',exact:true});
  await expect(title).toBeFocused();
  await title.press('Tab');
  await expect(title).not.toBeFocused();
  await title.click();
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS('outline-color','rgb(202, 16, 51)');
  await expect(title).toHaveCSS('outline-style','solid');
  await expect(title).toHaveCSS('outline-width','2px');
  await expect(title).toHaveCSS('outline-offset','-2px');
  await expect(title).toHaveCSS('border-top-color','rgb(202, 16, 51)');
  await expect(title).toHaveCSS('box-shadow','none');
  const editor=page.locator('#new-topic-form .forum-composer');
  await editor.locator('textarea').focus();
  await expect(editor).toHaveCSS('border-top-color','rgb(202, 16, 51)');
  await expect(editor).toHaveCSS('outline-offset','-2px');
  await expect(editor.locator('textarea')).toHaveCSS('outline-style','none');
});

test('Admin News Topic opens the forum editor and returns home only after a successful post',async({page})=>{
  const news={...category,id:4,name:'News',read_only:1};
  const user={id:'member',memberId:'reader-profile',username:'reader',displayName:'Administrator',isAdmin:true,cardView:'v3'};
  const posts=[],articles=[];
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
  await page.route('**/api/forum**',route=>{
    const request=route.request();
    const view=new URL(request.url()).searchParams.get('view');
    if(request.method()==='POST'){
      const data=request.postDataJSON();
      posts.push(data);
      if(posts.length===1)return route.fulfill({status:400,json:{error:'Please check your article.'}});
      articles.push({...topic,category_id:4,title:data.title,body:data.body,news_category:data.newsCategory,reply_count:0});
      return route.fulfill({status:201,json:{id:topic.id}});
    }
    if(view==='alerts')return route.fulfill({json:{notifications:0,messages:0}});
    if(view==='news')return route.fulfill({json:{articles}});
    return route.fulfill({json:{sections:[{id:1,name:'Community'}],categories:[news],topics:[],
      isAdmin:true,authenticated:true,canPost:true,postingOpen:true,announcementsCategoryId:4}});
  });
  await page.goto('/admin/');
  await page.getByRole('link',{name:'News Topic',exact:true}).click();
  const form=page.locator('#new-topic-form');
  await expect(form.getByRole('heading')).toHaveText('New discussion');
  await expect(form.locator('[name=categoryId]')).toHaveValue('4');
  await expect(form.locator('[name=newsCategory]')).toHaveValue('site-updates');
  const title=form.getByRole('textbox',{name:'Title',exact:true});
  await title.fill('A new site update');
  await form.getByRole('textbox',{name:'Message',exact:true}).fill('Here is the announcement.');
  const submit=form.getByRole('button',{name:'Submit Topic'});
  await submit.click();
  await expect(form).toContainText('Please check your article.');
  await expect(title).toHaveValue('A new site update');
  await submit.click();
  await expect(page).toHaveURL('/');
  expect(posts[1]).toMatchObject({action:'topic',categoryId:'4',newsCategory:'site-updates',title:'A new site update'});
  const first=page.locator('#news-home .latest-track a.latest-story').first();
  await expect(first).toContainText('A new site update');
  await expect(first).toHaveAttribute('href','/news/15');
});

test('the Admin News Topic link cannot open a news editor for a regular member',async({page})=>{
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{id:'member',displayName:'Reader'}}}));
  await page.route('**/api/forum**',route=>route.fulfill({json:{
    isAdmin:false,authenticated:true,canPost:true,postingOpen:true,announcementsCategoryId:4,
    sections:[{id:1,name:'Community'}],categories:[{...category,id:4,name:'News',read_only:1}],topics:[]
  }}));
  await page.goto('/forums/#list?category=4&new=admin-news');
  await expect(page.locator('.forum-list-heading h2')).toHaveText('News');
  await expect(page.locator('#new-topic')).toBeHidden();
  await expect(page.locator('#new-topic-form')).toHaveCount(0);
});

test('pinned topics show a solid red badge immediately after the list title',async({page})=>{
  await forums(page,{pinned:true});
  const row=page.locator('.forum-topic-row h3');
  const pin=row.getByRole('img',{name:'Pinned'});
  await expect(pin).toHaveCSS('background-color','rgb(202, 16, 51)');
  await expect(pin).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(pin.locator('path')).toHaveAttribute('fill','currentColor');
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [390,800,1280]){
    await page.setViewportSize({width,height:960});
    const [title,flag]=await Promise.all([row.locator('a').first().boundingBox(),pin.boundingBox()]);
    expect(flag.x-title.x-title.width).toBeGreaterThan(0);
    expect(flag.x-title.x-title.width).toBeLessThan(12);
    expect(Math.abs((flag.y+flag.height/2)-(title.y+title.height/2))).toBeLessThan(3);
  }
});

test('desktop topics align the pin with the title and keep both action groups on the right',async({page})=>{
  await forums(page,{path:'#topic/15',pinned:true});
  const header=page.locator('.forum-topic-heading');
  const pin=header.getByRole('img',{name:'Pinned'});
  await expect(pin).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [800,1280]){
    await page.setViewportSize({width,height:1000});
    await expect(header).toHaveCSS('background-image',/repeating-linear-gradient/);
    await expect(header.locator('.forum-topic-details')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    for(const control of [page.locator('.forum-create-link'),page.locator('#jump-to-reply')]){
      await expect(control).toHaveCSS('font-family',/Barlow Condensed/);
      await expect(control).toHaveCSS('text-transform','uppercase');
    }
    await expect(page.locator('#reply-form')).toHaveCSS('background-image',/repeating-linear-gradient/);
    const [title,flag,share,follow,author,start,reply]=await Promise.all([
      header.locator('h2'),pin,header.locator('[data-share]'),header.locator('#follow-topic'),
      header.locator('.forum-topic-details'),page.locator('.forum-create-link'),page.locator('#jump-to-reply')
    ].map(el=>el.boundingBox()));
    const middle=box=>box.y+box.height/2;
    expect(flag.x-title.x-title.width).toBeGreaterThan(0);
    expect(flag.x-title.x-title.width).toBeLessThan(18);
    expect(Math.abs(middle(flag)-middle(title))).toBeLessThan(3);
    expect(share.x).toBeGreaterThan(flag.x+flag.width);
    expect(follow.x).toBeGreaterThan(share.x+share.width);
    expect(Math.abs(middle(share)-middle(title))).toBeLessThan(3);
    expect(Math.abs(middle(follow)-middle(title))).toBeLessThan(3);
    expect(start.y).toBeGreaterThan(author.y+author.height);
    expect(start.x+start.width/2).toBeGreaterThan(width/2);
    expect(reply.x-start.x-start.width).toBeCloseTo(2,2);
    expect(start.height).toBeCloseTo(44,2);
    expect(reply.height).toBeCloseTo(44,2);
    expect(Math.abs(middle(reply)-middle(start))).toBeLessThan(2);
    expect(Math.abs(reply.x+reply.width-author.x-author.width)).toBeLessThan(5);
  }
});

test('topic and reply dates align with the post text while the menu stays on the right',async({page})=>{
  const reply={...topic,id:16,author:'Player with a longer display name',body:'A reply'};
  await forums(page,{path:'#topic/15',replies:[reply]});
  const posts=page.locator('.forum-post');
  await expect(posts).toHaveCount(2);
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [701,800,1280]){
    await page.setViewportSize({width,height:1000});
    for(const post of await posts.all()){
      const [name,date,body,menu,bar]=await Promise.all([
        '.forum-post-bar-author','.forum-post-date','.forum-post-main>.forum-rich',
        '.forum-post-actions summary','.forum-post-bar'
      ].map(selector=>post.locator(selector).boundingBox()));
      expect(date.x).toBeCloseTo(body.x,1);
      expect(name.x+name.width).toBeLessThan(date.x);
      expect(bar.x+bar.width-menu.x-menu.width).toBeLessThan(24);
    }
  }
  const last=posts.last();
  await last.locator('.forum-post-actions summary').click();
  await expect(last.locator('[data-share="reply"]')).toBeVisible();
});

test.describe('compact forum controls',()=>{
  test.use({hasTouch:true});
  test('Share and Follow appear once in the topic header and match the category controls',async({page})=>{
    await page.setViewportSize({width:800,height:1100});
    await forums(page,{path:'#topic/15',followerCount:5,pinned:true});
    const top=page.locator('.forum-topic-shortcuts');
    await expect(page.locator('.forum-share-control')).toHaveCount(1);
    await expect(page.locator('.forum-follow-group')).toHaveCount(1);
    await expect(page.locator('.forum-topic-footer button')).toHaveCount(0);
    await expect(top).toBeVisible();
    await page.evaluate(()=>document.fonts.ready);
    async function checkControl(button){
      await expect(button).toHaveCSS('background-color','rgb(32, 41, 48)');
      await expect(button).toHaveCSS('border-top-width','0px');
      await expect(button).toHaveCSS('box-shadow','none');
      await expect(button).toHaveCSS('border-top-left-radius','7px');
      await expect(button).toHaveCSS('font-size','12px');
      await expect(button).toHaveCSS('height','32px');
      await expect(button.locator('svg')).toHaveCSS('width','12px');
    }
    async function checkFollow(group){
      const button=group.locator('.forum-follow-control');
      await checkControl(button);
      const count=group.locator('.forum-follow-count');
      await expect(count).toHaveText('5');
      expect(await count.evaluate(el=>getComputedStyle(el,'::after').width)).toBe('1px');
      await expect(count).toHaveCSS('background-color','rgb(32, 41, 48)');
      const label=button.locator('[data-follow-label]');
      expect(await label.evaluate(el=>getComputedStyle(el,'::after').borderTopWidth)).toBe('4px');
      expect((await count.boundingBox()).x).toBeGreaterThan((await label.boundingBox()).x);
      expect(Math.abs((await group.boundingBox()).width-128)).toBeLessThan(6);
    }
    const share=top.locator('.forum-share-control'),follow=top.locator('.forum-follow-group');
    await checkControl(share);
    await checkFollow(follow);
    await expect(share.locator('circle')).toHaveCount(3);
    await expect(share.locator('circle').first()).toHaveCSS('fill','rgb(185, 195, 205)');
    const a=await share.boundingBox(),b=await follow.boundingBox();
    expect(Math.abs(a.width-82)).toBeLessThan(3);
    expect(b.x-a.x-a.width).toBeCloseTo(7,0);
    await page.locator('.forum-topic-heading').screenshot({path:test.info().outputPath('compact-topic.png')});
    await top.locator('.forum-share-control').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#follow-topic')).toBeFocused();
    await expect(page.locator('#follow-topic')).toHaveCSS('outline-style','solid');
    for(const width of [320,390]){
      await page.setViewportSize({width,height:844});
      await expect(page.locator('.topic-header-wrap')).toHaveCSS('background-image',/repeating-linear-gradient/);
      await expect(page.locator('.forum-topic-details')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      const [share,follow]=await top.locator('.forum-share-control,.forum-follow-group').evaluateAll(buttons=>buttons.map(button=>button.getBoundingClientRect()));
      expect(share.y).toBeCloseTo(follow.y,0);
      expect(follow.right).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({width:800,height:1100});
    await page.goto('/forums/#list?category=1');
    await checkFollow(page.locator('.forum-list-title-row .forum-follow-group'));
  });
});

test('forum category titles and descriptions share a striped panel beside Follow',async({page})=>{
  await forums(page);
  const trail=page.locator('.forum-navigation-row');
  const panel=page.locator('.forum-category-heading .forum-list-title-row');
  await expect(panel).toHaveCSS('background-image',/repeating-linear-gradient/);
  await expect(panel.locator('h2')).toHaveText(category.name);
  await expect(panel.locator('p')).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [320,390,700,701,800,1280]){
    await page.setViewportSize({width,height:900});
    await expect(trail).toHaveCSS('background-image','none');
    await expect(trail).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(trail).toHaveCSS('border-bottom-width','0px');
    const bounds=await panel.boundingBox(),copy=await panel.locator('.forum-category-copy').boundingBox();
    const follow=await panel.locator('.forum-follow-group').boundingBox();
    expect(Math.abs(copy.y+copy.height/2-follow.y-follow.height/2)).toBeLessThan(1);
    expect(copy.x+copy.width).toBeLessThan(follow.x);
    expect(follow.x+follow.width).toBeLessThan(bounds.x+bounds.width);
    expect((await page.locator('#new-topic').boundingBox()).y).toBeGreaterThan(bounds.y+bounds.height);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('Share opens beside the desktop shortcut with a copyable URL and social links',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'share',{value:undefined});
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>{window.copiedLink=url;}}});
  });
  const actions=await forums(page);
  await page.getByRole('link',{name:topic.title}).click();
  const opener=page.locator('.forum-topic-shortcuts [data-share]');
  await opener.click();
  const sheet=page.getByRole('dialog',{name:'Share'}),url=new URL('/forums/topic/15',page.url()).href;
  await expect(sheet.getByLabel('Share link')).toHaveValue(url);
  await expect(sheet.locator('.share-handle')).toBeHidden();
  const panel=sheet.locator('.share-panel');
  await expect(panel).toHaveCSS('border-top-color','rgb(71, 76, 84)');
  await expect(panel).toHaveCSS('border-top-width','1px');
  await expect(panel).toHaveCSS('border-top-left-radius','0px');
  await expect(sheet.locator('.share-copy')).toHaveCSS('margin-inline-end','0px');
  const popup=await sheet.boundingBox(),trigger=await opener.boundingBox();
  const viewport=page.viewportSize().width;
  expect(popup.x).toBeCloseTo(Math.min(trigger.x,viewport-popup.width-10),0);
  expect(popup.y+popup.height<=trigger.y || popup.y>=trigger.y+trigger.height).toBe(true);
  await sheet.getByRole('button',{name:'Copy link'}).click();
  expect(await page.evaluate(()=>window.copiedLink)).toBe(url);
  await expect(sheet.locator('.share-channels a')).toHaveCount(5);
  await expect(sheet.getByRole('link',{name:'Share on Reddit'})).toHaveAttribute('href',/title=Card%20play%20%26%20deck%20ideas/);
  await sheet.getByText('More sharing options…').click();
  await expect(sheet.getByText('WhatsApp')).toBeVisible();
  expect(actions).toEqual([]);
  await sheet.press('Escape');
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(sheet).toBeVisible();
  await page.mouse.click(3,3);
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
});

test('Follow shows red choices and centers its action and settings link on one line',async({page})=>{
  await forums(page,{path:'#topic/15'});
  await page.locator('#follow-topic').click();
  const dialog=page.getByRole('dialog',{name:'Follow '+topic.title});
  await expect(dialog.locator('h2')).toHaveCSS('border-left-width','0px');
  await expect(dialog.locator('h2')).toHaveCSS('padding-inline-start','0px');
  const radio=dialog.getByLabel('One notification per week'),check=dialog.getByLabel('Let others see');
  await expect(radio).toBeChecked();
  await check.focus();
  await check.press('Space');
  for(const input of [radio,check]){
    await expect(input).toBeChecked();
    await expect(input).toHaveCSS('background-color','rgb(202, 16, 51)');
    await expect(input).toHaveCSS('appearance','none');
  }
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [320,390,800,1280]){
    await page.setViewportSize({width,height:900});
    const follow=await dialog.getByRole('button',{name:'Follow',exact:true}).boundingBox();
    const settings=await dialog.getByRole('link',{name:'Notification Settings'}).boundingBox();
    expect(follow.x+follow.width).toBeLessThan(settings.x);
    expect(Math.abs(follow.y+follow.height/2-settings.y-settings.height/2)).toBeLessThan(2);
    expect(Math.abs((follow.x+settings.x+settings.width)/2-width/2)).toBeLessThan(2);
  }
});

test('topic followers can update frequency, show their name and unfollow',async({page})=>{
  const actions=await forums(page);
  await page.getByRole('link',{name:topic.title}).click();
  const button=page.locator('#follow-topic');
  const shareColors=await actionColors(page.locator('.forum-share-control').first());
  expect(await actionColors(button)).toEqual(shareColors);
  await button.click();
  const dialog=page.getByRole('dialog',{name:'Follow '+topic.title});
  await expect(dialog.getByLabel('One notification per week')).toBeChecked();
  await dialog.getByLabel('Let others see').check();
  await dialog.getByRole('button',{name:'Follow',exact:true}).click();
  await expect(button).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#reply-follow')).toBeChecked();
  expect(actions[0]).toEqual({action:'follow',id:15,following:true,frequency:'weekly',publicly:true});
  const list=page.getByRole('dialog',{name:'Who follows this'});
  expect(await actionColors(button)).toEqual(followingColors);
  await expect(button.locator('svg')).toHaveCSS('fill',followingColors[2]);
  await button.click();
  await expect(list.getByRole('link',{name:'Reader'})).toHaveAttribute('href','/forums/#member/reader-profile');
  await list.getByRole('button',{name:'Follow settings'}).click();
  await dialog.getByLabel('One notification per day').check();
  await dialog.getByText('Save changes').click();
  await expect(dialog.getByRole('alert')).toHaveText('Unable to save this choice.');
  await dialog.getByLabel('No notifications').check();
  await dialog.getByText('Save changes').click();
  await expect(dialog).toHaveCount(0);
  await button.click();
  await list.getByRole('button',{name:'Follow settings'}).click();
  await expect(dialog.getByLabel('No notifications')).toBeChecked();
  await dialog.getByRole('button',{name:'Unfollow'}).click();
  await expect(button).toHaveAttribute('aria-pressed','false');
  expect(await actionColors(button)).toEqual(shareColors);
  await expect(page.locator('#reply-follow')).not.toBeChecked();
  expect(actions.at(-1)).toEqual({action:'follow',id:15,following:false});
  await button.click();
  await expect(dialog.getByLabel('One notification per week')).toBeChecked();
  await expect(dialog.getByLabel('Let others see')).not.toBeChecked();
});

test('the follower count opens the public list for guests with dates, pages and no follow writes',async({page})=>{
  await page.setViewportSize({width:800,height:1100});
  const followers=Array.from({length:21},(_,i)=>({memberId:'public-'+i,author:'Player '+(i+1),
    followed_at:i===0?new Date(Date.now()-65000).toISOString():i===1?'2016-12-17T12:00:00Z':null}));
  followers[2].author='<b>Plain text</b>';
  const writes=await forums(page,{path:'#topic/15',guest:true,followerCount:25,followers});
  const count=page.locator('.forum-topic-shortcuts .forum-follow-count');
  await count.press('Enter');
  const list=page.getByRole('dialog',{name:'Who follows this'});
  await expect(list.locator('li')).toHaveCount(20);
  await expect(list.locator('time').first()).toHaveText('1 minute ago');
  await expect(list.locator('time').nth(1)).toHaveText('December 17, 2016');
  await expect(list.locator('time')).toHaveCount(2);
  await expect(list.locator('li a > span:last-child').nth(2)).toHaveText('<b>Plain text</b>');
  await expect(list.locator('li b')).toHaveCount(0);
  await expect(list.locator('.issue-avatar').first()).toHaveCSS('width','30px');
  await expect(list.getByRole('button',{name:'Unfollow'})).toHaveCount(0);
  await list.getByRole('button',{name:'Next'}).click();
  await expect(list.locator('li')).toHaveCount(1);
  await expect(list.getByRole('link',{name:'Player 21'})).toHaveAttribute('href','/forums/#member/public-20');
  await list.getByRole('button',{name:'Previous'}).click();
  await expect(list.locator('li')).toHaveCount(20);
  await list.getByRole('button',{name:'Close follower list'}).click();
  await expect(count).toBeFocused();
  expect(writes).toEqual([]);
});

test('Following shows the public list before settings and restores focus to the active button',async({page})=>{
  await page.setViewportSize({width:800,height:1100});
  const year=new Date().getFullYear();
  const followers=['Rei','Shine','Morgan','Atlas'].map((author,i)=>({author,memberId:'user-'+i,
    followed_at:i===0?new Date(Date.now()-65000).toISOString():`${year}-01-01T12:00:00Z`}));
  await forums(page,{path:'#topic/15',followers,followerCount:4});
  const button=page.locator('#follow-topic');
  await button.click();
  await page.getByRole('dialog').getByLabel('Let others see').check();
  await page.getByRole('dialog').getByRole('button',{name:'Follow',exact:true}).click();
  await expect(button).toHaveText('Following');
  const group=page.locator('.forum-topic-shortcuts .forum-follow-group');
  await expect(group.locator('.forum-follow-count')).toHaveText('5');
  expect(Math.abs((await group.boundingBox()).width-145)).toBeLessThan(7);
  await page.locator('.forum-topic-heading').screenshot({path:test.info().outputPath('following-topic.png')});
  await button.click();
  const list=page.getByRole('dialog',{name:'Who follows this'});
  await expect(list.locator('li')).toHaveCount(5);
  await expect(list).toHaveCSS('width','760px');
  await page.screenshot({path:test.info().outputPath('who-follows.png')});
  await page.setViewportSize({width:320,height:750});
  expect(await list.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
});

test('mobile forum follow and global notification settings stay distinct',async({page})=>{
  await page.setViewportSize({width:360,height:740});
  const actions=await forums(page);
  const button=page.locator('#follow-category');
  await expect(button).toHaveCSS('background-color','rgb(32, 41, 48)');
  await button.click();
  const dialog=page.getByRole('dialog',{name:'Follow General Discussion'});
  await dialog.getByLabel('A notification for each new topic').check();
  await dialog.getByText('Follow',{exact:true}).click();
  await expect(button).toHaveAttribute('aria-pressed','true');
  expect(await actionColors(button)).toEqual(followingColors);
  expect(await actionColors(page.locator('.forum-follow-count'))).toEqual(followingColors);
  expect(actions[0]).toEqual({action:'categoryFollow',id:1,following:true,frequency:'immediate',publicly:false});
  await button.click();
  const list=page.getByRole('dialog',{name:'Who follows this'});
  await expect(list).toContainText('No public followers yet.');
  await expect(list.getByRole('link',{name:'Reader'})).toHaveCount(0);
  await list.getByRole('button',{name:'Follow settings'}).click();
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await dialog.getByRole('link',{name:'Notification Settings'}).click();
  await expect(page).toHaveURL(/\/account\/#notifications$/);
  const settings=page.locator('#follow-preferences');
  await expect(settings.getByLabel('Send me')).toHaveValue('weekly');
  await settings.getByLabel('Send me').selectOption('none');
  await settings.getByLabel('Show my name').check();
  await settings.getByRole('button',{name:'Save settings'}).click();
  await expect(settings.getByRole('status')).toHaveText('Settings saved.');
  expect(actions.at(-1)).toEqual({action:'followPreferences',frequency:'none',publicly:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('mobile notifications show member avatars, save follow defaults and clear unread alerts',async({page})=>{
  await page.setViewportSize({width:360,height:740});
  const actor={author:topic.author,member_id:topic.member_id,avatar_url:'/assets/news/navigation-logo-456.webp'};
  const notice={id:12,actor,reason:'quote',topicTitle:topic.title,url:'/forums/topic/15',createdAt:topic.created_at,readAt:null};
  const actions=await forums(page,{path:'#notifications',notifications:[notice]});
  const inbox=page.locator('#forum-content');
  const title=inbox.getByRole('heading',{level:1,name:'Notifications',exact:true});
  const badge=page.locator('#community-nav-alerts a[href$="#notifications"] .account-badge');
  await expect(title).toBeVisible();
  await expect(title).toHaveCSS('font-family',/^system-ui\b/i);
  await expect(inbox.locator('img[src="'+actor.avatar_url+'"]')).toBeVisible();
  await expect(inbox.locator('[data-notification="12"]')).toHaveText('Player quoted you in '+topic.title);
  await expect(badge).toHaveText('1');
  const settings=inbox.getByRole('link',{name:'Settings',exact:true});
  await expect(settings).toHaveAttribute('href',/#notifications\?options=1$/);
  await settings.click();
  await expect(inbox.getByRole('heading',{name:'Notification Types Available'})).toBeVisible();
  await inbox.locator('summary').filter({hasText:'Followed Content'}).click();
  const frequency=inbox.locator('select[name=frequency]'),publicly=inbox.locator('input[name=publicly]');
  await expect(frequency).toHaveValue('weekly');
  await expect(publicly).not.toBeChecked();
  await frequency.selectOption('daily');
  await publicly.check();
  await inbox.getByRole('button',{name:'Save settings'}).click();
  await expect.poll(()=>actions.at(-1)).toEqual({action:'followPreferences',frequency:'daily',publicly:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await inbox.locator('nav[aria-label="Breadcrumb"]').getByRole('link',{name:'Notifications',exact:true}).click();
  await expect(title).toBeVisible();
  await expect(badge).toHaveText('1');
  await inbox.getByRole('button',{name:'Mark all as read'}).click();
  await expect(badge).toHaveCount(0);
  expect(actions.at(-1)).toEqual({action:'notificationsRead',all:true});
  await expect(inbox.locator('[data-notification="12"]')).toBeVisible();
});

test('notification delivery is private and browser alerts need an explicit opt-in',async({page})=>{
  await page.addInitScript(()=>{
    window.calls=[];
    window.Notification=class {
      static permission='default';
      static async requestPermission(){calls.push('prompt');return this.permission='granted';}
    };
    window.ServiceWorkerRegistration=class {
      active=true;
      scope=location.origin+'/account/alerts/';
      showNotification(title,options){calls.push(options.data);}
    };
    const worker=new ServiceWorkerRegistration();
    Object.defineProperty(navigator,'serviceWorker',{value:{
      register:async(path,options)=>{calls.push([path,options.scope]);return worker;},
      getRegistration:async()=>worker
    }});
  });
  await forums(page,{path:'#notifications?options=1'});
  const alerts=page.locator('[data-browser-alerts]');
  await expect(alerts).toBeVisible();
  const calls=()=>page.evaluate(()=>window.calls);
  expect(await calls()).toEqual([]);
  await alerts.click();
  await expect(alerts).toHaveText('Turn off browser notifications');
  expect(await calls()).toEqual(['prompt',['/account/notifications-worker.js','/account/alerts/']]);
  await alerts.click();
  await expect(alerts).toHaveText('Enable browser notifications');
  await page.reload();
  await expect(alerts).toHaveText('Enable browser notifications');
  expect(await calls()).toEqual([]);
});

test('a private notification link offers sign-in without exposing any settings',async({page})=>{
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
  await page.route('**/api/forum**',route=>route.fulfill({status:401,json:{error:'Sign in'}}));
  await page.goto('/forums/#notifications?options=1');
  const center=page.locator('#notification-center');
  await expect(center.getByRole('link',{name:'Log in to view notifications'})).toHaveAttribute('href','/account/');
  await expect(center.locator('form')).toHaveCount(0);
  await expect(center.locator('h1')).toHaveCSS('text-transform','none');
});

test('forum staff badges use uppercase Barlow Condensed and fit the post layout at every size',async({page})=>{
  const post={...topic,member_group:'Administrator'};
  const moderator={...topic,id:16,member_id:'staff',author:'Moderator name',member_group:'Moderator'};
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user:null}}));
  await page.route('**/api/forum**',route=>route.fulfill({json:{categories:[category],topic:post,replies:[moderator]}}));
  await page.goto('/forums/#topic/15');
  const badges=page.locator('.forum-post-author .forum-role-badge');
  await expect(badges).toHaveText(['ADMINISTRATOR','MODERATOR'],{useInnerText:true});
  expect(await page.evaluate(async()=>(await document.fonts.load('600 18px "Barlow Condensed"')).length)).toBeGreaterThan(0);
  for(const [width,size] of [[320,13.536],[390,16.2],[701,18],[800,18],[1280,18]]){
    await page.setViewportSize({width,height:880});
    const [admin,mod]=await badges.evaluateAll(nodes=>nodes.map(node=>{
      const {fontFamily,fontWeight,fontSize,color,letterSpacing,textShadow,webkitTextStroke,paintOrder,textRendering,fontKerning}=getComputedStyle(node);
      return {fontFamily,fontWeight,fontSize,color,letterSpacing,textShadow,webkitTextStroke,paintOrder,textRendering,fontKerning};
    }));
    expect(admin).toEqual(mod);
    expect(admin.fontFamily).toMatch(/Barlow Condensed/);
    expect(admin.fontWeight).toBe('600');
    expect(parseFloat(admin.fontSize)).toBeCloseTo(size,1);
    expect(parseFloat(admin.letterSpacing)).toBeCloseTo(.42,2);
    for(const badge of await badges.all()){
      const rect=await badge.boundingBox();
      const author=await badge.locator('..').boundingBox();
      if(width>700){
        expect(rect.x).toBeGreaterThan(author.x);
        expect(rect.x+rect.width).toBeLessThan(author.x+author.width);
      }
    }
    expect(admin.textRendering.toLowerCase()).toBe('geometricprecision');
    expect(admin.fontKerning).toBe('normal');
    expect(admin.textShadow).not.toBe('none');
    expect(admin.webkitTextStroke).toContain('1px');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

test('mobile forum avatars show a white profile icon, with uploaded photos taking precedence',async({page},testInfo)=>{
  await page.setViewportSize({width:390,height:844});
  await forums(page);
  const listImage=page.locator('.forum-topic-avatar img').first();
  await expect(listImage).toBeVisible();
  const source=await listImage.getAttribute('src');
  expect(decodeURIComponent(source)).toContain('<g fill="white"><circle');
  expect(decodeURIComponent(source)).not.toContain('<text');
  await listImage.evaluate(img=>img.decode());
  await page.getByRole('link',{name:topic.title}).click();
  const profile=page.locator('.forum-post-author .issue-avatar img').first();
  await expect(profile).toHaveAttribute('src',source);
  await profile.evaluate(img=>img.decode());
  await page.screenshot({path:testInfo.outputPath('profile-icon.png')});
  const url='/assets/news/navigation-logo-456.webp';
  const fallback=await page.evaluate(url=>{
    const group=document.createElement('div');
    group.innerHTML=window.DragonIssueMedia.avatar('marklcfc',url);
    return group.querySelector('img').getAttribute('src');
  },url);
  expect(fallback).toBe(url);
});

for(const [width,admin] of [[390,false],[1280,true]])test('staff can edit a linked deck topic and keep the live card list at '+width+'px',async({page},testInfo)=>{
  await page.setViewportSize({width,height:900});
  const deck={title:'Buu',share_id:'owner-deck',style:'Black',format:'Focused Z',card_count:2,
    cards:[{qty:2,name:'Black Combat Defense',type:'Combat'}],personalities:[],senseiDeck:[]};
  const post={...topic,title:deck.title,body:'Public deck · 2 cards',deck,deck_body_override:0,can_edit:true};
  const user={id:'staff',username:'staff',displayName:'Staff',memberId:'staff-profile',isAdmin:admin};
  const calls=[];
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
  await page.route('**/api/forum**',route=>{
    if(route.request().method()==='POST'){
      const data=route.request().postDataJSON();
      calls.push(data);
      Object.assign(post,{title:data.title.trim(),body:data.body.trim(),deck_body_override:1,edited_at:'2026-12-31T00:00:00Z',edit_hidden:false});
      return route.fulfill({json:{title:post.title,body:post.body,deck_body_override:1,edited_at:post.edited_at,edit_hidden:false}});
    }
    if(new URL(route.request().url()).searchParams.get('view')==='alerts')return route.fulfill({json:{}});
    return route.fulfill({json:{categories:[category],topic:post,replies:[],isAdmin:admin,isStaff:true,authenticated:true,canPost:true,postingOpen:true,replyAuthor:topic}});
  });
  await page.goto('/forums/#topic/15');
  const article=page.locator('#topic-15');
  const open=async()=>{
    await article.locator('.forum-post-actions summary').click();
    await article.getByRole('button',{name:'Edit post'}).click();
  };
  await expect(article.locator('.pd-list')).toContainText('Black Combat Defense');
  await expect(article.locator('[data-deck-message]')).toBeHidden();
  if(admin){
    await article.locator('.forum-post-actions summary').click();
    await page.locator('#manage-topic-toggle').click();
    await expect(page.locator('#topic-management')).toBeVisible();
  }else await expect(page.locator('#manage-topic-toggle')).toHaveCount(0);
  await open();
  await expect(page.locator('#topic-management')).toBeHidden();
  const editor=article.locator('.forum-edit-form');
  await expect(editor.locator('[name=title]')).toHaveValue('Buu');
  await expect(editor.locator('textarea[name=body]')).toHaveValue('Public deck · 2 cards');
  await editor.locator('[name=title]').fill('Buu Regeneration');
  await editor.locator('textarea[name=body]').fill('Check the **updated** card count.');
  await expect(editor.getByRole('button',{name:'Bold'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('staff-edit.png')});
  await editor.getByRole('button',{name:'Save changes'}).click();
  await expect(article.locator('[data-edit-saved]')).toHaveText('Changes saved.');
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({action:'topicEdit',title:'Buu Regeneration',body:'Check the **updated** card count.'});
  for(const reload of [false,true]){
    if(reload)await page.goto('/forums/#topic/15');
    await expect(page.locator('.forum-topic-name')).toHaveText('Buu Regeneration');
    await expect(page.locator('.forum-breadcrumbs [aria-current]')).toHaveText('Buu Regeneration');
    await expect(article.locator('[data-deck-message] strong')).toHaveText('updated');
    await expect(article.locator('.pd-list')).toContainText('Black Combat Defense');
    await expect(article.getByRole('link',{name:'View deck'})).toHaveAttribute('href','/decks/shared.html?id=owner-deck');
    await expect(article.locator('.pd-title strong')).toHaveText('Buu');
  }
  await open();
  await editor.locator('[name=title]').fill('Abandoned change');
  await editor.getByRole('button',{name:'Cancel'}).click();
  await expect(article.locator('.pd-list')).toBeVisible();
  await expect(page.locator('.forum-topic-name')).toHaveText('Buu Regeneration');
  expect(calls).toHaveLength(1);
});

for(const width of [390,1280])test('Forum AdminCP grants only selected permissions and confirms removal at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:844});
  const user={id:'admin',memberId:'owner',username:'Admin',isAdmin:true};
  const member={member_id:'profile',author:'Kai',username:'kai-user',member_group:'Member',permissions:[],
    created_at:'2026-12-30T12:00:00Z',topic_count:1,reply_count:3,can_assign_moderator:true};
  const writes=[];
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
  await page.route('**/api/forum**',route=>{
    const req=route.request(),q=new URL(req.url()).searchParams;
    if(req.method()==='POST'){
      const data=req.postDataJSON();
      writes.push(data);
      member.permissions=data.permissions;
      member.member_group=data.permissions.length?'Moderator':'Member';
      return route.fulfill({json:{ok:true}});
    }
    if(q.get('view')!=='admin')return route.fulfill({json:{messages:0,notifications:0}});
    const found=q.get('group')==='moderators'?member.permissions.length:q.get('q')===member.username;
    return route.fulfill({json:{members:found?[member]:[],stats:{members:1},isAdmin:true,postingOpen:true}});
  });
  await page.goto('/forums/admin/');
  const header=page.locator('main h1');
  await expect(header).toHaveText('Manage Forums');
  await expect(header).toHaveCSS('text-transform','none');
  await page.getByLabel('Find a member').fill(member.username);
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByRole('button',{name:'Make moderator'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Save permissions'}).click();
  await expect(dialog.getByRole('alert')).toContainText('Select at least one permission');
  expect(writes).toHaveLength(0);
  await dialog.getByRole('checkbox',{name:/Manage issues/}).check();
  await dialog.getByRole('button',{name:'Save permissions'}).click();
  await expect(page.getByRole('button',{name:'Edit permissions'})).toBeVisible();
  expect(writes).toEqual([{action:'memberPermissions',id:'profile',permissions:['issues']}]);
  if(width<940)await page.locator('#admin-menu').click();
  await page.locator('#admin-links').getByRole('link',{name:'Moderators'}).click();
  await expect(page.locator('#admin-links [href="#moderators"]')).toHaveAttribute('aria-current','page');
  await page.getByRole('button',{name:'Edit permissions'}).click();
  await expect(dialog.getByRole('checkbox',{name:/Manage issues/})).toBeChecked();
  await dialog.getByRole('button',{name:'Remove moderator'}).click();
  expect(writes).toHaveLength(1);
  await dialog.getByRole('button',{name:'Confirm removal'}).click();
  await expect(page.locator('.admin-directory')).toContainText('No moderators found');
  expect(writes.at(-1)).toEqual({action:'memberPermissions',id:'profile',permissions:[]});
});

test('Forum AdminCP keeps reported posts and pagination in the forum layout',async({page})=>{
  await page.setViewportSize({width:800,height:1140});
  const user={id:'admin',memberId:'owner',username:'Admin',isAdmin:true};
  const report={id:17,topic_id:4,reply_id:9,reporter:'Reader',title:'Game rules',message:'Check <b>this</b> reply.',created_at:'2026-12-30T12:00:00Z',unread:1};
  const writes=[];
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
  await page.route('**/api/forum**',route=>{
    const req=route.request(),params=new URL(req.url()).searchParams;
    if(req.method()==='POST'){
      writes.push(req.postDataJSON());
      return route.fulfill({json:{ok:true}});
    }
    if(params.get('view')==='admin')return route.fulfill({json:{members:[],stats:{members:1},isAdmin:true,postingOpen:true}});
    if(params.get('view')==='reports')return route.fulfill({json:params.get('before')==='17'?{reports:[],next:null}:{reports:[report],next:17}});
    return route.fulfill({json:{messages:0,notifications:0}});
  });
  await page.route('**/forums/topic/4?reply=9',route=>route.fulfill({body:'Reported reply',contentType:'text/html'}));
  await page.goto('/forums/admin/');
  await page.locator('.admin-actions').getByRole('link',{name:/Reported posts/}).click();
  await expect(page).toHaveURL(/\/forums\/admin\/#reports$/);
  await expect(page.locator('#admin-current')).toHaveText('Reported posts');
  await expect(page.locator('#admin-links [href="#reports"]')).toHaveAttribute('aria-current','page');
  const list=page.getByRole('region',{name:'Reported posts'});
  await expect(list).toContainText(report.message);
  await expect(list.getByText('New',{exact:true})).toBeVisible();
  await list.getByRole('link',{name:'Older reports'}).click();
  await expect(list).toContainText('No older reports.');
  await list.getByRole('link',{name:'Latest reports'}).click();
  await expect(list.getByRole('link',{name:report.title})).toBeVisible();
  expect(writes).toEqual([]);
  await list.getByRole('link',{name:report.title}).click();
  await expect(page).toHaveURL(/\/forums\/topic\/4\?reply=9$/);
  expect(writes).toEqual([{action:'reportRead',id:report.id}]);
});

test('compact post reactions keep the full tap area and all five choices',async({page})=>{
  const reactions=['like','thanks','haha','agree','celebrate'];
  await forums(page,{path:'#topic/15',replies:[{...topic,id:8,reactions}]});
  const trigger=page.locator('[data-react="reply"]');
  const badges=page.locator('#reply-8 .reaction-badges svg');
  await expect(badges).toHaveCount(5);
  for(const width of [320,800,1280]){
    await page.setViewportSize({width,height:900});
    await expect(badges.first()).toHaveCSS('width','20px');
    await expect(trigger.locator('svg').first()).toHaveCSS('width','18px');
    const box=await trigger.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x+box.width).toBeLessThanOrEqual(width);
    await trigger.click({position:{x:3,y:22}});
    const picker=page.getByRole('group',{name:'Choose a reaction'});
    for(const choice of reactions){
      const name=choice[0].toUpperCase()+choice.slice(1);
      await expect(picker.locator(`[data-choice="${choice}"]`)).toHaveAccessibleName(name);
    }
    await expect(picker.locator('svg')).toHaveCount(5);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
});

test('footer navigation opens the unread discussion and returns to its topic listing',async({page})=>{
  await page.setViewportSize({width:800,height:600});
  const replies=Array.from({length:9},(_,i)=>({...topic,id:i+1,body:'Reply '+i}));
  await forums(page,{path:'#topic/15',replies});
  await page.route('**/api/forum**',route=>{
    const query=new URL(route.request().url()).searchParams;
    if(query.get('id')!=='17')return route.fallback();
    return route.fulfill({json:{categories:[category],topic:{...topic,id:17,title:'Next discussion'},replies,
      authenticated:true,postingOpen:true,canPost:true,replyAuthor:topic,nextUnreadTopicId:null}});
  });
  const nav=page.getByRole('navigation',{name:'Topic navigation'});
  const listing=nav.getByRole('link',{name:'Go to topic listing'});
  const next=nav.getByRole('link',{name:'Next unread topic'});
  const linkColor=await listing.evaluate(el=>getComputedStyle(el).color);
  await expect(next).toHaveCSS('color',linkColor);
  await next.click();
  await expect(page).toHaveURL(/\/forums\/topic\/17$/);
  const heading=page.locator('.forum-topic-name');
  await expect(heading).toHaveText('Next discussion');
  await expect(heading).toBeInViewport();
  await expect(next).toBeDisabled();
  await expect(next).toHaveCSS('color',linkColor);
  await expect(next.locator('svg')).toHaveCSS('color',linkColor);
  await expect(nav.locator('a[href*="/topic/"]')).toHaveCount(0);
  await listing.click();
  await expect(page.locator('.forum-list-heading h2')).toHaveText(category.name);
  await expect(page.locator('.forum-list-heading h2')).toBeInViewport();
});

for(const width of [320,390,1280])test(`topic and reply footers follow, submit and navigate at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  const actions=await forums(page);
  await page.locator('#new-topic').click();
  const form=page.locator('#new-topic-form');
  await expect(form).not.toContainText('keep passwords');
  await expect(form.locator('.forum-reply-attach')).toContainText('Select files to upload');
  await form.getByRole('textbox',{name:'Title',exact:true}).fill('Visible attacks');
  await form.getByRole('textbox',{name:'Message',exact:true}).fill('How can I defend?');
  const toggle=form.getByRole('switch',{name:'Follow topic'});
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  const submit=form.getByRole('button',{name:'Submit Topic'});
  const box=await submit.boundingBox(),center=await form.boundingBox();
  expect(Math.abs(box.x+box.width/2-center.x-center.width/2)).toBeLessThan(2);
  expect(box.y).toBeGreaterThan((await toggle.boundingBox()).y);
  await submit.click();
  await expect(page.locator('#jump-to-reply')).toBeVisible();
  expect(actions[0]).toMatchObject({action:'topic',followTopic:true,title:'Visible attacks',body:'How can I defend?'});
  await page.locator('#jump-to-reply').click();
  const reply=page.locator('#reply-form'),send=reply.getByRole('button',{name:'Submit Reply'});
  await expect(reply.locator('.forum-reply-attach')).toBeVisible();
  await expect(send).toBeDisabled();
  await reply.getByRole('textbox',{name:'Add a reply'}).fill('A useful answer');
  await expect(send).toBeEnabled();
  const follow=reply.getByRole('switch',{name:'Follow topic'});
  // Measure both in one frame, even during the scroll to the editor.
  const [a,b]=await reply.locator('#reply-follow,.forum-reply-submit').evaluateAll(controls=>
    controls.map(c=>c.getBoundingClientRect().toJSON()));
  expect(Math.abs(a.y+a.height/2-b.y-b.height/2)).toBeLessThan(3);
  expect(a.x+a.width).toBeLessThan(b.x);
  await follow.check();
  await expect(page.locator('#follow-topic')).toHaveAttribute('aria-pressed','true');
  await page.locator('#follow-topic').click();
  await page.getByRole('dialog').getByRole('button',{name:'Unfollow'}).click();
  await expect(follow).not.toBeChecked();
  await expect(page.locator('#follow-topic')).toHaveAttribute('aria-pressed','false');
  await expect(reply.getByRole('textbox',{name:'Add a reply'})).toHaveValue('A useful answer');
  const footer=page.locator('.forum-topic-footer');
  await expect(footer.getByRole('link',{name:'Next unread topic'})).toHaveAttribute('href','/forums/topic/17');
  await expect(footer.getByRole('link',{name:'Go to topic listing'})).toHaveAttribute('href','/forums/#list?category=1');
  await expect(footer.locator('button')).toHaveCount(0);
  const [listing,unread]=await footer.locator('a').evaluateAll(links=>links.map(link=>link.getBoundingClientRect().toJSON()));
  const row=await reply.boundingBox();
  expect(listing.x).toBeCloseTo(row.x,0);
  expect(unread.right).toBeCloseTo(row.x+row.width,0);
  expect(listing.right).toBeLessThan(unread.x);
  expect(listing.y).toBeCloseTo(unread.y,0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

async function registrationPage(page,{security=false,providers={google:false,apple:false}}={}){
  const requests=[];
  await page.route('**/api/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(path==='/api/auth/session')return route.fulfill({json:{user:null}});
    if(path==='/api/auth/providers')return route.fulfill({json:providers});
    if(path==='/api/auth/oauth/start')return route.fulfill({contentType:'text/html',body:'Provider redirect'});
    if(path==='/api/auth/config')return route.fulfill({json:{turnstile:{required:security,ready:security,siteKey:'test-site'}}});
    if(req.method()==='POST'){
      requests.push({path,data:req.postDataJSON()});
      if(path==='/api/auth/register')return route.fulfill({status:201,json:{ok:true,recoveryCode:'mock-recovery-code'}});
    }
    return route.fulfill({json:{}});
  });
  return requests;
}

test('sign-up uses the forum theme and validates the four fields before account creation',async({page},testInfo)=>{
  test.setTimeout(75000);
  const requests=await registrationPage(page);
  const destination='/forums/topic/123?reply=45#reply-45';
  await page.route('**/forums/topic/*',route=>route.fulfill({contentType:'text/html',body:'Return destination'}));
  await page.goto('/account/?mode=register&next='+encodeURIComponent(destination));
  await page.getByRole('button',{name:'Sign up with Email'}).click();
  const card=page.locator('#signup');
  await expect(card.getByRole('heading',{name:'Sign Up'})).toBeVisible();
  await expect(card.getByRole('link',{name:'Sign In'})).toHaveAttribute('href',/mode=login&next=/);
  await expect(card.locator('[required]')).toHaveCount(4);
  await expect(card.locator('.signup-required')).toHaveCount(4);
  await expect(card.getByRole('checkbox')).toHaveCount(0);
  await expect(card.locator('#registration-security')).toBeHidden();
  const name=card.getByRole('textbox',{name:'Display Name'}),email=card.getByRole('textbox',{name:'Email Address'});
  const password=card.locator('[name=password]'),confirm=card.locator('[name=confirmPassword]');
  await expect(password).toHaveAccessibleName('Password');
  await expect(confirm).toHaveAccessibleName('Confirm Password');
  const submit=card.getByRole('button',{name:'Create my Account'});
  await expect(submit).toBeEnabled();
  await expect(submit).toHaveCSS('background-color','rgb(202, 16, 51)');
  for(const width of [320,390,800,1280]){
    await page.setViewportSize({width,height:850});
    const [panel,field,button]=await Promise.all([card.boundingBox(),name.boundingBox(),submit.boundingBox()]);
    expect(panel.width).toBeLessThanOrEqual(700);
    expect(Math.abs(button.width-field.width)).toBeLessThan(2);
    expect(field.height).toBeCloseTo(40,0);
    expect((await card.getByRole('link',{name:'Sign In'}).boundingBox()).y).toBeLessThan(field.y-28);
    await expect(card.getByRole('heading')).toHaveCSS('text-transform','none');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:testInfo.outputPath('signup-'+width+'.png'),fullPage:true});
  }
  await name.fill('Sample_Player');
  await expect(name).toHaveCSS('outline-color','rgb(202, 16, 51)');
  await email.fill('invalid');
  await password.fill('abc');
  await expect(card.getByRole('meter')).toHaveAttribute('aria-valuetext','Too short');
  await password.fill('A summer night in May');
  await expect(card.getByRole('meter')).toHaveAttribute('aria-valuetext','Strong');
  await expect(card.locator('#signup-strength')).toHaveCSS('color','rgb(95, 208, 156)');
  await confirm.fill('A different password');
  await expect(confirm).toHaveAttribute('aria-invalid','true');
  await expect(card.getByText('Passwords do not match.')).toBeVisible();
  await submit.click();
  await expect(email).toBeFocused();
  await email.fill('member@example.test');
  await submit.click();
  await expect(confirm).toBeFocused();
  await confirm.fill('A summer night in May');
  await expect(card.getByText('Passwords match.')).toBeVisible();
  await password.fill('Changed since confirming');
  await expect(confirm).toHaveAttribute('aria-invalid','true');
  await confirm.fill('Changed since confirming');
  await expect(confirm).toHaveAttribute('aria-invalid','false');
  expect(requests).toEqual([]);
  await submit.click();
  await expect(page.getByRole('heading',{name:'Save your recovery code'})).toBeVisible();
  expect(requests).toEqual([{path:'/api/auth/register',data:{
    username:'Sample_Player',email:'member@example.test',password:'Changed since confirming',confirmPassword:'Changed since confirming'
  }}]);
  const proceed=page.getByRole('button',{name:'Continue'});
  await expect(proceed).toBeDisabled();
  await page.getByLabel('I saved my recovery code.').check();
  await proceed.click();
  await expect(page).toHaveURL(destination);
});

test('sign-up keeps configured Turnstile, sign-in, recovery and the local return path',async({page})=>{
  test.setTimeout(75000);
  await page.setViewportSize({width:390,height:844});
  const requests=await registrationPage(page,{security:true});
  await page.addInitScript(()=>{
    window.turnstile={
      render(box,config){
        const token=document.createElement('input');
        token.type='hidden';
        token.name='cf-turnstile-response';
        box.append(token);
        window.completeCheck=()=>{token.value='test-token';config.callback(token.value);};
        window.expireCheck=config['expired-callback'];
        box.dataset.action=config.action;
        return 'test-widget';
      },remove(){}
    };
  });
  await page.goto('/account/?next=%2Fdecks%2F');
  await page.getByRole('link',{name:'Sign Up'}).click();
  await page.getByRole('button',{name:'Sign up with Email'}).click();
  const security=page.locator('#registration-security');
  await expect(security).toBeVisible();
  await expect(security.locator('.security-widget')).toHaveAttribute('data-action','register');
  const create=page.getByRole('button',{name:'Create my Account'});
  await expect(create).toBeDisabled();
  await page.evaluate(()=>window.completeCheck());
  await expect(create).toBeEnabled();
  await page.evaluate(()=>window.expireCheck());
  await expect(create).toBeDisabled();
  await page.getByRole('link',{name:'Sign In',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Sign In'})).toBeVisible();
  expect(new URL(page.url()).searchParams.get('next')).toBe('/decks/');
  await page.getByRole('button',{name:'Sign in with Email'}).click();
  await expect(security.locator('.security-widget')).toHaveAttribute('data-action','login');
  await page.getByRole('button',{name:'Forgot your password?'}).click();
  await expect(page.getByLabel('Recovery code')).toBeVisible();
  await expect(security.locator('.security-widget')).toHaveAttribute('data-action','recover');
  await page.getByRole('button',{name:'Back to login'}).click();
  await expect(page.getByRole('heading',{name:'Sign In'})).toBeVisible();
  expect(requests).toEqual([]);
  await page.getByRole('link',{name:'Sign Up'}).click();
  await page.getByRole('button',{name:'Sign up with Email'}).click();
  await expect(security.locator('.security-widget')).toHaveAttribute('data-action','register');
  await page.locator('#signup-name').fill('TestAccount');
  await page.locator('#signup-email').fill('test@example.test');
  await page.locator('#signup-password').fill('Sample registration password');
  await page.locator('#signup-confirm').fill('Sample registration password');
  await page.evaluate(()=>window.completeCheck());
  await create.click();
  await expect(page.getByRole('heading',{name:'Save your recovery code'})).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0].data['cf-turnstile-response']).toBe('test-token');
});

test('sign-in options show available providers and preserve the destination on desktop and mobile',async({page},testInfo)=>{
  test.setTimeout(75000);
  await registrationPage(page,{providers:{google:true,apple:true}});
  const next='/forums/topic/13?reply=21#reply-21';
  const panel=page.locator('#auth-choices');
  for(const [provider,mode] of [['google','login'],['apple','register']]){
    await page.goto('/account/?mode='+mode+'&next='+encodeURIComponent(next));
    const buttons=panel.locator('[data-provider]');
    await expect(buttons).toHaveText(mode==='register'
      ?['Sign up with Email','Sign up with Google','Sign Up With Apple']
      :['Sign in with Email','Sign in with Google','Sign In With Apple']);
    await expect(buttons.nth(1)).toBeEnabled();
    await expect(buttons.nth(2)).toBeEnabled();
    await expect(buttons.locator('svg')).toHaveCount(3);
    for(const width of mode==='login'?[320,390,800,1280]:[390]){
      await page.setViewportSize({width,height:844});
      const rect=await panel.boundingBox();
      expect(rect.width).toBeLessThanOrEqual(470);
      expect(Math.abs(rect.x+rect.width/2-width/2)).toBeLessThan(1);
      const rows=await buttons.evaluateAll(items=>items.map(i=>i.getBoundingClientRect().toJSON()));
      for(const row of rows.slice(1)){
        expect(row.x).toBe(rows[0].x);
        expect(row.width).toBe(rows[0].width);
      }
      expect(rows[1].y-rows[0].y-rows[0].height).toBeCloseTo(12,0);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await page.screenshot({path:testInfo.outputPath('providers-'+mode+'-'+width+'.png'),fullPage:true});
    }
    await panel.locator('[data-provider='+provider+']').click();
    await expect(page).toHaveURL(/\/api\/auth\/oauth\/start\?/);
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({provider,next});
  }
});

test('sign-in options handle unavailable providers and still allow email login',async({page})=>{
  test.setTimeout(60000);
  const requests=await registrationPage(page,{providers:{google:true,apple:false}});
  await page.route('**/api/auth/providers',route=>route.abort());
  await page.route('**/decks/?*',route=>route.fulfill({contentType:'text/html',body:'Deck builder'}));
  await page.goto('/account/?next='+encodeURIComponent('/decks/?view=builder'));
  const panel=page.locator('#auth-choices');
  await expect(panel.getByRole('status')).toContainText('Could not load');
  await expect(panel.getByRole('button',{name:'Sign in with Email'})).toBeEnabled();
  await expect(panel.getByRole('button',{name:'Sign in with Google'})).toBeDisabled();
  await page.unroute('**/api/auth/providers');
  await panel.getByRole('button',{name:'Try again'}).click();
  await expect(panel.getByRole('status')).toContainText('Apple is currently unavailable.');
  await expect(panel.getByRole('button',{name:'Sign in with Google'})).toBeEnabled();
  await expect(panel.getByRole('button',{name:'Sign In With Apple'})).toBeDisabled();
  await panel.getByRole('button',{name:'Sign in with Email'}).click();
  await page.getByLabel('Username or email').fill('tester@example.test');
  await page.getByLabel('Password',{exact:true}).fill('Chosen password');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
  await expect(page).toHaveURL('/decks/?view=builder');
  expect(requests).toEqual([{path:'/api/auth/login',data:{username:'tester@example.test',password:'Chosen password'}}]);
});

test('first provider sign-up requests only the public name before recovery and redirects locally',async({page})=>{
  await registrationPage(page);
  const delivered=[];
  await page.route('**/api/auth/oauth/pending',route=>route.fulfill({json:{provider:'apple'}}));
  await page.route('**/api/auth/oauth/complete',route=>{
    delivered.push(route.request().postDataJSON());
    return route.fulfill({status:201,json:{ok:true,recoveryCode:'example-code',next:'/decks/?view=public'}});
  });
  await page.route('**/decks/?*',route=>route.fulfill({contentType:'text/html',body:'Public decks'}));
  await page.goto('/account/?mode=oauth');
  await expect(page.getByRole('heading',{name:'Finish Sign Up'})).toBeVisible();
  await expect(page.locator('#signup').getByRole('link',{name:'Sign In',exact:true})).toHaveAttribute('href','/account/?mode=login');
  await expect(page.locator('#credentials-form input')).toHaveCount(1);
  await page.getByRole('textbox',{name:'Display Name'}).fill('Sample_Player');
  await page.getByRole('button',{name:'Create my Account'}).click();
  await page.getByLabel('I saved my recovery code.').check();
  await page.getByRole('button',{name:'Continue'}).click();
  await expect(page).toHaveURL('/decks/?view=public');
  expect(delivered).toEqual([{username:'Sample_Player'}]);
});

test('sign-in options respect setup and do not assume a provider succeeded after cancellation or expiry',async({page})=>{
  test.setTimeout(60000);
  await registrationPage(page);
  await page.goto('/account/?mode=register&oauth=error');
  await expect(page.getByRole('alert')).toContainText('Sign-in did not finish');
  await expect(page.locator('#provider-status')).toHaveText('Google and Apple are currently unavailable.');
  await expect(page.locator('[data-provider=google]')).toBeDisabled();
  await expect(page.locator('[data-provider=apple]')).toBeDisabled();
  await page.goto('/account/?mode=oauth');
  await expect(page.getByRole('alert')).toContainText('could not be confirmed');
  await page.goto('/account/?mode=register#setup=example-setup');
  await expect(page.getByRole('textbox',{name:'Display Name'})).toBeVisible();
  await expect(page.locator('[data-provider]')).toHaveCount(0);
  await page.getByRole('link',{name:'Sign In'}).click();
  await expect(page).toHaveURL(/#setup=example-setup$/);
  await expect(page.getByLabel('Username or email')).toBeVisible();
});

test('a shared toolbar edits a topic visually, posts safe source and keeps reply uploads below it', async ({page}) => {
  await page.setViewportSize({width:800,height:1030});
  const actions=await forums(page);
  await page.locator('#new-topic').click();
  const form=page.locator('#new-topic-form'), box=form.locator('.forum-visual'), input=form.locator('textarea');
  const press=(name,target=form)=>target.getByRole('button',{name,exact:true}).click();
  const tools=['Paragraph style','Insert','Bold','Italic','Underline','Font size','Text color','Link','Insert image','Emoji','More formatting'];
  const labels=el=>el.locator('.forum-editor-tools button').evaluateAll(items=>items.map(b=>b.getAttribute('aria-label')));
  await expect(form.locator('.forum-reply-attach')).toBeVisible();
  expect(await labels(form)).toEqual(tools);
  await form.getByLabel('Title').fill('Sample topic');
  await input.fill('Welcome');
  await input.selectText();
  await press('Text color');
  await press('Violet');
  await expect(box.locator('.pm-color-violet')).toHaveText('Welcome');
  await press('Bold');
  await expect(box.locator('.pm-color-violet strong')).toHaveText('Welcome');
  await press('Paragraph style');
  await press('Heading 1');
  await expect(box.locator('h1 strong')).toHaveText('Welcome');
  await expect(input).toHaveValue('# [color=violet]**Welcome**[/color]');
  await press('Submit Topic');
  await page.locator('#jump-to-reply').click();
  const reply=page.locator('#reply-form');
  await expect(reply.locator('.forum-reply-attach')).toBeVisible();
  expect(await labels(reply)).toEqual(tools);
  expect(actions[0].body).toBe('# [color=violet]**Welcome**[/color]');
  await press('Insert',reply);
  await press('Bullet List',reply);
  await page.keyboard.type('First');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second');
  await expect(reply.locator('.forum-visual li')).toHaveText(['First','Second']);
  await expect(reply.locator('textarea')).toHaveValue('- First\n- Second');
});

test('Insert image uses the cursor, keeps visual edits and leaves Clear formatting in More',async({page})=>{
  await page.setViewportSize({width:800,height:1024});
  await forums(page);
  const url='/api/forum/images/11111111-1111-4111-8111-111111111111';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  await page.route('**/api/forum/images**',route=>route.request().method()==='POST'
    ? route.fulfill({json:{url},status:201})
    : route.fulfill({body:png,contentType:'image/png'}));
  await page.locator('#new-topic').click();
  const form=page.locator('#new-topic-form'),box=form.locator('.forum-visual'),input=form.locator('textarea');
  const press=name=>form.getByRole('button',{name,exact:true}).click();
  await input.fill('Before after');
  await press('More formatting');
  await expect(form.getByRole('button',{name:'Clear formatting'})).toBeDisabled();
  await page.keyboard.press('Escape');
  await input.selectText();
  await press('Bold');
  await press('More formatting');
  await press('Clear formatting');
  await expect(input).toHaveValue('Before after');
  await box.press('Home');
  for(let i=0;i<6;i++)await page.keyboard.press('ArrowRight');
  const chooser=page.waitForEvent('filechooser');
  await press('Insert image');
  await (await chooser).setFiles({name:'card.png',mimeType:'image/png',buffer:png});
  await expect(box.locator('img')).toHaveAttribute('src',url);
  await expect(input).toHaveValue('Before![card]('+url+') after');
  await page.keyboard.type('!');
  await expect(input).toHaveValue('Before![card]('+url+')! after');
  await form.locator('input[type=file]').setInputFiles({name:'last.png',mimeType:'image/png',buffer:png});
  await expect(box.locator('img')).toHaveCount(2);
  await expect(input).toHaveValue('Before![card]('+url+')! after\n![last]('+url+')\n');
  await form.getByLabel('Title').fill('Cards');
  await press('Submit Topic');
  await page.locator('#jump-to-reply').click();
  const reply=page.locator('#reply-form');
  await reply.locator('textarea').fill('First photo');
  await reply.locator('textarea').evaluate(el=>el.setSelectionRange(6,11));
  const photo=page.waitForEvent('filechooser');
  await reply.getByRole('button',{name:'Insert image'}).click();
  await (await photo).setFiles({name:'reply.png',mimeType:'image/png',buffer:png});
  await expect(reply.locator('.forum-visual img')).toHaveAttribute('src',url);
  await expect(reply.locator('textarea')).toHaveValue('First ![reply]('+url+')');
});

test('the mobile editor preserves selections, rejects unsafe links and supports More and symbol search',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await forums(page);
  await page.locator('#new-topic').click();
  const form=page.locator('#new-topic-form'),box=form.locator('.forum-visual'),input=form.locator('textarea');
  const press=name=>form.getByRole('button',{name,exact:true}).click();
  await input.fill('More news');
  await input.selectText();
  await press('Link');
  await expect(form.getByLabel('Link text')).toHaveValue('More news');
  const address=form.getByLabel('Web address');
  await address.fill('javascript:void(0)');
  await press('Insert link');
  await expect(form.locator('.pm-link-panel [role=alert]')).toContainText('HTTP');
  await address.fill('https://example.org/news');
  await address.press('Enter');
  await expect(box.locator('a')).toHaveAttribute('href','https://example.org/news');
  await press('More formatting');
  await press('Edit source');
  await input.fill('Score');
  await input.selectText();
  await press('More formatting');
  await press('Highlight Color');
  await press('Orange');
  await expect(box.locator('.pm-highlight-orange')).toHaveText('Score');
  await press('Font size');
  await press('150%');
  await expect(box.locator('.pm-size-150')).toHaveCSS('font-size','24px');
  await press('Emoji');
  const search=form.getByRole('searchbox');
  await search.fill('punch');
  await search.press('Enter');
  await expect(box).toContainText('👊');
  await press('Emoji');
  await form.getByRole('tab',{name:'Icons'}).click();
  await expect(form.getByRole('tab',{name:'Icons'})).toHaveAttribute('aria-selected','true');
  await page.keyboard.press('Escape');
  await expect(form.locator('.pm-format-panel')).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('format buttons can toggle off while typing, and pasted content stays plain text',async({page})=>{
  await page.setViewportSize({width:800,height:1050});
  await forums(page);
  await page.locator('#new-topic').click();
  const form=page.locator('#new-topic-form'),surface=form.locator('.forum-visual');
  const bold=form.getByRole('button',{name:'Bold',exact:true});
  await bold.click();
  await page.keyboard.type('Hello');
  await expect(bold).toHaveAttribute('aria-pressed','true');
  await bold.click();
  await page.keyboard.type(' world');
  await expect(form.locator('textarea')).toHaveValue('**Hello** world');
  await expect(surface.locator('strong')).toHaveText('Hello');
  const consumed=await surface.evaluate(el=>{
    const data=new DataTransfer();
    data.setData('text/html','<b onclick="notAllowed()">Pasted</b>');
    data.setData('text/plain',' Pasted');
    const paste=new Event('paste',{bubbles:true,cancelable:true});
    Object.defineProperty(paste,'clipboardData',{value:data});
    el.dispatchEvent(paste);
    return paste.defaultPrevented;
  });
  expect(consumed).toBe(true);
  await expect(form.locator('textarea')).toHaveValue('**Hello** world Pasted');
  await expect(surface.locator('b,[onclick]')).toHaveCount(0);
});
