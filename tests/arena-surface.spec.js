import {test,expect} from '@playwright/test';
import {practiceDeck} from '../public/practice-deck.js';

async function expectCloseIcon(control){
  await expect(control).toBeVisible();
  expect(await control.evaluate(el=>{
    const {width,height,color,maskImage,backgroundImage}=getComputedStyle(el,'::before');
    return {width,height,color,maskImage,backgroundImage};
  })).toEqual({width:'20px',height:'20px',color:'rgb(255, 255, 255)',maskImage:'none',backgroundImage:expect.stringContaining('linear-gradient(')});
}

test.beforeEach(async({page})=>{
  await page.route('**/assets/cards/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1060" height="1484"><rect width="1060" height="1484" rx="35" fill="#873445"/><path d="M790 160h230v680H790z" fill="#151a1e"/></svg>'}));
  await page.route('**/api/auth/session',r=>r.fulfill({json:{user:{displayName:'Kaoxt',avatarUrl:''}}}));
});

for(const width of [390,1440])test(`navigation uses compact chevrons and keeps the active desktop page underlined at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.goto('/arena/');
  const nav=page.locator('#site-navigation'),toggle=page.locator('#nav-toggle');
  const links=nav.locator('a:has(>.nav-wordmark)');
  const underlines=()=>links.evaluateAll(items=>items.filter(link=>{
    const style=getComputedStyle(link,'::after');
    return style.content!=='none' && new DOMMatrixReadOnly(style.transform).a===1;
  }).map(link=>link.getAttribute('aria-label')));
  const showLinks=async()=>{
    if(width===390){
      await toggle.click();
      await expect(nav.locator('#ocg-section-links')).toBeVisible();
      await expect(links).toHaveCount(7);
      expect(await links.evaluateAll(items=>items.every(link=>{
        const style=getComputedStyle(link,'::after');
        return style.content!=='none' && style.borderRightWidth==='2px' && style.borderBottomWidth==='2px'
          && new DOMMatrixReadOnly(style.transform).b<0;
      }))).toBe(true);
    }
  };
  await showLinks();
  await expect(nav.locator('a[aria-current=page]')).toHaveAttribute('aria-label','Arena');
  await expect.poll(underlines).toEqual(width===390?[]:['Arena']);
  const cards=nav.getByRole('link',{name:'Cards',exact:true});
  await cards.hover();
  await expect.poll(underlines).toEqual(width===390?[]:['Arena','Cards']);
  await cards.press('Enter');
  await page.waitForURL('**/cards/',{waitUntil:'load'});
  await showLinks();
  await expect(nav.locator('a[aria-current=page]')).toHaveAttribute('aria-label','Cards');
  await page.mouse.move(1,1);
  await expect.poll(underlines).toEqual(width===390?[]:['Cards']);
  await nav.getByRole('link',{name:'Circuit',exact:true}).focus();
  await expect.poll(underlines).toEqual(width===390?[]:['Cards','Circuit']);
});

test('mobile navigation stays closed on Back, including restored and same-page history',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/cards/');
  const toggle=page.locator('#nav-toggle'),nav=page.locator('#site-navigation');
  const expectClosed=async()=>{
    await expect(toggle).toHaveAttribute('aria-expanded','false');
    await expect(toggle).toHaveAccessibleName('Open navigation');
    await expect(nav).not.toHaveClass(/\bis-open\b/);
    await expect(nav.locator('#ocg-section-links')).toBeHidden();
    await expect(nav.locator('#ocg-theme')).toBeVisible();
  };
  await toggle.click();
  await nav.getByRole('link',{name:'Circuit',exact:true}).click();
  await page.waitForURL('**/circuit/');
  await page.goBack();
  await expect(page).toHaveURL('/cards/');
  await expectClosed();
  // Playwright can disable the browser's back/forward cache.
  await toggle.click();
  await expect(nav.locator('#ocg-section-links')).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await expectClosed();
  await page.evaluate(()=>history.pushState(null,'','#list'));
  await toggle.click();
  await page.goBack();
  await expectClosed();
});

async function expectRulesShortcut(menu){
  const rules=menu.locator('#community-nav-alerts').getByRole('link',{name:'Rules',exact:true});
  await expect(rules).toHaveAttribute('href','/rulebook/');
  await expect(menu.getByRole('link',{name:'Mailbox',exact:true})).toHaveCount(0);
}

for(const width of [360,1440])test(`Arena account menu opens Settings with angled tabs at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.emulateMedia({reducedMotion:'no-preference'});
  const user={id:'member',username:'reader',displayName:'Reader',memberId:'reader-profile',cardView:'v3'};
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
  await page.route('**/api/forum?view=alerts',route=>route.fulfill({json:{messages:2,notifications:1}}));
  await page.route('**/api/forum?view=notifications',route=>route.fulfill({json:{notifications:[]}}));
  await page.goto('/arena/');
  await page.locator('summary#account-nav').click();
  const profile=page.locator('.account-menu-profile');
  await expect(profile).toBeVisible();
  await expect(profile.locator('strong')).toHaveText('Reader');
  await expect(profile).toHaveAttribute('href','/forums/#member/reader-profile?preview=1');
  await expect(profile.locator('a,svg')).toHaveCount(0);
  const panel=page.locator('.account-dropdown-panel');
  await expect(panel.locator('.account-menu-admin')).toHaveCount(0);
  await expect(panel.locator('a[href="/mail/"]')).toHaveCount(0);
  await expectRulesShortcut(panel);
  const search=panel.getByRole('link',{name:'Forum Search',exact:true});
  await expect(search).toHaveAttribute('href','/forums/#search');
  await expect(search.locator('svg')).toBeVisible();
  const messages=page.locator('#account-nav-actions').getByRole('link',{name:/^Messages(?:\s*\d+)?$/});
  await expect(messages).toHaveAttribute('href','/forums/#messages');
  await expect(messages.locator('.account-badge')).toHaveText('2');
  const settings=panel.getByRole('link',{name:width===360?'Settings':'Account Settings',exact:true});
  await expect(settings).toHaveAttribute('href','/account/');
  await expect(settings.locator('svg')).toBeVisible();
  await settings.click();
  await expect(page).toHaveURL(/\/account\/(?:#overview)?$/);
  const nav=page.getByRole('navigation',{name:'Account settings'});
  await expect(nav.getByRole('link')).toHaveCount(5);
  await expect(page.getByRole('link',{name:'Game Bugs and Issues'})).toHaveAttribute('href','/forums/#game-issues');
  for(const [id,label] of [['overview','Overview'],['community-profile','Profile'],['card-view','Card view'],['password','Password'],['notifications','Notifications']]){
    if(id!=='overview')await nav.getByRole('link',{name:label,exact:true}).click();
    const current=nav.locator('[aria-current=page]');
    await expect(current).toHaveText(label);
    await expect(current).toHaveCSS('box-shadow','none');
    const face=await current.evaluate(el=>getComputedStyle(el,'::before').backgroundColor);
    expect(face).toBe('rgb(85, 91, 100)');
    await expect(page.locator('#'+id)).toBeVisible();
    await expect(page.locator('#'+id)).toHaveCSS('animation-name','community-panel-enter');
    expect(await nav.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.reload();
  await expect(nav.locator('[aria-current=page]')).toHaveText('Notifications');
  await expect(page.locator('#notifications')).toHaveCSS('animation-name','none');
  await expect(page.locator('#account-notifications')).toContainText('No notifications yet.');
  const settingsWidth=await nav.evaluate(el=>el.offsetWidth);
  const titlePosition=async()=>{
    const title=page.locator('main h1.page-wordmark img');
    await expect(title).toBeVisible();
    const {x,y,height}=await title.boundingBox();
    return {x,y,height};
  };
  // Firefox can scroll on a #notifications reload. Compare Settings and Admin from the top.
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  const settingsTitle=await titlePosition();
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{...user,isAdmin:true}}}));
  await page.goto('/admin/');
  const admin=page.getByRole('navigation',{name:'Admin tools'});
  await expect(admin).toBeVisible();
  await expect(admin.getByRole('link',{name:'Forum AdminCP'})).toHaveAttribute('href','/forums/admin/');
  expect(await admin.evaluate(el=>el.offsetWidth)).toBe(settingsWidth);
  expect(await titlePosition()).toEqual(settingsTitle);
  // Cards now uses a centered text heading in its full-width banner.
  await page.goto('/cards/');
  const cardsTitle=page.locator('#cards-heading').getByRole('heading',{name:'Card Library',level:1});
  await expect(cardsTitle).toBeVisible();
  await expect(cardsTitle).toHaveCSS('text-align','center');
  const titleBox=await cardsTitle.boundingBox(),header=await page.locator('.site-header').boundingBox();
  expect(titleBox.x+titleBox.width/2).toBeCloseTo(width/2,0);
  expect(titleBox.y).toBeGreaterThanOrEqual(header.y+header.height);
});

async function expectWhiteMenuIcons(menu){
  const strokes=await menu.locator('svg:visible').evaluateAll(icons=>icons.map(icon=>getComputedStyle(icon).stroke));
  expect([...new Set(strokes)]).toEqual(['rgb(255, 255, 255)']);
}

