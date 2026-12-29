// The saved chats of Ask Lab Bee (MySQL): the person's own list, and Administration's read-only
// view of everyone's chats. Kept for 12 months after the last message, then deleted.
//
// Nothing is overwritten: a chat the person deletes (deleted_at) and a question they edit or
// ask again (replaced_at) leave their own page, and Administration still sees them.

const dayjs = require("dayjs");
const { db } = require("../db");
const { sendWorkbook } = require("../services/excelExport");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message) => Object.assign(new Error(message), { status });

const KEEP_MONTHS = 12;
const PAGE_SIZE = 25;
const MAX_EXPORT = 5000; // chats in one Excel file

let tablesReady = null;
function ensureTables() {
  tablesReady ||= (async () => {
    await query(`
      CREATE TABLE IF NOT EXISTS assistant_chats (
        id         INT NOT NULL AUTO_INCREMENT,
        user_id    INT NOT NULL,
        user_name  VARCHAR(255) NOT NULL,        -- as it was, also after the account is removed
        title      VARCHAR(200) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        deleted_at DATETIME DEFAULT NULL,        -- by the person: gone from their list only
        PRIMARY KEY (id),
        KEY idx_assistant_chat_user (user_id, last_at),
        KEY idx_assistant_chat_last (last_at)
      ) CHARACTER SET utf8mb4`);
    // status of an answer: writing, done, cut (length limit), stopped (by the person), failed
    await query(`
      CREATE TABLE IF NOT EXISTS assistant_messages (
        id          INT NOT NULL AUTO_INCREMENT,
        chat_id     INT NOT NULL,
        role        VARCHAR(10) NOT NULL,        -- user, assistant
        content     MEDIUMTEXT NOT NULL,
        status      VARCHAR(10) NOT NULL DEFAULT 'done',
        seconds     DECIMAL(7,1) DEFAULT NULL,
        model       VARCHAR(150) DEFAULT NULL,
        feedback    TINYINT DEFAULT NULL,        -- 1 helpful, -1 not helpful
        created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        replaced_at DATETIME DEFAULT NULL,       -- edited or asked again
        PRIMARY KEY (id),
        KEY idx_assistant_message_chat (chat_id, id),
        CONSTRAINT fk_assistant_message_chat FOREIGN KEY (chat_id) REFERENCES assistant_chats (id) ON DELETE CASCADE
      ) CHARACTER SET utf8mb4`);
  })().catch((err) => {
    tablesReady = null;
    throw err;
  });
  return tablesReady;
}

const deleteOld = () => query("DELETE FROM assistant_chats WHERE last_at < NOW() - INTERVAL ? MONTH", [KEEP_MONTHS]);

// At start: an answer that was being written when the server stopped has failed
async function start() {
  await ensureTables();
  await query("UPDATE assistant_messages SET status = 'failed' WHERE status = 'writing'");
  await deleteOld();
  setInterval(() => deleteOld().catch((err) => console.error("Ask Lab Bee: old chats not deleted:", err.message)), 24 * 3600 * 1000).unref();
}

const idOf = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw fail(400, "Invalid id");
  return n;
};
const titleOf = (text) => {
  const line = String(text).replace(/\s+/g, " ").trim();
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
};
const like = (text) => `%${String(text).trim().slice(0, 100).replace(/[\\%_]/g, "\\$&")}%`;

// ---- The person's own chats -----------------------------------------------------------------

async function ownChat(userId, chatId) {
  const [chat] = await query("SELECT * FROM assistant_chats WHERE id = ? AND user_id = ? AND deleted_at IS NULL", [idOf(chatId), userId]);
  if (!chat) throw fail(404, "This chat was not found");
  return chat;
}

function myChats(userId, search) {
  const text = String(search || "").trim();
  return query(
    `SELECT c.id, c.title, c.last_at FROM assistant_chats c
     WHERE c.user_id = ? AND c.deleted_at IS NULL
       ${text ? `AND (c.title LIKE ? OR EXISTS (SELECT 1 FROM assistant_messages m WHERE m.chat_id = c.id AND m.replaced_at IS NULL AND m.content LIKE ?))` : ""}
     ORDER BY c.last_at DESC, c.id DESC LIMIT 200`,
    [userId, ...(text ? [like(text), like(text)] : [])],
  );
}

const MESSAGE_FIELDS = "id, role, content, status, seconds, feedback, created_at";
const messagesOf = (chatId) => query(`SELECT ${MESSAGE_FIELDS} FROM assistant_messages WHERE chat_id = ? AND replaced_at IS NULL ORDER BY id`, [chatId]);

async function openChat(userId, chatId) {
  const chat = await ownChat(userId, chatId);
  return { id: chat.id, title: chat.title, messages: await messagesOf(chat.id) };
}

async function renameChat(userId, chatId, title) {
  const chat = await ownChat(userId, chatId);
  const name = String(title || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!name) throw fail(400, "Type a name for the chat");
  await query("UPDATE assistant_chats SET title = ? WHERE id = ?", [name, chat.id]);
  return { id: chat.id, title: name };
}

