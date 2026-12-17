// @ts-nocheck
/* ================= LOBBY / LOADOUT UI / DROP PICKUPS =================
   細大廳：任務櫃台 + 換裝終端，行近出互動提示（E 鍵 / 點提示掣 /
   手機互動掣）。方向約定同戰鬥一致：角色 forward = (sin ry, cos ry)，
   櫃台喺北面 (-z)，玩家出生面向 -z（ry=π），鏡頭喺 +z 後方。 */
import * as THREE from 'three';
import { SFX } from './audio';
import { spawnDmgNum, spawnParticles } from './fx';
import { buildHunter } from './characters';
import { BACKPACK_CAPACITY, EQUIPMENT_BY_ID, EQUIPMENT_CATALOG, SLOT_NAMES, SLOT_ORDER, equipmentInSlot } from './equipment';
import { SKILL_BY_ID, SKILL_CATALOG, WEAPON_TYPES } from './skills';
import { QUESTS, QUEST_BY_ID, questLockText, questUnlocked } from './quests';
import { SAVE, SUBPALETTE_KEYS, backpackFull, backpackOver, backpackUsed,
  consumableCount, derivedStats, equipInstance, equippedInstance,
  equippedItem, findInstance, itemOwnedCount, paletteWeaponItem, resetSave,
  saveAvailable, setActivePalette, setPaletteSkill, setPaletteWeapon,
  setSubpalette, skillUnlocked, sortBackpack, unequipSlot } from './save';
import { OUTLINE_MAT, box, cyl, glowMat, gradientMap, part, scene, sph } from './scene';
import { G, P, applyEquipment, startQuest } from './state';
import { $, clamp } from './util';

export var LOBBY_BOUNDS={x:13,zMin:-12,zMax:10};
export var STATIONS=[
  {id:"quest",x:0,z:-6.6,label:"任務櫃台",action:"接任務"},
  {id:"loadout",x:-9,z:-6.6,label:"換裝終端",action:"換裝"}
];
export var lobbyGroup=new THREE.Group();scene.add(lobbyGroup);
/* 鏡頭遮擋淡出用：室內物件（櫃台/終端/資訊箱/側柱）擋住視線時變半透明，
   唔郁鏡頭。boxes 係世界座標 AABB [x0,y0,z0,x1,y1,z1]，cyl 係 {x,z,r,h}。
   背牆板唔喺度——嗰啲係邊界，鏡頭照舊拉近。 */
