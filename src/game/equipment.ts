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
     heal 回 HP；安排入 subpalette 快捷格使用（save.ts）
   - shape：背包圖示形狀（buster/saber/helmet/chest/arm/boot/capsule，
     唔識會用菱形），顏色用 color；source 係來源提示
   之後想俾佢掉落，去 quests.ts 任務嘅 drops pool 加佢個 id。 */
/* 背包容量（格）：暫時固定，改呢個常數就得。已裝備唔佔背包格；
   掉落令背包超出容量時唔會唔見物品，會照入庫並喺 UI 警示。 */
export var BACKPACK_CAPACITY=40;
export var SLOT_ORDER=["head","body","arm","foot"];
export var SLOT_NAMES={head:"頭部",body:"身體",arm:"手部",foot:"腳部"};
export var EQUIPMENT_CATALOG=[
  {id:"buster-basic",kind:"weapon",slot:null,weaponType:"buster",
    name:"基本手炮",icon:"◎",shape:"buster",color:0x19c8ff,
    attack:[13,30,58],desc:"手炮 ・ 左鍵射擊，長按蓄力 2 級",
    source:"初始武器",starter:true},
  {id:"saber-basic",kind:"weapon",slot:null,weaponType:"saber",
    name:"基本光劍",icon:"⚔",shape:"saber",color:0x51ff8a,
    attack:[19,21,32],desc:"光劍 ・ 左鍵三段連斬",
    source:"初始武器",starter:true},
  {id:"saber-furnace",kind:"weapon",slot:null,weaponType:"saber",
    name:"熔爐光劍",icon:"⚔",shape:"saber",color:0xff8a1e,
    attack:[23,25,38],desc:"光劍（二級）・ 左鍵三段連斬，攻擊約 +20%",
    source:"熔爐工廠 Boss 首次討伐必掉"},
  {id:"head",kind:"armor",slot:"head",name:"冰晶感應頭盔",icon:"⛑",shape:"helmet",
    color:0x8fe8ff,desc:"WE 上限 +20 ・ 防禦 +1",
    stats:{maxWe:20,def:1},source:"任務掉落"},
  {id:"body",kind:"armor",slot:"body",name:"強化裝甲胸甲",icon:"🛡",shape:"chest",
    color:0x19c8ff,desc:"HP 上限 +25 ・ 防禦 +2",
    stats:{maxHp:25,def:2},source:"任務掉落"},
  {id:"arm",kind:"armor",slot:"arm",name:"動力臂甲",icon:"🦾",shape:"arm",
    color:0xffd83d,desc:"攻擊力 +10% ・ 防禦 +1",
    stats:{atkPct:10,def:1},source:"任務掉落"},
  {id:"foot",kind:"armor",slot:"foot",name:"疾風足甲",icon:"👢",shape:"boot",
    color:0x51ff8a,desc:"移動速度 +8% ・ Dash 冷卻 -20% ・ HP 上限 +10",
    stats:{speedPct:8,dashCdPct:-20,maxHp:10},source:"任務掉落"},
  {id:"capsule",kind:"consumable",slot:null,name:"修復膠囊",icon:"✚",shape:"capsule",
    color:0x51ff8a,desc:"使用回復 HP 40（安排入 subpalette 快捷格）",
    heal:40,stackLimit:99,source:"敵機掉落"}
];
export var EQUIPMENT_BY_ID={};
EQUIPMENT_CATALOG.forEach(function(it){EQUIPMENT_BY_ID[it.id]=it});
export function equipmentInSlot(slot){
  return EQUIPMENT_CATALOG.filter(function(it){return it.slot===slot});
}
