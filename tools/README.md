# tools — Mixamo FBX 轉 GLB 合併

將 Mixamo 下載嘅角色 + 動作 FBX 合併成一個 GLB
（角色 mesh + 骨架 + 全部動作 clips），俾 game 用
`THREE.GLTFLoader` + `AnimationMixer` 載入播放。

## 用法

1. 第一次先裝工具依賴（同 game 嘅依賴分開，唔入 shipped bundle）：

   ```sh
   cd tools && npm install && cd ..
   ```

2. 將 Mixamo 下載嘅 FBX 放入 `assets/mixamo/`：

   - `character.fbx` — 角色，**With Skin**、T-pose
   - `idle.fbx`、`run.fbx`、`jump.fbx`、`fall.fbx`、`slash1.fbx`、
     `slash2.fbx`、`slash3.fbx`、`spin.fbx`、`shoot.fbx`、
     `hurt.fbx`、`roll.fbx`、`death.fbx` — 每個動作一個檔，
     **Without Skin**、**In Place** 剔選、30 FPS、
     Keyframe Reduction: none。clip 名 = 檔名（唔包 `.fbx`），
     之後加動作就係加多個 FBX 入嚟。

3. 行轉換：

   ```sh
   npm run mixamo:glb
   ```

   輸出 `public/models/hunter.glb`（Vite 會原封 copy 入 `dist/`，
   game 以相對路徑 `models/hunter.glb` 載入，配合 `base: './'`）。

   選項：`--input DIR`、`--output FILE.glb`、
   `--character 名.fbx`、`--no-lock-root-xz`（見下）。

4. game 接入已預備好（`src/game/glbHunter.ts`）：有
   `public/models/hunter.glb` 就自動用 GLB 模型 + 12 個 clip
   動作（大廳/任務/背包預覽），冇就靜默 fallback 程序 Hunter，
   唔使改 code。試手感用單檔預覽：

   ```sh
   npm run preview:file
   ```

   build + 將 JS/CSS inline 成 `../rm-online-vs-preview.html`；
   GLB 存在就以 base64 注入 `window.__RM_HUNTER_GLB_B64__`
   （loader 優先用注入版，其次 fetch 相對路徑
   `models/hunter.glb`），嵌入式預覽載唔到外部檔案都試到
   真人動作。冇 GLB 時預覽照常產生、程序模型照行。
   選項：`node tools/make-preview.mjs --out 路徑`、
   `--no-build`（用現有 `dist/`）。

## 工具做咗啲乜

- 每個 FBX 用 FBX2glTF（`fbx2gltf` 套件內置 native binary）
  轉 GLB：Mixamo 嘅 cm 尺度自動轉 m，骨名保留 `mixamorig:Hips`
  呢種原名（注意：Three.js 載入時會剝走冒號，runtime 變
  `mixamorigHips`，掛武器搵骨嗰陣用 runtime 名）。
- 用 `@gltf-transform/core` 將每個動作嘅 channels/samplers
  copy 入角色文件，按骨名 remap，clip 改名做檔名
  （唔留 Mixamo 內部名 `mixamo.com`）。角色檔入面如果有
  baked 動作會掉走，只 ship 命名 clips。
- **Root XZ 鎖定**（預設開）：hips 水平位移鎖喺第一格，
  垂直（bob/跳/跌）保留。In Place 下載本身唔應該行走，
  但 hips 水平仍會漂少少；如果唔小心下載咗非 In Place 版，
  角色會喺 clip 入面行幾米再彈返轉頭。鎖定之後移動完全
  由 game controller 控制。工具會印每個 clip 嘅漂移距離，
  漂移大即係嗰個檔可能冇剔 In Place。真係想要 root motion
  先加 `--no-lock-root-xz`。
- 尺度檢查：印角色高度同腳底 y；如果高度似 cm（>10），
  自動將 scene root 縮 0.01 並警告。

## 授權 / git

- `assets/mixamo/` 已 gitignore：Mixamo 授權唔俾派原始 FBX，
  原始檔只留本地，唔入 repo。
- 輸出 `public/models/hunter.glb` 係 game 資產（授權容許
  喺遊戲入面 ship），可以入 repo / deploy。
- `tools/node_modules/` 跟 repo 嘅 `node_modules/` ignore 規則，
  唔入 repo；`tools/package-lock.json` 入，鎖版本。

## 常見問題

- **Missing tool dependencies**：未行 `cd tools && npm install`。
- **No character.fbx**：角色檔未放入 `assets/mixamo/`，
  或者改咗名（要用 `--character` 指明）。
- **channel target(s) not in character skeleton**：
  動作同角色唔係同一套骨（例如動作係喺另一個角色身上
  下載、或者上傳自訂角色綁骨後又換咗）。全部動作要喺
  同一個角色預覽狀態下載。
- **Character has no skin/skeleton**：角色下載嗰陣揀咗
  Without Skin，要 With Skin 重新下載。
- **clip 漂移距離好大**：嗰個動作冇剔 In Place。
  預設鎖定會照用得，但動作本身嘅步幅會俾人感覺原地
  踏步，最好返 Mixamo 剔 In Place 重新下載。
- **檔案好大**：每個 clip 約幾百 KB（視乎長度）。
  12 個短 clip 加角色預計 2–5 MB；真係太大先考慮
  減 keyframe 或者壓縮，唔好喺下載嗰陣開
  Keyframe Reduction（會食動作細節）。

## 驗證記錄（2026-12-18）

用 three.js examples 嘅 Samba Dancing FBX（Mixamo 角色 +
18.17 秒動作，本地測試、冇入 repo）扮 character + idle/run/
slash1 三個 clip 行通全程：

- 輸出 GLB 4.14 MB（3 個 18 秒長 clip；真 clip 短好多），
  2 mesh、2 skin、52 joints、高度 1.80 m、腳底 y≈0。
- `GLTFLoader` 載入成功，clips 名 idle/run/slash1，
  每 clip 53 tracks；`AnimationMixer` 播放同 crossfade 正常，
  右手喺 clip 期間移動 0.476 m（骨骼真係郁）。
- hips XZ 鎖定後水平範圍 0.0000 m，垂直 bob 0.225 m 保留。

## 接入層驗證記錄（2026-12-18）

用 Samba Dancing 測試 GLB 複製出齊 12 個命名 clip（同一動作，
本地測試、驗證完已移除，冇入 repo）驗證 `glbHunter.ts`：

- fetch（serve dist）同 base64 注入（單檔預覽）兩條路都載入
  成功，12 clips 齊，程序模型隱藏；冇 GLB 時 fallback 程序版，
  大廳入任務行得通，零 page error。
- 12 個狀態（idle/run/jump/fall/slash1-3/spin/shoot/hurt/roll/
  death）逐個驅動都切啱 clip，crossfade 權重中途約 0.56→1；
  缺 clip 時用最接近頂上（slash2→slash1、roll→run、death→idle）。
- 模型高 1.805m 自動縮放 x1.801 到 3.25，腳底 bbox minY=0；
  rest pose 武器 +Z 對前臂夾角 0°（動作中跟手腕屈曲約 22°，
  屬正常）；右手骨 0.5 秒移動 0.853m（骨骼真郁）。
- 慢動作 x0.3：mixer action time 同遊戲 animTime 同步推進
  （正常/慢動作兩段 action 增量 = animTime 增量，比例約 1）。
- 背包預覽用 GLB clone + idle pose，武器跟 palette 顯示/換色；
  裝甲 overlay 喺 GLB 上冇，屬已知限制。
