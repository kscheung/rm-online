// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import * as THREE from 'three';
import { BLUE, CYAN, DBLUE, RED, SKIN, WHITE, YELLOW } from './data';
import { OUTLINE_MAT, box, cone, cyl, glowMat, part, sph, toon } from './scene';

/* ================= CHARACTER FACTORIES (procedural, original) ================= */
/* ================= HUNTER MODEL PIPELINE =================
   模組化骨架 builder：之後新角色/Boss 跟同一套做法（見 README
   「人物建模 pipeline」）。骨架係層級節點，動作只驅動節點旋轉：
     grp
     └ hips ─┬ legL/legR（hip 關節）─ kneeL/kneeR ─ ankleL/ankleR
             └ spine ─ chest（=refs.torso，扭腰/前傾）─┬ head
                                                        ├ armL（shoulder）─ elL ─ wristL（光劍）
                                                        └ armR（shoulder）─ elR ─ wristR（手炮）
   方向約定：角色 forward = +Z（ry=0 面向 +Z，forward=(sin ry, cos ry)）。
   手炮炮管 built pointing +Z 再繞 X 轉 +90° 貼住前臂軸（取代前臂）；
   光劍唔同：手握劍柄，劍刃 +Z 向前（拇指側）、垂直前臂（90°）。
   裝備換色換件：gear overlay 件預先砌喺正確關節、預設隱藏，
   applyHunterGear() 按已裝備物品開關 + 染 catalog color；
   戰鬥模型同背包預覽共用呢個 builder，唔好分叉。 */
/* 武器 builder（程序 Hunter 同 GLB Hunter 共用，唔好分叉）：
   grp 本地 +Z = 劍刃/炮管方向，+Y = 手炮頂部方向；
   掛邊度、點轉由 caller 決定（程序版 rotation.x=+90° 貼前臂；
   GLB 版 glbHunter.ts 按手骨世界方向計 quaternion）。 */
