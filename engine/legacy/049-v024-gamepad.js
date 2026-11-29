

let pad24={index:null,id:'',x:0,y:0,fire:false,armed:false,prev:[],status:'Sin mando',scope:''};
function clearPad24(){pad24.x=pad24.y=0;pad24.fire=false;pad24.armed=false;}
function axis24(a,b){a=Number.isFinite(a)?a:0;b=Number.isFinite(b)?b:0;let m=Math.hypot(a,b);if(m<=.18)return [0,0];let gain=Math.min(1,(m-.18)/.82)/m;return [a*gain,b*gain];}
function pollPad24(dt){
 let raw=rawPads36(),calibrating=!!padCapture36;updatePadDiag36(raw);if(calibrating){clearPad24();return;}let list=raw.filter(p=>p.mapping==='standard'||padProfile36==='raw');
 let p=list.find(p=>p.index===pad24.index)||list[0];
 if(!p){clearPad24();pad24.index=null;pad24.id='';pad24.prev=[];pad24.scope='';pad24.status=raw.length?'Mando detectado: activa perfil manual en Ajustes':'Sin mando detectado';return;}
 let read=padRead36(p),buttons=read.buttons,edge=i=>!!buttons[i]&&!pad24.prev[i];
 let [x,y]=axis24(read.axes[0],read.axes[1]),[rx,ry]=axis24(read.axes[2],read.axes[3]);
 let scope=menuActive17?'menu':hordeFinished25()?'result':blockedInput()||hudEdit10||document.body.classList.contains('weaponOpen')?'pause':'game';
 if(p.index!==pad24.index||p.id!==pad24.id||scope!==pad24.scope){clearPad24();pad24.index=p.index;pad24.id=p.id;pad24.scope=scope;pad24.prev=buttons;}
 pad24.status='Conectado: '+p.id;
 if(document.hidden||!document.hasFocus()){clearPad24();pad24.prev=buttons;return;}
 if(!pad24.armed){if(!buttons.some(Boolean)&&!x&&!y&&!rx&&!ry)pad24.armed=true;pad24.prev=buttons;return;}
 if(scope==='result'){if(edge(0))$('hordeRetry25').click();if(edge(1))$('hordeMenu25').click();}else if(scope==='menu'){
  let root=$('subMenu17').hidden?$('mainMenu17'):$('subMenu17');let items=Array.from(root.querySelectorAll('button:not(:disabled)')).filter(b=>b.getClientRects().length);let i=items.indexOf(document.activeElement);
  if(edge(12)||edge(14))items[(i<=0?items.length:i)-1]?.focus();
  if(edge(13)||edge(15))items[(i+1)%items.length]?.focus();
  if(edge(0)){if(i<0)items[0]?.click();else items[i]?.click();}
  if(edge(1)&&!$('subMenu17').hidden)$('back17').click();
 }else if(scope==='pause'){
  if(edge(9)&&!hudEdit10&&!document.body.classList.contains('weaponOpen'))$('pause06').click();
 }else{
  pad24.x=x;pad24.y=y;pad24.fire=!!buttons[7];
  const aimScale=scopeSensitivity91();yaw+=rx*dt*2.65*lookSensitivity*aimScale;pitch=clamp(pitch-ry*dt*2.0*lookSensitivity*aimScale,-1.40,1.40);
  if(edge(10))toggleSprint68();if(edge(0))requestJump();if(edge(2)){soundReady();startReload();}
  if(edge(7))soundReady();
  if(edge(3)||edge(5))cycleWeapon30(1);if(edge(4))cycleWeapon30(-1);if(edge(6))toggleAim27();
  if(edge(9)){$('pause06').click();clearPad24();}
 }
 pad24.prev=buttons;
}
function setupPad24(){window.addEventListener('gamepaddisconnected',e=>{if(e.gamepad.index===pad24.index){clearPad24();pad24.index=null;}});}
function padSettings24(box){let p=document.createElement('p');p.textContent='Mando estándar USB/Bluetooth: stick izquierdo mover, derecho mirar, RT disparar, A saltar, X recargar, Y cambiar arma, Start pausa. En menú: cruceta, A y B. Conecta y pulsa un botón para que el navegador lo detecte.';box.append(p);let b=document.createElement('p');b.textContent=pad24.status;box.append(b);}