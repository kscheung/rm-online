// @ts-nocheck
/* ================= QUEST REGISTRY =================
   所有任務嘅資料表，任務櫃台列表、波次、Boss、掉落、評級全部
   由呢度生成，唔好喺邏輯入面寫死任務內容。

   加新任務：喺 QUESTS 加一筆就得，櫃台列表會自動出現，唔使改
   UI / 流程 code。要留意嘅係場景同 Boss 模型而家係共用嘅
   （arena.ts / characters.ts 程序生成）；新地圖 / 新 Boss 外觀要
   另外加 builder，再喺度引用佢嘅 type。
   - id：唯一，唔好改舊 id（存檔用 id 記完成次數）
   - level.profile：地圖複雜度（level.ts LEVEL_PROFILES）；
     simple = 8 區/2 核心/敵少（冰原，開局唔難打），
     complex = 12 區/3 核心/環路捷徑/可選寶箱區（熔爐）；
     level.enemyBonus = 每個戰鬥區額外敵人數。第一區固定形狀
     零怪物；收集核心先開 Boss 閘，種子決定形狀/鏡像等組合
   - boss.stats：任務層覆寫 Boss 數值（hp / speed / dmgMult），
     唔填就用 data.ts ENEMY_DEF.boss 預設；boss.variant 揀
     Boss 配色變體（characters.ts buildBoss）；map.theme 揀
     場景燈光色調（scene.ts setThemeTint）
   - drops：bossGuaranteed = Boss 必掉（填技能 id = 技能解鎖，
     未解鎖先掉，解鎖後改由 bossPool 抽；填物品 id = 掉物品，
     加 bossGuaranteedFirstClearOnly:true 就只有首次完成必掉，
     之後重打改由 bossPool 抽）；
     enemyPool = 小怪裝備 / 武器掉落池；rates = 各敵人
     type 裝備掉落率（default 為其餘敵人）；consumablePool /
     consumableRates = 補品獨立掉落判定，唔影響裝備掉落率。
     池入面係 equipment.ts 嘅物品 id
   - rank：評級門檻（秒 / S 所需 HP 比例）
   - unlock.requiresQuest：要完成邊個任務 id 先解鎖，null = 一開始就有 */
export var QUESTS=[
  {
    id:"ice-factory",
    name:"冰原工廠討伐作戰",
    desc:"探索分支地圖（每次組合唔同），自選次序收集 2 個核心開啟 Boss 閘，最後討伐大型暴走機械體「冰原企鵝・GLACIER PENGUIN」（弱點：電屬性 ⚡）。",
    recommendedLevel:1,
    map:{id:"ice-factory-arena",name:"冰原工廠"},
    level:{profile:"simple",enemyBonus:0},
    boss:{
      type:"boss",name:"冰原企鵝",sub:"GLACIER PENGUIN — 弱點：電屬性 ⚡",
      barName:"「冰原企鵝・GLACIER PENGUIN」",barWeak:"⚡ 弱點：電屬性技能「連鎖閃電」（手炮 palette 技能格）",
      weakKind:"elec",weakMult:1.8,resistKind:"ice",resistMult:.55,
      warningSub:"大型暴走機械體接近中",
      enrageSub:"冰原企鵝狂暴化 — 速度上升！",
      clearSub:"冰原企鵝已被擊破，工廠回復和平。返大廳換裝，再出擊！"
    },
    drops:{
      bossGuaranteed:"ice",
      bossPool:["head","body","arm","foot"],
      enemyPool:["head","body","arm","foot"],
      rates:{default:.25,heavy:.6},
      consumablePool:["capsule"],
      consumableRates:{default:.3,heavy:.5}
    },
    rank:{sTime:360,sHpRatio:.45,aTime:480,bTime:660},
    unlock:{requiresQuest:null}
  },
  {
    id:"furnace-factory",
    name:"熔爐工廠討伐作戰",
    desc:"探索大型分支地圖（每次組合唔同，敵機更密），自選次序收集 3 個核心開啟 Boss 閘，最後討伐大型暴走機械體「熔爐雄獅・FURNACE LION」（弱點：冰屬性 ❄，抗電）。出擊前記得將冰結散射配入 Palette！",
    recommendedLevel:2,
    map:{id:"furnace-factory-arena",name:"熔爐工廠",theme:"furnace"},
    level:{profile:"complex",enemyBonus:1},
    boss:{
      type:"boss",name:"熔爐雄獅",sub:"FURNACE LION — 弱點：冰屬性 ❄",
      barName:"「熔爐雄獅・FURNACE LION」",barWeak:"❄ 弱點：冰屬性技能「冰結散射」（手炮 palette 技能格）・ 抗電",
      weakKind:"ice",weakMult:1.8,resistKind:"elec",resistMult:.55,
      variant:"furnace",
      stats:{hp:1150,speed:3.45,dmgMult:1.15},
      warningSub:"大型暴走機械體接近中 — 熔爐雄獅",
      enrageSub:"熔爐雄獅狂暴化 — 熔爐超載，速度上升！",
      clearSub:"熔爐雄獅已被擊破，熔爐工廠回復和平。返大廳預裝新武器，再出擊！"
    },
    drops:{
      bossGuaranteed:"saber-furnace",
      bossGuaranteedFirstClearOnly:true,
      bossPool:["head","body","arm","foot"],
      enemyPool:["head","body","arm","foot"],
      rates:{default:.25,heavy:.6},
      consumablePool:["capsule"],
      consumableRates:{default:.3,heavy:.5}
    },
    rank:{sTime:570,sHpRatio:.45,aTime:720,bTime:930},
    unlock:{requiresQuest:"ice-factory"}
  }
];
export var QUEST_BY_ID={};
QUESTS.forEach(function(q){QUEST_BY_ID[q.id]=q});
/* questClears：存檔入面 {questId: 完成次數} */
export function questUnlocked(quest,questClears){
  var req=quest.unlock&&quest.unlock.requiresQuest;
  return !req||(questClears&&questClears[req]>0);
}
export function questLockText(quest){
  var req=quest.unlock&&quest.unlock.requiresQuest;
  var rq=req&&QUEST_BY_ID[req];
  return rq?"完成「"+rq.name+"」後解鎖":"未解鎖";
}
