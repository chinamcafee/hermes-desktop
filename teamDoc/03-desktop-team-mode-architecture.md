# 03. Desktop Team Mode 目标架构

日期：2026-05-24

## 2026-05-25 实现校准

Desktop 已按本架构原则落地 Team 一级入口。当前实现选择的主路径不是 Desktop 直接执行 `hermes team ... --json`，而是调用 Hermes Agent Dashboard/API Bridge 暴露的 profile-aware HTTP 端点；这仍符合本文的核心边界：

```text
Hermes Desktop -> Hermes Agent Runtime Bridge -> Team Cloud Go
```

已落地端点：

- `GET /api/team/status`
- `POST /api/team/connect`
- `POST /api/team/login`
- `POST /api/team/use`
- `POST /api/team/off`
- `POST /api/team/logout`
- `POST /api/team/token`
- `GET /api/team/breaker`
- `POST /api/team/breaker`

Desktop Renderer 只通过 preload 暴露的受控方法调用这些能力，不直接调用 Team Cloud Go，也不持久化团队 token。

## 2026-05-25 本地 Bridge 回退校准

Desktop 与 CLI 的团队状态必须共享同一份 Hermes profile 配置。为避免本地 `127.0.0.1:8642` Hermes Agent API Bridge 未启动时出现“CLI 正常但 Desktop 不同步”的割裂，当前架构补充一条本地专用回退链路：

```text
Hermes Desktop -> Hermes Agent Runtime Bridge
               -> 若仅本地 Bridge 网络不可达，则调用本机 Hermes CLI 内部 Python 函数
               -> 同一 Hermes profile 的 team_cloud / soul / cloud_backup 配置
               -> Team Cloud Go
```

约束：

- 仅在 Desktop 连接模式为 local 且 Bridge 出现 `ECONNREFUSED`、网络不可达、超时，或本地旧 Bridge 对新增团队端点返回 `404 Not Found` 时启用回退。
- remote HTTP 和 SSH tunnel 模式不启用本地回退，避免误读本机 profile 造成远端状态错位。
- 回退调用通过 main process 执行，renderer 仍只看到 preload 暴露的受控 API。
- Team Cloud URL、密码、token 等参数通过子进程环境载荷传递，不放入命令行参数。
- 回退运行时必须解析到包含 `hermes_cli/team_cloud.py` 的 Hermes Agent 仓库。解析顺序为 `HERMES_AGENT_REPO`、`HERMES_REPO`、PATH 中 `hermes` symlink 对应仓库、Desktop 相邻工作区 `../hermes-agent`、最后才是 `~/.hermes/hermes-agent`。
- `out/preload/index.js` 必须随源码重新构建；否则运行旧构建产物时会出现 `window.hermesAPI.connectTeamCloud is not a function` 这类 preload API 面不一致问题。

## 1. 设计原则

1. 桌面端不复制 Team Cloud Admin Dashboard。成员、团队记忆治理、团队记忆备份、审计和权限说明仍归 `team_cloud/dashboard`。
2. 桌面端不是 Team Cloud Go 业务客户端。桌面端只调用 Hermes Agent Runtime Bridge，由 Hermes Agent 负责连接 Team Cloud、登录团队帐号、保存 session token、解析团队上下文、控制熔断和触发聊天运行时进入团队模式。
3. 个人记忆和本地人格仍在本地 Hermes profile，桌面端可以提供 `/cloud-backup memory|soul ...` 的 GUI。
4. Team Cloud URL 与 Hermes API Server URL 分开展示。前者默认 `8780`，但由 Hermes Agent profile/Bridge 管理；后者默认 `8642`，表示 Desktop 的 Hermes runtime 连接。
5. Renderer 不接触 Team Cloud session token 明文。敏感操作只通过 main process IPC 调用 Hermes Agent Bridge。

## 2. 推荐模块拆分

```text
src/main/team-bridge.ts
  # 通过 Hermes Agent Bridge 封装 hermes team connect/login/status/use/off/logout/token/breaker
  # 封装 hermes soul status/show team|local|effective
  # 复用 Desktop 现有 Agent API URL/auth/SSH tunnel
  # 不直接调用 Team Cloud Go 业务 API

src/main/cloud-backup.ts
  # 封装 hermes cloud-backup status/config/memory/soul schedule/backup/history/restore

src/main/hermes.ts
  # Chat 请求交给 Hermes Agent 解析当前 profile/team context
  # 团队模式下处理 API Server fast path 与 CLI fallback 一致性

src/main/index.ts
  # 新增 IPC handlers：team-status/team-connect/team-login/team-use/team-off/team-logout/team-token-set/team-breaker-*

src/preload/index.ts
src/preload/index.d.ts
  # 安全暴露 Team Bridge、Soul Bridge 和 Cloud Backup API

src/renderer/src/screens/Team/Team.tsx
  # 新增 Team 页面：连接、登录、状态、上下文、熔断、Dashboard 链接

src/renderer/src/screens/CloudBackup/
  # 本地 memory/soul 云备份配置、周期、手动备份、历史、恢复

src/renderer/src/screens/Soul/Soul.tsx
  # local mode 只显示本地人格
  # team mode 显示团队父人格、本地人格、合并后人格结果

src/renderer/src/screens/Chat/*
  # ChatHeader 和状态栏展示 Team badge
  # Slash commands 增加 /team、/soul 和 /cloud-backup
```

