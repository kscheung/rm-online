// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import { $, rand } from './util';

/* ================= AUDIO (WebAudio synth) ================= */
export var AC=null,muted=false;
export function audioInit(){if(!AC){try{AC=new (window.AudioContext||window.webkitAudioContext)()}catch(e){}}if(AC&&AC.state==="suspended")AC.resume()}
export function tone(f0,f1,dur,type,vol,delay){if(!AC||muted)return;var t=AC.currentTime+(delay||0);var o=AC.createOscillator(),g=AC.createGain();
  o.type=type||"square";o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(Math.max(20,f1),t+dur);
  g.gain.setValueAtTime(vol||.12,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);o.connect(g);g.connect(AC.destination);o.start(t);o.stop(t+dur+.02)}
export function noiseS(dur,vol,freq,delay){if(!AC||muted)return;var t=AC.currentTime+(delay||0);var len=Math.floor(AC.sampleRate*dur);
  var buf=AC.createBuffer(1,len,AC.sampleRate),d=buf.getChannelData(0);for(var i=0;i<len;i++)d[i]=(Math.random()*2-1)*(1-i/len);
  var src=AC.createBufferSource();src.buffer=buf;var f=AC.createBiquadFilter();f.type="lowpass";f.frequency.value=freq||1200;
  var g=AC.createGain();g.gain.value=vol||.2;src.connect(f);f.connect(g);g.connect(AC.destination);src.start(t)}
export var SFX={
  shoot:function(lv){tone(900+lv*350,180,.16+lv*.1,"square",.10+lv*.05);tone(1600,300,.1,"sawtooth",.05)},
  charge:function(lv){tone(lv?520:340,lv?1180:760,.22,"sine",.10)},
  saber:function(n){noiseS(.16,.14,5200);tone(1200+n*250,2400+n*300,.14,"sawtooth",.045)},
  hit:function(){tone(300,90,.08,"square",.09);noiseS(.06,.08,2600)},
  hurt:function(){tone(220,70,.22,"sawtooth",.16);noiseS(.15,.14,900)},
  dash:function(){noiseS(.22,.13,3200);tone(500,1100,.18,"sine",.05)},
  jump:function(){tone(300,640,.16,"sine",.07)},
  boom:function(big){noiseS(big?.8:.45,big?.4:.26,big?500:800);tone(big?90:130,32,big?.8:.45,"sine",.32)},
  ice:function(){for(var i=0;i<5;i++)tone(rand(1500,2400),rand(700,1000),.14,"triangle",.06,i*.03);noiseS(.25,.1,6000)},
  elec:function(){for(var i=0;i<6;i++)tone(rand(1800,3200),rand(300,700),.09,"sawtooth",.07,i*.035);noiseS(.3,.12,7000)},
  heal:function(){[523,659,784,1046].forEach(function(f,i){tone(f,f,.18,"sine",.09,i*.09)})},
  ja:function(){tone(1046,1046,.1,"square",.09);tone(1568,1568,.16,"square",.09,.07)},
  warn:function(){for(var i=0;i<3;i++){tone(392,392,.22,"square",.12,i*.34);tone(311,311,.22,"square",.12,i*.34+.17)}},
  teleport:function(){tone(1400,200,.3,"sine",.08);tone(200,1600,.3,"sine",.06,.05)},
  empty:function(){tone(180,120,.12,"square",.08)}
};

export function toggleMute(){muted=!muted;$("muteBtn").textContent=muted?"✕":"♪"}
