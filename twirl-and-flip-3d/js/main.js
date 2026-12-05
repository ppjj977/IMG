import * as THREE from 'three';
import {World} from './scene.js';
import {Dancer,loadModel} from './dancer.js';
import {A,initAudio,startMusic,stopMusic} from './audio.js';
import {BUILTIN} from './moves3d.js';

/* ============ helpers ============ */
const $=s=>document.querySelector(s);
const TAU=Math.PI*2;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const lerp=(a,b,t)=>a+(b-a)*t;
const sm=t=>t*t*(3-2*t);
const nowP=()=>performance.now()/1000;
const fetchJson=async u=>{const r=await fetch(u);if(!r.ok)throw new Error(u+' '+r.status);return r.json();};
async function exists(url){try{const r=await fetch(url,{method:'HEAD'});return r.ok&&!/text\/html/.test(r.headers.get('content-type')||'');}catch(e){return false;}}

/* ============ catalogue ============ */
const CAT={
 outfit:[['#ff3fa0',0],['#7a4bff',0],['#00b3a4',0],['#ff9a1f',0],['#2f80ed',0],['#e63946',0],['#14b86a',10],['#1b1b2f',10],['#f4d03f',10],['#ff7ab8',10]],
 hair:[['#2b1a12',0],['#5a3520',0],['#9b5b2a',0],['#d9a441',0],['#b8372d',0],['#e8d08a',15],['#d65fa3',15],['#6f4bd8',15],['#2aa4c9',15]],
 skin:[['#f6d2b5',0],['#e8b48e',0],['#c98b5e',0],['#9a6240',0],['#6b4128',0]],
 head:[['none',0],['bow',10],['band',10],['crown',40]],
 waist:[['none',0],['tutu',25]],
 hand:[['ribbon',0],['none',0]],
 ribbon:[['#ff4f9a',0],['#7a4bff',0],['#00b3a4',0],['#ff9a1f',0],['#2f80ed',0],['#f4d03f',0]]
};
const LBL={none:'None',bow:'Bow',band:'Headband',crown:'Crown',tutu:'Tutu',ribbon:'Ribbon'};
const STAGES={gym:['Gym',0],disco:['Disco',50],beam:['Beam',80],garden:['Garden',100]};
const SHIFT={gym:0,disco:2,beam:-2,garden:4};

/* ============ data loaded from assets/*.json ============ */
let CHARS=[],MOVES={},ORDER=[],CFG={idle:{file:'idle'},finale:{file:'finale'}};
const animOK={};   // id -> 'file' | 'import' | false

/* ============ save data ============ */
const SAVE_KEY='twirlflip3d.v1';
const DEF={name:'Star',coins:30,owned:[],
 style:{dancer:'michelle',outfit:'#ff3fa0',hair:'#2b1a12',skin:'#e8b48e',head:'none',waist:'none',hand:'ribbon',ribbon:'#7a4bff'},
 routine:['starjump','pirouette','cartwheel','disco'],stage:'gym',bpm:105,easy:true,quality:'high',saved:[],best:{},stats:{perf:0,stars:0,perfect:0}};
let S=loadSave();
function loadSave(){try{const j=JSON.parse(localStorage.getItem(SAVE_KEY));if(j){const d=JSON.parse(JSON.stringify(DEF));return Object.assign(d,j,{style:Object.assign(d.style,j.style),stats:Object.assign(d.stats,j.stats)});}}catch(e){}return JSON.parse(JSON.stringify(DEF));}
function save(){try{localStorage.setItem(SAVE_KEY,JSON.stringify(S));}catch(e){}}
const owns=(key,cost)=>cost===0||S.owned.includes(key);

/* ============ tiny IndexedDB store for imported files ============ */
const idb=new Promise(res=>{try{const r=indexedDB.open('twirlflip3d',1);r.onupgradeneeded=()=>r.result.createObjectStore('f');r.onsuccess=()=>res(r.result);r.onerror=()=>res(null);}catch(e){res(null);}});
const idbReq=async(mode,fn)=>{const db=await idb;if(!db)return null;return new Promise(r=>{const q=fn(db.transaction('f',mode).objectStore('f'));q.onsuccess=()=>r(q.result??null);q.onerror=()=>r(null);});};
const idbGet=k=>idbReq('readonly',s=>s.get(k)),idbSet=(k,v)=>idbReq('readwrite',s=>s.put(v,k)),idbDel=k=>idbReq('readwrite',s=>s.delete(k));

/* ============ 3D ============ */
const glCanvas=$('#gl'),fxCanvas=$('#fx'),fx=fxCanvas.getContext('2d');
let world,dancer;
const setLoad=(m,s='')=>{$('#loadMsg').textContent=m;$('#loadSub').textContent=s;};

