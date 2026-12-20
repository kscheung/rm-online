// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { audioInit, toggleMute } from './audio';
import { closePanels, nearFacility, tryInteract } from './lobby';
import { healPromptActive, tryUseHealDevice } from './level';
import { autoAimInfo, cancelCharge, normalAttackDown, normalAttackUp, switchAutoAimTarget, tryDash, tryHeal, tryJump, tryPaletteIndex, trySkill, trySwitchPalette, useSubpalette } from './player';
import { renderer } from './scene';
import { G, P, closeFullMap, enableDragMode, enterLobby, lockPointer, pauseGame, resumeGame, showCamHint, toggleFullMap, toggleSlowMotion, toggleTestMode } from './state';
import { $, clamp } from './util';
import { TUNE, initTuneButton, toggleTunePanel, tunePanelOpen } from './tune';

/* ================= INPUT ================= */
export var keys={},mouseDown=false;
export var joyVec={x:0,y:0};
export var padVec={x:0,y:0}; /* 左搖桿類比移動（死區後重縮放，player.moveInput 用） */
addEventListener("keydown",function(e){
  /* 調較面板開關鍵最優先：F11 係瀏覽器全螢幕鍵未必擋得住，
     F8 做後備；focus 喺面板滑桿/複製框嗰陣都要開關得到 */
  if(e.code==="F8"||e.code==="F11"){
    e.preventDefault();if(!e.repeat)toggleTunePanel();return;
  }
  /* 面板 focus 衝突：滑桿 focus 時方向鍵交返滑桿原生微調
     （唔 set keys、唔 preventDefault，鏡頭唔好跟住轉）；
     WASD 等其他鍵照常郁角色，方便一邊行一邊調。
     複製參數 textarea focus 時遊戲鍵全部唔觸發（打字/選字優先）。 */
  if(tunePanelOpen()){
    var ae=document.activeElement;
    if(ae&&ae.tagName==="TEXTAREA"&&ae.closest&&ae.closest("#tunePanel"))return;
    if(ae&&ae.tagName==="INPUT"&&ae.type==="range"&&ae.closest&&
       ae.closest("#tunePanel")&&e.code.indexOf("Arrow")===0){
      keys[e.code]=false;return;
    }
  }
  if(["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Tab"].indexOf(e.code)>=0)e.preventDefault();
  if(e.repeat)return;keys[e.code]=true;audioInit();
  if(e.code==="F9"||e.code==="Backquote"){e.preventDefault();toggleTestMode();return}
  if(e.code==="F10"){e.preventDefault();toggleSlowMotion();return}
  if(G.mode==="title"&&(e.code==="Enter"||e.code==="Space")){enterLobby();return}
  if(G.mode==="over"&&e.code==="Enter"){enterLobby();return}
  if(G.mapOpen&&(e.code==="KeyM"||e.code==="Escape")){closeFullMap();return}
  if(e.code==="KeyM"&&(G.mode==="playing"||G.mode==="lobby")){toggleFullMap();return}
  if(e.code==="Escape"&&G.uiOpen){closePanels();return}
  if(e.code==="KeyP"||e.code==="Escape"){if(G.mode==="playing")pauseGame();else if(G.mode==="paused")resumeGame();return}
  if(G.mode==="lobby"&&!G.uiOpen){
    if(e.code==="KeyE"||e.code==="Enter"){tryInteract();return}
    if(e.code==="Space")tryJump();
    if(e.code==="ShiftLeft"||e.code==="ShiftRight")tryDash();
    if(e.code==="Tab"||e.code==="KeyZ")trySwitchPalette(1);
    return;
  }
  if(G.mode!=="playing")return;
  if(e.code==="KeyE"&&healPromptActive){tryUseHealDevice();return}
  if(e.code==="Space")tryJump();
  if(e.code==="ShiftLeft"||e.code==="ShiftRight")tryDash();
  if(e.code==="Tab"||e.code==="KeyZ")trySwitchPalette(1);
  if(e.code==="KeyF")trySkill(0); /* 右鍵/F = 技能格 1 */
  if(e.code==="Digit1")trySkill(0);
  if(e.code==="Digit2")trySkill(1);
  if(e.code==="Digit3")trySkill(2);
  if(e.code==="Digit6")useSubpalette(0);
  if(e.code==="Digit7")useSubpalette(1);
  if(e.code==="Digit8")useSubpalette(2);
  if(e.code==="Digit9")useSubpalette(3);
  if(e.code==="Digit0")useSubpalette(4);
  if(e.code==="KeyR")tryHeal();
  if(e.code==="KeyT")useSubpalette(0); /* T 保留做 subpalette 第一格別名 */
  if(e.code==="KeyN")toggleMute(); /* M 改做全地圖，靜音去 N */
});
addEventListener("keyup",function(e){keys[e.code]=false});
addEventListener("blur",function(){keys={};mouseDragging=false;camDragId=null;
  /* 中斷一律取消蓄力唔射出（滑鼠同手掣一樣）；搖桿歸零；
     padResync：返嚟第一幀同步掣位，blur 期間㩒住嘅掣唔當新㩒 */
  cancelPadAttack();cancelCharge();padVec.x=0;padVec.y=0;padNavDir="";padResync=true;
  G.autoAim=false;G.autoAimTarget=null});
