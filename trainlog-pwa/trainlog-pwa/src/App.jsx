import { useState, useEffect, useCallback, useRef } from "react";

// ─── Storage ──────────────────────────────────────────────────────────────────
const SK = "trainlog_v4";
const DEF = {
  exercises:[], workouts:[], activeWorkout:null,
  dailyLogs:{}, weightLogs:[], measurements:[],
  calorieBudget:2200, templates:[], darkMode:true,
};
function loadState(){try{const r=localStorage.getItem(SK);return r?{...DEF,...JSON.parse(r)}:DEF;}catch{return DEF;}}
function saveState(s){try{localStorage.setItem(SK,JSON.stringify(s));}catch{}}

// ─── Haptics ──────────────────────────────────────────────────────────────────
const haptic = {
  light: () => navigator.vibrate?.(30),
  medium: () => navigator.vibrate?.(60),
  success: () => navigator.vibrate?.([40, 30, 40]),
  error: () => navigator.vibrate?.([80, 40, 80]),
};

// ─── Wake Lock ────────────────────────────────────────────────────────────────
function useWakeLock(active) {
  const lockRef = useRef(null);
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    navigator.wakeLock.request("screen").then(l => { lockRef.current = l; }).catch(() => {});
    return () => { lockRef.current?.release(); lockRef.current = null; };
  }, [active]);
}

// ─── Constants ────────────────────────────────────────────────────────────────
const CAT_COLORS={Chest:"#e05c5c",Back:"#5c8de0",Legs:"#5cb87a",Shoulders:"#c47fe0",Arms:"#e09b5c",Core:"#e0d45c",Cardio:"#5cc4c4",Other:"#888"};
const CATS=Object.keys(CAT_COLORS);
const CARDIO_TYPES=["Running","Cycling","Swimming","Rowing","Walking","Jump Rope","Elliptical","HIIT","Other"];
const MOODS=["😴 Tired","😐 Okay","🙂 Good","💪 Great","🔥 Incredible"];
const MEASURE_FIELDS=["Chest","Waist","Hips","Left Arm","Right Arm","Left Thigh","Right Thigh","Shoulders","Neck"];

function uid(){return Math.random().toString(36).slice(2)+Date.now().toString(36);}
function todayKey(){const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;}
function pad(n){return String(n).padStart(2,"0");}
function keyDisp(k){const[y,m,d]=k.split("-");return new Date(+y,+m-1,+d).toLocaleDateString("en-IE",{weekday:"short",day:"numeric",month:"short"});}
function fmtDate(iso){return new Date(iso).toLocaleDateString("en-IE",{day:"numeric",month:"short",year:"numeric"});}
function fmtDur(s){const m=Math.floor(s/60);return `${m}:${pad(s%60)}`;}
function weekAgo(){const d=new Date();d.setDate(d.getDate()-7);return d;}

