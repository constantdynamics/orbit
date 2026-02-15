"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import type { EnergyLevel } from "@/app/page";
import { getBotResponse, type BotResponse, type BotTask } from "@/data/botResponses";
import styles from "./ChatPanel.module.css";

type Message = {
  id: number;
  type: "user" | "bot";
  content: string | BotResponse;
};

type Props = {
  active: boolean;
  energy: EnergyLevel;
  started: boolean;
};

export default function ChatPanel({ active, energy, started }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);
  const greetedRef = useRef(false);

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
      setTimeout(() => {
        const greeting = getBotResponse("hallo");
        setMessages([{ id: ++idRef.current, type: "bot", content: greeting }]);
      }, 400);
    }
  }, [started]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping, scrollToBottom]);

  function addBotResponse(userMsg: string) {
    setIsTyping(true);
    const delay = 600 + Math.random() * 800;
    setTimeout(() => {
      setIsTyping(false);
      const response = getBotResponse(userMsg);
      setMessages((prev) => [
        ...prev,
        { id: ++idRef.current, type: "bot", content: response },
      ]);
    }, delay);
  }

  function sendMessage(text?: string) {
    const msg = (text || input).trim();
    if (!msg) return;
    setInput("");
    setMessages((prev) => [
      ...prev,
      { id: ++idRef.current, type: "user", content: msg },
    ]);
    addBotResponse(msg);
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  return (
    <div className={`${styles.panel} ${active ? styles.active : ""}`}>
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
          {["1 uur vrij", "3 uur vrij", "Geen zin", "Planning", "Sporten"].map(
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
                  };
                  sendMessage(map[label] || label);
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
      <div className={styles.label}>{isBot ? "Orbit" : "Jij"}</div>
      <div>{isString ? content : (content as BotResponse).text}</div>

      {!isString && (content as BotResponse).tasks && (
        <div className={styles.taskCards}>
          {(content as BotResponse).tasks!.map((t, i) => (
            <div
              key={i}
              className={styles.taskCard}
              onClick={() => onQuickSend(`Ik kies: ${t.name}`)}
            >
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
            <div
              key={i}
              className={styles.suggestionChip}
              onClick={() => onQuickSend(s)}
            >
              {s}
            </div>
          ))}
        </div>
      )}

      {!isString &&
        (content as BotResponse).followUp &&
        !(content as BotResponse).checklist && (
          <div className={styles.followUpText}>
            {(content as BotResponse).followUp}
          </div>
        )}
    </div>
  );
}
