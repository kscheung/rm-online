// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
window.addEventListener("error",function(e){var b=document.getElementById("errbox");b.style.display="block";b.textContent="Error: "+(e.message||e.type);});
export var $=function(id){return document.getElementById(id)};
export function clamp(v,a,b){return v<a?a:v>b?b:v}
export function lerp(a,b,t){return a+(b-a)*t}
export function rand(a,b){return a+Math.random()*(b-a)}
export function angDiff(a,b){var d=(a-b)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;if(d<-Math.PI)d+=Math.PI*2;return d}
export function fmtTime(s){s=Math.floor(s);return (s<600?"0":"")+Math.floor(s/60)+":"+(s%60<10?"0":"")+(s%60)}
export var REDUCED=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if(window.matchMedia&&window.matchMedia("(pointer: coarse)").matches)document.body.classList.add("touch");
