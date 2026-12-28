// Figures of the leads dashboard (Administration). Each thing is counted on the day it
// happened: a lead on the day it came in, a follow-up on the day it was logged, a result
// on the day it was closed. "now" figures ignore the period.
//
// Who gets the credit: captured = who added the lead; follow-ups = who logged them;
// converted / not converted / open = who handles the lead.

const dayjs = require("dayjs");

const day = (d) => (d ? dayjs(d).format("YYYY-MM-DD") : null);
const rate = (won, lost) => (won + lost ? Math.round((won / (won + lost)) * 100) : null);
const sum = (list) => list.reduce((t, l) => t + (l.value || 0), 0);

const countBy = (list, key) => {
  const m = new Map();
  for (const l of list) m.set(l[key] || "Not given", (m.get(l[key] || "Not given") || 0) + 1);
  return [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
};

/**
 * @param {{leads: object[], followups: {key, user_id, created_at}[], team: object[], salesDepartments: string[], from?: string, to?: string, today?: string}} input
 *   leads as made by loadLeads(); from / to: YYYY-MM-DD, inclusive
 */
function leadStats({ leads, followups, team, salesDepartments, from, to, today = dayjs().format("YYYY-MM-DD") }) {
  const inPeriod = (d) => !!d && (!from || day(d) >= from) && (!to || day(d) <= to);
  const known = new Set(leads.map((l) => l.key)); // follow-ups of deleted leads don't count
  const captured = leads.filter((l) => inPeriod(l.received));
  const ups = followups.filter((f) => known.has(f.key) && inPeriod(f.created_at));
  const won = leads.filter((l) => l.status === "won" && inPeriod(l.closed_at));
  const lost = leads.filter((l) => l.status === "lost" && inPeriod(l.closed_at));
  const open = leads.filter((l) => l.status === "open");
  const todayUps = followups.filter((f) => known.has(f.key) && day(f.created_at) === today);
  const overdue = open.filter((l) => l.next_date && l.next_date < today);

  const row = (person, match, by) => ({
    ...person,
    captured: captured.filter((l) => l.created_by && by(l.created_by)).length,
    followups: ups.filter((f) => by(f.user_id)).length,
    followups_today: todayUps.filter((f) => by(f.user_id)).length,
    leads_followed: new Set(ups.filter((f) => by(f.user_id)).map((f) => f.key)).size,
    converted: won.filter(match).length,
    not_converted: lost.filter(match).length,
    rate: rate(won.filter(match).length, lost.filter(match).length),
    value: sum(won.filter(match)),
    open: open.filter(match).length,
    overdue: overdue.filter(match).length,
  });
  const people = team
    .map((u) => ({
      sales: salesDepartments.includes(u.department) && !!u.active,
      ...row({ id: u.id, name: u.name, department: u.department }, (l) => l.owner_id === u.id, (id) => id === u.id),
    }))
    // Marketing and Accounts always show, others only if they did something
    .filter((p) => p.sales || p.captured || p.followups || p.followups_today || p.converted || p.not_converted || p.open)
    .map(({ sales, ...p }) => p)
    .sort((a, b) => b.converted - a.converted || b.followups - a.followups || b.captured - a.captured || a.name.localeCompare(b.name));
  const nobody = row({ id: null, name: "Nobody yet", department: "" }, (l) => !l.owner_id, () => false);

  const sources = [...new Set([...captured, ...won, ...lost].map((l) => l.source))]
    .map((source) => {
      const w = won.filter((l) => l.source === source);
      const x = lost.filter((l) => l.source === source);
      return { source, captured: captured.filter((l) => l.source === source).length, converted: w.length, not_converted: x.length, rate: rate(w.length, x.length), value: sum(w) };
    })
    .sort((a, b) => b.captured - a.captured || b.converted - a.converted);

  const months = new Map();
  const add = (d, field) => {
    const k = day(d).slice(0, 7);
    if (!months.has(k)) months.set(k, { month: k, captured: 0, followups: 0, converted: 0 });
    months.get(k)[field]++;
  };
  captured.forEach((l) => add(l.received, "captured"));
  ups.forEach((f) => add(f.created_at, "followups"));
  won.forEach((l) => add(l.closed_at, "converted"));

  return {
    totals: {
      captured: captured.length,
      captured_email: captured.filter((l) => l.kind === "email").length,
      captured_team: captured.filter((l) => l.kind === "manual").length,
      followups: ups.length,
      leads_followed: new Set(ups.map((f) => f.key)).size,
      converted: won.length,
      not_converted: lost.length,
      rate: rate(won.length, lost.length),
      value: sum(won),
    },
    now: { open: open.length, never_followed: open.filter((l) => !l.followups).length, overdue: overdue.length, followups_today: todayUps.length },
    people: nobody.open || nobody.converted || nobody.not_converted ? [...people, nobody] : people,
    reasons: countBy(lost, "reason"),
    sources,
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

module.exports = { leadStats };
