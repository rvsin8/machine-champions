import { COURSE_VERSION, LEGACY_COURSE_VERSION, type Design, type Entry, type Tournament } from '@/lib/game/model';
import { sameAutosaveDesign } from './sessionClient';

export type DraftSyncSession={mode:'local'|'shared';role:'teacher'|'student';playerId?:string;code?:string};
export type DraftSyncWindow={room:Tournament|null|undefined;session:DraftSyncSession|null|undefined;entryId:string|null|undefined;now:number;archived?:boolean};
type DesignEntry=Pick<Entry,'id'|'design'>;
export type DraftSendState={localIntent?:boolean;pending?:boolean};

/** Match the shared API's construction window, independently of temporary UI
 * states such as a practice animation, an open modal, or another pending action.
 * Recheck this immediately before sending each retry, using server-adjusted time.
 */
export function canSyncDraft({room,session,entryId,now,archived=false}:DraftSyncWindow):boolean{
  if(!room||session?.mode!=='shared'||!entryId||archived||!Number.isFinite(now))return false;
  if(session.code!==undefined&&session.code!==room.code)return false;
  if(session.role!=='teacher'&&session.role!=='student')return false;
  if(session.role==='student'&&session.playerId!==entryId)return false;
  if(!room.entries.some(entry=>entry.id===entryId))return false;
  const version=room.courseVersion||LEGACY_COURSE_VERSION;
  if(version!==COURSE_VERSION&&version!==LEGACY_COURSE_VERSION)return false;
  if(!(['lobby','building'].includes(room.phase)||(room.phase==='sudden-prep'&&room.tieIds.includes(entryId))))return false;
  if(room.deadline!==null&&(!Number.isFinite(room.deadline)||room.deadline<=now))return false;
  // A teacher may save/import preparation work before the common student start.
  // Missing buildStartsAt preserves the original already-published v2 rooms.
  if(version===COURSE_VERSION&&session.role==='student'){
    if(room.phase==='lobby')return false;
    if(room.buildStartsAt!==undefined&&(!Number.isFinite(room.buildStartsAt)||now<room.buildStartsAt))return false;
  }
  return true;
}

/** Polls may adopt another saved design only while this editor still matches
 * its previous acknowledged baseline. Local unsaved work always takes priority.
 * Missing/deleted/replaced entries have no trustworthy matching baseline here.
 */
export function shouldAdoptServerDesign(local:Design,beforeEntry:DesignEntry|null|undefined,afterEntry:DesignEntry|null|undefined,localIntent=false):boolean{
  return !localIntent&&!!beforeEntry&&!!afterEntry&&beforeEntry.id===afterEntry.id&&sameAutosaveDesign(local,beforeEntry.design)&&!sameAutosaveDesign(beforeEntry.design,afterEntry.design);
}

/** A newer local undo is still an edit even if it equals an older server baseline.
 * Intent is cleared by an acknowledgement of the current editor revision, not by
 * this comparison. `pending` is an in-flight draft/Ready write, never generic UI
 * activity. A false result while pending means wait, not "the draft is saved".
 */
export function shouldSendCurrentDraft(draft:Design,entry:Pick<Entry,'design'>|null|undefined,{localIntent=false,pending=false}:DraftSendState={}):boolean{
  return !pending&&!!entry&&(localIntent||!sameAutosaveDesign(draft,entry.design));
}

/** One-based failure count, bounded to 15 seconds. The caller must still check
 * canSyncDraft at retry time. A 409 can be a concurrent-write retry or stale
 * phase metadata; a subsequent authoritative poll closes an expired window.
 * Explicit non-retryable HTTP errors wait for an edit or deliberate retry.
 */
export function autosaveRetryDelay(error:unknown,failureCount=1):number|null{
  const status=error&&typeof error==='object'&&'status'in error?(error as {status?:unknown}).status:undefined;
  if(typeof status==='number'&&Number.isFinite(status)&&status!==0&&status!==408&&status!==409&&status!==429&&!(status>=500&&status<=599))return null;
  // Fetch failures/timeouts and unreadable transient gateway replies have no
  // HTTP status. They follow the same bounded retry schedule as 5xx responses.
  const exponent=Number.isFinite(failureCount)?Math.max(0,Math.min(4,Math.floor(failureCount)-1)):4;
  return Math.min(15000,1000*2**exponent);
}
