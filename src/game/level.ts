// @ts-nocheck
/* ================= 圖狀探索關卡（按任務分級） =================
   LEVEL_PROFILES 按任務揀複雜度：冰原 simple 9 區（含 Boss 前回復區）/2 核心，
   熔爐 complex 13 區（含回復區）/3 核心，將來新任務加 profile 就得。
   區域以節點/邊圖連接，唔係線性順序：固定出發區（零怪）→
   中樞分左右分支；complex 另有環路/捷徑同可選死路寶箱區。
   普通連接全部開放，玩家可自選次序、返轉頭或繞路；
   只有 Boss 閘封鎖，要收集分佈喺分支嘅核心先開。
   核心裝置有護盾，清晒所在區敵機先可以行近收集。
   遊戲內唔顯示區域名、走法提示或區域數字；小地圖只畫到達過
   嘅區域，未到達完全唔顯示。種子決定區塊形狀/鏡像，complex
   另決定捷徑邊開關、寶箱區位置同核心喺候選區入面嘅分佈；
   規劃器驗證圖連通、核心可達、Boss 閘前可達同 footprint 唔重疊。
   區塊本地座標 u=左右、v=由南向北；footprint 係矩形聯集，
   多出口、牆身、碰撞、小地圖 union 全部跟呢組矩形行。
   兩關共用系統：主題色由 quest.map.theme 揀，Boss 弱點掉落不變。 */
import * as THREE from 'three';
import { arenaGroup, barrels, obstacles, resetArenaObstacles, spawnBarrels } from './arena';
import { SFX } from './audio';
import { showBanner, spawnDmgNum, spawnParticles } from './fx';
import { updateHUD } from './hud';
import { box, cyl, glowMat, gradientMap, part, scene, sph, toon } from './scene';
import { grantItem } from './save';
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
  {id:"preboss",name:"回復區",role:"preboss",layout:"preboss",shape:"prebossFixed",
   canTurn:false,mix:[0,0,0],minHeavy:0,barrels:0},
  {id:"boss",name:"決戰區",role:"boss",layout:"boss",shape:"bossWide",
   canTurn:false,mix:[0,0,0],minHeavy:0,barrels:3}
];
export var SECTION_BY_ID={};
SECTION_DEFS.forEach(function(d){SECTION_BY_ID[d.id]=d});
export var MID_DRAW=4; /* 相容舊 hooks；圖狀地圖唔再抽中段 */
export var LEVEL_X_HALF=21;      /* 相容舊 hooks：約最闊區塊半闊 */
export var MAX_ALIVE=8;          /* 同時存活敵人上限（其餘排隊生成） */
export var CORE_TOTAL=3;
export var GRAPH_PITCH=48;
/* 圖節點 registry：key / 角色 / 格位 / 基礎敵數 / 佈局池。
   gx 向東、gy 向北；K 係可選死路寶箱區，格位由種子喺候選位揀。 */
export var GRAPH_NODES=[
  {key:"start",role:"start",gx:0,gy:0,count:0,layouts:["start"]},
  {key:"hub",role:"hub",gx:0,gy:1,count:4,layouts:["swarm","turret","open"]},
  {key:"west1",role:"branch",gx:-1,gy:1,count:5,layouts:["cover","open","depot"]},
  {key:"west2",role:"core",gx:-1,gy:2,count:7,coreCandidate:true,layouts:["turret","crossfire","swarm"]},
  {key:"west3",role:"core",gx:-1,gy:3,count:7,coreCandidate:true,layouts:["crossfire","cover","turret"]},
  {key:"east1",role:"branch",gx:1,gy:1,count:5,layouts:["open","depot","cover"]},
  {key:"east2",role:"core",gx:1,gy:2,count:7,coreCandidate:true,layouts:["swarm","turret","crossfire"]},
  {key:"east3",role:"core",gx:1,gy:3,count:7,coreCandidate:true,layouts:["cover","crossfire","turret"]},
  {key:"center",role:"connector",gx:0,gy:2,count:5,layouts:["crossfire","open","cover"]},
  {key:"gate",role:"gate",gx:0,gy:3,count:7,layouts:["elite"]},
  {key:"preboss",role:"preboss",gx:0,gy:4,count:0,layouts:["preboss"]},
  {key:"boss",role:"boss",gx:0,gy:5,count:0,layouts:["boss"]},
  {key:"reward",role:"reward",gx:-2,gy:2,count:5,layouts:["depot","cover","open"]}
];
/* 圖邊 registry：main/boss 必有；shortcut 種子可關 1–2 條，
   規劃器逐次驗證連通同環路，唔合格就重抽，保證唔卡關。 */
export var GRAPH_EDGES=[
  ["start","hub","main"],["hub","west1","main"],["hub","east1","main"],
  ["west1","west2","main"],["west2","west3","main"],
  ["east1","east2","main"],["east2","east3","main"],
  ["gate","preboss","boss"],["preboss","boss","seal"],
  ["hub","center","shortcut"],["west2","center","shortcut"],
  ["east2","center","shortcut"],["center","gate","shortcut"],
  ["west3","gate","shortcut"],["east3","gate","shortcut"]
];
export var REWARD_ATTACHMENTS=[
  {gx:-2,gy:2,to:"west2"},{gx:2,gy:2,to:"east2"},
  {gx:-2,gy:1,to:"west1"},{gx:2,gy:1,to:"east1"},
  {gx:-2,gy:3,to:"west3"},{gx:2,gy:3,to:"east3"}
];

/* 簡單版（冰原）：9 區（連回復區）、2 核心、無寶箱死路，開局敵少同弱。
   舊版得一張固定菱形圖、核心永遠左右深處兩區、形狀池得 2–3 個，
   玩來玩去佈局一樣。而家種子揀拓撲模板（連左右鏡像）、核心喺
   四個分支區入面揀兩個（唔同邊）、形狀池擴大；敵數跟核心位置
   浮動但總數保持 21：中樞 2、核心區 4（1 重炮台）、非核心分支
   3（零重炮台）、閘前 5（1 重炮台）。 */
export var SIMPLE_GRAPH_NODES=[
  {key:"start",role:"start",gx:0,gy:0,count:0,layouts:["start"]},
  {key:"hub",role:"hub",gx:0,gy:1,count:2,
   layouts:["open","swarm","cover","depot"],mix:[.75,.25,0],minHeavy:0},
  {key:"west1",role:"branch",gx:-1,gy:1,count:3,coreCandidate:true,
   layouts:["open","depot","cover","crossfire"],
   mix:[.67,.33,0],minHeavy:0},
  {key:"east1",role:"branch",gx:1,gy:1,count:3,coreCandidate:true,
   layouts:["depot","open","cover","crossfire"],
   mix:[.67,.33,0],minHeavy:0},
  {key:"west2",role:"core",gx:-1,gy:2,count:4,coreCandidate:true,
   layouts:["cover","swarm","open","crossfire","turret"],
   mix:[.5,.25,.25],minHeavy:1},
  {key:"east2",role:"core",gx:1,gy:2,count:4,coreCandidate:true,
   layouts:["swarm","cover","open","crossfire","turret"],
   mix:[.5,.25,.25],minHeavy:1},
  {key:"gate",role:"gate",gx:0,gy:2,count:5,
   layouts:["elite","turret","crossfire"],mix:[.6,.2,.2],minHeavy:1},
  {key:"preboss",role:"preboss",gx:0,gy:3,count:0,layouts:["preboss"]},
  {key:"boss",role:"boss",gx:0,gy:4,count:0,layouts:["boss"]}
];
export var SIMPLE_GRAPH_EDGES=[
  ["start","hub","main"],["hub","west1","main"],["hub","east1","main"],
  ["west1","west2","main"],["east1","east2","main"],
  ["west2","gate","main"],["east2","gate","main"],
  ["gate","preboss","boss"],["preboss","boss","seal"]
];
/* 簡單版拓撲模板：pos 覆寫節點格位、edges 覆寫連接；
   種子再左右鏡像成張圖。全部 8 區（另加回復區）、正交相鄰、Boss 唔喺閘南邊。 */
export var SIMPLE_TEMPLATES=[
  {id:"diamond",name:"雙分支菱形",minCycles:1,
   pos:{start:[0,0],hub:[0,1],west1:[-1,1],east1:[1,1],
     west2:[-1,2],east2:[1,2],gate:[0,2],boss:[0,3]},
   edges:SIMPLE_GRAPH_EDGES},
  {id:"ring",name:"環路捷徑",minCycles:2,
   pos:{start:[0,0],hub:[0,1],west1:[-1,1],east1:[1,1],
     west2:[-1,2],east2:[1,2],gate:[0,2],boss:[0,3]},
   edges:SIMPLE_GRAPH_EDGES.concat([["hub","gate","main"]])},
  {id:"tSplit",name:"橫向 T 分叉",minCycles:0,
   pos:{start:[0,0],hub:[0,1],west1:[-1,1],west2:[-2,1],
     east1:[1,1],east2:[2,1],gate:[0,2],boss:[0,3]},
   edges:[["start","hub","main"],["hub","west1","main"],
     ["west1","west2","main"],["hub","east1","main"],
     ["east1","east2","main"],["hub","gate","main"],["gate","preboss","boss"],["preboss","boss","seal"]]},
  {id:"spine",name:"縱深主幹",minCycles:0,
   pos:{start:[0,0],hub:[0,1],west1:[-1,1],east1:[1,1],
     west2:[0,2],east2:[0,3],gate:[0,4],boss:[0,5]},
   edges:[["start","hub","main"],["hub","west1","main"],
     ["hub","east1","main"],["hub","west2","main"],
     ["west2","east2","main"],["east2","gate","main"],["gate","preboss","boss"],["preboss","boss","seal"]]},
  {id:"fork",name:"單邊死路分叉",minCycles:0,
   pos:{start:[0,0],hub:[0,1],west1:[-1,1],west2:[-1,2],
     gate:[0,2],boss:[0,3],east1:[1,1],east2:[2,1]},
   edges:[["start","hub","main"],["hub","west1","main"],
     ["west1","west2","main"],["west2","gate","main"],
     ["hub","east1","main"],["east1","east2","main"],["gate","preboss","boss"],["preboss","boss","seal"]]},
  {id:"zigzag",name:"之字轉彎",minCycles:1,
   pos:{start:[0,0],hub:[0,1],east1:[1,1],east2:[1,2],
     west1:[0,2],west2:[-1,2],gate:[-1,3],boss:[-1,4]},
   edges:[["start","hub","main"],["hub","east1","main"],
     ["east1","east2","main"],["east2","west1","main"],
     ["west1","west2","main"],["west2","gate","main"],
     ["hub","west1","main"],["gate","preboss","boss"],["preboss","boss","seal"]]},
  {id:"horseshoe",name:"馬蹄迴環",minCycles:1,
   pos:{start:[0,0],hub:[0,1],west1:[-1,1],west2:[-1,2],
     east2:[0,2],east1:[1,2],gate:[1,3],boss:[1,4]},
   edges:[["start","hub","main"],["hub","west1","main"],
     ["west1","west2","main"],["west2","east2","main"],
     ["east2","east1","main"],["east1","gate","main"],
     ["hub","east2","main"],["gate","preboss","boss"],["preboss","boss","seal"]]},
  {id:"steps",name:"階梯側入 Boss",minCycles:0,
   pos:{start:[0,0],hub:[0,1],west1:[-1,1],west2:[-1,2],
     east1:[1,1],east2:[1,2],gate:[1,3],boss:[2,3]},
   edges:[["start","hub","main"],["hub","west1","main"],
     ["west1","west2","main"],["hub","east1","main"],
     ["east1","east2","main"],["east2","gate","main"],["gate","preboss","boss"],["preboss","boss","seal"]]}
];
/* 地圖複雜度 profile registry：quest.level.profile 揀。
   加新複雜度 = 加一筆（節點/邊/核心數/最少環路/捷徑移除數）。 */
