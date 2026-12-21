import type { Design, RunResult } from '../../lib/game/model';
import { compareResults } from '../../lib/game/tournament';

export type CachedReplay={result:RunResult;design:Design;owner?:string};

/** Find the requested run or another cached, equal-best attempt by the same owner.
 * An owner is the room-code / entry-ID / round key used by the official cache.
 * Without an owner, practice replays only match their exact run ID.
 */
export function findEquivalentReplay(cache:Record<string,CachedReplay>,target:RunResult|undefined|null,owner?:string):string|undefined{
 if(!target)return undefined;
 const eligible=(item:CachedReplay|undefined)=>!!item?.result?.frames?.length&&item.result.courseVersion===target.courseVersion&&item.result.difficulty===target.difficulty&&compareResults(item.result,target)===0;
 const direct=Object.hasOwn(cache,target.id)?cache[target.id]:undefined;
 if(direct&&eligible(direct)&&(!owner||direct.owner===owner))return target.id;
 if(!owner)return undefined;
 return Object.entries(cache).find(([,item])=>item.owner===owner&&eligible(item))?.[0];
}
