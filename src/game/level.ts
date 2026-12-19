// @ts-nocheck
/* ================= 模組區塊關卡系統（形狀 + 路線拼接） =================
   地圖由區塊組合而成：出發區（固定形狀、零怪物、閘門一開始
   開住）+ 中段區塊（種子隨機抽取 / 排序，唔重複）+ 精英守門區
   （固定）+ Boss 區（固定最後）。遊戲內唔提供走法提示；小地圖
   只畫玩家實際到達過嘅區域，未到達區域完全唔顯示。

   區塊唔係全部正方形直線拼接：
   - 每款區塊有自己形狀（寬/窄長方形、L 形凹位、T 形分支、
     環形中央島、斜向階梯通道、錯位出口），registry 記錄
     shape / canTurn / 敵人配比。
   - 路線規劃器（planLevel）用種子揀 2–3 個中段區塊做轉彎區
     （L 形轉左/轉右），成條路線方向會變（例如北→東→北→西），
     每次種子連路線形狀都唔同；拼接時逐個區塊 footprint 做
     重疊檢查，撞到就換轉彎位/方向重試，保證唔自相重疊、
     出口接得上、Boss 區最後。
   - 區塊本地座標：u = 左右（入口方向右手邊為正），
     v = 由入口向前距離。footprint 係一組矩形 [u0,v0,u1,v1] 聯集，
     玩家/敵人邊界、牆身、閘門全部跟呢組矩形同出口方向行。

   加新區塊：喺 SECTION_DEFS 加一筆（id / 名稱 / shape /
   layout / mix / 爆桶數），再喺 buildLayout 加佈局分支；
   中段抽取池自動包含佢。shape 模板喺 shapeFor() 加。
   兩關共用系統：主題色由 quest.map.theme 揀，Boss 弱點掉落不變。 */
import * as THREE from 'three';
import { arenaGroup, barrels, obstacles, resetArenaObstacles, spawnBarrels } from './arena';
import { SFX } from './audio';
import { showBanner, spawnDmgNum, spawnParticles } from './fx';
import { updateHUD } from './hud';
import { box, cyl, glowMat, gradientMap, part, scene, sph, toon } from './scene';
import { G, P, currentQuest, enemies, spawnEnemy } from './state';
import { $, clamp } from './util';

export var SECTION_DEFS=[
  {id:"start",name:"出發區",role:"start",layout:"start",shape:"startFixed",
   canTurn:false,mix:[0,0,0],minHeavy:0,barrels:1},
  {id:"open",name:"開闊交戰區",role:"mid",layout:"open",shape:"wideOffset",
   canTurn:true,mix:[.55,.3,.15],minHeavy:0,barrels:2},
  {id:"cover",name:"掩體走廊",role:"mid",layout:"cover",shape:"lAlcove",
   canTurn:true,mix:[.6,.15,.25],minHeavy:1,barrels:1},
  {id:"turret",name:"炮台陣地",role:"mid",layout:"turret",shape:"tBranch",
   canTurn:true,mix:[.25,.15,.6],minHeavy:2,barrels:2},
  {id:"swarm",name:"蜂群空域",role:"mid",layout:"swarm",shape:"ring",
   canTurn:true,mix:[.2,.7,.1],minHeavy:0,barrels:1},
  {id:"depot",name:"爆桶倉庫",role:"mid",layout:"depot",shape:"longOffset",
   canTurn:true,mix:[.6,.25,.15],minHeavy:0,barrels:6},
  {id:"bridge",name:"窄橋通道",role:"mid",layout:"bridge",shape:"narrow",
   canTurn:false,mix:[.45,.45,.1],minHeavy:0,barrels:2},
  {id:"crossfire",name:"交叉火力區",role:"mid",layout:"crossfire",shape:"diagonal",
   canTurn:true,mix:[.35,.3,.35],minHeavy:1,barrels:2},
  {id:"elite",name:"精英守門區",role:"elite",layout:"elite",shape:"tElite",
   canTurn:true,mix:[.4,.2,.4],minHeavy:2,barrels:2},
  {id:"boss",name:"決戰區",role:"boss",layout:"boss",shape:"bossWide",
   canTurn:false,mix:[0,0,0],minHeavy:0,barrels:3}
];
export var SECTION_BY_ID={};
SECTION_DEFS.forEach(function(d){SECTION_BY_ID[d.id]=d});
export var MID_DRAW=4;
export var LEVEL_X_HALF=21;      /* 相容舊 hooks：約最闊區塊半闊 */
export var MAX_ALIVE=8;          /* 同時存活敵人上限（其餘排隊生成） */
var TIER_COUNT=[0,6,7,8,9,10];  /* 出發區零怪；難度由第二區 6 隻逐區升到精英區 10 隻 */

/* 方向：0 北 1 東 2 南 3 西；forward / right 單位向量 */
export var DIRS=[{x:0,z:-1,name:"北",arrow:"↑"},{x:1,z:0,name:"東",arrow:"→"},
  {x:0,z:1,name:"南",arrow:"↓"},{x:-1,z:0,name:"西",arrow:"←"}];
function dirRight(h){var f=DIRS[h];return{x:-f.z,z:f.x}}
function dirTheta(h){var f=DIRS[h];return Math.atan2(-f.x,-f.z)}

/* ---------- 形狀模板 ----------
   rects: [u0,v0,u1,v1] 聯集；entryU/exitU 出口橫向位置；
   exitV 出口前進距離；exitTurn -1 左轉 0 直行 +1 右轉；
   portalWidth 出口閘闊；mainWidth 佈局橫向縮放基準。 */
function shapeFor(def,kind,mirror){
  var s=mirror<0?-1:1;
  switch(kind){
    case "startFixed":return{kind:kind,name:"固定出發區",rects:[[-18,0,18,40]],
      entryU:0,exitU:0,exitV:40,exitTurn:0,portalWidth:28,mainWidth:36,depth:40};
    case "bossWide":return{kind:kind,name:"寬決戰場",rects:[[-21,0,21,54]],
      entryU:0,exitU:0,exitV:54,exitTurn:0,portalWidth:0,mainWidth:42,depth:54};
    case "wideOffset":return{kind:kind,name:"寬區錯位出口",rects:[[-21,0,21,44]],
      entryU:-9*s,exitU:9*s,exitV:44,exitTurn:0,portalWidth:26,mainWidth:42,depth:44};
    case "lAlcove":return{kind:kind,name:"L形凹位",rects:[[-13,0,13,46],
      s>0?[13,26,25,46]:[-25,26,-13,46]],
      entryU:0,exitU:0,exitV:46,exitTurn:0,portalWidth:22,mainWidth:26,depth:46};
    case "tBranch":return{kind:kind,name:"T形分支",rects:[[-13,0,13,46],[-22,32,22,46]],
      entryU:0,exitU:13*s,exitV:46,exitTurn:0,portalWidth:22,mainWidth:26,depth:46};
    case "tElite":return{kind:kind,name:"T形守門",rects:[[-15,0,15,46],[-23,30,23,46]],
      entryU:0,exitU:14*s,exitV:46,exitTurn:0,portalWidth:24,mainWidth:30,depth:46};
    case "ring":return{kind:kind,name:"環形繞島",rects:[[-20,0,20,46]],
      entryU:0,exitU:0,exitV:46,exitTurn:0,portalWidth:26,mainWidth:40,depth:46};
    case "longOffset":return{kind:kind,name:"窄長錯位",rects:[[-15,0,15,52]],
      entryU:-6*s,exitU:6*s,exitV:52,exitTurn:0,portalWidth:22,mainWidth:30,depth:52};
    case "narrow":return{kind:kind,name:"窄長通道",rects:[[-11,0,11,56]],
      entryU:0,exitU:0,exitV:56,exitTurn:0,portalWidth:18,mainWidth:22,depth:56};
    case "diagonal":return{kind:kind,name:"斜向階梯",rects:s>0?
      [[-18,0,6,16],[-12,16,12,32],[-6,32,18,48]]:
      [[-6,0,18,16],[-12,16,12,32],[-18,32,6,48]],
      entryU:-6*s,exitU:6*s,exitV:48,exitTurn:0,portalWidth:22,mainWidth:36,depth:48};
    case "turn":return{kind:kind,name:s>0?"L形右轉":"L形左轉",
      rects:[[-13,0,13,44],s>0?[13,18,46,44]:[-46,18,-13,44]],
      entryU:0,exitU:46*s,exitV:31,exitTurn:s,portalWidth:24,mainWidth:26,depth:44};
  }
  return shapeFor(def,"startFixed",1);
}

var THEMES={
  ice:{floorA:"#5b7fa8",floorB:"#6488b4",floorC:"#5578a2",wall:0x33507e,
    wallDark:0x1d3357,trim:0x19c8ff,accent:0xffb800,window:0x5fc9ff,
    crates:[0x2e9e6b,0xe08a2e,0x3d7bd6,0x7a5fd0],pit:0x16324f},
  furnace:{floorA:"#6e5548",floorB:"#7a5f4f",floorC:"#634a3e",wall:0x4e3428,
    wallDark:0x332016,trim:0xff8a3d,accent:0xffd83d,window:0xffb36b,
    crates:[0x8a5a2e,0xb04a2e,0x5f6e7a,0x7a3d5f],pit:0x2a1408}
};

