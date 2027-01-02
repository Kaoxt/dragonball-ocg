export { Community } from './community/worker.js';
import { API_SECURITY_HEADERS } from './community/security.js';
import { inviteCode, inviteLifetime } from './community/arena-lobby.js';
import { DurableObject } from 'cloudflare:workers';
import { newGame, addPlayer, act, view, rematchGame } from '../public/game.js';
import { recordBattle, tableVotes } from '../public/arena-learning.js';
import { observeHandChoice } from '../public/arena-hand-learning.js';
import { observeTableChoice } from '../public/arena-table-learning.js';
import {gtCompositeRequest} from './gt-composite.js';
import { cardPage } from './card-pages.js';
import { topicPage } from './community/topic-page.js';
import { cardAsset } from './card-assets.js';
import cardAssets from './card-assets-manifest.json';
const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { ...API_SECURITY_HEADERS, 'Cache-Control': 'no-store', ...headers } });
const token = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
const digest = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');
function cookie(req) { return /(?:^|;\s*)score_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get('Cookie') || '')?.[1]; }
const invalidCode = () => json({error:'Enter exactly 6 letters or numbers.'},400);
const missingCode = () => json({error:'This code is no longer available. Check with the host and try again.'},404);
const invitesOffline = () => json({error:'Invite codes are temporarily unavailable. Please try again.'},503);

