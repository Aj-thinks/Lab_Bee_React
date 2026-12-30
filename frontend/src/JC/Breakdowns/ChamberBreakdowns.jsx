import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import dayjs from "dayjs";
import * as XLSX from "xlsx";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import DeleteIcon from "@mui/icons-material/Delete";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import { serverBaseAddress } from "../../Pages/APIPage";
import TablePeriodFilter, { usePeriodFilter } from "../../common/TablePeriodFilter";
import SparesTab from "./SparesTab";
import BreakdownDashboard from "./BreakdownDashboard";
import { usePaged } from "../Dashboards/dashboardParts";
import BreakdownDocuments from "./BreakdownDocuments";
import { ByChamber, ChamberHistoryDialog, PreviousBreakdowns, STATUS_COLORS, breakdownsOf, chamberLabel, fmt, hoursText } from "./ChamberHistory";

export const API = `${serverBaseAddress}/api/ts1`;
export const errorOf = (e, fallback) => e.response?.data?.error || fallback;
export { fmt };
const toInput = (d) => (d ? dayjs(d).format("YYYY-MM-DDTHH:mm") : "");

const EMPTY_PART = { part_name: "", part_no: "", make: "", qty: 1, action: "Replaced", from_stock: false, spare_id: null, unit_cost: "", vendor: "", lead_time_days: "" };

// Chambers first, then the gauges, tapes, sensors... that are in Chamber Calibration too
const groupOf = (c) => (c.machines.length ? "Chambers" : "Instruments and accessories");
const inGroups = (chambers) => [...chambers].sort((a, b) => !a.machines.length - !b.machines.length || chamberLabel(a).localeCompare(chamberLabel(b)));

function ChamberPicker({ chambers, value, onChange, ...field }) {
  const options = useMemo(() => inGroups(chambers), [chambers]);
  return (
    <Autocomplete
      size="small"
      options={options}
      groupBy={groupOf}
      getOptionLabel={chamberLabel}
      isOptionEqualToValue={(o, v) => o.id === v.id}
      renderOption={(props, o) => (
        <li {...props} key={o.id}>
          {chamberLabel(o)}
        </li>
      )}
      value={options.find((c) => c.id === Number(value)) || null}
      onChange={(_, c) => onChange(c?.id || "")}
      renderInput={(p) => <TextField {...p} {...field} />}
    />
  );
}

