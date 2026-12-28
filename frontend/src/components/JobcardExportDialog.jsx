import { useEffect, useState } from "react";
import axios from "axios";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  Paper,
  Radio,
  RadioGroup,
  Typography,
} from "@mui/material";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import { toast } from "react-toastify";
import { serverBaseAddress } from "../Pages/APIPage";
import downloadExport from "../common/downloadExport";

const storeKey = (lab) => `jobcard-export-${lab}`;
const saved = (lab) => {
  try {
    return JSON.parse(localStorage.getItem(storeKey(lab))) || null;
  } catch (e) {
    return null;
  }
};

/**
 * Excel export of job cards: which job cards (the ticked ones, or all in the table) and which
 * sheets and columns. The sheets and columns are remembered on this computer.
 * lab: "ts1" | "ts2"; shownIds / tickedIds: job card ids; shownLabel: what the table shows.
 */
export default function JobcardExportDialog({ lab, shownIds, tickedIds, shownLabel, onClose }) {
  const [sheets, setSheets] = useState(null); // [{key, label, columns: [{key, label}]}]
  const [chosen, setChosen] = useState({}); // sheet key -> [column keys]
  const [rows, setRows] = useState(tickedIds.length ? "ticked" : "shown");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    axios
      .get(`${serverBaseAddress}/api/jobcards/export/options`, { params: { lab } })
      .then((r) => {
        const before = saved(lab);
        setSheets(r.data.sheets);
        setChosen(
          Object.fromEntries(
            r.data.sheets.map((s) => {
              const all = s.columns.map((c) => c.key);
              return [s.key, Array.isArray(before?.[s.key]) ? all.filter((k) => before[s.key].includes(k)) : all];
            }),
          ),
        );
      })
      .catch((e) => setError(e.response?.data?.message || "Could not load the export options"));
  }, [lab]);

  const ids = rows === "ticked" ? tickedIds : shownIds;
  const nothing = !sheets?.some((s) => chosen[s.key]?.length);
  const setSheet = (key, columns) => setChosen((c) => ({ ...c, [key]: columns }));
  const toggle = (sheet, column) => {
    const now = chosen[sheet.key];
    setSheet(sheet.key, now.includes(column) ? now.filter((k) => k !== column) : sheet.columns.map((c) => c.key).filter((k) => k === column || now.includes(k)));
  };

  const doExport = async () => {
    setBusy(true);
    try {
      await downloadExport(`${serverBaseAddress}/api/jobcards/export`, null, "Job cards.xlsx", { lab, ids, sheets: chosen });
      localStorage.setItem(storeKey(lab), JSON.stringify(chosen));
      onClose();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>Export {lab.toUpperCase()} job cards to Excel</DialogTitle>
      <DialogContent dividers sx={{ textAlign: "left" }}>
        <Typography variant="subtitle2">Which job cards</Typography>
        <RadioGroup value={rows} onChange={(e) => setRows(e.target.value)}>
          <FormControlLabel
            value="ticked"
            disabled={!tickedIds.length}
            control={<Radio size="small" />}
            label={tickedIds.length ? `The ${tickedIds.length} ticked in the table` : "Only some: tick them in the table first"}
          />
          <FormControlLabel value="shown" control={<Radio size="small" />} label={`All ${shownIds.length} in the table (${shownLabel})`} />
        </RadioGroup>
        <Typography variant="subtitle2" mt={1.5} mb={0.5}>
          What to put in the file (each block is a sheet)
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {!sheets && !error && <CircularProgress size={24} />}
        {sheets?.map((s) => {
          const n = chosen[s.key].length;
          return (
            <Paper key={s.key} variant="outlined" sx={{ p: 1, mb: 1 }}>
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={n === s.columns.length}
                    indeterminate={n > 0 && n < s.columns.length}
                    onChange={() => setSheet(s.key, n === s.columns.length ? [] : s.columns.map((c) => c.key))}
                  />
                }
                label={
                  <Box component="span" fontWeight={600}>
                    {s.label} ({n} of {s.columns.length})
                  </Box>
                }
              />
              <Grid container sx={{ pl: 2 }}>
                {s.columns.map((c) => (
                  <Grid item xs={12} sm={6} md={4} key={c.key}>
                    <FormControlLabel
                      control={<Checkbox size="small" sx={{ py: 0.25 }} checked={chosen[s.key].includes(c.key)} onChange={() => toggle(s, c.key)} />}
                      label={<Typography variant="body2">{c.label}</Typography>}
                    />
                  </Grid>
                ))}
              </Grid>
            </Paper>
          );
        })}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          onClick={doExport}
          disabled={busy || nothing || !ids.length}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <FileDownloadIcon />}
        >
          Export {ids.length} job card{ids.length === 1 ? "" : "s"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
