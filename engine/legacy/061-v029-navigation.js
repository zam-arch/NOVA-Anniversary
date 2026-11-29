

function navRoute29(start,goal,limit=1600){if(typeof currentMap!=='undefined'&&currentMap==='aurora37'&&!navSegment29(start,goal)){let route=auroraRoute40(start,goal);if(route)return route;}let route=navRouteGrid32(start,goal,limit);if(!route&&limit>=1600&&Math.hypot(start[0]-goal[0],start[2]-goal[2])<=18)route=navRouteGrid32(start,goal,900,.43);return route;}
function navGroundPos29(p){return [p[0],p[1]-eyeHeight,p[2]];}