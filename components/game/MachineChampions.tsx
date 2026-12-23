'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Wrench, Trophy, Flag, Play, Pause, RotateCcw, RotateCw, Copy, Trash2, Undo2, Redo2, Plus, Minus, X, Check, ChevronDown, Download, Upload, Users, Settings2, Timer, Weight, Zap, Maximize2, Move3D, ShieldCheck, LockKeyhole, ArrowUpRight, BookOpen, Volume2, VolumeX, CircleHelp, Package, Mountain, Sparkles, CheckCircle2, AlertTriangle, Save, Eye, LogOut, Gauge, Search, ArrowRight, ChevronRight, ChevronLeft, Monitor, Minimize2, Layers3, Grip, SlidersHorizontal, Wifi, WifiOff, Circle, ChevronUp } from 'lucide-react';
import Scene, { renderMachineThumbnail, renderPartThumbnail } from './Scene';
import { COURSE_VERSION, LEGACY_COURSE_VERSION, analyzeDesign, DEFAULT_SETTINGS, PARTS, cloneDesign, costOf, emptyDesign, massOf, starterDesign, uid, validateDesign, type Design, type Entry, type Part, type PartKind, type Phase, type ReplayFrame, type RoomSettings, type RunResult, type SimulationSnapshot, type Tournament, type Vec3 } from '@/lib/game/model';
import { COURSE, createSimulation } from '@/lib/game/physics';
import { compareResults, bestResult, rankEntries, getFirstPlaceTie, resolveSeededTie } from '@/lib/game/tournament';
import { mergeRoomEnvelope, compactRoomForDevice,shouldAutosaveDesign,sameAutosaveDesign, type RoomEnvelope } from './sessionClient';
import {canSyncDraft,shouldAdoptServerDesign,shouldSendCurrentDraft,autosaveRetryDelay} from './sharedAutosave';
import {readSavedState,readOfficialJournal,storeOfficialResult,removeOfficialResult,findSavedState,writeSavedState,isDesignDraft,isRunSummary,type OfficialOutboxItem} from './deviceStorage';
import MachineThumbnail from './MachineThumbnail';
import {parseTournamentBackup,createTournamentBackup,mergePendingResultsBackup,MAX_TOURNAMENT_BACKUP_BYTES,PENDING_RESULTS_BACKUP_FORMAT} from './tournamentBackup';
import {findEquivalentReplay} from './replayCache';
import {officialAttemptId} from './officialAttempt';
import ChampionReveal from './ChampionReveal';
type Tab = 'workshop' | 'tournament' | 'reflection';
type Session = {
    mode: 'local' | 'shared';
    role: 'teacher' | 'student';
    code: string;
    token?: string;
    playerId?: string;
};
type Modal = null | 'classroom' | 'rules' | 'teacher' | 'ready' | 'add' | 'help' | 'report' | 'winner' | 'reset' | 'welcome' | 'restore' | 'archived' | 'remove-entry';
type ArchivedEntry=Entry&{archivedAt:number};
const STORE = 'machine-champions-v1';
const cleanResult = (r: RunResult): RunResult => ({ ...r, frames: undefined });
const fmtTime = (s: number) => `${Math.floor(s / 60).toString().padStart(2, '0')}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
const scoreText = (r?: RunResult | null) => !r ? 'Awaiting a run' : r.success ? `${r.time.toFixed(3)} s` : `${r.distance.toFixed(3)} m`;
const phaseText: Record<Phase, string> = { lobby: 'Waiting for builders', building: 'Build & practice', locked: 'Designs locked', finals: 'Official finals', 'sudden-prep': 'Sudden-death prep', 'sudden-finals': 'Sudden-death finals', finished: 'Champion decided' };
function download(name: string, content: string, type = 'application/json') { const url = URL.createObjectURL(new Blob([content], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
function Meter({ value, max = 100 }: {
    value: number;
    max?: number;
}) { return <div className="meter"><span style={{ width: `${Math.min(100, value / max * 100)}%` }}/></div>; }
function PartGlyph({ kind }: {
    kind: PartKind;
}) { const thumb=useMemo(()=>typeof document==='undefined'?'':renderPartThumbnail(kind),[kind]); const Icon = kind.includes('wheel') ? Circle : kind === 'motor' ? Zap : kind === 'platform' ? Layers3 : kind === 'beam' ? Grip : kind === 'wall' ? ShieldCheck : kind === 'pusher' ? Move3D : Box; return <span className={`part-glyph ${kind}`}>{thumb?<img src={thumb} alt="" width="160" height="112"/>:<Icon size={30} strokeWidth={1.6}/>}</span>; }
function ModalShell({ title, subtitle, onClose, children, wide = false }: {
    title: string;
    subtitle?: string;
    onClose: () => void;
    children: React.ReactNode;
    wide?: boolean;
}) { const ref = useRef<HTMLDivElement>(null); useEffect(() => { const prev = document.activeElement as HTMLElement; ref.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape')
    onClose(); if (e.key === 'Tab' && ref.current) {
    const a = Array.from(ref.current.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')).filter(element=>element.getClientRects().length>0);
    if(!a.length){e.preventDefault();ref.current.focus();return;}
    if (e.shiftKey && (document.activeElement === a[0]||document.activeElement===ref.current||!ref.current.contains(document.activeElement))) {
        e.preventDefault();
        a.at(-1)?.focus();
    }
    else if (!e.shiftKey && (document.activeElement === a.at(-1)||document.activeElement===ref.current||!ref.current.contains(document.activeElement))) {
        e.preventDefault();
        a[0]?.focus();
    }
} }; document.addEventListener('keydown', key); return () => { document.removeEventListener('keydown', key); prev?.focus(); }; }, []); return <div className="modal-scrim" onMouseDown={e => { if (e.target === e.currentTarget)
    onClose(); }}><div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`modal ${wide ? 'wide' : ''}`}><button className="icon-button modal-close" onClick={onClose} aria-label="Close"><X size={21}/></button><h2>{title}</h2>{subtitle && <p className="modal-intro">{subtitle}</p>}{children}</div></div>; }
export default function MachineChampions() {
    const [offline, setOffline] = useState(false);
    const [officialSpeed,setOfficialSpeed]=useState(8);
    const [officialOutbox,setOfficialOutbox]=useState<OfficialOutboxItem[]>([]),[outboxSending,setOutboxSending]=useState(false),[outboxDurable,setOutboxDurable]=useState(true);
    const outboxRef=useRef<OfficialOutboxItem[]>([]),outboxFlushRef=useRef<Promise<Tournament|null>|null>(null);
    const memoryOutbox=useRef(new Map<string,OfficialOutboxItem>()),acknowledgedInTab=useRef(new Set<string>());
    const officialSpeedRef=useRef(8);
    const [presenter, setPresenter] = useState(false), [mobilePanel, setMobilePanel] = useState<'parts'|'details'|null>(null), [rosterSearch, setRosterSearch] = useState(''), [rosterFilter, setRosterFilter] = useState<'all'|'ready'|'building'>('all');
    const deviceStateRef=useRef<any>(null);
    const [entryArchived,setEntryArchived]=useState(false);
    const [recoveryDraft,setRecoveryDraft]=useState<{design:Design;entryId:string;savedAt:number}|null>(null);
    const [recoveryPreview,setRecoveryPreview]=useState<{room:Tournament;fileName:string;imported?:number;duplicates?:number}|null>(null);
    const importPurposeRef=useRef<'draft'|'entries'|'reflections'>('draft'),importBusyRef=useRef(false);
    const [importProgress,setImportProgress]=useState<{done:number;total:number;failed:number}|null>(null);
    const recoveryImportRef=useRef<HTMLInputElement>(null);
    const [localArchivedEntries,setLocalArchivedEntries]=useState<ArchivedEntry[]>([]),localArchivedRef=useRef<ArchivedEntry[]>([]);
    const [archivedRoster,setArchivedRoster]=useState<Array<{id:string;nickname:string;machineName:string;archivedAt:number}>>([]),[archiveLoading,setArchiveLoading]=useState(false),[removeEntryId,setRemoveEntryId]=useState<string|null>(null);
    const rosterRevision = useRef(-1), entryRevisions=useRef<Record<string,number>>({}), clockOffset = useRef(0), liveBoardRef=useRef<HTMLOListElement|null>(null);
    const [connectionState, setConnectionState] = useState<'local'|'connecting'|'saving'|'synced'|'offline'>('local');
    const [saveError,setSaveError]=useState(''),[remoteSaveEpoch,setRemoteSaveEpoch]=useState(0);
    const saveErrorRef=useRef(''),remoteFailureCount=useRef(0),remoteRetryAt=useRef(0),failedDraftRef=useRef<{design:Design;permanent:boolean;entryId:string}|null>(null),componentAliveRef=useRef(true),readySavingRef=useRef(false);
    const localEditRevision=useRef(0),acknowledgedEditRevision=useRef(0),draftContextRef=useRef('');
    const [reflectionEntryId,setReflectionEntryId]=useState<string|null>(null);
    const [inspectedEntryId,setInspectedEntryId]=useState<string|null>(null);
    const [design, setDesign] = useState<Design>(() => starterDesign()), [selectedId, setSelectedId] = useState<string | null>(null), [tab, setTab] = useState<Tab>('workshop'), [view, setView] = useState<'build' | 'run' | 'replay'>('build'), [partFilter, setPartFilter] = useState('All'), [editingEntryId, setEditingEntryId] = useState<string | null>(null);
    const [nickname, setNickname] = useState('Builder 01'), [settings, setSettings] = useState<RoomSettings>({ ...DEFAULT_SETTINGS }), [room, setRoom] = useState<Tournament | null>(null), [session, setSession] = useState<Session | null>(null), [now, setNow] = useState(Date.now());
    const [modal, setModal] = useState<Modal>(null), [toast, setToast] = useState(''), [networkError, setNetworkError] = useState(''), [pending, setPending] = useState(false), [joinCode, setJoinCode] = useState(''), [addName, setAddName] = useState(''), [addPreset, setAddPreset] = useState<'scout' | 'hauler' | 'ram'>('scout');
    const [camera, setCamera] = useState<'follow' | 'overview'>('follow'), [snapshot, setSnapshot] = useState<SimulationSnapshot | ReplayFrame | null>(null), [runState, setRunState] = useState<'idle' | 'countdown' | 'running' | 'done'>('idle'), [countdown, setCountdown] = useState(3), [paused, setPaused] = useState(false), [speed, setSpeed] = useState(1);
    const [runResult, setRunResult] = useState<RunResult | null>(null), [practice, setPractice] = useState<RunResult[]>([]), [reflections, setReflections] = useState(['', '', '']), [prediction, setPrediction] = useState(''), [testNotes, setTestNotes] = useState<Record<string, string>>({});
    const [history, setHistory] = useState<Design[]>([]), [future, setFuture] = useState<Design[]>([]), [inspectDesign, setInspectDesign] = useState<Design | null>(null), [finalProgress, setFinalProgress] = useState<{
        name: string;
        attempt: number;
        total: number;
        completed: number;
    } | null>(null);
    const [sound, setSound] = useState(false), [saveLabel, setSaveLabel] = useState('Saved on this device'), [hydrated, setHydrated] = useState(false), [replays, setReplays] = useState<Record<string, {
        result: RunResult;
        design: Design;
        owner?:string;
    }>>({});
    const sceneApi = useRef<{
        capture: () => string;
        resetCamera: () => void;
    } | null>(null), designRef = useRef(design), roomRef = useRef(room), sessionRef = useRef(session), cancelRef = useRef<null | (() => void)>(null), pauseRef = useRef(false), speedRef = useRef(1), batchRef = useRef(false), runTokenRef = useRef(0), pollBusy = useRef(false), lastChampion = useRef(''), importRef = useRef<HTMLInputElement>(null), audioRef = useRef<AudioContext | null>(null), remoteSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null), remoteSavingRef = useRef<Promise<void> | null>(null);
    designRef.current = design;
    roomRef.current = room;
    sessionRef.current = session;
    localArchivedRef.current=localArchivedEntries;
    const currentSettings = room?.settings || settings, currentEntry = room?.entries.find(e => e.id === session?.playerId), isTeacher = session?.role === 'teacher';
    const draftTargetEntry=room?.entries.find(e=>e.id===(editingEntryId||session?.playerId));
    const draftObservedRevision=draftTargetEntry?(entryRevisions.current[draftTargetEntry.id]??rosterRevision.current):-1;
    const courseVersion = room ? room.courseVersion || LEGACY_COURSE_VERSION : COURSE_VERSION;
    const waitingForStart=!!room&&courseVersion===COURSE_VERSION&&((session?.mode==='shared'&&session.role==='student'&&room.phase==='lobby')||!!room.buildStartsAt&&now<room.buildStartsAt&&['building','sudden-prep'].includes(room.phase));
    const locked = !!room && (!(room.phase === 'lobby' || room.phase === 'building' || (room.phase === 'sudden-prep' && !!(editingEntryId || session?.playerId) && room.tieIds.includes((editingEntryId || session?.playerId)!)))||!!room.deadline&&room.deadline<=now), busy = runState === 'running' || runState === 'countdown', editable = !locked && !waitingForStart && !busy && !batchRef.current && !pending && !entryArchived && !inspectDesign;
    const validation = useMemo(() => validateDesign(design, currentSettings.budget, courseVersion), [design, currentSettings.budget, courseVersion]), cost = useMemo(() => costOf(design), [design]), selected = design.parts.find(p => p.id === selectedId), remaining = room?.deadline ? Math.max(0, (room.deadline - Math.max(now,room.buildStartsAt||0)) / 1000) : room&&room.phase!=='lobby'?0:currentSettings.minutes * 60;
    const difficulty: 'standard' | 'hard' = room?.phase === 'sudden-prep' || room?.phase === 'sudden-finals' ? 'hard' : 'standard', shownDesign = inspectDesign || design;
    const eligibleEntries = room?.entries || [];
    const hardStandings = !!room?.tieIds.length && (room.phase === 'sudden-finals' || room.phase === 'finished');
    const standings = useMemo(() => { const rows = hardStandings ? [...rankEntries(eligibleEntries.filter(e => room!.tieIds.includes(e.id)), 'hard'), ...rankEntries(eligibleEntries.filter(e => !room!.tieIds.includes(e.id)))] : rankEntries(eligibleEntries);
    if (room?.championId) rows.sort((a, b) => a.id === room.championId ? -1 : b.id === room.championId ? 1 : 0); return rows; }, [room, hardStandings]);
    const champion = room?.entries.find(e => e.id === room.championId);
    const displayedResult=(e:Entry)=>bestResult(e,hardStandings&&room?.tieIds.includes(e.id)?'hard':'standard');
    const availableReplay=(e:Entry)=>{const result=displayedResult(e);return result?findEquivalentReplay(replays,result,`${room?.code}:${e.id}:${result.difficulty}`):undefined;};
    const displayCost=costOf(shownDesign);
    const inspectedEntry=inspectDesign?room?.entries.find(e=>e.id===inspectedEntryId):undefined;
    const displayNickname = finalProgress?.name || inspectedEntry?.nickname || room?.entries.find(e => e.id === editingEntryId)?.nickname || nickname;
    const workshopReflections=isTeacher?(editingEntryId?(reflectionEntryId===editingEntryId?reflections:room?.entries.find(e=>e.id===editingEntryId)?.reflections||['','','']):reflectionEntryId?['','','']:reflections):reflections;
    const displayValidation=useMemo(() => inspectDesign?validateDesign(shownDesign,currentSettings.budget,courseVersion):validation,[inspectDesign,shownDesign,currentSettings.budget,courseVersion,validation]);
    const engineering=useMemo(()=>analyzeDesign(shownDesign,courseVersion),[shownDesign,courseVersion]);
    const roster=useMemo(()=>standings.filter(e=>(!rosterSearch||`${e.nickname} ${e.design.name}`.toLowerCase().includes(rosterSearch.toLowerCase()))&&(rosterFilter==='all'||(rosterFilter==='ready'?e.ready:!e.ready))),[standings,rosterSearch,rosterFilter]);
    const readyCount=room?.entries.filter(e=>e.ready).length||0;
    const lastPractice=practice.at(-1);
    const notify = useCallback((s: string) => setToast(s), []);
    useEffect(()=>{liveBoardRef.current?.querySelector('.currently-racing')?.scrollIntoView({block:'nearest',behavior:'smooth'});},[finalProgress?.name]);
    useEffect(() => { if (!toast)
        return; const t = setTimeout(() => setToast(''), 5500); return () => clearTimeout(t); }, [toast]);
    useEffect(() => { componentAliveRef.current=true; const id = setInterval(() => setNow(Date.now() + clockOffset.current), 500); return () => {componentAliveRef.current=false;clearInterval(id);}; }, []);
    useEffect(() => { try {
        const offlineMode = window.location.protocol === 'file:' || document.documentElement.dataset.offline === 'true';
        setOffline(offlineMode);
        const invitation=offlineMode?null:new URL(window.location.href).searchParams.get('join');
        const joining=!!invitation&&/^[A-Z0-9]{6}$/i.test(invitation);
        const raw = findSavedState(offlineMode,joining?invitation!.toUpperCase():undefined);
        let resumingInvitation=false;
        if (!raw) setModal('welcome');
        if (raw) {
            const d = readSavedState(raw,offlineMode);
            if(d){
                if(d.design)setDesign(d.design);
                setNickname(d.nickname);setSettings(d.settings);setSession(d.session);setRoom(d.room);
                setReflections(d.reflections);setPractice(d.practice);setTestNotes(d.notes);setPrediction(d.prediction);
                setOfficialSpeed(d.officialSpeed);officialSpeedRef.current=d.officialSpeed;
                setEditingEntryId(d.editingEntryId);setReflectionEntryId(d.reflectionEntryId);setRecoveryDraft(d.recoveryDraft);setLocalArchivedEntries(d.localArchivedEntries);localArchivedRef.current=d.localArchivedEntries;
                localEditRevision.current=d.draftNeedsSync?1:0;acknowledgedEditRevision.current=0;draftContextRef.current=`${d.session?.mode||''}:${d.session?.code||''}:${d.editingEntryId||d.session?.playerId||''}`;
                resumingInvitation=d.session?.mode==='shared'&&d.session?.role==='student'&&d.session?.code===invitation?.toUpperCase();
            }
        }
        if(joining&&!resumingInvitation){setSession(null);setRoom(null);setJoinCode(invitation!.toUpperCase());setModal('classroom');}
    }
    catch {setToast('Your saved draft could not be read. You can import a machine backup.');}
    refreshOfficialOutbox();
    setHydrated(true); return () => cancelRef.current?.(); }, []);
    useEffect(()=>{const changed=(event:StorageEvent)=>{if(event.key===null||event.key===`${STORE}-official-outbox`||event.key.startsWith(`${STORE}:official-journal:`))refreshOfficialOutbox();};window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);},[]);
    const deviceSnapshot=useMemo(()=>({design,nickname,settings,room:compactRoomForDevice(room),session,reflections,practice:practice.map(cleanResult).slice(-20),notes:testNotes,prediction,officialSpeed,editingEntryId,reflectionEntryId,recoveryDraft,draftNeedsSync:localEditRevision.current>acknowledgedEditRevision.current,localArchivedEntries:localArchivedEntries.map(({thumbnail,...entry})=>entry)}),[design,nickname,settings,room,session,reflections,practice,testNotes,prediction,officialSpeed,editingEntryId,reflectionEntryId,recoveryDraft,localArchivedEntries,remoteSaveEpoch]);
    deviceStateRef.current=deviceSnapshot;
    function saveDeviceNow(changes:Record<string,unknown>={}){try{writeSavedState({...deviceStateRef.current,draftNeedsSync:localEditRevision.current>acknowledgedEditRevision.current,...changes},offline);setSaveLabel('Saved on this device');return true;}catch{setSaveLabel('Local saving unavailable. Export your work.');return false;}}
    useEffect(()=>{if(!hydrated)return;const persist=()=>saveDeviceNow({design:designRef.current,room:compactRoomForDevice(roomRef.current),session:sessionRef.current});window.addEventListener('pagehide',persist);return()=>window.removeEventListener('pagehide',persist);},[hydrated,offline]);
    useEffect(() => { if (!hydrated)
        return; const t = setTimeout(() => { try {
        const compact = compactRoomForDevice(room);
        writeSavedState({...deviceStateRef.current,room:compact},offline);
        setSaveLabel('Saved on this device');
    }
    catch {
        setSaveLabel('Local saving unavailable. Export your work.');
    } }, 350); return () => clearTimeout(t); }, [hydrated, offline, design, nickname, settings, room, session, reflections, practice, testNotes, prediction, officialSpeed,editingEntryId,reflectionEntryId,recoveryDraft,localArchivedEntries,remoteSaveEpoch]);
    function isCurrentSession(active:Session|null){const current=sessionRef.current;return current?.mode===active?.mode&&current?.code===active?.code&&current?.role===active?.role&&current?.playerId===active?.playerId&&current?.token===active?.token;}
    async function api(path: string, method = 'GET', body?: unknown, token = sessionRef.current?.token) {
        const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetch(`/api${path}`, { method, signal: controller.signal, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'X-Machine-Authorization': `Bearer ${token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
            let data: any;
            try { data = await response.json(); } catch { throw new Error('The classroom server did not respond. Your device copy is safe.'); }
            if (!response.ok) throw Object.assign(new Error(typeof data.error==='string'?data.error:'The request could not be completed.'),{status:response.status});
            if (Number.isFinite(data.serverTime)) clockOffset.current = data.serverTime - Date.now();
            return data;
        } catch (error) {
            if ((error as Error).name === 'AbortError') throw new Error('Connection timed out. Your device copy is safe; reconnect to sync.');
            throw error;
        } finally { clearTimeout(timeout); }
    }
    function acceptRoom(data: RoomEnvelope) {
        const previous=roomRef.current,currentId=sessionRef.current?.role==='teacher'?deviceStateRef.current?.editingEntryId:sessionRef.current?.playerId;
        const merged = mergeRoomEnvelope(roomRef.current, rosterRevision.current, data,entryRevisions.current);
        if (!merged.room) throw new Error('The room response was incomplete.');
        if(!merged.accepted)return merged.room;
        rosterRevision.current = merged.revision;entryRevisions.current=merged.entryRevisions;
        if(previous?.id===merged.room.id&&sessionRef.current?.code===merged.room.code&&currentId&&shouldAdoptServerDesign(designRef.current,previous.entries.find(e=>e.id===currentId),merged.room.entries.find(e=>e.id===currentId),localEditRevision.current>acknowledgedEditRevision.current||!!remoteSavingRef.current||readySavingRef.current)){
            const incoming=cloneDesign(merged.room.entries.find(e=>e.id===currentId)!.design);setDesign(incoming);designRef.current=incoming;setHistory([]);setFuture([]);setSelectedId(null);
        }
        if (merged.room !== roomRef.current) { setRoom(merged.room); roomRef.current = merged.room; }
        setNetworkError(''); setConnectionState(remoteSavingRef.current?'saving':'synced'); if(data.entryArchived!==undefined)setEntryArchived(data.entryArchived);
        return merged.room;
    }
    async function mutateSharedRoom(path:string,method:string,body?:unknown,active:Session|null=sessionRef.current){
        if(active?.mode!=='shared')throw new Error('Open a shared classroom first.');
        const data=await api(path,method,body,active.token);
        if(!isCurrentSession(active))throw new Error('That action completed in the previous classroom. Reopen it to see its saved changes.');
        return acceptRoom(data);
    }
    async function ensureDraftRevision(active:Session,id:string){
        if((entryRevisions.current[id]??rosterRevision.current)>=0)return;
        const data=await api(`/rooms/${active.code}`,'GET',undefined,active.token);
        if(!isCurrentSession(active))throw new Error('The classroom changed before synchronization finished.');
        acceptRoom(data);
        if((entryRevisions.current[id]??rosterRevision.current)<0)throw new Error('Wait for the classroom to finish connecting, then retry.');
    }
    useEffect(() => {
        if (session?.mode !== 'shared') { setConnectionState('local'); clockOffset.current=0; return; }
        if(rosterRevision.current<0)setConnectionState('connecting');
        let alive = true, timer: ReturnType<typeof setTimeout>;
        const refresh = async () => {
            if (!alive) return;
            if (pollBusy.current) { timer=setTimeout(refresh,1000); return; }
            pollBusy.current=true;
            try {
                const since=rosterRevision.current;
                const data=await api(`/rooms/${session.code}${since>=0?`?since=${since}&delta=1`:''}`);
                if (alive&&isCurrentSession(session)) {
                    const r=acceptRoom(data), entry=r.entries.find((e:Entry)=>e.id===(session.role==='teacher'?deviceStateRef.current?.editingEntryId:session.playerId));
                    if(entry&&!['building','lobby','sudden-prep'].includes(r.phase)){
                        if(!sameAutosaveDesign(designRef.current,entry.design)){
                            const recovered={design:cloneDesign(designRef.current),entryId:entry.id,savedAt:Date.now()};
                            setRecoveryDraft(recovered);setDesign(cloneDesign(entry.design));designRef.current=entry.design;
                            saveDeviceNow({design:entry.design,recoveryDraft:recovered,room:compactRoomForDevice(r),draftNeedsSync:false});
                        }
                        clearSaveFailure();if(acknowledgedEditRevision.current!==localEditRevision.current){acknowledgedEditRevision.current=localEditRevision.current;setRemoteSaveEpoch(value=>value+1);}
                    }
                    if(r.championId&&r.championId!==lastChampion.current){lastChampion.current=r.championId;setModal('winner');}
                }
            } catch(error) { if(alive){setNetworkError((error as Error).message);setConnectionState('offline');} }
            finally { pollBusy.current=false; if(alive) timer=setTimeout(refresh,document.hidden?8000:3000+Math.random()*1200); }
        };
        refresh();
        const visible=()=>{if(!document.hidden){clearTimeout(timer);refresh();}};
        document.addEventListener('visibilitychange',visible);
        return()=>{alive=false;clearTimeout(timer);document.removeEventListener('visibilitychange',visible);};
    },[session?.mode,session?.code,session?.token]);
    function clearSaveFailure(){saveErrorRef.current='';setSaveError('');remoteFailureCount.current=0;remoteRetryAt.current=0;failedDraftRef.current=null;}
    function acknowledgeCurrentDraft(id:string,revision:number,r:Tournament){const entry=r.entries.find(e=>e.id===id);if(entry&&localEditRevision.current===revision&&sameAutosaveDesign(designRef.current,entry.design)){acknowledgedEditRevision.current=revision;saveDeviceNow({design:designRef.current,room:compactRoomForDevice(r),draftNeedsSync:false});}}
    function retryDraftSave(){clearSaveFailure();setRemoteSaveEpoch(value=>value+1);}
    useEffect(()=>{if(!hydrated)return;const context=`${session?.mode||''}:${session?.code||''}:${editingEntryId||session?.playerId||''}`;if(draftContextRef.current!==context){localEditRevision.current=0;acknowledgedEditRevision.current=0;draftContextRef.current=context;setRemoteSaveEpoch(value=>value+1);}clearSaveFailure();},[hydrated,session?.mode,session?.code,session?.token,session?.playerId,editingEntryId]);
    useEffect(() => {
        const id=editingEntryId||session?.playerId;
        if(!hydrated||session?.mode!=='shared'||!id)return;
        if(!shouldSendCurrentDraft(design,roomRef.current?.entries.find(e=>e.id===id),{localIntent:localEditRevision.current>acknowledgedEditRevision.current})){if(saveErrorRef.current)clearSaveFailure();return;}
        if(draftObservedRevision<0)return;
        if(!canSyncDraft({room:roomRef.current,session,entryId:id,now:Date.now()+clockOffset.current,archived:entryArchived}))return;
        const sameFailedDraft=failedDraftRef.current?.entryId===id&&sameAutosaveDesign(design,failedDraftRef.current.design);
        if(sameFailedDraft&&failedDraftRef.current?.permanent)return;
        if(!sameFailedDraft&&failedDraftRef.current)clearSaveFailure();
        if(remoteSavingRef.current||readySavingRef.current)return;
        const delay=sameFailedDraft?Math.max(0,remoteRetryAt.current-Date.now()):900;
        const timer=setTimeout(()=>{
            remoteSaveRef.current=null;
            const active=session,targetId=deviceStateRef.current?.editingEntryId||sessionRef.current?.playerId;
            if(!isCurrentSession(active)||targetId!==id||readySavingRef.current||(entryRevisions.current[id]??rosterRevision.current)<0||!canSyncDraft({room:roomRef.current,session:active,entryId:id,now:Date.now()+clockOffset.current,archived:entryArchived}))return;
            const submitted=cloneDesign(designRef.current),submittedRevision=localEditRevision.current;
            if(!shouldSendCurrentDraft(submitted,roomRef.current?.entries.find(e=>e.id===id),{localIntent:submittedRevision>acknowledgedEditRevision.current}))return;
            setConnectionState('saving');
            const operation=(async()=>{try{
                const data=await api(`/rooms/${active.code}/entries/${id}?compact=1`,'PUT',{design:submitted,ready:false,expectedRevision:entryRevisions.current[id]??rosterRevision.current},active.token);
                if(isCurrentSession(active)){const saved=acceptRoom(data);if((deviceStateRef.current?.editingEntryId||sessionRef.current?.playerId)===id){acknowledgeCurrentDraft(id,submittedRevision,saved);clearSaveFailure();}}
            }catch(error){
                if(isCurrentSession(active)&&(deviceStateRef.current?.editingEntryId||sessionRef.current?.playerId)===id&&canSyncDraft({room:roomRef.current,session:active,entryId:id,now:Date.now()+clockOffset.current,archived:entryArchived})&&shouldSendCurrentDraft(designRef.current,roomRef.current?.entries.find(e=>e.id===id),{localIntent:localEditRevision.current>acknowledgedEditRevision.current})){
                    const retry=autosaveRetryDelay(error,++remoteFailureCount.current),message=(error as Error).message||'Your latest build has not reached the classroom.';
                    failedDraftRef.current={design:submitted,permanent:retry===null,entryId:id};remoteRetryAt.current=retry===null?0:Date.now()+retry;
                    saveErrorRef.current=message;setSaveError(message);setConnectionState('offline');
                }
            }})();
            remoteSavingRef.current=operation;
            operation.finally(()=>{if(remoteSavingRef.current===operation)remoteSavingRef.current=null;if(componentAliveRef.current){if(isCurrentSession(active)&&!saveErrorRef.current)setConnectionState('synced');setRemoteSaveEpoch(value=>value+1);}});
        },delay);
        remoteSaveRef.current=timer;
        return()=>{clearTimeout(timer);if(remoteSaveRef.current===timer)remoteSaveRef.current=null;};
    },[design,session?.mode,session?.code,session?.token,session?.playerId,editingEntryId,locked,waitingForStart,entryArchived,hydrated,remoteSaveEpoch,draftTargetEntry?.id,draftTargetEntry?.design,draftObservedRevision]);
    useEffect(() => { if (editingEntryId && session?.mode === 'local' && editable && roomRef.current) {
        const r = roomRef.current;
        const e = r.entries.find(e => e.id === editingEntryId);
        if (e && JSON.stringify(e.design) !== JSON.stringify(design)) {
            const next = { ...r, entries: r.entries.map(e => e.id === editingEntryId ? { ...e, design: cloneDesign(design), ready: false } : e) };
            setRoom(next);
            roomRef.current = next;
        }
    } }, [design, editingEntryId]);
    function lockedRoom(r: Tournament): Tournament { const sudden = r.phase === 'sudden-prep'; return { ...r, phase: sudden ? 'sudden-finals' : 'locked', deadline: null, entries: r.entries.map(e => { if (sudden && !r.tieIds.includes(e.id))
            return e; const d = validateDesign(e.design, r.settings.budget, r.courseVersion || LEGACY_COURSE_VERSION).valid ? e.design : sudden && e.originalDesign ? e.originalDesign : e.design; return validateDesign(d, r.settings.budget, r.courseVersion || LEGACY_COURSE_VERSION).valid ? { ...e, design: d, ready: true, lockedAt: Date.now() } : e; }) }; }
    useEffect(() => { if (session?.mode === 'local' && room?.deadline && remaining <= 0 && (room.phase === 'building' || room.phase === 'sudden-prep')) {
        const latest=roomRef.current||room,next=lockedRoom(latest);setRoom(next);roomRef.current=next;saveDeviceNow({room:compactRoomForDevice(next)});
        notify('Time is up. Valid designs are locked for the finals.');
    } }, [remaining, session?.mode, room?.phase]);
    function constructionOpenNow(){const r=roomRef.current,s=sessionRef.current,id=deviceStateRef.current?.editingEntryId||s?.playerId,time=Date.now()+clockOffset.current;if(!r)return true;if(r.deadline&&r.deadline<=time)return false;if(!(['lobby','building'].includes(r.phase)||(r.phase==='sudden-prep'&&id&&r.tieIds.includes(id))))return false;if(s?.mode==='shared'&&s.role==='student')return canSyncDraft({room:r,session:s,entryId:id,now:time,archived:entryArchived});return true;}
    function modify(fn: (d: Design) => Design) { if (!editable||!constructionOpenNow()) {
        notify('This design is locked. Start a new practice session to edit.');
        return;
    } const before = cloneDesign(designRef.current); // Copy now: React may run the updater after commitDraft has moved the ref on.
    setHistory(h => [...h.slice(-39), before]); setFuture([]); const next = fn(cloneDesign(designRef.current)); commitDraft(next);setInspectDesign(null); setView('build'); setRunResult(null); setRunState('idle'); setSnapshot(null); }
    function commitDraft(next:Design){if(!constructionOpenNow()){notify('The build window is closed. The locked machine is preserved.');return;}localEditRevision.current++;setDesign(next);designRef.current=next;if (editingEntryId && sessionRef.current?.mode === 'local' && roomRef.current) {
        const r = { ...roomRef.current, entries: roomRef.current.entries.map(e => e.id === editingEntryId ? { ...e, design: cloneDesign(next), ready: false } : e) };
        setRoom(r);
        roomRef.current = r;
    }}
    function undo() { if (!history.length || !editable)
        return; const current = cloneDesign(designRef.current); setFuture(f => [current, ...f]); commitDraft(cloneDesign(history.at(-1)!)); setHistory(h => h.slice(0, -1)); setView('build'); setSelectedId(null); }
    function redo() { if (!future.length || !editable)
        return; const current = cloneDesign(designRef.current); setHistory(h => [...h, current]); commitDraft(cloneDesign(future[0])); setFuture(f => f.slice(1)); setView('build'); }
    function addPart(kind: PartKind) { if (cost + PARTS[kind].cost > currentSettings.budget) {
        notify(`That part needs ${PARTS[kind].cost} points. Free up some budget first.`);
        return;
    } if (kind === 'chassis' && design.parts.some(p => p.kind === 'chassis')) {
        notify('Your machine already has its main chassis. Use beams to expand it.');
        return;
    } const n = design.parts.filter(p => p.kind === kind).length; const places: Record<PartKind, Vec3> = { chassis: [0, 0, 0], beam: [1.75, .25, 0], wheelSmall: [n % 2 ? -1.25 : 1.25, -.25, n % 4 < 2 ? -1.3 : 1.3], wheelLarge: [n % 2 ? -1.25 : 1.25, -.25, n % 4 < 2 ? -1.4 : 1.4], motor: [-.75, .5, 0], platform: [.25, .5, 0], wall: [n % 2 ? 1.5 : -1.25, .9, 0], pusher: [2, .1, 0] }; const p: Part = { id: uid(), kind, position: places[kind], rotation: 0 }; modify(d => ({ ...d, parts: [...d.parts, p] })); setSelectedId(p.id); }
    function updatePart(id: string, update: Partial<Part>) { modify(d => ({ ...d, parts: d.parts.map(p => p.id === id ? { ...p, ...update } : p) })); }
    function movePart(id: string, position: Vec3) { updatePart(id, { position: position.map((x, i) => Math.max(i === 1 ? -1.5 : i === 2 ? -3 : -4, Math.min(i === 1 ? 3.5 : i === 2 ? 3 : 4, Math.round(x * 4) / 4))) as Vec3 }); }
    function duplicate() { if (!selected)
        return; if (cost + PARTS[selected.kind].cost > currentSettings.budget) {
        notify('Duplicating this part would exceed the budget.');
        return;
    } if (selected.kind === 'chassis') {
        notify('Use beams to expand your chassis.');
        return;
    } const p = { ...selected, id: uid(), position: [selected.position[0], Math.min(3.5, selected.position[1] + .5), selected.position[2]] as Vec3 }; modify(d => ({ ...d, parts: [...d.parts, p] })); setSelectedId(p.id); }
    function remove() { if (!selected)
        return; modify(d => ({ ...d, parts: d.parts.filter(p => p.id !== selected.id) })); setSelectedId(null); }
    useEffect(() => { const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest('input,textarea,select') || modal)
        return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
    } if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        remove();
    } if (e.key.toLowerCase() === 'r' && selected)
        updatePart(selected.id, { rotation: (selected.rotation + 90) % 360 }); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [design, selectedId, history, future, modal, editable]);
    function tone(f = 660, duration = .12) { if (!sound)
        return; try {
        audioRef.current ??= new AudioContext();
        const a = audioRef.current, o = a.createOscillator(), g = a.createGain();
        o.connect(g);
        g.connect(a.destination);
        o.frequency.value = f;
        g.gain.setValueAtTime(.04, a.currentTime);
        g.gain.exponentialRampToValueAtTime(.001, a.currentTime + duration);
        o.start();
        o.stop(a.currentTime + duration);
    }
    catch { } }
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    async function liveRun(d: Design, options: {
        official?: boolean;
        hard?: boolean;
        count?: boolean;
        entryId?:string;
        resultId?:string;
    } = {}): Promise<RunResult> { cancelRef.current?.(); const runToken = ++runTokenRef.current; cancelRef.current = () => { runTokenRef.current++; setRunState('idle'); }; setView('run'); setTab('workshop'); setInspectedEntryId(options.entryId||null);setInspectDesign(cloneDesign(d)); setRunResult(null); setSnapshot(null); setCamera('follow'); setPaused(false); pauseRef.current = false; setSpeed(options.official ? officialSpeedRef.current : 1); speedRef.current = options.official ? officialSpeedRef.current : 1; if (options.count !== false) {
        setRunState('countdown');
        for (let i = 3; i > 0; i--) {
            setCountdown(i);
            tone(400 + i * 120);
            await wait(450);
            if (runToken !== runTokenRef.current)
                throw new Error('Run stopped.');
        }
    } if (runToken !== runTokenRef.current)
        throw new Error('Run stopped.'); const sim = createSimulation(d, { difficulty: options.hard ? 'hard' : 'standard', maxSeconds: currentSettings.runSeconds, budget: currentSettings.budget, courseVersion, record: true }); setRunState('running'); setSnapshot(sim.snapshot()); return await new Promise((resolve, reject) => { let last = performance.now(), acc = 0, raf = 0, ended = false; cancelRef.current = () => { if (ended)
        return; ended = true; cancelAnimationFrame(raf); sim.dispose(); setRunState('idle'); reject(new Error('Run stopped.')); }; function loop(t: number) { if (ended)
        return; const delta = Math.min((t - last) / 1000, .1); last = t; if (!pauseRef.current)
        acc += delta * speedRef.current; let snap = sim.snapshot(), steps = 0; while (acc >= 1 / 60 && !snap.done && steps < 240) {
        snap = sim.step();
        acc -= 1 / 60;
        steps++;
    } if(snap.done&&snap.result&&options.resultId)snap.result.id=options.resultId;setSnapshot(snap); if (snap.done && snap.result) {
        ended = true;
        cancelRef.current = null;
        setRunState('done');
        setRunResult(snap.result);
        setReplays(previous=>{
            const result=snap.result!,owner=options.official&&options.entryId?`${roomRef.current?.code}:${options.entryId}:${result.difficulty}`:undefined;
            const existing=owner?Object.entries(previous).find(([,item])=>item.owner===owner):undefined;
            if(existing&&compareResults(existing[1].result,result)<=0)return previous;
            const next={...previous};if(existing)delete next[existing[0]];
            next[result.id]={result,design:cloneDesign(d),...(owner?{owner}:{})};
            const practices=Object.keys(next).filter(id=>!next[id].owner);while(practices.length>20)delete next[practices.shift()!];
            let frames=Object.values(next).reduce((n,item)=>n+(item.result.frames?.length||0),0);
            for(const id of Object.keys(next)){if(frames<=20000&&Object.keys(next).length<=140)break;if(id===result.id)continue;frames-=next[id].result.frames?.length||0;delete next[id];}
            return next;
        });
        sim.dispose();
        tone(snap.result.success ? 880 : 260, .3);
        resolve(snap.result);
        return;
    } raf = requestAnimationFrame(loop); } raf = requestAnimationFrame(loop); }); }
    async function practiceRun() { if(locked||waitingForStart||entryArchived){notify(waitingForStart?'Your teacher will start the same build clock for everyone.':'Practice is closed for this round.');return;} if (!validation.valid) {
        notify(validation.errors[0]);
        return;
    } try {
        const r = await liveRun(design, { hard: difficulty === 'hard' });
        setPractice(p => [...p.slice(-19), cleanResult(r)]);
        notify(r.success ? `Delivered in ${r.time.toFixed(3)} seconds!` : `${Math.round(r.progress * 100)}% reached. ${r.reason}`);
    }
    catch (e) {
        if ((e as Error).message !== 'Run stopped.')
            notify((e as Error).message);
    } }
    function returnBuild() { if (batchRef.current) {
        notify('Finish or stop the official round first.');
        return;
    } cancelRef.current?.(); setRunState('idle'); setView('build'); setInspectDesign(null); setSnapshot(null); setRunResult(null); }
    function replay(id: string) { const item = Object.hasOwn(replays,id)?replays[id]:undefined; if (!item?.result?.frames?.length) {
        notify('Replay is available on the device that ran the simulation.');
        return;
    } cancelRef.current?.(); const r = item.result, frames = r.frames!; setInspectedEntryId(room?.entries.find(e=>item.owner===`${room.code}:${e.id}:${r.difficulty}`)?.id||null);setInspectDesign(cloneDesign(item.design)); setView('replay'); setTab('workshop'); setRunState('running'); setRunResult(r); setPaused(false); pauseRef.current = false; speedRef.current = 2; setSpeed(2); let elapsed = 0, last = performance.now(), i = 0, raf = 0; cancelRef.current = () => { cancelAnimationFrame(raf); setRunState('idle'); }; const loop = (t: number) => { if (!pauseRef.current)
        elapsed += (t - last) / 1000 * speedRef.current; last = t; while (i < frames.length - 1 && frames[i + 1].time <= elapsed)
        i++; setSnapshot(frames[i]); if (i >= frames.length - 1) {
        cancelRef.current = null;
        setRunState('done');
        return;
    } raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); }
    async function hostShared() { setPending(true); try {
        rosterRevision.current=-1;entryRevisions.current={};setEntryArchived(false);setRecoveryDraft(null);setEditingEntryId(null);setReflectionEntryId(null);setLocalArchivedEntries([]);localArchivedRef.current=[];
        const data = await api('/rooms', 'POST', { settings }, ''), r = acceptRoom(data);
        const hostedSession:Session={mode:'shared',role:'teacher',code:r.code,token:data.teacherToken};
        setSession(hostedSession);sessionRef.current=hostedSession;saveDeviceNow({session:hostedSession,room:compactRoomForDevice(r),editingEntryId:null,reflectionEntryId:null,recoveryDraft:null,localArchivedEntries:[]});
        setTab('tournament');
        setModal(null);
        notify('Room created. Share the code with your class.');
    }
    catch (e) {
        setNetworkError((e as Error).message);
        notify((e as Error).message);
    }
    finally {
        setPending(false);
    } }
    function hostLocal() { rosterRevision.current=-1;entryRevisions.current={};setEntryArchived(false);setRecoveryDraft(null);setEditingEntryId(null);setReflectionEntryId(null);setLocalArchivedEntries([]);localArchivedRef.current=[]; const r: Tournament = { courseVersion: COURSE_VERSION, id: uid(), code: `LOCAL-${Math.floor(1000 + Math.random() * 9000)}`, phase: 'lobby', settings: { ...settings }, deadline: null, entries: [], championId: null, tieIds: [], createdAt: Date.now() }; const localSession:Session={ mode: 'local', role: 'teacher', code: r.code };setRoom(r);roomRef.current=r;setSession(localSession);sessionRef.current=localSession;saveDeviceNow({session:localSession,room:r,editingEntryId:null,reflectionEntryId:null,recoveryDraft:null,localArchivedEntries:[]});setModal(null); setTab('tournament'); notify('Teacher-hosted tournament ready. Add or import student machines.'); }
    async function joinShared() { if (!nickname.trim() || !joinCode.trim()) {
        notify('Enter your nickname and the class code.');
        return;
    } setPending(true); try {
        rosterRevision.current=-1;entryRevisions.current={};setEntryArchived(false);setRecoveryDraft(null);setEditingEntryId(null);setReflectionEntryId(null);setLocalArchivedEntries([]);localArchivedRef.current=[];
        const code=joinCode.trim().toUpperCase(),playerName=nickname.trim(),attemptKey=`${STORE}-join-attempt`;
        let joinToken='';
        try{const previous=JSON.parse(localStorage.getItem(attemptKey)||'null');if(previous?.code===code&&previous?.nickname===playerName&&/^[0-9a-f]{64}$/.test(previous?.joinToken))joinToken=previous.joinToken;}catch{}
        if(!joinToken){joinToken=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');try{localStorage.setItem(attemptKey,JSON.stringify({code,nickname:playerName,joinToken}));}catch{}}
        const data = await api(`/rooms/${code}/join`, 'POST', { nickname: playerName, design, joinToken }, ''), r = acceptRoom(data);
        const joinedSession:Session={mode:'shared',role:'student',code:r.code,token:data.playerToken,playerId:data.playerId};
        setSession(joinedSession);sessionRef.current=joinedSession;
        const joinedEntry=r.entries.find(e=>e.id===data.playerId),joinedDesign=joinedEntry?.design||design;
        setDesign(cloneDesign(joinedDesign));designRef.current=joinedDesign;setHistory([]);setFuture([]);setSelectedId(null);setInspectDesign(null);setView('build');
        setReflections([0,1,2].map(i=>joinedEntry?.reflections[i]||''));
        if(saveDeviceNow({session:joinedSession,room:compactRoomForDevice(r),design:joinedDesign,reflections:[0,1,2].map(i=>joinedEntry?.reflections[i]||''),editingEntryId:null,reflectionEntryId:null,recoveryDraft:null})){try{localStorage.removeItem(`${STORE}-join-attempt`);}catch{}}
        setModal(null);
        notify(r.phase==='lobby'?`Joined ${r.code}. Everyone starts when your teacher opens the build clock.`:`Rejoined ${r.code}. Your classroom design is restored.`);
    }
    catch (e) {
        notify((e as Error).message);
    }
    finally {
        setPending(false);
    } }
    async function addEntry(name: string, d: Design, values: string[] = [], thumbnail?: string) { if (!roomRef.current || !isTeacher)
        throw new Error('Create a teacher tournament first.'); const v = validateDesign(d, roomRef.current.settings.budget, roomRef.current.courseVersion||LEGACY_COURSE_VERSION); if (!v.valid)
        throw new Error(v.errors[0]); thumbnail ||= renderMachineThumbnail(d,roomRef.current.courseVersion||LEGACY_COURSE_VERSION); if (session?.mode === 'shared') {
        await mutateSharedRoom(`/rooms/${session.code}/entries`, 'POST', { nickname: name, design: d, reflections: values, thumbnail },session);
    }
    else {
        const r = roomRef.current;
        if (!['lobby', 'building'].includes(r.phase)||r.correctionRound||r.deadline&&r.deadline<=Date.now())
            throw new Error('Entries are closed for this round.');
        if(r.entries.length>=100) throw new Error('This tournament has reached its 100-entry limit.');
        if (r.entries.some(e => e.nickname.toLowerCase() === name.toLowerCase()))
            throw new Error('Choose a different nickname for this entry.');
        const e: Entry = { id: uid(), nickname: name.slice(0, 30), design: cloneDesign(d), ready: true, results: [], reflections: values, thumbnail };
        const next = { ...r, entries: [...r.entries, e] };
        setRoom(next);
        roomRef.current = next;
    } }
    async function addSample() { const active=sessionRef.current;setPending(true);try {
        await addEntry(addName.trim() || `Builder ${((room?.entries.length || 0) + 1).toString().padStart(2, '0')}`, starterDesign(addPreset,courseVersion));
        setModal(null);
        setAddName('');
        notify('Machine added to the roster.');
    }
    catch (e) {
        if(isCurrentSession(active))notify((e as Error).message);
    } finally{setPending(false);} }
    async function ready() { if(locked||waitingForStart||entryArchived){notify(waitingForStart?'Wait for your teacher to start building.':'This round is locked.');return;} if (remoteSaveRef.current) {
        clearTimeout(remoteSaveRef.current);
        remoteSaveRef.current = null;
    } if (!validation.valid) {
        notify(validation.errors[0]);
        return;
    } if (session?.mode === 'shared' && (session.role === 'student' || editingEntryId)) {
        const active=session,id=editingEntryId||session.playerId!;readySavingRef.current=true;setPending(true);
        try {
            if(remoteSavingRef.current)await remoteSavingRef.current;
            if(!isCurrentSession(active)||(deviceStateRef.current?.editingEntryId||sessionRef.current?.playerId)!==id)throw new Error('Your classroom changed. Reopen the intended machine before submitting.');
            await ensureDraftRevision(active,id);
            if(!canSyncDraft({room:roomRef.current,session:active,entryId:id,now:Date.now()+clockOffset.current,archived:entryArchived}))throw new Error('The build window has closed. Your device draft is still saved.');
            const submitted=cloneDesign(designRef.current),submittedRevision=localEditRevision.current;
            const saved=await mutateSharedRoom(`/rooms/${active.code}/entries/${id}`, 'PUT', { design:submitted, ready: true, reflections:workshopReflections, thumbnail: renderMachineThumbnail(submitted,courseVersion),expectedRevision:entryRevisions.current[id]??rosterRevision.current },active);
            acknowledgeCurrentDraft(id,submittedRevision,saved);clearSaveFailure();
            notify('Your machine is ready. Keep improving it until designs lock.');
        }
        catch (e) {
            notify((e as Error).message);
        }
        finally {
            readySavingRef.current=false;setPending(false);setRemoteSaveEpoch(value=>value+1);
        }
        return;
    } if (room && isTeacher && editingEntryId) {
        const next = { ...room, entries: room.entries.map(e => e.id === editingEntryId ? { ...e, design: cloneDesign(design), ready: true, reflections:workshopReflections, thumbnail: renderMachineThumbnail(design,courseVersion) } : e) };
        setRoom(next);
        roomRef.current = next;
        setTab('tournament');
        notify('Updated machine saved to the roster.');
        return;
    } if (room && isTeacher) {
        try {
            await addEntry(nickname.trim() || 'Builder 01', design, workshopReflections, renderMachineThumbnail(design,courseVersion));
            setTab('tournament');
            notify('Your machine is in the roster.');
        }
        catch (e) {
            notify((e as Error).message);
        }
        return;
    } setModal('ready'); }
    function exportEntry() {
        const assessmentEntry=tab==='reflection'&&isTeacher&&reflectionEntryId?room?.entries.find(e=>e.id===reflectionEntryId):undefined;
        const exportedDesign=assessmentEntry?.design||inspectedEntry?.design||design,exportedName=assessmentEntry?.nickname||inspectedEntry?.nickname||(editingEntryId?displayNickname:nickname),exportedReflections=assessmentEntry?reflections:inspectedEntry?.reflections||workshopReflections;
        download(`${exportedDesign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'machine'}.machine.json`, JSON.stringify({ format: 'machine-champions-entry', version: 1, nickname:exportedName, design:exportedDesign, reflections:exportedReflections, prediction:assessmentEntry||inspectedEntry?undefined:prediction, practice:assessmentEntry||inspectedEntry?undefined:practice.map(cleanResult), notes:assessmentEntry||inspectedEntry?undefined:testNotes, exportedAt: new Date().toISOString() }, null, 2));notify('Machine and reflection exported.');
    }
    function openMachineImport(purpose:'draft'|'entries'|'reflections'){if(importBusyRef.current){notify('The current import is still running.');return;}importPurposeRef.current=purpose;if(importRef.current){importRef.current.multiple=purpose!=='draft';importRef.current.click();}}
    async function importFiles(files: FileList | null) { if (!files?.length||importBusyRef.current)
        return; const active=sessionRef.current,purpose=importPurposeRef.current,targetId=deviceStateRef.current?.editingEntryId||active?.playerId,chosen=Array.from(files).slice(0,purpose==='draft'?1:100);let imported = 0,failed=0;importBusyRef.current=true;setImportProgress({done:0,total:chosen.length,failed:0});try{for (const f of chosen) {
        try {
            if(!isCurrentSession(active))break;
            if (f.size > 500000)
                throw new Error('Choose a file smaller than 500 KB.');
            const parsed = JSON.parse(await f.text());
            if(!isCurrentSession(active))break;
            if(purpose==='draft'&&(deviceStateRef.current?.editingEntryId||sessionRef.current?.playerId)!==targetId)throw new Error('The selected machine changed. Import this draft again into the intended machine.');
            if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('Choose a machine export from Machine Champions.');
            const d=parsed.design||parsed;
            if(purpose==='reflections'){
                if(active?.role!=='teacher'||!roomRef.current)throw new Error('Open a teacher tournament before importing reflections.');
                const entry=roomRef.current.entries.find(e=>e.nickname.toLowerCase()===String(parsed.nickname||'').toLowerCase());
                if(!entry)throw new Error('This round is locked. Reflection updates must match an existing nickname.');
                if(!Array.isArray(parsed.reflections)||parsed.reflections.some((value:unknown)=>typeof value!=='string'))throw new Error('This file does not contain reflection responses.');
                const values=[0,1,2].map(i=>(parsed.reflections[i]||'').slice(0,1500));
                if(session?.mode==='shared')await mutateSharedRoom(`/rooms/${session.code}/entries/${entry.id}`,'PUT',{reflections:values},session);
                else {const next={...roomRef.current!,entries:roomRef.current!.entries.map(e=>e.id===entry.id?{...e,reflections:values}:e)};setRoom(next);roomRef.current=next;}
            } else if (purpose==='entries') {
                if(active?.role!=='teacher'||!roomRef.current)throw new Error('Open a teacher tournament before importing roster entries.');
                if(!['lobby','building'].includes(roomRef.current.phase)||roomRef.current.correctionRound||roomRef.current.deadline&&roomRef.current.deadline<=Date.now()+clockOffset.current)throw new Error('Roster imports are closed for this round.');
                await addEntry(String(parsed.nickname || f.name.replace(/\.machine\.json$/, '')).slice(0, 30), d, Array.isArray(parsed.reflections) ? parsed.reflections.slice(0, 3) : []);
            }
            else {
                if (!editable||!constructionOpenNow())
                    throw new Error('Your design is locked.');
                if(!isDesignDraft(d))throw new Error('The machine file has invalid parts or settings. Choose an exported machine draft.');
                modify(() => d);
                if (parsed.nickname && !session)
                    setNickname(String(parsed.nickname).slice(0, 30));
                if (Array.isArray(parsed.reflections))
                    {setReflections([0, 1, 2].map(i => typeof parsed.reflections[i]==='string'?parsed.reflections[i].slice(0,1500):''));if(isTeacher&&editingEntryId)setReflectionEntryId(editingEntryId);}
                if (typeof parsed.prediction === 'string')
                    setPrediction(parsed.prediction.slice(0, 1500));
                if (Array.isArray(parsed.practice)){
                    const importedPractice=parsed.practice.filter((r:unknown)=>isRunSummary(r)&&r.courseVersion===courseVersion).slice(-20).map(cleanResult);
                    setPractice(importedPractice);
                    const notes:Record<string,string>={};for(const result of importedPractice)if(typeof parsed.notes?.[result.id]==='string')notes[result.id]=parsed.notes[result.id].slice(0,1000);setTestNotes(notes);
                }
            }
            if(!isCurrentSession(active))break;
            imported++;
        }
        catch (e) {
            failed++;if(isCurrentSession(active))notify(`${f.name}: ${(e as Error).message}`);
        }
        setImportProgress({done:imported+failed,total:chosen.length,failed});
    } if (imported&&isCurrentSession(active))
        notify(`${imported} ${purpose==='reflections'?'reflection record':'machine'}${imported===1?'':'s'} imported.${failed?` ${failed} file${failed===1?'':'s'} could not be imported.`:''}`);
    }finally{importBusyRef.current=false;setImportProgress(null);if(importRef.current)importRef.current.value='';} }
    async function settleDraftBeforeChangingEntry(active:Session|null=sessionRef.current){
        const id=deviceStateRef.current?.editingEntryId||active?.playerId;
        if(active?.mode!=='shared'||!id)return;
        if(remoteSaveRef.current){clearTimeout(remoteSaveRef.current);remoteSaveRef.current=null;}
        readySavingRef.current=true;
        try{
            if(remoteSavingRef.current)await remoteSavingRef.current;
            if(!isCurrentSession(active))throw new Error('The classroom changed before this build could be saved.');
            if(!shouldSendCurrentDraft(designRef.current,roomRef.current?.entries.find(e=>e.id===id),{localIntent:localEditRevision.current>acknowledgedEditRevision.current}))return;
            await ensureDraftRevision(active,id);
            if(!canSyncDraft({room:roomRef.current,session:active,entryId:id,now:Date.now()+clockOffset.current,archived:entryArchived})){
                const recovered={design:cloneDesign(designRef.current),entryId:id,savedAt:Date.now()};setRecoveryDraft(recovered);saveDeviceNow({recoveryDraft:recovered});return;
            }
            const submitted=cloneDesign(designRef.current),revision=localEditRevision.current;
            const saved=await mutateSharedRoom(`/rooms/${active.code}/entries/${id}?compact=1`,'PUT',{design:submitted,ready:false,expectedRevision:entryRevisions.current[id]??rosterRevision.current},active);
            acknowledgeCurrentDraft(id,revision,saved);clearSaveFailure();saveDeviceNow({design:designRef.current,room:compactRoomForDevice(saved)});
            if(shouldSendCurrentDraft(designRef.current,roomRef.current?.entries.find(e=>e.id===id),{localIntent:localEditRevision.current>acknowledgedEditRevision.current}))throw new Error('A newer classroom update arrived. Keep this machine open until the current draft is synchronized.');
        }finally{readySavingRef.current=false;setRemoteSaveEpoch(value=>value+1);}
    }
    async function action(name: string) { if (!roomRef.current || !isTeacher)
        return; setPending(true); try {
        if (session?.mode === 'shared') {
            if(name==='lock'||name==='finals')await settleDraftBeforeChangingEntry(session);
            const r = await mutateSharedRoom(`/rooms/${session.code}/action`, 'POST', { action: name },session);
            if (r.championId) {
                lastChampion.current = r.championId;
                setModal('winner');
                tone(1040, .6);
            }
            return;
        }
        let r = roomRef.current;
        if (name === 'start') {
            if (r.phase !== 'lobby')
                throw new Error('A round has already started.');
            r = { ...r, phase: 'building', deadline: Date.now() + r.settings.minutes * 60000 };
        }
        if(name==='correction'){
            if(r.courseVersion!==COURSE_VERSION||r.phase!=='locked'||r.correctionRound||!r.entries.length||r.entries.some(e=>e.lockedAt||e.results.length))throw new Error('A correction round is only available once, when every design is invalid and no official attempt has run.');
            const begins=Date.now()+5000;r={...r,phase:'building',buildStartsAt:begins,deadline:begins+120000,correctionRound:1,correctionMinutes:2};
        }
        if (name === 'lock') {
            if (!['lobby', 'building'].includes(r.phase))
                throw new Error('Only the building phase can lock.');
            if (!r.entries.length)throw new Error('Add a machine first.');
            r = lockedRoom(r);
        }
        if (name === 'finals') {
            if (!['locked', 'sudden-prep'].includes(r.phase))
                throw new Error('Lock the machines first.');
            r = r.phase === 'sudden-prep' ? lockedRoom(r) : { ...r, phase: 'finals' };
        }
        if (name === 'sudden') {
            if (!r.tieIds.length)
                throw new Error('Complete standard finals first.');
            r = { ...r, phase: 'sudden-prep', deadline: Date.now() + 120000, drawSeed: uid(), entries: r.entries.map(e => r.tieIds.includes(e.id) ? { ...e, originalDesign: cloneDesign(e.design), ready: false } : e) };
        }
        if (name === 'finish') {
            const hard = r.phase === 'sudden-finals';
            if (!hard && r.phase !== 'finals')
                throw new Error('Run the finals first.');
            const eligible = r.entries.filter(e => e.lockedAt && (!hard || r.tieIds.includes(e.id)));
            if (!eligible.length)
                throw new Error('No locked entries.');
            if (eligible.some(e => e.results.filter(x => x.difficulty === (hard ? 'hard' : 'standard')).length < (hard ? 1 : 3)))
                throw new Error(hard ? 'Every finalist needs a hard-course run.' : 'Every locked machine needs three attempts.');
            const ties = getFirstPlaceTie(eligible, hard ? 'hard' : 'standard');
            if (ties.length === 1)
                r = { ...r, phase: 'finished', championId: ties[0], tieBreak: hard ? 'Sudden-death course' : undefined, deadline: null };
            else if (hard) {
                const draw = resolveSeededTie(ties, r.drawSeed || 'preannounced-classroom-draw');
                r = { ...r, phase: 'finished', championId: draw.championId, drawOrder: draw.order, tieBreak: `Visible draw after an exact sudden-death tie. Seed: ${draw.seed}`, deadline: null };
            }
            else {
                r = { ...r, tieIds: ties };
                notify('First place is tied. Begin sudden death.');
            }
        }
        setRoom(r);
        roomRef.current = r;
        if (r.championId) {
            lastChampion.current = r.championId;
            setModal('winner');
            tone(1040, .6);
        }
    }
    catch (e) {
        notify((e as Error).message);
    }
    finally {
        setPending(false);
    } }
    const outboxKey=(item:Pick<OfficialOutboxItem,'code'|'result'>)=>`${item.code}:${item.result.id}`;
    function refreshOfficialOutbox(){
        for(const [key,item] of memoryOutbox.current){const status=storeOfficialResult(item);if(status.conflict){memoryOutbox.current.delete(key);setNetworkError(status.error||'Another saved result already occupies this official attempt. The original result is preserved.');}else if(status.acknowledged){acknowledgedInTab.current.add(key);memoryOutbox.current.delete(key);}else if(status.durable)memoryOutbox.current.delete(key);}
        const journal=readOfficialJournal(),items=new Map<string,OfficialOutboxItem>();
        if(!journal.ok)for(const item of outboxRef.current)items.set(outboxKey(item),item);
        for(const item of journal.items)items.set(outboxKey(item),item);
        for(const [key,item] of memoryOutbox.current)items.set(key,item);
        for(const key of acknowledgedInTab.current)items.delete(key);
        const next=[...items.values()].sort((a,b)=>a.createdAt-b.createdAt);outboxRef.current=next;setOfficialOutbox(next);setOutboxDurable(journal.durable&&memoryOutbox.current.size===0);
        if(!journal.ok||memoryOutbox.current.size)setSaveLabel('Device saving needs attention. Download pending results.');
    }
    function queueOfficialResult(item:OfficialOutboxItem){
        const status=storeOfficialResult(item),key=outboxKey(item);
        if(status.conflict)throw new Error(status.error||'A different saved result already occupies this official attempt.');
        if(status.acknowledged){acknowledgedInTab.current.add(key);memoryOutbox.current.delete(key);}
        else if(!status.durable)memoryOutbox.current.set(key,item);
        refreshOfficialOutbox();
    }
    function acknowledgeOfficialResult(item:OfficialOutboxItem){
        removeOfficialResult(item.code,item.result.id);acknowledgedInTab.current.add(outboxKey(item));memoryOutbox.current.delete(outboxKey(item));refreshOfficialOutbox();
    }
    async function flushOfficialOutbox():Promise<Tournament|null>{
        if(outboxFlushRef.current)return outboxFlushRef.current;
        const active=sessionRef.current;
        if(active?.mode!=='shared'||active.role!=='teacher')return roomRef.current;
        refreshOfficialOutbox();
        const operation=(async()=>{
            setOutboxSending(true);
            try{
                for(const item of [...outboxRef.current].filter(row=>row.code===active.code)){
                    if(!isCurrentSession(active))throw new Error('Reopen the tournament to upload its saved official result.');
                    if(item.roomId&&item.roomId!==roomRef.current?.id)throw new Error('This pending result belongs to a different tournament. Open its matching backup to recover it.');
                    const data=await api(`/rooms/${active.code}/results`,'POST',{entryId:item.entryId,result:item.result},active.token);
                    acknowledgeOfficialResult(item);
                    if(!isCurrentSession(active))return null;
                    acceptRoom(data);
                }
                return roomRef.current;
            }finally{setOutboxSending(false);}
        })();
        outboxFlushRef.current=operation;
        try{return await operation;}finally{if(outboxFlushRef.current===operation)outboxFlushRef.current=null;}
    }
    async function retryOfficialResults(){const active=sessionRef.current;setPending(true);try{await flushOfficialOutbox();if(isCurrentSession(active))notify('Saved official results are recorded. Finals can continue.');}catch(error){if(isCurrentSession(active))setNetworkError((error as Error).message);}finally{setPending(false);}}
    async function officialResults(entryId:string,result:RunResult,frozenDesign:Design){
        if(sessionRef.current?.mode==='shared'){
            const code=sessionRef.current.code,entry=roomRef.current?.entries.find(row=>row.id===entryId);
            if(!entry)throw new Error('The locked entry could not be found.');
            if(!outboxRef.current.some(row=>row.code===code&&row.result.id===result.id))queueOfficialResult({code,roomId:roomRef.current?.id,entryId,result:cleanResult(result),design:cloneDesign(frozenDesign),createdAt:Date.now()});
            const uploaded=await flushOfficialOutbox();if(!uploaded||sessionRef.current?.code!==code)throw new Error('Run stopped.');return uploaded;
        }
        const current=roomRef.current!,next={...current,entries:current.entries.map(entry=>entry.id===entryId?{...entry,results:entry.results.some(old=>old.id===result.id)?entry.results:[...entry.results,cleanResult(result)]}:entry)};
        setRoom(next);roomRef.current=next;saveDeviceNow({room:compactRoomForDevice(next)});return next;
    }
    async function runFinals(onlyId?: string) { if (batchRef.current || !roomRef.current || !isTeacher)
        return; const active=sessionRef.current; if(outboxRef.current.some(item=>item.code===active?.code)){try{await flushOfficialOutbox();}catch(error){if(isCurrentSession(active))notify(`Upload the saved official result before another run. ${(error as Error).message}`);return;}} if(!isCurrentSession(active)||!roomRef.current)return;let r = roomRef.current; if (r.phase === 'locked') {
        await action('finals');
        if(!isCurrentSession(active)||!roomRef.current)return;r = roomRef.current;
    } if (!['finals', 'sudden-finals'].includes(r.phase)) {
        notify('Lock designs and start finals first.');
        return;
    } const hard = r.phase === 'sudden-finals', required = hard ? 1 : 3, entries = r.entries.filter(e => e.lockedAt && (!hard || r.tieIds.includes(e.id)) && (!onlyId || e.id === onlyId)), total = entries.reduce((s, e) => s + Math.max(0, required - e.results.filter(x => x.difficulty === (hard ? 'hard' : 'standard')).length), 0); if (!total) {
        notify('All runs recorded. Reveal the standings.');
        return;
    } batchRef.current = true; let completed = 0; try {
        for (const entry of entries) {
            const done = entry.results.filter(x => x.difficulty === (hard ? 'hard' : 'standard')).length;
            for (let i = done; i < required; i++) {
                if (!batchRef.current)
                    break;
                const latest=roomRef.current;if(!latest||latest.id!==r.id||latest.phase!==(hard?'sudden-finals':'finals')){batchRef.current=false;break;}
                const recorded=latest.entries.find(e=>e.id===entry.id)?.results.filter(result=>result.difficulty===(hard?'hard':'standard')).length||0;
                if(recorded>i){completed++;continue;}
                setFinalProgress({ name: entry.nickname, attempt: i + 1, total, completed });
                const resultId=await officialAttemptId({roomId:r.id,courseVersion:r.courseVersion||LEGACY_COURSE_VERSION,entryId:entry.id,difficulty:hard?'hard':'standard',slot:i+1});
                if(!batchRef.current||!isCurrentSession(active))break;
                const result = await liveRun(entry.design, { official: true, hard, count: completed === 0, entryId:entry.id,resultId });
                await officialResults(entry.id, result,entry.design);
                completed++;
                setFinalProgress({ name: entry.nickname, attempt: i + 1, total, completed });
                await wait(160);
            }
            if (!batchRef.current)
                break;
        }
        if (batchRef.current) {
            setTab('tournament');
            notify('Official runs recorded. Reveal the standings.');
        }
    }
    catch (e) {
        notify((e as Error).message === 'Run stopped.' ? 'Finals paused. Completed runs are saved.' : (e as Error).message);
    }
    finally {
        batchRef.current = false;
        setFinalProgress(null);
    } }
    function stopFinals() { batchRef.current = false; cancelRef.current?.(); setFinalProgress(null); setTab('tournament'); }
    async function saveReflections(){
        const active=sessionRef.current,entryId=isTeacher?reflectionEntryId:active?.playerId;
        try{
            if(active?.mode==='shared'&&entryId){const data=await api(`/rooms/${active.code}/entries/${entryId}`,'PUT',{reflections},active.token);if(!isCurrentSession(active))return;acceptRoom(data);notify('Reflection saved to the classroom assessment.');}
            else if(session?.mode==='local'&&room&&entryId){const next={...room,entries:room.entries.map(e=>e.id===entryId?{...e,reflections:[...reflections]}:e)};setRoom(next);roomRef.current=next;notify('Reflection attached to the student’s tournament entry.');}
            else notify('Reflection saved. Export your work to share with your teacher.');
        }catch(e){if(isCurrentSession(active))notify((e as Error).message);}
    }
    function selectReflection(id:string){setReflectionEntryId(id||null);const entry=room?.entries.find(e=>e.id===id);if(entry)setReflections([0,1,2].map(i=>entry.reflections[i]||''));}
    function leaveSession() { saveDeviceNow();setEntryArchived(false);rosterRevision.current=-1;entryRevisions.current={};clockOffset.current=0;setPresenter(false);cancelRef.current?.();batchRef.current=false;setRoom(null);roomRef.current=null;setSession(null);sessionRef.current=null;setEditingEntryId(null);setReflectionEntryId(null);setRecoveryDraft(null);setLocalArchivedEntries([]);localArchivedRef.current=[];setNetworkError('');setModal(null);setTab('workshop');setView('build');setRunState('idle');setInspectDesign(null);setFinalProgress(null);notify('Practice session opened. Your classroom work is saved separately.'); }
    function exportTournament() { if(!room)return;try{download(`machine-champions-${room.code}.json`, JSON.stringify(createTournamentBackup(room),null,2));notify('Tournament backup downloaded. It includes locked designs, results, and reflections.');}catch(error){notify((error as Error).message);} }
    async function previewRecovery(files:FileList|null){
        const file=files?.[0];if(!file)return;
        try{
            if(file.size>MAX_TOURNAMENT_BACKUP_BYTES)throw new Error('Choose a tournament backup smaller than 32 MB.');
            const parsed=JSON.parse(await file.text());
            if(parsed?.format===PENDING_RESULTS_BACKUP_FORMAT){
                if(!roomRef.current||!isTeacher)throw new Error('Open the matching tournament backup first, then import the pending results.');
                const merged=mergePendingResultsBackup(parsed,roomRef.current);
                setRecoveryPreview({room:merged.tournament,fileName:file.name,imported:merged.imported,duplicates:merged.duplicates});
            }else setRecoveryPreview({room:parseTournamentBackup(parsed),fileName:file.name});
            setModal('restore');
        }catch(error){notify(`${file.name}: ${(error as Error).message}`);}
        finally{if(recoveryImportRef.current)recoveryImportRef.current.value='';}
    }
    function restoreTournament(){
        if(!recoveryPreview)return;saveDeviceNow();cancelRef.current?.();batchRef.current=false;
        const recovered=recoveryPreview.room,recoveredSession:Session={mode:'local',role:'teacher',code:recovered.code};
        const recoveredDesign=cloneDesign(recovered.entries[0]?.design||starterDesign('scout',recovered.courseVersion||LEGACY_COURSE_VERSION));
        setRoom(recovered);roomRef.current=recovered;setSession(recoveredSession);sessionRef.current=recoveredSession;
        rosterRevision.current=-1;entryRevisions.current={};clockOffset.current=0;setEntryArchived(false);setRecoveryDraft(null);setLocalArchivedEntries([]);localArchivedRef.current=[];
        setDesign(recoveredDesign);designRef.current=recoveredDesign;setEditingEntryId(null);setReflectionEntryId(null);setReflections(['','','']);setInspectDesign(null);setSelectedId(null);setHistory([]);setFuture([]);setSnapshot(null);setFinalProgress(null);setRunResult(null);setRunState('idle');setView('build');setNetworkError('');setPresenter(false);setTab('tournament');setModal(null);setRecoveryPreview(null);
        saveDeviceNow({room:compactRoomForDevice(recovered),session:recoveredSession,design:recoveredDesign,editingEntryId:null,reflectionEntryId:null,recoveryDraft:null,localArchivedEntries:[],reflections:['','','']});
        notify('Recovered tournament opened on this teacher device. Its original timer, scores, and locked designs are preserved.');
    }
    async function openArchived(){
        const active=sessionRef.current;if(!active||active.role!=='teacher'||!roomRef.current)return;
        setModal('archived');setArchiveLoading(true);
        try{if(active.mode==='shared'){const data=await api(`/rooms/${active.code}/archived`,'GET',undefined,active.token);if(isCurrentSession(active))setArchivedRoster(data.entries);}
        else setArchivedRoster(localArchivedRef.current.map(e=>({id:e.id,nickname:e.nickname,machineName:e.design.name,archivedAt:e.archivedAt})));}
        catch(error){if(isCurrentSession(active))notify((error as Error).message);}
        finally{setArchiveLoading(false);}
    }
    async function removeRosterEntry(){
        const active=sessionRef.current,r=roomRef.current,id=removeEntryId;if(!active||active.role!=='teacher'||!r||!id)return;
        if(!['lobby','building'].includes(r.phase)||r.correctionRound||r.deadline&&r.deadline<=Date.now()){notify('The roster is fixed for this round.');return;}
        setPending(true);
        try{
            const entry=r.entries.find(e=>e.id===id);if(!entry)throw new Error('This entry is no longer on the active roster.');
            if(active.mode==='shared'){const data=await api(`/rooms/${r.code}/entries/${id}`,'DELETE',undefined,active.token);if(!isCurrentSession(active))return;acceptRoom(data);}
            else{if(localArchivedRef.current.length>=100)throw new Error('This device has 100 removed entries. Restore an entry before removing another.');const archived=[...localArchivedRef.current.filter(e=>e.id!==id),{...entry,archivedAt:Date.now()}],next={...r,entries:r.entries.filter(e=>e.id!==id)};setLocalArchivedEntries(archived);localArchivedRef.current=archived;setRoom(next);roomRef.current=next;saveDeviceNow({room:compactRoomForDevice(next),localArchivedEntries:archived});}
            if(editingEntryId===id)setEditingEntryId(null);if(reflectionEntryId===id)setReflectionEntryId(null);setRemoveEntryId(null);setModal(null);notify(`${entry.nickname} removed from the active roster. Use Removed entries to restore before designs lock.`);
        }catch(error){if(isCurrentSession(active))notify((error as Error).message);}finally{setPending(false);}
    }
    async function restoreRosterEntry(id:string){
        const active=sessionRef.current,r=roomRef.current;if(!active||active.role!=='teacher'||!r)return;setPending(true);
        try{
            if(!['lobby','building'].includes(r.phase)||r.correctionRound||r.deadline&&r.deadline<=Date.now())throw new Error('The roster is fixed for this round.');
            if(active.mode==='shared'){const data=await api(`/rooms/${r.code}/entries/${id}/restore`,'POST',{},active.token);if(!isCurrentSession(active))return;acceptRoom(data);}
            else{const entry=localArchivedRef.current.find(e=>e.id===id);if(!entry)throw new Error('This removed entry could not be found.');if(r.entries.length>=100)throw new Error('The active roster has reached its 100-entry limit.');if(r.entries.some(e=>e.nickname.toLowerCase()===entry.nickname.toLowerCase()))throw new Error('An active entry already uses this nickname.');const {archivedAt,...restored}=entry,archived=localArchivedRef.current.filter(e=>e.id!==id),next={...r,entries:[...r.entries,restored]};setLocalArchivedEntries(archived);localArchivedRef.current=archived;setRoom(next);roomRef.current=next;saveDeviceNow({room:compactRoomForDevice(next),localArchivedEntries:archived});}
            setArchivedRoster(rows=>rows.filter(e=>e.id!==id));notify('Entry restored with its saved machine.');
        }catch(error){if(isCurrentSession(active))notify((error as Error).message);}finally{setPending(false);}
    }
    async function editEntry(e: Entry) {
        if(pending||busy||batchRef.current)return;
        const active=sessionRef.current;setPending(true);
        try{
            await settleDraftBeforeChangingEntry(active);
            if(!isCurrentSession(active))return;
            const latest=roomRef.current?.entries.find(entry=>entry.id===e.id);if(!latest)throw new Error('That entry is no longer on the active roster.');
            const next=cloneDesign(latest.design);setEditingEntryId(latest.id);setReflectionEntryId(latest.id);setDesign(next);designRef.current=next;setReflections([0,1,2].map(i=>latest.reflections[i]||''));setInspectDesign(null);setTab('workshop');setView('build');setSnapshot(null);setRunState('idle');setSelectedId(null);setHistory([]);setFuture([]);notify(`Editing ${latest.nickname}’s machine. Changes save automatically.`);
        }catch(error){if(isCurrentSession(active))notify(`Save the current machine before switching. ${(error as Error).message}`);}finally{setPending(false);}
    }
    function inspect(e: Entry) { setInspectedEntryId(e.id);setInspectDesign(e.design); setTab('workshop'); setView('build'); setSnapshot(null); setRunState('idle'); setSelectedId(null); notify(`Viewing ${e.nickname}’s machine.`); }
    const visibleParts = (Object.entries(PARTS) as [
        PartKind,
        typeof PARTS[PartKind]
    ][]).filter(([, p]) => partFilter === 'All' || p.category === partFilter);
    const raceMode=view!=='build';
    function togglePresentation(){setPresenter(p=>!p);setMobilePanel(null);}
    function cycleSpeed(){const values=[1,2,4,8,16],next=values[(values.indexOf(speed)+1)%values.length];setSpeed(next);speedRef.current=next;if(batchRef.current){setOfficialSpeed(next);officialSpeedRef.current=next;}}
    const checkpointList=['Uphill ramp','Uneven ground','The gap','Movable barrier'];
    const phaseIndex=room?.phase==='finished'?3:room?.phase==='finals'||room?.phase==='sudden-finals'?2:room?.phase==='locked'?1:0;
    const officialDone=room?.entries.reduce((n,e)=>n+e.results.filter(r=>r.difficulty==='standard').length,0)||0;
    const rosterOpen=!!room&&isTeacher&&['lobby','building'].includes(room.phase)&&!room.correctionRound&&(!room.deadline||room.deadline>now);
    const correctionAvailable=!!room&&room.courseVersion===COURSE_VERSION&&room.phase==='locked'&&!room.correctionRound&&room.entries.length>0&&!room.entries.some(e=>e.lockedAt||e.results.length);
    const syncingEntry=room?.entries.find(e=>e.id===(editingEntryId||session?.playerId));
    const draftUnsynced=session?.mode==='shared'&&shouldSendCurrentDraft(design,syncingEntry,{localIntent:localEditRevision.current>acknowledgedEditRevision.current});
    const syncText=session?.mode!=='shared'?'Autosave on':saveError?'Build not synced':connectionState==='connecting'?'Connecting…':connectionState==='saving'?'Saving build…':connectionState==='offline'?'Reconnecting':draftUnsynced?'Changes waiting to sync':'Classroom synced';
    const canEditEntry=(entry:Entry)=>isTeacher&&!!room&&(['lobby','building'].includes(room.phase)||(room.phase==='sudden-prep'&&room.tieIds.includes(entry.id)));
    const renderCourse=()=> <ol className="course-stages">{checkpointList.map((label,i)=>{const passed=!!snapshot&&snapshot.progress*COURSE.finishX>=COURSE.checkpoints[i].x;return <li key={label} className={passed?'passed':''}><span className="checkpoint-number">{passed?<Check size={16}/>:String(i+1).padStart(2,'0')}</span><span>{label}</span><small>{COURSE.checkpoints[i].x} m</small></li>;})}<li className={snapshot&&snapshot.progress>=1?'passed finish-stage':'finish-stage'}><Flag size={18}/><span>Delivery zone</span><small>{COURSE.finishX} m</small></li></ol>;
    return <div className={`app-shell ${presenter?'presentation-mode':''} ${tab==='workshop'?'workspace-shell':''}`}>
      <input ref={importRef} type="file" accept=".json" multiple hidden onChange={e=>importFiles(e.target.files)}/>
      <input ref={recoveryImportRef} type="file" accept=".json" hidden onChange={e=>previewRecovery(e.target.files)}/>
      <a className="skip-link" href="#main-content">Skip to game</a>
      <header className="topbar">
        <button className="brand" onClick={()=>{setTab('workshop');if(!busy)returnBuild();}} aria-label="Machine Champions workshop"><span className="brand-mark"><Wrench size={24}/></span><span className="brand-words">Machine<span>Champions<span className="brand-dot">.</span></span></span></button>
        <nav className="main-nav" aria-label="Main navigation">
          <button onClick={()=>setTab('workshop')} className={tab==='workshop'?'active':''} aria-current={tab==='workshop'?'page':undefined}><Wrench size={18}/><span>Workshop</span></button>
          <button onClick={()=>setTab('tournament')} className={tab==='tournament'?'active':''} aria-current={tab==='tournament'?'page':undefined}><Trophy size={18}/><span>Tournament</span>{!!room?.entries.length&&<span className="nav-count">{room.entries.length}</span>}</button>
          <button onClick={()=>setTab('reflection')} className={tab==='reflection'?'active':''} aria-current={tab==='reflection'?'page':undefined}><BookOpen size={18}/><span>Reflection</span></button>
        </nav>
        <div className="top-actions">
          <button className="help-button" onClick={()=>setModal('rules')}><CircleHelp size={19}/><span>Rules</span></button>
          <button className="class-button" onClick={()=>setModal(session?'teacher':'classroom')}><Users size={18}/><span>{session?.mode==='shared'?session.code:session?'Teacher room':'Classroom'}</span><ChevronDown size={15}/></button>
          <button className="icon-button presentation-toggle" onClick={togglePresentation} aria-label={presenter?'Exit presentation view':'Open presentation view'} title="Presentation view">{presenter?<Minimize2 size={19}/>:<Monitor size={19}/>}</button>
        </div>
      </header>
      <div className="session-strip">
        <div className="phase-label"><span className={`status-pip ${room?.phase==='finished'?'gold':''}`}/><strong>{room?phaseText[room.phase]:'Practice arena'}</strong><span className="session-description">{session?.mode==='shared'?`${room?.settings.teams?'Team':'Individual'} competition`:session?.mode==='local'?'File submissions · teacher device':'Build. Test. Compete.'}</span></div>
        <div className="session-right"><span className={`sync-state ${saveError?'offline':draftUnsynced?'saving':connectionState}`} title={saveError||networkError||saveLabel}>{session?.mode==='shared'?(connectionState==='offline'||saveError?<WifiOff size={14}/>:<Wifi size={14}/>):<Save size={14}/>}<span>{syncText}</span></span><button className={`phase-clock ${room?.deadline&&remaining<60?'urgent':''}`} onClick={()=>setModal(room?'teacher':'classroom')}><Timer size={17}/><strong>{fmtTime(remaining)}</strong><span>{room?.deadline?'remaining':room?(room.phase==='lobby'?'build period':'build closed'):'default build time'}</span></button></div>
      </div>
      {entryArchived&&session?.role==='student'&&<div className="network-alert" role="status"><Users size={18}/><span>Your teacher removed this entry from the active roster. Your design is saved. Ask your teacher to restore it before designs lock.</span><button onClick={exportEntry}>Export machine</button></div>}
      {waitingForStart&&<div className="class-start-banner" role="status"><Timer size={24}/><div><strong>{room?.buildStartsAt&&room.buildStartsAt>now?`Building starts in ${Math.ceil((room.buildStartsAt-now)/1000)}…`:'Your place on the grid is ready.'}</strong><span>{room?.phase==='lobby'?'Wait for your teacher. Everyone gets the same starting machine and the same build time.':'The whole classroom starts together. Get ready to build.'}</span></div><span className="start-budget">{currentSettings.budget}<small>build points</small></span></div>}
      {recoveryDraft&&<div className="recovery-notice" role="status"><Save size={18}/><span>Your unsynced draft is preserved separately. Official runs use the design locked by the classroom.</span><button onClick={()=>download('recovered-machine.machine.json',JSON.stringify({format:'machine-champions-entry',version:1,nickname,design:recoveryDraft.design,reflections,exportedAt:new Date().toISOString()},null,2))}>Download draft</button><button className="icon-button" aria-label="Dismiss draft recovery notice" onClick={()=>setRecoveryDraft(null)}><X size={16}/></button></div>}
      {officialOutbox.some(item=>item.code===session?.code)&&<div className="outbox-banner" role="status"><Save size={18}/><span><strong>{officialOutbox.filter(item=>item.code===session?.code).length} official result{officialOutbox.filter(item=>item.code===session?.code).length===1?'':'s'} {outboxDurable?'saved on this device.':'waiting in this tab.'}</strong> {outboxDurable?'Upload before another attempt.':'Keep this tab open or download a backup until uploading succeeds.'}</span><button className="secondary-button" disabled={outboxSending||pending} onClick={retryOfficialResults}>{outboxSending?'Uploading…':'Retry upload'}</button><button className="subtle-button" onClick={()=>download('machine-champions-pending-results.json',JSON.stringify({format:'machine-champions-pending-results',version:1,roomId:room?.id,code:session?.code,runs:officialOutbox.filter(item=>item.code===session?.code)},null,2))}><Download size={16}/>Backup</button></div>}
      {finalProgress&&<div className="finals-progress"><span className="live-badge">Official run</span><strong>{finalProgress.name}</strong><span>Attempt {finalProgress.attempt} of {difficulty==='hard'?1:3}</span><progress value={finalProgress.completed} max={Math.max(1,finalProgress.total)} aria-label="Official attempts completed"/><span className="finals-completion">{finalProgress.completed}/{finalProgress.total} recorded</span><button onClick={stopFinals}><Pause size={16}/>Pause finals</button></div>}
      {importProgress&&<div className="import-progress" role="status"><Upload size={18}/><strong>Importing classroom files</strong><progress value={importProgress.done} max={importProgress.total} aria-label="Files processed"/><span>{importProgress.done} / {importProgress.total}{importProgress.failed?` · ${importProgress.failed} skipped`:''}</span></div>}
      {networkError&&<div role="alert" className="network-alert"><WifiOff size={18}/><span>{networkError}</span><button onClick={exportEntry}>Export a backup</button></div>}
      {saveError&&<div role="alert" className="network-alert save-error"><Save size={18}/><span><strong>Your latest build has not reached the classroom.</strong> {saveError} {failedDraftRef.current?.permanent?'Retry after resolving the error.':'A retry is scheduled while building is open.'}</span><button disabled={locked||waitingForStart||entryArchived||pending} onClick={retryDraftSave}>Retry save</button><button onClick={exportEntry}>Export draft</button></div>}
      {tab==='workshop'&&<main id="main-content" className={`workshop ${raceMode?'racing':''} mobile-panel-${mobilePanel||'none'}`}>
        <aside className={`parts-panel ${finalProgress?'live-standings':''}`}>
          <div className="panel-heading"><h2>{finalProgress?'Live standings':raceMode?'Course briefing':'Parts inventory'}</h2><button className="icon-button mobile-panel-close" aria-label="Close parts panel" onClick={()=>setMobilePanel(null)}><X size={18}/></button>{finalProgress?<Trophy size={20}/>:raceMode?<Flag size={20}/>:<Layers3 size={20}/>}</div>
          {finalProgress?<><p className="panel-caption">Best official attempt wins.</p><ol ref={liveBoardRef} className="live-board">{standings.map((entry,i)=><li key={entry.id} className={entry.nickname===finalProgress.name?'currently-racing':''}><span className="live-place">{i+1}</span><div><strong>{entry.nickname}</strong><span>{entry.design.name}</span><b>{scoreText(displayedResult(entry))}</b></div>{entry.nickname===finalProgress.name&&<span className="racing-indicator" aria-label="Currently racing"/>}</li>)}</ol><p className="live-rules">Finished deliveries lead. Then time, cargo progress, and build cost.</p></>:raceMode?<><p className="panel-caption">One cargo. Four obstacles.<br/>Everything depends on your build.</p>{renderCourse()}<div className="race-rule-card"><ShieldCheck size={23}/><strong>Hold for one second</strong><p>Both cargo and main body must stay inside the finish zone.</p></div><div className="race-rule-card"><Timer size={23}/><strong>{currentSettings.runSeconds} seconds</strong><p>Automatic driving. Identical starting conditions.</p></div><button className="subtle-button full" onClick={()=>setModal('rules')}>Read all competition rules<ArrowUpRight size={17}/></button></>:<>
            <p className="panel-caption">Add a part. Make it work.</p>
            <div className="part-tabs" role="group" aria-label="Part category">{['All','Structure','Motion','Cargo'].map(category=><button key={category} aria-pressed={partFilter===category} className={partFilter===category?'active':''} onClick={()=>setPartFilter(category)}>{category}</button>)}</div>
            <div className="parts-list">{visibleParts.map(([kind,part])=><button key={kind} className="part-card" disabled={!editable||!!inspectDesign} onClick={()=>{addPart(kind);setMobilePanel('details');}} title={part.description}><PartGlyph kind={kind}/><span className="part-copy"><strong>{part.label}</strong><span>{part.cost} points <i>·</i> {part.mass} kg</span></span><Plus className="part-add" size={17}/></button>)}</div>
            <div className={`budget-card ${displayCost>currentSettings.budget?'over-budget':''}`}><div><span>Build points</span><strong>{currentSettings.budget-displayCost}<small> left</small></strong></div><Meter value={displayCost} max={currentSettings.budget}/><p>{displayCost} used of {currentSettings.budget} · same budget for everyone</p></div>
            <div className="inventory-actions"><button className="subtle-button" onClick={()=>setModal('reset')} disabled={!editable||!!inspectDesign}><Plus size={16}/>New build</button><button className="subtle-button" onClick={()=>setModal('help')}><CircleHelp size={16}/>Controls</button></div>
          </>}
        </aside>
        <section className="build-center">
          <div className="workspace-heading"><div><span className="eyebrow">{finalProgress?'Championship arena':view==='replay'?'Recorded simulation':raceMode?'Test circuit':'Engineering bay'}</span><h1>{finalProgress?finalProgress.name:raceMode?shownDesign.name:'Build your champion.'}</h1></div><div className="workspace-tabs" role="group" aria-label="Workshop view"><button className={view==='build'?'active':''} onClick={returnBuild} disabled={!!finalProgress}><Wrench size={16}/>Build</button><button className={raceMode?'active':''} disabled={!editable||!!inspectDesign||!validation.valid} onClick={practiceRun}><Flag size={16}/>Test</button></div></div>
          <div className={`viewport ${raceMode?'track-view':'build-view'}`}>
            <Scene design={shownDesign} selectedId={view==='build'&&!inspectDesign?selectedId:null} onSelect={id=>{if(!inspectDesign)setSelectedId(id);}} onMove={editable&&!inspectDesign?(id,pos)=>movePart(id,pos):undefined} mode={view} snapshot={snapshot} quality={settings.graphics} camera={camera} difficulty={difficulty} courseVersion={courseVersion} overlayRegions={raceMode?[{left:0,top:75,width:455,height:155},{left:0,top:0,width:260,height:70}]:[{left:0,top:0,width:260,height:105}]} invalidIds={[...displayValidation.disconnected,...(displayValidation.invalidParts||[])]} onReady={api=>{sceneApi.current=api;}}/>
            <div className="viewport-top"><div className="machine-tag"><span className="machine-color" style={{background:shownDesign.color}}/><div><strong>{shownDesign.name||'Untitled machine'}</strong><span>{shownDesign.parts.length} parts <b>·</b> {engineering.totalMass.toFixed(1)} kg</span></div></div><div className="viewport-tools"><button className="icon-button" aria-label="Reset camera" title="Reset camera" onClick={()=>sceneApi.current?.resetCamera()}><RotateCcw size={18}/></button><button className={`icon-button ${camera==='overview'?'selected':''}`} aria-label="Toggle overview camera" title="Overview camera" onClick={()=>setCamera(c=>c==='follow'?'overview':'follow')}><Eye size={18}/></button><button className="icon-button" aria-label={sound?'Mute sound':'Enable sound'} onClick={()=>setSound(!sound)}>{sound?<Volume2 size={18}/>:<VolumeX size={18}/>}</button><button className="icon-button" aria-label="Graphics settings" title="Graphics settings" onClick={()=>setModal('teacher')}><Settings2 size={18}/></button></div></div>
            {!raceMode&&<><div className="build-label"><span className="status-pip"/>Snap grid<span>0.25 m</span></div><div className="viewport-instruction"><Move3D size={16}/><span>Drag parts to move <b>·</b> Drag floor to orbit <b>·</b> Scroll to zoom</span></div>{!shownDesign.parts.length&&<div className="empty-bay"><Box size={44}/><h2>Your next idea starts here.</h2><p>Add a chassis from the parts inventory.</p><button className="primary-button" onClick={()=>addPart('chassis')} disabled={!editable}><Plus size={18}/>Add chassis · 18 points</button></div>}</>}
            {raceMode&&snapshot&&<div className="race-hud"><div><span>{view==='replay'?'Recorded time':'Elapsed time'}</span><strong>{snapshot.time.toFixed(2)}<small>s</small></strong></div><div><span>Cargo progress</span><strong>{Math.min(100,snapshot.progress*100).toFixed(1)}<small>%</small></strong></div><div className="playback-stat"><span>Playback</span><button onClick={cycleSpeed} title="Changes viewing speed, not physics">{speed}×<ChevronDown size={17}/></button></div></div>}
            {raceMode&&snapshot&&<div className="track-progress" aria-label={`Cargo reached ${Math.round(snapshot.progress*100)} percent of the course`}><div className="track-progress-line"><span style={{width:`${Math.min(100,snapshot.progress*100)}%`}}/>{COURSE.checkpoints.map((cp,i)=><span className={`track-checkpoint ${snapshot.progress*COURSE.finishX>=cp.x?'passed':''}`} key={cp.x} style={{left:`${cp.x/COURSE.finishX*100}%`}} title={checkpointList[i]}>{i+1}</span>)}<Flag className="track-finish" size={20}/></div></div>}
            {runState==='countdown'&&<div className="countdown-overlay"><span>{finalProgress?`Official attempt ${finalProgress.attempt}`:'Practice run'}</span><strong key={countdown}>{countdown}</strong><span>Build tested. Limits challenged.</span></div>}
            {raceMode&&runState==='done'&&runResult&&<div className={`run-outcome ${runResult.success?'success':'failure'}`}><span className="outcome-symbol">{runResult.success?<Flag size={27}/>:<Wrench size={27}/>}</span><div><span className="eyebrow">{view==='replay'?'Replay complete':finalProgress?'Official attempt':'Practice result'}</span><strong>{runResult.success?'Cargo delivered.':'A new chance to improve.'}</strong><p>{runResult.success?`${runResult.time.toFixed(3)} seconds · cargo and body held for 1 second`:`${runResult.distance.toFixed(3)} m cargo progress · ${(runResult.progress*100).toFixed(2)}% · ${runResult.reason}`}</p></div>{!finalProgress&&<div className="outcome-actions"><button className="primary-button" onClick={returnBuild}><Wrench size={17}/>Refine build</button>{view!=='replay'&&<button className="subtle-button" onClick={()=>replay(runResult.id)}><Play size={16}/>Replay</button>}</div>}</div>}
            {busy&&raceMode&&runState!=='countdown'&&<div className="race-controls"><button onClick={()=>{pauseRef.current=!paused;setPaused(!paused);}}>{paused?<Play size={18}/>:<Pause size={18}/>} {paused?'Resume':'Pause'}</button><button onClick={()=>finalProgress?stopFinals():returnBuild()}><RotateCcw size={17}/>{finalProgress?'Stop after saved runs':'Return to build'}</button></div>}
            {inspectDesign&&!raceMode&&<div className="inspection-label"><LockKeyhole size={16}/>Tournament machine<button onClick={()=>{setInspectDesign(null);setSelectedId(null);}}>Return to my build</button></div>}
          </div>
          <div className="build-bottom-bar"><div className="edit-tools"><button className="mobile-parts-button" aria-label="Open parts inventory" onClick={()=>setMobilePanel('parts')}><Layers3 size={20}/></button><button aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.length||!editable||!!inspectDesign} onClick={undo}><Undo2 size={19}/></button><button aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!future.length||!editable||!!inspectDesign} onClick={redo}><Redo2 size={19}/></button><span/><button aria-label="Rotate selected part" title="Rotate (R)" disabled={!selected||!editable||!!inspectDesign} onClick={()=>selected&&updatePart(selected.id,{rotation:(selected.rotation+90)%360})}><RotateCw size={19}/></button><button aria-label="Duplicate selected part" title="Duplicate selected part" disabled={!selected||!editable||!!inspectDesign} onClick={duplicate}><Copy size={18}/></button><button aria-label="Delete selected part" title="Delete selected part" disabled={!selected||!editable||!!inspectDesign} onClick={remove}><Trash2 size={18}/></button><button className="mobile-details-button" aria-label="Open machine details" onClick={()=>setMobilePanel('details')}><SlidersHorizontal size={19}/></button></div><span className="autosave"><CheckCircle2 size={15}/>{saveLabel}</span>{raceMode?<button className="secondary-button" disabled={!!finalProgress} onClick={returnBuild}><Wrench size={18}/>Back to build</button>:<button className="test-button" disabled={!editable||!!inspectDesign||!validation.valid} onClick={practiceRun}><Play size={19} fill="currentColor"/>Test machine<ArrowRight size={19}/></button>}</div>
          <div className="challenge-strip"><Package size={19}/><span>Deliver the cargo. Beat the clock.</span>{lastPractice?<button onClick={()=>setTab('reflection')}>Last test: <strong>{scoreText(lastPractice)}</strong><ChevronRight size={16}/></button>:<button onClick={()=>setModal('rules')}>How to win<ArrowUpRight size={16}/></button>}</div>
        </section>
        <aside className="details-panel"><div className="panel-heading"><h2>{selected&&!inspectDesign?'Part inspector':'Your machine'}</h2><button className="icon-button mobile-panel-close" aria-label="Close machine details" onClick={()=>setMobilePanel(null)}><X size={18}/></button>{selected&&!inspectDesign?<button className="icon-button" aria-label="Deselect part" onClick={()=>setSelectedId(null)}><X size={17}/></button>:<Wrench size={20}/>}</div>
          <div className="details-scroll">
            {selected&&!inspectDesign?<div className="inspector"><div className="inspector-part"><PartGlyph kind={selected.kind}/><div><strong>{PARTS[selected.kind].label}</strong><p>{PARTS[selected.kind].cost} points · {PARTS[selected.kind].mass} kg</p></div></div><p className="muted-small">{PARTS[selected.kind].description}</p><span className="field-label">Position in meters</span>{(['X','Y','Z'] as const).map((axis,i)=><div className="axis-control" key={axis}><span className={`axis-${axis}`}>{axis}</span><button aria-label={`Move ${axis} minus`} disabled={!editable} onClick={()=>{const pos=[...selected.position] as Vec3;pos[i]-=.25;movePart(selected.id,pos);}}><Minus size={15}/></button><input aria-label={`${axis} position`} type="number" step="0.25" value={selected.position[i]} disabled={!editable} onChange={e=>{const pos=[...selected.position] as Vec3;pos[i]=Number(e.target.value);movePart(selected.id,pos);}}/><button aria-label={`Move ${axis} plus`} disabled={!editable} onClick={()=>{const pos=[...selected.position] as Vec3;pos[i]+=.25;movePart(selected.id,pos);}}><Plus size={15}/></button></div>)}<button className="secondary-button full" disabled={!editable} onClick={()=>updatePart(selected.id,{rotation:(selected.rotation+90)%360})}><RotateCw size={16}/>Rotate 90°<span className="button-detail">{selected.rotation}°</span></button></div>:<div className="machine-fields"><label>Machine name<input value={shownDesign.name} maxLength={48} disabled={!editable||!!inspectDesign} onChange={e=>modify(d=>({...d,name:e.target.value}))}/></label><label>Builder nickname<input value={displayNickname} maxLength={30} disabled={!!session} onChange={e=>setNickname(e.target.value)}/></label><div className="color-row"><span>Machine color</span><div>{[['#ff6b35','Orange'],['#43a5a3','Teal'],['#6f80d5','Indigo'],['#c8f75a','Lime'],['#d76482','Rose']].map(([color,label])=><button key={color} style={{background:color}} className={shownDesign.color===color?'chosen':''} disabled={!editable||!!inspectDesign} aria-label={`${label} machine color`} aria-pressed={shownDesign.color===color} onClick={()=>modify(d=>({...d,color}))}>{shownDesign.color===color&&<Check size={15}/>}</button>)}</div></div></div>}
            <div className="power-control"><div><Zap size={18}/><span>Motor power</span><strong>{Math.round(shownDesign.power*100)}%</strong></div><input aria-label="Motor power" type="range" min="20" max="100" step="5" value={shownDesign.power*100} disabled={!editable||!!inspectDesign} onChange={e=>modify(d=>({...d,power:Number(e.target.value)/100}))}/><div className="range-labels"><span>Control</span><span>Speed</span></div></div>
            <div className="engineering-metrics"><div><span>Mass</span><strong>{engineering.totalMass.toFixed(1)}<small> kg</small></strong></div><div><span>Drive force</span><strong>{engineering.driveForce.toFixed(0)}<small> N</small></strong></div><div><span>Wheel track</span><strong>{engineering.trackWidth.toFixed(2)}<small> m</small></strong></div><div><span>Cargo mode</span><strong>{engineering.cargoMode==='carry'?'Carry':'Push'}</strong></div></div>
            <details className="parts-outline"><summary><Layers3 size={17}/>Parts on machine<span>{shownDesign.parts.length}</span></summary><ul>{shownDesign.parts.map((part,i)=><li key={part.id}><button className={selectedId===part.id?'active':''} onClick={()=>!inspectDesign&&setSelectedId(part.id)} disabled={!!inspectDesign}><span>{PARTS[part.kind].label}</span><small>{i+1}</small></button></li>)}</ul></details>
            <div className={`build-health ${displayValidation.valid?'valid':'invalid'}`}><span>{displayValidation.valid?<ShieldCheck size={20}/>:<AlertTriangle size={20}/>}</span><div><strong>{displayValidation.valid?(waitingForStart?'Waiting for the start':locked?'Design locked':'Ready for a test'):'Build needs attention'}</strong><p>{displayValidation.valid?(waitingForStart?'Your teacher starts the shared clock.':locked?'This official design is preserved.':'Connected, powered, within budget.'):displayValidation.errors[0]}</p>{displayValidation.errors.length>1&&<details><summary>{displayValidation.errors.length-1} more issue{displayValidation.errors.length>2?'s':''}</summary><ul>{displayValidation.errors.slice(1).map(error=><li key={error}>{error}</li>)}</ul></details>}</div></div>
            {!!displayValidation.warnings.length&&<p className="design-advice"><CircleHelp size={16}/>{displayValidation.warnings[0]}</p>}
          </div>
          <div className="details-bottom"><button className="ready-button" disabled={!editable||!validation.valid||!!inspectDesign} onClick={ready}>{currentEntry?.ready?<CheckCircle2 size={19}/>:<Flag size={19}/>}Ready for finals<ChevronRight size={18}/></button><div className="file-tools"><button onClick={exportEntry}><Download size={16}/>Export</button><button disabled={!editable||!!inspectDesign} onClick={()=>openMachineImport('draft')}><Upload size={16}/>Import</button><button onClick={()=>setTab('reflection')}><BookOpen size={16}/>Notes</button></div></div>
        </aside>
      </main>}
      {tab==='tournament'&&<main id="main-content" className="tournament-page">
        <div className="page-intro"><div><span className="eyebrow">{room?'Competition control':'The championship starts here'}</span><h1>Many machines. <em>One champion.</em></h1><p>{room?phaseText[room.phase]:'Bring your best engineering to the starting line.'}</p></div><button className="secondary-button" onClick={()=>setModal('rules')}><ShieldCheck size={19}/>Fair play rules</button></div>
        {!room?<section className="empty-tournament"><div className="empty-icon"><Trophy size={56}/></div><h2>Build something worth racing.</h2><p>Join a shared classroom or host a tournament for up to 100 competitors. Every machine gets the same challenge.</p><div><button className="primary-button" onClick={()=>setModal('classroom')}><Users size={19}/>Create or join a classroom</button><button className="secondary-button" onClick={()=>setTab('workshop')}><Wrench size={18}/>Keep building</button></div><button className="subtle-button recovery-entry-button" onClick={()=>recoveryImportRef.current?.click()}><Upload size={17}/>Restore a tournament backup</button><div className="competition-facts"><span><strong>100</strong>build points</span><span><strong>20 min</strong>default build time</span><span><strong>3</strong>official attempts</span><span><strong>1</strong>champion</span></div></section>:<>
          <section className="tournament-summary"><div className="room-identity"><span>{session?.mode==='shared'?'Share this classroom code':'Teacher-hosted mode'}</span>{session?.mode==='shared'?<strong className="room-code">{room.code}<button className="icon-button" aria-label="Copy room code" onClick={()=>navigator.clipboard?.writeText(room.code).then(()=>notify('Room code copied. Share the site link too.')).catch(()=>notify(`Room code: ${room.code}`))}><Copy size={18}/></button></strong>:<strong>File submissions</strong>}<small>{session?.mode==='shared'?'Students open the site and join with this code.':'Import student machine files on this device.'}</small>{session?.mode==='shared'&&<a className="join-link" href={`?join=${room.code}`} target="_blank" rel="noreferrer">Open student join page<ArrowUpRight size={14}/></a>}</div><div><span>Competitors</span><strong>{room.entries.length}<small> / 100</small></strong></div><div><span>Ready to race</span><strong>{readyCount}<small> / {room.entries.length}</small></strong></div><div><span>Build budget</span><strong>{room.settings.budget}<small> pts</small></strong></div><div><span>Official attempts</span><strong>{officialDone}<small> / {room.entries.filter(e=>e.lockedAt).length*3||room.entries.length*3}</small></strong></div></section>
          <ol className="tournament-phases">{['Build & practice','Lock designs','Official finals','One champion'].map((label,i)=><li key={label} className={i===phaseIndex?'active':i<phaseIndex?'complete':''}><span>{i<phaseIndex?<Check size={18}/>:i+1}</span><strong>{label}</strong>{i<3&&<ChevronRight size={17}/>}</li>)}</ol>
          {isTeacher&&<section className="teacher-actions"><div className="teacher-action-left"><ShieldCheck size={20}/><div><strong>Teacher controls</strong><span>{room.phase==='lobby'?'Gather entries, then start the shared build period.':room.phase==='building'?'Students can keep revising until the clock ends.':room.phase==='locked'?'Every valid saved machine is locked. Ready for official runs.':room.phase==='finished'?'Export the record and collect the engineering reflections.':'Official scoring uses the preserved designs.'}</span></div></div><div className="action-wrap">
            {['lobby','building'].includes(room.phase)&&<>{!room.correctionRound&&<><button className="secondary-button" onClick={()=>setModal('add')} disabled={pending}><Plus size={17}/>Add machine</button><button className="secondary-button" onClick={()=>openMachineImport('entries')} disabled={pending||!!importProgress}><Upload size={17}/>Import entries</button></>}{room.phase==='lobby'?<button className="primary-button" disabled={pending||(session?.mode==='shared'&&!room.entries.length)} onClick={()=>action('start')}><Timer size={18}/>Start build timer</button>:<button className="primary-button" disabled={pending||!room.entries.length} onClick={()=>action('lock')}><LockKeyhole size={18}/>Lock designs</button>}{room.phase==='lobby'&&session?.mode==='local'&&room.entries.length>0&&<button className="subtle-button" onClick={()=>action('lock')} disabled={pending}>Lock imported designs</button>}</>}
            {['locked','finals','sudden-finals'].includes(room.phase)&&<><button className="primary-button" disabled={pending||!!finalProgress||!room.entries.some(e=>e.lockedAt)} onClick={()=>runFinals()}><Play size={18}/>Run {room.phase==='sudden-finals'?'sudden-death':'official'} finals</button>{room.phase!=='locked'&&<button className="secondary-button" disabled={pending||!!finalProgress} onClick={()=>action('finish')}><Trophy size={18}/>Reveal standings</button>}</>}
            {room.phase==='sudden-prep'&&<button className="primary-button" disabled={pending} onClick={()=>action('finals')}><LockKeyhole size={18}/>Lock finalists & start</button>}
            {room.phase==='finished'&&<button className="primary-button" onClick={()=>setModal('winner')}><Trophy size={18}/>Show champion</button>}
          </div></section>}
          {room.phase==='locked'&&!room.entries.some(e=>e.lockedAt)&&<section className="tie-banner correction-banner"><Wrench size={28}/><div><h2>Every machine needs a repair.</h2><p>{correctionAvailable?'No design qualified before the clock ended. One equal two-minute correction round is available for this same roster.':'No design qualified after the correction round. Start a fresh tournament to give the class a new challenge.'}</p></div>{isTeacher&&correctionAvailable&&<button className="primary-button" disabled={pending} onClick={()=>action('correction')}>Open correction round<ArrowRight size={18}/></button>}</section>}
          {!!room.tieIds.length&&room.phase!=='finished'&&<section className="tie-banner"><Zap size={28}/><div><h2>{room.phase==='sudden-prep'?'Two minutes. One more chance.':'First place needs a decider.'}</h2><p>{room.tieIds.map(id=>room.entries.find(e=>e.id===id)?.nickname).join(' · ')} advance to the harder course. Equal preparation, equal resources, one attempt each.</p>{room.drawSeed&&<p className="draw-seed">Preannounced draw seed: <code>{room.drawSeed}</code></p>}</div>{isTeacher&&room.phase==='finals'&&<button className="primary-button" onClick={()=>action('sudden')} disabled={pending}>Begin sudden death<ArrowRight size={18}/></button>}</section>}
          {champion&&<section className="champion-banner"><Trophy size={48}/><div><span className="eyebrow">Tournament champion</span><h2>{champion.nickname}</h2><p>{champion.design.name} · {scoreText(displayedResult(champion))}</p></div><button className="primary-button" onClick={()=>setModal('winner')}>The winning machine<ArrowRight size={18}/></button></section>}
          <section className="leaderboard"><div className="leaderboard-heading"><div><h2>{['lobby','building'].includes(room.phase)?'Starting lineup':'Official standings'}</h2><span>{room.entries.length} {room.settings.teams?'teams':'builders'} · best valid attempt counts</span></div><div className="roster-tools"><label className="roster-search"><Search size={18}/><input aria-label="Search competitors" placeholder="Find a builder or machine" value={rosterSearch} onChange={e=>setRosterSearch(e.target.value)}/></label><select aria-label="Filter roster" value={rosterFilter} onChange={e=>setRosterFilter(e.target.value as typeof rosterFilter)}><option value="all">Everyone</option><option value="ready">Ready</option><option value="building">Still building</option></select></div></div>
            <div className="table-scroll"><table><thead><tr><th scope="col">Place</th><th scope="col">Builder & machine</th><th scope="col">Build cost</th><th scope="col">Status</th><th scope="col">Best result</th><th scope="col">Attempts</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead><tbody>{roster.map(entry=>{const best=displayedResult(entry),replayId=availableReplay(entry),place=standings.indexOf(entry)+1,round=hardStandings&&room.tieIds.includes(entry.id)?'hard':'standard',runs=entry.results.filter(r=>r.difficulty===round),number=round==='hard'?(courseVersion===LEGACY_COURSE_VERSION?Math.max(1,runs.length):1):3;return <tr key={entry.id} className={entry.id===room.championId?'champion-row':''}><td><span className={`rank ${place===1&&best?'rank-first':''}`}>{entry.id===room.championId?<Trophy size={23}/>:best?String(place).padStart(2,'0'):'—'}</span></td><td><div className="entry-identity"><MachineThumbnail design={entry.design} courseVersion={courseVersion} src={entry.thumbnail} alt={`${entry.design.name} machine`}/><div><strong>{entry.nickname}</strong><span>{entry.design.name}</span></div></div></td><td>{costOf(entry.design)}<small> pts</small></td><td><span className={`status-tag ${best?.success?'delivered':entry.lockedAt?'locked':entry.ready?'ready':!['lobby','building','sudden-prep'].includes(room.phase)?'excluded':'building'}`}>{best?.success?'Delivered':entry.lockedAt?'Locked':!['lobby','building','sudden-prep'].includes(room.phase)?'Not qualified':entry.ready?'Ready':'Building'}</span></td><td className="result-cell"><strong>{scoreText(best)}</strong>{best&&!best.success&&<Meter value={best.progress*100}/>}</td><td><div className="attempt-dots" aria-label={`${runs.length} of ${number} attempts recorded`}>{Array.from({length:number},(_,n)=><span key={n} className={runs[n]?.success?'success':runs[n]?'attempted':''} title={runs[n]?scoreText(runs[n]):'Not run'}>{runs[n]?.success?<Check size={14}/>:n+1}</span>)}</div></td><td><div className="row-actions">{rosterOpen&&<button className="icon-button remove-entry-button" aria-label={`Remove ${entry.nickname} from roster`} disabled={pending} onClick={()=>{setRemoveEntryId(entry.id);setModal('remove-entry');}}><Trash2 size={16}/></button>}{canEditEntry(entry)&&<button className="icon-button" aria-label={`Edit ${entry.nickname} machine`} onClick={()=>editEntry(entry)}><Wrench size={18}/></button>}<button className="icon-button" aria-label={`Inspect ${entry.nickname} machine`} onClick={()=>inspect(entry)}><Eye size={18}/></button>{replayId&&<button className="icon-button" aria-label={`Replay ${entry.nickname} run`} onClick={()=>replay(replayId)}><Play size={18}/></button>}{isTeacher&&!!entry.lockedAt&&['finals','sudden-finals','locked'].includes(room.phase)&&<button className="icon-button" aria-label={`Run ${entry.nickname} finals`} onClick={()=>runFinals(entry.id)} disabled={!!finalProgress||runs.length>=number}><Flag size={18}/></button>}</div></td></tr>;})}</tbody></table>{!roster.length&&<div className="table-empty"><Box size={42}/><h3>{room.entries.length?'No matching competitors.':'The starting grid is open.'}</h3><p>{room.entries.length?'Try a different name or clear the filter.':session?.mode==='shared'?'Share the site link and classroom code, or import student machine files.':'Import student machines or add sample entries to rehearse the tournament.'}</p>{isTeacher&&!room.entries.length&&<button className="secondary-button" onClick={()=>setModal('add')}><Plus size={17}/>Add the first machine</button>}</div>}</div>
          </section>
          <div className="tournament-bottom"><p><ShieldCheck size={18}/>{session?.mode==='shared'?'Shared classroom · official runs controlled by the teacher':'Teacher-hosted · scoring and records saved on this device'}</p><div><button className="secondary-button" onClick={exportTournament}><Download size={17}/>Export tournament</button>{isTeacher&&<button className="secondary-button" disabled={pending||!!finalProgress} onClick={()=>recoveryImportRef.current?.click()}><Upload size={17}/>Restore backup</button>}{rosterOpen&&<button className="secondary-button" onClick={openArchived}><Undo2 size={17}/>Removed entries</button>}{isTeacher&&<button className="secondary-button" onClick={()=>openMachineImport('reflections')} disabled={!!importProgress}><Upload size={17}/>Import reflections</button>}<button className="secondary-button" onClick={()=>setModal('report')}><BookOpen size={17}/>Assessment report</button></div></div>
        </>}
      </main>}
      {tab==='reflection'&&<main id="main-content" className="reflection-page"><div className="page-intro"><div><span className="eyebrow">The engineering behind your machine</span><h1>Test. Learn. <em>Come back stronger.</em></h1><p>Your reasoning matters. Use the evidence from your runs to explain it.</p></div><button className="secondary-button" onClick={()=>setTab('workshop')}><Wrench size={18}/>Back to workshop</button></div><div className="reflection-grid"><section className="reflection-form">{isTeacher&&room&&<label className="assessment-select"><strong>Student assessment</strong><select aria-label="Assessment student" value={reflectionEntryId||''} onChange={e=>selectReflection(e.target.value)}><option value="">My practice notebook</option>{room.entries.map(entry=><option key={entry.id} value={entry.id}>{entry.nickname} · {entry.design.name}</option>)}</select></label>}<details className="prediction"><summary><CircleHelp size={18}/>Before you test: make a prediction</summary><label><span>What do you predict your machine will do?</span><textarea value={prediction} onChange={e=>setPrediction(e.target.value)} placeholder="I think a wider wheel track will help on the rough ground because…" maxLength={1500}/></label></details>{['What design choice helped your machine most?','What evidence from testing influenced your changes?','What would you change to beat the winning machine?'].map((question,i)=><label className="reflection-question" key={question}><span className="question-number">0{i+1}</span><span className="question-content"><strong>{question}</strong><textarea value={reflections[i]||''} onChange={e=>setReflections(values=>values.map((v,j)=>j===i?e.target.value:v))} maxLength={1500} placeholder={['Connect one choice to a specific benefit.','Name a measured result and the change it led to.','Propose a change, predict its effect, and explain how you would test it.'][i]}/><small>{(reflections[i]||'').length}/1500</small></span></label>)}<div className="reflection-actions"><button className="primary-button" onClick={saveReflections}><Save size={18}/>{session?.role==='student'?'Submit reflection':'Save reflection'}</button><button className="secondary-button" onClick={exportEntry}><Download size={18}/>Export my work</button></div><p className="assessment-note"><ShieldCheck size={16}/>The champion is ranked by performance. Your teacher assesses this reasoning separately.</p></section><aside className="test-log"><div className="panel-heading"><h2>Testing evidence</h2><span>{practice.length} runs</span></div><p>Practice observations for your explanation.</p>{!practice.length?<div className="notebook-empty"><Gauge size={46}/><h3>Give your idea a test.</h3><p>Times, progress, and observations will appear here.</p><button className="secondary-button" onClick={()=>setTab('workshop')}>Go to workshop<ArrowRight size={17}/></button></div>:practice.slice().reverse().map((result,i)=><article className="test-entry" key={result.id}><header><strong>Test {practice.length-i}</strong><span className={result.success?'success-text':''}>{scoreText(result)}</span></header><Meter value={result.progress*100}/><p>{result.reason}</p><div>{result.events.slice(-3).map((event,j)=><span key={j}>{event}</span>)}</div><label className="sr-only" htmlFor={`note-${result.id}`}>Observation for test {practice.length-i}</label><textarea id={`note-${result.id}`} placeholder="What happened? What will you change?" value={testNotes[result.id]||''} maxLength={1000} onChange={e=>setTestNotes(notes=>({...notes,[result.id]:e.target.value}))}/>{Object.hasOwn(replays,result.id)&&replays[result.id]?.result?.frames?.length&&<button className="subtle-button" onClick={()=>replay(result.id)}><Play size={15}/>Replay this test</button>}</article>)}</aside></div></main>}
      <footer className="app-footer"><span>Machine Champions <b>·</b> Build. Test. Compete.</span><div><button onClick={()=>setModal('rules')}>Rules</button><button onClick={()=>setModal('help')}>Controls</button><a href={offline?'#teacher-guide':'/teacher-guide'} target={offline?undefined:'_blank'} rel="noreferrer">Teacher guide<ArrowUpRight size={13}/></a>{!offline&&<><a href="/machine-champions-offline.html" download>Offline game<Download size={13}/></a><a href="/machine-champions-source.zip" download>Source<Download size={13}/></a></>}</div></footer>
      {toast&&<div className="toast" role="status"><CheckCircle2 size={20}/><p>{toast}</p><button aria-label="Dismiss notification" onClick={()=>setToast('')}><X size={18}/></button></div>}
  {/* MODALS */}
  {modal==='restore'&&recoveryPreview&&<ModalShell title="Bring your tournament back." subtitle={recoveryPreview.fileName} onClose={()=>setModal(null)}><div className="recovery-summary"><ShieldCheck size={32}/><h3>Backup checked and ready</h3><p>{recoveryPreview.room.entries.length} competitors · {phaseText[recoveryPreview.room.phase]}</p><div className="settings-facts"><span>Recorded attempts<strong>{recoveryPreview.room.entries.reduce((n,e)=>n+e.results.length,0)}</strong></span><span>Build budget<strong>{recoveryPreview.room.settings.budget} points</strong></span></div>{recoveryPreview.imported!==undefined&&<p>{recoveryPreview.imported} saved attempt{recoveryPreview.imported===1?'':'s'} recovered. {recoveryPreview.duplicates||0} already recorded.</p>}<p>This opens a teacher-hosted copy on this device. It keeps the original designs, timer, official scores, and reflections.</p>{recoveryPreview.room.deadline&&<p className="recovery-deadline">{recoveryPreview.room.deadline<=Date.now()?'The saved deadline has passed. Designs will lock when this backup opens.':'The original deadline continues. Restoring does not restart the clock.'}</p>}<p className="fine-print">Shared classroom entries stay on their server. Continue this recovered competition from the teacher device.</p></div><button className="primary-button full" onClick={restoreTournament}><RotateCcw size={18}/>Open recovered tournament</button><button className="subtle-button full" onClick={()=>setModal(null)}>Keep current tournament</button></ModalShell>}
  {modal==='remove-entry'&&room&&<ModalShell title="Remove this entry from the grid?" subtitle={room.entries.find(e=>e.id===removeEntryId)?.nickname} onClose={()=>setModal(null)}><p className="modal-body-copy">The machine will be kept in Removed entries. You can restore it before designs lock. Its student can keep their device copy.</p><button className="secondary-button full danger" disabled={pending} onClick={removeRosterEntry}><Trash2 size={18}/>{pending?'Removing…':'Remove from active roster'}</button><button className="subtle-button full" disabled={pending} onClick={()=>setModal(null)}>Keep on the roster</button></ModalShell>}
  {modal==='archived'&&<ModalShell title="Removed entries" subtitle="Restore a saved machine before designs lock." onClose={()=>setModal(null)}><div className="archived-list">{archiveLoading?<p>Loading saved entries…</p>:!archivedRoster.length?<div className="archived-empty"><Users size={38}/><h3>No removed entries.</h3><p>Machines removed from this roster will appear here.</p></div>:archivedRoster.map(entry=><article key={entry.id}><div><strong>{entry.nickname}</strong><span>{entry.machineName}</span></div><button className="secondary-button" disabled={pending||!rosterOpen} onClick={()=>restoreRosterEntry(entry.id)}><Undo2 size={16}/>Restore</button></article>)}</div>{!rosterOpen&&<p className="fine-print">The roster is fixed for the current round.</p>}</ModalShell>}
  {modal==='welcome'&&<ModalShell title="Build. Test. Take the title." subtitle="Welcome to Machine Champions." wide onClose={()=>setModal(null)}><p className="welcome-lead">Build a machine that moves its cargo through four obstacles. Test your idea, improve it, and race for one championship.</p><div className="welcome-rules"><span>{currentSettings.budget} build points</span><span>Same parts & cargo</span><span>Equal build time</span><span>Three official attempts</span><span>One champion</span></div><div className="rules-tie"><Trophy size={25}/><div><h3>Engineering decides the race.</h3><p>Finished deliveries lead, then fastest time. Unfinished runs use cargo progress. Lower cost breaks a tie, then sudden death. An exact final tie uses a visible, preannounced draw.</p></div></div><div className="welcome-actions"><button className="primary-button" onClick={()=>setModal('rules')}>Enter the build bay<ArrowRight size={18}/></button><button className="secondary-button" onClick={()=>setModal('classroom')}><Users size={18}/>Join or host a classroom</button></div><p className="welcome-note">{offline?'Portable edition: build here, then export your machine to your teacher.':'Practice on your own, or join a shared class of up to 100 competitors.'}</p></ModalShell>}

  {modal === 'classroom' && <ModalShell title="Bring your class to the starting line." subtitle="Create a shared room, join your teacher, or run everything from one teacher device." onClose={() => setModal(null)} wide><div className="room-modal-grid"><section><span className="modal-icon"><Users size={25}/></span><h3>I’m the teacher</h3><p>Choose your format and start a fair competition.</p><div className="inline-fields"><label>Build time<input type="number" min="1" max="120" value={settings.minutes} onChange={e => setSettings(s => ({ ...s, minutes: Math.max(1, Math.min(120, Number(e.target.value) || 1)) }))}/><small>minutes</small></label><label>Build budget<input type="number" min="70" max="250" value={settings.budget} onChange={e => setSettings(s => ({ ...s, budget: Math.max(70, Math.min(250, Number(e.target.value) || 100)) }))}/><small>points</small></label></div><label className="toggle-label"><input type="checkbox" checked={settings.teams} onChange={e => setSettings(s => ({ ...s, teams: e.target.checked }))}/>Compete in teams</label><button className="primary-button full" onClick={hostShared} disabled={pending||offline}>{pending ? 'Creating room…' : 'Create shared classroom'}<Users size={17}/></button><button className="secondary-button full" onClick={hostLocal} disabled={pending}>Use teacher-hosted mode</button><button className="subtle-button full" disabled={pending} onClick={()=>recoveryImportRef.current?.click()}><Upload size={16}/>Restore a tournament backup</button><p className="fine-print">Teacher-hosted mode uses exported student files. It works without a shared server.</p></section><section><span className="modal-icon teal"><Flag size={25}/></span><h3>I’m a builder</h3><p>Your teacher has a code. Enter it here to join.</p><label>Nickname or team name<input maxLength={30} value={nickname} onChange={e => setNickname(e.target.value)} placeholder="Your builder name"/></label><label>Classroom code<input className="code-input" maxLength={12} value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} placeholder="ABC234"/></label><button className="primary-button teal-button full" onClick={joinShared} disabled={pending||offline}>Join the competition<Flag size={17}/></button><button className="subtle-button full" onClick={() => setModal(null)}>Keep practicing on this device</button></section></div>{offline&&<p className="fine-print">Portable edition: use teacher-hosted mode and exchange machine files. Shared classroom rooms are available in the hosted edition.</p>}{networkError && <p className="error-box">{networkError}</p>}</ModalShell>}
  {modal === 'rules' && <ModalShell title="One course. One champion." subtitle="Know the rules before the clock starts." onClose={() => setModal(null)} wide><div className="rules-grid"><section><span className="rule-badge"><Box size={23}/></span><h3>Build within your budget</h3><p>Everyone gets the same parts, cargo, course, and time. Shared classes begin with a common starter after a five-second countdown. The default budget is 100 points.</p></section><section><span className="rule-badge teal"><Timer size={23}/></span><h3>Test, improve, then lock</h3><p>Practice as much as you like during build time. When time expires, your saved valid design locks. Each machine gets three official attempts.</p></section><section><span className="rule-badge gold"><Flag size={23}/></span><h3>Deliver the cargo</h3><p>Move your cargo and main body into the finish zone and stay there for one second. Carry or push the cargo. Stay inside the course boundaries.</p></section><section><span className="rule-badge purple"><Trophy size={23}/></span><h3>Claim the top spot</h3><p>Finishers outrank non-finishers. Your fastest finish counts. If nobody finishes, furthest cargo progress wins. Lower build cost breaks a tie.</p></section></div><div className="rules-tie"><Zap size={22}/><div><h3>Still tied? Sudden death.</h3><p>Tied leaders face a harder course after equal preparation time. If results and cost are still exactly tied, a visible draw selects one champion. Its seed is published before the sudden-death round.</p></div></div><p className="fine-print">If every submitted design is invalid, the teacher may open one equal two-minute correction round for the same roster before any official run. Competition standings measure performance. Your teacher assesses reasoning separately. Faster playback changes viewing speed, not the fixed-step physics.</p><button className="primary-button full" onClick={() => setModal(null)}>Let’s build something great</button></ModalShell>}
  {modal === 'teacher' && <ModalShell title={isTeacher ? 'Your tournament controls' : 'Your classroom'} subtitle={room ? `${room.code} · ${phaseText[room.phase]}` : 'Set up your next competition.'} onClose={() => setModal(null)}><div className="teacher-settings">{isTeacher&&<label>Official playback speed<select value={officialSpeed} onChange={e=>{const value=Number(e.target.value);setOfficialSpeed(value);officialSpeedRef.current=value;}}><option value="1">1× · live demonstration</option><option value="2">2× · focused viewing</option><option value="4">4× · classroom pace</option><option value="8">8× · faster tournament</option><option value="16">16× · large roster</option></select></label>}<label>Graphics quality<select value={settings.graphics} onChange={e => setSettings(s => ({ ...s, graphics: e.target.value as 'low' | 'high' }))}><option value="high">High · soft shadows</option><option value="low">Low · school laptop friendly</option></select></label>{room && <><div className="settings-facts"><span>Build time<strong>{room.settings.minutes} minutes</strong></span><span>Budget<strong>{room.settings.budget} points</strong></span><span>Attempt limit<strong>{room.settings.runSeconds} seconds</strong></span><span>Format<strong>{room.settings.teams ? 'Teams' : 'Individuals'}</strong></span></div><p className="fine-print">Room rules stay fixed once created so everyone competes under the same conditions.</p></>}<button className="secondary-button full" onClick={() => { setModal(null); setTab('tournament'); }}><Trophy size={17}/>Open tournament</button>{isTeacher&&<><button className="secondary-button full" onClick={exportTournament}><Download size={17}/>Export results and designs</button><button className="secondary-button full" disabled={pending||!!finalProgress} onClick={()=>recoveryImportRef.current?.click()}><Upload size={17}/>Restore a tournament backup</button>{rosterOpen&&<button className="secondary-button full" onClick={openArchived}><Undo2 size={17}/>Removed entries</button>}</>}<button className="subtle-button full danger" disabled={pending||!!finalProgress} onClick={leaveSession}><LogOut size={16}/>Leave room and return to practice</button><p className="fine-print">Export a teacher-hosted tournament before leaving to keep its results. Shared rooms remain on the server.</p></div></ModalShell>}
  {modal === 'ready' && <ModalShell title="Your machine is ready for the grid." subtitle="Send your design to your teacher or create a tournament here." onClose={() => setModal(null)}><div className="ready-summary"><ShieldCheck size={38}/><h3>{design.name}</h3><p>{cost} build points · {design.parts.length} connected parts</p></div><button className="primary-button full" onClick={() => { exportEntry(); setModal(null); }}><Download size={18}/>Export machine for my teacher</button><button className="secondary-button full" onClick={() => setModal('classroom')}><Users size={18}/>Join or create a classroom</button></ModalShell>}
  {modal === 'add' && <ModalShell title="Add a machine to the lineup." subtitle="Use a sample to try the tournament, or import a student’s design." onClose={() => setModal(null)}><label>Builder nickname<input value={addName} maxLength={30} onChange={e => setAddName(e.target.value)} placeholder={`Builder ${((room?.entries.length || 0) + 1).toString().padStart(2, '0')}`}/></label><div className="preset-picker">{(['scout', 'hauler', 'ram'] as const).map(v => <button className={addPreset === v ? 'active' : ''} onClick={() => setAddPreset(v)} key={v}><Box size={29}/><strong>{v === 'scout' ? 'Trail Scout' : v === 'hauler' ? 'Summit Hauler' : 'Cargo Ram'}</strong><span>{costOf(starterDesign(v,courseVersion))} points · {v === 'scout' ? 'Carry · compact chassis' : v === 'hauler' ? 'Carry · large wheels' : 'Push · beam guides'}</span></button>)}</div><button className="primary-button full" onClick={addSample}><Plus size={17}/>Add sample entry</button><button className="secondary-button full" onClick={() => { setModal(null); openMachineImport('entries'); }}><Upload size={17}/>Import student machines</button></ModalShell>}
  {modal === 'help' && <ModalShell title="A little know-how goes a long way." subtitle="Build with your mouse, trackpad, and a few simple controls." onClose={() => setModal(null)}><div className="control-list"><div><span>Click a part in the tray</span><strong>Add it to your machine</strong></div><div><span>Click a part on your machine</span><strong>Select and inspect</strong></div><div><span>Drag a selected part</span><strong>Snap along the floor grid</strong></div><div><span>X / Y / Z controls</span><strong>Move precisely; Y changes height</strong></div><div><span>Drag empty space · scroll</span><strong>Orbit · zoom</strong></div><div><kbd>R</kbd><strong>Rotate selected part 90°</strong></div><div><kbd>Delete</kbd><strong>Remove selected part</strong></div><div><kbd>Ctrl / ⌘ + Z</kbd><strong>Undo; add Shift to redo</strong></div></div><div className="help-tip"><Sparkles size={20}/><p>Try widening the wheelbase or lowering the cargo before adding power. Test one change at a time and write down what happened.</p></div><button className="primary-button full" onClick={() => setModal(null)}>Back to the workshop</button></ModalShell>}
  {modal === 'reset' && <ModalShell title="Start with a fresh idea." subtitle="Your current machine can be recovered with Undo." onClose={() => setModal(null)}><div className="preset-picker">{(['scout', 'hauler', 'ram'] as const).map(v => <button key={v} onClick={() => { modify(() => starterDesign(v,courseVersion)); setSelectedId(null); setModal(null); }}><Box size={32}/><strong>{v === 'scout' ? 'Trail Scout' : v === 'hauler' ? 'Summit Hauler' : 'Cargo Ram'}</strong><span>{costOf(starterDesign(v,courseVersion))} points</span></button>)}</div><button className="secondary-button full" onClick={() => { modify(() => emptyDesign()); setSelectedId(null); setModal(null); }}><Plus size={17}/>Start with an empty build bay</button></ModalShell>}
  {modal === 'winner' && champion && room && <ModalShell title="Championship result." onClose={()=>setModal(null)} wide><ChampionReveal champion={champion} room={room} standings={standings} courseVersion={courseVersion} onReplay={availableReplay(champion)?()=>{setModal(null);replay(availableReplay(champion)!);}:undefined} onInspect={()=>{setModal(null);inspect(champion);}} onStandings={()=>{setModal(null);setTab('tournament');}}/></ModalShell>}
  {modal === 'report' && room && <ModalShell title="The engineering behind the result." subtitle="Performance determines the champion. Evidence and reasoning support assessment." onClose={() => setModal(null)} wide><div className="report-toolbar"><button className="primary-button" onClick={() => window.print()}><BookOpen size={17}/>Print report</button><button className="secondary-button" onClick={exportTournament}><Download size={17}/>Download all evidence</button></div><div className="print-report"><h3>Machine Champions · {room.code}</h3><p>{room.entries.length} entries · {room.settings.budget} point budget · {room.settings.minutes} minute build period</p>{standings.map((e, i) => <article key={e.id}><h3>{i + 1}. {e.nickname} — {e.design.name}</h3><p>{costOf(e.design)} build points · {scoreText(displayedResult(e))}</p><div className="report-runs">{e.results.map((r, n) => <span key={r.id}>Run {n + 1}: {scoreText(r)} ({r.difficulty})</span>)}</div>{['Design choice', 'Testing evidence', 'Next improvement'].map((q, n) => <p key={q}><strong>{q}: </strong>{e.reflections[n] || 'Awaiting student reflection.'}</p>)}<div className="rubric-line">Teacher assessment: Design reasoning ___ · Testing evidence ___ · Improvement and next step ___</div></article>)}</div></ModalShell>}
 </div>;
}
