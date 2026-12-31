import {catalog} from '../../public/cards/catalog.js';
import {isPersonality} from '../../public/cards/card-types.js';
import {deckSize} from '../../public/decks/store.js';
import {deckFormatLabel, isDeckFormat} from '../../public/decks/format.js';
import {deckFormatLabels} from '../../public/decks/format-labels.js';
import {deckPalette} from '../../public/decks/avatars.js';
import {portraitCharacter, portraitUrl, validPortraitId} from '../../public/arena-portraits.js';
import {IssueError} from './issues.js';
import {isAdminUser} from './session.js';
import {recordFollows} from './forum-follows.js';

const byId = new Map(catalog.map(card => [card.id, card]));
const DECKS = 2;
const pageSize = 24;

// Only publish deck content. Folder names, membership and account-side edit
// timestamps stay in the owner's collection, even for unlisted share links.
const sharedFields = ['id','name','visibility','format','tokui','advancement','alignment','personalities',
  'mastery','sensei','backer','cards','senseiDeck','avatarId','coverCardId'];
export function sharedDeck(deck) {
  if (!deck) return;
  const projection = Object.fromEntries(sharedFields.filter(key=>Object.hasOwn(deck,key)).map(key=>[key,deck[key]]));
  if (!isDeckFormat(projection.format)) delete projection.format;
  return projection;
}

// Never use a caller-supplied name, type or URL to authorize an avatar.
// Dropping a stale selection keeps a draft editable after its MP changes.
export function normalizeDeckAvatar(deck) {
  if (Object.hasOwn(deck,'avatarId')) {
    const card=byId.get(deck.personalities.find(Boolean)?.id);
    if (!card || !validPortraitId(card,deck.avatarId)) delete deck.avatarId;
  }
  return deck;
}

// Keep forum links separate from revocable share tokens. A moderator deleting a
// topic leaves a tombstone so an ordinary autosave cannot recreate that topic.
export const deckSchema = [
  'CREATE TABLE IF NOT EXISTS public_decks(share_id TEXT PRIMARY KEY,user_id TEXT NOT NULL,deck_id TEXT NOT NULL,data TEXT NOT NULL,UNIQUE(user_id,deck_id))',
  `CREATE TABLE IF NOT EXISTS deck_discussions(
    user_id TEXT NOT NULL, deck_id TEXT NOT NULL,
    topic_id INTEGER UNIQUE REFERENCES forum_topics(id) ON DELETE SET NULL,
    listed INTEGER NOT NULL, restore_visible INTEGER NOT NULL DEFAULT 0,
    title_override INTEGER NOT NULL DEFAULT 0, body_override INTEGER NOT NULL DEFAULT 0,
    style TEXT, card_count INTEGER, personality TEXT, mastery TEXT,
    PRIMARY KEY(user_id,deck_id))`
];

function summary(deck) {
  const mastery=byId.get(deck.mastery?.id);
  const mp=deck.personalities.find(Boolean);
  return [mastery?.style || deck.tokui || 'Non-Tokui-Waza',deckSize(deck),mp?.id || null,mastery?.id || null];
}

const deckName = name => name.trim() || 'Untitled deck';
const deckIntro = count => 'Public deck · ' + count + ' cards';

// The forum owns staff edits. Track each field separately so that correcting
// just the title still lets the deck builder update the automatic card count.
export function discussionEdits(db,topicId,title,body) {
  const row=db.prepare(`SELECT d.card_count,json_extract(p.data,'$.name') AS name
    FROM deck_discussions d JOIN public_decks p ON p.user_id=d.user_id AND p.deck_id=d.deck_id
    WHERE d.topic_id=? AND d.listed=1`).bind(topicId).first();
  if(!row)throw new IssueError('Discussion not available.',404);
  const bodyOverride=Number(body!==deckIntro(row.card_count));
  const titleOverride=Number(title!==deckName(row.name||''));
  const update=db.prepare('UPDATE deck_discussions SET title_override=?,body_override=? WHERE topic_id=?')
    .bind(titleOverride,bodyOverride,topicId);
  return {update,bodyOverride};
}

export function ownerTopics(db, userId) {
  const rows=db.prepare(`SELECT d.deck_id, t.id FROM deck_discussions d
    LEFT JOIN forum_topics t ON d.topic_id=t.id AND t.hidden=0
    WHERE d.user_id=? AND d.listed=1`).bind(userId).all().results;
  return Object.fromEntries(rows.map(row=>[row.deck_id,row.id]));
}

