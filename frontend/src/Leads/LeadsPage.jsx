import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import dayjs from "dayjs";
import { toast } from "react-toastify";
import { useSearchParams } from "react-router-dom";
import { Box, Button, ButtonBase, Chip, MenuItem, Paper, Stack, Tab, Tabs, TextField, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import { DataGrid } from "@mui/x-data-grid";
import { UserContext } from "../Pages/UserContext";
import SearchBar from "../common/SearchBar";
import PeriodFilter, { ALL_TIME } from "../common/PeriodFilter";
import { dateInPeriod, rupees } from "../test_feasibility_automation/rfqInboxHelpers";
import { StageChip, StageLegend, countStages, stageRowClass, stageRowsSx } from "../test_feasibility_automation/stageColors";
import LeadForm from "./LeadForm";
import LeadDetails from "./LeadDetails";
import LeadsDashboard from "./LeadsDashboard";
import { HEADING, LEADS_API, STAGE_LABELS, dateText, errorOf, followUpOf, isFree, matches, nameOf, stageLabel, stageOf } from "./leadHelpers";

const VIEWS = [
  { key: "due", label: "Today's work", test: (l, me) => !isFree(l) && (me.everyone || !l.owner_id || l.owner_id === me.userId) && followUpOf(l)?.due, empty: "Nothing to follow up now" },
  { key: "new", label: "Not taken yet", test: isFree, empty: "Every enquiry is taken" },
  { key: "open", label: "All open", test: (l) => l.status === "open" },
  { key: "won", label: "Converted", test: (l) => l.status === "won", date: "closed_at" },
  { key: "lost", label: "Not converted", test: (l) => l.status === "lost", date: "closed_at" },
];

// Today's work in figures; a click shows only those leads
const CARDS = [
  { key: "overdue", view: "due", label: "Overdue", color: "#c62828" },
  { key: "today", view: "due", label: "Due today", color: "#1565c0" },
  { key: "none", view: "due", label: "No follow-up date", color: "#b26a00" },
  { key: "free", view: "new", label: "Enquiries not taken yet", color: "#0277bd" },
  { key: "done", label: "Followed up today", color: "#2e7d32" },
];

// Leads with a date first (the oldest date on top), then the newest without one
const byDate = (a, b) => (a.next_date && b.next_date ? a.next_date.localeCompare(b.next_date) : a.next_date ? -1 : b.next_date ? 1 : 0);

const COLUMNS = [
  {
    field: "company",
    headerName: "Customer",
    flex: 1.3,
    minWidth: 175,
    valueGetter: (_, l) => nameOf(l),
    renderCell: ({ row }) => (
      <Box sx={{ lineHeight: 1.3, py: 0.75, minWidth: 0 }}>
        <Typography variant="body2" fontWeight={600} noWrap>
          {nameOf(row)}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap display="block">
          {[row.company && row.person, row.phone || row.email].filter(Boolean).join(" · ")}
        </Typography>
      </Box>
    ),
  },
  {
    field: "stage",
    headerName: "Stage",
    width: 185,
    valueGetter: (_, l) => stageLabel(l),
    renderCell: ({ row }) => <StageChip stage={stageOf(row)} label={stageLabel(row)} />,
  },
  { field: "requirement", headerName: "What they need", flex: 1.4, minWidth: 180 },
  {
    field: "source",
    headerName: "Found through",
    width: 135,
    renderCell: ({ row }) => <Chip size="small" variant="outlined" label={row.source} />,
  },
  { field: "received", headerName: "Date", width: 110, valueFormatter: (v) => dateText(v) },
];
const OWNER = { field: "owner_name", headerName: "Handled by", width: 130, valueGetter: (v) => v || "Nobody yet" };
// The newest quotation of the lead
const QUOTE = {
  field: "quotations",
  headerName: "Quotation",
  width: 135,
  sortable: false,
  renderCell: ({ value: quotes }) => {
    const last = quotes[quotes.length - 1];
    if (!last) return "–";
    return (
      <Box sx={{ lineHeight: 1.3, py: 0.75, minWidth: 0 }} title={quotes.map((q) => q.number).join(", ")}>
        <Typography variant="body2" noWrap>
          {last.value != null ? rupees(last.value) : "No amount"}
          {quotes.length > 1 ? ` (${quotes.length})` : ""}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap display="block">
          {last.number}
        </Typography>
      </Box>
    );
  },
};
const LAST = {
  field: "last_followup_at",
  headerName: "Last follow-up",
  flex: 1,
  minWidth: 125,
  renderCell: ({ row }) =>
    row.followups ? (
      <Box sx={{ lineHeight: 1.3, py: 0.75, minWidth: 0 }} title={row.last_note || ""}>
        <Typography variant="body2" noWrap>
          {dateText(row.last_followup_at)} ({row.followups})
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap display="block">
          {row.last_note}
        </Typography>
      </Box>
    ) : (
      "–"
    ),
};
const NEXT = {
  field: "next_date",
  headerName: "Next follow-up",
  width: 145,
  renderCell: ({ row }) => {
    const next = followUpOf(row);
    return next && <Chip size="small" label={next.text} color={next.color} />;
  },
};
const CLOSED = { field: "closed_at", headerName: "Decided on", width: 115, valueFormatter: (v) => dateText(v) };
const VALUE = { field: "value", headerName: "Order value", width: 130, valueFormatter: (v) => (v ? rupees(v) : "–") };
const REASON = { field: "reason", headerName: "Reason", width: 190 };
const VIEW_COLUMNS = { due: [QUOTE, OWNER, LAST, NEXT], open: [QUOTE, OWNER, LAST, NEXT], won: [QUOTE, OWNER, CLOSED, VALUE], lost: [QUOTE, OWNER, CLOSED, REASON] };

/** Leads & Follow-ups: leads added by sales and the email enquiries, in one list. */
export default function LeadsPage() {
  const { access, loggedInUserId } = useContext(UserContext);
  const isAdmin = !!access?.isAdmin;
  const userId = Number(loggedInUserId);
  const [data, setData] = useState({ leads: [], people: [], sources: [], lostReasons: [], capabilityReasons: [], capabilityGaps: [] });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("due");
  const [card, setCard] = useState(null); // the card chosen in CARDS
  const [stage, setStage] = useState(null); // the stage chosen in the legend
  const [person, setPerson] = useState("all"); // "all", "nobody" or a user id, for those who see the leads of others
  const [period, setPeriod] = useState(ALL_TIME);
  const [search, setSearch] = useState("");
  const [openKey, setOpenKey] = useState(null);
  const [form, setForm] = useState(null); // { lead } while the form is open
  const [searchParams, setSearchParams] = useSearchParams();

  const load = useCallback(() => {
    axios
      .get(LEADS_API)
      .then((res) => setData(res.data))
      .catch((err) => toast.error(errorOf(err, "Could not load the leads")))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    load();
    window.addEventListener("lead-notification", load);
    return () => window.removeEventListener("lead-notification", load);
  }, [load]);
  const changed = () => {
    load();
    window.dispatchEvent(new Event("leads-changed")); // the badge on the menu
  };

  // Opened from a notification (/sales_leads?open=email-12)
  useEffect(() => {
    const key = searchParams.get("open");
    if (!key || loading) return;
    if (data.leads.some((l) => l.key === key)) setOpenKey(key);
    else toast.info("This lead is not in your list any more");
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, loading, data.leads]);

  const years = useMemo(() => {
    const dates = data.leads.flatMap((l) => [l.received, l.closed_at]).filter(Boolean);
    return [...new Set([dayjs().year(), ...dates.map((d) => dayjs(d).year())])].sort((a, b) => b - a);
  }, [data.leads]);

  // The leads of the chosen person and search; the period is applied per tab (its own date)
  const found = useMemo(() => {
    const text = search.trim().toLowerCase();
    return data.leads.filter((l) => (person === "all" || (person === "nobody" ? !l.owner_id : l.owner_id === person)) && (!text || matches(l, text)));
  }, [data.leads, person, search]);
  const lists = useMemo(
    () => Object.fromEntries(VIEWS.map((v) => [v.key, found.filter((l) => v.test(l, { userId, everyone: isAdmin || person !== "all" }) && dateInPeriod(l[v.date || "received"], period))])),
    [found, period, userId, isAdmin, person],
  );

  const view = VIEWS.find((v) => v.key === tab);
  const inCard = (l, key) => key === "free" || followUpOf(l)?.key === key;
  const cardCount = (c) =>
    c.view ? lists[c.view].filter((l) => inCard(l, c.key)).length : found.filter((l) => l.last_followup_at && dayjs(l.last_followup_at).isSame(dayjs(), "day")).length;

  const tabRows = view ? (card && card.view === tab ? lists[tab].filter((l) => inCard(l, card.key)) : lists[tab]) : [];
  const stageRows = stage ? tabRows.filter((l) => stageOf(l) === stage) : tabRows;
  const rows = ["due", "open"].includes(tab) ? [...stageRows].sort(byDate) : stageRows;

  const openTab = (key, chosen = null) => {
    setTab(key);
    setCard(chosen);
    setStage(null);
  };

  const take = (lead) =>
    axios
      .put(`${LEADS_API}/${lead.kind}/${lead.id}/owner`, { owner_id: userId })
      .then(() => {
        toast.success(`${nameOf(lead)} is now yours`);
        setOpenKey(lead.key);
      })
      .catch((err) => toast.error(errorOf(err, "Could not take this enquiry")))
      .finally(changed);
  const canTake = data.people.some((p) => p.id === userId);
  const TAKE = {
    field: "take",
    headerName: "",
    width: 110,
    sortable: false,
    filterable: false,
    renderCell: ({ row }) => (
      <Button
        size="small"
        variant="contained"
        onClick={(e) => {
          e.stopPropagation();
          take(row);
        }}
      >
        Take it
      </Button>
    ),
  };
  const columns = [...COLUMNS, ...(VIEW_COLUMNS[tab] || (canTake ? [TAKE] : []))];

  const selected = data.leads.find((l) => l.key === openKey);
  const seesOthers = isAdmin || data.scope === "department" || data.scope === "all";
  const filtered = period.range || period.year !== "all";

  return (
    <Box sx={{ p: { xs: 1, sm: 2 } }}>
      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} spacing={1} mb={1.5}>
        <Box sx={{ textAlign: "left" }}>
          <Typography variant="h5" fontWeight={700} color={HEADING}>
            Leads & Follow-ups
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {isAdmin || data.scope === "all"
              ? "The leads of everyone."
              : data.scope === "department"
                ? "The leads of your department, and new enquiries nobody handles yet."
                : "The leads you added or handle, and new enquiries nobody handles yet."}
          </Typography>
        </Box>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setForm({ lead: null })}>
          Add lead
        </Button>
      </Stack>

      {tab !== "dashboard" && (
        <Box display="grid" gridTemplateColumns={{ xs: "repeat(2, 1fr)", md: "repeat(5, 1fr)" }} gap={1} mb={1}>
          {CARDS.map((c) => {
            const chosen = card?.key === c.key && tab === c.view;
            return (
              <Paper
                key={c.key}
                variant="outlined"
                component={c.view ? ButtonBase : "div"}
                {...(c.view ? { "onClick": () => openTab(c.view, chosen ? null : c), "aria-pressed": chosen } : {})}
                sx={{ display: "block", textAlign: "left", p: 1.25, borderLeft: `5px solid ${c.color}`, bgcolor: chosen ? "action.selected" : "background.paper" }}
              >
                <Typography fontWeight={700} sx={{ fontSize: "1.4rem", lineHeight: 1.2, color: c.color }}>
                  {cardCount(c)}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {c.label}
                </Typography>
              </Paper>
            );
          })}
        </Box>
      )}

      <Tabs value={tab} onChange={(_, v) => openTab(v)} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 1.5, borderBottom: 1, borderColor: "divider" }}>
        {VIEWS.map((v) => (
          <Tab key={v.key} value={v.key} label={`${v.label} (${lists[v.key].length})`} />
        ))}
        {isAdmin && <Tab value="dashboard" label="Dashboard" />}
      </Tabs>

      <Box mb={1.5} sx={{ bgcolor: "background.paper" }}>
        <SearchBar
          placeholder="Search customer, contact, phone, email, requirement, enquiry or quotation number, or person"
          searchInputText={search}
          onChangeOfSearchInput={(e) => setSearch(e.target.value)}
          onClearSearchInput={() => setSearch("")}
        />
      </Box>

      {tab === "dashboard" && isAdmin ? (
        <LeadsDashboard years={years} search={search.trim()} />
      ) : (
        <>
          <Stack direction="row" gap={1.5} mb={1.5} flexWrap="wrap" alignItems="center">
            <PeriodFilter value={period} years={years} onChange={setPeriod} />
            {seesOthers && (
              <TextField select size="small" label="Handled by" value={person} onChange={(e) => setPerson(e.target.value)} sx={{ minWidth: 170 }}>
                <MenuItem value="all">Everyone</MenuItem>
                <MenuItem value="nobody">Nobody yet</MenuItem>
                {data.people.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.name}
                  </MenuItem>
                ))}
              </TextField>
            )}
            {filtered && (
              <Typography variant="caption" color="text.secondary">
                By the date the lead {view?.date ? "was decided" : "came in"}
                {period.range ? "; the date range is used instead of year / month" : ""}
              </Typography>
            )}
          </Stack>
          <StageLegend counts={countStages(tabRows, stageOf)} labels={STAGE_LABELS} value={stage} onChange={setStage} />
          <DataGrid
            key={tab}
            autoHeight
            rows={rows}
            columns={columns}
            getRowId={(l) => l.key}
            getRowClassName={({ row }) => stageRowClass(stageOf(row))}
            loading={loading}
            rowHeight={56}
            disableRowSelectionOnClick
            onRowClick={({ row }) => setOpenKey(row.key)}
            initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
            pageSizeOptions={[25, 50, 100]}
            localeText={{ noRowsLabel: view?.empty || "No leads here" }}
            sx={{ "bgcolor": "background.paper", "& .MuiDataGrid-row": { cursor: "pointer" }, "& .MuiDataGrid-cell": { display: "flex", alignItems: "center" }, ...stageRowsSx }}
          />
        </>
      )}

      {selected && (
        <LeadDetails
          lead={selected}
          people={data.people}
          lostReasons={data.lostReasons}
          capabilityReasons={data.capabilityReasons}
          capabilityGaps={data.capabilityGaps}
          userId={userId}
          isAdmin={isAdmin}
          canQuote={!!access?.menus?.includes("quotations")}
          canOpenEnquiry={!!access?.menus?.includes("rfq_inbox")}
          onClose={() => setOpenKey(null)}
          onChanged={changed}
          onEdit={() => setForm({ lead: selected })}
        />
      )}
      <LeadForm
        open={!!form}
        lead={form?.lead}
        people={data.people}
        sources={data.sources}
        userId={userId}
        onClose={() => setForm(null)}
        onSaved={() => {
          setForm(null);
          changed();
        }}
      />
    </Box>
  );
}
