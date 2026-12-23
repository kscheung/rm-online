// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import * as THREE from 'three';
import { ARENA, barrels, obstacles } from './arena';
import { LEVEL, levelPlayerClamp } from './level';
import { SFX } from './audio';
import { damageBarrel, damageEnemy } from './damage';
import { fireProjectile, lockRing, screenFlash, showJAPop, spawnArc, spawnBolt, spawnDmgNum, spawnGhost, spawnParticles, toScreen } from './fx';
import { updateHUD } from './hud';
import { updateGlbHero } from './glbHunter';
import { joyVec, keys, padVec, updateKeyboardCamera } from './input';
import { LOBBY_BOUNDS, lobbyColliders } from './lobby';
import { SAVE, consumeItem, consumableCount, currentPalette, currentWeaponAttack, currentWeaponItem, setActivePalette, skillUnlocked, switchPalette } from './save';
import { EQUIPMENT_BY_ID } from './equipment';
import { SKILL_BY_ID } from './skills';
import { camera } from './scene';
import { G, P, enemies, hero, heroMats, refreshHeroGear } from './state';
import { $, REDUCED, angDiff, clamp, lerp, rand } from './util';
import { TUNE } from './tune';

export var mouseChargeHeld=false;
/* ================= PLAYER ACTIONS ================= */
export function moveInput(){
  /* WASD only: arrow keys steer the camera (updateKeyboardCamera).
     Movement is camera-relative: updatePlayer rotates this input by
     camYaw, so W always runs toward where the camera faces. */
  var x=0,z=0;
  if(keys.KeyW)z-=1;if(keys.KeyS)z+=1;
  if(keys.KeyA)x-=1;if(keys.KeyD)x+=1;
  x+=joyVec.x+padVec.x;z+=joyVec.y+padVec.y;
  var len=Math.hypot(x,z);if(len>1){x/=len;z/=len}
  return {x:x,z:z,len:Math.min(1,len)};
}
export function facingTarget(){
  /* 高位準星瞄準：射擊/蓄力/光劍一律面向鏡頭 yaw，準星指邊
     角色就向邊。例外：手掣按住 L2 自動瞄準期間面向鎖定目標。 */
  var t=G.autoAim?G.autoAimTarget:null;
  if(t&&t.alive)return Math.atan2(t.x-P.x,t.z-P.z);
  return Math.atan2(-Math.sin(G.camYaw),-Math.cos(G.camYaw));
}
/* ---- 手掣 L2 自動瞄準 ----
   按住 L2 鎖定準星附近/前方最啱嘅敵人：瞄準點吸附敵人中心、
   角色面向目標、鏡頭緩緩跟向目標（updateLock），右搖桿左右
   flick 切換目標（switchAutoAimTarget）。放開 L2 即解除，返
   普通準星。鍵鼠唔加自動瞄準（右鍵/F 維持技能 1）。 */
var AUTO_AIM_RANGE=48,AUTO_AIM_ANGLE=.65; /* 約 37° 錐形 */
function autoAimLos(e){
  if(!LEVEL.active)return true;
  var o={x:P.x,y:P.y+1.9,z:P.z};
  var dx=e.x-o.x,dy=(e.y+e.height*.55)-o.y,dz=e.z-o.z;
  var dist=Math.hypot(dx,dy,dz);if(dist<.01)return true;
  var d={x:dx/dist,y:dy/dist,z:dz/dist};
  for(var i=0;i<LEVEL.wallBoxes.length;i++){
    var t=rayBoxT(o,d,LEVEL.wallBoxes[i]);
    if(t>=0&&t<dist-1.2)return false; /* 牆擋住唔鎖 */
  }
  return true;
}
function autoAimCandidates(){
  var ray=crosshairRay(),o=ray.origin,d=ray.dir,out=[];
  enemies.forEach(function(e){
    if(!e.alive||e.spawnT>0)return;
    var cx=e.x-o.x,cy=e.y+e.height*.55-o.y,cz=e.z-o.z;
    var dist=Math.hypot(cx,cy,cz);
    if(dist>AUTO_AIM_RANGE+14)return;
    var pd=Math.hypot(e.x-P.x,e.z-P.z);
    if(pd>AUTO_AIM_RANGE)return;
    var ang=Math.acos(clamp((cx*d.x+cy*d.y+cz*d.z)/dist,-1,1));
    if(ang>AUTO_AIM_ANGLE)return;
    if(!autoAimLos(e))return;
    out.push({e:e,ang:ang,dist:pd,score:ang*2+pd/AUTO_AIM_RANGE*.35});
  });
  return out.sort(function(a,b){return a.score-b.score});
}
/* 鏡頭跟隨校準：舊版只將 camYaw 慢慢轉向「角色→目標」方向，
   冇 pitch、冇計肩位偏移同準星 35% 高，目標自然唔會落喺準星
   （近距離/高低差大嗰陣偏得仲勁）。而家直接解理想 camYaw/
   camPitch，令目標中心投影正好落喺準星 NDC (0, crosshairNdcY)：
   - yaw 解析解：準星 ray 同鏡頭 forward 平行但俾肩位偏移 S
     推去角色右邊，要目標喺 ray 上面，camYaw 要比「背向目標」
     多轉 asin(S/R)（R=目標水平距離）。
   - pitch 二分法：用 loop.updateCamera 同一條鏡頭構造式
     （距離/肩位/注視高度/向上瞄抬注視點/地面夾高）模擬投影，
     解到目標 NDC Y = 準星 NDC Y。
   目標移動用相對速度預測 lead=1.5/跟隨速度，抵銷指數趨近嘅
   穩態落後；跟隨速度 TUNE.autoAimCamSpeed（調較面板）。 */
