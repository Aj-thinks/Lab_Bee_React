import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Link as RouterLink, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControlLabel,
  Grid,
  IconButton,
  LinearProgress,
  Link,
  Paper,
  Radio,
  RadioGroup,
  Stack,
  Switch,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import DeleteIcon from "@mui/icons-material/Delete";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import SendIcon from "@mui/icons-material/Send";
import { serverBaseAddress } from "../Pages/APIPage";
import { formatDateTime } from "./rfqInboxHelpers";

const API = `${serverBaseAddress}/api/enquiry-automation`;
const errorOf = (err, fallback) => err.response?.data?.error || fallback;
const mb = (bytes) => `${(Number(bytes || 0) / 1048576).toFixed(1)} MB`;

const MODES = [
  { value: "off", label: "Off", help: "No thank-you emails." },
  {
    value: "approve",
    label: "Ask before sending",
    help: "Lab Bee prepares each thank-you. A person checks it in the Thank-you list and clicks Send. Use this for the first 2 weeks.",
  },
  { value: "auto", label: "Send automatically", help: "Sent a few minutes after the enquiry arrives, with no one clicking." },
];

const STATUS = {
  waiting: { label: "Waiting", color: "warning" },
  sent: { label: "Sent", color: "success" },
  skipped: { label: "Not sent", color: "default" },
  failed: { label: "Failed", color: "error" },
};

const THANK_YOU_KEYS = ["thank_you_mode", "thank_you_text", "brochure_text", "brochure_months", "daily_limit", "max_age_hours", "test_addresses"];
const READING_KEYS = ["intake_enabled", "intake_interval_min", "first_lookback_h", "internal_domains", "restricted_domains", "restricted_keywords", "confidential_auto_ai"];
// Words in braces that Lab Bee doesn't fill in, e.g. a real name typed as "{Anil}"
const unknownWords = (text) => (String(text || "").match(/\{[^{}\n]*\}/g) || []).filter((w) => !["{name}", "{subject}", "{brochure}"].includes(w));
const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, obj[k]]));

// ---------------------------------------------------------------------------

function Preview({ form }) {
  const [preview, setPreview] = useState(null);
  const timer = useRef(null);
  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      axios
        .post(`${API}/thank-you/preview`, { thank_you_text: form.thank_you_text, brochure_text: form.brochure_text })
        .then((res) => setPreview(res.data))
        .catch(() => {});
    }, 400);
    return () => clearTimeout(timer.current);
  }, [form.thank_you_text, form.brochure_text]);

  if (!preview) return null;
  return (
    <Grid container spacing={1.5}>
      {[
        ["New customer (with brochures)", preview.newCustomer],
        ["Known customer", preview.knownCustomer],
      ].map(([title, p]) => (
        <Grid item xs={12} md={6} key={title}>
          <Typography variant="caption" color="text.secondary" fontWeight={700}>
            {title}
          </Typography>
          <Paper variant="outlined" sx={{ p: 1.5, fontFamily: "Calibri, Arial, sans-serif", fontSize: 14, "& p": { mt: 0, mb: 1 } }}>
            <div dangerouslySetInnerHTML={{ __html: p.html }} />
          </Paper>
        </Grid>
      ))}
    </Grid>
  );
}

