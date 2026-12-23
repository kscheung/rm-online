// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { clearBarrels, spawnBarrels } from './arena';
import { LEVEL, beginLevel, buildLevel, clearLevel, drawFullMap } from './level';
import { SFX, audioInit } from './audio';
import { applyHunterGear, buildBoss, buildFlyer, buildHeavy, buildHunter, buildMelee } from './characters';
import { ENEMY_DEF } from './data';
import { QUESTS, QUEST_BY_ID, questUnlocked } from './quests';
import { clearFx, lockRing, showBanner, spawnBeam, spawnParticles } from './fx';
import { initGlbHunter, setGlbWeaponVisibility } from './glbHunter';
import { resetHudDisp, updateHUD } from './hud';
import { clearPickups, resetTeleportFx, setLobbyVisible } from './lobby';
import { SAVE, awardQuestCredits, currentWeaponItem, derivedStats, equippedItem, persistSave } from './save';
import { OUTLINE_MAT, renderer, scene, setThemeTint } from './scene';
import { toggleTunePanel } from './tune'; /* tune 冇 import 其他 game 模組，冇 cycle */
import { $, clamp, fmtTime, rand } from './util';

/* ================= GAME STATE ================= */
export var hero=buildHunter();scene.add(hero.grp);
export var heroMats=collectMats(hero.grp);
/* Mixamo GLB 接入（glbHunter.ts）：有 models/hunter.glb 就換 GLB
   模型+真人動作，冇就靜默留程序版。載入成功後重收 heroMats
   （受傷/回復閃爍要閃 GLB 嘅 toon material）同同步武器顯示。 */
initGlbHunter(hero,function(){
  heroMats=collectMats(hero.grp);
  refreshHeroGear();
});
export var G={
  mode:"title", /* title | lobby | playing | paused | ending | over */
  drops:[],uiOpen:null,area:"lobby",questId:QUESTS[0].id,
  /* 任務流程：櫃台接任務（acceptedQuestId）同傳送點出發分開。
     只存記憶體、唔入 SAVE，重新整理 / 返大廳即清除，要重新接。 */
  acceptedQuestId:null,teleporting:false,seed:0,mapOpen:false,
  time:0,kills:0,jaCount:0,wave:0,shake:0,hitstop:0,
  spawnQueue:[],spawnTimer:0,betweenTimer:0,bossSpawned:false,endTimer:0,victory:false,
  camYaw:0,camPitch:.32,lockTarget:null,lastAttackAt:-9,dragMode:false,lastLockTry:0,
  autoAim:false,autoAimTarget:null,padItemSel:0,padConnected:false, /* 手掣 L2 按住自動瞄準 / 方向左右選定道具格（□ 使用） */
  testMode:false,slowMotion:false,animTime:0 /* 測試模式只存記憶體，唔入 SAVE，重新整理即關 */
};
export var P={
  x:0,y:0,z:14,vx:0,vy:0,vz:0,ry:Math.PI,hp:100,maxHp:100,we:100,maxWe:100,tanks:2,
  grounded:true,dashT:0,dashCd:0,dashDx:0,dashDz:0,airDashed:false,iframes:0,hurtT:0,
  charging:false,chargeT:0,chargeLv:0,chargePinged:0,saberStage:0,saberT:0,saberCd:0,attackAnimT:0,
  saberDur:0,saberRy:0,saberBuffer:false,saberAir:false, /* 揮劍硬值：總時長/鎖定面向/連擊緩衝/空中起手 */
  runPhase:0,dead:false,healT:0,def:0,atkMult:1,speedMult:1,dashCdMult:1
};
export var enemies=[];
/* ================= 測試模式 =================
   開：唔扣 HP（受傷動作/閃爍/擊退照舊）、WE 無限、可開 x0.3 慢動作。
   關：即刻回復正常扣血，慢動作一併關。唔影響存檔/掉落/結算。 */
