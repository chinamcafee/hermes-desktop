# 01. Hermes Desktop 当前状态排查

日期：2026-05-24

## 1. 工程概况

`hermes-desktop` 是 Electron + React 桌面应用，主要分为：

- `src/main/`：Electron main process，负责本地文件、Hermes CLI 子进程、Gateway、SSH、HTTP API Server 通信和 IPC handler。
- `src/preload/`：安全暴露 `window.hermesAPI`。
- `src/renderer/`：React UI，包含 Chat、Sessions、Agents、Memory、Settings、Schedules、Gateway 等页面。
- `tests/`：Vitest 单元测试，覆盖 IPC、HTTP API、profile、remote/SSH、memory、security 等。

桌面端目前定位是“本地 Hermes Agent 的安装、配置和日常操作 GUI”，而不是 Team Cloud 管理台。这个定位与 `team_cloud/dashboard` 的职责划分一致，应继续保持。

因此团队模式接入的推荐边界是：Desktop 连接 Hermes Agent Runtime Bridge，由 Hermes Agent 再连接 Team Cloud Go。Desktop 不直接实现 Team Cloud Go 业务 API 客户端。

## 2. 现有连接模型

当前桌面端只有一种“连接”概念，位于 `src/main/config.ts` 和 Settings 页面：

```ts
interface ConnectionConfig {
  mode: "local" | "remote" | "ssh";
  remoteUrl: string;
  apiKey: string;
  ssh: SshConnectionConfig;
}
```

该连接模型描述的是 Hermes API Server：

- local：启动或连接 `http://127.0.0.1:8642`。
- remote：连接远程 Hermes API Server，要求 `/health` 和 `/v1/chat/completions`。
- ssh：通过 SSH 隧道访问远端 Hermes API Server。

Team Cloud Go 服务不是这个 API Server。Team Cloud 默认暴露 `8780`，提供 `/v1/auth/login`、`/v1/memory`、`/dashboard/` 等接口。现有 `ConnectionConfig` 不能直接复用为 Team Cloud 配置，否则会把两个服务职责混淆。

同时，Desktop 不应绕过 Hermes Agent 直接调用这些 Team Cloud Go 业务接口。Team Cloud URL 应由 Hermes Agent profile/Bridge 管理；Desktop 只展示 Bridge 返回的连接状态和 Dashboard 跳转入口。

## 3. 聊天运行时

桌面端聊天优先走 `src/main/hermes.ts` 的 HTTP fast path：

```text
Renderer Chat
  -> IPC send-message
  -> src/main/hermes.ts sendMessage()
  -> sendMessageViaApi()
  -> POST <Hermes API Server>/v1/chat/completions
```

只有 API Server 不可用时，才 fallback 到 CLI：

```text
sendMessageViaCli()
  -> hermes chat -q ...
```

这对团队模式有关键影响：

- CLI 路径会在 `hermes-agent` 内部解析 `team_cloud` 配置并自动挂载 `TeamMemoryProvider`。
- API Server 路径当前只接受可信 Team identity headers，并要求 `X-Hermes-Team-Cloud-Token` 服务级 token。
- 桌面端当前不会发送团队身份 headers，也没有用户级 Team Cloud session token 到 API Server 的标准通道。

因此，现状下桌面端聊天即便本地 profile 已经通过 CLI 登录 Team Cloud，只要 API Server fast path 可用，团队记忆运行时也不会稳定启用。

## 4. 本地 profile 和团队身份

桌面端已经有 `Agents` 页面管理本地 Hermes profile：

- profile 决定 `~/.hermes` 或 `~/.hermes/profiles/<name>` 下的 config、env、memory、skills、soul。
- UI 底部只显示 active profile 名称。
- 远程 HTTP 模式下很多本地 profile 功能被 `RemoteNotice` 禁用。

Team Cloud 团队身份和团队父人格是另一层概念：

- `org_id`
- `team_id`
- `project_id`
- `member_id`
- Team Cloud session token
- Team Cloud API 熔断状态
- Team parent soul version/checksum
- effective soul 合成状态

现有 UI 没有展示团队身份，也没有区分“本地 profile”和“团队成员帐号”。后续必须在信息架构中显式分离。

## 5. Memory 页面

`src/main/memory.ts` 和 `src/renderer/src/screens/Memory/Memory.tsx` 只读写本地 profile 个人记忆：

- `memories/MEMORY.md`
- `memories/USER.md`

这与当前团队模式边界一致：个人记忆仍由本地 Hermes profile 管理，不进入 Team Cloud 云端管理面。

