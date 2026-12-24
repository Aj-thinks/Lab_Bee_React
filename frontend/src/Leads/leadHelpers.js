import dayjs from "dayjs";
import { serverBaseAddress } from "../Pages/APIPage";

export const LEADS_API = `${serverBaseAddress}/api/leads`;
export const HEADING = "#003366";

export const errorOf = (err, fallback) => err.response?.data?.error || fallback;
export const dateText = (d) => (d ? dayjs(d).format("DD MMM YYYY") : "–");
export const today = () => dayjs().format("YYYY-MM-DD");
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

export const statusOf = (l) =>
  l.status === "won"
    ? { text: "Converted", color: "success" }
    : l.status === "lost"
      ? { text: "Not converted", color: "error" }
      : l.followups
        ? { text: "Following up", color: "primary" }
        : { text: "New", color: "info" };
