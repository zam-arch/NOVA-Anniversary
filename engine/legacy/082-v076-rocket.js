

// Reconstructed and geometrically corrected BDAE clips, inspection only.
let rocketLab76=null;
function clearRocketLab76(){if(rocketLab76){rocketLab76.name='';rocketLab76.clock=0;rocketLab76.active=false;}}
function rocketPreview76(){const name=animPreview.startsWith('rocket76:')?animPreview.slice(9):'';return active11==='rocket'&&rigEnabled&&!net43.active&&Object.hasOwn(source27.rocket.lab76.clips,name)?name:'';}
function sampleRocketLab76(dt){const name=rocketPreview76();if(!name){clearRocketLab76();return false;}const bank=source27.rocket.lab76;
 if(!rocketLab76){let offset=0;rocketLab76={parts:bank.partNames.map(n=>{const part=source27.rocket.model.parts.find(p=>p.name===n);const result={name:n,offset,list:modelGroups({parts:[part]})};offset+=part.count;return result;}),pose:new Float32Array(bank.vertices*3),cache:new Map(),name:'',clock:0,active:false};}
 const q=rocketLab76;let c=q.cache.get(name);if(!c){const src=bank.clips[name];c={...src,data:new Float32Array(bytes(src.positions).buffer)};q.cache.set(name,c);}
 if(q.name!==name){q.name=name;q.clock=0;}else q.clock+=Math.max(0,Number.isFinite(dt)?dt:0);q.active=true;
 const f=(q.clock%c.duration)/c.duration*(c.frames-1),i=Math.floor(f),j=Math.min(c.frames-1,i+1),k=f-i,n=q.pose.length;
 for(let x=0;x<n;x++)q.pose[x]=c.data[i*n+x]*(1-k)+c.data[j*n+x]*k;
 animName='LAB 76 · '+name;fireAnim=Math.max(0,fireAnim-dt);return true;
}
function drawRocketLab76(w,h){const q=rocketLab76,wm=viewMatrix12(w,h,0);for(const p of q.parts){const seen=new Set();for(const g of p.list){if(!seen.has(g.v)){seen.add(g.v);for(let i=0;i<g.v.length/9;i++)g.v.set(q.pose.subarray((p.offset+i)*3,(p.offset+i)*3+3),i*9);}if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,g.vbo);gl.bufferSubData(gl.ARRAY_BUFFER,0,g.v);}drawExtra(g,wm,w,h,true);}}}