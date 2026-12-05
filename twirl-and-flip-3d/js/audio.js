export const A={ctx:null,gain:null,noise:null,muted:false,timer:0,next:0,step:0,shift:0,beat:.57};
export function initAudio(){
  if(A.ctx){if(A.ctx.state==='suspended')A.ctx.resume();return;}
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
  A.ctx=new AC();A.gain=A.ctx.createGain();A.gain.gain.value=A.muted?0:.7;A.gain.connect(A.ctx.destination);
  const b=A.ctx.createBuffer(1,A.ctx.sampleRate,A.ctx.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;A.noise=b;
}
const freq=m=>440*Math.pow(2,(m-69)/12);
function tone(f,t,d,type,v){const o=A.ctx.createOscillator(),g=A.ctx.createGain();o.type=type;o.frequency.value=f;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(v,t+.01);g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g);g.connect(A.gain);o.start(t);o.stop(t+d+.05);}
function kick(t){const o=A.ctx.createOscillator(),g=A.ctx.createGain();o.frequency.setValueAtTime(150,t);o.frequency.exponentialRampToValueAtTime(42,t+.12);g.gain.setValueAtTime(.9,t);g.gain.exponentialRampToValueAtTime(.001,t+.22);o.connect(g);g.connect(A.gain);o.start(t);o.stop(t+.25);}
function hit(t,d,v,hp){const s=A.ctx.createBufferSource(),f=A.ctx.createBiquadFilter(),g=A.ctx.createGain();s.buffer=A.noise;f.type='highpass';f.frequency.value=hp;g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.001,t+d);s.connect(f);f.connect(g);g.connect(A.gain);s.start(t);s.stop(t+d+.02);}
const ROOTS=[0,-5,-3,-7],PENT=[0,2,4,7,9,12,14],LEAD=[4,-1,2,-1,3,-1,4,5,2,-1,3,-1,1,0,2,-1];
function sched(step,t){
  const bar=Math.floor(step/16),s=step%16,base=60+ROOTS[bar%4]+A.shift;
  if(s%4===0)kick(t);
  if(s%4===2)hit(t,.05,.3,7000);else if(s%2===1)hit(t,.03,.12,8000);
  if(s===4||s===12)hit(t,.14,.35,1800);
  if(bar>=1){
    if(s===0||s===6||s===10)tone(freq(base-24),t,A.beat*.45,'sawtooth',.14);
    const li=LEAD[s];if(li>=0)tone(freq(base+12+PENT[li]),t,A.beat*.4,'triangle',.14);
    if(s===0)tone(freq(base),t,A.beat*3.5,'sine',.07);
  }
}
/* startPerf: performance.now()/1000 time at which bar 1 starts */
export function startMusic(startPerf,shift){
  initAudio();if(!A.ctx)return;
  A.shift=shift||0;
  const lead=startPerf-performance.now()/1000;A.next=A.ctx.currentTime+Math.max(.05,lead);A.step=0;
  clearInterval(A.timer);
  A.timer=setInterval(()=>{while(A.next<A.ctx.currentTime+.14){sched(A.step,A.next);A.next+=A.beat/4;A.step++;}},25);
}
export function stopMusic(){clearInterval(A.timer);A.timer=0;}