for(const width of [390,800])test(`compact account menu before and after sign out at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:960});
  let user={id:'admin',username:'Reader',isAdmin:true};
  await page.route('**/api/auth/session',r=>r.fulfill({json:{user}}));
  await page.route('**/api/forum?view=alerts',r=>r.fulfill({json:{messages:1,notifications:123}}));
  await page.route('**/api/auth/logout',r=>{user=null;return r.fulfill({json:{}});});
  await page.goto('/arena/');
  const toggle=page.locator('#nav-toggle');
  await expect(toggle).toBeVisible();
  const toggleIcon=()=>toggle.evaluate(el=>getComputedStyle(el,'::before').backgroundImage);
  const hamburger=await toggleIcon();
  expect(hamburger).toContain('image/svg+xml');
  const menu=page.locator('#account-nav-actions');
  const sections=page.locator('#ocg-section-links');
  await toggle.click();
  await expect(sections).toBeVisible();
  await expect(menu.locator('.account-dropdown-panel')).toBeHidden();
  expect(await toggleIcon()).not.toBe(hamburger);
  await menu.locator('summary#account-nav').click();
  await expect(sections).toBeHidden();
  await expect(menu.locator('.account-dropdown-panel')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  expect(await toggleIcon()).toBe(hamburger);
  const links=menu.locator('#community-nav-alerts a');
  await expect(links).toHaveCount(4);
  await expectRulesShortcut(menu);
  await expect(links.locator('.account-badge')).toHaveText(['1','123']);
  const rows=await links.evaluateAll(items=>items.map(el=>el.getBoundingClientRect().top));
  expect(new Set(rows).size).toBe(width===800?1:2);
  expect(await links.evaluateAll(items=>items.every(el=>el.clientHeight>=44 && el.scrollWidth<=el.clientWidth))).toBe(true);
  expect(rows[0]).toBe(rows[1]);
  expect(rows[2]).toBe(rows[3]);
  const profile=await menu.locator('.account-menu-profile').boundingBox();
  await expect(menu.locator('a[href="/mail/"]')).toHaveCount(0);
  const settings=await menu.getByRole('link',{name:'Settings',exact:true}).boundingBox();
  expect(settings.x).toBeCloseTo(profile.x+profile.width,1);
  expect(settings.y+settings.height/2).toBeCloseTo(profile.y+profile.height/2,0);

  const admin=menu.getByRole('link',{name:'Admin',exact:true});
  const signOut=menu.getByRole('button',{name:'Sign Out',exact:true});
  const shortcuts=await menu.locator('#community-nav-alerts').boundingBox();
  if(width===800){
    expect(shortcuts.height).toBe(75);
    expect(await links.locator('svg').evaluateAll(icons=>icons.map(icon=>icon.getBoundingClientRect().width))).toEqual([20,20,20,20]);
  }else{
    const dividers=menu.locator('#community-nav-alerts a:nth-child(even)');
    expect(await dividers.evaluateAll(cells=>cells.map(cell=>{
      const line=getComputedStyle(cell,'::before');
      return line.content!=='none' && line.top==='0px' && line.bottom==='0px';
    }))).toEqual([true,true]);
  }
  const compact=async control=>{
    await expect(control.locator('svg')).toBeVisible();
    const box=await control.boundingBox();
    expect(box.width).toBeLessThan(100);
    expect(box.height).toBe(44);
    await expect(control).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    expect(await control.evaluate(el=>getComputedStyle(el,'::before').content)).toBe('none');
    return control.evaluate(el=>getComputedStyle(el).padding);
  };
  const padding=await compact(admin);
  expect(await compact(signOut)).toBe(padding);
  await expectWhiteMenuIcons(menu);
  const adminButton=await admin.boundingBox();
  expect(adminButton.y).toBeGreaterThanOrEqual(shortcuts.y+shortcuts.height);
  expect((await signOut.boundingBox()).y).toBe(adminButton.y);
  await signOut.click();
  const signIn=menu.getByRole('link',{name:'Sign In',exact:true});
  await expect(signIn).toHaveAttribute('href','/account/');
  await expect(menu.locator('a[href="/mail/"]')).toHaveCount(0);
  await expect(links).toHaveCount(0);
  // The signed-out action is a separate angled button beside the hamburger.
  await expect(signIn.locator('svg')).toBeVisible();
  await expect(signIn).toHaveCSS('background-color','rgb(52, 54, 63)');
  await expect(signIn).toHaveCSS('clip-path',/^polygon\(/);
  await expect(signIn).toHaveCSS('padding-inline-start',width===800?'26px':'14px');
  await expect(signIn).toHaveCSS('height',width===800?'45px':'38px');
  expect(await signIn.evaluate(el=>getComputedStyle(el,'::before').content)).toBe('none');
  await expectWhiteMenuIcons(menu);
  const button=await signIn.boundingBox(),footer=await menu.boundingBox();
  expect(button.x+button.width).toBeCloseTo(footer.x+footer.width,0);
  expect(button.x+button.width).toBeLessThanOrEqual((await toggle.boundingBox()).x);
  expect(await signIn.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
});

test('account menu and settings show short staff labels without giving moderators admin controls',async({page})=>{
  await page.setViewportSize({width:1280,height:800});
  const user={id:'staff',username:'reader',displayName:'Reader',memberId:'profile'};
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
  await page.route('**/api/forum?view=alerts',route=>route.fulfill({json:{messages:0,notifications:0}}));
  for(const [isAdmin,isModerator,label] of [[true,false,'ADMIN'],[false,true,'MOD'],[false,false,'Member']]){
    Object.assign(user,{isAdmin,isModerator});
    await page.goto('/account/');
    await expect(page.locator('.settings-identity p')).toHaveText(label==='Member'?'@reader':'@reader · '+label);
    await page.locator('summary#account-nav').click();
    await expect(page.locator('.account-menu-profile small')).toHaveText(label);
    await expect(page.locator('.account-menu-admin')).toHaveCount(isAdmin?1:0);
    await expect(page.locator('.settings-shortcuts a[href="/forums/admin/"]')).toHaveCount(isAdmin?1:0);
  }
});

test('desktop account menu keeps alerts in the header and uses plain action rows',async({page})=>{
  await page.setViewportSize({width:1280,height:800});
  let user={id:'admin',username:'Reader',memberId:'test-id',isAdmin:true};
  await page.route('**/api/auth/session',r=>r.fulfill({json:{user}}));
  await page.route('**/api/forum?view=alerts',r=>r.fulfill({json:{messages:1,notifications:123}}));
  await page.route('**/api/auth/logout',r=>{user=null;return r.fulfill({json:{}});});
  await page.goto('/arena/');
  const menu=page.locator('#account-nav-actions'),trigger=menu.locator('summary');
  const panel=menu.locator('.account-dropdown-panel'),icons=menu.locator('.account-shortcuts a');
  await expect(trigger).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(icons.locator('.account-badge')).toHaveText(['123','1']);
  await expect(icons.first()).toHaveAttribute('href','/forums/#notifications');
  await expect(icons.last()).toHaveAttribute('href','/forums/#messages');
  await trigger.hover();
  await expect(trigger).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await trigger.click();
  await expect(panel.locator('small')).toHaveText('ADMIN');
  const links=panel.locator('#community-nav-alerts a');
  await expect(links).toHaveText(['Profile','Edit Profile','Account Settings','Followed Topics','Forum Search','Rules']);
  await expectWhiteMenuIcons(menu);
  await expect(links.nth(1)).toHaveAttribute('href','/account/#community-profile');
  await expect(links.nth(3)).toHaveAttribute('href','/forums/#followed');
  const admin=panel.getByRole('link',{name:'Admin',exact:true});
  const signOut=panel.getByRole('button',{name:'Sign Out'});
  await expect(admin).toHaveAttribute('href','/admin/');
  for(const row of [admin,signOut]){
    await expect(row.locator('svg')).toBeVisible();
    expect(await row.evaluate(el=>getComputedStyle(el,'::before').content)).toBe('none');
  }
  const [left,right]=await Promise.all([admin.boundingBox(),signOut.boundingBox()]);
  expect(right.y).toBeCloseTo(left.y,1);
  expect(right.x).toBeGreaterThanOrEqual(left.x+left.width-0.1);
  await expect(signOut).toHaveCSS('justify-content','flex-end');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(panel).toBeHidden();
  await trigger.click();
  await signOut.click();
  const signIn=menu.getByRole('link',{name:'Sign In'});
  await expect(signIn).toHaveAttribute('href','/account/');
  await expectWhiteMenuIcons(menu);
  expect(await signIn.evaluate(el=>getComputedStyle(el,'::before').backgroundColor)).toBe('rgb(85, 91, 100)');
  await expect(menu.locator('.account-shortcuts,.account-dropdown')).toHaveCount(0);
});

for(const viewport of [{width:320,height:740},{width:390,height:844},{width:440,height:858},{width:844,height:390},{width:1440,height:900}])
test(`continuous mat, brush intro and external scouter at ${viewport.width}px`,async({page},testInfo)=>{
  await page.setViewportSize(viewport);
  await page.goto('/arena/');await page.locator('#open-practice').click();await page.selectOption('#arena-format','z');await page.locator('#practice').click();
  await page.clock.install({time:new Date('2026-12-09T11:59:00Z')});await page.clock.pauseAt(new Date('2026-12-09T12:00:00Z'));
  await page.locator('#start-practice-match').click();await page.clock.runFor(700);
  const intro=page.locator('#arena-matchup');await expect(intro).toBeVisible();
  const introBounds = await intro.boundingBox(), matBounds = await page.locator('.shared-playmat').boundingBox();
  for (const key of ['x','y','width','height']) expect(Math.abs(introBounds[key]-matBounds[key])).toBeLessThan(2);
  for(const banner of await intro.locator('.matchup-banner').all()){
    expect(await banner.evaluate(el=>getComputedStyle(el,'::after').maskImage)).toContain('matchup-purple.webp');
    expect(await banner.evaluate(el=>getComputedStyle(el,'::before').content)).toBe('none');
    expect(await banner.evaluate(el=>getComputedStyle(el,'::after').backgroundImage)).toContain(await banner.evaluate(el=>el.classList.contains('matchup-self')?'rgb(22, 89, 201)':'rgb(197, 27, 50)'));
    const avatar=banner.locator('.character-avatar');
    expect(await avatar.evaluate(el=>getComputedStyle(el,'::before').content)).toBe('none');
    expect(await avatar.evaluate(el=>getComputedStyle(el,'::after').content)).toBe('none');
  }
  await intro.screenshot({path:testInfo.outputPath(`matchup-brush-${viewport.width}.png`),animations:'disabled'});
  for(const [i,name] of (await intro.locator('.matchup-banner strong').all()).entries()){
    const barName=page.locator('.player-badge .player-name').nth(i);
    await expect(name).toHaveCSS('text-transform','none');
    expect(await name.innerText()).toBe(i===0?'Computer':'Kaoxt');
    const type=el=>{const s=getComputedStyle(el);return [s.fontFamily,s.fontWeight,s.fontStyle,s.letterSpacing]};
    expect(await name.evaluate(type)).toEqual(await barName.evaluate(type));
    await expect(name).toHaveCSS('font-family',/^["']?Teko/);
    await expect(name).toHaveCSS('font-style','normal');
    await expect(name).toHaveCSS('-webkit-text-stroke-width','0px');
    const labelShadow=await intro.locator('.matchup-banner > span').nth(i).evaluate(el=>getComputedStyle(el).textShadow);
    expect(labelShadow).not.toBe('none');
    await expect(name).toHaveCSS('text-shadow',labelShadow);
    expect(await page.evaluate(()=>document.fonts.check('600 17px Teko'))).toBe(true);
    await expect(name).toHaveCSS('color','rgb(255, 255, 255)');
    expect(await name.evaluate(el=>Math.abs(el.clientHeight-parseFloat(getComputedStyle(el).lineHeight)))).toBeLessThan(1);
  }
  await page.clock.runFor(2500);await expect(intro).toBeHidden();await page.clock.resume();
  await expect(page.locator('#arena-draw-layer')).toBeHidden();
  const mat=page.locator('.shared-playmat'),hand=page.locator('#hand');
  await expect(mat.locator('#hand .card')).toHaveCount(3);
  await expect(page.locator('#arena-draw-layer')).toBeHidden();
  const m=await mat.boundingBox(),h=await hand.boundingBox();
  expect(h.y+h.height).toBeLessThan(m.y+m.height);
  expect(h.x).toBeGreaterThanOrEqual(m.x);
  expect(h.x+h.width).toBeLessThanOrEqual(m.x+m.width+1);
  expect(await mat.evaluate(el=>getComputedStyle(el,'::after').backgroundImage)).toContain('oxblood-mat.webp');
  expect(await page.locator('.empty-cover').first().evaluate(el=>getComputedStyle(el).borderStyle)).toBe('solid');
  await expect(page.locator('#hand-title')).toHaveCount(0);
  await expect(page.locator('.arena-dock .zone-label')).toHaveCount(6);
  for(const count of await page.locator('.arena-dock .zone-label').all()){
    await expect(count).toBeVisible();
    await expect(count).toHaveText(/^\d+$/);
    expect(await count.evaluate(el=>getComputedStyle(el).fontFamily)).toContain('Arena Battle Numerals');
  }
  await expect(mat.locator('[data-zone=deck] [data-pile-count]:visible')).toHaveText(['50','47']);
  await page.evaluate(()=>document.fonts.ready);
  expect(await page.evaluate(()=>document.fonts.check('20px "Arena Battle Numerals"'))).toBe(true);
  await expect(page.locator('[id^=arena-level-]')).toHaveCount(0);
  for(const badge of await page.locator('.player-badge').all()){
    await expect(badge.locator('.hand-size')).toHaveText(/^\d+$/);
    await expect(badge.locator('.hand-count-icon')).toBeVisible();
    await expect(badge.locator('.anger-readout')).toHaveText(/^\d+$/);
    const b=await badge.boundingBox(),stats=await badge.locator('.badge-stats').boundingBox();
    expect(b.height).toBeLessThanOrEqual(viewport.width<=440?35:43);
    expect(await badge.locator('.player-name').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(viewport.width<=440?17:22);
    expect(stats.x-b.x).toBeGreaterThanOrEqual(11);
    expect(b.x+b.width-stats.x-stats.width).toBeGreaterThanOrEqual(11);
    const rim=await mat.evaluate(el=>parseFloat(getComputedStyle(el,'::after').bottom));
    const opponent=await badge.evaluate(el=>el.closest('.player-field').classList.contains('opponent'));
    if(!opponent){
      const portrait=await badge.locator('.character-avatar').boundingBox();
      expect(h.x>=b.x+b.width || h.y+h.height<=Math.min(b.y,portrait.y)+1).toBe(true);
      if(viewport.width===440) expect(h.x).toBeGreaterThan(b.x+b.width);
    }
    const frame=await mat.boundingBox();
    const horizontal=opponent?frame.x+frame.width-b.x-b.width:b.x-frame.x;
    const vertical=opponent?b.y-frame.y:frame.y+frame.height-b.y-b.height;
    expect(Math.abs(horizontal-rim)).toBeLessThan(1);
    expect(Math.abs(vertical-rim)).toBeLessThan(1);
  }
  for(const pointer of await page.locator('#board .scouter-pointer').all()){
    expect(await pointer.evaluate(el=>el.getBoundingClientRect().left>el.closest('.card').getBoundingClientRect().right)).toBe(true);
    expect(await pointer.evaluate(el=>getComputedStyle(el.closest('.card')).overflow)).toBe('visible');
  }
  await mat.screenshot({path:testInfo.outputPath(`playmat-${viewport.width}.png`)});
  await page.locator('.player-field:not(.opponent) [data-zone=mp] .card').click();
  const scouter=page.locator('#card-zoom .card-object > #card-zoom-scouter');
  await expect(scouter.locator('.scouter-pointer')).toBeVisible();
  expect(await scouter.locator('.scouter-pointer').evaluate(el=>el.getBoundingClientRect().left>el.closest('.card-object').querySelector('img').getBoundingClientRect().right)).toBe(true);
  await page.getByRole('button',{name:'Close enlarged card',exact:true}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('level arrows browse either MP stack outside the card without changing the match',async({page})=>{
  await page.goto('/arena/');
  await page.locator('#open-practice').click();
  await page.locator('#practice').click();
  const dialog=page.locator('#card-zoom'), art=dialog.locator('#card-zoom-image');
  const previous=dialog.getByRole('button',{name:'Previous level'});
  const next=dialog.getByRole('button',{name:'Next level'});
  const saved=()=>page.evaluate(()=>sessionStorage.getItem('score-arena-session-v1'));
  const before=await saved();
  for(const [owner,width] of [[0,320],[1,1440]]){
    await page.setViewportSize({width,height:844});
    await page.locator('#board [data-card^="'+owner+':mp:"]').click();
    await expect(previous).toBeDisabled();
    await expect(dialog.locator('.personality-scouter')).toBeVisible();
    await next.click();
    await expect(dialog).toHaveAccessibleName(/Level 2 of 4/);
    await expect(art).toHaveAttribute('src',owner ? /saiyan-174-vegeta/ : /saiyan-159-goku/);
    await expect(dialog.locator('.personality-scouter,[data-card-action]')).toHaveCount(0);
    const [left,card,right]=await Promise.all([previous,art,next].map(el=>el.boundingBox()));
    expect(left.x).toBeGreaterThanOrEqual(0);
    expect(left.x+left.width).toBeLessThanOrEqual(card.x);
    expect(right.x).toBeGreaterThanOrEqual(card.x+card.width);
    expect(right.x+right.width).toBeLessThanOrEqual(width);
    await next.press('ArrowRight');
    await next.click();
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(dialog).toHaveAccessibleName(/Level 3 of 4/);
    await dialog.getByRole('button',{name:'View All Levels'}).click();
    await page.locator('#pile-dialog [data-mp-preview="'+owner+':0"]').click();
    await expect(previous).toBeDisabled();
    await expect(dialog.locator('.personality-scouter')).toBeVisible();
    await page.locator('#close-card-zoom').click();
  }
  expect(await saved()).toBe(before);
  await page.locator('#board [data-card^="0:mastery:"]').click();
  await expect(dialog.locator('.level-arrow:visible')).toHaveCount(0);
});

// A keypress can run while the lobby is still inert. Wait for Playtest to
// become visible before using the keyboard to open the practice dialog.
async function openPracticeDialog(page) {
  const trigger=page.locator('#open-practice');
  await expect(trigger).toBeVisible();
  await trigger.press('Enter');
  await expect(page.locator('#practice')).toBeVisible();
}

async function openPracticeTable(page) {
  await page.goto('/arena/');
  await openPracticeDialog(page);
  await page.selectOption('#arena-format','z');
  await page.locator('#practice').press('Enter');
  await expect(page.locator('#start-practice-match')).toBeVisible();
}

test('Arena refresh keeps the lobby inert until the saved deck, tables and chat are ready',async({page},info)=>{
  await page.setViewportSize({width:800,height:1100});
  const script=Promise.withResolvers(),chat=Promise.withResolvers();
  const deck={...practiceDeck(),id:'saved',name:'My saved deck',senseiDeck:[]};
  await page.route('**/api/decks',r=>r.fulfill({json:{data:{decks:[deck]}}}));
  await page.route('**/api/rooms',r=>r.fulfill({json:{tables:[]}}));
  await page.route('**/api/arena-lobby',async r=>{
    await chat.promise;
    await r.fulfill({json:{online:2,signedIn:true,canPost:true,members:[],messages:[]}});
  });
  await page.route('**/app.js*',async r=>{await script.promise;await r.continue();});
  const loading=page.getByRole('status',{name:'Loading Arena'}),lobby=page.locator('#lobby');
  await page.goto('/arena/',{waitUntil:'commit'});
  try {
    await expect(loading).toBeVisible();
    await expect(lobby).toBeHidden();
    await expect(lobby).toHaveJSProperty('inert',true);
    await expect(page.locator('#lobby-deck-name')).toBeHidden();
    await page.screenshot({path:info.outputPath('arena-loading.png')});
    script.resolve();
    await expect(page.locator('#lobby-deck-name')).toHaveText(deck.name);
    await expect(page.locator('#tables-status')).toContainText('No open tables');
    await expect(loading).toBeVisible();
    await expect(lobby).toBeHidden();
  } finally {script.resolve();chat.resolve();}
  await expect(loading).toHaveCount(0);
  await expect(lobby).toBeVisible();
  await expect(lobby).toHaveJSProperty('inert',false);
  await expect(page.locator('#lobby-online')).toHaveText('2 online');
  await expect(page.locator('#lobby-deck-name')).toHaveText(deck.name);
});

test('Arena offers a reload on a failed module and keeps Playtest available if chat stalls',async({page})=>{
  const chat=Promise.withResolvers();
  // Block both the preload and any browser retry until the user reloads.
  await page.route('**/arena-lobby-chat.js*',r=>r.abort());
  await page.route('**/api/arena-lobby',async r=>{await chat.promise;await r.abort().catch(()=>{});});
  await page.goto('/arena/');
  const retry=page.getByRole('button',{name:'Try again'});
  await expect(retry).toBeVisible();
  await expect(page.locator('#lobby')).toBeHidden();
  await page.unroute('**/arena-lobby-chat.js*');
  await retry.click();
  try {
    await expect(page.locator('#open-practice')).toBeVisible({timeout:10000});
    await page.locator('#open-practice').click();
    await expect(page.locator('#practice')).toBeVisible();
  } finally {chat.resolve();}
});

test('Arena waits for the account before loading any backs and updates the deck thumbnail and the board',async({page})=>{
  const classic='/assets/score-dbz-shenron-r02.webp';
  const standard='/assets/dragon-ball-online-card-back.webp?v=burnt-red-1';
  const requests=[];
  page.on('request',request=>{
    const url=new URL(request.url());
    if([classic,standard.split('?')[0]].includes(url.pathname))requests.push(url.pathname);
  });
  const session=Promise.withResolvers();
  await page.route('**/api/auth/session',async route=>{
    await session.promise;
    await route.fulfill({json:{user:{username:'player',cardView:'classic'}}});
  });
  await page.goto('/arena/',{waitUntil:'domcontentloaded'});
  const thumbnail=page.locator('.deck-face [data-arena-back]');
  await expect(page.locator('.lobby-banner [data-arena-back]')).toHaveCount(0);
  expect(await thumbnail.getAttribute('src')).toBeNull();
  expect(requests).toEqual([]);
  session.resolve();
  await expect(thumbnail).toHaveAttribute('src',classic);
  await thumbnail.evaluate(img=>img.decode());
  expect(requests).toEqual([classic]);
  await openPracticeDialog(page);
  await page.locator('#practice').press('Enter');
  await expect(page.locator('#start-practice-match')).toBeVisible();
  for(const [view,src] of [['classic',classic],['v3',standard],['classic',classic]]){
    await page.evaluate(view=>{
      document.documentElement.dataset.cardView=view;
      window.dispatchEvent(new Event('dragon:card-view-change'));
    },view);
    await expect(thumbnail).toHaveAttribute('src',src);
    await expect(page.locator('#arena-play-reveal-back img')).toHaveAttribute('src',src);
    await expect(page.locator('#board .hand-count-icon').first()).toHaveAttribute('src',src);
    const decks=page.locator('#board .life-deck-stack');
    await expect(decks).toHaveCount(2);
    for(const deck of await decks.all())expect(await deck.evaluate(el=>getComputedStyle(el,'::before').backgroundImage)).toContain(src);
  }
});

test('a wide Score Hi-Tech and its scouter share the Arena dock slot when switching editions',async({page})=>{
  const id='majin-buu-160-goku';
  await page.route('**/cards/card-view.js*',async route=>{
    const response=await route.fetch();
    const body=(await response.text()).replace('const extraRestorations=new Set([]);',
      'const extraRestorations=new Set(["'+id+'"]);');
    await route.fulfill({response,body});
  });
  await page.setViewportSize({width:390,height:844});
  await openPracticeTable(page);
  await page.evaluate(async id=>{
    const {catalog}=await import('/cards/catalog.js');
    const key='score-arena-session-v1',saved=JSON.parse(sessionStorage.getItem(key));
    saved.game.players[0].personalities[0]={...catalog.find(c=>c.id===id),uid:crypto.randomUUID()};
    sessionStorage.setItem(key,JSON.stringify(saved));
  },id);
  await page.reload();
  const mp=page.locator('#board [data-card^="0:mp:"]');
  await expect(mp.locator('.personality-scouter')).toBeVisible();
  for(const view of ['classic','v3']){
    await page.evaluate(view=>{
      document.documentElement.dataset.cardView=view;
      window.dispatchEvent(new Event('dragon:card-view-change'));
    },view);
    await expect(mp.locator('img')).toHaveAttribute('src',view==='classic'?/\/restored\/majin-buu-160-goku/:/\/cards\/majin-buu-160-goku/);
    const [image,overlay]=await Promise.all([mp.locator('img').boundingBox(),mp.locator('.personality-scouter').boundingBox()]);
    for(const key of ['x','y','width','height'])expect(Math.abs(image[key]-overlay[key])).toBeLessThan(1);
    expect(image.width/image.height).toBeCloseTo(view==='classic'?7/5:5/7,1);
  }
});

for(const width of [390,1440])test(`scouter follows the displayed Score and V3 artwork on the mat and in zoom at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await openPracticeTable(page);
  await page.evaluate(async()=>{
    const {catalog}=await import('/cards/catalog.js');
    const key='score-arena-session-v1',saved=JSON.parse(sessionStorage.getItem(key));
    const [self,opponent]=saved.game.players;
    self.stages=10;
    const gt=catalog.find(c=>c.id==='baby-101-baby-gohan');
    opponent.personalities[0]={...gt,uid:crypto.randomUUID(),maxStages:16};
    opponent.stages=16;
    sessionStorage.setItem(key,JSON.stringify(saved));
  });
  await page.reload();
  const goku=page.locator('#board [data-card^="0:mp:"]'),gt=page.locator('#board [data-card^="1:mp:"]');
  const zoom=page.locator('#card-zoom .card-object');
  // Compare painted coordinates in the card's own frame, before board perspective or zoom tilt.
  async function checkRow(container,art,stages,centerX,centerY,boxWidth,boxHeight){
    await expect(container.locator('img').first()).toHaveAttribute('src',art);
    const svg=container.locator('.personality-scouter');
    await expect(svg).toBeVisible();
    await expect(svg).toHaveAttribute('aria-label',new RegExp('Scouter: '+stages+' stages'));
    const row=await svg.evaluate(el=>{
      const box=el.querySelector('.scouter-row').getBBox(),pointer=el.querySelector('.scouter-pointer').getBBox();
      const {width,height}=el.viewBox.baseVal;
      return {x:(box.x+box.width/2)*1060/width,y:(box.y+box.height/2)*1484/height,
        width:box.width*1060/width,height:box.height*1484/height,pointerY:(pointer.y+pointer.height/2)*1484/height};
    });
    expect(Math.abs(row.x-centerX)).toBeLessThan(5);
    expect(Math.abs(row.y-centerY)).toBeLessThan(4);
    expect(Math.abs(row.width-boxWidth)).toBeLessThan(5);
    expect(Math.abs(row.height-boxHeight)).toBeLessThan(4);
    expect(row.pointerY).toBeCloseTo(row.y,1);
  }
  const changeView=view=>page.evaluate(view=>{
    document.documentElement.dataset.cardView=view;
    window.dispatchEvent(new Event('dragon:card-view-change'));
  },view);
  await goku.click();
  for(const view of ['classic','v3']){
    await changeView(view);
    for(const container of [goku,zoom]){
      if(view==='classic')await checkRow(container,/\/restored\/saiyan-158-goku/,10,894,190,216,82);
      else await checkRow(container,/\/cards\/saiyan-158-goku/,10,930,176,226,54);
    }
  }
  await page.locator('#close-card-zoom').click();
  await gt.click();
  await changeView('classic');
  // No Score restoration exists for this 17-row card. Its V3 rail must stay in place.
  for(const container of [gt,zoom])await checkRow(container,/\/cards\/baby-101-baby-gohan/,16,930,167,226,36);
});

