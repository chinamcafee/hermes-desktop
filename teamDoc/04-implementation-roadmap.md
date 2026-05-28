# 04. Desktop Team Mode 实施路线图

日期：2026-05-24

## P0：能力探测和契约冻结

目标：确认桌面端能判断当前 Hermes Agent 是否具备团队能力。

改造点：

- `src/main/installer.ts` 增加能力探测：
  - `hermes team status` 是否可执行。
  - `hermes soul status` 是否可执行。
  - `hermes cloud-backup status` 是否可执行。
  - API Server `/v1/capabilities` 是否声明 team bridge、team parent soul 和 cloud backup 支持。
- `src/main/index.ts` 增加 `get-hermes-capabilities` IPC。
- Renderer Team 页面在能力不足时提示执行 `hermes update`。

测试：

- mock CLI 输出，验证能力可用/不可用。
- remote HTTP 模式下读取 `/v1/capabilities`。

## P1：Team Bridge main process 客户端

目标：桌面端可以通过 Hermes Agent Bridge 配置 Team Cloud URL、登录成员帐号、查看状态和控制熔断。

新增文件：

- `src/main/team-bridge.ts`

修改文件：

- `src/main/index.ts`
- `src/preload/index.ts`
- `src/preload/index.d.ts`
- `tests/ipc-handlers.test.ts`
- `tests/preload-api-surface.test.ts`

优先实现方式：

1. local 模式调用 `hermes team ... --json` 命令写入当前 profile 配置和 `.env`。
2. 要求 `hermes-agent` 增加 `--json` 输出，桌面端解析结构化结果。
3. ssh 模式通过 `ssh-remote.ts` 调用远端 `hermes team ... --json`。
4. remote HTTP 模式只调用远端 Hermes API Server team bridge endpoint；未支持时显示升级提示。

验收：

- 不返回 token 明文给 Renderer。
- password 不写入磁盘。
- local profile 与 Team context 同时显示。
- Desktop 不直接调用 Team Cloud Go 业务 API 作为登录、状态和记忆主路径。

## P2：Chat fast path 团队上下文

目标：桌面端通过 API Server fast path 聊天时，也能由 Hermes Agent 启用 `TeamMemoryProvider`。

需要 `hermes-agent` 联动：

- API Server 支持普通成员 Team session token。
- API Server 验证后构造 `team_context`。
- `POST /v1/chat/completions` SSE 保持现有协议不变。

桌面端改造：

- `src/main/hermes.ts` 在 `sendMessageViaApi()` 中只调用 Hermes API Server team bridge contract；优先依赖 API Server 从 profile 自动解析或验证成员 session。
- `ChatHeader` 显示团队状态。
- `useChatIPC` 保持处理 `hermes.tool.progress`，团队记忆抽取提示会作为普通内容或 tool progress 展示。

过渡方案：

- 若 API Server capabilities 不支持 team session，且当前 profile 处于 team 模式，则允许用户选择“团队模式下强制 CLI fallback”。
- 该 fallback 需要在 UI 明示会失去部分 API fast path 能力。

## P3：Renderer Team 页面和全局状态

目标：用户可以在桌面端完成团队连接、登录、状态查看、熔断控制。

新增：

- `src/renderer/src/screens/Team/Team.tsx`
- `src/renderer/src/screens/Team/types.ts`
- `src/renderer/src/screens/Team/useTeamBridgeStatus.ts`

修改：

- `src/renderer/src/screens/Layout/Layout.tsx`
- `src/renderer/src/screens/Chat/ChatHeader.tsx`
- `src/shared/i18n/locales/*/navigation.ts`
- `src/shared/i18n/locales/*/team.ts`

UI 要求：

- Team 页面不做管理员后台。
- 提供 `Open Dashboard` 按钮，打开 `<team_cloud_url>/dashboard/`。
- 明确展示 Local / Team / Paused / Unavailable。
- 熔断控制使用分段按钮或显式按钮，不放在普通表单里。
- 页面文案说明“由 Hermes Agent 连接 Team Cloud”，避免用户误以为 Desktop 直接管理服务端。

