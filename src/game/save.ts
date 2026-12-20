// @ts-nocheck
/* ================= SAVE / BACKPACK / PALETTE / DROPS =================
   localStorage 存檔（v6，武器 palette + 信用點 + 強化等級）：
   - items：背包實例陣列，每個實例佔一格。武器 / 裝甲逐件一個
     實例（重複件各自佔格）；補品同款重疊帶 qty，上限 stackLimit。
   - equipped：{head/body/arm/foot: 實例|null} 已裝備裝甲，
     唔佔背包格；卸下返背包。
   - palettes：3 組武器 palette，每組 {weapon: 實例|null,
     skills: [技能id|null x3]}。預裝武器唔佔背包格；技能只可以
     配相容武器種類（skills.ts weaponType），唔相容 / 未解鎖
     會喺 sanitize 同 setPaletteSkill 擋走。
   - activePalette：而家用緊邊組（0-2）。
   - subpalette：5 格道具快捷鍵（鍵 6/7/8/9/0），每格係補品 id
     或者 null，用戶喺背包自行安排；預設第一格修復膠囊。
   - skillsUnlocked：{技能id: bool}，冰結散射 Boss 掉落解鎖，
     其餘 starter 開局解鎖。
   - questClears / clears / quests：任務完成次數。
   - credits：信用點（補品商店貨幣）。新存檔 / 舊存檔遷移
     一律俾起始金額 STARTING_CREDITS；任務結算按擊殺 / Boss /
     評級發放（awardQuestCredits），買賣經 buy/sellConsumable。
   背包容量 BACKPACK_CAPACITY：掉落入庫永遠成功，超格照入庫
   （UI 警示），唔會唔見物品；卸下裝甲 / 武器如果背包已滿就
   唔俾卸（UI 講明）。
   舊存檔自動 migrate 做 v6（v5 冇 plus 補 0；v4 再補起始信用點）：
   - v3（實例制，冰/電係特殊武器裝備）、v2 / v1（數量制）：
     冰/電轉技能解鎖狀態，俾返基本手炮 + 基本光劍預裝入
     palette 1 / 2（技能預配好），裝甲、膠囊、完成次數保留，
     subpalette 預設膠囊入第一格。
   嵌入式預覽可能封 localStorage：try/catch，封咗用記憶體存檔。 */
import { BACKPACK_CAPACITY, ENHANCE_MAX, EQUIPMENT_BY_ID, EQUIPMENT_CATALOG,
  SLOT_NAMES, SLOT_ORDER, clampPlus, displayName, enhanceCost,
  enhancedAttack, enhancedStats, equipmentSellPrice } from './equipment';
import { SKILL_BY_ID, SKILL_CATALOG } from './skills';

var SAVE_KEY="rm-online-save-v1"; /* key 名保留，入面格式升 v6 */
/* 信用點經濟（暫時數字，改呢度就得）：
   起始 500；冰原全清（21 小怪+Boss）收入 398–518（視評級），
   熔爐必經約 590–700、全清最高約 900。修復膠囊 60 / 能源
   膠囊 50 / 大型修復 130：一局買到幾支補給，唔會一局刷爆，
   起始金額亦夠開局先買一輪。賣出半價。 */
export var STARTING_CREDITS=500;
export var QUEST_CREDIT_REWARD={perKill:8,boss:200,
  rank:{S:150,A:100,B:60,C:30},defeatKillMult:.5};