export var levelGroup=new THREE.Group();levelGroup.visible=false;scene.add(levelGroup);
export var LEVEL={active:false,seed:0,questId:null,sections:[],current:0,
  xHalf:LEVEL_X_HALF,xMin:0,xMax:0,zMin:0,zMax:0,spawn:{x:0,z:0},
  totalEnemies:0,meshCount:0,bossTimer:0,objectiveSig:"",showAll:false,
  wallBoxes:[],turns:0,headings:[],mapTimer:0};
export var levelColliders=[]; /* 世界 AABB（窄橋深坑等） */

/* 種子 RNG（mulberry32）：同一種子 = 同一組合 + 同一路線 */
function makeRng(seed){
  var a=seed>>>0;
  return function(){
    a|=0;a=a+0x6D2B79F5|0;
    var t=Math.imul(a^a>>>15,1|a);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return ((t^t>>>14)>>>0)/4294967296;
  };
}
export function levelSequenceForSeed(seed){
  var rng=makeRng(seed);
  var pool=SECTION_DEFS.filter(function(d){return d.role==="mid"});
  for(var i=pool.length-1;i>0;i--){
    var j=Math.floor(rng()*(i+1));var tmp=pool[i];pool[i]=pool[j];pool[j]=tmp;
  }
  return ["start"].concat(pool.slice(0,MID_DRAW).map(function(d){return d.id}))
    .concat(["elite","boss"]);
}
function localToWorld(origin,heading,u,v){
  var f=DIRS[heading],r=dirRight(heading);
  return{x:origin.x+r.x*u+f.x*v,z:origin.z+r.z*u+f.z*v};
}
function rectWorld(origin,heading,rect){
  var pts=[[rect[0],rect[1]],[rect[2],rect[1]],[rect[0],rect[3]],[rect[2],rect[3]]]
    .map(function(p){return localToWorld(origin,heading,p[0],p[1])});
  var xs=pts.map(function(p){return p.x}),zs=pts.map(function(p){return p.z});
  return{x0:Math.min.apply(null,xs),z0:Math.min.apply(null,zs),
    x1:Math.max.apply(null,xs),z1:Math.max.apply(null,zs)};
}
function rectsOverlap(a,b){
  return Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>.05&&
         Math.min(a.z1,b.z1)-Math.max(a.z0,b.z0)>.05;
}
/* 路線規劃：抽區塊 + 揀轉彎位/方向 + 逐區拼接 + 重疊檢查。
   撞到就用同一 rng 續抽轉彎設定重試（種子仍然完全決定結果）。 */
export function planLevel(seed){
  var rng=makeRng(seed);
  var pool=SECTION_DEFS.filter(function(d){return d.role==="mid"});
  for(var i=pool.length-1;i>0;i--){
    var j=Math.floor(rng()*(i+1));var tmp=pool[i];pool[i]=pool[j];pool[j]=tmp;
  }
  var seq=["start"].concat(pool.slice(0,MID_DRAW).map(function(d){return d.id}))
    .concat(["elite","boss"]);
  var candidates=[];
  seq.forEach(function(id,idx){
    if(idx>=1&&idx<=4&&SECTION_BY_ID[id].canTurn)candidates.push(idx);
  });
  var best=null,bestScore=1e18;
  for(var attempt=0;attempt<160;attempt++){
    var turnCount=candidates.length>=3&&rng()<.55?3:Math.min(2,candidates.length);
    var cand=candidates.slice();
    for(var ci=cand.length-1;ci>0;ci--){
      var cj=Math.floor(rng()*(ci+1));var ct=cand[ci];cand[ci]=cand[cj];cand[cj]=ct;
    }
    var slots=cand.slice(0,turnCount).sort(function(a,b){return a-b});
    var patterns=turnCount===3?[[1,-1,1],[-1,1,-1],[1,1,-1],[-1,-1,1]]:
      turnCount===2?[[1,-1],[-1,1]]:turnCount===1?[[1],[-1]]:[[]];
    var pattern=patterns[Math.floor(rng()*patterns.length)];
    var turnAt={};slots.forEach(function(s2,k){turnAt[s2]=pattern[k]});
    /* 中段可轉彎唔夠 2 個就俾精英區補一個轉彎 */
    if(turnCount<2)turnAt[5]=rng()<.5?1:-1;
    var mirrors=seq.map(function(id,idx){
      return idx===0?1:(rng()<.5?-1:1); /* 出發區固定形狀，唔鏡像 */
    });
    var placed=placeRoute(seq,turnAt,mirrors);
    if(placed&&!placed.overlap){
      /* 揀較摺疊緊湊嘅路線：bounding box 細啲，小地圖/俯瞰清楚啲，
         唔好成條路線向同一方向拉到好散 */
      var bw=placed.bounds.xMax-placed.bounds.xMin;
      var bh=placed.bounds.zMax-placed.bounds.zMin;
      var score=bw*bh+Math.max(bw,bh)*220;
      if(score<bestScore){bestScore=score;best=placed;best.attempts=attempt+1}
      if(bw<175&&bh<205)break;
    }
  }
  if(best){best.seed=seed;return best}
  /* 理論上唔會到呢度：直線 fallback 保證唔卡關 */
  var fb=placeRoute(seq,{},seq.map(function(){return 1}));
  fb.seed=seed;fb.attempts=160;fb.fallback=true;return fb;
}
function placeRoute(seq,turnAt,mirrors){
  var heading=0,entry={x:0,z:23},sections=[],overlap=false,turns=0;
  seq.forEach(function(id,index){
    var def=SECTION_BY_ID[id];
    var isTurn=!!turnAt[index];
    if(isTurn)turns++;
    var shape=shapeFor(def,isTurn?"turn":def.shape,isTurn?turnAt[index]:mirrors[index]);
    var r=dirRight(heading);
    var origin={x:entry.x-r.x*shape.entryU,z:entry.z-r.z*shape.entryU};
    var rectsWorld=shape.rects.map(function(rect){return rectWorld(origin,heading,rect)});
    var exit=localToWorld(origin,heading,shape.exitU,shape.exitV);
    var exitHeading=(heading+shape.exitTurn+4)%4;
    sections.push({id:id,index:index,def:def,shape:shape,shapeKind:shape.kind,
      shapeName:shape.name,mirror:isTurn?turnAt[index]:mirrors[index],
      heading:heading,exitHeading:exitHeading,entry:{x:entry.x,z:entry.z},
      exit:exit,origin:origin,rectsWorld:rectsWorld});
    entry=exit;heading=exitHeading;
  });
  for(var a=0;a<sections.length&&!overlap;a++)
    for(var b=a+1;b<sections.length&&!overlap;b++)
      for(var ra=0;ra<sections[a].rectsWorld.length&&!overlap;ra++)
        for(var rb=0;rb<sections[b].rectsWorld.length;rb++)
          if(rectsOverlap(sections[a].rectsWorld[ra],sections[b].rectsWorld[rb])){
            overlap=true;break;
          }
  var bounds={xMin:1e9,xMax:-1e9,zMin:1e9,zMax:-1e9};
  sections.forEach(function(s){s.rectsWorld.forEach(function(rw){
    bounds.xMin=Math.min(bounds.xMin,rw.x0);bounds.xMax=Math.max(bounds.xMax,rw.x1);
    bounds.zMin=Math.min(bounds.zMin,rw.z0);bounds.zMax=Math.max(bounds.zMax,rw.z1);
  })});
  return{sections:sections,overlap:overlap,turns:turns,bounds:bounds,
    headings:sections.map(function(s){return s.heading})};
}
function composeEnemies(def,tier,quest,rng){
  if(def.role==="start"||def.role==="boss")return [];
  var total=TIER_COUNT[tier]+(tier>0?(quest.level&&quest.level.enemyBonus||0):0);
  var counts=def.mix.map(function(m){return Math.round(m*total)});
  if(counts[2]<def.minHeavy)counts[2]=def.minHeavy;
  var sum=counts[0]+counts[1]+counts[2];
  while(sum>total){
    var mi=counts[0]>=counts[1]&&counts[0]>=counts[2]?0:counts[1]>=counts[2]?1:2;
    if(mi===2&&counts[2]<=def.minHeavy)mi=counts[0]>=counts[1]?0:1;
    counts[mi]--;sum--;
  }
  while(sum<total){counts[0]++;sum++}
  var list=[];
  ["melee","flyer","heavy"].forEach(function(t,i){
    for(var k=0;k<counts[i];k++)list.push(t);
  });
  for(var i2=list.length-1;i2>0;i2--){
    var j=Math.floor(rng()*(i2+1));var tmp=list[i2];list[i2]=list[j];list[j]=tmp;
  }
  return list;
}

/* ---------- footprint 幾何 helpers ---------- */
function pointInRects(rects,x,z,inset){
  inset=inset||0;
  return rects.some(function(r){
    return x>=r.x0+inset&&x<=r.x1-inset&&z>=r.z0+inset&&z<=r.z1-inset;
  });
}
/* 聯集內縮（union erosion）：點喺某矩形入面，某一邊唔夠 inset
   但嗰邊隔籬有另一矩形接住（相鄰區域出口 / L、T 形內部接邊），
   嗰邊就唔算牆。唔可以逐矩形 inset 再聯集：相鄰矩形邊界兩邊
   各留 inset 空帶，成條接邊變空氣牆，玩家永遠行唔過出口。 */
