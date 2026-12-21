import * as THREE from 'three';

type FlatFace = { indices: number[]; materialIndex: number };
const flatFaceCache = new WeakMap<THREE.BufferGeometry, FlatFace[]>();

/** Treat a planar surface as one polygon. Sorting the triangles of concentric
 * wheel caps independently makes a farther cap cut false wedges into its rim.
 * Quad/cap boundaries preserve the real mesh and remove that painter artifact. */
function flatFaces(geometry:THREE.BufferGeometry):FlatFace[]{
  const cached=flatFaceCache.get(geometry);if(cached)return cached;
  const position=geometry.getAttribute('position'),index=geometry.index?.array;
  const total=index?index.length:position.count,faces:FlatFace[]=[];
  const vertex=(i:number)=>index?index[i]:i;
  const canonical=new Map<string,number>(),ids:number[]=[];
  for(let i=0;i<position.count;i++){
    const key=`${Math.round(position.getX(i)*1e7)}:${Math.round(position.getY(i)*1e7)}:${Math.round(position.getZ(i)*1e7)}`;
    const first=canonical.get(key);if(first===undefined){canonical.set(key,i);ids[i]=i;}else ids[i]=first;
  }
  const boundary=(start:number,count:number):number[]|null=>{
    const edges=new Map<string,{a:number;b:number;count:number}>();
    for(let i=start;i<start+count;i+=3){
      const tri=[ids[vertex(i)],ids[vertex(i+1)],ids[vertex(i+2)]];
      for(let n=0;n<3;n++){
        const a=tri[n],b=tri[(n+1)%3];if(a===b)continue;
        const key=a<b?`${a}:${b}`:`${b}:${a}`,edge=edges.get(key);
        if(edge)edge.count++;else edges.set(key,{a,b,count:1});
      }
    }
    const outer=[...edges.values()].filter(edge=>edge.count===1);if(outer.length<3)return null;
    const next=new Map(outer.map(edge=>[edge.a,edge.b])),loop=[outer[0].a];
    let current=outer[0].a;
    for(let i=0;i<outer.length;i++){
      const end=next.get(current);if(end===undefined)return null;
      if(end===loop[0])return loop.length===outer.length?loop:null;
      loop.push(end);current=end;
    }
    return null;
  };
  const append=(start:number,count:number,materialIndex:number,merge:boolean)=>{
    const polygon=merge?boundary(start,count):null;
    if(polygon){faces.push({indices:polygon,materialIndex});return;}
    for(let i=start;i<start+count;i+=3)faces.push({indices:[vertex(i),vertex(i+1),vertex(i+2)],materialIndex});
  };
  const groups=geometry.groups.length?geometry.groups:[{start:0,count:total,materialIndex:0}];
  for(const group of groups){
    const materialIndex=group.materialIndex||0;
    if(geometry.type==='CylinderGeometry'&&materialIndex!==0){append(group.start,group.count,materialIndex,true);continue;}
    const quad=geometry.type==='BoxGeometry'||geometry.type==='PlaneGeometry'||geometry.type==='CylinderGeometry';
    if(quad)for(let i=group.start;i<group.start+group.count;i+=6)append(i,Math.min(6,group.start+group.count-i),materialIndex,true);
    else append(group.start,group.count,materialIndex,false);
  }
  flatFaceCache.set(geometry,faces);return faces;
}

/** CPU perspective renderer for school devices where WebGL is disabled.
 * Uses the SAME Three scene/camera/transforms as the accelerated renderer.
 * Faces are near-clipped, lit, and depth-sorted; physics never changes. */