export function buildSaberHilt(){
  var hilt=new THREE.Group();var refs={};
  /* grp 原點 = 掌心。黑色劍柄最初原長 .34（尾 z=-.17、頭
     z=.17），黃色 guard z=.135..205，劍刃基部 z=.205。
     唔係長度問題，係內外位置：成把劍由 caller 沿掌心法線
     向掌內移（手指包住嗰邊），唔好浮喺手背外側。 */
  part(hilt,cyl(.065,.075,.34,10),0x33415e,0,0,0,{rx:Math.PI/2});
  part(hilt,cyl(.1,.1,.07,10),YELLOW,0,0,.17,{rx:Math.PI/2});     /* guard ring */
  /* 能量劍刃常駐（持劍 palette 就見到，唔係揮劍先出）：色外層
     尖端收窄 + 白芯 + 半透明光暈，簡樸冇裝飾。劍刃色跟武器
     color（applyHunterGear 染色），白芯固定。 */
  var bladeGlow=part(hilt,cyl(.02,.115,1.65,10),0x19e8ff,0,0,1.03,{rx:Math.PI/2,mat:glowMat(0x19e8ff,.28),outline:false,shadow:false});
  refs.bladeGlow=bladeGlow;
  var blade=part(hilt,cyl(.012,.07,1.62,10),0x19e8ff,0,0,1.015,{rx:Math.PI/2,mat:glowMat(0x19e8ff,.92),outline:false,shadow:false});
  refs.blade=blade;
  var bladeCore=part(hilt,cyl(.006,.032,1.575,8),0xffffff,0,0,.9925,{rx:Math.PI/2,mat:glowMat(0xffffff,.95),outline:false,shadow:false});
  refs.bladeCore=bladeCore;
  return {grp:hilt,refs:refs};
}
export function buildBuster(){
  /* 基礎手炮（原始裝備，簡樸款）：光滑深藍粗圓筒一體成型包住前臂，
     炮口深色圓環 + 紅色圓核心，冇鰭、冇側板、冇螺絲/能量槽/散熱縫、
     冇白色裝飾。本地 +Z = 炮口方向，炮軸 y=AX 對正前臂軸；
     長約 1.11、炮身直徑約 .78（圓潤粗大少少），GLB 版再縮 .68
     掛右手骨；muzzle z 同舊版一樣，出彈點/蓄力球位置唔變。
     武器換色克制保留：只有炮口內一圈幼環（refs.busterRing）跟
     palette 武器 color，炮身深藍、炮口環深色、核心紅色全部固定；
     蓄力光跟蓄力等級色。 */
  var buster=new THREE.Group();var refs={};
  var AX=.05;                                    /* 炮軸 y */
  /* ---- 炮身：一體 lathe profile（尾 -> 頭），尾部自然收窄接前臂，
     中段圓潤粗大，炮口前臉圓角收入內唇；冇任何分段接縫 ---- */
  var profile=[
    [.170,-.480],[.235,-.475],[.270,-.420],[.305,-.300],[.340,-.140],
    [.365,.020],[.382,.180],[.390,.340],[.388,.460],[.372,.550],
    [.340,.605],[.300,.630],[.265,.620],[.250,.585]
  ].map(function(q){return new THREE.Vector2(q[0],q[1])});
  var bodyGeo=new THREE.LatheGeometry(profile,40);
  refs.busterBody=part(buster,bodyGeo,0x1256c9,0,AX,0,{rx:Math.PI/2,ol:1.03});
  /* ---- 炮口：深色圓環 + 內凹黑筒 + 紅色圓核心 ---- */
  function ring(r,tube,z,mat){
    /* 環繞炮軸嘅環（torus 預設喺 XY 平面，軸向正係 +Z） */
    var m=new THREE.Mesh(new THREE.TorusGeometry(r,tube,12,40),mat);
    m.position.set(0,AX,z);m.castShadow=true;buster.add(m);return m;
  }
  var lip=ring(.262,.04,.615,toon(0x1a2438));                       /* 深色炮口環 */
  var lipOl=new THREE.Mesh(lip.geometry,OUTLINE_MAT);
  lipOl.scale.setScalar(1.04);lip.add(lipOl);
  var inner=new THREE.Mesh(new THREE.CylinderGeometry(.228,.228,.15,32,1,true),
    new THREE.MeshBasicMaterial({color:0x101c30,side:THREE.BackSide}));
  inner.rotation.x=Math.PI/2;inner.position.set(0,AX,.545);buster.add(inner);
  var back=new THREE.Mesh(new THREE.CircleGeometry(.228,32),
    new THREE.MeshBasicMaterial({color:0x0a1220}));
  back.position.set(0,AX,.475);buster.add(back);                    /* 筒底 */
  var core=new THREE.Mesh(sph(.14,20,14),glowMat(0xff2a2a,.95));
  core.scale.z=.55;core.position.set(0,AX,.545);buster.add(core);   /* 紅核心 */
  var coreDot=new THREE.Mesh(sph(.04,12,10),
    new THREE.MeshBasicMaterial({color:0x7a0d16}));
  coreDot.scale.z=.5;coreDot.position.set(0,AX,.605);buster.add(coreDot);
  /* 武器色幼環：核心外一圈，唯一跟 palette 武器 color 換色嘅位 */
  refs.busterRing=ring(.188,.008,.60,toon(CYAN));
  refs.muzzle=new THREE.Object3D();refs.muzzle.position.set(0,AX,.78);buster.add(refs.muzzle);
  var orb=new THREE.Mesh(sph(.2,14,10),glowMat(0x9be9ff,.95));orb.visible=false;refs.muzzle.add(orb);refs.chargeOrb=orb;
  var orb2=new THREE.Mesh(sph(.32,14,10),glowMat(0x1e9bff,.4));orb2.visible=false;refs.muzzle.add(orb2);refs.chargeHalo=orb2;
  return {grp:buster,refs:refs};
}
export function buildHunter(){
  var g=new THREE.Group();var refs={bones:{},gear:{},gearMats:{}};
  function joint(parent,name,x,y,z){
    var j=new THREE.Group();j.position.set(x,y,z);j.name=name;
    parent.add(j);refs.bones[name]=j;return j;
  }
  /* ---- hips / pelvis ---- */
  /* hips 高度按腳底量度定：腿鏈 hip(-.06)->knee(-.66)->ankle(-.6)，
     鞋底連描邊最低點喺 ankle 下方約 .243，hips=1.58 先至啱啱貼地
     （1.42 嗰陣成隻腳沉咗約 .15 入地）。改腿長/鞋要重新量度。 */
  var hips=joint(g,"hips",0,1.58,0);refs.hips=hips;
  part(hips,box(.72,.34,.46),DBLUE,0,.02,0);                       /* pelvis armor */
  part(hips,box(.76,.13,.5),DBLUE,0,.2,0);                         /* belt */
  part(hips,box(.3,.2,.1),CYAN,0,.02,.26);                         /* codpiece plate */
  part(hips,sph(.13,12,10),DBLUE,-.34,-.02,0);                     /* hip joints */
  part(hips,sph(.13,12,10),DBLUE,.34,-.02,0);
  /* ---- legs: hip -> knee -> ankle ---- */
  function leg(side){
    var s=side<0?"L":"R";
    var hip=joint(hips,"leg"+s,.25*side,-.06,0);
    part(hip,cyl(.19,.15,.62,12),CYAN,0,-.3,0);                    /* thigh */
    part(hip,box(.3,.42,.12),BLUE,0,-.28,.17,{rx:.08});            /* thigh plate */
    var knee=joint(hip,"knee"+s,0,-.66,0);
    part(knee,sph(.17,12,10),DBLUE,0,0,.03);                       /* knee pad */
        part(knee,cyl(.20,.28,.60,14),BLUE,0,-.3,-.02);                /* shin armor（喇叭靴） */
    part(knee,box(.3,.44,.1),CYAN,0,-.3,.16);                      /* shin plate */
    var ankle=joint(knee,"ankle"+s,0,-.6,0);
    part(ankle,box(.44,.30,.82),BLUE,0,-.04,.13);                  /* boot */
    part(ankle,sph(.24,16,12),BLUE,0,-.08,.48,{sx:.9,sy:.6,sz:1.1}); /* round toe */
    part(ankle,box(.46,.1,.86),DBLUE,0,-.19,.13);                  /* sole */
    /* foot gear overlay（疾風足甲）：足甲殼 + 翼片 */
    var fg=new THREE.Group();ankle.add(fg);fg.visible=false;
    var fm=toon(0x51ff8a);refs.gearMats["foot"+s]=fm;
    var shell=new THREE.Mesh(box(.42,.28,.8),fm);shell.position.set(0,-.03,.13);
    shell.castShadow=true;fg.add(shell);
    var ol=new THREE.Mesh(box(.42,.28,.8),OUTLINE_MAT);ol.scale.setScalar(1.055);shell.add(ol);
    [-1,1].forEach(function(w){
      var wing=new THREE.Mesh(cone(.09,.42,6),fm);
      wing.position.set(.24*w,.08,-.18);wing.rotation.z=w*1.15;wing.rotation.x=-.5;
      wing.castShadow=true;fg.add(wing);
    });
    refs.gear["foot"+s]=fg;
    return hip;
  }
  refs.legL=leg(-1);refs.legR=leg(1);
  refs.kneeL=refs.bones.kneeL;refs.kneeR=refs.bones.kneeR;
  refs.ankleL=refs.bones.ankleL;refs.ankleR=refs.bones.ankleR;
  /* ---- spine -> chest ---- */
  var spine=joint(hips,"spine",0,.22,0);refs.spine=spine;
  part(spine,cyl(.26,.3,.34,12),WHITE,0,.12,0);                    /* abs */
  part(spine,box(.44,.3,.1),DBLUE,0,.12,.24);                      /* ab plate */
  var chest=joint(spine,"chest",0,.34,0);refs.chest=chest;refs.torso=chest;
  part(chest,box(.92,.62,.56),BLUE,0,.2,0);                        /* chest armor */
  part(chest,box(.78,.44,.12),CYAN,0,.24,.3,{rx:-.06});            /* chest plate */
  part(chest,box(.5,.16,.1),WHITE,0,.46,.3);                       /* collar plate */
    part(chest,box(.62,.78,.26),DBLUE,0,.16,-.42);                   /* backpack */
      /* body gear overlay（強化裝甲胸甲）：加厚胸板 + 肩後翼 */
  var bg=new THREE.Group();chest.add(bg);bg.visible=false;
  var bm=toon(0x19c8ff);refs.gearMats.body=bm;
  var bplate=new THREE.Mesh(box(1.02,.7,.16),bm);bplate.position.set(0,.2,.34);
  bplate.castShadow=true;bg.add(bplate);
  var bol=new THREE.Mesh(box(1.02,.7,.16),OUTLINE_MAT);bol.scale.setScalar(1.05);bplate.add(bol);
  [-1,1].forEach(function(w){
    var fin=new THREE.Mesh(cone(.14,.66,6),bm);
    fin.position.set(.42*w,.62,-.42);fin.rotation.z=-w*.5;fin.castShadow=true;bg.add(fin);
  });
  refs.gear.body=bg;
  /* ---- head ---- */
  var head=joint(chest,"head",0,.56,0);refs.head=head;
  part(head,cyl(.13,.15,.18,10),SKIN,0,-.02,0);                    /* neck */
  part(head,sph(.31,20,16),SKIN,0,.2,.02,{sy:1.08});               /* face */
  part(head,sph(.36,20,14),BLUE,0,.3,-.05,{sy:.94});               /* helmet shell */
  part(head,box(.16,.5,.42),CYAN,0,.48,.02,{rx:-.3});              /* crest stripe */
    part(head,new THREE.OctahedronGeometry(.13),RED,0,.4,.32,{emissive:0x770013}); /* forehead gem */
  part(head,cyl(.14,.14,.12,14),RED,-.35,.22,0,{rz:Math.PI/2});    /* ear pods */
  part(head,cyl(.14,.14,.12,14),RED,.35,.22,0,{rz:Math.PI/2});
  part(head,box(.1,.16,.04),0x14213d,-.12,.22,.31,{outline:false}); /* eyes */
  part(head,box(.1,.16,.04),0x14213d,.12,.22,.31,{outline:false});
  part(head,box(.16,.04,.04),0x9a5b3c,0,.02,.3,{outline:false});   /* mouth */
  /* head gear overlay（冰晶感應頭盔）：感應翼 + 額前晶體 */
  var hg=new THREE.Group();head.add(hg);hg.visible=false;
  var hm=toon(0x8fe8ff);refs.gearMats.head=hm;
  [-1,1].forEach(function(w){
    var fin=new THREE.Mesh(cone(.1,.62,6),hm);
    fin.position.set(.4*w,.42,-.06);fin.rotation.z=-w*.85;fin.castShadow=true;hg.add(fin);
    var fol=new THREE.Mesh(cone(.1,.62,6),OUTLINE_MAT);fol.scale.setScalar(1.08);fin.add(fol);
  });
  var hgem=new THREE.Mesh(new THREE.OctahedronGeometry(.17),hm);
  hgem.position.set(0,.52,.26);hgem.castShadow=true;hg.add(hgem);
  refs.gear.head=hg;
  /* ---- arms: shoulder -> elbow -> wrist ---- */
  function arm(side){
    var s=side<0?"L":"R";
    var sh=joint(chest,"arm"+s,.6*side,.4,0);
    part(sh,sph(.3,16,12),BLUE,0,.04,0,{sy:.9});                   /* shoulder pad */
        part(sh,cyl(.15,.13,.48,12),CYAN,0,-.3,0);                     /* upper arm */
    var el=joint(sh,"el"+s,0,-.56,0);
    part(el,sph(.15,12,10),DBLUE,0,0,0);                           /* elbow */
    part(el,cyl(.19,.16,.46,12),BLUE,0,-.24,0);                    /* forearm armor */
    var wr=joint(el,"wrist"+s,0,-.5,0);
    /* arm gear overlay（動力臂甲）：肩甲加大 + 前臂護板 */
    var ag=new THREE.Group();sh.add(ag);ag.visible=false;
    var am=toon(0xffd83d);refs.gearMats["arm"+s]=am;
    var pad=new THREE.Mesh(sph(.38,16,12),am);pad.position.set(.04*side,.08,0);
    pad.scale.y=.85;pad.castShadow=true;ag.add(pad);
    var aol=new THREE.Mesh(sph(.38,16,12),OUTLINE_MAT);aol.scale.setScalar(1.055);pad.add(aol);
    var guard=new THREE.Mesh(box(.3,.5,.12),am);guard.position.set(0,-.8,.17);
    guard.castShadow=true;ag.add(guard);
    refs.gear["arm"+s]=ag;
    return {sh:sh,el:el,wr:wr};
  }
  var aL=arm(-1);refs.armL=aL.sh;refs.elL=aL.el;refs.wristL=aL.wr;
  part(aL.wr,sph(.17,12,10),WHITE,0,-.06,0);                       /* fist */
  var saber=buildSaberHilt();var hilt=saber.grp;
  hilt.position.set(.11,-.06,0);aL.wr.add(hilt);refs.hilt=hilt; /* 左手掌心向身（+X）：成把劍向掌內移 .11 入 fist，唔浮喺手背外側，同 GLB 版 grip90 同一約定 */
  /* 光劍手握 90°：劍柄喺拳頭，劍刃 +Z 向前由拇指側伸出、
     垂直前臂（前臂垂低係 -Y），唔係沿前臂延伸、唔係手背側
     向上；同 GLB 版 grip90 同一約定，唔使轉 */
  hilt.rotation.x=0;
  refs.blade=saber.refs.blade;refs.bladeCore=saber.refs.bladeCore;refs.bladeGlow=saber.refs.bladeGlow;
  var aR=arm(1);refs.armR=aR.sh;refs.elR=aR.el;refs.wristR=aR.wr;
  var busterBuilt=buildBuster();var buster=busterBuilt.grp;
  buster.position.set(0,-.02,0);aR.wr.add(buster);refs.buster=buster;
  buster.rotation.x=Math.PI/2; /* barrel +Z -> 沿前臂，瞄準時正對前方 */
  refs.busterBody=busterBuilt.refs.busterBody;
  refs.busterRing=busterBuilt.refs.busterRing;
  refs.muzzle=busterBuilt.refs.muzzle;
  refs.chargeOrb=busterBuilt.refs.chargeOrb;
  refs.chargeHalo=busterBuilt.refs.chargeHalo;
  g.traverse(function(m){if(m.isMesh)m.castShadow=true});
  return {grp:g,refs:refs};
}
/* 裝備換色換件：gear = {head,body,arm,foot,weapon}，每項係
   equipment catalog 物品或者 null。overlay 件開關 + 染物品 color；
   武器色入劍刃（光劍）/ 手炮環（手炮）。戰鬥同預覽共用。 */
