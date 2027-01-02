// Live light pass for supplied character art. All geometry uses a 750 x 1000 plane.
function paintSequence(canvas, id, fx, shadeCanvas) {
 const c=canvas.getContext('2d'), tau=2*Math.PI, {cos,sin,PI,hypot,abs}=Math;
 const {hot:[X,Y],sun,tint,style,accent}=fx;
 let seed=1; for(const ch of id)seed=(Math.imul(seed,16777619)^ch.charCodeAt(0))>>>0;
 const rand=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
 const frac=n=>n-Math.floor(n), bell=u=>Math.max(0,sin(u*PI)), peak=(u,k=4)=>Math.pow(.5+.5*cos(tau*u),k);
 const main=id==='goku';
 // Cross-sections of each visible cyan panel from its inner tip to the frame.
 // The silver borders, hair and belt fall outside these hand-traced shapes.
 const tubes=main?[
  [[216,197,223,190],[200,170,215,170],[171,120,193,120],[135,60,167,60],[98,-2,141,-2]],
  [[535,136,536,140],[570,110,570,119],[620,72,620,88],[680,31,680,53],[725,-1,725,27],[752,-22,752,12]],
  [[573,242,575,251],[588,231,588,246],[600,219,600,244],[620,210,620,239],[680,186,680,224],[752,158,752,208]],
  [[585,493,583,507],[600,504,600,532],[611,510,611,545],[622,516,622,561],[660,545,660,598],[700,576,700,637],[752,614,752,690]],
  [[126,602,137,603],[110,635,110,678],[90,666,90,722],[70,708,70,766],[30,776,30,853],[-2,829,-2,919]],
  [[177,318,181,328],[145,330,145,352],[110,349,110,373],[50,376,50,414],[-2,401,-2,450]]
 ].map((sections,i)=>{
   const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
   const at=([x,y,X,Y],s)=>mix([x,y],[X,Y],s);
   function strip(lo,hi){
     const path=new Path2D();
     sections.forEach((q,n)=>{if(n)path.lineTo(...at(q,lo));else path.moveTo(...at(q,lo))});
     for(let n=sections.length-1;n>=0;--n)path.lineTo(...at(sections[n],hi));
     path.closePath();return path;
   }
   const a=at(sections[0],.5),b=at(sections[sections.length-1],.5);
   const d=hypot(b[0]-a[0],b[1]-a[1]);
   return {a,b,full:strip(.005,.995),body:strip(.14,.86),line:strip(.42,.58),
    trace:strip(.22,.26),dist:d,delay:[0,.045,.019,.06,.049,.026][i],point:t=>mix(a,b,t)};
 }):[];
 const dark=shadeCanvas?shadeCanvas.getContext('2d'):null;
 // Two smooth charge fronts per six-second cycle, followed by a smaller echo.
 function lightBeams(u,pulse){
   for(const b of tubes){
     const time=2*u-.44-b.delay;
     const travel=.24+(b.dist-178)*.00042;
     const g=c.createLinearGradient(...b.a,...b.b);
     const shadow=dark&&dark.createLinearGradient(...b.a,...b.b);
     const power=.78+.22*peak(u-.79,3);
     for(let n=0;n<=24;n++){
       const s=n/24,t=time-s*travel;
       const mainFront=peak(t,10),echo=peak(t-.265,25);
       const charge=Math.min(1,power*(.78*mainFront+.29*echo+.20*pulse));
       const crest=peak(t,52);
       g.addColorStop(s,'rgba('+(160+Math.round(91*crest))+',251,255,'+Math.min(.97,.03+.71*charge+.19*crest)+')');
       if(dark)shadow.addColorStop(s,'rgba(6,116,248,'+Math.max(0,.49-.69*charge-.11*pulse)+')');
     }
     if(dark){dark.fillStyle=shadow;dark.fill(b.full)}
     c.fillStyle=g;
     for(const [shape,alpha] of [[b.full,.78],[b.body,.29],[b.line,.54],[b.trace,.34]]){
       c.globalAlpha=alpha;c.fill(shape);
     }
     const lead=frac(time+.16)-.16,q=lead/travel;
     if(q>-.2&&q<1.25){
       const fall=Math.min(1,(q+.2)*4,(1.25-q)*5);
       const [x,y]=b.point(q);
       glow(x,y,43+46*q,'#30dfff',.59*fall*power);
       glow(x,y,18+26*q,'#c6ffff',.41*fall*power);
     }
   }
 }
 const sparks=Array.from({length:112},(_,i)=>({phi:tau*rand(),d:rand()*500+135,age:rand(),speed:1+Math.floor(rand()*3),size:.65+rand()**3*3.1,track:rand()*2-1,phase:rand(),color:i%10===1?accent:i%6?tint:sun}));
 const rays=main?[[115,-15,20],[149,-15,5],[-15,414,21],[-10,450,8],[765,173,28],[765,-14,9],[764,660,27],[761,712,7],[-8,881,25],[-7,765,6],[773,320,3],[663,1004,5],[-9,150,3],[251,-5,3]]:Array.from({length:15},(_,i)=>{const a=rand()*tau;return [X+1100*cos(a),Y+1100*sin(a),i%4?2+rand()*3:9+rand()*12]});
 // Real gaps around the silhouette. No mesh or deformation is applied to the drawings.
 let boundary=new Path2D();
 if(main){
   boundary=new Path2D('M-20 -20 H770 V1020 H-20 Z M 339 87 Q 379 79 427 116 L 432 86 L 466 138 Q 490 99 489 54 Q 537 87 535 140 Q 576 144 612 165 L 561 194 L 607 232 L 562 233 L 583 263 L 536 263 L 544 292 L 503 280 Q 555 350 476 422 Q 541 392 599 422 L 575 436 L 591 476 L 540 464 L 458 508 Q 552 465 616 544 L 581 608 L 546 568 L 488 548 L 514 615 L 560 713 L 558 786 L 602 940 L 597 983 L 576 995 L 522 973 L 456 839 L 391 802 L 300 581 L 256 578 L 251 641 L 188 699 L 150 694 L 152 626 L 73 554 L 68 488 L 99 438 L 178 401 L 280 427 L 245 369 L 220 345 L 171 325 L 176 292 L 264 281 L 282 312 L 309 338 L 341 248 L 314 217 L 292 242 L 247 213 L 213 221 L 224 174 L 284 159 L 335 135 L 363 147 Z');
 }else{
   boundary.rect(-20,-20,790,1040);
   boundary.moveTo(640,467);boundary.ellipse(375,467,265,423,0,0,tau);
 }
 const glowCache=new Map();
 function glow(x,y,r,col,a,ry=r){
   if(a<.005)return;
   if(!glowCache.has(col)){
    const s=document.createElement('canvas');s.width=s.height=160;const j=s.getContext('2d'),g=j.createRadialGradient(80,80,0,80,80,80);
    for(const [p,b] of [[0,'ff'],[.11,'ec'],[.3,'9d'],[.55,'39'],[.78,'0b'],[1,'00']])g.addColorStop(p,col+b);
    j.fillStyle=g;j.fillRect(0,0,160,160);glowCache.set(col,s);
   }
   c.globalAlpha=Math.min(1,a);c.drawImage(glowCache.get(col),x-r,y-ry,r*2,ry*2);
 }
 function swish(x,y,ex,ey,thick,col,a,bend=0){
   const dx=ex-x,dy=ey-y,m=hypot(dx,dy)||1,nx=-dy/m,ny=dx/m;
   const mx=(x+ex)*.5+nx*bend,my=(y+ey)*.5+ny*bend;
   c.globalAlpha=Math.min(1,a);c.fillStyle=col;c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(mx+nx*thick,my+ny*thick,ex,ey);c.quadraticCurveTo(mx-nx*thick,my-ny*thick,x,y);c.fill();
 }
 function diamond(x,y,size,col,fade){
   glow(x,y,size*6,col,fade*.73);
   swish(x-size*2,y+size*.8,x+size*2,y-size*.8,size*.52,'#ffffff',fade);
   swish(x-size*.55,y-size*1.9,x+size*.55,y+size*1.9,size*.7,'#ffffff',fade);
 }
 const curls=main?[[23,157,117,107,193,227],[82,345,90,259,193,268],[223,160,251,96,308,82],[600,247,690,276,518,384],[643,358,710,386,533,492],[619,539,637,663,443,689],[290,590,158,724,394,847],[276,819,331,888,458,891]]:Array.from({length:9},(_,i)=>{const side=i%2?1:-1,y=980-i*103;return [375+side*150,y,375+side*(385+rand()*90),y-47,375+side*260,y-260]});
 const bolts=Array.from({length:9},(_,i)=>{
   const a=i*2.399,rr=180+rand()*155,off=rand();
   return {off,path:Array.from({length:14},(_,j)=>{const r=rr*j/13+37,an=a+(rand()-.5)*.24;return [X+cos(an)*r,Y+sin(an)*r]})}
 });
 // Light the painted streaks individually. Occlusions split a stroke into visible lengths.
 const fan=(fx.paths||[]).map(([x,y,X,Y,w,col],i)=>{
   const length=hypot(X-x,Y-y),nx=(y-Y)/length,ny=(X-x)/length;
   const brush=(width)=>{
     const path=new Path2D();width*=w*.49;
     path.moveTo(x+nx*width*.04,y+ny*width*.04);
     path.lineTo(X+nx*width,Y+ny*width);
     path.lineTo(X-nx*width,Y-ny*width);
     path.lineTo(x-nx*width*.04,y-ny*width*.04);path.closePath();return path;
   };
   // Pull a saturated version of the paint color into the beam between
   // pulses. The colored inset stops short of the thin white borders.
   const rgb=col.slice(1).match(/../g).map(pair=>parseInt(pair,16));
   const floor=Math.min(...rgb),range=Math.max(...rgb)-floor;
   const ink=range<36?tint:'#'+rgb.map(channel=>
     Math.round(28+220*(channel-floor)/range).toString(16).padStart(2,'0')
   ).join('');
   return {x,y,X,Y,w,col,ink,delay:(.12*i+.045*rand())%.28,
     travel:dark ? .24+Math.min(.19,length*.00038) : .35,inset:brush(.78),
     core:brush(.52),edge:brush(1.1),line:brush(.15)};
 });
 const opacity=a=>Math.round(255*Math.max(0,Math.min(1,a))).toString(16).padStart(2,'0');
 function animateFan(u,pulse){
   const phase=fx.beat*u-.44;
   for(const {x,y,X,Y,w,col,ink,delay,travel,edge,inset,core,line} of fan){
     const t=phase-delay;
     const e=frac(t+.13)-.13;
     const shine=c.createLinearGradient(x,y,X,Y);
     const shadow=dark&&dark.createLinearGradient(x,y,X,Y);
     const flash=dark&&c.createLinearGradient(x,y,X,Y);
     const stops=dark?20:12;
     for(let k=0;k<=stops;k++){
        const f=k/stops,local=t-travel*f;
        if(!dark){
          const amp=.08+.68*peak(local,12)+.14*peak(local-.24,28)+.15*pulse;
          shine.addColorStop(f,col+opacity(amp));
          continue;
        }
        const charge=.76*peak(local,10)+.29*peak(local-.265,25)+.15*pulse;
        shine.addColorStop(f,col+opacity(.04+charge));
        flash.addColorStop(f,'#ffffff'+opacity(.87*peak(local,52)+.29*peak(local-.265,62)));
        shadow.addColorStop(f,ink+opacity(.35-.55*charge-.07*pulse));
     }
     if(dark){dark.fillStyle=shadow;dark.fill(inset)}
     c.fillStyle=shine;c.globalAlpha=.77;c.fill(edge);c.globalAlpha=.89;c.fill(core);
     if(flash){c.fillStyle=flash;c.globalAlpha=1;c.fill(line)}
     const s=e/travel;
     if(s>-.1&&s<1.16){
        const m=x+(X-x)*s,n=y+(Y-y)*s,b=Math.max(0,Math.min(1,(s+.1)*5,(1.16-s)*6));
        glow(m,n,23+w*1.22,col,.65*b);glow(m,n,12+w*.4,'#fffaff',.73*b);
        swish(m-(X-x)*.3,n-(Y-y)*.3,m+(X-x)*.28,n+(Y-y)*.28,Math.max(1.3,w*.15),'#ffffff',b*.84);
     }
   }
   for(const [i,[x,y,cx,cy,ex,ey]] of fx.arcs.entries()){
     const t=frac((fx.style==='vortex'?3:2)*u+i*.278+.13),z=bell(t);
     const p=v=>[x*(1-v)**2+2*cx*v*(1-v)+ex*v*v,y*(1-v)**2+2*cy*v*(1-v)+ey*v*v];
     const tail=Math.max(0,t*1.53-.53),head=Math.min(1,t*1.53);
     const [a,b]=p(tail),[d,e]=p(head),[m,n]=p((head+tail)/2);
     const bend=2*((m-(a+d)*.5)*(b-e)+(n-(b+e)*.5)*(d-a))/(hypot(d-a,e-b)||1);
     swish(a,b,d,e,16*z,sun,.44*z,bend);swish(a,b,d,e,4.8*z,'#ffffff',.89*z,bend);glow(d,e,28+12*z,sun,.56*z);
   }
   if(fx.secondary){
     const [a,b]=fx.secondary,q=peak(phase-.3,5);
     glow(a,b,60+40*q,tint,.1+.38*q);diamond(a,b,3+11*q,sun,.17+q*.78);
   }
 }
 return function paint(u){
   u=frac(u);c.setTransform(canvas.width/750,0,0,canvas.height/1000,0,0);c.globalCompositeOperation='source-over';c.clearRect(0,0,750,1000);c.globalCompositeOperation='lighter';
   if(dark){
     dark.setTransform(shadeCanvas.width/750,0,0,shadeCanvas.height/1000,0,0);
     dark.clearRect(0,0,750,1000);
   }
   const pulse=main?peak(u*2-.44,3)*.7+peak(u-.72,16)*.48:peak(u*fx.beat-.44,3)*(.73+.31*peak(u-.72,1));
   const gain=.19+.14*sin(tau*(u*2+.11))+pulse*.76;
   c.save();c.clip(boundary,'evenodd');
   if(main)lightBeams(u,pulse);
   for(let i=0;i<13;i++){
    const a=tau*(i/13+.018*sin(tau*u+i)),x=375+cos(a)*280,y=476+sin(a)*402;
    const amp=peak(u*2-i/13,2);
    glow(x,y,150+amp*75,i%3? tint:sun,(.17+.28*pulse)*amp+.05);
   }
   if(!fan.length)for(let [i,[x,y,w]] of rays.entries()){
     const dx=x-X,dy=y-Y;const t=frac((style==='rush'?5:3)*u+i*.386),dir=i%3===0?t:1-t;
     const px=X+dx*dir,py=Y+dy*dir,heat=bell(t)*(.5+pulse*.55);
     swish(X,Y,x,y,w*2.3,tint,heat*.45);
     swish(px-dx*.27,py-dy*.27,px+dx*.27,py+dy*.27,w*1.17,sun,heat*.75);
     swish(px-dx*.18,py-dy*.18,px+dx*.18,py+dy*.18,Math.max(2,w*.15),'#ffffff',heat);
     glow(px,py,13+w*2,sun,heat*.61);
   }
   if(!fan.length)for(let i=0;i<curls.length;i++){
     const [a,b,d,e,g,h]=curls[i],t=frac(u*(i%3===1?3:2)+i*.742),f=p=>[(1-p)**2*a+2*(1-p)*p*d+p*p*g,(1-p)**2*b+2*(1-p)*p*e+p*p*h];
     let tail=Math.max(0,1.58*t-.58),lead=Math.min(1,1.58*t),[x,y]=f(tail),[ex,ey]=f(lead),[mx,my]=f((tail+lead)*.5);
     let z=bell(t),bend=((mx-(x+ex)/2)*(y-ey)+(my-(y+ey)/2)*(ex-x))*2/(hypot(x-ex,y-ey)||1);
     swish(x,y,ex,ey,18*z,sun,.4*z,bend);swish(x,y,ex,ey,6*z,'#fff',.96*z,bend);glow(ex,ey,46,sun,z*.58);
   }
   if(style==='storm'||style==='surge'||main)for(const {off,path} of bolts){
     const life=frac(u*(main?1:2)+off),energy=life<.092?bell(life/.092):0;
     if(!energy)continue;
     for(let j=1;j<path.length;j++){
       const a=path[j-1],b=path[j],z=energy*bell(j/path.length);
       c.beginPath();c.moveTo(...a);c.lineTo(...b);c.globalAlpha=z*.45;c.lineWidth=7;c.strokeStyle=sun;c.stroke();c.lineWidth=1.8;c.strokeStyle='#fff';c.globalAlpha=z*.82;c.stroke()
     }
   }
   for(let [i,p] of sparks.entries()){
     const t=frac(p.age+u*p.speed),endX=i%2?80:670;
     const spiral=style==='vortex'?3:1;
     function at(t){
       if(i<47||style==='rush'){
         let a=p.phi+(style==='rush'?0:t*spiral*.88),r=38+(1-t)**1.4*(p.d+182);
         return [X+cos(a)*r,Y+sin(a)*r]
       }
       if(i<83)return [endX+p.track*120+sin(t*tau+p.phi)*32,1080-t*1170];
       let a=p.phi+tau*t*(style==='vortex'?1:.58);
       return [375+cos(a)*(320+60*p.track),490+sin(a)*(445+p.track*80)];
     }
     const [x,y]=at(t),[sx,sy]=at(t-.021*p.size),s=p.size,z=bell(t)**.65*(.62+.38*cos((p.phase+t*3)*tau)**2);
     if(i<83)swish(sx,sy,x,y,s*1.45,sun,z*.85);
     glow(x,y,s*6,p.color,z*.78);c.fillStyle='#fff';c.globalAlpha=z;c.beginPath();c.arc(x,y,s,0,tau);c.fill();
     if(i%7===0)diamond(x,y,s*2.7,sun,z);
   }
   c.restore();
   if(fan.length){
     animateFan(u,pulse);
     c.save();c.translate(X,Y);c.scale(fx.intensity,fx.intensity);c.translate(-X,-Y);
   }
   glow(X,Y,110+gain*165,tint,.21+.34*gain);
   glow(X,Y,52+130*gain,sun,.3+.56*gain);
   glow(X,Y,36+66*gain,'#ffffff',.55+.35*gain);
   glow(X,Y,145+240*pulse,sun,.18+.58*pulse,3+pulse*10);
   const radius=main?64:33;
   for(let j=0;j<9;j++){
     const t=frac(u*(2+j%2)+j*.321),ang=(j*.618+u*(j%3+1))*tau,d=radius*(.78+.47*t);
     const x=X+d*cos(ang),y=Y+d*sin(ang),z=bell(t);
     if(main&&(y>294||y<213))continue;
     swish(x,y,X+d*cos(ang-.8),Y+d*sin(ang-.8),3.2*z,'#ffffff',z,-d*.19);
     glow(x,y,15*z+6,sun,.72*z);
   }
   if(main){
     for(const [i,[x,y]] of [[227,212],[248,207],[273,198],[296,231],[204,283],[245,293],[190,306]].entries()){
       let a=peak(3*u+i/7,4);glow(x,y,23,sun,.3*gain+.4*a);if(i%3===0)diamond(x,y,6+3*a,'#77edff',a);
     }
   }
   diamond(X+radius*.77,Y-radius*.5,10+9*pulse,sun,.38+.5*pulse);
   if(fan.length)c.restore();
   c.globalAlpha=1;c.globalCompositeOperation='source-over';
 };
}

