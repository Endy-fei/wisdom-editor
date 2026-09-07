# 桌面端自动更新 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 Windows Tauri 桌面应用接入官方 updater：启动自动检测、菜单手动检查、确认后下载安装；CI 产出签名安装包与 `latest.json`。

**Architecture:** `tauri-plugin-updater` 拉取 GitHub Release 上的 `latest.json` 并验签下载 NSIS；前端弹层负责提示与进度；`scripts/write-updater-manifest.mjs` 在 CI 根据 `.exe` + `.sig` 写出清单。

**Tech Stack:** Tauri 2、`tauri-plugin-updater`、`tauri-plugin-process`、React、Vitest、GitHub Actions

**Spec:** `docs/superpowers/specs/2026-09-07-desktop-auto-update-design.md`

---

## 文件结构（锁定职责）

| 路径 | 职责 |
| --- | --- |
| `scripts/write-updater-manifest.mjs` | 由 exe+sig 生成 `latest.json` |
| `src/test/writeUpdaterManifest.test.ts` | 清单脚本单测 |
| `src/test/updateProgress.test.ts` | 下载进度百分比纯函数 |
| `desktop/src/update/progress.ts` | `downloadProgress` 纯函数 |
| `desktop/src/update/checkUpdate.ts` | `check()` / 下载安装 / 自动 vs 手动错误策略 |
| `desktop/src/update/UpdateDialog.tsx` | 弹层状态机 UI |
| `desktop/src/App.tsx` | 启动检查、菜单监听、挂载弹层 |
| `desktop/src/styles.css` | 弹层样式 |
| `desktop/src-tauri/tauri.conf.json` | pubkey、endpoints、createUpdaterArtifacts、passive |
| `desktop/src-tauri/capabilities/default.json` | updater + process 权限 |
| `desktop/src-tauri/src/lib.rs` | 注册插件、「帮助 → 检查更新」 |
| `desktop/package.json` / `Cargo.toml` | JS/Rust 插件依赖 |
| `.github/workflows/release.yml` | 签名 env、跑脚本、上传 sig+json |
| `README.md` | Secrets 与首次手动安装说明 |

仓库：`Endy-fei/wisdom-editor`。端点：`https://github.com/Endy-fei/wisdom-editor/releases/latest/download/latest.json`。

---

### Task 1: `latest.json` 生成脚本（TDD）

**Files:**
- Create: `scripts/write-updater-manifest.mjs`
- Test: `src/test/writeUpdaterManifest.test.ts`

- [ ] **Step 1: 写失败测试**

`src/test/writeUpdaterManifest.test.ts`：用临时目录写假 `.exe` 与 `.sig`，调用 `buildManifest` / `writeManifestFile`，断言 version 无 `v`、url 含 `%20`、signature 为文件全文、`notes === ""`、`pub_date` 为 RFC 3339。缺 `.sig` 时 `writeManifestFile` 抛错。

- [ ] **Step 2: 跑测试确认失败**（模块不存在）

Run: `npx vitest run src/test/writeUpdaterManifest.test.ts`

- [ ] **Step 3: 实现脚本**

导出：

