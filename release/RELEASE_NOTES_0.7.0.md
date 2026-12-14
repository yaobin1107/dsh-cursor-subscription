# dsh-cursor-subscription v0.7.0

DSH 0.3.0-rc.1 refuses 0.6.12 the same way 0.2.0-rc.2 refused 0.6.11: the version-compatibility gate compares every `@deepseek-ai/dsh-*` peer range against the running runtime, and `^0.2.0-rc.2` does not satisfy `0.3.0-rc.1`. This release retargets the declared line, and also hardens the phone tool-call bridge so a replayed tool result cannot resume a finished round under a stale Cursor id.

## What this build declares

| Peer | Was (0.6.12) | Now |
|---|---|---|
| `@deepseek-ai/dsh-client-connection`, `dsh-client-locale`, `dsh-client-ui-primitives`, `dsh-client-ui-settings`, `dsh-client-ui-slots`, `dsh-client-ui-tool`, `dsh-credentials`, `dsh-llm`, `dsh-settings`, `dsh-tools` | `^0.2.0-rc.2` | `^0.3.0-rc.1` |
| `@deepseek-ai/cordis` | `~4.0.4` | `~4.2.0` |

`^0.3.0-rc.1` covers the whole 0.3.x line rather than pinning `0.3.0-rc.1`, so the next `0.3.0-rc.2` does not refuse this plugin again for the same reason.

`@deepseek-ai/cordis` and `react` are still not inspected by the DSH gate; cordis is bumped because the 0.3 host ships `4.2.0` and a fresh `pnpm install` in this repo should resolve against that line.

## Phone tool-call bridge

Three related fixes in `lib/index.js`:

1. **Mint local DSH tool call ids.** Outgoing tool calls no longer reuse Cursor's `mcp.toolCallId` / `exec.execId` as the DSH id. Each call gets a fresh `crypto.randomUUID()`; the Cursor-side id is kept separately as `cursorToolCallId` for writing results back. Reusing Cursor ids on the phone bridge produced `-32602 Invalid phone caller context` when a replayed step looked like the old call.
2. **Track forwarded results.** After a tool continuation is written to Cursor, the live bridge records that `toolCallId` in a `forwarded` set.
3. **Resume only unforwarded results.** `canResume` now requires at least one tool result that is not already in `forwarded`. A DSH replay of an already-consumed round no longer resumes a finished Cursor stream. When there is no pending MCP left, `persisted.bridge` is cleared.

A regression test covers both the local id minting and the "replayed result must not resume" rule.

## Verification

- **Unit:** 105 host-side tests pass against the 0.3.0-rc.1 package line (104 from 0.6.12 plus the new tool-bridge regression).
- **Composition:** with this tree as a `file:` dependency in the `web` profile, `dsh --profile web --dump-config` shows a single `cursor-subscription` row and no peer-compatibility warning.
- **Live RPC (existing session):** `version` reports `0.7.0` once the profile picks up this tree; `status` remains authenticated when Cursor OAuth is already present. Do not restart a live DSH without permission.

## Install or upgrade

```sh
dsh plugin --profile web add dsh-cursor-subscription@0.7.0
dsh plugin --profile web list dsh-cursor-subscription --depth 0
dsh --profile web --dump-config
```

Restart DSH manually afterwards and check that **Settings -> Cursor** shows `v0.7.0`.

For a local checkout:

```sh
cd "%USERPROFILE%\.dsh\profiles\web"
pnpm add file:/path/to/dsh-cursor
```

and ensure `dsh-cursor-subscription` is listed under `dsh.profile.bundles`.

## Compatibility and known notes

- This build declares the 0.3.0-rc line and no longer covers DSH 0.2.x or 0.1.x. Stay on 0.6.12 for DSH 0.2.0-rc, and on 0.6.11 for DSH 0.1.x.
- To accept the risk for one exact pair without changing versions, grant an exemption — `dsh plugin --profile web allow-version dsh-cursor-subscription@<version> --dsh-version <dsh-version> --accept-risk`. An exemption is exact on both sides.
- The repository's `pnpm-workspace.yaml` lists the 0.3.0-rc.1 packages (and matching cosmokit / schemastery pins used by the host) in `minimumReleaseAgeExclude`, so a fresh `pnpm install` can resolve them inside pnpm's 24-hour release-age window.
- Provider chat behaviour outside the tool-bridge edge cases above is unchanged from v0.6.12.
