import dayjs from "dayjs";
import { serverBaseAddress } from "../Pages/APIPage";
import { STAGES } from "../test_feasibility_automation/rfqInboxHelpers";

export const LEADS_API = `${serverBaseAddress}/api/leads`;
export const HEADING = "#003366";

export const errorOf = (err, fallback) => err.response?.data?.error || fallback;
export const dateText = (d) => (d ? dayjs(d).format("DD MMM YYYY") : "–");
export const today = () => dayjs().format("YYYY-MM-DD");
// The search box (the dashboard's figures use the same fields, Backend/leads/LeadsAPI.js)
export const matches = (l, search) =>
  [l.company, l.person, l.phone, l.email, l.requirement, l.reference, l.owner_name, l.source, ...l.quotations.map((q) => q.number)].some((v) => String(v || "").toLowerCase().includes(search));
export const nameOf = (l) => l.company || l.person || l.email || l.reference || "Unknown customer";

export const METHODS = { call: "Phone call", email: "Email", visit: "Visit / meeting", other: "Other" };

// What an open lead needs now: overdue, today, a later date, or no date set
export const followUpOf = (l) => {
  if (l.status !== "open") return null;
  if (!l.next_date) return { key: "none", text: l.followups ? "No date set" : "Not followed up", color: "warning", due: true };
  const days = dayjs(l.next_date).diff(dayjs().startOf("day"), "day");
  if (days < 0) return { key: "overdue", text: `Overdue ${-days} d`, color: "error", due: true };
  if (days === 0) return { key: "today", text: "Today", color: "primary", due: true };
  return { key: "later", text: dayjs(l.next_date).format("DD MMM"), color: "default", due: false };
};

// A new enquiry that nobody in sales handles yet
export const isFree = (l) => l.kind === "email" && l.status === "open" && !l.owner_id;

// The stage of a lead, as a stage of the enquiry workflow (STAGES), so that both tables use the
// same colours. A lead added by hand is new, in follow-up, or decided.
export const STAGE_LABELS = { won: "Converted", lost: "Not converted" };
export const stageOf = (l) => {
  if (l.status !== "open") return l.status === "won" ? "won" : "lost";
  if (l.kind === "email" && l.stage_key !== "new") return l.stage_key;
  return l.followups || l.quotations.length ? "followup" : "new";
};
export const stageLabel = (l) => STAGE_LABELS[stageOf(l)] || STAGES[stageOf(l)]?.label || l.stage;

// The newest quotation of a lead that has an amount
export const lastQuote = (l) => [...l.quotations].reverse().find((q) => q.value != null);

// The next working day (Monday to Friday), n days from today at the earliest
export const workingDay = (n) => {
  let d = dayjs().add(n, "day");
  while (d.day() === 0 || d.day() === 6) d = d.add(1, "day");
  return d.format("YYYY-MM-DD");
};