test('phase and combat banners share one size and stay centered on the field divider',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await openPracticeTable(page);
  for(const [width,height] of [[320,740],[575,1024],[844,390],[1440,900]]){
    await page.setViewportSize({width,height});
    const {seam,banners}=await page.evaluate(async()=>{
      const {setupTurnNotices}=await import('/arena-turn-flow.js');
      const notices=setupTurnNotices(()=>null);
      let game={status:'playing',matchId:'layout',turn:0,turnNumber:1,version:0,phase:'Draw',
        players:[{name:'Player'},{name:'Opponent'}]};
      const sync=patch=>{
        game={...game,...patch,version:game.version+1};
        notices.sync(game,0);
        notices.presentPhase();
      };
      const measure=element=>{
        const {x,y,width,height}=element.getBoundingClientRect();
        return {cx:x+width/2,cy:y+height/2,width,height};
      };
      const seam=measure(document.querySelector('.mat-controls'));
      const emblem=()=>getComputedStyle(document.querySelector('#board .player-field.opponent'),'::after');
      const classic=emblem().backgroundImage;
      const banners=[];
      const capture=()=>{
        const notice=document.querySelector(':is(#arena-phase-notice,#arena-combat-notice):not([hidden])');
        const title=notice.querySelector('strong');
        banners.push({center:emblem().visibility,art:measure(notice.querySelector('svg,.combat-notice-stamp')),
          title:measure(title),font:getComputedStyle(title).fontSize});
      };
      sync({});
      sync({phase:'Planning'});capture();
      sync({phase:'Power Up'});capture();
      sync({phase:'Declare'});
      sync({phase:'Combat',combatDeclared:true});capture();
      notices.reset();
      sync({});
      sync({lastPlay:{version:game.version+1,uid:'energy',cue:{kind:'attack'}},
        pendingAttack:{uid:'energy',owner:0,from:'hand',label:'Energy attack',name:'A long attack name that wraps on narrow screens'}});
      if (!document.getElementById('arena-combat-notice').hidden) throw Error('An attack must go straight to its card');
      notices.reset();
      if (!classic.includes('center-line.svg') || !classic.includes('dragon-ball-online-logo.webp') ||
          emblem().visibility!=='visible' || emblem().backgroundImage!==classic) {
        throw Error('The Classic divider and center logo should return after an announcement');
      }
      return {seam,banners};
    });
    expect(banners[0].art.width).toBeGreaterThan(0);
    for(const {art,title,font,center} of banners){
      expect(center).toBe('hidden');
      for(const box of [art,title]){
        expect(Math.abs(box.cx-seam.cx)).toBeLessThan(1);
        expect(Math.abs(box.cy-seam.cy)).toBeLessThan(1);
      }
      expect(art.width).toBeCloseTo(banners[0].art.width,0);
      expect(art.height).toBeCloseTo(banners[0].art.height,0);
      expect(font).toBe(banners[0].font);
    }
  }
});

for(const width of [390,844,1440])test(`phase titles follow the draw and leave controls and Life Deck counts clear at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:width===844?390:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await openPracticeTable(page);
  const counts=page.locator('[data-zone=deck] [data-pile-count]:visible');
  const matLayers=()=>page.locator('#board .player-field.opponent').evaluate(field=>getComputedStyle(field,'::after').backgroundSize);
  const idleLayers=await matLayers();
  await expect(counts).toHaveText(['50','50']);
  const notice=page.locator('#arena-phase-notice');
  await page.clock.install({time:new Date('2026-12-09T11:59:00Z')});
  await page.clock.pauseAt(new Date('2026-12-09T12:00:00Z'));
  await page.locator('#start-practice-match').click();
  await page.clock.runFor(1500);
  await expect(notice).toHaveText('Your Turn');
  await expect(notice).toHaveAttribute('data-side','self');
  expect(await matLayers()).toMatch(/^0px 0px, 100% 100%$/);
  await expect(notice.locator('use')).toHaveAttribute('href',/#turn$/);
  await expect(page.locator('.turn-commands > [role=status]')).toHaveCSS('opacity','0');
  await expect(notice).toHaveCSS('pointer-events','none');
  await expect(notice).toHaveCSS('animation-name','none');
  await expect(counts).toHaveText(['50','50']);
  await page.clock.runFor(900);
  await expect(notice).toHaveText('Draw Step');
  await expect(notice).toBeVisible();
  await page.clock.runFor(900);
  await expect(page.locator('#turn-bar .phase-name')).toHaveText('Planning');
  await expect(counts).toHaveText(['50','47']);
  await expect(notice).toBeHidden();
  expect(await matLayers()).toBe(idleLayers);
  await page.clock.runFor(600);
  await expect(notice).toHaveText('Planning Phase');
  await expect(notice).toBeVisible();
  await expect(notice).toHaveCSS('animation-name','none');
  await expect(notice.locator('use')).toHaveAttribute('href',/#planning$/);
  const title=await notice.locator('strong').boundingBox();
  const badges=page.locator('[data-pile-count]:visible');
  await expect(badges).toHaveCount(6);
  for(const target of [...await badges.all(),page.locator('.turn-commands')]){
    const box=await target.boundingBox();
    expect(title.x+title.width<=box.x || box.x+box.width<=title.x ||
      title.y+title.height<=box.y || box.y+box.height<=title.y).toBe(true);
  }
  await page.clock.runFor(1000);
  await expect(notice).toBeHidden();
  await page.reload();
  await expect(page.locator('#turn-bar .phase-name')).toHaveText('Planning');
  await expect(notice).toBeHidden();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('#turn-bar button').click();
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText('Power Up Step');
  await expect(notice.locator('use')).toHaveAttribute('href',/#power$/);
  await expect(notice).toHaveCSS('animation-name','phase-stamp');
  await page.clock.runFor(1000);
  await expect(notice).toHaveText('Declare Step');
  await expect(notice).toBeVisible();
  await expect(page.locator('#turn-bar .phase-name')).toHaveText('Declare');
  if(width < 900) {
    const banner=await notice.boundingBox();
    const commands=await page.locator('.turn-commands').boundingBox();
    expect(banner.x+banner.width).toBeLessThan(commands.x);
  }
  await page.clock.runFor(900);
  await expect(notice).toBeHidden();
  await expect(counts).toHaveText(['50','47']);
});

test('turn changes precede the draw once, even on the other seat and during a fast update',async({page})=>{
  await openPracticeTable(page);
  await page.clock.install({time:new Date('2026-12-09T11:59:00Z')});
  await page.clock.pauseAt(new Date('2026-12-09T12:00:00Z'));
  await page.evaluate(async()=>{
    const {setupTurnNotices}=await import('/arena-turn-flow.js');
    const notices=setupTurnNotices(()=>null);
    let game={status:'playing',matchId:'changes',turn:0,turnNumber:1,version:0,phase:'Rejuvenation',
      players:[{name:'Player'},{name:'Opponent'}]};
    window.transition=(patch,seat=0)=>{
      game={...game,...patch,version:game.version+1};
      notices.sync(game,seat);
      notices.after(()=>notices.presentPhase());
    };
    window.transition({});
    window.transition({turn:1,turnNumber:2,phase:'Draw'});
  });
  const notice=page.locator('#arena-phase-notice');
  await expect(notice).toHaveText('Opponent’s Turn');
  await expect(notice).toHaveAttribute('data-side','opponent');
  await expect(notice.locator('use')).toHaveAttribute('href',/#turn$/);
  const clipped = await notice.locator('svg').evaluate(svg =>
    svg.getAnimations().some(animation => animation.effect.getKeyframes().some(frame => frame.clipPath && frame.clipPath !== 'none')));
  expect(clipped).toBe(false);
  await page.clock.runFor(450);
  await page.evaluate(()=>{window.transition({});window.transition({phase:'Planning'})});
  await page.clock.runFor(500);
  await expect(notice).toHaveText('Draw Step');
  await page.clock.runFor(900);
  await expect(notice).toHaveText('Planning Phase');
  await expect(notice).toHaveAttribute('data-side','opponent');
  await page.clock.runFor(900);
  await expect(notice).toBeHidden();
  await page.evaluate(()=>window.transition({turn:0,turnNumber:3,phase:'Draw'}));
  await expect(notice).toHaveText('Your Turn');
  await page.evaluate(()=>window.transition({},1));
  await expect(notice).toBeHidden();
  await page.clock.runFor(1000);
  await expect(notice).toBeHidden();
});

test('step titles follow each format, skipping folded steps and combat when passed',async({page})=>{
  await openPracticeTable(page);
  const labels=await page.evaluate(async()=>{
    const {setupTurnNotices}=await import('/arena-turn-flow.js');
    const notices=setupTurnNotices(()=>null), phase=document.getElementById('arena-phase-notice');
    const names={};
    const seen=new MutationObserver(()=>{});
    seen.observe(phase.querySelector('strong'),{childList:true});
    for(const format of ['z','gt','expanded']){
      const game={format,status:'playing',matchId:format,turn:0,turnNumber:1,players:[{},{}]};
      names[format]=[];
      for (const [version,step] of ['Planning','Power Up','Declare','Discard','Rejuvenation'].entries()){
        notices.sync({...game,version,phase:step,combatDeclared:step==='Discard'},0);
        notices.presentPhase();
        if(!document.getElementById('arena-combat-notice').hidden) throw Error('Skipped combat must not announce entry');
        if(seen.takeRecords().length) names[format].push(phase.textContent.trim().replace(/\s+/g,' '));
      }
    }
    seen.disconnect();
    notices.reset();
    return names;
  });
  expect(labels.z).toEqual(['Power Up Step','Declare Step','Discard Step','Rejuvenation Step']);
  expect(labels.gt).toEqual(['Power Up Step','Rejuvenation Step']);
  expect(labels.expanded).toEqual(labels.gt);
});

for(const width of [390,1440])test(`phase strip rotates between adjacent steps and stays clear of commands at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await openPracticeTable(page);
  await page.clock.install({time:new Date('2026-12-09T11:59:00Z')});
  await page.clock.pauseAt(new Date('2026-12-09T12:00:00Z'));
  const bar=page.locator('#turn-bar'), strip=bar.locator('.phase-strip');
  const current=strip.locator('.phase-current');
  const steps=strip.locator('.phase-prev,.phase-current,.phase-next');
  const checkFit=async()=>{
    const rect=await strip.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual((await bar.boundingBox()).x-1);
    for(const button of await bar.locator('button:visible').all()){
      expect(rect.x+rect.width).toBeLessThanOrEqual((await button.boundingBox()).x);
    }
  };
  await page.locator('#start-practice-match').click();
  await page.clock.runFor(1500);
  await expect(page.locator('#arena-phase-notice')).toHaveText('Your Turn');
  await expect(current.locator('.phase-name')).toHaveText('Draw');
  await page.clock.runFor(900);
  await expect(page.locator('#arena-phase-notice')).toHaveText('Draw Step');
  await page.clock.runFor(1800);
  await expect(steps).toHaveText(['Draw','Planning','Power Up']);
  await expect(steps.locator('svg use')).toHaveCount(3);
  await expect(strip.locator('[aria-hidden=true]:is(.phase-prev,.phase-next)')).toHaveCount(2);
  await expect(current).toHaveAttribute('aria-current','step');
  await expect(current).toHaveCSS('animation-name','none');
  await checkFit();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await bar.getByRole('button',{name:'Continue',exact:true}).click();
  await expect(current).toHaveCSS('animation-name','phase-center');
  await expect(steps).toHaveText(['Planning','Power Up','Declare']);
  await page.clock.runFor(2000);
  await expect(steps).toHaveText(['Power Up','Declare','Combat']);
  await checkFit();
});