export var TEST_SLOW_SCALE=.3;
export function testTimeScale(){return G.testMode&&G.slowMotion?TEST_SLOW_SCALE:1}
export function updateTestModeUI(){
  var badge=$("testModeBadge"),tb=$("testModeBtn"),sb=$("slowMotionBtn");
  if(!badge||!tb||!sb)return;
  badge.classList.toggle("hidden",!G.testMode);
  badge.textContent="⚠ 測試模式 ON"+(G.slowMotion?" ・ 慢動作 x0.3":" ・ 無敵 / WE ∞");
  tb.classList.toggle("on",G.testMode);
  tb.setAttribute("aria-pressed",G.testMode?"true":"false");
  tb.innerHTML="🧪 測試模式 "+(G.testMode?"ON":"OFF")+" <span>[F9]</span>";
  sb.disabled=!G.testMode;
  sb.classList.toggle("on",G.testMode&&G.slowMotion);
  sb.setAttribute("aria-pressed",G.slowMotion?"true":"false");
  sb.innerHTML="🐢 慢動作 x0.3 "+(G.slowMotion?"ON":"OFF")+" <span>[F10]</span>";
  document.body.classList.toggle("test-mode",G.testMode);
}
export function setTestMode(on){
  G.testMode=!!on;
  if(!G.testMode)G.slowMotion=false;
  if(G.testMode)P.we=P.maxWe;
  updateTestModeUI();updateHUD(true);
  return G.testMode;
}
export function toggleTestMode(){return setTestMode(!G.testMode)}
export function setSlowMotion(on){
  G.slowMotion=!!on&&G.testMode;
  updateTestModeUI();updateHUD(true);
  return G.slowMotion;
}
export function toggleSlowMotion(){return setSlowMotion(!G.slowMotion)}
export function collectMats(grp){var mats=[];grp.traverse(function(m){if(m.isMesh&&m.material&&m.material.emissive&&m.material!==OUTLINE_MAT)mats.push(m.material)});return mats}
export function spawnEnemy(type,x,z){
  var quest=currentQuest();
  var built=type==="melee"?buildMelee():type==="flyer"?buildFlyer():type==="heavy"?buildHeavy():buildBoss(quest.boss.variant);
  var def=ENEMY_DEF[type];
  /* Boss 數值任務層覆寫（quest.boss.stats），唔填用預設，第一隻不變 */
  var bs=type==="boss"?(quest.boss.stats||{}):{};
  def={hp:bs.hp||def.hp,speed:bs.speed||def.speed,r:def.r,height:def.height,
    dmg:def.dmg,score:def.score};
  var e={type:type,grp:built.grp,refs:built.refs,x:x,z:z,y:type==="flyer"?3:0,ry:0,
    hp:def.hp,maxHp:def.hp,r:def.r,height:def.height,alive:true,spawnT:.55,
    vx:0,vz:0,vy:0,state:"chase",stateT:rand(.4,1.2),atkCd:rand(1,2),flashT:0,slowT:0,
    phase:rand(0,9),strafeDir:Math.random()<.5?-1:1,mats:collectMats(built.grp),
    enraged:false,volley:0,slideDx:0,slideDz:0,baseY:type==="flyer"?3:0,
    speed:def.speed,dmgMult:(type==="boss"&&bs.dmgMult)||1,
    variant:type==="boss"?quest.boss.variant:null};
  e.grp.position.set(x,e.y,z);e.grp.scale.setScalar(.01);
  scene.add(e.grp);enemies.push(e);
  spawnBeam(x,z,type==="boss"?2.6:1.1,type==="boss"?0xff4757:0x19c8ff);
  spawnParticles(x,1.2,z,22,type==="boss"?0xff4757:0x19c8ff,5,.6,1.1,-2,3);
  SFX.teleport();
  return e;
}
export function clearEnemies(){enemies.forEach(function(e){scene.remove(e.grp)});enemies=[];G.lockTarget=null;G.autoAim=false;G.autoAimTarget=null}
/* 集中清理關卡場景：所有離開任務路徑（勝利/死亡結算、放棄返大廳）
   同開始新任務前都經呢度，唔好逐條路徑散修。
   清：敵人/Boss、掉落視覺、爆桶、投射物同所有戰鬥特效（clearFx）、
   波次/計時狀態、玩家武器視覺。唔清：大廳物件、玩家本體、存檔、
   G.drops（結算畫面要顯示，startQuest/enterLobby 先清）。 */
