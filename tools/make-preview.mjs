// 單檔預覽產生器：將 Vite build inlined 成一個 HTML，
// 俾嵌入式預覽（chat 入面開）直接玩，唔使 serve dist/。
// 如果 public/models/hunter.glb 存在，順手將 GLB 以 base64 注入
// window.__RM_HUNTER_GLB_B64__（glbHunter.ts 優先用注入版，
// 其次先 fetch 相對路徑 models/hunter.glb），咁單檔預覽都
// 試到 Mixamo 真人動作。冇 GLB 就照常產生，程序模型照行。
//
// 用法（repo root）：
//   npm run preview:file                # build + 產生 ../rm-online-vs-preview.html
//   node tools/make-preview.mjs --out /tmp/preview.html
//   node tools/make-preview.mjs --no-build   # 用現有 dist/，唔重新 build
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
}
const outPath = path.resolve(root, argValue('--out') || '../rm-online-vs-preview.html');
const noBuild = args.includes('--no-build');

if (!noBuild) {
  console.log('[preview] npm run build ...');
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['run', 'build'], { cwd: root, stdio: 'inherit' });
}
const distDir = path.join(root, 'dist');
const indexPath = path.join(distDir, 'index.html');
if (!fs.existsSync(indexPath)) {
  console.error('[preview] dist/index.html 唔存在，先行 npm run build');
  process.exit(1);
}
let html = fs.readFileSync(indexPath, 'utf8');

/* inline CSS：<link rel="stylesheet" ... href="./assets/x.css"> */
html = html.replace(/<link[^>]+rel="stylesheet"[^>]*>/g, (tag) => {
  const m = tag.match(/href="([^"]+)"/);
  if (!m) return tag;
  const cssPath = path.join(distDir, m[1].replace(/^\.\//, ''));
  const css = fs.readFileSync(cssPath, 'utf8');
  return '<style>\n' + css + '\n</style>';
});

/* GLB 注入（有先注入）：classic script，必須喺 module script 之前。
   hunter 同 AzureBuster 手炮都注入；正式版靠 .glb.b64 文字版
   （snapshot 唔入二進制），注入版只俾單檔預覽。 */
function injectGlb(file, globalName) {
  const candidates = [
    path.join(root, 'public', 'models', file),
    path.join(distDir, 'models', file),
  ];
  const p = candidates.find((c) => fs.existsSync(c));
  if (!p) return { inject: '', note: '冇 ' + file + '（fallback）' };
  const b64 = fs.readFileSync(p).toString('base64');
  return {
    inject: '<script>window.' + globalName + '="' + b64 + '";</script>\n',
    note: '已注入 ' + path.relative(root, p) +
      '（' + (fs.statSync(p).size / 1048576).toFixed(2) + ' MB → base64 ' +
      (b64.length / 1048576).toFixed(2) + ' MB）',
  };
}
const hunterInj = injectGlb('hunter.glb', '__RM_HUNTER_GLB_B64__');
const busterInj = injectGlb('azure-buster.glb', '__RM_BUSTER_GLB_B64__');
let inject = hunterInj.inject + busterInj.inject;
let glbNote = hunterInj.note + '；' + busterInj.note;

/* inline JS：<script type="module" ... src="./assets/x.js"></script> */
let inlinedJs = 0;
html = html.replace(/<script[^>]+src="([^"]+)"[^>]*><\/script>/g, (tag, src) => {
  const jsPath = path.join(distDir, src.replace(/^\.\//, ''));
  if (!fs.existsSync(jsPath)) return tag;
  const js = fs.readFileSync(jsPath, 'utf8')
    .replace(/<\/script/g, '<\\/script'); /* 唔好俾字串入面嘅 </script> 截斷 */
  inlinedJs++;
  return inject + '<script type="module">\n' + js + '\n</script>';
});
if (!inlinedJs) {
  console.error('[preview] dist/index.html 入面搵唔到要 inline 嘅 script');
  process.exit(1);
}
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, html);
console.log('[preview] ' + outPath + '（' +
  (html.length / 1048576).toFixed(2) + ' MB）；' + glbNote);
