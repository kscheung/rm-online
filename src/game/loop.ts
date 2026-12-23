// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { ARENA, arenaFadeables, arenaGroup, obstacles, spawnBarrels } from './arena';
import { SFX } from './audio';
import { updateEnemy } from './enemies';
import { arcs, beams, bolts, dmgNums, ghosts, lockRing, parts, projectiles, showBanner, spawnDmgNum, telegraph, updateArcs, updateBeams, updateBolts, updateDmgNums, updateGhosts, updateParticles, wavesFx } from './fx';
import { barrels } from './arena';
import { pickups } from './lobby';
import { frameHUD, hudDisp, updateHUD } from './hud';
import { glbInfo, isGlbActive } from './glbHunter';
import { gamepadInfo, resetInputState, updateGamepad, updateKeyboardCamera } from './input';
import { FACILITIES, LOBBY_BOUNDS, LOBBY_WALL_BOXES, STATIONS, acceptQuest, bindLobbyUI, cancelAcceptedQuest, departFromTeleporter, lobbyColliders, lobbyFadeables, lobbyGroup, closePanels, openLoadout, openForge, openQuestPanel, openShop, renderForge, renderLoadout, renderShop, tryInteract, updateInteract, teleportFxState, updateLobbyFx, updatePickups } from './lobby';
import { aimPoint, animateHero, autoAimInfo, crosshairInfo, crosshairTarget, facingTarget, fireBuster, switchAutoAimTarget, updateAutoAim, updateLock, updatePlayer } from './player';
import { updateProjectiles, updateShockwaves } from './projectiles';
import { camera, renderer, scene, skyGroup, sun } from './scene';
import { GRAPH_EDGES, GRAPH_NODES, LEVEL, SECTION_DEFS, drawFullMap, drawLevelMap, enemyPointReachable, enemySpawnValidation, fullMapStats, levelInfo, levelSequenceForSeed, mapStats, planLevel, setLevelShowAll, tryUseHealDevice, updateLevel, validatePlan } from './level';
import { G, P, TEST_SLOW_SCALE, acceptedQuest, applyEquipment, closeFullMap, toggleFullMap, currentQuest, endGame, enemies, enterLobby, hero, pruneEnemies, resetToTitle, setAcceptedQuest, setSlowMotion, setTestMode, spawnEnemy, startQuest, testTimeScale, toggleSlowMotion, toggleTestMode } from './state';
import { EQUIPMENT_CATALOG } from './equipment';
import { SKILL_CATALOG } from './skills';
import { QUESTS } from './quests';
import { SAVE, awardQuestCredits, buyConsumable, consumeItem, currentPalette, currentWeaponAttack, currentWeaponItem, derivedStats, enhanceEquipment, enhanceList, equipInstance, grantItem, setPaletteSkill, setPaletteWeapon, sellConsumable, sellEquipment, setSubpalette, skillUnlocked, switchPalette, unequipSlot } from './save';
import { ANIM, SABER_DUR, normalAttackDown, tryDash, tryJump, trySaber, trySkill, trySwitchPalette, useSubpalette } from './player';
import { damageEnemy, damagePlayer } from './damage';
import { $, REDUCED, clamp, lerp, rand } from './util';
import { TUNE, toggleTunePanel } from './tune';

/* ================= CAMERA / WAVE FLOW / LOOP ================= */
/* 鏡頭遮擋：鏡頭距離/角度只跟玩家操作，永遠唔因牆或障礙拉近、
   抬高、側滑（用戶試玩定案）。擋住視線嘅牆（大廳四牆、關卡分段
   外牆、閘門框、arena 牆）同室內物件一律變透明，連描邊/窗/招牌/
   燈帶等附屬同組一齊淡。判定用解析幾何（AABB/圓柱），唔 raycast
   成個 scene（描邊 mesh 太多）。 */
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
/* 回傳 anchor 沿方向去到外圍牆嘅距離（測試量度用，鏡頭唔再用佢郁位）。 */
export function camWallDist(ox,oy,oz,dx,dy,dz){
  var best=Infinity,m=CAM_MARGIN;
  /* arena 四面牆（牆身中心 ±(ARENA+1)，厚 1.2，高 7.55 連頂飾） */
  var walls;
  if(LEVEL.active){
    /* 區塊關卡周邊牆：跟 footprint 形狀嘅逐段牆盒 */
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
    /* 大廳四面高牆 */
    for(var wi=0;wi<LOBBY_WALL_BOXES.length;wi++){
      var wb=LOBBY_WALL_BOXES[wi];
      var tw=rayAABB(ox,oy,oz,dx,dy,dz,
        [wb[0]-m,wb[1]-m,wb[2]-m,wb[3]+m,wb[4]+m,wb[5]+m]);
      if(tw>=0&&tw<best)best=tw;
    }
  }
  return best;
}
/* 舊名保留俾測試 hooks */
export function camObstacleDist(ox,oy,oz,dx,dy,dz){return camWallDist(ox,oy,oz,dx,dy,dz)}

