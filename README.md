# 余烬七夜 · EMBERFALL

HTML5 / WebGL2 动作游戏（three.js r160），运行于 Android 真机（Adreno 619 实测）。

- **玩法**：守夜人点燃余烬，抵御四夜钟声；斩 / 闪（无敌帧）/ 御（精准格挡反制）；终夜 BOSS「钟守」。
- **画面**：墨青 `#16202a` × 余烬橙 `#ff6a2a`，月光主光 + 体积光 shaft + 雾纵深，ACES 色调映射，bloom 阈值 1.02。
- **音频**：100% WebAudio 程序化合成三层（底噪 / 动作 / 音乐），关键音早于画面 34ms。
- **QA**：`verify/s_*.png` 六场景截图 + `verify/console.log` 实测凭据；`docs/03_qa.md` 六项硬标准自检。

## 运行
```sh
node tools/serve.mjs . 8080
# 浏览器打开 http://127.0.0.1:8080/index.html
# QA 模式：?qa=1&scene=all（六连拍） / ?qa=1&scene=bench（性能采样）
```

## 目录
- `src/` 游戏源码（core/art/actors/combat/audio/fx/ui/main）
- `assets/` 外网实测可达库下载的 PBR 纹理 / glTF 模型 / HDRI
- `vendor/` three.js r160 + addons（本地化）
- `docs/` 导演指令 / 合同 / 素材盘点 / QA 凭据 / GitHub 状态
- `verify/` QA 截图与回读日志
- `tools/` 本地服务与抓取脚本
