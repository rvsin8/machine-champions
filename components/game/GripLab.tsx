import { useEffect,useRef,useState } from 'react';
import {runGripPair} from '../../lib/game/grip-lab';
import './grip-lab.css';

export default function GripLab(){
 const [prediction,choose]=useState('');
 const [results,setResults]=useState<ReturnType<typeof runGripPair>|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const task=useRef(0), heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus();return ()=>window.clearTimeout(task.current)},[]);
 function run(){
  if(!prediction||busy)return;
  setBusy(true);setError('');
  task.current=window.setTimeout(()=>{
   try{setResults(runGripPair());}
   catch{setError('The simulation did not finish. Try running both trials again.');}
   finally{setBusy(false);}
  },30);
 }
 const difference=results?results[1].distance-results[0].distance:0;
 const outcome=Math.abs(difference)<.0005?'tie':difference>0?'standard':'lower';
 return <main className="grip-lab">
  <a href="#">← Back to the build bay</a>
  <p className="grip-kicker">Land physics / controlled trial 01</p>
  <h1 tabIndex={-1} ref={heading}>What does grip change?</h1>
  <p>Same Scout, cargo, obstacle, land course and 10-second limit. Change only the simulator’s tire-grip setting.</p>
  <fieldset><legend>Predict which trial moves the cargo farther.</legend>
  {([['lower','Lower grip'],['standard','Standard grip'],['tie','No difference']] as const).map(([id,label])=><label key={id}><input name="grip-prediction" type="radio" value={id} checked={prediction===id} disabled={busy||!!results} onChange={()=>choose(id)}/>{label}</label>)}
  </fieldset>
  <button disabled={busy||!prediction} onClick={run}>{busy?'Running simulations…':results?'Repeat both trials':'Run both trials'}</button>
  {results&&!busy&&<button className="grip-reset" onClick={()=>{setResults(null);choose('');}}>Clear and predict again</button>}
  <p role="status">{busy?'Running the two simulated trucks.':results?(prediction===outcome?'Your prediction matched this trial.':'Your prediction differed from this trial.') : ''}</p>
  {error&&<p role="alert">{error}</p>}
  {results&&<section><h2>Two trials. One variable.</h2>
  <p>{outcome==='tie'?'The distances were equal to the displayed precision.':(outcome==='standard'?'Standard':'Lower')+" grip moved the cargo "+Math.abs(difference).toFixed(3)+' m farther in this simulation.'}</p>
  <div className="grip-table"><table><caption>Measured simulation outcomes</caption><thead><tr>{['Setup','Grip setting','Cargo distance','Checkpoints','Run time'].map(x=><th scope="col" key={x}>{x}</th>)}</tr></thead><tbody>
  {results.map(x=><tr key={x.name}><th scope="row">{x.name}</th><td>{x.value}</td><td>{x.distance.toFixed(3)} m</td><td>{x.checkpoints}</td><td>{x.time.toFixed(2)} s</td></tr>)}</tbody></table></div>
  <p>Explain the result using the distance and checkpoints. The grip numbers are simulator settings, not measured material coefficients. This is one design on one virtual course, not evidence about real trucks.</p>
  </section>}
 </main>;
}
