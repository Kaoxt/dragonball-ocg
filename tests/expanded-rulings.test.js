import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalog} from '../public/cards/catalog.js';
import {formatError,validateFormat} from '../public/arena-formats.js';
import {addCard,createDeck} from '../public/decks/store.js';
import {parseDeck} from '../public/game.js';
import {cardRules} from '../public/card-rules.js';
import {attackPower,cardPlayPlan} from '../public/card-play.js';
import {gtPracticeDeck,playtestDeck} from '../public/practice-deck.js';

// Read the published list independently of the validator. Curly apostrophes and
// punctuation vary between printings and the document.
const html=readFileSync(new URL('../public/rulebook/expanded/index.html',import.meta.url),'utf8');
const key=name=>name.toLowerCase().replace(/&(?:#x27|#39|rsquo|apos);/g,'').replace(/[^a-z0-9]/g,'');
const article=id=>html.split('id="'+id+'"')[1].split('</article>')[0];
const card=id=>catalog.find(c=>c.id===id);
function listPrintings(id,count){
  const names=Array.from(article(id).matchAll(/<li\b[^>]*>(.*?)<\/li>/gs),m=>key(m[1]));
  assert.equal(names.length,count);
  assert.equal(new Set(names).size,count);
  const printings=catalog.filter(c=>names.includes(key(c.name)));
  assert.deepEqual(new Set(printings.map(c=>key(c.name))),new Set(names));
  return printings;
}
const stale=({id})=>({id,name:'Old '+id,rules:'',banned:false,limitPerDeck:99});
const base=playtestDeck();
const parsed=parseDeck(base);
const limit=/limit|at most|maximum/i;

test('all ten Expanded bans block both builder piles, Arena validation and saved deck imports',()=>{
  const banned=listPrintings('banned-list',10);
  assert.ok(banned.some(c=>c.id==='super-17-op31-super-dragon-fist'));
  assert.ok(banned.some(c=>c.id==='league-l2-5-feeding-frenzy'));
  for(const printing of banned){
    const saved=stale(printing);
    assert.match(formatError(saved,'expanded'),/banned/i,printing.id);
    for(const pile of ['cards','senseiDeck']){
      const addTo=deck=>({...deck,[pile]:[...(deck[pile]||[]),saved]});
      assert.throws(()=>addCard(createDeck('expanded'),printing,pile),/banned/i,printing.id);
      assert.throws(()=>validateFormat(addTo(parsed),'expanded'),/banned/i,printing.id);
      assert.throws(()=>parseDeck(addTo({...base,format:'z'}),{format:'expanded'}),/banned/i,printing.id);
    }
  }
});

test('all 41 Expanded restricted titles allow one copy, including both Orange Uppercut printings',()=>{
  const restricted=listPrintings('restricted-list',41);
  assert.equal(restricted.length,42);
  for(const printing of restricted){
    const deck=createDeck('expanded');
    addCard(deck,printing,'senseiDeck');
    assert.throws(()=>addCard(deck,printing,'senseiDeck'),limit,printing.id);
    const saved=stale(printing);
    const one=parseDeck({...base,format:'expanded',senseiDeck:[saved]});
    assert.doesNotThrow(()=>validateFormat(one,'expanded'),printing.id);
    assert.throws(()=>validateFormat({...one,senseiDeck:[saved,saved]},'expanded'),limit,printing.id);
    assert.throws(()=>parseDeck({...base,format:'expanded',senseiDeck:[{...saved,qty:2}]}),limit,printing.id);
  }
  const uppercuts=restricted.filter(c=>c.name==='Orange Uppercut');
  assert.equal(uppercuts.length,2);
  const deck=createDeck('expanded');
  addCard(deck,uppercuts[0],'cards');
  assert.throws(()=>addCard(deck,uppercuts[1],'senseiDeck'),limit);
  assert.throws(()=>validateFormat({...parsed,cards:[...parsed.cards,uppercuts[0]],senseiDeck:[uppercuts[1]]},'expanded'),limit);
});

test('the five shared Expanded limits span both piles, including three total with Android 18 as MP',()=>{
  const groups=[
    [1,"Time Is a Warrior's Tool",'Epic Battle of Saiyans'],
    [1,"Vegeta's Physical Stance","Nappa's Physical Resistance",'Masterful Defense'],
    [1,"Nappa's Energy Aura","General Rilldo's Force Field"],
    [3,'Confrontation','Champions of Earth'],
    [3,"Android 18's Stare Down",'Meanacing Evil']
  ];
  const text=key(article('other-card-limitations'));
  const android18=['cell-182-android-18','cell-183-android-18-the-model','cell-184-android-18-the-machine'].map(card);
  for(const [max,...names] of groups){
    const printings=names.map(name=>{
      assert.ok(text.includes(key(name)),name);
      const printing=catalog.find(c=>key(c.name)===key(name));
      assert.ok(printing,name);
      return printing;
    });
    const start=names.includes('Meanacing Evil')?{...base,personalities:android18,alignment:'villain'}:base;
    for(const a of printings)for(const b of printings){
      if(a===b)continue;
      const deck=createDeck('expanded');
      deck.personalities=start.personalities;
      for(let i=0;i<max;i++)addCard(deck,a,'cards');
      assert.throws(()=>addCard(deck,b,'senseiDeck'),limit,b.name);
      const saved={...start,format:'expanded',cards:[...start.cards,{...stale(a),qty:max}]};
      const legal=parseDeck(saved);
      assert.doesNotThrow(()=>validateFormat(legal,'expanded'),a.name);
      if(max===3){
        const split={...saved,cards:[...start.cards,{...stale(a),qty:2}],senseiDeck:[stale(b)]};
        assert.doesNotThrow(()=>validateFormat(parseDeck(split),'expanded'),b.name);
      }
      assert.throws(()=>validateFormat({...legal,senseiDeck:[stale(b)]},'expanded'),limit,b.name);
      assert.throws(()=>parseDeck({...saved,senseiDeck:[stale(b)]}),limit,b.name);
    }
  }
});

test('Instant Teleportation Drill allows three across both Expanded piles and one in GT Focused',()=>{
  const drill=card('lost-episodes-p6-instant-teleportation-drill');
  const deck=createDeck('expanded');
  addCard(deck,drill,'cards');
  addCard(deck,drill,'cards');
  addCard(deck,drill,'senseiDeck');
  assert.throws(()=>addCard(deck,drill,'cards'),limit);
  const saved={...base,format:'gt',cards:[...base.cards,{...stale(drill),qty:2}],senseiDeck:[stale(drill)]};
  const legal=parseDeck(saved,{format:'expanded'});
  assert.doesNotThrow(()=>validateFormat(legal,'expanded'));
  assert.throws(()=>parseDeck({...saved,format:'expanded',senseiDeck:[{...stale(drill),qty:2}]}),limit);
  assert.throws(()=>validateFormat({...legal,senseiDeck:[drill,drill]},'expanded'),limit);
  const gt=createDeck('gt');
  addCard(gt,drill,'senseiDeck');
  assert.throws(()=>addCard(gt,drill,'cards'),limit);
  const practice=gtPracticeDeck();
  const one=parseDeck({...practice,format:'gt',cards:[...practice.cards,drill]});
  validateFormat(one,'gt');
  assert.throws(()=>validateFormat({...one,cards:[...one.cards,drill]},'gt'),limit);
  assert.throws(()=>parseDeck({...practice,format:'gt',cards:[...practice.cards,{...stale(drill),qty:2}]}),limit);
});

test('Expanded bans do not disqualify otherwise legal Z or GT Focused printings',()=>{
  for(const [format,printing,fixture] of [
    ['z',card('saiyan-242-dream-machine-battle'),playtestDeck()],
    ['gt',card('super-17-op31-super-dragon-fist'),gtPracticeDeck()]
  ]){
    assert.equal(formatError(printing,format),'');
    addCard(createDeck(format),printing,'cards');
    const deck=parseDeck({...fixture,format:'expanded',cards:[...fixture.cards,printing]},{format});
    validateFormat(deck,format);
  }
});

test('the remaining tournament annotations are absent and play uses the Expanded card powers',()=>{
  assert.doesNotMatch(html,/Top *Tier *Gaming|crd-(red|blue|legend|exception)|Phil McGrath/i);
  assert.match(article('android-18-lv-1-cell-saga-182'),/attacker.*top 6 cards.*draw a card/);
  assert.doesNotMatch(article('rogue-personalities'),/N[ou]+va Shenron/i);
  const cage=card('super-17-op35-the-almighty-light-cage');
  const restraint=card('lost-episodes-094-saiyan-restraint');
  const deck=createDeck('expanded');
  for(const printing of [cage,restraint]){
    addCard(deck,printing,'cards');
    const loaded=parseDeck({...base,cards:[...base.cards,stale(printing)]},{format:'expanded'});
    validateFormat(loaded,'expanded');
    assert.ok(cardPlayPlan(printing)?.resolve);
  }
  assert.doesNotMatch(cardRules(cage),/Phil McGrath/);
  assert.doesNotMatch(cardRules(card('baby-212-meanacing-evil')),/or 4/);
  assert.equal(attackPower(cage,'hand').damage,'16 life cards');
  assert.equal(cardPlayPlan(cage).afterUse,'removed');
  assert.throws(()=>addCard(deck,cage,'senseiDeck'),limit);
});
