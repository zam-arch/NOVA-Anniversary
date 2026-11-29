

// Laboratory-only view of recovered drone-launcher assets; no inventory or gameplay changes.
let droneLab80=null;
function clearDrone80(){if(droneLab80){droneLab80.name='';droneLab80.clock=0;droneLab80.active=false;}}
function leaveDrone80(){clearDrone80();if(animPreview.startsWith('drone80:')){animPreview='auto';$('animPreview').value='auto';}}
function dronePreview80(){const name=animPreview.startsWith('drone80:')?animPreview.slice(8):'';return active11==='rocket'&&rigEnabled&&!net43.active&&$('debugPanel').classList.contains('open')&&Object.hasOwn(source27.drone.lab80.clips,name)?name:'';}
function sampleDrone80(dt){const name=dronePreview80();if(!name){clearDrone80();return false;}const bank=source27.drone.lab80;
 if(!droneLab80){let offset=0;droneLab80={parts:bank.partNames.map(n=>{const p=source27.drone.model.parts.find(x=>x.name===n);const result={name:n,offset,list:modelGroups({parts:[p]})};offset+=p.count;return result;}),pose:new Float32Array(bank.vertices*3),cache:new Map(),name:'',clock:0,active:false};}
 const q=droneLab80;let c=q.cache.get(name);if(!c){const src=bank.clips[name];c={...src,data:new Float32Array(bytes(src.positions).buffer)};q.cache.set(name,c);}
 const loop=name==='idle'||name==='walk';dt=Math.max(0,Number.isFinite(dt)?dt:0);if(q.name!==name){q.name=name;q.clock=0;}else q.clock=loop?(q.clock+dt)%c.duration:Math.min(q.clock+dt,c.duration);q.active=true;
 const f=q.clock/c.duration*(c.frames-1),i=Math.floor(f),j=Math.min(c.frames-1,i+1),k=f-i,n=q.pose.length;
 for(let x=0;x<n;x++)q.pose[x]=c.data[i*n+x]*(1-k)+c.data[j*n+x]*k;
 animName='LAB 80 · drone · '+name;fireAnim=Math.max(0,fireAnim-dt);return true;
}
function drawDrone80(w,h,q=droneLab80,combat=false){const wm=viewMatrix12(w,h,0);if(combat)muzzle13=null;for(const p of q.parts){const seen=new Set();for(const g of p.list){if(!seen.has(g.v)){seen.add(g.v);for(let i=0;i<g.v.length/9;i++)g.v.set(q.pose.subarray((p.offset+i)*3,(p.offset+i)*3+3),i*9);}if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,g.vbo);gl.bufferSubData(gl.ARRAY_BUFFER,0,g.v);}drawExtra(g,wm,w,h,true);}if(combat&&p.name==='Rocket_L-mesh')muzzlePoint13(wm,p.list[0]);}}