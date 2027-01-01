// Each scene has two paths traced from the painting. Animate a rear energy
// layer and a restricted foreground pass. The actual illustration never moves.
const tau = Math.PI * 2;
const {sin, cos} = Math;
const clamp = n => Math.max(0, Math.min(1,n));
const fallback = [50,88,34,28,20,24,32,66,73,80,77,67];

function lightSprite(tint) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const c = canvas.getContext('2d');
  const gradient = c.createRadialGradient(48,48,0,48,48,48);
  for (const [position,color] of [[0,'#ffffff'],[.14,tint+'de'],[.45,tint+'46'],[1,tint+'00']]) {
    gradient.addColorStop(position,color);
  }
  c.fillStyle = gradient;
  c.fillRect(0,0,96,96);
  return canvas;
}

// Taper a quadratic section at both ends. The broad translucent stroke
// and thin white center are batched without full-canvas bloom or blur.
function brush(c,x,y,mx,my,ex,ey,r,color,alpha) {
  const angle = Math.atan2(ey-y,ex-x);
  const dx = -sin(angle)*r, dy = cos(angle)*r;
  c.beginPath();
  c.moveTo(x,y);
  c.quadraticCurveTo(mx+dx,my+dy,ex,ey);
  c.quadraticCurveTo(mx-dx,my-dy,x,y);
  c.strokeStyle=color;
  c.globalAlpha=alpha*.16; c.lineWidth=r*3; c.stroke();
  c.globalAlpha=alpha*.77; c.lineWidth=r*.74; c.stroke();
  c.fillStyle='#fffdf3'; c.globalAlpha=alpha; c.fill();
}

function trail(c,curve,t,width,tint,glow,opacity=1) {
  if (t>=1) return;
  const start=Math.max(0,t*1.64-.64), end=Math.min(t*1.64,1);
  const [x,y]=curve(start), [ex,ey]=curve(end), [px,py]=curve((start+end)/2);
  const k=sin(Math.PI*t)*opacity;
  brush(c,x,y,2*px-(x+ex)/2,2*py-(y+ey)/2,ex,ey,width,tint,k);
  const r=width*10;
  c.globalAlpha=.88*k; c.drawImage(glow,ex-r,ey-r,r*2,r*2);
}

// All local coordinates are fractions of the active aura area. Keep the
// asymmetry of the silhouette and of the two painted edges.
function pathsFor(track) {
  const lanes=[-1,1].map((side,i) => {
    const start=2+5*i;
    const points=[[track[0],track[1]],...[74,59,43,28,13].map((y,j)=>[track[start+j],y])];
    return (t,offset=0) => {
      const a=clamp(t)*5, j=Math.min(4,Math.floor(a)), f=a-j;
      const at=k=>points[Math.min(5,Math.max(0,k))][0];
      const a0=at(j),a1=at(j+1);
      const x=a0+(a1-a0)*f+f*(1-f)*((a0-at(j-1))*(1-f)+(a1-at(j+2))*f)*.42;
      return [x/100+offset*side, (points[j][1]*(1-f)+points[j+1][1]*f)/100];
    };
  });
  return lanes;
}

function bolt(c,track,seed,color,phase,alpha) {
  if (phase>.48) return;
  const end=Math.min(1,phase*5.2);
  const amp=alpha*sin(phase*Math.PI/.48);
  const forks=[];
  c.beginPath();
  for (let i=0;i<=Math.floor(end*26);i++) {
    const step=(i+.32*sin(i*9.78))/26;
    const [x,y]=track(step,.025*sin(seed+17*i)+.018*sin(7*i));
    const py=y+.011*sin(i*5);
    c.lineTo(x,py);
    if (i%7===4) forks.push([x,py]);
  }
  c.strokeStyle=color; c.globalAlpha=amp*.22; c.lineWidth=.018; c.stroke();
  c.globalAlpha=amp*.80; c.lineWidth=.006; c.stroke();
  c.strokeStyle='#fff'; c.globalAlpha=amp; c.lineWidth=.0023; c.stroke();
  for (const [x,y] of forks) {
    const dx=(x<.5 ? -1 : 1)*(.052+.02*cos(y*31));
    const dy=.071+.04*sin(x*17+seed);
    c.beginPath(); c.moveTo(x,y);
    c.lineTo(x+dx*.72,y-dy*.43);
    c.lineTo(x+dx*.38,y-dy*.52);
    c.lineTo(x+dx,y-dy);
    c.lineTo(x+dx*.27,y-dy*.55);
    c.lineTo(x+dx*.59,y-dy*.44);
    c.fillStyle='#fff'; c.globalAlpha=amp*.83; c.fill();
  }
}

