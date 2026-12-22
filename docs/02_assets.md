# 素材库盘点（实测结果）
## 技能库
- 内置技能目录：**空**（`skill("game-design")` → unknown）。环境内不存在游戏策划/关卡/美术/手感类技能包。
- 顶上方案（方法论文本直接写入 00_DIRECTIVE，不作占位）：MDA 框架、Swink《Game Feel》手感三要素、Schell 透镜、关卡"节拍→读→奖励"结构、ACES 色彩管线、Naughty Dog 式 juice 时间轴。
## 素材库（外网）
| 库 | 状态 | 实测 |
|---|---|---|
| Poly Haven API + CDN | ✅ 可调通 | 纹理/HDRI/模型全部下载成功 |
| ambientCG API | ✅ 可调通 | `Rock030_1K-JPG.zip` 9.6MB 下载成功 |
| three.js 示例资产 (threejs.org) | ✅ 可调通 | Soldier.glb / HDR 均 200 |
| npm registry | ✅ 可调通 | three@0.160 包已落地 vendor |
| Kenney (kenney.nl) | ❌ 403 | 不可用 |
| OpenGameArt 直链 | ❌ 404 | 站点可访问，直链不可用 |
| Freesound API | ❌ 410 | 不可用 |
| GitHub raw / itch.io | ❌ 连接失败 | 不可用 |
## 实际到手（assets/）
- 纹理 5 套 PBR（diff/nor_gl/rough）：stone_pavers（含 AO）、rusty_metal_02、dark_wood、fabric_leather_01、bamboo_veneer
- 模型 7 件（glTF + 贴图）：gothic_statue、antique_estoc、kite_shield、lantern_chandelier_01、brass_candleholders、horse_statue_01、marble_bust_01
- HDRI 2 张：moonless_golf_1k、dikhololo_night_1k
- 音频库：**全不可达 → 改为 WebAudio 程序化合成三层音频**（底噪/动作/音乐），效果可完全对齐画面（音早于画）。
## 技能名 / 库名清单（交付要求）
- 技能：`game-design`、`level-design`、`art-direction`、`game-feel` —— 均**不存在**，已用方法论替代（见上）。
- 库：`polyhaven:api`、`polyhaven:cdn`、`ambientcg:api`、`threejs:examples`、`npm:registry`（可用）；`kenney:web`、`opengameart:direct`、`freesound:api`、`github:raw`、`itch:io`（不可用）。
