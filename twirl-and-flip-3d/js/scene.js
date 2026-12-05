import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

const TAU=Math.PI*2;
function ctex(w,h,draw,repeat){
  const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
  if(repeat){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(repeat[0],repeat[1]);}
  return t;
}
function rnd(seed){let s=seed;return()=>{s=(s*16807)%2147483647;return(s-1)/2147483646;};}
function glowTex(){return ctex(128,128,(c,w,h)=>{const g=c.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.3,'rgba(255,255,255,.45)');g.addColorStop(1,'rgba(255,255,255,0)');c.fillStyle=g;c.fillRect(0,0,w,h);});}
function textTex(text,w,h,font,fill,bg){return ctex(w,h,(c)=>{if(bg){c.fillStyle=bg;c.fillRect(0,0,w,h);}c.fillStyle=fill;c.font=font;c.textAlign='center';c.textBaseline='middle';c.fillText(text,w/2,h/2+4);});}
const box=(w,h,d,mat)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.castShadow=m.receiveShadow=true;return m;};
const std=(c,r=.7,m=0)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m});

/* ------------------------------- stage builders ------------------------------- */
function buildGym(){
  const g=new THREE.Group(),L=[];
  const floorTex=ctex(1024,1024,(c,w,h)=>{
    const gr=c.createLinearGradient(0,0,w,h);gr.addColorStop(0,'#4f86f2');gr.addColorStop(1,'#3a63d6');c.fillStyle=gr;c.fillRect(0,0,w,h);
    c.strokeStyle='rgba(255,255,255,.14)';c.lineWidth=2;for(let i=0;i<=16;i++){c.beginPath();c.moveTo(i*w/16,0);c.lineTo(i*w/16,h);c.stroke();c.beginPath();c.moveTo(0,i*h/16);c.lineTo(w,i*h/16);c.stroke();}
    c.strokeStyle='#fff';c.lineWidth=10;c.strokeRect(70,70,w-140,h-140);
    c.beginPath();c.arc(w/2,h/2,230,0,TAU);c.lineWidth=8;c.stroke();
    c.fillStyle='#ff4f9a';c.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?85:190;c.lineTo(w/2+Math.cos(a)*r,h/2+Math.sin(a)*r);}c.closePath();c.fill();
    c.strokeStyle='#fff';c.lineWidth=6;c.stroke();
  });
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(12,12),new THREE.MeshStandardMaterial({map:floorTex,roughness:.38,metalness:.05}));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;g.add(floor);
  const wallTex=ctex(512,512,(c,w,h)=>{const gr=c.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#cfe6ff');gr.addColorStop(1,'#fdeef8');c.fillStyle=gr;c.fillRect(0,0,w,h);});
  const back=new THREE.Mesh(new THREE.PlaneGeometry(22,8),new THREE.MeshStandardMaterial({map:wallTex,roughness:.95}));back.position.set(0,4,-5.5);back.receiveShadow=true;g.add(back);
  for(const s of[-1,1]){const w=new THREE.Mesh(new THREE.PlaneGeometry(14,8),new THREE.MeshStandardMaterial({color:0xe8d9f2,roughness:.95}));w.position.set(s*7,4,0);w.rotation.y=-s*Math.PI/2;g.add(w);}
  const skyTex=ctex(256,256,(c,w,h)=>{const gr=c.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#6fb9ff');gr.addColorStop(1,'#d8efff');c.fillStyle=gr;c.fillRect(0,0,w,h);c.fillStyle='rgba(255,255,255,.8)';c.beginPath();c.ellipse(70,150,50,16,0,0,TAU);c.ellipse(180,100,60,18,0,0,TAU);c.fill();});
  for(let i=-1;i<=1;i++){
    const win=new THREE.Mesh(new THREE.PlaneGeometry(2.4,3),new THREE.MeshBasicMaterial({map:skyTex}));win.position.set(i*4.2,3.6,-5.45);g.add(win);
    const fm=std(0xffffff,.6);for(const[x,y,w,h]of[[0,1.5,2.5,.12],[0,-1.5,2.5,.12],[-1.25,0,.12,3],[1.25,0,.12,3],[0,0,.08,3],[0,0,2.4,.08]]){const b=box(w,h,.12,fm);b.position.set(i*4.2+x,3.6+y,-5.4);g.add(b);}
    const shaft=new THREE.Mesh(new THREE.PlaneGeometry(2.6,7),new THREE.MeshBasicMaterial({map:ctex(64,256,(c,w,h)=>{const gr=c.createLinearGradient(0,0,0,h);gr.addColorStop(0,'rgba(255,250,220,.55)');gr.addColorStop(1,'rgba(255,250,220,0)');c.fillStyle=gr;c.fillRect(0,0,w,h);}),transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,opacity:.18,side:THREE.DoubleSide}));
    shaft.position.set(i*4.2+1.2,2.4,-4.2);shaft.rotation.set(-.15,0,-.25);g.add(shaft);
  }
  const banner=new THREE.Mesh(new THREE.PlaneGeometry(4.6,.9),new THREE.MeshStandardMaterial({map:textTex('TWIRL & FLIP',512,100,'900 62px Trebuchet MS, sans-serif','#fff','#d94a82'),roughness:.8}));banner.position.set(0,6.6,-5.3);g.add(banner);
  // gymnastics rings
  const gold=std(0xf3c36e,.3,.8);for(const x of[-1.7,1.7]){for(const dx of[-.3,.3]){const r=new THREE.Mesh(new THREE.TorusGeometry(.12,.012,12,32),gold);r.position.set(x+dx,2.2,-3.5);r.rotation.y=.4;g.add(r);const rope=new THREE.Mesh(new THREE.CylinderGeometry(.01,.01,4.4,6),std(0x9a7a5a));rope.position.set(x+dx,4.4,-3.5);g.add(rope);}}
  // vault + mats
  const vault=new THREE.Group();const leather=std(0xc2453f,.55);const vt=box(1.5,.2,.7,leather);vt.position.set(0,.95,0);vault.add(vt);for(const x of[-.6,.6]){const lg=box(.1,.9,.5,std(0x777777,.4,.7));lg.position.set(x,.45,0);vault.add(lg);}vault.position.set(-3.4,0,-3.2);vault.rotation.y=.3;g.add(vault);
  for(let i=0;i<3;i++){const m=box(1.6-i*.2,.22,1.1-i*.1,std([0xff6fb5,0x7a4bff,0x2fc4b2][i],.8));m.position.set(3.6,.11+i*.22,-3.4);m.rotation.y=-.2;g.add(m);}
  // bunting
  const cols=[0xff4f9a,0x7a4bff,0xffd23f,0x2fc4b2];const tri=new THREE.BufferGeometry();tri.setAttribute('position',new THREE.BufferAttribute(new Float32Array([-.18,0,0,.18,0,0,0,-.34,0]),3));tri.computeVertexNormals();
  for(let i=0;i<26;i++){const t=i/25,x=-10+t*20,sag=Math.sin(t*Math.PI)*-.5;const m=new THREE.Mesh(tri,new THREE.MeshBasicMaterial({color:cols[i%4],side:THREE.DoubleSide}));m.position.set(x,5.6+sag,-5);g.add(m);}
  const key=new THREE.SpotLight(0xfff1dd,70,18,.55,.5,1.6);key.position.set(1.2,5.5,3.2);key.target.position.set(0,.9,0);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.bias=-.0004;key.shadow.radius=4;key.shadow.camera.near=2;key.shadow.camera.far=14;g.add(key,key.target);
  const rim=new THREE.DirectionalLight(0x9cc4ff,.9);rim.position.set(-3,3,-3);g.add(rim);
  const fill=new THREE.HemisphereLight(0xeaf3ff,0x8a7ac0,.45);g.add(fill);
  return{group:g,bg:0xcfe6ff,fog:[0xdfeeff,14,30],bloom:.1,exposure:.95,update(){}};
}

function buildDisco(){
  const g=new THREE.Group();
  const tiles=[];const tileGeo=new THREE.PlaneGeometry(.96,.96);
  for(let x=-5;x<=5;x++)for(let z=-4;z<=3;z++){const m=new THREE.Mesh(tileGeo,new THREE.MeshStandardMaterial({color:0x111018,emissive:0x000000,roughness:.2,metalness:.3}));m.rotation.x=-Math.PI/2;m.position.set(x,.001,z);m.receiveShadow=true;g.add(m);tiles.push({m,x,z});}
  const wall=new THREE.Mesh(new THREE.PlaneGeometry(26,10),new THREE.MeshStandardMaterial({color:0x0b0618,roughness:1}));wall.position.set(0,5,-5);g.add(wall);
  const neon=new THREE.Mesh(new THREE.PlaneGeometry(4.4,1.3),new THREE.MeshBasicMaterial({map:textTex('DANCE',512,150,'900 110px Trebuchet MS, sans-serif','#ff7aea',null),transparent:true,toneMapped:false}));neon.position.set(0,4,-4.9);g.add(neon);
  const spk=[];for(const s of[-1,1]){for(let i=0;i<2;i++){const b=box(1.1,1.5,.9,std(0x15101f,.8));b.position.set(s*4.2,.75+i*1.5,-3.8);g.add(b);const cone=new THREE.Mesh(new THREE.CylinderGeometry(.36,.28,.12,24),std(0x07040c,.6));cone.rotation.x=Math.PI/2;cone.position.set(s*4.2,.75+i*1.5,-3.33);g.add(cone);spk.push(cone);}}
  const ball=new THREE.Mesh(new THREE.IcosahedronGeometry(.55,2),new THREE.MeshStandardMaterial({color:0xffffff,metalness:1,roughness:.12,flatShading:true}));ball.position.set(0,5.4,-1.5);g.add(ball);
  const wire=new THREE.Mesh(new THREE.CylinderGeometry(.01,.01,3,6),std(0x888888));wire.position.set(0,7,-1.5);g.add(wire);
  const beams=[],cols=[0xff3fa0,0x4fc3ff,0xffe66d,0x8f5bff,0x3fffa0];
  for(let i=0;i<5;i++){
    const sl=new THREE.SpotLight(cols[i],25,16,.22,.6,1.5);sl.position.set(-4+i*2,6.2,-2);sl.target.position.set(0,0,0);g.add(sl,sl.target);
    const cone=new THREE.Mesh(new THREE.CylinderGeometry(.04,.7,7.5,24,1,true),new THREE.MeshBasicMaterial({color:cols[i],transparent:true,opacity:.05,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
    cone.geometry.translate(0,-3.75,0);cone.position.copy(sl.position);g.add(cone);beams.push({sl,cone,i});
  }
  const key=new THREE.SpotLight(0xffe0f5,60,16,.5,.6,1.6);key.position.set(.8,5,3);key.target.position.set(0,.9,0);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.bias=-.0004;key.shadow.radius=4;g.add(key,key.target);
  g.add(new THREE.HemisphereLight(0x6a4cff,0x1a0830,.35));
  const rim=new THREE.DirectionalLight(0xff4fb0,1.1);rim.position.set(-3,3,-3);g.add(rim);
  return{group:g,bg:0x0a0418,fog:[0x0a0418,10,26],bloom:.5,exposure:1,
    update(T,bp,pulse){
      ball.rotation.y=T*.8;
      for(const t of tiles){const h=((t.x*37+t.z*61)*3+T*70)%360,on=((t.x+t.z+Math.floor(T*2))&1)?1:.35;t.m.material.emissive.setHSL(h/360,.9,.16*on+pulse*.1);t.m.material.color.setHSL(h/360,.5,.08);}
      for(const b of beams){const a=Math.sin(T*1.1+b.i*1.7)*.9,c=Math.cos(T*.9+b.i*2.3)*.9;b.sl.target.position.set(a*3,0,c*1.5);b.sl.target.updateMatrixWorld();
        b.cone.quaternion.setFromUnitVectors(new THREE.Vector3(0,-1,0),new THREE.Vector3(a*3-b.sl.position.x,-b.sl.position.y,c*1.5-b.sl.position.z).normalize());}
      for(const s of spk)s.scale.setScalar(1+pulse*.18);
    }};
}

function buildBeam(){
  const g=new THREE.Group(),BEAM_H=.14;
  const floorTex=ctex(512,512,(c,w,h)=>{const gr=c.createLinearGradient(0,0,w,h);gr.addColorStop(0,'#3d63c9');gr.addColorStop(1,'#25409a');c.fillStyle=gr;c.fillRect(0,0,w,h);c.strokeStyle='rgba(255,255,255,.12)';c.lineWidth=2;for(let i=0;i<=8;i++){c.beginPath();c.moveTo(i*w/8,0);c.lineTo(i*w/8,h);c.stroke();c.beginPath();c.moveTo(0,i*h/8);c.lineTo(w,i*h/8);c.stroke();}},[2,2]);
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(26,26),new THREE.MeshStandardMaterial({map:floorTex,roughness:.5}));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;g.add(floor);
  const wall=new THREE.Mesh(new THREE.PlaneGeometry(40,14),new THREE.MeshStandardMaterial({color:0x0b1334,roughness:1}));wall.position.set(0,7,-12);g.add(wall);
  // crowd on tiers
  const R=rnd(7),crowd=new THREE.InstancedMesh(new THREE.SphereGeometry(.17,10,10),new THREE.MeshStandardMaterial({roughness:.9}),90),body=new THREE.InstancedMesh(new THREE.CapsuleGeometry(.2,.35,4,8),new THREE.MeshStandardMaterial({roughness:.9}),90);
  const m4=new THREE.Matrix4();let n=0;
  for(let row=0;row<4;row++){const tier=box(24,.5+row*.5,1.2,std(0x131c44,1));tier.position.set(0,(.5+row*.5)/2,-6.5-row*1.3);g.add(tier);
    for(let i=0;i<22&&n<90;i++){const x=-10+i*.95+R()*.3,y=.5+row*.5;m4.setPosition(x,y+.75,-6.5-row*1.3);crowd.setMatrixAt(n,m4);crowd.setColorAt(n,new THREE.Color().setHSL(R(),.35,.3));m4.setPosition(x,y+.4,-6.5-row*1.3);body.setMatrixAt(n,m4);body.setColorAt(n,new THREE.Color().setHSL(R(),.5,.25));n++;}}
  crowd.count=n;body.count=n;g.add(crowd,body);
  // beam
  const wood=ctex(512,64,(c,w,h)=>{const gr=c.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#e6c291');gr.addColorStop(1,'#b98c58');c.fillStyle=gr;c.fillRect(0,0,w,h);c.strokeStyle='rgba(120,80,40,.18)';for(let i=0;i<40;i++){c.beginPath();c.moveTo(0,Math.random()*h);c.lineTo(w,Math.random()*h);c.stroke();}});
  const bm=new THREE.Mesh(new THREE.BoxGeometry(5,BEAM_H,.14),new THREE.MeshStandardMaterial({map:wood,roughness:.55}));bm.position.y=BEAM_H/2;bm.castShadow=bm.receiveShadow=true;g.add(bm);
  for(const x of[-2,2]){const l=box(.12,BEAM_H,.5,std(0x6d6d78,.4,.8));l.position.set(x,BEAM_H/2,0);g.add(l);}
  // flashes
  const flashes=[];const gt=glowTex();for(let i=0;i<14;i++){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:gt,color:0xffffff,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false}));s.position.set(-9+R()*18,1.5+R()*3.5,-6.2-R()*3.5);s.scale.setScalar(.9);g.add(s);flashes.push({s,t:R()*8});}
  const spots=[];for(const x of[-3,0,3]){const sl=new THREE.SpotLight(0xdfe8ff,30,20,.3,.7,1.5);sl.position.set(x*1.4,8,2);sl.target.position.set(x*.2,0,0);g.add(sl,sl.target);}
  const key=new THREE.SpotLight(0xfff0e0,75,18,.5,.5,1.6);key.position.set(1.2,5.5,3.2);key.target.position.set(0,.9,0);key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.bias=-.0004;key.shadow.radius=4;g.add(key,key.target);
  g.add(new THREE.HemisphereLight(0x8faaff,0x1b2150,.5));
  const rim=new THREE.DirectionalLight(0xa6c4ff,.9);rim.position.set(-3,3,-3);g.add(rim);
  return{group:g,bg:0x0a1030,fog:[0x0a1030,14,34],bloom:.2,exposure:1,dancerY:BEAM_H,
    update(T){for(const f of flashes){const k=(T*.7+f.t)%6;f.s.material.opacity=k<.12?1-k/.12:0;}}};
}

function buildGarden(){
  const g=new THREE.Group(),R=rnd(11);
  const sky=new THREE.Mesh(new THREE.SphereGeometry(60,32,16),new THREE.MeshBasicMaterial({side:THREE.BackSide,fog:false,map:ctex(32,256,(c,w,h)=>{const gr=c.createLinearGradient(0,0,0,h);gr.addColorStop(0,'#4aa9ff');gr.addColorStop(.55,'#b9e6ff');gr.addColorStop(.7,'#fff3cf');gr.addColorStop(1,'#fff3cf');c.fillStyle=gr;c.fillRect(0,0,w,h);})}));g.add(sky);
  const grassTex=ctex(512,512,(c,w,h)=>{c.fillStyle='#68c24f';c.fillRect(0,0,w,h);const r=rnd(3);for(let i=0;i<5000;i++){c.fillStyle=`hsl(${95+r()*30} ${50+r()*25}% ${32+r()*22}%)`;c.fillRect(r()*w,r()*h,2,5);}},[6,6]);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(80,80),new THREE.MeshStandardMaterial({map:grassTex,roughness:1}));ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;g.add(ground);
  const path=new THREE.Mesh(new THREE.CircleGeometry(2.6,48),new THREE.MeshStandardMaterial({color:0xe8d9a8,roughness:1}));path.rotation.x=-Math.PI/2;path.position.y=.004;path.receiveShadow=true;g.add(path);
  for(const[x,z,r]of[[-14,-22,11],[12,-26,14],[0,-34,16],[-30,-14,10]]){const h=new THREE.Mesh(new THREE.SphereGeometry(r,32,16),std(0x7cc86a,1));h.position.set(x,-r*.55,z);g.add(h);}
  const leaf=[0x3fa84a,0x4cb855,0x2f9a44];
  for(let i=0;i<12;i++){const x=(i%2?1:-1)*(5+R()*9),z=-3-R()*14,t=new THREE.Group();const tr=new THREE.Mesh(new THREE.CylinderGeometry(.14,.2,1.4,8),std(0x7a5232,1));tr.position.y=.7;tr.castShadow=true;t.add(tr);
    for(let k=0;k<3;k++){const f=new THREE.Mesh(new THREE.IcosahedronGeometry(1.1-k*.2,1),new THREE.MeshStandardMaterial({color:leaf[k],roughness:.9,flatShading:true}));f.position.set(0,1.8+k*.7,0);f.castShadow=true;t.add(f);}
    t.position.set(x,0,z);t.scale.setScalar(.9+R()*.7);g.add(t);}
  const flowers=new THREE.InstancedMesh(new THREE.SphereGeometry(.07,8,8),new THREE.MeshStandardMaterial({roughness:.6}),220),stems=new THREE.InstancedMesh(new THREE.CylinderGeometry(.008,.008,.3,5),std(0x3f9a3f,1),220);
  const m4=new THREE.Matrix4(),fc=[0xff7ab8,0xffe066,0xffffff,0xc9a0ff,0xff9a5a];
  for(let i=0;i<220;i++){let x,z;do{x=(R()-.5)*22;z=(R()-.5)*16-1;}while(Math.hypot(x,z)<2.4);m4.setPosition(x,.3,z);flowers.setMatrixAt(i,m4);flowers.setColorAt(i,new THREE.Color(fc[i%5]));m4.setPosition(x,.15,z);stems.setMatrixAt(i,m4);}
  g.add(flowers,stems);
  const sun=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex(),color:0xfff1a0,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,fog:false}));sun.position.set(18,16,-40);sun.scale.setScalar(28);g.add(sun);
  const clouds=[];const ct=ctex(256,128,(c,w,h)=>{c.fillStyle='rgba(255,255,255,.95)';for(const[x,y,r]of[[60,70,34],[110,55,42],[160,70,36],[100,82,38]]){c.beginPath();c.arc(x,y,r,0,TAU);c.fill();}});
  for(let i=0;i<6;i++){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:ct,transparent:true,fog:false,opacity:.95}));s.position.set(-30+i*12,13+R()*6,-35-R()*10);s.scale.set(14,7,1);g.add(s);clouds.push(s);}
  const bf=[];for(let i=0;i<5;i++){const b=new THREE.Group(),mat=new THREE.MeshBasicMaterial({color:[0xff7ab8,0xffb300,0x8f5bff,0x4fc3ff,0xff6a6a][i],side:THREE.DoubleSide});
    const w1=new THREE.Mesh(new THREE.CircleGeometry(.1,8),mat),w2=w1.clone();w1.position.x=-.08;w2.position.x=.08;b.add(w1,w2);b.userData={w1,w2,i};g.add(b);bf.push(b);}
  const sunL=new THREE.DirectionalLight(0xfff0cf,2.2);sunL.position.set(4,7,5);sunL.target.position.set(0,.8,0);sunL.castShadow=true;sunL.shadow.mapSize.set(1024,1024);sunL.shadow.camera.left=-3;sunL.shadow.camera.right=3;sunL.shadow.camera.top=3;sunL.shadow.camera.bottom=-3;sunL.shadow.camera.near=1;sunL.shadow.camera.far=18;sunL.shadow.bias=-.0004;sunL.shadow.radius=4;g.add(sunL,sunL.target);
  g.add(new THREE.HemisphereLight(0xbfe6ff,0x6fbf5a,.6));
  return{group:g,bg:0xbfe6ff,fog:[0xdff4ff,18,55],bloom:.08,exposure:.95,
    update(T){for(const c of clouds){c.position.x+=.004;if(c.position.x>34)c.position.x=-34;}
      for(const b of bf){const i=b.userData.i;b.position.set(Math.sin(T*.5+i*1.3)*4,1.2+Math.sin(T*1.7+i)*.4+i*.15,-1.5+Math.cos(T*.4+i*2)*3);const f=Math.abs(Math.sin(T*10+i))*1.2;b.userData.w1.rotation.y=f;b.userData.w2.rotation.y=-f;b.rotation.y=T*.5+i;}}};
}

