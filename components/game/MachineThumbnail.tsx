'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import {COURSE_VERSION,type Design} from '../../lib/game/model';
import {renderMachineThumbnail} from './Scene';

export type MachineThumbnailProps={
  design:Design;
  courseVersion?:string;
  src?:string|null;
  alt?:string;
  className?:string;
};

type CacheEntry={src:string;bytes:number};
type RenderJob={design:Design;courseVersion:string;queuedAt:number;listeners:Set<(src:string|undefined)=>void>};
const cache=new Map<string,CacheEntry>();
const jobs=new Map<string,RenderJob>();
const waitingElements=new Map<Element,()=>void>();
const MAX_CACHE_ENTRIES=128,MAX_CACHE_BYTES=2_500_000;
let cacheBytes=0,observer:IntersectionObserver|null=null,scheduled=false;

function geometryKey(design:Design,courseVersion:string){
  // Names and part IDs are not drawn. Including construction order preserves
  // the exact fallback render of unusual overlapping, differently colored parts.
  return JSON.stringify([courseVersion,design.version,design.color,design.power,design.parts.map(part=>[part.kind,part.position,part.rotation,part.color||''])]);
}

function cachedImage(key:string){
  const found=cache.get(key);if(!found)return undefined;
  cache.delete(key);cache.set(key,found);return found.src;
}

function remember(key:string,src:string){
  const previous=cache.get(key);if(previous){cacheBytes-=previous.bytes;cache.delete(key);}
  const bytes=(key.length+src.length)*2;cache.set(key,{src,bytes});cacheBytes+=bytes;
  while(cache.size>MAX_CACHE_ENTRIES||cacheBytes>MAX_CACHE_BYTES){
    const oldest=cache.keys().next().value as string|undefined;if(oldest===undefined)break;
    cacheBytes-=cache.get(oldest)!.bytes;cache.delete(oldest);
  }
}

function scheduleRender(){
  if(scheduled||!jobs.size||typeof window==='undefined')return;
  scheduled=true;
  const run=(deadline?:IdleDeadline)=>{
    scheduled=false;if(!jobs.size)return;
    const item=jobs.entries().next().value as [string,RenderJob]|undefined;if(!item)return;
    const[key,job]=item;
    if(deadline&&!deadline.didTimeout&&deadline.timeRemaining()<5&&performance.now()-job.queuedAt<600){scheduleRender();return;}
    jobs.delete(key);
    let src=cachedImage(key);
    if(!src){src=renderMachineThumbnail(job.design,job.courseVersion);if(src)remember(key,src);}
    for(const listener of job.listeners)listener(src);
    // A visible class roster can contain 100 unique machines. Yield between
    // thumbnails so those renders do not block a race, input, or a phase timer.
    scheduleRender();
  };
  if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(run,{timeout:600});
  else window.setTimeout(()=>run(),16);
}

function requestImage(key:string,design:Design,courseVersion:string,listener:(src:string|undefined)=>void){
  const found=cachedImage(key);if(found){listener(found);return()=>{};}
  let job=jobs.get(key);
  if(!job){job={design,courseVersion,queuedAt:performance.now(),listeners:new Set()};jobs.set(key,job);}
  job.listeners.add(listener);scheduleRender();
  return()=>{const queued=jobs.get(key);queued?.listeners.delete(listener);if(queued&&!queued.listeners.size)jobs.delete(key);};
}

function observeVisible(element:Element,callback:()=>void){
  if(typeof IntersectionObserver==='undefined'){callback();return()=>{};}
  if(!observer)observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      const ready=waitingElements.get(entry.target);waitingElements.delete(entry.target);observer?.unobserve(entry.target);ready?.();
    }
    if(!waitingElements.size){observer?.disconnect();observer=null;}
  },{rootMargin:'180px 0px',threshold:.01});
  waitingElements.set(element,callback);observer.observe(element);
  return()=>{waitingElements.delete(element);observer?.unobserve(element);if(!waitingElements.size){observer?.disconnect();observer=null;}};
}

/** A saved thumbnail is preferred; missing ones are rendered from the actual
 * design only when their roster row approaches the visible viewport. */
export default function MachineThumbnail({design,courseVersion=COURSE_VERSION,src,alt,className}:MachineThumbnailProps){
  const host=useRef<HTMLDivElement>(null),latest=useRef({design,courseVersion});latest.current={design,courseVersion};
  const key=useMemo(()=>geometryKey(design,courseVersion),[design,courseVersion]);
  const[sourceFailed,setSourceFailed]=useState(false);
  const[rendered,setRendered]=useState<{key:string;src?:string;failed?:boolean}>(()=>({key,src:cachedImage(key)}));
  const provided=src&&!sourceFailed?src:undefined;
  const generated=rendered.key===key?rendered.src:cache.get(key)?.src;
  const image=provided||generated,label=alt||`${design.name} — machine design`;

  useEffect(()=>setSourceFailed(false),[src]);
  useEffect(()=>{
    if(provided||!host.current)return;
    let cancelled=false,unsubscribe=()=>{};
    const cached=cachedImage(key);
    if(cached){setRendered({key,src:cached});return;}
    const unobserve=observeVisible(host.current,()=>{
      if(cancelled)return;
      const current=latest.current;
      unsubscribe=requestImage(key,current.design,current.courseVersion,result=>{
        if(!cancelled)setRendered({key,src:result,failed:!result});
      });
    });
    return()=>{cancelled=true;unobserve();unsubscribe();};
  },[key,provided]);

  return <div ref={host} className={className||'machine-thumbnail'} data-thumbnail-source={provided?'shared':image?'local':'pending'} style={{display:'block',aspectRatio:'16 / 9',minWidth:0,overflow:'hidden',background:'#1a242b'}}>
    {image?<img src={image} alt={label} width={320} height={180} loading="lazy" decoding="async" style={{display:'block',width:'100%',height:'100%',objectFit:'cover'}} onError={()=>{if(provided)setSourceFailed(true);else setRendered({key,failed:true});}}/>:
      <div role="img" aria-label={`${label}. ${rendered.key===key&&rendered.failed?'Preview unavailable.':'Preview loading.'}`} style={{width:'100%',height:'100%',display:'grid',placeItems:'center',color:'#71868a'}}>
        <svg viewBox="0 0 320 180" width="320" height="180" aria-hidden="true" style={{display:'block',width:'100%',height:'100%'}}>
          <path d="M128 76l32-18 32 18v34l-32 18-32-18zM128 76l32 18 32-18M160 94v34" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/>
          <path d="M116 140h88" stroke="#c8f75a" strokeWidth="3" strokeLinecap="round" opacity=".42"/>
        </svg>
      </div>}
  </div>;
}
