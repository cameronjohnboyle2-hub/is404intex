// Admin homepage image editor with participant and guardian permission details.
import React, { useEffect, useState } from "react";
import { request } from "./api.js";

async function prepareImage(file) {
  if (
    !file ||
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  ) {
    throw new Error("Choose a JPEG, PNG or WebP image under 12 MB.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 40000000)
      throw new Error("Choose a smaller image (under 40 million pixels).");
    const scale = Math.min(1, 1600 / bitmap.width, 1600 / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas
      .getContext("2d")
      .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // Shrink before uploading to save data; the server checks and shrinks it again.
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob) throw new Error("This image could not be prepared.");
    return blob;
  } finally {
    bitmap.close();
  }
}

export function HomepagePhoto({ onChanged = () => {} }) {
  // Loads and updates the fixed homepage image slot through authenticated media endpoints.
  const [photo, setPhoto] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [file, setFile] = useState(null);
  const [alt, setAlt] = useState("");
  const [people, setPeople] = useState([]);
  const [permissionConfirmed, setPermissionConfirmed] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function load() {
    const result = await request("/api/staff/homepage-photo");
    setPhoto(result.photo);
    setLoaded(true);
  }
  useEffect(() => {
    load().catch((error) => setError(error.message));
  }, []);
  function updatePerson(index, key, value) {
    setPeople((current) =>
      current.map((person, position) =>
        position === index ? { ...person, [key]: value } : person,
      ),
    );
  }
  async function save(event) {
    // Submit image and permission metadata together; server validation decides whether it can be published.
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const image = await prepareImage(file);
      const form = new FormData();
      form.append("image", image, "photo.jpg");
      form.append("alt", alt);
      form.append("people", JSON.stringify(people));
      form.append("permissionConfirmed", String(permissionConfirmed));
      form.append("expectedPhotoId", photo?.id || "");
      const response = await fetch("/api/staff/homepage-photo", {
        method: "POST", credentials: "same-origin", body: form, redirect: "error",
      });
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(result?.error || "The homepage photo could not be saved. Your form is still filled in.");
      setPhoto(result.photo);
      setFile(null);
      setPeople([]);
      setPermissionConfirmed(false);
      setAlt("");
      setMessage(
        "Homepage photo updated. Visitors will see this image in the main photo area.",
      );
      onChanged(result.photo);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    // Remove only the image currently displayed, using its identity to detect concurrent changes.
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request("/api/staff/homepage-photo", {
        method: "DELETE",
        body: { expectedPhotoId: photo?.id || null, confirm: true },
      });
      setPhoto(null);
      setConfirmRemove(false);
      setMessage(
        "Photo removed from the homepage. Its stored file and permission records are kept.",
      );
      onChanged(null);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel detail-card">
      <h2>Homepage photograph</h2>
      <p>
        This changes the large photo near the top of the homepage. Other text
        sections do not have an image area.
      </p>
      <button
        className="button button-secondary"
        type="button"
        disabled={busy}
        onClick={() => load().catch((error) => setError(error.message))}
      >
        Refresh current photo
      </button>
      {error && (
        <p className="error-note" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="inline-alert" role="status">
          {message}
        </p>
      )}
      {!loaded ? (
        <p>Loading current photo…</p>
      ) : photo ? (
        <>
          {photo.url ? (
            <img
              src={photo.url}
              alt={photo.alt}
              style={{ maxWidth: "100%", maxHeight: 260, objectFit: "contain" }}
            />
          ) : (
            <p>
              The stored photo is not currently approved for public display.
            </p>
          )}
          <p>{photo.alt}</p>
          <PhotoPermissions permissions={photo.permissions} />
          <a className="button button-secondary" href="/api/staff/homepage-photo/image?download=1">
            Download photo
          </a>
          {confirmRemove ? (
            <>
              <p>Remove this photo from the homepage?</p>
              <button
                className="button button-secondary"
                disabled={busy}
                onClick={remove}
              >
                Confirm photo removal
              </button>
              <button
                className="button button-secondary"
                disabled={busy}
                onClick={() => setConfirmRemove(false)}
              >
                Keep photo
              </button>
            </>
          ) : (
            <button
              className="button button-secondary"
              disabled={busy}
              onClick={() => setConfirmRemove(true)}
            >
              Remove homepage photo
            </button>
          )}
        </>
      ) : (
        <p>No homepage photo has been selected.</p>
      )}
      <form onSubmit={save}>
        <fieldset
          disabled={busy || !loaded}
          style={{ border: 0, padding: 0, marginTop: 20 }}
        >
          <label className="form-label" htmlFor="homepage-photo-file">
            Choose a new photo *
          </label>
          <input
            id="homepage-photo-file"
            type="file"
            required
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => setFile(event.target.files?.[0] || null)}
          />
          <label className="form-label" htmlFor="homepage-photo-description">
            Describe the image for visitors who cannot see it *
          </label>
          <input
            id="homepage-photo-description"
            className="text-input"
            required
            maxLength={500}
            value={alt}
            onChange={(event) => setAlt(event.target.value)}
          />
          <h3>People shown in the photo</h3>
          <p>
            If anyone can be identified, add their name or private reference and
            confirm their permission. Leave this list empty for a photo with no
            identifiable people.
          </p>
          {people.map((person, index) => (
            <div className="inline-alert" key={index}>
              <label
                className="form-label"
                htmlFor={"homepage-person-" + index}
              >
                Person {index + 1}: name or private reference *
              </label>
              <input
                id={"homepage-person-" + index}
                className="text-input"
                required
                maxLength={200}
                value={person.reference}
                onChange={(event) =>
                  updatePerson(index, "reference", event.target.value)
                }
              />
              <label className="form-label">
                <input
                  type="checkbox"
                  checked={person.isChild}
                  onChange={(event) =>
                    updatePerson(index, "isChild", event.target.checked)
                  }
                />{" "}
                This person is a child
              </label>
              {person.isChild && (
                <>
                  <label
                    className="form-label"
                    htmlFor={"homepage-guardian-" + index}
                  >
                    Guardian who gave permission *
                  </label>
                  <input
                    id={"homepage-guardian-" + index}
                    className="text-input"
                    required
                    maxLength={200}
                    value={person.guardianReference}
                    onChange={(event) =>
                      updatePerson(
                        index,
                        "guardianReference",
                        event.target.value,
                      )
                    }
                  />
                </>
              )}
              <button
                className="button button-secondary"
                type="button"
                onClick={() =>
                  setPeople((current) =>
                    current.filter((_, position) => position !== index),
                  )
                }
              >
                Remove person from list
              </button>
            </div>
          ))}
          <button
            className="button button-secondary"
            type="button"
            disabled={people.length >= 30}
            onClick={() =>
              setPeople((current) => [
                ...current,
                { reference: "", isChild: false, guardianReference: "" },
              ])
            }
          >
            Add a person shown
          </button>
          <label className="form-label">
            <input
              type="checkbox"
              required
              checked={permissionConfirmed}
              onChange={(event) => setPermissionConfirmed(event.target.checked)}
            />{" "}
            I have checked that SR&amp;C may share this photo, and permission is
            recorded for everyone shown, including guardians for children.
          </label>
          <button className="button button-primary" type="submit">
            {busy ? "Saving photo…" : "Update homepage photo"}
          </button>
        </fieldset>
      </form>
    </section>
  );
}

// Shows what permission was recorded for a photo so Admins can check it before reusing the image.
function PhotoPermissions({ permissions }) {
  if (!permissions) return null;
  return (
    <div className="photo-permissions">
      <strong>Permissions recorded</strong>
      <p>{permissions.permissionConfirmed ? "SR&C confirmed it has permission to share this photo publicly." : "No permission confirmation is recorded."}</p>
      {permissions.peopleShown ? (
        <p>
          {permissions.peopleShown} {permissions.peopleShown === 1 ? "person is" : "people are"} shown.{" "}
          Permission {permissions.allPermissionsGranted ? "is granted for everyone" : "is missing or withdrawn for someone"}.
          {permissions.childrenShown ? ` ${permissions.childrenShown} child${permissions.childrenShown === 1 ? "" : "ren"} shown; guardian permission ${permissions.allGuardiansRecorded ? "is recorded" : "is NOT fully recorded"}.` : ""}
        </p>
      ) : (
        <p>No people are shown in this photo.</p>
      )}
    </div>
  );
}