function pointInUnionInset(rects,x,z,inset,seamOk){
  inset=inset||0;
  if(inset<=0)return pointInRects(rects,x,z,inset);
  function covered(r,px,pz){
    return rects.some(function(o){
      return px>=o.x0&&px<=o.x1&&pz>=o.z0&&pz<=o.z1&&
        (!seamOk||seamOk(r,o,x,z));
    });
  }
  return rects.some(function(r){
    if(x<r.x0||x>r.x1||z<r.z0||z>r.z1)return false;
    if(x<r.x0+inset&&!covered(r,r.x0-.01,z))return false;
    if(x>r.x1-inset&&!covered(r,r.x1+.01,z))return false;
    if(z<r.z0+inset&&!covered(r,x,r.z0-.01))return false;
    if(z>r.z1-inset&&!covered(r,x,r.z1+.01))return false;
    return true;
  });
}
function clampToRects(rects,x,z,inset,seamOk){
  inset=inset||0;
  if(pointInUnionInset(rects,x,z,inset,seamOk))return{x:x,z:z};
  var best=null,bd=1e18,bestAny=null,bdAny=1e18;
  rects.forEach(function(r){
    var cx=clamp(x,r.x0+inset,r.x1-inset),cz=clamp(z,r.z0+inset,r.z1-inset);
    var d=(cx-x)*(cx-x)+(cz-z)*(cz-z);
    if(d<bdAny){bdAny=d;bestAny={x:cx,z:cz}}
    if(d<bd&&pointInUnionInset(rects,cx,cz,inset,seamOk)){bd=d;best={x:cx,z:cz}}
  });
  return best||bestAny;
}
export function pointInLevel(x,z,margin){
  if(!LEVEL.active)return false;
  margin=margin||0;
  return LEVEL.sections.some(function(s){
    return pointInRects(s.rectsWorld,x,z,-margin);
  });
}
function localPointInShape(shape,u,v,inset){
  inset=inset||0;
  return shape.rects.some(function(r){
    return u>=r[0]+inset&&u<=r[2]-inset&&v>=r[1]+inset&&v<=r[3]-inset;
  });
}
function clampLocal(sec,u,v,inset){
  inset=inset||0;
  if(localPointInShape(sec.shape,u,v,inset))return{u:u,v:v};
  var best=null,bd=1e18;
  sec.shape.rects.forEach(function(r){
    var cu=clamp(u,r[0]+inset,r[2]-inset),cv=clamp(v,r[1]+inset,r[3]-inset);
    var d=(cu-u)*(cu-u)+(cv-v)*(cv-v);
    if(d<bd){bd=d;best={u:cu,v:cv}}
  });
  return best;
}
function secToWorld(sec,u,v){return localToWorld(sec.origin,sec.heading,u,v)}

/* ---------- 幾何 helpers（全部入 section group，方便分段隱藏） ---------- */
var floorTexCache={};
function floorTexture(theme){
  var key=theme.floorA;
  if(floorTexCache[key])return floorTexCache[key];
  var c=document.createElement("canvas");c.width=c.height=512;
  var g=c.getContext("2d");
  g.fillStyle=theme.floorA;g.fillRect(0,0,512,512);
  for(var i=0;i<4;i++)for(var j=0;j<4;j++){
    g.fillStyle=(i+j)%2?theme.floorB:theme.floorC;g.fillRect(i*128,j*128,128,128);
    g.strokeStyle="rgba(20,32,52,.85)";g.lineWidth=5;g.strokeRect(i*128+3,j*128+3,122,122);
    g.fillStyle="rgba(20,32,52,.7)";
    [[14,14],[114,14],[14,114],[114,114]].forEach(function(p){
      g.beginPath();g.arc(i*128+p[0],j*128+p[1],5,0,7);g.fill()});
  }
  var tex=new THREE.CanvasTexture(c);
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.colorSpace=THREE.SRGBColorSpace;
  floorTexCache[key]=tex;return tex;
}
function addObstacle(sec,u,v,r,h,grp,kind){
  var w=secToWorld(sec,u,v);
  obstacles.push({x:w.x,z:w.z,r:r,h:h,grp:grp,kind:kind||"crate",section:sec.index});
}
/* 佈局座標：x = u（會跟區塊主闊縮放）、z = -v（入口 0、出口 -depth） */
function layoutPoint(sec,x,z,inset){
  var p=clampLocal(sec,x*sec.xScale,-z,inset==null?2:inset);
  return{u:p.u,v:p.v,x:p.u,z:-p.v};
}
function crate(sec,theme,x,z,stack,ry,rng,raw){
  var p=raw?clampLocal(sec,x,-z,2):layoutPoint(sec,x,z);
  if(raw)p={u:p.u,v:p.v,x:p.u,z:-p.v};
  var grp=new THREE.Group();grp.position.set(p.x,0,p.z);
  grp.rotation.y=ry==null?rng()*Math.PI:ry;sec.grp.add(grp);
  var col=theme.crates[Math.floor(rng()*theme.crates.length)];
  part(grp,box(2.6,2.6,2.6),col,0,1.3,0,{receive:true});
  part(grp,box(2.75,.4,2.75),0x22334f,0,2.45,0);
  part(grp,box(2.75,.4,2.75),0x22334f,0,.2,0);
  if(stack)part(grp,box(1.9,1.9,1.9),
    theme.crates[Math.floor(rng()*theme.crates.length)],.25,3.55,.1,{ry:.4});
  addObstacle(sec,p.u,p.v,2.15,stack?4.5:2.6,grp,"crate");
  return grp;
}
function barrier(sec,theme,x,z,len,alongX,h,raw){
  h=h||1.9;
  var p=raw?clampLocal(sec,x,-z,1.4):layoutPoint(sec,x,z,1.4);
  if(raw)p={u:p.u,v:p.v,x:p.u,z:-p.v};
  if(alongX&&!raw)len=len*sec.xScale;
  /* 掩體唔好伸出 footprint：跟所在矩形收窄長度 */
  var rect=sec.shape.rects.filter(function(r){
    return p.u>=r[0]&&p.u<=r[2]&&p.v>=r[1]&&p.v<=r[3];
  })[0];
  if(rect){
    var maxLen=alongX?2*Math.min(p.u-rect[0],rect[2]-p.u)-1
                     :2*Math.min(p.v-rect[1],rect[3]-p.v)-1;
    len=Math.max(3,Math.min(len,maxLen));
  }
  var grp=new THREE.Group();grp.position.set(p.x,0,p.z);sec.grp.add(grp);
  part(grp,alongX?box(len,h,1.1):box(1.1,h,len),theme.wall,0,h/2,0,{receive:true});
  part(grp,alongX?box(len,.35,1.35):box(1.35,.35,len),theme.accent,0,h+.1,0);
  part(grp,alongX?box(len,.3,.25):box(.25,.3,len),theme.trim,0,h-.45,alongX?.62:0,
    {mat:glowMat(theme.trim,.9),outline:false,shadow:false});
  var n=Math.max(1,Math.round(len/2.2));
  for(var i=0;i<n;i++){
    var t=n===1?0:(i/(n-1)-.5)*(len-2);
    addObstacle(sec,p.u+(alongX?t:0),p.v+(alongX?0:-t),1.35,h,grp,"barrier");
  }
  return grp;
}
function pillar(sec,theme,x,z,r,h,raw){
  var p=raw?clampLocal(sec,x,-z,2):layoutPoint(sec,x,z);
  if(raw)p={u:p.u,v:p.v,x:p.u,z:-p.v};
  var grp=new THREE.Group();grp.position.set(p.x,0,p.z);sec.grp.add(grp);
  part(grp,cyl(r,r*1.18,h,10),theme.wall,0,h/2,0,{receive:true});
  part(grp,cyl(r*1.3,r*1.3,.7,10),theme.accent,0,.35,0);
  part(grp,cyl(r*1.15,r*1.15,.45,10),theme.trim,0,h-2.2,0,
    {mat:glowMat(theme.trim,.9),outline:false,shadow:false});
  addObstacle(sec,p.u,p.v,r+.6,h,grp,"pillar");
  return grp;
}
function lightPole(sec,theme,x,z,raw){
  var p=raw?clampLocal(sec,x,-z,2):layoutPoint(sec,x,z);
  if(raw)p={u:p.u,v:p.v,x:p.u,z:-p.v};
  var grp=new THREE.Group();grp.position.set(p.x,0,p.z);sec.grp.add(grp);
  part(grp,cyl(.32,.42,7.5,8),theme.wallDark,0,3.75,0);
  part(grp,sph(.55,12,9),0xfff2b0,0,7.8,0,
    {mat:glowMat(theme.trim,.95),outline:false,shadow:false});
  addObstacle(sec,p.u,p.v,.85,7.5,grp,"pillar");
  return grp;
}
function signTexture(lines,accentCss){
  var c=document.createElement("canvas");c.width=512;c.height=128;
  var g=c.getContext("2d");
  g.fillStyle="#10233f";g.fillRect(0,0,512,128);
  g.strokeStyle=accentCss;g.lineWidth=8;g.strokeRect(6,6,500,116);
  g.fillStyle="#ffffff";g.textAlign="center";g.textBaseline="middle";
  g.font="900 44px sans-serif";g.fillText(lines[0],256,lines[1]?44:64);
  if(lines[1]){g.fillStyle=accentCss;g.font="900 30px sans-serif";
    g.fillText(lines[1],256,92)}
  var tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
  return tex;
}
/* 一段外牆：grp 本地 x 沿牆、+z 向內（窗/光帶喺內側） */
function wallRun(sec,theme,x,z,len,ry){
  var grp=new THREE.Group();grp.position.set(x,0,z);grp.rotation.y=ry;
  sec.grp.add(grp);
  part(grp,box(len,7.5,1.2),theme.wall,0,3.75,0,{receive:true,ol:1.008});
  part(grp,box(len,.7,1.5),theme.wallDark,0,7.85,0,{ol:1.02});
  part(grp,box(len,.35,.3),theme.trim,0,5.9,.72,
    {mat:glowMat(theme.trim,.95),outline:false,shadow:false});
  part(grp,box(len,.5,1.6),theme.accent,0,.25,.1,{ol:1.02});
  if(len>=15){
    var n=Math.max(1,Math.floor(len/17));
    for(var i=0;i<n;i++){
      var wx=n===1?0:(i/(n-1)-.5)*(len-11);
      part(grp,box(4.2,2.4,.25),0x0e2c52,wx,3.9,.66,{outline:false});
      part(grp,box(3.8,2,.1),theme.window,wx,3.9,.8,
        {mat:glowMat(theme.window,.45),outline:false,shadow:false});
    }
  }
  return grp;
}
/* footprint 周邊牆：逐 rect 邊切段，扣走內部接邊同入口/出口開口 */
function buildPerimeterWalls(sec,theme){
  var shape=sec.shape,rects=shape.rects;
  var portals=[];
  if(sec.index>0)portals.push({edge:"south",c:shape.entryU,w:sec.entryPortalWidth});
  if(sec.def.role!=="boss"){
    if(shape.exitTurn===0)portals.push({edge:"north",c:shape.exitU,w:shape.portalWidth});
    else portals.push({edge:shape.exitTurn>0?"east":"west",c:shape.exitV,w:shape.portalWidth});
  }
  function inPortal(edge,mid){
    return portals.some(function(p){
      return p.edge===edge&&Math.abs(mid-p.c)<p.w/2-.01;
    });
  }
  rects.forEach(function(rect){
    var edges=[
      {edge:"south",fixed:rect[1],a:rect[0],b:rect[2],nu:0,nv:1},
      {edge:"north",fixed:rect[3],a:rect[0],b:rect[2],nu:0,nv:-1},
      {edge:"west",fixed:rect[0],a:rect[1],b:rect[3],nu:1,nv:0},
      {edge:"east",fixed:rect[2],a:rect[1],b:rect[3],nu:-1,nv:0}];
    edges.forEach(function(e){
      var horiz=e.nu===0;
      var cuts=[e.a,e.b];
      rects.forEach(function(r2){
        [horiz?r2[0]:r2[1],horiz?r2[2]:r2[3]].forEach(function(c){
          if(c>e.a&&c<e.b)cuts.push(c);
        });
      });
      portals.forEach(function(p){
        if(p.edge!==e.edge)return;
        [p.c-p.w/2,p.c+p.w/2].forEach(function(c){
          if(c>e.a&&c<e.b)cuts.push(c);
        });
      });
      cuts.sort(function(x,y){return x-y});
      for(var i=0;i<cuts.length-1;i++){
        var a=cuts[i],b=cuts[i+1];if(b-a<.4)continue;
        var mid=(a+b)/2;
        var mu=horiz?mid:e.fixed,mv=horiz?e.fixed:mid;
        /* 外側一點仲喺 footprint 入面 = 內部接邊，唔起牆 */
        if(localPointInShape(shape,mu-e.nu*.15,mv-e.nv*.15,0))continue;
        if(inPortal(e.edge,mid))continue;
        /* 本地 xz：x=u, z=-v；內法線 n=(nu,-nv)；牆方向 d=(n.z,-n.x) */
        var nx=e.nu,nz=-e.nv,dx=nz,dz=-nx;
        var cx=mu-e.nu*.55,cz=-(mv-e.nv*.55);
        var ry=Math.atan2(-dz,dx);
        wallRun(sec,theme,cx,cz,b-a,ry);
        /* 世界 AABB 俾鏡頭碰撞用 */
        var w1=secToWorld(sec,horiz?a:e.fixed,horiz?e.fixed:a);
        var w2=secToWorld(sec,horiz?b:e.fixed,horiz?e.fixed:b);
        LEVEL.wallBoxes.push([
          Math.min(w1.x,w2.x)-.75,-.3,Math.min(w1.z,w2.z)-.75,
          Math.max(w1.x,w2.x)+.75,8.5,Math.max(w1.z,w2.z)+.75]);
      }
    });
  });
}

