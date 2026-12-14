# dsh-cursor-subscription v0.7.0

DSH 0.3.0-rc.1 拒绝 0.6.12 的方式，与 0.2.0-rc.2 拒绝 0.6.11 完全一样：版本兼容闸门会比对每一条 `@deepseek-ai/dsh-*` peer 范围与当前运行时，而 `^0.2.0-rc.2` 不满足 `0.3.0-rc.1`。本版本把声明切到 0.3.0-rc 线，并加固手机工具调用桥：已被转发的 tool result 不会再 resume 已结束的一轮，DSH 侧 tool call id 也不再复用 Cursor 的 id。

## 本版本声明了什么

| Peer | 原值（0.6.12） | 现值 |
|---|---|---|
| `@deepseek-ai/dsh-client-connection`、`dsh-client-locale`、`dsh-client-ui-primitives`、`dsh-client-ui-settings`、`dsh-client-ui-slots`、`dsh-client-ui-tool`、`dsh-credentials`、`dsh-llm`、`dsh-settings`、`dsh-tools` | `^0.2.0-rc.2` | `^0.3.0-rc.1` |
| `@deepseek-ai/cordis` | `~4.0.4` | `~4.2.0` |

`^0.3.0-rc.1` 刻意覆盖整条 0.3.x 线，而不是钉死 `0.3.0-rc.1`。钉死的话，下一个 `0.3.0-rc.2` 会再次拒绝本插件——那正是 0.6.12 要终结、本版本继续避免的重复故障。

`@deepseek-ai/cordis` 与 `react` 仍不属于 DSH peer，闸门永远不会检查它们；把 cordis 升到 `~4.2.0` 是为了与宿主实测的 4.2.0 对齐，方便在本仓库里 `pnpm install`。

## 手机工具调用桥

在手机 / phone-bridge 路径上，DSH 可能重放同一步的 tool result。若仍按 Cursor 的 `mcp.toolCallId` 当 DSH tool call id，并把已转发结果再 resume 回去，会出现无效 caller context 一类错误。本版本：

1. **发给 DSH 的 tool call id**一律本地 `crypto.randomUUID()`，不再复用 Cursor 的 `mcp.toolCallId` / `exec.execId`。
2. Cursor 侧 id 另存为 `cursorToolCallId`，只用于回写结果。
3. bridge 上增加 `forwarded` 集合；只有还有「未转发」的 tool result 时才 `canResume`。
4. 本轮没有待回复 MCP 时清空 `persisted.bridge`。

对应回归用例在 `tests/proto.test.mjs`：`a replayed tool result never resumes a finished round, and DSH call ids are minted locally`。

## 验证

- **单元测试**：针对本机 DSH 0.3.0-rc.1 宿主包线，105 个宿主侧测试全部通过（含上述 bridge 回归）。
- **组合结果**：把本构建以 `file:` 依赖装进 `web` profile 后，`dsh --profile web --dump-config` 中 `cursor-subscription` 出现一次；RPC `version` 回报 `0.7.0`（manifest 版本），`status` 显示已鉴权（勿打印凭据）。
- **闸门**：peer 已覆盖 `0.3.0-rc.1`；不再需要 `allow-version` 豁免即可加载。

## 安装或升级

```sh
dsh plugin --profile web add dsh-cursor-subscription@0.7.0
dsh plugin --profile web list dsh-cursor-subscription --depth 0
dsh --profile web --dump-config
```

之后请手动重启 DSH，并确认 **设置 -> Cursor** 显示 `v0.7.0`。

刚发布后若普通 `add` 装到旧版本，请显式指定 `@0.7.0`，或在 profile 的 `pnpm-workspace.yaml` 里按包名豁免 `dsh-cursor-subscription`（见 AGENTS.md）。

## 兼容性与已知事项

- 本构建声明的是 0.3.0-rc 线，**不再覆盖** DSH 0.2.x。若你仍在 0.2.0-rc 的 DSH 上，请留在 0.6.12：0.7.0 会被 0.2 组合结果拒绝，方式与 0.6.12 被 0.3 拒绝完全一样。
- 若不想改版本、只想对某一对具体版本放行，可以授予豁免——`dsh plugin --profile web allow-version dsh-cursor-subscription@<版本> --dsh-version <DSH版本> --accept-risk`。豁免在两端都是精确的：插件升级与 DSH 升级都不会继承它。
- 仓库的 `pnpm-workspace.yaml` 已把 0.3.0-rc.1 相关包列入 `minimumReleaseAgeExclude`，这样全新一次 `pnpm install` 能在它们仍处于 pnpm 24 小时发布年龄窗口内时解析到它们。
- 未新增 `engines.dsh`；兼容性仍只靠 `peerDependencies`。
