// Browser journeys. BASE_URL targets a deployment; otherwise a private laptop server is started.
const { test, before, after } = require("node:test"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  fs = require("node:fs");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:3200",
  file = `/tmp/e2e-${process.pid}.sqlite`,
  tag = Date.now().toString(36);
let browser, kid;
const word = (r) => process.env[r.toUpperCase() + "_PASSWORD"] || r + "-local";
before(async () => {
  if (!process.env.BASE_URL) {
    kid = spawn("node", ["dist/main.js"], {
      env: { ...process.env, PORT: 3200, DB_FILE: file },
      stdio: "ignore",
    });
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(base + "/health")).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  browser = await chromium.launch();
  fs.mkdirSync("evidence/screens", { recursive: true });
});
after(async () => {
  await browser?.close();
  kid?.kill();
  fs.rmSync(file, { force: true });
});
async function desk(
  role,
  dive,
  size = { width: 1366, height: 900 },
  extra = "",
) {
  const ctx = await browser.newContext({
      viewport: size,
      deviceScaleFactor: 2,
    }),
    p = await ctx.newPage();
  p.setDefaultTimeout(9000);
  p.errors = [];
  p.on("pageerror", (e) => p.errors.push(e.message));
  await p.goto(`${base}/#/dive/${dive}/contacts${extra}`);
  await p.selectOption("select[name=name]", role);
  await p.fill("input[name=password]", word(role));
  await p.click("text=Sign in");
  await p.waitForSelector("[data-testid=status]");
  return p;
}
const at = (p, v) =>
  p.waitForFunction(
    (n) =>
      new RegExp(`v${n}\\b`).test(
        document.querySelector("[data-testid=status]")?.textContent || "",
      ),
    v,
  );
const click = async (p, name) => {
  await p.getByRole("button", { name, exact: true }).click();
  await p
    .getByRole("button", {
      name: "Commit " + name[0].toLowerCase() + name.slice(1),
    })
    .click();
};
const wide = (p) =>
  p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
test(
  "three roles fly the drift log to publication and trace a claim",
  { timeout: 90000 },
  async () => {
    const dive = "e2e-" + tag,
      pilot = await desk("pilot", dive),
      relay = await desk("relay", dive, { width: 390, height: 844 }),
      sci = await desk("scientist", dive);
    let v = 0;
    for (const c of require("../data/drift.json")) {
      const p =
        c.action === "resolve" ? relay : c.action === "publish" ? sci : pilot;
      await at(p, v);
      if (v === 3)
        await pilot.screenshot({
          path: "evidence/screens/desk-1366.png",
          fullPage: true,
        });
      if (v === 6)
        await relay.screenshot({
          path: "evidence/screens/relay-390.png",
          fullPage: true,
        });
      await click(
        p,
        c.action === "send"
          ? "Send " + c.packet
          : c.action === "resolve"
            ? "Report " + c.outcome
            : c.action === "launch"
              ? "Launch"
              : c.action === "wait"
                ? "Wait"
                : "Publish",
      );
      await at(p, ++v);
    }
    assert.ok((await wide(relay)) <= 0 && (await wide(pilot)) <= 0);
    await sci.getByRole("link", { name: "Statement" }).click();
    const text = await sci.locator("article").innerText();
    for (const k of [
      "Delayed",
      "107",
      "11488.47",
      "decision v2",
      "not evidence of an intelligent source",
    ])
      assert.ok(text.includes(k), k);
    await sci.screenshot({
      path: "evidence/screens/statement.png",
      fullPage: true,
    });
    await sci
      .getByRole("link", { name: "decision v2", exact: true })
      .first()
      .click();
    await sci
      .locator("[data-testid=snapshot]", { hasText: "v2: InTransit" })
      .waitFor();
    await sci.waitForSelector("text=Was it a sound decision?");
    await sci.screenshot({
      path: "evidence/screens/journal.png",
      fullPage: true,
    });
    await at(pilot, 20);
    for (const p of [pilot, relay, sci]) assert.deepEqual(p.errors, []);
  },
);
test(
  "a lost answer is recovered without paying twice",
  { timeout: 40000 },
  async () => {
    const p = await desk("pilot", "drop-" + tag);
    await click(p, "Launch");
    await at(p, 1);
    let dropped = 0;
    await p.route("**/api/dive/drop-*", async (r) => {
      if (r.request().method() === "POST" && !dropped++) {
        await r.fetch();
        return r.abort();
      }
      return r.continue();
    });
    await click(p, "Send TX");
    await p.waitForSelector("text=No answer for Send TX");
    await p.screenshot({ path: "evidence/screens/recovery.png" });
    await p.reload();
    await p
      .getByRole("button", { name: "Check with the same command" })
      .click();
    await p.waitForSelector("text=Send TX accepted as version 2");
    assert.match(
      await p.locator("[data-testid=status]").innerText(),
      /InTransit · v2 · 16 energy/,
    );
  },
);
test(
  "history, preview and Mirror stay separate from the live dive",
  { timeout: 60000 },
  async () => {
    const id = "mir-" + tag,
      p = await desk("pilot", id, undefined, "?scenario=mirror");
    await p.waitForSelector("text=Mirror Basin");
    await p.waitForSelector("text=Recommended: TX");
    await p.getByLabel("Remove a contact").selectOption("R4");
    await p.locator("[data-testid=preview]").waitFor();
    await p.screenshot({
      path: "evidence/screens/preview.png",
      fullPage: true,
    });
    const roles = { resolve: "relay", publish: "scientist" },
      key = async (r) =>
        (
          await (
            await fetch(base + "/login", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: r, password: word(r) }),
            })
          ).json()
        ).token,
      T = {
        pilot: await key("pilot"),
        relay: await key("relay"),
        scientist: await key("scientist"),
      };
    let v = 0;
    for (const c of require("../data/passage.json")) {
      const r = await fetch(`${base}/api/dive/${id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + T[roles[c.action] || "pilot"],
        },
        body: JSON.stringify({
          ...c,
          ...(v ? {} : { scenario: "mirror" }),
          version: v,
          key: "m" + v,
        }),
      });
      assert.equal(r.status, 201);
      v++;
    }
    await p.goto(`${base}/#/dive/${id}/journal?v=4`);
    await p.waitForSelector("text=History");
    assert.match(
      await p.locator("[data-testid=status]").innerText(),
      /v4 of 11/,
    );
    await p.getByRole("button", { name: "Return to live" }).click();
    await p.waitForSelector("text=Live");
    await at(p, 11);
    await p.getByRole("link", { name: "Signal", exact: true }).click();
    await p.getByRole("button", { name: /^Explanation 2/ }).waitFor();
    assert.equal(
      await p.getByRole("button", { name: /^Explanation/ }).count(),
      2,
    );
    await p.getByRole("button", { name: /^Explanation 2/ }).click();
    await p.screenshot({
      path: "evidence/screens/signal-mirror.png",
      fullPage: true,
    });
    await p.getByLabel("Evidence").selectOption("B");
    await p.waitForSelector("text=The official finding is still Ambiguous");
    await p.getByRole("link", { name: "Forecasts" }).click();
    await p.waitForSelector("text=Link forecast evidence");
    await p.screenshot({
      path: "evidence/screens/forecasts.png",
      fullPage: true,
    });
    assert.deepEqual(p.errors, []);
  },
);
