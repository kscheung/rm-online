// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { ARENA, obstacles } from './arena';
import { SFX, noiseS, tone } from './audio';
import { damagePlayer } from './damage';
import { ENEMY_DEF } from './data';
import { fireProjectile, screenFlash, spawnParticles, spawnShockwave, telegraph } from './fx';
import { G, P } from './state';
import { $, angDiff, clamp, lerp, rand } from './util';

/* ================= ENEMY AI ================= */
export function enemyShoot(e,speed,dmg,color,spread,heightOff){
  var sx=e.x,sy=e.y+(heightOff||e.height*.6),sz=e.z;
  var tx=P.x,ty=P.y+1.35,tz=P.z;
  var dx=tx-sx,dy=ty-sy,dz=tz-sz,l=Math.hypot(dx,dy,dz)||1;
  var a=Math.atan2(dx,dz)+(spread||0),hl=Math.hypot(dx,dz)||1;
  fireProjectile({friendly:false,kind:"plasma",x:sx,y:sy,z:sz,
    vx:Math.sin(a)*speed*(hl/l),vy:dy/l*speed,vz:Math.cos(a)*speed*(hl/l),
    dmg:dmg,r:.62,scale:1.05,color:color,coreColor:0xffffff,life:3.4});
  tone(620,240,.14,"square",.05);
}
export function moveEnemy(e,dx,dz,dt){
  e.x+=dx*dt;e.z+=dz*dt;
  /* 敵人鎖喺自己區塊（e.bounds 由 level.ts 生成時設定），
     唔會穿閘/走去其他區卡死；冇 bounds 先用舊 arena 邊界 */
  if(e.bounds){
    var bp=e.bounds.clamp(e.x,e.z,1.3);e.x=bp.x;e.z=bp.z;
  }else{
    e.x=clamp(e.x,-ARENA+1,ARENA-1);e.z=clamp(e.z,-ARENA+1,ARENA-1);
  }
  obstacles.forEach(function(o){
    var ddx=e.x-o.x,ddz=e.z-o.z,d=Math.hypot(ddx,ddz),min=o.r+e.r*.7;
    if(d<min&&d>.01&&e.type!=="flyer"){e.x=o.x+ddx/d*min;e.z=o.z+ddz/d*min}
  });
}
export function updateEnemy(e,dt){
  if(e.spawnT>0){e.spawnT-=dt;var s=clamp(1-e.spawnT/.55,0,1);
    e.grp.scale.setScalar(Math.max(.01,s));e.grp.position.set(e.x,e.y,e.z);return}
  e.grp.scale.setScalar(1);
  if(e.flashT>0){e.flashT-=dt}
  var slowF=e.slowT>0?.45:1;if(e.slowT>0)e.slowT-=dt;
  var ddt=dt*slowF;
  var dx=P.x-e.x,dz=P.z-e.z,dist=Math.hypot(dx,dz)||.001;
  var toPlayer=Math.atan2(dx,dz);
  e.phase+=ddt*7;
  var refs=e.refs;

  if(e.type==="melee"){
    if(e.state==="chase"){
      e.ry+=angDiff(toPlayer,e.ry)*Math.min(1,ddt*8);
      if(dist>1.9)moveEnemy(e,Math.sin(e.ry)*4.6*slowF,Math.cos(e.ry)*4.6*slowF,dt);
      refs.legL.rotation.x=Math.sin(e.phase)*.75;refs.legR.rotation.x=-Math.sin(e.phase)*.75;
      refs.armL.rotation.x=-Math.sin(e.phase)*.6-.4;refs.armR.rotation.x=Math.sin(e.phase)*.6-.4;
      refs.sawL.rotation.x+=ddt*22;refs.sawR.rotation.x-=ddt*22;
      e.atkCd-=ddt;
      if(dist<2.5&&e.atkCd<=0){e.state="windup";e.stateT=.45}
    }else if(e.state==="windup"){
      e.stateT-=ddt;refs.armR.rotation.x=lerp(refs.armR.rotation.x,-2.6,ddt*10);
      refs.sawR.rotation.x+=ddt*34;
      if(e.stateT<=0){e.state="swipe";e.stateT=.3;
        if(dist<3.1)damagePlayer(ENEMY_DEF.melee.dmg,e.x,e.z);
        noiseS(.18,.12,4200)}
    }else{ /* swipe recover */
      e.stateT-=ddt;refs.armR.rotation.x=lerp(refs.armR.rotation.x,.9,ddt*16);
      if(e.stateT<=0){e.state="chase";e.atkCd=rand(.9,1.5)}
    }
    e.y=0;
  }
  else if(e.type==="flyer"){
    var want=10.5,radial=dist>want+1.5?1:dist<want-2?-1:0;
    var tx=Math.cos(toPlayer)*e.strafeDir,tz=-Math.sin(toPlayer)*e.strafeDir;
    moveEnemy(e,(Math.sin(toPlayer)*radial+tx*.75)*4.3*slowF,(Math.cos(toPlayer)*radial+tz*.75)*4.3*slowF,dt);
    if(Math.random()<ddt*.12)e.strafeDir*=-1;
    e.ry+=angDiff(toPlayer,e.ry)*Math.min(1,ddt*6);
    e.y=e.baseY+Math.sin(e.phase*.85)*.45;
    refs.wingL.rotation.z=.55+Math.sin(e.phase*4.2)*.75;
    refs.wingR.rotation.z=-.55-Math.sin(e.phase*4.2)*.75;
    e.atkCd-=ddt;
    if(e.atkCd<=0&&dist<24){e.atkCd=rand(1.9,2.7);
      enemyShoot(e,13.5,ENEMY_DEF.flyer.dmg,0xff4757,rand(-.05,.05),-.5);
      spawnParticles(e.x,e.y-.6,e.z,6,0xff4757,2.5,.3,.9,0,0)}
  }
  else if(e.type==="heavy"){
    e.ry+=angDiff(toPlayer,e.ry)*Math.min(1,ddt*2.2);
    if(dist>11)moveEnemy(e,Math.sin(e.ry)*1.75*slowF,Math.cos(e.ry)*1.75*slowF,dt);
    var sw=Math.sin(e.phase*.55)*.4;
    refs.legFL.rotation.x=sw;refs.legBR.rotation.x=sw;refs.legFR.rotation.x=-sw;refs.legBL.rotation.x=-sw;
    refs.turret.rotation.y=angDiff(toPlayer,e.ry);
    e.atkCd-=ddt;
    if(e.state==="chase"&&e.atkCd<=0&&dist<26){e.state="volley";e.stateT=0;e.volley=3}
    if(e.state==="volley"){
      e.stateT-=ddt;
      if(e.stateT<=0&&e.volley>0){e.volley--;e.stateT=.34;
        enemyShoot(e,12.5,ENEMY_DEF.heavy.dmg,0xff8a3d,rand(-.04,.04),2.4);
        spawnParticles(e.x,e.y+2.6,e.z,10,0xff8a3d,3,.35,1.1,2,1);
        G.shake=Math.max(G.shake,.06)}
      if(e.volley<=0){e.state="chase";e.atkCd=rand(2.4,3.4)}
    }
    e.y=0;
  }
  else if(e.type==="boss")updateBoss(e,dt,ddt,dist,toPlayer,slowF);

  /* separation from player (no overlap camping) */
  if(e.type!=="flyer"&&dist<e.r+.75&&e.state!=="slide"){
    var push=(e.r+.75-dist);
    P.x+=dx/dist*push*.6;P.z+=dz/dist*push*.6;
  }
  /* flash / slow tint */
  var flash=e.flashT>0;
  for(var i=0;i<e.mats.length;i++){
    if(flash)e.mats[i].emissive.setHex(0xffffff);
    else if(e.slowT>0)e.mats[i].emissive.setHex(0x1a4a66);
    else e.mats[i].emissive.setHex(0x000000);
  }
  e.grp.position.set(e.x,e.y,e.z);
  e.grp.rotation.y=e.ry;
}
export function updateBoss(e,dt,ddt,dist,toPlayer,slowF){
  var refs=e.refs,spd=e.enraged?1.45:1;
  var dm=e.dmgMult||1; /* 任務層攻擊倍率（quest.boss.stats.dmgMult） */
  var fxC=e.variant==="furnace"?0xffa63d:0x8fe8ff; /* 冰原冰藍 / 熔爐橙 */
  function bdmg(n){return Math.round(n*dm)}
  e.stateT-=ddt*spd;
  refs.armL.rotation.z=.25+Math.sin(e.phase*.7)*.14;
  refs.armR.rotation.z=-.25-Math.sin(e.phase*.7)*.14;
  refs.torso.rotation.x=lerp(refs.torso.rotation.x,0,ddt*4);
  e.grp.rotation.x=0;
  if(e.state==="chase"){
    e.ry+=angDiff(toPlayer,e.ry)*Math.min(1,ddt*3.2);
    if(dist>5.5)moveEnemy(e,Math.sin(e.ry)*(e.speed||3.2)*spd*slowF,Math.cos(e.ry)*(e.speed||3.2)*spd*slowF,dt);
    var wob=Math.sin(e.phase*.9)*.09;
    refs.torso.rotation.z=wob;
    refs.footL.position.z=.25+Math.sin(e.phase*.9)*.4;
    refs.footR.position.z=.25-Math.sin(e.phase*.9)*.4;
    e.atkCd-=ddt*spd;
    if(e.atkCd<=0){
      var pick=Math.random();
      if(dist>13&&pick<.55){e.state="slideTele";e.stateT=.75}
      else if(dist<8&&pick<.6){e.state="jumpTele";e.stateT=.55}
      else{e.state="iceTele";e.stateT=.6;e.volley=e.enraged?2:1}
    }
  }
  else if(e.state==="slideTele"){
    e.ry+=angDiff(toPlayer,e.ry)*Math.min(1,ddt*5);
    refs.torso.rotation.x=.42;refs.armL.rotation.x=-.9;refs.armR.rotation.x=-.9;
    telegraph.visible=true;
    telegraph.position.set(e.x+Math.sin(e.ry)*13,.05,e.z+Math.cos(e.ry)*13);
    /* local +Y (26-long axis) maps to -Z when laid flat, so yaw ry+PI puts the
       long axis exactly along the slide direction (sin ry, cos ry) */
    telegraph.rotation.y=e.ry+Math.PI;
    telegraph.material.opacity=.28+Math.abs(Math.sin(G.time*16))*.3;
    if(e.stateT<=0){e.state="slide";e.stateT=1.15;telegraph.visible=false;
      e.slideDx=Math.sin(e.ry);e.slideDz=Math.cos(e.ry);
      SFX.dash();noiseS(.6,.2,700)}
  }
  else if(e.state==="slide"){
    refs.torso.rotation.x=.95;refs.armL.rotation.x=.8;refs.armR.rotation.x=.8;
    moveEnemy(e,e.slideDx*19*spd,e.slideDz*19*spd,dt);
    spawnParticles(e.x,.4,e.z,4,fxC,4,.5,1.3,6,3);
    if(dist<3.4)damagePlayer(bdmg(22),e.x-e.slideDx*2,e.z-e.slideDz*2);
    if(e.stateT<=0||(e.bounds&&!e.bounds.contains(e.x,e.z,.4))||(!e.bounds&&(Math.abs(e.x)>ARENA-2.2||Math.abs(e.z)>ARENA-2.2))){
      e.state="recover";e.stateT=e.enraged?.7:1.05;G.shake=Math.max(G.shake,.3);SFX.boom(false);
      spawnParticles(e.x,1,e.z,30,fxC,6,.6,1.4,8,3)}
  }
  else if(e.state==="iceTele"){
    e.ry+=angDiff(toPlayer,e.ry)*Math.min(1,ddt*4);
    refs.armL.rotation.x=lerp(refs.armL.rotation.x,-2.7,ddt*8);
    refs.armR.rotation.x=lerp(refs.armR.rotation.x,-2.7,ddt*8);
    if(e.stateT<=0){
      e.state="iceFire";e.stateT=.55;
      var n=e.enraged?13:9;
      for(var i=0;i<n;i++){
        var a=e.ry+(i/(n-1)-.5)*1.5,sp=17;
        fireProjectile({friendly:false,kind:"ice",x:e.x+Math.sin(e.ry)*1.6,y:3.1,z:e.z+Math.cos(e.ry)*1.6,
          vx:Math.sin(a)*sp,vy:rand(-.4,.8),vz:Math.cos(a)*sp,
          dmg:bdmg(11),r:.7,scale:1.5,life:2.6,color:fxC});
      }
      SFX.ice();spawnParticles(e.x,3.4,e.z,34,fxC,6,.55,1.2,3,2);
    }
  }
  else if(e.state==="iceFire"){
    refs.armL.rotation.x=lerp(refs.armL.rotation.x,.6,ddt*12);
    refs.armR.rotation.x=lerp(refs.armR.rotation.x,.6,ddt*12);
    if(e.stateT<=0){
      e.volley--;
      if(e.volley>0){e.state="iceTele";e.stateT=.45}
      else{e.state="chase";e.atkCd=e.enraged?rand(.7,1.2):rand(1.4,2.2)}
    }
  }
  else if(e.state==="jumpTele"){
    refs.torso.rotation.x=.3;e.grp.scale.y=.86;
    if(e.stateT<=0){e.state="jump";e.stateT=.78;e.grp.scale.y=1;
      e.jumpFromX=e.x;e.jumpFromZ=e.z;
      var jt=e.bounds?e.bounds.clamp(P.x+rand(-1,1),P.z+rand(-1,1),2.4)
        :{x:clamp(P.x+rand(-1,1),-ARENA+3,ARENA-3),z:clamp(P.z+rand(-1,1),-ARENA+3,ARENA-3)};
      e.jumpToX=jt.x;e.jumpToZ=jt.z;
      e.ry=Math.atan2(e.jumpToX-e.x,e.jumpToZ-e.z);
      SFX.jump();tone(180,420,.4,"sine",.12)}
  }
  else if(e.state==="jump"){
    var t=1-Math.max(0,e.stateT)/.78;
    e.x=lerp(e.jumpFromX,e.jumpToX,t);e.z=lerp(e.jumpFromZ,e.jumpToZ,t);
    e.y=Math.sin(t*Math.PI)*6.5;
    refs.armL.rotation.x=-2.9;refs.armR.rotation.x=-2.9;refs.torso.rotation.x=.25;
    if(e.stateT<=0){
      e.y=0;e.state="recover";e.stateT=e.enraged?.85:1.25;
      spawnShockwave(e.x,e.z,e.enraged?13:11,bdmg(20),fxC);
      spawnParticles(e.x,.6,e.z,70,fxC,10,.8,1.7,9,5);
      spawnParticles(e.x,.6,e.z,36,0xffffff,7,.6,1.3,7,4);
      SFX.boom(true);G.shake=Math.max(G.shake,.6);screenFlash(.2);
      if(Math.hypot(P.x-e.x,P.z-e.z)<3.6)damagePlayer(bdmg(24),e.x,e.z);
    }
  }
  else if(e.state==="recover"){
    refs.torso.rotation.x=.22;refs.armL.rotation.x=.5;refs.armR.rotation.x=.5;
    if(Math.random()<ddt*6)spawnParticles(e.x+rand(-1.4,1.4),3.6,e.z+rand(-1.4,1.4),3,0xffd83d,2.5,.4,1,2,1);
    if(e.stateT<=0){e.state="chase";e.atkCd=e.enraged?rand(.5,1):rand(1.1,1.9)}
  }
  if(e.state!=="jump")e.y=0;
  /* boss bar 由 hud.frameHUD 逐幀平滑顯示，唔喺度直接寫 transform */
}

