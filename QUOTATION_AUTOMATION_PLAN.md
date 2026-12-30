# Quotation Automation Plan

**From customer email to quotation, and the automatic thank-you reply to new customers**

| | |
|---|---|
| Last updated | 2026-12-24 |
| Replaces | `AUTOMATION_PLAN.md`, renamed to this file. Its old Part A, Part C and build order are rewritten below. The report automation part (old Part B) is not covered here; see the note in section 7. |
| State of the code described | `main` at `817b8dc` (2026-12-24): includes the thank-you email, the Enquiry Automation page and the Leads & Follow-ups page |
| Mailbox | `sales@beanalytic.com` (Microsoft 365) |

How to use this document:
- **Section 2** lists the rules every part of the automation follows. Check new ideas against them first.
- **Section 3** describes how the flow works **today**, step by step, with the files and tables involved.
- **Section 4** is the **thank-you email** to every new enquiry (built 2026-12-22), with brochures for new customers.
- **Section 5** is the **Azure / Microsoft 365 setup** for IT, so the app reaches only sales@. It can be handed to IT as it is.
- **Section 6** lists the later steps. **Section 8** lists the checks before going live.

When the code changes, update this file in the same session.

---

## 1. Why we are doing this

Before Lab Bee, every enquiry moved between people by hand:

> customer email (Outlook) → staff forward it → testing team checks feasibility → Accounts / Marketing write the quotation → customer sends a PO → Accounts ask Testing for a slot → Testing books it.

Each handoff added hours or days. The goal is:
- the system **reads, checks and drafts**;
- people **decide and approve**;
- every step is **recorded** (who did what, and when), so we can measure the time to quote and the conversion rate.

---

## 2. Rules for all automation

These were agreed earlier and still apply.

1. **Customer data stays in the lab.** All AI reading runs on the lab's own model (a llama-server on the GPU PC, `AI_PROVIDER=local`). The code refuses to create a Claude client unless `AI_PROVIDER=claude` is set on purpose. No customer text goes to an outside AI service.
2. **Confidential mail waits for a person by default.** Defence customers (HAL, BEL, DRDO, ISRO, …) and mails marked confidential wait until a staff member clicks **Send to AI** or **Handle manually**. Since 2026-12-24 Administration can let the lab's **own** AI read them without the click (Enquiry Automation → Email reading, **off by default**; see 3.3). Never Claude.
3. **The AI only reads.** It copies what the customer wrote. Feasibility, chamber choice, test hours, price and the NABL suggestion are calculated by fixed rules in code. Missing test conditions are listed for the customer to answer. The system may suggest a value, but it counts only after a tester accepts it.
4. **A person approves everything that is sent to a customer.** Today staff copy the drafted text into Outlook and send it themselves. **The one agreed exception** is the thank-you email to new enquiries in section 4 (asked for on 2026-12-15, widened to every new enquiry on 2026-12-22). It is a fixed text written by us, not an AI answer, and it makes no promise about feasibility or price.
5. **Nothing is lost.** Every mail is stored once (`inbound_emails`), errors are retried, and when the AI PC is off, mails wait until it is back.

---

## 3. The current flow (as built)

### 3.1 Overview

```
Customer ──email──► sales@beanalytic.com (Microsoft 365)
                          │
                          │  every 5 min (Microsoft Graph, Mail.Read; Mail.Send for the thank-you)
                          ▼
   [1] Read the mailbox ─────── intake/intakeScheduler.js → intake/intakeService.js
         store the mail in inbound_emails, files in rfq-files/<year>/email-<id>/
                          │
   [2] Checks before the AI ─── confidentialityPolicy.js, emailIntakeAgent.js
         ├─ confidential? ──► no AI; staff choose "Send to AI" or "Handle manually"
         ├─ staff reply, or staff writing to an outside company?
         │                ──► no AI; added to the enquiry's history
         └─ otherwise     ──► [3]
                          │
   [3] Local AI reads it ────── localIntakeAgent.js (llama-server at LOCAL_LLM_URL)
         classification + customer, EUTs, tests, missing details, summary
                          │
   [4] Create or match ──────── intake/requestService.js
         create / follow-up / duplicate / linked / ignored
                          │
   [5] Enquiry stages ───────── enquiry/workflow.js (applyAction)
         New → Feasibility → Reply → Quote → Follow-up → Won / Lost
         (every change: rfq_events row + notification to the right team)
                          │
   [6] Thank-you email ──────── autoReply/thankYou.js (section 4)
         new enquiries only; brochures for new customers
```

### 3.2 Step 1: reading the mailbox

| Item | How it works today |
|---|---|
| Connection | Microsoft Graph, app-only (client credentials). `mailSource/graphAdapter.js` gets a token with `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` and reads `RFQ_MAILBOX`. It never marks mail as read or moves it. The only thing it sends is the thank-you email (section 4). |
| When | `intake/intakeScheduler.js` checks the settings every minute and reads the mailbox at the interval set on the **Enquiry Automation** page (default 5 minutes), when reading is switched on there. The first run looks back 24 hours (a setting). Later runs start 15 minutes before the last successful run. Each run is logged in `intake_runs`. |
| What is read | Inbox, up to 100 mails per run, oldest first, so a forward comes after the mail it forwards. For each mail the adapter reads the body (plain text), the attachments, mails forwarded as attachments (parsed by `parseEmail.js`) and the confidentiality markers: Outlook sensitivity, Purview label and categories. |
| Stored | One row per mail in `inbound_emails`. `internet_message_id` is unique, so a mail is never handled twice. Files are saved to `rfq-files/<year>/email-<id>/` (or `RFQ_FILES_DIR`) by `enquiry/attachments.js` and can be opened from the enquiry. Confidential mails' files are stored too; they stay on our server. |
| Errors | A failed mail (`decision = 'error'`) is tried again after 10 minutes, at most 3 times. If it was moved to another folder it is found there; if it was deleted, Lab Bee stops trying. While the AI PC is off, the mail waits and the wait does not count as a failed try. |