/* 重新載入/bfcache 還原重置：唔留㩒住嘅鍵/拖動/搖桿狀態 */
export function resetInputState(){
  keys={};mouseDown=false;mouseDragging=false;camDragId=null;
  joyVec.x=0;joyVec.y=0;padVec.x=0;padVec.y=0;padPrev=[];padAttackHeld=false;
  padAttackLatch=false;padTrigState=[false,false];padLastRoot=null;padResync=true;
  G.autoAim=false;G.autoAimTarget=null;padL2Held=false;G.padConnected=false;
  var stick=$("joystick");if(stick)stick.style.transform="";
}
export var lockActive=false;
document.addEventListener("pointerlockchange",function(){
  if(document.pointerLockElement){
    lockActive=true;G.dragMode=false;showCamHint(false);
  }else{
    var wasLocked=lockActive;lockActive=false;
    if(G.mapOpen){/* 開全地圖主動退 lock，唔好彈暫停畫面 */}
    else if(tunePanelOpen()){
      /* 開調較面板主動退 lock 俾拉滑桿，唔好當 Esc 暫停；
         遊戲照行（即時睇姿勢），閂面板行 drag mode，
         㩒返 canvas 先再 lock（唔自動重新 lock，避冷卻期） */
      enableDragMode();
    }
    else if(G.mode==="playing"){
      if(wasLocked)pauseGame(); /* player pressed Esc to leave the lock */
      else enableDragMode();    /* lock never engaged: drag-to-look */
    }
  }
});
document.addEventListener("pointerlockerror",function(){enableDragMode()});
/* drag-to-look (mouse): always available whenever pointer lock is not.
   Holding the left button also charges the Buster, so you can drag to
   aim while charging and release to fire. */
export var mouseDragging=false,lastPX=0,lastPY=0;
renderer.domElement.addEventListener("mousedown",function(e){
  audioInit();
  if(G.mode==="lobby"&&!G.uiOpen){
    mouseDragging=true;lastPX=e.clientX;lastPY=e.clientY;return;
  }
  if(G.mode!=="playing")return;
  mouseDragging=true;lastPX=e.clientX;lastPY=e.clientY;
  /* retry the lock at most once in a while (e.g. keyboard-started game,
     or Chrome's post-Esc cooldown has passed); drag works regardless */
  if(!document.pointerLockElement&&!document.body.classList.contains("touch")
     &&performance.now()-G.lastLockTry>1600)lockPointer();
  if(e.button===0)normalAttackDown();
  if(e.button===2)trySkill(0);
});
addEventListener("mouseup",function(e){mouseDragging=false;if(e.button===0)normalAttackUp()});
addEventListener("contextmenu",function(e){e.preventDefault()});
/* 滑鼠滾輪切換武器 palette */
addEventListener("wheel",function(e){
  if(G.mode!=="playing"&&G.mode!=="lobby")return;
  if(G.uiOpen)return;
  trySwitchPalette(e.deltaY>0?1:-1);
},{passive:true});
addEventListener("mousemove",function(e){
  if(G.mode!=="playing"&&G.mode!=="lobby")return;
  if(document.pointerLockElement){
    G.camYaw-=e.movementX*.0026;G.camPitch=clamp(G.camPitch+e.movementY*.0022,-.45,.98);
  }else if(mouseDragging){
    if(e.buttons===0){mouseDragging=false;return}
    G.camYaw-=(e.clientX-lastPX)*.0055;
    G.camPitch=clamp(G.camPitch+(e.clientY-lastPY)*.0047,-.45,.98);
    lastPX=e.clientX;lastPY=e.clientY;
  }
});
/* drag-to-look (touch / pen): tracked by pointerId so it can run while
   the virtual joystick or a fire button is held with another finger */
