# 03. Desktop Bridge 消费契约

日期：2026-05-24

## 原则

Desktop 只消费 Hermes Agent Bridge。所有 Team Cloud Go、team parent soul 和 cloud backup 业务细节，均由 Hermes Agent CLI/API Server 承担。

## 能力探测

Desktop 启动或打开 Team/Soul/Cloud Backup 页面时读取：

```json
{
  "team_bridge": {
    "enabled": true,
    "team_parent_soul": true,
    "effective_soul": true,
    "local_soul_save_triggers_merge": true
  },
  "cloud_backup": {
    "resources": ["memory", "soul"],
    "shared_minio_config": true
  }
}
```

缺失能力时：

- Team 页面仍可显示基础连接状态。
- Soul 页面回退本地人格。
- Cloud Backup 页面显示升级提示。

## local / ssh / remote HTTP

| 模式 | Soul | Cloud Backup |
| --- | --- | --- |
| local | 调用本机 `hermes soul ... --json`，本地 `writeSoul` 仍可用。 | 调用本机 `hermes cloud-backup ... --json`。 |
| ssh | 调用远端 `hermes soul ... --json`，远端 `SOUL.md` 编辑仍走 SSH 文件写入。 | 调用远端 `hermes cloud-backup ... --json`。 |
| remote HTTP | 调用远端 Hermes API Server bridge endpoint。 | 依赖远端 API Server bridge endpoint。 |

Desktop 不在 remote HTTP 模式下写远端 `SOUL.md` 文件，也不直接访问远端 MinIO。

team mode 下保存本地人格时，Desktop 必须调用 Hermes Agent Bridge 的 save-and-merge 契约。Desktop 可以保存本地 `SOUL.md`，但不能保存团队父人格；LLM 合并也必须由 Hermes Agent 使用当前 profile 的模型供应商配置完成。

合并失败时 Bridge 返回：

```json
{
  "localSaved": true,
  "mergeStatus": "failed",
  "mergeSource": "safe_fallback",
  "errorCode": "soul_merge_provider_unavailable",
  "message": "本地人格已保存，但团队父人格合并失败。"
}
```

Desktop 应显示非阻塞错误和重试入口，不回滚本地人格，也不尝试直连模型供应商。

## Renderer 安全边界

Renderer 可以看到：

- Team parent soul content。
- Local soul content。
- Effective soul content。
- Backup object key、size、last modified。
- `hasToken`、role、member ID。

Renderer 不可以看到：

- Team Cloud session token 明文。
- MinIO secret key。
- Team Cloud Dashboard session token。

## 与旧文档的关系

旧的 Agent/Team Cloud Go 联动文档已迁移到 Agent 仓库：

```text
hermes-agent/teamDoc/ThreePartyUnionDevDoc/
```

Desktop 侧只保留 UI 和 IPC 消费方案。任何涉及 CLI 命令、Team Cloud Go API、Team parent soul 服务端 schema 或 `/cloud-backup` CLI 行为的变更，都应先更新 Agent 侧 ThreePartyUnionDevDoc。
