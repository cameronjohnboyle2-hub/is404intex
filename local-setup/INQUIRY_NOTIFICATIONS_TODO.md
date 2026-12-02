# Inquiry notifications: AWS integration to do

## Decision

Use an AWS email service for inquiry notifications when the team integrates the local prototype with the shared application. Amazon Simple Email Service (SES) is the intended AWS option; confirm the team's AWS account, region, sender domain, and deployment design before implementation.

## Notifications required

- After a public inquiry is saved, send an acknowledgement to the submitter's provided email address.
- When an inquiry is assigned or reassigned, notify the assigned staff member at their staff email address. Staff should sign in to view inquiry details.

## Current local behavior

The local prototype creates records in `srca_demo.local_notification_outbox` for display as previews in the admin UI. These records are **not sent emails** and the outbox is a local testing aid, not a production delivery queue. Existing inquiries submitted before the preview feature was added do not have an acknowledgement preview. The local prototype does not set `inquiry_acknowledgment_sent_at` or `inquiry_owner_notified_at` for previews.

## Work remaining

- Coordinate the inquiry and notification contract with Cameron's routing and notification work and confirm the application branch with the team.
- Configure and verify an SR&C-owned sender identity and domain in SES, including the required domain authentication and appropriate sending access. Confirm sandbox status and allowed recipients before testing delivery.
- Build a durable delivery workflow that records notifications after the relevant database transaction, handles retries and failures without losing inquiries, and prevents unintended duplicate emails. Do not treat queued or previewed messages as delivered.
- Define when the two existing `*_sent_at` / `*_notified_at` fields are updated, based on actual provider acceptance or delivery status, and account for reassignment and delivery failures.
- Keep AWS credentials and SMTP/API secrets out of source control and browser code; configure the deployed server with appropriately scoped AWS permissions.
- Test acknowledgement, assignment, reassignment, failed delivery and retry using authorized test recipients. Verify delivered messages and monitor bounces and complaints before production use.

All current implementation and test records are local. No AWS email integration has been configured and no messages have been sent.
