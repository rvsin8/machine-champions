import assert from 'node:assert/strict';
import * as CANNON from 'cannon-es';
import {
 COURSE_VERSION, LEGACY_COURSE_VERSION, PARTS, START_ZONE, analyzeDesign, cloneDesign, costOf,
 initialPlacement, isWheel, partSize, starterDesign, validateDesign,
 type Design, type ReplayFrame, type Transform, type Vec3,
} from '../lib/game/model';
import { COURSE, configureContactFriction, createSimulation, runSimulation } from '../lib/game/physics';

/** Independent corner enumeration checks the published frame geometry. */
function bounds(transform:Transform,size:Vec3,local:Vec3=[0,0,0]) {
 const quaternion=new CANNON.Quaternion(...transform.quaternion);
 const corners:Vec3[]=[];
 for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1]){
  const rotated=quaternion.vmult(new CANNON.Vec3(local[0]+x*size[0]/2,local[1]+y*size[1]/2,local[2]+z*size[2]/2));
  corners.push([transform.position[0]+rotated.x,transform.position[1]+rotated.y,transform.position[2]+rotated.z]);
 }
 return {min:[0,1,2].map(axis=>Math.min(...corners.map(p=>p[axis]))),max:[0,1,2].map(axis=>Math.max(...corners.map(p=>p[axis])))};
}
function frameGeometry(design:Design,frame:ReplayFrame) {
 const main=design.parts.find(p=>p.kind==='chassis')!;
 const cargo=bounds(frame.cargo,[.7,.7,.7]),body=bounds(frame.chassis,partSize(main),main.position);
 const onCourse=[cargo,body].every(b=>b.min[0]>=COURSE.bounds.minX-.002&&b.max[0]<=COURSE.bounds.maxX+.002&&b.min[2]>=-COURSE.bounds.halfWidth-.002&&b.max[2]<=COURSE.bounds.halfWidth+.002&&b.min[1]>-.75);
 const inFinish=onCourse&&[cargo,body].every(b=>b.min[0]>=COURSE.finishX&&b.max[0]<=COURSE.finishEndX);
 return {cargo,body,onCourse,inFinish};
}

const scout=starterDesign('scout'),hauler=starterDesign('hauler'),ram=starterDesign('ram');
const observations:Record<string,unknown>[]=[];
for(const design of [scout,hauler,ram]){
 const validation=validateDesign(design);
 assert.ok(validation.valid,validation.errors.join('; '));
 assert.ok(costOf(design)<=100);
 const before=JSON.stringify(design),simulation=createSimulation(design,{record:true});
 let state=simulation.snapshot(),heldFrames=0;
 assert.equal(state.cargo.position[0],0,'Every design begins with the cargo center on the common start line.');
 assert.equal(state.cargo.position[2],0,'Every cargo begins in the center of the course.');
 assert.equal(state.progress,0,'No design begins with credited distance.');
 while(!state.done){state=simulation.step();heldFrames=frameGeometry(design,state).inFinish?heldFrames+1:0;}
 const result=state.result!;
 assert.ok(result.success,`${design.name} must finish the calibrated standard course.`);
 assert.ok(heldFrames>=60,'Every physical corner of cargo and main body must hold the finish zone for 60 simulation steps.');
 assert.equal(result.checkpoints,4);assert.equal(result.courseVersion,COURSE_VERSION);
 assert.ok(result.time>3&&result.time<90);assert.ok(result.frames&&result.frames.length>30);
 assert.ok(frameGeometry(design,result.frames!.at(-1)!).inFinish);
 assert.equal(JSON.stringify(design),before,'Simulation must never mutate the locked machine.');
 assert.equal(simulation.step().time,state.time,'A completed simulation cannot continue earning distance.');
 simulation.dispose();simulation.dispose();
 const repeated=runSimulation(design,{record:false});
 assert.equal(repeated.time,result.time,'Identical locked designs must reproduce their fixed-step result.');
 assert.equal(repeated.distance,result.distance);assert.equal(repeated.success,result.success);
 observations.push({machine:design.name,mode:initialPlacement(design).cargoMode,cost:costOf(design),success:result.success,time:result.time});
}
assert.equal(initialPlacement(ram).cargoMode,'push');
assert.ok(!ram.parts.some(p=>p.kind==='platform'),'The third calibrated design must be a genuine deckless pusher.');
assert.equal(costOf(ram),69);
const hardScout=runSimulation(scout,{difficulty:'hard',record:false});
const hardHauler=runSimulation(hauler,{difficulty:'hard',record:false});
assert.ok(hardScout.success&&hardHauler.success,'Two distinct designs must also remain playable on the harder course.');
const hardRam=runSimulation(ram,{difficulty:'hard',record:false});
assert.ok(hardRam.time!==observations[2].time||!hardRam.success,'Hard-course obstacles must affect the actual simulation.');

