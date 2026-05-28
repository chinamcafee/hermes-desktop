# 2026-05-26 Desktop Team 页面重构记录

## 背景

本轮聚焦 `Team` 一级页面的交互成熟度。原页面存在几个问题：

- 父组件传入 inline `onStatusChange` 时，`Team` 组件把该回调纳入 `loadStatus` 依赖链，父子状态更新形成循环，导致 disabled 按钮频繁闪烁。
- 成员已登录后，`Member Login` 仍显示登录表单，用户无法直观看到当前账号。
- `Local Mode` 和 `Logout` 位于 `Active Context` 区域，和上下文选择职责混杂。
- `API Breaker` 缺少状态说明，按钮被普通刷新置灰，用户难以判断是否可用。
- `Advanced Token` 对普通用户价值低，和成员账号登录主路径冲突。

## 实现

- `src/renderer/src/screens/Team/Team.tsx`
  - 使用 `useRef` 保存 `onStatusChange`，`applyStatus` 不再依赖父组件回调身份，避免父组件 rerender 触发状态拉取循环。
  - 顶部状态区升级为主要控制区，集中展示 Team/Local mode、profile、remote status、breaker、身份、org/team/project/member/role。
  - `Local Mode`、`Logout`、`Refresh`、`Open Dashboard` 移入顶部状态区。
  - 已登录时 `Member Login` 改为 `Signed in` 身份摘要，隐藏 org/user/password 登录表单。
  - `Active Context` 更名为 `Context Selection`，只负责上下文选择和 `Use Context`。
  - `API Breaker` 增加 mode/state/remote 摘要，按钮只在 breaker 操作期间禁用。
  - 移除普通 UI 中的 `Advanced Token` 面板，保留底层 Bridge 能力。

- `src/renderer/src/assets/main.css`
  - 重构 Team hero、信息格、已登录卡片、Breaker 摘要和响应式布局样式。

- `src/renderer/src/screens/Team/Team.test.tsx`
  - 增加父组件 inline status callback 不触发状态刷新循环的回归测试。
  - 增加已登录展示身份摘要、隐藏登录表单的测试。
  - 增加 Breaker 控件可用且 Advanced Token 不展示的测试。

## 验证

```bash
npm test -- src/renderer/src/screens/Team/Team.test.tsx
```

结果：`6 passed`。

## 文档更新

- `teamDoc/03-desktop-team-mode-architecture.md`：更新 Team 页面目标信息架构。
- `teamDoc/05-desktop-bridge-implementation.md`：更新 Desktop Team UI 与 CLI 命令映射、测试覆盖说明。