// Called inside the same SQLite transaction as the version check, owner save
// and share revocation. Never use client-provided topic IDs, authors or URLs.
export function syncDiscussions(db,user,decks,previous) {
  const known=new Map(db.prepare(`SELECT d.*,t.hidden FROM deck_discussions d
    LEFT JOIN forum_topics t ON t.id=d.topic_id WHERE d.user_id=?`).bind(user.id).all().results.map(r=>[r.deck_id,r]));
  const listed=new Set(decks.filter(d=>d.visibility==='public').map(d=>d.id));
  for(const row of known.values()){
    if (!row.listed || listed.has(row.deck_id)) continue;
    db.prepare('UPDATE forum_topics SET hidden=1 WHERE id=?').bind(row.topic_id).run();
    db.prepare(`UPDATE deck_discussions SET listed=0,restore_visible=?,style=NULL,card_count=NULL,personality=NULL,mastery=NULL
      WHERE user_id=? AND deck_id=?`).bind(Number(row.hidden===0),user.id,row.deck_id).run();
  }
  if(!listed.size)return;
  const member=db.prepare(`SELECT m.id,m.banned,EXISTS(SELECT 1 FROM auth_accounts a WHERE a.id=m.user_id) AS is_account
    FROM forum_members m WHERE m.user_id=?`).bind(user.id).first();
  const category=db.prepare('SELECT archived,read_only FROM forum_categories WHERE id=?').bind(DECKS).first();
  const open=db.prepare('SELECT posting_open FROM forum_settings WHERE id=1').first()?.posting_open;
  const now=new Date().toISOString(),since=new Date(Date.now()-86400000).toISOString();
  for(const deck of decks){
    if(!listed.has(deck.id))continue;
    const row=known.get(deck.id);
    // A folder move is not a forum edit, even when posting is temporarily closed.
    if(row?.listed && JSON.stringify(sharedDeck(previous.get(deck.id)))===JSON.stringify(sharedDeck(deck)))continue;
    if(!member || !category || category.archived || (!isAdminUser(user) && (member.banned || category.read_only || !open)))
      throw new IssueError('Posting in the Decks forum is unavailable. Choose Private or Unlisted to save without publishing.',403);
    const metadata=summary(deck);
    const title=deckName(deck.name);
    const body=deckIntro(metadata[1]);
    if(!row){
      const result=db.prepare(`INSERT INTO forum_topics(member_id,category_id,title,body,created_at,updated_at)
        SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM forum_topics WHERE member_id=? AND created_at>?)<10`)
        .bind(member.id,DECKS,title,body,now,now,member.id,since).run();
      if(!result.meta.changes)throw new IssueError('Daily forum topic limit reached. Choose Private or Unlisted to save without publishing.',429);
      db.prepare(`INSERT INTO deck_discussions(user_id,deck_id,topic_id,listed,style,card_count,personality,mastery)
        VALUES(?,?,?,1,?,?,?,?)`).bind(user.id,deck.id,result.meta.last_row_id,...metadata).run();
      // The official deck seed uses a site identity without a login.
      if(member.is_account)recordFollows(db,'topic',result.meta.last_row_id,member.id,result.meta.last_row_id,now);
    }else{
      // Preserve replies, moderation and activity order as the builder autosaves.
      db.prepare(`UPDATE forum_topics SET title=CASE WHEN ? THEN title ELSE ? END,
        body=CASE WHEN ? THEN body ELSE ? END,hidden=CASE WHEN ? THEN 0 ELSE hidden END
        WHERE id=? AND member_id=?`).bind(row.title_override,title,row.body_override,body,row.restore_visible,row.topic_id,member.id).run();
      db.prepare(`UPDATE deck_discussions SET listed=1,restore_visible=0,style=?,card_count=?,personality=?,mastery=?
        WHERE user_id=? AND deck_id=?`).bind(...metadata,user.id,deck.id).run();
    }
  }
}

const directory=` FROM deck_discussions d
  JOIN public_decks p ON p.user_id=d.user_id AND p.deck_id=d.deck_id
  JOIN forum_topics t ON t.id=d.topic_id AND t.hidden=0
  JOIN forum_categories c ON c.id=t.category_id AND c.archived=0
  JOIN forum_members m ON m.id=t.member_id AND m.user_id=d.user_id
  LEFT JOIN account_preferences a ON a.user_id=m.user_id WHERE d.listed=1`;