export function clearQuestScene(keepLevel){
  G.mapOpen=false;var fm=$("fullMapScr");if(fm)fm.classList.add("hidden");
  clearEnemies();clearPickups();clearFx();
  /* keepLevel：startQuest 生成地圖後 resetGame 用，唔清區塊物件/爆桶 */
  if(!keepLevel){clearBarrels();clearLevel()}
  G.spawnQueue=[];G.spawnTimer=0;G.betweenTimer=0;G.endTimer=0;
  G.bossSpawned=false;G.wave=0;G.clearT=0;G.lockTarget=null;G.autoAim=false;G.autoAimTarget=null;
  G.shake=0;G.hitstop=0;
  P.charging=false;P.chargeT=0;P.chargeLv=0;P.saberT=0;P.dashT=0;
  /* 成把光劍收起（劍柄+劍刃+白芯+光暈）：之前漏 bladeGlow，
     結算畫面剩低半透明光暈劍冇白芯。返大廳/開任務 applyEquipment
     -> refreshHeroGear 會按 palette 顯示返。 */
  if(hero.refs.hilt)hero.refs.hilt.visible=false;
  hero.refs.blade.visible=false;hero.refs.bladeCore.visible=false;
  if(hero.refs.bladeGlow)hero.refs.bladeGlow.visible=false;
  hero.refs.chargeOrb.visible=false;hero.refs.chargeHalo.visible=false;
  var crossEl=$("cross");if(crossEl)crossEl.classList.remove("hot");
  heroMats.forEach(function(m){m.emissive.setHex(0x000000)});
  $("bossbar").classList.add("hidden");
}
/* 而家打緊邊個任務（定義喺 quests.ts registry） */
export function currentQuest(){return QUEST_BY_ID[G.questId]||QUESTS[0]}
export function acceptedQuest(){
  return G.acceptedQuestId?QUEST_BY_ID[G.acceptedQuestId]||null:null;
}
/* 已接任務 HUD：大廳先顯示，任務名 + 前往傳送點出發提示 */
export function updateAcceptedQuestUI(){
  var el=$("acceptedQuest"),q=acceptedQuest();
  if(!el)return;
  var show=!!q&&G.mode==="lobby";
  el.classList.toggle("hidden",!show);
  if(show)$("acceptedQuestName").textContent=q.name;
}
export function setAcceptedQuest(questId){
  if(questId&&(!QUEST_BY_ID[questId]||
     !questUnlocked(QUEST_BY_ID[questId],SAVE.questClears))){
    G.acceptedQuestId=null;
  }else{
    G.acceptedQuestId=questId||null;
    if(questId)G.questId=questId;
  }
  updateAcceptedQuestUI();
  return G.acceptedQuestId;
}
/* 裝備外觀同步去戰鬥模型（同背包預覽共用 buildHunter/applyHunterGear） */
export function refreshHeroGear(){
  applyHunterGear(hero,{head:equippedItem("head"),body:equippedItem("body"),
    arm:equippedItem("arm"),foot:equippedItem("foot"),weapon:currentWeaponItem()});
  /* GLB 版兩件武器同掛右手：跟 palette 顯示其中一件（程序版冇呢步） */
  var w=currentWeaponItem();
  setGlbWeaponVisibility(w?w.weaponType:null);
}
export function applyEquipment(full){
  refreshHeroGear();
  var st=derivedStats();
  var hpRatio=P.maxHp?P.hp/P.maxHp:1,weRatio=P.maxWe?P.we/P.maxWe:1;
  P.maxHp=st.maxHp;P.maxWe=st.maxWe;P.def=st.def;
  P.atkMult=st.atkMult;P.speedMult=st.speedMult;P.dashCdMult=st.dashCdMult;
  P.hp=full?P.maxHp:clamp(Math.round(P.maxHp*hpRatio),1,P.maxHp);
  P.we=full?P.maxWe:clamp(P.maxWe*weRatio,0,P.maxWe);
  updateHUD(true);
}
/* enterLobby()：返大廳清除已接任務（結算/放棄/死亡都要重新接）。
   enterLobby(questId)：結算「再接同一任務」專用，返大廳即已接好，
   玩家仍然要行去傳送點先出發，唔繞過流程。 */
