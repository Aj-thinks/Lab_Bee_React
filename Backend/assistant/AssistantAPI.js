// Ask Lab Bee (beta): a chat with the lab's own open-weight model (llama-server on the AI PC,
// LOCAL_LLM_URL; see LOCAL_LLM_LAPTOP_GUIDE.md).
//
// Browser → this API → LOCAL_LLM_URL → back. Nothing is sent outside the lab. The chats are
// saved in MySQL (chatStore.js): each person sees their own, Administration sees everyone's,
// and the page says so.
//
// Who: anyone given the "Ask Lab Bee (beta)" menu (key "assistant") in Users & Access.
// Administration always has it; nobody else does until it is given.
//
// The model does not see any Lab Bee data yet (no emails, documents or records).

const OpenAI = require("openai");
const { accessOf } = require("../access/accessControl");
const { serverInfo } = require("../FeasibilityAutomation/intake/localAi");
const store = require("./chatStore");

const LLM_URL = String(process.env.LOCAL_LLM_URL || "http://127.0.0.1:8081").replace(/\/+$/, "");
const MENU_KEY = "assistant";

// Limits, from the context size the model was started with (question + history + answer)
const MAX_ANSWER_TOKENS = 3000;
const MAX_MESSAGE_CHARS = 20000;
const CHARS_PER_TOKEN = 3; // on the safe side: English is about 4
const OTHER_TOKENS = 600; // the instructions below and the chat format
function limitsFor(nCtx) {
  const answerTokens = Math.min(MAX_ANSWER_TOKENS, Math.floor(nCtx / 4));
  const chars = Math.max((nCtx - answerTokens - OTHER_TOKENS) * CHARS_PER_TOKEN, 3000);
  return { answerTokens, historyChars: chars, messageChars: Math.min(MAX_MESSAGE_CHARS, Math.floor(chars * 0.7)) };
}
// The model answers one question at a time; the others wait in line
const MAX_WAITING = 4;

const SYSTEM_PROMPT = [
  "You are \"Ask Lab Bee\", a helpful assistant for the staff of an environmental (TS1) and EMI/EMC (TS2) test laboratory.",
  "You run on the lab's own server. You can explain test methods and standards in general terms, help write and improve emails and text, summarise or reorganise text the user pastes, and answer general questions.",
  "You cannot see Lab Bee's records, emails, documents, quotes or job cards. If the user asks about a specific customer, enquiry, quote, job card or report, say that you can't see Lab Bee data yet and answer only from what the user wrote.",
  "If you are not sure about a fact (for example an exact clause, value or duration in a standard), say so and suggest checking the standard. Never invent numbers or clause references.",
  "Answer clearly and briefly. Use short paragraphs, bullet lists or a table. Answer in English unless the user writes in another language.",
].join(" ");

const OFFLINE = "Ask Lab Bee is offline: the lab's AI PC is switched off or can't be reached. Please try again later or tell Administration.";
const fail = (status, message) => Object.assign(new Error(message), { status });

let client = null;
const llm = () => (client ||= new OpenAI({ baseURL: `${LLM_URL}/v1`, apiKey: "local", timeout: 5 * 60 * 1000, maxRetries: 0 }));

// Model name and context size, asked again after a minute (the model may be changed meanwhile)
let known = { info: null, at: 0 };
async function modelInfo(fresh = false) {
  if (!fresh && known.info && Date.now() - known.at < 60 * 1000) return known.info;
  known = { info: await serverInfo(), at: Date.now() };
  return known.info;
}

async function who(req) {
  const access = await accessOf(req.session?.user_id);
  if (!access) throw fail(401, "Please log in again");
  if (!access.menus.includes(MENU_KEY)) throw fail(403, "You don't have access to Ask Lab Bee");
  return access;
}
async function adminOnly(req) {
  const access = await who(req);
  if (!access.isAdmin) throw fail(403, "Only Administration can see the chats of others");
  return access;
}

// Is the model up, which one is it, and how long may a question be?
async function status(req) {
  await who(req);
  const about = { keep_months: store.KEEP_MONTHS };
  try {
    const { model, nCtx } = await modelInfo(true);
    return { ...about, online: true, model, max_chars: limitsFor(nCtx).messageChars };
  } catch {
    return { ...about, online: false, model: "", max_chars: limitsFor(4096).messageChars };
  }
}