/* ===== 遮擋淡出（牆 + 物件） =====
   每件淡出物件：grp + 碰撞形狀（cyl 圓柱 / boxes AABB 陣列）。
   視線（玩家→鏡頭）穿過就平滑淡出（物件 ~0.25、牆 ~0.16），
   唔擋就回復；鏡頭位置唔為任何遮擋郁。
   入淡出用放大 pad、退淡出用細 pad 做 hysteresis，邊界位唔閃；
   opacity 本身再平滑過渡。material 逐件 clone，唔影響共用 material。 */
var FADE_OPACITY=.25,FADE_RATE=7; /* 每秒淡入淡出速度（amt 0..1） */
function fadeEntries(){
  var raw=[];
  /* 大廳時 obstacles 係收起嘅 arena 障礙，唔好俾大廳鏡頭淡咗佢哋 */
  if(G.area!=="lobby"){
    for(var j=0;j<obstacles.length;j++){
      var o=obstacles[j];
      if(o.grp)raw.push({grp:o.grp,kind:o.kind,cyl:{x:o.x,z:o.z,r:o.r,h:o.h}});
    }
    for(var k=0;k<barrels.length;k++){
      var br=barrels[k];if(!br.alive)continue;
      raw.push({grp:br.grp,kind:"barrel",cyl:{x:br.x,z:br.z,r:br.r,h:2.25}});
    }
  }
  if(G.area==="lobby"){
    for(var q=0;q<lobbyFadeables.length;q++)raw.push(lobbyFadeables[q]);
  }else if(LEVEL.active){
    for(var w=0;w<LEVEL.wallFadeables.length;w++)raw.push(LEVEL.wallFadeables[w]);
  }else if(arenaGroup.visible){
    for(var a=0;a<arenaFadeables.length;a++)raw.push(arenaFadeables[a]);
  }
  /* 合併同一 grp 嘅多個檢測形狀（長掩體逐段圓柱、閘門柱等）：
     以前逐項獨立判定又共用 _fadeAmt，後一項冇擋就會將前一項
     嘅淡出推返轉頭，成件牆淡唔到。合併後任一形狀擋住就淡。
     子 grp（閘門柱）俾父 grp（成個閘門框）包住嗰陣剔走子項，
     免父子兩邊 applyFade 互相覆寫 opacity。 */
  var list=[];
  raw.forEach(function(e){
    var m=null;
    for(var i=0;i<list.length;i++)if(list[i].grp===e.grp){m=list[i];break}
    if(!m){m={grp:e.grp,kind:e.kind,opacity:e.opacity,cyls:[],boxes:[]};list.push(m)}
    if(e.opacity!=null&&(m.opacity==null||e.opacity<m.opacity))m.opacity=e.opacity;
    if(e.cyl)m.cyls.push(e.cyl);
    if(e.boxes)for(var b=0;b<e.boxes.length;b++)m.boxes.push(e.boxes[b]);
  });
  return list.filter(function(e){
    for(var p=e.grp.parent;p;p=p.parent)
      for(var i=0;i<list.length;i++)if(list[i].grp===p)return false;
    return true;
  });
}
/* 視線段（角色取樣點→鏡頭，長 hl）係咪俾呢件嘢截住。
   舊版用 rayAABB/rayCyl：取樣點喺檢測盒/圓柱入面就回 -1 成件
   忽略——玩家企喺閘口（閘門盒包住成個通道）或者貼住大柱，
   遮擋物明明喺角色同鏡頭之間都唔淡（seed 304501 圖1）。
   改用段交集 [tIn,tOut]：外面入就睇入口；取樣點喺入面就睇
   出口——遮擋物向鏡頭方向伸出 >0.9 先算擋（貼牆企、牆喺
   背後嗰陣出口好短，唔會誤淡返轉頭嗰面牆）。 */
