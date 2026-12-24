# dsh-cursor-subscription v0.8.8

0.8.8 把 peer 声明切到 `0.3.0-rc.2`，模型分组改名为 **Cursor**，设置页的「可用模型」改为多选，删掉内置回退模型清单，并新增 DSH Go 原生面板。账户通道不再写进静态 `inject`，改为在 `apply` 里按需请求，因此没有 web server 的 profile 也能装上 Cursor provider。

## 本版本声明了什么

| Peer | 原值（0.7.0） | 现值 |
|---|---|---|
| `@deepseek-ai/dsh-client-connection`、`dsh-client-locale`、`dsh-client-ui-primitives`、`dsh-client-ui-settings`、`dsh-client-ui-slots`、`dsh-client-ui-tool`、`dsh-credentials`、`dsh-llm`、`dsh-settings`、`dsh-tools` | `^0.3.0-rc.1` | `^0.3.0-rc.2` |
| `@deepseek-ai/cordis` | `~4.2.0` | `~4.2.0`（不变） |

新增 `engines.dsh: ^0.3.0-rc.2`，让 manifest 与兼容闸门的判断一致。

## 可用模型改为多选

新增配置字段 `selectedModelIds: string[]`，默认 `[]`。

- **空数组表示不限制**：Cursor API 返回的每个模型都可用，所以过时或手写的选择永远不会把选择器清空。
- **设置页始终显示全部模型**：`listModelsForRpc` 刻意不过滤——设置页正是做选择的地方，必须能看到账户真正能调用的所有模型。只有 `listModels`（聊天选择器）应用过滤。
- **API 不再返回的 ID 仍然显示且保持勾选**，临时缺失的模型不会被悄悄从已保存的集合里丢掉。
- `settings/update` 现在接受 6 个键；`selectedModelIds` 会校验为非空、无空白字符、每个不超过 200 字符、无重复。

面板把它渲染成勾选列表，带 **全选** / **清空**，标题同时显示已保存数与待保存数。该区域可滚动（`width: max-content; min-width: 100%`），模型多时不会把排版挤坏。

## 不再有内置回退清单

`FALLBACK_MODELS` 与适配器的 `fallbackModels` 选项已删除。API 是模型条目的唯一来源：`GetUsableModels` 失败或返回空时，两个界面都报告「没有模型」并提示刷新。硬编码清单会宣传账户可能调用不了的 ID，还会掩盖发现失败这件事。

## 模型分组改名为「Cursor」

`providerInfo` 返回 `{ id, name: "Cursor" }`，不再返回 `"Cursor subscription"`，聊天模型选择器里的分组标题更短。

## 账户通道挂载

`inject` 不再声明 `connection`：

```js
export const inject = ["llm", "credentials"];
```

改为在 `apply` 里为通道单独请求 Context：

```js
ctx.inject(["connection", "webServer"], (webCtx) => { /* register | rpc.handle */ });
```

Cordis 只在两个服务都存在时才启动该回调，所以没有 web server 的 profile 照样加载 Cursor provider，只是少一个账户面板。若把 `connection` 写回静态 `inject`，整个插件都会被它门控，并在 Connection 插件不声明 `webServer` 的 DSH 上重现 `cannot get property "webServer" without inject` 的启动失败。

挂载仍然优先用 `connection.register(owner, channel, handler)`，缺失时回退到 `connection.rpc.handle`；`{ authority: "loopback" }` 只传给声明参数个数仍然保留它的构建。

## DSH Go 原生面板

`package.json` 带 `dshGo` 段，包内新增 `lib/phone.js`：

- 面板 id `cursor-settings`，图标 `globe`，位置 `features` 与 `session.tab`。
- 能力 `host-root`：App 支持时面板额外提供 **打开网页设置**，直接跳到宿主的 web 设置页；不支持时按钮不出现，其他功能不受影响。
- 点模型行切换勾选，**全选** / **清空**，再 **保存模型**。编辑在保存前只是草稿，标题同时显示已保存数与待保存数。

## 多语言

面板提供 12 种语言：简体中文、英语、繁体中文、日语、韩语、西班牙语、法语、德语、俄语、巴西葡萄牙语、意大利语、阿拉伯语，并在阿拉伯语下镜像排版。`locale/zh.json` 与 `locale/en.json` 作为数据随包发布，其余 10 份词典内联在 `lib/client.js`。测试会静态扫描键名，定义了却没人读取的键会让测试失败。

## 验证

- **单元测试**：106 个宿主侧测试全部通过（`node --test tests/*.test.mjs`）。0.7.0 时代的旧断言已按新行为改写：发现失败返回 `[]`、`settings/update` 往返 `selectedModelIds`、`inject` 契约断言 `connection` 是 apply 期请求而非静态条目。
- **组合结果**：把本构建以 `file:` 依赖装进 `web` profile 后，`dsh --profile web --dump-config` 中 `cursor-subscription` 出现一次，无 peer 兼容告警。
- **未经许可不要重启正在运行的 DSH。**

## 安装或升级

```sh
dsh plugin --profile web add dsh-cursor-subscription@0.8.8
dsh plugin --profile web list dsh-cursor-subscription --depth 0
dsh --profile web --dump-config
```

之后请手动重启 DSH，并确认 **设置 -> Cursor** 显示 `v0.8.8`。

本地检出方式：

```sh
cd "%USERPROFILE%\.dsh\profiles\web"
pnpm add file:/path/to/dsh-cursor
```

并确认 `dsh-cursor-subscription` 已列在 `dsh.profile.bundles` 里。

## 兼容性与已知事项

- 本构建声明 0.3.0-rc 线从 `rc.2` 起。只满足 `0.3.0-rc.1` 的 DSH 请留在 0.7.0，DSH 0.2.0-rc 请留在 0.6.12，DSH 0.1.x 请留在 0.6.11。
- 若不想改版本、只想对某一对具体版本放行，可以授予豁免——`dsh plugin --profile web allow-version dsh-cursor-subscription@<版本> --dsh-version <DSH版本> --accept-risk`。豁免在两端都是精确的。
- 空的 `selectedModelIds` 是有效配置，不是未配置。面板已加载却没有版本号，说明版本请求失败，不是插件没加载。
- Cursor 的 Agent 协议未公开且会变；聊天路径上的传输错误或 `CURSOR_ERROR` 预期需要插件更新。
