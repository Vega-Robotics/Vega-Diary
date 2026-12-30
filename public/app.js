const $ = (id) => document.getElementById(id);
const MAX_SECONDS = 300;

let author = "";
let editing = null;   // the note being edited, if any
let notes = [];
let recorder = null;
let audioBlob = null;
let timerId = null;

// Today's date in the user's own timezone (YYYY-MM-DD).
function today() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

// Small helper to build elements safely (text is never treated as HTML).
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Older notes had two boxes; show them together as one note.
const noteText = (note) => [note.feeling, note.work].filter(Boolean).join("\n\n");

async function api(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function say(message) { $("status").textContent = message; }

/* ---------- who is writing ---------- */
function chooseAuthor(name) {
  author = name;
  document.querySelectorAll(".person").forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.name === name)));
  $("formTitle").textContent = `Hi ${name}, what's today's note?`;
  try { localStorage.setItem("author", name); } catch {}
}

document.querySelectorAll(".person").forEach((button) =>
  button.addEventListener("click", () => {
    if (editing && button.dataset.name !== editing.name) return say("Finish or cancel your edit first.");
    chooseAuthor(button.dataset.name);
  }));

/* ---------- voice recording ---------- */
function clearAudio() {
  audioBlob = null;
  $("preview").removeAttribute("src");
  $("preview").hidden = $("discard").hidden = true;
  $("record").hidden = false;
  $("timer").textContent = "";
}

async function startRecording() {
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    return say("Recording needs a modern browser on https or localhost.");
  }
  $("record").disabled = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    $("record").disabled = false;
    return say("Microphone not available. Please allow it in your browser.");
  }
  const type = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"]
    .find((t) => MediaRecorder.isTypeSupported(t));
  const chunks = [];
  recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 48000 });
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    clearInterval(timerId);
    stream.getTracks().forEach((t) => t.stop());
    audioBlob = new Blob(chunks, { type: recorder.mimeType });
    recorder = null;
    $("preview").src = URL.createObjectURL(audioBlob);
    $("preview").hidden = $("discard").hidden = false;
    $("record").hidden = true;
    $("record").classList.remove("recording");
    $("record").textContent = "🎙️ Record voice note";
    $("save").disabled = false;
  };
  recorder.start();
  let seconds = 0;
  $("record").disabled = false;
  $("record").classList.add("recording");
  $("record").textContent = "⏹ Stop recording";
  $("save").disabled = true;
  $("timer").textContent = "0:00";
  timerId = setInterval(() => {
    seconds++;
    $("timer").textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    if (seconds >= MAX_SECONDS) recorder.stop();
  }, 1000);
}

$("record").addEventListener("click", () => (recorder ? recorder.stop() : startRecording()));
$("discard").addEventListener("click", clearAudio);

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(",")[1]);
  reader.onerror = reject;
  reader.readAsDataURL(blob);
});

/* ---------- save and edit ---------- */
function resetForm() {
  editing = null;
  $("form").reset();
  $("date").value = today();
  $("date").disabled = false;
  $("save").textContent = "Save note";
  $("cancel").hidden = true;
  clearAudio();
}

function startEdit(note) {
  if (recorder) return say("Stop the recording first.");
  if (author !== note.name) {
    alert(`Only ${note.name} can edit this. If you are ${note.name}, select your name at the top.`);
    return;
  }
  resetForm();
  editing = note;
  $("date").value = note.date;
  $("date").disabled = true;
  $("note").value = noteText(note);
  $("tag").value = note.mood || "";
  $("save").textContent = "Save changes";
  $("cancel").hidden = false;
  say(`Editing your note from ${note.date}. A new recording is added to the old ones.`);
  $("form").scrollIntoView({ behavior: "smooth" });
}

$("cancel").addEventListener("click", () => {
  if (recorder) return say("Stop the recording first.");
  resetForm();
  say("");
});

$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!author) return say("Please choose your name at the top.");
  $("save").disabled = true;
  say("Saving…");
  try {
    // Same field names as before, so the server and old notes keep working:
    // the note goes in "work" and the special tag goes in "mood".
    const body = {
      name: author,
      date: $("date").value,
      mood: $("tag").value.trim(),
      feeling: "",
      work: $("note").value,
      audio: audioBlob ? { type: audioBlob.type, data: await toBase64(audioBlob) } : null,
    };
    await api(editing ? `/api/notes/${editing._id}` : "/api/notes", {
      method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    resetForm();
    say("Saved ✨");
    await loadNotes();
  } catch (err) {
    say(err.message); // the form stays filled, so nothing is lost
  } finally {
    $("save").disabled = false;
  }
});

/* ---------- list ---------- */
function noteCard(note) {
  const edit = el("button", { type: "button", className: "link", textContent: "Edit" });
  edit.addEventListener("click", () => startEdit(note));

  const head = el("div", { className: "note-head" }, el("strong", { textContent: note.name }));
  if (note.mood) head.append(el("span", { className: "tag", textContent: note.mood }));
  const card = el("article", { className: "card note" }, head);
  card.dataset.name = note.name;

  const text = noteText(note);
  if (text) card.append(el("p", { textContent: text }));
  note.audioIds.forEach((id) =>
    card.append(el("audio", { controls: true, preload: "none", src: `/api/audio/${id}` })));

  const time = new Date(note.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  card.append(el("div", { className: "note-head" },
    el("span", { className: "meta", textContent: `Added ${time}${note.updatedAt ? " · edited" : ""}` }),
    edit));
  return card;
}

function render() {
  const name = $("filterName").value;
  const date = $("filterDate").value;
  const shown = notes.filter((n) => (!name || n.name === name) && (!date || n.date === date));
  const list = $("list");
  list.replaceChildren();
  if (!shown.length) return list.append(el("p", { textContent: "No notes here yet. Write the first one!" }));

  let lastDate = "";
  for (const note of shown) {
    if (note.date !== lastDate) {
      lastDate = note.date;
      const label = new Date(`${note.date}T00:00`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      list.append(el("h3", { className: "day", textContent: label }));
    }
    list.append(noteCard(note));
  }
}

async function loadNotes() {
  try {
    notes = await api("/api/notes");
    render();
  } catch (err) {
    $("list").textContent = `Could not load notes: ${err.message}`;
  }
}

$("filterName").addEventListener("change", render);
$("filterDate").addEventListener("change", render);
$("clear").addEventListener("click", () => {
  $("filterName").value = $("filterDate").value = "";
  render();
});

$("date").value = today();
try {
  const saved = localStorage.getItem("author");
  if (saved) chooseAuthor(saved);
} catch {}
loadNotes();