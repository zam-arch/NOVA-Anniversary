
/* Offline resource catalog; no combat/runtime changes. */
const audioData107=/*@nap:literal-20@*/0;
/* One player per resource panel. No audio in combat; all previews embedded. */
function audioPanel107(box){
 const panel=document.createElement('section');panel.id='audioPanel107';panel.style.cssText='background:#10283b;border:1px solid #41677b;padding:9px;min-width:0';panel.hidden=true;
 const status=document.createElement('p');status.id='audioStatus107';status.setAttribute('aria-live','polite');status.textContent='Selecciona un sonido.';
 const audio=document.createElement('audio');audio.id='audioPlayer107';audio.controls=true;audio.preload='none';audio.style.cssText='display:block;width:100%;max-width:480px;margin-top:6px';panel.append(status,audio);box.append(panel);
 let seq=0;
 function stop(){seq++;audio.pause();if(audio.hasAttribute('src')){audio.removeAttribute('src');audio.load();}status.textContent='Selecciona un sonido.';}
 const menu=document.getElementById('mainMenu17'),sub=document.getElementById('subMenu17');const observer=new MutationObserver(()=>{if(!panel.isConnected){stop();observer.disconnect();document.removeEventListener('visibilitychange',hide);}else if((menu.hidden||sub.hidden)&&audio.hasAttribute('src'))stop();});observer.observe(box,{childList:true});observer.observe(menu,{attributes:true,attributeFilter:['hidden']});observer.observe(sub,{attributes:true,attributeFilter:['hidden']});
 function hide(){if(document.hidden)stop();}document.addEventListener('visibilitychange',hide);
 // panel17 replaces children of subBody17 (box); observe that same element.
 function add(card,x){const clip=audioData107.clips[x.sha256];const note=document.createElement('small');note.style.display='block';note.textContent=clip?.status==='partial'?'Muestras recuperadas; cabecera discrepante':clip?.status==='decoded'?'PCM verificado':'Sin decodificar';card.append(note);const b=document.createElement('button');b.type='button';b.textContent='Escuchar';b.disabled=!clip?.preview;b.style.cssText='margin-top:6px;width:100%;min-height:36px';b.onclick=()=>{stop();const token=seq;status.textContent=x.path.split('/').pop()+' · '+clip.previewSeconds.toFixed(2)+' s'+(clip.status==='partial'?' · parcial':'');audio.src=clip.preview;audio.play().catch(()=>{if(seq===token)status.textContent+=' · Pulsa reproducir en el control de audio.';});};card.append(b);}
 return {panel,stop,add};
}