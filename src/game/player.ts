// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import * as THREE from 'three';
import { ARENA, barrels, obstacles } from './arena';
import { SFX } from './audio';
import { damageBarrel, damageEnemy } from './damage';
import { fireProjectile, lockRing, screenFlash, showJAPop, spawnArc, spawnBolt, spawnDmgNum, spawnGhost, spawnParticles, toScreen } from './fx';
import { updateHUD } from './hud';
import { joyVec, keys, updateKeyboardCamera } from './input';
import { LOBBY_BOUNDS } from './lobby';
import { SAVE, consumeItem, consumableCount, currentPalette, currentWeaponItem, setActivePalette, skillUnlocked, switchPalette } from './save';
import { SKILL_BY_ID } from './skills';
import { camera } from './scene';
import { G, P, enemies, hero, heroMats } from './state';
import { $, REDUCED, angDiff, clamp, lerp, rand } from './util';

export var mouseChargeHeld=false;
/* ================= PLAYER ACTIONS ================= */
export function moveInput(){
  /* WASD only: arrow keys steer the camera (updateKeyboardCamera).
     Movement is camera-relative: updatePlayer rotates this input by
     camYaw, so W always runs toward where the camera faces. */
  var x=0,z=0;
  if(keys.KeyW)z-=1;if(keys.KeyS)z+=1;
  if(keys.KeyA)x-=1;if(keys.KeyD)x+=1;
  x+=joyVec.x;z+=joyVec.y;
  var len=Math.hypot(x,z);if(len>1){x/=len;z/=len}
  return {x:x,z:z,len:Math.min(1,len)};
}
export function facingTarget(){
  if(G.lockTarget&&G.lockTarget.alive){
    var dx=G.lockTarget.x-P.x,dz=G.lockTarget.z-P.z;
    if(dx*dx+dz*dz<1600)return Math.atan2(dx,dz);
  }
  return Math.atan2(-Math.sin(G.camYaw),-Math.cos(G.camYaw));
}
export function isJustAttack(){
  var dt=G.time-G.lastAttackAt;
  return dt>=.38&&dt<=.82;
}
export function registerAttack(ja){
  G.lastAttackAt=G.time;
  if(ja){G.jaCount++;showJAPop();SFX.ja();P.we=clamp(P.we+8,0,P.maxWe)}
  return ja?1.5:1;
}
export function tryJump(){
  if(P.grounded&&!P.dead){P.vy=8.8;P.grounded=false;SFX.jump();
    spawnParticles(P.x,.15,P.z,8,0xbfe9ff,2.4,.4,.8,4,1)}
}
export function tryDash(){
  if(P.dashCd>0||P.dead)return;
  if(!P.grounded&&P.airDashed)return;
  var mi=moveInput(),dx,dz;
  if(mi.len>.15){
    var sin=Math.sin(G.camYaw),cos=Math.cos(G.camYaw);
    dx=cos*mi.x+sin*mi.z;dz=-sin*mi.x+cos*mi.z;
    var l=Math.hypot(dx,dz);dx/=l;dz/=l;
  }else{dx=Math.sin(P.ry);dz=Math.cos(P.ry)}
  P.dashDx=dx;P.dashDz=dz;P.dashT=.24;P.dashCd=.6*P.dashCdMult;P.iframes=Math.max(P.iframes,.38);
  if(!P.grounded){P.airDashed=true;P.vy=Math.max(P.vy,0)}
  P.ry=Math.atan2(dx,dz);
  SFX.dash();
  if(!REDUCED)$("speedlines").style.opacity=.85;
  spawnParticles(P.x,1,P.z,14,0x7dd7ff,3.5,.4,1.1,0,0);
}
export function currentWeaponType(){
  var w=currentWeaponItem();return w?w.weaponType:null;
}
/* 普通攻擊（左鍵 / 手機攻擊掣）：跟目前 palette 武器種類 */
export function normalAttackDown(){
  if(G.mode!=="playing"||P.dead)return;
  var t=currentWeaponType();
  if(t==="buster")beginCharge();
  else if(t==="saber")trySaber();
  else{SFX.empty();spawnDmgNum(P.x,P.y+2.9,P.z,"冇預裝武器！大廳 palette 設定","hurt",16)}
}
export function normalAttackUp(){
  if(currentWeaponType()==="buster")releaseCharge();
  else{P.charging=false;mouseChargeHeld=false}
}
export function beginCharge(){
  if(G.mode!=="playing"||P.dead||P.charging)return;
  if(currentWeaponType()!=="buster")return;
  P.charging=true;P.chargeT=0;P.chargeLv=0;P.chargePinged=0;mouseChargeHeld=true;
}
export function releaseCharge(){
  if(!P.charging)return;P.charging=false;mouseChargeHeld=false;
  if(G.mode!=="playing"||P.dead)return;
  fireBuster(P.chargeLv);
  P.chargeT=0;P.chargeLv=0;
}
export function aimPoint(){
  if(G.lockTarget&&G.lockTarget.alive){
    var t=G.lockTarget;
    return {x:t.x,y:t.y+t.height*.55,z:t.z,target:t};
  }
  var fx=-Math.sin(G.camYaw)*Math.cos(G.camPitch),fz=-Math.cos(G.camYaw)*Math.cos(G.camPitch);
  return {x:P.x+fx*24,y:1.6-Math.sin(G.camPitch)*10,z:P.z+fz*24,target:null};
}
export function muzzlePos(){
  var v=new THREE.Vector3();hero.refs.muzzle.getWorldPosition(v);return v;
}
export function fireBuster(lv){
  var ja=isJustAttack(),mult=registerAttack(ja);
  P.ry=facingTarget();P.attackAnimT=.32;
  var aim=aimPoint(),m=muzzlePos();
  var dx=aim.x-m.x,dy=aim.y-m.y,dz=aim.z-m.z,l=Math.hypot(dx,dy,dz)||1;
  var speed=lv===2?46:lv===1?40:38;
  var atk=(currentWeaponItem()||{}).attack||[13,30,58];
  var dmg=atk[lv]*mult;
  fireProjectile({friendly:true,kind:"buster",x:m.x,y:m.y,z:m.z,
    vx:dx/l*speed,vy:dy/l*speed,vz:dz/l*speed,dmg:dmg,r:lv===2?1.15:lv===1?.8:.55,
    scale:lv===2?2.6:lv===1?1.7:1,target:aim.target,homing:aim.target?2.6:0,
    pierce:lv===2,ja:ja,color:lv===2?0xffd83d:lv===1?0x19c8ff:0x1e9bff,
    coreColor:lv===2?0xfff6c9:0xffffff,life:1.8});
  SFX.shoot(lv);
  spawnParticles(m.x,m.y,m.z,lv===2?26:10,lv===2?0xffd83d:0x7dd7ff,4,.35,1,0,0);
  if(lv===2){G.shake=Math.max(G.shake,.22);screenFlash(.18)}
  P.vx-=Math.sin(P.ry)*(lv===2?3.2:lv===1?1.4:.5);
  P.vz-=Math.cos(P.ry)*(lv===2?3.2:lv===1?1.4:.5);
}
export function trySaber(){
  if(G.mode!=="playing"||P.dead||P.saberCd>0)return;
  if(P.charging){P.charging=false;P.chargeT=0}
  var ja=isJustAttack(),mult=registerAttack(ja);
  var stage=P.saberStage;P.saberStage=(P.saberStage+1)%3;
  P.saberCd=.36;P.saberT=.34;P.attackAnimT=.34;
  P.ry=facingTarget();
  hero.refs.blade.visible=true;hero.refs.bladeCore.visible=true;
  spawnArc(P.x,P.y,P.z,P.ry,stage);
  SFX.saber(stage);
  /* lunge */
  P.vx+=Math.sin(P.ry)*(stage===2?7:4.5);P.vz+=Math.cos(P.ry)*(stage===2?7:4.5);
  var atk=(currentWeaponItem()||{}).attack||[19,21,32];
  var dmg=atk[stage]*mult,hitAny=false;
  enemies.forEach(function(e){
    if(!e.alive||e.spawnT>0)return;
    var dx=e.x-P.x,dz=e.z-P.z,d=Math.hypot(dx,dz);
    if(d<3.6+e.r&&Math.abs((e.y+e.height/2)-(P.y+1.4))<2.6){
      var ang=Math.abs(angDiff(Math.atan2(dx,dz),P.ry));
      if(ang<1.25||d<1.6){damageEnemy(e,dmg,"saber",ja);hitAny=true}
    }
  });
  barrels.forEach(function(b){if(b.alive&&Math.hypot(b.x-P.x,b.z-P.z)<3.4)damageBarrel(b,dmg)});
  if(hitAny){P.we=clamp(P.we+9,0,P.maxWe);G.hitstop=Math.max(G.hitstop,stage===2?.07:.04);G.shake=Math.max(G.shake,.14)}
}
export function spendWE(cost){
  if(P.we<cost){SFX.empty();spawnDmgNum(P.x,P.y+2.9,P.z,"WE 不足！","hurt",17);return false}
  P.we-=cost;return true;
}
/* ---------- 技能（palette 技能格 1/2/3，右鍵/F = 技能格 1）----------
   技能定義喺 skills.ts，配格喺 save.ts setPaletteSkill 驗證相容性；
   呢度按技能 id 執行招式。冰/電係手炮技能，迴旋/突進係光劍技能。 */