需要改造的不是把团队记忆混入 Memory 页面，而是：

- 明确 UI 文案：该页是“个人记忆”，不是团队记忆。
- 增加 Cloud Backup 入口，调用 `hermes cloud-backup memory ...`。
- 在团队模式下提供只读团队状态提示和“打开 Team Cloud Dashboard 的记忆治理”入口，而不是在桌面端复制管理台。

## 5.1 Soul 页面

`src/main/soul.ts` 和 `src/renderer/src/screens/Soul/Soul.tsx` 当前只读写本地 profile 的 `SOUL.md`。这是本地人格，不是团队父人格。

team mode 下需要新增三段展示：

- 团队父人格：来自 Hermes Agent Bridge，权威源为 Team Cloud Go。
- 本地人格：当前 profile 的 `SOUL.md`，仍可在 Desktop 编辑。
- 合并后人格结果：由 Hermes Agent Bridge 返回，冲突时以团队父人格为准；team mode 下保存本地人格后由 Hermes Agent 调用当前 profile 模型供应商重新合并。

Desktop 不直接编辑团队父人格。团队父人格管理和备份入口应跳转 Team Cloud Dashboard。模型供应商未配置或不可用时，Desktop 应显示本地保存成功但合并失败的非阻塞提示。

## 6. Settings 的 Backup/Import

Settings 目前的 “Backup / Import” 调用：

- `runHermesBackup(profile)`
- `runHermesImport(archivePath, profile)`

这属于 Hermes profile 全量备份/导入，和新增 `/cloud-backup` 不是同一件事：

- 全量备份：配置、状态、日志、profile 数据。
- Cloud Backup：仅本地个人资源，第一版包含 `memory` 和 `soul` 两类，写入用户指定 MinIO/S3-compatible。

如果不拆分命名，用户会误以为 Settings backup 就是个人记忆周期备份。

## 7. Slash commands

桌面端 Chat 有独立的 `slashCommands.ts` 和 `useLocalCommands.ts`：

- `/new`、`/clear`、`/fast`、`/usage` 等本地处理。
- `/memory`、`/tools`、`/skills`、`/model`、`/persona` 等 info 命令由桌面端本地读取数据后渲染。
- 不存在 `/team`、`/soul` 和 `/cloud-backup`。

如果用户在桌面端输入 `/team status`、`/soul status` 或 `/cloud-backup memory backup`，当前不会出现在自动补全中，也不会被本地处理。发送到 API Server 后，也不一定等价于 CLI 的 slash command。团队相关命令必须在桌面端一等接入。

## 8. Schedules 页面

Schedules 页面操作 Hermes cron jobs。新增 `/cloud-backup memory schedule` 和 `/cloud-backup soul schedule` 会创建 no-agent cron job：

- name：`Hermes personal memory cloud backup` / `Hermes local soul cloud backup`
- script：`cloud-backup-memory-cron.py` / `cloud-backup-soul-cron.py`
- no_agent：true

现有 Schedules 页面可以列出该 job，但不会解释它是系统生成的本地资源云备份任务，也没有专门的配置/恢复入口。需要在 Cloud Backup UI 和 Schedules 之间建立清晰关系。

## 9. Remote 和 SSH 模式

当前远程模式分为：

- remote：只通过 HTTP API Server 通信，本地文件型功能被禁用。
- ssh：通过 SSH 在远端读写 Hermes 文件和执行部分命令。

团队模式接入后：

- remote 模式如果只连接 Hermes API Server，不能直接读取本地 profile 的 Team Cloud token，也不能运行 `hermes team ...`。
- ssh 模式可以在远端执行 CLI 命令，适合把 Team Cloud 配置写到远端 Hermes profile。
- local 模式可以使用本机 Hermes profile。
- 三种模式都不应把 Desktop 变成 Team Cloud Go 直连客户端；差异只在于调用本机 CLI、远端 CLI，还是远端 Hermes API Server bridge endpoint。

后续设计必须分别处理三种模式，不能简单假设所有功能都在本机文件系统上。

## 10. 安全边界

当前 preload 暴露大量 IPC，但敏感值多数通过 main process 读写。Team Cloud 接入后必须遵循：

- Team Cloud session token 不返回 Renderer 明文。
- 登录密码只通过一次 IPC 请求传入 main process，不写入 `desktop.json` 或 localStorage。
- Team Cloud URL 和默认 org/team/project 可以展示；token 只展示 `hasToken`。
- 远程 Hermes API key 与 Team Cloud session token 是不同密钥，不共用字段。
