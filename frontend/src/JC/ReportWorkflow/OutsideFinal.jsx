import { useEffect, useState } from "react";
import axios from "axios";
import dayjs from "dayjs";
import { Alert, Box, Button, Collapse, FormControlLabel, Grid, MenuItem, Paper, Radio, RadioGroup, Stack, TextField, Typography } from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { toast } from "react-toastify";
import { serverBaseAddress } from "../../Pages/APIPage";
import { errorText, issueOutsideFinal } from "./reportWorkflow";

const SLOTS = [
  ["prepared", "Prepared by"],
  ["reviewed", "Reviewed by"],
  ["authorized", "Authorized signature"],
];

const sizeText = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);

function FilePick({ label, accept, file, onPick, required }) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
      <Button size="small" variant={file ? "outlined" : required ? "contained" : "outlined"} component="label" startIcon={<UploadFileIcon />} sx={{ whiteSpace: "nowrap" }}>
        {file ? `Change ${label}` : `Choose ${label}`}
        <input
          hidden
          type="file"
          accept={accept}
          onChange={(e) => {
            onPick(e.target.files?.[0] || null);
            e.target.value = "";
          }}
        />
      </Button>
      <Typography variant="body2" color={file ? "text.primary" : "text.secondary"} sx={{ wordBreak: "break-all" }}>
        {file ? `${file.name} (${sizeText(file.size)})` : required ? "Needed" : "Optional - kept with the issue"}
      </Typography>
    </Stack>
  );
}

/**
 * A final report made outside Lab Bee (in Word, by hand, or started before Lab Bee): its final
 * PDF, and its final Word if there is one, uploaded with the numbers printed on it. Lab Bee issues
 * the PDF as it is: customer link and QR code, report register, history. The review and customer
 * steps aren't asked for here (the note says how they were done); Accounts' OK and the report
 * checks are still needed.
 *
 * @param {object} props.report - the report (or a test still "to prepare")
 * @param {object} props.me - what this user may do
 * @param {boolean} props.released - Accounts marked the job card OK
 */
