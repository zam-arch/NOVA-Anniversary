

// Reuse HUD Lab's icons; bind directly to Arena, no second simulation or pointer owner.
// Screen-size-aware default anchors. Custom layouts are retained, never overwritten on resize.
const oldAnchors23={pause06:[5,7],full06:[12,7],shield10:[50,6],combat:[86,15],map:[8,32],pad:[14,77],fire:[88,77],reload:[78,89],jump:[96,91],grenade10:[95,32],skill10:[95,51]};
function anchors23(){
 const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight),cl=(v,a,b)=>Math.max(a,Math.min(b,v)),compact=h<=300;
 const u=compact?40:cl(h*.135,48,76),j=compact?91:cl(h*.32,104,166),f=compact?58:cl(h*.20,70,112),m=compact?66:cl(h*.23,84,142),t=compact?30:cl(h*.09,34,48),cw=compact?170:cl(h*.50,192,310),sw=compact?153:cl(h*.49,180,300),sh=compact?42:52,ch=compact?58:70;
 const e=12,g=12,r=w-e,b=h-e,pt=(x,y)=>[x/w*100,y/h*100];
 const fy=b-ch-g-f/2,upper=fy-f/2-g-u/2;
 return {shield10:pt(e+sw/2,e+sh/2),map:pt(r-m/2,e+m/2),pause06:pt(e+t/2,e+sh+g+t/2),full06:pt(e+t+g+t/2,e+sh+g+t/2),combat:pt(r-cw/2,b-ch/2),pad:pt(e+j/2,b-j/2),grenade10:pt(r-1.5*u-g,upper),skill10:pt(r-2.5*u-2*g,upper),fire:pt(r-f/2,fy),reload:pt(r-f-g-u/2,fy),jump:pt(r-u/2,upper)};
}

function defaults23(){const a=anchors23();return Object.fromEntries(Object.entries(a).map(([id,[x,y]])=>[id,{x,y,scale:100,opacity:100,hidden:false}]));}
function sameLayout23(a,b){return Object.keys(b).every(k=>a[k]&&['x','y','scale','opacity'].every(n=>Math.abs(a[k][n]-b[k][n])<.001)&&a[k].hidden===b[k].hidden);}
function oldDefaults23(){return Object.fromEntries(Object.entries(oldAnchors23).map(([k,[x,y]])=>[k,{x,y,scale:100,opacity:100,hidden:false}]));}