// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { displayName } from './equipment';
import { SAVE, SUBPALETTE_KEYS, consumableCount, currentPalette, currentWeaponItem, paletteWeaponItem, paletteWeaponPlus } from './save';
import { EQUIPMENT_BY_ID } from './equipment';
import { SKILL_BY_ID, WEAPON_TYPES } from './skills';
import { G, P, enemies } from './state';
import { $, clamp, fmtTime } from './util';

/* ================= HUD =================
   血條/WE/Boss 條顯示值逐幀指數平滑去目標值（單調、唔過衝、唔回彈），
   唔再靠 CSS transition：以前 updateHUD 每 0.12 秒先寫一次 transform，
   加 .15 秒 transition 互相打架（新目標未到就被下一個打斷），
   WE 持續回復同受傷時條就一格格跳。文字/罐數只喺真係變咗先寫 DOM，
   避免每 0.12 秒重建 innerHTML 觸發重排。 */
export var hudDisp={hp:1,we:1,boss:1,bossRef:null};
var hudTextCache={};
function setText(id,text){
  if(hudTextCache[id]===text)return;
  hudTextCache[id]=text;$(id).textContent=text;
}
function dampDisp(cur,target,dt){
  var next=cur+(target-cur)*(1-Math.exp(-dt*14));
  return Math.abs(target-next)<.0004?target:next;
}
export function updateHUD(force){
  var low=P.hp<=30;
  if(hudTextCache.hpLow!==low){
    hudTextCache.hpLow=low;
    $("hpfill").className="fill"+(low?" low":"");
  }
  setText("creditsNum",String(SAVE.credits||0));
  setText("hpnum",Math.ceil(P.hp)+"/"+P.maxHp);
  setText("wenum",G.testMode?"∞/"+P.maxWe:Math.floor(P.we)+"/"+P.maxWe);
  if(hudTextCache.tanks!==P.tanks){
    hudTextCache.tanks=P.tanks;
    var th="";for(var i=0;i<2;i++)th+='<span class="tank'+(i<P.tanks?"":" used")+'"></span>';
    $("tanks").innerHTML=th;
  }
  renderPaletteBar();
  if(G.mode==="lobby"){setText("killNum",String(SAVE.clears));setText("remainNum","—")}
}
/* 重新載入/bfcache 還原重置：條顯示值同蓄力/JA 環即時返初始，
   唔留上次任務嘅血條位置（標題畫面 frameHUD 唔行，唔會自己回復） */
