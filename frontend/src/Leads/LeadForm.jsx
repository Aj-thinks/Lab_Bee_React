import { useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Grid, MenuItem, TextField } from "@mui/material";
import { HEADING, LEADS_API, dateText, errorOf, today } from "./leadHelpers";

const EMPTY = { company_name: "", contact_person: "", phone: "", email: "", requirement: "", source: "", next_followup_at: "", owner_id: "" };

/** Add a lead, or correct one that was added by hand (lead given). */
export default function LeadForm({ open, lead, people, sources, userId, onClose, onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [similar, setSimilar] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSimilar(null);
    setForm(
      lead
        ? {
            ...EMPTY,
            company_name: lead.company || "",
            contact_person: lead.person || "",
            phone: lead.phone || "",
            email: lead.email || "",
            requirement: lead.requirement || "",
            source: lead.source,
          }
        : { ...EMPTY, owner_id: people.some((p) => p.id === userId) ? userId : "" },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const field = (key) => ({
    value: form[key],
    onChange: (e) => {
      setForm((f) => ({ ...f, [key]: e.target.value }));
      setSimilar(null);
    },
    size: "small",
    fullWidth: true,
    SelectProps: { sx: { textAlign: "left" } },
  });

  const save = () => {
    setSaving(true);
    const call = lead ? axios.put(`${LEADS_API}/manual/${lead.id}`, form) : axios.post(LEADS_API, { ...form, confirm_duplicate: !!similar });
    call
      .then((res) => {
        toast.success(lead ? "Lead updated" : "Lead added");
        onSaved(res.data.key);
      })
      .catch((err) => {
        if (err.response?.data?.similar) setSimilar(err.response.data.similar);
        else toast.error(errorOf(err, "Could not save the lead"));
      })
      .finally(() => setSaving(false));
  };

  const ready = (form.company_name.trim() || form.contact_person.trim()) && (form.phone.trim() || form.email.trim()) && form.source;

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ color: HEADING, textAlign: "left" }}>{lead ? "Edit lead" : "Add lead"}</DialogTitle>
      <DialogContent>
        <Grid container spacing={2} sx={{ pt: 1 }}>
          <Grid item xs={12} sm={6}>
            <TextField label="Company" {...field("company_name")} autoFocus />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField label="Contact person" {...field("contact_person")} />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField label="Phone" {...field("phone")} />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField label="Email" {...field("email")} helperText="Phone or email is needed" />
          </Grid>
          <Grid item xs={12}>
            <TextField label="What they need" {...field("requirement")} multiline minRows={2} />
          </Grid>
          <Grid item xs={12} sm={lead ? 12 : 4}>
            <TextField select required label="Found through" {...field("source")}>
              {[...sources, ...(lead && !sources.includes(lead.source) ? [lead.source] : [])].map((s) => (
                <MenuItem key={s} value={s}>
                  {s}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          {!lead && (
            <>
              <Grid item xs={12} sm={4}>
                <TextField type="date" label="Next follow-up" {...field("next_followup_at")} InputLabelProps={{ shrink: true }} inputProps={{ min: today() }} />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField select label="Handled by" {...field("owner_id")}>
                  {people.map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      {p.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
            </>
          )}
        </Grid>
        {similar && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            There is already an open lead for this customer:
            {similar.map((s) => (
              <div key={s.key}>
                {s.other ? (
                  <>
                    <b>{s.owner_name || "Someone else"}</b> already handles this customer. Talk to them first.
                  </>
                ) : (
                  <>
                    <b>{s.company || s.person}</b> - {s.source}, {dateText(s.received)}
                    {s.owner_name ? `, handled by ${s.owner_name}` : ""}
                  </>
                )}
              </div>
            ))}
            Add this one only if it is a different requirement.
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" color={similar ? "warning" : "primary"} onClick={save} disabled={saving || !ready}>
          {similar ? "Add anyway" : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