// ─── PR / Streak helpers ──────────────────────────────────────────────────────
function computePRs(workouts,exercises){
  const prs={};
  [...workouts].sort((a,b)=>new Date(a.date)-new Date(b.date)).forEach(w=>{
    w.blocks.forEach(b=>{
      const ex=exercises.find(e=>e.id===b.exerciseId);
      if(!ex||ex.type==="Cardio") return;
      b.sets.forEach(s=>{
        const wt=parseFloat(s.weight)||0;
        if(wt>0&&(!prs[b.exerciseId]||wt>prs[b.exerciseId].weight))
          prs[b.exerciseId]={weight:wt,reps:parseFloat(s.reps)||0,date:w.date};
      });
    });
  });
  return prs;
}
function computeStreak(workouts){
  if(!workouts.length) return 0;
  const days=new Set(workouts.map(w=>w.date.slice(0,10)));
  let streak=0,d=new Date();
  while(true){
    const k=`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    if(days.has(k)){streak++;d.setDate(d.getDate()-1);}else break;
  }
  return streak;
}

// ─── Export CSV ───────────────────────────────────────────────────────────────
function exportCSV(state){
  const rows=[["Type","Date","Exercise","Set","Weight(kg)","Reps","Duration(min)","Distance(km)","Notes"]];
  state.workouts.forEach(w=>{
    w.blocks.forEach(b=>{
      const ex=state.exercises.find(e=>e.id===b.exerciseId);
      b.sets.forEach((s,i)=>rows.push(["Workout",w.date.slice(0,10),ex?.name||"Unknown",i+1,s.weight||"",s.reps||"",s.duration||"",s.distance||"",s.note||""]));
    });
  });
  state.weightLogs.forEach(w=>rows.push(["Weight",w.date,"","","","","","",w.weight]));
  Object.entries(state.dailyLogs).forEach(([date,log])=>{
    if(log.caloriesConsumed) rows.push(["Calories",date,"","","","","","",log.caloriesConsumed]);
    (log.cardioEntries||[]).forEach(c=>rows.push(["Cardio",date,c.type,"","","",c.duration||"",c.distance||"",`${c.calories||0} kcal`]));
  });
  const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));
  a.download="trainlog_export.csv";a.click();
  haptic.success();
}

// ─── Theme ────────────────────────────────────────────────────────────────────
function makeTheme(dark){
  return {
    bg:dark?"#0a0a0a":"#f4f4f0",
    card:dark?"#141414":"#ffffff",
    cardBorder:dark?"#1f1f1f":"#e5e5e0",
    text:dark?"#e8e8e8":"#111111",
    sub:dark?"#555":"#999",
    inputBg:dark?"#0d0d0d":"#fafaf8",
    inputBorder:dark?"#252525":"#d8d8d0",
    ghost:dark?"#252525":"#d8d8d0",
    ghostText:dark?"#888":"#666",
    topbar:dark?"#0a0a0a":"#f4f4f0",
    topbarBorder:dark?"#181818":"#ddddd8",
    accent:"#e8ff47",
    accentText:"#0a0a0a",
    dark,
  };
}

// ─── Shared UI ────────────────────────────────────────────────────────────────
function Tag({label,color}){
  return <span style={{background:color+"22",color,border:`1px solid ${color}44`,borderRadius:5,padding:"2px 8px",fontSize:11,fontWeight:700,letterSpacing:0.4,textTransform:"uppercase",whiteSpace:"nowrap",display:"inline-block"}}>{label}</span>;
}

function Card({children,style={},onClick}){
  return <div onClick={onClick} style={{background:"var(--card)",border:"1px solid var(--cardBorder)",borderRadius:16,padding:"16px 18px",...style}}>{children}</div>;
}

function PrimaryBtn({children,onClick,style={},disabled}){
  return(
    <button disabled={disabled} onClick={e=>{haptic.light();onClick&&onClick(e);}} style={{background:"#e8ff47",color:"#0a0a0a",border:"none",borderRadius:10,padding:"12px 20px",fontWeight:800,fontSize:14,cursor:"pointer",fontFamily:"inherit",opacity:disabled?0.5:1,transition:"transform .1s,opacity .15s",WebkitTapHighlightColor:"transparent",...style}}
      onPointerDown={e=>e.currentTarget.style.transform="scale(0.97)"}
      onPointerUp={e=>e.currentTarget.style.transform="scale(1)"}
      onPointerLeave={e=>e.currentTarget.style.transform="scale(1)"}
    >{children}</button>
  );
}
function GhostBtn({children,onClick,style={},danger}){
  const T_color=danger?"#e05c5c":undefined;
  return(
    <button onClick={e=>{haptic.light();onClick&&onClick(e);}} style={{background:"transparent",color:T_color||"var(--ghostText)",border:`1px solid ${danger?"#e05c5c44":"var(--ghost)"}`,borderRadius:10,padding:"10px 16px",fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit",WebkitTapHighlightColor:"transparent",...style}}>{children}</button>
  );
}

// ─── Bottom Sheet (replaces browser dialogs) ──────────────────────────────────
function Sheet({open,onClose,title,children}){
  useEffect(()=>{
    if(open) document.body.style.overflow="hidden";
    else document.body.style.overflow="";
    return()=>{document.body.style.overflow="";};
  },[open]);
  if(!open) return null;
  return(
    <div style={{position:"fixed",inset:0,zIndex:200,display:"flex",flexDirection:"column",justifyContent:"flex-end"}}
      onClick={e=>{if(e.target===e.currentTarget){haptic.light();onClose();}}}>
      <div style={{position:"absolute",inset:0,background:"#00000088",backdropFilter:"blur(4px)"}}/>
      <div style={{position:"relative",background:"var(--card)",borderRadius:"20px 20px 0 0",padding:"0 0 max(24px,env(safe-area-inset-bottom)) 0",maxHeight:"90vh",overflowY:"auto",animation:"slideUp .25s cubic-bezier(.32,1,.65,1)"}}>
        <div style={{width:36,height:4,background:"var(--ghost)",borderRadius:99,margin:"12px auto 0"}}/>
        {title&&<div style={{fontWeight:900,fontSize:18,color:"var(--text)",padding:"14px 20px 0"}}>{title}</div>}
        <div style={{padding:"16px 20px"}}>{children}</div>
      </div>
    </div>
  );
}

// ─── Confirm Sheet ────────────────────────────────────────────────────────────
function useConfirm(){
  const [state,setState]=useState({open:false,msg:"",resolve:null});
  const confirm=useCallback(msg=>new Promise(res=>setState({open:true,msg,resolve:res})),[]);
  const dialog=(
    <Sheet open={state.open} onClose={()=>{state.resolve?.(false);setState(s=>({...s,open:false}));}}>
      <p style={{margin:"0 0 20px",fontSize:15,color:"var(--text)",lineHeight:1.5}}>{state.msg}</p>
      <div style={{display:"flex",gap:10}}>
        <GhostBtn style={{flex:1}} onClick={()=>{state.resolve?.(false);setState(s=>({...s,open:false}));}}>Cancel</GhostBtn>
        <PrimaryBtn style={{flex:1}} onClick={()=>{haptic.medium();state.resolve?.(true);setState(s=>({...s,open:false}));}}>Confirm</PrimaryBtn>
      </div>
    </Sheet>
  );
  return[confirm,dialog];
}

// ─── Alert Sheet ──────────────────────────────────────────────────────────────
function useAlert(){
  const [state,setState]=useState({open:false,msg:"",icon:""});
  const alert2=useCallback((msg,icon="")=>{haptic.success();setState({open:true,msg,icon});},[]);
  const dialog=(
    <Sheet open={state.open} onClose={()=>setState(s=>({...s,open:false}))}>
      {state.icon&&<div style={{fontSize:48,textAlign:"center",marginBottom:12}}>{state.icon}</div>}
      <p style={{margin:"0 0 20px",fontSize:15,color:"var(--text)",lineHeight:1.5,textAlign:"center"}}>{state.msg}</p>
      <PrimaryBtn style={{width:"100%"}} onClick={()=>setState(s=>({...s,open:false}))}>Got it</PrimaryBtn>
    </Sheet>
  );
  return[alert2,dialog];
}

// ─── Install Prompt ───────────────────────────────────────────────────────────
function InstallBanner(){
  const [prompt,setPrompt]=useState(null);
  const [show,setShow]=useState(false);
  useEffect(()=>{
    const h=e=>{e.preventDefault();setPrompt(e);setShow(true);};
    window.addEventListener("beforeinstallprompt",h);
    return()=>window.removeEventListener("beforeinstallprompt",h);
  },[]);
  if(!show) return null;
  return(
    <div style={{background:"#e8ff47",color:"#0a0a0a",padding:"12px 16px",display:"flex",alignItems:"center",gap:12,fontSize:13,fontWeight:700}}>
      <span style={{flex:1}}>📲 Add TRAINLOG to your home screen</span>
      <button onClick={()=>{prompt.prompt();setShow(false);}} style={{background:"#0a0a0a",color:"#e8ff47",border:"none",borderRadius:8,padding:"6px 14px",fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>Install</button>
      <button onClick={()=>setShow(false)} style={{background:"none",border:"none",color:"#0a0a0a",cursor:"pointer",fontSize:18,padding:"0 4px"}}>✕</button>
    </div>
  );
}

// ─── Sparkline ────────────────────────────────────────────────────────────────
function Sparkline({data,color="#e8ff47",W=320,H=70}){
  if(!data||data.length<2) return null;
  const vals=data.map(d=>d.value);
  const mn=Math.min(...vals),mx=Math.max(...vals),rng=mx-mn||1;
  const P=12;
  const pts=data.map((d,i)=>[P+(i/(data.length-1))*(W-P*2),H-P-((d.value-mn)/rng)*(H-P*2)]);
  const path="M"+pts.map(([x,y])=>`${x},${y}`).join("L");
  const [lx,ly]=pts[pts.length-1];
  return(
    <svg viewBox={`0 0 ${W} ${H}`} style={{width:"100%",display:"block"}}>
      <path d={path} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round"/>
      {pts.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={3.5} fill={color}/>)}
      <text x={Math.min(lx,W-20)} y={Math.max(14,ly-10)} fill={color} fontSize={11} textAnchor="middle" fontWeight="bold">{vals[vals.length-1]}</text>
    </svg>
  );
}

function BarChart({data,color,budget}){
  if(!data||data.length===0) return null;
  const W=320,H=90;
  const vals=data.map(d=>d.value);
  const mx=Math.max(...vals,budget||1,1);
  const barW=Math.floor((W-16)/data.length)-4;
  return(
    <svg viewBox={`0 0 ${W} ${H+22}`} style={{width:"100%",display:"block"}}>
      {budget&&<line x1={8} x2={W-8} y1={H-(budget/mx)*(H-8)} y2={H-(budget/mx)*(H-8)} stroke="#e8ff4766" strokeWidth={1} strokeDasharray="4,3"/>}
      {data.map((d,i)=>{
        const bh=Math.max(4,(d.value/mx)*(H-8));
        const x=8+i*(barW+4),y=H-bh;
        const over=budget&&d.value>budget;
        return(
          <g key={i}>
            <rect x={x} y={y} width={barW} height={bh} rx={4} fill={over?"#e05c5c99":color+"99"}/>
            <text x={x+barW/2} y={H+15} fill="var(--sub)" fontSize={9} textAnchor="middle">{d.label}</text>
            {d.value>0&&<text x={x+barW/2} y={y-3} fill={over?"#e05c5c":color} fontSize={8} textAnchor="middle">{d.value}</text>}
          </g>
        );
      })}
    </svg>
  );
}

// ─── Swipeable Row ────────────────────────────────────────────────────────────
function SwipeRow({children,onDelete,style={}}){
  const [offset,setOffset]=useState(0);
  const startX=useRef(0);
  const dragging=useRef(false);
  const THRESHOLD=80;

  function onTouchStart(e){startX.current=e.touches[0].clientX;dragging.current=true;}
  function onTouchMove(e){
    if(!dragging.current) return;
    const dx=e.touches[0].clientX-startX.current;
    if(dx<0) setOffset(Math.max(-120,dx));
  }
  function onTouchEnd(){
    dragging.current=false;
    if(offset<-THRESHOLD){haptic.medium();onDelete();setOffset(0);}
    else setOffset(0);
  }

  return(
    <div style={{position:"relative",overflow:"hidden",borderRadius:14,...style}}>
      <div style={{position:"absolute",right:0,top:0,bottom:0,width:80,background:"#e05c5c",display:"flex",alignItems:"center",justifyContent:"center",borderRadius:"0 14px 14px 0"}}>
        <span style={{color:"#fff",fontSize:20}}>🗑</span>
      </div>
      <div onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
        style={{transform:`translateX(${offset}px)`,transition:dragging.current?"none":"transform .25s cubic-bezier(.32,1,.65,1)",background:"var(--card)",borderRadius:14,position:"relative",zIndex:1}}>
        {children}
      </div>
    </div>
  );
}

// ─── DAILY LOGGER ─────────────────────────────────────────────────────────────
function DailyLogger({dailyLogs,calorieBudget,onUpdateLog,onSetBudget}){
  const [sel,setSel]=useState(todayKey());
  const [editBudget,setEditBudget]=useState(false);
  const [budgetIn,setBudgetIn]=useState(String(calorieBudget));

  const log=dailyLogs[sel]||{note:"",mood:"",cardioEntries:[],caloriesConsumed:"",steps:""};
  const patch=p=>onUpdateLog(sel,{...log,...p});

  function addCardio(){haptic.light();patch({cardioEntries:[...(log.cardioEntries||[]),{id:uid(),type:"Running",duration:"",calories:"",distance:"",notes:""}]});}
  function updCardio(i,p){const a=[...(log.cardioEntries||[])];a[i]={...a[i],...p};patch({cardioEntries:a});}
  function remCardio(i){haptic.medium();patch({cardioEntries:(log.cardioEntries||[]).filter((_,j)=>j!==i)});}

  const burned=(log.cardioEntries||[]).reduce((s,e)=>s+(parseFloat(e.calories)||0),0);
  const consumed=parseFloat(log.caloriesConsumed)||0;
  const net=consumed-burned;
  const budget=parseFloat(calorieBudget)||2200;
  const remaining=budget-net;
  const pct=Math.min(100,Math.max(0,(net/budget)*100));
  const barCol=pct>100?"#e05c5c":pct>85?"#e09b5c":"#5cb87a";

  const calHistory=[];
  for(let i=6;i>=0;i--){
    const d=new Date();d.setDate(d.getDate()-i);
    const k=`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
    const l=dailyLogs[k]||{};
    const b2=(l.cardioEntries||[]).reduce((s,e)=>s+(parseFloat(e.calories)||0),0);
    calHistory.push({label:k.slice(8),value:Math.max(0,Math.round((parseFloat(l.caloriesConsumed)||0)-b2))});
  }

  const days=[];
  for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);days.push(`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`);}

  return(
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <div style={{display:"flex",alignItems:"center",gap:12}}>
        <h2 style={{flex:1,margin:0,fontSize:20,fontWeight:800,letterSpacing:-0.5,color:"var(--text)"}}>Daily Log</h2>
        <GhostBtn onClick={()=>setEditBudget(v=>!v)} style={{padding:"7px 14px",fontSize:12}}>{editBudget?"Done":"⚙ Budget"}</GhostBtn>
      </div>

      {editBudget&&(
        <Card>
          <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6}}>Daily Calorie Budget (kcal)</label>
          <div style={{display:"flex",gap:10,alignItems:"center"}}>
            <input type="number" style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 14px",fontSize:14,fontFamily:"inherit",outline:"none",width:140}} value={budgetIn} onChange={e=>setBudgetIn(e.target.value)} min={0}/>
            <PrimaryBtn onClick={()=>{onSetBudget(parseFloat(budgetIn)||2200);setEditBudget(false);}}>Save</PrimaryBtn>
          </div>
        </Card>
      )}

      {/* day strip */}
      <div style={{display:"flex",gap:6,overflowX:"auto",paddingBottom:4,WebkitOverflowScrolling:"touch"}}>
        {days.map(k=>{
          const isToday=k===todayKey(),has=!!dailyLogs[k],active=sel===k;
          return(
            <button key={k} onClick={()=>{haptic.light();setSel(k);}} style={{minWidth:52,flexShrink:0,background:active?"#e8ff47":"var(--card)",color:active?"#0a0a0a":"var(--sub)",border:`1px solid ${active?"#e8ff47":has?"var(--cardBorder)":"transparent"}`,borderRadius:12,padding:"8px 4px",cursor:"pointer",fontFamily:"inherit",display:"flex",flexDirection:"column",alignItems:"center",gap:1,WebkitTapHighlightColor:"transparent"}}>
              <span style={{fontSize:9,fontWeight:700}}>{keyDisp(k).split(" ")[0].toUpperCase()}</span>
              <span style={{fontSize:18,fontWeight:900}}>{k.split("-")[2]}</span>
              {has&&<span style={{width:4,height:4,borderRadius:"50%",background:active?"#0a0a0a":"#e8ff47"}}/>}
              {isToday&&<span style={{fontSize:7,fontWeight:700,color:active?"#0a0a0a88":"#e8ff4788"}}>TODAY</span>}
            </button>
          );
        })}
      </div>

      {/* calorie card */}
      <Card>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",marginBottom:12}}>
          <span style={{fontWeight:800,fontSize:15,color:"var(--text)"}}>🍽 Calories</span>
          <span style={{fontSize:12,color:"var(--sub)"}}>Budget: {budget} kcal</span>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:10,marginBottom:14}}>
          {[{l:"Eaten",v:consumed||"—",c:"#e09b5c"},{l:"Burned",v:burned||"—",c:"#5cc4c4"},{l:"Net",v:consumed?Math.round(net):"—",c:remaining<0?"#e05c5c":barCol}].map(s=>(
            <div key={s.l} style={{textAlign:"center"}}>
              <div style={{fontSize:26,fontWeight:900,color:s.c,lineHeight:1}}>{s.v}</div>
              <div style={{fontSize:11,color:"var(--sub)",fontWeight:700,marginTop:3}}>{s.l}</div>
            </div>
          ))}
        </div>
        <div style={{background:"var(--inputBorder)",borderRadius:99,height:8,overflow:"hidden"}}>
          <div style={{width:`${pct}%`,height:"100%",background:barCol,borderRadius:99,transition:"width .5s cubic-bezier(.32,1,.65,1)"}}/>
        </div>
        <div style={{display:"flex",justifyContent:"space-between",marginTop:6,fontSize:11,color:"var(--sub)"}}>
          <span>0</span>
          <span style={{color:remaining<0?"#e05c5c":"var(--sub)",fontWeight:700}}>{remaining<0?`${Math.abs(Math.round(remaining))} over`:`${Math.round(remaining)} left`}</span>
          <span>{budget}</span>
        </div>
        <div style={{marginTop:14}}>
          <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6}}>Calories Eaten Today</label>
          <input type="number" inputMode="numeric" style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 14px",fontSize:16,fontFamily:"inherit",outline:"none",width:190}} min={0} placeholder="e.g. 1800" value={log.caloriesConsumed||""} onChange={e=>patch({caloriesConsumed:e.target.value})}/>
        </div>
      </Card>

      {/* 7-day chart */}
      <Card>
        <div style={{fontWeight:800,fontSize:14,marginBottom:10,color:"var(--text)"}}>📊 7-Day Net Calories</div>
        <BarChart data={calHistory} color="#e09b5c" budget={budget}/>
        <div style={{fontSize:11,color:"var(--sub)",marginTop:4}}>Dashed line = budget · red = over</div>
      </Card>

      {/* cardio */}
      <Card>
        <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14}}>
          <span style={{flex:1,fontWeight:800,fontSize:15,color:"var(--text)"}}>🏃 Cardio</span>
          {burned>0&&<Tag label={`${burned} kcal`} color="#5cc4c4"/>}
          <GhostBtn onClick={addCardio} style={{padding:"6px 14px",fontSize:12}}>+ Add</GhostBtn>
        </div>
        <div style={{marginBottom:14}}>
          <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6}}>Steps Today</label>
          <input type="number" inputMode="numeric" style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 14px",fontSize:16,fontFamily:"inherit",outline:"none",width:160}} min={0} placeholder="e.g. 8000" value={log.steps||""} onChange={e=>patch({steps:e.target.value})}/>
        </div>
        {(!log.cardioEntries||log.cardioEntries.length===0)&&<div style={{color:"var(--sub)",fontSize:13,textAlign:"center",padding:"8px 0"}}>No cardio logged.</div>}
        {(log.cardioEntries||[]).map((en,i)=>(
          <div key={en.id} style={{borderTop:"1px solid var(--cardBorder)",paddingTop:14,marginTop:14}}>
            <div style={{display:"flex",gap:8,marginBottom:10,alignItems:"center"}}>
              <select style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:14,fontFamily:"inherit",outline:"none",flex:1}} value={en.type} onChange={e=>updCardio(i,{type:e.target.value})}>
                {CARDIO_TYPES.map(t=><option key={t}>{t}</option>)}
              </select>
              <button onClick={()=>remCardio(i)} style={{background:"#e05c5c22",border:"none",color:"#e05c5c",cursor:"pointer",borderRadius:8,width:36,height:36,fontSize:16,display:"flex",alignItems:"center",justifyContent:"center"}}>✕</button>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8}}>
              {[{l:"Duration (min)",k:"duration",p:"30"},{l:"Distance (km)",k:"distance",p:"5.0",step:0.1},{l:"Cals Burned",k:"calories",p:"300",accent:true}].map(f=>(
                <div key={f.k}>
                  <label style={{display:"block",fontSize:10,fontWeight:700,color:"var(--sub)",letterSpacing:0.6,textTransform:"uppercase",marginBottom:4}}>{f.l}</label>
                  <input type="number" inputMode="decimal" min={0} step={f.step||1} style={{background:"var(--inputBg)",border:`1px solid ${f.accent?"#5cc4c455":"var(--inputBorder)"}`,borderRadius:10,color:"var(--text)",padding:"10px 8px",fontSize:14,fontFamily:"inherit",outline:"none",width:"100%",textAlign:"center"}} placeholder={f.p} value={en[f.k]||""} onChange={e=>updCardio(i,{[f.k]:e.target.value})}/>
                </div>
              ))}
            </div>
            <input style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:13,fontFamily:"inherit",outline:"none",width:"100%",marginTop:8}} placeholder="Notes (optional)" value={en.notes||""} onChange={e=>updCardio(i,{notes:e.target.value})}/>
          </div>
        ))}
      </Card>

      {/* mood & notes */}
      <Card>
        <div style={{fontWeight:800,fontSize:15,marginBottom:14,color:"var(--text)"}}>📝 Notes & Mood</div>
        <div style={{marginBottom:14}}>
          <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:8}}>How did you feel?</label>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {MOODS.map(m=>(
              <button key={m} onClick={()=>{haptic.light();patch({mood:log.mood===m?"":m});}} style={{background:log.mood===m?"#e8ff4722":"transparent",border:`1px solid ${log.mood===m?"#e8ff47":"var(--ghost)"}`,color:log.mood===m?"#e8ff47":"var(--ghostText)",borderRadius:10,padding:"8px 14px",cursor:"pointer",fontSize:13,fontFamily:"inherit",fontWeight:700,WebkitTapHighlightColor:"transparent"}}>{m}</button>
            ))}
          </div>
        </div>
        <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6}}>Daily Note</label>
        <textarea value={log.note||""} onChange={e=>patch({note:e.target.value})} placeholder="Sleep, energy, anything notable…" style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"12px",fontSize:14,fontFamily:"inherit",outline:"none",width:"100%",height:90,resize:"vertical",lineHeight:1.6}}/>
      </Card>
    </div>
  );
}

