// The staff/field demo uses IndexedDB to persist fictional records on this browser and simulate sync/conflicts; it does not implement production server synchronization.
const DB_NAME = "srnc-staff-field-demo";
const DB_VERSION = 1;
const STORES = ["fieldEntries", "inquiries", "content", "preferences"];
const syncLocks = new Set();

// Return a relative ISO timestamp for explicitly fictional demo records.
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

// Return fictional school-fee and wash-station records covering review and sync states.
function seedEntries() {
  return [
    {
      id: "demo-fee-014",
      clientId: "demo-fee-014",
      type: "school_fee",
      title: "School-fee support",
      participantReference: "STU-042",
      amount: 850,
      currency: "SBD",
      project: "School access support",
      community: "Gizo Island",
      site: "Gizo Community School",
      visitDate: new Date().toISOString().slice(0, 10),
      notes: "Term fee support recorded after a school visit.",
      consent: { participant: true, guardian: true, recordedAt: daysAgo(0) },
      peopleInMedia: [],
      privateEvidence: [{ name: "receipt-demo-014.png", kind: "receipt", size: 0, blob: null }],
      status: "pending",
      syncStatus: "synced",
      createdAt: daysAgo(0),
      reviewHistory: [{ action: "Submitted from field", by: "Jane W.", at: daysAgo(0) }],
    },
    {
      id: "demo-water-008",
      clientId: "demo-water-008",
      type: "wash_station",
      title: "Wash-station visit",
      participantReference: "WS-04",
      condition: "Working · minor tap leak noted",
      project: "Community water access",
      community: "Noro",
      site: "Noro Station 04",
      visitDate: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
      notes: "Water point was operating during the check.",
      consent: { participant: true, guardian: null, recordedAt: daysAgo(1) },
      peopleInMedia: [],
      privateEvidence: [],
      status: "approved",
      approvedPublicly: true,
      syncStatus: "synced",
      createdAt: daysAgo(1),
      reviewHistory: [{ action: "Approved", by: "Mele L.", at: daysAgo(0) }],
    },
    {
      id: "demo-fee-009",
      clientId: "demo-fee-009",
      type: "school_fee",
      title: "School-fee support",
      participantReference: "STU-031",
      amount: 620,
      currency: "SBD",
      project: "School access support",
      community: "Noro",
      site: "Noro Primary School",
      visitDate: new Date(Date.now() - 4 * 86_400_000).toISOString().slice(0, 10),
      notes: "Fictional sample record. Consent needs follow-up.",
      consent: { participant: false, guardian: false, recordedAt: null },
      peopleInMedia: [],
      privateEvidence: [],
      status: "rejected",
      rejectionReason: "Consent was not confirmed at the visit.",
      syncStatus: "synced",
      createdAt: daysAgo(4),
      reviewHistory: [{ action: "Rejected", by: "Mele L.", at: daysAgo(3), reason: "Consent was not confirmed at the visit." }],
    },
    {
      id: "demo-conflict-021",
      clientId: "demo-conflict-021",
      type: "wash_station",
      title: "Wash-station follow-up",
      participantReference: "WS-02",
      condition: "Needs minor repair",
      project: "Community water access",
      community: "Gizo Island",
      site: "Gizo Station 02",
      visitDate: new Date().toISOString().slice(0, 10),
      notes: "A simulated edit conflict for the offline review demo.",
      consent: { participant: true, guardian: null, recordedAt: daysAgo(0) },
      peopleInMedia: [],
      privateEvidence: [],
      status: "pending",
      syncStatus: "needs_review",
      createdAt: daysAgo(0),
      conflict: { localNotes: "Needs minor repair", serverNotes: "Working normally", serverVersion: "simulated-v1" },
      reviewHistory: [{ action: "Saved offline", by: "Jane W.", at: daysAgo(0) }],
    },
  ];
}

