# 05. Desktop Bridge 实现记录

日期：2026-05-24

## 2026-05-25 增量：Team 一级入口补齐

Desktop 已新增独立 `Team` 一级页面，并补齐与 Hermes CLI `team` 一级命令等价的用户操作能力。Desktop 仍不直连 Team Cloud Go，所有动作都通过 Hermes Agent Bridge 完成。

## 2026-05-25 修复：本地 Bridge 不可用时同步 CLI 状态

问题现象：

- Team 页面调用 `team-status` 时如果本地 Hermes Agent API Bridge 未运行，会直接报 `connect ECONNREFUSED 127.0.0.1:8642`。
- 运行中的 Desktop 如果使用旧 `out/preload/index.js`，renderer 会找不到新增 API，表现为 `window.hermesAPI.connectTeamCloud is not a function`。
- 同一台机器上 CLI 直接执行 `hermes team status` 正常，说明团队配置本身已经写入 profile，只是 Desktop 没有共享到 CLI 的本地状态源。

修复范围：

- `src/main/team-bridge.ts`：
  - 保留 Hermes Agent API Bridge 为主路径。
  - 当且仅当 Desktop connection mode 为 local，且 Bridge 抛出网络不可达、连接拒绝、超时，或旧 Bridge 对新增团队端点返回 `404 Not Found` 时，自动回退到本机 Hermes CLI 内部 Python 函数。
  - 回退覆盖 Team、Soul、Cloud Backup 三类已接入 Bridge 的端点，确保本地 Desktop 与 CLI 读取同一 profile 状态。
  - 回退调用通过 `HERMES_DESKTOP_TEAM_PAYLOAD` 传递 JSON 载荷，避免 Team Cloud URL、密码或 token 出现在子进程命令行参数中。
  - 回退运行时不再固定使用 `~/.hermes/hermes-agent`，而是优先选择实际包含 `hermes_cli/team_cloud.py` 的 Hermes Agent 仓库。当前本机 CLI 的 `~/.local/bin/hermes` 可解析到开发仓库，因此 Desktop 会与 CLI 使用同一套新增 Team 模块。
- `tests/team-bridge-api.test.ts`：
  - 新增本地 Bridge `ECONNREFUSED` 时 `getTeamStatus()` 回退 CLI 状态的测试。
  - 新增本地旧 Bridge 对 `GET /api/team/status` 返回 `404 Not Found` 时回退 CLI 状态的测试。
  - 新增 `connectTeamCloud()` 回退 CLI 函数且 URL 不进入进程参数的测试。
  - 新增运行时仓库解析测试，防止旧安装副本缺少 `hermes_cli/team_cloud.py` 时再次回退失败。
- 需要重新执行 `npm run build`，使 `out/preload/index.js` 同步包含 `connectTeamCloud` 等新增 preload API。

## 2026-05-25 修复：Team 登录状态、Persona 三段展示和流式中止

问题现象：

- 只配置 Team Cloud URL 但未完成成员登录时，Desktop 可能仍把状态表现得像“团队已配置完成”，用户无法区分连接和帐号登录。
- CLI 已经登录 Team Cloud，但本地 API Bridge 返回旧的 local 状态时，Desktop 仍显示未登录。
- Team mode 下 Chat `/persona` 仍只读取本地 `SOUL.md`，没有展示团队父人格、本地人格和合并后人格。
- Desktop Chat 主动取消或旧请求被新请求替换时，response stream 的 `aborted` 被当成用户可见错误上报。

修复范围：

- `src/shared/team-bridge.ts` 扩展 `TeamStatus`，支持 `connection_configured`、`token_configured`、`account_authenticated`、`login_required` 和 `saved_context`。
- `src/main/team-bridge.ts` 在 local 模式下，如果 Agent API Bridge 返回未认证 local 状态，会再读取本机 CLI fallback；当 CLI fallback 拥有更完整的 team session/context 时，Desktop 使用 CLI 状态，避免旧 runtime 状态覆盖当前 CLI 登录状态。
- `src/renderer/src/screens/Team/Team.tsx` 将 Team mode 判定收敛为“URL + 有效成员 session + context”整体校验；URL 已配置但未登录时显示 `Team login required`，并禁用需要有效 team session 的 context 使用动作。
- `src/renderer/src/screens/Layout/Layout.tsx` 的常驻状态条同步使用 `account_authenticated` 判定，避免只凭 URL 显示团队可用。
- `src/renderer/src/screens/Chat/hooks/useLocalCommands.ts` 的 `/persona` 优先调用 `getSoulState()`；team mode 下输出 Team Parent Persona、Local Persona、Effective Persona 三段。
- `src/main/hermes.ts` 对调用方主动 abort 的 API stream 做静默完成处理，不再把 `Stream error: aborted` 发送到 Chat。