const strong=runSimulation(scout,{record:false});
const weak=cloneDesign(scout);weak.power=.2;
const weakResult=runSimulation(weak,{record:false});
assert.ok(!weakResult.success||weakResult.time>strong.time+.5,'Motor power must affect real performance.');
const limited=runSimulation(scout,{maxSeconds:10,record:false});
assert.ok(!limited.success&&limited.time<=10.001&&limited.progress>0&&limited.progress<1,'Time cap must preserve a partial, unfinished result.');
assert.equal(limited.distance,Number(limited.distance.toFixed(3)));
assert.equal(limited.progress,limited.distance/54,'Official rank precision and displayed millimeter distance must agree.');

const translated=cloneDesign(scout);
for(const part of translated.parts){part.position[0]+=1;part.position[2]+=.5;}
const translatedResult=runSimulation(translated,{record:false});
assert.equal(translatedResult.time,strong.time,'Moving an entire editor assembly cannot buy a closer or sideways start.');
assert.equal(translatedResult.distance,strong.distance);
const raisedAssembly=cloneDesign(scout);for(const part of raisedAssembly.parts)part.position[1]+=1;
assert.ok(Math.abs(initialPlacement(raisedAssembly).cargo[1]-initialPlacement(scout).cargo[1])<1e-9,'Moving the whole editor assembly upward must not create extra drop energy.');
assert.equal(runSimulation(raisedAssembly,{record:false}).time,strong.time);
const raised=cloneDesign(scout);
for(const part of raised.parts)if(part.kind==='platform'||part.kind==='wall')part.position[1]+=1.35;
for(let i=0;i<4;i++)raised.parts.push({id:`tower-${i}`,kind:'beam',position:[.25,.5+i*.3,0],rotation:0});
assert.ok(validateDesign(raised).valid);
assert.ok(initialPlacement(raised).cargo[1]>initialPlacement(scout).cargo[1]+1.3,'Cargo height remains a real construction choice.');
assert.ok(analyzeDesign(raised).centerOfMass[1]>analyzeDesign(scout).centerOfMass[1]);
const raisedResult=runSimulation(raised,{record:false});
assert.ok(raisedResult.time!==strong.time||raisedResult.success!==strong.success);

// A controlled off-center motor creates a lateral load. Track width can change its outcome.
const narrow=cloneDesign(scout),wide=cloneDesign(scout);
for(const design of [narrow,wide])design.parts.find(p=>p.kind==='motor')!.position[2]=.5;
for(const part of wide.parts)if(isWheel(part))part.position[2]=Math.sign(part.position[2])*1.5;
const narrowResult=runSimulation(narrow,{record:false}),wideResult=runSimulation(wide,{record:false});
assert.ok(!narrowResult.success&&wideResult.success,'Wider wheel placement must have a physical stability effect for this asymmetric load.');
assert.equal(analyzeDesign(narrow).totalMass,analyzeDesign(wide).totalMass,'This comparison changes stance, not resources.');
for(let offset=-1;offset<narrow.parts.length;offset++){
 const permuted=cloneDesign(narrow);
 permuted.parts=offset===-1?permuted.parts.reverse():[...permuted.parts.slice(offset),...permuted.parts.slice(0,offset)];
 for(const part of permuted.parts){part.id=`reordered-${part.id}`;part.color='#abcdef';}
 const result=runSimulation(permuted,{record:false});
 assert.deepEqual([result.success,result.time,result.distance],[narrowResult.success,narrowResult.time,narrowResult.distance],'Parts insertion order, IDs, and colors cannot alter a geometrically identical machine.');
 const preview=createSimulation(permuted,{record:false}),initial=preview.snapshot();
 const wheelParts=permuted.parts.filter(isWheel),placement=initialPlacement(permuted);
 wheelParts.forEach((part,index)=>{
  assert.ok(Math.abs(initial.wheels[index].position[0]-placement.origin[0]-part.position[0])<1e-9,'Replay wheel order must still match the original design for rendering.');
  assert.ok(Math.abs(initial.wheels[index].position[2]-placement.origin[2]-part.position[2])<1e-9);
 });preview.dispose();
}

