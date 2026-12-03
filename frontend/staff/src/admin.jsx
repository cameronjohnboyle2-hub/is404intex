// Admin portal routes, dashboards, field review, inquiry follow-up, and content workflows.
import React, { useState, useEffect } from "react";
import { Suspense, lazy } from "react";
import { appPort, request as staffRequest, refreshAfterSave } from "./api.js";
import { Link, useApp } from "./context.jsx";
import { WebsiteContent } from "./WebsiteContent.jsx";
import { StaffManagement } from "./StaffManagement.jsx";
import { InquiryOwnership } from "./InquiryOwnership.jsx";
import { EvidencePhotos } from "./EvidencePhotos.jsx";
import { ActivityLog } from "./ActivityLog.jsx";
import { ConsentPanel } from "./ConsentPanel.jsx";
import { DeleteRecord } from "./DeleteRecord.jsx";

// IS 403: Load private adaptive-capture screens only when an authenticated capability selects them.
const CaptureForms = lazy(() => import("./capture/AdminForms.jsx").then((m) => ({ default: m.AdminForms })));
const CaptureRecords = lazy(() => import("./capture/AdminRecords.jsx").then((m) => ({ default: m.AdminRecords })));
const CaptureMetrics = lazy(() => import("./capture/AdminMetrics.jsx").then((m) => ({ default: m.AdminMetrics })));

const adminNav = [
  ["/staff/admin", "Overview", "OV"],
  ["/staff/admin/field", "Field submissions", "FD"],
  ["/staff/admin/results", "Public results", "PR"],
  ["/staff/admin/inquiries", "Inquiries", "IN"],
  ["/staff/admin/content", "Website content", "WC"],
  ["/staff/admin/staff", "Staff management", "SM"],
  ["/staff/admin/activity", "Activity log", "AL"],
];

