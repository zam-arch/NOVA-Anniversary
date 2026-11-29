
function scopeVisible88(){return scopeState88().on;}
function scopeRangeText88(now=performance.now()){
 if(!scopeVisible88()){rangeCache90.at=-Infinity;return '';}
 if(rangeCache90.map===currentMap&&now-rangeCache90.at<150)return rangeCache90.text;
 const cp=cameraPitch13(),dir=[Math.sin(yaw)*Math.cos(cp),Math.sin(cp),-Math.cos(yaw)*Math.cos(cp)];
 const max=+sn27.SNIPER_RIFLE_MAX_RANGE*.01,hit=trace27(pos,dir,max),text=(hit.target||hit.wall)&&Number.isFinite(hit.dist)&&hit.dist>=0&&hit.dist<=max?hit.dist.toFixed(2)+' m':'— m';
 rangeCache90={at:now,map:currentMap,text};return text;
}