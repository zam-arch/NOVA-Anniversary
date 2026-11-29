

/* Main-menu presentation only; existing mode handlers are retained. */
function setupMenu94(){
 const menu=$('mainMenu17'),nav=$('nav58'),right=$('right58'),multi=[...nav.children].find(b=>b.querySelector('b')?.textContent.includes('MULTIJUGADOR'));
 const campaign=document.createElement('button');campaign.id='campaign94';campaign.type='button';campaign.className='nav58button';campaign.innerHTML='<b>CAMPAÑAS</b><small>Selecciona una entrega</small>';let direct=false;campaign.onclick=()=>{direct=true;campaignCollection93();};
 const play=$('practice17'),prevPlay=play.onclick;play.onclick=()=>{direct=false;prevPlay();};
 const back=$('back17'),prevBack=back.onclick;back.onclick=()=>{if(direct&&menuSub17==='collection93'){direct=false;$('subMenu17').hidden=true;menuSub17='';return;}return prevBack();};
 const arsenal=$('arsenal17'),custom=$('custom58'),lab=$('lab58'),maps=$('maps17'),rooms=$('rooms58');
 nav.replaceChildren(play,campaign,multi,$('horde25'),arsenal,$('settings17'));
 right.replaceChildren(maps,rooms,custom,lab);maps.querySelector('b').textContent='MAPAS';rooms.querySelector('b').textContent='SALAS';custom.querySelector('b').textContent='HUD';lab.querySelector('b').textContent='LAB';
 const desc=new Map([[play,'Elige campaña, práctica, multijugador o Horda.'],[campaign,'Explora la colección de N.O.V.A. y sus misiones originales.'],[multi,'Salas públicas y privadas de hasta cuatro jugadores.'],[$('horde25'),'Sobrevive a oleadas de enemigos en modo individual.'],[arsenal,'Selecciona y prueba las armas recuperadas.'],[$('settings17'),'Personaliza pantalla, sonido, controles y mando.']]);
 const bottom=menu.querySelector('.menuBottom17');bottom.innerHTML='<p id="menuHint94"></p><span id="menuStatus94">N.O.V.A. 1 · RECUPERACIÓN EN CURSO</span>';
 function select(b){for(const n of nav.children)n.classList.toggle('selected94',n===b);$('menuHint94').textContent=desc.get(b)||'';}
 for(const b of nav.children){b.addEventListener('pointerenter',()=>select(b));b.addEventListener('focus',()=>select(b));b.addEventListener('click',()=>select(b));}
 select(play);menu.querySelector('.brand17 small').textContent='COLECCIÓN · CENTRO DE OPERACIONES';
 document.documentElement.style.setProperty('--scene94','url("@nap:data-uri-23@")');
 const image=$('marine58');image.src=MENU58.frames[1];image.dataset.angle='1';image.alt='Marine de N.O.V.A. con su rifle original';
}