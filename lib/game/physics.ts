import * as CANNON from 'cannon-es';
import { COURSE_VERSION, LEGACY_COURSE_VERSION, PARTS, SUSPENSION_REST_LENGTH, costOf, initialPlacement, isWheel, partSize, uid, validateDesign } from './model';
import { createSimulation as createLegacySimulation } from './physics-legacy';
import type { Design, Part, ReplayFrame, RunResult, SimulationSnapshot, Transform, Vec3 } from './model';

export type SurfaceSpec = { id:string; position:Vec3; size:Vec3; rotation:Vec3; color:string; kind:'road'|'ramp'|'rough' };
const surface=(id:string,position:Vec3,size:Vec3,kind:SurfaceSpec['kind']='road',angle=0):SurfaceSpec=>({id,position,size,rotation:[0,0,angle],color:kind==='ramp'?'#f2c965':kind==='rough'?'#9bafbd':'#b9cad5',kind});
export const COURSE = {
 length:60,width:8,startX:0,finishX:54,finishEndX:66,
 gap:[34,34.65] as [number,number],
 checkpoints:[{x:26,label:'Ramp'},{x:32,label:'Rough ground'},{x:37,label:'Gap'},{x:46,label:'Barrier'}],
 bounds:{minX:-8,maxX:70,halfWidth:4},
 surfaces:[
  surface('start-road',[12,-.3,0],[44,.6,8]),
  surface('finish-road',[52.325,-.3,0],[35.35,.6,8]),
  surface('ramp-up',[14.5,.477,0],[Math.hypot(7,1.2),.25,7.6],'ramp',Math.atan2(1.2,7)),
  surface('ramp-top',[19.5,.6,0],[3,1.2,7.6],'ramp'),
  surface('ramp-down',[23.5,.479,0],[Math.hypot(5,1.2),.25,7.6],'ramp',-Math.atan2(1.2,5)),
  surface('rough-one',[28,.055,0],[.65,.11,7.6],'rough'),
  surface('rough-two',[29.5,.075,0],[.7,.15,7.6],'rough'),
  surface('rough-three',[31,.045,0],[.7,.09,7.6],'rough'),
 ] as SurfaceSpec[],
 barrier:{position:[43,.55,0] as Vec3,size:[.35,1.1,5.6] as Vec3},
};

export type SimulationOptions = { difficulty?:'standard'|'hard'; maxSeconds?:number; record?:boolean; budget?:number; courseVersion?:string; labWheelGrip?:number };
export type Simulation = { step:()=>SimulationSnapshot; snapshot:()=>SimulationSnapshot; dispose:()=>void };
const DT=1/60;
const v=(a:Vec3)=>new CANNON.Vec3(...a);
const tuple=(a:CANNON.Vec3):Vec3=>[a.x,a.y,a.z];
const transform=(body:CANNON.Body):Transform=>({position:tuple(body.position),quaternion:[body.quaternion.x,body.quaternion.y,body.quaternion.z,body.quaternion.w]});
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));

/** Convert Cannon's mass-based Coulomb caps to impulses for this fixed timestep. */
export function configureContactFriction(world:CANNON.World,timestep:number):void {
 // Average a box manifold into one friction pair. Independent caps at every
 // corner otherwise multiply sliding resistance by the number of contacts.
 world.narrowphase.enableFrictionReduction=true;
 // GSSolver clamps lambda before applying it to body velocities. Its cap is
 // therefore an impulse (N·s), while Narrowphase starts from μ × mass × gravity.
 world.frictionGravity=world.gravity.scale(timestep);
}

