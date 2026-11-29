

// v0.28 local AI: positions are ground anchored; heading matches recovered model (+Z).
const fiendScale28=.008, fiendAttackTime28=1.333, fiendImpact28=.62;
function turn28(from,to,max){let d=Math.atan2(Math.sin(to-from),Math.cos(to-from));return from+Math.max(-max,Math.min(max,d));}
function spawnWave28(){const count=Math.min(7,2+horde25.wave),pool=[],hidden=[],spots=[],ref=groundY;
 for(let r of [6,8,4.5,10,3.2,2.5])for(let i=0;i<24;i++){
  let a=yaw+i*Math.PI/12+horde25.wave*.37,x=pos[0]+Math.sin(a)*r,z=pos[2]-Math.cos(a)*r,y=floorAt(x,z,ref);
  if(y===null||Math.abs(y-ref)>.65||!canWalk(x,z,y))continue;
  let p=[x,y+eyeHeight,z],v=sub(p,pos),d=Math.hypot(...v);let direct=wallHit(pos,unit(v))>=d-.2;
  let support=0;for(let k=0;k<4;k++){let a=k*Math.PI/2,sy=floorAt(x+Math.cos(a)*.35,z+Math.sin(a)*.35,y);if(sy!==null&&Math.abs(sy-y)<.35)support++;}
  if(support<3)continue;
  (direct?pool:hidden).push({p,a,r,support});
 }
 // Add reachable hidden points if line-of-sight candidates cannot fill a wave.
 if(pool.length<count*3){let tries=0;for(let c of hidden.sort((a,b)=>Math.abs(a.r-6)-Math.abs(b.r-6))){if(tries++>=12)break;if(navRoute29(navGroundPos29(c.p),[pos[0],ref,pos[2]],700))pool.push(c);}}
 while(spots.length<count&&pool.length){let best=-1,rank=-Infinity;
  for(let i=0;i<pool.length;i++){let c=pool[i],sep=spots.length?Math.min(...spots.map(t=>Math.hypot(t.p[0]-c.p[0],t.p[2]-c.p[2]))):4;if(sep<2.2)continue;let s=Math.min(sep,8)*2-Math.abs(c.r-6)*.3+(1-Math.cos(c.a-yaw))*.65+c.support*.1;if(s>rank){rank=s;best=i;}}
  if(best<0)break;let c=pool.splice(best,1)[0];spots.push({p:c.p,hp:22+8*horde25.wave,cool:0,angle:Math.atan2(pos[0]-c.p[0],-(pos[2]-c.p[2])),attack:0,attackHit:false,moving:false,animClock:spots.length*.137,rest:.25+spots.length*.12});
 }
 return spots;
}
function stepFiends28(step){for(let t of targets){let dx=pos[0]-t.p[0],dz=pos[2]-t.p[2],d=Math.hypot(dx,dz),dy=Math.abs(pos[1]-t.p[1]),a=Math.atan2(dx,-dz);t.moving=false;t.animClock=(t.animClock||0)+step;if(updateFlight38(t,step))continue;t.rest=Math.max(0,(t.rest||0)-step);if(d>.01&&(t.attack>0||!t.route29?.length))t.angle=turn28(t.angle,a,step*8);
 let visible=()=>{let v=sub(pos,t.p);return wallHit(t.p,unit(v))>=Math.hypot(...v)-.15;};
 if(d<12&&dy<4&&!t.audio62?.aggro&&visible()&&typeof fiend62Event==='function')fiend62Event(t,'aggro');
 if(t.attack>0){let before=t.attack;t.attack=Math.max(0,t.attack-step);if(!t.attackHit&&before>fiendAttackTime28-fiendImpact28&&t.attack<=fiendAttackTime28-fiendImpact28){t.attackHit=true;if(d<2.05&&dy<1.2&&visible()){let before63=shield09;shield09=Math.max(0,shield09-(7+horde25.wave));if(typeof fiend62Event==='function')fiend62Event(t,'impact');if(typeof playerDamage63==='function')playerDamage63(before63,shield09);if(shield09<=0){finishHorde25('lost');return;}}}if(!t.attack)t.rest=.25;continue;}
 if(d<1.65&&dy<1.2&&visible()){if(!t.rest){t.attack=fiendAttackTime28;t.attackHit=false;}continue;}if(t.rest>0)continue;let a38=navGroundPos29(t.p),b38=navGroundPos29(pos);let aim=t.vertical38?verticalAim38(t,a38,b38,step):navAim29(t,step);if(!aim&&!t.flight38)aim=verticalAim38(t,a38,b38,step);if(!aim)continue;let dist=Math.hypot(aim[0]-t.p[0],aim[2]-t.p[2]);a=Math.atan2(aim[0]-t.p[0],-(aim[2]-t.p[2]));
 let stride=Math.min(dist,(1.8+.15*horde25.wave)*step);if(stride<=0)continue;let base=t.p[1]-eyeHeight;
 for(let offset of [0,.55,-.55,1.1,-1.1,1.65,-1.65]){let x=t.p[0]+Math.sin(a+offset)*stride,z=t.p[2]-Math.cos(a+offset)*stride,y=floorAt(x,z,base);if(Math.hypot(aim[0]-x,aim[2]-z)>dist-Math.min(.008,stride*.15)||y===null||Math.abs(y-base)>.34||!canWalk(x,z,y)||targets.some(o=>o!==t&&Math.abs(o.p[1]-t.p[1])<1.4&&Math.hypot(o.p[0]-x,o.p[2]-z)<1.15))continue;let midX=(x+t.p[0])/2,midZ=(z+t.p[2])/2;if(!canWalk(midX,midZ,base)||!navSegment29([t.p[0],base,t.p[2]],[x,y,z]))continue;let end=[x,y+eyeHeight,z],v=sub(end,t.p);if(wallHit(t.p,unit(v))<Math.hypot(...v)-.03)continue;t.p=end;t.angle=turn28(t.angle,a+offset,step*8);t.moving=true;break;}if(!t.progressAnchor32){t.progressAnchor32=t.p.slice();t.progressTime32=0;}t.progressTime32+=step;let oscillating=false;if(t.progressTime32>=1.5){oscillating=Math.hypot(t.p[0]-t.progressAnchor32[0],t.p[2]-t.progressAnchor32[2])<.30;t.progressAnchor32=t.p.slice();t.progressTime32=0;}if(t.moving&&!oscillating)t.stuck29=0;else if(oscillating||(t.stuck29=(t.stuck29||0)+step)>.6){t.route29=null;t.navWait=0;t.stuck29=0;}
 }}
// Collision follows body rather than the old floating training-target sphere.
function targetRay28(o,d,t){if(!horde25.active)return raySphere(o,d,t.p,.55);let base=t.p[1]-eyeHeight;return Math.min(...[.42,.88,1.28].map((y,i)=>raySphere(o,d,[t.p[0],base+y,t.p[2]],[.39,.55,.42][i])));}