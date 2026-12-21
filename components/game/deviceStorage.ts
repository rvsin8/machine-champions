import { PARTS, COURSE_VERSION, LEGACY_COURSE_VERSION, type Design, type Entry, type RunResult, type RoomSettings, type Tournament } from '@/lib/game/model';

export type SavedSession={mode:'local'|'shared';role:'teacher'|'student';code:string;token?:string;playerId?:string};
export type OfficialOutboxItem={code:string;roomId?:string;entryId:string;result:RunResult;design:Design;createdAt:number};
export type ArchivedEntry=Entry&{archivedAt:number};
export const DEVICE_STORE='machine-champions-v1';
export function deviceStateKey(offline:boolean,session:SavedSession|null){
  const scope=offline?`${DEVICE_STORE}-offline`:DEVICE_STORE;
  return session?`${scope}:${session.mode==='local'?'local-room':'room'}:${session.code}:${session.role}:${session.playerId||'host'}`:`${scope}:practice`;
}
export function findSavedState(offline:boolean,joiningCode?:string):string|null{
  const scope=offline?`${DEVICE_STORE}-offline`:DEVICE_STORE;
  let active:string|null=null;try{active=sessionStorage.getItem(`${scope}:active`);}catch{}
  const recent=localStorage.getItem(`${scope}:recent`),key=active||recent;
  const raw=key?.startsWith(`${scope}:`)?localStorage.getItem(key):null;
  if(joiningCode){
    try{const saved=raw?JSON.parse(raw):null;if(saved?.session?.mode==='shared'&&saved.session.role==='student'&&saved.session.code===joiningCode)return raw;}catch{}
    const prefix=`${scope}:room:${joiningCode}:student:`;
    for(let i=localStorage.length-1;i>=0;i--){
      const candidateKey=localStorage.key(i);
      if(!candidateKey?.startsWith(prefix))continue;
      const candidate=localStorage.getItem(candidateKey);
      try{const saved=candidate?JSON.parse(candidate):null;if(saved?.session?.mode==='shared'&&saved.session.role==='student'&&saved.session.code===joiningCode&&typeof saved.session.token==='string')return candidate;}catch{}
    }
    return localStorage.getItem(`${scope}:practice`);
  }
  return raw||localStorage.getItem(scope);
}
export function writeSavedState(value:{session:SavedSession|null;draftNeedsSync?:boolean;[key:string]:unknown},offline:boolean){
  const scope=offline?`${DEVICE_STORE}-offline`:DEVICE_STORE,key=deviceStateKey(offline,value.session);
  localStorage.setItem(key,JSON.stringify(value));
  localStorage.setItem(`${scope}:recent`,key);
  try{sessionStorage.setItem(`${scope}:active`,key);}catch{}
}

