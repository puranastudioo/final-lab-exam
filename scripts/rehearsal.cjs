const assert = require("node:assert/strict");
const base = process.env.BASE_URL || "http://127.0.0.1:3000";
async function request(path, token, body) {
  const r = await fetch(base + "/" + path, {
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
  });
  const v = await r.json();
  if (!r.ok) throw Error(JSON.stringify(v));
  return v;
}
async function login(name) {
  return (
    await request("login", "", {
      name,
      password:
        process.env[name.toUpperCase() + "_PASSWORD"] || name + "-local",
    })
  ).token;
}
async function field(actions, id, scenario) {
  const tokens = {
    pilot: await login("pilot"),
    relay: await login("relay"),
    scientist: await login("scientist"),
  };
  const path = "api/dive/" + id;
  let s = await request(path, tokens.pilot);
  if (s.version !== 0) throw Error("Choose an unopened dive");
  for (const cmd of actions) {
    const role =
      cmd.action === "resolve"
        ? "relay"
        : cmd.action === "publish"
          ? "scientist"
          : "pilot";
    s = await request(path, tokens[role], {
      ...cmd,
      ...(cmd.action === "launch" && scenario ? { scenario } : {}),
      key: crypto.randomUUID(),
      version: s.version,
    });
  }
  const rows = await request(path + "/events", tokens.scientist);
  assert.equal(rows.length, s.version);
  console.log(id, s.phase, rows.length);
  return rows;
}
module.exports = { request, login, field };
if (require.main === module)
  (async () => {
    // Application-level acceptance: the known answer for the drift log, and the expected release.
    const id = "dive-" + Date.now(),
      health = await request("health", "");
    if (process.env.EXPECT_RELEASE)
      assert.equal(health.release, process.env.EXPECT_RELEASE);
    await field(require("../data/drift.json"), id);
    const s = await request("api/dive/" + id, await login("scientist"));
    assert.deepEqual(
      [s.phase, s.version, s.energy, s.score.total, s.science.verdict],
      ["Published", 20, 0, 107, "Delayed"],
    );
    console.log("release", health.release, "rehearsal verified");
  })();
