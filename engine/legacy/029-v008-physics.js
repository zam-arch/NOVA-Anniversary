

// Signed collision surfaces: recovered levels use negative-Y winding on walkable faces.
let airborne08=false,fallStart08=0,landings08=0;
function floorHeights08(x,z){let out=[];for(let [a,b,c] of floors){let ux=b[0]-a[0],uz=b[2]-a[2],vx=c[0]-a[0],vz=c[2]-a[2],dx=x-a[0],dz=z-a[2],det=ux*vz-uz*vx;if(Math.abs(det)<1e-8)continue;let u=(dx*vz-dz*vx)/det,v=(ux*dz-uz*dx)/det;if(u>=-1e-5&&v>=-1e-5&&u+v<=1+1e-5)out.push(a[1]+u*(b[1]-a[1])+v*(c[1]-a[1]));}return out.sort((a,b)=>b-a);}
function support08(x,z,limit){return floorHeights08(x,z).find(y=>y<=limit+1e-4)??null;}
function moveAllowed08(x,z,foot){if(support08(x,z,foot+.40)===null)return false;return !walls.some(([a,b,lo,hi])=>hi>foot+.25&&lo<foot+eyeHeight-.10&&wallDist(x,z,a,b)<.29&&wallDist(x,z,a,b)<wallDist(pos[0],pos[2],a,b)-1e-5);}
function walk08(dx,dz){let n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.12));for(let i=0;i<n;i++){let foot=pos[1]-eyeHeight,x=pos[0]+dx/n,z=pos[2]+dz/n;if(moveAllowed08(x,z,foot)){pos[0]=x;pos[2]=z;}else if(moveAllowed08(x,pos[2],foot))pos[0]=x;else if(moveAllowed08(pos[0],z,foot))pos[2]=z;
 if(!airborne08){let y=support08(pos[0],pos[2],foot+.4);if(y!==null&&y>=foot-.42){groundY=y;pos[1]=y+eyeHeight;}else{airborne08=true;fallStart08=foot;jumpVelocity=0;}}}}
function vertical08(dt){let foot=pos[1]-eyeHeight;if(jumpRequest){jumpRequest=false;if(!airborne08){airborne08=true;fallStart08=foot;jumpVelocity=4.5;}}
 if(!airborne08){jumpOffset=0;return;}jumpVelocity-=12*dt;let next=foot+jumpVelocity*dt;
 if(jumpVelocity>0){let roof=wallHit(pos,[0,1,0]);if(roof<next-foot+.15){next=foot+Math.max(0,roof-.15);jumpVelocity=0;}}
 if(jumpVelocity<=0){let y=support08(pos[0],pos[2],foot+.05);if(y!==null&&y>=next-.02){groundY=y;pos[1]=y+eyeHeight;airborne08=false;jumpVelocity=jumpOffset=0;landings08++;return;}}
 pos[1]=next+eyeHeight;jumpOffset=Math.max(.001,next-groundY);if(next<model.bounds[0][2]*.01-12){reset();}}