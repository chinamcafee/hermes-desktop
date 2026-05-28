# 02. Desktop Cloud Backup UI 方案

日期：2026-05-24

## 当前问题

旧方案把 Desktop 的个人记忆备份建模为 Memory Backup UI，并调用 `hermes memory-backup ...`。新需求要求破坏性删除旧入口：

- 一级备份入口改为 `/cloud-backup`。
- Desktop 不保留 `hermes memory-backup ...` 调用路径、兼容 fallback 或迁移提示。
- MinIO/S3-compatible 配置共用。
- 具体资源区分 `memory` 和 `soul`。
- MinIO 中 memory 和 soul 使用不同子路径。

因此 Desktop 不应新增 `MemoryBackup` 单资源页面，而应新增或重命名为 `Cloud Backup`。

## UI 信息架构

推荐新增一级导航：`Cloud Backup`。

页面结构：

```text
Cloud Backup
  ├─ Storage Configuration
  │   ├─ endpoint
  │   ├─ bucket
  │   ├─ region
  │   ├─ root prefix
  │   └─ access key / secret key
  ├─ Memory Backup
  │   ├─ schedule
  │   ├─ manual backup
  │   ├─ history
  │   └─ restore
  └─ Soul Backup
      ├─ schedule
      ├─ manual backup
      ├─ history
      └─ restore
```

Settings 中现有全量备份仍保留，但文案应明确为“Profile Full Backup”，避免和 Cloud Backup 混淆。

## IPC 契约

```ts
type CloudBackupResource = "memory" | "soul";

interface CloudBackupStatus {
  enabled: boolean;
  endpoint: string;
  bucket: string;
  rootPrefix: string;
  resources: {
    memory: ResourceBackupStatus;
    soul: ResourceBackupStatus;
  };
}

interface ResourceBackupStatus {
  prefix: string;
  schedule: "off" | "hourly" | "daily" | "weekly" | "monthly";
  cronJobId?: string;
  lastBackupKey?: string;
}
```

IPC：

```ts
cloudBackupStatus(profile?: string): Promise<CloudBackupStatus>
cloudBackupConfigure(input, profile?: string): Promise<ActionResult>
cloudBackupSchedule(resource: CloudBackupResource, cadence, profile?: string): Promise<ActionResult>
cloudBackupRun(resource: CloudBackupResource, profile?: string): Promise<BackupRunResult>
cloudBackupHistory(resource: CloudBackupResource, profile?: string): Promise<BackupObject[]>
cloudBackupRestore(resource: CloudBackupResource, objectKey: string, profile?: string): Promise<ActionResult>
```

## Bridge 调用

local：

```bash
hermes cloud-backup status --json
hermes cloud-backup config ... --json
hermes cloud-backup memory backup --json
hermes cloud-backup soul backup --json
```

ssh：

通过 `ssh-remote.ts` 在远端执行同样命令，配置写入远端 Hermes profile。

remote HTTP：

依赖远端 Hermes API Server `cloud_backup.resources=["memory","soul"]` capability。缺失时显示升级提示，不尝试直连 MinIO。

## 对象路径展示

Desktop History 列表需要清晰显示 resource type：

```text
memory / hermes/profiles/default/memory/2026/05/...
soul   / hermes/profiles/default/soul/2026/05/...
```

restore 时必须要求用户确认资源类型，避免把 memory 对象恢复到 `SOUL.md`。

## Schedules 页面

Schedules 页面识别两个系统 job：

- `Hermes personal memory cloud backup`
- `Hermes local soul cloud backup`

点击系统 job 时跳转 Cloud Backup 页面对应资源区块。

## 测试

- 配置表单只保存一次共用 MinIO/S3 配置。
- Memory 和 Soul 的 schedule、history、restore 独立。
- history 只列对应 resource prefix。
- secret 不出现在 Renderer 日志和错误文本中。
