# RM Online — Mecha Hunter Combat Prototype

用 Three.js 整嘅單人戰鬥 prototype：機械獵人主題，
大廳接任務、傳送出發嘅 instanced 任務玩法（唔係開放世界），日本動畫渲染
（cel shading + 黑色描邊）。

同人作品（derivative fan work），非商業用途，所有模型以程式即時生成，
冇用官方素材。

## 玩法

大廳任務流程：任務櫃台接任務（可取消/改接，接好可先換裝行商店街），再去任務櫃台右邊傳送點出發先開始（未接任務傳送點熄機無特效，接好特效半秒 fade in）；返大廳要重新接，結算「再接同一任務」都係返大廳已接好、仍要去傳送點。

任務地圖係圖狀探索地圖，按任務分級（`level.profile`）：冰原
simple 9 區（含 Boss 前回復區）/2 核心/敵少，開局唔難打；熔爐 complex 13 區（含回復區）/
3 核心，分支之間有環路/捷徑，另有可選死路寶箱區。區域以
節點/邊圖連接，唔係線性順序。第一區係固定形狀出發區（30x28，唔出怪所以做細啲）、零
怪物；之後中樞分左右分支。普通連接全部開放，玩家可自選
次序、返轉頭或繞路；只有 Boss 閘封鎖，要收集分佈喺分支嘅
核心先開；閘後有固定小回復區（零怪，回復裝置行近 E 用一次
回滿 HP，滿血唔消耗），入 Boss 區後封鎖閘關閉唔俾返回重用（核心裝置有護盾，
清晒所在區敵機先可以行近收集）。區塊形狀唔係全部正方形：
寬闊長方形、L 形凹位、T 形分支、環形中央障礙繞行、窄長區、
斜向階梯通道，多出口跟圖邊開口。種子決定區塊形狀/鏡像、
捷徑邊開關（complex 關 1–2 條）、寶箱區位置同核心分佈；
規劃器驗證圖連通、核心可達、Boss 閘前可達、環路同
footprint 唔重疊。遊戲內唔提供區域名、走法
提示或區域數字：HUD 只顯示核心進度、當前區殘敵同裝置/閘門
狀態；右邊小地圖固定比例、以玩家為中心，只顯示實際到達過
嘅區域，未到達完全唔畫，同一區多形狀只描 union 外輪廓。任務中按 M（或地圖掣）開全地圖：用已探索範圍 fit 畫面，標玩家位置方向同已到達區嘅核心/寶箱狀態，開圖時任務暫停（敵人/計時唔郁），再按 M/Esc 關；靜音改 N。
敵人入區先分段生成，同時存活上限 8；生成點經每區 grid BFS
驗證，只揀入口去到、玩家打到嘅位置，唔會生入四面圍死嘅
口袋（環島掩體亦留角位開口）；敵人長時間冇移動或位置唔可達
會自動重新定位去同區合法位置，唔會卡關清唔到區。離開未清區域敵人同
queue 保留，返嚟繼續，清晒唔重生。清區回復 HP +16 同補滿 WE。
寶箱區（complex）可跳過，清區後開啟得裝甲部件或 2 粒修復
膠囊（種子決定）。
任務一「冰原工廠討伐作戰」simple 地圖全圖非 Boss 敵機 21 隻
（全部必經；中樞 2、分支入口各 3、核心區各 4、閘前 5，
開局零重炮台），擊敗冰原企鵝（弱電、必掉冰結散射技能）；
完成後解鎖任務二「熔爐工廠討伐作戰」，complex 地圖換熔爐
主題，每個戰鬥區多 1 隻（全圖 69 隻），Boss 熔爐雄獅弱冰
抗電（同企鵝對調，要配冰技能出擊），首次必掉二級光劍
「熔爐光劍」。評級門檻：冰原 S 6:00 內 + HP 剩 45% 以上、
A 8:00、B 11:00；熔爐 S 9:30 + HP 45%、A 12:00、B 15:30。

