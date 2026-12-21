import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Download, RotateCcw, Wrench } from 'lucide-react';
import GripLab from './components/game/GripLab';
import MachineChampions from './components/game/MachineChampions';
import TeacherGuide from './app/teacher-guide/page';
import './app/globals.css';
import './app/runtime-shell.css';

const guideHashes = new Set(['#teacher-guide', '#setup', '#event', '#lesson', '#rules', '#assessment', '#recovery', '#help']);

class OfflineErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(error: Error) { return { error: error.message || 'The game could not start.' }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Machine Champions:', error, info); }
  render() {
    if (this.state.error) {
      const offline=document.documentElement.dataset.offline==='true';
      return <main className="mc-runtime mc-runtime--error" aria-labelledby="mc-recovery-title"><section className="mc-runtime__card">
        <div className="mc-runtime__brand"><span className="mc-runtime__mark"><Wrench size={31}/></span><span>Machine Champions<span className="mc-runtime__dot">.</span></span></div>
        <h1 id="mc-recovery-title">Let’s reopen the<br/><em>build bay.</em></h1>
        <p className="mc-runtime__lead" role="alert">The game stopped unexpectedly. Reload to return to the latest saved state.</p>
        <div className="mc-runtime__actions"><button onClick={()=>window.location.reload()}><RotateCcw size={18}/>Reload game</button>{!offline&&<a className="mc-runtime__secondary" href="/machine-champions-offline.html" download><Download size={18}/>Get offline edition</a>}</div>
        <div className="mc-runtime__guidance"><strong>{offline?'Playing on this device':'Returning to a shared classroom'}</strong><p>{offline?'After reloading, check your saved machine or tournament. You can restore work from an exported machine or tournament file. This edition also works without an internet connection.':'Use the same browser and device to reconnect to your class. If the connection is unavailable, your teacher can use the offline edition with exported machine files.'}</p><a href="#recovery" onClick={event=>{event.preventDefault();window.location.hash='recovery';window.location.reload();}}>Open the recovery guide<ArrowRight size={16}/></a></div>
      </section></main>;
    }
    return this.props.children;
  }
}

function OfflineApp() {
  const [lab,setLab]=useState(()=>window.location.hash==='#grip-lab');
  useEffect(()=>{
    const sync=()=>setLab(window.location.hash==='#grip-lab');
    window.addEventListener('hashchange',sync);
    return ()=>window.removeEventListener('hashchange',sync);
  },[]);
  const [showGuide, setShowGuide] = useState(() => guideHashes.has(window.location.hash));
  const [gameOpened, setGameOpened] = useState(() => !guideHashes.has(window.location.hash) && window.location.hash!=='#grip-lab');
  useEffect(() => {
    const update = () => {
      const guide = guideHashes.has(window.location.hash);
      setShowGuide(guide);
      if (!guide && window.location.hash !== '#grip-lab') setGameOpened(true);
      if (window.location.hash === '#teacher-guide' || !guide) window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(()=>{
    if(!showGuide)return;
    const frame=window.requestAnimationFrame(()=>document.getElementById(window.location.hash.slice(1))?.scrollIntoView({block:'start'}));
    return()=>window.cancelAnimationFrame(frame);
  },[showGuide]);
  return <div onClickCapture={event => {
    const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
    if (!anchor) return;
    const href = anchor.getAttribute('href');
    if (href === '/teacher-guide') { event.preventDefault(); window.location.hash = 'teacher-guide'; }
    if (href === '/') { event.preventDefault(); window.location.hash = ''; setGameOpened(true); setShowGuide(false); window.scrollTo(0, 0); }
  }}>
    <div hidden={showGuide||lab}>{gameOpened&&<MachineChampions />}</div>
    {showGuide && <TeacherGuide />}
    {lab ? <GripLab/> : <a className="grip-open" href="#grip-lab">Grip Lab · change one variable</a>}
  </div>;
}

// The portable file sets true; the hosted release sets false before this bundle runs.
if (!document.documentElement.dataset.offline) document.documentElement.dataset.offline = window.location.protocol === 'file:' ? 'true' : 'false';
const mount = document.getElementById('root');
if (!mount) throw new Error('The offline page is missing its root element.');
createRoot(mount).render(<OfflineErrorBoundary><OfflineApp /></OfflineErrorBoundary>);
