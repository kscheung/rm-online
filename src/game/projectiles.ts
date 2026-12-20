// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { ARENA, barrels, obstacles } from './arena';
import { damageBarrel, damageEnemy, damagePlayer } from './damage';
import { projectiles, spawnParticles, wavesFx } from './fx';
import { P, enemies } from './state';
import { LEVEL, gateBlocksProjectile, pointInLevel } from './level';
import { clamp, lerp } from './util';

/* ================= PROJECTILES / WAVES FX ================= */
/* 投射物段對關卡牆盒：準星瞄準點停喺牆面，子彈都要停喺牆面。
   以前只靠 pointInLevel 判出界，兩區之間嘅內牆（footprint 兩邊
   都係關卡範圍）子彈會穿牆打中牆後敵人，隔牆預清下一區。
   起點已喺盒入面（貼牆炮口入咗牆盒）就唔擋，俾佢出返嚟，
   免貼牆平行射擊無故即死。pad 細少少，唔好未到牆面就爆。 */
function segmentHitsWall(x0,y0,z0,x1,y1,z1,b,pad){
  var lo=[b[0]-pad,b[1]-pad,b[2]-pad],hi=[b[3]+pad,b[4]+pad,b[5]+pad];
  var o=[x0,y0,z0],d=[x1-x0,y1-y0,z1-z0];
  if(o[0]>lo[0]&&o[0]<hi[0]&&o[1]>lo[1]&&o[1]<hi[1]&&o[2]>lo[2]&&o[2]<hi[2])
    return false;
  var tmin=0,tmax=1;
  for(var i=0;i<3;i++){
    if(Math.abs(d[i])<1e-9){if(o[i]<lo[i]||o[i]>hi[i])return false}
    else{
      var t1=(lo[i]-o[i])/d[i],t2=(hi[i]-o[i])/d[i];
      if(t1>t2){var tmp=t1;t1=t2;t2=tmp}
      if(t1>tmin)tmin=t1;if(t2<tmax)tmax=t2;
      if(tmin>tmax)return false;
    }
  }
  return true;
}
export function updateProjectiles(dt){
  projectiles.forEach(function(p){
    if(!p.alive)return;
    p.life-=dt;if(p.life<=0){p.alive=false;p.grp.visible=false;return}
    if(p.homing&&p.target&&p.target.alive){
      var tx=p.target.x-p.x,ty=p.target.y+p.target.height*.55-p.y,tz=p.target.z-p.z;
      var tl=Math.hypot(tx,ty,tz)||1,sp=Math.hypot(p.vx,p.vy,p.vz);
      var k=Math.min(1,p.homing*dt);
      p.vx=lerp(p.vx,tx/tl*sp,k);p.vy=lerp(p.vy,ty/tl*sp,k);p.vz=lerp(p.vz,tz/tl*sp,k);
    }
    if(p.kind==="ice")p.vy-=2.2*dt;
    var prevX=p.x,prevY=p.y,prevZ=p.z;
    p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;
    /* 未開閘擋投射物，唔可以隔閘打下一區 */
    if(gateBlocksProjectile(prevX,prevZ,p.x,p.z,p.y)){
      spawnParticles(p.x,p.y,p.z,10,0xff6b81,4,.4,1,6,2);
      p.alive=false;p.grp.visible=false;return}
    /* 關卡牆擋投射物（同準星瞄準點一致，唔穿內牆） */
    if(LEVEL.active){
      var hitWall=false;
      for(var wi=0;wi<LEVEL.wallBoxes.length;wi++){
        if(segmentHitsWall(prevX,prevY,prevZ,p.x,p.y,p.z,
            LEVEL.wallBoxes[wi],.1)){hitWall=true;break}
      }
      if(hitWall){
        spawnParticles(p.x,p.y,p.z,10,0xffc21e,4,.4,1,6,2);
        p.alive=false;p.grp.visible=false;return}
    }
    p.grp.position.set(p.x,p.y,p.z);
    p.grp.lookAt(p.x+p.vx,p.y+p.vy,p.z+p.vz);
    if(p.kind==="ice")p.spike.rotation.x=Math.PI/2;
    if(Math.random()<.75)spawnParticles(p.x,p.y,p.z,1,p.friendly?0x7dd7ff:0xff9db1,0.4,.28,.85,0,0);
    /* arena bounds / floor / obstacles */
    if(p.y<.12||(LEVEL.active
        ?(p.y<7.5&&!pointInLevel(p.x,p.z,1.2))
        :(Math.abs(p.x)>ARENA+1.5||Math.abs(p.z)>ARENA+1.5))){
      spawnParticles(p.x,Math.max(.3,p.y),p.z,8,0xffc21e,3.5,.35,1,6,2);
      p.alive=false;p.grp.visible=false;return}
    for(var oi=0;oi<obstacles.length;oi++){var o=obstacles[oi];
      if(p.y<o.h&&Math.hypot(p.x-o.x,p.z-o.z)<o.r*.82){
        spawnParticles(p.x,p.y,p.z,10,0xffc21e,4,.4,1,6,2);
        p.alive=false;p.grp.visible=false;return}}
    if(p.friendly){
      for(var bi=0;bi<barrels.length;bi++){var b=barrels[bi];
        if(b.alive&&p.y<2.2&&Math.hypot(p.x-b.x,p.z-b.z)<b.r+p.r){
          damageBarrel(b,p.dmg);if(!p.pierce){p.alive=false;p.grp.visible=false}return}}
      for(var ei=0;ei<enemies.length;ei++){var e=enemies[ei];
        if(!e.alive||e.spawnT>0)continue;
        if(p.hitSet&&p.hitSet[ei])continue;
        var dx=e.x-p.x,dz=e.z-p.z;
        if(Math.hypot(dx,dz)<e.r+p.r&&p.y>e.y-.3&&p.y<e.y+e.height+.4){
          if(p.slow)e.slowT=Math.max(e.slowT,p.slow);
          damageEnemy(e,p.dmg,p.kind,p.ja);
          if(p.pierce){if(p.hitSet)p.hitSet[ei]=true}
          else{p.alive=false;p.grp.visible=false}
          return;
        }}
    }else{
      if(Math.hypot(P.x-p.x,P.z-p.z)<.72+p.r*.6&&p.y>P.y-.2&&p.y<P.y+2.5){
        damagePlayer(p.dmg,p.x-p.vx*.1,p.z-p.vz*.1);
        p.alive=false;p.grp.visible=false;return}
    }
  });
}
export function updateShockwaves(dt){
  wavesFx.forEach(function(w){
    if(!w.alive)return;
    w.r+=w.speed*dt;
    w.mesh.scale.set(w.r,w.r,1);
    w.mesh.material.opacity=clamp(1-w.r/w.maxR,0,1)*.9;
    if(w.dmg>0&&!w.hitDone){
      var d=Math.hypot(P.x-w.x,P.z-w.z);
      if(Math.abs(d-w.r)<1.05){
        if(P.y<.65){damagePlayer(w.dmg,w.x,w.z)}
        w.hitDone=true;
      }
    }
    if(w.r>=w.maxR){w.alive=false;w.mesh.visible=false}
  });
}
