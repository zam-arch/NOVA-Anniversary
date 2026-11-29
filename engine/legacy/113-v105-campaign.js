

const campaignBatch105=/*@nap:literal-18@*/0;
/* Read-only campaign collision atlas. Source triangles, no fabricated surfaces. */
let campaignSelected105=1;
function campaignProjection105(raw,w,h,axes=[0,1]){
 const data=new Float32Array(Uint8Array.from(atob(raw),c=>c.charCodeAt(0)).buffer);
 if(data.length%9||!data.length)throw Error('Colisión vacía o inválida');
 const lo=[Infinity,Infinity],hi=[-Infinity,-Infinity];for(let i=0;i<data.length;i+=3)for(let j=0;j<2;j++){const v=data[i+axes[j]];if(!Number.isFinite(v))throw Error('Coordenada inválida');lo[j]=Math.min(lo[j],v);hi[j]=Math.max(hi[j],v);}
 const scale=Math.min((w-32)/Math.max(1,hi[0]-lo[0]),(h-32)/Math.max(1,hi[1]-lo[1]));return {data,lo,hi,scale,project:(i)=>[w/2+(data[i+axes[0]]-(lo[0]+hi[0])/2)*scale,h/2-(data[i+axes[1]]-(lo[1]+hi[1])/2)*scale]};
}
function campaignAtlas105(id){
 const m=campaignData93.find(q=>q.id===id),d=campaignBatch105.find(q=>q.mission===id);if(!m||!d)return campaignMissions93();campaignSelected105=id;
 const box=panel17('ATLAS · '+m.title,'atlas105');const info=document.createElement('p');info.textContent=`${d.decodedSectors}/${d.sectors} sectores · ${d.vertices.toLocaleString('es')} vértices · ${d.triangles.toLocaleString('es')} triángulos de malla · ${d.collisionTriangles.toLocaleString('es')} triángulos de colisión · ${d.positioned} registros con posición`;box.append(info);
 campaignNote93(box,`${d.eventFiles}/${d.events} eventos vinculados · ${d.commands} instrucciones · ${d.doors} puertas · ${d.lifts} ascensores · ${d.waypoints} puntos de ruta · ${d.triggers} activadores.`);
 const sel=document.createElement('select');sel.id='atlasMission105';sel.setAttribute('aria-label','Misión');for(const q of campaignData93){const op=document.createElement('option');op.value=q.id;op.textContent=(q.id?String(q.id).padStart(2,'0')+' · ':'')+q.title;sel.append(op);}sel.value=String(id);sel.onchange=()=>campaignAtlas105(Number(sel.value));box.append(sel);
 const cv=document.createElement('canvas');cv.id='atlasCanvas105';cv.width=1000;cv.height=540;cv.style.cssText='width:100%;height:auto;border:1px solid #365d72;background:#071622';box.append(cv);const ctx=cv.getContext('2d');
 const view=document.createElement('select');view.id='atlasView105';view.setAttribute('aria-label','Perspectiva');for(const [v,label] of [['0,1','Desde arriba (XY)'],['0,2','Lateral (XZ)'],['1,2','Lateral (YZ)']]){const op=document.createElement('option');op.value=v;op.textContent=label;view.append(op);}box.append(view);
 function draw(){if(!ctx)return;const p=campaignProjection105(d.collision,cv.width,cv.height,view.value.split(',').map(Number));ctx.fillStyle='#071622';ctx.fillRect(0,0,cv.width,cv.height);ctx.strokeStyle='#65bfd8';ctx.globalAlpha=.48;ctx.lineWidth=.8;ctx.beginPath();for(let i=0;i<p.data.length;i+=9){ctx.moveTo(...p.project(i));ctx.lineTo(...p.project(i+3));ctx.lineTo(...p.project(i+6));ctx.closePath();}ctx.stroke();ctx.globalAlpha=1;ctx.fillStyle='#d0e5ef';ctx.font='15px system-ui';ctx.fillText('COLISIÓN ORIGINAL · '+d.collisionTriangles+' TRIÁNGULOS',18,24);}view.onchange=draw;draw();campaignNote93(box,'Atlas de inspección. Las mallas reconstruidas están en campaign105/geometry del ZIP; no hay combate ni navegación jugable en este panel.');menuButton17(box,'VOLVER A LA MISIÓN','',()=>campaignMission93(id));
}