export var lobbyFadeables=[];
function signTexture(lines,bg,fg){
  var c=document.createElement("canvas");c.width=512;c.height=160;
  var g=c.getContext("2d");
  g.fillStyle=bg;g.fillRect(0,0,512,160);
  g.strokeStyle="#0a0a12";g.lineWidth=10;g.strokeRect(5,5,502,150);
  g.fillStyle=fg;g.textAlign="center";
  g.font="900 62px 'Noto Sans TC',sans-serif";g.fillText(lines[0],256,72);
  g.font="900 40px sans-serif";g.fillStyle="#ffd83d";g.fillText(lines[1],256,128);
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
}
(function buildLobby(){
  /* platform floor over arena floor */
  var floor=new THREE.Mesh(new THREE.BoxGeometry(28,.18,24),
    new THREE.MeshToonMaterial({color:0x2e5f9e}));
  floor.position.set(0,.09,-1);floor.receiveShadow=true;lobbyGroup.add(floor);
  var trim=new THREE.Mesh(new THREE.BoxGeometry(28.4,.1,24.4),
    new THREE.MeshBasicMaterial({color:0xffd83d}));
  trim.position.set(0,.02,-1);lobbyGroup.add(trim);
  /* teleport pad where the hunter arrives */
  var pad=new THREE.Mesh(new THREE.CylinderGeometry(2.1,2.3,.22,28),
    new THREE.MeshToonMaterial({color:0x123a7d}));
  pad.position.set(0,.2,4);pad.receiveShadow=true;lobbyGroup.add(pad);
  var padRing=new THREE.Mesh(new THREE.RingGeometry(1.55,1.95,36),
    glowMat(0x19c8ff,.85));
  padRing.rotation.x=-Math.PI/2;padRing.position.set(0,.33,4);lobbyGroup.add(padRing);
  /* back wall panels behind stations */
  [-9,0,9].forEach(function(x){
    part(lobbyGroup,box(7.6,6.4,.6),0x27436e,x,3.2,-11.6,{receive:true});
    part(lobbyGroup,box(7.6,.4,.8),0xffb800,x,6.6,-11.6);
  });
  function station(x,sign,accent){
    var g=new THREE.Group();g.position.set(x,0,-9.4);lobbyGroup.add(g);
    /* counter desk facing +z (toward player) */
    part(g,box(4.6,1.25,1.5),0x3d639b,0,.72,0,{receive:true});
    part(g,box(4.9,.22,1.8),0x0e2c52,0,1.45,0);
    part(g,box(4.9,.18,.2),accent,0,1.05,.82,{mat:glowMat(accent,.95),outline:false,shadow:false});
    /* holo screen */
    var scr=part(g,box(3.4,1.7,.12),0x8fe8ff,0,2.75,-.45,
      {mat:glowMat(0x5fc9ff,.45),outline:false,shadow:false});
    scr.rotation.x=-.18;
    /* sign board */
    var board=new THREE.Mesh(new THREE.PlaneGeometry(5.6,1.75),
      new THREE.MeshBasicMaterial({map:signTexture(sign,"#0d2352","#ffffff")}));
    board.position.set(0,5.1,.4);g.add(board);
    /* floor marker ring at interact point (station front, +z side) */
    var ring=new THREE.Mesh(new THREE.RingGeometry(1.15,1.45,32),
      glowMat(accent,.8));
    ring.rotation.x=-Math.PI/2;ring.position.set(0,.22,2.8);g.add(ring);
    lobbyFadeables.push({grp:g,kind:"station",boxes:[
      [x-2.45,0,-10.3,x+2.45,1.56,-8.5],
      [x-1.7,1.8,-10.05,x+1.7,3.7,-9.65],
      [x-2.8,4.1,-9.15,x+2.8,6.0,-8.85]]});
    return g;
  }
  station(0,["任務櫃台","QUEST COUNTER"],0xffd83d);
  station(-9,["換裝終端","LOADOUT"],0x51ff8a);
  /* info board on the right: save / controls reminder */
  var infoGrp=new THREE.Group();lobbyGroup.add(infoGrp);
  var info=new THREE.Mesh(new THREE.PlaneGeometry(5.6,1.75),
    new THREE.MeshBasicMaterial({map:signTexture(["獵人總部","HUNTER HQ"],"#0d2352","#ffffff")}));
  info.position.set(9,5.1,-11.2);infoGrp.add(info);
  part(infoGrp,box(3.2,2.2,1.2),0x2e9e6b,9,1.1,-10.2,{receive:true});
  part(infoGrp,sph(.55,14,10),0xffd83d,9,2.75,-10.2,{mat:glowMat(0xffd83d,.9),outline:false,shadow:false});
  lobbyFadeables.push({grp:infoGrp,kind:"info",boxes:[
    [7.4,0,-10.8,10.6,2.2,-9.6],[6.2,4.1,-11.35,11.8,6.0,-11.05]]});
  /* side pillars + lamps */
  [-13.4,13.4].forEach(function(x){
    var pg=new THREE.Group();lobbyGroup.add(pg);
    part(pg,cyl(.7,.85,8,10),0x3d639b,x,4,-1);
    part(pg,cyl(.8,.8,.4,10),0x19c8ff,x,7.4,-1,{mat:glowMat(0x19c8ff,.9),outline:false,shadow:false});
    lobbyFadeables.push({grp:pg,kind:"lobbyPillar",cyl:{x:x,z:-1,r:.85,h:8}});
  });
  lobbyGroup.visible=false;
})();
export function setLobbyVisible(v){lobbyGroup.visible=v}