| 操作 | 功能 |
|---|---|
| WASD | 移動 |
| 滑鼠拖動 / Q·E / 方向鍵 | 轉鏡頭 |
| 左鍵 | 普通攻擊（手炮長按蓄力 / 光劍三段連斬，跟目前 palette 武器） |
| Tab / Z / 滑鼠滾輪 | 切換武器 palette（預裝 3 組） |
| 1 / 2 / 3 | 技能格（右鍵 / F = 技能格 1） |
| 6 / 7 / 8 / 9 / 0 | 道具快捷格 subpalette（大廳背包自行安排，T = 第一格別名） |
| Shift | Dash 閃避（無敵幀） |
| Space | 跳躍 |
| R | 備用能源罐回復 |

攻擊後啱 timing 再攻擊會觸發 精準連擊 傷害加成。
Boss 弱電屬性（手炮技能「連鎖閃電」），打贏 Boss 解鎖手炮技能
「冰結散射」。武器分手炮 / 光劍兩種，技能只可以配相容種類：
手炮技能有連鎖閃電、冰結散射；光劍技能有旋風迴旋斬、疾風突進斬。
大廳換裝終端可以預裝武器入 3 組 palette、配技能格、安排道具快捷格。

## 本地開發

需要 Node.js 22+。

```bash
npm install     # 安裝依賴
npm run dev     # 開發伺服器（Vite，熱更新）
npm run build   # typecheck + 生產 build，輸出去 dist/
npm run preview # 預覽 build 結果
npm run preview:file # build + inline 成單檔預覽（../rm-online-vs-preview.html，有 GLB 自動注入）
npm run typecheck
```

## 專案結構

```
index.html                  入口頁面（markup）
src/
  main.ts                   程式入口
  style.css                 HUD / 介面樣式
  game/
    data.ts                 敵人數值、顏色常數
    quests.ts               任務 registry（區塊參數 / Boss / 掉落 / 評級）
    level.ts                圖狀關卡（節點/邊 registry / 核心 / 寶箱 / Boss 閘 / 分區生成）
    equipment.ts            物品 catalog（武器 / 裝甲 / 補品）+ 背包容量
    skills.ts               技能 catalog（相容武器種類 / WE 消耗 / 解鎖）
    save.ts                 存檔（v4 palette 制，自動 migrate v1/v2/v3）/ 背包 / 掉落
    lobby.ts                大廳、任務列表、角色面板 + 背包 + palette 設定
    util.ts                 共用小工具
    audio.ts                WebAudio 合成音效
    scene.ts                Three.js setup、toon material、描邊
    arena.ts                爆桶 / 障礙碰撞 / 鏡頭遮擋淡出共用層（舊競技場已退役）
    characters.ts           角色 / 敵人 / Boss 程序建模（武器 builder 同 GLB 版共用）
    glbHunter.ts            Mixamo GLB Hunter 接入（載入 / mixer 混合 / cel / 武器掛骨，冇 GLB fallback 程序版）
    fx.ts                   粒子、弧光、彈道池等特效
    state.ts                遊戲狀態、任務流程、開始/結束
    input.ts                鍵盤 / 滑鼠 / 觸控輸入
    player.ts               玩家動作、更新、動畫
    damage.ts               傷害結算
    enemies.ts              敵人 AI + Boss AI
    projectiles.ts          彈道 / 衝擊波更新
    hud.ts                  HUD 更新
    loop.ts                 鏡頭、區塊推進、主迴圈
.github/workflows/deploy.yml  GitHub Pages 自動部署
```

模組暫時以 `// @ts-nocheck` 過渡（由單檔 prototype 機械拆分而來），
型別之後逐步補上。

## 部署

Push 去 `main` 會觸發 GitHub Actions（`.github/workflows/deploy.yml`）：
`npm ci` → `npm run build` → 部署 `dist/` 去 GitHub Pages。

首次部署如果 Pages 未開，去 repo Settings → Pages，
Source 揀 **GitHub Actions**。之後每次 push 都會自動更新
`https://kscheung.github.io/rm-online/`。

## 加新任務 / 新裝備

任務櫃台同換裝都係 data 驅動列表，加內容主要係加資料：