export function enterLobby(acceptedQuestId){
  audioInit();clearQuestScene();G.drops=[];G.teleporting=false;
  setThemeTint(null);
  setLobbyVisible(true);G.area="lobby";G.mode="lobby";G.uiOpen=null;
  document.body.classList.add("playing");document.body.classList.add("lobby");showCamHint(false);
  if(document.pointerLockElement)document.exitPointerLock();
  /* 西端傳送台出生，面向東望中央大道（北排左資訊、中櫃台、右傳送點） */
  P.x=-21.5;P.y=0;P.z=0;P.vx=P.vy=P.vz=0;P.ry=Math.PI/2;P.tanks=2;
  P.charging=false;P.chargeT=0;P.saberStage=0;P.saberCd=0;P.saberT=0;P.saberBuffer=false;P.dashCd=0;
  P.iframes=0;P.dead=false;P.hurtT=0;P.healT=0;
  G.camYaw=-Math.PI/2;G.camPitch=.3;G.shake=0;G.hitstop=0;G.lockTarget=null;G.autoAim=false;G.autoAimTarget=null;
  hero.grp.visible=true;hero.grp.rotation.set(0,P.ry,0);
  hero.grp.position.set(P.x,0,P.z);
  applyEquipment(true);
  ["titleScr","endScr","pauseScr","questScr","loadoutScr","shopScr"].forEach(function(id){
    $(id).classList.add("hidden")});
  $("hud").classList.remove("hidden");
  $("bossbar").classList.add("hidden");
  setAcceptedQuest(typeof acceptedQuestId==="string"?acceptedQuestId:null);
  var aq=acceptedQuest();
  $("waveLabel").textContent=aq?"已接任務 ACCEPTED":"獵人總部 HUNTER HQ";
  $("remainLabel").textContent="任務";$("killLabel").textContent="已完成";
  $("remainNum").textContent="—";$("timerNum").textContent="--:--";
  $("hint").innerHTML="<div><b>WASD</b> 移動 ・ <b>拖動滑鼠 / Q·E</b> 轉鏡頭<br>行近櫃台㩒 <b>E</b> 互動 ・ 櫃台接任務 → 櫃台右邊傳送點出發 ・ 右前換裝<br><b>F9 / `</b> 測試模式（無敵・WE ∞）・ <b>F10</b> 慢動作 x0.3<br>🎮 <b>DualShock</b> 左搖桿移動・右搖桿瞄準・<b>R2</b> 攻擊/蓄力・<b>△</b> 跳・<b>○</b> Dash・<b>✕/L1/R1</b> 技能 1/2/3・<b>按住 L2</b> 自動瞄準・方向<b>上下</b>切武器・<b>左右</b>選道具格・<b>□</b> 用道具・<b>✕/L3</b> 互動（有提示時）・<b>R3</b> 地圖・<b>Options</b> 暫停・<b>Share</b> 調較</div>";
  if(aq)showBanner("已接任務",aq.name+" ・ 前往傳送點出發",false,2400);
  else showBanner("獵人總部","左邊總部資訊 ・ 中間任務櫃台接任務 ・ 接好去櫃台右邊傳送點出發",false,2200);
  updateAcceptedQuestUI();
  updateHUD(true);
}
/* 集中重置返標題初始狀態：init 同 pageshow(persisted) 共用。
   真 reload JS 會重跑本來就乾淨；但 bfcache / 預覽面板還原舊頁
   嗰陣 JS 唔重跑，成個任務狀態（HUD/小地圖/已接/測試模式/場景）
   會原封不動返嚟，所以還原嗰刻要主動全清。
   只清任務/畫面狀態，唔郁 SAVE（背包/裝備/解鎖保留）。 */
