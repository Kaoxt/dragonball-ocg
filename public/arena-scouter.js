import {powerChart} from './personality-power.js';
import {catalog} from './cards/catalog.js';
const byId = new Map(catalog.map(c => [c.id, c]));

// Measured on upright Score restorations (1060 × 1484 or 1484 × 1060).
// First/last are row centers, highest power first.
function scoreRail(card, count, row) {
  const hiTech = card.rarity === 'Hi-Tech' || /-ht$/.test(card.id);
  switch (card.set) {
    case 'Saiyan Saga':
      if (hiTech) return {x:850, width:172, height:52, first:171.5, last:1202.5};
      return {x:786, width:215, height:82, first:190, last:1190};
    case 'Frieza Saga':
    case 'Trunks Saga':
      if (hiTech) return {x:809, width:188, height:50, first:180, last:1180};
      if (card.id === 'frieza-125-super-saiyan-goku') return {x:778, width:217, height:74, first:184, last:1180};
      return {x:783, width:216, height:74, first:190, last:1193};
    case 'Androids Saga':
      if (count !== 11) return;
      return {x:760, width:240, height:70, centers:[187,282,382,482,584,686,792,896,994,1094,1196]};
    case 'Babidi Saga':
      if (count === 12) return {x:771, width:257, height:68, first:176, last:1215};
      if (count === 11) return {x:771, width:257, height:75, first:176, last:1213};
      return;
    case 'Movie 7: Super Android 13':
      if (count !== 11) return;
      return {x:769, width:264, height:74, first:182, last:1214};
    case 'Majin Buu Saga': {
      if (count !== 11) return;
      // Open gatefolds have a smaller rail on the right panel. Four other
      // sideways Hi-Tech prints use full-size rows across the same canvas.
      const gatefold = {
        160:[138,686], 165:[148,696], 170:[141,688], 175:[146,696],
        188:[145,698], 193:[146,694], 198:[137,685], 200:[130,679]
      }[card.number];
      if (gatefold) return {landscape:true, x:1276, width:182, height:40, first:gatefold[0], last:gatefold[1]};
      if ([179,183,197,199].includes(Number(card.number))) {
        return {landscape:true, x:1200, width:253, height:56, first:133, last:919};
      }
      if (hiTech) {
        const [first,last] = {
          154:[184,971], 155:[167,965], 159:[180,966], 164:[191,975],
          169:[174,964], 174:[193,971], 187:[188,971], 192:[195,976]
        }[card.number] || [174,965];
        return {x:766, width:258, height:56, first, last};
      }
      if (card.number === 'P5' || card.number === '166') return {x:764, width:250, height:56, first:185, last:963};
      if (card.number === 'Pre6') return {x:777, width:248, height:64, first:171, last:963};
      return {x:770, width:260, height:56, first:174, last:965};
    }
    case 'Movie 8: Broly – The Legendary Super Saiyan': {
      if (count !== 11) return;
      const [first,last] = {
        1:[256,1033], 2:[214,990], 3:[217,993], 4:[185,966],
        5:[177,957], 27:[174,952], 31:[177,956]
      }[card.number] || [];
      if (first) return {x:765, width:240, height:64, first, last};
      return;
    }
    case 'Fusion Saga': {
      if (count !== 11) return;
      // The silver plates, foil variants and promos differ from the regular frame.
      const [x,width,first,last] = {
        92:[782,245,178,967], 99:[766,262,175,964], 101:[778,244,193,964],
        103:[766,262,176,964], 105:[782,245,178,967], 106:[782,245,178,967],
        108:[778,246,172,964], 123:[765,262,178,965], 124:[760,260,192,962],
        125:[765,268,166,975], P7:[771,236,184,960], Pre3:[768,239,171,954]
      }[card.number] || [782,245,174,965];
      return {x, width, height:54, first, last};
    }
    case 'Kid Buu Saga':
    case 'Movie 9: Bojack Unbound': {
      if (count !== 11) return;
      // x, width, height, then the end rows for evenly spaced panels.
      // Irregular panels have eleven measured centers, including sideways Trunks.
      const movie = card.set === 'Movie 9: Bojack Unbound';
      const rail = (movie ? {
        3:[1204,256,54,165,939],
        4:[762,248,64,186,289,391,492,592,695,801,906,1013,1114,1215],
        5:[762,248,64,192,294,396,496,597,699,806,911,1017,1118,1219],
        6:[762,248,64,189,291,393,494,597,699,802,909,1010,1117,1219],
        7:[762,248,64,177,1205],
        8:[762,248,64,183,286,387,486,587,692,799,902,1004,1105,1206],
        9:[762,248,64,189,291,392,492,592,697,804,908,1010,1110,1213],
        10:[762,248,64,190,291,391,490,590,694,801,904,1006,1108,1209]
      } : {
        34:[782,242,54,158,956],
        45:[782,242,54,161,957],
        47:[782,242,54,163,956],
        52:[782,242,54,170,958],
        53:[773,235,54,174,954],
        55:[773,235,54,189,956],
        56:[773,235,54,181,955],
        58:[782,242,54,164,959],
        66:[782,242,54,168,959],
        86:[782,242,54,169,961],
        87:[782,242,54,169,961],
        89:[782,242,54,165,959],
        91:[773,235,54,181,958],
        92:[773,235,54,180,954],
        101:[773,235,54,182,959],
        104:[773,235,54,182,959],
        105:[773,235,54,178,950],
        106:[773,235,54,180,955],
        121:[773,235,54,190,958],
        122:[782,242,54,165,956],
        Pre5:[809,204,52,227,928]
      })[card.number];
      if (!rail) return;
      const [x,width,height,...centers] = rail;
      const landscape = movie && card.number === '3';
      if (centers.length === 2) return {x, width, height, landscape, first:centers[0], last:centers[1]};
      return {x, width, height, centers, landscape};
    }
    case 'Cosmic Anthology': {
      // The longer rails use tighter spacing. The 13-row prints have a
      // slightly larger gap above the middle row.
      if (count === 13) {
        const offset = {CA3:-2, CA9:3}[card.number] || 0;
        const centers = [155,242,327,412,501,585,675,760,845,929,1019,1103,1187];
        return {x:759, width:245, height:62, centers:centers.map(y => y + offset)};
      }
      if (count === 12) return {x:759, width:245, height:68, first:150, last:1188};
      if (count !== 11) return;
      // The Icarus rail slopes left toward zero.
      if (card.number === 'CA19') return {x:789 - 2.4 * row, width:245, height:74, first:167, last:1204};
      const first = card.number === 'CA14' ? 156 : ['CA1','CA4','CA7'].includes(card.number) ? 153 : 149;
      return {x:759, width:245, height:74, first, last:first + 1036};
    }
    case 'Broly Movie Promos':
      if (count !== 11 || !/^B[1-4]$/.test(card.number)) return;
      return {x:card.number === 'B1' ? 780 : 761, width:244, height:54, first:157, last:947};
    case 'Cell Saga':
      if (count < 11 || count > 13) return;
      if (hiTech) {
        const [first,last] = {11:[176,1204],12:[164,1236],13:[172,1246]}[count];
        return {x:778, width:228, height:52, first, last};
      }
      if (count === 11) return {x:780, width:240, height:66, centers:[176,273,376,478,580,684,794,900,1003,1105,1208]};
      return {x:780, width:240, height:66, first:173, last:1248};
  }
}