export default function OutsideFinal({ report, me, released, onDone }) {
  const [open, setOpen] = useState(false);
  const [pdf, setPdf] = useState(null);
  const [word, setWord] = useState(null);
  const [reportNumber, setReportNumber] = useState(report.reportNumber || "");
  const [reportType, setReportType] = useState(report.reportType || "");
  const [ulrNumber, setUlrNumber] = useState(report.ulrNumber || "");
  const [issueDate, setIssueDate] = useState(dayjs().format("YYYY-MM-DD"));
  const [note, setNote] = useState("");
  const [people, setPeople] = useState([]);
  const [signers, setSigners] = useState({});
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!open || people.length) return undefined;
    let live = true;
    axios
      .get(`${serverBaseAddress}/api/ts1/report-signatories`)
      .then((r) => {
        if (!live) return;
        const active = (r.data.signatories || []).filter((p) => p.isActive);
        setPeople(active);
        const shown = r.data.shown || {};
        setSigners(Object.fromEntries(SLOTS.map(([slot]) => [slot, active.find((p) => p.id === shown[slot])?.id || ""])));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, people.length]);

  const isAdmin = !!me?.isAdmin;
  const openChecks = (report.checks || []).filter((c) => c.required && !c.done);
  const blocked = !isAdmin && (!released || openChecks.length > 0);
  const missing = {
    pdf: !pdf,
    reportNumber: !reportNumber.trim(),
    reportType: !reportType,
    ulrNumber: reportType === "NABL" && !ulrNumber.trim(),
    issueDate: !issueDate,
    note: !note.trim(),
  };

  const send = async () => {
    setTried(true);
    if (Object.values(missing).some(Boolean)) {
      toast.warning("Fill in what is marked");
      return;
    }
    setBusy(true);
    try {
      const r = await issueOutsideFinal(report.testDetailId, {
        pdf,
        word,
        reportNumber: reportNumber.trim(),
        reportType,
        ulrNumber: reportType === "NABL" ? ulrNumber.trim() : undefined,
        issueDate,
        note: note.trim(),
        signers,
        testIds: report.testIds || [report.testDetailId],
        testName: report.testName || undefined,
      });
      toast.success(`Final issued (issue ${r.version}). The customer link and its QR code are ready.`, { autoClose: 7000 });
      setOpen(false);
      onDone?.();
    } catch (err) {
      toast.error(errorText(err), { autoClose: 10000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper variant="outlined" sx={{ p: 1.5, my: 1.5, borderStyle: "dashed" }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="subtitle2">Report made outside Lab Bee?</Typography>
          <Typography variant="caption" color="text.secondary">
            Upload its final PDF (and final Word, if any): Lab Bee issues it as it is, with the customer link and QR code.
          </Typography>
        </Box>
        <Button size="small" variant={open ? "text" : "outlined"} onClick={() => setOpen(!open)}>
          {open ? "Close" : "Upload the final made outside"}
        </Button>
      </Stack>
      <Collapse in={open} unmountOnExit>
        <Box sx={{ mt: 1.5 }}>
          <Alert severity="info" sx={{ mb: 1.5 }}>
            For a report prepared, reviewed and approved outside Lab Bee. Lab Bee does not change the files and does not ask for the review or
            the customer's approval here: say below how they were done (kept in the report's history). Accounts' OK
            {(report.checks || []).some((c) => c.required) ? " and the report checks marked “Needed for the final”" : ""} are still needed.
            Type the numbers exactly as printed on the report.
          </Alert>
          {!isAdmin && !released && (
            <Alert severity="warning" sx={{ mb: 1.5 }}>
              Accounts haven't marked this job card OK for the final report yet (payment / PO check).
            </Alert>
          )}
          {!isAdmin && openChecks.length > 0 && (
            <Alert severity="warning" sx={{ mb: 1.5 }}>
              Tick these report checks first: {openChecks.map((c) => c.label).join("; ")}
            </Alert>
          )}
          <Stack spacing={1} sx={{ mb: 1.5 }}>
            <FilePick label="the final PDF" accept=".pdf,application/pdf" file={pdf} onPick={setPdf} required />
            {tried && missing.pdf && (
              <Typography variant="caption" color="error">
                The final PDF is needed: it is what the customer link opens.
              </Typography>
            )}
            <FilePick label="the final Word" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" file={word} onPick={setWord} />
          </Stack>
          <RadioGroup row value={reportType} onChange={(e) => setReportType(e.target.value)}>
            <FormControlLabel value="NABL" control={<Radio size="small" />} label="NABL" />
            <FormControlLabel value="NON-NABL" control={<Radio size="small" />} label="NON-NABL" />
            {tried && missing.reportType && (
              <Typography variant="caption" color="error" sx={{ alignSelf: "center" }}>
                Pick the report type
              </Typography>
            )}
          </RadioGroup>
          <Grid container spacing={1.5} sx={{ mt: 0 }}>
            <Grid item xs={12} sm={reportType === "NABL" ? 4 : 6}>
              <TextField
                fullWidth
                size="small"
                required
                label="Report number"
                value={reportNumber}
                onChange={(e) => setReportNumber(e.target.value)}
                error={tried && missing.reportNumber}
              />
            </Grid>
            {reportType === "NABL" && (
              <Grid item xs={12} sm={4}>
                <TextField
                  fullWidth
                  size="small"
                  required
                  label="ULR number"
                  value={ulrNumber}
                  onChange={(e) => setUlrNumber(e.target.value)}
                  error={tried && missing.ulrNumber}
                />
              </Grid>
            )}
            <Grid item xs={12} sm={reportType === "NABL" ? 4 : 6}>
              <TextField
                fullWidth
                size="small"
                required
                type="date"
                label="Issue date (as printed)"
                InputLabelProps={{ shrink: true }}
                inputProps={{ max: dayjs().format("YYYY-MM-DD") }}
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                error={tried && missing.issueDate}
              />
            </Grid>
            {SLOTS.map(([slot, label]) => (
              <Grid item xs={12} sm={4} key={slot}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label={`${label} (optional)`}
                  value={signers[slot] || ""}
                  onChange={(e) => setSigners({ ...signers, [slot]: e.target.value })}
                >
                  <MenuItem value="">Not recorded</MenuItem>
                  {people.map((x) => (
                    <MenuItem key={x.id} value={x.id}>
                      {x.name}
                      {x.designation ? ` (${x.designation})` : ""}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
            ))}
            <Grid item xs={12}>
              <TextField
                fullWidth
                multiline
                minRows={2}
                size="small"
                required
                label="How was it prepared and checked?"
                placeholder="e.g. Prepared in Word by the reports team, reviewed by the Quality Engineer on 20-12, customer approved the draft by email on 21-12"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                error={tried && missing.note}
                helperText="Kept in the report's history"
              />
            </Grid>
          </Grid>
          <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
            <Button size="small" variant="contained" color="success" disabled={busy || blocked} onClick={send}>
              {busy ? "Issuing..." : "Issue this final"}
            </Button>
            <Button size="small" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </Stack>
          {isAdmin && (!released || openChecks.length > 0) && (
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
              As Admin you can issue it before Accounts' OK and the checks.
            </Typography>
          )}
        </Box>
      </Collapse>
    </Paper>
  );
}
