import { COURSE_VERSION, LEGACY_COURSE_VERSION, type RunResult } from '@/lib/game/model';

export type OfficialAttemptSlot={roomId:string;courseVersion:string;entryId:string;difficulty:RunResult['difficulty'];slot:number};
type DigestProvider=Pick<SubtleCrypto,'digest'>;

/** Stable metadata for one official slot. Concurrent teacher tabs and reloads
 * produce the same immutable ID without changing simulation time or physics.
 * Keep this tuple's version/encoding fixed for already-created tournaments.
 */
export async function officialAttemptId(value:OfficialAttemptSlot,digestProvider?:DigestProvider|null):Promise<string>{
  const {roomId,courseVersion,entryId,difficulty,slot}=value;
  if(typeof roomId!=='string'||!roomId.trim()||roomId.length>80||typeof entryId!=='string'||!entryId.trim()||entryId.length>80)throw new Error('An official attempt needs a saved tournament and locked entry ID.');
  if(courseVersion!==COURSE_VERSION&&courseVersion!==LEGACY_COURSE_VERSION)throw new Error('The official attempt uses an unsupported course version.');
  if(difficulty!=='standard'&&difficulty!=='hard')throw new Error('Choose the standard or hard official round.');
  const maximum=difficulty==='hard'&&courseVersion===COURSE_VERSION?1:3;
  if(!Number.isSafeInteger(slot)||slot<1||slot>maximum)throw new Error(`This round has ${maximum} official attempt${maximum===1?'':'s'}.`);
  const provider=digestProvider===undefined?globalThis.crypto?.subtle:digestProvider;
  if(!provider?.digest)throw new Error('This browser cannot create an official attempt ID. Open the HTTPS game or the downloaded game file in a current browser.');
  const tuple=JSON.stringify(['machine-champions-official-attempt',1,roomId,courseVersion,entryId,difficulty,slot]);
  let digest:ArrayBuffer;
  try{digest=await provider.digest('SHA-256',new TextEncoder().encode(tuple));}
  catch{throw new Error('The browser could not create an official attempt ID. Keep this tournament open and retry before starting the run.');}
  if(digest.byteLength!==32)throw new Error('The browser returned an invalid official attempt ID.');
  return`mc-official-${[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('')}`;
}
