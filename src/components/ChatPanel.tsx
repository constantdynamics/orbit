"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import type { EnergyLevel } from "@/app/page";
import { getBotResponse, detectIntent, type BotResponse } from "@/data/botResponses";
import { genTaskId, type Task } from "@/data/tasks";
import styles from "./ChatPanel.module.css";

type Message = {
  id: number;
  type: "user" | "bot";
  content: string | BotResponse;
  timestamp: string;
};

type ChatMemory = {
  topics: string[];
  mood: string;
  lastActivity: string;
  conversationCount: number;
};

type Props = {
  active: boolean;
  energy: EnergyLevel;
  started: boolean;
  onAddTask?: (task: Task) => void;
};

const STORAGE_KEY = "orbit-chat-history";
const MEMORY_KEY = "orbit-chat-memory";

function loadHistory(): Message[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch { return []; }
}

function saveHistory(messages: Message[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-100)));
  } catch {}
}

function loadMemory(): ChatMemory {
  if (typeof window === "undefined") return { topics: [], mood: "", lastActivity: "", conversationCount: 0 };
  try {
    const saved = localStorage.getItem(MEMORY_KEY);
    return saved ? JSON.parse(saved) : { topics: [], mood: "", lastActivity: "", conversationCount: 0 };
  } catch { return { topics: [], mood: "", lastActivity: "", conversationCount: 0 }; }
}

function saveMemory(memory: ChatMemory) {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(memory));
  } catch {}
}

function parseTaskFromMessage(msg: string): { title: string; timeslot?: string } | null {
  const patterns = [
    /herinner\s+(?:me|mij)\s+(?:aan|om)\s+(.+?)(?:\s+om\s+(\d{1,2}[:.]\d{2}))?$/i,
    /(?:maak|nieuwe?|voeg\s+toe)\s+(?:een\s+)?taak\s*[:;]?\s*(.+)/i,
    /(?:plan|zet)\s+(.+?)(?:\s+(?:in|op)\s+(?:mijn\s+)?(?:lijst|planning))/i,
    /(?:ik\s+moet|moet\s+nog)\s+(.+?)(?:\s+(?:doen|regelen|afmaken))?$/i,
  ];

  for (const pattern of patterns) {
    const match = msg.match(pattern);
    if (match) {
      const title = match[1].trim().replace(/\.$/, "");
      if (title.length < 2) continue;
      const timeMatch = msg.match(/om\s+(\d{1,2})[:.:](\d{2})/i);
      return {
        title,
        timeslot: timeMatch ? `${timeMatch[1].padStart(2, "0")}:${timeMatch[2]}` : undefined,
      };
    }
  }
  return null;
}

function getSmartResponse(msg: string, memory: ChatMemory, energy: EnergyLevel): BotResponse {
  const intent = detectIntent(msg);

  const taskParse = parseTaskFromMessage(msg);
  if (taskParse) {
    return {
      text: `Ik heb een taak aangemaakt: "${taskParse.title}"${taskParse.timeslot ? ` om ${taskParse.timeslot}` : ""}. Je vindt hem terug in je takenlijst!`,
      suggestions: ["Nog een taak", "Toon mijn taken", "Bedankt!"],
    };
  }

  if (memory.conversationCount > 3 && intent === "greeting") {
    const returning = memory.mood
      ? `Welkom terug! De vorige keer gaf je aan "${memory.mood}" te voelen. Hoe is het nu?`
      : `Welkom terug! Dit is al ons ${memory.conversationCount}e gesprek. Hoe gaat het vandaag?`;
    return {
      text: returning,
      suggestions: ["Goed!", "Beetje moe", "Vol energie", "Druk gehad"],
    };
  }

  if (energy === "low" && intent === "time_free") {
    return {
      text: "Je gaf aan moe te zijn, dus ik hou het licht. Hier zijn taken die niet veel energie kosten:",
      tasks: [
        { icon: "\u{1F3B5}", name: "Muziek luisteren", time: "Vrij", reason: "Ontspanning zonder druk" },
        { icon: "\u{1F4D6}", name: "Rustig lezen", time: "30 min", reason: "Lekker op de bank" },
        { icon: "\u{1F4E7}", name: "E-mails scannen", time: "15 min", reason: "Even snel door" },
      ],
    };
  }

  return getBotResponse(msg);
}