export var camDragId=null,camDragX=0,camDragY=0;
renderer.domElement.addEventListener("pointerdown",function(e){
  if(e.pointerType==="mouse"||(G.mode!=="playing"&&G.mode!=="lobby"))return;
  camDragId=e.pointerId;camDragX=e.clientX;camDragY=e.clientY;
  try{renderer.domElement.setPointerCapture(e.pointerId)}catch(err){}
});
addEventListener("pointermove",function(e){
  if(camDragId===null||e.pointerId!==camDragId||(G.mode!=="playing"&&G.mode!=="lobby"))return;
  G.camYaw-=(e.clientX-camDragX)*.0065;
  G.camPitch=clamp(G.camPitch+(e.clientY-camDragY)*.0055,-.45,.98);
  camDragX=e.clientX;camDragY=e.clientY;
});
export function endCamDrag(e){if(e.pointerId===camDragId)camDragId=null}
addEventListener("pointerup",endCamDrag);
addEventListener("pointercancel",endCamDrag);
/* keyboard camera fallback: Q/E or ←/→ yaw, ↑/↓ pitch */
export function updateKeyboardCamera(dt){
  var yawIn=0,pitchIn=0;
  if(keys.KeyQ||keys.ArrowLeft)yawIn+=1;
  /* 回復裝置提示中 E 係互動，唔好同時轉鏡頭 */
  if((keys.KeyE&&!healPromptActive)||keys.ArrowRight)yawIn-=1;
  if(keys.ArrowUp)pitchIn-=1;
  if(keys.ArrowDown)pitchIn+=1;
  if(yawIn)G.camYaw+=yawIn*2.5*dt;
  if(pitchIn)G.camPitch=clamp(G.camPitch+pitchIn*1.7*dt,-.45,.98);
}

/* ================= GAMEPAD（PS4 DualShock / standard mapping） =================
   Gamepad API standard mapping 掣位：
   0 ✕ 1 ○ 2 □ 3 △ 4 L1 5 R1 6 L2 7 R2 8 Share 9 Options
   10 L3 11 R3 12-15 方向鍵上/下/左/右；axes 0/1 左搖桿、2/3 右搖桿。
   映射（用戶 2026-12-20 定）：左搖桿移動（死區 .15 類比）、
   右搖桿鏡頭/瞄準（靈敏度調較面板 padCamSens；自動瞄準中
   左右 flick 切換鎖定目標）、R2 普攻長按蓄力、△ 跳、○ Dash、
   ✕/L1/R1 技能 1/2/3、按住 L2 自動瞄準（放開解除）、
   方向上/下 切 palette、方向左/右 選定道具格（HUD 高亮循環）、
   □ 使用選定道具、✕/L3 互動（E）、R3 全地圖（M）、
   Options 暫停、Share 調較面板。
   ✕ 優先次序唔衝突：選單開住 ✕=確認；有互動提示（大廳設施/
   回復裝置）✕=互動唔放技能 1；其餘任務中 ✕=技能 1。
   L3 保留做互動後備。
   選單（標題/任務櫃台/商店/背包/暫停/結算/全地圖/調較面板）：
   左搖桿/方向鍵導航、✕ 確認、○ 返回。
   連接：USB 插線或藍牙配對後㩒任何掣喚醒，瀏覽器先會俾 gamepad。 */
