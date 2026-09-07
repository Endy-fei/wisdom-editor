# 桌面端自动更新设计规格

**日期：** 2026-09-07  
**状态：** 已确认  
**范围：** Windows Tauri 2 桌面应用接入官方 updater，启动自动检测 + 菜单手动检查，应用内下载并安装；发版 CI 产出签名清单

本规格落实 [2026-07-31 桌面端设计](./2026-07-31-wisdom-tauri-desktop-design.md) 中列为非目标的「自动更新」。

---

## 1. 目标

已安装的桌面应用可以自己发现 GitHub Releases 上的新版本，经用户确认后下载 NSIS 安装包并完成安装，无需再打开浏览器。

- 启动后自动检查；仅在有新版本时打扰用户
- 「帮助 → 检查更新」可随时手动检查（已最新或失败要有明确提示）
- 更新可选：用户可以「以后再说」
- 安装包必须通过 Tauri minisign 公钥校验后再安装

## 2. 非目标

- macOS / Linux 更新通道（当前只打 Windows NSIS）
- 强制更新、静默后台下载后再提示
- 国内镜像 / 自建更新服务器
- 给已安装的 1.0.9（不含 updater）做热更新——该版本必须手动安装第一版带更新器的包，之后才能自动更
- 在 `tauri dev` 下自动检查（避免开发时弹生产更新）

## 3. 架构

```
GitHub Release assets
  Wisdom Editor_<ver>_x64-setup.exe
  Wisdom Editor_<ver>_x64-setup.exe.sig
  latest.json
        │
        ▼  HTTPS GET
tauri-plugin-updater（Rust，校验签名）
        │
        ▼  JS: check / downloadAndInstall
desktop/src/update/*  → 弹层 UI
        │
        ▼  NSIS installer（installMode: passive）
tauri-plugin-process relaunch（安装器接管后退出当前进程）
```

端点（写死在 `tauri.conf.json`，与 `package.json` 的 `repository` 一致）：

```text
https://github.com/Endy-fei/wisdom-editor/releases/latest/download/latest.json
```

`/releases/latest/download/latest.json` 会 302 到最新正式版资源。`latest.json` 内部的安装包 URL 使用带版本号的地址：

```text
https://github.com/Endy-fei/wisdom-editor/releases/download/v{version}/{asset}
```

其中 `{asset}` 为实际文件名（空格编码为 `%20`）。

## 4. 组件与文件

| 单元 | 职责 | 依赖 |
| --- | --- | --- |
| `tauri.conf.json` `bundle.createUpdaterArtifacts` + `plugins.updater` | 打包时出 `.sig`；运行时公钥、端点、`windows.installMode: "passive"` | 无 |
| `capabilities/default.json` | 授权 `updater:default`、`process:allow-restart` | 插件 |
| `desktop/src-tauri/src/lib.rs` | 注册 updater / process 插件；「帮助」菜单发出 `menu-check-update` | 插件 crate |
| `desktop/src/update/checkUpdate.ts` | 封装 `check()` / `downloadAndInstall()`；区分自动/手动错误策略 | `@tauri-apps/plugin-updater`、`plugin-process` |
| `desktop/src/update/UpdateDialog.tsx` | 弹层：有更新 / 检查中 / 下载进度 / 已最新 / 失败 | `checkUpdate.ts` |
| `scripts/write-updater-manifest.mjs` | 根据 exe + `.sig` 写出 `latest.json` | Node 标准库 |
| `.github/workflows/release.yml` | 注入签名密钥；上传 exe、`.sig`、`latest.json` | 上述脚本 |

前端不在 Rust 命令里自己实现下载。所有更新网络与验签走官方插件。

## 5. 配置

`desktop/src-tauri/tauri.conf.json`：

