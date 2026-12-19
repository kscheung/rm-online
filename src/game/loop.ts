// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { ARENA, arenaGroup, obstacles, spawnBarrels } from './arena';
import { SFX } from './audio';
import { updateEnemy } from './enemies';
import { arcs, beams, bolts, dmgNums, ghosts, lockRing, parts, projectiles, showBanner, spawnDmgNum, telegraph, updateArcs, updateBeams, updateBolts, updateDmgNums, updateGhosts, updateParticles, wavesFx } from './fx';
import { barrels } from './arena';
import { pickups } from './lobby';
import { frameHUD, hudDisp, updateHUD } from './hud';
import { glbInfo, isGlbActive } from './glbHunter';
import { resetInputState, updateKeyboardCamera } from './input';
import { FACILITIES, LOBBY_BOUNDS, LOBBY_WALL_BOXES, STATIONS, acceptQuest, bindLobbyUI, cancelAcceptedQuest, departFromTeleporter, lobbyColliders, lobbyFadeables, lobbyGroup, openLoadout, openQuestPanel, renderLoadout, tryInteract, updateInteract, teleportFxState, updateLobbyFx, updatePickups } from './lobby';
import { animateHero, updateLock, updatePlayer } from './player';
import { updateProjectiles, updateShockwaves } from './projectiles';
import { camera, renderer, scene, skyGroup, sun } from './scene';
import { LEVEL, SECTION_DEFS, drawLevelMap, levelInfo, levelSequenceForSeed, mapStats, planLevel, setLevelShowAll, updateLevel } from './level';
import { G, P, TEST_SLOW_SCALE, acceptedQuest, applyEquipment, currentQuest, endGame, enemies, enterLobby, hero, pruneEnemies, resetToTitle, setAcceptedQuest, setSlowMotion, setTestMode, spawnEnemy, startQuest, testTimeScale, toggleSlowMotion, toggleTestMode } from './state';
import { EQUIPMENT_CATALOG } from './equipment';
import { SKILL_CATALOG } from './skills';
import { QUESTS } from './quests';
import { SAVE, consumeItem, currentPalette, currentWeaponItem, equipInstance, grantItem, setPaletteSkill, setPaletteWeapon, setSubpalette, skillUnlocked, switchPalette, unequipSlot } from './save';
import { ANIM, trySkill, trySwitchPalette, useSubpalette } from './player';
import { damageEnemy, damagePlayer } from './damage';
import { $, REDUCED, clamp, lerp, rand } from './util';

/* ================= CAMERA / WAVE FLOW / LOOP ================= */
/* 鏡頭碰撞：由玩家頭部向理想鏡頭位置射 ray，撞到場景就拉近到障礙物前，
   避免行到邊沿時鏡頭穿入牆/物件遮住角色。碰撞體用解析幾何（牆 AABB、
   柱/箱/桶圓柱、大廳結構），唔 raycast 成個 scene（描邊 mesh 太多）。 */
var CAM_MARGIN=.3; /* 鏡頭同障礙物表面保持嘅距離 */
var CAM_MIN_DIST=.55; /* 最貼都唔好入角色身體 */
function rayAABB(ox,oy,oz,dx,dy,dz,b){
  /* anchor 已喺碰撞體入面（例如大廳企入櫃台範圍）就忽略呢個體，
     唔好用出口距離將鏡頭扯到貼身 */
  if(ox>b[0]&&ox<b[3]&&oy>b[1]&&oy<b[4]&&oz>b[2]&&oz<b[5])return -1;
  var tmin=0,tmax=1e9;
  var o=[ox,oy,oz],d=[dx,dy,dz],lo=[b[0],b[1],b[2]],hi=[b[3],b[4],b[5]];
  for(var i=0;i<3;i++){
    if(Math.abs(d[i])<1e-9){if(o[i]<lo[i]||o[i]>hi[i])return -1}
    else{
      var t1=(lo[i]-o[i])/d[i],t2=(hi[i]-o[i])/d[i];
      if(t1>t2){var tmp=t1;t1=t2;t2=tmp}
      if(t1>tmin)tmin=t1;if(t2<tmax)tmax=t2;
      if(tmin>tmax)return -1;
    }
  }
  return tmin;
}
function rayCyl(ox,oy,oz,dx,dy,dz,cx,cz,r,h){
  var fx=ox-cx,fz=oz-cz;
  var a=dx*dx+dz*dz;if(a<1e-9)return -1;
  var b=2*(fx*dx+fz*dz),c=fx*fx+fz*fz-r*r;
  if(c<0&&oy<h)return -1; /* anchor 喺圓柱入面，忽略 */
  var disc=b*b-4*a*c;if(disc<0)return -1;
  var t=(-b-Math.sqrt(disc))/(2*a);
  if(t<0)return -1;
  var y=oy+dy*t;
  if(y<-.2||y>h)return -1;
  return t;
}
/* 回傳 anchor 沿方向去到外圍牆/邊界嘅距離（未扣 margin），冇撞回傳 Infinity。
   混合式遮擋處理：牆邊保留拉近+抬高（用戶試玩話可以）；
   中間障礙物（柱/箱/爆桶/大廳室內物件）唔郁鏡頭，改淡出半透明，
   避免鏡頭繞住柱箱嗰陣彈來彈去。 */