// ─── BODY TRACKING ────────────────────────────────────────────────────────────
function BodyTracking({weightLogs,measurements,onAddWeight,onDelWeight,onAddMeasure,onDelMeasure}){
  const [weight,setWeight]=useState("");
  const [date,setDate]=useState(todayKey());
  const [mForm,setMForm]=useState({});
  const [mDate,setMDate]=useState(todayKey());
  const [showMForm,setShowMForm]=useState(false);
  const [activeTab,setActiveTab]=useState("weight");
  const [confirm,confirmDialog]=useConfirm();

  const sorted=[...weightLogs].sort((a,b)=>a.date.localeCompare(b.date));
  const latest=sorted[sorted.length-1];
  const diff=sorted.length>1?(latest.weight-sorted[0].weight).toFixed(1):null;

  async function delWeight(id){
    if(await confirm("Delete this weight entry?")) onDelWeight(id);
  }
  async function delMeasure(id){
    if(await confirm("Delete these measurements?")) onDelMeasure(id);
  }

  function submitWeight(){
    if(!weight) return;
    haptic.success();
    onAddWeight({id:uid(),date,weight:parseFloat(weight)});
    setWeight("");
  }
  function submitMeasure(){
    const entry={id:uid(),date:mDate};
    MEASURE_FIELDS.forEach(f=>{if(mForm[f]) entry[f]=parseFloat(mForm[f]);});
    onAddMeasure(entry);setMForm({});setShowMForm(false);haptic.success();
  }

  const sortedM=[...measurements].sort((a,b)=>b.date.localeCompare(a.date));

  return(
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      {confirmDialog}
      <h2 style={{margin:0,fontSize:20,fontWeight:800,letterSpacing:-0.5,color:"var(--text)"}}>Body Tracking</h2>
      <div style={{display:"flex",gap:8}}>
        {[{v:"weight",l:"⚖️ Weight"},{v:"measurements",l:"📏 Measurements"}].map(t=>(
          <button key={t.v} onClick={()=>setActiveTab(t.v)} style={{background:activeTab===t.v?"#e8ff47":"transparent",color:activeTab===t.v?"#0a0a0a":"var(--ghostText)",border:`1px solid ${activeTab===t.v?"#e8ff47":"var(--ghost)"}`,borderRadius:10,padding:"9px 18px",fontWeight:800,fontSize:12,cursor:"pointer",fontFamily:"inherit",flex:1,WebkitTapHighlightColor:"transparent"}}>{t.l}</button>
        ))}
      </div>

      {activeTab==="weight"&&<>
        {sorted.length>0&&(
          <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:10}}>
            {[{l:"Current",v:`${latest.weight}kg`,c:"#e8ff47"},{l:"Lowest",v:`${Math.min(...sorted.map(w=>w.weight))}kg`,c:"#5cb87a"},{l:"Change",v:diff!=null?(diff>0?`+${diff}`:diff)+"kg":"—",c:diff>0?"#e05c5c":diff<0?"#5cb87a":"#888"}].map(s=>(
              <Card key={s.l} style={{textAlign:"center",padding:"14px 8px"}}>
                <div style={{fontSize:18,fontWeight:900,color:s.c,lineHeight:1}}>{s.v}</div>
                <div style={{fontSize:10,color:"var(--sub)",fontWeight:700,marginTop:4}}>{s.l}</div>
              </Card>
            ))}
          </div>
        )}
        {sorted.length>=2&&(
          <Card>
            <div style={{fontSize:12,color:"var(--sub)",fontWeight:700,letterSpacing:1,textTransform:"uppercase",marginBottom:8}}>Weight Over Time</div>
            <Sparkline data={sorted.map(w=>({date:w.date,value:w.weight}))} color="#e8ff47"/>
          </Card>
        )}
        <Card>
          <div style={{fontWeight:800,marginBottom:14,color:"var(--text)"}}>Log Weight</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:12}}>
            <div>
              <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6}}>Date</label>
              <input type="date" style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:14,fontFamily:"inherit",outline:"none",width:"100%"}} value={date} onChange={e=>setDate(e.target.value)}/>
            </div>
            <div>
              <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6}}>Weight (kg)</label>
              <input type="number" inputMode="decimal" step={0.1} min={0} style={{background:"var(--inputBg)",border:"1px solid #e8ff4744",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:16,fontFamily:"inherit",outline:"none",width:"100%"}} placeholder="75.0" value={weight} onChange={e=>setWeight(e.target.value)} onKeyDown={e=>e.key==="Enter"&&submitWeight()}/>
            </div>
          </div>
          <PrimaryBtn onClick={submitWeight} style={{width:"100%"}}>Log Weight</PrimaryBtn>
        </Card>
        <div style={{display:"flex",flexDirection:"column",gap:8}}>
          {[...sorted].reverse().map((w,i,arr)=>{
            const prev=arr[i+1];const delta=prev?(w.weight-prev.weight).toFixed(1):null;
            return(
              <SwipeRow key={w.id} onDelete={()=>delWeight(w.id)}>
                <Card style={{borderRadius:14,display:"flex",alignItems:"center",gap:12}}>
                  <div style={{flex:1}}><div style={{fontWeight:700,color:"var(--text)"}}>{keyDisp(w.date)}</div><div style={{fontSize:12,color:"var(--sub)"}}>{w.date}</div></div>
                  <div style={{textAlign:"right"}}>
                    <div style={{fontSize:22,fontWeight:900,color:"#e8ff47"}}>{w.weight} kg</div>
                    {delta!=null&&<div style={{fontSize:12,color:delta>0?"#e05c5c":delta<0?"#5cb87a":"#888",fontWeight:700}}>{delta>0?"+":""}{delta} kg</div>}
                  </div>
                </Card>
              </SwipeRow>
            );
          })}
          {weightLogs.length===0&&<div style={{color:"var(--sub)",textAlign:"center",padding:48}}>No entries yet.</div>}
        </div>
      </>}

      {activeTab==="measurements"&&<>
        <PrimaryBtn onClick={()=>setShowMForm(v=>!v)} style={{width:"100%"}}>{showMForm?"Cancel":"+ Log Measurements"}</PrimaryBtn>
        {showMForm&&(
          <Card>
            <div style={{marginBottom:14}}>
              <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6}}>Date</label>
              <input type="date" style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:14,fontFamily:"inherit",outline:"none",width:200}} value={mDate} onChange={e=>setMDate(e.target.value)}/>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              {MEASURE_FIELDS.map(f=>(
                <div key={f}>
                  <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.6,textTransform:"uppercase",marginBottom:5}}>{f} (cm)</label>
                  <input type="number" inputMode="decimal" min={0} step={0.1} style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:14,fontFamily:"inherit",outline:"none",width:"100%"}} placeholder="0.0" value={mForm[f]||""} onChange={e=>setMForm(m=>({...m,[f]:e.target.value}))}/>
                </div>
              ))}
            </div>
            <PrimaryBtn onClick={submitMeasure} style={{width:"100%",marginTop:14}}>Save Measurements</PrimaryBtn>
          </Card>
        )}
        {sortedM.length===0&&<div style={{color:"var(--sub)",textAlign:"center",padding:48}}>No measurements logged yet.</div>}
        {sortedM.map(m=>(
          <SwipeRow key={m.id} onDelete={()=>delMeasure(m.id)}>
            <Card style={{borderRadius:14}}>
              <div style={{display:"flex",alignItems:"center",marginBottom:12}}>
                <span style={{flex:1,fontWeight:800,color:"var(--text)"}}>{keyDisp(m.date)}</span>
              </div>
              <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8}}>
                {MEASURE_FIELDS.filter(f=>m[f]!=null).map(f=>(
                  <div key={f} style={{textAlign:"center"}}>
                    <div style={{fontSize:16,fontWeight:900,color:"#c47fe0"}}>{m[f]}</div>
                    <div style={{fontSize:10,color:"var(--sub)",fontWeight:700}}>{f}</div>
                  </div>
                ))}
              </div>
            </Card>
          </SwipeRow>
        ))}
      </>}
    </div>
  );
}

