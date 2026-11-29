
let showProps20=true;
function bunkerProps20(){if(!showProps20||currentMap!=='mp_bunker_01')return [];return ASSETS.mapDetails20.bunkerProps.map(r=>{let e={...r,p:entityPoint(r)};e.groups=mapModels[(r.model+'.bdae').toLowerCase()]||[];e.matrix=entityTransform(e);return e;});}
function drawBunkerProps20(m,w,h){for(let e of bunkerProps20())for(let g of e.groups)drawExtra(g,matmul(m,e.matrix),w,h);}
function worldPass20(m,w,h){
 const pending=[];
 function entity(g,model){if(isHidden(g))return;const matrix=matmul(m,model);if(blended12(g))pending.push({g,matrix,center:pointMatrix(model,g.center||[0,0,0]),world:false});else drawExtra(g,matrix,w,h);}
 for(let e of jumpPads)for(let g of e.groups)entity(g,e.matrix);
 if(doorPreview)for(let e of doors)for(let g of e.groups)if(!entityHidden(e,g))entity(g,doorMatrix(e,g));
 for(let e of pickups)if(!e.cool){let v=pickupVisual66(e);for(let g of v.groups)entity(g,v.matrix);}
 for(let e of bunkerProps20())for(let g of e.groups)entity(g,e.matrix);
 if(previewPortals19&&currentMap==='mp_bunker_01')for(let r of ASSETS.mapDetails18.portalCandidates){let e={...r,p:entityPoint(r)};for(let g of mapModels['portal_respawn_recovered19.bdae']||[])if(g.part!=='shadow01-mesh')entity(g,entityTransform(e));}
 if(arenaActive&&mode===1)for(let t of targets)if(!t.cool)for(const e of hordeVisual26(t))entity(e.g,e.matrix);
 for(let g of groups)if(!isHidden(g)&&blended12(g))pending.push({g,matrix:m,center:g.center,world:true});
 pending.sort((a,b)=>Number(effectiveKind(a.g)===2)-Number(effectiveKind(b.g)===2)||Math.hypot(...sub(b.center,pos))-Math.hypot(...sub(a.center,pos)));
 for(let e of pending)if(e.world)drawWorldGroup(e.g,e.matrix);else drawExtra(e.g,e.matrix,w,h);
 setMaterial(0);if(arenaActive&&mode===1){drawRockets27(m,w,h);grenadeDraw65(m,w,h);gl.clear(gl.DEPTH_BUFFER_BIT);drawViewWeapon(w,h);}
}
function drawArena(m,w,h){if(!gl||!mapFix20||wire||!textured||!materialFix)drawBunkerProps20(m,w,h);worldPass12(m,w,h);}
$('fire').onpointerdown=e=>{if(!arenaActive||mode!==1)return;$('fire').setPointerCapture(e.pointerId);fireHeld=true;soundReady();fire();};$('fire').onpointerup=$('fire').onpointercancel=$('fire').onlostpointercapture=()=>fireHeld=false;$('reload').onclick=()=>{soundReady();startReload()};$('spawnBtn').onclick=()=>{if(mode!==1)setMode(1);nextSpawn();};$('training').onclick=()=>{releaseInputs();arenaActive=!arenaActive;fireHeld=false;$('training').textContent=arenaActive?'Entrenamiento':'Explorar';$('combat').style.display=arenaActive&&mode===1?'grid':'none';$('fire').style.display=$('reload').style.display=$('jump').style.display=arenaActive&&mode===1?'block':'none';if(arenaActive)chooseTargets();};$('doorsBtn').onclick=()=>{doorPreview=!doorPreview;$('doorsBtn').classList.toggle('active',doorPreview);};$('sound').onclick=()=>{muted=!muted;$('sound').textContent=muted?'Sonido: no':'Sonido: sí';if(!muted)soundReady();};$('resetRound').onclick=()=>{resetArena();showNotice('Entrenamiento reiniciado');};window.addEventListener('blur',()=>fireHeld=false);window.addEventListener('keydown',e=>{if(e.code==='KeyR'&&!e.repeat)startReload();if(e.code==='Space'){e.preventDefault();soundReady();}});document.addEventListener('visibilitychange',()=>{if(document.hidden){fireHeld=false;keys={};}});

$('debugBtn').onclick=()=>{releaseInputs();$('debugPanel').classList.toggle('open');if(!$('debugPanel').classList.contains('open'))leaveDrone80();};// Camera and weapon preview configuration. Original animation data is experimental.
const rig=arena.rig,rigFrames=Object.fromEntries(Object.entries(rig.clips).map(([n,c])=>[n,{...c,data:new Float32Array(bytes(c.positions).buffer)}]));
let handGroups=[],rigEnabled=true,animName='idle',animClock=0,fireAnim=0,moveSpeed=0,velocity=[0,0],jumpOffset=0,jumpVelocity=0,groundY=0,jumpRequest=false,worldFov=60,lookSensitivity=1,eyeHeight=1.65,weaponOffsetX=.25,weaponOffsetY=-.27,weaponDistance=.80,renderScale=1.5,weaponFov=43,weaponYaw=.22,weaponPitch=.20,legacyPose=false,animPreview='auto',lastAnim='',rigPose=null,blendFrom=null,blendTime=0;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function initFidelity(){handGroups=modelGroups({parts:[rig.hands]});rigPose=new Float32Array((rig.rifleCount+rig.handCount)*3);}
function resetMotion(){resetSprint68();airborne08=false;fallStart08=0;velocity=[0,0];moveSpeed=0;jumpOffset=jumpVelocity=0;jumpRequest=false;groundY=floorAt(pos[0],pos[2],pos[1]-eyeHeight)??(pos[1]-eyeHeight);animClock=0;fireAnim=0;lastAnim='';}
function requestJump(){if(menuActive17)return false;if(mode!==1||launch07)return;if(!airborne08&&jumpVelocity===0)jumpRequest=true;else if(jumpBoost09>0&&!extraJump09){extraJump09=true;jumpVelocity=4.5;playSound("sfx_mc_jump_1");}}