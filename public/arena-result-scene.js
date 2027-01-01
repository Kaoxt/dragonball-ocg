import {resultArtFor} from './arena-result-art.js?v=20270101-splashes';
import {startResultEffects} from './arena-result-effects.js?v=20270101-splashes';
import {finishFigure} from './arena-result-finish.js?v=20270101-splashes';

const base = '/arena/results/';

// The painted battlefield has a yellow core. Tint only the environment so
// the cel colors of each figure, its outfit and its skin stay unchanged.
function rotation(hex) {
  const [r,g,b] = hex.slice(1).match(/../g).map(c => parseInt(c,16));
  const hue = Math.atan2(Math.sqrt(3)*(g-b),2*r-g-b)*180/Math.PI;
  return Math.round(hue - 55) + 'deg';
}

function paletteFor({id, color, accent}) {
  if (id === 'broly') return {color:'#b0ff25', accent:'#31e9ff'};
  if (id?.includes('ssj4') || id === 'goku-kaioken') return {color:'#ff3238',accent:'#ffb929'};
  if (/ssj|^majin-vegeta|^gohan$|^gotenks$|ape-gt$|baby-vegeta-ape/.test(id)) return {color:'#ffdd23',accent:'#52dfff'};
  if (id === 'goku') return {color:'#ff8526', accent:'#ffe292'};
  return {color, accent:'#' + [0,2,4].map(offset =>
    Math.round(120 + parseInt(accent.slice(1+offset,3+offset),16)*.52).toString(16)).join('')};
}

export function resultSceneFor(winner) {
  const art = resultArtFor(winner);
  const id = art.figureId;
  const painted = id === 'broly';
  const figure = id && !painted ? base+'figures/'+id+'.webp' : null;
  const palette = paletteFor({...art, id});
  return {...art, ...palette, painted, figure, rotation:rotation(palette.color)};
}

// The active personality may change while a deck portrait remains the same.
// Only request a single illustration for the winning player, after the match.
export function mountResultScene(dialog, winner, cardArt) {
  const art = resultSceneFor(winner);
  const scene = dialog.querySelector('.result-scene');
  const canvas = dialog.querySelector('.result-energy');
  let resetFinish;
  const card = winner.personalities[winner.level-1];
  scene.style.setProperty('--energy-hue', art.rotation);
  const img = new Image();
  img.draggable = false;
  img.alt = 'Winning Personality · ' + (card?.name || winner.name);
  img.fetchPriority = 'high';
  const layers = [];
  if (art.painted) layers.push(['painting', base+'broly.webp']);
  if (art.figure) layers.push(['figure', art.figure]);
  if (art.portrait) layers.push(['portrait', art.portrait]);
  if (cardArt) layers.push(['card', cardArt]);
  function next() {
    resetFinish?.();
    img.onload = null;
    const layer = layers.shift();
    if (!layer) {
      img.remove();
      const name = document.createElement('strong');
      name.textContent = card?.name || winner.name;
      scene.replaceChildren(name);
      return;
    }
    const [kind,src] = layer;
    scene.dataset.style = kind;
    img.className = 'result-subject';
    if (kind === 'painting') {
      const picture = document.createElement('picture');
      const source = document.createElement('source');
      source.media = '(max-aspect-ratio: 11/10)';
      source.srcset = base+'broly-tall.webp';
      picture.append(source, img);
      scene.replaceChildren(picture);
    } else {
      const field = document.createElement('div');
      field.className = 'result-field';
      // Place all transient light behind the cutout. Do not wash out the
      // painted highlights when a spark or a bright sweep crosses the body.
      scene.replaceChildren(field,canvas,img);
      if (kind === 'figure') img.onload = () => { resetFinish = finishFigure(img, art.figureId); };
    }
    img.src = src;
  }
  img.onerror = next;
  next();
  const stop = startResultEffects(canvas,art);
  return () => { img.onload = img.onerror = null; resetFinish?.(); stop(); };
}
