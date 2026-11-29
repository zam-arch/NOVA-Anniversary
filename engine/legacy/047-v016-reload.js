

// Original clips, independently reconstructed shell-by-shell sequencing.
let reloadPhase16='',reloadElapsed16=0,reloadInserted16=false,ammoVisible16=false,shotSampleTime16=0;
const insertion16=.299; // 5599-5300 ms: original cartucho returns to parked position
function clearReload16(){reloadPhase16='';reloadElapsed16=0;reloadInserted16=false;ammoVisible16=false;}
function beginShotReload16(){reloadPhase16='reload_start';reloadElapsed16=0;reloadInserted16=false;reloadLeft=shotClips11.reload_start.duration+Math.min(cap-clip,reserve)*shotClips11.reload_midle.duration+shotClips11.reload_end.duration;return true;}
function stepShotReload16(dt){while(dt>0&&reloadPhase16){const duration=shotClips11[reloadPhase16].duration,step=Math.min(dt,Math.max(0,duration-reloadElapsed16));reloadElapsed16+=step;dt-=step;reloadLeft=Math.max(0,reloadLeft-step);
 if(reloadPhase16==='reload_midle'&&!reloadInserted16&&reloadElapsed16>=insertion16-1e-6){if(reserve>0&&clip<cap){clip++;reserve--;playSound('shotgun_sfx_reload');}reloadInserted16=true;}
 if(reloadElapsed16>=duration-1e-6){if(reloadPhase16==='reload_end'){clearReload16();reloadLeft=0;break;}reloadPhase16=clip<cap&&reserve>0?'reload_midle':'reload_end';reloadElapsed16=0;reloadInserted16=false;}else break;}}