async function deleteChat(userId, chatId) {
  const chat = await ownChat(userId, chatId);
  await query("UPDATE assistant_chats SET deleted_at = NOW() WHERE id = ?", [chat.id]);
  return { deleted: true };
}

async function rateAnswer(userId, messageId, value) {
  if (![1, -1, 0].includes(value)) throw fail(400, "Helpful or not helpful?");
  const res = await query(
    `UPDATE assistant_messages m JOIN assistant_chats c ON c.id = m.chat_id
     SET m.feedback = ? WHERE m.id = ? AND m.role = 'assistant' AND c.user_id = ? AND c.deleted_at IS NULL`,
    [value || null, idOf(messageId), userId],
  );
  if (!res.affectedRows) throw fail(404, "This answer was not found");
  return { feedback: value || null };
}

/**
 * Save a question and the empty answer to it. replaceFrom: the person's own question that is
 * edited or asked again; it and everything after it are marked as replaced.
 * @returns {{chat, questionId, answerId, history}} history: the messages before the question
 */
async function saveQuestion({ user, chatId, text, replaceFrom }) {
  const old = chatId ? await ownChat(user.id, chatId) : null;
  const from = replaceFrom ? idOf(replaceFrom) : null;
  if (from && !old) throw fail(400, "Which chat?");
  const connection = await db.promise().getConnection();
  try {
    await connection.beginTransaction();
    const run = (sql, params) => connection.query(sql, params).then(([r]) => r);
    let chat = old && { id: old.id, title: old.title };
    if (from) {
      const [question] = await run("SELECT id FROM assistant_messages WHERE id = ? AND chat_id = ? AND role = 'user' AND replaced_at IS NULL", [from, chat.id]);
      if (!question) throw fail(404, "This question was not found");
      await run("UPDATE assistant_messages SET replaced_at = NOW() WHERE chat_id = ? AND id >= ? AND replaced_at IS NULL", [chat.id, from]);
    }
    if (chat) await run("UPDATE assistant_chats SET last_at = NOW() WHERE id = ?", [chat.id]);
    else {
      const title = titleOf(text);
      const res = await run("INSERT INTO assistant_chats (user_id, user_name, title) VALUES (?, ?, ?)", [user.id, user.name, title]);
      chat = { id: res.insertId, title };
    }
    const history = await run("SELECT role, content, status FROM assistant_messages WHERE chat_id = ? AND replaced_at IS NULL ORDER BY id", [chat.id]);
    const question = await run("INSERT INTO assistant_messages (chat_id, role, content) VALUES (?, 'user', ?)", [chat.id, text]);
    const answer = await run("INSERT INTO assistant_messages (chat_id, role, content, status) VALUES (?, 'assistant', '', 'writing')", [chat.id]);
    await connection.commit();
    return { chat, questionId: question.insertId, answerId: answer.insertId, history };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

const saveAnswer = (answerId, { content, status, seconds, model }) =>
  query("UPDATE assistant_messages SET content = ?, status = ?, seconds = ?, model = ? WHERE id = ?", [content, status, seconds, model || null, answerId]);

// ---- Administration: everyone's chats, read only --------------------------------------------

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && dayjs(s).isValid();

// The chosen person, days (with a message in them), text and result, as SQL on assistant_chats c
function adminFilter({ user_id, from, to, q, show }) {
  const where = ["1 = 1"];
  const params = [];
  const add = (sql, ...values) => {
    where.push(sql);
    params.push(...values);
  };
  if (user_id) add("c.user_id = ?", idOf(user_id));
  const days = [];
  if (isDay(from)) days.push(["d.created_at >= ?", `${from} 00:00:00`]);
  if (isDay(to)) days.push(["d.created_at < ? + INTERVAL 1 DAY", `${to} 00:00:00`]);
  if (days.length) add(`EXISTS (SELECT 1 FROM assistant_messages d WHERE d.chat_id = c.id AND ${days.map(([sql]) => sql).join(" AND ")})`, ...days.map(([, v]) => v));
  if (String(q || "").trim())
    add("(c.title LIKE ? OR c.user_name LIKE ? OR EXISTS (SELECT 1 FROM assistant_messages s WHERE s.chat_id = c.id AND s.content LIKE ?))", like(q), like(q), like(q));
  if (show === "not_helpful") add("EXISTS (SELECT 1 FROM assistant_messages f WHERE f.chat_id = c.id AND f.feedback = -1)");
  if (show === "failed") add("EXISTS (SELECT 1 FROM assistant_messages f WHERE f.chat_id = c.id AND f.status = 'failed')");
  if (show === "deleted") add("c.deleted_at IS NOT NULL");
  return { where: where.join(" AND "), params };
}

async function adminList(filters) {
  const { where, params } = adminFilter(filters);
  const page = Math.max(parseInt(filters.page) || 0, 0);
  const [[totals], chats, users] = await Promise.all([
    query(
      `SELECT COUNT(DISTINCT c.id) AS chats, COUNT(DISTINCT c.user_id) AS people, COALESCE(SUM(m.role = 'user'), 0) AS questions,
              COALESCE(SUM(m.status = 'failed'), 0) AS failed, COALESCE(SUM(m.feedback = 1), 0) AS helpful, COALESCE(SUM(m.feedback = -1), 0) AS not_helpful
       FROM assistant_chats c LEFT JOIN assistant_messages m ON m.chat_id = c.id WHERE ${where}`,
      params,
    ),
    query(
      `SELECT c.id, c.user_id, c.user_name, c.title, c.created_at, c.last_at, c.deleted_at,
              COALESCE(SUM(m.role = 'user'), 0) AS questions, COALESCE(SUM(m.status = 'failed'), 0) AS failed, COALESCE(SUM(m.feedback = -1), 0) AS not_helpful
       FROM assistant_chats c LEFT JOIN assistant_messages m ON m.chat_id = c.id
       WHERE ${where} GROUP BY c.id ORDER BY c.last_at DESC, c.id DESC LIMIT ? OFFSET ?`,
      [...params, PAGE_SIZE, page * PAGE_SIZE],
    ),
    query("SELECT user_id AS id, MAX(user_name) AS name FROM assistant_chats GROUP BY user_id ORDER BY name"),
  ]);
  // MySQL gives sums as text
  const numbers = (row, keys) => ({ ...row, ...Object.fromEntries(keys.map((k) => [k, Number(row[k])])) });
  return {
    totals: numbers(totals, ["chats", "people", "questions", "failed", "helpful", "not_helpful"]),
    chats: chats.map((c) => numbers(c, ["questions", "failed", "not_helpful"])),
    users,
    page,
    page_size: PAGE_SIZE,
    keep_months: KEEP_MONTHS,
  };
}

async function adminChat(chatId) {
  const [chat] = await query("SELECT * FROM assistant_chats WHERE id = ?", [idOf(chatId)]);
  if (!chat) throw fail(404, "This chat was not found");
  return { ...chat, messages: await query(`SELECT ${MESSAGE_FIELDS}, model, replaced_at FROM assistant_messages WHERE chat_id = ? ORDER BY id`, [chat.id]) };
}

const STATUS_TEXT = { done: "Answered", cut: "Cut at the length limit", stopped: "Stopped by the person", failed: "Failed", writing: "Being written" };
const CELL_MAX = 32000; // Excel holds 32,767 characters in a cell

// One row per message of the chats that match
async function adminExport(res, filters, me) {
  const { where, params } = adminFilter(filters);
  const chats = await query(`SELECT c.id FROM assistant_chats c WHERE ${where} ORDER BY c.last_at DESC LIMIT ?`, [...params, MAX_EXPORT + 1]);
  if (chats.length > MAX_EXPORT) throw fail(400, `More than ${MAX_EXPORT.toLocaleString("en-IN")} chats. Choose a shorter period.`);
  const rows = chats.length
    ? await query(
        `SELECT c.id AS chat, c.user_name, c.title, m.created_at, m.role, m.content, m.status, m.seconds, m.feedback, m.replaced_at, c.deleted_at
         FROM assistant_messages m JOIN assistant_chats c ON c.id = m.chat_id WHERE c.id IN (?) ORDER BY c.last_at DESC, c.id DESC, m.id`,
        [chats.map((c) => c.id)],
      )
    : [];
  const headers = {
    chat: "Chat no.", user_name: "Person", title: "Chat", created_at: "Time", from: "From", content: "Text",
    status: "Result", seconds: "Seconds", feedback: "Rating", replaced_at: "Edited / asked again", deleted_at: "Deleted by the person",
  };
  await sendWorkbook(res, `Ask Lab Bee chats ${dayjs().format("YYYY-MM-DD")}.xlsx`, [
    {
      name: "Chats",
      columns: Object.keys(headers),
      headers,
      rows: rows.map((r) => ({
        ...r,
        from: r.role === "user" ? r.user_name : "Ask Lab Bee",
        content: r.content.slice(0, CELL_MAX),
        status: r.role === "user" ? "" : STATUS_TEXT[r.status] || r.status,
        seconds: r.seconds == null ? "" : Number(r.seconds),
        feedback: r.feedback === 1 ? "Helpful" : r.feedback === -1 ? "Not helpful" : "",
      })),
    },
    { name: "About", rows: [{ item: "Chats", value: chats.length }, { item: "Messages", value: rows.length }, { item: "Exported by", value: me.user.name }, { item: "Exported at", value: dayjs().format("DD MMM YYYY, HH:mm") }] },
  ]);
}

module.exports = {
  start, KEEP_MONTHS, myChats, openChat, renameChat, deleteChat, rateAnswer, saveQuestion, saveAnswer, adminList, adminChat, adminExport,
};
