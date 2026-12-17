// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import * as THREE from 'three';
import { box, camera, cone, cyl, glowMat, scene, sph, toon } from './scene';
import { P } from './state';
import { $, clamp, lerp, rand } from './util';

/* ================= FX POOLS ================= */
/* particles: one InstancedMesh, pooled */
export var PMAX=420,pGeo=new THREE.BoxGeometry(.16,.16,.16);
export var pMesh=new THREE.InstancedMesh(pGeo,new THREE.MeshBasicMaterial({transparent:true,opacity:.95}),PMAX);
pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);pMesh.frustumCulled=false;scene.add(pMesh);
export var parts=[],pDummy=new THREE.Object3D(),pColor=new THREE.Color();
for(var pi=0;pi<PMAX;pi++){parts.push({life:0,x:0,y:-50,z:0,vx:0,vy:0,vz:0,s:1,grav:0,spin:0});pMesh.setColorAt(pi,pColor.setHex(0xffffff))}
export var pCursor=0;
export function spawnParticles(x,y,z,n,color,speed,life,size,grav,up){
  for(var i=0;i<n;i++){var pIdx=pCursor;var p=parts[pIdx];pCursor=(pCursor+1)%PMAX;
    var th=rand(0,Math.PI*2),ph=rand(-1,1),sp=speed*rand(.35,1.15),r=Math.sqrt(1-ph*ph);
    p.x=x;p.y=y;p.z=z;p.vx=Math.cos(th)*r*sp;p.vz=Math.sin(th)*r*sp;p.vy=ph*sp+(up||0);
    p.life=p.maxLife=life*rand(.6,1.25);p.s=size*rand(.6,1.5);p.grav=grav==null?9:grav;p.spin=rand(0,9);
    pMesh.setColorAt(pIdx,pColor.setHex(color).offsetHSL(0,0,rand(-.06,.1)));}
  if(pMesh.instanceColor)pMesh.instanceColor.needsUpdate=true;
}
export function updateParticles(dt){
  for(var i=0;i<PMAX;i++){var p=parts[i];
    if(p.life>0){p.life-=dt;p.vy-=p.grav*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
      if(p.y<.08){p.y=.08;p.vy*=-.4;p.vx*=.7;p.vz*=.7}
      var sc=p.s*clamp(p.life/(p.maxLife||1)*1.6,0,1);
      pDummy.position.set(p.x,p.y,p.z);pDummy.rotation.set(p.spin*3,p.spin*5,0);pDummy.scale.set(sc,sc,sc);
    }else{pDummy.position.set(0,-60,0);pDummy.scale.set(.001,.001,.001)}
    pDummy.updateMatrix();pMesh.setMatrixAt(i,pDummy.matrix);
  }
  pMesh.instanceMatrix.needsUpdate=true;
}
/* dash afterimages */
export var ghosts=[];
for(var gi=0;gi<14;gi++){
  var gm=new THREE.Group();
  var gmat=new THREE.MeshBasicMaterial({color:0x3fc9ff,transparent:true,opacity:0,depthWrite:false});
  var b1=new THREE.Mesh(cyl(.42,.3,1.5,10),gmat);b1.position.y=1.35;gm.add(b1);
  var b2=new THREE.Mesh(sph(.44,12,10),gmat);b2.position.y=2.35;gm.add(b2);
  var b3=new THREE.Mesh(box(.95,.35,.7),gmat);b3.position.y=.35;gm.add(b3);
  gm.visible=false;scene.add(gm);ghosts.push({grp:gm,mat:gmat,life:0});
}
export var ghostCursor=0;
export function spawnGhost(x,y,z,ry){var gh=ghosts[ghostCursor];ghostCursor=(ghostCursor+1)%ghosts.length;
  gh.grp.position.set(x,y,z);gh.grp.rotation.y=ry;gh.grp.visible=true;gh.life=.34;gh.mat.opacity=.55}
export function updateGhosts(dt){ghosts.forEach(function(gh){if(gh.life>0){gh.life-=dt;gh.mat.opacity=Math.max(0,gh.life/.34*.55);if(gh.life<=0)gh.grp.visible=false}})}

