import { useCallback, useContext, useEffect, useRef, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { Alert, Box, Button, Chip, Drawer, IconButton, Paper, Stack, Tab, Tabs, TextField, Tooltip, Typography } from "@mui/material";
import SmartToyIcon from "@mui/icons-material/SmartToy";
import SendIcon from "@mui/icons-material/Send";
import StopIcon from "@mui/icons-material/Stop";
import MenuIcon from "@mui/icons-material/Menu";
import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import ScienceOutlinedIcon from "@mui/icons-material/ScienceOutlined";
import AutoFixHighIcon from "@mui/icons-material/AutoFixHigh";
import ShortTextIcon from "@mui/icons-material/ShortText";
import { serverBaseAddress } from "../Pages/APIPage";
import { UserContext } from "../Pages/UserContext";
import { Answer, Question } from "./ChatMessage";
import ChatList from "./ChatList";
import ChatHistoryAdmin from "./ChatHistoryAdmin";

const API = `${serverBaseAddress}/api/assistant`;
const HEADING = "#003366";
const errorOf = (err, fallback) => err.response?.data?.error || fallback;

// What most people come for: each puts the start of a question in the box
const STARTERS = [
  { icon: <EmailOutlinedIcon />, title: "Write an email", hint: "To a customer or a colleague", text: "Write a short, polite email to a customer. It should say: " },
  { icon: <ScienceOutlinedIcon />, title: "Explain a test", hint: "A method or a term in simple words", text: "Explain in simple words: " },
  { icon: <AutoFixHighIcon />, title: "Improve my text", hint: "Clearer and more polite", text: "Make this text clearer and more polite:\n\n" },
  { icon: <ShortTextIcon />, title: "Summarise text", hint: "Long text in a few points", text: "Summarise this text in a few points:\n\n" },
];

function Chat({ active }) {
  const [status, setStatus] = useState({ loading: true, online: false, max_chars: 6000, keep_months: 12 });
  const [chats, setChats] = useState(null);
  const [search, setSearch] = useState("");
  const [listOpen, setListOpen] = useState(false); // the list as a panel, on small screens
  const [chat, setChat] = useState(null); // { id, title }; null: a new chat
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const run = useRef(null); // the answer being written: { stop }
  const opening = useRef(0);
  const scrollRef = useRef(null);
  const follow = useRef(true); // keep the newest words in view, unless the person scrolled up
  const inputRef = useRef(null);

  const checkStatus = useCallback(
    () =>
      axios
        .get(`${API}/status`)
        .then((r) => setStatus({ loading: false, ...r.data }))
        .catch(() => setStatus((s) => ({ ...s, loading: false, online: false }))),
    [],
  );
  useEffect(() => {
    checkStatus();
    return () => {
      run.current?.stop.abort(); // leaving the page stops the answer
      run.current = null;
    };
  }, [checkStatus]);

  const asked = useRef(0);
  const loadChats = useCallback(() => {
    const no = ++asked.current;
    return axios
      .get(`${API}/chats`, { params: search.trim() ? { q: search.trim() } : {} })
      .then((r) => no === asked.current && setChats(r.data))
      .catch((err) => no === asked.current && toast.error(errorOf(err, "Could not load your chats")));
  }, [search]);
  useEffect(() => {
    const t = setTimeout(loadChats, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [loadChats, search]);
  const loadChatsRef = useRef(loadChats);
  loadChatsRef.current = loadChats;

  useEffect(() => {
    const box = scrollRef.current;
    if (box && follow.current) box.scrollTop = box.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (!busy) return undefined;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const focusInput = () => setTimeout(() => inputRef.current?.focus(), 0);

  // Leave the chat shown: its answer, if one is being written, stops
  const leave = () => {
    run.current?.stop.abort();
    run.current = null;
    opening.current += 1;
    setBusy(false);
    setError("");
    setListOpen(false);
    follow.current = true;
  };
  const newChat = () => {
    leave();
    setChat(null);
    setMessages([]);
    focusInput();
  };
  const openChat = (id) => {
    leave();
    const no = opening.current;
    axios
      .get(`${API}/chats/${id}`)
      .then((r) => {
        if (no !== opening.current) return;
        setChat({ id: r.data.id, title: r.data.title });
        setMessages(r.data.messages);
        focusInput();
      })
      .catch((err) => no === opening.current && toast.error(errorOf(err, "Could not open the chat")));
  };

  // replaceFrom: the question (one of the messages) that is edited or asked again
  async function send(textArg, replaceFrom = null) {
    const text = String(textArg ?? input).trim();
    if (!text || busy) return;
    if (text.length > status.max_chars) {
      setError(`The message is too long (${text.length.toLocaleString("en-IN")} characters, at most ${status.max_chars.toLocaleString("en-IN")}).`);
      return;
    }
    const before = messages;
    const kept = replaceFrom ? before.slice(0, before.indexOf(replaceFrom)) : before;
    const mine = { stop: new AbortController() };
    run.current = mine;
    const live = () => run.current === mine; // false once another chat is shown
    const update = (patch) => live() && setMessages((list) => [...list.slice(0, -1), { ...list[list.length - 1], ...patch(list[list.length - 1]) }]);

    setError("");
    if (!replaceFrom) setInput("");
    follow.current = true;
    setMessages([...kept, { role: "user", content: text }, { role: "assistant", content: "", status: "writing" }]);
    setBusy(true);
    let started = false; // saved on the server
    let ended = false;

    const onEvent = (event) => {
      if (event.type === "start") {
        started = true;
        if (live()) {
          setChat(event.chat);
          setMessages((list) => [
            ...list.slice(0, -2),
            { ...list[list.length - 2], id: event.question_id },
            { ...list[list.length - 1], id: event.answer_id, ahead: event.ahead },
          ]);
        }
        loadChatsRef.current();
      } else if (event.type === "text") update((m) => ({ content: m.content + event.text }));
      else if (event.type === "end") {
        ended = true;
        update(() => ({ status: event.status, seconds: event.seconds, error: event.error }));
        if (event.status === "failed") checkStatus();
      }
    };

    try {
      const res = await fetch(`${API}/chat`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, chat_id: chat?.id, replace_from: replaceFrom?.id }),
        signal: mine.stop.signal,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || body.message || `Ask Lab Bee answered with an error (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        rest += decoder.decode(value, { stream: true });
        const lines = rest.split("\n");
        rest = lines.pop();
        lines.filter(Boolean).forEach((line) => onEvent(JSON.parse(line)));
      }
      if (!ended) throw new Error("The connection was lost");
    } catch (err) {
      if (err.name === "AbortError") {
        update(() => ({ status: "stopped" }));
        // stopped before the server told the chat's number: it may be saved all the same
        if (!started) setTimeout(() => loadChatsRef.current(), 800);
      } else if (started) update(() => ({ status: "failed", error: `${err.message}. Please try again.` }));
      else if (live()) {
        // nothing was saved: back to how it was, with the question in the box
        setMessages(before);
        if (!replaceFrom) setInput(text);
        setError(err instanceof TypeError ? "Lab Bee can't be reached. Check your connection and try again." : err.message);
      }
    } finally {
      if (live()) {
        run.current = null;
        setBusy(false);
        focusInput();
      }
    }
  }

  const rate = (msg, value) => {
    const set = (feedback) => setMessages((list) => list.map((m) => (m.id === msg.id && m.role === "assistant" ? { ...m, feedback } : m)));
    set(value || null);
    axios.post(`${API}/messages/${msg.id}/feedback`, { value }).catch((err) => {
      set(msg.feedback);
      toast.error(errorOf(err, "Could not save your rating"));
    });
  };
  const rename = (item, title) =>
    axios
      .put(`${API}/chats/${item.id}`, { title })
      .then(() => {
        setChat((c) => (c?.id === item.id ? { ...c, title } : c));
        loadChats();
      })
      .catch((err) => toast.error(errorOf(err, "Could not rename the chat")));
  const remove = (item) =>
    axios
      .delete(`${API}/chats/${item.id}`)
      .then(() => {
        if (chat?.id === item.id) newChat();
        loadChats();
      })
      .catch((err) => toast.error(errorOf(err, "Could not delete the chat")));

  const lastQuestion = [...messages].reverse().find((m) => m.role === "user");
  const canRedo = !busy && lastQuestion?.id;
  const list = (
    <ChatList chats={chats} openId={chat?.id} search={search} onSearch={setSearch} onNew={newChat} onOpen={openChat} onRename={rename} onDelete={remove} keepMonths={status.keep_months} />
  );

  return (
    <Paper variant="outlined" sx={{ display: active ? "flex" : "none", flex: 1, minHeight: 0, overflow: "hidden", borderRadius: 2 }}>
      <Box sx={{ width: 270, flexShrink: 0, borderRight: 1, borderColor: "divider", bgcolor: "#f6f8fb", display: { xs: "none", md: "block" } }}>{list}</Box>
      <Drawer open={listOpen} onClose={() => setListOpen(false)} sx={{ display: { md: "none" }, zIndex: 1300 }} PaperProps={{ sx: { width: 290, textAlign: "left" } }}>
        {list}
      </Drawer>

      <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <Stack direction="row" alignItems="center" gap={1} sx={{ px: 2, py: 1, borderBottom: 1, borderColor: "divider" }}>
          <IconButton onClick={() => setListOpen(true)} sx={{ display: { md: "none" }, ml: -1 }} aria-label="Your chats">
            <MenuIcon />
          </IconButton>
          <Typography fontWeight={600} noWrap sx={{ flex: 1, minWidth: 0 }}>
            {chat?.title || "New chat"}
          </Typography>
          <Tooltip title={status.online ? `Model: ${status.model}. It runs in the lab; nothing is sent outside.` : "Click to check again"}>
            <Chip
              size="small"
              variant="outlined"
              color={status.loading ? "default" : status.online ? "success" : "error"}
              label={status.loading ? "Checking…" : status.online ? "Online" : "Offline"}
              onClick={checkStatus}
            />
          </Tooltip>
        </Stack>

        <Box
          ref={scrollRef}
          onScroll={(e) => {
            const b = e.currentTarget;
            follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80;
          }}
          sx={{ flex: 1, overflowY: "auto", minHeight: 0, px: { xs: 2, md: 4 }, py: 3 }}
        >
          <Box sx={{ maxWidth: 820, mx: "auto" }}>
            {!messages.length ? (
              <Box sx={{ pt: { xs: 0, md: 5 } }}>
                <Typography variant="h5" fontWeight={700} color={HEADING}>
                  How can I help?
                </Typography>
                <Typography color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>
                  Ask a question or paste some text. I can't see Lab Bee's job cards, quotations, emails or documents yet.
                </Typography>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}>
                  {STARTERS.map((s) => (
                    <Paper
                      key={s.title}
                      variant="outlined"
                      component="button"
                      type="button"
                      onClick={() => {
                        setInput(s.text);
                        focusInput();
                      }}
                      sx={{
                        p: 1.75, display: "flex", gap: 1.5, alignItems: "center", textAlign: "left", font: "inherit", cursor: "pointer", bgcolor: "background.paper",
                        "&:hover, &:focus-visible": { borderColor: "primary.main", bgcolor: "#f3f8ff" },
                      }}
                    >
                      <Box sx={{ color: "primary.main", display: "flex" }}>{s.icon}</Box>
                      <Box>
                        <Typography fontWeight={600}>{s.title}</Typography>
                        <Typography variant="body2" color="text.secondary">
                          {s.hint}
                        </Typography>
                      </Box>
                    </Paper>
                  ))}
                </Box>
              </Box>
            ) : (
              messages.map((m, i) =>
                m.role === "user" ? (
                  <Question key={m.id ? `m${m.id}` : `i${i}`} msg={m} onEdit={canRedo && m === lastQuestion ? (text) => send(text, m) : undefined} />
                ) : (
                  <Answer
                    key={m.id ? `m${m.id}` : `i${i}`}
                    msg={m}
                    seconds={seconds}
                    onRetry={canRedo && i === messages.length - 1 ? () => send(lastQuestion.content, lastQuestion) : undefined}
                    onRate={(value) => rate(m, value)}
                  />
                ),
              )
            )}
          </Box>
        </Box>

        <Box sx={{ px: { xs: 1.5, md: 4 }, pb: 1.5 }}>
          <Box sx={{ maxWidth: 820, mx: "auto" }}>
            {error && (
              <Alert severity="error" onClose={() => setError("")} sx={{ mb: 1 }}>
                {error}
              </Alert>
            )}
            {!status.loading && !status.online && !error && (
              <Alert severity="warning" sx={{ mb: 1 }}>
                Ask Lab Bee is offline: the lab's AI PC is switched off or can't be reached. You can still read your earlier chats.
              </Alert>
            )}
            <Paper variant="outlined" sx={{ p: 1, pl: 2, display: "flex", alignItems: "flex-end", gap: 1, borderRadius: 3, "&:focus-within": { borderColor: "primary.main" } }}>
              <TextField
                inputRef={inputRef}
                fullWidth
                multiline
                maxRows={10}
                variant="standard"
                placeholder="Type your question"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                autoFocus
                InputProps={{ disableUnderline: true, sx: { py: 0.75 } }}
                inputProps={{ "aria-label": "Your question" }}
              />
              {busy ? (
                <Button variant="outlined" color="inherit" startIcon={<StopIcon />} onClick={() => run.current?.stop.abort()} sx={{ flexShrink: 0 }}>
                  Stop
                </Button>
              ) : (
                <Button variant="contained" endIcon={<SendIcon />} onClick={() => send()} disabled={!input.trim() || input.length > status.max_chars} sx={{ flexShrink: 0 }}>
                  Send
                </Button>
              )}
            </Paper>
            {input.length > status.max_chars * 0.8 && (
              <Typography variant="caption" display="block" textAlign="right" color={input.length > status.max_chars ? "error.main" : "text.secondary"}>
                {input.length.toLocaleString("en-IN")} of at most {status.max_chars.toLocaleString("en-IN")} characters
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary" display="block" textAlign="center" mt={0.75}>
              <b>Chats are saved and Administration can read them.</b> Answers can be wrong: check values from standards.
            </Typography>
          </Box>
        </Box>
      </Box>
    </Paper>
  );
}

/** Ask Lab Bee (beta): a chat with the lab's own AI model; for Administration also everyone's chats */
export default function AskLabBee() {
  const { access } = useContext(UserContext);
  const [tab, setTab] = useState("chat");
  const isAdmin = !!access?.isAdmin;
  const chatShown = tab === "chat" || !isAdmin;
  return (
    <Box sx={{ textAlign: "left", display: "flex", flexDirection: "column", ...(chatShown ? { height: { xs: "calc(100dvh - 165px)", md: "calc(100vh - 105px)" }, minHeight: 440 } : {}) }}>
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" mb={1}>
        <SmartToyIcon sx={{ color: HEADING }} />
        <Typography variant="h5" fontWeight={700} color={HEADING}>
          Ask Lab Bee
        </Typography>
        <Chip label="beta" size="small" />
        {isAdmin && (
          <Tabs value={tab} onChange={(e, v) => setTab(v)} sx={{ ml: { sm: "auto" }, minHeight: 40 }}>
            <Tab value="chat" label="Chat" sx={{ minHeight: 40 }} />
            <Tab value="history" label="Chat history" sx={{ minHeight: 40 }} />
          </Tabs>
        )}
      </Stack>
      <Chat active={chatShown} />
      {!chatShown && <ChatHistoryAdmin />}
    </Box>
  );
}
