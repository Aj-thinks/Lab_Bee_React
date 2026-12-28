import { Box, Chip, Typography, alpha } from "@mui/material";
import { STAGES } from "./rfqInboxHelpers";

// The stage colours of the Enquiries and the Leads tables: the same stage has the same
// colour in both. The colours themselves are in STAGES (rfqInboxHelpers.js).

const hexOf = (stage) => STAGES[stage]?.hex || "#757575";

export const StageChip = ({ stage, label, ...props }) => (
  <Chip size="small" label={label || STAGES[stage]?.label || stage} {...props} sx={{ bgcolor: hexOf(stage), color: STAGES[stage]?.darkText ? "#1a1a1a" : "#fff", fontWeight: 600, ...props.sx }} />
);

// For a DataGrid: getRowClassName={(p) => stageRowClass(stage)} and stageRowsSx in its sx
export const stageRowClass = (stage) => `stage-${stage}`;
export const stageRowsSx = Object.fromEntries(
  Object.keys(STAGES).map((stage) => [
    `& .MuiDataGrid-row.${stageRowClass(stage)}`,
    {
      "bgcolor": alpha(hexOf(stage), 0.1),
      "boxShadow": `inset 6px 0 0 ${hexOf(stage)}`,
      "&:hover": { bgcolor: alpha(hexOf(stage), 0.2) },
    },
  ]),
);

/**
 * What the colours mean, with how many rows of each stage are shown. A click shows only
 * that stage, a second click all of them again.
 * counts: {stage: n}; labels: other names for some stages
 */
export function StageLegend({ counts, labels = {}, value, onChange }) {
  const shown = Object.keys(STAGES).filter((s) => counts[s] || s === value);
  if (!shown.length) return null;
  return (
    <Box display="flex" alignItems="center" gap={0.75} flexWrap="wrap" mb={1.25} role="group" aria-label="Stages">
      <Typography variant="caption" color="text.secondary">
        Stages:
      </Typography>
      {shown.map((s) => (
        <StageChip
          key={s}
          stage={s}
          label={`${labels[s] || STAGES[s].label} · ${counts[s] || 0}`}
          aria-pressed={value === s}
          onClick={() => onChange(value === s ? null : s)}
          sx={{ "opacity": value && value !== s ? 0.45 : 1, "&:hover": { bgcolor: hexOf(s), opacity: 0.85 } }}
        />
      ))}
    </Box>
  );
}

export const countStages = (rows, stageOf) => rows.reduce((c, r) => ({ ...c, [stageOf(r)]: (c[stageOf(r)] || 0) + 1 }), {});
