# 2026-05-25 Desktop Team 状态与 Persona 打磨

## 调整内容

- Team 页面将“服务端地址配置”和“成员帐号登录”作为整体可用性校验。
- 只配置 Team Cloud URL 但未登录时，页面显示 `Team login required`，不再让用户误以为 Team mode 已可用。
- 本地 Hermes Agent API Bridge 返回 stale local 状态时，Desktop 会读取 CLI fallback 并优先使用已登录的 CLI Team 状态。
- Chat `/persona` 在 team mode 下展示 Team Parent Persona、Local Persona、Effective Persona 三段。
- 主动取消或替换 Chat 请求时，不再把 response stream 的 `aborted` 上报为用户可见错误。

## 验证

```bash
npm test -- tests/team-bridge-api.test.ts src/renderer/src/screens/Team/Team.test.tsx src/renderer/src/screens/Chat/hooks/useLocalCommands.test.tsx tests/hermes-api-abort.test.ts
```

结果：16 个测试通过。
