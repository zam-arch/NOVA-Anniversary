
let weaponGroups27={},rockets27=[],rocketGroup27=null,aim27=false,plasmaRecovery27=0;
function reset27(){rockets27=[];aim27=false;plasmaRecovery27=0;for(const id of newIds27)stock11[id]={owned:false,clip:0,reserve:0};}
function grant27(id){if(id==='drone'&&!droneLocal81())return false;if(!newIds27.includes(id))return false;return addAmmo11(id,profiles11[id].initial,true);}
function toggleAim27(){if(active11!=='sniper'||blockedInput()||mode!==1||!arenaActive||hudEdit10)return false;aim27=!aim27;updateHud27();return true;}