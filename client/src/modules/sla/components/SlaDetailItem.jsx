import { Box, Typography } from "@mui/material";

/**
 * A caption label with its value underneath, used in SLA detail grids.
 */
export default function SlaDetailItem({ label, value, emptyValue = "—" }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" display="block">
        {label}
      </Typography>
      <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
        {value ?? emptyValue}
      </Typography>
    </Box>
  );
}
