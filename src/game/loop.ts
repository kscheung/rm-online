// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { ARENA, spawnBarrels } from './arena';
import { SFX } from './audio';
import { updateEnemy } from './enemies';
import { arcs, beams, bolts, dmgNums, ghosts, lockRing, parts, projectiles, showBanner, spawnDmgNum, telegraph, updateArcs, updateBeams, updateBolts, updateDmgNums, updateGhosts, updateParticles, wavesFx } from './fx';
import { barrels } from './arena';
import { pickups } from './lobby';
import { frameHUD, updateHUD } from './hud';
import { updateKeyboardCamera } from './input';
import { bindLobbyUI, openLoadout, renderLoadout, updateInteract, updatePickups } from './lobby';
import { animateHero, updateLock, updatePlayer } from './player';
import { updateProjectiles, updateShockwaves } from './projectiles';
import { camera, renderer, scene } from './scene';
import { G, P, applyEquipment, currentQuest, endGame, enemies, enterLobby, hero, pruneEnemies, spawnEnemy, startQuest, startWave } from './state';
import { EQUIPMENT_CATALOG } from './equipment';
import { SKILL_CATALOG } from './skills';
import { QUESTS } from './quests';
import { SAVE, consumeItem, currentPalette, currentWeaponItem, equipInstance, grantItem, setPaletteSkill, setPaletteWeapon, setSubpalette, skillUnlocked, switchPalette, unequipSlot } from './save';
import { trySkill, trySwitchPalette, useSubpalette } from './player';
import { damageEnemy, damagePlayer } from './damage';
import { $, REDUCED, clamp, lerp, rand } from './util';

/* ================= CAMERA / WAVE FLOW / LOOP ================= */
export function updateCamera(dt){
  if(G.mode==="title"){
    var a=performance.now()*.00016;
    hero.grp.position.set(0,0,6);hero.grp.rotation.y=Math.PI+Math.sin(a*2)*.25;
    P.x=0;P.z=6;P.ry=hero.grp.rotation.y;
    animateHero(dt,0,0);
    camera.position.set(Math.sin(a)*7.6,2.7+Math.sin(a*1.7)*.5,6+Math.cos(a)*7.6);
    camera.lookAt(0,1.65,6);
    return;
  }
  var dist=camera.aspect<1?13.2:9.6,cp=Math.cos(G.camPitch),sp=Math.sin(G.camPitch);
  var tx=P.x+Math.sin(G.camYaw)*dist*cp;
  var tz=P.z+Math.cos(G.camYaw)*dist*cp;
  var ty=P.y+2.1+sp*dist;
  tx=clamp(tx,-ARENA-7,ARENA+7);tz=clamp(tz,-ARENA-7,ARENA+7);ty=Math.max(ty,.7);
  var k=1-Math.pow(.0001,dt); /* smooth follow */
  camera.position.x=lerp(camera.position.x,tx,k);
  camera.position.y=lerp(camera.position.y,ty,k);
  camera.position.z=lerp(camera.position.z,tz,k);
  var lookX=P.x-Math.sin(G.camYaw)*2.2+Math.cos(G.camYaw)*1.7;
  var lookZ=P.z-Math.cos(G.camYaw)*2.2-Math.sin(G.camYaw)*1.7;
  if(G.shake>0&&!REDUCED){
    lookX+=rand(-1,1)*G.shake*.5;lookZ+=rand(-1,1)*G.shake*.5;
    camera.position.y+=rand(-1,1)*G.shake*.3;
  }
  camera.lookAt(lookX,P.y+1.95,lookZ);
}
export function spawnPosAway(){
  for(var i=0;i<12;i++){
    var a=rand(0,Math.PI*2),r=rand(13,23);
    var x=clamp(P.x+Math.cos(a)*r,-ARENA+3,ARENA-3);
    var z=clamp(P.z+Math.sin(a)*r,-ARENA+3,ARENA-3);
    if(Math.hypot(x-P.x,z-P.z)>10)return{x:x,z:z};
  }
  return{x:0,z:-18};
}
export function updateWaves(dt){
  if(G.spawnQueue.length){
    G.spawnTimer-=dt;
    if(G.spawnTimer<=0){G.spawnTimer=.85;
      var type=G.spawnQueue.shift(),pos=spawnPosAway();
      spawnEnemy(type,pos.x,pos.z);updateHUD()}
    return;
  }
  var alive=enemies.some(function(e){return e.alive});
  var quest=currentQuest(),bossWave=quest.waves.length+1;
  if(G.wave===bossWave&&!G.bossSpawned){
    G.betweenTimer-=dt;
    if(G.betweenTimer<=0){
      G.bossSpawned=true;
      var boss=spawnEnemy(quest.boss.type,0,-17);boss.ry=0;
      $("bossbar").classList.remove("hidden");
      showBanner(quest.boss.name,quest.boss.sub,true,2100);
      G.shake=Math.max(G.shake,.45);SFX.boom(false);
      updateHUD();
    }
    return;
  }
  if(!alive&&G.mode==="playing"&&G.wave>=1&&G.wave<bossWave){
    G.clearT=(G.clearT||0)+dt;
    if(G.clearT>1.7){
      G.clearT=0;
      P.hp=clamp(P.hp+18,0,P.maxHp);P.we=P.maxWe;
      spawnDmgNum(P.x,P.y+3,P.z,"HP +18 回復","ice",20);SFX.heal();
      spawnBarrels();
      startWave(G.wave+1);updateHUD(true);
    }
  }else G.clearT=0;
}
export var lastT=performance.now();
export function loop(now){
  requestAnimationFrame(loop);
  try{
    var rawDt=Math.min(.05,(now-lastT)/1000);lastT=now;
    var dt=rawDt;
    if(G.hitstop>0){G.hitstop-=rawDt;dt=rawDt*.12}
    G.shake=Math.max(0,G.shake-rawDt*1.7);
    if(G.mode==="playing"){
      G.time+=dt;
      updateKeyboardCamera(dt);
      updatePlayer(dt);
      enemies.forEach(function(e){if(e.alive)updateEnemy(e,dt)});
      pruneEnemies();
      updateProjectiles(dt);
      updateShockwaves(dt);
      updateWaves(dt);
      updateLock();
      frameHUD(dt);
    }else if(G.mode==="lobby"){
      if(!G.uiOpen){updateKeyboardCamera(dt);updatePlayer(dt)}
      updateInteract();
      frameHUD(dt);
    }else if(G.mode==="ending"){
      G.time+=dt;
      if(P.dead){hero.grp.rotation.x=lerp(hero.grp.rotation.x,-Math.PI/2.3,dt*3);
        hero.grp.position.y=lerp(hero.grp.position.y,.35,dt*3)}
      updateProjectiles(dt);updateShockwaves(dt);
      G.endTimer-=rawDt;
      if(G.endTimer<=0)endGame(G.victory);
    }
    updatePickups(dt);
    updateParticles(dt);updateGhosts(dt);updateArcs(dt);updateBolts(dt);updateBeams(dt);
    updateDmgNums(rawDt);
    updateCamera(rawDt);
    renderer.render(scene,camera);
  }catch(err){
    var b=$("errbox");b.style.display="block";b.textContent="Error: "+(err&&err.message||err);
    if(window.console)console.error(err);
  }
}

