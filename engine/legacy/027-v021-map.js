
// Original pad proxy: projected walkable triangles in level space. No render mesh modification.
let padFix21=true, musicEnabled21=false, musicPlayer21=null, musicURL21=null, musicMap21=null, musicError21='';
function padContact21(e,x,z,foot){
 const proxy=e.proxy23||ASSETS.mapDetails20.padCollision;
 const p=proxy.positions.map(v=>pointMatrix(e.matrix,[v[0]*.01,v[2]*.01,-v[1]*.01]));
 for(let i=0;i<proxy.indices.length;i+=3){
  const [a,b,c]=proxy.indices.slice(i,i+3).map(j=>p[j]);
  const ux=b[0]-a[0],uz=b[2]-a[2],vx=c[0]-a[0],vz=c[2]-a[2],det=ux*vz-uz*vx;
  if(Math.abs(det)<.01)continue;
  const u=((x-a[0])*vz-(z-a[2])*vx)/det,v=(ux*(z-a[2])-uz*(x-a[0]))/det;
  if(u>=-.0001&&v>=-.0001&&u+v<=1.0001){const y=a[1]+u*(b[1]-a[1])+v*(c[1]-a[1]);if(foot>=y-.90&&foot<=y+.45)return true;}
 }return false;
}
function isPadOverlay21(g){return g.part==='Object01-mesh'&&g.name==='arena/jump_pad_anim.tga'||g.part==='mc_jumppad_anim-mesh'&&g.name.endsWith('/jump_pad_anim.tga')||g.part==='Object02-mesh'&&g.name.endsWith('/jump_pad_anim.tga');}
function musicStatus21(){return musicError21||(!musicEnabled21?'Desactivada':!(ASSETS.mapDetails21.music[currentMap]||ASSETS.mapDetails23.music[currentMap])?'Sin pista confirmada':musicPlayer21&&!musicPlayer21.paused?'Reproduciendo':'En pausa');}
function musicSync21(){
 const name=currentMap, data=ASSETS.mapDetails21.music[name]||ASSETS.mapDetails23.music[name];
 if(!musicEnabled21||!data||menuActive17||muted||document.hidden){if(musicPlayer21)musicPlayer21.pause();return;}
 if(musicMap21!==name||!musicPlayer21){if(musicPlayer21){musicPlayer21.pause();musicPlayer21.removeAttribute('src');musicPlayer21.load();}if(musicURL21)URL.revokeObjectURL(musicURL21);musicURL21=URL.createObjectURL(new Blob([bytes(data)],{type:'audio/ogg'}));musicPlayer21=new Audio(musicURL21);musicPlayer21.loop=true;musicPlayer21.volume=.28;musicMap21=name;}
 if(musicPlayer21.paused)musicPlayer21.play().then(()=>{musicError21='';}).catch(()=>{musicError21='Reproducción bloqueada por el navegador';});
}
function toggleMusic21(){musicEnabled21=!musicEnabled21;musicError21='';musicSync21();if($('music21'))$('music21').textContent='Música ambiental: '+(musicEnabled21?'sí':'no');}
function setup21(){
 const m=document.createElement('button');m.id='music21';m.textContent='Música ambiental: no';m.onclick=toggleMusic21;$('debugPanel').append(m);
 const b=document.createElement('button');b.id='pads21';b.textContent='Plataformas: proxy original';b.onclick=()=>{padFix21=!padFix21;b.textContent=padFix21?'Plataformas: proxy original':'Plataformas: modo v0.20';};$('debugPanel').append(b);
 const report=document.createElement('textarea');report.id='sceneReport21';report.readOnly=true;report.hidden=true;report.rows=5;report.style.cssText='width:min(100%,440px);font-size:11px;user-select:text;-webkit-user-select:text;touch-action:auto';
 const inspect=document.createElement('button');inspect.textContent='Diagnóstico de escena';inspect.onclick=()=>{report.hidden=false;report.value=JSON.stringify({version:'0.94',map:currentMap,position:pos.map(x=>+x.toFixed(3)),yaw:+yaw.toFixed(3),pitch:+pitch.toFixed(3),target:inspectRay(true),padFix:padFix21,materialFix,mapFix20,webgl:!!gl,doors:doors.filter(e=>Math.hypot(pos[0]-e.p[0],pos[2]-e.p[2])<8).map(e=>({id:e.id,open:+e.open.toFixed(3)}))},null,2);};$('debugPanel').append(inspect,report);
 $('sound').addEventListener('click',musicSync21);document.addEventListener('visibilitychange',musicSync21);
}