/* projectiles pool (player + enemy share) */
export var projectiles=[];
for(var qi=0;qi<90;qi++){
  var qg=new THREE.Group();
  var core=new THREE.Mesh(sph(.17,12,10),glowMat(0xffffff,1));qg.add(core);
  var halo=new THREE.Mesh(sph(.3,12,10),glowMat(0x1e9bff,.45));qg.add(halo);
  var spike=new THREE.Mesh(cone(.16,.85,8),toon(0x8fe8ff,0x114455));spike.visible=false;qg.add(spike);
  qg.visible=false;scene.add(qg);
  projectiles.push({grp:qg,core:core,halo:halo,spike:spike,alive:false,friendly:true,
    x:0,y:0,z:0,vx:0,vy:0,vz:0,dmg:10,r:.5,life:0,target:null,homing:0,pierce:false,kind:"buster",hitSet:null});
}
export function fireProjectile(o){
  for(var i=0;i<projectiles.length;i++){var p=projectiles[i];if(p.alive)continue;
    p.alive=true;p.friendly=o.friendly;p.kind=o.kind||"buster";
    p.x=o.x;p.y=o.y;p.z=o.z;p.vx=o.vx;p.vy=o.vy||0;p.vz=o.vz;
    p.dmg=o.dmg;p.r=o.r||.55;p.life=o.life||2.2;p.target=o.target||null;p.homing=o.homing||0;
    p.pierce=!!o.pierce;p.slow=o.slow||0;p.hitSet=p.pierce?{}:null;p.ja=!!o.ja;
    p.grp.visible=true;p.grp.position.set(p.x,p.y,p.z);
    var sc=o.scale||1;p.grp.scale.set(sc,sc,sc);
    p.spike.visible=(p.kind==="ice");
    p.core.visible=p.halo.visible=(p.kind!=="ice");
    p.core.material.color.setHex(o.coreColor||0xffffff);
    p.halo.material.color.setHex(o.color||0x1e9bff);
    return p;
  }return null;
}
/* saber arcs (blade trails). Both ring sectors are centred on local +X
   (thetaStart=-span/2). Yawing the mesh ry-PI/2 maps local +X onto the character
   forward (sin ry, 0, cos ry) at any facing. Stages 0/1 are horizontal slashes:
   an extra rotation.x=-PI/2 (applied after the yaw via YXZ order) lays the ring
   flat in the XZ plane, and its 2.5rad span is exactly the saber damage sector
   (ry +/- 1.25rad in trySaber). Stage 2 is an overhead chop: the ring stays
   upright in the sagittal plane, centred on forward and tilted up slightly
   (rotation.z) to cover the blade's up-forward to down-forward travel.

   The band is sized/placed from the measured blade, not the body. Blade is
   1.55 long; from the left shoulder the root/mid/tip sit 1.35/2.12/2.90 along
   the arm. Stages 0/1 sweep by torso yaw about the character axis, so blade
   points keep a constant radius from that axis (root 1.45, mid 2.12, tip 2.83
   at mid-swing, blade-mid height 1.77): the flat band 1.42-2.98 at height 1.78
   is exactly the annulus the blade sweeps, inner edge clear of the body
   (torso half-width .53, shoulder pad outer ~1.02). Centring it on the shoulder
   instead would make the tip radius swing 2.18-3.35 across the yaw, so no
   fixed band could stay on the blade. Stage 2 pivots at the shoulder itself,
   so its band 1.32-3.02 is centred on the shoulder (-.68 lateral, height 2.44),
   in the blade's own sagittal plane. Outer radii stay inside the 3.6+e.r damage
   reach, so the trail never promises more range than the hitbox has.
   (The old band was .55-3.35 / .55-2.8 about the body centre: inner edge buried
   in the torso, a uniform fan glued to the body, and the stage-2 tip at
   3.0-3.28 from that centre poked outside it.) */
export function makeArcGeo(inner,outer,segs,start,span){
  var geo=new THREE.RingGeometry(inner,outer,segs,1,start,span);
  /* radial vertex-colour fade: dim at the blade root, full at the tip, so the
     trail reads as swept by the blade instead of a solid fan. Additive
     blending turns the darker inner edge into a softer one. */
  var pos=geo.attributes.position,cols=new Float32Array(pos.count*3);
  for(var i=0;i<pos.count;i++){
    var r=Math.hypot(pos.getX(i),pos.getY(i));
    var f=.22+.78*clamp((r-inner)/(outer-inner),0,1);
    cols[i*3]=cols[i*3+1]=cols[i*3+2]=f;
  }
  geo.setAttribute("color",new THREE.BufferAttribute(cols,3));
  return geo;
}
export var arcGeoH=makeArcGeo(1.42,2.98,36,-1.25,2.5);
/* 迴旋斬全圈弧：同水平斬同一條帶（1.42-3.40，高度 1.78），
   span 2π 成圈，判定半徑 4.4+e.r，弧外緣喺判定之內 */