function Brochures({ data, onChange }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);

  const run = (promise, done) => {
    setBusy(true);
    promise
      .then((res) => {
        onChange(res.data);
        if (done) toast.success(done);
      })
      .catch((err) => toast.error(errorOf(err, "Could not change the brochures")))
      .finally(() => setBusy(false));
  };

  const uploadFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    run(axios.post(`${API}/files`, body), "Brochure added");
  };

  const openFile = (f) =>
    axios
      .get(`${API}/files/${f.id}/download`, { responseType: "blob" })
      .then((res) => window.open(URL.createObjectURL(res.data), "_blank"))
      .catch(() => toast.error("Could not open the file"));

  const used = Math.min(100, (data.activeBytes / data.maxBytes) * 100);
  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={1} mb={1}>
        <Typography fontWeight={700}>Brochures</Typography>
        <Typography variant="body2" color="text.secondary">
          attached for new customers only
        </Typography>
      </Stack>
      {data.files.length ? (
        <Table size="small" sx={{ mb: 1 }}>
          <TableBody>
            {data.files.map((f) => (
              <TableRow key={f.id}>
                <TableCell sx={{ pl: 0 }}>
                  <Link component="button" variant="body2" onClick={() => openFile(f)}>
                    {f.file_name}
                  </Link>
                </TableCell>
                <TableCell>{mb(f.size)}</TableCell>
                <TableCell>
                  <FormControlLabel
                    control={<Switch size="small" checked={!!f.active} disabled={busy} onChange={(e) => run(axios.patch(`${API}/files/${f.id}`, { active: e.target.checked }))} />}
                    label={f.active ? "Attached" : "Not attached"}
                  />
                </TableCell>
                <TableCell align="right">
                  <Tooltip title="Delete">
                    <IconButton
                      size="small"
                      disabled={busy}
                      onClick={() => window.confirm(`Delete ${f.file_name}?`) && run(axios.delete(`${API}/files/${f.id}`), "Deleted")}
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <Alert severity="info" sx={{ mb: 1 }}>
          No brochure yet. New customers get the text only until you add one.
        </Alert>
      )}
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "center" }}>
        <Button variant="outlined" startIcon={<UploadFileIcon />} disabled={busy} onClick={() => input.current?.click()}>
          Add brochure (PDF, JPG, PNG)
        </Button>
        <Box sx={{ flex: 1, maxWidth: 320 }}>
          <LinearProgress variant="determinate" value={used} color={used > 90 ? "warning" : "primary"} />
          <Typography variant="caption" color="text.secondary">
            {mb(data.activeBytes)} of {mb(data.maxBytes)} used. Larger brochures: put a website link in the text instead.
          </Typography>
        </Box>
      </Stack>
      <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={uploadFile} />
    </Box>
  );
}

function ThankYouTab({ page, form, set, save, saving, dirty, reload }) {
  const [testing, setTesting] = useState(false);
  const split = (v) => String(v || "").toLowerCase().split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  const staffDomains = split(form.internal_domains);
  const staffTests = split(form.test_addresses).filter((a) => staffDomains.includes(a.split("@")[1]));
  const sendTest = () => {
    if (dirty) return toast.info("Save the changes first: the test uses the saved text.");
    setTesting(true);
    axios
      .post(`${API}/thank-you/test`)
      .then((res) => toast.success(`Test sent to ${res.data.to}. Check the inboxes.`))
      .catch((err) => toast.error(errorOf(err, "The test could not be sent")))
      .finally(() => setTesting(false));
  };

  return (
    <Stack spacing={2}>
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Typography fontWeight={700} gutterBottom>
          When a new enquiry arrives
        </Typography>
        <RadioGroup value={form.thank_you_mode} onChange={(e) => set("thank_you_mode", e.target.value)}>
          {MODES.map((m) => (
            <FormControlLabel
              key={m.value}
              value={m.value}
              control={<Radio size="small" />}
              sx={{ alignItems: "flex-start", mb: 0.5, "& .MuiRadio-root": { pt: 0.25 } }}
              label={
                <Box>
                  <Typography fontWeight={600}>{m.label}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {m.help}
                  </Typography>
                </Box>
              }
            />
          ))}
        </RadioGroup>
        <Typography variant="body2" color="text.secondary" mt={1}>
          Only new enquiries written to {page.mailbox || "the mailbox"} get a thank-you, once. Not: follow-ups, POs, tender portals, newsletters,
          automatic replies, mails from restricted customers (HAL, BEL, DRDO and the domains you add under Email reading), mails where the mailbox is only in Cc, and threads a staff member has already answered.
          Each reason is shown in the Thank-you list.
        </Typography>
      </Paper>

      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Typography fontWeight={700} gutterBottom>
          Text
        </Typography>
        <TextField
          label="Thank-you email"
          multiline
          minRows={8}
          fullWidth
          value={form.thank_you_text}
          onChange={(e) => set("thank_you_text", e.target.value)}
          error={unknownWords(form.thank_you_text).length > 0}
          helperText={
            unknownWords(form.thank_you_text).length > 0
              ? `Every customer would see ${unknownWords(form.thank_you_text).join(", ")} as written. Use {name} where the customer's name goes.`
              : "{name} = the sender's name (or Sir/Madam), {subject} = their subject, {brochure} = the paragraph below, only for new customers"
          }
        />
        <TextField
          label="Paragraph for new customers ({brochure})"
          multiline
          minRows={3}
          fullWidth
          sx={{ mt: 2 }}
          value={form.brochure_text}
          onChange={(e) => set("brochure_text", e.target.value)}
          helperText={`A new customer: no email, enquiry, quotation or reply with them in the last ${form.brochure_months} months`}
        />
        <Box mt={2}>
          <Preview form={form} />
        </Box>
      </Paper>

      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Brochures data={page} onChange={(files) => reload(files)} />
      </Paper>

      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Typography fontWeight={700} gutterBottom>
          Limits
        </Typography>
        <Grid container spacing={1.5}>
          <Grid item xs={12} sm={4}>
            <TextField
              size="small"
              fullWidth
              type="number"
              label="New customer: no contact for (months)"
              value={form.brochure_months}
              onChange={(e) => set("brochure_months", e.target.value)}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              size="small"
              fullWidth
              type="number"
              label="At most per day"
              value={form.daily_limit}
              onChange={(e) => set("daily_limit", e.target.value)}
              helperText="A safety stop. Extra ones wait in the list."
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              size="small"
              fullWidth
              type="number"
              label="Only for mails younger than (hours)"
              value={form.max_age_hours}
              onChange={(e) => set("max_age_hours", e.target.value)}
            />
          </Grid>
          <Grid item xs={12}>
            <TextField
              size="small"
              fullWidth
              label="Testing: only these addresses (leave empty for everyone)"
              value={form.test_addresses}
              onChange={(e) => set("test_addresses", e.target.value)}
              error={staffTests.length > 0}
              helperText={
                staffTests.length
                  ? `${staffTests.join(", ")}: enquiries from a staff domain are never treated as customer enquiries. Use an outside address such as Gmail.`
                  : "Comma separated, outside addresses such as your own Gmail. While filled in, only enquiries sent FROM these addresses get a thank-you."
              }
            />
          </Grid>
        </Grid>
      </Paper>

      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
        <Button variant="contained" disabled={!dirty || saving} onClick={() => save(THANK_YOU_KEYS)}>
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button variant="outlined" startIcon={testing ? <CircularProgress size={16} /> : <SendIcon />} disabled={testing} onClick={sendTest}>
          Send a test
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        The test goes to you and to the addresses in the test list. It only shows how the email looks: it creates no enquiry.
      </Typography>
    </Stack>
  );
}