export function AdminApp() {
  // Chooses a page from the pathname and applies capability-aware UI gates before rendering it.
  const { path, search, setSearch, role, setRole, snapshot, isDemo, session, can, signOut } = useApp();
  const simpleWebsite = !isDemo && import.meta.env.VITE_STAFF_CONTENT_ENDPOINT === "/api/staff/content";
  const captureMatch = path.match(/^\/staff\/admin\/capture\/(forms|records|metrics)(?:\/([^/]+))?\/?$/);
  const captureAvailable = !isDemo && ["capture.use", "capture.review", "capture.report", "capture.manage"].some(can);
  let content;
  if (path === "/staff/admin" || path === "/staff/admin/") content = <Dashboard />;
  else if (captureMatch) {
    const [_, section] = captureMatch;
    const allowed = !isDemo && can(section === "forms" ? "capture.manage" : section === "records" ? "capture.review" : "capture.report");
    content = !captureAvailable ? <Dashboard /> : !allowed ? <PermissionNotice /> : <Suspense fallback={<section className="page-content"><p className="muted">Loading capture workspace…</p></section>}>
      {section === "forms" ? <CaptureForms /> : section === "records" ? <CaptureRecords /> : <CaptureMetrics />}
    </Suspense>;
  }
  else if (path === "/staff/admin/field" || path === "/staff/admin/field/") content = <FieldQueue />;
  else if (path.startsWith("/staff/admin/field/")) content = <FieldReview id={path.split("/").at(-1)} />;
  else if (path === "/staff/admin/results") content = <PublicResults />;
  else if (path === "/staff/admin/inquiries" || path === "/staff/admin/inquiries/") content = <Inquiries />;
  else if (path.startsWith("/staff/admin/inquiries/")) content = <InquiryDetail id={path.split("/").at(-1)} />;
  else if (path === "/staff/admin/activity") content = !isDemo && can("staff.manage") ? <ActivityLog /> : <PermissionNotice />;
  else if (path === "/staff/admin/staff") content = !isDemo && can("staff.manage") ? <StaffManagement /> : <PermissionNotice />;
  else if (path === "/staff/admin/content" || path === "/staff/admin/content/") content = simpleWebsite ? <WebsiteContent /> : <ContentLibrary />;
  else if (path.startsWith("/staff/admin/content/")) {
    const contentId = path.split("/").at(-1);
    const item = snapshot.content.find(record => record.id === contentId);
    // Only the fixed local copy slots use the restricted body editor.
    // Other services and the demo retain the team's full content editor.
    if (simpleWebsite) content = <WebsiteContent />;
    else if (item?.editor === 'local-text') content = <LocalTextEditor id={contentId} />;
    else content = <ContentEditor id={contentId} />;
  }
  else content = <Dashboard />;

  return <div className="admin-shell"><aside className="admin-sidebar">
    <div className="brand-lockup"><span className="brand-mark">S</span><div><strong>SR&amp;C</strong><small>SOLOMON RISE &amp; CARE</small></div></div>
    <p className="side-label">WORKSPACE</p><nav aria-label="Staff workspace navigation" className="side-nav">
      {adminNav.filter(([to]) => (to !== "/staff/admin/staff" && to !== "/staff/admin/activity") || (!isDemo && can("staff.manage"))).map(([to, label, icon]) => {
        const active = path === to || (to !== "/staff/admin" && path.startsWith(to + "/"));
        let count = null;
        if (label === "Field submissions") {
          count = isDemo || snapshot.available?.fieldEntries
            ? snapshot.fieldEntries.filter((entry) => entry.status === "pending").length
            : "—";
        }
        if (label === "Inquiries") {
          count = isDemo || snapshot.available?.inquiries
            ? (snapshot.inquirySummary?.awaitingResponse ?? snapshot.inquiries.filter((item) => item.status === "awaiting_response").length)
            : "—";
        }
        return <Link key={to} to={to} className={"side-link " + (active ? "active" : "")}><span className="side-icon">{icon}</span><span>{label}</span>{count !== null && <span className={"side-count " + (label === "Inquiries" ? "side-count-warm" : "")}>{count}</span>}</Link>;
      })}
      {!isDemo && (can("capture.manage") || can("capture.review") || can("capture.report")) && <>
        <p className="side-label">ADAPTIVE CAPTURE</p>
        {can("capture.manage") && <Link to="/staff/admin/capture/forms" className={"side-link " + (path.startsWith("/staff/admin/capture/forms") ? "active" : "")}><span className="side-icon">FM</span><span>Form templates</span></Link>}
        {can("capture.review") && <Link to="/staff/admin/capture/records" className={"side-link " + (path.startsWith("/staff/admin/capture/records") ? "active" : "")}><span className="side-icon">CR</span><span>Capture records</span></Link>}
        {can("capture.report") && <Link to="/staff/admin/capture/metrics" className={"side-link " + (path.startsWith("/staff/admin/capture/metrics") ? "active" : "")}><span className="side-icon">MT</span><span>Field metrics</span></Link>}
      </>}
    </nav>
    <div className="sidebar-bottom"><div className="avatar">{(session?.user?.name || "S").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</div><div><strong>{session?.user?.name || "Staff member"}</strong><small>{isDemo ? "Program coordinator · demo" : (session?.user?.role || "Staff")}</small></div></div>
  </aside><main className="admin-main">{isDemo && <DemoRibbon />}<header className="topbar"><span className="crumb">SR&amp;C <span>/</span> Staff workspace</span><label className="global-search"><span aria-hidden="true">⌕</span><span className="sr-only">Search records</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search people, records, or locations" /></label>{isDemo && <label className="role-switch">Preview role<select value={role} onChange={(event) => setRole(event.target.value)} aria-label="Simulated preview role"><option>Admin</option><option>Editor</option><option>Viewer</option></select></label>}{can("field.submit") && <Link to="/staff/field-app" className="button button-secondary topbar-link">Field App</Link>}{!isDemo && <button className="button button-secondary" type="button" onClick={signOut}>Sign out</button>}</header>{(path.startsWith("/staff/admin/field") && !can("field.read")) || (path === "/staff/admin/results" && !can("results.read")) ? <PermissionNotice /> : path.startsWith("/staff/admin/inquiries") && !can("inquiry.read") ? <PermissionNotice /> : path.startsWith("/staff/admin/content") && !can("content.read") ? <PermissionNotice /> : content}</main></div>;
}

function DemoRibbon() { return <div className="demo-ribbon"><span className="demo-dot" /> Fictional local demo <span className="ribbon-detail">No backend session or public site is connected</span></div>; }
function PermissionNotice() { return <section className="page-content"><div className="inline-alert" role="status"><strong>Access unavailable.</strong> Your signed-in account does not have permission to view this section.</div></section>; }
function PageHeader({ eyebrow, title, description, action }) { return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>{action}</div>; }

export function Status({ value }) {
  const labels = { pending: "Pending review", approved: "Approved", rejected: "Rejected", published: "Published", draft: "Draft", withdrawn: "Withdrawn", saved_locally: "Saved on phone", waiting_to_sync: "Waiting to sync", syncing: "Syncing", synced: "Synced", failed: "Sync failed", needs_review: "Needs review" };
  const tone = ["approved", "published", "synced"].includes(value) ? "good" : ["rejected", "failed"].includes(value) ? "bad" : ["pending", "draft", "saved_locally", "waiting_to_sync", "needs_review"].includes(value) ? "waiting" : "neutral";
  return <span className={"status-pill status-" + tone}><span className="status-dot" />{labels[value] || value}</span>;
}

function EmptyState({ title, detail, action }) { return <div className="empty-state"><span aria-hidden="true">✧</span><strong>{title}</strong><p>{detail}</p>{action}</div>; }
function FeedUnavailable({ name, detail }) { return <div className="inline-alert" role="status">{detail || `${name} are not connected yet. Configure the matching same-origin endpoint and read capability to load live records.`}</div>; }
function PageAction({ children, to }) { return to ? <Link to={to} className="text-link">{children}</Link> : children; }

function Metric({ label, value, tone, detail, to }) { return <Link to={to} className={"metric-card metric-" + tone}><span className="metric-label">{label}</span><strong>{value}</strong><span className="metric-detail">{detail} <b aria-hidden="true">→</b></span></Link>; }

function Dashboard() {
  const { snapshot, isDemo } = useApp();
  // Connected mode: totals come from the server's saved records. Demo mode keeps counting its sample list.
  const totals = !isDemo ? snapshot.fieldSummary : null;
  const pending = totals ? totals.pending : snapshot.fieldEntries.filter((entry) => entry.status === "pending").length;
  const approved = totals ? totals.approved : snapshot.fieldEntries.filter((entry) => entry.status === "approved").length;
  const publicCount = totals ? totals.publicActivity : snapshot.publicResults.length;
  const awaiting = snapshot.inquiries.filter((item) => item.status === "awaiting_response");
  const locations = Array.from(snapshot.fieldEntries.reduce((map, entry) => map.set(entry.community, (map.get(entry.community) || 0) + 1), new Map()), ([name, count]) => ({ name, count }));
  const bars = [6, 9, 7, 12, 10, 13].map((base, index) => Math.max(2, Math.min(15, base + approved - 1 + (index % 2))));
  const fieldReady = isDemo || (snapshot.available?.fieldEntries && Boolean(snapshot.fieldSummary));
  const resultsReady = isDemo || (snapshot.available?.publicResults && Boolean(snapshot.fieldSummary));
  const inquiryReady = isDemo || snapshot.available?.inquiries;
  const contentReady = isDemo || snapshot.available?.content;
  return <section className="page-content">
    <PageHeader eyebrow="STAFF WORKSPACE" title="Daily overview" description="A clear view of field work, verified results, and follow-up." action={<span className="date-chip">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</span>} />
    <FieldEntryLinks />
    <div className="metric-grid"><Metric label="Awaiting review" value={fieldReady ? pending : "—"} tone="gold" detail="Field entries to review" to="/staff/admin/field" /><Metric label="Verified records" value={fieldReady ? approved : "—"} tone="green" detail="Approved by staff" to="/staff/admin/field" /><Metric label="Public results" value={resultsReady ? publicCount : "—"} tone="blue" detail="Approved and consented" to="/staff/admin/results" /><Metric label="Need a reply" value={inquiryReady ? (snapshot.inquirySummary?.awaitingResponse ?? awaiting.length) : "—"} tone="coral" detail="Inquiry follow-up" to="/staff/admin/inquiries" /></div>
    {!fieldReady && <FeedUnavailable name="Field submissions" detail={snapshot.errors?.fieldEntries} />}{!inquiryReady && <FeedUnavailable name="Inquiries" detail={snapshot.errors?.inquiries} />}
    <div className="overview-grid">
      <section className="panel activity-panel"><div className="panel-heading"><div><h2>Program activity</h2><p>{isDemo ? "Field records reviewed in the last six months" : "Activity from the connected staff record feed"}</p></div>{isDemo && <span className="tag tag-soft">Demo data</span>}</div>{isDemo ? <><div className="chart" role="img" aria-label={"Six month fictional activity chart. Values: " + bars.join(", ")}><div className="chart-scale"><span>15</span><span>10</span><span>5</span><span>0</span></div><div className="chart-columns">{bars.map((height, index) => <div className="chart-column" key={index}><div className="bar-pair"><span className="bar bar-fees" style={{ height: Math.min(100, height * 5) + "%" }} /><span className="bar bar-water" style={{ height: Math.min(100, (15 - height + 3) * 5) + "%" }} /></div><small>{new Date(new Date().getFullYear(), new Date().getMonth() - 5 + index, 1).toLocaleString("en", { month: "short" })}</small></div>)}</div></div><div className="legend"><span><i className="legend-fees" />School fees</span><span><i className="legend-water" />Water &amp; wash</span></div></> : <p className="muted">{fieldReady ? "The connected feed currently supplies summary records only." : "Field activity data isn’t available to this session."}</p>}</section>
      <section className="panel publication-panel"><div className="panel-heading"><div><h2>Publication check</h2><p>Only approved, shareable field results appear here.</p></div><span className="ring" aria-hidden="true"><b>{resultsReady ? publicCount : "—"}</b><small>{isDemo ? "demo" : "eligible"}</small></span></div><div className="check-list"><p><span className="checkmark">✓</span>{resultsReady ? `${publicCount} approved result${publicCount === 1 ? "" : "s"} eligible for public sharing` : "Approved public results are not connected"}</p><p className="warm-text"><span>!</span>{contentReady ? `${snapshot.content.filter((item) => item.status === "draft").length} draft item needs a consent check` : "Website content is not connected"}</p></div><Link to="/staff/admin/content" className="text-link">Review website content →</Link></section>
    </div>
    <section className="location-section"><div className="section-heading"><div><h2>By location</h2><p>{isDemo ? "Field visits currently in this fictional workspace" : "Field visits in the connected feed"}</p></div><Link to="/staff/admin/field" className="text-link">Open all submissions →</Link></div><div className="location-grid">{isDemo && <div className="island-art" role="img" aria-label="Illustration of island hills and water."><div className="island-sun" /><div className="island-ridge ridge-back" /><div className="island-ridge ridge-front" /><div className="island-sea" /><span className="map-pin pin-one" /><span className="map-pin pin-two" /></div>}<div className="location-list">{locations.map(({ name, count }) => <div className="location-row" key={name}><span><strong>{name}</strong><small>Community</small></span><span><b>{count}</b><small>field record{count === 1 ? "" : "s"}</small></span></div>)}{!locations.length && <EmptyState title={fieldReady ? "No locations yet" : "Field data unavailable"} detail={fieldReady ? "New field entries will appear here." : "Connect the field submission feed to view locations."} />}</div></div></section>
  </section>;
}

function FieldEntryLinks() {
  const { can } = useApp();
  if (!can("field.submit")) return null;
  return <div className="field-entry-links"><Link to="/staff/field/school_fee" className="button button-secondary">Record school-fee support</Link><Link to="/staff/field/wash_station" className="button button-secondary">Record a wash-station visit</Link></div>;
}

function FieldQueue() {
  const { snapshot, search, isDemo, can } = useApp();
  const query = new URLSearchParams(window.location.search).get("status");
  const [filter, setFilter] = useState(query || "pending");
  const filtered = snapshot.fieldEntries.filter((entry) => (filter === "all" || entry.status === filter) && (entry.title + " " + entry.site + " " + entry.community + " " + entry.participantReference + " " + entry.project).toLowerCase().includes(search.toLowerCase()));
  const filters = [["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"], ["all", "All entries"]];
  return <section className="page-content"><PageHeader eyebrow="FIELD WORK" title="Submissions" description="Review school-fee support and wash-station visits before they contribute to results." action={<><FieldEntryLinks />{isDemo && <span className="tag tag-soft">Fictional records</span>}</>} />{!isDemo && !snapshot.available?.fieldEntries && <FeedUnavailable name="Field submissions" detail={snapshot.errors?.fieldEntries} />}<div className="toolbar"><div className="filter-tabs" role="tablist" aria-label="Filter submissions">{filters.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={filter === value} className={filter === value ? "selected" : ""} onClick={() => setFilter(value)}>{label}{value === "pending" && <span className="tab-count">{snapshot.available?.fieldEntries || isDemo ? snapshot.fieldEntries.filter((entry) => entry.status === value).length : "—"}</span>}</button>)}</div><span className="toolbar-caption">{snapshot.available?.fieldEntries || isDemo ? `${filtered.length} record${filtered.length === 1 ? "" : "s"}` : "Records unavailable"}</span></div><div className="record-list">{filtered.map((entry) => <Link key={entry.id} to={"/staff/admin/field/" + entry.id} className="record-row"><span className={"record-type-icon " + (entry.type === "school_fee" ? "fees-icon" : "water-icon")}>{entry.type === "school_fee" ? "ED" : "WA"}</span><span className="record-summary"><span className="record-title-line"><strong>{entry.title}</strong><Status value={entry.status} /></span><span className="record-subline">{entry.project} · {entry.site}</span><span className="record-meta"><span>{entry.community}</span><span>{new Date(entry.visitDate).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}</span><span>Ref. {entry.participantReference}</span></span></span><span className="record-consent"><span className={entry.consent?.participant ? "consent-ok" : "consent-missing"}>{entry.consent?.participant ? "✓ Consent recorded" : "! Consent needed"}</span><small>{isDemo ? (entry.privateEvidence?.length ? "Private evidence attached" : "No evidence attached") : entry.hasPrivateEvidence ? "Private evidence attached" : "Evidence details restricted"}</small></span><span className="row-chevron">›</span></Link>)}{!filtered.length && (snapshot.available?.fieldEntries || isDemo) && <EmptyState title="No matching field entries" detail="Try another status filter or search term." />}</div></section>;
}

