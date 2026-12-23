// @ts-nocheck
// Mixamo GLB Hunter 接入層（預先整好，等動作檔到就即刻試）：
// 啟動時嘗試載入 models/hunter.glb（相對路徑，配合 base './'；
// 單檔預覽會注入 window.__RM_HUNTER_GLB_B64__，優先用注入版）。
// 載唔到 / 檔案唔存在 / 解析失敗 / 冇可用 clip，一律靜默 fallback
// 去程序 Hunter，行為同未接入之前完全一樣，唔彈 error 阻住遊戲。
// 成功就隱藏程序模型、GLB 模型做玩家（大廳+任務+背包預覽共用
// 同一份載入結果），AnimationMixer 狀態混合跟返現有狀態機；
// 判定時機、速度、數值、鏡頭、存檔、測試模式全部唔郁，
// dt 已經俾 loop 縮放（慢動作 x0.3 / hitstop），mixer 照跟。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { buildBuster, buildSaberHilt } from './characters';
import { OUTLINE_MAT, box, cone, cyl, glowMat, gradientMap, sph, toon } from './scene';
import { TUNE } from './tune';

/* 程序 Hunter 實測高約 3.57（含頭冠，盔頂約 3.34）；GLB（Y Bot
   約 1.8m）縮放到呢個高度，先至同鏡頭/斬弧/炮口高度對得返，
   唔使改任何判定。想細隻啲改呢個常數就得。 */
export var GLB_TARGET_HEIGHT = 3.25;
var GLB_URL = 'models/hunter.glb';
var GLB_B64_URL = 'models/hunter.glb.b64'; /* GitHub snapshot 只入 UTF-8，正式版用 base64 文字版 */
/* Astra 手炮 AzureBuster.glb（90KB）：同 hunter 一樣二進制唔入
   snapshot，commit 時帶 azure-buster.glb.b64 文字版上線；
   單檔預覽由 make-preview 注入 __RM_BUSTER_GLB_B64__。
   載唔到就 fallback 程序手炮，唔阻遊戲。 */
var BUSTER_URL = 'models/azure-buster.glb';
var BUSTER_B64_URL = 'models/azure-buster.glb.b64';
var busterBuilt = null;   /* 載入成功嘅 AzureBuster（buildBuster 同形 refs） */
var busterSource = null;  /* injected | fetch | fallback */
var LOOP_CLIPS = { idle: 1, run: 1, fall: 1 };
/* one-shot clip 播完嘅目標秒數：clip 本身長過 gameplay 窗口
   （揮劍判定 .34s、Dash .24s…）就加速播，唔拖慢手感；
   判定時機本身唔變，純表現。 */
var FIT_SECONDS = {
  slash1: .5, slash2: .5, slash3: .5, spin: .55, shoot: 1.0,
  hurt: .45, roll: .5, death: 1.8
};
/* 跳躍到頂過渡（用戶報告唔順，量度確認）：
   jump clip 本身係完整跳躍（0–.33 蹲、.42–.82 上升到頂、
   .88–1.25 下降、1.33 落地蹲、之後回復，hipsY 峰值 ~.79s）。
   舊做法加速 3.42 倍播（fit .55s），物理 vy 8.8/g23 到頂要
   .383s，clip 嗰陣已經播到 1.30s 落地姿勢，再喺 vy<=1 用
   .12s 切 fall——兩姿勢主要關節平均差 ~54°，逐幀最大跳變
   29°/幀（60fps 模擬），所以到頂唔順。
   新做法：jump clip 唔再自己播，改用 vy scrub 對齊物理
   （vy 8.8→clip .50 起跳離地格、vy 2.2→.76 近頂格），
   vy +2.2 至 -2.8（約 .22s）crossfade 去 fall，fade 期間
   jump clip 繼續 scrub 到 1.02 下降格，姿勢差細好多。
   物理/高度/判定唔郁，純動作。 */
var AIR_BLEND_VY_HI = 2.2, AIR_BLEND_VY_LO = -2.8, AIR_BLEND_FADE = .22;
function jumpClipTime(vy) {
  if (vy >= AIR_BLEND_VY_HI)
    return .50 + THREE.MathUtils.clamp((8.8 - vy) / (8.8 - AIR_BLEND_VY_HI), 0, 1) * (.76 - .50);
  return .76 + THREE.MathUtils.clamp(
    (AIR_BLEND_VY_HI - vy) / (AIR_BLEND_VY_HI - AIR_BLEND_VY_LO), 0, 1) * (1.02 - .76);
}
/* shoot clip（Mixamo Standing 1H Magic Attack 01）量度：
   40–60% 右臂完全前伸（reach .99–1.0）、前臂對前方 9–19°、
   左臂向後平衡，45% 最伸展；蓄力定格喺呢格附近，
   再加下面瞄準姿勢修正鎖正炮口，唔靠 clip 本身準唔準。 */
var SHOOT_FREEZE = .48;
/* 缺 clip 時用最接近嘅頂上，唔好 crash；全部缺先至留低現有動作 */
var FALLBACK = {
  idle: ['run'], run: ['idle'], jump: ['fall', 'idle'], fall: ['jump', 'idle'],
  slash1: ['slash2', 'slash3', 'spin', 'idle'], slash2: ['slash1', 'slash3', 'spin', 'idle'],
  slash3: ['slash1', 'slash2', 'spin', 'idle'], spin: ['slash1', 'slash2', 'idle'],
  shoot: ['idle'], hurt: ['idle'], roll: ['run', 'idle'], death: ['hurt', 'idle']
};

var state = {
  status: 'idle', /* idle | loading | ready | fallback */
  source: null,   /* injected | fetch */
  clips: [], current: null, requested: null,
  height: 0, scale: 0, facingDeg: 0, error: null, attachAngleDeg: null
};
var wrap = null;          /* 縮放+轉向 wrapper，掛喺 hero.grp 入面 */
var mixer = null, actions = {}, currentAction = null;
var weaponRefs = null;    /* GLB 版武器 refs（同程序 refs 同名） */
var prev = { saberT: 0, attackAnimT: 0, hurtT: 0, dashT: 0 };
var prevGrounded = true;
var saberGraceT = 0, lastSaberClip = null;
var aimBones = null;      /* 瞄準修正用骨（setupModel 時 cache） */
var aimW = 0;             /* 瞄準修正權重 0..1，平滑 blend in/out */
var supportW = 0;         /* 原地雙手壓炮權重 0..1（企定射擊先入） */
var saberRunW = 0;        /* 持劍跑姿修正權重 0..1（見 applySaberRunPose） */
var saberHurtW = 0;       /* 持劍受傷姿勢修正權重 0..1（見 applySaberHurtPose） */
var legBones = null;      /* idle 釘腳 IK 用腿骨（setupModel 時 cache） */
var idleFootTargets = null; /* idle 平均站姿腳踝位（wrap 本地座標） */
var idleHipsTarget = null;  /* idle 平均骨盆位（wrap 本地；蓄力抬返高度用） */
var idleFootQuats = null;   /* idle 平均腳掌方向（wrap 本地 quaternion） */
var idlePinW = 1;         /* idle 釘腳權重 0..1，進出 idle 平滑 blend */
var idleT = 1;            /* 連續 idle 咗幾耐（入 idle 等 crossfade 完先釘） */
var recoilT = 0, recoilStr = 0;
var lastAimDir = null;   /* applyAimPose 最近瞄準方向（手炮對齊用） */
var rightModelParts = []; /* AzureHero 右 Gauntlet/Glove（+描邊）：手炮時隱藏 */