export var PALETTE_COUNT=3, PALETTE_SKILL_SLOTS=3, SUBPALETTE_SLOTS=5;
export var SUBPALETTE_KEYS=["6","7","8","9","0"];
export var saveAvailable=true;
function makeUid(save){return "u"+(save.nextUid++)}
function newInstance(save,itemId,qty){
  var it=EQUIPMENT_BY_ID[itemId];
  var inst={uid:makeUid(save),id:itemId};
  if(it&&it.kind==="consumable")inst.qty=qty||1;
  else inst.plus=0; /* 強化等級跟實例走（工房 +1 至 +3） */
  return inst;
}
function emptyPalettes(){
  var arr=[];
  for(var i=0;i<PALETTE_COUNT;i++)
    arr.push({weapon:null,skills:[null,null,null]});
  return arr;
}
function defaultSkillsUnlocked(){
  var u={};
  SKILL_CATALOG.forEach(function(s){u[s.id]=!!s.starter});
  return u;
}
function defaultSave(){
  var d={version:6,items:[],equipped:{},palettes:emptyPalettes(),
    activePalette:0,subpalette:["capsule","energy-capsule",null,null,null],
    skillsUnlocked:defaultSkillsUnlocked(),credits:STARTING_CREDITS,
    questClears:{},clears:0,quests:0,nextUid:1};
  SLOT_ORDER.forEach(function(sl){d.equipped[sl]=null});
  /* 開局：基本手炮入 palette 1（配電技能），基本光劍入 palette 2
     （配兩個劍技），palette 3 留空俾將來新武器 */
  d.palettes[0].weapon=newInstance(d,"buster-basic");
  d.palettes[0].skills=["elec",null,null];
  d.palettes[1].weapon=newInstance(d,"saber-basic");
  d.palettes[1].skills=["spin","lunge",null];
  return d;
}
export var SAVE=defaultSave();
function copyMeta(d,s){
  if(s.questClears)for(var qid in s.questClears)
    d.questClears[qid]=Math.max(0,Math.floor(s.questClears[qid]||0));
  d.clears=Math.max(0,Math.floor(s.clears||0));
  d.quests=Math.max(0,Math.floor(s.quests||0));
}
/* 技能格合法化：未解鎖 / 唔相容武器種類 / 唔識嘅 id 一律清走 */
function cleanSkills(d,palette){
  var w=palette.weapon?EQUIPMENT_BY_ID[palette.weapon.id]:null;
  var out=[];
  for(var i=0;i<PALETTE_SKILL_SLOTS;i++){
    var sid=palette.skills&&palette.skills[i];
    var sk=sid&&SKILL_BY_ID[sid];
    out.push(sk&&w&&sk.weaponType===w.weaponType&&d.skillsUnlocked[sid]
      ?sid:null);
  }
  palette.skills=out;
}
function sanitize(s){
  if(!s||typeof s!=="object")return defaultSave();
  if(s.version===4||s.version===5||s.version===6)return sanitizeV4(s);
  return migrateLegacy(s);
}
function sanitizeV4(s){
  var d=defaultSave();d.items=[];d.nextUid=1;
  /* v4 冇 credits：補起始金額；v5 有就保留（夾返非負整數） */
  d.credits=(typeof s.credits==="number"&&isFinite(s.credits))
    ?Math.max(0,Math.floor(s.credits)):STARTING_CREDITS;
  SLOT_ORDER.forEach(function(sl){d.equipped[sl]=null});
  d.palettes=emptyPalettes();
  SKILL_CATALOG.forEach(function(sk){
    d.skillsUnlocked[sk.id]=!!sk.starter||
      !!(s.skillsUnlocked&&s.skillsUnlocked[sk.id]);
  });
  var seen={};
  function cleanInst(raw,check){
    if(!raw||typeof raw!=="object")return null;
    var it=EQUIPMENT_BY_ID[raw.id];
    if(!it||(check&&!check(it)))return null;
    var uid=typeof raw.uid==="string"&&raw.uid&&!seen[raw.uid]
      ?raw.uid:makeUid(d);
    seen[uid]=true;
    var inst={uid:uid,id:it.id};
    if(it.kind!=="consumable")inst.plus=clampPlus(raw.plus);
    if(it.kind==="consumable")
      inst.qty=Math.max(1,Math.min(it.stackLimit||99,
        Math.floor(raw.qty||1)));
    var m=/^u(\d+)$/.exec(uid);
    if(m)d.nextUid=Math.max(d.nextUid,parseInt(m[1],10)+1);
    return inst;
  }
  SLOT_ORDER.forEach(function(slot){
    d.equipped[slot]=s.equipped
      ?cleanInst(s.equipped[slot],function(it){
        return it.kind==="armor"&&it.slot===slot}):null;
  });
  if(Array.isArray(s.palettes))for(var i=0;i<PALETTE_COUNT;i++){
    var p=s.palettes[i];if(!p)continue;
    d.palettes[i].weapon=cleanInst(p.weapon,function(it){
      return it.kind==="weapon"});
    d.palettes[i].skills=Array.isArray(p.skills)?p.skills.slice():[];
  }
  if(Array.isArray(s.items))s.items.forEach(function(raw){
    var inst=cleanInst(raw,null);
    if(inst)d.items.push(inst);
  });
  /* 冇任何預裝武器就俾返基本手炮，唔好令玩家冇武器用 */
  if(!d.palettes.some(function(p){return p.weapon})){
    d.palettes[0].weapon=newInstance(d,"buster-basic");
    d.palettes[0].skills=["elec",null,null];
  }
  d.palettes.forEach(function(p){cleanSkills(d,p)});
  d.activePalette=Math.max(0,Math.min(PALETTE_COUNT-1,
    Math.floor(s.activePalette||0)));
  if(!d.palettes[d.activePalette].weapon){
    for(var j=0;j<PALETTE_COUNT;j++)
      if(d.palettes[j].weapon){d.activePalette=j;break}
  }
  d.subpalette=[];
  for(var k=0;k<SUBPALETTE_SLOTS;k++){
    var sid2=s.subpalette&&s.subpalette[k];
    var it2=sid2&&EQUIPMENT_BY_ID[sid2];
    d.subpalette.push(it2&&it2.kind==="consumable"?sid2:null);
  }
  copyMeta(d,s);
  return d;
}
/* v1 / v2 / v3 -> v4。冰/電舊特殊武器轉技能解鎖；裝甲件數、
   膠囊、完成次數保留；基本手炮 / 光劍預裝入 palette。 */
