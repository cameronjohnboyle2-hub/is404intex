import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { appPort, DEMO_MODE } from "./api.js";
import { countUnsynced, getOfflineEnrollmentState, lockEnrollment, recordOnlineAuth } from "./capture/idb.js";
import { drainOutbox } from "./capture/syncEngine.js";

export const AppContext = createContext(null);
export const emptySnapshot = { fieldEntries: [], inquiries: [], content: [], publicResults: [], available: { fieldEntries: false, inquiries: false, content: false, publicResults: false }, offlineOverride: false, failNextSync: false };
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
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState("Admin");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const bootStarted = useRef(false);

  const refresh = useCallback(async () => {
    try {
      setSnapshot(await appPort.snapshot({ capabilities: session?.capabilities || {} }));
    } catch (error) {
      if (error.status === 401) {
        setSnapshot(emptySnapshot);
        setSession(null);
        setLoadError(error.message);
      }
      throw error;
    }
  }, [session]);

  const notify = useCallback((message) => {
    setToast(message);
    window.clearTimeout(notify.timeout);
    notify.timeout = window.setTimeout(() => setToast(""), 4200);
  }, []);
  const signOut = useCallback(async () => {
    const staffId = session?.user?.staffId || session?.user?.id;
    if (!DEMO_MODE && staffId && typeof indexedDB !== "undefined") {
      try {
        const unsynced = await countUnsynced(staffId);
        if (unsynced > 0) {
          const proceed = window.confirm(
            `You have ${unsynced} unsynced capture item${unsynced === 1 ? "" : "s"} saved on this phone. Sign out anyway? Unsynced items stay protected for your account until you sign back in.`
          );
          if (!proceed) return;
        }
      } catch {
        // Proceed if local DB check is unavailable.
      }
    }
    try {
      await appPort.signOut();
      window.location.assign("/staff/sign-in");
    } catch (error) {
      notify(error.message || "Could not sign out. Try again.");
    }
  }, [notify, session]);

  useEffect(() => {
    if (bootStarted.current) return;
    bootStarted.current = true;
    (async () => {
      try {
        if (DEMO_MODE) {
          await appPort.initialize();
          setSnapshot(await appPort.snapshot());
        } else {
          try {
            const authenticatedSession = await appPort.readSession();
            setSession(authenticatedSession);
            const staffId = authenticatedSession.user?.staffId || authenticatedSession.user?.id;
            if (staffId && authenticatedSession.capabilities?.["capture.use"] && typeof indexedDB !== "undefined") {
              recordOnlineAuth(staffId, authenticatedSession.user?.name, authenticatedSession.user?.email).catch(() => {});
            }
            setSnapshot(await appPort.snapshot({ capabilities: authenticatedSession.capabilities }));
          } catch (error) {
            const isFieldRoute = window.location.pathname === "/staff/field" || window.location.pathname.startsWith("/staff/field/");
            const isAuthDenial = error?.status === 401 || error?.status === 403;
            if (isAuthDenial && typeof indexedDB !== "undefined") {
              try {
                const state = await getOfflineEnrollmentState();
                if (state?.staffId) {
                  await lockEnrollment(state.staffId, "Server sign-in required before syncing or editing.");
                }
              } catch { /* Non-fatal */ }
            }
            if (!isAuthDenial && isFieldRoute && typeof indexedDB !== "undefined") {
              let maybeEnrolled = true;
              try {
                if (typeof window.localStorage !== "undefined") {
                  maybeEnrolled = window.localStorage.getItem("srnc_capture_enrolled") === "1";
                }
              } catch { /* Proceed to IDB check */ }
              if (maybeEnrolled) {
                try {
                  const offlineState = await getOfflineEnrollmentState();
                  if (offlineState?.valid && offlineState?.offlineReady && offlineState?.staffId) {
                    setSession({
                      user: {
                        id: offlineState.staffId,
                        staffId: offlineState.staffId,
                        name: offlineState.name || "Enrolled field staff",
                        email: offlineState.email || "",
                        role: "Offline",
                      },
                      capabilities: { "capture.use": true },
                      offlineEnrolled: true,
                    });
                    setSnapshot(emptySnapshot);
                    return;
                  }
                } catch { /* Fall through to standard ServiceUnavailable UI */ }
              }
            }
            throw error;
          }
        }
      } catch (error) {
        setLoadError(error.message || "Could not open local device storage.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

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
    const expireSession = (event) => {
      const currentStaffId = session?.user?.staffId || session?.user?.id;
      if (currentStaffId && typeof indexedDB !== "undefined") {
        lockEnrollment(currentStaffId, "Session expired. Sign in again to sync.").catch(() => {});
      }
      setSnapshot(emptySnapshot);
      setSession(null);
      setLoadError(event.detail?.message || "Your staff session has expired. Sign in again to continue.");
    };
    window.addEventListener("srnc:staff-session-expired", expireSession);
    return () => window.removeEventListener("srnc:staff-session-expired", expireSession);
  }, [session]);

  useEffect(() => {
    if (DEMO_MODE || !online || !session?.offlineEnrolled) return;
    let active = true;
    appPort.readSession().then((authenticatedSession) => {
      if (!active) return;
      setSession({ ...authenticatedSession, offlineEnrolled: false });
      const staffId = authenticatedSession.user?.staffId || authenticatedSession.user?.id;
      if (staffId && authenticatedSession.capabilities?.["capture.use"] && typeof indexedDB !== "undefined") {
        recordOnlineAuth(staffId, authenticatedSession.user?.name, authenticatedSession.user?.email).catch(() => {});
      }
      appPort.snapshot({ capabilities: authenticatedSession.capabilities })
        .then((nextSnap) => { if (active) setSnapshot(nextSnap); })
        .catch(() => {});
    }).catch((err) => {
      if (!active) return;
      if (err?.status === 401 || err?.status === 403) {
        const staffId = session?.user?.staffId || session?.user?.id;
        if (staffId && typeof indexedDB !== "undefined") {
          lockEnrollment(staffId, "Sign in to sync your saved field records.").catch(() => {});
        }
      }
    });
    return () => { active = false; };
  }, [online, session]);

  useEffect(() => {
    if (DEMO_MODE || !online || !session || session.offlineEnrolled) return;
    const staffId = session.user?.staffId || session.user?.id;
    if (!staffId || !session.capabilities?.["capture.use"] || typeof indexedDB === "undefined") return;
    if (!path.startsWith("/staff/field/")) return;

    const triggerDrain = () => {
      drainOutbox({
        staffId,
        onUpdate: () => {
          window.dispatchEvent(new CustomEvent("srnc:capture-records-changed"));
        },
        onAuthStopped: () => {
          lockEnrollment(staffId, "Sign in to sync your saved field records.").catch(() => {});
        },
      }).catch(() => {});
    };

    triggerDrain();
    const onFocusOrOnline = () => {
      if (navigator.onLine && document.visibilityState !== "hidden") triggerDrain();
    };
    window.addEventListener("online", onFocusOrOnline);
    window.addEventListener("focus", onFocusOrOnline);
    document.addEventListener("visibilitychange", onFocusOrOnline);
    return () => {
      window.removeEventListener("online", onFocusOrOnline);
      window.removeEventListener("focus", onFocusOrOnline);
      document.removeEventListener("visibilitychange", onFocusOrOnline);
    };
  }, [online, path, session]);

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
    path, navigate, snapshot, refresh, signOut, role: DEMO_MODE ? role : (session?.user?.role || "Staff"),
    setRole, capabilities: session?.capabilities || {}, session, isDemo: DEMO_MODE,
    can: (capability) => DEMO_MODE ? role !== "Viewer" : session?.capabilities?.[capability] === true,
    search, setSearch, toast, notify, online,
    isOnline: online && !snapshot.offlineOverride,
  }), [path, navigate, snapshot, refresh, signOut, role, session, search, toast, notify, online]);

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
    {detail && <p className="error-note">{detail}</p>}
    {detail && <p><a href="/staff/sign-in">Return to staff sign-in</a></p>}
    <p className="muted">For the local workflow demonstration, start the explicitly labeled demo mode.</p>
  </div></main>;
}
