
let previewPortals19=false,depthBunker19=true;
function drawPortals19(m,w,h){if(!previewPortals19||currentMap!=='mp_bunker_01')return;for(let r of ASSETS.mapDetails18.portalCandidates){let e={...r,p:entityPoint(r)};let a=matmul(m,entityTransform(e));for(let g of mapModels['portal_respawn_recovered19.bdae']||[]){if(g.part!=='shadow01-mesh')drawExtra(g,a,w,h);}}}