- **新任務**：喺 `src/game/quests.ts` 嘅 `QUESTS` 加一筆（id、名稱、
  `map.theme` 主題、`level.profile` 地圖複雜度（simple/complex）、
  `level.enemyBonus` 每個戰鬥區額外敵人數、Boss、
  掉落表、評級門檻、解鎖條件），櫃台列表會自動出現，區塊地圖
  自動生成。新 Boss 外觀要另外喺 `characters.ts` 加 builder 再引用；
  新主題色喺 `level.ts` 嘅 `THEMES` 加一組。
- **新區塊 / 改地圖圖**：佈局款式喺 `src/game/level.ts` 嘅
  `SECTION_DEFS` 加一筆（id、名稱、`shape`、`layout` key、敵人
  配比 `mix` [melee, flyer, heavy]、`minHeavy`、爆桶數），再喺
  `buildLayout` 加佈局分支，然後將 id 加入對應 profile 節點嘅
  `layouts` 池。地圖複雜度喺 `LEVEL_PROFILES`（simple/complex，
  各有節點/邊/核心數/環路/捷徑移除數；節點可覆寫 `mix`/
  `minHeavy`），新任務喺 quests 揀 profile，將來加複雜度加
  一筆 profile。同時存活上限係 `MAX_ALIVE`
  （而家 8）。改完要用 `validatePlan` 掃種子確認連通/核心可達/
  唔重疊。
- **新武器 / 裝甲**：喺 `src/game/equipment.ts` 嘅 `EQUIPMENT_CATALOG`
  加一筆。武器填 `weaponType`（buster 手炮 / saber 光劍）同 `attack`
  普通攻擊傷害（唔同級數改呢度），入背包後喺 palette 設定預裝；
  裝甲填部位同 `stats`，同部位只可裝一件。想俾佢掉落，就喺任務嘅
  `drops` pool 加佢個 id。
- **新技能**：喺 `src/game/skills.ts` 嘅 `SKILL_CATALOG` 加一筆
  （相容 `weaponType`、WE 消耗、圖示、是否開局解鎖），再喺
  `player.ts` `trySkill` 加招式行為；想 Boss 掉落解鎖就將技能 id
  填入任務 `drops.bossGuaranteed`。
- **新補品**：catalog 加 `kind:"consumable"` 一筆（`stackLimit` 每格
  重疊上限、`heal` 回復量），任務 `drops.consumablePool` 加佢個 id。
- id 唔好改舊嘅：存檔用 id 記庫存、裝備同任務完成次數。

## 背包規則

- 容量固定 40 格（`equipment.ts` 嘅 `BACKPACK_CAPACITY`），空格照顯示，
  只顯示擁有嘅物品；已裝備喺左邊角色面板，唔佔背包格。
- 裝備逐件獨立佔一格（重複件各自一格）；補品同款重疊，
  超過 `stackLimit`（修復膠囊 99）開新格。
- 修復膠囊：敵機獨立判定掉落（唔影響裝備掉落率），安排入
  subpalette 快捷格（預設第一格，鍵 `6`，`T` 係第一格別名）
  使用回復 HP 40；快捷格可以喺背包自行安排邊格放邊種補品。
- 背包滿：掉落照入庫（超格顯示 + 警示），唔會唔見物品；
  卸下裝備嗰陣背包滿就唔俾卸，要先整理。

## 人物建模 pipeline

角色模型全部喺 `src/game/characters.ts` 以程序幾何砌（圓柱/球/錐/
斜切盒），cel shading + 黑色描邊喺 `scene.ts` 嘅 `part()` 統一加。
Hunter 係模組化骨架 builder，之後新角色 / Boss 跟同一套做法：

- **骨架層級**（`buildHunter()`，節點名喺 `refs.bones`）：
  `grp → hips → legL/legR → kneeL/kneeR → ankleL/ankleR`；
  `hips → spine → chest（refs.torso）→ head`；
  `chest → armL/armR（肩）→ elL/elR（肘）→ wristL/wristR（腕）`。
  部件 mesh 掛喺對應關節節點，動作只驅動節點旋轉
  （`player.ts` `animateHero`：hips bob、chest 扭腰、膝/踝跑步循環），
  唔好逐件 mesh 散郁。
