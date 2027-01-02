import {resultArtFor} from './arena-result-art.js?v=20270101-aura3';
import {startResultEffects} from './arena-result-effects.js?v=20270101-kamehameha';
import {finishFigure} from './arena-result-finish.js?v=20270101-aura3';
import {cueFor} from './arena-result-cues.js?v=20270101-kamehameha';
import {samplePainting} from './arena-result-sampling.js?v=20270101-result-hd';
import {lighting, mainCutouts} from './arena-result-lighting.js?v=20270101-beams8';

const base = '/arena/results/';

export function resultSceneFor(winner) {
  const art = resultArtFor(winner);
  const id = art.figureId;
  const painted = id === 'broly';
  const figure = id && !painted ? base+'figures/'+id+'.webp' : null;
  const cue = cueFor(id);
  const background = cue && figure ? base+'fields/'+id+'.webp' : null;
  return {...art, ...cue, painted, figure, background};
}

// Only the current form's environment is fetched. The same decoded image
// provides the full-bleed color at the edges of wide and square screens.
function environment(art) {
  const field = document.createElement('div');
  field.className = 'result-field';
  if (art.background) {
    const painting = new Image();
    painting.alt = '';
    painting.draggable = false;
    painting.className = 'result-environment';
    if (art.figureId === 'goku') {
      const source = document.createElement('source');
      source.media = '(min-aspect-ratio: 1101/1000)';
      source.srcset = base+'fields/goku-wide.webp';
      const picture = document.createElement('picture');
      picture.append(source,painting);
      field.append(picture);
    } else {
      field.append(painting);
    }
    painting.onload = () => {
      field.style.setProperty('--field-paint','url("'+painting.currentSrc+'")');
      field.classList.remove('is-missing');
      field.classList.add('is-painted');
    };
    painting.onerror = () => {
      field.style.removeProperty('--field-paint');
      field.classList.remove('is-painted');
      field.classList.add('is-missing');
    };
    painting.src = art.background;
  }
  return field;
}

// The active personality may change while a deck portrait remains the same.
// Only request a single illustration for the winning player, after the match.
export function mountResultScene(dialog, winner, cardArt) {
  const art = resultSceneFor(winner);
  const scene = dialog.querySelector('.result-scene');
  const canvas = dialog.querySelector('.result-energy');
  let resetFinish, releaseDisplay;
  let stop;
  const card = winner.personalities[winner.level-1];
  scene.style.setProperty('--energy-color', art.color || '#ffac2b');
  scene.style.setProperty('--energy-accent', art.accent || '#ffe775');
  const img = new Image();
  img.draggable = false;
  img.alt = 'Winning Personality · ' + (card?.name || winner.name);
  img.fetchPriority = 'high';
  const layers = [];
  const profile = lighting.get(art.figureId);
  if (profile) layers.push(['hd', base+'hd/'+art.figureId+'.webp']);
  if (art.painted) layers.push(['painting', base+'broly.webp']);
  if (art.figure) layers.push(['figure', art.figure]);
  if (art.portrait) layers.push(['portrait', art.portrait]);
  if (cardArt) layers.push(['card', cardArt]);
  let disposed = false;
  let attempt = 0;
  function next() {
    if (disposed) return;
    const current = ++attempt;
    stop?.();
    stop = null;
    resetFinish?.();
    releaseDisplay?.();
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
    if (kind === 'hd') {
      const wrapper = document.createElement('div');
      wrapper.className = 'result-illustration';
      scene.style.setProperty('--light-color', profile.tint);
      wrapper.append(img);
      let shade;
      if (!profile.screenOnly) {
        shade = document.createElement('canvas');
        shade.className = 'result-attenuation';
        shade.setAttribute('aria-hidden','true');
        wrapper.append(shade);
      }
      wrapper.append(canvas);
      scene.replaceChildren(wrapper);
      // Neither the module nor the bitmap should delay initial Arena startup.
      // Continue, Escape and another match can all win this race.
      img.onload = async () => {
        releaseDisplay = samplePainting(img);
        try {
          const {startPaintingLights} = await import('./arena-result-beams.js?v=20270101-beams8');
          if (disposed || attempt !== current) return;
          stop = startPaintingLights(canvas, art.figureId, profile, shade);
        } catch {
          if (attempt === current) next();
        }
      };
      img.src = src;
      return;
    }
    if (kind === 'painting') {
      // Return the light pass to the full dialog before removing the HD wrapper.
      dialog.querySelector('.result-shade').after(canvas);
      const picture = document.createElement('picture');
      const source = document.createElement('source');
      source.media = '(max-aspect-ratio: 11/10)';
      source.srcset = base+'broly-tall.webp';
      picture.append(source, img);
      scene.replaceChildren(picture);
    } else {
      // The pose, skin, armor and clothing stay on a separate, unwarped layer.
      scene.replaceChildren(environment(art),canvas,img);
      if (kind === 'figure') img.onload = () => {
        resetFinish = finishFigure(img, art.figureId);
        if (profile || mainCutouts.has(art.figureId)) releaseDisplay = samplePainting(img);
      };
    }
    img.src = src;
    stop = startResultEffects(canvas,art);
  }
  img.onerror = next;
  next();
  return () => { disposed = true; img.onload = img.onerror = null; resetFinish?.(); releaseDisplay?.(); stop?.(); };
}