## 3. Desktop Team 页面

新增一级导航 `Team`，不要放在 Settings 的普通连接表单里。页面结构建议：

- 状态摘要：Local / Team / Paused / Unavailable。
- Team Cloud 服务地址：通过 Hermes Agent Bridge 连接、测试、打开 Dashboard。
- 顶部状态区：集中展示 Team/Local mode、profile、remote status、breaker、当前登录身份、org/team/project/member/role，并提供 Refresh、Open Dashboard、Local Mode、Logout。
- 成员登录：未登录时展示 org、user、password、team、project；已登录时改为成员身份摘要，不继续展示密码表单。
- 当前上下文：独立 Context Selection 区域，只负责编辑 org/team/project/member 与 `Use Context`，不承载 Logout 或 Local Mode。
- API 熔断：auto / pause / resume，显示 mode/state/remote；按钮只在 breaker 操作期间禁用，不被普通状态轮询反复置灰。
- 使用提示：团队记忆和团队父人格管理请打开 Team Cloud Dashboard；本地记忆和本地人格备份请进入 Cloud Backup。

普通成员不应在桌面端看到团队成员管理、权限管理、团队备份恢复等后台功能。管理员可以点击 Dashboard 链接进入服务端管理台。

Team 页面展示的是 Hermes Agent Team Bridge 的当前状态，而不是 Team Cloud Go 的管理表单。Dashboard URL 可以打开，但成员、记忆治理、团队备份和审计操作不在 Desktop 内实现。

普通 Desktop UI 不展示手动 token 配置入口。若未来需要排障级 token 注入，应作为开发者/诊断能力单独暴露，不能和成员登录主流程并列。

## 4. IPC 契约建议

当前实现的 preload 方法名：

```ts
getTeamStatus(profile?: string): Promise<TeamStatus>
connectTeamCloud(url: string, profile?: string): Promise<TeamCommandResult>
loginTeamCloud(input: TeamLoginInput, profile?: string): Promise<TeamCommandResult>
useTeamContext(input: TeamContextInput, profile?: string): Promise<TeamCommandResult>
disableTeamCloud(profile?: string): Promise<TeamCommandResult>
logoutTeamCloud(profile?: string): Promise<TeamCommandResult>
setTeamToken(token: string, profile?: string): Promise<TeamCommandResult>
getTeamBreaker(profile?: string): Promise<TeamBreakerStatus>
setTeamBreaker(action: "open" | "close" | "auto", profile?: string): Promise<TeamBreakerStatus>
```

对应 IPC channel：

```text
team-status
team-connect
team-login
team-use
team-off
team-logout
team-token-set
team-breaker-status
team-breaker-set
```

下面的契约草案仍作为长期类型收敛参考。

Renderer 侧只需要以下能力：

```ts
interface TeamCloudStatus {
  mode: "local" | "team" | "paused" | "unavailable";
  url: string;
  remoteStatus: "ready" | "not_initialized" | "not_configured" | "error";
  hasToken: boolean;
  context: {
    orgId: string;
    teamId: string;
    projectId: string;
    memberId: string;
    role?: "super_admin" | "admin" | "user";
  } | null;
  breaker: {
    mode: "auto" | "manual_open" | "manual_closed";
    state: "closed" | "open" | "half_open";
    failureCount: number;
    failureThreshold: number;
    openedUntil: string;
    lastError: string;
  };
}
```

IPC 方法：

```ts
teamBridgeStatus(profile?: string): Promise<TeamCloudStatus>
teamBridgeConnect(url: string, profile?: string): Promise<ActionResult>
teamBridgeLogin(input, profile?: string): Promise<ActionResult>
teamBridgeUse(input, profile?: string): Promise<ActionResult>
teamBridgeOff(profile?: string): Promise<ActionResult>
teamBridgeLogout(profile?: string): Promise<ActionResult>
teamBridgeBreaker(action: "status" | "open" | "close" | "auto", profile?: string): Promise<TeamCloudStatus>
```

