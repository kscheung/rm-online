# RM Online — Maverick Hunter Combat Prototype

用 Three.js 整嘅單人戰鬥 prototype：洛克人 X / Maverick Hunters 主題，
PSO2 Classic 式 instanced 任務玩法（唔係開放世界），日本動畫渲染
（cel shading + 黑色描邊）。

同人作品（derivative fan work），非商業用途，所有模型以程式即時生成，
冇用官方素材。

## 玩法

清除工廠入面 3 波 Maverick，之後擊敗冰原企鵝型 Boss。

| 操作 | 功能 |
|---|---|
| WASD | 移動 |
| 滑鼠拖動 / Q·E / 方向鍵 | 轉鏡頭 |
| 左鍵 | Buster 射擊（長按蓄力） |
| 右鍵 / F | Z-Saber 三段連擊 |
| Shift | Dash 閃避（無敵幀） |
| Space | 跳躍 |
| 1 / 2 | 特殊武器：冰散射 / 電連鎖 |
| R | Sub Tank 回復 |

攻擊後啱 timing 再攻擊會觸發 JUST ATTACK 傷害加成。
Boss 弱電屬性。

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
    data.ts                 敵人數值、波次、顏色常數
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

## 狀態

Prototype 階段：核心戰鬥循環已完成，細節（手感、平衡、內容）之後慢慢再調。
之後計劃：大廳 + 任務櫃台、更多 Maverick / 特殊武器、4 人合作（Colyseus）。
