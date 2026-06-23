require("dotenv").config();
const http = require("http");
const { connectDB } = require("./db");
const { attachWebSocket } = require("./wsHandler");

const PORT = process.env.PORT || 4000;

async function main() {
  // 1. Connect to MongoDB Atlas first
  await connectDB();

  // 2. Create a plain HTTP server (no Express needed for the base)
  //    We add a minimal health-check endpoint so the frontend can verify the server is up.
  const httpServer = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }
    // All other HTTP traffic → 404
    res.writeHead(404);
    res.end();
  });

  // 3. Attach the WebSocket server to the same HTTP server
  attachWebSocket(httpServer);

  // 4. Start listening
  httpServer.listen(PORT, () => {
    console.log(`[HTTP] Server listening on http://localhost:${PORT}`);
    console.log(`[WS]   WebSocket endpoint: ws://localhost:${PORT}`);
  });
}

main();
