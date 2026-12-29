import { useState } from "react";
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import DeleteIcon from "@mui/icons-material/Delete";

/**
 * Which test rows of the job card one report covers, and in which order they print.
 *
 * @param {object[]} tests - every test row of the job card: { index, name, details, blocked } (blocked:
 *   why it can't be added, or "")
 * @param {number[]} current - the rows (index) in the report now, in print order
 * @param {number|null} locked - the row that can't be taken out (the report is kept under it)
 * @param {string} warning - shown when tests are added or taken out
 * @param {(order: number[]) => void} onApply
 */
export default function ReportTestsDialog({ open, title = "Tests in this report", tests = [], current = [], locked = null, warning = "", applyText = "Use these tests", onApply, onClose }) {
  const [order, setOrder] = useState(current);
  const testOf = (index) => tests.find((t) => t.index === index) || { index, name: "Test", details: "" };
  const others = tests.filter((t) => !order.includes(t.index));
  const move = (i, d) => {
    const next = [...order];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setOrder(next);
  };
  const same = order.join() === current.join();
  const otherTests = [...order].sort().join() !== [...current].sort().join();

  const line = (t) => (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography variant="body2" fontWeight={600}>
        {t.name}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        Test row {t.index + 1}
        {t.details ? ` · ${t.details}` : ""}
      </Typography>
    </Box>
  );

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth TransitionProps={{ onEnter: () => setOrder(current) }}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent dividers>
        <Typography variant="subtitle2" color="#003366">
          In the report, in the order they print
        </Typography>
        <Stack spacing={1} sx={{ mt: 1, mb: 2.5 }}>
          {order.map((index, i) => {
            const t = testOf(index);
            const why = index === locked ? "The report is kept under this test, so it can't be taken out. It can be moved." : order.length === 1 ? "A report needs a test" : "";
            return (
              <Paper key={index} variant="outlined" sx={{ p: 1, display: "flex", alignItems: "center", gap: 1 }}>
                <Chip size="small" color="primary" label={i + 1} />
                {line(t)}
                <Tooltip title="Move up">
                  <span>
                    <IconButton size="small" aria-label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUpwardIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title="Move down">
                  <span>
                    <IconButton size="small" aria-label={`Move ${t.name} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDownwardIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title={why || "Take this test out of the report"}>
                  <span>
                    <IconButton size="small" color="error" aria-label={`Take ${t.name} out`} disabled={!!why} onClick={() => setOrder(order.filter((x) => x !== index))}>
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </Paper>
            );
          })}
        </Stack>

        <Typography variant="subtitle2" color="#003366">
          Other tests of this job card
        </Typography>
        <Stack spacing={1} sx={{ mt: 1 }}>
          {others.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              None: every test of the job card is in this report.
            </Typography>
          )}
          {others.map((t) => (
            <Paper key={t.index} variant="outlined" sx={{ p: 1, display: "flex", alignItems: "center", gap: 1, bgcolor: "#fafbfc" }}>
              {line(t)}
              {t.blocked && !current.includes(t.index) ? (
                <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 200, textAlign: "right" }}>
                  {t.blocked}
                </Typography>
              ) : (
                <Button size="small" startIcon={<AddIcon />} onClick={() => setOrder([...order, t.index])}>
                  Add
                </Button>
              )}
            </Paper>
          ))}
        </Stack>
        {otherTests && warning && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            {warning}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={same || !order.length} onClick={() => onApply(order)}>
          {applyText}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