export default function ChatPanel({ active, energy, started, onAddTask }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [memory, setMemory] = useState<ChatMemory>(loadMemory);
  const messagesRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);
  const greetedRef = useRef(false);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      const saved = loadHistory();
      if (saved.length > 0) {
        setMessages(saved);
        idRef.current = Math.max(...saved.map((m) => m.id), 0);
      }
    }
  }, []);

  const scrollToBottom = useCallback(() => {
    if (messagesRef.current) {
      setTimeout(() => {
        messagesRef.current!.scrollTop = messagesRef.current!.scrollHeight;
      }, 50);
    }
  }, []);

  useEffect(() => {
    if (started && !greetedRef.current) {
      greetedRef.current = true;
      if (messages.length === 0) {
        setTimeout(() => {
          const greeting = getSmartResponse("hallo", memory, energy);
          const msg: Message = {
            id: ++idRef.current,
            type: "bot",
            content: greeting,
            timestamp: new Date().toISOString(),
          };
          setMessages([msg]);
          saveHistory([msg]);
        }, 400);
      }
    }
  }, [started, energy, memory, messages.length]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping, scrollToBottom]);

  function updateMemory(userMsg: string) {
    const newMemory = { ...memory };
    newMemory.conversationCount += 1;

    const moodPatterns: Record<string, string> = {
      "goed|prima|super|top": "goed",
      "moe|slecht|bah|down": "moe",
      "energie|fit|lekker": "energiek",
    };
    for (const [pattern, mood] of Object.entries(moodPatterns)) {
      if (new RegExp(pattern, "i").test(userMsg)) {
        newMemory.mood = mood;
      }
    }

    const topics = ["sport", "lezen", "werk", "studie", "koken", "wandelen", "meditatie"];
    for (const topic of topics) {
      if (userMsg.toLowerCase().includes(topic) && !newMemory.topics.includes(topic)) {
        newMemory.topics.push(topic);
        if (newMemory.topics.length > 10) newMemory.topics.shift();
      }
    }

    newMemory.lastActivity = new Date().toISOString();
    setMemory(newMemory);
    saveMemory(newMemory);
  }

  async function addBotResponse(userMsg: string) {
    setIsTyping(true);
    updateMemory(userMsg);

    const taskParse = parseTaskFromMessage(userMsg);
    if (taskParse && onAddTask) {
      onAddTask({
        id: genTaskId(),
        title: taskParse.title,
        description: "",
        priority: "medium",
        completed: false,
        deadline: null,
        timeslot: taskParse.timeslot || null,
        recurring: "none",
        parent_id: null,
        subtasks: [],
        order_index: 0,
        created_at: new Date().toISOString(),
        estimatedMinutes: null,
        linkedHabitId: null,
      });
    }

    // Try AI API first (#46), fall back to local responses
    let response: BotResponse;
    try {
      const historyForApi = messages
        .slice(-10)
        .map((m) => ({
          role: m.type === "user" ? "user" : "assistant",
          content: typeof m.content === "string" ? m.content : (m.content as BotResponse).text,
        }));
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: userMsg, history: historyForApi }),
      });
      const data = await res.json();
      if (data.text && data.provider !== "local") {
        response = { text: data.text };
      } else {
        response = getSmartResponse(userMsg, memory, energy);
      }
    } catch {
      response = getSmartResponse(userMsg, memory, energy);
    }

    setIsTyping(false);
    setMessages((prev) => {
      const updated = [
        ...prev,
        { id: ++idRef.current, type: "bot" as const, content: response, timestamp: new Date().toISOString() },
      ];
      saveHistory(updated);
      return updated;
    });
  }

  function sendMessage(text?: string) {
    const msg = (text || input).trim();
    if (!msg) return;
    setInput("");
    setMessages((prev) => {
      const updated = [
        ...prev,
        { id: ++idRef.current, type: "user" as const, content: msg, timestamp: new Date().toISOString() },
      ];
      saveHistory(updated);
      return updated;
    });
    addBotResponse(msg);
  }

  function clearHistory() {
    setMessages([]);
    localStorage.removeItem(STORAGE_KEY);
    idRef.current = 0;
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
      <div className={styles.chatHeader}>
        <div className={styles.chatHeaderInfo}>
          <span className={styles.chatHeaderDot} />
          <span>Orbit AI</span>
          {memory.conversationCount > 0 && (
            <span className={styles.memoryBadge}>{memory.conversationCount} gesprekken</span>
          )}
        </div>
        {messages.length > 0 && (
          <button className={styles.clearBtn} onClick={clearHistory} title="Wis geschiedenis">
            &#128465;
          </button>
        )}
      </div>

      <div className={styles.chatMessages} ref={messagesRef}>
        {messages.map((msg) => (
          <MessageBubble key={msg.id} message={msg} onQuickSend={sendMessage} />
        ))}
        {isTyping && (
          <div className={styles.typingIndicator}>
            <div className={styles.typingDot} />
            <div className={styles.typingDot} style={{ animationDelay: "0.2s" }} />
            <div className={styles.typingDot} style={{ animationDelay: "0.4s" }} />
          </div>
        )}
      </div>

      <div className={styles.chatInputArea}>
        <div className={styles.quickActions}>
          {["1 uur vrij", "3 uur vrij", "Geen zin", "Planning", "Sporten", "Nieuwe taak"].map(
            (label) => (
              <div
                key={label}
                className={styles.quickAction}
                onClick={() => {
                  const map: Record<string, string> = {
                    "1 uur vrij": "Ik heb 1 uur vrij",
                    "3 uur vrij": "Ik heb 3 uur vrij",
                    "Geen zin": "Geen zin vandaag",
                    Planning: "Help me met planning",
                    Sporten: "Ik wil sporten",
                    "Nieuwe taak": "Maak een taak: ",
                  };
                  if (label === "Nieuwe taak") {
                    setInput(map[label]);
                  } else {
                    sendMessage(map[label] || label);
                  }
                }}
              >
                {label}
              </div>
            )
          )}
        </div>
        <div className={styles.chatInputWrapper}>
          <textarea
            className={styles.chatInput}
            placeholder="Vertel me wat je bezig houdt..."
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKey}
          />
          <button className={styles.sendBtn} onClick={() => sendMessage()}>
            &#10148;
          </button>
        </div>
      </div>
    </div>
  );
}