## P4：Soul 三段展示和 Cloud Backup UI

目标：把团队父人格、本地人格、合并人格和 `/cloud-backup memory|soul ...` 变成桌面端可用功能。

新增：

- `src/main/cloud-backup.ts`
- `src/renderer/src/screens/CloudBackup/CloudBackup.tsx`
- Soul 页面新增 team mode 三段展示。

修改：

- `src/main/soul.ts`
- `src/renderer/src/screens/Memory/Memory.tsx`
- `src/renderer/src/screens/Soul/Soul.tsx`
- `src/renderer/src/screens/Settings/Settings.tsx`
- `src/renderer/src/screens/Schedules/Schedules.tsx`

规则：

- Settings 的全量 backup/import 改名“全量数据备份/导入”。
- Cloud Backup 只处理本地个人记忆和本地 `SOUL.md`。
- Team Cloud 团队记忆备份和团队父人格备份只通过 Dashboard 管理。
- Schedules 中 `cloud-backup-memory-cron.py` 和 `cloud-backup-soul-cron.py` 标记为系统任务。

测试：

- 配置写入 profile config/env。
- schedule 创建后能在 Schedules 看到系统 job。
- history/restore 错误不泄漏 secret。
- team mode 下 Soul 页面展示 team/local/effective 三段；local mode 下只展示 local。

## P5：Slash commands 和远程模式补齐

目标：桌面端 Chat 支持团队命令发现和远程/SSH 的一致行为。

修改：

- `src/renderer/src/screens/Chat/slashCommands.ts`
- `src/renderer/src/screens/Chat/hooks/useLocalCommands.ts`
- `src/main/ssh-remote.ts`

命令：

- `/team status`
- `/team connect <url>`
- `/team login <org> <user> [team] [project]`
- `/team off`
- `/team logout`
- `/team breaker status|open|close|auto`
- `/soul status`
- `/soul show team|local|effective`
- `/cloud-backup status`
- `/cloud-backup memory backup`
- `/cloud-backup memory history`
- `/cloud-backup soul backup`
- `/cloud-backup soul history`

需要谨慎处理：

- `/team login` 在桌面端不应通过 Chat 文本让用户输入密码；应弹出安全登录对话框或跳转 Team 页面。
- `/cloud-backup config` 涉及 secret，也应优先跳转 UI 表单。
- Chat 中的 `/team ...` 本地命令应调用 Team Bridge IPC，而不是把命令文本发送给 Team Cloud Go 或普通 Agent 对话。

## P6：Sessions 和审计可见性

目标：团队聊天记录可以被识别和过滤。

需要 `hermes-agent` 联动：

- `state.db` sessions/messages 增加 team context metadata，或把 team context 写入 session metadata 表。
- API Server 返回 `X-Hermes-Team-*` 或 session metadata。

桌面端：

- Sessions 列表显示 Team badge。
- 恢复 session 时校验当前 Team context 是否一致，不一致时提示用户切换。

## 验收清单

- 桌面端 Local 模式默认不启用 Team。
- 登录 Team Cloud 后，全局状态显示 Team member。
- Team API 熔断时 ChatHeader 和 Sidebar 明确显示 paused。
- Team 页面所有状态与登录动作均经 Hermes Agent Bridge 完成。
- Team 模式下 Soul 页面能显示团队父人格、本地人格、合并后人格结果，并在保存本地人格后展示 LLM 合并中、合并成功或合并失败状态。
- 在 Chat 中显式“增加团队记忆”后，Dashboard 记忆治理可以看到对应团队记忆。
- 非显式抽取返回时，桌面端聊天流中能看到团队记忆 id 和内容提示。
- Personal Memory 页面仍只管理本地个人记忆。
- Cloud Backup 可以对 memory 和 soul 分别手动备份、查看历史、恢复。
- Team Cloud Dashboard 仍是团队记忆治理和团队备份管理的唯一后台入口。
- remote HTTP 模式在缺少 API Server team capability 时有清晰降级提示。
- Desktop 源码中没有以 Team Cloud Go 业务 API 为主路径的客户端实现。