var PAD_DEAD=.15;
export var padPrev=[],padAttackHeld=false;
var padActive=null,padToastKey="",padToastTimer=0;
var padNavDir="",padNavNextAt=0;
var padL2Held=false,padFlickArmed=true;
var padAttackLatch=false; /* R2 喺選單/大廳/中斷時㩒住：返任務要放開再㩒先攻擊，唔好自己蓄力 */
var padTrigState=[false,false]; /* L2/R2 類比扳機遲滯狀態（開 >.35 / 閂 <.2） */
var padResync=true; /* 連接/blur 後第一幀只同步掣位，喚醒嗰下㩒掣唔觸發動作 */
var padLastRoot=null; /* 選單開/切換嗰陣自動俾焦點，✕ 唔會盲㩒 */
var padPrevHurtT=0,padPrevChargeLv=0;
export function gamepadInfo(){
  var gp=padActive;
  return {connected:!!gp,id:gp?gp.id:null,mapping:gp?gp.mapping:null,
    index:gp?gp.index:-1,
    axes:gp?Array.prototype.slice.call(gp.axes):[],
    buttons:gp?Array.prototype.map.call(gp.buttons,function(b){
      return {pressed:!!b.pressed,value:b.value||0}}):[],
    move:{x:padVec.x,y:padVec.y},attackHeld:padAttackHeld,autoAim:autoAimInfo(),
    toastVisible:!!(document.getElementById("gamepadToast")&&
      !document.getElementById("gamepadToast").classList.contains("hidden"))};
}
function padToast(html){
  var el=document.getElementById("gamepadToast");
  if(!el){
    el=document.createElement("div");el.id="gamepadToast";
    document.body.appendChild(el);
  }
  el.innerHTML=html;el.classList.remove("hidden");
  clearTimeout(padToastTimer);
  padToastTimer=setTimeout(function(){el.classList.add("hidden")},5200);
}
function padName(id){
  /* DualShock 4 喺唔同瀏覽器 id 寫法唔一，顯示原名俾用戶認 */
  return String(id||"Gamepad").replace(/\s+/g," ").slice(0,64);
}
function showPadConnected(gp){
  padToast("🎮 <b>控制器已連接</b> "+padName(gp.id)+
    "<br><span>左搖桿移動 ・ 右搖桿瞄準 ・ R2 攻擊/蓄力 ・ △ 跳 ・ ○ Dash ・ ✕/L1/R1 技能 1/2/3"+
    "<br>按住 L2 自動瞄準 ・ 方向上下切武器 ・ 左右選道具格 □ 使用 ・ ✕/L3 互動（有提示時）・ R3 地圖 ・ Options 暫停 ・ Share 調較</span>");
}
export function padRumble(duration,weak,strong){
  var gp=padActive;
  if(!gp||!gp.vibrationActuator||!gp.vibrationActuator.playEffect)return false;
  try{
    var p=gp.vibrationActuator.playEffect("dual-rumble",{
      duration:duration,startDelay:0,
      weakMagnitude:clamp(weak,0,1),strongMagnitude:clamp(strong,0,1)});
    if(p&&p.catch)p.catch(function(){});
    return true;
  }catch(e){return false}
}
export function releasePadAttack(){
  if(padAttackHeld){padAttackHeld=false;normalAttackUp()}
}
/* 中斷釋放（斷開/blur/入選單/離開任務）：取消蓄力唔射出，
   同正常放開 R2 射出分開，免暫停/斷線嗰陣誤射 */
