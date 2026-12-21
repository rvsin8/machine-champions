import {
 COURSE_VERSION, LEGACY_COURSE_VERSION, cloneDesign, costOf, validateDesign,
 type Design, type Entry, type Phase, type RoomSettings, type RunResult, type Tournament,
} from '../../lib/game/model';
import { getFirstPlaceTie, resolveSeededTie } from '../../lib/game/tournament';

export const MAX_TOURNAMENT_BACKUP_BYTES=32_000_000;
export const TOURNAMENT_BACKUP_FORMAT='machine-champions-tournament';
export const PENDING_RESULTS_BACKUP_FORMAT='machine-champions-pending-results';
export type TournamentBackupEnvelope={format:typeof TOURNAMENT_BACKUP_FORMAT;version:1;exportedAt:string;tournament:Tournament};
type RecordValue=Record<string,unknown>;
const PHASES:Phase[]=['lobby','building','locked','finals','sudden-prep','sudden-finals','finished'];
const INCOMPLETE_DESIGN=/^(Add exactly one chassis|Add at least two wheels|Add a drive motor|Wheels must face forward|Two identical parts occupy|Wheels overlap|A wheel is buried|Solid parts overlap|The starting cargo overlaps|Keep the whole machine inside|\d+ parts? (?:is|are) disconnected)/;

function fail(message:string):never{throw new Error(`Tournament backup: ${message}`);}
function record(value:unknown,label:string):RecordValue{
 if(!value||typeof value!=='object'||Array.isArray(value))fail(`${label} must be an object.`);
 return value as RecordValue;
}
function text(value:unknown,label:string,max:number,empty=false):string{
 if(typeof value!=='string'||value.length>max||(!empty&&!value.trim())||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))fail(`${label} is invalid.`);
 return value;
}
function id(value:unknown,label:string):string{
 const result=text(value,label,80);
 if(['__proto__','prototype','constructor'].includes(result)||/[\r\n\t]/.test(result))fail(`${label} is invalid.`);
 return result;
}
function numeric(value:unknown,label:string,min:number,max:number,integer=false):number{
 if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max||(integer&&!Number.isInteger(value)))fail(`${label} is outside its allowed range.`);
 return value;
}
function sameIds(a:string[],b:string[]):boolean{const sortedA=[...a].sort(),sortedB=[...b].sort();return sortedA.length===sortedB.length&&sortedA.every((item,index)=>item===sortedB[index]);}
function listOfIds(value:unknown,label:string,max=100):string[]{
 if(!Array.isArray(value)||value.length>max)fail(`${label} must contain at most ${max} IDs.`);
 const result=value.map((item,index)=>id(item,`${label} item ${index+1}`));
 if(new Set(result).size!==result.length)fail(`${label} contains duplicate IDs.`);
 return result;
}
function settings(value:unknown):RoomSettings{
 const raw=record(value,'Settings');
 const minutes=numeric(raw.minutes,'Build time',1,120,true),budget=numeric(raw.budget,'Build budget',70,250,true),runSeconds=numeric(raw.runSeconds,'Attempt time limit',15,180,true);
 if(typeof raw.teams!=='boolean'||(raw.graphics!=='low'&&raw.graphics!=='high'))fail('Team or graphics settings are invalid.');
 return{minutes,budget,runSeconds,teams:raw.teams,graphics:raw.graphics};
}

