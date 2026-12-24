/**
 * Regression tests for the browser sign-in path on accounts migrated to the
 * Grok Build / xAI token format. Cursor's poll response may carry either the
 * legacy accessToken/refreshToken pair or the xai* fields; both must survive
 * validation, persistence, and reload.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	CursorAuthService,
	CursorCredentialStore,
	CREDENTIAL_REF,
	credentialFromTokenResponse,
	normalizeExpiresAt,
} from "../lib/index.js";

function memoryCredentials() {
	let stored;
	return {
		credentials: {
			resolve: async () => (stored === undefined ? undefined : { value: stored }),
			set: async (_ref, value) => {
				stored = value;
			},
			unset: async () => {
				stored = undefined;
			},
		},
		raw: () => stored,
	};
}

function jwt(exp) {
	const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url");
	const payload = Buffer.from(JSON.stringify({ sub: "user_1", exp })).toString("base64url");
	return `${header}.${payload}.signature`;
}

function reply(status, body) {
	return {
		ok: status >= 200 && status < 300,
		status,
		text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
		json: async () => (typeof body === "string" ? JSON.parse(body) : body),
	};
}

function recordingLogger(logs) {
	const format = (args) => {
		let index = 1;
		return String(args[0]).replace(/%[sd]/g, () => String(args[index++])) + (index < args.length ? ` ${args.slice(index).join(" ")}` : "");
	};
	return {
		info: (...args) => logs.push(format(args)),
		warn: (...args) => logs.push(format(args)),
		error: (...args) => logs.push(format(args)),
	};
}

const XAI_RESPONSE = {
	xaiAccessToken: "xai-access-token-for-test",
	xaiRefreshToken: "xai-refresh-token-for-test",
	xaiAccessTokenExpiresAt: 1900000000000,
	xaiIssuer: "https://issuer.example.test",
};

test("normalizeExpiresAt understands epoch seconds, milliseconds, microseconds, and nanoseconds", () => {
	assert.equal(normalizeExpiresAt(1900000000), 1900000000000);
	assert.equal(normalizeExpiresAt(1900000000000), 1900000000000);
	assert.equal(normalizeExpiresAt(1900000000000000), 1900000000000);
	assert.equal(normalizeExpiresAt(1900000000000000000), 1900000000000);
	assert.equal(normalizeExpiresAt(0), undefined);
	assert.equal(normalizeExpiresAt(-1), undefined);
	assert.equal(normalizeExpiresAt("1900000000"), undefined);
});

test("credentialFromTokenResponse reads the legacy accessToken/refreshToken shape", () => {
	const access = jwt(2000000000);
	const credential = credentialFromTokenResponse({ accessToken: access, refreshToken: "refresh" }, () => 0);
	assert.deepEqual(credential, {
		type: "oauth",
		access,
		refresh: "refresh",
		expires: 2000000000 * 1000,
	});
	// The Cursor SDK accepts an empty refresh string from the poll response.
	const emptyRefresh = credentialFromTokenResponse({ accessToken: access, refreshToken: "" }, () => 0);
	assert.equal(emptyRefresh.refresh, "");
});

test("credentialFromTokenResponse reads the xai token shape returned after Grok Build sign-in", () => {
	const credential = credentialFromTokenResponse(XAI_RESPONSE, () => 0);
	assert.deepEqual(credential, {
		type: "oauth",
		access: "xai-access-token-for-test",
		refresh: "xai-refresh-token-for-test",
		expires: 1900000000000,
		format: "xai",
		issuer: "https://issuer.example.test",
	});
});

test("credentialFromTokenResponse rejects incomplete or malformed token responses", () => {
	assert.equal(credentialFromTokenResponse(undefined), undefined);
	assert.equal(credentialFromTokenResponse(null), undefined);
	assert.equal(credentialFromTokenResponse({}), undefined);
	assert.equal(credentialFromTokenResponse({ accessToken: "a" }), undefined);
	// An xAI response without its issuer or expiry cannot be renewed safely.
	assert.equal(credentialFromTokenResponse({ ...XAI_RESPONSE, xaiIssuer: "" }), undefined);
	assert.equal(credentialFromTokenResponse({ ...XAI_RESPONSE, xaiAccessTokenExpiresAt: 0 }), undefined);
	assert.equal(credentialFromTokenResponse({ ...XAI_RESPONSE, xaiRefreshToken: "" }), undefined);
});

test("credential store persists and reloads an xAI credential without dropping its provider metadata", async () => {
	const { credentials } = memoryCredentials();
	const store = new CursorCredentialStore(credentials, CREDENTIAL_REF);
	const written = await store.modify(() => credentialFromTokenResponse(XAI_RESPONSE, () => 0));
	assert.equal(written.access, XAI_RESPONSE.xaiAccessToken);
	assert.equal(written.refresh, XAI_RESPONSE.xaiRefreshToken);
	assert.equal(written.format, "xai");
	const readBack = await store.read();
	assert.deepEqual(readBack, written);
	assert.equal(readBack.issuer, XAI_RESPONSE.xaiIssuer);
	assert.equal(readBack.expires, 1900000000000);
});

test("credential store still accepts the legacy shape with an empty refresh string", async () => {
	const { credentials } = memoryCredentials();
	const store = new CursorCredentialStore(credentials, CREDENTIAL_REF);
	const access = jwt(2000000000);
	const written = await store.modify(() => credentialFromTokenResponse({ accessToken: access, refreshToken: "" }, () => 0));
	assert.equal(written.refresh, "");
	assert.equal((await store.read()).access, access);
});

test("login() completes when polling first returns 404, then a transient error, then an xAI token response", async () => {
	const { credentials, raw } = memoryCredentials();
	const store = new CursorCredentialStore(credentials, CREDENTIAL_REF);
	const calls = [];
	const sleeps = [];
	const logs = [];
	const queue = [
		reply(404, "Not found"),
		reply(503, "upstream temporarily unavailable"),
		reply(200, XAI_RESPONSE),
	];
	const auth = new CursorAuthService(store, {
		now: () => 1_000_000,
		sleep: async (ms) => {
			sleeps.push(ms);
		},
		logger: recordingLogger(logs),
		fetch: async (url, init) => {
			calls.push({ url, init });
			return queue.shift();
		},
	});
	let event;
	const controller = new AbortController();
	await auth.login({
		interaction: {
			notify: (value) => {
				event = value;
			},
			prompt: async () => "",
			signal: controller.signal,
		},
		signal: controller.signal,
	});

	// The browser URL stays the official cursor.com PKCE URL.
	assert.equal(event.type, "auth_url");
	const loginUrl = new URL(event.url);
	assert.equal(loginUrl.origin, "https://cursor.com");
	assert.equal(loginUrl.pathname, "/loginDeepControl");
	assert.equal(loginUrl.searchParams.get("mode"), "login");
	assert.equal(loginUrl.searchParams.get("redirectTarget"), "cli");
	const uuid = loginUrl.searchParams.get("uuid");
	assert.match(uuid, /^[0-9a-f-]{36}$/);

	// Each poll is a GET carrying the same uuid and the PKCE verifier whose
	// SHA-256 challenge was shown to the browser.
	assert.equal(calls.length, 3);
	for (const call of calls) {
		const url = new URL(call.url);
		assert.equal(url.origin, "https://api2.cursor.sh");
		assert.equal(url.pathname, "/auth/poll");
		assert.equal(url.searchParams.get("uuid"), uuid);
		const verifier = url.searchParams.get("verifier");
		const challenge = createHash("sha256").update(verifier).digest("base64url");
		assert.equal(challenge, loginUrl.searchParams.get("challenge"));
		assert.equal(call.init.headers["content-type"], "application/json");
		assert.equal(call.init.headers.accept, "application/json");
	}
	// Backoff happened for the two pending/transient polls; attempt 3 succeeded.
	assert.equal(sleeps.length, 3);
	assert.ok(sleeps[1] > sleeps[0]);
	assert.ok(sleeps[2] > sleeps[1]);

	// The xAI fields were converted into the stored credential.
	const credential = await store.read();
	assert.equal(credential.access, XAI_RESPONSE.xaiAccessToken);
	assert.equal(credential.refresh, XAI_RESPONSE.xaiRefreshToken);
	assert.equal(credential.expires, 1900000000000);
	assert.equal(credential.format, "xai");
	assert.equal(credential.issuer, XAI_RESPONSE.xaiIssuer);
	assert.equal(raw().includes("xai-access-token-for-test"), true);
	const status = await auth.status();
	assert.deepEqual(status, { authenticated: true, provider: "cursor-subscription", type: "oauth", expiresAt: 1900000000000 });
	// Logs never carry token values.
	assert.doesNotMatch(logs.join("\n"), /xai-access-token-for-test|xai-refresh-token-for-test/);
});

test("login() retries a non-404 poll error and gives up only after three consecutive failures", async () => {
	const { credentials, raw } = memoryCredentials();
	const store = new CursorCredentialStore(credentials, CREDENTIAL_REF);
	let calls = 0;
	const auth = new CursorAuthService(store, {
		now: () => 0,
		sleep: async () => {},
		fetch: async () => {
			calls++;
			return reply(502, "bad gateway");
		},
	});
	await assert.rejects(
		auth.login({
			interaction: { notify: () => {}, prompt: async () => "" },
			signal: new AbortController().signal,
		}),
		/Cursor login poll failed \(HTTP 502\)/,
	);
	assert.equal(calls, 3);
	assert.equal(raw(), undefined);
});

test("login() retries a network error and still completes on the next successful poll", async () => {
	const { credentials } = memoryCredentials();
	const store = new CursorCredentialStore(credentials, CREDENTIAL_REF);
	const responses = [
		() => {
			throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
		},
		() => {
			throw Object.assign(new Error("connect timed out"), { code: "ETIMEDOUT" });
		},
		() => reply(200, { accessToken: jwt(2000000000), refreshToken: "refresh-after-retry" }),
	];
	const auth = new CursorAuthService(store, {
		now: () => 0,
		sleep: async () => {},
		fetch: async () => responses.shift()(),
	});
	await auth.login({
		interaction: { notify: () => {}, prompt: async () => "" },
		signal: new AbortController().signal,
	});
	const credential = await store.read();
	assert.equal(credential.refresh, "refresh-after-retry");
	assert.equal(credential.expires, 2000000000 * 1000);
});

test("login() reports unknown successful-payload fields without leaking their values", async () => {
	const { credentials, raw } = memoryCredentials();
	const store = new CursorCredentialStore(credentials, CREDENTIAL_REF);
	const logs = [];
	const auth = new CursorAuthService(store, {
		now: () => 0,
		sleep: async () => {},
		logger: recordingLogger(logs),
		fetch: async () => reply(200, { accessToken: "", refreshToken: "", futureCredentialBlob: "TOP-SECRET-VALUE" }),
	});
	await assert.rejects(
		auth.login({
			interaction: { notify: () => {}, prompt: async () => "" },
			signal: new AbortController().signal,
		}),
		/Cursor login returned an unsupported token response \(fields: accessToken, refreshToken, futureCredentialBlob\)/,
	);
	assert.equal(raw(), undefined);
	const text = logs.join("\n");
	assert.match(text, /keys: accessToken, refreshToken, futureCredentialBlob/);
	assert.doesNotMatch(text, /TOP-SECRET-VALUE/);
});

test("refresh() keeps the previous refresh token when the response rotates only the access token", async () => {
	const { credentials } = memoryCredentials();
	const store = new CursorCredentialStore(credentials, CREDENTIAL_REF);
	const oldAccess = jwt(2000000000);
	await store.modify(() => ({ type: "oauth", access: oldAccess, refresh: "old-refresh", expires: 1 }));
	const newAccess = jwt(2100000000);
	let request;
	const auth = new CursorAuthService(store, {
		now: () => 0,
		fetch: async (url, init) => {
			request = { url, init };
			return reply(200, { accessToken: newAccess });
		},
	});
	const refreshed = await auth.refresh({ type: "oauth", access: oldAccess, refresh: "old-refresh", expires: 1 });
	assert.equal(request.url, "https://api2.cursor.sh/auth/exchange_user_api_key");
	assert.equal(request.init.headers.authorization, "Bearer old-refresh");
	assert.equal(refreshed.access, newAccess);
	assert.equal(refreshed.refresh, "old-refresh");
	assert.equal(refreshed.expires, 2100000000 * 1000);
	assert.equal((await store.read()).access, newAccess);
});

test("refresh() also accepts an xAI-shaped response", async () => {
	const { credentials } = memoryCredentials();
	const store = new CursorCredentialStore(credentials, CREDENTIAL_REF);
	const current = { type: "oauth", access: "old-xai-access", refresh: "old-xai-refresh", expires: 1, format: "xai", issuer: "https://issuer.example.test" };
	await store.modify(() => current);
	const rotated = { ...XAI_RESPONSE, xaiAccessToken: "new-xai-access", xaiRefreshToken: "new-xai-refresh", xaiAccessTokenExpiresAt: 1950000000000 };
	const auth = new CursorAuthService(store, {
		now: () => 0,
		fetch: async () => reply(200, rotated),
	});
	const refreshed = await auth.refresh(current);
	assert.equal(refreshed.access, "new-xai-access");
	assert.equal(refreshed.refresh, "new-xai-refresh");
	assert.equal(refreshed.expires, 1950000000000);
	assert.equal(refreshed.format, "xai");
	assert.equal(refreshed.issuer, "https://issuer.example.test");
	assert.equal((await store.read()).refresh, "new-xai-refresh");
});