// Return fictional inquiry records for the local staff demonstration.
function seedInquiries() {
  return [
    { id: "demo-inquiry-01", kind: "University partnership", subject: "Student practicum support", organization: "Pacific Learning Network", pillar: "Education", location: "Honiara", owner: "Mele L.", status: "awaiting_response", createdAt: daysAgo(9), message: "Interested in a short discussion about a student placement and local research support." },
    { id: "demo-inquiry-02", kind: "Donor", subject: "Supporting community water access", organization: "Island Neighbours Fund", pillar: "Clean water", location: "Western Province", owner: "Talia R.", status: "awaiting_response", createdAt: daysAgo(2), message: "Please share how a small grant could support maintenance of local wash stations." },
    { id: "demo-inquiry-03", kind: "Business partner", subject: "Mentor local entrepreneurs", organization: "Coastline Cooperative", pillar: "Livelihoods", location: "Gizo", owner: "Mele L.", status: "responded", createdAt: daysAgo(12), respondedAt: daysAgo(3), message: "We can offer mentoring time for a local skills program." },
  ];
}

// Return fictional content drafts and publication examples for the local demonstration.
function seedContent() {
  return [
    { id: "demo-content-01", type: "Page", title: "Our approach to school access", status: "published", body: "We work with local schools and families so students can keep learning.", consent: { story: true, guardian: true, people: [] }, updatedAt: daysAgo(2), source: "editorial" },
    { id: "demo-content-02", type: "Story", title: "A community garden skills day", status: "draft", body: "A short fictional story draft about neighbors sharing practical growing skills.", consent: { story: true, guardian: false, people: [{ reference: "PERSON-07", consent: true, isChild: true, guardianConsent: false }] }, updatedAt: daysAgo(1), source: "editorial" },
    { id: "demo-content-03", type: "Business profile", title: "Western Islands Makers", status: "withdrawn", body: "Fictional local enterprise profile, removed from the public site in this demo.", consent: { story: true, guardian: true, people: [] }, updatedAt: daysAgo(8), source: "editorial" },
  ];
}

// Wrap an IndexedDB request in a promise that resolves its result or rejects its error.
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = /* Resolve the IndexedDB operation with its successful result. */ () => resolve(request.result);
    request.onerror = /* Reject the pending local-storage operation so callers do not report an uncommitted save as successful. */ () => reject(request.error || new Error("Local device storage request failed."));
  });
}

// Open the versioned demo database and create missing object stores during upgrade.
function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("This browser does not support the local field queue."));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = /* Create missing demo object stores during the IndexedDB version upgrade. */ () => {
      for (const name of STORES) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: "id" });
      }
    };
    request.onsuccess = /* Resolve the IndexedDB operation with its successful result. */ () => resolve(request.result);
    request.onerror = /* Reject the pending local-storage operation so callers do not report an uncommitted save as successful. */ () => reject(request.error || new Error("Could not open local field storage."));
  });
}

let databasePromise;
// Reuse the browser's demo database connection rather than reopening it for every operation.
const database = () => (databasePromise ||= openDatabase());

// Read every record from the named IndexedDB demo store.
async function readAll(storeName) {
  const db = await database();
  const tx = db.transaction(storeName, "readonly");
  return requestResult(tx.objectStore(storeName).getAll());
}

// Read the requested demo record by its store key.
async function readOne(storeName, id) {
  const db = await database();
  const tx = db.transaction(storeName, "readonly");
  return requestResult(tx.objectStore(storeName).get(id));
}

// Write a demo record and resolve only after its IndexedDB transaction commits.
async function writeOne(storeName, value) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = /* Resolve the local save only after the IndexedDB transaction commits. */ () => resolve(value);
    tx.onerror = /* Reject the pending local-storage operation so callers do not report an uncommitted save as successful. */ () => reject(tx.error || new Error("Could not save to this device."));
    tx.onabort = /* Reject the pending local-storage operation so callers do not report an uncommitted save as successful. */ () => reject(tx.error || new Error("Local save was cancelled."));
  });
}

// Delete the selected local demo record from its object store.
async function deleteOne(storeName, id) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = /* Reject the pending local-storage operation so callers do not report an uncommitted save as successful. */ () => reject(tx.error || new Error("Could not remove local data."));
  });
}