/* ---------- 各 layout 佈局（z：0 入口 → -depth 出口） ---------- */
function buildLayout(sec,theme,rng,barrelSpots){
  var zS=0,zN=-sec.shape.depth,mid=(zS+zN)/2;
  function B(x,z,raw){
    var p=raw?clampLocal(sec,x,-z,2.5):layoutPoint(sec,x,z,2.5);
    if(raw)p={u:p.u,v:p.v};
    var w=secToWorld(sec,p.u,p.v);
    barrelSpots.push({x:w.x,z:w.z,section:sec.index});
  }
  switch(sec.def.layout){
    case "start":
      crate(sec,theme,-11,zS-10,true,null,rng);crate(sec,theme,11,zS-10,false,null,rng);
      crate(sec,theme,-13,mid-6,false,null,rng);crate(sec,theme,13,mid-6,true,null,rng);
      lightPole(sec,theme,-8,mid+4);lightPole(sec,theme,8,mid+4);
      B(6,mid-10);
      var pad=new THREE.Group();pad.position.set(sec.shape.entryU,0,zS-5);sec.grp.add(pad);
      part(pad,cyl(3.4,3.8,.35,24),theme.wallDark,0,.17,0,{receive:true});
      var ring=new THREE.Mesh(new THREE.RingGeometry(2.5,3,36),
        new THREE.MeshBasicMaterial({color:theme.trim,side:THREE.DoubleSide}));
      ring.rotation.x=-Math.PI/2;ring.position.y=.37;pad.add(ring);
      break;
    case "open":
      crate(sec,theme,-12,zS-12,true,null,rng);crate(sec,theme,12,zS-14,false,null,rng);
      crate(sec,theme,-9,mid+2,false,null,rng);crate(sec,theme,10,mid-4,true,null,rng);
      crate(sec,theme,0,zN+11,false,null,rng);
      pillar(sec,theme,-15,mid-8,1.15,10);pillar(sec,theme,15,mid+8,1.15,10);
      barrier(sec,theme,0,mid,16,true,1.6); /* 錯位出口中段掩體，逼 S 形走位 */
      B(-6,mid-10);B(7,zS-20);
      break;
    case "cover":
      barrier(sec,theme,-6.5,zS-13,17,true);barrier(sec,theme,6.5,zS-24,17,true);
      barrier(sec,theme,-6.5,zS-35,17,true);
      crate(sec,theme,13,zS-8,true,null,rng);crate(sec,theme,-13,zN+7,false,null,rng);
      B(12,mid);break;
    case "turret":
      barrier(sec,theme,-8,mid+6,13,true,2.2);barrier(sec,theme,8,mid+6,13,true,2.2);
      barrier(sec,theme,0,zN+13,16,true,2.2);
      crate(sec,theme,-14,zS-10,true,null,rng);crate(sec,theme,14,zS-10,true,null,rng);
      pillar(sec,theme,-15,zN+8,1.15,10);pillar(sec,theme,15,zN+8,1.15,10);
      B(-4,mid-2);B(4,mid-2);
      break;
    case "swarm":
      lightPole(sec,theme,-12,zS-12);lightPole(sec,theme,12,zS-12);
      lightPole(sec,theme,-12,zN+12);lightPole(sec,theme,12,zN+12);
      crate(sec,theme,-7,mid,false,null,rng);crate(sec,theme,7,mid,true,null,rng);
      crate(sec,theme,0,zS-9,false,null,rng);
      B(0,mid-12);
      break;
    case "depot":
      crate(sec,theme,-12,zS-11,true,null,rng);crate(sec,theme,-8.5,zS-11,false,null,rng);
      crate(sec,theme,11,mid+5,true,null,rng);crate(sec,theme,14.5,mid+5,false,null,rng);
      crate(sec,theme,-11,zN+10,false,null,rng);crate(sec,theme,9,zN+12,true,null,rng);
      barrier(sec,theme,0,mid-6,12,true);
      B(-5,zS-16);B(-3.4,zS-17.5);B(5,mid+11);B(6.6,mid+9.5);
      B(-6,zN+16);B(3,zN+7);
      break;
    case "bridge": {
      var X=sec.shape.mainWidth/2;
      var bz0=zS-13,bz1=zN+13; /* 橋段 z 範圍（bz0 南 > bz1 北） */
      var pitMat=toon(theme.pit);
      [-1,1].forEach(function(s){
        var pit=new THREE.Mesh(box(X-5.2,.4,bz0-bz1),pitMat);
        pit.position.set(s*(5.2+(X-5.2)/2),-5.5,(bz0+bz1)/2);sec.grp.add(pit);
        var rail=new THREE.Group();rail.position.set(s*5.2,0,(bz0+bz1)/2);sec.grp.add(rail);
        part(rail,box(.35,.5,bz0-bz1),theme.accent,0,1.05,0);
        part(rail,box(.25,1,bz0-bz1),theme.wall,0,.5,0,{receive:true});
        /* 深坑碰撞：本地矩形轉世界 AABB（橋可以向任何方向） */
        var c1=secToWorld(sec,s<0?-X:5.2,-bz0),c2=secToWorld(sec,s<0?-5.2:X,-bz1);
        levelColliders.push({x0:Math.min(c1.x,c2.x),z0:Math.min(c1.z,c2.z),
          x1:Math.max(c1.x,c2.x),z1:Math.max(c1.z,c2.z),h:9});
        addObstacle(sec,s*5.2,-(bz0+bz1)/2,1.2,1.3,rail,"barrier");
      });
      var deck=new THREE.Mesh(box(10.4,.5,bz0-bz1),toon(theme.wall));
      deck.position.set(0,-.24,(bz0+bz1)/2);deck.receiveShadow=true;sec.grp.add(deck);
      crate(sec,theme,-11,zS-6,true,null,rng);crate(sec,theme,11,zN+6,false,null,rng);
      lightPole(sec,theme,-8,zS-7);lightPole(sec,theme,8,zN+7);
      B(-3.4,mid+6);B(3.4,mid-6);
      sec.enemyInset=6; /* 敵人收窄喺橋面附近 */
      break;
    }
    case "crossfire":
      barrier(sec,theme,-11,mid+9,20,false);barrier(sec,theme,11,mid-9,20,false);
      barrier(sec,theme,-6,zS-12,11,true);barrier(sec,theme,6,zN+12,11,true);
      crate(sec,theme,0,mid,true,null,rng);
      pillar(sec,theme,-15,zN+7,1.15,10);pillar(sec,theme,15,zS-7,1.15,10);
      B(-5,mid+13);B(5,mid-13);
      break;
    case "elite":
      barrier(sec,theme,-8.5,zS-15,14,true,2.2);barrier(sec,theme,8.5,zS-15,14,true,2.2);
      barrier(sec,theme,0,mid-4,15,true,2.2);
      pillar(sec,theme,-14,mid+6,1.3,11);pillar(sec,theme,14,mid+6,1.3,11);
      pillar(sec,theme,-14,zN+9,1.3,11);pillar(sec,theme,14,zN+9,1.3,11);
      crate(sec,theme,-6,zN+13,true,null,rng);crate(sec,theme,6,zN+13,true,null,rng);
      B(0,zS-22);B(-11,mid-11);
      break;
    case "boss": {
      var ring2=new THREE.Mesh(new THREE.RingGeometry(5.4,6.1,48),
        new THREE.MeshBasicMaterial({color:0xffd83d,side:THREE.DoubleSide}));
      ring2.rotation.x=-Math.PI/2;ring2.position.set(0,.02,mid-4);sec.grp.add(ring2);
      var ring3=new THREE.Mesh(new THREE.RingGeometry(2.2,2.55,40),
        new THREE.MeshBasicMaterial({color:theme.trim,side:THREE.DoubleSide}));
      ring3.rotation.x=-Math.PI/2;ring3.position.set(0,.02,mid-4);sec.grp.add(ring3);
      crate(sec,theme,-13,zS-12,true,null,rng);crate(sec,theme,13,zS-12,true,null,rng);
      crate(sec,theme,-14,zN+12,false,null,rng);crate(sec,theme,14,zN+12,false,null,rng);
      pillar(sec,theme,-16,mid,1.3,11);pillar(sec,theme,16,mid,1.3,11);
      B(-8,mid+8);B(8,mid+8);B(0,zN+9);
      var accentCss="#"+("000000"+theme.trim.toString(16)).slice(-6);
      var bsign=new THREE.Mesh(new THREE.PlaneGeometry(16,4),
        new THREE.MeshBasicMaterial({map:signTexture(
          ["⚠ WARNING ⚠","大型暴走機械體"],accentCss)}));
      bsign.position.set(0,10.4,zN+.2);sec.grp.add(bsign);
      break;
    }
  }
  /* 形狀專屬佈局：環形島 / T 分支凹位 / L 凹位 / 轉彎臂 */
  var shape=sec.shape,s=sec.mirror;
  if(shape.kind==="ring"){
    barrier(sec,theme,0,mid-9,15,true,2.7,true);
    barrier(sec,theme,0,mid+9,15,true,2.7,true);
    barrier(sec,theme,-7.5,mid,18,false,2.7,true);
    barrier(sec,theme,7.5,mid,18,false,2.7,true);
    crate(sec,theme,0,mid,true,0,rng,true);
  }else if(shape.kind==="tBranch"||shape.kind==="tElite"){
    crate(sec,theme,-s*16,-(shape.depth-7),true,null,rng,true);
    B(-s*18,-(shape.depth-12),true);
    lightPole(sec,theme,-s*19,-(shape.depth-4),true);
  }else if(shape.kind==="lAlcove"){
    crate(sec,theme,s*19,-36,true,null,rng,true);
    B(s*19,-30,true);
  }else if(shape.kind==="turn"){
    crate(sec,theme,s*36,-38,true,null,rng,true);
    crate(sec,theme,s*30,-23,false,null,rng,true);
    lightPole(sec,theme,s*24,-31,true);
    B(s*40,-26,true);
    barrier(sec,theme,-s*8,-31,12,false,2,true); /* 轉彎內角掩體 */
  }
}

