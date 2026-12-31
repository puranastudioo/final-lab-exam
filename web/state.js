// Redux: what this operator is doing in this browser (session, draft command, previews, chosen fit).
// Context: the dive currently on screen. useDive: fetching, polling, staleness and connection state.
import { configureStore, createSlice } from "@reduxjs/toolkit";
import { useCallback, useEffect, useRef, useState } from "react";
const session = createSlice({
  name: "session",
  initialState: { role: sessionStorage.role || "", notice: "" },
  reducers: {
    entered: (_, { payload }) => ({ role: payload, notice: "" }),
    left: (_, { payload }) => ({ role: "", notice: payload || "" }),
  },
});
const command = createSlice({
  name: "command",
  initialState: { draft: null, status: "idle", message: "" },
  reducers: {
    drafted: (_, { payload }) => ({
      draft: payload,
      status: "draft",
      message: "",
    }),
    moved: (s, { payload }) => ({ ...s, ...payload }),
    cleared: () => ({ draft: null, status: "idle", message: "" }),
  },
});
const blank = { set: "", chance: "0", remove: "", forecast: false, bonus: "" };
const lab = createSlice({
  name: "lab",
  initialState: { preview: blank, omit: "", raw: false, fit: 0 },
  reducers: {
    tuned: (s, { payload }) => {
      Object.assign(s.preview, payload);
    },
    viewed: (s, { payload }) => {
      Object.assign(s, payload);
    },
    reset: () => ({ preview: blank, omit: "", raw: false, fit: 0 }),
  },
});
export const { entered, left } = session.actions,
  { drafted, moved, cleared } = command.actions,
  { tuned, viewed, reset } = lab.actions;
export const store = configureStore({
  reducer: {
    session: session.reducer,
    command: command.reducer,
    lab: lab.reducer,
  },
});
export async function api(path, { body, signal, request } = {}) {
  let r;
  try {
    r = await fetch("/" + path, {
      method: body ? "POST" : "GET",
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(sessionStorage.token && {
          Authorization: "Bearer " + sessionStorage.token,
        }),
        ...(request && { "X-Request-Id": request }),
      },
      body: body && JSON.stringify(body),
    });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw Object.assign(Error("No connection to mission control"), {
      status: 0,
    });
  }
  const data = await r.json().catch(() => null);
  if (!r.ok || data === null) {
    const e = Object.assign(
      Error(data?.message || "Mission control answered " + r.status),
      { status: r.ok ? 502 : r.status },
    );
    if (r.status === 401 && path !== "login") {
      delete sessionStorage.token;
      delete sessionStorage.role;
      store.dispatch(left(e.message));
    }
    throw e;
  }
  return data;
}
export function useLoad(path) {
  // aborts superseded requests, so a slow old answer never replaces a new one
  const [r, set] = useState({ data: null, error: "" });
  useEffect(() => {
    if (!path) return set({ data: null, error: "" });
    const c = new AbortController();
    api(path, { signal: c.signal }).then(
      (data) => set({ data, error: "", path }),
      (e) =>
        e.name !== "AbortError" && set({ data: null, error: e.message, path }),
    );
    return () => c.abort();
  }, [path]);
  return r.path === path ? r : { data: null, error: "" };
}
export function useDive(id, cut, scenario) {
  const [live, setLive] = useState(null),
    [error, fail] = useState(""),
    [seen, setSeen] = useState(null);
  const latest = useRef("");
  const accept = useCallback(
    (s, of = id) => {
      if (of !== latest.current) return;
      setLive((old) =>
        old?.of === of && old.version > s.version ? old : { ...s, of },
      ); // versions only move forward
      fail("");
      setSeen(Date.now());
    },
    [id],
  );
  const q = scenario ? "?scenario=" + scenario : "";
  const refresh = useCallback(
    () =>
      api("api/dive/" + id + q).then(
        (s) => {
          accept(s, id);
          return s;
        },
        (e) => {
          if (e.status !== 401) fail(e.message);
        },
      ),
    [id, q, accept],
  );
  useEffect(() => {
    latest.current = id;
    setLive(null);
    refresh();
    const t = setInterval(refresh, 3000),
      wake = () => refresh();
    addEventListener("focus", wake);
    addEventListener("online", wake);
    return () => {
      clearInterval(t);
      removeEventListener("focus", wake);
      removeEventListener("online", wake);
    };
  }, [id, refresh]);
  useEffect(() => {
    if (cut === null) refresh();
  }, [cut]); // returning from history always refetches
  const mine = live?.of === id ? live : null;
  const past = useLoad(cut !== null && mine ? `api/dive/${id}?at=${cut}` : "");
  return {
    live: mine,
    shown: cut === null ? mine : past.data,
    error: error || past.error,
    refresh,
    accept,
    seen,
  };
}
const box = () => {
  try {
    return JSON.parse(sessionStorage.outbox);
  } catch {
    return null;
  }
};
export const pendingCommand = box;
// The key is stored BEFORE sending. If the answer is lost, the same key and version are sent again and
// the server returns the original response instead of spending energy twice.
export async function transmit(id, cmd, accept) {
  const item = cmd ? { id, cmd } : box();
  if (!item) return;
  sessionStorage.outbox = JSON.stringify(item);
  store.dispatch(moved({ draft: item.cmd, status: "sending", message: "" }));
  try {
    const s = await api("api/dive/" + item.id, {
      body: item.cmd,
      request: crypto.randomUUID(),
    });
    delete sessionStorage.outbox;
    accept(s, item.id);
    store.dispatch(
      moved({
        draft: null,
        status: "accepted",
        message: `${label(item.cmd)} accepted as version ${s.version}`,
      }),
    );
  } catch (e) {
    if (!e.status || e.status >= 500 || e.status === 401)
      return store.dispatch(
        moved({ status: "unconfirmed", message: e.message }),
      );
    delete sessionStorage.outbox;
    store.dispatch(
      moved({ draft: null, status: "refused", message: e.message }),
    );
    throw e;
  }
}
export const label = (c) =>
  c.action === "send"
    ? "Send " + c.packet
    : c.action === "resolve"
      ? "Report " + c.outcome
      : c.action[0].toUpperCase() + c.action.slice(1);
