# 02. 团队模式冲突点矩阵

日期：2026-05-24

| 区域 | 当前行为 | 与团队模式的冲突 | 风险 | 改造方案 |
| --- | --- | --- | --- | --- |
| 连接设置 | Settings 只有 local/remote/ssh Hermes API Server 连接。 | Team Cloud Go 是独立上游服务，但 Desktop 不应把它当作第二个直连后端。 | 高 | 新增 Team Bridge 设置页，调用 Hermes Agent 写入 profile-aware `team_cloud` 配置；保留 API Server 连接设置原语义。 |
| Team Cloud 访问 | 当前没有团队访问层。 | 如果 Desktop 直连 Team Cloud Go，会重复 CLI 的登录、token、熔断和上下文逻辑。 | 高 | 新增 `src/main/team-bridge.ts`，只封装 `hermes team ... --json`、SSH 远端 CLI 或 Hermes API Server bridge endpoint。 |
| Chat fast path | `sendMessageViaApi()` 直接请求 `/v1/chat/completions`。 | CLI 已有 team context 自动挂载，但 API Server fast path 不会自动解析 CLI team config。 | 高 | `hermes-agent` API Server 增加 Team Bridge 上下文解析，或在无 headers 时解析当前 profile 的 `team_cloud` 配置。 |
| API Server headers | 当前团队 identity headers 需要 `X-Hermes-Team-Cloud-Token` 服务级 token。 | 桌面端是普通成员客户端，不应持有服务级 token。 | 高 | 增加普通成员 `X-Hermes-Team-Session-Token` 或等价 Bearer token 模式，由 API Server 调 Team Cloud `/v1/auth/session` 验证。 |
| CLI fallback | API Server 不可用时 fallback 到 `hermes chat`。 | fallback 路径可能启用团队模式，而 fast path 不启用，用户体验不一致。 | 高 | 在完成 API Server 团队上下文前，团队模式下可临时强制走 CLI path；长期必须补 API Server contract。 |
| Sidebar/footer | 只显示 local profile 名称。 | 用户无法看出当前是 Local 还是 Team。 | 中 | 增加 Team status badge：Local、Team `<member>`、Team API paused、Team unavailable。 |
| Chat header | 只显示 session、token usage、fast mode。 | 团队会话没有身份、熔断、远端状态提示。 | 中 | ChatHeader 增加团队身份胶囊和熔断状态；点击打开 Team 页面。 |
| Slash command 菜单 | 不包含 `/team`、`/soul`、`/cloud-backup`。 | 桌面端无法发现新的一等命令。 | 中 | 更新 `slashCommands.ts`，并在 `useLocalCommands.ts` 走本地 IPC，避免把密码/配置命令发给 Agent。 |
| Soul 页面 | 只读写本地 `SOUL.md`。 | team mode 下缺少团队父人格和合并后人格结果，用户无法确认运行时人格来源。 | 高 | 通过 Hermes Agent Bridge 读取 `soul status/show`，team mode 展示 team/local/effective 三段；保存本地人格后调用 Bridge 触发 LLM 合并，失败时显示非阻塞提示；local mode 仍只显示本地人格。 |
| `/memory` 命令 | 显示本地 `MEMORY.md`。 | 团队模式下用户可能误认为这是团队记忆。 | 中 | 保持显示个人记忆，但改文案为 Personal Memory；团队记忆另提供 Dashboard 链接和只读状态。 |
| Memory 页面 | 读写个人记忆和第三方 memory provider。 | 团队记忆不能混入个人记忆，也不能由桌面端替代 Dashboard 管理。 | 中 | Memory 页面更名或加标签“个人记忆”；新增“个人记忆备份”子区；团队记忆只显示入口，不做管理台。 |
| Settings Backup/Import | 调用 Hermes 全量 backup/import。 | 新增 cloud backup 后，“Backup”概念容易混淆。 | 中 | Settings 改为“全量数据备份”；Cloud Backup 独立管理 memory/soul 两类本地资源。 |
| Schedules | 泛化管理 cron job。 | `/cloud-backup memory|soul schedule` 生成的 no-agent job 会像普通任务一样出现。 | 低 | 对 `cloud-backup-memory-cron.py` 和 `cloud-backup-soul-cron.py` 标记为系统任务，跳转到 Cloud Backup 设置页。 |
| Remote-only 模式 | 禁用本地文件型页面，只保留 Chat/Settings 等。 | remote HTTP 只能访问 Hermes API Server，不能配置远端 Team Cloud profile。 | 高 | remote-only 的 Team 功能依赖 API Server 新 contract；未支持前只展示“需要升级远端 Hermes Agent”。 |
| SSH 模式 | 通过 SSH 读写远端 profile 文件和执行命令。 | 需要在远端执行 `hermes team`、`hermes soul` 和 `hermes cloud-backup`，不能写本机 profile。 | 中 | 给 `ssh-remote.ts` 增加 team/soul/cloud-backup 命令包装；UI 明确“配置远端 Hermes profile”。 |
| Sessions | 读取 `state.db` session，UI 不展示 team context。 | 团队会话需要避免跨团队误恢复，并可显示来源团队。 | 中 | `hermes-agent` session schema 或 metadata 增加 team context；桌面端 Sessions 展示 Team badge，并按 team 过滤。 |
| Profiles/Agents | “Agents” 实际是本地 profile。 | 团队成员也叫 member/user，容易混淆。 | 低 | UI 文案统一为 “Local Profiles”；Team 成员管理跳转 Team Cloud Dashboard。 |
| Gateway 页面 | 只管理消息平台。 | Gateway 已有 Team identity resolver，但桌面端无入口配置团队绑定。 | 中 | 首版不在桌面端做团队绑定管理；文档提示通过 Team Cloud Dashboard 管理，后续可加只读状态。 |
| Tools 页面 | 本地 toolset 开关。 | Team Cloud 有 tool policy API，可能与本地 toolset 冲突。 | 中 | Desktop 仍管理本地 toolset；团队级工具策略由 Team Cloud Dashboard 管理。聊天运行时需同时尊重本地 toolset 和 Team Cloud policy。 |
| Kanban/Office | 完全本地 profile 语义。 | 团队模式下可能被误认为团队共享资源。 | 低 | 保持本地语义，加状态提示；团队共享协作能力后续单独设计。 |
| Installer | 只检查 Hermes 是否安装和 model key。 | Team 功能要求较新的 `hermes-agent`，旧版本没有 `team`、`soul`、`cloud-backup`。 | 中 | `checkInstall` 或 Team/Soul/Cloud Backup 页面增加能力探测，低版本提示 `hermes update`。 |
| Preload API | 没有 Team Bridge、Soul Bridge 和 Cloud Backup 类型。 | Renderer 无法安全调用团队能力。 | 高 | 增加最小 IPC surface，只暴露状态和操作结果，不暴露 token 明文。 |
| 测试 | 现有测试覆盖 IPC 一致性和 remote history。 | 新增 IPC 与 headers 不加测试会破坏安全边界。 | 中 | 增加 `team-cloud-desktop.test.ts`、`cloud-backup-desktop.test.ts`、`team-soul-desktop.test.ts`、`team-chat-headers.test.ts`。 |

## 最高优先级缺口

1. Chat fast path 与 CLI team mode 不一致。
2. Desktop 没有独立 Team Bridge 配置和登录入口。
3. 普通成员客户端不应该使用 API Server 的服务级 Team Cloud token。
4. Team 模式下 Soul 页面没有团队父人格和 effective soul 展示。
5. `/cloud-backup` 没有桌面 UI，Settings 现有 Backup 文案会误导。
6. 远程/SSH 模式下 Team Cloud 配置归属不清晰。

## 新增边界结论

Desktop 侧的缺口不是“实现 Team Cloud Go 客户端”，而是“实现 Hermes Agent Team Bridge 客户端”。Team Cloud Go 只作为 Hermes Agent 的上游服务出现；Desktop 不应绕过 Hermes Agent 直接调用 Team Cloud Go 业务 API。这样才能保证 local、ssh、remote HTTP、CLI fallback、TUI 和 Gateway 的团队上下文一致。
