import { useEffect, useRef, useState } from "react"
import socket from "./socket"

const DOCUMENT_ID = "default-doc"

export default function Editor({ username }) {
  const [content, setContent] = useState("")
  const [connected, setConnected] = useState(false)
  const [users, setUsers] = useState([])

  const versionRef = useRef(0)
  const contentRef = useRef("")
  const hasJoinedRef = useRef(false)  // track if we already joined once

  // queue for ops typed while offline — replayed on reconnect
  const offlineQueueRef = useRef([])

  // undo stack — each entry is the inverse op
  const undoStackRef = useRef([])

  useEffect(() => {
    // pass username so server knows who this is
    socket.emit("join-document", DOCUMENT_ID, username)
    hasJoinedRef.current = true

    socket.on("load-document", ({ content, version }) => {
      setContent(content)
      contentRef.current = content
      versionRef.current = version
      setConnected(true)

      // replay any ops that were queued while offline
      if (offlineQueueRef.current.length > 0) {
        console.log("replaying", offlineQueueRef.current.length, "offline ops")
        offlineQueueRef.current.forEach((op) => {
          op.baseVersion = versionRef.current
          socket.emit("send-op", DOCUMENT_ID, op)
        })
        offlineQueueRef.current = []
      }
    })

    socket.on("receive-op", ({ op, version }) => {
      setContent((prev) => {
        const next = applyOp(prev, op)
        contentRef.current = next
        return next
      })
      versionRef.current = version
    })

    // presence — list of usernames currently in the doc
    socket.on("presence-update", (userList) => {
      setUsers(userList)
    })

    socket.on("connect", () => {
      setConnected(true)
      // only re-join on reconnect (not first connect — already done above)
      if (hasJoinedRef.current) {
        socket.emit("join-document", DOCUMENT_ID, username)
      }
    })

    socket.on("disconnect", () => {
      setConnected(false)
    })

    return () => {
      socket.off("load-document")
      socket.off("receive-op")
      socket.off("presence-update")
      socket.off("connect")
      socket.off("disconnect")
    }
  }, [username])

  function handleChange(e) {
    const newContent = e.target.value
    const oldContent = contentRef.current

    const op = diffToOp(oldContent, newContent)
    if (!op) return

    op.baseVersion = versionRef.current

    setContent(newContent)
    contentRef.current = newContent

    if (socket.connected) {
      socket.emit("send-op", DOCUMENT_ID, op)
    } else {
      // offline — queue the op, will replay when we reconnect
      offlineQueueRef.current.push(op)
      console.log("offline — queued op, total queued:", offlineQueueRef.current.length)
    }

    // push the inverse op onto the undo stack
    // inverse of insert = delete, inverse of delete = insert
    const inverseOp = invertOp(op, newContent)
    undoStackRef.current.push(inverseOp)
  }

  function handleUndo() {
    if (undoStackRef.current.length === 0) return

    const inverseOp = undoStackRef.current.pop()
    inverseOp.baseVersion = versionRef.current

    const newContent = applyOp(contentRef.current, inverseOp)
    setContent(newContent)
    contentRef.current = newContent

    if (socket.connected) {
      socket.emit("send-op", DOCUMENT_ID, inverseOp)
    }
  }

  // ctrl+z / cmd+z keyboard shortcut
  function handleKeyDown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === "z") {
      e.preventDefault()
      handleUndo()
    }
  }

  return (
    <div className="editor-wrapper">
      <div className="toolbar">
        <span className="doc-title">Shared Document</span>
        <div className="toolbar-right">
          <button className="undo-btn" onClick={handleUndo} title="Undo (Ctrl+Z)">
            ↩ Undo
          </button>
          {/* presence indicator */}
          <div className="presence">
            {users.map((u) => (
              <span key={u} className="presence-badge" title={u}>
                {u[0].toUpperCase()}
              </span>
            ))}
            <span className="presence-count">
              {users.length} {users.length === 1 ? "person" : "people"} editing
            </span>
          </div>
          <span className={connected ? "status-dot" : "status-dot offline"}>
            {connected ? "● Live" : "○ Reconnecting..."}
          </span>
        </div>
      </div>
      <textarea
        className="editor"
        value={content}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder="Start typing... your changes will sync in real time"
      />
    </div>
  )
}

function diffToOp(oldStr, newStr) {
  if (oldStr === newStr) return null

  let start = 0
  while (start < oldStr.length && start < newStr.length && oldStr[start] === newStr[start]) {
    start++
  }

  let oldEnd = oldStr.length
  let newEnd = newStr.length
  while (oldEnd > start && newEnd > start && oldStr[oldEnd - 1] === newStr[newEnd - 1]) {
    oldEnd--
    newEnd--
  }

  const deletedLength = oldEnd - start
  const insertedText = newStr.slice(start, newEnd)

  if (insertedText.length > 0 && deletedLength > 0) {
    return { type: "insert", position: start, text: insertedText }
  }
  if (insertedText.length > 0) {
    return { type: "insert", position: start, text: insertedText }
  }
  if (deletedLength > 0) {
    return {
      type: "delete",
      position: start,
      length: deletedLength,
      deletedText: oldStr.slice(start, oldEnd)  // save for undo
    }
  }
  return null
}

function applyOp(content, op) {
  if (op.type === "insert") {
    return content.slice(0, op.position) + op.text + content.slice(op.position)
  }
  if (op.type === "delete") {
    return content.slice(0, op.position) + content.slice(op.position + op.length)
  }
  return content
}

// invert an op so we can undo it
// inverse of insert("hello" at 5) = delete(5 chars at 5)
// inverse of delete(3 chars at 2) = insert(the deleted text back at 2)
function invertOp(op, contentAfterOp) {
  if (op.type === "insert") {
    return {
      type: "delete",
      position: op.position,
      length: op.text.length
    }
  }
  if (op.type === "delete") {
    // we need the text that was deleted — get it from content before the op
    // contentAfterOp has the deletion already applied, so we can't get it back here
    // instead we store the deleted text on the op when we create it
    return {
      type: "insert",
      position: op.position,
      text: op.deletedText || ""
    }
  }
  return op
}