export function trySkill(slotIdx){
  if(G.mode!=="playing"||P.dead)return;
  var pal=currentPalette(),sid=pal.skills[slotIdx];
  if(!sid){
    SFX.empty();
    spawnDmgNum(P.x,P.y+2.9,P.z,"技能格 "+(slotIdx+1)+" 未配技能（大廳 palette 設定）","hurt",15);
    return;
  }
  var sk=SKILL_BY_ID[sid];
  if(!sk||!skillUnlocked(sid))return;
  if(sid==="ice")castIce(sk);
  else if(sid==="elec")castElec(sk);
  else if(sid==="spin")castSpin(sk);
  else if(sid==="lunge")castLunge(sk);
}
function castIce(sk){
  if(P.saberCd>.18)return;
  if(!spendWE(sk.cost))return;
  var ja=isJustAttack(),mult=registerAttack(ja);
  P.ry=facingTarget();P.attackAnimT=.4;P.saberCd=Math.max(P.saberCd,.3);
  var aim=aimPoint(),m=muzzlePos();
  var baseAng=Math.atan2(aim.x-P.x,aim.z-P.z);
  for(var i=0;i<7;i++){
    var a=baseAng+(i-3)*.13,sp=30;
    fireProjectile({friendly:true,kind:"ice",x:m.x,y:m.y,z:m.z,
      vx:Math.sin(a)*sp,vy:rand(-.6,1.2),vz:Math.cos(a)*sp,
      dmg:11*mult,r:.65,scale:1.15,slow:3,ja:ja,life:1.1,color:0x8fe8ff});
  }
  SFX.ice();
  spawnParticles(m.x,m.y,m.z,24,0x8fe8ff,5,.5,1,2,1);
  updateHUD(true);
}
function castElec(sk){
  var first=G.lockTarget&&G.lockTarget.alive?G.lockTarget:null;
  if(!first){
    var best=1e9;enemies.forEach(function(e){if(e.alive&&e.spawnT<=0){
      var d=Math.hypot(e.x-P.x,e.z-P.z);if(d<best){best=d;first=e}}});
    if(!first||best>26){spawnDmgNum(P.x,P.y+2.9,P.z,"冇目標！","hurt",17);SFX.empty();return}
  }
  if(!spendWE(sk.cost))return;
  var ja=isJustAttack(),mult=registerAttack(ja);
  P.ry=facingTarget();P.attackAnimT=.45;P.saberCd=Math.max(P.saberCd,.3);
  var chain=[first],pool=enemies.filter(function(e){return e.alive&&e.spawnT<=0&&e!==first});
  while(chain.length<4&&pool.length){
    var last=chain[chain.length-1],bi=-1,bd=1e9;
    pool.forEach(function(e,i){var d=Math.hypot(e.x-last.x,e.z-last.z);if(d<bd){bd=d;bi=i}});
    if(bd>11)break;chain.push(pool.splice(bi,1)[0]);
  }
  var m=muzzlePos(),points=[{x:m.x,y:m.y,z:m.z}];
  chain.forEach(function(e){points.push({x:e.x,y:e.y+e.height*.6,z:e.z})});
  spawnBolt(points);spawnBolt(points);
  chain.forEach(function(e,i){
    damageEnemy(e,(e.type==="boss"?40:36)*mult*(i?0.75:1),"elec",ja);
    spawnParticles(e.x,e.y+e.height*.6,e.z,18,0xffe45e,6,.45,1.1,3,2);
  });
  SFX.elec();G.shake=Math.max(G.shake,.16);screenFlash(.12);
  updateHUD(true);
}
/* 迴旋斬：全圈判定（半徑 4.4+e.r），弧帶 1.42-3.40 高度 1.78
   同水平斬同一條帶，弧外緣喺判定之內，唔會誤導距離。
   方向：全圈對稱，中心跟玩家位置（placeArc stage 3 同 stage 0/1）。 */