export var arcGeoSpin=makeArcGeo(1.42,3.4,56,0,Math.PI*2);
export var arcGeoV=makeArcGeo(1.32,3.02,28,-.95,1.9);
export var arcs=[];
for(var ai=0;ai<4;ai++){
  var am=new THREE.Mesh(arcGeoH,
    new THREE.MeshBasicMaterial({color:0x51ff8a,transparent:true,opacity:0,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false,vertexColors:true}));
  am.rotation.order="YXZ";
  am.visible=false;scene.add(am);arcs.push({mesh:am,life:0,max:.34,ry:0,stage:0});
}
export var arcCursor=0;
/* centre of the trail for the player's current position: character axis at
   blade-mid height for the horizontal slashes, the left shoulder (the chop
   pivot, in the blade's plane) for stage 2. Recomputed every frame in
   updateArcs so the lunge / movement during the swing cannot leave the
   trail behind the blade. */
export function placeArc(a){
  if(a.stage===2)
    a.mesh.position.set(P.x-.68*Math.cos(a.ry),P.y+2.44,P.z+.68*Math.sin(a.ry));
  else
    a.mesh.position.set(P.x,P.y+1.78,P.z);
}
export function spawnArc(x,y,z,ry,stage){
  var a=arcs[arcCursor];arcCursor=(arcCursor+1)%arcs.length;
  a.mesh.geometry=stage===3?arcGeoSpin:stage===2?arcGeoV:arcGeoH;
  a.ry=ry;a.stage=stage;
  placeArc(a);
  a.mesh.rotation.set(stage===2?0:-Math.PI/2,ry-Math.PI/2,stage===2?.12:0);
  a.mesh.material.color.setHex(stage===3?0x8dffb0:stage===2?0xb6ff5e:0x51ff8a);
  a.mesh.visible=true;a.life=.34;a.max=.34;
}
export function updateArcs(dt){arcs.forEach(function(a){if(a.life>0){a.life-=dt;
  /* envelope peaks mid-swing, when the blade crosses the arc centre; scale
     passes through 1.00 at that peak so the band sits exactly on the blade
     radii measured above, growing only +-3% over the swing */
  var phase=clamp(1-a.life/a.max,0,1);
  a.mesh.material.opacity=Math.pow(Math.sin(Math.PI*phase),.8)*.9;
  var s=.97+phase*.06;a.mesh.scale.set(s,s,s);
  placeArc(a);
  if(a.life<=0)a.mesh.visible=false}})}

/* lightning bolts */
export var bolts=[];
for(var bi=0;bi<8;bi++){
  var bgeo=new THREE.BufferGeometry();
  bgeo.setAttribute("position",new THREE.BufferAttribute(new Float32Array(28*3),3));
  var line=new THREE.Line(bgeo,new THREE.LineBasicMaterial({color:0xffe45e,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false}));
  line.frustumCulled=false;line.visible=false;scene.add(line);
  bolts.push({line:line,life:0});
}
export var boltCursor=0;
export function spawnBolt(points){
  var b=bolts[boltCursor];boltCursor=(boltCursor+1)%bolts.length;
  var pos=b.line.geometry.attributes.position.array,idx=0;
  for(var s=0;s<points.length-1;s++){
    var A=points[s],B=points[s+1],segs=7;
    for(var i=0;i<segs;i++){var t=i/segs;
      pos[idx++]=lerp(A.x,B.x,t)+(i?rand(-.32,.32):0);
      pos[idx++]=lerp(A.y,B.y,t)+(i?rand(-.32,.32):0);
      pos[idx++]=lerp(A.z,B.z,t)+(i?rand(-.32,.32):0);}
  }
  var last=points[points.length-1];pos[idx++]=last.x;pos[idx++]=last.y;pos[idx++]=last.z;
  while(idx<28*3){pos[idx]=last.x;pos[idx+1]=last.y;pos[idx+2]=last.z;idx+=3}
  b.line.geometry.attributes.position.needsUpdate=true;
  b.line.visible=true;b.life=.26;b.line.material.opacity=1;
}
export function updateBolts(dt){bolts.forEach(function(b){if(b.life>0){b.life-=dt;b.line.material.opacity=Math.max(0,b.life/.26);if(b.life<=0)b.line.visible=false}})}

