# Local vertical-slice status

These are local prototypes. Keep fictional data only; no changes have been deployed or applied to the shared Supabase schema.

1. Field submission and review: local online fictional entries can be submitted, reviewed, rejected and audited. The local supplemental table stores test-only form and consent flags; it is not a production consent model. Offline queuing, sync, project selection, private evidence and attachment uploads remain to be implemented and coordinated with the field-app owner.
2. Field results: the local dashboard counts local field entries; the public site shows aggregate counts only when the local entries are approved and marked for public sharing. This is not an approved production results definition, nor a claim about actual beneficiaries.
3. Stories and photos: the two fixed fictional examples support review, publication and withdrawal. Arbitrary story entry, image upload, secure storage, complete subject and guardian consent recording, and production-ready withdrawal remain to be built. The fixed AI-generated image is an illustration, not a real project photo.
4. Inquiry notifications: local outbox previews do not send email. AWS SES delivery remains to be integrated; see INQUIRY_NOTIFICATIONS_TODO.md.
5. Permissions: the chosen local model is Admin and Staff. Both can view inquiries, submit and review field entries, and manage supported content. Only Admin can assign/respond to inquiries and export CSV. All checks are repeated on the local server, but production identity, MFA, multi-instance session storage, and permission policy still need team review.
6. Public page text: local draft/preview/publish/withdraw is connected for mission and vision (homepage and About page), three Our Work descriptions, and the fictional local update. Other copy, stories, photographs, media upload and broader CMS behavior are not yet connected. Text was seeded from existing app copy for local testing, not independently approved by the client.
7. Inquiry CSV: the local server requires an active Admin session, exports all inquiries, and escapes spreadsheet formula prefixes. Staff cannot export through the API. Production authorization and export policy remain to be integrated.

Local development uses React, Node.js/Express, PostgreSQL and SQL. No email, shared-database changes, GitHub updates or deployment are performed by these local slices.

Current contract alignment and review steps: [CONTRACT_ALIGNMENT_REPORT.md](CONTRACT_ALIGNMENT_REPORT.md).