```json
{
  "bundle": {
    "createUpdaterArtifacts": true
  },
  "plugins": {
    "updater": {
      "pubkey": "<tauri signer generate 得到的公钥，整段写入，不是文件路径>",
      "endpoints": [
        "https://github.com/Endy-fei/wisdom-editor/releases/latest/download/latest.json"
      ],
      "windows": {
        "installMode": "passive"
      }
    }
  }
}
```

`installMode` 用官方默认推荐值 `passive`：安装器显示小进度窗、不需要用户再点一遍。本应用 NSIS 已是 `currentUser`，不依赖管理员提权。

`desktop/src-tauri/Cargo.toml` 增加 `tauri-plugin-updater` 与 `tauri-plugin-process`。  
`desktop/package.json` 增加对应 `^2` 的 JS 包。

## 6. 数据流

### 6.1 启动自动检查

1. `App` 挂载后，若 `import.meta.env.PROD` 为真，`setTimeout` 800ms 后再调用 `check()`（等窗口先画出来）。
2. `check()` 返回 `null`：结束，无 UI。
3. 抛错（网络、404、解析、超时）：结束，无 UI；可 `console.warn`。
4. 返回 `Update`：打开弹层，标题「发现新版本」，展示「当前版本 {current} → {next}」。不展示 changelog（`latest.json` 的 `notes` 固定为空，避免和 GitHub 自动生成的 Release Notes 抢时序）。按钮：「立即更新」「以后再说」。
5. 「以后再说」只关弹层，本次进程内不再自动弹；下次启动或手动检查才会再出现。

### 6.2 手动检查

1. 系统菜单「帮助 → 检查更新」向 webview `emit("menu-check-update")`。
2. 弹层进入「正在检查更新…」，禁用重复点击。
3. 无更新：展示「当前已是最新版本 {version}」，确认关闭。
4. 有更新：与自动检查同一套「发现新版本」内容。
5. 失败：展示「检查更新失败，请稍后重试」，确认关闭。

开发模式（`import.meta.env.DEV`）不跑自动检查；手动检查仍可调用真实端点，便于冒烟。

### 6.3 下载与安装

1. 用户点「立即更新」。若 `TauriHost.isDirty`：先询问「当前文件未保存，更新将关闭应用。是否先保存？」
   - 保存：调用现有 `host.save()`，失败则中止更新。
   - 不保存：继续更新。
   - 取消：回到发现新版本弹层。
2. 弹层切到下载进度：`update.downloadAndInstall(event => …)` 更新百分比（`Started` / `Progress` / `Finished`）。
3. 下载完成后安装器以 `passive` 模式启动，当前进程退出。Windows 上由安装器完成替换；随后调用 `relaunch()`。若 `relaunch` 在安装器已退出进程时失败，忽略该错误。
4. 下载或安装抛错：弹层改为「下载或安装更新失败」，当前应用与未保存策略保持不变（未关进程则文档仍在）。

下载开始后不再提供取消按钮（插件无稳定取消 API）。关闭弹层不能中止已开始的下载。

## 7. 弹层 UI

应用内模态层（不是系统 `ask`），样式跟现有 `.desktop-toolbar .btn` / `--surface` 变量一致，避免引入新的 UI 库。

状态机（同一组件）：

| 状态 | 出现条件 | 操作 |
| --- | --- | --- |
| `hidden` | 默认 | 无 |
| `checking` | 仅手动检查 | 无按钮 |
| `available` | 发现新版本 | 立即更新 / 以后再说 |
| `downloading` | 正在下载 | 仅进度，无取消 |
| `latest` | 手动检查且无更新 | 确定 |
| `error` | 手动检查失败，或下载/安装失败 | 确定 |

不在工具栏加按钮。入口只有系统菜单。

## 8. 发版与密钥

### 8.1 密钥

实现时用 `npx tauri signer generate` 生成一对密钥：