// Only the light layers change. One scale for the whole composition avoids
// registration drift on rotation and caps the backing stores on mobile.
export function startPaintingLights(canvas, id, profile, shade) {
  const layers = shade ? [canvas, shade] : [canvas];
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const render = paintSequence(canvas, id, profile, shade);
  let frame, last = null, elapsed = 0, stopped = false;
  function tick(now) {
    if (stopped || !canvas.isConnected) return stop();
    if (last !== null) elapsed = (elapsed + Math.min(80, now - last)) % 6000;
    last = now;
    render(elapsed / 6000);
    frame = requestAnimationFrame(tick);
  }
  function clear() {
    for (const layer of layers) {
      const c = layer.getContext('2d');
      c.resetTransform();
      c.clearRect(0, 0, layer.width, layer.height);
    }
  }
  function sync() {
    cancelAnimationFrame(frame);
    last = null;
    if (stopped || document.hidden || media.matches) return clear();
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return clear();
    const unit = Math.min(362, Math.ceil(rect.width * Math.min(devicePixelRatio || 1, 2) / 3));
    for (const layer of layers) {
      if (layer.width !== 3 * unit) layer.width = 3 * unit;
      if (layer.height !== 4 * unit) layer.height = 4 * unit;
    }
    frame = requestAnimationFrame(tick);
  }
  const resize = new ResizeObserver(sync);
  resize.observe(canvas);
  document.addEventListener('visibilitychange', sync);
  media.addEventListener('change', sync);
  sync();
  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    resize.disconnect();
    document.removeEventListener('visibilitychange', sync);
    media.removeEventListener('change', sync);
    clear();
  }
  return stop;
}
