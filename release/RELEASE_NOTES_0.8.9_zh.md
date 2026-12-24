# dsh-cursor-subscription v0.8.9

0.8.9 修复了浏览器登录在新版令牌格式下被误报为失败的问题。部分已迁移到 Grok Build 的 Cursor 账户在完成授权后，`/auth/poll` 返回的是 xAI 风格字段，而 0.8.8 及更早版本只识别旧式 `accessToken` / `refreshToken`，于是浏览器显示“一切就绪”，插件却提示“登录失败，请重试。”，凭证也没有写入。

## 同时支持两种令牌格式

`credentialFromTokenResponse()` 现在同时解析 `/auth/poll` 与刷新接口返回的两种结构：

```json
{ "accessToken": "…", "refreshToken": "…" }
```

```json
{
  "xaiAccessToken": "…",
  "xaiRefreshToken": "…",
  "xaiAccessTokenExpiresAt": 1900000000000,
  "xaiIssuer": "…"
}
```

- 旧格式继续保存为 `{ type, access, refresh, expires }`。
- 新格式保存为 `{ type, access, refresh, expires, format: "xai", issuer }`；`xaiAccessTokenExpiresAt` 会自动识别秒、毫秒、微秒、纳秒并统一为毫秒。
- 旧格式允许 `refreshToken` 为空字符串，与 Cursor CLI SDK 的解析规则一致。
- 缺少必需字段的响应会被拒绝，报错只包含响应里的字段**名称**；日志与错误信息都不会写入令牌值。

## 更稳健的登录轮询

- PKCE 登录地址与 `GET /auth/poll?uuid=…&verifier=…` 保持不变，补上 `content-type: application/json`。
- `404` 仍表示“等待浏览器授权”，退避间隔每次乘 1.2，上限 10 秒。
- 网络异常和非 404 的 HTTP 响应会重试，连续失败 3 次才判定登录失败；任意一次成功轮询都会清零计数。
- 成功响应但字段无法识别时仍立即失败（稳定不兼容，继续重试只会浪费时间）；设置页第二行现在会显示实际 HTTP 状态或不含敏感值的字段名列表，不再只有通用失败文案。
- 对不支持的新字段只记录名称，绝不记录值。

## 刷新兼容

- 刷新响应使用同一套双格式解析。
- 刷新接口只轮换访问令牌、不返回新 `refreshToken` 时，保留原有刷新令牌。
- xAI 格式的凭证遇到只轮换访问令牌的响应时，保留 `format: "xai"` 与 `issuer` 元数据。

## 测试与验证

- 新增 `tests/auth-grok.test.mjs`，共 12 个回归测试：时间单位归一化、两种令牌格式、不完整响应、凭证存储往返、`login()` 经历 `404 → 503 → 200 xai*`、网络错误重试、未知字段报错不泄露令牌、部分轮换保留 refresh token、xAI 形状的刷新响应。
- 全量测试：**118 项通过，0 项失败**，覆盖全部 8 个测试文件。
- 已打包 `dsh-cursor-subscription-0.8.9.tgz`（85,307 字节）并安装进 `web` profile；`dsh plugin --profile web list dsh-cursor-subscription --depth 0` 显示 `0.8.9`，`dsh --profile web --dump-config` 中 `cursor-subscription` 条目正常出现。

## 安装或升级

```sh
dsh plugin --profile web add file:/path/to/dsh-cursor-subscription-0.8.9.tgz
dsh plugin --profile web list dsh-cursor-subscription --depth 0
dsh --profile web --dump-config
```

安装后请手动重启 DSH，再在 **设置 → Cursor 订阅 → 浏览器登录** 重新授权一次。安装操作不会重启正在运行的 DSH。

## 兼容性与已知事项

- peer 声明与 0.8.8 相同：从 `0.3.0-rc.2` 起覆盖 0.3.0-rc 线。只满足 `0.3.0-rc.1` 的 DSH 请留在 0.7.0，DSH 0.2.0-rc 请留在 0.6.12，DSH 0.1.x 请留在 0.6.11。
- 本次登录与刷新通过确定性的模拟 HTTP 响应做单元测试验证；升级后的真实账号端到端浏览器登录、以及 xAI 发行方专属的令牌续期端点未在本次发布中实测。刷新请求目前仍发往 Cursor 的 `/auth/exchange_user_api_key`，若服务端后续调整该接口，需要再跟进适配。
- Cursor 的 Agent 协议未公开且会变化；聊天路径上的传输错误或 `CURSOR_ERROR` 仍可能需要更新插件。