- **公钥**：写入 `tauri.conf.json` `plugins.updater.pubkey` 并提交
- **私钥**：不进仓库。本地保存在仓库外路径（例如用户主目录下的 tauri 密钥文件）
- GitHub Actions Secrets：
  - `TAURI_SIGNING_PRIVATE_KEY`：私钥全文
  - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`：生成时的密码；若无密码则设为空字符串

本地 `npm run desktop:build` 在 `createUpdaterArtifacts: true` 时同样需要这两项环境变量，否则打包失败。`npm run desktop:dev` 不需要。

### 8.2 `latest.json`

构建本身只保证产出 NSIS `*.exe` 与并列的 `*.sig`。`latest.json` **不**依赖 `tauri-action` 生成，由仓库脚本写出，避免改现有「先构建、再统一打 GitHub Release」的 job 结构。

`scripts/write-updater-manifest.mjs` 输入：版本号、exe 路径、仓库 `owner/name`。输出一份 JSON：

```json
{
  "version": "1.0.10",
  "notes": "",
  "pub_date": "2026-09-07T01:00:00Z",
  "platforms": {
    "windows-x86_64": {
      "signature": "<.sig 文件全文>",
      "url": "https://github.com/Endy-fei/wisdom-editor/releases/download/v1.0.10/Wisdom%20Editor_1.0.10_x64-setup.exe"
    }
  }
}
```

规则：

- `version` 无前导 `v`
- `signature` 是 `.sig` 文件内容，不是路径
- `url` 必须是 HTTPS GitHub 下载地址；文件名按 URI 编码
- `notes` 固定为空字符串；弹层只展示版本号，不展示更新说明
- `pub_date` 为构建时刻的 RFC 3339 UTC

### 8.3 CI

`.github/workflows/release.yml` 的 `desktop` job：

1. 现有步骤不变
2. `npm run desktop:build` 增加 env：`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
3. 构建后运行 manifest 脚本，把 `latest.json` 写到与安装包相同的上传目录
4. artifact `desktop-windows` 包含 `*.exe`、`*.sig`、`latest.json`（找不到则失败）

`github-release` job 已用 `dist-release/*` 上传，无需改匹配规则，只要 artifact 里带上新文件。

密钥 Secret 缺失时桌面构建必须失败（updater 产物无法签名），不要 `continue-on-error`。

README「GitHub Actions 自动发版」表格增加上述两个 Secret；说明第一版带更新器的包需要用户手动安装一次。

## 9. 错误处理

| 场景 | 行为 |
| --- | --- |
| 启动检查：无网 / GitHub 失败 / 无 `latest.json` | 静默 |
| 启动检查：已是最新 | 静默 |
| 手动检查：失败 | 弹层错误文案 |
| 手动检查：已最新 | 弹层「已是最新」 |
| 签名校验失败（插件抛错） | 与下载失败相同，不安装 |
| 用户未保存 | 安装前确认；保存失败则中止 |
| `relaunch` 失败 | 忽略（安装器可能已结束本进程） |

## 10. 测试

自动化（Vitest，放在现有 `src/test/`）：

- `write-updater-manifest`：给定假 `.exe` 名与 `.sig` 文本，断言 JSON 的 `version`、`platforms.windows-x86_64.url`（含 `%20`）、`signature`、合法 `pub_date`
- 缺 `.sig` 或 exe 不存在时进程非 0 退出

不在 CI 跑真实下载/安装（需要签名密钥、安装器、外网 GitHub）。

手工验证（实现完成后在 README 桌面节补一句入口即可）：

1. 生产包启动：无新版本时不弹窗
2. 菜单「检查更新」：已最新有提示
3. 准备更高版本 Release（或临时指向测试 `latest.json`）：弹层显示版本，点「以后再说」关闭，点「立即更新」下载并拉起安装器
4. 未保存文件时点更新：出现保存确认
5. 断网手动检查：失败提示，应用仍可编辑

## 11. 实现顺序

1. 生成密钥，写入公钥；加依赖与 capability；CI 与 manifest 脚本（含测试）
2. Rust 注册插件与帮助菜单
3. 前端检查逻辑与弹层；启动自动检查
4. README 发版说明