function migrateLegacy(s){
  var d=defaultSave();
  var armorOwned={},armorEquipped={},capsules=0;
  SLOT_ORDER.forEach(function(sl){armorOwned[sl]=0;armorEquipped[sl]=false});
  if(s.version===3){
    d.skillsUnlocked.ice=!!(s.unlocked&&s.unlocked.ice);
    function takeInst(raw,equippedSlot){
      if(!raw)return;
      if(raw.id==="ice"){d.skillsUnlocked.ice=true;return}
      if(raw.id==="elec")return; /* 電技能開局解鎖，唔使記 */
      var it=EQUIPMENT_BY_ID[raw.id];
      if(!it)return;
      if(it.kind==="consumable"){capsules+=raw.qty||1;return}
      if(it.kind==="armor"){
        if(equippedSlot===it.slot&&!armorEquipped[it.slot])
          armorEquipped[it.slot]=true;
        else armorOwned[it.slot]++;
      }
      /* 舊制冇手炮/光劍實例，唔會有其他武器 */
    }
    if(s.equipped)for(var sl in s.equipped)takeInst(s.equipped[sl],sl);
    if(Array.isArray(s.items))s.items.forEach(function(raw){
      takeInst(raw,null)});
  }else if(s.version===2){
    d.skillsUnlocked.ice=!!(s.unlocked&&s.unlocked.ice);
    if(s.owned)SLOT_ORDER.forEach(function(slot){
      armorOwned[slot]=Math.max(0,Math.floor(s.owned[slot]||0))});
    if(s.equipped)SLOT_ORDER.forEach(function(slot){
      if(s.equipped[slot]===slot&&armorOwned[slot]>0){
        armorEquipped[slot]=true;armorOwned[slot]--;
      }});
  }else{ /* v1：裝甲 id 同部位同名 */
    d.skillsUnlocked.ice=!!s.iceUnlocked;
    if(s.owned)SLOT_ORDER.forEach(function(slot){
      armorOwned[slot]=Math.max(0,Math.floor(s.owned[slot]||0))});
    if(s.equipped)SLOT_ORDER.forEach(function(slot){
      if(s.equipped[slot]&&armorOwned[slot]>0){
        armorEquipped[slot]=true;armorOwned[slot]--;
      }});
    if(!s.questClears&&s.clears>0)
      s.questClears={"ice-factory":Math.floor(s.clears)};
  }
  SLOT_ORDER.forEach(function(slot){
    if(armorEquipped[slot])d.equipped[slot]=newInstance(d,slot);
    for(var i=0;i<armorOwned[slot];i++)
      d.items.push(newInstance(d,slot));
  });
  var limit=EQUIPMENT_BY_ID.capsule.stackLimit||99;
  while(capsules>0){
    var q=Math.min(limit,capsules);
    d.items.push(newInstance(d,"capsule",q));
    capsules-=q;
  }
  /* 冰技能已解鎖就自動配入 palette 1 第二格，唔使玩家自己搵 */
  if(d.skillsUnlocked.ice)d.palettes[0].skills[1]="ice";
  copyMeta(d,s);
  return d;
}
export function loadSave(){
  try{
    var raw=localStorage.getItem(SAVE_KEY);
    if(raw){
      var parsed=JSON.parse(raw);
      SAVE=sanitize(parsed);
      if(parsed.version!==6)persistSave();
    }
  }catch(e){saveAvailable=false}
  return SAVE;
}
export function persistSave(){
  try{localStorage.setItem(SAVE_KEY,JSON.stringify(SAVE))}
  catch(e){saveAvailable=false}
}
export function resetSave(){
  var d=defaultSave();
  for(var k in SAVE)delete SAVE[k];
  for(var k2 in d)SAVE[k2]=d[k2];
  try{localStorage.removeItem(SAVE_KEY)}catch(e){saveAvailable=false}
  persistSave();
  return SAVE;
}
/* ---------- 背包 / 實例查詢 ---------- */
export function backpackUsed(){return SAVE.items.length}
export function backpackFull(){return SAVE.items.length>=BACKPACK_CAPACITY}
export function backpackOver(){return SAVE.items.length>BACKPACK_CAPACITY}
function countInstances(itemId,save){
  save=save||SAVE;
  var n=save.items.filter(function(x){return x.id===itemId}).length;
  SLOT_ORDER.forEach(function(sl){
    if(save.equipped[sl]&&save.equipped[sl].id===itemId)n++;
  });
  save.palettes.forEach(function(p){
    if(p.weapon&&p.weapon.id===itemId)n++;
  });
  return n;
}
export function itemOwnedCount(it){
  if(it.kind==="consumable"){
    var n=0;
    SAVE.items.forEach(function(x){if(x.id===it.id)n+=x.qty||1});
    return n;
  }
  return countInstances(it.id);
}
export function equippedInstance(slot){return SAVE.equipped[slot]||null}
export function equippedItem(slot){
  var inst=SAVE.equipped[slot];
  return inst?EQUIPMENT_BY_ID[inst.id]:null;
}
export function itemEquipped(it){
  return it.kind==="armor"&&!!SAVE.equipped[it.slot]&&
    SAVE.equipped[it.slot].id===it.id;
}
export function findInstance(uid){
  for(var i=0;i<SAVE.items.length;i++)
    if(SAVE.items[i].uid===uid)return SAVE.items[i];
  return null;
}
/* 裝備背包入面嘅裝甲：同部位舊件返背包（格數不變） */
export function equipInstance(uid){
  var idx=-1;
  for(var i=0;i<SAVE.items.length;i++)
    if(SAVE.items[i].uid===uid){idx=i;break}
  if(idx<0)return false;
  var inst=SAVE.items[idx],it=EQUIPMENT_BY_ID[inst.id];
  if(!it||it.kind!=="armor")return false;
  SAVE.items.splice(idx,1);
  var old=SAVE.equipped[it.slot];
  if(old)SAVE.items.push(old);
  SAVE.equipped[it.slot]=inst;
  persistSave();
  return true;
}
/* 卸下裝甲返背包；背包已滿唔俾卸，回傳 "full" 等 UI 講明 */
export function unequipSlot(slot){
  var inst=SAVE.equipped[slot];
  if(!inst)return false;
  if(backpackFull())return "full";
  SAVE.equipped[slot]=null;
  SAVE.items.push(inst);
  persistSave();
  return true;
}
export function sortBackpack(){
  var rank=function(it){
    if(it.kind==="weapon")return 0;
    if(it.kind==="armor")return 1+SLOT_ORDER.indexOf(it.slot);
    return 10;
  };
  SAVE.items.sort(function(a,b){
    var ia=EQUIPMENT_BY_ID[a.id],ib=EQUIPMENT_BY_ID[b.id];
    return rank(ia)-rank(ib)||ia.name.localeCompare(ib.name);
  });
  persistSave();
}
/* 使用補品：由第一格同款扣 1，扣完移除。回傳 catalog 物品 */
export function consumeItem(itemId){
  var it=EQUIPMENT_BY_ID[itemId];
  if(!it||it.kind!=="consumable")return null;
  for(var i=0;i<SAVE.items.length;i++){
    var inst=SAVE.items[i];
    if(inst.id!==itemId)continue;
    inst.qty=(inst.qty||1)-1;
    if(inst.qty<=0)SAVE.items.splice(i,1);
    persistSave();
    return it;
  }
  return null;
}
export function consumableCount(itemId){
  var it=EQUIPMENT_BY_ID[itemId];
  return it?itemOwnedCount(it):0;
}
export function derivedStats(){
  var st={maxHp:100,maxWe:100,def:0,atkMult:1,speedMult:1,dashCdMult:1};
  SLOT_ORDER.forEach(function(slot){
    var inst=SAVE.equipped[slot],it=equippedItem(slot);
    if(!it||it.kind!=="armor"||!it.stats)return;
    var s=enhancedStats(it,inst?inst.plus:0);
    if(s.maxHp)st.maxHp+=s.maxHp;
    if(s.maxWe)st.maxWe+=s.maxWe;
    if(s.def)st.def+=s.def;
    if(s.atkPct)st.atkMult+=s.atkPct/100;
    if(s.speedPct)st.speedMult+=s.speedPct/100;
    if(s.dashCdPct)st.dashCdMult+=s.dashCdPct/100;
  });
  return st;
}
/* ---------- 武器 palette / 技能 / subpalette ---------- */
export function skillUnlocked(skillId){return !!SAVE.skillsUnlocked[skillId]}
export function currentPalette(){return SAVE.palettes[SAVE.activePalette]}
export function paletteWeaponItem(idx){
  var p=SAVE.palettes[idx==null?SAVE.activePalette:idx];
  return p&&p.weapon?EQUIPMENT_BY_ID[p.weapon.id]:null;
}
export function currentWeaponItem(){return paletteWeaponItem(null)}
/* 當前武器強化後攻擊三段（普攻傷害用，唔好直接讀 catalog attack） */
export function currentWeaponAttack(){
  var pal=currentPalette(),it=paletteWeaponItem(null);
  if(!it)return null;
  return enhancedAttack(it,pal.weapon?pal.weapon.plus:0);
}
export function paletteWeaponPlus(idx){
  var p=SAVE.palettes[idx==null?SAVE.activePalette:idx];
  return p&&p.weapon?clampPlus(p.weapon.plus):0;
}
/* 切換去下一組有武器嘅 palette（dir 1 / -1），回傳新 index */
export function switchPalette(dir){
  for(var step=1;step<=PALETTE_COUNT;step++){
    var idx=(SAVE.activePalette+dir*step%PALETTE_COUNT+PALETTE_COUNT)%PALETTE_COUNT;
    if(SAVE.palettes[idx].weapon){
      SAVE.activePalette=idx;persistSave();return idx;
    }
  }
  return SAVE.activePalette;
}
export function setActivePalette(idx){
  if(idx<0||idx>=PALETTE_COUNT||!SAVE.palettes[idx].weapon)return false;
  SAVE.activePalette=idx;persistSave();return true;
}
/* 將背包武器預裝入 palette；嗰組舊武器返背包（格數不變）。
   換武器種類之後唔相容嘅技能格自動清走。 */