export function isGlbActive() { return state.status === 'ready'; }
export function glbInfo() {
  var info = {
    status: state.status, source: state.source, clips: state.clips.slice(),
    current: state.current, requested: state.requested,
    height: +state.height.toFixed(3), scale: +state.scale.toFixed(3),
    facingDeg: +state.facingDeg.toFixed(1), error: state.error,
    attachAngleDeg: state.attachAngleDeg,
    actionTime: currentAction ? +currentAction.time.toFixed(3) : null,
    actionWeight: currentAction ? +currentAction.getEffectiveWeight().toFixed(3) : null,
    actionTimeScale: currentAction ? +currentAction.timeScale.toFixed(3) : null,
    busterSource: busterSource,
    jumpTime: actions.jump ? +actions.jump.time.toFixed(3) : null,
    jumpWeight: actions.jump ? +actions.jump.getEffectiveWeight().toFixed(3) : null,
    fallWeight: actions.fall ? +actions.fall.getEffectiveWeight().toFixed(3) : null
  };
  if (wrap && weaponRefs) {
    wrap.updateMatrixWorld(true);
    info.weapon = weaponMeasure(weaponRefs.buster, 'mixamorigRightHand', 'mixamorigRightForeArm');
    /* 手炮取代前臂量度：炮軸中心距前臂軸（肘->腕線）+ 尾/炮口
       沿前臂軸位置（0=肘、1=腕，尾應 ~0、炮口 >1） */
    if (aimBones && aimBones.rFore && aimBones.rHand) {
      var eP = new THREE.Vector3(), wP = new THREE.Vector3();
      aimBones.rFore.getWorldPosition(eP); aimBones.rHand.getWorldPosition(wP);
      var fa = wP.clone().sub(eP), fl = fa.length(); fa.normalize();
      var axisPt = function (z) {
        return weaponRefs.buster.localToWorld(new THREE.Vector3(0, .05, z));
      };
      var proj = function (pt) {
        var rel = pt.clone().sub(eP);
        return {
          along: +(rel.dot(fa) / fl).toFixed(3),
          dist: +rel.addScaledVector(fa, -rel.dot(fa)).length().toFixed(4)
        };
      };
      info.busterForearm = {
        forearmLen: +fl.toFixed(3),
        center: proj(axisPt(.075)), tail: proj(axisPt(-.48)),
        muzzle: proj(axisPt(.63)),
        gauntletVisible: rightModelParts.length
          ? rightModelParts.some(function (o) { return o.visible; }) : null
      };
    }
    /* AzureBuster 量度：世界尺寸、炮口世界位、武器色環顏色 */
    /* 炮身本體尺寸：唔計蓄力光球/武器色環（visible 時會撐大 bbox） */
    var bbB = new THREE.Box3();
    weaponRefs.buster.traverse(function (o) {
      if (o.isMesh && o !== weaponRefs.chargeOrb &&
          o !== weaponRefs.chargeHalo && o !== weaponRefs.busterRing)
        bbB.expandByObject(o);
    });
    var szB = bbB.getSize(new THREE.Vector3());
    info.busterSize = [+szB.x.toFixed(3), +szB.y.toFixed(3), +szB.z.toFixed(3)];
    if (weaponRefs.muzzle) {
      var mp = new THREE.Vector3();
      weaponRefs.muzzle.getWorldPosition(mp);
      info.muzzleWorld = [+mp.x.toFixed(3), +mp.y.toFixed(3), +mp.z.toFixed(3)];
    }
    if (weaponRefs.busterRing && weaponRefs.busterRing.material)
      info.busterRingColor = '#' + weaponRefs.busterRing.material.color.getHexString();
    info.saberRunW = +saberRunW.toFixed(3);
    info.saberHurtW = +saberHurtW.toFixed(3);
    if (weaponRefs.blade && weaponRefs.blade.material)
      info.bladeColor = '#' + weaponRefs.blade.material.color.getHexString();
    if (weaponRefs.bladeGlow && weaponRefs.bladeGlow.material)
      info.bladeGlowColor = '#' + weaponRefs.bladeGlow.material.color.getHexString();
    info.saber = weaponMeasure(weaponRefs.hilt, 'mixamorigRightHand', 'mixamorigRightForeArm');
    var bb = new THREE.Box3().setFromObject(wrap);
    info.bboxMinY = +bb.min.y.toFixed(3);
    info.bboxHeight = +(bb.max.y - bb.min.y).toFixed(3);
    /* 瞄準量度：炮口軸對角色前方角度 + 右臂伸展比（1=完全伸直） */
    var wq2 = new THREE.Quaternion(); wrap.getWorldQuaternion(wq2);
    var fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(wq2); fwd.y = 0; fwd.normalize();
    var bq = new THREE.Quaternion(); weaponRefs.buster.getWorldQuaternion(bq);
    var bz = new THREE.Vector3(0, 0, 1).applyQuaternion(bq);
    if (info.saber && info.saber.dir) {
      var sd = new THREE.Vector3().fromArray(info.saber.dir);
      info.saber.angleToForwardDeg = +(Math.acos(
        THREE.MathUtils.clamp(sd.dot(fwd), -1, 1)) * 180 / Math.PI).toFixed(1);
      info.saber.forwardDot = +sd.dot(fwd).toFixed(3);
    }
    info.aimW = +aimW.toFixed(3);
    info.busterAngleToForwardDeg =
      +(Math.acos(THREE.MathUtils.clamp(bz.dot(fwd), -1, 1)) * 180 / Math.PI).toFixed(1);
    if (aimBones && aimBones.rArm && aimBones.rFore && aimBones.rHand) {
      var sp = new THREE.Vector3(), ep = new THREE.Vector3(), hp2 = new THREE.Vector3();
      aimBones.rArm.getWorldPosition(sp); aimBones.rFore.getWorldPosition(ep);
      aimBones.rHand.getWorldPosition(hp2);
      var armLen = sp.distanceTo(ep) + ep.distanceTo(hp2);
      info.rightArmReach = armLen > 0 ? +(sp.distanceTo(hp2) / armLen).toFixed(3) : null;
    }
    /* idle 釘腳量度：雙腳踝喺角色本地座標（遊戲單位）+ 釘腳權重 */
    if (legBones && wrap.parent) {
      info.idlePinW = +idlePinW.toFixed(3);
      info.feet = {};
      ['L', 'R'].forEach(function (s) {
        var fp3 = new THREE.Vector3();
        legBones[s].foot.getWorldPosition(fp3);
        var local = wrap.parent.worldToLocal(fp3);
        info.feet[s] = [+local.x.toFixed(4), +local.y.toFixed(4), +local.z.toFixed(4)];
      });
    }
    /* 腳姿量度：腳尖 yaw（0=向前、左腳+外八/右腳-外八）、
       膝方向 yaw + 膝向前凸出量、腳尖高（貼地檢查） */
    if (legBones && wrap.parent) {
      info.feetPose = {};
      ['L', 'R'].forEach(function (s) {
        var leg = legBones[s];
        var loc = function (bone) {
          var p = new THREE.Vector3(); bone.getWorldPosition(p);
          return wrap.parent.worldToLocal(p);
        };
        var H = loc(leg.up), K = loc(leg.lo), A = loc(leg.foot);
        var Toe = leg.toe ? loc(leg.toe) : null;
        var yaw = function (x, z) {
          return +(Math.atan2(x, z) * 180 / Math.PI).toFixed(1);
        };
        var midX = (H.x + A.x) / 2, midZ = (H.z + A.z) / 2;
        info.feetPose[s] = {
          hipY: +H.y.toFixed(3),
          knee: [+K.x.toFixed(3), +K.y.toFixed(3), +K.z.toFixed(3)],
          ankle: [+A.x.toFixed(3), +A.y.toFixed(3), +A.z.toFixed(3)],
          toe: Toe ? [+Toe.x.toFixed(3), +Toe.y.toFixed(3), +Toe.z.toFixed(3)] : null,
          toeYawDeg: Toe ? yaw(Toe.x - A.x, Toe.z - A.z) : null,
          kneeYawDeg: yaw(K.x - midX, K.z - midZ),
          kneeOffset: +Math.hypot(K.x - midX, K.z - midZ).toFixed(3)
        };
      });
      info.feetPose.stanceWidth = +Math.abs(
        info.feetPose.L.ankle[0] - info.feetPose.R.ankle[0]).toFixed(3);
    }
    /* 原地壓炮量度：權重、左手腕同炮頂壓點距離、胸 yaw */
    info.supportW = +supportW.toFixed(3);
    if (aimBones && aimBones.lHand && weaponRefs.buster) {
      var lh = new THREE.Vector3(); aimBones.lHand.getWorldPosition(lh);
      var tp = weaponRefs.buster.localToWorld(new THREE.Vector3(.14, .36, -.28));
      info.leftHandToSupport = +lh.distanceTo(tp).toFixed(3);
      var bp2 = new THREE.Vector3(); weaponRefs.buster.getWorldPosition(bp2);
      info.leftHandToBusterAxis = +Math.hypot(
        lh.clone().sub(bp2).addScaledVector(fwd, -lh.clone().sub(bp2).dot(fwd)).length()
      ).toFixed(3);
    }
    /* 左臂高度量度：肘要低過肩同頭，前臂唔好橫過視線。
       高度用角色本地 y；視線距離係左前臂線段去頭部向前射線
       （頭至前方 3 單位）嘅最短距離，越大越唔遮。 */
    if (aimBones && aimBones.lArm && aimBones.lFore && aimBones.lHand &&
        aimBones.head && wrap.parent) {
      var ls = new THREE.Vector3(), le = new THREE.Vector3(),
        lw = new THREE.Vector3(), hd = new THREE.Vector3();
      aimBones.lArm.getWorldPosition(ls); aimBones.lFore.getWorldPosition(le);
      aimBones.lHand.getWorldPosition(lw); aimBones.head.getWorldPosition(hd);
      var toLocalY = function (p) {
        return wrap.parent.worldToLocal(p.clone()).y;
      };
      var segDist = function (p1, p2, p3, p4) {
        var d1 = p2.clone().sub(p1), d2 = p4.clone().sub(p3),
          r = p1.clone().sub(p3);
        var a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
        var s = 0, t = 0;
        if (a > 1e-8 && e > 1e-8) {
          var c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b;
          s = den > 1e-8 ? THREE.MathUtils.clamp((b * f - c * e) / den, 0, 1) : 0;
          t = (b * s + f) / e;
          if (t < 0) { t = 0; s = THREE.MathUtils.clamp(-c / a, 0, 1); }
          else if (t > 1) { t = 1; s = THREE.MathUtils.clamp((b - c) / a, 0, 1); }
        }
        return p1.clone().addScaledVector(d1, s)
          .distanceTo(p3.clone().addScaledVector(d2, t));
      };
      info.leftArmPose = {
        shoulderY: +toLocalY(ls).toFixed(3),
        elbowY: +toLocalY(le).toFixed(3),
        handY: +toLocalY(lw).toFixed(3),
        headY: +toLocalY(hd).toFixed(3),
        elbowBelowShoulder: +(toLocalY(ls) - toLocalY(le)).toFixed(3),
        elbowBelowHead: +(toLocalY(hd) - toLocalY(le)).toFixed(3),
        forearmToSight: +segDist(le, lw, hd,
          hd.clone().addScaledVector(fwd, 3)).toFixed(3),
        upperArmToSight: +segDist(ls, le, hd,
          hd.clone().addScaledVector(fwd, 3)).toFixed(3)
      };
    }
    if (aimBones && aimBones.lArm && aimBones.rArm) {
      var lp2 = new THREE.Vector3(), rp2 = new THREE.Vector3();
      aimBones.lArm.getWorldPosition(lp2); aimBones.rArm.getWorldPosition(rp2);
      var ld = lp2.sub(rp2); ld.y = 0;
      if (ld.lengthSq() > 1e-6) {
        ld.normalize();
        var cf = new THREE.Vector3().crossVectors(ld, new THREE.Vector3(0, 1, 0)).normalize();
        info.chestYawDeg = +(Math.atan2(
          new THREE.Vector3().crossVectors(fwd, cf).y, fwd.dot(cf)) * 180 / Math.PI).toFixed(1);
      }
    }
    /* 下身/頭部穩定量度：骨盆 yaw（對角色前方，0=正向）+
       骨盆 roll + 頭 roll（0=直立，+ = 向左傾） */
    if (legBones) {
      var plp = new THREE.Vector3(), prp = new THREE.Vector3();
      legBones.L.up.getWorldPosition(plp); legBones.R.up.getWorldPosition(prp);
      var pLeft = plp.sub(prp);
      if (pLeft.lengthSq() > 1e-6) {
        pLeft.normalize();
        info.hipsRollDeg = +(Math.asin(THREE.MathUtils.clamp(pLeft.y, -1, 1)) * 180 / Math.PI).toFixed(1);
        pLeft.y = 0; pLeft.normalize();
        var pFwd = new THREE.Vector3().crossVectors(pLeft, new THREE.Vector3(0, 1, 0)).normalize();
        info.hipsYawDeg = +(Math.atan2(
          new THREE.Vector3().crossVectors(fwd, pFwd).y, fwd.dot(pFwd)) * 180 / Math.PI).toFixed(1);
      }
    }
    if (aimBones && aimBones.head) {
      var hq4 = new THREE.Quaternion(); aimBones.head.getWorldQuaternion(hq4);
      var hUp = new THREE.Vector3(0, 1, 0).applyQuaternion(hq4);
      var rgt = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
      info.headRollDeg = +(Math.atan2(hUp.dot(rgt), hUp.y) * 180 / Math.PI).toFixed(1);
    }
    /* 頭部 yaw 對角色前方（瞄準穩定驗證；+ = 望向左） */
    if (aimBones && aimBones.head) {
      var hq2 = new THREE.Quaternion(); aimBones.head.getWorldQuaternion(hq2);
      var hf = new THREE.Vector3(0, 0, 1).applyQuaternion(hq2); hf.y = 0;
      if (hf.lengthSq() > 1e-6) {
        hf.normalize();
        info.headYawDeg = +(Math.atan2(
          new THREE.Vector3().crossVectors(fwd, hf).y, fwd.dot(hf)) * 180 / Math.PI).toFixed(1);
      }
    }
  }
  return info;
}
/* 量度武器 +Z 軸同前臂方向嘅夾角（手炮取代前臂應該接近 0°；
   光劍手握應該接近 90°）。光劍另量劍刃對拇指側握劍軸
   （尾指骨 -> 食指骨）夾角，應該接近 0°，唔係手背側。 */
function weaponMeasure(weaponGrp, handName, foreName) {
  if (!weaponGrp || !wrap) return null;
  var hand = findBone(wrap, handName), fore = findBone(wrap, foreName);
  if (!hand || !fore) return null;
  var hp = new THREE.Vector3(), fp = new THREE.Vector3();
  hand.getWorldPosition(hp); fore.getWorldPosition(fp);
  var armDir = hp.clone().sub(fp).normalize();
  var wq = new THREE.Quaternion(); weaponGrp.getWorldQuaternion(wq);
  var wz = new THREE.Vector3(0, 0, 1).applyQuaternion(wq);
  var wy = new THREE.Vector3(0, 1, 0).applyQuaternion(wq);
  var out = {
    angleToForearmDeg: +(Math.acos(THREE.MathUtils.clamp(wz.dot(armDir), -1, 1)) * 180 / Math.PI).toFixed(1),
    finUpDot: +wy.y.toFixed(3), visible: weaponGrp.visible,
    dir: [+wz.x.toFixed(3), +wz.y.toFixed(3), +wz.z.toFixed(3)]
  };
  var idx = findBone(hand, 'mixamorigRightHandIndex1');
  var pky = findBone(hand, 'mixamorigRightHandPinky1');
  if (idx && pky) {
    var ip = new THREE.Vector3(), pp = new THREE.Vector3();
    idx.getWorldPosition(ip); pky.getWorldPosition(pp);
    var thumbAxis = ip.sub(pp); /* 原始握劍軸，唔投影（手腕彎曲時
      劍刃同前臂夾角自然偏離 90°，但同握劍軸保持對齊） */
    if (thumbAxis.lengthSq() > 1e-8) {
      thumbAxis.normalize();
      out.angleToThumbAxisDeg = +(Math.acos(
        THREE.MathUtils.clamp(wz.dot(thumbAxis), -1, 1)) * 180 / Math.PI).toFixed(1);
      out.thumbAxis = [+thumbAxis.x.toFixed(3), +thumbAxis.y.toFixed(3),
        +thumbAxis.z.toFixed(3)];
    }
  }
  /* 劍柄 grp 原點 = 掌心 + 掌心法線 × .11（向掌內移，入手指
     包住嗰邊；同 attachWeapon grip90 同一公式）。量度 inward
     投影驗證成把劍入咗掌內，唔係浮手背外側；劍柄長度還原
     最初原長 .34（本地 z=-.17..17，guard 前端 z=.205）。 */
  var bases = ['Index1', 'Middle1', 'Ring1', 'Pinky1']
    .map(function (n) { return findBone(hand, 'mixamorigRightHand' + n); })
    .filter(Boolean);
  if (bases.length === 4) {
    var avg2 = new THREE.Vector3();
    var basePos = bases.map(function (b) {
      var p = new THREE.Vector3(); b.getWorldPosition(p); avg2.add(p); return p;
    });
    avg2.multiplyScalar(1 / bases.length);
    var palm = hp.clone().add(avg2.sub(hp).multiplyScalar(.55));
    var hiltC = new THREE.Vector3(); weaponGrp.getWorldPosition(hiltC);
    out.palmCenter = [+palm.x.toFixed(3), +palm.y.toFixed(3), +palm.z.toFixed(3)];
    out.hiltCenter = [+hiltC.x.toFixed(3), +hiltC.y.toFixed(3), +hiltC.z.toFixed(3)];
    out.hiltToPalmDist = +hiltC.distanceTo(palm).toFixed(4);
    var projAxis = function (pt) { return pt.clone().sub(palm).dot(wz); };
    var tailW = weaponGrp.localToWorld(new THREE.Vector3(0, 0, -.17));
    var blackFrontW = weaponGrp.localToWorld(new THREE.Vector3(0, 0, .17));
    var guardW = weaponGrp.localToWorld(new THREE.Vector3(0, 0, .205));
    /* 掌心法線（同 attachWeapon 同一計法：握劍軸 × 腕->指基，
       拇指骨定符號指向掌側）；inwardProj = 劍柄原點沿法線
       入掌幾多，正數 = 入咗掌內、唔係手背外側 */
    var fingerDir2 = avg2.clone().normalize(); /* avg2 已係 .55×(指基平均-腕骨) 向量 */
    var palmNormal2 = new THREE.Vector3()
      .crossVectors(wz, fingerDir2).normalize();
    var thumb2 = findBone(hand, 'mixamorigRightHandThumb1');
    if (thumb2) {
      var tp2 = new THREE.Vector3(); thumb2.getWorldPosition(tp2);
      if (palmNormal2.dot(tp2.sub(palm)) < 0) palmNormal2.negate();
    }
    out.palmNormal = [+palmNormal2.x.toFixed(3), +palmNormal2.y.toFixed(3),
      +palmNormal2.z.toFixed(3)];
    out.inwardProj = +hiltC.clone().sub(palm).dot(palmNormal2).toFixed(4);
    out.axisProj = {
      pinky: +projAxis(basePos[3]).toFixed(3),
      index: +projAxis(basePos[0]).toFixed(3),
      hiltTail: +projAxis(tailW).toFixed(3),
      blackFront: +projAxis(blackFrontW).toFixed(3),
      guardFront: +projAxis(guardW).toFixed(3),
      hiltLength: +(projAxis(blackFrontW) - projAxis(tailW)).toFixed(3)
    };
  }
  return out;
}
function findBone(root, runtimeName) {
  /* Three 載入 GLB 會剝走骨名冒號：mixamorig:Hips -> mixamorigHips；
     保險起見冒號版同後綴版都試 */
  var found = root.getObjectByName(runtimeName);
  if (found) return found;
  var colon = runtimeName.replace('mixamorig', 'mixamorig:');
  found = root.getObjectByName(colon);
  if (found) return found;
  var suffix = runtimeName.replace('mixamorig', '');
  root.traverse(function (o) { if (!found && o.name && o.name.endsWith(suffix)) found = o; });
  return found;
}