function buildGate(sec,theme){
  var shape=sec.shape,pw=shape.portalWidth;
  var grp=new THREE.Group();
  grp.position.set(shape.exitU,0,-shape.exitV);
  /* gate 本地 +z 指向區內（背向出口方向） */
  grp.rotation.y=shape.exitTurn===0?0:shape.exitTurn>0?-Math.PI/2:Math.PI/2;
  sec.grp.add(grp);
  var postX=pw/2-1.1;
  [-1,1].forEach(function(sd){
    var post=new THREE.Group();post.position.set(sd*postX,0,0);grp.add(post);
    part(post,box(2.2,8.6,2.2),theme.wallDark,0,4.3,0,{receive:true});
    part(post,box(2.5,.8,2.5),theme.accent,0,8.9,0);
    part(post,box(.5,6.4,.5),0xff4757,-sd*1.25,3.6,0,
      {mat:glowMat(0xff4757,.95),outline:false,shadow:false});
    /* 柱本地座標轉返 section 本地 (u,v) 登記碰撞 */
    var ry=grp.rotation.y;
    var lx=shape.exitU+sd*postX*Math.cos(ry);
    var lz=-shape.exitV-sd*postX*Math.sin(ry);
    addObstacle(sec,lx,-lz,1.7,8.6,post,"pillar");
  });
  part(grp,box(pw+1,1.1,2),theme.wallDark,0,8.6,0,{receive:true});
  /* 閘門唔掛招牌：唔向玩家提示下一區位置或方向，靠探索發現。 */
  var energy=new THREE.Mesh(new THREE.PlaneGeometry(pw-2.4,6.6),
    new THREE.MeshBasicMaterial({color:0xff4757,transparent:true,opacity:.34,
      side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false}));
  energy.position.set(0,3.3,0);energy.renderOrder=6;grp.add(energy);
  var bands=[];
  for(var i=0;i<4;i++){
    var band=part(grp,box(pw-2.4,.22,.12),0xff8a9b,0,1+i*1.7,.1,
      {mat:glowMat(0xff6b81,.8),outline:false,shadow:false});
    band.material=band.material.clone();bands.push(band);
  }
  sec.gate={grp:grp,energy:energy,bands:bands,openT:0,
    x:sec.exit.x,z:sec.exit.z,heading:sec.exitHeading,width:pw};
}