export function initGame(){
  bindLobbyUI();
  spawnBarrels();
  hero.grp.position.set(0,0,6);
  camera.position.set(6,3,13);
  updateHUD(true);
  requestAnimationFrame(loop);
}

/* headless 驗證用 hooks：俾自動測試驅動完整循環，唔影響玩法 */
window.__RM_TEST__={G:G,P:P,SAVE:SAVE,QUESTS:QUESTS,EQUIPMENT_CATALOG:EQUIPMENT_CATALOG,
  SKILL_CATALOG:SKILL_CATALOG,currentPalette:currentPalette,
  currentWeaponItem:currentWeaponItem,switchPalette:switchPalette,
  trySwitchPalette:trySwitchPalette,trySkill:trySkill,useSubpalette:useSubpalette,
  setPaletteWeapon:setPaletteWeapon,setPaletteSkill:setPaletteSkill,
  setSubpalette:setSubpalette,skillUnlocked:skillUnlocked,
  enterLobby:enterLobby,startQuest:startQuest,currentQuest:currentQuest,
  applyEquipment:applyEquipment,damageEnemy:damageEnemy,damagePlayer:damagePlayer,
  grantItem:grantItem,consumeItem:consumeItem,equipInstance:equipInstance,
  unequipSlot:unequipSlot,openLoadout:openLoadout,renderLoadout:renderLoadout,
  scene:scene,hero:hero,
  fx:{projectiles:projectiles,wavesFx:wavesFx,arcs:arcs,bolts:bolts,beams:beams,
    ghosts:ghosts,parts:parts,dmgNums:dmgNums,telegraph:telegraph,lockRing:lockRing},
  barrels:function(){return barrels},pickups:function(){return pickups},
  enemies:function(){return enemies}};
