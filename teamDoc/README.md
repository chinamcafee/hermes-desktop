# Hermes Desktop Team Mode 改造方案索引

日期：2026-05-24

本目录记录 `hermes-desktop` 接入 `hermes-agent` Team Cloud 团队模式所需的系统性评估和改造方案。结论基于当前 `hermes-agent` 已实现的能力：

- `hermes team ...` 和 `/team ...`：连接 Team Cloud、成员登录、团队上下文选择、退出、熔断控制。
- `hermes cloud-backup ...` 和 `/cloud-backup ...`：本地个人记忆与本地人格到 MinIO/S3-compatible 的配置、周期、手动备份、历史和恢复。
- `TeamMemoryProvider`：团队模式下挂载，负责 `team_shared` 团队记忆召回、显式新增团队记忆和 observation 写入。
- `team_cloud`：Go 服务端和 Dashboard，负责成员、团队记忆、团队父人格、团队级备份、审计和管理台；不管理成员本地人格和个人记忆。

## 文档列表

| 文档                                                                         | 内容                                                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [01-current-state-audit.md](01-current-state-audit.md)                       | `hermes-desktop` 当前架构、数据流和与团队模式相关的现状排查。                   |
| [02-conflict-matrix.md](02-conflict-matrix.md)                               | 所有已识别的团队模式冲突点、风险等级和推荐处理方式。                            |
| [03-desktop-team-mode-architecture.md](03-desktop-team-mode-architecture.md) | 桌面端目标架构、模块拆分、IPC 契约、UI 信息架构和数据流。                       |
| [04-implementation-roadmap.md](04-implementation-roadmap.md)                 | 分阶段实施顺序、文件级改造清单、测试策略和验收标准。                            |
| [05-desktop-bridge-implementation.md](05-desktop-bridge-implementation.md)   | Desktop 侧 Bridge client、Soul team mode、Cloud Backup 页面与安全边界实现记录。 |
| [ThreePartyUnionDevDoc/README.md](ThreePartyUnionDevDoc/README.md)           | 团队父人格、`/cloud-backup` 和 Desktop Bridge 消费的桌面侧方案。                |

Agent/Team Cloud Go 联动专题已迁移到 `/Users/changzechuan/AIProjects/AgentProjects/HermesProjects/hermes-agent/teamDoc/ThreePartyUnionDevDoc/`，包括原 `05-agent-cloud-collaboration-topics.md` 和 `06-cli-bridge-team-cloud-boundary.md`。

## 总体结论

`hermes-desktop` 不应直连 Team Cloud Go 业务 API，也不应成为第二套 Team Cloud 客户端。符合当前 Desktop 设计原则的边界是：

- Desktop 只连接 Hermes Agent Runtime Bridge：本地 Hermes API Server 为主路径；本地 API Bridge 网络不可达时回退到本机 Hermes CLI 内部函数；SSH 远端 CLI 或远程 Hermes API Server 仍走既有远端连接。
- 本地回退必须使用当前 CLI 实际可导入 Team Cloud 模块的 Hermes Agent 仓库；如果 `~/.hermes/hermes-agent` 是旧安装副本，Desktop 会通过 `HERMES_AGENT_REPO`、PATH 中的 `hermes` symlink 或相邻工作区发现新版仓库。
- Hermes Agent Runtime Bridge 负责 Team Cloud URL、成员登录、session token、team context、熔断、`TeamMemoryProvider` 挂载、团队父人格同步、team mode 本地人格保存后的 LLM effective soul 合成和本地 memory/soul 云备份。
- Team Cloud Go 是 Hermes Agent Runtime Bridge 的上游团队服务，仍负责成员、团队记忆、团队父人格、团队级备份、审计和 Dashboard。
- Team Cloud Dashboard 是团队云端管理唯一后台；Desktop 只提供打开 Dashboard 的入口，不复制成员管理、记忆治理、团队父人格编辑和团队级备份恢复页面。

三类地址和状态必须保持边界清晰：

- Hermes API Server：桌面聊天运行时，默认 `127.0.0.1:8642`，兼容 `/v1/chat/completions`。
- Team Cloud Go：团队身份、团队记忆、团队记忆备份和 Dashboard，默认 `8780`，由 Hermes Agent Bridge 连接。
- Hermes profile：本地个人配置、个人记忆、本地 `SOUL.md`、模型配置、技能和工具开关。

推荐路线是先补 `hermes-agent` 的 Desktop-friendly JSON CLI/API Bridge 契约，再在 `hermes-desktop` 主进程实现 Team Bridge、Soul Bridge 与 Cloud Backup IPC，最后重构 Renderer UI。否则桌面端会出现“UI 显示已登录团队，但聊天运行时仍是本地个人模式或未应用团队父人格”的不一致。