// ─── EXERCISE LIBRARY ─────────────────────────────────────────────────────────
function ExerciseLibrary({exercises,onAdd,onDelete}){
  const [show,setShow]=useState(false);
  const [form,setForm]=useState({name:"",category:"Chest",type:"Weight",notes:""});
  const [search,setSearch]=useState("");
  const [cat,setCat]=useState("All");
  const [confirm,confirmDialog]=useConfirm();
  const filtered=exercises.filter(e=>(cat==="All"||e.category===cat)&&e.name.toLowerCase().includes(search.toLowerCase()));
  function submit(){if(!form.name.trim())return;haptic.success();onAdd({...form,id:uid(),name:form.name.trim()});setForm({name:"",category:"Chest",type:"Weight",notes:""});setShow(false);}
  async function del(id){if(await confirm("Delete this exercise?")) onDelete(id);}
  const inputStyle={background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:14,fontFamily:"inherit",outline:"none",width:"100%"};
  const labelStyle={display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6};
  return(
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      {confirmDialog}
      <div style={{display:"flex",alignItems:"center",gap:12}}>
        <h2 style={{flex:1,margin:0,fontSize:20,fontWeight:800,letterSpacing:-0.5,color:"var(--text)"}}>Exercise Library</h2>
        <PrimaryBtn onClick={()=>setShow(v=>!v)} style={{padding:"9px 16px",fontSize:12}}>{show?"Cancel":"+ Add"}</PrimaryBtn>
      </div>
      {show&&(
        <Card>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
            <div style={{gridColumn:"1/-1"}}><label style={labelStyle}>Name</label><input style={inputStyle} value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="e.g. Barbell Bench Press" autoFocus/></div>
            <div><label style={labelStyle}>Category</label><select style={inputStyle} value={form.category} onChange={e=>setForm(f=>({...f,category:e.target.value}))}>{CATS.map(c=><option key={c}>{c}</option>)}</select></div>
            <div><label style={labelStyle}>Type</label><select style={inputStyle} value={form.type} onChange={e=>setForm(f=>({...f,type:e.target.value}))}><option>Weight</option><option>Bodyweight</option><option>Cardio</option></select></div>
            <div style={{gridColumn:"1/-1"}}><label style={labelStyle}>Notes</label><input style={inputStyle} value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))} placeholder="Cues, tips…"/></div>
          </div>
          <PrimaryBtn onClick={submit} style={{width:"100%",marginTop:14}}>Save Exercise</PrimaryBtn>
        </Card>
      )}
      <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        <input style={{...inputStyle,flex:1,minWidth:150}} placeholder="🔍 Search…" value={search} onChange={e=>setSearch(e.target.value)}/>
      </div>
      <div style={{display:"flex",gap:6,overflowX:"auto",paddingBottom:4}}>
        {["All",...CATS].map(c=>(
          <button key={c} onClick={()=>setCat(c)} style={{flexShrink:0,background:cat===c?(CAT_COLORS[c]||"#e8ff47"):"transparent",color:cat===c?"#0a0a0a":(CAT_COLORS[c]||"var(--sub)"),border:`1px solid ${CAT_COLORS[c]||"var(--ghost)"}`,borderRadius:20,padding:"5px 14px",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>{c}</button>
        ))}
      </div>
      {filtered.length===0&&<div style={{textAlign:"center",color:"var(--sub)",padding:"48px 0"}}>{exercises.length===0?"No exercises yet.":"No results."}</div>}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))",gap:12}}>
        {filtered.map(ex=>(
          <SwipeRow key={ex.id} onDelete={()=>del(ex.id)}>
            <Card style={{borderRadius:14,display:"flex",flexDirection:"column",gap:8}}>
              <div style={{display:"flex",alignItems:"flex-start",gap:6}}>
                <span style={{flex:1,fontWeight:700,fontSize:15,color:"var(--text)"}}>{ex.name}</span>
              </div>
              <div style={{display:"flex",gap:6}}><Tag label={ex.category} color={CAT_COLORS[ex.category]||"#888"}/><Tag label={ex.type} color="#888"/></div>
              {ex.notes&&<p style={{margin:0,fontSize:12,color:"var(--sub)",lineHeight:1.4}}>{ex.notes}</p>}
            </Card>
          </SwipeRow>
        ))}
      </div>
    </div>
  );
}

