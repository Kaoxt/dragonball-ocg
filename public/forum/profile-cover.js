// Keep the source on the device. Upload only the selected region, without image metadata.
export function coverEditor({memberId,coverUrl},post) {
  const current = /^\/api\/covers\/[0-9a-f-]{36}$/.test(coverUrl || '') ? coverUrl : '';
  return {
    id:'profile-cover-dialog', title:'Change cover', saveLabel:'Save cover', memberId,
    fields:`
      <div class="cover-preview">
        ${current?`<img alt="Current profile cover" src="${current}">`:''}
        <canvas width="1800" height="540" tabindex="0" role="img" aria-label="Cover crop preview" aria-describedby="cover-help" hidden></canvas>
      </div>
      <div class="cover-controls" hidden>
        <p id="cover-help">Drag the image or use the arrow keys to position it. The edges may be trimmed on different screens.</p>
        <label class="cover-zoom">Zoom
          <input type="range" min="1" max="4" step="0.01" value="1" id="cover-zoom">
          <output for="cover-zoom">100%</output>
        </label>
      </div>
      <input type="file" aria-label="Cover image" aria-describedby="cover-hint" accept="image/jpeg,image/png,image/webp" autofocus>
      <small id="cover-hint">JPG, PNG or WebP up to 20 MB. Your cover is public.</small>
      <button type="button" data-restore hidden>Use default cover</button>`,
    configure(form,status,save) {
      const canvas=form.querySelector('canvas'), ctx=canvas.getContext('2d');
      const file=form.querySelector('input[type=file]'), zoom=form.querySelector('#cover-zoom');
      const controls=form.querySelector('.cover-controls'), output=form.querySelector('output');
      const restore=form.querySelector('[data-restore]'), original=form.querySelector('.cover-preview img');
      let image=null, sequence=0, reset=false, busy=false, drag=null;
      let x=0, y=0, lastZoom=1;
      function update() {
        if (original) original.hidden=!!image||reset;
        restore.hidden=reset||(!current&&!image);
        save.disabled=busy||!(image||reset);
        controls.hidden=canvas.hidden=!image;
      }
      function clear() {
        sequence++;
        drag=null;
        image?.close?.();
        image=null;
        reset=false;
        status.textContent='';
        zoom.value='1';
        x=y=0;
        update();
      }
      function draw() {
        const {width:w,height:h}=canvas;
        const scale=Math.max(w/image.width,h/image.height)*Number(zoom.value);
        const sw=image.width*scale, sh=image.height*scale;
        const dx=Math.max(0,(sw-w)/2), dy=Math.max(0,(sh-h)/2);
        x=Math.min(dx,Math.max(-dx,x));
        y=Math.min(dy,Math.max(-dy,y));
        ctx.fillStyle='#232325';
        ctx.fillRect(0,0,w,h);
        ctx.imageSmoothingQuality='high';
        ctx.drawImage(image,x-dx,y-dy,sw,sh);
        lastZoom=Number(zoom.value);
        output.value=Math.round(lastZoom*100)+'%';
      }
      file.onchange=async()=>{
        const source=file.files[0];
        clear();
        if (!source) return;
        const request=sequence;
        try {
          if (window.DragonAvatar.validate(source)==='image/gif') throw Error('Choose a JPG, PNG or WebP image.');
          status.textContent='Loading image…';
          const decoded=await window.DragonAvatar.decode(source);
          if (sequence!==request) { decoded.close?.(); return; }
          image=decoded;
          draw();
          update();
          status.textContent='';
        } catch(error) {
          if (request!==sequence) return;
          clear();
          file.value='';
          status.textContent=error.message;
        }
      };
      restore.onclick=()=>{
        clear();
        file.value='';
        reset=!!current;
        if (reset) status.textContent='Save to replace your image with the default cover.';
        update();
      };
      zoom.oninput=()=>{
        if (busy||!image) return;
        const ratio=Number(zoom.value)/lastZoom;
        x*=ratio; y*=ratio;
        draw();
      };
      canvas.onpointerdown=event=>{
        if (busy||!image||event.button!==0||drag) return;
        canvas.setPointerCapture(event.pointerId);
        drag={id:event.pointerId,x,y,left:event.clientX,top:event.clientY,ratio:canvas.width/canvas.getBoundingClientRect().width};
      };
      canvas.onpointermove=event=>{
        if (drag?.id!==event.pointerId) return;
        x=drag.x+(event.clientX-drag.left)*drag.ratio;
        y=drag.y+(event.clientY-drag.top)*drag.ratio;
        draw();
      };
      canvas.onlostpointercapture=()=>{drag=null;};
      canvas.onkeydown=event=>{
        const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
        if (!delta||busy||!image) return;
        event.preventDefault();
        const step=event.shiftKey?50:10;
        x+=delta[0]*step; y+=delta[1]*step;
        draw();
      };
      update();
      return {
        dispose:clear,
        setBusy(value){
          drag=null;
          busy=file.disabled=zoom.disabled=restore.disabled=value;
          update();
        },
        async submit(){
          status.textContent=reset?'Restoring default cover…':'Saving cover…';
          let payload={};
          if (!reset) {
            for (const quality of [.93,.86,.78,.65]) {
              payload=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
              if (payload?.size && payload.size<=900*1024) break;
            }
            if (!payload?.size||payload.type!=='image/jpeg'||payload.size>900*1024) throw Error('Could not prepare the cover. Try another image.');
          }
          if (!form.closest('dialog')?.open) return;
          const path=reset?'/api/auth/cover-remove':'/api/auth/cover';
          const result=await post(path+'?member='+encodeURIComponent(memberId),payload);
          if (reset?result.coverUrl!=='':!result.coverUrl) throw Error('Could not confirm the change. Reload your profile and try again.');
        }
      };
    }
  };
}