function MessageBubble({
  message,
  onQuickSend,
}: {
  message: Message;
  onQuickSend: (text: string) => void;
}) {
  const [checkedItems, setCheckedItems] = useState<Set<number>>(new Set());
  const content = message.content;
  const isBot = message.type === "bot";
  const isString = typeof content === "string";

  function toggleCheck(idx: number) {
    setCheckedItems((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  return (
    <div className={`${styles.message} ${isBot ? styles.bot : styles.user}`}>
      <div className={styles.labelRow}>
        <div className={styles.label}>{isBot ? "Orbit" : "Jij"}</div>
        <div className={styles.timestamp}>
          {new Date(message.timestamp).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}
        </div>
      </div>
      <div>{isString ? content : (content as BotResponse).text}</div>

      {!isString && (content as BotResponse).tasks && (
        <div className={styles.taskCards}>
          {(content as BotResponse).tasks!.map((t, i) => (
            <div key={i} className={styles.taskCard} onClick={() => onQuickSend(`Ik kies: ${t.name}`)}>
              <div className={styles.taskIcon}>{t.icon}</div>
              <div className={styles.taskName}>{t.name}</div>
              <div className={styles.taskMeta}>{t.time}</div>
              <div className={styles.taskReason}>&ldquo;{t.reason}&rdquo;</div>
            </div>
          ))}
        </div>
      )}

      {!isString && (content as BotResponse).checklist && (
        <div className={styles.checklist}>
          {(content as BotResponse).checklist!.map((item, i) => (
            <div
              key={i}
              className={`${styles.checkItem} ${checkedItems.has(i) ? styles.checked : ""}`}
              onClick={() => toggleCheck(i)}
            >
              <div className={styles.checkbox} />
              <span>{item}</span>
            </div>
          ))}
          {(content as BotResponse).followUp && (
            <div className={styles.followUp}>{(content as BotResponse).followUp}</div>
          )}
        </div>
      )}

      {!isString && (content as BotResponse).suggestions && (
        <div className={styles.suggestions}>
          {(content as BotResponse).suggestions!.map((s, i) => (
            <div key={i} className={styles.suggestionChip} onClick={() => onQuickSend(s)}>{s}</div>
          ))}
        </div>
      )}

      {!isString && (content as BotResponse).followUp && !(content as BotResponse).checklist && (
        <div className={styles.followUpText}>{(content as BotResponse).followUp}</div>
      )}
    </div>
  );
}
