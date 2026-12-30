import { useRef, useState } from "react";
import axios from "axios";
import dayjs from "dayjs";
import { Alert, Box, Button, Chip, CircularProgress, IconButton, Link, Stack, Tooltip, Typography } from "@mui/material";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import DeleteIcon from "@mui/icons-material/Delete";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import { serverBaseAddress } from "../../Pages/APIPage";

const API = `${serverBaseAddress}/api/ts1/breakdown-files`;
const errorOf = (e, fallback) => e.response?.data?.error || fallback;
const LABELS = {
  chamber_id: "Chamber",
  failed_at: "Broke down on",
  category: "Kind of failure",
  symptom: "What happened",
  root_cause: "Root cause",
  action_taken: "Action taken",
  repaired_at: "Repaired on",
  vendor: "Vendor / service engineer",
  labour_cost: "Labour / service cost",
};
const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

/**
 * Puts what the AI read into the form: empty fields are filled, parts are added. A field that
 * already says something else is kept and comes back in `differ`.
 */
export function applyReading(form, reading) {
  const next = { ...form, parts: [...form.parts] };
  const filled = [];
  const differ = [];
  for (const [key, value] of Object.entries(reading.fields)) {
    const empty = form[key] === "" || form[key] == null || (key === "failed_at" && form.failed_at_default);
    if (empty) {
      next[key] = value;
      filled.push(key);
    } else if (key === "labour_cost" ? Number(form[key]) !== Number(value) : !same(form[key], value)) {
      differ.push({ key, value });
    }
  }
  if (filled.includes("failed_at")) next.failed_at_default = false;
  let added = 0;
  for (const part of reading.parts) {
    const at = next.parts.findIndex((p) => (part.part_no && same(p.part_no, part.part_no)) || (same(p.part_name, part.part_name) && (!p.part_no || !part.part_no)));
    if (at < 0) {
      next.parts.push({ ...part, from_ai: true });
      added += 1;
    } else {
      // already on the form: only its blanks
      const old = next.parts[at];
      const blanks = Object.fromEntries(["part_no", "make", "vendor", "unit_cost"].filter((k) => (old[k] === "" || old[k] == null) && part[k]).map((k) => [k, part[k]]));
      if (Object.keys(blanks).length) next.parts[at] = { ...old, ...blanks, from_ai: true };
    }
  }
  return { next, filled, differ, added };
}