/** Permit unfinished construction only in a draft; malformed data never qualifies. */
function machine(value:unknown,budget:number,courseVersion:string,complete:boolean,label:string):Design{
 const validation=validateDesign(value,budget,courseVersion);
 const blocking=complete?validation.errors:validation.errors.filter(error=>!INCOMPLETE_DESIGN.test(error));
 if(blocking.length)fail(`${label}: ${blocking.join(' ')}`);
 const design=cloneDesign(value as Design);
 // Legacy physics accepted unfinished geometry, but corrupted identifiers/colors
 // are not a recoverable design format and must not enter the restored editor.
 for(const part of design.parts){
  if(!part.id.trim())fail(`${label}: every part needs a non-empty ID.`);
  if(part.color!==undefined&&(typeof part.color!=='string'||!/^#[0-9a-f]{6}$/i.test(part.color)))fail(`${label}: a part color is malformed.`);
 }
 return{version:1,name:design.name,power:design.power,color:design.color,parts:design.parts.map(part=>({id:part.id,kind:part.kind,position:[...part.position],rotation:part.rotation,...(part.color!==undefined?{color:part.color}:{})}))};
}
function resultSummary(value:unknown,design:Design,room:Pick<Tournament,'courseVersion'|'settings'>,allIds:Set<string>,label:string):RunResult{
 const raw=record(value,label),resultId=id(raw.id,`${label} ID`);
 if(allIds.has(resultId))fail('An official run ID is repeated across the tournament.');
 allIds.add(resultId);
 if(raw.courseVersion!==room.courseVersion||!['standard','hard'].includes(raw.difficulty as string))fail(`${label} belongs to a different course or round.`);
 if(typeof raw.success!=='boolean')fail(`${label} success flag is invalid.`);
 const time=numeric(raw.time,`${label} time`,0,room.settings.runSeconds+.05);
 const progress=numeric(raw.progress,`${label} progress`,0,1),distance=numeric(raw.distance,`${label} distance`,0,54);
 const checkpoints=numeric(raw.checkpoints,`${label} checkpoints`,0,4,true),cost=numeric(raw.cost,`${label} cost`,0,room.settings.budget,true);
 if(cost!==costOf(design))fail(`${label} cost does not match the preserved locked design.`);
 if(raw.success&&(progress!==1||distance!==54||checkpoints!==4||time<1))fail(`${label} is missing the complete delivery condition.`);
 if(room.courseVersion===COURSE_VERSION){
  if(Math.abs(distance*1000-Math.round(distance*1000))>1e-7||Math.abs(progress-distance/54)>1e-10||Math.abs(time*1000-Math.round(time*1000))>1e-7)fail(`${label} does not use the published millimeter/millisecond scoring precision.`);
 }else if(Math.abs(progress*54-distance)>.000501)fail(`${label} cargo progress and distance disagree.`);
 const reason=text(raw.reason,`${label} reason`,300,true);
 if(!Array.isArray(raw.events)||raw.events.length>40)fail(`${label} observations are invalid.`);
 const events=raw.events.map((event,index)=>text(event,`${label} observation ${index+1}`,200,true));
 // Replays are local cache data. Exports and restored official records preserve
 // all score fields, without accepting arbitrary frame payloads or auth fields.
 return{id:resultId,success:raw.success,time,progress,distance,checkpoints,cost,reason,events,courseVersion:room.courseVersion!,difficulty:raw.difficulty as RunResult['difficulty']};
}
function backupObject(input:unknown):RecordValue{
 let value:unknown=input;
 if(typeof input==='string'){
  if(input.length>MAX_TOURNAMENT_BACKUP_BYTES||new TextEncoder().encode(input).byteLength>MAX_TOURNAMENT_BACKUP_BYTES)fail('Choose a tournament JSON file smaller than 32 MB.');
  try{value=JSON.parse(input);}catch{fail('This file is not valid JSON.');}
 }
 return record(value,'File');
}

/** Validate an exported tournament without changing its phase, timer, or scores. */
export function parseTournamentBackup(input:string|unknown):Tournament{
 let raw=backupObject(input);
 if(raw.format!==undefined){
  if(raw.format!==TOURNAMENT_BACKUP_FORMAT||raw.version!==1)fail('This is not a supported tournament backup format.');
  if(raw.exportedAt!==undefined){const at=text(raw.exportedAt,'Export date',80);if(!Number.isFinite(Date.parse(at)))fail('The export date is invalid.');}
  raw=record(raw.tournament,'Tournament');
 }
 const courseVersion=raw.courseVersion===undefined?LEGACY_COURSE_VERSION:raw.courseVersion;
 if(courseVersion!==COURSE_VERSION&&courseVersion!==LEGACY_COURSE_VERSION)fail('This course version is not supported.');
 const roomId=id(raw.id,'Tournament ID'),code=text(raw.code,'Tournament code',32);
 if(!/^(?:[A-Z2-9]{6}|LOCAL-\d{4})$/.test(code))fail('The tournament code is invalid.');
 if(!PHASES.includes(raw.phase as Phase))fail('The tournament phase is invalid.');
 const phase=raw.phase as Phase,roomSettings=settings(raw.settings),createdAt=numeric(raw.createdAt,'Creation time',0,8.64e15,true);
 const deadline=raw.deadline===null?null:numeric(raw.deadline,'Phase deadline',1,8.64e15,true);
 const buildStartsAt=raw.buildStartsAt===undefined?undefined:numeric(raw.buildStartsAt,'Synchronized build start',1,8.64e15,true);
 const correctionRound=raw.correctionRound===undefined?undefined:numeric(raw.correctionRound,'Correction round',1,1,true);
 const correctionMinutes=raw.correctionMinutes===undefined?undefined:numeric(raw.correctionMinutes,'Correction minutes',1,10,true);
 if((correctionRound!==undefined||correctionMinutes!==undefined)&&(courseVersion!==COURSE_VERSION||phase==='lobby'||correctionRound!==1))fail('Correction metadata must describe the single course-2 correction round.');
 if(['building','sudden-prep'].includes(phase)?deadline===null:deadline!==null)fail('The phase and its saved deadline disagree.');
 if(phase==='building'&&buildStartsAt!==undefined&&buildStartsAt>=deadline!)fail('The synchronized build start must precede its saved deadline.');
 if(!Array.isArray(raw.entries)||raw.entries.length>100)fail('A tournament must have at most 100 entries.');
 const tieIds=listOfIds(raw.tieIds,'Finalist IDs');
 const championId=raw.championId===null?null:id(raw.championId,'Champion ID');
 if(phase!=='finished'&&championId!==null)fail('An unfinished tournament cannot already declare a champion.');
 if(phase==='finished'&&championId===null)fail('A finished tournament needs one champion.');
 const drawSeed=raw.drawSeed===undefined?undefined:text(raw.drawSeed,'Frozen draw seed',100);
 const drawOrder=raw.drawOrder===undefined?undefined:listOfIds(raw.drawOrder,'Draw order');
 const tieBreak=raw.tieBreak===undefined?undefined:text(raw.tieBreak,'Tie explanation',20000,true);
 const entryIds=new Set<string>(),nicknames=new Set<string>(),runIds=new Set<string>();
 const entries:Entry[]=raw.entries.map((value,index)=>{
  const source=record(value,`Entry ${index+1}`),entryId=id(source.id,`Entry ${index+1} ID`),nickname=text(source.nickname,`Entry ${index+1} nickname`,32);
  if(/[\r\n\t]/.test(nickname))fail(`Entry ${index+1} nickname is invalid.`);
  if(entryIds.has(entryId))fail('Two entries have the same ID.');entryIds.add(entryId);
  if(nicknames.has(nickname.toLowerCase()))fail('Two entries have the same nickname.');nicknames.add(nickname.toLowerCase());
  if(typeof source.ready!=='boolean')fail(`${nickname}: ready status must be true or false.`);
  const lockedAt=source.lockedAt===undefined?undefined:numeric(source.lockedAt,`${nickname} lock time`,1,8.64e15,true);
  const revising=phase==='sudden-prep'&&tieIds.includes(entryId);
  const originalDesign=source.originalDesign===undefined?undefined:machine(source.originalDesign,roomSettings.budget,courseVersion,true,`${nickname}'s original machine`);
  const design=machine(source.design,roomSettings.budget,courseVersion,source.ready||!!lockedAt&&!revising,`${nickname}'s machine`);
  if(!Array.isArray(source.results)||source.results.length>(courseVersion===LEGACY_COURSE_VERSION?6:4))fail(`${nickname}: too many official attempts.`);
  const results=source.results.map((result,index)=>{
   const r=record(result,`${nickname} run ${index+1}`);
   return resultSummary(r,r.difficulty==='standard'?(originalDesign??design):design,{courseVersion,settings:roomSettings},runIds,`${nickname} run ${index+1}`);
  });
  const standardCount=results.filter(result=>result.difficulty==='standard').length,hardCount=results.length-standardCount;
  if(standardCount>3||hardCount>(courseVersion===LEGACY_COURSE_VERSION?3:1))fail(`${nickname}: too many attempts for an official round.`);
  if(results.length&&!lockedAt)fail(`${nickname}: official results require a locked machine.`);
  if(lockedAt&&!revising&&!source.ready)fail(`${nickname}: a locked machine must be ready.`);
  if(originalDesign&&!tieIds.includes(entryId))fail(`${nickname}: an original machine snapshot belongs only to a sudden-death finalist.`);
  if(!Array.isArray(source.reflections)||source.reflections.length>3)fail(`${nickname}: reflection responses are invalid.`);
  const reflections=source.reflections.map((response,index)=>text(response,`${nickname} reflection ${index+1}`,1500,true));
  let thumbnail:string|undefined;
  if(source.thumbnail!==undefined&&source.thumbnail!==null&&source.thumbnail!==''){
   thumbnail=text(source.thumbnail,`${nickname} machine thumbnail`,140000);
   if(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(thumbnail))fail(`${nickname}: use a PNG, JPEG, or WebP machine thumbnail.`);
  }
  return{id:entryId,nickname,design,ready:source.ready,results,reflections,...(lockedAt!==undefined?{lockedAt}:{}),...(originalDesign?{originalDesign}:{}),...(thumbnail?{thumbnail}:{})};
 });
 if(tieIds.some(id=>!entryIds.has(id))||(championId!==null&&!entryIds.has(championId)))fail('A finalist or champion ID is absent from the roster.');
 if(drawOrder?.some(id=>!tieIds.includes(id)))fail('The draw contains someone who was not a tied finalist.');
 const room:Tournament={courseVersion,id:roomId,code,phase,settings:roomSettings,deadline,entries,championId,tieIds,createdAt,...(buildStartsAt!==undefined?{buildStartsAt}:{}),...(correctionRound!==undefined?{correctionRound}:{}),...(correctionMinutes!==undefined?{correctionMinutes}:{}),...(drawSeed!==undefined?{drawSeed}:{}),...(drawOrder!==undefined?{drawOrder}:{}),...(tieBreak!==undefined?{tieBreak}:{})};
 validateRoundState(room);
 return room;
}

function validateRoundState(room:Tournament):void{
 const {phase,entries,tieIds,drawSeed,drawOrder}=room;
 const qualified=entries.filter(entry=>entry.lockedAt),hardEntries=entries.filter(entry=>entry.results.some(result=>result.difficulty==='hard'));
 const standardCount=(entry:Entry)=>entry.results.filter(result=>result.difficulty==='standard').length;
 const hardCount=(entry:Entry)=>entry.results.filter(result=>result.difficulty==='hard').length;
 const sudden=['sudden-prep','sudden-finals'].includes(phase)||(phase==='finished'&&(tieIds.length>0||hardEntries.length>0));
 if(['lobby','building'].includes(phase)&&(qualified.length||entries.some(entry=>entry.results.length)||tieIds.length||drawSeed!==undefined||drawOrder!==undefined))fail('A build-phase backup cannot contain locked official rounds.');
 if(phase==='locked'&&(entries.some(entry=>entry.results.length)||tieIds.length||drawSeed!==undefined||drawOrder!==undefined))fail('A newly locked backup cannot contain completed official rounds.');
 if(phase==='finals'&&(hardEntries.length||entries.some(entry=>entry.originalDesign)||drawSeed!==undefined||drawOrder!==undefined))fail('Standard finals cannot contain sudden-death results or draw state.');
 if(!['sudden-prep','sudden-finals','finished'].includes(phase)&&entries.some(entry=>entry.originalDesign))fail('The phase does not match the original machine snapshots.');
 if(phase==='sudden-prep'&&hardEntries.length)fail('Sudden-death preparation cannot already contain hard-course attempts.');
 if(phase!=='finished'&&drawOrder!==undefined)fail('A draw order can only be recorded after the final decision.');
 if(hardEntries.some(entry=>!tieIds.includes(entry.id)))fail('A non-finalist has a hard-course score.');
 if(sudden||phase==='finished'||tieIds.length){
  if(!qualified.length||qualified.some(entry=>standardCount(entry)!==3))fail('Every qualified machine must have three standard attempts before advancing or finishing.');
 }
 const standardTies=getFirstPlaceTie(qualified);
 if(tieIds.length&&(tieIds.length<2||!sameIds(tieIds,standardTies)))fail('The finalist roster does not match the official standard-round tie.');
 if(sudden){
  if(tieIds.length<2||!drawSeed)fail('Sudden death needs tied finalists and its preannounced frozen draw seed.');
  if(entries.some(entry=>tieIds.includes(entry.id)&&(!entry.originalDesign||!entry.lockedAt)))fail('Each finalist needs the original standard machine and its locked entry.');
 }
 if(phase==='finished'){
  let expected:string|null=null;
  if(sudden){
   const finalists=entries.filter(entry=>tieIds.includes(entry.id));
   if(finalists.some(entry=>room.courseVersion===LEGACY_COURSE_VERSION?hardCount(entry)<1:hardCount(entry)!==1))fail('Every finalist needs its official hard-course attempt before the champion is declared.');
   const tied=getFirstPlaceTie(finalists,'hard');
   if(tied.length===1){expected=tied[0];if(drawOrder!==undefined)fail('A performance winner must not also have a random draw order.');}
   else{
    const draw=resolveSeededTie(tied,drawSeed!);expected=draw.championId;
    if(!drawOrder||draw.order.length!==drawOrder.length||draw.order.some((entryId,index)=>entryId!==drawOrder[index]))fail('The final draw order does not match the frozen seed and exact tied finalists.');
   }
  }else{
   if(standardTies.length!==1)fail('An exact standard-round tie must go through sudden death before choosing one champion.');
   if(drawSeed!==undefined||drawOrder!==undefined)fail('A standard-round champion does not need sudden-death draw state.');
   expected=standardTies[0];
  }
  if(room.championId!==expected)fail('The declared champion does not match the published performance and tie rules.');
 }
}

/** Export the same validated recovery format. No credentials or replay cache are included. */
export function createTournamentBackup(room:Tournament):TournamentBackupEnvelope{
 return{format:TOURNAMENT_BACKUP_FORMAT,version:1,exportedAt:new Date().toISOString(),tournament:parseTournamentBackup(room)};
}

/** Apply an offline outbox backup to a detached teacher-hosted recovery copy.
 * The caller chooses local mode; this function never writes to a shared room.
 */
export function mergePendingResultsBackup(input:unknown,source:Tournament):{tournament:Tournament;imported:number;duplicates:number}{
 const raw=backupObject(input);
 if(raw.format!==PENDING_RESULTS_BACKUP_FORMAT||(raw.version!==undefined&&raw.version!==1))fail('This is not a supported pending-results backup format.');
 const tournament=parseTournamentBackup(source);
 if(raw.roomId!==undefined&&id(raw.roomId,'Source room ID')!==tournament.id)fail('These pending results belong to a different source room.');
 if(raw.code!==undefined&&text(raw.code,'Source room code',32)!==tournament.code)fail('These pending results belong to a different source room code.');
 if(!Array.isArray(raw.runs)||raw.runs.length<1||raw.runs.length>400)fail('A pending-results backup needs 1–400 saved attempts.');
 const known=new Map(tournament.entries.flatMap(entry=>entry.results.map(result=>[result.id,{entryId:entry.id,result}] as const)));
 let imported=0,duplicates=0;
 for(const [index,value] of raw.runs.entries()){
  const item=record(value,`Pending attempt ${index+1}`);
  if(item.code!==tournament.code||(item.roomId!==undefined&&item.roomId!==tournament.id))fail(`Pending attempt ${index+1} belongs to another source room.`);
  const entryId=id(item.entryId,`Pending attempt ${index+1} entry ID`),entry=tournament.entries.find(candidate=>candidate.id===entryId);
  if(!entry||!entry.lockedAt)fail(`Pending attempt ${index+1} does not identify a locked entry in this tournament.`);
  numeric(item.createdAt,`Pending attempt ${index+1} saved time`,0,8.64e15,true);
  const candidate=record(item.result,`Pending attempt ${index+1} result`);
  const expectedDesign=candidate.difficulty==='standard'?(entry.originalDesign??entry.design):entry.design;
  const savedDesign=machine(item.design,tournament.settings.budget,tournament.courseVersion!,true,`Pending attempt ${index+1} frozen machine`);
  if(JSON.stringify(savedDesign)!==JSON.stringify(expectedDesign))fail(`Pending attempt ${index+1} does not match the preserved frozen machine.`);
  const result=resultSummary(candidate,expectedDesign,tournament,new Set(),`Pending attempt ${index+1}`);
  const existing=known.get(result.id);
  if(existing){
   if(existing.entryId!==entryId||JSON.stringify(existing.result)!==JSON.stringify(result))fail('A pending run ID conflicts with a different saved official attempt.');
   duplicates++;continue;
  }
  if(tournament.phase==='locked'&&result.difficulty==='standard')tournament.phase='finals';
  const difficulty=tournament.phase==='finals'?'standard':tournament.phase==='sudden-finals'?'hard':null;
  if(result.difficulty!==difficulty)fail('Import a tournament backup from the matching locked official round before restoring new attempts.');
  if(difficulty==='hard'&&!tournament.tieIds.includes(entryId))fail('Only tied finalists may recover hard-course attempts.');
  const limit=difficulty==='standard'||tournament.courseVersion===LEGACY_COURSE_VERSION?3:1;
  if(entry.results.filter(saved=>saved.difficulty===difficulty).length>=limit)fail('These pending results would exceed the published official attempt limit.');
  entry.results.push(result);known.set(result.id,{entryId,result});imported++;
 }
 // Recheck the complete result so a mixed file cannot leave a partially applied
 // or contradictory phase, finalist list, or already-finished champion behind.
 return{tournament:parseTournamentBackup(tournament),imported,duplicates};
}