export function cancelPadAttack(){
  if(padAttackHeld){padAttackHeld=false;cancelCharge()}
}
addEventListener("gamepadconnected",function(e){
  padActive=e.gamepad;padToastKey=e.gamepad.index+":"+e.gamepad.id;
  showPadConnected(e.gamepad);audioInit();
});
addEventListener("gamepaddisconnected",function(e){
  if(padActive&&padActive.index===e.gamepad.index){
    cancelPadAttack();padVec.x=0;padVec.y=0;padActive=null;G.autoAim=false;G.autoAimTarget=null;padL2Held=false;padToastKey="";
    padTrigState=[false,false];padNavDir="";padResync=true;G.padConnected=false;
    padToast("🎮 <b>控制器已斷開</b> "+padName(e.gamepad.id)+
      "<br><span>插返 USB / 藍牙重連後㩒任何掣喚醒</span>");
  }
});
function pollPad(){
  var pads=[];
  try{pads=navigator.getGamepads?navigator.getGamepads():[]}catch(e){}
  var gp=null;
  for(var i=0;i<pads.length;i++){
    if(pads[i]&&pads[i].connected){
      if(pads[i].mapping==="standard"){gp=pads[i];break}
      if(!gp)gp=pads[i];
    }
  }
  if(gp){
    var key=gp.index+":"+gp.id;
    if(key!==padToastKey){padToastKey=key;showPadConnected(gp)}
  }else if(padActive){
    cancelPadAttack();padVec.x=0;padVec.y=0;padToastKey="";G.autoAim=false;G.autoAimTarget=null;padL2Held=false;
    padTrigState=[false,false];padNavDir="";padResync=true;
    padToast("🎮 <b>控制器已斷開</b><br><span>插返 USB / 藍牙重連後㩒任何掣喚醒</span>");
  }
  padActive=gp;G.padConnected=!!gp;
  return gp;
}
function padDeadzone(x,y){
  var len=Math.hypot(x,y);
  if(len<PAD_DEAD)return {x:0,y:0,len:0};
  var scaled=Math.min(1,(len-PAD_DEAD)/(1-PAD_DEAD));
  return {x:x/len*scaled,y:y/len*scaled,len:scaled};
}
/* ---- 選單導航 ---- */
function padMenuRoot(){
  if(tunePanelOpen())return document.getElementById("tunePanel");
  if(G.mapOpen)return $("fullMapScr");
  if(G.uiOpen==="quest")return $("questScr");
  if(G.uiOpen==="shop")return $("shopScr");
  if(G.uiOpen==="forge")return $("forgeScr");
  if(G.uiOpen==="loadout")return $("loadoutScr");
  if(G.mode==="title")return $("titleScr");
  if(G.mode==="paused")return $("pauseScr");
  if(G.mode==="over")return $("endScr");
  return null;
}
function padVisible(el){
  if(!el||el.disabled)return false;
  var r=el.getBoundingClientRect();
  return r.width>0&&r.height>0&&
    getComputedStyle(el).visibility!=="hidden";
}
function padFocusables(root){
  return Array.prototype.filter.call(
    root.querySelectorAll("button,input[type='range'],[tabindex]"),
    padVisible);
}
function padSetFocus(el){
  document.querySelectorAll(".pad-focus").forEach(function(n){
    n.classList.remove("pad-focus")});
  if(!el)return null;
  el.classList.add("pad-focus");
  try{el.focus({preventScroll:true})}catch(e){el.focus()}
  if(el.scrollIntoView)el.scrollIntoView({block:"nearest",inline:"nearest"});
  return el;
}
function padCurrentFocus(root,list){
  var cur=root.querySelector(".pad-focus");
  if(cur&&list.indexOf(cur)>=0&&padVisible(cur))return cur;
  var ae=document.activeElement;
  if(ae&&root.contains(ae)&&list.indexOf(ae)>=0)return ae;
  return null;
}
function padPreferred(root,list){
  var ids=["startBtn","resumeBtn","questGoBtn","endLobbyBtn",
    "shopCloseBtn","forgeCloseBtn","loadoutCloseBtn","fullMapClose"];
  /* 任務列表未入詳情：先揀第一個可接任務，唔好跳去離開櫃台 */
  if(root.id==="questScr"&&!$("questListView").classList.contains("hidden")){
    var q=root.querySelector("[data-quest]:not([disabled])");
    if(q)return q;
  }
  for(var i=0;i<ids.length;i++){
    var el=document.getElementById(ids[i]);
    if(el&&list.indexOf(el)>=0)return el;
  }
  return list[0]||null;
}
function padNavigate(root,dir){
  var list=padFocusables(root);
  if(!list.length)return;
  var cur=padCurrentFocus(root,list);
  if(!cur){padSetFocus(padPreferred(root,list));return}
  /* 調較滑桿：左右直接改值，上下先跳去下一條 */
  if(cur.tagName==="INPUT"&&cur.type==="range"&&(dir==="left"||dir==="right")){
    var step=parseFloat(cur.step||"0.01")*(dir==="right"?1:-1);
    cur.value=clamp(parseFloat(cur.value)+step,
      parseFloat(cur.min),parseFloat(cur.max));
    cur.dispatchEvent(new Event("input",{bubbles:true}));
    padSetFocus(cur);return;
  }
  var cr=cur.getBoundingClientRect();
  var cx=cr.left+cr.width/2,cy=cr.top+cr.height/2;
  var vx=dir==="left"?-1:dir==="right"?1:0;
  var vy=dir==="up"?-1:dir==="down"?1:0;
  var best=null,bestScore=Infinity;
  list.forEach(function(el){
    if(el===cur)return;
    var r=el.getBoundingClientRect();
    var dx=(r.left+r.width/2)-cx,dy=(r.top+r.height/2)-cy;
    var along=dx*vx+dy*vy;
    if(along<=4)return;
    var perp=Math.abs(dx*vy-dy*vx);
    var score=along+perp*2.2;
    if(score<bestScore){bestScore=score;best=el}
  });
  if(!best){ /* 邊界 wrap：用 DOM 次序前後一格 */
    var idx=list.indexOf(cur);
    var delta=(dir==="down"||dir==="right")?1:-1;
    best=list[(idx+delta+list.length)%list.length];
  }
  padSetFocus(best);
}
/* 焦點元素身分（id 或 data-* 簽名）：click 後面板 re-render
   換走 DOM，靠簽名搵返同一粒掣恢復焦點，免再㩒 ✕ 變咗㩒
   preferred（例如買完嘢再㩒變閂舖） */
