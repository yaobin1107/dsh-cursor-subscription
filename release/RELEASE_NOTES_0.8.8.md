# dsh-cursor-subscription v0.8.8

0.8.8 retargets the declared peer line to `0.3.0-rc.2`, renames the provider group to **Cursor**, makes the available-model set a multi-select in the settings page, removes the built-in fallback model list, and adds a native DSH Go panel. The account channel is now requested at apply time instead of being a static `inject` entry, so a profile without a web server can still load the Cursor provider.

## What this build declares

| Peer | Was (0.7.0) | Now |
|---|---|---|
| `@deepseek-ai/dsh-client-connection`, `dsh-client-locale`, `dsh-client-ui-primitives`, `dsh-client-ui-settings`, `dsh-client-ui-slots`, `dsh-client-ui-tool`, `dsh-credentials`, `dsh-llm`, `dsh-settings`, `dsh-tools` | `^0.3.0-rc.1` | `^0.3.0-rc.2` |
| `@deepseek-ai/cordis` | `~4.2.0` | `~4.2.0` (unchanged) |

`engines.dsh` is now stated explicitly as `^0.3.0-rc.2`, so the compatibility gate and the manifest agree.

## Available models are a multi-select

New config field `selectedModelIds: string[]`, default `[]`.

- **Empty means no restriction.** Every model the Cursor API returns stays available, so a stale or hand-edited selection can never leave the picker empty.
- **The settings page keeps showing everything.** `listModelsForRpc` is deliberately unfiltered — the page is where the selection is made, so it must offer every model the account can actually call. Only `listModels` (the chat picker) applies the filter.
- **An ID the API no longer returns stays visible and checked**, so a temporarily missing model is not silently dropped from the saved set.
- `settings/update` accepts six keys now; `selectedModelIds` is validated as an array of non-empty, whitespace-free IDs, max 200 chars, no duplicates.

The panel renders it as a checkbox list with **Select all** / **Clear**, and the section shows both the saved and the pending count. The section is scrollable (`width: max-content; min-width: 100%`) so a long model list does not squash the layout.

## No more built-in fallback list

`FALLBACK_MODELS` and the adapter's `fallbackModels` option are gone. The API is the only source of model entries: a failed or empty `GetUsableModels` now yields an empty list that both surfaces report as "no models" and an invitation to refresh. A hard-coded list would advertise IDs the account may not be able to call and would hide the fact that discovery failed.

## Provider group is named "Cursor"

`providerInfo` returns `{ id, name: "Cursor" }` instead of `"Cursor subscription"`, so the chat model picker groups the entries under a single short heading.

## Account channel mount

`inject` no longer declares `connection`:

```js
export const inject = ["llm", "credentials"];
```

`apply` requests the channel services on their own Context instead:

```js
ctx.inject(["connection", "webServer"], (webCtx) => { /* register | rpc.handle */ });
```

Cordis only starts that callback once both services exist, so a profile without a web server loads the Cursor provider and simply loses the account panel. A static `inject` entry would have gated the whole plugin on `connection` and reintroduced the `cannot get property "webServer" without inject` boot failure on DSH builds whose Connection plugin does not declare `webServer`.

The mount still prefers `connection.register(owner, channel, handler)` and falls back to `connection.rpc.handle`, passing the `{ authority: "loopback" }` route option only to a build whose declared arity still advertises it.

## Native DSH Go panel

`package.json` carries a `dshGo` block and the package ships `lib/phone.js`:

- Panel id `cursor-settings`, icon `globe`, placement `features` and `session.tab`.
- Capability `host-root`: on an App that supports it the panel also offers **Open web settings**, which hands off to the host's web settings page. Without `host-root` the button is absent and nothing else changes.
- Tap a model row to toggle it, **Select all** / **Clear**, then **Save models**. Edits are a draft until saved; the header shows the saved and pending counts.

## Languages

The panel contributes 12 languages: Simplified Chinese, English, Traditional Chinese, Japanese, Korean, Spanish, French, German, Russian, Brazilian Portuguese, Italian, and Arabic, and mirrors itself for RTL. `locale/zh.json` and `locale/en.json` are shipped as data; the other ten dictionaries live inline in `lib/client.js`. The keys are scanned statically by a test, so a dictionary that defines a key nothing reads fails the suite.

## Verification

- **Unit:** 106 host-side tests pass (`node --test tests/*.test.mjs`). The 0.7.0-era assertions were rewritten for the new behaviour: a failed discovery returns `[]`, `settings/update` round-trips `selectedModelIds`, and the `inject` contract now asserts that `connection` is an apply-time request rather than a static entry.
- **Composition:** with this tree as a `file:` dependency in the `web` profile, `dsh --profile web --dump-config` shows a single `cursor-subscription` row and no peer-compatibility warning.
- **Do not restart a live DSH without permission.**

## Install or upgrade

```sh
dsh plugin --profile web add dsh-cursor-subscription@0.8.8
dsh plugin --profile web list dsh-cursor-subscription --depth 0
dsh --profile web --dump-config
```

Restart DSH manually afterwards and check that **Settings -> Cursor** shows `v0.8.8`.

For a local checkout:

```sh
cd "%USERPROFILE%\.dsh\profiles\web"
pnpm add file:/path/to/dsh-cursor
```

and ensure `dsh-cursor-subscription` is listed under `dsh.profile.bundles`.

## Compatibility and known notes

- This build declares the 0.3.0-rc line from `rc.2` up. Stay on 0.7.0 for a DSH that only satisfies `0.3.0-rc.1`, on 0.6.12 for DSH 0.2.0-rc, and on 0.6.11 for DSH 0.1.x.
- To accept the risk for one exact pair without changing versions, grant an exemption — `dsh plugin --profile web allow-version dsh-cursor-subscription@<version> --dsh-version <dsh-version> --accept-risk`. An exemption is exact on both sides.
- An empty `selectedModelIds` is a valid configuration, not an unconfigured one. A missing chip on a loaded panel means the version request failed, not that the plugin is unloaded.
- Cursor's Agent protocol is undocumented and changes; a transport or `CURSOR_ERROR` failure on the chat path is expected to need a plugin update.
