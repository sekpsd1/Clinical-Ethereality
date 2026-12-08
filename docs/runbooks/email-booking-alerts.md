# Email alerts for confirmed consultation bookings

The app queues an email alert in the existing doctor notification when the guarded payment transition schedules a consultation. This covers in-app slip verification, provider webhook persistence, Admin provider fallback and manual review. The email and LINE workers keep their own delivery state and use compare-and-swap to preserve concurrent changes. The email worker runs after commit. Older notifications, rejected payments, unconfirmed bookings and rescheduling do not enqueue email.

`User.email` has no work-address verification marker and may come from LINE or a profile edit. The Doctor profile has no mailbox field. Use a server-only directory maintained from clinic-confirmed work addresses. Key each Doctor entry by internal User ID and configure one designated Admin User ID with one mailbox. The worker rechecks booking ownership, approval, time, verified payment and active roles. The recipient ID and a keyed mailbox fingerprint pin the approved address at confirmation. Missing, invalid or changed configuration fails closed for the affected recipient. A new address does not inherit an old attempt. No schema migration is required.

The message contains a confirmation, the start and end in Bangkok time and a generic link to the role-protected schedule. Durable state contains internal staff IDs, keyed fingerprints, retry keys and redacted outcomes. The provider request and its response are never logged by the application.

## Retry and monitoring

Each invocation processes up to two jobs. Each send has a 10-second timeout. A 60-second JSON lease coordinates concurrent workers. A stable provider idempotency key and fingerprint of the exact request are saved before sending. Transient failures back off from two minutes up to one hour, for at most eight attempts. The deadline is the earlier of the start of the booking or 23 hours from confirmation. API acceptance is saved per recipient. An interrupted write can repeat the same request within Resend's 24-hour deduplication period. API acceptance does not prove inbox delivery. [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys)

The authenticated endpoint returns aggregate counts only. Monitor runner failures and successful invocation age. Terminal recipient errors remain on the marker and make the invocation that saves them report attention. Keep scheduler failure notifications enabled to preserve that signal. Review an ambiguous send before contacting the recipient manually. Replacing provider credentials or sender details invalidates a previously pinned request. Plan changes when the queue is drained and keep existing retry keys. Keep the job secret stable for already-marked jobs.

## Separately approved release

1. Approve the exact revision, Plesk worker, build and rollback revision. Deploy with `ENABLE_EMAIL_BOOKING_ALERTS=false`. Obtain separate approval for provider adoption, sender verification, credential provisioning and the new scheduler.
2. Confirm the Doctor's work mailbox and the chosen active Admin account and work mailbox through the clinic. Configure `EMAIL_BOOKING_ALERT_RECIPIENTS` privately with this shape using exact internal User IDs. The addresses below are examples.
   ```json
   {"doctors":{"doctor-user-id":"doctor@example.invalid"},"admin":{"userId":"admin-user-id","email":"admin@example.invalid"}}
   ```
3. Set `EMAIL_PROVIDER=resend`, a verified bare sender address in `EMAIL_FROM`, and a sending key in `RESEND_API_KEY`. Set a separate random `EMAIL_BOOKING_ALERT_JOB_SECRET` of at least 32 characters and the canonical HTTPS `NEXT_PUBLIC_APP_URL`. Keep credentials and staff addresses out of Git, logs and chat.
4. Configure a separate Plesk task to run `npm run job:email-booking-alerts` every minute with the URL and job secret in its private environment. The runner POSTs to `/api/jobs/email-booking-alerts` with `x-clinical-job-secret`. Leave the existing LINE scheduler in place.
5. For a separately approved synthetic booking, use `EMAIL_BOOKING_ALERT_MODE=test` and `EMAIL_BOOKING_ALERT_TEST_CONSULTATION_ID` for that exact pending consultation. Enable before confirmation. Use the approved test confirmation path with no patient data. Check two intended deliveries, Bangkok times, role-gated links, one accepted attempt per recipient on replay and the original LINE behavior. Turn the email flag off after the test. Confirm recipients received the messages. Set `EMAIL_BOOKING_ALERT_MODE=all` only after explicit activation approval.

To roll back, turn off the email flag and disable its Plesk task. Allow already-started requests to finish. Retain the markers for investigation. If necessary, restore the approved prior build through the Plesk release procedure. Re-enabling does not backfill confirmations made while disabled. Existing markers can only resume in their original mode and within their deadline.
