import { io } from "socket.io-client"

// in production this will be the deployed backend URL
// in development it falls back to localhost
const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || "http://localhost:4000"

const socket = io(BACKEND_URL)

export default socket
