import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import dayjs from "dayjs";
import { toast } from "react-toastify";
import {
  Alert, Box, Button, Chip, CircularProgress, Drawer, IconButton, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TablePagination, TableRow, TextField, Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import { serverBaseAddress } from "../Pages/APIPage";
import PeriodFilter, { ALL_TIME } from "../common/PeriodFilter";
import downloadExport from "../common/downloadExport";
import { periodDates } from "../test_feasibility_automation/rfqInboxHelpers";
import { Answer, Question } from "./ChatMessage";

const API = `${serverBaseAddress}/api/assistant/admin`;
const when = (d) => dayjs(d).format("DD MMM YYYY, HH:mm");
const FIRST_YEAR = 2026; // chats are saved since 29 Dec 2026
const YEARS = Array.from({ length: Math.max(dayjs().year() - FIRST_YEAR + 1, 1) }, (_, i) => FIRST_YEAR + i).reverse();
const SHOW = [
  ["", "All chats"],
  ["not_helpful", "Marked not helpful"],
  ["failed", "With a failed answer"],
  ["deleted", "Deleted by the person"],
];

function OneChat({ id, onClose }) {
  const [chat, setChat] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setChat(null);
    setError("");
    if (id)
      axios
        .get(`${API}/chats/${id}`)
        .then((r) => live && setChat(r.data))
        .catch((err) => live && setError(err.response?.data?.error || "Could not open the chat"));
    return () => {
      live = false;
    };
  }, [id]);
  return (
    <Drawer anchor="right" open={!!id} onClose={onClose} sx={{ zIndex: 1300 }} PaperProps={{ sx: { width: { xs: "100%", md: 720 }, textAlign: "left" } }}>
      <Stack direction="row" alignItems="flex-start" gap={1} sx={{ p: 2, borderBottom: 1, borderColor: "divider" }}>
        <Box flex={1} minWidth={0}>
          <Typography variant="h6" color="#003366" sx={{ overflowWrap: "anywhere" }}>
            {chat?.title || "Chat"}
          </Typography>
          {chat && (
            <Typography variant="body2" color="text.secondary">
              {chat.user_name}, started {when(chat.created_at)}
              {chat.deleted_at && `. Deleted by the person on ${when(chat.deleted_at)}`}
            </Typography>
          )}
        </Box>
        <IconButton onClick={onClose} aria-label="Close">
          <CloseIcon />
        </IconButton>
      </Stack>
      <Box sx={{ p: 2, overflowY: "auto" }}>
        {error && <Alert severity="error">{error}</Alert>}
        {!chat && !error && <CircularProgress />}
        {chat?.messages.map((m) => (
          <Box key={m.id} sx={{ opacity: m.replaced_at ? 0.6 : 1 }}>
            <Typography variant="caption" color="text.secondary" display="block" textAlign={m.role === "user" ? "right" : "left"}>
              {when(m.created_at)}
              {m.replaced_at && " · edited or asked again later"}
              {m.feedback === 1 && " · marked helpful"}
              {m.feedback === -1 && " · marked not helpful"}
            </Typography>
            {m.role === "user" ? <Question msg={m} /> : <Answer msg={m} seconds={0} />}
          </Box>
        ))}
      </Box>
    </Drawer>
  );
}