test('desktop hover, fine wheel, keyboard and large hands stay responsive without playing cards',async({page})=>{
  await page.setViewportSize({width:1440,height:900});await page.emulateMedia({reducedMotion:'reduce'});
  await openPracticeTable(page);
  await page.locator('#start-practice-match').click();await expect(page.locator('#arena-matchup')).toBeHidden();
  await expect(page.locator('#hand .card')).toHaveCount(3);
  await page.evaluate(async()=>{
    const {act}=await import('/game.js');const key='score-arena-session-v1',saved=JSON.parse(sessionStorage.getItem(key));
    for(let i=0;i<12;i++)act(saved.game,0,{type:'draw',count:3});sessionStorage.setItem(key,JSON.stringify(saved));
  });
  await page.reload();const hand=page.locator('#hand'),cards=hand.locator('.card');await expect(cards).toHaveCount(39);
  await hand.scrollIntoViewIfNeeded();
  await cards.nth(12).focus();await page.keyboard.press('ArrowRight');await expect(cards.nth(13)).toBeFocused();
  const slot=hand.locator('.hand-slot').nth(12),box=await slot.boundingBox();
  const next = await hand.locator('.hand-slot').nth(13).boundingBox();
  await page.mouse.move((box.x+next.x)/2,box.y+box.height/2);
  await expect.poll(()=>cards.nth(12).evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a)).toBeGreaterThan(1.035);
  const before=await hand.evaluate(el=>el.scrollLeft);
  for(let i=0;i<8;i++)await page.mouse.wheel(0,8);
  await expect.poll(()=>hand.evaluate(el=>el.scrollLeft)).toBeGreaterThan(before+20);
  expect(await hand.locator('[data-hand-near]').count()).toBeLessThan(39);
  await cards.nth(13).focus();await page.keyboard.press('Home');await expect(cards.first()).toBeFocused();
  await expect.poll(()=>hand.evaluate(el=>el.scrollLeft)).toBeLessThan(2);
  await page.keyboard.press('End');await expect(cards.last()).toBeFocused();
  await expect.poll(()=>cards.last().evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a)).toBeGreaterThan(1.035);
  await expect(page.locator('#card-zoom')).toBeHidden();await expect(page.locator('#arena-play-target')).toBeHidden();await expect(cards).toHaveCount(39);
});

for(const viewport of [{width:320,height:740},{width:390,height:844},{width:844,height:390},{width:1440,height:900}])
test(`deliberate play target, compact log and controls at ${viewport.width}px`,async({page},testInfo)=>{
  await page.setViewportSize(viewport);await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/arena/');await page.locator('#open-practice').click();await page.selectOption('#arena-format','z');await page.locator('#practice').press('Enter');await page.locator('#start-practice-match').click();await expect(page.locator('#arena-matchup')).toBeHidden();
  await expect(page.locator('#hand .card')).toHaveCount(3);
  await expect(page.locator('#turn-bar')).toContainText('Planning');
  await page.evaluate(async()=>{
    const {catalog}=await import('/cards/catalog.js'), key='score-arena-session-v1', saved=JSON.parse(sessionStorage.getItem(key));
    saved.game.players[0].zones.hand=Array.from({length:3},()=>({...catalog.find(c=>c.id==='frieza-013-empowerment'),uid:crypto.randomUUID()}));
    sessionStorage.setItem(key,JSON.stringify(saved));
  });
  await page.reload();await expect(page.locator('#hand .card')).toHaveCount(3);
  await expect(page.locator('.player-field:not(.opponent) .player-badge #arena-anger-0 > strong')).toHaveText('0');
  // Empty rows keep only the same clearance on phones and tablets as on desktop.
  const fields=page.locator('#board .free-table');
  await expect(fields).toHaveCount(2);
  for(const field of await fields.all())await expect(field).toHaveCSS('height','2px');
  const handLabel=page.locator('.player-field:not(.opponent) .hand-size');
  expect(await handLabel.evaluate(el=>getComputedStyle(el).color)).toBe('rgb(255, 255, 255)');
  expect(Number(await handLabel.evaluate(el=>getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(700);
  await page.emulateMedia({reducedMotion:'no-preference'});
  const hand=page.locator('#hand'),card=hand.locator('.card').nth(1),target=page.locator('#arena-play-target');
  const beginDrag=async()=>{
    await hand.evaluate(el=>el.scrollIntoView({block:'end',behavior:'instant'}));
    const r=await card.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y-45,{steps:5});
    await expect(target).toBeVisible();
    // The floating card must follow the pointer even when a later theme stylesheet applies.
    const ghost=page.locator('.drag-ghost');
    await expect.poll(()=>ghost.evaluate((el,point)=>{
      const bounds=el.getBoundingClientRect();
      return Math.hypot(bounds.x+bounds.width/2-point.x,bounds.y+bounds.height/2-point.y);
    },{x,y:y-45})).toBeLessThan(3);
    return target.boundingBox();
  };
  let box=await beginDrag(),handBox=await hand.boundingBox();
  expect(box.y+box.height).toBeLessThanOrEqual(handBox.y-12);
  expect(box.width).toBeLessThanOrEqual(620.1);expect(box.height).toBeLessThanOrEqual(340.1);
  const handRow=await page.locator('.player-hand').boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(Math.min(620,handRow.width)-1);
  expect(Math.abs(box.x+box.width/2-handRow.x-handRow.width/2)).toBeLessThan(1);
  expect(box.height).toBeGreaterThan(viewport.height>420?190:120);
  expect(box.x).toBeGreaterThanOrEqual(16);expect(box.x+box.width).toBeLessThanOrEqual(viewport.width-15);
  await expect(target).toHaveText('Play Here');await expect(target.locator('svg')).toBeVisible();
  expect(await target.evaluate(el=>getComputedStyle(el,'::before').animationName)).toBe('play-target-pulse');
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:4});await expect(target).toHaveClass(/is-ready/);
  await page.screenshot({path:testInfo.outputPath(`play-target-${viewport.width}.png`)});
  await page.mouse.move(box.x+box.width/2,box.y+box.height+20,{steps:4});await expect(target).not.toHaveClass(/is-ready/);
  await page.mouse.up();await expect(target).toBeHidden();await expect(page.locator('.drag-ghost')).toHaveCount(0);
  await expect(hand.locator('.card')).toHaveCount(3);await expect(page.locator('#card-zoom')).toBeHidden();
  box=await beginDrag();await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:4});await page.mouse.up();
  await expect(hand.locator('.card')).toHaveCount(2);
  await expect(page.locator('#arena-play-reveal')).toBeHidden();
  const played=page.locator('.player-field:not(.opponent) .free-table .card');await expect(played).toHaveCount(1);
  await expect(page.locator('.player-field.opponent .free-table')).toHaveCSS('height','2px');
  const playedBox=await played.boundingBox(),dock=await page.locator('.player-field:not(.opponent) .arena-dock').boundingBox();
  expect(playedBox.y).toBeGreaterThan((await page.locator('.mat-controls').boundingBox()).y);
  expect(dock.y-playedBox.y-playedBox.height).toBeGreaterThanOrEqual(18);
  await page.locator('#battle-log-toggle').click();
  const row=page.locator('#log .battle-entry').filter({hasText:'played Empowerment'});
  await expect(row).toHaveCount(1);await expect(row.locator('.battle-entry-art')).toHaveCount(1);
  await expect(row.locator('.battle-entry-heading strong')).toHaveText('Kaoxt');
  await page.locator('#battle-log-content').screenshot({path:testInfo.outputPath(`compact-log-${viewport.width}.png`)});
  await page.locator('#battle-log-toggle').click();
  await page.locator('.player-field:not(.opponent) [data-zone=mastery] .card').click();
  const preview=page.locator('#card-zoom');await expect(preview).toBeVisible();
  expect(await preview.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await expect(preview.getByRole('button',{name:'Use Mastery Power',exact:true})).toHaveCount(0);
  const close=preview.getByRole('button',{name:'Close enlarged card'});
  const closeBox=await close.boundingBox(),art=await preview.locator('#card-zoom-image').boundingBox();
  expect(closeBox.width).toBeGreaterThan(44);
  expect(Math.abs(closeBox.x+closeBox.width-art.x-art.width)).toBeLessThan(1.5);
  await expect(close).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(preview).toHaveCSS('scrollbar-width','none');
  await expectCloseIcon(close);
  await preview.screenshot({path:testInfo.outputPath(`mastery-clean-${viewport.width}.png`)});
  await page.locator('#close-card-zoom').click();
  const full=page.locator('#table .arena-fullscreen-toggle'),f=await full.boundingBox(),icon=await full.locator('svg').boundingBox();
  await expect(full).toHaveAccessibleName('Full Screen');
  await expect(full.locator('svg')).toBeVisible();
  if(viewport.width>=380){
    expect(icon.x + icon.width).toBeLessThan((await full.locator('.fullscreen-label').boundingBox()).x);
  }
  expect(Math.abs(f.y+f.height/2-icon.y-icon.height/2)).toBeLessThan(1);
  await full.click();await expect(full).toHaveAttribute('aria-pressed','true');
  await full.click();await expect(full).toHaveAttribute('aria-pressed','false');
});

test('Sensei setup offers an explicit swap or skip and preserves Piccolo choices',async({page},testInfo)=>{
  await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/arena/');await page.locator('#open-practice').click();await page.locator('#practice').click();
  const prepare=async(piccolo=false)=>{
    const result=await page.evaluate(async piccolo=>{
      const {newGame,addPlayer,act}=await import('/game.js');
      const {practiceDeck}=await import('/practice-deck.js');
      const {catalog}=await import('/cards/catalog.js');
      const g=newGame();addPlayer(g,'self','Kaoxt');addPlayer(g,'other','Practice opponent');
      const deck=practiceDeck();
      deck.senseiDeck=catalog.filter(c=>c.type==='Setup'&&c.style==='Red').slice(0,2).map(c=>({id:c.id}));
      if(deck.senseiDeck.length<2)deck.senseiDeck=catalog.filter(c=>c.type==='Setup').slice(0,2).map(c=>({id:c.id}));
      if(piccolo)deck.sensei={id:'kid-buu-125-piccolo-sensei'};
      act(g,0,{type:'load',deck});act(g,1,{type:'load',deck:practiceDeck(true)});act(g,0,{type:'start'});
      const key='score-arena-session-v1',saved=JSON.parse(sessionStorage.getItem(key));saved.game=g;saved.seat=0;sessionStorage.setItem(key,JSON.stringify(saved));
      return {before:g.players[0].zones.deck.map(c=>c.id),side:g.players[0].zones.senseiDeck.map(c=>c.id)};
    },piccolo);
    await page.reload();return result;
  };
  const before=await prepare(),dialog=page.locator('#sensei-setup');
  await expect(page.locator('#start-practice-match')).toHaveCount(0);
  await page.getByRole('button',{name:'Choose Sensei Cards',exact:true}).click();
  await expect(dialog).toBeVisible();await expect(dialog.locator('[data-confirm-sensei]')).toBeDisabled();
  await expect(page.locator('#sensei-outgoing')).toBeHidden();
  await dialog.locator('#sensei-setup-cards input').first().check();
  await expect(dialog.locator('[data-confirm-sensei]')).toBeEnabled();
  await dialog.screenshot({path:testInfo.outputPath('sensei-setup-mobile.png')});
  await dialog.getByRole('button',{name:'Swap Selected Cards',exact:true}).click();
  await expect(dialog).toBeHidden();
  const swapped=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game.players[0]);
  expect(swapped.zones.deck).toHaveLength(before.before.length);
  expect(swapped.zones.senseiDeck.map(c=>c.id)).toEqual([before.side[1],before.before[0]]);
  expect(swapped.senseiSwapped).toBe(true);expect(swapped.ready).toBeFalsy();
  await expect(page.getByRole('button',{name:'Choose Sensei Cards',exact:true})).toHaveCount(0);

  const skip=await prepare();
  await page.getByRole('button',{name:'Choose Sensei Cards',exact:true}).click();
  await dialog.getByRole('button',{name:'Skip Swaps & Start',exact:true}).click();
  const skipped=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game.players[0]);
  expect(skipped.ready).toBe(true);expect(skipped.zones.deck.map(c=>c.id)).toEqual(skip.before);
  expect(skipped.zones.senseiDeck.map(c=>c.id)).toEqual(skip.side);

  await prepare(true);await page.getByRole('button',{name:'Choose Sensei Cards',exact:true}).click();
  await expect(page.locator('#sensei-outgoing')).toBeVisible();
  await dialog.locator('#sensei-setup-cards input').first().check();
  await expect(dialog.locator('[data-confirm-sensei]')).toBeDisabled();
  const outgoing=dialog.locator('#sensei-outgoing-cards input').last(),uid=await outgoing.inputValue();
  await outgoing.check();await expect(dialog.locator('[data-confirm-sensei]')).toBeEnabled();
  await dialog.getByRole('button',{name:'Swap Selected Cards',exact:true}).click();
  const chosen=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game.players[0]);
  expect(chosen.zones.senseiDeck.some(c=>c.uid===uid)).toBe(true);
});

async function openFocusedPlaytest(page) {
  test.setTimeout(60000);
  await page.emulateMedia({reducedMotion:'reduce'});
  const {playtestDeck,gtPracticeDeck}=await import('../public/practice-deck.js');
  const mine={...playtestDeck(),id:'mine',name:'Goku',format:'z',senseiDeck:[],updatedAt:'2026-04-21'};
  const other={...gtPracticeDeck(),id:'other',name:'Trunks',format:'gt',senseiDeck:[],updatedAt:'2026-01-01'};
  await page.route('**/api/decks',r=>r.fulfill({json:{data:{active:'mine',decks:[other,mine]}}}));
  await page.goto('/arena/');
  const deck=page.getByRole('combobox',{name:'Change Deck',exact:true});
  await expect(deck).toHaveValue('mine');
  await page.locator('#open-practice').click();
  const format=page.getByRole('combobox',{name:'Rules format',exact:true});
  await expect(format).toHaveValue('z');
  await expect(format).toHaveAccessibleDescription(/Z cards only\. Draw 3 and keep 1/);
  return {deck,format};
}

