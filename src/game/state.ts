// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { spawnBarrels } from './arena';
import { SFX, audioInit } from './audio';
import { buildBoss, buildFlyer, buildHeavy, buildHunter, buildMelee } from './characters';
import { ENEMY_DEF, WAVES } from './data';
import { projectiles, showBanner, spawnBeam, spawnParticles, telegraph, wavesFx } from './fx';
import { updateHUD } from './hud';
import { OUTLINE_MAT, renderer, scene } from './scene';
import { $, fmtTime, rand } from './util';

/* ================= GAME STATE ================= */
export var hero=buildHunter();scene.add(hero.grp);
export var heroMats=collectMats(hero.grp);
export var G={
  mode:"title", /* title | playing | paused | ending | over */
  time:0,kills:0,jaCount:0,wave:0,shake:0,hitstop:0,
  spawnQueue:[],spawnTimer:0,betweenTimer:0,bossSpawned:false,endTimer:0,victory:false,
  camYaw:0,camPitch:.32,lockTarget:null,lastAttackAt:-9,dragMode:false,lastLockTry:0
};
export var P={
  x:0,y:0,z:14,vx:0,vy:0,vz:0,ry:Math.PI,hp:100,maxHp:100,we:100,maxWe:100,tanks:2,
  grounded:true,dashT:0,dashCd:0,dashDx:0,dashDz:0,airDashed:false,iframes:0,hurtT:0,
  charging:false,chargeT:0,chargeLv:0,chargePinged:0,saberStage:0,saberT:0,saberCd:0,attackAnimT:0,
  runPhase:0,dead:false,healT:0
};
export var enemies=[];
export function collectMats(grp){var mats=[];grp.traverse(function(m){if(m.isMesh&&m.material&&m.material.emissive&&m.material!==OUTLINE_MAT)mats.push(m.material)});return mats}
export function spawnEnemy(type,x,z){
  var built=type==="melee"?buildMelee():type==="flyer"?buildFlyer():type==="heavy"?buildHeavy():buildBoss();
  var def=ENEMY_DEF[type];
  var e={type:type,grp:built.grp,refs:built.refs,x:x,z:z,y:type==="flyer"?3:0,ry:0,
    hp:def.hp,maxHp:def.hp,r:def.r,height:def.height,alive:true,spawnT:.55,
    vx:0,vz:0,vy:0,state:"chase",stateT:rand(.4,1.2),atkCd:rand(1,2),flashT:0,slowT:0,
    phase:rand(0,9),strafeDir:Math.random()<.5?-1:1,mats:collectMats(built.grp),
    enraged:false,volley:0,slideDx:0,slideDz:0,baseY:type==="flyer"?3:0};
  e.grp.position.set(x,e.y,z);e.grp.scale.setScalar(.01);
  scene.add(e.grp);enemies.push(e);
  spawnBeam(x,z,type==="boss"?2.6:1.1,type==="boss"?0xff4757:0x19c8ff);
  spawnParticles(x,1.2,z,22,type==="boss"?0xff4757:0x19c8ff,5,.6,1.1,-2,3);
  SFX.teleport();
  return e;
}
export function clearEnemies(){enemies.forEach(function(e){scene.remove(e.grp)});enemies=[];G.lockTarget=null}
export function startWave(n){
  G.wave=n;
  if(n<=3){
    G.spawnQueue=WAVES[n-1].slice();G.spawnTimer=.4;
    showBanner("WAVE "+n,n===1?"MISSION START — 敵機接近中！":n===2?"增援接近 — 重炮台出現！":"最終波 — 全力迎擊！",false,1800);
    $("waveLabel").textContent="WAVE "+n+" / 3";
  }else{
    G.spawnQueue=[];G.betweenTimer=2.4;G.bossSpawned=false;
    showBanner("⚠ WARNING ⚠","大型 MAVERICK 接近中",true,2300);
    SFX.warn();G.shake=Math.max(G.shake,.35);
    $("waveLabel").textContent="BOSS BATTLE";
    $("speedlines").style.opacity=.5;setTimeout(function(){$("speedlines").style.opacity=0},900);
  }
}
export function resetGame(){
  clearEnemies();
  projectiles.forEach(function(p){p.alive=false;p.grp.visible=false});
  wavesFx.forEach(function(w){w.alive=false;w.mesh.visible=false});
  telegraph.visible=false;
  P.x=0;P.y=0;P.z=15;P.vx=P.vy=P.vz=0;P.ry=Math.PI;P.hp=P.maxHp;P.we=P.maxWe;P.tanks=2;
  P.charging=false;P.chargeT=0;P.saberStage=0;P.saberCd=0;P.dashCd=0;P.iframes=0;P.dead=false;P.hurtT=0;
  G.time=0;G.kills=0;G.jaCount=0;G.shake=0;G.hitstop=0;G.lastAttackAt=-9;G.bossSpawned=false;
  G.camYaw=0;G.camPitch=.3;
  hero.grp.visible=true;hero.grp.rotation.set(0,P.ry,0);
  spawnBarrels();
  $("bossbar").classList.add("hidden");
  updateHUD(true);
}
export function startGame(){
  audioInit();resetGame();
  G.mode="playing";document.body.classList.add("playing");
  G.dragMode=false;showCamHint(false);
  $("titleScr").classList.add("hidden");$("endScr").classList.add("hidden");$("pauseScr").classList.add("hidden");
  $("hud").classList.remove("hidden");
  startWave(1);
  lockPointer();
}
/* Camera control must never depend on pointer lock alone: inside an
   embedded iframe the lock request is often refused. Drag-to-look and
   Q/E / arrow keys always work; pointer lock is only an enhancement. */