const author="COALESCE(NULLIF(a.display_name,''),m.author)";
// Search, sort and display the owner's name for the deck, even if staff
// have separately renamed its forum discussion.
const directoryTitle=`CASE WHEN d.title_override THEN COALESCE(NULLIF(trim(json_extract(p.data,'$.name')),''),'Untitled deck') ELSE t.title END`;
// Earlier listings preferred level 3, which can disagree with the first MP
// for mixed Kid Trunks stacks. Respect those earlier slots without a resave.
// The saved Tokui-Waza may also differ from the Mastery used for filtering.
const columns=`p.share_id,t.id AS topic_id,${directoryTitle} AS title,t.created_at,d.style,d.card_count,d.mastery,d.personality,
  ${author} AS author,(SELECT COUNT(*) FROM forum_replies r WHERE r.topic_id=t.id AND r.hidden=0) AS comments`;

function describe({personality,mastery,...info},deck,format=deckFormatLabel(deck)) {
  const {personalities,tokui,avatarId}=deck;
  const card=byId.get(personalities[0]?.id ?? personalities[1]?.id ?? personality), character=portraitCharacter(card);
  const style=byId.get(mastery);
  const colors=deckPalette(tokui,character);
  return {...info,format,portrait:portraitUrl(character,avatarId),hdPortrait:portraitUrl(character,avatarId,{hd:true}),character,colors,
    mastery:style ? {name:style.name,set:style.set,style:style.style,type:style.type}:null};
}

export function directoryPage(db,params) {
  const term=(params.get('q')||'').trim().slice(0,100),style=params.get('style')||'';
  const key=params.get('format');
  const format=Object.hasOwn(deckFormatLabels,key)?deckFormatLabels[key]:'';
  const page=Math.max(1,Math.min(10000,parseInt(params.get('page'),10)||1));
  // Reverse the full filtered directory, including ties, before paging.
  const reverse=params.get('order')==='reverse';
  const direction=reverse?'ASC':'DESC';
  const sort=params.get('sort');
  const primary=sort==='comments'?'comments '+direction+','
    :sort==='name'?directoryTitle+' COLLATE NOCASE '+(reverse?'DESC':'ASC')+',':'';
  const order=primary+'t.id '+direction;
  let from=directory;
  const args=[];
  if(style){from+=' AND d.style=?';args.push(style);}
  if(term){from+=` AND (instr(lower(${directoryTitle}),lower(?)) OR instr(lower(${author}),lower(?)))`;args.push(term,term);}
  let query=`SELECT ${columns},p.data ${from} ORDER BY ${order}`;
  let skip=(page-1)*pageSize;
  if(!format){
    query+=' LIMIT ? OFFSET ?';
    args.push(pageSize+1,skip);
    skip=0;
  }
  // Older posts without an explicit format still use the current card pool.
  // Stream candidates in order and count only matches towards the page offset.
  const decks=[];
  for(const {data,...info} of db.prepare(query).bind(...args).iterate()){
    const deck=JSON.parse(data),label=deckFormatLabel(deck);
    if(format && label!==format)continue;
    if(skip){skip--;continue;}
    if(decks.length===pageSize)return {decks,page,hasMore:true};
    decks.push(describe(info,deck,label));
  }
  return {decks,page,hasMore:false};
}

// Resolve one page of forum results in a single query using the same visibility
// rules and format labels as Public Decks. Never send saved deck data in a list.
export function addDeckFormats(db, topics) {
  if(!topics.length)return;
  const byTopic=new Map(topics.map(t=>[t.id,t]));
  const slots=Array.from(byTopic,()=>'?').join(',');
  const query=db.prepare(`SELECT d.topic_id,p.data ${directory} AND d.topic_id IN (${slots})`);
  for(const {topic_id,data} of query.bind(...byTopic.keys()).iterate()){
    const format=deckFormatLabel(JSON.parse(data));
    if(format)byTopic.get(topic_id).deck_format=format;
  }
}

// Only a live, visible listing can populate an opening post. Send a bounded
// snapshot with canonical card metadata, never arbitrary saved card fields.
export function discussion(db, {topic,share}) {
  const row=db.prepare(`SELECT ${columns},p.data ${directory} AND ${topic?'t.id':'p.share_id'}=?`).bind(topic||share).first();
  if(!row)return null;
  const {data,...info}=row;
  const deck=JSON.parse(data);
  const card=value=>{
    if(!value)return null;
    const current=byId.get(value.id);
    if(!current)return {name:value.name,qty:value.qty||1};
    const {name,set,number,type,level}=current;
    return {name,set,number,type,level:isPersonality(current)?level:null,qty:value.qty||1};
  };
  return {...describe(info,deck),personalities:deck.personalities.filter(Boolean).map(card),masteryCard:card(deck.mastery),
    sensei:card(deck.sensei),backer:card(deck.backer),cards:deck.cards.map(card),senseiDeck:deck.senseiDeck.map(card)};
}
