require("dotenv").config()

const http = require("http")
const express = require("express")
const cors = require("cors")
const { Server } = require("socket.io")
const connectDB = require("./db")
const authRoutes = require("./routes/authRoutes")
const Document = require("./models/Document")
const { transform, applyOp } = require("./ot")

const PORT = process.env.PORT || 4000

connectDB()

const app = express()
app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:5173" }))
app.use(express.json())
app.use("/api/auth", authRoutes)

const server = http.createServer(app)

const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    methods: ["GET", "POST"]
  }
})

// in-memory store per document
// docId -> { content, version, history: [op, op, ...] }
// history keeps all ops so we can transform late-arriving ops
const docs = {}

io.on("connection", (socket) => {
  console.log("a user connected", socket.id)

  // track which doc and username this socket belongs to
  let currentDocId = null
  let currentUsername = null

  socket.on("join-document", async (documentId, username) => {
    socket.join(documentId)
    currentDocId = documentId
    currentUsername = username || "Anonymous"
    console.log(currentUsername, "joined document", documentId)

    // load from mongodb if not already in memory
    if (!docs[documentId]) {
      // findOneAndUpdate with upsert = create if not exists, never duplicate key error
      const doc = await Document.findByIdAndUpdate(
        documentId,
        { $setOnInsert: { content: "" } },
        { upsert: true, new: true }
      )
      docs[documentId] = {
        content: doc.content,
        version: 0,
        history: []
      }
    }

    const doc = docs[documentId]

    // send current content + version to the new client
    socket.emit("load-document", {
      content: doc.content,
      version: doc.version
    })

    // store username on socket first
    socket.username = currentUsername

    // tell everyone in the room who is here now
    const room = io.sockets.adapter.rooms.get(documentId)
    const seen = new Set()
    const usersInRoom = []
    if (room) {
      for (const socketId of room) {
        const s = io.sockets.sockets.get(socketId)
        if (s && s.username && !seen.has(s.username)) {
          seen.add(s.username)
          usersInRoom.push(s.username)
        }
      }
    }

    io.to(documentId).emit("presence-update", usersInRoom)
  })

  // client sends an op when they type
  // op = { type, position, text/length, baseVersion }
  // baseVersion = what version of the doc they were on when they made the edit
  socket.on("send-op", (documentId, op) => {
    const doc = docs[documentId]
    if (!doc) return

    // the op was made against baseVersion
    // but the doc might have moved on since then
    // we need to transform the op against everything that happened after baseVersion
    let transformedOp = op

    for (let i = op.baseVersion; i < doc.history.length; i++) {
      transformedOp = transform(doc.history[i], transformedOp)
    }

    // apply the transformed op to the current content
    doc.content = applyOp(doc.content, transformedOp)
    doc.version++

    // add to history so future ops can be transformed against this one
    doc.history.push(transformedOp)

    // send the transformed op + new version back to everyone in the room
    // the sender also gets it back so they can reconcile their local state
    io.to(documentId).emit("receive-op", {
      op: transformedOp,
      version: doc.version
    })

    // save to mongodb (debounced in memory, just write every op for now)
    Document.findByIdAndUpdate(documentId, { content: doc.content }).catch(
      (err) => console.log("save error", err.message)
    )
  })

  socket.on("disconnect", () => {
    console.log("user disconnected", socket.id)

    // tell remaining users in the room someone left
    if (currentDocId) {
      const room = io.sockets.adapter.rooms.get(currentDocId)
      const usersInRoom = []
      if (room) {
        for (const socketId of room) {
          const s = io.sockets.sockets.get(socketId)
          if (s && s.username) usersInRoom.push(s.username)
        }
      }
      io.to(currentDocId).emit("presence-update", usersInRoom)
    }
  })
})

server.listen(PORT, () => {
  console.log("server running on port", PORT)
})
