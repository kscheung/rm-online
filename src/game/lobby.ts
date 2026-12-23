// @ts-nocheck
/* ================= LOBBY / LOADOUT UI / DROP PICKUPS =================
   獵人總部大廳（長型版 60.6×24.6，樓底 13.2）：長型宏偉大堂
   做法原創設計——西端任務區（任務櫃台 / 換裝終端 / 資訊區 / 徽章
   大屏），中央大堂地磚直通東端商店街（裝備商店、補品商店、強化工房
   同技能/公會預留店位沿街成排店面，地面只用地墊/地磚分區，
   唔畫馬路中線導引線），高牆大窗、貼牆上層走廊（冇斜撐）、吊掛
   橫幅吊屏做宏偉層次，東端全幅大窗望城市。唔設柱阻路，任務區
   路中間唔放植栽，全息台放中央南側。任務區北排（面向櫃台計）：
   左邊總部資訊 counter（x=-27.3）、中間任務櫃台（x=-19.6，正對玩家）、
   右邊傳送點（x=-11.6,z=-9.6）。任務流程：櫃台接任務 →
   右邊傳送點（未接任務熄機無特效，接好特效半秒 fade in）出發先開始；補品商店已開業（信用點買賣補品，
   商品清單由 equipment.ts 有 buyPrice 嘅補品生成），其餘商店/工房/預留店位係「籌備中」預留位：有店面招牌、
   行近有提示，未實作系統唔開假介面。行近互動點出提示（E 鍵 /
   點提示掣 / 手機互動掣）。方向約定同戰鬥一致：
   forward = (sin ry, cos ry)，玩家喺西端傳送台出生面向東（大道），
   鏡頭喺西面後方。大廳物件同 arena 互斥顯示（setLobbyVisible）。 */
import * as THREE from 'three';
import { SFX } from './audio';
import { showBanner, spawnBeam, spawnDmgNum, spawnParticles } from './fx';
import { applyHunterGear, buildHunter } from './characters';
import { buildGlbPreview } from './glbHunter';
import { BACKPACK_CAPACITY, ENHANCE_MAX, EQUIPMENT_BY_ID, EQUIPMENT_CATALOG, SLOT_NAMES, SLOT_ORDER, clampPlus, displayName, enhanceCost, enhancedAttack, enhancedStats, equipmentInSlot, equipmentSellPrice, plusLabel } from './equipment';
import { SKILL_BY_ID, SKILL_CATALOG, WEAPON_TYPES } from './skills';
import { QUESTS, QUEST_BY_ID, questLockText, questUnlocked } from './quests';
import { SAVE, SUBPALETTE_KEYS, backpackFull, backpackOver, backpackUsed,
  buyConsumable, consumableCount, derivedStats, enhanceEquipment, enhanceList,
  equipInstance, equipmentSellList, equippedInstance,
  equippedItem, findInstance, itemOwnedCount, paletteWeaponItem, paletteWeaponPlus, resetSave,
  saveAvailable, sellConsumable, sellEquipment, sellPriceOf, setActivePalette, setPaletteSkill,
  setPaletteWeapon, setSubpalette, shopCatalog, skillUnlocked, sortBackpack,
  unequipSlot } from './save';
import { arenaGroup } from './arena';
import { tryUseHealDevice } from './level';
import { OUTLINE_MAT, box, cyl, glowMat, gradientMap, part, scene, sph } from './scene';
import { G, P, acceptedQuest, applyEquipment, setAcceptedQuest, startQuest, updateAcceptedQuestUI } from './state';
import { $, clamp } from './util';

export var LOBBY_BOUNDS={x:28.9,zMin:-11.2,zMax:11.2};
/* ---------- 大廳設施 registry ----------
   所有互動點數據化喺度：id / 名稱 / 類型 / 位置（互動點，企喺櫃台前）/
   主題色 / 招牌 / 啟用狀態。將來開商店系統：將 enabled 改 true、
   喺 tryInteract 加返對應 type 嘅開介面分支就得，唔使改佈局邏輯；
   加新設施就加一項（外觀 builder 按 type 砌，reserved 係空地標記）。
   enabled:false = 籌備中，行近只出提示，㩒 E 唔開任何介面。 */
export var FACILITIES=[
  {id:"info",name:"總部資訊",label:"總部資訊",type:"info",enabled:true,
   action:"查看資訊",x:-27.3,z:-7.9,theme:0x19c8ff,sign:["獵人總部","HUNTER HQ"]},
  {id:"quest",name:"任務櫃台",label:"任務櫃台",type:"quest",enabled:true,
   action:"接任務",x:-19.6,z:-6.8,theme:0xffd83d,sign:["任務櫃台","QUEST COUNTER"]},
  {id:"loadout",name:"換裝終端",label:"換裝終端",type:"loadout",enabled:true,
   action:"換裝",x:-23,z:6.8,theme:0x51ff8a,sign:["換裝終端","LOADOUT"]},
  {id:"teleporter",name:"傳送點",label:"傳送點",type:"teleport",enabled:true,
   action:"傳送出發",x:-11.6,z:-9.6,theme:0x19c8ff,sign:["傳送點","TELEPORTER"]},
  {id:"equip-shop",name:"裝備商店",label:"裝備商店",type:"shop-equipment",
   enabled:false,status:"籌備中",action:"買賣裝備",x:8.5,z:-7.7,
   theme:0xff8a3d,sign:["裝備商店","EQUIPMENT SHOP"]},
  {id:"forge",name:"裝備強化工房",label:"裝備強化工房",type:"forge",
   enabled:true,action:"強化裝備",x:12.15,z:7.7,
   theme:0xb07dff,sign:["強化工房","ENHANCE FORGE"]},
  {id:"item-shop",name:"補品道具商店",label:"補品道具商店",type:"shop-item",
   enabled:true,action:"買賣補品",x:15.8,z:-7.7,
   theme:0xff6b9d,sign:["補品商店","ITEM SHOP"]},
  {id:"reserved-skill",name:"預留區・技能",label:"預留區・技能",type:"reserved",
   enabled:false,status:"籌備中",action:"技能設施",x:23.1,z:-7.7,
   theme:0x8fa8c8,sign:["預留區・技能","RESERVED"]},
  {id:"reserved-guild",name:"預留區・公會",label:"預留區・公會",type:"reserved",
   enabled:false,status:"籌備中",action:"公會設施",x:19.45,z:7.7,
   theme:0x8fa8c8,sign:["預留區・公會","RESERVED"]}
];
/* 舊名保留（loop 測試 hooks 用）：同 FACILITIES 同一份數據 */
export var STATIONS=FACILITIES;
export var lobbyGroup=new THREE.Group();scene.add(lobbyGroup);
/* 鏡頭遮擋淡出用：室內物件（櫃台/店面/全息台/上層走廊/橫幅等）
   同四面高牆（連窗/海報/招牌/燈帶成組）擋住視線時變透明，
   鏡頭完全唔郁。boxes 係世界座標 AABB [x0,y0,z0,x1,y1,z1]，
   cyl 係 {x,z,r,h}。 */
