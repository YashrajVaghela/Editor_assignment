import { useEffect, useRef, useState } from "react"
import socket from "./socket"

// we use one fixed document id for now
// later we can make this dynamic (from url or login)
const DOCUMENT_ID = "default-doc"

// how long to wait after typing stops before saving to mongodb
const SAVE_INTERVAL = 2000

export default function Editor({ username }) {
  const [content, setContent] = useState("")
  const [connected, setConnected] = useState(false)
  const isRemoteChange = useRef(false)

  useEffect(() => {
    // tell server we want to open this document
    socket.emit("join-document", DOCUMENT_ID)

    // server sends back the saved content
    socket.on("load-document", (savedContent) => {
      setContent(savedContent)
      setConnected(true)
    })

    // someone else made a change — update our textarea
    socket.on("receive-changes", (newContent) => {
      isRemoteChange.current = true
      setContent(newContent)
    })

    socket.on("connect", () => setConnected(true))
    socket.on("disconnect", () => setConnected(false))

    return () => {
      socket.off("load-document")
      socket.off("receive-changes")
      socket.off("connect")
      socket.off("disconnect")
    }
  }, [])

  // save to mongodb every SAVE_INTERVAL ms after typing stops
  useEffect(() => {
    const timer = setTimeout(() => {
      socket.emit("save-document", DOCUMENT_ID, content)
    }, SAVE_INTERVAL)

    return () => clearTimeout(timer)
  }, [content])

  function handleChange(e) {
    const newContent = e.target.value
    setContent(newContent)

    // send changes to everyone else in the room
    socket.emit("send-changes", DOCUMENT_ID, newContent)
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
