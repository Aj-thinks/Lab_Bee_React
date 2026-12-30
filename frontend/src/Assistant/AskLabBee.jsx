import { useCallback, useContext, useEffect, useRef, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { Alert, Box, Button, Drawer, IconButton, Paper, Stack, TextField, Tooltip, Typography } from "@mui/material";
import { keyframes } from "@mui/system";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import HomeRoundedIcon from "@mui/icons-material/HomeRounded";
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
import BeeIcon, { BEE } from "./BeeIcon";

const API = `${serverBaseAddress}/api/assistant`;
const errorOf = (err, fallback) => err.response?.data?.error || fallback;

const float = keyframes`0%, 100% { transform: translateY(0); } 50% { transform: translateY(-8px); }`;
const pulse = keyframes`0% { box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.5); } 70%, 100% { box-shadow: 0 0 0 7px rgba(34, 197, 94, 0); }`;
const calm = "@media (prefers-reduced-motion: reduce)";

// What most people come for: each puts the start of a question in the box
const STARTERS = [
  { icon: <EmailOutlinedIcon />, title: "Write an email", color: "#2a78d6", hint: "To a customer or a colleague", text: "Write a short, polite email to a customer. It should say: " },
  { icon: <ScienceOutlinedIcon />, title: "Explain a test", color: "#0d9488", hint: "A method or a term in simple words", text: "Explain in simple words: " },
  { icon: <AutoFixHighIcon />, title: "Improve my text", color: "#7c3aed", hint: "Clearer and more polite", text: "Make this text clearer and more polite:\n\n" },
  { icon: <ShortTextIcon />, title: "Summarise text", color: "#d97706", hint: "Long text in a few points", text: "Summarise this text in a few points:\n\n" },
];

function Chat({ active, name, onHistory }) {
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
    if (box && follow.current) box.scrollTop = messages.length ? box.scrollHeight : 0;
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
  const atHome = !chat && !messages.length;
  const tooLong = input.length > status.max_chars;
  const list = (
    <ChatList
      chats={chats}
      openId={chat?.id}
      search={search}
      onSearch={setSearch}
      onNew={newChat}
      onOpen={openChat}
      onRename={rename}
      onDelete={remove}
      onHistory={onHistory}
      keepMonths={status.keep_months}
    />
  );

  return (
    <Box
      sx={{
        display: active ? "flex" : "none",
        flex: 1,
        minHeight: 0,
        overflow: "hidden",
        borderRadius: { xs: 3, md: 4 },
        bgcolor: "#fff",
        boxShadow: "0 1px 3px rgba(6,19,64,0.12), 0 12px 32px rgba(6,19,64,0.10)",
      }}
    >
      <Box sx={{ width: 280, flexShrink: 0, display: { xs: "none", md: "block" } }}>{list}</Box>
      <Drawer open={listOpen} onClose={() => setListOpen(false)} sx={{ display: { md: "none" }, zIndex: 1300 }} PaperProps={{ sx: { width: 290, textAlign: "left" } }}>
        {list}
      </Drawer>

      <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", background: "radial-gradient(900px 420px at 85% -10%, #dcebff 0%, transparent 70%), radial-gradient(700px 380px at 0% 110%, #fff4cf 0%, transparent 70%), #fbfcfe" }}>
        <Stack direction="row" alignItems="center" gap={1} sx={{ px: { xs: 1.5, md: 2.5 }, py: 1.25 }}>
          <IconButton onClick={() => setListOpen(true)} sx={{ display: { md: "none" }, ml: -0.5 }} aria-label="Your chats">
            <MenuIcon />
          </IconButton>
          {!atHome && (
            <Button
              onClick={newChat}
              startIcon={<HomeRoundedIcon />}
              sx={{ flexShrink: 0, borderRadius: 5, px: 1.75, textTransform: "none", fontWeight: 600, color: BEE.blue, bgcolor: "rgba(6,80,163,0.08)", "&:hover": { bgcolor: "rgba(6,80,163,0.16)" } }}
            >
              Home
            </Button>
          )}
          <Typography fontWeight={600} noWrap sx={{ flex: 1, minWidth: 0, color: BEE.navy }}>
            {chat?.title || (atHome ? "" : "New chat")}
          </Typography>
          <Tooltip title={status.online ? `Model: ${status.model}. It runs in the lab; nothing is sent outside.` : "Click to check again"}>
            <Box
              component="button"
              type="button"
              onClick={checkStatus}
              sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0, border: 0, borderRadius: 5, px: 1.5, py: 0.6, font: "inherit", fontSize: 13, fontWeight: 600, color: BEE.navy, bgcolor: "rgba(255,255,255,0.85)", boxShadow: "0 1px 4px rgba(6,19,64,0.14)", cursor: "pointer" }}
            >
              <Box
                sx={{
                  width: 8, height: 8, borderRadius: "50%", bgcolor: status.loading ? "#9ca3af" : status.online ? "#22c55e" : "#dc2626",
                  animation: status.online ? `${pulse} 2s infinite` : "none", [calm]: { animation: "none" },
                }}
              />
              {status.loading ? "Checking…" : status.online ? "Online" : "Offline"}
            </Box>
          </Tooltip>
        </Stack>

        <Box
          ref={scrollRef}
          onScroll={(e) => {
            const b = e.currentTarget;
            follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80;
          }}
          sx={{ flex: 1, overflowY: "auto", minHeight: 0, px: { xs: 2, md: 4 }, py: { xs: 1, md: 2 } }}
        >
          <Box sx={{ maxWidth: 820, mx: "auto", ...(atHome ? { minHeight: "100%", display: "flex", flexDirection: "column", justifyContent: "center" } : {}) }}>
            {atHome ? (
              <Box sx={{ textAlign: "center", py: 1 }}>
                <BeeIcon
                  size={104}
                  sx={{ width: { xs: 76, md: 104 }, height: { xs: 76, md: 104 }, mt: 1, mx: "auto", mb: 2.5, boxShadow: "0 18px 40px rgba(6,80,163,0.35)", animation: `${float} 4.5s ease-in-out infinite`, [calm]: { animation: "none" } }}
                />
                <Typography component="h1" sx={{ fontSize: { xs: 26, md: 34 }, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.2, color: BEE.navy }}>
                  Hi{name ? ` ${name}` : ""}, how can I help?
                </Typography>
                <Typography color="text.secondary" sx={{ mt: 1, mb: { xs: 2.5, md: 4 }, mx: "auto", maxWidth: 560 }}>
                  Ask a question or paste some text. I can't see Lab Bee's job cards, quotations, emails or documents yet.
                </Typography>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5 }}>
                  {STARTERS.map((s) => (
                    <Box
                      key={s.title}
                      component="button"
                      type="button"
                      onClick={() => {
                        setInput(s.text);
                        focusInput();
                      }}
                      sx={{
                        p: { xs: 1.25, md: 2 }, display: "flex", gap: 1.75, alignItems: "center", textAlign: "left", font: "inherit", cursor: "pointer",
                        border: "1px solid rgba(6,19,64,0.08)", borderRadius: 3, bgcolor: "rgba(255,255,255,0.9)", transition: "transform .18s, box-shadow .18s, border-color .18s",
                        "&:hover, &:focus-visible": { transform: "translateY(-3px)", borderColor: s.color, boxShadow: `0 10px 24px ${s.color}2e`, outline: "none" },
                        [calm]: { transition: "none", "&:hover, &:focus-visible": { transform: "none", borderColor: s.color } },
                      }}
                    >
                      <Box sx={{ color: s.color, bgcolor: `${s.color}1a`, borderRadius: 2.5, width: 44, height: 44, display: "grid", placeItems: "center", flexShrink: 0 }}>{s.icon}</Box>
                      <Box>
                        <Typography fontWeight={700} color={BEE.navy}>
                          {s.title}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {s.hint}
                        </Typography>
                      </Box>
                    </Box>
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

        <Box sx={{ px: { xs: 1.5, md: 4 }, pb: 1.5, pt: 0.5 }}>
          <Box sx={{ maxWidth: 820, mx: "auto" }}>
            {error && (
              <Alert severity="error" onClose={() => setError("")} sx={{ mb: 1, borderRadius: 3 }}>
                {error}
              </Alert>
            )}
            {!status.loading && !status.online && !error && (
              <Alert severity="warning" sx={{ mb: 1, borderRadius: 3 }}>
                Ask Lab Bee is offline: the lab's AI PC is switched off or can't be reached. You can still read your earlier chats.
              </Alert>
            )}
            <Paper
              elevation={0}
              sx={{
                p: 1, pl: 2.5, display: "flex", alignItems: "flex-end", gap: 1, borderRadius: "26px", border: "1.5px solid rgba(6,80,163,0.18)", boxShadow: "0 8px 28px rgba(6,19,64,0.10)",
                transition: "border-color .18s, box-shadow .18s", "&:focus-within": { borderColor: BEE.blue, boxShadow: "0 8px 28px rgba(6,80,163,0.22)" },
              }}
            >
              <TextField
                inputRef={inputRef}
                fullWidth
                multiline
                maxRows={10}
                variant="standard"
                placeholder="Ask Lab Bee anything…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                autoFocus
                InputProps={{ disableUnderline: true, sx: { py: 0.9 } }}
                inputProps={{ "aria-label": "Your question" }}
              />
              {busy ? (
                <Tooltip title="Stop the answer">
                  <IconButton aria-label="Stop" onClick={() => run.current?.stop.abort()} sx={{ width: 42, height: 42, flexShrink: 0, color: "#fff", bgcolor: BEE.navy, "&:hover": { bgcolor: "#0d2266" } }}>
                    <StopIcon />
                  </IconButton>
                </Tooltip>
              ) : (
                <Tooltip title="Send (Enter)">
                  <span>
                    <IconButton
                      aria-label="Send"
                      onClick={() => send()}
                      disabled={!input.trim() || tooLong}
                      sx={{ width: 42, height: 42, flexShrink: 0, color: BEE.navy, bgcolor: BEE.yellow, "&:hover": { bgcolor: "#ffd54a" }, "&.Mui-disabled": { bgcolor: "#e9edf3" } }}
                    >
                      <ArrowUpwardIcon />
                    </IconButton>
                  </span>
                </Tooltip>
              )}
            </Paper>
            {input.length > status.max_chars * 0.8 && (
              <Typography variant="caption" display="block" textAlign="right" color={tooLong ? "error.main" : "text.secondary"}>
                {input.length.toLocaleString("en-IN")} of at most {status.max_chars.toLocaleString("en-IN")} characters
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary" display="block" textAlign="center" mt={0.75}>
              <b>Chats are saved and Administration can read them.</b> Answers can be wrong: check values from standards.
            </Typography>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

/** Ask Lab Bee (beta): a chat with the lab's own AI model; for Administration also everyone's chats */
export default function AskLabBee() {
  const { access, loggedInUser } = useContext(UserContext);
  const [history, setHistory] = useState(false);
  const isAdmin = !!access?.isAdmin;
  const chatShown = !history || !isAdmin;
  return (
    <Box sx={{ textAlign: "left", display: "flex", flexDirection: "column", ...(chatShown ? { height: { xs: "calc(100dvh - 165px)", md: "calc(100vh - 105px)" }, minHeight: 440 } : {}) }}>
      {/* stays in place behind the history, so that an answer being written goes on */}
      <Chat active={chatShown} name={String(loggedInUser || "").trim().split(/\s+/)[0]} onHistory={isAdmin ? () => setHistory(true) : undefined} />
      {!chatShown && (
        <>
          <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap" mb={2}>
            <BeeIcon size={40} />
            <Box sx={{ flex: 1, minWidth: 200 }}>
              <Typography variant="h5" fontWeight={700} color={BEE.navy}>
                Everyone's chats
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Ask Lab Bee, for Administration only
              </Typography>
            </Box>
            <Button variant="contained" startIcon={<ArrowBackIcon />} onClick={() => setHistory(false)}>
              Back to the chat
            </Button>
          </Stack>
          <ChatHistoryAdmin />
        </>
      )}
    </Box>
  );
}
