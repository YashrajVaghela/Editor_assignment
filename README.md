# Collaborative Document Editor

A real-time collaborative text editor where multiple users can edit the same document at the same time and see each other's changes instantly.

---

## What it does

- Multiple browser tabs can open the same document
- Edits appear in real time for everyone in the room
- Concurrent edits are handled without losing data (see conflict resolution section below)
- Users authenticate with a username and password before editing
- Document is saved to MongoDB automatically as you type

---

## Tech Stack

| Layer | Choice |
|---|---|
| Frontend | React + Vite |
| Backend | Node.js + Express |
| Real-time | Socket.io (WebSockets) |
| Database | MongoDB (local) |
| Auth | JWT + bcrypt |

---

## Project Structure

```
EditorAssignment/
├── Backend/
│   ├── controllers/
│   │   └── authController.js   # register and login logic
│   ├── middleware/
│   │   └── auth.js             # JWT verification middleware
│   ├── models/
│   │   ├── Document.js         # document schema
│   │   └── User.js             # user schema with password hashing
│   ├── routes/
│   │   └── authRoutes.js       # POST /api/auth/register and /login
│   ├── db.js                   # mongoose connection
│   ├── index.js                # http server + socket.io events
│   ├── ot.js                   # operational transformation logic
│   └── .env                    # environment variables (not committed)
│
├── Frontend/
│   ├── src/
│   │   ├── Auth.jsx            # login / register form
│   │   ├── Editor.jsx          # main editor with socket connection
│   │   ├── socket.js           # socket.io client setup
│   │   └── App.jsx             # root component, handles auth state
│   └── package.json
│
└── README.md
```

---

## How to run locally

### Prerequisites

- Node.js 18+
- MongoDB installed and running locally
  - Install: https://www.mongodb.com/try/download/community
  - Start it: run `mongod` in a terminal, or start the MongoDB service
  - You can also use MongoDB Compass to verify data

### 1. Clone the repo

```bash
git clone <your-repo-url>
cd EditorAssignment
```

### 2. Set up the backend

```bash
cd Backend
npm install
```

Create a `.env` file inside `Backend/`:

```
MONGO_URI=mongodb://localhost:27017/collab-editor
PORT=4000
JWT_SECRET=supersecretkey
```

Start the backend:

```bash
# with nodemon (auto-restart on changes)
npx nodemon index.js

# or plain node
node index.js
```

You should see:
```
server running on port 4000
MongoDB connected
```

### 3. Set up the frontend

Open a new terminal:

```bash
cd Frontend
npm install
npm run dev
```

You should see:
```
VITE ready in ...ms
Local: http://localhost:5173/
```

### 4. Try it out

1. Open `http://localhost:5173` in two browser tabs
2. Register an account in one tab (or both with different usernames)
3. Start typing in one tab — you should see it appear in the other in real time

---

## How authentication works

- `POST /api/auth/register` — creates a user, password is hashed with bcrypt, returns a JWT
- `POST /api/auth/login` — checks password against hash, returns a JWT
- Token is saved in `localStorage`
- The editor only renders if a token exists — no token means you see the login page

---

## Conflict Resolution Strategy

### The problem

Without any conflict handling, the editor works like this:

- User A and User B both have the same document open
- Both type at the same time
- Both send their full updated content to the server
- Whoever's message arrives last overwrites the other's changes — **data is lost**

This is called "last write wins" and it's not acceptable for a real collaborative tool.

### What we use — Operational Transformation (OT)

Instead of sending the full document content, each keystroke is turned into a small **operation**:

```js
{ type: "insert", position: 5, text: "hello", baseVersion: 3 }
{ type: "delete", position: 2, length: 1, baseVersion: 3 }
```

The `baseVersion` is the document version the user was looking at when they made the edit.

### How the server handles concurrent ops

The server keeps an in-memory history of every op that has been applied, and a version counter.

When an op arrives:

1. Check its `baseVersion`
2. If `baseVersion` is behind the current server version, the document has changed since this user made their edit
3. **Transform** the incoming op against every op that happened after `baseVersion`
4. Apply the transformed op to the document
5. Broadcast the transformed op to everyone in the room

The transform step adjusts the position of the incoming op so it still makes sense on the updated document.

### The 4 transform cases

| op1 (already applied) | op2 (incoming) | what we do |
|---|---|---|
| insert at pos 3 | insert at pos 5 | shift op2 right by op1's text length |
| insert at pos 3 | insert at pos 1 | no change needed |
| delete at pos 3 | insert at pos 5 | shift op2 left by op1's delete length |
| delete at pos 3 | delete at pos 3 | op2 becomes a no-op (already gone) |

### Example

```
Both users start at version 3, document = "hello"

User A types " world" at position 5  → op: insert pos 5, text " world", baseVersion 3
User B types "!" at position 5       → op: insert pos 5, text "!",     baseVersion 3

Server receives A first:
  applies insert pos 5 " world" → "hello world", version = 4

Server receives B (baseVersion 3, server is at 4):
  transform B against A's op:
    B.position (5) >= A.position (5) → shift B right by 6 (length of " world")
    B becomes: insert pos 11, text "!"
  applies transformed B → "hello world!", version = 5

Result: "hello world!" — both edits preserved ✓
Without OT: "hello!" — A's edit would be lost ✗
```

### Trade-offs and known limitations

**What works well:**
- Single character inserts and deletes are handled correctly
- Late-arriving ops (from a slow connection) are transformed correctly against everything they missed
- The document always converges to the same state on all clients

**Known limitations:**

1. **Replace operations are simplified** — when a user selects text and types over it (delete + insert at once), we currently only send the insert half. The selected text is not deleted. A proper fix would be to send a `replace` op type or two ops in sequence.

2. **In-memory history grows forever** — op history is stored in a JavaScript array in memory. For a document with thousands of edits this will consume a lot of RAM. The fix is periodic snapshots: save the current content to MongoDB, record a `snapshotVersion`, and discard all history older than that version.

3. **History is lost on server restart** — because history is in memory, if the server restarts all clients need to reload the page. Persisting op history to MongoDB would fix this.

4. **No cursor position sync** — when a remote op shifts text around, the local user's cursor might jump to the wrong position. A proper implementation adjusts cursor position using the same transform logic.

5. **Single document** — right now everyone edits the same `"default-doc"`. Adding multiple documents would need a room/URL concept like `/doc/:id`.

**What I'd do with more time:**
- Persist op history to MongoDB so restarts are seamless
- Add cursor presence (show where each user's cursor is with their name)
- Add a debounced MongoDB write instead of writing on every op
- Add snapshot/compaction to keep memory usage bounded
- Handle the replace case properly with composite ops