export var LEVEL_PROFILES={
  simple:{id:"simple",nodes:SIMPLE_GRAPH_NODES,edges:SIMPLE_GRAPH_EDGES,
    templates:SIMPLE_TEMPLATES,corePairs:[["west2","east2"],["west1","east2"],
      ["west2","east1"],["west1","east1"]],
    rewardAttachments:[],coreTotal:2,minCycles:0,removeShortcuts:[0,0]},
  complex:{id:"complex",nodes:GRAPH_NODES,edges:GRAPH_EDGES,
    rewardAttachments:REWARD_ATTACHMENTS,coreTotal:CORE_TOTAL,
    minCycles:2,removeShortcuts:[1,2]}
};
export function levelProfile(id){
  return LEVEL_PROFILES[id]||LEVEL_PROFILES.complex;
}

/* 方向：0 北 1 東 2 南 3 西；forward / right 單位向量 */
export var DIRS=[{x:0,z:-1,name:"北",arrow:"↑"},{x:1,z:0,name:"東",arrow:"→"},
  {x:0,z:1,name:"南",arrow:"↓"},{x:-1,z:0,name:"西",arrow:"←"}];
function dirRight(h){var f=DIRS[h];return{x:-f.z,z:f.x}}
function dirTheta(h){var f=DIRS[h];return Math.atan2(-f.x,-f.z)}

/* ---------- 形狀模板（圖狀版） ----------
   rects: [u0,v0,u1,v1] 聯集，v 由南(0)向北(48)；每區佔一格
   48x48，footprint 最多伸到格邊同鄰區接合。多出口由 portals
   決定，出口嗰邊加通道臂伸到格邊，牆身喺出口留開口。 */
