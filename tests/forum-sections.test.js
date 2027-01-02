import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as DragonForumFormat from '../public/forum/format.js';
import { notificationLink } from '../public/forum/notification-links.js';
import vm from 'node:vm';
import * as rankPanel from '../public/forum/rank-panel.js';
import {ranks,rankProgress} from '../public/forum/ranks.js';

test('both inboxes label quote and tag alerts and preserve older notifications',()=>{
 const link=(reason,followedForum)=>notificationLink({id:3,actor:{author:'Kai & Jo'},topicTitle:'Deck <ideas>',url:'/forums/topic/2?reply=7',reason,followedForum},DragonForumFormat.esc);
 assert.equal(link('quote','General'),'<a data-notification="3" href="/forums/topic/2?reply=7">Kai &amp; Jo quoted you in <strong>Deck &lt;ideas&gt;</strong></a>');
 assert.match(link('reaction'),/Kai &amp; Jo reacted to your post in <strong>Deck &lt;ideas&gt;/);
 assert.match(link('rank'),/You reached the rank of <strong>Deck &lt;ideas&gt;/);
 assert.match(link('mention','General'),/tagged you in/);
 assert.match(link('topic-follow'),/replied in <strong>Deck &lt;ideas&gt;/);
 const digest={id:4,digest:'weekly',digestCount:3,topicTitle:'A & B',url:'/forums/topic/4'};
 assert.match(notificationLink(digest,DragonForumFormat.esc),/Weekly digest · 3 replies in <strong>A &amp; B/);
 assert.match(notificationLink({...digest,digest:'daily',digestCount:1,followedForum:'Bugs'},DragonForumFormat.esc),/Daily digest · 1 new topic in <strong>Bugs/);
 for (const reason of ['report-update','report-reply']) assert.match(link(reason),/replied to <strong>Deck &lt;ideas&gt;/);
 assert.match(link(null,'General'),/started a new topic in General/);
 assert.match(link(),/mentioned or quoted you in/);
});