test('Expanded setup keeps both choices together and clear of the cards and logo',async({page})=>{
  test.setTimeout(60000);
  const {playtestDeck}=await import('../public/practice-deck.js');
  const deck={...playtestDeck(true),id:'vegeta',name:'Vegeta',format:'expanded',senseiDeck:[]};
  await page.route('**/api/decks',r=>r.fulfill({json:{data:{active:deck.id,decks:[deck]}}}));
  await page.goto('/arena/');
  await expect(page.locator('#lobby-deck')).toHaveValue(deck.id);
  await openPracticeDialog(page);
  await page.locator('#practice').press('Enter');
  const panel=page.getByRole('group',{name:'Match setup'});
  await expect(panel.locator('.setup-format')).toHaveText('Expanded');
  await expect(panel).toHaveCSS('background-image','none');
  await expect(panel).toHaveCSS('background-color','rgb(30, 31, 37)');
  const alignment=panel.getByRole('combobox',{name:/Alignment/i});
  await alignment.selectOption('villain');
  const advance=panel.getByRole('combobox',{name:/Advance/i});
  await advance.selectOption('discard');
  await expect(advance).toHaveValue('discard');
  await expect(alignment).toHaveValue('villain');
  await page.evaluate(()=>document.fonts.ready);
  for(const [width,height] of [[320,640],[390,844],[844,390],[1440,900]]){
    await page.setViewportSize({width,height});
    const [top,bottom]=await page.locator('.arena-dock').evaluateAll(docks=>docks.map(d=>d.getBoundingClientRect().toJSON()));
    const box=await panel.boundingBox();
    const bar=await page.locator('#setup-bar').boundingBox();
    expect(box.y).toBeGreaterThan(top.bottom);
    expect(box.y+box.height).toBeLessThan(bottom.top);
    expect(box.x+box.width).toBeLessThan(bar.x+.38*bar.width);
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
});

test('Z Focused Playtest draws the top three directly for player and defender',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {deck,format}=await openFocusedPlaytest(page);
  await deck.selectOption('other');
  await expect(format).toHaveValue('gt');
  await expect(page.locator('#computer-deck option:checked')).toHaveText('Baby · GT Practice Deck');
  await deck.selectOption('@practice');
  await expect(format).toHaveValue('expanded');
  await deck.selectOption('mine');
  await expect(format).toHaveValue('z');
  await expect(page.locator('#computer-deck option:checked')).toHaveText('Vegeta · Practice Deck');
  await page.getByRole('button',{name:'Start Playtest',exact:true}).click();
  const game=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game);
  const ids=cards=>cards.map(card=>card.uid);
  await expect(page.locator('#setup-bar .setup-format')).toHaveText('Z Focused');
  await expect(page.locator('#advancement-choice')).toHaveCount(0);
  const before=(await game()).players.map(p=>ids(p.zones.deck));
  await page.locator('#start-practice-match').click();
  await expect(page.locator('#turn-bar .phase-name')).toHaveText('Planning',{timeout:12000});
  await expect(page.locator('#hand .card')).toHaveCount(3);
  await expect(page.locator('.draw-order')).toHaveCount(0);
  await page.locator('#turn-bar').getByRole('button',{name:'Continue',exact:true}).click();
  await expect(page.locator('#turn-bar .phase-name')).toHaveText('Declare');
  await page.locator('#turn-bar').getByRole('button',{name:'Enter Combat',exact:true}).click();
  await expect(page.locator('.opponent .hand-size')).toHaveText('3');
  const combat=await game();
  expect(combat.format).toBe('z');
  expect(combat.pendingPower).toBeUndefined();
  for(const seat of [0,1]) {
    expect(ids(combat.players[seat].zones.hand)).toEqual(before[seat].slice(0,3));
    expect(ids(combat.players[seat].zones.deck)).toEqual(before[seat].slice(3));
  }
});

test('Z Focused deck respects an explicit Expanded override until leaving the match',async({page})=>{
  const {deck,format}=await openFocusedPlaytest(page);
  await format.selectOption('expanded');
  await deck.selectOption('@practice');
  await deck.selectOption('mine');
  const refreshed=page.waitForResponse('**/api/decks');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await refreshed;
  await page.locator('#close-lobby-options').click();
  await page.locator('#open-practice').click();
  await expect(format).toHaveValue('expanded');
  await page.getByRole('button',{name:'Start Playtest',exact:true}).click();
  await page.locator('#start-practice-match').click();
  await expect(page.locator('.draw-order button')).toHaveCount(6,{timeout:12000});
  await page.getByRole('button',{name:'Draw 3',exact:true}).click();
  await expect(page.locator('#turn-bar .phase-name')).toHaveText('Planning');
  await page.locator('#concede').click();
  await expectCloseIcon(page.locator('#cancel-concede'));
  await page.locator('#confirm-concede').click();
  await page.locator('.results-proceed').click();
  await page.locator('[data-results=close]').click();
  await page.locator('[data-return-lobby]').click();
  await page.locator('#open-practice').click();
  await expect(deck).toHaveValue('mine');
  await expect(format).toHaveValue('z');
});

test('Playtest parses saved and imported decks under the selected format for both seats',async({page})=>{
  const {playtestDeck}=await import('../public/practice-deck.js');
  const deck={...playtestDeck(),id:'mine',name:'Goku',format:'expanded',senseiDeck:[]};
  // Red Whiplash is restricted to one in Expanded, but not in Z Focused.
  deck.cards.push({id:'fusion-118-red-whiplash',qty:2});
  await page.route('**/api/decks',r=>r.fulfill({json:{data:{decks:[deck]}}}));
  await page.goto('/arena/');
  await page.locator('#open-practice').click();
  const own=page.locator('#lobby-deck'),cpu=page.locator('#computer-deck');
  await own.selectOption('mine');
  await cpu.selectOption('mine');
  await expect(page.locator('#lobby-deck-status')).toContainText('Red Whiplash');
  await expect(page.locator('#computer-deck-status')).toContainText('Red Whiplash');
  await page.selectOption('#arena-format','z');
  await expect(own).not.toHaveAttribute('aria-invalid','true');
  await expect(cpu).not.toHaveAttribute('aria-invalid','true');
  await own.selectOption('@import');
  await page.locator('#deck-text').fill(JSON.stringify(deck));
  await page.locator('#submit-deck').click();
  await expect(own).toHaveValue('@imported');
  await page.locator('#practice').click();
  await expect(page.locator('#setup-bar .setup-format')).toHaveText('Z Focused');
});

test('Playtest loads two independent My Decks and keeps the computer deck through refresh',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  const {playtestDeck}=await import('../public/practice-deck.js');
  const mine={...playtestDeck(),id:'mine',name:'Goku Red',avatarId:'goku-ssj-gt',createdAt:'2026-04-21',senseiDeck:[]};
  const opponent={...playtestDeck(true),id:'cpu',name:'Vegeta Red',avatarId:'vegeta-ssj-z',createdAt:'2026-01-01',updatedAt:'2026-05-03',advancement:'discard',senseiDeck:[{id:'frieza-013-empowerment'}]};
  opponent.cards[0].qty=2;
  await page.route('**/api/decks',r=>r.fulfill({json:{data:{active:'mine',decks:[mine,opponent]}}}));
  await page.goto('/arena/');
  await page.locator('#open-practice').click();
  await page.selectOption('#arena-format','z');
  const own=page.locator('#lobby-deck'),cpu=page.getByRole('combobox',{name:'Computer deck',exact:true});
  await expect(own.locator('option')).toHaveText(['Vegeta Red','Goku Red','Practice Deck','Import Deck…']);
  await expect(own).toHaveValue('cpu');
  await expect(cpu).toHaveValue('@practice');
  await own.selectOption('mine');
  await own.selectOption('@import');
  await page.locator('#close-deck').click();
  await expect(own).toHaveValue('mine');
  await expect(cpu.locator('option')).toHaveText(['Vegeta Red','Goku Red','Vegeta · Practice Deck']);
  await cpu.selectOption('cpu');
  // These two decks use different advancement methods. Only Expanded accepts both.
  await expect(cpu).toHaveAttribute('aria-invalid','true');
  await expect(page.locator('#computer-deck-status')).toContainText('Focused Z requires anger advancement.');
  await page.selectOption('#arena-format','expanded');
  await expect(cpu).not.toHaveAttribute('aria-invalid','true');
  await expect(page.locator('#computer-deck-status')).toContainText('49 Life Deck cards');
  const refreshed=page.waitForResponse('**/api/decks');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await refreshed;
  await expect(page.locator('#lobby-deck-status')).toBeHidden();
  await expect(own).toHaveValue('mine');
  await expect(cpu).toHaveValue('cpu');
  await page.locator('#practice').click();
  await expect(page.locator('#start-practice-match')).toBeVisible();
  const game=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game);
  const loaded=await game();
  expect(loaded.computerSeat).toBe(1);
  expect(loaded.format).toBe('expanded');
  expect(loaded.players.map(p=>p.zones.deck.length)).toEqual([50,49]);
  expect(loaded.players.map(p=>p.advancement)).toEqual(['anger','discard']);
  expect(loaded.players.map(p=>p.avatarId)).toEqual([mine.avatarId,opponent.avatarId]);
  expect(loaded.players[1].alignment).toBe('villain');
  expect(loaded.players[1].zones.deck.map(c=>c.id).sort()).toEqual(opponent.cards.flatMap(c=>Array(c.qty||1).fill(c.id)).sort());
  await page.reload();
  await page.locator('#start-practice-match').click();
  for (const [side,deck] of [['self',mine],['opponent',opponent]]) {
    const image=page.locator(`#arena-matchup .matchup-${side} .player-avatar`);
    await expect(image).toHaveAttribute('src',`/arena/portraits/hd/${deck.avatarId}.webp`);
    expect(await image.evaluate(async img=>{await img.decode();return img.naturalWidth;})).toBeGreaterThanOrEqual(512);
    const field=page.locator(side==='self'?'.player-field:not(.opponent)':'.player-field.opponent');
    await expect(field.locator('.player-avatar')).toHaveAttribute('src',`/arena/portraits/${deck.avatarId}.webp`);
  }
  await expect(page.locator('.draw-order button')).toHaveCount(6,{timeout:12000});
  await page.getByRole('button',{name:'Draw 3',exact:true}).click();
  await expect(page.locator('#turn-bar .phase-name')).toHaveText('Planning');
  const playing=await game();
  expect(playing.players[1].zones.senseiDeck.map(c=>c.id)).toEqual(['frieza-013-empowerment']);
  expect(playing.players[1].zones.deck).toEqual(loaded.players[1].zones.deck);
});

test('confirmed guests use local decks without requesting a private deck list',async({page})=>{
  let requests=0;
  await page.route('**/api/auth/session',r=>r.fulfill({json:{user:null}}));
  await page.route('**/api/decks',r=>{requests++;return r.fulfill({status:401,json:{}});});
  await page.goto('/arena/');
  await page.waitForFunction(()=>window.DragonSession?.isGuest);
  const initial=requests;
  await page.evaluate(async()=>{
    const {playtestDeck}=await import('/practice-deck.js');
    const deck={...playtestDeck(),id:'local',name:'Local practice',senseiDeck:[]};
    localStorage.setItem('score-builder-v1',JSON.stringify({active:deck.id,decks:[deck]}));
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('#lobby-deck option[value=local]')).toHaveText('Local practice');
  expect(requests).toBe(initial);
});

test('guest Playtest rejects incomplete opponent decks and supports a mirror match',async({page})=>{
  await page.route('**/api/decks',r=>r.fulfill({status:401,json:{error:'Sign in required'}}));
  await page.goto('/arena/');
  const saved=await page.evaluate(async()=>{
    const {playtestDeck}=await import('/practice-deck.js');
    const deck={...playtestDeck(),id:'goku',name:'Goku',senseiDeck:[{id:'frieza-013-empowerment'}]};
    const raw=JSON.stringify({active:'goku',decks:[deck,{...deck,id:'draft',name:'Draft',updatedAt:'2026-06-01',personalities:[null]}]});
    localStorage.setItem('score-builder-v1',raw);
    return raw;
  });
  await page.reload();
  await expect(page.locator('#lobby-deck option').first()).toHaveText('Draft');
  await expect(page.locator('#lobby-deck')).toHaveValue('@practice');
  await page.locator('#lobby-deck').selectOption('goku');
  await page.locator('#open-practice').click();
  const cpu=page.locator('#computer-deck');
  await cpu.selectOption('draft');
  await page.locator('#practice').click();
  await expect(page.locator('#lobby')).toBeVisible();
  await expect(cpu).toHaveAttribute('aria-invalid','true');
  await expect(page.locator('#computer-deck-status')).toContainText('Main Personality');
  await cpu.selectOption('goku');
  await expect(cpu).not.toHaveAttribute('aria-invalid','true');
  await page.locator('#practice').click();
  await page.getByRole('button',{name:'Choose Sensei Cards'}).click();
  await page.getByRole('button',{name:'Skip Swaps & Start'}).click();
  const game=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game);
  expect(game.status).toBe('playing');
  expect(game.players.map(p=>p.personalities[0].id)).toEqual(['saiyan-158-goku','saiyan-158-goku']);
  expect(game.players[0].personalities[0].uid).not.toBe(game.players[1].personalities[0].uid);
  expect(await page.evaluate(()=>localStorage.getItem('score-builder-v1'))).toBe(saved);
});

test('lobby selects a saved deck before setup; table tools stay outside the battle log',async({page})=>{
  await page.route('**/api/decks',r=>r.fulfill({status:401,json:{error:'Sign in required'}}));
  await page.goto('/arena/');
  await page.evaluate(async()=>{
    const {practiceDeck}=await import('/practice-deck.js');
    localStorage.setItem('score-builder-v1',JSON.stringify({active:'test',decks:[{...practiceDeck(true),id:'test',name:'Vegeta Test Deck',tokui:'',senseiDeck:[]}]}));
  });
  await page.reload();
  await expect(page.locator('#lobby-deck option[value=test]')).toHaveText('Vegeta Test Deck');
  await page.locator('#open-practice').click();
  await page.selectOption('#arena-format','z');
  await page.locator('#lobby-deck').selectOption('test');
  await expect(page.locator('#lobby-deck-name')).toHaveText('Vegeta Test Deck');
  await expect(page.locator('#lobby-deck-summary')).toContainText('cards');
  await expect(page.locator('#lobby-deck-edit')).toHaveAttribute('href','/decks/?view=builder&deck=test');
  await expect(page.locator('#lobby-deck-status')).toBeHidden();
  await page.locator('#practice').click();
  await expect(page.locator('#table')).toBeVisible();
  await expect(page.locator('.player-field:not(.opponent) [data-zone=mp] .card')).toHaveAttribute('aria-label',/Vegeta/);
  await expect(page.locator('#table-title,#open-deck')).toHaveCount(0);
  await expect(page.locator('.turn-bar,#advancement-choice')).toHaveCount(0);
  await expect(page.locator('.shared-playmat #setup-bar button')).toHaveText('Start');
  await expect(page.locator('.arena-table-tools #arena-sound')).toBeVisible();
  await expect(page.locator('#concede')).toBeDisabled();
  await page.locator('#battle-log-toggle').click();
  await expect(page.locator('#arena-log-pane')).toBeVisible();
  await expect(page.locator('#arena-settings-tab,#arena-settings-pane,#leave')).toHaveCount(0);
  await expect(page.locator('#switch-seat')).toBeHidden();
  await page.locator('#battle-log-toggle').click();
  await expect(page.locator('#arena-log-pane')).toBeHidden();
});
for(const width of [390,844,1440])test('all six dock cards use consistent spacing at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.goto('/arena/');await page.locator('#open-practice').click();await page.locator('#practice').click();
  for(const dock of await page.locator('.arena-dock').all()){
    const gaps=await dock.evaluate(el=>{
      const zones=['removed','discard','deck','mp','mastery','senseiDeck'];
      const rects=zones.map(z=>el.querySelector('[data-zone='+z+'] :is(.card,.pile-cover)').getBoundingClientRect());
      return rects.slice(1).map((r,i)=>r.left-rects[i].right);
    });
    expect(Math.min(...gaps)).toBeGreaterThan(3);
    expect(Math.max(...gaps)-Math.min(...gaps)).toBeLessThan(3);
  }
});

