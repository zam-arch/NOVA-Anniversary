

// Optional BDAE fire/reload playback. Gameplay timers and ammo remain authoritative.
let rocket77=null,rocketCombatEnabled77=false,rocketLightEnabled77=false,rocketFired77=false;
function rocketEligible77(){return active11==='rocket'&&rigEnabled&&!net43.active;}
function rocketClip77(name){return source27.rocket.lab77.clips[name]||source27.rocket.lab76.clips[name];}
function rocketPreview77(){const n=animPreview.startsWith('rocket77:')?animPreview.slice(9):'';return rocketEligible77()&&Object.hasOwn(source27.rocket.lab77.clips,n)?n:'';}
function rocketCombat77(){return rocketEligible77()&&rocketCombatEnabled77&&animPreview==='auto';}
function rocketFireEvent77(){rocketFired77=rocketCombat77();}
function resetRocket77(){rocketFired77=false;if(rocket77){rocket77.name='';rocket77.mode='';rocket77.clock=0;rocket77.left=0;rocket77.active=false;rocket77.blend=null;}}
function disableRocket77(){rocketCombatEnabled77=false;resetRocket77();$('rocketCombat77').textContent='Disparo y recarga cohete EXP: no';if(animPreview.startsWith('rocket77:')){animPreview='auto';$('animPreview').value='auto';}}
function toggleRocket77(){if(!rocketEligible77()){showNotice('EXP: equipa lanzacohetes animado en modo individual');return;}rocketCombatEnabled77=!rocketCombatEnabled77;animPreview='auto';$('animPreview').value='auto';clearRocketLab76();resetRocket77();$('rocketCombat77').textContent='Disparo y recarga cohete EXP: '+(rocketCombatEnabled77?'sí':'no');}
function toggleRocketLight77(){rocketLightEnabled77=!rocketLightEnabled77;$('rocketLight77').textContent='Luz de inspección cohete: '+(rocketLightEnabled77?'sí':'no');}
function initRocket77(){if(rocket77)return rocket77;let offset=0;const bank=source27.rocket.lab76;return rocket77={parts:bank.partNames.map(n=>{const p=source27.rocket.model.parts.find(p=>p.name===n),r={name:n,offset,list:modelGroups({parts:[p]})};offset+=p.count;return r;}),pose:new Float32Array(bank.vertices*3),cache:new Map(),name:'',mode:'',clock:0,left:0,blend:null,active:false};}
function sampleRocket77(dt){const preview=rocketPreview77(),combat=rocketCombat77();if(!preview&&!combat){resetRocket77();return false;}dt=Math.max(0,Number.isFinite(dt)?dt:0);if(shotDelay<=0||reloadLeft>0)rocketFired77=false;const q=initRocket77(),name=preview||(reloadLeft>0?'reload':rocketFired77&&shotDelay>0?'fire':moveSpeed>.25?'walk':'idle'),mode=preview?'preview':'combat';let c=q.cache.get(name);if(!c){const src=rocketClip77(name);c={...src,data:new Float32Array(bytes(src.positions).buffer)};q.cache.set(name,c);}const changed=q.name!==name||q.mode!==mode;
 if(changed){q.blend=q.active&&!preview?q.pose.slice():null;q.shiftFrom87=q.blend?(q.shift87||0):0;q.left=q.blend?.06:0;q.clock=0;q.name=name;q.mode=mode;}else q.clock+=dt*(name==='walk'&&combat?walkRate71(moveSpeed,sprinting68):1);q.active=true;
 let phase=preview?Math.min(q.clock/c.duration,1):name==='reload'?Math.max(0,Math.min(1,1-reloadLeft/Math.max(.001,reloadDuration))):name==='fire'?Math.max(0,Math.min(1,1-shotDelay/.5)):(q.clock%c.duration)/c.duration;
 const f=phase*(c.frames-1),i=Math.floor(f),j=Math.min(c.frames-1,i+1),k=f-i,n=q.pose.length,m=q.blend?Math.max(0,q.left/.06):0;
 // Camera-space recentering follows the same blend as the recovered poses.
 q.shift87=(name==='reload'?Math.sin(Math.PI*phase):0)*(1-m)+(q.shiftFrom87||0)*m;
 for(let x=0;x<n;x++){let v=c.data[i*n+x]*(1-k)+c.data[j*n+x]*k;q.pose[x]=m?q.blend[x]*m+v*(1-m):v;}q.left=Math.max(0,q.left-dt);if(!q.left)q.blend=null;animName=(preview?'LAB 77 · ':'EXP 77 · ')+name;fireAnim=Math.max(0,fireAnim-dt);return true;
}
function withRocketLight77(fn){if(!gl||!rocketLightEnabled77)return fn();gl.uniform1f(loc.rocketLight77,1);try{return fn();}finally{gl.uniform1f(loc.rocketLight77,0);}}
function drawRocket77(w,h){const q=rocket77,e=q.shift87||0,wm=viewMatrix12(w,h,0,-.16*e,.16*e);withRocketLight77(()=>{for(const p of q.parts){const seen=new Set();for(const g of p.list){if(!seen.has(g.v)){seen.add(g.v);for(let i=0;i<g.v.length/9;i++)g.v.set(q.pose.subarray((p.offset+i)*3,(p.offset+i)*3+3),i*9);}if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,g.vbo);gl.bufferSubData(gl.ARRAY_BUFFER,0,g.v);}drawExtra(g,wm,w,h,true);}if(p.name==='Rocket_L-mesh')muzzlePoint13(wm,p.list[0]);}});}