// Seed fictional demo records only when the browser has not already initialized this demo.
export async function initializeDemoStore() {
  const seed = await readOne("preferences", "seeded-v1");
  if (seed?.value) return;
  const [fieldEntries, inquiries, content] = await Promise.all([readAll("fieldEntries"), readAll("inquiries"), readAll("content")]);
  if (!fieldEntries.length) await Promise.all(seedEntries().map((entry) => writeOne("fieldEntries", entry)));
  if (!inquiries.length) await Promise.all(seedInquiries().map((inquiry) => writeOne("inquiries", inquiry)));
  if (!content.length) await Promise.all(seedContent().map((item) => writeOne("content", item)));
  await writeOne("preferences", { id: "seeded-v1", value: true });
}

// Read local demo stores and preferences into the same snapshot shape used by staff screens.
export async function readDemoSnapshot() {
  const [fieldEntries, inquiries, content, offlinePref, failPref] = await Promise.all([
    readAll("fieldEntries"), readAll("inquiries"), readAll("content"), readOne("preferences", "offline-mode"), readOne("preferences", "fail-next-sync"),
  ]);
  return {
    fieldEntries: fieldEntries.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    inquiries: inquiries.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    content: content.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    offlineOverride: Boolean(offlinePref?.value),
    failNextSync: Boolean(failPref?.value),
  };
}

// Persist the demo's simulated offline override without changing actual network connectivity.
export async function setDemoOffline(value) {
  return writeOne("preferences", { id: "offline-mode", value: Boolean(value) });
}

// Persist a one-shot simulated sync failure for exercising the retry UI.
export async function setNextSyncFailure(value) {
  return writeOne("preferences", { id: "fail-next-sync", value: Boolean(value) });
}

// Persist the supplied demo entry, including the identity and sync metadata prepared by the caller.
export const saveFieldEntry = (entry) => writeOne("fieldEntries", entry);
// Store a fictional inquiry in IndexedDB and return its saved value.
export const saveInquiry = (inquiry) => writeOne("inquiries", inquiry);
// Persist a new fictional content draft in IndexedDB.
export const saveContentItem = (item) => writeOne("content", item);
// Remove the selected demo field record from IndexedDB.
export const removeFieldEntry = (id) => deleteOne("fieldEntries", id);

// Read and merge changes into the selected IndexedDB demo field record.
export async function updateFieldEntry(id, update) {
  const current = await readOne("fieldEntries", id);
  if (!current) throw new Error("Field entry no longer exists on this device.");
  return writeOne("fieldEntries", { ...current, ...update });
}

// Read and merge follow-up changes into a local demo inquiry.
export async function updateInquiry(id, update) {
  const current = await readOne("inquiries", id);
  if (!current) throw new Error("Inquiry no longer exists in this preview.");
  return writeOne("inquiries", { ...current, ...update });
}

// Read and merge draft/publication changes into a local demo content record.
export async function updateContentItem(id, update) {
  const current = await readOne("content", id);
  if (!current) throw new Error("Content item no longer exists in this preview.");
  return writeOne("content", { ...current, ...update });
}

// Serialize demo retries, simulate conflicts/failures and update local sync status without contacting a real server.
export async function simulateSync(id, { online, failNext } = {}) {
  // Serialize simulated sync for each client record so reconnect effects cannot process the same demo entry twice.
  if (syncLocks.has(id)) return "already-syncing";
  if (!online) {
    await updateFieldEntry(id, { syncStatus: "saved_locally", syncError: null });
    return "offline";
  }
  syncLocks.add(id);
  try {
    const shouldFail = failNext ?? Boolean((await readOne("preferences", "fail-next-sync"))?.value);
    if (shouldFail) await setNextSyncFailure(false);
    await updateFieldEntry(id, { syncStatus: "syncing", syncError: null });
    await new Promise((resolve) => window.setTimeout(resolve, 550));
    if (shouldFail) {
      await updateFieldEntry(id, { syncStatus: "failed", syncError: "Simulated connection interruption. Your local entry is safe." });
      return "failed";
    }
    await updateFieldEntry(id, { syncStatus: "synced", syncError: null, syncedAt: new Date().toISOString() });
    return "synced-demo";
  } finally {
    syncLocks.delete(id);
  }
}