// ─── ACTIVE WORKOUT ───────────────────────────────────────────────────────────
function SetRow({set,index,type,onChange,onRemove,isPR}){
  const ref=useRef();
  useEffect(()=>{ref.current?.scrollIntoView({behavior:"smooth",block:"nearest"});},[]);
  return(
    <div ref={ref} style={{display:"flex",alignItems:"center",gap:6,padding:"8px 0",borderBottom:"1px solid var(--cardBorder)"}}>
      <span style={{width:22,textAlign:"center",color:"var(--sub)",fontSize:12,fontWeight:700}}>{index+1}</span>
      {type!=="Cardio"&&<>
        <input type="number" inputMode="decimal" placeholder="kg" min={0} value={set.weight??""} onChange={e=>onChange({...set,weight:e.target.value})} style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:8,color:"var(--text)",padding:"8px 6px",fontSize:15,fontFamily:"inherit",outline:"none",width:62,textAlign:"center"}}/>
        <span style={{color:"var(--sub)",fontSize:11}}>kg</span>
        <input type="number" inputMode="numeric" placeholder="reps" min={0} value={set.reps??""} onChange={e=>onChange({...set,reps:e.target.value})} style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:8,color:"var(--text)",padding:"8px 6px",fontSize:15,fontFamily:"inherit",outline:"none",width:56,textAlign:"center"}}/>
        <span style={{color:"var(--sub)",fontSize:11}}>reps</span>
      </>}
      {type==="Cardio"&&<>
        <input type="number" inputMode="decimal" placeholder="min" min={0} value={set.duration??""} onChange={e=>onChange({...set,duration:e.target.value})} style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:8,color:"var(--text)",padding:"8px 6px",fontSize:15,fontFamily:"inherit",outline:"none",width:66,textAlign:"center"}}/>
        <span style={{color:"var(--sub)",fontSize:11}}>min</span>
        <input type="number" inputMode="decimal" placeholder="km" min={0} step={0.1} value={set.distance??""} onChange={e=>onChange({...set,distance:e.target.value})} style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:8,color:"var(--text)",padding:"8px 6px",fontSize:15,fontFamily:"inherit",outline:"none",width:66,textAlign:"center"}}/>
        <span style={{color:"var(--sub)",fontSize:11}}>km</span>
      </>}
      {isPR&&<span title="New PR!">🏆</span>}
      <input placeholder="note" value={set.note||""} onChange={e=>onChange({...set,note:e.target.value})} style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:8,color:"var(--text)",padding:"7px 8px",fontSize:12,fontFamily:"inherit",outline:"none",flex:1,minWidth:0}}/>
      <button onClick={onRemove} style={{background:"none",border:"none",color:"#e05c5c",cursor:"pointer",padding:"4px",fontSize:16,lineHeight:1}}>✕</button>
    </div>
  );
}

function ExerciseBlock({block,exercises,onChange,onRemove,prs}){
  const ex=exercises.find(e=>e.id===block.exerciseId);
  const type=ex?.type||"Weight";
  const pr=prs[block.exerciseId];
  function addSet(){haptic.light();onChange({...block,sets:[...block.sets,{id:uid()}]});}
  function updSet(i,s){const sets=[...block.sets];sets[i]=s;onChange({...block,sets});}
  function remSet(i){haptic.medium();onChange({...block,sets:block.sets.filter((_,j)=>j!==i)});}
  return(
    <Card>
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
        <div style={{flex:1}}>
          <div style={{fontWeight:800,fontSize:15,color:"var(--text)"}}>{ex?.name||"Unknown"}</div>
          <div style={{display:"flex",gap:6,marginTop:4,flexWrap:"wrap"}}>
            {ex&&<Tag label={ex.category} color={CAT_COLORS[ex.category]||"#888"}/>}
            {pr&&<Tag label={`PR: ${pr.weight}kg × ${pr.reps}`} color="#e8ff47"/>}
          </div>
        </div>
        <GhostBtn onClick={onRemove} danger style={{padding:"6px 12px",fontSize:11}}>Remove</GhostBtn>
      </div>
      {block.sets.map((set,i)=>{
        const isNewPR=pr&&type!=="Cardio"&&parseFloat(set.weight)>pr.weight&&parseFloat(set.weight)>0;
        return <SetRow key={set.id} set={set} index={i} type={type} onChange={s=>updSet(i,s)} onRemove={()=>remSet(i)} isPR={isNewPR}/>;
      })}
      <button onClick={addSet} style={{background:"transparent",color:"var(--ghostText)",border:"1px solid var(--ghost)",borderRadius:10,padding:"10px",fontWeight:700,fontSize:13,cursor:"pointer",fontFamily:"inherit",marginTop:10,width:"100%",WebkitTapHighlightColor:"transparent"}}>+ Add Set</button>
    </Card>
  );
}

function ActiveWorkout({workout,exercises,onUpdate,onFinish,onDiscard,prs}){
  const [elapsed,setElapsed]=useState(0);
  const [showPicker,setShowPicker]=useState(false);
  const [search,setSearch]=useState("");
  const [confirm,confirmDialog]=useConfirm();
  useWakeLock(true);

  useEffect(()=>{
    const start=new Date(workout.startedAt).getTime();
    const iv=setInterval(()=>setElapsed(Math.floor((Date.now()-start)/1000)),1000);
    return()=>clearInterval(iv);
  },[workout.startedAt]);

  async function handleDiscard(){if(await confirm("Discard this workout? All progress will be lost.")){haptic.error();onDiscard();}}
  function addEx(ex){haptic.light();onUpdate({...workout,blocks:[...workout.blocks,{id:uid(),exerciseId:ex.id,sets:[{id:uid()}]}]});setShowPicker(false);setSearch("");}
  function updBlock(i,b){const blocks=[...workout.blocks];blocks[i]=b;onUpdate({...workout,blocks});}
  function remBlock(i){onUpdate({...workout,blocks:workout.blocks.filter((_,j)=>j!==i)});}

  const filtered=exercises.filter(e=>e.name.toLowerCase().includes(search.toLowerCase()));

  return(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>
      {confirmDialog}
      <Card style={{background:"var(--dark)"?"#111":"#f0f0ec",display:"flex",alignItems:"center",gap:12}}>
        <div style={{flex:1}}>
          <div style={{fontSize:11,color:"var(--sub)",fontWeight:700,letterSpacing:1,textTransform:"uppercase"}}>Active Workout</div>
          <div style={{fontSize:30,fontWeight:900,letterSpacing:-1,color:"var(--text)",fontVariantNumeric:"tabular-nums"}}>{fmtDur(elapsed)}</div>
          <div style={{fontSize:12,color:"var(--sub)"}}>Started {new Date(workout.startedAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</div>
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:8}}>
          <PrimaryBtn onClick={()=>{haptic.success();onFinish(elapsed);}}>Finish ✓</PrimaryBtn>
          <GhostBtn onClick={handleDiscard} danger style={{padding:"8px 14px",fontSize:12}}>Discard</GhostBtn>
        </div>
      </Card>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        {workout.blocks.map((block,i)=><ExerciseBlock key={block.id} block={block} exercises={exercises} onChange={b=>updBlock(i,b)} onRemove={()=>remBlock(i)} prs={prs}/>)}
      </div>
      <button onClick={()=>setShowPicker(v=>!v)} style={{background:"transparent",color:"var(--ghostText)",border:"2px dashed var(--ghost)",borderRadius:12,padding:"14px",fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"inherit",width:"100%",WebkitTapHighlightColor:"transparent"}}>{showPicker?"✕ Cancel":"+ Add Exercise"}</button>
      <Sheet open={showPicker} onClose={()=>setShowPicker(false)} title="Add Exercise">
        <input style={{background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"12px 14px",fontSize:15,fontFamily:"inherit",outline:"none",width:"100%",marginBottom:12}} placeholder="🔍 Search exercises…" value={search} onChange={e=>setSearch(e.target.value)} autoFocus/>
        {filtered.length===0&&<div style={{color:"var(--sub)",textAlign:"center",padding:24}}>No exercises found.</div>}
        <div style={{display:"flex",flexDirection:"column",gap:4,maxHeight:"50vh",overflowY:"auto"}}>
          {filtered.map(ex=>(
            <button key={ex.id} onClick={()=>addEx(ex)} style={{background:"none",border:"none",color:"var(--text)",textAlign:"left",padding:"12px 14px",borderRadius:10,cursor:"pointer",display:"flex",gap:10,alignItems:"center",fontFamily:"inherit",fontSize:14,WebkitTapHighlightColor:"transparent"}}
              onPointerDown={e=>e.currentTarget.style.background="var(--ghost)"}
              onPointerUp={e=>e.currentTarget.style.background="none"}
              onPointerLeave={e=>e.currentTarget.style.background="none"}
            ><span style={{flex:1,fontWeight:600}}>{ex.name}</span><Tag label={ex.category} color={CAT_COLORS[ex.category]||"#888"}/></button>
          ))}
        </div>
      </Sheet>
    </div>
  );
}

