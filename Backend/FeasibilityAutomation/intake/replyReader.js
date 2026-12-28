// A customer wrote again on an enquiry: what does the reply change?
//
// The AI gets the tests already on the enquiry and the new part of the mail, and says
// what is new, what gives details of a test already listed, and what is changed or
// cancelled. Rules then decide (applied in requestService.js): new tests and missing
// details are filled in; a change or a cancellation is only written down for staff.
//
// Nothing the AI says is used without proof: the words it quotes must be in the mail.

const { forFeature } = require("./claudeClient");
const { isOffline } = require("./localAi");

const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

//"ESS Test", "ess testing" and "ESS" are the same name
const testKey = (name) =>
  String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(tests?|testing)\b/g, " ").replace(/\s+/g, " ").trim();

const QUOTED = [
  /^[ \t>]*On\b[^\n]{5,300}(?:\n[^\n]{0,200})?\bwrote:/m,
  /^[ \t]*-{2,}[ \t]*(?:Original Message|Forwarded message)/im,
  /^[ \t]*_{10,}[ \t]*$/m,
  /^[ \t]*\*?From:\*?[^\n]+\n+[ \t]*\*?(?:Sent|Date|To):/im,
  /^[ \t]*>/m,
];

//The mail without the older mails quoted below it. Answers written below or between the
//quoted lines leave nothing on top: then the whole text is used.
const newPart = (body) => {
  const text = String(body || "").replace(/\r\n/g, "\n");
  const cuts = QUOTED.map((re) => text.search(re)).filter((i) => i >= 0);
  const top = cuts.length ? text.slice(0, Math.min(...cuts)).trim() : text.trim();
  return top || text.trim();
};

const SYSTEM_PROMPT = `You help a testing laboratory. A customer wrote again about an enquiry the lab already has. Compare the new message with the tests already listed, and report only what the new message changes.

Write one entry in changes[] for each thing:
- add_test: a test that is wanted in addition. Also when a test with the same name is already listed but the customer clearly wants another one ("one more", "additional", "also a second").
- add_details: values, a standard or conditions for a test already listed, which has none yet or lacks these.
- change_details: the customer replaces something already listed for a test with something else.
- cancel_test: a listed test is no longer wanted.
- other: any other change the lab must know, such as another quantity, another product or another date.

Rules:
- Naming a listed test again without wanting another one ("please quote the ESS test soon", "any update on the drop test?") is not a change. Leave it out.
- "Tests read from this mail" may repeat older tests from the quoted history: report one only if the new message or an attachment asks for it.
- One message can hold several changes. No change: an empty list.
- words: copy the words of the new message that say this, exactly. Empty only when it is written in an attachment.
- Never write a value that is not in the message or in the tests read from it.
- answered: the numbers of the missing details that the customer has now given. Only those really given.`;

const str = (description) => ({ type: "string", description });
const SCHEMA = {
  type: "object",
  properties: {
    changes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          words: str("The customer's exact words for this change."),
          action: { type: "string", enum: ["add_test", "add_details", "change_details", "cancel_test", "other"] },
          test_id: { type: "integer", description: "id of the listed test this is about; 0 for add_test and other." },
          test_name: str("Name of the test; empty for other."),
          standard: str("Standard given now, as written; else empty."),
          conditions: str("Conditions given now, as written; else empty."),
          discipline: { type: "string", enum: ["environmental", "mechanical", "emi_emc", "electrical", "rf", "ingress_protection", "other"] },
          note: str("The change in one short sentence, for the lab staff."),
        },
        required: ["words", "action", "test_id", "test_name", "standard", "conditions", "discipline", "note"],
        additionalProperties: false,
      },
    },
    answered: { type: "array", items: { type: "integer" }, description: "Numbers of the missing details given now." },
  },
  required: ["changes", "answered"],
  additionalProperties: false,
};

//"one more", "an additional test": how it was asked for, not a test condition
const ONLY_MORE = /^\W*((an?|one|two|three|\d|more|another|additional|extra|again|second|also|tests?|times?|nos?)\W*)+$/i;
const withoutMore = (t) => (t && ONLY_MORE.test(t.conditions || "") ? { ...t, conditions: null } : t);

const fromBody = (t) => !t.source || /^(body|forwarded mail)$/i.test(t.source);

//Without the AI: a name not listed yet is a new test, a listed one may bring details.
const compareByName = (listed, found) => ({
  changes: found.map((t) => {
    const old = listed.find((l) => testKey(l.test_name) === testKey(t.test_name));
    return old ? { action: "add_details", test: old, given: t, note: "" } : { action: "add_test", given: t, note: "" };
  }),
  missing: null, // not known: the caller keeps its own list
});