/* ---------- cel shading + 描邊 ---------- */
/* 描邊：skinned mesh 唔可以用程序版嗰種 scale 放大（原點喺腳底，
   放大會成個人向上移），改用 vertex shader 沿 normal 外推，
   skinning 之前外推、骨骼照常帶住走。成本：每個 mesh 多一個
   draw call（GLB 通常 1-3 個 mesh，唔貴）。 */
var glbOutlineMat = new THREE.MeshBasicMaterial({ color: 0x0a0a18, side: THREE.BackSide });
glbOutlineMat.onBeforeCompile = function (shader) {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    '#include <begin_vertex>\ntransformed += normal * 0.012;');
};
glbOutlineMat.customProgramCacheKey = function () { return 'glb-outline'; };
function toonify(root) {
  var meshes = [];
  root.traverse(function (o) { if (o.isMesh) meshes.push(o); });
  meshes.forEach(function (mesh) {
    var mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    var toonMats = mats.map(function (m) {
      /* 素體染色（簡樸原始裝備配色）：Y Bot 兩件 skinned mesh
         無貼圖——Alpha_Surface 染淺青（四肢/腰腹露出來嘅素體）、
         Alpha_Joints 關節球染深色（膝/肘黑關節）。深藍裝甲件
         由 buildBaseArmor 掛骨包住頭/胸/肩/前臂/骨盆/脛。
         有貼圖嘅模型唔染，免得 color 乘 map 變色。 */
      var dye = null;
      /* 有 vertex colors 嘅模型（AzureHero 分件裝甲）本身有配色，
         唔好染，color 乘 vertex color 會成身變青 */
      if (mesh.isSkinnedMesh && !(m && m.map) && !(m && m.vertexColors))
        dye = /joint/i.test(mesh.name || '') ? 0x1a2438 : 0x63c7dd;
      var t = new THREE.MeshToonMaterial({
        color: dye != null ? new THREE.Color(dye)
          : m && m.color ? m.color.clone() : new THREE.Color(0xffffff),
        gradientMap: gradientMap,
        map: m && m.map ? m.map : null,
        emissive: m && m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
        emissiveIntensity: m && m.emissiveIntensity != null ? m.emissiveIntensity : 1,
        transparent: !!(m && m.transparent),
        opacity: m && m.opacity != null ? m.opacity : 1,
        alphaTest: m && m.alphaTest ? m.alphaTest : 0,
        vertexColors: !!(m && m.vertexColors),
        side: m && m.side != null ? m.side : THREE.FrontSide
      });
      return t;
    });
    mesh.material = Array.isArray(mesh.material) ? toonMats : toonMats[0];
    mesh.castShadow = true;
    mesh.frustumCulled = false; /* 骨骼郁動時 bind bbox 唔準，唔好俾人 cull 走 */
    /* 描邊 clone：共用 geometry，skinned 就 bind 同一副 skeleton */
    var outline;
    if (mesh.isSkinnedMesh) {
      outline = new THREE.SkinnedMesh(mesh.geometry, glbOutlineMat);
      outline.bind(mesh.skeleton, mesh.bindMatrix);
    } else {
      outline = new THREE.Mesh(mesh.geometry, glbOutlineMat);
    }
    outline.position.copy(mesh.position);
    outline.quaternion.copy(mesh.quaternion);
    outline.scale.copy(mesh.scale);
    outline.frustumCulled = false;
    outline.name = (mesh.name || 'mesh') + '__outline';
    if (mesh.parent) mesh.parent.add(outline);
  });
}

/* ---------- 武器掛手骨 ----------
   Mixamo 揮劍/射擊 clip 都係右手持械，所以 GLB 版手炮同光劍
   都掛右手、跟 palette 顯示其中一件（程序版係雙手各一，唔郁）。
   方向：rest pose 量度前臂方向（肘->腕）；手炮 +Z 沿前臂（取代
   前臂），光劍 grip90 劍刃 +Z 沿握劍軸由拳頭拇指側伸出、
   垂直前臂（手握，唔係手背側）；世界 up 正交化做 +Y
   （炮身頂部向上）。握劍軸由手指骨量度，唔靠估骨嘅本地軸，
   邊個角色/邊種 export 都對得返。武器世界尺寸保持程序版大小
   （除返骨嘅世界 scale）。 */
function attachWeapon(hand, fore, built, name, forwardOffset, sizeScale, grip90) {
  var hp = new THREE.Vector3(), fp = new THREE.Vector3();
  hand.getWorldPosition(hp); fore.getWorldPosition(fp);
  var foreDir = hp.clone().sub(fp).normalize();          /* 肘->腕前臂方向 */
  var zAxis;
  if (grip90) {
    /* 光劍手握：劍柄喺拳頭，劍刃同前臂成 90°，而且要繞前臂軸
       轉啱方位——由拳頭拇指側伸出，唔係手背側。握劍軸即拳頭
       隧道軸：尾指骨 -> 食指骨（食指/拇指嗰邊）。T-pose 掌心
       向下，呢條軸指向角色前方；之前用世界 up，劍刃由手背
       伸出（用戶指出唔啱）。手臂垂低待機時劍刃向前（拇指
       方向），跑/揮劍跟手腕掃。冇手指骨先 fallback 角色前方。 */
    var idx = findBone(hand, 'mixamorigRightHandIndex1');
    var pky = findBone(hand, 'mixamorigRightHandPinky1');
    if (idx && pky) {
      var ip = new THREE.Vector3(), pp = new THREE.Vector3();
      idx.getWorldPosition(ip); pky.getWorldPosition(pp);
      zAxis = ip.sub(pp);
    } else {
      zAxis = new THREE.Vector3(0, 0, 1);                /* 角色前方 */
    }
    zAxis.addScaledVector(foreDir, -zAxis.dot(foreDir)); /* 對前臂正交化 = 90° */
    if (zAxis.lengthSq() < .0001) zAxis.set(0, 0, 1)
      .addScaledVector(foreDir, -foreDir.z);
    zAxis.normalize();
  } else {
    zAxis = foreDir.clone();                             /* 手炮 +Z = 前臂方向 */
  }
  var yAxis = new THREE.Vector3(0, 1, 0)
    .addScaledVector(zAxis, -zAxis.y).normalize();     /* up 正交化 */
  if (yAxis.lengthSq() < .01) yAxis.set(0, 0, 1);       /* 武器軸直指上/下嘅極端情況 */
  var xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
  yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
  var desired = new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
  var handQuat = new THREE.Quaternion(); hand.getWorldQuaternion(handQuat);
  var handScale = new THREE.Vector3(); hand.getWorldScale(handScale);
  var s = handScale.x || 1;
  var grp = built.grp;
  grp.name = name;
  grp.scale.setScalar((sizeScale || 1) / s);
  grp.quaternion.copy(handQuat.clone().invert().multiply(desired));
  /* 偏移：手炮沿前臂推；光劍唔係長度問題，係內外位置——
     劍柄最初原長 .34（本地 z=-.17..17，guard .135..205），成把
     劍沿掌心法線向掌內移，入手指包住嗰邊，唔好浮喺手背
     外側穿出。掌心由四指基節骨平均同腕骨之間定（55%）；
     掌心法線 = 握劍軸 × 腕->指基方向，符號用拇指骨位置定
     （拇指喺掌側嗰邊）。方向唔郁。
     冇手指骨先 fallback 沿前臂推 forwardOffset。 */
  var offsetW = null;
  if (grip90) {
    var fingerBases = ['Index1', 'Middle1', 'Ring1', 'Pinky1']
      .map(function (n) { return findBone(hand, 'mixamorigRightHand' + n); })
      .filter(Boolean);
    if (fingerBases.length === 4) {
      var avg = new THREE.Vector3();
      fingerBases.forEach(function (b) {
        var p = new THREE.Vector3(); b.getWorldPosition(p); avg.add(p);
      });
      avg.multiplyScalar(1 / fingerBases.length);
      var palmC = hp.clone().add(avg.clone().sub(hp).multiplyScalar(.55));
      var fingerDir = avg.sub(hp).normalize();      /* 腕 -> 手指 */
      var palmNormal = new THREE.Vector3()
        .crossVectors(zAxis, fingerDir).normalize(); /* 掌心法線（待定符號） */
      var thumb = findBone(hand, 'mixamorigRightHandThumb1');
      if (thumb) {
        var tp = new THREE.Vector3(); thumb.getWorldPosition(tp);
        if (palmNormal.dot(tp.sub(palmC)) < 0) palmNormal.negate();
      }
      offsetW = palmC.sub(hp).addScaledVector(palmNormal, .11);
    }
  }
  if (!offsetW) offsetW = foreDir.multiplyScalar(forwardOffset);
  grp.position.copy(offsetW.multiplyScalar(1 / s)
    .applyQuaternion(handQuat.clone().invert()));
  hand.add(grp);
  return grp;
}
/* AzureBuster 歸一化去程序手炮本地座標（buildBuster 約定：
   +Z 炮口、炮軸 y=.05、長約 1.11、z 約 -.48..+.63），之後
   attachWeapon .68 縮放同壓炮 IK 目標全部照舊唔使改。
   原檔量度：原點手腕位、炮口 +Y、長 .4165m、直徑 .218m、
   Muzzle 空節點喺 y=.1975。rotation.x=+π/2 將 +Y 轉 +Z；
   按長度縮放（直徑跟住約 .58，比程序炮 .78 幼身少少，
   唔好按直徑放大到炮長過頭）。cel shading 保留 vertex
   colors（toonify 非 skinned mesh 唔染色）；紅芯深環固定，
   另外加一圈幼 torus 做 busterRing 跟 palette 武器色；
   蓄力光點放 Muzzle 節點變換後嘅位置。 */
function buildAzureBuster(scene) {
  toonify(scene);
  scene.updateMatrixWorld(true);
  var bb = new THREE.Box3().setFromObject(scene);
  var size = bb.getSize(new THREE.Vector3());
  var center = bb.getCenter(new THREE.Vector3());
  if (!(size.y > .05)) throw new Error('AzureBuster length invalid');
  var s = 1.11 / size.y;
  var inner = new THREE.Group();
  inner.name = 'azureBusterInner';
  inner.rotation.x = Math.PI / 2; /* +Y（炮口）-> +Z */
  inner.scale.setScalar(s);
  /* 變換後：z = y*s + zOff，y = -z*s + .05；中心對齊程序炮 */
  inner.position.set(-center.x * s, .05 + center.z * s, .075 - center.y * s);
  inner.add(scene);
  var grp = new THREE.Group();
  grp.add(inner);
  var refs = {};
  refs.busterBody = scene.getObjectByName('Buster_Shell') || null;
  /* 武器色幼環：紅芯（半徑約 .10）同深色炮口環（外徑約 .18）
     之間一圈，唯一跟 palette 換色嘅位，同程序炮同一約定 */
  var ring = new THREE.Mesh(
    new THREE.TorusGeometry(.135, .009, 10, 40), toon(0x19c8ff));
  ring.position.set(0, .05, .605);
  ring.castShadow = true;
  grp.add(ring);
  refs.busterRing = ring;
  /* 炮口：Muzzle 空節點變換後位置（冇節點就用 bbox 前端） */
  var muzzleNode = scene.getObjectByName('Muzzle');
  var mz = muzzleNode ? muzzleNode.position.y : bb.max.y;
  refs.muzzle = new THREE.Object3D();
  refs.muzzle.position.set(0, .05, mz * s + inner.position.z);
  grp.add(refs.muzzle);
  var orb = new THREE.Mesh(sph(.2, 14, 10), glowMat(0x9be9ff, .95));
  orb.visible = false; refs.muzzle.add(orb); refs.chargeOrb = orb;
  var orb2 = new THREE.Mesh(sph(.32, 14, 10), glowMat(0x1e9bff, .4));
  orb2.visible = false; refs.muzzle.add(orb2); refs.chargeHalo = orb2;
  return { grp: grp, refs: refs };
}
function attachWeapons(root) {
  var hand = findBone(root, 'mixamorigRightHand');
  var fore = findBone(root, 'mixamorigRightForeArm');
  if (!hand || !fore) return null;
  root.updateMatrixWorld(true);
  var buster = busterBuilt || buildBuster();
  /* 手炮按程序版尺寸砌（炮身直徑 .78），喺 3.25 高素體身上偏大，
     縮到 .68（直徑約 .48）；沿前臂推前 .05，袖口包住手腕後段，
     免手指尖伸入炮筒俾人喺炮口望到；炮口方向/蓄力姿勢唔變，
     muzzle 跟住縮，蓄力球一齊細返。 */
  attachWeapon(hand, fore, buster, 'glbBuster', .05, .68);
  var saber = buildSaberHilt();
  /* 光劍手握 90°：劍柄中心入掌心（手指基節骨定掌心，見
     attachWeapon）、劍刃垂直前臂由拇指側出（grip90）；
     .10 只係冇手指骨時嘅 fallback 偏移（約掌心距腕骨） */
  attachWeapon(hand, fore, saber, 'glbSaber', .10, 1, true);
  saber.refs.blade.name = 'glbBlade';
  saber.refs.bladeCore.name = 'glbBladeCore';
  if (saber.refs.bladeGlow) saber.refs.bladeGlow.name = 'glbBladeGlow';
  buster.refs.busterRing.name = 'glbBusterRing';
  return {
    buster: buster.grp, hilt: saber.grp,
    blade: saber.refs.blade, bladeCore: saber.refs.bladeCore,
    bladeGlow: saber.refs.bladeGlow,
    busterBody: buster.refs.busterBody, busterRing: buster.refs.busterRing,
    muzzle: buster.refs.muzzle,
    chargeOrb: buster.refs.chargeOrb, chargeHalo: buster.refs.chargeHalo
  };
}
/* ---------- 手炮取代前臂對位 ----------
   手炮掛手腕骨會跟手腕扭轉：idle 手腕彎，炮就垂喺前臂旁邊，
   前臂筒同手套露晒（用戶截圖）。手炮應該完全取代/遮蓋前臂：
   每幀（mixer+瞄準修正之後）將炮軸對齊肘->腕前臂軸，尾部
   包到肘附近、炮口喺手腕外，炮身包住成段前臂。瞄準時炮軸
   由前臂軸 blend 去瞄準方向（壓炮時前臂斜低，炮口照對準星），
   錨點仍然係肘，左手壓炮頂目標用炮本地座標唔使改。
   炮本地約定：軸 y=.05、尾 z=-.48、炮口 z=+.63（buildBuster/
   buildAzureBuster 共通）。 */
