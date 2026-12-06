import { useCallback, useEffect, useRef, useState } from "react";
import PublicPage from "./PublicPage.jsx";
import AdminPage from "./AdminPage.jsx";
import { getSupabase, isAdminEmailAllowed, isSupabaseConfigured } from "./lib/supabaseClient";
import {
  ENTRIES_KEY,
  SETTINGS_KEY,
  createCloudEntry,
  deleteCloudEntry,
  emptyMatchScore,
  fetchCloudEntries,
  fetchCloudSettings,
  loadEntries,
  loadSettings,
  saveCloudSettings,
  updateCloudEntry,
  writeEntries,
  writeSettings,
} from "./store";

export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [entryState, setEntryState] = useState(loadEntries);
  const [view, setView] = useState(() =>
    window.location.hash === "#admin" || window.location.pathname === "/admin" ? "admin" : "public",
  );
  const [storageError, setStorageError] = useState(entryState.error);
  const [session, setSession] = useState(null);
  const [supabaseConnected, setSupabaseConnected] = useState(isSupabaseConfigured);

  const settingsTimerRef = useRef(null);
  const latestSettingsRef = useRef(settings);

  const syncFromCloud = useCallback(async () => {
    setSupabaseConnected(isSupabaseConfigured());
    if (!isSupabaseConfigured()) return;

    const [settingsRes, entriesRes] = await Promise.all([fetchCloudSettings(), fetchCloudEntries()]);
    if (settingsRes.data) {
      latestSettingsRef.current = settingsRes.data;
      setSettings(settingsRes.data);
    }
    if (entriesRes.data) {
      setEntryState({ entries: entriesRes.data, error: "" });
    }
    if (settingsRes.error && settingsRes.error !== "not_configured") {
      setStorageError(`Supabase settings sync failed: ${settingsRes.error}`);
    } else if (entriesRes.error && entriesRes.error !== "not_configured") {
      setStorageError(`Supabase registrations sync failed: ${entriesRes.error}`);
    } else {
      setStorageError("");
    }
  }, []);

  useEffect(() => {
    syncFromCloud();
  }, [syncFromCloud]);

  // Re-sync when returning to tab or switching between Admin and Public view
  useEffect(() => {
    function onFocus() {
      syncFromCloud();
    }
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [syncFromCloud]);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const sess = data?.session || null;
      if (sess?.user && isAdminEmailAllowed(sess.user.email)) {
        setSession(sess);
      } else {
        setSession(null);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (nextSession?.user && isAdminEmailAllowed(nextSession.user.email)) {
        setSession(nextSession);
      } else {
        setSession(null);
      }
    });

    // Live Realtime sync across Admin Panel and Public UI
    const channel = supabase
      .channel("wipeout-live-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "wipeout_settings" },
        () => {
          fetchCloudSettings().then((res) => {
            if (mounted && res.data) {
              latestSettingsRef.current = res.data;
              setSettings(res.data);
            }
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "wipeout_registrations" },
        () => {
          fetchCloudEntries().then((res) => {
            if (mounted && res.data) {
              setEntryState({ entries: res.data, error: "" });
            }
          });
        },
      )
      .subscribe();

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
      supabase.removeChannel(channel);
    };
  }, [supabaseConnected]);

  useEffect(() => {
    function onStorage(event) {
      if (event.key === SETTINGS_KEY) setSettings(loadSettings());
      if (event.key === ENTRIES_KEY) {
        const next = loadEntries();
        setEntryState(next);
        setStorageError(next.error);
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("admin-mode", view === "admin");
  }, [view]);

  function flushCloudSettings(target) {
    return saveCloudSettings(target).then((res) => {
      if (!res.ok && res.error) {
        setStorageError(`Saved locally, but Supabase sync failed: ${res.error}`);
      } else {
        setStorageError("");
      }
      return res;
    });
  }

  async function persistSettings(next) {
    try {
      latestSettingsRef.current = next;
      writeSettings(next);
      setSettings(next);

      if (settingsTimerRef.current) {
        clearTimeout(settingsTimerRef.current);
        settingsTimerRef.current = null;
      }

      return await flushCloudSettings(next);
    } catch {
      setStorageError("Could not save settings. An uploaded image may exceed browser storage limits.");
      return { ok: false, mode: "local", error: "Browser storage error" };
    }
  }

  function persistEntriesLocal(updater) {
    try {
      let nextList = [];
      setEntryState((prev) => {
        nextList = typeof updater === "function" ? updater(prev.entries) : updater;
        writeEntries(nextList);
        return { entries: nextList, error: "" };
      });
      return { ok: true, entries: nextList };
    } catch {
      setStorageError("Could not save registrations in this browser.");
      return { ok: false, entries: [] };
    }
  }

  async function handleRegister(entry, screenshotFile) {
    const res = await createCloudEntry(entry, screenshotFile);
    if (res.mode === "error") {
      setStorageError(`Registration could not sync to Supabase: ${res.error}`);
      return { ok: false, error: res.error };
    }
    const savedEntry = res.entry || entry;
    const localRes = persistEntriesLocal((prev) => [
      savedEntry,
      ...prev.filter((item) => item.id !== savedEntry.id),
    ]);
    setStorageError("");
    return { ok: localRes.ok, error: "" };
  }

  async function handleUpdateEntry(id, changes) {
    const existingEntry = entryState.entries.find((entry) => entry.id === id);
    const mergedChanges =
      "position" in changes
        ? {
            ...changes,
            extras: {
              ...(existingEntry?.extras && typeof existingEntry.extras === "object" ? existingEntry.extras : {}),
              ...(changes.extras && typeof changes.extras === "object" ? changes.extras : {}),
              __position: Math.max(0, Math.trunc(Number(changes.position) || 0)),
            },
          }
        : changes;
    persistEntriesLocal((prev) =>
      prev.map((entry) => (entry.id === id ? { ...entry, ...mergedChanges } : entry)),
    );
    const res = await updateCloudEntry(id, mergedChanges, existingEntry?.extras ?? null);
    if (!res.ok && res.error) {
      setStorageError(`Updated locally, Supabase sync failed: ${res.error}`);
      return { ok: false, error: res.error };
    }
    setStorageError("");
    return { ok: true, error: "" };
  }

  async function handleDeleteEntry(id) {
    persistEntriesLocal((prev) => prev.filter((entry) => entry.id !== id));
    const res = await deleteCloudEntry(id);
    if (!res.ok && res.error) {
      setStorageError(`Deleted locally, Supabase sync failed: ${res.error}`);
    } else {
      setStorageError("");
    }
  }

  async function handleResetAllPoints(matchCount = 5) {
    const count = Math.min(12, Math.max(1, Math.trunc(Number(matchCount) || 5)));
    const blankMatches = Object.fromEntries(
      Array.from({ length: count }, (_, idx) => [`m${idx + 1}`, emptyMatchScore()]),
    );
    const currentList = entryState.entries;
    const updates = currentList.map((entry) => {
      const nextExtras = {
        ...(entry.extras && typeof entry.extras === "object" ? entry.extras : {}),
        __position: 0,
        __matches: blankMatches,
      };
      return {
        id: entry.id,
        existingExtras: entry.extras ?? null,
        changes: {
          points: 0,
          kills: 0,
          booyahs: 0,
          position: 0,
          extras: nextExtras,
        },
      };
    });

    persistEntriesLocal((prev) =>
      prev.map((entry) => {
        const match = updates.find((u) => u.id === entry.id);
        return match ? { ...entry, ...match.changes } : entry;
      }),
    );

    const results = await Promise.all(
      updates.map((item) => updateCloudEntry(item.id, item.changes, item.existingExtras)),
    );
    const failed = results.find((res) => !res.ok && res.error);
    if (failed) {
      setStorageError(`Reset locally, Supabase sync failed: ${failed.error}`);
      return { ok: false, error: failed.error };
    }
    setStorageError("");
    return { ok: true, error: "" };
  }

  function openAdmin() {
    setView("admin");
    syncFromCloud();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function exitAdmin() {
    setView("public");
    syncFromCloud();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSignOut() {
    const supabase = getSupabase();
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    sessionStorage.removeItem("wipeout-local-admin");
    setSession(null);
  }

  function handleAuthSuccess(nextSession) {
    sessionStorage.removeItem("wipeout-local-admin");
    setSession(nextSession);
    syncFromCloud();
  }

  return view === "admin" ? (
    <AdminPage
      settings={settings}
      entries={entryState.entries}
      storageError={storageError}
      session={session}
      onAuthSuccess={handleAuthSuccess}
      onSignOut={handleSignOut}
      onSaveSettings={persistSettings}
      onAddEntry={(entry) => handleRegister(entry, null)}
      onUpdateEntry={handleUpdateEntry}
      onResetAllPoints={handleResetAllPoints}
      onDeleteEntry={handleDeleteEntry}
      onSyncNow={syncFromCloud}
      onExit={exitAdmin}
    />
  ) : (
    <PublicPage
      settings={settings}
      entries={entryState.entries}
      supabaseConnected={supabaseConnected}
      onRegister={handleRegister}
      onOpenAdmin={openAdmin}
    />
  );
}