```js
export function normalizeVersion(raw) { /* 去掉前导 v */ }
export function buildManifest({ version, exeFileName, signature, repo, pubDate }) {
  const ver = normalizeVersion(version);
  return {
    version: ver,
    notes: "",
    pub_date: pubDate,
    platforms: {
      "windows-x86_64": {
        signature,
        url: `https://github.com/${repo}/releases/download/v${ver}/${encodeURIComponent(exeFileName)}`,
      },
    },
  };
}
export function writeManifestFile({ exePath, repo, version, outPath, now }) { /* 读 exePath+".sig"，写出 JSON+"\n" */ }
```

CLI：`node scripts/write-updater-manifest.mjs --exe <path> --version 1.0.10 --repo Endy-fei/wisdom-editor --out <dir>`

- [ ] **Step 4: 测试通过**
- [ ] **Step 5: Commit** `test: add updater manifest writer`

---

### Task 2: 下载进度纯函数（TDD）

**Files:**
- Create: `desktop/src/update/progress.ts`
- Test: `src/test/updateProgress.test.ts`

- [ ] **Step 1: 测试** `downloadProgress(undefined, 10) === 0`；`downloadProgress(200, 50) === 25`；`downloadProgress(100, 100) === 100`；超过 100 截断。
- [ ] **Step 2: 确认失败**
- [ ] **Step 3: 实现** `export function downloadProgress(contentLength: number | undefined, downloaded: number): number`
- [ ] **Step 4: 通过并 commit** `feat: add update download progress helper`

Vitest 需能解析 `desktop/src` 的 TS（已有 typescript；从 `src/test` 相对导入 `../../desktop/src/update/progress.ts`）。

---

### Task 3: 签名密钥、依赖、Tauri 配置

**Files:**
- Modify: `desktop/package.json`、`desktop/src-tauri/Cargo.toml`、`tauri.conf.json`、`capabilities/default.json`

- [ ] **Step 1:** `npm install -w wisdom-desktop @tauri-apps/plugin-updater @tauri-apps/plugin-process`
- [ ] **Step 2:** Cargo 增加 `tauri-plugin-updater = "2"`、`tauri-plugin-process = "2"`
- [ ] **Step 3:** 非交互生成密钥到仓库外 `~/.tauri/wisdom-editor.key`（不要提交私钥）。公钥写入 `plugins.updater.pubkey`。
- [ ] **Step 4:** `createUpdaterArtifacts: true`；endpoints 指向 GitHub latest.json；`windows.installMode: "passive"`
- [ ] **Step 5:** capabilities 增加 `updater:default`、`process:default`
- [ ] **Step 6: Commit** `feat: configure Tauri updater plugin and signing pubkey`

配置改动无单测（TDD 例外：配置文件）。

---

### Task 4: CI 接入清单脚本

**Files:**
- Modify: `.github/workflows/release.yml`

- [ ] 在 `desktop` job 的 `Build Windows installer` 增加 env `TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
- [ ] 构建后：`node scripts/write-updater-manifest.mjs --exe <nsis exe> --version ${{ needs.prepare.outputs.version }} --repo Endy-fei/wisdom-editor --out <nsis dir>`
- [ ] artifact path 改为同时包含 `*.exe`、`*.sig`、`latest.json`（可用该目录通配；找不到则 `if-no-files-found: error` 已覆盖 json）
- [ ] Commit `ci: sign desktop updater artifacts and publish latest.json`

---

### Task 5: Rust 注册插件与帮助菜单

**Files:**
- Modify: `desktop/src-tauri/src/lib.rs`

- [ ] `.plugin(tauri_plugin_updater::Builder::new().build())`
- [ ] `.plugin(tauri_plugin_process::init())`
- [ ] 增加「帮助」子菜单，项 id `menu-check-update`，文案「检查更新」，emit 同名事件
- [ ] Commit `feat: register updater plugins and help menu`

---

### Task 6: 前端检查逻辑与弹层

**Files:**
- Create: `desktop/src/update/checkUpdate.ts`、`desktop/src/update/UpdateDialog.tsx`
- Modify: `desktop/src/App.tsx`、`desktop/src/styles.css`

`checkUpdate.ts`：

- `runCheck()` → `{ kind: "available", update, currentVersion, nextVersion } | { kind: "latest", currentVersion } | { kind: "error", message }`
- `installUpdate(update, onProgress)`：`downloadAndInstall` 累计 chunkLength，用 `downloadProgress`；完成后 `relaunch()`，失败忽略
- 当前版本：`getVersion()` from `@tauri-apps/api/app`

`UpdateDialog` 状态：`hidden | checking | available | confirmSave | downloading | latest | error`

- 启动：`PROD` 下 800ms 后 `runCheck()`；仅 `available` 打开弹层；错误静默
- 菜单 `menu-check-update`：进入 `checking`，按结果切状态
- `available`：立即更新 / 以后再说。立即更新且 `host.isDirty` → `confirmSave`（保存并更新 / 不保存并更新 / 取消）
- 保存走 `host.save()`，失败则 `error`
- `downloading` 显示百分比，无取消
- 样式复用 `--panel`、`--text`、`.btn`

- [ ] Commit `feat: add desktop in-app update dialog`

---

### Task 7: README

**Files:**
- Modify: `README.md`

Secrets 表增加 `TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。桌面节说明：第一版带更新器需手动安装；之后「帮助 → 检查更新」；本地 `desktop:build` 需要同样 env。

- [ ] Commit `docs: document desktop auto-update and signing secrets`

---

### Task 8: GitHub Actions Secrets（Playwright）

- 打开 `https://github.com/Endy-fei/wisdom-editor/settings/secrets/actions`
- 未登录则停下让用户登录
- 新增两个 Actions secrets（私钥全文、密码；无密码则空字符串）
- 不把私钥写入仓库或聊天记录全文

---

## Spec 覆盖自检

| 规格节 | 任务 |
| --- | --- |
| 启动自动检查 / 静默失败 | Task 6 |
| 帮助菜单手动检查 | Task 5+6 |
| 可选更新、未保存确认 | Task 6 |
| 官方插件 + GitHub latest.json | Task 3 |
| createUpdaterArtifacts + 签名 | Task 3+8 |
| write-updater-manifest + 单测 | Task 1 |
| CI 上传 exe/sig/json | Task 4 |
| progress 纯函数测试 | Task 2 |
| README | Task 7 |
| 开发模式不自动检查 | Task 6 |
| installMode passive | Task 3 |