### 3.3 Step 2: checks before the AI

In this order (`intake/emailIntakeAgent.js`):

1. **Confidential** (`intake/confidentialityPolicy.js`). A mail is confidential if any of these is true:
   - the sender marked it Confidential or Private in Outlook;
   - it has a sensitivity label containing confidential, restricted, secret or private;
   - staff gave it the Outlook category "Confidential";
   - the subject contains `[CONFIDENTIAL]`, `[RESTRICTED]` or `[NO AI]`;
   - a restricted domain or keyword (HAL, BEL, DRDO, ISRO, CEMILAC, Indian Navy, defence, …) appears anywhere in it.

   More domains and keywords can be added on the Enquiry Automation page (Email reading tab). A confidential mail is decided from its subject only, and it waits for staff (`intake/confidentialHandling.js`).

   **With the setting "Read confidential emails with the lab's own AI automatically" on**, new confidential mails go to the local AI like any other. The enquiry stays marked Confidential, with the reasons and a Timeline entry. Mails with `[NO AI]` in the subject still wait, an enquiry staff chose to handle manually is not filled in, and enquiries already waiting still need the click. The setting has no effect with `AI_PROVIDER=claude`.
2. **Internal**: the sender's domain is one of the staff domains on the Enquiry Automation page (default `beanalytic.com`). No AI is used; the mail is added to its enquiry's history if one exists. **Requests that staff pass on are read** (since 2026-12-24): forwards (`Fw:` / `Fwd:`), and new mails written only to our own addresses, with the request attached, pasted or in the staff member's own words. The customer is the outside company named in the mail, and no thank-you is sent. Not read: replies (`Re:`), and mails staff write to an outside address.
3. Everything else goes to the AI.

### 3.4 Step 3: the AI reads the mail

`intake/localIntakeAgent.js` uses the local model through `intake/localAi.js`. The prompt and schema are in `emailIntakeAgent.js`. The AI returns:

- **Classification**, one of:
  - `new_enquiry`: testing asked for the first time;
  - `service_enquiry`: reliability, software or training only;
  - `slot_request`;
  - `enquiry_followup`;
  - `po_or_approval`;
  - `tender_notice`: from a procurement portal;
  - `internal_discussion`;
  - `not_rfq`.
- **Customer**: company, contact person, email and phone.
- **Customer details**: reference (RFQ / bid / PO number), deadline and requested test window.
- **EUT items**: name, part number, quantity, dimensions and weight, each as written. Units are converted in code (`intake/normalize.js`), not by the AI.
- **Tests**: name as written, discipline, standard, method, procedure, conditions and source. Services go in a separate list.
- **The rest**: `missing_fields`, `requested_info`, `asks_for_quote`, `non_testing_service`, `urgent` and a short summary.

### 3.5 Step 4: create the enquiry or add the mail to one

`intake/requestService.js` handles every stored mail that has not been handled yet. A mail belongs to an existing enquiry if any of these is true:
- it is in the **same email thread** (`conversation_id`);
- it has the **same subject** (without Re:/Fw:) and the **same customer email** within 60 days;
- it has the **same long reference number** (bid / RFx number) from the same customer domain.