function castSpin(sk){
  if(P.saberCd>0)return;
  if(!spendWE(sk.cost))return;
  var ja=isJustAttack(),mult=registerAttack(ja);
  P.saberCd=.55;P.saberT=.34;P.attackAnimT=.4;P.saberStage=1;
  hero.refs.blade.visible=true;hero.refs.bladeCore.visible=true;
  spawnArc(P.x,P.y,P.z,P.ry,3);
  SFX.saber(2);
  var dmg=26*mult,hitAny=false;
  enemies.forEach(function(e){
    if(!e.alive||e.spawnT>0)return;
    var d=Math.hypot(e.x-P.x,e.z-P.z);
    if(d<4.4+e.r&&Math.abs((e.y+e.height/2)-(P.y+1.4))<2.6){
      damageEnemy(e,dmg,"saber",ja);hitAny=true;
    }
  });
  barrels.forEach(function(b){if(b.alive&&Math.hypot(b.x-P.x,b.z-P.z)<4.2)damageBarrel(b,dmg)});
  if(hitAny){P.we=clamp(P.we+6,0,P.maxWe);G.hitstop=Math.max(G.hitstop,.05);G.shake=Math.max(G.shake,.16)}
  spawnParticles(P.x,P.y+1.6,P.z,26,0x51ff8a,6,.45,1.1,0,0);
  updateHUD(true);
}
/* 突進斬：向前突進 + 前方扇形判定（ry ±1.0rad，距離 4.0+e.r），
   弧用 stage 2 豎弧（中心對正 forward，見 fx.ts 方向註解），
   弧外緣 3.02 喺判定之內。突進方向 = (sin ry, cos ry) = forward。 */
