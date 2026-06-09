"use client";

import { useState } from "react";
import { makeId } from "@/domain/ids";
import type { BossBattle, Challenge } from "@/domain/types";
import { actions } from "@/store/actions";
import { useStore } from "@/store/hooks";

export default function GamificationPanel() {
  const challenges = useStore((s) => s.challenges);
  const bosses = useStore((s) => s.bossBattles);
  const [modal, setModal] = useState<"challenge" | "boss" | null>(null);

  return (
    <div className="panel">
      <div className="rowBetween">
        <span className="sectionTitle">Challenges</span>
        <button className="btn btnGhost" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => setModal("challenge")}>＋ Challenge</button>
      </div>
      {challenges.length === 0 && <p className="muted3">Geen challenges.</p>}
      {challenges.map((c) => <ChallengeCard key={c.id} c={c} />)}

      <div className="rowBetween" style={{ marginTop: 6 }}>
        <span className="sectionTitle">Boss battles</span>
        <button className="btn btnGhost" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => setModal("boss")}>＋ Boss</button>
      </div>
      {bosses.map((b) => <BossCard key={b.id} b={b} />)}

      {modal === "challenge" && <ChallengeForm onClose={() => setModal(null)} />}
      {modal === "boss" && <BossForm onClose={() => setModal(null)} />}
    </div>
  );
}

function ChallengeCard({ c }: { c: Challenge }) {
  const pct = Math.min(100, (c.progress / c.target) * 100);
  return (
    <div className="card tight stack">
      <div className="rowBetween">
        <div className="rowGap"><span style={{ fontSize: 22 }}>{c.icon}</span><div><div style={{ fontWeight: 600 }}>{c.title}</div><div className="muted3">{c.description}</div></div></div>
        {c.done && <span className="badge" style={{ color: "#22c55e" }}>✓ klaar</span>}
      </div>
      <div className="rowBetween muted3"><span>{c.progress}/{c.target}</span></div>
      <div className="progress"><span style={{ width: `${pct}%` }} /></div>
      <div className="rowGap" style={{ justifyContent: "flex-end" }}>
        <button className="iconBtn" onClick={() => actions.upsertChallenge({ ...c, progress: Math.max(0, c.progress - 1), done: false })}>−</button>
        <button className="iconBtn" onClick={() => { const p = c.progress + 1; actions.upsertChallenge({ ...c, progress: Math.min(c.target, p), done: p >= c.target }); }}>＋</button>
        <button className="btn btnDanger" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => actions.deleteChallenge(c.id)}>✕</button>
      </div>
    </div>
  );
}

function BossCard({ b }: { b: BossBattle }) {
  const done = b.steps.filter((s) => s.done).length;
  const pct = b.steps.length ? (done / b.steps.length) * 100 : 0;
  const defeated = done === b.steps.length && b.steps.length > 0;
  return (
    <div className="card stack">
      <div className="rowBetween">
        <div className="rowGap"><span style={{ fontSize: 24 }}>{b.icon}</span><div><div style={{ fontWeight: 700 }}>{b.title}</div><div className="muted3">{b.description}</div></div></div>
        <button className="btn btnDanger" style={{ padding: "4px 10px", fontSize: 12 }} onClick={() => actions.deleteBoss(b.id)}>✕</button>
      </div>
      <div className="rowBetween muted3"><span>{defeated ? "Verslagen! 🎉" : "HP"}</span><span>{b.steps.length - done} te gaan</span></div>
      <div className="progress"><span style={{ width: `${pct}%`, background: defeated ? "#22c55e" : undefined }} /></div>
      <div className="stack" style={{ gap: 4 }}>
        {b.steps.map((s, i) => (
          <label key={s.id} className="rowGap" style={{ cursor: "pointer", fontSize: 13 }}>
            <input type="checkbox" checked={s.done} onChange={() => actions.upsertBoss({ ...b, steps: b.steps.map((x, xi) => (xi === i ? { ...x, done: !x.done } : x)) })} />
            <span style={{ textDecoration: s.done ? "line-through" : "none", color: s.done ? "var(--text3)" : "var(--text)" }}>{s.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function ChallengeForm({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState("🎯");
  const [target, setTarget] = useState(1);
  const save = () => {
    if (!title.trim()) return;
    actions.upsertChallenge({ id: makeId("ch"), title: title.trim(), description: "", icon, target, progress: 0, deadline: null, createdAt: new Date().toISOString(), done: false });
    onClose();
  };
  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <strong style={{ fontSize: 17 }}>Nieuwe challenge</strong>
        <div className="field"><label>Titel</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></div>
        <div className="grid2">
          <div className="field"><label>Icoon</label><input className="input" value={icon} onChange={(e) => setIcon(e.target.value)} /></div>
          <div className="field"><label>Doel</label><input className="input" type="number" min={1} value={target} onChange={(e) => setTarget(Math.max(1, Number(e.target.value)))} /></div>
        </div>
        <button className="btn btnPrimary btnBlock" onClick={save}>Toevoegen</button>
      </div>
    </div>
  );
}

function BossForm({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState("🐉");
  const [steps, setSteps] = useState("");
  const save = () => {
    if (!title.trim()) return;
    const stepList = steps.split("\n").map((s) => s.trim()).filter(Boolean);
    actions.upsertBoss({
      id: makeId("boss"), title: title.trim(), description: "", icon,
      steps: stepList.map((label) => ({ id: makeId("step"), label, done: false })),
      createdAt: new Date().toISOString(),
    });
    onClose();
  };
  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal stack" onClick={(e) => e.stopPropagation()}>
        <strong style={{ fontSize: 17 }}>Nieuwe boss battle</strong>
        <div className="grid2">
          <div className="field"><label>Titel</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></div>
          <div className="field"><label>Icoon</label><input className="input" value={icon} onChange={(e) => setIcon(e.target.value)} /></div>
        </div>
        <div className="field"><label>Stappen (één per regel)</label><textarea className="textarea" value={steps} onChange={(e) => setSteps(e.target.value)} placeholder={"Stap 1\nStap 2"} /></div>
        <button className="btn btnPrimary btnBlock" onClick={save}>Toevoegen</button>
      </div>
    </div>
  );
}
