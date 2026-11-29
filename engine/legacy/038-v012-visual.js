

// Arena 0.12: reversible material pipeline and per-weapon view calibration.
let enhanced12=false,glow12=.48,textureStatus12=new Map();
function materialKind12(name,material,part){
 const n=(name||'').split('/').pop().toLowerCase(),m=material||'';
 if(n==='powerups.tga'&&/^___30_/.test(m))return 3; // original vertex colors, near-constant white UV
 if(n==='powerups.tga'&&/^___10_/.test(m))return 4; // experimental colored outline
 if(n==='jump_pad_anim.tga')return 0;
 if(/^___10_/.test(m)&&(/nomipmap|shotgun\.tga|rocketlauncher_mp\.tga/i.test(n)))return 2;
 return materialKind(name);
}
function blended12(g){return [1,2,4].includes(effectiveKind(g));}
function worldPass12(m,w,h){
 if(mapFix20&&gl&&!wire&&textured&&materialFix){worldPass20(m,w,h);return;}
 if(!enhanced12){drawPads07(m,w,h);drawPortals19(m,w,h);if(doorPreview){for(let e of doors){for(let g of e.groups){if(!entityHidden(e,g))drawExtra(g,matmul(m,doorMatrix(e,g)),w,h);}}}for(let e of pickups){if(e.cool)continue;let v=pickupVisual66(e),a=matmul(m,v.matrix);for(let g of v.groups)drawExtra(g,a,w,h);}if(arenaActive&&mode===1){for(let t of targets){if(!t.cool)for(const e of hordeVisual26(t))drawExtra(e.g,matmul(m,e.matrix),w,h);}if(gl)drawWorldTransparents(m);drawRockets27(m,w,h);grenadeDraw65(m,w,h);if(gl)gl.clear(gl.DEPTH_BUFFER_BIT);drawViewWeapon(w,h);}else if(gl)drawWorldTransparents(m);return;}

 const entries=[];
 drawPortals19(m,w,h);
 function entry(g,model){if(isHidden(g))return;const matrix=matmul(m,model);if(gl&&blended12(g)){entries.push({g,matrix,center:pointMatrix(model,g.center||[0,0,0]),world:false});}else drawExtra(g,matrix,w,h);}
 for(let e of jumpPads)for(let g of e.groups.length?e.groups:[markerModel])entry(g,e.matrix);
 if(doorPreview)for(let e of doors)for(let g of e.groups)if(!entityHidden(e,g))entry(g,doorMatrix(e,g));
 for(let e of pickups)if(!e.cool){let v=pickupVisual66(e);for(let g of v.groups)entry(g,v.matrix);}
 if(arenaActive&&mode===1)for(let t of targets)if(!t.cool)for(const e of hordeVisual26(t))entry(e.g,e.matrix);
 if(gl&&!wire&&textured&&materialFix){
  for(let g of groups)if(!isHidden(g)&&blended12(g))entries.push({g,matrix:m,center:g.center,world:true});
  entries.sort((a,b)=>Math.hypot(...sub(b.center,pos))-Math.hypot(...sub(a.center,pos)));
  for(let e of entries)if(e.world)drawWorldGroup(e.g,e.matrix);else drawExtra(e.g,e.matrix,w,h);
  setMaterial(0);
 }
 if(arenaActive&&mode===1){drawRockets27(m,w,h);grenadeDraw65(m,w,h);if(gl)gl.clear(gl.DEPTH_BUFFER_BIT);drawViewWeapon(w,h);}
}