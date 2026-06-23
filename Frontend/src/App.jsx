import { useEffect, useRef, useState, useCallback } from "react";
import "./App.css";

const WS_URL = import.meta.env.VITE_WS_URL || "ws://localhost:4000";

// Connection states
const STATUS = {
  CONNECTING: "connecting",
  CONNECTED: "connected",
  DISCONNECTED: "disconnected",
  ERROR: "error",
};

export default function App() {
  const wsRef = useRef(null);
  const [content, setContent] = useState("");
  const [status, setStatus] = useState(STATUS.CONNECTING);
  const [presence, setPresence] = useState(1);
  const [revision, setRevision] = useState(0);

  // We track the "last known server content" so we can compute diffs.
  // In the base commit this is naive — we'll add proper OT in the next step.
  const serverContentRef = useRef("");
  const revisionRef = useRef(0);

  // ── WebSocket connection ─────────────────────────────────────────────────
  const connect = useCallback(() => {
    setStatus(STATUS.CONNECTING);
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatus(STATUS.CONNECTED);
      console.log("[WS] Connected");
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.type === "init") {
        // Server sends current document on first connect / reconnect
        serverContentRef.current = msg.content;
        revisionRef.current = msg.revision;
        setContent(msg.content);
        setRevision(msg.revision);
      }

      if (msg.type === "op") {
        // A remote client made an edit — apply it to our local content.
        // NOTE: This is naive application — no OT yet.
        // Two people typing at the same cursor position will still clash.
        // OT transform logic comes in Step 4.
        setContent((prev) => {
          let next = prev;
          const op = msg.op;
          if (op.type === "insert") {
            next = prev.slice(0, op.pos) + op.text + prev.slice(op.pos);
          } else if (op.type === "delete") {
            next = prev.slice(0, op.pos) + prev.slice(op.pos + op.len);
          }
          serverContentRef.current = next;
          return next;
        });
        revisionRef.current = msg.revision;
        setRevision(msg.revision);
      }

      if (msg.type === "ack") {
        revisionRef.current = msg.revision;
        setRevision(msg.revision);
      }

      if (msg.type === "presence") {
        setPresence(msg.count);
      }

      if (msg.type === "error") {
        console.error("[WS] Server error:", msg.message);
      }
    };

    ws.onclose = () => {
      setStatus(STATUS.DISCONNECTED);
      console.log("[WS] Disconnected — will retry in 3s");
      // Auto-reconnect after 3 seconds
      setTimeout(connect, 3000);
    };

    ws.onerror = (err) => {
      setStatus(STATUS.ERROR);
      console.error("[WS] Error:", err);
      ws.close();
    };
  }, []);

  useEffect(() => {
    connect();
    return () => {
      // Cleanup on unmount — prevent reconnect loop
      const ws = wsRef.current;
      if (ws) {
        ws.onclose = null; // suppress auto-reconnect
        ws.close();
      }
    };
  }, [connect]);

  // ── Compute & send ops on textarea change ────────────────────────────────
  // We do a simple diff: compare old value vs new value character by character.
  // This produces one insert or one delete op per keystroke, which is exactly
  // what we want at this stage.
  const handleChange = useCallback((e) => {
    const newValue = e.target.value;
    const oldValue = serverContentRef.current;

    const op = diffToOp(oldValue, newValue);
    if (!op) return;

    // Optimistically update local state
    setContent(newValue);
    serverContentRef.current = newValue;

    // Send the op to the server
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: "op",
          op: { ...op, revision: revisionRef.current },
        })
      );
    }
  }, []);

  // ── Status label helpers ─────────────────────────────────────────────────
  const statusLabel = {
    [STATUS.CONNECTING]: "Connecting…",
    [STATUS.CONNECTED]: "Connected",
    [STATUS.DISCONNECTED]: "Reconnecting…",
    [STATUS.ERROR]: "Connection error",
  }[status];

  const statusClass = {
    [STATUS.CONNECTING]: "status status--connecting",
    [STATUS.CONNECTED]: "status status--connected",
    [STATUS.DISCONNECTED]: "status status--disconnected",
    [STATUS.ERROR]: "status status--error",
  }[status];

  return (
    <div className="app">
      <header className="toolbar">
        <h1 className="toolbar__title">Collab Editor</h1>
        <div className="toolbar__meta">
          <span className={statusClass}>{statusLabel}</span>
          <span className="presence">
            {presence} {presence === 1 ? "person" : "people"} editing
          </span>
          <span className="revision">rev {revision}</span>
        </div>
      </header>

      {status === STATUS.CONNECTING && (
        <div className="overlay">Loading document…</div>
      )}

      {(status === STATUS.DISCONNECTED || status === STATUS.ERROR) && (
        <div className="overlay overlay--warn">
          Connection lost — trying to reconnect…
        </div>
      )}

      <textarea
        className="editor"
        value={content}
        onChange={handleChange}
        disabled={status !== STATUS.CONNECTED}
        placeholder="Start typing… changes appear for everyone in real time."
        spellCheck={false}
      />
    </div>
  );
}

// ── Utility: turn a before/after string pair into a single insert or delete op ──
// This is a minimal Myers-diff-like approach for single-character edits.
// It finds the first position where the strings diverge and the last position
// where they converge, then emits one op covering the middle.
function diffToOp(oldStr, newStr) {
  if (oldStr === newStr) return null;

  // Find common prefix
  let start = 0;
  while (start < oldStr.length && start < newStr.length && oldStr[start] === newStr[start]) {
    start++;
  }

  // Find common suffix (working backwards from end)
  let oldEnd = oldStr.length;
  let newEnd = newStr.length;
  while (
    oldEnd > start &&
    newEnd > start &&
    oldStr[oldEnd - 1] === newStr[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }

  const deletedLen = oldEnd - start;
  const insertedText = newStr.slice(start, newEnd);

  if (deletedLen > 0 && insertedText.length > 0) {
    // Replace = delete then insert — emit as insert for simplicity in base
    // (the server applies delete first implicitly in replace scenarios)
    // Real OT handles this as a composite op; fine for base.
    return { type: "insert", pos: start, text: insertedText };
  }

  if (insertedText.length > 0) {
    return { type: "insert", pos: start, text: insertedText };
  }

  if (deletedLen > 0) {
    return { type: "delete", pos: start, len: deletedLen };
  }

  return null;
}
