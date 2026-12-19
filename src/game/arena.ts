// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import * as THREE from 'three';
import { box, cyl, glowMat, gradientMap, part, scene, sph, toon } from './scene';
import { rand } from './util';

/* ================= ARENA: factory base ================= */
export var ARENA=30; /* half-size of square arena */
export var obstacles=[]; /* {x,z,r,h} */
/* arena 全部物件入一個 group：大廳時成組收起，唔好露喺大廳周圍 */
export var arenaGroup=new THREE.Group();scene.add(arenaGroup);
/* arena 牆/樑淡出清單：擋視線時變透明，鏡頭唔郁 */
export var arenaFadeables=[];
(function buildArena(){
  /* floor: canvas panel texture, flat anime colors */
  var c=document.createElement("canvas");c.width=c.height=512;var g=c.getContext("2d");
  g.fillStyle="#5b7fa8";g.fillRect(0,0,512,512);
  for(var i=0;i<4;i++)for(var j=0;j<4;j++){
    g.fillStyle=(i+j)%2?"#6488b4":"#5578a2";g.fillRect(i*128,j*128,128,128);
    g.strokeStyle="#22334f";g.lineWidth=5;g.strokeRect(i*128+3,j*128+3,122,122);
    g.fillStyle="#2c425f";
    [[14,14],[114,14],[14,114],[114,114]].forEach(function(p){g.beginPath();g.arc(i*128+p[0],j*128+p[1],5,0,7);g.fill()});
  }
  var ftex=new THREE.CanvasTexture(c);ftex.wrapS=ftex.wrapT=THREE.RepeatWrapping;ftex.repeat.set(6,6);ftex.colorSpace=THREE.SRGBColorSpace;
  var floor=new THREE.Mesh(new THREE.PlaneGeometry(ARENA*2+4,ARENA*2+4),new THREE.MeshToonMaterial({map:ftex,gradientMap:gradientMap}));
  floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;arenaGroup.add(floor);
  /* center emblem ring + hazard ring */
  var ring=new THREE.Mesh(new THREE.RingGeometry(5.4,6.1,48),new THREE.MeshBasicMaterial({color:0xffd83d,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.02;arenaGroup.add(ring);
  var ring2=new THREE.Mesh(new THREE.RingGeometry(2.2,2.55,40),new THREE.MeshBasicMaterial({color:0x19c8ff,side:THREE.DoubleSide}));
  ring2.rotation.x=-Math.PI/2;ring2.position.y=.02;arenaGroup.add(ring2);

  var wallC=0x33507e,trimC=0x19c8ff;
  function wall(x,z,ry,len){
    var w=new THREE.Group();w.position.set(x,0,z);w.rotation.y=ry;arenaGroup.add(w);
    var horiz=Math.abs(Math.sin(ry))<.5;
    arenaFadeables.push({grp:w,kind:'wall',opacity:.16,boxes:[horiz?
      [x-len/2,0,z-.85,x+len/2,7.6,z+.85]:[x-.85,0,z-len/2,x+.85,7.6,z+len/2]]});
    part(w,box(len,7,1.2),wallC,0,3.5,0,{receive:true,ol:1.012});
    part(w,box(len,.7,1.5),0x1d3357,0,7.2,0,{ol:1.02});
    part(w,box(len,.35,.3),trimC,0,5.6,.72,{mat:glowMat(trimC,.95),outline:false,shadow:false});
    part(w,box(len,.5,1.6),0xffb800,0,.25,.1,{ol:1.02});
    for(var i=-2;i<=2;i++){
      part(w,box(3.4,2.2,.25),0x0e2c52,i*(len/5.4),3.6,.66,{outline:false});
      part(w,box(3.0,1.8,.1),0x8fe8ff,i*(len/5.4),3.6,.8,{mat:glowMat(0x5fc9ff,.5),outline:false,shadow:false});
      part(w,box(1.1,7,1.7),0x27436e,i*(len/5.4)+len/10.8,3.5,0,{ol:1.03});
    }
  }
  wall(0,-ARENA-1,0,ARENA*2+4);wall(0,ARENA+1,Math.PI,ARENA*2+4);
  wall(-ARENA-1,0,Math.PI/2,ARENA*2+4);wall(ARENA+1,0,-Math.PI/2,ARENA*2+4);

  /* corner pillars + overhead gantry beams + hanging lamps */
  [[-22,-22],[22,-22],[-22,22],[22,22]].forEach(function(p){
    var pil=new THREE.Group();pil.position.set(p[0],0,p[1]);arenaGroup.add(pil);
    part(pil,cyl(1.15,1.35,11,10),0x3d639b,0,5.5,0,{receive:true});
    part(pil,cyl(1.5,1.5,.7,10),0xffb800,0,.35,0);
    part(pil,cyl(1.32,1.32,.45,10),trimC,0,8.6,0,{mat:glowMat(trimC,.9),outline:false,shadow:false});
    part(pil,box(2.6,1.1,2.6),0x27436e,0,11.4,0);
    obstacles.push({x:p[0],z:p[1],r:1.75,h:11,grp:pil,kind:'pillar'});
  });
  [-22,22].forEach(function(z){
    var beam=new THREE.Group();beam.position.set(0,11.9,z);arenaGroup.add(beam);
    arenaFadeables.push({grp:beam,kind:'beam',boxes:[[-23,9.2,z-.8,23,12.4,z+.8]]});
    part(beam,box(46,.9,1.4),0x27436e,0,0,0,{ol:1.015});
    part(beam,box(46,.3,.3),0xffb800,0,-.62,0,{ol:1.03});
    for(var i=-3;i<=3;i++){
      part(beam,cyl(.07,.07,1.6,6),0x16263f,i*6.4,-1.2,0,{outline:false});
      part(beam,sph(.42,12,9),0xfff2b0,i*6.4,-2.15,0,{mat:glowMat(0xffe98a,.95),outline:false,shadow:false});
    }
  });
  /* wall pipes */
  [-ARENA+.4,ARENA-.4].forEach(function(z){
    var pipes=new THREE.Group();arenaGroup.add(pipes);
    part(pipes,cyl(.42,.42,ARENA*2,12),0x8fa9c4,0,6.4,z,{rz:Math.PI/2,ol:1.03});
    part(pipes,cyl(.3,.3,ARENA*2,10),0xff7b3d,0,5.55,z,{rz:Math.PI/2,ol:1.04});
    arenaFadeables.push({grp:pipes,kind:'wall',opacity:.16,
      boxes:[[-ARENA,5,z-.55,ARENA,7,z+.55]]});
  });

  /* crates (cover) */
  var crateSpots=[[-13,-9,0],[13,-12,1],[-15,10,1],[15,9,0],[0,-19,0],[-8,19,1],[9,18,0],[0,0,0]];
  crateSpots.forEach(function(s,idx){
    if(idx===7)return;
    var grp=new THREE.Group();grp.position.set(s[0],0,s[1]);grp.rotation.y=rand(0,Math.PI);arenaGroup.add(grp);
    var cols=[0x2e9e6b,0xe08a2e,0x3d7bd6,0x7a5fd0];
    part(grp,box(2.6,2.6,2.6),cols[idx%4],0,1.3,0,{receive:true});
    part(grp,box(2.75,.4,2.75),0x22334f,0,2.45,0);
    part(grp,box(2.75,.4,2.75),0x22334f,0,.2,0);
    if(s[2]){part(grp,box(1.9,1.9,1.9),cols[(idx+2)%4],.25,3.55,.1,{ry:.4});}
    obstacles.push({x:s[0],z:s[1],r:2.15,h:s[2]?4.5:2.6,grp:grp,kind:'crate'});
  });

  /* distant factory silhouettes outside walls */
  for(var i=0;i<16;i++){
    var a=i/16*Math.PI*2+rand(-.1,.1),r=rand(58,86);
    var tx=Math.cos(a)*r,tz=Math.sin(a)*r,th=rand(14,34);
    var tower=new THREE.Group();tower.position.set(tx,0,tz);arenaGroup.add(tower);
    part(tower,box(rand(8,14),th,rand(8,14)),0x2a4d80,0,th/2,0,{outline:false,shadow:false});
    part(tower,cyl(1.1,1.4,th*.55,10),0x3a639b,rand(-3,3),th+th*.24,0,{outline:false,shadow:false});
    part(tower,sph(.55,10,8),0xff4757,0,th+th*.52,0,{mat:glowMat(0xff4757,.95),outline:false,shadow:false});
    for(var wy=3;wy<th-2;wy+=3.2)part(tower,box(rand(3,6),.9,.2),0xffe98a,rand(-2,2),wy,5.1,{mat:glowMat(0xffd76a,.75),outline:false,shadow:false});
  }
  /* ground apron beyond walls */
  var apron=new THREE.Mesh(new THREE.CircleGeometry(190,40),toon(0x7db8dd));
  apron.rotation.x=-Math.PI/2;apron.position.y=-.06;arenaGroup.add(apron);
})();

/* explosive barrels */
export var barrels=[];
export function clearBarrels(){
  barrels.forEach(function(b){scene.remove(b.grp);b.alive=false});barrels=[];
}
/* 關卡區塊系統會暫時接管 obstacles（level.ts buildLevel 清空再填
   區塊障礙）；返大廳/標題畫面要還原 arena 原本嗰份。 */
var ARENA_OBSTACLES=obstacles.slice();
export function resetArenaObstacles(){
  obstacles.length=0;
  ARENA_OBSTACLES.forEach(function(o){obstacles.push(o)});
}
/* positions 省略 = arena 預設四桶；關卡傳入各區塊爆桶位置 */
export function spawnBarrels(positions){
  barrels.forEach(function(b){scene.remove(b.grp)});barrels=[];
  (positions||[[-6,-15],[17,2],[-18,-2],[6,13]]).forEach(function(p){
    if(p.x!=null)p=[p.x,p.z];
    var grp=new THREE.Group();grp.position.set(p[0],0,p[1]);scene.add(grp);
    part(grp,cyl(.75,.75,1.9,14),0xf0442e,0,.95,0);
    part(grp,cyl(.8,.8,.28,14),0xffd83d,0,1.35,0);
    part(grp,cyl(.8,.8,.28,14),0x22334f,0,.5,0);
    part(grp,sph(.3,10,8),0xffffff,0,1.95,0);
    barrels.push({grp:grp,x:p[0],z:p[1],hp:22,alive:true,r:.95});
  });
}
