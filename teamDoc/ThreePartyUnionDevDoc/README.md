# ThreePartyUnionDevDoc Desktop 侧方案索引

日期：2026-05-24

本目录只记录 `hermes-desktop` 需要承担的 UI、IPC 和 Bridge 消费改造。涉及 `hermes-agent` CLI/API Server 或 `team_cloud` 服务端 API 的权威方案，已迁移到：

`/Users/changzechuan/AIProjects/AgentProjects/HermesProjects/hermes-agent/teamDoc/ThreePartyUnionDevDoc/`

## Desktop 侧结论

- Desktop 不直连 Team Cloud Go。
- Desktop 只调用 Hermes Agent Runtime Bridge。
- team mode 下 Soul 页面展示“团队父人格”“本地人格”“合并后人格结果”三段信息。
- team mode 下保存本地 `SOUL.md` 后，Desktop 通过 Hermes Agent Bridge 触发 LLM 合并；模型供应商缺失或不可用时显示非阻塞失败提示。
- local mode 下 Soul 页面保持只显示和编辑本地 `SOUL.md`。
- Cloud Backup 页面调用 `/cloud-backup memory ...` 和 `/cloud-backup soul ...`，不再以 `/memory-backup` 作为主入口。
- 团队父人格编辑、团队父人格备份和团队记忆备份仍在 Team Cloud Go Dashboard。

## 文档列表

| 文档 | 内容 |
| --- | --- |
| [01-desktop-team-soul-ui-plan.md](01-desktop-team-soul-ui-plan.md) | Desktop Soul 页面、Chat `/persona`、状态栏和 team mode 展示方案。 |
| [02-desktop-cloud-backup-ui-plan.md](02-desktop-cloud-backup-ui-plan.md) | Desktop Cloud Backup 页面、memory/soul 两类备份 UI 和 IPC。 |
| [03-desktop-bridge-consumption-contract.md](03-desktop-bridge-consumption-contract.md) | Desktop 消费 Hermes Agent Bridge 的 IPC、remote/ssh/local 规则和降级策略。 |
| [04-local-hermes-runtime-model-sync.md](04-local-hermes-runtime-model-sync.md) | Local Hermes Agent Path、模型清单同步和 Desktop/CLI provider 一致性方案。 |

## 已迁移文档

以下原 Desktop 文档已迁移到 Agent 侧 ThreePartyUnionDevDoc：

- `05-agent-cloud-collaboration-topics.md` -> `90-migrated-desktop-agent-cloud-collaboration-topics.md`
- `06-cli-bridge-team-cloud-boundary.md` -> `91-migrated-cli-bridge-team-cloud-boundary.md`