/** Everyone's chats with Ask Lab Bee, read only (Administration; the server checks it too) */
export default function ChatHistoryAdmin() {
  const [filter, setFilter] = useState({ user_id: "", show: "", period: ALL_TIME, page: 0 });
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState(null);
  const [exporting, setExporting] = useState(false);
  const change = (patch) => setFilter((f) => ({ ...f, page: 0, ...patch }));

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setFilter((f) => (f.page ? { ...f, page: 0 } : f));
    }, 400);
    return () => clearTimeout(t);
  }, [search]);

  const params = useMemo(
    () => ({
      ...periodDates(filter.period),
      ...(filter.user_id ? { user_id: filter.user_id } : {}),
      ...(filter.show ? { show: filter.show } : {}),
      ...(q ? { q } : {}),
    }),
    [filter, q],
  );
  useEffect(() => {
    let live = true;
    axios
      .get(`${API}/chats`, { params: { ...params, page: filter.page } })
      .then((r) => {
        if (!live) return;
        setData(r.data);
        setError("");
      })
      .catch((err) => live && setError(err.response?.data?.error || "Could not load the chats"));
    return () => {
      live = false;
    };
  }, [params, filter.page]);

  const exportFile = async () => {
    setExporting(true);
    try {
      await downloadExport(`${API}/export`, params, "Ask Lab Bee chats.xlsx");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  const t = data?.totals;
  return (
    <Box>
      <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap" mb={2}>
        <TextField select size="small" label="Person" value={filter.user_id} onChange={(e) => change({ user_id: e.target.value })} sx={{ minWidth: 170 }} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}>
          <MenuItem value="">Everyone</MenuItem>
          {(data?.users || []).map((u) => (
            <MenuItem key={u.id} value={u.id}>
              {u.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField select size="small" label="Show" value={filter.show} onChange={(e) => change({ show: e.target.value })} sx={{ minWidth: 190 }} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}>
          {SHOW.map(([v, label]) => (
            <MenuItem key={label} value={v}>
              {label}
            </MenuItem>
          ))}
        </TextField>
        <PeriodFilter value={filter.period} years={YEARS} onChange={(period) => change({ period })} />
        <TextField size="small" label="Search in the chats" type="search" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ flex: 1, minWidth: 200 }} />
        <Button variant="outlined" startIcon={exporting ? <CircularProgress size={16} /> : <FileDownloadIcon />} disabled={exporting || !t?.chats} onClick={exportFile}>
          Export
        </Button>
      </Stack>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {t && (
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(3, 1fr)", lg: "repeat(6, 1fr)" }, gap: 1, mb: 2 }}>
          {[
            ["Chats", t.chats],
            ["People", t.people],
            ["Questions", t.questions],
            ["Failed answers", t.failed],
            ["Marked helpful", t.helpful],
            ["Marked not helpful", t.not_helpful],
          ].map(([label, value]) => (
            <Paper key={label} variant="outlined" sx={{ p: 1.5 }}>
              <Typography variant="caption" color="text.secondary">
                {label}
              </Typography>
              <Typography fontWeight={700} color="#003366" sx={{ fontSize: "1.45rem" }}>
                {value.toLocaleString("en-IN")}
              </Typography>
            </Paper>
          ))}
        </Box>
      )}
      {!data && !error && <CircularProgress />}
      {data && (
        <Paper variant="outlined">
          <TableContainer>
            <Table size="small" sx={{ minWidth: 680 }}>
              <TableHead>
                <TableRow>
                  <TableCell>Last question</TableCell>
                  <TableCell>Person</TableCell>
                  <TableCell>Chat</TableCell>
                  <TableCell align="right">Questions</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {data.chats.map((c) => (
                  <TableRow key={c.id} hover tabIndex={0} sx={{ cursor: "pointer" }} onClick={() => setOpenId(c.id)} onKeyDown={(e) => e.key === "Enter" && setOpenId(c.id)}>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{when(c.last_at)}</TableCell>
                    <TableCell>{c.user_name}</TableCell>
                    <TableCell>{c.title}</TableCell>
                    <TableCell align="right">{c.questions}</TableCell>
                    <TableCell>
                      <Stack direction="row" gap={0.5} flexWrap="wrap">
                        {c.not_helpful > 0 && <Chip size="small" color="warning" variant="outlined" label="Not helpful" />}
                        {c.failed > 0 && <Chip size="small" color="error" variant="outlined" label={`${c.failed} failed`} />}
                        {c.deleted_at && <Chip size="small" variant="outlined" label="Deleted" />}
                      </Stack>
                    </TableCell>
                  </TableRow>
                ))}
                {!data.chats.length && (
                  <TableRow>
                    <TableCell colSpan={5}>No chats match.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={t.chats}
            page={Math.min(filter.page, Math.max(Math.ceil(t.chats / data.page_size) - 1, 0))}
            rowsPerPage={data.page_size}
            rowsPerPageOptions={[data.page_size]}
            onPageChange={(_, page) => change({ page })}
          />
        </Paper>
      )}
      <Typography variant="caption" color="text.secondary" display="block" mt={1}>
        Read only. Chats are kept for {data?.keep_months ?? 12} months after the last question. Chats from before 29 Dec 2026 were never saved.
      </Typography>
      <OneChat id={openId} onClose={() => setOpenId(null)} />
    </Box>
  );
}
