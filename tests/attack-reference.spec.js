import {test,expect} from '@playwright/test';

test('Chapter 6 compares both tables with the same ratings, including Z',async ({page},testInfo)=>{
  await page.goto('/rulebook/#damage');
  const chart=page.locator('.attack-lookup');
  const result=chart.locator('#pat-result');
  await chart.locator('[data-atk="3"][data-def="6"]').click();
  await expect(result).toHaveText('Base damage: 0 power stages');
  await chart.locator('[data-table="B"]').click();
  await expect(result).toHaveText('Base damage: 5 power stages');
  await expect(chart.locator('[data-table="B"]')).toHaveAttribute('aria-pressed','true');
  expect(await chart.locator('[data-table="B"]').evaluate(b=>getComputedStyle(b,'::before').backgroundImage)).toContain('gradient');
  await expect(chart.locator('td.selected-damage')).toHaveText('5');
  await expect(chart.locator('tr.is-row th b')).toHaveText('D');
  await expect(chart.locator('th.is-column')).toHaveText('G');
  await chart.locator('#at-swap').click();
  await expect(chart.locator('tr.is-row th b')).toHaveText('G');
  await expect(result).toHaveText('Base damage: 6 power stages');
  await page.evaluate(()=>document.fonts.ready);
  await chart.screenshot({path:testInfo.outputPath('rules-b.png')});
  await chart.locator('[data-table="A"]').click();
  await expect(result).toHaveText('Base damage: 4 power stages');
  await chart.screenshot({path:testInfo.outputPath('rules-a.png')});
  await chart.locator('#pat-attacker').selectOption('9');
  await chart.locator('[data-table="B"]').click();
  await expect(result).toHaveText('Base damage: 2 power stages (Z rating)');
  await expect(chart.locator('td.selected-damage')).toHaveCount(0);
  await chart.locator('[data-format="expanded"]').click();
  await expect(chart.locator('#pat-result')).toHaveText('Base damage: 2 power stages (Z rating)');
  await chart.locator('[data-format="gt"]').click();
  await expect(chart.locator('[data-table="B"]')).toBeHidden();
  await chart.locator('[data-atk="8"][data-def="0"]').click();
  await expect(result).toHaveText('Base damage: 17 power stages');
  await expect(chart.locator('#pat-attacker option[value="8"]')).toHaveText('I · 18,000,000+');
  await chart.screenshot({path:testInfo.outputPath('rules-gt.png')});
  await chart.locator('[data-format="expanded"]').click();
  await expect(chart.locator('[data-table="A"]')).toHaveAttribute('aria-pressed','true');
  await chart.locator('[data-atk="4"][data-def="2"]').click();
  await expect(result).toHaveText('Base damage: 5 power stages');
  await expect(chart.locator('tr.is-row th span')).toHaveText('5,800,000–8,549,999');
  await chart.locator('[data-table="B"]').click();
  await expect(chart.locator('tr.is-row th span')).toHaveText('2,400,000–3,549,999');
  await expect(result).toHaveText('Base damage: 3 power stages');
  await chart.locator('[data-table="A"]').click();
  await chart.locator('[data-atk="7"][data-def="6"]').click();
  await expect(result).toHaveText('Base damage: 3 power stages');
  await expect(chart.locator('[data-format="expanded"]')).toHaveCSS('box-shadow',/inset/);
  await expect(chart.locator('[data-format="z"]')).toHaveCSS('box-shadow','none');
  await chart.screenshot({path:testInfo.outputPath('rules-expanded.png')});
  await expect(chart.locator('#at-title')).toHaveCSS('font-family',/AT Teko/);
  await expect(chart.locator('td.selected-damage')).toHaveCSS('font-family',/Arena Battle Numerals Condensed/);
  await expect(chart.locator('tr.is-row th b')).toHaveCSS('font-family',/Barlow Condensed/);
  await expect(chart.locator('th.is-column')).toHaveCSS('font-family',/Barlow Condensed/);
  for (const width of [320,390,640,768,1024]) {
    await page.setViewportSize({width,height:850});
    expect(await chart.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    expect(await chart.locator('.at-player,.at-grid th,.at-grid td').evaluateAll(nodes=>
      nodes.filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>node.textContent.trim()))).toEqual([]);
    if (width===390) await chart.screenshot({path:testInfo.outputPath('rules-expanded-mobile.png')});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

async function expectDockedTable(page) {
  const open=page.locator('#open-attack-table');
  await expect(open).toBeInViewport({ratio:.99});
  await expect.poll(()=>open.evaluate(button=>{
    const tab=button.getBoundingClientRect();
    const mat=document.querySelector('.shared-playmat').getBoundingClientRect();
    const sensei=document.querySelector('#board .player-field:not(.opponent) .sensei-pile .pile-open').getBoundingClientRect();
    const middle=sensei.top+sensei.height/2;
    const y=Math.max(0,mat.top,Math.min(middle-tab.height/2,Math.min(mat.bottom,innerHeight)-tab.height));
    return {
      overlap:Math.max(0,sensei.right-tab.left),
      edgeError:Math.abs(tab.right-mat.right),
      verticalError:Math.abs(tab.top-y),
    };
  })).toEqual({overlap:0,edgeError:expect.closeTo(0,0),verticalError:expect.closeTo(0,0)});
}

for (const width of [1440,800,390,320]) test(`Arena slide-out follows the field and keeps previews local at ${width}px`,async ({page},testInfo)=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.setViewportSize({width,height:880});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/arena/');
  await page.evaluate(async()=>{
    const {newGame,addPlayer,act}=await import('/game.js');
    const {practiceDeck}=await import('/practice-deck.js');
    const {catalog}=await import('/cards/catalog.js');
    const g=newGame();
    addPlayer(g,'a','Player 1');addPlayer(g,'b','Player 2');
    for(let i=0;i<2;i++)act(g,i,{type:'load',deck:practiceDeck(!!i)});
    act(g,0,{type:'start'});act(g,0,{type:'ready'});act(g,1,{type:'ready'});
    g.phase='Combat';g.turn=g.combatActor=0;
    g.players[0].stages=0;g.players[1].stages=5;
    const house=catalog.find(c=>c.id==='majin-buu-073-majin-buu-s-house');
    g.players[1].zones.location=[{...house,uid:crypto.randomUUID()}];
    sessionStorage.setItem('score-arena-session-v1',JSON.stringify({kind:'practice',game:g,seat:0,version:1}));
  });
  await page.reload();
  const open=page.locator('#open-attack-table');
  const drawer=page.locator('#attack-table-drawer');
  await expect(open.locator('b')).toHaveText('B');
  const notice=page.locator('#arena-effect-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toHaveCSS('background-color','rgb(255, 129, 0)');
  await expectDockedTable(page);
  const tab=await open.boundingBox(), orange=await notice.boundingBox();
  expect(tab.height).toBeCloseTo(orange.height,1);
  await expect(open).toHaveCSS('border-radius','5px 0px 0px 5px');
  await expect(open).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(open).toHaveCSS('background-image',/rgb\(226, 16, 59\)/);
  expect(tab.width).toBeCloseTo(orange.width*.105,1);
  await page.screenshot({path:testInfo.outputPath('tabs.png')});
  if(width===800) {
    // Signing in can grow the header after the match has been restored.
    const header=page.locator('.site-header');
    await header.evaluate(el=>el.style.minHeight=el.offsetHeight+8+'px');
    await expect.poll(async()=>(await open.boundingBox()).y).toBeCloseTo(tab.y+8,0);
    await header.evaluate(el=>el.style.removeProperty('min-height'));
    await expectDockedTable(page);
    await page.setViewportSize({width,height:390});
    await expectDockedTable(page);
    await page.evaluate(()=>scrollTo(0,200));
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);
    await expectDockedTable(page);
    await page.evaluate(()=>scrollTo(0,0));
    await page.setViewportSize({width,height:880});
    await expectDockedTable(page);
  }
  await open.click();
  await expect(drawer).toBeVisible();
  await expect(drawer.locator('.at-match')).toContainText('Table B in play');
  await expect(drawer.locator('td.selected-damage')).toHaveText('5');
  await expect(drawer.locator('[data-table="B"]')).toHaveAttribute('aria-pressed','true');
  await page.evaluate(()=>document.fonts.ready);
  const panel=await drawer.boundingBox(), mat=await page.locator('.shared-playmat').boundingBox();
  expect(panel.x).toBeCloseTo(Math.max(0,mat.x+mat.width-panel.width),0);
  expect(panel.y).toBeCloseTo(Math.max(0,Math.min(880,mat.y+mat.height)-panel.height),0);
  expect(await drawer.locator('[data-table="B"]').evaluate(b=>getComputedStyle(b,'::before').backgroundImage)).toContain('gradient');
  expect(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await drawer.screenshot({path:testInfo.outputPath('arena-b.png')});
  await drawer.locator('[data-table="A"]').click();
  await expect(drawer.locator('.selected-damage')).toHaveText('0');
  await expect(drawer.locator('.at-match')).toContainText('Preview · Match uses Focused Z, Table B');
  await drawer.locator('[data-format=gt]').click();
  await expect(drawer.locator('#at-switch')).toBeHidden();
  await drawer.getByRole('button',{name:'Use live ratings'}).click();
  await expect(drawer.locator('[data-format=z]')).toHaveAttribute('aria-pressed','true');
  await expect(drawer.locator('[data-table=B]')).toHaveAttribute('aria-pressed','true');
  await expect(drawer.locator('.selected-damage')).toHaveText('5');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await drawer.locator('.site-close').click();
  await expect(drawer).toBeHidden();
  await page.evaluate(()=>{
    const key='score-arena-session-v1',saved=JSON.parse(sessionStorage.getItem(key));
    saved.game.players[1].zones.location=[];saved.seat=1;
    sessionStorage.setItem(key,JSON.stringify(saved));
  });
  await page.reload();
  await expect(open.locator('b')).toHaveText('A');
  await expectDockedTable(page);
  await open.click();
  await expect(drawer.locator('.selected-damage')).toHaveText('0');
  if (width>1000) {
    await page.mouse.click(12,200);
    await expect(drawer).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('the live drawer uses the room format and remaps exact power values on Table B', async ({page},testInfo)=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/arena/');
  const drawer=page.locator('#attack-table-drawer');
  for (const format of ['expanded','gt','z']) {
    await page.evaluate(async format=>{
      const {newGame,addPlayer,act}=await import('/game.js');
      const {gtPracticeDeck,playtestDeck}=await import('/practice-deck.js');
      const {catalog}=await import('/cards/catalog.js');
      const gt=format==='gt';
      const g=newGame(format);
      for(const seat of [0,1]){
        addPlayer(g,'private-'+seat,'Player '+seat);
        act(g,seat,{type:'load',deck:(gt?gtPracticeDeck:playtestDeck)(!!seat)});
      }
      act(g,0,{type:'start'});act(g,0,{type:'ready'});act(g,1,{type:'ready'});
      g.phase='Combat';g.turn=g.combatActor=0;
      const card=id=>({...catalog.find(c=>c.id===id),uid:crypto.randomUUID()});
      const [p,q]=g.players;
      p.personalities[0]=card(gt?'super-17-101-vegeta-combat-ready':'babidi-099-goku-the-legendary');
      q.personalities[0]=card(gt?'baby-254-baby':'android-115-android-17');
      p.stages=gt?7:8;q.stages=gt?13:10;
      sessionStorage.setItem('score-arena-session-v1',JSON.stringify({kind:'practice',game:g,seat:0,version:1}));
    },format);
    await page.reload();
    await page.locator('#open-attack-table').click();
    const selected=drawer.locator('[data-format][aria-pressed=true]');
    await expect(selected).toHaveAttribute('data-format',format);
    await expect(selected).toHaveCSS('box-shadow',/inset/);
    await expect(drawer.locator('.at-match span')).toContainText({z:'Focused Z',gt:'Focused GT',expanded:'Expanded'}[format]);
    await expect(drawer.locator('.at-attacker .at-value span')).toHaveText('5,800,000');
    await expect(drawer.locator('.at-defender .at-value span')).toHaveText('1,500,000');
    await expect(drawer.locator('tr.is-row th b')).toHaveText(format==='z'?'G':'E');
    await expect(drawer.locator('th.is-column')).toHaveText(format==='z'?'D':'C');
    await expect(drawer.locator('.selected-damage')).toHaveText(format==='z'?'4':'5');
    if (format==='gt') {
      await expect(drawer.locator('[data-table="B"]')).toBeHidden();
    } else {
      await drawer.locator('[data-table="B"]').click();
      await expect(drawer.locator('tr.is-row th b')).toHaveText('G');
      await expect(drawer.locator('th.is-column')).toHaveText('D');
      await expect(drawer.locator('.selected-damage')).toHaveText('6');
      await drawer.locator('[data-table="A"]').click();
      await expect(drawer.locator('.selected-damage')).toHaveText(format==='z'?'4':'5');
      await expect(drawer.getByText('Use live ratings')).toBeHidden();
    }
    await drawer.screenshot({path:testInfo.outputPath('arena-'+format+'.png')});
    // Expanded and GT share bands. A format preview still needs to be distinct.
    await drawer.locator(format==='gt'?'[data-format=expanded]':'[data-format=gt]').click();
    await expect(drawer.getByText('Use live ratings')).toBeVisible();
    await expect(drawer.locator('.selected-damage')).toHaveText('5');
    await drawer.locator('.site-close').click();
    await page.locator('#open-attack-table').click();
    await expect(selected).toHaveAttribute('data-format',format);
    await expect(drawer.getByText('Use live ratings')).toBeHidden();
    await expect(drawer.locator('.selected-damage')).toHaveText(format==='z'?'4':'5');
    await drawer.locator('.site-close').click();
  }
});