/* ---------- interact prompt ---------- */
export var nearStation=null;
export function updateInteract(){
  nearStation=null;
  if(G.mode!=="lobby"){$("interactPrompt").classList.add("hidden");
    $("tInteract").classList.add("hidden");return}
  var best=3.4;
  STATIONS.forEach(function(s){
    var d=Math.hypot(P.x-s.x,P.z-s.z);
    if(d<best){best=d;nearStation=s}
  });
  var el=$("interactPrompt");
  if(nearStation){
    el.innerHTML="<b>[E]</b> "+nearStation.action+" ・ "+nearStation.label;
    el.classList.remove("hidden");
    $("tInteract").textContent=nearStation.action;
    $("tInteract").classList.remove("hidden");
  }else{
    el.classList.add("hidden");$("tInteract").classList.add("hidden");
  }
}
export function tryInteract(){
  if(G.mode!=="lobby"||!nearStation)return false;
  if(nearStation.id==="quest")openQuestPanel();
  else openLoadout();
  return true;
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
  G.uiOpen=null;
}
function statsLine(){
  var st=derivedStats();
  return "HP "+st.maxHp+" ・ WE "+st.maxWe+" ・ 攻擊 ×"+st.atkMult.toFixed(2)+
    " ・ 防禦 "+st.def+" ・ 移速 ×"+st.speedMult.toFixed(2);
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
  $("questList").innerHTML=QUESTS.map(function(q){
    var unlocked=questUnlocked(q,SAVE.questClears);
    var clears=SAVE.questClears[q.id]||0;
    return "<button class='q-row"+(unlocked?"":" locked")+"' data-quest='"+q.id+"'"+
      (unlocked?"":" disabled")+">"+
      "<span class='q-main'><b>"+(unlocked?"":"🔒 ")+q.name+"</b>"+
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
function effectRows(it){
  if(it.kind==="weapon")
    return [["武器種類",WEAPON_TYPES[it.weaponType].name],
      ["普通攻擊",it.weaponType==="buster"
        ?it.attack.join(" / ")+"（普通/蓄力1/蓄力2）"
        :it.attack.join(" / ")+"（三段）"],
      ["可配技能",SKILL_CATALOG.filter(function(sk){
        return sk.weaponType===it.weaponType}).map(function(sk){
        return sk.name+(skillUnlocked(sk.id)?"":"（未解鎖）")}).join("、")]];
  if(it.kind==="consumable")
    return [["效果","使用回復 HP "+(it.heal||0)],
      ["使用方法","安排入 subpalette 快捷格，任務中㩒 6-0"],
      ["每格重疊上限",it.stackLimit||99]];
  var rows=[];
  for(var k in STAT_LABELS)if(it.stats&&it.stats[k])
    rows.push([STAT_LABELS[k],(it.stats[k]>0?"+":"")+it.stats[k]]);
  return rows;
}
/* 同部位已裝備嗰件做數值比較：升綠跌紅（Dash 冷卻越低越好） */
function compareRows(it){
  if(it.kind!=="armor")return "";
  var eq=equippedItem(it.slot);
  if(!eq||eq.id===it.id)return "";
  var rows="";
  {
    for(var k in STAT_LABELS){
      var a=(it.stats&&it.stats[k])||0,b=(eq.stats&&eq.stats[k])||0;
      if(!a&&!b)continue;
      var diff=a-b,good=k==="dashCdPct"?diff<0:diff>0,bad=k==="dashCdPct"?diff>0:diff<0;
      rows+="<div class='bp-cmp-row'><span>"+STAT_LABELS[k]+"</span><b class='"+
        (good?"up":bad?"down":"")+"'>"+(b>0?"+":"")+b+" → "+(a>0?"+":"")+a+
        (diff?"（"+(diff>0?"+":"")+diff+"）":"")+"</b></div>";
    }
  }
  return "<div class='bp-cmp'><div class='bp-cmp-title'>同已裝備「"+eq.name+"」比較</div>"+rows+"</div>";
}
/* ---------- 角色 3D 預覽 ----------
   用現有 buildHunter 程序模型，獨立 renderer/canvas 渲染一幀
   （開背包 / 換裝先 render，唔佔主 loop）。已裝備部件用該裝備
   嘅 color 加一層外觀件反映出嚟：頭盔殼、胸甲板、肩甲、足甲，
   武器就喺 Buster 炮口加對應顏色光球。 */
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
  cam.position.set(0,2.1,8.6);cam.lookAt(0,1.75,0);
  preview={renderer:renderer,scene:scene2,cam:cam,gear:gear,hunter:hunter};
  return preview;
}
function renderPreview(){
  var pv;
  try{pv=ensurePreview()}catch(e){return}
  while(pv.gear.children.length){
    var m=pv.gear.children.pop();
    if(m.geometry)m.geometry.dispose();
    pv.gear.remove(m);
  }
  function gearPart(geo,color,x,y,z,o){
    o=o||{};
    var mesh=new THREE.Mesh(geo,new THREE.MeshToonMaterial({
      color:color,gradientMap:gradientMap}));
    mesh.position.set(x,y,z);
    if(o.sx||o.sy||o.sz)mesh.scale.set(o.sx||1,o.sy||1,o.sz||1);
    if(o.rx)mesh.rotation.x=o.rx;if(o.rz)mesh.rotation.z=o.rz;
    var ol=new THREE.Mesh(geo,OUTLINE_MAT);ol.scale.setScalar(1.06);
    mesh.add(ol);
    /* 跟返角色轉向 */
    var holder=new THREE.Group();holder.rotation.y=pv.hunter.grp.rotation.y;
    holder.add(mesh);pv.gear.add(holder);
    return mesh;
  }
  var head=equippedItem("head"),body=equippedItem("body"),
      arm=equippedItem("arm"),foot=equippedItem("foot");
  if(head)gearPart(sph(.52,20,14),head.color,0,3.22,-.04,{sy:.95});
  if(body)gearPart(box(1.18,.86,.74),body.color,0,2.2,0);
  if(arm){gearPart(sph(.42,16,12),arm.color,-.68,2.44,0);
          gearPart(sph(.42,16,12),arm.color,.68,2.44,0)}
  if(foot){gearPart(box(.5,.36,.88),foot.color,-.27,.18,.14);
           gearPart(box(.5,.36,.88),foot.color,.27,.18,.14)}
  /* palette 武器外觀：手炮炮口光球（右）/ 光劍劍刃（左），
     顏色跟預裝武器；目前用緊嗰組光球大啲 */
  SAVE.palettes.forEach(function(pal,i){
    var w=paletteWeaponItem(i);
    if(!w)return;
    var active=i===SAVE.activePalette;
    if(w.weaponType==="buster"){
      var orb=new THREE.Mesh(sph(active?.24:.16,14,10),glowMat(w.color,.95));
      orb.position.set(.98,2.95,.35);
      var holder=new THREE.Group();holder.rotation.y=pv.hunter.grp.rotation.y;
      holder.add(orb);pv.gear.add(holder);
    }else{
      gearPart(box(.09,1.5,.09),w.color,-.95,2.2,.3,{rz:.5});
    }
  });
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
    "' data-palslot='"+idx+"' title='"+w.name+"'>"+
    itemIconSvg(w)+
    "<span class='bp-eqslot-name'>"+w.name+"</span>"+
    "<span class='bp-eqslot-tag'>"+tag+"</span></button>";
}
function charSlotHtml(slot){
  var it=equippedItem(slot);
  var sel=bpSelected&&bpSelected.type==="equip"&&bpSelected.slot===slot;
  if(!it){
    var ghost=equipmentInSlot(slot)[0];
    return "<button class='bp-eqslot empty"+(sel?" sel":"")+
      "' data-eqslot='"+slot+"' title='"+SLOT_NAMES[slot]+"（未裝備）'>"+
      (ghost?itemIconSvg(ghost,"bp-ic eqghost"):"")+
      "<span class='bp-eqslot-name'>"+SLOT_NAMES[slot]+"</span></button>";
  }
  return "<button class='bp-eqslot filled"+(sel?" sel":"")+
    "' data-eqslot='"+slot+"' title='"+it.name+"'>"+
    itemIconSvg(it)+
    "<span class='bp-eqslot-name'>"+it.name+"</span>"+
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
      "' data-bpuid='"+inst.uid+"' title='"+it.name+"'>"+
      itemIconSvg(it)+
      "<span class='bp-cell-name'>"+it.name+"</span>"+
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
      "<span class='pal-set-name'>"+(w?w.name:"未預裝")+"</span>"+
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
        itemIconSvg(it,"bp-ic small")+"<span><b>"+it.name+"</b><small>"+
        WEAPON_TYPES[it.weaponType].name+" ・ 普攻 "+it.attack.join("/")+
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
  var eff=effectRows(it).map(function(r){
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
    (ctx.where==="bag"?compareRows(it):"")+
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
    if(selectedQuestId&&startQuest(selectedQuestId))closePanels();
  });
  $("questBackBtn").addEventListener("click",renderQuestList);
  $("questCancelBtn").addEventListener("click",closePanels);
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
    resetSave();bpSelected=null;setupPick=null;bpNotice="";applyEquipment();renderLoadout();SFX.boom(false);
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
