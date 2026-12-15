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

## 運行

`index.html` 係單檔版本（Three.js 已內嵌），唔使 build：

- 直接用瀏覽器開 `index.html`，或者
- 開 GitHub Pages（Settings → Pages → Deploy from branch `main` / root），
  之後去 `https://kscheung.github.io/rm-online/` 玩。

## 狀態

Prototype 階段：核心戰鬥循環已完成，細節（手感、平衡、內容）之後慢慢再調。
之後計劃：大廳 + 任務櫃台、更多 Maverick / 特殊武器、4 人合作（Colyseus）。