/* shockwave rings + telegraphs */
export var wavesFx=[];
for(var wi=0;wi<5;wi++){
  var wm=new THREE.Mesh(new THREE.RingGeometry(.86,1,44),
    new THREE.MeshBasicMaterial({color:0x8fe8ff,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false}));
  wm.rotation.x=-Math.PI/2;wm.position.y=.07;wm.visible=false;scene.add(wm);
  wavesFx.push({mesh:wm,alive:false,r:0,maxR:11,speed:13,dmg:18,hitDone:false,x:0,z:0});
}
export function spawnShockwave(x,z,maxR,dmg,color){
  for(var i=0;i<wavesFx.length;i++){var w=wavesFx[i];if(w.alive)continue;
    w.alive=true;w.r=.6;w.maxR=maxR;w.dmg=dmg;w.hitDone=false;w.x=x;w.z=z;
    w.mesh.position.x=x;w.mesh.position.z=z;w.mesh.material.color.setHex(color||0x8fe8ff);
    w.mesh.visible=true;return w}
}
export var telegraph=new THREE.Mesh(new THREE.PlaneGeometry(4.6,26),
  new THREE.MeshBasicMaterial({color:0xff2038,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false}));
/* YXZ: yaw about world Y first, then lay flat. With the default XYZ order and
   rotation.z as yaw, the long axis ends up mirrored (sin ry, -cos ry) instead of
   along the boss forward (sin ry, cos ry) — off by up to 90deg at diagonal facings. */
telegraph.rotation.order="YXZ";
telegraph.rotation.x=-Math.PI/2;telegraph.position.y=.05;telegraph.visible=false;scene.add(telegraph);

/* teleport spawn beams */
export var beams=[];
for(var ti=0;ti<8;ti++){
  var bm=new THREE.Mesh(cyl(1.15,1.4,9,18),glowMat(0x19c8ff,.4));
  bm.visible=false;scene.add(bm);beams.push({mesh:bm,life:0});
}
export var beamCursor=0;
export function spawnBeam(x,z,scale,color){var b=beams[beamCursor];beamCursor=(beamCursor+1)%beams.length;
  b.mesh.position.set(x,4.5,z);b.mesh.scale.set(scale||1,1,scale||1);
  b.mesh.material.color.setHex(color||0x19c8ff);b.mesh.visible=true;b.life=.65}
export function updateBeams(dt){beams.forEach(function(b){if(b.life>0){b.life-=dt;b.mesh.material.opacity=Math.max(0,b.life/.65*.45);
  b.mesh.rotation.y+=dt*7;if(b.life<=0)b.mesh.visible=false}})}

/* lock-on ring under target */
export var lockRing=new THREE.Group();
export var lr1=new THREE.Mesh(new THREE.RingGeometry(.95,1.12,36),new THREE.MeshBasicMaterial({color:0xffd83d,side:THREE.DoubleSide,depthWrite:false,transparent:true,opacity:.95}));
lr1.rotation.x=-Math.PI/2;lockRing.add(lr1);
for(var li=0;li<4;li++){var tri=new THREE.Mesh(cone(.2,.5,4),new THREE.MeshBasicMaterial({color:0xffd83d}));
  var la=li/4*Math.PI*2;tri.position.set(Math.cos(la)*1.35,.06,Math.sin(la)*1.35);tri.rotation.set(Math.PI/2,0,-la+Math.PI/2);lockRing.add(tri)}
lockRing.position.y=.06;lockRing.visible=false;scene.add(lockRing);

/* damage numbers (DOM pool) */
export var dmgNums=[];
for(var di=0;di<26;di++){var dd=document.createElement("div");dd.className="dmgnum";dd.style.display="none";
  $("dmgLayer").appendChild(dd);dmgNums.push({el:dd,life:0,x:0,y:0,z:0,vy:0})}