for(const viewport of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}])
test('chat-first lobby, flat player panels and Arena controls at '+viewport.width+'px',async({page},testInfo)=>{
 await page.setViewportSize(viewport);await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/arena/');
 await expect(page.locator('#lobby-options')).toBeHidden();
 const hero=page.locator('.lobby-banner[data-page=arena]');
 await expect(hero.locator('.ocg-hero-art')).toHaveCSS('background-image',/piccolo-gohan\.webp/);
 await expect(hero.getByRole('heading',{name:'Battle Arena'})).toBeVisible();
 const title=await hero.locator('h1').boundingBox();
 const actions=await page.locator('.lobby-actions').boundingBox();
 expect(title.y+title.height).toBeLessThan(actions.y);
 await expect.poll(()=>page.locator('#open-practice').evaluate(el=>getComputedStyle(el,'::before').backgroundColor)).toBe('rgb(202, 16, 51)');
 for(const selector of ['#open-create','#open-join','#open-practice','#lobby-deck','#lobby-deck-edit','#tables-filter','#tables-refresh']){
   const button=page.locator(selector);
   await expect(button).toHaveCSS('height','44px');
 }
 const list=await page.locator('#public-tables').boundingBox();
 const deck=await page.locator('.lobby-deck').boundingBox();
 const chat=await page.locator('#lobby-chat').boundingBox();
 await expect(page.locator('#lobby-chat ~ #public-tables')).toHaveCount(1);
 await expect(page.locator('#lobby-chat h2')).toHaveAccessibleName('Lobby Chat');
 expect(deck.y+deck.height).toBeLessThan(chat.y);
 expect(chat.y+chat.height).toBeLessThan(list.y);
 expect(chat.width).toBe(list.width);
 expect(await page.locator('#lobby').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await expect(page.locator('#lobby [data-playmat],#lobby #playmats')).toHaveCount(0);
 for(const [action,button] of [['create','#create'],['join','#join-form button'],['practice','#practice']]){
   const trigger=page.locator('#open-'+action);
   await expect(trigger).toHaveCSS('font-family',/Barlow Condensed/);
   await trigger.press('Enter');
   const submit=page.locator(button);
   await expect(submit).toBeVisible();
   expect(await trigger.evaluate(el=>getComputedStyle(el,'::before').boxShadow)).toBe('none');
   const bounds=await submit.boundingBox();
   if(viewport.width>750) {
     const tops=await page.locator('.option-fields :is(input,select):visible').evaluateAll(
       fields=>fields.map(el=>el.getBoundingClientRect().top));
     expect(tops.length).toBeGreaterThan(1);
     for(const y of tops) expect(y).toBeCloseTo(bounds.y,0);
   }
   expect(bounds.width).toBeLessThanOrEqual(224);
   expect(Math.round(bounds.height)).toBeGreaterThanOrEqual(44);
   await expect(page.locator('#lobby-deck')).toBeVisible();
 }
 const lobbyPanel=page.locator('#lobby .lobby-panel');
 await expect(lobbyPanel).toHaveCSS('background-image','none');
 await expect(page.locator('#lobby-chat')).toHaveCSS('background-image','none');
 const shade=await lobbyPanel.evaluate(el=>getComputedStyle(el).backgroundColor);
 expect(shade).toBe('rgb(33, 34, 40)');
 await expect(page.locator('#practice')).toHaveAccessibleName('Start Playtest');
 await page.locator('#practice').press('Enter');
 const start=page.locator('#start-practice-match');
 await expect(start).toBeVisible();
 await expect(start).toHaveCSS('font-family',/Arena Headline/);
 await expect(start).toHaveCSS('font-style','italic');
 await expect(start).toHaveCSS('color','rgb(255, 255, 255)');
 await start.hover();
 await expect(start).toHaveCSS('color','rgb(255, 255, 255)');
 const command=await start.evaluate(el=>{
   const c=getComputedStyle(el);return {color:c.backgroundColor,shadow:c.boxShadow,border:c.borderTopColor};
 });
 expect(command.color).toBe('rgb(243, 102, 43)');
 expect(command.shadow).not.toContain('inset');
 expect(command.border).toBe('rgb(19, 19, 21)');
 const full=page.locator('#table .arena-fullscreen-toggle');
 await expect(full).toHaveAccessibleName('Full Screen');
 const face=button=>button.evaluate(el=>{
   const style=getComputedStyle(el,'::after');
   return {skew:new DOMMatrix(style.transform).c,fill:style.backgroundImage};
 });
 for(const selector of ['#arena-sound','#concede','#report-error','.arena-fullscreen-toggle']){
   const button=page.locator('.arena-table-tools '+selector);
   await expect(button).toHaveCSS('font-family',/Barlow Condensed/);
   await expect(button).toHaveCSS('text-transform','uppercase');
   await expect(button).toHaveCSS('border-radius','0px');
   const {skew,fill}=await face(button);
   expect(skew).toBeCloseTo(Math.tan(-12*Math.PI/180));
   expect(fill).toContain(selector==='.arena-fullscreen-toggle'?'rgb(226, 16, 59)':'rgb(44, 47, 55)');
 }
 const icon=await full.locator('svg').boundingBox(),label=await full.locator('span').boundingBox();
 expect(label.x).toBeGreaterThanOrEqual(icon.x+icon.width);
 const mat=await page.locator('.shared-playmat').boundingBox(),action=await start.boundingBox();
 const fullBox=await full.boundingBox();
 expect(fullBox.y).toBeGreaterThanOrEqual(mat.y+mat.height);
 expect(Math.abs(fullBox.x+fullBox.width-mat.x-mat.width)).toBeLessThan(1);
 const farField=await page.locator('#board>.opponent').boundingBox();
 expect(action.x).toBeGreaterThan(mat.x+mat.width/2);
 expect(Math.abs(action.y+action.height/2-farField.y-farField.height)).toBeLessThan(2);
 for(const badge of await page.locator('.player-badge').all()){
   await expect(badge).toHaveCSS('background-image','none');
   await expect(badge).toHaveCSS('background-color',shade);
 }
 const menu=page.locator('#battle-log-toggle .battle-log-menu');
 if(viewport.width<=1000){
   const mat=await page.locator('.shared-playmat').boundingBox(),disc=await menu.boundingBox();
   expect(disc.y-mat.y-mat.height).toBeGreaterThanOrEqual(14);
   expect(disc.y-mat.y-mat.height).toBeLessThanOrEqual(24);
   expect(await face(menu)).toEqual(await face(page.locator('#arena-sound')));
   expect(disc.x+disc.width).toBeLessThanOrEqual((await page.locator('#arena-sound').boundingBox()).x);
 }
 const menuStyle=()=>menu.evaluate(el=>({radius:getComputedStyle(el).borderTopLeftRadius,shadow:getComputedStyle(el).boxShadow,mask:getComputedStyle(el,'::before').maskImage,width:el.offsetWidth,height:el.offsetHeight}));
 const closed=await menuStyle();
 expect(closed.radius).toBe(viewport.width<=1000?'0px':'10px');
 expect(closed.shadow).toBe('none');
 expect(closed.mask).toBe('none');
 expect(closed.width).toBe(closed.height);
 expect(closed.width).toBeGreaterThanOrEqual(44);
 if(viewport.width<=1000){
   // Open with the trigger halfway down a phone in landscape.
   await menu.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 }
 await page.locator('#battle-log-toggle').click();
 const opened=await menuStyle();
 expect(opened.radius).toBe(closed.radius);
 expect(opened.shadow).toBe(closed.shadow);
 if(viewport.width<=1000){
   const panel=await page.locator('#battle-log-content').boundingBox();
   expect(panel.y).toBeGreaterThanOrEqual(-1);
   expect(panel.y+panel.height).toBeLessThanOrEqual(viewport.height+1);
   expect(panel.x+panel.width).toBeLessThanOrEqual(viewport.width);
 }
 await expectCloseIcon(menu);
 await page.locator('#battle-log-toggle').click();
 await page.screenshot({path:testInfo.outputPath('arena-polished-controls-'+viewport.width+'.png'),animations:'disabled'});
 await full.click();await expect(full).toHaveAttribute('aria-pressed','true');
 await full.click();await expect(full).toHaveAttribute('aria-pressed','false');
});

test('Expanded draw on a phone lets the player inspect and swap cards before drawing once',async({page})=>{
  await page.setViewportSize({width:320,height:568});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/arena/');
  await page.locator('#open-practice').click();
  await expect(page.locator('#arena-format')).toHaveValue('expanded');
  await page.locator('#practice').click();
  await expect(page.locator('.setup-format')).toHaveText('Expanded');
  await page.locator('#start-practice-match').click();
  const tiles=page.locator('.draw-order button');
  await expect(tiles).toHaveCount(6,{timeout:10000});
  const draw=page.getByRole('button',{name:'Draw 3',exact:true});
  await expect(draw).toHaveCSS('background-color','rgb(243, 102, 43)');
  await expect(draw).toHaveCSS('color','rgb(255, 255, 255)');
  const state=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game.players[0].zones);
  const zones=await state();
  expect(zones.hand).toHaveLength(0);
  const deck=zones.deck.map(c=>c.uid);
  const first=tiles.first();
  await expect(first).toHaveCSS('border-radius','6px');
  await first.click();
  await page.getByRole('button',{name:'View card',exact:true}).click();
  await expect(page.locator('.draw-card-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await tiles.nth(4).click();
  await expect(page.locator('.draw-order-actions').getByRole('button',{name:'Reset'})).toHaveCSS('background-color','rgb(98, 99, 104)');
  await draw.click();
  await expect(page.locator('#turn-bar .phase-name')).toHaveText('Planning');
  const after=await state();
  [deck[0],deck[4]]=[deck[4],deck[0]];
  expect(after.hand.map(c=>c.uid)).toEqual(deck.slice(0,3));
  expect(after.deck.map(c=>c.uid)).toEqual(deck.slice(3));
});

for (const width of [360,1280]) test(`Lobby Chat lists current viewers independently of messages at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:850});
  const quiet={name:'<b>Quiet</b>',avatarUrl:'javascript:alert(1)'};
  const data={
    members:[quiet],guests:2,online:3,canPost:true,signedIn:true,
    messages:[{id:1,at:Date.now(),name:'Former visitor',text:'Good game!'}]
  };
  await page.route('**/api/arena-lobby',route=>route.fulfill({json:data}));
  await page.goto('/arena/');
  const toggle=page.locator('#lobby-members-toggle'), list=page.locator('#lobby-members');
  await expect(toggle).toHaveAccessibleName(/Players\s*3 online/);
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(list).toBeHidden();
  await toggle.click();
  await expect(list).toBeVisible();
  await expect(list.locator('b')).toHaveText(quiet.name);
  await expect(list.locator('img')).toHaveAttribute('src',await page.evaluate(name=>window.DragonDefaultAvatar(name),quiet.name));
  await expect(list).not.toContainText('Former visitor');
  await expect(list).toContainText('2 guests');
  await page.locator('#lobby-input').fill('Keep my draft');
  await toggle.press('Enter');
  await expect(list).toBeHidden();
  data.members=Array.from({length:20},(_,i)=>({name:'Member '+i,avatarUrl:''}));
  data.guests=1;data.online=21;
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(toggle).toHaveAccessibleName(/Players\s*21 online/);
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await toggle.click();
  await expect(list.locator('b')).toHaveCount(20);
  await expect(list).not.toContainText(quiet.name);
  await expect(list).toContainText('1 guest');
  expect(await list.evaluate(el=>el.scrollHeight>el.clientHeight && el.scrollWidth<=el.clientWidth)).toBe(true);
  await expect(page.locator('#lobby-input')).toHaveValue('Keep my draft');
  await expect(page.locator('#lobby-messages .message')).toHaveCount(1);
  const messages=page.locator('#lobby-messages');
  const height=await messages.evaluate(el=>el.clientHeight);
  expect(height).toBeGreaterThan(100);
  data.messages=Array.from({length:50},(_,i)=>({...data.messages[0],id:i+1}));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(messages.locator('.message')).toHaveCount(50);
  expect(await messages.evaluate(el=>el.clientHeight)).toBe(height);
  expect(await messages.evaluate(el=>el.scrollTop>0 && el.scrollHeight-el.clientHeight-el.scrollTop<2)).toBe(true);
});

test.describe('Lobby Chat message actions',()=>{
  test.beforeEach(async({page})=>{
    await page.route('**/api/arena-lobby',route=>route.fulfill({json:{
      members:[],guests:0,online:2,canPost:true,signedIn:true,
      messages:[
        {id:1,at:123,name:'Me',text:'Anyone playing?',canEdit:true},
        {id:2,at:456,name:'Pat',text:'Ready!',canEdit:false}
      ]
    }}));
    await page.goto('/arena/');
    await expect(page.locator('#lobby-messages .message')).toHaveCount(2);
  });

  test('hover and keyboard focus reveal only the owner’s actions',async({page})=>{
    const log=page.locator('#lobby-messages'), rows=log.locator('.message');
    const controls=rows.first().locator('.message-controls');
    await expect(controls).toHaveCSS('opacity','0');
    await expect(controls).toHaveCSS('pointer-events','none');
    const nextTop=await rows.last().evaluate(el=>el.offsetTop);
    await rows.first().hover();
    await expect(controls).toHaveCSS('opacity','1');
    expect(await rows.last().evaluate(el=>el.offsetTop)).toBe(nextTop);
    await rows.last().hover();
    await expect(rows.last().locator('.message-controls')).toHaveCount(0);
    await expect(controls).toHaveCSS('opacity','0');
    await log.focus();
    for(const name of ['Edit','Delete']){
      await page.keyboard.press('Tab');
      await expect(controls.getByRole('button',{name,exact:true})).toBeFocused();
      await expect(controls).toHaveCSS('opacity','1');
    }
    await page.keyboard.press('Tab');
    await expect(controls).toHaveCSS('opacity','0');
  });

  test.describe('touch',()=>{
    test.use({hasTouch:true,viewport:{width:390,height:844}});
    test('hold reveals actions until a tap outside, quick taps and swipes do not',async({page,browserName})=>{
      const log=page.locator('#lobby-messages'), row=log.locator('.message').first();
      const body=row.locator('p'), controls=row.locator('.message-controls');
      // Leave the text in view with the top of the post scrolled out of the log.
      await log.evaluate(el=>{ el.style.maxHeight='94px'; el.scrollTop=39; });
      await page.clock.install();
      await body.tap();
      await page.clock.fastForward(700);
      await expect(controls).toHaveCSS('opacity','0');
      const box=await body.boundingBox();
      const point={x:box.x+8,y:box.y+8};
      const touch={pointerType:'touch',pointerId:7,isPrimary:true,button:0,buttons:1,clientX:point.x,clientY:point.y};
      await body.dispatchEvent('pointerdown',touch);
      await body.dispatchEvent('pointermove',{...touch,clientY:point.y-35});
      await page.clock.fastForward(700);
      await expect(controls).toHaveCSS('opacity','0');
      await body.dispatchEvent('pointerup',{...touch,buttons:0});

      const cdp=browserName==='chromium'?await page.context().newCDPSession(page):null;
      if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      else await body.dispatchEvent('pointerdown',touch);
      await page.clock.fastForward(700);
      await expect(controls).toHaveCSS('opacity','1');
      if(cdp){
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await cdp.detach();
      }else await body.dispatchEvent('pointerup',{...touch,buttons:0});
      await expect(controls).toHaveCSS('opacity','1');
      const bar=await controls.boundingBox();
      expect(bar.y).toBeGreaterThanOrEqual((await log.boundingBox()).y);
      expect(bar.y+bar.height).toBeLessThanOrEqual((await body.boundingBox()).y+1);
      await expect(page.locator('#lobby-editing')).toBeHidden();
      await page.locator('#lobby-messages .message').last().tap();
      await expect(controls).toHaveCSS('opacity','0');
    });
  });
});

test('Lobby Chat clears drafts and image previews when another tab changes accounts',async({page})=>{
  let username='first';
  const imageUrl='/api/forum/images/7ac116a4-9351-432d-ae01-a7380c81cd74';
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user:{username,displayName:username,memberId:username}}}));
  await page.route('**/api/arena-lobby',route=>route.fulfill({json:{
    members:[],guests:0,online:1,canPost:true,signedIn:true,
    messages:[{id:1,at:123,name:'first',text:'Sent',imageUrl,canEdit:username==='first'}]
  }}));
  await page.route('**/api/forum/images/*',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
  await page.goto('/arena/');
  await page.evaluate(()=>window.DragonSession.ready);
  const input=page.locator('#lobby-input');
  const refocus=()=>page.evaluate(()=>new Promise(resolve=>{
    window.addEventListener('dragon:session-member',()=>resolve(),{once:true});
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  }));
  await input.fill('Private draft');
  await refocus();
  await expect(input).toHaveValue('Private draft');
  await page.locator('#lobby-messages .message').hover();
  await page.locator('.message-controls').getByRole('button',{name:'Edit',exact:true}).click();
  await expect(page.locator('#lobby-image-preview')).toBeVisible();
  await input.fill('Unsent edit');
  username='second';
  await refocus();
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('');
  await expect(page.locator('#lobby-editing')).toBeHidden();
  await expect(page.locator('#lobby-image-preview img')).not.toHaveAttribute('src');
  await expect(page.locator('.message-controls')).toHaveCount(0);
});

test('Lobby Chat keeps a tagged draft through a canceled edit and ignores emails',async({page})=>{
  await page.setViewportSize({width:360,height:780});
  const memberId='7ac116a4-9351-432d-ae01-a7380c81cd74';
  const data={
    members:[{name:'Jamie Lee',memberId,avatarUrl:''}],guests:0,online:1,canPost:true,signedIn:true,
    messages:[{id:1,at:Date.now(),name:'Me',text:'Earlier message',canEdit:true}]
  };
  const posts=[];
  await page.route('**/api/arena-lobby',route=>{
    if(route.request().method()==='POST')posts.push(route.request().postDataJSON());
    return route.fulfill({json:data});
  });
  await page.route('**/api/forum?view=mentionMembers*',route=>route.fulfill({json:{
    members:[{member_id:memberId,author:'Jamie Lee',avatar_url:''}]
  }}));
  await page.goto('/arena/?lobbyMessage=123');
  await expect(page.locator('#lobby-chat-status')).toContainText('no longer');
  await page.locator('#lobby-members-toggle').click();
  const input=page.locator('#lobby-input');
  await input.fill('Hello');
  await page.getByRole('button',{name:'Tag Jamie Lee'}).click();
  await expect(input).toHaveValue('Hello @Jamie Lee ');
  await page.locator('#lobby-messages .message').hover();
  await page.locator('.message-controls').getByRole('button',{name:'Edit',exact:true}).click();
  await expect(input).toHaveValue('Earlier message');
  await page.locator('#lobby-cancel-edit').click();
  await expect(input).toHaveValue('Hello @Jamie Lee ');
  await input.press('Home');
  await input.pressSequentially('Hi! ');
  await page.locator('#lobby-send').click();
  await expect(input).toHaveValue('');
  expect(posts[0].mentions).toEqual([{memberId,start:10,end:20}]);
  await input.fill('a@example.com');
  await expect(page.locator('#lobby-mention-picker')).toBeHidden();
  await input.fill('@Jam');
  await expect(page.locator('#lobby-mention-list [role=option]')).toHaveCount(1);
  await input.press('Enter');
  await expect(input).toHaveValue('@Jamie Lee ');
  await input.fill('@AnotherName ');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  expect(posts[1].mentions).toEqual([]);
});

for(const width of [360,1280])test(`public table list follows the host format and respects visibility at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:900});
  const id='1'.repeat(32), host='<i>Player</i>';
  const now=Date.now();
  await page.clock.setFixedTime(now);
  const tables=[{id,host,format:'gt',openedAt:now-125000,avatarUrl:'javascript:alert(1)'}];
  await page.route('**/api/decks',route=>route.fulfill({status:401,json:{error:'Sign in required'}}));
  await page.route('**/api/rooms',route=>route.fulfill({json:{tables}}));
  await page.route('**/api/room/*/join',route=>route.fulfill({status:409,json:{error:'Table already filled.'}}));
  await page.goto('/arena/');
  await expect(page.locator('#lobby-options')).toBeHidden();
  await expect(page.locator('#public-tables h2')).toHaveAccessibleName('Open Tables');
  await expect(page.locator('#tables-count')).toHaveText('1');
  await expect(page.locator('#open-tables time')).toHaveText('2:05');
  const join=page.locator('#open-tables button');
  await expect(join).toHaveAccessibleName('Join '+host+' · Focused GT');
  await join.focus();
  await page.clock.setFixedTime(now+1000);
  await expect(page.locator('#open-tables time')).toHaveText('2:06');
  await expect(join).toBeFocused();
  const avatar=page.locator('#open-tables img.avatar');
  await expect(avatar).toHaveAttribute('src',await page.evaluate(name=>window.DragonDefaultAvatar(name),host));
  await expect(page.locator('#open-tables strong b')).toHaveCSS('color','rgb(255, 255, 255)');
  await avatar.evaluate(img=>img.decode());
  await expect(avatar).toHaveCSS('width',width===360?'26px':'48px');
  await page.locator('#open-create').click();
  await expect(page.locator('#room-form')).toBeVisible();
  await expect(page.locator('#arena-format')).toHaveValue('expanded');
  await expect(page.locator('#arena-format option')).toHaveText(['Expanded','Z Focused','GT Focused']);
  await expect(page.locator('#table-visibility')).toHaveValue('public');
  await expect(page.locator('#create-label')).toHaveText('Create Public Table');
  await expect(page.locator('#lobby .lobby-deck-actions,#lobby-import')).toHaveCount(0);
  await expect(page.locator('#lobby-deck-status')).toBeHidden();
  await expect(page.locator('#lobby-deck-edit')).toHaveAttribute('href','/decks/?view=library');
  const selects=page.locator('#lobby select');
  await expect(selects).toHaveCount(5);
  for(const select of await selects.all()){
    await expect(select).toHaveCSS('background-image',/chevron-down\.svg/);
    expect(await select.evaluate(el=>parseFloat(getComputedStyle(el).paddingRight))).toBeGreaterThanOrEqual(36);
  }
  await page.locator('#lobby-options').screenshot({path:info.outputPath('room-form.png')});
  await expect(page.locator('#open-tables li strong')).toHaveText(host);
  await expect(page.locator('#public-tables h2 img')).toHaveAttribute('src','/assets/news/ocg-r03/open-tables.svg');
  await expect(page.locator('#open-tables li strong')).toHaveCSS('font-family',/JetBrains Sans/);
  await expect(page.locator('#open-tables li span')).toHaveText('Focused GT');
  await expect(page.locator('#open-tables i')).toHaveCount(0);
  const panel=page.locator('#public-tables');
  await panel.scrollIntoViewIfNeeded();
  await panel.screenshot({path:info.outputPath('public-lobby.png')});
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.selectOption('#table-visibility','private');
  await expect(page.locator('#create-label')).toHaveText('Create Private Table');
  await page.locator('#close-lobby-options').click();
  await expect(page.locator('#lobby-options')).toBeHidden();
  tables.length=0;
  const joining=page.waitForRequest('**/api/room/'+id+'/join');
  await page.locator('#open-tables button').click();
  expect((await joining).method()).toBe('POST');
  await expect(page.locator('#toast')).toHaveText('Table already filled.');
  await expect(page.locator('#tables-status')).toContainText('No open tables');
  tables.push({id,host,format:'expanded'});
  await page.locator('#tables-refresh').click();
  await expect(page.locator('#open-tables li span')).toHaveText('Expanded');
  await expect(page.locator('#open-tables time')).toHaveText('—');
  for (const format of ['z','gt','expanded']) {
    tables.push({id:String(tables.length+1).repeat(32),host:'Host '+format,format,openedAt:Date.now()});
  }
  await page.locator('#tables-refresh').click();
  await expect(page.locator('#tables-count')).toHaveText('4');
  const entries=page.locator('#open-tables li:visible');
  const expand=page.locator('#tables-expand');
  if (width===360) {
    await expect(entries).toHaveCount(3);
    await expand.click();
    await expect(entries).toHaveCount(4);
    await expect(expand).toHaveAttribute('aria-expanded','true');
    await expand.click();
    await expect(entries).toHaveCount(3);
  } else {
    await expect(entries).toHaveCount(4);
    await expect(expand).toBeHidden();
  }
  await page.selectOption('#tables-filter','gt');
  await expect(entries).toHaveCount(1);
  await expect(entries.locator('strong')).toHaveText('Host gt');
  await expect(page.locator('#tables-count')).toHaveText('1');
  await expect(expand).toBeHidden();
  await expect(page.locator('#arena-format')).toHaveValue('expanded');
  await page.selectOption('#tables-filter','all');
  await expect(page.locator('#tables-count')).toHaveText('4');
});