function padFocusKey(el){
  if(el.id)return "#"+el.id;
  var parts=[el.tagName];
  for(var i=0;i<el.attributes.length;i++){
    var a=el.attributes[i];
    if(a.name.indexOf("data-")===0)parts.push(a.name+"="+a.value);
  }
  return parts.join("|");
}
function padRestoreFocus(root,cur,list){
  if(padMenuRoot()!==root)return; /* click 已經轉咗畫面，唔好亂俾焦點 */
  var now=padFocusables(root);
  if(now.indexOf(cur)>=0)return; /* 元素仲喺度，焦點冇唔見 */
  var key=padFocusKey(cur);
  var before=list.filter(function(e){return padFocusKey(e)===key});
  var after=now.filter(function(e){return padFocusKey(e)===key});
  if(after.length)
    padSetFocus(after[Math.min(before.indexOf(cur),after.length-1)]);
}
function padConfirm(root){
  var list=padFocusables(root);
  /* 確認只認可見嘅 .pad-focus：滑鼠 click 留低嘅 DOM focus
     冇手掣高亮，✕ 唔可以盲㩒嗰粒（例如商店關閉掣） */
  var cur=root.querySelector(".pad-focus");
  if(!cur||list.indexOf(cur)<0||!padVisible(cur)){
    var ae=document.activeElement;
    padSetFocus(ae&&root.contains(ae)&&list.indexOf(ae)>=0
      ?ae:padPreferred(root,list));
    return;
  }
  padSetFocus(cur);
  if(cur.tagName==="INPUT"){return} /* 滑桿用左右調，✕ 唔使做嘢 */
  cur.click();
  padRestoreFocus(root,cur,list);
}
function padBack(root){
  if(root.id==="tunePanel"){toggleTunePanel(false);return}
  if(G.mapOpen){closeFullMap();return}
  if(root.id==="questScr"&&
     !$("questDetailView").classList.contains("hidden")){
    $("questBackBtn").click();return;
  }
  if(G.uiOpen){closePanels();return}
  if(G.mode==="paused")resumeGame();
}
function padCycleTabs(root,delta){
  var tabs=Array.prototype.filter.call(
    root.querySelectorAll("[data-lopage],[data-shoptab]"),padVisible);
  if(tabs.length<2)return false;
  var idx=0;
  tabs.forEach(function(t,i){if(t.classList.contains("on"))idx=i});
  var next=tabs[(idx+delta+tabs.length)%tabs.length];
  var list=padFocusables(root);
  padSetFocus(next);next.click();
  padRestoreFocus(root,next,list);
  return true;
}
/* 每幀由 loop 呼叫（所有 mode，暫停/標題都要收到掣） */
export function updateGamepad(dt){
  var gp=pollPad();
  if(!gp){padVec.x=0;padVec.y=0;padPrev=[];padTrigState=[false,false];
    padLastRoot=null;return}
  var btn=function(i){
    var b=gp.buttons[i];
    if(!b)return false;
    if(i===6||i===7){
      /* 類比扳機 L2/R2：value 遲滯（開 >.35 / 閂 <.2），輕㩒唔誤觸、
         門檻附近抖動唔反覆開閂（R2 蓄力/L2 鎖定閃爍）。
         value=0 但 pressed 嘅數碼扳機當 1，照用到。 */
      var v=(b.value||0)>0?b.value:(b.pressed?1:0);
      var st=padTrigState[i-6];
      if(!st&&v>.35)st=true;
      else if(st&&v<.2)st=false;
      padTrigState[i-6]=st;
      return st;
    }
    return b.pressed||(b.value||0)>.25;
  };
  var edge=function(i){return btn(i)&&!padPrev[i]};
  var anyEdge=false;
  for(var bi=0;bi<16;bi++)if(edge(bi))anyEdge=true;
  if(anyEdge)audioInit();
  if(padResync){
    /* 連接/blur 後第一幀：同步掣位做基準，喚醒/blur 期間㩒住
       嘅掣唔當新㩒（唔會一連接就跳/放技能/確認選單） */
    padResync=false;padNavDir="";padVec.x=0;padVec.y=0;
    padPrev=[];for(var ri=0;ri<16;ri++)padPrev[ri]=btn(ri);
    if(btn(7))padAttackLatch=true;
    return;
  }

  /* 震動：受擊（hurtT 跳升）/ 蓄力滿（chargeLv 升到 2） */
  if(P.hurtT>padPrevHurtT+.05)padRumble(190,.55,.9);
  padPrevHurtT=P.hurtT;
  if(P.charging&&P.chargeLv===2&&padPrevChargeLv<2)padRumble(130,.4,.18);
  padPrevChargeLv=P.charging?P.chargeLv:0;

  var root=padMenuRoot();
  var move=padDeadzone(gp.axes[0]||0,gp.axes[1]||0);
  var look=padDeadzone(gp.axes[2]||0,gp.axes[3]||0);

  /* 右搖桿鏡頭：任務/大廳（調較面板開住都轉到，方便睇姿勢）。
     自動瞄準鎖定中：左右 flick（推過 .65）切換鎖定目標，右搖桿
     水平同上下都唔轉鏡頭（yaw/pitch 由 updateAutoAim 跟目標，
     玩家 pitch 唔同佢打交）。未鎖到目標就照常轉鏡頭搵目標。
     選單開住（調較面板）唔 flick 唔鎖定。 */
  var padAutoLocked=G.mode==="playing"&&!root&&btn(6)&&!!G.autoAimTarget;
  if(G.mode==="playing"&&!root&&btn(6)){
    if(Math.abs(look.x)>.65&&padFlickArmed){
      switchAutoAimTarget(look.x>0?1:-1);padFlickArmed=false;
    }else if(Math.abs(look.x)<.35)padFlickArmed=true;
  }else padFlickArmed=true;
  if((G.mode==="playing"||G.mode==="lobby")&&!G.mapOpen&&!G.uiOpen&&look.len>0){
    var sens=TUNE.padCamSens||1;
    /* 平方響應：細推慢瞄、大推快轉 */
    var lx=look.x*Math.abs(look.x),ly=look.y*Math.abs(look.y);
    if(!padAutoLocked){
      G.camYaw-=lx*2.8*sens*dt;
      /* 鎖定中 pitch 由自動瞄準跟隨目標，右搖桿上下唔好同佢打交 */
      G.camPitch=clamp(G.camPitch+ly*1.9*sens*dt,-.45,.98);
    }
  }

  if(edge(8))toggleTunePanel(); /* Share：調較面板（唔綁測試模式，免誤觸） */
  root=padMenuRoot(); /* Share 可能啱啱開/閂面板 */
  if(root&&root!==padLastRoot){
    /* 選單啱啱開/切換：即刻俾可見焦點，✕ 確認邊粒掣一目了然 */
    var fl=padFocusables(root);
    if(fl.length)padSetFocus(padPreferred(root,fl));
  }
  padLastRoot=root;

  if(root){
    padVec.x=0;padVec.y=0;
    cancelPadAttack();
    if(btn(7))padAttackLatch=true;
    G.autoAim=false;G.autoAimTarget=null;padL2Held=false;
    /* 左搖桿導航：入方向即跳，㩒住重複（.38s 後每 .16s） */
    var dir="";
    if(btn(12)||move.y<-.55)dir="up";
    else if(btn(13)||move.y>.55)dir="down";
    else if(btn(14)||move.x<-.55)dir="left";
    else if(btn(15)||move.x>.55)dir="right";
    var now=performance.now();
    if(dir&&dir!==padNavDir){padNavigate(root,dir);padNavNextAt=now+380}
    else if(dir&&now>=padNavNextAt){padNavigate(root,dir);padNavNextAt=now+160}
    padNavDir=dir;
    if(edge(0))padConfirm(root);       /* ✕ 確認 */
    if(edge(1))padBack(root);          /* ○ 返回 */
    if(edge(4))padCycleTabs(root,-1);  /* L1/R1：背包/商店頁籤 */
    if(edge(5))padCycleTabs(root,1);
    if(edge(9)&&root.id!=="tunePanel"){ /* Options（調較面板喺最上層嗰陣唔穿透） */
      if(G.mapOpen)closeFullMap();
      else if(G.mode==="paused")resumeGame();
    }
    if(edge(11)&&G.mapOpen&&root.id!=="tunePanel")closeFullMap(); /* R3 閂地圖 */
  }else{
    padNavDir="";
    padVec.x=move.x;padVec.y=move.y;
    if(G.mode==="playing"||G.mode==="lobby"){
      if(edge(3))tryJump();                    /* △ 跳 */
      if(edge(1))tryDash();                    /* ○ Dash */
      if(edge(12))trySwitchPalette(-1);        /* 方向上：上一組 palette */
      if(edge(13))trySwitchPalette(1);         /* 方向下：下一組 palette */
      if(edge(10)){                            /* L3 互動 E（後備） */
        if(G.mode==="lobby")tryInteract();
        else if(healPromptActive)tryUseHealDevice();
      }
      /* ✕ 互動優先：大廳有設施提示嗰陣 ✕=互動（選單開住嗰陣
         上面 root 分支已經做確認，唔會入到嚟） */
      if(edge(0)&&G.mode==="lobby"&&nearFacility)tryInteract();
      if(edge(11))toggleFullMap();             /* R3 全地圖 M */
      if(edge(9)&&G.mode==="playing")pauseGame(); /* Options 暫停 */
    }
    if(G.mode==="playing"){
      /* ✕：有互動提示（回復裝置）優先互動唔放技能，冇提示先技能 1 */
      if(edge(0)){if(healPromptActive)tryUseHealDevice();else trySkill(0)}
      if(edge(4))trySkill(1);                  /* L1 技能 2 */
      if(edge(5))trySkill(2);                  /* R1 技能 3 */
      /* 方向左右選定道具格（5 格循環，HUD 黃框高亮），□ 使用 */
      if(edge(14))G.padItemSel=(G.padItemSel+4)%5;
      if(edge(15))G.padItemSel=(G.padItemSel+1)%5;
      if(edge(2))useSubpalette(G.padItemSel);  /* □ 使用選定道具 */
      /* 按住 L2 自動瞄準：㩒住鎖定、放開解除，唔放技能 */
      padL2Held=btn(6);
      G.autoAim=padL2Held;
      if(!padL2Held)G.autoAimTarget=null;
      /* R2 普攻：㩒落開始（手炮蓄力/光劍斬），放開射出（類比扳機遲滯）。
         latch：R2 喺選單/大廳㩒住入到任務唔自動蓄力，放開先解除 */
      if(!btn(7))padAttackLatch=false;
      if(btn(7)&&!padAttackHeld&&!padAttackLatch){padAttackHeld=true;normalAttackDown()}
      else if(!btn(7)&&padAttackHeld)releasePadAttack();
    }else{
      cancelPadAttack();
      if(btn(7))padAttackLatch=true;
      G.autoAim=false;G.autoAimTarget=null;padL2Held=false;
    }
  }
  padPrev=[];
  for(var i=0;i<16;i++)padPrev[i]=btn(i);
}