/** Service reports, invoices... of the breakdown, and filling in the form from them */
export default function BreakdownDocuments({ files, setFiles, form, setForm, setFilled, chambers, onUploaded }) {
  const input = useRef(null);
  const latest = useRef(form); // the reading takes a while: apply it to the form as it is then
  latest.current = form;
  const [uploading, setUploading] = useState(false);
  const [reading, setReading] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const show = (key, value) => {
    if (key === "chamber_id") {
      const c = chambers.find((x) => x.id === value);
      return c ? c.chamber_id || c.chamber_name : value;
    }
    return /_at$/.test(key) ? dayjs(value).format("DD MMM YYYY, HH:mm") : key === "labour_cost" ? `₹${value}` : value;
  };

  const read = async (file) => {
    setReading(file.name);
    setError("");
    try {
      const { data } = await axios.post(`${API}/${file.id}/read`);
      const { next, filled, differ, added } = applyReading(latest.current, data);
      latest.current = next;
      setForm(next);
      setFilled((s) => new Set([...s, ...filled]));
      setResult({ name: file.name, filled, differ, added, notes: data.notes });
    } catch (e) {
      setError(`${file.name}: ${errorOf(e, "the AI could not read it")}`);
    } finally {
      setReading("");
    }
  };

  const upload = async (e) => {
    const chosen = [...e.target.files];
    e.target.value = "";
    if (!chosen.length) return;
    setUploading(true);
    setError("");
    setResult(null);
    let saved = [];
    try {
      const body = new FormData();
      chosen.forEach((f) => body.append("files", f));
      saved = (await axios.post(API, body)).data;
      setFiles((list) => [...list, ...saved]);
      onUploaded(saved.map((f) => f.id));
    } catch (err) {
      setError(errorOf(err, "Could not upload the document"));
    } finally {
      setUploading(false);
    }
    for (const f of saved.filter((x) => x.readable)) await read(f);
    const kept = saved.filter((x) => !x.readable);
    if (kept.length) setError(`${kept.map((x) => x.name).join(", ")}: kept with the breakdown, but the AI can't read pictures or old Office files. Fill in the form yourself.`);
  };

  const remove = async (file) => {
    if (!window.confirm(`Delete ${file.name}? This can't be undone.`)) return;
    try {
      await axios.delete(`${API}/${file.id}`);
      setFiles((list) => list.filter((f) => f.id !== file.id));
    } catch (e) {
      setError(errorOf(e, "Could not delete the document"));
    }
  };

  const takeValue = ({ key, value }) => {
    setForm({ ...latest.current, [key]: value });
    setFilled((s) => new Set([...s, key]));
    setResult((r) => ({ ...r, differ: r.differ.filter((d) => d.key !== key) }));
  };

  const busy = uploading || !!reading;
  return (
    <Box sx={{ border: "1px dashed #90a4b8", borderRadius: 1, p: 1.5, mb: 2, bgcolor: "#f7fafd", textAlign: "left" }}>
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
        <Box flex={1} minWidth={240}>
          <Typography fontWeight={700} color="#003366">
            Service report or invoice
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Upload it and the lab&apos;s own AI fills in the form. Check the fields before you save. PDF, Word, Excel and text are read; photos and scans are only kept.
          </Typography>
        </Box>
        <input ref={input} type="file" hidden multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.doc,.xlsx,.xls,.txt,.csv" onChange={upload} data-testid="breakdown-files" />
        <Button variant="outlined" startIcon={busy ? <CircularProgress size={16} /> : <UploadFileIcon />} disabled={busy} onClick={() => input.current.click()}>
          {uploading ? "Uploading…" : "Upload document"}
        </Button>
      </Stack>

      {files.length > 0 && (
        <Stack gap={0.5} mt={1}>
          {files.map((f) => (
            <Stack key={f.id} direction="row" alignItems="center" gap={1} flexWrap="wrap">
              {f.can_open ? (
                <Link href={`${API}/${f.id}`} target="_blank" rel="noopener noreferrer" variant="body2" sx={{ wordBreak: "break-word" }}>
                  {f.name}
                </Link>
              ) : (
                <Tooltip title="It can show costs: only Administration, the Lab Manager and the person who uploaded it can open it">
                  <Typography variant="body2" color="text.secondary">
                    {f.name}
                  </Typography>
                </Tooltip>
              )}
              <Typography variant="caption" color="text.secondary">
                {f.by}, {dayjs(f.at).format("DD MMM YY")}
              </Typography>
              {f.can_open && f.readable && (
                <Button size="small" startIcon={<AutoAwesomeIcon />} disabled={busy} onClick={() => read(f)}>
                  Fill in the form from it
                </Button>
              )}
              {f.can_open && (
                <IconButton size="small" aria-label={`Delete ${f.name}`} disabled={busy} onClick={() => remove(f)}>
                  <DeleteIcon fontSize="small" />
                </IconButton>
              )}
            </Stack>
          ))}
        </Stack>
      )}

      {reading && (
        <Alert severity="info" icon={<CircularProgress size={18} />} sx={{ mt: 1 }}>
          The AI is reading {reading}. This can take a minute; you can go on filling in the form.
        </Alert>
      )}
      {error && (
        <Alert severity="warning" sx={{ mt: 1 }} onClose={() => setError("")}>
          {error}
        </Alert>
      )}
      {result && !reading && (
        <Alert severity={result.filled.length || result.added ? "success" : "info"} sx={{ mt: 1, "& .MuiAlert-message": { width: "100%" } }} onClose={() => setResult(null)}>
          {result.filled.length || result.added ? (
            <>
              Filled in from {result.name}: {[...result.filled.map((k) => LABELS[k]), result.added && `${result.added} part${result.added > 1 ? "s" : ""}`].filter(Boolean).join(", ")}. Please check them.
            </>
          ) : (
            `Nothing new to fill in from ${result.name}.`
          )}
          {result.differ.map((d) => (
            <Stack key={d.key} direction="row" alignItems="center" gap={1} flexWrap="wrap" mt={0.5}>
              <Chip size="small" color="warning" label={LABELS[d.key]} />
              <Typography variant="body2" sx={{ flex: "1 1 200px" }}>
                The document says: {show(d.key, d.value)}
              </Typography>
              <Button size="small" onClick={() => takeValue(d)}>
                Use this
              </Button>
            </Stack>
          ))}
          {result.notes.length > 0 && (
            <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
              {result.notes.map((n) => (
                <Typography component="li" variant="body2" key={n}>
                  {n}
                </Typography>
              ))}
            </Box>
          )}
        </Alert>
      )}
    </Box>
  );
}
