import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import dayjs from "dayjs";
import { toast } from "react-toastify";
import { Link as RouterLink } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  Link,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { rupees } from "../test_feasibility_automation/rfqInboxHelpers";
import { StageChip } from "../test_feasibility_automation/stageColors";
import reasonItems from "../common/reasonItems";
import LeadQuotations from "./LeadQuotations";
import { HEADING, LEADS_API, METHODS, dateText, errorOf, isFree, lastQuote, nameOf, stageLabel, stageOf, today, workingDay } from "./leadHelpers";

const EVENTS = {
  created: () => "Lead received",
  customer_email: () => "Customer wrote again",
  need_info: () => "Asked the customer for details",
  feasibility_done: () => "Feasibility checked",
  reply_sent: () => "Reply sent to the customer",
  quote_requested: () => "Customer asked for a quote",
  quote_sent: (d) => `Quote sent${d.quotation_ref ? `: ${d.quotation_ref}` : ""}${d.quote_value != null ? `, ${rupees(d.quote_value)}` : ""}`,
  quotation_saved: (d) => `Quotation ${d.quotation_ref || ""}${d.quote_value != null ? `, ${rupees(d.quote_value)}` : ""}`,
  quotation_removed: (d) => `Quotation ${d.quotation_ref || ""} taken off`,
  thank_you: () => "Thank-you email",
  note: () => "Note",
  won: (d) => `Converted${d.won_value != null ? `, ${rupees(d.won_value)}` : ""}`,
  lost: (d) => `Not converted: ${d.reason || ""}`,
  close: (d) => `Closed: ${d.reason || ""}`,
  reopen: () => "Reopened",
  edited: () => "Details corrected",
  owner: () => "Given to",
  lead_owner: () => "Given to",
};
const followUpText = (d) => `Follow-up - ${METHODS[d.method] || "Other"}${d.next_followup_at ? `, next ${dateText(d.next_followup_at)}` : ""}`;
const eventText = (e) => {
  const data = e.data || {};
  return ["followup", "followup_note"].includes(e.action) ? followUpText(data) : (EVENTS[e.action] || (() => e.action))(data);
};

// The next follow-up is filled in, so that an open lead comes back every working day until
// the customer decides or a later date is chosen
const emptyForm = () => ({ method: "call", note: "", next_followup_at: workingDay(1), won_value: "", reason: "" });
const QUICK_DATES = [
  ["Next working day", 1],
  ["In 3 days", 3],
  ["In a week", 7],
  ["In a month", 30],
];

const Info = ({ label, children }) => (
  <Grid item xs={12} sm={6}>
    <Typography variant="caption" color="text.secondary" display="block">
      {label}
    </Typography>
    <Typography variant="body2" sx={{ wordBreak: "break-word", whiteSpace: "pre-line" }}>
      {children || "–"}
    </Typography>
  </Grid>
);

