// @ts-nocheck
/* ================= QUEST REGISTRY =================
   所有任務嘅資料表，任務櫃台列表、波次、Boss、掉落、評級全部
   由呢度生成，唔好喺邏輯入面寫死任務內容。

   加新任務：喺 QUESTS 加一筆就得，櫃台列表會自動出現，唔使改
   UI / 流程 code。要留意嘅係場景同 Boss 模型而家係共用嘅
   （arena.ts / characters.ts 程序生成）；新地圖 / 新 Boss 外觀要
   另外加 builder，再喺度引用佢嘅 type。
   - id：唯一，唔好改舊 id（存檔用 id 記完成次數）
   - waves：每波敵人 type 陣列（type 見 data.ts ENEMY_DEF），
     打完所有波就出 Boss
   - drops：bossGuaranteed = Boss 必掉（填技能 id = 技能解鎖，
     未解鎖先掉，解鎖後改由 bossPool 抽；填物品 id = 掉物品）；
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
    desc:"清除 3 波感染機械體，討伐大型 Maverick「冰原企鵝・GLACIER PENGUIN」（弱點：電屬性 ⚡）。",
    recommendedLevel:1,
    map:{id:"ice-factory-arena",name:"冰原工廠"},
    waves:[
      ["melee","melee","melee","flyer","flyer"],
      ["melee","melee","flyer","flyer","flyer","heavy"],
      ["melee","melee","melee","flyer","flyer","heavy","heavy"]
    ],
    waveBanners:[
      "MISSION START — 敵機接近中！",
      "增援接近 — 重炮台出現！",
      "最終波 — 全力迎擊！"
    ],
    boss:{
      type:"boss",name:"冰原企鵝",sub:"GLACIER PENGUIN — 弱點：電屬性 ⚡",
      weakKind:"elec",weakMult:1.8,resistKind:"ice",resistMult:.55,
      warningSub:"大型 MAVERICK 接近中",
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
    rank:{sTime:150,sHpRatio:.45,aTime:210,bTime:300},
    unlock:{requiresQuest:null}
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
