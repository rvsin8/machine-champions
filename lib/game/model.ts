export type Vec3 = [number, number, number];
export type PartKind = 'chassis' | 'beam' | 'wheelSmall' | 'wheelLarge' | 'motor' | 'platform' | 'wall' | 'pusher';
export type Part = { id: string; kind: PartKind; position: Vec3; rotation: number; color?: string };
export type Design = { version: 1; name: string; parts: Part[]; power: number; color: string };
export type PartSpec = { label: string; short: string; cost: number; mass: number; size: Vec3; color: string; description: string; category: 'Structure' | 'Motion' | 'Cargo' };
export const PARTS: Record<PartKind, PartSpec> = {
  chassis: { label: 'Chassis', short: 'Base', cost: 18, mass: 8, size: [3.6,.45,2.2], color: '#ff6b35', description: 'The main body. Keep its center of gravity low.', category: 'Structure' },
  beam: { label: 'Support beam', short: 'Beam', cost: 3, mass: .8, size: [2,.3,.4], color: '#f4c344', description: 'Extend your frame or support a wider build.', category: 'Structure' },
  wheelSmall: { label: 'Small wheel', short: 'Small', cost: 7, mass: 1, size: [1.1,1.1,.4], color: '#333943', description: 'Light and affordable. Radius: 0.55 m.', category: 'Motion' },
  wheelLarge: { label: 'Large wheel', short: 'Large', cost: 10, mass: 1.5, size: [1.6,1.6,.5], color: '#333943', description: 'More ground clearance. Radius: 0.80 m.', category: 'Motion' },
  motor: { label: 'Drive motor', short: 'Motor', cost: 12, mass: 2, size: [.7,.55,.7], color: '#58b3bb', description: 'Powers attached wheels. More weight needs more power.', category: 'Motion' },
  platform: { label: 'Cargo deck', short: 'Deck', cost: 8, mass: 1.5, size: [2.4,.25,1.9], color: '#72a2dd', description: 'A flat bed for your delivery. Cargo starts above this deck.', category: 'Cargo' },
  wall: { label: 'Cargo wall', short: 'Wall', cost: 4, mass: .7, size: [.18,.65,2.1], color: '#88bdf1', description: 'Keeps cargo aboard. Rotate to protect another side.', category: 'Cargo' },
  pusher: { label: 'Front pusher', short: 'Pusher', cost: 5, mass: 1, size: [.3,.7,2.4], color: '#ffc04d', description: 'A broad face for moving obstacles or pushing cargo.', category: 'Structure' },
};
export const BUDGET = 100;
export const LEGACY_COURSE_VERSION = 'mc-course-1';
export const COURSE_VERSION = 'mc-course-2';
export type CourseVersion = typeof LEGACY_COURSE_VERSION | typeof COURSE_VERSION;
export const START_ZONE = { minX: -8, maxX: 6, halfWidth: 3.95 };
export const SUSPENSION_REST_LENGTH = .18;
export const uid = () => typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `p-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const costOf = (d: Design) => d.parts.reduce((s,p) => s + (PARTS[p.kind]?.cost || 0),0);
export const massOf = (d: Design) => d.parts.reduce((s,p) => s + (PARTS[p.kind]?.mass || 0),0);
export const cloneDesign = (d: Design): Design => JSON.parse(JSON.stringify(d));
export const isWheel = (p: Part) => p.kind === 'wheelSmall' || p.kind === 'wheelLarge';
export function partSize(p: Part): Vec3 { const s=PARTS[p.kind].size; return Math.abs(p.rotation % 180) === 90 ? [s[2],s[1],s[0]] : [...s]; }
export type InitialPlacement = { origin:Vec3; cargo:Vec3; cargoLocal:Vec3; cargoMode:'carry'|'push' };
/** Match the room's spawn contract. V2 centers cargo; legacy centered the chassis. */
export function initialPlacement(design:Design,courseVersion:string=COURSE_VERSION):InitialPlacement {
 const parts=design.parts.filter(p=>PARTS[p.kind]);
 const wheels=parts.filter(isWheel),solid=parts.filter(p=>!isWheel(p));
 const heights=[...wheels.map(p=>PARTS[p.kind].size[1]/2-p.position[1]+SUSPENSION_REST_LENGTH),...solid.map(p=>partSize(p)[1]/2-p.position[1])];
 const originY=(heights.length?Math.max(...heights):.25)+.04;
 const legacy=courseVersion===LEGACY_COURSE_VERSION;
 const platform=parts.filter(p=>p.kind==='platform').sort((a,b)=>b.position[1]-a.position[1]||(legacy?0:a.position[0]-b.position[0]||a.position[2]-b.position[2]))[0];
 const core=parts.find(p=>p.kind==='chassis'),legacyOrigin:Vec3=[-(core?.position[0]??0),originY,-(core?.position[2]??0)];
 if(platform){
  const x=platform.position[0]+.25,z=platform.position[2];
  const supports=solid.filter(p=>{const size=partSize(p);return Math.abs(p.position[0]-x)<size[0]/2+.35&&Math.abs(p.position[2]-z)<size[2]/2+.35;});
  const top=Math.max(platform.position[1]+partSize(platform)[1]/2,...supports.map(p=>p.position[1]+partSize(p)[1]/2));
  const local:Vec3=[x,top+.37,z];
  if(legacy)return{origin:legacyOrigin,cargo:[legacyOrigin[0]+x,originY+local[1],legacyOrigin[2]+z],cargoLocal:local,cargoMode:'carry'};
  return{origin:[-x,originY,-z],cargo:[0,originY+local[1],0],cargoLocal:local,cargoMode:'carry'};
 }
 if(legacy){
  const nose=solid.length?Math.max(...solid.map(p=>p.position[0]+partSize(p)[0]/2)):0;
  return{origin:legacyOrigin,cargo:[legacyOrigin[0]+nose+.6,.38,0],cargoLocal:[nose+.6,.38-originY,-legacyOrigin[2]],cargoMode:'push'};
 }
 const pusher=solid.filter(p=>p.kind==='pusher').sort((a,b)=>(b.position[0]+partSize(b)[0]/2)-(a.position[0]+partSize(a)[0]/2)||a.position[2]-b.position[2])[0];
 const nose=pusher?pusher.position[0]+partSize(pusher)[0]/2:Math.max(0,...solid.map(p=>p.position[0]+partSize(p)[0]/2));
 const z=pusher?.position[2]??parts.find(p=>p.kind==='chassis')?.position[2]??0;
 return{origin:[-nose-.6,originY,-z],cargo:[0,.38,0],cargoLocal:[nose+.6,.38-originY,z],cargoMode:'push'};
}

function solidCargoObstructions(design:Design,placement:InitialPlacement):string[]{
 const cargo=placement.cargoLocal;
 return design.parts.filter(p=>!isWheel(p)).filter(p=>{const size=partSize(p);return p.position.every((n,k)=>Math.min(n+size[k]/2,cargo[k]+.35)-Math.max(n-size[k]/2,cargo[k]-.35)>.02);}).map(p=>p.id);
}
export type DesignAnalysis = {
 totalMass:number; motorCount:number; driveForce:number; forceToMass:number;
 wheelbase:number; trackWidth:number; groundClearance:number; centerOfMass:Vec3;
 cargoMode:'carry'|'push'; initialCargoHeight:number; width:number; length:number; height:number;
};
/** Construction measurements, not predictions or a fabricated performance score. */
export function analyzeDesign(design:Design,courseVersion:string=COURSE_VERSION):DesignAnalysis {
 const parts=design.parts.filter(p=>PARTS[p.kind]),wheels=parts.filter(isWheel),solid=parts.filter(p=>!isWheel(p));
 const totalMass=parts.reduce((n,p)=>n+PARTS[p.kind].mass,0),center:Vec3=[0,0,0];
 if(totalMass)for(const part of parts)for(let i=0;i<3;i++)center[i]+=part.position[i]*PARTS[part.kind].mass/totalMass;
 const range=(axis:number,list:Part[]=parts,edges=true)=>list.length?Math.max(...list.map(p=>p.position[axis]+(edges?partSize(p)[axis]/2:0)))-Math.min(...list.map(p=>p.position[axis]-(edges?partSize(p)[axis]/2:0))):0;
 const placement=initialPlacement(design,courseVersion),motorCount=parts.filter(p=>p.kind==='motor').length,driveForce=100*motorCount*design.power;
 const bottom=solid.length?Math.min(...solid.map(p=>p.position[1]-partSize(p)[1]/2)):0;
 return{totalMass,motorCount,driveForce,forceToMass:totalMass?driveForce/totalMass:0,wheelbase:range(0,wheels,false),trackWidth:range(2,wheels,false),groundClearance:Math.max(0,placement.origin[1]+bottom-.04),centerOfMass:center,cargoMode:placement.cargoMode,initialCargoHeight:placement.cargo[1],width:range(2),length:range(0),height:range(1)};
}
export function starterDesign(variant: 'scout'|'hauler'|'ram'='scout',courseVersion:string=COURSE_VERSION): Design {
 if(variant==='ram'){
  const design=starterDesign('scout',courseVersion);
  design.name='Cargo Ram';design.power=.8;design.color='#a497f1';
  design.parts=design.parts.filter(p=>p.kind!=='platform'&&p.kind!=='wall');
  design.parts.find(p=>p.kind==='pusher')!.position[1]=-.25;
  for(const z of [-.65,.65])design.parts.push({id:uid(),kind:'beam',position:[2,-.2,z],rotation:0});
  return design;
 }
 const large=variant==='hauler';
 const raw: [PartKind,Vec3,number?][]=[
 ['chassis',[0,0,0]],['motor',[-.8,.5,0]],['platform',[.25,.4,0]],
 ['wheelSmall',[-1.15,-.2,-1.3]],['wheelSmall',[1.15,-.2,-1.3]],['wheelSmall',[-1.15,-.2,1.3]],['wheelSmall',[1.15,-.2,1.3]],
 ['wall',[-1.05,.85,0]],['wall',[.25,.85,-1.02],90],['wall',[.25,.85,1.02],90],['pusher',[1.9,.05,0]]];
 return {version:1,name:large?'Summit Hauler':'Trail Scout',power:large?(courseVersion===LEGACY_COURSE_VERSION?.8:.75):.65,color:large?'#43a5a3':'#ff6b35',parts:raw.map(([kind,position,rotation=0])=>({id:uid(),kind:large && kind==='wheelSmall'?'wheelLarge':kind,position:large && (kind==='wheelSmall') ? [position[0],position[1],position[2]*1.1] : position,rotation}))};
}
export function emptyDesign():Design { return {version:1,name:'My machine',parts:[],power:.65,color:'#ff6b35'}; }
export type Validation = { valid: boolean; errors: string[]; warnings: string[]; disconnected: string[]; invalidParts?: string[] };
export function validateDesign(value: unknown, budget=100, courseVersion:string=COURSE_VERSION): Validation {
 const fail=(s:string):Validation=>({valid:false,errors:[s],warnings:[],disconnected:[]});
 if(courseVersion!==COURSE_VERSION&&courseVersion!==LEGACY_COURSE_VERSION)return fail('This course version is not supported. Start a new tournament.');
 if(!value || typeof value!=='object')return fail('Choose a machine design.');
 const d=value as Design;
 if(d.version!==1||!Array.isArray(d.parts)||d.parts.length>48)return fail('Use a version 1 machine with at most 48 parts.');
 if(typeof d.name!=='string'||d.name.length>48||!d.name.trim())return fail('Give your machine a name (1–48 characters).');
 if(!Number.isFinite(d.power)||d.power<.2||d.power>1)return fail('Motor power must be 20–100%.');
 if(typeof d.color!=='string'||!/^#[0-9a-fA-F]{6}$/.test(d.color))return fail('Choose a valid machine color.');
 const ids=new Set<string>();
 for(const p of d.parts){
  if(!p||typeof p.kind!=='string'||!Object.prototype.hasOwnProperty.call(PARTS,p.kind)||typeof p.id!=='string'||p.id.length>80||ids.has(p.id))return fail('Each part needs a valid type and unique ID.');
  ids.add(p.id);
  if(!Array.isArray(p.position)||p.position.length!==3||!p.position.every(Number.isFinite)||Math.abs(p.position[0])>4||p.position[1]<-1.5||p.position[1]>3.5||Math.abs(p.position[2])>3)return fail('Keep every part inside the build area.');
  if(![0,90,180,270].includes(p.rotation))return fail('Rotate parts in 90° increments.');
 }
 const errors:string[]=[],warnings:string[]=[];
 const bases=d.parts.filter(p=>p.kind==='chassis');
 if(bases.length!==1)errors.push('Add exactly one chassis as your main body.');
 if(costOf(d)>budget)errors.push(`Your build costs ${costOf(d)}. The limit is ${budget}.`);
 if(d.parts.filter(isWheel).length<2)errors.push('Add at least two wheels.');
 if(!d.parts.some(p=>p.kind==='motor'))errors.push('Add a drive motor.');
 if(d.parts.filter(isWheel).some(p=>p.rotation%180!==0))errors.push('Wheels must face forward. Rotate them to 0° or 180°.');
 const connected=new Set<string>();
 if(bases[0])connected.add(bases[0].id);
 let changed=true;
 while(changed){changed=false;for(const p of d.parts){if(connected.has(p.id))continue;const a=partSize(p);if(d.parts.some(q=>{if(!connected.has(q.id)||isWheel(q))return false;const b=partSize(q);return p.position.every((v,i)=>Math.abs(v-q.position[i])<=(a[i]+b[i])/2+.19);})){connected.add(p.id);changed=true;}}}
 const disconnected=d.parts.filter(p=>!connected.has(p.id)).map(p=>p.id);
 const invalidParts=new Set<string>();
 if(disconnected.length)errors.push(`${disconnected.length} part${disconnected.length===1?' is':'s are'} disconnected. Move highlighted parts against the frame.`);
 if(courseVersion!==LEGACY_COURSE_VERSION){
  const geometry=initialPlacement(d);
  let outsideStart=false;
  if(d.parts.some(p=>!p.id.trim()))errors.push('Every part needs a non-empty ID.');
  for(const p of d.parts){
   if(p.color!==undefined&&(typeof p.color!=='string'||!/^#[0-9a-fA-F]{6}$/.test(p.color))){errors.push('Choose valid part colors.');invalidParts.add(p.id);}
   const size=partSize(p),x=p.position[0]+geometry.origin[0],z=p.position[2]+geometry.origin[2];
   if(x-size[0]/2<START_ZONE.minX-.001||x+size[0]/2>START_ZONE.maxX+.001||Math.abs(z)+size[2]/2>START_ZONE.halfWidth+.001){invalidParts.add(p.id);outsideStart=true;}
  }
  if(outsideStart)errors.push('Keep the whole machine inside the marked starting area, including wheel and beam edges.');
  if(geometry.cargoMode==='push'){
   const blocked=solidCargoObstructions(d,geometry);
   if(blocked.length){errors.push('The starting cargo overlaps the frame. Put the pusher at the front and leave space for the cargo.');for(const id of blocked)invalidParts.add(id);}
  }
  let duplicate=false,wheelOverlap=false,wheelBlocked=false,solidOverlap=false;
  for(let i=0;i<d.parts.length;i++)for(let j=i+1;j<d.parts.length;j++){
   const a=d.parts[i],b=d.parts[j];
   if(a.kind===b.kind&&a.rotation%180===b.rotation%180&&a.position.every((n,k)=>Math.abs(n-b.position[k])<.001)){duplicate=true;invalidParts.add(a.id);invalidParts.add(b.id);}
   if(isWheel(a)&&isWheel(b)){
    const sa=partSize(a),sb=partSize(b);
    if(Math.hypot(a.position[0]-b.position[0],a.position[1]-b.position[1])<(sa[0]+sb[0])/2-.05&&Math.abs(a.position[2]-b.position[2])<(sa[2]+sb[2])/2-.06){wheelOverlap=true;invalidParts.add(a.id);invalidParts.add(b.id);}
   }else if(isWheel(a)!==isWheel(b)){
    const wheel=isWheel(a)?a:b,body=isWheel(a)?b:a,sw=partSize(wheel),sb=partSize(body);
    const overlap=wheel.position.map((n,k)=>Math.min(n+sw[k]/2,body.position[k]+sb[k]/2)-Math.max(n-sw[k]/2,body.position[k]-sb[k]/2));
    if(overlap[0]>.16&&overlap[1]>.16&&overlap[2]>Math.min(sw[2],sb[2])*.65){wheelBlocked=true;invalidParts.add(wheel.id);}
   }else{
    const sa=partSize(a),sb=partSize(b);
    const overlap=a.position.map((n,k)=>Math.max(0,Math.min(n+sa[k]/2,b.position[k]+sb[k]/2)-Math.max(n-sa[k]/2,b.position[k]-sb[k]/2)));
    const smallerVolume=Math.min(sa[0]*sa[1]*sa[2],sb[0]*sb[1]*sb[2]);
    // Joined beams may intersect at a corner or attachment. A part mostly buried
    // inside another part is not a usable separate motor, deck, wall, or support.
    if(overlap[0]*overlap[1]*overlap[2]>smallerVolume*.7){solidOverlap=true;invalidParts.add(a.id);invalidParts.add(b.id);}
   }
  }
  if(duplicate)errors.push('Two identical parts occupy the same space. Move or delete the highlighted duplicate.');
  if(wheelOverlap)errors.push('Wheels overlap. Give each wheel room to turn.');
  if(wheelBlocked)errors.push('A wheel is buried inside a solid part. Move it beside or below the frame.');
  if(solidOverlap)errors.push('Solid parts overlap too much. Keep motors and structure visible, with only their attachment edges intersecting.');
  if(invalidParts.size)disconnected.push(...[...invalidParts].filter(id=>!disconnected.includes(id)));
 }
 if(!d.parts.some(p=>p.kind==='platform'))warnings.push('Without a cargo deck, your cargo starts in front of the machine. Build to push it.');
 if(!d.parts.some(p=>p.kind==='wall'))warnings.push('Cargo has no retaining walls. Watch for spills.');
 return {valid:!errors.length,errors,warnings,disconnected,invalidParts:[...invalidParts]};
}
export type RunResult = { id: string; success: boolean; time: number; progress: number; distance: number; checkpoints: number; cost: number; reason: string; events: string[]; courseVersion: string; difficulty: 'standard'|'hard'; frames?: ReplayFrame[] };
export type Transform = { position: Vec3; quaternion: [number,number,number,number] };
export type ReplayFrame = { time:number; chassis:Transform; cargo:Transform; wheels:Transform[]; barrier:Transform; progress:number };
export type SimulationSnapshot = ReplayFrame & { done:boolean; result?:RunResult; speed:number; checkpoint:number };
export type Entry = { id:string; nickname:string; design:Design; ready:boolean; results:RunResult[]; reflections:string[]; thumbnail?:string; lockedAt?:number; originalDesign?:Design };
export type Phase = 'lobby'|'building'|'locked'|'finals'|'sudden-prep'|'sudden-finals'|'finished';
export type RoomSettings = { minutes:number; budget:number; runSeconds:number; teams:boolean; graphics:'low'|'high' };
export const DEFAULT_SETTINGS:RoomSettings={minutes:20,budget:100,runSeconds:90,teams:false,graphics:'high'};
export type Tournament = { courseVersion?:string; id:string; code:string; phase:Phase; settings:RoomSettings; deadline:number|null; buildStartsAt?:number; correctionRound?:number; correctionMinutes?:number; entries:Entry[]; championId:string|null; tieIds:string[]; tieBreak?:string; drawSeed?:string; drawOrder?:string[]; createdAt:number };
