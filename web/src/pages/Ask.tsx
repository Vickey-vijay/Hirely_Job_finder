import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorText, type ChatMessage } from "../api";
import { useAccount } from "../account";
import { AppFrame, ErrorLine, Loading, useApp } from "../components/app";
import { supportAddress } from "../components/public";
import Pet from "../design/Pet";
import { AI_SOON, AI_TOOLS_LIVE } from "../features";

type Mode = "resume" | "interview";
const MAX = 1000;
const MODES: [Mode, string][] = [["resume", "My resume"], ["interview", "Interviews"]];

/** Ask the team. Replies are plain text: no HTML, no links are turned into anchors, nothing is injected. */
export default function Ask() {
  const { account, config } = useAccount();
  const { refreshCredits } = useApp();
  const [mode, setMode] = useState<Mode>("resume");
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [blockedNote, setBlockedNote] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const sentNow = useRef(false);

  const load = async (m: Mode) => {
    setError(""); setMessages(null);
    try {
      const r = await api.chat(m);
      setMessages(r.messages);
      setBalance(r.balance);
    } catch (e) { setError(errorText(e)); setMessages([]); }
  };
  useEffect(() => { void load(mode); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  // Scroll only after the person sends, so the page does not jump when it opens.
  useEffect(() => { if (sentNow.current) endRef.current?.scrollIntoView({ block: "end" }); }, [messages?.length, busy]);

  if (!account || !config) return <AppFrame><Loading label="Opening the chat" /></AppFrame>;

  const blocked = !AI_TOOLS_LIVE ? AI_SOON : !config.ai ? "AI features are not switched on yet." : !account.subscription ? "The team chat is part of Basic and Plus. Choose a plan to start." : "";
  const support = supportAddress(config);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const msg = text.trim();
    if (!msg || busy) return;
    if (msg.length > MAX) { setError(`Keep it under ${MAX} characters.`); return; }
    setBusy(true); setError(""); setBlockedNote("");
    sentNow.current = true;
    const optimistic: ChatMessage = { role: "user", content: msg, createdAt: new Date().toISOString() };
    setMessages((m) => [...(m ?? []), optimistic]);
    setText("");
    try {
      const r = await api.send(mode, msg);
      setMessages((m) => [...(m ?? []).filter((x) => x !== optimistic), optimistic, { role: "assistant", content: r.reply, createdAt: new Date().toISOString() }]);
      if (r.blocked) setBlockedNote("That was outside what I can help with here. Ask about your resume, your matches or interviews.");
      if (r.charged) {
        setBalance((b) => (b === null ? null : Math.max(0, b - r.creditCost)));
        await refreshCredits();
      }
    } catch (err) {
      setMessages((m) => (m ?? []).filter((x) => x !== optimistic));
      setText(msg);
      setError(errorText(err));
    } finally { setBusy(false); }
  };

  const tooLong = text.length > MAX;

  return (
    <AppFrame labelledBy="ask-title">
      <div className="page-head">
        <h1 id="ask-title">Ask the team</h1>
        <p className="lead">Our assistant knows your profile, resume and matches.</p>
      </div>

      <div className="hx-tabs" role="tablist" aria-label="What to ask about">
        {MODES.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => { setMode(id); setText(""); sentNow.current = false; }} data-t={`ask-mode-${id}`}>{label}</button>
        ))}
      </div>

      {blocked && <p className="hx-notice warn" role="status">{blocked} {!account.subscription && config.ai && <Link to="/plans" data-t="ask-plans">See plans</Link>}</p>}

      <section className="talk" aria-label="Conversation" aria-live="polite">
        {messages === null && <Loading label="Loading your conversation" />}
        {messages && messages.length === 0 && (
          <div className="hx-speaker"><Pet /><div className="hx-bubble bot">{mode === "resume" ? "Ask me how to word, order or improve your resume." : "Ask me how interviews work and how to prepare."} I will keep it short and honest.</div></div>
        )}
        {messages && messages.map((m, i) => (
          <div key={`${m.createdAt}-${i}`} className={m.role === "user" ? "hx-bubble me" : "hx-bubble bot"}>
            <span className="sr">{m.role === "user" ? "You: " : "Team: "}</span>{m.content}
          </div>
        ))}
        {busy && <div className="hx-bubble bot">Thinking</div>}
        <div ref={endRef} />
      </section>

      {blockedNote && <p className="hx-notice" role="note">{blockedNote}</p>}
      <ErrorLine msg={error} />

      <form onSubmit={send} className="hx-stack">
        <label className="hx-field">
          <span>Your question</span>
          <textarea className="hx-input hx-textarea" rows={3} maxLength={MAX + 200} value={text} placeholder={mode === "resume" ? "How can I make my first job bullet clearer?" : "What should I expect in a second round?"}
            onChange={(e) => setText(e.target.value)} disabled={!!blocked || busy}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send(e as unknown as FormEvent); }} />
          {text.length > MAX - 200 && <span className={tooLong ? "hx-error" : "hx-hint"}>{text.length} of {MAX} characters</span>}
        </label>
        <div className="hx-row between">
          <span className="hx-hint">1 credit a message, 2 when the chat is long{balance !== null ? `. ${balance} left` : ""}.</span>
          <button type="submit" className="hx-pill" disabled={!!blocked || busy || !text.trim() || tooLong} data-t="ask-send">
            {busy ? <span className="hx-spin" aria-hidden /> : null} Send
          </button>
        </div>
      </form>

      <p className="hx-hint">Billing or a refund? Email <a href={`mailto:${support}`}>{support}</a>. The chat cannot change your plan or refund anything.</p>
    </AppFrame>
  );
}
