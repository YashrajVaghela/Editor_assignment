import { io } from "socket.io-client"

// connect to our backend
const socket = io("http://localhost:4000")

export default socket
