import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {BVHLoader} from 'three/addons/loaders/BVHLoader.js';

const HEIGHT=1.62; // metres, every character is scaled to this

/* Load a model or animation file (.glb/.gltf/.fbx) from a url or an ArrayBuffer. */
export async function loadModel(src){
  const ext=(src.ext||String(src.url).split('?')[0].split('.').pop()).toLowerCase();
  if(ext==='bvh'){ // motion-capture file: a bare skeleton plus one animation
    const text=src.buffer?new TextDecoder().decode(src.buffer):await (await fetch(src.url)).text();
    const {skeleton,clip}=new BVHLoader().parse(text);
    const group=new THREE.Group();group.add(skeleton.bones[0]);
    const helper=new THREE.SkeletonHelper(skeleton.bones[0]);helper.skeleton=skeleton;
    group.userData.mixerRoot=helper;group.userData.bvh=true;group.animations=[clip];
    return group;
  }
  if(ext==='fbx'){
    const l=new FBXLoader();
    return src.buffer?l.parse(src.buffer,''):await l.loadAsync(src.url);
  }
  const l=new GLTFLoader();
  const g=src.buffer?await l.parseAsync(src.buffer,''):await l.loadAsync(src.url);
  g.scene.animations=g.animations;
  return g.scene;
}

const rgb2hsv=(r,g,b)=>{const mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;let h=0;if(d){if(mx===r)h=((g-b)/d+6)%6;else if(mx===g)h=(b-r)/d+2;else h=(r-g)/d+4;h*=60;}return[h,mx?d/mx:0,mx];};
const inHue=(h,[a,b])=>a<=b?(h>=a&&h<=b):(h>=a||h<=b);

export class Dancer{
  constructor(scene){
    this.scene=scene;
    this.root=new THREE.Group();scene.add(this.root);
    this.model=null;this.skinned=null;this.hips=null;this.bones={};
    this.mixer=null;this.actions={};this.clips={};this.rest={};this.hipsRestLen=1;
    this.tint={};this.atlas=null;this.accessories=[];this.ribbon=null;this.trail=[];this.def=null;
  }

  async loadCharacter(def,src){
    if(this.model){this.root.remove(this.model);this.disposeAccessories();}
    this.def=def;
    const model=await loadModel(src);
    this.model=model;this.root.add(model);
    // normalise size and put feet on the floor
    model.updateMatrixWorld(true);
    let box=new THREE.Box3().setFromObject(model,true);
    const k=HEIGHT/(box.max.y-box.min.y);
    model.scale.multiplyScalar(k);model.updateMatrixWorld(true);
    box=new THREE.Box3().setFromObject(model,true);
    model.position.y-=box.min.y;model.position.x-=(box.max.x+box.min.x)/2;model.position.z-=(box.max.z+box.min.z)/2;
    model.updateMatrixWorld(true);
    this.bones={};this.skinned=null;
    model.traverse(o=>{
      if(o.isBone)this.bones[o.name.replace(/^mixamorig\d*/,'')]=o;
      if(o.isSkinnedMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;if(!this.skinned)this.skinned=o;
        for(const m of [].concat(o.material)){if(m.map)m.map.anisotropy=8;m.side=THREE.DoubleSide;if('envMapIntensity' in m)m.envMapIntensity=.8;}}
    });
    if(!this.skinned)throw new Error('The character file has no skinned mesh (it must be a rigged character).');
    this.hips=this.bones.Hips||Object.values(this.bones)[0];
    this.hipsRestLen=this.hips.position.length();
    // remember the rest pose of the bones we hang accessories on
    this.root.updateMatrixWorld(true);
    const world=n=>this.bones[n]?this.bones[n].getWorldPosition(new THREE.Vector3()):null;
    const head=world('Head')||new THREE.Vector3(0,1.5,0);
    this.rest={
      headTop:world('HeadTop_End')||head.clone().add(new THREE.Vector3(0,.2,0)),
      head,hips:world('Hips')||new THREE.Vector3(0,1,0),
      hand:world('RightHand')||new THREE.Vector3(-.7,1.4,0),
      inv:{}
    };
    for(const n of['Head','Hips','RightHand'])if(this.bones[n])this.rest.inv[n]=this.bones[n].matrixWorld.clone().invert();
    this.mixer=new THREE.AnimationMixer(this.model);this.restQ=null;
    this.actions={};this.clips={};this.tint={};this.setupRecolor();
        return this;
  }

