// Turns stored inbound_emails into feasibility requests.
//
// For every email not yet handled (request_action IS NULL) it decides:
//  create    - new request (new enquiry / tender / follow-up of an unknown request /
//              confidential mail from a customer)
//  duplicate - same enquiry already has a request (e.g. sales forwarding it to itself);
//              only empty header fields of that request are filled
//  followup  - customer adds details; empty fields, EUT sizes and new tests are added.
//              The AI compares the reply with the tests listed (replyReader.js)
//  linked    - other mail in the same conversation (staff replies, PO, ...); kept as history
//  ignored   - nothing to do (not an RFQ, staff mail without a request, ...)
//
// An email belongs to an existing request when it is in the same email thread,
// or has the same subject (without Re:/Fw:) and the same customer email within
// MATCH_WINDOW_DAYS.

const crypto = require("crypto");
const { isInternal, isForward, isReply, FREE_MAIL_DOMAINS } = require("./emailIntakeAgent");
const { db } = require("../../db");
const workflow = require("../enquiry/workflow");
const { assignWith } = require("../enquiry/rfqNumber");
const { notify } = require("../enquiry/notify");
const { aiMayReadRequest } = require("./confidentialityPolicy");
const { isOffline } = require("./localAi");
const { compareReply, compareByName } = require("./replyReader");

const MATCH_WINDOW_DAYS = 60;
const GENERIC_SUBJECT_LENGTH = 12; // "rfq", "quotation", "enquiry" etc. need a customer match

const EXTRA_TEST = "reply: one more"; // source of a test asked for again (testLines.js: not a repeat)

const trunc = (v, n) => (v === null || v === undefined ? null : String(v).slice(0, n));