// The painted streams and the two animation layers meet at the light
// between Goku's hands. Account for the padding added by object-fit:contain.
function alignCharge(figure, painting) {
  if (!figure?.naturalWidth || !painting?.naturalWidth) return;
  const rect = figure.getBoundingClientRect();
  const fit = Math.min(rect.width / figure.naturalWidth, rect.height / figure.naturalHeight);
  const width = painting.clientWidth, height = painting.clientHeight;
  if (!fit || !width || !height) return;
  const [u,v] = painting.naturalWidth > painting.naturalHeight
    ? [975/1374,570/1145] : [825/992,742/1586];
  const x = .5 + (691/858 - .5) * figure.naturalWidth * fit / width;
  const y = (rect.top + rect.height/2 - painting.closest('.result-field').getBoundingClientRect().top
    + (471/1008 - .5) * figure.naturalHeight * fit) / height;
  // Keep all four edges covered when the pose hits its width constraint.
  const zoom = Math.max(x/u, (1-x)/(1-u), y/v, (1-y)/(1-v));
  const dx = (x-.5 - (u-.5)*zoom) * width;
  const dy = (y-.5 - (v-.5)*zoom) * height;
  painting.style.transform = `translate(${dx}px,${dy}px) scale(${zoom})`;
  return {u,v,radius:fit*figure.naturalWidth*.073/(width*zoom),ratio:width/height};
}

function charge(c,front,t,fx,focus) {
  const {u,v,radius,ratio} = focus;
  const {colors,lights} = fx;
  const pulse = .5 - .5*cos(t*tau*2);
  c.save();
  c.globalCompositeOperation = 'lighter';
  // Draw the curving streaks behind the figure, gathering from both sides.
  for (let i=0;i<8;i++) {
    const angle = i*tau/8 + .19*sin(t*tau + i);
    const curve = progress => {
      const a = angle + progress*1.18;
      const d = (1-progress) * (.73 + .18*cos(i*5));
      return [u+d*cos(a),v+d*sin(a)];
    };
    trail(c,curve,((t*1.7+i*.381)%1)*1.35,.003+i%3*.0016,colors[i%2],lights[i%2],.85);
  }
  c.restore();
  if (!front) return;
  // A soft pulse and small inward sparks are confined to the hands.
  front.save();
  front.translate(u,v);
  front.scale(radius,radius*ratio);
  front.globalCompositeOperation = 'lighter';
  const size = 1.65 + .55*pulse;
  front.globalAlpha = .26 + .32*pulse;
  front.drawImage(lights[0],-size,-size,2*size,2*size);
  for (let i=0;i<9;i++) {
    const p = (t*2 + i*.382)%1;
    const a = i*2.4 + p*.72;
    const d = 1.85 - 1.44*p;
    front.globalAlpha = .8*sin(p*Math.PI);
    front.drawImage(lights[1],d*cos(a)-.16,d*sin(a)-.16,.32,.32);
  }
  front.restore();
}