function fadeSegHit(e,ox,oy,oz,dx,dy,dz,pad,hl){
  for(var ci=0;ci<e.cyls.length;ci++){
    var c=e.cyls[ci],r=c.r+pad;
    var fx=ox-c.x,fz=oz-c.z;
    var a=dx*dx+dz*dz;if(a<1e-9)continue;
    var b=2*(fx*dx+fz*dz),cc=fx*fx+fz*fz-r*r;
    var disc=b*b-4*a*cc;if(disc<0)continue;
    var sq=Math.sqrt(disc),t1=(-b-sq)/(2*a),t2=(-b+sq)/(2*a);
    if(t2<=0)continue;
    var y1=oy+dy*Math.max(t1,0),y2=oy+dy*Math.min(t2,hl);
    if(Math.max(y1,y2)<-.2||Math.min(y1,y2)>c.h+pad)continue;
    if((t1>.02&&t1<hl+.4)||(t1<=.02&&t2>.9))return true;
  }
  for(var i=0;i<e.boxes.length;i++){
    var bx=e.boxes[i];
    var lo=[bx[0]-pad,bx[1]-pad,bx[2]-pad],hi=[bx[3]+pad,bx[4]+pad,bx[5]+pad];
    var o=[ox,oy,oz],d=[dx,dy,dz],tmin=-1e9,tmax=1e9,ok=true;
    for(var ax=0;ax<3;ax++){
      if(Math.abs(d[ax])<1e-9){if(o[ax]<lo[ax]||o[ax]>hi[ax]){ok=false;break}}
      else{
        var ta=(lo[ax]-o[ax])/d[ax],tb=(hi[ax]-o[ax])/d[ax];
        if(ta>tb){var tmp=ta;ta=tb;tb=tmp}
        if(ta>tmin)tmin=ta;if(tb<tmax)tmax=tb;
        if(tmin>tmax){ok=false;break}
      }
    }
    if(!ok||tmax<=0)continue;
    if((tmin>.02&&tmin<hl+.4)||(tmin<=.02&&tmax>.9))return true;
  }
  return false;
}
/* 兩盒係咪貼住（同牆相鄰段）：一軸間距 <=.2、另一軸重疊 >.5
   （大廳北/南牆盒厚得 .8，重疊門檻 >1 嗰陣段與段永遠唔算
   相鄰，冇半淡漸變；東/西牆盒厚 1.1 先過到） */
function boxesAdjacent(a,b){
  var gx=Math.max(b[0]-a[3],a[0]-b[3]),gz=Math.max(b[2]-a[5],a[2]-b[5]);
  var ox=Math.min(a[3],b[3])-Math.max(a[0],b[0]);
  var oz=Math.min(a[5],b[5])-Math.max(a[2],b[2]);
  return (gx<=.2&&oz>.5&&gz<.2)||(gz<=.2&&ox>.5&&gx<.2);
}
function applyFade(grp,amt,fadeOpacity){
  /* amt 0=不透明 1=淡出到 FADE_OPACITY。
     描邊係黑色 inverted hull（BackSide，放大 1.055）：如果同主體同
     opacity 又喺 transparent pass 後畫，成個剪影會俾黑色 hull 蓋住，
     淡出開始/回復尾段（opacity 近 1）成件變黑。修法：描邊畫先
     （renderOrder -1，主體顏色冚返上去）兼淡得快啲（(1-amt)^2，
     全淡出時描邊消失），主體先係慢慢變透明嗰個。 */
  grp.traverse(function(n){
    if(!n.isMesh||!n.material||n.userData._noFade)return;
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
      var f=1-amt*(1-(fadeOpacity==null?FADE_OPACITY:fadeOpacity));
      n.material.opacity=base.op*f;
    }
    if(amt>0.001){n.material.transparent=true;n.material.depthWrite=false}
    else{n.material.transparent=base.tr;n.material.depthWrite=base.dw}
  });
}
/* 投影去 NDC（唔使 THREE.Vector3，逐幀 283 段牆 × 8 角都平） */
function projectNdc(x,y,z,out){
  var v=camera.matrixWorldInverse.elements,p=camera.projectionMatrix.elements;
  var vx=v[0]*x+v[4]*y+v[8]*z+v[12],vy=v[1]*x+v[5]*y+v[9]*z+v[13],
      vz=v[2]*x+v[6]*y+v[10]*z+v[14],vw=v[3]*x+v[7]*y+v[11]*z+v[15];
  var cx=p[0]*vx+p[4]*vy+p[8]*vz+p[12]*vw,cy=p[1]*vx+p[5]*vy+p[9]*vz+p[13]*vw,
      cw=p[3]*vx+p[7]*vy+p[11]*vz+p[15]*vw;
  if(cw<=1e-6)return false;
  out[0]=cx/cw;out[1]=cy/cw;return true;
}
/* 牆段投影係咪蓋住角色畫面範圍：牆角位中心視線擦邊而過、
   取樣點全部miss，但幅牆喺畫面遮住大半個角色（seed 868701
   截圖：左邊大牆實色、角色得返一條邊）。淨靠視線取樣判定
   唔到呢種，補 screen-space 重疊判定：牆喺鏡頭同角色之間、
   投影同角色 rect 重疊夠多就全淡。側牆冇蓋住角色就唔淡，
   唔會返去 proximity 全透明。 */