export function setPaletteWeapon(paletteIdx,uid){
  var p=SAVE.palettes[paletteIdx];
  if(!p)return false;
  if(uid===null){ /* 卸下預裝武器返背包 */
    if(!p.weapon)return false;
    if(backpackFull())return "full";
    /* 唔俾卸走最後一件預裝武器，唔好冇武器出擊 */
    var armed=SAVE.palettes.filter(function(x){return x.weapon}).length;
    if(armed<=1)return "last";
    SAVE.items.push(p.weapon);p.weapon=null;p.skills=[null,null,null];
    if(SAVE.activePalette===paletteIdx)switchPalette(1);
    persistSave();return true;
  }
  var idx=-1;
  for(var i=0;i<SAVE.items.length;i++)
    if(SAVE.items[i].uid===uid){idx=i;break}
  if(idx<0)return false;
  var inst=SAVE.items[idx],it=EQUIPMENT_BY_ID[inst.id];
  if(!it||it.kind!=="weapon")return false;
  SAVE.items.splice(idx,1);
  if(p.weapon)SAVE.items.push(p.weapon);
  p.weapon=inst;
  cleanSkills(SAVE,p);
  persistSave();
  return true;
}
/* 配技能入格：只可以配已解鎖 + 相容武器種類；skillId null = 清空格 */
export function setPaletteSkill(paletteIdx,slotIdx,skillId){
  var p=SAVE.palettes[paletteIdx];
  if(!p||slotIdx<0||slotIdx>=PALETTE_SKILL_SLOTS)return false;
  if(skillId===null){p.skills[slotIdx]=null;persistSave();return true}
  var sk=SKILL_BY_ID[skillId],w=paletteWeaponItem(paletteIdx);
  if(!sk||!w)return false;
  if(!skillUnlocked(skillId))return "locked";
  if(sk.weaponType!==w.weaponType)return "incompatible";
  p.skills[slotIdx]=skillId;
  persistSave();
  return true;
}
export function setSubpalette(slotIdx,itemId){
  if(slotIdx<0||slotIdx>=SUBPALETTE_SLOTS)return false;
  if(itemId!==null){
    var it=EQUIPMENT_BY_ID[itemId];
    if(!it||it.kind!=="consumable")return false;
  }
  SAVE.subpalette[slotIdx]=itemId;
  persistSave();
  return true;
}
/* 解鎖技能（Boss 掉落）：自動配入第一組相容 palette 嘅空格 */
export function grantSkill(skillId,source){
  var sk=SKILL_BY_ID[skillId];
  if(!sk)return null;
  var isNew=!SAVE.skillsUnlocked[skillId];
  SAVE.skillsUnlocked[skillId]=true;
  var assigned=-1;
  if(isNew){
    for(var i=0;i<PALETTE_COUNT&&assigned<0;i++){
      var w=paletteWeaponItem(i);
      if(!w||w.weaponType!==sk.weaponType)continue;
      for(var j=0;j<PALETTE_SKILL_SLOTS;j++)
        if(!SAVE.palettes[i].skills[j]){
          SAVE.palettes[i].skills[j]=skillId;assigned=i;break;
        }
    }
  }
  persistSave();
  return {kind:"skill",id:sk.id,name:sk.name,icon:sk.icon,color:sk.color,
    isNew:isNew,source:source,overflow:false,
    desc:"技能已解鎖"+(assigned>=0
      ?"，自動配入 Palette "+(assigned+1)+" 技能格（大廳可改）"
      :"（大廳 palette 設定配入技能格）")};
}
/* ---------- 掉落 ----------
   Boss 必掉 bossGuaranteed：填技能 id 就係技能解鎖（未解鎖先掉，
   解鎖後改抽 bossPool）；填物品 id 就掉物品，加
   bossGuaranteedFirstClearOnly 就只有首次完成必掉（完成次數喺
   結算先加，所以掉落嗰陣 questClears 仲係舊數），之後重打
   改抽 bossPool。小怪按 rates 由
   enemyPool 抽裝備 / 武器，另外按 consumableRates 獨立判定補品。
   入庫永遠成功，背包滿照入（超格），drop.overflow 標示。 */
