# SR&C Configurable Field Capture — Admin & Field Staff Guide

One-page guide for staff using the internal adaptive field capture beta (`/staff/admin` and `/staff/field/`). Uses fictional data for demonstrations and testing.

---

## 1. How to Add or Update a Field Form (Admin)

1. Sign in to the staff portal and open **Form templates** (`/staff/admin/capture/forms`).
2. Select an existing template (such as **Water & WASH** or **School-fee support**) or click **Create new form** (or **Duplicate** to copy an existing layout with fresh field IDs).
3. Under **Form builder**:
   - Edit the form title or click **Add field** (`text`, `number`, `date`, `boolean`, or `choice`). New fields default to optional.
   - Update field **Labels** and **Help text**, toggle **Required** if needed, set **Unit** / **Whole numbers only** on number fields, or add/rename **Choice options**.
   - Use **Move up** / **Move down** to arrange the field order for mobile phones.
   - Click **Mobile preview** to check how the form fits on a 360 px screen.
4. Click **Save draft** to store changes privately without changing field phones yet. If another admin saved a newer draft, click **Refresh latest & reapply my edits** so nothing is lost.
5. Click **Publish** when ready. A summary confirms added, removed, and renamed fields. Existing historical versions remain read-only for older offline submissions and historical metric lookups.
   - *Example (comparable to GALS graduation attendance):* An admin can add an attendance count or completion choice directly in Form templates, publish a new version, and field phones receive it on their next refresh with zero developer changes.

---

## 2. How to Prepare a Phone & Capture Offline Visits (Field Staff)

1. While connected to mobile data or Wi-Fi, sign in at `/staff/sign-in` and open **Field app** (`/staff/field/`).
2. Tap **Prepare for offline** on the home screen. Wait until all three checks pass and the status says **Ready for field visits** (form definitions cached, app shell cached by the Service Worker, and phone database verified). Keep this signed-in capture tab open while offline; the server-side feature flag cannot be checked by a cold offline reload.
3. In the field (even with **zero signal / airplane mode**):
   - Continue in the already-open, authorized capture workspace. If the browser is restarted or the page is cold-reloaded without connectivity, reconnect and sign in again before opening capture.
   - Tap **Fill out a form**, pick the form (e.g., **Water & WASH**), check the pre-filled Solomon Islands calendar date (`Pacific/Guadalcanal`), enter answers, and optionally add a note. Drafts save automatically on the phone.
   - Or tap **Take a note** for a quick visit reminder note.
   - Tap **Review entry** and then **Confirm & save to phone**. The status updates to **Saved on this phone**.
   - *(Optional Pijin voice shortcut, only when enabled online)*: Speak clearly (up to 20 seconds), tap **Stop**, verify the editable transcript and **Suggested** fields with quoted evidence, adjust anything needed, or tap **Continue by hand**. Audio stays in temporary memory only while the form is open and is discarded immediately on accept, discard, close, or confirm.
4. Back in coverage, open **Saved capture work** (or reload while signed in) and tap **Sync now**. Records upload one by one in order and show **Synced**. If your session expired, tap **Sign in to sync**—your saved phone records stay protected for your account.

---

## 3. How to Review Records & Update Dashboard Metrics (Admin)

1. Open **Field submissions** → **Field records (Forms & Notes)** (`/staff/admin/capture/records`).
2. Filter by **Forms** or **Notes**, review status, template, or date range. Click a row to load its answers and note, then **Approve**, **Reject** (with reason), or **Acknowledge** (notes). *(A different staff member must review someone else's submission.)*
3. Open **Field metrics** (`/staff/admin/capture/metrics`) to view approved counts and sums by date range, week, month, or choice category.
4. Click **Create metric** (or edit an existing card), test a sample calculation with **Preview**, and click **Save metric**. Click **View records** on any bucket row to drill down to contributing approved records. Notes and pending/rejected forms never affect metrics.

---

## 4. Production Approvals Needed Before Live Data

- **Pijin Voice Pilot Gate:** Voice remains **off by default** (`CAPTURE_VOICE_MODE=off`; local beta includes `fixture` simulation only). Before enabling pilot/live voice, run the 10-clip scripted Android benchmark at 128 kbps upload with a native speaker (`>= 9/10` accurate key facts and `< 10s` round-trip after Stop) and obtain SR&C speech handling approval.
- **Offline Device Window & Lock Policy:** Beta uses a 72-hour offline capture window from last online sign-in and clears answer/note payloads from local receipts immediately after server acknowledgment. Confirm device-lock timeout, shared-device sign-out policy, and retention rules with SR&C and the production identity owner (Lex) before real beneficiary data.
- **Shared Supabase / AWS Migration:** Apply `database/migrations/20261202_adaptive_field_capture.sql` with the database owner (Nolan) and team review before hosted deployment.
