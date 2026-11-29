
function sniperWorldFov75(){const p=active11==='sniper'?clamp(sniperZoom75(),0,1):0;const target=2*Math.atan(Math.tan(worldFov*Math.PI/360)/scopeMagnification97)*180/Math.PI;return worldFov+(target-worldFov)*p;}
function sniperHide75(){return !sniperLab73.active&&sniperZoom75()>=.999999&&!(sniperCombatActive74&&sniperAim75.reload);}