// ─── TEMPLATES ────────────────────────────────────────────────────────────────
function Templates({templates,exercises,workouts,onSave,onDelete,onLoad}){
  const [showSave,setShowSave]=useState(false);
  const [tplName,setTplName]=useState("");
  const [srcW,setSrcW]=useState("");
  const [confirm,confirmDialog]=useConfirm();
  const sorted=[...workouts].sort((a,b)=>new Date(b.date)-new Date(a.date));
  function save(){
    if(!tplName.trim()||!srcW) return;
    const w=workouts.find(x=>x.id===srcW);if(!w) return;
    onSave({id:uid(),name:tplName.trim(),blocks:w.blocks.map(b=>({...b,id:uid(),sets:b.sets.map(s=>({id:uid(),weight:s.weight,reps:s.reps,duration:s.duration,distance:s.distance}))}))});
    setTplName("");setSrcW("");setShowSave(false);haptic.success();
  }
  const inputStyle={background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:14,fontFamily:"inherit",outline:"none",width:"100%"};
  const labelStyle={display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6};
  return(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>
      {confirmDialog}
      <div style={{display:"flex",alignItems:"center",gap:12}}>
        <h2 style={{flex:1,margin:0,fontSize:20,fontWeight:800,letterSpacing:-0.5,color:"var(--text)"}}>Templates</h2>
        <PrimaryBtn onClick={()=>setShowSave(v=>!v)} style={{padding:"9px 16px",fontSize:12}}>{showSave?"Cancel":"+ New"}</PrimaryBtn>
      </div>
      {showSave&&(
        <Card>
          <div style={{marginBottom:12}}><label style={labelStyle}>Name</label><input style={inputStyle} value={tplName} onChange={e=>setTplName(e.target.value)} placeholder="e.g. Push Day A" autoFocus/></div>
          <div style={{marginBottom:14}}><label style={labelStyle}>Based on workout</label>
            <select style={inputStyle} value={srcW} onChange={e=>setSrcW(e.target.value)}>
              <option value="">— Select a past workout —</option>
              {sorted.map(w=><option key={w.id} value={w.id}>{fmtDate(w.date)} ({w.blocks.length} ex)</option>)}
            </select>
          </div>
          <PrimaryBtn onClick={save} style={{width:"100%"}}>Save Template</PrimaryBtn>
        </Card>
      )}
      {templates.length===0&&<div style={{color:"var(--sub)",textAlign:"center",padding:48}}>No templates yet.</div>}
      {templates.map(tpl=>(
        <Card key={tpl.id}>
          <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:10}}>
            <span style={{flex:1,fontWeight:800,fontSize:15,color:"var(--text)"}}>{tpl.name}</span>
            <PrimaryBtn onClick={()=>onLoad(tpl)} style={{padding:"7px 16px",fontSize:12}}>▶ Start</PrimaryBtn>
            <button onClick={async()=>{if(await confirm(`Delete "${tpl.name}"?`)) onDelete(tpl.id);}} style={{background:"none",border:"none",color:"#e05c5c",cursor:"pointer",fontSize:18,padding:"4px 6px"}}>✕</button>
          </div>
          <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
            {tpl.blocks.map(b=>{const ex=exercises.find(e=>e.id===b.exerciseId);return ex?<Tag key={b.id} label={ex.name} color={CAT_COLORS[ex.category]||"#888"}/>:null;})}
          </div>
        </Card>
      ))}
    </div>
  );
}

