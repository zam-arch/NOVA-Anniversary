
function updateScope88(){
 const wrap=$('scope88'),btn=$('scopeExit88'),label=$('scopeRange88');if(!wrap)return;
 const s=scopeState88(),exit=s.on&&aim27;
 wrap.style.setProperty('--scope-alpha',String(s.alpha.toFixed(3)));
 wrap.classList.toggle('active',s.on);wrap.setAttribute('aria-hidden',String(!s.on));
 document.body.classList.toggle('scope90active',s.on);document.body.classList.toggle('scope90exit',exit);
 btn.hidden=!exit;
 const input=$('scopeZoom97');if(input){input.disabled=!exit||reloadLeft>0;input.value=String(scopeMagnification97);input.setAttribute('aria-valuetext',scopeMagnification97+' aumentos');}
 if(s.on){const t=scopeRangeText88();if(label.textContent!==t)label.textContent=t;const mag=Math.tan(worldFov*Math.PI/360)/Math.tan(sniperWorldFov75()*Math.PI/360),z='×'+mag.toFixed(1);if($('scopeMag90').textContent!==z)$('scopeMag90').textContent=z;}
 else{rangeCache90.at=-Infinity;if(label.textContent)label.textContent='';}
}

function render(t){let dt=Math.min(.05,(t-last)/1000||0);last=t;pollPad24(dt);if(menuActive17){updateScope88();requestAnimationFrame(render);return;}updateEffects13(dt);updateMotion(dt);updateArena(dt);if(arenaActive&&mode===1)sampleRig(dt);let w=Math.max(1,Math.round(c.clientWidth*Math.min(devicePixelRatio,gl?renderScale:1))),h=Math.max(1,Math.round(c.clientHeight*Math.min(devicePixelRatio,gl?renderScale:1)));if(c.width!==w||c.height!==h){c.width=w;c.height=h;}let eye=mode?pos:add(target,[Math.sin(yaw)*Math.cos(pitch)*dist,Math.sin(pitch)*dist,Math.cos(yaw)*Math.cos(pitch)*dist]),ctr=mode?add(pos,[Math.sin(yaw)*Math.cos(cameraPitch13()),Math.sin(cameraPitch13()),-Math.cos(yaw)*Math.cos(cameraPitch13())]):target,m=matmul(currentMap==="mp_bunker_01"&&depthBunker19?perspective(w/h,sniperWorldFov75(),.10,180):perspective(w/h,sniperWorldFov75()),look(eye,ctr));if(gl){gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(p);projection35(w,h);gl.uniformMatrix4fv(loc.vp,false,m);gl.uniform1i(loc.flipV,flip);gl.uniform1i(loc.useTex,textured);gl.uniform1i(loc.line,wire);for(let g of groups){if(isHidden(g)||(!wire&&blended12(g)))continue;drawWorldGroup(g,m,wire);}}else if(ctx){ctx.fillStyle='#091a29';ctx.fillRect(0,0,w,h);let tris=[];for(let g of groups)if(!isHidden(g))for(let i=0;i<g.ind.length;i+=3){let ids=[g.ind[i],g.ind[i+1],g.ind[i+2]],p=clipProject(g.v,ids,m,w,h);if(!p)continue;let color=ids.reduce((a,j)=>a.map((x,k)=>x+g.v[j*9+5+k]/3),[0,0,0]);tris.push({p,z:p.reduce((s,v)=>s+v[2],0)/p.length,color});}tris.sort((a,b)=>b.z-a.z);for(let tr of tris){let [a,...rest]=tr.p;ctx.beginPath();ctx.moveTo(a[0],a[1]);for(let q of rest)ctx.lineTo(q[0],q[1]);ctx.closePath();ctx.fillStyle=`rgb(${tr.color.map(v=>Math.round(40+v*120)).join(',')})`;if(!wire)ctx.fill();ctx.strokeStyle=wire?'#62bad5':'#2a5269';ctx.lineWidth=.6;ctx.stroke();}}netDraw43(m,w,h,dt);drawArena(m,w,h);drawEffects13(m);if(frame%6===0){minimap();updateFovReadout(w/h);}updateScope88();frame++;requestAnimationFrame(render);}
c.onpointerdown=e=>{if($('debugPanel').classList.contains('open'))return;if(!drag){drag={id:e.pointerId,x:e.clientX,y:e.clientY};c.setPointerCapture(e.pointerId);}};c.onpointermove=e=>{if(drag?.id!==e.pointerId)return;let dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;let k=lookSensitivity*1.9/Math.max(240,c.clientHeight);yaw+=dx*k*(mode?1:-1);pitch=Math.max(-1.40,Math.min(1.40,pitch-dy*k));};c.onpointerup=c.onpointercancel=c.onlostpointercapture=e=>{if(drag?.id===e.pointerId)drag=null;};c.onwheel=e=>{e.preventDefault();dist=Math.max(2,Math.min(260,dist+e.deltaY*.12));};let pad=$('pad');function jmove(e){let r=pad.getBoundingClientRect(),x=(e.clientX-r.left-r.width/2)/(r.width*.35),y=(e.clientY-r.top-r.height/2)/(r.height*.35),d=Math.max(1,Math.hypot(x,y));joy=[x/d,y/d];updateSprintGesture69(e,r);$('knob').style.transform=`translate(${joy[0]*pad.clientWidth*.28}px,${joy[1]*pad.clientHeight*.28}px)`;}pad.onpointerdown=e=>{if(padId!==null)return;padId=e.pointerId;pad.setPointerCapture(padId);jmove(e);};pad.onpointermove=e=>{if(e.pointerId===padId)jmove(e);};pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{if(e.pointerId===padId){padId=null;joy=[0,0];$('knob').style.transform='';}};onkeydown=e=>keys[e.code]=true;onkeyup=e=>keys[e.code]=false;onblur=()=>{keys={};joy=[0,0];padId=null;drag=null;$('knob').style.transform='';};function setMode(m){if(m!==1)aim27=false;releaseInputs();launch07=null;joy=[0,0];padId=null;drag=null;keys={};$('knob').style.transform='';mode=m;$('mode').textContent=['Ir a caminar','Ir a vuelo','Ir a órbita'][mode];$('sector').textContent=['ÓRBITA','CAMINAR','VUELO'][mode];pad.style.display=mode?'block':'none';$('cross').style.display=mode?'block':'none';$('up').disabled=$('down').disabled=mode===1;reset();fireHeld=false;reloadLeft=0;$('combat').style.display=arenaActive&&mode===1?'grid':'none';$('fire').style.display=$('reload').style.display=$('jump').style.display=arenaActive&&mode===1?'block':'none';if(mode===1)chooseTargets();} $('mode').onclick=()=>setMode((mode+1)%3);$('mapBtn').onclick=()=>{$('map').style.display=$('map').style.display==='none'?'block':'none';$('mapBtn').classList.toggle('active',$('map').style.display!=='none');};$('minus').onclick=()=>dist=Math.min(260,dist*1.2);$('plus').onclick=()=>dist=Math.max(2,dist/1.2);$('up').onclick=()=>{if(mode===2)pos[1]+=1;else if(!mode)target[1]+=1;};$('down').onclick=()=>{if(mode===2)pos[1]-=1;else if(!mode)target[1]-=1;};$('reset').onclick=reset;for(let [id,fn] of [['wire',()=>wire=!wire],['tex',()=>textured=!textured],['flip',()=>flip=!flip]])$(id).onclick=()=>$(id).classList.toggle('active',fn());$('galleryBtn').onclick=()=>{let el=$('gallery');el.style.display=el.style.display==='block'?'none':'block';if(!el.children.length)for(let name of Object.keys(ASSETS.textures)){let d=document.createElement('div'),im=new Image();im.src=image(name);d.append(im,document.createTextNode(name));el.append(d);}};// Independent gameplay prototype. All combat is fictional local simulation.
Object.assign(ASSETS.arena.audio,/*@nap:d-5c21869abe60@*/0);
// Original PCM sound effects; events and spatial mix are Arena reconstructions.
function fiend62Event(t,event){
 if(!horde25.active||!t||!Array.isArray(t.p)||!t.p.every(Number.isFinite))return false;
 const state=t.audio62||(t.audio62={aggro:false,presence:false,dead:false,hurtAt:-Infinity,hurtIndex:0});
 if(state.dead)return false;
 let key;
 if(event==='death'){state.dead=true;key='dies';}
 else if(event==='hurt'){if(gameTime-state.hurtAt<.28)return false;state.hurtAt=gameTime;key='hurt_'+(1+state.hurtIndex++%3);}
 else if(event==='aggro'||event==='presence'){if(state[event])return false;state[event]=true;key=event;}
 else if(event==='impact')key='claw_hit';else return false;
 return fiend62Play('sfx_fiend_'+key,t.p);
}
function fiend62Damage(t){return fiend62Event(t,t.hp<=0?'death':'hurt');}
function fiend62Play(key,source){
 if(muted||!audioCtx||audioCtx.state!=='running'||!audioBuffers[key])return false;
 const delta=sub(source,pos),dist=Math.hypot(...delta),blocked=dist>.1&&wallHit(pos,delta.map(v=>v/dist))<dist-.4;
 const mix=marine49AudioParams(pos,yaw,source,blocked);
 if(mix.gain<.005)return false;
 // Cap active voices; never let dozens of simultaneous enemies clip the mix.
 if((fiend62Play.active||0)>=8)return false;
 let src,g,pan;
 try{
  src=audioCtx.createBufferSource();g=audioCtx.createGain();pan=audioCtx.createStereoPanner?.();src.buffer=audioBuffers[key];g.gain.value=mix.gain*.8;
  src.connect(g);if(pan){pan.pan.value=mix.pan;g.connect(pan);pan.connect(audioCtx.destination);}else g.connect(audioCtx.destination);
  fiend62Play.active=(fiend62Play.active||0)+1;
  src.onended=()=>{fiend62Play.active=Math.max(0,(fiend62Play.active||0)-1);src.disconnect();g.disconnect();pan?.disconnect();};
  try{src.start();}catch(e){src.onended();return false;}
  return true;
 }catch(e){src?.disconnect();g?.disconnect();pan?.disconnect();return false;}
}

Object.assign(ASSETS.arena.audio,/*@nap:d-48417a0bfa26@*/0);
ASSETS.textures["plasma63/original.png"]=/*@nap:d-0bd5c69c130f@*/0;
ASSETS.arena.effects13.sprites["plasma_blast_01.tga"]={key:"plasma63/original.png"};