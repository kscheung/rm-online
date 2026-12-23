// @ts-nocheck
/* ================= EQUIPMENT CATALOG =================
   所有物品（武器 + 裝甲部件 + 補品）嘅資料表，背包 UI、掉落、
   數值計算全部由呢度生成，唔好喺邏輯入面寫死物品。
   技能（冰結散射 / 連鎖閃電 / 劍技）唔係物品，見 skills.ts。

   加新物品：喺 EQUIPMENT_CATALOG 加一筆就得，唔使改 UI / 流程。
   - id：唯一，唔好改舊 id（存檔用 id 記庫存同裝備）
   - kind:"weapon" 武器：weaponType = buster 手炮 / saber 光劍，
     決定可以配邊種技能（skills.ts）；attack 係普通攻擊傷害
     （手炮 [普通, 蓄力1, 蓄力2] / 光劍三段），將來唔同級數
     武器改呢度數值就得；武器預裝入 palette（save.ts），
     唔喺 palette 嗰陣入背包逐件佔格
   - kind:"armor" 裝甲：slot = head/body/arm/foot，同部位只可
     裝一件；stats：maxHp / maxWe / def / atkPct / speedPct / dashCdPct
   - kind:"consumable" 補品：同款重疊一格，stackLimit 每格上限，
     heal 回 HP、weRestore 回 WE；安排入 subpalette 快捷格使用
     （save.ts）。buyPrice = 補品商店買入價（信用點），賣出半價；
     商店清單由有 buyPrice 嘅補品自動生成（lobby.ts）
   - tier：武器 / 裝甲階級（1 起），商店裝備賣價 = 部位基礎價
     × 階級倍率（EQUIPMENT_SELL_BASE / TIER_SELL_MULT，見下）
   - shape：背包圖示形狀（buster/saber/helmet/chest/arm/boot/capsule，
     唔識會用菱形），顏色用 color；source 係來源提示
   之後想俾佢掉落，去 quests.ts 任務嘅 drops pool 加佢個 id。 */
/* 背包容量（格）：暫時固定，改呢個常數就得。已裝備唔佔背包格；
   掉落令背包超出容量時唔會唔見物品，會照入庫並喺 UI 警示。 */
export var BACKPACK_CAPACITY=40;
export var SLOT_ORDER=["head","body","arm","foot"];
export var SLOT_NAMES={head:"頭部",body:"身體",arm:"手部",foot:"腳部"};
export var EQUIPMENT_CATALOG=[
  {id:"buster-basic",kind:"weapon",slot:null,weaponType:"buster",tier:1,
    name:"基本手炮",icon:"◎",shape:"buster",color:0x19c8ff,
    attack:[13,30,58],desc:"手炮 ・ 左鍵射擊，長按蓄力 2 級",
    source:"初始武器",starter:true},
  {id:"saber-basic",kind:"weapon",slot:null,weaponType:"saber",tier:1,
    name:"基本光劍",icon:"⚔",shape:"saber",color:0x19e8ff,
    attack:[19,21,32],desc:"光劍 ・ 左鍵三段連斬",
    source:"初始武器",starter:true},
  {id:"saber-furnace",kind:"weapon",slot:null,weaponType:"saber",tier:2,
    name:"熔爐光劍",icon:"⚔",shape:"saber",color:0xff8a1e,
    attack:[23,25,38],desc:"光劍（二級）・ 左鍵三段連斬，攻擊約 +20%",
    source:"熔爐工廠 Boss 首次討伐必掉"},
  {id:"head",kind:"armor",slot:"head",tier:1,name:"冰晶感應頭盔",icon:"⛑",shape:"helmet",
    color:0x8fe8ff,desc:"WE 上限 +20 ・ 防禦 +1",
    stats:{maxWe:20,def:1},source:"任務掉落"},
  {id:"body",kind:"armor",slot:"body",tier:1,name:"強化裝甲胸甲",icon:"🛡",shape:"chest",
    color:0x19c8ff,desc:"HP 上限 +25 ・ 防禦 +2",
    stats:{maxHp:25,def:2},source:"任務掉落"},
  {id:"arm",kind:"armor",slot:"arm",tier:1,name:"動力臂甲",icon:"🦾",shape:"arm",
    color:0xffd83d,desc:"攻擊力 +10% ・ 防禦 +1",
    stats:{atkPct:10,def:1},source:"任務掉落"},
  {id:"foot",kind:"armor",slot:"foot",tier:1,name:"疾風足甲",icon:"👢",shape:"boot",
    color:0x51ff8a,desc:"移動速度 +8% ・ Dash 冷卻 -20% ・ HP 上限 +10",
    stats:{speedPct:8,dashCdPct:-20,maxHp:10},source:"任務掉落"},
  {id:"capsule",kind:"consumable",slot:null,name:"修復膠囊",icon:"✚",shape:"capsule",
    color:0x51ff8a,desc:"使用回復 HP 40（安排入 subpalette 快捷格）",
    heal:40,stackLimit:99,buyPrice:60,source:"敵機掉落 / 補品商店"},
  {id:"capsule-large",kind:"consumable",slot:null,name:"大型修復膠囊",icon:"✚",shape:"capsule",
    color:0xff6b9d,desc:"使用回復 HP 90（安排入 subpalette 快捷格）",
    heal:90,stackLimit:99,buyPrice:130,source:"補品商店"},
  {id:"energy-capsule",kind:"consumable",slot:null,name:"能源膠囊",icon:"⚡",shape:"capsule",
    color:0x19c8ff,desc:"使用回復 WE 50（安排入 subpalette 快捷格）",
    weRestore:50,stackLimit:99,buyPrice:50,source:"補品商店"}
];
export var EQUIPMENT_BY_ID={};
EQUIPMENT_CATALOG.forEach(function(it){EQUIPMENT_BY_ID[it.id]=it});
/* 裝備賣價（信用點）：部位基礎價 × 階級倍率，向下取整。
   一級裝甲 45–60（約一支修復膠囊價）、一級武器 80、二級武器
   200。冰原一局期望掉約 7 件裝甲，全賣約 350，低過任務結算
   收入 398–518，賣重複裝備係補貼唔係主收入，唔會刷爆經濟。
   加新階級裝備填 tier 就自動有賣價；想調價改呢兩張表。 */
