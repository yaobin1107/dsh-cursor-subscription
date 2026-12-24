# dsh-cursor-subscription v0.8.9

0.8.9 fixes browser sign-in for accounts whose Cursor / Grok Build login returns the newer xAI-style token payload. Earlier builds recognized only the legacy `accessToken` / `refreshToken` pair. On those accounts the browser could reach the completed sign-in page while the plugin reported the generic "Sign-in failed" message and persisted nothing.

## Dual token formats

`credentialFromTokenResponse()` now accepts both shapes returned by `/auth/poll` and the refresh endpoint:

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

- The legacy shape keeps producing `{ type, access, refresh, expires }`.
- The xAI shape is stored as `{ type, access, refresh, expires, format: "xai", issuer }`; its expiry is normalized from epoch seconds, milliseconds, microseconds, or nanoseconds to milliseconds.
- An empty legacy `refreshToken` string is accepted, matching the Cursor CLI SDK parser.
- A response missing required fields is rejected with the list of field **names** it contained. Token values are never written to logs or error messages.

## Resilient login polling

- The PKCE browser URL and `GET /auth/poll?uuid=…&verifier=…` request are unchanged; polling now also sends `content-type: application/json`.
- `404` still means "waiting for the browser". Its backoff grows by 1.2× up to 10 seconds.
- Network errors and non-404 HTTP responses are retried, and the login fails only after three consecutive failures. Any successful poll resets the counter.
- An unrecognized successful payload still fails immediately, because retrying a stable schema mismatch only wastes the login attempt. The error detail now reports the HTTP status or the safe field-name list, so the settings page no longer shows only the generic failure line.

## Refresh compatibility

- Refresh responses are parsed by the same dual-format parser.
- If the refresh endpoint rotates only the access token and omits `refreshToken`, the existing refresh token is kept.
- When a credential is stored in xAI format, a partial rotation preserves its `format` and `issuer` metadata.

## Tests and verification

- Added `tests/auth-grok.test.mjs` with 12 regression tests covering: epoch-unit normalization, both token shapes, incomplete payloads, credential-store round trips, a full `login()` that sees `404 → 503 → 200 xai*`, transient network retries, unsupported-payload diagnostics without secret leakage, partial rotation, and xAI-shaped refresh responses.
- Full suite: **118 tests passed, 0 failed** across all eight test files.
- Packed as `dsh-cursor-subscription-0.8.9.tgz` (85,307 bytes); installed successfully into the `web` profile. `dsh plugin --profile web list dsh-cursor-subscription --depth 0` reports `0.8.9`, and `dsh --profile web --dump-config` contains the `cursor-subscription` entry.

## Upgrade

```sh
dsh plugin --profile web add file:/path/to/dsh-cursor-subscription-0.8.9.tgz
dsh plugin --profile web list dsh-cursor-subscription --depth 0
dsh --profile web --dump-config
```

Restart DSH manually after installing, then use **Settings → Cursor subscription → Browser sign-in** again. The install operation does not restart a running DSH process.

## Compatibility and known notes

- Peer declarations are unchanged from 0.8.8: the 0.3.0-rc line from `rc.2` up. Stay on 0.7.0 for a DSH that only satisfies `0.3.0-rc.1`, on 0.6.12 for DSH 0.2.0-rc, and on 0.6.11 for DSH 0.1.x.
- Login and refresh were verified with unit tests using deterministic mocked HTTP responses. A live end-to-end browser sign-in with the new build and issuer-specific xAI token renewal were not exercised during this release; the refresh request still targets Cursor's `/auth/exchange_user_api_key`, and a server-side change there would need a follow-up.
- Cursor's Agent protocol is undocumented and changes; a transport or `CURSOR_ERROR` failure on the chat path is still expected to need a plugin update.