// One breakdown: what happened, why, and the parts
function BreakdownDialog({ initial, meta, spares, rows, onClose, onSaved }) {
  const [f, setF] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [files, setFiles] = useState(initial.files || []);
  const [unsaved, setUnsaved] = useState([]); // documents uploaded since the form was opened
  const [filled, setFilled] = useState(new Set()); // fields the AI filled in, not changed since
  const put = (k, value) => {
    setF((x) => ({ ...x, [k]: value, ...(k === "failed_at" ? { failed_at_default: false } : {}) }));
    setFilled((s) => new Set([...s].filter((x) => x !== k)));
  };
  const set = (k) => (e) => put(k, e.target.value);
  // how a field filled in by the AI looks
  const mark = (k, helperText = "") => (filled.has(k) ? { color: "info", focused: true, helperText: "From the document, please check" } : { helperText });
  const chamber = meta.chambers.find((c) => c.id === Number(f.chamber_id));
  const earlier = useMemo(() => breakdownsOf(chamber, rows, meta.chambers).filter((b) => b.id !== f.id), [chamber, rows, meta.chambers, f.id]);
  const setPart = (i, patch) => setF((x) => ({ ...x, parts: x.parts.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  const canSeeCost = meta.me.canSeeCost;

  // Spares that fit this chamber come first
  const options = useMemo(() => {
    const fits = (s) => s.chambers.some((c) => c.id === Number(f.chamber_id));
    return [...spares].sort((a, b) => fits(b) - fits(a) || a.part_name.localeCompare(b.part_name)).map((s) => ({ ...s, group: fits(s) ? "Fits this chamber" : "Other spare parts" }));
  }, [spares, f.chamber_id]);

  // documents uploaded here belong to nothing when the form is left without saving
  const cancel = () => {
    if (saving) return;
    unsaved.filter((id) => files.some((x) => x.id === id)).forEach((id) => axios.delete(`${API}/breakdown-files/${id}`).catch(() => {}));
    onClose();
  };

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const body = { ...f, file_ids: files.map((x) => x.id) };
      if (f.id) await axios.put(`${API}/breakdowns/${f.id}`, body);
      else await axios.post(`${API}/breakdowns`, body);
      onSaved(f.status === "closed" ? "Saved. The chamber is back to Good if nothing else is open on it." : "Saved. The chamber is Under Maintenance until this is closed.");
    } catch (e) {
      setError(errorOf(e, "Could not save the breakdown"));
    } finally {
      setSaving(false);
    }
  };

  const closing = f.status === "closed";
  return (
    <Dialog open onClose={cancel} maxWidth="lg" fullWidth>
      <DialogTitle fontWeight={700}>
        {f.id ? "Breakdown" : "Report a breakdown"}
        <IconButton onClick={cancel} sx={{ position: "absolute", right: 8, top: 8 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <BreakdownDocuments files={files} setFiles={setFiles} form={f} setForm={setF} setFilled={setFilled} chambers={meta.chambers} onUploaded={(ids) => setUnsaved((l) => [...l, ...ids])} />
        <Grid container spacing={2}>
          <Grid item xs={12} md={5}>
            <ChamberPicker required label="Chamber" chambers={meta.chambers} value={f.chamber_id} onChange={(id) => put("chamber_id", id)} {...mark("chamber_id")} />
          </Grid>
          <Grid item xs={12} sm={6} md={4}>
            <TextField required fullWidth size="small" type="datetime-local" label="Broke down on" InputLabelProps={{ shrink: true }} value={f.failed_at} onChange={set("failed_at")} {...mark("failed_at")} />
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <TextField select fullWidth size="small" label="Status" value={f.status} onChange={set("status")}>
              {Object.entries(meta.statuses).map(([k, label]) => (
                <MenuItem key={k} value={k}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          {chamber && (
            <Grid item xs={12}>
              <PreviousBreakdowns key={chamber.id} chamber={chamber} list={earlier} />
            </Grid>
          )}
          <Grid item xs={12} sm={4}>
            <TextField select required fullWidth size="small" label="Kind of failure" value={f.category} onChange={set("category")} {...mark("category")}>
              {meta.categories.map((c) => (
                <MenuItem key={c} value={c}>
                  {c}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={4}>
            <Autocomplete
              freeSolo
              size="small"
              // open job cards, newest opened first, under a month heading ("Nov 2026")
              options={meta.jobcards}
              groupBy={(o) => (o.opened ? dayjs(o.opened).format("MMM YYYY") : "Open date not set")}
              getOptionLabel={(o) => (typeof o === "string" ? o : o.jc)}
              isOptionEqualToValue={(o, v) => o.jc === (typeof v === "string" ? v : v?.jc)}
              filterOptions={(opts, { inputValue }) => {
                const q = inputValue.trim().toLowerCase();
                return q ? opts.filter((o) => `${o.jc} ${o.company}`.toLowerCase().includes(q)) : opts;
              }}
              renderOption={(props, o) => (
                <li {...props} key={o.jc}>
                  <Box>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {o.jc}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {[o.company, o.status, o.opened && `opened ${dayjs(o.opened).format("DD MMM YYYY")}`].filter(Boolean).join(" · ")}
                    </Typography>
                  </Box>
                </li>
              )}
              value={f.jc_number || ""}
              onInputChange={(_, v) => setF((x) => ({ ...x, jc_number: v }))}
              renderInput={(p) => <TextField {...p} label="Job card affected (if any)" helperText="Type the JC number or company" />}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField fullWidth size="small" label="Test running at the time" value={f.test_name || ""} onChange={set("test_name")} />
          </Grid>
          <Grid item xs={12}>
            <TextField required fullWidth multiline minRows={2} size="small" label="What happened" placeholder="e.g. Temperature stopped reaching -40 °C, alarm E12" value={f.symptom} onChange={set("symptom")} {...mark("symptom")} />
          </Grid>
          <Grid item xs={12} md={6}>
            <TextField required={closing} fullWidth multiline minRows={2} size="small" label="Why it happened (root cause)" value={f.root_cause || ""} onChange={set("root_cause")} {...mark("root_cause")} />
          </Grid>
          <Grid item xs={12} md={6}>
            <TextField required={closing} fullWidth multiline minRows={2} size="small" label="Action taken" value={f.action_taken || ""} onChange={set("action_taken")} {...mark("action_taken")} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField required={closing} disabled={!closing} fullWidth size="small" type="datetime-local" label="Repaired on" InputLabelProps={{ shrink: true }} value={f.repaired_at || ""} onChange={set("repaired_at")} {...(closing ? mark("repaired_at") : { helperText: filled.has("repaired_at") ? "From the document. Set the status to Closed to use it" : "Filled in when closing" })} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField fullWidth size="small" label="Vendor / service engineer" value={f.vendor || ""} onChange={set("vendor")} {...mark("vendor")} />
          </Grid>
          {canSeeCost && (
            <Grid item xs={12} sm={4}>
              <TextField fullWidth size="small" type="number" label="Labour / service cost (₹)" value={f.labour_cost ?? ""} onChange={set("labour_cost")} {...mark("labour_cost")} />
            </Grid>
          )}
        </Grid>

        <Box display="flex" alignItems="center" mt={3} mb={1}>
          <Typography fontWeight={700} color="#003366" flex={1}>
            Parts replaced or repaired
          </Typography>
          <Button size="small" startIcon={<AddIcon />} onClick={() => setF((x) => ({ ...x, parts: [...x.parts, { ...EMPTY_PART }] }))}>
            Add part
          </Button>
        </Box>
        {f.parts.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No parts added.
          </Typography>
        ) : (
          <TableContainer>
            <Table size="small" sx={{ minWidth: 960 }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ minWidth: 240 }}>Part</TableCell>
                  <TableCell>Part no.</TableCell>
                  <TableCell>Make</TableCell>
                  <TableCell sx={{ minWidth: 90 }}>Qty</TableCell>
                  <TableCell sx={{ width: 120 }}>Done</TableCell>
                  <TableCell align="center">From stock</TableCell>
                  <TableCell>Vendor</TableCell>
                  <TableCell sx={{ width: 90 }}>Days to get</TableCell>
                  {canSeeCost && <TableCell sx={{ minWidth: 130 }}>Unit cost ₹</TableCell>}
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {f.parts.map((p, i) => (
                  <TableRow key={p.id || `new-${i}`} sx={p.from_ai ? { bgcolor: "#e8f3fc" } : undefined}>
                    <TableCell>
                      <Autocomplete
                        freeSolo
                        size="small"
                        options={options}
                        groupBy={(o) => o.group}
                        getOptionLabel={(o) => (typeof o === "string" ? o : o.part_name)}
                        isOptionEqualToValue={(o, v) => o.part_name === v}
                        renderOption={(props, o) => (
                          <li {...props} key={o.id}>
                            {o.part_name}
                            {o.part_no ? ` · ${o.part_no}` : ""} · in stock {o.qty_in_hand}
                          </li>
                        )}
                        value={p.part_name || ""}
                        onChange={(_, o) => {
                          if (o && typeof o === "object") {
                            setPart(i, { spare_id: o.id, part_name: o.part_name, part_no: o.part_no || "", make: o.make || "", from_stock: o.qty_in_hand > 0, vendor: o.vendor || "", lead_time_days: o.lead_time_days ?? "", unit_cost: o.unit_cost ?? "" });
                          }
                        }}
                        onInputChange={(_, v, reason) => {
                          if (reason === "input") setPart(i, { part_name: v, spare_id: null, from_stock: false });
                        }}
                        renderInput={(params) => <TextField {...params} placeholder="Choose or type" />}
                      />
                    </TableCell>
                    <TableCell>
                      <TextField size="small" value={p.part_no || ""} onChange={(e) => setPart(i, { part_no: e.target.value })} />
                    </TableCell>
                    <TableCell>
                      <TextField size="small" value={p.make || ""} onChange={(e) => setPart(i, { make: e.target.value })} />
                    </TableCell>
                    <TableCell>
                      <TextField size="small" type="number" value={p.qty} onChange={(e) => setPart(i, { qty: e.target.value })} />
                    </TableCell>
                    <TableCell>
                      <TextField select fullWidth size="small" value={p.action} onChange={(e) => setPart(i, { action: e.target.value })}>
                        {meta.partActions.map((a) => (
                          <MenuItem key={a} value={a}>
                            {a}
                          </MenuItem>
                        ))}
                      </TextField>
                    </TableCell>
                    <TableCell align="center">
                      <Tooltip title={p.spare_id ? "Takes this quantity out of the spare parts stock" : "Choose a part from the spare parts list to use its stock"}>
                        <span>
                          <Checkbox size="small" disabled={!p.spare_id} checked={!!p.from_stock} onChange={(e) => setPart(i, { from_stock: e.target.checked })} />
                        </span>
                      </Tooltip>
                    </TableCell>
                    <TableCell>
                      <TextField size="small" value={p.vendor || ""} onChange={(e) => setPart(i, { vendor: e.target.value })} />
                    </TableCell>
                    <TableCell>
                      <TextField size="small" type="number" value={p.lead_time_days ?? ""} onChange={(e) => setPart(i, { lead_time_days: e.target.value })} />
                    </TableCell>
                    {canSeeCost && (
                      <TableCell>
                        <TextField size="small" type="number" value={p.unit_cost ?? ""} onChange={(e) => setPart(i, { unit_cost: e.target.value })} />
                      </TableCell>
                    )}
                    <TableCell>
                      <IconButton size="small" onClick={() => setF((x) => ({ ...x, parts: x.parts.filter((_, j) => j !== i) }))}>
                        <CloseIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        {f.parts.some((p) => p.from_ai) && (
          <Typography variant="caption" color="text.secondary">
            Blue rows come from the document. Tick &quot;From stock&quot; if the part was taken from your spare parts.
          </Typography>
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={cancel} disabled={saving} color="inherit">
          Cancel
        </Button>
        <Button variant="contained" onClick={save} disabled={saving}>
          {saving ? "Saving…" : closing ? "Save and close the breakdown" : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// All history in one workbook
async function exportExcel() {
  const { data } = await axios.get(`${API}/breakdowns/export`);
  const cost = data.canSeeCost;
  const wb = XLSX.utils.book_new();
  const add = (name, rows) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ "No data": "" }]), name);
  add(
    "Breakdowns",
    data.breakdowns.map((b) => ({
      Chamber: b.chamber_name, "Chamber ID": b.chamber_code || "", "Broke down on": fmt(b.failed_at), "Reported by": b.reported_by, Status: b.status_label, Kind: b.category,
      "What happened": b.symptom, "Root cause": b.root_cause || "", "Action taken": b.action_taken || "", "Repaired on": b.repaired_at ? fmt(b.repaired_at) : "", "Downtime (hours)": b.downtime_hours,
      "Job card": b.jc_number || "", Test: b.test_name || "", Vendor: b.vendor || "", Documents: (b.files || []).map((x) => x.name).join(", "), ...(cost ? { "Labour cost": b.labour_cost ?? "" } : {}),
    })),
  );
  add(
    "Parts used",
    data.breakdowns.flatMap((b) =>
      b.parts.map((p) => ({
        Chamber: b.chamber_name, "Broke down on": fmt(b.failed_at), Part: p.part_name, "Part no.": p.part_no || "", Make: p.make || "", Qty: p.qty, Done: p.action, "From stock": p.from_stock ? "Yes" : "No",
        Vendor: p.vendor || "", "Days to get": p.lead_time_days ?? "", ...(cost ? { "Unit cost": p.unit_cost ?? "" } : {}),
      })),
    ),
  );
  add(
    "Spare parts",
    data.spares.map((s) => ({
      Part: s.part_name, "Part no.": s.part_no || "", Make: s.make || "", Category: s.category || "", Unit: s.unit, "In stock": s.qty_in_hand, "Minimum stock": s.min_qty, Location: s.location || "", Vendor: s.vendor || "",
      "Lead time (days)": s.lead_time_days ?? "", Chambers: s.chambers.map((c) => c.code || c.name).join(", "), ...(cost ? { "Unit cost": s.unit_cost ?? "" } : {}),
    })),
  );
  add(
    "Stock movements",
    data.moves.map((m) => ({ Date: fmt(m.done_at), Part: m.part_name, "Part no.": m.part_no || "", Kind: m.kind, Qty: Number(m.qty), Balance: m.balance == null ? "" : Number(m.balance), Chamber: m.chamber_name || "", Note: m.note || "", By: m.done_by || "" })),
  );
  XLSX.writeFile(wb, `TS1_Breakdowns_${dayjs().format("YYYY-MM-DD")}.xlsx`);
}

/** TS1 chamber breakdowns, spare parts stock and their dashboard */
export default function ChamberBreakdowns() {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState("breakdowns");
  const [meta, setMeta] = useState(null);
  const [rows, setRows] = useState([]);
  const [spares, setSpares] = useState([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  // a chamber chosen: also its closed breakdowns
  const [status, setStatus] = useState(params.get("chamber") ? "all" : "active");
  const [view, setView] = useState("list"); // or "chamber": one line per chamber
  const [history, setHistory] = useState(null); // the chamber whose history is open
  // period (breakdown date), year, month, date range and search
  const pf = usePeriodFilter();
  const chamberId = Number(params.get("chamber")) || "";

  const load = useCallback(() => {
    Promise.all([axios.get(`${API}/breakdowns/meta`), axios.get(`${API}/breakdowns`), axios.get(`${API}/spares`)])
      .then(([m, b, s]) => {
        setMeta(m.data);
        setRows(b.data);
        setSpares(s.data);
        setError("");
      })
      .catch((e) => setError(errorOf(e, "Could not load the breakdowns")));
  }, []);
  useEffect(load, [load]);

  const pickChamber = (id) => {
    setParams(id ? { chamber: String(id) } : {});
    if (id) setStatus("all");
  };
  const chamber = meta?.chambers.find((c) => c.id === chamberId);
  const ofChamber = chamber ? new Set(breakdownsOf(chamber, rows, meta.chambers).map((b) => b.id)) : null;
  const found = rows.filter((b) => {
    if (!pf.inPeriod(b.failed_at)) return false;
    return pf.matches([b.chamber_name, b.chamber_code, b.symptom, b.category, b.root_cause, b.action_taken, b.vendor, b.jc_number, ...b.parts.map((p) => p.part_name), ...(b.files || []).map((x) => x.name)]);
  });
  const shown = found.filter((b) => {
    if (ofChamber && !ofChamber.has(b.id)) return false;
    if (status === "active" && b.status === "closed") return false;
    return status === "active" || status === "all" || b.status === status;
  });

  const { pageRows, pager } = usePaged(shown, 25);

  const startNew = (id = chamberId) => setEditing({ chamber_id: id, failed_at: dayjs().format("YYYY-MM-DDTHH:mm"), failed_at_default: true, status: "open", category: "", symptom: "", parts: [] });
  const startEdit = (b) => setEditing({ ...b, failed_at: toInput(b.failed_at), repaired_at: toInput(b.repaired_at), parts: b.parts.map((p) => ({ ...p })) });
  const remove = async (b, e) => {
    e.stopPropagation();
    if (!window.confirm(`Delete this breakdown of ${b.chamber_name}? Parts taken from stock go back to stock. This can't be undone.`)) return;
    try {
      await axios.delete(`${API}/breakdowns/${b.id}`);
      toast.success("Breakdown deleted");
      load();
    } catch (err) {
      toast.error(errorOf(err, "Could not delete it"));
    }
  };
  const doExport = () => exportExcel().catch((e) => toast.error(errorOf(e, "Could not export")));

  if (error && !meta) return <Alert severity="error">{error}</Alert>;
  if (!meta) {
    return (
      <Box textAlign="center" py={8}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Paper sx={{ p: { xs: 1.5, md: 2.5 } }}>
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" mb={1}>
        <Box flex={1} minWidth={220}>
          <Typography variant="h5" fontWeight={700} color="#003366">
            Breakdowns & Spares
          </Typography>
          <Typography variant="body2" color="text.secondary">
            What broke, why, what it took to fix, and the spare parts in stock
          </Typography>
        </Box>
        <Button variant="outlined" startIcon={<FileDownloadIcon />} onClick={doExport}>
          Export Excel
        </Button>
        <Button variant="contained" color="error" startIcon={<AddIcon />} onClick={() => startNew()}>
          Report a breakdown
        </Button>
      </Stack>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: "divider" }}>
        <Tab value="breakdowns" label={`Breakdowns (${rows.filter((b) => b.status !== "closed").length} open)`} />
        <Tab value="spares" label={`Spare parts (${spares.length})`} />
        {/* the dashboard is for Administration only (the server checks this too) */}
        {meta.me.isAdmin && <Tab value="dashboard" label="Dashboard" />}
      </Tabs>

      {tab === "breakdowns" && (
        <>
          <Box mb={1}>
            <TablePeriodFilter pf={pf} dateLabel="breakdown date" searchPlaceholder="Chamber, symptom, cause, JC, part…" />
          </Box>
          <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center" mb={1.5}>
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v) => v && setView(v)} aria-label="View">
              <ToggleButton value="list">List</ToggleButton>
              <ToggleButton value="chamber">By chamber</ToggleButton>
            </ToggleButtonGroup>
            <Box sx={{ width: { xs: "100%", sm: 300 } }}>
              <ChamberPicker label="Chamber" placeholder="All chambers" InputLabelProps={{ shrink: true }} chambers={meta.chambers} value={chamberId} onChange={pickChamber} />
            </Box>
            {view === "list" && (
            <TextField select size="small" label="Show" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 170 }}>
              <MenuItem value="active">Not closed</MenuItem>
              <MenuItem value="all">All</MenuItem>
              {Object.entries(meta.statuses).map(([k, label]) => (
                <MenuItem key={k} value={k}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            )}
            {chamber && (
              <Button size="small" onClick={() => setHistory(chamber)}>
                History of {chamber.chamber_id || chamber.chamber_name}
              </Button>
            )}
          </Stack>
          {view === "chamber" ? (
            <ByChamber rows={found} chambers={meta.chambers} chamberId={chamberId} onPick={setHistory} />
          ) : shown.length === 0 ? (
            <Typography variant="body2" color="text.secondary" py={3}>
              No breakdowns to show.
            </Typography>
          ) : (
            <TableContainer sx={{ maxHeight: 560 }}>
              <Table stickyHeader size="small" sx={{ minWidth: 900 }}>
                <TableHead>
                  <TableRow sx={{ "& th": { bgcolor: "#476f95", color: "whitesmoke", fontWeight: 700 } }}>
                    <TableCell>Chamber</TableCell>
                    <TableCell>Broke down on</TableCell>
                    <TableCell>Kind</TableCell>
                    <TableCell>What happened</TableCell>
                    <TableCell>Parts</TableCell>
                    <TableCell>Downtime</TableCell>
                    <TableCell>Status</TableCell>
                    {meta.me.canSeeCost && <TableCell />}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pageRows.map((b) => (
                    <TableRow key={b.id} hover sx={{ cursor: "pointer" }} onClick={() => startEdit(b)}>
                      <TableCell>{b.chamber_code || b.chamber_name}</TableCell>
                      <TableCell>{fmt(b.failed_at)}</TableCell>
                      <TableCell>{b.category}</TableCell>
                      <TableCell sx={{ maxWidth: 320 }}>
                        {b.symptom}
                        {b.files?.length > 0 && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            {b.files.length} document{b.files.length > 1 ? "s" : ""}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>{b.parts.map((p) => `${p.part_name} × ${p.qty}`).join(", ") || "–"}</TableCell>
                      <TableCell>{hoursText(b.downtime_hours)}</TableCell>
                      <TableCell>
                        <Chip size="small" color={STATUS_COLORS[b.status]} label={b.status_label} />
                      </TableCell>
                      {meta.me.canSeeCost && (
                        <TableCell>
                          <IconButton size="small" onClick={(e) => remove(b, e)}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          {view === "list" && pager}
        </>
      )}
      {tab === "spares" && <SparesTab spares={spares} meta={meta} onChanged={load} />}
      {tab === "dashboard" && meta.me.isAdmin && <BreakdownDashboard onExport={exportExcel} />}

      {history && !editing && (
        <ChamberHistoryDialog
          chamber={history}
          // the whole history, whatever period or search is chosen on the page
          list={breakdownsOf(history, rows, meta.chambers)}
          note={found.length < rows.length ? "All breakdowns of this chamber, also those outside the period or search chosen on the page." : ""}
          onOpen={startEdit}
          onReport={() => startNew(history.id)}
          onClose={() => setHistory(null)}
        />
      )}
      {editing && (
        <BreakdownDialog
          initial={editing}
          meta={meta}
          spares={spares}
          rows={rows}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null);
            toast.success(msg);
            load();
          }}
        />
      )}
    </Paper>
  );
}
