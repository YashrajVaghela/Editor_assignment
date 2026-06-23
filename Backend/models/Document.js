const mongoose = require("mongoose")

const documentSchema = new mongoose.Schema({
  // we use a custom string id so frontend can pass any docId
  // like "default" or a uuid
  _id: {
    type: String,
    required: true
  },
  content: {
    type: String,
    default: ""
  }
})

const Document = mongoose.model("Document", documentSchema)

module.exports = Document