const sections=[{id:2,name:'TCG & Games'},{id:1,name:'Community'}];
const categories=[{id:1,name:'Gameplay',section_id:2,topic_count:2,reply_count:3},{id:2,name:'Introductions',section_id:1,topic_count:0,reply_count:0}];
async function render(hash,data={},admin=false){
 const handlers={},requests=[],nodes=new Map();
 const node=()=>({textContent:'',addEventListener(){},setAttribute(){},removeAttribute(){},querySelector(){return null;},querySelectorAll(){return [];},classList:{toggle(){}}});
 const root={...node(),dataset:{},innerHTML:'',closest:()=>({classList:{toggle(){}}}),addEventListener:(type,fn)=>handlers[type]=fn,insertAdjacentHTML(position,html){this.innerHTML+=html;}};
 const document={getElementById(id){if(id==='forum-content')return root;if(['forum-search-dialog','manage-topic-toggle','jump-to-reply','reply-form','moderate-topic','posting-settings','post-news'].includes(id))return null;if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);},querySelectorAll:()=>[],addEventListener(){}};
 const location=new URL('https://dragonballocg.com/'+(admin?'forums/admin/':'forums/')+'?design=v2'+hash);
 const move=(_state,_unused,url)=>{location.href=url.href;};
 const context=vm.createContext({history:{pushState:move,replaceState:move},window:{DragonForumFormat,addEventListener(){},DragonIssueMedia:{avatar:()=>''}},document,location,URL,URLSearchParams});
 vm.runInContext(fs.readFileSync(new URL('../public/forum/common.js',import.meta.url),'utf8'),context);
 vm.runInContext(fs.readFileSync(new URL('../public/forum/topic-actions.js',import.meta.url),'utf8'),context);
 vm.runInContext(fs.readFileSync(new URL('../public/forum/profile.js',import.meta.url),'utf8'),context);
 context.window.DragonMemberProfile.loadRanks=async()=>rankPanel;
 context.window.DragonForum.api=async q=>{requests.push(q);return {sections,categories,topics:[],stats:{members:0,topics:0,replies:0,posts:0},members:[],...data};};
 vm.runInContext(fs.readFileSync(new URL(`../public/forum/${admin?'admin':'forum'}.js`,import.meta.url),'utf8'),context);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(document.getElementById('forum-error').textContent,'');
 return {html:root.innerHTML,handlers,requests,location};
}
const breadcrumb=html=>html.match(/<nav class="forum-breadcrumbs"[^>]*>(.*?)<\/nav>/s)[1];
test('topic headers show sorting at any size and a second pager only above 25 topics',async()=>{
 const topic={id:9,title:'A discussion',member_id:'alice',author:'Alice',created_at:'2026-12-21',unread:1};
 const data={authenticated:true,canPost:true,postingOpen:true,page:1,pageSize:25,topics:[topic]};
 const small=await render('#list?category=1',{...data,total:25,totalPages:1});
 assert.match(small.html,/Start new topic[\s\S]*Mark forum as read[\s\S]*Sort By[\s\S]*forum-unread[\s\S]*A discussion/);
 assert.doesNotMatch(small.html,/forum-pagination/);
 assert.deepEqual([...small.html.matchAll(/data-sort="(\w+)"/g)].map(m=>m[1]),['updated','title','start','views','helpful','replies','custom']);
 assert.match(small.html,/data-sort="updated" aria-pressed="true"/);
 const large=await render('#list?category=1&q=game&sort=start&page=2',{...data,total:26,totalPages:2,page:2});
 assert.equal(large.html.match(/class="forum-pagination"/g).length,2);
 assert.match(large.html,/forum-topic-toolbar[\s\S]*#list\?category=1&amp;q=game&amp;sort=start&amp;page=1[\s\S]*Page 2 of 2[\s\S]*Mark forum as read/);
 assert.match(large.html,/data-sort="start" aria-pressed="true"/);
 assert.equal(large.requests[0].sort,'start');
 const empty=await render('#list?category=1&filter=unread&lastReply=7',{...data,total:0,totalPages:1,topics:[]});
 assert.match(empty.html,/data-sort="custom" aria-pressed="true"/);
 assert.match(empty.html,/No topics match these filters.*#list\?category=1&amp;sort=updated.*Clear filters/);
 assert.doesNotMatch(empty.html,/forum-pagination/);
});
test('guests can sort a forum and follow a sign-in link for marking it read',async()=>{
 const {html}=await render('#list?category=1',{totalPages:1,page:1});
 assert.match(html,/<a class="forum-mark-read" href="\/account\/\?next=[^"]*%23list%3Fcategory%3D1"/);
 assert.doesNotMatch(html,/<button[^>]*class="forum-mark-read"/);
 assert.match(html,/<summary>Sort By<\/summary>/);
});

test('forum index groups forums by section order and escapes heading content',async()=>{
 const {html}=await render('');
 const groups=html.match(/<section class="issue-results forum-group".*?<\/section>/gs);
 assert.equal(groups.length,2);
 assert.match(groups[0],/TCG &amp; Games/);assert.match(groups[0],/Gameplay/);assert.doesNotMatch(groups[0],/Introductions/);
 assert.match(groups[1],/Introductions/);assert.doesNotMatch(groups[1],/Gameplay/);
 assert.match(html,/href="#section\/2"/);
});
test('NEW appears beside only active forum names, including activity in a subforum',async()=>{
 const child={id:3,parent_id:2,name:'Game reports',has_new:1,section_id:1};
 const data={categories:[...categories,child]};
 const index=await render('',data);
 const tag='<span class="latest-new">New</span>';
 assert.equal(index.html.split(tag).length-1,1);
 assert.ok(index.html.includes('Introductions&nbsp;'+tag));
 const parent=await render('#list?category=2',data);
 assert.ok(parent.html.includes('Game reports&nbsp;'+tag));
 const section=await render('#section/2',{section:sections[0],categories:[{...categories[0],has_new:1}]});
 assert.ok(section.html.includes('Gameplay&nbsp;'+tag));
});
test('section, forum and topic breadcrumbs resolve current parent names and stable links',async()=>{
 const section=await render('#section/2',{section:sections[0],categories:[categories[0]]});
 assert.equal(section.requests[0].view,'section');assert.equal(section.requests[0].id,'2');
 assert.match(breadcrumb(section.html),/href="\/forums\/".*Home.*aria-current="page">TCG &amp; Games/);
 const forum=await render('#list?category=1');
 assert.match(breadcrumb(forum.html),/href="\/forums\/#section\/2">TCG &amp; Games.*aria-current="page">Gameplay/);
 const topic={id:8,title:'A topic <title>',category_id:1,category_name:'Gameplay',member_id:'member',body:'A post',created_at:'2026-11-02',reply_count:0};
 const detail=await render('#topic/8',{topic,replies:[]});
 assert.match(breadcrumb(detail.html),/Home.*href="\/forums\/#section\/2">TCG &amp; Games.*href="\/forums\/#list\?category=1">Gameplay.*aria-current="page">A topic &lt;title&gt;/);
 assert.equal((breadcrumb(detail.html).match(/aria-hidden="true">&gt;<\/span>/g)||[]).length,3);
 const moved=await render('#topic/8',{topic,replies:[],categories:[{...categories[0],section_id:1},categories[1]]});
 assert.match(breadcrumb(moved.html),/href="\/forums\/#section\/1">Community/);
 assert.doesNotMatch(breadcrumb(moved.html),/TCG/);
});
test('subforums appear above Start new topic and include their parent in breadcrumbs',async()=>{
 const parent={id:6,name:'Feedback and Suggestions',section_id:1};
 const child={id:13,name:'Game Bugs and Issues',description:'Test <steps>',section_id:1,parent_id:6};
 const data={categories:[...categories,parent,child],authenticated:true,canPost:true,postingOpen:true};
 const index=await render('',data);
 assert.doesNotMatch(index.html,/Game Bugs and Issues/);
 const feedback=await render('#list?category=6',data);
 assert.match(feedback.html,/aria-label="Subforums"[\s\S]*href="#list\?category=13"[\s\S]*Game Bugs and Issues[\s\S]*Test &lt;steps&gt;[\s\S]*Start new topic/);
 const bugs=await render('#list?category=13',data);
 assert.doesNotMatch(bugs.html,/aria-label="Subforums"/);
 assert.match(breadcrumb(bugs.html),/href="\/forums\/#list\?category=6">Feedback and Suggestions.*aria-current="page">Game Bugs and Issues/);
 const topic={id:8,title:'Timer stalls',category_id:13,member_id:'member',body:'Steps to reproduce',created_at:'2026-12-23'};
 const detail=await render('#topic/8',{...data,topic,replies:[]});
 assert.match(breadcrumb(detail.html),/Feedback and Suggestions.*href="\/forums\/#list\?category=13">Game Bugs and Issues.*Timer stalls/);
 const admin=await render('#categories',data,true);
 assert.match(admin.html,/Subforum of Feedback and Suggestions/);
});
test('breadcrumb navigation retains design selection and respects modified clicks',async()=>{
 const result=await render('#list?category=1');
 let prevented=false;
 const event={button:0,target:{closest:()=>({href:'https://dragonballocg.com/forums/',target:'',hasAttribute:()=>false})},preventDefault(){prevented=true;}};
 result.handlers.click(event);assert.equal(prevented,true);assert.equal(result.location.hash,'');assert.equal(result.location.search,'?design=v2');
 prevented=false;result.handlers.click({...event,ctrlKey:true});assert.equal(prevented,false);
});
test('admin exposes section creation, section editing, and forum assignment without losing old routes',async()=>{
 const sectionsPage=await render('#sections',{},true);
 assert.match(sectionsPage.html,/data-section="2"/);assert.match(sectionsPage.html,/>Add section<\/button>/);
 const forumsPage=await render('#categories',{},true);
 assert.match(forumsPage.html,/href="#sections"/);assert.match(forumsPage.html,/name="sectionId"/);
 assert.match(forumsPage.html,/<option value="2" selected>TCG &amp; Games/);assert.match(forumsPage.html,/>Save forum<\/button>/);
});

test('forum management keeps one active tab and preserves moderation filters and controls',async()=>{
 const overview=await render('#overview',{postingOpen:true},true);
 assert.match(overview.html,/class="admin-tabs" aria-label="Forum administration"/);
 assert.match(overview.html,/href="#overview" aria-current="page"/);
 assert.match(overview.html,/name="postingOpen"[^>]+checked/);
 const topics=await render('#topics?q=New+%26+more',{page:1,hasMore:true},true);
 assert.equal(topics.requests[0].view,'list');
 assert.equal(topics.requests[0].moderation,1);
 assert.match(topics.html,/href="#topics\?q=New\+%26\+more&amp;page=2"/);
 const member={author:'Tester',member_id:'one',topic_count:0,reply_count:0,about:'<b>Bio</b>',banned:1};
 const members=await render('#members',{members:[member],page:1},true);
 assert.equal((members.html.match(/aria-current="page"/g)||[]).length,1);
 assert.match(members.html,/href="#members" aria-current="page"/);
 assert.match(members.html,/&lt;b&gt;Bio&lt;\/b&gt;/);
 assert.match(members.html,/data-member="one"[\s\S]+name="banned" checked[\s\S]+name="clearAbout"/);
});

test('existing topics and replies turn plain web addresses into links at display time',async()=>{
 const topic={id:34,title:'Deck suggestions',category_id:1,member_id:'one',author:'One',created_at:'2026-12-30',body:'See https://swudb.com/deck/wtWhmQojReNm'};
 const reply={id:9,member_id:'two',author:'Two',created_at:'2026-12-30',body:'My list is at www.example.org/deck.'};
 const {html}=await render('#topic/34',{topic,replies:[reply]});
 assert.ok(html.includes('See <a href="https://swudb.com/deck/wtWhmQojReNm"'));
 assert.ok(html.includes('My list is at <a href="https://www.example.org/deck"'));
});
test('the Edited note only appears on posts with a visible edit',async()=>{
 const post={id:1,title:'An edited topic',category_id:1,body:'Read this',author:'Author',created_at:'2026-12-21',edited_at:new Date(2026,11,22,12).toISOString()};
 const detail=async(edit_hidden,edited_by='Kai & Jo')=>(await render('#topic/1',{topic:{...post,edit_hidden,edited_by},replies:[{...post,edit_hidden,edited_by}]})).html;
 const visible=await detail(0);
 assert.equal((visible.match(/class="forum-edited-note"/g)||[]).length,2);
 assert.equal((visible.match(/December 22, 2026<\/time> by <bdi>Kai &amp; Jo<\/bdi>/g)||[]).length,2);
 assert.doesNotMatch(await detail(1),/forum-edited-note/);
 const legacy=await detail(0,null);
 assert.match(legacy,/Edited <time [^>]+>December 22, 2026<\/time>/);
 assert.doesNotMatch(legacy,/<\/time> by /);
});
test('topic dates stay responsive while post bylines show the full date and local time', async () => {
 const year=new Date().getFullYear();
 const topic={id:5,member_id:'one',author:'One',title:'Dates',category_id:1,body:'Topic'};
 for(const y of [year,year-1]){
   const date=new Date(y,11,2,12);
   const detail=await render('#topic/5',{topic:{...topic,created_at:date.toISOString()},replies:[]});
   const short=date.toLocaleDateString(undefined,y===year?{month:'short',day:'numeric'}:{month:'short',day:'numeric',year:'numeric'});
   const heading=detail.html.match(/<span class="forum-topic-date">(.*?)<\/time>/)[1];
   assert.ok(heading.includes(`<span class="mobile-topic-only">${short}</span>`));
   assert.ok(heading.includes(`datetime="${date.toISOString()}"`));
   const desktop='December 2'+(y===year?'':', '+y);
   assert.ok(heading.includes(`<span class="topic-full-date">${desktop}</span>`));
   assert.ok(heading.includes('title="'));
   const timestamp=date.toLocaleString('en-US',{month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
   assert.ok(detail.html.includes(`<time class="forum-post-date" datetime="${date.toISOString()}">${timestamp}</time>`));
 }
});
test('staff roles use matching short labels on post badges and plain profiles', async () => {
 const topic={id:5,member_id:'one',author:'One',member_group:'Administrator',title:'Roles',category_id:1,created_at:'2026-11-02',body:'Topic'};
 const reply={id:7,member_id:'two',author:'Two',member_group:'Member',created_at:'2026-11-03',body:'Reply'};
 const moderator={...reply,id:8,member_id:'three',author:'Three',member_group:'Moderator'};
 const detail=await render('#topic/5',{topic,replies:[reply,moderator]});
 const headers=[...detail.html.matchAll(/<header class="forum-post-bar">([\s\S]*?)<\/header>/g)];
 assert.equal(headers.length,3);
 assert.doesNotMatch(detail.html,/forum-author-stats|<aside class="forum-post-author"/);
 for (const [index,member] of [topic,reply,moderator].entries()) {
   const profile=await render('#member/'+member.member_id,{member,isAdmin:true});
   const label=['ADMIN','Member','MOD'][index];
   assert.ok(profile.html.includes(`<span>${label}</span>`));
   assert.doesNotMatch(profile.html,/forum-role-badge/);
   const header=headers[index][1];
   assert.ok(header.includes(`href="/forums/#member/${member.member_id}">${member.author}</a>`));
   if(member.member_group==='Member')assert.doesNotMatch(header,/forum-role-badge/);
   else assert.ok(header.includes(`<span class="forum-role-badge">${label}</span>`));
   assert.doesNotMatch(profile.html,/<dt>Member group<\/dt>/);
 }
});

test('profile overview and filtered activity use public post links and owner-only editing',async()=>{
 const member={member_id:'me',author:'Kai <One>',about:'<b>Bio</b>',online:true,member_group:'Member',
   topic_count:11,reply_count:15,likes_received:5,created_at:'2026-01-03',last_post_at:'2026-12-23'};
 const activity=[{kind:'reply',id:45,topic_id:2,title:'Decks & tips',body:'> Old post\n\n**Great** <script>!',
   category_id:1,category_name:'Gameplay',topic_author:'Bo & Co',created_at:'2026-12-23',like_count:1,reply_count:8}];
 const data={member,activity,authenticated:true,myMemberId:'me',totalPages:2,page:1,hasMore:true};
 const own=await render('#member/me',data);
 assert.equal(own.requests[0].content,'recent');
 assert.match(own.html,/Posts<small>Find content<\/small><\/span><strong>26<\/strong>/);
 assert.match(own.html,/Reputation[\s\S]*?data-profile-reputation>5<\/strong>/);
 assert.match(own.html,/href="#member\/me\?content=solutions"/);
 assert.doesNotMatch(own.html,/profile-likes|Likes received|id="profile-follow"/);
 const answers=await render('#member/me?content=solutions',data);
 assert.equal(answers.requests[0].content,'solutions');
 assert.match(answers.html,/Solutions by Kai &lt;One&gt;/);
 assert.match(own.html,/Edit profile[\s\S]*Edit avatar[\s\S]*See my activity/);
 assert.match(own.html,/Online[\s\S]*&lt;b&gt;Bio&lt;\/b&gt;[\s\S]*Recent activity/);
 assert.match(own.html,/href="\/forums\/topic\/2\?reply=45">Decks &amp; tips/);
 assert.match(own.html,/Great &lt;script&gt;!/);
 assert.doesNotMatch(own.html,/Old post|<script>|Message member|forum-pagination/);
 const other=await render('#member/me?content=replies',{...data,myMemberId:'other'});
 assert.equal(other.requests[0].content,'replies');
 assert.match(other.html,/Message member[\s\S]*View profile[\s\S]*Replies by Kai &lt;One&gt;/);
 assert.match(other.html,/aria-expanded="false" aria-controls="profile-filter-options"/);
 assert.match(other.html,/href="#member\/me\?content=replies" aria-current="page"/);
 assert.match(own.html,/id="profile-edit-toggle" aria-controls="profile-edit-options" aria-expanded="false"/);
 assert.match(own.html,/data-editor="avatar"[\s\S]*data-editor="profile"[\s\S]*href="\/account\/">[\s\S]*Account settings/);
 assert.match(other.html,/#member\/me\?content=replies&amp;page=2/);
 assert.doesNotMatch(other.html,/Edit profile|Edit avatar/);
 const guest=await render('#member/me?page=2',{member,activity:[]});
 assert.equal(guest.requests[0].content,'topics');
 assert.match(guest.html,/No topics yet/);
 assert.doesNotMatch(guest.html,/Edit profile|Edit avatar|Message member/);
});

test('the reaction picker and multi-quote stay separate without visible like counts',async()=>{
 const topic={id:8,title:'A question',category_id:1,member_id:'me',body:'Question',created_at:'2026-12-23',reply_count:1};
 const reply={id:9,member_id:'you',body:'Answer',created_at:'2026-12-23',reaction:'thanks',reactions:['thanks'],like_count:3};
 const {html}=await render('#topic/8',{topic,replies:[reply],authenticated:true,postingOpen:true,canPost:true,myMemberId:'me'});
 assert.doesNotMatch(html,/data-react="topic"/);
 assert.match(html,/data-multiquote="reply"/);
 assert.match(html,/data-react="reply"[^>]*Change reaction \(Thanks\)/);
 assert.match(html,/data-solution="9">Mark as solution/);
 assert.doesNotMatch(html,/data-like-count|data-author-likes|class="forum-like"/);
});

test('Message List renders escaped previews and keeps folder, search and filters on links',async()=>{
 const message={member_id:'peer',author:'Kai & Jo',created_at:'2026-12-24',id:18,unread:2,
   first_body:'**League finals**\nSecond line',body:'> Quoted text\n\nNext <round> & final',reply_count:3};
 const source=fs.readFileSync(new URL('../public/forum/messenger.js',import.meta.url),'utf8');
 const context=vm.createContext({window:{DragonForumFormat,DragonIssueMedia:{avatar:()=>''},
   DragonForum:{esc:DragonForumFormat.esc,date:value=>value}},URLSearchParams});
 vm.runInContext(source.replace('export async function renderMessenger','async function renderMessenger'),context);
 const options={sort:'replies',filter:'unread',scope:'messages',q:'Next <round> & final'};
 const renderList=conversations=>context.inbox({conversations,hasMore:true},'new',2,options);
 const html=renderList([message]);
 assert.match(html,/<strong>League finals<\/strong>/);
 assert.match(html,/Next &lt;round&gt; &amp; final/);
 assert.doesNotMatch(html,/Quoted text|Second line|<round>/);
 assert.match(html,/You and Kai &amp; Jo/);
 assert.match(html,/aria-label="3 replies"/);
 assert.match(html,/aria-label="Select conversation with Kai &amp; Jo"/);
 const links=[...html.matchAll(/href="#messages\?([^"]*)"/g)].map(([,query])=>
   Object.fromEntries(new URLSearchParams(query.replaceAll('&amp;','&'))));
 assert.deepEqual(links,[{member:'peer',folder:'new',page:'2',...options},
   {folder:'new',...options},{folder:'new',page:'3',...options}]);
 assert.match(renderList([]),/No matching conversations.*#messages\?folder=new">Clear filters/);
});

test('forum deck rows display one correct format without relabeling regular discussions',async()=>{
 const topic={category_id:2,member_id:'alice',author:'Alice',created_at:'2026-12-21'};
 const topics=[
  {...topic,id:31,title:'Bojack Black - Score Focused',deck_format:'Focused Z'},
  {...topic,id:32,title:'Uub & friends',deck_format:'Focused GT'},
  {...topic,id:33,title:'Deck ideas - Expanded',deck_format:'Expanded'},
  {...topic,id:34,title:'Game tips'},
  {...topic,id:35,title:'Buu Regeneration',deck_format:'Expanded',unread:1}
 ];
 const {html}=await render('#list?category=2',{topics,total:5,page:1,totalPages:1});
 assert.match(html,/Bojack Black - Focused Z<\/a>/);
 assert.doesNotMatch(html,/Score Focused|Expanded - Expanded/);
 assert.match(html,/Uub &amp; friends - Focused GT<\/a>/);
 assert.match(html,/Deck ideas - Expanded<\/a>/);
 assert.match(html,/Game tips<\/a>/);
 assert.match(html,/forum-unread[^>]*><\/span>Buu Regeneration - Expanded<\/a>/);
 assert.equal(topics[4].title,'Buu Regeneration');
});

test('Forum AdminCP provides account lookup and limits moderator actions to eligible members',async()=>{
 const dashboard=await render('#overview',{},true);
 assert.match(dashboard.html,/Find a member/);
 assert.match(dashboard.html,/href="#moderators"/);
 const member={author:'A & B',username:'a-b',member_id:'ab',topic_count:1,reply_count:0,can_assign_moderator:true};
 const people=await render('#members?q=a-b',{members:[member,{...member,member_id:'admin',member_group:'Administrator',can_assign_moderator:false}]},true);
 assert.equal(people.requests[0].q,'a-b');
 assert.match(people.html,/class="admin-group">ADMIN<\/span>/);
 assert.match(people.html,/data-permissions="ab"[^>]*>.*Make moderator/);
 assert.doesNotMatch(people.html,/data-(permissions|member)="admin"/);
 const mods=await render('#moderators?group=all',{members:[{...member,member_group:'Moderator',permissions:['issues','reports']}]},true);
 assert.equal(mods.requests[0].group,'moderators');
 assert.match(mods.html,/class="admin-group staff">MOD<\/span>/);
 assert.match(mods.html,/Review reports · Manage issues/);
 assert.match(mods.html,/Edit permissions/);
});

test('list and discussion creation use the same board permissions and destination',async()=>{
 const member={authenticated:true,canPost:true,postingOpen:true,announcementsCategoryId:4};
 const topic={id:8,title:'A topic',member_id:'member',body:'A post',created_at:'2026-11-02',reply_count:0};
 async function actions(category,permissions={}){
  const data={...member,...permissions,categories:[category],topic:{...topic,category_id:category.id,category_name:category.name},replies:[]};
  const list=await render('#list?category='+category.id,data);
  const thread=await render('#topic/8',data);
  assert.match(thread.html,/id="jump-to-reply"><svg[^>]+aria-hidden="true".*Reply to this topic/);
  return [list.html,thread.html];
 }
 const noCreate=/class="forum-(?:start-topic|create-link)"/;
 const news={id:4,name:'Latest News',read_only:0};
 for(const html of await actions(news,{isStaff:true}))assert.doesNotMatch(html,noCreate);
 for(const html of await actions({...news,read_only:1},{isAdmin:true}))assert.match(html,/Start new topic/);
 for(const html of await actions({id:2,name:'Showcase'})){
  assert.match(html,/href="\/decks\/\?view=builder&amp;new=1"><svg.*New Deck/);
  assert.doesNotMatch(html,/Start new topic/);
 }
 for(const html of await actions({id:3,name:'General',archived:1},{isAdmin:true}))assert.doesNotMatch(html,noCreate);
 for(const html of await actions({id:3,name:'General',read_only:1}))assert.doesNotMatch(html,noCreate);
 const [,thread]=await actions({id:1,name:'Talk'});
 assert.match(thread,/href="\/forums\/#list\?category=1&amp;new=1"><svg.*Start new topic[\s\S]*id="jump-to-reply"/);
});

test('forum ranks advance at 50 and every 100 public posts thereafter',()=>{
 const thresholds=[0,50,150,250,350,450,550,650,750,850,950,1050];
 assert.deepEqual(ranks.map(rank=>rank.posts),thresholds);
 assert.deepEqual(ranks.map(rank=>rank.name),['Newbie','Namekian','Saiyan','Super Saiyan','Android','Supreme Kai','Majin','Super Saiyan 4','God','SS God','SS Blue','Ultra Instinct']);
 for(const [i,threshold] of thresholds.entries()){
  const current=rankProgress(threshold);
  assert.equal(current.index,i);
  assert.equal(current.percent,i===11?100:0);
  if(i){
   const before=rankProgress(threshold-1);
   assert.equal(before.index,i-1);
   assert.equal(before.remaining,1);
  }
 }
 assert.equal(rankProgress(25).percent,50);
 assert.equal(rankProgress(108).percent,58);
 assert.equal(rankProgress(99999).index,11);
});

test('rank panel and earned milestones coexist with owner-only profile visits',async()=>{
 const member={member_id:'owner',author:'K & J',created_at:'2026-02-01',topic_count:12,reply_count:137};
 const data={member,myMemberId:'owner',authenticated:true,visitorsEnabled:true,
   recentVisitors:[{member_id:'friend',author:'<Visitor>',visited_at:'2026-12-31'}]};
 const own=await render('#member/owner',data);
 assert.match(own.html,/Namekian[\s\S]*Current rank \(2\/12\)[\s\S]*1 post until Saiyan/);
 assert.match(own.html,/Recent Profile Visitors[\s\S]*href="#member\/friend"[\s\S]*&lt;Visitor&gt;/);
 for(const other of [await render('#member/owner?preview=1',data),await render('#member/owner',{...data,authenticated:false,myMemberId:null})]){
  assert.doesNotMatch(other.html,/Recent Profile Visitors|&lt;Visitor&gt;/);
  assert.match(other.html,/Current rank \(2\/12\)/);
 }
 const result=await render('#member/owner?content=ranks',{...data,rankDates:[member.created_at,'2026-02-12']});
 assert.equal(result.requests[0].content,'ranks');
 assert.match(result.html,/View profile[\s\S]*Rank Progress[\s\S]*K &amp; J has earned 2 of 12 ranks/);
 assert.match(result.html,/Namekian[\s\S]*Earned <time datetime="2026-02-12"/);
 assert.equal(result.html.match(/Not yet earned/g).length,10);
 assert.doesNotMatch(result.html,/Recent Profile Visitors|Recent activity/);
 const final=await render('#member/owner',{member:{...member,reply_count:1038}});
 assert.match(final.html,/Ultra Instinct[\s\S]*Current rank \(12\/12\)[\s\S]*Highest rank reached/);
 assert.doesNotMatch(final.html,/posts until/);
});