export function rollDrop(enemyType,quest){
  if(!quest||!quest.drops)return null;
  var drops=quest.drops;
  if(enemyType==="boss"){
    var g=drops.bossGuaranteed;
    if(g&&SKILL_BY_ID[g]){
      if(!skillUnlocked(g))return grantSkill(g,"Boss 掉落");
      return grantFromPool(drops.bossPool,"Boss 掉落");
    }
    if(g&&EQUIPMENT_BY_ID[g]){
      if(drops.bossGuaranteedFirstClearOnly&&(SAVE.questClears[quest.id]||0)>0)
        return grantFromPool(drops.bossPool,"Boss 掉落");
      return grantItem(g,"Boss 首次討伐必掉");
    }
    return grantFromPool(drops.bossPool,"Boss 掉落");
  }
  var rate=drops.rates[enemyType];
  if(rate===undefined)rate=drops.rates.default||0;
  if(Math.random()>=rate)return null;
  return grantFromPool(drops.enemyPool,
    enemyType==="heavy"?"重炮台掉落":"敵機掉落");
}
export function rollConsumableDrop(enemyType,quest){
  if(!quest||!quest.drops||!quest.drops.consumablePool)return null;
  if(enemyType==="boss")return null;
  var rates=quest.drops.consumableRates||{};
  var rate=rates[enemyType];
  if(rate===undefined)rate=rates.default||0;
  if(Math.random()>=rate)return null;
  return grantFromPool(quest.drops.consumablePool,
    enemyType==="heavy"?"重炮台掉落":"敵機掉落");
}
function grantFromPool(pool,source){
  if(!pool||!pool.length)return null;
  return grantItem(pool[Math.floor(Math.random()*pool.length)],source);
}
export function grantItem(itemId,source){
  if(SKILL_BY_ID[itemId])return grantSkill(itemId,source);
  var it=EQUIPMENT_BY_ID[itemId];
  if(!it)return null;
  var isNew=itemOwnedCount(it)===0;
  var overflow=false,desc="";
  if(it.kind==="consumable"){
    var limit=it.stackLimit||99,stack=null;
    for(var i=0;i<SAVE.items.length;i++){
      var x=SAVE.items[i];
      if(x.id===it.id&&(x.qty||1)<limit){stack=x;break}
    }
    if(stack)stack.qty=(stack.qty||1)+1;
    else{
      overflow=backpackFull();
      SAVE.items.push(newInstance(SAVE,it.id,1));
    }
    desc=it.desc+"（背包 x"+itemOwnedCount(it)+"）";
  }else{
    overflow=backpackFull();
    SAVE.items.push(newInstance(SAVE,it.id));
    desc=(it.kind==="weapon"
      ?"武器入背包（大廳 palette 設定預裝）"
      :SLOT_NAMES[it.slot]+"部件")+" ・ "+it.desc+
      (isNew?"":"（已有 x"+itemOwnedCount(it)+"）");
  }
  if(overflow)desc+=" ⚠ 背包已滿（"+backpackUsed()+"/"+BACKPACK_CAPACITY+
    " 格），物品照入庫，返大廳整理";
  persistSave();
  return {kind:it.kind,id:it.id,name:it.name,icon:it.icon,desc:desc,
    color:it.color,isNew:isNew,source:source,overflow:overflow};
}
/* ---------- 信用點 / 補品商店 ----------
   買：先驗證（商品 / 數量 / 錢 / 背包格）先扣錢入庫，任何一項
   唔過都唔扣錢唔入貨，回傳 reason 俾 UI 講明。背包格計法：
   同款現有 stack 嘅剩餘位先用，唔夠先開新格；新格數超過
   剩餘容量就拒絕（同掉落唔同，商店唔俾超格買）。
   賣：半價（buyPrice/2 向下取整），數量唔可以多過持有。 */
