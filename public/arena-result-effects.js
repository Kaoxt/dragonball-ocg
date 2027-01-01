// The illustration stays still. All light, sparks and debris live on one transparent
// layer, using the illustration's box even when the dialog has extra space.
const tau = Math.PI * 2;
const {sin, cos} = Math;

// Quadratic sweeps around the outside of the silhouette, in artwork coordinates.
// Keep the top clear in portrait and the left third quiet in landscape.
const wide = [
  [.30,.57, .15,.27, .53,-.08],
  [.25,.82, .18,.61, .41,.46],
  [.49,1.04, .93,.90, 1.06,.61],
  [1.06,.58, 1.01,.20, .84,-.08]
];
const tall = [
  [.17,.52, -.21,.41, .32,.18],
  [.84,.42, 1.17,.15, .61,.21],
  [.20,.81, 1.11,.66, 1.02,.48],
  [.42,.73, -.24,.70, .19,.51]
];

// Move paired streaks up the flanks of the aura, following the painted
// flare from the ground outwards. These stay behind the figure.
const risingWide = [
  [.58,.92, .40,.70, .35,.24],
  [.73,.91, .88,.64, .97,.18],
  [.57,.93, .47,.59, .48,.06],
  [.72,.93, .86,.62, .83,.03]
];
const risingTall = [
  [.42,.80, .13,.63, .02,.35],
  [.58,.79, .87,.60, .98,.29],
  [.41,.78, .20,.55, .22,.20],
  [.58,.79, .76,.53, .79,.19]
];

function lightSprite(tint) {
  const image = document.createElement('canvas');
  image.width = image.height = 128;
  const ctx = image.getContext('2d');
  const glow = ctx.createRadialGradient(64,64,0,64,64,64);
  glow.addColorStop(0, '#fff');
  glow.addColorStop(.17, tint + 'c8');
  glow.addColorStop(.49, tint + '45');
  glow.addColorStop(1, tint + '00');
  ctx.fillStyle = glow;
  ctx.fillRect(0,0,128,128);
  return image;
}

// A narrow, tapered crescent travels along a fixed arc. Draw its halo from
// the same path, rather than blurring the frame on mobile.
function sweep(ctx, curve, phase, w, h, size, tint, sprite) {
  if (phase >= 1) return;
  const [x0,y0,x1,y1,x2,y2] = curve;
  const head = Math.min(1, phase * 1.6), tail = Math.max(0, phase * 1.6 - .6);
  const x = t => w * ((1-t)**2*x0 + 2*t*(1-t)*x1 + t*t*x2);
  const y = t => h * ((1-t)**2*y0 + 2*t*(1-t)*y1 + t*t*y2);
  const startX = x(tail), startY = y(tail), endX = x(head), endY = y(head);
  const mid = (head+tail)/2;
  const cx = 2*x(mid) - .5*(startX+endX), cy = 2*y(mid) - .5*(startY+endY);
  const angle = Math.atan2(endY-startY, endX-startX);
  const dx = -sin(angle)*size, dy = cos(angle)*size;
  const strength = sin(Math.PI*phase);
  ctx.beginPath();
  ctx.moveTo(startX,startY);
  ctx.quadraticCurveTo(cx+dx,cy+dy,endX,endY);
  ctx.quadraticCurveTo(cx-dx,cy-dy,startX,startY);
  ctx.closePath();
  ctx.strokeStyle = tint;
  ctx.globalAlpha = strength*.12;
  ctx.lineWidth = 5*size;
  ctx.stroke();
  ctx.globalAlpha = strength*.53;
  ctx.lineWidth = 1.6*size;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = strength*.95;
  ctx.fill();
  const radius = 14*size;
  ctx.drawImage(sprite,endX-radius,endY-radius,2*radius,2*radius);
}

function shard(ctx, tint) {
  // Three facets with a narrow reflected edge facing the light.
  ctx.fillStyle = '#0a1226';
  ctx.beginPath();
  ctx.moveTo(-.71,-.28); ctx.lineTo(.22,-1); ctx.lineTo(.66,.32);
  ctx.lineTo(.18,.84); ctx.lineTo(-.5,.47); ctx.fill();
  ctx.fillStyle = '#273653';
  ctx.beginPath();
  ctx.moveTo(-.71,-.28); ctx.lineTo(.22,-1); ctx.lineTo(-.07,.23);
  ctx.lineTo(-.5,.47); ctx.fill();
  ctx.fillStyle = tint;
  ctx.beginPath();
  ctx.moveTo(.22,-1); ctx.lineTo(.66,.32); ctx.lineTo(.4,.21); ctx.fill();
}