function shapeFor(def,kind,mirror,portals){
  var s=mirror<0?-1:1,rects,mainWidth=36,depth=48,name=kind;
  switch(kind){
    case "startFixed":rects=[[-15,0,15,28]];mainWidth=30;depth=28;name="固定出發區";break; /* 出發區唔出怪，縮細做 30x28（舊 36x40） */
    case "prebossFixed":rects=[[-13,10,13,38]];mainWidth=26;depth=38;name="固定回復區";break; /* Boss 閘後小區：固定形狀、零怪、回復裝置 */
    case "bossWide":rects=[[-21,0,21,48]];mainWidth=42;name="寬決戰場";break;
    case "wideOffset":rects=[[-21,0,21,48]];mainWidth=42;name="寬區";break;
    case "lAlcove":rects=[[-13,0,13,48],s>0?[13,16,24,48]:[-24,16,-13,48]];
      mainWidth=26;name="L形凹位";break;
    case "tBranch":rects=[[-13,0,13,48],[-22,30,22,48]];mainWidth=26;name="T形分支";break;
    case "tElite":rects=[[-15,0,15,48],[-23,30,23,48]];mainWidth=30;name="T形守門";break;
    case "ring":rects=[[-20,0,20,48]];mainWidth=40;name="環形繞島";break;
    case "longOffset":rects=[[-15,0,15,48]];mainWidth=30;name="窄長區";break;
    case "narrow":rects=[[-11,0,11,48]];mainWidth=22;name="窄長通道";break;
    case "diagonal":rects=s>0?[[-18,0,6,16],[-12,16,12,32],[-6,32,18,48]]
      :[[-6,0,18,16],[-12,16,12,32],[-18,32,6,48]];
      mainWidth=36;name="斜向階梯";break;
    default:rects=[[-18,0,18,48]];name="方形區";break;
  }
  (portals||[]).forEach(function(pt){
    if(pt.side==="east")rects.push([8,16,24,32]);
    else if(pt.side==="west")rects.push([-24,16,-8,32]);
    else if(pt.side==="north"&&depth<48&&kind!=="startFixed")rects.push([-8,depth-2,8,48]); /* 出發區北邊本身已貼格邊 */
    else if(pt.side==="south")rects.push([-8,0,8,10]);
  });
  return{kind:kind,name:name,rects:rects,entryU:0,exitU:0,exitV:depth,
    exitTurn:0,portalWidth:16,mainWidth:mainWidth,depth:depth};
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
  wallBoxes:[],wallFadeables:[],turns:0,headings:[],mapTimer:0,edges:[],coresCollected:0,
  coresTotal:CORE_TOTAL,bossGateOpen:false,bossGateSealed:false,bossGate:null,sealGate:null,
  removedShortcuts:[],rewardKind:null,validation:null};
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
function shuffleWith(rng,arr){
  var a=arr.slice();
  for(var i=a.length-1;i>0;i--){
    var j=Math.floor(rng()*(i+1));var t=a[i];a[i]=a[j];a[j]=t;
  }
  return a;
}
export function levelSequenceForSeed(seed){
  return planLevel(seed).sections.map(function(s){return s.key});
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
function graphReachable(nodeKeys,edges,from,excludeBoss){
  var adj={};nodeKeys.forEach(function(k){adj[k]=[]});
  edges.forEach(function(e){
    if(excludeBoss&&e.kind==="boss")return;
    adj[e.a].push(e.b);adj[e.b].push(e.a);
  });
  var seen={},stack=[from];seen[from]=true;
  while(stack.length){
    var k=stack.pop();
    (adj[k]||[]).forEach(function(n){
      if(!seen[n]){seen[n]=true;stack.push(n)}
    });
  }
  return seen;
}
/* 圖驗證：唔入 Boss 區都要去到所有核心同 Boss 閘前區域；
   全部節點連通、至少兩個環路、footprint 唔重疊。 */
export function validatePlan(plan){
  var errors=[],keys=plan.sections.map(function(s){return s.key});
  var seen=graphReachable(keys,plan.edges,"start",true);
  var seenAll=graphReachable(keys,plan.edges,"start",false);
  keys.forEach(function(k){
    if(!seenAll[k])errors.push("unreachable:"+k);
    if(k!=="boss"&&k!=="preboss"&&!seen[k])errors.push("preBossUnreachable:"+k);
  });
  plan.cores.forEach(function(k){if(!seen[k])errors.push("coreUnreachable:"+k)});
  if(plan.cores.length!==(plan.coreTotal||CORE_TOTAL))errors.push("coreCount:"+plan.cores.length);
  if(!seen.gate)errors.push("gateUnreachable");
  var cycles=plan.edges.length-keys.length+1;
  if(cycles<(plan.minCycles==null?2:plan.minCycles))errors.push("cycles:"+cycles);
  var overlap=false;
  for(var a=0;a<plan.sections.length&&!overlap;a++)
    for(var b=a+1;b<plan.sections.length&&!overlap;b++)
      for(var ra=0;ra<plan.sections[a].rectsWorld.length&&!overlap;ra++)
        for(var rb=0;rb<plan.sections[b].rectsWorld.length;rb++)
          if(rectsOverlap(plan.sections[a].rectsWorld[ra],
             plan.sections[b].rectsWorld[rb])){overlap=true;break}
  if(overlap)errors.push("overlap");
  return{ok:errors.length===0,errors:errors,cycles:cycles,overlap:overlap,
    reachable:Object.keys(seenAll).length,preBossReachable:Object.keys(seen).length,
    coreReachable:plan.cores.every(function(k){return !!seen[k]}),
    bossGateReachable:!!seen.gate};
}
/* 圖規劃：種子揀寶箱位、核心分佈、捷徑開關、佈局同鏡像。
   捷徑關閉要過 validatePlan 先接受，唔合格重抽；全開係 fallback。 */
export function planLevel(seed,profileId){
  var profile=levelProfile(profileId);
  var rng=makeRng(seed);
  var rewardAt=profile.rewardAttachments.length?
    profile.rewardAttachments[Math.floor(rng()*profile.rewardAttachments.length)]:null;
  /* 簡單版：種子揀拓撲模板 + 成圖左右鏡像 + 核心配對（左右各一，
     深淺組合隨機）；複雜版保持原有候選抽核心。 */
  var template=profile.templates?
    profile.templates[Math.floor(rng()*profile.templates.length)]:null;
  var mapMirror=template?(rng()<.5?-1:1):1;
  var cores=profile.corePairs?
    profile.corePairs[Math.floor(rng()*profile.corePairs.length)].slice():
    shuffleWith(rng,profile.nodes.filter(function(n){
      return n.coreCandidate}).map(function(n){return n.key})).slice(0,profile.coreTotal);
  var rewardKind=rewardAt?(rng()<.5?"equipment":"capsules"):null;
  var layoutPick={},mirrors={},layoutFlips={};
  /* 形狀抽籤保底多樣性：中段區至少 4 種唔同佈局，唔合格重抽 */
  for(var drawTry=0;drawTry<24;drawTry++){
    profile.nodes.forEach(function(n){
      layoutPick[n.key]=n.layouts[Math.floor(rng()*n.layouts.length)];
    });
    var distinct={};
    profile.nodes.forEach(function(n){
      if(n.role!=="start"&&n.role!=="boss")distinct[layoutPick[n.key]]=1;
    });
    if(Object.keys(distinct).length>=4||!template)break;
  }
  profile.nodes.forEach(function(n){
    mirrors[n.key]=(n.key==="start"||n.key==="boss")?1:(rng()<.5?-1:1);
    layoutFlips[n.key]=rng()<.5?-1:1; /* 障礙佈局左右翻轉 */
  });
  function buildPlan(removed){
    var nodes=profile.nodes.map(function(n){
      var c=n.key==="reward"&&rewardAt?{gx:rewardAt.gx,gy:rewardAt.gy}:n;
      var gx=c.gx,gy=c.gy;
      if(template&&template.pos[n.key]){
        gx=template.pos[n.key][0]*mapMirror;gy=template.pos[n.key][1];
      }
      /* 回復區固定插喺 Boss 閘同 Boss 之間：回復區佔原 Boss 格，
         Boss 沿閘→Boss 方向再推一格，模板拓撲/方向唔變。 */
      if(template&&(n.key==="preboss"||n.key==="boss")){
        var gp=template.pos.gate,bp=template.pos.boss;
        var ddx=(bp[0]-gp[0])*mapMirror,ddy=bp[1]-gp[1];
        gx=bp[0]*mapMirror+(n.key==="boss"?ddx:0);
        gy=bp[1]+(n.key==="boss"?ddy:0);
      }
      var hasCore=cores.indexOf(n.key)>=0;
      var count=n.count,mix=n.mix||null,minHeavy=n.minHeavy;
      /* 簡單版分支區：有核心先升做 4 敵 1 重炮台，冇核心 3 敵零重炮，
         核心搬去邊區總數都係 21，開局難度唔變。 */
      if(template&&(n.role==="branch"||n.role==="core")){
        count=hasCore?4:3;
        mix=hasCore?[.5,.25,.25]:[.67,.33,0];
        minHeavy=hasCore?1:0;
      }
      return{key:n.key,role:n.role,gx:gx,gy:gy,count:count,
        mix:mix,minHeavy:minHeavy,
        coreCandidate:!!n.coreCandidate,hasCore:hasCore,
        reward:n.key==="reward",layoutId:layoutPick[n.key],
        mirror:mirrors[n.key],layoutFlip:layoutFlips[n.key]};
    });
    var byKey={};nodes.forEach(function(n){byKey[n.key]=n});
    var edges=(template?template.edges:profile.edges).filter(function(e){
      return removed.indexOf(e[0]+"|"+e[1])<0;
    }).map(function(e){return{a:e[0],b:e[1],kind:e[2]}});
    if(rewardAt)edges.push({a:rewardAt.to,b:"reward",kind:"optional"});
    /* 邊幾何：連接點係兩格中心中點，heading 由 a 去 b */
    edges.forEach(function(e){
      var A=byKey[e.a],B=byKey[e.b];
      e.ax=A.gx*GRAPH_PITCH;e.az=-A.gy*GRAPH_PITCH;
      e.bx=B.gx*GRAPH_PITCH;e.bz=-B.gy*GRAPH_PITCH;
      e.x=(e.ax+e.bx)/2;e.z=(e.az+e.bz)/2;
      e.heading=B.gy>A.gy?0:B.gx>A.gx?1:B.gy<A.gy?2:3;
      e.width=(e.kind==="boss"||e.kind==="seal")?24:16;
      e.locked=e.kind==="boss";
    });
    var sections=nodes.map(function(n,index){
      var def=SECTION_BY_ID[n.layoutId];
      var centerX=n.gx*GRAPH_PITCH,centerZ=-n.gy*GRAPH_PITCH;
      var origin={x:centerX,z:centerZ+(n.role==="start"?4:24)}; /* 出發區 depth28，北邊貼格邊接中樞 */
      var portals=[];
      edges.forEach(function(e){
        var other=null,heading=null;
        if(e.a===n.key){other=e.b;heading=e.heading}
        else if(e.b===n.key){other=e.a;heading=(e.heading+2)%4}
        else return;
        var side=["north","east","south","west"][heading];
        portals.push({to:other,edge:e,heading:heading,side:side,
          c:heading%2===0?0:24,u:e.x-origin.x,v:origin.z-e.z,
          x:e.x,z:e.z,width:e.width,locked:e.locked});
      });
      var shape=shapeFor(def,def.shape,n.mirror,portals);
      var rectsWorld=shape.rects.map(function(rect){
        return rectWorld(origin,0,rect)});
      return{key:n.key,id:n.key,index:index,role:n.role,def:def,
        layoutId:n.layoutId,gx:n.gx,gy:n.gy,count:n.count,
        coreCandidate:n.coreCandidate,hasCore:n.hasCore,reward:n.reward,
        mix:n.mix,minHeavy:n.minHeavy,
        shape:shape,shapeKind:shape.kind,shapeName:shape.name,
        mirror:n.mirror,layoutFlip:n.layoutFlip,
        heading:0,exitHeading:0,portals:portals,
        neighbors:portals.map(function(p){return p.to}),
        centerX:centerX,centerZ:centerZ,origin:origin,
        entry:portals.length?{x:portals[0].x,z:portals[0].z}:{x:centerX,z:centerZ},
        exit:portals.length?{x:portals[0].x,z:portals[0].z}:{x:centerX,z:centerZ},
        rectsWorld:rectsWorld};
    });
    var bounds={xMin:1e9,xMax:-1e9,zMin:1e9,zMax:-1e9};
    sections.forEach(function(s){s.rectsWorld.forEach(function(rw){
      bounds.xMin=Math.min(bounds.xMin,rw.x0);bounds.xMax=Math.max(bounds.xMax,rw.x1);
      bounds.zMin=Math.min(bounds.zMin,rw.z0);bounds.zMax=Math.max(bounds.zMax,rw.z1);
    })});
    var plan={seed:seed,profile:profile.id,coreTotal:profile.coreTotal,
      template:template?template.id:null,
      templateName:template?template.name:null,mapMirror:mapMirror,
      minCycles:template?template.minCycles:profile.minCycles,
      sections:sections,edges:edges,cores:cores.slice(),
      rewardAt:rewardAt,rewardKind:rewardKind,removedShortcuts:removed.slice(),
      bounds:bounds,turns:0,headings:sections.map(function(){return 0}),
      overlap:false};
    plan.validation=validatePlan(plan);
    plan.overlap=plan.validation.overlap;
    return plan;
  }
  var shortcutIds=(template?template.edges:profile.edges)
    .filter(function(e){return e[2]==="shortcut"})
    .map(function(e){return e[0]+"|"+e[1]});
  for(var attempt=0;attempt<80;attempt++){
    var rc=profile.removeShortcuts;
    var removeCount=rc[0]===rc[1]?rc[0]:(rng()<.45?rc[1]:rc[0]);
    var removed=shuffleWith(rng,shortcutIds).slice(0,removeCount);
    var plan=buildPlan(removed);
    if(plan.validation.ok){plan.attempts=attempt+1;return plan}
  }
  var fb=buildPlan([]);fb.attempts=80;fb.fallback=true;return fb;
}
function composeEnemies(def,count,quest,rng,node){
  if(!count)return [];
  var mix=node&&node.mix?node.mix:def.mix;
  var minHeavy=node&&node.minHeavy!=null?node.minHeavy:def.minHeavy;
  var total=count+(quest.level&&quest.level.enemyBonus||0);
  var counts=mix.map(function(m){return Math.round(m*total)});
  if(counts[2]<minHeavy)counts[2]=minHeavy;
  var sum=counts[0]+counts[1]+counts[2];
  while(sum>total){
    var mi=counts[0]>=counts[1]&&counts[0]>=counts[2]?0:counts[1]>=counts[2]?1:2;
    if(mi===2&&counts[2]<=minHeavy)mi=counts[0]>=counts[1]?0:1;
    counts[mi]--;sum--;
  }
  while(sum<total){counts[0]++;sum++}
  /* 簡單版敵人組合變化：近戰/飛行互換一隻，重炮台數唔變，
     總數同難度唔變但每局組合唔同。 */
  if(node&&node.mix&&total>=3&&rng()<.6){
    if(rng()<.5&&counts[0]>=2){counts[0]--;counts[1]++}
    else if(counts[1]>=1&&counts[0]>=1){counts[1]--;counts[0]++}
  }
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
  var ob={x:w.x,z:w.z,r:r,h:h,grp:grp,kind:kind||"crate",section:sec.index};
  obstacles.push(ob);return ob;
}
/* 核心/寶箱用完要連碰撞一齊移除：裝置 grp 隱藏咗但 obstacle
   留低就會變空氣牆（玩家行唔過原位置又睇唔到嘢）。 */
function removeObstacle(ob){
  if(!ob)return;
  var i=obstacles.indexOf(ob);
  if(i>=0)obstacles.splice(i,1);
}
/* 佈局座標：x = u（會跟區塊主闊縮放）、z = -v（入口 0、出口 -depth） */
function layoutPoint(sec,x,z,inset){
  /* 障礙佈局左右翻轉（種子決定）：同一 layout 都有兩種擺法 */
  var p=clampLocal(sec,x*sec.xScale*(sec.layoutFlip||1),-z,inset==null?2:inset);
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
/* footprint 周邊牆：逐 rect 邊切段，扣走內部接邊同入口/出口開口。
   開口唔可以成段 portal 闊度照扣：portal 闊過鄰區 footprint
   接邊嗰陣（斜向區北邊只得 -6..18、Boss 閘闊 24 開口 -12..12；
   東/西入 Boss 通道臂只闊 16、閘開口闊 24），扣晒就會喺開口
   邊緣留一段冇牆望穿地圖外（seed 844778）。所以開口段要逐段
   查鄰區 footprint 喺牆外側接唔接得住，接唔住嗰段照砌牆，
   真出口先留空。 */
function buildPerimeterWalls(sec,theme,planByKey){
  var shape=sec.shape,rects=shape.rects;
  var portals=(sec.portals||[]).map(function(pt){
    return{edge:pt.side,c:pt.c,w:pt.width,to:pt.to};});
  function portalAt(edge,mid){
    for(var i=0;i<portals.length;i++){
      var p=portals[i];
      if(p.edge===edge&&Math.abs(mid-p.c)<p.w/2-.01)return p;
    }
    return null;
  }
  function neighborCovers(p,mu,mv,nu,nv){
    var nb=planByKey&&planByKey[p.to];
    if(!nb)return true; /* 冇鄰區資料就跟舊行為留開口 */
    var w=secToWorld(sec,mu-nu*.6,mv-nv*.6);
    return nb.rectsWorld.some(function(r){
      return w.x>=r.x0-.01&&w.x<=r.x1+.01&&w.z>=r.z0-.01&&w.z<=r.z1+.01;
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
        /* 鄰區 footprint 邊界座標都要切：成段只用中點判定會
           誤判——中點接得住但段尾接唔住嗰截照樣冇牆
           （回復區南臂 -8..8 對斜向閘前區 -18..6，6..8 缺牆）。 */
        var nb=planByKey&&planByKey[p.to];
        if(nb)nb.rectsWorld.forEach(function(rw){
          var cs=horiz?[rw.x0-sec.origin.x,rw.x1-sec.origin.x]
            :[sec.origin.z-rw.z0,sec.origin.z-rw.z1];
          cs.forEach(function(c){if(c>e.a&&c<e.b)cuts.push(c)});
        });
      });
      cuts.sort(function(x,y){return x-y});
      for(var i=0;i<cuts.length-1;i++){
        var a=cuts[i],b=cuts[i+1];if(b-a<.4)continue;
        var mid=(a+b)/2;
        var mu=horiz?mid:e.fixed,mv=horiz?e.fixed:mid;
        /* 外側一點仲喺 footprint 入面 = 內部接邊，唔起牆 */
        if(localPointInShape(shape,mu-e.nu*.15,mv-e.nv*.15,0))continue;
        var portal=portalAt(e.edge,mid);
        if(portal&&neighborCovers(portal,mu,mv,e.nu,e.nv))continue;
        /* 本地 xz：x=u, z=-v；內法線 n=(nu,-nv)；牆方向 d=(n.z,-n.x) */
        var nx=e.nu,nz=-e.nv,dx=nz,dz=-nx;
        var ry=Math.atan2(-dz,dx);
        /* 長牆切段（每段 <=6）逐段淡出：只淡擋視線嗰小段，
           相鄰段保持不透明；牆身連光帶/飾邊同組一齊淡。
           檢測盒用牆身實際範圍（中心向外 .55、厚連飾邊約 1.4）：
           舊版盒向內脹 .75，玩家貼牆企就入咗盒，邊個方向都當擋，
           未擋嘅側牆無故透明。盒沿牆方向唔外脹，段與段唔重疊。 */
        var chunks=Math.max(1,Math.ceil((b-a)/6));
        for(var ci=0;ci<chunks;ci++){
          var ca=a+(b-a)*ci/chunks,cb=a+(b-a)*(ci+1)/chunks,cm=(ca+cb)/2;
          var cmu=horiz?cm:e.fixed,cmv=horiz?e.fixed:cm;
          var grp=wallRun(sec,theme,cmu-e.nu*.55,-(cmv-e.nv*.55),cb-ca,ry);
          var w1=secToWorld(sec,(horiz?ca:e.fixed)-e.nu*.55,
            (horiz?e.fixed:ca)-e.nv*.55);
          var w2=secToWorld(sec,(horiz?cb:e.fixed)-e.nu*.55,
            (horiz?e.fixed:cb)-e.nv*.55);
          var alongX=Math.abs(w2.x-w1.x)>=Math.abs(w2.z-w1.z);
          var wbox=alongX?
            [Math.min(w1.x,w2.x),-.3,w1.z-.7,Math.max(w1.x,w2.x),8.5,w1.z+.7]:
            [w1.x-.7,-.3,Math.min(w1.z,w2.z),w1.x+.7,8.5,Math.max(w1.z,w2.z)];
          LEVEL.wallBoxes.push(wbox);
          LEVEL.wallFadeables.push({grp:grp,kind:"wall",opacity:.16,boxes:[wbox]});
        }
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
      B(6,mid-5);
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
        /* 欄杆成條入淡出（舊版只有中心圓柱，兩端擋視線唔淡） */
        var r1=secToWorld(sec,s*5.2,-bz0),r2=secToWorld(sec,s*5.2,-bz1);
        var railAlongX=Math.abs(r2.x-r1.x)>=Math.abs(r2.z-r1.z);
        LEVEL.wallFadeables.push({grp:rail,kind:"rail",opacity:.16,boxes:[railAlongX?
          [Math.min(r1.x,r2.x),0,r1.z-.35,Math.max(r1.x,r2.x),1.35,r1.z+.35]:
          [r1.x-.35,0,Math.min(r1.z,r2.z),r1.x+.35,1.35,Math.max(r1.z,r2.z)]]});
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
    case "preboss":
      /* 固定小區零怪：回復裝置喺中央（buildHealDevice），
         角落少少箱同燈柱，唔好阻通道 */
      crate(sec,theme,-9,-14,true,null,rng,true);
      crate(sec,theme,9,-34,false,null,rng,true);
      lightPole(sec,theme,-10,-24,true);lightPole(sec,theme,10,-24,true);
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
      var bsignGrp=new THREE.Group();bsignGrp.position.set(0,10.4,zN+.2);
      sec.grp.add(bsignGrp);
      var bsign=new THREE.Mesh(new THREE.PlaneGeometry(16,4),
        new THREE.MeshBasicMaterial({map:signTexture(
          ["⚠ WARNING ⚠","大型暴走機械體"],accentCss)}));
      bsignGrp.add(bsign);
      /* 招牌入淡出：高鏡頭俯視時擋視線都要透明，唔好剩一塊牌 */
      var bs1=secToWorld(sec,-8,sec.shape.depth-.2),
          bs2=secToWorld(sec,8,sec.shape.depth-.2);
      var bsAlongX=Math.abs(bs2.x-bs1.x)>=Math.abs(bs2.z-bs1.z);
      LEVEL.wallFadeables.push({grp:bsignGrp,kind:"sign",opacity:.16,boxes:[bsAlongX?
        [Math.min(bs1.x,bs2.x),8.3,bs1.z-.2,Math.max(bs1.x,bs2.x),12.5,bs1.z+.2]:
        [bs1.x-.2,8.3,Math.min(bs1.z,bs2.z),bs1.x+.2,12.5,Math.max(bs1.z,bs2.z)]]});
      break;
    }
  }
  /* 形狀專屬佈局：環形島 / T 分支凹位 / L 凹位 / 轉彎臂 */
  var shape=sec.shape,s=sec.mirror;
  if(shape.kind==="ring"){
    /* 環島掩體四邊錯開留角位開口：舊版四面完整圍死，
       敵人可以生喺島入面出唔到、玩家又打唔到。 */
    barrier(sec,theme,-2.5,mid-9,10,true,2.7,true);
    barrier(sec,theme,2.5,mid+9,10,true,2.7,true);
    barrier(sec,theme,-7.5,mid-3,12,false,2.7,true);
    barrier(sec,theme,7.5,mid+3,12,false,2.7,true);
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

/* 連接框：每條圖邊砌一次。普通連接開放；Boss 邊加能量閘，
   集齊 3 核心先開。唔掛招牌，唔提示方向。 */
function buildEdgeFrame(secA,secB,edge,theme){
  var pw=edge.width;
  var u=edge.x-secA.origin.x,v=secA.origin.z-edge.z;
  var grp=new THREE.Group();grp.position.set(u,0,-v);
  grp.rotation.y=edge.heading===0?0:edge.heading===1?-Math.PI/2:
    edge.heading===2?Math.PI:Math.PI/2;
  secA.grp.add(grp);
  var postX=pw/2+.7;
  [-1,1].forEach(function(sd){
    var post=new THREE.Group();post.position.set(sd*postX,0,0);grp.add(post);
    part(post,box(2,8.6,2),theme.wallDark,0,4.3,0,{receive:true});
    part(post,box(2.3,.8,2.3),edge.locked?0xff4757:theme.accent,0,8.9,0);
    part(post,box(.45,6.4,.45),edge.locked?0xff4757:theme.trim,-sd*1.15,3.6,0,
      {mat:glowMat(edge.locked?0xff4757:theme.trim,.95),outline:false,shadow:false});
    var ry=grp.rotation.y;
    var lx=u+sd*postX*Math.cos(ry),lz=-v-sd*postX*Math.sin(ry);
    addObstacle(secA,lx,-lz,1.55,8.6,post,"pillar");
  });
  part(grp,box(pw+3,1.1,2),theme.wallDark,0,8.6,0,{receive:true});
  part(grp,box(pw+3,.3,.3),edge.locked?0xff4757:theme.trim,0,7.95,1.05,
    {mat:glowMat(edge.locked?0xff4757:theme.trim,.9),outline:false,shadow:false});
  /* 閘門框（柱+橫樑+光帶+能量牆）入牆淡出清單：鏡頭喺閘後都
     睇得清，能量牆同光帶跟框一齊淡，唔剩浮空紅線。開閘動畫
     直接寫 opacity 嗰陣會暫時覆蓋淡出值，開完即隱藏，唔打架。 */
  var horizF=edge.heading%2===0;
  LEVEL.wallFadeables.push({grp:grp,kind:"gate",opacity:.16,boxes:[horizF?
    [edge.x-pw/2-1.8,0,edge.z-1.1,edge.x+pw/2+1.8,9.3,edge.z+1.1]:
    [edge.x-1.1,0,edge.z-pw/2-1.8,edge.x+1.1,9.3,edge.z+pw/2+1.8]]});
  if(!edge.locked&&edge.kind!=="seal")return null;
  /* seal 邊（回復區→Boss）：平時開放冇能量牆，玩家入 Boss 區
     深處先封鎖，唔俾返回復區重用/走出 Boss 區。 */
  var isSeal=edge.kind==="seal";
  var energy=new THREE.Mesh(new THREE.PlaneGeometry(pw-1,6.6),
    new THREE.MeshBasicMaterial({color:0xff4757,transparent:true,opacity:.34,
      side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false}));
  energy.position.set(0,3.3,0);energy.renderOrder=6;grp.add(energy);
  /* 能量牆/光帶唔入遮擋淡出：applyFade 會 cache 首次見到嘅
     opacity 做 base，開閘後先俾淡出掃到嗰陣 base=0，封鎖動畫
     寫返 .34 之後一有 fade 變化就俾覆寫返 0，成幅牆消失。
     改由 updateLevel 逐幀跟 openT 同閘框 _fadeAmt 自己計
     opacity（真擋視線半透明但有下限，封鎖後持續可見）。 */
  energy.userData._noFade=true;
  var bands=[];
  for(var i=0;i<4;i++){
    var band=part(grp,box(pw-1,.22,.12),0xff8a9b,0,1+i*1.7,.1,
      {mat:glowMat(0xff6b81,.8),outline:false,shadow:false});
    band.material=band.material.clone();
    band.userData._noFade=true;bands.push(band);
  }
  var gate={grp:grp,energy:energy,bands:bands,openT:isSeal?1:0,edge:edge,
    x:edge.x,z:edge.z,heading:edge.heading,width:pw,
    from:edge.a,to:edge.b,seal:isSeal};
  if(isSeal){energy.visible=false;bands.forEach(function(b){b.visible=false})}
  secA.gates.push(gate);
  if(isSeal)LEVEL.sealGate=gate;else LEVEL.bossGate=gate;
  return gate;
}
/* 核心/寶箱位置：候選點入面揀離障礙同出口最遠、喺 footprint 內嘅 */
function deviceSpot(sec,rng){
  var candidates=[[0,38],[-12,38],[12,38],[0,10],[-12,10],[12,10],[0,24],[-16,24],[16,24],
    [-8,32],[8,32],[-8,16],[8,16]];
  var best=null,bestScore=-1;
  candidates.forEach(function(c){
    if(!localPointInShape(sec.shape,c[0],c[1],3))return;
    var w=secToWorld(sec,c[0],c[1]);
    var dObs=1e9;
    obstacles.forEach(function(o){
      if(o.section===sec.index)dObs=Math.min(dObs,Math.hypot(o.x-w.x,o.z-w.z)-o.r);
    });
    var dPortal=1e9;
    sec.portals.forEach(function(pt){
      dPortal=Math.min(dPortal,Math.hypot(pt.x-w.x,pt.z-w.z));});
    /* 種子擾動：核心/寶箱位置每局唔同，但仍偏好離障礙同出口遠 */
    var score=Math.min(dObs,10)+Math.min(dPortal,14)+(rng?rng()*7:0);
    if(score>bestScore){bestScore=score;best={u:c[0],v:c[1],x:w.x,z:w.z}}
  });
  if(!best){var w2=secToWorld(sec,0,24);best={u:0,v:24,x:w2.x,z:w2.z}}
  return best;
}
function buildCoreDevice(sec,theme,rng){
  var spot=deviceSpot(sec,rng);
  var grp=new THREE.Group();grp.position.set(spot.u,0,-spot.v);sec.grp.add(grp);
  part(grp,cyl(2.2,2.7,.7,18),theme.wallDark,0,.35,0,{receive:true});
  part(grp,cyl(1.1,1.5,1.6,12),theme.wall,0,1.4,0);
  var ring=new THREE.Mesh(new THREE.RingGeometry(2.7,3.15,36),
    new THREE.MeshBasicMaterial({color:0xffd83d,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.06;grp.add(ring);
  var core=new THREE.Mesh(new THREE.OctahedronGeometry(1.15),
    glowMat(0xffd83d,1));
  core.position.y=3.4;grp.add(core);
  var halo=new THREE.Mesh(new THREE.TorusGeometry(1.75,.09,8,36),
    glowMat(theme.trim,.95));
  halo.position.y=3.4;halo.rotation.x=Math.PI/2.4;grp.add(halo);
  var shield=new THREE.Mesh(new THREE.SphereGeometry(2.65,20,14),
    new THREE.MeshBasicMaterial({color:0xff4757,transparent:true,opacity:.22,
      side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false}));
  shield.position.y=3.1;shield.renderOrder=7;grp.add(shield);
  part(grp,cyl(.18,.18,1.2,8),theme.trim,0,2.55,0,
    {mat:glowMat(theme.trim,.9),outline:false,shadow:false});
  var coreOb=addObstacle(sec,spot.u,spot.v,2.5,4.6,grp,"pillar");
  sec.core={grp:grp,core:core,halo:halo,shield:shield,obstacle:coreOb,x:spot.x,z:spot.z,
    u:spot.u,v:spot.v,collected:false};
}
function buildRewardChest(sec,theme,rng){
  var spot=deviceSpot(sec,rng);
  var grp=new THREE.Group();grp.position.set(spot.u,0,-spot.v);sec.grp.add(grp);
  part(grp,cyl(2.5,2.9,.5,18),theme.wallDark,0,.25,0,{receive:true});
  part(grp,box(3.2,1.7,2.2),0x8a5a2e,0,1.35,0,{receive:true});
  part(grp,box(3.35,.45,2.35),theme.accent,0,2.05,0);
  var lid=new THREE.Group();lid.position.set(0,2.25,-1.1);grp.add(lid);
  part(lid,box(3.2,.75,2.2),0xa86f35,0,.35,1.1,{receive:true});
  part(lid,box(3.35,.3,2.35),theme.trim,0,.72,1.1,
    {mat:glowMat(theme.trim,.85),outline:false,shadow:false});
  var gem=new THREE.Mesh(new THREE.OctahedronGeometry(.65),glowMat(0x51ff8a,1));
  gem.position.y=3.6;grp.add(gem);
  var shield=new THREE.Mesh(new THREE.SphereGeometry(2.8,20,14),
    new THREE.MeshBasicMaterial({color:0xff4757,transparent:true,opacity:.18,
      side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false}));
  shield.position.y=2.2;shield.renderOrder=7;grp.add(shield);
  var chestOb=addObstacle(sec,spot.u,spot.v,2.4,3.2,grp,"crate");
  sec.chest={grp:grp,lid:lid,gem:gem,shield:shield,obstacle:chestOb,x:spot.x,z:spot.z,
    u:spot.u,v:spot.v,opened:false};
}

/* 回復裝置：Boss 閘後回復區中央，行近 E 使用一次回滿 HP，
   用後變暗唔可再用；滿血唔消耗（tryUseHealDevice）。 */
function buildHealDevice(sec,theme){
  var grp=new THREE.Group();grp.position.set(0,0,-24);sec.grp.add(grp);
  part(grp,cyl(2.4,2.9,.6,18),theme.wallDark,0,.3,0,{receive:true});
  part(grp,cyl(1,1.4,1.7,12),theme.wall,0,1.4,0);
  var ring=new THREE.Mesh(new THREE.RingGeometry(2.9,3.35,36),
    new THREE.MeshBasicMaterial({color:0x51ff8a,side:THREE.DoubleSide,
      transparent:true,opacity:.9}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.06;grp.add(ring);
  var crossV=part(grp,box(.85,2.6,.85),0x1fd66a,0,3.6,0,
    {mat:glowMat(0x1fd66a,.9),outline:false,shadow:false});
  var crossH=part(grp,box(2.6,.85,.85),0x1fd66a,0,3.6,0,
    {mat:glowMat(0x1fd66a,.9),outline:false,shadow:false});
  var halo=new THREE.Mesh(new THREE.SphereGeometry(2.3,20,14),
    new THREE.MeshBasicMaterial({color:0x51ff8a,transparent:true,opacity:.16,
      side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false}));
  halo.position.y=3.4;halo.renderOrder=7;grp.add(halo);
  var w=secToWorld(sec,0,24);
  var ob=addObstacle(sec,0,24,2.1,4.6,grp,"pillar");
  sec.heal={grp:grp,cross:[crossV,crossH],ring:ring,halo:halo,obstacle:ob,
    x:w.x,z:w.z,used:false};
}
export var healPromptActive=false;
export function tryUseHealDevice(){
  if(!LEVEL.active||G.mode!=="playing")return false;
  var sec=LEVEL.sections.filter(function(s){return s.heal})[0];
  if(!sec||sec.heal.used)return false;
  if(Math.hypot(P.x-sec.heal.x,P.z-sec.heal.z)>4.6)return false;
  if(P.hp>=P.maxHp){
    spawnDmgNum(P.x,P.y+2.9,P.z,"HP 全滿・唔消耗","ice",16);
    SFX.empty();return true;
  }
  sec.heal.used=true;
  P.hp=P.maxHp;P.healT=.8;
  sec.heal.cross.forEach(function(c){
    c.material=c.material.clone();c.material.color.setHex(0x3a4a42);
    c.material.opacity=.35;c.material.blending=THREE.NormalBlending;
  });
  sec.heal.ring.material.color.setHex(0x3a4a42);
  sec.heal.ring.material.opacity=.4;
  sec.heal.halo.visible=false;
  LEVEL.objectiveSig="";
  spawnParticles(sec.heal.x,2.6,sec.heal.z,70,0x51ff8a,8,.9,1.5,5,5);
  showBanner("✚ 回復裝置","HP 已回滿・裝置已用完",false,2000);
  SFX.heal();updateHUD(true);
  return true;
}

/* ---------- 敵人生成可達性（grid BFS） ----------
   舊生成抽樣只避障礙中心，試唔啱仲會接受最後一個位置：
   環島四面掩體圍出嘅口袋、掩體同牆夾出嘅死角都可以生怪，
   敵人出唔到、玩家打唔到，清唔到區就卡關。
   而家每區砌 grid：footprint 內、避開障礙/爆桶/深坑/閘柱，
   由每個入口 BFS；生成點只可以揀可達格。 */
function enemyAgentRadius(type){return type==="heavy"?1.55:.85}
function buildNavGrid(sec,barrelSpots,agentR){
  var cell=.75,b=sec.boundsAABB;
  var x0=Math.floor(b.x0/cell)*cell,z0=Math.floor(b.z0/cell)*cell;
  var cols=Math.ceil((b.x1-x0)/cell)+1,rows=Math.ceil((b.z1-z0)/cell)+1;
  var walk=new Uint8Array(cols*rows),reach=new Uint8Array(cols*rows);
  var clear=agentR*.7+.12;
  var secObs=obstacles.filter(function(o){
    return o.section===sec.index&&o.h>.8;});
  var secBarrels=(barrelSpots||[]).filter(function(p){
    return p.section===sec.index;});
  /* 閘門柱喺 queue 生成之後先砌，虛擬加入；位置跟 buildEdgeFrame */
  var posts=[];
  (sec.portals||[]).forEach(function(pt){
    var horiz=pt.heading%2===0,off=pt.width/2+.7;
    [-1,1].forEach(function(sd){
      posts.push({x:pt.x+(horiz?sd*off:0),z:pt.z+(horiz?0:sd*off),r:1.55});
    });
  });
  function blocked(x,z){
    if(!pointInUnionInset(sec.rectsWorld,x,z,Math.max(.85,clear)))return true;
    for(var i=0;i<secObs.length;i++){
      var o=secObs[i];
      if(Math.hypot(o.x-x,o.z-z)<o.r+clear)return true;
    }
    for(var j=0;j<posts.length;j++){
      if(Math.hypot(posts[j].x-x,posts[j].z-z)<posts[j].r+clear)return true;
    }
    for(var k=0;k<secBarrels.length;k++){
      if(Math.hypot(secBarrels[k].x-x,secBarrels[k].z-z)<.95+clear)return true;
    }
    for(var c=0;c<levelColliders.length;c++){
      var lc=levelColliders[c];
      if(x>lc.x0-clear&&x<lc.x1+clear&&z>lc.z0-clear&&z<lc.z1+clear)return true;
    }
    return false;
  }
  for(var gz=0;gz<rows;gz++)for(var gx=0;gx<cols;gx++){
    var cx=x0+(gx+.5)*cell,cz=z0+(gz+.5)*cell;
    if(!blocked(cx,cz))walk[gz*cols+gx]=1;
  }
  var queue=[];
  function seedNear(px,pz){
    var best=-1,bd=1e18;
    for(var gz2=0;gz2<rows;gz2++)for(var gx2=0;gx2<cols;gx2++){
      var idx=gz2*cols+gx2;if(!walk[idx])continue;
      var d=Math.hypot(x0+(gx2+.5)*cell-px,z0+(gz2+.5)*cell-pz);
      if(d<bd){bd=d;best=idx}
    }
    if(best>=0&&bd<7&&!reach[best]){reach[best]=1;queue.push(best)}
  }
  if(sec.portals&&sec.portals.length)
    sec.portals.forEach(function(pt){
      /* 沿出口闊度、向區內移 2 單位逐點播種：只揀最近一格
         可能揀中貼住出口嘅口袋，成區主體反而冇 BFS 到。 */
      var f=DIRS[pt.heading],r=dirRight(pt.heading);
      for(var off=-6;off<=6;off+=2)
        seedNear(pt.x-f.x*2+r.x*off,pt.z-f.z*2+r.z*off);
    });
  else seedNear(sec.centerX,sec.centerZ);
  while(queue.length){
    var cur=queue.shift(),cx2=cur%cols,cz2=(cur-cx2)/cols;
    [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(d){
      var nx=cx2+d[0],nz=cz2+d[1];
      if(nx<0||nz<0||nx>=cols||nz>=rows)return;
      var ni=nz*cols+nx;
      if(walk[ni]&&!reach[ni]){reach[ni]=1;queue.push(ni)}
    });
  }
  var walkCount=0,reachCount=0;
  for(var i2=0;i2<walk.length;i2++){walkCount+=walk[i2];reachCount+=reach[i2]}
  return{cell:cell,x0:x0,z0:z0,cols:cols,rows:rows,walk:walk,reach:reach,
    agentR:agentR,walkCount:walkCount,reachCount:reachCount,
    pocketCount:walkCount-reachCount};
}
function navGridFor(sec,type){
  if(!sec.navGrids)return null;
  return type==="heavy"?sec.navGrids.heavy:sec.navGrids.small;
}
export function enemyPointReachable(sec,x,z,type){
  var g=navGridFor(sec,type);if(!g)return false;
  var gx=Math.floor((x-g.x0)/g.cell),gz=Math.floor((z-g.z0)/g.cell);
  for(var dz=-1;dz<=1;dz++)for(var dx=-1;dx<=1;dx++){
    var nx=gx+dx,nz=gz+dz;
    if(nx<0||nz<0||nx>=g.cols||nz>=g.rows)continue;
    if(g.reach[nz*g.cols+nx])return true;
  }
  return false;
}
function spawnPointClear(sec,type,x,z,chosen,portalDist){
  var agentR=enemyAgentRadius(type);
  if(!enemyPointReachable(sec,x,z,type))return false;
  if(sec.portals.some(function(pt){
    return Math.hypot(x-pt.x,z-pt.z)<portalDist}))return false;
  if(sec.core&&Math.hypot(x-sec.core.x,z-sec.core.z)<6)return false;
  if(sec.chest&&Math.hypot(x-sec.chest.x,z-sec.chest.z)<6)return false;
  if(obstacles.some(function(o){
    return o.section===sec.index&&
      Math.hypot(o.x-x,o.z-z)<o.r+agentR*.7+1.1}))return false;
  if(chosen.some(function(p){return Math.hypot(p.x-x,p.z-z)<3.2}))return false;
  return true;
}
/* 生成點：隨機抽樣要過 BFS 可達 + 清空距離；抽唔中就掃可達格
   確定性揀位，唔再接受未驗證嘅最後位置。 */
function pickEnemySpawn(sec,type,rng,chosen){
  var shape=sec.shape;
  var areas=shape.rects.map(function(r){return(r[2]-r[0])*(r[3]-r[1])});
  var areaSum=areas.reduce(function(a,b){return a+b},0);
  for(var tries=0;tries<90;tries++){
    var pick=rng()*areaSum,ri=0;
    while(ri<areas.length-1&&pick>areas[ri]){pick-=areas[ri];ri++}
    var rect=shape.rects[ri],inset=Math.max(3,sec.enemyInset+1.5);
    var u=rect[0]+inset+rng()*Math.max(1,(rect[2]-rect[0])-inset*2);
    var v=rect[1]+inset+rng()*Math.max(1,(rect[3]-rect[1])-inset*2);
    var w=secToWorld(sec,u,v);
    if(spawnPointClear(sec,type,w.x,w.z,chosen,9))
      return{type:type,x:w.x,z:w.z,reachable:true,fallback:false};
  }
  var g=navGridFor(sec,type),cells=[];
  for(var gz=0;gz<g.rows;gz++)for(var gx=0;gx<g.cols;gx++){
    if(!g.reach[gz*g.cols+gx])continue;
    cells.push({x:g.x0+(gx+.5)*g.cell,z:g.z0+(gz+.5)*g.cell,
      score:rng()});
  }
  cells.sort(function(a,b){return a.score-b.score});
  var portalDists=[9,7,5,3.5];
  for(var pi=0;pi<portalDists.length;pi++){
    for(var ci=0;ci<cells.length;ci++){
      var c=cells[ci];
      if(spawnPointClear(sec,type,c.x,c.z,chosen,portalDists[pi]))
        return{type:type,x:c.x,z:c.z,reachable:true,fallback:true};
    }
  }
  /* 理論上唔會到：可達格至少有入口附近位置；保底揀離玩家最遠格 */
  var far=cells[0]||{x:sec.centerX,z:sec.centerZ};
  return{type:type,x:far.x,z:far.z,reachable:!!cells.length,fallback:true};
}
/* 卡死保底重新定位：揀同區可達格，離玩家一段距離，唔貼身刷出 */
function findEnemyRelocation(sec,type){
  var g=navGridFor(sec,type);if(!g)return null;
  var best=null,bestScore=-1;
  for(var gz=0;gz<g.rows;gz++)for(var gx=0;gx<g.cols;gx++){
    if(!g.reach[gz*g.cols+gx])continue;
    var x=g.x0+(gx+.5)*g.cell,z=g.z0+(gz+.5)*g.cell;
    var dP=Math.hypot(x-P.x,z-P.z);
    if(dP<7||dP>20)continue;
    if(!spawnPointClear(sec,type,x,z,[],3.5))continue;
    var score=Math.random()*6-Math.abs(dP-12)*.35;
    if(score>bestScore){bestScore=score;best={x:x,z:z}}
  }
  if(best)return best;
  return pickEnemySpawn(sec,type,Math.random,[]);
}
export function enemySpawnValidation(){
  var sections=LEVEL.sections.map(function(s){
    var pts=s.queue.map(function(q){
      return{type:q.type,x:q.x,z:q.z,
        reachable:enemyPointReachable(s,q.x,q.z,q.type),
        fallback:!!q.fallback};
    });
    return{key:s.key,layout:s.def.id,shape:s.shapeKind,total:s.total,
      queued:pts.length,points:pts,
      allReachable:pts.every(function(p){return p.reachable}),
      fallbacks:pts.filter(function(p){return p.fallback}).length,
      pocketCells:s.navGrids?s.navGrids.small.pocketCount:0,
      heavyPocketCells:s.navGrids?s.navGrids.heavy.pocketCount:0};
  });
  return{seed:LEVEL.seed,profile:LEVEL.profile,sections:sections,
    totalPoints:sections.reduce(function(a,s){return a+s.queued},0),
    allReachable:sections.every(function(s){return s.allReachable})};
}

/* ---------- 生成 / 清除 ---------- */
export function buildLevel(quest,seed){
  clearLevel();
  var theme=THEMES[quest.map.theme]==null?THEMES.ice:THEMES[quest.map.theme];
  var plan=planLevel(seed,quest.level&&quest.level.profile);
  var rng=makeRng((seed^0x9e3779b9)>>>0); /* 佈局/敵人隨機同圖規劃分流 */
  LEVEL.active=true;LEVEL.seed=seed;LEVEL.questId=quest.id;
  LEVEL.sections=[];LEVEL.current=0;LEVEL.bossTimer=0;LEVEL.objectiveSig="";
  LEVEL.showAll=false;LEVEL.wallBoxes=[];LEVEL.wallFadeables=[];LEVEL.turns=0;
  LEVEL.headings=plan.headings;LEVEL.edges=plan.edges;
  LEVEL.coresCollected=0;LEVEL.coresTotal=plan.coreTotal;LEVEL.profile=plan.profile;
  LEVEL.template=plan.template;LEVEL.templateName=plan.templateName;
  LEVEL.mapMirror=plan.mapMirror;
  LEVEL.bossGateOpen=false;LEVEL.bossGateSealed=false;LEVEL.bossGate=null;LEVEL.sealGate=null;
  LEVEL.removedShortcuts=plan.removedShortcuts;
  LEVEL.rewardKind=plan.rewardKind;LEVEL.validation=plan.validation;
  obstacles.length=0;levelColliders.length=0;
  var barrelSpots=[];
  var secByKey={},planByKey={};
  plan.sections.forEach(function(ps){planByKey[ps.key]=ps});
  plan.sections.forEach(function(ps,index){
    var def=ps.def,shape=ps.shape;
    var sec={def:def,id:ps.key,key:ps.key,role:ps.role,index:index,
      grp:new THREE.Group(),shape:shape,shapeKind:shape.kind,
      shapeName:shape.name,mirror:ps.mirror,heading:0,exitHeading:0,
      entry:ps.entry,exit:ps.exit,origin:ps.origin,rectsWorld:ps.rectsWorld,
      portals:ps.portals,neighbors:ps.neighbors,gx:ps.gx,gy:ps.gy,
      coreCandidate:ps.coreCandidate,hasCore:ps.hasCore,reward:ps.reward,
      layoutFlip:ps.layoutFlip||1,
      depth:shape.depth,xScale:Math.min(1.08,shape.mainWidth/38),
      spawned:ps.role==="start"||ps.role==="preboss",cleared:ps.role==="start"||ps.role==="preboss",
      visited:ps.role==="start",queue:[],spawnTimer:0,gates:[],gate:null,
      core:null,chest:null,heal:null,enemyInset:1.3,total:0,baseCount:ps.count};
    secByKey[sec.key]=sec;
    var bx0=1e9,bx1=-1e9,bz0=1e9,bz1=-1e9;
    sec.rectsWorld.forEach(function(rw){
      bx0=Math.min(bx0,rw.x0);bx1=Math.max(bx1,rw.x1);
      bz0=Math.min(bz0,rw.z0);bz1=Math.max(bz1,rw.z1);
    });
    sec.boundsAABB={x0:bx0,z0:bz0,x1:bx1,z1:bz1};
    sec.centerX=ps.centerX;sec.centerZ=ps.centerZ;sec.center=sec.centerZ;
    sec.grp.position.set(sec.origin.x,0,sec.origin.z);
    sec.grp.rotation.y=0;
    levelGroup.add(sec.grp);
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
    buildPerimeterWalls(sec,theme,planByKey);
    buildLayout(sec,theme,rng,barrelSpots);
    if(sec.hasCore)buildCoreDevice(sec,theme,rng);
    if(sec.reward)buildRewardChest(sec,theme,rng);
    if(sec.role==="preboss")buildHealDevice(sec,theme);
    /* 敵人組成 + 生成位置：先砌 BFS 可達 grid，生成點只揀
       入口去到、玩家打到嘅位置，唔生入封閉口袋。 */
    sec.navGrids={small:buildNavGrid(sec,barrelSpots,.85),
      heavy:buildNavGrid(sec,barrelSpots,1.55)};
    var comp=composeEnemies(def,ps.count,quest,rng,ps);
    sec.total=comp.length;
    sec.queue=[];
    comp.forEach(function(type){
      sec.queue.push(pickEnemySpawn(sec,type,rng,sec.queue));
    });
    sec.bounds={rects:sec.rectsWorld,
      clamp:function(x,z,inset){return clampToRects(sec.rectsWorld,x,z,inset||1.3)},
      contains:function(x,z,inset){return pointInUnionInset(sec.rectsWorld,x,z,inset||0)}};
    LEVEL.sections.push(sec);
  });
  /* 連接框每邊一次；Boss 邊能量閘掛喺閘前區域 */
  plan.edges.forEach(function(e){
    buildEdgeFrame(secByKey[e.a],secByKey[e.b],e,theme);
  });
  LEVEL.sections.forEach(function(sec){sec.gate=sec.gates[0]||null});
  LEVEL.xMin=plan.bounds.xMin;LEVEL.xMax=plan.bounds.xMax;
  LEVEL.zMin=plan.bounds.zMin;LEVEL.zMax=plan.bounds.zMax;
  LEVEL.xHalf=(LEVEL.xMax-LEVEL.xMin)/2;
  var startSec=secByKey.start;
  var spawnW=secToWorld(startSec,0,6); /* 固定出發區南端出生，面向北 */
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
  LEVEL.wallBoxes=[];LEVEL.wallFadeables=[];LEVEL.edges=[];LEVEL.coresCollected=0;
  LEVEL.bossGateOpen=false;LEVEL.bossGateSealed=false;LEVEL.bossGate=null;LEVEL.sealGate=null;LEVEL.validation=null;healPromptActive=false;
  levelColliders.length=0;
  resetArenaObstacles();
  var obj=$("objective");if(obj)obj.classList.add("hidden");
  var seedEl=$("seedLabel");if(seedEl)seedEl.classList.add("hidden");
  var map=$("minimap");if(map)map.classList.add("hidden");
  var fm=$("fullMapScr");if(fm)fm.classList.add("hidden");
}
export function levelInfo(){
  return{active:LEVEL.active,seed:LEVEL.seed,questId:LEVEL.questId,
    sequence:LEVEL.sections.map(function(s){return s.key}),
    names:LEVEL.sections.map(function(s){return s.def.name}),
    shapes:LEVEL.sections.map(function(s){return s.shapeKind}),
    shapeNames:LEVEL.sections.map(function(s){return s.shapeName}),
    current:LEVEL.current,
    currentKey:LEVEL.sections[LEVEL.current]?LEVEL.sections[LEVEL.current].key:null,
    totalSections:LEVEL.sections.length,
    totalEnemies:LEVEL.totalEnemies,meshCount:LEVEL.meshCount,
    profile:LEVEL.profile||null,template:LEVEL.template||null,
    templateName:LEVEL.templateName||null,mapMirror:LEVEL.mapMirror||1,
    width:LEVEL.xMax-LEVEL.xMin,length:LEVEL.zMax-LEVEL.zMin,
    bounds:{xMin:LEVEL.xMin,xMax:LEVEL.xMax,zMin:LEVEL.zMin,zMax:LEVEL.zMax},
    zMin:LEVEL.zMin,zMax:LEVEL.zMax,
    edges:LEVEL.edges.map(function(e){
      return{a:e.a,b:e.b,kind:e.kind,x:e.x,z:e.z,heading:e.heading,
        width:e.width,locked:!!e.locked};}),
    coresCollected:LEVEL.coresCollected,coresTotal:LEVEL.coresTotal,
    coreSections:LEVEL.sections.filter(function(s){return s.hasCore})
      .map(function(s){return s.key}),
    bossGateOpen:LEVEL.bossGateOpen,bossGateSealed:LEVEL.bossGateSealed,
    sealGate:LEVEL.sealGate?{x:LEVEL.sealGate.x,z:LEVEL.sealGate.z,heading:LEVEL.sealGate.heading,openT:LEVEL.sealGate.openT,
      energyVisible:LEVEL.sealGate.energy.visible,energyOpacity:LEVEL.sealGate.energy.material.opacity}:null,
    bossGate:LEVEL.bossGate?{x:LEVEL.bossGate.x,z:LEVEL.bossGate.z,heading:LEVEL.bossGate.heading,openT:LEVEL.bossGate.openT,
      energyVisible:LEVEL.bossGate.energy.visible,energyOpacity:LEVEL.bossGate.energy.material.opacity}:null,
    removedShortcuts:LEVEL.removedShortcuts.slice(),
    rewardKind:LEVEL.rewardKind,validation:LEVEL.validation,
    sections:LEVEL.sections.map(function(s){
      return{id:s.key,key:s.key,role:s.role,name:s.def.name,
        layout:s.def.id,shape:s.shapeKind,shapeName:s.shapeName,
        gx:s.gx,gy:s.gy,neighbors:s.neighbors.slice(),
        portals:s.portals.map(function(pt){
          return{to:pt.to,side:pt.side,x:pt.x,z:pt.z,width:pt.width,
            locked:!!pt.locked};}),
        centerX:s.centerX,centerZ:s.centerZ,rects:s.rectsWorld,
        total:s.total,queued:s.queue.length,spawned:s.spawned,
        cleared:s.cleared,visited:!!s.visited,
        coreCandidate:s.coreCandidate,hasCore:s.hasCore,
        coreCollected:s.core?s.core.collected:null,
        corePos:s.core?{x:s.core.x,z:s.core.z}:null,
        reward:s.reward,chestOpened:s.chest?s.chest.opened:null,
        healUsed:s.heal?s.heal.used:null,healPos:s.heal?{x:s.heal.x,z:s.heal.z}:null,
        chestPos:s.chest?{x:s.chest.x,z:s.chest.z}:null,
        gateOpen:s.gate?s.gate.openT>=1:null};
    })};
}
function updateLevelVisibility(){
  var cur=LEVEL.sections[LEVEL.current];
  LEVEL.sections.forEach(function(sec){
    sec.grp.visible=LEVEL.showAll||
      Math.hypot(P.x-sec.centerX,P.z-sec.centerZ)<122||
      sec.index===LEVEL.current||
      (cur&&cur.neighbors.indexOf(sec.key)>=0);
  });
  barrels.forEach(function(b){
    var sec=LEVEL.sections[b.section];
    if(sec)b.grp.visible=b.alive&&(LEVEL.showAll||
      Math.hypot(P.x-sec.centerX,P.z-sec.centerZ)<122);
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
    var ka=LEVEL.sections[r.sec].key,kb=LEVEL.sections[o.sec].key;
    var edge=null;
    for(var i=0;i<LEVEL.edges.length;i++){
      var e=LEVEL.edges[i];
      if((e.a===ka&&e.b===kb)||(e.a===kb&&e.b===ka)){edge=e;break}
    }
    if(!edge)return false;
    var f=DIRS[edge.heading],rt=dirRight(edge.heading);
    var relX=x-edge.x,relZ=z-edge.z;
    var along=relX*f.x+relZ*f.z,across=relX*rt.x+relZ*rt.z;
    return Math.abs(along)<1.7&&Math.abs(across)<edge.width/2-.8;
  }
  var p=clampToRects(allRects,P.x,P.z,.8,seamOk);
  P.x=p.x;P.z=p.z;
  /* 兩道閘：Boss 閘（閘前區→回復區）未集齊核心擋喺閘外；
     封鎖閘（回復區→Boss）入 Boss 後封鎖擋喺閘內，
     唔俾返回復區重用或走出 Boss 區。 */
  [[LEVEL.bossGate,!LEVEL.bossGateOpen,-.9],
   [LEVEL.sealGate,LEVEL.bossGateSealed,.9]].forEach(function(cfg){
    var gate=cfg[0];if(!gate||!cfg[1])return;
    var f=DIRS[gate.heading],r=dirRight(gate.heading);
    var relX=P.x-gate.x,relZ=P.z-gate.z;
    var along=relX*f.x+relZ*f.z,across=relX*r.x+relZ*r.z;
    if(Math.abs(across)>=gate.width/2+.5)return;
    var lim=cfg[2];
    if(lim<0?(along>lim&&along<7):(along<lim&&along>-7)){
      P.x=gate.x+f.x*lim+r.x*across;
      P.z=gate.z+f.z*lim+r.z*across;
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
  var gatesToBlock=[];
  if(LEVEL.bossGate&&!LEVEL.bossGateOpen)gatesToBlock.push(LEVEL.bossGate);
  if(LEVEL.sealGate&&LEVEL.bossGateSealed)gatesToBlock.push(LEVEL.sealGate);
  for(var gi=0;gi<gatesToBlock.length;gi++){
    var gate=gatesToBlock[gi];
    var f=DIRS[gate.heading],r=dirRight(gate.heading);
    var a0=(prevX-gate.x)*f.x+(prevZ-gate.z)*f.z;
    var a1=(newX-gate.x)*f.x+(newZ-gate.z)*f.z;
    if(a0!==a1&&(a0<0)!==(a1<0)){
      var t=a0/(a0-a1);
      var cx=prevX+(newX-prevX)*t,cz=prevZ+(newZ-prevZ)*t;
      var across=(cx-gate.x)*r.x+(cz-gate.z)*r.z;
      if(Math.abs(across)<gate.width/2)return true;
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
  var remain=sec.spawned?sec.queue.length+sectionAlive(sec):sec.total;
  var coreText="核心 "+LEVEL.coresCollected+"/"+LEVEL.coresTotal;
  var text;
  if(sec.role==="boss"){
    text=G.bossSpawned?"⚔ 討伐大型暴走機械體！":
      LEVEL.bossGateSealed?"🔒 閘門已封鎖・大型暴走機械體接近中":
      "⚠ 大型暴走機械體接近中";
  }else if(sec.core&&!sec.core.collected&&!sec.cleared){
    text="🎯 清除敵機（剩 "+remain+"）・核心裝置護盾中 ・ "+coreText;
  }else if(sec.core&&!sec.core.collected&&sec.cleared){
    text="◆ 核心裝置護盾解除・行近收集 ・ "+coreText;
  }else if(sec.chest&&!sec.chest.opened&&!sec.cleared){
    text="🎯 清除敵機（剩 "+remain+"）・寶箱封鎖中 ・ "+coreText;
  }else if(sec.chest&&!sec.chest.opened&&sec.cleared){
    text="🎁 寶箱封鎖解除・行近開啟 ・ "+coreText;
  }else if(sec.role==="preboss"){
    text=sec.heal&&!sec.heal.used?
      "✚ 回復裝置可用一次・行近㩒 E 回滿 HP ・ "+coreText:
      "✚ 回復裝置已用完・前往 Boss 區 ・ "+coreText;
  }else if(sec.role==="gate"&&!LEVEL.bossGateOpen){
    text="🔒 Boss 閘門封鎖・收集核心開啟 ・ "+coreText+
      (remain&&!sec.cleared?" ・ 殘敵 "+remain:"");
  }else if(sec.role==="gate"&&LEVEL.bossGateOpen){
    text="✅ Boss 閘門已開啟 ・ "+coreText;
  }else if(!sec.cleared&&sec.role!=="start"){
    text="🎯 清除敵機（剩 "+remain+"） ・ "+coreText;
  }else{
    text="🎯 探索區域 ・ "+coreText;
  }
  var sig=[sec.key,remain,LEVEL.coresCollected,sec.cleared?1:0,
    sec.core&&sec.core.collected?1:0,sec.chest&&sec.chest.opened?1:0,sec.heal&&sec.heal.used?1:0,
    LEVEL.bossGateOpen?1:0,LEVEL.bossGateSealed?1:0,G.bossSpawned?1:0].join("|");
  if(sig===LEVEL.objectiveSig)return;
  LEVEL.objectiveSig=sig;
  var obj=$("objective");
  if(obj){obj.textContent=text;obj.classList.remove("hidden")}
  $("waveLabel").textContent=sec.role==="boss"?"BOSS BATTLE":
    "◆ 核心 "+LEVEL.coresCollected+"/"+LEVEL.coresTotal;
  $("remainNum").textContent=sec.role==="boss"?"—":remain;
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
export var fullMapStats={visitedDrawn:0,scale:0,coresDrawn:0,chestsDrawn:0,
  bounds:null,frames:0};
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
/* 小地圖同全地圖共用繪圖：都只畫 visited 區域、union 外輪廓、
   無區域名/數字/走法提示。小地圖固定比例以玩家為中心；全地圖
   用已探索範圍 bounds fit 畫面，唔用全圖 bounds，唔洩露未探索
   地圖總大小或延伸方向。全地圖另標已到達區嘅核心/寶箱狀態。 */
function drawMap(cv,full){
  if(!cv||!LEVEL.active)return;
  var dpr=Math.min(2,window.devicePixelRatio||1);
  var wantW=Math.max(2,Math.round((cv.clientWidth||(full?720:132))*dpr));
  var wantH=Math.max(2,Math.round((cv.clientHeight||(full?560:132))*dpr));
  if(cv.width!==wantW||cv.height!==wantH){cv.width=wantW;cv.height=wantH}
  var W=cv.width,H=cv.height;
  var visited=LEVEL.sections.filter(function(sec){return sec.visited});
  var u,sc,cx,cz;
  if(full){
    var x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;
    visited.forEach(function(sec){sec.rectsWorld.forEach(function(r){
      x0=Math.min(x0,r.x0);x1=Math.max(x1,r.x1);
      z0=Math.min(z0,r.z0);z1=Math.max(z1,r.z1);});});
    if(!visited.length){x0=P.x-20;x1=P.x+20;z0=P.z-20;z1=P.z+20}
    var pad=34*dpr;
    sc=Math.min((W-pad*2)/Math.max(1,x1-x0),(H-pad*2)/Math.max(1,z1-z0));
    sc=Math.min(sc,7*dpr); /* 只探索一區時唔好放大到失真 */
    cx=(x0+x1)/2;cz=(z0+z1)/2;u=Math.max(1,W/720);
    fullMapStats.bounds={x0:x0,x1:x1,z0:z0,z1:z1};
  }else{
    u=W/168;sc=u*1.5;cx=P.x;cz=P.z;
  }
  function mx(x){return W/2+(x-cx)*sc}
  function mz(z){return H/2+(z-cz)*sc}
  var ctx=cv.getContext("2d");
  ctx.clearRect(0,0,W,H);
  ctx.fillStyle="rgba(8,20,40,.82)";ctx.fillRect(0,0,W,H);
  /* 填色：逐矩形填（同區同色，接邊唔描邊所以唔會有粗線）；
     唔畫區域數字，將來大形地圖唔一定順序通過，編號無意義。 */
  visited.forEach(function(sec){
    ctx.fillStyle=sec.role==="boss"?"rgba(255,71,87,.55)":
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
  /* 連接開口區間：圖邊兩端都已揭示先留開口；未揭示嗰邊唔畫，
     唔會由開口洩露未探索區域形狀。 */
  var openings=[];
  var secByKey={};LEVEL.sections.forEach(function(sec){secByKey[sec.key]=sec});
  LEVEL.edges.forEach(function(e){
    var A=secByKey[e.a],B=secByKey[e.b];
    if(!A||!B||!A.visited||!B.visited)return;
    var horiz=e.heading%2===0;
    openings.push({axis:horiz?"h":"v",c:horiz?e.z:e.x,
      a:(horiz?e.x:e.z)-e.width/2,b:(horiz?e.x:e.z)+e.width/2});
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
  /* 全地圖標記：只標已到達區域入面嘅核心/寶箱，唔洩露未探索位置 */
  var coresDrawn=0,chestsDrawn=0,healsDrawn=0;
  if(full){
    visited.forEach(function(sec){
      if(sec.core){
        var kx=mx(sec.core.x),kz=mz(sec.core.z),kr=11*u;
        ctx.beginPath();ctx.moveTo(kx,kz-kr);ctx.lineTo(kx+kr,kz);
        ctx.lineTo(kx,kz+kr);ctx.lineTo(kx-kr,kz);ctx.closePath();
        if(sec.core.collected){
          ctx.strokeStyle="#8fb6d9";ctx.lineWidth=2.4*u;ctx.stroke();
          ctx.strokeStyle="#8fb6d9";ctx.beginPath();
          ctx.moveTo(kx-kr*.45,kz);ctx.lineTo(kx-kr*.1,kz+kr*.4);
          ctx.lineTo(kx+kr*.5,kz-kr*.4);ctx.stroke();
        }else{
          ctx.fillStyle="#ffd83d";ctx.fill();
          ctx.strokeStyle="#111";ctx.lineWidth=2*u;ctx.stroke();
        }
        coresDrawn++;
      }
      if(sec.heal){
        var ex=mx(sec.heal.x),ez=mz(sec.heal.z),es=9*u;
        ctx.fillStyle=sec.heal.used?"rgba(143,182,217,.45)":"#51ff8a";
        ctx.strokeStyle=sec.heal.used?"#8fb6d9":"#111";ctx.lineWidth=2*u;
        ctx.beginPath();
        ctx.rect(ex-es*.35,ez-es,es*.7,es*2);
        ctx.rect(ex-es,ez-es*.35,es*2,es*.7);
        ctx.fill();ctx.stroke();
        healsDrawn++;
      }
      if(sec.chest){
        var hx=mx(sec.chest.x),hz=mz(sec.chest.z),hs=10*u;
        ctx.fillStyle=sec.chest.opened?"rgba(143,182,217,.45)":"#ff9f43";
        ctx.strokeStyle=sec.chest.opened?"#8fb6d9":"#111";ctx.lineWidth=2*u;
        ctx.beginPath();ctx.rect(hx-hs,hz-hs*.75,hs*2,hs*1.5);ctx.fill();ctx.stroke();
        ctx.beginPath();ctx.moveTo(hx-hs,hz-hs*.25);ctx.lineTo(hx+hs,hz-hs*.25);ctx.stroke();
        if(sec.chest.opened){
          ctx.beginPath();ctx.moveTo(hx-hs*.45,hz+hs*.25);
          ctx.lineTo(hx-hs*.1,hz+hs*.55);ctx.lineTo(hx+hs*.5,hz-hs*.05);ctx.stroke();
        }
        chestsDrawn++;
      }
    });
  }
  /* 玩家位置+朝向（小地圖喺中心；全地圖跟世界座標） */
  var px=mx(P.x),pz=mz(P.z),pr=full?13*u:9*u;
  ctx.strokeStyle="#ffffff";ctx.lineWidth=2*u;ctx.lineCap="round";
  ctx.beginPath();ctx.moveTo(px,pz);
  ctx.lineTo(px+Math.sin(P.ry)*pr,pz+Math.cos(P.ry)*pr);ctx.stroke();
  ctx.fillStyle="#ffffff";ctx.beginPath();
  ctx.arc(px,pz,(full?5:3.4)*u,0,7);ctx.fill();
  ctx.strokeStyle="#111";ctx.lineWidth=1.6*u;ctx.stroke();
  if(full){
    fullMapStats.visitedDrawn=visited.length;fullMapStats.scale=sc;
    fullMapStats.coresDrawn=coresDrawn;fullMapStats.chestsDrawn=chestsDrawn;fullMapStats.healsDrawn=healsDrawn;
    fullMapStats.frames++;
  }else{
    mapStats.visitedDrawn=visited.length;mapStats.scale=sc;mapStats.frames++;
    mapStats.outlineSegments=drawnSegs;mapStats.sharedWalls=walls.length;
    mapStats.gateOpenings=openings.length;
  }
}
export function drawLevelMap(){
  var cv=$("minimap");if(!cv||!LEVEL.active)return;
  if(cv.classList.contains("hidden"))cv.classList.remove("hidden");
  drawMap(cv,false);
}
export function drawFullMap(){drawMap($("fullmap"),true)}
export function beginLevel(){
  var quest=currentQuest();
  $("seedLabel").textContent="地圖種子 SEED "+LEVEL.seed;
  $("seedLabel").classList.remove("hidden");
  showBanner("MISSION START",quest.name+" ・ 收集 "+LEVEL.coresTotal+" 個核心",false,2200);
  LEVEL.objectiveSig="";updateObjective();drawLevelMap();
}
/* 每幀：所在區判定 / 入區生成 / 清區（唔重生）/ 核心寶箱 /
   Boss 閘 / Boss 觸發 / 分段顯示。普通連接全開，玩家可離開
   未清區域再返嚟，敵人同 queue 保留，唔會重生已清區域。 */
export function updateLevel(dt){
  if(!LEVEL.active||G.mode!=="playing")return;
  var exact=LEVEL.sections.filter(function(s){
    return pointInRects(s.rectsWorld,P.x,P.z,0);
  });
  exact.forEach(function(s){s.visited=true});
  var idx=LEVEL.current;
  if(exact.length){
    var prev=exact.filter(function(s){return s.index===LEVEL.current})[0];
    if(prev)idx=prev.index;
    else{
      var bd=1e18;
      exact.forEach(function(s){
        var d=Math.hypot(P.x-s.centerX,P.z-s.centerZ);
        if(d<bd){bd=d;idx=s.index}
      });
    }
  }
  if(idx!==LEVEL.current){
    LEVEL.current=idx;G.wave=idx+1;LEVEL.objectiveSig="";
    var sec0=LEVEL.sections[idx];
    if(sec0.role!=="boss"&&sec0.role!=="start"&&!sec0.spawned)
      showBanner("新區域",sec0.role==="preboss"?"✚ 回復裝置可用一次":
        sec0.hasCore?"核心裝置受護盾保護":
        sec0.reward?"寶箱封鎖中":"清除敵機",false,1500);
  }
  var sec=LEVEL.sections[LEVEL.current];
  if(sec&&!sec.spawned&&sec.role!=="boss"){
    sec.spawned=true;sec.spawnTimer=.3;
  }
  if(sec&&sec.spawned&&sec.queue.length){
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
  /* 卡死保底：同區敵人應該追玩家但長時間冇移動（俾掩體/牆角
     夾住），或者位置本身唔喺 BFS 可達範圍，就重新定位去同區
     合法可達位置，唔好清唔到區卡關。重炮台射程內企定射擊
     唔算卡死；玩家離開該區亦唔觸發。 */
  enemies.forEach(function(e){
    if(!e.alive||e.type==="boss"||e.section==null||e.spawnT>0)return;
    var esec=LEVEL.sections[e.section];
    if(!esec||esec.index!==LEVEL.current){e.stuckT=0;return}
    if(e.stuckAnchorX==null||Math.hypot(e.x-e.stuckAnchorX,e.z-e.stuckAnchorZ)>.45){
      e.stuckAnchorX=e.x;e.stuckAnchorZ=e.z;e.stuckT=0;return;
    }
    var distP=Math.hypot(P.x-e.x,P.z-e.z);
    var unreachable=!enemyPointReachable(esec,e.x,e.z,e.type);
    var shouldMove=distP>4&&(e.type!=="heavy"||distP>12.5)&&
      (e.type!=="melee"||e.state==="chase");
    if(unreachable&&distP>3)e.stuckT=(e.stuckT||0)+dt*2;
    else if(shouldMove)e.stuckT=(e.stuckT||0)+dt;
    else e.stuckT=Math.max(0,(e.stuckT||0)-dt*2);
    if(e.stuckT>=4){
      var spot=findEnemyRelocation(esec,e.type);
      if(spot){
        spawnParticles(e.x,1.4,e.z,24,0x19c8ff,5,.55,1.2,3,2);
        e.x=spot.x;e.z=spot.z;e.y=e.type==="flyer"?e.baseY:0;
        e.state="chase";e.stateT=.4;e.atkCd=Math.max(e.atkCd,.8);
        e.spawnT=.35;e.relocations=(e.relocations||0)+1;
        e.grp.position.set(e.x,e.y,e.z);
        spawnParticles(e.x,1.4,e.z,28,0x19c8ff,6,.6,1.3,4,2);
        SFX.teleport();
      }
      e.stuckAnchorX=e.x;e.stuckAnchorZ=e.z;e.stuckT=0;
    }
  });
  LEVEL.sections.forEach(function(s){
    if(s.role!=="boss"&&s.spawned&&!s.cleared&&
       !s.queue.length&&sectionAlive(s)===0){
      s.cleared=true;LEVEL.objectiveSig="";
      SFX.heal();
      P.hp=clamp(P.hp+16,0,P.maxHp);P.we=P.maxWe;
      spawnDmgNum(P.x,P.y+3,P.z,"HP +16 回復","ice",20);
      spawnParticles(s.centerX,2,s.centerZ,36,0x51ff8a,7,.7,1.4,4,4);
      if(s.index===LEVEL.current){
        showBanner("區域清除！",
          s.core&&!s.core.collected?"核心裝置護盾解除・行近收集":
          s.chest&&!s.chest.opened?"寶箱封鎖解除・行近開啟":
          "HP +16 ・ WE 全回復",false,1800);
      }
      updateHUD(true);
    }
    /* 核心裝置動畫 + 護盾狀態 + 行近收集 */
    if(s.core&&!s.core.collected){
      s.core.core.rotation.y+=dt*2.2;
      s.core.core.position.y=3.4+Math.sin(performance.now()*.003+s.index)*.18;
      s.core.halo.rotation.z+=dt*1.4;
      var unlocked=s.cleared;
      s.core.shield.material.color.setHex(unlocked?0x51ff8a:0xff4757);
      s.core.shield.material.opacity=unlocked?.12:.22;
      s.core.shield.visible=true;
      if(unlocked&&Math.hypot(P.x-s.core.x,P.z-s.core.z)<4.1){
        s.core.collected=true;
        removeObstacle(s.core.obstacle);s.core.obstacle=null;
        LEVEL.coresCollected++;
        LEVEL.objectiveSig="";
        s.core.grp.visible=false;
        spawnParticles(s.core.x,3,s.core.z,70,0xffd83d,9,.9,1.6,5,5);
        spawnDmgNum(P.x,P.y+3.4,P.z,
          "◆ 核心 "+LEVEL.coresCollected+"/"+LEVEL.coresTotal,"ice",24);
        SFX.heal();
        if(LEVEL.coresCollected>=LEVEL.coresTotal&&!LEVEL.bossGateOpen){
          LEVEL.bossGateOpen=true;
          showBanner("◆ 核心齊集！","Boss 閘門已開啟",true,2400);
          SFX.boom(false);G.shake=Math.max(G.shake,.3);
          if(LEVEL.bossGate)spawnParticles(LEVEL.bossGate.x,4,
            LEVEL.bossGate.z,80,0x51ff8a,10,1,1.6,5,5);
        }else{
          showBanner("◆ 核心取得",
            LEVEL.coresCollected+" / "+LEVEL.coresTotal,false,1900);
        }
        updateHUD(true);
      }
    }
    /* 可選寶箱：清區解封，行近開啟，獎勵入背包同結算清單 */
    if(s.chest&&!s.chest.opened){
      s.chest.gem.rotation.y+=dt*2.6;
      s.chest.gem.position.y=3.6+Math.sin(performance.now()*.0035)*.15;
      s.chest.shield.material.color.setHex(s.cleared?0x51ff8a:0xff4757);
      s.chest.shield.material.opacity=s.cleared?.1:.18;
      if(s.cleared&&Math.hypot(P.x-s.chest.x,P.z-s.chest.z)<4){
        s.chest.opened=true;LEVEL.objectiveSig="";
        /* 寶箱開咗之後箱身仍然可見，碰撞保留唔係空氣牆 */
        s.chest.lid.rotation.x=-1.85;
        s.chest.shield.visible=false;s.chest.gem.visible=false;
        var quest=currentQuest(),drops=[];
        if(LEVEL.rewardKind==="equipment"){
          var pool=quest.drops.enemyPool;
          var drop=grantItem(pool[Math.floor(Math.random()*pool.length)],
            "寶箱獎勵");
          if(drop)drops.push(drop);
        }else{
          for(var ci=0;ci<2;ci++){
            var cd=grantItem("capsule","寶箱獎勵");
            if(cd)drops.push(cd);
          }
        }
        drops.forEach(function(d){G.drops.push(d)});
        spawnParticles(s.chest.x,2.6,s.chest.z,64,0x51ff8a,8,.9,1.5,5,5);
        showBanner("🎁 寶箱開啟",
          drops.map(function(d){return d.icon+" "+d.name}).join(" ・ ")||
          "獎勵已入背包",false,2300);
        SFX.heal();updateHUD(true);
      }
    }
  });
  /* 封鎖閘：玩家行入 Boss 區深處（along>2.5）就關閘，
     能量牆返嚟封出口，Boss 戰期間唔俾返回復區/走出嚟；
     擊殺/死亡入 ending 後由結算/返大廳流程清狀態。 */
  if(LEVEL.sealGate&&LEVEL.bossGateOpen&&!LEVEL.bossGateSealed){
    var bg=LEVEL.sealGate,bf=DIRS[bg.heading];
    var bAlong=(P.x-bg.x)*bf.x+(P.z-bg.z)*bf.z;
    var bossSec0=LEVEL.sections.filter(function(s){return s.role==="boss"})[0];
    if(bossSec0&&LEVEL.current===bossSec0.index&&bAlong>2.5){
      LEVEL.bossGateSealed=true;LEVEL.objectiveSig="";
      showBanner("🔒 閘門封鎖","退路已封・討伐大型暴走機械體",true,2000);
      SFX.boom(false);G.shake=Math.max(G.shake,.3);
      spawnParticles(bg.x,4,bg.z,60,0xff4757,9,.9,1.5,5,5);
    }
  }
  /* 兩道閘能量牆逐幀強制跟 openT 寫 visible/opacity/scale：
     唔只喺 openT 變化嗰陣寫，免俾其他系統（遮擋淡出 cache
     base opacity）覆寫到封鎖後消失。真擋視線嗰陣跟閘框
     _fadeAmt 半透明，但有下限（energy 最低 .34*.45≈.15、
     bands 最低 .8*.3=.24），封鎖後持續可見。 */
  [[LEVEL.bossGate,LEVEL.bossGateOpen?1:0],
   [LEVEL.sealGate,LEVEL.bossGateSealed?0:1]].forEach(function(cfg){
    var gate=cfg[0];if(!gate)return;
    var target=cfg[1];
    if(gate.openT!==target){
      gate.openT=target>gate.openT?Math.min(target,gate.openT+dt/.8):
        Math.max(target,gate.openT-dt/.5);
    }
    var t=gate.openT,amt=gate.grp.userData._fadeAmt||0;
    gate.energy.material.color.setHex(
      gate.seal||!LEVEL.bossGateOpen?0xff4757:0x51ff8a);
    gate.energy.material.opacity=.34*(1-t)*(1-amt*.55);
    gate.energy.scale.y=1-t*.92;
    gate.energy.position.y=3.3*(1-t*.92);
    gate.energy.visible=t<1;
    gate.bands.forEach(function(b){
      b.material.opacity=.8*(1-t)*(1-amt*.7);b.visible=t<1;
    });
  });
  /* 回復裝置提示：行近出 [E/✕]，滿血提示唔消耗，用後變暗 */
  var healSec=LEVEL.sections.filter(function(s){return s.heal})[0];
  var healNear=healSec&&Math.hypot(P.x-healSec.heal.x,P.z-healSec.heal.z)<=4.6;
  healPromptActive=!!healNear;
  var ip=$("interactPrompt"),ti=$("tInteract");
  if(healNear){
    if(healSec.heal.used){
      ip.innerHTML="✚ 回復裝置 ・ 已用完";
      ti.textContent="已用完";
    }else if(P.hp>=P.maxHp){
      ip.innerHTML="<b>[E/✕]</b> 回復裝置 ・ HP 全滿（唔消耗）";
      ti.textContent="回復";
    }else{
      ip.innerHTML="<b>[E/✕]</b> 使用回復裝置 ・ 回滿 HP（只限一次）";
      ti.textContent="回復";
    }
    ip.classList.remove("hidden");ti.classList.remove("hidden");
    if(!healSec.heal.used){
      healSec.heal.cross.forEach(function(c){c.rotation.y+=dt*1.6});
      healSec.heal.halo.material.opacity=.13+Math.sin(performance.now()*.005)*.05;
    }
  }else{
    ip.classList.add("hidden");ti.classList.add("hidden");
  }
  var bossSec=LEVEL.sections.filter(function(s){return s.role==="boss"})[0];
  if(bossSec&&LEVEL.current===bossSec.index&&!G.bossSpawned){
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
      boss.ry=0; /* 面向南邊入口 */
      boss.section=bossSec.index;
      boss.bounds=bossSec.bounds;
      $("bossbar").classList.remove("hidden");
      showBanner(quest2.boss.name,quest2.boss.sub,true,2100);
      G.shake=Math.max(G.shake,.45);SFX.boom(false);
      LEVEL.objectiveSig="";updateHUD();
    }
  }
  drawLevelMap();
  updateLevelVisibility();
  updateObjective();
}