// Browsers may contribute a single practice summary with a server-issued
// ticket. Only GameRoom can submit a multiplayer sample, via internal RPC.
async function practiceLearning(req, env, start) {
  if (req.method !== 'POST') return json({error:'POST required.'},405);
  if (req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    return json({error:'Send JSON.'},415);
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const key = (start ? 'arena-start:' : 'arena-finish:') + ip;
  if (env.ROOM_LIMITER && !(await env.ROOM_LIMITER.limit({key})).success)
    return json({error:'Too many requests.'},429,{'Retry-After':'60'});
  const invalid = () => json({error:'Invalid practice request.'},400);
  let body;
  try {
    const reader = req.body?.getReader();
    if (!reader) return invalid();
    const buffer = new Uint8Array(512);
    let size = 0;
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      if (size + value.length > buffer.length) {
        await reader.cancel();
        return json({error:'Request too large.'},413);
      }
      buffer.set(value,size);
      size += value.length;
    }
    body = JSON.parse(new TextDecoder().decode(buffer.subarray(0,size)));
  } catch { return invalid(); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();
  try {
    const community = env.COMMUNITY.getByName('dragonball-community-v1');
    if (start) {
      if (Object.keys(body).length !== 1 || !['z','gt','expanded'].includes(body.format)) return invalid();
      return json(await community.startArenaPractice(body.format));
    }
    if (Object.keys(body).length !== 2 || typeof body.ticket !== 'string' || !body.counts) return invalid();
    return await community.finishArenaPractice(body.ticket,body.counts) ? json({ok:true}) : invalid();
  } catch { return json({error:'Practice learning is temporarily unavailable.'},503); }
}

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    if (u.pathname.startsWith('/forums/topic/') || (u.pathname.startsWith('/news/') && u.pathname!=='/news/')) {
      if (env.COMMUNITY_LIMITER && !(await env.COMMUNITY_LIMITER.limit({key:req.headers.get('CF-Connecting-IP')||'local'})).success) return json({error:'Too many requests. Please try again shortly.'},429,{'Retry-After':'60'});
      return topicPage(req,env.ASSETS,(id,news)=>env.COMMUNITY.getByName('dragonball-community-v1').getPublicTopic(id,news));
    }
    if (u.pathname === '/api/cards/gt-composite') {
      return gtCompositeRequest(req,{context:ctx,cache:globalThis.caches?.default,loadAsset:assetRequest =>
        env.CARD_ASSETS ? cardAsset(assetRequest,env.CARD_ASSETS,cardAssets,ctx,globalThis.caches?.default) : env.ASSETS.fetch(assetRequest)});
    }
    if (u.pathname.startsWith('/assets/cards/') && env.CARD_ASSETS) {
      // Small static examples can follow the same conversions as the catalogue
      // without loading it. Keep unqualified archive URLs byte-for-byte stable.
      if (u.searchParams.get('view') === 'classic' && ['GET','HEAD'].includes(req.method)) {
        const match = /^(\/assets\/cards\/restored\/(?:downloads\/)?)([a-zA-Z0-9_-]+\.webp)$/.exec(u.pathname);
        if (match) {
          const path = match[1] + 'original-template-' + match[2];
          if (Object.hasOwn(cardAssets, path)) {
            u.pathname = path;
            req = new Request(u.href, req);
          }
        }
      }
      return cardAsset(req, env.CARD_ASSETS, cardAssets, ctx, globalThis.caches?.default);
    }
    if (u.pathname.startsWith('/cards/')) {
      const page = await cardPage(req, env.ASSETS);
      if (page) return page;
    }
    if (u.pathname === '/api/mail' || u.pathname.startsWith('/api/mail/') || u.pathname === '/api/admin/mailboxes') return env.COMMUNITY.getByName('dragonball-community-v1').fetch(req);
    if (u.pathname === '/admin/mail' || u.pathname === '/admin/mail/') return Response.redirect(u.origin + '/mail/', 302);
    if (u.pathname.startsWith('/api/admin/uploads') || u.pathname.startsWith('/api/files/')) return env.COMMUNITY.getByName('dragonball-community-v1').fetch(req);
    const arenaReport = u.pathname === '/api/arena-reports';
    const arenaLobby = u.pathname === '/api/arena-lobby';
    const profileCover = u.pathname.startsWith('/api/covers/');
    const communityRoute = profileCover || arenaLobby || arenaReport || u.pathname === '/api/admin/arena-reports' ||
      u.pathname === '/api/decks' || u.pathname === '/api/forum' || u.pathname.startsWith('/api/forum/images') || u.pathname.startsWith('/api/forum/message-images') || u.pathname.startsWith('/api/auth/') || u.pathname.startsWith('/api/avatars/');
    if (communityRoute) {
      if (profileCover ? !['GET','HEAD'].includes(req.method) : !['GET','POST'].includes(req.method)) return json({error:'Method not allowed.'},405);
      // Apple returns the authorization code via a cross-site form POST.
      // The callback also verifies a single-use, browser-bound state.
      const appleCallback = req.method === 'POST' && u.pathname === '/api/auth/oauth/callback/apple' &&
        req.headers.get('Origin') === 'https://appleid.apple.com';
      if (!appleCallback && (req.method === 'POST' || (arenaLobby && req.headers.has('Origin'))) && req.headers.get('Origin') !== u.origin)
        return json({error:'Same-origin requests only.'},403);
      const ip = req.headers.get('CF-Connecting-IP') || 'local';
      if (env.COMMUNITY_LIMITER && !(await env.COMMUNITY_LIMITER.limit({key:ip})).success) return json({error:'Too many requests. Please try again shortly.'},429,{'Retry-After':'60'});
      if (u.pathname.startsWith('/api/auth/') && req.method === 'POST' && env.AUTH_LIMITER && !(await env.AUTH_LIMITER.limit({key:ip})).success) return json({error:'Too many requests. Please try again shortly.'},429,{'Retry-After':'60'});
      if (arenaReport && req.method === 'POST' && env.ROOM_LIMITER && !(await env.ROOM_LIMITER.limit({key:'arena-report:'+ip})).success) return json({error:'Too many reports. Try again in a minute.'},429,{'Retry-After':'60'});
      if (arenaLobby && req.method === 'POST' && env.ROOM_LIMITER && !(await env.ROOM_LIMITER.limit({key:'arena-chat:'+ip})).success)
        return json({error:'Too many messages. Try again in a minute.'},429,{'Retry-After':'60'});
      return env.COMMUNITY.getByName('dragonball-community-v1').fetch(req);
    }
    if (!u.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    // Same-origin GET requests do not necessarily include an Origin header.
    if (u.pathname === '/api/rooms' && req.method === 'GET') {
      if (req.headers.has('Origin') && req.headers.get('Origin') !== u.origin) return json({error:'Same-origin requests only.'},403);
      const ip = req.headers.get('CF-Connecting-IP') || 'local';
      if (env.ROOM_LIMITER && !(await env.ROOM_LIMITER.limit({key:'arena-lobby:'+ip})).success)
        return json({error:'Too many lobby requests. Try again in a minute.'},429,{'Retry-After':'60'});
      try {
        const tables = await env.COMMUNITY.getByName('dragonball-community-v1').listArenaTables();
        return json({tables});
      } catch {
        return json({error:'Public tables are temporarily unavailable.'},503);
      }
    }
    if (req.headers.get('Origin') !== u.origin) return json({ error: 'Same-origin requests only.' }, 403);
    if (u.pathname === '/api/arena-learning/start' || u.pathname === '/api/arena-learning/finish')
      return practiceLearning(req,env,u.pathname.endsWith('/start'));
    if (u.pathname === '/api/rooms' && req.method === 'POST') {
      const ip = req.headers.get('CF-Connecting-IP') || 'local';
      if (env.ROOM_LIMITER && !(await env.ROOM_LIMITER.limit({ key: ip })).success) return json({ error: 'Too many room requests. Try again in a minute.' }, 429);
      const id = token().slice(0, 32);
      return env.ROOMS.getByName(`score-${id}`).fetch(new Request(`${u.origin}/api/room/${id}/create`, req));
    }
    if (u.pathname === '/api/rooms/join' && req.method === 'POST') {
      const ip = req.headers.get('CF-Connecting-IP') || 'local';
      if (env.ROOM_LIMITER && !(await env.ROOM_LIMITER.limit({key:'arena-code:'+ip})).success)
        return json({error:'Too many code attempts. Try again in a minute.'},429,{'Retry-After':'60'});
      const text = await req.text();
      if (text.length > 2048) return json({error:'Request too large.'},413);
      let code;
      try { code = inviteCode(JSON.parse(text)?.code); } catch { return invalidCode(); }
      if (!code) return invalidCode();
      let id;
      try { id = await env.COMMUNITY.getByName('dragonball-community-v1').resolveArenaInvite(code); }
      catch { return invitesOffline(); }
      if (!id) return missingCode();
      // Preserve the POST body and send the browser through the room-scoped
      // cookie path, so rejoining from the host's browser cannot take seat 2.
      return new Response(null,{status:307,headers:{...API_SECURITY_HEADERS,'Cache-Control':'no-store',Location:u.origin+'/api/room/'+id+'/join'}});
    }
    const m = /^\/api\/room\/([a-f0-9]{32})\/(join|resume|socket|invite)$/.exec(u.pathname);
    if (m) {
      if (m[2] === 'join' && env.ROOM_LIMITER && !(await env.ROOM_LIMITER.limit({ key: req.headers.get('CF-Connecting-IP') || 'local' })).success) return json({ error: 'Too many join requests.' }, 429);
      if (m[2] === 'invite' && env.ROOM_LIMITER && !(await env.ROOM_LIMITER.limit({key:'arena-edit:'+(req.headers.get('CF-Connecting-IP') || 'local')})).success)
        return json({error:'Too many code changes. Try again in a minute.'},429,{'Retry-After':'60'});
      return env.ROOMS.getByName(`score-${m[1]}`).fetch(req);
    }
    return json({ error: 'Not found.' }, 404);
  }
};
export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.arenaEnv = env; this.game = null;
    ctx.blockConcurrencyWhile(async () => {
      this.game = await ctx.storage.get('game') || null;
      const sent = await ctx.storage.get('learningSent');
      // A legacy true applies only to the match that occupied this room.
      this.learningSent = sent === true ? this.game?.matchId : sent;
      if (sent === true && this.learningSent) await ctx.storage.put('learningSent',this.learningSent);
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  async save() { await this.ctx.storage.put('game', this.game); await this.ctx.storage.setAlarm(Date.now() + 7 * 86400000); }
  currentCode() {
    const invite = this.game?.invite;
    return invite && invite.expires > Date.now() ? invite.code : null;
  }
  snapshot(seat) {
    const game = view(this.game, seat);
    if (seat === 0 && game.status === 'waiting' && game.players.length === 1) game.inviteCode = this.currentCode();
    if (this.canRematch()) game.rematch = this.rematchStatus();
    return game;
  }
  canRematch() {
    const g = this.game;
    return g?.status === 'finished' && !!g.matchId && Number.isSafeInteger(g.version) &&
      g.players.length === 2 && [0,1].every(i => g.decklists?.[i]);
  }
  // Consent belongs to the live socket and this specific result. A replacement
  // tab, a disconnect, or Undo followed by another finish must not reuse it.
  rematchStatus() {
    const ready = [false,false], connected = [false,false];
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== 1) continue;
      const {seat,rematch} = socket.deserializeAttachment();
      connected[seat] = true;
      ready[seat] = rematch?.matchId === this.game.matchId && rematch.version === this.game.version;
    }
    return {ready,connected};
  }
  async voteRematch(ws, info, action) {
    const prior = this.game;
    if (![0,1].includes(info.seat) || !this.ctx.getWebSockets().includes(ws))
      throw Error('Reconnect to your seat before requesting a rematch.');
    if (!this.canRematch() || action.matchId !== prior.matchId || action.version !== prior.version)
      throw Error('That match is no longer available for a rematch.');
    if (typeof action.ready !== 'boolean' || Object.keys(action).length !== 4)
      throw Error('Invalid rematch request.');
    const peer = 1 - info.seat;
    const {ready,connected} = this.rematchStatus();
    if (action.ready && !connected[peer]) throw Error('Your opponent is no longer connected.');
    if (!action.ready || !ready[peer]) {
      if (action.ready) info.rematch = {matchId:prior.matchId,version:prior.version};
      else delete info.rematch;
      ws.serializeAttachment(info);
      this.broadcast();
      return;
    }
    // Validate both stored decks before committing either seat. Swap matches
    // before yielding so a duplicate vote cannot start a second game.
    try { this.game = rematchGame(prior); }
    catch { throw Error('The original decks could not be loaded. Please return to the lobby.'); }
    const reporting = this.shareResult(prior);
    await this.save();
    this.broadcast();
    await reporting;
  }
  async assignInvite(id, code = null) {
    const expires = Date.now() + inviteLifetime;
    const assigned = await this.arenaEnv.COMMUNITY.getByName('dragonball-community-v1').setArenaInvite(id,code);
    if (assigned) this.game.invite = {id, code:assigned, expires};
    return assigned;
  }
  async changeInvite(id, code) {
    if (this.game.status !== 'waiting' || this.game.players.length !== 1 || this.changingInvite)
      return json({error:'Codes can only be changed while waiting for an opponent.'},409);
    this.changingInvite = this.assignInvite(id,code);
    try {
      const assigned = await this.changingInvite;
      if (!assigned) return json({error:'That code is in use. Choose a different code.'},409);
      await this.save();
      this.broadcast();
      return json({code:assigned});
    } catch {
      return invitesOffline();
    } finally {
      this.changingInvite = null;
    }
  }
  async clearInvite(id) {
    if (!id) return;
    try { await this.arenaEnv.COMMUNITY.getByName('dragonball-community-v1').clearArenaInvite(id); }
    catch { /* The room has already retired it. The directory also expires stale codes. */ }
  }
  publicSeatAvailable(exclude) {
    const game = this.game;
    return !!game?.publicRoomId && game.status === 'waiting' && game.players.length === 1 && game.players[0].loaded &&
      this.ctx.getWebSockets().some(ws => ws !== exclude && ws.readyState === 1 && ws.deserializeAttachment()?.seat === 0);
  }
  async syncListing(exclude, id = this.game?.publicRoomId) {
    const game = this.game;
    if (!id) return;
    const table = this.publicSeatAvailable(exclude) ? {
      host:game.players[0].name, avatarUrl:game.players[0].avatarUrl, format:game.format
    } : null;
    // Serialize across asynchronous RPCs so a delayed refresh can't restore a
    // table after the guest joined or the host left.
    this.listingUpdate = (this.listingUpdate || Promise.resolve()).then(() =>
      this.arenaEnv.COMMUNITY.getByName('dragonball-community-v1').setArenaTable(id, table)
    ).catch(() => { /* Gameplay continues. The next heartbeat retries, and stale rows expire. */ });
    await this.listingUpdate;
  }
  async fetch(req) {
    const u = new URL(req.url), id = u.pathname.split('/')[3], action = u.pathname.split('/')[4];
    let secret = cookie(req), hash = secret ? await digest(secret) : null;
    const secure = u.protocol === 'https:' ? '; Secure' : '';
    if (action === 'socket') {
      const seat = this.game?.players.findIndex(p => p.token === hash) ?? -1;
      if (seat < 0) return json({ error: 'Join this room first.' }, 401);
      if (req.method !== 'GET' || req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'WebSocket required.' }, 426);
      // Upgrade existing waiting rooms without changing the host's saved seat.
      if (seat === 0 && this.game.status === 'waiting' && !this.currentCode() && this.game.players.length === 1)
        await this.changeInvite(id,null);
      // One active connection per seat prevents duplicate commands across tabs.
      for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()?.seat === seat) ws.close(4001, 'Opened in another tab');
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server); server.serializeAttachment({ seat, window: Date.now(), count: 0 });
      if (this.canRematch()) this.broadcast();
      else server.send(JSON.stringify({ type: 'state', seat, game: this.snapshot(seat) }));
      if (seat === 0 && this.publicSeatAvailable()) await this.syncListing();
      return new Response(null, { status: 101, webSocket: client });
    }
    if (req.method !== 'POST') return json({ error: 'POST required.' }, 405);
    // Resume only an existing authenticated seat. Opening an invite must not claim a seat.
    if (action === 'resume') {
      if (!this.game) return json({ error: 'Room not found or expired.' }, 404);
      const seat = hash ? this.game.players.findIndex(p => p.token === hash) : -1;
      if (seat < 0) return json({ error: 'Join this room first.' }, 401);
      return json({ id, seat });
    }
    try {
      const text = await req.text(); if (text.length > 2048) return json({ error: 'Request too large.' }, 413);
      const body = JSON.parse(text);
      if (action === 'invite') {
        if (!hash || this.game?.players[0]?.token !== hash) return json({error:'Only the host can change the invite code.'},403);
        const code = inviteCode(body?.code);
        return code ? this.changeInvite(id,code) : invalidCode();
      }
      if (action === 'create') {
        if (this.game) return json({ error: 'Room exists.' }, 409);
        this.game = newGame(body.format ?? 'expanded');
        if (body.visibility === 'public') this.game.publicRoomId = id;
      } else if (!this.game?.players.length) return json({ error: 'Room not found or expired.' }, 404);
      let seat = this.game.players.findIndex(p => p.token === hash);
      let retired;
      if (seat < 0) {
        // Resolve profile identity from the authenticated site session, never from the join body.
        let user = null;
        if (this.arenaEnv.COMMUNITY) {
          const profile = await this.arenaEnv.COMMUNITY.getByName('dragonball-community-v1').fetch(new Request(u.origin + '/api/auth/session', {headers: {Cookie: req.headers.get('Cookie') || ''}}));
          if (!profile.ok) throw new Error('Unable to load your profile. Please try joining again.');
          user = (await profile.json()).user;
        }
        secret = token(); hash = await digest(secret);
        if (action === 'create') {
          try { await this.assignInvite(id); }
          catch { return invitesOffline(); }
        }
        // Recheck after the profile lookup. The host can disconnect or another
        // guest can take the seat or the host can replace the invite meanwhile.
        if (this.changingInvite) return json({error:'The host is changing the invite code. Try again.'},409);
        if (action === 'join' && Object.hasOwn(body,'code') &&
          (!this.currentCode() || inviteCode(body.code) !== this.currentCode())) return missingCode();
        if (action === 'join' && this.game?.publicRoomId && !this.publicSeatAvailable())
          return json({error:'This public table is no longer available.'},409);
        seat = addPlayer(this.game, hash, user?.displayName || user?.username || body.name, user?.avatarUrl);
        if (seat === 1) {
          retired = this.game.invite?.id;
          delete this.game.invite;
        }
      }
      await this.save(); this.broadcast();
      await this.clearInvite(retired);
      if (seat === 1 && this.game.publicRoomId) await this.syncListing();
      return json({ id, seat, format:this.game.format, ...(seat === 0 && this.currentCode() ? {inviteCode:this.currentCode()} : {}) }, 200, { 'Set-Cookie': `score_session=${secret}; Path=/api/room/${id}/; HttpOnly; SameSite=Strict; Max-Age=604800${secure}` });
    } catch (e) { return json({ error: e.message || 'Unable to join.' }, 400); }
  }
  async webSocketMessage(ws, message) {
    let action;
    try {
      if (typeof message !== 'string' || message.length > 48000) throw new Error('Message too large.');
      if (ws.readyState !== 1) return;
      const info = ws.deserializeAttachment(), now = Date.now();
      if (now - info.window > 10000) { info.window = now; info.count = 0; }
      info.count++; ws.serializeAttachment(info);
      if (message !== 'listing') action = JSON.parse(message);
      if (info.count > 35) throw new Error('Slow down for a moment.');
      if (message === 'listing') {
        if (info.seat === 0 && this.publicSeatAvailable() && (!info.listedAt || now - info.listedAt >= 20000)) {
          info.listedAt = now; ws.serializeAttachment(info);
          await this.syncListing();
        }
        return;
      }
      if (action?.type === 'rematch') {
        await this.voteRematch(ws,info,action);
        return;
      }
      const next = structuredClone(this.game);
      act(next, info.seat, action);
      // The reducer snapshots these counters for Undo. Never trust a player's
      // description of the attack, its result, or the identity of either seat.
      const handCounts = observeHandChoice(next.learningCounts,next,info.seat,action);
      const counts = observeTableChoice(handCounts,next,info.seat,action);
      if (counts || this.game.pendingAttack && next.lastDamage?.version === next.version)
        next.learningCounts = recordBattle(counts,this.game.pendingAttack,next.lastDamage,next.version);
      const hostLoaded = info.seat === 0 && !this.game.players[0].loaded && next.players[0].loaded;
      this.game = next; await this.save(); this.broadcast();
      if (next.status === 'finished' && !next.undo) await this.shareResult();
      if (hostLoaded && this.publicSeatAvailable()) await this.syncListing();
    } catch (e) {
      ws.send(JSON.stringify({ type:'error', ...(action?.type === 'rematch' ? {action:'rematch'} : {}), error:e.message || 'Action failed.' }));
    }
  }
  broadcast() {
    for (const ws of this.ctx.getWebSockets()) {
      try { const seat = ws.deserializeAttachment().seat; ws.send(JSON.stringify({ type: 'state', seat, game: this.snapshot(seat) })); } catch { /* closed connection */ }
    }
  }
  async shareResult(game = this.game) {
    if (game?.status !== 'finished' || !game.learningCounts || this.learningSent === game.matchId) return;
    // Claim once across simultaneous closes, reconnects and room hibernation.
    // A separate flag survives Undo without writing a second copy of the game.
    this.learningSent = game.matchId;
    try {
      await this.ctx.storage.put('learningSent',game.matchId);
      const {table,...counts} = game.learningCounts;
      const votes = tableVotes(table,game.winner);
      if (votes) counts.table = votes;
      await this.arenaEnv.COMMUNITY.getByName('dragonball-community-v1')
        .recordArenaMatch(counts,game.format);
    } catch { /* Best effort. Never replay an ambiguous submission. */ }
  }
  async webSocketClose(ws, code) {
    ws.close(code === 1005 || code === 1006 ? 1000 : code);
    if (this.canRematch()) this.broadcast();
    // An ending blow can still be undone. Wait until both players have left.
    if (!this.ctx.getWebSockets().some(other => other !== ws && other.readyState === 1))
      await this.shareResult();
    if (ws.deserializeAttachment()?.seat === 0 && this.game?.players.length === 1) {
      // Only an explicit Back to Lobby releases a waiting host's code.
      // Refreshes, tab replacements and lost connections keep it reserved.
      if (code === 4002) {
        await this.changingInvite?.catch(() => {});
        if (this.game?.invite) {
          const id = this.game.invite.id;
          delete this.game.invite;
          await this.save();
          await this.clearInvite(id);
        }
      }
      await this.syncListing(ws);
    }
  }
  async webSocketError(ws) {
    ws.close(1011, 'Connection error');
    if (this.canRematch()) this.broadcast();
    if (ws.deserializeAttachment()?.seat === 0 && this.game?.players.length === 1) await this.syncListing(ws);
  }
  async alarm() {
    await this.shareResult();
    const id = this.game?.publicRoomId;
    const inviteId = this.game?.invite?.id;
    for (const ws of this.ctx.getWebSockets()) ws.close(4000, 'Room expired');
    this.game = null;
    await this.ctx.storage.deleteAll();
    await this.clearInvite(inviteId);
    await this.syncListing(null, id);
  }
}
