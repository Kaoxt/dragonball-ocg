import {test,expect} from '@playwright/test';

async function forum(page,guest=false) {
  const user=guest?null:{id:'user',memberId:'viewer',username:'Reader',displayName:'Reader'};
  const categories=[{id:1,name:'Gameplay Discussion'},{id:8,name:'Game Bugs and Issues',is_issue_forum:1}];
  const topic={id:21,title:'Card picker',author:'Reader',created_at:'2026-12-30T11:00:00Z',
    category_id:8,category_name:categories[1].name,member_id:'reader',matched_reply_id:53,reply_count:3,issue_status:'open'};
  const searches=[];
  await page.route('**/api/auth/session',r=>r.fulfill({json:{user}}));
  await page.route('**/api/forum?*',route=>{
    const query=Object.fromEntries(new URL(route.request().url()).searchParams);
    const common={categories,authenticated:!!user,postingOpen:true,sections:[],canPost:!!user};
    if(query.view==='alerts')return route.fulfill({json:{}});
    if(query.view==='categories')return route.fulfill({json:common});
    const searched=query.advanced==='1';
    if(searched)searches.push(query);
    const hits=query.q==='missing'?0:27;
    return route.fulfill({json:{...common,topics:hits?[topic]:[],page:Number(query.page)||1,total:hits,totalPages:hits?2:1}});
  });
  return searches;
}

test('the forum banner and results use one focus edge and leave room for the search prompt',async({page})=>{
  const queries=await forum(page,true);
  await page.goto('/forums/');
  for(const selector of ['#forum-directory-search','#community-search .search-entry']){
    const field=page.locator(selector), input=field.getByRole('searchbox');
    await input.fill('');
    await expect(input).toHaveCSS('outline-style','none');
    await expect(field).toHaveCSS('outline-color','rgb(202, 16, 51)');
    await expect(field).toHaveCSS('outline-offset','-2px');
    await expect(field.getByRole('button')).toHaveCSS('height','44px');
    await page.evaluate(()=>document.fonts.ready);
    for(const width of [320,360,768,1440]){
      await page.setViewportSize({width,height:850});
      await expect(input).toHaveCSS('height',width<=700?'44px':'48px');
      expect(await input.evaluate(element=>{
        const ctx=document.createElement('canvas').getContext('2d');
        const style=getComputedStyle(element,'::placeholder');
        ctx.font=style.fontSize+' '+style.fontFamily;
        return element.clientWidth-ctx.measureText(element.placeholder).width;
      })).toBeGreaterThan(16);
    }
    if(selector==='#forum-directory-search'){
      await input.fill('anger + drill');
      await field.getByRole('button',{name:'Search forums'}).click();
      await expect(page.locator('#search-count')).toHaveText('Found 27 results');
      expect(queries[0]).toMatchObject({q:'anger + drill',advanced:'1'});
    }
  }
});

for (const width of [360,800,1440])test('Forum Search menu, filters and results at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  const queries=await forum(page);
  await page.goto('/forums/#list?category=8');
  await page.locator('summary#account-nav').click();
  const search=page.locator('#community-nav-alerts a[href="/forums/#search"]');
  await expect(search).toHaveAccessibleName('Forum Search');
  await search.click();
  await expect(search).toBeHidden();
  const area=page.locator('#community-search');
  await expect(area).toBeVisible();
  await expect(area.locator('#search-options')).toBeHidden();
  const entry=area.getByRole('searchbox');
  await entry.fill('anger + drill');
  await expect(entry).toHaveCSS('outline-style','none');
  await expect(area.locator('.search-entry')).toHaveCSS('border-top-color','rgb(202, 16, 51)');
  await expect(area.locator('.search-entry')).toHaveCSS('outline-offset','-2px');
  await entry.press('Enter');
  await expect(area.locator('#search-count')).toHaveText('Found 27 results');
  expect(queries[0]).toMatchObject({q:'anger + drill',view:'list',advanced:'1'});
  await area.getByRole('button',{name:'More search options'}).click();
  await area.locator('select[name=category]').selectOption('8');
  await area.getByLabel('Author').fill('Kaoxt');
  await area.getByLabel('Replies minimum').fill('2');
  await area.getByLabel('Replies maximum').fill('1');
  await area.getByLabel('Any of my search terms').check();
  await area.getByLabel('Posts only').check();
  await expect(area.getByLabel('Posts only')).toHaveCSS('width','18px');
  await expect(area.getByLabel('Posts only')).toHaveCSS('height','18px');
  await area.getByRole('group',{name:'Date created'}).getByLabel('Last six months').check();
  await area.getByRole('group',{name:'Last updated'}).getByLabel('Custom').check();
  await area.getByLabel('Last updated from').fill('2026-11-11');
  await area.getByRole('button',{name:'Search content'}).click();
  expect(queries).toHaveLength(1);
  await area.getByLabel('Replies maximum').fill('10');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await area.getByRole('button',{name:'Search content'}).click();
  await expect(area.locator('#search-options')).toBeHidden();
  expect(queries[1]).toMatchObject({q:'anger + drill',category:'8',author:'Kaoxt',created:'half',updated:'custom',
    updatedFrom:'2026-11-11',minReplies:'2',maxReplies:'10',match:'any',scope:'body'});
  await expect(area.locator('h3 a')).toHaveAttribute('href','/forums/topic/21?reply=53');
  await area.getByLabel('Sort by').selectOption('start:asc');
  await expect(page).toHaveURL(/direction=asc/);
  await area.getByRole('link',{name:'Next page',exact:true}).click();
  await expect(area.locator('[aria-current=page]')).toHaveText('2');
  expect(queries.at(-1)).toMatchObject({page:'2',sort:'start',direction:'asc',category:'8',match:'any'});
  await page.goBack();
  await expect(area.locator('[aria-current=page]')).toHaveText('1');
  await area.getByRole('button',{name:'More search options'}).click();
  await expect(area.getByLabel('Last updated from')).toHaveValue('2026-11-11');
  await area.getByLabel('Author').fill('Someone');
  await area.getByRole('button',{name:'Cancel'}).click();
  await entry.fill('missing');
  await area.getByRole('button',{name:'Search again'}).click();
  await expect(area.locator('#search-count')).toHaveText('Found 0 results');
  expect(queries.at(-1).author).toBe('Kaoxt');
  await area.getByRole('link',{name:'Clear search'}).click();
  await expect(entry).toHaveValue('');
  await expect(area.locator('.issue-results')).toHaveCount(0);
});

test('guest forum search stays available and ignores unrelated URL parameters',async({page})=>{
  const queries=await forum(page,true);
  await page.goto('/forums/#list?category=8');
  await page.getByRole('link',{name:'Forum Search'}).click();
  await expect(page.locator('#community-search')).toBeVisible();
  expect(queries[0].category).toBe('8');
  await page.goto('/forums/#search?q=%3Csvg%20onload%3D%22bad()%22%3E&moderation=1&view=admin');
  await expect(page.getByRole('searchbox')).toHaveValue('<svg onload="bad()">');
  expect(queries.at(-1).view).toBe('list');
  expect(queries.at(-1).moderation).toBeUndefined();
  await expect(page.locator('.search-criteria svg')).toHaveCount(0);
});