- **方向約定**：角色 forward = +Z（`ry=0` 面向 +Z，
  forward = (sin ry, cos ry)）。手炮炮管 / 劍刃 built pointing +Z，
  再繞 X 轉 +90° 貼住前臂軸：手臂垂低指向下，舉臂向前
  （`arm.rotation.x=-π/2`）正對前方。加新武器跟呢個約定，
  並量度 8 個 facing 嘅武器軸對 forward 角度（應該 0°）。
- **部件換色換件**：裝備 overlay 件（頭感應翼、胸甲板、肩甲、
  足甲殼）預先砌喺正確關節、預設隱藏；`applyHunterGear(built, gear)`
  按已裝備物品開關 overlay + 用 catalog `color` 染色，武器色入
  劍刃（光劍）/ 手炮環（手炮）。戰鬥模型（`state.ts`
  `refreshHeroGear`）同背包預覽（`lobby.ts` `renderPreview`）
  共用同一 builder，唔好分叉。新裝甲想有外觀差異，就喺對應關節
  加 overlay 件並登記入 `refs.gear` / `refs.gearMats`。
- **加新角色 / Boss**：喺 `characters.ts` 加 builder，骨架節點命名
  跟返上面（hips/spine/chest/head/arm/el/wrist/leg/knee/ankle），
  動作 code 就可以共用；配色用參數入（參考 `buildBoss(variant)`）。
  真正精細造型（曲面裝甲、面部、布料）要 Blender 等建模工具出
  glTF 再入，骨架節點名保持一致就可以接返現有動作。
- **效能**：每件 part 自動加描邊 mesh，mesh 數約係部件數 ×2；
  Hunter 而家約 140 mesh（含隱藏 overlay）。加部件留意總數，
  細件裝飾可以 `outline:false`。
- **Mixamo 真人動作（接入已預備好）**：`tools/mixamo-to-glb.mjs`
  將 Mixamo 角色 + 動作 FBX（放 `assets/mixamo/`，gitignore）
  合併成 `public/models/hunter.glb`，clip 名跟檔名。game 接入層
  喺 `src/game/glbHunter.ts`，已經接通：啟動時載入
  `models/hunter.glb`（相對路徑），成功就用 GLB 模型 + 真人動作
  取代程序 Hunter（大廳、任務、背包預覽共用），載唔到就靜默
  fallback 程序版，行為同之前一樣。FBX 齊咗之後嘅確切步驟：
  1. FBX 放 `assets/mixamo/`：`character.fbx`（With Skin、T-pose）
     加 `idle/run/jump/fall/slash1/slash2/slash3/spin/shoot/hurt/
     roll/death.fbx`（Without Skin、In Place、30 FPS）。
  2. 第一次先 `cd tools && npm install && cd ..`，之後行
     `npm run mixamo:glb`，輸出 `public/models/hunter.glb`。
  3. 產生單檔預覽試手感：`npm run preview:file`（build + inline
     成 `../rm-online-vs-preview.html`，有 GLB 會自動 base64
     注入，嵌入預覽都載到；冇 GLB 就程序版照行）。
  4. 正式版唔使改 code：`npm run build` 會將 GLB copy 入
     `dist/models/`，deploy 後自動用真人動作。
  狀態對應：待機 idle、跑 run（速度跟移動）、跳 jump、下落 fall、
  揮劍三段 slash1/2/3、迴旋斬 spin、射擊/蓄力 shoot、受傷 hurt、
  Dash roll、死亡 death，crossfade 過渡；one-shot clip 會加速
  播到貼 gameplay 窗口（判定時機唔變），慢動作 x0.3 一齊縮放。
  缺邊個 clip 就用最接近嗰個頂上（例如 slash2 缺就用 slash1），
  唔會 crash。模型自動縮放到程序 Hunter 高度（`GLB_TARGET_HEIGHT`
  3.25）、腳底貼地、面向對齊 +Z，cel shading + 描邊照舊。
  武器：Mixamo 揮劍/射擊都係右手持械，所以 GLB 版手炮同光劍
  都掛右手骨（`mixamorigRightHand`），跟 palette 顯示其中一件，
  方向按 rest pose 前臂量度（武器 +Z 沿前臂，唔靠估骨軸）；
  程序版維持雙手各一。手炮喺 GLB 版縮到 .68 啱身形。
  外觀：素體染原創 Hunter 配色（`Alpha_Surface` 深藍、
  `Alpha_Joints` 白；有貼圖嘅模型唔染），四件裝甲 overlay
  沿用程序版形狀同 catalog color 掛對應骨（頭盔翼→Head、
  胸板+背翼→Spine2、肩甲→Arm、前臂護板→ForeArm、
  足甲→Foot），`applyHunterGear` 同程序版同一條路開關+染色，
  戰鬥換裝/切 Palette 同背包預覽（GLB clone + idle pose）
  即時一致。