// ─── HISTORY ─────────────────────────────────────────────────────────────────
function HistoryView({workouts,exercises}){
  const [sel,setSel]=useState(null);
  const [progEx,setProgEx]=useState("");
  const [activeTab,setActiveTab]=useState("history");
  const prs=computePRs(workouts,exercises);
  const progExObj=exercises.find(e=>e.id===progEx);
  const progData=(()=>{
    if(!progEx) return [];
    return workouts.filter(w=>w.blocks.some(b=>b.exerciseId===progEx))
      .sort((a,b)=>new Date(a.date)-new Date(b.date))
      .map(w=>{
        const block=w.blocks.find(b=>b.exerciseId===progEx);
        if(progExObj?.type==="Cardio"){const d=block.sets.reduce((s,st)=>s+(parseFloat(st.distance)||0),0);return{date:w.date,value:+d.toFixed(2)};}
        return{date:w.date,value:Math.max(0,...block.sets.map(s=>parseFloat(s.weight)||0))};
      });
  })();
  const sorted=[...workouts].sort((a,b)=>new Date(b.date)-new Date(a.date));
  const inputStyle={background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:14,fontFamily:"inherit",outline:"none",width:"100%"};
  return(
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <h2 style={{margin:0,fontSize:20,fontWeight:800,letterSpacing:-0.5,color:"var(--text)"}}>History & PRs</h2>
      <div style={{display:"flex",gap:6,overflowX:"auto"}}>
        {[{v:"history",l:"📋 History"},{v:"prs",l:"🏆 PRs"},{v:"progress",l:"📈 Progress"}].map(t=>(
          <button key={t.v} onClick={()=>setActiveTab(t.v)} style={{flexShrink:0,background:activeTab===t.v?"#e8ff47":"transparent",color:activeTab===t.v?"#0a0a0a":"var(--ghostText)",border:`1px solid ${activeTab===t.v?"#e8ff47":"var(--ghost)"}`,borderRadius:10,padding:"9px 18px",fontWeight:800,fontSize:12,cursor:"pointer",fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>{t.l}</button>
        ))}
      </div>
      {activeTab==="history"&&<>
        {sorted.length===0&&<div style={{color:"var(--sub)",textAlign:"center",padding:48}}>No workouts yet.</div>}
        {sorted.map(w=>(
          <Card key={w.id} onClick={()=>{haptic.light();setSel(sel===w.id?null:w.id);}} style={{cursor:"pointer"}}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <div style={{flex:1}}>
                <div style={{fontWeight:800,color:"var(--text)"}}>{fmtDate(w.date)}</div>
                <div style={{fontSize:12,color:"var(--sub)"}}>{w.blocks.length} exercise{w.blocks.length!==1?"s":""} · {fmtDur(w.duration||0)}</div>
              </div>
              <span style={{color:"var(--sub)",fontSize:18}}>{sel===w.id?"▲":"▼"}</span>
            </div>
            {sel===w.id&&(
              <div style={{marginTop:14,display:"flex",flexDirection:"column",gap:10}}>
                {w.blocks.map(block=>{
                  const ex=exercises.find(e=>e.id===block.exerciseId);
                  return(
                    <div key={block.id} style={{borderLeft:`3px solid ${CAT_COLORS[ex?.category]||"#444"}`,paddingLeft:12}}>
                      <div style={{fontWeight:700,fontSize:14,color:"var(--text)"}}>{ex?.name||"Unknown"}</div>
                      {block.sets.map((s,i)=>(
                        <div key={s.id} style={{fontSize:12,color:"var(--sub)",marginTop:2}}>
                          Set {i+1}: {ex?.type==="Cardio"?`${s.duration||0} min · ${s.distance||0} km`:`${s.weight||0} kg × ${s.reps||0} reps`}{s.note?<span style={{color:"var(--sub)",fontStyle:"italic"}}> — {s.note}</span>:""}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        ))}
      </>}
      {activeTab==="prs"&&<>
        {Object.keys(prs).length===0&&<div style={{color:"var(--sub)",textAlign:"center",padding:48}}>No PRs yet.</div>}
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(160px,1fr))",gap:12}}>
          {Object.entries(prs).map(([exId,pr])=>{
            const ex=exercises.find(e=>e.id===exId);
            return ex?(
              <Card key={exId} style={{textAlign:"center",padding:"14px 10px"}}>
                <div style={{fontSize:10,color:"var(--sub)",fontWeight:700,marginBottom:6}}>{ex.name}</div>
                <div style={{fontSize:28,fontWeight:900,color:"#e8ff47",lineHeight:1}}>{pr.weight}<span style={{fontSize:13}}>kg</span></div>
                <div style={{fontSize:13,color:"var(--sub)",marginTop:2}}>× {pr.reps} reps</div>
                <div style={{fontSize:10,color:"var(--sub)",marginTop:6}}>{keyDisp(pr.date.slice(0,10))}</div>
                <div style={{fontSize:24,marginTop:8}}>🏆</div>
              </Card>
            ):null;
          })}
        </div>
      </>}
      {activeTab==="progress"&&(
        <Card>
          <div style={{fontWeight:700,marginBottom:10,fontSize:13,color:"var(--text)"}}>Select an exercise</div>
          <select style={{...inputStyle,marginBottom:14}} value={progEx} onChange={e=>setProgEx(e.target.value)}>
            <option value="">— Select Exercise —</option>
            {exercises.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          {progData.length<2&&progEx&&<div style={{color:"var(--sub)",fontSize:13}}>Need at least 2 workouts with this exercise.</div>}
          {progData.length>=2&&<><Sparkline data={progData} color={CAT_COLORS[progExObj?.category]||"#5cb87a"}/><div style={{fontSize:11,color:"var(--sub)",marginTop:6}}>{progExObj?.type==="Cardio"?"Total Distance (km)":"Top Weight (kg)"}</div></>}
        </Card>
      )}
    </div>
  );
}

// ─── START MODAL ──────────────────────────────────────────────────────────────
function StartModal({exercises,workouts,templates,onStart,onClose}){
  const [mode,setMode]=useState("blank");
  const [srcW,setSrcW]=useState("");
  const [srcT,setSrcT]=useState("");
  const sorted=[...workouts].sort((a,b)=>new Date(b.date)-new Date(a.date));
  function go(){
    let blocks=[];
    if(mode==="copy"&&srcW){const w=workouts.find(x=>x.id===srcW);if(w) blocks=w.blocks.map(b=>({...b,id:uid(),sets:b.sets.map(s=>({id:uid(),weight:s.weight,reps:s.reps,duration:s.duration,distance:s.distance}))}));}
    else if(mode==="template"&&srcT){const tpl=templates.find(t=>t.id===srcT);if(tpl) blocks=tpl.blocks.map(b=>({...b,id:uid(),sets:b.sets.map(s=>({id:uid(),weight:s.weight,reps:s.reps,duration:s.duration,distance:s.distance}))}));}
    onStart(blocks);
  }
  const inputStyle={background:"var(--inputBg)",border:"1px solid var(--inputBorder)",borderRadius:10,color:"var(--text)",padding:"10px 12px",fontSize:14,fontFamily:"inherit",outline:"none",width:"100%"};
  const labelStyle={display:"block",fontSize:11,fontWeight:700,color:"var(--sub)",letterSpacing:0.8,textTransform:"uppercase",marginBottom:6};
  return(
    <Sheet open={true} onClose={onClose} title="Start Workout">
      <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:16}}>
        {[{v:"blank",l:"🆕 Start Blank"},{v:"copy",l:"🔁 Copy Last Session"},{v:"template",l:"📋 Use Template"}].map(o=>(
          <button key={o.v} onClick={()=>setMode(o.v)} style={{background:mode===o.v?"#e8ff4722":"transparent",border:`1px solid ${mode===o.v?"#e8ff47":"var(--ghost)"}`,color:mode===o.v?"#e8ff47":"var(--ghostText)",borderRadius:10,padding:"12px 16px",textAlign:"left",fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>{o.l}</button>
        ))}
      </div>
      {mode==="copy"&&<div style={{marginBottom:16}}><label style={labelStyle}>Pick a past workout</label><select style={inputStyle} value={srcW} onChange={e=>setSrcW(e.target.value)}><option value="">— Select —</option>{sorted.map(w=><option key={w.id} value={w.id}>{fmtDate(w.date)} ({w.blocks.length} ex)</option>)}</select></div>}
      {mode==="template"&&<div style={{marginBottom:16}}><label style={labelStyle}>Pick a template</label><select style={inputStyle} value={srcT} onChange={e=>setSrcT(e.target.value)}><option value="">— Select —</option>{templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></div>}
      <PrimaryBtn onClick={go} style={{width:"100%",fontSize:15,padding:"14px"}}>▶ Start</PrimaryBtn>
    </Sheet>
  );
}

// ─── DASHBOARD ────────────────────────────────────────────────────────────────
function Dashboard({state,onStartWorkout,onGoTo}){
  const {workouts,exercises,dailyLogs,weightLogs,calorieBudget}=state;
  const today=todayKey();
  const todayLog=dailyLogs[today]||{};
  const streak=computeStreak(workouts);
  const prs=computePRs(workouts,exercises);
  const thisWeekWOs=workouts.filter(w=>new Date(w.date)>=weekAgo()).length;
  const latestWeight=[...weightLogs].sort((a,b)=>a.date.localeCompare(b.date)).pop();
  const burned=(todayLog.cardioEntries||[]).reduce((s,e)=>s+(parseFloat(e.calories)||0),0);
  const consumed=parseFloat(todayLog.caloriesConsumed)||0;
  const remaining=(parseFloat(calorieBudget)||2200)-(consumed-burned);
  const recentPRs=Object.entries(prs).filter(([,p])=>new Date(p.date.slice(0,10))>=weekAgo());
  const weekWOs=workouts.filter(w=>new Date(w.date)>=weekAgo());
  const vol=weekWOs.reduce((s,w)=>s+w.blocks.reduce((ss,b)=>ss+b.sets.reduce((sss,s2)=>sss+(parseFloat(s2.weight)||0)*(parseFloat(s2.reps)||1),0),0),0);
  const weekCardioCals=Object.entries(dailyLogs).filter(([k])=>new Date(k)>=weekAgo()).reduce((s,[,l])=>s+(l.cardioEntries||[]).reduce((ss,e)=>ss+(parseFloat(e.calories)||0),0),0);

  return(
    <div style={{display:"flex",flexDirection:"column",gap:16}}>
      <Card style={{padding:"24px 20px"}}>
        <div style={{fontSize:11,color:"var(--sub)",fontWeight:700,letterSpacing:1,textTransform:"uppercase",marginBottom:6}}>Ready to train?</div>
        <div style={{fontSize:24,fontWeight:900,letterSpacing:-1,marginBottom:16,color:"var(--text)"}}>Start a Workout</div>
        <PrimaryBtn onClick={onStartWorkout} style={{fontSize:15,padding:"13px 28px"}}>▶ Start Workout</PrimaryBtn>
      </Card>

      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:8}}>
        {[
          {l:"Streak",v:streak?`${streak}🔥`:"0",c:"#e8ff47"},
          {l:"This Week",v:thisWeekWOs,c:"#5cb87a"},
          {l:"Weight",v:latestWeight?`${latestWeight.weight}kg`:"—",c:"#c47fe0"},
          {l:"Cals Left",v:consumed?`${Math.round(remaining)}`:"—",c:remaining<0?"#e05c5c":"#e09b5c"},
        ].map(s=>(
          <Card key={s.l} style={{textAlign:"center",padding:"12px 4px"}}>
            <div style={{fontSize:18,fontWeight:900,color:s.c,lineHeight:1}}>{s.v}</div>
            <div style={{fontSize:9,color:"var(--sub)",fontWeight:700,textTransform:"uppercase",letterSpacing:0.3,marginTop:5}}>{s.l}</div>
          </Card>
        ))}
      </div>

      <Card>
        <div style={{fontWeight:800,fontSize:15,marginBottom:14,color:"var(--text)"}}>📅 This Week</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:10,marginBottom:recentPRs.length?14:0}}>
          {[{l:"Workouts",v:thisWeekWOs,c:"#5cb87a"},{l:"Volume (kg)",v:vol>0?Math.round(vol).toLocaleString():"—",c:"#5c8de0"},{l:"Cardio kcal",v:weekCardioCals||"—",c:"#5cc4c4"}].map(s=>(
            <div key={s.l} style={{textAlign:"center"}}>
              <div style={{fontSize:22,fontWeight:900,color:s.c}}>{s.v}</div>
              <div style={{fontSize:10,color:"var(--sub)",fontWeight:700}}>{s.l}</div>
            </div>
          ))}
        </div>
        {recentPRs.length>0&&<div style={{padding:"10px 14px",background:"#e8ff4718",borderRadius:10,fontSize:13,color:"#e8ff47",fontWeight:700}}>🏆 {recentPRs.length} new PR{recentPRs.length>1?"s":""} this week!</div>}
      </Card>

      <Card>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
          <span style={{flex:1,fontWeight:800,color:"var(--text)"}}>Today's Log</span>
          <GhostBtn onClick={()=>onGoTo("Log")} style={{padding:"5px 12px",fontSize:12}}>Open →</GhostBtn>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {todayLog.mood&&<Tag label={todayLog.mood} color="#e8ff47"/>}
          {(todayLog.cardioEntries||[]).length>0&&<Tag label={`${(todayLog.cardioEntries||[]).length} cardio`} color="#5cc4c4"/>}
          {todayLog.steps&&<Tag label={`${Number(todayLog.steps).toLocaleString()} steps`} color="#5c8de0"/>}
          {consumed>0&&<Tag label={`${consumed} kcal`} color="#e09b5c"/>}
          {!todayLog.mood&&!(todayLog.cardioEntries||[]).length&&!consumed&&<span style={{color:"var(--sub)",fontSize:13}}>Nothing logged yet.</span>}
        </div>
      </Card>

      {weightLogs.length>=2&&(
        <Card>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}>
            <span style={{flex:1,fontWeight:800,color:"var(--text)"}}>Weight Trend</span>
            <GhostBtn onClick={()=>onGoTo("Body")} style={{padding:"5px 12px",fontSize:12}}>All →</GhostBtn>
          </div>
          <Sparkline data={[...weightLogs].sort((a,b)=>a.date.localeCompare(b.date)).map(w=>({date:w.date,value:w.weight}))} color="#e8ff47"/>
        </Card>
      )}
    </div>
  );
}

// ─── APP ──────────────────────────────────────────────────────────────────────
const TABS=[
  {id:"Home",icon:"⌂"},
  {id:"Workout",icon:"⚡"},
  {id:"Log",icon:"📅"},
  {id:"Body",icon:"⚖️"},
  {id:"History",icon:"📈"},
  {id:"Templates",icon:"📋"},
  {id:"Library",icon:"🏷"},
];

export default function App(){
  const [state,setState]=useState(loadState);
  const [tab,setTab]=useState("Home");
  const [showStart,setShowStart]=useState(false);
  const [alert2,alertDialog]=useAlert();

  useEffect(()=>{saveState(state);},[state]);

  const upd=useCallback(p=>setState(s=>({...s,...p})),[]);
  const dark=state.darkMode;

  // Apply CSS vars
  useEffect(()=>{
    const T=makeTheme(dark);
    const root=document.documentElement;
    Object.entries({
      "--bg":T.bg,"--card":T.card,"--cardBorder":T.cardBorder,
      "--text":T.text,"--sub":T.sub,"--inputBg":T.inputBg,
      "--inputBorder":T.inputBorder,"--ghost":T.ghost,"--ghostText":T.ghostText,
      "--topbar":T.topbar,"--topbarBorder":T.topbarBorder,
    }).forEach(([k,v])=>root.style.setProperty(k,v));
    document.querySelector("meta[name='theme-color']")?.setAttribute("content",T.topbar);
  },[dark]);

  const prs=computePRs(state.workouts,state.exercises);

  function handleStart(blocks){
    if(state.exercises.length===0){alert2("Add exercises to your Library first.","📋");setTab("Library");return;}
    upd({activeWorkout:{id:uid(),startedAt:new Date().toISOString(),blocks}});
    setTab("Workout");setShowStart(false);
  }
  function finishWorkout(duration){
    const oldPRs=computePRs(state.workouts,state.exercises);
    const newPRNames=[];
    state.activeWorkout.blocks.forEach(b=>{
      const ex=state.exercises.find(e=>e.id===b.exerciseId);
      if(!ex||ex.type==="Cardio") return;
      b.sets.forEach(s=>{
        const wt=parseFloat(s.weight)||0;
        if(wt>0&&(!oldPRs[b.exerciseId]||wt>oldPRs[b.exerciseId].weight)) newPRNames.push(ex.name);
      });
    });
    upd({workouts:[...state.workouts,{...state.activeWorkout,date:new Date().toISOString(),duration}],activeWorkout:null});
    setTab("History");
    if(newPRNames.length) setTimeout(()=>alert2(`New PR${newPRNames.length>1?"s":""}: ${[...new Set(newPRNames)].join(", ")}! 💪`,"🏆"),400);
  }
  function discardWorkout(){upd({activeWorkout:null});setTab("Home");}

  return(
    <div style={{minHeight:"100dvh",background:"var(--bg)",color:"var(--text)",fontFamily:"'DM Sans','Helvetica Neue',sans-serif",display:"flex",flexDirection:"column",transition:"background .2s,color .2s"}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600;700;800;900&display=swap');
        *{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
        input,select,textarea{color-scheme:${dark?"dark":"light"};}
        textarea{font-family:inherit;}
        ::-webkit-scrollbar{width:0;height:0;}
        @keyframes slideUp{from{transform:translateY(100%)}to{transform:translateY(0)}}
        @keyframes fadeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
        .tab-content{animation:fadeIn .2s ease;}
      `}</style>

      {alertDialog}

      <InstallBanner/>

      {showStart&&<StartModal exercises={state.exercises} workouts={state.workouts} templates={state.templates} onStart={handleStart} onClose={()=>setShowStart(false)}/>}

      {/* topbar */}
      <div style={{borderBottom:"1px solid var(--topbarBorder)",padding:"12px 16px",display:"flex",alignItems:"center",gap:10,position:"sticky",top:0,background:"var(--topbar)",zIndex:10,paddingTop:`max(12px, env(safe-area-inset-top))`}}>
        <span style={{fontSize:18}}>🏋️</span>
        <span style={{fontWeight:900,fontSize:17,letterSpacing:-0.5,color:"var(--text)"}}>TRAINLOG</span>
        {state.activeWorkout&&<span style={{background:"#e8ff4722",color:"#e8ff47",border:"1px solid #e8ff4755",borderRadius:20,padding:"2px 10px",fontSize:11,fontWeight:700}}>⚡ LIVE</span>}
        <div style={{marginLeft:"auto",display:"flex",gap:8}}>
          <button onClick={()=>exportCSV(state)} style={{background:"transparent",border:"1px solid var(--ghost)",color:"var(--sub)",borderRadius:8,padding:"5px 10px",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>↓ CSV</button>
          <button onClick={()=>upd({darkMode:!dark})} style={{background:"transparent",border:"1px solid var(--ghost)",color:"var(--sub)",borderRadius:8,padding:"5px 10px",fontSize:15,cursor:"pointer"}}>{dark?"☀️":"🌙"}</button>
        </div>
      </div>

      {/* content */}
      <div className="tab-content" key={tab} style={{flex:1,padding:"16px 14px",maxWidth:720,margin:"0 auto",width:"100%",paddingBottom:80}}>
        {tab==="Home"&&<Dashboard state={state} onStartWorkout={()=>setShowStart(true)} onGoTo={setTab}/>}
        {tab==="Workout"&&state.activeWorkout&&<ActiveWorkout workout={state.activeWorkout} exercises={state.exercises} onUpdate={w=>upd({activeWorkout:w})} onFinish={finishWorkout} onDiscard={discardWorkout} prs={prs}/>}
        {tab==="Workout"&&!state.activeWorkout&&(
          <div style={{textAlign:"center",padding:"100px 0"}}>
            <div style={{fontSize:48,marginBottom:14}}>⚡</div>
            <div style={{fontWeight:800,fontSize:20,marginBottom:10,color:"var(--text)"}}>No Active Workout</div>
            <PrimaryBtn onClick={()=>setShowStart(true)} style={{fontSize:15,padding:"14px 32px"}}>Start a Workout</PrimaryBtn>
          </div>
        )}
        {tab==="Log"&&<DailyLogger dailyLogs={state.dailyLogs} calorieBudget={state.calorieBudget} onUpdateLog={(k,l)=>upd({dailyLogs:{...state.dailyLogs,[k]:l}})} onSetBudget={v=>upd({calorieBudget:v})}/>}
        {tab==="Body"&&<BodyTracking weightLogs={state.weightLogs} measurements={state.measurements||[]} onAddWeight={e=>{const f=state.weightLogs.filter(w=>w.date!==e.date);upd({weightLogs:[...f,e]});}} onDelWeight={id=>upd({weightLogs:state.weightLogs.filter(w=>w.id!==id)})} onAddMeasure={m=>upd({measurements:[...(state.measurements||[]),m]})} onDelMeasure={id=>upd({measurements:(state.measurements||[]).filter(m=>m.id!==id)})}/>}
        {tab==="History"&&<HistoryView workouts={state.workouts} exercises={state.exercises}/>}
        {tab==="Templates"&&<Templates templates={state.templates} exercises={state.exercises} workouts={state.workouts} onSave={t=>upd({templates:[...state.templates,t]})} onDelete={id=>upd({templates:state.templates.filter(t=>t.id!==id)})} onLoad={tpl=>handleStart(tpl.blocks.map(b=>({...b,id:uid(),sets:b.sets.map(s=>({id:uid(),...s}))})))}/>}
        {tab==="Library"&&<ExerciseLibrary exercises={state.exercises} onAdd={ex=>upd({exercises:[...state.exercises,ex]})} onDelete={id=>upd({exercises:state.exercises.filter(e=>e.id!==id)})}/>}
      </div>

      {/* bottom nav */}
      <div style={{borderTop:"1px solid var(--topbarBorder)",display:"flex",position:"fixed",bottom:0,left:0,right:0,background:"var(--topbar)",zIndex:10,paddingBottom:`env(safe-area-inset-bottom)`}}>
        {TABS.map(t=>{
          const active=t.id===tab,hasLive=t.id==="Workout"&&state.activeWorkout;
          return(
            <button key={t.id} onClick={()=>{haptic.light();setTab(t.id);}} style={{flex:1,background:"none",border:"none",color:active?"#e8ff47":"var(--sub)",padding:"10px 2px 8px",cursor:"pointer",display:"flex",flexDirection:"column",alignItems:"center",gap:1,fontFamily:"inherit",position:"relative",minWidth:0,WebkitTapHighlightColor:"transparent"}}>
              <span style={{fontSize:15}}>{t.icon}</span>
              <span style={{fontSize:8,fontWeight:700,letterSpacing:0.2}}>{t.id.toUpperCase()}</span>
              {hasLive&&<span style={{position:"absolute",top:4,right:"calc(50% - 18px)",width:6,height:6,borderRadius:"50%",background:"#e8ff47",boxShadow:"0 0 6px #e8ff47"}}/>}
              {active&&<span style={{position:"absolute",top:0,left:"20%",right:"20%",height:2,background:"#e8ff47",borderRadius:"0 0 3px 3px"}}/>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
