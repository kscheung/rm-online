// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
export var BLUE=0x1668dc,CYAN=0x19c8ff,DBLUE=0x0b3d91,WHITE=0xf4f9ff,SKIN=0xffd9b3,RED=0xf02d4e,YELLOW=0xffd83d;
export var ENEMY_DEF={
  melee:{hp:72,speed:4.6,r:.85,height:2.5,dmg:13,score:1},
  flyer:{hp:56,speed:4.2,r:.8,height:1.5,dmg:9,score:1},
  heavy:{hp:205,speed:1.7,r:1.55,height:3.1,dmg:15,score:1},
  boss:{hp:980,speed:3.1,r:2.3,height:5.6,dmg:20,score:1}
};
export var WAVES=[
  ["melee","melee","melee","flyer","flyer"],
  ["melee","melee","flyer","flyer","flyer","heavy"],
  ["melee","melee","melee","flyer","flyer","heavy","heavy"]
];
