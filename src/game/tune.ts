// @ts-nocheck
/* 動作調較面板（F8 / F11）：用戶自己拉滑桿即時調姿勢/手感/鏡頭。
   F11 係瀏覽器全螢幕鍵，preventDefault 未必擋得住，F8 做後備。
   參數集中喺 TUNE，預設值 = 現行寫死值；改滑桿即時生效 +
   存 localStorage（reload 保留），「回復預設」清除。
   調好㩒「複製參數」將 JSON 貼返俾 Muse 寫死入 code。 */

export var TUNE_DEFAULTS = {
  /* 壓炮 */
  supportFwd: -.28,     /* 左手壓點前後（炮身本地 z，負=近肘） */
  supportHeight: .31,   /* 左手壓點高低（炮軸上方距離） */
  elbowLow: 1.35,       /* 左肘放低程度（IK pole 向下力度） */
  bodyFront: 1,         /* 身體正向程度 0..1（1=完全正向） */
  lowerStable: 1,       /* 原地蓄力下身穩定 0..1（hips 校正+釘腳） */
  headUpright: 1,       /* 原地蓄力頭部直立 0..1（roll 校正） */
  /* 瞄準 */
  armExtend: 1,         /* 右臂伸直程度 0..1 */
  chestSide: .34,       /* 移動瞄準胸側身角度 rad */
  headStable: .88,      /* 頭穩定程度 0..1 */
  /* 手感 */
  recoil: 1,            /* 後座幅度倍率 */
  tremor: 1,            /* 蓄力震顫倍率 */
  recoverSpeed: 1,      /* 射擊姿勢回復速度倍率 */
  /* 動作速度 */
  runSpeed: 1, idleSpeed: 1, slashSpeed: 1,
  /* 鏡頭 */
  crosshairTop: 35,     /* 準星高度（screen top %，直屏 +2.5） */
  shoulder: 1.55,       /* 肩位偏移（直屏按比例） */
  camDist: 9.6,         /* 鏡頭距離（直屏按比例） */
  /* 控制器 */
  padCamSens: 1,        /* 右搖桿鏡頭靈敏度倍率 */
  autoAimCamSpeed: 20   /* L2 自動瞄準鏡頭跟隨速度（/秒，指數趨近） */
};
export var TUNE = Object.assign({}, TUNE_DEFAULTS);

var LS_KEY = 'rm-online-tune-v1';
var LS_MIG_AUTOAIM20 = 'rm-online-tune-mig-autoaim20';
try {
  var saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
  if (saved) for (var k in TUNE_DEFAULTS)
    if (typeof saved[k] === 'number' && isFinite(saved[k])) TUNE[k] = saved[k];
  /* 2026-12-20 跟隨速度預設 12→20：舊 localStorage 值一次性遷移覆蓋，
     之後用戶喺面板再改（含改返 12）照尊重，唔再覆蓋 */
  if (!localStorage.getItem(LS_MIG_AUTOAIM20)) {
    TUNE.autoAimCamSpeed = 20;
    localStorage.setItem(LS_MIG_AUTOAIM20, '1');
    localStorage.setItem(LS_KEY, JSON.stringify(TUNE));
  }
} catch (e) { /* localStorage 唔可用照用預設 */ }

function saveTune() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(TUNE)); } catch (e) {}
}
export function applyTuneCss() {
  var r = document.documentElement.style;
  r.setProperty('--cross-top', TUNE.crosshairTop + '%');
  r.setProperty('--cross-top-portrait', (TUNE.crosshairTop + 2.5) + '%');
}
applyTuneCss();

var GROUPS = [
  ['壓炮姿勢', [
    ['supportFwd', '左手壓點前後', -.6, .1, .01],
    ['supportHeight', '左手壓點高低', .1, .55, .01],
    ['elbowLow', '左肘放低程度', 0, 2.5, .05],
    ['bodyFront', '身體正向程度', 0, 1, .05],
    ['lowerStable', '下身穩定程度', 0, 1, .05],
    ['headUpright', '頭部直立程度', 0, 1, .05]
  ]],
  ['瞄準姿勢', [
    ['armExtend', '右臂伸直程度', .3, 1, .05],
    ['chestSide', '胸側身角度（移動）', 0, .7, .02],
    ['headStable', '頭穩定程度', 0, 1, .02]
  ]],
  ['射擊手感', [
    ['recoil', '後座幅度', 0, 2.5, .1],
    ['tremor', '蓄力震顫', 0, 3, .1],
    ['recoverSpeed', '姿勢回復速度', .3, 3, .1]
  ]],
  ['動作速度', [
    ['runSpeed', '跑步速度倍率', .4, 2, .05],
    ['idleSpeed', '待機速度倍率', .4, 2, .05],
    ['slashSpeed', '揮劍速度倍率', .4, 2, .05]
  ]],
  ['鏡頭準星', [
    ['crosshairTop', '準星高度 %', 20, 50, .5],
    ['shoulder', '肩位偏移', 0, 2.5, .05],
    ['camDist', '鏡頭距離', 6, 14, .2]
  ]],
  ['控制器', [
    ['padCamSens', '右搖桿鏡頭靈敏度', .3, 3, .05],
    ['autoAimCamSpeed', '自動瞄準鏡頭跟隨速度', 2, 24, .5]
  ]]
];

var panel = null, sliders = {}, copyBox = null, statusEl = null;

function fmt(v) { return (Math.round(v * 100) / 100).toString(); }