export function sellPriceOf(it){return equipmentSellPrice(it)}
export function shopCatalog(){
  return EQUIPMENT_CATALOG.filter(function(it){
    return it.kind==="consumable"&&it.buyPrice>0});
}
function cleanQty(qty){
  qty=Math.floor(qty||0);
  return qty>0?qty:0;
}
export function buyConsumable(itemId,qty){
  var it=EQUIPMENT_BY_ID[itemId];
  qty=cleanQty(qty);
  if(!it||it.kind!=="consumable"||!it.buyPrice)
    return {ok:false,reason:"not-sold"};
  if(!qty)return {ok:false,reason:"bad-qty"};
  var cost=it.buyPrice*qty;
  if(SAVE.credits<cost)
    return {ok:false,reason:"no-credits",cost:cost,credits:SAVE.credits};
  var limit=it.stackLimit||99,room=0;
  SAVE.items.forEach(function(x){
    if(x.id===it.id)room+=Math.max(0,limit-(x.qty||1))});
  var newSlots=Math.ceil(Math.max(0,qty-room)/limit);
  if(backpackUsed()+newSlots>BACKPACK_CAPACITY)
    return {ok:false,reason:"backpack-full",cost:cost,
      used:backpackUsed(),capacity:BACKPACK_CAPACITY};
  SAVE.credits-=cost;
  var left=qty;
  for(var i=0;i<SAVE.items.length&&left>0;i++){
    var x=SAVE.items[i];
    if(x.id!==it.id)continue;
    var add=Math.min(limit-(x.qty||1),left);
    if(add>0){x.qty=(x.qty||1)+add;left-=add}
  }
  while(left>0){
    var q=Math.min(limit,left);
    SAVE.items.push(newInstance(SAVE,it.id,q));left-=q;
  }
  persistSave();
  return {ok:true,itemId:it.id,qty:qty,cost:cost,
    credits:SAVE.credits,owned:consumableCount(it.id)};
}
export function sellConsumable(itemId,qty){
  var it=EQUIPMENT_BY_ID[itemId];
  qty=cleanQty(qty);
  if(!it||it.kind!=="consumable"||!it.buyPrice)
    return {ok:false,reason:"not-sold"};
  if(!qty)return {ok:false,reason:"bad-qty"};
  var owned=consumableCount(it.id);
  if(qty>owned)return {ok:false,reason:"not-enough",owned:owned};
  var gain=sellPriceOf(it)*qty,left=qty;
  /* 由細 stack 先扣，盡量清空格位 */
  var stacks=SAVE.items.filter(function(x){return x.id===it.id})
    .sort(function(a,b){return (a.qty||1)-(b.qty||1)});
  stacks.forEach(function(x){
    if(left<=0)return;
    var take=Math.min(x.qty||1,left);
    x.qty=(x.qty||1)-take;left-=take;
  });
  SAVE.items=SAVE.items.filter(function(x){
    return !(x.id===it.id&&(x.qty||1)<=0)});
  SAVE.credits+=gain;
  persistSave();
  return {ok:true,itemId:it.id,qty:qty,gain:gain,
    credits:SAVE.credits,owned:consumableCount(it.id)};
}
/* 賣背包入面一件裝備（武器 / 裝甲逐件賣，唔堆疊）：賣價由
   equipment.ts 部位基礎價 × 階級倍率定。已裝備裝甲 / 已預裝
   palette 武器唔喺背包，傳佢哋 uid 會回 reason:"equipped"
   擋走；最後一件武器唔俾賣，唔好賣到冇武器出擊。成功先
   移除實例（背包空一格）+ 加信用點 + 存檔。 */
