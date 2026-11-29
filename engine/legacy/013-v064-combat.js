
const metalCurves64=/*@nap:d-c8eff354414d@*/0;
// Adaptation of hit_metal.bdae: source texture region + two original scale curves.
// No change to projectile, hit detection or damage. Original mesh and all tracks retained in the catalog.
function metalSample64(curve,ms){if(!Number.isFinite(ms)||ms<curve.times[0]||ms>=curve.times.at(-1))return 0;let i=1;while(curve.times[i]<ms)i++;let f=(ms-curve.times[i-1])/(curve.times[i]-curve.times[i-1]||1);return Math.max(0,curve.values[i-1][0]+f*(curve.values[i][0]-curve.values[i-1][0]));}
function metalImpact64(o,d,limit){if(!Number.isFinite(limit)||limit<=0)return false;const p=add(o,mul(d,Math.max(0,limit-.06)));if(!p.every(Number.isFinite))return false;fx13.push({kind:'metal64',p,age:0,life:.5});if(fx13.length>40)fx13.splice(0,fx13.length-40);return true;}
function metalDraw64(sprite,x,y,q,h,e){const ms=e.age*1000,t=clamp(e.age/e.life,0,1);const smoke=metalSample64(metalCurves64.smoke,ms)/5.89492,spark=metalSample64(metalCurves64.spark,ms)/1.11607;const size=clamp(h*.38/q,6,h*.14);if(smoke>.001){fxCtx13.globalCompositeOperation='source-over';sprite('metal64-smoke',x,y-size*.12*smoke,size*smoke,size*smoke,(1-t)*.72);}if(spark>.001){fxCtx13.globalCompositeOperation='lighter';sprite('metal64-spark',x,y-size*.13*spark,size*.23*spark,size*.8*spark,(1-t)*.9);}fxCtx13.globalCompositeOperation='lighter';}

Object.assign(ASSETS.arena.audio,/*@nap:d-9e0b470a7921@*/0);
Object.assign(ASSETS.textures,/*@nap:d-5d6b592299c5@*/0);