function buildPanel() {
  panel = document.createElement('div');
  panel.id = 'tunePanel';
  panel.className = 'hidden';
  var html = '<div class="tune-head"><b>🎚 動作調較</b>' +
    '<button type="button" id="tuneClose">✕</button></div>' +
    '<div class="tune-note">拉滑桿即時生效，自動儲存。' +
    '調好㩒「複製參數」貼俾 Muse 寫死。</div>';
  GROUPS.forEach(function (g) {
    html += '<div class="tune-group">' + g[0] + '</div>';
    g[1].forEach(function (s) {
      html += '<label class="tune-row"><span>' + s[1] + '</span>' +
        '<input type="range" data-tune="' + s[0] + '" min="' + s[2] +
        '" max="' + s[3] + '" step="' + s[4] + '">' +
        '<b data-tune-val="' + s[0] + '"></b></label>';
    });
  });
  html += '<div class="tune-btns">' +
    '<button type="button" id="tuneCopy">📋 複製參數</button>' +
    '<button type="button" id="tuneReset">↩ 回復預設</button></div>' +
    '<div class="tune-status" id="tuneStatus"></div>' +
    '<textarea id="tuneCopyBox" class="hidden" readonly rows="6"></textarea>';
  panel.innerHTML = html;
  document.body.appendChild(panel);
  /* 面板上操作唔好漏去遊戲（拖鏡頭/開火/滾輪切武器） */
  ['mousedown', 'mouseup', 'wheel', 'touchstart', 'pointerdown']
    .forEach(function (ev) {
      panel.addEventListener(ev, function (e) { e.stopPropagation(); },
        { passive: true });
    });
  panel.querySelectorAll('input[data-tune]').forEach(function (inp) {
    var key = inp.getAttribute('data-tune');
    sliders[key] = inp;
    inp.addEventListener('input', function () {
      TUNE[key] = parseFloat(inp.value);
      syncLabels(); applyTuneCss(); saveTune();
    });
  });
  copyBox = panel.querySelector('#tuneCopyBox');
  statusEl = panel.querySelector('#tuneStatus');
  /* 面板掣㩒完要 blur：唔係之後㩒 Enter/Space（跳/互動）會誤觸
     focus 住嗰個掣，尤其「回復預設」 */
  panel.querySelector('#tuneClose').addEventListener('click', function (e) {
    toggleTunePanel(false); e.currentTarget.blur();
  });
  panel.querySelector('#tuneReset').addEventListener('click', function (e) {
    Object.assign(TUNE, TUNE_DEFAULTS);
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    syncSliders(); applyTuneCss();
    statusEl.textContent = '已回復預設';
    e.currentTarget.blur();
  });
  panel.querySelector('#tuneCopy').addEventListener('click', function (e) {
    e.currentTarget.blur(); /* fallback 會再 focus 去 textarea 手動複製 */
    var text = JSON.stringify(TUNE, null, 1);
    function fallback() {
      copyBox.value = text;
      copyBox.classList.remove('hidden');
      copyBox.focus(); copyBox.select();
      statusEl.textContent = '自動複製唔到，請手動複製下面文字';
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        copyBox.classList.add('hidden');
        statusEl.textContent = '✔ 已複製參數，貼俾 Muse 就得';
      }, fallback);
    } else fallback();
  });
  syncSliders();
}
function syncLabels() {
  if (!panel) return;
  panel.querySelectorAll('[data-tune-val]').forEach(function (el) {
    el.textContent = fmt(TUNE[el.getAttribute('data-tune-val')]);
  });
}
function syncSliders() {
  for (var k in sliders) sliders[k].value = TUNE[k];
  syncLabels();
}
export function toggleTunePanel(force) {
  /* 未開過面板就叫閂（resetToTitle 初載）唔好為咗閂而起個 DOM */
  if (!panel && force === false) return false;
  if (!panel) buildPanel();
  var show = typeof force === 'boolean' ? force
    : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !show);
  var btn = document.getElementById('tuneBtn');
  if (btn) {
    btn.classList.toggle('on', show);
    btn.setAttribute('aria-pressed', show ? 'true' : 'false');
  }
  if (show) {
    /* 任務中 pointer lock 生效時游標被鎖，拉唔到滑桿：開面板
       主動退 lock 釋放游標。先 unhide 先退，pointerlockchange
       嗰陣 tunePanelOpen() 已係 true，input.ts 唔會當 Esc 暫停。
       遊戲唔暫停（即時睇姿勢；敵人照郁係已知取捨）。
       閂面板唔自動重新 lock（瀏覽器冷卻期），行 drag mode，
       㩒返 canvas 先再 lock。 */
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (panel.contains(document.activeElement)) {
    /* 閂面板順手放走滑桿/textarea 嘅 focus，方向鍵即刻返去轉鏡頭，
       唔好留喺隱藏咗嘅控件上面 */
    document.activeElement.blur();
  }
  return show;
}
export function tunePanelOpen() {
  return !!panel && !panel.classList.contains('hidden');
}
/* 開關掣放測試控制區（大廳/任務都㩒到） */
export function initTuneButton() {
  var host = document.getElementById('testControls');
  if (!host || document.getElementById('tuneBtn')) return;
  var btn = document.createElement('button');
  btn.id = 'tuneBtn'; btn.type = 'button';
  btn.setAttribute('aria-pressed', 'false');
  btn.title = '動作調較面板（F8 / F11）';
  btn.innerHTML = '🎚 動作調較 <span>[F8/F11]</span>';
  btn.addEventListener('click', function () {
    toggleTunePanel(); btn.blur();
  });
  host.appendChild(btn);
}