async function charSource(def){
  const rec=await idbGet('char:'+def.id);if(rec)return{buffer:rec.buffer,ext:rec.ext};
  for(const ext of['glb','fbx']){const url=`assets/${def.file}.${ext}`;if(await exists(url))return{url};}
  throw new Error('Character file assets/'+def.file+'.glb or .fbx not found');
}
async function animSource(id,file){
  const rec=await idbGet('anim:'+id);if(rec)return{src:{buffer:rec.buffer,ext:rec.ext},kind:'import'};
  for(const ext of['fbx','glb','bvh']){const url=`assets/anims/${file}.${ext}`;if(await exists(url))return{src:{url},kind:'file'};}
  return null;
}
async function loadClip(id,entry){
  if(dancer.hasClip(id))dancer.removeClip(id);
  animOK[id]=false;
  try{
    const f=await animSource(id,entry.file);
    if(f){
      const model=await loadModel(f.src);
      dancer.addClip(id,model,entry.clip??0,{travel:entry.travel??0});
      animOK[id]=f.kind;return true;
    }
  }catch(e){console.warn('animation',id,e);}
  // no file (or it did not work): use the built-in animation for this move
  try{
    const spec=BUILTIN[id];
    if(spec){dancer.addBuiltin(id,spec,typeof spec.keys==='function'?spec.keys:null);animOK[id]='built-in';return true;}
  }catch(e){console.warn('built-in',id,e);}
  return false;
}
async function loadDancer(){
  const def=CHARS.find(c=>c.id===S.style.dancer)||CHARS[0];
  S.style.dancer=def.id;
  setLoad('Meeting '+def.name,'');
  const src=await charSource(def);
  await dancer.loadCharacter(def,src);
  // placeholder dance, used for any move that has no animation file yet
  try{
    const m=await loadModel(src),cl=m.animations||[];
    const pick=cl.find(c=>c.name===def.placeholderClip)||cl.find(c=>c.duration>2);
    if(pick)dancer.addClip('_ph',m,pick.name);
  }catch(e){console.warn('placeholder',e);}
  const entries=[['idle',CFG.idle],['finale',CFG.finale],...ORDER.map(id=>[id,MOVES[id]])];
  let n=0;
  for(const[id,e]of entries){setLoad('Learning the moves',`${++n} of ${entries.length}`);await loadClip(id,e);await new Promise(r=>setTimeout(r));}
  applyStyle();
}
function applyStyle(){
  const st=S.style,reg=(dancer.def&&dancer.def.regions)||{};
  for(const r of['outfit','hair','skin'])if(reg[r])dancer.setTint(r,st[r]);
  dancer.setAccessories({head:st.head,waist:st.waist,hand:st.hand,ribbon:st.ribbon,outfitColor:st.outfit});
  dancer.root.position.y=(world.cur&&world.cur.dancerY)||0;
}

/* ============ game state ============ */
const G={mode:'idle',t0:0,beat:.57,slots:[],targets:[],score:0,combo:0,base:0,counts:{Perfect:0,Great:0,Nice:0,Miss:0},scored:true,rout:[],pv:null,popups:[],parts:[],end:0,b:0,kick:0};
const WIN=()=>S.easy?{p:.13,g:.23,o:.36}:{p:.085,g:.15,o:.24};