function alignBusterToForearm(fore, hand, grp, charFwd, aimDir, aimWgt) {
  if (!fore || !hand || !grp || !grp.parent) return;
  fore.updateWorldMatrix(true, true);
  var E = new THREE.Vector3(), W = new THREE.Vector3();
  fore.getWorldPosition(E); hand.getWorldPosition(W);
  var axis = W.clone().sub(E);
  if (axis.lengthSq() < 1e-8) return;
  axis.normalize();
  var dir = axis.clone();
  var w = THREE.MathUtils.clamp(aimWgt || 0, 0, 1);
  if (aimDir && w > 0) dir.lerp(aimDir, w).normalize();
  /* 炮頂參考：唔瞄準時跟角色前方（手臂垂低炮頂向外），
     瞄準時跟世界 up；軸接近參考方向就換另一個避退化 */
  var ref = (charFwd ? charFwd.clone() : new THREE.Vector3(0, 0, 1))
    .lerp(new THREE.Vector3(0, 1, 0), w);
  var yAxis = ref.addScaledVector(dir, -ref.dot(dir));
  if (yAxis.lengthSq() < .01) {
    yAxis = new THREE.Vector3(0, 0, 1).addScaledVector(dir, -dir.z);
    if (yAxis.lengthSq() < .01)
      yAxis = new THREE.Vector3(1, 0, 0).addScaledVector(dir, -dir.x);
  }
  yAxis.normalize();
  var xAxis = new THREE.Vector3().crossVectors(yAxis, dir).normalize();
  yAxis = new THREE.Vector3().crossVectors(dir, xAxis).normalize();
  var desiredQ = new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, dir));
  var scaleW = new THREE.Vector3(); grp.getWorldScale(scaleW);
  var sc = scaleW.x || 1;
  /* 尾部軸點錨喺肘後少少，成段前臂入炮身，炮口過手腕 */
  var tailWorld = E.clone().addScaledVector(dir, -.02);
  var originWorld = tailWorld.sub(
    new THREE.Vector3(0, .05, -.48).multiplyScalar(sc).applyQuaternion(desiredQ));
  grp.parent.updateWorldMatrix(true, false);
  var parentQ = new THREE.Quaternion();
  grp.parent.getWorldQuaternion(parentQ);
  grp.quaternion.copy(parentQ.invert().multiply(desiredQ));
  grp.position.copy(grp.parent.worldToLocal(originWorld));
  grp.updateWorldMatrix(false, true);
}
function collectRightModelParts(root) {
  var parts = [];
  root.traverse(function (o) {
    if (/^(Gauntlet|Glove)_R(__outline)?$/.test(o.name || '')) parts.push(o);
  });
  return parts;
}
/* palette 武器種類決定顯示邊件（兩件同掛右手，唔可以同時出）。
   手炮時右前臂筒/手套俾炮身取代，隱藏免露邊；光劍時顯示返。
   前臂裝備 overlay 只喺手炮時收起，光劍時由 applyHunterGear
   按裝備狀態決定（refreshHeroGear 先 apply 後叫呢度）。 */
export function setGlbWeaponVisibility(weaponType) {
  if (!weaponRefs) return;
  var saber = weaponType === 'saber';
  weaponRefs.buster.visible = !saber;
  weaponRefs.hilt.visible = saber;
  if (weaponRefs.blade) weaponRefs.blade.visible = saber;
  if (weaponRefs.bladeCore) weaponRefs.bladeCore.visible = saber;
  if (weaponRefs.bladeGlow) weaponRefs.bladeGlow.visible = saber;
  rightModelParts.forEach(function (o) { o.visible = saber; });
  if (!saber && wrap) {
    var fore = wrap.getObjectByName('glbGearForeR');
    if (fore) fore.visible = false;
  }
}

/* ---------- 裝甲 overlay 掛骨 ----------
   四件裝甲沿用程序版 overlay 形狀同 equipment.ts catalog color，
   掛去對應 Mixamo 骨，refs.gear/gearMats 同程序版同名，
   applyHunterGear 同一條路開關+染色（戰鬥/預覽共用）。
   座標約定：overlay 件喺「角色軸」砌（+X = 角色左、+Y 上、
   +Z 前，尺寸係世界單位，角色高 3.25），rest pose 量度骨嘅
   世界 transform，將件轉返入骨本地座標；之後骨點郁件就點跟。
   沿肢體伸長嘅件（前臂護板）按 rest pose 肢體方向砌長軸，
   手臂放低嗰陣自然變成沿前臂。 */
function gearPiece(parent, geo, mat, x, y, z, rx, ry, rz, olScale) {
  var m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx || 0, ry || 0, rz || 0);
  m.castShadow = true;
  var ol = new THREE.Mesh(geo, OUTLINE_MAT);
  ol.scale.setScalar(olScale || 1.055);
  m.add(ol);
  parent.add(m);
  return m;
}
function attachOverlay(wrapRoot, bone, grp, name, offset, always) {
  if (!bone) return null;
  wrapRoot.updateMatrixWorld(true);
  var wrapQ = new THREE.Quaternion(); wrapRoot.getWorldQuaternion(wrapQ);
  var boneQ = new THREE.Quaternion(); bone.getWorldQuaternion(boneQ);
  var boneS = new THREE.Vector3(); bone.getWorldScale(boneS);
  var s = boneS.x || 1;
  grp.name = name;
  grp.scale.setScalar(1 / s); /* 幾何用世界單位，抵消骨嘅世界 scale */
  grp.quaternion.copy(boneQ.clone().invert().multiply(wrapQ));
  grp.position.copy(offset.clone().applyQuaternion(wrapQ)
    .applyQuaternion(boneQ.clone().invert()).multiplyScalar(1 / s));
  grp.visible = !!always; /* 裝備 overlay 預設隱藏俾 applyHunterGear 開關；基礎裝甲常駐 */
  bone.add(grp);
  return grp;
}

/* ---------- 基礎裝甲（原始裝備，簡樸款，常駐） ----------
   照參考圖砌：淺青素體四肢/腰腹（toonify 染色）、深藍頭盔
   （淺青中線、紅額晶、耳側紅圓、面部留空俾膚色面+眼）、
   深藍圓肩甲、胸甲連淺藍胸片、深藍前臂筒+白手套、
   深藍骨盆甲、特大深藍脛甲靴（喇叭形 lathe + 圓鞋頭）。
   全部掛對應 Mixamo 骨跟動作；尺寸按 rest pose 骨位量度
   （角色高 3.25：頭骨 y2.89、肩 x±.34、肘 ±.83、腕 ±1.33、
   膝 y.95、踝 y.19）。鞋底喺踝下 .19，idle 釘腳時啱啱貼地。
   換裝分別：呢套係基礎外觀常駐；裝備 overlay（buildGearOverlays）
   係疊喺上面嘅 accent 件，跟 catalog color 染色+開關，
   換邊件就邊度多咗件有色部件，背包預覽 clone 一齊跟。 */
var ARMOR_BLUE = 0x1256c9, ARMOR_DARK = 0x0e439e, BODY_CYAN = 0x63c7dd;
function buildBaseArmor(root) {
  var blue = toon(ARMOR_BLUE), dark = toon(ARMOR_DARK);
  var cyan = toon(0x7fe3f2), plate = toon(0x8ecdf0);
  var skin = toon(0xf2c49b), white = toon(0xf4f8ff);
  var red = toon(0xe02030, 0x550008), joint = toon(0x1a2438);
  function scaled(mesh, x, y, z) { mesh.scale.set(x, y, z); return mesh; }
  /* 頭盔 -> Head：盔殼包頂/後/側，膚色面喺前下方露出 */
  var hg = new THREE.Group();
  scaled(gearPiece(hg, sph(.35, 24, 18), blue, 0, .14, -.05), 1, 1.08, 1.02);
  scaled(gearPiece(hg, sph(.265, 22, 16), skin, 0, .01, .10), .92, 1.12, .95);
  [-1, 1].forEach(function (w) {
    scaled(gearPiece(hg, sph(.16, 14, 10), cyan, .26 * w, -.03, .06), .55, 1.1, .9); /* 頰甲 */
    gearPiece(hg, box(.045, .11, .03), joint, .10 * w, .06, .335);                    /* 眼 */
    gearPiece(hg, cyl(.11, .11, .08, 16), joint, .34 * w, .06, -.02, 0, 0, Math.PI / 2); /* 耳罩 */
    gearPiece(hg, cyl(.055, .055, .095, 12), red, .345 * w, .06, -.02, 0, 0, Math.PI / 2); /* 耳側紅圓 */
  });
  gearPiece(hg, box(.07, .02, .02), toon(0x9a5b3c), 0, -.13, .34);                     /* 嘴 */
  gearPiece(hg, box(.15, .07, .58), cyan, 0, .46, -.04, .12, 0, 0);                    /* 盔頂中線 */
  gearPiece(hg, box(.15, .28, .06), cyan, 0, .36, .27, -.18, 0, 0);                   /* 額前中線 */
  scaled(gearPiece(hg, sph(.09, 14, 10), red, 0, .34, .32), .8, 1.25, .5);             /* 紅額晶 */
  attachOverlay(root, findBone(root, 'mixamorigHead'), hg,
    'glbBaseHead', new THREE.Vector3(0, 0, 0), true);
  /* 胸甲 -> Spine2：圓潤主體 + 淺藍胸片 + 深色領口 */
  var bg = new THREE.Group();
  scaled(gearPiece(bg, sph(.5, 24, 18), blue, 0, -.02, 0), 1.02, .76, .60);
  [-1, 1].forEach(function (w) {
    gearPiece(bg, box(.36, .36, .12), plate, .16 * w, -.03, .27, -.08, w * .14, 0);    /* 淺藍胸片 */
  });
  gearPiece(bg, box(.50, .08, .10), dark, 0, -.24, .24);
  gearPiece(bg, cyl(.24, .29, .15, 18), joint, 0, .34, 0);                             /* 領口 */
  attachOverlay(root,
    findBone(root, 'mixamorigSpine2') || findBone(root, 'mixamorigSpine1'), bg,
    'glbBaseBody', new THREE.Vector3(0, 0, 0), true);
  /* 骨盆甲 -> Hips */
  var pg = new THREE.Group();
  scaled(gearPiece(pg, sph(.42, 22, 16), blue, 0, -.04, 0), .98, .68, .68);
  scaled(gearPiece(pg, cyl(.36, .38, .13, 20), dark, 0, .16, 0), 1, 1, .78);
  gearPiece(pg, box(.24, .28, .10), blue, 0, -.10, .25, .15, 0, 0);
  attachOverlay(root, findBone(root, 'mixamorigHips'), pg,
    'glbBasePelvis', new THREE.Vector3(0, 0, 0), true);
  /* 左右肢：圓肩甲 -> Arm、前臂筒 -> ForeArm、白手套 -> Hand、
     脛甲靴 -> Leg、鞋 -> Foot。side +1 = 角色左（+X） */
  [['L', 1, 'Left'], ['R', -1, 'Right']].forEach(function (cfg) {
    var s = cfg[0], side = cfg[1], boneSide = cfg[2];
    var sh = new THREE.Group();
    scaled(gearPiece(sh, sph(.315, 22, 16), blue, .07 * side, .07, 0), 1, .92, 1);
    attachOverlay(root, findBone(root, 'mixamorig' + boneSide + 'Arm'), sh,
      'glbBaseShoulder' + s, new THREE.Vector3(0, 0, 0), true);
    var fa = new THREE.Group();
    gearPiece(fa, cyl(.20, .235, .48, 20), blue, .25 * side, 0, 0, 0, 0, -side * Math.PI / 2);
    gearPiece(fa, new THREE.TorusGeometry(.20, .035, 10, 24), dark,
      .46 * side, 0, 0, 0, Math.PI / 2, 0);                                            /* 腕口環 */
    attachOverlay(root, findBone(root, 'mixamorig' + boneSide + 'ForeArm'), fa,
      'glbBaseFore' + s, new THREE.Vector3(0, 0, 0), true);
    var hd = new THREE.Group();
    scaled(gearPiece(hd, sph(.175, 16, 12), white, .12 * side, 0, 0), 1.3, 1.05, 1.1);
    gearPiece(hd, sph(.07, 10, 8), white, .05 * side, -.05, .12);                      /* 拇指 */
    attachOverlay(root, findBone(root, 'mixamorig' + boneSide + 'Hand'), hd,
      'glbBaseHand' + s, new THREE.Vector3(0, 0, 0), true);
    var shin = new THREE.Group();
    var profile = [[.24, -.82], [.265, -.72], [.25, -.50], [.215, -.28], [.185, -.08], [.175, .02]]
      .map(function (q) { return new THREE.Vector2(q[0], q[1]); });
    scaled(gearPiece(shin, new THREE.LatheGeometry(profile, 28), blue, 0, 0, 0), .88, 1, 1.12);
    gearPiece(shin, box(.20, .52, .03), dark, 0, -.42, .235, .06, 0, 0);               /* 靴面前板 */
    scaled(gearPiece(shin, sph(.17, 16, 12), joint, 0, -.02, .10), 1, .9, .7);         /* 膝關節 */
    attachOverlay(root, findBone(root, 'mixamorig' + boneSide + 'Leg'), shin,
      'glbBaseShin' + s, new THREE.Vector3(0, 0, 0), true);
    var ft = new THREE.Group();
    scaled(gearPiece(ft, sph(.25, 20, 14), blue, 0, -.06, .10), .88, .58, 1.55);       /* 圓鞋頭 */
    gearPiece(ft, box(.40, .07, .72), dark, 0, -.155, .12);                            /* 鞋底貼地 */
    attachOverlay(root, findBone(root, 'mixamorig' + boneSide + 'Foot'), ft,
      'glbBaseFoot' + s, new THREE.Vector3(0, 0, 0), true);
  });
}