export function camWallDist(ox,oy,oz,dx,dy,dz){
  var best=Infinity,m=CAM_MARGIN;
  /* arena 四面牆（牆身中心 ±(ARENA+1)，厚 1.2，高 7.55 連頂飾） */
  var walls;
  if(LEVEL.active){
    /* 區塊關卡周邊牆：跟 footprint 形狀嘅逐段牆盒（閘/障礙行淡出） */
    walls=LEVEL.wallBoxes.map(function(b){
      return [b[0]-m,b[1]-m,b[2]-m,b[3]+m,b[4]+m,b[5]+m];
    });
  }else{
    var W=ARENA+1,L=ARENA+3;
    walls=[
      [-L,-m,-W-.6-m, L,7.55+m,-W+.6+m],[ -L,-m,W-.6-m, L,7.55+m,W+.6+m],
      [-W-.6-m,-m,-L, -W+.6+m,7.55+m,L],[W-.6-m,-m,-L, W+.6+m,7.55+m,L]];
  }
  for(var i=0;i<walls.length;i++){
    var t=rayAABB(ox,oy,oz,dx,dy,dz,walls[i]);
    if(t>=0&&t<best)best=t;
  }
  if(G.area==="lobby"){
    /* 大廳四面高牆係邊界，照舊拉近+抬高；櫃台/店面/上層走廊/
       橫幅等室內物件行淡出（見下） */
    for(var wi=0;wi<LOBBY_WALL_BOXES.length;wi++){
      var wb=LOBBY_WALL_BOXES[wi];
      var tw=rayAABB(ox,oy,oz,dx,dy,dz,
        [wb[0]-m,wb[1]-m,wb[2]-m,wb[3]+m,wb[4]+m,wb[5]+m]);
      if(tw>=0&&tw<best)best=tw;
    }
  }
  return best;
}
/* 舊名保留俾測試 hooks，語意而家係「會郁鏡頭嘅邊界距離」 */
export function camObstacleDist(ox,oy,oz,dx,dy,dz){return camWallDist(ox,oy,oz,dx,dy,dz)}

/* ===== 中間障礙物淡出 =====
   每件淡出物件：grp + 碰撞形狀（cyl 圓柱 / boxes AABB 陣列）。
   視線（玩家頭部→鏡頭）穿過就平滑淡到 opacity ~0.25，唔擋就回復。
   入淡出用放大 pad、退淡出用細 pad 做 hysteresis，邊界位唔閃；
   opacity 本身再平滑過渡。material 逐件 clone，唔影響共用 material。 */
