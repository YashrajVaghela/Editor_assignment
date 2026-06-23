const jwt = require("jsonwebtoken")
const User = require("../models/User")

const JWT_SECRET = process.env.JWT_SECRET || "supersecretkey"

// POST /api/auth/register
const register = async (req, res) => {
  const { username, password } = req.body

  if (!username || !password) {
    return res.status(400).json({ message: "username and password required" })
  }

  try {
    // check if user already exists
    const existing = await User.findOne({ username })
    if (existing) {
      return res.status(400).json({ message: "username already taken" })
    }

    // create user — password gets hashed by the pre save hook in model
    const user = await User.create({ username, password })

    // make a token
    const token = jwt.sign(
      { id: user._id, username: user.username },
      JWT_SECRET,
      { expiresIn: "7d" }
    )

    res.status(201).json({ token, username: user.username })
  } catch (err) {
    res.status(500).json({ message: err.message })
  }
}

// POST /api/auth/login
const login = async (req, res) => {
  const { username, password } = req.body

  if (!username || !password) {
    return res.status(400).json({ message: "username and password required" })
  }

  try {
    const user = await User.findOne({ username })
    if (!user) {
      return res.status(401).json({ message: "invalid credentials" })
    }

    // use the matchPassword method from the model
    const isMatch = await user.matchPassword(password)
    if (!isMatch) {
      return res.status(401).json({ message: "invalid credentials" })
    }

    const token = jwt.sign(
      { id: user._id, username: user.username },
      JWT_SECRET,
      { expiresIn: "7d" }
    )

    res.status(200).json({ token, username: user.username })
  } catch (err) {
    res.status(500).json({ message: err.message })
  }
}

module.exports = { register, login }
