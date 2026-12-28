import { ListSubheader, MenuItem } from "@mui/material";

// The options of a "Reason" dropdown, with those about what the lab can't offer (capability)
// under their own heading
export default function reasonItems(reasons, capability = []) {
  const item = (r) => (
    <MenuItem key={r} value={r} sx={capability.includes(r) ? { pl: 4 } : undefined}>
      {r}
    </MenuItem>
  );
  const first = reasons.find((r) => capability.includes(r));
  return reasons.flatMap((r) =>
    r === first
      ? [
          <ListSubheader key="capability" sx={{ lineHeight: 2.2, pointerEvents: "none", textAlign: "left" }}>
            Capability
          </ListSubheader>,
          item(r),
        ]
      : [item(r)],
  );
}
