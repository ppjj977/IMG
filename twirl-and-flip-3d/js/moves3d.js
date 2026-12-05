/* Built-in keyframed animations, used for any move that has no Mixamo file.
   Angles are in degrees. Arm and leg angles are measured from hanging straight down.
   a = raise sideways, f = swing forward (+) or back (-), e = elbow bend forward, ec = elbow bend inward,
   s = leg out to the side, l = leg lift forward (+) or back (-), k = knee bend. */
const BASE={t:0,sb:0,tw:0,h:0,nod:0,
  la:12,lf:0,lel:0,lec:0, ra:12,rf:0,rel:0,rec:0,
  ls:4,ll:0,lk:0, rs:4,rl:0,rk:0};
const P=o=>Object.assign({},BASE,o);
const sm=t=>t*t*(3-2*t);
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const seg=(u,a,b)=>clamp((u-a)/(b-a));
const S=Math.sin,PI=Math.PI,TAU=PI*2;

export function poseAt(keys,u){
  const n=keys.length-1,f=clamp(u)*n,i=Math.min(Math.floor(f),n-1),k=f-i,e=k+(sm(k)-k)*.65,a=keys[i],b=keys[i+1],o={};
  for(const key in BASE)o[key]=a[key]+(b[key]-a[key])*e;
  return o;
}

/* root(u) returns {x,z,y,rx,ry,rz,free}
   rx: flip forward (+) or backward (-), ry: turn, rz: cartwheel (negative rolls to the right)
   free: use y as the hips height change in metres instead of the automatic keep-feet-on-the-floor height */
export const BUILTIN={
  idle:{dur:3,loop:true,
    keys:(u)=>P({la:14+3*S(u*TAU),ra:14+3*S(u*TAU+1),lk:5+4*S(u*TAU*2),rk:5+4*S(u*TAU*2),t:2*S(u*TAU),h:3*S(u*TAU+.5)}),
    root:u=>({x:.02*S(u*TAU),y:0})},
  finale:{dur:2,
    keys:u=>poseAt([P({}),P({la:160,ra:160,ls:10,rs:10,t:-6}),P({la:160,ra:160,ls:14,rs:14,t:-8,lk:10,rk:10}),P({la:160,ra:160,ls:10,rs:10,t:-6}),P({la:160,ra:160,ls:10,rs:10,t:-6})],u),
    root:u=>({y:.07*Math.abs(S(u*PI*3))*seg(u,.2,1)})},
  starjump:{dur:2,
    keys:u=>poseAt([P({}),P({la:5,ra:5,lk:35,rk:35,t:10}),P({la:150,ra:150,ls:32,rs:32,lk:6,rk:6,t:-4}),P({la:55,ra:55,lk:30,rk:30,t:6}),P({})],u),
    root:u=>({y:.55*S(PI*seg(u,.22,.78))})},
  cartwheel:{dur:2.2,
    keys:u=>poseAt([P({}),P({la:170,ra:170,ls:40,rs:40}),P({la:172,ra:172,ls:42,rs:42}),P({la:172,ra:172,ls:42,rs:42}),P({})],u),
    root:u=>{const r=seg(u,.25,.75),x=u<.25?-.6*sm(seg(u,0,.25)):u<.75?-.6+1.2*r:.6*(1-sm(seg(u,.75,1)));return{x,rz:-360*r,y:.3*S(PI*r),free:true};}},
  pirouette:{dur:2.2,
    keys:u=>poseAt([P({}),P({la:150,ra:150,lec:55,rec:55,ll:70,ls:40,lk:125,rk:6}),P({la:150,ra:150,lec:55,rec:55,ll:70,ls:40,lk:125}),P({la:150,ra:150,lec:55,rec:55,ll:70,ls:40,lk:125}),P({})],u),
    root:u=>({ry:720*seg(u,.2,.8),y:.04*S(PI*seg(u,.15,.85))})},
  disco:{dur:2,
    keys:u=>poseAt([P({}),P({la:145,lel:25,ra:20,t:6,sb:10,rk:25,lk:5}),P({ra:145,rel:25,la:20,t:6,sb:-10,lk:25,rk:5}),P({la:145,lel:25,ra:20,t:6,sb:10,rk:25,lk:5}),P({})],u),
    root:u=>({x:.12*S(u*TAU*2),y:0})},
  splitleap:{dur:2,
    keys:u=>poseAt([P({}),P({la:60,ra:60,lk:25,rk:25,t:10}),P({la:110,ra:110,ls:80,rs:80,ll:6,rl:6,t:0}),P({la:70,ra:70,ls:20,rs:20,lk:30,rk:30}),P({})],u),
    root:u=>({y:.6*S(PI*seg(u,.2,.8))})},
  balance:{dur:2.4,
    keys:u=>poseAt([P({}),P({la:90,ra:90}),P({la:150,ra:60,lec:30,ls:84,ll:8,lk:0,rs:0,sb:-12,h:6}),P({la:150,ra:60,lec:30,ls:84,ll:8,lk:0,rs:0,sb:-12,h:6}),P({})],u),
    root:u=>({y:.02*S(PI*seg(u,.12,.88)),rz:1.2*S(u*TAU*3)*S(PI*u)})},
  wave:{dur:2,
    keys:u=>poseAt([P({}),P({la:130,lec:35,ra:30,sb:10,h:8,lk:15}),P({ra:130,rec:35,la:30,sb:-10,h:-8,rk:15}),P({la:130,lec:35,ra:30,sb:10,h:8,lk:15}),P({})],u),
    root:u=>({x:.1*S(u*TAU*2),y:0})},
  tuck:{dur:2,
    keys:u=>poseAt([P({}),P({la:70,ra:70,lk:35,rk:35,t:12}),P({la:30,ra:30,lf:70,rf:70,ll:105,rl:105,lk:130,rk:130,ls:6,rs:6,t:30}),P({la:100,ra:100,ll:30,rl:30,lk:30,rk:30}),P({})],u),
    root:u=>({rx:-360*seg(u,.28,.72),y:.95*S(PI*seg(u,.2,.8)),free:true})},
  handstand:{dur:2.4,
    keys:u=>poseAt([P({}),P({la:150,ra:150,ls:8,rs:8,t:8}),P({la:178,ra:178,ls:12,rs:12,rf:0,t:0}),P({la:150,ra:150,ls:8,rs:8,t:8}),P({})],u),
    root:u=>{const r=u<.5?sm(seg(u,.12,.4)):1-sm(seg(u,.6,.88));return{rx:180*r+2*S(u*TAU*5)*r*r*r,y:.3*r,free:true};}}
};
