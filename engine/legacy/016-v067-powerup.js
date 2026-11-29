
// Original grenade pickup loop, high detail mesh. Vertical scalar translation is a provisional interpretation.
const powerupData67=/*@nap:d-da445ad41916@*/0;
// Original power-up curves, relative to the currently integrated base pose.
// Original scalar axis is inferred as vertical; keep game coordinates and pickup rules unchanged.
function powerupVisual67(e){
 const data=powerupData67[e.asset?.toLowerCase()];
 if(!data||!e.groups.length)return null;
 const t=((gameTime*1000%data.duration)+data.duration)%data.duration;
 const q=sampleMapTrack19(data.rotation,t,true),b=data.rotation.v[0];
 // All active LOD00 source rotations are about original Z. q * conjugate(b).
 const quaternion=[0,0,q[2]*b[3]-q[3]*b[2],q[3]*b[3]+q[2]*b[2]];
 const norm=Math.hypot(...quaternion);for(let i=0;i<4;i++)quaternion[i]/=norm;
 const y=(sampleMapTrack19(data.translation,t)[0]-data.translation.v[0][0])*.01;
 return {groups:e.groups,matrix:matmul(e.matrix,entityTransform({quaternion,scale:[1,1,1],p:[0,y,0]}))};
}