export function sellEquipment(uid){
  var idx=-1;
  for(var i=0;i<SAVE.items.length;i++)
    if(SAVE.items[i].uid===uid){idx=i;break}
  if(idx<0){
    var inUse=SLOT_ORDER.some(function(sl){
      return SAVE.equipped[sl]&&SAVE.equipped[sl].uid===uid})||
      SAVE.palettes.some(function(pal){
        return pal.weapon&&pal.weapon.uid===uid});
    return {ok:false,reason:inUse?"equipped":"not-found"};
  }
  var inst=SAVE.items[idx],it=EQUIPMENT_BY_ID[inst.id];
  if(!it||it.kind==="consumable")
    return {ok:false,reason:"not-equipment"};
  if(it.kind==="weapon"){
    var weapons=SAVE.items.filter(function(x){
      var xi=EQUIPMENT_BY_ID[x.id];
      return xi&&xi.kind==="weapon"}).length+
      SAVE.palettes.filter(function(pal){return pal.weapon}).length;
    if(weapons<=1)return {ok:false,reason:"last-weapon"};
  }
  var gain=equipmentSellPrice(it,inst.plus);
  SAVE.items.splice(idx,1);
  SAVE.credits+=gain;
  persistSave();
  return {ok:true,uid:uid,itemId:it.id,name:displayName(it,inst.plus),gain:gain,
    credits:SAVE.credits,used:backpackUsed()};
}
/* 商店賣出清單用：背包裝備（可賣）+ 已裝備 / 已預裝（灰色
   顯示，sellable:false），逐件一個實例，重複件分開列。 */
