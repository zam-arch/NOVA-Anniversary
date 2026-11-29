

// Experimental seam-aware correction. Only explicit laboratory previews use it.
let sniperLab73={name:'',clock:0,cache:new Map(),active:false};
function clearSniperLab73(){sniperLab73.name='';sniperLab73.clock=0;sniperLab73.active=false;}
function sampleSniperLab73(dt){
 const q=initSniper72(),lab=sniperLab73,bank=source27.sniper.lab73;
 const name=animPreview.startsWith('sniper73:')?animPreview.slice(9):'';
 if(!name||!Object.prototype.hasOwnProperty.call(bank.clips,name)){
  if(lab.active){clearSniperLab73();q.name='';q.clock=0;q.left=0;}
  return false;
 }
 let c=lab.cache.get(name);if(!c){const src=bank.clips[name];c={frames:src.frames,duration:src.duration,data:new Float32Array(bytes(src.positions).buffer)};lab.cache.set(name,c);}
 if(lab.name!==name){lab.name=name;lab.clock=0;}else lab.clock+=Math.max(0,dt);
 lab.active=true;const loop=name==='idle'||name==='run';let t=loop?lab.clock%c.duration:lab.clock%(c.duration+0.8);t=Math.min(t,c.duration);const f=t/c.duration*(c.frames-1),i=Math.floor(f),j=Math.min(c.frames-1,i+1),k=f-i,n=q.pose.length;
 for(let x=0;x<n;x++)q.pose[x]=c.data[i*n+x]*(1-k)+c.data[j*n+x]*k;
 animName='LAB 73 · '+name;fireAnim=Math.max(0,fireAnim-dt);return true;
}