export var lobbyFadeables=[];
export var LOBBY_WALL_BOXES=[
  [-30.7,0,-12.7, 30.7,13.2,-11.9],  /* 北牆 */
  [-30.7,0,11.9, 30.7,13.2,12.7],    /* 南牆 */
  [-30.7,0,-12.7, -29.6,13.2,12.7],  /* 西牆（任務端） */
  [29.6,0,-12.7, 30.7,13.2,12.7]     /* 東牆（商店街大窗） */
];
/* 玩家碰撞 AABB（XZ 平面 + 高度 h）：唔好穿櫃台/終端/全息台/傢俬 */
export var lobbyColliders=[];
function collide(x0,z0,x1,z1,h){lobbyColliders.push({x0:x0,z0:z0,x1:x1,z1:z1,h:h||2})}
var lobbyAnim={holo:null,rings:[],padRing:null,orbs:[],teleportRings:[],teleportBeam:null,teleportCore:null,teleportFx:[],teleportFade:0,teleFadeGrp:null};
/* 測試/量度用：傳送點特效 fade 進度同可見件數 */
export function teleportFxState(){
  return {fade:lobbyAnim.teleportFade,
    visible:lobbyAnim.teleportFx.filter(function(m){return m.visible}).length,
    total:lobbyAnim.teleportFx.length,
    opacities:lobbyAnim.teleportFx.map(function(m){return +m.material.opacity.toFixed(3)})};
}
/* 重新載入/bfcache 還原重置用：傳送特效即時熄晒，唔等 fade out */
export function resetTeleportFx(){
  lobbyAnim.teleportFade=0;
  lobbyAnim.teleportFx.forEach(function(m){
    m.visible=false;m.material.opacity=0;
  });
}
export function updateLobbyFx(dt){
  if(!lobbyGroup.visible)return;
  var t=performance.now()*.001;
  if(lobbyAnim.holo){
    lobbyAnim.holo.rotation.y+=dt*.55;
    lobbyAnim.holo.position.y=2.35+Math.sin(t*1.6)*.09;
  }
  lobbyAnim.rings.forEach(function(r,i){
    r.rotation.z+=dt*(.5+i*.23)*(i%2?-1:1);
  });
  if(lobbyAnim.padRing)
    lobbyAnim.padRing.material.opacity=.62+Math.sin(t*3.2)*.25;
  /* 傳送點特效開關：未接任務完全熄機（光圈/光束/懸浮環/柱身
     發光件全部隱藏，唔播動畫）；接好任務特效半秒 fade in，
     取消/返大廳清除已接狀態半秒 fade out（對稱，唔即著即熄）。
     每件發光件記住原本 opacity（userData.baseOpacity），
     實際 opacity = base × fade；fade=0 先完全隱藏。 */
  var teleTarget=G.acceptedQuestId?1:0;
  if(lobbyAnim.teleportFade<teleTarget)
    lobbyAnim.teleportFade=Math.min(teleTarget,lobbyAnim.teleportFade+dt/.5);
  else if(lobbyAnim.teleportFade>teleTarget)
    lobbyAnim.teleportFade=Math.max(teleTarget,lobbyAnim.teleportFade-dt/.5);
  var teleFade=lobbyAnim.teleportFade;
  /* 遮擋淡出同步：傳送柱/懸浮環俾鏡頭遮擋淡出嗰陣，發光件跟埋
     一齊淡（呢度每幀寫 opacity，唔乘遮擋因子就會剩低光環） */
  var occl=lobbyAnim.teleFadeGrp?
    1-(lobbyAnim.teleFadeGrp.userData._fadeAmt||0)*.84:1;
  lobbyAnim.teleportFx.forEach(function(m){
    m.visible=teleFade>0.001;
    var f=m.parent===lobbyAnim.teleFadeGrp?occl:1;
    m.material.opacity=(m.userData.baseOpacity==null?.9:m.userData.baseOpacity)*teleFade*f;
  });
  if(teleFade>0.001){
    lobbyAnim.teleportRings.forEach(function(r,i){
      r.rotation.z+=dt*1.5*(i%2?-1:1);
      r.position.y=r.userData.baseY+Math.sin(t*1.8+i*1.7)*.08;
    });
    if(lobbyAnim.teleportBeam)
      lobbyAnim.teleportBeam.material.opacity=(.27+Math.sin(t*3.4)*.035)*teleFade;
    if(lobbyAnim.teleportCore)
      lobbyAnim.teleportCore.material.opacity=(.8+Math.sin(t*3.4)*.12)*teleFade;
  }
  lobbyAnim.orbs.forEach(function(o,i){
    var a=t*1.15+i*Math.PI*2/3;
    o.position.set(Math.cos(a)*1.45,2.35+Math.sin(t*2+i)*.22,Math.sin(a)*1.45);
  });
}
function makeTex(w,h,draw){
  var c=document.createElement("canvas");c.width=w;c.height=h;
  draw(c.getContext("2d"),w,h);
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
}
function signTexture(lines,bg,fg){
  return makeTex(512,160,function(g){
    g.fillStyle=bg;g.fillRect(0,0,512,160);
    g.strokeStyle="#0a0a12";g.lineWidth=10;g.strokeRect(5,5,502,150);
    g.fillStyle=fg;g.textAlign="center";
    g.font="900 62px 'Noto Sans TC',sans-serif";g.fillText(lines[0],256,72);
    g.font="900 40px sans-serif";g.fillStyle="#ffd83d";g.fillText(lines[1],256,128);
  });
}
/* 窗外景深：天空漸變 + 遠處城市剪影 + 雲（原創 canvas） */
function windowTexture(seed){
  return makeTex(512,256,function(g){
    var gr=g.createLinearGradient(0,0,0,256);
    gr.addColorStop(0,"#2f8fe8");gr.addColorStop(.6,"#7cc6ff");gr.addColorStop(1,"#dff4ff");
    g.fillStyle=gr;g.fillRect(0,0,512,256);
    g.fillStyle="rgba(255,255,255,.9)";
    [[90,52,46],[150,44,34],[380,66,52],[440,54,36]].forEach(function(cl){
      g.beginPath();g.ellipse(cl[0],cl[1],cl[2],cl[2]*.34,0,0,7);g.fill();});
    var rnd=seed;
    function next(){rnd=(rnd*16807)%2147483647;return rnd/2147483647}
    g.fillStyle="#5d86b8";
    for(var x=-10;x<512;x+=34+next()*30){
      var bw=30+next()*36,bh=70+next()*95;
      g.fillRect(x,256-bh,bw,bh);
      g.fillStyle="#ffe98a";
      for(var wy=256-bh+12;wy<238;wy+=17)
        for(var wx=x+6;wx<x+bw-8;wx+=13)
          if(next()>.45)g.fillRect(wx,wy,6,8);
      g.fillStyle="#5d86b8";
    }
    g.fillStyle="#33507e";g.fillRect(0,238,512,18);
  });
}
(function buildLobby(){
  var NAVY=0x1d3a66,DEEP=0x12294d,PANEL=0x2c5288,LIGHT=0x3d6ca8,
      CYAN=0x19c8ff,YELL=0xffd83d,GREEN=0x51ff8a,WHITE=0xeaf4ff;
  function flat(parent,geo,color,x,y,z,o){
    o=o||{};o.outline=false;if(o.shadow===undefined)o.shadow=false;
    return part(parent,geo,color,x,y,z,o);
  }
  function glow(parent,geo,color,x,y,z,op,o){
    o=o||{};o.mat=glowMat(color,op==null?.9:op);o.outline=false;o.shadow=false;
    var m=part(parent,geo,color,x,y,z,o);
    m.renderOrder=11; /* additive 光帶定序喺玻璃(10)之後，鏡頭郁唔翻序閃 */
    return m;
  }
  function sign(parent,lines,w,x,y,z,ry){
    var m=new THREE.Mesh(new THREE.PlaneGeometry(w,w*160/512),
      new THREE.MeshBasicMaterial({map:signTexture(lines,"#0d2352","#ffffff")}));
    m.position.set(x,y,z);if(ry)m.rotation.y=ry;parent.add(m);return m;
  }
  function comingSoonSign(parent,w,x,y,z,ry){
    var m=new THREE.Mesh(new THREE.PlaneGeometry(w,w*160/512),
      new THREE.MeshBasicMaterial({map:signTexture(["籌備中","COMING SOON"],
        "#3a2a0d","#ffd83d")}));
    m.position.set(x,y,z);if(ry)m.rotation.y=ry;parent.add(m);return m;
  }
  /* ---------- 切段淡出 helper ----------
     大廳長牆以前成面一組淡出：貼北牆轉鏡頭，成面 61.4 闊牆
     一齊透明，仲連帶相鄰半淡判定將貼住牆嘅走廊/店面/櫃台/
     傳送點全部半透明（量度 13 件），好唔自然。改同關卡一致：
     牆切 ≤5.1 一段逐段精準淡出，裝飾（窗/海報/招牌/燈帶）
     跟段切，相鄰段半淡漸變（loop.ts 只限牆類之間）。 */
  function makeSegs(min,max,n,kind,opacity,boxFn){
    var segs=[];
    for(var i=0;i<n;i++){
      var a=min+(max-min)*i/n,b=min+(max-min)*(i+1)/n;
      var grp=new THREE.Group();lobbyGroup.add(grp);
      lobbyFadeables.push({grp:grp,kind:kind,opacity:opacity,
        boxes:[boxFn(a,b,i,n)]});
      segs.push({a:a,b:b,c:(a+b)/2,w:b-a,grp:grp});
    }
    return segs;
  }
  function segAt(segs,p){
    for(var i=0;i<segs.length;i++)
      if(p>=segs[i].a&&p<=segs[i].b)return segs[i];
    return p<segs[0].a?segs[0]:segs[segs.length-1];
  }
  /* 長條裝飾逐段切：fn(grp,中心,闊) 每段重疊部分各一件 */
  function segSpan(segs,a,b,fn){
    segs.forEach(function(s){
      var o0=Math.max(a,s.a),o1=Math.min(b,s.b);
      if(o1-o0>.01)fn(s.grp,(o0+o1)/2,o1-o0);
    });
  }
  /* 貼圖平面（窗/海報/招牌）逐段切，UV 跟返原圖位置唔拉伸。
     axis: 平面闊度沿邊個世界軸；sign: 平面 local +x 指向
     axis 正方向(+1)定負方向(-1)；repeatX/Y 烘入 UV。 */
  function splitPlane(segs,o){
    var a=o.c-o.w/2,b=o.c+o.w/2;
    segs.forEach(function(s){
      var o0=Math.max(a,s.a),o1=Math.min(b,s.b);
      if(o1-o0<.01)return;
      var ow=o1-o0,oc=(o0+o1)/2;
      var geo=new THREE.PlaneGeometry(ow,o.h);
      var uv=geo.attributes.uv;
      function uAt(p){return ((o.sign*(p-o.c))/o.w+.5)*(o.repeatX||1)}
      var uL=uAt(oc-o.sign*ow/2),uR=uAt(oc+o.sign*ow/2);
      for(var i=0;i<uv.count;i++)
        uv.setXY(i,uL+uv.getX(i)*(uR-uL),uv.getY(i)*(o.repeatY||1));
      var m=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({map:o.tex}));
      if(o.axis==="z")m.position.set(o.fixed,o.y,oc);
      else m.position.set(oc,o.y,o.fixed);
      m.rotation.y=o.ry||0;s.grp.add(m);
    });
  }
  /* 大件傢俬/店面分欄淡出：children 按 local x 分去欄組，
     闊過一欄嘅 box/plane（門楣/櫃台/招牌）切件入欄，
     唔好成間店一齊透明。bounds 係 local x 欄邊，
     boxFn(a,b) 回嗰欄世界 AABB 陣列。 */
  function columnize(g,bounds,kind,boxFn){
    var cols=bounds.slice(0,-1).map(function(){
      var c=new THREE.Group();g.add(c);return c;});
    var kids=g.children.filter(function(c){return cols.indexOf(c)<0});
    kids.forEach(function(m){
      var prm=m.geometry&&m.geometry.parameters;
      var w=prm&&prm.width?prm.width*Math.abs(m.scale.x):0;
      var isBox=m.geometry&&m.geometry.type==="BoxGeometry";
      var isPlane=m.geometry&&m.geometry.type==="PlaneGeometry";
      var colW=bounds[1]-bounds[0];
      if((isBox||isPlane)&&w>colW*1.15&&Math.abs(m.rotation.y)<.01){
        var cx=m.position.x,a=cx-w/2,b=cx+w/2;
        cols.forEach(function(col,i){
          var o0=Math.max(a,bounds[i]),o1=Math.min(b,bounds[i+1]);
          if(o1-o0<.01)return;
          var piece=m.clone();
          piece.position.x=(o0+o1)/2;
          var geo;
          if(isBox)geo=new THREE.BoxGeometry(o1-o0,prm.height,prm.depth);
          else{
            geo=new THREE.PlaneGeometry(o1-o0,prm.height);
            var uv=geo.attributes.uv;
            for(var j=0;j<uv.count;j++)
              uv.setX(j,(o0-a)/w+uv.getX(j)*(o1-o0)/w);
          }
          piece.geometry=geo;
          piece.children.forEach(function(ch){
            if(ch.geometry===m.geometry)ch.geometry=geo;});
          col.add(piece);
        });
        g.remove(m);
      }else{
        var ci=0;
        for(var i=0;i<cols.length;i++)
          if(m.position.x>=bounds[i])ci=i;
        cols[ci].add(m);
      }
    });
    cols.forEach(function(c,i){
      lobbyFadeables.push({grp:c,kind:kind,
        boxes:boxFn(bounds[i],bounds[i+1])});
    });
  }
  /* ---------- 地面：長型大堂 60.6×24.6，中央大道西->東直通 ---------- */
  var floorTex=makeTex(512,512,function(g){
    g.fillStyle="#41679c";g.fillRect(0,0,512,512);
    for(var i=0;i<4;i++)for(var j=0;j<4;j++){
      g.fillStyle=(i+j)%2?"#48709f":"#3b5f90";g.fillRect(i*128,j*128,128,128);
      g.strokeStyle="#1c3153";g.lineWidth=5;g.strokeRect(i*128+3,j*128+3,122,122);
      g.fillStyle="#7cc6ff";
      [[16,16],[112,16],[16,112],[112,112]].forEach(function(p){
        g.beginPath();g.arc(i*128+p[0],j*128+p[1],4,0,7);g.fill();});
    }
  });
  floorTex.wrapS=floorTex.wrapT=THREE.RepeatWrapping;floorTex.repeat.set(15,6);
  var floor=new THREE.Mesh(new THREE.BoxGeometry(60.6,.2,24.6),
    new THREE.MeshToonMaterial({map:floorTex,gradientMap:gradientMap}));
  floor.position.set(0,-.1,0);floor.receiveShadow=true;lobbyGroup.add(floor);
  flat(lobbyGroup,box(61,.34,25),YELL,0,-.3,0); /* 平台黃邊 */
  /* 地面分區：任務區地墊（西端）+ 商店街地磚（東端兩側），
     中央只係大堂地磚，唔畫馬路/中線/導引線 */
  flat(lobbyGroup,box(17.5,.025,17.6),0x1a2c4e,-20.9,.012,0,{receive:true});
  [-1,1].forEach(function(s){
    flat(lobbyGroup,box(25.4,.025,6.1),0x546a8c,16.9,.012,s*5.95,{receive:true});
    for(var tx=5.4;tx<29.4;tx+=3.8)
      glow(lobbyGroup,box(.1,.035,6.1),0x9fd8ff,tx,.03,s*5.95,.4);
    glow(lobbyGroup,box(25.4,.035,.12),0x9fd8ff,16.9,.03,s*5.95,.4);
  });
  /* 出生傳送台（西端大道起點，面向東） */
  flat(lobbyGroup,cyl(2.15,2.3,.06,32),DEEP,-21.5,.03,0,{receive:true});
  var padRing=new THREE.Mesh(new THREE.RingGeometry(1.5,1.95,40),
    glowMat(CYAN,.85));
  padRing.rotation.x=-Math.PI/2;padRing.position.set(-21.5,.07,0);
  padRing.renderOrder=11;lobbyGroup.add(padRing);lobbyAnim.padRing=padRing;
  var padCore=new THREE.Mesh(new THREE.CircleGeometry(.85,28),glowMat(0x8fe8ff,.5));
  padCore.rotation.x=-Math.PI/2;padCore.position.set(-21.5,.07,0);
  padCore.renderOrder=11;lobbyGroup.add(padCore);
  /* 互動點地面光圈（由 FACILITIES registry 生成；籌備中淡啲） */
  FACILITIES.forEach(function(f){
    if(f.type==="teleport")return; /* 傳送點有自己嘅傳送台光圈 */
    var r=new THREE.Mesh(new THREE.RingGeometry(1.05,1.35,36),
      glowMat(f.theme,f.enabled?.85:.45));
    r.rotation.x=-Math.PI/2;r.position.set(f.x,.05,f.z);r.renderOrder=11;
    lobbyGroup.add(r);
  });
  /* ---------- 高牆（13.2 樓底）：北/南長牆 + 上層大窗帶 ----------
     切 12 段（每段 5.05）逐段淡出，裝飾跟段切。 */
  [-1,1].forEach(function(side){
    var segs=makeSegs(-30.3,30.3,12,"wall",.16,function(a,b,i,n){
      return [i===0?-30.7:a,0,side<0?-12.7:11.9,
              i===n-1?30.7:b,13.2,side<0?-11.9:12.7];});
    var z=side*12.3,iz=side*11.86;
    segs.forEach(function(s){
      flat(s.grp,box(s.w,13.2,.8),NAVY,s.c,6.6,z,{receive:true});});
    for(var px=-26.6;px<=26.6;px+=7.6)(function(px){
      segSpan(segs,px-3.45,px+3.45,function(g,c,w){
        flat(g,box(w,5.6,.14),PANEL,c,3.1,iz,{receive:true});});
    })(px);
    segSpan(segs,-30.3,30.3,function(g,c,w){
      flat(g,box(w,.5,.95),YELL,c,.25,z);
      flat(g,box(w,.6,1.05),DEEP,c,12.9,z);
      glow(g,box(w,.16,.2),CYAN,c,12.45,side*11.82,.9);
      glow(g,box(w,.13,.16),CYAN,c,5.62,side*11.82,.75);
    });
    for(var vx=-30.4;vx<=30.4;vx+=7.6)
      glow(segAt(segs,vx).grp,box(.15,5.6,.15),CYAN,vx,3.1,side*11.8,.7);
    /* 上層大窗帶：連續城市窗景 + 窗框柱（逐段切，UV 連續） */
    var winTex=windowTexture(side<0?4321:9876);
    winTex.wrapS=THREE.RepeatWrapping;
    splitPlane(segs,{tex:winTex,w:57,h:3.4,c:0,y:9.85,fixed:side*11.84,
      axis:"x",sign:side<0?1:-1,ry:side<0?0:Math.PI,repeatX:5});
    segSpan(segs,-28.7,28.7,function(g,c,w){
      flat(g,box(w,.22,.2),DEEP,c,11.66,side*11.82);
      flat(g,box(w,.22,.2),DEEP,c,8.04,side*11.82);
    });
    for(var mx=-28.5;mx<=28.5;mx+=4.75)
      flat(segAt(segs,mx).grp,box(.16,3.4,.16),DEEP,mx,9.85,side*11.8);
    /* 海報「全力出擊」（原創圖示）：
       北牆放中段北側長椅（x=-5,z=-6.3）後面嘅牆，正對長椅上方；
       垂直燈帶喺 x=-7.6 / 0，背板闊 2.3（x=-6.15…-3.85），唔疊燈帶。
       南牆維持 x=-3.8 牆格正中（燈帶 -7.6 / 0，兩邊留白對稱） */
    var px2=side<0?-5:-3.8;
    var posterTex=makeTex(256,352,function(g){
        g.fillStyle="#3a2a0d";g.fillRect(0,0,256,352);
        g.strokeStyle="#0a0a12";g.lineWidth=8;g.strokeRect(4,4,248,344);
        g.fillStyle="#ffd83d";
        g.beginPath();g.moveTo(148,40);g.lineTo(76,196);g.lineTo(122,196);
        g.lineTo(100,292);g.lineTo(188,140);g.lineTo(138,140);g.closePath();g.fill();
        g.fillStyle="#ffffff";g.textAlign="center";
        g.font="900 40px 'Noto Sans TC',sans-serif";
        g.fillText("全力出擊",128,326);
      });
    segSpan(segs,px2-1.15,px2+1.15,function(g,c,w){
      flat(g,box(w,3.1,.06),DEEP,c,3.35,side*11.755);});
    splitPlane(segs,{tex:posterTex,w:2.1,h:2.9,c:px2,y:3.35,
      fixed:side*11.705,axis:"x",sign:side<0?1:-1,ry:side<0?0:Math.PI});
  });
  /* ---------- 西端牆：徽章大屏 + 兩側窗（切 5 段逐段淡出） ---------- */
  var westSegs=makeSegs(-12.3,12.3,5,"wall",.16,function(a,b,i,n){
    return [-30.7,0,i===0?-12.7:a,-29.6,13.2,i===n-1?12.7:b];});
  westSegs.forEach(function(s){
    flat(s.grp,box(.8,13.2,s.w),NAVY,-30,6.6,s.c,{receive:true});
    flat(s.grp,box(.95,.5,s.w),YELL,-30,.25,s.c);
    flat(s.grp,box(1.05,.6,s.w),DEEP,-30,12.9,s.c);
    glow(s.grp,box(.2,.16,s.w),CYAN,-29.52,12.45,s.c,.9);
  });
  var emblemTex=makeTex(768,240,function(g){
      g.fillStyle="#0a1f44";g.fillRect(0,0,768,240);
      g.strokeStyle="#19c8ff";g.lineWidth=6;g.strokeRect(8,8,752,224);
      g.save();g.translate(128,120);
      g.fillStyle="#ffd83d";
      g.beginPath();
      for(var i=0;i<6;i++){var a=i*Math.PI/3-Math.PI/2;
        var px=Math.cos(a)*66,py=Math.sin(a)*66;
        i?g.lineTo(px,py):g.moveTo(px,py);}
      g.closePath();g.fill();
      g.fillStyle="#0a1f44";
      g.beginPath();g.moveTo(0,-44);g.lineTo(34,30);g.lineTo(0,12);
      g.lineTo(-34,30);g.closePath();g.fill();
      g.fillStyle="#19c8ff";g.beginPath();g.arc(0,-6,13,0,7);g.fill();
      g.restore();
      g.fillStyle="#ffffff";g.textAlign="left";
      g.font="900 84px 'Noto Sans TC',sans-serif";g.fillText("獵人總部",228,118);
      g.font="900 46px sans-serif";g.fillStyle="#ffd83d";
      g.fillText("HUNTER HQ",232,182);
      g.fillStyle="#19c8ff";g.fillRect(232,196,430,8);
    });
  /* ry=π/2：平面 local +x 指向世界 -z（sign=-1） */
  splitPlane(westSegs,{tex:emblemTex,w:12.5,h:3.9,c:0,y:9.1,fixed:-29.52,
    axis:"z",sign:-1,ry:Math.PI/2});
  [-9.4,9.4].forEach(function(z,i){
    splitPlane(westSegs,{tex:windowTexture(1234+i*777),w:4.4,h:3.4,c:z,
      y:9.85,fixed:-29.52,axis:"z",sign:-1,ry:Math.PI/2});
    segSpan(westSegs,z-2.35,z+2.35,function(g,c,w){
      flat(g,box(.2,.22,w),DEEP,-29.52,11.66,c);
      flat(g,box(.2,.22,w),DEEP,-29.52,8.04,c);
    });
  });
  splitPlane(westSegs,{tex:signTexture(["任務區","QUEST AREA"],"#0d2352","#ffffff"),
    w:6.4,h:6.4*160/512,c:0,y:5.9,fixed:-29.5,axis:"z",sign:-1,ry:Math.PI/2});
  /* ---------- 東端牆：全幅大窗望城市（切 5 段逐段淡出） ---------- */
  var eastSegs=makeSegs(-12.3,12.3,5,"wall",.16,function(a,b,i,n){
    return [29.6,0,i===0?-12.7:a,30.7,13.2,i===n-1?12.7:b];});
  eastSegs.forEach(function(s){
    flat(s.grp,box(.8,13.2,s.w),NAVY,30,6.6,s.c,{receive:true});
    flat(s.grp,box(.95,.5,s.w),YELL,30,.25,s.c);
    flat(s.grp,box(1.05,.6,s.w),DEEP,30,12.9,s.c);
    glow(s.grp,box(.2,.16,s.w),CYAN,29.52,12.45,s.c,.9);
  });
  var eastTex=windowTexture(2468);
  eastTex.wrapS=THREE.RepeatWrapping;eastTex.wrapT=THREE.RepeatWrapping;
  /* ry=-π/2：平面 local +x 指向世界 +z（sign=1） */
  splitPlane(eastSegs,{tex:eastTex,w:17.5,h:8.8,c:0,y:6.5,fixed:29.52,
    axis:"z",sign:1,ry:-Math.PI/2,repeatX:2.4,repeatY:1.6});
  segSpan(eastSegs,-9.05,9.05,function(g,c,w){
    flat(g,box(.22,.3,w),DEEP,29.5,11.05,c);
    flat(g,box(.22,.3,w),DEEP,29.5,1.95,c);
  });
  [-8.75,-4.4,0,4.4,8.75].forEach(function(z){
    flat(segAt(eastSegs,z).grp,box(.18,8.8,.18),DEEP,29.5,6.5,z);});
  segSpan(eastSegs,-8.75,8.75,function(g,c,w){
    flat(g,box(.18,.18,w),DEEP,29.5,6.5,c);});
  splitPlane(eastSegs,{tex:signTexture(["商店街","SHOPPING STREET"],"#0d2352","#ffffff"),
    w:7.2,h:7.2*160/512,c:0,y:12.0,fixed:29.48,axis:"z",sign:1,ry:-Math.PI/2});
  /* ---------- 上層走廊（視覺層次，貼牆懸浮唔落柱、唔可行走） ----------
     每段 14.96 再切 3 小段（每段 ~4.99）逐段淡出，唔好成段走廊
     一齊透明。板嵌入牆身（背面 12.02 入牆，唔同牆面 11.9 共面
     z-fight），段與段留縫唔端面相貼，板底唔收陰影免影紋閃爍 */
  [-1,1].forEach(function(side){
    [-22.5,-7.5,7.5,22.5].forEach(function(cx){
      for(var gi=0;gi<3;gi++){
        var g=new THREE.Group();lobbyGroup.add(g);
        var scx=cx-14.96/3+gi*14.96/3,sw=14.96/3-.04;
        flat(g,box(sw,.35,2.66),PANEL,scx,6.25,side*10.69); /* 前面 9.36，避開店面門楣前面 9.40 共面 */
        flat(g,box(sw,.09,2.44),0x24497a,scx,6.035,side*10.66);
        flat(g,box(sw,.5,.22),DEEP,scx,6.05,side*9.42);
        glow(g,box(sw,.12,.1),CYAN,scx,5.73,side*9.42,.85);
        var glass=new THREE.Mesh(new THREE.BoxGeometry(sw,.95,.06),
          new THREE.MeshBasicMaterial({color:0x8fe8ff,transparent:true,
            opacity:.2,depthWrite:false}));
        glass.position.set(scx,6.95,side*9.5);glass.renderOrder=10;g.add(glass);
        flat(g,box(sw,.14,.24),DEEP,scx,7.48,side*9.5);
        glow(g,box(sw,.08,.1),CYAN,scx,7.6,side*9.5,.8);
        lobbyFadeables.push({grp:g,kind:"gallery",boxes:[side<0
          ?[scx-sw/2,5.7,-12.3,scx+sw/2,7.75,-9.3]
          :[scx-sw/2,5.7,9.3,scx+sw/2,7.75,12.3]]});
      }
    });
  });
  /* ---------- 天花樑 + 天窗光帶（開放式高樓底） ----------
     直向畫面鏡頭最高去到 y~13.5，視線會俾樑/光帶截住，
     以前冇入淡出清單會剩實色橫條；切段入清單逐段淡。 */
  for(var bx=-28;bx<=28;bx+=8)(function(bx){
    var bsegs=makeSegs(-12.3,12.3,5,"beam",.16,function(a,b){
      return [bx-.3,12.2,a,bx+.3,12.9,b];});
    bsegs.forEach(function(s){
      flat(s.grp,box(.55,.65,s.w),DEEP,bx,12.55,s.c);});
  })(bx);
  [-6,0,6].forEach(function(z){
    var ssegs=makeSegs(-29,29,12,"beam",.16,function(a,b){
      return [a,12.7,z-1.6,b,13.0,z+1.6];});
    ssegs.forEach(function(s){
      var sky=glow(s.grp,box(s.w,.12,3.2),0xbfe9ff,s.c,12.85,z,.32);
      sky.material.blending=THREE.NormalBlending;sky.renderOrder=1;
    });
  });
  [-4.2,4.2].forEach(function(z){
    var gsegs=makeSegs(-29,29,12,"beam",.16,function(a,b){
      return [a,12.05,z-.15,b,12.35,z+.15];});
    gsegs.forEach(function(s){
      glow(s.grp,box(s.w,.12,.3),CYAN,s.c,12.2,z,.75);});
  });
  /* ---------- 吊掛橫幅 + 區段吊屏（唔落柱） ---------- */
  var bannerCols=[0xffd83d,0x19c8ff,0xff8a3d,0xb07dff,0xff6b9d];
  [-8,0,8,16,24].forEach(function(bx2,bi){
    [-1,1].forEach(function(side){
      var g=new THREE.Group();g.position.set(bx2,0,side*5.4);lobbyGroup.add(g);
      flat(g,cyl(.035,.035,4.4,6),DEEP,0,10.4,0);
      var ban=new THREE.Mesh(new THREE.PlaneGeometry(1.7,3.3),
        new THREE.MeshBasicMaterial({side:THREE.DoubleSide,
          map:makeTex(160,320,function(gg){
            gg.fillStyle="#0d2352";gg.fillRect(0,0,160,320);
            gg.strokeStyle="#0a0a12";gg.lineWidth=6;gg.strokeRect(3,3,154,314);
            gg.fillStyle="#"+("000000"+bannerCols[bi].toString(16)).slice(-6);
            gg.beginPath();
            for(var i=0;i<6;i++){var a=i*Math.PI/3-Math.PI/2;
              var px=80+Math.cos(a)*46,py=92+Math.sin(a)*46;
              i?gg.lineTo(px,py):gg.moveTo(px,py);}
            gg.closePath();gg.fill();
            gg.fillStyle="#0d2352";
            gg.beginPath();gg.moveTo(80,60);gg.lineTo(104,116);
            gg.lineTo(80,102);gg.lineTo(56,116);gg.closePath();gg.fill();
            gg.fillStyle="#ffffff";gg.fillRect(34,178,92,12);
            gg.fillRect(34,208,92,12);gg.fillRect(34,238,60,12);
          })}));
      ban.position.y=6.55;ban.rotation.y=Math.PI/2;g.add(ban);
      flat(g,box(.12,.14,1.9),DEEP,0,8.28,0);
      lobbyFadeables.push({grp:g,kind:"banner",boxes:[
        [bx2-.25,4.8,side*5.4-.95,bx2+.25,8.4,side*5.4+.95]]});
    });
  });
  function hangingSign(x,lines){
    var g=new THREE.Group();g.position.set(x,0,0);lobbyGroup.add(g);
    [-3.4,3.4].forEach(function(z){
      flat(g,cyl(.04,.04,4.6,6),DEEP,0,10.1,z);});
    flat(g,box(.3,.35,9.2),DEEP,0,7.85,0);
    glow(g,box(.34,.12,9.2),CYAN,0,7.62,0,.85);
    sign(g,lines,6.8,-.04,6.55,0,-Math.PI/2); /* 望西（入場方向） */
    sign(g,lines,6.8,.04,6.55,0,Math.PI/2);
    lobbyFadeables.push({grp:g,kind:"hanging-sign",boxes:[
      [x-.3,5.4,-4.6,x+.3,8.1,4.6]]});
  }
  hangingSign(-11,["獵人總部","HUNTER HQ"]);
  hangingSign(4.5,["商店街","SHOPPING STREET"]);
  /* ---------- 任務櫃台（任務區北排居中 x=-19.6，正對玩家唔斜） ----------
     兩翼連主櫃台總闊約 x=-24.9…-14.3：左邊資訊 counter 右緣 -25.5
     （間距 .6），右邊傳送台左緣 -13.75（間距 .55），唔重疊。 */
  var counter=new THREE.Group();counter.position.set(-19.6,0,-10.15);
  counter.rotation.y=0;lobbyGroup.add(counter);
  part(counter,box(6.6,1.3,1.7),LIGHT,0,.72,0,{receive:true,ol:1.03});
  part(counter,box(7,.24,2.05),PANEL,0,1.48,0,{ol:1.03});
  flat(counter,box(6.2,.78,.1),0x0e2c52,0,.72,.88);
  for(var chx=-2.4;chx<=2.4;chx+=1.2){
    var chev=glow(counter,box(.62,.16,.08),YELL,chx,.72,.95,.95);
    chev.rotation.z=.6;
    var chev2=glow(counter,box(.62,.16,.08),YELL,chx+.34,.72,.95,.95);
    chev2.rotation.z=-.6;
  }
  [-1,1].forEach(function(s){
    var wing=part(counter,box(2.2,1.15,1.4),LIGHT,s*4.05,.64,.55,{receive:true,ol:1.04});
    wing.rotation.y=-s*.5;
    var wtop=part(counter,box(2.45,.2,1.65),PANEL,s*4.05,1.32,.55,{ol:1.04});
    wtop.rotation.y=-s*.5;
    glow(counter,box(2.2,.14,.12),YELL,s*4.28,1.02,1.18,.9).rotation.y=-s*.5;
    part(counter,cyl(.09,.13,1.1,8),DEEP,s*2.1,2.05,-.35,{ol:1.1});
    var scr=glow(counter,box(2.5,1.45,.08),0x5fc9ff,s*2.1,3.15,-.35,.6);
    scr.rotation.x=-.14;scr.rotation.y=-s*.22;
    var scrF=flat(counter,box(2.66,.14,.12),DEEP,s*2.1,3.92,-.45);
    scrF.rotation.y=-s*.22;
    flat(counter,box(1.15,.07,.5),WHITE,s*1.5,1.64,.42,{ry:-s*.15});
    glow(counter,sph(.17,12,9),YELL,s*3.05,1.78,.3,.95);
  });
  sign(counter,["任務櫃台","QUEST COUNTER"],5.6,0,4.85,.55);
  /* 櫃台連翼闊 10.8，分 3 欄逐欄淡出 */
  columnize(counter,[-5.4,-1.8,1.8,5.4],"station",function(a,b){
    return [[-25.0,0,-11.9,-14.2,1.65,-8.5],
            [-23.2,1.7,-11.4,-16.0,4.05,-9.3],
            [-22.5,4.0,-10.6,-16.7,5.75,-8.9]]
      .map(function(t){return [Math.max(t[0],-19.6+a),t[1],t[2],
                                Math.min(t[3],-19.6+b),t[4],t[5]]})
      .filter(function(t){return t[3]>t[0]});});
  collide(-24.95,-11.9,-14.25,-8.65,1.6);
  /* ---------- 換裝終端（西端南側）+ 裝甲展示櫃 ---------- */
  var term=new THREE.Group();term.position.set(-23,0,10.15);
  term.rotation.y=Math.PI-.22;lobbyGroup.add(term);
  part(term,box(3.4,1.05,1.5),0x2e7d5b,0,.55,0,{receive:true,ol:1.04});
  part(term,box(3.6,.2,1.7),DEEP,0,1.16,0,{ol:1.04});
  glow(term,box(3.4,.15,.1),GREEN,0,.88,.78,.95);
  var termScr=new THREE.Mesh(new THREE.PlaneGeometry(3.1,2.05),
    new THREE.MeshBasicMaterial({map:makeTex(512,340,function(g){
      g.fillStyle="#06281c";g.fillRect(0,0,512,340);
      g.strokeStyle="#51ff8a";g.lineWidth=6;g.strokeRect(8,8,496,324);
      g.fillStyle="#51ff8a";g.font="900 44px 'Noto Sans TC',sans-serif";
      g.textAlign="left";g.fillText("裝備系統",34,62);
      g.fillStyle="#123a7d";g.fillRect(34,92,180,200);
      g.fillStyle="#19c8ff";g.beginPath();g.arc(124,150,38,0,7);g.fill();
      g.fillRect(84,196,80,78);
      g.fillStyle="#ffd83d";g.fillRect(84,196,80,18);
      ["#8fe8ff","#19c8ff","#ffd83d","#51ff8a"].forEach(function(col,i){
        g.fillStyle="#0d3a2a";g.fillRect(244,92+i*54,234,40);
        g.fillStyle=col;g.fillRect(256,104+i*54,120+((i*47)%70),16);
      });
    })}));
  termScr.position.set(0,2.75,-.42);termScr.rotation.x=-.16;term.add(termScr);
  flat(term,box(3.35,2.3,.14),DEEP,0,2.75,-.55,{rx:-.16});
  [-1.45,1.45].forEach(function(x){
    part(term,cyl(.09,.13,1.5,8),DEEP,x,1.85,-.55,{ol:1.1});});
  sign(term,["換裝終端","LOADOUT"],4.4,0,4.55,.2);
  var caseGrp=new THREE.Group();caseGrp.position.set(-18.2,0,10.65);
  caseGrp.rotation.y=Math.PI-.25;lobbyGroup.add(caseGrp);
  part(caseGrp,box(1.7,.5,1.1),DEEP,0,.25,0,{ol:1.05});
  glow(caseGrp,cyl(.62,.72,.16,20),GREEN,0,.58,0,.85);
  part(caseGrp,sph(.42,16,12),0x8fe8ff,0,2.05,0,{ol:1.06});
  part(caseGrp,box(.95,1.05,.62),0x19c8ff,0,1.25,0,{ol:1.06});
  glow(caseGrp,sph(.16,12,9),YELL,0,1.42,.36,.95);
  var caseGlass=new THREE.Mesh(new THREE.BoxGeometry(1.6,2.5,1),
    new THREE.MeshBasicMaterial({color:0xbfefff,transparent:true,opacity:.16,depthWrite:false}));
  caseGlass.position.y=1.75;caseGlass.renderOrder=10;caseGrp.add(caseGlass);
  flat(caseGrp,box(1.75,.16,1.15),DEEP,0,3.05,0);
  /* 終端轉向南（local +x 約指向世界 -x），分 2 欄 */
  columnize(term,[-2.2,0,2.2],"station",function(a,b){
    return [[-25.1,0,8.9,-20.9,1.35,11.9],
            [-24.8,1.5,9.6,-21.2,4.0,11.9],
            [-25,3.9,9.3,-21,5.5,11.2]]
      .map(function(t){return [Math.max(t[0],-23-b),t[1],t[2],
                                Math.min(t[3],-23-a),t[4],t[5]]})
      .filter(function(t){return t[3]>t[0]});});
  lobbyFadeables.push({grp:caseGrp,kind:"info",boxes:[
    [-19.2,0,9.7,-17.2,3.2,11.6]]});
  collide(-25.0,9.05,-21.0,11.9,1.35);
  collide(-19.05,9.85,-17.35,11.55,3.1);
  /* ---------- 總部資訊 counter（任務櫃台左邊 x=-27.3，正對玩家） ----------
     闊 3.6（x=-29.1…-25.5），西牆內面 -29.6、櫃台左翼 -24.9，
     兩邊各留約 .5–.6 間距，唔重疊。膠囊展示櫃移去傳送點東鄰。 */
  var infoGrp=new THREE.Group();infoGrp.position.set(-27.3,0,-10.35);
  infoGrp.rotation.y=0;lobbyGroup.add(infoGrp);
  part(infoGrp,box(3.4,1.05,1.5),PANEL,0,.55,0,{receive:true,ol:1.04});
  part(infoGrp,box(3.6,.2,1.7),DEEP,0,1.16,0,{ol:1.04});
  glow(infoGrp,box(3.4,.15,.1),CYAN,0,.88,.78,.95);
  var board=new THREE.Mesh(new THREE.PlaneGeometry(3.1,2.05),
    new THREE.MeshBasicMaterial({map:makeTex(512,340,function(g){
      g.fillStyle="#0a1f44";g.fillRect(0,0,512,340);
      g.strokeStyle="#19c8ff";g.lineWidth=6;g.strokeRect(8,8,496,324);
      g.fillStyle="#ffffff";g.font="900 44px 'Noto Sans TC',sans-serif";
      g.textAlign="left";g.fillText("總部資訊",34,62);
      [["#ffd83d",300],["#51ff8a",210],["#8fe8ff",255],["#ff8a3d",160]]
      .forEach(function(row,i){
        g.fillStyle="#16345f";g.fillRect(34,92+i*54,444,40);
        g.fillStyle=row[0];g.beginPath();g.arc(62,112+i*54,11,0,7);g.fill();
        g.fillRect(92,104+i*54,row[1],16);
      });
    })}));
  board.position.set(0,2.75,-.42);board.rotation.x=-.16;infoGrp.add(board);
  flat(infoGrp,box(3.35,2.3,.14),DEEP,0,2.75,-.55,{rx:-.16});
  [-1.45,1.45].forEach(function(x){
    part(infoGrp,cyl(.09,.13,1.5,8),DEEP,x,1.85,-.55,{ol:1.1});});
  sign(infoGrp,["獵人總部","HUNTER HQ"],4.4,0,4.55,.2);
  var case2=new THREE.Group();case2.position.set(-7.9,0,-10.65);
  case2.rotation.y=0;lobbyGroup.add(case2);
  part(case2,box(1.7,.5,1.1),DEEP,0,.25,0,{ol:1.05});
  glow(case2,cyl(.62,.72,.16,20),CYAN,0,.58,0,.85);
  var capsule=part(case2,new THREE.CapsuleGeometry(.34,.75,6,14),WHITE,0,1.55,0,{ol:1.06});
  capsule.rotation.z=.5;
  glow(case2,sph(.3,14,10),YELL,0,2.55,0,.95);
  var caseGlass2=new THREE.Mesh(new THREE.BoxGeometry(1.6,2.5,1),
    new THREE.MeshBasicMaterial({color:0xbfefff,transparent:true,opacity:.16,depthWrite:false}));
  caseGlass2.position.y=1.75;caseGlass2.renderOrder=10;case2.add(caseGlass2);
  flat(case2,box(1.75,.16,1.15),DEEP,0,3.05,0);
  columnize(infoGrp,[-2.2,0,2.2],"info",function(a,b){
    return [[-29.2,0,-11.9,-25.4,1.35,-9.4],
            [-29.0,1.5,-11.9,-25.6,4.0,-9.9],
            [-29.1,3.9,-11.2,-25.5,5.5,-9.6]]
      .map(function(t){return [Math.max(t[0],-27.3+a),t[1],t[2],
                                Math.min(t[3],-27.3+b),t[4],t[5]]})
      .filter(function(t){return t[3]>t[0]});});
  lobbyFadeables.push({grp:case2,kind:"info",boxes:[
    [-8.8,0,-11.6,-7.0,3.2,-9.7]]});
  collide(-29.15,-11.9,-25.45,-9.45,1.35);
  collide(-8.75,-11.55,-7.05,-9.85,3.1);
  /* ---------- 商店街店面（東端兩側成排） ----------
     外觀由 FACILITIES registry 驅動（招牌/主題色/位置），props 按 type 分。
     本地座標：店面正面 +z，背櫃貼牆 -z；北側店 ry=0、南側店 ry=π。
     籌備中預留位：行近出提示，唔開介面。 */
  function buildShop(f,gx,gz,ry,bodyColor){
    var g=new THREE.Group();g.position.set(gx,0,gz);g.rotation.y=ry;
    lobbyGroup.add(g);
    /* 店面門框：兩側壁柱 + 門楣（貼店面，唔係獨立柱） */
    [-3.3,3.3].forEach(function(x){
      part(g,box(.55,5.9,.55),bodyColor,x,2.95,.55,{receive:true,ol:1.03});
      glow(g,box(.12,5.2,.1),f.theme,x,2.8,.86,.9);
    });
    part(g,box(7.15,.55,.6),bodyColor,0,6.05,.55,{ol:1.02});
    glow(g,box(7.15,.13,.1),f.theme,0,5.72,.88,.9);
    /* 背櫃 + 貨架 */
    part(g,box(5.8,3.6,.8),PANEL,0,1.8,-1.2,{receive:true,ol:1.02});
    flat(g,box(5.2,2.95,.1),0x0e2c52,0,1.95,-.76);
    [1.55,2.45].forEach(function(y){
      part(g,box(5.2,.12,.55),DEEP,0,y,-.55,{ol:1.04});});
    glow(g,box(5.8,.14,.12),f.theme,0,3.68,-.85,.9);
    /* 櫥窗玻璃（櫃台兩側） */
    [-2.35,2.35].forEach(function(x){
      var wg=new THREE.Mesh(new THREE.BoxGeometry(1.5,2.2,.06),
        new THREE.MeshBasicMaterial({color:0xbfefff,transparent:true,
          opacity:.18,depthWrite:false}));
      wg.position.set(x,2.6,.72);wg.renderOrder=10;g.add(wg);
      flat(g,box(1.62,.14,.12),DEEP,x,3.76,.72);
    });
    /* 櫃台 */
    part(g,box(5.6,1.25,1.5),bodyColor,0,.63,.35,{receive:true,ol:1.03});
    part(g,box(5.9,.2,1.8),PANEL,0,1.35,.35,{ol:1.03});
    flat(g,box(5.1,.72,.08),0x0e2c52,0,.63,1.12);
    glow(g,box(5.1,.15,.08),f.theme,0,.98,1.14,.95);
    /* 簷篷 + 招牌 */
    var canopy=part(g,box(6.2,.18,2.7),bodyColor,0,4.08,-.15,{ol:1.02});
    canopy.rotation.x=.3;
    glow(g,box(6.2,.13,.13),f.theme,0,3.68,1.12,.9);
    sign(g,f.sign,5.2,0,4.95,.35);
    /* 籌備中企牌（櫃台面）：已開業嘅店唔放 */
    if(!f.enabled){
      comingSoonSign(g,1.85,1.8,2.0,1.0,-.16);
      [-.6,.6].forEach(function(dx){
        flat(g,box(.08,.55,.08),DEEP,1.8+dx,1.62,.95);});
    }
    /* props 按 type */
    if(f.type==="shop-equipment"){
      part(g,sph(.36,16,12),0x8fe8ff,-1.95,2.9,-.55,{ol:1.06});
      part(g,box(.78,.85,.48),0x19c8ff,-.75,2.95,-.55,{ol:1.06});
      part(g,box(.6,.7,.45),YELL,.45,2.88,-.55,{ol:1.06});
      part(g,box(.58,.52,.85),GREEN,1.65,2.78,-.5,{ol:1.06});
      var blade=glow(g,cyl(.045,.045,1.7,8),0x5fc9ff,-1.55,1.95,-.5,.95);
      blade.rotation.z=1.15;
      flat(g,box(.16,.42,.16),DEEP,-2.25,1.72,-.5);
      var buster=part(g,cyl(.27,.32,.95,14),0x19c8ff,.35,1.92,-.5,{ol:1.05});
      buster.rotation.x=Math.PI/2;
      glow(g,new THREE.TorusGeometry(.3,.06,8,20),YELL,.35,1.92,-.05,.95);
      part(g,box(.85,1.05,.16),0xff8a3d,1.85,2.05,-.55,{ol:1.05});
    }else if(f.type==="shop-item"){
      var capCols=[0xff6b9d,GREEN,YELL,CYAN,0xb07dff];
      [1.92,2.82].forEach(function(y,row){
        for(var i=0;i<5;i++){
          var cap=part(g,new THREE.CapsuleGeometry(.17,.34,5,12),
            row?WHITE:capCols[i],-2+i*1.0,y,-.55,{ol:1.07});
          cap.rotation.z=.45;
          if(row)glow(g,sph(.13,10,8),capCols[i],-2+i*1.0,y+.34,-.42,.9);
        }
      });
      [-1.4,0,1.4].forEach(function(x,i){
        part(g,cyl(.15,.18,.58,10),capCols[i],x,1.74,.55,{ol:1.07});
        glow(g,cyl(.09,.09,.16,8),WHITE,x,2.1,.55,.9);
      });
    }else if(f.type==="forge"){
      part(g,box(1.8,2.3,1.0),0x3a2a33,-1.95,1.15,-.62,{receive:true,ol:1.03});
      glow(g,box(1.0,1.0,.1),0xff7a1e,-1.95,.98,-.08,.95);
      glow(g,box(.7,.55,.1),YELL,-1.95,.85,-.04,.95);
      part(g,cyl(.22,.27,1.7,10),0x5a4a55,-1.95,3.1,-.75,{ol:1.05});
      part(g,cyl(.42,.55,.62,12),DEEP,-2.25,.31,1.35,{ol:1.05});
      part(g,box(1.15,.34,.46),0x9fb6cc,-2.25,.8,1.35,{ol:1.05});
      var hammerH=flat(g,cyl(.05,.05,.95,8),0x8a5a2e,-1.55,1.15,1.3);
      hammerH.rotation.z=.7;
      var hammerHead=part(g,box(.42,.3,.3),0x9fb6cc,-1.22,1.5,1.3,{ol:1.06});
      hammerHead.rotation.z=.7;
      [0,1,2].forEach(function(i){
        part(g,box(.62,.2,.34),YELL,.4+i*.15,1.72+i*.21,-.55,{ol:1.06,ry:i*.25});});
      var blank=glow(g,cyl(.04,.04,1.6,8),0xffb35c,1.85,2.85,-.5,.95);
      blank.rotation.z=-1.1;
      [.2,.9,1.6].forEach(function(x){
        glow(g,sph(.09,8,6),0xffb35c,x,2.2+((x*7)%1)*.5,-.3,.95);});
    }
    /* 碰撞 + 淡出（世界 AABB：北側店 gz<0 櫃台向南，反之亦然） */
    var north=gz<0;
    var zFront=north?gz+1.35:gz-1.35,zWall=north?-11.9:11.9;
    collide(gx-3.55,Math.min(zFront,zWall),gx+3.55,Math.max(zFront,zWall),1.45);
    collide(gx-3.55,north?-11.9:10.2,gx+3.55,north?-10.2:11.9,3.7);
    /* 店面闊 7.3，分 3 欄逐欄淡出（南側店 local +x 指向世界 -x） */
    columnize(g,[-3.65,-1.22,1.22,3.65],"facility",function(a,b){
      return [[north?gx+a:gx-b,0,Math.min(zFront,zWall),
               north?gx+b:gx-a,6.4,Math.max(zFront,zWall)]];});
    return g;
  }
  /* 預留店位：同街店面門框 + 捲閘 + 招牌，唔填滿 */
  function buildReservedShop(f,gx,gz,ry){
    var g=new THREE.Group();g.position.set(gx,0,gz);g.rotation.y=ry;
    lobbyGroup.add(g);
    [-3.3,3.3].forEach(function(x){
      part(g,box(.55,5.9,.55),0x3a4a66,x,2.95,.55,{receive:true,ol:1.03});
      glow(g,box(.12,5.2,.1),f.theme,x,2.8,.86,.7);
    });
    part(g,box(7.15,.55,.6),0x3a4a66,0,6.05,.55,{ol:1.02});
    glow(g,box(7.15,.13,.1),f.theme,0,5.72,.88,.7);
    sign(g,f.sign,5.2,0,4.95,.35);
    /* 捲閘門面 */
    flat(g,box(5.6,3.9,.16),0x546a8c,0,1.95,-.55,{receive:true});
    for(var sy=.45;sy<3.8;sy+=.42)
      flat(g,box(5.6,.09,.06),0x33507e,0,sy,-.45);
    flat(g,box(5.9,.22,.3),DEEP,0,4.0,-.5);
    comingSoonSign(g,2.3,0,2.5,-.3);
    /* 門前虛線地標 + 施工箱 */
    for(var segx=-2.6;segx<=2.6;segx+=1.3)
      glow(g,box(.85,.05,.16),f.theme,segx,.05,1.6,.7);
    part(g,box(.95,.95,.95),0xc4741f,2.35,.48,1.15,{ol:1.04,ry:.3});
    part(g,box(.7,.7,.7),0xe08a2e,2.4,1.3,1.1,{ol:1.04,ry:-.2});
    var north=gz<0;
    var zFront=north?gz+1.75:gz-1.75,zWall=north?-11.9:11.9;
    collide(gx-3.55,Math.min(zFront,zWall),gx+3.55,Math.max(zFront,zWall),3.9);
    columnize(g,[-3.65,-1.22,1.22,3.65],"facility",function(a,b){
      return [[north?gx+a:gx-b,0,Math.min(zFront,zWall),
               north?gx+b:gx-a,6.4,Math.max(zFront,zWall)]];});
    return g;
  }
  function facilityById(id){
    for(var i=0;i<FACILITIES.length;i++)if(FACILITIES[i].id===id)return FACILITIES[i];
    return null;
  }
  buildShop(facilityById("equip-shop"),8.5,-10.25,0,0x8a4a1f);
  buildShop(facilityById("item-shop"),15.8,-10.25,0,0x8a2f4d);
  buildReservedShop(facilityById("reserved-skill"),23.1,-10.25,0);
  buildShop(facilityById("forge"),12.15,10.25,Math.PI,0x4a3566);
  buildReservedShop(facilityById("reserved-guild"),19.45,10.25,Math.PI);
  /* ---------- 全息投影台（大道南側展示位，唔阻路） ---------- */
  var holoGrp=new THREE.Group();holoGrp.position.set(-1,0,6.9);lobbyGroup.add(holoGrp);
  part(holoGrp,cyl(1.75,2.0,.55,28),PANEL,0,.28,0,{receive:true,ol:1.03});
  part(holoGrp,cyl(1.5,1.65,.22,28),DEEP,0,.66,0,{ol:1.03});
  glow(holoGrp,new THREE.TorusGeometry(1.62,.07,10,44),CYAN,0,.58,0,.9)
    .rotation.x=Math.PI/2;
  var beam=new THREE.Mesh(new THREE.CylinderGeometry(.3,1.45,2.5,24,1,true),
    new THREE.MeshBasicMaterial({color:0x19c8ff,transparent:true,opacity:.16,
      blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
  beam.position.y=1.95;beam.renderOrder=9;holoGrp.add(beam);
  var globe=new THREE.Mesh(new THREE.SphereGeometry(.95,20,14),
    new THREE.MeshBasicMaterial({color:0x5fc9ff,wireframe:true,transparent:true,opacity:.75}));
  globe.position.y=2.35;globe.renderOrder=13;holoGrp.add(globe);
  lobbyAnim.holo=globe;
  var globeCore=new THREE.Mesh(new THREE.SphereGeometry(.55,18,12),
    glowMat(0x19c8ff,.35));
  globeCore.position.y=2.35;globeCore.renderOrder=12;holoGrp.add(globeCore);
  [1.3,1.5].forEach(function(r,i){
    var ring=new THREE.Mesh(new THREE.TorusGeometry(r,.045,8,48),
      glowMat(i?YELL:CYAN,.9));
    ring.position.y=2.35;ring.rotation.x=1.1+i*.55;ring.rotation.y=i*.7;
    ring.renderOrder=14;
    holoGrp.add(ring);lobbyAnim.rings.push(ring);
  });
  for(var oi=0;oi<3;oi++){
    var orb=glow(holoGrp,sph(.14,12,9),oi===1?YELL:GREEN,1.45,2.35,0,.95);
    lobbyAnim.orbs.push(orb);
  }
  lobbyFadeables.push({grp:holoGrp,kind:"hologram",cyl:{x:-1,z:6.9,r:2.05,h:3.6}});
  collide(-2.95,4.95,.95,8.85,.8);
  /* ---------- 出發傳送點（任務櫃台右邊 x=-11.6,z=-9.6，貼北牆） ----------
     任務流程第二步：櫃台接好任務，行去櫃台右邊傳送點㩒 E
     先出發。傳送台係貼地圓台（可企上去，左矮柱 -13.87 同櫃台
     右翼 -14.25 間距 .38，右矮柱 -9.33 同膠囊展示櫃 -8.75 間距 .26），
     兩側貼北牆矮柱（有碰撞）+ 北牆招牌 + 懸浮光環入淡出清單。
     特效開關：所有發光件入 lobbyAnim.teleportFx，未接任務全部
     隱藏熄機（只剩台面/矮柱/招牌等靜態裝置），接好半秒 fade in。 */
  var teleFac=facilityById("teleporter");
  var teleGrp=new THREE.Group();teleGrp.name="teleporter";
  teleGrp.position.set(teleFac.x,0,teleFac.z);
  lobbyGroup.add(teleGrp);
  function teleFx(m){m.visible=false;m.userData.baseOpacity=m.material.opacity;
    m.material.opacity=0;lobbyAnim.teleportFx.push(m);return m}
  flat(teleGrp,cyl(1.7,1.85,.14,36),DEEP,0,.07,0,{receive:true});
  flat(teleGrp,cyl(1.45,1.56,.1,36),PANEL,0,.16,0,{receive:true});
  var teleRing=new THREE.Mesh(new THREE.RingGeometry(1.12,1.42,44),
    glowMat(CYAN,.9));
  teleRing.rotation.x=-Math.PI/2;teleRing.position.y=.22;teleRing.renderOrder=11;
  teleGrp.add(teleFx(teleRing));
  var teleCore=new THREE.Mesh(new THREE.CircleGeometry(.82,36),
    glowMat(0x8fe8ff,.8));
  teleCore.rotation.x=-Math.PI/2;teleCore.position.y=.22;teleCore.renderOrder=11;
  teleGrp.add(teleFx(teleCore));lobbyAnim.teleportCore=teleCore;
  for(var ta=0;ta<8;ta++){
    var ang=ta*Math.PI/4;
    var tick=teleFx(glow(teleGrp,box(.36,.06,.13),YELL,
      Math.cos(ang)*1.6,.17,Math.sin(ang)*1.6,.9));
    tick.rotation.y=-ang;
  }
  var teleBeam=new THREE.Mesh(
    new THREE.CylinderGeometry(.32,1.0,3.5,28,1,true),
    new THREE.MeshBasicMaterial({color:0x19c8ff,transparent:true,opacity:.27,
      blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
  teleBeam.position.y=1.95;teleBeam.renderOrder=9;teleGrp.add(teleFx(teleBeam));
  lobbyAnim.teleportBeam=teleBeam;
  /* 淡出組：兩側貼北牆矮柱 + 懸浮環 + 北牆招牌（台面本身唔淡） */
  var teleFade=new THREE.Group();teleFade.name="teleporter-fade";
  teleFade.position.set(teleFac.x,0,teleFac.z);
  lobbyGroup.add(teleFade);lobbyAnim.teleFadeGrp=teleFade;
  [-1,1].forEach(function(side){
    var px=side*1.95;
    part(teleFade,box(.55,2.6,.55),PANEL,px,1.3,-1.65,{receive:true,ol:1.04});
    part(teleFade,box(.7,.18,.7),DEEP,px,2.68,-1.65,{ol:1.04});
    flat(teleFade,box(.4,.95,.07),0x0e2c52,px,1.75,-1.35); /* 熄機暗屏 */
    teleFx(glow(teleFade,box(.34,.85,.05),0x5fc9ff,px,1.75,-1.3,.8));
    teleFx(glow(teleFade,box(.1,1.9,.05),CYAN,px+side*.24,1.15,-1.35,.95));
    teleFx(glow(teleFade,sph(.11,12,9),YELL,px,2.42,-1.32,.95));
    collide(teleFac.x+px-.32,teleFac.z-1.95,
            teleFac.x+px+.32,teleFac.z-1.35,2.6);
  });
  [[1.45,3.55,CYAN],[1.05,3.95,YELL]].forEach(function(cfg){
    var ring=teleFx(glow(teleFade,new THREE.TorusGeometry(cfg[0],.06,10,52),
      cfg[2],0,cfg[1],0,.9));
    ring.rotation.x=Math.PI/2;ring.userData.baseY=cfg[1];
    lobbyAnim.teleportRings.push(ring);
  });
  /* 招牌貼北牆望南（玩家方向），下面光帶屬特效、未接唔著 */
  sign(teleFade,teleFac.sign,3.4,0,4.75,-2.08,0);
  teleFx(glow(teleFade,box(3.4,.1,.08),CYAN,0,4.12,-2.05,.85));
  lobbyFadeables.push({grp:teleFade,kind:"teleporter",boxes:[
    [teleFac.x-2.3,0,teleFac.z-2.0,teleFac.x-1.6,2.85,teleFac.z-1.25],
    [teleFac.x+1.6,0,teleFac.z-2.0,teleFac.x+2.3,2.85,teleFac.z-1.25],
    [teleFac.x-1.9,3.3,teleFac.z-2.2,teleFac.x+1.9,5.4,teleFac.z+1.6]]});
  /* ---------- 傢俬 / 植栽（大道兩側，唔入大道、唔設柱） ---------- */
  function planter(x,z,ry){
    var g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=ry||0;
    lobbyGroup.add(g);
    part(g,box(2.6,.75,1.05),0x2e7d5b,0,.38,0,{receive:true,ol:1.04});
    flat(g,box(2.4,.14,.85),0x3a2a1c,0,.8,0);
    [-.8,0,.8].forEach(function(dx,i){
      part(g,sph(.52,14,10),i===1?0x35b56b:0x2e9e6b,dx,1.18,0,{ol:1.05});
      glow(g,sph(.11,10,8),i===1?YELL:0xff8ab0,dx+.3,1.5,.3,.9);
    });
    var vert=Math.abs(Math.sin(ry||0))>.5;
    lobbyFadeables.push({grp:g,kind:"planter",boxes:[vert
      ?[x-.75,0,z-1.5,x+.75,1.8,z+1.5]
      :[x-1.5,0,z-.75,x+1.5,1.8,z+.75]]});
    if(vert)collide(x-.6,z-1.35,x+.6,z+1.35,1.1);
    else collide(x-1.35,z-.6,x+1.35,z+.6,1.1);
  }
  planter(-9,-4.7);planter(-9,4.7);
  planter(2.5,-4.7);
  planter(26.8,-6.5);planter(26.8,6.5);       /* 東端休息區 */
  planter(-28.3,6.8,Math.PI/2); /* 西端南牆邊（北側係資訊 counter） */
  function bench(x,z,ry){
    var g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=ry;
    lobbyGroup.add(g);
    part(g,box(3.1,.28,1.05),0xe08a2e,0,.68,0,{receive:true,ol:1.04});
    part(g,box(3.1,.85,.22),0xc4741f,0,1.25,-.48,{ol:1.04});
    [-1.25,1.25].forEach(function(dx){
      part(g,box(.28,.62,.9),DEEP,dx,.31,0,{ol:1.06});});
    var horiz=Math.abs(Math.sin(ry))<.5;
    lobbyFadeables.push({grp:g,kind:"bench",boxes:[horiz
      ?[x-1.65,0,z-.7,x+1.65,1.8,z+.7]
      :[x-.7,0,z-1.65,x+.7,1.8,z+1.65]]});
    if(horiz)collide(x-1.6,z-.65,x+1.6,z+.65,1.2);
    else collide(x-.65,z-1.6,x+.65,z+1.6,1.2);
  }
  bench(-5,-6.3,0);bench(-5,6.3,Math.PI);      /* 中段大道兩側望大道 */
  bench(26.8,-3.4,Math.PI);bench(26.8,3.4,0);  /* 東端大窗前休息 */
  /* 補給機（南牆中段） */
  var vend=new THREE.Group();vend.position.set(-12.5,0,11.15);
  vend.rotation.y=Math.PI;lobbyGroup.add(vend);
  part(vend,box(1.7,3.1,1.0),0xd64545,0,1.55,0,{receive:true,ol:1.04});
  flat(vend,box(1.25,1.7,.08),0x0e2c52,-.1,2.05,.52);
  [.55,.05,-.45].forEach(function(dy,i){
    glow(vend,box(.95,.3,.06),[CYAN,GREEN,YELL][i],-.1,2.05+dy,.57,.85);});
  flat(vend,box(1.25,.55,.08),DEEP,-.1,.62,.52);
  sign(vend,["補給","SUPPLY"],1.5,0,3.45,.3);
  lobbyFadeables.push({grp:vend,kind:"info",boxes:[
    [-13.4,0,10.4,-11.6,3.9,11.9]]});
  collide(-13.35,10.5,-11.65,11.9,3.1);
  lobbyGroup.visible=false;
})();
export function setLobbyVisible(v){
  lobbyGroup.visible=v;
  arenaGroup.visible=!v; /* 大廳同 arena 互斥，唔好互相露面 */
}

/* ---------- interact prompt ----------
   由 FACILITIES registry 驅動：enabled 設施出 [E/✕] 提示，
   籌備中（enabled:false）只出狀態提示，唔開假介面。 */
export var nearStation=null;
export var nearFacility=null;
export function updateInteract(){
  nearStation=null;nearFacility=null;
  if(G.mode!=="lobby"||G.teleporting){$("interactPrompt").classList.add("hidden");
    $("tInteract").classList.add("hidden");return}
  var best=3.4;
  FACILITIES.forEach(function(f){
    var d=Math.hypot(P.x-f.x,P.z-f.z);
    if(d<best){best=d;nearFacility=f}
  });
  nearStation=nearFacility;
  var el=$("interactPrompt");
  if(nearFacility&&nearFacility.type==="teleport"){
    var aq=acceptedQuest();
    if(aq){
      el.innerHTML="<b>[E/✕]</b> 傳送出發 ・ "+aq.name;
      $("tInteract").textContent="出發";
    }else{
      el.innerHTML="🌀 傳送點 ・ 先去任務櫃台接任務";
      $("tInteract").textContent="先接任務";
    }
    el.classList.remove("hidden");
    $("tInteract").classList.remove("hidden");
  }else if(nearFacility&&nearFacility.enabled){
    el.innerHTML="<b>[E/✕]</b> "+nearFacility.action+" ・ "+nearFacility.name;
    el.classList.remove("hidden");
    $("tInteract").textContent=nearFacility.action;
    $("tInteract").classList.remove("hidden");
  }else if(nearFacility){
    el.innerHTML="🚧 "+nearFacility.name+" ・ "+(nearFacility.status||"籌備中")+
      "（將來開放）";
    el.classList.remove("hidden");
    $("tInteract").classList.add("hidden");
  }else{
    el.classList.add("hidden");$("tInteract").classList.add("hidden");
  }
}
export function tryInteract(){
  if(G.mode==="playing")return tryUseHealDevice(); /* 手機互動掣：回復裝置 */
  if(G.mode!=="lobby"||G.teleporting||!nearFacility)return false;
  if(!nearFacility.enabled){SFX.empty();return false} /* 籌備中：唔開介面 */
  if(nearFacility.type==="info"){
    var aq2=acceptedQuest();
    showBanner("獵人總部資訊",aq2
      ?"已接任務："+aq2.name+" ・ 去任務櫃台右邊傳送點出發"
      :"任務櫃台接任務 ・ 接好去櫃台右邊傳送點出發 ・ 南面換裝終端",
      false,2600);
    SFX.ja();
  }
  else if(nearFacility.type==="quest")openQuestPanel();
  else if(nearFacility.type==="loadout")openLoadout();
  else if(nearFacility.type==="shop-item")openShop();
  else if(nearFacility.type==="forge")openForge();
  else if(nearFacility.type==="teleport")return departFromTeleporter();
  else return false;
  return true;
}
/* 傳送點出發：未接任務只提示；已接先傳送特效 + 短暫倒數，
   之後先真正 startQuest。傳送期間鎖移動/互動（uiOpen="teleport"），
   唔好行開咗都照出發。任務變咗未解鎖（例如重置存檔）就取消已接。 */
export function departFromTeleporter(){
  var aq=acceptedQuest();
  if(!aq){
    SFX.empty();
    showBanner("未接任務","先去任務櫃台接任務，再返傳送點出發",false,2000);
    return false;
  }
  if(!questUnlocked(aq,SAVE.questClears)){
    setAcceptedQuest(null);SFX.empty();
    showBanner("任務未解鎖","已取消接任務，請去櫃台重新揀",false,2000);
    return false;
  }
  var questId=aq.id;
  G.teleporting=true;G.uiOpen="teleport";
  $("interactPrompt").classList.add("hidden");
  $("tInteract").classList.add("hidden");
  spawnBeam(P.x,P.z,2.2,0x19c8ff);
  spawnParticles(P.x,1.4,P.z,42,0x19c8ff,5,.9,1.4,-1,4);
  spawnParticles(P.x,2.2,P.z,24,0xffd83d,3.5,.9,1,-1,3);
  SFX.teleport();
  showBanner("傳送中…",aq.name+" ・ 出發！",false,1200);
  setTimeout(function(){
    if(G.mode!=="lobby"||!G.teleporting)return;
    G.teleporting=false;G.uiOpen=null;
    if(!startQuest(questId)){
      /* 出發失敗（理論上唔會）：回復大廳操作，已接狀態保留再試 */
      updateAcceptedQuestUI();
    }
  },850);
  return true;
}
/* 櫃台接任務 / 取消：只改已接狀態，唔即刻出擊 */
export function acceptQuest(questId){
  var q=QUEST_BY_ID[questId];
  if(!q||!questUnlocked(q,SAVE.questClears))return false;
  setAcceptedQuest(questId);
  closePanels();
  SFX.ja();
  showBanner("已接任務",q.name+" ・ 前往傳送點出發",false,2400);
  return true;
}
export function cancelAcceptedQuest(){
  if(!G.acceptedQuestId)return false;
  setAcceptedQuest(null);
  SFX.empty();
  return true;
}


/* ---------- 補品商店 ----------
   商品清單由 shopCatalog() 生成（equipment.ts 有 buyPrice 嘅補品），
   加新補品填 catalog 就自動上架。買/賣分頁同屏一版，補品數量
   逐件加減（1–99）；賣出分頁下半加背包裝備逐件賣（賣價
   equipmentSellPrice 按部位 × 階級，已裝備 / 已預裝灰色唔賣得，
   賣出要撳確認防誤觸）。買賣驗證喺 save.ts buy/sellConsumable
   同 sellEquipment，失敗唔扣錢唔入貨，呢度只顯示原因。
   清單長就喺 shop-list 入面捲，成版一屏。 */
export var shopTab="buy";
var shopQty={};
var shopNotice="";
var shopNoticeErr=false;
var shopPendingSellUid=null; /* 等緊確認賣出嘅裝備 uid */
export function openShop(){
  shopPendingSellUid=null;
  shopNotice="補品買入後入背包堆疊，喺換裝終端安排入快捷格 6-0 使用。賣出分頁可以賣補品同背包裝備。";
  shopNoticeErr=false;
  renderShop();
  $("shopScr").classList.remove("hidden");
  G.uiOpen="shop";SFX.ja();
}
function shopQtyOf(id){
  var q=shopQty[id]||1;
  return Math.max(1,Math.min(99,q));
}
export function renderShop(){
  $("shopCredits").textContent=SAVE.credits||0;
  $("creditsNum").textContent=SAVE.credits||0;
  $("shopBag").textContent="🎒 背包 "+backpackUsed()+"/"+BACKPACK_CAPACITY+" 格";
  Array.prototype.forEach.call(document.querySelectorAll("[data-shoptab]"),function(b){
    b.classList.toggle("on",b.getAttribute("data-shoptab")===shopTab);
  });
  var buying=shopTab==="buy";
  $("shopList").innerHTML=shopCatalog().map(function(it){
    var qty=shopQtyOf(it.id),owned=consumableCount(it.id);
    var unit=buying?it.buyPrice:sellPriceOf(it);
    var total=unit*qty;
    var disabled=buying?SAVE.credits<total:owned<qty;
    var eff=it.heal?"回復 HP "+it.heal:"回復 WE "+it.weRestore;
    return "<div class='shop-row'>"+itemIconSvg(it)+
      "<div class='shop-main'><b>"+it.name+"</b> "+
      "<span class='shop-owned'>持有 x"+owned+"</span>"+
      "<small>"+eff+" ・ "+(buying?"買入":"賣出")+" "+unit+
      " 信用點/件"+(buying?"（賣出半價 "+sellPriceOf(it)+"）":"")+"</small></div>"+
      "<div class='shop-qty'>"+
      "<button type='button' data-shopqty='"+it.id+":-1' aria-label='減少數量'>−</button>"+
      "<span class='shop-qty-num'>"+qty+"</span>"+
      "<button type='button' data-shopqty='"+it.id+":1' aria-label='增加數量'>＋</button></div>"+
      "<button type='button' class='shop-act"+(buying?"":" sell")+
      "' data-shopact='"+it.id+"'"+(disabled?" disabled":"")+">"+
      (buying?"🛒 買入 ":"💱 賣出 ")+qty+" 件<br>"+
      (buying?"−":"+")+total+" 信用點</button></div>";
  }).join("")+(buying?"":shopEquipmentRows());
  var n=$("shopNotice");
  n.textContent=shopNotice;
  n.classList.toggle("err",shopNoticeErr);
}
/* 賣出分頁下半：背包裝備逐件列（名稱 / 部位 / 數值 / 賣價），
   重複件分開賣；已裝備 / 已預裝灰色註明唔賣得。撳賣出先變
   確認列（確認 / 取消），確認先真賣，防誤觸。 */
function shopEquipmentRows(){
  var list=equipmentSellList();
  var html="<div class='shop-section'>🎒 背包裝備 ・ 逐件賣出"+
    "<small>已裝備 / 已預裝唔可以賣，要賣先去換裝終端卸下</small></div>";
  if(!list.length)
    return html+"<div class='shop-empty'>背包冇裝備可賣。</div>";
  return html+list.map(function(row){
    var it=row.item,price=equipmentSellPrice(it,row.plus);
    var kindLine=it.kind==="weapon"
      ?(it.weaponType==="buster"?"手炮":"光劍")+" ・ 攻擊 "+
        enhancedAttack(it,row.plus).join("/")+" ・ "+(it.tier||1)+" 級"
      :SLOT_NAMES[it.slot]+" ・ "+armorStatText(it,row.plus)+" ・ "+(it.tier||1)+" 級";
    var act;
    if(!row.sellable)
      act="<button type='button' class='shop-act sell' disabled>"+
        row.note+"</button>";
    else if(shopPendingSellUid===row.uid)
      act="<span class='shop-confirm'>賣出「"+displayName(it,row.plus)+"」？"+
        "<button type='button' class='shop-act sell' "+
        "data-sellequip-confirm='"+row.uid+"'>✔ 確認 +"+price+
        "</button><button type='button' class='shop-act cancel' "+
        "data-sellequip-cancel='1'>✕ 取消</button></span>";
    else
      act="<button type='button' class='shop-act sell' "+
        "data-sellequip='"+row.uid+"'>💱 賣出<br>+"+price+
        " 信用點</button>";
    return "<div class='shop-row"+(row.sellable?"":" equipped")+"'>"+
      itemIconSvg(it)+
      "<div class='shop-main'><b>"+displayName(it,row.plus)+"</b>"+
      "<small>"+kindLine+"</small></div>"+act+"</div>";
  }).join("");
}
function shopFail(reason,it){
  shopNoticeErr=true;SFX.empty();
  if(reason==="no-credits")
    shopNotice="⚠ 信用點唔夠買「"+it.name+"」，冇扣錢。打任務賺信用點再嚟。";
  else if(reason==="backpack-full")
    shopNotice="⚠ 背包已滿（"+backpackUsed()+"/"+BACKPACK_CAPACITY+
      " 格），買唔入「"+it.name+"」，冇扣錢。返換裝終端整理或賣走補品。";
  else if(reason==="not-enough")
    shopNotice="⚠ 「"+it.name+"」持有數量唔夠賣，冇交易。";
  else if(reason==="equipped")
    shopNotice="⚠ 「"+it.name+"」已裝備 / 已預裝，唔可以賣。去換裝終端卸下先。";
  else if(reason==="last-weapon")
    shopNotice="⚠ 「"+it.name+"」係最後一件武器，唔可以賣，唔好賣到冇武器出擊。";
  else shopNotice="⚠ 交易唔成功，冇扣錢。";
}
function bindShopUI(){
  Array.prototype.forEach.call(document.querySelectorAll("[data-shoptab]"),function(b){
    b.addEventListener("click",function(){
      shopTab=b.getAttribute("data-shoptab");
      shopPendingSellUid=null;SFX.ja();renderShop();
    });
  });
  $("shopCloseBtn").addEventListener("click",closePanels);
  /* 數量加減 + 買賣掣：清單重畫唔使重綁，委派喺容器 */
  $("shopList").addEventListener("click",function(ev){
    var t=ev.target;
    while(t&&t!==$("shopList")&&!t.getAttribute("data-shopqty")&&
      !t.getAttribute("data-shopact")&&!t.getAttribute("data-sellequip")&&
      !t.getAttribute("data-sellequip-confirm")&&
      !t.getAttribute("data-sellequip-cancel"))t=t.parentNode;
    if(!t||t===$("shopList"))return;
    var q=t.getAttribute("data-shopqty");
    if(q){
      var parts=q.split(":");
      shopQty[parts[0]]=Math.max(1,Math.min(99,
        shopQtyOf(parts[0])+parseInt(parts[1],10)));
      SFX.ja();renderShop();return;
    }
    /* 裝備賣出：撳賣出 -> 確認列；取消唔賣；確認先交易 */
    if(t.getAttribute("data-sellequip-cancel")){
      shopPendingSellUid=null;SFX.ja();renderShop();return;
    }
    var sellUid=t.getAttribute("data-sellequip");
    if(sellUid){
      shopPendingSellUid=sellUid;SFX.ja();renderShop();return;
    }
    var confirmUid=t.getAttribute("data-sellequip-confirm");
    if(confirmUid){
      var inst=findInstance(confirmUid);
      var eit=inst?EQUIPMENT_BY_ID[inst.id]:null;
      var r3=sellEquipment(confirmUid);
      shopPendingSellUid=null;
      if(r3.ok){
        shopNoticeErr=false;SFX.heal();
        shopNotice="✔ 賣出「"+r3.name+"」，+"+r3.gain+
          " 信用點（餘額 "+r3.credits+"，背包 "+
          r3.used+"/"+BACKPACK_CAPACITY+" 格）";
      }else if(eit)shopFail(r3.reason,eit);
      else{shopNoticeErr=true;shopNotice="⚠ 嗰件裝備已經唔喺背包，冇交易。"}
      renderShop();return;
    }
    var id=t.getAttribute("data-shopact");
    if(!id||t.disabled)return;
    var it=EQUIPMENT_BY_ID[id],qty=shopQtyOf(id);
    if(shopTab==="buy"){
      var r=buyConsumable(id,qty);
      if(r.ok){
        shopNoticeErr=false;SFX.heal();
        shopNotice="✔ 買入「"+it.name+"」x"+qty+"，−"+r.cost+
          " 信用點（餘額 "+r.credits+"，持有 x"+r.owned+"）";
      }else shopFail(r.reason,it);
    }else{
      var r2=sellConsumable(id,qty);
      if(r2.ok){
        shopNoticeErr=false;SFX.heal();
        shopNotice="✔ 賣出「"+it.name+"」x"+qty+"，+"+r2.gain+
          " 信用點（餘額 "+r2.credits+"，持有 x"+r2.owned+"）";
        if(shopQtyOf(id)>Math.max(1,r2.owned))
          shopQty[id]=Math.max(1,r2.owned);
      }else shopFail(r2.reason,it);
    }
    renderShop();
  });
}


/* ---------- 強化工房 ----------
   清單由 save.ts enhanceList() 生成（已裝備 + 預裝 + 背包），
   逐件顯示而家數值 -> 強化後數值同費用；撳強化變確認列，
   確認先扣錢（enhanceEquipment 驗證，錢唔夠 / +3 唔扣）。
   一屏，清單長喺 forgeList 入面捲；手掣 ✕ 確認 / ○ 返回
   經 input.ts padMenuRoot("forge")。 */
export var forgeNotice="";
var forgeNoticeErr=false;
var forgePendingUid=null;
export function armorStatText(it,plus){
  var st=enhancedStats(it,plus),parts=[];
  if(st.maxHp)parts.push("HP 上限 +"+st.maxHp);
  if(st.maxWe)parts.push("WE 上限 +"+st.maxWe);
  if(st.atkPct)parts.push("攻擊力 +"+st.atkPct+"%");
  if(st.speedPct)parts.push("移動速度 +"+st.speedPct+"%");
  if(st.def)parts.push("防禦 +"+st.def);
  if(st.dashCdPct)parts.push("Dash 冷卻 "+st.dashCdPct+"%");
  return parts.join(" ・ ");
}
function forgeValueText(it,plus){
  return it.kind==="weapon"
    ?"攻擊 "+enhancedAttack(it,plus).join("/")
    :armorStatText(it,plus);
}
export function openForge(){
  forgePendingUid=null;
  forgeNotice="揀一件裝備強化到 +1 至 +3，確認先扣信用點，唔會失敗。武器每級攻擊 +8%，裝甲主屬性 +20%，防禦每兩級 +1。";
  forgeNoticeErr=false;
  renderForge();
  $("forgeScr").classList.remove("hidden");
  G.uiOpen="forge";SFX.ja();
}
export function renderForge(){
  $("forgeCredits").textContent=SAVE.credits||0;
  $("creditsNum").textContent=SAVE.credits||0;
  var list=enhanceList();
  $("forgeList").innerHTML=list.length?list.map(function(row){
    var it=row.item,plus=clampPlus(row.plus);
    var cost=enhanceCost(it,plus);
    var kindLine=(it.kind==="weapon"
      ?(it.weaponType==="buster"?"手炮":"光劍")
      :SLOT_NAMES[it.slot])+" ・ "+(it.tier||1)+" 級 ・ "+row.note;
    var values=forgeValueText(it,plus)+(cost!==null
      ?" <b style='color:#7dff8a'>→ +"+(plus+1)+"："+
        forgeValueText(it,plus+1)+"</b>"
      :" <b style='color:#ffd83d'>已達最高 +"+ENHANCE_MAX+"</b>");
    var act;
    if(cost===null)
      act="<button type='button' class='shop-act' disabled>MAX +"+
        ENHANCE_MAX+"</button>";
    else if(forgePendingUid===row.uid)
      act="<span class='shop-confirm'>強化「"+displayName(it,plus)+
        "」去 +"+(plus+1)+"？"+
        "<button type='button' class='shop-act' "+
        "data-forge-confirm='"+row.uid+"'>✔ 確認 −"+cost+
        "</button><button type='button' class='shop-act cancel' "+
        "data-forge-cancel='1'>✕ 取消</button></span>";
    else
      act="<button type='button' class='shop-act' "+
        "data-forge='"+row.uid+"'"+(SAVE.credits<cost?" disabled":"")+
        ">🔨 強化 +"+(plus+1)+"<br>−"+cost+" 信用點"+
        (SAVE.credits<cost?"（唔夠）":"")+"</button>";
    return "<div class='shop-row'>"+itemIconSvg(it)+
      "<div class='shop-main'><b>"+displayName(it,plus)+"</b>"+
      "<small>"+kindLine+"</small><small>"+values+"</small></div>"+
      act+"</div>";
  }).join("")
  :"<div class='shop-empty'>冇裝備可強化。</div>";
  var n=$("forgeNotice");
  n.textContent=forgeNotice;
  n.classList.toggle("err",forgeNoticeErr);
}
function bindForgeUI(){
  $("forgeCloseBtn").addEventListener("click",closePanels);
  $("forgeList").addEventListener("click",function(ev){
    var t=ev.target;
    while(t&&t!==$("forgeList")&&!t.getAttribute("data-forge")&&
      !t.getAttribute("data-forge-confirm")&&
      !t.getAttribute("data-forge-cancel"))t=t.parentNode;
    if(!t||t===$("forgeList"))return;
    if(t.getAttribute("data-forge-cancel")){
      forgePendingUid=null;SFX.ja();renderForge();return;
    }
    var uid=t.getAttribute("data-forge");
    if(uid){
      if(t.disabled)return;
      forgePendingUid=uid;SFX.ja();renderForge();return;
    }
    var confirmUid=t.getAttribute("data-forge-confirm");
    if(confirmUid){
      var r=enhanceEquipment(confirmUid);
      forgePendingUid=null;
      if(r.ok){
        forgeNoticeErr=false;SFX.heal();
        applyEquipment(); /* HP/WE 上限即時跟新數值 */
        forgeNotice="✔ 「"+r.name+"」強化完成，−"+r.cost+
          " 信用點（餘額 "+r.credits+"），數值即時生效。";
      }else{
        forgeNoticeErr=true;SFX.empty();
        forgeNotice=r.reason==="no-credits"
          ?"⚠ 信用點唔夠（要 "+r.cost+"，得 "+r.credits+"），冇扣錢。"
          :r.reason==="max"?"⚠ 已經 +"+ENHANCE_MAX+" 封頂，冇扣錢。"
          :"⚠ 強化唔成功，冇扣錢。";
      }
      renderForge();
    }
  });
}

/* ---------- quest counter: list -> detail ----------
   列表由 quests.ts registry 生成；加新任務唔使改呢度。 */
export var selectedQuestId=null;
export function openQuestPanel(){
  renderQuestList();
  $("questScr").classList.remove("hidden");
  G.uiOpen="quest";SFX.ja();
}
export function closePanels(){
  $("questScr").classList.add("hidden");
  $("loadoutScr").classList.add("hidden");
  $("shopScr").classList.add("hidden");
  $("forgeScr").classList.add("hidden");
  G.uiOpen=null;
}
function statsLine(){
  var st=derivedStats();
  return "HP "+st.maxHp+" ・ WE "+st.maxWe+" ・ 攻擊 ×"+st.atkMult.toFixed(2)+
    " ・ 防禦 "+st.def+" ・ 移速 ×"+st.speedMult.toFixed(2)+
    " ・ 💰 信用點 "+(SAVE.credits||0);
}
/* 由任務 drops 表砌報酬摘要，唔寫死物品名 */
function rewardSummary(quest){
  var parts=[];
  if(quest.drops.enemyPool&&quest.drops.enemyPool.length)
    parts.push("裝甲部件（小怪掉落）");
  var g=SKILL_BY_ID[quest.drops.bossGuaranteed];
  var gi=EQUIPMENT_BY_ID[quest.drops.bossGuaranteed];
  if(g&&!skillUnlocked(g.id))
    parts.push("<b style='color:#8fe8ff'>Boss 必掉技能「"+g.name+"」"+g.icon+"（"+WEAPON_TYPES[g.weaponType].name+"技能）</b>");
  else if(gi&&(!quest.drops.bossGuaranteedFirstClearOnly||!(SAVE.questClears[quest.id]>0)))
    parts.push("<b style='color:#ffb35c'>Boss 首次必掉「"+gi.name+"」"+gi.icon+"（"+gi.desc+"）</b>");
  else if(quest.drops.bossPool&&quest.drops.bossPool.length)
    parts.push("Boss 掉裝甲部件");
  return "報酬："+parts.join(" ・ ");
}
export function renderQuestList(){
  selectedQuestId=null;
  $("questListView").classList.remove("hidden");
  $("questDetailView").classList.add("hidden");
  var aq=acceptedQuest();
  var banner=$("questAccepted");
  if(aq){
    banner.innerHTML="✔ 已接任務：<b>"+aq.name+"</b> ・ 前往傳送點出發"+
      "<button type='button' data-cancel-accepted>取消任務</button>"+
      "<br><small>揀其他任務可以改接；接好之後可以先去換裝 / 商店街。</small>";
    banner.classList.remove("hidden");
    banner.querySelector("[data-cancel-accepted]").addEventListener("click",function(){
      cancelAcceptedQuest();renderQuestList();
    });
  }else{
    banner.innerHTML="";banner.classList.add("hidden");
  }
  $("questList").innerHTML=QUESTS.map(function(q){
    var unlocked=questUnlocked(q,SAVE.questClears);
    var clears=SAVE.questClears[q.id]||0;
    var isAccepted=G.acceptedQuestId===q.id;
    return "<button class='q-row"+(unlocked?"":" locked")+(isAccepted?" accepted":"")+
      "' data-quest='"+q.id+"'"+(unlocked?"":" disabled")+">"+
      "<span class='q-main'><b>"+(unlocked?"":"🔒 ")+q.name+
      (isAccepted?" <span class='q-accepted-badge'>✔ 已接</span>":"")+"</b>"+
      "<small>Boss："+q.boss.name+" ・ "+q.map.name+"<br>"+
      (unlocked?rewardSummary(q):questLockText(q))+"</small></span>"+
      "<span class='q-meta'>推薦 Lv."+q.recommendedLevel+
      "<small>完成 "+clears+" 次</small></span></button>";
  }).join("");
  $("questStats").textContent="目前裝備數值："+statsLine();
  Array.prototype.forEach.call(document.querySelectorAll("[data-quest]"),function(b){
    b.addEventListener("click",function(){
      openQuestDetail(b.getAttribute("data-quest"));
    });
  });
}
export function openQuestDetail(questId){
  var q=QUEST_BY_ID[questId];
  if(!q||!questUnlocked(q,SAVE.questClears))return;
  selectedQuestId=questId;
  $("questListView").classList.add("hidden");
  $("questDetailView").classList.remove("hidden");
  $("questDetailName").textContent=q.name;
  $("questDetailDesc").textContent=q.desc;
  $("questReward").innerHTML=rewardSummary(q);
  $("questWeapon").textContent="武器 palette："+SAVE.palettes.map(function(pal,i){
    var w=paletteWeaponItem(i);
    if(!w)return "P"+(i+1)+"（空）";
    var sk=pal.skills.filter(Boolean).map(function(sid){
      return SKILL_BY_ID[sid].name}).join("/");
    return "P"+(i+1)+" "+w.name+(sk?"（"+sk+"）":"");
  }).join(" ・ ")+" ・ 戰鬥中 Tab/Z/滾輪切換";
  $("questDetailMeta").textContent="地圖："+q.map.name+" ・ 推薦 Lv."+
    q.recommendedLevel+" ・ 已完成 "+(SAVE.questClears[q.id]||0)+" 次 ・ 目前裝備數值："+statsLine();
  var isAccepted=G.acceptedQuestId===questId;
  var otherAccepted=G.acceptedQuestId&&!isAccepted;
  var goBtn=$("questGoBtn");
  goBtn.disabled=isAccepted;
  goBtn.textContent=isAccepted?"✔ 已接任務 ・ 前往傳送點出發"
    :otherAccepted?"✔ 改接呢個任務 ACCEPT":"✔ 接任務 ACCEPT";
  goBtn.style.opacity=isAccepted?.65:"";
  $("questCancelAcceptedBtn").classList.toggle("hidden",!isAccepted);
  SFX.ja();
}

/* ---------- character + backpack UI ----------
   真格位制背包（借 ROO 版式概念，素材全自家 SVG/3D）：
   左邊角色面板（3D 預覽企中間，已裝備格圍住兩邊，唔佔背包格），
   中間背包格仔陣連空格（容量 BACKPACK_CAPACITY），右側分類頁籤，
   詳情面板。只顯示擁有嘅物品；裝備逐件佔格，補品同款重疊。
   格仔由 SAVE.items 實例生成，加新物品填 catalog 就自動入格。 */
export var bpTab="all";
export var loPage="bag"; /* 換裝頁籤："bag" 背包 | "palette" 武器 palette，一屏切換唔捲頁 */
export var bpSelected=null; /* {type:"bag",uid} | {type:"equip",slot} | {type:"paletteWeapon",idx} */
var bpNotice="";
var BP_TABS=[
  {id:"all",label:"全部"},{id:"equip",label:"裝備"},
  {id:"weapon",label:"武器"},{id:"armor",label:"裝甲"},
  {id:"consumable",label:"補品"}
];
function bpVisible(it){
  if(bpTab==="all")return true;
  if(bpTab==="equip")return it.kind!=="consumable";
  return it.kind===bpTab;
}
function cssColor(n){return "#"+("000000"+(n>>>0).toString(16)).slice(-6)}
/* 自家 SVG 圖示：形狀由 catalog shape 欄位決定，顏色用 color */
export function itemIconSvg(it,cls){
  var c=cssColor(it.color),d="#0a0a12",body="";
  var st='stroke="'+d+'" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"';
  switch(it.shape){
    case "ice":
      body='<g stroke="'+c+'" stroke-width="4" stroke-linecap="round">'+
        '<path d="M24 5v38M8 14l32 20M40 14L8 34"/></g>'+
        '<g stroke="'+d+'" stroke-width="1.6" stroke-linecap="round" opacity=".45">'+
        '<path d="M24 5v38M8 14l32 20M40 14L8 34"/></g>'+
        '<path d="M24 5l-5 6M24 5l5 6M24 43l-5-6M24 43l5-6" stroke="'+c+'" stroke-width="3.4" fill="none" stroke-linecap="round"/>'+
        '<circle cx="24" cy="24" r="4.5" fill="#fff" '+st+'/>';
      break;
    case "bolt":
      body='<polygon points="27,3 12,27 21,27 17,45 37,19 27,19" fill="'+c+'" '+st+'/>';
      break;
    case "helmet":
      body='<path d="M9 31a15 15 0 0 1 30 0v4H9z" fill="'+c+'" '+st+'/>'+
        '<rect x="7" y="33" width="34" height="6" fill="#123a7d" '+st+'/>'+
        '<rect x="16" y="24" width="16" height="6" fill="#0d2352" '+st+'/>'+
        '<path d="M24 8v10" stroke="#fff" stroke-width="4" stroke-linecap="round"/>';
      break;
    case "chest":
      body='<path d="M14 7h20l7 9-5 4v18H12V20l-5-4z" fill="'+c+'" '+st+'/>'+
        '<path d="M12 24h24M24 15v23" stroke="'+d+'" stroke-width="2.4"/>'+
        '<circle cx="24" cy="17" r="4" fill="#ffd83d" '+st+'/>';
      break;
    case "arm":
      body='<path d="M14 44l6-18h11l-3 18z" fill="'+c+'" '+st+'/>'+
        '<rect x="17" y="6" width="19" height="17" rx="5" fill="'+c+'" '+st+'/>'+
        '<path d="M22 7v9M27 7v9M32 7v9" stroke="'+d+'" stroke-width="2.4"/>'+
        '<path d="M17 17h19" stroke="'+d+'" stroke-width="2.4"/>'+
        '<rect x="11" y="40" width="20" height="6" fill="#123a7d" '+st+'/>';
      break;
    case "boot":
      body='<path d="M15 5h13v22l13 7v7H15z" fill="'+c+'" '+st+'/>'+
        '<path d="M15 34h26" stroke="'+d+'" stroke-width="2.4"/>'+
        '<path d="M19 12h6M19 19h6" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>';
      break;
    case "buster":
      body='<rect x="6" y="18" width="26" height="13" rx="4" fill="'+c+'" '+st+'/>'+
        '<rect x="30" y="21" width="12" height="7" fill="#123a7d" '+st+'/>'+
        '<circle cx="15" cy="24.5" r="5" fill="#fff" '+st+'/>'+
        '<path d="M12 31l3 11h8l-2-11z" fill="#123a7d" '+st+'/>';
      break;
    case "saber":
      body='<polygon points="34,4 42,12 20,34 14,28" fill="'+c+'" '+st+'/>'+
        '<rect x="8" y="30" width="12" height="6" transform="rotate(45 14 33)" fill="#123a7d" '+st+'/>'+
        '<circle cx="10" cy="40" r="4" fill="#ffd83d" '+st+'/>';
      break;
    case "spin":
      body='<path d="M40 24a16 16 0 1 1-5-11" fill="none" stroke="'+c+'" stroke-width="5" stroke-linecap="round"/>'+
        '<polygon points="30,4 42,12 28,16" fill="'+c+'" '+st+'/>'+
        '<circle cx="24" cy="24" r="4.5" fill="#fff" '+st+'/>';
      break;
    case "lunge":
      body='<polygon points="8,10 30,24 8,38 14,24" fill="'+c+'" '+st+'/>'+
        '<path d="M30 14l12 10-12 10" fill="none" stroke="'+c+'" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>';
      break;
    case "capsule":
      body='<g transform="rotate(35 24 24)">'+
        '<rect x="9" y="17" width="30" height="15" rx="7.5" fill="#fff" '+st+'/>'+
        '<path d="M24 17h7.5a7.5 7.5 0 0 1 0 15H24z" fill="'+c+'" '+st+'/>'+
        '<path d="M16.5 20.5v8M12.5 24.5h8" stroke="#e33" stroke-width="3.2" stroke-linecap="round"/></g>';
      break;
    default:
      body='<polygon points="24,5 42,24 24,43 6,24" fill="'+c+'" '+st+'/>';
  }
  return '<svg class="'+(cls||"bp-ic")+'" viewBox="0 0 48 48" aria-hidden="true">'+body+"</svg>";
}
var STAT_LABELS={maxHp:"HP 上限",maxWe:"WE 上限",def:"防禦",
  atkPct:"攻擊力 %",speedPct:"移動速度 %",dashCdPct:"Dash 冷卻 %"};
function effectRows(it,plus){
  if(it.kind==="weapon")
    return [["武器種類",WEAPON_TYPES[it.weaponType].name],
      ["普通攻擊",it.weaponType==="buster"
        ?enhancedAttack(it,plus).join(" / ")+"（普通/蓄力1/蓄力2）"
        :enhancedAttack(it,plus).join(" / ")+"（三段）"],
      ["可配技能",SKILL_CATALOG.filter(function(sk){
        return sk.weaponType===it.weaponType}).map(function(sk){
        return sk.name+(skillUnlocked(sk.id)?"":"（未解鎖）")}).join("、")]];
  if(it.kind==="consumable"){
    var eff=[];
    if(it.heal)eff.push("回復 HP "+it.heal);
    if(it.weRestore)eff.push("回復 WE "+it.weRestore);
    var rows=[["效果","使用"+eff.join(" ・ ")],
      ["使用方法","安排入 subpalette 快捷格，任務中㩒 6-0"],
      ["每格重疊上限",it.stackLimit||99]];
    if(it.buyPrice)rows.push(["補品商店","買入 "+it.buyPrice+
      " 信用點 ・ 賣出 "+sellPriceOf(it)+" 信用點"]);
    return rows;
  }
  var rows=[],st=enhancedStats(it,plus);
  for(var k in STAT_LABELS)if(st[k])
    rows.push([STAT_LABELS[k],(st[k]>0?"+":"")+st[k]]);
  if(clampPlus(plus)>0)rows.push(["強化等級","+"+clampPlus(plus)+
    "（工房強化）"]);
  return rows;
}
/* 同部位已裝備嗰件做數值比較：升綠跌紅（Dash 冷卻越低越好） */
function compareRows(it,plus){
  if(it.kind!=="armor")return "";
  var eq=equippedItem(it.slot),eqInst=equippedInstance(it.slot);
  if(!eq)return "";
  var aStats=enhancedStats(it,plus),
    bStats=enhancedStats(eq,eqInst?eqInst.plus:0);
  var rows="";
  {
    for(var k in STAT_LABELS){
      var a=aStats[k]||0,b=bStats[k]||0;
      if(!a&&!b)continue;
      var diff=a-b,good=k==="dashCdPct"?diff<0:diff>0,bad=k==="dashCdPct"?diff>0:diff<0;
      rows+="<div class='bp-cmp-row'><span>"+STAT_LABELS[k]+"</span><b class='"+
        (good?"up":bad?"down":"")+"'>"+(b>0?"+":"")+b+" → "+(a>0?"+":"")+a+
        (diff?"（"+(diff>0?"+":"")+diff+"）":"")+"</b></div>";
    }
  }
  return "<div class='bp-cmp'><div class='bp-cmp-title'>同已裝備「"+displayName(eq,eqInst?eqInst.plus:0)+"」比較</div>"+rows+"</div>";
}
/* ---------- 角色 3D 預覽 ----------
   用 buildHunter 骨架模型（同戰鬥共用 builder），獨立 renderer
   渲染一幀（開背包 / 換裝先 render，唔佔主 loop）。裝備外觀經
   applyHunterGear 同步：overlay 件開關 + catalog color 染色。 */
var preview=null;
function ensurePreview(){
  if(preview)return preview;
  var canvas=$("bpPreview");
  var renderer=new THREE.WebGLRenderer({canvas:canvas,antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
  renderer.setSize(260,340,false);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  var scene2=new THREE.Scene();
  scene2.add(new THREE.HemisphereLight(0xbfe6ff,0x3a5a8a,1.3));
  var key=new THREE.DirectionalLight(0xffffff,2.4);
  key.position.set(4,7,6);scene2.add(key);
  var hunter=buildHunter();
  hunter.grp.rotation.y=.5; /* 微微側身，睇到立體感 */
  scene2.add(hunter.grp);
  var gear=new THREE.Group();scene2.add(gear);
  var cam=new THREE.PerspectiveCamera(34,260/340,.1,50);
  cam.position.set(0,1.95,8.2);cam.lookAt(0,1.6,0);
  preview={renderer:renderer,scene:scene2,cam:cam,gear:gear,hunter:hunter};
  return preview;
}
function renderPreview(){
  var pv;
  try{pv=ensurePreview()}catch(e){return}
  var w=paletteWeaponItem(null);
  /* GLB Hunter 已載入：預覽用同一份載入結果嘅 clone（idle pose），
     裝甲 overlay 同武器跟存檔顯示+換色，同戰鬥模型一致。
     GLB 未到/冇 GLB 就照舊程序版 builder。 */
  if(!pv.glbHunter){
    var glbPv=buildGlbPreview();
    if(glbPv){
      pv.glbHunter=glbPv;
      glbPv.grp.rotation.y=.5;
      pv.scene.add(glbPv.grp);
      pv.hunter.grp.visible=false;
    }
  }
  if(pv.glbHunter){
    var gr=pv.glbHunter.refs;
    applyHunterGear(pv.glbHunter,{head:equippedItem("head"),body:equippedItem("body"),
      arm:equippedItem("arm"),foot:equippedItem("foot"),weapon:w});
    if(gr.buster)gr.buster.visible=!(w&&w.weaponType==="saber");
    if(gr.hilt)gr.hilt.visible=!!(w&&w.weaponType==="saber");
    if(gr.blade)gr.blade.visible=gr.bladeCore.visible=!!(w&&w.weaponType==="saber");
    if(gr.bladeGlow)gr.bladeGlow.visible=!!(w&&w.weaponType==="saber");
    pv.glbHunter.poseIdle();
    pv.renderer.render(pv.scene,pv.cam);
    return;
  }
  /* 同戰鬥模型同一套 builder + applyHunterGear，唔再另外砌 overlay：
     裝甲 overlay 開關/染色、武器色（劍刃/手炮環）全部跟存檔。 */
  applyHunterGear(pv.hunter,{head:equippedItem("head"),body:equippedItem("body"),
    arm:equippedItem("arm"),foot:equippedItem("foot"),weapon:w});
  /* 預覽 pose：微微側身，劍 palette 顯示劍刃，手炮 palette 舉炮 */
  var r=pv.hunter.refs;
  r.blade.visible=r.bladeCore.visible=!!(w&&w.weaponType==="saber");
  if(r.bladeGlow)r.bladeGlow.visible=!!(w&&w.weaponType==="saber");
  r.armL.rotation.x=w&&w.weaponType==="saber"?-.9:.08;
  r.armL.rotation.z=.18;r.elL.rotation.x=-.25;
  r.armR.rotation.x=w&&w.weaponType==="buster"?-1.15:-.08;
  r.armR.rotation.z=-.18;r.elR.rotation.x=w&&w.weaponType==="buster"?0:-.3;
  r.chest.rotation.y=.12;
  pv.renderer.render(pv.scene,pv.cam);
}
export function openLoadout(){
  bpNotice="";
  renderLoadout();
  $("loadoutScr").classList.remove("hidden");
  G.uiOpen="loadout";SFX.ja();
  renderPreview();
}
var resetArmed=false;
var CHAR_RIGHT=SLOT_ORDER; /* 右邊裝甲：頭/身/手/腳 */
function charPaletteHtml(idx){
  var w=paletteWeaponItem(idx);
  var sel=bpSelected&&bpSelected.type==="paletteWeapon"&&bpSelected.idx===idx;
  var tag="Palette "+(idx+1)+(idx===SAVE.activePalette?" ・ 使用中":"");
  if(!w){
    return "<button class='bp-eqslot empty"+(sel?" sel":"")+
      "' data-palslot='"+idx+"' title='Palette "+(idx+1)+"（未預裝武器）'>"+
      "<span class='bp-eqslot-emptyic'>—</span>"+
      "<span class='bp-eqslot-name'>未預裝</span>"+
      "<span class='bp-eqslot-tag'>"+tag+"</span></button>";
  }
  return "<button class='bp-eqslot filled"+(sel?" sel":"")+
    (idx===SAVE.activePalette?" active":"")+
    "' data-palslot='"+idx+"' title='"+displayName(w,paletteWeaponPlus(idx))+"'>"+
    itemIconSvg(w)+
    "<span class='bp-eqslot-name'>"+displayName(w,paletteWeaponPlus(idx))+"</span>"+
    "<span class='bp-eqslot-tag'>"+tag+"</span></button>";
}
function charSlotHtml(slot){
  var it=equippedItem(slot),eqInst=equippedInstance(slot);
  var sel=bpSelected&&bpSelected.type==="equip"&&bpSelected.slot===slot;
  if(!it){
    var ghost=equipmentInSlot(slot)[0];
    return "<button class='bp-eqslot empty"+(sel?" sel":"")+
      "' data-eqslot='"+slot+"' title='"+SLOT_NAMES[slot]+"（未裝備）'>"+
      (ghost?itemIconSvg(ghost,"bp-ic eqghost"):"")+
      "<span class='bp-eqslot-name'>"+SLOT_NAMES[slot]+"</span></button>";
  }
  return "<button class='bp-eqslot filled"+(sel?" sel":"")+
    "' data-eqslot='"+slot+"' title='"+displayName(it,eqInst?eqInst.plus:0)+"'>"+
    itemIconSvg(it)+
    "<span class='bp-eqslot-name'>"+displayName(it,eqInst?eqInst.plus:0)+"</span>"+
    "<span class='bp-eqslot-tag'>"+SLOT_NAMES[slot]+"</span></button>";
}
export function renderLoadout(){
  resetArmed=false;
  $("loPageBag").classList.toggle("hidden",loPage!=="bag");
  $("loPagePalette").classList.toggle("hidden",loPage!=="palette");
  Array.prototype.forEach.call(document.querySelectorAll("[data-lopage]"),function(b){
    b.classList.toggle("on",b.getAttribute("data-lopage")===loPage);
  });
  var st=derivedStats();
  $("loStats").innerHTML=
    "<div><span>HP 上限</span><b>"+st.maxHp+"</b></div>"+
    "<div><span>WE 上限</span><b>"+st.maxWe+"</b></div>"+
    "<div><span>攻擊力</span><b>×"+st.atkMult.toFixed(2)+"</b></div>"+
    "<div><span>防禦</span><b>"+st.def+"</b></div>"+
    "<div><span>移動速度</span><b>×"+st.speedMult.toFixed(2)+"</b></div>"+
    "<div><span>Dash 冷卻</span><b>×"+st.dashCdMult.toFixed(2)+"</b></div>";
  /* 角色面板：裝備格圍住預覽 */
  $("bpCharLeft").innerHTML=SAVE.palettes.map(function(_,i){return charPaletteHtml(i)}).join("");
  $("bpCharRight").innerHTML=CHAR_RIGHT.map(charSlotHtml).join("");
  /* 背包容量 */
  var used=backpackUsed(),over=backpackOver();
  $("bpCap").innerHTML="格位 <b class='"+(over?"over":backpackFull()?"full":"")+"'>"+
    used+" / "+BACKPACK_CAPACITY+"</b>"+
    (over?" ⚠ 已超格，整理背包":"");
  /* 右側分類頁籤 */
  $("bpTabs").innerHTML=BP_TABS.map(function(t){
    return "<button class='bp-tab"+(bpTab===t.id?" on":"")+
      "' data-bptab='"+t.id+"'>"+t.label+"</button>";
  }).join("");
  /* 格仔陣：只顯示擁有嘅，空格補到容量（超格就全部顯示） */
  var visible=SAVE.items.filter(function(inst){
    return bpVisible(EQUIPMENT_BY_ID[inst.id]);
  });
  var cells=visible.map(function(inst){
    var it=EQUIPMENT_BY_ID[inst.id];
    var sel=bpSelected&&bpSelected.type==="bag"&&bpSelected.uid===inst.uid;
    return "<button class='bp-cell"+(sel?" sel":"")+
      "' data-bpuid='"+inst.uid+"' title='"+displayName(it,inst.plus)+"'>"+
      itemIconSvg(it)+
      "<span class='bp-cell-name'>"+displayName(it,inst.plus)+"</span>"+
      (it.kind==="consumable"&&inst.qty>1
        ?"<span class='bp-qty'>x"+inst.qty+"</span>":"")+
      "</button>";
  });
  var totalCells=Math.max(BACKPACK_CAPACITY,visible.length);
  for(var i=cells.length;i<totalCells;i++)
    cells.push("<div class='bp-cell empty' aria-hidden='true'></div>");
  $("bpGrid").innerHTML=cells.join("");
  renderPaletteSetup();
  /* 詳情面板 */
  renderDetail();
  $("loSaveNote").textContent=(bpNotice?bpNotice+" ・ ":"")+(saveAvailable
    ?"存檔：已完成任務 "+SAVE.clears+" 次 ・ 背包自動儲存（localStorage）"
    :"⚠ 呢個預覽環境封咗 localStorage，存檔只保留到今次 session；正式版不受影響。");
  $("resetSaveBtn").textContent="重置存檔";
  bindLoadoutEvents();
  renderPreview();
}
/* ---------- palette 設定（預裝武器 / 配技能 / subpalette）----------
   㩒格開 picker（顯示喺詳情面板），揀完即時生效同存檔。
   setupPick: {type:"weapon"|"skill"|"sub", palette, slot} */
export var setupPick=null;
function skillIconSvg(sk,cls){return itemIconSvg(sk,cls)}
function renderPaletteSetup(){
  $("palSetupRows").innerHTML=SAVE.palettes.map(function(pal,i){
    var w=paletteWeaponItem(i);
    var weaponCell="<button class='pal-set-cell weapon"+(w?" filled":" empty")+
      (setupPick&&setupPick.type==="weapon"&&setupPick.palette===i?" sel":"")+
      "' data-setup-weapon='"+i+"' title='Palette "+(i+1)+" 預裝武器'>"+
      (w?itemIconSvg(w,"bp-ic small"):"<span class='pal-set-emptyic'>—</span>")+
      "<span class='pal-set-name'>"+(w?displayName(w,paletteWeaponPlus(i)):"未預裝")+"</span>"+
      "<span class='pal-set-tag'>P"+(i+1)+(i===SAVE.activePalette?" ・ 使用中":"")+
      (w?" ・ "+WEAPON_TYPES[w.weaponType].name:"")+"</span></button>";
    var skillCells=pal.skills.map(function(sid,j){
      var sk=sid&&SKILL_BY_ID[sid];
      return "<button class='pal-set-cell skill"+(sk?" filled":" empty")+
        (setupPick&&setupPick.type==="skill"&&setupPick.palette===i&&setupPick.slot===j?" sel":"")+
        "' data-setup-skill='"+i+":"+j+"' title='技能格 "+(j+1)+"（鍵 "+(j+1)+"）'>"+
        (sk?skillIconSvg(sk,"bp-ic small"):"<span class='pal-set-emptyic'>—</span>")+
        "<span class='pal-set-name'>"+(sk?sk.name:"未配技能")+"</span>"+
        "<span class='pal-set-tag'>鍵 "+(j+1)+(sk?" ・ WE "+sk.cost:"")+"</span></button>";
    }).join("");
    return "<div class='pal-set-row'>"+weaponCell+
      "<span class='pal-set-arrow'>▶</span>"+skillCells+"</div>";
  }).join("");
  $("subSetupRow").innerHTML="<div class='pal-set-row sub'>"+
    "<span class='pal-set-label'>道具快捷格</span>"+
    SAVE.subpalette.map(function(id,i){
      var it=id&&EQUIPMENT_BY_ID[id];
      return "<button class='pal-set-cell sub"+(it?" filled":" empty")+
        (setupPick&&setupPick.type==="sub"&&setupPick.slot===i?" sel":"")+
        "' data-setup-sub='"+i+"' title='快捷格 "+SUBPALETTE_KEYS[i]+"'>"+
        (it?itemIconSvg(it,"bp-ic small"):"<span class='pal-set-emptyic'>—</span>")+
        "<span class='pal-set-name'>"+(it?it.name+" x"+consumableCount(id):"未安排")+"</span>"+
        "<span class='pal-set-tag'>鍵 "+SUBPALETTE_KEYS[i]+"</span></button>";
    }).join("")+"</div>";
}
function pickerHtml(){
  var pick=setupPick;
  if(pick.type==="weapon"){
    var w=paletteWeaponItem(pick.palette);
    var bagWeapons=SAVE.items.filter(function(inst){
      return EQUIPMENT_BY_ID[inst.id].kind==="weapon"});
    var opts=bagWeapons.map(function(inst){
      var it=EQUIPMENT_BY_ID[inst.id];
      return "<button class='pick-row' data-pick-weapon='"+inst.uid+"'>"+
        itemIconSvg(it,"bp-ic small")+"<span><b>"+displayName(it,inst.plus)+"</b><small>"+
        WEAPON_TYPES[it.weaponType].name+" ・ 普攻 "+enhancedAttack(it,inst.plus).join("/")+
        "</small></span></button>";
    }).join("");
    return "<div class='bp-detail-name'>Palette "+(pick.palette+1)+" 預裝武器</div>"+
      "<div class='bp-detail-desc'>揀背包入面嘅武器預裝入呢組"+
      (w?"；而家預裝緊「"+w.name+"」，換武器會將佢返入背包，唔相容嘅技能格會清走":"")+
      "。</div><div class='pick-list'>"+
      (opts||"<div class='bp-get'>背包冇其他武器。將來掉落新武器會入背包，喺度預裝。</div>")+
      (w?"<button class='pick-row clear' data-pick-weapon=''>卸下預裝武器（返背包）</button>":"")+
      "</div>";
  }
  if(pick.type==="skill"){
    var pal=SAVE.palettes[pick.palette],pw=paletteWeaponItem(pick.palette);
    if(!pw)return "<div class='bp-detail-name'>技能格 "+(pick.slot+1)+"</div>"+
      "<div class='bp-detail-desc'>呢組 palette 未預裝武器，先㩒武器格預裝武器，先配到技能。</div>";
    var opts2=SKILL_CATALOG.map(function(sk){
      var compat=sk.weaponType===pw.weaponType,unlocked=skillUnlocked(sk.id);
      var ok=compat&&unlocked,cur=pal.skills[pick.slot]===sk.id;
      var reason=!unlocked?"🔒 未解鎖（"+sk.source+"）"
        :!compat?"唔相容："+WEAPON_TYPES[sk.weaponType].name+"技能，呢組係"+WEAPON_TYPES[pw.weaponType].name
        :sk.desc;
      return "<button class='pick-row"+(ok?"":" disabled")+(cur?" cur":"")+"'"+
        (ok?" data-pick-skill='"+sk.id+"'":" disabled")+">"+
        skillIconSvg(sk,"bp-ic small")+"<span><b>"+sk.name+
        (cur?"（而家配緊）":"")+"</b><small>"+WEAPON_TYPES[sk.weaponType].name+
        "技能 ・ WE "+sk.cost+" ・ "+reason+"</small></span></button>";
    }).join("");
    return "<div class='bp-detail-name'>Palette "+(pick.palette+1)+
      " 技能格 "+(pick.slot+1)+"（鍵 "+(pick.slot+1)+"）</div>"+
      "<div class='bp-detail-desc'>武器「"+pw.name+"」（"+
      WEAPON_TYPES[pw.weaponType].name+"）只可以配"+
      WEAPON_TYPES[pw.weaponType].name+"技能。</div>"+
      "<div class='pick-list'>"+opts2+
      "<button class='pick-row clear' data-pick-skill=''>清空格</button></div>";
  }
  /* subpalette */
  var consumables=EQUIPMENT_CATALOG.filter(function(it){
    return it.kind==="consumable"});
  var opts3=consumables.map(function(it){
    var cur=SAVE.subpalette[pick.slot]===it.id;
    return "<button class='pick-row"+(cur?" cur":"")+"' data-pick-sub='"+it.id+"'>"+
      itemIconSvg(it,"bp-ic small")+"<span><b>"+it.name+" x"+consumableCount(it.id)+
      (cur?"（而家安排緊）":"")+"</b><small>"+it.desc+"</small></span></button>";
  }).join("");
  return "<div class='bp-detail-name'>道具快捷格（鍵 "+SUBPALETTE_KEYS[pick.slot]+"）</div>"+
    "<div class='bp-detail-desc'>揀補品安排入呢格，任務中㩒 "+
    SUBPALETTE_KEYS[pick.slot]+" 使用；冇貨嗰陣㩒唔會扣嘢。</div>"+
    "<div class='pick-list'>"+opts3+
    "<button class='pick-row clear' data-pick-sub=''>清空格</button></div>";
}
function selectedContext(){
  if(!bpSelected)return null;
  if(bpSelected.type==="bag"){
    var inst=findInstance(bpSelected.uid);
    if(!inst)return null;
    return {inst:inst,it:EQUIPMENT_BY_ID[inst.id],where:"bag"};
  }
  if(bpSelected.type==="paletteWeapon"){
    var pal=SAVE.palettes[bpSelected.idx];
    if(pal&&pal.weapon)return {inst:pal.weapon,
      it:EQUIPMENT_BY_ID[pal.weapon.id],where:"palette",idx:bpSelected.idx};
    return {inst:null,it:null,where:"paletteEmpty",idx:bpSelected.idx};
  }
  var eq=equippedInstance(bpSelected.slot);
  if(eq)return {inst:eq,it:EQUIPMENT_BY_ID[eq.id],where:"equip",
    slot:bpSelected.slot};
  return {inst:null,it:null,where:"empty",slot:bpSelected.slot};
}
function renderDetail(){
  if(setupPick){$("bpDetail").innerHTML=pickerHtml();return}
  var ctx=selectedContext();
  if(!ctx){
    $("bpDetail").innerHTML="<div class='bp-detail-empty'>"+
      "㩒背包格、角色裝備格，或者下面 palette 設定格睇詳情 / 設定。<br><br>"+
      "武器預裝入 palette（唔佔背包格），技能按武器種類配格，"+
      "補品安排入 subpalette 快捷格 6-0。</div>";
    return;
  }
  if(ctx.where==="empty"){
    $("bpDetail").innerHTML="<div class='bp-detail-head'><div>"+
      "<div class='bp-detail-name'>"+SLOT_NAMES[ctx.slot]+"</div>"+
      "<div class='bp-detail-slot'>未裝備</div></div></div>"+
      "<div class='bp-detail-desc'>背包入面有呢個部位嘅裝備就㩒佢裝備；"+
      "未刷到就去任務櫃台出擊，敵機同 Boss 會掉。</div>";
    return;
  }
  if(ctx.where==="paletteEmpty"){
    $("bpDetail").innerHTML="<div class='bp-detail-head'><div>"+
      "<div class='bp-detail-name'>Palette "+(ctx.idx+1)+"</div>"+
      "<div class='bp-detail-slot'>未預裝武器</div></div></div>"+
      "<div class='bp-detail-desc'>㩒下面 palette 設定嘅武器格，"+
      "揀背包武器預裝入呢組；或者㩒背包武器直接揀預裝去邊組。</div>";
    return;
  }
  var it=ctx.it,inst=ctx.inst;
  var eff=effectRows(it,inst.plus).map(function(r){
    return "<div class='bp-cmp-row'><span>"+r[0]+"</span><b>"+r[1]+"</b></div>";
  }).join("");
  var qtyRow=it.kind==="consumable"
    ?"<div class='bp-cmp-row'><span>呢格數量</span><b>x"+(inst.qty||1)+
      "（背包共 x"+itemOwnedCount(it)+"）</b></div>"
    :"<div class='bp-cmp-row'><span>擁有件數</span><b>x"+itemOwnedCount(it)+
      "（含已裝備 / 預裝）</b></div>";
  var action="";
  if(ctx.where==="equip"){
    action="<button class='lo-btn bp-equipbtn on' data-unequip='"+ctx.slot+
      "'>卸下（返背包）</button>"+
      (backpackFull()
        ?"<div class='bp-get'>⚠ 背包已滿（"+backpackUsed()+"/"+
          BACKPACK_CAPACITY+" 格），卸唔到；用咗補品或者整理咗先。</div>":"");
  }else if(ctx.where==="palette"){
    var pal=SAVE.palettes[ctx.idx];
    var skNames=pal.skills.map(function(sid,j){
      return "鍵"+(j+1)+" "+(sid?SKILL_BY_ID[sid].name:"—")}).join(" ・ ");
    action="<div class='bp-get'>技能格："+skNames+"<br>"+
      "㩒下面 palette 設定改武器 / 配技能。</div>"+
      (ctx.idx!==SAVE.activePalette
        ?"<button class='lo-btn bp-equipbtn' data-use-palette='"+ctx.idx+
          "'>切換做使用中 palette</button>":"")+
      "<button class='lo-btn bp-equipbtn on' data-unpalette='"+ctx.idx+
      "'>卸下預裝（返背包）</button>";
  }else if(it.kind==="consumable"){
    action="<div class='bp-get'>安排入 subpalette 快捷格：</div>"+
      "<div class='assign-row'>"+SAVE.subpalette.map(function(id,i){
        return "<button class='lo-btn assign-btn"+(id===it.id?" on":"")+
          "' data-assign-sub='"+i+":"+it.id+"'>鍵 "+SUBPALETTE_KEYS[i]+"</button>";
      }).join("")+"</div>";
  }else if(it.kind==="weapon"){
    action="<div class='bp-get'>預裝入武器 palette：</div>"+
      "<div class='assign-row'>"+SAVE.palettes.map(function(pal,i){
        var pw=paletteWeaponItem(i);
        return "<button class='lo-btn assign-btn' data-assign-palette='"+i+
          ":"+inst.uid+"'>Palette "+(i+1)+
          (pw?"（換走"+pw.name+"）":"（空）")+"</button>";
      }).join("")+"</div>";
  }else{
    action="<button class='lo-btn bp-equipbtn' data-equipuid='"+inst.uid+
      "'>裝備</button>";
  }
  var whereTag=ctx.where==="equip"?" ・ <b class='bp-eqtext'>已裝備</b>"
    :ctx.where==="palette"?" ・ <b class='bp-eqtext'>Palette "+(ctx.idx+1)+
      " 預裝"+(ctx.idx===SAVE.activePalette?" ・ 使用中":"")+"</b>":"";
  $("bpDetail").innerHTML=
    "<div class='bp-detail-head'>"+itemIconSvg(it,"bp-ic big")+
    "<div><div class='bp-detail-name'>"+it.name+"</div>"+
    "<div class='bp-detail-slot'>"+
    (it.kind==="consumable"?"補品":it.kind==="weapon"
      ?WEAPON_TYPES[it.weaponType].name+"武器":SLOT_NAMES[it.slot])+
    whereTag+"</div></div></div>"+
    "<div class='bp-detail-desc'>"+it.desc+"</div>"+
    "<div class='bp-cmp'>"+eff+qtyRow+
    "<div class='bp-cmp-row'><span>來源</span><b>"+it.source+"</b></div></div>"+
    (ctx.where==="bag"?compareRows(it,inst.plus):"")+
    action;
}
function bindLoadoutEvents(){
  function on(sel,fn){
    Array.prototype.forEach.call(document.querySelectorAll(sel),function(b){
      b.addEventListener("click",function(){fn(b)});
    });
  }
  on("[data-bptab]",function(b){
    bpTab=b.getAttribute("data-bptab");bpNotice="";setupPick=null;
    renderLoadout();SFX.ja();
  });
  on("[data-bpuid]",function(b){
    bpSelected={type:"bag",uid:b.getAttribute("data-bpuid")};
    bpNotice="";setupPick=null;renderLoadout();SFX.ja();
  });
  on("[data-eqslot]",function(b){
    bpSelected={type:"equip",slot:b.getAttribute("data-eqslot")};
    bpNotice="";setupPick=null;renderLoadout();SFX.ja();
  });
  on("[data-palslot]",function(b){
    bpSelected={type:"paletteWeapon",
      idx:parseInt(b.getAttribute("data-palslot"),10)};
    bpNotice="";setupPick=null;renderLoadout();SFX.ja();
  });
  on("[data-setup-weapon]",function(b){
    setupPick={type:"weapon",
      palette:parseInt(b.getAttribute("data-setup-weapon"),10)};
    bpNotice="";renderLoadout();SFX.ja();
  });
  on("[data-setup-skill]",function(b){
    var parts=b.getAttribute("data-setup-skill").split(":");
    setupPick={type:"skill",palette:parseInt(parts[0],10),
      slot:parseInt(parts[1],10)};
    bpNotice="";renderLoadout();SFX.ja();
  });
  on("[data-setup-sub]",function(b){
    setupPick={type:"sub",slot:parseInt(b.getAttribute("data-setup-sub"),10)};
    bpNotice="";renderLoadout();SFX.ja();
  });
  on("[data-pick-weapon]",function(b){
    var uid=b.getAttribute("data-pick-weapon")||null;
    var r=setPaletteWeapon(setupPick.palette,uid);
    if(r==="full")bpNotice="⚠ 背包已滿，卸唔到預裝武器";
    else if(r==="last")bpNotice="⚠ 至少要預裝一件武器，唔可以卸走最後一件";
    else if(r){
      var w=paletteWeaponItem(setupPick.palette);
      bpNotice=w?"已預裝「"+w.name+"」入 Palette "+(setupPick.palette+1)
        :"已卸下 Palette "+(setupPick.palette+1)+" 預裝武器";
      setupPick=null;applyEquipment();
    }
    renderLoadout();SFX.heal();
  });
  on("[data-pick-skill]",function(b){
    var sid=b.getAttribute("data-pick-skill")||null;
    var r=setPaletteSkill(setupPick.palette,setupPick.slot,sid);
    if(r===true){
      bpNotice=sid?"已配技能「"+SKILL_BY_ID[sid].name+"」入 Palette "+
        (setupPick.palette+1)+" 技能格 "+(setupPick.slot+1)
        :"已清走技能格";
      setupPick=null;
    }else if(r==="incompatible")bpNotice="⚠ 技能同武器種類唔相容";
    else if(r==="locked")bpNotice="⚠ 技能未解鎖";
    renderLoadout();SFX.heal();
  });
  on("[data-pick-sub]",function(b){
    var id=b.getAttribute("data-pick-sub")||null;
    if(setSubpalette(setupPick.slot,id)){
      bpNotice=id?"已安排「"+EQUIPMENT_BY_ID[id].name+"」入快捷格 "+
        SUBPALETTE_KEYS[setupPick.slot]:"已清走快捷格";
      setupPick=null;
    }
    renderLoadout();SFX.heal();
  });
  on("[data-assign-palette]",function(b){
    var parts=b.getAttribute("data-assign-palette").split(":");
    var idx=parseInt(parts[0],10),uid=parts[1];
    var inst=findInstance(uid);
    if(inst&&setPaletteWeapon(idx,uid)===true){
      bpSelected={type:"paletteWeapon",idx:idx};
      bpNotice="已預裝「"+EQUIPMENT_BY_ID[inst.id].name+"」入 Palette "+(idx+1);
      applyEquipment();renderLoadout();SFX.heal();
    }
  });
  on("[data-assign-sub]",function(b){
    var parts=b.getAttribute("data-assign-sub").split(":");
    var idx=parseInt(parts[0],10),id=parts[1];
    if(setSubpalette(idx,id)){
      bpNotice="已安排「"+EQUIPMENT_BY_ID[id].name+"」入快捷格 "+
        SUBPALETTE_KEYS[idx];
      renderLoadout();SFX.heal();
    }
  });
  on("[data-use-palette]",function(b){
    var idx=parseInt(b.getAttribute("data-use-palette"),10);
    if(setActivePalette(idx)){
      bpNotice="已切換做 Palette "+(idx+1)+"（"+paletteWeaponItem(idx).name+"）";
      renderLoadout();SFX.ja();
    }
  });
  on("[data-unpalette]",function(b){
    var idx=parseInt(b.getAttribute("data-unpalette"),10);
    var w=paletteWeaponItem(idx);
    var r=setPaletteWeapon(idx,null);
    if(r==="full")bpNotice="⚠ 背包已滿，卸唔到「"+w.name+"」";
    else if(r==="last")bpNotice="⚠ 至少要預裝一件武器，唔可以卸走最後一件";
    else if(r){
      bpSelected={type:"paletteWeapon",idx:idx};
      bpNotice="已卸下「"+w.name+"」，返入背包";
      applyEquipment();
    }
    renderLoadout();SFX.heal();
  });
  on("[data-equipuid]",function(b){
    var uid=b.getAttribute("data-equipuid");
    var inst=findInstance(uid);
    if(inst&&equipInstance(uid)){
      bpSelected={type:"equip",slot:EQUIPMENT_BY_ID[inst.id].slot};
      bpNotice="已裝備「"+EQUIPMENT_BY_ID[inst.id].name+"」";
      applyEquipment();renderLoadout();SFX.heal();
    }
  });
  on("[data-unequip]",function(b){
    var slot=b.getAttribute("data-unequip");
    var inst=equippedInstance(slot);
    var r=unequipSlot(slot);
    if(r==="full"){
      bpNotice="⚠ 背包已滿，卸唔到「"+EQUIPMENT_BY_ID[inst.id].name+"」";
      renderLoadout();SFX.empty();
    }else if(r){
      bpSelected={type:"bag",uid:inst.uid};
      bpNotice="已卸下「"+EQUIPMENT_BY_ID[inst.id].name+"」，返入背包";
      applyEquipment();renderLoadout();SFX.heal();
    }
  });
}

export function bindLobbyUI(){
  $("interactPrompt").addEventListener("click",function(){tryInteract()});
  $("tInteract").addEventListener("click",function(){tryInteract()});
  $("questGoBtn").addEventListener("click",function(){
    if(selectedQuestId)acceptQuest(selectedQuestId);
  });
  $("questCancelAcceptedBtn").addEventListener("click",function(){
    cancelAcceptedQuest();renderQuestList();
  });
  $("questBackBtn").addEventListener("click",renderQuestList);
  $("questCancelBtn").addEventListener("click",closePanels);
  bindShopUI();
  bindForgeUI();
  $("loadoutCloseBtn").addEventListener("click",closePanels);
  Array.prototype.forEach.call(document.querySelectorAll("[data-lopage]"),function(b){
    b.addEventListener("click",function(){
      loPage=b.getAttribute("data-lopage");bpNotice="";setupPick=null;
      renderLoadout();SFX.ja();
    });
  });
  $("bpSortBtn").addEventListener("click",function(){
    sortBackpack();bpNotice="背包已整理";renderLoadout();SFX.ja();
  });
  $("resetSaveBtn").addEventListener("click",function(){
    if(!resetArmed){
      resetArmed=true;
      $("resetSaveBtn").textContent="⚠ 再㩒一次確認重置（裝備同解鎖全部清除）";
      return;
    }
    resetSave();bpSelected=null;setupPick=null;bpNotice="";
    if(G.acceptedQuestId&&!questUnlocked(QUEST_BY_ID[G.acceptedQuestId],SAVE.questClears))
      setAcceptedQuest(null);
    applyEquipment();renderLoadout();SFX.boom(false);
    spawnDmgNum(P.x,P.y+3,P.z,"存檔已重置","hurt",20);
  });
}

/* ---------- drop pickups (visual) ----------
   掉落物喺敵人死亡位置升起旋轉，0.9 秒後飛向玩家收集。
   庫存喺擊殺嗰刻已入帳（rollDrop），呢度純視覺 + 提示文字。 */
export var pickups=[];
export function spawnDropFx(x,y,z,drop){
  var grp=new THREE.Group();grp.position.set(x,1.2,z);
  var gem=new THREE.Mesh(new THREE.OctahedronGeometry(.55),
    new THREE.MeshBasicMaterial({color:drop.color}));
  grp.add(gem);
  var ring=new THREE.Mesh(new THREE.RingGeometry(.7,.95,28),
    glowMat(drop.color,.85));
  ring.rotation.x=-Math.PI/2;ring.position.y=-1.05;grp.add(ring);
  scene.add(grp);
  pickups.push({grp:grp,gem:gem,x:x,z:z,t:0,drop:drop});
  spawnParticles(x,1.4,z,26,drop.color,4.5,.7,1.2,-2,3);
}
export function updatePickups(dt){
  for(var i=pickups.length-1;i>=0;i--){
    var p=pickups[i];p.t+=dt;
    p.gem.rotation.y+=dt*4;p.gem.position.y=Math.sin(p.t*5)*.18;
    if(p.t>.9){
      var tx=P.x,ty=P.y+1.6,tz=P.z;
      var k=clamp((p.t-.9)*3.2,0,1);
      p.grp.position.x+=(tx-p.grp.position.x)*Math.min(1,dt*7);
      p.grp.position.y+=(ty-p.grp.position.y)*Math.min(1,dt*7);
      p.grp.position.z+=(tz-p.grp.position.z)*Math.min(1,dt*7);
      if(k>=1||Math.hypot(tx-p.grp.position.x,tz-p.grp.position.z)<.7){
        spawnDmgNum(P.x,P.y+3.2,P.z,p.drop.icon+" "+p.drop.name+
          (p.drop.isNew?" GET!":""),"ice",21);
        SFX.heal();
        scene.remove(p.grp);pickups.splice(i,1);
      }
    }
  }
}
export function clearPickups(){
  pickups.forEach(function(p){scene.remove(p.grp)});pickups=[];
}
