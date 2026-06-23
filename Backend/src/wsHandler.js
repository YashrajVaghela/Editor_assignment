const { WebSocketServer, WebSocket } = require("ws");
const Document = require("./models/Document");

// In-memory set of connected clients
const clients = new Set();

/**
 * Broadcast a message to every connected client except the sender.
 * @param {object} message - Plain object, will be JSON-stringified
 * @param {WebSocket} [exclude] - Socket to skip (the sender)
 */
function broadcast(message, exclude = null) {
  const payload = JSON.stringify(message);
  for (const client of clients) {
    if (client !== exclude && client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

/**
 * Attach WebSocket handling to an existing HTTP server.
 * @param {import("http").Server} httpServer
 */
function attachWebSocket(httpServer) {
  const wss = new WebSocketServer({ server: httpServer });

  wss.on("connection", async (ws) => {
    clients.add(ws);
    console.log(`[WS] Client connected  — total: ${clients.size}`);

    // ── 1. Send current document state to the new client ──────────────────
    try {
      let doc = await Document.findOne({ docId: "default" });
      if (!doc) {
        // First ever connection — create the document
        doc = await Document.create({ docId: "default", content: "", revision: 0 });
      }

      ws.send(
        JSON.stringify({
          type: "init",
          content: doc.content,
          revision: doc.revision,
        })
      );
    } catch (err) {
      console.error("[WS] Failed to load document:", err.message);
      ws.send(JSON.stringify({ type: "error", message: "Failed to load document" }));
    }

    // ── 2. Broadcast presence count to everyone ────────────────────────────
    broadcast({ type: "presence", count: clients.size });

    // ── 3. Handle incoming messages ────────────────────────────────────────
    ws.on("message", async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        ws.send(JSON.stringify({ type: "error", message: "Invalid JSON" }));
        return;
      }

      // ── op: a text edit operation ────────────────────────────────────────
      // Shape: { type: "op", op: { type: "insert"|"delete", pos, text?, len?, revision } }
      //
      // For the base commit we do the simplest possible thing:
      // accept the op, apply it naively, persist, and broadcast.
      // OT (transform against concurrent ops) is added in the next step.
      if (msg.type === "op") {
        try {
          const doc = await Document.findOne({ docId: "default" });
          if (!doc) return;

          const op = msg.op;
          let content = doc.content;

          if (op.type === "insert") {
            content =
              content.slice(0, op.pos) + op.text + content.slice(op.pos);
          } else if (op.type === "delete") {
            content =
              content.slice(0, op.pos) + content.slice(op.pos + op.len);
          }

          doc.content = content;
          doc.revision += 1;
          await doc.save();

          // Acknowledge the sender
          ws.send(
            JSON.stringify({
              type: "ack",
              revision: doc.revision,
            })
          );

          // Broadcast the op to everyone else so they can apply it locally
          broadcast(
            {
              type: "op",
              op,
              revision: doc.revision,
            },
            ws // exclude sender — they already applied it locally
          );
        } catch (err) {
          console.error("[WS] Failed to apply op:", err.message);
          ws.send(JSON.stringify({ type: "error", message: "Failed to apply operation" }));
        }
      }

      // ── ping/pong keepalive ──────────────────────────────────────────────
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
      }
    });

    // ── 4. Handle disconnect ───────────────────────────────────────────────
    ws.on("close", () => {
      clients.delete(ws);
      console.log(`[WS] Client disconnected — total: ${clients.size}`);
      broadcast({ type: "presence", count: clients.size });
    });

    ws.on("error", (err) => {
      console.error("[WS] Socket error:", err.message);
    });
  });

  console.log("[WS] WebSocket server attached");
}

module.exports = { attachWebSocket };