| Action | When |
|---|---|
| `create` | New enquiry, service enquiry, tender, slot request or follow-up with no existing enquiry. Also a confidential mail from a customer whose subject looks like an enquiry. |
| `followup` | The customer wrote again on a known enquiry. Empty fields, EUT sizes and new tests are added; nothing staff entered is overwritten. The owner (or the stage's team) is notified: "the customer wrote again". |
| `duplicate` | A staff forward of an enquiry that already exists. |
| `linked` | Other mail in the same thread (staff replies, PO and so on), kept as history. |
| `ignored` | Not an enquiry (newsletter, invoice, vendor offer), or a staff mail with no enquiry. |

A new enquiry gets:
- the number **RFQ/DDMMYYYY/NN** (`enquiry/rfqNumber.js`);
- the customer link, if the email domain matches `customers_details`;
- the teams: TS1, TS2, both, or `SERVICES` for a service-only enquiry.

It is also put on the **read queue** (`enquiry/readQueue.js`): in the background, the AI matches each test to a test type and reads its values, ready for the tester.

### 3.6 Step 5: enquiry stages

All stage changes go through `applyAction()` in `enquiry/workflow.js`. It checks permission, updates the enquiry, writes an `rfq_events` row and sends the notification (`enquiry/notify.js`: `notifications_table` plus socket.io).

| Stage | Team | Main actions (buttons) | Next stage |
|---|---|---|---|
| New | TS1 / TS2 Testing (Admin + Sales for service-only) | Assign, Need details from customer, Feasibility done | Feasibility / Waiting for customer / Reply / Quote |
| Feasibility check | Testing | Feasibility done: Feasible / Partly feasible / Not feasible, per test with a reason | Reply, or **Quote** directly when the customer already asked for a quote |
| Waiting for customer | Accounts / Marketing | Customer sent the details | Feasibility |
| Reply to customer | Accounts / Marketing | Staff write the confirmation or regret email in Outlook themselves (Lab Bee does **not** draft this text yet), then click **Reply sent** | Waiting for quote request / Quote / Not feasible |
| Waiting for quote request | Accounts / Marketing | Customer asked for a quote | Quote |
| Quote | Accounts / Marketing | Open in Quotation page (pre-filled), then **Quote sent** | Follow-up |
| Follow-up | The person who sent the quote | Log follow-up (method, note, next date), Won, Lost | Won / Lost |
| Won / Lost / Not feasible / Closed | – | Reopen | – |

On screen these show as **5 steps**: Received → Feasibility & reply → Quote → Follow-up → Order. Clicking a step only views it; only the action buttons move the enquiry.

### 3.7 Feasibility and test hours

- **Rules, not AI** (all in `Backend/FeasibilityAutomation/`):
  - chamber fit (size, weight, ranges) and calibration validity: `enquiry/chamberFit.js`;
  - the plan per test: `enquiry/feasibilityPlan.js`;
  - NABL suggestion: `enquiry/nablCheck.js`;
  - hours: `masterData/durationCalculator.js` (same formulas as `frontend/src/Quote/TestHoursCalculator.jsx`);
  - price: `masterData/priceCalculator.js`.
- **Clearly written values** are read by rules first (`enquiry/writtenValues.js`). The AI fills in only the rest.
- **Not feasible**: tests and requirements marked not possible go to the **Future Scope** register (`rfq_future_scope`).

### 3.8 Quote

- When an enquiry reaches **Quote**, a draft is built in the background (`enquiry/draftQuote.js`, table `rfq_quote_drafts`). Each test becomes a line with its description, hours or quantity, unit, and the rate from Test Pricing. Problems are listed per line.
- **Open in Quotation page** (`/quotation?rfq=<id>`) pre-fills the existing Quotation page. Saving there links the quotation number and value back to the enquiry.
- **New customers**: the AI reads the company details (address, GSTIN, contact) from the emails as a *suggestion* (`enquiry/customerProfile.js`). They are added to `customers_details` only when a person clicks **Save to customer list**.

### 3.9 Follow-up, closing and the dashboard

- Follow-ups are `rfq_events` rows (`followup_note`: method, note, next date). The next date is kept on the enquiry (`next_followup_at`) and shown in the list and on the dashboard. **No reminder notification is sent yet**; a daily reminder job is still to be built.
- Won (PO number, value), Lost (Price / Timeline / Capability / No response / Went to another lab / Other) or Closed.
- **Enquiry Dashboard** (`/rfq_dashboard`, `enquiry/dashboard.js`): count and value per stage, conversion rates, time from email to quote, lost reasons, Excel export.

### 3.10 Where the data lives

| Table | Holds |
|---|---|
| `inbound_emails` | Every mail read: sender, subject, preview, AI decision, classification, extracted JSON, tokens, linked request, action |
| `intake_runs` | Each mailbox run: time, mails seen, counts, errors |
| `feasibility_requests` | The enquiry: RFQ number, customer, stage, owner, teams, flags, confidential handling, quote link, outcome |
| `feasibility_request_tests`, EUT table | Test lines and EUTs per enquiry |
| `rfq_events` | Audit trail: who did what, from and to stage, notes, follow-ups |
| `rfq_attachments` / files on disk | Stored mail attachments |
| `rfq_quote_drafts` | Draft quote lines |
| `rfq_future_scope` | Tests we could not do |
| Master data | `ts1_chamber_spec`, test types, `test_duration_rules`, `ts1_test_pricing`, NABL scope |

### 3.11 Settings in use

**On the Enquiry Automation page** (Administration; stored in `enquiry_automation_settings`). Until the page is saved, the old `.env` variable in brackets is the default:
- mailbox reading on or off (`EMAIL_INTAKE_ENABLED`);
- minutes between checks (`EMAIL_INTAKE_INTERVAL_MIN`);
- first look-back (`EMAIL_INTAKE_FIRST_LOOKBACK_H`);
- staff domains (`INTERNAL_DOMAINS`);
- extra confidential domains and words (`RESTRICTED_DOMAINS`, `RESTRICTED_KEYWORDS`);
- everything about the thank-you email (section 4.7).

**In `Backend/.env.development` / `.env.production`.** Only the names are listed here. Never commit those files.

| Variable | Purpose |
|---|---|
| `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | The Azure app registration (section 5) |
| `RFQ_MAILBOX` | Mailbox to read (`sales@beanalytic.com`) |
| `MAILBOX_SEND_ALLOWED` | `true` on the **live server only**: this server may send the thank-you emails |
| `AI_PROVIDER` (`local`), `LOCAL_LLM_URL` | Which AI reads the mail, and where the local model is |
| `INTAKE_SEND_UNSCANNABLE` | Send attachments the code can't read to the AI anyway (default no) |
| `RFQ_FILES_DIR` | Where mail attachments and brochures are stored |
| `EMAIL_ID`, `EMAIL_PASSWORD` | Gmail SMTP, used only by the older customer portal and the password-reset OTP, not by the enquiry flow |

### 3.12 What is live and what is not (2026-12-30)

- **Live server:** runs `c2aee17` (deployed 2026-12-30) with the thank-you email, the Enquiry Automation page, Leads & Follow-ups and Enquiries in the menu.
- **The local AI is connected to live** through the SSH tunnel of the RTX 5090 PC (`LOCAL_LLM_LAPTOP_GUIDE.md`, "Live: daily use and changes"). When that PC is off, mails wait and are read later.
- **Email reading is on** on live and off on dev. The thank-you is on "Ask before sending"; only live has `MAILBOX_SEND_ALLOWED=true` in use.
- **Hidden in the menu:** Enquiry Dashboard and Marketing Content (`HIDDEN_MENU_ITEMS` in `frontend/src/Pages/menuCatalog.jsx`).
- The app's mail access is limited to sales@ since 2026-12-24 (section 5).

---

## 4. Thank-you email to every new enquiry (built 2026-12-22)

Decided with the user on 2026-12-22. **Built, not yet switched on**: it starts in mode Off.

### 4.1 What it does

When someone writes a **new enquiry** to `sales@beanalytic.com`, Lab Bee answers it with a short thank-you:

- **To**: the sender, as a **reply in their own email thread** ("RE: <their subject>", their mail quoted below), from `sales@beanalytic.com`. A copy is in the **Sent Items** of sales@.
- **Text**: fixed, written and edited by Administration on the **Enquiry Automation** page. The AI never writes it. It confirms receipt and says the team will come back. It says nothing on feasibility, price or dates.
- **New customers** also get the **brochures** and an extra paragraph introducing the company.
- **When**: at once. That means within one mailbox check (5 minutes by default; the interval can be set lower on the page).
- **Recorded**: in the **Thank-you list** on the settings page and on the enquiry's **Timeline** ("Thank-you email sent …" or "No thank-you email: <reason>").

Default text (edit it on the page):

> Dear {name},
>
> Thank you for contacting BE Analytic Solutions. We have received your enquiry "{subject}", and our team is reviewing your requirement. We will get back to you shortly.
>
> {brochure}
>
> Regards,
> Sales Team
> BE Analytic Solutions

`{brochure}`, for new customers only:

> To introduce ourselves, please find our company brochure attached. BE Analytic Solutions is an NABL-accredited laboratory in Bangalore offering environmental and mechanical testing, EMI/EMC testing, reliability engineering, software and training services.

Placeholders:
- `{name}`: the sender's display name ("Sharma, Rahul" becomes "Rahul Sharma"); "Sir/Madam" when there is none. Keep the word `name` itself in the braces: any other word in braces, such as `{Anil}`, is refused when saving, as every customer would see it as written.
- `{subject}`: their subject without Re:/Fw:.
- `{brochure}`: the paragraph above for new customers. It is removed for everyone else.

### 4.2 Which mails get one

Every mail that **created a new enquiry** is looked at **once**. It gets a thank-you only if all of these are true. Otherwise it is listed as "Not sent" with the reason.

| # | Check | Reason shown when it fails |
|---|---|---|
| 1 | The sender is not from a restricted domain (HAL, BEL, DRDO …, and the extra domains on the page) | restricted customer: staff handle it |
| 2 | Not staff mail | staff mail / sent by staff / forwarded by staff |
| 3 | The AI classified it as `new_enquiry` or `service_enquiry`. Not follow-ups, slot requests, POs, tender portals or `not_rfq`. **Confidential mails** are not read by the AI, so only their subject is checked: not a reply ("RE:"), slot, PO, work order, tender or bid | not a new enquiry (…) |
| 4 | The sender address is not no-reply, mailer-daemon, notifications and the like | automatic sender address |
| 5 | The test list is empty, or the sender is on it | not in the test address list |
| 6 | The mail is younger than the age limit (default 24 hours), so a backlog after the AI PC was off gets no late thank-you | older than 24 hours |
| 7 | Not automatic mail (headers `Auto-Submitted`, `Precedence: bulk/list`, `List-Id`, `List-Unsubscribe`, `X-Auto-Response-Suppress`). This also prevents loops with out-of-office replies | automatic reply / mailing-list … |
| 8 | sales@ is in **To** (not only Cc or Bcc) | sales@ was not in To |
| 9 | This sender got no thank-you in the last 24 hours | already got a thank-you in the last 24 hours |
| 10 | Nobody from the lab has replied in the thread yet. This is checked again just before sending | a staff member already replied |
| 11 | At most N sent per day (default 100). A safety stop: extra ones wait in the list | (stays Waiting) |

A customer forwarding their own mail to sales@ ("Fw:") **does** get one; only staff forwards are skipped.

Mails received before the thank-you was switched on never get one.

### 4.3 Who is a new customer (brochures)

A sender is a **new customer** when we have had **no contact** with them in the last **24 months** (a setting). The company **domain** is compared (`@acme.com`); for Gmail, Yahoo and other free mail the **exact address** is compared. Contact means any of these:
- an earlier email from them in `inbound_emails` (other than this enquiry);
- another enquiry in `feasibility_requests`;
- a quotation in `bea_quotations_table`;
- a thank-you with brochures already sent;
- a mail from sales@ to them in **Sent Items**, which also covers the years before Lab Bee.

So a company that wrote years ago and comes back gets the brochures again. A new contact person from a company we deal with now does not.

### 4.4 The three modes

Set on the Enquiry Automation page.

| Mode | What happens |
|---|---|
| **Off** (default) | Nothing. |
| **Ask before sending** | Lab Bee prepares each thank-you and lists it as **Waiting** in the Thank-you list. A person clicks **Send** or **Don't send**. Use it for the first 2 weeks: note every Waiting one that should not get a thank-you, and every real enquiry that is missing. When both are near zero, switch to Send automatically. |
| **Send automatically** | Sent straight away. Anything still Waiting (from the Ask mode) or Failed (up to 3 tries) is also sent, if it is younger than the age limit. |

### 4.5 Safety

- **Only one server sends.** `MAILBOX_SEND_ALLOWED=true` in `.env.production` on the **live server only**. Dev and live read the same mailbox with separate databases, so only one may reply. Without it, a server prepares and sends no thank-you; only "Send a test" works there.
- **Fixed text only.** No AI, and no customer data except their name and subject.
- The thank-you carries `Auto-Submitted: auto-replied` (RFC 3834), so other auto-responders don't answer it. When a person clicks Send, this header is left out.
- **Test list.** While it holds addresses, nobody else gets a thank-you. Use it with staff Gmail addresses to test on the live server.
- **Emergency stop:** set the mode to Off on the page. It takes effect within a minute, with no restart.

### 4.6 How it is sent (Microsoft Graph)

All calls go to `https://graph.microsoft.com/v1.0/users/sales@beanalytic.com/…` with the existing app token.

| Step | Call | Permission |
|---|---|---|
| Read the mail's recipients, headers and text | `GET /messages/{id}` | Mail.Read |
| Has anyone replied in the thread? | `GET /messages?$filter=conversationId eq '…'` | Mail.Read |
| Have we written to this domain before? | `GET /mailFolders/sentitems/messages?$search="acme.com"` | Mail.Read |
| Send the reply, with brochures, in the thread | `POST /messages/{id}/reply` with the whole mail as MIME (built with nodemailer's MailComposer) | **Mail.Send** |
| "Send a test" | `POST /sendMail` (MIME) | **Mail.Send** |

**Mail.ReadWrite is not needed**, because no drafts are created in Outlook. The "Ask before sending" mode keeps the waiting thank-yous in Lab Bee instead.

**Size limit:** Graph accepts at most 4 MB per request, and MIME attachments are encoded twice. So **all active brochures together must stay under 2 MB**; the page refuses more. For a larger brochure, compress the PDF or put a link to the website in the text.

### 4.7 The Enquiry Automation page

The page is at `/enquiry_automation`, menu key `enquiry_automation`, in the Administration group. Only Administration can open it, and every API route checks this too. It replaces the mailbox settings in `.env` (section 3.11).

- **Thank-you email** tab:
  - the mode;
  - the text and the new-customer paragraph, with a live preview of both versions;
  - brochures: upload, switch on or off, delete, with a size bar;
  - limits: months for "new customer", per day, maximum age, and the test addresses;
  - **Send a test**: sends the saved text with the brochures from sales@ to the logged-in user and the addresses in the test list (at most 10, one mail each).
- **Thank-you list** tab: Waiting / Sent / Not sent / Failed, with the reason, a link to the enquiry, and **Send** and **Don't send** buttons.
- **Email reading** tab:
  - reading on or off, the minutes between checks, and the first check's look-back;
  - staff domains;
  - extra confidential domains and words (added to the built-in list);
  - whether the lab's own AI reads confidential emails automatically (off by default).

  The scheduler checks these every minute, so a change applies without a restart.

### 4.8 Data (tables created at backend start)

| Table | Holds |
|---|---|
| `enquiry_automation_settings` | One row per saved setting (key, JSON value, who, when). An unsaved setting uses its default (from the old `.env` variable). |
| `auto_reply_files` | Brochures: name, stored file under `rfq-files/auto-reply/` (or `RFQ_FILES_DIR/auto-reply/`), size, on/off, order. |
| `auto_replies` | One row per new-enquiry mail looked at (`inbound_email_id` unique): to, status (`waiting`, `sent`, `skipped`, `failed`), reason, with or without brochures (and why), mode, tries, error, who sent it, when. |

### 4.9 Code

| File | What |
|---|---|
| `Backend/FeasibilityAutomation/automation/settings.js` | Settings: defaults, checks, save, cache; the three tables; `MAILBOX_SEND_ALLOWED` |
| `Backend/FeasibilityAutomation/automation/EnquiryAutomationAPI.js` | The page's API, Administration only |
| `Backend/FeasibilityAutomation/autoReply/thankYou.js` | Checks 4.2, new customer 4.3, the text, sending, the list actions |
| `Backend/FeasibilityAutomation/mailSource/graphAdapter.js` | `getReplyInfo`, `threadMessages`, `searchSentItems`, `replyWithMime`, `sendMime` |
| `Backend/FeasibilityAutomation/intake/intakeScheduler.js` | Checks the settings every minute, runs the intake at the set interval, then `runThankYou()` |
| `intake/emailIntakeAgent.js`, `intake/confidentialityPolicy.js`, `IntakeAPI.js` | Staff domains, extra confidential domains and words, and the intake status now come from the settings |
| `Backend/FeasibilityAutomation/scripts/thankYouDryRun.js` | `node FeasibilityAutomation/scripts/thankYouDryRun.js --days 60`: which recent enquiries would get a thank-you (and brochures) and why. Sends and writes nothing |
| `Backend/FeasibilityAutomation/scripts/testGraphMail.js` | No longer stops when the token has no Mail.* role (Exchange RBAC, section 5) |
| `frontend/src/test_feasibility_automation/EnquiryAutomation.jsx` | The page |
| `accessControl.js`, `menuCatalog.jsx`, `App.js`, `index.js` | Menu item, route, API registration |
| `RfqRequestDetails.jsx` | Timeline label "Thank-you email" |

**Dry run on the dev data, 2026-12-22** (last 60 days, 79 mails that created an enquiry):
- 6 would get a thank-you, 4 of them with brochures.
- 40 were skipped as confidential.
- 16 were skipped because staff had already replied. That is expected when looking back; at the time they arrived, most of these would have got one.
- 15 were not new enquiries (follow-ups, slot requests, tender portals).
- 2 had sales@ only in Cc.

**Again on 2026-12-24, with confidential enquiries included** (80 mails): 8 would get one (4 with brochures); 22 staff had already replied; 17 confidential mails were replies or slot requests by their subject; 13 were from restricted domains; 13 not new enquiries; 4 only in Cc; 3 forwarded by staff.

### 4.10 Decisions (2026-12-22)

| # | Question | Decision |
|---|---|---|
| 1 | Who gets it | Every new enquiry; brochures and the extra paragraph only for new customers |
| 2 | Brochures | Chosen by Administration on the page; all together under 2 MB, or a website link |
| 3 | Pilot | "Ask before sending" for about 2 weeks, then "Send automatically" |
| 4 | Delay | None: sent at the next mailbox check |
| 5 | Confidential and defence | Thank-you yes, except mail **from** a restricted domain (decided 2026-12-24). No AI reads the mail |
| 6 | sales@ only in Cc | No thank-you |
| 7 | A company that wrote long ago | Thank-you yes; brochures again after 24 months without contact |
| 8 | Who changes text and mode | Administration only |
| 9 | Daily limit | 100, editable |
| 10 | Settings | On the Enquiry Automation page, not in `.env`. Only secrets, `RFQ_MAILBOX`, the AI address and `MAILBOX_SEND_ALLOWED` stay in `.env` |

### 4.11 Rollout

**State on 2026-12-30:** steps 1 to 4 done, the three live test mails worked. Step 5, the pilot, is next: until about 2027-01-13.

1. **On dev:** open Enquiry Automation, write the text, upload the brochures, and click **Send a test**. Check the mail in Outlook and on a phone.
2. **Section 5**, so the app reaches only sales@: done 2026-12-24; reading and **Send a test** both work.
3. **Deploy** to live with the local-AI tunnel (`LOCAL_LLM_LAPTOP_GUIDE.md` Part 4 for the RTX 5090 PC, Part 3 for the laptop). Add `MAILBOX_SEND_ALLOWED=true` to the live `.env.production`, then restart.
4. **Live test** (`LOCAL_LLM_LAPTOP_GUIDE.md` step 24, after the full test on dev in step 21): put two staff Gmail addresses in the test list, mode **Ask before sending**. Send enquiries from them, then check the Thank-you list and the reply in Gmail.
5. **Pilot:** empty the test list and keep **Ask before sending** for about 2 weeks. Staff send or skip each one and note the wrong ones.
6. Switch to **Send automatically**. Look at the Thank-you list after the first week.

---

## 5. Azure / Microsoft 365 configuration (for IT)

> **For:** the Microsoft 365 administrator of beanalytic.com.
> **Goal:** let the existing Lab Bee app registration **read and send from** the `sales@beanalytic.com` mailbox **only**, and from no other mailbox in the company.
> **Time:** about 30 minutes of work, plus up to 2 hours for Microsoft to apply the changes.
> **Status:** set up on 2026-12-24. Scope and both roles work (sales@ InScope True, another mailbox False), admin consent for both Mail permissions was revoked in Entra, and reading sales@ works with no Mail permission in the token, and **Send a test** arrived. There was no old Application Access Policy, so E3 was not needed. The two unused Mail rows in API permissions are removed too. **Left:** note the client secret's expiry date.

### 5.0 What exists today, and what changes

| | Before (2026-12-22) | After this setup (2026-12-24) |
|---|---|---|
| App registration | Exists (Lab Bee reads sales@) | Same app. No new app and no new secret |
| Permissions | `Mail.Read` and `Mail.Send` (Application), granted in **Microsoft Entra** with admin consent | `Mail.Read` and `Mail.Send` granted in **Exchange Online**, limited to sales@. Nothing in Entra |
| Which mailboxes the app can reach | **Every mailbox in the company**: it can read any mailbox and send as anyone | **Only sales@** |

Mail.ReadWrite is **not** needed; Lab Bee creates no drafts.

**Why the method changes.** Microsoft's current way to limit an app to one mailbox is **RBAC for Applications in Exchange Online**. It replaces the older *Application Access Policies*. The permission is given in Exchange together with a mailbox scope, and the grant in Entra must then be **removed**: Entra and Exchange grants add together, so an Entra grant would still open every mailbox.

### 5.1 Before you start

You need:
- Global Administrator rights, or both of these:
  - **Exchange Administrator** (Entra role);
  - membership of the **Organization Management** role group in Exchange.
- A Windows PC with PowerShell 5.1 or 7.
- About 2 hours in which a short break in the mail reading does not matter. Lab Bee catches up afterwards; no mail is lost.

Write down these three values as you go. They are not secret:

| Value | Where to find it |
|---|---|
| **Tenant ID** | Entra admin centre → Overview → *Tenant ID* |
| **Application (client) ID** (call it `APP_ID`) | Entra admin centre → **App registrations** → the Lab Bee app → Overview |
| **Service principal Object ID** (call it `SP_OBJECT_ID`) | Entra admin centre → **Enterprise applications** → the same app → Overview → *Object ID*. **Do not** use the Object ID from the App registrations page; it is a different ID. |

### 5.2 Part A: check the app registration

1. Open **https://entra.microsoft.com** and sign in as administrator.
2. Go to **Identity → Applications → App registrations → All applications**. Open the app Lab Bee uses. Its Application (client) ID matches `MS_CLIENT_ID` on the Lab Bee server; the Lab Bee admin can confirm it.
3. Open **API permissions** and note what is listed. Today this should be **Microsoft Graph → Mail.Read** and **Mail.Send**, both **Application**, **Granted for BE Analytic**.
4. Open **Certificates & secrets** and note the **expiry date** of the client secret. Add a calendar reminder one month before it. When it expires, Lab Bee stops reading mail (error `invalid_client`). To renew: **New client secret**, then give the **Value** (not the Secret ID) to the Lab Bee admin for `MS_CLIENT_SECRET`.

No changes are made in Part A.

### 5.3 Part B: connect to Exchange Online PowerShell

Open PowerShell **as administrator** and run:

```powershell
Install-Module ExchangeOnlineManagement -Scope CurrentUser   # once per PC
Import-Module ExchangeOnlineManagement
Connect-ExchangeOnline -UserPrincipalName <your-admin-account>@beanalytic.com
```

Check whether an older Application Access Policy exists for this app:

```powershell
Get-ApplicationAccessPolicy | Format-List AppID, ScopeName, AccessRight, Description
```

If the app's `APP_ID` is listed, note it; you remove it in Part E.

### 5.4 Part C: limit the app to sales@ (RBAC for Applications)

**C1. Create a scope that contains only the sales mailbox**

```powershell
New-ManagementScope -Name "Lab Bee - sales mailbox" `
  -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'sales@beanalytic.com'"
```

**C2. Register the app in Exchange**

`New-ServicePrincipal` creates a pointer to the Entra app; it does not create a new app.

```powershell
New-ServicePrincipal -AppId <APP_ID> -ObjectId <SP_OBJECT_ID> -DisplayName "Lab Bee"
```

If it says the service principal already exists, check it with `Get-ServicePrincipal | Format-Table DisplayName, AppId, ObjectId` and continue.

### 5.5 Part D: give the permissions, scoped to sales@

```powershell
New-ManagementRoleAssignment -Name "Lab Bee - sales Mail.Read" `
  -App <APP_ID> -Role "Application Mail.Read" `
  -CustomResourceScope "Lab Bee - sales mailbox"

New-ManagementRoleAssignment -Name "Lab Bee - sales Mail.Send" `
  -App <APP_ID> -Role "Application Mail.Send" `
  -CustomResourceScope "Lab Bee - sales mailbox"
```

### 5.6 Part E: test, then remove the company-wide Entra permissions

**E1. Test the scope.** This test reads the Exchange setting directly, so it works at once, without waiting.

```powershell
# Must show InScope = True for both roles
Test-ServicePrincipalAuthorization -Identity <APP_ID> -Resource sales@beanalytic.com | Format-Table

# Must show InScope = False (use any other real mailbox)
Test-ServicePrincipalAuthorization -Identity <APP_ID> -Resource <another-user>@beanalytic.com | Format-Table
```

**E2. Remove the Entra grants**, so the app can no longer reach other mailboxes:
1. Entra admin centre → **App registrations** → the Lab Bee app → **API permissions**.
2. On the **Mail.Read** row click **…** → **Revoke admin consent** → Yes. Then **…** → **Remove permission** → Yes.
3. Do the same on the **Mail.Send** row.
4. Check: **Enterprise applications** → the Lab Bee app → **Security → Permissions** → *Admin consent* tab. **No Mail permission should be listed.**

Do **not** add any Mail permission in Entra again. They are given in Exchange only (Part D).

**E3. Remove the old Application Access Policy**, only if Part B found one for this app:

```powershell
Get-ApplicationAccessPolicy | Where-Object AppID -eq "<APP_ID>" | Remove-ApplicationAccessPolicy
```

**E4. Wait 30 minutes to 2 hours.** Microsoft caches app permissions for that long. Then the Lab Bee admin runs (from `Backend/`, on the dev PC or the server):

```bash
node FeasibilityAutomation/scripts/testGraphMail.js --days 1
```

It must list recent sales@ mails. It now says "No Mail.* permission in the token… expected"; that is correct with Exchange RBAC. Then on the Enquiry Automation page, **Send a test** must still arrive. If either shows `ErrorAccessDenied`, see 5.9.

### 5.7 Part F: send the details to the Lab Bee admin

Nothing new goes in the `.env` files unless a new secret was created. Send this confirmation (no secrets in the email):
- The date of Parts D and E.
- The output of both `Test-ServicePrincipalAuthorization` commands.
- Confirmation that both Entra grants were removed (E2).
- The client secret's expiry date (Part A, step 4).

### 5.8 How to undo or stop sending quickly

| Need | Action |
|---|---|
| Stop all thank-you mails now | Lab Bee admin: Enquiry Automation → mode **Off** (applies within a minute), or remove `MAILBOX_SEND_ALLOWED` from the live `.env.production` and run `pm2 restart labbee` |
| Take sending rights away from the app | `Remove-ManagementRoleAssignment "Lab Bee - sales Mail.Send"` |
| Stop the app completely | Entra → Enterprise applications → Lab Bee app → Properties → *Enabled for users to sign in?* = **No**, or delete the client secret |
| Go back to the old setup | Remove both role assignments, add Mail.Read (and Mail.Send) again in Entra API permissions and **Grant admin consent** |

### 5.9 Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `ErrorAccessDenied` after E2 | The cache has not refreshed yet, or a Part D assignment is missing | Wait up to 2 h, then run `Test-ServicePrincipalAuthorization`. Check `Get-ManagementRoleAssignment -App <APP_ID>` |
| Lab Bee can still read or send for **other** mailboxes | A Mail permission is still consented in Entra | Repeat E2 and check the Admin consent tab |
| `403` when sending | Mail.Send (Part D) is missing | Do Part D |
| "The email is too large for Microsoft Graph" | Brochures together over the limit | Switch one off, compress the PDF, or use a link |
| `invalid_client` | The client secret has expired, or the Secret ID was used instead of the Value | Create a new secret and give its **Value** |
| `New-ServicePrincipal` fails: wrong ObjectId | The ID from App registrations was used | Use the Object ID from **Enterprise applications** |
| `MailboxNotEnabledForRESTAPI` | sales@ is not an Exchange Online mailbox | Check the mailbox in the Exchange admin centre |
| Thank-you mails go to spam at the customer | Heavy attachments, or SPF / DKIM / DMARC not set for beanalytic.com | Use brochure links, and check that DKIM is on in Microsoft Defender → Email authentication |

Sending through Graph uses Exchange Online itself, so **no SMTP server, app password or DNS change is needed**. If DKIM and DMARC are already right for normal Outlook mail from sales@, they are right for these too.

---

## 6. Later steps

In order. Each step is tested by the user before the next starts.

| # | Step | State |
|---|---|---|
| 1 | **Thank-you email** (section 4) | On live since 2026-12-30, pilot with "Ask before sending" (4.11) |
| 2 | **TS1 + TS2 enquiries: feasibility per team** (6.2) | Agreed 2026-12-22, not built |
| 3 | **Reply drafts in Lab Bee** (6.3) | Agreed 2026-12-22, not built |
| 4 | **Enquiries relaunch**: check the pages, un-hide the menu items, close the security items in `RFQ_NEXT_STEPS.md` §4 | Done: in the menu on live since 2026-12-30. Left: the `.env` files are still tracked in git |
| 5 | **Daily follow-up reminders** to the quote owner on `next_followup_at` | Not built |
| 6 | **Classification on the server's CPU** (6.4) | Idea, agreed 2026-12-22 |
| 7 | **Quotation Settings**: SAC/HSN, GST, validity, terms, departments list | Designed in `LOCAL_AI_PROGRESS.md` §6 |
| 8 | **PO detection**: link a `po_or_approval` mail to its quotation and pre-fill the Won step | Not started |
| 9 | **Slot booking from the enquiry** | `SLOT_TENTATIVE_AND_EUT_LINK_PLAN.md` |

### 6.1 Confidential enquiries and the thank-you (decided 2026-12-24)

Confidential enquiries get the thank-you too, except mail **from** the restricted domains. The thank-you uses only the sender's name and subject, and no AI reads the mail. Built; see 4.2.

### 6.2 TS1 + TS2 enquiries

Today "Feasibility done" is one button for the whole enquiry. With both teams, the first team to click moves the enquiry on before the other has looked. Planned:
- each team marks feasibility for **its own** tests;
- the enquiry moves to Reply / Quote when **both** are done;
- one combined reply to the customer;
- the quote as **two quotations** (Environmental and EMI & EMC templates), both linked to the enquiry.

### 6.3 Reply drafts in Lab Bee

On the enquiry, a **Draft reply** box with **Copy**, for:
- "need details" (the missing information);
- feasibility confirmation, and the partly feasible version;
- regret (what we can't do and why);
- the quote cover email.

How the text is made:
- The rules decide the facts. The local AI only writes them as a polite email, and is told never to add prices, dates or promises.
- If the AI is off, a plain template is used.
- Confidential enquiries use the template unless a person clicks **Draft with AI**.
- Staff still send from Outlook.

### 6.4 A small model on the server's CPU

Qwen3-1.7B already runs on the Lab Bee server (`LOCAL_LLM_SERVER_GUIDE.md`; about 3–4 minutes per email). Plan:
- **On the server:** the quick classification only (is it a new enquiry?), so the thank-you does not depend on the GPU PC being on.
- **On the GPU PC:** the detailed reading of tests, sizes and conditions, as now.

---

## 7. Not covered here

- **Test report automation** (the old Part B: report numbers, EMI report generator, AI-drafted report text) is a separate topic. Since this plan was first written, the TS1 report workflow has been built (`ts1/TS1ReportWorkflowAPI.js`: prepared → in_review → reviewed → draft_sent → accepted → final_issued, QR link, amendments). The old text is in git history: `git show 6869aee:AUTOMATION_PLAN.md`.
- **The customer portal** (`FeasibilityRequestForm.jsx`, token links, Gmail SMTP): still exists and feeds the same enquiry flow (`workflow.onCreated(…, { by: "portal" })`), but no work is planned on it.

---

## 8. Checks before going live

**Mail reading:**
- [x] After section 5: `testGraphMail.js --days 1` lists recent sales@ mails.
- [x] `Test-ServicePrincipalAuthorization` shows InScope = False for another mailbox.
- [ ] Enquiry Automation → Email reading shows a recent "Last check".

**Thank-you email:**
- [ ] `thankYouDryRun.js --days 60` on live: every "REPLY" is a genuine new enquiry, and the brochure choice is right.
- [ ] **Send a test**: text, signature and brochures look right in Outlook and on a phone, and the mail is not in spam.
- [ ] With the test list set: an enquiry from a new Gmail address appears as Waiting; **Send** puts the reply in the same thread in Gmail, with brochures and the right name.
- [ ] A second enquiry from the same address within 24 hours gets none.
- [ ] A staff reply before Send cancels it ("a staff member already replied").
- [ ] An out-of-office or newsletter mail gets none.
- [ ] Dev (without `MAILBOX_SEND_ALLOWED`) prepares nothing.
- [ ] The enquiry Timeline shows the thank-you, or the reason there is none.
- [ ] After switching to Send automatically: the first 10 in Sent Items are checked.