function buildGearOverlays(root) {
  var gear = {}, gearMats = {};
  function mat(key, color) { var m = toon(color); gearMats[key] = m; return m; }
  /* 頭：冰晶感應翼 + 額晶 -> Head */
  var hm = mat('head', 0x8fe8ff);
  var hg = new THREE.Group();
  [-1, 1].forEach(function (w) {
    gearPiece(hg, cone(.09, .55, 6), hm, .38 * w, .34, -.04, 0, 0, -w * .8, 1.08);
  });
  gearPiece(hg, new THREE.OctahedronGeometry(.16), hm, 0, .34, .30);
  gear.head = attachOverlay(root, findBone(root, 'mixamorigHead'), hg,
    'glbGearHead', new THREE.Vector3(0, 0, 0));
  /* 身：加厚胸板 + 背翼 -> Spine2 */
  var bm = mat('body', 0x19c8ff);
  var bg = new THREE.Group();
  gearPiece(bg, box(.50, .38, .12), bm, 0, -.04, .35, -.05, 0, 0, 1.05);
  [-1, 1].forEach(function (w) {
    gearPiece(bg, cone(.13, .62, 6), bm, .32 * w, .42, -.30, 0, 0, -w * .45);
  });
  gear.body = attachOverlay(root,
    findBone(root, 'mixamorigSpine2') || findBone(root, 'mixamorigSpine1'), bg,
    'glbGearBody', new THREE.Vector3(0, 0, 0));
  /* 手：肩甲 -> Arm、前臂護板 -> ForeArm（左右各一組，陣列俾
     applyHunterGear 一齊開關）；side +1 = 角色左（+X） */
  [['L', 1, 'Left'], ['R', -1, 'Right']].forEach(function (cfg) {
    var s = cfg[0], side = cfg[1], boneSide = cfg[2];
    var am = mat('arm' + s, 0xffd83d);
    var pad = new THREE.Group();
    var padMesh = gearPiece(pad, sph(.345, 18, 14), am, .08 * side, .10, 0);
    padMesh.scale.y = .85;
    var guard = new THREE.Group();
    gearPiece(guard, box(.42, .26, .12), am, .22 * side, 0, .20);
    gear['arm' + s] = [
      attachOverlay(root, findBone(root, 'mixamorig' + boneSide + 'Arm'), pad,
        'glbGearArm' + s, new THREE.Vector3(0, 0, 0)),
      attachOverlay(root, findBone(root, 'mixamorig' + boneSide + 'ForeArm'), guard,
        'glbGearFore' + s, new THREE.Vector3(0, 0, 0))
    ].filter(Boolean);
  });
  /* 腳：靴口環 + 翼片 -> Leg（疊喺基礎脛甲靴上面，左右） */
  [['L', 'Left'], ['R', 'Right']].forEach(function (cfg) {
    var s = cfg[0], boneSide = cfg[1];
    var fm = mat('foot' + s, 0x51ff8a);
    var fg = new THREE.Group();
    gearPiece(fg, new THREE.TorusGeometry(.205, .05, 10, 24), fm, 0, -.10, 0, Math.PI / 2, 0, 0);
    [-1, 1].forEach(function (w) {
      gearPiece(fg, cone(.08, .38, 6), fm, .24 * w, -.18, -.12, -.4, 0, -w * 1.1);
    });
    gear['foot' + s] = attachOverlay(root,
      findBone(root, 'mixamorig' + boneSide + 'Leg'), fg,
      'glbGearFoot' + s, new THREE.Vector3(0, 0, 0));
  });
  return { gear: gear, gearMats: gearMats };
}

/* ---------- idle 釘腳（two-bone IK） ----------
   breathing idle clip 量度（遊戲單位，角色高 3.25）：hips XZ
   已俾轉換工具鎖死（位移 0），但重心轉移帶動雙腿，左右腳踝
   X 向各滑約 .134、成個 loop 腳底路徑約 .43，企定都左右移，
   好唔真實。修法：idle 時用 two-bone IK 將雙腳踝釘去 clip
   平均站姿（setup 時抽樣 idle 成段計平均，唔靠估），上半身
   呼吸照舊。權重 blend 要避橡筋效應（量度過：慢放開會俾
   clip 腳走遠先彈，過渡腳步跳變大過 clip 本身幾倍）：
   出 idle 快速放開（25/s，跟 clip crossfade 同步，嗰陣腳
   仲喺站姿附近唔會跳）；入 idle 等 crossfade 完（.18s）
   先慢慢釘（4/s），嗰陣腳已近站姿，收腳自然。
   腳掌方向保留 clip 原本方向（IK 後還原），腳底唔會拗起。 */
function cacheLegBones(root) {
  var legs = {};
  [['L', 'Left'], ['R', 'Right']].forEach(function (cfg) {
    legs[cfg[0]] = {
      up: findBone(root, 'mixamorig' + cfg[1] + 'UpLeg'),
      lo: findBone(root, 'mixamorig' + cfg[1] + 'Leg'),
      foot: findBone(root, 'mixamorig' + cfg[1] + 'Foot'),
      toe: findBone(root, 'mixamorig' + cfg[1] + 'ToeBase')
    };
  });
  return legs.L.up && legs.L.lo && legs.L.foot &&
    legs.R.up && legs.R.lo && legs.R.foot ? legs : null;
}
/* 抽樣 idle clip 成段，計雙腳踝平均位做釘腳目標（wrap 本地，
   之後角色點移動/轉向目標都跟住，企定就係固定站姿） */
function sampleIdleFootTargets() {
  if (!legBones || !actions.idle || !wrap) return null;
  var act = actions.idle, dur = act.getClip().duration;
  var sum = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  var hipsSum = new THREE.Vector3();
  var quatSum = { L: null, R: null };
  var N = 24;
  act.reset(); act.setEffectiveWeight(1); act.play();
  for (var i = 0; i < N; i++) {
    act.time = dur * i / N;
    mixer.update(0);
    wrap.updateMatrixWorld(true);
    if (aimBones && aimBones.hips) {
      var hp = new THREE.Vector3();
      aimBones.hips.getWorldPosition(hp);
      hipsSum.add(wrap.worldToLocal(hp));
    }
    var wq = new THREE.Quaternion(); wrap.getWorldQuaternion(wq);
    ['L', 'R'].forEach(function (s) {
      var p = new THREE.Vector3();
      legBones[s].foot.getWorldPosition(p);
      sum[s].add(wrap.worldToLocal(p));
      /* 腳掌方向平均（wrap 本地）：蓄力時校返平貼地，
         唔保留 shoot clip 扭住嘅腳掌方向 */
      var fq = new THREE.Quaternion();
      legBones[s].foot.getWorldQuaternion(fq);
      var localQ = wq.clone().invert().multiply(fq);
      if (!quatSum[s]) quatSum[s] = localQ.clone();
      else {
        if (quatSum[s].dot(localQ) < 0)
          localQ.set(-localQ.x, -localQ.y, -localQ.z, -localQ.w);
        quatSum[s].x += localQ.x; quatSum[s].y += localQ.y;
        quatSum[s].z += localQ.z; quatSum[s].w += localQ.w;
      }
    });
  }
  idleHipsTarget = hipsSum.multiplyScalar(1 / N);
  idleFootQuats = {
    L: quatSum.L ? quatSum.L.normalize() : null,
    R: quatSum.R ? quatSum.R.normalize() : null
  };
  return { L: sum.L.multiplyScalar(1 / N), R: sum.R.multiplyScalar(1 / N) };
}
function solveLegIK(leg, targetWorld, w, forward, poleDir, footQuatWorld) {
  if (!leg || w <= 0) return;
  leg.up.updateWorldMatrix(true, true);
  var H = new THREE.Vector3(), K = new THREE.Vector3(), A = new THREE.Vector3();
  leg.up.getWorldPosition(H); leg.lo.getWorldPosition(K); leg.foot.getWorldPosition(A);
  var footQ = new THREE.Quaternion(); leg.foot.getWorldQuaternion(footQ);
  var L1 = H.distanceTo(K), L2 = K.distanceTo(A);
  if (L1 < 1e-5 || L2 < 1e-5) return;
  var toT = targetWorld.clone().sub(H);
  var dist = THREE.MathUtils.clamp(toT.length(),
    Math.abs(L1 - L2) + .001, L1 + L2 - .001);
  if (toT.lengthSq() < 1e-8) return;
  var axis = toT.normalize();
  var T = H.clone().addScaledVector(axis, dist);
  /* 膝頭 pole：預設跟 clip 目前膝頭彎曲方向；蓄力自然站姿
     由呼叫者俾向前 pole，唔好跟 shoot clip 膝頭外撇 */
  var pole = poleDir ? poleDir.clone().addScaledVector(axis,
      -poleDir.dot(axis))
    : K.clone().sub(H).addScaledVector(axis,
      -K.clone().sub(H).dot(axis));
  if (pole.lengthSq() < 1e-6) pole = forward.clone()
    .addScaledVector(axis, -forward.dot(axis));
  if (pole.lengthSq() < 1e-6) return;
  pole.normalize();
  /* 餘弦定律計目標膝位 */
  var a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
  var h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
  var Kd = H.clone().addScaledVector(axis, a).addScaledVector(pole, h);
  aimBoneDir(leg.up, leg.lo, Kd.sub(H).normalize(), w);
  leg.lo.updateWorldMatrix(true, true);
  leg.lo.getWorldPosition(K);
  aimBoneDir(leg.lo, leg.foot, T.sub(K).normalize(), w);
  /* 腳掌方向：預設還原 clip 原本方向；蓄力自然站姿用
     idle 平均腳掌方向（平貼地、微外八），唔跟 shoot 扭腳 */
  leg.foot.updateWorldMatrix(true, false);
  var pq = new THREE.Quaternion();
  if (leg.foot.parent) leg.foot.parent.getWorldQuaternion(pq);
  leg.foot.quaternion.slerp(
    pq.invert().multiply(footQuatWorld || footQ), w);
  leg.foot.updateWorldMatrix(false, true);
}
function applyIdleFootPin(wrapRoot, legs, targets, w, natural) {
  if (!wrapRoot || !legs || !targets || w <= .001) return;
  wrapRoot.updateMatrixWorld(true);
  var wq = new THREE.Quaternion(); wrapRoot.getWorldQuaternion(wq);
  var forward = new THREE.Vector3(0, 0, 1).applyQuaternion(wq);
  forward.y = 0;
  if (forward.lengthSq() > 1e-6) forward.normalize();
  var up = new THREE.Vector3(0, 1, 0);
  var left = new THREE.Vector3().crossVectors(up, forward).normalize();
  ['L', 'R'].forEach(function (s) {
    var local = targets[s].clone();
    var pole = null, footQ = null;
    if (natural) {
      /* 蓄力自然站姿：雙腳略闊過 idle、左腳前少少右腳後少少，
         膝頭向前微外、腳尖由 idle 約 20° 外八收返約 10° */
      var side = s === 'L' ? 1 : -1;
      local.x += .035 * side;
      local.z += s === 'L' ? .035 : -.045;
      pole = forward.clone().addScaledVector(left, .14 * side).normalize();
      if (idleFootQuats && idleFootQuats[s]) {
        footQ = new THREE.Quaternion()
          .setFromAxisAngle(up, -side * .17)
          .multiply(wq).multiply(idleFootQuats[s]);
      }
    }
    var target = wrapRoot.localToWorld(local);
    solveLegIK(legs[s], target, w, forward, pole, footQ);
  });
}

