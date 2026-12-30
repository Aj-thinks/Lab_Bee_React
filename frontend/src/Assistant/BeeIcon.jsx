import { Box } from "@mui/material";
import bee from "./bee.png";

// The colours of the bee, used all over Ask Lab Bee
export const BEE = { blue: "#0650a3", navy: "#061340", yellow: "#ffc60a", cyan: "#00e5ff" };

/** The face of Ask Lab Bee */
export default function BeeIcon({ size = 32, sx }) {
  return <Box component="img" src={bee} alt="" sx={{ width: size, height: size, borderRadius: `${Math.round(size * 0.28)}px`, display: "block", flexShrink: 0, ...sx }} />;
}