function currents(c,front,t,fx) {
  const {motion,paths,track,colors,lights,particle}=fx;
  const x=track[0]/100, y=track[1]/100;
  const tilt=(track[3]+track[8]-100)*.005;
  const speed=(track[8]-track[3])*.01;
  const energy=(.5-.5*cos(t*tau));
  c.save();
  c.globalCompositeOperation='lighter';
  c.globalAlpha=.38+.27*energy;
  c.drawImage(lights[0],x-.26,y-.085,.52,.17);
  for(let i=0;i<2;i++) {
    const side=i?1:-1;
    const at=paths[i], offset=(t+i*.38+track[6+i]*.019);
    const [px,py]=at(.5+.235*sin(offset*tau));
    c.globalAlpha=.25+.13*cos(t*tau*2+i);
    c.drawImage(lights[i],px-.165,py-.156,.33,.312);
    // Light moves up the exact painted rim, leaving the dark ink intact.
    for (let j=0;j<4;j++){
      const k=(offset*(1.31+.12*j)+j*.251)%1;
      const [gx,gy]=at(k);
      const w=.042+.018*sin(k*11);
      c.globalAlpha=.54*sin(k*Math.PI);
      c.drawImage(lights[j%2],gx-w,gy-.082,w*2,.164);
    }
    if (particle==='lightning'||motion==='storm') {
      bolt(c,at,Math.floor(offset*1.55)*3+i,colors[1],(offset*1.55)%1,.93);
    }
    const f=(offset*1.65)%1.65;
    switch(motion){
      case 'storm':
        trail(c,v=>at(1-v,.075),f,.004,colors[0],lights[0]);
        break;
      case 'rush':
      case 'rays':
      case 'flare': {
        const count=motion==='rays'?6:4;
        for(let j=0;j<count;j++) {
          const a=(j/count)*.41+.04;
          trail(c,v=>[x+side*(a*v+(motion==='flare'?.095*sin(v*4):0))+tilt*v,
            y-v*(motion==='rays'?1-a:.8)],(offset*(1.95+j*.1)+j*.71)%1.84,
            motion==='flare'?.010:.0035,colors[j%2],lights[j%2]);
        }
        break;
      }
      case 'slash':
        for(let j=0;j<3;j++) {
          trail(c,v=>[.5+side*(.58-v*1.16),.23+j*.31+(.72-v)*(.21+speed*.34)],
            (offset*1.74+.08*j)%2.24,j===1?.012:.0045,colors[i],lights[i]);
        }
        break;
      case 'pulse':
        for(let j=0;j<3;j++){
          const age=(offset+j/3)%1;
          const radius=.08+age*.60;
          c.beginPath(); c.ellipse(x,y-age*.55,radius,radius*.17,tilt,.09,tau-.09);
          c.strokeStyle=colors[j%2]; c.globalAlpha=.52*sin(age*Math.PI);
          c.lineWidth=.006*(1-age); c.stroke();
        }
        break;
      case 'wave':
        for(let j=0;j<3;j++){
          trail(c,v=>[.5+side*(.55-v),y-v*.46-.12*j+.095*sin(v*5+tilt*10)],
            (offset*1.25+j*.22)%1.7,.007-j*.001,colors[i],lights[i]);
        }
        break;
      case 'vortex':
      case 'orbit':
      case 'spiral': {
        const spiral=motion==='spiral', spin=motion==='vortex'?-1:1;
        const age=(t+.5*i)%1;
        const a=spin*age*tau*(spiral?2:1);
        const radius=motion==='vortex'?.46-.28*age:.405;
        const cy=spiral?.92-age*.8:.51;
        const curve=v=>{
          const angle=a+v*1.94;
          const x=cos(angle)*radius;
          return [.5+x,cy+sin(angle)*(spiral?.09:radius*.9)-(tilt+.28)*x];
        };
        const fade=motion==='orbit' ? 1 : clamp(Math.min(age,1-age)*9);
        trail(c,curve,.44+.15*cos(t*tau),.0075,colors[i],lights[i],fade);
        break;
      }
      default:
        trail(c,v=>at(v),f,.005,colors[0],lights[1]);
    }
  }
  c.restore();

  // A separate brush pass crosses the lower legs. Side-only foreground
  // glints stay below the neckline even on a compact pose.
  const sweep=(t+track[3]/41)%1;
  const s=track[3]%2===0?1:-1;
  if (front) {
    const base=motion==='orbit'?.84:.80;
    const curve=v=>[.50+s*(v-.5)*1.06,base-.18*v+tilt*.4-.06*sin(4*v+speed)];
    trail(front,curve,sweep*1.57,.0046,colors[1],lights[1]);
  }
}