var autoAimTrack={t:null,dx:0,dy:0,dz:0,vx:0,vy:0,vz:0};
function autoAimCamParams(){
  return {dist:TUNE.camDist*(camera.aspect<1?13.2/9.6:1),
    shoulder:TUNE.shoulder*(camera.aspect<1?1.15/1.55:1)};
}
function autoAimNdcY(yaw,pitch,tx,ty,tz){
  var cp2=autoAimCamParams(),dist=cp2.dist,shoulder=cp2.shoulder;
  var cp=Math.cos(pitch),sp=Math.sin(pitch);
  var rightX=Math.cos(yaw),rightZ=-Math.sin(yaw);
  var px=P.x+Math.sin(yaw)*dist*cp+rightX*shoulder;
  var py=Math.max(P.y+2.05+sp*dist,.7);
  var pz=P.z+Math.cos(yaw)*dist*cp+rightZ*shoulder;
  var lx=P.x+rightX*shoulder,ly=P.y+2.05+Math.max(0,-sp)*4.2,lz=P.z+rightZ*shoulder;
  var fx=lx-px,fy=ly-py,fz=lz-pz,fl=Math.hypot(fx,fy,fz)||1;
  fx/=fl;fy/=fl;fz/=fl;
  /* camera right=(cosYaw,0,-sinYaw)，up=right×forward */
  var ux=-rightZ*fy,uy=rightZ*fx-rightX*fz;
  var uz=rightX*fy;
  var vx=tx-px,vy=ty-py,vz=tz-pz;
  var fwd=vx*fx+vy*fy+vz*fz;
  if(fwd<.01)return -9;
  return ((vx*ux+vy*uy+vz*uz)/fwd)/Math.tan(camera.fov*Math.PI/360);
}
function autoAimWantPitch(yaw,tx,ty,tz){
  var target=crosshairNdcY(),lo=-.45,hi=.98;
  if(autoAimNdcY(yaw,lo,tx,ty,tz)>=target)return lo;
  if(autoAimNdcY(yaw,hi,tx,ty,tz)<=target)return hi;
  for(var i=0;i<18;i++){
    var mid=(lo+hi)/2;
    if(autoAimNdcY(yaw,mid,tx,ty,tz)<target)lo=mid;else hi=mid;
  }
  return (lo+hi)/2;
}
export function updateAutoAim(dt){
  if(!G.autoAim||G.mode!=="playing"){G.autoAimTarget=null;autoAimTrack.t=null;return null}
  dt=dt>0?Math.min(dt,.05):1/60;
  var t=G.autoAimTarget;
  if(t&&(!t.alive||t.spawnT>0||
     Math.hypot(t.x-P.x,t.z-P.z)>AUTO_AIM_RANGE+6||!autoAimLos(t)))
    t=G.autoAimTarget=null;
  if(!t){
    var c=autoAimCandidates();
    t=G.autoAimTarget=c.length?c[0].e:null;
  }
  if(t){
    var dx=t.x-P.x,dy=(t.y+t.height*.55)-P.y,dz=t.z-P.z;
    var tr=autoAimTrack;
    if(tr.t!==t){tr.t=t;tr.vx=tr.vy=tr.vz=0}
    else{
      var kv=1-Math.exp(-dt*8);
      tr.vx=lerp(tr.vx,clamp((dx-tr.dx)/dt,-14,14),kv);
      tr.vy=lerp(tr.vy,clamp((dy-tr.dy)/dt,-10,10),kv);
      tr.vz=lerp(tr.vz,clamp((dz-tr.dz)/dt,-14,14),kv);
    }
    tr.dx=dx;tr.dy=dy;tr.dz=dz;
    var rate=Math.max(.5,TUNE.autoAimCamSpeed||20),lead=1.5/rate; /* 角度+鏡頭位置雙重 lag，lead 要大過 1/rate 先抵銷得晒（實測） */
    var tx=P.x+dx+tr.vx*lead,ty=P.y+dy+tr.vy*lead,tz=P.z+dz+tr.vz*lead;
    var R=Math.max(Math.hypot(tx-P.x,tz-P.z),.001);
    var shoulder=autoAimCamParams().shoulder;
    var wantYaw=Math.atan2(tx-P.x,tz-P.z)-Math.PI+
      Math.asin(clamp(shoulder/R,-1,1));
    var wantPitch=autoAimWantPitch(wantYaw,tx,ty,tz);
    var k=1-Math.exp(-dt*rate);
    G.camYaw+=angDiff(wantYaw,G.camYaw)*k;
    G.camPitch=clamp(lerp(G.camPitch,wantPitch,k),-.45,.98);
  }else autoAimTrack.t=null;
  return t;
}
export function switchAutoAimTarget(dir){
  if(!G.autoAim||G.mode!=="playing")return null;
  var c=autoAimCandidates();
  if(!c.length)return null;
  var cur=G.autoAimTarget;
  if(!cur||c.length===1){G.autoAimTarget=c[0].e;return G.autoAimTarget}
  /* 以目標相對鏡頭嘅水平 bearing 排序，揀 dir 方向下一個，wrap */
  var base=facingTarget();
  var items=c.map(function(o){
    return {e:o.e,b:angDiff(Math.atan2(o.e.x-P.x,o.e.z-P.z),base)};
  }).sort(function(a,b){return a.b-b.b});
  var idx=items.findIndex(function(o){return o.e===cur});
  if(idx<0){G.autoAimTarget=c[0].e;return G.autoAimTarget}
  /* bearing 正值 = 目標喺角色右邊（atan2 約定），右 flick 去正方向 */
  idx=(idx+(dir>0?1:-1)+items.length)%items.length;
  G.autoAimTarget=items[idx].e;
  return G.autoAimTarget;
}
export function autoAimInfo(){
  var t=G.autoAim?G.autoAimTarget:null;
  var screen=null;
  if(t){
    /* 目標中心投影距準星中心幾多 px（驗證鏡頭跟隨對位用） */
    var sp=toScreen(t.x,t.y+t.height*.55,t.z);
    var cx=innerWidth/2;
    var cy=innerHeight*(TUNE.crosshairTop+(camera.aspect<1?2.5:0))/100;
    screen={x:sp.x,y:sp.y,dxPx:sp.x-cx,dyPx:sp.y-cy,
      distPx:Math.hypot(sp.x-cx,sp.y-cy),behind:sp.behind};
  }
  return {held:!!G.autoAim,
    target:t?{type:t.type,x:t.x,z:t.z,hp:t.hp}:null,
    screen:screen,camYaw:G.camYaw,camPitch:G.camPitch,
    itemSel:G.padItemSel};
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
  if(P.saberT>0&&P.grounded)return; /* 揮劍硬值期間唔跳得，硬值完先恢復 */
  if(P.grounded&&!P.dead){P.vy=8.8;P.grounded=false;SFX.jump();
    spawnParticles(P.x,.15,P.z,8,0xbfe9ff,2.4,.4,.8,4,1)}
}
export function tryDash(){
  if(P.dashCd>0||P.dead)return;
  /* 揮劍硬值：前搖/揮擊唔取消得，後搖尾段（剩 <=.18s）dash 取消 */
  if(P.saberT>0&&ANIM.skillKind!=="lunge"){
    if(P.saberT>.18)return;
    P.saberT=0;P.saberBuffer=false;
  }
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
/* 中斷取消蓄力（斷手掣/blur/入選單）：唔射出，狀態清乾淨 */
export function cancelCharge(){
  P.charging=false;P.chargeT=0;P.chargeLv=0;mouseChargeHeld=false;
}
export function releaseCharge(){
  if(!P.charging)return;P.charging=false;mouseChargeHeld=false;
  if(G.mode!=="playing"||P.dead)return;
  fireBuster(P.chargeLv);
  P.chargeT=0;P.chargeLv=0;
}
/* ================= 高位準星瞄準 =================
   鏡頭喺主角後上斜望落去（預設 camPitch .3），準星放 screen
   正中心預設就會瞄住地下，所以準星水平置中、垂直移高到
   top 35%（直屏鏡頭拉遠啲，37.5%）。校準：預設 pitch 下
   準星 ray 喺主角前方約 12 米處正好去到炮口高度（y≈2），
   預設射擊子彈水平飛（vy≈0），打中同炮口同高嘅敵人；
   唔改鏡頭預設角度，係準星移位。
   瞄準點 = 準星 ray 嘅最近命中：敵人（垂直膠囊）/ 爆桶 /
   障礙 / 牆（關卡 wallBoxes 或 arena 四牆）/ 地面，冇命中就
   ray 90 米處。子彈由炮口飛向瞄準點，準星指邊打邊，
   上下瞄跟鏡頭 pitch。CSS #cross top 要同呢度 NDC 對應：
   top% = (1-NDC_Y)/2。
   Soft lock 只剩輕微吸附：ray 擦過敵人身邊（離膠囊邊緣
   1.8° 等值距離內、上限 .65 米）先將瞄準點向敵人中心拉 65%
   （唔 homing、唔改面向、唔隔牆吸附）；擦唔到就完全唔理，
   唔會搶瞄準。 */
export function crosshairNdcY(){var top=TUNE.crosshairTop+(camera.aspect<1?2.5:0);return 1-top/50}
var AIM_RANGE=90,AIM_ASSIST_ANGLE=.0314; /* 1.8° */
function rayBoxT(o,d,b){
  var tmin=0,tmax=1e9,oa=[o.x,o.y,o.z],da=[d.x,d.y,d.z];
  for(var i=0;i<3;i++){
    if(Math.abs(da[i])<1e-9){if(oa[i]<b[i]||oa[i]>b[i+3])return -1}
    else{
      var t1=(b[i]-oa[i])/da[i],t2=(b[i+3]-oa[i])/da[i];
      if(t1>t2){var tmp=t1;t1=t2;t2=tmp}
      if(t1>tmin)tmin=t1;if(t2<tmax)tmax=t2;
      if(tmin>tmax)return -1;
    }
  }
  return tmin;
}
/* ray 對垂直膠囊（軸 x,z，y0..y1，半徑 r）：回最近點嘅 ray 參數，
   距離 > r 回 -1。敵人/爆桶/障礙共用，形狀同投射物碰撞一致。 */
function rayCapsuleT(o,d,x,z,y0,y1,r){
  var ex=o.x-x,ez=o.z-z;
  var a=d.x*d.x+d.z*d.z,b=ex*d.x+ez*d.z;
  var t=a>1e-9?-b/a:0;
  t=clamp(t,0,AIM_RANGE);
  /* 軸上最近點 y 夾喺膠囊範圍，兩邊迭代一次夠準 */
  for(var i=0;i<2;i++){
    var py=clamp(o.y+d.y*t,y0,y1);
    var oy=o.y-py;
    var dd=d.x*d.x+d.y*d.y+d.z*d.z;
    t=clamp(-(ex*d.x+oy*d.y+ez*d.z)/dd,0,AIM_RANGE);
  }
  var px=o.x+d.x*t-x,py2=o.y+d.y*t-clamp(o.y+d.y*t,y0,y1),pz=o.z+d.z*t-z;
  return Math.hypot(px,py2,pz)<=r?t:-1;
}
export function crosshairRay(){
  camera.updateMatrixWorld();
  /* 由準星 screen 位置（水平置中、垂直移高）unproject 出 ray，
     唔再用鏡頭正前方，唔係準星畫面同實際瞄準會唔對位。 */
  var dir=new THREE.Vector3(0,crosshairNdcY(),.5).unproject(camera)
    .sub(camera.position).normalize();
  return {origin:camera.position.clone(),dir:dir};
}
export function aimPoint(){
  var ray=crosshairRay(),o=ray.origin,d=ray.dir;
  /* 自動瞄準鎖定中：瞄準點直接吸附敵人中心（射擊/冰散/電鏈
     全部經 aimPoint/crosshairTarget，自然跟鎖定目標）。 */
  var at=G.autoAim?G.autoAimTarget:null;
  if(at&&at.alive&&G.mode==="playing"){
    return {x:at.x,y:at.y+at.height*.55,z:at.z,target:at,
      kind:"enemy",assist:true,autoAim:true,
      dist:Math.hypot(at.x-o.x,at.y+at.height*.55-o.y,at.z-o.z),
      dir:{x:d.x,y:d.y,z:d.z}};
  }
  /* 角色前方先算命中：鏡頭同角色之間嘅牆/物件唔好做瞄準點，
     唔係子彈會向後飛。容許角色平面前少少（貼身敵人）。 */
  var playerT=(P.x-o.x)*d.x+(P.y+1.6-o.y)*d.y+(P.z-o.z)*d.z;
  var minT=Math.max(.5,playerT-.75);
  var bestT=AIM_RANGE,best={kind:"range",target:null,assist:false};
  function consider(t,kind,target){
    if(t>=minT&&t<bestT){bestT=t;best={kind:kind,target:target||null,assist:false}}
  }
  enemies.forEach(function(e){
    if(!e.alive||e.spawnT>0)return;
    consider(rayCapsuleT(o,d,e.x,e.z,e.y+.15,e.y+e.height-.15,e.r+.12),
      "enemy",e);
  });
  barrels.forEach(function(b){
    if(b.alive)consider(rayCapsuleT(o,d,b.x,b.z,.1,2.0,b.r),"barrel",null);
  });
  obstacles.forEach(function(ob){
    consider(rayCapsuleT(o,d,ob.x,ob.z,0,ob.h,ob.r*.9),"obstacle",null);
  });
  if(LEVEL.active){
    LEVEL.wallBoxes.forEach(function(b){consider(rayBoxT(o,d,b),"wall",null)});
  }else if(G.area!=="lobby"){
    var W=ARENA+1;
    [[-W-2,0,-W-.6,W+2,7.6,-W+.6],[-W-2,0,W-.6,W+2,7.6,W+.6],
     [-W-.6,0,-W-2,-W+.6,7.6,W+2],[W-.6,0,-W-2,W+.6,7.6,W+2]
    ].forEach(function(b){consider(rayBoxT(o,d,b),"wall",null)});
  }
  if(d.y<-1e-6)consider(-o.y/d.y,"ground",null);
  var point={x:o.x+d.x*bestT,y:o.y+d.y*bestT,z:o.z+d.z*bestT,
    target:best.target,kind:best.kind,assist:false,dist:bestT,
    dir:{x:d.x,y:d.y,z:d.z}};
  /* 輕微吸附：冇直接命中敵人先考慮；敵人要喺準星 1.8° 內、
     喺角色前方、而且唔俾牆/障礙擋住（佢嘅距離唔遠過現有命中
     太多）。瞄準點只向中心拉 65%，子彈照直線飛，唔 homing。 */
  if(best.kind!=="enemy"){
    var assist=null,assistMiss=1e9,assistT=0;
    enemies.forEach(function(e){
      if(!e.alive||e.spawnT>0)return;
      var cx=e.x-o.x,cy=e.y+e.height*.55-o.y,cz=e.z-o.z;
      var dist=Math.hypot(cx,cy,cz);if(dist<minT||dist>AIM_RANGE)return;
      if(dist>=bestT+e.r+1)return; /* 俾牆/障礙擋住唔吸附 */
      /* ray 離敵人膠囊軸最近距離，減半徑 = 擦過邊緣幾多 */
      var t=clamp(cx*d.x+cy*d.y+cz*d.z,0,AIM_RANGE);
      var qy=clamp(o.y+d.y*t,e.y+.15,e.y+e.height-.15);
      var miss=Math.hypot(o.x+d.x*t-e.x,o.y+d.y*t-qy,o.z+d.z*t-e.z)-(e.r+.12);
      var allowed=clamp(dist*Math.tan(AIM_ASSIST_ANGLE),.12,.65);
      if(miss>0&&miss<=allowed&&miss<assistMiss){
        assistMiss=miss;assist=e;assistT=dist;
      }
    });
    if(assist){
      var rx=o.x+d.x*assistT,ry=o.y+d.y*assistT,rz=o.z+d.z*assistT;
      point.x=lerp(rx,assist.x,.65);
      point.y=lerp(ry,assist.y+assist.height*.55,.65);
      point.z=lerp(rz,assist.z,.65);
      point.target=assist;point.kind="enemy";point.assist=true;
      point.dist=assistT;
    }
  }
  return point;
}
/* 電鏈等技能揀目標：準星直接/吸附目標優先，其次準星錐形
   （maxAngle）內最接近準星嘅敵人；唔再自動揀最近嗰隻。 */
export function crosshairTarget(maxAngle){
  var aim=aimPoint();
  if(aim.target)return aim.target;
  var ray=crosshairRay(),o=ray.origin,d=ray.dir;
  var playerT=(P.x-o.x)*d.x+(P.y+1.6-o.y)*d.y+(P.z-o.z)*d.z;
  var best=null,bestAng=maxAngle||.22;
  enemies.forEach(function(e){
    if(!e.alive||e.spawnT>0)return;
    var cx=e.x-o.x,cy=e.y+e.height*.55-o.y,cz=e.z-o.z;
    var dist=Math.hypot(cx,cy,cz);
    if(dist<playerT-.75||dist>34)return;
    var ang=Math.acos(clamp((cx*d.x+cy*d.y+cz*d.z)/dist,-1,1));
    if(ang<bestAng){bestAng=ang;best=e}
  });
  return best;
}
export function crosshairInfo(){
  var el=$("cross"),r=el?el.getBoundingClientRect():null;
  var aim=G.mode==="playing"?aimPoint():null;
  return {
    centerX:r?r.left+r.width/2:null,centerY:r?r.top+r.height/2:null,
    centerXPct:r?(r.left+r.width/2)/innerWidth*100:null,
    centerYPct:r?(r.top+r.height/2)/innerHeight*100:null,
    ndcY:crosshairNdcY(),
    viewportX:innerWidth/2,viewportY:innerHeight/2,
    visible:!!el&&getComputedStyle(el).display!=="none",
    hot:!!el&&el.classList.contains("hot"),
    aim:aim?{x:aim.x,y:aim.y,z:aim.z,kind:aim.kind,assist:aim.assist,autoAim:!!aim.autoAim,
      dist:aim.dist,target:aim.target?aim.target.type:null}:null
  };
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
  var atk=currentWeaponAttack()||[13,30,58];
  var dmg=atk[lv]*mult;
  fireProjectile({friendly:true,kind:"buster",x:m.x,y:m.y,z:m.z,
    vx:dx/l*speed,vy:dy/l*speed,vz:dz/l*speed,dmg:dmg,r:lv===2?1.15:lv===1?.8:.55,
    scale:lv===2?2.6:lv===1?1.7:1,target:null,homing:0, /* 準星直線射擊，唔 homing */
    pierce:lv===2,ja:ja,color:lv===2?0xffd83d:lv===1?0x19c8ff:0x1e9bff,
    coreColor:lv===2?0xfff6c9:0xffffff,life:1.8});
  SFX.shoot(lv);
  spawnParticles(m.x,m.y,m.z,lv===2?26:10,lv===2?0xffd83d:0x7dd7ff,4,.35,1,0,0);
  if(lv===2){G.shake=Math.max(G.shake,.22);screenFlash(.18)}
  P.vx-=Math.sin(P.ry)*(lv===2?3.2:lv===1?1.4:.5);
  P.vz-=Math.cos(P.ry)*(lv===2?3.2:lv===1?1.4:.5);
}
/* 揮劍硬值（自然）：每段前搖/揮擊/後搖總時長，地面原地唔郁、
   面向鎖定；後搖尾段（剩 <=.18s）㩒攻擊入緩衝，剩 .14s 接下一段；
   dash 後搖尾段取消。空中揮劍保留慣性、唔加移動輸入。 */
export var SABER_DUR=[.42,.42,.58];
export function trySaber(){
  if(G.mode!=="playing"||P.dead)return;
  if(P.saberT>0){ /* 硬值中：後搖尾段先入緩衝，太早㩒唔儲 */
    if(P.saberT<=.18&&ANIM.skillKind!=="lunge")P.saberBuffer=true;
    return;
  }
  if(P.saberCd>0)return;
  if(P.charging){P.charging=false;P.chargeT=0}
  var ja=isJustAttack(),mult=registerAttack(ja);
  var stage=P.saberStage;P.saberStage=(P.saberStage+1)%3;
  P.saberDur=SABER_DUR[stage];P.saberT=P.saberDur;P.attackAnimT=P.saberDur;
  P.saberCd=0;P.saberBuffer=false;P.saberAir=!P.grounded;ANIM.skillKind=null;
  P.ry=facingTarget();P.saberRy=P.ry;
  if(P.grounded){P.vx=0;P.vz=0} /* 地面原地揮，唔再 lunge 前衝 */
  spawnArc(P.x,P.y,P.z,P.ry,stage);
  SFX.saber(stage);
  var atk=currentWeaponAttack()||[19,21,32];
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
  if(G.testMode){P.we=P.maxWe;return true} /* 測試模式 WE 無限，技能隨便放睇動作 */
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
  /* 冰散跟準星：扇面中心 = 炮口→準星瞄準點，上下瞄一齊跟，
     扇面喺瞄準方向嘅水平切平面展開。 */
  var aim=aimPoint(),m=muzzlePos();
  var dir=new THREE.Vector3(aim.x-m.x,aim.y-m.y,aim.z-m.z).normalize();
  var right=new THREE.Vector3().crossVectors(dir,new THREE.Vector3(0,1,0));
  if(right.lengthSq()<1e-6)right.set(1,0,0);right.normalize();
  var up2=new THREE.Vector3().crossVectors(right,dir).normalize();
  for(var i=0;i<7;i++){
    var v=dir.clone().applyAxisAngle(up2,(i-3)*.13)
      .applyAxisAngle(right,rand(-.015,.035));
    var sp=30;
    fireProjectile({friendly:true,kind:"ice",x:m.x,y:m.y,z:m.z,
      vx:v.x*sp,vy:v.y*sp,vz:v.z*sp,
      dmg:11*mult,r:.65,scale:1.15,slow:3,ja:ja,life:1.1,color:0x8fe8ff});
  }
  SFX.ice();
  spawnParticles(m.x,m.y,m.z,24,0x8fe8ff,5,.5,1,2,1);
  updateHUD(true);
}
function castElec(sk){
  /* 電鏈跟準星：準星目標優先，其次準星錐形內最接近準星嗰隻，
     唔再自動揀最近敵人（準星指邊電邊）。 */
  var first=crosshairTarget(.22);
  if(!first||Math.hypot(first.x-P.x,first.z-P.z)>30){
    spawnDmgNum(P.x,P.y+2.9,P.z,"準星附近冇目標！","hurt",17);SFX.empty();return}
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
  P.ry=facingTarget();
  P.saberCd=.55;P.saberDur=.5;P.saberT=.5;P.attackAnimT=.5;P.saberStage=1;ANIM.skillKind="spin";
  P.saberRy=P.ry;P.saberAir=!P.grounded;if(P.grounded){P.vx=0;P.vz=0}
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
  spawnParticles(P.x,P.y+1.6,P.z,26,(currentWeaponItem()||{}).color||0x19e8ff,6,.45,1.1,0,0);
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
  P.saberCd=.5;P.saberDur=.4;P.saberT=.4;P.attackAnimT=.4;P.saberStage=0;ANIM.skillKind="lunge";P.saberRy=P.ry;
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
  if(P.saberT>0)return; /* 揮劍硬值期間唔換武器 */
  if(P.charging){P.charging=false;P.chargeT=0;P.chargeLv=0;mouseChargeHeld=false}
  var idx=switchPalette(dir||1);refreshHeroGear();
  var w=currentWeaponItem();
  SFX.ja();
  spawnDmgNum(P.x,P.y+3,P.z,"Palette "+(idx+1)+" ・ "+(w?w.name:""),"ice",19);
  spawnParticles(P.x,P.y+1.4,P.z,18,w?w.color:0xffffff,4,.45,1.1,0,1);
  updateHUD(true);
}
export function tryPaletteIndex(idx){
  if(G.mode!=="playing"&&G.mode!=="lobby")return;
  if(P.saberT>0)return;
  if(setActivePalette(idx)){refreshHeroGear();
    var w=currentWeaponItem();
    SFX.ja();
    spawnDmgNum(P.x,P.y+3,P.z,"Palette "+(idx+1)+" ・ "+(w?w.name:""),"ice",19);
    updateHUD(true);
  }
}
function applyConsumable(it){
  var parts=[];
  if(it.heal){P.hp=clamp(P.hp+it.heal,0,P.maxHp);parts.push("✚ +"+it.heal+" HP")}
  if(it.weRestore){P.we=clamp(P.we+it.weRestore,0,P.maxWe);
    parts.push("⚡ +"+it.weRestore+" WE")}
  if(!parts.length)parts.push(it.name);
  P.healT=.8;SFX.heal();
  spawnParticles(P.x,P.y+1.2,P.z,30,it.color||0x51ff8a,3,.8,1.1,-3,3.5);
  spawnDmgNum(P.x,P.y+3,P.z,parts.join(" ・ "),"ice",24);
  updateHUD(true);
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
    SFX.empty();spawnDmgNum(P.x,P.y+2.9,P.z,"冇貨喇！（大廳補品商店補充）","hurt",16);return;
  }
  /* 補品效果跟 catalog：heal 回 HP、weRestore 回 WE（能源膠囊）。
     對應資源全滿就唔消耗，唔好浪費。 */
  var def=EQUIPMENT_BY_ID[itemId];
  if(!def)return;
  if(def.heal&&P.hp>=P.maxHp){spawnDmgNum(P.x,P.y+2.9,P.z,"HP 全滿","ice",16);return}
  if(def.weRestore&&!def.heal&&P.we>=P.maxWe){
    spawnDmgNum(P.x,P.y+2.9,P.z,"WE 全滿","ice",16);return}
  var it=consumeItem(itemId);
  if(!it)return;
  applyConsumable(it);
}
export function tryHeal(){
  if(G.mode!=="playing"||P.dead)return;
  if(P.tanks<=0){SFX.empty();spawnDmgNum(P.x,P.y+2.9,P.z,"備用能源罐空！","hurt",16);return}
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
  /* 連擊緩衝：後搖尾段接下一段，唔使等硬值完全完 */
  if(P.saberBuffer&&P.saberT<=.14&&G.mode==="playing"&&!P.dead){
    P.saberBuffer=false;P.saberT=0;trySaber();
  }
  var mi=moveInput();
  var sin=Math.sin(G.camYaw),cos=Math.cos(G.camYaw);
  var wx=cos*mi.x+sin*mi.z, wz=-sin*mi.x+cos*mi.z;
  var speed=(P.charging?3.4:7.2)*P.speedMult;
  if(P.dashT>0){
    P.dashT-=dt;
    P.vx=P.dashDx*19;P.vz=P.dashDz*19;
    spawnGhost(P.x,P.y,P.z,P.ry);
    if(P.dashT<=0&&!REDUCED)$("speedlines").style.opacity=0;
  }else if(P.saberT>0&&ANIM.skillKind!=="lunge"){
    /* 揮劍硬值鎖移動：地面原地（速度清零），空中保留慣性唔加輸入 */
    if(P.grounded||!P.saberAir){P.vx=0;P.vz=0}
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
  }else if(LEVEL.active){
    levelPlayerClamp(); /* 地圖邊界 + 未開閘封鎖 + 窄橋護欄 */
  }else{
    P.x=clamp(P.x,-ARENA+.8,ARENA-.8);P.z=clamp(P.z,-ARENA+.8,ARENA-.8);
  }
  if(G.area==="lobby"){
    /* 大廳傢俬碰撞：圓（r=.55）對 AABB 推開，唔穿櫃台/終端/全息台/柱；
       跳到高過物件頂就唔擋（可以跳上櫃台邊）。行兩次解角位。 */
    for(var ci2=0;ci2<2;ci2++)lobbyColliders.forEach(function(c){
      if(P.y>c.h-.25)return;
      var nx=clamp(P.x,c.x0,c.x1),nz=clamp(P.z,c.z0,c.z1);
      var dx2=P.x-nx,dz2=P.z-nz,d2=Math.hypot(dx2,dz2);
      if(d2>=.55)return;
      if(d2>.001){P.x=nx+dx2/d2*.55;P.z=nz+dz2/d2*.55}
      else{ /* 中心入咗盒：由最淺出口試起，揀第一個出到界內兼清得開嘅，
               免推去牆邊夾住（櫃台北面/長椅西面嗰啲窄縫） */
        var exits=[
          {d:P.x-c.x0,x:c.x0-.55,z:P.z},{d:c.x1-P.x,x:c.x1+.55,z:P.z},
          {d:P.z-c.z0,x:P.x,z:c.z0-.55},{d:c.z1-P.z,x:P.x,z:c.z1+.55}
        ].sort(function(a,b){return a.d-b.d});
        for(var ei=0;ei<exits.length;ei++){
          var ex=clamp(exits[ei].x,-LOBBY_BOUNDS.x,LOBBY_BOUNDS.x);
          var ez=clamp(exits[ei].z,LOBBY_BOUNDS.zMin,LOBBY_BOUNDS.zMax);
          var qx=clamp(ex,c.x0,c.x1),qz=clamp(ez,c.z0,c.z1);
          if(Math.hypot(ex-qx,ez-qz)>=.54||ei===exits.length-1){P.x=ex;P.z=ez;break}
        }
      }
    });
    P.x=clamp(P.x,-LOBBY_BOUNDS.x,LOBBY_BOUNDS.x);
    P.z=clamp(P.z,LOBBY_BOUNDS.zMin,LOBBY_BOUNDS.zMax);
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
  if(P.saberT>0&&ANIM.skillKind!=="lunge")wantRy=P.saberRy; /* 揮劍面向鎖定 */
  else if(P.charging||P.attackAnimT>0||(G.autoAim&&G.autoAimTarget))wantRy=facingTarget();
  else if(mi.len>.15&&P.dashT<=0)wantRy=Math.atan2(wx,wz);
  if(wantRy!==null)P.ry+=angDiff(wantRy,P.ry)*Math.min(1,dt*16);
  if(P.saberT>0&&ANIM.skillKind!=="lunge")P.ry=P.saberRy;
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
  /* WE slow regen when idle-ish；測試模式 WE 長滿 */
  P.we=G.testMode?P.maxWe:clamp(P.we+dt*1.6,0,P.maxWe);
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
/* ================= 動作系統（流暢化） =================
   分層 pose 目標 + 指數阻尼混合，唔再分支硬切：
   基礎層（待機呼吸/跑步真人相位/空中）→ 落地吸收 → Dash/滑步
   → 受傷踉蹌 → 瞄準後座 → 揮劍/技能（蓄勢→斬→收勢）。
   每層只寫目標角度，最後統一阻尼套用到骨架節點，
   狀態之間自動過渡。判定時機/數值/速度完全唔郁，純表現。
   方向約定同舊版：forward=+Z，arm rotation.x=-90° 手臂正前方，
   elbow/knee rotation.x 正值向後屈（膝）/ 負值向前屈（肘）。 */
export var ANIM={
  moveW:0,airW:0,dashW:0,aimW:0,saberW:0,chargeW:0,
  landT:0,landStr:0,skidT:0,recoilT:0,recoilStr:0,hurtPulse:0,
  jumpT:9,skillKind:null,skillT:0,
  prevGrounded:true,prevVy:0,prevDashT:0,prevHurtT:0,prevAttackT:0,prevSaberT:0,
  prevSpeed:0,accelSm:0
};
function damp(cur,target,rate,dt){return cur+(target-cur)*(1-Math.exp(-rate*dt))}
function sstep(a,b,x){var t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
function easeOut(x){return 1-Math.pow(1-clamp(x,0,1),3)}
export function animateHero(dt,hSpeed,moveLen){
  /* GLB Hunter 已載入：動作交俾 AnimationMixer 狀態混合
     （glbHunter.ts），程序 pose 唔行；未載入/冇 GLB 照舊程序版。
     dt 已經俾 loop 按慢動作 x0.3 / hitstop 縮放，mixer 一齊慢。 */
  /* 炮口跟準星高低/左右微調：瞄準方向 = 炮口→準星瞄準點，
     換算成相對角色面向嘅 yaw 偏移 + pitch 俾 GLB 瞄準層。 */
  var aimYawOff=0,aimPitch=0;
  if(P.charging||(P.attackAnimT>0&&P.saberT<=0)){
    var ap=aimPoint(),mp=muzzlePos();
    var adx=ap.x-mp.x,ady=ap.y-mp.y,adz=ap.z-mp.z;
    aimYawOff=angDiff(Math.atan2(adx,adz),P.ry);
    aimPitch=Math.atan2(ady,Math.hypot(adx,adz));
  }
  if(updateGlbHero(dt,{dead:P.dead,dashT:P.dashT,saberT:P.saberT,
      saberStage:P.saberStage,skillKind:ANIM.skillKind,
      attackAnimT:P.attackAnimT,charging:P.charging,chargeLv:P.chargeLv,hurtT:P.hurtT,
      grounded:P.grounded,vy:P.vy,hSpeed:hSpeed||0,
      saberActive:currentWeaponType()==="saber",
      aimYawOff:aimYawOff,aimPitch:aimPitch}))return;
  var r=hero.refs,t=G.animTime; /* animTime 跟遊戲時間倍率行，慢動作連待機呼吸一齊慢 */
  dt=clamp(dt,0,.05); /* 首幀 rAF timestamp 可能細過 performance.now，負 dt 會令指數阻尼爆炸 */
  var A=ANIM;
  /* ---- 事件偵測（起跳/落地/Dash 結束/受傷/開火後座） ---- */
  if(A.prevGrounded&&!P.grounded&&P.vy>2)A.jumpT=0; else A.jumpT+=dt;
  if(!A.prevGrounded&&P.grounded&&A.prevVy<-2.5){
    A.landT=.38;A.landStr=clamp(-A.prevVy/11,.35,1);
  }
  if(A.prevDashT>0&&P.dashT<=0)A.skidT=.3;
  if(P.hurtT>A.prevHurtT+.01)A.hurtPulse=1;
  if(P.attackAnimT>A.prevAttackT+.01&&P.saberT<=0){
    A.recoilT=.22;A.recoilStr=P.attackAnimT>.42?1:.65;
  }
  if(P.saberT>A.prevSaberT+.01)A.skillT=0; else A.skillT+=dt;
  A.prevGrounded=P.grounded;A.prevVy=P.vy;A.prevDashT=P.dashT;
  A.prevHurtT=P.hurtT;A.prevAttackT=P.attackAnimT;A.prevSaberT=P.saberT;
  A.landT=Math.max(0,A.landT-dt);A.skidT=Math.max(0,A.skidT-dt);
  A.recoilT=Math.max(0,A.recoilT-dt);
  A.hurtPulse=Math.max(0,A.hurtPulse-dt*2.6);
  /* ---- 權重（狀態混合，起步/停步/入空/出 Dash 都唔硬切） ---- */
  var speedNorm=clamp(hSpeed/7.2,0,1.15);
  var moveTarget=P.grounded?clamp(hSpeed/2.4,0,1):0;
  A.moveW=damp(A.moveW,moveTarget,moveTarget>A.moveW?6.5:8.5,dt);
  A.airW=damp(A.airW,P.grounded?0:1,P.grounded?16:7,dt);
  A.dashW=damp(A.dashW,P.dashT>0?1:0,P.dashT>0?16:6,dt);
  var aiming=P.charging||(P.attackAnimT>0&&P.saberT<=0);
  A.aimW=damp(A.aimW,aiming?1:0,aiming?7:7,dt);
  A.chargeW=damp(A.chargeW,P.charging?1:0,P.charging?8:10,dt);
  A.saberW=damp(A.saberW,P.saberT>0?1:0,P.saberT>0?17:7.5,dt);
  var accel=(hSpeed-A.prevSpeed)/Math.max(dt,.001);A.prevSpeed=hSpeed;
  A.accelSm=damp(A.accelSm,clamp(accel,-14,14),6,dt);
  /* 跑步相位：頻率跟速度，停步時幅度收細唔跳相位 */
  if(P.grounded&&hSpeed>.4)P.runPhase+=dt*(3.4+hSpeed*1.02);
  var ph=P.runPhase,sinP=Math.sin(ph),cosP=Math.cos(ph);
  var mw=A.moveW,aw=A.airW;
  /* 移動方向相對面向：前進擺腿、後退反向、橫移側傾 */
  var fwdV=P.vx*Math.sin(P.ry)+P.vz*Math.cos(P.ry);
  var sideV=P.vx*Math.cos(P.ry)-P.vz*Math.sin(P.ry);
  var fwdN=clamp(fwdV/7.2,-1,1),sideN=clamp(sideV/7.2,-1,1);
  var swing=.68*mw*clamp(fwdN*1.6,-1,1);
  var legSwingL=sinP*swing,legSwingR=-sinP*swing;
  /* ---- 目標 pose（預設待機） ---- */
  var breathe=Math.sin(t*1.9),idleW=(1-mw)*(1-aw);
  var pose={
    hipsX:Math.sin(t*.55)*.035*idleW,hipsY:1.58,hipsZ:0,
    hipsRx:0,hipsRy:0,hipsRz:Math.sin(t*.55)*.02*idleW,
    spineRx:.03+breathe*.012*idleW,spineRy:0,spineRz:0,
    chestRx:.05+breathe*.02*idleW,chestRy:0,chestRz:0,
    headRx:-.03,headRy:Math.sin(t*.6)*.1*idleW,headRz:0,
    armLx:Math.sin(t*1.9+1)*.05*idleW,armLz:.13,elLx:-.32-breathe*.03*idleW,wrLx:0,
    armRx:Math.sin(t*1.9)*.05*idleW,armRz:-.13,elRx:-.32-breathe*.03*idleW,wrRx:0,
    legLx:-.04,legLz:-.03,kneeLx:.07,ankleLx:-.02,
    legRx:.04,legRz:.03,kneeRx:.07,ankleRx:-.07
  };
  /* ---- 跑步層（真人相位：對側擺臂、軀幹反扭、重心轉移） ---- */
  if(mw>.003){
    var bob=.062*(.5-.5*Math.cos(2*ph))*mw;
    pose.hipsY+=bob;
    pose.hipsX+=sinP*.075*mw;                 /* 重心左右轉移 */
    pose.hipsRy=sinP*.13*mw;                  /* 骨盆扭轉 */
    pose.hipsRz=-sinP*.055*mw;
    var lean=(.07+.17*speedNorm+clamp(A.accelSm,-8,8)*.008)*mw;
    pose.spineRx+=lean*.45;pose.chestRx+=lean*.65;
    pose.chestRy=-sinP*.2*mw;                 /* 肩膊同骨盆反向扭 */
    pose.chestRz=sinP*.04*mw-sideN*.16*mw;    /* 橫移側傾 */
    pose.headRx+=-lean*.55;                   /* 頭穩定望前 */
    pose.headRy+=-pose.chestRy*.45;
    pose.legLx=legSwingL-.02;pose.legRx=legSwingR+.02;
    /* 膝：擺腿前送嗰陣屈得最勁（cos 相位），支撐期微屈吸收 */
    pose.kneeLx=.09+mw*(.86*Math.pow(Math.max(0,cosP),1.2)+.2*Math.pow(Math.max(0,sinP),3));
    pose.kneeRx=.09+mw*(.86*Math.pow(Math.max(0,-cosP),1.2)+.2*Math.pow(Math.max(0,-sinP),3));
    /* 踝：補償腿+膝傾角令鞋底平貼，加踵→趾滾動同蹬地 */
    var rollL=.18*Math.pow(Math.max(0,Math.sin(ph-1.15)),2)-.16*Math.pow(Math.max(0,Math.sin(ph+.5)),2);
    var rollR=.18*Math.pow(Math.max(0,Math.sin(ph+Math.PI-1.15)),2)-.16*Math.pow(Math.max(0,Math.sin(ph+Math.PI+.5)),2);
    pose.ankleLx=-(pose.legLx+pose.kneeLx)*.65+rollL*mw;
    pose.ankleRx=-(pose.legRx+pose.kneeRx)*.65+rollR*mw;
    /* 手臂同對側腿同相（左臂跟右腿），肘泵動 */
    pose.armLx=-sinP*.62*mw*clamp(fwdN*1.6,-1,1);
    pose.armRx=sinP*.62*mw*clamp(fwdN*1.6,-1,1);
    pose.elLx=-.55-.4*Math.max(0,-sinP)*mw;
    pose.elRx=-.55-.4*Math.max(0,sinP)*mw;
    pose.armLz=.13+.05*mw;pose.armRz=-.13-.05*mw;
  }
  /* ---- 空中層（起跳伸展→收腿→下落伸腿準備落地） ---- */
  if(aw>.003){
    var vyN=clamp(P.vy/8.8,-1,1);
    var take=sstep(0,.14,A.jumpT)*(1-sstep(.14,.34,A.jumpT)); /* 起跳伸展 */
    var airPose={
      hipsY:1.58+.05*take,hipsRx:.06,hipsRy:sinP*.05,hipsRz:0,hipsX:0,hipsZ:0,
      spineRx:.1+vyN*.06,chestRx:.14+vyN*.08,chestRy:-sinP*.08,chestRz:sideN*-.1,
      headRx:-.12,headRy:0,headRz:0,
      legLx:-.55-.35*Math.max(0,vyN)+.3*Math.max(0,-vyN),
      legRx:.3-.2*Math.max(0,vyN)-.05*Math.max(0,-vyN),
      kneeLx:.35+.75*Math.max(0,vyN)+.15*Math.max(0,-vyN),
      kneeRx:.5+.45*Math.max(0,vyN)+.1*Math.max(0,-vyN),
      ankleLx:.3*Math.max(0,vyN)-.3*Math.max(0,-vyN),ankleRx:.38*Math.max(0,vyN)-.35*Math.max(0,-vyN), /* 上升腳尖向下，下落放平準備落地 */
      armLx:-.5-.5*Math.max(0,vyN),armLz:.55,elLx:-.45,wrLx:0,
      armRx:.35-.3*Math.max(0,vyN),armRz:-.55,elRx:-.4,wrRx:0,
      legLz:-.06,legRz:.06,spineRy:0,spineRz:0
    };
    mixPose(pose,airPose,aw);
  }
  /* ---- 落地吸收 ---- */
  if(A.landT>0){
    var lp=1-A.landT/.38,lk=Math.pow(Math.sin(Math.min(lp*1.12,1)*Math.PI),.75)*A.landStr;
    pose.hipsY-=.03*lk;pose.kneeLx+=.3*lk;pose.kneeRx+=.3*lk;
    pose.legLx-=.22*lk;pose.legRx+=.14*lk;
    pose.ankleLx-=.18*lk;pose.ankleRx-=.18*lk;
    pose.spineRx+=.16*lk;pose.chestRx+=.24*lk;pose.headRx+=.1*lk;
    pose.armLx+=.45*lk;pose.armRx+=.45*lk;     /* 手臂向下平衡 */
    pose.armLz+=.18*lk;pose.armRz-=.18*lk;
  }
  /* ---- Dash（前傾拉長）+ 收尾滑步 ---- */
  if(A.dashW>.003){
    var dw=A.dashW;
    pose.chestRx+=.42*dw;pose.spineRx+=.2*dw;pose.headRx-=.34*dw;
    pose.hipsY-=.045*dw;pose.hipsZ-=.08*dw;
    pose.legLx=lerp(pose.legLx,-.7,dw);pose.kneeLx=lerp(pose.kneeLx,.8,dw);
    pose.legRx=lerp(pose.legRx,.45,dw);pose.kneeRx=lerp(pose.kneeRx,.12,dw);
    pose.ankleLx=lerp(pose.ankleLx,-.25,dw);pose.ankleRx=lerp(pose.ankleRx,.15,dw);
    pose.armLx=lerp(pose.armLx,.75,dw);pose.armRx=lerp(pose.armRx,.75,dw);
    pose.elLx=lerp(pose.elLx,-.15,dw);pose.elRx=lerp(pose.elRx,-.15,dw);
  }
  if(A.skidT>0&&P.grounded){
    var sk=Math.sin((1-A.skidT/.3)*Math.PI);
    pose.chestRx-=.14*sk;pose.hipsY-=.05*sk;
    pose.legLx-=.35*sk;pose.kneeLx+=.4*sk;pose.armLx-=.3*sk;pose.armRx-=.3*sk;
  }
  /* ---- 受傷後仰踉蹌 ---- */
  var hurtW=Math.max(A.hurtPulse,sstep(0,.4,P.hurtT)*.7);
  if(hurtW>.003){
    pose.chestRx-=.34*hurtW;pose.spineRx-=.16*hurtW;pose.headRx+=.34*hurtW;
    pose.hipsY-=.06*hurtW;pose.hipsZ-=.1*hurtW;pose.hipsRy+=.18*hurtW;
    pose.armLx-=.55*hurtW;pose.armRx-=.4*hurtW;
    pose.armLz+=.4*hurtW;pose.armRz-=.4*hurtW;
    pose.legRx+=.4*hurtW;pose.kneeRx+=.45*hurtW; /* 後腳撐地 */
  }
  /* ---- 瞄準/蓄力/後座（右臂手炮） ---- */
  if(A.aimW>.003){
    var recoil=A.recoilT>0?Math.sin((A.recoilT/.22)*Math.PI)*A.recoilStr:0;
    var tremor=P.charging&&P.chargeLv===2?Math.sin(t*47)*.012:0;
    var aimArmX=-Math.PI/2-clamp(aimPitch,-.6,.7)-.16*recoil+tremor; /* 跟準星上下瞄 */
    pose.armRx=lerp(pose.armRx,aimArmX,A.aimW);
    pose.armRz=lerp(pose.armRz,-.05,A.aimW);
    pose.elRx=lerp(pose.elRx,-.06-.3*recoil,A.aimW); /* 肘吸收後座 */
    pose.wrRx=lerp(pose.wrRx,-.22*recoil,A.aimW);
    pose.chestRy=lerp(pose.chestRy,-.28-.12*recoil,A.aimW); /* 側身持炮 */
    pose.chestRx+=.06*A.aimW-.1*recoil;
    pose.headRy=lerp(pose.headRy,.18,A.aimW);
    pose.hipsZ-=.07*recoil;pose.hipsY-=.03*A.chargeW;
    pose.legLz-=.07*A.chargeW;pose.legRz+=.07*A.chargeW;     /* 蓄力企穩 */
    pose.kneeLx+=.16*A.chargeW;pose.kneeRx+=.16*A.chargeW;
    if(P.saberT<=0){ /* 左臂反向平衡，唔好同炮臂同相 */
      pose.armLx=lerp(pose.armLx,.38+.2*recoil,A.aimW*.8);
      pose.elLx=lerp(pose.elLx,-.7,A.aimW*.8);
    }
  }
  /* ---- 揮劍/光劍技能（蓄勢→加速斬→收勢回彈） ---- */
  if(A.saberW>.003){
    var sp=saberPose();
    mixPose(pose,sp,A.saberW);
  }
  /* ---- 統一阻尼套用（關節唔同速率：軀幹慢、肢端快） ---- */
  var R={hips:17,spine:15,chest:15+A.saberW*17,head:13,arm:21+A.saberW*15,el:23,wr:25,leg:22,knee:18,ankle:16};
  r.hips.position.x=damp(r.hips.position.x,pose.hipsX,R.hips,dt);
  r.hips.position.y=damp(r.hips.position.y,pose.hipsY,R.hips,dt);
  r.hips.position.z=damp(r.hips.position.z,pose.hipsZ,R.hips,dt);
  r.hips.rotation.x=damp(r.hips.rotation.x,pose.hipsRx,R.hips,dt);
  r.hips.rotation.y=damp(r.hips.rotation.y,pose.hipsRy,R.hips,dt);
  r.hips.rotation.z=damp(r.hips.rotation.z,pose.hipsRz,R.hips,dt);
  r.spine.rotation.x=damp(r.spine.rotation.x,pose.spineRx,R.spine,dt);
  r.spine.rotation.y=damp(r.spine.rotation.y,pose.spineRy,R.spine,dt);
  r.spine.rotation.z=damp(r.spine.rotation.z,pose.spineRz,R.spine,dt);
  r.chest.rotation.x=damp(r.chest.rotation.x,pose.chestRx,R.chest,dt);
  r.chest.rotation.y=damp(r.chest.rotation.y,pose.chestRy,R.chest,dt);
  r.chest.rotation.z=damp(r.chest.rotation.z,pose.chestRz,R.chest,dt);
  r.head.rotation.x=damp(r.head.rotation.x,pose.headRx,R.head,dt);
  r.head.rotation.y=damp(r.head.rotation.y,pose.headRy,R.head,dt);
  r.head.rotation.z=damp(r.head.rotation.z,pose.headRz,R.head,dt);
  r.armL.rotation.x=damp(r.armL.rotation.x,pose.armLx,R.arm,dt);
  r.armL.rotation.z=damp(r.armL.rotation.z,pose.armLz,R.arm,dt);
  r.armR.rotation.x=damp(r.armR.rotation.x,pose.armRx,R.arm,dt);
  r.armR.rotation.z=damp(r.armR.rotation.z,pose.armRz,R.arm,dt);
  r.elL.rotation.x=damp(r.elL.rotation.x,pose.elLx,R.el,dt);
  r.elR.rotation.x=damp(r.elR.rotation.x,pose.elRx,R.el,dt);
  r.wristL.rotation.x=damp(r.wristL.rotation.x,pose.wrLx,R.wr,dt);
  r.wristR.rotation.x=damp(r.wristR.rotation.x,pose.wrRx,R.wr,dt);
  r.legL.rotation.x=damp(r.legL.rotation.x,pose.legLx,R.leg,dt);
  r.legL.rotation.z=damp(r.legL.rotation.z,pose.legLz,R.leg,dt);
  r.legR.rotation.x=damp(r.legR.rotation.x,pose.legRx,R.leg,dt);
  r.legR.rotation.z=damp(r.legR.rotation.z,pose.legRz,R.leg,dt);
  r.kneeL.rotation.x=damp(r.kneeL.rotation.x,pose.kneeLx,R.knee,dt);
  r.kneeR.rotation.x=damp(r.kneeR.rotation.x,pose.kneeRx,R.knee,dt);
  r.ankleL.rotation.x=damp(r.ankleL.rotation.x,pose.ankleLx,R.ankle,dt);
  r.ankleR.rotation.x=damp(r.ankleR.rotation.x,pose.ankleRx,R.ankle,dt);
  if(A.saberW>.01){
    /* 揮劍曲線本身平滑，直接套用混合 pose，唔經阻尼滯後，
       斬擊中心劍刃先對得正前方；saberW 衰減嗰陣 pose 已經
       混返去移動層，切返阻尼唔會跳 */
    r.chest.rotation.y=pose.chestRy;r.spine.rotation.y=pose.spineRy;
    r.hips.rotation.y=pose.hipsRy;
    r.armL.rotation.x=pose.armLx;r.armL.rotation.z=pose.armLz;
    r.elL.rotation.x=pose.elLx;r.wristL.rotation.x=pose.wrLx;
  }
  /* 接地保護：姿勢過渡中途最低腳點低過地面就成個人抬返貼地，
     唔沉唔浮；跳起（唔 grounded）唔介入 */
  if(P.grounded){
    hero.grp.position.set(P.x,P.y,P.z);hero.grp.rotation.y=P.ry;
    hero.grp.updateMatrixWorld(true);
    var footMin=Infinity;
    [r.ankleL,r.ankleR].forEach(function(ankle){
      ankle.traverse(function(o){
        if(!o.isMesh)return;
        /* 唔理 visible：受傷閃爍嗰陣 hero.grp.visible=false，
           跳過量度會令腳沉入地、閃返出嚟嗰幀先突然抬起 */
        var vis=true,par=o;
        while(par&&par!==hero.grp){if(par.visible===false){vis=false;break}par=par.parent}
        if(!vis)return;
        if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
        var bb=o.geometry.boundingBox,m=o.matrixWorld.elements;
        [bb.min.x,bb.max.x].forEach(function(x){
        [bb.min.y,bb.max.y].forEach(function(y){
        [bb.min.z,bb.max.z].forEach(function(z){
          var wy=m[1]*x+m[5]*y+m[9]*z+m[13]-hero.grp.position.y;
          if(wy<footMin)footMin=wy;
        })})});
      });
    });
    if(footMin<0)r.hips.position.y+=Math.min(-footMin,.3);
  }
}
function mixPose(dst,src,w){
  for(var k in src){if(dst[k]!==undefined)dst[k]=lerp(dst[k],src[k],w)}
}
/* 揮劍 pose 關鍵幀：prog 0..1（saberT .34s，判定喺起手即時，
   同舊版一致）。每段：0-.2 蓄勢反向、.2-.55 加速斬過中心、
   .55-1 收勢 overshoot 回彈。斬擊中心（prog≈.38）arm/chest
   角度同舊版對齊（armX≈-1.25、chestY≈0），斬弧唔使改。 */
function saberPose(){
  var prog=clamp(1-P.saberT/(P.saberDur||.42),0,1);
  var st=(P.saberStage+2)%3;
  var wind=sstep(0,.15,prog),slash=sstep(.15,.63,prog),follow=sstep(.63,1,prog);
  var p={};
  if(ANIM.skillKind==="spin"){
    /* 迴旋斬：成身轉一圈，臂水平伸直，尾段收返 */
    var turn=sstep(0,1,prog)*Math.PI*2;
    p.hipsRy=turn>Math.PI?turn-Math.PI*2:turn; /* wrap：收尾唔好倒轉返嚟 */p.chestRy=.35*Math.sin(prog*Math.PI);
    p.armLx=-1.45;p.armLz=.5;p.elLx=-.05;p.wrLx=0;
    p.armRx=.6;p.armRz=-.7;p.elRx=-.3;p.wrRx=0;
    p.chestRx=.22;p.spineRx=.12;p.headRy=-.3;p.headRx=0;
    p.hipsY=1.58-.07*Math.sin(prog*Math.PI);
    p.legLx=-.3;p.legRx=.3;p.kneeLx=.45;p.kneeRx=.45;
    p.ankleLx=-.1;p.ankleRx=-.1;
    return p;
  }
  if(ANIM.skillKind==="lunge"||st===2){
    /* 豎劈/突進斬：舉劍過頭蓄勢 → 向下劈 → 收勢前傾 */
    var armX=prog<.15?lerp(-.8,-2.5,wind)
      :prog<.63?lerp(-2.5,-.7,slash*slash*(3-2*slash))
      :lerp(-.7,-.95,Math.sin(follow*Math.PI)*.7);
    p.armLx=armX;p.armLz=.08;
    p.elLx=prog<.15?lerp(-.5,-.9,wind):lerp(-.9,-.05,slash);
    p.wrLx=-.35*Math.sin(prog*Math.PI);
    p.chestRy=prog<.15?lerp(.55,.15,wind):lerp(.15,-.2,slash);
    p.chestRx=prog<.15?lerp(.05,-.18,wind):lerp(-.18,.42,slash)+.08*Math.sin(follow*Math.PI);
    p.spineRx=p.chestRx*.5;p.headRx=-p.chestRx*.5;p.headRy=0;
    p.hipsY=1.58+(prog<.15?.03*wind:-.09*slash);
    p.hipsRy=p.chestRy*.45;p.hipsZ=.1*slash;
    p.legLx=lerp(-.1,-.55,slash);p.legRx=lerp(.1,.45,slash);
    p.kneeLx=lerp(.15,.65,slash);p.kneeRx=lerp(.15,.3,slash);
    p.ankleLx=-.15;p.ankleRx=.25*slash;
    p.armRx=lerp(.2,.75,slash);p.armRz=-.35;p.elRx=-.5;p.wrRx=0;
    return p;
  }
  /* 水平斬 stage 0/1：dir 決定方向，軀幹扭轉帶動手臂 */
  var dir=st===0?1:-1;
  var chestY=prog<.15?dir*lerp(.35,.7,wind)
    :prog<.63?dir*lerp(.7,-.68,slash*slash*(3-2*slash))
    :dir*lerp(-.68,-.4,Math.sin(follow*Math.PI*.5));
  p.chestRy=chestY;p.spineRy=chestY*.4;p.hipsRy=chestY*.38;
  p.armLx=prog<.15?lerp(-.7,-1.05,wind)
    :prog<.63?lerp(-1.05,-1.3,Math.sin(slash*Math.PI))
    :lerp(-1.3,-.85,follow);
  p.armLz=dir*.06;
  p.elLx=prog<.15?lerp(-.7,-1.05,wind):lerp(-1.05,-.04,slash)+.25*follow;
  p.wrLx=dir*-.3*Math.sin(prog*Math.PI);
  p.chestRx=.16+.14*Math.sin(prog*Math.PI);p.spineRx=.08;
  p.headRy=-chestY*.35;p.headRx=-.05;
  p.hipsY=1.58-.06*Math.sin(prog*Math.PI);
  p.hipsZ=.06*slash;
  /* 步法：前腳踏入、後腳蹬，隨斬擊方向換邊 */
  p.legLx=dir>0?lerp(-.1,-.5,slash):lerp(.1,.4,slash);
  p.legRx=dir>0?lerp(.1,.42,slash):lerp(-.1,-.48,slash);
  p.kneeLx=dir>0?lerp(.15,.6,slash):lerp(.15,.28,slash);
  p.kneeRx=dir>0?lerp(.15,.28,slash):lerp(.15,.58,slash);
  p.ankleLx=-.12;p.ankleRx=-.12;
  p.armRx=lerp(-.2,.55,slash);p.armRz=-.4;p.elRx=-.65;p.wrRx=0;
  return p;
}
export function updateLock(dt){
  /* 準星指示：準星直接/吸附打中邊隻，邊隻有黃菱形 + 地面圈，
     準星變黃（hot）。手掣按住 L2 自動瞄準期間改鎖定目標，
     菱形/地面圈/準星一樣提示（cross 加 autoaim class）。 */
  updateAutoAim(dt);
  var aim=aimPoint(),best=aim.target;
  G.lockTarget=best;
  var cross=$("cross");
  if(cross){cross.classList.toggle("hot",!!best);
    cross.classList.toggle("autoaim",!!(G.autoAim&&G.autoAimTarget))}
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
