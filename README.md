# RM Online — Maverick Hunter Combat Prototype

用 Three.js 整嘅單人戰鬥 prototype：洛克人 X / Maverick Hunters 主題，
PSO2 Classic 式 instanced 任務玩法（唔係開放世界），日本動畫渲染
（cel shading + 黑色描邊）。

同人作品（derivative fan work），非商業用途，所有模型以程式即時生成，
冇用官方素材。

## 玩法

大廳接任務：任務一「冰原工廠討伐作戰」清除 3 波 Maverick，擊敗冰原企鵝
（弱電、必掉冰結散射技能）；完成後解鎖任務二「熔爐工廠討伐作戰」，
Boss 熔爐雄獅弱冰抗電（同企鵝對調，要配冰技能出擊），首次必掉二級光劍「熔爐光劍」。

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
| R | Sub Tank 回復 |

攻擊後啱 timing 再攻擊會觸發 JUST ATTACK 傷害加成。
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
    quests.ts               任務 registry（波次 / Boss / 掉落 / 評級）
    equipment.ts            物品 catalog（武器 / 裝甲 / 補品）+ 背包容量
    skills.ts               技能 catalog（相容武器種類 / WE 消耗 / 解鎖）
    save.ts                 存檔（v4 palette 制，自動 migrate v1/v2/v3）/ 背包 / 掉落
    lobby.ts                大廳、任務列表、角色面板 + 背包 + palette 設定
    util.ts                 共用小工具
    audio.ts                WebAudio 合成音效
    scene.ts                Three.js setup、toon material、描邊
    arena.ts                工廠競技場
    characters.ts           角色 / 敵人 / Boss 程序建模
    fx.ts                   粒子、弧光、彈道池等特效
    state.ts                遊戲狀態、波次流程、開始/結束
    input.ts                鍵盤 / 滑鼠 / 觸控輸入
    player.ts               玩家動作、更新、動畫
    damage.ts               傷害結算
    enemies.ts              敵人 AI + Boss AI
    projectiles.ts          彈道 / 衝擊波更新
    hud.ts                  HUD 更新
    loop.ts                 鏡頭、波次推進、主迴圈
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
  波次、Boss、掉落表、評級門檻、解鎖條件），櫃台列表會自動出現。
  場景同 Boss 模型而家係共用嘅；新地圖 / 新 Boss 外觀要另外喺
  `arena.ts` / `characters.ts` 加 builder 再引用。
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

## 狀態

Prototype 階段：核心戰鬥循環已完成，細節（手感、平衡、內容）之後慢慢再調。
大廳、任務櫃台（列表，兩個任務 + 解鎖條件）、角色面板 + 真格位背包、
PSO2 式武器 palette（3 組預裝武器 + 技能格 + subpalette 道具快捷格）、
掉落同存檔已完成，弱點循環（電剋冰原企鵝 → 冰剋熔爐雄獅）行通；
之後計劃：更多任務 / Maverick / 唔同級數武器同新技能、4 人合作（Colyseus）。
