// node docs/report.cjs : builds docs/REPORT.pdf from recorded evidence (needs Playwright)
const fs = require("node:fs"),
  h = require("../evidence/load/healthy.json"),
  x = require("../evidence/load/interrupted.json"),
  e = require("../data/evaluation.json"),
  R = process.env.RELEASE || "";
const img = (n, c) =>
  `<figure><img src="data:image/png;base64,${fs.readFileSync(`evidence/screens/${n}.png`).toString("base64")}"><figcaption>${c}</figcaption></figure>`;
const table = (head, rows) =>
    `<table><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`,
  f = (n, d = 4) => n.toFixed(d);
const html = `<meta charset="utf8"><style>@page{margin:17mm}body{font:10.5pt/1.45 Georgia,serif;color:#111}h1{font-size:24pt;margin:0}h2{font-size:15pt;margin:18pt 0 5pt;border-bottom:1.5px solid #0f5c66;color:#0f3f4a}h3{font-size:11.5pt;margin:10pt 0 3pt}table{width:100%;border-collapse:collapse;font:9pt/1.35 Arial,sans-serif;margin:6pt 0}td,th{border-bottom:1px solid #bbb;padding:3pt 5pt;text-align:left;vertical-align:top}th{background:#e8f1f2}tr{break-inside:avoid}h2,h3{break-after:avoid}code{font-size:9pt}figure{margin:8pt 0;break-inside:avoid;text-align:center}img{max-width:100%;max-height:205mm}figcaption{font-size:9pt;color:#444}p{margin:5pt 0}</style>
<h1>NEREID</h1><p>Final examination, CS 301 L Full Stack Web Development Lab, BSCS-5A, Fall 2026<br>Student ID: ${process.env.STUDENT || "____________________"} &nbsp; Release: v2.2.0, commit ${R}</p>
<h2>1. Summary</h2><p>The supplied starter builds and passes its own eight tests, but gives wrong answers. I treated it as evidence to be checked, kept it under the Git tag <code>baseline</code>, reproduced its faults, and rebuilt the parts that failed. In the reference dive the correct first action is <b>TX, worth 99.18 expected points</b>. The Mirror Basin finding is <b>Ambiguous</b>, not Reflection.</p>
<p>Checks run on this release: 25 unit tests, 15 API tests on real PostgreSQL and Redis, and 3 browser journeys, all passing, plus a planner comparison over 61 dives.</p>
<h2>2. Faults found in the starter</h2><p>Repeat the observed rows with <code>bash tests/baseline/run.sh</code>.</p>
${table(
  ["Fault", "Starter", "Required", "Correction"],
  [
    [
      "Range divided by 20 in the app, 25 in training",
      "Brier 0.1734",
      "Brier 0.1637",
      "Transform stored in the model file and used by both",
    ],
    [
      "Planner remembered only packets at Ice",
      "LOG and TX tie at 91.03",
      "TX 99.18",
      "State keeps holdings at every node",
    ],
    [
      "Ties sorted by name",
      "LOG shown first",
      "Lower cost, then ASCII",
      "Specified tie rule, tolerance 0.000001",
    ],
    [
      "Lost packet was free",
      "17 energy left",
      "16",
      "Paid when the send is accepted",
    ],
    [
      "Nearest peak, best fit only",
      "Mirror: Reflection",
      "Ambiguous",
      "Ordered distinct peaks, every residual checked, all fits kept",
    ],
    [
      "Repeated command",
      "Current state returned",
      "Original response",
      "Response stored in the same transaction",
    ],
    [
      "Reused key with another packet",
      "201",
      "409",
      "Whole validated command compared",
    ],
    [
      "One cache key for live and history",
      "Live read returned v1 at v4",
      "v4",
      "Key contains the version; PostgreSQL supplies the version",
    ],
    ["Fields of another action", "201", "400", "Per-action validation"],
    [
      "Metrics route guarded by exact match only",
      "Variants not blocked by the NGINX rule (by reading)",
      "404",
      "Case-insensitive prefix rule, tested",
    ],
    [
      "Prometheus used <code>dive_name</code>",
      "Invalid key (by reading)",
      "<code>job_name</code>",
      "Both replicas scraped",
    ],
    [
      "CI rebuilt the image after testing it",
      "Untested image released (by reading)",
      "Same image",
      "One image job, promoted by digest",
    ],
    [
      "Manifest read from disk for old dives",
      "History changes with the file (by reading)",
      "Frozen",
      "Manifest and model stored per dive",
    ],
  ],
)}
<h2>3. Routing decisions</h2><p>The planner is an exact dynamic programme. A state is the next window, the energy and the packets held at every node. That is sufficient because legal actions, costs, probabilities and the final score depend on nothing else. Energy above the total cost of the remaining windows is capped, which loses nothing.</p>
${table(
  [
    "Launch state",
    "Best",
    "Next best",
    "Baseline policy",
    "Advantage",
    "Trace chance",
    "States",
  ],
  [
    [
      "Janus Trench",
      "TX 99.177",
      "WAIT 92.071",
      "71.745",
      "27.432",
      "96.8%",
      "20,116",
    ],
    [
      "Mirror Basin",
      "TX 40.968",
      "WAIT 31.007",
      "39.610",
      "1.358",
      "38.7%",
      "187",
    ],
  ],
)}
<p><b>Independent check.</b> <code>npm run verify</code> enumerates the whole tree with separate code: 61 dives, 123 action values, largest difference 3.6e-15 against a limit of 1e-9. Action choices must match exactly. The largest 12-window, 24-energy instance tried used 104,176 states, 24 ms and a peak of 124 MB for the process.</p>
<p><b>Same score, different action.</b> Two states can hold the same packets at Ice, but only in one has TX already reached Bell. Then Bell can forward TX and complete Trace; otherwise it should send something else. A unit test holds this example.</p>
<p><b>Why a weaker link can win.</b> At launch LOG has the same 97.3% link as TX but is worth 90.88, less than waiting. It occupies a contact and energy without helping Trace. What matters is the value left after each outcome, not the chance alone.</p>
<h3>Constant against learned forecast</h3><p>Both send TX first. They first differ at W2 if TX was lost: the learned forecast sends M (3.39 points ahead of its next option), the constant forecast waits.</p>
<h3>Blackout test (exact calculation, no sampling error)</h3>${table(
  [
    "Preview at launch",
    "Expected",
    "Trace chance",
    "Where the policy changes (states changed / reached)",
  ],
  [
    ["No change", "99.177", "96.8%", "-"],
    ["W6 outage", "87.261", "91.4%", "W2 1/2, W4 2/6, W5 2/6, W6 8/10"],
    [
      "W4 perfect",
      "109.043",
      "98.1%",
      "W1 1/1, W2 1/2, W4 6/6. First action becomes WAIT",
    ],
    ["W3 outage", "84.958", "89.2%", "W2 1/2, W3 3/3"],
  ],
)}
<p>A perfect W4 lets Kite reach Ice directly, so relaying TX through Bell loses its purpose. The change reaches back to the first contact. The W6 outage reaches back to W2 but leaves the launch action alone. These forecasts exist only in the preview.</p>
<h3>Removed contact</h3><p>Removing W3 lowers the launch value from 99.18 to 84.96 because Bell loses one of its three routes to Ice; TX is still best. Removing W4 changes nothing at launch, because the plan does not depend on it.</p>
<h3>The director's dilemma</h3><p>At W6 with 9 energy, nothing at Ice and TX not at Bell, Bell can send B (acoustic, 52.15) or ICE (terrain, 50.29). The official Trace bonus of 38 favours B. Below about 34.4 the choice becomes ICE. So yes, the bonus changes this decision. The official score was not altered.</p>
<h3>Mirror Basin contrast</h3><p>If TX is lost at the first contact, Mirror's best next action is ICE (31.01) over B (30.32). No later Kite contact exists, so Trace is impossible. In Janus, in the comparable state at W3, B is best (83.26 against 81.63) because W4 and W7 still give TX a route. The same action is right in one dive and wasteful in the other. Removing R4 costs nothing in Mirror: the energy allows one more Bell send, and R5 is the better one.</p>
<h2>4. Link forecast</h2><p>Fitting used batches 1 to 75, selection 76 to 90, and the final fit 1 to 90. Batches 91 to 120 were scored after selection. The starter also printed scores on those batches, and I saw them while auditing it, but the method was chosen on development data alone.</p>
${table(
  ["Method", "Development Brier", "Records", "Seen success", "Final Brier"],
  Object.entries(e.methods).map(([k, v]) => [
    k,
    f(e.developmentBrier[k]),
    v.n,
    f(v.observed, 3),
    f(v.brier),
  ]),
)}
${table(
  ["Forecast interval", "Records", "Mean forecast", "Seen success"],
  e.methods.logit.bands.map((b) => [
    `${b.lower} to ${b.upper}`,
    b.n,
    f(b.forecast, 3),
    f(b.observed, 3),
  ]),
)}
${table(
  ["Links", "Records", "Forecast", "Seen", "Brier"],
  [
    ["Range up to 12", e.short],
    ["Range over 12", e.long],
  ].map(([n, v]) => [n, v.n, f(v.forecast, 3), f(v.observed, 3), f(v.brier)]),
)}
<p>The boundary, 12 (1,200 m), is near the middle of the range scale and was fixed in the training script before scoring. Both groups succeed about three points more often than forecast. The higher Brier score on long links partly reflects outcomes nearer to a coin toss, so it does not by itself show a worse model. The logistic model handles rare combinations by extending each reading's trend; it would miss an interaction it was not given. Training is deterministic, with no seed. The live API and the independent formula agree on all ten windows.</p>
<h2>5. What the evidence allows</h2>
${table(
  ["Dive", "Finding", "Surviving explanations"],
  [
    [
      "Janus Trench",
      "Delayed",
      "(900, 600) m, 320 ms, RMS 1.928 ms. Bell peaks 2, 3, 5; Moth peaks 2, 3, 5",
    ],
    [
      "Mirror Basin",
      "Ambiguous",
      "(300, 900) m, 0 ms, RMS 0.314 ms; and (600, 600) m, 480 ms, RMS 0.391 ms",
    ],
  ],
)}
<p><b>The reply did not come first.</b> Kite's first pulse reads 11,820 ms locally and 10,000.00 ms in mission time. Bell's 8,154 ms reading is 11,488.47 ms in mission time. It came 1,488.47 ms after the pulse. The clocks had different zeros and rates. That peak is used in the Janus fit.</p>
<p><b>What it does not show.</b> A positive delay is not evidence of an intelligent source or of life. A resonant cavity, a longer multi-bounce path or a recorder trigger lag could add delay. Repeating the pulses with different spacing and an extra receiver would help separate these. The Janus location is only as fine as the 300 m grid.</p>
<p><b>Closest rejected Janus alternative.</b> (1200, 900) m with zero delay misses by 112.0 ms, far outside the 12 ms tolerance.</p>
<p><b>Mirror's next measurement.</b> A receiver at (1500, 600) m would hear the first pulse at 11,457.1 ms under one explanation and 11,645.7 ms under the other, 188.6 ms apart. This is a prediction, not evidence, and assumes the same grid, sound speed and positions.</p>
<h3>The drift rehearsal</h3>${table(
  ["Point", "Energy", "At Ice", "Score", "Finding"],
  [
    ["After W3", "12", "B", "12", "Insufficient: TX and M absent"],
    ["After W6", "4", "B, M, TX", "72", "Delayed"],
    [
      "Published, v20",
      "0",
      "B, M, TX, MAP, ICE",
      "107 = 51 + 38 + 18",
      "Delayed",
    ],
  ],
)}<p>LOG was attempted at W4 and lost, so Provenance is incomplete. Previewing the published dive without any one recording returns Insufficient, while the published record is unchanged.</p>
${img("signal-mirror", "Signal room, Mirror Basin: both explanations stay visible and lead back to peaks, receipts and decisions.")}
<h2>6. Service and data integrity</h2>
<p><b>One transaction</b> stores the command, new state, journal entry and response. Locks are taken in a fixed order: an advisory lock on the dive name (which also covers a dive with no row), then the dive row. Waiting stops after 3 seconds with a 503. Each transaction locks one dive, so others proceed. The API suite shows this with a second database connection, and also races ten rivals and ten copies across two servers.</p>
<p><b>History.</b> Database triggers refuse edits to the journal and to published dives. <code>npm run replay</code> recomputes a dive and reports the earliest divergence. A backup restored into a separate PostgreSQL instance replayed to 107 points, Delayed, in agreement. The frozen manifest and the ordered commands are sufficient to resume. State, score, advice and findings can be regenerated.</p>
<p><b>Between send and receipt.</b> At v2 of the drift dive the state is InTransit, 16 energy, TX still absent at Bell, and nothing usable at Ice. The pilot can do nothing until the relay reports. Repeating an accepted receipt returns its original response and changes nothing.</p>
<p><b>Query plan</b>, 200,000 journal rows: reading one history takes 16.1 ms by parallel scan and 0.12 ms with the (dive, version) index. Inserting 5,000 rows took 14.5 ms without it, 25.6 ms with it and 37.3 ms once the key index was added. Single runs, so read them as rough sizes.</p>
<p><b>Interface state.</b> Redux holds what this operator is doing: role, draft command, preview settings and chosen fit. Context carries the dive on screen. <code>useDive</code> handles fetching, polling every 3 seconds and connection state. The command key is saved before sending, so a lost answer is recovered with the same key.</p>
${img("desk-1366", "Mission desk at 1366 pixels. The scene is an AI-generated picture; every number, label and link on it comes from the API.")}${img("relay-390", "Relay operator at 390 pixels.")}
<h2>7. Operation and incident report</h2><p>${h.hardware.cpu}, ${h.hardware.cores} cores, ${h.hardware.memoryGb} GB, client and services on one machine. ${h.clients} clients, ${h.operations} operations after 100 warm reads, seed ${h.seed}, about ${h.thinkMs} ms pause between a client's operations. Throughput therefore reflects that pause, not capacity.</p>
${table(
  ["Measure", "Healthy", "One replica killed"],
  [
    [
      "Mix",
      Object.entries(h.mix)
        .map(([k, v]) => k + " " + v)
        .join(", "),
      "Same seed and mix",
    ],
    ["Throughput", h.throughput + "/s", x.throughput + "/s"],
    [
      "Live read p50 / p95",
      `${h.latencyMs.live.p50} / ${h.latencyMs.live.p95} ms`,
      `${x.latencyMs.live.p50} / ${x.latencyMs.live.p95} ms`,
    ],
    [
      "Decision p95",
      h.latencyMs.decision.p95 + " ms",
      x.latencyMs.decision.p95 + " ms",
    ],
    [
      "By replica",
      JSON.stringify(h.byInstance).replace(/["{}]/g, " "),
      JSON.stringify(x.byInstance).replace(/["{}]/g, " "),
    ],
    ["Unexpected failures", h.unexpectedFailures, x.unexpectedFailures],
    ["Deliberate conflicts", h.deliberateConflicts, x.deliberateConflicts],
    [
      "Accepted keys / journal rows",
      `${h.reconciliation.acceptedKeys} / ${h.reconciliation.journalRows}`,
      `${x.reconciliation.acceptedKeys} / ${x.reconciliation.journalRows}`,
    ],
    [
      "Attempts without an answer",
      h.unacknowledgedAttempts,
      x.unacknowledgedAttempts,
    ],
  ],
)}
<p><b>Incident.</b> The west replica was killed ${f(x.outage.killed / 1000, 1)} s into the run. It was started again at ${f(x.outage.startIssued / 1000, 1)} s and was serving at ${f(x.outage.servingAgain / 1000, 1)} s, so redundancy was lost for ${f(x.outage.redundancyLostMs / 1000, 1)} s. East carried the traffic and NGINX retried failed connections. Repeating a POST there is safe because every command has a stable key. Recovery check: both names appear in <code>X-Node</code> and the journal reconciles.</p>
<p><b>Alerts.</b> RedundancyLost: fewer than two replicas for 10 s. It was triggered and seen firing within 16 s. DegradedExperience: live-read p95 over 500 ms or more than 1% server errors over 1 minute, for 30 s. It was triggered by stopping PostgreSQL: it fired after 37 s, with 91% of requests in the last minute returning 503, and cleared 60 s after the database started again (<code>npm run outage</code>). Inspection, response and recovery steps are in <code>ops/alerts.yml</code>.</p>
<p><b>Dependencies.</b> With Redis stopped, reads took 9 to 10 ms against about 3.4 ms warm, and decisions were still accepted. With PostgreSQL stopped, reads returned 503, while an unopened dive returns version 0 with <code>opened: false</code>.</p>
<p><b>Release.</b> A deliberately broken image failed its health check. The script restored the previous image and the existing dive still replayed correctly. See <code>evidence/ops</code>.</p>${img("grafana", "Provisioned Grafana dashboard during the exercises. Gaps in health are the deliberate outages.")}
<h2>8. Not completed or not verified</h2><p>These are not claimed as done.</p>
<ul><li>GitHub Actions runs on the private repository. Its verify job (format, types, unit, API and browser tests) passed. ${process.env.CI_NOTE || "The image job had not yet passed when this report was built."} No hosted board, independent review or approved staging environment exists yet.</li><li>No independent usability observation was done. The student's own review is in <code>docs/work-record.md</code>.</li><li>Three moderate advisories remain in the TypeORM dependency chain (glob, minimatch, typeorm).</li></ul>
<p>AI assistance was substantial. What was checked, corrected and rejected is recorded in <code>docs/work-record.md</code>. Launch commands are in <code>README.md</code>.</p>`;
(async () => {
  const b = await require("playwright").chromium.launch(),
    p = await b.newPage();
  await p.setContent(html);
  await p.pdf({
    path: "docs/REPORT.pdf",
    format: "A4",
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate:
      '<div style="font-size:8px;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
  });
  await b.close();
})();