export var dmgCursor=0;
export function spawnDmgNum(x,y,z,text,cls,size){
  var d=dmgNums[dmgCursor];dmgCursor=(dmgCursor+1)%dmgNums.length;
  d.x=x+rand(-.4,.4);d.y=y;d.z=z;d.life=.85;d.vy=2.6;
  d.el.textContent=text;d.el.className="dmgnum "+(cls||"");
  d.el.style.fontSize=(size||21)+"px";d.el.style.display="block";
}
export var projV=new THREE.Vector3();
export function toScreen(x,y,z){
  projV.set(x,y,z).project(camera);
  return {x:(projV.x*.5+.5)*innerWidth,y:(-projV.y*.5+.5)*innerHeight,behind:projV.z>1};
}
export function updateDmgNums(dt){
  dmgNums.forEach(function(d){if(d.life<=0)return;d.life-=dt;d.y+=d.vy*dt;d.vy*=.92;
    if(d.life<=0){d.el.style.display="none";return}
    var s=toScreen(d.x,d.y,d.z);
    d.el.style.left=s.x+"px";d.el.style.top=s.y+"px";
    d.el.style.opacity=clamp(d.life/.4,0,1);
    d.el.style.transform="translate(-50%,-50%) rotate(-4deg) scale("+(1+Math.max(0,d.life-.7)*1.6)+")";
  });
}
/* banner + JA popup */
export var bannerTimer=null;
export function showBanner(big,small,warn,hold){
  $("bannerBig").textContent=big;$("bannerSmall").textContent=small||"";
  $("banner").className=warn?"warn":"";$("banner").id="banner";
  var b=$("banner");b.style.transition="none";b.style.opacity=0;b.style.transform="translate(-50%,-50%) rotate(-3deg) scale(1.7)";
  requestAnimationFrame(function(){b.style.transition="all .22s cubic-bezier(.2,1.6,.4,1)";b.style.opacity=1;
    b.style.transform="translate(-50%,-50%) rotate(-3deg) scale(1)"});
  clearTimeout(bannerTimer);
  bannerTimer=setTimeout(function(){b.style.transition="opacity .35s";b.style.opacity=0},hold||1700);
}
export var jaPopTimer=null;
export function showJAPop(){
  var j=$("japop");j.style.transition="none";j.style.transform="translate(-50%,-50%) rotate(-4deg) scale(0)";j.style.opacity=1;
  requestAnimationFrame(function(){j.style.transition="transform .16s cubic-bezier(.2,2,.4,1)";j.style.transform="translate(-50%,-50%) rotate(-4deg) scale(1)"});
  clearTimeout(jaPopTimer);jaPopTimer=setTimeout(function(){j.style.transition="opacity .25s";j.style.opacity=0},620);
}
export function screenFlash(op){var f=$("flash");f.style.transition="none";f.style.opacity=op;
  requestAnimationFrame(function(){f.style.transition="opacity .3s";f.style.opacity=0})}
/* 離開任務時即時清走所有戰鬥特效，唔等佢哋自然過期：
   池物件本身留喺 scene（重用），但全部熄滅隱藏 */
export function clearFx(){
  parts.forEach(function(p){p.life=0});updateParticles(0);
  ghosts.forEach(function(gh){gh.life=0;gh.grp.visible=false;gh.mat.opacity=0});
  arcs.forEach(function(a){a.life=0;a.mesh.visible=false;a.mesh.material.opacity=0});
  bolts.forEach(function(b){b.life=0;b.line.visible=false;b.line.material.opacity=0});
  beams.forEach(function(b){b.life=0;b.mesh.visible=false;b.mesh.material.opacity=0});
  wavesFx.forEach(function(w){w.alive=false;w.mesh.visible=false;w.mesh.material.opacity=0});
  projectiles.forEach(function(p){p.alive=false;p.grp.visible=false;p.target=null;p.hitSet=null});
  telegraph.visible=false;telegraph.material.opacity=0;
  lockRing.visible=false;$("lockmark").classList.add("hidden");
  dmgNums.forEach(function(d){d.life=0;d.el.style.display="none"});
  clearTimeout(bannerTimer);$("banner").style.opacity=0;
  clearTimeout(jaPopTimer);$("japop").style.opacity=0;
  $("speedlines").style.opacity=0;$("hurtvin").style.opacity=0;$("flash").style.opacity=0;
}