var FADE_OPACITY=.25,FADE_RATE=7; /* 每秒淡入淡出速度（amt 0..1） */
function fadeEntries(){
  var list=[];
  for(var j=0;j<obstacles.length;j++){
    var o=obstacles[j];
    if(o.grp)list.push({grp:o.grp,kind:o.kind,cyl:{x:o.x,z:o.z,r:o.r,h:o.h}});
  }
  for(var k=0;k<barrels.length;k++){
    var br=barrels[k];if(!br.alive)continue;
    list.push({grp:br.grp,kind:"barrel",cyl:{x:br.x,z:br.z,r:br.r,h:2.25}});
  }
  if(G.area==="lobby"){
    for(var q=0;q<lobbyFadeables.length;q++)list.push(lobbyFadeables[q]);
  }
  return list;
}
function fadeHitDist(e,ox,oy,oz,dx,dy,dz,pad){
  var best=Infinity;
  if(e.cyl){
    var t=rayCyl(ox,oy,oz,dx,dy,dz,e.cyl.x,e.cyl.z,e.cyl.r+pad,e.cyl.h+pad);
    if(t>=0)best=t;
  }
  if(e.boxes){
    for(var i=0;i<e.boxes.length;i++){
      var b=e.boxes[i];
      var t2=rayAABB(ox,oy,oz,dx,dy,dz,
        [b[0]-pad,b[1]-pad,b[2]-pad,b[3]+pad,b[4]+pad,b[5]+pad]);
      if(t2>=0&&t2<best)best=t2;
    }
  }
  return best;
}
function applyFade(grp,amt){
  /* amt 0=不透明 1=淡出到 FADE_OPACITY。
     描邊係黑色 inverted hull（BackSide，放大 1.055）：如果同主體同
     opacity 又喺 transparent pass 後畫，成個剪影會俾黑色 hull 蓋住，
     淡出開始/回復尾段（opacity 近 1）成件變黑。修法：描邊畫先
     （renderOrder -1，主體顏色冚返上去）兼淡得快啲（(1-amt)^2，
     全淡出時描邊消失），主體先係慢慢變透明嗰個。 */
  grp.traverse(function(n){
    if(!n.isMesh||!n.material)return;
    if(!n.userData._fadeMat){
      n.material=n.material.clone();
      n.userData._fadeMat={op:n.material.opacity==null?1:n.material.opacity,
        tr:!!n.material.transparent,dw:n.material.depthWrite!==false,
        ro:n.renderOrder||0,outline:n.material.side===1}; /* 1=BackSide */
    }
    var base=n.userData._fadeMat;
    if(base.outline){
      n.material.opacity=base.op*Math.pow(1-amt,2);
      n.renderOrder=amt>0.001?-1:base.ro;
    }else{
      var f=1-amt*(1-FADE_OPACITY);
      n.material.opacity=base.op*f;
    }
    if(amt>0.001){n.material.transparent=true;n.material.depthWrite=false}
    else{n.material.transparent=base.tr;n.material.depthWrite=base.dw}
  });
}
export function updateOcclusionFade(dt){
  var ax=P.x,ay=P.y+1.95,az=P.z;
  var dx=camera.position.x-ax,dy=camera.position.y-ay,dz=camera.position.z-az;
  var len=Math.hypot(dx,dy,dz);
  var list=fadeEntries(),seen=[];
  for(var i=0;i<list.length;i++){
    var e=list[i],grp=e.grp;seen.push(grp);
    var amt=grp.userData._fadeAmt||0;
    var target=0;
    if(len>1e-6){
      /* hysteresis：未淡出用 pad .45 判定入，淡出緊用 pad .05 判定退，
         視線擦邊嗰陣唔會一陣透明一陣唔透明。
         視線唔止去頭部：腳/腰/頭三條，矮箱遮下半身都淡出；
         鏡頭本身入咗/貼住物件都淡出。 */
      var pad=amt>0.02?.05:.45;
      var heights=[.5,1.2,1.95];
      for(var hi=0;hi<heights.length&&!target;hi++){
        var hy=P.y+heights[hi];
        var hx=camera.position.x-ax,hyy=camera.position.y-hy,hz=camera.position.z-az;
        var hl=Math.hypot(hx,hyy,hz);
        if(hl>1e-6&&fadeHitDist(e,ax,hy,az,hx/hl,hyy/hl,hz/hl,pad)<hl-.25)target=1;
      }
      if(!target&&e.cyl){
        var cd=Math.hypot(camera.position.x-e.cyl.x,camera.position.z-e.cyl.z);
        if(cd<e.cyl.r+1.2&&camera.position.y<e.cyl.h+1)target=1;
      }
      if(!target&&e.boxes){
        for(var bi=0;bi<e.boxes.length;bi++){
          var bb=e.boxes[bi],cp=camera.position;
          if(cp.x>bb[0]-.6&&cp.x<bb[3]+.6&&cp.y>bb[1]-.6&&cp.y<bb[4]+.6&&
             cp.z>bb[2]-.6&&cp.z<bb[5]+.6){target=1;break}
        }
      }
    }
    if(target!==amt){
      var step=FADE_RATE*Math.max(dt,0);
      amt=target>amt?Math.min(target,amt+step):Math.max(target,amt-step);
      grp.userData._fadeAmt=amt;
      applyFade(grp,amt);
    }
  }
  /* 唔喺今次清單嘅（例如離開大廳後嘅櫃台）回復不透明，唔留透明狀態 */
  for(var q=0;q<lobbyFadeables.length;q++){
    var lg=lobbyFadeables[q].grp;
    if(seen.indexOf(lg)<0&&(lg.userData._fadeAmt||0)>0){
      lg.userData._fadeAmt=0;applyFade(lg,0);
    }
  }
}
/* 測試 hooks：而家邊啲物件淡出緊、淡到幾多 */
export function fadeState(){
  return fadeEntries().map(function(e){
    return{kind:e.kind,amt:e.grp.userData._fadeAmt||0};
  }).filter(function(x){return x.amt>0.001});
}
export function updateCamera(dt){
  if(G.freezeCam)return; /* 測試截圖用：凍結鏡頭俾 headless 俯瞰全圖 */
  if(G.mode==="title"){
    var a=performance.now()*.00016;
    hero.grp.position.set(0,0,6);hero.grp.rotation.y=Math.PI+Math.sin(a*2)*.25;
    P.x=0;P.z=6;P.ry=hero.grp.rotation.y;
    animateHero(dt,0,0);
    camera.position.set(Math.sin(a)*7.6,2.7+Math.sin(a*1.7)*.5,6+Math.cos(a)*7.6);
    camera.lookAt(0,1.65,6);
    updateOcclusionFade(dt);
    return;
  }
  var dist=camera.aspect<1?13.2:9.6,cp=Math.cos(G.camPitch),sp=Math.sin(G.camPitch);
  var tx=P.x+Math.sin(G.camYaw)*dist*cp;
  var tz=P.z+Math.cos(G.camYaw)*dist*cp;
  var ty=P.y+2.1+sp*dist;
  if(LEVEL.active){tx=clamp(tx,LEVEL.xMin-7,LEVEL.xMax+7);
    tz=clamp(tz,LEVEL.zMin-7,LEVEL.zMax+7)}
  else{tx=clamp(tx,-ARENA-7,ARENA+7);tz=clamp(tz,-ARENA-7,ARENA+7)}
  ty=Math.max(ty,.7);
  /* 貼牆時淨係拉近會近到角色填滿畫面（邊沿同牆得 ~0.9 空間），
     所以障礙太近時將鏡頭方向抬高/側滑，保住最少觀看距離。
     瞄準用 camYaw/camPitch 計，唔受鏡頭位置影響。 */
  var CAM_VIEW_MIN=3.4;
  var ax0=P.x,ay0=P.y+1.95,az0=P.z;
  var idx=tx-ax0,idy=ty-ay0,idz=tz-az0,ilen=Math.hypot(idx,idy,idz);
  if(ilen>1e-6){
    var ihit=camWallDist(ax0,ay0,az0,idx/ilen,idy/ilen,idz/ilen);
    if(ihit<CAM_VIEW_MIN){
      var baseYaw=Math.atan2(idx,idz),baseElev=Math.asin(clamp(idy/ilen,-1,1));
      var bestScore=1e9,bestDir=null,bestHit=ihit;
      for(var add=0;add<=1.15;add+=.09){
        var offs=[0,.26,-.26,.52,-.52,.79,-.79];
        for(var oi=0;oi<offs.length;oi++){
          var elev=Math.min(1.35,baseElev+add),yaw=baseYaw+offs[oi];
          var cdx=Math.sin(yaw)*Math.cos(elev),cdy=Math.sin(elev),cdz=Math.cos(yaw)*Math.cos(elev);
          var chit=camWallDist(ax0,ay0,az0,cdx,cdy,cdz);
          var score=add*1.4+Math.abs(offs[oi])*1.8+(chit<CAM_VIEW_MIN?(CAM_VIEW_MIN-chit)*4:0);
          if(score<bestScore){bestScore=score;bestDir=[cdx,cdy,cdz];bestHit=chit}
        }
      }
      if(bestDir){
        var ndist=Math.min(ilen,Math.max(CAM_VIEW_MIN,ihit));
        if(bestHit<CAM_VIEW_MIN)ndist=Math.max(CAM_MIN_DIST,bestHit);
        tx=ax0+bestDir[0]*ndist;ty=ay0+bestDir[1]*ndist;tz=az0+bestDir[2]*ndist;
      }
    }
  }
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
  /* 鏡頭碰撞：最終位置唔可以穿過障礙物。拉近即時生效（唔穿牆），
     離開障礙後靠上面 lerp 平滑回復原距離，唔彈跳。 */
  var ax=P.x,ay=P.y+1.95,az=P.z;
  var dx=camera.position.x-ax,dy=camera.position.y-ay,dz=camera.position.z-az;
  var len=Math.hypot(dx,dy,dz);
  if(len>1e-6){
    var hit=camWallDist(ax,ay,az,dx/len,dy/len,dz/len);
    if(hit<len){
      var nd=Math.max(CAM_MIN_DIST,hit);
      camera.position.set(ax+dx/len*nd,ay+dy/len*nd,az+dz/len*nd);
    }
  }
  camera.lookAt(lookX,P.y+1.95,lookZ);
  /* 中間障礙物擋視線就淡出，鏡頭位置唔為佢哋郁 */
  updateOcclusionFade(dt);
}
export var lastT=performance.now();
export function loop(now){
  requestAnimationFrame(loop);
  try{
    var rawDt=Math.min(.05,(now-lastT)/1000);lastT=now;
    /* 測試模式慢動作：成個 game 一齊慢（玩家/敵人/投射物/特效/計時），
       鏡頭跟隨同鍵盤轉鏡保持即時反應，方便睇清楚動作 */
    var dt=rawDt*testTimeScale();
    if(G.hitstop>0){G.hitstop-=dt;dt*=.12}
    if(G.mode!=="paused")G.animTime+=dt;
    G.shake=Math.max(0,G.shake-dt*1.7);
    if(G.mode==="playing"){
      G.time+=dt;
      updateKeyboardCamera(rawDt);
      updatePlayer(dt);
      enemies.forEach(function(e){if(e.alive)updateEnemy(e,dt)});
      pruneEnemies();
      updateProjectiles(dt);
      updateShockwaves(dt);
      updateLevel(dt);
      updateLock();
      frameHUD(dt);
    }else if(G.mode==="lobby"){
      if(!G.uiOpen){updateKeyboardCamera(rawDt);updatePlayer(dt)}
      updateLobbyFx(dt);
      updateInteract();
      frameHUD(dt);
    }else if(G.mode==="ending"){
      G.time+=dt;
      if(isGlbActive())animateHero(dt,0,0); /* GLB：death clip 倒地，唔再轉成個 grp */
      else if(P.dead){hero.grp.rotation.x=lerp(hero.grp.rotation.x,-Math.PI/2.3,dt*3);
        hero.grp.position.y=lerp(hero.grp.position.y,.35,dt*3)}
      updateProjectiles(dt);updateShockwaves(dt);
      G.endTimer-=dt;
      if(G.endTimer<=0)endGame(G.victory);
    }
    updatePickups(dt);
    updateParticles(dt);updateGhosts(dt);updateArcs(dt);updateBolts(dt);updateBeams(dt);
    updateDmgNums(dt);
    updateCamera(rawDt);
    /* 長地圖：太陽陰影範圍同天空球跟玩家，唔好行出影/天空外 */
    sun.position.set(P.x+28,42,P.z+18);sun.target.position.set(P.x,0,P.z);
    skyGroup.position.set(P.x,0,P.z);
    renderer.render(scene,camera);
  }catch(err){
    var b=$("errbox");b.style.display="block";b.textContent="Error: "+(err&&err.message||err);
    if(window.console)console.error(err);
  }
}