/* touch joystick + buttons */
(function(){
  var joy=$("joy"),stick=$("joystick"),joyId=null;
  function joyMove(e){var r=joy.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
    var dx=e.clientX-cx,dy=e.clientY-cy,len=Math.hypot(dx,dy),max=42;
    if(len>max){dx*=max/len;dy*=max/len}
    stick.style.transform="translate("+dx+"px,"+dy+"px)";
    joyVec.x=dx/max;joyVec.y=dy/max;}
  joy.addEventListener("pointerdown",function(e){joyId=e.pointerId;joy.setPointerCapture(e.pointerId);audioInit();joyMove(e);e.preventDefault()});
  joy.addEventListener("pointermove",function(e){if(e.pointerId===joyId)joyMove(e)});
  function joyEnd(e){if(e.pointerId===joyId){joyId=null;joyVec.x=joyVec.y=0;stick.style.transform=""}}
  joy.addEventListener("pointerup",joyEnd);joy.addEventListener("pointercancel",joyEnd);
  function bindBtn(id,down,up){var b=$(id);
    b.addEventListener("pointerdown",function(e){e.preventDefault();audioInit();if(G.mode==="playing"||G.mode==="lobby")down()});
    if(up)b.addEventListener("pointerup",function(e){e.preventDefault();up()});
    b.addEventListener("pointercancel",function(){if(up)up()});}
  bindBtn("tFire",normalAttackDown,normalAttackUp);
  bindBtn("tSkill",function(){trySkill(0)});
  bindBtn("tDash",tryDash);
  bindBtn("tJump",tryJump);
  bindBtn("tSwitch",function(){trySwitchPalette(1)});
})();
$("startBtn").addEventListener("click",enterLobby);
/* 結算再出擊跟新流程：返大廳已接同一任務，仍要去傳送點先出發 */
$("againBtn").addEventListener("click",function(){enterLobby(G.questId)});
$("endLobbyBtn").addEventListener("click",enterLobby);
$("resumeBtn").addEventListener("click",resumeGame);
$("restartBtn1").addEventListener("click",function(){enterLobby(G.questId)});
$("pauseLobbyBtn").addEventListener("click",enterLobby);
$("pauseBtn").addEventListener("click",function(){if(G.mode==="playing")pauseGame()});
$("muteBtn").addEventListener("click",function(){audioInit();toggleMute()});
$("mapBtn").addEventListener("click",function(e){audioInit();toggleFullMap();e.currentTarget.blur()});
$("fullMapClose").addEventListener("click",function(e){closeFullMap();e.currentTarget.blur()});
/* 測試模式掣：大廳/任務 HUD 都㩒到（手機 touch 一樣）；㩒完 blur，
   避免之後㩒 Space 跳嗰陣 focus 喺掣上面再觸發一次 click */
$("testModeBtn").addEventListener("click",function(e){audioInit();toggleTestMode();e.currentTarget.blur()});
$("slowMotionBtn").addEventListener("click",function(e){audioInit();toggleSlowMotion();e.currentTarget.blur()});
initTuneButton();
/* palette bar 掣委派：技能格 / subpalette / palette 組指示 */
$("paletteBar").addEventListener("click",function(e){
  var t=e.target.closest?e.target.closest("[data-skill],[data-sub],[data-palette]"):null;
  if(!t)return;
  audioInit();
  if(t.hasAttribute("data-skill")&&G.mode==="playing")
    trySkill(parseInt(t.getAttribute("data-skill"),10));
  else if(t.hasAttribute("data-sub")&&G.mode==="playing")
    useSubpalette(parseInt(t.getAttribute("data-sub"),10));
  else if(t.hasAttribute("data-palette"))
    tryPaletteIndex(parseInt(t.getAttribute("data-palette"),10));
});