export function resetHudDisp(){
  hudDisp.hp=1;hudDisp.we=1;hudDisp.boss=1;hudDisp.bossRef=null;
  $("hpfill").style.transform="scaleX(1)";
  $("wefill").style.transform="scaleX(1)";
  $("bossfill").style.transform="scaleX(1)";
  $("chargeRing").style.strokeDashoffset=131.9;
  $("jaRing").style.strokeDashoffset=188.5;
  $("jaText").style.opacity=0;
}
export var hudTick=0;
export function frameHUD(dt){
  /* 條逐幀平滑；企定數值不變時顯示值完全靜止，唔寫 transform */
  var hpT=clamp(P.hp/P.maxHp,0,1),weT=clamp(P.we/P.maxWe,0,1);
  var nh=dampDisp(hudDisp.hp,hpT,dt),nw=dampDisp(hudDisp.we,weT,dt);
  if(nh!==hudDisp.hp){hudDisp.hp=nh;$("hpfill").style.transform="scaleX("+nh+")"}
  if(nw!==hudDisp.we){hudDisp.we=nw;$("wefill").style.transform="scaleX("+nw+")"}
  var boss=null;
  for(var bi=0;bi<enemies.length;bi++)
    if(enemies[bi].alive&&enemies[bi].type==="boss"){boss=enemies[bi];break}
  if(boss){
    var bossT=clamp(boss.hp/boss.maxHp,0,1);
    if(hudDisp.bossRef!==boss){hudDisp.bossRef=boss;hudDisp.boss=bossT;
      $("bossfill").style.transform="scaleX("+bossT+")"}
    else{
      var nb=dampDisp(hudDisp.boss,bossT,dt);
      if(nb!==hudDisp.boss){hudDisp.boss=nb;$("bossfill").style.transform="scaleX("+nb+")"}
    }
  }else hudDisp.bossRef=null;
  hudTick+=dt;
  if(hudTick>.12){hudTick-=.12;setText("timerNum",G.mode==="lobby"?"--:--":fmtTime(G.time));updateHUD()}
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


/* ---------- 武器 palette bar（底部中央）----------
   [palette 組指示 1-3] [目前武器] [技能格 1/2/3] [subpalette 6-0]
   只喺內容變咗先重畫 DOM（簽名比對），唔阻㩒掣；㩒掣事件由
   input.ts 用 data 屬性委派。WE 唔夠嘅技能格灰暗。 */
var paletteSig="";
export function renderPaletteBar(){
  var pal=currentPalette(),w=currentWeaponItem();
  var sig=SAVE.activePalette+"|"+(w?w.id:"-")+"|"+pal.skills.join(",")+"|"+
    pal.skills.map(function(sid){
      var sk=sid&&SKILL_BY_ID[sid];return sk?((G.testMode||P.we>=sk.cost)?1:0):"-";
    }).join("")+"|"+
    SAVE.palettes.map(function(p){return p.weapon?p.weapon.id+"+"+(p.weapon.plus||0):"-"}).join(",")+"|"+
    SAVE.subpalette.map(function(id){
      return id?id+":"+consumableCount(id):"-"}).join(",")+"|sel"+(G.padConnected?G.padItemSel:-1)+"|"+G.mode+"|"+(G.testMode?"test":"");
  if(sig===paletteSig)return;
  paletteSig=sig;
  var groups=SAVE.palettes.map(function(p,i){
    var pw=paletteWeaponItem(i);
    return "<button class='pal-group"+(i===SAVE.activePalette?" on":"")+
      (pw?"":" empty")+"' data-palette='"+i+"' title='Palette "+(i+1)+
      (pw?" ・ "+displayName(pw,paletteWeaponPlus(i)):"（未預裝武器）")+"'>"+
      "<span class='pal-group-num'>"+(i+1)+"</span>"+
      "<span class='pal-group-ic'>"+(pw?pw.icon:"—")+"</span></button>";
  }).join("");
  var weaponHtml="<div class='pal-weapon' title='目前武器（Tab/Z/滾輪切換 palette）'>"+
    "<div class='pal-weapon-ic'>"+(w?w.icon:"—")+"</div>"+
    "<div class='pal-weapon-nm'>"+(w?displayName(w,paletteWeaponPlus(null)):"冇武器")+"</div>"+
    "<div class='pal-weapon-type'>"+(w?WEAPON_TYPES[w.weaponType].name+" ・ 左鍵普攻":"")+"</div></div>";
  var skillsHtml=pal.skills.map(function(sid,i){
    var sk=sid&&SKILL_BY_ID[sid];
    if(!sk)return "<button class='pal-skill empty' data-skill='"+i+
      "' title='技能格 "+(i+1)+" 未配技能（大廳 palette 設定）'>"+
      "<span class='kbd'>"+(i+1)+"</span><div class='ic'>—</div>"+
      "<div class='nm'>未配</div><div class='cost'>大廳設定</div></button>";
    var cant=!G.testMode&&P.we<sk.cost;
    return "<button class='pal-skill"+(cant?" cant":"")+"' data-skill='"+i+
      "' title='"+sk.name+" ・ "+sk.desc+"'>"+
      "<span class='kbd'>"+(i+1)+"</span>"+
      "<div class='ic' style='color:#"+("000000"+(sk.color>>>0).toString(16)).slice(-6)+"'>"+sk.icon+"</div>"+
      "<div class='nm'>"+sk.name+"</div>"+
      "<div class='cost'>WE "+(G.testMode?"∞":sk.cost)+"</div></button>";
  }).join("");
  var subHtml=SAVE.subpalette.map(function(id,i){
    var it=id&&EQUIPMENT_BY_ID[id];
    if(!it)return "<button class='pal-sub empty"+(G.padConnected&&i===G.padItemSel?" sel":"")+"' data-sub='"+i+
      "' title='快捷格 "+SUBPALETTE_KEYS[i]+" 未安排道具（大廳背包設定）'>"+
      "<span class='kbd'>"+SUBPALETTE_KEYS[i]+"</span><div class='ic'>—</div>"+
      "<div class='nm'>未安排</div></button>";
    var n=consumableCount(id);
    return "<button class='pal-sub"+(n<=0?" cant":"")+(G.padConnected&&i===G.padItemSel?" sel":"")+"' data-sub='"+i+
      "' title='"+it.name+" x"+n+" ・ "+it.desc+"'>"+
      "<span class='kbd'>"+SUBPALETTE_KEYS[i]+"</span>"+
      "<div class='ic'>"+it.icon+"</div>"+
      "<div class='nm'>"+it.name+"</div>"+
      "<div class='qty'>x"+n+"</div></button>";
  }).join("");
  $("paletteBar").innerHTML=
    "<div class='pal-groups'>"+groups+"</div>"+weaponHtml+
    "<div class='pal-skills'>"+skillsHtml+"</div>"+
    "<div class='pal-divider'></div>"+
    "<div class='pal-subs'>"+subHtml+"</div>";
}
