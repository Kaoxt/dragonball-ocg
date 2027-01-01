import {test, expect} from '@playwright/test';
import {practiceDeck} from '../public/practice-deck.js';

async function registerLobbyPlayer(page, baseURL) {
  test.skip(!['localhost','127.0.0.1'].includes(new URL(baseURL).hostname), 'Local accounts only');
  const name = 'lobby_' + crypto.randomUUID().slice(0,8);
  const response = await page.request.post('/api/auth/register', {
    headers:{Origin:new URL(baseURL).origin},
    data:{username:name,password:crypto.randomUUID(),acceptedTerms:true}
  });
  expect(response.status()).toBe(201);
  return name;
}

test('lobby chat shares member messages with guests before anyone creates a table', async ({page, browser, baseURL}) => {
  test.setTimeout(90000);
  const name = await registerLobbyPlayer(page,baseURL);
  const guest = await browser.newPage({baseURL,viewport:{width:360,height:780}});
  try {
    await Promise.all([page.goto('/arena/'),guest.goto('/arena/')]);
    await expect(guest.locator('#lobby-chat-login')).toBeVisible();
    await expect(guest.locator('#lobby-input')).toBeHidden();
    await expect(page.locator('#lobby-send')).toBeVisible();
    // A quiet member is present without having to send a message first.
    for (const client of [page,guest]) {
      const toggle = client.locator('#lobby-members-toggle');
      await expect(toggle).toHaveAttribute('aria-expanded','false');
      await expect(client.locator('#lobby-members')).toBeHidden();
      await toggle.click();
      await expect(client.locator('#lobby-members').getByText(name,{exact:true})).toHaveCount(1,{timeout:20000});
      await expect(client.locator('#lobby-guests')).toBeVisible({timeout:20000});
    }
    const message = 'Anyone for <b>Expanded</b>? ' + name;
    await page.locator('#lobby-input').fill(message);
    await page.locator('#lobby-send').click();
    await expect(page.locator('#lobby-input')).toHaveValue('');
    for (const client of [page,guest]) {
      const row = client.locator('#lobby-messages li').filter({hasText:message});
      await expect(row).toHaveCount(1,{timeout:20000});
      await expect(row.locator('.sender b')).toHaveText(name);
      await expect(row.locator('p b')).toHaveCount(0);
      await expect(client.locator('#match-room')).toBeHidden();
    }
  } finally {
    await guest.close();
  }
});

