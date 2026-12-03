// The staff/field React context coordinates navigation, sessions, capability-based loading and connectivity so protected state clears when authentication expires.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { appPort, DEMO_MODE } from "./api.js";

export const AppContext = createContext(null);
export const emptySnapshot = { fieldEntries: [], inquiries: [], content: [], publicResults: [], available: { fieldEntries: false, inquiries: false, content: false, publicResults: false }, offlineOverride: false, failNextSync: false };
// Create a prefixed client identity for local drafts, preferring the browser UUID API.
export const makeId = (prefix) => prefix + "-" + (crypto.randomUUID?.() || (Date.now() + "-" + Math.random().toString(36).slice(2, 8)));
// Return today's UTC date in the date-input format.
export const today = () => new Date().toISOString().slice(0, 10);
// Read the shared staff/field React context.
export const useApp = () => useContext(AppContext);

// Track browser history changes and return the current path plus a client-side navigation function.
export function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  // Update browser history and React navigation together while preserving normal Back/Forward behavior.
  const navigate = useCallback((to, replace = false) => {
    if (replace) window.history.replaceState({}, "", to);
    else window.history.pushState({}, "", to);
    setPath(window.location.pathname);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);
  useEffect(() => {
    // Refresh the React path when the browser Back or Forward button changes history.
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return [path, navigate];
}

// Render a normal link that uses client-side navigation for an unmodified primary click.
export function Link({ to, children, className, ...props }) {
  const { navigate } = useApp();
  return <a href={to} className={className} onClick={(event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigate(to);
  }} {...props}>{children}</a>;
}

// Load the authenticated snapshot or explicit demo data and provide navigation, permissions and online state.
export function AppProvider({ children }) {
  const [path, navigate] = usePath();
  const [snapshot, setSnapshot] = useState(emptySnapshot);
  const [loadError, setLoadError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState("Admin");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const bootStarted = useRef(false);

  // Reload only session-permitted feeds; an expired session must clear protected records rather than leave stale data visible.
  const refresh = useCallback(async () => {
    try {
      setSnapshot(await appPort.snapshot({ capabilities: session?.capabilities || {} }));
    } catch (error) {
      if (error.status === 401) {
        setSnapshot(emptySnapshot);
        setSession(null);
        setLoadError(error.message);
        setSignedOut(true);
      }
      throw error;
    }
  }, [session]);

  // Show a transient status message, replacing the previous timeout so a newer message gets its full display period.
  const notify = useCallback((message) => {
    setToast(message);
    window.clearTimeout(notify.timeout);
    notify.timeout = window.setTimeout(() => setToast(""), 4200);
  }, []);
  // Navigate to sign-in only after logout is acknowledged; keep failures visible so staff can retry.
  const signOut = useCallback(async () => {
    try {
      await appPort.signOut();
      window.location.assign("/staff/sign-in");
    } catch (error) {
      notify(error.message || "Could not sign out. Try again.");
    }
  }, [notify]);

  useEffect(() => {
    // Guard the initial asynchronous load so React development remount checks do not start duplicate initialization.
    if (bootStarted.current) return;
    bootStarted.current = true;
    (async () => {
      try {
        if (DEMO_MODE) {
          await appPort.initialize();
          setSnapshot(await appPort.snapshot());
        } else {
          const authenticatedSession = await appPort.readSession();
          setSession(authenticatedSession);
          setSnapshot(await appPort.snapshot({ capabilities: authenticatedSession.capabilities }));
        }
      } catch (error) {
        setLoadError(error.message || "Could not open local device storage.");
        setSignedOut(error.status === 401);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    // Mirror browser connection events into React state for field status and demo retry decisions.
    const updateConnection = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);

  useEffect(() => {
    // Clear protected records and session identity when the API reports expired authentication.
    const expireSession = (event) => {
      setSnapshot(emptySnapshot);
      setSession(null);
      setLoadError(event.detail?.message || "Your staff session has expired. Sign in again to continue.");
      setSignedOut(true);
    };
    window.addEventListener("srnc:staff-session-expired", expireSession);
    return () => window.removeEventListener("srnc:staff-session-expired", expireSession);
  }, []);

  useEffect(() => {
    if (path === "/staff/field") navigate("/staff/field/", true);
  }, [navigate, path]);

  useEffect(() => {
    // Register only for field routes so the public website and desktop portal keep their normal network behavior.
    if (!("serviceWorker" in navigator) || !path.startsWith("/staff/field/")) return;
    navigator.serviceWorker.register("/staff/field/sw.js", { scope: "/staff/field/" }).then(async (registration) => {
      const ready = await navigator.serviceWorker.ready;
      const worker = ready.active || registration.active;
      const urls = [window.location.href, ...Array.from(document.querySelectorAll("script[src],link[rel='stylesheet']"), (element) => element.src || element.href)].filter(Boolean);
      worker?.postMessage({ type: "CACHE_FIELD_ASSETS", urls });
    }).catch(() => notify("Field app shell could not be cached on this device."));
  }, [notify, path]);

  useEffect(() => {
    // Automatic reconnect retries are demo-only; they do not establish a connected offline synchronization service.
    if (!DEMO_MODE || !online || snapshot.offlineOverride || !snapshot.fieldEntries.length) return;
    const pending = snapshot.fieldEntries.filter((entry) => ["saved_locally", "waiting_to_sync", "failed"].includes(entry.syncStatus));
    if (!pending.length) return;
    (async () => {
      for (const entry of pending) await appPort.sync(entry.id, { online: true });
      refresh();
    })();
  }, [online, refresh, snapshot.fieldEntries, snapshot.offlineOverride]);

  const value = useMemo(() => ({
    path, navigate, snapshot, refresh, signOut, role: DEMO_MODE ? role : (session?.user?.role || "Staff"),
    setRole, capabilities: session?.capabilities || {}, session, isDemo: DEMO_MODE,
    can: /* Return whether the active demo role or connected session permits the requested capability. */ (capability) => DEMO_MODE ? role !== "Viewer" : session?.capabilities?.[capability] === true,
    search, setSearch, toast, notify, online,
    isOnline: online && !snapshot.offlineOverride,
  }), [path, navigate, snapshot, refresh, signOut, role, session, search, toast, notify, online]);

  if (loading) return <div className="loading-screen"><span className="brand-mark">S</span><p>Opening this device’s field workspace…</p></div>;
  if (loadError) return <ServiceUnavailable detail={loadError} signedOut={signedOut} />;
  return <AppContext.Provider value={value}>{children}{toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}</AppContext.Provider>;
}

// Render a recoverable service/sign-in failure with links back to staff login and the public website.
export function ServiceUnavailable({ detail, signedOut = false }) {
  // Always offer a way out: the staff sign-in page, and the public website at the root route.
  const exits = <div className="unavailable-actions"><a className="button button-primary" href="/staff/sign-in">Go to staff sign-in</a><a className="button button-secondary" href="/">Go to the public website</a></div>;
  if (signedOut) return <main className="unavailable"><div className="unavailable-card">
    <div className="brand-lockup"><span className="brand-mark">S</span><div><strong>SR&amp;C staff tools</strong><small>Solomon Rise &amp; Care Association</small></div></div>
    <p className="eyebrow">Signed out</p>
    <h1>Please sign in to continue.</h1>
    <p>{detail || "You are not signed in to the staff tools."}</p>
    {exits}
  </div></main>;
  return <main className="unavailable"><div className="unavailable-card">
    <div className="brand-lockup"><span className="brand-mark">S</span><div><strong>SR&amp;C staff tools</strong><small>Solomon Rise &amp; Care Association</small></div></div>
    <p className="eyebrow">Service connection needed</p>
    <h1>Staff services aren’t connected yet.</h1>
    <p>This production build will not create a sign-in session or substitute fictional records. Connect the Express session and staff API contracts to open this workspace.</p>
    <p className="contract-note">Required services include session capabilities, field submissions and review, inquiry follow-up, content publication, and field sync.</p>
    {detail && <p className="error-note">{detail}</p>}
    {exits}
    <p className="muted">For the local workflow demonstration, start the explicitly labeled demo mode.</p>
  </div></main>;
}
