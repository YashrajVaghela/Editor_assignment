const mongoose = require("mongoose");

const documentSchema = new mongoose.Schema(
  {
    // We use a fixed docId so all clients share the same document.
    // Later we can support multiple docs by adding a room/docId concept.
    docId: {
      type: String,
      required: true,
      unique: true,
      default: "default",
    },
    content: {
      type: String,
      default: "",
    },
    // Revision counter — increments with every accepted operation.
    // This is the foundation for OT in later steps.
    revision: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Document", documentSchema);