export function showCamHint(show){
  var el=$("camHint");if(!el)return;
  el.classList.toggle("hidden",!show||document.body.classList.contains("touch"));
}
export function enableDragMode(){
  G.dragMode=true;
  if(G.mode==="playing")showCamHint(true);
}
export function lockPointer(){
  if(document.body.classList.contains("touch")||document.pointerLockElement)return;
  if(!renderer.domElement.requestPointerLock){enableDragMode();return}
  G.lastLockTry=performance.now();
  try{
    var pr=renderer.domElement.requestPointerLock();
    if(pr&&pr.catch)pr.catch(function(){enableDragMode()});
  }catch(e){enableDragMode();return}
  /* older browsers fire pointerlockerror instead of returning a promise;
     if we are still unlocked shortly after asking, fall back to drag */
  setTimeout(function(){
    if(G.mode==="playing"&&!document.pointerLockElement)enableDragMode();
  },700);
}
export function pauseGame(){
  if(G.mode!=="playing")return;G.mode="paused";document.body.classList.remove("playing");$("pauseScr").classList.remove("hidden");
  showCamHint(false);
  if(document.pointerLockElement)document.exitPointerLock();
}
export function resumeGame(){
  if(G.mode!=="paused")return;audioInit();G.mode="playing";document.body.classList.add("playing");$("pauseScr").classList.add("hidden");
  if(G.dragMode)showCamHint(true);
  lockPointer();
}
export function endGame(victory){
  G.mode="over";G.victory=victory;document.body.classList.remove("playing");showCamHint(false);
  if(document.pointerLockElement)document.exitPointerLock();
  $("endKicker").textContent=victory?"MISSION COMPLETE":"MISSION FAILED";
  $("endTitle").innerHTML=victory?'討伐<span class="y">成功！</span>':'獵人<span class="y">倒下…</span>';
  $("endSub").textContent=victory?"冰原企鵝已被擊破，工廠回復和平。特殊武器「冰結散射」已登錄！":"裝甲損毀嚴重，緊急傳送回總部。再調整戰術挑戰一次！";
  $("stTime").textContent=fmtTime(G.time);
  $("stKills").textContent=G.kills;
  $("stJA").textContent=G.jaCount;
  var rank=!victory?"—":G.time<150&&P.hp>45?"S":G.time<210?"A":G.time<300?"B":"C";
  $("stRank").textContent=rank;
  $("endScr").classList.remove("hidden");
  $("bossbar").classList.add("hidden");
}

export function pruneEnemies(){enemies=enemies.filter(function(e){return e.alive})}