/* ---------- 生成 / 清除 ---------- */
export function buildLevel(quest,seed){
  clearLevel();
  var theme=THEMES[quest.map.theme]==null?THEMES.ice:THEMES[quest.map.theme];
  var plan=planLevel(seed);
  var rng=makeRng((seed^0x9e3779b9)>>>0); /* 佈局/敵人隨機同路線規劃分流 */
  LEVEL.active=true;LEVEL.seed=seed;LEVEL.questId=quest.id;
  LEVEL.sections=[];LEVEL.current=0;LEVEL.bossTimer=0;LEVEL.objectiveSig="";
  LEVEL.showAll=false;LEVEL.wallBoxes=[];LEVEL.turns=plan.turns;
  LEVEL.headings=plan.headings;
  obstacles.length=0;levelColliders.length=0;
  var barrelSpots=[];
  plan.sections.forEach(function(ps,index){
    var def=ps.def,shape=ps.shape;
    var sec={def:def,id:ps.id,index:index,grp:new THREE.Group(),
      shape:shape,shapeKind:shape.kind,shapeName:shape.name,mirror:ps.mirror,
      heading:ps.heading,exitHeading:ps.exitHeading,
      entry:ps.entry,exit:ps.exit,origin:ps.origin,rectsWorld:ps.rectsWorld,
      depth:shape.depth,xScale:Math.min(1.08,shape.mainWidth/38),
      nextId:plan.sections[index+1]?plan.sections[index+1].id:null,
      entryPortalWidth:index===0?0:plan.sections[index-1].shape.portalWidth,
      spawned:index===0,cleared:index===0,visited:index===0,
      queue:[],spawnTimer:0,gate:null,
      enemyInset:1.3,total:0};
    /* 區中心（可見距離/小地圖用）：footprint 世界 AABB 中心 */
    var bx0=1e9,bx1=-1e9,bz0=1e9,bz1=-1e9;
    sec.rectsWorld.forEach(function(rw){
      bx0=Math.min(bx0,rw.x0);bx1=Math.max(bx1,rw.x1);
      bz0=Math.min(bz0,rw.z0);bz1=Math.max(bz1,rw.z1);
    });
    sec.boundsAABB={x0:bx0,z0:bz0,x1:bx1,z1:bz1};
    sec.centerX=(bx0+bx1)/2;sec.centerZ=(bz0+bz1)/2;sec.center=sec.centerZ;
    sec.grp.position.set(sec.origin.x,0,sec.origin.z);
    sec.grp.rotation.y=dirTheta(sec.heading);
    levelGroup.add(sec.grp);
    /* 地板：逐 footprint 矩形一塊（重疊處微高差免閃爍） */
    shape.rects.forEach(function(rect,ri){
      var w=rect[2]-rect[0],d=rect[3]-rect[1];
      var tex=floorTexture(theme).clone();tex.needsUpdate=true;
      tex.repeat.set(Math.max(1,Math.round(w/12)),Math.max(1,Math.round(d/12)));
      var floor=new THREE.Mesh(new THREE.PlaneGeometry(w,d),
        new THREE.MeshToonMaterial({map:tex,gradientMap:gradientMap}));
      floor.rotation.x=-Math.PI/2;
      floor.position.set((rect[0]+rect[2])/2,ri*.003,-(rect[1]+rect[3])/2);
      floor.receiveShadow=true;sec.grp.add(floor);
    });
    buildPerimeterWalls(sec,theme);
    buildLayout(sec,theme,rng,barrelSpots);
    if(def.role!=="boss")buildGate(sec,theme);
    if(index===0&&sec.gate){
      /* 出發區零怪物，閘門一開始全開，玩家可直接探索前進。 */
      sec.gate.openT=1;
      sec.gate.energy.visible=false;
      sec.gate.bands.forEach(function(b){b.visible=false});
    }
    /* 敵人組成 + 生成位置：footprint 內抽樣，避障礙/入口/出口 */
    var tier=def.role==="start"?0:index;
    var comp=composeEnemies(def,tier,quest,rng);
    sec.total=comp.length;
    var areas=shape.rects.map(function(r){return(r[2]-r[0])*(r[3]-r[1])});
    var areaSum=areas.reduce(function(a,b){return a+b},0);
    sec.queue=comp.map(function(type){
      var u=0,v=shape.depth/2,tries=0,w=null;
      do{
        var pick=rng()*areaSum,ri=0;
        while(ri<areas.length-1&&pick>areas[ri]){pick-=areas[ri];ri++}
        var rect=shape.rects[ri],inset=Math.max(3,sec.enemyInset+1.5);
        u=rect[0]+inset+rng()*Math.max(1,(rect[2]-rect[0])-inset*2);
        v=rect[1]+inset+rng()*Math.max(1,(rect[3]-rect[1])-inset*2);
        if(sec.def.layout==="bridge")u=clamp(u,-4.2,4.2);
        w=secToWorld(sec,u,v);
        tries++;
      }while(tries<20&&(Math.hypot(w.x-sec.entry.x,w.z-sec.entry.z)<10||
        Math.hypot(w.x-sec.exit.x,w.z-sec.exit.z)<6||
        obstacles.some(function(o){
          return o.section===index&&Math.hypot(o.x-w.x,o.z-w.z)<o.r+2.2})));
      return{type:type,x:w.x,z:w.z};
    });
    /* 敵人 bounds：footprint 聯集 clamp（closure，enemies.ts 直接用） */
    sec.bounds={rects:sec.rectsWorld,
      clamp:function(x,z,inset){return clampToRects(sec.rectsWorld,x,z,inset||1.3)},
      contains:function(x,z,inset){return pointInUnionInset(sec.rectsWorld,x,z,inset||0)}};
    LEVEL.sections.push(sec);
  });
  LEVEL.xMin=plan.bounds.xMin;LEVEL.xMax=plan.bounds.xMax;
  LEVEL.zMin=plan.bounds.zMin;LEVEL.zMax=plan.bounds.zMax;
  LEVEL.xHalf=(LEVEL.xMax-LEVEL.xMin)/2;
  var startSec=LEVEL.sections[0];
  var spawnW=secToWorld(startSec,startSec.shape.entryU,6);
  LEVEL.spawn={x:spawnW.x,z:spawnW.z};
  LEVEL.totalEnemies=LEVEL.sections.reduce(function(s,x){return s+x.total},0);
  spawnBarrels(barrelSpots);
  barrels.forEach(function(b,i){b.section=barrelSpots[i].section});
  arenaGroup.visible=false;levelGroup.visible=true;
  var meshes=0;levelGroup.traverse(function(n){if(n.isMesh)meshes++});
  LEVEL.meshCount=meshes;
  updateLevelVisibility();
  return LEVEL;
}
export function clearLevel(){
  if(levelGroup.children.length){
    levelGroup.traverse(function(n){
      if(n.isMesh&&n.geometry)n.geometry.dispose();
    });
    while(levelGroup.children.length)levelGroup.remove(levelGroup.children[0]);
  }
  levelGroup.visible=false;
  LEVEL.active=false;LEVEL.sections=[];LEVEL.current=0;LEVEL.objectiveSig="";
  LEVEL.wallBoxes=[];
  levelColliders.length=0;
  resetArenaObstacles();
  var obj=$("objective");if(obj)obj.classList.add("hidden");
  var seedEl=$("seedLabel");if(seedEl)seedEl.classList.add("hidden");
  var map=$("minimap");if(map)map.classList.add("hidden");
}
export function levelInfo(){
  return{active:LEVEL.active,seed:LEVEL.seed,questId:LEVEL.questId,
    sequence:LEVEL.sections.map(function(s){return s.id}),
    names:LEVEL.sections.map(function(s){return s.def.name}),
    shapes:LEVEL.sections.map(function(s){return s.shapeKind}),
    shapeNames:LEVEL.sections.map(function(s){return s.shapeName}),
    headings:LEVEL.headings.slice(),turns:LEVEL.turns,
    route:LEVEL.headings.map(function(h){return DIRS[h].name}).join("→"),
    current:LEVEL.current,totalSections:LEVEL.sections.length,
    totalEnemies:LEVEL.totalEnemies,meshCount:LEVEL.meshCount,
    width:LEVEL.xMax-LEVEL.xMin,length:LEVEL.zMax-LEVEL.zMin,
    bounds:{xMin:LEVEL.xMin,xMax:LEVEL.xMax,zMin:LEVEL.zMin,zMax:LEVEL.zMax},
    zMin:LEVEL.zMin,zMax:LEVEL.zMax,
    sections:LEVEL.sections.map(function(s){
      return{id:s.id,name:s.def.name,shape:s.shapeKind,shapeName:s.shapeName,
        heading:s.heading,exitHeading:s.exitHeading,
        entry:s.entry,exit:s.exit,rects:s.rectsWorld,
        total:s.total,queued:s.queue.length,spawned:s.spawned,cleared:s.cleared,
        visited:!!s.visited,gateOpen:s.gate?s.gate.openT>=1:null};
    })};
}
function updateLevelVisibility(){
  LEVEL.sections.forEach(function(sec){
    sec.grp.visible=LEVEL.showAll||
      Math.hypot(P.x-sec.centerX,P.z-sec.centerZ)<118||
      Math.abs(sec.index-LEVEL.current)<=1;
  });
  barrels.forEach(function(b){
    var sec=LEVEL.sections[b.section];
    if(sec)b.grp.visible=b.alive&&(LEVEL.showAll||
      Math.hypot(P.x-sec.centerX,P.z-sec.centerZ)<118);
  });
}
export function setLevelShowAll(v){LEVEL.showAll=!!v;updateLevelVisibility()}