/* ---------- 載入 ---------- */
function injectedData(globalName) {
  var b64 = window[globalName || '__RM_HUNTER_GLB_B64__'];
  if (!b64 || typeof b64 !== 'string' || b64.length < 100) return null;
  return decodeB64(b64);
}
function decodeB64(b64) {
  var bin = atob(b64.replace(/\s+/g, ''));
  var bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
async function fetchData(url, b64Url) {
  try {
    var res = await fetch(url || GLB_URL);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var buf = await res.arrayBuffer();
    /* 有啲 host 404 會回 index.html（200）：驗 magic，唔係 GLB 就當冇 */
    var magic = new Uint8Array(buf.slice(0, 4));
    if (magic[0] !== 0x67 || magic[1] !== 0x6c || magic[2] !== 0x54 || magic[3] !== 0x46)
      throw new Error('not a GLB');
    return buf;
  } catch (e) {
    /* 正式版 repo 入 base64 文字版（snapshot 唔入二進制） */
    var res2 = await fetch(b64Url || GLB_B64_URL);
    if (!res2.ok) throw e;
    return decodeB64(await res2.text());
  }
}
/* AzureBuster 獨立載入：成功先至換，失敗靜默 fallback 程序炮 */
async function loadAzureBuster() {
  try {
    var data = null;
    try { data = injectedData('__RM_BUSTER_GLB_B64__'); } catch (e) { data = null; }
    if (data) busterSource = 'injected';
    else { data = await fetchData(BUSTER_URL, BUSTER_B64_URL); busterSource = 'fetch'; }
    var gltf = await new GLTFLoader().parseAsync(data, '');
    busterBuilt = buildAzureBuster(gltf.scene);
    if (window.console) console.info('[glb] AzureBuster loaded (' + busterSource + ')');
  } catch (err) {
    busterBuilt = null;
    busterSource = 'fallback';
    if (window.console) console.info('[glb] no AzureBuster (' +
      String(err && err.message || err) + '), using procedural buster');
  }
}
export function initGlbHunter(hero, onReady) {
  if (state.status === 'loading' || state.status === 'ready') return;
  state.status = 'loading';
  (async function () {
    var data = null;
    try {
      data = injectedData();
      if (data) state.source = 'injected';
    } catch (e) { data = null; }
    if (!data) { data = await fetchData(); state.source = 'fetch'; }
    /* 手炮並行載入（90KB，唔拖慢）；setupModel 掛武器之前要定咗
       用 AzureBuster 定程序炮，唔好掛完先換 refs 散晒 */
    var busterPromise = loadAzureBuster();
    var gltf = await new GLTFLoader().parseAsync(data, '');
    await busterPromise;
    setupModel(hero, gltf);
    state.status = 'ready';
    if (onReady) onReady();
    if (window.console) console.info('[glb] hunter.glb loaded (' + state.source +
      '), clips: ' + state.clips.join(','));
  })().catch(function (err) {
    state.status = 'fallback';
    state.error = String(err && err.message || err);
    if (window.console) console.info('[glb] no hunter.glb (' + state.error +
      '), using procedural Hunter');
  });
}
function setupModel(hero, gltf) {
  var root = gltf.scene;
  var clips = gltf.animations || [];
  var names = clips.map(function (c) { return c.name; });
  if (!names.length || (names.indexOf('idle') < 0 && names.indexOf('run') < 0))
    throw new Error('GLB has no idle/run clip');
  toonify(root);
  /* 量度 rest pose：高度、腳底、面向（左臂-右臂 = 解剖左方，
     forward = left × up；同腳趾方向對照過，Mixamo 面向 +Z） */
  root.updateMatrixWorld(true);
  var bb = new THREE.Box3().setFromObject(root);
  var height = bb.max.y - bb.min.y;
  if (!(height > .1) || !isFinite(height)) throw new Error('GLB height invalid');
  var leftArm = findBone(root, 'mixamorigLeftArm');
  var rightArm = findBone(root, 'mixamorigRightArm');
  var facing = new THREE.Vector3(0, 0, 1);
  if (leftArm && rightArm) {
    var lp = new THREE.Vector3(), rp = new THREE.Vector3();
    leftArm.getWorldPosition(lp); rightArm.getWorldPosition(rp);
    var left = lp.sub(rp); left.y = 0;
    if (left.lengthSq() > .001) {
      left.normalize();
      facing = new THREE.Vector3().crossVectors(left, new THREE.Vector3(0, 1, 0)).normalize();
    }
  }
  var scale = GLB_TARGET_HEIGHT / height;
  root.position.y -= bb.min.y;                 /* 腳底貼 y=0 */
  root.position.x -= (bb.min.x + bb.max.x) / 2;
  wrap = new THREE.Group();
  wrap.name = 'glbHunter';
  wrap.scale.setScalar(scale);
  wrap.rotation.y = -Math.atan2(facing.x, facing.z); /* forward 對齊 +Z 約定 */
  wrap.add(root);
  state.height = height; state.scale = scale;
  state.facingDeg = Math.atan2(facing.x, facing.z) * 180 / Math.PI;
  state.clips = names;
  /* 武器要喺 wrap transform 定咗之後先量度掛骨 */
  hero.grp.add(wrap);
  wrap.updateMatrixWorld(true);
  weaponRefs = attachWeapons(wrap);
  if (!weaponRefs) throw new Error('GLB hand bones not found');
  aimBones = {
    hips: findBone(wrap, 'mixamorigHips'),
    spine: findBone(wrap, 'mixamorigSpine'),
    spine1: findBone(wrap, 'mixamorigSpine1'),
    chest: findBone(wrap, 'mixamorigSpine2') || findBone(wrap, 'mixamorigSpine1'),
    neck: findBone(wrap, 'mixamorigNeck'), head: findBone(wrap, 'mixamorigHead'),
    rArm: findBone(wrap, 'mixamorigRightArm'), rFore: findBone(wrap, 'mixamorigRightForeArm'),
    rHand: findBone(wrap, 'mixamorigRightHand'),
    lArm: findBone(wrap, 'mixamorigLeftArm'), lFore: findBone(wrap, 'mixamorigLeftForeArm'),
    lHand: findBone(wrap, 'mixamorigLeftHand')
  };
  rightModelParts = collectRightModelParts(wrap);
  /* rest pose 先對齊一次（之後每幀 updateGlbHero 再對） */
  wrap.updateMatrixWorld(true);
  alignBusterToForearm(aimBones.rFore, aimBones.rHand, weaponRefs.buster,
    new THREE.Vector3(0, 0, 1), null, 0);
  /* rest pose 量度掛骨角度（武器 +Z 對前臂，應該 ~0°） */
  wrap.updateMatrixWorld(true);
  var attachMeasure = weaponMeasure(weaponRefs.buster, 'mixamorigRightHand', 'mixamorigRightForeArm');
  state.attachAngleDeg = attachMeasure ? attachMeasure.angleToForearmDeg : null;
  /* mixer + actions */
  mixer = new THREE.AnimationMixer(root);
  actions = {};
  clips.forEach(function (clip) {
    var action = mixer.clipAction(clip);
    if (LOOP_CLIPS[clip.name]) {
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = false;
    } else {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    var fit = FIT_SECONDS[clip.name];
    action.userData = { fitScale: fit ? THREE.MathUtils.clamp(clip.duration / fit, .5, 3.5) : 1 };
    action.timeScale = action.userData.fitScale;
    actions[clip.name] = action;
  });
  /* 基礎裝甲 + 裝備 overlay 掛骨（rest pose 量度，mixer 行之前）。
     模型本身已經有分件裝甲（AzureHero Helmet/ChestPlate/Pauldron）
     就唔好再疊程序基礎裝甲，唔係雙重頭盔胸甲 */
  var hasOwnArmor = false;
  root.traverse(function (o) {
    if (/^(Helmet|ChestPlate|Pauldron)/.test(o.name || '')) hasOwnArmor = true;
  });
  if (!hasOwnArmor) buildBaseArmor(wrap);
  var gearRefs = buildGearOverlays(wrap);
  /* idle 釘腳：cache 腿骨 + 抽樣 idle 平均站姿（抽樣會郁 pose，
     所以放喺所有 rest pose 量度之後，下面 playClip idle 會重置） */
  legBones = cacheLegBones(wrap);
  idleFootTargets = sampleIdleFootTargets();
  idlePinW = 1; idleT = 1;
  /* 切換玩家模型：隱藏程序模型（hips 以下全部），武器同裝甲 refs
     換 GLB 版，之後所有現有 code（劍刃顯示、炮口、蓄力球、
     applyHunterGear 裝甲開關+染色、武器換色）照舊行同一條路。 */
  if (hero.refs.hips) hero.refs.hips.visible = false;
  /* bladeGlow 唔好漏：漏咗 applyHunterGear 染嘅係程序版光暈，
     GLB 熔爐光劍橙刃但光暈留青色（開背包預覽先跟返） */
  ['buster', 'hilt', 'blade', 'bladeCore', 'bladeGlow', 'busterBody', 'busterRing',
   'muzzle', 'chargeOrb', 'chargeHalo'].forEach(function (k) {
    hero.refs[k] = weaponRefs[k];
  });
  hero.refs.gear = gearRefs.gear;
  hero.refs.gearMats = gearRefs.gearMats;
  playClip('idle', 0, true);
  mixer.update(0);
}

/* ---------- 狀態混合 ---------- */
function resolveClip(name) {
  if (actions[name]) return name;
  var chain = FALLBACK[name] || [];
  for (var i = 0; i < chain.length; i++) if (actions[chain[i]]) return chain[i];
  return null;
}
function playClip(name, fade, restart) {
  var resolved = resolveClip(name);
  if (!resolved) return false;
  var action = actions[resolved];
  state.requested = name;
  if (action === currentAction && !restart) { state.current = resolved; return true; }
  if (currentAction && currentAction !== action) currentAction.fadeOut(fade);
  action.reset();
  action.setEffectiveWeight(1);
  if (fade > 0 && action !== currentAction) action.fadeIn(fade);
  action.play();
  currentAction = action;
  state.current = resolved;
  return true;
}
/* ---------- 手炮瞄準姿勢修正 ----------
   clip 本身（1H Magic Attack）係收手→推出→收返，蓄力定格同
   移動/跳躍中射擊都唔會保持瞄準。呢層喺 mixer 之後程序修正：
   右上臂+前臂前伸水平、炮口對正角色前方、胸輕微側身
   （右肩後、左肩前）、左臂向後平衡。權重平滑 blend，
   下身照行跑/跳 clip，唔影響判定/出彈方向/數值。 */
function rotateBoneWorld(bone, qRot, w) {
  if (!bone || w <= 0) return;
  bone.updateWorldMatrix(true, false);
  var qw = new THREE.Quaternion(); bone.getWorldQuaternion(qw);
  var desired = qRot.clone().multiply(qw);
  qw.slerp(desired, w);
  var pq = new THREE.Quaternion();
  if (bone.parent) bone.parent.getWorldQuaternion(pq);
  bone.quaternion.copy(pq.invert().multiply(qw));
  bone.updateWorldMatrix(false, true);
}
function aimBoneDir(bone, child, targetDir, w) {
  if (!bone || !child || w <= 0) return;
  bone.updateWorldMatrix(true, true);
  var bp = new THREE.Vector3(), cp = new THREE.Vector3();
  bone.getWorldPosition(bp); child.getWorldPosition(cp);
  var cur = cp.sub(bp);
  if (cur.lengthSq() < 1e-6) return;
  cur.normalize();
  var q = new THREE.Quaternion().setFromUnitVectors(cur, targetDir);
  rotateBoneWorld(bone, q, w);
}
/* 兩骨 IK（左臂壓炮用）：end 骨去到 targetWorld，肘 pole 方向
   由呼叫者俾（向下向外，唔好拗入身體）；end 骨方向還原 clip
   原本方向再由呼叫者微調手腕。 */
function solveArmIK(upBone, loBone, endBone, targetWorld, w, poleDir) {
  if (!upBone || !loBone || !endBone || w <= 0) return;
  upBone.updateWorldMatrix(true, true);
  var S = new THREE.Vector3(), E = new THREE.Vector3(), H = new THREE.Vector3();
  upBone.getWorldPosition(S); loBone.getWorldPosition(E); endBone.getWorldPosition(H);
  var endQ = new THREE.Quaternion(); endBone.getWorldQuaternion(endQ);
  var L1 = S.distanceTo(E), L2 = E.distanceTo(H);
  if (L1 < 1e-5 || L2 < 1e-5) return;
  var toT = targetWorld.clone().sub(S);
  var dist = THREE.MathUtils.clamp(toT.length(),
    Math.abs(L1 - L2) + .001, L1 + L2 - .001);
  if (toT.lengthSq() < 1e-8) return;
  var axis = toT.normalize();
  var T = S.clone().addScaledVector(axis, dist);
  var pole = poleDir.clone().addScaledVector(axis, -poleDir.dot(axis));
  if (pole.lengthSq() < 1e-6) return;
  pole.normalize();
  var a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
  var h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
  var Ed = S.clone().addScaledVector(axis, a).addScaledVector(pole, h);
  aimBoneDir(upBone, loBone, Ed.sub(S).normalize(), w);
  loBone.updateWorldMatrix(true, true);
  loBone.getWorldPosition(E);
  aimBoneDir(loBone, endBone, T.sub(E).normalize(), w);
  endBone.updateWorldMatrix(true, false);
  var pq = new THREE.Quaternion();
  if (endBone.parent) endBone.parent.getWorldQuaternion(pq);
  endBone.quaternion.slerp(pq.invert().multiply(endQ), w);
  endBone.updateWorldMatrix(false, true);
}
/* 原地蓄力下身穩定：shoot clip 入蓄力嗰陣 hips yaw 扭約 35°、
   roll 約 7°（量度過），上身俾壓炮修正拉返正向之後，下身
   左右扭就好礙眼。呢度將骨盆 yaw 校正去瞄準前方、roll 校正
   水平，之後雙腳再釘去 idle 站姿（updateGlbHero 嗰邊），
   成個下身企定。骨盆方向由左右大腿骨連線量，唔靠骨軸約定。
   只喺原地壓炮（supportW）生效，移動/空中射擊唔郁。 */
function stabilizeLowerBody(fwd, up, k) {
  if (!aimBones || !aimBones.hips || !legBones || k <= .001) return;
  wrap.updateMatrixWorld(true);
  var lp = new THREE.Vector3(), rp = new THREE.Vector3();
  legBones.L.up.getWorldPosition(lp); legBones.R.up.getWorldPosition(rp);
  var leftDir = lp.sub(rp);
  if (leftDir.lengthSq() < 1e-6) return;
  leftDir.normalize();
  /* roll：骨盆左方抬高/壓低幾多，繞前方軸轉返水平 */
  var roll = Math.asin(THREE.MathUtils.clamp(leftDir.y, -1, 1));
  if (Math.abs(roll) > .001)
    rotateBoneWorld(aimBones.hips,
      new THREE.Quaternion().setFromAxisAngle(fwd, -roll * k), 1);
  /* yaw：骨盆 facing（left × up）對齊瞄準前方 */
  wrap.updateMatrixWorld(true);
  legBones.L.up.getWorldPosition(lp); legBones.R.up.getWorldPosition(rp);
  leftDir = lp.sub(rp); leftDir.y = 0;
  if (leftDir.lengthSq() < 1e-6) return;
  leftDir.normalize();
  var pelvisFwd = new THREE.Vector3().crossVectors(leftDir, up).normalize();
  var delta = Math.atan2(
    new THREE.Vector3().crossVectors(pelvisFwd, fwd).y, pelvisFwd.dot(fwd));
  if (Math.abs(delta) > .001)
    rotateBoneWorld(aimBones.hips,
      new THREE.Quaternion().setFromAxisAngle(up, delta * k), 1);
  /* 骨盆高度/中心抬返近 idle：shoot clip 骨盆低約 .23，
     腳踝釘返 idle 位會變深蹲、膝頭向前凸好奇怪。
     骨盆抬返 idle 高度，微屈膝嚟自站距略闊同前後錯腳。 */
  if (idleHipsTarget && aimBones.hips.parent) {
    wrap.updateMatrixWorld(true);
    var cur = new THREE.Vector3();
    aimBones.hips.getWorldPosition(cur);
    var desiredLocal = idleHipsTarget.clone();
    var desired = wrap.localToWorld(desiredLocal);
    var parent = aimBones.hips.parent;
    var localDelta = parent.worldToLocal(desired.clone())
      .sub(parent.worldToLocal(cur.clone()));
    aimBones.hips.position.addScaledVector(localDelta, k);
    aimBones.hips.updateWorldMatrix(false, true);
  }
}
function applyAimPose(dt, info, aiming) {
  var target = aiming ? 1 : 0;
  var rate = aiming ? 16 : 10 * TUNE.recoverSpeed;
  aimW += (target - aimW) * (1 - Math.exp(-rate * dt));
  /* 原地壓炮：企定（grounded + 低速）射擊/蓄力先入，左手壓炮頂、
     身體正向穩定；移動/空中維持舊姿勢（左臂向後平衡、胸側身）。
     入出都平滑，連射期間保持，唔會每發彈跳入跳出。 */
  var supportTarget = aiming && info.grounded && info.hSpeed <= .9 ? 1 : 0;
  supportW += (supportTarget - supportW) *
    (1 - Math.exp(-(supportTarget > supportW ? 9 : 12 * TUNE.recoverSpeed) * dt));
  if (supportTarget === 0 && supportW < .001) supportW = 0;
  if (aimW < .001) { aimW = target === 0 ? 0 : aimW; if (!aiming) return; }
  if (!aimBones || !wrap || !weaponRefs) return;
  var w = aimW;
  wrap.updateMatrixWorld(true);
  var wq = new THREE.Quaternion(); wrap.getWorldQuaternion(wq);
  var fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(wq); fwd.y = 0;
  if (fwd.lengthSq() < 1e-6) return;
  fwd.normalize();
  var up = new THREE.Vector3(0, 1, 0);
  /* 高位準星：炮口跟準星左右/高低微調。aimYawOff/aimPitch
     由 player 用炮口→準星瞄準點計好傳入，fwd 轉去瞄準方向，
     之後胸/頭/左手壓炮全部跟呢個方向，姿勢唔散。 */
  var aimYawOff = THREE.MathUtils.clamp(info.aimYawOff || 0, -.6, .6);
  if (aimYawOff) fwd.applyAxisAngle(up, aimYawOff).normalize();
  var right = new THREE.Vector3().crossVectors(fwd, up).normalize();
  var left = right.clone().negate();
  /* 後座：發射後炮口輕微上跳再回復；二段蓄力輕微震顫 */
  var pitch = THREE.MathUtils.clamp(info.aimPitch || 0, -.65, .75);
  /* 雙手壓住：後座同二段蓄力震顫都克制啲，穩定感嚟自呢度 */
  if (recoilT > 0) pitch += Math.sin(Math.min(1, recoilT / .2) * Math.PI) * .09 * TUNE.recoil * recoilStr *
    (1 - .45 * supportW);
  var aimDir = fwd.clone().addScaledVector(up, Math.tan(pitch));
  if (info.charging && info.chargeLv >= 2)
    aimDir.y += Math.sin(performance.now() * .045) * .012 * TUNE.tremor * (1 - .7 * supportW);
  aimDir.normalize();
  lastAimDir = aimDir.clone();
  /* 下身先穩定（原地壓炮）：骨盆正向水平，胸修正喺上面再做 */
  if (supportW > .001)
    stabilizeLowerBody(fwd, up, w * supportW * TUNE.lowerStable);
  /* 胸側身：由肩線量目前胸 facing，轉到目標偏移（右肩後） */
  if (aimBones.chest && aimBones.lArm && aimBones.rArm) {
    var lp = new THREE.Vector3(), rp = new THREE.Vector3();
    aimBones.lArm.getWorldPosition(lp); aimBones.rArm.getWorldPosition(rp);
    var leftDir = lp.sub(rp); leftDir.y = 0;
    if (leftDir.lengthSq() > 1e-6) {
      leftDir.normalize();
      var chestFwd = new THREE.Vector3().crossVectors(leftDir, up).normalize();
      var cur = Math.atan2(
        new THREE.Vector3().crossVectors(fwd, chestFwd).y, fwd.dot(chestFwd));
      /* 移動瞄準胸側身 .34；原地壓炮身體正向瞄準方向（目標 0），
         唔好左扭右扭。修正分攤落腰/中脊/胸，成條脊一齊正，
         唔係得胸口擰返正、腰仲扭住。 */
      var delta = TUNE.chestSide * (1 - supportW) +
        (TUNE.chestSide + (-.08 - TUNE.chestSide) * TUNE.bodyFront) * supportW - cur;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      var lowShare = .3 * supportW * TUNE.bodyFront, midShare = lowShare;
      if (aimBones.spine && lowShare > 0)
        rotateBoneWorld(aimBones.spine,
          new THREE.Quaternion().setFromAxisAngle(up, delta * lowShare), w);
      if (aimBones.spine1 && aimBones.spine1 !== aimBones.chest && midShare > 0)
        rotateBoneWorld(aimBones.spine1,
          new THREE.Quaternion().setFromAxisAngle(up, delta * midShare), w);
      rotateBoneWorld(aimBones.chest,
        new THREE.Quaternion().setFromAxisAngle(up,
          delta * (1 - lowShare - midShare)), w);
    }
  }
  /* 右臂：上臂+前臂都前伸（手炮炮臂）。原地壓炮時右臂輕微
     向身體中線收兼向下斜，成支炮降低少少，左手壓炮頂嗰陣
     唔使舉到遮住視線；炮口方向由下面手腕修正保持正前方，
     唔受臂角度影響。移動瞄準維持水平前伸。 */
  var armDir = aimDir.clone()
    .addScaledVector(left, Math.tan(.26 * supportW))
    .addScaledVector(up, -Math.tan(.24 * supportW)).normalize();
  var armW = w * (.35 + .65 * TUNE.armExtend);
  aimBoneDir(aimBones.rArm, aimBones.rFore, armDir, armW);
  aimBoneDir(aimBones.rFore, aimBones.rHand, armDir, armW);
  /* 腕：炮口 +Z 對正瞄準方向、炮身頂部向上（clip 手腕扭轉唔再帶歪炮） */
  if (aimBones.rHand && weaponRefs.buster) {
    aimBones.rHand.updateWorldMatrix(true, true);
    var zA = aimDir.clone();
    var yA = up.clone().addScaledVector(zA, -zA.y).normalize();
    var xA = new THREE.Vector3().crossVectors(yA, zA).normalize();
    yA = new THREE.Vector3().crossVectors(zA, xA).normalize();
    var desiredBuster = new THREE.Quaternion()
      .setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, zA));
    var handQ = new THREE.Quaternion(); aimBones.rHand.getWorldQuaternion(handQ);
    var busterQ = new THREE.Quaternion(); weaponRefs.buster.getWorldQuaternion(busterQ);
    var offset = handQ.clone().invert().multiply(busterQ);
    var desiredHand = desiredBuster.multiply(offset.invert());
    var pq = new THREE.Quaternion();
    if (aimBones.rHand.parent) aimBones.rHand.parent.getWorldQuaternion(pq);
    var desiredLocal = pq.invert().multiply(desiredHand);
    aimBones.rHand.quaternion.slerp(desiredLocal, w);
    aimBones.rHand.updateWorldMatrix(false, true);
  }
  /* 頭頸穩定：clip 本身頭部有穩定補償（run 頭 yaw 擺幅只 ~6.5°），
     但上面胸側身修正將胸扭轉壓平之後，頸頭補償變過度修正，
     頭 yaw 擺幅放大到 ~66°（企定 shoot 定格偏 -51°）——用戶見到
     移動中個頭左右望就係咁嚟。呢度喺胸修正之後，將頭 yaw 偏差
     修正返 88%（neck/head 分擔），留 12% 自然微動唔好僵硬；
     只轉 world up 軸，pitch/roll 跟 clip。權重跟 aimW 平滑入出，
     唔瞄準嘅跑步/待機完全唔經呢度。 */
  if (aimBones.head) {
    aimBones.head.updateWorldMatrix(true, false);
    var hq = new THREE.Quaternion(); aimBones.head.getWorldQuaternion(hq);
    var headFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(hq); headFwd.y = 0;
    if (headFwd.lengthSq() > 1e-6) {
      headFwd.normalize();
      var headDelta = Math.atan2(
        new THREE.Vector3().crossVectors(headFwd, fwd).y, headFwd.dot(fwd));
      var fix = headDelta * Math.min(1, TUNE.headStable + .08 * supportW); /* 壓炮時頭再穩啲 */
      if (aimBones.neck)
        rotateBoneWorld(aimBones.neck,
          new THREE.Quaternion().setFromAxisAngle(up, fix * .45), w);
      rotateBoneWorld(aimBones.head,
        new THREE.Quaternion().setFromAxisAngle(up, fix * .55), w);
    }
    /* 頭部直立（原地壓炮）：shoot clip 頭 roll 平均向左傾約
       22°（量度過），上面 yaw 穩定唔理 roll，所以蓄力嗰陣
       個頭歪住。呢度量頭 up 向量偏離垂直幾多，繞瞄準前方軸
       轉返直立，neck/head 分擔；望準星方向（yaw/pitch）唔變。 */
    if (supportW > .001 && TUNE.headUpright > 0) {
      aimBones.head.updateWorldMatrix(true, false);
      var hq3 = new THREE.Quaternion();
      aimBones.head.getWorldQuaternion(hq3);
      var headUp = new THREE.Vector3(0, 1, 0).applyQuaternion(hq3);
      var tilt = Math.atan2(headUp.dot(right), headUp.dot(up));
      var rollFix = -tilt * TUNE.headUpright;
      if (Math.abs(rollFix) > .001) {
        if (aimBones.neck)
          rotateBoneWorld(aimBones.neck,
            new THREE.Quaternion().setFromAxisAngle(fwd, rollFix * .4),
            w * supportW);
        rotateBoneWorld(aimBones.head,
          new THREE.Quaternion().setFromAxisAngle(fwd, rollFix * .6),
          w * supportW);
      }
    }
  }
  /* 手炮先對齊前臂/瞄準軸，左手壓炮目標先量得準 */
  if (weaponRefs.buster)
    alignBusterToForearm(aimBones.rFore, aimBones.rHand, weaponRefs.buster,
      fwd, aimDir, w);
  /* 左臂：移動/空中向後下方平衡（舊姿勢）；原地壓炮改兩骨 IK，
     左手放喺炮身上面，掌心向下壓住炮頂，手指順炮身向前。
     目標點用炮身本地座標換算（本地 x+ = 角色左側、炮軸 y=.05）：
     壓點揀炮身中後段（z=-.28、半徑約 .31），唔好壓到太前令
     左臂伸直橫過面；手腕喺炮頂左上方少少，掌心貼炮頂
     唔穿模唔懸空，左肘留喺低處，前臂由低處斜上壓炮。 */
  var lUpper = fwd.clone().multiplyScalar(-.45)
    .addScaledVector(up, -.8).addScaledVector(left, .4).normalize();
  var lFore = fwd.clone().multiplyScalar(-.7)
    .addScaledVector(up, -.55).addScaledVector(left, .3).normalize();
  aimBoneDir(aimBones.lArm, aimBones.lFore, lUpper, w * (1 - supportW));
  aimBoneDir(aimBones.lFore, aimBones.lHand, lFore, w * (1 - supportW));
  if (supportW > .001 && weaponRefs.buster) {
    weaponRefs.buster.updateWorldMatrix(true, false);
    var supportTargetPos = weaponRefs.buster.localToWorld(
      new THREE.Vector3(.14, .05 + TUNE.supportHeight, TUNE.supportFwd));
    /* 肘 pole 主要向下、輕微向左貼身側：上臂放低貼身，
       前臂斜上壓炮頂，唔好成隻左臂橫喺視線高度。 */
    var elbowPole = up.clone().multiplyScalar(-TUNE.elbowLow)
      .addScaledVector(left, .3).addScaledVector(fwd, -.1).normalize();
    solveArmIK(aimBones.lArm, aimBones.lFore, aimBones.lHand,
      supportTargetPos, w * supportW, elbowPole);
    /* 手腕：掌心向下壓住炮頂，手指指向前方沿炮身，唔好反手拗住 */
    if (aimBones.lHand) {
      var hz = fwd.clone();
      var hy = up.clone().negate();
      var hx = new THREE.Vector3().crossVectors(hy, hz).normalize();
      hy = new THREE.Vector3().crossVectors(hz, hx).normalize();
      var desiredHandQ = new THREE.Quaternion()
        .setFromRotationMatrix(new THREE.Matrix4().makeBasis(hx, hy, hz));
      var lpq = new THREE.Quaternion();
      if (aimBones.lHand.parent) aimBones.lHand.parent.getWorldQuaternion(lpq);
      aimBones.lHand.quaternion.slerp(
        lpq.invert().multiply(desiredHandQ), w * supportW);
      aimBones.lHand.updateWorldMatrix(false, true);
    }
  }
}

