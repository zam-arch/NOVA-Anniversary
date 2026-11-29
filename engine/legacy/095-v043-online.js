// Online Arena v0.43: two-player Aurora duel, independent from Vanguard.
const net43={session:null,epoch:0,active:false,seq:0,ack:0,peer:null,peerAt:0,pc:null,dc:null,ice:[],negotiated:false,match:null,seenShots:{},seenLife:0,busy:false,errors:0,transport:'HTTP',remoteDraw:null,rtt:0};
const netOther43=()=>net43.session?.role==='host'?'guest':'host';
const netApi43=async(action,body={})=>{const r=await fetch('/api/v43/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});const b=await r.json();if(!r.ok){const e=Error(b.error||'Error de conexión');e.status=r.status;throw e;}return b;};
const netAuth43=()=>({code:net43.session.code,token:net43.session.token});
function netText43(t){let e=$('netStatus43');if(e)e.textContent=t;}
function netClose43(message='Sin conexión',notify=true){if(p44.mode){p44Close(message,notify);return;}const a=net43.session?netAuth43():null;net43.epoch++;net43.session=null;net43.active=false;net43.busy=false;net43.pc?.close();net43.pc=net43.dc=null;net43.peer=null;net43.match=null;net43.remoteDraw=null;net43.negotiated=false;net43.ice=[];net43.errors=0;net43.transport='HTTP';if($('netHud43'))$('netHud43').hidden=true;if(a&&notify)netApi43('leave',a).catch(()=>{});netText43(message);}
function netMenu43(){let panel=panel17('MULTIJUGADOR · ONLINE','online43');let note=document.createElement('p');note.id='netStatus43';note.setAttribute('role','status');note.textContent='Duelos experimentales de dos jugadores en Estación Aurora. Solo rifle. No hay bots ni Horda en línea todavía.';panel.append(note);if(!/^https?:$/.test(location.protocol)){note.textContent='El juego autónomo es offline. Para online, ejecuta npm start en el ZIP y abre la dirección del servidor Arena.';return;}
 if(net43.session){netRoom43();return;}
 menuButton17(panel,'PARTIDA RÁPIDA','Busca una sala pública o crea una',()=>netEnter43('quick'));
 menuButton17(panel,'CREAR SALA PÚBLICA','Visible en la lista de partidas',()=>netEnter43('create',{public:true}));
 menuButton17(panel,'CREAR SALA PRIVADA','Invitación por código NOVA-#####',()=>netEnter43('create',{public:false}));
 const input=document.createElement('input');input.id='netCode43';input.placeholder='NOVA-12345';input.maxLength=10;input.autocomplete='off';input.setAttribute('aria-label','Código de invitación');input.style.cssText='width:100%;padding:12px;background:#0a2131;color:#d5f6ff;border:1px solid #4c849d;border-radius:8px;box-sizing:border-box';panel.append(input);
 menuButton17(panel,'UNIRSE POR CÓDIGO','Introduce el código del anfitrión',()=>{let code=input.value.trim().toUpperCase();if(/^\d{5}$/.test(code))code='NOVA-'+code;if(!/^NOVA-\d{5}$/.test(code)){netText43('Código inválido. Usa NOVA-12345.');return;}netEnter43('join',{code});});
 menuButton17(panel,'VER SALAS PÚBLICAS','Actualizar lista',async()=>{try{const r=await netApi43('list');const box=$('netList43');if(!box)return;box.replaceChildren();if(!r.rooms.length)box.textContent='No hay salas públicas disponibles.';for(const x of r.rooms)menuButton17(box,x.code,`${x.players}/${x.capacity} · Estación Aurora`,()=>netEnter43('join',{code:x.code}));}catch(e){netText43(e.message);}});
 const list=document.createElement('div');list.id='netList43';panel.append(list);
}
function netRoom43(){let panel=panel17('SALA ONLINE','online43');const info=document.createElement('h3');info.textContent=net43.session.code;info.style.color='#80e7ff';panel.append(info);const note=document.createElement('p');note.id='netStatus43';note.textContent='Esperando al segundo jugador…';panel.append(note);if(net43.session.role==='host'){const b=menuButton17(panel,'INICIAR DUELO','Estación Aurora · 1 contra 1',async()=>{try{await netApi43('start',netAuth43());}catch(e){netText43(e.message);}},true);b.id='netStart43';}else{const p=document.createElement('p');p.textContent='El anfitrión iniciará la partida.';panel.append(p);}menuButton17(panel,'ABANDONAR SALA','Cerrar sesión online',()=>{netClose43();netMenu43();});}
async function netEnter43(action,body={}){if(net43.busy||net43.session)return;net43.busy=true;const epoch=++net43.epoch;try{const s=await netApi43(action,body);if(epoch!==net43.epoch){netApi43('leave',{code:s.code,token:s.token}).catch(()=>{});return;}net43.session=s;net43.seq=net43.ack=0;net43.peer=null;net43.peerAt=0;net43.match=null;net43.seenShots={host:0,guest:0};net43.seenLife=0;netRoom43();netPoll43(epoch);}catch(e){netText43(e.message);}finally{if(epoch===net43.epoch)net43.busy=false;}}
function netValid43(s){return s&&Number.isSafeInteger(s.seq)&&s.seq>=0&&Array.isArray(s.p)&&s.p.length===3&&s.p.every(x=>Number.isFinite(x)&&Math.abs(x)<=250)&&Number.isFinite(s.yaw)&&Number.isFinite(s.pitch)&&Math.abs(s.pitch)<=2&&Number.isSafeInteger(s.shots)&&s.shots>=0;}
function netMatchValid43(m){return m&&['host','guest'].every(k=>m[k]&&Number.isInteger(m[k].hp)&&m[k].hp>=0&&m[k].hp<=100&&Number.isInteger(m[k].score)&&m[k].score>=0&&Number.isInteger(m[k].life)&&m[k].life>=0);}
function netAccept43(s){if(!net43.active||!netValid43(s)||net43.peer&&s.seq<=net43.peer.seq)return;net43.peer=s;net43.peerAt=performance.now();if(net43.session.role==='guest'&&netMatchValid43(s.match)){net43.match=s.match;netApplyHealth43();}}
async function netSignal43(kind,payload){if(net43.session)await netApi43('signal',{...netAuth43(),kind,payload});}
function netChannel43(c){net43.dc=c;c.onopen=()=>{net43.transport='P2P';};c.onclose=()=>{net43.transport='HTTP';};c.onerror=()=>{net43.transport='HTTP';};c.onmessage=e=>{try{if(typeof e.data==='string'&&e.data.length<4096)netAccept43(JSON.parse(e.data));}catch{}};}
function netPeer43(){if(net43.pc||typeof RTCPeerConnection!=='function')return;const pc=new RTCPeerConnection({iceServers:net43.session.iceServers||[]});net43.pc=pc;pc.onicecandidate=e=>{if(e.candidate&&net43.pc===pc)netSignal43('ice',e.candidate.toJSON()).catch(()=>{});};pc.ondatachannel=e=>netChannel43(e.channel);pc.onconnectionstatechange=()=>{if(['failed','disconnected','closed'].includes(pc.connectionState))net43.transport='HTTP';};}
async function netNegotiate43(r){if(r.players!==2)return;if(!net43.negotiated){net43.negotiated=true;netPeer43();if(net43.pc&&net43.session.role==='host'){netChannel43(net43.pc.createDataChannel('arena43',{ordered:false,maxRetransmits:0}));await net43.pc.setLocalDescription(await net43.pc.createOffer());await netSignal43('offer',net43.pc.localDescription.toJSON());}}
 for(const m of r.signals||[]){try{const pc=net43.pc;if(pc){if(m.kind==='offer'||m.kind==='answer'){await pc.setRemoteDescription(m.payload);for(const i of net43.ice)await pc.addIceCandidate(i).catch(()=>{});net43.ice=[];if(m.kind==='offer'){await pc.setLocalDescription(await pc.createAnswer());await netSignal43('answer',pc.localDescription.toJSON());}}else if(m.kind==='ice'){if(pc.remoteDescription)await pc.addIceCandidate(m.payload);else net43.ice.push(m.payload);}}}catch{}net43.ack=m.seq;}}
function netSpawn43(){const host=net43.session.role==='host';pos=[host?-69:69,eyeHeight,0];yaw=host?Math.PI/2:-Math.PI/2;pitch=0;resetMotion();releaseInputs();clip=cap;reserve=initial-cap;reloadLeft=shotDelay=0;}
function netStartGame43(map='aurora37'){if(net43.active)return false;if(!validMap68(map)||!startTraining17(map,'rifle'))return false;net43.active=true;net43.match={host:{hp:100,score:0,life:0},guest:{hp:100,score:0,life:0}};net43.seenShots={host:0,guest:0};net43.seenLife=0;net43.peer=null;net43.remoteDraw=null;targets=[];pickups=[];grenades09=0;shield09=100;if(!p47.mode)netSpawn43();$('netHud43').hidden=false;showNotice('Duelo online experimental · rifle');}
function netApplyHealth43(){let m=net43.match?.[net43.session?.role];if(!m)return;shield09=m.hp;if(m.life!==net43.seenLife){net43.seenLife=m.life;netSpawn43();showNotice('Reaparición');}}
function netLocal43(){return {p:pos.slice(),yaw,pitch,shots,seq:++net43.seq};}
function netHit43(a,b){const d=[Math.sin(a.yaw)*Math.cos(a.pitch),Math.sin(a.pitch),-Math.cos(a.yaw)*Math.cos(a.pitch)];let foot=b.p[1]-eyeHeight;let n=Math.min(...[.42,.88,1.45].map((y,i)=>raySphere(a.p,d,[b.p[0],foot+y,b.p[2]],[.32,.48,.36][i])));return n<Math.min(80,wallHit(a.p,d));}
function netHostTick43(local){if(!net43.match||!net43.peer||performance.now()-net43.peerAt>1800)return;const states={host:local,guest:net43.peer};for(const role of ['host','guest']){const a=states[role],other=role==='host'?'guest':'host',b=states[other];if(a.shots<=net43.seenShots[role])continue;net43.seenShots[role]=a.shots;if(netHit43(a,b)){let m=net43.match[other];m.hp-=25;if(m.hp<=0){m.hp=100;m.life++;net43.match[role].score++;}if(other==='host')hitFlash=.18;}}netApplyHealth43();}
async function netPoll43(epoch){if(epoch!==net43.epoch||!net43.session)return;const began=performance.now();try{let b={...netAuth43(),ack:net43.ack};if(net43.active){let state=netLocal43();if(net43.session.role==='host'){netHostTick43(state);state.match=net43.match;state.p=pos.slice();}b.state=state;if(net43.dc?.readyState==='open'&&net43.dc.bufferedAmount<8192)try{net43.dc.send(JSON.stringify(state));}catch{}}
 const r=await netApi43('sync',b);if(epoch!==net43.epoch)return;net43.errors=0;net43.rtt=Math.round(performance.now()-began);if(r.started&&!net43.active)netStartGame43();if(!net43.active){netText43(`${r.players}/2 jugadores · ${net43.transport==='P2P'?'P2P conectado':'servidor disponible'}`);if($('netStart43'))$('netStart43').disabled=r.players<2;}netAccept43(r.peer);if(net43.active){const m=net43.match;const stale=!net43.peer||performance.now()-net43.peerAt>1800;$('netHud43').textContent=`ONLINE · ${net43.transport==='P2P'?'P2P + respaldo':'RELÉ HTTP'} · ${net43.rtt} ms servidor · ${m.host.score} : ${m.guest.score}${stale?' · esperando rival':''}`;}if(!net43.negotiated||r.signals?.length)await netNegotiate43(r).catch(()=>{});
 }catch(e){if(epoch!==net43.epoch)return;net43.errors++;netText43('Reconectando: '+e.message);if($('netHud43')&&!$('netHud43').hidden)$('netHud43').textContent='ONLINE · reconectando';if(e.status===404||e.status===403||net43.errors>=8){netClose43('Sala cerrada o conexión perdida',false);openMenu17();netMenu43();netText43('Sala cerrada o conexión perdida.');return;}}
 if(epoch===net43.epoch)setTimeout(()=>netPoll43(epoch),Math.max(net43.active?15:150,(net43.active?67:350)-(performance.now()-began)));}
const marine46Data=/*@nap:literal-10@*/0; Object.assign(ASSETS.textures,/*@nap:d-2c8a904ac8fa@*/0);
// v0.46: presentation only. Existing P44 network packets, authority and hitboxes unchanged.
// Original Marine 2 + MP rifle, baked locally from BDAE skeleton and attachment.
const flash48Data=/*@nap:d-c845240e8a0c@*/0; Object.assign(ASSETS.textures,/*@nap:d-1552df57450b@*/0);
// Original local mesh and scale tracks; reconstruct effect at the interpolated rifle muzzle.
// Presentation only. No network packet changes.
function marine49Angle(a,b,dt){const delta=Math.atan2(Math.sin(b-a),Math.cos(b-a));return a+delta*(-Math.expm1(-18*Math.max(0,Math.min(.1,dt))));}
function marine49AudioParams(listener,heading,source,occluded){const dx=source[0]-listener[0],dy=source[1]-listener[1],dz=source[2]-listener[2],d=Math.hypot(dx,dy,dz);return {gain:d>65?0:.34/(1+(d/12)**2)*(occluded?.32:1),pan:Math.max(-1,Math.min(1,(dx*Math.cos(heading)+dz*Math.sin(heading))/Math.max(1,Math.hypot(dx,dz))))};}
function marine49ShotAudio(q){if(muted||!audioCtx||audioCtx.state!=='running')return;const b=audioBuffers[q.shots%2?'sfx_fire1':'sfx_fire2'];if(!b)return;const delta=sub(q.p,pos),dist=Math.hypot(...delta),blocked=dist>.1&&wallHit(pos,delta.map(v=>v/dist))<dist-.4;const a=marine49AudioParams(pos,yaw,q.p,blocked);if(a.gain<.005)return;try{const src=audioCtx.createBufferSource(),g=audioCtx.createGain(),pan=audioCtx.createStereoPanner?.();src.buffer=b;g.gain.value=a.gain;src.connect(g);if(pan){pan.pan.value=a.pan;g.connect(pan);pan.connect(audioCtx.destination);}else g.connect(audioCtx.destination);src.onended=()=>{src.disconnect();g.disconnect();pan?.disconnect();};src.start();}catch{}}
let damage49Until=0;
function damage49Update(){const e=$('damage49');if(e)e.style.opacity=net43.active?String(Math.max(0,Math.min(1,(damage49Until-performance.now())/260))):'0';}

let flash48Groups=null;
function flash48Observe(r,q,at,now){
 if(!Number.isSafeInteger(q.shots)||q.shots<0)return;
 if(r.shotSeen===undefined){r.shotSeen=q.shots;return;}
 if(q.shots>r.shotSeen){r.shotSeen=q.shots;if(now-at>=0&&now-at<=300){r.flashStart=at;if(typeof marine49ShotAudio==='function')marine49ShotAudio(q);}}
}
function flash48Matrix(pose){const m=new Float32Array(16);for(let j=0;j<4;j++){for(let k=0;k<3;k++){for(let i=0;i<4;i++)m[j*4+k]+=pose[flash48Data.anchor.indices[i]*3+k]*flash48Data.anchor.weights[j][i];}}m[15]=1;return m;}
function flash48Draw(r,q,vp,w,h){
 r.flashDrawn=0;const now=performance.now();flash48Observe(r,q,net43.peerAt,now);const age=now-(r.flashStart??-Infinity),c=flash48Data.clips.assult_rifle;
 if(age<0||age>=c.end-c.start||wire)return;
 if(!flash48Groups)flash48Groups=flash48Data.parts.map(p=>({p,groups:modelGroups({parts:[p]})}));
 const a=matmul(vp,flash48Matrix(r.pose[1]));
 for(const {p,groups} of flash48Groups){const s=sampleMapTrack19(flash48Data.tracks[p.node+'-scale'],c.start+age);if(Math.min(...s)<.001)continue;
 const t=p.translation,local=new Float32Array([s[0],0,0,0,0,s[2],0,0,0,0,s[1],0,t[0]*.01,t[2]*.01,-t[1]*.01,1]);for(const g of groups){g.remoteFlash48=true;drawExtra(g,matmul(a,local),w,h);r.flashDrawn++;}}
}

let marine46Groups=null,marine46Remote=null;
const marine46Scale=.008;
function marine46Init(){
 if(marine46Groups)return marine46Groups;
 const a=marine46Data,groups=[modelGroups(a.body),modelGroups(a.gun)],clips={};
 for(const [name,c] of Object.entries(a.clips)){
  const arrays=[c.positions,c.gunPositions].map(x=>{const b=bytes(x);return new DataView(b.buffer,b.byteOffset,b.byteLength)});
  clips[name]={...c,arrays};
 }
 marine46Groups={groups,clips};return marine46Groups;
}
function marine46Select(v,yaw){
 const speed=Math.hypot(v[0],v[2]);if(speed<.28)return 'mp_idle';
 const forward=v[0]*Math.sin(yaw)-v[2]*Math.cos(yaw);
 return forward<-.28&&forward<-speed*.45?'mp_run_back':'mp_run';
}
function marine46Turn(yaw){return -yaw;} // mesh front is -Z, camera forward is +sin(yaw), -cos(yaw).
function marine46Sample(clip,part,phase,dst){
 const count=part===0?marine46Data.vertices:marine46Data.gunVertices;
 const frame=Math.max(0,Math.min(clip.frames-1,phase*(clip.frames-1))),f=Math.floor(frame),j=Math.min(clip.frames-1,f+1),t=frame-f,d=clip.arrays[part];
 for(let i=0;i<count;i++){
  const a=(f*count+i)*12,b=(j*count+i)*12;
  for(let k=0;k<3;k++){const off=[0,8,4][k],x=d.getFloat32(a+off,true),y=d.getFloat32(b+off,true);dst[i*3+k]=(x+(y-x)*t)*marine46Scale*(k===2?-1:1);}
 }
}
function marine46Reset(q){
 const sizes=[marine46Data.vertices,marine46Data.gunVertices];return {seq:q.seq,last:q.p.slice(),at:net43.peerAt,velocity:[0,0,0],clip:'mp_idle',clock:0,blend:1,valid:false,life:net43.match?.[netOther43()]?.life??0,pose:sizes.map(n=>new Float32Array(n*3)),target:sizes.map(n=>new Float32Array(n*3)),from:sizes.map(n=>new Float32Array(n*3))};
}
function netDraw43(m,w,h,dt){if(p47.mode){p47Draw(m,w,h,dt);return;}netDraw46Single(m,w,h,dt);}
function netDraw46Single(m,w,h,dt){
 if(!net43.active||!net43.peer||performance.now()-net43.peerAt>1800){marine46Remote=null;return;}
 const q=net43.peer,life=net43.match?.[netOther43()]?.life??0,old=net43.remoteDraw;
 const reset=!old||Math.hypot(...sub(old,q.p))>8||!marine46Remote||marine46Remote.life!==life;
 if(reset){net43.remoteDraw=q.p.slice();marine46Remote=marine46Reset(q);}else net43.remoteDraw=old.map((v,i)=>v+(q.p[i]-v)*Math.min(1,Math.max(0,dt)*15));
 const r=marine46Remote,library=marine46Init();
 if(q.seq!==r.seq){const elapsed=Math.max(.025,(net43.peerAt-r.at)/1000),delta=sub(q.p,r.last);r.velocity=delta.map(v=>v/elapsed);r.last=q.p.slice();r.at=net43.peerAt;r.seq=q.seq;}
 const name=marine46Select(performance.now()-r.at>300?[0,0,0]:r.velocity,q.yaw);
 if(name!==r.clip){for(let i=0;i<2;i++)r.from[i].set(r.pose[i]);r.clip=name;r.clock=0;r.blend=r.valid?0:1;}
 const clip=library.clips[r.clip];r.clock+=Math.max(0,Math.min(.1,dt));r.blend=Math.min(1,r.blend+Math.max(0,dt)/.12);const phase=(r.clock%clip.duration)/clip.duration;
 for(let part=0;part<2;part++){
  marine46Sample(clip,part,phase,r.target[part]);const pose=r.pose[part],target=r.target[part],from=r.from[part];
  for(let i=0;i<pose.length;i++)pose[i]=r.blend===1?target[i]:from[i]+(target[i]-from[i])*r.blend;
  for(const g of library.groups[part]){for(let i=0;i<g.v.length/9;i++)for(let k=0;k<3;k++)g.v[i*9+k]=pose[i*3+k];if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,g.vbo);gl.bufferSubData(gl.ARRAY_BUFFER,0,g.v);}}
 }
 r.valid=true;r.displayYaw=Number.isFinite(r.displayYaw)?marine49Angle(r.displayYaw,q.yaw,dt):q.yaw;const p=net43.remoteDraw,base=matmul(translation(p[0],p[1]-eyeHeight,p[2]),rotateY(marine46Turn(r.displayYaw)));const vp=matmul(m,base);
 for(const part of library.groups)for(const g of part)drawExtra(g,vp,w,h);
 flash48Draw(r,q,vp,w,h);
}