/* ---- which clip and time for a move ---- */
function moveClip(slot,u,idx){
  const m=slot.m,real=dancer.hasClip(m.id),cid=real?m.id:'_ph',d=dancer.duration(cid),win=slot.len*G.beat;
  if(d<=0)return{cid,t:0};
  if(!real)return{cid,t:(idx*3.3+u*win)%d};
  const ratio=d/win;
  if(ratio>=.55&&ratio<=1.9)return{cid,t:Math.min(d-1e-3,u*d)};
  if(ratio>1.9)return{cid,t:((m.start||0)+u*win)%d};
  return{cid,t:(u*win)%d};
}
function idleLayer(T){
  if(dancer.hasClip('idle'))return{id:'idle',time:T%dancer.duration('idle'),weight:1};
  if(dancer.hasClip('_ph'))return{id:'_ph',time:(T*.6)%dancer.duration('_ph'),weight:1};
  return null;
}
function finaleLayer(T,k){
  if(dancer.hasClip('finale'))return{id:'finale',time:Math.min(dancer.duration('finale')-1e-3,k),weight:1};
  return idleLayer(T);
}
const BLEND=.35;
function blend(prevLayer,curLayer,since){
  if(!prevLayer)return[curLayer];
  const w=sm(clamp(since/BLEND));
  if(w>=1)return[curLayer];
  return[{...prevLayer,weight:1-w},{...curLayer,weight:w}];
}
function current(T){
  const out={layers:[],label:'',name:''};
  const il=idleLayer(T);
  if(G.mode==='perform'||G.mode==='result'){
    const b=(nowP()-G.t0)/G.beat;G.b=b;
    if(b<G.slots[0].start){out.layers=il?[il]:[];out.label=['Ready?','3','2','1'][clamp(Math.floor(b),0,3)];return out;}
    const idx=G.slots.findIndex(s=>b>=s.start&&b<s.start+s.len);
    if(idx<0){const k=(b-G.totalBeats)*G.beat;const fl=finaleLayer(T,k);out.layers=fl?[fl]:[];out.label=k>.3?'Ta-da! ✨':'';return out;}
    const s=G.slots[idx],u=(b-s.start)/s.len,since=(b-s.start)*G.beat;
    const c=moveClip(s,u,idx),curL={id:c.cid,time:c.t,weight:1};
    let prevL=il;
    if(idx>0){const ps=G.slots[idx-1],pc=moveClip(ps,1,idx-1);prevL={id:pc.cid,time:pc.t,weight:1};}
    out.layers=blend(prevL,curL,since);if(u<.5)out.name=s.m.name+'!';return out;
  }
  if(G.freeze){const m=MOVES[G.freeze.id],slot={m,len:m.beats||4};G.beat=60/S.bpm;const c=moveClip(slot,G.freeze.u,0);out.layers=[{id:c.cid,time:c.t,weight:1}];return out;}
  if(G.pv){
    const m=MOVES[G.pv.id],slot={m,len:m.beats||4},win=slot.len*(60/S.bpm);G.beat=60/S.bpm;
    const e=(nowP()-G.pv.start)/win;
    if(e>=1)G.pv=null;else{const c=moveClip(slot,e,G.pv.idx||0);out.layers=blend(il,{id:c.cid,time:c.t,weight:1},e*win);return out;}
  }
  if(il)out.layers=[il];
  return out;
}

/* ---- perform ---- */
function startPerform(scored){
  if(!S.routine.length){toast('Add some moves first! 🤸');return;}
  initAudio();
  G.rout=S.routine.slice();G.scored=scored;G.beat=60/S.bpm;A.beat=G.beat;
  G.t0=nowP()+.35;G.score=0;G.combo=0;G.base=0;G.counts={Perfect:0,Great:0,Nice:0,Miss:0};G.popups=[];G.parts=[];
  let beat=4;G.slots=G.rout.map(id=>{const m=MOVES[id],s={id,m,start:beat,len:m.beats||4};beat+=s.len;return s;});G.totalBeats=beat;
  G.targets=scored?G.slots.map((s,i)=>({i,time:G.t0+(s.start+(s.m.hit??.5)*s.len)*G.beat,res:null})):[];
  G.end=G.t0+(G.totalBeats+3)*G.beat;
  G.mode='perform';document.body.classList.add('perf');$('#tapHint').style.display=scored?'block':'none';
  startMusic(G.t0,SHIFT[S.stage]||0);
  requestAnimationFrame(()=>{resizeAll();});
}
function endPerform(done){
  stopMusic();G.mode='idle';document.body.classList.remove('perf');requestAnimationFrame(resizeAll);
  if(!done||!G.scored){if(done)toast('What a show! 🎉');return;}
  const n=G.rout.length,avg=G.base/n,stars=avg>=85?3:avg>=60?2:1;
  const uniq=new Set(G.rout).size,variety=uniq*40;
  const kinds=new Set(G.rout.map(m=>MOVES[m].kind)),mix=kinds.size>1?150:0;
  const total=G.score+variety+mix,earned=Math.round(total/12)+10*stars;
  const key=G.rout.join(','),prev=S.best[key]||0,isBest=total>prev;
  S.best[key]=Math.max(prev,total);S.coins+=earned;S.stats.perf++;S.stats.stars+=stars;S.stats.perfect+=G.counts.Perfect;save();updCoins();
  const msg=['Nice try, keep practising! 💪','Lovely routine! 🌟','Superstar!! 🎉'][stars-1];
  $('#result').innerHTML=`<div class="card"><div class="stars">${'★'.repeat(stars)}<span class="o">${'★'.repeat(3-stars)}</span></div><h2>${msg}</h2>
  <p>Score ${G.score} + variety ${variety}${mix?` + gym &amp; dance mix ${mix}`:''}</p><p style="font-size:22px;color:#7a2a8c">Total ${total}${isBest&&prev?' 🏅 New best!':''}</p>
  <p>Perfect ${G.counts.Perfect} · Great ${G.counts.Great} · Nice ${G.counts.Nice} · Miss ${G.counts.Miss}</p><p>You earned 🪙 ${earned}</p>
  <div class="big"><button class="btn alt" data-r="back">Back</button><button class="btn" data-r="again">Again!</button></div></div>`;
  $('#result').classList.remove('hidden');document.body.classList.add('perf');
  G.mode='result';burst(fxW()/2,fxH()*.3,stars*30);
}
function judge(t,dt){
  const W=WIN(),d=Math.abs(dt);
  const r=d<=W.p?['Perfect',100,'#ffe66d']:d<=W.g?['Great',70,'#7dffb0']:d<=W.o?['Nice',40,'#8fd0ff']:['Miss',10,'#ff8080'];
  t.res=r[0];G.counts[r[0]]++;G.base+=r[1];
  if(r[0]==='Miss')G.combo=0;else G.combo++;
  const mult=1+Math.min(Math.floor(G.combo/3),4)*.25;G.score+=Math.round(r[1]*mult);
  const[x,y]=ringPos();pop(r[0]+'!',x,y,r[2]);if(r[0]!=='Miss')burst(x,y,r[0]==='Perfect'?24:10);
  if(r[0]==='Perfect')G.kick=1;
}
function tapGame(){
  if(G.mode!=='perform'||!G.scored)return;
  const now=nowP();let best=null,bd=1e9;
  for(const t of G.targets){if(t.res)continue;const d=Math.abs(now-t.time);if(d<bd){bd=d;best=t;}}
  if(best&&bd<=WIN().o*1.6)judge(best,now-best.time);
}
fxCanvas.addEventListener('pointerdown',e=>{e.preventDefault();tapGame();});
window.addEventListener('keydown',e=>{if(e.code==='Space'){e.preventDefault();tapGame();}});

