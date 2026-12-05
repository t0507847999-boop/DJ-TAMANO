# DJ TAMANO CRM

The Hebrew CRM uses native HTML, CSS, and JavaScript. The separate business website is kept outside the CRM deployment. The Node server uses the Supabase SDK and queries with the signed-in administrator's access token, subject to RLS. Use a separate Supabase project and fictional records for testing.

## Local configuration

1. In your Supabase project, open **Connect** and copy **Project URL**. Open **Settings → API Keys → Publishable and secret API keys** and copy the **Publishable key** starting with `sb_publishable_`. If offered **Create new API keys**, use that option first. [Supabase API key guide](https://supabase.com/docs/guides/getting-started/api-keys)
2. Edit `.env.local` in the project root. If it is missing, run `Copy-Item .env.example .env.local` in PowerShell. Substitute both values below:

   ```dotenv
   SUPABASE_URL=https://your-project-ref.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_WITH_YOUR_KEY
   ```

   Use the hosted URL with no path. The server reads this file at startup. The browser receives an opaque HttpOnly session cookie. The server keeps Supabase access and refresh tokens in memory. Restarting the server ends local admin sessions. Git ignores `.env.local`.
3. Go to **Authentication → Sign In / Providers**. Turn off **Allow new users to sign up** and **Allow anonymous sign-ins**. Enable the **Email** provider for email/password login. These are project-wide settings. In a shared project, check their effect on other apps first. [Supabase Auth settings](https://supabase.com/docs/guides/auth/general-configuration)
4. Apply the migrations and create the administrator below. Then run these commands with Node.js 24:

   ```powershell
   npm.cmd ci
   npm.cmd start
   ```

   Open [the admin login](http://127.0.0.1:8000/admin/login) and sign in. Restart after configuration changes. Stop the server with Ctrl+C. For a hosted deployment, see the Render instructions below.

## Apply the SQL in Supabase SQL Editor

Use a fresh test project. Back up an existing project and check for name conflicts before applying either file. These preflight queries should return no rows in a fresh project:

```sql
select table_schema, table_name from information_schema.tables
where table_schema = 'tamano_private' or
      (table_schema = 'public' and table_name in (
        'customers', 'events', 'contracts', 'contract_templates',
        'contract_signatures', 'payments', 'audit_logs'
      ));
select id from storage.buckets
where id in ('tamano-signed-contracts', 'tamano-contract-templates', 'tamano-contract-drafts');
```

1. Open **SQL Editor → New query**. Paste the entire `supabase/migrations/202611280001_crm.sql` file and run it. It creates the tables, administrator allowlist, RLS and audit triggers.
2. In a new query, paste and run the entire `supabase/migrations/202611280002_private_storage.sql` file. It creates private PDF buckets for signed contracts and templates, with admin read access and no client writes. [Supabase Storage policies](https://supabase.com/docs/guides/storage/security/access-control)
3. In a new query, run the entire `supabase/migrations/202611280003_profiles_tokens_balances.sql` file. It adds administrator profile fields, a private token table, the RLS-aware balance view used by the dashboard, and a private bucket for draft PDFs.
4. For a fresh installation, run `supabase/migrations/202611280004_optional_event_end.sql`, followed by `supabase/migrations/202611280005_allow_unlimited_end_time.sql`. For the reported end-time issue on an existing installation with 001–003 applied, run 005. It also works if 004 was already applied. Saved times are preserved, and an unlimited end time is stored as SQL `NULL`.
5. Run `supabase/migrations/202611280006_official_contract_terms.sql` before using the updated contract editor. Postgres copies the approved terms and template version into new contracts. Existing unsigned drafts without a version receive the template on their next save. Signed contracts stay locked.
6. Under **Authentication → Users → Add user → Create new user**, create an email/password account you control. Mark its email confirmed if you verified it manually. Copy the **User UID** and replace the entire placeholder in the following query:

   ```sql
   insert into tamano_private.admins (user_id, display_name)
   values ('REPLACE_WITH_ADMIN_USER_UUID'::uuid, 'DJ TAMANO');
   ```

   This allowlist is separate from Auth registration. Removing the user's row revokes CRM access for subsequent database requests.

Each file wraps its changes in a transaction. Wait for success between files. If a file fails, inspect the error and resolve the conflict before rerunning that file. Do not rerun a committed migration. If switching to the Supabase CLI later, reconcile its migration history before using `db push`.

## Signing release gate

### Full contract PDFs

Install the server-side renderer from the site root with `python -m pip install -r requirements-pdf.txt`. If Python is installed under a different executable, set `TAMANO_PYTHON` to its path, then restart the local server.

After saving a contract, open its detail page for full preview, PDF download, and print. The verified three-page v1 original is filled in place. The renderer checks the saved template ID, version, terms, and original PDF hash. Exceptionally long names and notes go on numbered continuation pages. Drafts created before terms snapshotting must be opened and saved before they can produce a full PDF.

To retain drafts in Supabase, set `SUPABASE_SECRET_KEY` to a server-only `sb_secret_…` key in the ignored `.env.local` and restart. The browser never receives this key. The server uses it to create immutable draft objects at `<contract-id>/v<revision>-layout2.pdf` in `tamano-contract-drafts`. Every read still requires the administrator session and bucket RLS. Without the key the server can generate and download drafts on demand. A failed archive write can be retried by opening the saved contract PDF again.

Signed contracts use their stored signed PDF and SHA-256. They never fall back to draft generation. The real signing workflow is still disabled.

### Local signing test

Customer signing is disabled by default. The server binds to 127.0.0.1 and the signing test accepts only the single explicitly configured fictional contract. If a test email is configured, it must also match. Leave the signing mode blank on any instance containing live customer records.

Use a separate test Supabase project. Apply migrations 001 through 008 in order, starting after the last migration already applied. Migration `202612040008_personal_signing_links.sql` retires outstanding OTP links and preserves existing signatures and archives. Keep public sign-up and anonymous sign-in disabled. Customer accounts and email addresses are unnecessary. If you configure a test email, use a fictional address.

Set these in the server-only, Git-ignored `.env.local`, alongside the existing `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`:

```dotenv
SUPABASE_SECRET_KEY=sb_secret_REPLACE_WITH_TEST_PROJECT_KEY
TAMANO_SIGNING_MODE=local-test
TAMANO_SIGNING_TEST_CONTRACT_ID=REPLACE_WITH_FICTIONAL_CONTRACT_UUID
TAMANO_SIGNING_TEST_EMAIL=fictional-customer@example.invalid
```

Restart the server. Open the fictional contract from the admin dashboard and click **שליחת חוזה בוואטסאפ**. Local mode simulates the send and returns a link under `http://127.0.0.1:8000/sign/{token}` for a separate browser profile. Reissuing replaces the prior invitation. The link expires after seven days. Opening it starts a 15-minute browser session. Reopen the original link to renew the session. Customer submission is one-use. The customer can download the final copy after the administrator signs as supplier, while the link remains valid.

The button is active for the designated test contract when its status is draft, awaiting customer signature, or expired. If the button is disabled, check that the configured contract UUID and email both match the displayed contract and that the running server has local test mode and the Supabase secret configured. Use **העתקת קישור החתימה** after successful simulation.

Verify the configured contract through the authenticated CRM. A direct REST read of `public.contracts` with the server secret can return HTTP 403 with PostgreSQL code `42501` because the CRM grants table reads to the authenticated role and checks the administrator allowlist via RLS. The CRM uses the administrator session for those reads and the server secret for the signing RPC and private PDF storage. Keep the table grants and RLS policies in place.

The future public URL is `https://dj-tamano-crm.vercel.app/sign/{token}`, where `{token}` is 64 lowercase hexadecimal characters. Treat the full URL as a credential, including in access logs. The server stores only its SHA-256 digest in Supabase. Live signing and Meta delivery are disabled in the CRM.

### Meta Utility template

Configure `dj_tamano_contract` in Hebrew (`he`). The proposed body is `שלום {{1}}, חוזה שירותי המוזיקה של DJ TAMANO לאירוע בתאריך {{2}} מוכן לעיון ולחתימה.` Body parameter 1 is the contract customer name and parameter 2 is the event date in DD/MM/YYYY. Configure URL button 0 as `לעיון ולחתימה` with `https://dj-tamano-crm.vercel.app/sign/{{1}}`. The button parameter carries only the token suffix.

The server-only Cloud API transport reads `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_GRAPH_API_VERSION` (a supported Graph version in `vNN.N` format). Local simulation requires none of them. The template and public route still need production setup before real delivery can be enabled.

### Archive and verification

Finalization uploads an immutable candidate by SHA-256, reads it back to verify the bytes, and then commits the signed contract and audit entries under a database row lock. A rejected or interrupted attempt can leave an unreferenced private object. Retry the supplier operation if the contract is still waiting for the supplier. If finalization already committed, use the archived PDF. Do not delete objects after an ambiguous response. Any orphan cleanup should verify the absence of a database reference while finalization is stopped.

The corrected three-page Hebrew wedding PDF is preserved byte-for-byte at `supabase/private-templates/dj-tamano-wedding-corrected.pdf`. Administrators can download it from a wedding contract's detail page. The original template and archived signed PDFs retain their original bytes.

Migration 006 registers version 1 with the original PDF's SHA-256. The local server serves the original PDF through the protected template endpoint. For future hosted storage, upload the exact bytes to the path recorded in `contract_templates.pdf_path` in the private `tamano-contract-templates` bucket. Use a new object and catalog version for any changes.

Before any real signing, verify these cases in the target test project:

- A publishable key without a session cannot read any CRM table or download a private PDF. An authenticated, unlisted user cannot read or write CRM data or access private PDFs, including through direct API requests.
- An allowlisted administrator can sign in, create fictional records and record valid payments. Overpayments, forged signed states, and browser writes to private buckets fail. Removing the allowlist row denies subsequent CRM access.
- Public sign-up and anonymous sign-in fail. Signing routes remain gated. Test expired, revoked or replayed links, changed contract versions, concurrent submissions, and access to the exact signed PDF.

## Vercel Preview

Use the separate `dj-tamano-crm` Vercel project with a Preview branch. At `/` the CRM redirects to `/admin/login`. The build publishes only the CRM. The business site's HTML and media are excluded from Vercel packaging. Use the Other framework preset, Node.js 24, and the build command and output directory from `vercel.json`. Run `npm run stage:preview` from the linked workspace and use the returned folder as the CLI working directory. It contains only CRM inputs and the Vercel project link. This also avoids scanning the unreadable legacy asset directory. Run `vercel build` from the staging folder to build locally with Node.js 24, Python 3.12 and `uv` available.

The Node function handles `/admin`, `/admin/*` and `/sign/{token}`. The protected Python function renders with the same PyMuPDF code used locally. It accepts authenticated server-to-server requests and enforces a 4 MB payload limit. Preview App Origin defaults to the generated deployment URL. Access the CRM using that exact origin or set the override for a stable Preview alias.

| Variable | Scope |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | Set all three from the same Supabase project. Use a test project on Preview. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Required. They provide shared, expiring sessions and rate limits across function instances. Use separate Preview and Production Redis databases. |
| `TAMANO_RENDERER_SECRET` | Required. Set a random server-only value of 32 characters or longer for authentication between the Node and Python functions. |
| `TAMANO_SIGNING_MODE` | Use `local-test` on Preview. Leave blank on Production until manual signing is approved. Set `manual` on Production only when ready. |
| `TAMANO_SIGNING_TEST_CONTRACT_ID`, `TAMANO_SIGNING_TEST_EMAIL` | The contract ID is required for Preview signing. An email, when configured, must also match. |
| `TAMANO_APP_ORIGIN` | Optional Preview override. Set to the exact HTTPS `.vercel.app` alias with no path or trailing slash. Production uses `https://dj-tamano-crm.vercel.app`. |
| `VERCEL_URL`, `VERCEL_ENV` | Vercel system variables. Keep system environment variables exposed to functions. |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Optional for authorized automation. Requests from a Vercel-authenticated browser use that same session for the internal PDF call. The separate renderer secret remains required. |

Leave the `WHATSAPP_*` variables unset. In the contract detail screen, **הכנת הודעה לוואטסאפ** issues a personal link and prepares a message to the contract phone number. **פתיחת הודעה בוואטסאפ** opens the composer. The administrator sends the message manually in WhatsApp. Preview uses fictional contract data.

Before deployment, confirm migrations 001–008 and the administrator allowlist in the Preview Supabase project. Place the original template at its catalog path `wedding/v1/dj-tamano-wedding-corrected.pdf` in the private `tamano-contract-templates` bucket. The renderer checks its SHA-256. This is a separate authorized setup step. Keep Storage buckets private and existing RLS policies enabled. No new CRM migration is needed.

A newly created Vercel project can reject its first deployment when explicitly targeted to Preview. If that happens, stop the rollout under a Preview-only policy.

After the Preview deployment, verify the login page at the project root, allowlisted login, denial for anonymous and unlisted users, draft generation from private storage, opening a new personal link on mobile, drawing and submitting a signature, duplicate submission rejection, supplier signing, and archived PDF download. Test that a revoked or expired link cannot retrieve a PDF and that a token from another contract cannot authorize signing. Keep Preview protection enabled and use a browser authorized to access Preview when testing links. Treat full signing URLs and access logs that contain them as sensitive.

Before pushing, inspect the branch diff and tracked file list for secrets and private PDFs. The workspace ignore rules exclude local environment files, generated PDFs, private templates, logs and common key files. If an excluded file was previously tracked, Git ignore rules alone do not remove it from history.
# Deploy the CRM on Render

Use the repository's `render.yaml` as a Render Blueprint. The Docker web service runs
Node.js 24 and installs the pinned PyMuPDF dependency. It starts `server.mjs`,
binds Render's `PORT`, and exposes `/healthz` for the HTTP health check.
`/healthz` checks whether the HTTP process is responding.

1. Use a private repository. Review staged files and the history of any existing
   repository before pushing. The ignore rules cover new local environment files,
   PDFs, and common customer export locations. Previously tracked files and history
   require separate review. Store customer exports outside the repository.
2. In Supabase, verify that migrations 001–008 are applied and that the authorized
   administrator is in the allowlist. Keep public signup disabled, RLS enabled,
   and all three PDF buckets private. The exact approved template belongs at
   `wedding/v1/dj-tamano-wedding-corrected.pdf` in `tamano-contract-templates`.
   The app verifies the downloaded file against the SHA-256 in the template catalog.
3. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`,
   `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in Render's environment.
   The secret key is used server-side for private draft writes and signing. Render
   provides `RENDER_EXTERNAL_URL`. If using a custom domain, set
   `TAMANO_APP_ORIGIN` to its exact HTTPS origin and use that domain for login and
   signing links. Administrator passwords are managed in Supabase Auth.
4. Open the deployed URL and verify login and denial for an unlisted account.
   On a separate test project, create a fictional contract, generate the PDF,
   issue a personal link, submit the customer signature, submit the supplier
   signature and download the signed archive. Restart the service and confirm
   that the contract and signed archive remain accessible. With the Blueprint's
   `manual` mode, WhatsApp opens a composer for the administrator to send the
   link. Leave `TAMANO_SIGNING_MODE` blank to disable customer signing.

CRM records and signing state are stored in Supabase Postgres. PDFs are stored in
Supabase Storage and sessions in Upstash Redis. Render requires no persistent disk
for these records.

## Automatic delivery of signed PDFs in WhatsApp

1. Apply `supabase/migrations/202612050009_signed_whatsapp.sql` after migration 008
   before enabling delivery. The migration leaves previously signed contracts
   untouched. The customer can opt in separately when signing, for the number on
   that contract. The opt-in, wording version and timestamp are persisted when
   the signature is accepted. An unchecked box still allows the customer to sign.
2. In WhatsApp Manager, create a Hebrew (`he`) Utility template with a **Document**
   header. Use a static transactional body such as
   “החוזה שלך עם DJ TAMANO נחתם על ידי שני הצדדים. עותק החוזה החתום מצורף להודעה.”
   Use a fictional sample PDF for approval. Use no body variables or dynamic
   buttons. The app verifies that Meta reports the template as approved and Utility
   before uploading the real PDF.
3. In the Render service's **Environment**, set the values below. Use a Meta token
   with access to this WABA and sender number and the
   `whatsapp_business_messaging` and `whatsapp_business_management` permissions.

   | Variable | Value |
   | --- | --- |
   | `WHATSAPP_SIGNED_DELIVERY_ENABLED` | `false` during setup. After testing, set it to `true` in the Blueprint when ready to enable sending. |
   | `WHATSAPP_ACCESS_TOKEN` | Meta access token |
   | `WHATSAPP_PHONE_NUMBER_ID` | Meta sender phone-number ID |
   | `WHATSAPP_BUSINESS_ACCOUNT_ID` | WhatsApp Business Account ID |
   | `WHATSAPP_GRAPH_API_VERSION` | Graph API version supported by your Meta app, including the `v` prefix |
   | `WHATSAPP_SIGNED_TEMPLATE_NAME` | Approved Hebrew document template name |
   | `WHATSAPP_APP_SECRET` | Meta app secret for verifying callback signatures |
   | `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Random verification token chosen for this callback |

   Keep the existing Supabase and Upstash variables and `TAMANO_SIGNING_MODE=manual`.
   The WhatsApp integration stays disabled unless explicitly enabled.
4. With sending still disabled, register `https://dj-tamano-crm.onrender.com/webhooks/whatsapp`
   in Meta using the same verification token. Set the app secret, sender phone-number ID and
   WABA ID in Render before subscribing to the WABA's `messages` events. GET verification
   needs the verification token. POST validates Meta's signature and the configured account
   and sender IDs. Once you enable delivery, test with an opted-in recipient and a fictional
   contract. Verify receipt of the attachment and the status in the signed contract screen.

The server uploads the hash-verified PDF from private Supabase Storage directly to
Meta, then sends a document-header template using the returned media ID. The signed
contract screen shows the signing completion alert and WhatsApp status. The message
ID and send time are stored in Supabase. Meta's API acceptance, send confirmation and
delivery confirmation have distinct statuses. The retry button is available after a
confirmed failure. An ambiguous network result waits for a signed Meta callback so
a retry cannot accidentally send the same PDF twice. Pending work and expired
preparation claims are picked up while the Render process is awake. On a free
instance that has spun down, processing resumes when it wakes.

### Manual sharing of the signed PDF

With `WHATSAPP_SIGNED_DELIVERY_ENABLED=false`, the signed contract screen shows the
completion notice and lets the administrator download the private PDF and open a
WhatsApp composer for the contract phone number. Attach the downloaded file and
send it from WhatsApp. The customer can also reopen their personal signing link
while it is valid to download the signed PDF from the completion screen. Keep
`TAMANO_SIGNING_MODE=manual` to enable the existing signing flow. No email variables
or new Supabase migration are required for manual sharing.

### Install the private management app

Open the CRM on its HTTPS Render domain.

- **iPhone:** In Safari, choose Share, Add to Home Screen, and Open as Web App
  when offered. Open the DJ TAMANO icon and sign in.
- **Android:** In Chrome, open the browser menu and choose Install App.
- **Desktop:** In Chrome or Edge, use the install icon or the browser's app menu.
  In recent Safari on macOS, use File → Add to Dock.

The installed app uses the same server-side manager sign-in and Supabase data.
There is no public registration route. Keep public signup and anonymous sign-in
disabled in Supabase Auth and maintain the administrator allowlist. The Service
Worker handles manager navigations online and shows a generic offline notice.
It never puts pages, customer data, signatures or PDFs into Cache Storage.
The public personal signing links remain outside the PWA scope.
Customer management requires only a name and phone. A contract may include an email.
New records without an email store an empty string in the existing Supabase columns.
Updates that omit email preserve the stored address. Manager login still uses email.

The dashboard displays in-app alerts for contracts awaiting supplier signature,
recently signed contracts and events in the next seven days. It refreshes alerts
while open. On a signed contract, prepare the PDF and open the system share sheet;
choose WhatsApp if installed and available. On browsers without PDF file sharing,
download the PDF and attach it to the prefilled WhatsApp message manually.
No new Render service or environment variable is required.

### Recycle contracts and events

Apply migration `202612050010_recycle_records.sql` after 009 in Supabase. It adds
administrator-only recycle markers and RPCs. It does not delete existing records.
The app only shows the recycle controls after the migration is available.
Contracts and events move to the recycle bin and can be restored independently.
Moving a contract revokes every prior signing link, including consumed links used
for customer downloads. Restoring the contract preserves the signatures and PDF
but does not reactivate old links. An unsigned draft can get a new link after
restoration if the existing signing flow permits it. Managers can open and
download the original signed archive from the recycle bin.

Moving an event only removes it from the active event list, calendar and reminders.
When linked contracts exist, the app requests explicit confirmation and keeps all
linked contracts and payments. Recycled contracts are excluded from active balances
and new payment entry, while historical payments remain visible.

### Push notification when the customer signs

On the first use, the app pins the VAPID seed in the existing private Upstash
Redis. A Render Blueprint supplies the initial `TAMANO_PUSH_SEED` if available;
otherwise the server generates a random seed. Keep the Upstash data when
redeploying so enrolled devices retain the same public key. The feature uses
Redis for the device and duplicate suppression, and the existing
Supabase signing RPC to confirm that the recipient still has manager access.
It does not need a Supabase migration, email delivery, or WhatsApp API.

On the phone, open the installed CRM, sign in, and choose **Settings → Enable
notifications on this device**. Allow notifications when the phone asks.
Enabling a second device replaces the first. On iPhone, use iOS 16.4 or later
and launch the app from its Home Screen icon. The phone's notification and
Focus settings control lock screen visibility. A tap opens the relevant
contract through normal manager authentication.

The only Push event is a successfully saved customer signature while the
contract is awaiting supplier signature. There are no scheduled reminders or
automatic retries of uncertain deliveries. Verify on your phone with a
fictional contract and the screen locked.

### Wedding quotes

Apply migration `202612050011_wedding_quotes.sql` to enable the Quotes tab. It
creates additional tables and functions and does not change existing records.
Create a wedding event and open **Quotes → New quote**. The approved two-page
layout has editable content, totals and deposit percentage. Save to preview the
current revision or download the A4 PDF. Chromium is installed in the existing
Render container for that PDF. The manager can share the PDF using the system
share menu or download it and attach it manually in WhatsApp.

Issue a personal link to let the couple review and approve the quote. A link
expires after 14 days. Editing a sent quote or issuing a new link invalidates
the previous link. Approval locks the proposal and can notify the device already
enrolled for Web Push. Converting creates one editable contract linked to the
wedding event, with the approved price and deposit. The contract uses the existing
legal template and signing workflow. Preview and PDF never include the internal
customer phone or email fields.

The manager preview and personal link open the RTL flipbook. The shared URL
initially serves a generic branded Open Graph card. The browser loads the private
booklet separately using the same expiring token. The PDF is also token-protected.
This reader update requires no migration beyond `202612050011_wedding_quotes.sql`.

