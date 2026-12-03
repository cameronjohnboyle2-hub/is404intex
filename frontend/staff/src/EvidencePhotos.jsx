import React, { useEffect, useState } from "react";
import { request } from "./api.js";

// Private receipt and site photos for one field entry. The images load through the
// signed-in staff session; they are never part of any public page.
export function EvidencePhotos({ entryId }) {
  const [photos, setPhotos] = useState(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let cancelled = false;
    request(`/api/staff/field-entries/${encodeURIComponent(entryId)}/evidence`)
      .then((result) => { if (!cancelled) setPhotos(result.items || []); })
      .catch((error) => { if (!cancelled) setProblem(error.message); });
    return () => { cancelled = true; };
  }, [entryId]);
  if (problem) return <div className="inline-alert alert-warn">Photos could not be loaded. {problem}</div>;
  if (!photos) return <p className="muted">Loading photos…</p>;
  if (!photos.length) return <div className="empty-state"><strong>No private evidence</strong><p>This entry has no receipt or photo attached.</p></div>;
  return <div className="evidence-photos">{photos.map((photo) => (
    <figure key={photo.id} className="evidence-photo">
      <img src={photo.url} alt={photo.type === "receipt" ? "Private receipt photo" : "Private site photo"} loading="lazy" />
      <figcaption><span className="tag tag-private">Private</span> {photo.type === "receipt" ? "Receipt" : "Site photo"} · {Math.ceil(photo.bytes / 1024)} KB</figcaption>
    </figure>
  ))}</div>;
}
