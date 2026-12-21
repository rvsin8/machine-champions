'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SoftwareRenderer, simplifyForSoftware } from './SoftwareRenderer';
import { COURSE } from '../../lib/game/physics';
import { PARTS, isWheel, partSize, initialPlacement, SUSPENSION_REST_LENGTH, type Design, type Part, type PartKind, type ReplayFrame, type SimulationSnapshot, type Transform, type Vec3 } from '../../lib/game/model';

export type SceneApi = { capture: () => string; resetCamera: () => void };
export type SceneOverlayRegion = { left:number; top:number; width:number; height:number };
export type SceneProps = {
  design: Design;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onMove?: (id: string, position: Vec3) => void;
  mode: 'build' | 'run' | 'replay';
  snapshot?: SimulationSnapshot | ReplayFrame | null;
  quality: 'low' | 'high';
  camera: 'follow' | 'overview';
  difficulty?: 'standard' | 'hard';
  /** Use the room's published spawn contract for builder/thumbnail previews. */
  courseVersion?: string;
  /** Optional HUD rectangles, measured in CSS pixels relative to this canvas. */
  overlayRegions?: readonly SceneOverlayRegion[];
  /** Follow framing focal point as fractions of the visible canvas. */
  viewFocus?: { x:number; y:number };
  ariaLabel?: string;
  invalidIds?: string[];
  onReady?: (api: SceneApi) => void;
};

type Runtime = {
  renderer: THREE.WebGLRenderer | SoftwareRenderer;
  software: boolean;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  machine: THREE.Group;
  wheels: THREE.Group[];
  wheelParts: Part[];
  cargo: THREE.Group;
  cargoIndicator: THREE.Group;
  contactShadows: THREE.Group;
  barrier: THREE.Group;
  workshop: THREE.Group;
  course: THREE.Group;
  selection: THREE.Group;
  partObjects: Map<string, THREE.Group>;
  mode: SceneProps['mode'];
  designKey: string;
  lastDesign: Design | null;
  visualKeys: Map<string, string>;
  designQuality: 'low' | 'high';
  designCourseVersion?: string;
  selectionKey: string;
  lift: number;
  followTarget: THREE.Vector3;
  lastCamera: SceneProps['camera'];
  lastQuality: SceneProps['quality'];
  lastDifficulty: 'standard' | 'hard';
  sun: THREE.DirectionalLight;
  resetCamera: () => void;
};

const palette = { lime: '#c8f75a', orange: '#f28a4c', yellow: '#ffc94b', teal: '#5ac5b9', navy: '#10161c', charcoal: '#1a242b', steel: '#364550', concrete: '#6f858b', ivory: '#f3f6ed', blue: '#779daf' };
const material = (color: THREE.ColorRepresentation, roughness = .54, metalness = .18) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const sceneDescription=(props:SceneProps)=>props.ariaLabel||(props.mode==='build'&&props.onMove?'Interactive 3D engineering bay. Select and drag a part on the grid. Drag the floor to orbit; scroll to zoom. Part controls provide precise positioning.':props.mode==='build'?`3D preview of ${props.design.name}. Drag to orbit; scroll to zoom.`:`3D obstacle-course view of ${props.design.name}. Cargo progress and time are reported alongside the view.`);

function box(size: Vec3, color: THREE.ColorRepresentation, position: Vec3 = [0, 0, 0], radius = .025) {
  const geometry = radius > 0
    ? new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(radius, Math.min(...size) * .15))
    : new THREE.BoxGeometry(...size);
  const m = new THREE.Mesh(geometry, material(color));
  m.position.set(...position);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.softwareShape = { kind: 'box', size };
  return m;
}

function cylinder(radius: number, depth: number, color: string, z = 0, segments = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, segments), material(color));
  m.rotation.x = Math.PI / 2;
  m.position.z = z;
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.softwareShape = { kind: 'cylinder', radius, depth, segments: Math.max(12,segments) };
  return m;
}

function glow(size:Vec3,color:string,position:Vec3, intensity=.65){
  const mesh=box(size,color,position,.006);
  const mat=mesh.material as THREE.MeshStandardMaterial;mat.emissive=new THREE.Color(color);mat.emissiveIntensity=intensity;mat.roughness=.28;
  mesh.castShadow=false;return mesh;
}