/** Both live playback and official trials use this identical fixed-step simulation. */
export function createSimulation(design:Design,options:SimulationOptions={}):Simulation {
 if(options.labWheelGrip!==undefined && (![0.15,3.5].includes(options.labWheelGrip) || options.courseVersion===LEGACY_COURSE_VERSION))throw new Error('Invalid Grip Lab setting');
 if(options.courseVersion===LEGACY_COURSE_VERSION)return createLegacySimulation(design,options);
 if(options.courseVersion&&options.courseVersion!==COURSE_VERSION)throw new Error('This course version is not supported. Start a new tournament.');
 const validation=validateDesign(design,options.budget??100,COURSE_VERSION);
 if(!validation.valid)throw new Error(validation.errors.join(' '));
 // Identical geometry must not inherit a different numerical outcome from the
 // order in which a student added, duplicated, or imported its parts.
 const assemblyOrder=['chassis','motor','platform','wheelSmall','wheelLarge','wall','pusher','beam'];
 const parts=[...design.parts].sort((a,b)=>assemblyOrder.indexOf(a.kind)-assemblyOrder.indexOf(b.kind)||a.rotation%180-b.rotation%180||a.position[2]-b.position[2]||a.position[0]-b.position[0]||a.position[1]-b.position[1]);
 const difficulty=options.difficulty??'standard';
 const hard=difficulty==='hard';
 const maxSeconds=clamp(options.maxSeconds??90,10,180);
 const world=new CANNON.World({gravity:new CANNON.Vec3(0,-9.82,0),allowSleep:true});
 world.broadphase=new CANNON.SAPBroadphase(world);
 configureContactFriction(world,DT);
 const solver=world.solver as CANNON.GSSolver;solver.iterations=18;solver.tolerance=.0001;
 world.defaultContactMaterial.friction=.7;
 world.defaultContactMaterial.restitution=0;
 world.defaultContactMaterial.contactEquationStiffness=1e7;
 world.defaultContactMaterial.contactEquationRelaxation=4;
 const roadMaterial=new CANNON.Material('course');
 const machineMaterial=new CANNON.Material('machine');
 const cargoMaterial=new CANNON.Material('cargo');
 const barrierMaterial=new CANNON.Material('barrier');
 world.addContactMaterial(new CANNON.ContactMaterial(machineMaterial,roadMaterial,{friction:.5,restitution:0}));
 world.addContactMaterial(new CANNON.ContactMaterial(machineMaterial,cargoMaterial,{friction:.9,restitution:0,contactEquationStiffness:1e7,contactEquationRelaxation:4}));
 world.addContactMaterial(new CANNON.ContactMaterial(cargoMaterial,roadMaterial,{friction:.55,restitution:.01}));
 world.addContactMaterial(new CANNON.ContactMaterial(barrierMaterial,roadMaterial,{friction:.25,restitution:0}));

 for(const spec of COURSE.surfaces){
  const s=[...spec.size] as Vec3,p=[...spec.position] as Vec3,r=[...spec.rotation] as Vec3;
  if(hard&&spec.id.startsWith('rough')){s[1]*=1.6;p[1]=s[1]/2;}
  const b=new CANNON.Body({mass:0,material:roadMaterial,position:v(p)});
  b.addShape(new CANNON.Box(new CANNON.Vec3(s[0]/2,s[1]/2,s[2]/2)));
  b.quaternion.setFromEuler(...r);world.addBody(b);
 }
 // A fall reaches this lower safety floor, never a shortcut to the finish.
 const abyss=new CANNON.Body({mass:0,material:roadMaterial,position:new CANNON.Vec3(30,-8,0)});
 abyss.addShape(new CANNON.Box(new CANNON.Vec3(70,.25,25)));world.addBody(abyss);

 const totalMass=parts.reduce((n,p)=>n+PARTS[p.kind].mass,0);
 const center=new CANNON.Vec3();
 for(const p of parts){const m=PARTS[p.kind].mass;center.x+=p.position[0]*m;center.y+=p.position[1]*m;center.z+=p.position[2]*m;}
 center.scale(1/totalMass,center);
 const corePart=parts.find(p=>p.kind==='chassis')!;
 const placement=initialPlacement(design);
 const [startOriginX,originY,startOriginZ]=placement.origin;
 const wheelParts=parts.filter(isWheel);
 const outputWheelOrder=design.parts.filter(isWheel).map(p=>wheelParts.findIndex(w=>w.id===p.id));
 const restLength=SUSPENSION_REST_LENGTH;
 const chassis=new CANNON.Body({mass:totalMass,material:machineMaterial,position:new CANNON.Vec3(startOriginX+center.x,originY+center.y,startOriginZ+center.z),linearDamping:.055,angularDamping:.16,allowSleep:false});
 for(const p of parts.filter(p=>!isWheel(p))){
  const size=partSize(p);
  chassis.addShape(new CANNON.Box(new CANNON.Vec3(size[0]/2,size[1]/2,size[2]/2)),new CANNON.Vec3(p.position[0]-center.x,p.position[1]-center.y,p.position[2]-center.z));
 }
 // Preserve the actual weight distribution rather than treating all parts as a uniform box.
 const inertia=new CANNON.Vec3();
 for(const p of parts){const [sx,sy,sz]=partSize(p),m=PARTS[p.kind].mass,dx=p.position[0]-center.x,dy=p.position[1]-center.y,dz=p.position[2]-center.z;inertia.x+=m*((sy*sy+sz*sz)/12+dy*dy+dz*dz);inertia.y+=m*((sx*sx+sz*sz)/12+dx*dx+dz*dz);inertia.z+=m*((sx*sx+sy*sy)/12+dx*dx+dy*dy);}
 chassis.inertia.copy(inertia);chassis.invInertia.set(1/inertia.x,1/inertia.y,1/inertia.z);chassis.updateInertiaWorld(true);
 const vehicle=new CANNON.RaycastVehicle({chassisBody:chassis,indexRightAxis:2,indexUpAxis:1,indexForwardAxis:0});
 for(const p of wheelParts){
  vehicle.addWheel({radius:PARTS[p.kind].size[1]/2,directionLocal:new CANNON.Vec3(0,-1,0),axleLocal:new CANNON.Vec3(0,0,1),chassisConnectionPointLocal:new CANNON.Vec3(p.position[0]-center.x,p.position[1]-center.y,p.position[2]-center.z),suspensionRestLength:restLength,suspensionStiffness:65,dampingRelaxation:5.5,dampingCompression:5,frictionSlip:options.labWheelGrip??3.5,maxSuspensionForce:10000,rollInfluence:1,maxSuspensionTravel:.22,customSlidingRotationalSpeed:-5,useCustomSlidingRotationalSpeed:false});
 }
 vehicle.addToWorld(world);
 const platform=parts.filter(p=>p.kind==='platform').sort((a,b)=>b.position[1]-a.position[1])[0];
 const cargoPosition=placement.cargo;
 const cargo=new CANNON.Body({mass:2.5,material:cargoMaterial,position:v(cargoPosition),linearDamping:.035,angularDamping:.08,allowSleep:false});
 cargo.addShape(new CANNON.Box(new CANNON.Vec3(.35,.35,.35)));world.addBody(cargo);
 const barrier=new CANNON.Body({mass:hard?4:2,material:barrierMaterial,position:v(COURSE.barrier.position),linearDamping:.12,angularDamping:.15});
 barrier.addShape(new CANNON.Box(new CANNON.Vec3(...COURSE.barrier.size.map(n=>n/2) as Vec3)));world.addBody(barrier);
 let steps=0,done=false,result:RunResult|undefined,validDistance=0,checkpoint=0,hold=0,lastProgress=0,lastProgressTime=0;
 let offcourse=false,tipped=false,spilled=false,disposed=false;
 const events:string[]=[];
 const frames:ReplayFrame[]=[];
 const motors=parts.filter(p=>p.kind==='motor').length;
 const engineForce=100*motors*design.power;
 const topSpeed=4+design.power*2;
 const scoringDistance=COURSE.finishX-COURSE.startX;
 const origin=()=>{const offset=chassis.quaternion.vmult(center);return chassis.position.vsub(offset);};
 const corePosition=()=>origin().vadd(chassis.quaternion.vmult(v(corePart.position)));
 const coreHalf=v(partSize(corePart)).scale(.5);
 const rotatedHalf=(half:CANNON.Vec3,q:CANNON.Quaternion)=>{
  const x=q.vmult(new CANNON.Vec3(half.x,0,0)),y=q.vmult(new CANNON.Vec3(0,half.y,0)),z=q.vmult(new CANNON.Vec3(0,0,half.z));
  return new CANNON.Vec3(Math.abs(x.x)+Math.abs(y.x)+Math.abs(z.x),Math.abs(x.y)+Math.abs(y.y)+Math.abs(z.y),Math.abs(x.z)+Math.abs(y.z)+Math.abs(z.z));
 };
 const cargoHalf=new CANNON.Vec3(.35,.35,.35);
 const insideCourse=(position:CANNON.Vec3,half:CANNON.Vec3)=>position.x-half.x>=COURSE.bounds.minX-.002&&position.x+half.x<=COURSE.bounds.maxX+.002&&Math.abs(position.z)+half.z<=COURSE.bounds.halfWidth+.002&&position.y-half.y>-.75;

 const getFrame=():ReplayFrame=>{
  const p=origin();
  const physicalWheels=vehicle.wheelInfos.map((_,i)=>{vehicle.updateWheelTransform(i);const w=vehicle.wheelInfos[i].worldTransform;return {position:tuple(w.position),quaternion:[w.quaternion.x,w.quaternion.y,w.quaternion.z,w.quaternion.w] as [number,number,number,number]};});
  const wheels=outputWheelOrder.map(i=>physicalWheels[i]);
  return {time:steps*DT,chassis:{position:tuple(p),quaternion:[chassis.quaternion.x,chassis.quaternion.y,chassis.quaternion.z,chassis.quaternion.w]},cargo:transform(cargo),wheels,barrier:transform(barrier),progress:clamp(validDistance/scoringDistance,0,1)};
 };
 const snapshot=():SimulationSnapshot=>({...getFrame(),done,result,speed:Math.hypot(chassis.velocity.x,chassis.velocity.z),checkpoint});
 const finish=(success:boolean,reason:string)=>{
  if(done)return;done=true;
  if(success)events.push('Delivery complete: machine and cargo held the finish zone for one second.');
  const frame=getFrame();if(options.record!==false)frames.push(frame);
  // Publish and rank one canonical millimeter measurement. Hidden floating-point
  // differences must not break a tie between visibly identical official distances.
  const distance=Number(validDistance.toFixed(3));
  result={id:uid(),success,time:Number((steps*DT).toFixed(3)),progress:success?1:clamp(distance/scoringDistance,0,1),distance,checkpoints:checkpoint,cost:costOf(design),reason,events:[...events],courseVersion:COURSE_VERSION,difficulty,...(options.record!==false?{frames}:{} )};
 };
 const step=():SimulationSnapshot=>{
  if(done||disposed)return snapshot();
  const forward=chassis.quaternion.vmult(new CANNON.Vec3(1,0,0));
  const speed=chassis.velocity.dot(forward);
  // A common motor governor sets speed; no forces hold the machine upright or on course.
  const throttle=clamp((topSpeed-speed)*.8,0,1);
  for(let i=0;i<wheelParts.length;i++){
   vehicle.applyEngineForce(engineForce*throttle/wheelParts.length,i);
   vehicle.setBrake(speed>topSpeed+.4?.08:0,i);
  }
  world.step(DT);steps++;
  const t=steps*DT,bodyPos=corePosition();
  const cargoExtent=rotatedHalf(cargoHalf,cargo.quaternion),coreExtent=rotatedHalf(coreHalf,chassis.quaternion);
  const cargoOnCourse=insideCourse(cargo.position,cargoExtent);
  const machineOnCourse=insideCourse(bodyPos,coreExtent);
  if(!cargoOnCourse||!machineOnCourse){offcourse=true;events.push('Machine or cargo left the marked course.');finish(false,'Off course');}
  if(cargoOnCourse&&machineOnCourse&&!offcourse){validDistance=Math.max(validDistance,clamp(cargo.position.x-COURSE.startX,0,scoringDistance));}
  const newCheckpoint=COURSE.checkpoints.filter(c=>cargo.position.x>c.x&&cargoOnCourse).length;
  if(newCheckpoint>checkpoint&&!offcourse){for(let i=checkpoint;i<newCheckpoint;i++)events.push(`${COURSE.checkpoints[i].label} cleared at ${t.toFixed(1)} s.`);checkpoint=newCheckpoint;}
  const up=chassis.quaternion.vmult(new CANNON.Vec3(0,1,0));
  if(up.y<.45&&!tipped){tipped=true;events.push('The machine tipped. A wider track or lower center of mass may help.');}
  if(platform&&!spilled&&cargo.position.y<bodyPos.y+.2&&Math.hypot(cargo.position.x-bodyPos.x,cargo.position.z-bodyPos.z)>1.6){spilled=true;events.push('Cargo left the deck. Check its position, retaining walls, and motor power.');}
  const inFinish=checkpoint===COURSE.checkpoints.length&&cargoOnCourse&&machineOnCourse&&cargo.position.x-cargoExtent.x>=COURSE.finishX&&cargo.position.x+cargoExtent.x<=COURSE.finishEndX&&bodyPos.x-coreExtent.x>=COURSE.finishX&&bodyPos.x+coreExtent.x<=COURSE.finishEndX;
  hold=inFinish?hold+DT:0;
  if(hold>=1-1e-8&&!offcourse)finish(true,'Delivered');
  if(validDistance>lastProgress+.25){lastProgress=validDistance;lastProgressTime=t;}
  if(!done&&t>12&&t-lastProgressTime>10)finish(false,spilled?'Cargo stopped progressing':tipped?'Machine tipped':'Machine stalled');
  if(!done&&t>=maxSeconds-1e-8)finish(false,'Time limit reached');
  if(options.record!==false&&steps%6===0&&!done)frames.push(getFrame());
  return snapshot();
 };
 if(options.record!==false)frames.push(getFrame());
 return {step,snapshot,dispose:()=>{if(disposed)return;disposed=true;vehicle.removeFromWorld(world);for(const b of [...world.bodies])world.removeBody(b);}};
}

export function runSimulation(design:Design,options:SimulationOptions={}):RunResult {
 const simulation=createSimulation(design,options);
 try { let state=simulation.snapshot();for(let i=0;i<10810&&!state.done;i++)state=simulation.step();if(!state.result)throw new Error('The physics run did not produce a result.');return state.result; }
 finally {simulation.dispose();}
}
