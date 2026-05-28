# 01. Desktop 团队父人格 UI 方案

日期：2026-05-24

## 当前状态

Desktop 已有 Soul 页面：

- `src/main/soul.ts` 读写本地 profile 的 `SOUL.md`。
- `src/renderer/src/screens/Soul/Soul.tsx` 是单文本框编辑器。
- Chat 本地命令 `/persona` 直接读取本地 `SOUL.md` 并展示。
- SSH 模式已有 `sshReadSoul`、`sshWriteSoul`、`sshResetSoul`。

这些能力都是本地人格能力，尚未区分 team mode 的团队父人格。

## 目标体验

local mode：

- Soul 页面保持当前体验，只显示和编辑本地人格。
- Chat `/persona` 或未来 `/soul` 只显示本地人格。

team mode：

- Soul 页面显示 3 个一级区域：
  - 团队父人格：只读，显示版本、更新时间、checksum 和“打开 Dashboard 编辑”按钮。
  - 本地人格：继续允许编辑本地 `SOUL.md`；保存后在 team mode 下触发 Hermes Agent Bridge 的 LLM 合并。
  - 合并后人格结果：只读，展示 Hermes Agent Bridge 返回的 effective soul、合并状态和错误提示。
- Chat `/persona` 或 `/soul` 展示 3 段摘要，并提示“冲突时以团队父人格为准”。
- 如果 Team Cloud 不可用，显示缓存版本或明确提示 `team_parent_soul_unavailable`。
- 如果模型供应商未配置或不可用，显示“本地人格已保存，但团队父人格合并失败”的非阻塞提示。

## UI 结构

推荐将现有 `Soul` 页面重构为：

```text
Soul
  ├─ Mode Banner
  │   ├─ Local mode: Local Persona
  │   └─ Team mode: Team Parent Persona active
  ├─ Team Parent Soul Panel (team mode only)
  ├─ Local Soul Editor
  └─ Effective Soul Preview (team mode only)
```

团队父人格面板不提供直接编辑表单。编辑入口：

- `Open Team Cloud Dashboard`
- 或未来 `Open Team Persona Governance`

## IPC 契约

Desktop Renderer 不自行合成 effective soul，而是调用 Hermes Agent Bridge：

```ts
type SoulMode = "local" | "team";

interface SoulStatus {
  mode: SoulMode;
  teamParent?: {
    available: boolean;
    version?: number;
    checksumSha256?: string;
    updatedAt?: string;
    source: "remote" | "cache" | "missing" | "unavailable";
  };
  local: {
    exists: boolean;
    path: string;
    checksumSha256?: string;
  };
  effective?: {
    available: boolean;
    precedence: "team_parent_over_local";
    mergeStatus: "not_required" | "merged" | "failed";
    mergeSource?: "llm" | "safe_fallback" | "local_only" | "cache";
    provider?: string;
    model?: string;
    errorCode?: string;
    errorMessage?: string;
  };
}

interface SoulContent {
  kind: "team" | "local" | "effective";
  content: string;
  readonly: boolean;
  metadata?: Record<string, unknown>;
}
```

IPC：

```ts
teamBridgeSoulStatus(profile?: string): Promise<SoulStatus>
teamBridgeSoulShow(kind: "team" | "local" | "effective", profile?: string): Promise<SoulContent>
teamBridgeSoulSaveLocal(content: string, profile?: string): Promise<SoulSaveResult>
teamBridgeSoulMerge(profile?: string): Promise<SoulMergeResult>
writeSoul(content: string, profile?: string): Promise<boolean>
resetSoul(profile?: string): Promise<string>
```

`writeSoul` 和 `resetSoul` 仍只操作本地人格。团队父人格写入不通过 Desktop。team mode 下，Renderer 保存本地人格应优先调用 `teamBridgeSoulSaveLocal`，由 Hermes Agent 完成本地写入和 LLM 合并；`writeSoul` 只能作为 local mode 或低版本 Agent Bridge 的降级路径。

## 保存和合并状态

team mode 保存本地人格时，Desktop UI 应展示 3 个阶段：

1. 保存本地 `SOUL.md`。
2. Hermes Agent 调用当前 profile 配置的大模型供应商合并团队父人格和本地人格。
3. 刷新 Effective Soul Preview。

失败策略：

- 本地保存成功但合并失败时，不回滚本地人格。
- Effective Soul Preview 显示 `mergeStatus=failed`、`errorCode` 和可读错误。
- 如果 Hermes Agent 返回安全降级组合，继续展示该组合，并标注它不是 LLM 合并结果。
- Desktop 不直接读取模型 API key，不直接调用模型供应商。

## Chat 命令

`/persona` 保持兼容，但 team mode 下显示：

```text
Current Persona

Team Parent Persona
<summary or full content>

Local Persona
<summary or full content>

Effective Persona
<merged content>
```

新增 `/soul` 更符合 Agent 侧命名时，Desktop slash command 菜单也应加入 `/soul`。`/personality` 仍表示预设人格选择，不替代 `/soul`。

## 降级

- Agent Bridge 不支持 `soul` capability：Soul 页面回退本地模式，并显示升级提示。
- team mode 但 Team Parent Soul 缺失：仍显示团队父人格、本地人格、合并后人格三段；团队父人格面板显示空内容或缺失提示，合并后人格等于本地人格并标注 `team_parent_missing`，不能退回单一本地人格页面。
- team mode 保存本地人格后 LLM 合并失败：显示本地保存成功、合并失败和重试入口。
- remote HTTP 未声明 `team_parent_soul` capability：只显示本地人格和“需要升级远端 Hermes Agent/API Server”。

## 2026-05-25 实现修订

- Chat `/persona` 已改为优先读取 Hermes Agent Bridge 的 `getSoulState()`。当 `mode=team` 时，消息中展示 `Team Parent Persona`、`Local Persona`、`Effective Persona` 三段；Bridge 不可用时才回退旧的本地 `readSoul()`。
- `Soul` 一级页面的三段 UI 依赖 Agent 返回的 `mode=team`。Agent 侧已修订为：只要 Team context 可用，即使团队父人格尚未配置正文，也返回 team mode 和空的 `team_parent_soul`，避免 Desktop 因父人格为空退回 local UI。
- Team 页面和 Layout 常驻状态条不再只看 `mode` 或 URL。只有 `account_authenticated=true` 或 `mode=team + context + session无error` 才视为团队模式可用；URL 已配置但未登录时显示 `Team login required`。

## 测试

- local mode 下不渲染团队父人格面板。
- team mode 下三段信息均来自 Bridge mock。
- `teamBridgeSoulSaveLocal` 只修改本地人格，不修改 team parent soul，并能处理 `mergeStatus=merged|failed`。
- 模型供应商缺失时 UI 显示非阻塞错误，不回滚本地编辑。
- `/persona` 在 team mode 下展示三段信息。