function setupOnline43(){const damage=document.createElement('div');damage.id='damage49';damage.setAttribute('aria-hidden','true');damage.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:15;opacity:0;box-shadow:inset 0 0 52px 12px #ed2020b0';document.body.append(damage);let e=document.createElement('div');e.id='netHud43';e.hidden=true;e.style.cssText='position:fixed;top:5px;left:50%;transform:translateX(-50%);z-index:22;pointer-events:none;background:#071c2be0;color:#8defff;border:1px solid #3a879c;border-radius:7px;padding:5px 10px;font:600 12px system-ui;max-width:60vw;text-align:center';document.body.append(e);const button=Array.from(document.querySelectorAll('.modeCard17')).find(b=>b.querySelector('b')?.textContent==='MULTIJUGADOR');if(button){button.onclick=p47Menu;button.querySelector('i').textContent='ONLINE P2P';}window.addEventListener('pagehide',()=>{if(p44.mode){p44Close();return;}if(net43.session){const a=netAuth43();try{navigator.sendBeacon('/api/v43/leave',new Blob([JSON.stringify(a)],{type:'application/json'}));}catch{}}});}

// Arena 0.44: private two-player WebRTC rooms via public PeerJS Cloud.
// No game data uses Node, MQTT, or PeerServer in this mode.
const P44_VERSION='arena-044-duel-1',P44_PREFIX='nova-arena-v044-',P44_CDN='https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js';