// @ts-nocheck
// 由單檔 prototype 機械拆分而來，行為與原版一致；型別逐步補上。
import * as THREE from 'three';
import { $, rand } from './util';

/* ================= THREE SETUP ================= */
export var renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:"high-performance"});
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.75));
renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
renderer.outputColorSpace=THREE.SRGBColorSpace;
$("game").appendChild(renderer.domElement);
export var scene=new THREE.Scene();
scene.fog=new THREE.Fog(0x9fd8ff,55,150);
export var camera=new THREE.PerspectiveCamera(58,innerWidth/innerHeight,.1,400);
addEventListener("resize",function(){camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});

/* cel-shading gradient map: 4 hard steps */
export var gradData=new Uint8Array([90,150,210,255]);
export var gradientMap=new THREE.DataTexture(gradData,4,1,THREE.RedFormat);
gradientMap.minFilter=THREE.NearestFilter;gradientMap.magFilter=THREE.NearestFilter;gradientMap.needsUpdate=true;
export var OUTLINE_MAT=new THREE.MeshBasicMaterial({color:0x0a0a18,side:THREE.BackSide});
export function toon(color,emissive){return new THREE.MeshToonMaterial({color:color,gradientMap:gradientMap,emissive:emissive||0x000000})}
export function glowMat(color,op){return new THREE.MeshBasicMaterial({color:color,transparent:true,opacity:op==null?.9:op,blending:THREE.AdditiveBlending,depthWrite:false})}
/* add a toon part with inverted-hull black outline; returns mesh */
export function part(parent,geo,color,x,y,z,o){
  o=o||{};var m=new THREE.Mesh(geo,o.mat||toon(color,o.emissive));
  m.position.set(x||0,y||0,z||0);
  if(o.rx)m.rotation.x=o.rx;if(o.ry)m.rotation.y=o.ry;if(o.rz)m.rotation.z=o.rz;
  if(o.sx||o.sy||o.sz)m.scale.set(o.sx||1,o.sy||1,o.sz||1);
  m.castShadow=o.shadow!==false;m.receiveShadow=!!o.receive;
  if(o.outline!==false&&!o.mat){var ol=new THREE.Mesh(geo,OUTLINE_MAT);var s=o.ol||1.055;ol.scale.set(s,s,s);m.add(ol)}
  parent.add(m);return m;
}
export function box(w,h,d){return new THREE.BoxGeometry(w,h,d)}
export function sph(r,w,h){return new THREE.SphereGeometry(r,w||18,h||14)}
export function cyl(rt,rb,h,s){return new THREE.CylinderGeometry(rt,rb,h,s||16)}
export function cone(r,h,s){return new THREE.ConeGeometry(r,h,s||14)}

/* lights: hard anime key + sky fill */
export var sun=new THREE.DirectionalLight(0xffffff,2.6);
sun.position.set(28,42,18);sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);
sun.shadow.camera.left=-42;sun.shadow.camera.right=42;sun.shadow.camera.top=42;sun.shadow.camera.bottom=-42;
sun.shadow.camera.far=120;sun.shadow.bias=-0.0004;
scene.add(sun);scene.add(sun.target);
export var hemi=new THREE.HemisphereLight(0xbfe6ff,0x3a5a8a,1.15);
scene.add(hemi);
export var rim=new THREE.DirectionalLight(0x7dd7ff,.9);rim.position.set(-24,16,-30);scene.add(rim);
/* 任務場景燈光色調：quest.map.theme 揀，唔填 = 預設冰原日光。
   只改燈光/霧色，arena 模型共用。 */
export function setThemeTint(theme){
  if(theme==="furnace"){
    sun.color.setHex(0xffd9b0);hemi.color.setHex(0xffc9a0);hemi.groundColor.setHex(0x5a3226);
    rim.color.setHex(0xff8a3d);scene.fog.color.setHex(0xe8b48f);
  }else{
    sun.color.setHex(0xffffff);hemi.color.setHex(0xbfe6ff);hemi.groundColor.setHex(0x3a5a8a);
    rim.color.setHex(0x7dd7ff);scene.fog.color.setHex(0x9fd8ff);
  }
}

/* flat-color sky dome + anime clouds（skyGroup 跟玩家移動，長地圖唔穿出天空球） */
export var skyGroup=new THREE.Group();scene.add(skyGroup);
(function(){
  var c=document.createElement("canvas");c.width=16;c.height=256;var g=c.getContext("2d");
  var gr=g.createLinearGradient(0,0,0,256);
  gr.addColorStop(0,"#1e7fe0");gr.addColorStop(.45,"#4db2ff");gr.addColorStop(.75,"#aee4ff");gr.addColorStop(1,"#e8f8ff");
  g.fillStyle=gr;g.fillRect(0,0,16,256);
  var tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
  var sky=new THREE.Mesh(new THREE.SphereGeometry(220,24,16),new THREE.MeshBasicMaterial({map:tex,side:THREE.BackSide,fog:false}));
  skyGroup.add(sky);
  var cloudMat=new THREE.MeshBasicMaterial({color:0xffffff,fog:false});
  for(var i=0;i<14;i++){
    var cl=new THREE.Group();var a=rand(0,Math.PI*2),r=rand(95,170);
    cl.position.set(Math.cos(a)*r,rand(34,62),Math.sin(a)*r);
    var n=3+Math.floor(rand(0,3));
    for(var j=0;j<n;j++){var s=new THREE.Mesh(sph(rand(4,9),14,10),cloudMat);
      s.position.set(j*rand(4,7)-n*2.6,rand(-1,1.4),rand(-2,2));s.scale.y=.42;cl.add(s)}
    skyGroup.add(cl);
  }
})();

