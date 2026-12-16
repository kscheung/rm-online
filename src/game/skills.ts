// @ts-nocheck
/* ================= SKILL CATALOG =================
   技能資料表（PSO2 式 Photon Arts 概念）：技能唔係背包物品，
   係解鎖狀態，配入武器 palette 嘅技能格使用。
   - weaponType：相容武器種類（buster 手炮 / saber 光劍），
     唔相容嘅技能唔可以配入嗰組 palette
   - cost：WE 消耗；icon/shape/color：HUD 同設定介面圖示
   - starter：開局解鎖；唔係 starter 嘅要靠掉落解鎖
     （quests.ts drops.bossGuaranteed 填技能 id 就係 Boss 必掉解鎖）
   加新技能：喺度加一筆，再喺 player.ts trySkill 加招式行為。 */
export var WEAPON_TYPES={
  buster:{name:"手炮",icon:"◎"},
  saber:{name:"光劍",icon:"⚔"}
};
export var SKILL_CATALOG=[
  {id:"elec",name:"連鎖閃電",weaponType:"buster",cost:35,icon:"⚡",shape:"bolt",
    color:0xffe45e,desc:"WE 35 ・ 連鎖電擊，冰原企鵝弱點特效",
    source:"初始技能",starter:true},
  {id:"ice",name:"冰結散射",weaponType:"buster",cost:25,icon:"❄",shape:"ice",
    color:0x8fe8ff,desc:"WE 25 ・ 散射冰彈減速敵人",
    source:"討伐冰原企鵝掉落解鎖",starter:false},
  {id:"spin",name:"旋風迴旋斬",weaponType:"saber",cost:20,icon:"🌀",shape:"spin",
    color:0x51ff8a,desc:"WE 20 ・ 迴旋斬擊身邊一圈敵人",
    source:"初始技能",starter:true},
  {id:"lunge",name:"疾風突進斬",weaponType:"saber",cost:15,icon:"💨",shape:"lunge",
    color:0xb6ff5e,desc:"WE 15 ・ 向前突進斬擊前方敵人",
    source:"初始技能",starter:true}
];
export var SKILL_BY_ID={};
SKILL_CATALOG.forEach(function(s){SKILL_BY_ID[s.id]=s});
export function skillsForWeaponType(type){
  return SKILL_CATALOG.filter(function(s){return s.weaponType===type});
}
