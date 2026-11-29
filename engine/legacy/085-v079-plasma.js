

// Optional experimental combat playback; the original gameplay remains authoritative.
let plasma79=null,plasmaCombatEnabled79=false,plasmaFired79=false;
function plasmaEligible79(){return active11==='plasma'&&rigEnabled&&!net43.active;}
function plasmaCombat79(){return plasmaEligible79()&&plasmaCombatEnabled79&&animPreview==='auto';}
function resetPlasma79(){plasmaFired79=false;if(plasma79){plasma79.active=false;plasma79.name='';plasma79.clock=0;plasma79.blend=null;plasma79.left=0;}}
function disablePlasma79(){plasmaCombatEnabled79=false;resetPlasma79();$('plasmaCombat79').textContent='Plasma animado EXP: no';}
function togglePlasma79(){if(!plasmaEligible79()){showNotice('EXP: equipa plasma animado en modo individual');return;}plasmaCombatEnabled79=!plasmaCombatEnabled79;animPreview='auto';$('animPreview').value='auto';clearPlasma78();resetPlasma79();$('plasmaCombat79').textContent='Plasma animado EXP: '+(plasmaCombatEnabled79?'sí':'no');}
function plasmaFireEvent79(){plasmaFired79=plasmaCombat79();}
function initPlasma79(){if(plasma79)return plasma79;const bank=source27.plasma.lab78;let offset=0;return plasma79={parts:bank.partNames.map(n=>{const p=source27.plasma.model.parts.find(x=>x.name===n);const r={name:n,offset,list:modelGroups({parts:[p]})};offset+=p.count;return r;}),pose:new Float32Array(bank.vertices*3),cache:new Map(),name:'',clock:0,active:false,blend:null,left:0};}
function samplePlasma79(dt){if(!plasmaCombat79()){resetPlasma79();return false;}dt=Math.max(0,Number.isFinite(dt)?dt:0);if(shotDelay<=0)plasmaFired79=false;const q=initPlasma79(),name=plasmaFired79&&shotDelay>0?'fire':moveSpeed>.25?'walk':'idle';let c=q.cache.get(name);if(!c){const src=source27.plasma.lab78.clips[name];c={...src,data:new Float32Array(bytes(src.positions).buffer)};q.cache.set(name,c);}
 if(q.name!==name){q.blend=q.active?q.pose.slice():null;q.left=q.blend?.045:0;q.clock=0;q.name=name;}else q.clock+=dt*(name==='walk'?walkRate71(moveSpeed,sprinting68):1);q.active=true;
 const phase=name==='fire'?Math.max(0,Math.min(1,1-shotDelay/.20)):(q.clock%c.duration)/c.duration,f=phase*(c.frames-1),i=Math.floor(f),j=Math.min(c.frames-1,i+1),k=f-i,n=q.pose.length,m=q.blend?Math.max(0,q.left/.045):0;
 for(let x=0;x<n;x++){const v=c.data[i*n+x]*(1-k)+c.data[j*n+x]*k;q.pose[x]=m?q.blend[x]*m+v*(1-m):v;}q.left=Math.max(0,q.left-dt);if(!q.left)q.blend=null;animName='EXP 79 · '+name;fireAnim=Math.max(0,fireAnim-dt);return true;}
function drawPlasma79(w,h){drawPlasma78(w,h,plasma79);if(flash&&muzzle13){$('flash').style.left=muzzle13[0]*100+'%';$('flash').style.top=muzzle13[1]*100+'%';}}