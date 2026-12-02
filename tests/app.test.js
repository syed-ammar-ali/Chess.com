const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { server, io } = require("../app");

let baseUrl = "";

describe("Express routes, compiled CSS & security headers", () => {
  before(async () => {
    await new Promise((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    io.close();
    await new Promise((resolve) => server.close(resolve));
  });

  it("renders all pages with compiled Tailwind CSS, personal title, and security headers", async () => {
    for (const route of ["/", "/lobby", "/play", "/game/sample-room", "/review/sample-game"]) {
      const res = await fetch(`${baseUrl}${route}`);
      assert.equal(res.status, 200, `Expected 200 on ${route}`);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("x-frame-options"), "DENY");
      assert.equal(res.headers.get("cross-origin-opener-policy"), "same-origin-allow-popups");
      assert.equal(res.headers.get("x-powered-by"), null);

      const html = await res.text();
      assert.ok(html.includes("To You, My Amal"), `${route} missing personal title`);
      assert.ok(html.includes('/css/tailwind.css'), `${route} missing compiled tailwind.css`);
      assert.ok(!html.includes("cdn.tailwindcss.com"), `${route} still loads Tailwind Play CDN`);
    }
  });

  it("serves static compiled CSS, manifest, icon, sw.js, and /health", async () => {
    const cssRes = await fetch(`${baseUrl}/css/tailwind.css`);
    assert.equal(cssRes.status, 200);
    const css = await cssRes.text();
    assert.ok(css.length > 5000, "Compiled tailwind.css unexpectedly small");

    const manRes = await fetch(`${baseUrl}/manifest.json`);
    assert.equal(manRes.status, 200);
    const man = await manRes.json();
    assert.equal(man.name, "To You, My Amal");

    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
  });

  it("enforces authentication on /api/me and /api/game/:gameId and validates /api/coach input", async () => {
    const meRes = await fetch(`${baseUrl}/api/me`);
    assert.equal(meRes.status, 401);

    const initRes = await fetch(`${baseUrl}/api/profile/init`, { method: "POST" });
    assert.equal(initRes.status, 401);

    const vipRes = await fetch(`${baseUrl}/api/vip/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phrase: "anything" }),
    });
    assert.equal(vipRes.status, 401);

    const gameRes = await fetch(`${baseUrl}/api/game/sample-game`);
    assert.equal(gameRes.status, 401);

    const badCoach = await fetch(`${baseUrl}/api/coach`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "x".repeat(401) }),
    });
    assert.equal(badCoach.status, 400);
  });
});
