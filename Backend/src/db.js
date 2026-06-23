const mongoose = require("mongoose");

const MONGO_URI =
  process.env.MONGO_URI ||
  "mongodb+srv://vaghelayashraj122:1111@cluster0.obwt3.mongodb.net/collab-editor?appName=Cluster0";

async function connectDB() {
  try {
    await mongoose.connect(MONGO_URI);
    console.log("[DB] Connected to MongoDB Atlas");
  } catch (err) {
    console.error("[DB] Connection error:", err.message);
    process.exit(1);
  }
}

module.exports = { connectDB };