/* ============ 2D overlay (ring, labels, sparkles) ============ */
let fxDPR=1;const fxW=()=>fxCanvas.width/fxDPR,fxH=()=>fxCanvas.height/fxDPR;
function resizeAll(){
  fxDPR=Math.min(window.devicePixelRatio||1,2);const r=fxCanvas.getBoundingClientRect();
  fxCanvas.width=Math.max(2,Math.round(r.width*fxDPR));fxCanvas.height=Math.max(2,Math.round(r.height*fxDPR));
  if(world)world.resize();
}
new ResizeObserver(resizeAll).observe($('#stageWrap'));
function star5(c,x,y,r){c.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rr=i%2?r*.45:r;c.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr);}c.closePath();}
function ringPos(){return[Math.min(fxW()*.17,80),fxH()*.45];}
function burst(x,y,n){const cols=['#ffe66d','#ff4f9a','#7a4bff','#2fc4b2','#fff'];for(let i=0;i<n;i++){const a=Math.random()*TAU,v=60+Math.random()*180;G.parts.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-80,life:1,col:cols[i%5]});}}
function pop(text,x,y,col){G.popups.push({text,x,y,t0:nowP(),col});}
function drawFx(T,dt,cur){
  const w=fxW(),h=fxH(),c=fx;c.setTransform(fxDPR,0,0,fxDPR,0,0);c.clearRect(0,0,w,h);
  if(G.mode==='perform'||G.mode==='result'){
    const now=nowP();
    if(G.mode==='perform'){
      const[rx,ry]=ringPos(),R0=Math.max(22,h*.075);
      for(const t of G.targets){
        if(t.res)continue;const left=t.time-now;
        if(left<-WIN().o){judge(t,-1);continue;}
        if(left<2*G.beat){
          const k=clamp(left/(2*G.beat),0,1),rr=R0*(1+2.4*k),near=Math.abs(left)<WIN().p;
          const rg=c.createRadialGradient(rx,ry,R0*.2,rx,ry,R0*1.9);rg.addColorStop(0,near?'rgba(255,240,120,.9)':'rgba(255,120,200,.55)');rg.addColorStop(1,'rgba(255,120,200,0)');c.fillStyle=rg;c.beginPath();c.arc(rx,ry,R0*1.9,0,TAU);c.fill();
          c.globalAlpha=.5+.5*(1-k);c.strokeStyle='#fff';c.lineWidth=6;c.shadowColor='#ff4fb0';c.shadowBlur=14;c.beginPath();c.arc(rx,ry,rr,0,TAU);c.stroke();c.shadowBlur=0;
          c.fillStyle=near?'#ffe66d':'#ff6fb5';c.strokeStyle='#fff';c.lineWidth=4;c.beginPath();c.arc(rx,ry,R0,0,TAU);c.fill();c.stroke();
          c.fillStyle='#fff';c.save();c.translate(rx,ry);c.rotate(T*1.5);c.scale(1+.08*Math.sin(T*10),1+.08*Math.sin(T*10));star5(c,0,0,R0*.62);c.fill();c.restore();c.globalAlpha=1;break;
        }
      }
      if(now>=G.end)endPerform(true);
    }
    c.textAlign='center';c.lineJoin='round';
    const txt=cur.label||cur.name;
    if(txt){c.font=`900 ${Math.round(Math.min(h*.09,w*.14))}px "Trebuchet MS",sans-serif`;c.lineWidth=7;c.strokeStyle='#7a2a8c';c.fillStyle='#fff';c.strokeText(txt,w/2,h*.2);c.fillText(txt,w/2,h*.2);}
    G.popups=G.popups.filter(p=>now-p.t0<.9);
    for(const p of G.popups){const k=(now-p.t0)/.9;c.globalAlpha=1-k;c.font=`900 ${Math.round(Math.min(h*.07,w*.11))}px "Trebuchet MS",sans-serif`;c.lineWidth=5;c.strokeStyle='rgba(60,20,90,.8)';c.fillStyle=p.col;c.strokeText(p.text,p.x+40,p.y-k*50);c.fillText(p.text,p.x+40,p.y-k*50);c.globalAlpha=1;}
    $('#hScore').textContent=G.score;$('#hCombo').textContent=G.combo>=3?`🔥 x${(1+Math.min(Math.floor(G.combo/3),4)*.25).toFixed(2)}`:'';
    $('#barI').style.width=clamp((now-G.t0)/(G.end-G.t0))*100+'%';
  }
  for(const p of G.parts){p.life-=dt*.9;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=260*dt;}
  G.parts=G.parts.filter(p=>p.life>0);
  for(const p of G.parts){c.globalAlpha=clamp(p.life);c.fillStyle=p.col;star5(c,p.x,p.y,4+4*p.life);c.fill();}
  c.globalAlpha=1;
}

