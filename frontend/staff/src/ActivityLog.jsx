import React, { useEffect, useState } from "react";
import { request } from "./api.js";

// Admin-only, read-only list of recorded staff actions. Filters: employee, action, date range.
// It shows business actions and sensitive access, not every click.
const PAGE_SIZE = 25;

export function ActivityLog() {
  const [filters, setFilters] = useState({ employee: "", action: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
    setProblem("");
    request(`/api/staff/activity?${query}`)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((error) => { if (!cancelled) { setData(null); setProblem(error.message || "The activity log is unavailable."); } });
    return () => { cancelled = true; };
  }, [filters, page]);

  const change = (key) => (event) => { setPage(1); setFilters({ ...filters, [key]: event.target.value }); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return <section className="page-content">
    <header className="page-header"><div><p className="eyebrow">ACCOUNTABILITY</p><h1>Activity log</h1>
      <p>Who did what, and when. It lists saved actions such as reviews, consent changes, exports, downloads and sign-ins. It does not list every page someone opened.</p></div></header>
    <div className="toolbar">
      <label>Employee<select value={filters.employee} onChange={change("employee")}><option value="">Everyone</option><option value="unknown">Unknown (not signed in)</option>{(data?.staff || []).map((person) => <option key={person.id} value={person.id}>{person.name || person.id}</option>)}</select></label>
      <label>Action<select value={filters.action} onChange={change("action")}><option value="">All actions</option>{(data?.actions || []).map((name) => <option key={name} value={name}>{name.replaceAll("_", " ")}</option>)}</select></label>
      <label>From<input type="date" value={filters.from} onChange={change("from")} /></label>
      <label>To<input type="date" value={filters.to} onChange={change("to")} /></label>
    </div>
    {problem && <div className="inline-alert alert-warn">The activity log is unavailable. {problem}</div>}
    {data && <>
      <p className="toolbar-caption">{data.total} event{data.total === 1 ? "" : "s"}</p>
      <div className="panel"><table className="activity-table">
        <thead><tr><th>When</th><th>Employee</th><th>Action</th><th>Record</th><th>Result</th></tr></thead>
        <tbody>{data.items.map((item) => <tr key={item.id}>
          <td>{new Date(item.at).toLocaleString()}</td><td>{item.employee}</td><td>{item.action.replaceAll("_", " ")}</td><td>{item.record}</td><td>{item.outcome}</td></tr>)}
          {!data.items.length && <tr><td colSpan="5">No matching events.</td></tr>}</tbody></table></div>
      <div className="toolbar"><button type="button" className="button button-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Newer</button>
        <span className="toolbar-caption">Page {page} of {pages}</span>
        <button type="button" className="button button-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Older →</button></div>
    </>}
  </section>;
}