新增验证：

- `tests/team-bridge-api.test.ts` 覆盖“API Bridge 返回 stale local 状态时使用 CLI fallback team 状态”。
- `src/renderer/src/screens/Team/Team.test.tsx` 覆盖“只配置 URL 未登录时显示 Team login required”。
- `src/renderer/src/screens/Chat/hooks/useLocalCommands.test.tsx` 覆盖 `/persona` team mode 三段展示。
- `tests/hermes-api-abort.test.ts` 覆盖主动 abort 后不展示 `Stream error: aborted`。

新增/扩展范围：

- `src/main/team-bridge.ts`：
  - `connectTeamCloud(url, profile)` -> `POST /api/team/connect`
  - `loginTeamCloud(input, profile)` -> `POST /api/team/login`
  - `useTeamContext(input, profile)` -> `POST /api/team/use`
  - `disableTeamCloud(profile)` -> `POST /api/team/off`
  - `logoutTeamCloud(profile)` -> `POST /api/team/logout`
  - `setTeamToken(token, profile)` -> `POST /api/team/token`
  - `getTeamBreaker(profile)` -> `GET /api/team/breaker`
  - `setTeamBreaker(action, profile)` -> `POST /api/team/breaker`
- `src/main/index.ts`：
  - 新增 `team-connect`、`team-login`、`team-use`、`team-off`、`team-logout`、`team-token-set`、`team-breaker-status`、`team-breaker-set` IPC handler。
- `src/preload/index.ts` / `src/preload/index.d.ts`：
  - 向 renderer 暴露 `connectTeamCloud`、`loginTeamCloud`、`useTeamContext`、`disableTeamCloud`、`logoutTeamCloud`、`setTeamToken`、`getTeamBreaker`、`setTeamBreaker`。
- `src/shared/team-bridge.ts`：
  - 新增 Team login/context/breaker/action result 类型。
- `src/renderer/src/screens/Team/Team.tsx`：
  - 独立 Team 页面覆盖连接、登录态身份展示、状态刷新、上下文选择、本地模式、登出、breaker status/open/close/auto 和打开 Dashboard。
  - `Local Mode` 与 `Logout` 已迁移到顶部 Team mode 状态区；登录成功后 `Member Login` 不再展示密码表单，而是展示已登录成员、角色和上下文摘要。
  - Renderer 默认不再展示 `Advanced Token` 配置块。底层 `setTeamToken` Bridge 仍保留为低层能力，但不作为普通 Desktop 用户入口。
- `src/renderer/src/screens/Layout/Layout.tsx`：
  - 新增 `Team` 导航。
  - 侧边栏 footer 常驻显示 Local / Team / Paused / Unavailable。
  - Team active、Team API paused、Team unavailable 时在内容区顶部显示醒目状态条。

本轮实现的 Desktop Team 入口与 CLI 命令对应关系：

| Hermes CLI | Desktop |
| --- | --- |
| `hermes team connect <url>` | Team 页面 Connection -> Connect |
| `hermes team login --org --user --password --team --project` | Team 页面 Member Login -> Login |
| `hermes team status` | Team 页面 Refresh / 全局轮询状态 |
| `hermes team use --org --team --project --member` | Team 页面 Context Selection -> Use Context |
| `hermes team off` | Team 页面顶部 Team mode 状态区 -> Local Mode |
| `hermes team logout` | Team 页面顶部 Team mode 状态区 -> Logout |
| `hermes team token set <token>` | Desktop 默认不展示；保留底层 Bridge，不作为普通 UI 入口 |
| `hermes team breaker status` | Team 页面 API Breaker -> Refresh Breaker |
| `hermes team breaker open` | Team 页面 API Breaker -> Pause API |
| `hermes team breaker close` | Team 页面 API Breaker -> Resume API |
| `hermes team breaker auto` | Team 页面 API Breaker -> Auto Recover |

## 已落地范围

Desktop 侧已通过 Hermes Agent Bridge 消费团队模式相关能力，写入范围仅在 `hermes-desktop`：

- `src/main/team-bridge.ts`：新增 main process Bridge client，复用现有 Hermes Agent API URL 与 auth 逻辑，调用：
  - `GET /api/team/status`
  - `POST /api/team/connect`
  - `POST /api/team/login`
  - `POST /api/team/use`
  - `POST /api/team/off`
  - `POST /api/team/logout`
  - `POST /api/team/token`
  - `GET /api/team/breaker`
  - `POST /api/team/breaker`
  - `GET /api/soul/status`
  - `PUT /api/soul/local`
  - `POST /api/soul/recompute`
  - `GET /api/cloud-backup/status?resource=memory|soul`
  - `POST /api/cloud-backup/run`
  - `POST /api/cloud-backup/schedule`