// The earlier messages that fit, the newest first to stay. An answer that failed says nothing,
// and its question is left out with it.
function historyFor(messages, room) {
  const usable = [];
  for (const m of messages) {
    if (m.role === "assistant" && !m.content.trim()) {
      if (usable[usable.length - 1]?.role === "user") usable.pop();
    } else usable.push({ role: m.role, content: m.content });
  }
  const out = [];
  let left = room;
  for (const m of usable.reverse()) {
    left -= m.content.length;
    if (left < 0) break;
    out.unshift(m);
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

const busyUsers = new Set();
let waiting = 0;

/**
 * body: { message, chat_id?, replace_from? }. Answers with one JSON object per line:
 *   { type: "start", chat, question_id, answer_id, ahead }   saved; ahead: others being answered
 *   { type: "text", text }                                   a piece of the answer
 *   { type: "end", status, seconds, error? }                 done, cut, stopped or failed
 */
async function chat(req, res) {
  const access = await who(req);
  const user = access.user;
  const text = String(req.body?.message || "").trim();
  if (!text) throw fail(400, "Type a question first");
  if (busyUsers.has(user.id)) throw fail(429, "Wait for the previous answer to finish (or press Stop)");
  if (waiting >= MAX_WAITING) throw fail(429, "Ask Lab Bee is busy answering others. Please try again in a minute.");

  busyUsers.add(user.id);
  waiting += 1;
  const stop = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) stop.abort(); // the user pressed Stop or left the page: the model stops too
  });

  try {
    const info = await modelInfo().catch(() => null); // offline: the question is saved, the answer fails
    const limits = limitsFor(info?.nCtx || 4096);
    const most = info ? limits.messageChars : MAX_MESSAGE_CHARS;
    if (text.length > most) throw fail(400, `The message is too long for the model (${text.length.toLocaleString("en-IN")} characters, at most ${most.toLocaleString("en-IN")})`);

    const saved = await store.saveQuestion({ user, chatId: req.body?.chat_id, text, replaceFrom: req.body?.replace_from });
    const started = Date.now();
    let answer = "";
    let result = "done";
    let error = "";
    const send = (event) => {
      if (!stop.signal.aborted) res.write(`${JSON.stringify(event)}\n`);
    };
    try {
      res.status(200);
      res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no"); // nginx: pass each piece on at once
      res.flushHeaders();
      send({ type: "start", chat: saved.chat, question_id: saved.questionId, answer_id: saved.answerId, ahead: waiting - 1 });

      if (!info) throw fail(503, OFFLINE);
      const stream = await llm().chat.completions.create(
        {
          model: info.model,
          messages: [{ role: "system", content: SYSTEM_PROMPT }, ...historyFor(saved.history, limits.historyChars - text.length), { role: "user", content: text }],
          stream: true,
          max_tokens: limits.answerTokens,
          temperature: 0.6,
          top_p: 0.95,
        },
        { signal: stop.signal },
      );
      for await (const part of stream) {
        const piece = part.choices?.[0]?.delta?.content;
        if (piece) {
          answer += piece;
          send({ type: "text", text: piece });
        }
        if (part.choices?.[0]?.finish_reason === "length") result = "cut";
      }
      if (stop.signal.aborted) result = "stopped";
      else if (!answer.trim()) throw new Error("empty answer");
    } catch (err) {
      if (stop.signal.aborted) result = "stopped";
      else {
        result = "failed";
        const offline = err.status === 503 || err instanceof OpenAI.APIConnectionError;
        if (offline) known.info = null;
        error = offline ? OFFLINE : "The answer stopped because of a problem with the model. Please try again.";
        console.error("Ask Lab Bee: no answer:", err.message);
      }
    } finally {
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      await store
        .saveAnswer(saved.answerId, { content: answer, status: result, seconds, model: info?.model })
        .catch((err) => console.error("Ask Lab Bee: answer not saved:", err.message));
      send({ type: "end", status: result, seconds, ...(error ? { error } : {}) });
      res.end();
    }
  } finally {
    busyUsers.delete(user.id);
    waiting -= 1;
  }
}

const handle = (fn, json = true) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (json) res.json(out);
  } catch (err) {
    if (!err.status) console.error("Ask Lab Bee error:", err);
    const message = err.status ? err.message : "Something went wrong with Ask Lab Bee";
    if (!res.headersSent) res.status(err.status || 500).json({ error: message, message });
    else if (!res.writableEnded) res.end();
  }
};
const mine = (fn) => handle(async (req) => fn((await who(req)).user.id, req));

function assistantAPIs(app) {
  store.start().catch((err) => console.error("Ask Lab Bee: tables not ready:", err.message));

  app.get("/api/assistant/status", handle(status));
  app.post("/api/assistant/chat", handle(chat, false));

  // The person's own chats
  app.get("/api/assistant/chats", mine((userId, req) => store.myChats(userId, req.query.q)));
  app.get("/api/assistant/chats/:id", mine((userId, req) => store.openChat(userId, req.params.id)));
  app.put("/api/assistant/chats/:id", mine((userId, req) => store.renameChat(userId, req.params.id, req.body?.title)));
  app.delete("/api/assistant/chats/:id", mine((userId, req) => store.deleteChat(userId, req.params.id)));
  app.post("/api/assistant/messages/:id/feedback", mine((userId, req) => store.rateAnswer(userId, req.params.id, req.body?.value)));

  // Everyone's chats, read only: Administration
  app.get("/api/assistant/admin/chats", handle(async (req) => (await adminOnly(req), store.adminList(req.query))));
  app.get("/api/assistant/admin/chats/:id", handle(async (req) => (await adminOnly(req), store.adminChat(req.params.id))));
  app.get("/api/assistant/admin/export", handle(async (req, res) => store.adminExport(res, req.query, await adminOnly(req)), false));
}

module.exports = { assistantAPIs, historyFor, limitsFor, MENU_KEY };
