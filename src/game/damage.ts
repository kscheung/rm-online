// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { SFX } from './audio';
import { lockRing, screenFlash, showBanner, spawnDmgNum, spawnParticles, spawnShockwave, telegraph } from './fx';
import { updateHUD } from './hud';
import { spawnDropFx } from './lobby';
import { rollConsumableDrop, rollDrop } from './save';
import { scene } from './scene';
import { G, P, currentQuest, enemies, hero } from './state';
import { $, clamp } from './util';

/* ================= DAMAGE ================= */
/* 入 ending（死亡/勝利嗰 2 秒）：準星/鎖定指示/蓄力球即刻收起。
   以前 body.playing 留到結算先除，準星同黃菱形喺死亡畫面照顯示，
   蓄力中死/贏蓄力球仲凍結喺炮口（updatePlayer 唔再行，冇人熄佢）。 */
function enterEnding(victory,timer){
  G.mode="ending";G.endTimer=timer;G.victory=victory;
  document.body.classList.remove("playing");
  P.charging=false;P.chargeT=0;P.chargeLv=0;
  hero.refs.chargeOrb.visible=false;hero.refs.chargeHalo.visible=false;
  lockRing.visible=false;$("lockmark").classList.add("hidden");
  var cross=$("cross");if(cross)cross.classList.remove("hot");
  G.lockTarget=null;
}
export function damageEnemy(e,dmg,kind,ja){
  if(!e.alive||e.spawnT>0)return;
  var weak=false;
  if(kind!=="boom")dmg*=P.atkMult; /* 裝備攻擊加成（爆桶唔計） */
  var bossDef=currentQuest().boss; /* 弱點 / 抗性倍率嚟自任務定義 */
  if(e.type==="boss"&&kind===bossDef.weakKind){dmg*=bossDef.weakMult;weak=true}
  if(e.type==="boss"&&kind===bossDef.resistKind)dmg*=bossDef.resistMult;
  dmg=Math.round(dmg);
  e.hp-=dmg;e.flashT=.12;
  if(kind==="buster"||kind==="saber")P.we=clamp(P.we+(kind==="saber"?2:5),0,P.maxWe);
  var cls=weak?"weak":kind==="ice"?"ice":ja?"crit":"";
  spawnDmgNum(e.x,e.y+e.height+.5,e.z,(weak?"WEAK! ":"")+dmg,cls,weak?30:ja?27:21);
  spawnParticles(e.x,e.y+e.height*.6,e.z,weak?26:12,
    kind==="ice"?0x8fe8ff:kind==="elec"?0xffe45e:0xffc21e,5.5,.45,1.1,7,2);
  SFX.hit();
  if(e.hp<=0)killEnemy(e);
  else if(e.type==="boss"&&!e.enraged&&e.hp<e.maxHp*.5){
    e.enraged=true;showBanner("ENRAGE!!",currentQuest().boss.enrageSub,true,1600);
    SFX.warn();spawnParticles(e.x,3,e.z,60,0xff4757,8,.8,1.4,4,4);G.shake=Math.max(G.shake,.4);
    e.refs.eyeL.material.color.setHex(0xff8800);e.refs.eyeR.material.color.setHex(0xff8800);
  }
  updateHUD();
}
export function killEnemy(e){
  e.alive=false;G.kills++;
  var big=e.type==="boss"||e.type==="heavy";
  spawnParticles(e.x,e.y+e.height*.5,e.z,big?90:42,0xff8a3d,big?10:7,.9,big?1.8:1.3,8,4);
  spawnParticles(e.x,e.y+e.height*.5,e.z,big?50:24,0xffd83d,6,.7,1.2,5,3);
  spawnParticles(e.x,e.y+e.height*.5,e.z,26,0x8fa9c4,5,1,1.4,10,4);
  SFX.boom(big);G.shake=Math.max(G.shake,big?.55:.25);screenFlash(big?.4:.15);
  scene.remove(e.grp);
  if(G.lockTarget===e)G.lockTarget=null;
  var drop=rollDrop(e.type,currentQuest());
  if(drop){G.drops.push(drop);spawnDropFx(e.x,e.y,e.z,drop)}
  var cdrop=rollConsumableDrop(e.type,currentQuest());
  if(cdrop){G.drops.push(cdrop);spawnDropFx(e.x+.9,e.y,e.z+.6,cdrop)}
  if(e.type==="boss"){
    telegraph.visible=false;
    showBanner("ROGUE UNIT DOWN!!","討伐成功",false,2400);
    enterEnding(true,2.2);
    spawnShockwave(e.x,e.z,16,0,0xffd83d);
  }
  updateHUD();
}
export function damageBarrel(b,dmg){
  if(!b.alive)return;b.hp-=dmg;
  if(b.hp<=0){b.alive=false;scene.remove(b.grp);
    spawnParticles(b.x,1.2,b.z,70,0xff7b3d,10,.85,1.7,8,5);
    spawnParticles(b.x,1.2,b.z,36,0xffd83d,7,.6,1.3,4,3);
    SFX.boom(false);G.shake=Math.max(G.shake,.4);screenFlash(.22);
    enemies.forEach(function(e){if(e.alive&&Math.hypot(e.x-b.x,e.z-b.z)<6.5)damageEnemy(e,65,"boom",false)});
    if(Math.hypot(P.x-b.x,P.z-b.z)<4.6)damagePlayer(16,b.x,b.z);
  }
}
export function damagePlayer(dmg,fromX,fromZ){
  if(P.dead||P.iframes>0||G.mode!=="playing")return;
  dmg=Math.max(1,Math.round(dmg-P.def)); /* 裝甲防禦減傷，最少 1 */
  /* 測試模式：唔扣 HP、唔會死；受傷動作/閃爍/擊退照播，方便睇動作 */
  if(!G.testMode)P.hp-=dmg;
  P.iframes=.75;P.hurtT=.4;P.charging=false;P.chargeT=0;
  var dx=P.x-fromX,dz=P.z-fromZ,l=Math.hypot(dx,dz)||1;
  P.vx+=dx/l*7;P.vz+=dz/l*7;
  spawnDmgNum(P.x,P.y+3,P.z,G.testMode?"TEST -"+dmg:"-"+dmg,"hurt",24);
  spawnParticles(P.x,P.y+1.5,P.z,18,0xff4757,5,.5,1.1,7,2);
  SFX.hurt();G.shake=Math.max(G.shake,.35);
  var hv=$("hurtvin");hv.style.transition="none";hv.style.opacity=.9;
  requestAnimationFrame(function(){hv.style.transition="opacity .55s";hv.style.opacity=0});
  if(!G.testMode&&P.hp<=0){P.hp=0;P.dead=true;enterEnding(false,2.0);
    spawnParticles(P.x,1.5,P.z,80,0x19c8ff,8,1,1.5,7,4);SFX.boom(true);screenFlash(.5);
    showBanner("HUNTER DOWN","裝甲損毀…",true,2200);
  }
  updateHUD(true);
}

