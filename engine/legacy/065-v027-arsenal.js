

// Original models/configuration/audio. Local experimental gameplay, not a recovered original runtime.
const source27=ASSETS.arsenal27;
const sn27=source27.sniper.parameters,pl27=source27.plasma.parameters,rl27=source27.rocket.parameters;
const newIds27=['sniper','plasma','rocket','drone'];
const weaponOrder27=['rifle','shotgun','sniper','plasma','rocket','pistol','drone'];
Object.assign(profiles11,{
 sniper:{label:'Francotirador',cap:+sn27.SNIPER_RIFLE_CLIP_SIZE,initial:+sn27.SNIPER_RIFLE_INITIAL_AMO,max:+sn27.SNIPER_RIFLE_MAX_AMO+ +sn27.SNIPER_RIFLE_CLIP_SIZE,reload:+sn27.SNIPER_RIFLE_RELOAD_TIME/1000},
 plasma:{label:'Plasma',cap:+pl27.PLASMAGUN_MAX_POWER_MP,initial:+pl27.PLASMAGUN_MAX_POWER_MP,max:+pl27.PLASMAGUN_MAX_POWER_MP,reload:0},
 rocket:{label:'Lanzacohetes',cap:+rl27.ROCKET_LAUNCHER_CLIP_SIZE,initial:+rl27.ROCKET_LAUNCHER_INITIAL_AMO,max:+rl27.ROCKET_LAUNCHER_MAX_AMO+ +rl27.ROCKET_LAUNCHER_CLIP_SIZE,reload:+rl27.ROCKET_LAUNCHER_RELOAD_TIME/1000}
});