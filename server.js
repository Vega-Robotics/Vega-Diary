// Vega Robotics diary: serves the website and saves notes in MongoDB.
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { MongoClient, ObjectId, Binary } = require("mongodb");

const { MONGODB_URI, TEAM_PASSCODE, PORT = 3000 } = process.env;
if (!MONGODB_URI || !TEAM_PASSCODE) {
  console.error("Set MONGODB_URI and TEAM_PASSCODE in the .env file first.");
  process.exit(1);
}

const FOUNDERS = ["Anjali", "Saurabh", "Suraj"];
const MAX_BODY = 6 * 1024 * 1024; // enough for a 5-minute voice note
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/images/anjali.jpeg": ["images/anjali.jpeg", "image/jpeg"],
  "/images/saurabh.jpeg": ["images/saurabh.jpeg", "image/jpeg"],
  "/images/suraj.jpeg": ["images/suraj.jpeg", "image/jpeg"],
};

let notes, audios;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

// One shared team password. The browser shows its own login box.
function isAllowed(req) {
  const [type, value] = (req.headers.authorization || "").split(" ");
  if (type !== "Basic" || !value) return false;
  const text = Buffer.from(value, "base64").toString();
  const given = text.slice(text.indexOf(":") + 1);
  const hash = (s) => crypto.createHash("sha256").update(s).digest();
  return crypto.timingSafeEqual(hash(given), hash(TEAM_PASSCODE));
}

async function readJson(req) {
  if (!(req.headers["content-type"] || "").startsWith("application/json")) {
    throw new HttpError(415, "Send JSON.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "Voice note is too long.");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new HttpError(400, "Invalid data."); }
}

function clean(body) {
  const text = (v) => (typeof v === "string" ? v.trim().slice(0, 5000) : "");
  return { mood: text(body.mood).slice(0, 30), feeling: text(body.feeling), work: text(body.work) };
}

async function saveAudio(audio) {
  if (!audio) return null;
  if (typeof audio.data !== "string" || !/^audio\/(webm|mp4|ogg)/.test(audio.type)) {
    throw new HttpError(400, "Unsupported voice note.");
  }
  const result = await audios.insertOne({
    type: audio.type,
    data: new Binary(Buffer.from(audio.data, "base64")),
    createdAt: new Date(),
  });
  return result.insertedId.toString();
}

async function createNote(req, res) {
  const body = await readJson(req);
  if (!FOUNDERS.includes(body.name)) throw new HttpError(400, "Choose your name.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date)) throw new HttpError(400, "Choose a date.");
  const fields = clean(body);
  if (!fields.feeling && !fields.work && !body.audio) {
    throw new HttpError(400, "Write something or record a voice note.");
  }
  const audioId = await saveAudio(body.audio);
  const note = {
    name: body.name,
    date: body.date,
    ...fields,
    audioIds: audioId ? [audioId] : [],
    history: [],
    createdAt: new Date(),
    updatedAt: null,
  };
  await notes.insertOne(note);
  send(res, 201, { ok: true });
}

async function editNote(req, res, id) {
  const body = await readJson(req);
  const old = await notes.findOne({ _id: new ObjectId(id) });
  if (!old) throw new HttpError(404, "Note not found.");
  if (body.name !== old.name) throw new HttpError(403, `Only ${old.name} can edit this note.`);
  const fields = clean(body);
  if (!fields.feeling && !fields.work && !body.audio && !old.audioIds.length) {
    throw new HttpError(400, "A note cannot be empty.");
  }
  const audioId = await saveAudio(body.audio);
  // Nothing is lost: the old wording goes into history, new audio is added.
  const push = {
    history: { mood: old.mood, feeling: old.feeling, work: old.work, savedAt: new Date() },
  };
  if (audioId) push.audioIds = audioId;
  await notes.updateOne({ _id: old._id }, { $set: { ...fields, updatedAt: new Date() }, $push: push });
  send(res, 200, { ok: true });
}

async function sendAudio(req, res, id) {
  const doc = await audios.findOne({ _id: new ObjectId(id) });
  if (!doc) throw new HttpError(404, "Voice note not found.");
  const data = Buffer.from(doc.data.buffer);
  const headers = { "Content-Type": doc.type, "Accept-Ranges": "bytes" };
  // Safari asks for audio in pieces, so support "Range" requests.
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
  if (range) {
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : data.length - 1, data.length - 1);
    if (start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${data.length}` });
      return res.end();
    }
    res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${data.length}`, "Content-Length": end - start + 1 });
    return res.end(data.subarray(start, end + 1));
  }
  res.writeHead(200, { ...headers, "Content-Length": data.length });
  res.end(data);
}

async function handle(req, res) {
  if (!isAllowed(req)) {
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Vega Diary", charset="UTF-8"' });
    return res.end("Team password needed.");
  }
  const { pathname } = new URL(req.url, "http://localhost");
  let match;

  if (req.method === "GET" && FILES[pathname]) {
    const [file, type] = FILES[pathname];
    let content;
    try {
      content = await fs.readFile(path.join(__dirname, "public", file));
    } catch (err) {
      if (err.code === "ENOENT") throw new HttpError(404, "File not found.");
      throw err;
    }
    res.writeHead(200, { "Content-Type": type });
    return res.end(content);
  }
  if (req.method === "GET" && pathname === "/api/notes") {
    const list = await notes.find({}).sort({ date: -1, createdAt: -1 }).toArray();
    return send(res, 200, list);
  }
  if (req.method === "POST" && pathname === "/api/notes") return createNote(req, res);
  if (req.method === "PUT" && (match = /^\/api\/notes\/([a-f0-9]{24})$/.exec(pathname))) {
    return editNote(req, res, match[1]);
  }
  if (req.method === "GET" && (match = /^\/api\/audio\/([a-f0-9]{24})$/.exec(pathname))) {
    return sendAudio(req, res, match[1]);
  }
  // There is deliberately no delete route.
  throw new HttpError(404, "Not found.");
}

async function start() {
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  const db = client.db("vega_diary");
  notes = db.collection("notes");
  audios = db.collection("audios");

  http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (!err.status) console.error(err);
      if (res.headersSent) return res.end();
      send(res, err.status || 500, { error: err.status ? err.message : "Server error. Please try again." });
    });
  }).listen(PORT, () => console.log(`Diary running at http://localhost:${PORT}`));
}

start().catch((err) => {
  console.error("Could not connect to MongoDB:", err.message);
  process.exit(1);
});