/* 玩家邊界：footprint 聯集內 + 未開閘封鎖（跟出口方向）+ 深坑 AABB */
export function levelPlayerClamp(){
  var allRects=[];
  LEVEL.sections.forEach(function(s){
    s.rectsWorld.forEach(function(rw){
      allRects.push({x0:rw.x0,z0:rw.z0,x1:rw.x1,z1:rw.z1,sec:s.index});
    });
  });
  /* 跨區接邊只准喺閘門通道內穿過：相鄰區域共用邊比閘闊，
     閘兩邊係牆，唔可以喺嗰度穿牆繞閘；唔相鄰區域貼邊都唔准穿。
     同區內部接邊（L/T/斜向）自由穿。 */
  function seamOk(r,o,x,z){
    if(r.sec===o.sec)return true;
    if(Math.abs(r.sec-o.sec)!==1)return false;
    var gate=LEVEL.sections[Math.min(r.sec,o.sec)].gate;
    if(!gate)return false;
    var f=DIRS[gate.heading],rt=dirRight(gate.heading);
    var relX=x-gate.x,relZ=z-gate.z;
    var along=relX*f.x+relZ*f.z,across=relX*rt.x+relZ*rt.z;
    return Math.abs(along)<1.7&&Math.abs(across)<gate.width/2-.8;
  }
  var p=clampToRects(allRects,P.x,P.z,.8,seamOk);
  P.x=p.x;P.z=p.z;
  LEVEL.sections.forEach(function(sec){
    if(sec.gate&&!sec.cleared){
      var f=DIRS[sec.gate.heading],r=dirRight(sec.gate.heading);
      var relX=P.x-sec.gate.x,relZ=P.z-sec.gate.z;
      var along=relX*f.x+relZ*f.z,across=relX*r.x+relZ*r.z;
      if(along>-.9&&along<7&&Math.abs(across)<sec.gate.width/2+.5){
        P.x=sec.gate.x+f.x*-.9+r.x*across;
        P.z=sec.gate.z+f.z*-.9+r.z*across;
      }
    }
  });
  for(var ci=0;ci<2;ci++)levelColliders.forEach(function(c){
    if(P.y>c.h-.25)return;
    var nx=clamp(P.x,c.x0,c.x1),nz=clamp(P.z,c.z0,c.z1);
    var dx=P.x-nx,dz=P.z-nz,d=Math.hypot(dx,dz);
    if(d>=.55)return;
    if(d>.001){P.x=nx+dx/d*.55;P.z=nz+dz/d*.55}
    else P.x=(P.x-(c.x0+c.x1)/2<0?c.x0-.55:c.x1+.55);
  });
  var p2=clampToRects(allRects,P.x,P.z,.8,seamOk);
  P.x=p2.x;P.z=p2.z;
}
export function gateBlocksProjectile(prevX,prevZ,newX,newZ,y){
  if(!LEVEL.active||y>6.6)return false;
  for(var i=0;i<LEVEL.sections.length;i++){
    var sec=LEVEL.sections[i];
    if(sec.gate&&!sec.cleared){
      var f=DIRS[sec.gate.heading],r=dirRight(sec.gate.heading);
      var a0=(prevX-sec.gate.x)*f.x+(prevZ-sec.gate.z)*f.z;
      var a1=(newX-sec.gate.x)*f.x+(newZ-sec.gate.z)*f.z;
      if(a0===a1||(a0<0)===(a1<0))continue;
      var t=a0/(a0-a1);
      var cx=prevX+(newX-prevX)*t,cz=prevZ+(newZ-prevZ)*t;
      var across=(cx-sec.gate.x)*r.x+(cz-sec.gate.z)*r.z;
      if(Math.abs(across)<sec.gate.width/2)return true;
    }
  }
  return false;
}
function sectionAlive(sec){
  return enemies.filter(function(e){return e.alive&&e.section===sec.index}).length;
}
function updateObjective(){
  if(!LEVEL.active)return;
  var sec=LEVEL.sections[LEVEL.current];if(!sec)return;
  var remain=sec.queue.length+sectionAlive(sec);
  var text,sig;
  if(sec.def.role==="boss"){
    text=G.bossSpawned?"⚔ 討伐大型暴走機械體！":"⚠ 大型暴走機械體接近中";
    sig="boss"+(G.bossSpawned?1:0);
  }else if(sec.def.role==="start"){
    text="🎯 探索區域";
    sig="start"+LEVEL.current;
  }else if(!sec.cleared){
    text="🎯 清除敵機（剩 "+remain+"）先開閘";
    sig="fight"+LEVEL.current+"-"+remain;
  }else{
    text="✅ 區域清除！閘門已開啟";
    sig="cleared"+LEVEL.current;
  }
  if(sig===LEVEL.objectiveSig)return;
  LEVEL.objectiveSig=sig;
  var obj=$("objective");
  if(obj){obj.textContent=text;obj.classList.remove("hidden")}
  /* 唔顯示順序編號（將來大形地圖唔一定順序通過）：
     只計已清除區域數量，唔暗示先後次序或總數。 */
  var clearedCount=LEVEL.sections.filter(function(x){
    return x.cleared&&x.def.role!=="start"&&x.def.role!=="boss"}).length;
  $("waveLabel").textContent=sec.def.role==="boss"?"BOSS BATTLE":
    "已清除 "+clearedCount+" 區";
  $("remainNum").textContent=sec.def.role==="boss"?"—":remain;
  $("killNum").textContent=G.kills;
}
/* 小地圖：探索式揭示，只畫玩家實際到達過（visited）嘅區域；
   未到達區域完全唔畫，唔留半透明輪廓或區號。
   縮放用固定比例（168 設計像素顯示 112 世界單位）並以玩家為中心，
   唔用全圖 bounds fit：咁樣初始畫面同揭示新區時都唔會洩露
   未探索地圖嘅總大小、形狀或延伸方向，亦唔會因揭示而突然跳 zoom。
   已揭示區域會隨玩家移動平滑相對移動；座標唔取整，避免跳格。
   backing 尺寸跟 CSS 顯示尺寸 × DPR（上限 2），只喺尺寸真變先 resize。 */
export var mapStats={staticRedraws:0,frames:0,visitedDrawn:0,scale:0,
  centeredOnPlayer:true,outlineSegments:0,sharedWalls:0,gateOpenings:0};
/* 區間相減：由 [a,b] 扣走一組 [c,d]，回傳剩低嘅區間 */
function subtractIntervals(a,b,cuts){
  var parts=[[a,b]];
  cuts.forEach(function(cut){
    var next=[];
    parts.forEach(function(p){
      if(cut[1]<=p[0]+.01||cut[0]>=p[1]-.01){next.push(p);return}
      if(cut[0]>p[0]+.01)next.push([p[0],Math.min(cut[0],p[1])]);
      if(cut[1]<p[1]-.01)next.push([Math.max(cut[1],p[0]),p[1]]);
    });
    parts=next;
  });
  return parts.filter(function(p){return p[1]-p[0]>.01});
}
/* 一區嘅 union 外輪廓線段：逐矩形逐邊，扣走「邊外側俾同區
   另一矩形接住/包住」嘅部分（L/T/斜向/轉彎區內部接邊同
   重疊部分），剩低先係真正外牆。線段 {axis,c,a,b,sec}：
   axis "v" = x=c、z 由 a 到 b；"h" = z=c、x 由 a 到 b。 */
