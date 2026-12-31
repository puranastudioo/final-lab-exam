import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Provider, useDispatch, useSelector } from "react-redux";
import "bootstrap/dist/css/bootstrap.min.css";
import "@fontsource-variable/instrument-sans";
import hero from "./assets/hero.webp";
import "./style.css";
import {
  api,
  cleared,
  entered,
  label,
  left,
  pendingCommand,
  reset,
  store,
  transmit,
  useDive,
  useLoad,
} from "./state";
import { Contacts, Dive, Journal, ModelRoom, Report, Signal } from "./rooms";
function Login() {
  const d = useDispatch(),
    notice = useSelector((x) => x.session.notice);
  const [f, set] = useState({ name: "pilot", password: "" }),
    [error, fail] = useState("");
  const change = (e) => set({ ...f, [e.target.name]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    try {
      const r = await api("login", { body: f });
      sessionStorage.token = r.token;
      sessionStorage.role = r.role;
      d(entered(r.role));
    } catch (x) {
      fail(x.message);
    }
  }
  return (
    <main className="auth">
      <img src={hero} alt="" />
      <div className="glass">
        <h1>Nereid</h1>
        <form onSubmit={submit}>
          <label>
            Console
            <select name="name" value={f.name} onChange={change}>
              <option value="pilot">Pilot</option>
              <option value="relay">Relay operator</option>
              <option value="scientist">Scientist</option>
            </select>
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete="current-password"
              value={f.password}
              onChange={change}
            />
          </label>
          <button className="go">Sign in</button>
          <p role="alert">{error || notice}</p>
        </form>
      </div>
    </main>
  );
}
function Opener({ id, scenario }) {
  const [f, set] = useState({ id, scenario: scenario || "" }),
    go = useNavigate(),
    d = useDispatch();
  useEffect(() => set({ id, scenario: scenario || "" }), [id, scenario]);
  const ok = /^[a-z0-9-]{1,40}$/.test(f.id);
  return (
    <form
      className="opener"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        d(reset());
        d(cleared());
        go(
          `/dive/${f.id}/contacts${f.scenario ? "?scenario=" + f.scenario : ""}`,
        );
      }}
    >
      <label>
        Dive
        <input
          aria-label="Dive name"
          value={f.id}
          aria-invalid={!ok}
          onChange={(e) => set({ ...f, id: e.target.value })}
        />
      </label>
      <label>
        Manifest
        <input
          aria-label="Manifest for a new dive"
          list="known"
          placeholder="default"
          value={f.scenario}
          onChange={(e) => set({ ...f, scenario: e.target.value })}
        />
      </label>
      <datalist id="known">
        <option value="mission" />
        <option value="mirror" />
      </datalist>
      <button disabled={!ok}>Open</button>
      {!ok && (
        <small role="alert">
          Use 1 to 40 lowercase letters, digits or hyphens
        </small>
      )}
    </form>
  );
}
function Status({ id, accept, refresh }) {
  const c = useSelector((x) => x.command),
    box = pendingCommand(),
    d = useDispatch();
  const retry = () => transmit(null, null, accept).catch(() => refresh());
  if (c.status === "sending")
    return (
      <p className="flag" role="status">
        ⧖ Sending {label(c.draft)}…
      </p>
    );
  if (c.status === "unconfirmed" || (box && c.status === "idle"))
    return (
      <p className="flag warn" role="alert">
        ⚠ No answer for {label(box.cmd)} on {box.id}. {c.message} It may already
        be accepted.{" "}
        <button className="go" onClick={retry}>
          Check with the same command
        </button>
      </p>
    );
  if (c.status === "accepted")
    return (
      <p className="flag" role="status">
        ✓ {c.message}
      </p>
    );
  if (c.status === "refused")
    return (
      <p className="flag warn" role="alert">
        ✕ Not accepted: {c.message}{" "}
        <button
          onClick={() => {
            d(cleared());
            refresh();
          }}
        >
          Dismiss
        </button>
      </p>
    );
  return null;
}
const icon = {
  contacts:
    "M6 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5M18 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5M8 15.5 16 8.5",
  signal: "M3 12h3l2-7 4 14 3-10 2 3h4",
  journal: "M6 4h12v16H6zM9.5 8.5h5M9.5 12h5M9.5 15.5h3",
  report: "M7 3h7l4 4v14H7zM10 13l2 2 3.5-4",
  model: "M4 20V4M4 20h16M8.5 16v-4M13 16V8M17.5 16v-6",
};
const Icon = ({ k }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={icon[k]} />
  </svg>
);
const rooms = [
  ["contacts", "Contacts", Contacts],
  ["signal", "Signal", Signal],
  ["journal", "Journal", Journal],
  ["report", "Statement", Report],
  ["model", "Forecasts", ModelRoom],
];
function Desk() {
  const { id, room } = useParams(),
    [query, setQuery] = useSearchParams(),
    { search } = useLocation(),
    d = useDispatch(),
    go = useNavigate();
  const role = useSelector((x) => x.session.role),
    v = query.get("v"),
    cut = v !== null && /^\d{1,6}$/.test(v) ? Number(v) : null,
    scenario = query.get("scenario") || "";
  const { live, shown: s, error, refresh, accept } = useDive(id, cut, scenario);
  const man = useLoad(
    live
      ? `api/dive/${id}/manifest?opened=${live.opened}${scenario && !live.opened ? "&scenario=" + scenario : ""}`
      : "",
  );
  useEffect(() => {
    localStorage.dive = id;
  }, [id]);
  const send = (cmd) =>
    transmit(
      id,
      { ...cmd, ...(cmd.action === "launch" && scenario ? { scenario } : {}) },
      accept,
    ).catch(() => refresh());
  const Room = rooms.find((r) => r[0] === room)?.[2],
    past = cut !== null,
    m = man.data;
  const exit = async () => {
    sessionStorage.clear();
    d(cleared());
    d(reset());
    d(left());
  };
  return (
    <main className="desk">
      <header>
        <b className="brand">
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 9c3-3 6-3 9 0s6 3 9 0M3 15c3-3 6-3 9 0s6 3 9 0" />
          </svg>
          Nereid
        </b>
        <nav aria-label="Rooms">
          {rooms.map(([k, n]) => (
            <NavLink key={k} to={`/dive/${id}/${k}${search}`}>
              <Icon k={k} />
              {n}
            </NavLink>
          ))}
        </nav>
        <span className="role">
          {
            { pilot: "Pilot", relay: "Relay operator", scientist: "Scientist" }[
              role
            ]
          }
        </span>
        <details className="menu">
          <summary>{id}</summary>
          <div className="glass">
            <Opener id={id} scenario={scenario} />
            <button onClick={exit}>Sign out</button>
          </div>
        </details>
      </header>
      {error && (
        <p className="flag warn" role="alert">
          ⌁{" "}
          {live
            ? "Disconnected or refused. Showing the last known state. "
            : ""}
          {error}{" "}
          <button onClick={() => (past ? setQuery({}) : refresh())}>
            {past ? "Go to live" : "Try again"}
          </button>
        </p>
      )}
      <Status id={id} accept={accept} refresh={refresh} />
      {s && live && m && Room ? (
        <Dive.Provider
          value={{ s, live, m, id, role, past, send, tail: scenario }}
        >
          <p className={past ? "status past" : "status"} data-testid="status">
            {past ? "◷ History" : "● Live"} <b>{id}</b> · {s.phase} · v
            {s.version}
            {past && ` of ${live.version}`} · {s.energy} energy ·{" "}
            {s.score.total} points{" "}
            {past && (
              <button onClick={() => go(`/dive/${id}/${room}`)}>
                Return to live
              </button>
            )}
          </p>
          <Room key={id} />
        </Dive.Provider>
      ) : (
        <p>
          {man.error || (Room ? "Connecting…" : "This room does not exist.")}
        </p>
      )}
    </main>
  );
}
function App() {
  const role = useSelector((x) => x.session.role);
  if (!role) return <Login />;
  return (
    <Routes>
      <Route path="/dive/:id/:room" element={<Desk />} />
      <Route path="/dive/:id" element={<Go />} />
      <Route
        path="*"
        element={
          <Navigate
            replace
            to={`/dive/${localStorage.dive || "abyss"}/contacts`}
          />
        }
      />
    </Routes>
  );
}
function Go() {
  const { id } = useParams(),
    { search } = useLocation();
  return <Navigate replace to={`/dive/${id}/contacts${search}`} />;
}
createRoot(document.getElementById("root")).render(
  <Provider store={store}>
    <HashRouter>
      <App />
    </HashRouter>
  </Provider>,
);
