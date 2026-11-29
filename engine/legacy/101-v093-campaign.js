
/* CAMPAIGN93 DATA START */
const campaignData93=/*@nap:literal-12@*/0;
/* CAMPAIGN93 DATA END */
/* CAMPAIGN93 UI START */
let campaignReturn93=false;
function campaignNote93(box,text){const p=document.createElement('p');p.className='campaignNote93';p.textContent=text;box.append(p);return p;}
function playMenu93(){campaignReturn93=false;const box=panel17('JUGAR','play93');menuButton17(box,'CAMPAÑAS','Seleccionar una entrega de N.O.V.A.',campaignCollection93);menuButton17(box,'PRÁCTICA','Explorar los siete escenarios disponibles',()=>{campaignReturn93=true;selectMap17();});menuButton17(box,'MULTIJUGADOR','Salas públicas y privadas',()=>{campaignReturn93=true;p47Menu();});menuButton17(box,'HORDA','Supervivencia individual',()=>{campaignReturn93=true;$('horde25').click();});}
function campaignCollection93(){const box=panel17('CAMPAÑAS','collection93');menuButton17(box,'N.O.V.A. 1','12 misiones + tutorial · recuperación en curso',campaignMissions93);for(const n of ['N.O.V.A. 2','N.O.V.A. 3','N.O.V.A. Legacy'])menuButton17(box,n,'Futura etapa · recursos aún no recuperados',null,true);campaignNote93(box,'Primero recuperaremos N.O.V.A. 1. Las otras entregas no están disponibles.');}
function campaignMissions93(){const box=panel17('N.O.V.A. 1 · CAMPAÑA','missions93');campaignNote93(box,'Catálogo original recuperado · 0/12 misiones jugables. Selecciona una misión para consultar su ficha.');for(const m of campaignData93){const b=menuButton17(box,(m.id?String(m.id).padStart(2,'0')+' · ':'')+m.title,'En recuperación · ver ficha',()=>campaignMission93(m.id));b.classList.add('missionTile93');const img=document.createElement('img');img.src=m.preview;img.alt='Imagen original de selección';img.loading='lazy';b.prepend(img);}}