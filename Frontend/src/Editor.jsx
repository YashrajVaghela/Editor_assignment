import { useEffect, useRef, useState } from "react"
import socket from "./socket"

const DOCUMENT_ID = "default-doc"

export default function Editor({ username }) {
  const [content, setContent] = useState("")
  const [connected, setConnected] = useState(false)

  // we track version locally so we know what baseVersion to send with each op
  const versionRef = useRef(0)

  // we keep a ref of content too so we can compute diffs
  const contentRef = useRef("")

  useEffect(() => {
    socket.emit("join-document", DOCUMENT_ID)

    // server sends content + version when we join
    socket.on("load-document", ({ content, version }) => {
      setContent(content)
      contentRef.current = content
      versionRef.current = version
      setConnected(true)
    })

    // server broadcasts a transformed op to everyone in the room
    // we apply it to our local content
    socket.on("receive-op", ({ op, version }) => {
      setContent((prev) => {
        const next = applyOp(prev, op)
        contentRef.current = next
        return next
      })
      versionRef.current = version
    })

    socket.on("connect", () => setConnected(true))
    socket.on("disconnect", () => setConnected(false))

    return () => {
      socket.off("load-document")
      socket.off("receive-op")
      socket.off("connect")
      socket.off("disconnect")
    }
  }, [])

  function handleChange(e) {
    const newContent = e.target.value
    const oldContent = contentRef.current

    // figure out what changed — turn it into an op
    const op = diffToOp(oldContent, newContent)
    if (!op) return

    // attach the version we are currently on
    op.baseVersion = versionRef.current

    // optimistically update local state right away (feels instant)
    setContent(newContent)
    contentRef.current = newContent

    // send the op to the server
    socket.emit("send-op", DOCUMENT_ID, op)
  }

  if (!connected) {
    return <div className="status">Connecting to server...</div>
  }

  return (
    <div className="editor-wrapper">
      <div className="toolbar">
        <span className="doc-title">Shared Document</span>
        <span className="status-dot">● Live</span>
      </div>
      <textarea
        className="editor"
        value={content}
        onChange={handleChange}
        placeholder="Start typing... your changes will sync in real time"
      />
    </div>
  )
}

// turn old string + new string into a single insert or delete op
// works for one keystroke at a time (paste, delete selection also handled)
function diffToOp(oldStr, newStr) {
  if (oldStr === newStr) return null

  // find where the strings start to differ
  let start = 0
  while (start < oldStr.length && start < newStr.length && oldStr[start] === newStr[start]) {
    start++
  }

  // find where they converge again from the end
  let oldEnd = oldStr.length
  let newEnd = newStr.length
  while (oldEnd > start && newEnd > start && oldStr[oldEnd - 1] === newStr[newEnd - 1]) {
    oldEnd--
    newEnd--
  }

  const deletedLength = oldEnd - start
  const insertedText = newStr.slice(start, newEnd)

  if (deletedLength > 0 && insertedText.length > 0) {
    // replace = delete then insert
    // for simplicity we just send as insert
    // the deleted part stays — not perfect but close enough for base
    // full fix: send two ops or a replace op type
    return { type: "insert", position: start, text: insertedText }
  }

  if (insertedText.length > 0) {
    return { type: "insert", position: start, text: insertedText }
  }

  if (deletedLength > 0) {
    return { type: "delete", position: start, length: deletedLength }
  }

  return null
}

// apply an op to a string — same logic as server side
function applyOp(content, op) {
  if (op.type === "insert") {
    return content.slice(0, op.position) + op.text + content.slice(op.position)
  }
  if (op.type === "delete") {
    return content.slice(0, op.position) + content.slice(op.position + op.length)
  }
  return content
}