export function resetToTitle(){
  G.mode="title";G.area="lobby";G.uiOpen=null;G.questId=QUESTS[0].id;
  G.acceptedQuestId=null;G.teleporting=false;G.seed=0;G.drops=[];
  G.time=0;G.kills=0;G.jaCount=0;G.wave=0;G.shake=0;G.hitstop=0;
  G.spawnQueue=[];G.spawnTimer=0;G.betweenTimer=0;G.bossSpawned=false;
  G.endTimer=0;G.victory=false;G.camYaw=0;G.camPitch=.32;G.lockTarget=null;G.autoAim=false;G.autoAimTarget=null;
  G.dragMode=false;G.testMode=false;G.slowMotion=false;
  clearQuestScene();spawnBarrels(); /* 標題背景 arena 預設四桶，同初載一致 */
  setThemeTint(null);setLobbyVisible(false);resetTeleportFx();
  P.x=0;P.y=0;P.z=6;P.vx=P.vy=P.vz=0;P.ry=Math.PI;P.tanks=2;
  P.grounded=true;P.dashT=0;P.dashCd=0;P.airDashed=false;P.iframes=0;
  P.hurtT=0;P.charging=false;P.chargeT=0;P.chargeLv=0;P.chargePinged=0;
  P.saberStage=0;P.saberT=0;P.saberCd=0;P.attackAnimT=0;P.dead=false;P.healT=0;
  hero.grp.visible=true;hero.grp.rotation.set(0,P.ry,0);
  hero.grp.position.set(P.x,0,P.z);
  applyEquipment(true); /* 跟存檔裝備計上限，HP/WE 滿 */
  document.body.classList.remove("playing","lobby","test-mode");
  if(document.pointerLockElement)document.exitPointerLock();
  toggleTunePanel(false); /* 面板 z-index 高過標題 overlay，唔好殘留 */
  $("titleScr").classList.remove("hidden");
  ["hud","endScr","pauseScr","questScr","loadoutScr","shopScr","bossbar",
   "objective","seedLabel","minimap","fullMapScr","acceptedQuest","interactPrompt",
   "tInteract","camHint","lockmark"].forEach(function(id){
    $(id).classList.add("hidden")});
  $("objective").textContent="";$("seedLabel").textContent="";
  var map=$("minimap"),mctx=map.getContext&&map.getContext("2d");
  if(mctx)mctx.clearRect(0,0,map.width,map.height);
  $("waveLabel").textContent="探索中";
  $("remainLabel").textContent="殘敵";$("killLabel").textContent="擊破";
  $("remainNum").textContent="0";$("killNum").textContent="0";
  $("timerNum").textContent="00:00";
  var err=$("errbox");err.style.display="none";err.textContent="";
  updateTestModeUI();updateAcceptedQuestUI();resetHudDisp();updateHUD(true);
}
export function resetGame(){
  clearQuestScene(true);
  P.x=LEVEL.spawn.x;P.y=0;P.z=LEVEL.spawn.z;P.vx=P.vy=P.vz=0;P.ry=Math.PI;P.tanks=2;applyEquipment(true);
  P.charging=false;P.chargeT=0;P.saberStage=0;P.saberCd=0;P.saberT=0;P.saberBuffer=false;P.dashCd=0;P.iframes=0;P.dead=false;P.hurtT=0;
  G.time=0;G.kills=0;G.jaCount=0;G.shake=0;G.hitstop=0;G.lastAttackAt=-9;G.bossSpawned=false;
  G.camYaw=0;G.camPitch=.3;
  hero.grp.visible=true;hero.grp.rotation.set(0,P.ry,0);
  hero.grp.position.set(P.x,0,P.z);
  $("bossbar").classList.add("hidden");
  updateHUD(true);
}
/* startQuest(questId)：真正開始任務，只應由大廳傳送點出發時叫
   （櫃台只接任務，唔直接出擊）。未解鎖任務入唔到。 */
