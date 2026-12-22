import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import DeleteIcon from "@mui/icons-material/Delete";
import DescriptionIcon from "@mui/icons-material/Description";
import TableChartIcon from "@mui/icons-material/TableChart";
import AttachFileIcon from "@mui/icons-material/AttachFile";
import { toast } from "react-toastify";
import { errorText } from "./reportWorkflow";
import { deletePhoto, listPhotos, photoThumb, prepareAnnexFile, reorderPhotos, updatePhoto, uploadPhotos } from "./reportPhotos";
import { annexTitle, isAnnexSheet } from "../../Reports/Annexures";

const isImage = (f) => /^image\//.test(f.mime || "");

function Thumb({ file }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    if (!isImage(file)) return undefined;
    let live = true;
    photoThumb(file.id)
      .then((u) => live && setSrc(u))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [file]);
  return (
    <Box sx={{ width: 96, height: 72, flexShrink: 0, bgcolor: "#eef2f6", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 1, overflow: "hidden" }}>
      {isImage(file) ? (
        src && <img src={src} alt="" style={{ maxWidth: "100%", maxHeight: 72 }} />
      ) : isAnnexSheet(file) ? (
        <TableChartIcon color="success" fontSize="large" />
      ) : (
        <DescriptionIcon color="primary" fontSize="large" />
      )}
    </Box>
  );
}

// the title, saved when the field loses focus
function Title({ file, onSave }) {
  const [v, setV] = useState(file.caption || "");
  useEffect(() => setV(file.caption || ""), [file.caption]);
  return (
    <TextField
      size="small"
      fullWidth
      label="Title"
      placeholder={annexTitle({ name: file.name })}
      helperText={v.trim() ? " " : "Empty: the file name is printed"}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== (file.caption || "") && onSave(v)}
      onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
    />
  );
}

/**
 * Attachments of a report (annexures): e.g. the serial numbers of the samples, a customer's
 * document or any other data for the report. Images, Word files and Excel / CSV sheets, kept on
 * the server with the report's photos, printed at the end of the report as Annexure-1, 2...
 */
export default function AnnexManager({ testDetailId, onChanged }) {
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(null); // { done, total, name }

  const load = useCallback(() => {
    if (!testDetailId) return;
    listPhotos(testDetailId)
      .then((list) => setFiles(list.filter((p) => p.phase === "annex")))
      .catch((e) => toast.error(errorText(e, "Could not load the attachments")));
  }, [testDetailId]);
  useEffect(() => {
    load();
  }, [load]);

  // one file at a time: a bad file doesn't stop the others
  const add = async (fileList) => {
    const picked = Array.from(fileList || []);
    if (!picked.length) return;
    let added = 0;
    try {
      for (const [i, f] of picked.entries()) {
        setBusy({ done: i, total: picked.length, name: f.name });
        try {
          const prepared = await prepareAnnexFile(f);
          // a wide image starts on a landscape page
          const layout = prepared.width && prepared.height && prepared.width > prepared.height * 1.2 ? "landscape" : "portrait";
          await uploadPhotos(testDetailId, [prepared], { phase: "annex", layout });
          added += 1;
        } catch (err) {
          toast.error(errorText(err, `Could not add ${f.name}`), { autoClose: 9000 });
        }
      }
      if (added) toast.success(`${added} attachment${added > 1 ? "s" : ""} added`);
    } finally {
      setBusy(null);
      load();
      onChanged?.();
    }
  };

  const save = async (f, patch) => {
    try {
      const next = await updatePhoto(f.id, patch);
      setFiles(files.map((x) => (x.id === f.id ? next : x)));
      onChanged?.();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const remove = async (f) => {
    if (!window.confirm(`Remove "${f.name}" from the report?`)) return;
    try {
      await deletePhoto(f.id);
      setFiles(files.filter((x) => x.id !== f.id));
      onChanged?.();
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const move = async (f, d) => {
    const next = [...files];
    const a = next.indexOf(f);
    [next[a], next[a + d]] = [next[a + d], next[a]];
    setFiles(next);
    try {
      await reorderPhotos(testDetailId, "annex", next.map((x) => ({ id: x.id })));
      onChanged?.();
    } catch (err) {
      toast.error(errorText(err));
      load();
    }
  };

  if (!testDetailId) return <Alert severity="info">Save the job card first.</Alert>;

  return (
    <Box>
      <Button
        size="small"
        variant="contained"
        component="label"
        startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <AttachFileIcon />}
        disabled={!!busy}
      >
        {busy ? `Adding ${busy.done + 1} of ${busy.total}...` : "Add attachments"}
        <input
          hidden
          multiple
          type="file"
          accept="image/jpeg,image/png,image/webp,.docx,.doc,.xlsx,.xls,.csv,.pdf"
          onChange={(e) => {
            const picked = e.target.files;
            add(picked).finally(() => {
              e.target.value = "";
            });
          }}
        />
      </Button>
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1, mb: 1.5 }}>
        For the serial numbers of the samples or any other data the report refers to. Images (JPG / PNG), Word files (.doc, .docx) and
        Excel / CSV files (.xlsx, .xls, .csv). Each prints on a new page at the end of the report as ANNEXURE-1, ANNEXURE-2... with its
        title: images as sharp as uploaded, Word files exactly as they are, and every sheet of an Excel file that has data as a table
        (its first row as the header). In Table 02 or Table 03 write e.g. "Refer Annexure-1" where the list is too long. A PDF can't go
        in: open it in Word and save it as .docx, or add its pages as images.
      </Typography>
      {files.length === 0 && <Alert severity="info">No attachments.</Alert>}
      <Stack spacing={1}>
        {files.map((f, i) => (
          <Paper key={f.id} variant="outlined" sx={{ p: 1.25 }}>
            <Stack direction="row" spacing={1.5}>
              <Thumb file={f} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
                  <Chip size="small" color="primary" label={`Annexure-${i + 1}`} />
                  <Typography variant="body2" noWrap sx={{ flex: 1, fontWeight: 600 }} title={f.name}>
                    {f.name}
                  </Typography>
                  <IconButton size="small" disabled={i === 0} onClick={() => move(f, -1)} title="Move up">
                    <ArrowUpwardIcon fontSize="small" />
                  </IconButton>
                  <IconButton size="small" disabled={i === files.length - 1} onClick={() => move(f, 1)} title="Move down">
                    <ArrowDownwardIcon fontSize="small" />
                  </IconButton>
                  <IconButton size="small" color="error" onClick={() => remove(f)} title="Remove">
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Stack>
                <Stack direction={{ xs: "column", md: "row" }} spacing={1} alignItems={{ md: "flex-start" }}>
                  <ToggleButtonGroup size="small" exclusive value={f.layout === "landscape" ? "landscape" : "portrait"} onChange={(e, v) => v && save(f, { layout: v })}>
                    <ToggleButton value="portrait" sx={{ py: 0.5, fontSize: 12 }}>
                      Portrait
                    </ToggleButton>
                    <ToggleButton value="landscape" sx={{ py: 0.5, fontSize: 12 }}>
                      Landscape
                    </ToggleButton>
                  </ToggleButtonGroup>
                  <Title file={f} onSave={(v) => save(f, { caption: v })} />
                </Stack>
              </Box>
            </Stack>
          </Paper>
        ))}
      </Stack>
    </Box>
  );
}