export class SoftwareRenderer {
  domElement: HTMLCanvasElement;
  shadowMap = { enabled: false, type: THREE.PCFSoftShadowMap as THREE.ShadowMapType };
  outputColorSpace: string = THREE.SRGBColorSpace;
  toneMapping: THREE.ToneMapping = THREE.NoToneMapping;
  toneMappingExposure = 1;
  private context: CanvasRenderingContext2D;
  private width = 1;
  private height = 1;
  private scale = 1;
  constructor() {
    this.domElement = document.createElement('canvas');
    const context = this.domElement.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas graphics are unavailable.');
    this.context = context;
  }
  setPixelRatio(_ratio: number) { this.scale = 1; }
  setSize(width: number, height: number, updateStyle = true) {
    this.width = width; this.height = height;
    this.domElement.width = Math.round(width * this.scale);
    this.domElement.height = Math.round(height * this.scale);
    if (updateStyle) { this.domElement.style.width = `${width}px`; this.domElement.style.height = `${height}px`; }
  }
  dispose() { this.domElement.width = 1; this.domElement.height = 1; }
  render(scene: THREE.Scene, camera: THREE.Camera) {
    const ctx = this.context, width = this.width, height = this.height;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const background = scene.background instanceof THREE.Color ? scene.background.getStyle() : '#10161c';
    ctx.fillStyle = background; ctx.fillRect(0, 0, width, height);
    scene.updateMatrixWorld(); camera.updateMatrixWorld();
    const view = camera.matrixWorldInverse, projection = camera.projectionMatrix;
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(projection, view));
    const near = (camera as THREE.PerspectiveCamera).near || .08;
    type Point = { x: number; y: number };
    type Command = { depth: number; order: number; points?: Point[]; color?: string; opacity: number; shadow?:boolean; line?: boolean; lineWidth?: number; image?: CanvasImageSource; imageWidth?: number; imageHeight?: number };
    const commands: Command[] = [];
    const light = new THREE.Vector3(-.42, .84, .38).normalize();
    const fog = scene.fog instanceof THREE.Fog ? scene.fog : null;
    const fogColor = scene.background instanceof THREE.Color ? scene.background : new THREE.Color('#10161c');
    const project = (p: THREE.Vector3): Point => {
      const q = p.clone().applyMatrix4(projection);
      return { x: (q.x * .5 + .5) * width, y: (-q.y * .5 + .5) * height };
    };
    function clip(points: THREE.Vector3[]) {
      const out: THREE.Vector3[] = [];
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        const aIn = a.z <= -near, bIn = b.z <= -near;
        if (aIn) out.push(a);
        if (aIn !== bIn) out.push(a.clone().lerp(b, (-near - a.z) / (b.z - a.z)));
      }
      return out;
    }
    const colorOf = (mat: THREE.Material, shade = 1, depth = 0) => {
      const color = 'color' in mat ? (mat as THREE.MeshStandardMaterial).color.clone() : new THREE.Color('#607987');
      color.multiplyScalar(shade);
      if(mat instanceof THREE.MeshStandardMaterial)color.add(mat.emissive.clone().multiplyScalar(mat.emissiveIntensity*.38));
      if(fog&&'fog' in mat&&mat.fog)color.lerp(fogColor,THREE.MathUtils.smoothstep(depth,fog.near,fog.far));
      color.convertLinearToSRGB();
      return `rgb(${Math.round(THREE.MathUtils.clamp(color.r,0,1)*255)},${Math.round(THREE.MathUtils.clamp(color.g,0,1)*255)},${Math.round(THREE.MathUtils.clamp(color.b,0,1)*255)})`;
    };
    scene.traverseVisible(object => {
      if (object instanceof THREE.Mesh) {
        if (!frustum.intersectsObject(object)) return;
        if(object.userData.groundShadow){
          const center=new THREE.Vector3().applyMatrix4(object.matrixWorld).applyMatrix4(view);if(center.z>-near)return;
          const x=new THREE.Vector3(.5,0,0).applyMatrix4(object.matrixWorld).applyMatrix4(view),y=new THREE.Vector3(0,.5,0).applyMatrix4(object.matrixWorld).applyMatrix4(view),mat=Array.isArray(object.material)?object.material[0]:object.material;
          if(x.z>-near||y.z>-near)return;
          commands.push({depth:-center.z,order:object.renderOrder,points:[project(center),project(x),project(y)],opacity:mat.opacity,shadow:true});return;
        }
        const geometry = object.geometry;
        const pos = geometry.getAttribute('position'); if (!pos) return;
        const worlds: THREE.Vector3[] = [], views: THREE.Vector3[] = [];
        for (let i=0;i<pos.count;i++) { const p=new THREE.Vector3().fromBufferAttribute(pos,i).applyMatrix4(object.matrixWorld); worlds.push(p); views.push(p.clone().applyMatrix4(view)); }
        const mats = Array.isArray(object.material) ? object.material : [object.material];
        for (const face of flatFaces(geometry)) {
          const [ai,bi,ci]=face.indices;
          const clipped=clip(face.indices.map(i=>views[i]));if(clipped.length<3)continue;
          const screen=clipped.map(project);
          if(screen.every(p=>p.x<0)||screen.every(p=>p.x>width)||screen.every(p=>p.y<0)||screen.every(p=>p.y>height))continue;
          const area=(screen[1].x-screen[0].x)*(screen[2].y-screen[0].y)-(screen[1].y-screen[0].y)*(screen[2].x-screen[0].x);
          const mat=mats[face.materialIndex]||mats[0];if(!mat.visible||mat.opacity<=0)continue;
          if(mat.side===THREE.FrontSide&&area>=0||mat.side===THREE.BackSide&&area<=0||Math.abs(area)<.15)continue;
          const normal=worlds[bi].clone().sub(worlds[ai]).cross(worlds[ci].clone().sub(worlds[ai])).normalize();
          const lit=mat instanceof THREE.MeshBasicMaterial?1:.64+.47*Math.max(0,normal.dot(light));
          const depth=-clipped.reduce((n,p)=>n+p.z,0)/clipped.length;
          commands.push({depth,order:object.renderOrder,points:screen,color:colorOf(mat,lit,depth),opacity:mat.opacity});
        }
      } else if (object instanceof THREE.Line) {
        const pos=object.geometry.getAttribute('position');if(!pos)return;
        const mat=Array.isArray(object.material)?object.material[0]:object.material;
        const vertexColors=object.geometry.getAttribute('color');
        const jump=object instanceof THREE.LineSegments?2:1;
        for(let i=0;i<pos.count-1;i+=jump){
          let a=new THREE.Vector3().fromBufferAttribute(pos,i).applyMatrix4(object.matrixWorld).applyMatrix4(view),b=new THREE.Vector3().fromBufferAttribute(pos,i+1).applyMatrix4(object.matrixWorld).applyMatrix4(view);
          if(a.z>-near&&b.z>-near)continue;
          if(a.z>-near)a=a.clone().lerp(b,(-near-a.z)/(b.z-a.z));
          if(b.z>-near)b=b.clone().lerp(a,(-near-b.z)/(a.z-b.z));
          const points=[project(a),project(b)];
          const vertexColor=vertexColors?new THREE.Color().fromBufferAttribute(vertexColors,i).getStyle():colorOf(mat);
          commands.push({depth:-(a.z+b.z)/2-.001,order:object.renderOrder,points,color:vertexColor,opacity:mat.opacity,line:true,lineWidth:object.renderOrder?1.8:.65});
        }
      } else if (object instanceof THREE.Sprite) {
        const position=new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).applyMatrix4(view);
        if(position.z>-near)return;
        const p=project(position),scale=new THREE.Vector3();object.getWorldScale(scale);
        const h=Math.abs(projection.elements[5]*scale.y/-position.z*height/2),w=Math.abs(projection.elements[0]*scale.x/-position.z*width/2);
        if(h<2||p.x+w<0||p.x-w>width||p.y+h<0||p.y-h>height)return;
        const image=object.material.map?.image as CanvasImageSource|undefined;
        if(image)commands.push({depth:-position.z,order:object.renderOrder,points:[p],image,imageWidth:w,imageHeight:h,opacity:object.material.opacity});
      }
    });
    commands.sort((a,b)=>a.order-b.order||b.depth-a.depth);
    ctx.lineJoin='round';
    for(const command of commands){
      ctx.globalAlpha=command.opacity;
      const points=command.points!;
      if(command.shadow){
        const[c,x,y]=points;ctx.save();ctx.transform(x.x-c.x,x.y-c.y,y.x-c.x,y.y-c.y,c.x,c.y);const gradient=ctx.createRadialGradient(0,0,0,0,0,1);gradient.addColorStop(0,'rgba(0,0,0,.6)');gradient.addColorStop(.42,'rgba(0,0,0,.38)');gradient.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=gradient;ctx.fillRect(-1,-1,2,2);ctx.restore();continue;
      }
      if(command.image){ctx.drawImage(command.image,points[0].x-command.imageWidth!/2,points[0].y-command.imageHeight!/2,command.imageWidth!,command.imageHeight!);continue;}
      ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);
      if(command.line){ctx.strokeStyle=command.color!;ctx.lineWidth=command.lineWidth||1;ctx.stroke();}
      else {ctx.closePath();ctx.fillStyle=command.color!;ctx.fill();ctx.strokeStyle=command.color!;ctx.lineWidth=.4;ctx.stroke();}
    }
    ctx.globalAlpha=1;
  }
}

/** Low-poly meshes keep software drawing responsive while preserving physical dimensions. */
export function simplifyForSoftware(root: THREE.Object3D) {
  root.traverse(object=>{
    if(!(object instanceof THREE.Mesh)||object.userData.softwareSimplified)return;
    const shape=object.userData.softwareShape;
    if(shape?.kind==='box'){
      object.geometry.dispose();object.geometry=new THREE.BoxGeometry(...shape.size as [number,number,number],...(shape.segments||[1,1,1]) as [number,number,number]);
    } else if(shape?.kind==='cylinder'){
      object.geometry.dispose();object.geometry=new THREE.CylinderGeometry(shape.radius,shape.radius,shape.depth,shape.segments||24);
    }
    object.userData.softwareSimplified=true;
  });
}
