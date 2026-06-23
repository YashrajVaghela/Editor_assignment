# Collaborative Document Editor

A real-time collaborative text editor where multiple users can edit the same document simultaneously and see each other's changes as they happen.

---

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Tech Stack & Justifications](#tech-stack--justifications)
- [How Concurrency Is Handled](#how-concurrency-is-handled)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [WebSocket Message Protocol](#websocket-message-protocol)
- [Known Limitations & What I'd Do With More Time](#known-limitations--what-id-do-with-more-time)

---

## Overview

Open the app in two browser tabs, start typing in one — the other updates in near real time. Edits are persisted to MongoDB Atlas so a page refresh or a new user joining mid-session sees the full document.

The core engineering challenge is **what happens when two people type at the same time**. This project addresses that with Operational Transformation (OT) — a technique where every keystroke is expressed as a structured operation (insert/delete at position N), and concurrent operations are mathematically transformed against each other before being applied, so no data is silently lost.

---

## Architecture

```
Browser Tab A          Browser Tab B
     │                      │
     │   WebSocket (ws://)  │
     └──────────┬───────────┘
                │
        ┌───────▼────────┐
        │  Node.js HTTP  │
        │  + WS Server   │
        │  (port 4000)   │
        └───────┬────────┘
                │ mongoose
        ┌───────▼────────┐
        │  MongoDB Atlas │
        │  (cloud)       │
        └────────────────┘
```

**Request flow for a single keystroke:**

1. User types → browser computes a minimal diff (insert/delete op)
2. Op is sent over the open WebSocket connection
3. Server transforms the op against any concurrent ops (OT), applies it to the document string, increments the revision counter, and persists to MongoDB
4. Server sends `ack` back to the sender and broadcasts the op to all other connected clients
5. Other clients apply the op to their local document state

---

## Tech Stack & Justifications

### WebSockets — not SSE or polling

| Option | Why rejected |
|---|---|
| HTTP polling | Adds unnecessary latency (100–2000 ms round trip per poll). Every keystroke would feel laggy at scale. |
| Server-Sent Events (SSE) | One-directional (server → client only). Client edits would still need HTTP POST requests, creating an awkward split transport and making it harder to sequence ops. |
| **WebSockets** ✓ | Full-duplex, persistent connection. Both client→server (ops) and server→client (broadcasts) travel on the same socket. Latency is as low as the network allows — critical for typing feel. |

### Node.js — no framework for the base

A plain `http.createServer` is enough for the base commit. No Express is needed because the only HTTP route is a `/health` endpoint. This keeps the dependency surface minimal. Express can be added later if REST endpoints are needed (e.g., document listing).

### MongoDB Atlas

- **Why not in-memory:** In-memory state is lost on every server restart. A user who refreshes after the server bounced would see an empty document. MongoDB Atlas gives us persistence with zero ops-burden (no self-hosted Mongo to manage).
- **Trade-off:** Every op write goes to the cloud. For high-frequency typing this can be a bottleneck. Mitigation: debounce persistence (buffer N ops in memory, flush every 500 ms) — noted as a future improvement.
- **Schema:** One `Document` record with a `content` string and a `revision` counter. Operation history is added in the OT step.

### React + Vite (Frontend)

Standard choice for a component-driven UI. Vite's HMR makes the development loop fast. No state-management library (Redux, Zustand) is needed at this scale — React's `useState`/`useRef` is sufficient.

---

## How Concurrency Is Handled

### Base commit (current)

The server naively applies ops in the order they arrive. This is intentionally incomplete — it sets up the plumbing (WebSocket transport, op shape, revision counter) without claiming to solve concurrent edits correctly yet.

**Known data-loss scenario in the base:**
- User A and User B both have revision 5.
- A inserts "X" at position 3 → sends op based on rev 5.
- B inserts "Y" at position 3 → sends op based on rev 5.
- Server receives A's op first, document becomes rev 6.
- Server receives B's op — applies it at position 3 of the **new** string, which is now shifted. "Y" lands in the wrong place, and "X" may be overwritten.

### Next step — Operational Transformation

Each op carries the `revision` it was based on. When the server receives an op for revision N but the document is already at revision M > N, it transforms the incoming op against every op that was applied between N and M:

```
transformedOp = transform(incomingOp, serverOp[N+1])
transformedOp = transform(transformedOp, serverOp[N+2])
... until we reach M
```

The `transform` function adjusts positions so both ops commute to the same final state. This guarantees:
- No data is lost
- The document converges to the same string on all clients regardless of network order

---

## Project Structure

```
EditorAssignment/
├── Backend/
│   ├── src/
│   │   ├── index.js          # Entry point — HTTP server + WS attach
│   │   ├── db.js             # MongoDB connection
│   │   ├── wsHandler.js      # WebSocket logic, op handling, broadcast
│   │   └── models/
│   │       └── Document.js   # Mongoose schema
│   └── package.json
│
├── Frontend/
│   ├── src/
│   │   ├── App.jsx           # Main editor component + WS client
│   │   ├── App.css           # Styles
│   │   ├── index.css         # Global reset
│   │   └── main.jsx          # React entry point
│   ├── .env                  # VITE_WS_URL (not committed)
│   └── package.json
│
├── .env.example              # Template for environment variables
├── .gitignore
└── README.md
```

---

## Getting Started

### Prerequisites

- Node.js 18+
- npm 9+

### 1. Clone and install

```bash
# Backend
cd Backend
npm install

# Frontend
cd ../Frontend
npm install
```

### 2. Configure environment

```bash
# Backend — create Backend/.env
MONGO_URI=mongodb+srv://<user>:<password>@cluster0.obwt3.mongodb.net/collab-editor?appName=Cluster0
PORT=4000

# Frontend — edit Frontend/.env (already created with defaults)
VITE_WS_URL=ws://localhost:4000
```

### 3. Run

```bash
# Terminal 1 — Backend
cd Backend
npm run dev

# Terminal 2 — Frontend
cd Frontend
npm run dev
```

Open `http://localhost:5173` in two browser tabs and start typing.

---

## Environment Variables

| Variable | Location | Default | Description |
|---|---|---|---|
| `MONGO_URI` | `Backend/.env` | hardcoded fallback | MongoDB Atlas connection string |
| `PORT` | `Backend/.env` | `4000` | HTTP + WS server port |
| `VITE_WS_URL` | `Frontend/.env` | `ws://localhost:4000` | WebSocket server URL |

---

## WebSocket Message Protocol

All messages are JSON objects with a `type` field.

### Server → Client

| Type | Payload | When |
|---|---|---|
| `init` | `{ content, revision }` | On connect — sends full document state |
| `op` | `{ op, revision }` | Broadcast when another client makes an edit |
| `ack` | `{ revision }` | Confirms the sender's op was accepted |
| `presence` | `{ count }` | Sent whenever a client connects or disconnects |
| `error` | `{ message }` | Something went wrong server-side |
| `pong` | — | Response to client ping |

### Client → Server

| Type | Payload | When |
|---|---|---|
| `op` | `{ op: { type, pos, text?, len?, revision } }` | User makes an edit |
| `ping` | — | Keepalive heartbeat |

### Op shapes

```jsonc
// Insert "hello" at position 5, based on revision 3
{ "type": "insert", "pos": 5, "text": "hello", "revision": 3 }

// Delete 3 characters starting at position 5, based on revision 3
{ "type": "delete", "pos": 5, "len": 3, "revision": 3 }
```

---

## Known Limitations & What I'd Do With More Time

### 1. No Operational Transformation yet (most important)

**Current behaviour:** Concurrent edits from two users based on the same revision will land at wrong positions. No data is *deleted* (both ops are applied) but characters end up misplaced.

**Fix:** Add an `operations` collection to MongoDB that stores every op in order. On the server, before applying an incoming op, transform it against all ops that arrived after its `revision`. Implement `transformInsertInsert`, `transformInsertDelete`, `transformDeleteInsert`, `transformDeleteDelete` — four cases that cover all combinations.

### 2. No op history / compaction

The document is stored as a plain string. After adding OT, we'll store individual ops. A document with millions of ops would consume significant memory. Fix: periodic snapshots — save the current content string and a `snapshotRevision`, then discard ops older than the snapshot.

### 3. Replace operations are simplified

The `diffToOp` function on the client emits only one op per keystroke (insert or delete, not a combined replace). Pasting a large chunk of text that replaces a selection would emit only an insert (the deleted selection is not sent). Fix: detect when `deletedLen > 0 && insertedText.length > 0` and emit a composite `replace` op, or emit two ops (delete then insert) in sequence.

### 4. No authentication

Any browser tab can edit the document. For a production tool you'd add a session/auth layer and scope documents per user/org.

### 5. Single document

The current schema hardcodes `docId: "default"`. Multiple documents would require a room/channel concept — pass a `docId` in the WebSocket URL or handshake message and scope all ops to that document.

### 6. MongoDB write on every keystroke

Each op triggers an `await doc.save()`. At 200 WPM that's ~10 writes/second per user. Fix: buffer ops in memory, apply them to an in-memory string immediately, and flush to MongoDB every 500 ms or when a client disconnects.

### 7. No offline support

If a user goes offline and types, those edits are lost. Fix: queue ops in `localStorage` while disconnected, then replay them (with OT) when the WebSocket reconnects.
