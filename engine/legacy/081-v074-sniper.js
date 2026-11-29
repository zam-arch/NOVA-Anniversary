
function sampleSniperCombat74(dt){
 if(!sniperCombatEnabled74||animPreview!=='auto'||net43.active||!rigEnabled){if(sniperCombatActive74)resetSniperCombat74();return false;}
 dt=Math.max(0,dt);let q=initSniper72(),a=sniperAim75,name,phase,rate=1;
 sniperCombatActive74=true;
 if(reloadLeft>0){
  if(!a.reload){const scoped=a.progress>=.5;a.reload=scoped?(aim27?'aim_relaod_aim':'aim_relaod_idle'):'idle_reload_idle';a.end=a.reload==='aim_relaod_aim'?1:0;a.start=a.zoom;}
  name=a.reload;phase=clamp(1-reloadLeft/Math.max(.001,reloadDuration),0,1);
  // Unzoom for the middle of the reload so the bolt is visible, then restore the endpoint.
  a.zoom=a.start*(1-clamp(phase*5,0,1))+a.end*clamp((phase-.8)*5,0,1);
 }else{
  if(a.reload){a.progress=a.end;a.zoom=a.end;a.reload='';}
  let target=aim27?1:0,old=a.progress;
  a.progress=clamp(a.progress+(target?1:-1)*dt/sniperClip74(target?'aim':'unaim').duration,0,1);
  a.zoom=a.progress*a.progress*(3-2*a.progress);
  if(target||old>0||a.progress>0){name=target?'aim':'unaim';phase=target?a.progress:1-a.progress;}
  else {name=fireAnim>0?'idle':moveSpeed>.25?'run':'idle';rate=name==='run'?clamp(moveSpeed/7,.35,1.35):1;}
 }
 const key='combat75:'+name,c=sniperClip74(name),n=q.pose.length;
 if(q.name!==key){q.blend=q.pose.slice();q.left=.08;q.clock=0;q.name=key;}
 q.clock+=dt*rate;if(phase===undefined)phase=q.clock%c.duration/c.duration;
 const f=clamp(phase,0,1)*(c.frames-1),i=Math.floor(f),j=Math.min(c.frames-1,i+1),k=f-i,m=clamp(q.left/.08,0,1);
 for(let x=0;x<n;x++){let v=c.data[i*n+x]*(1-k)+c.data[j*n+x]*k;q.pose[x]=m?q.blend[x]*m+v*(1-m):v;}
 q.left=Math.max(0,q.left-dt);animName='EXP 75 · '+name;fireAnim=Math.max(0,fireAnim-dt);return true;
}
function toggleSniperCombat74(){if(active11!=='sniper'||net43.active||!rigEnabled){showNotice('EXP: equipa francotirador animado en modo individual');return false;}sniperCombatEnabled74=!sniperCombatEnabled74;resetSniperCombat74();animPreview='auto';$('animPreview').value='auto';clearSniperLab73();$('sniperCombat74').textContent=sniperCombatEnabled74?'Mira y recarga EXP: sí':'Mira y recarga EXP: no';return sniperCombatEnabled74;}
function disableSniperCombat74(){resetSniperCombat74(true);$('sniperCombat74').textContent='Mira y recarga EXP: no';}