export function equipmentSellList(){
  var out=[];
  SAVE.items.forEach(function(inst){
    var it=EQUIPMENT_BY_ID[inst.id];
    if(it&&it.kind!=="consumable")
      out.push({uid:inst.uid,item:it,plus:clampPlus(inst.plus),
        sellable:true,note:""});
  });
  SLOT_ORDER.forEach(function(sl){
    var inst=SAVE.equipped[sl];
    if(inst)out.push({uid:inst.uid,item:EQUIPMENT_BY_ID[inst.id],
      plus:clampPlus(inst.plus),sellable:false,note:"已裝備 ・ 唔可以賣"});
  });
  SAVE.palettes.forEach(function(pal,i){
    if(pal.weapon)out.push({uid:pal.weapon.uid,
      item:EQUIPMENT_BY_ID[pal.weapon.id],plus:clampPlus(pal.weapon.plus),
      sellable:false,
      note:"已預裝 Palette "+(i+1)+" ・ 唔可以賣"});
  });
  return out;
}
/* ---------- 強化工房 ----------
   清單：已裝備裝甲 + palette 預裝武器 + 背包裝備，逐件實例。
   強化先驗證（實例 / +3 封頂 / 信用點）先扣錢，失敗唔扣。 */
export function findAnyInstance(uid){
  var inst=findInstance(uid);
  if(inst)return {inst:inst,where:"bag",note:"背包"};
  for(var i=0;i<SLOT_ORDER.length;i++){
    var eq=SAVE.equipped[SLOT_ORDER[i]];
    if(eq&&eq.uid===uid)return {inst:eq,where:"equip",
      note:"已裝備 ・ "+SLOT_NAMES[SLOT_ORDER[i]]};
  }
  for(var j=0;j<SAVE.palettes.length;j++){
    var w=SAVE.palettes[j].weapon;
    if(w&&w.uid===uid)return {inst:w,where:"palette",
      note:"已預裝 Palette "+(j+1)};
  }
  return null;
}
export function enhanceList(){
  var out=[];
  SLOT_ORDER.forEach(function(sl){
    var inst=SAVE.equipped[sl];
    if(inst)out.push({uid:inst.uid,item:EQUIPMENT_BY_ID[inst.id],
      plus:clampPlus(inst.plus),note:"已裝備 ・ "+SLOT_NAMES[sl]});
  });
  SAVE.palettes.forEach(function(pal,i){
    if(pal.weapon)out.push({uid:pal.weapon.uid,
      item:EQUIPMENT_BY_ID[pal.weapon.id],
      plus:clampPlus(pal.weapon.plus),note:"已預裝 Palette "+(i+1)});
  });
  SAVE.items.forEach(function(inst){
    var it=EQUIPMENT_BY_ID[inst.id];
    if(it&&it.kind!=="consumable")
      out.push({uid:inst.uid,item:it,plus:clampPlus(inst.plus),
        note:"背包"});
  });
  return out;
}
export function enhanceEquipment(uid){
  var found=findAnyInstance(uid);
  if(!found)return {ok:false,reason:"not-found"};
  var inst=found.inst,it=EQUIPMENT_BY_ID[inst.id];
  if(!it||it.kind==="consumable")
    return {ok:false,reason:"not-equipment"};
  inst.plus=clampPlus(inst.plus);
  if(inst.plus>=ENHANCE_MAX)
    return {ok:false,reason:"max",plus:inst.plus};
  var cost=enhanceCost(it,inst.plus);
  if(SAVE.credits<cost)
    return {ok:false,reason:"no-credits",cost:cost,
      credits:SAVE.credits,plus:inst.plus};
  SAVE.credits-=cost;
  inst.plus++;
  persistSave();
  return {ok:true,uid:uid,itemId:it.id,name:displayName(it,inst.plus),
    plus:inst.plus,cost:cost,credits:SAVE.credits};
}
/* 任務結算發信用點：擊殺（唔計 Boss 本身）× perKill +
   Boss 獎金 + 評級獎金；失敗只有擊殺半額，冇 Boss / 評級。
   回傳明細俾結算畫面顯示。 */
export function awardQuestCredits(opts){
  opts=opts||{};
  var kills=Math.max(0,Math.floor(opts.kills||0));
  var victory=!!opts.victory;
  var nonBoss=victory?Math.max(0,kills-1):kills;
  var killCredits=Math.floor(nonBoss*QUEST_CREDIT_REWARD.perKill*
    (victory?1:QUEST_CREDIT_REWARD.defeatKillMult));
  var bossCredits=victory?QUEST_CREDIT_REWARD.boss:0;
  var rankCredits=victory?(QUEST_CREDIT_REWARD.rank[opts.rank]||0):0;
  var total=killCredits+bossCredits+rankCredits;
  SAVE.credits+=total;
  persistSave();
  return {killCredits:killCredits,bossCredits:bossCredits,
    rankCredits:rankCredits,total:total,credits:SAVE.credits,
    nonBossKills:nonBoss};
}
loadSave();