当前版本由 Hermes Agent Bridge endpoint 直接复用 CLI 内部函数，Desktop 不解析人类可读 CLI 输出，也不直接调用 Team Cloud Go `/v1/auth/login` 或 `/v1/auth/session`。

## 5. Cloud Backup UI

新增独立 `Cloud Backup` 页面：

- MinIO/S3-compatible endpoint、bucket、region、prefix。
- access key 和 secret key 输入，保存到 profile `.env`。
- `memory` 和 `soul` 两个资源区块。
- 每个资源独立 schedule：off / hourly / daily / weekly / monthly。
- 每个资源独立手动备份、历史对象列表和恢复入口。

对应 IPC：

```ts
cloudBackupStatus(profile?: string): Promise<CloudBackupStatus>
cloudBackupConfigure(input, profile?: string): Promise<ActionResult>
cloudBackupSchedule(resource: "memory" | "soul", cadence, profile?: string): Promise<ActionResult>
cloudBackupRun(resource: "memory" | "soul", profile?: string): Promise<BackupRunResult>
cloudBackupHistory(resource: "memory" | "soul", profile?: string): Promise<BackupObject[]>
cloudBackupRestore(resource: "memory" | "soul", objectKey: string, profile?: string): Promise<ActionResult>
```

该功能仅处理本地个人资源：个人记忆和本地 `SOUL.md`。团队记忆备份和团队父人格备份仍在 `team_cloud/dashboard` 中处理。

## 6. Chat 团队运行时

目标数据流：

```text
Team 页面登录成功
  -> Hermes Agent Bridge 写入当前 Hermes profile 的 team_cloud config + HERMES_TEAM_CLOUD_SESSION_TOKEN
  -> Chat 启动或请求时读取 TeamCloudStatus
  -> API Server fast path 由 Hermes Agent 本地解析 profile team_cloud，或由 Hermes API Server bridge 验证成员 session
  -> Hermes Agent 同步团队父人格，并在本地 SOUL.md 保存后调用当前模型供应商合成 effective soul
  -> AIAgent(team_context=...)
  -> TeamMemoryProvider 自动挂载
  -> team_memory_search/team_memory_add/team_memory_propose 可用
```

短期兼容策略：

- 在 `hermes-agent` API Server 未支持用户级 Team session 前，团队模式下桌面端可以选择强制 CLI fallback，确保行为与 CLI 一致。
- 该策略会牺牲 SSE streaming、附件支持和部分远程能力，只能作为过渡方案。

长期策略：

- API Server 支持普通成员 Team session token。
- 桌面端 HTTP fast path 只调用 Hermes API Server bridge contract。
- API Server 验证 token 或解析 profile 后派生 `team_context`，不要求桌面端持有服务级 token，也不要求 Desktop 自行拼接 org/team/member headers。

## 7. UI 信息架构

推荐导航顺序：

```text
Chat
Sessions
Local Profiles
Team
Office
Kanban
Models
Providers
Skills
Soul
Cloud Backup
Personal Memory
Schedules
Gateway
Settings
```

其中：

- `Agents` 建议改名 `Local Profiles`，避免和团队成员混淆。
- `Memory` 建议显示为 `Personal Memory`。
- `Soul` 在 team mode 下显示团队父人格、本地人格、合并后人格结果；local mode 只显示本地人格。
- `Team` 只做连接、登录、状态和 Dashboard 跳转。

## 8. 状态展示

全局常驻状态：

- Sidebar footer：显示 Local mode / Team mode active / Team API paused / Team unavailable。
- 内容区顶部：Team active、Team API paused、Team unavailable 时显示可点击状态条，进入 Team 页面。
- ChatHeader：后续可继续补 Team badge，悬浮提示 org/team/project/member。
- 熔断时显示 `Team API paused`，并提供恢复按钮。
- Team Cloud 不可用时显示非阻塞警告，不阻断本地聊天。

## 9. 远程和 SSH 模式规则

| 模式 | Team 配置落点 | 推荐行为 |
| --- | --- | --- |
| local | 本机当前 Hermes profile | `team-bridge.ts` 调用本机 `hermes team/soul/cloud-backup ... --json`，完整支持 Team、Soul、Cloud Backup 和 Chat team runtime。 |
| ssh | 远端 Hermes profile | 通过 `ssh-remote.ts` 执行远端 `hermes team/soul/cloud-backup ... --json`；UI 标注“远端配置”。 |
| remote HTTP | 远端 Hermes API Server | 依赖远端 API Server 支持 team bridge capability；本地不写远端 profile 文件，也不直连 Team Cloud Go。 |

在 remote HTTP 模式支持完成前，Team 页面应显示“远程 Team 模式需要升级远端 Hermes Agent/API Server”。
