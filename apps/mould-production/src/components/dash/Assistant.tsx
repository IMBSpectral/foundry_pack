import { useEffect, useRef, useState } from "react";
import { Bot, Send, Trash2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SUGGESTIONS, answer } from "@/lib/analytics";
import type { DayRec } from "@/lib/data";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

interface Msg { role: "user" | "bot"; text: string }

const MAX_SAVED = 100;
const keyOf = (uid: string) => `assistant-history-v1:${uid}`;

function load(uid: string): Msg[] {
  try {
    const raw = JSON.parse(localStorage.getItem(keyOf(uid)) ?? "[]");
    return Array.isArray(raw) ? raw.filter((m) => m && (m.role === "user" || m.role === "bot") && typeof m.text === "string") : [];
  } catch {
    return [];
  }
}

export default function Assistant({ target, days }: { target: number; days: DayRec[] }) {
  const s = useSession();
  const uid = s.me?.uid ?? "anonymous";
  const hello: Msg = { role: "bot", text: `Hello. I can discuss your saved hourly entries with you: losses, days, weeks, hours affected by a reason, causes and fixes. Current target is ${target} boxes/hour. Pick a question or type your own.` };
  // Each person's conversation is kept on this device and comes back when they open the Assistant again.
  const [msgs, setMsgs] = useState<Msg[]>(() => [hello, ...load(uid)]);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [msgs]);
  useEffect(() => { setMsgs([hello, ...load(uid)]); }, [uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (list: Msg[]) => {
    try { localStorage.setItem(keyOf(uid), JSON.stringify(list.slice(1).slice(-MAX_SAVED))); } catch { /* storage full or blocked */ }
  };

  const send = (q: string) => {
    const t = q.trim();
    if (!t) return;
    let reply: string;
    try { reply = answer(t, target, days); } catch { reply = "Sorry, I could not work that out from the saved entries. Try rephrasing the question."; }
    const next: Msg[] = [...msgs, { role: "user", text: t }, { role: "bot", text: reply }];
    setMsgs(next);
    save(next);
    setText("");
  };

  const clear = () => {
    setMsgs([hello]);
    try { localStorage.removeItem(keyOf(uid)); } catch { /* ignore */ }
  };

  return (
    <Card className="flex h-[560px] flex-col">
      <div className="flex items-center justify-between border-b px-4 py-2">
        <p className="text-xs text-muted-foreground">{msgs.length > 1 ? `${msgs.length - 1} saved messages for ${s.me?.name ?? "you"}` : "No history yet"}</p>
        <Button size="sm" variant="ghost" onClick={clear} disabled={msgs.length <= 1}><Trash2 className="mr-1.5 h-4 w-4" />Clear history</Button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {msgs.map((m, i) => (
          <div key={i} className={cn("flex gap-2", m.role === "user" && "flex-row-reverse")}>
            <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full", m.role === "bot" ? "bg-primary text-primary-foreground" : "bg-muted")}>
              {m.role === "bot" ? <Bot className="h-4 w-4" /> : <User className="h-4 w-4" />}
            </span>
            <div className={cn("max-w-[85%] whitespace-pre-line rounded-lg px-3 py-2 text-sm", m.role === "bot" ? "bg-muted" : "bg-primary text-primary-foreground")}>{m.text}</div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="border-t p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((q) => (
            <button key={q} onClick={() => send(q)} className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted">{q}</button>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about a day, week, reason, hour or fix…" aria-label="Question" />
          <Button type="submit" aria-label="Send"><Send className="h-4 w-4" /></Button>
        </form>
        <p className="mt-2 text-[11px] text-muted-foreground">Answers are calculated from the saved hourly entries (rule-based analyst, no external AI). History is kept on this device for your login.</p>
      </div>
    </Card>
  );
}
