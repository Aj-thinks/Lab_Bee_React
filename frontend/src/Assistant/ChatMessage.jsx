import { useState } from "react";
import { Box, Button, IconButton, Stack, TextField, Tooltip, Typography } from "@mui/material";
import { keyframes } from "@mui/system";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CheckIcon from "@mui/icons-material/Check";
import EditIcon from "@mui/icons-material/Edit";
import ReplayIcon from "@mui/icons-material/Replay";
import ThumbUpIcon from "@mui/icons-material/ThumbUp";
import ThumbDownIcon from "@mui/icons-material/ThumbDown";
import ThumbUpOutlinedIcon from "@mui/icons-material/ThumbUpOutlined";
import ThumbDownOutlinedIcon from "@mui/icons-material/ThumbDownOutlined";
import MarkdownText from "./MarkdownText";
import BeeIcon, { BEE } from "./BeeIcon";

const bounce = keyframes`0%, 60%, 100% { transform: translateY(0); opacity: 0.45; } 30% { transform: translateY(-5px); opacity: 1; }`;
const Dots = () => (
  <Stack direction="row" gap={0.6} aria-hidden>
    {[0, 1, 2].map((i) => (
      <Box key={i} sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: BEE.blue, animation: `${bounce} 1.2s ${i * 0.15}s infinite`, "@media (prefers-reduced-motion: reduce)": { animation: "none" } }} />
    ))}
  </Stack>
);

function Action({ title, onClick, children }) {
  return (
    <Tooltip title={title}>
      <IconButton size="small" onClick={onClick} aria-label={title} sx={{ color: "text.secondary" }}>
        {children}
      </IconButton>
    </Tooltip>
  );
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard not allowed: nothing to do */
    }
  };
  return (
    <Action title={copied ? "Copied" : "Copy"} onClick={copy}>
      {copied ? <CheckIcon fontSize="inherit" /> : <ContentCopyIcon fontSize="inherit" />}
    </Action>
  );
}

const waitText = (seconds, ahead) => {
  if (ahead) return `Waiting for ${ahead} other ${ahead === 1 ? "question" : "questions"} to be answered first`;
  return seconds < 8 ? "Reading your question" : "Still working. After a pause the model has to start first, which can take a minute";
};

/** The person's question. onEdit(text): given for the last question only */
export function Question({ msg, onEdit }) {
  const [draft, setDraft] = useState(null);
  if (draft !== null)
    return (
      <Box sx={{ mb: 3 }}>
        <TextField fullWidth multiline maxRows={12} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} inputProps={{ "aria-label": "Edit your question" }} />
        <Stack direction="row" justifyContent="flex-end" gap={1} mt={1}>
          <Button size="small" onClick={() => setDraft(null)}>
            Cancel
          </Button>
          <Button
            size="small"
            variant="contained"
            disabled={!draft.trim()}
            onClick={() => {
              onEdit(draft.trim());
              setDraft(null);
            }}
          >
            Ask again
          </Button>
        </Stack>
      </Box>
    );
  return (
    <Box sx={{ mb: 3, display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
      <Box sx={{ px: 2, py: 1.25, maxWidth: { xs: "92%", md: "80%" }, color: "#fff", background: `linear-gradient(135deg, ${BEE.blue}, #0a2a6e)`, borderRadius: "20px 20px 6px 20px", boxShadow: "0 4px 14px rgba(6,80,163,0.22)", overflowWrap: "anywhere" }}>
        <Typography sx={{ whiteSpace: "pre-wrap", fontSize: 15 }}>{msg.content}</Typography>
      </Box>
      {onEdit && (
        <Action title="Edit and ask again" onClick={() => setDraft(msg.content)}>
          <EditIcon fontSize="inherit" />
        </Action>
      )}
    </Box>
  );
}

/** An answer. onRetry: given for the last answer only; onRate(1 | -1 | 0) */
export function Answer({ msg, seconds, onRetry, onRate }) {
  const writing = msg.status === "writing";
  const failed = msg.status === "failed";
  const note = { stopped: "Stopped", cut: "Cut short at the length limit. Ask “continue” for the rest", failed: msg.error || "No answer: the model could not be reached" }[msg.status];
  return (
    <Stack direction="row" gap={1.5} sx={{ mb: 3 }}>
      <BeeIcon size={36} sx={{ display: { xs: "none", sm: "block" }, mt: 0.5 }} />
      <Box sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", px: 2, py: 1.5, bgcolor: "#fff", border: "1px solid rgba(6,19,64,0.08)", borderRadius: "6px 20px 20px 20px", boxShadow: "0 2px 10px rgba(6,19,64,0.05)" }}>
        {msg.content && <MarkdownText text={msg.content} />}
        {writing && !msg.content && (
          <Stack direction="row" alignItems="center" gap={1.5} role="status">
            <Dots />
            <Typography color="text.secondary" sx={{ fontSize: 15 }}>
              {waitText(seconds, msg.ahead)}… {seconds > 2 ? `${seconds} s` : ""}
            </Typography>
          </Stack>
        )}
        {note && (
          <Typography variant="body2" color={failed ? "error.main" : "text.secondary"}>
            {note}
          </Typography>
        )}
        {!writing && (
          <Stack direction="row" alignItems="center" flexWrap="wrap" sx={{ ml: -0.6, mt: 0.25 }}>
            {msg.content && <CopyButton text={msg.content} />}
            {onRetry && (
              <Action title="Try again" onClick={onRetry}>
                <ReplayIcon fontSize="inherit" />
              </Action>
            )}
            {msg.content && msg.id && onRate && (
              <>
                <Action title="Helpful" onClick={() => onRate(msg.feedback === 1 ? 0 : 1)}>
                  {msg.feedback === 1 ? <ThumbUpIcon fontSize="inherit" color="primary" /> : <ThumbUpOutlinedIcon fontSize="inherit" />}
                </Action>
                <Action title="Not helpful" onClick={() => onRate(msg.feedback === -1 ? 0 : -1)}>
                  {msg.feedback === -1 ? <ThumbDownIcon fontSize="inherit" color="error" /> : <ThumbDownOutlinedIcon fontSize="inherit" />}
                </Action>
              </>
            )}
            {msg.content && msg.seconds != null && (
              <Typography variant="caption" color="text.secondary" sx={{ ml: 0.5 }}>
                {Number(msg.seconds)} s
              </Typography>
            )}
          </Stack>
        )}
      </Box>
    </Stack>
  );
}