/** Invalid construction can still be a legitimate draft; malformed data cannot. */
export function isDesignDraft(value:unknown):value is Design {
  if(!value||typeof value!=='object')return false;
  const d=value as Design;
  if(d.version!==1||typeof d.name!=='string'||d.name.length>48||typeof d.color!=='string'||!/^#[0-9a-f]{6}$/i.test(d.color)||!Number.isFinite(d.power)||d.power<.2||d.power>1||!Array.isArray(d.parts)||d.parts.length>48)return false;
  const ids=new Set<string>();
  for(const part of d.parts){
    if(!part||typeof part.kind!=='string'||!Object.hasOwn(PARTS,part.kind)||typeof part.id!=='string'||!part.id||part.id.length>80||ids.has(part.id)||!Array.isArray(part.position)||part.position.length!==3||!part.position.every(Number.isFinite)||![0,90,180,270].includes(part.rotation))return false;
    if(Math.abs(part.position[0])>4||part.position[1]<-1.5||part.position[1]>3.5||Math.abs(part.position[2])>3||(part.color!==undefined&&(typeof part.color!=='string'||!/^#[0-9a-f]{6}$/i.test(part.color))))return false;
    ids.add(part.id);
  }
  return true;
}
export function isRunSummary(value:unknown):value is RunResult {
  if(!value||typeof value!=='object')return false;
  const r=value as RunResult;
  return typeof r.id==='string'&&r.id.length>0&&r.id.length<=100&&typeof r.success==='boolean'&&Number.isFinite(r.time)&&r.time>=0&&r.time<=600&&Number.isFinite(r.progress)&&r.progress>=0&&r.progress<=1&&Number.isFinite(r.distance)&&r.distance>=0&&r.distance<=1000&&Number.isInteger(r.checkpoints)&&r.checkpoints>=0&&r.checkpoints<=4&&Number.isFinite(r.cost)&&r.cost>=0&&r.cost<=250&&typeof r.reason==='string'&&r.reason.length<=1000&&Array.isArray(r.events)&&r.events.length<=80&&r.events.every(e=>typeof e==='string'&&e.length<=1000)&&[COURSE_VERSION,LEGACY_COURSE_VERSION].includes(r.courseVersion as typeof COURSE_VERSION)&&['standard','hard'].includes(r.difficulty);
}
/** Copy only the score contract. Replays and unknown/authentication fields stay out of device records. */
export function cleanSummary(r:RunResult):RunResult{return{id:r.id,success:r.success,time:r.time,progress:r.progress,distance:r.distance,checkpoints:r.checkpoints,cost:r.cost,reason:r.reason,events:[...r.events],courseVersion:r.courseVersion,difficulty:r.difficulty};}
function cleanDraft(d:Design):Design{return{version:1,name:d.name,color:d.color,power:d.power,parts:d.parts.map(p=>({id:p.id,kind:p.kind,position:[...p.position],rotation:p.rotation,...(p.color!==undefined?{color:p.color}:{})}))};}
const words=(value:unknown,max=1500)=>typeof value==='string'?value.slice(0,max):'';
const responses=(value:unknown)=>[0,1,2].map(i=>words(Array.isArray(value)?value[i]:''));
function readLocalArchives(value:unknown,session:SavedSession|null,room:Tournament|null):ArchivedEntry[]{
  if(session?.mode!=='local'||session.role!=='teacher'||!room||!Array.isArray(value)||value.length>100)return[];
  const ids=new Set(room.entries.map(e=>e.id));
  const archives:ArchivedEntry[]=[];
  for(const e of value){
    if(!e||typeof e.id!=='string'||!e.id||e.id.length>80||ids.has(e.id)||typeof e.nickname!=='string'||!e.nickname||e.nickname.length>30||typeof e.ready!=='boolean'||!isDesignDraft(e.design)||(e.originalDesign!==undefined&&!isDesignDraft(e.originalDesign))||!Array.isArray(e.results)||e.results.length>8||!e.results.every(isRunSummary)||!Array.isArray(e.reflections)||e.reflections.length>3||!e.reflections.every((r:unknown)=>typeof r==='string'&&r.length<=1500)||!Number.isFinite(e.archivedAt)||e.archivedAt<0||(e.lockedAt!==undefined&&(!Number.isFinite(e.lockedAt)||e.lockedAt<0)))return[];
    ids.add(e.id);
    archives.push({id:e.id,nickname:e.nickname,design:cleanDraft(e.design),ready:e.ready,results:e.results.map(cleanSummary),reflections:responses(e.reflections),archivedAt:e.archivedAt,...(e.originalDesign?{originalDesign:cleanDraft(e.originalDesign)}:{}),...(e.lockedAt!==undefined?{lockedAt:e.lockedAt}:{})});
  }
  return archives;
}
export function safeSettings(value:unknown):RoomSettings {
  const s=(value&&typeof value==='object'?value:{}) as Partial<RoomSettings>;
  const bounded=(v:unknown,fallback:number,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,Math.round(v))):fallback;
  return{minutes:bounded(s.minutes,20,1,120),budget:bounded(s.budget,100,70,250),runSeconds:bounded(s.runSeconds,90,15,180),teams:s.teams===true,graphics:s.graphics==='low'?'low':'high'};
}
export function readSavedState(raw:string|null,offline:boolean){
  if(!raw)return null;
  const value=JSON.parse(raw);
  if(!value||typeof value!=='object')return null;
  let session:SavedSession|null=null,room:Tournament|null=null;
  const candidate=value.session;
  if(candidate&&['local','shared'].includes(candidate.mode)&&['teacher','student'].includes(candidate.role)&&typeof candidate.code==='string'&&candidate.code.length<=20&&!(offline&&candidate.mode==='shared')&&(candidate.mode==='local'||typeof candidate.token==='string'&&candidate.token.length<=160))session={mode:candidate.mode,role:candidate.role,code:candidate.code,...(candidate.mode==='shared'&&candidate.token?{token:candidate.token}:{}),...(typeof candidate.playerId==='string'?{playerId:candidate.playerId}:{})};
  const r=value.room;
  if(session&&r&&r.code===session.code&&['lobby','building','locked','finals','sudden-prep','sudden-finals','finished'].includes(r.phase)&&Array.isArray(r.entries)&&r.entries.length<=100&&Array.isArray(r.tieIds)&&r.tieIds.every((id:unknown)=>typeof id==='string')&&r.entries.every((e:any)=>e&&typeof e.id==='string'&&typeof e.nickname==='string'&&isDesignDraft(e.design)&&(!e.originalDesign||isDesignDraft(e.originalDesign))&&Array.isArray(e.results)&&e.results.length<=8&&e.results.every(isRunSummary))){
    room={...r,courseVersion:r.courseVersion||LEGACY_COURSE_VERSION,settings:safeSettings(r.settings),deadline:Number.isFinite(r.deadline)?r.deadline:null,entries:r.entries.map((e:any)=>({...e,nickname:words(e.nickname,30),reflections:responses(e.reflections),results:e.results.map(cleanSummary),thumbnail:undefined}))};
  }
  if(session?.mode==='local'&&!room)session=null;
  const practice:Array<RunResult>=Array.isArray(value.practice)?value.practice.filter(isRunSummary).slice(-20).map(cleanSummary):[];
  const notes:Record<string,string>={};for(const result of practice)if(typeof value.notes?.[result.id]==='string')notes[result.id]=value.notes[result.id].slice(0,1000);
  const savedEntryId=(id:unknown)=>typeof id==='string'&&room?.entries.some(e=>e.id===id)?id:null;
  const editingEntryId=session?.role==='teacher'?savedEntryId(value.editingEntryId):null;
  const sharedDraftTarget=session?.mode==='shared'&&(session.role==='teacher'?!!editingEntryId:typeof session.playerId==='string'&&!!session.playerId&&session.playerId.length<=80);
  const draftNeedsSync=!!sharedDraftTarget&&isDesignDraft(value.design)&&value.draftNeedsSync===true;
  const recoveryDraft=value.recoveryDraft&&isDesignDraft(value.recoveryDraft.design)&&typeof value.recoveryDraft.entryId==='string'&&Number.isFinite(value.recoveryDraft.savedAt)?{design:value.recoveryDraft.design,entryId:value.recoveryDraft.entryId,savedAt:value.recoveryDraft.savedAt}:null;
  return{design:isDesignDraft(value.design)?value.design:undefined,nickname:words(value.nickname,30)||'Builder 01',settings:safeSettings(value.settings),session,room,reflections:responses(value.reflections),practice,notes,prediction:words(value.prediction),officialSpeed:[1,2,4,8,16].includes(value.officialSpeed)?value.officialSpeed:8,editingEntryId,reflectionEntryId:session?.role==='teacher'?savedEntryId(value.reflectionEntryId):null,recoveryDraft,draftNeedsSync,localArchivedEntries:readLocalArchives(value.localArchivedEntries,session,room)};
}
export function readOfficialOutbox(raw:string|null):OfficialOutboxItem[]{
  if(!raw)return[];
  try{const parsed=JSON.parse(raw);return Array.isArray(parsed)?parsed.map(cleanOutboxItem).filter((item):item is OfficialOutboxItem=>item!==null):[];}catch{return[];}
}

function cleanOutboxItem(value:unknown):OfficialOutboxItem|null{
  if(!value||typeof value!=='object')return null;
  const item=value as OfficialOutboxItem;
  if(typeof item.code!=='string'||!item.code||item.code.length>20||typeof item.entryId!=='string'||!item.entryId||item.entryId.length>80||!isDesignDraft(item.design)||!isRunSummary(item.result)||!Number.isFinite(item.createdAt)||item.createdAt<0||(item.roomId!==undefined&&(typeof item.roomId!=='string'||!item.roomId||item.roomId.length>80)))return null;
  return{code:item.code,...(item.roomId?{roomId:item.roomId}:{}),entryId:item.entryId,result:cleanSummary(item.result),design:cleanDraft(item.design),createdAt:item.createdAt};
}

export type JournalStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'|'key'|'length'>;
export type JournalWrite={ok:boolean;durable:boolean;acknowledged?:boolean;conflict?:boolean;error?:string};
export type OfficialJournal={items:OfficialOutboxItem[];ok:boolean;durable:boolean;error?:string};
export const LEGACY_OFFICIAL_OUTBOX_KEY=`${DEVICE_STORE}-official-outbox`;
const JOURNAL_PREFIX=`${DEVICE_STORE}:official-journal:`;
const RUN_PREFIX=`${JOURNAL_PREFIX}run:`;
const ACK_PREFIX=`${JOURNAL_PREFIX}ack:`;
const identity=(code:string,resultId:string)=>`${encodeURIComponent(code)}:${encodeURIComponent(resultId)}`;
const journalError=(error:unknown)=>error instanceof Error?error.message:'Device storage is unavailable.';
function equivalentPending(a:OfficialOutboxItem,b:OfficialOutboxItem):boolean{
  // Old outboxes did not include roomId. A later copy may add that source guard.
  return a.code===b.code&&a.entryId===b.entryId&&(!a.roomId||!b.roomId||a.roomId===b.roomId)&&JSON.stringify(a.result)===JSON.stringify(b.result)&&JSON.stringify(a.design)===JSON.stringify(b.design);
}

/** One key per immutable attempt avoids a whole-array write losing another tab's result. */
export function storeOfficialResult(value:OfficialOutboxItem,storage?:JournalStorage):JournalWrite{
  const item=cleanOutboxItem(value);
  if(!item)return{ok:false,durable:false,error:'The official result could not be saved because its data is incomplete.'};
  try{
    const target=storage??localStorage,key=identity(item.code,item.result.id),runKey=RUN_PREFIX+key,ackKey=ACK_PREFIX+key;
    if(target.getItem(ackKey)==='1')return{ok:true,durable:true,acknowledged:true};
    const previousRaw=target.getItem(runKey);
    if(previousRaw){
      let previous:OfficialOutboxItem|null=null;
      try{previous=cleanOutboxItem(JSON.parse(previousRaw));}catch{}
      if(!previous||!equivalentPending(previous,item))return{ok:false,durable:false,conflict:true,error:'A different saved attempt already uses this result ID. Export the pending results before continuing.'};
      if(previous.roomId&&!item.roomId)item.roomId=previous.roomId;
      item.createdAt=Math.min(item.createdAt,previous.createdAt);
      if(JSON.stringify(previous)===JSON.stringify(item))return{ok:true,durable:true,...(target.getItem(ackKey)==='1'?{acknowledged:true}:{})};
    }
    target.setItem(runKey,JSON.stringify(item));
    // Another tab may have acknowledged the run between our first read and write.
    if(target.getItem(ackKey)==='1'){
      try{target.removeItem(runKey);}catch{}
      return{ok:true,durable:true,acknowledged:true};
    }
    return{ok:true,durable:true};
  }catch(error){return{ok:false,durable:false,error:journalError(error)};}
}

/** A durable tombstone precedes deletion, so old tabs/legacy migration cannot revive an ACKed run. */
export function removeOfficialResult(code:string,resultId:string,storage?:JournalStorage):JournalWrite{
  if(!code||!resultId||code.length>20||resultId.length>100)return{ok:false,durable:false,error:'The acknowledged result ID is incomplete.'};
  try{
    const target=storage??localStorage,key=identity(code,resultId),ackKey=ACK_PREFIX+key;
    if(target.getItem(ackKey)!=='1')target.setItem(ackKey,'1');
    // Once the ACK is durable, a failed cleanup is harmless: every reader checks it.
    try{target.removeItem(RUN_PREFIX+key);}catch{}
    return{ok:true,durable:true,acknowledged:true};
  }catch(error){return{ok:false,durable:false,error:journalError(error)};}
}

/** Merge the legacy array without deleting it: an older live tab may still append to that key. */
export function readOfficialJournal(storage?:JournalStorage):OfficialJournal{
  const items=new Map<string,OfficialOutboxItem>(),errors:string[]=[];
  let durable=true;
  try{
    const target=storage??localStorage;
    const legacyRaw=target.getItem(LEGACY_OFFICIAL_OUTBOX_KEY);
    if(legacyRaw){
      let legacy:unknown;
      try{legacy=JSON.parse(legacyRaw);}catch{errors.push('The old pending-results record could not be read.');durable=false;}
      if(legacy!==undefined){
        if(!Array.isArray(legacy)){errors.push('The old pending-results record is not a list.');durable=false;}
        else for(const value of legacy){
          const item=cleanOutboxItem(value);
          if(!item){errors.push('An old pending result contains incomplete data.');durable=false;continue;}
          const key=identity(item.code,item.result.id);
          if(target.getItem(ACK_PREFIX+key)==='1')continue;
          const saved=storeOfficialResult(item,target);
          if(!saved.ok){errors.push(saved.error||'A pending result could not be copied to the device journal.');durable=false;}
          if(!saved.acknowledged)items.set(key,item);
        }
      }
    }
    // Snapshot the key names before reading. Cleanup in another tab may remove a key;
    // new keys arrive through the next storage event/read without overwriting this set.
    const keys:string[]=[];
    for(let i=0;i<target.length;i++){const key=target.key(i);if(key?.startsWith(RUN_PREFIX))keys.push(key);}
    for(const fullKey of keys){
      const key=fullKey.slice(RUN_PREFIX.length);
      if(target.getItem(ACK_PREFIX+key)==='1'){items.delete(key);continue;}
      const raw=target.getItem(fullKey);if(!raw)continue;
      let item:OfficialOutboxItem|null=null;
      try{item=cleanOutboxItem(JSON.parse(raw));}catch{}
      if(!item||identity(item.code,item.result.id)!==key){errors.push('A saved pending result contains incomplete data.');durable=false;continue;}
      const older=items.get(key);
      if(older&&!equivalentPending(older,item)){errors.push('Two saved attempts conflict on one result ID.');durable=false;}
      // The individual durable record wins a conflict; never overwrite it with legacy data.
      items.set(key,item);
    }
    for(const key of items.keys())if(target.getItem(ACK_PREFIX+key)==='1')items.delete(key);
  }catch(error){errors.push(journalError(error));durable=false;}
  return{items:[...items.values()].sort((a,b)=>a.createdAt-b.createdAt||a.result.id.localeCompare(b.result.id)),ok:errors.length===0,durable,...(errors.length?{error:[...new Set(errors)].join(' ')}:{})};
}
