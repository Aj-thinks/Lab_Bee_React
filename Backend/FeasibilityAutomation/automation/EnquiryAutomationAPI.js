// Enquiry Automation page (Administration only): mailbox reading settings, the
// thank-you email (mode, text, brochures), the thank-you list and a test send.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const { db } = require("../../db");
const access = require("../../access/accessControl");
const settings = require("./settings");
const thankYou = require("../autoReply/thankYou");
const { isLocalAi } = require("../intake/localAi");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message) => Object.assign(new Error(message), { status });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: thankYou.MAX_BROCHURE_BYTES } });
const BROCHURE_TYPES = /\.(pdf|jpe?g|png)$/i;

const enquiryAutomationAPIs = (app) => {
  settings.ensureTables().catch((err) => console.error("enquiry automation tables:", err.message));

  // Every route: logged in and Administration
  const admin = (fn) => async (req, res) => {
    try {
      const userId = req.session?.user_id;
      if (!userId) throw fail(401, "Not logged in");
      const me = await access.accessOf(userId);
      if (!me?.isAdmin) throw fail(403, "Only Administration can change the enquiry automation");
      const result = await fn(req, me);
      if (result !== undefined) res.json(result);
    } catch (err) {
      if (!err.status) console.error("enquiry automation error:", err);
      res.status(err.status || 500).json({ error: err.message || "Something went wrong" });
    }
  };

  const filesSummary = async () => {
    const files = await query("SELECT id, file_name, size, active, sort_order, uploaded_at FROM auto_reply_files ORDER BY sort_order, id");
    const activeBytes = files.filter((f) => f.active).reduce((t, f) => t + f.size, 0);
    return { files, activeBytes, maxBytes: thankYou.MAX_BROCHURE_BYTES };
  };

  // Everything the page shows
  app.get(
    "/api/enquiry-automation",
    admin(async () => {
      await settings.load();
      const [lastRun] = await query("SELECT * FROM intake_runs ORDER BY id DESC LIMIT 1").catch(() => []);
      const [counts] = await query(
        `SELECT SUM(status = 'waiting') AS waiting, SUM(status = 'failed') AS failed,
                SUM(status = 'sent' AND done_at >= CURDATE()) AS sent_today
         FROM auto_replies`,
      );
      return {
        settings: settings.current(),
        mailbox: process.env.RFQ_MAILBOX || null,
        sendAllowed: settings.sendAllowed(),
        localAi: isLocalAi(),
        lastRun: lastRun || null,
        counts: { waiting: Number(counts.waiting || 0), failed: Number(counts.failed || 0), sentToday: Number(counts.sent_today || 0) },
        ...(await filesSummary()),
      };
    }),
  );

  app.put(
    "/api/enquiry-automation/settings",
    admin(async (req, me) => ({ settings: await settings.save(req.body, me.user.id) })),
  );

  // Both versions of the thank-you text (unsaved text from the page, or the saved one)
  app.post(
    "/api/enquiry-automation/thank-you/preview",
    admin(async (req) => thankYou.preview({ ...settings.current(), ...req.body })),
  );

  // Send the saved text with the brochures to the logged-in user and the test list
  app.post(
    "/api/enquiry-automation/thank-you/test",
    admin(async (req, me) => {
      const s = settings.current();
      const to = [...new Set([me.user.email, ...settings.listOf(s.test_addresses)].filter(Boolean).map((a) => a.trim().toLowerCase()))];
      if (!to.length) throw fail(400, "Your user has no email address in Lab Bee");
      const wrong = to.filter((a) => !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(a));
      if (wrong.length) throw fail(400, `Not a valid email address: ${wrong.join(", ")}. Separate addresses with commas.`);
      if (to.length > 10) throw fail(400, "At most 10 addresses can get a test. Shorten the test list.");
      const sent = [];
      for (const address of to) {
        try {
          await thankYou.sendTest(address, s); // one mail each: nobody sees the other addresses
        } catch (err) {
          throw fail(err.status || 500, `${address}: ${err.message}${sent.length ? ` (already sent to ${sent.join(", ")})` : ""}`);
        }
        sent.push(address);
      }
      return { success: true, to: sent.join(", ") };
    }),
  );

  // The thank-you list: waiting first, then the latest decisions
  app.get(
    "/api/enquiry-automation/thank-you",
    admin(async (req) => {
      const status = ["waiting", "sent", "skipped", "failed"].includes(req.query.status) ? req.query.status : null;
      return query(
        `SELECT ar.*, ie.received_at, fr.rfq_number, fr.company_name, u.name AS sent_by_name
         FROM auto_replies ar
         JOIN inbound_emails ie ON ie.id = ar.inbound_email_id
         LEFT JOIN feasibility_requests fr ON fr.id = ar.request_id
         LEFT JOIN labbee_users u ON u.id = ar.sent_by
         ${status ? "WHERE ar.status = ?" : ""}
         ORDER BY ar.status = 'waiting' DESC, ar.id DESC
         LIMIT 200`,
        status ? [status] : [],
      );
    }),
  );

  app.post(
    "/api/enquiry-automation/thank-you/:id/send",
    admin(async (req, me) => {
      await thankYou.sendByPerson(parseInt(req.params.id), me.user.id);
      return { success: true };
    }),
  );

  app.post(
    "/api/enquiry-automation/thank-you/:id/skip",
    admin(async (req, me) => {
      await thankYou.skipByPerson(parseInt(req.params.id), me.user);
      return { success: true };
    }),
  );

  // Brochures
  app.post(
    "/api/enquiry-automation/files",
    (req, res, next) =>
      upload.single("file")(req, res, (err) => {
        if (err) {
          const msg = err.code === "LIMIT_FILE_SIZE" ? "The file is larger than 2 MB. Compress the PDF or use a website link in the text." : err.message;
          return res.status(400).json({ error: msg });
        }
        next();
      }),
    admin(async (req, me) => {
      const file = req.file;
      if (!file) throw fail(400, "No file received");
      if (!BROCHURE_TYPES.test(file.originalname)) throw fail(400, "Upload a PDF, JPG or PNG file");
      const { activeBytes } = await filesSummary();
      if (activeBytes + file.size > thankYou.MAX_BROCHURE_BYTES) {
        throw fail(400, "All active brochures together must stay under 2 MB (Microsoft's email size limit). Switch another brochure off, compress the PDF, or use a website link.");
      }
      fs.mkdirSync(thankYou.FILES_DIR, { recursive: true });
      const storedName = `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`;
      fs.writeFileSync(path.join(thankYou.FILES_DIR, storedName), file.buffer);
      const [{ next }] = await query("SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM auto_reply_files");
      await query(
        "INSERT INTO auto_reply_files (file_name, stored_name, size, active, sort_order, uploaded_by) VALUES (?, ?, ?, 1, ?, ?)",
        [path.basename(file.originalname).slice(0, 255), storedName, file.size, next, me.user.id],
      );
      return filesSummary();
    }),
  );

  // Switch a brochure on or off
  app.patch(
    "/api/enquiry-automation/files/:id",
    admin(async (req) => {
      const id = parseInt(req.params.id);
      const [f] = await query("SELECT * FROM auto_reply_files WHERE id = ?", [id]);
      if (!f) throw fail(404, "Not found");
      const active = !!req.body.active;
      if (active && !f.active) {
        const { activeBytes } = await filesSummary();
        if (activeBytes + f.size > thankYou.MAX_BROCHURE_BYTES) throw fail(400, "All active brochures together must stay under 2 MB.");
      }
      await query("UPDATE auto_reply_files SET active = ? WHERE id = ?", [active ? 1 : 0, id]);
      return filesSummary();
    }),
  );

  app.delete(
    "/api/enquiry-automation/files/:id",
    admin(async (req) => {
      const id = parseInt(req.params.id);
      const [f] = await query("SELECT * FROM auto_reply_files WHERE id = ?", [id]);
      if (!f) throw fail(404, "Not found");
      await query("DELETE FROM auto_reply_files WHERE id = ?", [id]);
      fs.rm(path.join(thankYou.FILES_DIR, f.stored_name), { force: true }, () => {});
      return filesSummary();
    }),
  );

  // Open a brochure
  app.get("/api/enquiry-automation/files/:id/download", async (req, res) => {
    try {
      const userId = req.session?.user_id;
      const me = userId ? await access.accessOf(userId) : null;
      if (!me?.isAdmin) return res.status(403).json({ error: "Only Administration" });
      const [f] = await query("SELECT * FROM auto_reply_files WHERE id = ?", [parseInt(req.params.id)]);
      if (!f) return res.status(404).json({ error: "Not found" });
      res.download(path.join(thankYou.FILES_DIR, f.stored_name), f.file_name);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
};

module.exports = { enquiryAutomationAPIs };