- `src/preload/index.ts` / `src/preload/index.d.ts`：向 renderer 暴露完整 Team Bridge、soul state、write local soul、recompute soul、cloud backup status/run/schedule。
- `src/shared/team-bridge.ts`：集中声明 Desktop renderer 可见的 Bridge 数据类型。
- `src/renderer/src/screens/Team/Team.tsx`：新增 Team 一级页面，覆盖 CLI `team` 命令等价操作。
- `src/renderer/src/screens/Soul/Soul.tsx`：team mode 下显示三块人格：
  - 团队父人格：readonly。
  - 本地人格：editable。
  - 合并后人格：readonly。
- `src/renderer/src/screens/CloudBackup/CloudBackup.tsx`：新增独立 Cloud Backup 页面，按 `memory` / `soul` 两类显示状态、历史、手动备份和计划设置入口。
- `src/renderer/src/screens/Layout/Layout.tsx`：新增 `Team` 和 `Cloud Backup` 导航；`Soul` 不再在 remote HTTP 模式下被 Desktop 本地文件限制挡住，改由 Bridge 决定可用性。
- `src/renderer/src/assets/main.css`：新增 Team 页面和全局 Team 状态标识样式。

## 安全边界

Desktop 不直接调用 Team Cloud Go，也不保存或传递 Team Cloud session token 给 renderer。

Renderer 可见数据限于：

- team status 中的 mode、context、role、breaker、remote status 等非密钥状态。
- 团队父人格、本地人格、合并后人格内容。
- cloud backup 的 resource、schedule、object key、size、last modified 等非密钥状态。

Renderer 不可见：

- Team Cloud session token。
- MinIO/S3 secret key。
- Team Cloud Dashboard session token。

Bridge 调用只使用 Desktop 现有 Hermes Agent API 连接配置：

- `getApiUrl()` 决定 local / remote HTTP / SSH tunnel 的 Agent API URL。
- `getRemoteAuthHeader()` 注入远端或 SSH tunnel 已有 auth。
- SSH 模式仍由现有 tunnel 逻辑建立到远端 Hermes Agent API，不绕过 Agent Bridge。

## 行为说明

Soul 页面加载优先调用 `GET /api/soul/status`。

- `mode === "team"`：显示团队父人格、本地人格、合并后人格。编辑本地人格后调用 `PUT /api/soul/local`，随后刷新 `GET /api/soul/status` 以展示合并后结果。
- 非 team mode：保持单一本地人格编辑体验。若本机 Bridge 暂不可用，本地/SSH 模式可回退到既有 `SOUL.md` 读写；remote HTTP 模式不读写 Desktop 本机文件。

Cloud Backup 页面按资源调用 Bridge：

- `memory`：个人记忆备份。
- `soul`：本地 `SOUL.md` 备份。

团队记忆备份、团队父人格管理、成员/权限/审计仍属于 Team Cloud Go Dashboard，不在 Desktop 内实现。

## 测试覆盖

已补充/更新：

- `tests/team-bridge-api.test.ts`：验证 Bridge client 调用 URL、auth、body、resource/cadence 校验。
- `tests/ipc-handlers.test.ts`：验证新增 IPC handler 与 preload invoke 成对出现。
- `tests/preload-api-surface.test.ts`：验证 renderer API surface 和类型声明成对出现。
- `src/renderer/src/screens/Team/Team.test.tsx`：验证 Team 页面显示团队状态、Dashboard 入口、connect/login/use/breaker 通过 Bridge API 调用；验证父组件 inline `onStatusChange` 不再造成状态刷新循环；验证已登录时展示身份摘要、隐藏登录表单和 Advanced Token。
- `src/renderer/src/screens/Soul/Soul.test.tsx`：验证 team mode 三块人格、保存本地人格后刷新合并结果、非 team mode 单一本地人格。
- `src/renderer/src/screens/CloudBackup/CloudBackup.test.tsx`：验证 memory/soul 两类状态、手动备份和计划设置入口。
- `src/renderer/src/screens/Chat/hooks/useLocalCommands.test.tsx`：验证 `/persona` 在 team mode 下展示团队父人格、本地人格和合并后人格。
- `tests/hermes-api-abort.test.ts`：验证主动取消 API stream 不再生成用户可见 `Stream error: aborted`。

本轮验证：

```bash
npm test -- tests/team-bridge-api.test.ts tests/ipc-handlers.test.ts tests/preload-api-surface.test.ts src/renderer/src/screens/Team/Team.test.tsx
npm run typecheck
```

结果：Team Bridge 目标测试 `233 passed`，TypeScript typecheck 通过。