/* 空中 clip 選擇：vy 高過 blend 窗口播 jump（scrub），
   入窗口就 crossfade 去 fall（fade 長度覆蓋成個窗口，
   vy +2.2→-2.8 約 .22s），唔好到頂先硬切。 */
function airClipName(info) { return info.vy > AIR_BLEND_VY_HI ? 'jump' : 'fall'; }
function airFade(info) {
  return info.vy <= AIR_BLEND_VY_HI && state.requested === 'jump'
    ? AIR_BLEND_FADE : .12;
}
function airRestart(info) {
  return info.vy > AIR_BLEND_VY_HI && prevGrounded;
}

/* 持劍跑姿修正：run clip 右臂大幅前後擺，右手擺前嗰陣前臂
   向前上、劍刃（拇指側、垂直前臂）就向後上掃入頭盔（量度
   劍刃距頭骨最近 0.045，頭盔半徑約 .35，每圈穿一次；dash
   回復入跑步都中）。握持唔郁（劍柄照喺掌心、拇指側出刃），
   改跑姿：持劍地面跑步時右臂收去身體右側持劍——上臂向下
   向外微後、前臂向前下，劍刃向前離頭。權重平滑入出，揮劍/
   空中/停步即退返 clip 本身；受傷另有 applySaberHurtPose；dash
   期間照套用，回復入跑步唔會有未修正嘅空窗。
   量度（修正後）：跑步全圈劍刃距頭骨最近 .89、dash 回復
   入跑步 .45（多相位），都大過頭盔半徑 .35，唔再穿頭盔。 */
