

// Original rigid plasma parts, reconstructed with PIVOT transforms. Inspection only.
let plasmaLab78=null;
function clearPlasma78(){if(plasmaLab78){plasmaLab78.name='';plasmaLab78.clock=0;plasmaLab78.active=false;}}
function leavePlasma78(){clearPlasma78();if(animPreview.startsWith('plasma78:')){animPreview='auto';$('animPreview').value='auto';}}
function plasmaPreview78(){const name=animPreview.startsWith('plasma78:')?animPreview.slice(9):'';return active11==='plasma'&&rigEnabled&&!net43.active&&Object.hasOwn(source27.plasma.lab78.clips,name)?name:'';}
function samplePlasma78(dt){const name=plasmaPreview78();if(!name){clearPlasma78();return false;}const bank=source27.plasma.lab78;
 if(!plasmaLab78){let offset=0;plasmaLab78={parts:bank.partNames.map(n=>{const p=source27.plasma.model.parts.find(x=>x.name===n);const result={name:n,offset,list:modelGroups({parts:[p]})};offset+=p.count;return result;}),pose:new Float32Array(bank.vertices*3),cache:new Map(),name:'',clock:0,active:false};}
 const q=plasmaLab78;let c=q.cache.get(name);if(!c){const src=bank.clips[name];c={...src,data:new Float32Array(bytes(src.positions).buffer)};q.cache.set(name,c);}
 const loop=name==='idle'||name==='walk';dt=Math.max(0,Number.isFinite(dt)?dt:0);if(q.name!==name){q.name=name;q.clock=0;}else q.clock=loop?(q.clock+dt)%c.duration:Math.min(q.clock+dt,c.duration);q.active=true;
 const f=q.clock/c.duration*(c.frames-1),i=Math.floor(f),j=Math.min(c.frames-1,i+1),k=f-i,n=q.pose.length;
 for(let x=0;x<n;x++)q.pose[x]=c.data[i*n+x]*(1-k)+c.data[j*n+x]*k;
 animName='LAB 78 · '+name;fireAnim=Math.max(0,fireAnim-dt);return true;
}
function drawPlasma78(w,h,q=plasmaLab78){const wm=viewMatrix12(w,h,0);for(const p of q.parts){const seen=new Set();for(const g of p.list){if(!seen.has(g.v)){seen.add(g.v);for(let i=0;i<g.v.length/9;i++)g.v.set(q.pose.subarray((p.offset+i)*3,(p.offset+i)*3+3),i*9);}if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,g.vbo);gl.bufferSubData(gl.ARRAY_BUFFER,0,g.v);}drawExtra(g,wm,w,h,true);}if(p.name==='barrel-mesh')muzzlePoint13(wm,p.list[0]);}}