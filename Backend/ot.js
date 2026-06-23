// Operational Transformation
// 
// An op looks like one of these:
//   { type: "insert", position: 5, text: "hello" }
//   { type: "delete", position: 5, length: 3 }
//
// transform(op1, op2) answers the question:
//   "op1 was applied first. how do i adjust op2 so it still
//    does what the user intended on the new document?"

function transform(op1, op2) {
  // both inserts
  if (op1.type === "insert" && op2.type === "insert") {
    if (op2.position >= op1.position) {
      // op1 inserted text before op2's position
      // so op2's position needs to shift right
      return { ...op2, position: op2.position + op1.text.length }
    }
    // op2 is before op1 — no change needed
    return op2
  }

  // both deletes
  if (op1.type === "delete" && op2.type === "delete") {
    if (op2.position > op1.position) {
      // op1 deleted text before op2 — shift op2 left
      return { ...op2, position: op2.position - op1.length }
    }
    if (op2.position === op1.position) {
      // both deleted at same spot — op2 is now a no-op
      return { ...op2, length: 0 }
    }
    // op2 is before op1 — no change needed
    return op2
  }

  // op1 is insert, op2 is delete
  if (op1.type === "insert" && op2.type === "delete") {
    if (op2.position >= op1.position) {
      // insert pushed the delete position forward
      return { ...op2, position: op2.position + op1.text.length }
    }
    return op2
  }

  // op1 is delete, op2 is insert
  if (op1.type === "delete" && op2.type === "insert") {
    if (op2.position > op1.position) {
      // delete pulled the insert position back
      return { ...op2, position: op2.position - op1.length }
    }
    return op2
  }

  return op2
}

// apply an op to a string and return the new string
function applyOp(content, op) {
  if (op.type === "insert") {
    return (
      content.slice(0, op.position) +
      op.text +
      content.slice(op.position)
    )
  }

  if (op.type === "delete") {
    return (
      content.slice(0, op.position) +
      content.slice(op.position + op.length)
    )
  }

  return content
}

module.exports = { transform, applyOp }