function paintWorldLabel(canvas:HTMLCanvasElement,data:{text:string;color:string;bg:string;accent?:string;fontScale?:number}){
  const ctx=canvas.getContext('2d')!,w=canvas.width,h=canvas.height;
  ctx.clearRect(0,0,w,h);ctx.fillStyle=data.bg;ctx.fillRect(0,0,w,h);ctx.fillStyle=data.accent||palette.lime;ctx.fillRect(0,0,Math.max(3,w*.012),h);
  ctx.font=`800 ${Math.round(h*(data.fontScale||.46))}px "Barlow Condensed", "Arial Narrow", sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=data.color;ctx.fillText(data.text,w*.508,h*.52,w*.914);
}

function label(text:string,color=palette.ivory,bg=palette.charcoal,width=4,height=1,options:{accent?:string;fontScale?:number}={}){
  const canvas=document.createElement('canvas');canvas.width=width<=1?256:512;canvas.height=canvas.width/4;
  const data={text,color,bg,...options};paintWorldLabel(canvas,data);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthWrite:false}));
  sprite.scale.set(width,height,1);sprite.userData.worldLabel=data;return sprite;
}

function overviewLabel(text:string,color=palette.ivory,aspect=1.2){
  const sprite=label(text,color,palette.charcoal,aspect,1,{fontScale:.72}),canvas=sprite.material.map!.image as HTMLCanvasElement;
  canvas.width=192;canvas.height=Math.round(192/aspect);paintWorldLabel(canvas,sprite.userData.worldLabel);sprite.material.map!.needsUpdate=true;
  sprite.userData.overviewOnly=true;sprite.userData.screenSize={height:24,aspect};sprite.material.depthTest=false;sprite.renderOrder=24;sprite.visible=false;return sprite;
}

function cargoOverviewLocator(){
  const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#10161c';ctx.beginPath();ctx.moveTo(32,1);ctx.lineTo(63,32);ctx.lineTo(32,63);ctx.lineTo(1,32);ctx.closePath();ctx.fill();
  ctx.fillStyle=palette.yellow;ctx.beginPath();ctx.moveTo(32,9);ctx.lineTo(55,32);ctx.lineTo(32,55);ctx.lineTo(9,32);ctx.closePath();ctx.fill();
  ctx.fillStyle='#fff1af';ctx.fillRect(27,27,10,10);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false}));
  sprite.userData.overviewOnly=true;sprite.userData.priorityLabel=true;sprite.userData.screenSize={height:16,aspect:1};sprite.renderOrder=32;sprite.visible=false;return sprite;
}

function positionWorldLabels(labels:readonly THREE.Sprite[],scene:THREE.Scene,camera:THREE.PerspectiveCamera,width:number,height:number,view:'build'|'follow'|'overview',regions?:readonly SceneOverlayRegion[]){
  scene.updateMatrixWorld();camera.updateMatrixWorld();
  for(const sprite of labels){
    if(sprite.userData.overviewOnly&&view!=='overview'||sprite.userData.followOnly&&view==='overview'){sprite.visible=false;continue;}
    const world=sprite.getWorldPosition(new THREE.Vector3()),point=world.clone().project(camera),eye=world.applyMatrix4(camera.matrixWorldInverse);
    const screenSize=sprite.userData.screenSize;
    if(screenSize){const pixels=screenSize.height*(width<600?.75:1),worldHeight=pixels*2*-eye.z/(camera.projectionMatrix.elements[5]*height);sprite.scale.set(worldHeight*screenSize.aspect,worldHeight,1);}
    const scale=sprite.getWorldScale(new THREE.Vector3()),sw=Math.abs(camera.projectionMatrix.elements[0]*scale.x/-eye.z*width/2),sh=Math.abs(camera.projectionMatrix.elements[5]*scale.y/-eye.z*height/2);
    const left=(point.x*.5+.5)*width-sw/2,top=(-point.y*.5+.5)*height-sh/2;
    const clear=eye.z<-camera.near&&point.z<1&&left>=10&&top>=10&&left+sw<=width-10&&top+sh<=height-10&&(sprite.userData.priorityLabel||sh>=15);
    const covered=regions?.some(region=>left<region.left+region.width+5&&left+sw>region.left-5&&top<region.top+region.height+5&&top+sh>region.top-5);
    sprite.visible=clear&&!covered;
  }
}

function cargoMesh(){
  const group=new THREE.Group();
  group.add(box([.7,.7,.7],palette.yellow,[0,0,0],.035));
  group.add(box([.72,.075,.72],'#fff1af',[0,.1,0],.003));
  group.add(box([.075,.72,.72],'#fff1af',[0,0,0],.003));
  for(const side of [-1,1])group.add(box([.72,.07,.07],'#a87523',[0,-.31,side*.32],.004));
  const sticker=label('CARGO','#1b2429','#fff2bf',.34,.085);sticker.userData.labelDetail=true;sticker.position.set(.05,-.08,.37);group.add(sticker);
  return group;
}

function cargoIndicatorMesh(){
  const group=new THREE.Group();
  const outline=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(.73,.73,.73)),new THREE.LineBasicMaterial({color:palette.yellow,transparent:true,opacity:.7,depthTest:false,depthWrite:false}));
  outline.name='cargo-outline';outline.renderOrder=30;group.add(outline);
  const stem=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,.42,0),new THREE.Vector3(0,1.02,0)]),new THREE.LineBasicMaterial({color:palette.yellow,transparent:true,opacity:.72,depthTest:false,depthWrite:false}));
  stem.renderOrder=30;group.add(stem);
  const badge=label('CARGO',palette.yellow,'#253239',1.12,.36,{accent:palette.yellow,fontScale:.62});badge.position.y=1.2;badge.material.depthTest=false;badge.renderOrder=31;badge.userData.priorityLabel=true;badge.userData.followOnly=true;group.add(badge,cargoOverviewLocator());
  return group;
}

function contactShadowMesh(){
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const ctx=canvas.getContext('2d')!,gradient=ctx.createRadialGradient(64,64,0,64,64,64);gradient.addColorStop(0,'rgba(0,0,0,.6)');gradient.addColorStop(.42,'rgba(0,0,0,.38)');gradient.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
  const texture=new THREE.CanvasTexture(canvas),shadow=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:.52,depthWrite:false,toneMapped:false}));
  shadow.rotation.x=-Math.PI/2;shadow.renderOrder=-48;shadow.userData.groundShadow=true;return shadow;
}

function updateContactShadows(rt:Runtime,props:SceneProps){
  const visible=rt.software||props.quality==='low';rt.contactShadows.visible=visible;if(!visible)return;
  const bounds=buildBounds(props.design,0,props.courseVersion,false).applyMatrix4(new THREE.Matrix4().compose(rt.machine.position,rt.machine.quaternion,new THREE.Vector3(1,1,1))),center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
  const machine=rt.contactShadows.children[0] as THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>,cargo=rt.contactShadows.children[1] as THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
  const place=(shadow:typeof machine,x:number,z:number,bottom:number,width:number,depth:number)=>{
    const building=props.mode==='build',inside=building||(x>=-8&&x<=70&&Math.abs(z)<3.95&&!(x>COURSE.gap[0]&&x<COURSE.gap[1]));
    // This is ambient contact shading on flat floor only. A jump or the raised
    // ramp never receives a false ground contact cue.
    const flat=building||!(x>10.85&&x<26.1),floor=building?-.027:.027,height=Math.max(0,bottom-floor);
    shadow.visible=inside&&flat&&height<1.2&&props.design.parts.length>0;if(!shadow.visible)return;
    shadow.position.set(x,floor+.004,z);shadow.scale.set(width,depth,1);shadow.material.opacity=.54*Math.exp(-height*2.2);
  };
  place(machine,center.x,center.z,bounds.min.y,Math.max(1.7,size.x*1.14),Math.max(1.4,size.z*1.2));
  place(cargo,rt.cargo.position.x,rt.cargo.position.z,rt.cargo.position.y-.35,1.25,1.25);cargo.visible=cargo.visible&&rt.cargo.visible;
}

function partMesh(part:Part,color:string,software=false,detailed=true){
  const group=new THREE.Group(),spec=PARTS[part.kind];
  const tint=part.color||(part.kind==='chassis'?color:part.kind==='beam'?'#bac9c8':part.kind==='platform'?'#587687':part.kind==='wall'?'#6f91a0':spec.color);
  group.userData.partId=part.id;
  if(isWheel(part)){
    const radius=spec.size[0]/2,depth=spec.size[2];
    group.add(cylinder(radius,depth,'#151c22',0,24));
    for(const side of [-1,1]){
      group.add(cylinder(radius*.76,.025,'#2c3943',side*(depth/2+.006),24));
      group.add(cylinder(radius*.48,.038,'#b9cbce',side*(depth/2+.025),24));
      group.add(cylinder(radius*.28,.052,color,side*(depth/2+.05),16));
      group.add(cylinder(radius*.1,.061,'#202c36',side*(depth/2+.072),8));
      if(detailed&&!software)for(let i=0;i<4;i++){
        const a=i/4*Math.PI*2,bolt=cylinder(.028,.026,'#34424e',side*(depth/2+.051),6);
        bolt.position.set(Math.cos(a)*radius*.35,Math.sin(a)*radius*.35,bolt.position.z);group.add(bolt);
      }
    }
    if(!software&&detailed){
      // One draw call per tire for every tread, rather than one mesh per tread.
      const tread=new THREE.InstancedMesh(new THREE.BoxGeometry(radius*.19,.048,depth*.91),material('#28343f'),16);
      const temp=new THREE.Object3D();
      for(let i=0;i<16;i++){const a=i/16*Math.PI*2;temp.position.set(Math.sin(a)*radius,Math.cos(a)*radius,0);temp.rotation.set(0,0,-a);temp.updateMatrix();tread.setMatrixAt(i,temp.matrix);}
      tread.instanceMatrix.needsUpdate=true;tread.castShadow=true;group.add(tread);
    }
  }else{
    group.add(box(spec.size,tint));
    if(part.kind==='chassis'){
      for(const z of [-1,1]){
        group.add(box([spec.size[0]-.18,.05,.13],'#26323c',[0,spec.size[1]/2+.018,z*(spec.size[2]/2-.14)]));
        group.add(glow([.026,.11,.32],'#edf8d7',[spec.size[0]/2+.016,.03,z*.71],.8));
        group.add(glow([.026,.08,.23],'#f16d4d',[-spec.size[0]/2-.016,.01,z*.76],.3));
      }
      group.add(box([2.4,.03,.58],'#31414b',[-.2,spec.size[1]/2+.018,0],.015));
      if(detailed)for(const x of [-1.35,1.35])for(const z of [-.8,.8])group.add(box([.07,.025,.07],'#c2d2d1',[x,spec.size[1]/2+.035,z],.008));
    }
    if(part.kind==='motor'){
      group.add(box([.44,.12,.53],'#91c7c9',[0,.32,0],.02));
      for(const x of [-.2,0,.2])group.add(box([.04,.28,.72],'#1b424d',[x,0,0],.003));
      group.add(glow([.16,.07,.03],palette.lime,[.15,.18,.37],.7));
      group.add(box([.11,.09,.08],'#e8bc57',[-.16,.18,.37],.008));
    }
    if(part.kind==='platform'){
      for(const x of [-.9,-.3,.3,.9])group.add(box([.025,.012,1.68],'#9ab6c2',[x,.132,0],.001));
      for(const z of [-.8,.8])group.add(box([2.18,.025,.055],'#bfd2d3',[0,.143,z],.004));
    }
    if(part.kind==='wall'){
      group.add(box([.21,.075,spec.size[2]+.025],'#a9c4cd',[0,.35,0],.008));
      for(const z of [-.76,.76])group.add(box([.21,.51,.065],'#456373',[0,0,z],.004));
      group.add(box([.205,.07,spec.size[2]],'#294554',[0,-.29,0],.003));
    }
    if(part.kind==='pusher'){
      for(let z=-.9;z<1;z+=.45){const band=box([.014,.49,.14],'#263039',[.157,0,z],.001);band.rotation.x=.28;group.add(band);}
      group.add(box([.41,.08,2.48],'#b98a36',[.04,-.35,0],.012));
    }
    if(part.kind==='beam'){
      group.add(box([1.8,.025,.12],palette.yellow,[0,.164,0],.004));
      if(detailed)for(const x of [-.7,0,.7])group.add(box([.075,.025,.075],'#52616a',[x,.17,0],.004));
    }
  }
  group.traverse(o=>{o.userData.partId=part.id;});return group;
}

function disposeTree(group: THREE.Object3D) {
  group.traverse(object=>{
    if(object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Sprite){
      if('geometry' in object)object.geometry?.dispose();
      if(object instanceof THREE.InstancedMesh)object.dispose();
      const mats=Array.isArray(object.material)?object.material:[object.material];
      mats.forEach(m=>{if('map' in m)(m as THREE.MeshBasicMaterial).map?.dispose();m.dispose();});
    }
  });
}

function clearGroup(group: THREE.Group) {
  disposeTree(group);
  while(group.children.length)group.remove(group.children[0]);
}

function arenaProp<T extends THREE.Object3D>(object:T){object.userData.arenaSide=object.position.z;return object;}

function buildWorkshop(software=false){
  const group=new THREE.Group();
  const ground=box([180,.3,180],palette.navy,[0,-.66,0],0);
  const plinth=box([12.2,.44,9.9],'#18232c',[0,-.37,0],.08);
  const floor=box([11.8,.12,9.5],'#24323b',[0,-.09,0],.035);
  if(software){ground.renderOrder=-100;plinth.renderOrder=-90;floor.renderOrder=-80;}
  group.add(ground,plinth,floor);
  const grid=new THREE.GridHelper(10,40,'#53665f','#34454c');grid.position.y=-.019;
  if(software)grid.renderOrder=-70;group.add(grid);
  const boundary=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(8,6)),new THREE.LineBasicMaterial({color:palette.lime,transparent:true,opacity:.72}));
  boundary.rotation.x=-Math.PI/2;boundary.position.y=-.008;if(software)boundary.renderOrder=-69;group.add(boundary);
  for(const x of [-4,4])for(const z of [-3,3]){
    const a=glow([.72,.025,.085],palette.lime,[x-Math.sign(x)*.31,.002,z],.7);
    const b=glow([.085,.025,.72],palette.lime,[x,.002,z-Math.sign(z)*.31],.7);
    if(software){a.renderOrder=-67;b.renderOrder=-67;}group.add(a,b);
  }
  for(const side of [-1,1]){
    group.add(glow([10.8,.035,.035],palette.lime,[0,-.19,side*4.9],.85));
    group.add(box([.11,.1,8.9],'#485855',[side*5.88,-.11,0],.008));
    for(const x of [-4.8,0,4.8]){
      group.add(box([.65,.23,.7],'#17232b',[x,-.42,side*4.2],.035));
      group.add(box([.25,.12,.2],'#49564c',[x,-.12,side*4.65],.012));
    }
  }
  // Flush meter ticks and edge marks make placement readable without filling
  // the workshop with non-interactive props.
  for(let i=-4;i<=4;i++){
    const tick=box([.025,.018,i===0?.36:.16],'#718579',[i,.003,3.7],.001);
    if(software)tick.renderOrder=-66;group.add(tick);
  }
  const direction=new THREE.Mesh(new THREE.ConeGeometry(.17,.42,3),material(palette.lime));
  direction.rotation.z=-Math.PI/2;direction.rotation.x=Math.PI/2;direction.position.set(4.7,.025,0);group.add(direction);
  const drive=label('DRIVE +X',palette.lime,'#1d2b31',1.6,.3);drive.position.set(4.8,.48,0);group.add(drive);
  if(!software){
    for(const side of [-1,1]){
      group.add(box([.2,2.5,.22],'#23343e',[side*6.8,.65,-5.5],.02));
      group.add(glow([.045,1.6,.06],palette.lime,[side*6.67,.85,-5.35],.9));
      group.add(box([1.25,.7,1.4],'#1e3039',[side*7.2,-.02,3.4],.06));
      group.add(box([1.3,.09,1.46],'#3d5660',[side*7.2,.37,3.4],.025));
      group.add(glow([.58,.035,.035],palette.teal,[side*7.2,.2,4.13],.6));
    }
    const lightbar=glow([10.8,.07,.1],'#c4d5cd',[0,4.5,-5.5],.3);group.add(lightbar);
  }
  return group;
}

function flag(group:THREE.Group,x:number,z:number,color:string,height=2.3){
  const prop=new THREE.Group();prop.position.set(x,0,z);
  prop.add(box([.07,height,.07],'#607279',[0,height/2,0],.005));
  prop.add(box([.55,.52,.028],color,[.27,height-.29,0],.006));
  prop.add(box([.3,.055,.3],'#364b55',[0,.027,0],.008));group.add(arenaProp(prop));
}

function coursePaint(surface:{size:Vec3;position:Vec3;rotation:Vec3},side:number,color:string,software:boolean){
  const edge=box([surface.size[0],.024,.11],color,[surface.position[0],surface.position[1]+surface.size[1]/2+.018,side*(COURSE.width/2-.16)],.001);
  edge.rotation.set(...surface.rotation);if(software)edge.renderOrder=-55;return edge;
}

function buildCourse(software=false){
  const group=new THREE.Group(),floor=box([180,.3,130],'#121d24',[28,-5.2,0],0);
  if(software)floor.renderOrder=-100;group.add(floor);
  // The architecture wraps the fixed collision course. Surface positions,
  // dimensions, slopes, gaps and obstacles come directly from COURSE.
  for(const surface of COURSE.surfaces){
    const tint=surface.kind==='ramp'?'#4d6152':surface.kind==='rough'?'#8a9da2':'#354650';
    const mesh=box(surface.size,tint,surface.position,.008);mesh.rotation.set(...surface.rotation);
    if(software&&surface.kind==='road')mesh.renderOrder=-60;
    if(software&&surface.kind!=='road')mesh.userData.softwareShape.segments=[Math.max(1,Math.ceil(surface.size[0])),1,Math.max(1,Math.ceil(surface.size[2]))];
    mesh.userData.surface=surface;group.add(mesh);
    if(surface.kind==='road')for(const side of [-1,1])group.add(coursePaint(surface,side,palette.lime,software));
    if(surface.kind==='ramp'){
      for(const side of [-1,1]){
        const edge=box([surface.size[0],.025,.08],palette.lime,[0,surface.size[1]/2+.017,side*(surface.size[2]/2-.12)],.001);
        mesh.add(edge);edge.castShadow=false;
        if(software)edge.userData.softwareShape.segments=[Math.max(1,Math.ceil(surface.size[0])),1,1];
      }
    }
  }
  for(const x of [-3,8,20,32.2,36,48,62])for(const side of [-1,1]){
    const pier=box([.36,4,.45],'#223843',[x,-2.3,side*3.4],.012),cap=box([.75,.14,.75],'#344c58',[x,-.22,side*3.4],.012);
    if(software){pier.renderOrder=-70;cap.renderOrder=-70;}group.add(pier,cap);
    if(!software){const brace=box([.18,3.8,.2],'#2e444e',[x,-2,side*2.7],.008);brace.rotation.x=side*.3;group.add(brace);}
  }
  // Boundary posts sit outside the legal 8 m course. Paint gives the exact
  // scoring boundary; these props never pretend to be physical guide rails.
  for(let x=-4;x<67;x+=3){
    if(x>33.3&&x<35.1)continue;
    for(const side of [-1,1]){
      const post=box([.065,.38,.065],'#60767d',[x,.19,side*4.13],.004);group.add(post);
      group.add(glow([.09,.07,.09],palette.lime,[x,.39,side*4.13],.3));
    }
  }
  // Broad external arena walls are deliberately beyond the playable boundary.
  if(!software)for(const side of [-1,1])for(let i=0;i<7;i++){
    const x=2+i*10;
    group.add(arenaProp(box([7.2,1.2,.48],i%2?'#1b2d36':'#203640',[x,-.4,side*8.4],.04)));
    group.add(arenaProp(glow([5.5,.035,.055],i%2?palette.teal:palette.lime,[x,.22,side*8.12],.4)));
    group.add(arenaProp(box([.2,4.2,.2],'#263e49',[x+3.9,.6,side*8.4],.008)));
    const fixture=glow([.6,.12,.42],'#c1d8c5',[x+3.9,2.65,side*8.4],.6);group.add(arenaProp(fixture));
  }
  for(let z=-3.6;z<4;z+=.8){const tile=box([.65,.02,.75],Math.round((z+3.6)/.8)%2?palette.ivory:'#17272e',[-2,.018,z],0);if(software)tile.renderOrder=-50;group.add(tile);}
  const start=label('START / AUTO DRIVE',palette.ivory,'#273b43',3.6,.58);start.position.set(-2.7,2.7,-4.7);start.userData.followOnly=true;group.add(start);
  const startOverview=overviewLabel('START',palette.ivory,2.7);startOverview.position.copy(start.position);group.add(startOverview);
  const names=['ASCENT','RUMBLE','THE GAP','BARRIER'];
  COURSE.checkpoints.forEach((cp,i)=>{
    const text=label(`${String(i+1).padStart(2,'0')} / ${names[i]}`,palette.ivory,'#1c3039',3.1,.59);text.position.set(cp.x,3.1,-4.85);text.userData.followOnly=true;group.add(text);
    const number=overviewLabel(String(i+1).padStart(2,'0'),i%2?palette.teal:palette.lime);number.position.copy(text.position);group.add(number);
    for(const side of [-1,1]){
      flag(group,cp.x,side*4.32,i%2?palette.teal:palette.lime,1.8);
      group.add(arenaProp(box([.23,4.7,.23],'#29424b',[cp.x,2.35,side*5.05],.015)));
      group.add(arenaProp(glow([.045,2.0,.06],i%2?palette.teal:palette.lime,[cp.x-.13,2.8,side*5.05],.7)));
    }
  });
  for(const x of [COURSE.gap[0]-.08,COURSE.gap[1]+.08]){
    const strip=box([.13,.026,7.9],palette.orange,[x,.02,0],0);if(software)strip.renderOrder=-49;group.add(strip);
  }
  const finishX=COURSE.finishX;
  const goal=box([COURSE.finishEndX-finishX,.012,7.9],'#607f43',[(COURSE.finishEndX+finishX)/2,.008,0],0);
  if(software)goal.renderOrder=-51;group.add(goal);
  for(const z of [-3.84,3.84]){
    const rail=glow([COURSE.finishEndX-finishX,.028,.1],palette.lime,[(COURSE.finishEndX+finishX)/2,.037,z],.35);if(software)rail.renderOrder=-49;group.add(rail);
  }
  const end=glow([.12,.028,7.75],palette.lime,[COURSE.finishEndX-.08,.038,0],.35);if(software)end.renderOrder=-49;group.add(end);
  for(let x=finishX;x<finishX+1.95;x+=.65)for(let z=-3.9;z<4;z+=.65){
    const c=(Math.round((x-finishX)/.65)+Math.round((z+3.9)/.65))%2;
    const tile=box([.65,.018,.65],c?palette.ivory:'#1b3033',[x,.025,z],0);if(software)tile.renderOrder=-50;group.add(tile);
  }
  for(const side of [-1,1]){
    group.add(arenaProp(box([.35,6,.35],'#344c53',[finishX,3,side*4.7],.02)));
    group.add(arenaProp(glow([.065,4.8,.08],palette.lime,[finishX-.2,3.1,side*4.7],.9)));
    group.add(arenaProp(box([.8,.14,.8],'#263b42',[finishX,.07,side*4.7],.02)));
    flag(group,finishX+3,side*4.45,palette.lime,3);
  }
  group.add(box([.38,.8,9.8],'#1d343b',[finishX,5.8,0],.04));
  group.add(glow([.05,.045,9.5],palette.lime,[finishX-.21,5.39,0],.7));
  const finish=label('DELIVERY ZONE',palette.lime,'#1c3038',5,.78);finish.position.set(finishX-.28,5.82,0);finish.userData.followOnly=true;group.add(finish);
  const finishOverview=overviewLabel('FINISH',palette.lime,3);finishOverview.position.set(finishX,6.4,0);group.add(finishOverview);
  const hold=label('HOLD FOR 1 SECOND',palette.ivory,'#263e43',3.6,.48);hold.position.set(finishX+6,2.7,-4.6);hold.userData.followOnly=true;group.add(hold);
  return group;
}

function barrierMesh(){
  const group=new THREE.Group(),s=COURSE.barrier.size;
  group.add(box(s,palette.orange,[0,0,0],.025));
  for(let z=-s[2]/2+.25;z<s[2]/2;z+=.65){
    for(const side of [-1,1]){
      const strip=box([.014,s[1]*.8,.24],'#21323b',[side*(s[0]/2+.01),0,z],.003);
      strip.rotation.x=-.24;group.add(strip);
    }
  }
  return group;
}

function applyTransform(obj:THREE.Object3D,t:Transform){obj.position.set(...t.position);obj.quaternion.set(...t.quaternion);}

function updateMachine(rt:Runtime,props:SceneProps){
  if(rt.lastDesign===props.design&&rt.designQuality===props.quality&&rt.designCourseVersion===props.courseVersion)return false;
  rt.lastDesign=props.design;rt.designQuality=props.quality;rt.designCourseVersion=props.courseVersion;
  rt.designKey=JSON.stringify(props.design);rt.selectionKey='';
  const ids=new Set(props.design.parts.map(p=>p.id));
  for(const[id,obj]of rt.partObjects)if(!ids.has(id)){obj.removeFromParent();disposeTree(obj);rt.partObjects.delete(id);rt.visualKeys.delete(id);}
  rt.wheelParts=props.design.parts.filter(isWheel);rt.lift=initialPlacement(props.design,props.courseVersion).origin[1];
  for(const part of props.design.parts){
    const visualKey=`${part.kind}:${part.color||props.design.color}:${props.quality}:${rt.software}`;
    let object=rt.partObjects.get(part.id);
    if(!object||rt.visualKeys.get(part.id)!==visualKey){
      if(object){object.removeFromParent();disposeTree(object);}
      object=partMesh(part,props.design.color,rt.software,props.quality==='high');
      if(rt.software)simplifyForSoftware(object);
      rt.partObjects.set(part.id,object);rt.visualKeys.set(part.id,visualKey);
      (isWheel(part)?rt.scene:rt.machine).add(object);
    }
    if(!isWheel(part)){object.position.set(...part.position);object.rotation.y=part.rotation*Math.PI/180;}
  }
  rt.wheels=rt.wheelParts.map(p=>rt.partObjects.get(p.id)!);
  return true;
}

function buildBounds(design:Design,lift:number,courseVersion?:string,includeCargo=true){
  const bounds=new THREE.Box3();
  for(const part of design.parts){const size=partSize(part),y=part.position[1]+lift-(isWheel(part)?SUSPENSION_REST_LENGTH:0);bounds.expandByPoint(new THREE.Vector3(part.position[0]-size[0]/2,y-size[1]/2,part.position[2]-size[2]/2));bounds.expandByPoint(new THREE.Vector3(part.position[0]+size[0]/2,y+size[1]/2,part.position[2]+size[2]/2));}
  if(bounds.isEmpty())bounds.set(new THREE.Vector3(-2,0,-1.4),new THREE.Vector3(2,1.2,1.4));
  if(includeCargo&&design.parts.length){const c=initialPlacement(design,courseVersion).cargoLocal;bounds.expandByPoint(new THREE.Vector3(c[0]+.37,c[1]+lift+.37,c[2]+.37));bounds.expandByPoint(new THREE.Vector3(c[0]-.37,c[1]+lift-.37,c[2]-.37));}
  return bounds;
}

function followFrame(design:Design,snapshot:SceneProps['snapshot'],camera:THREE.PerspectiveCamera,courseVersion?:string){
  const placement=initialPlacement(design,courseVersion),body=snapshot?.chassis;
  const origin=new THREE.Vector3(...(body?.position||placement.origin)),rotation=new THREE.Quaternion(...(body?.quaternion||[0,0,0,1]));
  const bounds=buildBounds(design,0,courseVersion,false).applyMatrix4(new THREE.Matrix4().compose(origin,rotation,new THREE.Vector3(1,1,1)));
  const cargo=new THREE.Vector3(...(snapshot?.cargo.position||placement.cargo));
  bounds.expandByPoint(cargo.clone().addScalar(.48));bounds.expandByPoint(cargo.clone().addScalar(-.48));bounds.expandByPoint(cargo.clone().add(new THREE.Vector3(0,1.35,0)));
  const target=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());target.x+=.3;target.y=Math.max(.9,target.y);
  const vertical=THREE.MathUtils.degToRad(camera.fov),horizontal=2*Math.atan(Math.tan(vertical/2)*camera.aspect);
  const distance=THREE.MathUtils.clamp(size.length()/2/Math.sin(Math.min(vertical,horizontal)/2)*1.16,11.6,38);
  return {target,distance};
}

function fitCamera(camera:THREE.PerspectiveCamera,controls:OrbitControls,bounds:THREE.Box3,direction:THREE.Vector3,padding=1.12){
  const center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
  const vertical=THREE.MathUtils.degToRad(camera.fov),horizontal=2*Math.atan(Math.tan(vertical/2)*camera.aspect);
  const distance=Math.max(5,size.length()/2/Math.sin(Math.min(vertical,horizontal)/2))*padding;
  controls.target.copy(center);camera.position.copy(center).add(direction.normalize().multiplyScalar(distance));controls.update();
}

function fitOverviewCamera(camera:THREE.PerspectiveCamera,controls:OrbitControls,bounds:THREE.Box3){
  const center=bounds.getCenter(new THREE.Vector3()),direction=new THREE.Vector3(-.55,1.1,1).normalize(),right=new THREE.Vector3(0,1,0).cross(direction).normalize(),up=direction.clone().cross(right).normalize();
  const tanVertical=Math.tan(THREE.MathUtils.degToRad(camera.fov)/2),tanHorizontal=tanVertical*camera.aspect;
  let distance=12;
  for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){
    const point=new THREE.Vector3(x,y,z).sub(center),near=point.dot(direction);
    distance=Math.max(distance,near+Math.abs(point.dot(right))*1.14/tanHorizontal,near+Math.abs(point.dot(up))*1.14/tanVertical);
  }
  controls.target.copy(center);camera.position.copy(center).addScaledVector(direction,distance);controls.update();
}

function updateSelection(rt:Runtime,props:SceneProps){
  const key=`${props.mode}:${props.selectedId}:${props.invalidIds?.join(',')}:${rt.designKey}`;
  if(rt.selectionKey===key)return;rt.selectionKey=key;clearGroup(rt.selection);
  if(props.mode!=='build')return;
  for(const p of props.design.parts){
    const invalid=props.invalidIds?.includes(p.id),selected=p.id===props.selectedId;
    if(!invalid&&!selected)continue;
    const size=PARTS[p.kind].size;
    const geo=new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0]+.09,size[1]+.09,size[2]+.09));
    const outline=new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:invalid?'#ff6767':palette.lime,depthTest:false,transparent:true,opacity:.95}));
    outline.userData.partId=p.id;outline.position.set(p.position[0],p.position[1]+rt.lift-(isWheel(p)?SUSPENSION_REST_LENGTH:0),p.position[2]);outline.rotation.y=p.rotation*Math.PI/180;outline.renderOrder=20;rt.selection.add(outline);
  }
}

/** Capture a real design independently of the active viewport or WebGL. */
export function renderMachineThumbnail(design:Design,courseVersion?:string):string|undefined{
  if(typeof document==='undefined')return undefined;
  let renderer:SoftwareRenderer|undefined;const scene=new THREE.Scene();
  try{
    renderer=new SoftwareRenderer();renderer.setSize(320,180,false);scene.background=new THREE.Color(palette.charcoal);
    const machine=new THREE.Group(),placement=initialPlacement(design,courseVersion),lift=placement.origin[1];
    for(const part of design.parts){const object=partMesh(part,design.color,true,false);object.position.set(part.position[0],part.position[1]+lift-(isWheel(part)?SUSPENSION_REST_LENGTH:0),part.position[2]);object.rotation.y=part.rotation*Math.PI/180;machine.add(object);}
    scene.add(machine);
    const floor=box([13,.08,10],'#293a43',[0,-.07,0],0);floor.renderOrder=-90;scene.add(floor);
    if(design.parts.length){const cargo=cargoMesh();cargo.position.set(placement.cargoLocal[0],placement.cargoLocal[1]+lift,placement.cargoLocal[2]);machine.add(cargo);}
    simplifyForSoftware(scene);
    const bounds=buildBounds(design,lift,courseVersion),center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
    const camera=new THREE.PerspectiveCamera(36,320/180,.08,100),distance=Math.max(6.4,size.length()*1.32);
    camera.position.copy(center).add(new THREE.Vector3(.78,.55,.9).normalize().multiplyScalar(distance));camera.lookAt(center);renderer.render(scene,camera);
    return renderer.domElement.toDataURL('image/jpeg',.65);
  }catch{return undefined;}finally{disposeTree(scene);renderer?.dispose();}
}

const partThumbnailCache=new Map<string,string>();
/** Parts tray images are renders of the same geometry the student places. */
export function renderPartThumbnail(kind:PartKind,color=palette.lime):string|undefined{
  if(typeof document==='undefined'||!PARTS[kind])return undefined;
  const key=`${kind}:${color}`,cached=partThumbnailCache.get(key);if(cached)return cached;
  let renderer:SoftwareRenderer|undefined;const scene=new THREE.Scene();
  try{
    renderer=new SoftwareRenderer();renderer.setSize(160,112,false);scene.background=new THREE.Color(palette.charcoal);
    const part:Part={id:'thumbnail',kind,position:[0,0,0],rotation:0},object=partMesh(part,color,true,false);scene.add(object);simplifyForSoftware(scene);
    const bounds=new THREE.Box3().setFromObject(object),center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
    const camera=new THREE.PerspectiveCamera(35,160/112,.03,30),distance=Math.max(1.35,size.length()*1.38);
    camera.position.copy(center).add(new THREE.Vector3(.78,.52,.9).normalize().multiplyScalar(distance));camera.lookAt(center);renderer.render(scene,camera);
    const data=renderer.domElement.toDataURL('image/jpeg',.8);partThumbnailCache.set(key,data);return data;
  }catch{return undefined;}finally{disposeTree(scene);renderer?.dispose();}
}

export default function Scene(props:SceneProps){
  const host=useRef<HTMLDivElement>(null),live=useRef(props);live.current=props;
  const runtime=useRef<Runtime|null>(null);
  const [failure,setFailure]=useState(''),[ready,setReady]=useState(false),[compatibility,setCompatibility]=useState(false),[forceSoftware,setForceSoftware]=useState(false);
  useEffect(()=>{
    const container=host.current;if(!container)return;
    let renderer:THREE.WebGLRenderer|SoftwareRenderer,software=forceSoftware;
    try{
      if(forceSoftware)throw new Error('Use compatibility rendering.');
      renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:false,powerPreference:'high-performance'});
    }catch{
      try{renderer=new SoftwareRenderer();software=true;setCompatibility(true);}catch{setFailure('This browser could not open the 3D view. Your machine is saved. Try a modern desktop browser.');return;}
    }
    setFailure('');
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,live.current.quality==='high'?1.5:1));
    renderer.shadowMap.enabled=!software&&live.current.quality==='high';renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
    renderer.domElement.style.cssText='display:block;width:100%;height:100%;touch-action:none;outline-offset:-3px;';
    renderer.domElement.dataset.renderer=software?'software':'webgl';renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('role','img');renderer.domElement.setAttribute('aria-label',sceneDescription(live.current));container.appendChild(renderer.domElement);
    const scene=new THREE.Scene();scene.background=new THREE.Color(palette.navy);scene.fog=new THREE.Fog(palette.navy,62,165);
    let environmentTarget:THREE.WebGLRenderTarget|null=null;
    if(renderer instanceof THREE.WebGLRenderer){const environment=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(renderer);try{environmentTarget=pmrem.fromScene(environment,.04);scene.environment=environmentTarget.texture;scene.environmentIntensity=.45;}catch{}finally{environment.dispose();pmrem.dispose();}}
    const camera=new THREE.PerspectiveCamera(40,1,.08,320);
    const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.12;controls.maxPolarAngle=Math.PI*.475;controls.minPolarAngle=.12;controls.minDistance=3.2;controls.maxDistance=42;controls.enablePan=true;controls.target.set(0,.7,0);
    const hemi=new THREE.HemisphereLight('#d2e3e3','#26342e',2.2);scene.add(hemi);
    const sun=new THREE.DirectionalLight('#f4f4df',3.3);sun.position.set(-7,13,8);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-13;sun.shadow.camera.right=13;sun.shadow.camera.top=13;sun.shadow.camera.bottom=-13;sun.shadow.camera.near=.1;sun.shadow.camera.far=65;sun.shadow.bias=-.00035;sun.shadow.normalBias=.025;sun.shadow.radius=3;scene.add(sun);scene.add(sun.target);
    const fill=new THREE.DirectionalLight('#a4cbdc',1);fill.position.set(8,6,-10);scene.add(fill);
    const rim=new THREE.DirectionalLight('#d5f2a7',.6);rim.position.set(-5,3,-8);scene.add(rim);
    const workshop=buildWorkshop(software),course=buildCourse(software),machine=new THREE.Group(),selection=new THREE.Group(),cargo=cargoMesh(),cargoIndicator=cargoIndicatorMesh(),barrier=barrierMesh(),contactShadows=new THREE.Group();contactShadows.add(contactShadowMesh(),contactShadowMesh());scene.add(workshop,course,machine,selection,cargo,barrier,cargoIndicator,contactShadows);course.visible=false;barrier.visible=false;cargoIndicator.visible=false;if(software)simplifyForSoftware(scene);
    const rt:Runtime={renderer,software,scene,camera,controls,machine,wheels:[],wheelParts:[],cargo,cargoIndicator,contactShadows,barrier,workshop,course,selection,partObjects:new Map(),visualKeys:new Map(),lastDesign:null,designQuality:live.current.quality,mode:live.current.mode,designKey:'',selectionKey:'',lift:.85,followTarget:new THREE.Vector3(),lastCamera:live.current.camera,lastQuality:live.current.quality,lastDifficulty:'standard',sun,resetCamera:()=>{}};
    runtime.current=rt;
    let stopped=false,frame=0,lastRender=0,renderDirty=true,visible=true,renderMean=0,metricsAt=0,lastSnapshot:SceneProps['snapshot']=undefined,followAuto=true,projectionKey='',lastDescription=sceneDescription(live.current);
    let cadenceStart=performance.now(),rateStartAt=cadenceStart,previousRaf:number|null=null,rafTotal=0,renderTotal=0,snapshotTotal=0,windowRafs=0,windowRenders=0,windowSnapshots=0,windowWork=0,windowWorkCount=0,windowMaxWork=0,windowMaxGap=0,maxRafGap=0;
    let rateStartTime=live.current.snapshot?.time??null,lastSimTime=rateStartTime,cadenceMode=live.current.mode;
    const dirty=()=>{renderDirty=true;};controls.addEventListener('change',dirty);
    const cameraInteracted=()=>{if(live.current.mode!=='build')followAuto=false;};controls.addEventListener('start',cameraInteracted);
    const updateViewFocus=()=>{
      const p=live.current,w=Math.max(1,container.clientWidth),h=Math.max(1,container.clientHeight),following=p.mode!=='build'&&p.camera==='follow';
      const focus=p.viewFocus||{x:w>=700?.60:.5,y:.54},key=`${w}:${h}:${following}:${focus.x}:${focus.y}`;if(key===projectionKey)return;projectionKey=key;
      if(following)camera.setViewOffset(w,h,(.5-THREE.MathUtils.clamp(focus.x,.35,.65))*w,(.5-THREE.MathUtils.clamp(focus.y,.35,.65))*h,w,h);else camera.clearViewOffset();
      dirty();
    };
    const worldLabels:THREE.Sprite[]=[],arenaProps:THREE.Object3D[]=[];scene.traverse(object=>{if(object instanceof THREE.Sprite&&(object.userData.worldLabel||object.userData.screenSize)&&!object.userData.labelDetail)worldLabels.push(object);if(typeof object.userData.arenaSide==='number')arenaProps.push(object);});
    const updateWorldLabels=()=>{
      const p=live.current;positionWorldLabels(worldLabels,scene,camera,container.clientWidth,container.clientHeight,p.mode==='build'?'build':p.camera,p.overlayRegions);
    };
    rt.resetCamera=()=>{
      const p=live.current;followAuto=true;updateViewFocus();
      if(p.mode==='build'){
        controls.maxDistance=35;controls.minDistance=3.2;camera.fov=40;camera.near=.08;camera.far=320;camera.updateProjectionMatrix();
        fitCamera(camera,controls,buildBounds(p.design,initialPlacement(p.design,p.courseVersion).origin[1],p.courseVersion),new THREE.Vector3(.8,.57,1),1.1);
      }else if(p.camera==='overview'){
        controls.maxDistance=600;controls.minDistance=12;camera.fov=43;camera.near=.4;camera.far=900;camera.updateProjectionMatrix();
        fitOverviewCamera(camera,controls,new THREE.Box3(new THREE.Vector3(-8,-.5,-5),new THREE.Vector3(68,7,5)));
      }else{
        camera.fov=43;camera.near=.08;camera.far=320;camera.updateProjectionMatrix();const framing=followFrame(p.design,p.snapshot,camera,p.courseVersion);
        controls.target.copy(framing.target);camera.position.copy(framing.target).add(new THREE.Vector3(3.9,7.6,11.8).normalize().multiplyScalar(framing.distance));controls.maxDistance=60;controls.minDistance=4;
      }
      controls.update();dirty();
    };
    updateMachine(rt,live.current);
    let lastAspect=0;
    const resize=()=>{
      const w=container.clientWidth,h=container.clientHeight;visible=w>0&&h>0;if(!visible)return;
      const aspect=w/h,needsFit=!lastAspect||Math.abs(Math.log(aspect/lastAspect))>.35;
      camera.aspect=aspect;camera.updateProjectionMatrix();renderer.setSize(w,h,false);lastAspect=aspect;updateViewFocus();if(needsFit)rt.resetCamera();dirty();
    };
    const observer=new ResizeObserver(resize);observer.observe(container);resize();rt.resetCamera();
    const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2(),activePointers=new Set<number>();
    type Drag={id:string;pointerId:number;plane:THREE.Plane;offset:THREE.Vector3;startX:number;startY:number;original:Vec3;proposed:Vec3;moving:boolean};
    type TouchSample={x:number;y:number};
    const touches=new Map<number,TouchSample>();
    let drag:Drag|null=null,floorDown:{x:number;y:number;id:number}|null=null,touchGesture:{center:TouchSample;distance:number;count:number}|null=null;
    const touchState=()=>{
      const points=[...touches.values()].slice(0,2),first=points[0]||{x:0,y:0},second=points[1]||first;
      return{center:{x:(first.x+second.x)/2,y:(first.y+second.y)/2},distance:Math.hypot(second.x-first.x,second.y-first.y),count:points.length};
    };
    const pointerRay=(e:PointerEvent)=>{camera.updateMatrixWorld();const rect=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(pointer,camera);};
    const releaseDrag=(commit:boolean)=>{
      const current=drag;drag=null;controls.enabled=true;renderer.domElement.style.cursor='grab';
      if(current){
        if(renderer.domElement.hasPointerCapture(current.pointerId))renderer.domElement.releasePointerCapture(current.pointerId);
        const part=live.current.design.parts.find(p=>p.id===current.id),object=rt.partObjects.get(current.id);
        if(part&&object&&!isWheel(part))object.position.set(...part.position);
        if(commit&&current.moving&&current.proposed.some((n,i)=>n!==current.original[i]))live.current.onMove?.(current.id,current.proposed);
      }
      dirty();
    };
    const down=(e:PointerEvent)=>{
      activePointers.add(e.pointerId);
      if(e.pointerType==='touch')touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(touchGesture){renderer.domElement.setPointerCapture(e.pointerId);touchGesture=touchState();return;}
      if(activePointers.size>1){
        // OrbitControls did not receive a finger that began a part drag. Hand
        // that specific gesture over to a local pinch/pan controller so the
        // second finger never accidentally drags a part or jumps the camera.
        const fromPart=Boolean(drag)&&touches.size>1;releaseDrag(false);floorDown=null;
        if(fromPart){touchGesture=touchState();controls.enabled=false;for(const id of touches.keys())renderer.domElement.setPointerCapture(id);e.preventDefault();}
        return;
      }
      if(live.current.mode!=='build'||e.button!==0)return;
      pointerRay(e);scene.updateMatrixWorld();const hits=raycaster.intersectObjects([...rt.partObjects.values()],true),hit=hits.find(h=>h.object.userData.partId),id=hit?.object.userData.partId as string|undefined;
      if(id&&hit){
        live.current.onSelect(id);const part=live.current.design.parts.find(p=>p.id===id);if(!part)return;
        if(!live.current.onMove)return;
        controls.enabled=false;floorDown=null;
        const y=part.position[1]+rt.lift-(isWheel(part)?SUSPENSION_REST_LENGTH:0),plane=new THREE.Plane(new THREE.Vector3(0,1,0),-y),point=new THREE.Vector3();if(!raycaster.ray.intersectPlane(plane,point)){controls.enabled=true;return;}
        drag={id,pointerId:e.pointerId,plane,offset:point.sub(new THREE.Vector3(part.position[0],y,part.position[2])),startX:e.clientX,startY:e.clientY,original:[...part.position],proposed:[...part.position],moving:false};renderer.domElement.setPointerCapture(e.pointerId);
      }else floorDown={x:e.clientX,y:e.clientY,id:e.pointerId};
    };
    const move=(e:PointerEvent)=>{
      if(touches.has(e.pointerId))touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(touchGesture){
        const next=touchState(),previous=touchGesture;touchGesture=next;
        if(!next.count||previous.count!==next.count)return;
        const dx=next.center.x-previous.center.x,dy=next.center.y-previous.center.y,height=Math.max(1,container.clientHeight);
        if(next.count>1){
          const offset=camera.position.clone().sub(controls.target),distance=offset.length();
          if(next.distance>8&&previous.distance>8&&distance>0)camera.position.copy(controls.target).add(offset.multiplyScalar(THREE.MathUtils.clamp(distance*previous.distance/next.distance,controls.minDistance,controls.maxDistance)/distance));
          camera.updateMatrixWorld();const worldPerPixel=2*camera.position.distanceTo(controls.target)*Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)/height;
          const pan=new THREE.Vector3().setFromMatrixColumn(camera.matrix,0).multiplyScalar(-dx*worldPerPixel).add(new THREE.Vector3().setFromMatrixColumn(camera.matrix,1).multiplyScalar(dy*worldPerPixel));controls.target.add(pan);camera.position.add(pan);
        }else{
          const spherical=new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));spherical.theta-=2*Math.PI*dx/height;spherical.phi=THREE.MathUtils.clamp(spherical.phi-2*Math.PI*dy/height,controls.minPolarAngle,controls.maxPolarAngle);camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
        }
        controls.update();dirty();e.preventDefault();return;
      }
      if(!drag||drag.pointerId!==e.pointerId)return;
      if(Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<5&&!drag.moving)return;
      drag.moving=true;pointerRay(e);const point=new THREE.Vector3();if(!raycaster.ray.intersectPlane(drag.plane,point))return;point.sub(drag.offset);
      const next:Vec3=[Math.max(-4,Math.min(4,Math.round(point.x*4)/4)),drag.original[1],Math.max(-3,Math.min(3,Math.round(point.z*4)/4))];
      if(next.every((n,i)=>n===drag!.proposed[i]))return;drag.proposed=next;
      const part=live.current.design.parts.find(p=>p.id===drag!.id),object=rt.partObjects.get(drag.id);if(part&&object&&!isWheel(part))object.position.set(...next);
      renderer.domElement.style.cursor='grabbing';dirty();
    };
    const up=(e:PointerEvent)=>{
      activePointers.delete(e.pointerId);touches.delete(e.pointerId);
      if(touchGesture){
        if(e.type==='pointercancel'){cancel();return;}
        if(touches.size)touchGesture=touchState();else{touchGesture=null;controls.enabled=true;renderer.domElement.style.cursor='grab';}
        floorDown=null;return;
      }
      if(drag?.pointerId===e.pointerId)releaseDrag(e.type==='pointerup');
      else if(floorDown?.id===e.pointerId&&e.type==='pointerup'&&Math.hypot(e.clientX-floorDown.x,e.clientY-floorDown.y)<4)live.current.onSelect(null);
      floorDown=null;
    };
    const cancel=()=>{
      const ids=[...activePointers];activePointers.clear();touches.clear();touchGesture=null;floorDown=null;
      // Finish OrbitControls' gesture as well as our own. Releasing capture
      // alone leaves its pointer state active after a window loses focus.
      // Local gesture state is cleared first so these events cannot recurse.
      for(const id of ids)renderer.domElement.dispatchEvent(new PointerEvent('pointercancel',{pointerId:id}));
      releaseDrag(false);
      for(const id of ids)if(renderer.domElement.hasPointerCapture(id))renderer.domElement.releasePointerCapture(id);
    };
    const keyboard=(e:KeyboardEvent)=>{if(e.key==='Escape'&&(drag||touchGesture)){e.preventDefault();cancel();}};
    const contextLost=(e:Event)=>{e.preventDefault();setReady(false);setForceSoftware(true);};
    const visibility=()=>{if(!document.hidden)dirty();};
    renderer.domElement.style.cursor='grab';renderer.domElement.addEventListener('pointerdown',down,true);renderer.domElement.addEventListener('pointermove',move,true);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('pointercancel',up);renderer.domElement.addEventListener('keydown',keyboard);renderer.domElement.addEventListener('webglcontextlost',contextLost);window.addEventListener('blur',cancel);document.addEventListener('visibilitychange',visibility);
    document.fonts?.load('800 24px "Barlow Condensed"').then(()=>{
      if(stopped)return;
      scene.traverse(object=>{
        if(!(object instanceof THREE.Sprite)||!object.userData.worldLabel)return;
        const texture=object.material.map,canvas=texture?.image as HTMLCanvasElement|undefined;if(!canvas||!texture)return;paintWorldLabel(canvas,object.userData.worldLabel);texture.needsUpdate=true;
      });dirty();
    }).catch(()=>{});
    const animate=(rafTime?:number)=>{
      if(stopped)return;frame=requestAnimationFrame(animate);const tickStart=performance.now(),p=live.current;
      if(rafTime!==undefined){
        const gap=previousRaf===null?0:tickStart-previousRaf;previousRaf=tickStart;windowRafs++;rafTotal++;windowMaxGap=Math.max(windowMaxGap,gap);maxRafGap=Math.max(maxRafGap,gap);
      }
      const simTime=p.snapshot?.time??null;
      if(cadenceMode!==p.mode||simTime!==null&&lastSimTime!==null&&simTime<lastSimTime-.001){cadenceMode=p.mode;rateStartTime=simTime;rateStartAt=tickStart;}
      else if(rateStartTime===null&&simTime!==null){rateStartTime=simTime;rateStartAt=tickStart;}
      lastSimTime=simTime;
      if(updateMachine(rt,p))dirty();if(drag&&(!p.onMove||!p.design.parts.some(part=>part.id===drag!.id)))cancel();
      const description=sceneDescription(p);if(description!==lastDescription){lastDescription=description;renderer.domElement.setAttribute('aria-label',description);}
      if(rt.mode!==p.mode||rt.lastCamera!==p.camera){cancel();rt.mode=p.mode;rt.lastCamera=p.camera;rt.resetCamera();}
      if(rt.lastQuality!==p.quality){rt.lastQuality=p.quality;renderer.setPixelRatio(Math.min(window.devicePixelRatio,p.quality==='high'?1.5:1));renderer.shadowMap.enabled=!software&&p.quality==='high';resize();dirty();}
      if(rt.lastDifficulty!==(p.difficulty||'standard')){
        rt.lastDifficulty=p.difficulty||'standard';course.children.forEach(child=>{const surface=child.userData.surface;if(surface?.kind==='rough'){child.scale.y=rt.lastDifficulty==='hard'?1.6:1;child.position.y=surface.size[1]*child.scale.y/2;}});dirty();
      }
      const building=p.mode==='build';workshop.visible=building;course.visible=!building;barrier.visible=!building;selection.visible=building;
      if(building){
        machine.position.set(0,rt.lift,0);machine.quaternion.identity();
        rt.wheelParts.forEach((part,i)=>{const position=drag?.id===part.id?drag.proposed:part.position,wheel=rt.wheels[i];wheel.position.set(position[0],position[1]+rt.lift-SUSPENSION_REST_LENGTH,position[2]);wheel.quaternion.setFromAxisAngle(new THREE.Vector3(0,1,0),part.rotation*Math.PI/180);});
        const placement=initialPlacement(p.design,p.courseVersion);cargo.position.set(placement.cargoLocal[0],placement.cargoLocal[1]+rt.lift,placement.cargoLocal[2]);cargo.quaternion.identity();cargo.visible=p.design.parts.length>0;sun.position.set(-7,13,8);sun.target.position.set(0,0,0);
      }else{
        const snap=p.snapshot;
        if(snap){
          applyTransform(machine,snap.chassis);applyTransform(cargo,snap.cargo);cargo.visible=true;applyTransform(barrier,snap.barrier);snap.wheels.forEach((t,i)=>{if(rt.wheels[i])applyTransform(rt.wheels[i],t);});
          if(p.camera==='follow'){
            const framing=followFrame(p.design,snap,camera,p.courseVersion),delta=framing.target.clone().sub(controls.target);controls.target.add(delta);camera.position.add(delta);
            if(followAuto){const offset=camera.position.clone().sub(controls.target),distance=offset.length();if(distance>0)camera.position.copy(controls.target).add(offset.multiplyScalar(THREE.MathUtils.lerp(distance,framing.distance,.14)/distance));}
          }
          sun.position.set(snap.chassis.position[0]-7,13,snap.chassis.position[2]+8);sun.target.position.set(snap.chassis.position[0],0,snap.chassis.position[2]);
        }else{
          const placement=initialPlacement(p.design,p.courseVersion);machine.position.set(...placement.origin);machine.quaternion.identity();cargo.position.set(...placement.cargo);cargo.quaternion.identity();cargo.visible=p.design.parts.length>0;
          rt.wheelParts.forEach((part,i)=>{rt.wheels[i].position.set(part.position[0]+placement.origin[0],part.position[1]+placement.origin[1]-SUSPENSION_REST_LENGTH,part.position[2]+placement.origin[2]);rt.wheels[i].quaternion.setFromAxisAngle(new THREE.Vector3(0,1,0),part.rotation*Math.PI/180);});barrier.position.set(...COURSE.barrier.position);barrier.quaternion.identity();
        }
      }
      cargoIndicator.visible=!building&&cargo.visible;cargoIndicator.position.copy(cargo.position);cargoIndicator.children[0].quaternion.copy(cargo.quaternion);cargoIndicator.children[0].visible=p.camera==='follow';cargoIndicator.children[1].visible=p.camera==='follow';
      updateContactShadows(rt,p);
      const oldSelection=rt.selectionKey;updateSelection(rt,p);if(oldSelection!==rt.selectionKey)dirty();
      if(building)for(const outline of selection.children){const part=p.design.parts.find(item=>item.id===outline.userData.partId);if(!part)continue;const position=drag?.id===part.id?drag.proposed:part.position;outline.position.set(position[0],position[1]+rt.lift-(isWheel(part)?SUSPENSION_REST_LENGTH:0),position[2]);}
      if(lastSnapshot!==p.snapshot){lastSnapshot=p.snapshot;windowSnapshots++;snapshotTotal++;dirty();}updateViewFocus();controls.update();
      if(scene.fog instanceof THREE.Fog){const overview=!building&&p.camera==='overview',distance=camera.position.distanceTo(controls.target);scene.fog.near=overview?Math.max(62,distance+45):62;scene.fog.far=overview?Math.max(165,distance+185):165;}
      // Camera-side architecture is decorative and outside the course. Keep
      // the broadcast sightline clear; every physical obstacle remains visible.
      const side=camera.position.z-controls.target.z;
      for(const prop of arenaProps){const show=building||p.camera!=='follow'||Math.abs(side)<2||(prop.userData.arenaSide-controls.target.z)*side<0;if(prop.visible!==show){prop.visible=show;dirty();}}
      const t=performance.now(),interval=software?40:p.quality==='low'?32:16;
      if(renderDirty&&visible&&!document.hidden&&t-lastRender>=interval){const start=performance.now();updateWorldLabels();renderer.render(scene,camera);const elapsed=performance.now()-start;renderMean=renderMean?renderMean*.85+elapsed*.15:elapsed;lastRender=t;renderDirty=false;windowRenders++;renderTotal++;if(t-metricsAt>1000){renderer.domElement.dataset.renderMs=renderMean.toFixed(2);renderer.domElement.dataset.renderedAt=Math.round(t).toString();if(renderer instanceof THREE.WebGLRenderer)renderer.domElement.dataset.drawCalls=renderer.info.render.calls.toString();metricsAt=t;}}
      const tickEnd=performance.now(),work=tickEnd-tickStart;windowWork+=work;windowWorkCount++;windowMaxWork=Math.max(windowMaxWork,work);
      if(tickEnd-cadenceStart>=1000){
        // Measured callback/draw/update cadence, not a claim about display FPS.
        // A long callback gap remains observable when a browser or host pauses
        // RAF while the document itself still reports visible.
        const seconds=(tickEnd-cadenceStart)/1000,rateSeconds=(tickEnd-rateStartAt)/1000;
        Object.assign(renderer.domElement.dataset,{
          cadenceWindowMs:Math.round(tickEnd-cadenceStart).toString(),
          rafHz:(windowRafs/seconds).toFixed(2),renderHz:(windowRenders/seconds).toFixed(2),snapshotHz:(windowSnapshots/seconds).toFixed(2),
          simRate:simTime!==null&&rateStartTime!==null&&p.mode!=='build'&&rateSeconds>.05?((simTime-rateStartTime)/rateSeconds).toFixed(3):'n/a',
          snapshotTime:simTime===null?'n/a':simTime.toFixed(3),sceneMode:p.mode,documentVisibility:document.visibilityState,
          sceneWorkMs:(windowWork/Math.max(1,windowWorkCount)).toFixed(2),sceneWorkMaxMs:windowMaxWork.toFixed(2),
          rafGapMs:windowMaxGap.toFixed(1),rafGapMaxMs:maxRafGap.toFixed(1),
          rafCount:rafTotal.toString(),renderCount:renderTotal.toString(),snapshotCount:snapshotTotal.toString(),cadenceAt:Math.round(tickEnd).toString(),
        });
        cadenceStart=tickEnd;rateStartAt=tickEnd;rateStartTime=simTime;windowRafs=0;windowRenders=0;windowSnapshots=0;windowWork=0;windowWorkCount=0;windowMaxWork=0;windowMaxGap=0;
      }
    };animate();
    live.current.onReady?.({capture:()=>renderMachineThumbnail(live.current.design,live.current.courseVersion)||'',resetCamera:rt.resetCamera});setReady(true);
    return()=>{
      stopped=true;cancelAnimationFrame(frame);observer.disconnect();controls.removeEventListener('change',dirty);controls.removeEventListener('start',cameraInteracted);controls.dispose();renderer.domElement.removeEventListener('pointerdown',down,true);renderer.domElement.removeEventListener('pointermove',move,true);renderer.domElement.removeEventListener('pointerup',up);renderer.domElement.removeEventListener('pointercancel',up);renderer.domElement.removeEventListener('keydown',keyboard);renderer.domElement.removeEventListener('webglcontextlost',contextLost);window.removeEventListener('blur',cancel);document.removeEventListener('visibilitychange',visibility);disposeTree(scene);environmentTarget?.dispose();renderer.dispose();if(renderer.domElement.parentNode===container)container.removeChild(renderer.domElement);runtime.current=null;
    };
  },[forceSoftware]);
  return <div ref={host} className="machine-scene" style={{position:'relative',width:'100%',height:'100%',minHeight:220,overflow:'hidden',background:palette.navy}}>
    {failure?<div role="alert" className="scene-failure" style={{position:'absolute',inset:0,display:'grid',placeContent:'center',padding:32,color:palette.ivory,fontSize:16,lineHeight:1.6,textAlign:'center'}}>{failure}</div>:!ready?<div className="scene-loading" style={{position:'absolute',inset:0,display:'grid',placeContent:'center',color:palette.lime,fontSize:16}}>Opening engineering bay…</div>:null}
    {ready&&compatibility&&<div className="scene-compatibility" title="Software-rendered 3D with the same physics. Simplified graphics support devices without GPU acceleration." style={{position:'absolute',right:14,bottom:12,padding:'5px 8px',borderRadius:4,border:'1px solid #44564c',background:'#17252ddf',color:'#a9bfaa',fontSize:12,pointerEvents:'none'}}>Compatibility graphics</div>}
  </div>;
}
