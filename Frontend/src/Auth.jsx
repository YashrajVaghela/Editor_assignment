import { useState } from "react"

// simple login / register form
// toggles between two modes with the same form

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || "http://localhost:4000"

export default function Auth({ onLogin }) {
  const [isLogin, setIsLogin] = useState(true)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError("")
    setLoading(true)

    const url = isLogin
      ? `${BACKEND_URL}/api/auth/login`
      : `${BACKEND_URL}/api/auth/register`

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.message || "something went wrong")
        return
      }

      // save token and username to localStorage
      localStorage.setItem("token", data.token)
      localStorage.setItem("username", data.username)

      // tell App.jsx we are logged in
      onLogin(data.username)
    } catch (err) {
      setError("could not reach server")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-box">
        <h2>{isLogin ? "Login" : "Register"}</h2>

        <form onSubmit={handleSubmit} className="auth-form">
          <input
            type="text"
            placeholder="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          <input
            type="password"
            placeholder="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          {error && <p className="auth-error">{error}</p>}

          <button type="submit" disabled={loading}>
            {loading ? "please wait..." : isLogin ? "Login" : "Register"}
          </button>
        </form>

        <p className="auth-switch">
          {isLogin ? "no account?" : "already have one?"}{" "}
          <span onClick={() => { setIsLogin(!isLogin); setError("") }}>
            {isLogin ? "register" : "login"}
          </span>
        </p>
      </div>
    </div>
  )
}
