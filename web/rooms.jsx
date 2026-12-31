import React, { createContext, useContext, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { api, drafted, label, reset, tuned, useLoad, viewed } from "./state";
import { Dial, Network, Paths, Pulses } from "./figures";
export const Dive = createContext(null);
export const pct = (n) => (100 * n).toFixed(1) + "%",
  pts = (n) => n.toFixed(2);
const RESULT = { received: "✓ received", lost: "✕ lost", skipped: "– waited" };
const act = (b) =>
  b.terminal
    ? `End of dive, final score ${b.score}`
    : `then ${b.action} in ${b.window}`;
export function Score({ s }) {
  return (
    <section className="panel">
      <h3>
        Surface score <b>{s.score.total}</b>
      </h3>
      <p>Packets at Ice: {s.score.base} points</p>
      <ul className="plain">
        {s.score.bonuses.map((b) => (
          <li key={b.id}>
            {b.missing.length ? "○" : "●"} {b.id}:{" "}
            {b.missing.length
              ? `needs ${b.missing.join(", ")} (worth ${b.bonus})`
              : `complete, +${b.points}`}
          </li>
        ))}
      </ul>
    </section>
  );
}
function Console() {
  const { s, m, live, role, past, send } = useContext(Dive),
    d = useDispatch(),
    c = useSelector((x) => x.command);
  if (past) return <p className="flag">◷ Historical view</p>;
  const draft = (cmd) =>
    d(drafted({ ...cmd, version: live.version, key: crypto.randomUUID() }));
  const options =
    role === "pilot" && s.phase === "Ready"
      ? [{ action: "launch" }]
      : role === "pilot" && s.phase === "Open"
        ? [
            ...s.available.map((packet) => ({ action: "send", packet })),
            { action: "wait" },
          ]
        : role === "relay" && s.phase === "InTransit"
          ? ["received", "lost"].map((outcome) => ({
              action: "resolve",
              outcome,
            }))
          : role === "scientist" && s.phase === "Review"
            ? [{ action: "publish" }]
            : [];
  const waiting = {
    Ready: "pilot to launch",
    Open: "pilot to send or wait",
    InTransit: "relay operator to report the receipt",
    Review: "scientist to publish",
  }[s.phase];
  const stale = c.status === "draft" && c.draft.version !== live.version,
    busy = c.status === "sending" || c.status === "unconfirmed";
  return (
    <section className="console" aria-label="Command console">
      <h3>
        {s.window
          ? `${s.window.sender} to ${s.window.receiver}`
          : s.phase === "Published"
            ? "Published. This record is final"
            : "All contacts have passed"}
      </h3>
      {s.window && (
        <p className="big">
          {Math.round(m.windows[s.step].p * 100)}
          <small>
            % chance · {s.window.cost} energy{s.pending && " paid"}
          </small>
        </p>
      )}
      {options.length ? (
        <div className="choices" role="group" aria-label="Choose an action">
          {options.map((o) => (
            <button
              key={label(o)}
              disabled={busy}
              aria-pressed={c.draft && label(c.draft) === label(o)}
              onClick={() => draft(o)}
            >
              {label(o)}
            </button>
          ))}
        </div>
      ) : (
        waiting && <p className="wait">Waiting for the {waiting}</p>
      )}
      {c.status === "draft" &&
        (stale ? (
          <p className="flag">
            ⚠ The dive moved to v{live.version}. Choose again.
          </p>
        ) : (
          <p className="flag">
            <button className="go" onClick={() => send(c.draft)}>
              Commit {label(c.draft).replace(/^./, (x) => x.toLowerCase())}
            </button>
          </p>
        ))}
    </section>
  );
}
function Tree({ node, name }) {
  if (node.terminal)
    return (
      <li>
        {name}: ■ terminal, final score {node.score}
      </li>
    );
  if (!node.options)
    return (
      <li>
        {name}: {node.window} next, best is {node.action}, {pts(node.expected)}{" "}
        expected
      </li>
    );
  return (
    <li>
      {name && name + ": "}
      <b>{node.window}</b> with {node.energy} energy
      <ul>
        {node.options.map((o, i) => (
          <li key={o.packet}>
            <details open={!name && !i}>
              <summary>
                {i ? "" : "★ "}
                {o.packet} · {pts(o.expected)}
                {o.probability !== null && ` · ${pct(o.probability)}`}
              </summary>
              <ul>
                <Tree
                  node={o.received}
                  name={o.lost ? "If received" : "Continue"}
                />
                {o.lost && <Tree node={o.lost} name="If lost" />}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </li>
  );
}
function useAdvice() {
  const { s, id, m, tail } = useContext(Dive),
    p = useSelector((x) => x.lab.preview),
    d = useDispatch();
  const q = new URLSearchParams({ at: s.version });
  if (!s.opened) {
    q.delete("at");
    if (tail) q.set("scenario", tail);
  }
  const canPreview = s.phase === "Open" || s.phase === "Ready",
    valid = p.chance !== "" && +p.chance >= 0 && +p.chance <= 100;
  const ahead = m.windows.slice(s.step),
    has = (w) => ahead.some((x) => x.id === w);
  let on = false;
  if (canPreview) {
    if (has(p.set) && valid) {
      q.set("set", p.set + ":" + p.chance / 100);
      on = true;
    }
    if (has(p.remove) && p.remove !== p.set) {
      q.set("remove", p.remove);
      on = true;
    }
    if (p.forecast) {
      q.set("forecast", "constant");
      on = true;
    }
    if (
      p.bonus !== "" &&
      +p.bonus >= 0 &&
      m.sets.some((x) => x.id === "Trace")
    ) {
      q.set("bonus", "Trace:" + p.bonus);
      on = true;
    }
  }
  const { data: a, error } = useLoad(`api/dive/${id}/advice?${q}`),
    v = on && a?.preview;
  return { a, error, v, canPreview, ahead, valid, p, d, s, id, m };
}
function Choices({ a, error }) {
  if (error) return <p role="alert">{error}</p>;
  if (!a) return <p>Computing…</p>;
  if (a.pending)
    return (
      <div className="split" aria-label="While the packet is in transit">
        {["received", "lost"].map((k) => (
          <div key={k}>
            If {k}
            <b>{pts(a.pending[k].expected)}</b>
            {a.pending[k].action ? `then ${a.pending[k].action}` : "dive ends"}
          </div>
        ))}
      </div>
    );
  if (!a.recommended)
    return (
      <p>
        Final score <b>{a.final}</b>
      </p>
    );
  const top = a.choices[0].expected,
    low = Math.min(...a.choices.map((c) => c.expected)) - 4;
  return (
    <>
      <h3>Recommended: {a.recommended}</h3>
      <ul className="plain bars">
        {a.choices.map((c, i) => (
          <li key={c.packet} className={i ? "" : "on"}>
            <b>{c.packet}</b>
            <span className="meter" aria-hidden="true">
              <i
                style={{
                  width: pct(top > low ? (c.expected - low) / (top - low) : 1),
                }}
              />
            </span>
            <span>{pts(c.expected)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
function Compare({ a, s, id }) {
  if (!a?.recommended) return null;
  return (
    <section className="panel">
      <h3>Compare actions</h3>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Action</th>
              <th>Chance</th>
              <th>Cost</th>
              <th>Expected</th>
              <th>If received</th>
              <th>If lost</th>
            </tr>
          </thead>
          <tbody>
            {a.choices.map((c, i) => (
              <tr key={c.packet} className={i ? "" : "now"}>
                <td>
                  {i ? "" : "★ "}
                  {c.packet}
                </td>
                <td>{c.probability === null ? "–" : pct(c.probability)}</td>
                <td>{c.cost}</td>
                <td>
                  <b>{pts(c.expected)}</b>
                </td>
                <td>
                  {pts(c.success)}
                  <small>{act(c.follow.received)}</small>
                </td>
                <td>
                  {c.follow.lost ? (
                    <>
                      {pts(c.failure)}
                      <small>{act(c.follow.lost)}</small>
                    </>
                  ) : (
                    "same path"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>Decision tree</summary>
        <ul className="tree">
          <Tree node={a.tree} />
        </ul>
      </details>
      <details>
        <summary>Source</summary>
        <small>
          <Link to={`/dive/${id}/contacts?v=${s.version}`}>
            {a.source.dive} v{a.source.version}
          </Link>{" "}
          · {a.model.version} ({a.model.revision}) · {a.explored} states ·{" "}
          {a.ms.toFixed(1)} ms · {a.heapMb.toFixed(0)} MB heap
        </small>
      </details>
    </section>
  );
}
function Outlook({ a }) {
  if (!a?.recommended) return null;
  return (
    <section className="panel outlook">
      <h3>Outlook</h3>
      {a.trace !== null && <Dial value={a.trace} name="Trace chance" />}
      <dl className="pairs">
        <div>
          <dt>Best plan</dt>
          <dd>{pts(a.choices[0].expected)}</dd>
        </div>
        <div>
          <dt>Baseline ({a.baseline.action})</dt>
          <dd>{pts(a.baseline.expected)}</dd>
        </div>
        <div>
          <dt>Gain</dt>
          <dd>+{pts(a.advantage)}</dd>
        </div>
      </dl>
    </section>
  );
}
function WhatIf({ a, v, canPreview, ahead, valid, p, d, s, m }) {
  if (!canPreview || !a?.recommended) return null;
  return (
    <section className="panel lab">
      <h3>What if?</h3>
      <form onSubmit={(e) => e.preventDefault()}>
        <label>
          Change a contact
          <select
            value={p.set}
            onChange={(e) => d(tuned({ set: e.target.value }))}
          >
            <option value="">None</option>
            {ahead.map((w) => (
              <option key={w.id}>{w.id}</option>
            ))}
          </select>
        </label>
        <label>
          to this chance, %{" "}
          <input
            type="number"
            min="0"
            max="100"
            value={p.chance}
            aria-invalid={!valid}
            onChange={(e) => d(tuned({ chance: e.target.value }))}
          />
        </label>
        <div className="choices wide">
          <button type="button" onClick={() => d(tuned({ chance: "0" }))}>
            Outage
          </button>
          <button type="button" onClick={() => d(tuned({ chance: "100" }))}>
            Perfect link
          </button>
        </div>
        <label>
          Remove a contact
          <select
            value={p.remove}
            onChange={(e) => d(tuned({ remove: e.target.value }))}
          >
            <option value="">None</option>
            {ahead.map((w) => (
              <option key={w.id}>{w.id}</option>
            ))}
          </select>
        </label>
        <label>
          Trace bonus{" "}
          <input
            type="number"
            min="0"
            placeholder={String(
              m.sets.find((x) => x.id === "Trace")?.bonus ?? "",
            )}
            value={p.bonus}
            onChange={(e) => d(tuned({ bonus: e.target.value }))}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={p.forecast}
            onChange={(e) => d(tuned({ forecast: e.target.checked }))}
          />{" "}
          Constant forecast
        </label>
        <button type="button" onClick={() => d(reset())}>
          Clear preview
        </button>
      </form>
      {v && (
        <div className="flag" role="status" data-testid="preview">
          ◇ Preview of v{s.version}:{" "}
          {v.changed ? (
            <b>
              {a.recommended} becomes {v.recommended}
            </b>
          ) : (
            <b>still {v.recommended}</b>
          )}
          . Expected {pts(v.expected)} ({v.shift >= 0 ? "+" : ""}
          {pts(v.shift)}).
          {v.consequence !== null &&
            ` Keeping ${a.recommended} would cost ${pts(v.consequence)} points.`}
          {v.trace !== null &&
            ` Trace completion ${pct(a.trace)} → ${pct(v.trace)}.`}
          <p>
            {v.first
              ? `First different decision: ${v.first.window} with ${v.first.energy} energy, ${v.first.official} becomes ${v.first.preview}.`
              : `The policy agrees in every state it can reach. Margin now: ${a.margin === null ? "–" : pts(a.margin)}.`}
          </p>
          <small>
            States where the choice changes:{" "}
            {v.reach
              .map(
                (r) =>
                  `${r.window} ${r.changed === null ? "removed" : r.changed + "/" + r.states}`,
              )
              .join(" · ")}
          </small>
        </div>
      )}
    </section>
  );
}
function Gauge({ s, m }) {
  return (
    <section className="glass gauge" aria-label="Energy and score">
      <div className="duo">
        <div>
          <h3>Energy</h3>
          <p className="big">{s.energy}</p>
        </div>
        <div>
          <h3>Score</h3>
          <p className="big">{s.score.total}</p>
        </div>
      </div>
      <div className="ticks" aria-hidden="true">
        {Array.from({ length: m.energy }, (_, i) => (
          <i key={i} className={i < s.energy ? "" : "off"} />
        ))}
      </div>
      <ul className="plain sets">
        {s.score.bonuses.map((b) => {
          const all = m.sets.find((x) => x.id === b.id)?.requires || [];
          return (
            <li key={b.id}>
              {b.id}
              <span className="pips">
                {all.map((k) => (
                  <i
                    key={k}
                    className={b.missing.includes(k) ? "" : "in"}
                    title={k}
                  />
                ))}
                <span className="visually-hidden">
                  {b.missing.length
                    ? `needs ${b.missing.join(", ")}`
                    : "complete"}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
function Sequence({ s, m, id }) {
  return (
    <ol className="glass seq" aria-label="Contact sequence" tabIndex="0">
      {m.windows.map((w, i) => {
        const r = s.receipts[i],
          on = i === s.step;
        return (
          <li
            key={w.id}
            className={on ? "on" : r ? "done" : ""}
            aria-current={on ? "step" : undefined}
          >
            <span>
              {w.sender} → {w.receiver}
            </span>
            {r ? (
              <strong>
                <Link to={`/dive/${id}/journal?v=${r.version}`}>
                  {r.packet || "Wait"}{" "}
                  {{ received: "✓", lost: "✕", skipped: "–" }[r.result]}
                  <span className="visually-hidden"> {r.result}</span>
                </Link>
              </strong>
            ) : (
              <strong>{Math.round(w.p * 100)}%</strong>
            )}
            <span className="meter" aria-hidden="true">
              <i style={{ width: pct(w.p) }} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}
export function Contacts() {
  const { s, m, id } = useContext(Dive),
    advice = useAdvice();
  return (
    <>
      <div className="stage">
        <Network s={s} m={m} />
        <h2 className="title">{m.name}</h2>
        <Gauge s={s} m={m} />
        <div className="glass deck">
          <Console />
          <Choices {...advice} />
        </div>
        <Sequence s={s} m={m} id={id} />
      </div>
      <div className="bento">
        <Outlook {...advice} />
        <Compare {...advice} />
        <WhatIf {...advice} />
      </div>
      <div className="grid even">
        <details className="panel">
          <summary>All contact details</summary>
          <div
            className="scroll"
            tabIndex="0"
            role="region"
            aria-label="Contact windows"
          >
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Link</th>
                  <th>Cost</th>
                  <th>Noise</th>
                  <th>Turb.</th>
                  <th>Range</th>
                  <th>Forecast</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {m.windows.map((w, i) => {
                  const r = s.receipts[i];
                  return (
                    <tr
                      key={w.id}
                      className={i === s.step ? "now" : ""}
                      aria-current={i === s.step ? "step" : undefined}
                    >
                      <td>
                        {i === s.step ? "▶ " : ""}
                        {w.id}
                      </td>
                      <td>
                        {w.sender} → {w.receiver}
                      </td>
                      <td>{w.cost}</td>
                      <td>{w.noise}</td>
                      <td>{w.turbulence}</td>
                      <td>{w.range * 100} m</td>
                      <td>{pct(w.p)}</td>
                      <td>
                        {r ? (
                          <>
                            {r.packet} {RESULT[r.result]}{" "}
                            <Link to={`/dive/${id}/journal?v=${r.version}`}>
                              v{r.version}
                            </Link>
                          </>
                        ) : i === s.step && s.pending ? (
                          `⧖ ${s.pending} pending`
                        ) : (
                          i === s.step && s.phase === "Open" && "open"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <small>
            {m.model.version} {m.modelRevision} · manifest {m.manifestRevision}
          </small>
        </details>
        <details className="panel">
          <summary>Packets and network as text</summary>
          <div className="grid">
            <ul className="plain">
              {m.packets.map((p) => (
                <li key={p.id}>
                  {s.copies.Ice.includes(p.id) ? "●" : "○"} <b>{p.id}</b>{" "}
                  {p.source}, {p.value} points
                </li>
              ))}
            </ul>
            <ul className="plain">
              {Object.keys(m.nodes).map((n) => (
                <li key={n}>
                  <b>{n}</b>: {s.copies[n].join(", ") || "nothing"}
                </li>
              ))}
              <li>
                {s.window
                  ? `Open: ${s.window.sender} to ${s.window.receiver}`
                  : "No contact is open"}
              </li>
            </ul>
          </div>
        </details>
      </div>
    </>
  );
}
const FINDING = {
  Insufficient: (a) =>
    `The evidence at Ice is insufficient: ${a.missing.join(", ")} ${a.missing.length > 1 ? "are" : "is"} absent.`,
  Unresolved: () =>
    "All three recordings arrived, but no point and delay on the search grid explains them within tolerance.",
  Reflection: () =>
    "Every surviving explanation has zero delay, which is consistent with a reflection.",
  Delayed: (a) =>
    `Every surviving explanation includes a positive delay (${[...new Set(a.fits.map((f) => f.delay))].join(", ")} ms).`,
  Ambiguous: () =>
    "Both an immediate reflection and a delayed return fit the evidence. The recordings cannot separate them.",
};
function Finding({ a }) {
  return (
    <>
      <p className="verdict">{a.verdict}</p>
      <p>{FINDING[a.verdict](a)}</p>
      {a.uncertainty && (
        <p>
          Location range: x {a.uncertainty.x.join(" to ")} m, y{" "}
          {a.uncertainty.y.join(" to ")} m. <small>{a.uncertainty.note}</small>
        </p>
      )}
    </>
  );
}
function Reversal({ a, m }) {
  const tx = a.readings.find((r) => r.id === "TX"),
    b = a.readings.find((r) => r.id === "B");
  if (!tx || !b)
    return (
      <p>Explaining the apparent time reversal needs both TX and B at Ice.</p>
    );
  let i = b.raw.indexOf(8154);
  if (i < 0) i = a.fits[0]?.records[0].matches[0].index ?? 0;
  const used = a.fits.some((f) =>
    f.records[0].matches.some((k) => k.index === i),
  );
  return (
    <p>
      Kite's first pulse reads {tx.raw[0]} ms on Kite's clock and Bell's peak{" "}
      {i + 1} reads {b.raw[i]} ms on Bell's. Those clocks have different zeros.
      In mission time they are {tx.times[0].toFixed(2)} ms and{" "}
      {b.times[i].toFixed(2)} ms, so the peak came{" "}
      <b>{(b.times[i] - tx.times[0]).toFixed(2)} ms after</b> the pulse.{" "}
      {a.verdict === "Insufficient"
        ? "No fit exists yet at this version."
        : used
          ? "This peak is used by a surviving fit."
          : `This peak is in no surviving fit: no admissible matching keeps it within ${m.tolerance} ms.`}
    </p>
  );
}
function Chain({ s, id, packet }) {
  const hops = s.lineage[packet] || [];
  return (
    <li>
      <b>{packet}</b>:{" "}
      {hops.length
        ? hops.map((h) => (
            <span key={h.window}>
              {" "}
              {h.from} → {h.to} in {h.window} (
              <Link to={`/dive/${id}/journal?v=${h.decision}`}>
                decision v{h.decision}
              </Link>
              ,{" "}
              <Link to={`/dive/${id}/journal?v=${h.receipt}`}>
                receipt v{h.receipt}
              </Link>
              )
            </span>
          ))
        : " originated at Ice"}
    </li>
  );
}
function Trail({ a, s, id, pick }) {
  const f = a.fits[pick],
    used = a.readings.map((r) => r.id);
  return (
    <section className="panel">
      <h3>Follow this claim back</h3>
      <ol>
        <li>
          Claim: {a.verdict}
          {f &&
            `, explanation ${pick + 1} at (${f.x}, ${f.y}) m with ${f.delay} ms delay`}
        </li>
        {f &&
          f.records.map((r) => (
            <li key={r.id}>
              {r.node} peaks{" "}
              {r.matches
                .map((k) => `${k.index + 1} (${k.raw} ms local)`)
                .join(", ")}
            </li>
          ))}
        <li>
          Recordings, receipts and decisions
          <ul>
            {used.map((p) => (
              <Chain key={p} s={s} id={id} packet={p} />
            ))}
            {!used.length && <li>None delivered</li>}
          </ul>
        </li>
      </ol>
    </section>
  );
}
function Gaps({ s }) {
  const g = s.gaps.filter((x) => ["TX", "B", "M"].includes(x.packet));
  return g.length ? (
    <section className="panel">
      <h3>Absent recordings</h3>
      <ul>
        {g.map((x) => (
          <li key={x.packet}>
            <b>{x.packet}</b> last known at {x.lastNode} (held by{" "}
            {x.holders.join(", ")}).{" "}
            {x.route
              ? `It could still reach Ice through ${x.route.join(" then ")}.`
              : "No legal affordable contact remains."}
            {x.missed.length > 0 &&
              ` Direct contacts passed: ${x.missed.map((k) => `${k.window} (${k.result})`).join(", ")}.`}
          </li>
        ))}
      </ul>
    </section>
  ) : null;
}
export function Signal() {
  const { s, m, id } = useContext(Dive),
    { omit, raw, fit } = useSelector((x) => x.lab),
    d = useDispatch();
  const cut = s.copies.Ice.includes(omit) ? omit : "",
    r = useLoad(
      cut ? `api/dive/${id}/analysis?at=${s.version}&omit=${cut}` : "",
    );
  const a = cut ? r.data : s.science,
    pick = a && a.fits[fit] ? fit : 0;
  if (!a) return <p>{r.error || "Analysing…"}</p>;
  return (
    <>
      <h2 className="visually-hidden">Signal room</h2>
      <div className="tools">
        <label>
          Evidence
          <select
            value={cut}
            onChange={(e) => d(viewed({ omit: e.target.value, fit: 0 }))}
          >
            <option value="">All recordings at Ice</option>
            {s.copies.Ice.map((p) => (
              <option key={p} value={p}>
                Preview without {p}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            role="switch"
            checked={raw}
            onChange={(e) => d(viewed({ raw: e.target.checked }))}
          />{" "}
          Show raw local clocks
        </label>
      </div>
      {cut && (
        <p className="flag">
          ◇ Preview without {cut}. The official finding is still{" "}
          {s.science.verdict}.
        </p>
      )}
      <div className="row g-4">
        <div className="col-lg-7">
          <Pulses a={a} raw={raw} fit={a.fits[pick]} />
          {a.readings.length > 0 && (
            <details className="panel">
              <summary>Readings in milliseconds</summary>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Recording</th>
                      <th>Peak</th>
                      <th>Local ms</th>
                      <th>Mission ms</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.readings.flatMap((r) =>
                      r.raw.map((t, i) => (
                        <tr key={r.id + i}>
                          <td>
                            {r.id} ({r.node})
                          </td>
                          <td>{i + 1}</td>
                          <td>{t}</td>
                          <td>{r.times[i].toFixed(3)}</td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          <details className="panel">
            <summary>Why the reply seemed to come first</summary>
            <Reversal a={a} m={m} />
          </details>
          <Trail a={a} s={s} id={id} pick={pick} />
        </div>
        <div className="col-lg-5">
          <section className="panel">
            <h3>{cut ? "Preview finding" : "Finding"}</h3>
            <Finding a={a} />
          </section>
          <Gaps s={s} />
          {!a.missing.length && (
            <Paths
              m={m}
              fits={a.fits}
              pick={pick}
              choose={(i) => d(viewed({ fit: i }))}
              extra={a.proposal}
            />
          )}
          {a.fits.map((f, i) => (
            <section
              key={i}
              className={"panel" + (i === pick ? " picked" : "")}
            >
              <button
                aria-pressed={i === pick}
                onClick={() => d(viewed({ fit: i }))}
              >
                Explanation {i + 1}
                {i ? "" : " (best fit)"}: ({f.x}, {f.y}) m, {f.delay} ms
              </button>
              <p>RMS {f.rms.toFixed(3)} ms</p>
              <table>
                <tbody>
                  {f.records.map((r) => (
                    <tr key={r.id}>
                      <th>{r.node}</th>
                      {r.matches.map((k) => (
                        <td key={k.index}>
                          peak {k.index + 1}
                          <small>
                            {k.residual >= 0 ? "+" : ""}
                            {k.residual.toFixed(2)} ms
                          </small>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          {a.proposal && (
            <section className="panel">
              <h3>◇ Proposed extra receiver</h3>
              <p>
                At ({a.proposal.x}, {a.proposal.y}) m the two explanations
                predict different arrivals:
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Pulse</th>
                    <th>{a.proposal.a.delay} ms delay</th>
                    <th>{a.proposal.b.delay} ms delay</th>
                  </tr>
                </thead>
                <tbody>
                  {a.proposal.first.map((t, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td>{t.toFixed(1)}</td>
                      <td>{a.proposal.second[i].toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <small>
                Mission ms. This is a prediction, not evidence at Ice. It
                assumes the same grid, sound speed and fixed positions.
              </small>
            </section>
          )}
          {a.fits.length === 1 && a.rejected && (
            <section className="panel">
              <h3>Closest rejected alternative</h3>
              <p>
                ({a.rejected.x}, {a.rejected.y}) m, {a.rejected.delay} ms.
                Excluded by{" "}
                {(() => {
                  const [r, k] = a.rejected.records
                    .flatMap((r) => r.matches.map((k) => [r, k]))
                    .sort(
                      (p, q) =>
                        Math.abs(q[1].residual) - Math.abs(p[1].residual),
                    )[0];
                  return `${r.node} peak ${k.index + 1}, which misses by ${Math.abs(k.residual).toFixed(1)} ms (limit ${m.tolerance})`;
                })()}
                .
              </p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
export function Journal() {
  const { s, live, id, past } = useContext(Dive),
    [other, compare] = useState("");
  const { data: events } = useLoad(`api/dive/${id}/events?_=${live.version}`),
    e = events?.find((x) => x.version === s.version);
  const judged =
    e &&
    (e.command.action === "resolve"
      ? events.find((x) => x.version === e.version - 1)
      : ["send", "wait"].includes(e.command.action)
        ? e
        : null);
  const { data: before } = useLoad(
      judged ? `api/dive/${id}/advice?at=${judged.version - 1}` : "",
    ),
    { data: b } = useLoad(other !== "" ? `api/dive/${id}?at=${other}` : "");
  const did = judged && (judged.command.packet || "WAIT"),
    mine = before?.choices.find((c) => c.packet === did);
  const rows = b && [
    ["Finding", (x) => x.science.verdict],
    ["Score", (x) => x.score.total],
    ["Energy", (x) => x.energy],
    ["Phase", (x) => x.phase],
    ["At Ice", (x) => x.copies.Ice.join(", ") || "nothing"],
    ["Explanations", (x) => x.science.fits.length],
  ];
  return (
    <>
      <h2 className="visually-hidden">Black box</h2>
      <div className="row g-4">
        <div className="col-lg-5">
          <ol className="journal" start="0">
            <li>
              <Link
                to={`/dive/${id}/journal?v=0`}
                aria-current={past && s.version === 0 ? "true" : undefined}
              >
                v0 opening state
              </Link>
            </li>
            {(events || []).map((x) => (
              <li key={x.version}>
                <Link
                  to={`/dive/${id}/journal?v=${x.version}`}
                  aria-current={x.version === s.version ? "true" : undefined}
                >
                  v{x.version} {label(x.command)}
                </Link>{" "}
                <small>
                  {x.actor} · {new Date(x.at).toLocaleTimeString()}
                </small>
              </li>
            ))}
          </ol>
        </div>
        <div className="col-lg-7">
          <section className="panel" data-testid="snapshot">
            <h3>
              State at v{s.version}: {s.phase}
            </h3>
            <p>
              Energy {s.energy} · score {s.score.total} · {s.science.verdict} ·
              at Ice: {s.copies.Ice.join(", ") || "nothing"}
            </p>
            {e && (
              <small>
                Command {e.key} by {e.actor}. Request {e.request || "–"}.
                Manifest {e.manifestRevision}, model {e.modelRevision}.
              </small>
            )}
          </section>
          {judged && before && (
            <section className="panel">
              <h3>Was it a sound decision?</h3>
              <p>
                At v{judged.version - 1} the pilot chose <b>{did}</b>. The
                advice was <b>{before.recommended}</b> ({pts(before.expected)}{" "}
                expected)
                {mine &&
                  did !== before.recommended &&
                  `; ${did} was worth ${pts(mine.expected)}, ${pts(before.expected - mine.expected)} less`}
                .
              </p>
              <p>
                This uses only what was known at v{judged.version - 1}.{" "}
                {e.command.outcome
                  ? `The packet was then ${e.command.outcome}. `
                  : ""}
                A sound choice can still lose its packet, and a poor one can get
                lucky.
              </p>
            </section>
          )}
          <section className="panel">
            <label>
              Compare v{s.version} with
              <select value={other} onChange={(x) => compare(x.target.value)}>
                <option value="">Choose a version</option>
                {Array.from({ length: live.version + 1 }, (_, i) => (
                  <option key={i} value={i}>
                    v{i}
                  </option>
                ))}
              </select>
            </label>
            {rows && (
              <table>
                <thead>
                  <tr>
                    <th />
                    <th>v{s.version}</th>
                    <th>v{b.version}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([n, f]) => (
                    <tr key={n}>
                      <th>{n}</th>
                      <td>{f(s)}</td>
                      <td>{f(b)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <CurrentMap />
        </div>
      </div>
    </>
  );
}
function CurrentMap() {
  const { s, m } = useContext(Dive);
  return <Network s={s} m={m} still />;
}
export function Report() {
  const { s, m, id, past } = useContext(Dive),
    a = s.science,
    [msg, say] = useState("");
  async function save() {
    try {
      const url = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              await api(`api/dive/${id}/export?at=${s.version}`),
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      );
      Object.assign(document.createElement("a"), {
        href: url,
        download: `${id}-v${s.version}.json`,
      }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      say("Evidence package saved");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <article className="report">
      <h2>Mission statement: {m.name}</h2>
      <p>
        Dive {id}, version {s.version}, {s.phase}
        {past && " (historical view)"}. Release {m.release}. Manifest{" "}
        {m.manifestRevision}. Model {m.model.version} {m.modelRevision}.
      </p>
      <div className="choices noprint">
        <button onClick={() => print()}>Print statement</button>
        <button onClick={save}>Download evidence package</button>{" "}
        <span role="status">{msg}</span>
      </div>
      {s.phase !== "Published" && (
        <p className="flag">
          ✎ Working statement. The scientist has not published this version.
        </p>
      )}
      <Finding a={a} />
      <p>
        <b>What this does not claim.</b> The finding describes which grid points
        and delays fit the recorded times.{" "}
        {a.verdict === "Delayed" || a.verdict === "Ambiguous"
          ? "A delay is not evidence of an intelligent source or of life. A resonant cavity, a longer multi-bounce path or a recorder trigger lag could also add delay. Repeating the pulses with different spacing would help separate them: a fixed cavity keeps the same delay."
          : "It makes no claim about life beneath the ice."}
      </p>
      <h3>Apparent time reversal</h3>
      <Reversal a={a} m={m} />
      <Gaps s={s} />
      <Trail a={a} s={s} id={id} pick={0} />
      <Score s={s} />
      <p>
        Energy used: {m.energy - s.energy} of {m.energy}.
      </p>
      <h3>Decisions and receipts</h3>
      <table>
        <thead>
          <tr>
            <th>Contact</th>
            <th>Packet</th>
            <th>Result</th>
            <th>Versions</th>
          </tr>
        </thead>
        <tbody>
          {s.receipts.map((r) => (
            <tr key={r.window}>
              <td>{r.window}</td>
              <td>{r.packet || "–"}</td>
              <td>{RESULT[r.result]}</td>
              <td>
                {r.sent === r.version
                  ? `v${r.version}`
                  : `sent v${r.sent}, receipt v${r.version}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}
export function ModelRoom() {
  const { data, error } = useLoad("api/model"),
    e = data?.evaluation;
  if (!e) return <p>{error || "Loading…"}</p>;
  const Bands = ({ b }) => (
    <ul className="bands">
      {b.map((x) => (
        <li key={x.lower}>
          <span>
            {x.lower.toFixed(1)}–{x.upper.toFixed(1)}
          </span>
          <span className="bar">
            <i style={{ width: pct(x.observed) }} />
            <b style={{ left: pct(x.forecast) }} />
          </span>
          <span>
            {pct(x.forecast)} forecast, {pct(x.observed)} seen, n={x.n}
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="sheet">
      <h2>Link forecast evidence</h2>
      <p>
        Held-out batches {e.split.evaluation}, never used for fitting or
        selection. Lower Brier is better.
      </p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Method</th>
              <th>Records</th>
              <th>Seen success</th>
              <th>Development Brier</th>
              <th>Final Brier</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(e.methods).map(([k, v]) => (
              <tr key={k} className={k === e.selected ? "now" : ""}>
                <td>
                  {k === e.selected ? "★ " : ""}
                  {k}
                </td>
                <td>{v.n}</td>
                <td>{pct(v.observed)}</td>
                <td>{e.developmentBrier[k].toFixed(4)}</td>
                <td>{v.brier.toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row g-4">
        <section className="col-lg-6">
          <h3>Reliability of the selected model</h3>
          <Bands b={e.methods[e.selected].bands} />
          <small>Bar: seen. Line: forecast.</small>
        </section>
        <section className="col-lg-6">
          <h3>Short and long links</h3>
          {["short", "long"].map((k) => (
            <p key={k}>
              <b>
                {k === "short"
                  ? `Up to ${e.boundary * 100} m`
                  : `Over ${e.boundary * 100} m`}
              </b>
              : n={e[k].n}, forecast {pct(e[k].forecast)}, seen{" "}
              {pct(e[k].observed)}, Brier {e[k].brier.toFixed(4)}
            </p>
          ))}
          <p>
            Both groups succeed slightly more often than forecast. Long links
            have a higher Brier score largely because their outcomes are closer
            to a coin toss, so this alone does not show the model is worse
            there.
          </p>
          <p>
            Rare combinations: the logistic model extrapolates smoothly from
            each reading's trend. It cannot represent an interaction it was
            never given, so treat extreme corners with care.
          </p>
          <small>
            {data.model.version} · revision {data.revision} · data{" "}
            {data.model.dataRevision} · {data.model.featureOrder.join(", ")} ·{" "}
            {data.model.training.command}
          </small>
        </section>
      </div>
    </div>
  );
}
