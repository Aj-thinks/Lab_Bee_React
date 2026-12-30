import { useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { useNavigate } from "react-router-dom";
import { Autocomplete, Box, Button, IconButton, Stack, TextField, Tooltip, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import LinkIcon from "@mui/icons-material/Link";
import LinkOffIcon from "@mui/icons-material/LinkOff";
import { serverBaseAddress } from "../Pages/APIPage";
import { rupees } from "../test_feasibility_automation/rfqInboxHelpers";
import { HEADING, dateText, errorOf } from "./leadHelpers";

const API = `${serverBaseAddress}/api/quotations`;

/** The quotations of a lead: make one, link one made before, or take one off. */
export default function LeadQuotations({ lead, onChanged }) {
  const navigate = useNavigate();
  const [picking, setPicking] = useState(false);
  const [text, setText] = useState("");
  const [options, setOptions] = useState([]);
  const [removing, setRemoving] = useState(null); // asked once more before a link is removed
  const [busy, setBusy] = useState(false);
  const { key, company } = lead;

  useEffect(() => {
    setPicking(false);
    setRemoving(null);
  }, [key]);

  useEffect(() => {
    if (!picking) return undefined;
    let current = true; // a slow answer must not replace a newer one
    const timer = setTimeout(() => {
      axios
        .get(`${API}/without-lead`, { params: { q: text, company, lead: key } })
        .then((res) => current && setOptions(res.data))
        .catch((err) => current && toast.error(errorOf(err, "Could not load the quotations")));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [picking, text, company, key]);

  const save = (quotationId, leadKey, message) => {
    setBusy(true);
    axios
      .put(`${API}/${quotationId}/lead`, { lead: leadKey })
      .then(() => {
        toast.success(message);
        setPicking(false);
        setRemoving(null);
        setText("");
        onChanged();
      })
      .catch((err) => toast.error(errorOf(err, "Could not save")))
      .finally(() => setBusy(false));
  };

  // At the Quote step the enquiry has a draft with the tests and prices filled in
  const create = () => navigate(lead.stage_key === "quote" ? `/quotation?rfq=${lead.id}&from=leads` : `/quotation?lead=${key}`);

  return (
    <Box>
      <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" mb={0.5}>
        <Typography variant="subtitle2" color={HEADING} sx={{ mr: "auto" }}>
          Quotations
        </Typography>
        {lead.status === "open" && !lead.not_feasible && (
          <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={create}>
            Create quotation
          </Button>
        )}
        <Button size="small" startIcon={<LinkIcon />} onClick={() => setPicking((p) => !p)}>
          Link existing
        </Button>
      </Stack>
      {picking && (
        <Autocomplete
          size="small"
          sx={{ my: 1 }}
          options={options}
          filterOptions={(o) => o}
          disabled={busy}
          value={null}
          inputValue={text}
          onInputChange={(_, v, reason) => reason !== "reset" && setText(v)}
          onChange={(_, q) => q && save(q.id, key, `${q.quotation_ids} linked`)}
          getOptionLabel={(q) => q.quotation_ids}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          noOptionsText="No quotation without a lead found"
          renderOption={(props, q) => (
            <li {...props} key={q.id}>
              <Box>
                <Typography variant="body2">{q.quotation_ids}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {[q.company_name, dateText(q.date), q.total_amount ? rupees(q.total_amount) : ""].filter(Boolean).join(" · ")}
                </Typography>
              </Box>
            </li>
          )}
          renderInput={(params) => <TextField {...params} autoFocus label="Search quotation number or company" />}
        />
      )}
      {!lead.quotations.length && !picking && (
        <Typography variant="body2" color="text.secondary">
          No quotation yet.
        </Typography>
      )}
      {lead.quotations.map((q) => (
        <Stack key={q.id} direction="row" alignItems="center" gap={1} flexWrap="wrap">
          <Typography variant="body2" sx={{ wordBreak: "break-word" }}>
            <b>{q.number}</b> · {dateText(q.date)}
            {q.value != null ? ` · ${rupees(q.value)}` : ""}
          </Typography>
          {removing === q.id ? (
            <Button size="small" color="error" disabled={busy} onClick={() => save(q.id, null, `${q.number} taken off this lead`)}>
              Click again to take it off
            </Button>
          ) : (
            <Tooltip title="Take it off this lead">
              <IconButton size="small" aria-label={`Take ${q.number} off this lead`} onClick={() => setRemoving(q.id)}>
                <LinkOffIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Stack>
      ))}
    </Box>
  );
}
