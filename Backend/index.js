require("dotenv").config()

const http = require("http")
const express = require("express")
const { Server } = require("socket.io")
const connectDB = require("./db")
const authRoutes = require("./routes/authRoutes")
const Document = require("./models/Document")

const PORT = process.env.PORT || 4000

// connect to mongodb first
connectDB()

// make express app
const app = express()
app.use(express.json())

// routes
app.use("/api/auth", authRoutes)

// make http server from express app
const server = http.createServer(app)

// attach socket.io to that http server
const io = new Server(server, {
  cors: {
    origin: "http://localhost:5173",
    methods: ["GET", "POST"]
  }
})

// when a client connects
io.on("connection", (socket) => {
  console.log("a user connected", socket.id)

  // client sends this event to open a document
  // data = { documentId }
  socket.on("join-document", async (documentId) => {
    // join a socket.io room for this document
    // so we can broadcast only to people editing the same doc
    socket.join(documentId)
    console.log(socket.id, "joined document", documentId)

    // load the document from mongodb
    // if it doesnt exist yet, create it with empty content
    let document = await Document.findById(documentId)
    if (!document) {
      document = await Document.create({ _id: documentId, content: "" })
    }

    // send the current content back to just this client
    socket.emit("load-document", document.content)
  })

  // client sends this whenever they type something
  // data = the full updated content (delta from quill or just raw text)
  socket.on("send-changes", (documentId, delta) => {
    // broadcast to everyone else in the same room
    // we use socket.to() so the sender doesnt get their own changes back
    socket.to(documentId).emit("receive-changes", delta)
  })

  // client sends this to save to mongodb
  // we do this on a debounce from the frontend side
  socket.on("save-document", async (documentId, content) => {
    await Document.findByIdAndUpdate(documentId, { content })
    console.log("document saved", documentId)
  })

  socket.on("disconnect", () => {
    console.log("user disconnected", socket.id)
  })
})

server.listen(PORT, () => {
  console.log("server running on port", PORT)
})
