

let pose12=JSON.parse(JSON.stringify(poseDefaults12)),poseKey12='nova-arena-poses14',selectedPose12='rifle';
const poseFields12={gunX:'x',gunY:'y',gunD:'d',gunFov:'f',gunYaw:'yaw',gunPitch:'pitch'};
function readPose12(){let p=pose12[active11]||pose12.rifle;return p;}
function viewMatrix12(w,h,down=0,offsetX=0,offsetY=0){let a=w/h,p=readPose12();if(legacyPose&&active11==='rifle')return matmul(perspective(a,55),matmul(translation(.33*a/1.8,-.34-down,-1.12+(rigEnabled?0:recoil)),matmul(rotateY(-.20),rotateX(-.08-down))));
 // Anchor x to the right half of the screen, rather than letting it drift with aspect.
 let x=p.x+offsetX;return matmul(perspective(a,p.f),matmul(translation(x,p.y-down+offsetY,-p.d+(rigEnabled||active11==='shotgun'?0:recoil)),matmul(rotateY(p.yaw),rotateX(p.pitch-down))));}
function savePose12(){try{localStorage.setItem(poseKey12,JSON.stringify({poses:pose12,glow:glow12,enhanced:enhanced12}));}catch(_){}}
function updatePoseSliders12(){let p=pose12[selectedPose12];for(let [id,k] of Object.entries(poseFields12)){let e=$(id);e.value=p[k];$(id+'Val').textContent=Number(p[k].toFixed(2));} $('poseSelect12').value=selectedPose12;}
function setupVisual12(){try{let s=JSON.parse(localStorage.getItem(poseKey12)||'{}');for(let id of Object.keys(poseDefaults12))pose12[id]=restorePose84(id,s.poses?.[id]);if(s.poses?.pistol&&['x','y','d','f','yaw','pitch'].every((k,i)=>Math.abs(s.poses.pistol[k]-[.18,-.30,.76,43,.12,.08][i])<1e-6))pose12.pistol={...poseDefaults12.pistol};if(s.poses?.pistol&&['x','y','d','f','yaw','pitch'].every((k,i)=>Math.abs(s.poses.pistol[k]-[.12,-.17,.64,43,.06,.00][i])<1e-6))pose12.pistol={...poseDefaults12.pistol};if(Number.isFinite(s.glow))glow12=clamp(s.glow,0,1);if(typeof s.enhanced==='boolean')enhanced12=s.enhanced;}catch(_){}
 $('poseSelect12').onchange=e=>{selectedPose12=e.target.value;updatePoseSliders12();};for(let [id,k] of Object.entries(poseFields12))$(id).oninput=()=>{pose12[selectedPose12][k]=+$(id).value;updatePoseSliders12();savePose12();};
 $('poseReset12').onclick=()=>{pose12[selectedPose12]={...poseDefaults12[selectedPose12]};updatePoseSliders12();savePose12();};
 let oldReset=$('fidelityReset').onclick;$('fidelityReset').onclick=()=>{oldReset();pose12=JSON.parse(JSON.stringify(poseDefaults12));enhanced12=false;refresh();updatePoseSliders12();savePose12();};
 $('glow12').value=Math.round(glow12*100);$('glowVal12').textContent=Math.round(glow12*100)+'%';$('glow12').oninput=()=>{glow12=+$('glow12').value/100;$('glowVal12').textContent=$('glow12').value+'%';savePose12();};
 const refresh=()=>{$('compare12').textContent=enhanced12?'Materiales experimentales · restaurar v0.10':'Materiales v0.10 (estables) · probar experimental';};refresh();$('compare12').onclick=()=>{enhanced12=!enhanced12;refresh();savePose12();};
 updatePoseSliders12();
}