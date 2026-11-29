
// Separate touch gesture from the L3 latch and the held keyboard Shift.
let touchSprint69={hint:false,active:false};
function sprintGesture69(previous,x,y){
 if(!Number.isFinite(x)||!Number.isFinite(y))return {hint:false,active:false};
 const forward=-y, aligned=forward>0&&Math.abs(x)<=forward*.65;
 return {hint:aligned&&forward>=.45,active:aligned&&forward>=(previous.active?.68:.92)};
}
function clearTouchSprint69(){touchSprint69={hint:false,active:false};}
function sprintButtonPosition69(p,w,h,obstacles){
 const size=Math.max(36,Math.min(58,p.width*.45)),gap=8,rad=size/2;
 const cx=(p.left+p.right)/2,cy=p.top-gap-rad;
 const valid=(x,y)=>x-rad>=5&&x+rad<=w-5&&y-rad>=5&&y+rad<=h-5&&obstacles.every(b=>x+rad+5<=b.left||x-rad-5>=b.right||y+rad+5<=b.top||y-rad-5>=b.bottom);
 for(const x of [cx,cx+p.width*.4,cx-p.width*.4])if(valid(x,cy))return {x,y:cy,size};
 return null;
}
function updateSprintGesture69(e,r){
 if(mode!==1||!arenaActive||blockedInput()||hudEdit10||!r.width||!r.height){clearTouchSprint69();return;}
 touchSprint69=sprintGesture69(touchSprint69,(e.clientX-r.left-r.width/2)/(r.width/2),(e.clientY-r.top-r.height/2)/(r.height/2));
}
function placeSprint69(){
 const b=$('sprint69');if(!b||!touchSprint69.hint||padId===null||blockedInput()||hudEdit10||mode!==1||!arenaActive){if(b)b.hidden=true;return;}
 const rect=pad.getBoundingClientRect();
 const obstacles=['shield10','pause06','full06','map','combat','fire','reload','jump','grenade10','skill10','aim27'].map(id=>$(id)).filter(el=>el&&!el.hidden&&getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden').map(el=>el.getBoundingClientRect());
 const p=sprintButtonPosition69(rect,innerWidth,innerHeight,obstacles);
 if(!p){b.hidden=true;return;}
 b.style.left=p.x+'px';b.style.top=p.y+'px';b.style.width=b.style.height=p.size+'px';b.hidden=false;
 b.setAttribute('aria-pressed',String(sprinting68));b.classList.toggle('running',sprinting68);b.classList.toggle('selected69',touchSprint69.active);
}

function refreshSprint69(){
 const b=$('sprint69');if(!b)return;
 if(!touchSprint69.hint||padId===null||blockedInput()||hudEdit10||mode!==1||!arenaActive){b.hidden=true;return;}
 b.setAttribute('aria-pressed',String(sprinting68));b.classList.toggle('running',sprinting68);b.classList.toggle('selected69',touchSprint69.active);
}