export function applyHunterGear(built,gear){
  var r=built.refs;gear=gear||{};
  function slot(name,item,matKeys,grpKeys){
    /* gear[k] 可以係一組或者多組（GLB 版肩甲同前臂護板掛唔同骨） */
    grpKeys.forEach(function(k){
      var g=r.gear[k];if(!g)return;
      (Array.isArray(g)?g:[g]).forEach(function(x){x.visible=!!item});
    });
    if(item)matKeys.forEach(function(k){
      if(r.gearMats[k])r.gearMats[k].color.setHex(item.color)});
  }
  slot("head",gear.head,["head"],["head"]);
  slot("body",gear.body,["body"],["body"]);
  slot("arm",gear.arm,["armL","armR"],["armL","armR"]);
  slot("foot",gear.foot,["footL","footR"],["footL","footR"]);
  var w=gear.weapon;
  /* 劍刃跟 palette 顯示：光劍常駐劍刃，換手炮收起（程序/GLB 共用） */
  var isSaber=!!(w&&w.weaponType==="saber");
  if(r.hilt)r.hilt.visible=isSaber;
  if(r.blade)r.blade.visible=isSaber;
  if(r.bladeCore)r.bladeCore.visible=isSaber;
  if(r.bladeGlow)r.bladeGlow.visible=isSaber;
  if(r.buster&&!r.isGlb)r.buster.visible=!isSaber;
  if(isSaber){r.blade.material.color.setHex(w.color);
    if(r.bladeGlow)r.bladeGlow.material.color.setHex(w.color)}
  if(w&&w.weaponType==="buster")r.busterRing.material.color.setHex(w.color);
}

