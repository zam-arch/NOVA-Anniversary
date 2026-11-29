
function setupScope97(){
 const input=$('scopeZoom97');
 input.value=String(scopeMagnification97);
 input.addEventListener('input',()=>{if(!scopeVisible88()||!aim27||reloadLeft>0){input.value=String(scopeMagnification97);return;}setScopeMagnification97(input.value);updateScope88();});
 // Do not forward the slider gesture to camera or combat input.
 for(const event of ['pointerdown','pointermove','pointerup','pointercancel','touchstart','touchmove','touchend','keydown','keyup','click'])input.addEventListener(event,e=>e.stopPropagation());
}