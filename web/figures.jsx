import React from "react";
import hero from "./assets/hero.webp";
import water from "./assets/water.mp4";
// Positions on the 1366 x 768 hero picture. Unknown nodes take the free places.
const place = {
    Kite: [438, 543],
    Bell: [673, 426],
    Moth: [918, 579],
    Ice: [683, 249],
  },
  spare = [place.Kite, place.Bell, place.Moth],
  tag = {
    Ice: [52, -24],
    Kite: [0, 52],
    Bell: [-90, -92],
    Moth: [40, -98],
  };
// Both ends of a link, stopped just outside each hull.
function ends(at, from, to) {
  const [a, b] = [at[from], at[to]],
    d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
    u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d],
    gap = (n) => {
      const [rx, ry] = n === "Ice" ? [32, 78] : [178, 46];
      return 1 / Math.hypot(u[0] / rx, u[1] / ry);
    };
  return {
    x1: a[0] + u[0] * gap(from),
    y1: a[1] + u[1] * gap(from),
    x2: b[0] - u[0] * gap(to),
    y2: b[1] - u[1] * gap(to),
  };
}
export function layout(m) {
  let i = 0;
  return Object.fromEntries(
    Object.keys(m.nodes).map((n) => [n, place[n] || spare[i++ % 3]]),
  );
}
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
export function Network({ s, m, still }) {
  const at = layout(m),
    w = s.window;
  const link = w && ends(at, w.sender, w.receiver);
  const text = Object.keys(m.nodes)
    .map((n) => `${n} holds ${s.copies[n].join(", ") || "nothing"}`)
    .join(". ");
  return (
    <figure className="scene">
      {still || calm ? (
        <img src={hero} alt="" />
      ) : (
        <video
          src={water}
          poster={hero}
          autoPlay
          muted
          loop
          playsInline
          aria-hidden="true"
        />
      )}
      <svg
        viewBox="0 0 1366 768"
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label={`${w ? `Open link ${w.id} from ${w.sender} to ${w.receiver}` : "No open link"}. ${text}.`}
      >
        <defs>
          <marker
            id="tip"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M1 1 9 5 1 9" className="tip" />
          </marker>
        </defs>
        {[...new Set(m.windows.map((x) => x.sender + ">" + x.receiver))].map(
          (k) => (
            <line key={k} className="lane" {...ends(at, ...k.split(">"))} />
          ),
        )}
        {link && (
          <line
            className={s.pending ? "beam pending" : "beam"}
            markerEnd="url(#tip)"
            {...link}
          />
        )}
        {Object.entries(at).map(([n, [x, y]]) => {
          const [dx, dy] = tag[n] || [0, 56],
            on = w && (w.sender === n || w.receiver === n),
            top = n === "Ice",
            held = s.copies[n].join(", "),
            title = top ? `${n} · surface station` : n,
            line = top
              ? held
                ? `Received ${held}`
                : "Nothing received yet"
              : held
                ? `Carrying ${held}`
                : "Carrying nothing",
            wide = 30 + Math.max(title.length * 8.4, line.length * 7.2);
          return (
            <g
              key={n}
              className={on ? "plate on" : "plate"}
              transform={`translate(${x + dx - (top ? 0 : wide / 2)} ${y + dy})`}
            >
              <rect width={wide} height="48" rx="12" />
              <path d="M12 13v22" />
              <text className="name" x="22" y="20">
                {title}
              </text>
              <text className="load" x="22" y="37">
                {line}
              </text>
            </g>
          );
        })}
      </svg>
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
          ? "Local clocks. Rows cannot be compared."
          : "Mission time. Filled peaks are used by the fit."}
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
      <figcaption>Metres. A triangle is proposed, not evidence.</figcaption>
    </figure>
  );
}
