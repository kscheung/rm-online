// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { audioInit, toggleMute } from './audio';
import { beginCharge, releaseCharge, tryDash, tryElec, tryHeal, tryIce, tryJump, trySaber } from './player';
import { renderer } from './scene';
import { G, enableDragMode, lockPointer, pauseGame, resumeGame, showCamHint, startGame } from './state';
import { $, clamp } from './util';

/* ================= INPUT ================= */
export var keys={},mouseDown=false;
export var joyVec={x:0,y:0};
addEventListener("keydown",function(e){
  if(["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].indexOf(e.code)>=0)e.preventDefault();
  if(e.repeat)return;keys[e.code]=true;audioInit();
  if(G.mode==="title"&&(e.code==="Enter"||e.code==="Space")){startGame();return}
  if(G.mode==="over"&&e.code==="Enter"){startGame();return}
  if(e.code==="KeyP"||e.code==="Escape"){if(G.mode==="playing")pauseGame();else if(G.mode==="paused")resumeGame();return}
  if(G.mode!=="playing")return;
  if(e.code==="Space")tryJump();
  if(e.code==="ShiftLeft"||e.code==="ShiftRight")tryDash();
  if(e.code==="KeyF")trySaber();
  if(e.code==="Digit1")tryIce();
  if(e.code==="Digit2")tryElec();
  if(e.code==="KeyR")tryHeal();
  if(e.code==="KeyM")toggleMute();
});
addEventListener("keyup",function(e){keys[e.code]=false});
addEventListener("blur",function(){keys={};mouseDragging=false;camDragId=null});
export var lockActive=false;
document.addEventListener("pointerlockchange",function(){
  if(document.pointerLockElement){
    lockActive=true;G.dragMode=false;showCamHint(false);
  }else{
    var wasLocked=lockActive;lockActive=false;
    if(G.mode==="playing"){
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
  if(G.mode!=="playing")return;
  mouseDragging=true;lastPX=e.clientX;lastPY=e.clientY;
  /* retry the lock at most once in a while (e.g. keyboard-started game,
     or Chrome's post-Esc cooldown has passed); drag works regardless */
  if(!document.pointerLockElement&&!document.body.classList.contains("touch")
     &&performance.now()-G.lastLockTry>1600)lockPointer();
  if(e.button===0)beginCharge();
  if(e.button===2)trySaber();
});
addEventListener("mouseup",function(e){mouseDragging=false;if(e.button===0)releaseCharge()});
addEventListener("contextmenu",function(e){e.preventDefault()});
addEventListener("mousemove",function(e){
  if(G.mode!=="playing")return;
  if(document.pointerLockElement){
    G.camYaw-=e.movementX*.0026;G.camPitch=clamp(G.camPitch+e.movementY*.0022,-.25,1.05);
  }else if(mouseDragging){
    if(e.buttons===0){mouseDragging=false;return}
    G.camYaw-=(e.clientX-lastPX)*.0055;
    G.camPitch=clamp(G.camPitch+(e.clientY-lastPY)*.0047,-.25,1.05);
    lastPX=e.clientX;lastPY=e.clientY;
  }
});
/* drag-to-look (touch / pen): tracked by pointerId so it can run while
   the virtual joystick or a fire button is held with another finger */
export var camDragId=null,camDragX=0,camDragY=0;
renderer.domElement.addEventListener("pointerdown",function(e){
  if(e.pointerType==="mouse"||G.mode!=="playing")return;
  camDragId=e.pointerId;camDragX=e.clientX;camDragY=e.clientY;
  try{renderer.domElement.setPointerCapture(e.pointerId)}catch(err){}
});
addEventListener("pointermove",function(e){
  if(camDragId===null||e.pointerId!==camDragId||G.mode!=="playing")return;
  G.camYaw-=(e.clientX-camDragX)*.0065;
  G.camPitch=clamp(G.camPitch+(e.clientY-camDragY)*.0055,-.25,1.05);
  camDragX=e.clientX;camDragY=e.clientY;
});
export function endCamDrag(e){if(e.pointerId===camDragId)camDragId=null}
addEventListener("pointerup",endCamDrag);
addEventListener("pointercancel",endCamDrag);
/* keyboard camera fallback: Q/E or ←/→ yaw, ↑/↓ pitch */
export function updateKeyboardCamera(dt){
  var yawIn=0,pitchIn=0;
  if(keys.KeyQ||keys.ArrowLeft)yawIn+=1;
  if(keys.KeyE||keys.ArrowRight)yawIn-=1;
  if(keys.ArrowUp)pitchIn-=1;
  if(keys.ArrowDown)pitchIn+=1;
  if(yawIn)G.camYaw+=yawIn*2.5*dt;
  if(pitchIn)G.camPitch=clamp(G.camPitch+pitchIn*1.7*dt,-.25,1.05);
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
    b.addEventListener("pointerdown",function(e){e.preventDefault();audioInit();if(G.mode==="playing")down()});
    if(up)b.addEventListener("pointerup",function(e){e.preventDefault();up()});
    b.addEventListener("pointercancel",function(){if(up)up()});}
  bindBtn("tFire",beginCharge,releaseCharge);
  bindBtn("tSaber",trySaber);
  bindBtn("tDash",tryDash);
  bindBtn("tJump",tryJump);
})();
$("startBtn").addEventListener("click",startGame);
$("againBtn").addEventListener("click",startGame);
$("resumeBtn").addEventListener("click",resumeGame);
$("restartBtn1").addEventListener("click",startGame);
$("pauseBtn").addEventListener("click",function(){if(G.mode==="playing")pauseGame()});
$("muteBtn").addEventListener("click",function(){audioInit();toggleMute()});
$("slotIce").addEventListener("click",function(){audioInit();if(G.mode==="playing")tryIce()});
$("slotElec").addEventListener("click",function(){audioInit();if(G.mode==="playing")tryElec()});