export var EQUIPMENT_SELL_BASE={weapon:80,head:45,body:60,arm:50,foot:50};
export var TIER_SELL_MULT={1:1,2:2.5,3:5};
export function equipmentSellPrice(it,plus){
  if(!it)return 0;
  if(it.kind==="consumable")
    return it.buyPrice?Math.floor(it.buyPrice/2):0;
  var base=it.kind==="weapon"?EQUIPMENT_SELL_BASE.weapon
    :EQUIPMENT_SELL_BASE[it.slot];
  if(!base)return 0;
  /* 強化賣價每級 +25%，升完唔會賣蝕本到唔敢升 */
  return Math.floor(base*(TIER_SELL_MULT[it.tier||1]||1)*
    (1+.25*clampPlus(plus)));
}
/* ---------- 強化工房 ----------
   每件武器 / 裝甲實例 plus 0–3，逐級計：
   武器三段攻擊每級 +8%（逐級四捨五入，至少 +1）；
   裝甲主屬性（HP/WE 上限、攻擊%、速度%）每級 +20%
   （逐級四捨五入，至少 +1），防禦每兩級 +1，
   Dash 冷卻唔加（避免疊到失衡）。
   費用跟階級： 一級 200/350/550、二級 400/700/1100
   （冰原一局約夠升一級，+3 要儲幾局）。 */
export var ENHANCE_MAX=3;
export var ENHANCE_COST={1:[200,350,550],2:[400,700,1100],
  3:[800,1400,2200]};
export function clampPlus(plus){
  plus=Math.floor(plus||0);
  return plus<0?0:plus>ENHANCE_MAX?ENHANCE_MAX:plus;
}
export function enhanceCost(it,plus){
  plus=clampPlus(plus);
  if(!it||it.kind==="consumable"||plus>=ENHANCE_MAX)return null;
  var table=ENHANCE_COST[it.tier||1]||ENHANCE_COST[1];
  return table[plus];
}
function grow(v,pct,plus){
  for(var i=0;i<plus;i++)v=Math.max(v+1,Math.round(v*(1+pct)));
  return v;
}
export function enhancedAttack(it,plus){
  plus=clampPlus(plus);
  return (it.attack||[]).map(function(v){return grow(v,.08,plus)});
}
export function enhancedStats(it,plus){
  plus=clampPlus(plus);
  var out={},src=it.stats||{};
  ["maxHp","maxWe","atkPct","speedPct"].forEach(function(k){
    if(src[k])out[k]=grow(src[k],.2,plus);
  });
  if(src.def)out.def=src.def+Math.floor(plus/2);
  if(src.dashCdPct)out.dashCdPct=src.dashCdPct;
  return out;
}
export function plusLabel(plus){
  plus=clampPlus(plus);
  return plus>0?" +"+plus:"";
}
export function displayName(it,plus){return it.name+plusLabel(plus)}
export function equipmentInSlot(slot){
  return EQUIPMENT_CATALOG.filter(function(it){return it.slot===slot});
}
