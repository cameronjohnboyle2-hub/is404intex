import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { appPort, DEMO_MODE } from "./api.js";

export const AppContext = createContext(null);
export const emptySnapshot = { fieldEntries: [], inquiries: [], content: [], offlineOverride: false, failNextSync: false };
export const makeId = (prefix) => prefix + "-" + (crypto.randomUUID?.() || (Date.now() + "-" + Math.random().toString(36).slice(2, 8)));
export const today = () => new Date().toISOString().slice(0, 10);
export const useApp = () => useContext(AppContext);

export function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  const navigate = useCallback((to, replace = false) => {
    if (replace) window.history.replaceState({}, "", to);
    else window.history.pushState({}, "", to);
    setPath(window.location.pathname);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return [path, navigate];
}

export function Link({ to, children, className, ...props }) {
  const { navigate } = useApp();
  return <a href={to} className={className} onClick={(event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigate(to);
  }} {...props}>{children}</a>;
}

export function AppProvider({ children }) {
  const [path, navigate] = usePath();
  const [snapshot, setSnapshot] = useState(emptySnapshot);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(DEMO_MODE);
  const [role, setRole] = useState("Admin");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");
  const [online, setOnline] = useState(navigator.onLine);

  const refresh = useCallback(async () => {
    if (!DEMO_MODE) return;
    setSnapshot(await appPort.snapshot());
  }, []);

  const notify = useCallback((message) => {
    setToast(message);
    window.clearTimeout(notify.timeout);
    notify.timeout = window.setTimeout(() => setToast(""), 4200);
  }, []);

  useEffect(() => {
    if (!DEMO_MODE) return;
    (async () => {
      try {
        await appPort.initialize();
        await refresh();
      } catch (error) {
        setLoadError(error.message || "Could not open local device storage.");
      } finally {
        setLoading(false);
      }
    })();
  }, [refresh]);

  useEffect(() => {
    const updateConnection = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);

  useEffect(() => {
    if (path === "/staff/field") navigate("/staff/field/", true);
  }, [navigate, path]);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !path.startsWith("/staff/field/")) return;
    navigator.serviceWorker.register("/staff/field/sw.js", { scope: "/staff/field/" }).then(async (registration) => {
      const ready = await navigator.serviceWorker.ready;
      const worker = ready.active || registration.active;
      const urls = [window.location.href, ...Array.from(document.querySelectorAll("script[src],link[rel='stylesheet']"), (element) => element.src || element.href)].filter(Boolean);
      worker?.postMessage({ type: "CACHE_FIELD_ASSETS", urls });
    }).catch(() => notify("Field app shell could not be cached on this device."));
  }, [notify, path]);

  useEffect(() => {
    if (!DEMO_MODE || !online || snapshot.offlineOverride || !snapshot.fieldEntries.length) return;
    const pending = snapshot.fieldEntries.filter((entry) => ["saved_locally", "waiting_to_sync", "failed"].includes(entry.syncStatus));
    if (!pending.length) return;
    (async () => {
      for (const entry of pending) await appPort.sync(entry.id, { online: true });
      refresh();
    })();
  }, [online, refresh, snapshot.fieldEntries, snapshot.offlineOverride]);

  const value = useMemo(() => ({
    path, navigate, snapshot, refresh, role, setRole, search, setSearch, toast, notify, online,
    isOnline: online && !snapshot.offlineOverride,
  }), [path, navigate, snapshot, refresh, role, search, toast, notify, online]);

  if (!DEMO_MODE) return <ServiceUnavailable />;
  if (loading) return <div className="loading-screen"><span className="brand-mark">S</span><p>Opening this device’s field workspace…</p></div>;
  if (loadError) return <ServiceUnavailable detail={loadError} />;
  return <AppContext.Provider value={value}>{children}{toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}</AppContext.Provider>;
}

export function ServiceUnavailable({ detail }) {
  return <main className="unavailable"><div className="unavailable-card">
    <div className="brand-lockup"><span className="brand-mark">S</span><div><strong>SR&amp;C staff tools</strong><small>Solomon Rise &amp; Care Association</small></div></div>
    <p className="eyebrow">Service connection needed</p>
    <h1>Staff services aren’t connected yet.</h1>
    <p>This production build will not create a sign-in session or substitute fictional records. Connect the Express session and staff API contracts to open this workspace.</p>
    <p className="contract-note">Required services include session capabilities, field submissions and review, inquiry follow-up, content publication, and field sync.</p>
    {detail && <p className="error-note">Local device storage could not start: {detail}</p>}
    <p className="muted">For the local workflow demonstration, start the explicitly labeled demo mode.</p>
  </div></main>;
}
