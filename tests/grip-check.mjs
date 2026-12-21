import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {build} from 'esbuild';
const roots=await build({
 stdin:{contents:`
 import {runGripPair} from './lib/game/grip-lab';
 import {starterDesign} from './lib/game/model';
 import {runSimulation} from './lib/game/physics';
 export {runGripPair,starterDesign,runSimulation};`,resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'esm',packages:'external',write:false
});
const leaf=await mkdtemp('tests/.grip-');
const entry=resolve(leaf,'run.mjs');
await writeFile(entry,roots.outputFiles[0].text);
let api;
try{api=await import(pathToFileURL(entry).href);}finally{await rm(leaf,{recursive:true,force:true});}
const {runGripPair,starterDesign,runSimulation}=api;
const pair=runGripPair();
assert.deepEqual(pair,runGripPair(),'The complete paired outcomes must repeat exactly');
assert.equal(pair.length,2);
assert.notEqual(pair[0].value,pair[1].value);
for (const row of pair) {
 assert.ok(Number.isFinite(row.distance), row.name + ': finite cargo distance');
 assert.equal(row.success, false, row.name + ': no delivery');
 assert.equal(row.time, 10, row.name + ': fixed 10-second deadline');
 assert.equal(row.reason, 'Time limit reached');
}
const normal=runSimulation(starterDesign('scout'),{maxSeconds:10,record:false});
const {success,distance,checkpoints,time,reason}=normal;
assert.deepEqual(pair[1],{name:'Standard grip',value:3.5,success,distance,checkpoints,time,reason},'Standard grip must match the unmodified default run');
assert.throws(()=>runSimulation(starterDesign('scout'),{labWheelGrip:500}),/Invalid Grip Lab/);
console.log('Grip Lab PASS: paired runs repeat exactly; standard grip equals default; neither run delivered by 10 s.');
console.log(JSON.stringify(pair)); 