test('regional deck changes eligibility with the format and reaches the Expanded draw on a phone',async({page})=>{
  test.setTimeout(60000);
  const {regionalDeck}=await import('./arena-regional-fixture.js');
  const deck={...regionalDeck(),id:'regional'};
  const tuff={...deck,id:'tf',name:'Tuff Enuff',cards:[{id:'tuff-enuff-tf4-orange-smackdown',qty:3},...deck.cards.slice(1)]};
  await page.route('**/api/decks',r=>r.fulfill({json:{data:{active:deck.id,decks:[deck,tuff]}}}));
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/arena/');
  await page.locator('#open-practice').click();
  const own=page.locator('#lobby-deck'),format=page.locator('#arena-format');
  const status=page.locator('#lobby-deck-status');
  await own.selectOption('tf');
  await expect(format).toHaveValue('expanded');
  await expect(page.locator('#format-description')).toContainText('including Tuff Enuff');
  await expect(status).toBeHidden();
  await format.selectOption('z');
  await expect(status).toContainText('Tuff Enuff');
  await format.selectOption('expanded');
  await own.selectOption('regional');
  await expect(status).toBeHidden();
  for(const [value,wrong] of [['gt','Supreme West Kai'],['z',"Trunks' Reconstruction"]]){
    await format.selectOption(value);
    await expect(status).toContainText(wrong);
    await expect(own).toHaveAttribute('aria-invalid','true');
  }
  await format.selectOption('expanded');
  await own.selectOption('tf');
  await expect(own).not.toHaveAttribute('aria-invalid','true');
  await page.locator('#practice').click();
  await page.getByRole('button',{name:'Choose Sensei Cards'}).click();
  await expect(page.locator('#sensei-setup-cards input')).toHaveCount(6);
  await expect(page.locator('#sensei-outgoing-cards input')).toHaveCount(80);
  await expect(page.locator('#sensei-outgoing-cards label').filter({hasText:'Orange Smackdown'})).toHaveCount(3);
  await page.getByRole('button',{name:'Skip Swaps & Start'}).click();
  const panel=page.locator('#power-response');
  await expect(panel.locator('h3')).toHaveText("You're Invited",{timeout:12000});
  const seam=await page.locator('.mat-controls').boundingBox();
  const prompt=await panel.boundingBox();
  expect(Math.abs(prompt.x+prompt.width/2-seam.x-seam.width/2)).toBeLessThan(1);
  expect(Math.abs(prompt.y+prompt.height/2-seam.y)).toBeLessThan(1);
  await expect(panel).toHaveCSS('position','absolute');
  await expect(panel.getByRole('button',{name:'Skip'})).toBeInViewport();
  await panel.getByRole('button',{name:'Use effect'}).click();
  await expect(panel.locator('h3')).toHaveText('Victorious Drill');
  await panel.getByRole('button',{name:'Use effect'}).click();
  await expect(page.locator('.shared-playmat #power-response')).toHaveCount(0);
  await panel.getByRole('radio',{name:'Victorious Drill'}).check();
  await panel.getByRole('button',{name:'Confirm Choice'}).click();
  await expect(page.locator('.draw-order button')).toHaveCount(6,{timeout:12000});
  await page.getByRole('button',{name:'Draw 3'}).click();
  await expect(page.locator('#hand .card')).toHaveCount(3);
  await expect(page.locator('#turn-bar .phase-name')).toHaveText('Planning');
});

test('Caught Off Guard Drill can be named from the search input after a search places it',async({page})=>{
  test.setTimeout(60000);
  const {newGame,addPlayer,act}=await import('../public/game.js');
  const {practiceDeck}=await import('../public/practice-deck.js');
  const {printing}=await import('./arena-regional-fixture.js');
  const game=newGame('expanded');
  for (const i of [0,1]) {
    addPlayer(game,'a'+i,'Player '+i);
    act(game,i,{type:'load',deck:practiceDeck(!!i)});
  }
  act(game,0,{type:'start'});
  for (const i of [0,1])act(game,i,{type:'ready'});
  Object.assign(game,{phase:'Combat',turn:0,combatActor:0,combatId:1,combatSequence:0});
  const setup=printing(14),zones=game.players[0].zones;
  zones.noncombat=[setup];zones.deck.unshift(printing(33));
  act(game,0,{type:'usePower',from:'noncombat',key:'card',uid:setup.uid,previousUse:0});
  await page.setViewportSize({width:360,height:780});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.addInitScript(game=>sessionStorage.setItem('score-arena-session-v1',JSON.stringify({kind:'practice',version:1,seat:0,game})),game);
  await page.goto('/arena/');
  const panel=page.locator('#power-response');
  const pick=async title=>{
    await panel.getByRole('radio',{name:title,exact:true}).check();
    await panel.getByRole('button',{name:'Confirm Choice'}).click();
  };
  await panel.getByRole('searchbox').fill('caught off guard');
  await pick('Caught Off Guard Drill');
  await pick('Caught Off Guard Drill');
  await expect(panel.locator('h3')).toHaveText('Caught Off Guard Drill');
  await panel.getByRole('searchbox').fill('orange stare down');
  await pick('Orange Stare Down');
  await expect(panel).toBeHidden();
  const board=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game);
  expect(board.players[0].zones.drills[0].namedCard).toBe('Orange Stare Down');
  expect(board.lastTriggers.notices[0].detail).toContain('Orange Stare Down');
});

