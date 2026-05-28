# 04. Local Hermes Runtime 与模型供应商同步

日期：2026-05-25

## 背景

Desktop 的 `Models` 一级入口和 Chat 底部模型选择器，过去读取 Desktop 自己的 `~/.hermes/models.json` 与内置 `default-models.ts`。Hermes CLI 的 `/model` 则读取 `hermes_cli.inventory`，其来源包含 provider registry、`models.dev`、内置 curated models、profile `config.yaml`、`providers:` 和 `custom_providers:`。

这会导致三类列表不一致：

- CLI `/model` 能看到的新 provider 或新模型，Desktop 看不到。
- Desktop 手动维护的 `models.json` 可能已经过期。
- Desktop 本地 Gateway 如果指向旧的 `~/.hermes/hermes-agent`，会继续使用旧 Hermes Agent 运行时。

## 决策

Desktop 不再把 `models.json` 作为模型清单真相源。Desktop 的模型清单统一由本地 Hermes Agent Runtime 提供，调用：

```python
from hermes_cli.inventory import build_models_payload, load_picker_context

payload = build_models_payload(
    load_picker_context(),
    include_unconfigured=True,
    picker_hints=True,
    canonical_order=True,
    max_models=50,
)
```

Desktop 只负责展示、选择和写入当前 profile 的 `model.provider`、`model.default`、`model.base_url`。模型 universe、provider 顺序、认证提示、curated model 列表，都由 Hermes Agent 决定。

## Runtime 解析顺序

Desktop 新增 Local Hermes Agent Path 配置。解析顺序如下：

1. Settings 中保存的 `localHermesAgentPath`。
2. `HERMES_AGENT_REPO`。
3. `HERMES_REPO`。
4. `PATH` 中的 `hermes` 可执行文件反推 repo。
5. Desktop 工作区相邻的 `../hermes-agent`。
6. Desktop build 产物相邻的 `../hermes-agent`。
7. `~/.hermes/hermes-agent`。

候选 repo 必须包含 `hermes_cli/main.py` 和 `hermes_cli/inventory.py`。Team/Soul/Cloud Backup fallback 会额外要求 `team_cloud.py`、`team_soul.py`、`cloud_backup.py`。

## Settings UI

Settings -> Hermes Agent 区域新增 `Local Hermes Agent Path`：

- 为空时自动探测。
- 填写当前开发 repo 路径时，Desktop、Chat picker、本地 Gateway 和 CLI fallback 都使用该 repo。
- 保存后立即清空 Hermes version cache，并重新读取 runtime。
- UI 展示 active runtime repo、source 与 ready/not detected 状态。

## Desktop 数据流

```text
Settings localHermesAgentPath
  -> src/main/hermes-runtime.ts
  -> src/main/models.ts 调用 hermes_cli.inventory
  -> IPC list-models(profile)
  -> Chat useModelConfig(profile)
  -> Models(profile)
```

本地 Gateway 和 CLI fallback 同样通过 `hermes-runtime.ts` 启动：

```text
Desktop sendMessage fallback / startGateway
  -> resolveHermesAgentRuntime()
  -> python -m hermes_cli.main ...
  -> PYTHONPATH=<runtime.repo>
```

## Models 页行为

`Models` 页第一版以 Hermes Agent inventory 为列表来源：

- built-in/canonical provider 的模型为只读同步项。
- user-defined/custom provider 可编辑和删除。
- 新增 custom model 必须填写 Base URL，并写入 Hermes profile 的 custom provider 配置，而不是写入 Desktop 私有模型库。

这样 Chat 底部模型选择器、`Models` 页、CLI `/model` 的 provider/model universe 保持一致。

## 验收

- Settings 指向当前 `hermes-agent` repo 后，Desktop `Models` 页出现与 CLI `/model` 同源的 provider/model。
- Chat 底部模型选择器调用 `listModels(profile)`，随当前 profile 变化。
- 本地 Gateway 和 CLI fallback 不再固定使用旧的 `~/.hermes/hermes-agent`。
- `~/.hermes/models.json` 仅作为旧环境 fallback，不作为正常路径真相源。
