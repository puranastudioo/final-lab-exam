import React from "react";
const place = {
    Kite: [80, 215],
    Bell: [270, 150],
    Moth: [460, 225],
    Ice: [270, 48],
  },
  spare = [
    [80, 215],
    [270, 150],
    [460, 225],
  ];
export function layout(m) {
  let i = 0;
  return Object.fromEntries(
    Object.keys(m.nodes).map((n) => [n, place[n] || spare[i++ % 3]]),
  );
}
export function Network({ s, m }) {
  const at = layout(m),
    w = s.window;
  let link = null;
  if (w) {
    const [a, b] = [at[w.sender], at[w.receiver]],
      d = Math.hypot(b[0] - a[0], b[1] - a[1]),
      u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    link = [
      a[0] + u[0] * 16,
      a[1] + u[1] * 16,
      b[0] - u[0] * 22,
      b[1] - u[1] * 22,
    ];
  }
  const text = Object.keys(m.nodes)
    .map((n) => `${n} holds ${s.copies[n].join(", ") || "nothing"}`)
    .join(". ");
  return (
    <figure>
      <svg
        viewBox="0 0 540 285"
        role="img"
        aria-label={`${w ? `Open link ${w.id} from ${w.sender} to ${w.receiver}` : "No open link"}. ${text}.`}
      >
        <defs>
          <marker
            id="tip"
            viewBox="0 0 10 10"
            refX="6"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M0 0 10 5 0 10z" fill="#ffc679" />
          </marker>
        </defs>
        <path
          className="ice"
          d="M0 0H540V24L462 20 400 34 330 26 212 36 132 24 55 40 0 30Z"
        />
        <path
          className="bed"
          d="M0 285V262L92 252 200 270 365 262 480 254 540 262V285Z"
        />
        {m.windows.map((x) => (
          <line
            key={x.id}
            className="lane"
            x1={at[x.sender][0]}
            y1={at[x.sender][1]}
            x2={at[x.receiver][0]}
            y2={at[x.receiver][1]}
          />
        ))}
        {link && (
          <line
            className={s.pending ? "beam pending" : "beam"}
            markerEnd="url(#tip)"
            x1={link[0]}
            y1={link[1]}
            x2={link[2]}
            y2={link[3]}
          />
        )}
        {link && (
          <text
            className="tag"
            x={(link[0] + link[2]) / 2 + 10}
            y={(link[1] + link[3]) / 2 - 8}
          >
            {w.id}
            {s.pending && " · " + s.pending + " in transit"}
          </text>
        )}
        {Object.entries(at).map(([n, [x, y]]) => (
          <g key={n} transform={`translate(${x} ${y})`}>
            {n === "Ice" ? (
              <rect
                x="-10"
                y="-10"
                width="20"
                height="20"
                rx="3"
                className="node"
              />
            ) : (
              <circle r="10" className="node" />
            )}
            <text
              x={n === "Bell" ? -16 : 17}
              y={n === "Bell" ? -16 : -4}
              textAnchor={n === "Bell" ? "end" : "start"}
              className="name"
            >
              {n}
            </text>
            <text
              x={n === "Bell" ? -16 : 17}
              y={n === "Bell" ? 0 : 12}
              textAnchor={n === "Bell" ? "end" : "start"}
              className="hold"
            >
              {s.copies[n].join(" ") || "empty"}
            </text>
          </g>
        ))}
      </svg>
      <figcaption>
        Square is the surface station. The arrow is the only direction open now.
      </figcaption>
    </figure>
  );
}
const f1 = (n) => n.toFixed(1);
export function Pulses({ a, raw, fit }) {
  const rows = a.readings,
    all = rows.flatMap((r) => (raw ? r.raw : r.times));
  if (!rows.length)
    return (
      <p className="empty">
        No acoustic recordings have reached Ice at this version.
      </p>
    );
  const lo = Math.min(...all) - 100,
    hi = Math.max(...all) + 100,
    X = (t) => 70 + (550 * (t - lo)) / (hi - lo);
  return (
    <figure>
      <svg
        viewBox={`0 0 640 ${50 + rows.length * 62}`}
        role="img"
        aria-label={`Pulse trains in ${raw ? "raw local" : "corrected mission"} milliseconds. Values are listed below.`}
      >
        {rows.map((r, i) => {
          const rec = fit?.records.find((k) => k.id === r.id);
          return (
            <g key={r.id} transform={`translate(0 ${52 + i * 62})`}>
              <text x="8" y="-6" className="name">
                {r.id}
              </text>
              <text x="8" y="10" className="hold">
                {r.node}
              </text>
              <line className="axis" x1="60" x2="630" y1="0" y2="0" />
              {!raw &&
                rec?.matches.map((k, j) => (
                  <line
                    key={j}
                    className="predict"
                    x1={X(k.target)}
                    x2={X(k.target)}
                    y1="-36"
                    y2="8"
                  />
                ))}
              {(raw ? r.raw : r.times).map((t, j) => {
                const hit =
                  r.id === "TX" || rec?.matches.some((k) => k.index === j);
                return (
                  <g key={j} transform={`translate(${X(t)} 0)`}>
                    <path
                      className={hit ? "pulse hit" : "pulse"}
                      d="M-4 0 0-28 4 0Z"
                    />
                    <text y="17" textAnchor="middle" className="hold">
                      {j + 1}
                      {hit ? "●" : ""}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
        {[0, 0.5, 1].map((k) => (
          <text
            key={k}
            className="hold"
            textAnchor={k ? (k === 1 ? "end" : "middle") : "start"}
            x={60 + 570 * k}
            y={46 + rows.length * 62}
          >
            {f1(lo + (hi - lo) * k)} ms
          </text>
        ))}
      </svg>
      <figcaption>
        {raw
          ? "Local clocks: each recorder has its own zero and rate, so positions across rows cannot be compared."
          : "Common mission time. Filled peaks (●) are used by the selected fit, dashed lines are its predicted arrivals."}
      </figcaption>
    </figure>
  );
}
export function Paths({ m, fits, pick, choose, extra }) {
  const xs = [...m.grid, ...Object.values(m.nodes).flat(), 0],
    hi = Math.max(...xs),
    lo = Math.min(...xs),
    P = (v) => 40 + (300 * (v - lo)) / (hi - lo || 1);
  const Y = (v) => 380 - P(v),
    f = fits[pick],
    n = (id) => m.nodes[m.packets.find((p) => p.id === id)?.source];
  return (
    <figure>
      <svg
        viewBox="0 0 400 390"
        role="img"
        aria-label={`Coordinate grid in metres. ${fits.map((k) => `Candidate at ${k.x}, ${k.y} with delay ${k.delay} milliseconds`).join(". ")}`}
      >
        {m.grid.map((g) => (
          <g key={g}>
            <line className="lane" x1={P(g)} x2={P(g)} y1="40" y2="340" />
            <line className="lane" x1="40" x2="340" y1={Y(g)} y2={Y(g)} />
            <text className="hold" x={P(g)} y="372" textAnchor="middle">
              {g}
            </text>
            <text className="hold" x="34" y={Y(g) + 4} textAnchor="end">
              {g}
            </text>
          </g>
        ))}
        {f &&
          ["B", "M"].map((id) => (
            <polyline
              key={id}
              className="route"
              points={[n("TX"), [f.x, f.y], n(id)]
                .map(([x, y]) => P(x) + "," + Y(y))
                .join(" ")}
            />
          ))}
        {Object.entries(m.nodes).map(([k, [x, y]]) => (
          <g key={k} transform={`translate(${P(x)} ${Y(y)})`}>
            <rect x="-6" y="-6" width="12" height="12" className="node" />
            <text x="9" y="-8" className="name">
              {k}
            </text>
          </g>
        ))}
        {fits.map((k, i) => (
          <g
            key={i}
            transform={`translate(${P(k.x)} ${Y(k.y)})`}
            className={i === pick ? "cand on" : "cand"}
            onClick={() => choose(i)}
          >
            <circle r="9" />
            <text y="4" textAnchor="middle">
              {i + 1}
            </text>
          </g>
        ))}
        {extra && (
          <g
            transform={`translate(${P(extra.x)} ${Y(extra.y)})`}
            className="extra"
          >
            <path d="M0-9 9 7-9 7Z" />
            <text x="-10" y="-13" className="hold">
              proposed
            </text>
          </g>
        )}
      </svg>
      <figcaption>
        Metres, both axes. Numbered circles are surviving explanations; a
        triangle is a proposed receiver, not evidence.
      </figcaption>
    </figure>
  );
}
