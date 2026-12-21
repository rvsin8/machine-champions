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
assert.deepEqual(pair,runGripPair());
assert.equal(pair.length,2);
assert.notEqual(pair[0].value,pair[1].value);
assert.ok(pair.every(row=>Number.isFinite(row.distance)&&row.time<=10));
const normal=runSimulation(starterDesign('scout'),{maxSeconds:10,record:false});
assert.deepEqual([pair[1].distance,pair[1].time,pair[1].checkpoints],[normal.distance,normal.time,normal.checkpoints]);
assert.throws(()=>runSimulation(starterDesign('scout'),{labWheelGrip:500}),/Invalid Grip Lab/);
console.log(JSON.stringify(pair)); 
