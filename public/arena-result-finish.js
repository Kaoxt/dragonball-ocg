// Material-specific display treatment for the full-body illustrations.
// Coordinates are fractions of the individual WebP, before object-fit.
// The first half of each channel stays linear, so ink and deep shadows
// retain their original values. Only the light end rolls toward the local hue.
const tones = {
  skin:  ['.75 1',   '.73 .876', '.695 .762'],
  navy:  ['.56 .74', '.57 .72',  '.69 .87'],
  denim: ['.62 .72', '.66 .78',  '.706 .879'],
  violet:['.68 .814','.59 .74',  '.697 .862'],
  gold:  ['.75 1',   '.716 .852','.567 .62'],
  orange:['.75 1',   '.64 .733', '.51 .58'],
  red:   ['.75 1',   '.636 .735','.65 .78']
};
// Material, top, bottom, and optional left and right bounds. Short feathered
// transitions keep the masks inside the target costume or exposed limb.
const regions = new Map([
  ['goku', [['skin',.29,.39,.65,.99]]],
  ['goku-ssj-z', [['skin',.29,.42,.63,1]]],
  ['goku-ssj3-z', [['skin',.29,.465,.55,.96]]],
  ['vegito', [['skin',.273,.39,.58,1],['navy',.435,.795]]],
  ['vegito-ssj', [['skin',.263,.39,.60,1],['navy',.44,.81]]],
  ['majin-vegeta', [['skin',.215,.35,.22,.48]]],
  ['raditz', [['skin',.252,.367,.29,.721],['skin',.566,.75,.34,.865]]],
  ['nappa', [['skin',.22,.415,0,.302],['skin',.578,.728,.22,.805]]],
  ['vegeta-scouter', [['navy',.454,.762]]],
  ['krillin-police', [['navy',.544,.891]]],
  ['videl-school', [['skin',.592,.754]]],
  ['bulma', [['skin',.59,.789]]],
  ['gohan-ssj-z', [['violet',.427,.785,.23,.44],['violet',.43,.769,.514,.65]]],
  ['super-android-17', [['denim',.412,.782,.141,.474],['denim',.603,.79,.548,.822]]],
  ['future-gohan-ssj', [['orange',.433,.788]]],
  ['bulma-namek', [['gold',.472,.769]]],
  ['grand-kai', [['denim',.439,.795,0,.665]]],
  ['baby-vegeta-super', [['navy',.318,.743,.303,.696]]],
  ['baby-vegeta-first', [['violet',.445,.777]]],
  ['bulla', [['red',.437,.546]]]
]);

// Uneven transparent margins in the source WebPs, in natural pixels.
// Measured left, top, right, bottom at alpha >= 12, including detached
// halos and lightning. Only the display transform changes.
const figureMargins = new Map([
  ['arqua', [41, 68, 16, 6]],
  ['bojack', [50, 12, 13, 15]],
  ['chapuchai', [12, 18, 70, 87]],
  ['chi-chi', [7, 12, 97, 13]],
  ['cooler', [31, 39, 34, 14]],
  ['froug', [33, 48, 89, 15]],
  ['giru', [14, 32, 13, 11]],
  ['gotenks', [14, 75, 55, 4]],
  ['haze-shenron-smog', [9, 6, 7, 44]],
  ['jeice', [8, 41, 10, 5]],
  ['kid-trunks-ssj', [12, 4, 61, 139]],
  ['majin-buu-gotenks', [43, 4, 10, 4]],
  ['majin-buu-piccolo', [67, 47, 96, 14]],
  ['majin-pui-pui-attack', [59, 2, 43, 43]],
  ['majin-spopovich-smirk', [13, 15, 12, 44]],
  ['majin-spopovich', [24, 24, 15, 25]],
  ['majin-vegeta-pride', [43, 39, 31, 7]],
  ['majin-yakon-light', [62, 53, 30, 16]],
  ['maraikoh-fight', [37, 41, 17, 11]],
  ['olibu-halo', [10, 55, 9, 4]],
  ['saibaimen', [6, 10, 24, 96]],
  ['tapkar', [24, 103, 33, 7]],
  ['torbie-warrior', [7, 45, 5, 4]],
  ['torbie', [12, 79, 12, 12]],
  ['trunks-gt', [6, 9, 34, 4]]
]);

function frameFigure(image, margins) {
  const [left, top, right, bottom] = margins;
  const {naturalWidth:w, naturalHeight:h} = image;
  const fit = () => {
    // clientWidth/Height exclude our own transform and tile hover effects.
    const width = image.clientWidth, height = image.clientHeight;
    if (!width || !height) return;
    const contain = Math.min(width / w, height / h);
    const target = .97 * Math.min(width / (w - left - right), height / (h - top - bottom));
    const dx = (right - left) * target / 2, dy = (bottom - top) * target / 2;
    image.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + target / contain + ')';
  };
  fit();
  const observer = globalThis.ResizeObserver && new ResizeObserver(fit);
  observer?.observe(image);
  return () => {
    observer?.disconnect();
    image.style.removeProperty('transform');
  };
}

// Apply once to the static figure. Only the separate energy canvas redraws.
// Nothing is written back to the source images or the user's deck portraits.
export function finishFigure(image, id) {
  const zones = regions.get(id);
  if (!image.naturalWidth || !image.isConnected) return () => {};
  const margins = figureMargins.get(id);
  if (!zones) return margins ? frameFigure(image, margins) : () => {};
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('width',0);
  svg.setAttribute('height',0);
  svg.setAttribute('aria-hidden','true');
  const name = 'result-finish-'+id;
  const curves = zones.map(([material], i) => {
    const inputs = tones[material].map((values,k) =>
      `<feFunc${'RGB'[k]} type="table" tableValues="0 .25 .5 ${values}"/>`).join('');
    return `<feComponentTransfer in="SourceGraphic" result="tone${i}">${inputs}</feComponentTransfer>
      <feFlood flood-color="white"/><feGaussianBlur x="0" y="0" width="1" height="1"
        stdDeviation=".013" result="mask${i}"/>
      <feComposite in="tone${i}" in2="mask${i}" operator="in" result="patch${i}"/>
      <feComposite in="patch${i}" in2="${i ? 'paint'+(i-1) : 'SourceGraphic'}" operator="atop" result="paint${i}"/>`;
  });
  svg.innerHTML = `<defs><filter id="${name}" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">
    ${curves.join('')}</filter></defs>`;
  image.before(svg);
  const masks = svg.querySelectorAll('feFlood');
  function fit() {
    const {width,height} = image.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = (image.naturalWidth/image.naturalHeight) / (width/height);
    const w = Math.min(1,ratio), h = Math.min(1,1/ratio);
    zones.forEach(([,top,bottom,left=0,right=1],i) => {
      const mask = masks[i];
      mask.setAttribute('x',(1-w)/2+w*left);
      mask.setAttribute('y',(1-h)/2+h*top);
      mask.setAttribute('width',w*(right-left));
      mask.setAttribute('height',h*(bottom-top));
    });
  }
  fit();
  const observer = globalThis.ResizeObserver && new ResizeObserver(fit);
  observer?.observe(image);
  image.style.setProperty('--figure-tones','url("#'+name+'")');
  return () => {
    observer?.disconnect();
    image.style.removeProperty('--figure-tones');
    svg.remove();
  };
}