export function startQuest(questId,seed){
  if(typeof questId==="string"&&QUEST_BY_ID[questId]){
    if(!questUnlocked(QUEST_BY_ID[questId],SAVE.questClears))return false;
    G.questId=questId;
  }
  audioInit();setLobbyVisible(false);G.area="quest";G.uiOpen=null;
  G.acceptedQuestId=null;G.teleporting=false;updateAcceptedQuestUI();
  setThemeTint(currentQuest().map.theme);
  G.drops=[];G.creditsAwarded=false;SAVE.quests++;persistSave();
  /* 模組區塊地圖：種子決定中段組合（唔傳 seed 就隨機抽一個，
     顯示喺 HUD 細字同結算，同一任務每次組合少少唔同） */
  G.seed=(typeof seed==="number"?seed:Math.floor(Math.random()*900000)+100000)>>>0;
  buildLevel(currentQuest(),G.seed);
  resetGame();
  G.mode="playing";document.body.classList.add("playing");document.body.classList.remove("lobby");
  $("remainLabel").textContent="殘敵";$("killLabel").textContent="擊破";
  G.dragMode=false;showCamHint(false);
  $("interactPrompt").classList.add("hidden");$("tInteract").classList.add("hidden");
  /* Boss 血條名/弱點提示跟任務定義，唔寫死第一隻 */
  $("bossName").textContent=currentQuest().boss.barName||currentQuest().boss.name;
  $("bossWeak").textContent=currentQuest().boss.barWeak||"";
  ["titleScr","endScr","pauseScr","questScr","loadoutScr","shopScr"].forEach(function(id){
    $(id).classList.add("hidden")});
  $("hud").classList.remove("hidden");
  $("hint").innerHTML="<div><b>WASD</b> 移動 ・ <b>拖動滑鼠 / Q·E / ←→↑↓</b> 轉鏡頭・準星瞄準（準星變黃=打中敵人）<br>"+
    "<b>左鍵</b> 普攻（手炮長按蓄力 / 光劍三段）・ <b>Tab/Z/滾輪</b> 切換武器 palette<br>"+
    "<b>1/2/3</b> 技能（右鍵/F = 技能 1）・ <b>6-0</b> 道具快捷格 ・ <b>Shift</b> Dash ・ <b>Space</b> 跳 ・ <b>R</b> 備用能源罐<br>"+
    "<b>M</b> 全地圖 ・ <b>F9 / `</b> 測試模式（無敵・WE ∞）・ <b>F10</b> 慢動作 x0.3<br>🎮 <b>DualShock</b> 左搖桿移動・右搖桿瞄準・<b>R2</b> 攻擊/蓄力・<b>△</b> 跳・<b>○</b> Dash・<b>✕/L1/R1</b> 技能 1/2/3・<b>按住 L2</b> 自動瞄準・方向<b>上下</b>切武器・<b>左右</b>選道具格・<b>□</b> 用道具・<b>✕/L3</b> 互動（有提示時）・<b>R3</b> 地圖・<b>Options</b> 暫停・<b>Share</b> 調較</div>";
  beginLevel();
  lockPointer();
  return true;
}
export var startGame=startQuest;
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
/* 全地圖（M）：任務中開圖即暫停（mode=paused，敵人/計時/特效停），
   再按 M/Esc 或關閉掣先繼續。大廳/標題冇任務地圖，唔開。 */
/* 暫停/全地圖：鎖定圈/菱形/準星 hot/蓄力球收起，唔好漏喺選單外。
   純視覺同步，唔取消蓄力；resume 後 updateLock/updatePlayer
   下一幀會按實際狀態顯示返。 */