function ListTab({ onCounts }) {
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(() => {
    axios
      .get(`${API}/thank-you`, { params: status ? { status } : {} })
      .then((res) => setRows(res.data))
      .catch((err) => toast.error(errorOf(err, "Could not load the list")));
  }, [status]);
  useEffect(load, [load]);

  const act = (row, action) => {
    setBusy(row.id);
    axios
      .post(`${API}/thank-you/${row.id}/${action}`)
      .then(() => toast.success(action === "send" ? `Sent to ${row.to_address}` : "Marked as not sent"))
      .catch((err) => toast.error(errorOf(err, "That did not work")))
      .finally(() => {
        setBusy(null);
        load();
        onCounts();
      });
  };

  return (
    <Box>
      <Stack direction="row" spacing={1} mb={1.5} flexWrap="wrap" useFlexGap>
        {[["", "All"], ["waiting", "Waiting"], ["sent", "Sent"], ["skipped", "Not sent"], ["failed", "Failed"]].map(([v, l]) => (
          <Chip key={v} label={l} color={status === v ? "primary" : "default"} variant={status === v ? "filled" : "outlined"} onClick={() => setStatus(v)} />
        ))}
      </Stack>
      {!rows ? (
        <CircularProgress size={24} />
      ) : !rows.length ? (
        <Alert severity="info">Nothing here yet. New enquiries appear after the thank-you is switched on.</Alert>
      ) : (
        <TableContainer sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ minWidth: 760 }}>
            <TableHead>
              <TableRow>
                <TableCell>Received</TableCell>
                <TableCell>From / subject</TableCell>
                <TableCell>Enquiry</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Why</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} hover>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>{formatDateTime(r.received_at)}</TableCell>
                  <TableCell sx={{ maxWidth: 320 }}>
                    <Typography variant="body2" fontWeight={600} noWrap>
                      {r.to_name || r.to_address}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" display="block" noWrap>
                      {r.to_address} · {r.subject}
                    </Typography>
                  </TableCell>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>
                    {r.request_id ? (
                      <Link component={RouterLink} to={`/rfq_inbox?open=${r.request_id}`}>
                        {r.rfq_number || `#${r.request_id}`}
                      </Link>
                    ) : (
                      "–"
                    )}
                  </TableCell>
                  <TableCell>
                    <Chip size="small" label={STATUS[r.status]?.label || r.status} color={STATUS[r.status]?.color || "default"} />
                    {r.status !== "skipped" && r.with_brochures ? (
                      <Typography variant="caption" display="block" color="text.secondary">
                        + brochures
                      </Typography>
                    ) : null}
                  </TableCell>
                  <TableCell sx={{ maxWidth: 280 }}>
                    <Typography variant="body2">
                      {r.status === "failed"
                        ? r.error
                        : r.status === "sent"
                          ? `${formatDateTime(r.done_at)}${r.sent_by_name ? ` by ${r.sent_by_name}` : " automatically"}`
                          : r.reason || (r.with_brochures ? "New customer" : r.brochure_reason ? `Known customer: ${r.brochure_reason}` : "")}
                    </Typography>
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    {["waiting", "failed"].includes(r.status) && (
                      <>
                        <Button size="small" variant="contained" disabled={busy === r.id} onClick={() => act(r, "send")}>
                          Send
                        </Button>
                        <Button size="small" disabled={busy === r.id} onClick={() => act(r, "skip")} sx={{ ml: 0.5 }}>
                          Don't send
                        </Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  );
}

function ReadingTab({ page, form, set, save, saving, dirty }) {
  const run = page.lastRun;
  return (
    <Stack spacing={2}>
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <FormControlLabel
          control={<Switch checked={!!form.intake_enabled} onChange={(e) => set("intake_enabled", e.target.checked)} />}
          label={<Typography fontWeight={700}>Read {page.mailbox || "the mailbox"} automatically</Typography>}
        />
        <Typography variant="body2" color="text.secondary" mb={1.5}>
          {run
            ? `Last check: ${formatDateTime(run.started_at)} (${run.status}${run.mails_seen != null ? `, ${run.mails_seen} mail(s) seen` : ""})${run.error ? ` – ${run.error}` : ""}`
            : "Not checked yet."}
        </Typography>
        <Grid container spacing={1.5}>
          <Grid item xs={12} sm={4}>
            <TextField size="small" fullWidth type="number" label="Check every (minutes)" value={form.intake_interval_min} onChange={(e) => set("intake_interval_min", e.target.value)} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              size="small"
              fullWidth
              type="number"
              label="First check looks back (hours)"
              value={form.first_lookback_h}
              onChange={(e) => set("first_lookback_h", e.target.value)}
              helperText="Only for the very first check of a mailbox"
            />
          </Grid>
        </Grid>
      </Paper>
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Typography fontWeight={700} gutterBottom>
          Who is who
        </Typography>
        <Stack spacing={2}>
          <TextField
            size="small"
            fullWidth
            label="Staff email domains"
            value={form.internal_domains}
            onChange={(e) => set("internal_domains", e.target.value)}
            helperText="Mail from these domains is staff mail, never thanked. Requests staff forward or write to the mailbox are read; their replies (Re:) are not"
          />
          <TextField
            size="small"
            fullWidth
            label="Extra confidential domains"
            value={form.restricted_domains}
            onChange={(e) => set("restricted_domains", e.target.value)}
            helperText="Added to the built-in list (HAL, BEL, DRDO, ISRO …). Mail mentioning them counts as confidential."
          />
          <TextField
            size="small"
            fullWidth
            label="Extra confidential words"
            value={form.restricted_keywords}
            onChange={(e) => set("restricted_keywords", e.target.value)}
            helperText="Comma separated, e.g. a project or customer name"
          />
        </Stack>
      </Paper>
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <FormControlLabel
          control={
            <Switch
              checked={!!form.confidential_auto_ai && page.localAi}
              disabled={!page.localAi}
              onChange={(e) => set("confidential_auto_ai", e.target.checked)}
            />
          }
          label={<Typography fontWeight={700}>Read confidential emails with the lab&apos;s own AI automatically</Typography>}
        />
        <Typography variant="body2" color="text.secondary">
          {!page.localAi
            ? "Not available: this server does not use the lab's own AI."
            : form.confidential_auto_ai
              ? "On: new confidential emails are read like any other. They stay marked Confidential, and the text stays on the lab's own computers. Mails with [NO AI] in the subject still wait for staff."
              : "Off: confidential emails wait until a person clicks \"Send to AI\" or \"Handle manually\" in the enquiry."}
        </Typography>
        <Typography variant="body2" color="text.secondary" mt={0.5}>
          Switch it on only if your agreements with these customers allow it. It applies to emails read from now on; enquiries already waiting still need the click.
        </Typography>
      </Paper>
      <Box>
        <Button variant="contained" disabled={!dirty || saving} onClick={() => save(READING_KEYS)}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </Box>
    </Stack>
  );
}

/**
 * Enquiry Automation (Administration): the thank-you email to new enquiries and the
 * reading of the enquiry mailbox. Replaces the old .env settings.
 */
export default function EnquiryAutomation() {
  const [params, setParams] = useSearchParams();
  const tab = ["thank_you", "list", "reading"].includes(params.get("tab")) ? params.get("tab") : "thank_you";
  const [page, setPage] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    axios
      .get(API)
      .then((res) => {
        setPage(res.data);
        setForm((f) => f || res.data.settings);
      })
      .catch((err) => toast.error(errorOf(err, "Could not load the settings")));
  }, []);
  useEffect(load, [load]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const dirtyOf = (keys) => !!page && !!form && keys.some((k) => String(form[k] ?? "") !== String(page.settings[k] ?? ""));
  const save = (keys) => {
    setSaving(true);
    axios
      .put(`${API}/settings`, pick(form, keys))
      .then((res) => {
        toast.success("Saved");
        setPage((p) => ({ ...p, settings: res.data.settings }));
        setForm((f) => ({ ...f, ...pick(res.data.settings, keys) }));
      })
      .catch((err) => toast.error(errorOf(err, "Could not save")))
      .finally(() => setSaving(false));
  };

  const waiting = page?.counts?.waiting || 0;
  const tabs = useMemo(
    () => [
      { id: "thank_you", label: "Thank-you email" },
      { id: "list", label: waiting ? `Thank-you list (${waiting} waiting)` : "Thank-you list" },
      { id: "reading", label: "Email reading" },
    ],
    [waiting],
  );

  if (!page || !form) return <CircularProgress size={28} sx={{ m: 3 }} />;

  return (
    <Box sx={{ minWidth: 0, px: { xs: 0.5, sm: 0 }, maxWidth: 1100 }}>
      <Typography fontWeight={700} color="#003366" sx={{ fontSize: { xs: "1.25rem", sm: "1.5rem" } }}>
        Enquiry Automation
      </Typography>
      <Typography variant="body2" color="text.secondary" mb={1}>
        The thank-you email to new enquiries, and how the enquiry mailbox is read. Administration only.
      </Typography>
      {!page.sendAllowed && form.thank_you_mode !== "off" && (
        <Alert severity="info" sx={{ mb: 1 }}>
          This server does not send emails (MAILBOX_SEND_ALLOWED is not set), so it prepares no thank-you emails. Only the live server sends them.
          "Send a test" still works here.
        </Alert>
      )}
      <Tabs value={tab} onChange={(e, v) => setParams({ tab: v })} variant="scrollable" sx={{ mb: 1.5 }}>
        {tabs.map((t) => (
          <Tab key={t.id} value={t.id} label={t.label} />
        ))}
      </Tabs>
      {tab === "thank_you" && (
        <ThankYouTab
          page={page}
          form={form}
          set={set}
          save={save}
          saving={saving}
          dirty={dirtyOf(THANK_YOU_KEYS)}
          reload={(files) => setPage((p) => ({ ...p, ...files }))}
        />
      )}
      {tab === "list" && <ListTab onCounts={load} />}
      {tab === "reading" && <ReadingTab page={page} form={form} set={set} save={save} saving={saving} dirty={dirtyOf(READING_KEYS)} />}
    </Box>
  );
}