function mote(c,kind,color,light,spin) {
  if(kind==='bubbles') {
    c.beginPath(); c.arc(0,0,1,0,tau); c.lineWidth=.12;
    c.strokeStyle=color; c.stroke(); c.fillStyle='#fff';
    c.beginPath();c.arc(-.39,-.46,.21,0,tau);c.fill();
  } else if(kind==='petals'){
    c.fillStyle=color; c.beginPath();c.moveTo(0,1.4);c.quadraticCurveTo(-1.5,0,-.3,-1.1);
    c.lineTo(.04,-.7);c.lineTo(.5,-1);c.quadraticCurveTo(1.3,.14,0,1.4);c.fill();
  } else if(kind==='shards'||kind==='stones') {
    c.fillStyle=kind==='stones'?'#121526':'#39344f';c.beginPath();
    c.moveTo(-.9,-.33);c.lineTo(.18,-1.14);c.lineTo(.76,.28);
    c.lineTo(.14,.9);c.lineTo(-.53,.47);c.fill();
    c.fillStyle=color;c.beginPath();c.moveTo(.18,-1.14);c.lineTo(.76,.28);
    c.lineTo(.31,.06);c.lineTo(-.55,-.03);c.fill();
    c.fillStyle='#fffd';c.beginPath();c.moveTo(.18,-1.14);c.lineTo(.7,.21);c.lineTo(.24,-.1);c.fill();
  } else {
    c.drawImage(light,-4,-4,8,8);
    if(kind==='dust')return;
    c.fillStyle='#fffce7';c.beginPath();
    const long=kind==='comets'?8:kind==='stars'?3:1.7;
    c.moveTo(0,-long);c.lineTo(.34,-.37);c.lineTo(kind==='stars'?2:.72,0);
    c.lineTo(.28,.34);c.lineTo(0,long*(1+spin*.24));c.lineTo(-.32,.24);
    c.lineTo(kind==='stars'?-2:-.78,0);c.lineTo(-.29,-.38);c.fill();
  }
}

function renderFrame(c,front,box,time,fx) {
  const {x,y,w,h}=box;
  const {lights,colors,paths,particle,motion,period,fragments}=fx;
  const t=time/period;
  for (const ctx of [c,front]) {
    if (!ctx) continue;
    ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
    ctx.save();ctx.translate(x,y);ctx.scale(w,h);ctx.lineJoin='round';
  }
  if (box.focus) charge(c,front,t,fx,box.focus);
  else currents(c,front,t,fx);
  for (const p of fragments) {
    const phase=(p.offset+t*p.rate)%1;
    const swing=sin(phase*5+p.offset*26);
    const near=p.index<9;
    const kind=p.index<24?particle:'embers';
    const age=kind==='snow'?1-phase:phase;
    const fade=clamp(Math.min(age*7,(1-age)*6));
    let [px,py]=paths[p.side](age,.06*swing+p.lane);
    if (motion==='slash'||kind==='comets')px+=(age-.5)*.45*(p.side?1:-1);
    if (motion==='vortex'||kind==='petals')px+=.082*sin(p.offset*9+age*10);
    const target=near&&front&&py>.55?front:c;
    const crossover=near&&front ? clamp(Math.abs(py-.55)*28) : 1;
    const scale=p.radius*(near?1.5:1);
    target.save();target.translate(px,py);
    target.scale(scale,scale*w/h);
    target.globalAlpha=(.52+.33*sin(t*6+p.index))*fade*crossover;
    target.rotate(p.index<24?phase*4+p.index:swing*.48);
    mote(target,kind,colors[p.tone],lights[p.tone],swing);
    target.restore();
  }
  c.restore();front?.restore();
}