/* ============ main loop ============ */
let lastTs=0,ready=false;const _v=new THREE.Vector3();
function frame(ts){
  requestAnimationFrame(frame);
  if(!ready)return;
  const dt=Math.min(.05,(ts-lastTs)/1000||.016);lastTs=ts;const T=ts/1000;
  const cur=current(T);
  dancer.pose(cur.layers);dancer.updateRibbon(T,world.camera);
  dancer.hips.getWorldPosition(_v);
  const perf=G.mode==='perform'||G.mode==='result';
  const bp=perf?((G.b%1)+1)%1:(T/(60/S.bpm))%1,pulse=bp<.2?1-bp/.2:0;
  G.kick*=.93;
  world.frame(T,bp,pulse,_v.y,G.mode,G.kick);
  drawFx(T,dt,cur);
}

/* ============ UI ============ */
let toastT=0;
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),1800);}
function updCoins(){$('#coinN').textContent=S.coins;}
function buy(key,cost){
  if(S.coins<cost){toast(`Need ${cost-S.coins} more coins 🪙`);return false;}
  S.coins-=cost;S.owned.push(key);save();toast('Unlocked! ✨');burst(fxW()/2,fxH()/2,30);updCoins();return true;
}
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function swatch(cat,v,cost){const sel=S.style[cat]===v,lock=!owns(cat+':'+v,cost);return `<div><button class="sw ${sel?'sel':''} ${lock?'lock':''}" style="background:${v}" data-act="style" data-cat="${cat}" data-val="${v}" data-cost="${cost}" aria-label="${v}"></button>${lock?`<span class="price">🪙${cost}</span>`:''}</div>`;}
function pill(cat,v,cost){const sel=S.style[cat]===v,lock=!owns(cat+':'+v,cost);return `<button class="chip ${sel?'sel':''}" data-act="style" data-cat="${cat}" data-val="${v}" data-cost="${cost}">${LBL[v]||v}${lock?`<small>🔒${cost}</small>`:''}</button>`;}
function renderStyle(){
  const reg=(dancer&&dancer.def&&dancer.def.regions)||{};
  let h=`<h3>Your name</h3><input class="nm" id="nameIn" maxlength="14" value="${esc(S.name)}">`;
  if(CHARS.length>1)h+=`<h3>Dancer</h3><div class="row">${CHARS.map(c=>{const lock=!owns('char:'+c.id,c.cost||0);return `<button class="chip ${S.style.dancer===c.id?'sel':''}" data-act="dancer" data-id="${c.id}" data-cost="${c.cost||0}">${esc(c.name)}${lock?`<small>🔒${c.cost}</small>`:''}</button>`;}).join('')}</div>`;
  const rows=[['Outfit colour','outfit','c',reg.outfit],['Hair colour','hair','c',reg.hair],['Skin','skin','c',reg.skin],['Head','head','t',1],['Skirt','waist','t',1],['Ribbon','hand','t',1],['Ribbon colour','ribbon','c',1]];
  for(const[title,cat,kind,on]of rows){if(!on)continue;h+=`<h3>${title}</h3><div class="row">${CAT[cat].map(([v,cost])=>kind==='c'?swatch(cat,v,cost):pill(cat,v,cost)).join('')}</div>`;}
  h+=`<p style="text-align:center;font-weight:800;color:#a07bc0;margin-top:16px">Win stars in Routine to earn 🪙 and unlock more!</p>`;
  $('#tab-style').innerHTML=h;
}
const missing=()=>ORDER.filter(id=>!animOK[id]);
function renderRoutine(){
  const slots=Array.from({length:8},(_,i)=>{const m=S.routine[i];return m?`<button class="slot f" data-act="slot" data-i="${i}">${MOVES[m].emoji}</button>`:`<button class="slot" disabled>${i+1}</button>`;}).join('');
  const cards=ORDER.map(id=>{const m=MOVES[id],lock=!owns('move:'+id,m.cost);return `<div class="mv ${lock?'lock':''}" data-act="addmove" data-id="${id}" role="button">${animOK[id]==='built-in'?'':animOK[id]?'<span class="badge" style="background:#7dffb0;color:#0a5a2a">pro</span>':'<span class="badge">needs file</span>'}<button class="pv" data-act="prev" data-id="${id}" aria-label="Preview">▶</button><span class="e">${m.emoji}</span><b>${esc(m.name)}</b><i>${lock?'🔒 🪙'+m.cost:m.kind}</i></div>`;}).join('');
  const stages=Object.entries(STAGES).map(([id,[n,cost]])=>{const lock=!owns('stage:'+id,cost);return `<button class="chip ${S.stage===id?'sel':''}" data-act="stage" data-id="${id}" data-cost="${cost}">${n}${lock?`<small>🔒${cost}</small>`:''}</button>`;}).join('');
  const tempos=[['Chill',90],['Groove',105],['Fast',124]].map(([n,v])=>`<button class="chip ${S.bpm===v?'sel':''}" data-act="bpm" data-v="${v}">${n}</button>`).join('');
  const saved=S.saved.length?S.saved.map((r,i)=>`<div class="saved"><div class="t">${esc(r.name)}<small>${r.moves.map(m=>MOVES[m]?MOVES[m].emoji:'').join(' ')}</small></div><button class="btn sm alt" data-act="loadr" data-i="${i}">Load</button><button class="x" data-act="delr" data-i="${i}" aria-label="Delete">✖</button></div>`).join(''):'<p style="font-weight:700;color:#a07bc0;margin:0">No saved routines yet.</p>';
  const bi=ORDER.filter(id=>animOK[id]==='built-in').length,note=bi?`<div class="note">${bi} of ${ORDER.length} moves use the simple built-in animation. Add Mixamo files in the Setup tab for lifelike movement (cards marked <b>pro</b> already have one).</div>`:'';
  $('#tab-routine').innerHTML=`${note}<h3>Your routine (${S.routine.length}/8) · tap a move to remove it</h3><div class="slots">${slots}</div>
  <h3>Moves · tap to add, ▶ to preview</h3><div class="moves">${cards}</div>
  <h3>Stage</h3><div class="row">${stages}</div>
  <h3>Music speed</h3><div class="row">${tempos}</div>
  <h3>Timing</h3><div class="row"><button class="chip ${S.easy?'sel':''}" data-act="easy">${S.easy?'✅ Easy timing':'⬜ Easy timing'}</button></div>
  <div class="big"><button class="btn alt" data-act="show">🎉 Show off</button><button class="btn" data-act="perform">⭐ Perform!</button></div>
  <div class="big"><button class="btn alt sm" data-act="save" style="flex:1">💾 Save routine</button><button class="btn alt sm" data-act="clear" style="flex:1">🧹 Clear</button></div>
  <h3>My routines</h3>${saved}`;
}
function renderMe(){
  const bests=Object.entries(S.best).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k,v])=>`<div class="saved"><div class="t">${k.split(',').map(m=>MOVES[m]?MOVES[m].emoji:'').join(' ')}</div><b>${v}</b></div>`).join('')||'<p style="font-weight:700;color:#a07bc0">Perform a routine to set your first high score!</p>';
  $('#tab-me').innerHTML=`<h3>${esc(S.name)}'s trophies</h3><div class="stat"><div><b>${S.stats.perf}</b>Shows</div><div><b>${S.stats.stars}</b>Stars ⭐</div><div><b>${S.stats.perfect}</b>Perfects</div></div>
  <h3>Best scores</h3>${bests}
  <div class="big"><button class="btn alt sm" data-act="reset" style="flex:1;opacity:.7">Start again from scratch</button></div>`;
}
function statusText(id){return animOK[id]==='import'?'✅ imported on this device':animOK[id]==='file'?'✅ from assets/anims':animOK[id]==='built-in'?'🙂 using the built-in animation':'⚠️ not available';}
function renderSetup(){
  const row=(id,name,hint)=>`<div class="file"><div class="t">${esc(name)}<small>${statusText(id)}${hint?' · '+hint:''}</small></div>${animOK[id]==='import'?`<button class="x" data-act="unimport" data-id="${id}" aria-label="Remove">✖</button>`:''}<label>Choose file<input type="file" accept=".fbx,.glb,.gltf,.bvh" data-anim="${id}"></label></div>`;
  const chars=CHARS.map(c=>`<div class="file"><div class="t">${esc(c.name)}<small>character file · FBX or GLB from Mixamo</small></div><label>Choose file<input type="file" accept=".fbx,.glb,.gltf" data-char="${c.id}"></label></div>`).join('');
  $('#tab-setup').innerHTML=`<div class="note">Grown-ups corner. Download characters and animations from Mixamo (see README) then add them here, or copy them into the assets folder.</div>
  <h3>Picture quality</h3><div class="row"><button class="chip ${S.quality==='high'?'sel':''}" data-act="quality" data-v="high">High</button><button class="chip ${S.quality==='lite'?'sel':''}" data-act="quality" data-v="lite">Lite (faster)</button></div>
  <h3>Dancer model</h3>${chars}
  <h3>Animations</h3>${row('idle','Waiting around','Idle or Happy Idle')}${row('finale','Finish pose','Victory or Clapping')}${ORDER.map(id=>row(id,MOVES[id].emoji+' '+MOVES[id].name,'')).join('')}`;
}
function renderAll(){renderStyle();renderRoutine();renderMe();renderSetup();updCoins();}