export function scouterPosition(card, stages) {
  const chart = powerChart(card);
  const path = String(card?.image || '').split('?')[0];
  const data = byId.get(card?.id) || byId.get(path.split('/').pop().split('.')[0]);
  if (!chart || data?.templateVersion !== 3 || !Number.isInteger(stages) || stages < 0 || stages >= chart.length) return null;
  const count = chart.length, row = count - 1 - stages;
  // Use the artwork actually displayed. Original Score view falls back to V3
  // for cards without restorations, including GT composites.
  const original = /\/assets\/cards\/(?:restored|classic)\//.test(path) && scoreRail(data, count, row);
  let x, width, height, center;
  if (original) {
    ({x, width, height} = original);
    center = original.centers?.[row] ?? original.first + (original.last - original.first) * row / (count - 1);
  } else {
    // V3 uses a short rail. GT Backers supply exact physical numeral slots.
    const gt = data.game === 'Dragon Ball GT';
    const pitch = (gt ? 706 : 711.5) / count;
    const slot = data.gtHiTech?.render?.stageSlots?.[row];
    center = slot ? slot.y + slot.height / 2 : (gt ? 145 : 143.25) + (row + .5) * pitch;
    x = 817;
    width = 226;
    height = Math.min(54, pitch - (gt ? 6 : 10));
  }
  const w = original?.landscape ? 1484 : 1060, h = original?.landscape ? 1060 : 1484;
  return {left:x / w * 100, width:width / w * 100, top:center / h * 100,
    height:height / h * 100, value:chart[stages]};
}

export function scouterHTML(card, stages) {
  const row = scouterPosition(card, stages);
  if (!row) return '';
  const tip = Math.min(2.2, row.height / 2);
  return `<svg class="personality-scouter" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Scouter: ${stages} stages above zero, power ${row.value.toLocaleString()}"><rect class="scouter-row" x="${row.left}" y="${row.top-row.height/2}" width="${row.width}" height="${row.height}" rx="0.3" fill="#69fc5426" stroke="#b1ff9a" stroke-width="0.65" vector-effect="non-scaling-stroke"/><path class="scouter-pointer" d="M108 ${row.top-tip} L103 ${row.top} L108 ${row.top+tip}Z" fill="#b1ff9a" stroke="#15271b" stroke-width="0.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