const onlyLarge=cloneDesign(scout);
for(const part of onlyLarge.parts)if(part.kind==='wheelSmall')part.kind='wheelLarge';
const largeResult=runSimulation(onlyLarge,{record:false});
assert.equal(largeResult.progress,1);
assert.equal(largeResult.success,false,'Cargo crossing the distance line is insufficient to satisfy the full delivery hold.');

// Track every step independently: the frame that first leaves the boundary cannot earn distance.
const edgeSimulation=createSimulation(narrow,{record:false});
let edge=edgeSimulation.snapshot(),validMaximum=0;
while(!edge.done){edge=edgeSimulation.step();if(frameGeometry(narrow,edge).onCourse)validMaximum=Math.max(validMaximum,Math.max(0,Math.min(54,edge.cargo.position[0])));}
assert.equal(edge.result!.reason,'Off course');
assert.ok(!frameGeometry(narrow,edge).onCourse);
assert.equal(edge.result!.distance,Number(validMaximum.toFixed(3)));
assert.equal(edgeSimulation.step().time,edge.time);edgeSimulation.dispose();

function invalid(change:(d:Design)=>void,pattern:RegExp,budget=100){const d=cloneDesign(scout);change(d);const check=validateDesign(d,budget);assert.ok(!check.valid,`Expected invalid design: ${pattern}`);assert.match(check.errors.join(' '),pattern);assert.throws(()=>createSimulation(d,{budget}),pattern);return check;}
invalid(d=>{d.parts.push({...d.parts.find(p=>p.kind==='motor')!,id:'extra-1'},{...d.parts.find(p=>p.kind==='motor')!,id:'extra-2'});},/limit|cost/);
invalid(d=>{d.parts[1].position=[4,3.5,3];},/disconnect/);
invalid(d=>{d.parts=d.parts.filter(p=>p.kind!=='motor');},/motor/);
const duplicate=invalid(d=>{d.parts.push({...d.parts.find(p=>p.kind==='wheelSmall')!,id:'overlap-wheel'});},/same space|overlap/);
assert.ok(duplicate.invalidParts!.includes('overlap-wheel'),'Invalid geometry must identify parts for the builder highlight.');
invalid(d=>{const wheel=d.parts.find(p=>p.kind==='wheelSmall')!;wheel.position[2]=0;},/buried/);
invalid(d=>{d.parts.find(p=>p.kind==='motor')!.position=[0,0,0];},/overlap too much/);
invalid(d=>{const base=d.parts.find(p=>p.kind==='chassis')!;base.position[0]=4;const deck=d.parts.find(p=>p.kind==='platform')!;deck.position[0]=-4;},/whole machine/);
invalid(d=>{d.parts[1].color='red';},/valid part colors/);
assert.equal(validateDesign(scout,100,'mc-unknown').valid,false);
assert.throws(()=>createSimulation(scout,{courseVersion:'mc-unknown'}),/version/);
const blocked=cloneDesign(ram);blocked.parts.push({id:'cargo-obstruction',kind:'beam',position:[2.65,-.45,0],rotation:90});
assert.match(validateDesign(blocked).errors.join(' '),/starting cargo overlaps/);
for(const d of [scout,hauler,ram]){const start=initialPlacement(d);for(const part of d.parts){const size=partSize(part);assert.ok(part.position[0]+start.origin[0]-size[0]/2>=START_ZONE.minX);assert.ok(part.position[0]+start.origin[0]+size[0]/2<=START_ZONE.maxX);assert.ok(Math.abs(part.position[2]+start.origin[2])+size[2]/2<=START_ZONE.halfWidth);}}
const gapMiddle=(COURSE.gap[0]+COURSE.gap[1])/2;
assert.ok(COURSE.gap[1]-COURSE.gap[0]>.6,'The advertised small gap must have a physical opening.');
for(const surface of COURSE.surfaces){
 const q=new CANNON.Quaternion().setFromEuler(...surface.rotation);
 const box=bounds({position:surface.position,quaternion:[q.x,q.y,q.z,q.w]},surface.size);
 assert.ok(!(box.min[0]<gapMiddle&&box.max[0]>gapMiddle&&box.max[1]>=-.01),'No collision surface may silently bridge the visual gap.');
}

