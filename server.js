require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || '';
const USERS_FILE = path.join(__dirname, 'users.json');

// In-memory store for active login sessions: token -> { userId, username }
const sessions = new Map();

// Connect to MongoDB using the URI stored in .env
mongoose
  .connect(MONGODB_URI)
  .then(() => {
    console.log('Connected to MongoDB');
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err.message);
  });

// Mongoose schema & model for code snippets (replaces data.json)
const snippetSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  userId: { type: String, required: true, index: true },
  title: { type: String, required: true, trim: true },
  language: { type: String, required: true, trim: true },
  code: { type: String, required: true },
  createdAt: { type: String, required: true },
});

const Snippet = mongoose.model('Snippet', snippetSchema);

// On startup, check if users.json exists; if not, create it with []
if (!fs.existsSync(USERS_FILE)) {
  fs.writeFileSync(USERS_FILE, '[]', 'utf-8');
}

// Helper functions to read and write JSON arrays on disk
function readJson(filePath) {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw);
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

// Hash a password with a random salt using Node's built-in scrypt
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

// Verify a plain password against a stored salt + hash using timing-safe comparison
function verifyPassword(password, salt, storedHash) {
  const hashBuffer = crypto.scryptSync(password, salt, 64);
  const storedBuffer = Buffer.from(storedHash, 'hex');
  if (hashBuffer.length !== storedBuffer.length) return false;
  return crypto.timingSafeEqual(hashBuffer, storedBuffer);
}

// Create a new session token and store it in memory
function createSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId: user.id, username: user.username });
  return token;
}

// Middleware: serve static files (index.html, app.js) from the public/ folder
app.use(express.static('public'));

// Middleware: parse incoming JSON request bodies into req.body
app.use(express.json());

// Auth middleware: checks the Bearer token and attaches the logged-in user to req.user
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token || !sessions.has(token)) {
    return res.status(401).json({ error: 'Unauthorized. Please log in.' });
  }

  req.token = token;
  req.user = sessions.get(token);
  next();
}

// POST /api/auth/register — creates a new user account with a hashed password
app.post('/api/auth/register', (req, res) => {
  const { username, password } = req.body || {};

  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Login ID and password are required.' });
  }

  const cleanUsername = username.trim();
  if (cleanUsername.length < 3) {
    return res.status(400).json({ error: 'Login ID must be at least 3 characters long.' });
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(cleanUsername)) {
    return res.status(400).json({
      error: 'Login ID can only use letters, numbers, dots, underscores, or hyphens.',
    });
  }
  if (password.length < 4) {
    return res.status(400).json({ error: 'Password must be at least 4 characters long.' });
  }

  try {
    const users = readJson(USERS_FILE);
    const exists = users.some(
      (u) => u.username.toLowerCase() === cleanUsername.toLowerCase()
    );
    if (exists) {
      return res.status(409).json({ error: 'That Login ID is already taken.' });
    }

    const { salt, hash } = hashPassword(password);
    const newUser = {
      id: Date.now().toString(),
      username: cleanUsername,
      salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };

    users.push(newUser);
    writeJson(USERS_FILE, users);

    const token = createSession(newUser);
    res.status(201).json({
      token,
      user: { id: newUser.id, username: newUser.username },
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create account.' });
  }
});

// POST /api/auth/login — verifies Login ID and password and returns a session token
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};

  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Login ID and password are required.' });
  }

  const cleanUsername = username.trim();
  if (!cleanUsername || !password) {
    return res.status(400).json({ error: 'Login ID and password cannot be empty.' });
  }

  try {
    const users = readJson(USERS_FILE);
    const user = users.find(
      (u) => u.username.toLowerCase() === cleanUsername.toLowerCase()
    );

    if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid Login ID or password.' });
    }

    const token = createSession(user);
    res.json({
      token,
      user: { id: user.id, username: user.username },
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to log in.' });
  }
});

// GET /api/auth/me — returns the currently logged-in user (used to restore session on reload)
app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: { id: req.user.userId, username: req.user.username } });
});

// POST /api/auth/logout — invalidates the current session token
app.post('/api/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (token) {
    sessions.delete(token);
  }
  res.json({ message: 'Logged out successfully.' });
});

// GET /api/snippets — returns only the snippets owned by the logged-in user from MongoDB
app.get('/api/snippets', requireAuth, async (req, res) => {
  try {
    const userSnippets = await Snippet.find({ userId: req.user.userId }).sort({
      createdAt: -1,
    });
    res.json(userSnippets);
  } catch (err) {
    res.status(500).json({ error: 'Failed to read snippets.' });
  }
});

// POST /api/snippets — validates input, attaches logged-in userId, saves to MongoDB, and returns 201 Created
app.post('/api/snippets', requireAuth, async (req, res) => {
  const { title, language, code } = req.body || {};

  // Validate that title, language, and code are provided and not just whitespace
  if (
    typeof title !== 'string' || !title.trim() ||
    typeof language !== 'string' || !language.trim() ||
    typeof code !== 'string' || !code.trim()
  ) {
    return res.status(400).json({
      error: 'Title, language, and code are all required and cannot be empty.',
    });
  }

  try {
    const newSnippet = await Snippet.create({
      id: Date.now().toString(),
      userId: req.user.userId,
      title: title.trim(),
      language: language.trim(),
      code: code,
      createdAt: new Date().toISOString(),
    });

    res.status(201).json(newSnippet);
  } catch (err) {
    res.status(500).json({ error: 'Failed to save snippet.' });
  }
});

// DELETE /api/snippets/:id — removes a snippet from MongoDB only if it belongs to the logged-in user
app.delete('/api/snippets/:id', requireAuth, async (req, res) => {
  const { id } = req.params;

  try {
    const deleted = await Snippet.findOneAndDelete({
      id,
      userId: req.user.userId,
    });

    if (!deleted) {
      return res.status(404).json({ error: 'Snippet not found.' });
    }

    res.json({ message: 'Snippet deleted successfully.', id });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete snippet.' });
  }
});

// Start the Express server and log the clickable local URL
app.listen(PORT, () => {
  console.log(`Code Snippet Vault running at http://localhost:${PORT}`);
});
