const mongoose = require("mongoose")

const documentSchema = new mongoose.Schema({
  content: {
    type: String,
    default: ""
  }
})

const Document = mongoose.model("Document", documentSchema)

module.exports = Document