## 狀態

Prototype 階段：核心戰鬥循環已完成，細節（手感、平衡、內容）之後慢慢再調。
獵人總部大廳（長型版 60.6×24.6、樓底 13.2，長型宏偉大堂
原創設計：西端任務區北排左邊總部資訊 counter、中間任務櫃台（正對玩家）、右邊出發傳送點（貼地圓台+兩側貼北牆矮柱+懸浮光環，唔阻路；未接任務無特效，接好半秒 fade in、取消半秒 fade out），南面換裝終端/徽章大屏，中央大堂
地磚直通東端商店街（地面只用地墊/地磚分區，冇馬路中線），
裝備商店/補品商店/強化工房同技能/公會預留店位
沿街成排店面，高牆大窗、貼牆上層走廊（冇斜撐）、吊掛橫幅吊屏、
東端全幅大窗望城市，唔設柱、任務區路中間唔放植栽、全息台放中央
南側；補品商店已開業（信用點買賣補品：修復膠囊 60、大型修復
膠囊 130、能源膠囊回 WE 50 售 50，賣出半價；起始信用點 500，
任務結算按擊殺每隻 8 + Boss 200 + 評級 S/A/B/C 150/100/60/30
發放，失敗擊殺半額；商品清單由 `equipment.ts` 有 buyPrice 嘅
補品生成，存檔 v5 舊存檔遷移補起始金額；賣出分頁加埋背包裝備
逐件賣，賣價按部位基礎價 × 階級倍率：一級裝甲頭 45/身 60/
手 50/腳 50、一級武器 80、二級武器 200，已裝備/已預裝灰色
唔賣得，賣出要確認），其餘商店/工房/預留
店位暫為「籌備中」預留位，設施清單數據化喺 `lobby.ts` FACILITIES registry，
將來開系統改 enabled 加介面分支即可；傢俬有碰撞，鏡頭唔因遮擋郁位，
牆同室內物件擋視線就變透明）、
任務櫃台接任務 + 傳送點出發（列表，兩個任務 + 解鎖條件；已接狀態只存記憶體唔入存檔）、角色面板 + 真格位背包、
武器 palette 系統（3 組預裝武器 + 技能格 + subpalette 道具快捷格）、
掉落同存檔已完成，弱點循環（電剋冰原企鵝 → 冰剋熔爐雄獅）行通；
之後計劃：更多任務 / 暴走機械體 / 唔同級數武器同新技能、4 人合作（Colyseus）。

關卡係圖狀探索地圖（`level.ts`），按任務分級：冰原 simple
9 區/2 核心/21 隻敵，熔爐 complex 13 區（含回復區）/3 核心/環路捷徑/
可選寶箱區；第一區固定形狀零怪；
形狀 registry（寬闊/L/T/環形/窄長/斜向，多出口跟圖邊）、種子
決定形狀鏡像、捷徑開關、寶箱位同核心分佈，規劃器驗證連通/
核心可達/環路/footprint 唔重疊。普通連接全開可自由揀次序同
返轉頭，清區唔重生；碰撞/敵人 bounds/鏡頭遮擋淡出/Boss 閘投射物
封鎖全部跟 footprint 同圖邊。遊戲內無區域名/走法提示/區域
數字，HUD 只顯示核心進度同殘敵，小地圖固定比例以玩家為中心、
只揭示到達過區域、逐區 union 外輪廓（內部接邊唔描）。兩關
共用系統，冰原全圖非 Boss 敵機 21 隻、熔爐 69 隻，Boss 弱點
同掉落不變。遠區分段隱藏（中心距玩家 122 以外唔顯示，當前區
同相鄰區必顯示），同時存活敵人上限 8。
