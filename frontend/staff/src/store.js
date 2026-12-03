// Fictional staff-demo persistence and simulated offline sync; this database is not a production queue.
const DB_NAME = "srnc-staff-field-demo";
const DB_VERSION = 1;
const STORES = ["fieldEntries", "inquiries", "content", "preferences"];
const syncLocks = new Set();

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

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

function seedInquiries() {
  return [
    { id: "demo-inquiry-01", kind: "University partnership", subject: "Student practicum support", organization: "Pacific Learning Network", pillar: "Education", location: "Honiara", owner: "Mele L.", status: "awaiting_response", createdAt: daysAgo(9), message: "Interested in a short discussion about a student placement and local research support." },
    { id: "demo-inquiry-02", kind: "Donor", subject: "Supporting community water access", organization: "Island Neighbours Fund", pillar: "Clean water", location: "Western Province", owner: "Talia R.", status: "awaiting_response", createdAt: daysAgo(2), message: "Please share how a small grant could support maintenance of local wash stations." },
    { id: "demo-inquiry-03", kind: "Business partner", subject: "Mentor local entrepreneurs", organization: "Coastline Cooperative", pillar: "Livelihoods", location: "Gizo", owner: "Mele L.", status: "responded", createdAt: daysAgo(12), respondedAt: daysAgo(3), message: "We can offer mentoring time for a local skills program." },
  ];
}

function seedContent() {
  return [
    { id: "demo-content-01", type: "Page", title: "Our approach to school access", status: "published", body: "We work with local schools and families so students can keep learning.", consent: { story: true, guardian: true, people: [] }, updatedAt: daysAgo(2), source: "editorial" },
    { id: "demo-content-02", type: "Story", title: "A community garden skills day", status: "draft", body: "A short fictional story draft about neighbors sharing practical growing skills.", consent: { story: true, guardian: false, people: [{ reference: "PERSON-07", consent: true, isChild: true, guardianConsent: false }] }, updatedAt: daysAgo(1), source: "editorial" },
    { id: "demo-content-03", type: "Business profile", title: "Western Islands Makers", status: "withdrawn", body: "Fictional local enterprise profile, removed from the public site in this demo.", consent: { story: true, guardian: true, people: [] }, updatedAt: daysAgo(8), source: "editorial" },
  ];
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Local device storage request failed."));
  });
}

function openDatabase() {
  // Create only the demo stores needed for field entries, inquiries, content, and local preferences.
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("This browser does not support the local field queue."));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      for (const name of STORES) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open local field storage."));
  });
}

let databasePromise;
const database = () => (databasePromise ||= openDatabase());

async function readAll(storeName) {
  const db = await database();
  const tx = db.transaction(storeName, "readonly");
  return requestResult(tx.objectStore(storeName).getAll());
}

async function readOne(storeName, id) {
  const db = await database();
  const tx = db.transaction(storeName, "readonly");
  return requestResult(tx.objectStore(storeName).get(id));
}

async function writeOne(storeName, value) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error || new Error("Could not save to this device."));
    tx.onabort = () => reject(tx.error || new Error("Local save was cancelled."));
  });
}

async function deleteOne(storeName, id) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("Could not remove local data."));
  });
}

export async function initializeDemoStore() {
  // Seed fictional examples once and preserve any existing local demo records.
  const seed = await readOne("preferences", "seeded-v1");
  if (seed?.value) return;
  const [fieldEntries, inquiries, content] = await Promise.all([readAll("fieldEntries"), readAll("inquiries"), readAll("content")]);
  if (!fieldEntries.length) await Promise.all(seedEntries().map((entry) => writeOne("fieldEntries", entry)));
  if (!inquiries.length) await Promise.all(seedInquiries().map((inquiry) => writeOne("inquiries", inquiry)));
  if (!content.length) await Promise.all(seedContent().map((item) => writeOne("content", item)));
  await writeOne("preferences", { id: "seeded-v1", value: true });
}

export async function readDemoSnapshot() {
  // Read and order local demo records together with the simulated network preferences.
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

export async function setDemoOffline(value) {
  return writeOne("preferences", { id: "offline-mode", value: Boolean(value) });
}

export async function setNextSyncFailure(value) {
  return writeOne("preferences", { id: "fail-next-sync", value: Boolean(value) });
}

export const saveFieldEntry = (entry) => writeOne("fieldEntries", entry);
export const saveInquiry = (inquiry) => writeOne("inquiries", inquiry);
export const saveContentItem = (item) => writeOne("content", item);
export const removeFieldEntry = (id) => deleteOne("fieldEntries", id);

export async function updateFieldEntry(id, update) {
  const current = await readOne("fieldEntries", id);
  if (!current) throw new Error("Field entry no longer exists on this device.");
  return writeOne("fieldEntries", { ...current, ...update });
}

export async function updateInquiry(id, update) {
  const current = await readOne("inquiries", id);
  if (!current) throw new Error("Inquiry no longer exists in this preview.");
  return writeOne("inquiries", { ...current, ...update });
}

export async function updateContentItem(id, update) {
  const current = await readOne("content", id);
  if (!current) throw new Error("Content item no longer exists in this preview.");
  return writeOne("content", { ...current, ...update });
}

export async function simulateSync(id, { online, failNext } = {}) {
  // Model offline, retry, and conflict statuses locally; no request leaves this browser.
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