const normalizeSubject = (s) =>
  (s || "")
    .replace(/^\s*((re|fw|fwd|aw|wg)\s*:\s*|\[ext(ernal)?\]\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const normalizeName = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

//Customer email used for matching: the extracted customer, or the external sender.
const contactOf = (row) => {
  const c = row.extracted?.customer?.contact_email;
  if (c && !isInternal(c)) return c.toLowerCase();
  if (!row.from_address || isInternal(row.from_address)) return null;
  return row.from_address.toLowerCase();
};

//Find the request this email belongs to. `virtual` holds requests that a dry
//run "would have created", so duplicates inside one dry run are found too.
const findExisting = async (q, row, virtual = []) => {
  if (row.conversation_id) {
    const byMail = await q(
      "SELECT request_id FROM inbound_emails WHERE conversation_id = ? AND request_id IS NOT NULL ORDER BY id LIMIT 1",
      [row.conversation_id],
    );
    if (byMail.length) return { id: byMail[0].request_id, by: "same email thread" };
    const byReq = await q("SELECT id FROM feasibility_requests WHERE conversation_id = ? LIMIT 1", [
      row.conversation_id,
    ]);
    if (byReq.length) return { id: byReq[0].id, by: "same email thread" };
    const v = virtual.find((x) => x.conversation_id === row.conversation_id);
    if (v) return { id: v.id, by: "same email thread" };
  }

  const subject = normalizeSubject(row.subject);
  if (!subject) return null;
  const contact = contactOf(row);
  // Subjects of requests and of every email already attached to a request, so a
  // reply can match any mail of the conversation, not only the first one.
  const candidates = await q(
    `SELECT id, email_subject, contact_email FROM feasibility_requests
       WHERE source = 'email' AND created_at >= NOW() - INTERVAL ? DAY
     UNION ALL
     SELECT ie.request_id, ie.subject, fr.contact_email
       FROM inbound_emails ie JOIN feasibility_requests fr ON fr.id = ie.request_id
       WHERE ie.request_action <> 'ignored' AND fr.created_at >= NOW() - INTERVAL ? DAY`,
    [MATCH_WINDOW_DAYS, MATCH_WINDOW_DAYS],
  );
  const all = [...candidates, ...virtual];
  for (const c of all) {
    if (normalizeSubject(c.email_subject) !== subject) continue;
    const sameContact = !!contact && (c.contact_email || "").toLowerCase() === contact;
    const generic = subject.length < GENERIC_SUBJECT_LENGTH;
    if (sameContact) return { id: c.id, by: "same subject and customer" };
    if (!generic && isInternal(row.from_address)) return { id: c.id, by: "same subject (staff mail)" };
  }

  // Same reference number (bid / RFx / opportunity no.) from the same customer domain,
  // e.g. "RFx 7000674212" and "Bid Invitation - 7000674212"
  // Staff replies have no customer address, so for them the number alone decides.
  const refs = referenceNumbers(row.subject);
  const domain = domainOf(contact);
  const staff = isInternal(row.from_address);
  if (refs.length && (domain || staff)) {
    for (const c of all) {
      if (!staff && domainOf(c.contact_email) !== domain) continue;
      const theirs = referenceNumbers(c.email_subject);
      if (refs.some((r) => theirs.includes(r))) {
        return { id: c.id, by: "same reference number and customer" };
      }
    }
  }
  return null;
};

const domainOf = (email) => (email || "").split("@")[1]?.toLowerCase() || null;

//Long numbers in a subject (7+ digits), e.g. bid/RFx/PO/opportunity numbers.
const referenceNumbers = (subject) => (subject || "").match(/\d{7,}/g) || [];

// Confidential mails never reach the AI, so whether they are an enquiry is
// decided from the subject only.
const CONFIDENTIAL_ENQUIRY_SUBJECT =
  /\b(rfq|rfx|rfp|quot(e|ation)s?|enquiry|enquiries|inquiry|bid|tender|feasibility|testing|tests?|requirement)\b/i;
const CONFIDENTIAL_NOTICE_SUBJECT =
  /\b(pending po|po information|purchase order|payment|invoice|statement|newsletter|webinar|seminar|introduction|unsubscribe)\b/i;

const confidentialLooksLikeEnquiry = (subject) =>
  CONFIDENTIAL_ENQUIRY_SUBJECT.test(subject || "") && !CONFIDENTIAL_NOTICE_SUBJECT.test(subject || "");

// A confidential mail that the lab's own AI read without a staff click (setting on the
// Enquiry Automation page): analysed, but with the reasons why it is confidential
const readAsConfidential = (row) => row.decision === "analysed" && (row.decision_reasons || []).length > 0;

//Decide what to do with one inbound email.
const planFor = (row, existing) => {
  const id = existing?.id;
  if (row.decision === "confidential") {
    if (existing) return { action: "linked", requestId: id };
    if (!confidentialLooksLikeEnquiry(row.subject)) {
      return { action: "ignored", why: "confidential, subject does not look like an enquiry" };
    }
    if (!isInternal(row.from_address) || !isReply(row.subject)) {
      return { action: "create", confidential: true };
    }
    return { action: "ignored", why: "confidential staff mail without a request" };
  }
  if (row.decision === "internal") {
    return existing ? { action: "linked", requestId: id } : { action: "ignored", why: "staff mail" };
  }
  // A mail staff wrote themselves makes an enquiry only when it passes on a new request
  const ownWords = isInternal(row.from_address) && !isForward(row.subject);
  if (ownWords && !existing && ["enquiry_followup", "slot_request"].includes(row.classification)) {
    return { action: "ignored", why: "staff mail about an enquiry that was not found" };
  }
  switch (row.classification) {
    case "new_enquiry":
    case "service_enquiry":
    case "tender_notice":
      if (!existing) return { action: "create" };
      // A customer writing again on the same enquiry may add details: merge them.
      // A staff forward of the same enquiry adds nothing new.
      return isInternal(row.from_address)
        ? { action: "duplicate", requestId: id }
        : { action: "followup", requestId: id };
    case "enquiry_followup":
      return existing ? { action: "followup", requestId: id } : { action: "create" };
    // A slot request goes on its enquiry (the dates asked for are added); without
    // one it becomes a new enquiry marked "Slot request" for the testing team.
    case "slot_request":
      return existing ? { action: "followup", requestId: id } : { action: "create" };
    case "po_or_approval":
      return existing
        ? { action: "linked", requestId: id }
        : { action: "ignored", why: "PO without a matching request (handled in the PO step)" };
    default:
      return existing
        ? { action: "linked", requestId: id }
        : { action: "ignored", why: row.classification || "no classification" };
  }
};

const matchCustomer = async (q, email) => {
  const domain = (email || "").split("@")[1]?.toLowerCase();
  if (!domain || FREE_MAIL_DOMAINS.test(email) || isInternal(email)) return null;
  const rows = await q("SELECT id FROM customers_details WHERE LOWER(customer_email) LIKE ? LIMIT 1", [
    `%@${domain}`,
  ]);
  return rows.length ? rows[0].id : null;
};

const eutRowFrom = (requestId, e) => ({
  request_id: requestId,
  eut_name: trunc(e.name, 500),
  model_or_part_no: trunc(e.model_or_part_no, 500),
  quantity: e.eut_quantity ?? null,
  dimensions_as_written: trunc(e.dimensions_as_written, 500),
  length_cm: e.eut_length_cm ?? null,
  width_cm: e.eut_width_cm ?? null,
  height_cm: e.eut_height_cm ?? null,
  weight_kg: e.eut_weight_kg ?? null,
  weight_as_written: trunc(e.weight_as_written, 255),
  notes: e.notes || null,
});

//Which EUT a test is for: the only EUT, or the one named in applies_to.
const pickEut = (test, euts) => {
  if (euts.length === 1) return euts[0];
  const a = normalizeName(test.applies_to);
  if (!a) return null;
  return (
    euts.find((e) => {
      const n = normalizeName(e.eut_name);
      return n && (a.includes(n) || n.includes(a));
    }) || null
  );
};

const insertTests = async (q, requestId, tests, euts) => {
  if (!tests.length) return;
  const values = tests.map((t) => {
    const e = pickEut(t, euts);
    return [
      requestId,
      trunc(t.discipline, 100),
      trunc(t.test_name, 500),
      trunc(t.standard, 500),
      e ? e.eut_name : null,
      e ? e.length_cm : null,
      e ? e.width_cm : null,
      e ? e.height_cm : null,
      e ? e.weight_kg : null,
      e ? e.quantity : null,
      t.conditions || null,
      e ? e.id : null,
      trunc(t.method_or_section, 500),
      trunc(t.procedure_or_category, 500),
      trunc(t.applies_to, 500),
      trunc(t.source, 500),
    ];
  });
  await q(
    `INSERT INTO feasibility_request_tests
       (request_id, test_category, test_name, standard_reference, eut_name,
        eut_length_cm, eut_width_cm, eut_height_cm, eut_weight_kg, eut_quantity,
        special_requirements, eut_id, method_or_section, procedure_or_category, applies_to, source)
     VALUES ?`,
    [values],
  );
};

const insertEuts = async (q, requestId, eutItems) => {
  const euts = [];
  for (const e of eutItems || []) {
    const row = eutRowFrom(requestId, e);
    const res = await q("INSERT INTO feasibility_request_euts SET ?", [row]);
    euts.push({ ...row, id: res.insertId });
  }
  return euts;
};

//Create a request (and its EUTs and tests) from one inbound email.
const createRequest = async (q, row, { confidential = false } = {}) => {
  const x = confidential ? null : row.extracted;
  const autoRead = readAsConfidential(row);
  const external = row.from_address && !isInternal(row.from_address);
  // Passed on by staff: their own address is never the customer's
  const written = isInternal(x?.customer?.contact_email) ? null : x?.customer?.contact_email;
  const contactEmail = written || (external ? row.from_address : null);
  const reasons = (row.decision_reasons || []).join("; ");
  // Reliability / software / training items, and whether the enquiry is only for them
  // (then it has no test lines and goes to Admin and sales: departments 'SERVICES')
  const services = (x?.services || []).filter((v) => v?.service_type).map((v) => ({
    service_type: v.service_type,
    request: trunc(v.request, 500),
    source: trunc(v.source, 255),
  }));
  const serviceOnly = row.classification === "service_enquiry" && !(x?.tests || []).length;

  const request = {
    request_token: crypto.randomBytes(32).toString("hex"),
    customer_id: await matchCustomer(q, contactEmail),
    company_name: trunc(x?.customer?.company_name, 500),
    contact_person: trunc(x?.customer?.contact_person || (external ? row.from_name : null), 500),
    contact_email: trunc(contactEmail, 500),
    contact_phone: trunc(x?.customer?.contact_phone, 50),
    status: confidential || x?.non_testing_service ? "needs_review" : "pending",
    quote_requested: x?.asks_for_quote ? 1 : 0,
    ai_result: x ? JSON.stringify(x) : null,
    technical_notes: confidential
      ? `Confidential email - not sent to AI (${reasons}). Please enter the test details manually.`
      : x?.summary || null,
    source: "email",
    source_email_id: row.id,
    conversation_id: row.conversation_id,
    email_subject: trunc(row.subject, 1000),
    customer_reference: trunc(x?.customer_reference, 255),
    quote_deadline: trunc(x?.deadline, 255),
    requested_test_window: trunc(x?.requested_test_window, 255),
    missing_fields: x ? JSON.stringify(x.missing_fields || []) : null,
    request_flags: JSON.stringify(
      confidential
        ? { confidential_reasons: row.decision_reasons || [] }
        : {
            free_mail_sender: !!x?.free_mail_sender,
            non_testing_service: !!x?.non_testing_service,
            urgent: !!x?.urgent,
            ...(row.classification === "slot_request" && { slot_request: true }),
            ...(serviceOnly && { service_enquiry: true }),
            ...(services.length && { services }),
            ...(autoRead && { confidential_reasons: row.decision_reasons }),
          },
    ),
    is_confidential: confidential || autoRead ? 1 : 0,
    confidential_handling: confidential ? "pending" : autoRead ? "ai" : null,
    ...(autoRead && { confidential_handled_at: new Date() }),
    ...(serviceOnly && { departments: workflow.SERVICES_TEAM }),
  };

  const res = await q("INSERT INTO feasibility_requests SET ?", [request]);
  const requestId = res.insertId;
  await assignWith(q, requestId, row.received_at);
  if (x) {
    const euts = await insertEuts(q, requestId, x.eut_items);
    await insertTests(q, requestId, x.tests || [], euts);
  }
  return requestId;
};

const parseJson = (v, empty) => {
  try {
    return (typeof v === "string" ? JSON.parse(v) : v) || empty;
  } catch {
    return empty;
  }
};

//What a customer's reply changes, asked from the AI before anything is saved.
//Null: nothing to compare with, or the AI may not read this enquiry.
const readReply = async (q, requestId, row) => {
  if (row.decision !== "analysed" || !row.extracted) return null;
  const [req] = await q("SELECT * FROM feasibility_requests WHERE id = ?", [requestId]);
  if (!req || (!aiMayReadRequest(req) && !readAsConfidential(row))) return null;
  const listed = await q("SELECT * FROM feasibility_request_tests WHERE request_id = ? ORDER BY id", [requestId]);
  if (!listed.length) return null;
  return compareReply({
    body: row.body_preview,
    subject: row.subject,
    listed,
    found: row.extracted.tests || [],
    missing: parseJson(req.missing_fields, []),
  });
};

// Until the feasibility check is done, details from the customer go into the test line
const DETAILS_STAGES = ["new", "feasibility", "waiting_customer"];

//Put the changes of a reply on the enquiry. Values a person checked and values already
//there are never overwritten: those changes are only written down for staff.
//Returns { changes, notes } - notes are the lines for the enquiry's summary.
const applyReply = async (q, req, reply, euts) => {
  const changes = [];
  const notes = [];
  const added = [];
  const check = (c, what) => {
    notes.push(`- CHECK: ${what}${c.words ? ` ("${trunc(c.words.trim(), 200)}")` : ""}`);
    changes.push("to check");
  };
  for (const c of reply.changes) {
    if (c.action === "add_test") {
      // markRepeats (testLines.js) must not call it a repeat: the customer asked for another one
      added.push(c.again ? { ...c.given, source: EXTRA_TEST } : c.given);
      notes.push(`- Added: ${c.given.test_name}${c.again ? " (one more, the same test was already listed)" : ""}`);
    } else if (c.action === "add_details") {
      const [now] = await q("SELECT * FROM feasibility_request_tests WHERE id = ?", [c.test.id]);
      if (!now) continue;
      const given = { special_requirements: c.given.conditions, standard_reference: trunc(c.given.standard, 500) };
      const news = Object.entries(given).filter(([col, v]) => v && !normalizeName(now[col]).includes(normalizeName(v)));
      if (!news.length) continue;
      const fill = Object.fromEntries(news.filter(([col]) => !now[col]));
      const open = DETAILS_STAGES.includes(req.stage) && now.values_source !== "person";
      if (open && Object.keys(fill).length) {
        // Read again by the AI with the new text
        await q("UPDATE feasibility_request_tests SET ? WHERE id = ?", [{ ...fill, values_source: null }, now.id]);
        notes.push(`- ${now.test_name}: ${Object.values(fill).join("; ")}`);
        changes.push("test details");
      }
      const left = news.filter(([col]) => !open || now[col]).map(([, v]) => v);
      if (left.length) check(c, `${now.test_name}, the customer now writes: ${left.join("; ")}`);
    } else {
      check(c, c.note || c.action.replace("_", " "));
    }
  }
  await insertTests(q, req.id, added, euts);
  if (added.length) changes.push(`${added.length} new test(s)`);
  return { changes, notes };
};

//Add information from a duplicate or follow-up email to an existing request.
//Only empty fields are filled; nothing the team entered is overwritten.
const mergeIntoRequest = async (q, requestId, row, { followup, noteLabel = "Follow-up", reply = null }) => {
  const x = row.extracted;
  if (row.decision !== "analysed" || !x) return [];
  const [req] = await q("SELECT * FROM feasibility_requests WHERE id = ?", [requestId]);
  if (!req) return [];

  const changes = [];
  const updates = {};
  const header = {
    company_name: [x.customer?.company_name, 500],
    contact_person: [x.customer?.contact_person, 500],
    contact_email: [x.customer?.contact_email, 500],
    contact_phone: [x.customer?.contact_phone, 50],
    customer_reference: [x.customer_reference, 255],
    quote_deadline: [x.deadline, 255],
    requested_test_window: [x.requested_test_window, 255],
  };
  for (const [col, [value, max]] of Object.entries(header)) {
    if (!req[col] && value) {
      updates[col] = trunc(value, max);
      changes.push(col);
    }
  }

  // A slot request on an existing enquiry: mark it, so the team sees it
  if (row.classification === "slot_request") {
    let flags = {};
    try {
      flags = (typeof req.request_flags === "string" ? JSON.parse(req.request_flags || "{}") : req.request_flags) || {};
    } catch {
      flags = {}; // unreadable old flags: start again rather than fail the whole email
    }
    if (!flags.slot_request) {
      updates.request_flags = JSON.stringify({ ...flags, slot_request: true });
      changes.push("slot request");
    }
  }

  if (followup) {
    // A slot request says nothing about the test details: keep the missing list
    if (row.classification !== "slot_request") updates.missing_fields = JSON.stringify(reply?.missing || x.missing_fields || []);
    const date = (row.received_at ? new Date(row.received_at) : new Date()).toISOString().slice(0, 10);
    const label = row.classification === "slot_request" ? "Slot request" : noteLabel;
    const asked = row.classification === "slot_request" && x.requested_test_window ? ` (dates asked: ${x.requested_test_window})` : "";
    updates.technical_notes = `${req.technical_notes ? `${req.technical_notes}\n` : ""}[${label} ${date}] ${x.summary || ""}${asked}`;
    changes.push("missing_fields", "notes");

    // EUTs: fill empty sizes of a matching EUT, or add new ones
    const euts = await q("SELECT * FROM feasibility_request_euts WHERE request_id = ?", [requestId]);
    for (const e of x.eut_items || []) {
      const n = normalizeName(e.name);
      const match =
        (euts.length === 1 && (x.eut_items || []).length === 1 && euts[0]) ||
        euts.find((old) => {
          const o = normalizeName(old.eut_name);
          return o && n && (o.includes(n) || n.includes(o));
        });
      const fresh = eutRowFrom(requestId, e);
      if (match) {
        const fill = {};
        for (const col of ["quantity", "dimensions_as_written", "length_cm", "width_cm", "height_cm", "weight_kg", "weight_as_written", "model_or_part_no"]) {
          if ((match[col] === null || match[col] === undefined) && fresh[col] !== null) fill[col] = fresh[col];
        }
        if (Object.keys(fill).length) {
          await q("UPDATE feasibility_request_euts SET ? WHERE id = ?", [fill, match.id]);
          Object.assign(match, fill);
          changes.push(`eut ${match.eut_name}: ${Object.keys(fill).join(", ")}`);
        }
      } else {
        const res = await q("INSERT INTO feasibility_request_euts SET ?", [fresh]);
        euts.push({ ...fresh, id: res.insertId });
        changes.push(`new eut ${fresh.eut_name}`);
      }
    }

    // Tests: new ones, and details of those listed
    const listed = await q("SELECT * FROM feasibility_request_tests WHERE request_id = ? ORDER BY id", [requestId]);
    const done = await applyReply(q, req, reply || compareByName(listed, x.tests || []), euts);
    changes.push(...done.changes);
    if (done.notes.length) updates.technical_notes += `\n${done.notes.join("\n")}`;
  }

  if (Object.keys(updates).length) {
    await q("UPDATE feasibility_requests SET ? WHERE id = ?", [updates, requestId]);
  }
  return changes;
};

//A confidential mail read by the lab's own AI was added to an enquiry: mark the enquiry too
const markConfidential = async (q, requestId, row) => {
  const [req] = await q("SELECT is_confidential, request_flags FROM feasibility_requests WHERE id = ?", [requestId]);
  if (!req || req.is_confidential) return;
  let flags = req.request_flags || {};
  try {
    if (typeof flags === "string") flags = JSON.parse(flags) || {};
  } catch {
    flags = {};
  }
  await q("UPDATE feasibility_requests SET ? WHERE id = ?", [
    {
      is_confidential: 1,
      confidential_handling: "ai",
      confidential_handled_at: new Date(),
      request_flags: JSON.stringify({ ...flags, confidential_reasons: row.decision_reasons }),
    },
    requestId,
  ]);
};

//Handle one inbound email inside a transaction. Returns { plan, existing, requestId, changes }.
const handleEmail = async (conn, row, { dryRun = false, virtual = [] } = {}) => {
  const q = (sql, params) => conn.query(sql, params).then(([rows]) => rows);
  const existing = await findExisting(q, row, virtual);
  let plan = planFor(row, existing);
  if (readAsConfidential(row) && ["followup", "duplicate"].includes(plan.action) && !String(plan.requestId).startsWith("new#")) {
    // Staff chose to enter this enquiry themselves: keep the mail as history only
    const [req] = await q("SELECT confidential_handling FROM feasibility_requests WHERE id = ?", [plan.requestId]);
    if (req?.confidential_handling === "manual") plan = { action: "linked", requestId: plan.requestId };
  }

  if (dryRun) {
    if (plan.action === "create") {
      const id = `new#${virtual.filter((v) => v.created).length + 1}`;
      virtual.push({
        id,
        created: true,
        conversation_id: row.conversation_id,
        email_subject: row.subject,
        contact_email: contactOf(row),
      });
      return { plan, existing, requestId: id, changes: [] };
    }
    // Remember attached mails too, like the real run does through inbound_emails
    if (plan.requestId) {
      virtual.push({
        id: plan.requestId,
        conversation_id: row.conversation_id,
        email_subject: row.subject,
        contact_email: virtual.find((v) => v.id === plan.requestId)?.contact_email || null,
      });
    }
    return { plan, existing, requestId: plan.requestId || null, changes: [] };
  }

  // Asked before the transaction: it takes several seconds
  const reply = plan.action === "followup" ? await readReply(q, plan.requestId, row) : null;

  await conn.beginTransaction();
  try {
    let requestId = plan.requestId || null;
    let changes = [];
    if (plan.action === "create") {
      requestId = await createRequest(q, row, { confidential: !!plan.confidential });
    } else if (plan.action === "duplicate" || plan.action === "followup") {
      changes = await mergeIntoRequest(q, requestId, row, { followup: plan.action === "followup", reply });
      if (readAsConfidential(row)) await markConfidential(q, requestId, row);
    }
    await q("UPDATE inbound_emails SET request_id = ?, request_action = ? WHERE id = ?", [
      requestId,
      plan.action,
      row.id,
    ]);
    await conn.commit();
    return { plan, existing, requestId, changes };
  } catch (err) {
    await conn.rollback();
    throw err;
  }
};

//Enquiry workflow after an email was handled: a new enquiry is announced to its
//testing team; a customer writing again on an open enquiry is put on its
//timeline and its owner (or the stage's team) is told.
const afterEmail = async (row, { plan, requestId, changes }) => {
  if (!requestId) return;
  if (plan.action === "create") await workflow.onCreated(requestId);
  if (readAsConfidential(row) && ["create", "followup", "duplicate"].includes(plan.action)) {
    await workflow.logEvent(requestId, "sent_to_ai", { note: "Read by the lab's own AI (setting on the Enquiry Automation page)", data: { automatic: true } });
  }
  if (plan.action === "create") return;
  if (changes?.some((c) => /new test|test details/.test(c))) {
    await workflow.refreshDepartments(requestId);
    require("../enquiry/readQueue").readSoon(requestId);
  }
  if (isInternal(row.from_address) || !["followup", "linked", "duplicate"].includes(plan.action)) return;

  const [req] = await db.promise().query("SELECT * FROM feasibility_requests WHERE id = ?", [requestId]).then(([r]) => r);
  if (!req || !workflow.OPEN_STAGES.includes(req.stage)) return;
  await workflow.logEvent(requestId, "customer_email", {
    note: row.subject || null,
    data: { inbound_email_id: row.id, changes: changes || [] },
  });
  const toCheck = (changes || []).filter((c) => c === "to check").length;
  const told = [...(changes || []).filter((c) => /new test/.test(c)), ...(toCheck ? [`${toCheck} change(s) to check in the summary`] : [])];
  await notify({
    ...(req.owner_id ? { userIds: [req.owner_id] } : { departments: workflow.stageTeam(req) }),
    sender: "Lab Bee",
    requestId,
    message: `${workflow.reference(req)}${req.company_name ? ` (${req.company_name})` : ""}: the customer wrote again - "${(row.subject || "").slice(0, 120)}"${told.length ? ` (${told.join(", ")})` : ""}`,
  });
  // The person who follows up this lead (Leads & Follow-ups), when the message above is for someone else
  if (req.lead_owner_id && req.owner_id && req.lead_owner_id !== req.owner_id) {
    await notify({
      userIds: [req.lead_owner_id],
      link: `/sales_leads?open=email-${requestId}`,
      event: "lead_notification",
      message: `${req.company_name || workflow.reference(req)} wrote again: "${(row.subject || "").slice(0, 120)}"`,
    });
  }
};

//Handle every stored email not handled yet (oldest first).
//`onEmail(row, result)` is called for each one. Returns counts per action.
const processPendingEmails = async (pool, { dryRun = false, onEmail = () => {} } = {}) => {
  const conn = await pool.promise().getConnection();
  try {
    const [rows] = await conn.query(
      `SELECT * FROM inbound_emails
       WHERE request_action IS NULL AND decision <> 'error'
       ORDER BY received_at, id`,
    );
    const virtual = [];
    const counts = {};
    for (const row of rows) {
      let r;
      try {
        r = await handleEmail(conn, row, { dryRun, virtual });
      } catch (err) {
        if (!isOffline(err)) throw err;
        counts.waiting = (counts.waiting || 0) + 1; // the AI went off: compared at the next run
        continue;
      }
      counts[r.plan.action] = (counts[r.plan.action] || 0) + 1;
      if (!dryRun) await afterEmail(row, r).catch((e) => console.error("[email-intake] workflow:", e.message));
      onEmail(row, r);
    }
    return { total: rows.length, counts };
  } finally {
    conn.release();
  }
};

module.exports = { handleEmail, processPendingEmails, mergeIntoRequest, normalizeSubject, planFor };