/* ------------------------------- the 3D world ------------------------------- */
export class World{
  constructor(canvas){
    this.canvas=canvas;
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
    this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.scene=new THREE.Scene();
    this.camera=new THREE.PerspectiveCamera(32,1,.1,120);
    const pm=new THREE.PMREMGenerator(this.renderer);this.scene.environment=pm.fromScene(new RoomEnvironment(),.04).texture;this.scene.environmentIntensity=.25;
    this.builders={gym:buildGym,disco:buildDisco,beam:buildBeam,garden:buildGarden};
    this.stages={};this.current=null;this.cur=null;this.quality='high';
    this.camAz=0;this.camTarget=new THREE.Vector3(0,.95,0);this.push=0;
    this.makeComposer();
  }
  makeComposer(){
    this.composer=new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene,this.camera));
    this.bloom=new UnrealBloomPass(new THREE.Vector2(256,256),.25,.5,1.05);this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }
  setQuality(q){this.quality=q;this.renderer.shadowMap.enabled=q==='high';this.resize();for(const s of Object.values(this.stages))s.group.traverse(o=>{if(o.material)[].concat(o.material).forEach(m=>m.needsUpdate=true);});}
  setStage(id){
    if(this.cur)this.scene.remove(this.cur.group);
    if(!this.stages[id])this.stages[id]=this.builders[id]();
    this.current=id;this.cur=this.stages[id];this.scene.add(this.cur.group);
    this.scene.background=new THREE.Color(this.cur.bg);this.scene.fog=new THREE.Fog(...this.cur.fog);
    this.renderer.toneMappingExposure=this.cur.exposure;this.bloom.strength=this.cur.bloom;
    return this.cur;
  }
  resize(){
    const r=this.canvas.getBoundingClientRect(),w=Math.max(2,Math.round(r.width)),h=Math.max(2,Math.round(r.height));
    const dpr=Math.min(window.devicePixelRatio||1,this.quality==='high'?2:1.25);
    this.renderer.setPixelRatio(dpr);this.renderer.setSize(w,h,false);this.composer.setPixelRatio(dpr);this.composer.setSize(w,h);
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.aspect=w/h;
  }
  /* hipsY: height of the dancer's hips so the camera can follow jumps */
  frame(T,bp,pulse,hipsY,mode,kick=0){
    if(this.cur)this.cur.update(T,bp,pulse);
    const swing=mode==='perform'?.32:.2;
    this.camAz=Math.sin(T*.35)*swing;
    this.push+=(kick-this.push)*.15;
    const dist=Math.max(4.1,2.3/(.573*Math.min(this.aspect,1.2)))*(1-this.push*.35);
    const ty=.95+Math.max(0,(hipsY-1))*.35,tx=this.camTarget;
    tx.y+=(ty-tx.y)*.12;
    this.camera.position.set(Math.sin(this.camAz)*dist,1.15+Math.sin(T*.2)*.06+this.push*.2,Math.cos(this.camAz)*dist);
    this.camera.lookAt(tx);
    if(this.quality==='high')this.composer.render();else this.renderer.render(this.scene,this.camera);
  }
}
