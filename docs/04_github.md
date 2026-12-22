# GitHub 上传状态（实测 + 阻塞记录）

## 实测（本轮真机回读）
- `command -v git` → **无 git 二进制**（toybox sh，无 root，无法安装）。
- `curl -u txyxds:<密码> https://api.github.com/user` → **HTTP 401 `{"message":"Requires authentication"}`**。
  GitHub 自 2021-08 起对 Git-over-HTTPS 与 REST API **停用账号密码认证**，仅接受 Personal Access Token（PAT）或 SSH key。
- 设备无 `~/.git-credentials`、无 `gh` CLI、无环境变量 token、无 SSH key。
- 网络本身可达：`https://api.github.com/` → 200。

## 结论
**当前无合规上传路径**：所给凭据为「账号+密码」，而 GitHub 已拒绝密码认证；且设备无 git 可执行。按合同条款十二「没有合规路径，只停受影响的步骤，转做其他工作，不等回复」执行：
- 不伪造上传回执、不把「链接/文件名/指针」当成功。
- 本地全量保全：`docs/MANIFEST.sha256`（逐文件 SHA-256）+ 工程目录 `/sdcard/dsh_work/emberfall`。
- 待任一合规凭据（repo-scope PAT 或 SSH 私钥）即可一键推送，无需改代码。

## 解除阻塞所需（任一）
1. 一个 GitHub **Personal Access Token**（classic，勾 `repo` 权限）——用 `isomorphic-git`/API 即可推送，无需 git 二进制。
2. 或设备装 git + 配置 SSH deploy key。

## 恢复推送脚本（拿到 PAT 后直接跑）
```sh
# 占位：设 GHTOKEN=<你的PAT> 后执行
# 用 node + isomorphic-git 逐文件 PUT /repos/txyxds/<repo>/contents/<path>
# 每文件回读 GET 校验 SHA-256 一致才记「检查点已保全」
```
