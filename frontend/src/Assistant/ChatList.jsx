import { useState } from "react";
import dayjs from "dayjs";
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, List, ListItem, ListItemButton, ListItemText,
  Menu, MenuItem, TextField, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import ForumOutlinedIcon from "@mui/icons-material/ForumOutlined";
import ConfirmationDialog from "../common/ConfirmationDialog";
import BeeIcon, { BEE } from "./BeeIcon";

const SOFT = "rgba(255,255,255,0.72)";

const groupOf = (when) => {
  const days = dayjs().startOf("day").diff(dayjs(when).startOf("day"), "day");
  return days < 1 ? "Today" : days < 2 ? "Yesterday" : days < 8 ? "Last 7 days" : "Older";
};

/** The side panel: the start page, the person's own chats (new, search, open, rename, delete); onHistory: for Administration */
export default function ChatList({ chats, openId, search, onSearch, onNew, onOpen, onRename, onDelete, onHistory, keepMonths }) {
  const [menu, setMenu] = useState(null); // { anchor, chat }
  const [renaming, setRenaming] = useState(null); // { chat, title }
  const [deleting, setDeleting] = useState(null);
  const groups = [];
  for (const chat of chats || []) {
    const name = groupOf(chat.last_at);
    if (groups[groups.length - 1]?.name !== name) groups.push({ name, chats: [] });
    groups[groups.length - 1].chats.push(chat);
  }
  const saveName = () => {
    onRename(renaming.chat, renaming.title.trim());
    setRenaming(null);
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", p: 1.5, minHeight: 0, color: "#fff", background: `linear-gradient(170deg, ${BEE.navy} 0%, #0a2a6e 60%, ${BEE.blue} 130%)` }}>
      <Box
        component="button"
        type="button"
        onClick={onNew}
        title="Go to the start page"
        sx={{ display: "flex", alignItems: "center", gap: 1.25, p: 0.75, mb: 1.5, border: 0, borderRadius: 2.5, font: "inherit", color: "inherit", textAlign: "left", bgcolor: "transparent", cursor: "pointer", "&:hover, &:focus-visible": { bgcolor: "rgba(255,255,255,0.08)", outline: "none" } }}
      >
        <BeeIcon size={42} />
        <Box>
          <Typography fontWeight={700} sx={{ fontSize: 17, lineHeight: 1.2 }}>
            Ask Lab Bee
          </Typography>
          <Typography variant="caption" sx={{ color: SOFT }}>
            The lab's own AI · beta
          </Typography>
        </Box>
      </Box>
      <Button
        variant="contained"
        disableElevation
        startIcon={<AddIcon />}
        onClick={onNew}
        fullWidth
        sx={{ borderRadius: 2.5, py: 1, textTransform: "none", fontWeight: 700, color: BEE.navy, bgcolor: BEE.yellow, "&:hover": { bgcolor: "#ffd54a" } }}
      >
        New chat
      </Button>
      <TextField
        size="small"
        fullWidth
        placeholder="Search your chats"
        value={search}
        onChange={(e) => onSearch(e.target.value)}
        sx={{ my: 1.5, "& .MuiOutlinedInput-root": { color: "#fff", borderRadius: 2.5, bgcolor: "rgba(255,255,255,0.09)" }, "& fieldset": { borderColor: "transparent" }, "& input::placeholder": { color: "#fff", opacity: 0.72 } }}
        inputProps={{ "aria-label": "Search your chats" }}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" sx={{ color: SOFT }} />
            </InputAdornment>
          ),
          endAdornment: search && (
            <IconButton size="small" onClick={() => onSearch("")} aria-label="Clear the search">
              <ClearIcon fontSize="small" sx={{ color: SOFT }} />
            </IconButton>
          ),
        }}
      />
      <Box sx={{ flex: 1, overflowY: "auto", minHeight: 0, mx: -0.5, scrollbarWidth: "thin", scrollbarColor: "rgba(255,255,255,0.3) transparent" }}>
        {chats && !chats.length && (
          <Typography variant="body2" sx={{ px: 1, color: SOFT }}>
            {search ? "No chat matches." : "Your chats will be listed here."}
          </Typography>
        )}
        {groups.map((g) => (
          <Box key={g.name} mb={1}>
            <Typography variant="caption" fontWeight={600} sx={{ px: 1, color: SOFT }}>
              {g.name}
            </Typography>
            <List dense disablePadding>
              {g.chats.map((chat) => (
                <ListItem
                  key={chat.id}
                  disablePadding
                  secondaryAction={
                    <IconButton edge="end" size="small" aria-label={`Rename or delete ${chat.title}`} onClick={(e) => setMenu({ anchor: e.currentTarget, chat })}>
                      <MoreHorizIcon fontSize="small" sx={{ color: SOFT }} />
                    </IconButton>
                  }
                >
                  <ListItemButton selected={chat.id === openId} onClick={() => onOpen(chat.id)} sx={{ borderRadius: 2, py: 0.6, px: 1, "&:hover": { bgcolor: "rgba(255,255,255,0.08)" }, "&.Mui-selected, &.Mui-selected:hover": { bgcolor: "rgba(255,255,255,0.18)" } }}>
                    <ListItemText primary={chat.title} primaryTypographyProps={{ noWrap: true, fontSize: 14 }} />
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          </Box>
        ))}
      </Box>

      {onHistory && (
        <Button onClick={onHistory} startIcon={<ForumOutlinedIcon />} fullWidth sx={{ mt: 1, justifyContent: "flex-start", px: 1.5, borderRadius: 2.5, textTransform: "none", color: "#fff", bgcolor: "rgba(255,255,255,0.09)", "&:hover": { bgcolor: "rgba(255,255,255,0.18)" } }}>
          Everyone's chats
        </Button>
      )}

      <Menu open={!!menu} anchorEl={menu?.anchor} onClose={() => setMenu(null)}>
        <MenuItem
          onClick={() => {
            setRenaming({ chat: menu.chat, title: menu.chat.title });
            setMenu(null);
          }}
        >
          Rename
        </MenuItem>
        <MenuItem
          onClick={() => {
            setDeleting(menu.chat);
            setMenu(null);
          }}
        >
          Delete
        </MenuItem>
      </Menu>

      <Dialog open={!!renaming} onClose={() => setRenaming(null)} fullWidth maxWidth="xs">
        <DialogTitle>Rename the chat</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            sx={{ mt: 1 }}
            value={renaming?.title ?? ""}
            onChange={(e) => setRenaming({ ...renaming, title: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && renaming.title.trim() && saveName()}
            inputProps={{ maxLength: 200, "aria-label": "Name of the chat" }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRenaming(null)}>Cancel</Button>
          <Button variant="contained" disabled={!renaming?.title.trim()} onClick={saveName}>
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          onDelete(deleting);
          setDeleting(null);
        }}
        dialogTitle="Delete this chat?"
        contentText={`“${deleting?.title || ""}” is removed from your list. Administration can still read it until ${keepMonths} months after its last message, when it is deleted for good.`}
        confirmButtonText="Delete"
        cancelButtonText="Cancel"
      />
    </Box>
  );
}
