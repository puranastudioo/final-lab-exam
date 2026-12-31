const B = "http://127.0.0.1:3055/";
const rq = async (p, t, b) => {
  const r = await fetch(B + p, {
    method: b ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + t,
    },
    body: b && JSON.stringify(b),
  });
  let v;
  try {
    v = await r.json();
  } catch {
    v = null;
  }
  return { s: r.status, v };
};
(async () => {
  const T = {};
  for (const n of ["pilot", "relay", "scientist"])
    T[n] = (await rq("login", "", { name: n, password: n + "-local" })).v.token;
  const p = "api/dive/t1";
  const L = await rq(p, T.pilot, { action: "launch", key: "k1", version: 0 });
  const s = await rq(p, T.pilot, {
    action: "send",
    packet: "TX",
    key: "k2",
    version: 1,
  });
  console.log("energy after send accepted (want 16):", s.v.energy);
  const r = await rq(p, T.relay, {
    action: "resolve",
    outcome: "lost",
    key: "k3",
    version: 2,
  });
  console.log("energy after LOST (want 16):", r.v.energy);
  const again = await rq(p, T.pilot, {
    action: "launch",
    key: "k1",
    version: 0,
  });
  console.log(
    "replay k1 (want v1 Open step0):",
    again.s,
    "v" + again.v.version,
    again.v.phase,
    "step" + again.v.step,
  );
  const diff = await rq(p, T.pilot, {
    action: "send",
    packet: "LOG",
    key: "k2",
    version: 1,
  });
  console.log("key reused with other packet (want 409):", diff.s);
  const w = await rq(p, T.pilot, {
    action: "wait",
    packet: "MAP",
    outcome: "received",
    key: "k4",
    version: 3,
  });
  console.log("wait carrying packet+outcome (want 400):", w.s);
  const h = await rq(p + "?at=1", T.pilot);
  const live = await rq(p, T.pilot);
  console.log(
    "history at=1 -> v" + h.v.version,
    "; then LIVE read -> v" + live.v.version,
    "(want v4)",
  );
  const h2 = await rq(p + "?at=3", T.pilot);
  console.log("at=3 -> v" + h2.v.version, "(want v3)");
  console.log("at=999:", (await rq(p + "?at=999", T.pilot)).s, "(want 400)");
  for (const m of ["metrics", "metrics/", "METRICS"])
    console.log("/" + m, (await fetch(B + m)).status);
  console.log(
    "no-Bearer raw token:",
    (await fetch(B + "api/mission", { headers: { Authorization: T.pilot } }))
      .status,
  );
})();