function draw(ctx, box, t, colors, glows, motes) {
  const {x,y,w,h,portrait} = box;
  const unit = Math.min(w,h);
  const center = portrait ? .50 : .65;
  const radius = portrait ? .46 : .34;
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  ctx.save();
  ctx.translate(x,y);
  ctx.lineJoin = 'round';

  // Offset the pulses so light rolls up both sides of the aura.
  for (let i=0; i<6; i++) {
    const phase = 3*t + i*1.2;
    const r = unit*(.17 + .022*sin(phase));
    const px = center + (i%2 ? 1 : -1)*radius*(.79 + .08*sin(phase*.5));
    const py = .72 - Math.floor(i/2)*.23 + .045*cos(phase*.5);
    ctx.globalAlpha = .19 + .12*sin(phase);
    ctx.drawImage(glows[0],px*w-r,py*h-r,2*r,2*r);
  }
  const curves = portrait ? tall : wide;
  for (let i=0; i<curves.length; i++) {
    sweep(ctx,curves[i],(t*(.72+i*.063)+i*.57+.31)%2,w,h,unit*.003,colors[1],glows[1]);
  }
  if (ctx.canvas.parentElement?.classList.contains('result-scene')) {
    const rise = portrait ? risingTall : risingWide;
    for (let i=0; i<rise.length; i++) {
      sweep(ctx,rise[i],(t*(1.12+i*.07)+i*.73+.19)%2.8,w,h,unit*.0045,colors[0],glows[0]);
    }
  }
  for (const p of motes) {
    // Fixed paths with a smooth envelope keep the loop continuous on slow devices.
    const age = (p.offset+t*p.speed)%1;
    const rise = age*(.65+.35*age);
    const py = portrait ? .83-.68*rise : 1.02-1.06*rise;
    const drift = sin(p.offset*tau+age*5)*.08;
    const px = center + p.side*radius*(p.lane+drift+.11*rise);
    const r = unit*p.size;
    const alpha = Math.min(1,age*6,(1-age)*5);
    ctx.save();
    ctx.translate(px*w,py*h);
    if (p.rock) {
      ctx.globalAlpha = alpha*.87;
      ctx.rotate(p.offset*tau + p.side*age*4);
      ctx.scale(r,r*p.depth);
      shard(ctx,colors[0]);
    } else {
      ctx.globalAlpha = alpha*(.67+.32*sin(t*5+p.offset*70));
      ctx.drawImage(glows[p.tone],-6*r,-6*r,12*r,12*r);
      ctx.rotate(.36*p.side + drift);
      ctx.fillStyle = '#fffde7';
      ctx.beginPath();
      ctx.moveTo(0,-r*p.depth); ctx.lineTo(r,0);
      ctx.lineTo(0,r*p.depth); ctx.lineTo(-r,0);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

export function startResultEffects(canvas, {color,accent} = {}) {
  const scene = canvas?.closest('.result-scene') || canvas?.parentElement?.querySelector('.result-scene');
  const ctx = canvas?.getContext('2d');
  if (!scene || !ctx) return () => {};
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const colors = [color,accent].map(c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#ffd569');
  const glows = colors.map(lightSprite);
  const motes = Array.from({length:100}, (_,i) => {
    const rock = i < 8;
    const depth = Math.random();
    return {
      rock, side:i%2 ? -1 : 1, offset:Math.random(), tone:i%3 ? 0 : 1,
      lane:rock ? .85+Math.random()*.1 : .47+Math.random()*.59,
      speed:rock ? .105+depth*.07 : .17+depth*.37,
      size:rock ? .005+depth*.013 : .0009+depth*depth*.0021,
      depth:rock ? .7+Math.random()*.85 : 1+depth**4*6
    };
  });
  let box, frame, last, seconds = 0, stopped = false;

  function tick(now) {
    if (stopped) return;
    if (!canvas.isConnected) return stop();
    if (last != null) seconds += Math.min(now-last,64)/1000;
    last = now;
    draw(ctx,box,seconds,colors,glows,motes);
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    cancelAnimationFrame(frame);
    last = null;
    if (stopped) return;
    const rect = canvas.getBoundingClientRect();
    const art = scene.getBoundingClientRect();
    if (document.hidden || motion.matches || !rect.width || !rect.height || !art.width || !art.height) {
      ctx.clearRect(0,0,canvas.width,canvas.height);
      return;
    }
    // Bound the fill rate on large tablets and high-density Android screens.
    const scale = Math.min(devicePixelRatio || 1,2,Math.sqrt(1600000/(rect.width*rect.height)));
    const width = Math.round(rect.width*scale), height = Math.round(rect.height*scale);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    // The stacked tablet layout can have a wide canvas. Follow the figure
    // anchor from CSS so the streams stay centered through rotation.
    const stacked = getComputedStyle(scene).getPropertyValue('--result-layout').trim() === 'tall';
    box = {x:(art.left-rect.left)*scale,y:(art.top-rect.top)*scale,
      w:art.width*scale,h:art.height*scale,portrait:stacked || art.height>art.width};
    frame = requestAnimationFrame(tick);
  }

  const observer = globalThis.ResizeObserver && new ResizeObserver(sync);
  observer?.observe(canvas);
  observer?.observe(scene);
  window.addEventListener('resize',sync);
  document.addEventListener('visibilitychange',sync);
  motion.addEventListener('change',sync);
  sync();
  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    window.removeEventListener('resize',sync);
    document.removeEventListener('visibilitychange',sync);
    motion.removeEventListener('change',sync);
    ctx.clearRect(0,0,canvas.width,canvas.height);
  }
  return stop;
}