test('Drills match the dock size and stay close to both players’ Mastery and Sensei after resizing',async({page},testInfo)=>{
  test.setTimeout(60000);
  const {newGame,addPlayer,act}=await import('../public/game.js');
  const {playtestDeck}=await import('../public/practice-deck.js');
  const game=newGame('z');
  for(const i of [0,1]){
    addPlayer(game,'a'+i,'Player '+i);
    act(game,i,{type:'load',deck:playtestDeck(!!i)});
  }
  act(game,0,{type:'start'});
  for(const i of [0,1])act(game,i,{type:'ready'});
  game.phase='Planning';
  for(const p of game.players){
    const z=p.zones;
    z.drills.push(z.deck.splice(z.deck.findIndex(c=>c.id==='saiyan-128-red-knee-pick-drill'),1)[0]);
  }
  await page.addInitScript(game=>sessionStorage.setItem('score-arena-session-v1',JSON.stringify({kind:'practice',version:1,seat:0,game})),game);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/arena/');
  await expect(page.locator('.free-zone[data-zone=drills] .card')).toHaveCount(2);
  for(const [width,height] of [[800,1146],[390,844],[844,390],[1440,900]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const rows=await page.locator('.arena-mat').evaluateAll(mats=>mats.map(mat=>{
      const rect=selector=>mat.querySelector(selector).getBoundingClientRect();
      const drill=rect('[data-zone=drills] .card'), mastery=rect('[data-zone=mastery] .card'), sensei=rect('[data-zone=senseiDeck] .pile-cover');
      const opponent=!!mat.closest('.opponent');
      return {opponent,drill:drill.width,mastery:mastery.width,sensei:sensei.width,
        heightDiff:Math.abs(drill.height-sensei.height),offset:Math.abs(sensei.right-drill.right),
        gap:opponent?drill.top-sensei.bottom:sensei.top-drill.bottom};
    }));
    for(const row of rows){
      const info=width+'px '+JSON.stringify(row);
      expect(Math.abs(row.drill-row.mastery),info).toBeLessThan(1);
      expect(Math.abs(row.drill-row.sensei),info).toBeLessThan(1);
      expect(row.heightDiff,info).toBeLessThan(1);
      expect(row.offset,info).toBeLessThan(2);
      expect(row.gap,info).toBeGreaterThanOrEqual(8);
      expect(row.gap,info).toBeLessThanOrEqual(24);
    }
    if(width===800)await page.locator('#board').screenshot({path:testInfo.outputPath('drill-rows.png')});
  }
});

test('draw order swaps by dragging across groups, cancels safely and submits the exact six only once',async({page})=>{
  test.setTimeout(60000);
  await page.setViewportSize({width:1150,height:830});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/arena/');
  await page.locator('#open-practice').click();
  await page.locator('#practice').click();
  await page.locator('#start-practice-match').click();
  const tiles=page.locator('.draw-order button'),ghost=page.locator('.draw-drag-card');
  const zones=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game.players[0].zones);
  await expect(tiles).toHaveCount(6,{timeout:12000});
  const original=(await zones()).deck.map(c=>c.uid);
  const reset=page.getByRole('button',{name:'Reset',exact:true});
  async function moveTo(tile) {
    const r=await tile.boundingBox();
    await page.mouse.move(r.x+r.width/2,r.y+r.height/2,{steps:4});
    return r;
  }
  async function begin(from,to) {
    await moveTo(tiles.nth(from));
    await page.mouse.down();
    const target=await moveTo(tiles.nth(to));
    await expect(ghost).toBeVisible();
    await expect(tiles.nth(to)).toHaveClass(/draw-drop-target/);
    const box=await ghost.boundingBox();
    expect(Math.abs(box.x-target.x)).toBeLessThan(2);
    expect(Math.abs(box.y-target.y)).toBeLessThan(2);
  }
  await begin(0,4);
  await page.mouse.move(2,2);
  await page.mouse.up();
  await expect(reset).toBeDisabled();
  await begin(4,0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
  await expect(reset).toBeDisabled();
  await begin(4,0);
  await page.mouse.up();
  await expect(reset).toBeEnabled();
  await expect(page.locator('.draw-order [aria-pressed=true]')).toHaveCount(0);
  await expect(ghost).toHaveCount(0);
  await reset.click();
  await expect(reset).toBeDisabled();
  await begin(5,1);
  await page.mouse.up();
  await begin(2,0);
  await page.mouse.up();
  await tiles.nth(3).press('Enter');
  await tiles.nth(4).press('Enter');
  const before=await zones();
  expect(before.hand).toHaveLength(0);
  expect(before.deck.map(c=>c.uid)).toEqual(original);
  await page.getByRole('button',{name:'Draw 3',exact:true}).click();
  await expect(tiles).toHaveCount(0);
  const after=await zones();
  expect(after.hand.map(c=>c.uid)).toEqual([original[2],original[5],original[0]]);
  expect(after.deck.map(c=>c.uid)).toEqual([original[4],original[3],original[1],...original.slice(6)]);
});

test('drag a kept card into the Expanded draw on a phone',async({page,browserName})=>{
  test.setTimeout(60000);
  await page.setViewportSize({width:360,height:700});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/arena/');
  await page.locator('#open-practice').click();
  await page.locator('#practice').click();
  await page.locator('#start-practice-match').click();
  const tiles=page.locator('.draw-order button');
  await expect(tiles).toHaveCount(6,{timeout:12000});
  const zones=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('score-arena-session-v1')).game.players[0].zones);
  const order=(await zones()).deck.map(c=>c.uid);
  const center=async i=>{
    const r=await tiles.nth(i).boundingBox();
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  };
  const from=await center(5),to=await center(0);
  // Exercise native touch when available, plus Firefox's narrow pointer layout.
  const cdp=browserName==='chromium'?await page.context().newCDPSession(page):null;
  if(cdp) {
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[to]});
  } else {
    await page.mouse.move(from.x,from.y);
    await page.mouse.down();
    await page.mouse.move(to.x,to.y,{steps:4});
  }
  await expect(tiles.first()).toHaveClass(/draw-drop-target/);
  if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  else await page.mouse.up();
  await expect(page.locator('.draw-drag-card')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'View card',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Draw 3',exact:true}).click();
  await expect(tiles).toHaveCount(0);
  [order[0],order[5]]=[order[5],order[0]];
  const drawn=await zones();
  expect(drawn.hand.map(c=>c.uid)).toEqual(order.slice(0,3));
  expect(drawn.deck.map(c=>c.uid)).toEqual(order.slice(3));
});

test('lobby match chat and private deck image follow the player through reconnect',async({page},info)=>{
  const {newGame, addPlayer, act, view}=await import('../public/game.js');
  const {practiceDeck}=await import('../public/practice-deck.js');
  const game=newGame('expanded'), id='2'.repeat(32);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  // Names can be identical. Only the server's seat distinguishes the two sides.
  for(const seat of [0,1]){
    addPlayer(game,'token'+seat,'Player');
    act(game,seat,{type:'load',deck:practiceDeck(!!seat)});
  }
  const greeting='<b>Good luck</b>';
  act(game,0,{type:'chat',text:greeting});
  await page.route('**/api/room/*/resume',route=>route.fulfill({json:{id,seat:1}}));
  let publish;
  await page.routeWebSocket('**/api/room/*/socket',socket=>{
    publish=()=>socket.send(JSON.stringify({type:'state',seat:1,game:view(game,1)}));
    socket.onMessage(message=>{
      if(message==='ping'){socket.send('pong');return;}
      act(game,1,JSON.parse(message));
      publish();
    });
    publish();
  });
  await page.setViewportSize({width:1280,height:900});
  await page.goto('/arena/#'+id);
  const chat=page.locator('#match-chat'), input=chat.getByRole('textbox');
  const list=page.locator('#match-deck'), image=page.locator('#match-deck-image');
  const expectRoom=async()=>{
    await expect(page.locator('#match-room')).toBeVisible();
    await expect(page.locator('#table')).toBeHidden();
    await expect(page.locator('.shared-playmat')).toBeHidden();
    await expect(page.locator('.arena-table-tools')).toBeHidden();
    await expect(page.locator('#battle-log')).toBeHidden();
    await expect(page.locator('#board .player-field')).toHaveCount(0);
    await expect(page.locator('[data-action=start]')).toBeHidden();
    await expect(chat).toBeVisible();
    await expect(list).toBeVisible();
    for(const selector of ['#match-chat-title','#match-deck-title','.match-sender strong','#match-deck h3']){
      await expect(page.locator(selector).first()).toHaveCSS('font-family',/JetBrains Sans/);
    }
  };
  await expectRoom();
  await expect(chat.locator('.match-rival p')).toHaveText(greeting);
  await expect(chat.locator('b')).toHaveCount(0);
  await expect(chat.locator('.match-rival time')).toHaveAttribute('datetime',/T/);
  await input.fill('Thanks!');
  await chat.getByRole('button',{name:'Send chat'}).click();
  await expect(input).toHaveValue('');
  await expect(chat.locator('.match-self p')).toHaveText('Thanks!');
  await expect(list).toContainText('Vegeta Lv. 1');
  await expect(list).not.toContainText('Goku Lv. 1');
  await expect(list.locator('#match-deck-size')).toHaveText('56 cards');
  await expect(list.locator('li').filter({hasText:'Red Lunge Punch'})).toContainText('3 ×');
  await expect(page.locator('#battle-log-content')).toBeHidden();
  await page.reload();
  await expectRoom();
  await expect(chat.locator('.match-self p')).toHaveText('Thanks!');
  await input.fill('Still typing');
  act(game,0,{type:'chat',text:'Ready?'});
  publish();
  await expect(chat.locator('.match-rival p').last()).toHaveText('Ready?');
  await expect(input).toHaveValue('Still typing');
  for(const width of [800,360]){
    await page.setViewportSize({width,height:844});
    await expectRoom();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await list.getByRole('button',{name:'Open as Image'}).click();
    await expect(image).toBeVisible();
    await expect(image.locator('img').first()).toHaveAttribute('alt','Vegeta');
    await expect(image.locator('#deck-image-title')).toHaveCSS('font-family',/^["']?Teko/);
    await expect(image.locator('#match-gallery h2').first()).toHaveCSS('font-family',/JetBrains Sans/);
    await expect(image.locator('figure').filter({hasText:'Red Lunge Punch'})).toHaveCount(1);
    await expect(image.locator('figure').filter({hasText:'Red Lunge Punch'})).toContainText('3 ×');
    await image.locator('a').first().click();
    await expect(page.locator('#deck-card-lightbox')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(image).toBeVisible();
    await image.getByRole('button',{name:'Close deck image'}).click();
    await expect(image).toBeHidden();
  }
  await chat.screenshot({path:info.outputPath('match-chat.png')});
  // Setup may start while the other player is inspecting a card.
  await list.getByRole('button',{name:'Open as Image'}).click();
  await image.locator('a').first().click();
  await expect(page.locator('#deck-card-lightbox')).toBeVisible();
  act(game,0,{type:'start'});
  publish();
  await expect(page.locator('#match-room')).toBeHidden();
  await expect(chat).toBeHidden();
  await expect(image).toBeHidden();
  await expect(page.locator('#deck-card-lightbox')).toBeHidden();
  await expect(page.locator('.shared-playmat')).toBeVisible();
  await expect(page.locator('#setup-bar [data-action=ready]')).toBeVisible();
  await page.locator('#battle-log-toggle').click();
  await page.locator('#open-match-chat').click();
  await expect(chat).toBeVisible();
  await expect(page.locator('#match-actions')).toBeHidden();
  await expect(input).toHaveValue('Still typing');
  await input.press('Enter');
  await expect(chat.locator('.match-self p').last()).toHaveText('Still typing');
  await page.locator('#close-match-chat').click();
  await expect(chat).toBeHidden();
  expect(errors).toEqual([]);
});

async function waitForProfileFilter(page) {
  // Complete the cover resize and accordion transition before targeting a moving link.
  const settle=el=>Promise.all(el.getAnimations().map(animation=>animation.finished));
  await page.locator('.profile-cover').evaluate(settle);
  await page.locator('#profile-filter').click();
  await expect(page.locator('#profile-filter')).toHaveAttribute('aria-expanded','true');
  await page.locator('#profile-filter-options').evaluate(settle);
}

test('profile ranks keep the cover while loading, and visitor history stays out of public preview',async({page})=>{
  await page.setViewportSize({width:800,height:1000});
  const user={id:'member',username:'reader',memberId:'reader-profile'};
  const member={member_id:user.memberId,author:'Reader',created_at:'2026-12-01',topic_count:12,reply_count:75};
  const recentVisitors=[{member_id:'visitor',author:'Visitor',visited_at:'2026-12-28'}];
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/auth/session',r=>r.fulfill({json:{user}}));
  await page.route('**/api/forum?**',async r=>{
    if(new URL(r.request().url()).searchParams.get('content')==='ranks')await pending;
    await r.fulfill({json:{authenticated:true,myMemberId:user.memberId,member,recentVisitors,
      visitorsEnabled:true,rankDates:[member.created_at,'2026-12-12']}});
  });
  await page.goto('/forums/#member/reader-profile');
  const rank=page.locator('a.profile-rank');
  await expect(rank).toContainText('Namekian');
  await expect(rank.getByRole('progressbar')).toHaveAttribute('aria-valuenow','37');
  await expect(page.locator('.profile-visitors li')).toContainText('Visitor');
  const cover=await page.locator('.profile-cover').elementHandle();
  await rank.press('Enter');
  try { await expect(page.getByRole('status',{name:'Loading ranks'})).toBeVisible(); }
  finally { release(); }
  await expect(page.locator('.rank-progress li')).toHaveCount(12);
  await expect(page.locator('.rank-progress [aria-current]')).toContainText('Namekian');
  await expect(page.locator('.rank-collection li')).toHaveCount(2);
  expect(await cover.evaluate(el=>el.isConnected)).toBe(true);
  await page.getByRole('link',{name:'View profile'}).click();
  await expect(rank).toBeVisible();
  await page.getByText('Public view').click();
  await expect(page.getByText('Exit preview')).toBeVisible();
  await expect(page.locator('.profile-visitors')).toHaveCount(0);
  await expect(rank).toHaveAttribute('href',/#member\/reader-profile\?content=ranks&preview=1/);
});

test('member activity keeps its header, and profile controls respect motion and keyboard preferences',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'no-preference'});
  const user={id:'member',username:'reader',displayName:'Reader',memberId:'reader-profile'};
  const member={member_id:user.memberId,author:user.displayName,created_at:'2026-12-20',about:'Here to play.'};
  await page.route('**/api/auth/session',route=>route.fulfill({json:{user}}));
  await page.route('**/api/forum?**',route=>route.fulfill({json:{authenticated:true,myMemberId:user.memberId,member,activity:[]}}));
  await page.goto('/forums/#member/reader-profile');
  const toggle=page.locator('#profile-edit-toggle');
  await toggle.click();
  await expect(page.locator('#profile-edit-options')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await toggle.click();
  await page.locator('#profile-edit-options [data-editor="profile"]').click();
  const dialog=page.locator('#profile-edit-dialog');
  await expect(dialog.getByLabel('About me')).toHaveValue(member.about);
  await expect(dialog).toHaveCSS('animation-name','community-panel-enter');
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(toggle).toBeFocused();
  const cover=page.locator('.profile-cover');
  const before=await cover.evaluate(el=>el.offsetHeight);
  const header=await cover.elementHandle();
  await page.getByRole('link',{name:'See my activity'}).click();
  const filter=page.locator('#profile-filter');
  await expect(filter).toBeVisible();
  await expect.poll(()=>cover.evaluate(el=>el.offsetHeight)).toBeLessThan(before);
  expect(await header.evaluate(el=>el.isConnected)).toBe(true);
  await expect(page.locator('.profile-full')).toHaveCSS('animation-name','community-panel-enter');
  await waitForProfileFilter(page);
  await page.locator('#profile-filter-options').getByRole('link',{name:'Replies'}).click();
  await expect(page.locator('#profile-feed-title')).toHaveText('Replies by Reader');
  await expect(filter).toHaveAttribute('aria-expanded','false');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('link',{name:'View profile'}).click();
  await expect(page.locator('.profile-about')).toBeVisible();
  await expect(page.locator('.profile-body')).toHaveCSS('animation-name','none');
  await expect(cover).toHaveCSS('transition-duration','0s');
  await page.locator('#profile-camera').click();
  await expect(page.locator('#profile-avatar-dialog')).toHaveCSS('animation-name','none');
  await page.keyboard.press('Escape');
  await expect(page.locator('#profile-avatar-dialog')).toHaveCount(0);
});

for(const width of [390,1440])test(`account menu username opens a public preview at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  const user={id:'owner',username:'player',displayName:'Player',memberId:'member-id',isAdmin:true};
  const member={member_id:user.memberId,author:user.displayName,created_at:'2026-12-20',topic_count:1};
  await page.route('**/api/auth/session',r=>r.fulfill({json:{user}}));
  await page.route('**/api/forum?**',r=>r.fulfill({json:{authenticated:true,myMemberId:user.memberId,member,activity:[]}}));
  await page.goto('/account/');
  await expect(page.locator('#overview .settings-public')).toHaveAttribute('href','/forums/#member/member-id?preview=1');
  await expect(page.locator('#overview .settings-shortcuts a')).toHaveCount(5);
  await page.locator('summary#account-nav').click();
  await page.locator('.account-menu-profile').click();
  await expect(page.locator('.profile-name h1')).toHaveText('Player');
  await expect(page.locator('#profile-edit-toggle, #profile-camera, [data-editor]')).toHaveCount(0);
  await expect(page.locator('.profile-cover')).toHaveCSS('background-image',/profile-slate\.svg/);
  await page.locator('.profile-switch').click();
  await waitForProfileFilter(page);
  await page.locator('#profile-filter-options').getByText('Replies').click();
  await expect(page.locator('#profile-feed-title')).toHaveText('Replies by Player');
  await expect(page.locator('#profile-edit-toggle, #profile-camera')).toHaveCount(0);
  await page.getByText('Exit preview').click();
  await page.locator('#profile-edit-toggle').click();
  await page.getByRole('button',{name:'Change cover'}).click();
  await expect(page.locator('#profile-cover-dialog')).toBeVisible();
  await expect(page.locator('#profile-cover-dialog [type=submit]')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('#profile-cover-dialog')).toHaveCount(0);
  await expect(page.locator('#profile-edit-toggle')).toBeFocused();
  await page.locator('summary#account-nav').click();
  await page.locator('.account-menu-profile').click();
  await expect(page.locator('#profile-feed-title')).toHaveText('Recent activity');
  await expect(page.locator('.account-menu-profile')).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.goto('/account/#community-profile');
  await page.locator('.settings-cover').click();
  await expect(page.locator('#profile-cover-dialog')).toBeVisible();
});
