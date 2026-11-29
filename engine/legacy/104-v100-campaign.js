
/* CAMPAIGN99 END */

const campaignStrings100=/*@nap:d-8bfe0113df7c@*/0;
/* CAMPAIGN100 START — isolated CFF trace, never mutates gameplay. */
function createCff100(thread,strings){
 const queue=thread.times.flatMap(b=>b.commands.map(c=>({stamp:b.stamp,...c}))),state={object:thread.object,doors:{},triggers:{},actors:{},music:null,fog:null,messages:[],paths:[],requests:[],camera:{},level:null},trace=[];
 let cursor=0,clock=0;
 const modeled=new Set(['UnlockDoor','OpenDoor','CloseDoor','EnableTrigger','DisableTrigger','EnableAI','DisableAI','SetVisible','SetScale','SetAnim','StartMusic','StopMusic','SetupFog','ResetFog','ShowMessage','ShowMessage2','ShowMessageEx','ActivatePath','CameraSetZFar','ShakeCamera','StopShakeCamera','EndLevel']);
 function kind(c){return !c?'done':c.name.startsWith('If')?'condition':c.name.startsWith('While')?'loop':modeled.has(c.name)?'model':'request';}
 function next(){const c=queue[cursor];return c?{...c,kind:kind(c)}:null;}
 function advance(confirm=false){const c=queue[cursor];if(!c)return {status:'done'};const k=kind(c);clock=Math.max(clock,c.stamp);if((k==='condition'||k==='loop')&&!confirm)return {status:'waiting',command:c.name};const a=Object.fromEntries(c.attributes.map(x=>[x.name,x.value])),id=thread.object;
 const actor=()=>state.actors[id]??(state.actors[id]={});const door=()=>state.doors[id]??(state.doors[id]={});
 switch(c.name){
 case 'UnlockDoor':door().locked=false;door().keepOpen=a.KeepOpen==='true';break;
 case 'OpenDoor':door().open=true;door().keepOpen=a.KeepOpen==='true';break;
 case 'CloseDoor':door().open=false;door().keepClosed=a.KeepClosed==='true';break;
 case 'EnableTrigger':case 'DisableTrigger':state.triggers[a['^ID^Trigger']]=c.name==='EnableTrigger';break;
 case 'EnableAI':case 'DisableAI':actor().ai=c.name==='EnableAI';break;
 case 'SetVisible':actor().visible=a.Visible==='true';break;
 case 'SetScale':actor().scale=a.Scale;break;
 case 'SetAnim':actor().animation={...a};break;
 case 'StartMusic':state.music={id:a.$SfxID,loop:a.Loop==='true'};break;
 case 'StopMusic':state.music=null;break;
 case 'SetupFog':state.fog={...a};break;
 case 'ResetFog':state.fog=null;break;
 case 'ShowMessage':case 'ShowMessage2':case 'ShowMessageEx':state.messages.push({stamp:c.stamp,pages:Object.entries(a).filter(([key,v])=>key.startsWith('$MAIN_STRINGID')&&v).map(([key,v])=>({key,id:v,text:strings[v]??null})),parameters:a});break;
 case 'ActivatePath':state.paths.push(a['^ID^WayPoint']);break;
 case 'CameraSetZFar':state.camera.zFar=a.ZFar;break;
 case 'ShakeCamera':state.camera.shake=true;break;
 case 'StopShakeCamera':state.camera.shake=false;break;
 case 'EndLevel':state.level=a.$LevelList;break;
 default:if(k==='request')state.requests.push({stamp:c.stamp,object:id,name:c.name,parameters:a});
 }
 const status=k==='condition'?'confirmed-manually':k==='loop'?'loop-skipped-manually':k==='model'?'modeled':'request-only';trace.push({stamp:c.stamp,name:c.name,status,object:id});cursor++;return {status,command:c.name};}
 return {state,trace,next,advance,get cursor(){return cursor},get clock(){return clock},length:queue.length};
}
function campaignOpenSimulation100(){
 const box=panel17('MISIÓN 01 · SIMULADOR DE EVENTOS EXP','simulation100'),wrap=document.createElement('section');wrap.className='campaign99 simulation100';box.append(wrap);
 wrap.innerHTML='<p>Modelo aislado por hilo CFF. No abre puertas reales ni ejecuta IA. Los tiempos son marcas originales, no una reconstrucción certificada del reloj de campaña. Las condiciones requieren confirmación manual; los bucles se omiten explícitamente.</p><label>Archivo <select id="simFile100"></select></label><label>Hilo <select id="simThread100"></select></label><div class="simActions100"><button id="simStep100">Siguiente instrucción</button><button id="simRun100">Hasta condición / fin</button><button id="simConfirm100" disabled>Confirmar condición</button><button id="simReset100">Reiniciar hilo</button></div><p id="simProgress100" aria-live="polite"></p><div id="simNext100"></div><h3>Diálogos originales (ES)</h3><div id="simMessages100"></div><h3>Estado simulado</h3><pre id="simState100"></pre><h3>Traza de instrucciones</h3><div id="simTrace100"></div>';
 const q=id=>wrap.querySelector('#'+id),fs=q('simFile100'),ts=q('simThread100'),files=campaignData99.cinematics;let sim;
 files.forEach((f,i)=>fs.add(new Option(f.file.replace('level_01_','').replace('_cinematic.cff','')+' · '+f.threads.length+' hilos',String(i))));
 const row=(parent,text)=>{const p=document.createElement('p');p.textContent=text;parent.append(p)};
 function draw(){const n=sim?.next();q('simProgress100').textContent=sim?`${sim.cursor}/${sim.length} instrucciones · marca ${sim.clock} ms`:'Archivo sin hilos';q('simNext100').textContent=n?`${n.stamp} ms · ${n.name} · ${n.kind==='condition'?'Condición sin verificar':n.kind==='loop'?'Bucle no implementado':n.kind==='model'?'Actualiza estado simulado':'Solicitud registrada, sin ejecutar'}`:'Fin del hilo';
 q('simStep100').disabled=!n;q('simRun100').disabled=!n;q('simConfirm100').disabled=!n||!['condition','loop'].includes(n.kind);q('simConfirm100').textContent=n?.kind==='loop'?'Omitir bucle (EXP)':'Confirmar condición (EXP)';
 const messages=q('simMessages100');messages.replaceChildren();for(const m of sim?.state.messages||[])for(const p of m.pages)row(messages,`${p.id}: ${p.text??'[texto no localizado]'}`);if(!messages.childNodes.length)row(messages,'Sin mensajes emitidos.');q('simState100').textContent=JSON.stringify(sim?.state??{},null,2);const trace=q('simTrace100');trace.replaceChildren();for(const t of sim?.trace||[])row(trace,`${t.stamp} ms · ${t.name} · ${t.status}`);}
 function reset(){const t=files[+fs.value]?.threads[+ts.value];sim=t?createCff100(t,campaignStrings100):null;draw();}
 function file(){ts.replaceChildren();files[+fs.value].threads.forEach((t,i)=>ts.add(new Option(`${t.name} · objeto ${t.object}`,String(i))));reset();}
 fs.onchange=file;ts.onchange=reset;q('simReset100').onclick=reset;q('simStep100').onclick=()=>{sim?.advance();draw()};q('simConfirm100').onclick=()=>{sim?.advance(true);draw()};q('simRun100').onclick=()=>{while(sim?.next()){const r=sim.advance();if(r.status==='waiting')break;}draw()};file();menuButton17(box,'VOLVER A LA FICHA','',()=>campaignMission93(1));
}