function hideAimIndicators(){
  lockRing.visible=false;$("lockmark").classList.add("hidden");
  var cross=$("cross");if(cross)cross.classList.remove("hot");
  hero.refs.chargeOrb.visible=false;hero.refs.chargeHalo.visible=false;
}
export function openFullMap(){
  if(G.mode!=="playing"||!LEVEL.active)return false;
  G.mapOpen=true;G.mode="paused";document.body.classList.remove("playing");hideAimIndicators();
  showCamHint(false);
  $("fullMapScr").classList.remove("hidden");
  drawFullMap();
  if(document.pointerLockElement)document.exitPointerLock();
  return true;
}
export function closeFullMap(){
  if(!G.mapOpen)return false;
  G.mapOpen=false;$("fullMapScr").classList.add("hidden");
  if(G.mode==="paused"&&LEVEL.active){
    G.mode="playing";document.body.classList.add("playing");
    if(G.dragMode)showCamHint(true);
    lockPointer();
  }
  return true;
}
export function toggleFullMap(){
  if(G.mapOpen)return closeFullMap();
  if(G.mode==="lobby"){showBanner("地圖","任務中先有地圖・接任務去傳送點出發",false,1600);return false}
  return openFullMap();
}
export function pauseGame(){
  if(G.mapOpen||G.mode!=="playing")return;G.mode="paused";document.body.classList.remove("playing");hideAimIndicators();$("pauseScr").classList.remove("hidden");
  showCamHint(false);
  if(document.pointerLockElement)document.exitPointerLock();
}
export function resumeGame(){
  if(G.mode!=="paused")return;audioInit();G.mode="playing";document.body.classList.add("playing");document.body.classList.remove("lobby");
  $("remainLabel").textContent="殘敵";$("killLabel").textContent="擊破";$("pauseScr").classList.add("hidden");
  if(G.dragMode)showCamHint(true);
  lockPointer();
}
export function endGame(victory){
  /* 結算畫面背後唔好留關卡殘留（爆桶/掉落寶石/衝擊波/敵人…）；
     G.drops 同統計數字保留俾結算顯示。種子/組合清場前先記低。 */
  var seedText="地圖種子 SEED "+G.seed;
  clearQuestScene();
  G.mode="over";G.victory=victory;document.body.classList.remove("playing");showCamHint(false);
  if(document.pointerLockElement)document.exitPointerLock();
  $("endKicker").textContent=victory?"MISSION COMPLETE":"MISSION FAILED";
  $("endTitle").innerHTML=victory?'討伐<span class="y">成功！</span>':'獵人<span class="y">倒下…</span>';
  var quest=currentQuest(),rk=quest.rank;
  $("endSub").textContent=victory?quest.boss.clearSub:"裝甲損毀嚴重，緊急傳送回總部。已取得嘅掉落物保留，返大廳整理再挑戰！";
  $("stTime").textContent=fmtTime(G.time);
  var seedEl=$("endSeed");
  if(seedEl)seedEl.textContent=seedText;
  $("stKills").textContent=G.kills;
  $("stJA").textContent=G.jaCount;
  var rank=!victory?"—":G.time<rk.sTime&&P.hp>P.maxHp*rk.sHpRatio?"S":G.time<rk.aTime?"A":G.time<rk.bTime?"B":"C";
  $("stRank").textContent=rank;
  $("rankFormula").textContent=victory
    ?"評級計法：S = "+fmtTime(rk.sTime).replace(/^0/,"")+" 內 + HP 剩 "+Math.round(rk.sHpRatio*100)+
      "% 以上 ・ A = "+fmtTime(rk.aTime).replace(/^0/,"")+" 內 ・ B = "+fmtTime(rk.bTime).replace(/^0/,"")+" 內 ・ 其餘 C"
    :"任務失敗冇評級；已取得嘅掉落物會保留。";
  if(victory){
    SAVE.clears++;
    SAVE.questClears[quest.id]=(SAVE.questClears[quest.id]||0)+1;
    persistSave();
  }
  /* 信用點結算：擊殺 + Boss + 評級（失敗只有擊殺半額）。
     creditsAwarded 防止 endGame 重入重複發錢。 */
  var award=G.creditsAwarded?G.lastAward
    :awardQuestCredits({kills:G.kills,victory:victory,rank:rank});
  G.creditsAwarded=true;G.lastAward=award;
  $("stCredits").textContent="+"+award.total;
  $("creditsBreakdown").textContent="💰 信用點 +"+award.total+
    "（擊殺 "+award.nonBossKills+" 隻 +"+award.killCredits+
    (award.bossCredits?" ・ Boss +"+award.bossCredits:"")+
    (award.rankCredits?" ・ 評級 "+rank+" +"+award.rankCredits:"")+
    (victory?"":" ・ 失敗擊殺半額")+
    "）・ 餘額 "+award.credits+"，去商店街補品商店補給";
  var agg={};G.drops.forEach(function(d){
    if(!agg[d.name])agg[d.name]={d:d,n:0};agg[d.name].n++});
  $("dropList").innerHTML=G.drops.length
    ?Object.keys(agg).map(function(k){var a=agg[k],d=a.d;
        return "<div class='drop-row'><span>"+d.icon+" <b>"+d.name+"</b>"+
          (a.n>1?" x"+a.n:"")+"</span><small>"+d.desc+"</small></div>"}).join("")
    :"<div class='drop-row'><span>冇掉落物</span><small>小怪有機會掉裝甲部件</small></div>";
  $("endScr").classList.remove("hidden");
  $("bossbar").classList.add("hidden");
}

export function pruneEnemies(){enemies=enemies.filter(function(e){return e.alive})}
