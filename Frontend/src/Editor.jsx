import { useEffect, useRef, useState } from "react"
import socket from "./socket"

const DOCUMENT_ID = "default-doc"

export default function Editor({ username }) {
  const [content, setContent] = useState("")
  const [connected, setConnected] = useState(false)
  const [users, setUsers] = useState([])

  const versionRef = useRef(0)
  const contentRef = useRef("")

  // queue for ops typed while offline — replayed on reconnect
  const offlineQueueRef = useRef([])

  useEffect(() => {
    // pass username so server knows who this is
    socket.emit("join-document", DOCUMENT_ID, username)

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
      // re-join on reconnect so server sends us fresh content
      socket.emit("join-document", DOCUMENT_ID, username)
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
  }

  return (
    <div className="editor-wrapper">
      <div className="toolbar">
        <span className="doc-title">Shared Document</span>
        <div className="toolbar-right">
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
    return { type: "delete", position: start, length: deletedLength }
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