  /* ---------- colour changes (outfit / hair / skin) ---------- */
  setupRecolor(){
    this.atlas=null;const regions=this.def.regions||{};
    const needsMask=Object.values(regions).some(r=>r.mask);
    if(!needsMask)return;
    const mats=new Set();this.skinned.traverse?.(()=>{});
    for(const m of [].concat(this.skinned.material))if(m.map&&m.map.image)mats.add(m);
    const mat=[...mats][0];if(!mat)return;
    const img=mat.map.image,w=img.width||img.naturalWidth,h=img.height||img.naturalHeight;
    const cv=document.createElement('canvas');cv.width=w;cv.height=h;
    const c=cv.getContext('2d',{willReadFrequently:true});c.drawImage(img,0,0);
    const base=c.getImageData(0,0,w,h);
    const tex=new THREE.CanvasTexture(cv);tex.flipY=mat.map.flipY;tex.colorSpace=mat.map.colorSpace;tex.wrapS=mat.map.wrapS;tex.wrapT=mat.map.wrapT;tex.anisotropy=8;
    mat.map=tex;mat.needsUpdate=true;
    // region masks + their average brightness, found once
    const masks={};
    for(const[name,reg]of Object.entries(regions)){
      if(!reg.mask)continue;const mk=reg.mask,idx=[];let sum=0;
      for(let i=0;i<base.data.length;i+=4){
        const[hh,s,v]=rgb2hsv(base.data[i]/255,base.data[i+1]/255,base.data[i+2]/255);
        if(inHue(hh,mk.h)&&s>=(mk.s??0)&&v>=(mk.v?.[0]??0)&&v<=(mk.v?.[1]??1)){idx.push(i);sum+=v;}
      }
      masks[name]={idx,mean:idx.length?sum/idx.length:1};
    }
    this.atlas={cv,c,base,tex,masks,w,h};
  }
  setTint(region,hex){
    this.tint[region]=hex;
    const reg=(this.def.regions||{})[region];if(!reg)return;
    if(reg.materials){
      const re=new RegExp(reg.materials,'i');
      this.model.traverse(o=>{if(o.isMesh)for(const m of [].concat(o.material))if(re.test(m.name)&&m.color)m.color.set(hex);});
    }
    if(reg.mask&&this.atlas)this.applyAtlas();
  }
  applyAtlas(){
    const A=this.atlas,out=new ImageData(new Uint8ClampedArray(A.base.data),A.w,A.h);
    for(const[name,hex]of Object.entries(this.tint)){
      const m=A.masks[name];if(!m||!m.idx.length)continue;
      const col=new THREE.Color(hex);const tr=col.r*255,tg=col.g*255,tb=col.b*255;
      const sr=(this.def.regions[name].mask.strength??1);
      for(const i of m.idx){
        const d=A.base.data,v=Math.max(d[i],d[i+1],d[i+2])/255,ratio=Math.min(1.7,Math.max(.25,v/m.mean));
        out.data[i]=d[i]+(Math.min(255,tr*ratio)-d[i])*sr;out.data[i+1]=d[i+1]+(Math.min(255,tg*ratio)-d[i+1])*sr;out.data[i+2]=d[i+2]+(Math.min(255,tb*ratio)-d[i+2])*sr;
      }
    }
    A.c.putImageData(out,0,0);A.tex.needsUpdate=true;
  }

