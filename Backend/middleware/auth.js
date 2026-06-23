const jwt = require("jsonwebtoken")

const JWT_SECRET = process.env.JWT_SECRET || "supersecretkey"

function authMiddleware(req, res, next) {
  // expect token in header like:  Authorization: Bearer <token>
  const authHeader = req.headers["authorization"]

  if (!authHeader) {
    return res.status(401).json({ message: "No token provided" })
  }

  const token = authHeader.split(" ")[1]

  if (!token) {
    return res.status(401).json({ message: "Token missing" })
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET)
    req.user = decoded  // { id, username }
    next()
  } catch (err) {
    return res.status(401).json({ message: "Invalid or expired token" })
  }
}

module.exports = authMiddleware