function sectionOutline(sec){
  var segs=[];
  sec.rectsWorld.forEach(function(r,ri){
    var edges=[
      {axis:"v",c:r.x0,a:r.z0,b:r.z1,dir:-1},
      {axis:"v",c:r.x1,a:r.z0,b:r.z1,dir:1},
      {axis:"h",c:r.z0,a:r.x0,b:r.x1,dir:-1},
      {axis:"h",c:r.z1,a:r.x0,b:r.x1,dir:1}];
    edges.forEach(function(e){
      var cuts=[];
      sec.rectsWorld.forEach(function(o,oi){
        if(oi===ri)return;
        var covered=e.axis==="v"
          ?(e.dir<0?(o.x0<e.c-.01&&o.x1>=e.c-.01):(o.x1>e.c+.01&&o.x0<=e.c+.01))
          :(e.dir<0?(o.z0<e.c-.01&&o.z1>=e.c-.01):(o.z1>e.c+.01&&o.z0<=e.c+.01));
        if(!covered)return;
        var lo=e.axis==="v"?o.z0:o.x0,hi=e.axis==="v"?o.z1:o.x1;
        if(hi>e.a+.01&&lo<e.b-.01)cuts.push([Math.max(lo,e.a),Math.min(hi,e.b)]);
      });
      subtractIntervals(e.a,e.b,cuts).forEach(function(p){
        segs.push({axis:e.axis,c:e.c,a:p[0],b:p[1],sec:sec});
      });
    });
  });
  /* 去重：重疊矩形可能產生完全重合嘅外邊 */
  return segs.filter(function(sg,i){
    return !segs.some(function(o,j){
      return j<i&&o.axis===sg.axis&&Math.abs(o.c-sg.c)<.01&&
        Math.abs(o.a-sg.a)<.01&&Math.abs(o.b-sg.b)<.01});
  });
}
export function drawLevelMap(){
  var cv=$("minimap");if(!cv||!LEVEL.active)return;
  if(cv.classList.contains("hidden"))cv.classList.remove("hidden");
  var dpr=Math.min(2,window.devicePixelRatio||1);
  var wantW=Math.max(2,Math.round((cv.clientWidth||132)*dpr));
  var wantH=Math.max(2,Math.round((cv.clientHeight||132)*dpr));
  if(cv.width!==wantW||cv.height!==wantH){cv.width=wantW;cv.height=wantH}
  var W=cv.width,H=cv.height,u=W/168;
  var sc=u*1.5; /* 固定比例：1 世界單位 = 1.5 設計像素（再乘 backing 縮放 u） */
  function mx(x){return W/2+(x-P.x)*sc}
  function mz(z){return H/2+(z-P.z)*sc}
  var ctx=cv.getContext("2d");
  ctx.clearRect(0,0,W,H);
  ctx.fillStyle="rgba(8,20,40,.82)";ctx.fillRect(0,0,W,H);
  var visited=LEVEL.sections.filter(function(sec){return sec.visited});
  /* 填色：逐矩形填（同區同色，接邊唔描邊所以唔會有粗線）；
     唔畫區域數字，將來大形地圖唔一定順序通過，編號無意義。 */
  visited.forEach(function(sec){
    ctx.fillStyle=sec.def.role==="boss"?"rgba(255,71,87,.55)":
      sec.index===LEVEL.current?"rgba(255,216,61,.75)":
      sec.cleared?"rgba(81,255,138,.5)":"rgba(125,215,255,.45)";
    /* 單一路徑填 union：重疊矩形（T 形）只填一次，
       唔會半透明疊兩次變淺色塊露出內部形狀。 */
    ctx.beginPath();
    sec.rectsWorld.forEach(function(r){
      ctx.rect(mx(r.x0),mz(r.z0),(r.x1-r.x0)*sc,(r.z1-r.z0)*sc);
    });
    ctx.fill();
  });
  /* 外輪廓：每區只描 union 外邊。相鄰已揭示區域共用邊：
     閘口通道留開口（唔描），其餘共用牆只畫一條幼分界，
     唔會兩區各描一次變粗邊；唔相鄰區域貼邊同樣幼分界。 */
  var allSegs=[];
  visited.forEach(function(sec){
    sectionOutline(sec).forEach(function(sg){allSegs.push(sg)});
  });
  function sharedCuts(sg){
    var cuts=[];
    allSegs.forEach(function(o){
      if(o.sec===sg.sec||o.axis!==sg.axis||Math.abs(o.c-sg.c)>.01)return;
      var lo=Math.max(sg.a,o.a),hi=Math.min(sg.b,o.b);
      if(hi>lo+.01)cuts.push([lo,hi]);
    });
    return cuts;
  }
  /* 閘口開口區間：相鄰兩區都已揭示嗰陣，閘門通道嗰段唔描 */
  var openings=[];
  LEVEL.sections.forEach(function(sec,i){
    var nxt=LEVEL.sections[i+1];
    if(!nxt||!sec.visited||!nxt.visited||!sec.shape.portalWidth)return;
    var w=sec.shape.portalWidth;
    openings.push({axis:Math.abs(sec.exitHeading%2)===0?"h":"v",
      c:Math.abs(sec.exitHeading%2)===0?sec.exit.z:sec.exit.x,
      a:(Math.abs(sec.exitHeading%2)===0?sec.exit.x:sec.exit.z)-w/2,
      b:(Math.abs(sec.exitHeading%2)===0?sec.exit.x:sec.exit.z)+w/2});
  });
  function openingCuts(axis,c){
    return openings.filter(function(o){
      return o.axis===axis&&Math.abs(o.c-c)<.01;
    }).map(function(o){return[o.a,o.b]});
  }
  function drawSeg(axis,c,a,b){
    ctx.beginPath();
    if(axis==="v"){ctx.moveTo(mx(c),mz(a));ctx.lineTo(mx(c),mz(b))}
    else{ctx.moveTo(mx(a),mz(c));ctx.lineTo(mx(b),mz(c))}
    ctx.stroke();
  }
  var drawnSegs=0;
  allSegs.forEach(function(sg){
    var sec=sg.sec;
    ctx.strokeStyle=sec.index===LEVEL.current?"#ffffff":"rgba(190,225,255,.7)";
    ctx.lineWidth=(sec.index===LEVEL.current?2:1)*u;
    subtractIntervals(sg.a,sg.b,sharedCuts(sg)).forEach(function(p){
      drawSeg(sg.axis,sg.c,p[0],p[1]);drawnSegs++;
    });
  });
  /* 共用牆幼分界（去重，只畫一次；閘口段扣走留開口） */
  var walls=[];
  allSegs.forEach(function(sg){
    sharedCuts(sg).forEach(function(cut){
      subtractIntervals(cut[0],cut[1],openingCuts(sg.axis,sg.c))
        .forEach(function(p){
          var dup=walls.some(function(w){
            return w.axis===sg.axis&&Math.abs(w.c-sg.c)<.01&&
              Math.abs(w.a-p[0])<.01&&Math.abs(w.b-p[1])<.01});
          if(!dup)walls.push({axis:sg.axis,c:sg.c,a:p[0],b:p[1]});
        });
    });
  });
  ctx.strokeStyle="rgba(190,225,255,.35)";ctx.lineWidth=1*u;
  walls.forEach(function(w){drawSeg(w.axis,w.c,w.a,w.b)});
  /* 玩家固定喺小地圖中心，只畫自身朝向線（逐幀、分數座標） */
  var px=W/2,pz=H/2;
  ctx.strokeStyle="#ffffff";ctx.lineWidth=2*u;ctx.lineCap="round";
  ctx.beginPath();ctx.moveTo(px,pz);
  ctx.lineTo(px+Math.sin(P.ry)*9*u,pz+Math.cos(P.ry)*9*u);ctx.stroke();
  ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(px,pz,3.4*u,0,7);ctx.fill();
  mapStats.visitedDrawn=visited.length;mapStats.scale=sc;mapStats.frames++;
  mapStats.outlineSegments=drawnSegs;mapStats.sharedWalls=walls.length;
  mapStats.gateOpenings=openings.length;
}
export function beginLevel(){
  var quest=currentQuest();
  $("seedLabel").textContent="地圖種子 SEED "+LEVEL.seed;
  $("seedLabel").classList.remove("hidden");
  showBanner("MISSION START",quest.name,false,2200);
  LEVEL.objectiveSig="";updateObjective();drawLevelMap();
}
/* 每幀：所在區判定 / 分區生成 / 清區開閘 / Boss 觸發 / 分段顯示 */
export function updateLevel(dt){
  if(!LEVEL.active||G.mode!=="playing")return;
  var containing=LEVEL.sections.filter(function(s){
    return pointInRects(s.rectsWorld,P.x,P.z,-.5);
  });
  /* 探索揭示：玩家實際踏入區域 footprint 先標記 visited；
     唔用擴大咗嘅 containing，避免未過界就提前揭示下一區。 */
  LEVEL.sections.forEach(function(s){
    if(pointInRects(s.rectsWorld,P.x,P.z,0))s.visited=true;
  });
  var idx=LEVEL.current;
  if(containing.length){
    idx=containing[containing.length-1].index;
    /* 企喺閘口重疊邊界：未清區嗰陣留返喺未清嗰區 */
    var firstUncleared=containing.filter(function(s){return!s.cleared})[0];
    if(firstUncleared&&firstUncleared.index<idx)idx=firstUncleared.index;
  }else{
    var bd=1e18;
    LEVEL.sections.forEach(function(s){
      var d=Math.hypot(P.x-s.centerX,P.z-s.centerZ);
      if(d<bd){bd=d;idx=s.index}
    });
  }
  if(idx!==LEVEL.current){
    LEVEL.current=idx;G.wave=idx+1;LEVEL.objectiveSig="";
    var sec0=LEVEL.sections[idx];
    if(sec0.def.role!=="boss"&&!sec0.cleared)
      showBanner("新區域","清除敵機開閘",false,1600);
  }
  var sec=LEVEL.sections[LEVEL.current];
  if(!sec.spawned){
    sec.spawned=true;sec.spawnTimer=.3;
  }
  if(sec.spawned&&sec.queue.length){
    sec.spawnTimer-=dt;
    var aliveTotal=enemies.filter(function(e){return e.alive}).length;
    if(sec.spawnTimer<=0&&aliveTotal<MAX_ALIVE){
      sec.spawnTimer=.65;
      var item=sec.queue.shift();
      var e=spawnEnemy(item.type,item.x,item.z);
      e.section=sec.index;
      e.bounds=sec.bounds;
      updateHUD();
    }
  }
  LEVEL.sections.forEach(function(s){
    if(s.def.role!=="boss"&&s.spawned&&!s.cleared&&
       !s.queue.length&&sectionAlive(s)===0){
      s.cleared=true;LEVEL.objectiveSig="";
      if(s.index<LEVEL.sections.length-1){
        showBanner("區域清除！","閘門已開啟",false,1800);
        SFX.heal();
        P.hp=clamp(P.hp+16,0,P.maxHp);P.we=P.maxWe;
        spawnDmgNum(P.x,P.y+3,P.z,"HP +16 回復","ice",20);
        spawnParticles(s.exit.x,2,s.exit.z,40,0x51ff8a,7,.7,1.4,4,4);
      }
      updateHUD(true);
    }
    if(s.gate&&s.cleared&&s.gate.openT<1){
      s.gate.openT=Math.min(1,s.gate.openT+dt/.8);
      var t=s.gate.openT;
      s.gate.energy.material.color.setHex(0x51ff8a);
      s.gate.energy.material.opacity=.34*(1-t);
      s.gate.energy.scale.y=1-t*.92;
      s.gate.energy.position.y=3.3*(1-t*.92);
      s.gate.energy.visible=t<1;
      s.gate.bands.forEach(function(b){
        b.material.opacity=.8*(1-t);b.visible=t<1;
      });
    }
  });
  var bossSec=LEVEL.sections[LEVEL.sections.length-1];
  if(LEVEL.current===bossSec.index&&!G.bossSpawned){
    if(LEVEL.bossTimer===0){
      LEVEL.bossTimer=2.4;
      var quest=currentQuest();
      showBanner("⚠ WARNING ⚠",quest.boss.warningSub,true,2300);
      SFX.warn();G.shake=Math.max(G.shake,.35);
      $("waveLabel").textContent="BOSS BATTLE";
      $("speedlines").style.opacity=.5;
      setTimeout(function(){$("speedlines").style.opacity=0},900);
      LEVEL.objectiveSig="";
    }
    LEVEL.bossTimer-=dt;
    if(LEVEL.bossTimer<=0){
      G.bossSpawned=true;
      var quest2=currentQuest();
      var bp=secToWorld(bossSec,0,bossSec.shape.depth-15);
      var boss=spawnEnemy(quest2.boss.type,bp.x,bp.z);
      var bf=DIRS[bossSec.heading];
      boss.ry=Math.atan2(-bf.x,-bf.z);
      boss.section=bossSec.index;
      boss.bounds=bossSec.bounds;
      $("bossbar").classList.remove("hidden");
      showBanner(quest2.boss.name,quest2.boss.sub,true,2100);
      G.shake=Math.max(G.shake,.45);SFX.boom(false);
      LEVEL.objectiveSig="";updateHUD();
    }
  }
  drawLevelMap(); /* 逐幀：靜態層有快取，只畫玩家標記，唔跳格 */
  updateLevelVisibility();
  updateObjective();
}
