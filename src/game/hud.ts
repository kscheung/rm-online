// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { G, P, enemies } from './state';
import { $, clamp, fmtTime } from './util';

/* ================= HUD ================= */
export function updateHUD(force){
  $("hpfill").style.transform="scaleX("+clamp(P.hp/P.maxHp,0,1)+")";
  $("hpfill").className="fill"+(P.hp<=30?" low":"");
  $("hpnum").textContent=Math.ceil(P.hp)+"/"+P.maxHp;
  $("wefill").style.transform="scaleX("+clamp(P.we/P.maxWe,0,1)+")";
  $("wenum").textContent=Math.floor(P.we)+"/"+P.maxWe;
  var th="";for(var i=0;i<2;i++)th+='<span class="tank'+(i<P.tanks?"":" used")+'"></span>';
  $("tanks").innerHTML=th;
  var remain=enemies.filter(function(e){return e.alive}).length+G.spawnQueue.length;
  $("remainNum").textContent=remain;
  $("killNum").textContent=G.kills;
  $("slotIce").classList.toggle("cant",P.we<25);
  $("slotElec").classList.toggle("cant",P.we<35);
}
export var hudTick=0;
export function frameHUD(dt){
  hudTick+=dt;
  if(hudTick>.12){hudTick=0;$("timerNum").textContent=fmtTime(G.time);updateHUD()}
  /* charge ring */
  var cr=$("chargeRing"),frac=P.charging?clamp(P.chargeT/.95,0,1):0;
  cr.style.strokeDashoffset=131.9*(1-frac);
  cr.setAttribute("stroke",P.chargeLv===2?"#ffd83d":P.chargeLv===1?"#19c8ff":"#7dd7ff");
  cr.setAttribute("stroke-width",P.chargeLv===2?8:5);
  /* JA ring */
  var since=G.time-G.lastAttackAt,jr=$("jaRing");
  if(since<.82&&G.mode==="playing"){
    jr.style.strokeDashoffset=188.5*(1-clamp(since/.82,0,1));
    var inWin=since>=.38;
    jr.setAttribute("stroke",inWin?"#ffd83d":"rgba(255,255,255,.65)");
    jr.setAttribute("stroke-width",inWin?6:3);
    $("jaText").style.opacity=inWin?1:0;
  }else{jr.style.strokeDashoffset=188.5;$("jaText").style.opacity=0}
}

