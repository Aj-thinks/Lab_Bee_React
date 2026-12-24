import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { Box, Button, Chip, FormControlLabel, Stack, Switch, Tab, Tabs, TextField, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import { DataGrid } from "@mui/x-data-grid";
import { UserContext } from "../Pages/UserContext";
import { rupees } from "../test_feasibility_automation/rfqInboxHelpers";
import LeadForm from "./LeadForm";
import LeadDetails from "./LeadDetails";
import LeadsDashboard from "./LeadsDashboard";
import { HEADING, LEADS_API, dateText, errorOf, followUpOf, nameOf, statusOf } from "./leadHelpers";

const VIEWS = [
  { key: "due", label: "To follow up", test: (l) => followUpOf(l)?.due },
  { key: "open", label: "All open", test: (l) => l.status === "open" },
  { key: "won", label: "Converted", test: (l) => l.status === "won" },
  { key: "lost", label: "Not converted", test: (l) => l.status === "lost" },
];

const matches = (l, search) =>
  [l.company, l.person, l.phone, l.email, l.requirement, l.reference, l.owner_name, l.source].some((v) => String(v || "").toLowerCase().includes(search));

// Leads with a date first (the oldest date on top), then the newest without one
const byDate = (a, b) => (a.next_date && b.next_date ? a.next_date.localeCompare(b.next_date) : a.next_date ? -1 : b.next_date ? 1 : 0);

const COLUMNS = [
  {
    field: "company",
    headerName: "Customer",
    flex: 1.3,
    minWidth: 190,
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
  { field: "requirement", headerName: "What they need", flex: 1.4, minWidth: 190 },
  {
    field: "source",
    headerName: "Found through",
    width: 160,
    renderCell: ({ row }) => <Chip size="small" variant="outlined" color={row.kind === "email" ? "primary" : "default"} label={row.source} />,
  },
  { field: "received", headerName: "Date", width: 115, valueFormatter: (v) => dateText(v) },
  { field: "owner_name", headerName: "Handled by", width: 140, valueGetter: (v) => v || "Nobody yet" },
  {
    field: "last_followup_at",
    headerName: "Last follow-up",
    flex: 1,
    minWidth: 160,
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
  },
];
const NEXT = {
  field: "next_date",
  headerName: "Next follow-up",
  width: 150,
  renderCell: ({ row }) => {
    const next = followUpOf(row);
    return next && <Chip size="small" label={next.text} color={next.color} />;
  },
};
const STATUS = {
  field: "status",
  headerName: "Status",
  width: 130,
  renderCell: ({ row }) => <Chip size="small" label={statusOf(row).text} color={statusOf(row).color} />,
};
const CLOSED = { field: "closed_at", headerName: "Decided on", width: 115, valueFormatter: (v) => dateText(v) };
const VALUE = { field: "value", headerName: "Order value", width: 130, valueFormatter: (v) => (v ? rupees(v) : "–") };
const REASON = { field: "reason", headerName: "Reason", width: 170 };
const VIEW_COLUMNS = { due: [NEXT], open: [NEXT, STATUS], won: [CLOSED, VALUE], lost: [CLOSED, REASON] };

/** Leads & Follow-ups: leads added by sales and the email enquiries, in one list. */
export default function LeadsPage() {
  const { access, loggedInUserId } = useContext(UserContext);
  const userId = Number(loggedInUserId);
  const [data, setData] = useState({ leads: [], people: [], sources: [], lostReasons: [] });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("due");
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState("");
  const [openKey, setOpenKey] = useState(null);
  const [form, setForm] = useState(null); // { lead } while the form is open

  const load = useCallback(() => {
    axios
      .get(LEADS_API)
      .then((res) => setData(res.data))
      .catch((err) => toast.error(errorOf(err, "Could not load the leads")))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    const text = search.trim().toLowerCase();
    return data.leads.filter((l) => (!mine || l.owner_id === userId) && (!text || matches(l, text)));
  }, [data.leads, mine, search, userId]);

  const view = VIEWS.find((v) => v.key === tab);
  const rows = useMemo(() => {
    if (!view) return [];
    const list = shown.filter(view.test);
    return view.key === "due" ? [...list].sort(byDate) : list;
  }, [shown, view]);

  const selected = data.leads.find((l) => l.key === openKey);

  return (
    <Box sx={{ p: { xs: 1, sm: 2 } }}>
      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} spacing={1} mb={1}>
        <Typography variant="h5" fontWeight={700} color={HEADING}>
          Leads & Follow-ups
        </Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setForm({ lead: null })}>
          Add lead
        </Button>
      </Stack>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 1.5, borderBottom: 1, borderColor: "divider" }}>
        {VIEWS.map((v) => (
          <Tab key={v.key} value={v.key} label={`${v.label} (${shown.filter(v.test).length})`} />
        ))}
        {access?.isAdmin && <Tab value="dashboard" label="Dashboard" />}
      </Tabs>

      {tab === "dashboard" && access?.isAdmin ? (
        <LeadsDashboard />
      ) : (
        <>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} mb={1.5}>
            <TextField size="small" label="Search" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: { sm: 280 } }} />
            <FormControlLabel control={<Switch checked={mine} onChange={(e) => setMine(e.target.checked)} />} label="Only mine" />
          </Stack>
          <DataGrid
            key={tab}
            autoHeight
            rows={rows}
            columns={[...COLUMNS, ...(VIEW_COLUMNS[tab] || [])]}
            getRowId={(l) => l.key}
            loading={loading}
            rowHeight={56}
            disableRowSelectionOnClick
            onRowClick={({ row }) => setOpenKey(row.key)}
            initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
            pageSizeOptions={[25, 50, 100]}
            localeText={{ noRowsLabel: tab === "due" ? "Nothing to follow up now" : "No leads here" }}
            sx={{ "bgcolor": "background.paper", "& .MuiDataGrid-row": { cursor: "pointer" }, "& .MuiDataGrid-cell": { display: "flex", alignItems: "center" } }}
          />
        </>
      )}

      {selected && (
        <LeadDetails
          lead={selected}
          people={data.people}
          lostReasons={data.lostReasons}
          canDelete={!!access?.isAdmin || selected.created_by === userId}
          canOpenEnquiry={!!access?.menus?.includes("rfq_inbox")}
          onClose={() => setOpenKey(null)}
          onChanged={load}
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
          load();
        }}
      />
    </Box>
  );
}
