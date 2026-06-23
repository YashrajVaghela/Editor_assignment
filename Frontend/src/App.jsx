import { useState } from "react"
import Editor from "./Editor"
import Auth from "./Auth"
import "./App.css"

export default function App() {
  // check if we already have a token from a previous session
  const [username, setUsername] = useState(localStorage.getItem("username"))

  function handleLogin(name) {
    setUsername(name)
  }

  function handleLogout() {
    localStorage.removeItem("token")
    localStorage.removeItem("username")
    setUsername(null)
  }

  // if not logged in show auth page
  if (!username) {
    return <Auth onLogin={handleLogin} />
  }

  // logged in — show the editor
  return (
    <div className="app">
      <div className="app-header">
        <h1 className="app-title">Collab Editor</h1>
        <div className="app-user">
          <span>👤 {username}</span>
          <button onClick={handleLogout} className="logout-btn">Logout</button>
        </div>
      </div>
      <Editor username={username} />
    </div>
  )
}