//Keep what the mail proves, and put back tests the AI passed over.
const checked = (answer, { listed, found, text, missing }) => {
  const all = squash(text);
  const numbersIn = `${text} ${JSON.stringify(found)}`;
  const proven = (v) => (v && (String(v).match(/\d+(?:\.\d+)?/g) || []).every((n) => numbersIn.includes(n)) ? v : null);
  // The same test as read before: with several of one name, the one with the same conditions
  const used = new Set();
  const agree = (t, conditions) => {
    const [a, b] = [squash(t.conditions), squash(conditions)];
    return !!a && !!b && (a.includes(b) || b.includes(a));
  };
  const readOf = (c) => {
    const same = found.filter((t) => testKey(t.test_name) === testKey(c.test_name));
    const left = same.filter((t) => !used.has(t));
    const t = left.find((x) => agree(x, c.conditions)) || (same.length === 1 ? left[0] : null) || (c.conditions ? null : left[0]);
    if (t) used.add(t);
    return t || null;
  };
  const changes = [];
  for (const c of (answer.changes || []).map(withoutMore)) {
    const words = squash(c.words);
    const read = readOf(c);
    if (words ? !all.includes(words) : !(read && !fromBody(read))) continue; // the mail does not say it
    const test = listed.find((l) => l.id === c.test_id) || null;
    if (!test && ["add_details", "change_details", "cancel_test"].includes(c.action)) {
      changes.push({ action: "other", words: c.words, note: c.note });
      continue;
    }
    if (c.action === "add_test" && !testKey(c.test_name)) continue;
    changes.push({
      action: c.action,
      words: c.words,
      note: c.note,
      test,
      given: {
        // The first reading has more fields (method, product...): the AI's answer only fills its gaps
        discipline: c.discipline,
        source: "body",
        ...read,
        test_name: c.test_name,
        standard: read?.standard || proven(c.standard),
        conditions: (read && (!c.conditions || agree(read, c.conditions)) && read.conditions) || proven(c.conditions) || read?.conditions || null,
      },
      again: c.action === "add_test" && listed.some((l) => testKey(l.test_name) === testKey(c.test_name)),
    });
  }

  // A test found in the mail, not listed and not mentioned in any change: better one line too many
  // (whole words: "ess" is not in "business")
  const says = (where, key) => ` ${testKey(where)} `.includes(` ${key} `);
  for (const t of found) {
    const key = testKey(t.test_name);
    if (!key || listed.some((l) => testKey(l.test_name) === key)) continue;
    if (changes.some((c) => testKey(c.given?.test_name) === key || says(c.words, key))) continue;
    if (fromBody(t) && !says(text, key)) continue; // only in the quoted history
    changes.push({ action: "add_test", given: t, note: "" });
  }

  // An attachment names tests already listed: a repeated list, or wanted again? Staff look
  const repeated = found.filter(
    (t) => !fromBody(t) && listed.some((l) => testKey(l.test_name) === testKey(t.test_name)) && !changes.some((c) => testKey(c.given?.test_name) === testKey(t.test_name)),
  );
  if (repeated.length) {
    changes.push({ action: "other", words: "", note: `The attachment also names tests already listed (${repeated.map((t) => t.test_name).join(", ")}): compare it, they may be wanted again or have new values` });
  }

  const answered = new Set(answer.answered || []);
  // "Standard" is answered only by a standard
  if (!changes.some((c) => c.given?.standard)) missing.forEach((m, i) => /^(test )?standards?\b/i.test(m) && answered.delete(i + 1));
  return { changes, missing: missing.filter((_, i) => !answered.has(i + 1)) };
};

/**
 * What a reply changes on an enquiry.
 * @param listed  tests on the enquiry (rows of feasibility_request_tests)
 * @param found   tests read from the mail (extracted.tests)
 * @param missing details the lab still waits for
 * @returns {{changes: Array, missing: string[]|null}}
 */
const compareReply = async ({ body, subject, listed, found: read = [], missing = [] }) => {
  const found = read.map(withoutMore);
  const text = newPart(body);
  if (!text && !found.length) return { changes: [], missing };
  try {
    const response = await forFeature("customer_reply").messages.create({
      model: process.env.CLAUDE_INTAKE_MODEL || "claude-sonnet-5-5",
      max_tokens: 3000,
      system: SYSTEM_PROMPT,
      output_config: { format: { type: "json_schema", schema: SCHEMA } },
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            tests_already_listed: listed.map((t) => ({ id: t.id, name: t.test_name, standard: t.standard_reference || "", conditions: t.special_requirements || "" })),
            missing_details: missing.map((m, i) => `${i + 1}. ${m}`),
            subject: subject || "",
            new_message: text,
            tests_read_from_this_mail: found.map((t) => ({ name: t.test_name, standard: t.standard || "", conditions: t.conditions || "", where: t.source || "body" })),
          }),
        },
      ],
    });
    const out = response.content.find((c) => c.type === "text");
    if (!out || response.stop_reason !== "end_turn") throw new Error(`no complete answer (${response.stop_reason})`);
    return checked(JSON.parse(out.text), { listed, found, text, missing });
  } catch (err) {
    if (isOffline(err)) throw err; // the mail waits until the AI is back
    console.error("[email-intake] reply compared by test names only:", err.message);
    return compareByName(listed, found);
  }
};

module.exports = { compareReply, compareByName, checked, newPart, testKey };
