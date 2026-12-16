// @ts-nocheck
// 敵人數值同顏色常數。任務波次喺 quests.ts，裝備喺 equipment.ts。
export var BLUE=0x1668dc,CYAN=0x19c8ff,DBLUE=0x0b3d91,WHITE=0xf4f9ff,SKIN=0xffd9b3,RED=0xf02d4e,YELLOW=0xffd83d;
export var ENEMY_DEF={
  melee:{hp:72,speed:4.6,r:.85,height:2.5,dmg:13,score:1},
  flyer:{hp:56,speed:4.2,r:.8,height:1.5,dmg:9,score:1},
  heavy:{hp:205,speed:1.7,r:1.55,height:3.1,dmg:15,score:1},
  boss:{hp:980,speed:3.1,r:2.3,height:5.6,dmg:20,score:1}
};