test('lobby chat syncs tags, edits, deletion and image attachments between members', async ({page,browser,baseURL}) => {
  test.setTimeout(195000);
  const sender = await registerLobbyPlayer(page,baseURL);
  const recipient = await browser.newPage({baseURL,viewport:{width:390,height:844}});
  try {
    const name = await registerLobbyPlayer(recipient,baseURL);
    await recipient.goto('/forums/');
    await page.goto('/arena/');
    await page.locator('#lobby-members-toggle').click();
    await expect(page.locator('#lobby-members').getByText(name,{exact:true})).toBeVisible({timeout:20000});
    const input = page.locator('#lobby-input');
    const send = page.locator('#lobby-send');
    const message = 'Ready for a game? @' + name;
    await input.fill(message);
    await page.locator('#lobby-mention-list [role=option]').filter({hasText:name}).click();
    await send.click();
    await expect(input).toHaveValue('');

    const inbox = async () => (await recipient.request.get('/api/forum?view=notifications')).json();
    const {notifications,unreadCount} = await inbox();
    expect(unreadCount).toBe(1);
    expect(notifications).toHaveLength(1);
    const [notice] = notifications;
    expect(notice).toMatchObject({reason:'mention',topicTitle:'Arena Lobby Chat',actor:{author:sender},url:expect.stringMatching(/^\/arena\/\?lobbyMessage=[1-9]\d*$/)});
    await recipient.goto('/forums/#notifications');
    const link = recipient.locator(`[data-notification="${notice.id}"]`);
    await expect(link).toHaveText(sender + ' tagged you in Arena Lobby Chat');
    await expect(link).toHaveAttribute('href',notice.url);
    await link.click();
    await expect(recipient.locator('#lobby-messages .message.lobby-target p')).toHaveText(message,{timeout:20000});
    expect((await inbox()).unreadCount).toBe(0);

    const row = client => client.locator('#lobby-messages .message').filter({hasText:'@' + name});
    await expect(row(recipient).getByRole('button',{name:/^(Edit|Delete)$/})).toHaveCount(0);
    await row(page).hover();
    await row(page).getByRole('button',{name:'Edit',exact:true}).click();
    await expect(input).toHaveValue(message);
    await expect(send).toHaveText('Save');
    const updated = message + ' Let’s play Expanded.';
    await input.fill(updated);
    await send.click();
    for (const client of [page,recipient]) {
      await expect(row(client).locator('p')).toHaveText(updated,{timeout:20000});
      await expect(row(client).locator('.lobby-mention')).toHaveText('@' + name);
    }
    expect(await inbox()).toMatchObject({unreadCount:0,notifications:[{id:notice.id}]});

    page.once('dialog',dialog=>dialog.accept());
    await row(page).hover();
    await row(page).getByRole('button',{name:'Delete',exact:true}).click();
    for (const client of [page,recipient]) await expect(row(client)).toHaveCount(0,{timeout:20000});
    expect(await inbox()).toMatchObject({unreadCount:0,notifications:[]});

    await page.locator('#lobby-emoji').click();
    const choice = page.locator('#lobby-emojis button').first();
    const emoji = (await choice.innerText()).trim();
    expect(emoji).toMatch(/\p{Extended_Pictographic}/u);
    await choice.click();
    await expect(input).toHaveValue(emoji);
    const png = await page.evaluate(()=>{
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 48;
      canvas.getContext('2d').fillRect(0,0,48,48);
      return canvas.toDataURL().split(',')[1];
    });
    const attach = () => page.locator('#lobby-image-file').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    const preview = page.locator('#lobby-image-preview img');
    await attach();
    await expect(preview).toBeVisible();
    await page.locator('#lobby-image-remove').click();
    await expect(preview).toBeHidden();
    await attach();
    await expect(preview).toBeVisible();
    await send.click();
    for (const client of [page,recipient]) {
      const posted = client.locator('#lobby-messages .message').filter({hasText:sender});
      await expect(posted.locator('p')).toHaveText(emoji,{timeout:20000});
      const image = posted.locator('.lobby-attachment img');
      await expect(image).toBeVisible();
      await expect.poll(()=>image.evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    }
  } finally {
    await recipient.close();
  }
});

test('a host can copy, change and resume a six-character invite before a guest joins', async ({page:host,browser,baseURL}) => {
  test.setTimeout(60000);
  const guest = await browser.newPage({baseURL});
  try {
    await host.setViewportSize({width:360,height:800});
    await host.addInitScript(() => Object.defineProperty(navigator,'clipboard',{
      value:{writeText:async text=>{window.copiedInvite=text;}}
    }));
    await host.goto('/arena/');
    await host.locator('#open-create').click();
    await host.locator('#name').fill('Host');
    await host.selectOption('#table-visibility','private');
    await host.locator('#create').click();
    await expect(host.locator('#match-deck')).toBeVisible();
    const roomURL = host.url();
    const code = host.locator('#invite-code');
    await expect(code).toBeVisible();
    await expect(code).toHaveText(/^[A-Z0-9]{6}$/);
    const original = await code.innerText();
    await host.locator('#copy-invite').click();
    await expect.poll(() => host.evaluate(() => window.copiedInvite)).toBe(original);

    // Distinct per table so parallel tests and interrupted runs don't reserve one shared code.
    const custom = (original.startsWith('0') ? '1Z' : '0Z') + roomURL.slice(-4).toUpperCase();
    await host.locator('#change-invite').click();
    await host.locator('#invite-input').fill('ABC');
    await host.locator('#save-invite').click();
    await expect(host.locator('#invite-error')).toBeVisible();
    await host.locator('#cancel-invite').click();
    await expect(code).toHaveText(original);
    await host.locator('#change-invite').click();
    await host.locator('#invite-input').fill(custom.toLowerCase());
    await host.locator('#save-invite').click();
    await expect(code).toHaveText(custom);
    await host.reload();
    await expect(code).toBeVisible();
    await expect(code).toHaveText(custom);
    await host.locator('#copy-invite').click();
    await expect.poll(() => host.evaluate(() => window.copiedInvite)).toBe(custom);

    await guest.goto('/arena/');
    await guest.locator('#open-join').click();
    await guest.locator('#name').fill('Guest');
    await guest.locator('#room-code').fill(original);
    const rejected = guest.waitForResponse('**/api/rooms/join');
    await guest.locator('#join-form button').click();
    expect((await rejected).status()).toBe(404);
    await expect(guest.locator('#join-error')).toBeVisible();
    await expect(guest.locator('#match-room')).toBeHidden();
    await guest.locator('#room-code').fill(custom.toLowerCase());
    await guest.locator('#join-form button').click();
    await expect(guest).toHaveURL(roomURL);
    await expect(guest.locator('#match-room')).toBeVisible();
    await expect(host.locator('#match-start')).toBeEnabled();
    for (const page of [host,guest]) {
      await expect(page.locator('#invite-code:visible, #copy-invite:visible, #change-invite:visible')).toHaveCount(0);
    }
  } finally {
    await guest.close();
  }
});

test('two seats see combat reveals and a defender can keep a block, reconnect, and play it later', async ({browser, baseURL}) => {
  test.setTimeout(120000);
  const host = await browser.newPage({baseURL, viewport:{width:1120,height:840}});
  const guest = await browser.newPage({baseURL, viewport:{width:390,height:844}});
  const pages = [host, guest];
  try {
    // Keep the real Worker and its shuffle. Use the table's search and move
    // actions after the draw so this scenario starts from two legal decks.
    for (const page of pages) {
      await page.addInitScript(()=>{
        window.WebSocket=class extends WebSocket {
          constructor(...args) {
            super(...args);
            if(!this.url.includes('/api/room/'))return;
            window.tableSocket=this;
            this.addEventListener('message',e=>{
              if(e.data==='pong')return;
              const data=JSON.parse(e.data);
              if(data.type==='state')window.tablePlayer=data.game.players[data.seat];
            });
          }
        };
      });
      await page.goto('/arena/');
    }
    for(const [i,page] of pages.entries()) {
      const deck = practiceDeck(!!i);
      await page.selectOption('#lobby-deck','@import');
      await page.locator('#deck-text').fill(JSON.stringify(deck));
      await page.locator('#deck-form button[type=submit]').click();
    }
    await host.locator('#open-create').click();
    await host.selectOption('#arena-format','z');
    await host.selectOption('#table-visibility','private');
    await host.locator('#name').fill('Goku'); await host.locator('#create').click();
    await expect(host).toHaveURL(/#[a-f0-9]{32}$/);
    await expect(host.locator('#match-room #copy-invite')).toBeVisible();
    await expect(host.locator('#table')).toBeHidden();
    const room = new URL(host.url()).hash.slice(1);
    const directory=await guest.request.get('/api/rooms');
    expect((await directory.json()).tables.some(t=>t.id===room)).toBe(false);
    await guest.locator('#open-join').click();
    await guest.locator('#name').fill('Vegeta'); await guest.locator('#room-code').fill(room);
    await guest.locator('#join-form button').click();
    await host.locator('[data-action=start]').click();
    for (const page of pages) await page.locator('[data-action=ready]').click();
    await host.getByRole('button',{name:'Continue', exact:true}).click();
    await host.getByRole('button',{name:'Enter Combat', exact:true}).click();
    await expect(guest.locator('#turn-bar .phase-name')).toHaveText('Attack',{timeout:15000});
    await expect(guest.locator('#hand .card')).toHaveCount(3);
    for (const page of pages) {
      await expect(page.locator('#arena-combat-notice')).toBeHidden();
      await expect(page.locator('#arena-draw-layer')).toBeHidden({timeout:15000});
    }
    for (const [i,page] of pages.entries()) {
      await page.evaluate(async id=>{
        const ws=window.tableSocket;
        const play=action=>new Promise((resolve,reject)=>{
          const receive=e=>{
            if(e.data==='pong')return;
            ws.removeEventListener('message',receive);
            const msg=JSON.parse(e.data);
            msg.type==='error'?reject(Error(msg.error)):resolve();
          };
          ws.addEventListener('message',receive);
          ws.send(JSON.stringify(action));
        });
        for(const {uid} of window.tablePlayer.zones.hand)
          await play({type:'move',from:'hand',to:'deck',uid,bottom:true});
        await play({type:'search'});
        for(const {uid} of window.tablePlayer.searchCards.filter(c=>c.id===id))
          await play({type:'move',from:'deck',to:'hand',uid});
        await play({type:'shuffle'});
      }, i?'frieza-p9-red-blocking-hand':'saiyan-006-red-lunge-punch');
      await expect(page.locator('#hand .card')).toHaveCount(3);
    }
    let forecast;
    const attack = async () => {
      await host.locator('#hand .can-attack').first().press('Enter');
      forecast = (await host.locator('#inspect .attack-damage-preview').innerText()).replace('If unblocked · ', 'Damage · ');
      await host.locator('#close-card-zoom').click();
      await host.locator('#hand .can-attack').first().press('Shift+Enter');
    };
    await attack();
    await expect(host.locator('#combat-response-status')).toHaveText('Waiting for Vegeta');
    await expect(host.locator('#arena-play-reveal-name')).toHaveText('Red Lunge Punch');
    await expect(host.locator('#arena-play-reveal-destination')).toHaveText(forecast);
    await expect(guest.locator('#combat-response-art')).toBeVisible();
    await expect(guest.locator('#arena-play-reveal')).toBeHidden();
    await expect(host.locator('#choose-defense')).toBeHidden();
    await expect(guest.locator('[data-action=damage]')).toHaveCount(0);
    await guest.locator('#choose-defense').click();
    await expect(guest.locator('.defense-option')).toHaveCount(3);
    await guest.locator('#defense-close').click();
    await expect(guest.locator('#hand .card')).toHaveCount(3);
    await guest.locator('#take-hit').click();
    for(const page of pages) await expect(page.locator('#combat-response')).toBeHidden();
    await expect(guest.locator('#hand .card')).toHaveCount(3);
    await expect(host.locator('#log')).toContainText('took the hit from Red Lunge Punch');
    await guest.locator('[data-action=passAttack]').click();
    await attack();
    await expect(guest.locator('#combat-response')).toBeVisible();
    await guest.reload();
    await expect(guest.locator('#combat-response-name')).toHaveText('Red Lunge Punch');
    await expect(guest.locator('#arena-play-reveal')).toBeHidden();
    await guest.locator('#hand .can-defend').first().press('Enter');
    await guest.getByRole('button',{name:'Block with this card',exact:true}).click();
    for(const page of pages) {
      await expect(page.locator('#arena-play-reveal[data-combat=block] #arena-play-reveal-name')).toHaveText('Red Blocking Hand');
      await expect(page.locator('#arena-play-reveal-destination')).toHaveText('Stopped Red Lunge Punch');
      await expect(page.locator('#log')).toContainText('blocked Red Lunge Punch with Red Blocking Hand.');
    }
    await expect(guest.locator('#hand .card')).toHaveCount(2);
  } finally {
    await Promise.all(pages.map(page=>page.close()));
  }
});

test('a public table is unlisted on join and both players stay in chat until the host starts setup',async({browser,baseURL},info)=>{
  test.setTimeout(90000);
  const host=await browser.newPage({baseURL,viewport:{width:1240,height:900}});
  const guest=await browser.newPage({baseURL,viewport:{width:390,height:844}});
  const tables=async()=> (await (await guest.request.get('/api/rooms')).json()).tables;
  try {
    await host.goto('/arena/');
    await host.locator('#open-create').click();
    await host.locator('#name').fill('Lobby host');
    await host.locator('#create').click();
    await expect(host).toHaveURL(/#[a-f0-9]{32}$/);
    const room=host.url().split('#')[1];
    await expect.poll(tables).toContainEqual(expect.objectContaining({
      id:room,host:'Lobby host',format:'expanded',avatarUrl:expect.any(String),openedAt:expect.any(Number)
    }));
    const publicTable=(await tables()).find(t=>t.id===room);
    expect(Object.keys(publicTable).sort()).toEqual(['avatarUrl','format','host','id','openedAt']);
    expect(publicTable).not.toHaveProperty('inviteCode');
    await expect(host.locator('#match-room #leave-match')).toBeVisible();
    await expect(host.locator('#table')).toBeHidden();
    await expect(host.locator('[data-action=start]')).toBeDisabled();
    await expect(host.locator('#match-room #chat')).toBeInViewport();
    await host.locator('#chat').fill('Want to play Expanded?');
    await host.locator('#chat').press('Enter');
    await expect(host.locator('.match-self p')).toHaveText('Want to play Expanded?');
    await host.screenshot({path:info.outputPath('waiting-host.png')});
    await guest.goto('/arena/');
    await guest.locator('#open-create').click();
    await guest.locator('#name').fill('Guest');
    await guest.selectOption('#arena-format','z');
    await guest.locator('#close-lobby-options').click();
    await guest.locator('[data-room="'+room+'"]').click();
    await expect(host.locator('[data-action=start]')).toBeEnabled();
    await expect(guest.locator('#match-format')).toHaveText('Expanded');
    await expect(guest.locator('[data-action=start]')).toBeHidden();
    for(const page of [host,guest]){
      await expect(page.locator('#match-room #chat')).toBeVisible();
      await expect(page.locator('#table')).toBeHidden();
      await expect(page.locator('#close-match-chat')).toBeHidden();
    }
    await expect.poll(async()=>(await tables()).some(t=>t.id===room)).toBe(false);
    await expect(guest.locator('.match-rival p')).toHaveText('Want to play Expanded?');
    await host.locator('#chat').fill('Good luck!');
    await guest.locator('#chat').fill('Ready!');
    await guest.locator('#chat').press('Enter');
    await expect(host.locator('.match-rival p')).toHaveText('Ready!');
    await expect(host.locator('#chat')).toHaveValue('Good luck!');
    await guest.reload();
    await expect(guest.locator('#match-room .match-self p')).toHaveText('Ready!');
    await expect(guest.locator('#match-room .match-rival p')).toHaveText('Want to play Expanded?');
    await expect(guest.locator('#match-room #chat')).toBeInViewport();
    await guest.screenshot({path:info.outputPath('guest-chat.png')});
    await host.getByRole('button',{name:'Go to Table'}).click();
    for(const page of [host,guest]){
      await expect(page.locator('#match-room')).toBeHidden();
      await expect(page.locator('#match-panel')).toBeHidden();
      await expect(page.locator('.shared-playmat')).toBeVisible();
      await expect(page.locator('#setup-bar .setup-format')).toHaveText('Expanded');
    }
    await guest.selectOption('#advancement-choice','discard');
    await expect(host.locator('#battle-log #log')).toContainText('will advance using 10 discarded cards.');
    await guest.reload();
    await expect(guest.locator('#advancement-choice')).toHaveValue('discard');
    await expect(guest.locator('#table')).toBeVisible();
    await expect(guest.locator('#match-room')).toBeHidden();
    await guest.locator('#battle-log-toggle').click();
    await guest.locator('#open-match-chat').click();
    await expect(guest.locator('.match-self p')).toHaveText('Ready!');
  } finally {
    await host.close();await guest.close();
  }
});

test('leaving an open table clears the chat draft before practice',async({page},info)=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/arena/');
  await page.locator('#open-create').click();
  await page.locator('#name').fill('Mobile host');
  await page.locator('#create').click();
  const back=page.getByRole('button',{name:'Back to Lobby'});
  await expect(back).toBeInViewport();
  await expect(page.locator('#match-room [data-action=start]')).toBeDisabled();
  await page.screenshot({path:info.outputPath('mobile-host.png')});
  const code=await page.locator('#invite-code').innerText();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  await page.locator('#chat').fill('An unsent message');
  await back.click();
  await expect.poll(()=>page.evaluate(async code=>(await fetch('/api/rooms/join',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code}),redirect:'manual'
  })).status,code)).toBe(404);
  await page.locator('#open-practice').click();
  await page.locator('#practice').click();
  await expect(page.locator('.shared-playmat #start-practice-match')).toBeVisible();
  await expect(page.locator('#battle-log #chat')).toHaveValue('');
});