function castLunge(sk){
  if(P.saberCd>0)return;
  if(!spendWE(sk.cost))return;
  var ja=isJustAttack(),mult=registerAttack(ja);
  P.ry=facingTarget();
  P.saberCd=.5;P.saberT=.34;P.attackAnimT=.4;P.saberStage=0;
  hero.refs.blade.visible=true;hero.refs.bladeCore.visible=true;
  spawnArc(P.x,P.y,P.z,P.ry,2);
  SFX.saber(1);SFX.dash();
  P.vx=Math.sin(P.ry)*17;P.vz=Math.cos(P.ry)*17;
  if(!REDUCED)$("speedlines").style.opacity=.6;
  spawnGhost(P.x,P.y,P.z,P.ry);
  var dmg=30*mult,hitAny=false;
  enemies.forEach(function(e){
    if(!e.alive||e.spawnT>0)return;
    var dx=e.x-P.x,dz=e.z-P.z,d=Math.hypot(dx,dz);
    if(d<4.0+e.r&&Math.abs((e.y+e.height/2)-(P.y+1.4))<2.6){
      var ang=Math.abs(angDiff(Math.atan2(dx,dz),P.ry));
      if(ang<1.0||d<1.6){damageEnemy(e,dmg,"saber",ja);hitAny=true}
    }
  });
  barrels.forEach(function(b){
    if(!b.alive)return;
    var dx=b.x-P.x,dz=b.z-P.z;
    if(Math.hypot(dx,dz)<3.8&&Math.abs(angDiff(Math.atan2(dx,dz),P.ry))<1.0)
      damageBarrel(b,dmg);
  });
  if(hitAny){P.we=clamp(P.we+6,0,P.maxWe);G.hitstop=Math.max(G.hitstop,.06);G.shake=Math.max(G.shake,.16)}
  updateHUD(true);
}
/* 切換武器 palette（Tab / Z / 滾輪 / 手機切換掣） */
export function trySwitchPalette(dir){
  if(G.mode!=="playing"&&G.mode!=="lobby")return;
  if(P.charging){P.charging=false;P.chargeT=0;P.chargeLv=0;mouseChargeHeld=false}
  var idx=switchPalette(dir||1);
  var w=currentWeaponItem();
  SFX.ja();
  spawnDmgNum(P.x,P.y+3,P.z,"Palette "+(idx+1)+" ・ "+(w?w.name:""),"ice",19);
  spawnParticles(P.x,P.y+1.4,P.z,18,w?w.color:0xffffff,4,.45,1.1,0,1);
  updateHUD(true);
}
export function tryPaletteIndex(idx){
  if(G.mode!=="playing"&&G.mode!=="lobby")return;
  if(setActivePalette(idx)){
    var w=currentWeaponItem();
    SFX.ja();
    spawnDmgNum(P.x,P.y+3,P.z,"Palette "+(idx+1)+" ・ "+(w?w.name:""),"ice",19);
    updateHUD(true);
  }
}
/* subpalette 道具快捷格（鍵 6/7/8/9/0，T = 第一格別名） */
export function useSubpalette(slotIdx){
  if(G.mode!=="playing"||P.dead)return;
  var itemId=SAVE.subpalette[slotIdx];
  if(!itemId){
    SFX.empty();
    spawnDmgNum(P.x,P.y+2.9,P.z,"快捷格 "+["6","7","8","9","0"][slotIdx]+" 未安排道具（大廳背包設定）","hurt",15);
    return;
  }
  if(consumableCount(itemId)<=0){
    SFX.empty();spawnDmgNum(P.x,P.y+2.9,P.z,"冇貨喇！（敵機掉落補充）","hurt",16);return;
  }
  if(P.hp>=P.maxHp){spawnDmgNum(P.x,P.y+2.9,P.z,"HP 全滿","ice",16);return}
  var it=consumeItem(itemId);
  if(!it)return;
  var heal=it.heal||40;
  P.hp=clamp(P.hp+heal,0,P.maxHp);P.healT=.8;SFX.heal();
  spawnParticles(P.x,P.y+1.2,P.z,30,0x51ff8a,3,.8,1.1,-3,3.5);
  spawnDmgNum(P.x,P.y+3,P.z,"✚ +"+heal+" HP","ice",24);
  updateHUD(true);
}
export function tryHeal(){
  if(G.mode!=="playing"||P.dead)return;
  if(P.tanks<=0){SFX.empty();spawnDmgNum(P.x,P.y+2.9,P.z,"SUB TANK 空！","hurt",16);return}
  if(P.hp>=P.maxHp){spawnDmgNum(P.x,P.y+2.9,P.z,"HP 全滿","ice",16);return}
  P.tanks--;P.hp=clamp(P.hp+52,0,P.maxHp);P.healT=.8;SFX.heal();
  spawnParticles(P.x,P.y+1.2,P.z,34,0x51ff8a,3,.8,1.1,-3,3.5);
  spawnDmgNum(P.x,P.y+3,P.z,"+52 HP","ice",24);
  updateHUD(true);
}
/* ================= PLAYER UPDATE / ANIMATION ================= */
export function updatePlayer(dt){
  P.dashCd=Math.max(0,P.dashCd-dt);P.saberCd=Math.max(0,P.saberCd-dt);
  P.iframes=Math.max(0,P.iframes-dt);P.hurtT=Math.max(0,P.hurtT-dt);
  P.attackAnimT=Math.max(0,P.attackAnimT-dt);P.saberT=Math.max(0,P.saberT-dt);
  if(P.saberT<=0){hero.refs.blade.visible=false;hero.refs.bladeCore.visible=false}
  var mi=moveInput();
  var sin=Math.sin(G.camYaw),cos=Math.cos(G.camYaw);
  var wx=cos*mi.x+sin*mi.z, wz=-sin*mi.x+cos*mi.z;
  var speed=(P.charging?3.4:7.2)*P.speedMult;
  if(P.dashT>0){
    P.dashT-=dt;
    P.vx=P.dashDx*19;P.vz=P.dashDz*19;
    spawnGhost(P.x,P.y,P.z,P.ry);
    if(P.dashT<=0&&!REDUCED)$("speedlines").style.opacity=0;
  }else{
    var accel=P.grounded?11:5.5;
    P.vx=lerp(P.vx,wx*speed,Math.min(1,accel*dt));
    P.vz=lerp(P.vz,wz*speed,Math.min(1,accel*dt));
  }
  /* gravity / jump */
  P.vy-=23*dt;P.y+=P.vy*dt;
  if(P.y<=0){if(!P.grounded&&P.vy<-4)spawnParticles(P.x,.15,P.z,10,0xbfe9ff,3,.4,.9,4,1);
    P.y=0;P.vy=0;P.grounded=true;P.airDashed=false}
  else P.grounded=false;
  P.x+=P.vx*dt;P.z+=P.vz*dt;
  if(G.area==="lobby"){
    P.x=clamp(P.x,-LOBBY_BOUNDS.x,LOBBY_BOUNDS.x);
    P.z=clamp(P.z,LOBBY_BOUNDS.zMin,LOBBY_BOUNDS.zMax);
  }else{
    P.x=clamp(P.x,-ARENA+.8,ARENA-.8);P.z=clamp(P.z,-ARENA+.8,ARENA-.8);
  }
  if(G.area!=="lobby")obstacles.forEach(function(o){
    if(P.y>o.h-.4)return;
    var dx=P.x-o.x,dz=P.z-o.z,d=Math.hypot(dx,dz),min=o.r+.55;
    if(d<min&&d>.01){P.x=o.x+dx/d*min;P.z=o.z+dz/d*min}
  });
  if(G.area!=="lobby")barrels.forEach(function(b){if(!b.alive)return;
    var dx=P.x-b.x,dz=P.z-b.z,d=Math.hypot(dx,dz);
    if(d<1.45&&d>.01){P.x=b.x+dx/d*1.45;P.z=b.z+dz/d*1.45}});
  /* facing */
  var hSpeed=Math.hypot(P.vx,P.vz);
  var wantRy=null;
  if(P.charging||P.attackAnimT>0)wantRy=facingTarget();
  else if(mi.len>.15&&P.dashT<=0)wantRy=Math.atan2(wx,wz);
  if(wantRy!==null)P.ry+=angDiff(wantRy,P.ry)*Math.min(1,dt*16);
  /* charging */
  if(P.charging){
    P.chargeT+=dt;
    var lv=P.chargeT>=.95?2:P.chargeT>=.35?1:0;
    if(lv>P.chargePinged){P.chargePinged=lv;SFX.charge(lv);
      var m=muzzlePos();spawnParticles(m.x,m.y,m.z,16,lv===2?0xffd83d:0x7dd7ff,3.5,.4,1,0,0);
      if(lv===2&&!REDUCED)$("speedlines").style.opacity=.45}
    P.chargeLv=lv;
    if(Math.random()<.6){var m2=muzzlePos();
      spawnParticles(m2.x+rand(-.7,.7),m2.y+rand(-.7,.7),m2.z+rand(-.7,.7),1,lv===2?0xffd83d:0x7dd7ff,.6,.3,1,0,0)}
  }else if($("speedlines").style.opacity&&P.dashT<=0&&G.mode==="playing")$("speedlines").style.opacity=0;
  var orb=hero.refs.chargeOrb,halo=hero.refs.chargeHalo;
  if(P.charging){
    orb.visible=halo.visible=true;
    var os=.55+P.chargeLv*.75+Math.min(.5,P.chargeT*.35)+Math.sin(G.time*26)*.07;
    orb.scale.setScalar(os);halo.scale.setScalar(os*1.25);
    orb.material.color.setHex(P.chargeLv===2?0xfff6c9:0x9be9ff);
    halo.material.color.setHex(P.chargeLv===2?0xffd83d:0x1e9bff);
  }else orb.visible=halo.visible=false;
  /* WE slow regen when idle-ish */
  P.we=clamp(P.we+dt*1.6,0,P.maxWe);
  animateHero(dt,hSpeed,mi.len);
  hero.grp.position.set(P.x,P.y,P.z);
  hero.grp.rotation.y=P.ry;
  /* hurt blink */
  var blink=P.iframes>0&&P.dashT<=0&&(Math.floor(G.time*18)%2===0);
  hero.grp.visible=!blink||P.dead;
  for(var i=0;i<heroMats.length;i++)
    heroMats[i].emissive.setHex(P.hurtT>0?0x881111:P.healT>0?0x116622:0x000000);
  P.healT=Math.max(0,P.healT-dt);
}
export function animateHero(dt,hSpeed,moveLen){
  var r=hero.refs,t=G.mode==="lobby"?performance.now()/1000:G.time;
  var running=hSpeed>1.2&&P.grounded;
  if(running)P.runPhase+=dt*(5+hSpeed*1.15);
  var sw=running?Math.sin(P.runPhase)*.85:0;
  var bob=running?Math.abs(Math.sin(P.runPhase))*.13:Math.sin(t*2.2)*.035;
  r.torso.position.y=1.02+bob;
  r.torso.rotation.x=lerp(r.torso.rotation.x,P.dashT>0?.55:running?.22:!P.grounded?.12:0,Math.min(1,dt*10));
  if(!P.grounded){
    r.legL.rotation.x=lerp(r.legL.rotation.x,-.65,dt*10);
    r.legR.rotation.x=lerp(r.legR.rotation.x,.45,dt*10);
  }else{
    r.legL.rotation.x=lerp(r.legL.rotation.x,sw,Math.min(1,dt*18));
    r.legR.rotation.x=lerp(r.legR.rotation.x,-sw,Math.min(1,dt*18));
  }
  /* right arm: aim buster when charging / just fired (not mid-saber, when the
     torso twist would swing the cannon sideways) */
  var aiming=P.charging||(P.attackAnimT>0&&P.saberT<=0);
  r.armR.rotation.x=lerp(r.armR.rotation.x,aiming?-Math.PI/2:(running?-sw*.75:Math.sin(t*2.2)*.06),Math.min(1,dt*16));
  r.elR.rotation.x=lerp(r.elR.rotation.x,aiming?0:-.25,Math.min(1,dt*12));
  /* left arm: saber swings. The blade lies along the forearm, so the arm pose
     IS the blade direction. Stages 0/1: arm raised forward, torso twists
     monotonically side to side — a horizontal slash sweeping through the flat
     arc, crossing its centre at prog=.5. Stage 2: windup overhead, then a
     monotonic downward chop through the upright arc. (Previously each stage
     used sin(prog*PI), so the arm swung out and back within one slash and
     never travelled in the direction the arc suggested.) */
  if(P.saberT>0){
    var st=(P.saberStage+2)%3,prog=clamp(1-P.saberT/.34,0,1);
    var ease=prog*prog*(3-2*prog);
    r.elL.rotation.x=0;
    if(st===2){
      var wind=clamp(prog/.22,0,1);wind=wind*wind*(3-2*wind);
      var chop=clamp((prog-.22)/.78,0,1);chop=chop*chop*(3-2*chop);
      if(prog<.22){r.armL.rotation.x=lerp(-.8,-2.45,wind);r.torso.rotation.y=lerp(1.05,.1,wind)}
      else{r.armL.rotation.x=lerp(-2.45,-.75,chop);r.torso.rotation.y=lerp(.1,-.15,chop)}
      r.armL.rotation.z=.08;
    }else{
      var dir=st===0?1:-1;
      r.armL.rotation.x=lerp(-.55,-1.25,clamp(prog*3.5,0,1));
      r.armL.rotation.z=dir*.06;
      r.torso.rotation.y=dir*lerp(1.05,-1.05,ease);
    }
  }else{
    r.armL.rotation.x=lerp(r.armL.rotation.x,running?sw*.75:Math.sin(t*2.2+1)*.06,Math.min(1,dt*14));
    r.armL.rotation.z=lerp(r.armL.rotation.z,.12,Math.min(1,dt*10));
    r.torso.rotation.y=lerp(r.torso.rotation.y,0,Math.min(1,dt*10));
  }
  r.head.rotation.y=lerp(r.head.rotation.y,aiming?0:Math.sin(t*.7)*.08,Math.min(1,dt*6));
}
export function updateLock(){
  var best=null,bestScore=1e9;
  var fx=-Math.sin(G.camYaw),fz=-Math.cos(G.camYaw);
  enemies.forEach(function(e){
    if(!e.alive||e.spawnT>0)return;
    var dx=e.x-P.x,dz=e.z-P.z,d=Math.hypot(dx,dz);
    if(d>32)return;
    var dot=d>0?(dx*fx+dz*fz)/d:1;
    var score=d-(dot>0?dot*9:-14);
    if(score<bestScore){bestScore=score;best=e}
  });
  G.lockTarget=best;
  if(best){
    lockRing.visible=true;
    lockRing.position.set(best.x,.06,best.z);
    var s=best.r+.45;lockRing.scale.set(s,1,s);
    lockRing.rotation.y+=.03;
    var sp=toScreen(best.x,best.y+best.height+.55,best.z);
    var lm=$("lockmark");
    if(sp.behind){lm.classList.add("hidden")}
    else{lm.classList.remove("hidden");lm.style.left=sp.x+"px";lm.style.top=sp.y+"px";
      $("lockhpfill").style.transform="scaleX("+clamp(best.hp/best.maxHp,0,1)+")"}
  }else{lockRing.visible=false;$("lockmark").classList.add("hidden")}
}

