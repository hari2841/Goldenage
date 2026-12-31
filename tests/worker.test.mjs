import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/worker.js";

const secret = "test-only-session-secret-with-at-least-32-bytes";
const env = {
  ADMIN_GITHUB_ID: "123456",
  SESSION_SECRET: secret,
  ASSETS: {
    fetch: async () => new Response("library shell", { status: 200 }),
  },
};

async function adminCookie(id = env.ADMIN_GITHUB_ID, expires = Math.floor(Date.now() / 1000) + 3600) {
  const payload = btoa(JSON.stringify({ id, exp: expires }))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  const encodedSignature = btoa(String.fromCharCode(...signature)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  return `__Host-admin_session=${payload}.${encodedSignature}`;
}

test("admin pages redirect unauthenticated visitors to the separate login page", async () => {
  const response = await worker.fetch(new Request("https://library.example/admin/dashboard"), env);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://library.example/admin/login");
});

test("the admin login page is available without an administrator session", async () => {
  const response = await worker.fetch(new Request("https://library.example/admin/login"), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "library shell");
});

test("public assets are served with the security policy headers", async () => {
  const response = await worker.fetch(new Request("https://library.example/"), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("administrator APIs reject unauthenticated requests", async () => {
  const response = await worker.fetch(new Request("https://library.example/api/admin/overview"), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Administrator sign-in required." });
});

test("administrator mutations reject cross-origin requests even with a valid session", async () => {
  const cookie = await adminCookie();
  const response = await worker.fetch(new Request("https://library.example/api/admin/books", {
    method: "POST",
    headers: { Cookie: cookie, Origin: "https://attacker.example" },
  }), env);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "Cross-origin requests are not allowed." });
});

test("a valid ID-bound session can open the admin dashboard", async () => {
  const cookie = await adminCookie();
  const response = await worker.fetch(new Request("https://library.example/admin/dashboard", {
    headers: { Cookie: cookie },
  }), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "library shell");
});

test("a signed session for another GitHub ID cannot open the admin dashboard", async () => {
  const cookie = await adminCookie("654321");
  const response = await worker.fetch(new Request("https://library.example/admin/dashboard", {
    headers: { Cookie: cookie },
  }), env);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://library.example/admin/login");
});

test("malformed and expired administrator sessions are rejected", async () => {
  const malformed = await worker.fetch(new Request("https://library.example/api/admin/overview", {
    headers: { Cookie: "__Host-admin_session=not-a-valid-token" },
  }), env);
  assert.equal(malformed.status, 401);

  const expired = await adminCookie(env.ADMIN_GITHUB_ID, 1);
  const response = await worker.fetch(new Request("https://library.example/api/admin/overview", {
    headers: { Cookie: expired },
  }), env);
  assert.equal(response.status, 401);
});

test("GitHub OAuth begins with a state cookie and the configured callback", async () => {
  const oauthEnv = { ...env, GITHUB_CLIENT_ID: "client-id", GITHUB_CLIENT_SECRET: "client-secret" };
  const response = await worker.fetch(new Request("https://library.example/api/auth/github"), oauthEnv);
  const authorizationUrl = new URL(response.headers.get("location"));
  assert.equal(response.status, 302);
  assert.equal(authorizationUrl.origin, "https://github.com");
  assert.equal(authorizationUrl.searchParams.get("redirect_uri"), "https://library.example/api/auth/callback");
  assert.match(response.headers.get("set-cookie"), /oauth_state=/);
});

test("GitHub OAuth rejects an email match when the GitHub ID does not match", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.hostname === "github.com") return Response.json({ access_token: "temporary-token" });
    if (url.pathname === "/user") return Response.json({ id: 654321 });
    return Response.json([{ email: "hari2841@gmail.com", verified: true }]);
  };
  try {
    const response = await worker.fetch(new Request(
      "https://library.example/api/auth/callback?code=temporary&state=csrf-state",
      { headers: { Cookie: "oauth_state=csrf-state" } },
    ), { ...env, GITHUB_CLIENT_ID: "client-id", GITHUB_CLIENT_SECRET: "client-secret" });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "This GitHub account is not authorized." });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GitHub OAuth issues a session only for the configured ID and verified email", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.hostname === "github.com") return Response.json({ access_token: "temporary-token" });
    if (url.pathname === "/user") return Response.json({ id: Number(env.ADMIN_GITHUB_ID) });
    return Response.json([{ email: "hari2841@gmail.com", verified: true }]);
  };
  try {
    const response = await worker.fetch(new Request(
      "https://library.example/api/auth/callback?code=temporary&state=csrf-state",
      { headers: { Cookie: "oauth_state=csrf-state" } },
    ), { ...env, GITHUB_CLIENT_ID: "client-id", GITHUB_CLIENT_SECRET: "client-secret" });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "https://library.example/admin/dashboard");
    assert.ok(response.headers.getSetCookie().some((value) => value.startsWith("__Host-admin_session=")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
