
function scopeState88(){
 const zoom=sniperZoom75(),alpha=Math.max(0,Math.min(1,(zoom-.55)/.23));
 const eligible=active11==='sniper'&&arenaActive&&mode===1&&!menuActive17&&!hudEdit10&&!blockedInput()&&!document.body.classList.contains('weaponOpen')&&animPreview==='auto'&&!sniperLab73.active;
 return {zoom,alpha,on:eligible&&alpha>.01};
}