import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorText, type ChatMessage } from "../api";
import { useAccount } from "../account";
import { AppFrame, ErrorLine, Loading, useApp } from "../components/app";
import Pet from "../design/Pet";

type Mode = "resume" | "interview";
const MAX = 1000;
const MODES: [Mode, string, string][] = [
  ["resume", "Build my resume", "Wording, structure and what to add, using only what your resume says."],
  ["interview", "Interview doubts", "How interviews work and how to prepare for the questions you expect."],
];

/** Ask the team. Replies are plain text: no HTML, no links are turned into anchors, nothing is injected. */
export default function Ask() {
  const { account, config } = useAccount();
  const { refreshCredits, say } = useApp();
  const [mode, setMode] = useState<Mode>("resume");
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [blockedNote, setBlockedNote] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const load = async (m: Mode) => {
    setError(""); setMessages(null);
    try {
      const r = await api.chat(m);
      setMessages(r.messages);
      setBalance(r.balance);
    } catch (e) { setError(errorText(e)); setMessages([]); }
  };
  useEffect(() => { void load(mode); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages?.length]);

  if (!account || !config) return <AppFrame variant="wide"><Loading label="Opening the chat" /></AppFrame>;

  const blocked = !config.ai ? "AI features are not switched on yet." : !account.subscription ? "The team chat is part of Basic and Plus. Choose a plan to start." : "";
  const support = config.supportEmail;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const msg = text.trim();
    if (!msg || busy) return;
    if (msg.length > MAX) { setError(`Keep it under ${MAX} characters.`); return; }
    setBusy(true); setError(""); setBlockedNote("");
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
      say("happy");
    } catch (err) {
      setMessages((m) => (m ?? []).filter((x) => x !== optimistic));
      setText(msg);
      setError(errorText(err));
    } finally { setBusy(false); }
  };

  const atLimit = text.length > MAX;

  return (
    <AppFrame variant="wide">
      <main className="hx-main narrow" aria-labelledby="ask-title" style={{ maxWidth: 820 }}>
        <header>
          <div>
            <h1 id="ask-title" className="hx-h1">Ask the team</h1>
            <p className="hx-sub">Our team assistant. It knows only what your dashboard shows: your profile, your resume and your matches.</p>
          </div>
          {balance !== null && <span className="hx-badge">{balance} credits left</span>}
        </header>

        <div className="hx-seg" role="tablist" aria-label="Chat mode" style={{ margin: 0 }}>
          {MODES.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={mode === id} className="hx-press" onClick={() => { setMode(id); setText(""); }}>{label}</button>
          ))}
        </div>
        <p className="hx-hint">{MODES.find((m) => m[0] === mode)?.[2]} Each message costs 1 credit, or 2 when the chat is long.</p>

        {blocked && <div className="hx-notice warn" role="status">{blocked} {!account.subscription && config.ai && <Link className="hx-link" to="/plans">See plans</Link>}</div>}
        {blockedNote && <div className="hx-notice" role="note">{blockedNote}</div>}

        <section className="hx-card plain hx-stack" style={{ gap: 14, minHeight: 300 }} aria-label="Conversation">
          {messages === null && <Loading label="Loading your conversation" />}
          {messages && messages.length === 0 && (
            <div className="hx-speaker"><Pet inline mood="idle" /><div className="hx-bubble bot">Hi. Ask me about your resume or your interview. I will keep it short and honest.</div></div>
          )}
          {messages && messages.map((m, i) => (
            <div key={`${m.createdAt}-${i}`} className={m.role === "user" ? "hx-bubble me" : "hx-bubble bot"} style={m.role === "user" ? { alignSelf: "flex-end" } : undefined}>
              {m.content}
            </div>
          ))}
          {busy && <div className="hx-speaker"><Pet inline mood="think" /><div className="hx-bubble bot">Thinking</div></div>}
          <div ref={endRef} />
        </section>

        <ErrorLine msg={error} />

        <form onSubmit={send} className="hx-stack" style={{ gap: 8 }}>
          <label className="hx-field">
            <span className="sr">Your message</span>
            <textarea className="hx-input hx-textarea" rows={3} maxLength={MAX + 200} value={text} placeholder={mode === "resume" ? "For example: how can I make my first job bullet clearer?" : "For example: what should I expect in a second round?"}
              onChange={(e) => setText(e.target.value)} disabled={!!blocked || busy}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send(e as unknown as FormEvent); }} />
          </label>
          <div className="hx-row">
            <span className={`hx-hint ${atLimit ? "hx-error" : ""}`}>{text.length} of {MAX} characters</span>
            <button type="submit" className={`hx-press hx-pill ${busy ? "is-busy" : ""}`} disabled={!!blocked || busy || !text.trim() || atLimit}>
              {busy ? <span className="hx-spin" aria-hidden /> : null} Send (1 to 2 credits)
            </button>
          </div>
        </form>

        <p className="hx-hint">Billing or a refund? Email {support ? <a className="hx-link" href={`mailto:${support}`}>{support}</a> : "our support address"} with your question. The team chat does not change your plan or refund anything.</p>
      </main>
    </AppFrame>
  );
}
