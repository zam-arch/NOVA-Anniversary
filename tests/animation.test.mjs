import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const ctx=vm.createContext({atob,Uint8Array,DataView});
for(const f of ['skin56-runtime.js','fiend82.js','character-pose112.js'])vm.runInContext(readFileSync(new URL('../engine/'+f,import.meta.url),'utf8'),ctx);
function run(s){return JSON.parse(JSON.stringify(vm.runInContext(s,ctx)));}
test('synthetic identity transform',()=>assert.deepEqual(run('skin56TRS([0,0,0,0,0,0,1,1,1,1])'),[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]));
test('synthetic hierarchy',()=>assert.deepEqual(run("characterPose112({nodes:[{parent:-1,transform:[1,2,3,0,0,0,1,1,1,1]},{parent:0,transform:[4,5,6,0,0,0,1,1,1,1]}],skins:[]},[],0,0).joints"),[[1,2,3],[5,7,9]]));
test('interpolation',()=>assert.deepEqual(run("fiend82Key({keys:2,components:3,kind:'translation',times:[0,10],values:[0,2,4,10,12,14]},5)"),[5,7,9]));
test('loop and clamp',()=>assert.deepEqual(run("[fiend82FrameTime({start:10,end:20},25,true),fiend82FrameTime({start:10,end:20},25,false)]"),[15,20]));
test('invalid transform fails',()=>assert.throws(()=>run('skin56TRS([0])'),/invalid transform/));
test('synthetic skinning',()=>assert.deepEqual(run("(()=>{const I=skin56TRS([0,0,0,0,0,0,1,1,1,1]);return skin56Pose({positions:[[1,2,3]],counts:[1],joints:[0],weights:[1],inverseBind:[I],bindShape:I},[skin56TRS([4,5,6,0,0,0,1,1,1,1])]);})()"),[[5,7,9]]));
