require("dotenv").config()

const http = require("http")
const express = require("express")
const { Server } = require("socket.io")
const connectDB = require("./utils/db")
const authRoutes = require("./routes/authRoutes")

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

  socket.on("disconnect", () => {
    console.log("user disconnected", socket.id)
  })
})

server.listen(PORT, () => {
  console.log("server running on port", PORT)
})
