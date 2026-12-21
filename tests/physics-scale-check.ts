import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { COURSE_VERSION, cloneDesign, starterDesign, validateDesign, type Entry, type RunResult } from '../lib/game/model';
import { runSimulation } from '../lib/game/physics';
import { bestResult, getFirstPlaceTie, rankEntries, resolveSeededTie } from '../lib/game/tournament';

// This exercises 100 complete frozen entries with recorded replays. It measures
// the physics engine on this host, not browser rendering or internet latency.
const started=performance.now(),latencies:number[]=[];
const entries:Entry[]=Array.from({length:100},(_,index)=>{
 const design=starterDesign((['scout','hauler','ram'] as const)[index%3]);
 design.name=`Scale machine ${index+1}`;design.power=Number((.35+(index%13)*.05).toFixed(2));
 design.color=`#${(0x100000+index*159).toString(16).padStart(6,'0')}`;
 assert.ok(validateDesign(design).valid);
 return{id:`entry-${String(index+1).padStart(3,'0')}`,nickname:`Student ${index+1}`,design,ready:true,results:[],reflections:[],lockedAt:Date.now()};
});
const summary=(r:RunResult)=>({success:r.success,time:r.time,distance:r.distance,progress:r.progress,checkpoints:r.checkpoints,cost:r.cost,reason:r.reason,courseVersion:r.courseVersion,difficulty:r.difficulty});
for(const [index,entry] of entries.entries()){
 const frozen=JSON.stringify(entry.design);
 for(let attempt=0;attempt<3;attempt++){
  const at=performance.now();const result=runSimulation(entry.design,{record:true,courseVersion:COURSE_VERSION});latencies.push(performance.now()-at);
  assert.ok([result.time,result.distance,result.progress].every(Number.isFinite));
  if(entry.results[0])assert.deepEqual(summary(result),summary(entry.results[0]),'Repeated official outcomes must match for every locked design.');
  entry.results.push(result);
 }
 assert.equal(JSON.stringify(entry.design),frozen);
 if((index+1)%25===0)console.log(`Physics scale progress: ${index+1}/100 entries, ${(index+1)*3} official runs.`);
}
const standardEnded=performance.now(),tied=getFirstPlaceTie(entries);
assert.ok(entries.every(entry=>entry.results.length===3));
let finalists=tied,championId=tied[0],drawUsed=false;
if(tied.length>1){
 for(const entry of entries.filter(entry=>tied.includes(entry.id))){entry.originalDesign=cloneDesign(entry.design);entry.results.push(runSimulation(entry.design,{difficulty:'hard',record:true,courseVersion:COURSE_VERSION}));}
 finalists=getFirstPlaceTie(entries,'hard');
 championId=finalists[0];
 if(finalists.length>1){championId=resolveSeededTie(finalists,'engine-scale-preannounced-v2').championId!;drawUsed=true;}
}
assert.equal(entries.filter(entry=>entry.id===championId).length,1,'A complete 100-entry tournament must resolve exactly one champion.');
assert.ok(tied.includes(championId),'Only tied first-place standard finalists can advance to the final decision.');
assert.ok(finalists.includes(championId));
const sorted=latencies.slice().sort((a,b)=>a-b),allResults=entries.flatMap(entry=>entry.results);
console.log(JSON.stringify({
 check:'100 entries / 300 real physics attempts',courseVersion:COURSE_VERSION,entries:entries.length,officialStandardAttempts:300,
 successfulEntries:entries.filter(entry=>bestResult(entry)?.success).length,standardBatchMs:Math.round(standardEnded-started),totalMs:Math.round(performance.now()-started),
 attemptMs:{p50:Number(sorted[Math.floor(sorted.length*.5)].toFixed(2)),p95:Number(sorted[Math.floor(sorted.length*.95)].toFixed(2)),max:Number(sorted.at(-1)!.toFixed(2))},
 replayFrames:allResults.reduce((sum,result)=>sum+(result.frames?.length??0),0),serializedResultsBytes:Buffer.byteLength(JSON.stringify(allResults)),heapUsedMB:Math.round(process.memoryUsage().heapUsed/1024/1024),rssMB:Math.round(process.memoryUsage().rss/1024/1024),
 firstPlaceStandardTies:tied.length,hardAttempts:allResults.length-300,remainingTies:finalists.length,drawUsed,championCount:1,winningStandardResult:summary(bestResult(entries.find(entry=>entry.id===championId)!)!),
 firstThree:rankEntries(entries).slice(0,3).map(entry=>({nickname:entry.nickname,result:summary(bestResult(entry)!)})),
},null,2));