  /* ---------- accessories ---------- */
  disposeAccessories(){for(const a of this.accessories)a.parent&&a.parent.remove(a);this.accessories=[];if(this.ribbon){this.scene.remove(this.ribbon);this.ribbon=null;}this.trail=[];}
  mount(obj,boneName,worldPos,worldQuat){
    const inv=this.rest.inv[boneName];if(!inv||!this.bones[boneName])return;
    const M=new THREE.Matrix4().compose(worldPos,worldQuat||new THREE.Quaternion(),new THREE.Vector3(1,1,1)).premultiply(inv);
    M.decompose(obj.position,obj.quaternion,obj.scale);
    this.bones[boneName].add(obj);this.accessories.push(obj);
  }
  setAccessories(st){
    if(!this.model)return;
    this.disposeAccessories();
    const R=this.rest,P=(x,y,z)=>new THREE.Vector3(x,y,z);
    const metal=(c)=>new THREE.MeshStandardMaterial({color:c,metalness:.9,roughness:.25,envMapIntensity:1.2});
    const satin=(c)=>new THREE.MeshStandardMaterial({color:c,roughness:.45,metalness:.05,side:THREE.DoubleSide});
    const top=R.headTop;
    if(st.head==='crown'){
      const g=new THREE.Group(),gold=metal(0xffc933);
      const ring=new THREE.Mesh(new THREE.CylinderGeometry(.088,.082,.04,32,1,true),gold);ring.material.side=THREE.DoubleSide;g.add(ring);
      for(let i=0;i<7;i++){const a=i/7*Math.PI*2,p=new THREE.Mesh(new THREE.ConeGeometry(.016,.055,10),gold);p.position.set(Math.cos(a)*.085,.045,Math.sin(a)*.085);g.add(p);
        const gem=new THREE.Mesh(new THREE.SphereGeometry(.009,12,12),new THREE.MeshStandardMaterial({color:[0xff4f9a,0x4fc3ff,0xffffff][i%3],emissive:[0xff4f9a,0x4fc3ff,0xffffff][i%3],emissiveIntensity:.6,roughness:.1}));gem.position.set(Math.cos(a)*.088,.0,Math.sin(a)*.088);g.add(gem);}
      this.mount(g,'Head',P(top.x,top.y-.04,top.z-.01));
    }else if(st.head==='band'){
      const m=new THREE.Mesh(new THREE.TorusGeometry(.098,.007,10,40,Math.PI),satin(st.ribbon));
      m.rotation.y=0;const g=new THREE.Group();g.add(m);m.rotation.x=0;m.rotation.z=0;g.rotation.x=-.22;
      const q=new THREE.Quaternion().setFromEuler(g.rotation);g.rotation.set(0,0,0);
      this.mount(g,'Head',P(top.x,top.y-.1,top.z-.012),q);
    }else if(st.head==='bow'){
      const g=new THREE.Group(),mat=satin(st.ribbon);
      for(const s of[-1,1]){const w=new THREE.Mesh(new THREE.ConeGeometry(.035,.075,16),mat);w.rotation.z=s*Math.PI/2;w.position.x=s*.04;w.scale.z=.45;g.add(w);}
      g.add(new THREE.Mesh(new THREE.SphereGeometry(.017,14,14),satin(new THREE.Color(st.ribbon).multiplyScalar(.7))));
      this.mount(g,'Head',P(top.x+.075,top.y-.025,top.z+.03));
    }
    if(st.waist==='tutu'){
      const g=new THREE.Group(),col=new THREE.Color(st.outfitColor||'#ff4f9a');
      for(let i=0;i<5;i++){
        const r0=.13+i*.02,r1=.27+i*.012,y=-.01-i*.02;
        const pts=[new THREE.Vector2(r0,0),new THREE.Vector2((r0+r1)/2,-.05),new THREE.Vector2(r1,-.12+(i%2)*.012)];
        const m=new THREE.Mesh(new THREE.LatheGeometry(pts,40),new THREE.MeshStandardMaterial({color:col.clone().lerp(new THREE.Color(0xffffff),.25+i*.1),roughness:.9,side:THREE.DoubleSide,transparent:true,opacity:.88}));
        m.position.y=y;m.castShadow=true;g.add(m);
      }
      this.mount(g,'Hips',P(R.hips.x,R.hips.y-.08,R.hips.z));
    }
    if(st.hand==='ribbon'){
      const g=new THREE.Group();
      const stick=new THREE.Mesh(new THREE.CylinderGeometry(.006,.006,.34,8),metal(0xffd23f));stick.position.y=.14;g.add(stick);
      const tip=new THREE.Object3D();tip.position.y=.31;g.add(tip);g.tip=tip;
      const h=R.hand;this.mount(g,'RightHand',P(h.x,h.y,h.z));
      this.wand=g;
      const N=26;this.ribbonN=N;
      const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(N*2*3),3));
      const idx=[];for(let i=0;i<N-1;i++){const a=i*2;idx.push(a,a+1,a+2,a+1,a+3,a+2);}geo.setIndex(idx);
      const rm=new THREE.MeshStandardMaterial({color:st.ribbon,side:THREE.DoubleSide,roughness:.4,emissive:st.ribbon,emissiveIntensity:.25});
      this.ribbon=new THREE.Mesh(geo,rm);this.ribbon.frustumCulled=false;this.ribbon.castShadow=false;this.scene.add(this.ribbon);this.trail=[];
    }
  }
  updateRibbon(time,camera){
    if(!this.ribbon||!this.wand)return;
    const tip=new THREE.Vector3();this.wand.tip.getWorldPosition(tip);
    this.trail.unshift(tip);if(this.trail.length>this.ribbonN)this.trail.pop();
    while(this.trail.length<this.ribbonN)this.trail.push(tip.clone());
    const pos=this.ribbon.geometry.attributes.position,fwd=new THREE.Vector3();camera.getWorldDirection(fwd);
    const d=new THREE.Vector3(),side=new THREE.Vector3();
    for(let i=0;i<this.ribbonN;i++){
      const a=this.trail[Math.max(0,i-1)],b=this.trail[Math.min(this.ribbonN-1,i+1)];
      d.subVectors(a,b);if(d.lengthSq()<1e-8)d.set(0,1,0);d.normalize();
      side.crossVectors(d,fwd).normalize();
      const w=.032*(1-i/this.ribbonN*.55),fl=Math.sin(time*13+i*.75)*i*.004;
      const p=this.trail[i];
      pos.setXYZ(i*2,p.x+side.x*(w+fl),p.y+side.y*(w+fl)-i*.0015,p.z+side.z*(w+fl));
      pos.setXYZ(i*2+1,p.x-side.x*(w-fl),p.y-side.y*(w-fl)-i*.0015,p.z-side.z*(w-fl));
    }
    pos.needsUpdate=true;
  }

  /* ---------- animation ---------- */
  /* Retarget a clip from another Mixamo-style skeleton onto this character.
     It works in world space (rotation change from each bone's rest pose), so it does not matter
     how the files were exported or how their bones are oriented.
     source: a loaded model/animation file that was NOT posed yet (own instance).
     opts.travel: 0..1 how much sideways/forward root movement to keep (0 = dance on the spot). */
  addClip(id,source,pickClip=0,opts={}){
    const clips=source.animations||[];if(!clips.length)throw new Error('no animation in file');
    const clip=typeof pickClip==='string'?(clips.find(c=>c.name===pickClip)||clips[0]):clips[Math.min(pickClip,clips.length-1)];
    const key=n=>n.replace(/^mixamorig\d*/,'');
    source.updateMatrixWorld(true);
    const sb={};source.traverse(o=>{if(o.isBone)sb[key(o.name)]=o;});
    const isBvh=!!source.userData.bvh;
    if(isBvh&&sb.LowerBack){ // CMU/cgspeed names: 3 spine joints are LowerBack, Spine, Spine1
      sb.Spine2=sb.Spine1;sb.Spine1=sb.Spine;sb.Spine=sb.LowerBack;
    }
    if(!sb.Hips)throw new Error('animation file has no Hips bone (needs a Mixamo-style skeleton)');
    const q=new THREE.Quaternion(),v=new THREE.Vector3(),sv=new THREE.Vector3();
    const wq=o=>{o.matrixWorld.decompose(v,q,sv);return q.clone();};
    const mixer=new THREE.AnimationMixer(source.userData.mixerRoot||source),act=mixer.clipAction(clip);act.play();
    // BVH files from cgspeed start with a T-pose frame: use that as the rest pose and skip it in the animation
    const frameDt=isBvh?clip.tracks[0].times[1]:0;
    if(isBvh)mixer.setTime(0);
    source.updateMatrixWorld(true);
    const srcRestQ={};for(const k in sb)srcRestQ[k]=wq(sb[k]);
    const srcRestPos=sb.Hips.getWorldPosition(new THREE.Vector3());
    this.initRest();
    const sY=this.hipsRestWorld.y/Math.max(1e-6,srcRestPos.y);
    const travel=opts.travel??0;
    const span=clip.duration-frameDt;
    const fps=30,N=Math.max(2,Math.round(span*fps)+1),times=new Float32Array(N);
    const qv=new Map(),pos=new Float32Array(N*3);
    for(const b of this.order)qv.set(b,new Float32Array(N*4));
    const tw=new Map(),tmp=new THREE.Quaternion(),inv=new THREE.Quaternion(),pw=new THREE.Vector3();
    for(let f=0;f<N;f++){
      const t=Math.min(clip.duration-1e-4,frameDt+f/fps);times[f]=f/fps;
      mixer.setTime(t);source.updateMatrixWorld(true);
      for(const b of this.order){
        const k=key(b.name),s=sb[k];
        const parentQ=b===this.hips?this.hipsParentRestQ:(tw.get(b.parent)||this.hipsParentRestQ);
        let Qw;
        if(s){ // world rotation change of the source bone applied on top of the target's rest rotation
          tmp.copy(wq(s)).multiply(srcRestQ[k].clone().invert());
          Qw=tmp.clone().multiply(this.restQ.get(b));
        }else Qw=parentQ.clone().multiply(this.restLocalQ.get(b));
        tw.set(b,Qw);
        inv.copy(parentQ).invert();
        qv.get(b).set(inv.clone().multiply(Qw).toArray(),f*4);
      }
      // hips: keep the up and down movement (and optionally some travel)
      sb.Hips.getWorldPosition(pw);
      const wp=new THREE.Vector3(this.hipsRestWorld.x+(pw.x-srcRestPos.x)*sY*travel,this.hipsRestWorld.y+(pw.y-srcRestPos.y)*sY,this.hipsRestWorld.z+(pw.z-srcRestPos.z)*sY*travel);
      this.hips.parent.worldToLocal(wp);wp.toArray(pos,f*3);
    }
    const tracks=[];
    for(const b of this.order)tracks.push(new THREE.QuaternionKeyframeTrack(b.name+'.quaternion',times,qv.get(b)));
    tracks.push(new THREE.VectorKeyframeTrack(this.hips.name+'.position',times,pos));
    const rc=new THREE.AnimationClip(id,span,tracks);
    this.clips[id]=rc;
    const a=this.actions[id]=this.mixer.clipAction(rc);
    a.setLoop(THREE.LoopRepeat,Infinity);a.play();a.timeScale=0;a.weight=0;a.time=0;
    return rc;
  }
  removeClip(id){
    const c=this.clips[id];if(!c)return;
    const a=this.actions[id];if(a)a.stop();
    this.mixer.uncacheAction(c,this.model);this.mixer.uncacheClip(c);
    delete this.clips[id];delete this.actions[id];
  }
  initRest(){
    if(this.restQ)return;
    const v=new THREE.Vector3(),sv=new THREE.Vector3();
    const wq=o=>{const q=new THREE.Quaternion();o.matrixWorld.decompose(v,q,sv);return q;};
    this.restQ=new Map();this.restLocalQ=new Map();this.order=[];
    this.model.updateMatrixWorld(true);
    this.hips.traverse(o=>{if(o.isBone){this.order.push(o);this.restQ.set(o,wq(o));this.restLocalQ.set(o,o.quaternion.clone());}});
    this.hipsRestWorld=this.hips.getWorldPosition(new THREE.Vector3());
    this.hipsParentRestQ=this.hips.parent?wq(this.hips.parent):new THREE.Quaternion();
    // rest directions of limbs, so the built-in poses work whichever way the character's axes point
    const P=n=>this.bones[n]?this.bones[n].getWorldPosition(new THREE.Vector3()):null;
    const dir=(a,b)=>{const A=P(a),B=P(b);return A&&B?B.sub(A).normalize():null;};
    this.limbDir={LA:dir('LeftArm','LeftForeArm'),RA:dir('RightArm','RightForeArm'),LL:dir('LeftUpLeg','LeftLeg'),RL:dir('RightUpLeg','RightLeg')};
  }
  /* Build an animation from keyframed poses (see moves3d.js). Works on any Mixamo-style skeleton. */
  addBuiltin(id,spec,poseFn){
    this.initRest();
    const rad=THREE.MathUtils.degToRad,X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0),Z=new THREE.Vector3(0,0,1);
    const qa=(ax,deg)=>new THREE.Quaternion().setFromAxisAngle(ax,rad(deg));
    const key=n=>n.replace(/^mixamorig\d*/,'');
    const fps=30,N=Math.round(spec.dur*fps)+1,L=this.hipsRestWorld.y,times=new Float32Array(N),pos=new Float32Array(N*3);
    const qv=new Map();for(const b of this.order)qv.set(b,new Float32Array(N*4));
    const D=this.limbDir;if(!D.LA||!D.RA||!D.LL||!D.RL)throw new Error('skeleton has no arms or legs');
    const sideOf=v=>v.x>=0?1:-1;
    const armDir=(a,f,side)=>{const A=rad(a),F=rad(f);return new THREE.Vector3(side*Math.sin(A)*Math.cos(F),-Math.cos(A)*Math.cos(F),Math.sin(F)).normalize();};
    const legDir=(s,l,side)=>{const S=rad(s),Lf=rad(l);return new THREE.Vector3(side*Math.sin(S)*Math.cos(Lf),-Math.cos(S)*Math.cos(Lf),Math.sin(Lf)).normalize();};
    const legSide={Left:this.bones.LeftUpLeg?Math.sign(this.bones.LeftUpLeg.getWorldPosition(new THREE.Vector3()).x-this.hipsRestWorld.x)||1:1};legSide.Right=-legSide.Left;
    const armSide={Left:sideOf(D.LA),Right:sideOf(D.RA)};
    const tw=new Map(),Dt=new Map(),I=new THREE.Quaternion(),inv=new THREE.Quaternion();
    for(let f=0;f<N;f++){
      const u=f/(N-1);times[f]=f/fps;
      const p=poseFn(u),r=spec.root(u),own={};
      own.Hips=qa(Y,r.ry||0).multiply(qa(X,r.rx||0)).multiply(qa(Z,r.rz||0));
      for(const k of['Spine','Spine1','Spine2'])own[k]=qa(Y,p.tw/3).multiply(qa(Z,p.sb/3)).multiply(qa(X,p.t/3));
      own.Neck=qa(Z,p.h/2).multiply(qa(X,p.nod/2));own.Head=qa(Z,p.h/2).multiply(qa(X,p.nod/2));
      for(const sd of['Left','Right']){
        const a=sd[0]==='L'?'l':'r',ar=sd==='Left'?D.LA:D.RA,ld=sd==='Left'?D.LL:D.RL,as=armSide[sd],ls=legSide[sd];
        own[sd+'Arm']=new THREE.Quaternion().setFromUnitVectors(ar,armDir(p[a+'a'],p[a+'f'],as));
        own[sd+'ForeArm']=qa(Z,as*p[a+'ec']).multiply(qa(Y,-as*p[a+'el']));
        own[sd+'UpLeg']=new THREE.Quaternion().setFromUnitVectors(ld,legDir(p[a+'s'],p[a+'l'],ls));
        own[sd+'Leg']=qa(X,p[a+'k']);
      }
      // keep the lowest foot on the floor unless the move says otherwise
      const reach=sd=>{const a=sd==='Left'?'l':'r',d=legDir(p[a+'s'],p[a+'l'],legSide[sd]),sh=new THREE.Vector3(0,-Math.cos(rad(p[a+'k'])),-Math.sin(rad(p[a+'k']))).applyQuaternion(own[sd+'UpLeg']);return(-d.y-sh.y)*.47/.94;};
      const yAuto=L*(Math.max(reach('Left'),reach('Right'))-1);
      const dy=r.free?r.y:yAuto+(r.y||0);
      tw.clear();Dt.clear();
      for(const b of this.order){
        const k=key(b.name),par=b.parent,parentQ=b===this.hips?this.hipsParentRestQ:(tw.get(par)||this.hipsParentRestQ);
        const dTot=(b===this.hips?new THREE.Quaternion():(Dt.get(par)||new THREE.Quaternion())).clone().multiply(own[k]||I);
        Dt.set(b,dTot);
        const Qw=dTot.clone().multiply(this.restQ.get(b));tw.set(b,Qw);
        inv.copy(parentQ).invert();qv.get(b).set(inv.clone().multiply(Qw).toArray(),f*4);
      }
      const wp=new THREE.Vector3(this.hipsRestWorld.x+(r.x||0),this.hipsRestWorld.y+dy,this.hipsRestWorld.z+(r.z||0));
      this.hips.parent.worldToLocal(wp);wp.toArray(pos,f*3);
    }
    const tracks=[];for(const b of this.order)tracks.push(new THREE.QuaternionKeyframeTrack(b.name+'.quaternion',times,qv.get(b)));
    tracks.push(new THREE.VectorKeyframeTrack(this.hips.name+'.position',times,pos));
    const rc=new THREE.AnimationClip(id,spec.dur,tracks);this.clips[id]=rc;
    const act=this.actions[id]=this.mixer.clipAction(rc);act.setLoop(THREE.LoopRepeat,Infinity);act.play();act.timeScale=0;act.weight=0;act.time=0;
    return rc;
  }
  hasClip(id){return !!this.clips[id];}
  duration(id){return this.clips[id]?this.clips[id].duration:0;}
  /* layers: [{id,time,weight}] */
  pose(layers){
    for(const id in this.actions)this.actions[id].weight=0;
    for(const l of layers){const a=this.actions[l.id];if(!a)continue;a.weight=l.weight;a.time=l.time;}
    this.mixer.update(0);
    this.root.updateMatrixWorld(true);
  }
}
