import {
  initializeDemoStore, readDemoSnapshot, saveContentItem, saveFieldEntry,
  setDemoOffline, setNextSyncFailure, simulateSync, updateContentItem,
  updateFieldEntry, updateInquiry,
} from "./store.js";

/**
 * Opt-in local demo flag (`VITE_DEMO_MODE=true`).
 * Production builds keep this false so missing backend services surface cleanly.
 */
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";

export class ServiceUnavailableError extends Error {
  constructor() {
    super("The Express session and staff API contracts are not present in this checkout.");
    this.name = "ServiceUnavailableError";
  }
}

/**
 * Backend integration boundary for Lex (auth/session/field sync) and Nolan (DB/review/inquiries/content).
 * Keep each method unimplemented here until the Express + PostgreSQL route contracts are finalized.
 *
 * Expected integration surface:
 * - readSession(): GET staff session & capabilities (paired with /staff/sign-in and /auth/google)
 * - listFieldEntries() / saveReviewDecision(): admin field review queue & approval/rejection
 * - listInquiries() / updateInquiry(): inquiry list, assignment, status, and CSV export
 * - readContent() / saveDraft() / publishContent() / withdrawContent(): public results & editorial content
 * - pushFieldEntry() / uploadEvidence(): offline field sync with stable clientId + private media upload
 */
const productionPort = Object.freeze({
  readSession: async () => { throw new ServiceUnavailableError(); },
  listFieldEntries: async () => { throw new ServiceUnavailableError(); },
  saveReviewDecision: async () => { throw new ServiceUnavailableError(); },
  listInquiries: async () => { throw new ServiceUnavailableError(); },
  updateInquiry: async () => { throw new ServiceUnavailableError(); },
  readContent: async () => { throw new ServiceUnavailableError(); },
  saveDraft: async () => { throw new ServiceUnavailableError(); },
  publishContent: async () => { throw new ServiceUnavailableError(); },
  withdrawContent: async () => { throw new ServiceUnavailableError(); },
  pushFieldEntry: async () => { throw new ServiceUnavailableError(); },
  uploadEvidence: async () => { throw new ServiceUnavailableError(); },
});

export const demoPort = Object.freeze({
  initialize: initializeDemoStore,
  snapshot: readDemoSnapshot,
  saveFieldEntry,
  updateFieldEntry,
  updateInquiry,
  saveContentItem,
  updateContentItem,
  setOffline: setDemoOffline,
  failNextSync: setNextSyncFailure,
  sync: simulateSync,
});

export const appPort = DEMO_MODE ? demoPort : productionPort;