export function startResultEffects(canvas, art = {}) {
  const scene = canvas?.closest('.result-scene') || canvas?.parentElement?.querySelector('.result-scene');
  const ctx = canvas?.getContext('2d');
  if (!scene || !ctx) return () => {};
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const environment = scene.querySelector('.result-environment');
  const figure = art.motion === 'charge' && scene.dataset.style === 'figure'
    ? scene.querySelector('.result-subject') : null;
  const colors = [art.color,art.accent].map(c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#ffd569');
  const track=art.track||fallback;
  const overlay=document.createElement('canvas');
  overlay.className='result-foreground';
  overlay.setAttribute('aria-hidden','true');
  const behind=scene.contains(canvas);
  const front=behind?overlay.getContext('2d'):null;
  if(front) scene.append(overlay);
  const fragments=Array.from({length:80},(_,index)=>{
    const depth=.5+.5*sin(37.5*index+track[index%12]);
    const large=index<24&&['stones','petals','bubbles','shards'].includes(art.particle);
    return {index,offset:(index*.618034+.007*track[(index+1)%12])%1,
      tone:index%3?0:1,side:index%2,lane:depth*.22-.07,
      rate:(.56+.79*depth)*(large?.51:1), radius:large?.005+depth*.007:.0012+.0021*depth};
  });
  const fx={...art,track,period:art.period||3.4,paths:pathsFor(track),colors,
    lights:colors.map(lightSprite),fragments};
  let box, frame, last, seconds=0, stopped=false;
  function tick(now) {
    if(stopped) return;
    if(!canvas.isConnected) return stop();
    if(last!=null) seconds+=Math.min(now-last,64)/1000;
    last=now;
    renderFrame(ctx,front,box,seconds,fx);
    frame=requestAnimationFrame(tick);
  }
  function clear(){
    ctx.clearRect(0,0,canvas.width,canvas.height);
    front?.clearRect(0,0,overlay.width,overlay.height);
  }
  function sync() {
    cancelAnimationFrame(frame);
    last=null;
    if (stopped) return;
    const focus = alignCharge(figure,environment);
    const rect=canvas.getBoundingClientRect(), stage=scene.getBoundingClientRect();
    if(document.hidden||motion.matches||!rect.width||!rect.height||!stage.width||!stage.height) {
      clear();return;
    }
    // Both passes share a resolution cap on high-density mobile displays.
    const scale=Math.min(devicePixelRatio||1,2,Math.sqrt(1600000/(rect.width*rect.height)));
    for(const layer of front?[canvas,overlay]:[canvas]) {
      const width=Math.round(rect.width*scale),height=Math.round(rect.height*scale);
      if(layer.width!==width)layer.width=width;
      if(layer.height!==height)layer.height=height;
    }
    const portrait=getComputedStyle(scene).getPropertyValue('--result-layout').trim()==='tall'||stage.height>stage.width;
    const paint=environment?.getBoundingClientRect();
    if (paint?.width && paint.height && environment.naturalWidth) {
      box={focus,x:(paint.left-rect.left)*scale,y:(paint.top-rect.top)*scale,
        w:paint.width*scale,h:paint.height*scale};
    } else {
      const w=Math.min(stage.height,stage.width*(portrait?1.15:.68));
      const h=stage.height*(portrait?.86:1);
      box={x:(stage.left-rect.left+stage.width*(portrait?.5:.66)-w/2)*scale,
        y:(stage.top-rect.top+stage.height*(portrait?.06:0))*scale,w:w*scale,h:h*scale};
    }
    frame=requestAnimationFrame(tick);
  }
  const observer=globalThis.ResizeObserver&&new ResizeObserver(sync);
  observer?.observe(canvas);observer?.observe(scene);
  if(environment)observer?.observe(environment);
  if(figure)observer?.observe(figure);
  figure?.addEventListener('load',sync);
  environment?.addEventListener('load',sync);
  environment?.addEventListener('error',sync);
  window.addEventListener('resize',sync);
  document.addEventListener('visibilitychange',sync);
  motion.addEventListener('change',sync);
  sync();
  function stop() {
    if(stopped)return;
    stopped=true;cancelAnimationFrame(frame);
    observer?.disconnect();
    figure?.removeEventListener('load',sync);
    environment?.removeEventListener('load',sync);
    environment?.removeEventListener('error',sync);
    window.removeEventListener('resize',sync);
    document.removeEventListener('visibilitychange',sync);
    motion.removeEventListener('change',sync);
    clear();overlay.remove();
  }
  return stop;
}
