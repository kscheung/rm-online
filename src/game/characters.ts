// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import * as THREE from 'three';
import { BLUE, CYAN, DBLUE, RED, SKIN, WHITE, YELLOW } from './data';
import { box, cone, cyl, glowMat, part, sph } from './scene';

/* ================= CHARACTER FACTORIES (procedural, original) ================= */
export function buildHunter(){
  var g=new THREE.Group();var refs={};
  /* legs: pivot groups at hips */
  function leg(side){
    var hip=new THREE.Group();hip.position.set(.27*side,1.02,0);g.add(hip);
    part(hip,cyl(.21,.18,.52,12),CYAN,0,-.26,0);                 /* thigh */
    part(hip,sph(.24,12,10),DBLUE,0,-.52,.02);                    /* knee */
    part(hip,cyl(.3,.24,.5,12),BLUE,0,-.76,0);                    /* shin armor */
    part(hip,box(.42,.3,.78),BLUE,0,-1.0,.14);                    /* big boot */
    part(hip,box(.44,.13,.82),WHITE,0,-1.13,.14);                 /* sole */
    return hip;
  }
  refs.legL=leg(-1);refs.legR=leg(1);
  /* torso */
  var torso=new THREE.Group();torso.position.y=1.02;g.add(torso);refs.torso=torso;
  part(torso,box(.78,.42,.5),DBLUE,0,.14,0);                      /* pelvis */
  part(torso,box(.86,.16,.54),YELLOW,0,.34,0);                    /* belt */
  part(torso,box(.62,.5,.44),WHITE,0,.66,0);                      /* abs */
  var chest=part(torso,box(1.06,.78,.66),BLUE,0,1.18,0);          /* chest armor */
  part(torso,box(.9,.5,.14),CYAN,0,1.24,.34);                     /* chest plate */
  part(torso,new THREE.OctahedronGeometry(.17),RED,0,1.3,.46,{emissive:0x660011}); /* core gem */
  part(torso,box(.7,.9,.3),DBLUE,0,1.1,-.48);                     /* backpack */
  part(torso,cyl(.13,.13,.7,10),CYAN,-.24,1.72,-.48,{mat:glowMat(CYAN,.85),outline:false,shadow:false});
  part(torso,cyl(.13,.13,.7,10),CYAN,.24,1.72,-.48,{mat:glowMat(CYAN,.85),outline:false,shadow:false});
  /* head + helmet */
  var head=new THREE.Group();head.position.y=1.86;torso.add(head);refs.head=head;
  part(head,sph(.4,20,16),SKIN,0,.08,.03);                        /* face */
  part(head,sph(.46,20,14),BLUE,0,.2,-.04,{sy:.92});              /* helmet shell */
  part(head,box(.2,.62,.5),WHITE,0,.34,.1,{rx:-.25});             /* white crest stripe */
  part(head,new THREE.OctahedronGeometry(.16),RED,0,.34,.42,{emissive:0x770013}); /* forehead gem */
  part(head,cyl(.17,.17,.14,14),YELLOW,-.44,.1,0,{rz:Math.PI/2}); /* ear pods */
  part(head,cyl(.17,.17,.14,14),YELLOW,.44,.1,0,{rz:Math.PI/2});
  part(head,box(.13,.2,.05),0x14213d,-.15,.1,.4,{outline:false}); /* eyes */
  part(head,box(.13,.2,.05),0x14213d,.15,.1,.4,{outline:false});
  part(head,box(.2,.05,.05),0x9a5b3c,0,-.13,.4,{outline:false});  /* mouth */
  /* left arm + saber hilt */
  function arm(side){
    var sh=new THREE.Group();sh.position.set(.68*side,1.42,0);torso.add(sh);
    part(sh,sph(.34,16,12),BLUE,0,.02,0);                         /* shoulder pad */
    part(sh,cyl(.17,.15,.5,12),CYAN,0,-.36,0);
    var el=new THREE.Group();el.position.y=-.62;sh.add(el);
    part(el,cyl(.21,.18,.48,12),BLUE,0,-.22,0);                   /* forearm */
    return {sh:sh,el:el};
  }
  var aL=arm(-1);refs.armL=aL.sh;refs.elL=aL.el;
  part(aL.el,sph(.19,12,10),WHITE,0,-.52,0);                      /* fist */
  var hilt=new THREE.Group();hilt.position.set(0,-.55,.05);aL.el.add(hilt);refs.hilt=hilt;
  /* Hilt/blade parts below are built pointing +Z. Rotate the group +90deg about X
     (same trick as the Buster) so the blade axis lies along the forearm: pointing
     down past the fist when the arm hangs, and straight ahead when the arm is
     raised forward for a slash — instead of sticking out sideways from the wrist. */
  hilt.rotation.x=Math.PI/2;
  part(hilt,cyl(.07,.08,.34,10),0x33415e,0,0,0,{rx:Math.PI/2});
  var blade=part(hilt,cyl(.015,.075,1.55,8),0x51ff8a,0,0,.95,{rx:Math.PI/2,mat:glowMat(0x51ff8a,.92),outline:false,shadow:false});
  blade.visible=false;refs.blade=blade;
  var bladeCore=part(hilt,cyl(.008,.035,1.5,6),0xffffff,0,0,.93,{rx:Math.PI/2,mat:glowMat(0xffffff,.95),outline:false,shadow:false});
  bladeCore.visible=false;refs.bladeCore=bladeCore;
  /* right arm = Buster cannon */
  var aR=arm(1);refs.armR=aR.sh;refs.elR=aR.el;
  var buster=new THREE.Group();buster.position.set(0,-.5,0);aR.el.add(buster);refs.buster=buster;
  /* Barrel parts below are built pointing +Z. Rotate the group +90deg about X so
     the barrel axis lies along the forearm (-Y when the arm hangs). When aiming
     raises the arm -90deg, the two cancel and the barrel points straight ahead
     (+Z, character forward) instead of up at the sky. */
  buster.rotation.x=Math.PI/2;
  part(buster,cyl(.3,.36,.95,16),BLUE,0,-.1,.18,{rx:Math.PI/2});
  part(buster,cyl(.36,.36,.22,16),CYAN,0,-.1,.52,{rx:Math.PI/2});
  part(buster,cyl(.2,.2,.14,14),0x14213d,0,-.1,.68,{rx:Math.PI/2,outline:false});
  part(buster,box(.2,.18,.6),YELLOW,0,.24,.1);
  refs.muzzle=new THREE.Object3D();refs.muzzle.position.set(0,-.1,.8);buster.add(refs.muzzle);
  var orb=new THREE.Mesh(sph(.2,14,10),glowMat(0x9be9ff,.95));orb.visible=false;refs.muzzle.add(orb);refs.chargeOrb=orb;
  var orb2=new THREE.Mesh(sph(.32,14,10),glowMat(0x1e9bff,.4));orb2.visible=false;refs.muzzle.add(orb2);refs.chargeHalo=orb2;
  g.traverse(function(m){if(m.isMesh)m.castShadow=true});
  return {grp:g,refs:refs};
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
export function buildBoss(variant){ /* giant Maverick; variant 揀配色/配件，骨架共用 */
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
