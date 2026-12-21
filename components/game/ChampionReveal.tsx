'use client';

import {useCallback,useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {ArrowRight,CheckCircle2,ChevronDown,Eye,Flag,LockKeyhole,Play,RotateCcw,Shuffle,Trophy} from 'lucide-react';
import {costOf,type Entry,type RunResult,type Tournament} from '../../lib/game/model';
import {bestResult} from '../../lib/game/tournament';
import Scene,{type SceneApi} from './Scene';
import './ChampionReveal.css';

export type ChampionRevealProps={
  champion:Entry;
  room:Tournament;
  standings:Entry[];
  courseVersion:string;
  onReplay?:()=>void;
  onInspect:()=>void;
  onStandings:()=>void;
};

const noSelection=()=>{};
const confettiColors=['#ffd36b','#c8f75a','#f3f6ed'];

function useReducedMotion(){
  const[reduced,setReduced]=useState(()=>typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(()=>{
    if(typeof window.matchMedia!=='function')return;
    const query=window.matchMedia('(prefers-reduced-motion: reduce)'),update=()=>setReduced(query.matches);update();
    if(typeof query.addEventListener==='function'){query.addEventListener('change',update);return()=>query.removeEventListener('change',update);}
    query.addListener(update);return()=>query.removeListener(update);
  },[]);
  return reduced;
}

function resultText(result:RunResult|undefined){
  if(!result)return 'No official result';
  return result.success?`${result.time.toFixed(3)} s`:`${result.distance.toFixed(3)} m valid cargo progress`;
}

/** Presents the champion already recorded by the tournament. It never runs a
 * draw, creates a result, or recalculates the other entries' performance order. */
export default function ChampionReveal({champion,room,standings,courseVersion,onReplay,onInspect,onStandings}:ChampionRevealProps){
  const reducedMotion=useReducedMotion(),stageApi=useRef<SceneApi|null>(null);
  const[stageReady,setStageReady]=useState(false);
  const drawOrder=room.drawOrder||[],isDraw=drawOrder.length>1;
  const[revealed,setRevealed]=useState(()=>!isDraw||reducedMotion);
  const revealKey=`${room.id}|${champion.id}|${room.drawSeed||''}`,lastReveal=useRef(revealKey),hasRevealed=useRef(!isDraw||reducedMotion);
  const hardFinalists=useMemo(()=>new Set(room.tieIds),[room.tieIds]);
  const roundFor=(entry:Entry)=>hardFinalists.has(entry.id)&&['finished','sudden-finals'].includes(room.phase)?'hard' as const:'standard' as const;
  const round=roundFor(champion),official=bestResult(champion,round),officialCost=official?.cost??costOf(champion.design);
  const recordedSeed=room.drawSeed||room.tieBreak?.match(/Seed:\s*(.+)$/i)?.[1]||'';
  const names=useMemo(()=>new Map(room.entries.map(entry=>[entry.id,entry.nickname])),[room.entries]);
  const rows=useMemo(()=>{
    // The explicit recorded champion is first, including an exact tied draw.
    // The relative order of every other supplied entry is preserved.
    const seen=new Set([champion.id]);
    return[champion,...standings.filter(entry=>{if(seen.has(entry.id))return false;seen.add(entry.id);return true;})];
  },[champion,standings]);

  useEffect(()=>{
    if(lastReveal.current!==revealKey){lastReveal.current=revealKey;hasRevealed.current=false;}
    if(!isDraw||reducedMotion||hasRevealed.current){hasRevealed.current=true;setRevealed(true);return;}
    setRevealed(false);
    // This unveils an existing result. No random choice or name carousel occurs.
    const timer=window.setTimeout(()=>{hasRevealed.current=true;setRevealed(true);},1780);
    return()=>window.clearTimeout(timer);
  },[revealKey,isDraw,reducedMotion]);

  const stageMounted=useCallback((api:SceneApi)=>{stageApi.current=api;setStageReady(true);},[]);
  const metric=official?official.success?official.time.toFixed(3):official.distance.toFixed(3):'—';
  const metricUnit=official?official.success?'s':'m':'';
  const resultLabel=official?official.success?'Official delivery time':'Valid cargo progress':'Official result';
  const roundLabel=round==='hard'?'Sudden-death round':'Standard finals';

  return <section className={`mc-champion ${revealed?'mc-champion--revealed':'mc-champion--revealing'}`} data-champion-id={champion.id} data-reveal-state={revealed?'revealed':'recorded-draw'}>
    <p className="mc-champion__sr" role="status" aria-live="polite">
      {revealed?`${champion.nickname} is the ${room.settings.teams?'champion team':'tournament champion'}. ${resultText(official)}.${isDraw?' Selected by the recorded exact-tie draw.':''}`:`Revealing the recorded draw among ${drawOrder.length} exactly tied finalists.`}
    </p>

    <div className="mc-champion__content" aria-hidden={!revealed} inert={!revealed}>
      <header className="mc-champion__header">
        <div className="mc-champion__identity">
          <span className="mc-champion__kicker"><Trophy size={17}/>{room.settings.teams?'Champion team':'Tournament champion'}</span>
          <h3 className="mc-champion__name">{champion.nickname}</h3>
        </div>
        <div className="mc-champion__title-mark" aria-label="One overall champion">
          <Trophy size={25} strokeWidth={1.5}/><strong>01</strong><span>Overall</span>
        </div>
      </header>

      <div className="mc-champion__grid">
        <div className="mc-champion__winner">
          <figure className="mc-champion__machine" style={{'--mc-machine-paint':champion.design.color} as CSSProperties}>
            <div className="mc-champion__machine-stage">
              <Scene design={champion.design} selectedId={null} onSelect={noSelection} mode="build" quality="low" camera="follow" courseVersion={courseVersion} onReady={stageMounted} ariaLabel={`The locked winning machine, ${champion.design.name}. Drag to orbit; scroll to zoom.`}/>
              <span className="mc-champion__locked"><LockKeyhole size={12}/>Locked winning design</span>
              <button className="mc-champion__view-reset" aria-label="Reset winning machine view" title="Reset view" disabled={!revealed||!stageReady} onClick={()=>stageApi.current?.resetCamera()}><RotateCcw size={16}/></button>
              <span className="mc-champion__orbit-hint">Drag to rotate · Scroll to zoom</span>
            </div>
            <figcaption className="mc-champion__machine-caption">
              <span className="mc-champion__paint" aria-hidden="true"/>
              <div><span>The winning machine</span><strong>{champion.design.name}</strong></div>
              <span className="mc-champion__part-count">{champion.design.parts.length}<small>parts</small></span>
            </figcaption>
          </figure>

          <div className="mc-champion__metrics">
            <div className="mc-champion__main-metric"><span>{resultLabel}</span><strong>{metric}<small>{metricUnit}</small></strong><span className="mc-champion__result-state">{official?.success?<><CheckCircle2 size={13}/>Cargo delivered</>:official?<><Flag size={13}/>{(official.progress*100).toFixed(1)}% of the course</>:'Awaiting result record'}</span></div>
            <div className="mc-champion__metric"><span>Build points</span><strong>{officialCost}<small>/{room.settings.budget}</small></strong><small>{roundLabel}</small></div>
            <div className="mc-champion__metric"><span>{room.settings.teams?'Teams entered':'Class entries'}</span><strong>{room.entries.length}</strong><small>One champion</small></div>
          </div>
        </div>

        <section className="mc-champion__standings" aria-labelledby="mc-champion-standings-title">
          <header><h4 id="mc-champion-standings-title">Final standings</h4><span>{rows.length}</span></header>
          <ol className="mc-champion__standings-list" tabIndex={revealed?0:-1} aria-label={`Final standings, ${rows.length} entries. Scroll to read every result.`}>
            {rows.map((entry,index)=>{
              const result=bestResult(entry,roundFor(entry)),winner=entry.id===champion.id;
              return <li key={entry.id} className={winner?'mc-champion__standing--winner':''}>
                <span className="mc-champion__rank">{String(index+1).padStart(2,'0')}</span>
                <div className="mc-champion__standing-name"><strong title={entry.nickname}>{entry.nickname}</strong><span title={entry.design.name}>{entry.design.name}</span></div>
                <div className="mc-champion__standing-result"><strong>{result?result.success?`${result.time.toFixed(3)} s`:`${result.distance.toFixed(3)} m`:'—'}</strong><span>{winner?'Champion':result?roundFor(entry)==='hard'?'Sudden death':'Finals':'No official run'}</span></div>
              </li>;
            })}
          </ol>
          <p>Performance decides the order. Reasoning is assessed separately.</p>
        </section>
      </div>

      {isDraw?<details className="mc-champion__draw-record">
        <summary><Shuffle size={18}/><span><strong>Exact tie resolved by the published draw</strong><small>{drawOrder.length} finalists · View the recorded order and seed</small></span><ChevronDown size={18}/></summary>
        <div className="mc-champion__draw-content">
          <p>These finalists remained tied after the harder course and the build-cost comparison. The tournament recorded one champion using its preannounced seeded draw. This screen reveals that saved result.</p>
          <div className="mc-champion__seed"><span>Recorded seed</span><code>{recordedSeed||'The seed is not included in this saved record.'}</code></div>
          <ol className="mc-champion__draw-order" tabIndex={revealed?0:-1} aria-label="Recorded draw order">
            {drawOrder.map((id,index)=><li key={`${id}-${index}`}><span>{String(index+1).padStart(2,'0')}</span><strong>{names.get(id)||'Entry no longer in roster'}</strong>{id===champion.id&&<b><Trophy size={12}/>Selected champion</b>}</li>)}
          </ol>
        </div>
      </details>:round==='hard'?<p className="mc-champion__decision-note"><Flag size={15}/>The sudden-death round decided the championship.</p>:null}

      <footer className={`mc-champion__actions ${onReplay?'':'mc-champion__actions--two'}`}>
        {onReplay&&<button className="mc-champion__button mc-champion__button--gold" disabled={!revealed} onClick={onReplay}><Play size={17}/>Replay winning run</button>}
        <button className={`mc-champion__button ${onReplay?'':'mc-champion__button--gold'}`} disabled={!revealed} onClick={onInspect}><Eye size={17}/>Inspect machine</button>
        <button className="mc-champion__button mc-champion__button--quiet" disabled={!revealed} onClick={onStandings}>Full standings<ArrowRight size={17}/></button>
      </footer>
    </div>

    {!revealed&&<div className="mc-champion__draw-intro">
      <span className="mc-champion__draw-icon" aria-hidden="true"><Shuffle size={34} strokeWidth={1.5}/></span>
      <span className="mc-champion__kicker">Recorded tie-break reveal</span>
      <h3>The final draw.</h3>
      <p>{drawOrder.length} finalists remained exactly tied on performance and cost.</p>
      <div className="mc-champion__draw-progress" aria-hidden="true"><span/></div>
      <small>Revealing the result already recorded by the tournament.</small>
    </div>}

    {revealed&&!reducedMotion&&<div className="mc-champion__confetti" aria-hidden="true">{Array.from({length:22},(_,index)=><i key={index} style={{left:`${(index*47+9)%100}%`,backgroundColor:confettiColors[index%confettiColors.length],'--mc-chip-delay':`${index*.035}s`,'--mc-chip-drift':`${(index%2?1:-1)*(24+index%5*13)}px`,'--mc-chip-rotation':`${180+index*31}deg`} as CSSProperties}/>)}</div>}
  </section>;
}