/* 遮擋淡出即時回復不透明（bfcache 還原重置用） */
function resetOcclusionFade(){
  fadeEntries().concat(lobbyFadeables).forEach(function(e){
    if((e.grp.userData._fadeAmt||0)>0){e.grp.userData._fadeAmt=0;applyFade(e.grp,0)}
  });
}
export function initGame(){
  bindLobbyUI();
  resetToTitle(); /* 初載同還原共用同一套乾淨初始狀態 */
  camera.position.set(6,3,13);
  /* bfcache / 預覽面板還原舊頁：JS 唔重跑，任務狀態會原封不動
     返嚟（任務中途「重新載入」仲見到上次狀態就係呢條路）。
     persisted=true 即係還原，嗰刻全清返標題；存檔保留。 */
  addEventListener("pageshow",function(e){
    if(!e.persisted)return;
    resetInputState();resetOcclusionFade();resetToTitle();
    camera.position.set(6,3,13);lastT=performance.now();
  });
  requestAnimationFrame(loop);
}

/* headless 驗證用 hooks：俾自動測試驅動完整循環，唔影響玩法 */
window.__RM_TEST__={G:G,P:P,SAVE:SAVE,QUESTS:QUESTS,EQUIPMENT_CATALOG:EQUIPMENT_CATALOG,
  SKILL_CATALOG:SKILL_CATALOG,currentPalette:currentPalette,
  currentWeaponItem:currentWeaponItem,switchPalette:switchPalette,
  trySwitchPalette:trySwitchPalette,trySkill:trySkill,useSubpalette:useSubpalette,
  setPaletteWeapon:setPaletteWeapon,setPaletteSkill:setPaletteSkill,
  setSubpalette:setSubpalette,skillUnlocked:skillUnlocked,
  enterLobby:enterLobby,startQuest:startQuest,resetToTitle:resetToTitle,currentQuest:currentQuest,
  acceptedQuest:acceptedQuest,setAcceptedQuest:setAcceptedQuest,
  acceptQuest:acceptQuest,cancelAcceptedQuest:cancelAcceptedQuest,
  departFromTeleporter:departFromTeleporter,tryInteract:tryInteract,
  openQuestPanel:openQuestPanel,updateInteract:updateInteract,
  setTestMode:setTestMode,toggleTestMode:toggleTestMode,
  setSlowMotion:setSlowMotion,toggleSlowMotion:toggleSlowMotion,
  testTimeScale:testTimeScale,TEST_SLOW_SCALE:TEST_SLOW_SCALE,
  applyEquipment:applyEquipment,damageEnemy:damageEnemy,damagePlayer:damagePlayer,
  grantItem:grantItem,consumeItem:consumeItem,equipInstance:equipInstance,
  unequipSlot:unequipSlot,openLoadout:openLoadout,renderLoadout:renderLoadout,
  scene:scene,hero:hero,camera:camera,updateCamera:updateCamera,ANIM:ANIM,glbInfo:glbInfo,
  camObstacleDist:camObstacleDist,camWallDist:camWallDist,
  fadeState:fadeState,updateOcclusionFade:updateOcclusionFade,
  lobby:{group:lobbyGroup,colliders:lobbyColliders,fadeables:lobbyFadeables,
    stations:STATIONS,facilities:FACILITIES,teleportFxState:teleportFxState,updateLobbyFx:updateLobbyFx,bounds:LOBBY_BOUNDS,wallBoxes:LOBBY_WALL_BOXES,arenaGroup:arenaGroup},animateHero:animateHero,updatePlayer:updatePlayer,renderer:renderer,loop:loop,
  fx:{projectiles:projectiles,wavesFx:wavesFx,arcs:arcs,bolts:bolts,beams:beams,
    ghosts:ghosts,parts:parts,dmgNums:dmgNums,telegraph:telegraph,lockRing:lockRing},
  barrels:function(){return barrels},pickups:function(){return pickups},
  enemies:function(){return enemies},
  hud:{frameHUD:frameHUD,disp:hudDisp,drawLevelMap:drawLevelMap,mapStats:mapStats},
  level:{LEVEL:LEVEL,info:levelInfo,defs:SECTION_DEFS,
    sequenceForSeed:levelSequenceForSeed,planForSeed:planLevel,setShowAll:setLevelShowAll,
    update:updateLevel}};