$('#panel').addEventListener('click',async e=>{
  const el=e.target.closest('[data-act]');if(!el)return;const a=el.dataset.act,d=el.dataset;
  if(a==='style'){const cost=+d.cost,key=d.cat+':'+d.val;if(!owns(key,cost)&&!buy(key,cost))return;S.style[d.cat]=d.val;save();applyStyle();renderStyle();}
  else if(a==='dancer'){const cost=+d.cost,key='char:'+d.id;if(!owns(key,cost)&&!buy(key,cost))return;S.style.dancer=d.id;save();$('#load').classList.remove('hide');ready=false;try{await loadDancer();}catch(err){showFatal(err);return;}ready=true;$('#load').classList.add('hide');renderAll();}
  else if(a==='prev'){e.stopPropagation();if(!owns('move:'+d.id,MOVES[d.id].cost)){toast('Unlock it to preview 🔒');return;}G.pv={id:d.id,start:nowP()};}
  else if(a==='addmove'){const m=MOVES[d.id];if(!owns('move:'+d.id,m.cost)){if(buy('move:'+d.id,m.cost))renderRoutine();return;}if(S.routine.length>=8){toast('Routine is full (8 moves)');return;}S.routine.push(d.id);save();renderRoutine();G.pv={id:d.id,start:nowP()};}
  else if(a==='slot'){S.routine.splice(+d.i,1);save();renderRoutine();}
  else if(a==='stage'){if(!owns('stage:'+d.id,+d.cost)&&!buy('stage:'+d.id,+d.cost))return;S.stage=d.id;save();world.setStage(d.id);dancer.root.position.y=world.cur.dancerY||0;renderRoutine();}
  else if(a==='bpm'){S.bpm=+d.v;save();renderRoutine();}
  else if(a==='easy'){S.easy=!S.easy;save();renderRoutine();}
  else if(a==='perform')startPerform(true);
  else if(a==='show')startPerform(false);
  else if(a==='clear'){S.routine=[];save();renderRoutine();}
  else if(a==='save'){if(!S.routine.length){toast('Add some moves first!');return;}if(S.saved.length>=8){toast('8 saved routines is the max, delete one');return;}const n=(prompt('Name your routine:','Routine '+(S.saved.length+1))||'').trim();if(!n)return;S.saved.push({name:n.slice(0,16),moves:S.routine.slice()});save();renderRoutine();toast('Saved! 💾');}
  else if(a==='loadr'){S.routine=S.saved[+d.i].moves.filter(m=>MOVES[m]);save();renderRoutine();toast('Loaded!');}
  else if(a==='delr'){S.saved.splice(+d.i,1);save();renderRoutine();}
  else if(a==='quality'){S.quality=d.v;save();world.setQuality(S.quality);renderSetup();}
  else if(a==='unimport'){await idbDel('anim:'+d.id);const ent=d.id==='idle'?CFG.idle:d.id==='finale'?CFG.finale:MOVES[d.id];await loadClip(d.id,ent);renderAll();toast('Removed');}
  else if(a==='reset'){if(confirm('Delete everything and start again?')){localStorage.removeItem(SAVE_KEY);S=loadSave();renderAll();}}
});
$('#panel').addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0];if(!f)return;
  const ext=f.name.split('.').pop().toLowerCase();if(!['fbx','glb','gltf','bvh'].includes(ext)){toast('Please choose an .fbx, .glb or .bvh file');return;}
  const buffer=await f.arrayBuffer();
  if(e.target.dataset.anim){
    const id=e.target.dataset.anim;toast('Loading animation…');
    await idbSet('anim:'+id,{buffer,ext:ext==='gltf'?'glb':ext});
    const ent=id==='idle'?CFG.idle:id==='finale'?CFG.finale:MOVES[id];
    const ok=await loadClip(id,ent);
    if(!ok){await idbDel('anim:'+id);await loadClip(id,ent);toast('That file did not work. Use a Mixamo FBX.');}else{toast('Animation added ✨');if(MOVES[id])G.pv={id,start:nowP()};}
    renderAll();
  }else if(e.target.dataset.char){
    const cid=e.target.dataset.char;toast('Loading dancer…');
    await idbSet('char:'+cid,{buffer,ext:ext==='gltf'?'glb':ext});
    $('#load').classList.remove('hide');ready=false;
    try{await loadDancer();ready=true;$('#load').classList.add('hide');renderAll();toast('New dancer ready ✨');}
    catch(err){await idbDel('char:'+cid);try{await loadDancer();ready=true;}catch(e2){}$('#load').classList.add('hide');toast('That file did not work. It must be a rigged character.');}
  }
});
$('#panel').addEventListener('input',e=>{if(e.target.id==='nameIn'){S.name=e.target.value||'Star';save();}});
$('#tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('on',x===b));document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('on',x.id==='tab-'+b.dataset.tab));if(b.dataset.tab==='me')renderMe();});
$('#exitBtn').addEventListener('click',()=>endPerform(false));
$('#result').addEventListener('click',e=>{const b=e.target.closest('[data-r]');if(!b)return;$('#result').classList.add('hidden');document.body.classList.remove('perf');G.mode='idle';requestAnimationFrame(resizeAll);renderMe();renderRoutine();if(b.dataset.r==='again')startPerform(true);});
$('#muteBtn').addEventListener('click',()=>{A.muted=!A.muted;$('#muteBtn').textContent=A.muted?'🔇':'🔊';if(A.gain)A.gain.gain.value=A.muted?0:.7;});

/* ============ start ============ */
function showFatal(err){
  console.error(err);
  $('#load').classList.remove('hide');$('.sp').style.display='none';
  setLoad('Oops, the game could not start',String(err&&err.message||err)+' · Open the game from a web address (see README), not by double clicking the file.');
}
async function boot(){
  try{
    const[mv,ch]=await Promise.all([fetchJson('assets/moves.json'),fetchJson('assets/characters.json')]);
    CFG.idle=mv.idle||CFG.idle;CFG.finale=mv.finale||CFG.finale;
    CHARS=ch.characters;ORDER=mv.moves.map(m=>m.id);MOVES=Object.fromEntries(mv.moves.map(m=>[m.id,m]));
    S.routine=S.routine.filter(id=>MOVES[id]);
    world=new World(glCanvas);world.setQuality(S.quality);resizeAll();
    world.setStage(S.stage);
    dancer=new Dancer(world.scene);
    await loadDancer();
    world.setStage(S.stage);dancer.root.position.y=world.cur.dancerY||0;
    renderAll();resizeAll();ready=true;
    $('#load').classList.add('hide');
    window.__game={S,G,dancer,world,startPerform,tapGame,MOVES};
  }catch(err){showFatal(err);}
}
requestAnimationFrame(frame);
boot();
if('serviceWorker' in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('sw.js').catch(()=>{});
