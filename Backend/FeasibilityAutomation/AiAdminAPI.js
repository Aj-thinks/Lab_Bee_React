// Claude usage, cost and credits (Quotation Settings): Administration only. Kept as the cost
// history from before the lab's own AI. The page that compared Claude with the local model was
// removed on 2026-12-29; its results stay in the table ai_model_comparisons.

const access = require("../access/accessControl");
const aiUsage = require("./intake/aiUsage");

const fail = (status, message) => Object.assign(new Error(message), { status });
// A positive whole-number id from the URL, or 400
const idOf = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw fail(400, "Invalid id");
  return n;
};

const aiAdminAPIs = (app) => {
  aiUsage.createTables().catch((err) => console.error("Error creating AI usage tables", err.message));

  // Administration only
  const admin = (fn) => async (req, res) => {
    try {
      const me = await access.accessOf(req.session?.user_id);
      if (!me) return res.status(401).json({ error: "Not logged in" });
      if (!me.isAdmin) return res.status(403).json({ error: "Only Administration can open this" });
      res.json(await fn(req, me));
    } catch (err) {
      if (!err.status) console.error("AI admin API error:", err);
      // Internal errors (e.g. SQL) are logged, not shown in the browser
      res.status(err.status || 500).json({ error: err.status ? err.message : "Something went wrong. Please try again." });
    }
  };

  // ---- Usage, cost and credits ----
  app.get("/api/ai/usage", admin(() => aiUsage.summary()));
  app.post("/api/ai/credits", admin((req, me) => aiUsage.addPurchase(req.body || {}, me.user.id)));
  app.delete(
    "/api/ai/credits/:id",
    admin(async (req) => {
      await aiUsage.deletePurchase(idOf(req.params.id));
      return { success: true };
    }),
  );
};

module.exports = { aiAdminAPIs };
