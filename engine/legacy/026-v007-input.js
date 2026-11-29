
function setupTouch07(){
 const f=$('fire');
 c.onpointerdown=e=>{consume(e);if(blockedInput()||drag||e.pointerId===padId||e.pointerId===fireTouch?.id)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY};capture(c,e.pointerId);};
 c.onpointermove=e=>{if(drag?.id!==e.pointerId)return;consume(e);let dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;if(!blockedInput())applyLookDelta(dx,dy);};
 c.onpointerup=c.onpointercancel=c.onlostpointercapture=e=>{if(drag?.id===e.pointerId){drag=null;dropCapture(c,e.pointerId);}};
 pad.onpointerdown=e=>{consume(e);if(blockedInput()||padId!==null)return;clearTouchSprint69();padId=e.pointerId;capture(pad,padId);jmove(e);placeSprint69();};
 pad.onpointermove=e=>{if(e.pointerId===padId){consume(e);if(!blockedInput())jmove(e);else clearTouchSprint69();placeSprint69();}};
 pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{if(e.pointerId===padId){padId=null;joy=[0,0];clearTouchSprint69();sprinting68=false;placeSprint69();$('knob').style.transform='';dropCapture(pad,e.pointerId);}};
 f.onpointerdown=e=>{consume(e);if(blockedInput()||fireTouch||!arenaActive||mode!==1)return;fireTouch={id:e.pointerId,x:e.clientX,y:e.clientY};capture(f,e.pointerId);fireHeld=true;soundReady();fire();};
 f.onpointermove=e=>{if(fireTouch?.id!==e.pointerId)return;consume(e);let dx=e.clientX-fireTouch.x,dy=e.clientY-fireTouch.y;fireTouch.x=e.clientX;fireTouch.y=e.clientY;if(!drag&&!blockedInput())applyLookDelta(dx,dy);};
 f.onpointerup=f.onpointercancel=f.onlostpointercapture=e=>{if(fireTouch?.id===e.pointerId){fireTouch=null;fireHeld=false;dropCapture(f,e.pointerId);}};
 // Long press on the combat surface must never open browser text selection/callout.
 for(let event of ['contextmenu','selectstart','dragstart'])document.addEventListener(event,e=>{if(!e.target.closest?.('#inspectInfo'))consume(e);},true);
 for(let el of [c,pad,f,$('reload'),$('jump')])for(let event of ['touchstart','touchmove','touchend'])el.addEventListener(event,consume,{passive:false});
 // touchend cancellation suppresses synthetic clicks, so actions use pointerdown.
 $('reload').onclick=null;$('reload').onpointerdown=e=>{consume(e);if(!blockedInput()){soundReady();startReload();}};
 $('jump').onpointerdown=e=>{consume(e);if(!blockedInput())requestJump();};
 // Maintain keyboard activation for accessible controls without duplicate touch actions.
 for(let [id,fn] of [['reload',startReload],['jump',requestJump]])$(id).addEventListener('click',e=>{if(e.detail===0&&!blockedInput())fn();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseInputs();});window.addEventListener('pagehide',releaseInputs);window.addEventListener('blur',releaseInputs);
}

// MP2 has original pickups and jump-pad/destination records. Launch dynamics are new.
let mapModels={},jumpPads=[],launch07=null,padCooldown07=0;
function entities07(name){let records=ASSETS.maps[name].entities||[];return records.map(r=>{let e={...r,p:entityPoint(r),cool:0};e.groups=mapModels[e.asset.toLowerCase()]||[];e.matrix=entityTransform(e);if(r.type===54)e.destination=entityPoint({position:r.destination});return e;});}
function configureMap07(name){launch07=null;padCooldown07=0;if(name==='ship_mp2'){let e=entities07(name);pickups=e.filter(x=>x.type===35);jumpPads=e.filter(x=>x.type===54);for(let pad of jumpPads){pad.groups=mapModels['jump_pad_full18.bdae'].slice().sort((a,b)=>Number(a.part==='Object01-mesh')-Number(b.part==='Object01-mesh'));let evidence=ASSETS.mapDetails19.padOrientations.find(x=>x.id===pad.id);if(evidence?.rotate180)pad.matrix=matmul(pad.matrix,rotateY(Math.PI));}}else{jumpPads=[];if(name==='mp_bunker_01')pickups=ASSETS.mapDetails18.bunkerPickups.map(r=>{let e={...r,p:entityPoint(r),cool:0};e.groups=mapModels[e.asset.toLowerCase()]||[];e.matrix=entityTransform(e);return e;});}}
function launchPad07(e){if(mode!==1||launch07||padCooldown07>0)return false;let d=e.destination,y=floorAt(d[0],d[2],d[1]);if(y===null||!canWalk(d[0],d[2],y)){showNotice('Destino no validado');padCooldown07=1;return false;}let to=[d[0],y+eyeHeight,d[2]],from=pos.slice();launch07={from,to,t:0,duration:1.05+Math.min(.6,Math.hypot(to[0]-from[0],to[2]-from[2])/40),id:e.id};velocity=[0,0];jumpOffset=jumpVelocity=0;jumpRequest=false;showNotice('Plataforma de salto · trayectoria experimental');return true;}