function FieldReview({ id: entryId }) {
  // Presents a field record and sends approve/reject decisions through the configured staff port.
  const { snapshot, role, notify, refresh, navigate, can, isDemo, session } = useApp();
  const entry = snapshot.fieldEntries.find((item) => item.id === entryId);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (!entry) return <NotFound label="Field submission" back="/staff/admin/field" />;
  const canReview = can("field.review");
  if (entry.summaryOnly) return <section className="page-content"><PageHeader eyebrow="APPROVED ACTIVITY" title="Approved field summary" description="Private participant information, notes, and evidence are not included." /><section className="panel detail-card"><Info label="Project" value={entry.project} /><Info label="Community" value={entry.community} /><Info label="Status" value={entry.status} /></section></section>;
  const conflictPending = entry.syncStatus === "needs_review";
  const consentMissing = conflictPending || entry.consent?.participant !== true || (entry.involvesChild && !entry.consent?.guardian) || (entry.peopleInMedia || []).some((person) => !person.consent || (person.isChild && !person.guardianConsent));
  const approve = async () => {
    // Approval requires review capability and complete applicable consent; publication eligibility is separate.
    if (!canReview || entry.status !== "pending" || consentMissing) return;
    setBusy(true);
    try {
      const at = new Date().toISOString();
      await appPort.updateFieldEntry(entry.id, { status: "approved", approvedAt: at, approvedPublicly: Boolean(entry.consent?.publicShare), review: { action: "approved", reason: null, clientReviewedAt: at } });
      await refresh();
      notify(isDemo ? (entry.consent?.publicShare ? "Approved in the demo. The public result count has refreshed." : "Approved in the demo. The entry stays private without sharing consent.") : "Approval decision saved by the review service.");
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };
  const reject = async () => {
    if (!reason.trim()) { notify("Add a rejection reason before saving this decision."); return; }
    setBusy(true);
    try {
      const at = new Date().toISOString();
      await appPort.updateFieldEntry(entry.id, { status: "rejected", rejectionReason: reason.trim(), approvedPublicly: false, review: { action: "rejected", reason: reason.trim(), clientReviewedAt: at } });
      await refresh();
      notify(isDemo ? "Rejection saved in the fictional local demo." : "Rejection decision saved by the review service.");
      navigate("/staff/admin/field");
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };
  return <section className="page-content detail-page"><div className="back-row"><Link to="/staff/admin/field">← Back to submissions</Link>{isDemo && <span className="tag tag-soft">Demo record</span>}</div><PageHeader eyebrow="FIELD SUBMISSION" title={entry.title} description={entry.project + " · " + entry.site + " · " + entry.community} action={<Status value={entry.status} />} /><div className="detail-layout"><div className="detail-main">
    <section className="panel detail-card"><div className="panel-heading"><div><h2>Visit details</h2><p>Submitted from the field app · Ref. {entry.id}</p></div></div><div className="detail-grid"><Info label="Participant / station reference" value={entry.participantReference} /><Info label="Location" value={entry.community + " · " + entry.site} /><Info label="Visit date" value={new Date(entry.visitDate).toLocaleDateString("en", { dateStyle: "long" })} /><Info label="Project" value={entry.project} />{entry.type === "school_fee" && <Info label="Recorded support amount" value={(entry.currency || "SBD") + " " + Number(entry.amount || 0).toLocaleString()} />}{entry.condition && <Info label="Station condition" value={entry.condition} />}<Info label="Field note" value={entry.notes || "No note added."} wide /></div></section>
    <section className="panel detail-card"><div className="panel-heading"><div><h2>Consent and public sharing</h2><p>Private evidence remains inside staff tools.</p></div></div><div className="consent-list"><ConsentLine label="Support / participant consent" value={entry.consent?.participant} /><ConsentLine label="Guardian consent where needed" value={entry.involvesChild ? entry.consent?.guardian : null} neutral={!entry.involvesChild} /><ConsentLine label="Anonymized result sharing" value={entry.consent?.publicShare} />{entry.consent?.shareText && <p className="form-hint">Recording: {entry.consent.recordText}. Public sharing: {entry.consent.shareText}.</p>}<ConsentLine label="People shown in evidence" value={(entry.peopleInMedia || []).length ? entry.peopleInMedia.every((person) => person.consent && (!person.isChild || person.guardianConsent)) : null} neutral={!(entry.peopleInMedia || []).length} /></div>{consentMissing && <div className="inline-alert alert-warn">{conflictPending ? "Resolve this offline version conflict in the field app before approval." : "Approval is blocked until required consent is recorded. Leave the entry pending or reject it with a reason."}</div>}</section>{!isDemo && <ConsentPanel entryId={entry.id} canChange={canReview} onChanged={refresh} />}{!isDemo && can("records.delete") && <DeleteRecord kind="field" id={entry.id} title={entry.title} onDeleted={async () => { await refresh(); notify("Field report permanently deleted."); navigate("/staff/admin/field"); }} />}
    <section className="panel detail-card"><div className="panel-heading"><div><h2>Private evidence</h2><p>Visible only to staff accounts with evidence access.</p></div></div>{!can("field.evidence.read") ? <div className="inline-alert">Your account can see record metadata but not private evidence.</div> : !isDemo ? <EvidencePhotos entryId={entry.id} /> : entry.privateEvidence?.length ? <div className="evidence-list">{entry.privateEvidence.map((file, index) => <div className="evidence-item" key={file.name + index}><span className="file-icon">IMG</span><span><strong>{file.name}</strong><small>{file.blob ? Math.ceil(file.size / 1024) + " KB · saved on this device" : "Fictional evidence marker · no real file"}</small></span><span className="tag tag-private">Private</span>{file.blob && <PrivateEvidence blob={file.blob} />}</div>)}</div> : <EmptyState title="No private evidence" detail="This entry has no receipt or photo attached." />}</section>
    <section className="panel detail-card"><div className="panel-heading"><div><h2>Review history</h2><p>Decision history shown for this local demonstration.</p></div></div><div className="history-list">{(entry.reviewHistory || []).map((item, index) => <div className="history-row" key={item.action + index}><span className="history-dot" /><span><strong>{item.action}</strong><small>{item.by} · {new Date(item.at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}{item.reason ? " · " + item.reason : ""}</small></span></div>)}</div></section>
  </div><aside className="detail-aside"><section className="panel action-card"><h2>Review decision</h2><p>The server validates permission, consent, and review history before saving a decision.</p>{entry.status === "pending" ? <><button className="button button-primary full" disabled={!canReview || consentMissing || busy} onClick={approve}>{busy ? "Saving…" : "Approve submission"}</button><button className="button button-danger-quiet full" disabled={!canReview || busy} onClick={() => setRejectOpen(!rejectOpen)}>Reject with reason</button>{rejectOpen && <div className="reject-form"><label htmlFor="reject-reason">Reason for rejection <span className="required">*</span></label><textarea id="reject-reason" rows="4" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Explain what needs to be corrected or followed up." /><button className="button button-danger full" disabled={!canReview || busy || !reason.trim()} onClick={reject}>Save rejection</button></div>}{!canReview && <p className="muted">This account cannot review submissions. An Admin must approve it.</p>}</> : <p className="inline-alert">This entry has already been reviewed. Historical decisions remain visible.</p>}</section></aside></div></section>;
}

function Info({ label, value, wide }) { return <div className={"info-cell " + (wide ? "wide" : "")}><small>{label}</small><p>{value || "Not recorded"}</p></div>; }
function ConsentLine({ label, value, neutral }) { return <div className="consent-line"><span className={"consent-badge " + (neutral ? "consent-neutral" : value ? "consent-ok" : "consent-missing")}>{neutral ? "—" : value ? "✓" : "!"}</span><span>{label}</span><strong>{neutral ? "Not applicable" : value ? "Confirmed" : "Not confirmed"}</strong></div>; }
function PrivateEvidence({ blob }) {
  const [url, setUrl] = useState("");
  React.useEffect(() => { const next = URL.createObjectURL(blob); setUrl(next); return () => URL.revokeObjectURL(next); }, [blob]);
  return url ? <a className="private-open" href={url} target="_blank" rel="noreferrer">Open privately</a> : null;
}

function PublicResults() {
  const { snapshot, isDemo } = useApp();
  const results = snapshot.publicResults;
  const feeCount = results.filter((entry) => entry.type === "school_fee").length;
  const waterCount = results.filter((entry) => entry.type === "wash_station").length;
  return <section className="page-content"><PageHeader eyebrow="APPROVED-ONLY FEED" title="Public results" description="An anonymized preview of field records approved for sharing. No receipts, evidence, or beneficiary references are included." action={isDemo ? <span className="tag tag-soft">Demo feed</span> : null} />{!isDemo && !snapshot.available?.publicResults && <FeedUnavailable name="Approved public results" detail={snapshot.errors?.publicResults} />}{(isDemo || snapshot.available?.publicResults) && <><div className="results-summary"><div><span>School-fee records</span><strong>{feeCount}</strong><small>Approved and shareable</small></div><div><span>Water &amp; wash visits</span><strong>{waterCount}</strong><small>Approved and shareable</small></div><div><span>Not shared</span><strong>{isDemo || snapshot.available?.fieldEntries ? snapshot.fieldEntries.filter((entry) => entry.status === "approved" && !entry.approvedPublicly).length : "—"}</strong><small>Consent is missing or not recorded</small></div></div><section className="panel public-feed"><div className="panel-heading"><div><h2>Approved items only</h2><p>Fields below intentionally omit private details.</p></div></div>{results.length ? results.map((entry) => <article className="public-result-row" key={entry.id}><span className={"record-type-icon " + (entry.type === "school_fee" ? "fees-icon" : "water-icon")}>{entry.type === "school_fee" ? "ED" : "WA"}</span><div><strong>{entry.type === "school_fee" ? "School access support" : "Community water access"}</strong><p>{entry.project} · {entry.community}</p><small>Reviewed {new Date(entry.approvedAt || entry.createdAt).toLocaleDateString("en", { dateStyle: "medium" })}</small></div><span className="tag tag-verified">Verified</span></article>) : <EmptyState title="No approved public results yet" detail="A staff reviewer must approve an entry and confirm sharing consent first." />}</section></>}</section>;
}

function businessDaysBetween(start, end = new Date()) {
  const cursor = new Date(start);
  cursor.setHours(0, 0, 0, 0);
  const stop = new Date(end);
  stop.setHours(0, 0, 0, 0);
  let days = 0;
  while (cursor < stop) { cursor.setDate(cursor.getDate() + 1); if (cursor.getDay() !== 0 && cursor.getDay() !== 6) days++; }
  return days;
}

function Inquiries() {
  const { snapshot, search, role, notify, can, isDemo, session } = useApp();
  const [filter, setFilter] = useState("awaiting_response");
  const rows = snapshot.inquiries.filter((item) => (filter === "all" || item.status === filter) && (item.kind + " " + item.subject + " " + item.organization + " " + item.location + " " + item.owner).toLowerCase().includes(search.toLowerCase()));
  const exportCsv = async () => {
    if (isDemo ? role !== "Admin" : !can("inquiry.export")) { notify("Your account cannot export inquiries."); return; }
    if (!isDemo) {
      try {
        const response = await fetch("/api/staff/inquiries-export", {credentials:"same-origin",redirect:"error"});
        if (!response.ok || !(response.headers.get("content-type") || "").startsWith("text/csv")) throw new Error("Could not export inquiries.");
        const link = document.createElement("a"); link.href = URL.createObjectURL(await response.blob()); link.download = "local-inquiries.csv"; link.click(); URL.revokeObjectURL(link.href); notify("All inquiries exported.");
      } catch (error) { notify(error.message); }
      return;
    }
    const quote = (value) => '"' + String(value ?? "").replaceAll('"', '""') + '"';
    const csv = [["Inquiry", "Type", "Organization", "Pillar", "Location", "Owner", "Status", "Received"], ...rows.map((item) => [item.subject, item.kind, item.organization, item.pillar, item.location, item.owner, item.status, item.createdAt])].map((line) => line.map(quote).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = isDemo ? "srnc-demo-inquiries.csv" : "srnc-inquiries.csv";
    link.click();
    URL.revokeObjectURL(link.href);
    notify("Fictional demo CSV downloaded on this device.");
  };
  if (!isDemo && session?.user?.role === 'Viewer') return <section className="page-content">
    <PageHeader eyebrow="PARTNERSHIPS" title="Inquiry summary" description="Contact details and messages are restricted to Admins and the assigned Editor." />
    <section className="panel detail-card"><p>Total inquiries: {snapshot.inquirySummary?.total ?? 'Unavailable'}</p>
      <p>Awaiting response: {snapshot.inquirySummary?.awaitingResponse ?? 'Unavailable'}</p></section>
  </section>;
  const filters = [["awaiting_response", "Awaiting response"], ["responded", "Responded"], ["all", "All inquiries"]];
  const canExport = isDemo ? role === "Admin" : can("inquiry.export");
  return <section className="page-content"><PageHeader eyebrow="PARTNERSHIPS" title="Inquiries" description="Keep replies moving and see who owns the next step." action={<button className="button button-secondary" onClick={exportCsv} disabled={!canExport}>Download CSV</button>} />{!isDemo && !snapshot.available?.inquiries && <FeedUnavailable name="Inquiries" detail={snapshot.errors?.inquiries} />}<div className="toolbar"><div className="filter-tabs" role="tablist" aria-label="Filter inquiries">{filters.map(([value, label]) => <button key={value} role="tab" aria-selected={filter === value} className={filter === value ? "selected" : ""} onClick={() => setFilter(value)}>{label}</button>)}</div><span className="toolbar-caption">{isDemo || snapshot.available?.inquiries ? `${rows.length} ${rows.length === 1 ? "inquiry" : "inquiries"}` : "Inquiries unavailable"}</span></div><div className="record-list">{rows.map((item) => <Link to={"/staff/admin/inquiries/" + item.id} key={item.id} className="inquiry-row"><span className="inquiry-avatar">{item.organization.split(/\s+/).slice(0, 2).map((part) => part[0]).join("")}</span><span className="record-summary"><span className="record-title-line"><strong>{item.subject}</strong>{item.removalRequestedAt && <span className="tag">Removal requested</span>}<Status value={item.status === "responded" ? "approved" : "pending"} /></span><span className="record-subline">{item.organization} · {item.kind}</span><span className="record-meta"><span>{item.pillar}</span><span>{item.location}</span><span>Owner: {item.owner}</span></span></span><span className="inquiry-age">{item.status === "awaiting_response" && businessDaysBetween(item.createdAt) > 5 ? <span className="overdue-label">Overdue · {businessDaysBetween(item.createdAt)} business days</span> : <span>Received {new Date(item.createdAt).toLocaleDateString("en", { month: "short", day: "numeric" })}</span>}<small>{isDemo ? "Reply target: 5 business days · demo rule" : ""}</small></span><span className="row-chevron">›</span></Link>)}{!rows.length && (isDemo || snapshot.available?.inquiries) && <EmptyState title="No inquiries match" detail="Try another status filter or search term." />}</div></section>;
}

function InquiryDetail({ id: inquiryId }) {
  const { snapshot, role, refresh, notify, navigate, can, isDemo, session } = useApp();
  const inquiry = snapshot.inquiries.find((item) => item.id === inquiryId);
  const canManage = can("inquiry.update") || (can("inquiry.owned.update") && Boolean(session?.user?.id) && inquiry?.ownerId === session.user.id);
  const [busy, setBusy] = useState(false);
  const [triage, setTriage] = useState(null);
  const [triageText, setTriageText] = useState("");
  const [triageBusy, setTriageBusy] = useState(false);
  const [triageError, setTriageError] = useState("");
  useEffect(() => {
    if (isDemo || !inquiry || !canManage) return;
    staffRequest(`/api/staff/inquiries/${encodeURIComponent(inquiryId)}/triage`)
      .then(result => setTriage(result.triage))
      .catch(error => setTriageError(error.message));
  }, [inquiryId, isDemo, canManage]);
  if (!inquiry) return <NotFound label="Inquiry" back="/staff/admin/inquiries" />;
  const respond = async () => {
    setBusy(true);
    try {
      await appPort.updateInquiry(inquiry.id, { status: "responded", respondedAt: new Date().toISOString() });
      await refreshAfterSave(refresh, notify, isDemo ? "Inquiry marked responded in the local demo. No message was sent." : "Inquiry status updated.");
      navigate("/staff/admin/inquiries");
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };
  const analyze = async () => {
    setTriageBusy(true); setTriageError("");
    try {
      const result = await staffRequest(`/api/staff/inquiries/${encodeURIComponent(inquiryId)}/triage`, { method: "POST", body: { text: triageText } });
      setTriage(result.triage);
    } catch (error) { setTriageError(error.message); }
    finally { setTriageBusy(false); }
  };
  return <section className="page-content detail-page"><div className="back-row"><Link to="/staff/admin/inquiries">← Back to inquiries</Link><Status value={inquiry.status === "responded" ? "approved" : "pending"} /></div><PageHeader eyebrow={inquiry.kind.toUpperCase()} title={inquiry.subject} description={inquiry.organization} /><div className="detail-layout"><div className="detail-main"><section className="panel detail-card"><h2>Inquiry details</h2><div className="detail-grid"><Info label="Email" value={inquiry.email || "Not provided"} /><Info label="Phone" value={inquiry.phone || "Not provided"} /><Info label="Support interest" value={inquiry.kind} /><Info label="Program area" value={inquiry.pillar} /><Info label="Location" value={inquiry.location} /><Info label="Assigned owner" value={inquiry.owner} /><Info label="Received" value={new Date(inquiry.createdAt).toLocaleString("en", { dateStyle: "long", timeStyle: "short" })} /><Info label="Reply target" value="5 business days after receipt · demo rule" /><Info label="Message" value={inquiry.message} wide /></div></section>{!isDemo && canManage && <InquiryTriagePanel triage={triage} text={triageText} setText={setTriageText} busy={triageBusy} error={triageError} analyze={analyze} />}</div><aside className="detail-aside"><section className="panel action-card"><h2>Follow-up</h2><p>Mark responded after staff follow-up has happened.</p>{inquiry.status === "awaiting_response" ? <button className="button button-primary full" disabled={!canManage || busy} onClick={respond}>{busy ? "Saving…" : "Mark responded"}</button> : <div className="inline-alert alert-good">Marked responded on {new Date(inquiry.respondedAt || Date.now()).toLocaleDateString("en", { dateStyle: "medium" })}.</div>}{!canManage && <small className="muted">Your account cannot update inquiry status.</small>}{isDemo && <p className="demo-disclaimer">Assignment and notifications are not connected. No email or other message was sent.</p>}</section>{!isDemo && canManage && <InquiryOwnership inquiry={inquiry} refresh={refresh} notify={notify} />}{!isDemo && can("records.delete") && <DeleteRecord kind="inquiry" id={inquiry.id} title={inquiry.subject || "Inquiry"} onDeleted={async () => { await refresh(); notify("Inquiry permanently deleted."); navigate("/staff/admin/inquiries"); }} />}</aside></div></section>;
}

// IS 403: keep AI output visibly advisory and show the exact de-identified excerpt before an explicit request.
function InquiryTriagePanel({ triage, text, setText, busy, error, analyze }) {
  return <section className="panel detail-card" aria-labelledby="triage-heading"><h2 id="triage-heading">Inquiry triage suggestions</h2><p>Optional guidance only. Remove names, contact details, and beneficiary information before analysis. Only this reviewed text and routing categories are sent.</p>{!triage && <><label htmlFor="triage-excerpt">De-identified excerpt (800 characters maximum)</label><textarea id="triage-excerpt" maxLength={800} value={text} onChange={event => setText(event.target.value)} rows={4} /><p><strong>Text that will be analyzed:</strong> {text || "Nothing entered yet."}</p><button className="button button-secondary" disabled={busy || !text.trim()} onClick={analyze}>{busy ? "Analyzing…" : "Analyze with Jev"}</button></>}{error && <p role="alert" className="error-note">{error} Manual follow-up remains available.</p>}{triage && <><dl><dt>Inquiry type</dt><dd>{triage.inquiryType.suggestion} ({Math.round(triage.inquiryType.confidence * 100)}% confidence)</dd><dt>Program</dt><dd>{triage.program.suggestion} ({Math.round(triage.program.confidence * 100)}% confidence)</dd><dt>Priority</dt><dd>{triage.priority.suggestion.toFixed(2)} ({Math.round(triage.priority.confidence * 100)}% confidence)</dd><dt>Spam likelihood</dt><dd>{Math.round(triage.spam * 100)}%</dd></dl><small>{triage.source} · {triage.model} · {new Date(triage.analyzedAt).toLocaleString()}</small><p>Suggestions are advisory. Use your judgment for follow-up.</p></>}</section>;
}

function LocalMediaReview() {
  const { can } = useApp();
  const [items, setItems] = useState([]);
  const [confirmed, setConfirmed] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await staffRequest('/api/staff/media');
    setItems(result.items);
  }

  useEffect(() => {
    load().catch(error => setError(error.message));
  }, []);

  async function updateMedia(kind, action) {
    setBusy(true);
    setError('');
    try {
      await staffRequest(`/api/staff/media/${kind}/${action}`, {
        method: 'POST', body: { confirmed: confirmed[kind] === true },
      });
      try { await load(); }
      catch { setError('The media change was saved, but the review list could not refresh. Reload the page.'); }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel detail-card">
      <h2>Fictional story and photo test</h2>
      <p>These examples are for local testing. The photo example uses an AI-generated illustration.</p>
      {error && <p className="error-note" role="alert">{error}</p>}
      {items.map(item => {
        let reviewStatus = 'Valid consent missing';
        if (item.validConsent) reviewStatus = 'Review needed';
        if (item.reviewed) reviewStatus = 'Reviewed';

        return (
          <article key={item.id} className="panel detail-card">
            <h3>{item.title}</h3>
            <p>{item.kind === 'story' ? item.body : `Alt text: ${item.alt}`}</p>
            <p>Publication: {item.status || 'draft'} · Consent records: {item.consentCount} · {reviewStatus}</p>
            {!item.reviewed && (
              <label>
                <input
                  type="checkbox"
                  checked={confirmed[item.kind] === true}
                  disabled={busy || !can('media.review')}
                  onChange={event => setConfirmed({ ...confirmed, [item.kind]: event.target.checked })}
                />
                {' '}I reviewed the fictional consent records for all people, including guardian consent where required.
              </label>
            )}
            <div className="stacked-actions">
              {!item.reviewed && (
                <button
                  className="button button-secondary"
                  disabled={busy || !can('media.review') || !confirmed[item.kind] || !item.validConsent}
                  onClick={() => updateMedia(item.kind, 'review')}
                >
                  Record review
                </button>
              )}
              {item.status !== 'published' && (
                <button
                  className="button button-primary"
                  disabled={busy || !can('content.publish') || !item.reviewed}
                  onClick={() => updateMedia(item.kind, 'publish')}
                >
                  Publish
                </button>
              )}
              {item.status === 'published' && (
                <button
                  className="button button-danger-quiet"
                  disabled={busy || !can('content.publish')}
                  onClick={() => updateMedia(item.kind, 'withdraw')}
                >
                  Withdraw
                </button>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}

function ContentLibrary() {
  const { snapshot, search, isDemo, can } = useApp();
  const items = snapshot.content.filter((item) => (item.type + " " + item.title + " " + item.status).toLowerCase().includes(search.toLowerCase()));
  const fieldResults = snapshot.publicResults;
  return <section className="page-content"><PageHeader eyebrow="PUBLIC SITE" title="Website content" description="Edit approved stories and pages. Field-derived results remain read-only here." action={isDemo ? <span className="tag tag-soft">Local demo</span> : null} />{!isDemo && !snapshot.available?.content && <FeedUnavailable name="Website content" detail={snapshot.errors?.content} />}<div className="content-list">{items.map((item) => <Link to={"/staff/admin/content/" + item.id} key={item.id} className="content-row"><span className="content-type-mark">{item.type.slice(0, 1)}</span><span className="content-copy"><strong>{item.title}</strong><small>{item.type} · Updated {new Date(item.updatedAt).toLocaleDateString("en", { month: "short", day: "numeric" })}</small></span><Status value={item.status} /><span className="row-chevron">›</span></Link>)}</div>{(isDemo || snapshot.available?.content) && !items.length && <EmptyState title="No content available" detail="Connected website content will appear here." />}{!isDemo && can('content.publish') && snapshot.content.some(item => item.editor === 'local-text') && <LocalMediaReview />}<section className="panel read-only-results"><div className="panel-heading"><div><h2>Field-derived results</h2><p>Change the source record instead of editing a copy.</p></div><span className="tag tag-locked">Read only</span></div>{fieldResults.length ? fieldResults.map((entry) => <div className="field-result-line" key={entry.id}><span><strong>{entry.type === "school_fee" ? "School access support" : "Water &amp; wash"}</strong><small>{entry.community} · Ref. {entry.id}</small></span><Status value="approved" /></div>) : <EmptyState title="No approved records" detail="Approved field records will be summarized here." />}</section></section>;
}

function LocalTextEditor({ id }) {
  const { snapshot, refresh, notify, can } = useApp();
  const original = snapshot.content.find(item => item.id === id);
  const [body, setBody] = useState(original?.body || '');
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBody(original?.body || '');
  }, [original]);

  if (!original) return <NotFound label="Content item" back="/staff/admin/content" />;
  const unsavedChanges = body !== original.body;

  async function changeContent(action) {
    setBusy(true);
    try {
      // Keep the shared full-record shape. The action distinguishes draft saves from publication.
      const changes = { ...original, body, action };
      if (action === 'publish') {
        changes.status = 'published';
        changes.expectedDraftSavedAt = original.draftSavedAt;
      }
      if (action === 'withdraw') changes.status = 'withdrawn';
      await appPort.updateContentItem(id, changes);

      let message = 'Draft saved privately.';
      if (action === 'publish') message = 'Published on the local homepage.';
      if (action === 'withdraw') message = 'Removed from the local homepage.';
      await refreshAfterSave(refresh, notify, message);
    } catch (error) {
      notify(error.message || 'Could not update content.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-content detail-page">
      <div className="back-row">
        <Link to="/staff/admin/content">← Back to website content</Link>
        <Status value={original.status} />
      </div>
      <PageHeader
        eyebrow="HOMEPAGE TEXT · LOCAL TEST"
        title={original.title}
        description="Edit local test copy. Saving a draft does not change the public page."
      />
      <div className="detail-layout">
        <div className="detail-main">
          <section className="panel detail-card">
            <h2>Draft text</h2>
            <label className="form-label" htmlFor="local-content-body">Public copy</label>
            <textarea
              id="local-content-body"
              className="text-input textarea-large"
              rows="8"
              value={body}
              onChange={event => setBody(event.target.value)}
              disabled={!can('content.edit') || busy}
            />
            <button className="button button-secondary" onClick={() => setPreview(!preview)}>
              {preview ? 'Close preview' : 'Preview draft'}
            </button>
            {preview && (
              <article className="private-preview">
                <p className="eyebrow">PRIVATE PREVIEW</p>
                <h2>{original.title}</h2>
                <p>{body}</p>
              </article>
            )}
          </section>
        </div>
        <aside className="detail-aside">
          <section className="panel action-card">
            <h2>Publication</h2>
            <p>Save your draft before publishing. Withdrawing linked content also withdraws its associated story and photo. Republish them separately after reviewing consent.</p>
            <div className="stacked-actions">
              <button
                className="button button-secondary"
                disabled={!can('content.edit') || !body.trim() || busy}
                onClick={() => changeContent('save')}
              >
                Save draft
              </button>
              <button
                className="button button-primary"
                disabled={!can('content.publish') || unsavedChanges || !original.draftSavedAt || busy}
                onClick={() => changeContent('publish')}
              >
                Publish saved draft
              </button>
              {original.status === 'published' && (
                <button
                  className="button button-danger-quiet"
                  disabled={!can('content.publish') || busy}
                  onClick={() => changeContent('withdraw')}
                >
                  Withdraw
                </button>
              )}
            </div>
            {unsavedChanges && <p className="form-hint">Save your changes before publishing.</p>}
          </section>
        </aside>
      </div>
    </section>
  );
}

function ContentEditor({ id: contentId }) {
  const { snapshot, role, refresh, notify, can, isDemo } = useApp();
  const original = snapshot.content.find((item) => item.id === contentId);
  const [item, setItem] = useState(original);
  const [showPreview, setShowPreview] = useState(false);
  React.useEffect(() => setItem(original), [original]);
  if (!original) return <NotFound label="Content item" back="/staff/admin/content" />;
  const canEdit = can("content.edit");
  const canPublish = can("content.publish");
  const childMissing = (item.consent?.people || []).some((person) => person.isChild && !person.guardianConsent);
  const eligible = Boolean(item.consent?.story) && !childMissing && (item.consent?.people || []).every((person) => person.consent && (!person.isChild || person.guardianConsent));
  const save = async () => {
    if (!canEdit) return;
    const next = { ...item, status: item.status === "published" ? "published" : "draft", updatedAt: new Date().toISOString() };
    try {
      await appPort.updateContentItem(item.id, next);
      setItem(next);
      await refreshAfterSave(refresh, notify, "Draft saved.");
    } catch (error) { notify(error.message || "Could not save this draft."); }
  };
  const publish = async () => {
    if (!canPublish) return;
    if (!eligible) { notify("Publishing is blocked until story and guardian consent are complete."); return; }
    const next = { ...item, status: "published", publishedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    try {
      await appPort.updateContentItem(item.id, next);
      setItem(next);
      await refreshAfterSave(refresh, notify, "Publication state updated by the content service.");
    } catch (error) { notify(error.message || "Could not publish this content."); }
  };
  const withdraw = async () => {
    if (!canPublish) return;
    const next = { ...item, status: "withdrawn", withdrawnAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    try {
      await appPort.updateContentItem(item.id, next);
      setItem(next);
      await refreshAfterSave(refresh, notify, "Content withdrawal saved.");
    } catch (error) { notify(error.message || "Could not withdraw this content."); }
  };
  return <section className="page-content detail-page"><div className="back-row"><Link to="/staff/admin/content">← Back to website content</Link><Status value={item.status} /></div><PageHeader eyebrow={item.type.toUpperCase() + " · " + (item.source === "field_story" ? "FIELD STORY" : "EDITORIAL")} title={item.title} description="Edit and preview drafts. The content service confirms all live changes." action={<button className="button button-secondary" onClick={() => setShowPreview(!showPreview)}>{showPreview ? "Close preview" : "Preview draft"}</button>} /><div className="detail-layout"><div className="detail-main"><section className="panel detail-card"><h2>Content draft</h2><label className="form-label" htmlFor="content-title">Title</label><input id="content-title" className="text-input" value={item.title} disabled={!canEdit} onChange={(event) => setItem({ ...item, title: event.target.value })} /><label className="form-label" htmlFor="content-type">Content type</label><select id="content-type" className="text-input" value={item.type} disabled={!canEdit} onChange={(event) => setItem({ ...item, type: event.target.value })}><option>Page</option><option>Story</option><option>Business profile</option></select><label className="form-label" htmlFor="content-body">Public copy</label><textarea id="content-body" className="text-input textarea-large" rows="8" value={item.body} disabled={!canEdit} onChange={(event) => setItem({ ...item, body: event.target.value })} /><p className="form-hint">Private evidence and beneficiary references do not appear in this preview.</p>{showPreview && <article className="private-preview"><p className="eyebrow">PRIVATE PREVIEW{isDemo ? " · FICTIONAL DEMO" : ""}</p><h2>{item.title}</h2><p>{item.body}</p></article>}</section><section className="panel detail-card"><h2>Consent before publication</h2><div className="consent-list"><ConsentLine label="Story or profile sharing consent" value={item.consent?.story} /><ConsentLine label="Guardian consent for every child shown or described" value={!childMissing} /><ConsentLine label="Each referenced person has consent" value={(item.consent?.people || []).every((person) => person.consent)} /></div>{childMissing && <div className="inline-alert alert-warn">Guardian consent is missing for at least one child. Publishing stays disabled.</div>}</section></div><aside className="detail-aside"><section className="panel action-card"><h2>Publication state</h2><p>Drafts stay private until the content service confirms a change.</p><div className="stacked-actions"><button className="button button-secondary" disabled={!canEdit || item.status === "withdrawn"} onClick={save}>Save draft</button><button className="button button-primary" disabled={!canPublish || !eligible || item.status === "withdrawn"} onClick={publish}>Publish</button>{item.status === "published" && <button className="button button-danger-quiet" disabled={!canPublish} onClick={withdraw}>Withdraw</button>}</div>{!eligible && item.status !== "published" && <p className="error-note">Consent checks are incomplete. Publishing is blocked.</p>}{!canEdit && <p className="muted">This account is read-only.</p>}</section></aside></div></section>;
}

function NotFound({ label, back }) { return <section className="page-content"><EmptyState title={label + " not found"} detail="It may have been removed from the local preview." action={<Link to={back} className="text-link">Return to the list →</Link>} /></section>; }
