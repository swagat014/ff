import { useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crown,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Flame,
  ImagePlus,
  Layout,
  LogOut,
  Minus,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  SlidersHorizontal,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
} from "lucide-react";
import AdminLogin from "./components/AdminLogin.jsx";
import RulebookViewer from "./components/RulebookViewer.jsx";
import { clearLocalPdf, formatFileSize, saveLocalPdf } from "./lib/pdfStorage";
import { getSupabase, uploadAssetToSupabase } from "./lib/supabaseClient";
import {
  DEFAULT_GROUPS,
  buildPaymentUri,
  calculateMatchPoints,
  compressImage,
  defaultSettings,
  formatFee,
  formatPlacement,
  getEntryGroup,
  getEntryMatches,
  getPlacementPoints,
  sortedEntries,
  summarizeMatches,
} from "./store";

const TABS = [
  { id: "entries", label: "Squads & Points", icon: Users },
  { id: "rules", label: "Rule Book PDFs", icon: FileText },
  { id: "branding", label: "Hero & Site", icon: Layout },
  { id: "form", label: "Form Builder", icon: SlidersHorizontal },
  { id: "qr", label: "Payment & QR", icon: QrCode },
  { id: "contacts", label: "Contacts & Footer", icon: Phone },
];

export default function AdminPage({
  settings,
  entries,
  storageError,
  session,
  onAuthSuccess,
  onSignOut,
  onSaveSettings,
  onAddEntry,
  onUpdateEntry,
  onResetAllPoints,
  onDeleteEntry,
  onSyncNow,
  onExit,
}) {
  const [tab, setTab] = useState("entries");
  const [saveBanner, setSaveBanner] = useState("");
  const [draftSettings, setDraftSettings] = useState(settings);
  const [dirtySettings, setDirtySettings] = useState(false);
  const [pendingEntries, setPendingEntries] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!dirtySettings) {
      setDraftSettings(settings);
    }
  }, [settings, dirtySettings]);

  const isAuthed = Boolean(session?.user);

  if (!isAuthed) {
    return <AdminLogin onAuthSuccess={onAuthSuccess} onExit={onExit} />;
  }

  const pendingCount = entries.filter((e) => (e.paymentStatus || "pending") === "pending").length;
  const activeTabObj = TABS.find((t) => t.id === tab) || TABS[0];
  const pendingEntryCount = Object.keys(pendingEntries).length;
  const hasUnsaved = dirtySettings || pendingEntryCount > 0;

  function updateDraftSettings(next) {
    setDraftSettings(next);
    setDirtySettings(true);
    setSaveBanner("");
  }

  function stageEntryChanges(id, changes) {
    setPendingEntries((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), ...changes },
    }));
    setSaveBanner("");
  }

  async function commitAllChanges() {
    if (!hasUnsaved || saving) return;
    setSaving(true);
    let anyFail = false;
    let savedMode = "supabase";

    try {
      if (dirtySettings) {
        const res = await onSaveSettings(draftSettings);
        if (!res?.ok) anyFail = true;
        if (res?.mode) savedMode = res.mode;
      }

      const entryIds = Object.keys(pendingEntries);
      for (const id of entryIds) {
        const res = await onUpdateEntry(id, pendingEntries[id]);
        if (res && res.ok === false) anyFail = true;
      }

      if (!anyFail) {
        setDirtySettings(false);
        setPendingEntries({});
        setSaveBanner(
          `All changes saved (${savedMode === "supabase" ? "Synced to Supabase" : "Saved locally"})`,
        );
        setTimeout(() => setSaveBanner(""), 3200);
      }
    } finally {
      setSaving(false);
    }
  }

  async function commitSingleEntry(id) {
    const changes = pendingEntries[id];
    if (!changes || saving) return;
    setSaving(true);
    try {
      const res = await onUpdateEntry(id, changes);
      if (!res || res.ok !== false) {
        setPendingEntries((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setSaveBanner("Squad changes saved & synced.");
        setTimeout(() => setSaveBanner(""), 2800);
      }
    } finally {
      setSaving(false);
    }
  }

  function discardAllChanges() {
    setDraftSettings(settings);
    setDirtySettings(false);
    setPendingEntries({});
    setSaveBanner("");
  }

  async function resetAllSquadPoints(matchCount) {
    if (saving || !entries.length || !onResetAllPoints) return;
    if (
      !window.confirm(
        `Reset points, eliminations, booyahs, and positions to 0 for ALL ${entries.length} squads across all matches?`,
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      const res = await onResetAllPoints(matchCount);
      if (res?.ok !== false) {
        setPendingEntries({});
        setSaveBanner("All squad points reset to 0 & synced.");
        setTimeout(() => setSaveBanner(""), 3200);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin">
      <div className="admin-shell">
        <aside className="admin-sidebar">
          <div className="admin-sidebar-top">
            <div className="admin-brand">
              <span className="admin-brand-icon">
                <Crown size={18} />
              </span>
              <div>
                <strong>{draftSettings.heroBrand || "WIPEOUT"}</strong>
                <small>Admin Command</small>
              </div>
            </div>

            <nav className="admin-nav" aria-label="Admin sections">
              {TABS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={tab === item.id ? "on" : ""}
                    onClick={() => setTab(item.id)}
                  >
                    <span>
                      <Icon size={16} />
                      {item.label}
                    </span>
                    {item.id === "entries" && pendingCount > 0 && (
                      <em className="nav-badge" style={{ fontStyle: "normal" }}>
                        {pendingCount}
                      </em>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="admin-sidebar-foot">
            <div className="admin-user-chip">
              <small>Signed In Admin</small>
              <strong title={session?.user?.email}>{session?.user?.email}</strong>
            </div>
            <button className="text-btn" type="button" onClick={onExit} style={{ justifyContent: "center" }}>
              <ArrowLeft size={14} /> Public Site
            </button>
            <button className="text-btn danger-btn" type="button" onClick={onSignOut} style={{ justifyContent: "center" }}>
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </aside>

        <div className="admin-main">
          <header className="admin-topbar">
            <div className="admin-topbar-title">
              <Flame size={17} style={{ color: "#ff7a18" }} />
              <strong>{activeTabObj.label}</strong>
            </div>

            <div className="admin-topbar-actions">
              <button
                className="btn-fire desktop-save-btn"
                style={{ height: 34, padding: "0 14px", fontSize: 12.5, opacity: hasUnsaved ? 1 : 0.55 }}
                type="button"
                disabled={!hasUnsaved || saving}
                onClick={commitAllChanges}
              >
                <Save size={13} /> {saving ? "Saving..." : "Save Changes"}
              </button>
              <button className="text-btn" type="button" onClick={onSyncNow} title="Sync from Supabase">
                <RefreshCw size={13} /> <span>Sync</span>
              </button>
              <button className="text-btn" type="button" onClick={onExit} title="Back to Public Site">
                <ArrowLeft size={13} /> <span>Site</span>
              </button>
              <button className="text-btn danger-btn" type="button" onClick={onSignOut} title="Sign Out">
                <LogOut size={13} /> <span>Out</span>
              </button>
            </div>
          </header>

          <div className="admin-mobile-tabs" role="tablist">
            {TABS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={tab === item.id ? "on" : ""}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={14} /> {item.label}
                </button>
              );
            })}
          </div>

          <main className="admin-content">
            {hasUnsaved && (
              <div className="save-bar" role="region" aria-label="Unsaved changes">
                <span className="save-bar-info">
                  <Flame size={15} />
                  You have unsaved changes. Tap Save Changes to publish.
                </span>
                <div className="save-bar-actions">
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ height: 36, padding: "0 14px" }}
                    onClick={discardAllChanges}
                    disabled={saving}
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    className="btn-fire"
                    style={{ height: 36, padding: "0 16px" }}
                    onClick={commitAllChanges}
                    disabled={saving}
                  >
                    <Save size={14} /> {saving ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </div>
            )}

            {storageError && (
              <div className="alert bad admin-alert" role="alert">
                <X size={16} /> <span>{storageError}</span>
              </div>
            )}

            {saveBanner && (
              <div className="alert good admin-alert" role="status">
                <CheckCircle2 size={16} /> <span>{saveBanner}</span>
              </div>
            )}

            {tab === "entries" && (
              <EntriesTab
                settings={draftSettings}
                entries={entries}
                pendingEntries={pendingEntries}
                onSaveSettings={updateDraftSettings}
                onAddEntry={onAddEntry}
                onStageEntry={stageEntryChanges}
                onCommitEntry={commitSingleEntry}
                onResetAllPoints={resetAllSquadPoints}
                onDeleteEntry={onDeleteEntry}
                saving={saving}
              />
            )}

            {tab === "rules" && <RulesTab settings={draftSettings} onSaveSettings={updateDraftSettings} />}

            {tab === "branding" && <BrandingTab settings={draftSettings} onSaveSettings={updateDraftSettings} />}

            {tab === "form" && <FormTab settings={draftSettings} onSaveSettings={updateDraftSettings} />}

            {tab === "qr" && <QrTab settings={draftSettings} onSaveSettings={updateDraftSettings} />}

            {tab === "contacts" && <ContactsTab settings={draftSettings} onSaveSettings={updateDraftSettings} />}

            {tab !== "entries" && (
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18 }}>
                <button
                  type="button"
                  className="btn-fire"
                  disabled={!hasUnsaved || saving}
                  onClick={commitAllChanges}
                >
                  <Save size={15} /> {saving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

/* ==================== TAB 1: SQUADS & POINTS ==================== */
function EntriesTab({
  settings,
  entries,
  pendingEntries,
  onSaveSettings,
  onAddEntry,
  onStageEntry,
  onCommitEntry,
  onResetAllPoints,
  onDeleteEntry,
  saving,
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState("all");
  const [expandAllDetails, setExpandAllDetails] = useState(false);
  const [poolsOpen, setPoolsOpen] = useState(false);
  const [activeMatch, setActiveMatch] = useState(1);
  const [sortBy, setSortBy] = useState("points");
  const [autoCalc, setAutoCalc] = useState(true);
  const [lightboxImg, setLightboxImg] = useState(null);
  const [addOpen, setAddOpen] = useState(false);

  const matchCount = Math.min(12, Math.max(1, Math.trunc(Number(settings.matchCount || 5))));
  const selectedMatch = Math.min(activeMatch, matchCount);
  const groups = settings.groups?.length ? settings.groups : DEFAULT_GROUPS;

  function handleMatchCountChange(nextRaw) {
    const nextCount = Math.min(12, Math.max(1, Math.trunc(Number(nextRaw) || 5)));
    onSaveSettings({ ...settings, matchCount: nextCount });
    if (activeMatch > nextCount) {
      setActiveMatch(nextCount);
    }
    entries.forEach((entry) => {
      const current = { ...entry, ...(pendingEntries[entry.id] || {}) };
      if (!current.extras?.__matches) return;
      const matchesMap = getEntryMatches(current, nextCount);
      const totals = summarizeMatches(matchesMap, nextCount);
      if (
        totals.points !== Number(current.points || 0) ||
        totals.kills !== Number(current.kills || 0) ||
        totals.booyahs !== Number(current.booyahs || 0) ||
        totals.position !== Number(current.position || 0)
      ) {
        onStageEntry(entry.id, {
          ...totals,
          extras: {
            ...(current.extras || {}),
            __matches: matchesMap,
            __position: totals.position,
          },
        });
      }
    });
  }
  const verified = entries.filter((entry) => entry.paymentStatus === "verified").length;
  const pending = entries.filter((entry) => (entry.paymentStatus || "pending") === "pending").length;
  const rejected = entries.filter((entry) => entry.paymentStatus === "rejected").length;
  const totalPoints = entries.reduce((sum, entry) => sum + Number(entry.points || 0), 0);
  const totalKills = entries.reduce((sum, entry) => sum + Number(entry.kills || 0), 0);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = [...entries].sort((a, b) => {
      if (sortBy === "points") {
        const diff =
          Number(b.points || 0) - Number(a.points || 0) ||
          Number(b.booyahs || 0) - Number(a.booyahs || 0) ||
          Number(b.kills || 0) - Number(a.kills || 0);
        if (diff !== 0) return diff;
        return String(a.teamName || "").localeCompare(String(b.teamName || ""));
      }
      if (sortBy === "slot") {
        const sa = String(a.slotLabel || "");
        const sb = String(b.slotLabel || "");
        if (sa && !sb) return -1;
        if (!sa && sb) return 1;
        const cmp = sa.localeCompare(sb, undefined, { numeric: true });
        if (cmp !== 0) return cmp;
      }
      if (sortBy === "name") {
        return String(a.teamName || "").localeCompare(String(b.teamName || ""));
      }
      return String(b.submittedAt).localeCompare(String(a.submittedAt));
    });

    return list.filter((entry) => {
      if (statusFilter !== "all" && (entry.paymentStatus || "pending") !== statusFilter) {
        return false;
      }
      if (groupFilter !== "all" && getEntryGroup(entry, groups) !== groupFilter) {
        return false;
      }
      if (!needle) return true;
      return JSON.stringify(entry).toLowerCase().includes(needle);
    });
  }, [entries, query, statusFilter, groupFilter, groups, sortBy]);

  function exportCsv() {
    const matchHeaders = [];
    for (let i = 1; i <= matchCount; i += 1) {
      matchHeaders.push(`M${i} Pos`, `M${i} Elim`, `M${i} Booyah`, `M${i} Pts`);
    }
    const headers = [
      "Rank",
      "Team Name",
      "Group",
      "Slot",
      "Payment Status",
      ...matchHeaders,
      "Total Booyah",
      "Total Elimination",
      "Latest Position",
      "Total Points",
      "IGL Name",
      "IGL IGN",
      "IGL UID",
      "Contact",
      "Roster & Substitute",
      "Submitted At",
    ];
    const escape = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const mergedEntries = entries.map((e) => ({ ...e, ...(pendingEntries[e.id] || {}) }));
    const ranked = sortedEntries(mergedEntries);
    const rows = ranked.map((e, idx) => {
      const grp = getEntryGroup(e, groups);
      const matchesMap = getEntryMatches(e, matchCount);
      const totals = summarizeMatches(matchesMap, matchCount);
      const matchCols = [];
      for (let i = 1; i <= matchCount; i += 1) {
        const m = matchesMap[`m${i}`] || { position: 0, kills: 0, booyahs: 0, points: 0 };
        matchCols.push(m.position ? formatPlacement(m.position) : "—", m.kills || 0, m.booyahs || 0, m.points || 0);
      }
      return [
        idx + 1,
        e.teamName,
        grp ? `Group ${grp}` : "",
        e.slotLabel || "",
        e.paymentStatus || "pending",
        ...matchCols,
        totals.booyahs,
        totals.kills,
        totals.position ? formatPlacement(totals.position) : "—",
        totals.points,
        e.iglName || "",
        e.iglIgn || "",
        e.iglUid || "",
        e.contact || "",
        (e.players || [])
          .map((p) => `${p.role === "substitute" ? "[SUB] " : ""}${p.ign}(${p.uid})`)
          .join(" | "),
        e.submittedAt || "",
      ];
    });
    const csv = "\uFEFF" + [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "wipeout-points-table.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section>
      <div className="stat-row">
        <Stat icon={<Users size={15} />} label="Total Squads" value={entries.length} />
        <Stat icon={<BadgeCheck size={15} />} label="Verified" value={verified} />
        <Stat icon={<Shield size={15} />} label="Pending" value={pending} />
        <Stat icon={<Trophy size={15} />} label="Points" value={totalPoints} />
        <Stat icon={<Flame size={15} />} label="Eliminations" value={totalKills} />
      </div>

      <div className="admin-card-box admin-controls-bar" style={{ marginTop: 14 }}>
        <div className="admin-toggle-stack">
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.registrationOpen}
              onChange={(e) => onSaveSettings({ ...settings, registrationOpen: e.target.checked })}
            />
            <span>
              <strong>Registration Open</strong> — Accept new squad signups on the public site
            </span>
          </label>
          <div className="points-visibility-row">
            <span className={`pill ${settings.showPointsTable ? "pill-live" : "pill-hidden"}`}>
              {settings.showPointsTable ? "Points Table: Live" : "Points Table: Hidden"}
            </span>
            <span className="muted" style={{ fontSize: 12.5 }}>
              {settings.showPointsTable
                ? "Public standings & podium are visible."
                : "Public page shows 'Points table will be live soon'."}
            </span>
          </div>
        </div>

        <div className="pair">
          <button
            type="button"
            className={settings.showPointsTable ? "btn-ghost" : "btn-fire"}
            style={{ height: 36, padding: "0 14px" }}
            onClick={() => onSaveSettings({ ...settings, showPointsTable: !settings.showPointsTable })}
          >
            {settings.showPointsTable ? <EyeOff size={14} /> : <Eye size={14} />}
            {settings.showPointsTable ? "Hide Points Table" : "Show Points Table"}
          </button>
          <button
            type="button"
            className={`btn-ghost ${poolsOpen ? "is-active" : ""}`}
            style={{ height: 36, padding: "0 14px" }}
            onClick={() => setPoolsOpen((prev) => !prev)}
          >
            <Users size={14} /> {poolsOpen ? "Hide Group Pools" : "Group Pools (A/B)"}
          </button>
          <button type="button" className="btn-fire" style={{ height: 36, padding: "0 14px" }} onClick={() => setAddOpen(true)}>
            <Plus size={14} /> Add Squad
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ height: 36, padding: "0 14px" }}
            onClick={exportCsv}
            disabled={!entries.length}
          >
            <Download size={14} /> Download CSV
          </button>
        </div>
      </div>

      {poolsOpen && (
        <GroupPoolsEditor settings={settings} groups={groups} onSaveSettings={onSaveSettings} />
      )}

      <div className="admin-tools">
        <div>
          <h2>Squads &amp; Live Scoring</h2>
          <p>Pick finishing Position and Eliminations — total Points auto-calculate right away.</p>
        </div>

        <div className="scoring-toolbar-right">
          <button
            type="button"
            className="icon-chip-btn"
            style={{ height: 38, padding: "0 14px" }}
            onClick={exportCsv}
            disabled={!entries.length}
            title="Download all squad points and match breakdown as CSV"
          >
            <Download size={14} />
            <span>Download Points CSV</span>
          </button>

          <button
            type="button"
            className="danger"
            style={{ height: 38, padding: "0 14px" }}
            onClick={() => onResetAllPoints(matchCount)}
            disabled={!entries.length || saving}
            title="Reset points, eliminations, booyahs, and positions to 0 for all squads"
          >
            <RotateCcw size={14} />
            <span>Reset All Points</span>
          </button>

          <button
            type="button"
            className={`icon-chip-btn ${expandAllDetails ? "is-active" : ""}`}
            style={{ height: 38, padding: "0 14px" }}
            onClick={() => setExpandAllDetails((prev) => !prev)}
          >
            {expandAllDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            <span>{expandAllDetails ? "Compact Rows" : "Show All Details"}</span>
          </button>

          <label className="sort-select-wrap">
            <span>Sort</span>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort squads">
              <option value="points">Points (Rank)</option>
              <option value="newest">Newest First</option>
              <option value="slot">Slot Number</option>
              <option value="name">Team A–Z</option>
            </select>
          </label>
        </div>
      </div>

      <div className="scoring-filter-row">
        <label className="search">
          <Search size={14} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search squad, UID, IGN, slot..."
            aria-label="Search registrations"
          />
        </label>

        <div className="filter-pills">
          {[
            { id: "all", label: `All (${entries.length})` },
            { id: "pending", label: `Pending (${pending})` },
            { id: "verified", label: `Verified (${verified})` },
            { id: "rejected", label: `Rejected (${rejected})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              className={statusFilter === item.id ? "active" : ""}
              onClick={() => setStatusFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="filter-pills">
          {[
            { id: "all", label: "All Pools" },
            ...groups.map((group, idx) => {
              const code = group.code || String.fromCharCode(65 + idx);
              return { id: code, label: group.name || `Group ${code}` };
            }),
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              className={groupFilter === item.id ? "active" : ""}
              onClick={() => setGroupFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="scoring-rules-strip">
        <div className="scoring-rules-pills">
          <span className="rule-chip highlight">1 Elim = 1 Pt</span>
          <span className="rule-chip">1st: 12</span>
          <span className="rule-chip">2nd: 9</span>
          <span className="rule-chip">3rd: 8</span>
          <span className="rule-chip">4th: 7</span>
          <span className="rule-chip">5th: 6</span>
          <span className="rule-chip">6th: 5</span>
          <span className="rule-chip">7th: 4</span>
          <span className="rule-chip">8th: 3</span>
          <span className="rule-chip">9th: 2</span>
          <span className="rule-chip">10th: 1</span>
          <span className="rule-chip">11th–12th: 0</span>
        </div>
        <label className="switch auto-calc-switch">
          <input type="checkbox" checked={autoCalc} onChange={(e) => setAutoCalc(e.target.checked)} />
          <span>
            <strong>Auto-Calc Points</strong> (Pos + Elim)
          </span>
        </label>
      </div>

      <div className="match-bar-admin">
        <div className="match-tabs-list" role="tablist" aria-label="Select match to score">
          {Array.from({ length: matchCount }, (_, idx) => {
            const mNum = idx + 1;
            return (
              <button
                key={mNum}
                type="button"
                role="tab"
                aria-selected={selectedMatch === mNum}
                className={`match-tab-btn ${selectedMatch === mNum ? "active" : ""}`}
                onClick={() => setActiveMatch(mNum)}
              >
                Match {mNum}
              </button>
            );
          })}
        </div>

        <div className="match-count-control">
          <span>Matches</span>
          <div className="match-count-box">
            <button
              type="button"
              aria-label="Decrease number of matches"
              disabled={matchCount <= 1}
              onClick={() => handleMatchCountChange(matchCount - 1)}
            >
              <Minus size={13} />
            </button>
            <b>{matchCount}</b>
            <button
              type="button"
              aria-label="Increase number of matches"
              disabled={matchCount >= 12}
              onClick={() => handleMatchCountChange(matchCount + 1)}
            >
              <Plus size={13} />
            </button>
          </div>
        </div>
      </div>

      {filtered.length ? (
        <div className="score-board-admin">
          <div className="score-table-head">
            <span>#</span>
            <span>Squad</span>
            <span>Match {selectedMatch}: Position · Elim · Booyah · Pts</span>
            <span>Actions</span>
          </div>
          {filtered.map((entry, idx) => (
            <ScoreRow
              key={entry.id}
              rank={idx + 1}
              entry={entry}
              pendingChanges={pendingEntries[entry.id]}
              settings={settings}
              groups={groups}
              matchCount={matchCount}
              selectedMatch={selectedMatch}
              onSelectMatch={setActiveMatch}
              autoCalc={autoCalc}
              forceExpanded={expandAllDetails}
              onStageEntry={onStageEntry}
              onCommitEntry={onCommitEntry}
              onDeleteEntry={onDeleteEntry}
              onOpenImage={(src, title) => setLightboxImg({ src, title })}
              saving={saving}
            />
          ))}
        </div>
      ) : (
        <div className="board-empty">
          <Users size={26} />
          <strong>{entries.length ? "NO MATCHING SQUADS" : "NO SQUADS REGISTERED YET"}</strong>
          <span>New squad submissions appear here automatically, or click Add Squad above.</span>
        </div>
      )}

      {lightboxImg && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-box" style={{ maxWidth: 680 }}>
            <div className="modal-head">
              <strong>PAYMENT SCREENSHOT — {lightboxImg.title}</strong>
              <button type="button" className="pdf-btn" onClick={() => setLightboxImg(null)}>
                <X size={15} /> Close
              </button>
            </div>
            <div className="modal-body-img">
              <img src={lightboxImg.src} alt={`Payment screenshot for ${lightboxImg.title}`} />
            </div>
          </div>
        </div>
      )}

      {addOpen && (
        <AddSquadModal
          onClose={() => setAddOpen(false)}
          onAdd={async (entry) => {
            await onAddEntry(entry);
            setAddOpen(false);
          }}
        />
      )}
    </section>
  );
}

function GroupPoolsEditor({ settings, groups, onSaveSettings }) {
  function updateGroup(idx, patch) {
    const next = groups.map((g, i) => (i === idx ? { ...g, ...patch } : g));
    onSaveSettings({ ...settings, groups: next });
  }

  return (
    <div className="admin-card-box pools-editor-box" style={{ marginTop: 14 }}>
      <div className="pools-editor-head">
        <div>
          <span className="kicker" style={{ marginBottom: 4 }}>
            TOURNAMENT POOLS (GROUP A &amp; GROUP B)
          </span>
          <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
            Displayed directly below the Points Table on the public page. Enter one squad name per line, then click Save Changes.
          </p>
        </div>
        <div className="pair">
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.showGroups !== false}
              onChange={(e) => onSaveSettings({ ...settings, showGroups: e.target.checked })}
            />
            <span>Show Pools</span>
          </label>
          <button
            type="button"
            className="btn-ghost"
            style={{ height: 34, padding: "0 12px", fontSize: 12 }}
            onClick={() =>
              onSaveSettings({
                ...settings,
                groups: DEFAULT_GROUPS.map((g) => ({ ...g, teams: [...g.teams] })),
              })
            }
          >
            <RotateCcw size={13} /> Reset Default Pools
          </button>
        </div>
      </div>

      <label className="field" style={{ marginTop: 12 }}>
        <span>Pools Section Title</span>
        <input
          value={settings.groupsTitle || ""}
          onChange={(e) => onSaveSettings({ ...settings, groupsTitle: e.target.value })}
          placeholder="GROUP POOLS"
        />
      </label>

      <div className="admin-grid-2" style={{ marginTop: 12 }}>
        {groups.map((group, idx) => (
          <div className="pool-editor-col" key={group.id || idx}>
            <label className="field">
              <span>Pool {group.code || String.fromCharCode(65 + idx)} Heading</span>
              <input
                value={group.name || ""}
                onChange={(e) => updateGroup(idx, { name: e.target.value })}
                placeholder={`GROUP ${String.fromCharCode(65 + idx)}`}
              />
            </label>
            <label className="field" style={{ marginTop: 10 }}>
              <span>Squads (one per line · {(group.teams || []).length} teams)</span>
              <textarea
                rows={9}
                value={(group.teams || []).join("\n")}
                onChange={(e) =>
                  updateGroup(idx, {
                    teams: e.target.value.split(/\r?\n/).map((line) => line.trim()),
                  })
                }
                onBlur={(e) =>
                  updateGroup(idx, {
                    teams: e.target.value
                      .split(/\r?\n/)
                      .map((line) => line.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="One squad name per line"
              />
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

function AddSquadModal({ onClose, onAdd }) {
  const [teamName, setTeamName] = useState("");
  const [iglName, setIglName] = useState("");
  const [iglIgn, setIglIgn] = useState("");
  const [iglUid, setIglUid] = useState("");
  const [contact, setContact] = useState("");
  const [slotLabel, setSlotLabel] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("verified");

  async function submit(e) {
    e.preventDefault();
    if (!teamName.trim()) return;
    await onAdd({
      id: crypto.randomUUID(),
      submittedAt: new Date().toISOString(),
      teamName: teamName.trim(),
      iglName: iglName.trim(),
      iglIgn: iglIgn.trim(),
      iglUid: iglUid.trim(),
      contact: contact.trim(),
      slotLabel: slotLabel.trim(),
      players: [],
      extras: {},
      paymentScreenshotName: "",
      paymentScreenshotDataUrl: "",
      paymentStatus,
      booyahs: 0,
      kills: 0,
      position: 0,
      points: 0,
    });
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-box" style={{ maxWidth: 520 }}>
        <div className="modal-head">
          <strong>ADD SQUAD MANUALLY</strong>
          <button type="button" className="pdf-btn" onClick={onClose}>
            <X size={15} /> Close
          </button>
        </div>
        <form onSubmit={submit} style={{ padding: 20 }}>
          <div className="fields" style={{ marginTop: 0 }}>
            <label className="field">
              <span>Squad Name *</span>
              <input required value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="e.g. NOVA SQUAD" />
            </label>
            <label className="field">
              <span>Slot Tag</span>
              <input value={slotLabel} onChange={(e) => setSlotLabel(e.target.value)} placeholder="Slot 01" />
            </label>
            <label className="field">
              <span>IGL Name</span>
              <input value={iglName} onChange={(e) => setIglName(e.target.value)} placeholder="Captain name" />
            </label>
            <label className="field">
              <span>IGL In-Game Name</span>
              <input value={iglIgn} onChange={(e) => setIglIgn(e.target.value)} placeholder="In-game name" />
            </label>
            <label className="field">
              <span>IGL UID</span>
              <input value={iglUid} onChange={(e) => setIglUid(e.target.value)} placeholder="Numeric UID" />
            </label>
            <label className="field">
              <span>Contact</span>
              <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Phone number" />
            </label>
          </div>
          <label className="field" style={{ marginTop: 12 }}>
            <span>Payment Status</span>
            <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
              <option value="verified">Verified</option>
              <option value="pending">Pending</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-fire">
              <Plus size={14} /> Add to Tournament
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Stat({ icon, label, value }) {
  return (
    <div className="stat">
      <div className="stat-top">{icon}</div>
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}

const POSITION_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function buildScoreHandlers({
  entry,
  current,
  matchesMap,
  activeMatchKey,
  matchScore,
  matchCount,
  autoCalc,
  onStageEntry,
}) {
  function commitMatchPatch(matchPatch) {
    const nextMatch = { ...matchScore, ...matchPatch };
    const nextMatches = { ...matchesMap, [activeMatchKey]: nextMatch };
    const totals = summarizeMatches(nextMatches, matchCount);
    onStageEntry(entry.id, {
      ...totals,
      extras: {
        ...(current.extras && typeof current.extras === "object" ? current.extras : {}),
        __matches: nextMatches,
        __position: totals.position,
      },
    });
  }

  return {
    changeBooyah(val) {
      commitMatchPatch({ booyahs: Math.max(0, Math.trunc(Number(val) || 0)) });
    },
    changeElim(val) {
      const kills = Math.max(0, Math.trunc(Number(val) || 0));
      if (autoCalc) {
        commitMatchPatch({ kills, points: calculateMatchPoints(matchScore.position, kills) });
      } else {
        commitMatchPatch({ kills });
      }
    },
    changePosition(val) {
      const position = Math.max(0, Math.trunc(Number(val) || 0));
      const patch = { position };
      if (autoCalc) {
        patch.points = calculateMatchPoints(position, matchScore.kills);
        if (position === 1 && Number(matchScore.booyahs || 0) === 0) {
          patch.booyahs = 1;
        } else if (position !== 1 && Number(matchScore.booyahs || 0) === 1 && Number(matchScore.position || 0) === 1) {
          patch.booyahs = 0;
        }
      }
      commitMatchPatch(patch);
    },
    changePoints(val) {
      commitMatchPatch({ points: Math.max(0, Math.trunc(Number(val) || 0)) });
    },
  };
}

function PositionSelector({ label = "Pos", value, onChange, tone = "pos" }) {
  const num = Math.max(0, Math.trunc(Number(value || 0)));
  return (
    <div className={`stepper stepper-${tone}`}>
      <span>{label}</span>
      <select
        className="pos-select"
        value={num}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
      >
        <option value={0}>— (0 pts)</option>
        {POSITION_OPTIONS.map((p) => (
          <option key={p} value={p}>
            {formatPlacement(p)} (+{getPlacementPoints(p)} pts)
          </option>
        ))}
      </select>
    </div>
  );
}

function ScoreStepper({ label, value, onChange, tone = "", hideLabel = false }) {
  const num = Math.max(0, Number(value || 0));
  return (
    <div className={`stepper ${tone ? `stepper-${tone}` : ""}`}>
      {!hideLabel && <span>{label}</span>}
      <div className="stepper-box">
        <button
          type="button"
          className="stepper-btn"
          aria-label={`Decrease ${label}`}
          onClick={() => onChange(Math.max(0, num - 1))}
        >
          <Minus size={13} />
        </button>
        <input
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          value={num}
          onFocus={(event) => event.target.select()}
          onChange={(event) => onChange(Math.max(0, Math.trunc(Number(event.target.value) || 0)))}
          aria-label={label}
        />
        <button
          type="button"
          className="stepper-btn"
          aria-label={`Increase ${label}`}
          onClick={() => onChange(num + 1)}
        >
          <Plus size={13} />
        </button>
      </div>
    </div>
  );
}

function SquadDetailsContent({ entry, current, settings, editing, onStageEntry, onOpenImage }) {
  const extraLabels = Object.fromEntries(settings.customFields.map((field) => [field.id, field.label]));
  const extras = Object.entries(current.extras || {}).filter(
    ([key, value]) => !key.startsWith("__") && String(value || "").trim(),
  );

  return (
    <>
      {editing ? (
        <div className="squad-edit-box">
          <div className="fields" style={{ marginTop: 0 }}>
            <label className="field">
              <span>Squad Name</span>
              <input
                value={current.teamName || ""}
                onChange={(e) => onStageEntry(entry.id, { teamName: e.target.value })}
                required
              />
            </label>
            <label className="field">
              <span>Slot Tag</span>
              <input
                value={current.slotLabel || ""}
                placeholder="Slot 01"
                onChange={(e) => onStageEntry(entry.id, { slotLabel: e.target.value })}
              />
            </label>
            <label className="field">
              <span>IGL Name</span>
              <input
                value={current.iglName || ""}
                onChange={(e) => onStageEntry(entry.id, { iglName: e.target.value })}
              />
            </label>
            <label className="field">
              <span>IGL IGN</span>
              <input
                value={current.iglIgn || ""}
                onChange={(e) => onStageEntry(entry.id, { iglIgn: e.target.value })}
              />
            </label>
            <label className="field">
              <span>IGL UID</span>
              <input
                value={current.iglUid || ""}
                onChange={(e) => onStageEntry(entry.id, { iglUid: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Contact</span>
              <input
                value={current.contact || ""}
                onChange={(e) => onStageEntry(entry.id, { contact: e.target.value })}
              />
            </label>
          </div>
        </div>
      ) : (
        <div className="detail-grid">
          <Detail label="IGL Name" value={current.iglName} />
          <Detail label="IGL In-Game" value={current.iglIgn} />
          <Detail label="IGL UID" value={current.iglUid} />
          <Detail label="Contact" value={current.contact} />
          {extras.map(([key, value]) => (
            <Detail key={key} label={extraLabels[key] || "Extra"} value={value} />
          ))}
        </div>
      )}

      {(current.players || []).length > 0 && (
        <div className="mini-roster">
          {current.players.map((player, index) => (
            <span key={`${entry.id}-${index}`}>
              <b>{player.role === "substitute" ? "SUB" : `P${String(index + 2).padStart(2, "0")}`}</b>
              {player.ign || "—"}
              <small>UID {player.uid || "—"}</small>
            </span>
          ))}
        </div>
      )}

      {current.paymentScreenshotDataUrl && (
        <button
          type="button"
          className="shot"
          onClick={() => onOpenImage(current.paymentScreenshotDataUrl, current.teamName)}
        >
          <img src={current.paymentScreenshotDataUrl} alt={`Payment screenshot for ${current.teamName}`} />
          <small>{current.paymentScreenshotName || "Tap to enlarge screenshot"}</small>
        </button>
      )}
    </>
  );
}

function ScoreRow({
  rank,
  entry,
  pendingChanges,
  settings,
  groups,
  matchCount,
  selectedMatch,
  onSelectMatch,
  autoCalc,
  forceExpanded,
  onStageEntry,
  onCommitEntry,
  onDeleteEntry,
  onOpenImage,
  saving,
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const isExpanded = forceExpanded || expanded;
  const current = { ...entry, ...(pendingChanges || {}) };
  const isDirty = Boolean(pendingChanges && Object.keys(pendingChanges).length > 0);
  const status = current.paymentStatus || "pending";
  const matchesMap = getEntryMatches(current, matchCount);
  const activeMatchKey = `m${selectedMatch}`;
  const matchScore = matchesMap[activeMatchKey] || { position: 0, kills: 0, booyahs: 0, points: 0 };
  const totals = summarizeMatches(matchesMap, matchCount);
  const handlers = buildScoreHandlers({
    entry,
    current,
    matchesMap,
    activeMatchKey,
    matchScore,
    matchCount,
    autoCalc,
    onStageEntry,
  });
  const posPts = getPlacementPoints(matchScore.position);
  const elimPts = Math.max(0, Number(matchScore.kills || 0));
  const entryGroup = getEntryGroup(current, groups);

  return (
    <article className={`score-row-card ${isDirty ? "is-dirty" : ""}`}>
      <div className="score-row-main">
        <div className="score-row-rank">
          <span>#{String(rank).padStart(2, "0")}</span>
        </div>

        <div className="score-row-team">
          <div className="score-team-title">
            <strong>{current.teamName}</strong>
            {entryGroup ? (
              <em className={`slot-tag group-tag group-${entryGroup.toLowerCase()}`}>GRP {entryGroup}</em>
            ) : null}
            {current.slotLabel ? <em className="slot-tag">{current.slotLabel}</em> : null}
          </div>
          <div className="score-team-meta">
            <span>IGL: {current.iglIgn || current.iglName || "—"}</span>
            <select
              className={`status-select-chip status-${status}`}
              value={status}
              onChange={(event) => onStageEntry(entry.id, { paymentStatus: event.target.value })}
              aria-label={`Payment status for ${current.teamName}`}
            >
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          <div className="score-match-summary">
            <span className="score-total-pill">
              Total: <b>{totals.points}</b> PTS · {totals.kills} Elim · {totals.booyahs} Booyah
            </span>
            <div className="score-mini-matches">
              {Array.from({ length: matchCount }, (_, idx) => {
                const mNum = idx + 1;
                const m = matchesMap[`m${mNum}`] || { points: 0, position: 0, kills: 0, booyahs: 0 };
                const hasData = m.points > 0 || m.position > 0 || m.kills > 0 || m.booyahs > 0;
                return (
                  <button
                    key={mNum}
                    type="button"
                    className={`mini-match-chip ${selectedMatch === mNum ? "is-current" : ""} ${hasData ? "has-pts" : ""}`}
                    onClick={() => onSelectMatch(mNum)}
                    title={`Switch to Match ${mNum}`}
                  >
                    M{mNum}: {m.points}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="score-mobile-pts-badge">
            <b>{totals.points}</b>
            <small>TOTAL PTS</small>
          </div>
        </div>

        <div className="score-steppers-grid">
          <PositionSelector label={`M${selectedMatch} Pos`} value={matchScore.position} onChange={handlers.changePosition} />
          <ScoreStepper label={`M${selectedMatch} Elim`} tone="elim" value={matchScore.kills} onChange={handlers.changeElim} />
          <ScoreStepper label={`M${selectedMatch} Booyah`} tone="booyah" value={matchScore.booyahs} onChange={handlers.changeBooyah} />
          <div className="points-stepper-col">
            <ScoreStepper label={`M${selectedMatch} Pts`} tone="pts" value={matchScore.points} onChange={handlers.changePoints} />
            <small className="points-calc-hint">
              {posPts} pos + {elimPts} elim
            </small>
          </div>
        </div>

        <div className="score-row-actions">
          {current.paymentScreenshotDataUrl && (
            <button
              type="button"
              className="icon-chip-btn"
              title="View payment screenshot"
              onClick={() => onOpenImage(current.paymentScreenshotDataUrl, current.teamName)}
            >
              <Eye size={14} /> <span>Proof</span>
            </button>
          )}
          <button
            type="button"
            className="icon-chip-btn"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={isExpanded}
          >
            {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            <span>{isExpanded ? "Hide" : "Details"}</span>
          </button>
          {isDirty && (
            <button
              type="button"
              className="btn-fire score-row-save-btn"
              disabled={saving}
              onClick={() => onCommitEntry(entry.id)}
            >
              <Save size={13} /> Save
            </button>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="score-row-drawer">
          <div className="score-drawer-head">
            <small className="muted">Registered: {new Date(current.submittedAt).toLocaleString()}</small>
            <div className="pair">
              <button
                type="button"
                className="text-btn"
                style={{ padding: "5px 10px", fontSize: 12 }}
                onClick={() => setEditing((prev) => !prev)}
              >
                <Edit3 size={12} /> {editing ? "Done Editing" : "Edit Squad & Slot"}
              </button>
              <button
                className="danger"
                style={{ height: 32, padding: "0 11px", fontSize: 12 }}
                type="button"
                onClick={() => {
                  if (window.confirm(`Remove ${current.teamName} from the tournament?`)) onDeleteEntry(entry.id);
                }}
              >
                <Trash2 size={13} /> Remove
              </button>
            </div>
          </div>
          <SquadDetailsContent
            entry={entry}
            current={current}
            settings={settings}
            editing={editing}
            onStageEntry={onStageEntry}
            onOpenImage={onOpenImage}
          />
        </div>
      )}
    </article>
  );
}

function Detail({ label, value }) {
  return (
    <div>
      <small>{label}</small>
      <strong>{value || "—"}</strong>
    </div>
  );
}

/* ==================== TAB 2: DUAL RULE BOOK PDFS ==================== */
function RulesTab({ settings, onSaveSettings }) {
  function patch(partial) {
    onSaveSettings({ ...settings, ...partial });
  }

  return (
    <section>
      <div className="admin-tools">
        <div>
          <h2>Rule Book &amp; Points Calculation PDFs</h2>
          <p>
            Upload both official PDF documents below. Whenever a PDF is uploaded, it automatically becomes visible on
            the public Rule Book section.
          </p>
        </div>
      </div>

      <div className="admin-card-box">
        <label className="field">
          <span>Public Section Title</span>
          <input value={settings.rulesTitle || ""} onChange={(e) => patch({ rulesTitle: e.target.value })} placeholder="RULE BOOK" />
        </label>
      </div>

      <PdfUploadCard
        title="1. Free Fire Rules & Regulations (PDF)"
        subtitle="Upload the official Free Fire tournament rules and regulations PDF."
        folder="rulebooks"
        idbKey="official-rulebook-pdf"
        urlField="rulebookPdfUrl"
        nameField="rulebookPdfName"
        sizeField="rulebookPdfSize"
        updatedField="rulebookUpdatedAt"
        localField="rulebookLocalIdb"
        settings={settings}
        onSaveSettings={onSaveSettings}
      />

      <PdfUploadCard
        title="2. Points Calculation (PDF)"
        subtitle="Upload the points system / placement & elimination calculation PDF."
        folder="points-pdf"
        idbKey="points-calculation-pdf"
        urlField="pointsPdfUrl"
        nameField="pointsPdfName"
        sizeField="pointsPdfSize"
        updatedField="pointsPdfUpdatedAt"
        localField="pointsPdfLocalIdb"
        settings={settings}
        onSaveSettings={onSaveSettings}
      />
    </section>
  );
}

function PdfUploadCard({
  title,
  subtitle,
  folder,
  idbKey,
  urlField,
  nameField,
  sizeField,
  updatedField,
  localField,
  settings,
  onSaveSettings,
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [urlDraft, setUrlDraft] = useState(settings[urlField] || "");

  const currentUrl = settings[urlField] || "";
  const currentName = settings[nameField] || "";
  const currentSize = settings[sizeField] || 0;
  const currentUpdated = settings[updatedField] || "";
  const currentLocal = Boolean(settings[localField]);

  async function handlePdfUpload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError("");
    setSuccess("");

    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Only PDF (.pdf) files are allowed.");
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      setError("PDF file must be under 20 MB.");
      return;
    }

    setBusy(true);
    try {
      const supabase = getSupabase();
      if (supabase) {
        const uploaded = await uploadAssetToSupabase(file, folder);
        if (uploaded.url) {
          await clearLocalPdf(idbKey).catch(() => {});
          setUrlDraft(uploaded.url);
          await onSaveSettings({
            ...settings,
            [urlField]: uploaded.url,
            [nameField]: file.name,
            [sizeField]: file.size,
            [updatedField]: new Date().toISOString(),
            [localField]: false,
          });
          setSuccess(`Uploaded "${file.name}" (${formatFileSize(file.size)}) to Supabase and published to UI.`);
          return;
        }
      }

      await saveLocalPdf(file, idbKey);
      setUrlDraft("");
      await onSaveSettings({
        ...settings,
        [urlField]: "",
        [nameField]: file.name,
        [sizeField]: file.size,
        [updatedField]: new Date().toISOString(),
        [localField]: true,
      });
      setSuccess(`Saved "${file.name}" (${formatFileSize(file.size)}) locally and made it visible on UI.`);
    } catch (err) {
      setError(err?.message || "Failed to upload PDF.");
    } finally {
      setBusy(false);
    }
  }

  async function removePdf() {
    setError("");
    setSuccess("");
    await clearLocalPdf(idbKey).catch(() => {});
    setUrlDraft("");
    await onSaveSettings({
      ...settings,
      [urlField]: "",
      [nameField]: "",
      [sizeField]: 0,
      [updatedField]: "",
      [localField]: false,
    });
    setSuccess("PDF removed from public UI.");
  }

  function applyExternalUrl() {
    setError("");
    const trimmed = urlDraft.trim();
    if (!trimmed) {
      removePdf();
      return;
    }
    onSaveSettings({
      ...settings,
      [urlField]: trimmed,
      [nameField]: trimmed.split("/").pop()?.split("?")[0] || "Document.pdf",
      [sizeField]: 0,
      [updatedField]: new Date().toISOString(),
      [localField]: false,
    });
    setSuccess("External PDF URL published to UI.");
  }

  return (
    <div className="admin-card-box">
      <div className="admin-grid-2">
        <div>
          <span className="kicker">{title}</span>
          <p className="muted" style={{ margin: "6px 0 12px" }}>
            {subtitle}
          </p>

          <label className="upload ready" style={{ marginTop: 0, cursor: busy ? "wait" : "pointer" }}>
            <Upload size={19} />
            <span>
              <strong>
                {busy
                  ? "Uploading PDF..."
                  : currentName
                    ? `Replace PDF (${currentName})`
                    : "Upload PDF File (.pdf)"}
              </strong>
              <small>Max 20 MB · Immediately visible on the public Rule Book section</small>
            </span>
            <input
              className="sr-only"
              type="file"
              accept="application/pdf,.pdf"
              onChange={handlePdfUpload}
              disabled={busy}
            />
          </label>

          <div className="field" style={{ marginTop: 12 }}>
            <span>Or paste a hosted PDF link (HTTPS)</span>
            <div className="pair">
              <input
                type="url"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="https://.../document.pdf"
              />
              <button type="button" className="btn-ghost" onClick={applyExternalUrl}>
                Apply URL
              </button>
            </div>
          </div>

          {(currentUrl || currentLocal) && (
            <div style={{ marginTop: 12 }}>
              <button type="button" className="danger" onClick={removePdf}>
                <Trash2 size={14} /> Remove PDF
              </button>
            </div>
          )}

          {error && (
            <div className="alert bad" style={{ margin: "12px 0 0" }}>
              <X size={15} /> <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="alert good" style={{ margin: "12px 0 0" }}>
              <CheckCircle2 size={15} /> <span>{success}</span>
            </div>
          )}
        </div>

        <div>
          <span className="kicker" style={{ marginBottom: 8 }}>
            <FileText size={13} /> LIVE PREVIEW
          </span>
          <RulebookViewer
            title={title.replace(/^\d+\.\s*/, "").replace(/\s*\(PDF\)$/i, "")}
            pdfUrl={currentUrl}
            pdfName={currentName}
            pdfSize={currentSize}
            updatedAt={currentUpdated}
            useLocalIdb={currentLocal}
            idbKey={idbKey}
            emptyLabel="No PDF uploaded yet"
          />
        </div>
      </div>
    </div>
  );
}

/* ==================== TAB 3: HERO, COUNTDOWN & FULL SITE TEXT ==================== */
function BrandingTab({ settings, onSaveSettings }) {
  const [posterError, setPosterError] = useState("");
  const [tickerDraft, setTickerDraft] = useState((settings.tickerItems || []).join(", "));

  useEffect(() => {
    const incoming = (settings.tickerItems || []).join(", ");
    const currentParsed = tickerDraft
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .join(", ");
    if (incoming !== currentParsed) {
      setTickerDraft(incoming);
    }
  }, [settings.tickerItems]);

  function patch(partial) {
    onSaveSettings({ ...settings, ...partial });
  }

  async function onPosterUpload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setPosterError("Upload a PNG, JPG, or WEBP image.");
      return;
    }
    setPosterError("");
    try {
      const supabase = getSupabase();
      if (supabase) {
        const uploaded = await uploadAssetToSupabase(file, "posters");
        if (uploaded.url) {
          patch({ posterDataUrl: uploaded.url });
          return;
        }
      }
      const dataUrl = await compressImage(file, 1200, 0.85);
      patch({ posterDataUrl: dataUrl });
    } catch {
      setPosterError("Could not process that poster image.");
    }
  }

  return (
    <section>
      <div className="admin-tools">
        <div>
          <h2>Hero, Schedule &amp; Site Editor</h2>
          <p>Manage tournament start date &amp; time, prize pool, hero headlines, poster artwork, ticker, and section titles.</p>
        </div>
      </div>

      <div className="admin-card-box">
        <span className="kicker" style={{ marginBottom: 10 }}>
          TOURNAMENT DATE &amp; PRIZE POOL
        </span>
        <div style={{ marginBottom: 12 }}>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.countdownEnabled !== false}
              onChange={(e) => patch({ countdownEnabled: e.target.checked })}
            />
            <span>Show Tournament Date &amp; Time Card on Home Hero</span>
          </label>
        </div>
        <div className="admin-grid-2">
          <label className="field">
            <span>Schedule Heading</span>
            <input
              value={settings.countdownLabel || ""}
              onChange={(e) => patch({ countdownLabel: e.target.value })}
              placeholder="TOURNAMENT BEGINS"
            />
          </label>
          <label className="field">
            <span>Tournament Date &amp; Time (Picker)</span>
            <input
              type="datetime-local"
              value={(settings.countdownDate || "").slice(0, 16)}
              onChange={(e) => patch({ countdownDate: e.target.value })}
            />
          </label>
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            <span>Custom Date &amp; Time Display Text (Optional — overrides auto Date/Time formatting)</span>
            <input
              value={settings.eventDateText || ""}
              onChange={(e) => patch({ eventDateText: e.target.value })}
              placeholder="3 Dec 2026, 6:00 PM onwards"
            />
          </label>
          <label className="field">
            <span>Prize Pool Headline</span>
            <input
              value={settings.prizePool || ""}
              onChange={(e) => patch({ prizePool: e.target.value })}
              placeholder="Upto ₹5,000"
            />
          </label>
          <label className="field">
            <span>Prize Pool Sub-Note (Optional)</span>
            <input
              value={settings.prizePoolNote || ""}
              onChange={(e) => patch({ prizePoolNote: e.target.value })}
              placeholder="May be increase or decrease as per team registration"
            />
          </label>
        </div>
      </div>

      <div className="admin-card-box">
        <span className="kicker" style={{ marginBottom: 10 }}>
          HERO HEADLINES &amp; NAVBAR
        </span>
        <div className="admin-grid-2">
          <label className="field">
            <span>Mega Brand (Line 1)</span>
            <input value={settings.heroBrand} onChange={(e) => patch({ heroBrand: e.target.value })} placeholder="WIPEOUT" />
          </label>
          <label className="field">
            <span>Presents Line (Line 2)</span>
            <input value={settings.heroPresents} onChange={(e) => patch({ heroPresents: e.target.value })} placeholder="PRESENTS" />
          </label>
          <label className="field">
            <span>Tournament Title (Line 3)</span>
            <input value={settings.heroTitle} onChange={(e) => patch({ heroTitle: e.target.value })} placeholder="FREE FIRE TOURNAMENT" />
          </label>
          <label className="field">
            <span>Season Badge (Line 4)</span>
            <input value={settings.heroSeason} onChange={(e) => patch({ heroSeason: e.target.value })} placeholder="SEASON 2" />
          </label>
          <label className="field">
            <span>Navbar Brand Subtext</span>
            <input value={settings.brandSubtitle || ""} onChange={(e) => patch({ brandSubtitle: e.target.value })} />
          </label>
          <label className="field">
            <span>Navbar CTA Button</span>
            <input value={settings.navCtaText || ""} onChange={(e) => patch({ navCtaText: e.target.value })} />
          </label>
        </div>

        <label className="field" style={{ marginTop: 12 }}>
          <span>Optional Hero Description (leave empty to keep hero clean)</span>
          <textarea rows={2} value={settings.heroTagline} onChange={(e) => patch({ heroTagline: e.target.value })} />
        </label>
      </div>

      <div className="admin-card-box">
        <span className="kicker" style={{ marginBottom: 10 }}>
          SECTIONS, TICKER &amp; FOOTER
        </span>
        <div className="admin-grid-2">
          <label className="field">
            <span>Points Table Heading</span>
            <input value={settings.boardTitle || ""} onChange={(e) => patch({ boardTitle: e.target.value })} />
          </label>
          <label className="field">
            <span>Points Table Hidden Heading</span>
            <input
              value={settings.pointsTableHiddenTitle || ""}
              onChange={(e) => patch({ pointsTableHiddenTitle: e.target.value })}
              placeholder="POINTS TABLE WILL BE LIVE SOON"
            />
          </label>
          <label className="field">
            <span>Registration Heading</span>
            <input value={settings.regTitle || ""} onChange={(e) => patch({ regTitle: e.target.value })} />
          </label>
          <label className="field">
            <span>Footer Disclaimer / Text</span>
            <input value={settings.footerText || ""} onChange={(e) => patch({ footerText: e.target.value })} />
          </label>
        </div>

        <label className="field" style={{ marginTop: 12 }}>
          <span>Points Table Hidden Message</span>
          <textarea
            rows={2}
            value={settings.pointsTableHiddenMessage || ""}
            onChange={(e) => patch({ pointsTableHiddenMessage: e.target.value })}
            placeholder="Live standings, Booyahs, and squad points will appear here once matches begin."
          />
        </label>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 18, marginTop: 14 }}>
          <label className="switch">
            <input
              type="checkbox"
              checked={Boolean(settings.showPointsTable)}
              onChange={(e) => patch({ showPointsTable: e.target.checked })}
            />
            <span>Show Points Table on Public Site</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.showTicker !== false}
              onChange={(e) => patch({ showTicker: e.target.checked })}
            />
            <span>Show Scrolling Ticker Strip</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.showPodium !== false}
              onChange={(e) => patch({ showPodium: e.target.checked })}
            />
            <span>Show Top 3 Podium Cards</span>
          </label>
        </div>

        <div className="field" style={{ marginTop: 12 }}>
          <span>Ticker Tape Items (comma-separated)</span>
          <input
            value={tickerDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setTickerDraft(raw);
              patch({
                tickerItems: raw
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              });
            }}
            placeholder="WIPEOUT, PRESENTS, FREE FIRE TOURNAMENT, SEASON 2"
          />
        </div>
      </div>

      <div className="admin-card-box">
        <div className="admin-grid-2" style={{ alignItems: "center" }}>
          <div>
            <span className="kicker">TOURNAMENT POSTER ARTWORK</span>
            <label className="field" style={{ marginTop: 10 }}>
              <span>Poster Bottom Caption</span>
              <input value={settings.posterCaption || ""} onChange={(e) => patch({ posterCaption: e.target.value })} />
            </label>
            <label className="upload ready" style={{ marginTop: 12 }}>
              <ImagePlus size={18} />
              <span>
                <strong>Upload New Poster Image</strong>
                <small>PNG / JPG / WEBP</small>
              </span>
              <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={onPosterUpload} />
            </label>
            {settings.posterDataUrl && (
              <button type="button" className="btn-ghost" style={{ marginTop: 10 }} onClick={() => patch({ posterDataUrl: "" })}>
                Reset to Default Poster
              </button>
            )}
            {posterError && <div className="alert bad">{posterError}</div>}
          </div>
          <div style={{ maxWidth: 200, justifySelf: "center" }}>
            <img
              src={settings.posterDataUrl || "/wipeout-poster.png"}
              alt="Current tournament poster preview"
              style={{
                borderRadius: 12,
                border: "1px solid rgba(255,255,255,0.16)",
                width: "100%",
                aspectRatio: "3/4",
                objectFit: "cover",
              }}
            />
          </div>
        </div>
      </div>

      <div
        className="admin-card-box"
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}
      >
        <div>
          <strong style={{ fontSize: 14 }}>Reset All Site Settings</strong>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            Restore default headlines, countdown, form labels, and settings (keeps registered squads).
          </p>
        </div>
        <button
          type="button"
          className="danger"
          onClick={() => {
            if (window.confirm("Reset all website text, form fields, and settings back to defaults?")) {
              onSaveSettings(defaultSettings());
            }
          }}
        >
          <RotateCcw size={14} /> Reset Defaults
        </button>
      </div>
    </section>
  );
}

/* ==================== TAB 4: FORM BUILDER ==================== */
function FormTab({ settings, onSaveSettings }) {
  function patch(partial) {
    onSaveSettings({ ...settings, ...partial });
  }

  function setLabel(key, value) {
    patch({ labels: { ...settings.labels, [key]: value } });
  }

  function setEnabled(key, value) {
    patch({ enabled: { ...settings.enabled, [key]: value } });
  }

  function updateField(id, changes) {
    patch({
      customFields: settings.customFields.map((field) => (field.id === id ? { ...field, ...changes } : field)),
    });
  }

  function moveField(index, direction) {
    const next = index + direction;
    if (next < 0 || next >= settings.customFields.length) return;
    const customFields = [...settings.customFields];
    const [item] = customFields.splice(index, 1);
    customFields.splice(next, 0, item);
    patch({ customFields });
  }

  const builtIn = [
    ["iglName", "IGL Full Name"],
    ["iglIgn", "IGL In-Game Name"],
    ["iglUid", "IGL UID"],
    ["contact", "Contact Number"],
    ["roster", "Teammate Roster"],
    ["substitute", "1 Substitute Player Slot"],
  ];

  return (
    <section>
      <div className="admin-tools">
        <div>
          <h2>Registration Form Builder</h2>
          <p>Customize squad size, substitute slot, field labels, closed-state banner, and custom questions.</p>
        </div>
      </div>

      <div className="admin-card-box">
        <div className="builder" style={{ marginBottom: 0 }}>
          <label className="field">
            <span>Main Squad Size (including IGL)</span>
            <input
              type="number"
              min="1"
              max="6"
              value={settings.squadSize}
              onChange={(event) =>
                patch({ squadSize: Math.min(6, Math.max(1, Math.trunc(Number(event.target.value) || 1))) })
              }
            />
          </label>
          <div style={{ display: "grid", gap: 10 }}>
            <label className="switch">
              <input
                type="checkbox"
                checked={settings.registrationOpen}
                onChange={(event) => patch({ registrationOpen: event.target.checked })}
              />
              <span>Registration is Open</span>
            </label>
            <div className="admin-grid-2">
              <label className="field">
                <span>Closed Registration Heading</span>
                <input value={settings.closedTitle || ""} onChange={(e) => patch({ closedTitle: e.target.value })} />
              </label>
              <label className="field">
                <span>Closed Registration Message</span>
                <input value={settings.closedMessage || ""} onChange={(e) => patch({ closedMessage: e.target.value })} />
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="builder-list">
        <article className="builder-row">
          <div>
            <small className="kicker">ALWAYS REQUIRED</small>
            <input
              style={{ marginTop: 6 }}
              value={settings.labels.teamName}
              onChange={(event) => setLabel("teamName", event.target.value)}
              aria-label="Team name label"
            />
          </div>
        </article>

        {builtIn.map(([key, hint]) => (
          <article className="builder-row" key={key}>
            <label className="switch">
              <input
                type="checkbox"
                checked={settings.enabled[key] !== false}
                onChange={(event) => setEnabled(key, event.target.checked)}
              />
              <span>{hint}</span>
            </label>
            {key === "roster" ? (
              <div className="pair">
                <input
                  value={settings.labels.playerUid}
                  onChange={(event) => setLabel("playerUid", event.target.value)}
                  aria-label="UID label"
                />
                <input
                  value={settings.labels.playerIgn}
                  onChange={(event) => setLabel("playerIgn", event.target.value)}
                  aria-label="IGN label"
                />
              </div>
            ) : key === "substitute" ? (
              <div className="pair">
                <input
                  value={settings.labels.subUid || "Substitute Free Fire UID"}
                  onChange={(event) => setLabel("subUid", event.target.value)}
                  aria-label="Substitute UID label"
                />
                <input
                  value={settings.labels.subIgn || "Substitute In-Game Name"}
                  onChange={(event) => setLabel("subIgn", event.target.value)}
                  aria-label="Substitute IGN label"
                />
              </div>
            ) : (
              <input
                value={settings.labels[key] || ""}
                onChange={(event) => setLabel(key, event.target.value)}
                aria-label={`${hint} label`}
              />
            )}
          </article>
        ))}
      </div>

      <div className="admin-tools tight">
        <h3>Custom Questions</h3>
        <button
          className="btn-ghost"
          type="button"
          onClick={() =>
            patch({
              customFields: [
                ...settings.customFields,
                { id: crypto.randomUUID(), label: "New Question", type: "text", placeholder: "", required: false, options: "" },
              ],
            })
          }
        >
          <Plus size={14} /> Add Question
        </button>
      </div>

      <div className="builder-list">
        {settings.customFields.map((field, index) => (
          <article className="builder-row custom-row" key={field.id}>
            <input
              value={field.label}
              onChange={(event) => updateField(field.id, { label: event.target.value })}
              aria-label="Question label"
            />
            <input
              value={field.placeholder || ""}
              placeholder="Placeholder"
              onChange={(event) => updateField(field.id, { placeholder: event.target.value })}
              aria-label="Placeholder"
            />
            <select
              value={field.type || "text"}
              onChange={(event) => updateField(field.id, { type: event.target.value })}
              aria-label="Answer type"
            >
              <option value="text">Text</option>
              <option value="tel">Phone</option>
              <option value="number">Number</option>
              <option value="textarea">Long text</option>
              <option value="select">Dropdown</option>
            </select>
            {field.type === "select" && (
              <input
                value={field.options || ""}
                placeholder="Options, comma separated"
                onChange={(event) => updateField(field.id, { options: event.target.value })}
                aria-label="Dropdown options"
              />
            )}
            <label className="switch">
              <input
                type="checkbox"
                checked={Boolean(field.required)}
                onChange={(event) => updateField(field.id, { required: event.target.checked })}
              />
              <span>Required</span>
            </label>
            <div className="row-actions">
              <button type="button" onClick={() => moveField(index, -1)} aria-label="Move question up">
                ↑
              </button>
              <button type="button" onClick={() => moveField(index, 1)} aria-label="Move question down">
                ↓
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => patch({ customFields: settings.customFields.filter((item) => item.id !== field.id) })}
                aria-label="Delete question"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </article>
        ))}
        {settings.customFields.length === 0 && (
          <p className="muted">No extra questions yet. IGL, Roster, Substitute, and mandatory Screenshot stay active.</p>
        )}
      </div>
    </section>
  );
}

/* ==================== TAB 5: PAYMENT & QR ==================== */
function QrTab({ settings, onSaveSettings }) {
  const [localError, setLocalError] = useState("");
  const uri = buildPaymentUri(settings);

  function patch(partial) {
    onSaveSettings({ ...settings, ...partial });
  }

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setLocalError("Upload a PNG or JPG image of the QR code.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setLocalError("QR image must be under 5 MB.");
      return;
    }
    setLocalError("");
    try {
      const supabase = getSupabase();
      if (supabase) {
        const uploaded = await uploadAssetToSupabase(file, "qr");
        if (uploaded.url) {
          patch({ qrDataUrl: uploaded.url });
          return;
        }
      }
      const qrDataUrl = await compressImage(file, 900, 0.84);
      patch({ qrDataUrl });
    } catch {
      setLocalError("Could not read that QR image.");
    }
  }

  return (
    <section>
      <div className="admin-tools">
        <div>
          <h2>Payment &amp; QR Setup</h2>
          <p>Set the entry fee, type your UPI ID, or upload a custom QR scanner image.</p>
        </div>
      </div>

      <div className="admin-card-box">
        <div className="qr-admin">
          <div className="qr-frame big">
            {settings.qrDataUrl ? (
              <img src={settings.qrDataUrl} alt="Uploaded payment QR" />
            ) : uri ? (
              <QRCodeSVG value={uri} size={186} level="M" includeMargin bgColor="#ffffff" fgColor="#0b0d14" />
            ) : (
              <div className="qr-missing">
                <ImagePlus size={24} />
                <span>NO QR YET</span>
              </div>
            )}
          </div>

          <div className="qr-fields">
            <label className="field">
              <span>Squad Entry Fee (₹)</span>
              <input
                type="number"
                min="0"
                value={settings.entryFee}
                onChange={(event) => patch({ entryFee: Math.max(0, Math.round(Number(event.target.value) || 0)) })}
              />
            </label>

            <label className="field">
              <span>UPI ID</span>
              <input
                value={settings.upiId}
                placeholder="name@upi"
                onChange={(event) => patch({ upiId: event.target.value.trim() })}
              />
            </label>

            <label className="field">
              <span>Payment Instructions Text</span>
              <input
                value={settings.paymentInstruction || ""}
                onChange={(e) => patch({ paymentInstruction: e.target.value })}
                placeholder="Scan the organizer QR and pay the exact squad entry fee."
              />
            </label>

            <label className="upload ready">
              <ImagePlus size={18} />
              <span>
                <strong>{settings.qrDataUrl ? "Replace Uploaded QR Image" : "Upload Custom QR Image"}</strong>
                <small>Shown to players on the registration form</small>
              </span>
              <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={onFile} />
            </label>

            {settings.qrDataUrl && (
              <button className="btn-ghost" type="button" onClick={() => patch({ qrDataUrl: "" })}>
                Remove Uploaded QR
              </button>
            )}

            {localError && (
              <div className="alert bad" role="alert">
                {localError}
              </div>
            )}

            <p className="muted">
              Current entry fee: {formatFee(settings.entryFee)}. If no QR image is uploaded, your UPI ID auto-generates
              a live QR code.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ==================== TAB 6: CONTACTS & FOOTER WATERMARK ==================== */
function ContactsTab({ settings, onSaveSettings }) {
  const contacts = settings.contacts || [];

  function patch(partial) {
    onSaveSettings({ ...settings, ...partial });
  }

  function updateContact(id, changes) {
    patch({
      contacts: contacts.map((c) => (c.id === id ? { ...c, ...changes } : c)),
    });
  }

  return (
    <section>
      <div className="admin-tools tight">
        <div>
          <h2>Contacts &amp; Footer Branding</h2>
          <p>Edit the 4 organizer contact names and phone numbers, plus the background watermark in the footer.</p>
        </div>
        <button
          type="button"
          className="btn-ghost"
          onClick={() =>
            patch({
              contacts: [
                ...contacts,
                { id: crypto.randomUUID(), name: `Coordinator ${contacts.length + 1}`, role: "Coordinator", phone: "" },
              ],
            })
          }
        >
          <Plus size={14} /> Add Contact
        </button>
      </div>

      <div className="admin-card-box">
        <div className="admin-grid-2">
          <label className="field">
            <span>Contact Section Title</span>
            <input
              value={settings.contactTitle || ""}
              onChange={(e) => patch({ contactTitle: e.target.value })}
              placeholder="CONTACT US"
            />
          </label>
          <label className="field">
            <span>Footer Background Watermark</span>
            <input
              value={settings.footerWatermark ?? ""}
              onChange={(e) => patch({ footerWatermark: e.target.value })}
              placeholder="SWAGAT"
            />
          </label>
        </div>
      </div>

      <div className="builder-list">
        {contacts.map((person, index) => (
          <article className="builder-row" key={person.id || index}>
            <div className="contact-admin-row">
              <label className="field">
                <span>Name #{index + 1}</span>
                <input
                  value={person.name || ""}
                  onChange={(e) => updateContact(person.id, { name: e.target.value })}
                  placeholder="Full Name"
                />
              </label>
              <label className="field">
                <span>Role / Title</span>
                <input
                  value={person.role || ""}
                  onChange={(e) => updateContact(person.id, { role: e.target.value })}
                  placeholder="Tournament Head"
                />
              </label>
              <label className="field">
                <span>Phone Number</span>
                <input
                  value={person.phone || ""}
                  onChange={(e) => updateContact(person.id, { phone: e.target.value })}
                  placeholder="+91 98765 43210"
                />
              </label>
              <button
                type="button"
                className="danger"
                onClick={() => patch({ contacts: contacts.filter((c) => c.id !== person.id) })}
                aria-label="Delete contact"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