function applySaberRunPose(dt, info) {
  /* dash（roll）期間照套用：roll 姿勢本身乾淨，但 dash 頭幾幀
     crossfade 仲係跑姿，停套用劍刃即刻掃返入頭盔（量度 .226）；
     權重亦唔好跌，跌咗返跑步 ramp 唔切（量度 .308）。 */
  var target = info.saberActive && info.grounded && info.hSpeed > .9 &&
    info.saberT <= 0 && info.hurtT <= 0 && !info.dead ? 1 : 0;
  saberRunW += (target - saberRunW) *
    (1 - Math.exp(-(target > saberRunW ? 7 : 10) * dt));
  if (target === 0 && saberRunW < .001) saberRunW = 0;
  applySaberSidePose(saberRunW, .9);
}

/* 持劍受傷姿勢修正：hurt clip 右臂向後上拗，劍刃（拇指側、
   垂直前臂）掃入頭盔（量度劍刃距頭骨最近 0.03，頭盔半徑
   約 .35，受傷 .4s 入面約 .22s 穿住）。握持唔郁，右臂同
   跑姿修正一樣收去身體右側持劍，劍刃向前離頭。入權重要
   快（hurt clip fade .07s，劍刃第 4 幀已穿入），出權重
   慢啲平滑返 clip。dash/揮劍期間 hurt clip 本身俾嗰啲
   clip 蓋過，唔套用，唔郁嗰啲姿勢。
   量度（修正後）：企定/跑步中/空中受傷全程劍刃距頭骨最近
   .502，大過頭盔半徑 .35，唔再穿頭盔。 */
function applySaberHurtPose(dt, info) {
  var target = info.saberActive && info.hurtT > 0 &&
    info.saberT <= 0 && info.dashT <= 0 && !info.dead ? 1 : 0;
  saberHurtW += (target - saberHurtW) *
    (1 - Math.exp(-(target > saberHurtW ? 30 : 10) * dt));
  if (target === 0 && saberHurtW < .001) saberHurtW = 0;
  applySaberSidePose(saberHurtW, 1);
}

/* 右臂收右側持劍（跑姿/受傷共用）：上臂向下向外微後、
   前臂向前下，劍刃向前離頭。weight 0..1。 */
function applySaberSidePose(weight, strength) {
  if (weight < .001 || !aimBones || !wrap) return;
  wrap.updateMatrixWorld(true);
  var wq = new THREE.Quaternion(); wrap.getWorldQuaternion(wq);
  var fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(wq); fwd.y = 0;
  if (fwd.lengthSq() < 1e-6) return;
  fwd.normalize();
  var up = new THREE.Vector3(0, 1, 0);
  var right = new THREE.Vector3().crossVectors(fwd, up).normalize();
  var w = strength * weight;
  var upperDir = up.clone().multiplyScalar(-1)
    .addScaledVector(right, .75).addScaledVector(fwd, -.3).normalize();
  var foreDir = up.clone().multiplyScalar(-.4)
    .addScaledVector(right, .65).addScaledVector(fwd, .35).normalize();
  aimBoneDir(aimBones.rArm, aimBones.rFore, upperDir, w);
  aimBoneDir(aimBones.rFore, aimBones.rHand, foreDir, w);
}

/* info 由 player.ts animateHero 傳入（現有狀態機嘅快照）；
   回傳 true = GLB 已處理今幀動作，程序 pose 唔使行。 */
export function updateGlbHero(dt, info) {
  if (state.status !== 'ready' || !mixer) return false;
  dt = Math.min(Math.max(dt, 0), .05);
  var saberStarted = info.saberT > prev.saberT + .01;
  var attackStarted = info.attackAnimT > prev.attackAnimT + .01;
  var hurtStarted = info.hurtT > prev.hurtT + .01;
  var dashStarted = info.dashT > prev.dashT + .01;
  if (prev.saberT > 0 && info.saberT <= 0) saberGraceT = .18;
  if (attackStarted) saberGraceT = 0; /* 新攻擊唔受 grace 擋，grace 只擋揮劍餘下嘅 attackAnimT */
  saberGraceT = Math.max(0, saberGraceT - dt);
  prev = { saberT: info.saberT, attackAnimT: info.attackAnimT, hurtT: info.hurtT, dashT: info.dashT };

  var name, fade = .18, restart = false;
  if (info.dead) { name = 'death'; fade = .15; }
  else if (info.dashT > 0) { name = 'roll'; fade = .07; restart = dashStarted; }
  else if (info.saberT > 0) {
    name = info.skillKind === 'spin' ? 'spin'
      : info.skillKind === 'lunge' ? 'slash3'
      : 'slash' + (((info.saberStage + 2) % 3) + 1);
    fade = .07; restart = saberStarted;
    lastSaberClip = name;
  }
  else if (info.hurtT > 0) { name = 'hurt'; fade = .07; restart = hurtStarted; }
  else if (saberGraceT > 0 && lastSaberClip && info.grounded) { name = lastSaberClip; fade = .12; }
  else if (info.charging || info.attackAnimT > 0) {
    /* 瞄準姿勢由 applyAimPose 修正上身；下身跟移動狀態：
       空中照跳/落、移動照跑、企定先行 shoot clip 本身 */
    if (!info.grounded) { name = airClipName(info); fade = airFade(info); restart = airRestart(info); }
    else if (info.hSpeed > .9) { name = 'run'; fade = .12; }
    else { name = 'shoot'; fade = .07; restart = attackStarted; }
  }
  else if (!info.grounded) { name = airClipName(info); fade = airFade(info); restart = airRestart(info); }
  else if (info.hSpeed > .9) { name = 'run'; }
  else { name = 'idle'; }
  playClip(name, fade, restart);
  prevGrounded = !!info.grounded;
  /* jump clip 用 vy scrub（見 AIR_BLEND 註解）：空中成段都 set，
     包括 crossfade 去 fall 期間 fade 緊嗰份，姿勢跟物理走；
     落地/俾其他動作打斷就唔再 scrub，weight 自然 fade 走。 */
  if (!info.grounded && actions.jump) {
    actions.jump.timeScale = 0;
    actions.jump.time = Math.min(jumpClipTime(info.vy),
      actions.jump.getClip().duration - .01);
  }
  /* 速度跟返狀態：跑步跟移動速度；蓄力時 shoot clip 舉炮停喺
     瞄準格附近（唔好播完收炮）；其餘用 fit scale */
  if (currentAction) {
    var fit = currentAction.userData.fitScale || 1;
    if (state.current === 'jump') currentAction.timeScale = 0; /* scrub，唔自己播 */
    else if (state.current === 'run')
      currentAction.timeScale = THREE.MathUtils.clamp(info.hSpeed / 7.2, .65, 1.35) * TUNE.runSpeed;
    else if (state.current === 'idle')
      currentAction.timeScale = fit * TUNE.idleSpeed;
    else if (state.current.indexOf('slash') === 0 || state.current === 'spin')
      currentAction.timeScale = fit * TUNE.slashSpeed;
    else if (state.current === 'shoot' && info.charging)
      currentAction.timeScale =
        currentAction.time > currentAction.getClip().duration * SHOOT_FREEZE ? .02 : fit;
    else currentAction.timeScale = fit;
  }
  mixer.update(dt); /* dt 已含慢動作 x0.3 / hitstop 縮放 */
  /* idle 釘腳：企定 idle 先釘實雙腳；出 idle 快放、入 idle
     等 crossfade 完先慢釘，避橡筋彈腳（見上面註解） */
  idleT = name === 'idle' && info.grounded ? idleT + dt : 0;
  var pinTarget = idleT > .18 ? 1 : 0;
  idlePinW += (pinTarget - idlePinW) *
    (1 - Math.exp(-(pinTarget > idlePinW ? 4 : 25) * dt));
  if (pinTarget === 0 && idlePinW < .001) idlePinW = 0;
  applyIdleFootPin(wrap, legBones, idleFootTargets, idlePinW);
  /* 發射後座觸發（attackAnimT 新一輪而唔係揮劍） */
  if (attackStarted && info.saberT <= 0) {
    recoilT = .2; recoilStr = info.attackAnimT > .42 ? 1 : .65;
  }
  recoilT = Math.max(0, recoilT - dt);
  var aiming = !info.dead && info.dashT <= 0 && info.saberT <= 0 &&
    info.hurtT <= 0 && (info.charging || info.attackAnimT > 0);
  applyAimPose(dt, info, aiming);
  applySaberRunPose(dt, info);
  applySaberHurtPose(dt, info);
  /* 原地壓炮釘腳：下身穩定嘅另一半——骨盆校正咗之後，雙腳
     釘去 idle 平均站姿，唔跟 shoot clip 左右移/扭。權重跟
     supportW 平滑入出；移動/空中 supportW=0 完全唔經呢度。 */
  if (supportW > .001 && TUNE.lowerStable > 0)
    applyIdleFootPin(wrap, legBones, idleFootTargets,
      supportW * TUNE.lowerStable, true);
  /* 手炮每幀對齊前臂軸（idle/run/jump 唔瞄準都包住前臂；
     瞄準 blend 去瞄準方向，炮口對準星） */
  if (aimBones && weaponRefs && weaponRefs.buster) {
    var wq3 = new THREE.Quaternion(); wrap.getWorldQuaternion(wq3);
    var cf = new THREE.Vector3(0, 0, 1).applyQuaternion(wq3);
    cf.y = 0; if (cf.lengthSq() > 1e-6) cf.normalize();
    alignBusterToForearm(aimBones.rFore, aimBones.rHand, weaponRefs.buster,
      cf, lastAimDir, aimW);
  }
  return true;
}

/* ---------- 背包預覽共用 ----------
   同一份載入結果 clone 一份俾預覽 renderer（SkeletonUtils.clone
   處理 skinned mesh；武器/描邊一齊 clone，material 共用所以
   武器換色同戰鬥模型同步）。未載入完成回傳 null，預覽照用程序版。 */
export function buildGlbPreview() {
  if (state.status !== 'ready' || !wrap) return null;
  var grp = skeletonClone(wrap);
  /* 裝甲 overlay 一齊 clone，按名拎返 refs；material 同戰鬥模型
     共用（clone 唔複製 material），染色自動同步，開關逐件獨立。 */
  function gearGroup(name) { return grp.getObjectByName(name) || null; }
  function gearMat(group) {
    var found = null;
    if (group) group.traverse(function (o) {
      if (!found && o.isMesh && o.material && o.material.isMeshToonMaterial)
        found = o.material;
    });
    return found;
  }
  var gear = {
    head: gearGroup('glbGearHead'),
    body: gearGroup('glbGearBody'),
    armL: [gearGroup('glbGearArmL'), gearGroup('glbGearForeL')].filter(Boolean),
    armR: [gearGroup('glbGearArmR'), gearGroup('glbGearForeR')].filter(Boolean),
    footL: gearGroup('glbGearFootL'),
    footR: gearGroup('glbGearFootR')
  };
  var refs = {
    gear: gear,
    gearMats: {
      head: gearMat(gear.head), body: gearMat(gear.body),
      armL: gearMat(gear.armL[0]), armR: gearMat(gear.armR[0]),
      footL: gearMat(gear.footL), footR: gearMat(gear.footR)
    },
    buster: grp.getObjectByName('glbBuster'),
    hilt: grp.getObjectByName('glbSaber'),
    blade: grp.getObjectByName('glbBlade'),
    bladeCore: grp.getObjectByName('glbBladeCore'),
    bladeGlow: grp.getObjectByName('glbBladeGlow'),
    busterRing: grp.getObjectByName('glbBusterRing')
  };
  var previewMixer = new THREE.AnimationMixer(grp);
  var idleClip = null;
  /* 由主 actions 拎返 clip 本體（clone 唔包 animation） */
  var src = actions.idle || actions.run;
  if (src) idleClip = src.getClip();
  var idleAction = null;
  if (idleClip) {
    idleAction = previewMixer.clipAction(idleClip);
    idleAction.setLoop(THREE.LoopRepeat, Infinity);
    idleAction.play();
  }
  var previewLegs = cacheLegBones(grp);
  return {
    grp: grp, refs: refs,
    poseIdle: function () {
      if (idleAction) { idleAction.time = .4; previewMixer.update(0); }
      /* 同戰鬥 idle 一樣釘腳，預覽站姿同遊戲入面一致 */
      applyIdleFootPin(grp, previewLegs, idleFootTargets, 1);
      grp.updateMatrixWorld(true);
      /* 手炮對齊前臂取代前臂筒/手套，同戰鬥模型一致 */
      var saberPv = refs.hilt && refs.hilt.visible;
      collectRightModelParts(grp).forEach(function (o) {
        o.visible = !!saberPv;
      });
      if (!saberPv) {
        var forePv = grp.getObjectByName('glbGearForeR');
        if (forePv) forePv.visible = false;
      }
      if (refs.buster) {
        var gq = new THREE.Quaternion(); grp.getWorldQuaternion(gq);
        var gf = new THREE.Vector3(0, 0, 1).applyQuaternion(gq);
        gf.y = 0; if (gf.lengthSq() > 1e-6) gf.normalize();
        alignBusterToForearm(findBone(grp, 'mixamorigRightForeArm'),
          findBone(grp, 'mixamorigRightHand'), refs.buster, gf, null, 0);
      }
      grp.updateMatrixWorld(true);
    }
  };
}
