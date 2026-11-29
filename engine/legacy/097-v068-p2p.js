

// Arena v0.68: host-selected maps, host-star FFA.
const MAPS68=/*@nap:d-f2b2359ee511@*/0;
const validMap68=id=>typeof id==='string'&&Object.hasOwn(MAPS68,id);
const mapName68=id=>validMap68(id)?MAPS68[id].name:'Mapa desconocido';

const P47_VERSION='arena-068-ffa-maps-1',P47_PREFIX='nova-arena-v068-',P47_TOPIC='nova-arena/068/rooms/v1',P47_BROKER='wss://broker.emqx.io:8084/mqtt';