function coversCharacter(e,charRect,camDist){
  var boxes=e.boxes.slice();
  for(var ci=0;ci<e.cyls.length;ci++){
    var c=e.cyls[ci];
    boxes.push([c.x-c.r,0,c.z-c.r,c.x+c.r,c.h,c.z+c.r]);
  }
  var pt=[0,0];
  for(var bi=0;bi<boxes.length;bi++){
    var b=boxes[bi];
    /* 牆要喺鏡頭同角色之間：最近點近過角色先算擋 */
    var nx=clamp(camera.position.x,b[0],b[3]),
        ny=clamp(camera.position.y,b[1],b[4]),
        nz=clamp(camera.position.z,b[2],b[5]);
    var nearD=Math.hypot(camera.position.x-nx,camera.position.y-ny,
      camera.position.z-nz);
    if(nearD>camDist-.5)continue;
    var mnx=1e9,mxx=-1e9,mny=1e9,mxy=-1e9,ok=true;
    for(var xi=0;xi<2&&ok;xi++)for(var yi=0;yi<2&&ok;yi++)
      for(var zi=0;zi<2;zi++){
        if(!projectNdc(xi?b[3]:b[0],yi?b[4]:b[1],zi?b[5]:b[2],pt)){
          ok=false;break;
        }
        if(pt[0]<mnx)mnx=pt[0];if(pt[0]>mxx)mxx=pt[0];
        if(pt[1]<mny)mny=pt[1];if(pt[1]>mxy)mxy=pt[1];
      }
    if(!ok)continue;
    var ox=Math.min(mxx,charRect[2])-Math.max(mnx,charRect[0]);
    var oy=Math.min(mxy,charRect[3])-Math.max(mny,charRect[1]);
    if(ox<=0||oy<=0)continue;
    var charArea=(charRect[2]-charRect[0])*(charRect[3]-charRect[1]);
    if(charArea>0&&(ox*oy)/charArea>.22)return true;
  }
  return false;
}
export function updateOcclusionFade(dt){
  var ax=P.x,ay=P.y+1.95,az=P.z;
  var dx=camera.position.x-ax,dy=camera.position.y-ay,dz=camera.position.z-az;
  var len=Math.hypot(dx,dy,dz);
  /* 角色畫面 rect（中心柱 + 兩側 .65 闊）俾 coversCharacter 用 */
  camera.updateMatrixWorld();
  var charRect=null;
  if(len>1e-6){
    var vh0=Math.hypot(dx,dz)||1,px0=-dz/vh0,pz0=dx/vh0,pt0=[0,0];
    var cps=[[ax,P.y+.15,az],[ax,P.y+2.3,az],
      [ax+px0*.65,P.y+1.2,az+pz0*.65],[ax-px0*.65,P.y+1.2,az-pz0*.65]];
    var cmn=[1e9,1e9],cmx=[-1e9,-1e9],cok=true;
    for(var cpi=0;cpi<cps.length;cpi++){
      if(!projectNdc(cps[cpi][0],cps[cpi][1],cps[cpi][2],pt0)){cok=false;break}
      cmn[0]=Math.min(cmn[0],pt0[0]);cmx[0]=Math.max(cmx[0],pt0[0]);
      cmn[1]=Math.min(cmn[1],pt0[1]);cmx[1]=Math.max(cmx[1],pt0[1]);
    }
    if(cok)charRect=[cmn[0],cmn[1],cmx[0],cmx[1]];
  }
  var list=fadeEntries(),seen=[],targets=[];
  for(var i=0;i<list.length;i++){
    var e=list[i],grp=e.grp;seen.push(grp);
    var amt=grp.userData._fadeAmt||0;
    var target=0;
    if(len>1e-6){
      /* 判定：淡真正擋住鏡頭→角色視線嘅嘢，敏感度放寬少少
         （用戶試玩：得一塊牆透明唔自然）——取樣闊度 .38→.55
         加低位兩側、入 pad .06→.14；但唔做 proximity 加寬，
         未擋嘅側牆唔會全透明，相鄰段只半淡漸變（見下）。
         角色取樣點：腳/腰/頭中心 + 腰/腳兩側，任一條視線
         俾物件截住先全淡。
         hysteresis：入淡出 pad .14，退淡出 pad .38，擦邊唔閃。 */
      var pad=amt>0.02?.38:.14;
      var vh=Math.hypot(dx,dz)||1,px=-dz/vh,pz=dx/vh; /* 視線水平垂直方向 */
      var samples=[[0,.45],[0,1.2],[.55,1.35],[-.55,1.35],
        [.55,.6],[-.55,.6],[0,1.95]];
      for(var hi=0;hi<samples.length&&!target;hi++){
        var sx=ax+px*samples[hi][0],sy=P.y+samples[hi][1],sz=az+pz*samples[hi][0];
        var hx=camera.position.x-sx,hyy=camera.position.y-sy,hz=camera.position.z-sz;
        var hl=Math.hypot(hx,hyy,hz);
        if(hl>1e-6&&fadeSegHit(e,sx,sy,sz,hx/hl,hyy/hl,hz/hl,pad,hl))target=1;
      }
      /* 視線取樣 miss 但投影蓋住角色（牆角擦邊）都全淡 */
      if(!target&&charRect&&coversCharacter(e,charRect,len))target=1;
    }
    targets.push(target);
  }
  /* 相鄰段半淡漸變：全淡牆段隔籬貼住嗰段淡到 .45，唔好一塊
     透明一塊實色咁突兀；只限即時相鄰一段，未擋側牆唔全透明。
     只限牆類（opacity .16）之間：大廳長牆未切段嗰陣，成排
     走廊/店面/櫃台檢測盒貼住巨牆，全部俾相鄰判定半透明
     連帶（量度 13 件）；傢俬店面要真擋視線先淡，唔食漸變。 */
  for(var ni=0;ni<list.length;ni++){
    if(targets[ni]>=1||!list[ni].boxes.length)continue;
    if(list[ni].opacity==null||list[ni].opacity>.16)continue;
    for(var nj=0;nj<list.length&&targets[ni]<.45;nj++){
      if(targets[nj]<1||!list[nj].boxes.length)continue;
      if(list[nj].opacity==null||list[nj].opacity>.16)continue;
      for(var bi=0;bi<list[ni].boxes.length&&targets[ni]<.45;bi++)
        for(var bj=0;bj<list[nj].boxes.length;bj++)
          if(boxesAdjacent(list[ni].boxes[bi],list[nj].boxes[bj])){
            targets[ni]=.45;break;
          }
    }
  }
  for(var i2=0;i2<list.length;i2++){
    var e=list[i2],grp=e.grp;
    var amt=grp.userData._fadeAmt||0;
    var target=targets[i2];
    if(Math.abs(target-amt)>1e-4){
      var step=FADE_RATE*Math.max(dt,0);
      amt=target>amt?Math.min(target,amt+step):Math.max(target,amt-step);
      grp.userData._fadeAmt=amt;
      applyFade(grp,amt,e.opacity);
    }
  }
  /* 唔喺今次清單嘅（例如離開大廳後嘅櫃台/牆）回復不透明，唔留透明狀態 */
  var rest=lobbyFadeables.concat(arenaFadeables);
  for(var q=0;q<rest.length;q++){
    var lg=rest[q].grp;
    if(seen.indexOf(lg)<0&&(lg.userData._fadeAmt||0)>0){
      lg.userData._fadeAmt=0;applyFade(lg,0,rest[q].opacity);
    }
  }
}
/* 測試 hooks：而家邊啲物件淡出緊、淡到幾多 */
export function fadeState(){
  return fadeEntries().map(function(e){
    return{kind:e.kind,amt:e.grp.userData._fadeAmt||0,
      boxes:e.boxes,cyls:e.cyls.length};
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
  /* 肩位鏡頭（高位準星）：鏡頭同注視點一齊向角色右側偏移，
     準星 ray 同鏡頭 yaw 平行（準星方向 = 角色射擊面向），
     角色偏左下，準星唔俾身體/手炮遮住。偏移唔誇張：
     橫 1.55（直屏 1.15）、注視高度 2.05。
     WASD 相對鏡頭 yaw 不變，W 即係向準星方向行。 */
  var dist=TUNE.camDist*(camera.aspect<1?13.2/9.6:1),cp=Math.cos(G.camPitch),sp=Math.sin(G.camPitch);
  var shoulder=TUNE.shoulder*(camera.aspect<1?1.15/1.55:1);
  var rightX=Math.cos(G.camYaw),rightZ=-Math.sin(G.camYaw);
  var tx=P.x+Math.sin(G.camYaw)*dist*cp+rightX*shoulder;
  var tz=P.z+Math.cos(G.camYaw)*dist*cp+rightZ*shoulder;
  var ty=P.y+2.05+sp*dist;
  ty=Math.max(ty,.7); /* 唔好沉入地面；除此之外距離角度只跟玩家 */
  var k=1-Math.pow(.0001,dt); /* smooth follow */
  /* 自動瞄準鎖定中：鏡頭位置跟隨同角度跟隨同速，唔係角度啱晒
     位置仲 lag 緊，目標一樣唔落準星 */
  if(G.mode==="playing"&&G.autoAim&&G.autoAimTarget)
    k=Math.max(k,1-Math.exp(-dt*Math.max(.5,TUNE.autoAimCamSpeed||20)));
  camera.position.x=lerp(camera.position.x,tx,k);
  camera.position.y=lerp(camera.position.y,ty,k);
  camera.position.z=lerp(camera.position.z,tz,k);
  var lookX=P.x+rightX*shoulder;
  var lookZ=P.z+rightZ*shoulder;
  /* 向上瞄（camPitch 負）嗰陣鏡頭俾地面夾住落唔到去，
     注視點順勢抬高，準星 ray 先真係向上指到飛天敵人；
     向下瞄注視點唔郁，ray pitch 跟 camPitch。 */
  var lookY=P.y+2.05+Math.max(0,-sp)*4.2;
  if(G.shake>0&&!REDUCED){
    lookX+=rand(-1,1)*G.shake*.5;lookZ+=rand(-1,1)*G.shake*.5;
    camera.position.y+=rand(-1,1)*G.shake*.3;
  }
  camera.lookAt(lookX,lookY,lookZ);
  /* 牆/物件擋視線就淡出，鏡頭位置唔為佢哋郁 */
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
    updateGamepad(rawDt); /* 控制器：所有 mode 都輪詢（選單/暫停都要收到） */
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
      updateLock(rawDt); /* 鏡頭跟隨用 rawDt，慢動作唔拖慢瞄準 */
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
    if(!G.mapOpen){ /* 開全地圖：特效都停，成個任務暫停 */
      updatePickups(dt);
      updateParticles(dt);updateGhosts(dt);updateArcs(dt);updateBolts(dt);updateBeams(dt);
      updateDmgNums(dt);
    }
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
  fadeEntries().concat(lobbyFadeables,arenaFadeables).forEach(function(e){
    if((e.grp.userData._fadeAmt||0)>0){e.grp.userData._fadeAmt=0;applyFade(e.grp,0,e.opacity)}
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
window.__RM_TEST__={TUNE:TUNE,toggleTunePanel:toggleTunePanel,gamepadInfo:gamepadInfo,updateGamepad:updateGamepad,G:G,P:P,SAVE:SAVE,QUESTS:QUESTS,EQUIPMENT_CATALOG:EQUIPMENT_CATALOG,
  SKILL_CATALOG:SKILL_CATALOG,currentPalette:currentPalette,
  currentWeaponItem:currentWeaponItem,switchPalette:switchPalette,
  trySwitchPalette:trySwitchPalette,trySkill:trySkill,useSubpalette:useSubpalette,
  trySaber:trySaber,tryDash:tryDash,tryJump:tryJump,normalAttackDown:normalAttackDown,SABER_DUR:SABER_DUR,
  setPaletteWeapon:setPaletteWeapon,setPaletteSkill:setPaletteSkill,
  setSubpalette:setSubpalette,skillUnlocked:skillUnlocked,
  enterLobby:enterLobby,startQuest:startQuest,resetToTitle:resetToTitle,currentQuest:currentQuest,
  acceptedQuest:acceptedQuest,setAcceptedQuest:setAcceptedQuest,
  acceptQuest:acceptQuest,cancelAcceptedQuest:cancelAcceptedQuest,
  departFromTeleporter:departFromTeleporter,tryInteract:tryInteract,
  openQuestPanel:openQuestPanel,updateInteract:updateInteract,openShop:openShop,renderShop:renderShop,openForge:openForge,renderForge:renderForge,enhanceEquipment:enhanceEquipment,enhanceList:enhanceList,derivedStats:derivedStats,currentWeaponAttack:currentWeaponAttack,closePanels:closePanels,
  setTestMode:setTestMode,toggleTestMode:toggleTestMode,
  setSlowMotion:setSlowMotion,toggleSlowMotion:toggleSlowMotion,
  testTimeScale:testTimeScale,TEST_SLOW_SCALE:TEST_SLOW_SCALE,
  applyEquipment:applyEquipment,damageEnemy:damageEnemy,damagePlayer:damagePlayer,
  grantItem:grantItem,consumeItem:consumeItem,buyConsumable:buyConsumable,sellConsumable:sellConsumable,sellEquipment:sellEquipment,awardQuestCredits:awardQuestCredits,endGame:endGame,equipInstance:equipInstance,
  unequipSlot:unequipSlot,openLoadout:openLoadout,renderLoadout:renderLoadout,
  scene:scene,hero:hero,camera:camera,updateCamera:updateCamera,ANIM:ANIM,glbInfo:glbInfo,
  aimPoint:aimPoint,crosshairInfo:crosshairInfo,autoAimInfo:autoAimInfo,updateAutoAim:updateAutoAim,switchAutoAimTarget:switchAutoAimTarget,updateProjectiles:updateProjectiles,crosshairTarget:crosshairTarget,facingTarget:facingTarget,fireBuster:fireBuster,updateLock:updateLock,spawnEnemy:spawnEnemy,
  camObstacleDist:camObstacleDist,camWallDist:camWallDist,
  fadeState:fadeState,fadeEntries:fadeEntries,updateOcclusionFade:updateOcclusionFade,
  lobby:{group:lobbyGroup,colliders:lobbyColliders,fadeables:lobbyFadeables,
    stations:STATIONS,facilities:FACILITIES,teleportFxState:teleportFxState,updateLobbyFx:updateLobbyFx,bounds:LOBBY_BOUNDS,wallBoxes:LOBBY_WALL_BOXES,arenaGroup:arenaGroup},animateHero:animateHero,updatePlayer:updatePlayer,renderer:renderer,loop:loop,
  fx:{projectiles:projectiles,wavesFx:wavesFx,arcs:arcs,bolts:bolts,beams:beams,
    ghosts:ghosts,parts:parts,dmgNums:dmgNums,telegraph:telegraph,lockRing:lockRing},
  barrels:function(){return barrels},pickups:function(){return pickups},
  enemies:function(){return enemies},
  hud:{frameHUD:frameHUD,disp:hudDisp,drawLevelMap:drawLevelMap,mapStats:mapStats,drawFullMap:drawFullMap,fullMapStats:fullMapStats,toggleFullMap:toggleFullMap,closeFullMap:closeFullMap},
  level:{LEVEL:LEVEL,info:levelInfo,defs:SECTION_DEFS,
    graphNodes:GRAPH_NODES,graphEdges:GRAPH_EDGES,validatePlan:validatePlan,
    sequenceForSeed:levelSequenceForSeed,planForSeed:planLevel,setShowAll:setLevelShowAll,useHealDevice:tryUseHealDevice,
    enemySpawnValidation:enemySpawnValidation,enemyPointReachable:enemyPointReachable,
    update:updateLevel}};