export function buildMelee(){ /* red saw-blade trooper */
  var g=new THREE.Group(),refs={};
  function leg(s){var hip=new THREE.Group();hip.position.set(.3*s,.95,0);g.add(hip);
    part(hip,cyl(.2,.16,.5,10),0x5a2b3a,0,-.25,0);part(hip,box(.4,.28,.7),0xb82e3e,0,-.82,.1);return hip}
  refs.legL=leg(-1);refs.legR=leg(1);
  var torso=new THREE.Group();torso.position.y=.95;g.add(torso);refs.torso=torso;
  part(torso,box(.95,.85,.62),0xd63a2e,0,.62,0);
  part(torso,box(.7,.45,.12),0xff8a3d,0,.66,.34);
  part(torso,sph(.17,12,10),YELLOW,0,.68,.42,{mat:glowMat(0xffd83d,.95),outline:false,shadow:false});
  var head=new THREE.Group();head.position.y=1.32;torso.add(head);refs.head=head;
  part(head,box(.62,.55,.58),0x8c2434,0,.1,0);
  part(head,box(.5,.14,.06),RED,0,.16,.31,{mat:glowMat(0xff2038,1),outline:false,shadow:false}); /* visor eye */
  part(head,cone(.13,.55,8),0xffd83d,0,.62,0);                    /* horn */
  function arm(s){var sh=new THREE.Group();sh.position.set(.62*s,.92,0);torso.add(sh);
    part(sh,sph(.3,14,10),0xb82e3e,0,0,0);part(sh,cyl(.15,.13,.55,10),0x5a2b3a,0,-.38,0);
    var saw=new THREE.Group();saw.position.y=-.78;sh.add(saw);
    part(saw,cyl(.42,.42,.09,18),0xd9e6f2,0,0,0,{rz:Math.PI/2});
    for(var i=0;i<8;i++){var a=i/8*Math.PI*2;part(saw,cone(.11,.24,6),0xd9e6f2,0,Math.cos(a)*.46,Math.sin(a)*.46,{rx:-a+Math.PI/2,outline:false})}
    return {sh:sh,saw:saw}}
  var aL=arm(-1),aR=arm(1);refs.armL=aL.sh;refs.armR=aR.sh;refs.sawL=aL.saw;refs.sawR=aR.saw;
  return {grp:g,refs:refs};
}
export function buildFlyer(){ /* yellow bee drone */
  var g=new THREE.Group(),refs={};
  part(g,sph(.62,18,14),0xffc21e,0,0,0,{sz:1.15});
  part(g,cyl(.64,.64,.34,18),0x22242e,0,0,-.1,{rx:Math.PI/2});    /* stripe */
  part(g,sph(.4,16,12),0xffe45e,0,.08,.5);
  part(g,sph(.13,10,8),RED,-.17,.18,.82,{mat:glowMat(0xff2038,1),outline:false,shadow:false});
  part(g,sph(.13,10,8),RED,.17,.18,.82,{mat:glowMat(0xff2038,1),outline:false,shadow:false});
  part(g,cone(.14,.5,10),0x22242e,0,-.05,-.95,{rx:-Math.PI/2});   /* stinger */
  part(g,cyl(.16,.2,.6,12),0x33415e,0,-.55,.35,{rx:.5});          /* gun */
  refs.muzzle=new THREE.Object3D();refs.muzzle.position.set(0,-.75,.55);g.add(refs.muzzle);
  function wing(s){var w=new THREE.Group();w.position.set(.4*s,.5,-.1);g.add(w);
    var m=part(w,sph(.62,14,10),0xbfeaff,.55*s,0,0,{mat:new THREE.MeshBasicMaterial({color:0xbfeaff,transparent:true,opacity:.55,side:THREE.DoubleSide,depthWrite:false}),outline:false,shadow:false});
    m.scale.set(1.25,.1,.55);return w}
  refs.wingL=wing(-1);refs.wingR=wing(1);
  part(g,cyl(.05,.05,.5,6),0x22242e,-.2,.75,.3,{rz:.4,outline:false});
  part(g,sph(.11,10,8),RED,-.32,1.0,.3,{mat:glowMat(0xff2038,.95),outline:false,shadow:false});
  return {grp:g,refs:refs};
}
export function buildHeavy(){ /* bulky turtle-turret walker */
  var g=new THREE.Group(),refs={};
  function leg(sx,sz){var hip=new THREE.Group();hip.position.set(.75*sx,.85,.62*sz);g.add(hip);
    part(hip,cyl(.3,.36,.85,12),0x3a5a4a,0,-.42,0);part(hip,box(.62,.3,.85),0x2c463a,0,-.82,.08);return hip}
  refs.legFL=leg(-1,1);refs.legFR=leg(1,1);refs.legBL=leg(-1,-1);refs.legBR=leg(1,-1);
  var body=new THREE.Group();body.position.y=.9;g.add(body);refs.torso=body;
  part(body,sph(1.25,20,14),0x2e9e6b,0,.55,0,{sy:.72,sz:1.12});   /* shell */
  part(body,sph(1.0,18,12),0x1f7a4d,0,.78,-.1,{sy:.6,sz:1.05});
  for(var i=0;i<5;i++){var a=i/5*Math.PI*2;part(body,cone(.2,.5,8),0xffd83d,Math.cos(a)*.8,1.25,Math.sin(a)*.85)}
  var turret=new THREE.Group();turret.position.set(0,1.35,.35);body.add(turret);refs.turret=turret;
  part(turret,box(.95,.6,.95),0x5a4a8a,0,.2,0);
  part(turret,sph(.2,12,10),RED,0,.32,.5,{mat:glowMat(0xff2038,1),outline:false,shadow:false});
  part(turret,cyl(.17,.21,1.25,12),0x33415e,-.3,.28,.85,{rx:Math.PI/2});
  part(turret,cyl(.17,.21,1.25,12),0x33415e,.3,.28,.85,{rx:Math.PI/2});
  refs.muzzle=new THREE.Object3D();refs.muzzle.position.set(0,.28,1.55);turret.add(refs.muzzle);
  part(body,box(.8,.5,.3),0xff8a3d,-1.15,.45,.5,{rz:.3});
  part(body,box(.8,.5,.3),0xff8a3d,1.15,.45,.5,{rz:-.3});
  return {grp:g,refs:refs};
}
export function buildBoss(variant){ /* giant rogue machine; variant 揀配色/配件，骨架共用 */
  var g=new THREE.Group(),refs={};
  var furnace=variant==="furnace";
  /* 預設冰原企鵝配色；furnace = 熔爐雄獅橙紅配色 + 鬃毛配件 */
  var NAVY=furnace?0x84381c:0x1d3f7e,ICE=furnace?0xffa63d:0x8fe8ff;
  var BELLY=furnace?0xfff0d6:WHITE,CORE=furnace?0xff7b1e:0x19c8ff;
  var FEET=furnace?0x8c2b1e:0xff8a1e,SCARF=furnace?0x3a2a4a:RED;
  var CANNON=furnace?0x4a2c22:0x33507e;
  function foot(s){var f=new THREE.Group();f.position.set(.85*s,.12,.25);g.add(f);
    part(f,box(.95,.28,1.55),FEET,0,0,.3);return f}
  refs.footL=foot(-1);refs.footR=foot(1);
  var body=new THREE.Group();body.position.y=.2;g.add(body);refs.torso=body;
  part(body,sph(1.85,26,20),NAVY,0,2.15,0,{sy:1.18,sz:.95});      /* round body */
  part(body,sph(1.42,24,18),BELLY,0,1.95,.62,{sy:1.22,sz:.72});   /* white belly */
  part(body,sph(.5,14,10),ICE,0,2.35,1.52,{mat:glowMat(ICE,.9),outline:false,shadow:false}); /* ice core */
  part(body,new THREE.OctahedronGeometry(.34),CORE,0,2.35,1.62,{emissive:furnace?0x662200:0x004466});
  /* head merged into body top */
  var head=new THREE.Group();head.position.set(0,4.05,.25);body.add(head);refs.head=head;
  part(head,sph(.95,22,16),NAVY,0,0,0);
  part(head,sph(.72,20,14),BELLY,0,-.14,.38,{sy:.9});
  part(head,cone(.34,.85,12),0xff8a1e,0,-.22,.95,{rx:Math.PI/2}); /* beak */
  var eyeL=part(head,sph(.15,12,10),RED,-.34,.22,.78,{mat:glowMat(0xff2038,1),outline:false,shadow:false});
  var eyeR=part(head,sph(.15,12,10),RED,.34,.22,.78,{mat:glowMat(0xff2038,1),outline:false,shadow:false});
  refs.eyeL=eyeL;refs.eyeR=eyeR;
  part(head,box(.42,.12,.08),0x0a0a18,-.36,.48,.8,{rz:-.5,outline:false}); /* angry brows */
  part(head,box(.42,.12,.08),0x0a0a18,.36,.48,.8,{rz:.5,outline:false});
  for(var i=-2;i<=2;i++)part(head,cone(.2,.95-Math.abs(i)*.16,6),ICE,i*.34,.95,-.05,{rz:-i*.22,emissive:furnace?0x552200:0x114455}); /* ice crown / flame mane top */
  if(furnace){ /* 熔爐雄獅鬃毛：頭後一圈橙紅尖錐 + 圓耳 */
    for(var mi=0;mi<10;mi++){var ma=mi/10*Math.PI*2;
      part(head,cone(.36,1.2,6),mi%2?0xff7b1e:0xd63a1e,Math.cos(ma)*1.02,Math.sin(ma)*1.02,-.32,
        {rz:ma-Math.PI/2,emissive:0x441100,outline:false})}
    part(head,sph(.26,12,10),NAVY,-.62,.78,-.1);part(head,sph(.26,12,10),NAVY,.62,.78,-.1);
    part(head,sph(.14,10,8),0xffa63d,-.62,.78,.08,{outline:false});part(head,sph(.14,10,8),0xffa63d,.62,.78,.08,{outline:false});
  }
  part(head,cyl(.98,.98,.34,20),SCARF,0,-.82,-.05);               /* scarf ring */
  part(head,box(.5,1.15,.14),SCARF,.72,-1.5,-.45,{rz:.25,rx:.3}); /* scarf tail */
  /* flippers */
  function flipper(s){var sh=new THREE.Group();sh.position.set(1.72*s,3.15,0);body.add(sh);
    part(sh,sph(.62,16,12),NAVY,.42*s,-.75,0,{sx:.55,sy:1.65,sz:.95});
    part(sh,box(.3,.7,.55),ICE,.55*s,-1.95,.1,{rz:.2*s});          /* ice claw */
    return sh}
  refs.armL=flipper(-1);refs.armR=flipper(1);
  /* shoulder ice cannons */
  [-1,1].forEach(function(s){
    var cn=new THREE.Group();cn.position.set(1.55*s,3.95,-.35);body.add(cn);
    part(cn,box(.75,.75,1.1),CANNON,0,0,0);
    part(cn,cyl(.26,.32,.95,12),ICE,0,.05,.85,{rx:Math.PI/2,emissive:furnace?0x552200:0x114455});
  });
  part(body,cone(.55,1.3,10),NAVY,0,1.0,-1.7,{rx:-.9});           /* tail */
  g.traverse(function(m){if(m.isMesh)m.castShadow=true});
  return {grp:g,refs:refs};
}