// Analytical sliding-crate check exercises the same friction setup used by the game.
let frictionCases=0,maxRelativeError=0;
for(const mass of [1,2.5,8])for(const dt of [1/30,1/60,1/120])for(const mu of [.2,.55,.9]){
 const world=new CANNON.World({gravity:new CANNON.Vec3(0,-9.82,0)});
 (world.solver as CANNON.GSSolver).iterations=18;configureContactFriction(world,dt);
 const material=new CANNON.Material(),ground=new CANNON.Material();
 world.addContactMaterial(new CANNON.ContactMaterial(material,ground,{friction:mu,restitution:0}));
 world.addBody(new CANNON.Body({mass:0,material:ground,shape:new CANNON.Box(new CANNON.Vec3(100,.3,20)),position:new CANNON.Vec3(0,-.3,0)}));
 const cube=new CANNON.Body({mass,material,shape:new CANNON.Box(new CANNON.Vec3(.35,.35,.35)),position:new CANNON.Vec3(0,.36,0),linearDamping:0,angularDamping:0,fixedRotation:true});world.addBody(cube);
 for(let n=0;n<Math.round(.5/dt);n++)world.step(dt);cube.velocity.set(5,0,0);
 const velocity:number[]=[];
 for(let n=1;n<=Math.round(.3/dt);n++){world.step(dt);if(n===Math.round(.1/dt)||n===Math.round(.3/dt))velocity.push(cube.velocity.x);}
 const measured=(velocity[0]-velocity[1])/.2,expected=mu*9.82;
 const error=Math.abs(measured-expected)/expected;maxRelativeError=Math.max(maxRelativeError,error);
 assert.ok(error<.01,`Sliding friction must produce μg deceleration: mass=${mass}, dt=${dt}, μ=${mu}, measured=${measured}, expected=${expected}.`);frictionCases++;
}

// Pre-upgrade rooms use their unchanged engine and original starter settings.
for(const [variant,power,difficulty,time] of [['scout',.65,'standard',18.55],['hauler',.8,'standard',13.817],['scout',.2,'standard',22.85],['scout',.65,'hard',14.233]] as const){
 const design=starterDesign(variant,LEGACY_COURSE_VERSION);design.power=power;
 const preview=createSimulation(design,{courseVersion:LEGACY_COURSE_VERSION,record:false}),initial=preview.snapshot();
 const placement=initialPlacement(design,LEGACY_COURSE_VERSION);
 initial.cargo.position.forEach((value,axis)=>assert.ok(Math.abs(value-placement.cargo[axis])<1e-9,'Legacy visual cargo preview must match its preserved physics.'));
 initial.chassis.position.forEach((value,axis)=>assert.ok(Math.abs(value-placement.origin[axis])<1e-9));preview.dispose();
 const result=runSimulation(design,{courseVersion:LEGACY_COURSE_VERSION,difficulty,record:false});
 assert.equal(result.time,time,`Legacy ${variant} ${difficulty} result must remain unchanged.`);
 assert.ok(result.success);assert.equal(result.courseVersion,LEGACY_COURSE_VERSION);
}
console.log('Calibrated v2 machines:',JSON.stringify(observations));
console.log('Controlled comparisons:',JSON.stringify({lowPower:weakResult.time,raisedCargo:raisedResult.time,narrowLoad:narrowResult.reason,wideLoad:wideResult.time,largeRadius:largeResult.reason,hardScout:hardScout.time,hardHauler:hardHauler.time,hardRam:hardRam.reason}));
console.log(`Friction: ${frictionCases} independent mass/timestep/coefficient cases; max relative error ${maxRelativeError}.`);
console.log('Physics checks passed: carry and push delivery, exact one-second full-body finish, deterministic locked designs, engineering effects, geometry validation, canonical scoring, off-course termination, friction units, and unchanged legacy rooms.');