/** One lead: details, log a follow-up or the result, and everything that happened. */
export default function LeadDetails({ lead, people, lostReasons, capabilityReasons, capabilityGaps, userId, isAdmin, canOpenEnquiry, canQuote, onClose, onChanged, onEdit }) {
  const [events, setEvents] = useState([]);
  const [action, setAction] = useState("followup");
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { key, kind, id } = lead;
  const url = `${LEADS_API}/${kind}/${id}`;
  const open = lead.status === "open";
  const canDelete = isAdmin || lead.created_by === userId;

  // Given to someone else, the lead can leave this person's list
  const setOwner = (ownerId) => run(axios.put(`${url}/owner`, { owner_id: ownerId }), "Saved", (d) => (d.visible ? loadHistory() : onClose()));

  const loadHistory = useCallback(() => {
    axios
      .get(`${url}/history`)
      .then((res) => setEvents(res.data.events))
      .catch((err) => toast.error(errorOf(err, "Could not load the history")));
  }, [url]);

  useEffect(() => {
    setEvents([]);
    setAction("followup");
    setForm(emptyForm());
    setConfirmDelete(false);
    loadHistory();
  }, [key, loadHistory]);

  const field = (name) => ({ value: form[name], onChange: (e) => setForm((f) => ({ ...f, [name]: e.target.value })), size: "small", fullWidth: true, SelectProps: { sx: { textAlign: "left" } } });

  const run = (call, message, after = loadHistory) => {
    setBusy(true);
    call
      .then((res) => {
        toast.success(message);
        setForm(emptyForm());
        setAction("followup");
        after(res.data);
        onChanged();
      })
      .catch((err) => toast.error(errorOf(err, "Could not save")))
      .finally(() => setBusy(false));
  };

  // Converted: the order value starts as the value of the last quotation
  const quote = lastQuote(lead);
  const choose = (v) => {
    setAction(v);
    if (v === "won" && quote) setForm((f) => ({ ...f, won_value: f.won_value === "" ? quote.value : f.won_value }));
  };

  const SAVED = { followup: "Follow-up saved", won: "Marked as converted", lost: "Marked as not converted", not_enquiry: "Removed from the leads", reopen: "Lead reopened" };
  const submit = (name) => run(axios.post(`${url}/${name}`, form), SAVED[name], name === "not_enquiry" ? onClose : loadHistory);

  const noteNeeded = action === "followup" || (action === "lost" && ["Other", ...capabilityGaps].includes(form.reason));
  const ready = (!noteNeeded || form.note.trim()) && (action !== "lost" || form.reason);

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ color: HEADING, pr: 6, textAlign: "left" }}>
        {nameOf(lead)} <StageChip stage={stageOf(lead)} label={stageLabel(lead)} sx={{ ml: 1 }} />
        <IconButton aria-label="Close" onClick={onClose} sx={{ position: "absolute", right: 8, top: 8 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ textAlign: "left" }}>
        <Grid container spacing={1.5}>
          <Info label="Contact person">{lead.person}</Info>
          <Info label="Phone / email">{[lead.phone, lead.email].filter(Boolean).join("\n")}</Info>
          <Info label="What they need">{lead.requirement}</Info>
          <Info label="Found through">
            {lead.source}, {dateText(lead.received)}
            {lead.created_by_name ? `, added by ${lead.created_by_name}` : ""}
          </Info>
          {kind === "email" && (
            <Info label="Enquiry">
              {canOpenEnquiry ? (
                <Link component={RouterLink} to={`/rfq_inbox?open=${id}`}>
                  {lead.reference}
                </Link>
              ) : (
                lead.reference
              )}
              {` - ${lead.stage}`}
            </Info>
          )}
          {lead.status === "won" && <Info label="Order value">{lead.value ? rupees(lead.value) : "Not given"}</Info>}
          {lead.status === "lost" && <Info label="Reason">{lead.reason}</Info>}
          <Grid item xs={12} sm={6}>
            <TextField
              select
              size="small"
              fullWidth
              label="Handled by"
              value={people.some((p) => p.id === lead.owner_id) ? lead.owner_id : ""}
              helperText={lead.owner_id && !people.some((p) => p.id === lead.owner_id) ? `Now: ${lead.owner_name}` : ""}
              disabled={busy}
              onChange={(e) => setOwner(e.target.value)}
            >
              {people.map((p) => (
                <MenuItem key={p.id} value={p.id}>
                  {p.name}
                </MenuItem>
              ))}
            </TextField>
            {isFree(lead) && people.some((p) => p.id === userId) && (
              <Button size="small" variant="contained" sx={{ mt: 1 }} disabled={busy} onClick={() => setOwner(userId)}>
                Take it
              </Button>
            )}
          </Grid>
        </Grid>

        {canQuote && (
          <>
            <Divider sx={{ my: 2 }} />
            <LeadQuotations
              lead={lead}
              onChanged={() => {
                loadHistory();
                onChanged();
              }}
            />
          </>
        )}

        <Divider sx={{ my: 2 }} />

        {open ? (
          <Stack spacing={1.5}>
            <ToggleButtonGroup exclusive size="small" color="primary" value={action} onChange={(_, v) => v && choose(v)} sx={{ flexWrap: "wrap" }}>
              <ToggleButton value="followup">Log follow-up</ToggleButton>
              <ToggleButton value="won" color="success">
                Converted
              </ToggleButton>
              <ToggleButton value="lost" color="error">
                Not converted
              </ToggleButton>
              {kind === "email" && <ToggleButton value="not_enquiry">Not an enquiry</ToggleButton>}
            </ToggleButtonGroup>

            {kind === "email" && action !== "followup" && (
              <Alert severity="info">
                {action === "not_enquiry"
                  ? "For mails that are not from a possible customer. It leaves this list and is closed on the Enquiries page."
                  : "This also closes the enquiry on the Enquiries page, for the testing team too."}
              </Alert>
            )}

            <Grid container spacing={1.5} sx={{ ml: "-12px !important" }}>
              {action === "followup" && (
                <>
                  <Grid item xs={12} sm={6}>
                    <TextField select label="How" {...field("method")}>
                      {Object.entries(METHODS).map(([k, label]) => (
                        <MenuItem key={k} value={k}>
                          {label}
                        </MenuItem>
                      ))}
                    </TextField>
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <TextField type="date" label="Next follow-up" {...field("next_followup_at")} InputLabelProps={{ shrink: true }} inputProps={{ min: today() }} helperText={form.next_followup_at ? "" : "Without a date it stays in Today's work"} />
                    <Stack direction="row" gap={0.5} mt={0.75} flexWrap="wrap">
                      {QUICK_DATES.map(([label, days]) => (
                        <Chip
                          key={label}
                          size="small"
                          label={label}
                          variant={form.next_followup_at === workingDay(days) ? "filled" : "outlined"}
                          color="primary"
                          onClick={() => setForm((f) => ({ ...f, next_followup_at: workingDay(days) }))}
                        />
                      ))}
                    </Stack>
                  </Grid>
                </>
              )}
              {action === "won" && (
                <Grid item xs={12} sm={6}>
                  <TextField type="number" label="Order value (₹), if known" {...field("won_value")} inputProps={{ min: 0 }} helperText={quote ? `Quoted: ${rupees(quote.value)} (${quote.number})` : ""} />
                </Grid>
              )}
              {action === "lost" && (
                <Grid item xs={12} sm={6}>
                  <TextField select required label="Reason" {...field("reason")}>
                    {reasonItems(lostReasons, capabilityReasons)}
                  </TextField>
                </Grid>
              )}
              <Grid item xs={12}>
                <TextField multiline minRows={2} required={noteNeeded} label={action === "followup" ? "What was discussed" : action === "lost" && capabilityGaps.includes(form.reason) ? "What the customer needed that we can't do" : "Note"} {...field("note")} />
              </Grid>
            </Grid>
            <Box>
              <Button
                variant="contained"
                color={action === "won" ? "success" : action === "lost" ? "error" : "primary"}
                disabled={busy || !ready}
                onClick={() => submit(action)}
              >
                {{ followup: "Save follow-up", won: "Mark as converted", lost: "Mark as not converted", not_enquiry: "Remove from leads" }[action]}
              </Button>
            </Box>
          </Stack>
        ) : (
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "center" }}>
            <TextField label="Why reopen it?" {...field("note")} />
            <Button variant="outlined" disabled={busy || !form.note.trim()} onClick={() => submit("reopen")}>
              Reopen
            </Button>
          </Stack>
        )}

        <Divider sx={{ my: 2 }} />
        <Typography variant="subtitle2" color={HEADING} gutterBottom>
          History
        </Typography>
        {!events.length && (
          <Typography variant="body2" color="text.secondary">
            Nothing logged yet.
          </Typography>
        )}
        {events.map((e) => (
          <Box key={e.id} sx={{ borderLeft: "3px solid #d6dde6", pl: 1.5, mb: 1.25 }}>
            <Typography variant="caption" color="text.secondary">
              {dayjs(e.created_at).format("DD MMM YYYY, HH:mm")}
              {e.user_name ? ` - ${e.user_name}` : ""}
            </Typography>
            <Typography variant="body2" fontWeight={600}>
              {eventText(e)}
            </Typography>
            {e.note && (
              <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "pre-line", wordBreak: "break-word" }}>
                {e.note}
              </Typography>
            )}
          </Box>
        ))}
      </DialogContent>
      {kind === "manual" && (
        <DialogActions>
          {canDelete && (
            <Button
              color="error"
              disabled={busy}
              onClick={() => (confirmDelete ? run(axios.delete(url), "Lead deleted", onClose) : setConfirmDelete(true))}
            >
              {confirmDelete ? "Click again to delete" : "Delete"}
            </Button>
          )}
          <Button onClick={onEdit} disabled={busy}>
            Edit details
          </Button>
        </DialogActions>
      )}
    </Dialog>
  );
}
