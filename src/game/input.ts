// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { audioInit, toggleMute } from './audio';
import { closePanels, tryInteract } from './lobby';
import { healPromptActive, tryUseHealDevice } from './level';
import { normalAttackDown, normalAttackUp, tryDash, tryHeal, tryJump, tryPaletteIndex, trySkill, trySwitchPalette, useSubpalette } from './player';
import { renderer } from './scene';
import { G, closeFullMap, enableDragMode, enterLobby, lockPointer, pauseGame, resumeGame, showCamHint, toggleFullMap, toggleSlowMotion, toggleTestMode } from './state';
import { $, clamp } from './util';
import { initTuneButton, toggleTunePanel, tunePanelOpen } from './tune';

/* ================= INPUT ================= */
export var keys={},mouseDown=false;
export var joyVec={x:0,y:0};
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
addEventListener("blur",function(){keys={};mouseDragging=false;camDragId=null});
/* 重新載入/bfcache 還原重置：唔留㩒住嘅鍵/拖動/搖桿狀態 */
export function resetInputState(){
  keys={};mouseDown=false;mouseDragging=false;camDragId=null;
  joyVec.x=0;joyVec.y=0;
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

