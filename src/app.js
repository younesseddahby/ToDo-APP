// To Do — the page logic.
//
// The page talks to the Rust backend through Tauri commands
// (window.__TAURI__.core.invoke). When the page is opened in a plain
// browser instead — for a preview — there is no Tauri, so a small
// in-memory mock answers the same commands with sample tasks. The
// UI code below does not know which one it is talking to.

// If the page script itself fails while starting, every button would
// silently do nothing. Show the failure on the page instead, so it can
// be read without opening devtools.
window.addEventListener("error", (e) => {
  try {
    if (document.getElementById("todo-boot-error")) return;
    const bar = document.createElement("div");
    bar.id = "todo-boot-error";
    bar.textContent = "To Do could not start: " + (e.message || e.error || "unknown error");
    bar.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:9999;background:#b91c1c;color:#fff;font:13px/1.4 sans-serif;padding:10px 14px;";
    (document.body || document.documentElement).appendChild(bar);
  } catch (_) { /* nothing left to try */ }
});

const $ = (id) => document.getElementById(id);

// ---------- Backend: Tauri, or the mock in a plain browser ----------
const hasTauri =
  typeof window !== "undefined" &&
  window.__TAURI__ &&
  window.__TAURI__.core &&
  typeof window.__TAURI__.core.invoke === "function";

function invoke(cmd, args) {
  if (hasTauri) return window.__TAURI__.core.invoke(cmd, args || {});
  return mockInvoke(cmd, args || {});
}

// ---------- State ----------
let tasks = [];
let userName = ""; // system account name, filled at startup
let settings = {
  theme: "System",
  default_priority: "Medium",
  default_category: "Work",
  default_sort: "Priority",
  confirm_delete: true,
  focus_today_date: null,
  focus_today_count: 0,
  focus_today_minutes: 0,
  minimize_to_tray: true,
  notifications_enabled: true,
  quick_add_shortcut: "Ctrl+Shift+T",
  auto_check_updates: true,
  tracked_today_date: null,
  tracked_today_seconds: 0,
};
let savedViews = []; // saved filter views, loaded at startup
// Backup safety net: set from get_state at startup. loadError is
// the moved-aside corrupt file name; latestBackup the newest
// automatic backup ({ name, date, task_count }).
let loadError = null;
let latestBackup = null;
let backupBannerDismissed = false;
// Keyboard navigation: the highlighted task (index + its position
// in the shown list, so the highlight survives the task leaving
// the view, e.g. after completing it in Today).
let kbIndex = null;
let kbPos = 0;
// Undo / redo: one entry per action the user can take back.
// { kind: "delete"|"toggle"|"archive"|"restore", index, snapshot?, label }
let undoStack = [];
let redoStack = [];
let dataPaths = { tasks: null, settings: null, attachments: null };
let filter = "all"; // all | active | done (All view only)
let searchText = "";
let sortMode = "Priority"; // Priority | DueDate | Manual
let categoryFilter = "All";
let tagFilter = null; // tag name (without #) or null: show only tasks carrying it
let archiveSearchText = ""; // search text in the Archive view
let templates = []; // saved templates, loaded at startup
let pendingAttachments = []; // { path, name } picked for the new task
let editIndex = null; // index of the task open in the Edit dialog
let editAttachments = []; // working copy while editing
let editSubtasks = []; // working copy while editing
let expandedDesc = new Set(); // task indices showing the full description
let thumbnails = {}; // stored_name -> data URL (image attachments)
let view = "today"; // today | upcoming | overdue | all | completed | board | archive | calendar | settings
let focusIndex = null; // index of the task in focus, or null
let viewBeforeFocus = "today"; // view to return to when focus closes
// Calendar view state. The grid shows calYear/calMonth (0-based
// month); calSelected is the day whose tasks the panel below the
// grid shows. Defaults to the current month, today selected.
const _calNow = new Date();
let calYear = _calNow.getFullYear();
let calMonth = _calNow.getMonth();
let calSelected = todayStr();
// Pomodoro timer (Focus view). Timestamp-based: when running, endAt is
// the moment the current session ends and the remaining time is computed
// from Date.now() on every tick, so a throttled tab cannot drift it.
// lengthMs is the session's length when it started (the ring's full
// circle); remainingMs is the leftover while paused.
let POMO_WORK_MS = 25 * 60 * 1000;
let POMO_BREAK_MS = 5 * 60 * 1000;
const POMO_ADD_MS = 5 * 60 * 1000;
const POMO_ROUNDS = 4;
const POMO_RING_C = 703.7; // 2 * PI * 112, the timer ring's circumference
let pomo = null; // { phase, session, lengthMs, remainingMs, endAt, running, note, taskIndex } or null
let lastShown = []; // { task, index } currently on screen (for thumbnails)
let draggedCard = null; // card being dragged (for same-group drops)
let draggedGroup = null; // its group container
// Bulk selection: indices of the selected tasks, plus the anchor
// index a shift-click ranges from. Cleared whenever indices could
// shift under it (delete, clear, import, view change, bulk op).
let selected = new Set();
let selectAnchor = null;

// ---------- Small helpers ----------
function todayStr() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDay(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}
function fmtReminder(iso) {
  if (!iso) return "";
  const [date, time] = iso.split("T");
  return `${fmtDay(date)}, ${time.slice(0, 5)}`;
}
// A duration in minutes, as a human would say it: 45 → "45 min",
// 60 → "1h", 90 → "1h 30m", 120 → "2h".
function fmtMinutes(mins) {
  if (mins == null) return "";
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
// A duration in seconds, as a human would say it: 45 → "45s",
// 90 → "1m 30s", 3600 → "1h", 5400 → "1h 30m".
function fmtSeconds(secs) {
  secs = Math.max(0, Math.round(secs || 0));
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) {
    const m = Math.floor(secs / 60), s = secs % 60;
    return s === 0 ? `${m}m` : `${m}m ${s}s`;
  }
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
// Total tracked time on a task right now, in seconds — including the
// session running at the moment, counted from tracking_since.
function trackedTotalNow(task) {
  const base = task.tracked_seconds || 0;
  if (!task.tracking_since) return base;
  const since = new Date(task.tracking_since).getTime();
  if (Number.isNaN(since)) return base;
  return base + Math.max(0, Math.floor((Date.now() - since) / 1000));
}
// Seconds tracked today, across all tasks: the banked total for
// today (when it is today's) plus the part of any running timer
// that falls on today.
function trackedTodaySeconds() {
  let total = settings.tracked_today_date === todayStr()
    ? (settings.tracked_today_seconds || 0)
    : 0;
  for (const t of tasks) {
    if (!t.tracking_since) continue;
    const since = new Date(t.tracking_since);
    if (Number.isNaN(since.getTime())) continue;
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const from = Math.max(since.getTime(), dayStart.getTime());
    total += Math.max(0, Math.floor((Date.now() - from) / 1000));
  }
  return total;
}
// A short message at the bottom of the screen, e.g. after an undo.
// One toast at a time; a new one replaces the old.
let toastTimer = null;
function showToast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
}
// The same toast with an Undo button, shown after a delete or a
// complete: one click takes the action back (the same undo as
// Ctrl+Z, through the undo stack). It stays longer than a plain
// toast — long enough to notice and reach for. The message and the
// button are built as DOM nodes, never innerHTML, so a task title
// in the message cannot inject markup.
function showUndoToast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = "";
  const text = document.createElement("span");
  text.textContent = msg;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "toast-undo";
  btn.textContent = "Undo";
  btn.addEventListener("click", () => { el.hidden = true; undo(); });
  el.appendChild(text);
  el.appendChild(btn);
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 6000);
}
// One tag, cleaned up the same way the Rust backend does it: trim,
// lowercase, drop a leading '#', keep only letters, digits, '-' and
// '_', at most 30 characters. Returns "" for a tag with nothing left.
function normalizeTag(raw) {
  let tag = String(raw ?? "").trim().toLowerCase();
  if (tag.startsWith("#")) tag = tag.slice(1);
  tag = [...tag].filter((c) => /[\p{L}\p{N}_-]/u.test(c)).join("");
  return [...tag].slice(0, 30).join("");
}
// A list of raw tags, normalised: empties and duplicates dropped
// (first occurrence wins), at most 10.
function normalizeTags(list) {
  const out = [];
  for (const raw of list || []) {
    const tag = normalizeTag(raw);
    if (!tag || out.includes(tag)) continue;
    out.push(tag);
    if (out.length >= 10) break;
  }
  return out;
}
// Split a tags field ("groceries, urgent" or "#groceries #urgent")
// into normalised tags.
function parseTagsField(value) {
  return normalizeTags(String(value || "").split(/[,\s]+/));
}
function dueClass(due, done) {
  if (!due || done) return "";
  if (due < todayStr()) return "overdue";
  if (due === todayStr()) return "today";
  if (due === dateOffset(1)) return "soon";
  return "";
}
// A human due label: "Overdue · 1 Dec", "Due in 3h" (when a reminder
// is set for later today), "Due today", "Due tomorrow", "Due Fri"
// (this week), or "Due 5 Dec". The reminder time is what makes the
// "in Xh" countdown possible — a bare due date has no time of day.
function dueLabel(task) {
  const due = task.due, done = task.done;
  if (!due) return "";
  if (due === todayStr()) {
    if (!done && task.reminder) {
      const rem = task.reminder.replace(" ", "T");
      const dt = new Date(rem);
      if (!Number.isNaN(dt.getTime()) && dt > new Date()) {
        const hours = Math.round((dt - new Date()) / 3600000);
        if (hours >= 1) return `Due in ${hours}h`;
        const mins = Math.max(1, Math.round((dt - new Date()) / 60000));
        return `Due in ${mins}m`;
      }
    }
    return "Due today";
  }
  if (due < todayStr()) return `Overdue · ${fmtDay(due)}`;
  if (due === dateOffset(1)) return "Due tomorrow";
  const d = new Date(due + "T12:00:00");
  const days = Math.round((d - new Date(todayStr() + "T12:00:00")) / 86400000);
  if (days <= 7) return `Due ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]}`;
  return `Due ${fmtDay(due)}`;
}
function priorityRank(p) {
  return p === "High" ? 0 : p === "Medium" ? 1 : 2;
}
function priorityHex(p) {
  return p === "High" ? "#dc4646" : p === "Medium" ? "#e6a028" : "#46aa5a";
}
function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function showError(el, msg) {
  if (!msg) { el.hidden = true; el.textContent = ""; return; }
  el.hidden = false;
  el.textContent = msg;
}
function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 18) return "Good afternoon";
  if (h >= 18 && h < 23) return "Good evening";
  return "Good night";
}
// One stable colour per category, for the sidebar list dots.
const CAT_COLORS = ["#0f766e", "#d9930d", "#7c6bb3", "#2f9e57", "#3b82c4", "#c4537a"];
function catColor(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CAT_COLORS[h % CAT_COLORS.length];
}

// ---------- Task groups (smart views) ----------
// "Today" means: due today or overdue. Overdue is a subset of it.
function isOverdue(t) { return !t.done && !!t.due && t.due < todayStr(); }
function isDueToday(t) { return !!t.due && t.due === todayStr(); }
function isUpcoming(t) { return !t.done && !!t.due && t.due > todayStr(); }
function allIndexed() { return tasks.map((task, index) => ({ task, index })); }
// Archived tasks are hidden from every view except Archive — they
// are finished business, not part of the list. (The streaks and
// stats still count them: they are about what you finished on a
// day, not what's on your list.)
function activeIndexed() {
  return allIndexed().filter(({ task }) => !task.archived);
}
function todayScope() {
  return activeIndexed().filter(({ task }) => task.due && task.due <= todayStr());
}
// Today's estimated load, in minutes: the estimates of the not-done
// tasks due today or overdue. A task with no estimate contributes 0 —
// no time is invented for it.
function dayLoadMinutes() {
  const today = todayStr();
  let total = 0;
  for (const t of tasks) {
    if (!t.done && t.due && t.due <= today && t.estimate_minutes) {
      total += t.estimate_minutes;
    }
  }
  return total;
}
function sortedByPriorityThenDue(list) {
  return [...list].sort((a, b) => {
    const r = priorityRank(a.task.priority) - priorityRank(b.task.priority);
    if (r !== 0) return r;
    const da = a.task.due || "9999-99-99", db = b.task.due || "9999-99-99";
    return da < db ? -1 : da > db ? 1 : 0;
  });
}
// The single most important task right now: highest priority among the
// not-done tasks that are overdue or due today.
function bigOne() {
  const cands = activeIndexed().filter(({ task }) => !task.done && task.due && task.due <= todayStr());
  return sortedByPriorityThenDue(cands)[0] || null;
}
// The next task after the focused one, for the "Next up" line.
function nextUp(excludeIndex) {
  const cands = activeIndexed().filter(({ task, index }) =>
    !task.done && index !== excludeIndex && task.due && task.due <= todayStr());
  const sorted = sortedByPriorityThenDue(cands);
  if (sorted.length) return sorted[0];
  const any = activeIndexed().filter(({ task, index }) => !task.done && index !== excludeIndex);
  return sortedByPriorityThenDue(any)[0] || null;
}

// ---------- Task status (the board) ----------
// Which column of the board a task belongs to: "todo", "doing" or
// "done". Done wins over doing — a done task is never doing.
function taskStatus(t) {
  if (t.done) return "done";
  if (t.doing) return "doing";
  return "todo";
}

// Move a task to a status, through update_task: the backend (and the
// mock) enforces the rules — done is never doing, done keeps (or
// gains) its completion date, not done has none. The whole task goes
// back so nothing else about it is lost.
async function setTaskStatus(index, done, doing) {
  if (!tasks[index]) return;
  const wasDone = tasks[index].done;
  const title = tasks[index].title;
  // Completing (or uncompleting) from the board gets the same Undo
  // toast as ticking the checkbox. The whole list is snapshotted
  // (like a bulk action) because this path goes through update_task,
  // not toggle_task: undo must restore the exact previous state,
  // never re-toggle and risk touching a pending occurrence.
  const before = done !== wasDone ? JSON.parse(JSON.stringify(tasks)) : null;
  const task = { ...tasks[index], done, doing };
  try {
    tasks = await invoke("update_task", { index, task });
    if (before) {
      pushUndo({
        kind: "bulk",
        before,
        after: JSON.parse(JSON.stringify(tasks)),
        label: done ? `complete "${title}"` : `uncomplete "${title}"`,
      });
    }
    render();
    if (before) {
      showUndoToast(done ? `Completed: "${title}"` : `Marked not done: "${title}"`);
    }
  } catch (e) { alert(String(e)); }
}

// Archive a done task: it leaves every list and lives in the Archive
// view until it is restored (or deleted). No confirmation —
// archiving is reversible. Only a done task can be archived: the
// backend (and the mock) ignores the flag on a task that is not done.
async function archiveTask(index) {
  if (!tasks[index]) return;
  pushUndo({ kind: "archive", index, label: `archive "${tasks[index].title}"` });
  const task = { ...tasks[index], archived: true };
  try { tasks = await invoke("update_task", { index, task }); render(); }
  catch (e) { alert(String(e)); }
}

// Restore an archived task: it comes back to the Completed list,
// done, with the completion date it had.
async function restoreTask(index) {
  if (!tasks[index]) return;
  pushUndo({ kind: "restore", index, label: `restore "${tasks[index].title}"` });
  const task = { ...tasks[index], archived: false };
  try { tasks = await invoke("update_task", { index, task }); render(); }
  catch (e) { alert(String(e)); }
}

// ---------- Undo / redo (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y) ----------
// An undo entry remembers the action and, for a delete, the task
// itself (a copy — the list may change under it). Undo and redo
// apply through the same backend commands as the action did, so the
// Rust store stays the source of truth; the entries are applied
// last-in-first-out, so the indices stay valid.
function pushUndo(entry) {
  undoStack.push(entry);
  // A new action makes the redo history stale.
  redoStack = [];
  if (undoStack.length > 50) undoStack.shift();
}

// The inverse of an entry, applied through the backend. `redo` is
// true when re-applying the original action instead of taking it
// back.
async function applyUndoEntry(entry, redo) {
  // A bulk action is undone/redone by restoring the whole-list
  // snapshot taken around it.
  if (entry.kind === "bulk") {
    tasks = await invoke("replace_tasks", { tasks: redo ? entry.after : entry.before });
    clearSelection();
    return true;
  }
  const index = entry.index;
  if (!tasks[index] && entry.kind !== "delete") return false;
  if (entry.kind === "delete") {
    if (redo) {
      tasks = await invoke("delete_task", { index });
    } else {
      tasks = await invoke("insert_task", { index, task: entry.snapshot });
    }
    clearSelection();
  } else if (entry.kind === "toggle") {
    tasks = await invoke("toggle_task", { index });
  } else if (entry.kind === "archive") {
    const task = { ...tasks[index], archived: !redo };
    tasks = await invoke("update_task", { index, task });
  } else if (entry.kind === "restore") {
    const task = { ...tasks[index], archived: !!redo };
    tasks = await invoke("update_task", { index, task });
  }
  return true;
}

async function undo() {
  const entry = undoStack.pop();
  if (!entry) { showToast("Nothing to undo."); return; }
  try {
    if (await applyUndoEntry(entry, false)) {
      redoStack.push(entry);
      showToast(`Undid: ${entry.label}`);
      render();
    } else {
      showToast("Could not undo — that task is gone.");
    }
  } catch (e) { alert(String(e)); }
}

async function redo() {
  const entry = redoStack.pop();
  if (!entry) { showToast("Nothing to redo."); return; }
  try {
    if (await applyUndoEntry(entry, true)) {
      undoStack.push(entry);
      showToast(`Redid: ${entry.label}`);
      render();
    } else {
      showToast("Could not redo — that task is gone.");
    }
  } catch (e) { alert(String(e)); }
}

// Tick a task done (or back to not done) with an Undo toast. Every
// complete/uncomplete path goes through here — the card checkbox,
// keyboard, habit check-off, Focus — so none of them can forget the
// undo entry or the toast. Undoing a completion re-toggles through
// the backend, which also takes back the next occurrence a
// recurring task spawned, so the task is single again exactly as
// before. `renderAfter` is false only for Focus, which closes
// itself instead of re-rendering. Returns true on success.
async function toggleTask(index, renderAfter = true) {
  if (!tasks[index]) return false;
  const wasDone = tasks[index].done;
  const title = tasks[index].title;
  pushUndo({ kind: "toggle", index, label: wasDone ? `uncomplete "${title}"` : `complete "${title}"` });
  try {
    tasks = await invoke("toggle_task", { index });
    if (renderAfter) render();
    showUndoToast(wasDone ? `Marked not done: "${title}"` : `Completed: "${title}"`);
    return true;
  } catch (e) {
    // The toggle never happened: its undo entry must not stay.
    undoStack.pop();
    alert(String(e));
    return false;
  }
}

// Clear the completed list with an Undo toast. The whole list is
// snapshotted around it (like a bulk action), so undo puts every
// cleared task back in its exact place, subtasks and all.
async function clearCompleted() {
  const before = JSON.parse(JSON.stringify(tasks));
  const cleared = tasks.filter((t) => t.done && !t.archived).length;
  try {
    tasks = await invoke("clear_completed", {});
    if (cleared > 0) {
      pushUndo({
        kind: "bulk",
        before,
        after: JSON.parse(JSON.stringify(tasks)),
        label: `clear ${cleared} completed task${cleared === 1 ? "" : "s"}`,
      });
    }
    clearSelection();
    render();
    if (cleared > 0) {
      showUndoToast(`Cleared ${cleared} completed task${cleared === 1 ? "" : "s"}.`);
    }
  } catch (e) { alert(String(e)); }
}

// ---------- Print / export the current list ----------
// The tasks the current view is showing. List views track what
// they rendered (lastShown); other views export the open tasks.
// A multi-selection wins over both.
function currentList() {
  const title = ($("head-title").textContent || "Tasks").trim() || "Tasks";
  const listViews = ["today", "upcoming", "overdue", "all", "completed", "archive"];
  let indices;
  if (selected.size) {
    indices = [...selected].filter((i) => tasks[i]).sort((a, b) => a - b);
  } else if (listViews.includes(view) && lastShown.length) {
    indices = lastShown.map((x) => x.index).filter((i) => tasks[i]);
  } else {
    indices = tasks
      .map((t, i) => [t, i])
      .filter(([t]) => !t.done && !t.archived)
      .map(([, i]) => i);
  }
  return { title, indices };
}

function listMeta(task) {
  const bits = [];
  if (task.due) bits.push("due " + task.due);
  if (task.priority && task.priority !== "Medium") bits.push(task.priority);
  if (task.category) bits.push(task.category);
  for (const tag of task.tags || []) bits.push("#" + tag);
  if (task.estimate_minutes) bits.push("~" + fmtMinutes(task.estimate_minutes));
  return bits;
}

function buildListMarkdown(title, indices) {
  const lines = [`# ${title}`, "", `Exported ${todayStr()} · ${indices.length} task${indices.length === 1 ? "" : "s"}`, ""];
  for (const i of indices) {
    const task = tasks[i];
    if (!task) continue;
    const meta = listMeta(task);
    lines.push(`- [${task.done ? "x" : " "}] ${task.title}${meta.length ? ` (${meta.join(" · ")})` : ""}`);
    for (const sub of task.subtasks || []) {
      lines.push(`  - [${sub.done ? "x" : " "}] ${sub.title}`);
    }
    if (task.description) {
      for (const line of task.description.split("\n")) {
        lines.push(line ? `  ${line}` : "");
      }
    }
  }
  return lines.join("\n") + "\n";
}

function buildListText(title, indices) {
  const lines = [title, `Exported ${todayStr()} · ${indices.length} task${indices.length === 1 ? "" : "s"}`, ""];
  for (const i of indices) {
    const task = tasks[i];
    if (!task) continue;
    const meta = listMeta(task);
    lines.push(`${task.done ? "[x]" : "[ ]"} ${task.title}${meta.length ? ` (${meta.join(" · ")})` : ""}`);
    for (const sub of task.subtasks || []) {
      lines.push(`    ${sub.done ? "[x]" : "[ ]"} ${sub.title}`);
    }
    if (task.description) {
      for (const line of task.description.split("\n")) {
        lines.push(line ? `    ${line}` : "");
      }
    }
  }
  return lines.join("\n") + "\n";
}

async function exportCurrentList(format) {
  const { title, indices } = currentList();
  if (!indices.length) { showToast("Nothing to export in this view."); return; }
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "list";
  const name = `${slug}-${todayStr()}.${format}`;
  const content = format === "md"
    ? buildListMarkdown(title, indices)
    : buildListText(title, indices);
  try {
    const path = await invoke("export_list", { name, content });
    showToast("Exported to " + path);
  } catch (e) { alert(String(e)); }
}

// Fill the print-only area with a clean version of the list, then
// print. The print stylesheet hides the whole app and shows only
// this area, so the page comes out as a plain checklist.
function printCurrentList() {
  const { title, indices } = currentList();
  if (!indices.length) { showToast("Nothing to print in this view."); return; }
  const area = $("print-area");
  const rows = indices.map((i) => {
    const task = tasks[i];
    const meta = listMeta(task);
    const subs = (task.subtasks || []).map((sub) =>
      `<div class="print-sub">${sub.done ? "☑" : "☐"} ${esc(sub.title)}</div>`).join("");
    const note = task.description
      ? `<div class="print-note md">${renderMarkdown(task.description)}</div>` : "";
    return `<div class="print-task${task.done ? " done" : ""}">
      <div class="print-title">${task.done ? "☑" : "☐"} ${esc(task.title)}${meta.length ? ` <span class="print-meta">${esc(meta.join(" · "))}</span>` : ""}</div>
      ${subs}${note}
    </div>`;
  }).join("");
  area.innerHTML = `<h1>${esc(title)}</h1>
    <p class="print-date">${esc(fmtDay(todayStr()))} · ${indices.length} task${indices.length === 1 ? "" : "s"}</p>
    ${rows}`;
  window.print();
}

// ---------- Bulk actions (multi-select) ----------
// Tick the small box on a card (or Ctrl/Cmd+click it; Shift+click
// selects the range since the last tick). The bar at the bottom
// applies one action to every selected task through the backend's
// bulk_action command. Undo restores the snapshot taken before.
function clearSelection() {
  selected.clear();
  selectAnchor = null;
  document.body.classList.remove("selecting");
  renderBulkBar();
}

function toggleSelect(index, range) {
  if (range && selectAnchor !== null) {
    // Select every shown task between the anchor and this one.
    const order = lastShown.map((x) => x.index);
    const a = order.indexOf(selectAnchor);
    const b = order.indexOf(index);
    if (a !== -1 && b !== -1) {
      const [lo, hi] = a < b ? [a, b] : [b, a];
      for (let i = lo; i <= hi; i++) selected.add(order[i]);
    } else {
      selected.add(index);
    }
  } else if (selected.has(index)) {
    selected.delete(index);
  } else {
    selected.add(index);
  }
  selectAnchor = index;
  document.body.classList.toggle("selecting", selected.size > 0);
  // Update the cards in place — a full render would rebuild the
  // list under the user's cursor for a mere tick.
  document.querySelectorAll(".task-card").forEach((card) => {
    const i = Number(card.dataset.index);
    const on = selected.has(i);
    card.classList.toggle("selected", on);
    const box = card.querySelector(".select-box");
    if (box) box.checked = on;
  });
  renderBulkBar();
}

function renderBulkBar() {
  const bar = $("bulk-bar");
  if (!bar) return;
  const n = selected.size;
  bar.hidden = n === 0;
  if (!n) return;
  $("bulk-count").textContent = `${n} selected`;
  const list = $("bulk-cat-list");
  if (list) {
    list.innerHTML = knownCategories()
      .map((c) => `<option value="${esc(c)}"></option>`)
      .join("");
  }
}

async function bulkAction(action, value, label) {
  const indices = [...selected].sort((a, b) => a - b);
  if (!indices.length) return;
  if (action === "delete" && settings.confirm_delete
      && !window.confirm(`Delete ${indices.length} task${indices.length === 1 ? "" : "s"}?`)) {
    return;
  }
  const before = JSON.parse(JSON.stringify(tasks));
  try {
    tasks = await invoke("bulk_action", { indices, action, value: value || "" });
    pushUndo({
      kind: "bulk",
      before,
      after: JSON.parse(JSON.stringify(tasks)),
      label: `${label} ${indices.length} task${indices.length === 1 ? "" : "s"}`,
    });
    clearSelection();
    render();
    showUndoToast(`${label} ${indices.length} task${indices.length === 1 ? "" : "s"}.`);
  } catch (e) { alert(String(e)); }
}

// ---------- Time tracking (per task) ----------
// The button's label: while running it shows the live total, stopped
// it shows the banked total (or just "Timer" when nothing is tracked).
function timerLabel(task) {
  if (task.tracking_since) return "⏸ " + fmtSeconds(trackedTotalNow(task));
  const total = task.tracked_seconds || 0;
  return total > 0 ? "⏱ " + fmtSeconds(total) : "⏱ Timer";
}

// Start or stop the timer on a task. The backend banks the time and
// returns the fresh state (tasks + settings), so the "tracked today"
// total stays right.
async function toggleTimer(index) {
  if (!tasks[index]) return;
  try {
    const state = await invoke(tasks[index].tracking_since ? "stop_timer" : "start_timer", { index });
    tasks = state.tasks || tasks;
    settings = { ...settings, ...(state.settings || {}) };
    render();
  } catch (e) { alert(String(e)); }
}

// Running timer buttons tick every second without a full render, and
// the sidebar's "tracked today" line ticks with them.
// Debounce: run fn only after typing pauses, so search does not
// rebuild the whole page on every keystroke.
function debounce(fn, ms) {
  let t = null;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function updateLiveTimers() {
  document.querySelectorAll(".timer-btn[data-running='1']").forEach((btn) => {
    const task = tasks[Number(btn.dataset.timerIndex)];
    if (!task || !task.tracking_since) return;
    btn.textContent = timerLabel(task);
  });
  const line = $("tracked-today-line");
  if (line) {
    const text = "Tracked today: " + fmtSeconds(trackedTodaySeconds());
    if (line.textContent !== text) line.textContent = text;
  }
}

// ---------- Snooze ----------
// Push a task's due date to a date. Setting the due date clears the
// overdue state by itself (overdue is computed from the date).
async function snoozeTask(index, dateStr) {
  if (!tasks[index] || !dateStr) return;
  const task = { ...tasks[index], due: dateStr };
  try {
    tasks = await invoke("update_task", { index, task });
    showToast(`Snoozed to ${fmtDay(dateStr)}.`);
    render();
  } catch (e) { alert(String(e)); }
}

// ---------- Streaks & stats ----------
// A task counts toward a day only if its completed_at equals that
// day. Tasks done before this field existed have completed_at null
// and count toward no day — they are not silently counted as today.
function completionCounts() {
  const counts = {};
  for (const t of tasks) {
    if (t.done && t.completed_at) {
      counts[t.completed_at] = (counts[t.completed_at] || 0) + 1;
    }
  }
  return counts;
}
// The last 7 days, oldest first: { date, label, count }. Takes the
// counts map so it is computed once per render, not once per caller.
function weekCounts(counts) {
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const ds = dateOffset(-i);
    // Noon avoids DST edges when finding the weekday.
    const weekday = new Date(ds + "T12:00:00").getDay();
    out.push({ date: ds, label: "SMTWTFS"[weekday], count: counts[ds] || 0 });
  }
  return out;
}
// Consecutive days with at least one completion, ending today — or
// yesterday, if nothing is done yet today (the streak is still alive).
// Takes the counts map so it is computed once per render.
function computeStreak(counts) {
  let cursor = counts[todayStr()] ? 0 : (counts[dateOffset(-1)] ? -1 : null);
  if (cursor === null) return 0;
  let streak = 0;
  while (counts[dateOffset(cursor)]) { streak++; cursor--; }
  return streak;
}
function renderStats() {
  const counts = completionCounts();
  let doneWeek = 0;
  for (let i = 0; i < 7; i++) doneWeek += counts[dateOffset(-i)] || 0;
  const streak = computeStreak(counts);

  const line = $("streak-line");
  line.innerHTML = "";
  if (streak > 0) {
    line.appendChild(document.createTextNode("🔥 "));
    const b = document.createElement("b");
    b.textContent = `${streak}-day streak`;
    line.appendChild(b);
    line.appendChild(document.createTextNode(" — keep it going."));
  } else {
    line.textContent = "No streak yet — finish one task today.";
  }

  const week = weekCounts(counts);
  const max = Math.max(1, ...week.map((w) => w.count));
  const chart = $("week-chart");
  chart.innerHTML = "";
  week.forEach((w, i) => {
    const col = document.createElement("div");
    col.className = "week-col";
    const bar = document.createElement("div");
    bar.className = "week-bar" + (i === week.length - 1 ? " today" : "");
    // A 0 day is a flat baseline, not a missing bar.
    bar.style.height = Math.max(3, Math.round((w.count / max) * 26)) + "px";
    bar.title = `${w.count} done · ${fmtDay(w.date)}`;
    col.appendChild(bar);
    const lab = document.createElement("div");
    lab.className = "week-lbl";
    lab.textContent = w.label;
    col.appendChild(lab);
    chart.appendChild(col);
  });
  $("week-cap").textContent = `Done this week: ${doneWeek}`;
  renderFocusCap();
}

// Focus sessions finished today (a Pomodoro work session that ran to
// the end). The count lives in settings so it survives a restart;
// when the stored date is not today it reads as 0.
function focusTodayCount() {
  return settings.focus_today_date === todayStr() ? (settings.focus_today_count || 0) : 0;
}
function focusTodayMinutes() {
  return settings.focus_today_date === todayStr() ? (settings.focus_today_minutes || 0) : 0;
}
function renderFocusCap() {
  const n = focusTodayCount();
  const mins = focusTodayMinutes();
  $("focus-cap").textContent = `Focus today: ${n} session${n === 1 ? "" : "s"}`
    + (mins ? ` · ${fmtMinutes(mins)}` : "");
}
// A work session ran to the end. Its minutes log into the focused
// task's tracked time (via the backend, which also keeps today's
// focus totals); without a task, only the daily totals move.
async function recordFocusSession(minutes) {
  const mins = Math.max(1, Math.round(minutes || 25));
  const index = pomo && pomo.taskIndex !== null && tasks[pomo.taskIndex]
    ? pomo.taskIndex : null;
  try {
    if (index !== null) {
      const state = await invoke("log_focus", { index, minutes: mins });
      tasks = state.tasks || tasks;
      settings = { ...settings, ...(state.settings || {}) };
      render();
    } else {
      const today = todayStr();
      if (settings.focus_today_date === today) {
        settings.focus_today_count = (settings.focus_today_count || 0) + 1;
        settings.focus_today_minutes = (settings.focus_today_minutes || 0) + mins;
      } else {
        settings.focus_today_date = today;
        settings.focus_today_count = 1;
        settings.focus_today_minutes = mins;
      }
      await invoke("save_settings", { settings });
    }
  } catch (_) { /* stats only — never block the timer */ }
  renderFocusCap();
}

// ---------- Statistics view ----------
// Calendar-day arithmetic on "YYYY-MM-DD" strings. UTC keeps DST out
// of it: these are days on a calendar, not instants.
function dayNumber(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}
// The longest run of consecutive days with at least one completion,
// anywhere in the history the app still has. Archived tasks count;
// a deleted task takes its day with it. Takes the counts map so it
// is computed once per render, not once per caller.
function computeBestStreak(counts) {
  const days = Object.keys(counts).filter((ds) => counts[ds] > 0).sort();
  let best = 0, run = 0, previous = null;
  for (const ds of days) {
    run = previous !== null && dayNumber(ds) - dayNumber(previous) === 1 ? run + 1 : 1;
    if (run > best) best = run;
    previous = ds;
  }
  return best;
}
// The last `n` days, oldest first: { date, count }.
function statsDays(n, counts) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = dateOffset(-i);
    out.push({ date, count: counts[date] || 0 });
  }
  return out;
}
// The weekday with the highest average completions over the given
// days (oldest first, { date, count }). Null when nothing was
// finished at all. There is no "best hour": completions store
// the day only, never the time.
function bestWeekday(days) {
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const totals = new Array(7).fill(0);
  const seen = new Array(7).fill(0);
  for (const d of days) {
    const wd = new Date(d.date + "T12:00:00").getDay();
    totals[wd] += d.count;
    seen[wd]++;
  }
  let best = null;
  for (let wd = 0; wd < 7; wd++) {
    if (!seen[wd] || totals[wd] === 0) continue;
    const avg = totals[wd] / seen[wd];
    if (!best || avg > best.avg) best = { name: names[wd], avg, total: totals[wd] };
  }
  return best;
}

function statKpi(label, value, note) {
  return `<div class="stat-kpi">
    <div class="stat-label">${esc(label)}</div>
    <div class="stat-value">${esc(String(value))}</div>
    <div class="stat-note">${esc(note)}</div>
  </div>`;
}
function renderStatsView() {
  const box = $("view-stats");
  const counts = completionCounts();
  const today = todayStr();
  const days30 = statsDays(30, counts);
  const sum = (list) => list.reduce((n, d) => n + d.count, 0);
  // days30 is oldest first, so the last 7 entries are this week and
  // the 7 before them are the previous week.
  const doneWeek = sum(days30.slice(23));
  const donePrev = sum(days30.slice(16, 23));
  const doneToday = counts[today] || 0;
  const streak = computeStreak(counts);
  const best = computeBestStreak(counts);
  const totalDone = tasks.filter((t) => t.done).length;
  const total = tasks.length;
  const open = tasks.filter((t) => !t.done).length;
  const archived = tasks.filter((t) => t.archived).length;
  const rate = total ? Math.round((totalDone / total) * 100) : 0;
  const dueToday = todayScope();
  const dueDone = dueToday.filter(({ task }) => task.done).length;

  const delta = doneWeek - donePrev;
  const deltaNote = delta === 0
    ? "Same as the previous 7 days"
    : `${delta > 0 ? "+" : ""}${delta} vs the previous 7 days`;

  // Heatmap: the last 26 weeks (182 days), Monday-first, one
  // column per week, GitHub-style.
  const heatDays = statsDays(182, counts);
  const done182 = sum(heatDays);
  const active182 = heatDays.filter((d) => d.count > 0).length;
  const bestDay = bestWeekday(heatDays);
  const start = heatDays[0].date;
  const startWeekday = new Date(start + "T12:00:00").getDay(); // 0 = Sunday
  const lead = (startWeekday + 6) % 7; // empty cells before the first day
  let heatCells = "";
  for (let i = 0; i < lead; i++) {
    heatCells += '<div class="heat-cell heat-empty" aria-hidden="true"></div>';
  }
  for (const d of heatDays) {
    const level = d.count === 0 ? 0 : d.count === 1 ? 1 : d.count <= 3 ? 2 : d.count <= 5 ? 3 : 4;
    const label = d.count === 0
      ? `Nothing done on ${fmtDay(d.date)}`
      : `${d.count} task${d.count === 1 ? "" : "s"} done on ${fmtDay(d.date)}`;
    heatCells += `<div class="heat-cell l${level}${d.date === today ? " today" : ""}" title="${esc(label)}" aria-label="${esc(label)}"></div>`;
  }
  const heatLabel = `${done182} tasks finished on ${active182} active days in the last 26 weeks`;

  // One row per list: how much of it is done.
  const byList = {};
  for (const t of tasks) {
    const name = (t.category || "Other").trim() || "Other";
    if (!byList[name]) byList[name] = { total: 0, done: 0 };
    byList[name].total++;
    if (t.done) byList[name].done++;
  }
  const lists = Object.entries(byList)
    .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]));
  const listRows = lists.slice(0, 5).map(([name, st]) => {
    const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
    return `<div class="stats-list-row">
      <span class="name"><i class="dot" style="background:${catColor(name)}"></i>${esc(name)}</span>
      <span class="num">${st.done}/${st.total}</span>
      <div class="bar"><i style="width:${pct}%"></i></div>
    </div>`;
  }).join("");
  const moreLists = lists.length > 5 ? `<p class="stats-sub">+${lists.length - 5} more list${lists.length - 5 === 1 ? "" : "s"}</p>` : "";

  const topPace = Math.max(1, doneWeek, donePrev);
  const weekBar = (label, value, cls) => `<div class="stats-bar-row${cls ? " " + cls : ""}">
    <span>${esc(label)}</span>
    <div class="bar"><i style="width:${Math.round((value / topPace) * 100)}%"></i></div>
    <b>${value}</b>
  </div>`;

  box.innerHTML = `
    <div class="stats-kpis">
      ${statKpi("Done today", doneToday, dueToday.length ? `${dueDone} of ${dueToday.length} due today done` : "Nothing due today")}
      ${statKpi("Last 7 days", doneWeek, deltaNote)}
      ${statKpi("Current streak", streak, streak ? "day" + (streak === 1 ? "" : "s") + " in a row" : "finish one task to start")}
      ${statKpi("Best streak", best, best ? "personal best" : "no history yet")}
      ${statKpi("Focus today", fmtMinutes(focusTodayMinutes()), focusTodayCount() ? `${focusTodayCount()} session${focusTodayCount() === 1 ? "" : "s"} finished` : "no session finished yet")}
    </div>

    <div class="stats-panels">
      <section class="settings-card stats-activity">
        <div class="stats-card-head">
          <h2>Activity</h2>
          <span class="stats-range">${esc(fmtDay(start))} – ${esc(fmtDay(today))}</span>
        </div>
        <p class="stats-sub">${done182 === 0
          ? "No completions in the last 26 weeks yet."
          : `${done182} task${done182 === 1 ? "" : "s"} finished on ${active182} active day${active182 === 1 ? "" : "s"} in the last 26 weeks.`}</p>
        <div class="heatmap-wrap">
          <div class="heatmap-days" aria-hidden="true">
            <span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span><span></span>
          </div>
          <div class="heatmap heatmap-long" role="img" aria-label="${esc(heatLabel)}">${heatCells}</div>
        </div>
        ${bestDay ? `<p class="stats-sub">Best day: <b>${esc(bestDay.name)}</b> · avg ${bestDay.avg.toFixed(1)} done. Completion times aren't stored, so there's no best hour.</p>` : ""}
        <div class="heatmap-legend" aria-hidden="true">
          <span>Less</span>
          <span class="heat-cell l0"></span><span class="heat-cell l1"></span><span class="heat-cell l2"></span><span class="heat-cell l3"></span><span class="heat-cell l4"></span>
          <span>More</span>
        </div>
      </section>

      <section class="settings-card stats-completion">
        <h2>Completion</h2>
        <div class="completion-ring" style="--pct:${rate}" role="img" aria-label="${rate}% of tasks done">
          <div class="completion-hole"><b>${rate}%</b><span>done</span></div>
        </div>
        <p class="stats-sub">${totalDone} of ${total} task${total === 1 ? "" : "s"} done</p>
        <p class="stats-sub">${open} open · ${archived} archived</p>
      </section>
    </div>

    <div class="stats-bottom">
      <section class="settings-card">
        <h2>Momentum</h2>
        <div class="stats-bars">
          ${weekBar("Last 7 days", doneWeek)}
          ${weekBar("Previous 7", donePrev, "prev")}
        </div>
        <p class="stats-sub">${deltaNote}.</p>
      </section>

      <section class="settings-card">
        <h2>By list</h2>
        ${listRows ? `<div class="stats-list">${listRows}</div>${moreLists}` : '<p class="stats-sub">No lists yet.</p>'}
      </section>
    </div>

    <p class="stats-foot">Counts include archived tasks. Deleting a task also removes its history.</p>
  `;
}

// ---------- Weekly review ----------
// A calendar week, Monday to Sunday. dayNumber() counts days since
// the epoch in UTC, so the Monday math stays free of DST edges.
function weekMondayNum(dayNum) {
  const wd = new Date(dayNum * 86400000).getUTCDay(); // 0 = Sunday
  return dayNum - ((wd + 6) % 7);
}
function dayStrFromNum(dayNum) {
  return new Date(dayNum * 86400000).toISOString().slice(0, 10);
}
const WD_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function weekdayShort(dateStr) {
  return WD_SHORT[new Date(dateStr + "T12:00:00").getDay()];
}
// Which week the review shows: 0 is the current week, -1 last week,
// and so on. Future weeks are never offered.
let reviewWeekOffset = 0;
// The 7 dates (Monday to Sunday) of the week `offset` weeks from now.
function reviewWeekDates(offset) {
  const monday = weekMondayNum(dayNumber(todayStr())) + offset * 7;
  const days = [];
  for (let i = 0; i < 7; i++) days.push(dayStrFromNum(monday + i));
  return days;
}
function renderReviewView() {
  const box = $("view-review");
  const counts = completionCounts();
  const week = reviewWeekDates(reviewWeekOffset);
  const prevWeek = reviewWeekDates(reviewWeekOffset - 1);
  const inWeek = (ds) => week.includes(ds);
  const doneIn = (days) => days.reduce((n, ds) => n + (counts[ds] || 0), 0);
  const doneWeek = doneIn(week);
  const donePrev = doneIn(prevWeek);
  const streak = computeStreak(counts);
  const best = computeBestStreak(counts);
  // Finished tasks this week: the category rows and the tracked time.
  const finished = tasks.filter((t) => t.done && t.completed_at && inWeek(t.completed_at));
  const trackedSecs = finished.reduce((n, t) => n + (t.tracked_seconds || 0), 0);
  // Completions per category this week, most first.
  const byCat = {};
  for (const t of finished) {
    const name = (t.category || "Other").trim() || "Other";
    byCat[name] = (byCat[name] || 0) + 1;
  }
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  // Carried over: still open, due on or before the end of this week.
  const endOfWeek = week[6];
  const carried = tasks
    .filter((t) => !t.done && !t.archived && t.due && t.due <= endOfWeek)
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  // Due next week: open tasks due in the 7 days after this week.
  const nextWeek = reviewWeekDates(reviewWeekOffset + 1);
  const dueNext = tasks
    .filter((t) => !t.done && !t.archived && t.due && nextWeek.includes(t.due))
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));

  const delta = doneWeek - donePrev;
  const deltaNote = delta === 0
    ? "Same as last week"
    : `${delta > 0 ? "+" : ""}${delta} vs last week`;
  const range = `${weekdayShort(week[0])} ${fmtDay(week[0])} – ${weekdayShort(week[6])} ${fmtDay(week[6])}`;
  const today = todayStr();

  // One bar row per day, Monday first; today gets a "· today" tag.
  const topPace = Math.max(1, ...week.map((ds) => counts[ds] || 0));
  const dayRows = week.map((ds) => {
    const value = counts[ds] || 0;
    const label = weekdayShort(ds) + (ds === today ? " · today" : "");
    return `<div class="stats-bar-row">
      <span>${esc(label)}</span>
      <div class="bar"><i style="width:${Math.round((value / topPace) * 100)}%"></i></div>
      <b>${value}</b>
    </div>`;
  }).join("");

  const catRows = cats.slice(0, 5).map(([name, n]) => `<div class="stats-list-row">
      <span class="name"><i class="dot" style="background:${catColor(name)}"></i>${esc(name)}</span>
      <span class="num">${n} done</span>
    </div>`).join("");
  const moreCats = cats.length > 5 ? `<p class="stats-sub">+${cats.length - 5} more list${cats.length - 5 === 1 ? "" : "s"}</p>` : "";

  const taskRows = (list) => list.slice(0, 5).map((t) => `<div class="stats-list-row">
      <span class="name">${esc(t.title)}</span>
      <span class="num">${t.due ? esc(fmtDay(t.due)) : ""}</span>
    </div>`).join("");
  const moreRows = (list) => list.length > 5 ? `<p class="stats-sub">+${list.length - 5} more</p>` : "";

  // Stale: open more than two weeks. Quick actions right here —
  // reschedule (which restarts the stale clock) or delete.
  const stale = tasks
    .map((t, index) => ({ task: t, index, days: staleDays(t) }))
    .filter((x) => x.days)
    .sort((a, b) => b.days - a.days);
  const staleRows = stale.slice(0, 8).map(({ task, index, days }) => `
    <div class="stats-list-row stale-row">
      <span class="name">${esc(task.title)}</span>
      <span class="num">sitting ${days}d</span>
      <span class="stale-actions">
        <button class="btn btn-ghost btn-small" type="button" data-stale-tomorrow="${index}">Tomorrow</button>
        <button class="btn btn-ghost btn-small" type="button" data-stale-week="${index}">Next week</button>
        <button class="btn btn-ghost btn-small" type="button" data-stale-delete="${index}">Delete</button>
      </span>
    </div>`).join("");

  box.innerHTML = `
    <div class="review-nav">
      <button class="cal-nav-btn" id="review-prev" type="button">‹ Previous week</button>
      ${reviewWeekOffset < 0 ? `<button class="cal-nav-btn" id="review-this" type="button">This week</button>` : ""}
      <span class="stats-range">${esc(range)}</span>
    </div>

    <div class="stats-kpis">
      ${statKpi("Done this week", doneWeek, deltaNote)}
      ${statKpi("Current streak", streak, best ? `best is ${best} day${best === 1 ? "" : "s"}` : "no history yet")}
      ${statKpi("Time tracked", fmtSeconds(trackedSecs), "on this week's finished tasks")}
      ${statKpi("Still open", carried.length, carried.length ? "due this week or overdue" : "nothing carried over")}
    </div>

    <div class="stats-panels">
      <section class="settings-card stats-activity">
        <div class="stats-card-head">
          <h2>This week</h2>
          <span class="stats-range">${esc(range)}</span>
        </div>
        <p class="stats-sub">${doneWeek === 0
          ? "Nothing finished this week yet."
          : `${doneWeek} task${doneWeek === 1 ? "" : "s"} finished this week.`}</p>
        <div class="stats-bars">${dayRows}</div>
      </section>

      <section class="settings-card">
        <h2>By list</h2>
        ${catRows ? `<div class="stats-list">${catRows}</div>${moreCats}` : '<p class="stats-sub">No completions this week yet.</p>'}
      </section>
    </div>

    <div class="stats-bottom">
      <section class="settings-card">
        <h2>Carried over</h2>
        ${carried.length ? `<div class="stats-list">${taskRows(carried)}</div>${moreRows(carried)}` : '<p class="stats-sub">Nothing carried over — everything due is done.</p>'}
      </section>

      <section class="settings-card">
        <h2>Due next week</h2>
        ${dueNext.length ? `<div class="stats-list">${taskRows(dueNext)}</div>${moreRows(dueNext)}` : '<p class="stats-sub">Nothing due next week yet.</p>'}
      </section>
    </div>

    ${stale.length ? `
    <section class="settings-card stale-card">
      <h2>Sitting a while</h2>
      <p class="stats-sub">Open for more than two weeks. Reschedule one to give it a fresh start, or delete it if it no longer matters.</p>
      <div class="stats-list">${staleRows}</div>
      ${stale.length > 8 ? `<p class="stats-sub">+${stale.length - 8} more</p>` : ""}
    </section>` : ""}

    <p class="stats-foot">Counts include archived tasks. Deleting a task also removes its history.</p>
  `;
  // The buttons re-render the whole page (not just this view) so the
  // header line stays in sync with the week being shown.
  $("review-prev").addEventListener("click", () => { reviewWeekOffset--; render(); });
  const thisBtn = $("review-this");
  if (thisBtn) thisBtn.addEventListener("click", () => { reviewWeekOffset = 0; render(); });
  // Stale quick actions. Rescheduling restarts the stale clock:
  // the task was just deliberately re-planned, so it is not
  // "sitting" any more.
  const rescheduleStale = async (index, days) => {
    const task = tasks[index];
    if (!task) return;
    const updated = { ...task, due: dateOffset(days), created_at: todayStr() };
    try { tasks = await invoke("update_task", { index, task: updated }); render(); }
    catch (e) { alert(String(e)); }
  };
  box.querySelectorAll("[data-stale-tomorrow]").forEach((btn) =>
    btn.addEventListener("click", () => rescheduleStale(Number(btn.dataset.staleTomorrow), 1)));
  box.querySelectorAll("[data-stale-week]").forEach((btn) =>
    btn.addEventListener("click", () => rescheduleStale(Number(btn.dataset.staleWeek), 7)));
  box.querySelectorAll("[data-stale-delete]").forEach((btn) =>
    btn.addEventListener("click", () => doDelete(Number(btn.dataset.staleDelete))));
}

// ---------- Habits ----------
// A habit is a task that repeats Daily. The habit is the title: the
// completed copies carry the history (their completed_at dates), so
// no new storage is needed — the streaks reuse the stats helpers
// (computeStreak / computeBestStreak) on the title's own counts.
function habitTitles() {
  const titles = new Set();
  for (const t of tasks) {
    if (t.recurrence === "Daily" && !t.archived && t.title.trim()) {
      titles.add(t.title);
    }
  }
  return [...titles].sort((a, b) => a.localeCompare(b));
}

function habitCounts(title) {
  const counts = {};
  for (const t of tasks) {
    if (t.title === title && t.done && t.completed_at) {
      counts[t.completed_at] = (counts[t.completed_at] || 0) + 1;
    }
  }
  return counts;
}

// The weekly goal ("3 times a week") lives on the habit's tasks:
// read it from the open occurrence first, then any occurrence, so
// it survives ticking the habit off. Null = no weekly goal.
function habitTarget(title) {
  // The open occurrence is the source of truth when one exists —
  // including "no goal", so clearing the goal sticks instead of
  // resurrecting an old done copy's value.
  const open = tasks.find((t) =>
    t.title === title && !t.done && !t.archived && t.recurrence === "Daily");
  if (open) return open.habit_weekly_target || null;
  const any = tasks.find((t) => t.title === title && t.habit_weekly_target);
  return any ? any.habit_weekly_target : null;
}

// Distinct days done in the Monday-first week starting at mondayNum.
function habitWeekDays(counts, mondayNum) {
  let days = 0;
  for (let i = 0; i < 7; i++) {
    if ((counts[dayStrFromNum(mondayNum + i)] || 0) > 0) days++;
  }
  return days;
}

// Consecutive weeks meeting the target. The current week counts
// once it is met; while it is still short it does not break the
// streak — the streak then ends at last week.
function habitWeeklyStreak(counts, target) {
  if (!target) return 0;
  const thisMonday = weekMondayNum(dayNumber(todayStr()));
  let streak = 0;
  let monday = thisMonday;
  if (habitWeekDays(counts, monday) >= target) {
    streak++;
  }
  monday -= 7;
  while (habitWeekDays(counts, monday) >= target) {
    streak++;
    monday -= 7;
    if (streak > 520) break; // ten years of weeks is plenty
  }
  return streak;
}

async function setHabitTarget(title, target) {
  // Write the goal onto the open occurrence (the one that will
  // spawn the next), or the most recent occurrence if none is open.
  let index = tasks.findIndex((t) =>
    t.title === title && !t.done && !t.archived && t.recurrence === "Daily");
  if (index === -1) {
    index = tasks.map((t, i) => [t, i])
      .filter(([t]) => t.title === title)
      .map(([, i]) => i)
      .pop() ?? -1;
  }
  if (index === -1) return;
  const task = { ...tasks[index], habit_weekly_target: target };
  try { tasks = await invoke("update_task", { index, task }); render(); }
  catch (e) { alert(String(e)); }
}

function renderHabitsView() {
  const box = $("habit-list");
  box.innerHTML = "";
  const today = todayStr();
  const titles = habitTitles();
  if (!titles.length) {
    box.appendChild(emptyNote("No daily habits yet — add one above, or make any task repeat Daily and it will show up here."));
    return;
  }
  for (const title of titles) {
    const counts = habitCounts(title);
    const streak = computeStreak(counts);
    const best = computeBestStreak(counts);
    const doneToday = (counts[today] || 0) > 0;
    // Today's occurrence: open, due today or earlier (or with no due
    // date — it is actionable today). A future-due occurrence is not
    // today's habit yet.
    const open = tasks.findIndex((t) =>
      t.title === title && !t.done && !t.archived
      && t.recurrence === "Daily" && (!t.due || t.due <= today));
    const next = tasks
      .filter((t) => t.title === title && !t.done && !t.archived && t.recurrence === "Daily" && t.due && t.due > today)
      .sort((a, b) => (a.due < b.due ? -1 : 1))[0];

    const card = document.createElement("section");
    card.className = "settings-card habit-card";
    const head = document.createElement("div");
    head.className = "habit-head";
    const name = document.createElement("span");
    name.className = "habit-title";
    name.textContent = title;
    head.appendChild(name);
    const streakEl = document.createElement("span");
    streakEl.className = "habit-streak";
    streakEl.textContent = streak > 0
      ? `${streak}-day streak${best > streak ? ` · best ${best}` : ""}`
      : (best > 0 ? `Best ${best} day${best === 1 ? "" : "s"}` : "No streak yet");
    head.appendChild(streakEl);
    card.appendChild(head);

    // The last 14 days, today on the right; a filled cell is a day
    // the habit was done. Today gets the outline, like the heatmap.
    const grid = document.createElement("div");
    grid.className = "habit-grid";
    for (let i = 13; i >= 0; i--) {
      const ds = dateOffset(-i);
      const cell = document.createElement("div");
      cell.className = "heat-cell" + ((counts[ds] || 0) > 0 ? " l4" : "") + (ds === today ? " today" : "");
      cell.title = (counts[ds] || 0) > 0
        ? `Done on ${fmtDay(ds)}`
        : `Not done on ${fmtDay(ds)}`;
      cell.setAttribute("aria-label", cell.title);
      grid.appendChild(cell);
    }
    card.appendChild(grid);

    // Weekly goal: "3 times a week" instead of every day, with
    // this week's progress and the weekly streak.
    const target = habitTarget(title);
    const goalRow = document.createElement("div");
    goalRow.className = "habit-goal";
    const goalLabel = document.createElement("label");
    goalLabel.textContent = "Weekly goal ";
    const goalSelect = document.createElement("select");
    goalSelect.className = "field-input habit-goal-select";
    goalSelect.setAttribute("aria-label", `Weekly goal for ${title}`);
    const goalOptions = [["", "Every day (daily streak)"]];
    for (let n = 1; n <= 7; n++) goalOptions.push([String(n), `${n}× per week`]);
    for (const [value, label] of goalOptions) {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = label;
      goalSelect.appendChild(opt);
    }
    goalSelect.value = target ? String(target) : "";
    goalSelect.addEventListener("change", () => {
      setHabitTarget(title, goalSelect.value === "" ? null : Number(goalSelect.value));
    });
    goalLabel.appendChild(goalSelect);
    goalRow.appendChild(goalLabel);
    if (target) {
      const monday = weekMondayNum(dayNumber(today));
      const doneDays = habitWeekDays(counts, monday);
      const weekly = habitWeeklyStreak(counts, target);
      const prog = document.createElement("span");
      prog.className = "habit-goal-progress";
      prog.textContent = `${Math.min(doneDays, target)}/${target} this week`
        + (doneDays >= target ? " ✓" : "")
        + (weekly > 0 ? ` · ${weekly}-week streak` : "");
      goalRow.appendChild(prog);
    }
    card.appendChild(goalRow);

    const foot = document.createElement("div");
    foot.className = "habit-foot";
    if (doneToday) {
      foot.textContent = "Done today — nice, the streak lives on.";
    } else if (open !== -1) {
      const btn = document.createElement("button");
      btn.className = "btn";
      btn.type = "button";
      btn.textContent = "Check off today";
      btn.addEventListener("click", () => toggleTask(open));
      foot.appendChild(btn);
    } else if (next) {
      foot.textContent = `Starts ${fmtDay(next.due)} — nothing to check off yet.`;
    } else {
      foot.textContent = "No open occurrence — add the habit again to restart it.";
    }
    card.appendChild(foot);
    box.appendChild(card);
  }
}

// ---------- Day planner ----------
// A timeline for today, 06:00–22:00. Click a task in the
// unplanned list, then click a time slot to place it (snapped to
// half hours). A block's length is the task's estimate, or 30
// minutes when it has none. Click a placed block to move it, ×
// to unplan it.
const PLANNER_START = 6 * 60;
const PLANNER_END = 22 * 60;
const PLANNER_HOUR_PX = 48;
let plannerPick = null; // task index waiting to be placed

function plannerDuration(task) {
  return task.estimate_minutes || 30;
}
function fmtClock(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

async function setPlanned(index, minutes) {
  const task = tasks[index];
  if (!task) return;
  const updated = minutes === null
    ? { ...task, planned_date: null, planned_minutes: null }
    : { ...task, planned_date: todayStr(), planned_minutes: minutes };
  plannerPick = null;
  try { tasks = await invoke("update_task", { index, task: updated }); render(); }
  catch (e) { alert(String(e)); }
}

function renderPlannerView() {
  const box = $("view-planner");
  box.innerHTML = "";
  const today = todayStr();
  const planned = tasks
    .map((task, index) => ({ task, index }))
    .filter(({ task }) => !task.done && !task.archived
      && task.planned_date === today && task.planned_minutes !== null
      && task.planned_minutes !== undefined)
    .sort((a, b) => a.task.planned_minutes - b.task.planned_minutes);
  const plannedIdx = new Set(planned.map((p) => p.index));
  const unplanned = tasks
    .map((task, index) => ({ task, index }))
    .filter(({ task, index }) => !task.done && !task.archived && !plannedIdx.has(index)
      && (!task.due || task.due <= today));

  const totalPlanned = planned.reduce((n, { task }) => n + plannerDuration(task), 0);
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const leftToday = Math.max(0, PLANNER_END - Math.max(nowMinutes, PLANNER_START));
  const summary = document.createElement("p");
  summary.className = "planner-summary";
  summary.textContent = planned.length
    ? `Planned ${fmtMinutes(totalPlanned)} of ${fmtMinutes(PLANNER_END - PLANNER_START)} (06:00–22:00) · ${fmtMinutes(leftToday)} left today.`
    : "Nothing planned yet — pick a task on the right, then click a time slot.";
  box.appendChild(summary);

  const layout = document.createElement("div");
  layout.className = "planner-layout";

  // Timeline with hour rows and absolutely placed blocks.
  const timeline = document.createElement("div");
  timeline.className = "planner-timeline";
  timeline.style.height = ((PLANNER_END - PLANNER_START) / 60) * PLANNER_HOUR_PX + "px";
  for (let h = PLANNER_START / 60; h < PLANNER_END / 60; h++) {
    const row = document.createElement("div");
    row.className = "planner-hour";
    row.style.top = (h * 60 - PLANNER_START) / 60 * PLANNER_HOUR_PX + "px";
    row.innerHTML = `<span class="planner-hour-label">${fmtClock(h * 60)}</span>`;
    timeline.appendChild(row);
  }
  // "Now" line.
  if (nowMinutes >= PLANNER_START && nowMinutes <= PLANNER_END) {
    const line = document.createElement("div");
    line.className = "planner-now";
    line.style.top = (nowMinutes - PLANNER_START) / 60 * PLANNER_HOUR_PX + "px";
    timeline.appendChild(line);
  }
  // Greedy columns so overlapping blocks sit side by side.
  const colEnds = [];
  const placed = planned.map(({ task, index }) => {
    const start = task.planned_minutes;
    const end = start + plannerDuration(task);
    let col = colEnds.findIndex((e) => e <= start);
    if (col === -1) { col = colEnds.length; colEnds.push(end); }
    else colEnds[col] = end;
    return { task, index, start, end, col };
  });
  const cols = Math.max(1, colEnds.length);
  for (const { task, index, start, end, col } of placed) {
    const block = document.createElement("div");
    block.className = "planner-block" + (plannerPick === index ? " picked" : "");
    block.style.top = (start - PLANNER_START) / 60 * PLANNER_HOUR_PX + "px";
    block.style.height = Math.max(24, (end - start) / 60 * PLANNER_HOUR_PX - 2) + "px";
    block.style.left = `calc(52px + (100% - 56px) * ${col} / ${cols})`;
    block.style.width = `calc((100% - 56px) / ${cols} - 4px)`;
    block.title = "Click to move";
    const label = document.createElement("span");
    label.className = "planner-block-label";
    label.textContent = `${fmtClock(start)}–${fmtClock(end)} ${task.title}`;
    block.appendChild(label);
    const unplan = document.createElement("button");
    unplan.className = "planner-unplan";
    unplan.type = "button";
    unplan.textContent = "×";
    unplan.title = "Remove from plan";
    unplan.setAttribute("aria-label", `Remove ${task.title} from plan`);
    unplan.addEventListener("click", (e) => { e.stopPropagation(); setPlanned(index, null); });
    block.appendChild(unplan);
    block.addEventListener("click", () => {
      plannerPick = plannerPick === index ? null : index;
      render();
    });
    timeline.appendChild(block);
  }
  timeline.addEventListener("click", (e) => {
    if (plannerPick === null) return;
    if (e.target.closest(".planner-block")) return;
    const rect = timeline.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const raw = PLANNER_START + (y / PLANNER_HOUR_PX) * 60;
    const snapped = Math.max(PLANNER_START,
      Math.min(PLANNER_END - 30, Math.floor(raw / 30) * 30));
    setPlanned(plannerPick, snapped);
  });
  layout.appendChild(timeline);

  // Unplanned list beside the timeline.
  const side = document.createElement("div");
  side.className = "planner-side";
  const sideHead = document.createElement("h2");
  sideHead.textContent = "Unplanned";
  side.appendChild(sideHead);
  if (!unplanned.length) {
    side.appendChild(emptyNote("Everything due today is planned. 🎉"));
  }
  for (const { task, index } of unplanned) {
    const item = document.createElement("button");
    item.className = "planner-item" + (plannerPick === index ? " picked" : "");
    item.type = "button";
    item.textContent = `${task.title} · ${fmtMinutes(plannerDuration(task))}`
      + (task.estimate_minutes ? "" : " (default)");
    item.title = plannerPick === index ? "Click a time slot to place it" : "Pick, then click a time slot";
    item.addEventListener("click", () => {
      plannerPick = plannerPick === index ? null : index;
      render();
    });
    side.appendChild(item);
  }
  layout.appendChild(side);
  box.appendChild(layout);
}

// ---------- Theme ----------
// The system theme is a nice-to-have: never let it break the whole
// page if the webview does not offer matchMedia.
function systemPrefersDark() {
  try {
    return typeof window.matchMedia === "function" &&
      !!window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch (_) {
    return false;
  }
}
function applyTheme() {
  let theme = settings.theme || "System";
  if (theme === "System") {
    theme = systemPrefersDark() ? "Dark" : "Light";
  }
  document.documentElement.dataset.theme = theme.toLowerCase();
  applyAccent();
}
// The accent colour: the built-in teal unless the user picked another
// colour in Settings. The overrides are theme-aware — a dark theme
// needs lighter accents to read on dark cards — and they are set as
// inline variables, so the hand-tuned defaults stay untouched when no
// custom colour is set. The card colours below mirror styles.css.
const DEFAULT_ACCENT = "#0f766e";
function hexRgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixRgb(a, b, t) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}
function applyAccent(color) {
  const root = document.documentElement;
  const chosen = (color !== undefined ? color : (settings.accent_color || "")).toLowerCase();
  const picked = hexRgb(chosen);
  if (!picked || chosen === DEFAULT_ACCENT) {
    // No custom colour: the stylesheet's own values apply.
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-hover");
    root.style.removeProperty("--accent-soft");
    root.style.removeProperty("--accent-ink");
    return;
  }
  const dark = root.dataset.theme === "dark";
  const card = dark ? [30, 33, 39] : [255, 255, 255];
  const white = [255, 255, 255], black = [0, 0, 0];
  const css = (rgb) => `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`;
  root.style.setProperty("--accent", css(dark ? mixRgb(picked, white, 0.25) : picked));
  root.style.setProperty("--accent-hover", css(dark ? mixRgb(picked, white, 0.4) : mixRgb(picked, black, 0.15)));
  root.style.setProperty("--accent-soft", css(mixRgb(picked, card, 0.85)));
  root.style.setProperty("--accent-ink", css(dark ? mixRgb(picked, white, 0.45) : mixRgb(picked, black, 0.35)));
}
try {
  const mq = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;
  if (mq && typeof mq.addEventListener === "function") {
    mq.addEventListener("change", applyTheme);
  } else if (mq && typeof mq.addListener === "function") {
    mq.addListener(applyTheme);
  }
} catch (_) {
  // No live system-theme updates; the saved theme still applies.
}

// ---------- Rendering ----------
// Only the tasks carrying the active tag filter (all of them when
// no tag filter is set). Used by every view, not just All.
function tagged(list) {
  if (!tagFilter) return list;
  return list.filter(({ task }) => (task.tags || []).includes(tagFilter));
}

// ---------- Search operators ----------
// The search box (and Ctrl+K) understands operators mixed with
// plain words, all of which must match (AND):
//   tag:work  #work        — carries the tag
//   due:today|tomorrow|overdue|week|none|2026-12-20
//   p1 p2 p3               — High / Medium / Low (p4 also means
//                            Low: the app has three priorities)
//   priority:high|medium|low
//   cat:work  list:work    — category contains the word
//   is:done|open|doing|archived|overdue|recurring
//   has:attachment|note|subtasks|reminder|estimate|tags
// Anything else — including an unknown "foo:bar" — is a plain word
// matched against title, description, category and tags. Never an
// error: a query the parser does not understand just searches text.
function parseSearchQuery(q) {
  const words = [];
  const ops = [];
  for (const token of String(q || "").trim().toLowerCase().split(/\s+/).filter(Boolean)) {
    const m = token.match(/^([a-z]+):(.+)$/);
    if (token.startsWith("#") && token.length > 1) {
      ops.push({ kind: "tag", value: normalizeTag(token.slice(1)) });
    } else if (/^p[1-4]$/.test(token)) {
      ops.push({ kind: "priority", value: token === "p1" ? "High" : token === "p2" ? "Medium" : "Low" });
    } else if (m && m[1] === "tag") {
      ops.push({ kind: "tag", value: normalizeTag(m[2]) });
    } else if (m && m[1] === "due") {
      ops.push({ kind: "due", value: m[2] });
    } else if (m && (m[1] === "cat" || m[1] === "category" || m[1] === "list")) {
      ops.push({ kind: "cat", value: m[2] });
    } else if (m && (m[1] === "priority" || m[1] === "prio")) {
      const v = m[2];
      ops.push({
        kind: "priority",
        value: v === "high" || v === "p1" ? "High"
          : v === "low" || v === "p3" || v === "p4" ? "Low" : "Medium",
      });
    } else if (m && m[1] === "is") {
      ops.push({ kind: "is", value: m[2] });
    } else if (m && m[1] === "has") {
      ops.push({ kind: "has", value: m[2] });
    } else {
      words.push(token);
    }
  }
  return { words, ops };
}

function matchSearch(task, parsed) {
  const today = todayStr();
  for (const op of parsed.ops) {
    if (op.kind === "tag") {
      if (!(task.tags || []).includes(op.value)) return false;
    } else if (op.kind === "priority") {
      if (task.priority !== op.value) return false;
    } else if (op.kind === "cat") {
      if (!(task.category || "").toLowerCase().includes(op.value)) return false;
    } else if (op.kind === "due") {
      const v = op.value;
      if (v === "today") { if (task.due !== today) return false; }
      else if (v === "tomorrow") { if (task.due !== dateOffset(1)) return false; }
      else if (v === "overdue") { if (!isOverdue(task)) return false; }
      else if (v === "week") { if (!task.due || task.due < today || task.due > dateOffset(7)) return false; }
      else if (v === "none") { if (task.due) return false; }
      else if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { if (task.due !== v) return false; }
      else return false;
    } else if (op.kind === "is") {
      const v = op.value;
      if (v === "done") { if (!task.done) return false; }
      else if (v === "open") { if (task.done) return false; }
      else if (v === "doing") { if (!task.doing || task.done) return false; }
      else if (v === "archived") { if (!task.archived) return false; }
      else if (v === "overdue") { if (!isOverdue(task)) return false; }
      else if (v === "recurring") { if (!task.recurrence || task.recurrence === "None") return false; }
      else if (v === "blocked") { if (!isBlocked(task)) return false; }
      else return false;
    } else if (op.kind === "has") {
      const v = op.value;
      if (v === "attachment" || v === "attachments") { if (!(task.attachments || []).length) return false; }
      else if (v === "note" || v === "notes" || v === "description") { if (!(task.description || "").trim()) return false; }
      else if (v === "subtasks" || v === "subtask" || v === "steps") { if (!(task.subtasks || []).length) return false; }
      else if (v === "reminder") { if (!task.reminder) return false; }
      else if (v === "estimate") { if (!task.estimate_minutes) return false; }
      else if (v === "tags" || v === "tag") { if (!(task.tags || []).length) return false; }
      else return false;
    }
  }
  if (parsed.words.length) {
    const hay = [task.title, task.description || "", task.category, ...(task.tags || [])]
      .join(" ").toLowerCase();
    for (const w of parsed.words) {
      if (!hay.includes(w)) return false;
    }
  }
  return true;
}

function visibleTasks() {
  let list = activeIndexed();
  if (filter === "active") list = list.filter(({ task }) => !task.done);
  if (filter === "done") list = list.filter(({ task }) => task.done);
  if (categoryFilter !== "All") list = list.filter(({ task }) => task.category === categoryFilter);
  list = tagged(list);
  if (searchText) {
    const parsed = parseSearchQuery(searchText);
    list = list.filter(({ task }) => matchSearch(task, parsed));
  }
  if (sortMode === "Priority") {
    list = sortedByPriorityThenDue(list);
  } else if (sortMode === "DueDate") {
    list = [...list].sort((a, b) => {
      const da = a.task.due || "9999-99-99", db = b.task.due || "9999-99-99";
      if (da !== db) return da < db ? -1 : 1;
      return priorityRank(a.task.priority) - priorityRank(b.task.priority);
    });
  }
  return list;
}

// ---------- Keyboard navigation ----------
// j/k (or arrows) move a highlight through the shown tasks;
// Space/x completes, e edits, Enter opens Focus, 1-3 set
// priority, d deletes, ? shows the shortcut help. Keys are
// ignored while typing (the handler checks) and while a dialog
// or the palette is open.
const KB_VIEWS = ["today", "upcoming", "overdue", "all", "completed", "archive", "board"];

function kbOrder() {
  return lastShown.map((x) => x.index).filter((i) => tasks[i]);
}

function syncKbHighlight(scroll) {
  if (kbIndex !== null) {
    const order = kbOrder();
    const pos = order.indexOf(kbIndex);
    if (pos !== -1) {
      kbPos = pos;
    } else if (order.length) {
      // The highlighted task left the view (completed, deleted):
      // keep the highlight at the same position in the list.
      kbPos = Math.min(kbPos, order.length - 1);
      kbIndex = order[kbPos];
    } else {
      kbIndex = null;
    }
  }
  document.querySelectorAll(".task-card.kb-focus").forEach((c) => c.classList.remove("kb-focus"));
  if (kbIndex !== null) {
    // The same task can have a card in a hidden view too; highlight
    // the one actually on screen.
    const cards = [...document.querySelectorAll(`.task-card[data-index="${kbIndex}"]`)];
    const card = cards.find((c) => !c.closest("[hidden]")) || cards[0];
    if (card) {
      card.classList.add("kb-focus");
      if (scroll && typeof card.scrollIntoView === "function") {
        card.scrollIntoView({ block: "nearest" });
      }
    }
  }
}

function kbMove(delta) {
  if (!KB_VIEWS.includes(view) || focusIndex !== null) return;
  const order = kbOrder();
  if (!order.length) return;
  const pos = kbIndex === null ? -1 : order.indexOf(kbIndex);
  const next = pos === -1
    ? (delta > 0 ? 0 : order.length - 1)
    : Math.max(0, Math.min(order.length - 1, pos + delta));
  kbPos = next;
  kbIndex = order[next];
  syncKbHighlight(true);
}

async function kbToggle() {
  if (kbIndex === null || !tasks[kbIndex]) return;
  await toggleTask(kbIndex);
}

async function kbSetPriority(priority) {
  if (kbIndex === null || !tasks[kbIndex]) return;
  const index = kbIndex;
  const task = { ...tasks[index], priority };
  try { tasks = await invoke("update_task", { index, task }); render(); }
  catch (e) { alert(String(e)); }
}

// ---------- Backup safety net banner ----------
// Two cases: tasks.json was corrupt at load (offer the latest
// backup), or no automatic backup has been made in over a week
// while tasks exist (a quiet warning). Dismissing hides it for
// this session only.
function renderBackupBanner() {
  const banner = $("backup-banner");
  if (!banner) return;
  if (backupBannerDismissed) { banner.hidden = true; return; }
  if (loadError) {
    banner.hidden = false;
    banner.className = "backup-banner danger";
    const backupNote = latestBackup
      ? ` Your latest automatic backup is from ${fmtDay(latestBackup.date)} (${latestBackup.task_count ?? "?"} tasks).`
      : " No automatic backup was found.";
    banner.innerHTML = "";
    const text = document.createElement("span");
    text.textContent = `Your tasks file could not be read, so it was moved aside as ${loadError} and the app started empty.${backupNote}`;
    banner.appendChild(text);
    if (latestBackup) {
      const restore = document.createElement("button");
      restore.className = "btn btn-primary btn-small";
      restore.type = "button";
      restore.textContent = "Restore latest backup";
      restore.addEventListener("click", async () => {
        await restoreBackup(latestBackup.name);
        loadError = null;
        render();
      });
      banner.appendChild(restore);
    }
    const dismiss = document.createElement("button");
    dismiss.className = "btn btn-ghost btn-small";
    dismiss.type = "button";
    dismiss.textContent = "Start empty";
    dismiss.addEventListener("click", () => {
      loadError = null;
      backupBannerDismissed = true;
      render();
    });
    banner.appendChild(dismiss);
    return;
  }
  const age = latestBackup && latestBackup.date
    ? dayNumber(todayStr()) - dayNumber(latestBackup.date)
    : null;
  if (tasks.length && (age === null || age > 7)) {
    banner.hidden = false;
    banner.className = "backup-banner";
    banner.innerHTML = "";
    const text = document.createElement("span");
    text.textContent = age === null
      ? "No automatic backup yet — one is saved once a day when tasks change."
      : `No automatic backup in ${age} days (last: ${fmtDay(latestBackup.date)}). A new one is saved when tasks change.`;
    banner.appendChild(text);
    const dismiss = document.createElement("button");
    dismiss.className = "btn btn-ghost btn-small";
    dismiss.type = "button";
    dismiss.textContent = "Dismiss";
    dismiss.addEventListener("click", () => {
      backupBannerDismissed = true;
      render();
    });
    banner.appendChild(dismiss);
    return;
  }
  banner.hidden = true;
}

function render() {
  applyTheme();
  renderBackupBanner();
  // All counts are over the active tasks — archived ones are not
  // part of any list (except the Archive view, which counts them
  // on its own).
  const activeList = activeIndexed();
  const total = activeList.length;
  const active = activeList.filter(({ task }) => !task.done).length;
  const done = total - active;
  // Filter-tab counts (All view).
  $("count-all").textContent = total;
  $("count-active").textContent = active;
  $("count-done").textContent = done;
  $("footer-counts").textContent = `${active} remaining · ${done} done`;

  // Sidebar counts.
  $("side-count-today").textContent = activeList.filter(({ task }) => isDueToday(task)).length;
  $("side-count-upcoming").textContent = activeList.filter(({ task }) => isUpcoming(task)).length;
  $("side-count-overdue").textContent = activeList.filter(({ task }) => isOverdue(task)).length;
  $("side-count-all").textContent = total;
  $("side-count-done").textContent = done;
  // The Board count is the tasks in progress — how many are being
  // worked on right now.
  $("side-count-board").textContent = activeList.filter(({ task }) => !task.done && task.doing).length;
  // The Archive count is the tasks filed away.
  $("side-count-archive").textContent = tasks.filter((t) => t.archived).length;

  // Category filter options (from the tasks that exist).
  const cats = [...new Set(activeList.map(({ task }) => task.category))].sort();
  const sel = $("category-filter");
  const current = categoryFilter;
  sel.innerHTML = `<option value="All">All</option>` + cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  sel.value = cats.includes(current) ? current : "All";
  categoryFilter = sel.value;

  renderSideLists();
  renderSavedViews();
  renderRing();
  renderStats();
  renderHeader();
  renderTemplateMenu();
  // Tag filter bar: shown when a tag filter is active, in every view
  // except Statistics (its numbers come from all tasks, not the tag).
  const tagBar = $("tag-filter-bar");
  if (tagFilter && view !== "stats") {
    tagBar.hidden = false;
    $("tag-filter-label").textContent = "#" + tagFilter;
  } else {
    tagBar.hidden = true;
  }
  renderActiveView();
  if (focusIndex !== null) renderFocus();
  loadThumbnails(lastShown);
  // Selection indices that no longer exist are dropped; the bar
  // follows whatever is still selected.
  for (const i of [...selected]) {
    if (i >= tasks.length) selected.delete(i);
  }
  document.body.classList.toggle("selecting", selected.size > 0);
  renderBulkBar();
  syncKbHighlight(false);
  // Sidebar: time tracked today, across all tasks.
  const trackedLine = $("tracked-today-line");
  if (trackedLine) trackedLine.textContent = "Tracked today: " + fmtSeconds(trackedTodaySeconds());
}

function renderSideLists() {
  const box = $("side-lists");
  box.innerHTML = "";
  const counts = {};
  for (const { task: t } of activeIndexed()) counts[t.category] = (counts[t.category] || 0) + 1;
  const cats = Object.keys(counts).sort();
  if (!cats.length) {
    const p = document.createElement("p");
    p.className = "side-empty";
    p.textContent = "No lists yet.";
    box.appendChild(p);
    return;
  }
  for (const c of cats) {
    const b = document.createElement("button");
    b.className = "side-item" + (view === "all" && categoryFilter === c ? " active" : "");
    b.type = "button";
    const dot = document.createElement("span");
    dot.className = "side-cat-dot";
    dot.style.background = catColor(c);
    b.appendChild(dot);
    const lbl = document.createElement("span");
    lbl.className = "lbl";
    lbl.textContent = c;
    b.appendChild(lbl);
    const n = document.createElement("span");
    n.className = "count";
    n.textContent = counts[c];
    b.appendChild(n);
    b.addEventListener("click", () => {
      categoryFilter = c;
      setView("all");
    });
    box.appendChild(b);
  }
}

// ---------- Saved views (feature 9) ----------
// The current filter state, as a view without a name yet.
function currentViewState() {
  return {
    name: "",
    view,
    filter,
    category: categoryFilter,
    tag: tagFilter,
    sort_mode: sortMode,
  };
}

// Apply a saved view: set every part of the filter state, then go
// to its view. The filter tabs and the sort select are synced so the
// bar shows what is active.
function applySavedView(v) {
  filter = ["all", "active", "done"].includes(v.filter) ? v.filter : "all";
  categoryFilter = v.category || "All";
  tagFilter = v.tag || null;
  sortMode = v.sort_mode || "Priority";
  const sortSel = $("sort-by");
  if (sortSel) sortSel.value = sortMode;
  document.querySelectorAll(".filter-tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.filter === filter);
  });
  setView(v.view || "all");
}

async function saveCurrentView() {
  const name = (window.prompt("Name this view:") || "").trim();
  if (!name) return;
  const view = { ...currentViewState(), name };
  try {
    savedViews = await invoke("save_view", { view });
    renderSavedViews();
    showToast(`View "${name}" saved.`);
  } catch (e) { alert(String(e)); }
}

async function deleteSavedView(name) {
  try {
    savedViews = await invoke("delete_view", { name });
    renderSavedViews();
  } catch (e) { alert(String(e)); }
}

// The "Saved views" section in the sidebar: one row per view (click
// to apply), with a delete button. Hidden when there are no views.
function renderSavedViews() {
  const box = $("side-views");
  const label = $("side-views-label");
  if (!box) return;
  box.innerHTML = "";
  const has = savedViews.length > 0;
  if (label) label.hidden = !has;
  if (!has) return;
  for (const v of savedViews) {
    const row = document.createElement("div");
    row.className = "side-item";
    const dot = document.createElement("span");
    dot.className = "ico";
    dot.textContent = "▸";
    row.appendChild(dot);
    const lbl = document.createElement("span");
    lbl.className = "lbl";
    lbl.textContent = v.name;
    lbl.style.cursor = "pointer";
    lbl.title = `Apply view "${v.name}"`;
    lbl.addEventListener("click", () => applySavedView(v));
    row.appendChild(lbl);
    const del = document.createElement("button");
    del.className = "side-view-del";
    del.type = "button";
    del.textContent = "✕";
    del.title = `Delete view "${v.name}"`;
    del.setAttribute("aria-label", `Delete view ${v.name}`);
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      await deleteSavedView(v.name);
    });
    row.appendChild(del);
    box.appendChild(row);
  }
}

// The "Today" ring: how much of what's due today (or overdue) is done.
function renderRing() {
  const scope = todayScope();
  const doneN = scope.filter(({ task }) => task.done).length;
  const total = scope.length;
  const pct = total === 0 ? 0 : Math.round((doneN / total) * 100);
  const C = 150.8; // 2 * PI * 24
  $("ring-arc").style.strokeDashoffset = String(C * (1 - pct / 100));
  $("ring-pct").textContent = pct + "%";
  $("ring-num").textContent = `${doneN} of ${total}`;
  $("ring-lbl").innerHTML = total === 0
    ? "Nothing due today."
    : `done today —<br><b>${total - doneN} to go.</b>`;
}

function renderHeader() {
  const now = new Date();
  $("head-date").textContent = now.toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).toUpperCase();
  // Header counts are over the active tasks — archived ones are not
  // part of any list.
  const activeList = activeIndexed();
  const overdueN = activeList.filter(({ task }) => isOverdue(task)).length;
  const todayN = activeList.filter(({ task }) => isDueToday(task)).length;
  const upcomingN = activeList.filter(({ task }) => isUpcoming(task)).length;
  const total = activeList.length;
  const done = activeList.filter(({ task }) => task.done).length;
  const head = $("head-title");
  const sub = $("head-sub");
  const prog = $("head-progress");
  head.classList.remove("overdue-title");
  if (view === "today") {
    head.textContent = userName ? `${greeting()}, ${userName}.` : `${greeting()}.`;
    if (overdueN === 0 && todayN === 0) {
      sub.textContent = "Nothing due today — you're all clear.";
    } else {
      const big = bigOne();
      let html = `You have <b>${todayN} task${todayN === 1 ? "" : "s"} today</b> and <b>${overdueN} overdue</b>.`;
      if (big) {
        const title = big.task.title.length > 48
          ? big.task.title.slice(0, 48) + "…"
          : big.task.title;
        html += ` The big one is <b>${esc(title)}</b> — it goes first.`;
      }
      sub.innerHTML = html;
    }
    const scope = todayScope();
    const doneN = scope.filter(({ task }) => task.done).length;
    const scopeTotal = scope.length;
    const pct = scopeTotal === 0 ? 0 : Math.round((doneN / scopeTotal) * 100);
    prog.hidden = false;
    $("head-progress-num").innerHTML = `${doneN}<span> / ${scopeTotal}</span>`;
    $("head-progress-bar").style.width = pct + "%";
    $("head-progress-cap").textContent = `${pct}% of today done`;
  } else if (view === "upcoming") {
    head.textContent = "Upcoming";
    sub.textContent = upcomingN === 0
      ? "Nothing scheduled after today."
      : `${upcomingN} task${upcomingN === 1 ? "" : "s"} scheduled after today.`;
    prog.hidden = true;
  } else if (view === "overdue") {
    head.textContent = "Overdue";
    head.classList.add("overdue-title");
    sub.textContent = overdueN === 0
      ? "Nothing overdue — nice."
      : `${overdueN} overdue task${overdueN === 1 ? "" : "s"} — oldest first.`;
    prog.hidden = true;
  } else if (view === "all") {
    head.textContent = "All tasks";
    sub.textContent = `${total} task${total === 1 ? "" : "s"} · ${done} done.`;
    prog.hidden = true;
  } else if (view === "completed") {
    head.textContent = "Completed";
    sub.textContent = done === 0
      ? "Nothing completed yet."
      : `${done} done task${done === 1 ? "" : "s"}.`;
    prog.hidden = true;
  } else if (view === "board") {
    head.textContent = "Board";
    const todoN = activeList.filter(({ task }) => !task.done && !task.doing).length;
    const doingN = activeList.filter(({ task }) => !task.done && task.doing).length;
    sub.textContent = `${todoN} to do · ${doingN} doing · ${done} done.`;
    prog.hidden = true;
  } else if (view === "archive") {
    head.textContent = "Archive";
    const n = tasks.filter((t) => t.archived).length;
    sub.textContent = n === 0
      ? "Nothing archived yet."
      : `${n} archived task${n === 1 ? "" : "s"}.`;
    prog.hidden = true;
  } else if (view === "calendar") {
    head.textContent = "Calendar";
    const prefix = `${calYear}-${String(calMonth + 1).padStart(2, "0")}`;
    const n = activeList.filter(({ task }) => task.due && task.due.startsWith(prefix)).length;
    sub.textContent = n === 0
      ? `Nothing due in ${calMonthLabel(calYear, calMonth)}.`
      : `${n} task${n === 1 ? "" : "s"} due in ${calMonthLabel(calYear, calMonth)}.`;
    prog.hidden = true;
  } else if (view === "stats") {
    head.textContent = "Statistics";
    const allDone = tasks.filter((t) => t.done).length;
    sub.textContent = allDone === 0
      ? "Finish a task and the numbers start here."
      : `${allDone} task${allDone === 1 ? "" : "s"} finished so far, archive included.`;
    prog.hidden = true;
  } else if (view === "review") {
    head.textContent = "Weekly review";
    const counts = completionCounts();
    const doneWeek = reviewWeekDates(reviewWeekOffset)
      .reduce((n, ds) => n + (counts[ds] || 0), 0);
    sub.textContent = doneWeek === 0
      ? "Nothing finished this week yet — finish one task and it shows up here."
      : `${doneWeek} task${doneWeek === 1 ? "" : "s"} finished this week.`;
    prog.hidden = true;
  } else if (view === "planner") {
    head.textContent = "Day planner";
    sub.textContent = "Place today's tasks on the timeline — click a task, then a time slot.";
    prog.hidden = true;
  } else if (view === "habits") {
    head.textContent = "Habits";
    const n = habitTitles().length;
    sub.textContent = n === 0
      ? "No daily habits yet — add one below, or make a task repeat Daily."
      : `${n} daily habit${n === 1 ? "" : "s"} — tick today off, keep the streak alive.`;
    prog.hidden = true;
  }
  // Day load: only on the Today view, and only when at least one
  // task today carries an estimate. It is re-rendered with every
  // state change, so it stays live as tasks are added, ticked or edited.
  const load = dayLoadMinutes();
  const loadEl = $("head-load");
  if (view === "today" && load > 0) {
    loadEl.hidden = false;
    loadEl.innerHTML = `Today's load: <b>${fmtMinutes(load)}</b>`;
  } else {
    loadEl.hidden = true;
  }
}

function renderActiveView() {
  $("view-today").hidden = view !== "today";
  $("view-upcoming").hidden = view !== "upcoming";
  $("view-overdue").hidden = view !== "overdue";
  $("view-all").hidden = view !== "all";
  $("view-completed").hidden = view !== "completed";
  $("view-board").hidden = view !== "board";
  $("view-archive").hidden = view !== "archive";
  $("view-calendar").hidden = view !== "calendar";
  $("view-stats").hidden = view !== "stats";
  $("view-review").hidden = view !== "review";
  $("view-habits").hidden = view !== "habits";
  $("view-planner").hidden = view !== "planner";
  $("view-tasks-shell").hidden = view === "settings";
  $("view-settings").hidden = view !== "settings";
  // The add card only belongs on the list views — adding a task from
  // Completed, Board, Archive, Calendar or Settings makes no sense.
  $("add-form").hidden = !["today", "upcoming", "overdue", "all"].includes(view);
  lastShown = [];
  if (view === "today") renderToday();
  else if (view === "upcoming") renderUpcoming();
  else if (view === "overdue") renderOverdue();
  else if (view === "all") renderAll();
  else if (view === "completed") renderCompleted();
  else if (view === "board") renderBoard();
  else if (view === "archive") renderArchive();
  else if (view === "calendar") renderCalendar();
  else if (view === "stats") renderStatsView();
  else if (view === "review") renderReviewView();
  else if (view === "habits") renderHabitsView();
  else if (view === "planner") renderPlannerView();
  else if (view === "settings") renderSettings();
}

function emptyNote(text) {
  const p = document.createElement("p");
  p.className = "empty-note";
  p.textContent = text;
  return p;
}

// One group: a heading row + a stack of cards.
function groupSection(title, countText, isOverdueGroup, items, withFocusBtn) {
  const sec = document.createElement("section");
  sec.className = "group";
  const head = document.createElement("div");
  head.className = "group-head" + (isOverdueGroup ? " overdue" : "");
  const h = document.createElement("h2");
  h.textContent = title;
  head.appendChild(h);
  const n = document.createElement("span");
  n.className = "n";
  n.textContent = countText;
  head.appendChild(n);
  const spacer = document.createElement("span");
  spacer.className = "spacer";
  head.appendChild(spacer);
  if (withFocusBtn && items.length) {
    const fb = document.createElement("button");
    fb.className = "focus-btn";
    fb.type = "button";
    fb.textContent = "▶ Focus this one";
    fb.addEventListener("click", () => openFocus(items[0].index));
    head.appendChild(fb);
  }
  sec.appendChild(head);
  const cards = document.createElement("div");
  cards.className = "cards";
  for (const { task, index } of items) {
    cards.appendChild(taskCard(task, index));
    lastShown.push({ task, index });
  }
  sec.appendChild(cards);
  return sec;
}

function renderToday() {
  const box = $("view-today");
  box.innerHTML = "";
  // One pass over the active tasks, split into the four groups —
  // instead of re-scanning the whole list once per group.
  const all = activeIndexed();
  // Blocked tasks wait in their own section at the bottom: they
  // cannot start yet, so they stay out of the main groups.
  const blocked = tagged(all.filter(({ task }) => isBlocked(task)));
  const unblocked = all.filter(({ task }) => !isBlocked(task));
  const overdue = tagged(unblocked.filter(({ task }) => isOverdue(task)));
  const today = tagged(unblocked.filter(({ task }) => isDueToday(task)));
  const upcoming = tagged(unblocked.filter(({ task }) => isUpcoming(task)));
  const noDue = tagged(unblocked.filter(({ task }) => !task.due));
  if (overdue.length) {
    box.appendChild(groupSection("Overdue", `${overdue.length} task${overdue.length === 1 ? "" : "s"}`, true, sortedByPriorityThenDue(overdue), true));
  }
  const doneToday = today.filter(({ task }) => task.done).length;
  // The Today group always shows — except when a tag filter leaves
  // it empty, where a "0 tasks" heading would just be noise.
  if (today.length || !tagFilter) {
    box.appendChild(groupSection(
      "Today",
      `${today.length} task${today.length === 1 ? "" : "s"} · ${doneToday} done`,
      false, sortedByPriorityThenDue(today), false));
  }
  if (upcoming.length) {
    box.appendChild(groupSection("Upcoming", `${upcoming.length} task${upcoming.length === 1 ? "" : "s"}`, false, sortedByPriorityThenDue(upcoming), false));
  }
  if (noDue.length) {
    box.appendChild(groupSection("No due date", `${noDue.length} task${noDue.length === 1 ? "" : "s"}`, false, sortedByPriorityThenDue(noDue), false));
  }
  if (blocked.length) {
    box.appendChild(groupSection("⛔ Blocked", `${blocked.length} waiting on another task`, false, sortedByPriorityThenDue(blocked), false));
  }
  if (!overdue.length && !today.length && !upcoming.length && !noDue.length && !blocked.length) {
    box.appendChild(emptyNote(tagFilter
      ? `No tasks with #${tagFilter} here.`
      : "Nothing due — add a task above and it will show up here."));
  }
}

function renderUpcoming() {
  const box = $("view-upcoming");
  box.innerHTML = "";
  const list = tagged(activeIndexed().filter(({ task }) => isUpcoming(task)));
  if (!list.length) {
    box.appendChild(emptyNote(tagFilter
      ? `No tasks with #${tagFilter} scheduled after today.`
      : "Nothing scheduled after today."));
    return;
  }
  const byDate = {};
  for (const item of list) (byDate[item.task.due] = byDate[item.task.due] || []).push(item);
  for (const d of Object.keys(byDate).sort()) {
    const items = sortedByPriorityThenDue(byDate[d]);
    const label = new Date(d + "T12:00:00").toLocaleDateString("en-GB", {
      weekday: "long", day: "numeric", month: "short",
    });
    box.appendChild(groupSection(label, `${items.length} task${items.length === 1 ? "" : "s"}`, false, items, false));
  }
}

function renderOverdue() {
  const box = $("view-overdue");
  box.innerHTML = "";
  const list = sortedByPriorityThenDue(tagged(activeIndexed().filter(({ task }) => isOverdue(task))));
  if (!list.length) {
    box.appendChild(emptyNote(tagFilter
      ? `No overdue tasks with #${tagFilter}.`
      : "Nothing overdue — nice."));
    return;
  }
  const cards = document.createElement("div");
  cards.className = "cards";
  for (const { task, index } of list) {
    cards.appendChild(taskCard(task, index));
    lastShown.push({ task, index });
  }
  box.appendChild(cards);
}

function renderAll() {
  $("sort-by").value = sortMode;
  $("drag-tip").style.display = sortMode === "Manual" ? "none" : "";
  const list = visibleTasks();
  const box = $("task-list");
  box.innerHTML = "";
  // The empty state is about the active list: with every task
  // archived, the All view is empty too.
  const activeN = activeIndexed().length;
  $("empty-state").hidden = list.length !== 0 || activeN !== 0;
  if (activeN === 0) $("empty-state").hidden = false;
  if (!list.length && activeN) {
    box.appendChild(emptyNote(tagFilter
      ? `No tasks with #${tagFilter} match.`
      : "No tasks match this filter."));
  }
  for (const { task, index } of list) {
    box.appendChild(taskCard(task, index));
    lastShown.push({ task, index });
  }
}

function renderCompleted() {
  const box = $("view-completed");
  box.innerHTML = "";
  const list = tagged(activeIndexed().filter(({ task }) => task.done));
  if (!list.length) {
    box.appendChild(emptyNote(tagFilter
      ? `No completed tasks with #${tagFilter}.`
      : "Nothing completed yet."));
    return;
  }
  const cards = document.createElement("div");
  cards.className = "cards";
  for (const { task, index } of list) {
    cards.appendChild(taskCard(task, index));
    lastShown.push({ task, index });
  }
  box.appendChild(cards);
  const foot = document.createElement("div");
  foot.className = "view-foot";
  const btn = document.createElement("button");
  btn.className = "btn btn-ghost btn-small";
  btn.type = "button";
  btn.textContent = "Clear completed";
  btn.addEventListener("click", async () => {
    await clearCompleted();
  });
  foot.appendChild(btn);
  box.appendChild(foot);
}

// The Kanban board: every task, split into To do / Doing / Done.
// The tag filter, search and category filter do NOT apply here —
// the board is the whole list, by status. Columns are in stored
// order (not priority-sorted) so dragging a card within a column
// actually reorders it, like the Manual sort in the All view.
function renderBoard() {
  const box = $("view-board");
  box.innerHTML = "";
  const cols = [
    { status: "todo", title: "To do", empty: "Nothing to do.",
      items: activeIndexed().filter(({ task }) => taskStatus(task) === "todo") },
    { status: "doing", title: "Doing", empty: "Nothing in progress.",
      items: activeIndexed().filter(({ task }) => taskStatus(task) === "doing") },
    { status: "done", title: "Done", empty: "Nothing done yet.",
      items: activeIndexed().filter(({ task }) => taskStatus(task) === "done") },
  ];
  const wrap = document.createElement("div");
  wrap.className = "board";
  for (const col of cols) {
    const section = document.createElement("section");
    section.className = "board-col";
    section.dataset.status = col.status;
    const head = document.createElement("div");
    head.className = "board-col-head";
    const h = document.createElement("h2");
    h.textContent = col.title;
    head.appendChild(h);
    const n = document.createElement("span");
    n.className = "n";
    n.textContent = String(col.items.length);
    head.appendChild(n);
    section.appendChild(head);
    const cards = document.createElement("div");
    cards.className = "cards board-cards";
    cards.dataset.status = col.status;
    if (!col.items.length) {
      const note = document.createElement("p");
      note.className = "board-empty";
      note.textContent = col.empty;
      cards.appendChild(note);
    }
    for (const { task, index } of col.items) {
      cards.appendChild(taskCard(task, index));
      lastShown.push({ task, index });
    }
    // Dropping on the column itself (empty space, or the empty
    // note) moves the card to this column's status. A drop on a
    // card is handled by the card's own drop handler instead — the
    // target check below keeps the two from both firing.
    cards.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      cards.classList.add("drop-target");
    });
    cards.addEventListener("dragleave", () => cards.classList.remove("drop-target"));
    cards.addEventListener("drop", async (e) => {
      e.preventDefault();
      cards.classList.remove("drop-target");
      if (e.target.closest(".task-card")) return;
      const from = Number(e.dataTransfer.getData("text/plain"));
      if (Number.isNaN(from)) return;
      const sourceCol = draggedGroup ? draggedGroup.closest(".board-col") : null;
      if (!sourceCol || sourceCol === section) return;
      await setTaskStatus(from, col.status === "done", col.status === "doing");
    });
    section.appendChild(cards);
    wrap.appendChild(section);
  }
  box.appendChild(wrap);
}

// The Archive: the tasks filed away, newest completed first. The
// only place archived tasks appear — every other view hides them.
// The tag filter applies here too (clicking a tag chip on an
// archived card filters this list); the search box filters by
// title or description, like the All view's search.
function renderArchive() {
  const box = $("archive-list");
  box.innerHTML = "";
  let list = allIndexed().filter(({ task }) => task.archived);
  list = tagged(list);
  if (archiveSearchText) {
    const parsed = parseSearchQuery(archiveSearchText);
    list = list.filter(({ task }) => matchSearch(task, parsed));
  }
  // Newest completed first; a task with no completion date goes last.
  list.sort((a, b) => {
    const da = a.task.completed_at || "", db = b.task.completed_at || "";
    return da < db ? 1 : da > db ? -1 : 0;
  });
  if (!list.length) {
    box.appendChild(emptyNote(archiveSearchText
      ? `No archived tasks match “${archiveSearchText}”.`
      : tagFilter
        ? `No archived tasks with #${tagFilter}.`
        : "Nothing archived yet."));
    return;
  }
  const cards = document.createElement("div");
  cards.className = "cards";
  for (const { task, index } of list) {
    cards.appendChild(taskCard(task, index, { archive: true }));
    lastShown.push({ task, index });
  }
  box.appendChild(cards);
}

// ---------- Calendar view ----------
// The calendar is a pure function of the tasks + the displayed
// month — no new backend state. Monday-first, like the week in
// Morocco/Europe. Archived tasks never appear here (they live in
// the Archive view); the tag filter does not apply either — the
// calendar is the whole list, by due date, like the board.
const CAL_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CAL_MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
function calDateStr(y, m, d) {
  const mm = String(m + 1).padStart(2, "0");
  const dd = String(d).padStart(2, "0");
  return `${y}-${mm}-${dd}`;
}
function calDaysInMonth(y, m) {
  return new Date(y, m + 1, 0).getDate();
}
// How many blank cells before the 1st, Monday-first: Sunday (0)
// becomes 6, Monday (1) becomes 0.
function calFirstOffset(y, m) {
  return (new Date(y, m, 1).getDay() + 6) % 7;
}
function calMonthLabel(y, m) {
  return `${CAL_MONTHS[m]} ${y}`;
}
function calShift(delta) {
  calMonth += delta;
  while (calMonth < 0) { calMonth += 12; calYear -= 1; }
  while (calMonth > 11) { calMonth -= 12; calYear += 1; }
  render();
}
function calGoToday() {
  const now = new Date();
  calYear = now.getFullYear();
  calMonth = now.getMonth();
  calSelected = todayStr();
  render();
}

function renderCalendar() {
  const box = $("view-calendar");
  box.innerHTML = "";
  // Tasks by due date (active only — archived tasks live in the
  // Archive view). Within a day, priority first, like the lists.
  const byDue = {};
  for (const { task, index } of activeIndexed()) {
    if (!task.due) continue;
    (byDue[task.due] = byDue[task.due] || []).push({ task, index });
  }
  for (const d of Object.keys(byDue)) byDue[d] = sortedByPriorityThenDue(byDue[d]);

  // Month navigation: ‹ Prev | December 2026 | Next ›, Today at the end.
  const nav = document.createElement("div");
  nav.className = "cal-nav";
  const prev = document.createElement("button");
  prev.className = "cal-nav-btn";
  prev.type = "button";
  prev.textContent = "‹ Prev";
  prev.setAttribute("aria-label", "Previous month");
  prev.addEventListener("click", () => calShift(-1));
  nav.appendChild(prev);
  const title = document.createElement("h2");
  title.className = "cal-title";
  title.textContent = calMonthLabel(calYear, calMonth);
  nav.appendChild(title);
  const next = document.createElement("button");
  next.className = "cal-nav-btn";
  next.type = "button";
  next.textContent = "Next ›";
  next.setAttribute("aria-label", "Next month");
  next.addEventListener("click", () => calShift(1));
  nav.appendChild(next);
  const todayBtn = document.createElement("button");
  todayBtn.className = "cal-nav-btn cal-today-btn";
  todayBtn.type = "button";
  todayBtn.textContent = "Today";
  todayBtn.addEventListener("click", calGoToday);
  nav.appendChild(todayBtn);
  box.appendChild(nav);

  const weekRow = document.createElement("div");
  weekRow.className = "cal-weekdays";
  for (const w of CAL_WEEKDAYS) {
    const s = document.createElement("span");
    s.className = "cal-weekday";
    s.textContent = w;
    weekRow.appendChild(s);
  }
  box.appendChild(weekRow);

  const daysInMonth = calDaysInMonth(calYear, calMonth);
  const offset = calFirstOffset(calYear, calMonth);
  const prevDays = calDaysInMonth(calYear, calMonth - 1);
  const grid = document.createElement("div");
  grid.className = "cal-grid";
  const weeks = Math.ceil((offset + daysInMonth) / 7);
  for (let i = 0; i < weeks * 7; i++) {
    let y = calYear, m = calMonth, day, other = false;
    if (i < offset) {
      day = prevDays - offset + 1 + i;
      m = calMonth - 1;
      if (m < 0) { m = 11; y -= 1; }
      other = true;
    } else if (i >= offset + daysInMonth) {
      day = i - offset - daysInMonth + 1;
      m = calMonth + 1;
      if (m > 11) { m = 0; y += 1; }
      other = true;
    } else {
      day = i - offset + 1;
    }
    const dateStr = calDateStr(y, m, day);
    const cell = document.createElement("div");
    cell.className = "cal-cell" + (other ? " other" : "");
    if (dateStr === todayStr()) cell.classList.add("today");
    if (dateStr === calSelected) cell.classList.add("selected");
    cell.setAttribute("role", "button");
    cell.tabIndex = 0;
    cell.setAttribute("aria-label", new Date(dateStr + "T12:00:00").toLocaleDateString("en-GB", {
      weekday: "long", day: "numeric", month: "long",
    }));
    const num = document.createElement("span");
    num.className = "cal-num";
    num.textContent = String(day);
    cell.appendChild(num);
    const items = byDue[dateStr] || [];
    if (items.length) cell.classList.add("has-tasks");
    for (const { task } of items.slice(0, 3)) {
      const entry = document.createElement("span");
      entry.className = "cal-entry" + (task.done ? " done" : "") + (isOverdue(task) ? " overdue" : "");
      const dot = document.createElement("i");
      dot.className = "cal-dot";
      dot.style.background = priorityHex(task.priority);
      entry.appendChild(dot);
      const t = document.createElement("span");
      t.className = "cal-entry-title";
      t.textContent = task.title;
      entry.appendChild(t);
      cell.appendChild(entry);
    }
    if (items.length > 3) {
      const more = document.createElement("span");
      more.className = "cal-more";
      more.textContent = `+${items.length - 3} more`;
      cell.appendChild(more);
    }
    // Clicking an entry selects its day too — the click bubbles
    // up to the cell. Clicking a greyed-out day from the next or
    // previous month jumps the grid to that month, so the selected
    // day stays visible.
    const select = () => {
      calSelected = dateStr;
      calYear = y;
      calMonth = m;
      render();
    };
    cell.addEventListener("click", select);
    cell.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(); }
    });
    // Drop a task card here to move it to this day: drag a card by
    // its grip from the day panel below and drop it on any day.
    cell.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes("text/plain")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      cell.classList.add("drop-target");
    });
    cell.addEventListener("dragleave", () => cell.classList.remove("drop-target"));
    cell.addEventListener("drop", async (e) => {
      e.preventDefault();
      cell.classList.remove("drop-target");
      if (!e.dataTransfer.types.includes("text/plain")) return;
      const from = Number(e.dataTransfer.getData("text/plain"));
      if (Number.isNaN(from) || !tasks[from]) return;
      if (tasks[from].due === dateStr) return;
      const updated = { ...tasks[from], due: dateStr };
      try { tasks = await invoke("update_task", { index: from, task: updated }); calSelected = dateStr; render(); }
      catch (err) { alert(String(err)); }
    });
    grid.appendChild(cell);
  }
  box.appendChild(grid);

  // The selected day, below the grid: full cards + a quick add.
  const panel = document.createElement("section");
  panel.className = "cal-day";
  const selLabel = new Date(calSelected + "T12:00:00").toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long",
  });
  const items = sortedByPriorityThenDue(
    activeIndexed().filter(({ task }) => task.due === calSelected)
  );
  const head = document.createElement("div");
  head.className = "group-head";
  const h = document.createElement("h2");
  h.textContent = selLabel;
  head.appendChild(h);
  const n = document.createElement("span");
  n.className = "n";
  n.textContent = items.length === 0
    ? "no tasks"
    : `${items.length} task${items.length === 1 ? "" : "s"}`;
  head.appendChild(n);
  panel.appendChild(head);
  if (!items.length) {
    panel.appendChild(emptyNote("Nothing due this day."));
  } else {
    const cards = document.createElement("div");
    cards.className = "cards";
    for (const { task, index } of items) {
      cards.appendChild(taskCard(task, index));
      lastShown.push({ task, index });
    }
    panel.appendChild(cards);
  }
  // Add a task for this day: the quick-add parser still reads the
  // title (so "Call mom 9am" sets the reminder), but the due date
  // is forced to the selected day, overriding any parsed date.
  const form = document.createElement("form");
  form.className = "cal-add";
  const input = document.createElement("input");
  input.id = "cal-add-input";
  input.className = "field-input";
  input.type = "text";
  input.placeholder = `Add a task for ${fmtDay(calSelected)} — try “Call mom 9am”`;
  input.setAttribute("aria-label", `Add a task for ${selLabel}`);
  const addBtn = document.createElement("button");
  addBtn.className = "btn btn-small";
  addBtn.type = "submit";
  addBtn.textContent = "Add";
  form.append(input, addBtn);
  panel.appendChild(form);
  const err = document.createElement("p");
  err.className = "form-error";
  err.hidden = true;
  err.setAttribute("role", "alert");
  panel.appendChild(err);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const parsed = parseQuickAdd(input.value, knownCategories());
    if (!parsed.title) { showError(err, "Type a task name first."); return; }
    try {
      tasks = await invoke("add_task", {
        input: {
          title: parsed.title,
          due: calSelected,
          priority: parsed.priority || settings.default_priority,
          category: parsed.category || settings.default_category,
          description: "",
          reminder: parsed.reminder,
          recurrence: "None",
          estimateMinutes: null,
          tags: parsed.tags || [],
          attachSources: [],
        },
      });
      input.value = "";
      showError(err, null);
      render();
      // The panel is rebuilt by render(), so re-focus the new input.
      const again = $("cal-add-input");
      if (again) again.focus();
    } catch (e2) {
      showError(err, String(e2));
    }
  });
  box.appendChild(panel);
}

// One row of chips: due, category, priority, estimate, tags,
// reminder, recurrence.
// ---------- Markdown notes ----------
// A small, safe markdown renderer for task descriptions: headings,
// bold, italic, strikethrough, inline code, fenced code blocks,
// links (http/https/mailto only), bullet and numbered lists,
// tickable "- [ ]" checkboxes, blockquotes, horizontal rules.
// Escape-first: the raw text is HTML-escaped before any transform,
// so a note can never inject markup — "<script>" in a note shows
// as text, and a javascript: link never becomes a link.
function mdInline(escaped) {
  // Code spans first, held aside so their contents are never
  // formatted further.
  const codes = [];
  let s = escaped.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(code);
    return `\u0001${codes.length - 1}\u0002`;
  });
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g,
    (_, text, url) => `<a href="${url}" target="_blank" rel="noreferrer">${text}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  s = s.replace(/(^|\W)_([^_]+)_(?=\W|$)/g, "$1<em>$2</em>");
  s = s.replace(/\u0001(\d+)\u0002/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
  return s;
}

function renderMarkdown(text) {
  const lines = String(text || "").split("\n");
  const out = [];
  let list = null; // "ul" | "ol" while inside a list
  let para = [];
  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${para.map((l) => mdInline(esc(l))).join("<br>")}</p>`);
      para = [];
    }
  };
  const closeList = () => {
    if (list) { out.push(`</${list}>`); list = null; }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    // Fenced code block: everything until the closing fence is
    // shown verbatim (escaped).
    if (trimmed.startsWith("```")) {
      flushPara(); closeList();
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buf.push(lines[i]);
        i++;
      }
      out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
      continue;
    }
    if (!trimmed) { flushPara(); closeList(); continue; }
    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushPara(); closeList();
      const level = Math.min(3 + heading[1].length - 1, 6);
      out.push(`<h${level}>${mdInline(esc(heading[2]))}</h${level}>`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushPara(); closeList();
      out.push("<hr>");
      continue;
    }
    if (trimmed.startsWith("> ")) {
      flushPara(); closeList();
      out.push(`<blockquote>${mdInline(esc(trimmed.slice(2)))}</blockquote>`);
      continue;
    }
    const check = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
    if (check) {
      flushPara();
      if (list !== "ul") { closeList(); out.push('<ul class="md-checks">'); list = "ul"; }
      const done = check[1].toLowerCase() === "x";
      out.push(
        `<li class="md-check${done ? " done" : ""}">` +
        `<input type="checkbox" data-md-line="${i}"${done ? " checked" : ""} aria-label="Toggle checklist item">` +
        `<span>${mdInline(esc(check[2]))}</span></li>`
      );
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet) {
      flushPara();
      if (list !== "ul") { closeList(); out.push("<ul>"); list = "ul"; }
      out.push(`<li>${mdInline(esc(bullet[1]))}</li>`);
      continue;
    }
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (numbered) {
      flushPara();
      if (list !== "ol") { closeList(); out.push("<ol>"); list = "ol"; }
      out.push(`<li>${mdInline(esc(numbered[1]))}</li>`);
      continue;
    }
    closeList();
    para.push(line);
  }
  flushPara(); closeList();
  return out.join("");
}

// Tick a "- [ ]" line in a task's note: the line in the stored
// text flips, so the note itself stays the source of truth.
async function toggleMdCheckbox(index, lineNo) {
  const task = tasks[index];
  if (!task) return;
  const lines = String(task.description || "").split("\n");
  const line = lines[lineNo];
  if (line === undefined) return;
  const m = line.match(/^(\s*[-*]\s+\[)( |x|X)(\]\s+.*)$/);
  if (!m) return;
  lines[lineNo] = m[1] + (m[2].toLowerCase() === "x" ? " " : "x") + m[3];
  const updated = { ...task, description: lines.join("\n") };
  try { tasks = await invoke("update_task", { index, task: updated }); render(); }
  catch (e) { alert(String(e)); }
}

// Wire the checkboxes inside a rendered note.
function wireMdCheckboxes(container, index) {
  container.querySelectorAll("input[data-md-line]").forEach((box) => {
    box.addEventListener("change", () => toggleMdCheckbox(index, Number(box.dataset.mdLine)));
  });
}

// ---------- Stale tasks ----------
// Open for more than two weeks: a gentle nudge, not an alarm.
// Mirrors stale_days() in task.rs.
function staleDays(task) {
  if (!task || task.done || task.archived || !task.created_at) return null;
  const days = dayNumber(todayStr()) - dayNumber(task.created_at);
  return days > 14 ? days : null;
}

// ---------- Dependencies ----------
// A task can be blocked by other tasks (by stable id). It is
// blocked while any blocker exists and is not done; completing
// (or deleting) the last blocker unblocks it automatically.
function blockerTasks(task) {
  if (!task.blocked_by || !task.blocked_by.length) return [];
  return task.blocked_by
    .map((id) => tasks.find((t) => t.id === id))
    .filter((t) => t && !t.done);
}
function isBlocked(task) {
  return !task.done && blockerTasks(task).length > 0;
}

function buildChips(task) {
  const chips = document.createElement("div");
  chips.className = "chips";
  if (task.due) {
    const due = document.createElement("span");
    const dc = dueClass(task.due, task.done);
    due.className = "chip" + (dc === "overdue" ? " chip-overdue" : dc === "today" ? " chip-today" : dc === "soon" ? " chip-soon" : "");
    due.textContent = dueLabel(task);
    chips.appendChild(due);
  }
  const cat = document.createElement("span");
  cat.className = "chip chip-cat";
  cat.textContent = task.category;
  chips.appendChild(cat);
  const prio = document.createElement("span");
  prio.className = "chip";
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.style.background = priorityHex(task.priority);
  prio.appendChild(dot);
  prio.appendChild(document.createTextNode(task.priority));
  chips.appendChild(prio);
  if (task.estimate_minutes) {
    const est = document.createElement("span");
    est.className = "chip";
    est.textContent = "~" + fmtMinutes(task.estimate_minutes);
    chips.appendChild(est);
  }
  const stale = staleDays(task);
  if (stale) {
    const chip = document.createElement("span");
    chip.className = "chip chip-stale";
    chip.textContent = `sitting ${stale}d`;
    chip.title = `Open since ${fmtDay(task.created_at)} — still needed?`;
    chips.appendChild(chip);
  }
  const blockers = blockerTasks(task);
  if (!task.done && blockers.length) {
    const chip = document.createElement("span");
    chip.className = "chip chip-blocked";
    chip.textContent = "⛔ Blocked by " + blockers.map((t) => t.title).join(", ");
    chip.title = "Finish the blocking task first";
    chips.appendChild(chip);
  }
  // Tag chips: clicking one filters the list to that tag (clicking
  // the active one again clears it). A lighter outline than the
  // category chip, with the '#' prefix.
  for (const tag of task.tags || []) {
    const t = document.createElement("button");
    t.className = "chip chip-tag" + (tagFilter === tag ? " active" : "");
    t.type = "button";
    t.textContent = "#" + tag;
    t.title = tagFilter === tag ? "Clear the tag filter" : `Show only #${tag} tasks`;
    t.setAttribute("aria-label", `Filter by tag ${tag}`);
    t.addEventListener("click", () => {
      tagFilter = tagFilter === tag ? null : tag;
      render();
    });
    chips.appendChild(t);
  }
  if (task.reminder) {
    const rem = document.createElement("span");
    rem.className = "chip";
    rem.textContent = "⏰ " + fmtReminder(task.reminder);
    chips.appendChild(rem);
  }
  if (task.recurrence && task.recurrence !== "None") {
    const rec = document.createElement("span");
    rec.className = "chip";
    rec.textContent = "↻ " + task.recurrence
      + (task.recur_limit ? ` · ${task.recur_count || 1}/${task.recur_limit}` : "");
    chips.appendChild(rec);
  }
  return chips;
}

function taskCard(task, index, opts) {
  // Archive mode: the card as it appears in the Archive view — no
  // checkbox, no dragging, no Start/Template/Focus/Edit; Restore
  // and Delete instead. The body (title, description, chips,
  // sub-tasks) is shared with the normal card.
  const isArchive = !!(opts && opts.archive);
  const card = document.createElement("article");
  card.className = "task-card prio-" + task.priority.toLowerCase() + (task.done ? " done" : "")
    + (selected.has(index) ? " selected" : "")
    + (isBlocked(task) ? " blocked" : "");
  card.draggable = !isArchive;
  card.dataset.index = index;

  // Bulk select: a small box that shows on hover (and stays while
  // anything is selected). Ctrl/Cmd+click the card toggles it too;
  // Shift+click selects the range from the last ticked card.
  if (!isArchive) {
    const selBox = document.createElement("input");
    selBox.type = "checkbox";
    selBox.className = "select-box";
    selBox.checked = selected.has(index);
    selBox.title = "Select for bulk actions (Shift+click for a range)";
    selBox.setAttribute("aria-label", "Select task for bulk actions");
    selBox.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleSelect(index, e.shiftKey);
    });
    card.appendChild(selBox);
    card.addEventListener("click", (e) => {
      if (!(e.ctrlKey || e.metaKey || e.shiftKey)) return;
      if (e.target.closest("button, input, a, textarea, select")) return;
      e.preventDefault();
      toggleSelect(index, e.shiftKey);
    });
  }

  const grip = document.createElement("span");
  grip.className = "grip";
  grip.title = "Drag to reorder";
  grip.textContent = "⠿";
  card.appendChild(grip);

  if (!isArchive) {
    const check = document.createElement("button");
    check.className = "check" + (task.done ? " on" : "");
    check.type = "button";
    check.setAttribute("aria-label", task.done ? "Mark as not done" : "Mark as done");
    check.innerHTML = task.done
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
      : "";
    check.addEventListener("click", async () => {
      // One click = one toggle. While a toggle is in flight the
      // button is dead, so rapid clicks cannot race and toggle the
      // task back and forth (or count the same task twice).
      if (check.disabled) return;
      check.disabled = true;
      try { await toggleTask(index); }
      finally { check.disabled = false; }
    });
    card.appendChild(check);
  }

  const body = document.createElement("div");
  body.className = "task-body";

  const titleRow = document.createElement("div");
  titleRow.className = "task-title-row";
  const title = document.createElement("span");
  title.className = "task-title";
  title.textContent = task.title;
  titleRow.appendChild(title);
  body.appendChild(titleRow);

  // In the Archive view, the completion date is the point of the
  // card: when the task was finished.
  if (isArchive) {
    const doneLine = document.createElement("p");
    doneLine.className = "done-line";
    doneLine.textContent = task.completed_at ? `Done ${fmtDay(task.completed_at)}` : "Done";
    body.appendChild(doneLine);
  }

  if (task.description) {
    // Notes are markdown. A long note starts as a plain-text
    // preview; expanding (or a short note) renders the markdown,
    // checkboxes included.
    const full = task.description;
    const expanded = expandedDesc.has(index) || full.length <= 140;
    const desc = document.createElement("div");
    desc.className = "task-desc md";
    if (expanded) {
      desc.innerHTML = renderMarkdown(full);
      wireMdCheckboxes(desc, index);
    } else {
      desc.textContent = full.slice(0, 140) + "…";
    }
    if (full.length > 140) {
      const link = document.createElement("button");
      link.className = "more-link";
      link.type = "button";
      link.textContent = expandedDesc.has(index) ? "less" : "more";
      link.addEventListener("click", () => {
        if (expandedDesc.has(index)) expandedDesc.delete(index);
        else expandedDesc.add(index);
        render();
      });
      desc.appendChild(link);
    }
    body.appendChild(desc);
  }

  // Attachments: thumbnails for images, chips for the rest.
  const atts = task.attachments || [];
  if (atts.length) {
    const thumbs = document.createElement("div");
    thumbs.className = "task-thumbs";
    const files = document.createElement("div");
    files.className = "task-files";
    for (const att of atts) {
      if (isImageName(att.original_name)) {
        const img = document.createElement("img");
        img.alt = att.original_name;
        img.dataset.stored = att.stored_name;
        img.src = thumbnails[att.stored_name] || "";
        img.addEventListener("click", () => openImagePreview(att));
        thumbs.appendChild(img);
      } else {
        const chip = document.createElement("button");
        chip.className = "file-chip";
        chip.type = "button";
        chip.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg><span></span>`;
        chip.querySelector("span").textContent = att.original_name;
        chip.addEventListener("click", () => openAttachment(att.stored_name));
        files.appendChild(chip);
      }
    }
    if (thumbs.children.length) body.appendChild(thumbs);
    if (files.children.length) body.appendChild(files);
  }

  body.appendChild(buildChips(task));

  // Sub-task progress: "2/3 steps · 67%" + a mini bar + "1 left".
  const subs = task.subtasks || [];
  if (subs.length) {
    const doneCount = subs.filter((s) => s.done).length;
    const pct = Math.round((doneCount / subs.length) * 100);
    const line = document.createElement("div");
    line.className = "sub";
    const a = document.createElement("span");
    a.textContent = `${doneCount}/${subs.length} steps · ${pct}%`;
    line.appendChild(a);
    const bar = document.createElement("span");
    bar.className = "bar";
    const fill = document.createElement("i");
    fill.style.width = pct + "%";
    bar.appendChild(fill);
    line.appendChild(bar);
    const b = document.createElement("span");
    b.textContent = subs.length - doneCount === 0 ? "all done" : `${subs.length - doneCount} left`;
    line.appendChild(b);
    body.appendChild(line);
  }

  // Sub-tasks, tickable from the card, with an inline add, a delete
  // button, and drag to reorder.
  for (let si = 0; si < subs.length; si++) {
    const sub = subs[si];
    const line = document.createElement("label");
    line.className = "subtask-line" + (sub.done ? " done" : "");
    line.draggable = true;
    line.dataset.subIndex = String(si);
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = sub.done;
    box.addEventListener("change", async () => {
      // Same rule as the done checkbox: one click = one toggle, and
      // the box is dead while the toggle is in flight.
      if (box.disabled) return;
      box.disabled = true;
      try { tasks = await invoke("toggle_subtask", { index, subIndex: si }); render(); }
      catch (e) { box.checked = !box.checked; alert(String(e)); }
      finally { box.disabled = false; }
    });
    line.appendChild(box);
    const span = document.createElement("span");
    span.textContent = sub.title;
    line.appendChild(span);
    const del = document.createElement("button");
    del.type = "button";
    del.className = "subtask-del";
    del.textContent = "✕";
    del.title = "Remove this step";
    del.setAttribute("aria-label", "Remove step");
    del.addEventListener("click", async (e) => {
      e.preventDefault();
      try { tasks = await invoke("delete_subtask", { index, subIndex: si }); render(); }
      catch (err) { alert(String(err)); }
    });
    line.appendChild(del);
    line.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/subtask", String(si));
      e.dataTransfer.effectAllowed = "move";
      e.stopPropagation();
    });
    line.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      line.classList.add("drop-target");
    });
    line.addEventListener("dragleave", () => line.classList.remove("drop-target"));
    line.addEventListener("drop", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      line.classList.remove("drop-target");
      const from = Number(e.dataTransfer.getData("text/subtask"));
      if (Number.isNaN(from) || from === si) return;
      const reordered = [...task.subtasks];
      const [moved] = reordered.splice(from, 1);
      reordered.splice(si, 0, moved);
      const updated = { ...task, subtasks: reordered };
      try { tasks = await invoke("update_task", { index, task: updated }); render(); }
      catch (err) { alert(String(err)); }
    });
    body.appendChild(line);
  }
  // Inline add-a-step, right under the steps.
  {
    const addRow = document.createElement("div");
    addRow.className = "subtask-add";
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "+ Add a step...";
    input.setAttribute("aria-label", "Add a step");
    input.addEventListener("keydown", async (e) => {
      if (e.key !== "Enter") return;
      const title = input.value.trim();
      if (!title) return;
      try { tasks = await invoke("add_subtask", { index, title }); render(); }
      catch (err) { alert(String(err)); }
    });
    addRow.appendChild(input);
    body.appendChild(addRow);
  }

  card.appendChild(body);

  // Snooze picker: tomorrow, next week, or a picked date. Hidden
  // until the Snooze button opens it (non-archive cards only).
  const snoozePicker = document.createElement("div");
  snoozePicker.className = "snooze-picker";
  snoozePicker.hidden = true;
  if (!isArchive) {
    const sLbl = document.createElement("span");
    sLbl.className = "snooze-lbl";
    sLbl.textContent = "Snooze to:";
    snoozePicker.appendChild(sLbl);
    const sTomorrow = document.createElement("button");
    sTomorrow.className = "status-btn";
    sTomorrow.type = "button";
    sTomorrow.textContent = "Tomorrow";
    sTomorrow.addEventListener("click", async () => { await snoozeTask(index, dateOffset(1)); });
    snoozePicker.appendChild(sTomorrow);
    const sWeek = document.createElement("button");
    sWeek.className = "status-btn";
    sWeek.type = "button";
    sWeek.textContent = "Next week";
    sWeek.addEventListener("click", async () => { await snoozeTask(index, dateOffset(7)); });
    snoozePicker.appendChild(sWeek);
    const sDate = document.createElement("input");
    sDate.className = "field-input";
    sDate.type = "date";
    sDate.setAttribute("aria-label", "Snooze to a date");
    snoozePicker.appendChild(sDate);
    const sSet = document.createElement("button");
    sSet.className = "status-btn";
    sSet.type = "button";
    sSet.textContent = "Set";
    sSet.addEventListener("click", async () => {
      if (!sDate.value) return;
      await snoozeTask(index, sDate.value);
    });
    snoozePicker.appendChild(sSet);
    card.appendChild(snoozePicker);
  }

  const actions = document.createElement("div");
  actions.className = "task-actions";
  if (isArchive) {
    // Restore: back to the Completed list, done, with the
    // completion date it had. Delete: permanent, with the usual
    // confirm dialog.
    const restoreBtn = document.createElement("button");
    restoreBtn.className = "status-btn";
    restoreBtn.type = "button";
    restoreBtn.textContent = "Restore";
    restoreBtn.title = "Bring this task back to the Completed list";
    restoreBtn.setAttribute("aria-label", "Restore task");
    restoreBtn.addEventListener("click", async () => { await restoreTask(index); });
    actions.appendChild(restoreBtn);
  } else {
    // Start / Stop: set the task doing (or back to to do) without
    // dragging. A done task has no Start button — it cannot be doing.
    if (!task.done) {
      const startBtn = document.createElement("button");
      startBtn.className = "status-btn" + (task.doing ? " on" : "");
      startBtn.type = "button";
      startBtn.textContent = task.doing ? "Stop" : "Start";
      startBtn.title = task.doing ? "Stop working on this task" : "Start working on this task";
      startBtn.setAttribute("aria-label", task.doing ? "Stop working on this task" : "Start working on this task");
      startBtn.addEventListener("click", async () => {
        await setTaskStatus(index, false, !task.doing);
      });
      actions.appendChild(startBtn);
    }
    // Time tracking: start or stop the timer on this task. The
    // button shows the tracked time so far and ticks while running.
    const timerBtn = document.createElement("button");
    timerBtn.className = "status-btn timer-btn" + (task.tracking_since ? " on" : "");
    timerBtn.type = "button";
    timerBtn.dataset.timerIndex = String(index);
    timerBtn.dataset.running = task.tracking_since ? "1" : "0";
    timerBtn.textContent = timerLabel(task);
    timerBtn.title = task.tracking_since ? "Stop the timer" : "Start the timer";
    timerBtn.setAttribute("aria-label", task.tracking_since ? "Stop the timer" : "Start the timer");
    timerBtn.addEventListener("click", async () => { await toggleTimer(index); });
    actions.appendChild(timerBtn);
    // Snooze: open the picker under the card (tomorrow, next week,
    // or a date). A done task has nothing to snooze.
    if (!task.done) {
      const snoozeBtn = document.createElement("button");
      snoozeBtn.className = "status-btn";
      snoozeBtn.type = "button";
      snoozeBtn.textContent = "Snooze";
      snoozeBtn.title = "Push the due date later";
      snoozeBtn.setAttribute("aria-label", "Snooze task");
      snoozeBtn.addEventListener("click", () => {
        snoozePicker.hidden = !snoozePicker.hidden;
        if (!snoozePicker.hidden) snoozePicker.querySelector("input").focus();
      });
      actions.appendChild(snoozeBtn);
    }
    // Save as template: keep this task's shape so it can be created
    // again. The Templates menu opens afterwards, showing the saved
    // template in the list.
    const tplBtn = document.createElement("button");
    tplBtn.className = "status-btn";
    tplBtn.type = "button";
    tplBtn.textContent = "Template";
    tplBtn.title = "Save this task as a template";
    tplBtn.setAttribute("aria-label", "Save this task as a template");
    tplBtn.addEventListener("click", async () => {
      if (await saveTaskAsTemplate(task)) {
        renderTemplateMenu();
        $("template-menu").hidden = false;
      }
    });
    actions.appendChild(tplBtn);
    // Archive: only a done task can be filed away. No confirmation —
    // archiving is reversible with Restore.
    if (task.done) {
      const archBtn = document.createElement("button");
      archBtn.className = "status-btn";
      archBtn.type = "button";
      archBtn.textContent = "Archive";
      archBtn.title = "Move this task to the Archive";
      archBtn.setAttribute("aria-label", "Archive task");
      archBtn.addEventListener("click", async () => { await archiveTask(index); });
      actions.appendChild(archBtn);
    }
    const focusBtn = document.createElement("button");
    focusBtn.className = "status-btn focus-action";
    focusBtn.type = "button";
    focusBtn.title = "Focus on this task";
    focusBtn.setAttribute("aria-label", "Focus on this task");
    focusBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> Focus';
    focusBtn.addEventListener("click", () => openFocus(index));
    actions.appendChild(focusBtn);
    const editBtn = document.createElement("button");
    editBtn.className = "icon-btn";
    editBtn.type = "button";
    editBtn.title = "Edit";
    editBtn.setAttribute("aria-label", "Edit task");
    editBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
    editBtn.addEventListener("click", () => openEdit(index));
    actions.appendChild(editBtn);
  }
  const delBtn = document.createElement("button");
  delBtn.className = "icon-btn danger";
  delBtn.type = "button";
  delBtn.title = "Delete";
  delBtn.setAttribute("aria-label", "Delete task");
  delBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
  delBtn.addEventListener("click", () => askDelete(index));
  actions.appendChild(delBtn);
  card.appendChild(actions);

  // Drag-to-reorder, only when the drag starts on the grip, and only
  // within the same group (a card cannot be dropped into another group).
  // Archived cards are not draggable: the Archive view has no order.
  if (!isArchive) {
    card.addEventListener("dragstart", (e) => {
      if (!e.target.closest(".grip")) { e.preventDefault(); return; }
      e.dataTransfer.setData("text/plain", String(index));
      e.dataTransfer.effectAllowed = "move";
      card.classList.add("dragging");
      draggedCard = card;
      draggedGroup = card.closest(".cards, .task-list");
    });
    card.addEventListener("dragend", () => {
      card.classList.remove("dragging");
      draggedCard = null;
      draggedGroup = null;
    });
    card.addEventListener("dragover", (e) => {
      // A sub-task drag is not a card drag — leave it to the step lines.
      if (e.dataTransfer.types.includes("text/subtask")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      card.classList.add("drop-target");
    });
    card.addEventListener("dragleave", () => card.classList.remove("drop-target"));
    card.addEventListener("drop", async (e) => {
      if (e.dataTransfer.types.includes("text/subtask")) return;
      e.preventDefault();
      card.classList.remove("drop-target");
      const from = Number(e.dataTransfer.getData("text/plain"));
      const to = index;
      if (Number.isNaN(from) || from === to) return;
      if (draggedGroup !== card.closest(".cards, .task-list")) {
        // A drop into a different column of the board changes the
        // task's status. Drops between groups in the list views are
        // still ignored — a card cannot move between groups there.
        const targetCol = card.closest(".board-col");
        const sourceCol = draggedGroup ? draggedGroup.closest(".board-col") : null;
        if (!targetCol || !sourceCol) return;
        await setTaskStatus(from, targetCol.dataset.status === "done", targetCol.dataset.status === "doing");
        return;
      }
      try {
        tasks = await invoke("move_task", { from, to });
        clearSelection();
        sortMode = "Manual";
        render();
      } catch (err) { alert(String(err)); }
    });
  }

  return card;
}

function isImageName(name) {
  const n = (name || "").toLowerCase();
  return n.endsWith(".png") || n.endsWith(".jpg") || n.endsWith(".jpeg") ||
    n.endsWith(".gif") || n.endsWith(".webp") || n.endsWith(".bmp");
}

async function loadThumbnails(list) {
  for (const { task } of list) {
    for (const att of task.attachments || []) {
      if (isImageName(att.original_name) && !thumbnails[att.stored_name]) {
        try {
          const data = await invoke("attachment_thumbnail", { storedName: att.stored_name });
          thumbnails[att.stored_name] = data;
          const img = document.querySelector(`img[data-stored="${CSS.escape(att.stored_name)}"]`);
          if (img) img.src = data;
        } catch (_) { /* not an image after all — leave the chip out */ }
      }
    }
  }
}

async function openAttachment(storedName) {
  try { await invoke("open_attachment", { storedName }); }
  catch (e) { alert(String(e)); }
}

// A photo preview, inside the app: the full image, not the small
// thumbnail on the card. "Open original" still hands the file to the
// system viewer for the full-resolution view.
let previewAttachment = null; // stored_name of the photo being previewed
async function openImagePreview(att) {
  try {
    const data = await invoke("attachment_image", { storedName: att.stored_name });
    previewAttachment = att.stored_name;
    $("image-preview-img").src = data;
    $("image-preview-img").alt = att.original_name;
    $("image-preview-name").textContent = att.original_name;
    $("image-preview-backdrop").hidden = false;
  } catch (e) { alert(String(e)); }
}
function closeImagePreview() {
  $("image-preview-backdrop").hidden = true;
  $("image-preview-img").src = "";
  previewAttachment = null;
}

// ---------- Focus view + Pomodoro timer ----------
// A full-screen view for one task with a real Pomodoro timer: 25-minute
// work sessions, 5-minute breaks, 4 sessions per round. Exiting focus
// pauses the timer (remaining time, session and phase stay in memory);
// re-entering the same task resumes it paused; a different task resets
// it to session 1, 25:00, paused.
function pomoReset() {
  pomo = {
    phase: "work", session: 1,
    lengthMs: POMO_WORK_MS, remainingMs: POMO_WORK_MS,
    endAt: null, running: false, note: "", taskIndex: null,
  };
}
function pomoRemainingMs() {
  if (!pomo) return 0;
  if (pomo.running && pomo.endAt !== null) return Math.max(0, pomo.endAt - Date.now());
  return pomo.remainingMs;
}
function fmtMs(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
function updateTimerDisplay() {
  if (!pomo) return;
  const remaining = pomoRemainingMs();
  const done = pomo.phase === "done";
  const num = $("timer-num"), lbl = $("timer-lbl"), arc = $("timer-arc");
  if (done) {
    num.textContent = "Done";
    lbl.textContent = "round complete";
    arc.style.strokeDashoffset = String(POMO_RING_C);
    $("focus-eyebrow").textContent = "ALL 4 SESSIONS DONE";
  } else {
    num.textContent = fmtMs(remaining);
    lbl.textContent = pomo.phase === "break" ? "break — breathe" : "left in this session";
    const frac = pomo.lengthMs > 0
      ? Math.min(1, Math.max(0, remaining / pomo.lengthMs))
      : 0;
    arc.style.strokeDashoffset = String(POMO_RING_C * (1 - frac));
    $("focus-eyebrow").textContent = pomo.phase === "break"
      ? `BREAK · POMODORO ${pomo.session} OF ${POMO_ROUNDS} DONE`
      : `FOCUS · POMODORO ${pomo.session} OF ${POMO_ROUNDS}`;
  }
  const pauseBtn = $("timer-pause");
  pauseBtn.disabled = done;
  pauseBtn.textContent = pomo.running ? "❚❚ Pause" : "▶ Resume";
  $("timer-add").disabled = done;
  const skipBtn = $("timer-skip");
  skipBtn.disabled = done || pomo.phase !== "break";
  skipBtn.title = pomo.phase === "break" ? "" : "Only during a break";
  $("timer-restart").hidden = !done;
  const note = $("timer-note");
  if (pomo.note) {
    note.hidden = false;
    note.textContent = pomo.note;
  } else {
    note.hidden = true;
  }
  $("focus-timer-svg").setAttribute("aria-label", done
    ? "Pomodoro round complete"
    : `${fmtMs(remaining)} left in this session`);
}
// One tick (every 250 ms): refresh the display, and move to the next
// phase when the current session runs out.
function pomoTick() {
  if (!pomo || !pomo.running) return;
  if (pomoRemainingMs() > 0) { updateTimerDisplay(); return; }
  if (pomo.phase === "work") {
    // A work session ran to the end — that is one finished Focus
    // session for today, counted in the sidebar.
    recordFocusSession(Math.round(pomo.lengthMs / 60000));
    if (pomo.session >= POMO_ROUNDS) {
      pomo.phase = "done";
      pomo.running = false;
      pomo.endAt = null;
      pomo.remainingMs = 0;
      pomo.note = "Round complete — nice work.";
    } else {
      pomo.phase = "break";
      pomo.lengthMs = POMO_BREAK_MS;
      pomo.remainingMs = POMO_BREAK_MS;
      pomo.endAt = Date.now() + POMO_BREAK_MS;
      pomo.running = true;
      pomo.note = "Session done — take a 5-minute break.";
    }
  } else {
    pomo.session += 1;
    pomo.phase = "work";
    pomo.lengthMs = POMO_WORK_MS;
    pomo.remainingMs = POMO_WORK_MS;
    pomo.endAt = Date.now() + POMO_WORK_MS;
    pomo.running = true;
    pomo.note = "Break over — back to it.";
  }
  updateTimerDisplay();
}
function pomoPause() {
  if (!pomo || pomo.phase === "done" || !pomo.running) return;
  pomo.remainingMs = pomoRemainingMs();
  pomo.endAt = null;
  pomo.running = false;
  updateTimerDisplay();
}
function pomoResume() {
  if (!pomo || pomo.phase === "done" || pomo.running) return;
  pomo.endAt = Date.now() + pomo.remainingMs;
  pomo.running = true;
  updateTimerDisplay();
}
function pomoToggle() {
  if (!pomo) return;
  if (pomo.running) pomoPause();
  else pomoResume();
}
function pomoAddFive() {
  if (!pomo || pomo.phase === "done") return;
  if (pomo.running) {
    pomo.endAt += POMO_ADD_MS;
    pomo.remainingMs = pomo.endAt - Date.now();
  } else {
    pomo.remainingMs += POMO_ADD_MS;
  }
  updateTimerDisplay();
}
function pomoSkipBreak() {
  if (!pomo || pomo.phase !== "break") return;
  pomo.session += 1;
  pomo.phase = "work";
  pomo.lengthMs = POMO_WORK_MS;
  pomo.remainingMs = POMO_WORK_MS;
  pomo.endAt = pomo.running ? Date.now() + POMO_WORK_MS : null;
  pomo.note = "Break over — back to it.";
  updateTimerDisplay();
}
function pomoRestartRound() {
  pomoReset();
  updateTimerDisplay();
}

function openFocus(index) {
  if (!tasks[index]) return;
  viewBeforeFocus = view;
  if (!pomo || pomo.taskIndex !== index) pomoReset();
  pomo.taskIndex = index;
  focusIndex = index;
  $("app").classList.add("focusing");
  $("view-focus").hidden = false;
  renderFocus();
  window.scrollTo(0, 0);
}
function closeFocus() {
  pomoPause(); // keep remaining time, session and phase for re-entry
  focusIndex = null;
  $("app").classList.remove("focusing");
  $("view-focus").hidden = true;
  render();
}
function renderFocus() {
  const task = tasks[focusIndex];
  if (!task) { closeFocus(); return; }
  const box = $("focus-task");
  box.innerHTML = "";
  const h = document.createElement("h1");
  h.textContent = task.title;
  box.appendChild(h);
  if (task.description) {
    const p = document.createElement("div");
    p.className = "md";
    p.innerHTML = renderMarkdown(task.description);
    wireMdCheckboxes(p, focusIndex);
    box.appendChild(p);
  }
  const chips = buildChips(task);
  if (chips.children.length) box.appendChild(chips);
  const subs = task.subtasks || [];
  if (subs.length) {
    const doneCount = subs.filter((s) => s.done).length;
    const pct = Math.round((doneCount / subs.length) * 100);
    const prog = document.createElement("p");
    prog.className = "focus-steps-prog";
    prog.textContent = `${doneCount}/${subs.length} steps · ${pct}%`;
    box.appendChild(prog);
    const ul = document.createElement("ul");
    ul.className = "steps";
    subs.forEach((sub, si) => {
      const li = document.createElement("li");
      li.className = sub.done ? "done" : "";
      const b = document.createElement("button");
      b.className = "box" + (sub.done ? " on" : "");
      b.type = "button";
      b.textContent = sub.done ? "✓" : "";
      b.setAttribute("aria-label", sub.done ? "Mark step as not done" : "Mark step as done");
      b.addEventListener("click", async () => {
        try { tasks = await invoke("toggle_subtask", { index: focusIndex, subIndex: si }); render(); }
        catch (e) { alert(String(e)); }
      });
      li.appendChild(b);
      const span = document.createElement("span");
      span.className = "t";
      span.textContent = sub.title;
      li.appendChild(span);
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }
  const doneBtn = document.createElement("button");
  doneBtn.className = "done-btn";
  doneBtn.type = "button";
  doneBtn.textContent = task.done ? "✓ Mark not done" : "✓ Mark done";
  doneBtn.addEventListener("click", async () => {
    if (await toggleTask(focusIndex, false)) {
      pomo = null; // marking the focused task done stops and resets the timer
      closeFocus();
    }
  });
  box.appendChild(doneBtn);
  const next = nextUp(focusIndex);
  $("focus-next").innerHTML = next
    ? `Next up: <b>${esc(next.task.title)}</b>`
    : "Nothing next — you're clear.";
  updateTimerDisplay();
}

// ---------- Add form ----------
function renderPendingAttachments() {
  const box = $("pending-attachments");
  box.innerHTML = "";
  box.hidden = pendingAttachments.length === 0;
  for (let i = 0; i < pendingAttachments.length; i++) {
    const chip = document.createElement("span");
    chip.className = "pending-chip";
    chip.textContent = pendingAttachments[i].name;
    const x = document.createElement("button");
    x.type = "button";
    x.textContent = "×";
    x.setAttribute("aria-label", "Remove attachment");
    x.addEventListener("click", () => {
      pendingAttachments.splice(i, 1);
      renderPendingAttachments();
    });
    chip.appendChild(x);
    box.appendChild(chip);
  }
}

// --- quick-add parser (pure; also used by the node test harness) ---
// Pulls date/time words out of typed text: "Call mom tomorrow 9am"
// becomes { title: "Call mom", due: "2026-12-02",
// reminder: "2026-12-02 09:00", priority: null, tags: [],
// category: null }.
// "#word" tokens become tags: "Buy milk #groceries tomorrow" gives
// tags ["groceries"] and the token is stripped from the title.
// "@word" becomes the category (list): "Gym @personal" files the
// task under Personal. When the word matches a known list (the
// caller passes them in), that list's exact spelling is used;
// otherwise the word is capitalised as typed. The '@' must start
// the word, so "bob@example.com" is never a category.
// English and French both work: tomorrow/demain, après-demain,
// in 3 days/dans 3 jours, in 2 weeks/dans 2 semaines, next week/
// semaine prochaine, friday/vendredi prochain, 9am/9h/14h30,
// morning/matin, evening/soir, ce soir, aujourd'hui.
// Pure: no DOM, no Tauri. "Today" is the local date at call time.
// Rules: matching is case-insensitive and word-boundary aware, so
// "tomorrow" inside "tomorrowland" never matches and "may" only
// matches as a month next to a day number ("may 5"); the FIRST date
// in the text wins; a time with no date means today; a time sets the
// reminder to that time on the parsed date; if stripping leaves the
// title empty, the whole text is the title and the date is ignored
// (never drop a task, never error).
function parseQuickAdd(text, knownCategories) {
  const original = (text || "").trim();
  if (!original) return { title: "", due: "", reminder: "", priority: null, tags: [], category: null };
  const lower = original.toLowerCase();

  // --- local date helpers ---
  const pad2 = (n) => String(n).padStart(2, "0");
  const fmtDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const addDays = (d, n) => { const c = new Date(d); c.setDate(c.getDate() + n); return c; };
  const isRealDate = (y, m, day) => {
    if (m < 1 || m > 12 || day < 1 || day > 31) return false;
    const d = new Date(y, m - 1, day);
    return d.getFullYear() === y && d.getMonth() === m - 1 && d.getDate() === day;
  };
  const nextMonthDate = (d) => {
    const ty = d.getFullYear() + Math.floor((d.getMonth() + 1) / 12);
    const tm = (d.getMonth() + 1) % 12;
    const last = new Date(ty, tm + 1, 0).getDate();
    return new Date(ty, tm, Math.min(d.getDate(), last));
  };
  const nextWeekdayDate = (d, target) => {
    let diff = (target - d.getDay() + 7) % 7;
    if (diff === 0) diff = 7; // today IS that weekday -> next week
    return addDays(d, diff);
  };

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // Month names: English and French, short and full, with and
  // without accents. A month only ever matches next to a day number.
  const MONTHS = {
    jan: 0, january: 0, janv: 0, janvier: 0,
    feb: 1, february: 1, "févr": 1, fevr: 1, "février": 1, fevrier: 1,
    mar: 2, march: 2, mars: 2,
    apr: 3, april: 3, avr: 3, avril: 3,
    may: 4, mai: 4,
    jun: 5, june: 5, juin: 5,
    jul: 6, july: 6, juil: 6, juillet: 6,
    aug: 7, august: 7, "août": 7, aout: 7,
    sep: 8, sept: 8, september: 8, septembre: 8,
    oct: 9, october: 9, octobre: 9,
    nov: 10, november: 10, novembre: 10,
    dec: 11, december: 11, "déc": 11, "décembre": 11, decembre: 11,
  };
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const monthAlt = Object.keys(MONTHS)
    .sort((a, b) => b.length - a.length)
    .map(escRe)
    .join("|");
  const WEEKDAYS = {
    sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
    dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6,
  };
  const weekdayAlt = Object.keys(WEEKDAYS)
    .sort((a, b) => b.length - a.length)
    .join("|");
  const TIME_OF_DAY = {
    morning: [9, 0], afternoon: [14, 0], evening: [18, 0], night: [21, 0],
    matin: [9, 0], midi: [12, 0], "après-midi": [14, 0], "apres-midi": [14, 0],
    soir: [18, 0], nuit: [21, 0],
  };

  // --- collect date candidates (first in the text wins) ---
  const dateCands = [];
  const pushDate = (date, start, end) => { if (date) dateCands.push({ date, start, end }); };
  let m;
  const isoRe = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  while ((m = isoRe.exec(lower))) {
    const y = +m[1], mo = +m[2], d = +m[3];
    if (isRealDate(y, mo, d)) pushDate(new Date(y, mo - 1, d), m.index, m.index + m[0].length);
  }
  const slashRe = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;
  while ((m = slashRe.exec(lower))) {
    const d = +m[1], mo = +m[2];
    let y = today.getFullYear();
    if (m[3]) { y = +m[3]; if (m[3].length === 2) y += 2000; }
    if (isRealDate(y, mo, d)) pushDate(new Date(y, mo - 1, d), m.index, m.index + m[0].length);
  }
  const dayMonthRe = new RegExp(`\\b(\\d{1,2})\\s+(${monthAlt})(?:\\s*,?\\s*(\\d{4}))?\\b`, "g");
  while ((m = dayMonthRe.exec(lower))) {
    const d = +m[1], mo = MONTHS[m[2]];
    const y = m[3] ? +m[3] : today.getFullYear();
    if (isRealDate(y, mo + 1, d)) pushDate(new Date(y, mo, d), m.index, m.index + m[0].length);
  }
  const monthDayRe = new RegExp(`\\b(${monthAlt})\\s+(\\d{1,2})(?:\\s*,?\\s*(\\d{4}))?\\b`, "g");
  while ((m = monthDayRe.exec(lower))) {
    const mo = MONTHS[m[1]], d = +m[2];
    const y = m[3] ? +m[3] : today.getFullYear();
    if (isRealDate(y, mo + 1, d)) pushDate(new Date(y, mo, d), m.index, m.index + m[0].length);
  }
  const relRes = [
    [/\bnext\s+week\b/g, () => addDays(today, 7)],
    [/\bnext\s+month\b/g, () => nextMonthDate(today)],
    [/\bin\s+(\d{1,2})\s+days?\b/g, (mm) => addDays(today, +mm[1])],
    [/\bin\s+(\d{1,2})\s+weeks?\b/g, (mm) => addDays(today, +mm[1] * 7)],
    [/\bin\s+a\s+week\b/g, () => addDays(today, 7)],
    [/\btomorrow\b/g, () => addDays(today, 1)],
    // "après-demain" starts before the "demain" inside it, so it
    // wins the first-in-text race and means +2, not +1.
    [/\bapr[eè]s-demain\b/g, () => addDays(today, 2)],
    [/\bdemain\b/g, () => addDays(today, 1)],
    [/\bdans\s+(\d{1,2})\s+jours?\b/g, (mm) => addDays(today, +mm[1])],
    [/\bdans\s+(\d{1,2})\s+semaines?\b/g, (mm) => addDays(today, +mm[1] * 7)],
    [/\bdans\s+une\s+semaine\b/g, () => addDays(today, 7)],
    [/\bsemaine\s+prochaine\b/g, () => addDays(today, 7)],
    [/\bmois\s+prochain\b/g, () => nextMonthDate(today)],
    [/\btoday\b/g, () => today],
    [/\btonight\b/g, () => today],
    [/\baujourd['\u2019]?hui\b/g, () => today],
  ];
  for (const [re, fn] of relRes) {
    while ((m = re.exec(lower))) pushDate(fn(m), m.index, m.index + m[0].length);
  }
  // A weekday, optionally with French "prochain" after it
  // ("vendredi prochain") or before it ("prochain vendredi") — the
  // whole phrase is stripped from the title either way.
  const weekdayRe = new RegExp(`\\b(${weekdayAlt})(\\s+prochain)?\\b`, "g");
  while ((m = weekdayRe.exec(lower))) {
    pushDate(nextWeekdayDate(today, WEEKDAYS[m[1]]), m.index, m.index + m[0].length);
  }
  const prochainWeekdayRe = new RegExp(`\\bprochain\\s+(${weekdayAlt})\\b`, "g");
  while ((m = prochainWeekdayRe.exec(lower))) {
    pushDate(nextWeekdayDate(today, WEEKDAYS[m[1]]), m.index, m.index + m[0].length);
  }
  dateCands.sort((a, b) => a.start - b.start);
  const chosenDate = dateCands[0] || null;

  // --- collect time candidates (first in the text wins) ---
  const timeCands = [];
  const pushTime = (h, mm, start, end) => {
    if (h >= 0 && h <= 23 && mm >= 0 && mm <= 59) timeCands.push({ h, m: mm, start, end });
  };
  const to12 = (h, ap) => (ap === "am" ? (h === 12 ? 0 : h) : (h === 12 ? 12 : h + 12));
  const colonRe = /\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/g;
  while ((m = colonRe.exec(lower))) {
    const h = +m[1], mm = +m[2], ap = m[3];
    if (ap) { if (h >= 1 && h <= 12) pushTime(to12(h, ap), mm, m.index, m.index + m[0].length); }
    else pushTime(h, mm, m.index, m.index + m[0].length);
  }
  const hRe = /\b(\d{1,2})h(\d{2})?\b/g;
  while ((m = hRe.exec(lower))) {
    pushTime(+m[1], m[2] ? +m[2] : 0, m.index, m.index + m[0].length);
  }
  const ampmRe = /\b(\d{1,2})\s*(am|pm)\b/g;
  while ((m = ampmRe.exec(lower))) {
    const h = +m[1];
    if (h >= 1 && h <= 12) pushTime(to12(h, m[2]), 0, m.index, m.index + m[0].length);
  }
  // Time of day, English and French, with an optional "this" /
  // "ce" / "cet" in front ("this evening", "ce soir") — the prefix
  // is part of the match so it leaves the title too. The lookahead
  // keeps "matin" from matching inside "matinée" (é is not a word
  // character for \b, so a plain boundary would let it through).
  const todRe = /\b(?:(?:this|ce|cet)\s+)?(morning|afternoon|evening|night|matin|midi|après-midi|apres-midi|soir|nuit)(?!\p{L})/gu;
  while ((m = todRe.exec(lower))) {
    const [h, mm] = TIME_OF_DAY[m[1]];
    pushTime(h, mm, m.index, m.index + m[0].length);
  }
  timeCands.sort((a, b) => a.start - b.start);
  const chosenTime = timeCands[0] || null;

  // --- priority word (first wins) ---
  const prioRe = /\b(urgent|important|low|later)\b/g;
  let chosenPrio = null;
  if ((m = prioRe.exec(lower))) {
    chosenPrio = {
      value: m[1] === "urgent" || m[1] === "important" ? "High" : "Low",
      start: m.index,
      end: m.index + m[0].length,
    };
  }

  // --- #tags ("#groceries") ---
  // The '#' must start the word (start of text or after a space), so
  // "item#2" is not a tag. Every token is taken, not just the first.
  const tagRe = /(^|\s)#([\p{L}\p{N}_-]+)/gu;
  const tagCands = [];
  while ((m = tagRe.exec(lower))) {
    tagCands.push({
      tag: normalizeTag(m[2]),
      start: m.index + m[1].length,
      end: m.index + m[0].length,
    });
  }

  // --- @category ("@personal") ---
  // Like tags, the '@' must start the word, so an email address is
  // never a category. The first token wins. A known list keeps its
  // exact spelling ("@personal" -> "Personal"); a new word is
  // capitalised as typed ("@gym" -> "Gym").
  const catRe = /(^|\s)@([\p{L}\p{N}_-]+)/u;
  let chosenCat = null;
  if ((m = catRe.exec(lower))) {
    const word = original.slice(m.index + m[1].length + 1, m.index + m[0].length);
    const known = (knownCategories || []).find(
      (c) => c && c.toLowerCase() === word.toLowerCase()
    );
    chosenCat = {
      value: known || word.charAt(0).toUpperCase() + word.slice(1),
      start: m.index + m[1].length,
      end: m.index + m[0].length,
    };
  }

  // --- build the result ---
  let dueDate = chosenDate ? chosenDate.date : null;
  if (!dueDate && chosenTime) dueDate = today; // a time with no date means today
  const due = dueDate ? fmtDate(dueDate) : "";
  const reminder = chosenTime
    ? `${fmtDate(dueDate)} ${pad2(chosenTime.h)}:${pad2(chosenTime.m)}`
    : "";
  const priority = chosenPrio ? chosenPrio.value : null;
  const tags = normalizeTags(tagCands.map((c) => c.tag));
  const category = chosenCat ? chosenCat.value : null;

  // --- strip the matched words from the title ---
  const spans = [];
  if (chosenDate) {
    // Also strip a "this"/"next" directly before the date
    // ("this Friday", "next Friday").
    let start = chosenDate.start;
    const before = lower.slice(0, start).replace(/\s+$/, "");
    const w = before.match(/\b(this|next)$/);
    if (w) start = before.length - w[1].length;
    spans.push([start, chosenDate.end]);
  }
  if (chosenTime) {
    // Also strip an "at" / "à" directly before the time
    // ("at 9am", "à 14h30").
    let start = chosenTime.start;
    const before = lower.slice(0, start).replace(/\s+$/, "");
    const w = before.match(/(?:^|\s)(at|à)$/);
    if (w) start = before.length - w[1].length;
    spans.push([start, chosenTime.end]);
  }
  if (chosenPrio) spans.push([chosenPrio.start, chosenPrio.end]);
  if (chosenCat) spans.push([chosenCat.start, chosenCat.end]);
  for (const c of tagCands) spans.push([c.start, c.end]);
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const kept = [];
  for (const s of spans) {
    if (kept.length && s[0] < kept[kept.length - 1][1]) continue; // overlaps the previous span
    kept.push(s);
  }
  let title = "";
  let pos = 0;
  for (const [s, e] of kept) { title += original.slice(pos, s); pos = e; }
  title += original.slice(pos);
  title = title
    .replace(/\s+/g, " ")
    .replace(/,\s*,/g, ",")
    .replace(/^[\s,.]+/, "")
    .replace(/[\s,.]+$/, "");
  if (!title) return { title: original, due: "", reminder: "", priority: null, tags: [], category: null };
  return { title, due, reminder, priority, tags, category };
}
// --- end quick-add parser ---

// The lists a quick-add "@word" can match: the built-ins, the
// default list, and every list already on a task.
function knownCategories() {
  return [...new Set([
    "Work", "Personal", "Other", settings.default_category,
    ...tasks.map((t) => t.category),
  ])].filter(Boolean);
}

// A short label for a due date in the quick-add preview.
function quickDueLabel(due) {
  if (!due) return "";
  if (due === todayStr()) return "today";
  if (due === dateOffset(1)) return "tomorrow";
  return fmtDay(due);
}

// The live hint under the add bar: what the quick-add parser
// understood ("→ Due tomorrow · Reminder 09:00 · #groceries"). Only
// shown when the parser found a date, a time, a priority word or a tag.
function updateQuickPreview() {
  const el = $("quick-preview");
  if (!el) return;
  const parsed = parseQuickAdd($("new-title").value, knownCategories());
  const parts = [];
  if (parsed.due) parts.push("Due " + quickDueLabel(parsed.due));
  if (parsed.reminder) parts.push("Reminder " + parsed.reminder.slice(11));
  if (parsed.priority) parts.push(parsed.priority + " priority");
  if (parsed.category) parts.push("List: " + parsed.category);
  if (parsed.tags && parsed.tags.length) parts.push(parsed.tags.map((t) => "#" + t).join(" "));
  if (!parts.length) { el.hidden = true; el.textContent = ""; return; }
  el.hidden = false;
  el.textContent = "→ " + parts.join(" · ");
}

async function submitAdd(e) {
  e.preventDefault();
  const rawTitle = $("new-title").value;
  const parsed = parseQuickAdd(rawTitle, knownCategories());
  // An "@list" typed in the add bar is a deliberate choice, so it
  // wins over the Category select (the preview shows it).
  const category = parsed.category || ($("new-category").value === "__custom"
    ? $("new-custom-category").value
    : $("new-category").value);
  const estVal = $("new-estimate").value;
  // Hand-set values win over parsed words: the Due/Reminder fields
  // hold the user's deliberate choice (set in Details or with a
  // quick button). The title still gets the date words stripped.
  const handDue = $("new-due").value.trim();
  const handReminder = $("new-reminder").value.trim();
  // Same for tags: the Details field wins; when it is empty, the
  // #tags from the add bar are used.
  const handTags = $("new-tags").value.trim();
  const tags = handTags ? parseTagsField(handTags) : (parsed.tags || []);
  const input = {
    title: parsed.title,
    due: handDue || parsed.due,
    priority: parsed.priority || $("new-priority").value,
    category,
    description: $("new-description").value,
    reminder: handReminder ? pickerToSpace(handReminder) : parsed.reminder,
    recurrence: $("new-recurrence").value,
    recurFromCompletion: $("new-recur-from-completion").checked,
    recurSkipMissed: $("new-recur-skip-missed").checked,
    recurEnd: $("new-recur-end").value.trim(),
    recurLimit: $("new-recur-limit").value.trim() === ""
      ? null : Number($("new-recur-limit").value),
    // The select holds "" for "No estimate"; the backend takes null.
    estimateMinutes: estVal === "" ? null : Number(estVal),
    tags,
    attachSources: pendingAttachments.map((a) => a.path),
  };
  try {
    tasks = await invoke("add_task", { input });
    // Clear the form for the next task.
    $("new-title").value = "";
    $("new-description").value = "";
    $("new-due").value = "";
    $("new-reminder").value = "";
    $("new-recur-from-completion").checked = false;
    $("new-recur-skip-missed").checked = false;
    $("new-recur-end").value = "";
    $("new-recur-limit").value = "";
    syncRecurOptions("new");
    $("new-estimate").value = "";
    $("new-tags").value = "";
    $("new-custom-category").value = "";
    pendingAttachments = [];
    renderPendingAttachments();
    showError($("add-error"), null);
    showError($("add-date-error"), null);
    updateQuickPreview();
    $("new-title").focus();
    render();
  } catch (err) {
    const msg = String(err);
    // Show it where it can be seen: the always-visible error line.
    showError($("add-error"), msg);
  }
}

// ---------- Delete (with confirm when the setting says so) ----------
let pendingDeleteIndex = null;
function askDelete(index) {
  if (!tasks[index]) return;
  if (!settings.confirm_delete) { doDelete(index); return; }
  pendingDeleteIndex = index;
  $("confirm-text").textContent = `Delete "${tasks[index].title}"?`;
  $("confirm-dialog").showModal();
}
async function doDelete(index) {
  if (!tasks[index]) return;
  const title = tasks[index].title;
  // A copy of the task, so undo can put it back where it was —
  // same index, subtasks, attachments and all.
  pushUndo({ kind: "delete", index, snapshot: JSON.parse(JSON.stringify(tasks[index])), label: `delete "${title}"` });
  try {
    tasks = await invoke("delete_task", { index });
    clearSelection();
    render();
    showUndoToast(`Deleted: "${title}"`);
  } catch (e) {
    // The delete never happened: its undo entry must not stay.
    undoStack.pop();
    alert(String(e));
  }
}

// ---------- Edit dialog ----------
// The reminder is stored as ISO ("2026-12-01T09:30:00"). The
// datetime-local picker wants "2026-12-01T09:30"; the add form sends
// the backend the space form "2026-12-01 09:30"; an edited task carries
// the ISO form. One helper per direction keeps them from drifting.
// Set an estimate <select> from a task's stored value. A value that
// is not one of the presets (e.g. set by an older version) is added
// as its own option, so saving the dialog can never silently drop it.
function setEstimateSelect(sel, value) {
  if (value == null) { sel.value = ""; return; }
  const v = String(value);
  if ([...sel.options].some((o) => o.value === v)) { sel.value = v; return; }
  const opt = document.createElement("option");
  opt.value = v;
  opt.textContent = fmtMinutes(value);
  opt.selected = true;
  sel.appendChild(opt);
}
function isoToPicker(iso) {
  if (!iso) return "";
  return iso.slice(0, 16); // "2026-12-01T09:30"
}
function pickerToSpace(v) {
  const t = (v || "").trim();
  if (!t) return "";
  return t.replace("T", " "); // "2026-12-01 09:30"
}
function pickerToIso(v) {
  const t = (v || "").trim();
  if (!t) return null;
  return t + ":00"; // "2026-12-01T09:30:00"
}
// A date "YYYY-MM-DD" a number of days from today, in local time.
function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

// The repeat options only matter when the task actually repeats.
function syncRecurOptions(prefix) {
  $(prefix + "-recur-options").hidden = $(prefix + "-recurrence").value === "None";
}

function openEdit(index) {
  editIndex = index;
  const task = tasks[index];
  if (!task) return;
  editAttachments = (task.attachments || []).map((a) => ({ ...a }));
  editSubtasks = (task.subtasks || []).map((s) => ({ ...s }));
  $("edit-title").value = task.title;
  $("edit-description").value = task.description || "";
  $("edit-due").value = task.due || "";
  $("edit-priority").value = task.priority;
  $("edit-category").value = task.category;
  $("edit-reminder").value = isoToPicker(task.reminder);
  $("edit-recurrence").value = task.recurrence;
  $("edit-recur-from-completion").checked = !!task.recur_from_completion;
  $("edit-recur-skip-missed").checked = !!task.recur_skip_missed;
  $("edit-recur-end").value = task.recur_end || "";
  $("edit-recur-limit").value = task.recur_limit ?? "";
  syncRecurOptions("edit");
  // Blocked-by picker: every other open task (plus current
  // blockers even if done, so they can be unpicked).
  const picker = $("edit-blocked-by");
  picker.innerHTML = "";
  const currentBlockers = new Set(task.blocked_by || []);
  for (const other of tasks) {
    if (other === task || !other.id) continue;
    if (other.done && !currentBlockers.has(other.id)) continue;
    if (other.archived && !currentBlockers.has(other.id)) continue;
    const opt = document.createElement("option");
    opt.value = other.id;
    opt.textContent = other.title + (other.done ? " (done)" : "");
    opt.selected = currentBlockers.has(other.id);
    picker.appendChild(opt);
  }
  setEstimateSelect($("edit-estimate"), task.estimate_minutes);
  $("edit-tags").value = (task.tags || []).join(", ");
  $("edit-status").value = task.done ? "done" : (task.doing ? "doing" : "todo");
  // Archiving from the dialog is only for a done task, and only
  // when the dialog still says Done (the Status select can change
  // that — its change listener keeps this button in sync).
  $("edit-archive").hidden = !task.done;
  $("edit-subtask-input").value = "";
  showError($("edit-error"), null);
  renderEditAttachments();
  renderEditSubtasks();
  $("edit-dialog").showModal();
  $("edit-title").focus();
}

function renderEditAttachments() {
  const box = $("edit-attachment-list");
  box.innerHTML = "";
  editAttachments.forEach((att, i) => {
    const row = document.createElement("div");
    row.className = "edit-attachment-row";
    if (isImageName(att.original_name) && thumbnails[att.stored_name]) {
      const img = document.createElement("img");
      img.src = thumbnails[att.stored_name];
      img.alt = att.original_name;
      img.addEventListener("click", () => openImagePreview(att));
      row.appendChild(img);
    }
    const name = document.createElement("span");
    name.textContent = att.original_name;
    row.appendChild(name);
    const openBtn = document.createElement("button");
    openBtn.className = "btn btn-ghost btn-small";
    openBtn.type = "button";
    openBtn.textContent = "Open";
    openBtn.addEventListener("click", () => openAttachment(att.stored_name));
    row.appendChild(openBtn);
    const rm = document.createElement("button");
    rm.className = "btn btn-ghost btn-small";
    rm.type = "button";
    rm.textContent = "Remove";
    rm.addEventListener("click", () => {
      editAttachments.splice(i, 1);
      renderEditAttachments();
    });
    row.appendChild(rm);
    box.appendChild(row);
  });
}

function renderEditSubtasks() {
  const box = $("edit-subtask-list");
  box.innerHTML = "";
  editSubtasks.forEach((sub, i) => {
    const line = document.createElement("label");
    line.className = "subtask-line" + (sub.done ? " done" : "");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = sub.done;
    cb.addEventListener("change", () => { sub.done = cb.checked; renderEditSubtasks(); });
    line.appendChild(cb);
    const span = document.createElement("span");
    span.className = "subtask-title";
    span.textContent = sub.title;
    span.title = "Click to rename";
    span.addEventListener("click", (e) => {
      // A click on the title would tick the checkbox (the line is a
      // label) — stop that, and rename the step instead.
      e.preventDefault();
      const input = document.createElement("input");
      input.type = "text";
      input.className = "field-input subtask-edit";
      input.value = sub.title;
      input.setAttribute("aria-label", "Step name");
      line.replaceChild(input, span);
      input.focus();
      input.select();
      let done = false;
      const commit = (save) => {
        if (done) return;
        done = true;
        if (save) {
          const v = input.value.trim();
          if (v) sub.title = v;
        }
        renderEditSubtasks();
      };
      input.addEventListener("keydown", (ev) => {
        // Enter would submit the whole Edit form, Escape would close
        // the dialog — both are stopped here, so the keys only
        // finish (or cancel) the rename.
        if (ev.key === "Enter") { ev.preventDefault(); commit(true); }
        else if (ev.key === "Escape") { ev.preventDefault(); commit(false); }
      });
      input.addEventListener("blur", () => commit(true));
    });
    line.appendChild(span);
    // Reorder the steps: up and down, disabled at the ends.
    const move = (dir) => {
      const j = i + dir;
      if (j < 0 || j >= editSubtasks.length) return;
      [editSubtasks[i], editSubtasks[j]] = [editSubtasks[j], editSubtasks[i]];
      renderEditSubtasks();
    };
    const up = document.createElement("button");
    up.className = "icon-btn";
    up.type = "button";
    up.textContent = "↑";
    up.setAttribute("aria-label", "Move step up");
    up.disabled = i === 0;
    up.addEventListener("click", () => move(-1));
    line.appendChild(up);
    const down = document.createElement("button");
    down.className = "icon-btn";
    down.type = "button";
    down.textContent = "↓";
    down.setAttribute("aria-label", "Move step down");
    down.disabled = i === editSubtasks.length - 1;
    down.addEventListener("click", () => move(1));
    line.appendChild(down);
    const rm = document.createElement("button");
    rm.className = "icon-btn danger";
    rm.type = "button";
    rm.textContent = "×";
    rm.setAttribute("aria-label", "Delete step");
    rm.addEventListener("click", () => {
      editSubtasks.splice(i, 1);
      renderEditSubtasks();
    });
    line.appendChild(rm);
    box.appendChild(line);
  });
}

// What is wrong with the Edit dialog's fields, if anything:
// null means the fields are fine. Used by Save and by "Save as
// template", so both see the same checks.
function editFormErrors() {
  const title = $("edit-title").value.trim();
  if (!title) return "Type a task name first.";
  const due = $("edit-due").value.trim();
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return "Use YYYY-MM-DD for the due date.";
  const reminderSpace = pickerToSpace($("edit-reminder").value.trim());
  if (reminderSpace && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(reminderSpace)) {
    return "Pick a valid reminder date and time.";
  }
  return null;
}

// The task object the Edit dialog currently describes (used by Save
// and by "Save as template", so both see the same values).
function buildTaskFromEditForm() {
  const editEst = $("edit-estimate").value;
  // The Status select sets done/doing together, so the three can
  // never disagree: Done is never doing, Doing is never done.
  const status = $("edit-status").value;
  const old = tasks[editIndex];
  return {
    title: $("edit-title").value.trim(),
    done: status === "done",
    doing: status === "doing",
    due: $("edit-due").value.trim() || null,
    priority: $("edit-priority").value,
    category: $("edit-category").value.trim() || "Other",
    description: $("edit-description").value,
    attachments: editAttachments,
    reminder: pickerToIso($("edit-reminder").value.trim()),
    reminder_fired: old.reminder_fired,
    recurrence: $("edit-recurrence").value,
    recur_from_completion: $("edit-recur-from-completion").checked,
    recur_skip_missed: $("edit-recur-skip-missed").checked,
    recur_end: $("edit-recur-end").value.trim() || null,
    recur_limit: $("edit-recur-limit").value.trim() === ""
      ? null : Number($("edit-recur-limit").value),
    // Which occurrence this is — editing never resets the count.
    recur_count: old.recur_count || 1,
    habit_weekly_target: old.habit_weekly_target ?? null,
    created_at: old.created_at ?? null,
    id: old.id || "",
    blocked_by: [...$("edit-blocked-by").selectedOptions].map((o) => o.value),
    planned_date: old.planned_date ?? null,
    planned_minutes: old.planned_minutes ?? null,
    subtasks: editSubtasks,
    // The estimate, or null when the select says "No estimate".
    estimate_minutes: editEst === "" ? null : Number(editEst),
    // Tags, normalised the same way as on add.
    tags: parseTagsField($("edit-tags").value),
    // Carry the completion date through, like done: the Edit dialog
    // does not change it, and dropping it would re-stamp an old
    // completion as today. (The backend still stamps a done task
    // that arrives with no date.)
    completed_at: old.completed_at || null,
    // The tracked time, for the same reason: editing a task must
    // never wipe its timer.
    tracked_seconds: old.tracked_seconds || 0,
    tracking_since: old.tracking_since || null,
    // And the archive flag, for the same reason: editing a task
    // must never silently pull it out of the Archive.
    archived: !!old.archived,
  };
}

async function saveEdit(e) {
  e.preventDefault();
  const err = editFormErrors();
  if (err) { showError($("edit-error"), err); return; }
  const task = buildTaskFromEditForm();
  try {
    tasks = await invoke("update_task", { index: editIndex, task });
    $("edit-dialog").close();
    render();
  } catch (err) {
    showError($("edit-error"), String(err));
  }
}

// Save the task the dialog currently describes as a template, named
// after its title. The dialog stays open when something is wrong
// (the error shows in its error line); on success it closes.
async function saveEditAsTemplate() {
  const err = editFormErrors();
  if (err) { showError($("edit-error"), err); return; }
  const task = buildTaskFromEditForm();
  if (await saveTaskAsTemplate(task, $("edit-error"))) {
    $("edit-dialog").close();
    render();
  }
}

// ---------- Templates ----------
// A template is a reusable task shape, stored in templates.json.
// The name is its key: saving a template with an existing name
// overwrites it.

// A one-line summary of what a template creates, e.g.
// "Work · #review · ~30 min · due in 7 days".
function templateSummary(t) {
  if (t.items && t.items.length) {
    const offsets = t.items
      .map((i) => i.due_offset_days)
      .filter((d) => d !== null && d !== undefined);
    const span = offsets.length
      ? ` · due +${Math.min(...offsets)}d to +${Math.max(...offsets)}d` : "";
    return `${t.items.length} tasks${span}`;
  }
  const parts = [];
  if (t.category) parts.push(t.category);
  const tags = (t.tags || []).map((tag) => "#" + tag);
  if (tags.length) parts.push(tags.join(" "));
  if (t.estimate_minutes) parts.push("~" + fmtMinutes(t.estimate_minutes));
  if (t.due_offset_days != null) {
    parts.push(t.due_offset_days === 0 ? "due today" : `due in ${t.due_offset_days} days`);
  }
  if (t.recurrence && t.recurrence !== "None") parts.push("repeats " + t.recurrence.toLowerCase());
  return parts.join(" · ");
}

// Days between today and a due date ("YYYY-MM-DD"), as a whole
// number; negative means the date is in the past.
function daysUntil(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const due = new Date(y, m - 1, d, 12);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  return Math.round((due - today) / 86400000);
}

// Build a template from a task: the task's shape, with the due date
// turned into "N days from today" so the template stays reusable. A
// task due in the past counts as due today.
function taskToTemplate(task) {
  const offset = daysUntil(task.due);
  return {
    name: task.title,
    title: task.title,
    description: task.description || "",
    priority: task.priority,
    category: task.category,
    tags: normalizeTags(task.tags || []),
    estimate_minutes: task.estimate_minutes ?? null,
    subtasks: (task.subtasks || []).map((s) => s.title),
    recurrence: task.recurrence,
    recur_limit: task.recur_limit ?? null,
    due_offset_days: offset == null ? null : Math.max(0, offset),
    items: [],
  };
}

// Build a fresh task from a template (the mock backend's
// `use_template` uses this; the real backend does the same in Rust).
function templateToTask(tpl) {
  return {
    title: tpl.title,
    done: false,
    doing: false,
    due: tpl.due_offset_days == null ? null : dateOffset(tpl.due_offset_days),
    priority: tpl.priority || "Medium",
    category: (tpl.category || "").trim() || "Other",
    description: tpl.description || "",
    attachments: [],
    reminder: null,
    reminder_fired: false,
    recurrence: tpl.recurrence || "None",
    recur_from_completion: false, recur_skip_missed: false, recur_end: null,
    recur_limit: tpl.recur_limit ?? null, recur_count: 1,
    habit_weekly_target: null,
    created_at: todayStr(),
    id: "t" + Date.now().toString(16) + Math.random().toString(16).slice(2, 8),
    blocked_by: [],
    planned_date: null, planned_minutes: null,
    subtasks: (tpl.subtasks || []).map((title) => ({ title, done: false })),
    completed_at: null,
    estimate_minutes: tpl.estimate_minutes ?? null,
    tags: normalizeTags(tpl.tags || []),
    tracked_seconds: 0,
    tracking_since: null,
    // A task created from a template is never filed away.
    archived: false,
  };
}

// Save a task as a template (from a card or from the Edit dialog).
// Returns true when it worked; on failure the message goes to the
// element given (the Edit dialog's error line), or an alert when
// there is none.
async function saveTaskAsTemplate(task, errorEl) {
  try {
    templates = await invoke("save_template", { template: taskToTemplate(task) });
    renderTemplateMenu();
    renderTemplateList();
    return true;
  } catch (err) {
    if (errorEl) showError(errorEl, String(err));
    else alert(String(err));
    return false;
  }
}

// Build a project template from several tasks: each keeps its
// shape, due dates become relative offsets (+1d, +3d, +1w…).
function tasksToTemplate(name, indices) {
  return {
    name,
    title: "", description: "", priority: "Medium", category: "Other",
    tags: [], estimate_minutes: null, subtasks: [],
    recurrence: "None", recur_limit: null, due_offset_days: null,
    items: indices.map((i) => {
      const task = tasks[i];
      const offset = daysUntil(task.due);
      return {
        title: task.title,
        description: task.description || "",
        priority: task.priority,
        category: task.category,
        tags: normalizeTags(task.tags || []),
        estimate_minutes: task.estimate_minutes ?? null,
        subtasks: (task.subtasks || []).map((s) => s.title),
        due_offset_days: offset == null ? null : Math.max(0, offset),
      };
    }),
  };
}

async function saveSelectedAsTemplate() {
  const indices = [...selected].filter((i) => tasks[i]).sort((a, b) => a - b);
  if (!indices.length) return;
  const name = window.prompt(
    `Name this project template (${indices.length} tasks, due dates become relative):`,
    "");
  if (!name || !name.trim()) return;
  try {
    templates = await invoke("save_template", {
      template: tasksToTemplate(name.trim(), indices),
    });
    clearSelection();
    renderTemplateMenu();
    renderTemplateList();
    render();
    showToast(`Template "${name.trim()}" saved — ${indices.length} tasks.`);
  } catch (e) { alert(String(e)); }
}

async function useTemplate(name) {
  try {
    const before = tasks.length;
    tasks = await invoke("use_template", { name });
    $("template-menu").hidden = true;
    render();
    const made = tasks.length - before;
    if (made > 1) showToast(`Created ${made} tasks from "${name}".`);
  } catch (e) { alert(String(e)); }
}

async function deleteTemplate(name) {
  try {
    templates = await invoke("delete_template", { name });
    renderTemplateMenu();
    renderTemplateList();
  } catch (e) { alert(String(e)); }
}

// The Templates menu, next to the add bar: one row per template,
// name + a hint of what it creates. When there are no templates it
// says so, instead of showing an empty menu.
function renderTemplateMenu() {
  const menu = $("template-menu");
  menu.innerHTML = "";
  if (!templates.length) {
    const p = document.createElement("p");
    p.className = "template-menu-empty";
    p.textContent = "No templates yet — save one from a task.";
    menu.appendChild(p);
    return;
  }
  for (const tpl of templates) {
    const item = document.createElement("button");
    item.className = "template-menu-item";
    item.type = "button";
    const name = document.createElement("span");
    name.className = "template-menu-name";
    name.textContent = tpl.name;
    item.appendChild(name);
    const hint = templateSummary(tpl);
    if (hint) {
      const h = document.createElement("span");
      h.className = "template-menu-hint";
      h.textContent = hint;
      item.appendChild(h);
    }
    item.addEventListener("click", () => useTemplate(tpl.name));
    menu.appendChild(item);
  }
}

function toggleTemplateMenu() {
  const menu = $("template-menu");
  if (menu.hidden) {
    renderTemplateMenu();
    menu.hidden = false;
  } else {
    menu.hidden = true;
  }
}

// The Templates section of the Settings view: one row per template
// with a Delete button. Deleting a template never touches the tasks
// that were created from it.
function renderTemplateList() {
  const list = $("template-list");
  const empty = $("template-empty");
  list.innerHTML = "";
  empty.hidden = templates.length > 0;
  for (const tpl of templates) {
    const row = document.createElement("div");
    row.className = "template-row";
    const text = document.createElement("div");
    text.className = "template-row-text";
    const name = document.createElement("div");
    name.className = "template-row-name";
    name.textContent = tpl.name;
    text.appendChild(name);
    const hint = templateSummary(tpl);
    if (hint) {
      const s = document.createElement("div");
      s.className = "template-row-summary";
      s.textContent = hint;
      text.appendChild(s);
    }
    row.appendChild(text);
    const del = document.createElement("button");
    del.className = "btn btn-ghost btn-small";
    del.type = "button";
    del.textContent = "Delete";
    del.addEventListener("click", () => deleteTemplate(tpl.name));
    row.appendChild(del);
    list.appendChild(row);
  }
}

// ---------- Settings ----------
function renderSettings() {
  $("set-theme").value = settings.theme;
  $("set-accent").value = (settings.accent_color && hexRgb(settings.accent_color)) ? settings.accent_color : DEFAULT_ACCENT;
  $("set-default-priority").value = settings.default_priority;
  $("set-default-category").value = settings.default_category;
  $("set-default-sort").value = settings.default_sort;
  $("set-confirm-delete").checked = settings.confirm_delete;
  $("set-minimize-to-tray").checked = settings.minimize_to_tray !== false;
  $("set-notifications").checked = settings.notifications_enabled !== false;
  $("set-quick-shortcut").value = settings.quick_add_shortcut || "Ctrl+Shift+T";
  $("set-auto-check-updates").checked = settings.auto_check_updates !== false;
  $("path-tasks").textContent = dataPaths.tasks || "—";
  $("path-settings").textContent = dataPaths.settings || "—";
  $("path-attachments").textContent = dataPaths.attachments || "—";
  $("path-backups").textContent = dataPaths.tasks
    ? dataPaths.tasks.replace(/tasks\.json$/, "backups")
    : "—";
  renderTemplateList();
  refreshBackupList();
}

async function saveSettingsFromForm() {
  // Spread the current settings first: the form only shows some of
  // them, and the rest (focus count, tracked today, the shortcut)
  // must survive a save instead of resetting to defaults.
  settings = {
    ...settings,
    theme: $("set-theme").value,
    // A bad colour can never come from the picker, but keep the
    // saved value clean all the same: anything invalid — and the
    // built-in teal itself — means "no custom colour", stored as "".
    accent_color: (() => {
      const v = $("set-accent").value.toLowerCase();
      return hexRgb(v) && v !== DEFAULT_ACCENT ? v : "";
    })(),
    default_priority: $("set-default-priority").value,
    default_category: $("set-default-category").value.trim() || "Work",
    default_sort: $("set-default-sort").value,
    confirm_delete: $("set-confirm-delete").checked,
    minimize_to_tray: $("set-minimize-to-tray").checked,
    notifications_enabled: $("set-notifications").checked,
    auto_check_updates: $("set-auto-check-updates").checked,
  };
  try {
    await invoke("save_settings", { settings });
    applyTheme();
  } catch (e) { alert(String(e)); }
}

// ---------- Backups (restore) ----------
// The backend saves a backup once a day; this lists them in
// Settings so one can be restored. Restoring first saves the
// current tasks as a safety backup, and always asks first — a
// restore replaces the list, it never merges.
async function refreshBackupList() {
  const list = $("backup-list");
  const empty = $("backup-empty");
  if (!list) return;
  list.innerHTML = "";
  let backups = [];
  try { backups = await invoke("list_backups", {}); } catch (_) { backups = []; }
  if (empty) empty.hidden = backups.length > 0;
  // Warn here too when the newest backup is over a week old.
  const staleNote = $("backup-stale");
  if (staleNote) {
    const newest = backups[0];
    const age = newest && newest.date
      ? dayNumber(todayStr()) - dayNumber(newest.date) : null;
    if (age !== null && age > 7) {
      staleNote.hidden = false;
      staleNote.textContent = `⚠ No backup in ${age} days — the newest is from ${fmtDay(newest.date)}. A new one is saved automatically when tasks change.`;
    } else {
      staleNote.hidden = true;
    }
  }
  for (const b of backups) {
    const row = document.createElement("div");
    row.className = "template-row";
    const text = document.createElement("div");
    text.className = "template-row-text";
    const name = document.createElement("div");
    name.className = "template-row-name";
    name.textContent = b.date || b.name;
    text.appendChild(name);
    const s = document.createElement("div");
    s.className = "template-row-summary";
    const size = b.size_bytes >= 1024 ? `${(b.size_bytes / 1024).toFixed(1)} KB` : `${b.size_bytes} B`;
    const count = b.task_count === null || b.task_count === undefined ? "?" : b.task_count;
    s.textContent = `${count} task${count === 1 ? "" : "s"} · ${size} · ${b.name}`;
    text.appendChild(s);
    row.appendChild(text);
    const btn = document.createElement("button");
    btn.className = "btn btn-ghost btn-small";
    btn.type = "button";
    btn.textContent = "Restore";
    btn.addEventListener("click", () => restoreBackup(b.name));
    row.appendChild(btn);
    list.appendChild(row);
  }
}

async function restoreBackup(name) {
  if (!window.confirm("Restore this backup? Your current tasks will be saved as a safety backup first, then replaced by the backup.")) return;
  try {
    const before = tasks.length;
    tasks = await invoke("restore_backup", { name });
    clearSelection();
    const note = $("export-note");
    note.hidden = false;
    note.textContent = `Restored ${tasks.length} task${tasks.length === 1 ? "" : "s"} from ${name} (had ${before}). Your previous tasks were saved as a safety backup.`;
    render();
    refreshBackupList();
  } catch (e) { alert(String(e)); }
}

// ---------- Updates (feature 4) ----------
// Ask the backend whether a newer release exists. `loud` is true
// when the user pressed the button (always show the answer); on the
// automatic check at startup only an available update is mentioned.
async function checkForUpdates(loud) {
  const note = $("update-note");
  const show = (msg) => {
    if (note) { note.hidden = false; note.textContent = msg; }
  };
  try {
    const res = await invoke("check_for_updates", {});
    if (!res || !res.available) {
      if (loud) show("You're on the latest version.");
      return;
    }
    const msg = `Version ${res.version} is available.`;
    if (loud) {
      show(msg + " Install it now?");
      if (window.confirm(`${msg}\n\nInstall it now? The app will restart.`)) {
        show("Downloading and installing…");
        await invoke("install_update", {});
      }
    } else {
      showToast(`Update ${res.version} available — see Settings to install.`);
    }
  } catch (e) {
    if (loud) show("Could not check for updates: " + String(e));
  }
}

// ---------- Command palette (Ctrl+K) ----------
// A palette that searches every task — title, description, tags,
// category — and runs commands: new task, go to a view, toggle the
// theme, start focus. Picking a task jumps to it in the All view
// with the search filter set, so the task is right there.
let paletteSelected = 0;
function paletteMatches(q) {
  const query = q.trim().toLowerCase();
  if (!query) return [];
  // Same operators as the search box (tag:, due:, p1, is:, has:…),
  // mixed with plain words.
  const parsed = parseSearchQuery(query);
  return allIndexed().filter(({ task }) => matchSearch(task, parsed)).slice(0, 8);
}
// Commands: things the palette can DO, not just find. Each has a
// label, a short description, words it answers to, and the work it
// runs. A command may hide itself with `when` — Start focus only
// shows when there is an open task to focus on.
const PALETTE_COMMANDS = [
  {
    id: "new-task", label: "New task", hint: "Add a task from the keyboard",
    keys: "new add create task",
    run() {
      if (view === "settings" || view === "stats" || view === "review" || view === "habits") setView("today");
      if (focusIndex !== null) closeFocus();
      $("new-title").focus();
    },
  },
  {
    id: "print-list", label: "Print current list", hint: "Print what this view shows",
    keys: "print list paper",
    run() { printCurrentList(); },
  },
  {
    id: "export-list-md", label: "Export list as Markdown", hint: "Save this view as a .md file",
    keys: "export markdown md list",
    run() { exportCurrentList("md"); },
  },
  {
    id: "export-list-txt", label: "Export list as text", hint: "Save this view as a .txt file",
    keys: "export text txt list",
    run() { exportCurrentList("txt"); },
  },
  {
    id: "add-habit", label: "Add habit", hint: "Add a daily habit",
    keys: "habit daily",
    run() {
      setView("habits");
      $("habit-add-title").focus();
    },
  },
  {
    id: "start-focus", label: "Start focus", hint: "Focus on the top task due today",
    keys: "focus pomodoro start concentrate",
    when() { return activeIndexed().some(({ task }) => !task.done); },
    run() {
      const due = sortedByPriorityThenDue(todayScope().filter(({ task }) => !task.done));
      const any = due.length ? due[0]
        : sortedByPriorityThenDue(activeIndexed().filter(({ task }) => !task.done))[0];
      if (any) openFocus(any.index);
    },
  },
  {
    id: "toggle-theme", label: "Toggle theme", hint: "Switch between light and dark",
    keys: "theme dark light appearance",
    async run() {
      const dark = document.documentElement.dataset.theme === "dark";
      settings = { ...settings, theme: dark ? "Light" : "Dark" };
      try { await invoke("save_settings", { settings }); applyTheme(); }
      catch (e) { alert(String(e)); }
    },
  },
  ...[
    ["today", "Today"], ["upcoming", "Upcoming"], ["overdue", "Overdue"],
    ["all", "All tasks"], ["completed", "Completed"], ["board", "Board"],
    ["archive", "Archive"], ["calendar", "Calendar"], ["stats", "Statistics"],
    ["review", "Weekly review"], ["habits", "Habits"], ["planner", "Day planner"], ["settings", "Settings"],
  ].map(([name, label]) => ({
    id: "go-" + name, label: "Go to " + label, hint: "Open the " + label + " view",
    keys: "go goto view " + label.toLowerCase(),
    run() { setView(name); },
  })),
];
function paletteCommands(q) {
  const query = q.trim().toLowerCase();
  return PALETTE_COMMANDS.filter((c) => {
    if (c.when && !c.when()) return false;
    if (!query) return true;
    return (c.label + " " + c.hint + " " + c.keys).toLowerCase().includes(query);
  }).slice(0, 8);
}
// The palette's rows, commands first, then tasks: { commands, tasks,
// flat } where flat is the single list the arrow keys walk through.
function paletteItems(q) {
  const commands = paletteCommands(q).map((command) => ({ kind: "command", command }));
  const tasks = paletteMatches(q).map(({ task, index }) => ({ kind: "task", task, index }));
  return { commands, tasks, flat: [...commands, ...tasks] };
}
function runPaletteItem(item) {
  closePalette();
  if (item.kind === "command") item.command.run();
  else jumpToTask(item.index);
}
function openPalette() {
  $("palette-backdrop").hidden = false;
  $("palette-input").value = "";
  paletteSelected = 0;
  renderPaletteResults();
  $("palette-input").focus();
}
function closePalette() {
  $("palette-backdrop").hidden = true;
  $("palette-input").value = "";
}
function paletteRow(item, flatIndex) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "palette-row" + (flatIndex === paletteSelected ? " selected" : "");
  const t = document.createElement("span");
  t.className = "palette-title";
  const meta = document.createElement("span");
  meta.className = "palette-meta";
  if (item.kind === "command") {
    t.textContent = item.command.label;
    meta.textContent = item.command.hint;
  } else {
    t.textContent = item.task.title;
    meta.textContent = [item.task.category, item.task.due ? fmtDay(item.task.due) : "", item.task.done ? "Done" : ""].filter(Boolean).join(" · ");
  }
  row.appendChild(t);
  row.appendChild(meta);
  row.addEventListener("click", () => runPaletteItem(item));
  return row;
}
function renderPaletteResults() {
  const q = $("palette-input").value;
  const box = $("palette-results");
  box.innerHTML = "";
  const { commands, tasks, flat } = paletteItems(q);
  if (!flat.length) {
    box.innerHTML = q.trim()
      ? `<p class="palette-empty">Nothing matches "${esc(q)}".</p>`
      : `<p class="palette-empty">Type to search all your tasks.</p>`;
    return;
  }
  paletteSelected = Math.max(0, Math.min(paletteSelected, flat.length - 1));
  let at = 0;
  const section = (label) => {
    const h = document.createElement("div");
    h.className = "palette-section";
    h.textContent = label;
    box.appendChild(h);
  };
  if (commands.length) {
    section("Commands");
    for (const item of commands) box.appendChild(paletteRow(item, at++));
  }
  if (tasks.length) {
    section("Tasks");
    for (const item of tasks) box.appendChild(paletteRow(item, at++));
  }
}
function jumpToTask(index) {
  const task = tasks[index];
  if (!task) return;
  closePalette();
  setView("all");
  filter = "all";
  searchText = task.title;
  const search = $("search");
  if (search) search.value = searchText;
  document.querySelectorAll(".filter-tab").forEach((b) => b.classList.toggle("active", b.dataset.filter === "all"));
  render();
  const card = document.querySelector(`.task-card[data-index="${index}"]`);
  if (card) card.scrollIntoView({ block: "center" });
}

// ---------- Views ----------
function setView(name) {
  view = name;
  // A selection belongs to the list it was made in.
  clearSelection();
  kbIndex = null;
  kbPos = 0;
  document.querySelectorAll(".side-item[data-view]").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === name);
  });
  render();
}

// ---------- Mock backend (plain browser only) ----------
function mockStore() {
  if (window.__mock) return window.__mock;
  // Local dates ("YYYY-MM-DD", N days from today) — the same basis
  // the page's todayStr()/dateOffset() use, so due dates and
  // completion dates line up with the stats.
  const d = (offset) => dateOffset(offset);
  window.__mock = {
    tasks: [
      {
        id: "mock-sems", blocked_by: [],
        title: "Prepare the SEMS soutenance deck",
        // Due today (not in 4 days) so its 45-minute estimate counts
        // toward the day's load in the preview: 45 + 30 = 1h 15m.
        // Started, so the board has a task in the Doing column.
        done: false, doing: true, due: d(0), priority: "High", category: "Work",
        description: "15 minutes, decision-support first: the dashboard is the cockpit. Keep the payroll numbers from November (brute 31 700, nette 26 928,09) on one slide.",
        attachments: [{ stored_name: "deck-notes-1.png", original_name: "deck-notes.png" }],
        reminder: null, reminder_fired: false, recurrence: "None",
        recur_from_completion: false, recur_skip_missed: false, recur_end: null,
        completed_at: null, estimate_minutes: 45, tags: ["sems"],
        tracked_seconds: 0, tracking_since: null,
        archived: false,
        subtasks: [
          { title: "Outline: problem, decision-support, demo", done: true },
          { title: "Payroll slide with the November figures", done: false },
          { title: "Rehearse once out loud", done: false },
        ],
      },
      {
        id: "mock-bd", blocked_by: [],
        title: "Review BD Chapter 1 before class",
        done: false, doing: false, due: d(0), priority: "Medium", category: "Work",
        description: "BD vs SGBD, the 7 functions, Sara's file-based example. The trap: WHERE never filters an aggregate.",
        attachments: [], reminder: null, reminder_fired: false, recurrence: "None",
        recur_from_completion: false, recur_skip_missed: false, recur_end: null,
        completed_at: null, estimate_minutes: 30, tags: [],
        tracked_seconds: 0, tracking_since: null,
        archived: false,
        subtasks: [],
      },
      {
        id: "mock-plants", blocked_by: [],
        title: "Water the plants",
        done: false, doing: false, due: d(0), priority: "Low", category: "Personal",
        description: "Use the green can.",
        attachments: [], reminder: d(0) + "T08:00:00", reminder_fired: false, recurrence: "Daily",
        recur_from_completion: false, recur_skip_missed: false, recur_end: null,
        completed_at: null, estimate_minutes: null, tags: [],
        tracked_seconds: 0, tracking_since: null,
        archived: false,
        subtasks: [{ title: "Balcony", done: false }],
      },
      {
        id: "mock-milk", blocked_by: [],
        title: "Buy milk",
        done: true, doing: false, due: null, priority: "Low", category: "Personal",
        description: "", attachments: [], reminder: null, reminder_fired: false,
        recurrence: "None", subtasks: [],
        recur_from_completion: false, recur_skip_missed: false, recur_end: null,
        // Finished today, so the stats have something to show.
        completed_at: d(0), estimate_minutes: null, tags: ["groceries"],
        tracked_seconds: 0, tracking_since: null,
        archived: false,
      },
    ],
    settings: {
      theme: "System", default_priority: "Medium", default_category: "Work",
      default_sort: "Priority", confirm_delete: true,
      minimize_to_tray: true, notifications_enabled: true,
      quick_add_shortcut: "Ctrl+Shift+T", auto_check_updates: true,
      tracked_today_date: null, tracked_today_seconds: 0, accent_color: "",
      focus_today_date: null, focus_today_count: 0, focus_today_minutes: 0,
    },
    views: [],
    // Two sample backups, so the Settings list has something to show.
    backups: [
      { name: `tasks-${d(-1)}-093015.json`, date: d(-1), size_bytes: 1840, task_count: 4 },
      { name: `tasks-${d(-2)}-091122.json`, date: d(-2), size_bytes: 1712, task_count: 3 },
    ],
    // One sample template, so the menu has something to show.
    templates: [
      {
        name: "Weekly review",
        title: "Weekly review",
        description: "",
        priority: "Medium",
        category: "Work",
        tags: ["review"],
        estimate_minutes: 30,
        subtasks: [],
        recurrence: "None",
        due_offset_days: 7,
      },
    ],
  };
  return window.__mock;
}

async function mockInvoke(cmd, args) {
  const m = mockStore();
  const ok = (v) => v;
  const fail = (msg) => { throw new Error(msg); };
  switch (cmd) {
    case "get_state":
      return ok({
        tasks: m.tasks, settings: m.settings,
        load_error: m.loadError || null,
        latest_backup: m.backups && m.backups.length ? m.backups[0] : null,
      });
    case "get_data_paths":
      return ok({
        tasks: "/home/youss/.local/share/todo-app/tasks.json",
        settings: "/home/youss/.local/share/todo-app/settings.json",
        attachments: "/home/youss/.local/share/todo-app/attachments",
      });
    case "add_task": {
      const inp = args.input;
      if (!inp.title.trim()) fail("Type a task name first.");
      if (inp.due && !/^\d{4}-\d{2}-\d{2}$/.test(inp.due.trim())) fail("Use YYYY-MM-DD for the due date.");
      if (inp.reminder && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(inp.reminder.trim())) fail("Use YYYY-MM-DD HH:MM for the reminder.");
      // Same range as the Rust backend: a positive number of minutes,
      // at most a full day; absent means no estimate.
      let est = null;
      if (inp.estimateMinutes !== null && inp.estimateMinutes !== undefined && inp.estimateMinutes !== "") {
        const n = Number(inp.estimateMinutes);
        if (!Number.isInteger(n) || n < 1 || n > 1440) fail("Estimate must be between 1 and 1440 minutes.");
        est = n;
      }
      const task = {
        title: inp.title.trim(), done: false, doing: false,
        due: inp.due.trim() || null, priority: inp.priority,
        category: inp.category.trim() || "Other",
        description: inp.description.trim(),
        attachments: (inp.attachSources || []).map((p) => ({
          stored_name: p.split("/").pop(), original_name: p.split("/").pop(),
        })),
        reminder: inp.reminder.trim() ? inp.reminder.trim().replace(" ", "T") + ":00" : null,
        reminder_fired: false, recurrence: inp.recurrence, subtasks: [],
        recur_from_completion: !!inp.recurFromCompletion,
        recur_skip_missed: !!inp.recurSkipMissed,
        recur_end: inp.recurEnd || null,
        recur_limit: inp.recurLimit ?? null, recur_count: 1,
        habit_weekly_target: null,
        created_at: todayStr(),
        id: "t" + Date.now().toString(16) + Math.random().toString(16).slice(2, 8),
        blocked_by: [],
        planned_date: null, planned_minutes: null,
        completed_at: null, estimate_minutes: est,
        tracked_seconds: 0, tracking_since: null,
        // Same clean-up as the Rust backend.
        tags: normalizeTags(inp.tags || []),
        // A new task is never filed away.
        archived: false,
      };
      m.tasks.push(task);
      return ok(m.tasks);
    }
    case "update_task": {
      if (!args.task.title.trim()) fail("Type a task name first.");
      // Same rule as the Rust backend: an edited estimate must be in
      // range too.
      const t = args.task;
      if (t.estimate_minutes !== null && t.estimate_minutes !== undefined) {
        const n = Number(t.estimate_minutes);
        if (!Number.isInteger(n) || n < 1 || n > 1440) fail("Estimate must be between 1 and 1440 minutes.");
      }
      // Same rule as the Rust backend: edited tags get cleaned up too.
      t.tags = normalizeTags(t.tags || []);
      // Same dependency rules as Rust: keep the id, clean the
      // blocker list, refuse circles.
      if (!t.id) t.id = m.tasks[args.index].id;
      t.blocked_by = [...new Set((t.blocked_by || []).filter((id) =>
        id && id !== t.id && m.tasks.some((o) => o.id === id)))];
      const seenIds = new Set();
      const stack = [...t.blocked_by];
      while (stack.length) {
        const id = stack.pop();
        if (id === t.id) fail("That would make the tasks block each other in a circle.");
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        const blocker = m.tasks.find((o) => o.id === id);
        if (blocker) stack.push(...(blocker.blocked_by || []));
      }
      // Same rule as the Rust backend: a done task with no date was
      // finished today; a task that is not done has no date. And a
      // done task is never doing.
      if (t.done) t.doing = false;
      if (t.done && !t.completed_at) t.completed_at = todayStr();
      else if (!t.done) t.completed_at = null;
      // Same rule as the Rust backend: only a done task can be
      // archived — archiving a task that is not done leaves it
      // unarchived.
      if (!t.done) t.archived = false;
      m.tasks[args.index] = t;
      return ok(m.tasks);
    }
    case "delete_task":
      m.tasks.splice(args.index, 1);
      return ok(m.tasks);
    case "insert_task": {
      // Undo of a delete: put the task back where it was.
      if (!args.task || !args.task.title.trim()) fail("Type a task name first.");
      const at = Math.max(0, Math.min(args.index, m.tasks.length));
      m.tasks.splice(at, 0, args.task);
      return ok(m.tasks);
    }
    case "toggle_task": {
      const t = m.tasks[args.index];
      const wasDone = t.done;
      t.done = !t.done;
      // Stamp the day it was finished; unticking clears the stamp.
      // A done task is never doing — and a task that is not done
      // cannot be archived.
      if (t.done) { t.completed_at = todayStr(); t.doing = false; }
      else { t.completed_at = null; t.archived = false; }
      // Recurring: the next occurrence is spawned once only, and
      // unticking takes it back — so a task never multiplies from
      // being ticked back and forth. Mirrors the real backend.
      // The next due date, mirroring the Rust backend: from the
      // completion day when asked, else from the old due date; skip
      // missed days when asked; null past the repeat-until day.
      const nextDueFor = (task) => {
        const today = todayStr();
        const base = task.recur_from_completion ? today : (task.due || today);
        const step = (s) => {
          const dt = new Date(s + "T12:00:00");
          if (task.recurrence === "Daily") dt.setDate(dt.getDate() + 1);
          if (task.recurrence === "Weekly") dt.setDate(dt.getDate() + 7);
          if (task.recurrence === "Monthly") dt.setMonth(dt.getMonth() + 1);
          return dt.toISOString().slice(0, 10);
        };
        // The occurrence limit: count reached the limit, no next.
        if (task.recur_limit && (task.recur_count || 1) >= task.recur_limit) return null;
        let next = step(base);
        if (task.recur_skip_missed) {
          while (next <= today) next = step(next);
        }
        if (task.recur_end && next > task.recur_end) return null;
        return next;
      };
      const pendingOccurrence = (task) => {
        const due = nextDueFor(task);
        if (due === null) return -1;
        return m.tasks.findIndex((o, i) =>
          i !== args.index && !o.done && !o.archived
          && o.title === task.title && o.recurrence === task.recurrence
          && o.due === due);
      };
      if (t.done && t.recurrence !== "None") {
        const due = nextDueFor(t);
        if (due !== null && pendingOccurrence(t) === -1) {
          const next = JSON.parse(JSON.stringify(t));
          next.done = false;
          // The new occurrence has not been started yet.
          next.doing = false;
          next.reminder_fired = false;
          // The new occurrence has not been done yet, and it is not
          // filed away.
          next.completed_at = null;
          next.archived = false;
          next.recur_count = (t.recur_count || 1) + 1;
          next.subtasks = next.subtasks.map((s) => ({ title: s.title, done: false }));
          next.due = due;
          m.tasks.push(next);
        }
      } else if (!t.done && wasDone && t.recurrence !== "None") {
        const pos = pendingOccurrence(t);
        if (pos !== -1) m.tasks.splice(pos, 1);
      }
      return ok(m.tasks);
    }
    case "bulk_action": {
      // Mirrors the Rust bulk actions, spawn-once included.
      const indices = args.indices || [];
      if (indices.some((i) => i >= m.tasks.length)) fail("That task is no longer there.");
      const action = args.action, value = args.value || "";
      if (action === "complete") {
        for (const i of indices) {
          const t = m.tasks[i];
          if (!t || t.done) continue;
          t.done = true;
          t.doing = false;
          t.completed_at = todayStr();
          if (t.recurrence !== "None") {
            const base = t.recur_from_completion ? todayStr() : (t.due || todayStr());
            const dt = new Date(base + "T12:00:00");
            if (t.recurrence === "Daily") dt.setDate(dt.getDate() + 1);
            if (t.recurrence === "Weekly") dt.setDate(dt.getDate() + 7);
            if (t.recurrence === "Monthly") dt.setMonth(dt.getMonth() + 1);
            let due = dt.toISOString().slice(0, 10);
            if (t.recur_skip_missed) {
              while (due <= todayStr()) {
                const d2 = new Date(due + "T12:00:00");
                if (t.recurrence === "Daily") d2.setDate(d2.getDate() + 1);
                if (t.recurrence === "Weekly") d2.setDate(d2.getDate() + 7);
                if (t.recurrence === "Monthly") d2.setMonth(d2.getMonth() + 1);
                due = d2.toISOString().slice(0, 10);
              }
            }
            const exists = m.tasks.some((o) =>
              !o.done && !o.archived && o.title === t.title
              && o.recurrence === t.recurrence && o.due === due);
            const limitHit = t.recur_limit && (t.recur_count || 1) >= t.recur_limit;
            if (!exists && !limitHit && !(t.recur_end && due > t.recur_end)) {
              const next = JSON.parse(JSON.stringify(t));
              next.done = false;
              next.doing = false;
              next.reminder_fired = false;
              next.completed_at = null;
              next.archived = false;
              next.recur_count = (t.recur_count || 1) + 1;
              next.subtasks = next.subtasks.map((s) => ({ title: s.title, done: false }));
              next.due = due;
              m.tasks.push(next);
            }
          }
        }
      } else if (action === "delete") {
        const drop = new Set(indices);
        m.tasks = m.tasks.filter((_, i) => !drop.has(i));
      } else if (action === "category") {
        if (!value.trim()) fail("Type a list name first.");
        for (const i of indices) m.tasks[i].category = value.trim();
      } else if (action === "tag") {
        const tag = normalizeTags([value])[0];
        if (!tag) fail("Type a tag first.");
        for (const i of indices) {
          if (!m.tasks[i].tags.includes(tag)) {
            m.tasks[i].tags = normalizeTags([...m.tasks[i].tags, tag]);
          }
        }
      } else if (action === "priority") {
        const p = ["High", "Medium", "Low"].includes(value) ? value : "Medium";
        for (const i of indices) m.tasks[i].priority = p;
      } else {
        fail("That action does not exist.");
      }
      return ok(m.tasks);
    }
    case "replace_tasks": {
      if ((args.tasks || []).some((t) => !t.title || !t.title.trim())) {
        fail("Type a task name first.");
      }
      m.tasks = args.tasks;
      return ok(m.tasks);
    }
    case "clear_completed":
      // Archived tasks are filed away on purpose — clearing the
      // completed list must not wipe the archive with it.
      m.tasks = m.tasks.filter((t) => !t.done || t.archived);
      return ok(m.tasks);
    case "clear_all":
      m.tasks = [];
      return ok(m.tasks);
    case "move_task": {
      const [t] = m.tasks.splice(args.from, 1);
      m.tasks.splice(args.to, 0, t);
      return ok(m.tasks);
    }
    case "add_subtask": {
      const t = m.tasks[args.index];
      if (!t.subtasks) t.subtasks = [];
      t.subtasks.push({ title: args.title, done: false });
      return ok(m.tasks);
    }
    case "toggle_subtask": {
      const s = m.tasks[args.index].subtasks[args.subIndex];
      s.done = !s.done;
      return ok(m.tasks);
    }
    case "delete_subtask":
      m.tasks[args.index].subtasks.splice(args.subIndex, 1);
      return ok(m.tasks);
    case "pick_file":
      // A test may set window.__mock_pick_path to steer which file
      // the picker "returns"; otherwise it is a picture, as before.
      return ok(window.__mock_pick_path || "/home/youss/Pictures/note.png");
    case "attach_to_task":
      m.tasks[args.index].attachments.push({
        stored_name: args.source.split("/").pop(),
        original_name: args.source.split("/").pop(),
      });
      return ok(m.tasks);
    case "remove_attachment":
      m.tasks[args.index].attachments.splice(args.attIndex, 1);
      return ok(m.tasks);
    case "open_attachment":
      return ok(null);
    case "attachment_thumbnail": {
      // A small teal placeholder so the preview shows a thumbnail.
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96'><rect width='96' height='96' rx='12' fill='#0f766e'/><path d='M28 52l14 14 28-30' stroke='white' stroke-width='8' fill='none' stroke-linecap='round' stroke-linejoin='round'/></svg>`;
      return ok("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
    }
    case "attachment_image": {
      // A larger placeholder, so the full preview has something to show.
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='640' height='420'><rect width='640' height='420' fill='#0f766e'/><circle cx='320' cy='190' r='70' fill='white' opacity='.85'/><path d='M150 350l90-110 70 70 60-60 120 100z' fill='white' opacity='.55'/></svg>`;
      return ok("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
    }
    case "save_settings":
      m.settings = args.settings;
      return ok(null);
    case "log_focus": {
      const t = m.tasks[args.index];
      if (!t) fail("That task is no longer there.");
      const today = todayStr();
      if (m.settings.focus_today_date === today) {
        m.settings.focus_today_count = (m.settings.focus_today_count || 0) + 1;
        m.settings.focus_today_minutes = (m.settings.focus_today_minutes || 0) + args.minutes;
      } else {
        m.settings.focus_today_date = today;
        m.settings.focus_today_count = 1;
        m.settings.focus_today_minutes = args.minutes;
      }
      t.tracked_seconds = (t.tracked_seconds || 0) + args.minutes * 60;
      return ok({
        tasks: m.tasks, settings: m.settings,
        load_error: null,
        latest_backup: m.backups && m.backups.length ? m.backups[0] : null,
      });
    }
    case "export_tasks":
      return ok("/home/youss/.local/share/todo-app/tasks-export.json");
    case "export_list":
      m.lastExport = { name: args.name, content: args.content };
      return ok("/home/youss/.local/share/todo-app/" + args.name);
    case "list_backups":
      return ok(m.backups || []);
    case "restore_backup": {
      // Mock: a restore replaces the list with one sample task, the
      // way a backup from another day would.
      m.tasks = [
        {
          title: "Restored task", description: "", due: null, priority: "Medium",
          category: "Work", done: false, doing: false, archived: false,
          reminder: null, recurrence: "None", estimate_minutes: null,
          tags: [], subtasks: [], attachments: [], completed_at: null,
          tracked_seconds: 0, tracking_since: null,
        },
      ];
      return ok(m.tasks);
    }
    case "import_tasks": {
      // Mock: pretend the picked file holds one task, and add it.
      m.tasks.push({
        title: "Imported task", description: "", due: null, priority: "Medium",
        category: "Work", done: false, doing: false, archived: false,
        reminder: null, recurrence: "None", estimate_minutes: null,
        recur_from_completion: false, recur_skip_missed: false, recur_end: null,
        tags: [], subtasks: [], attachments: [], completed_at: null,
        tracked_seconds: 0, tracking_since: null,
      });
      return ok(m.tasks);
    }
    case "import_tasks_csv": {
      // Mock: pretend the picked CSV holds one task (and no bad rows).
      m.tasks.push({
        title: "CSV task", description: "", due: null, priority: "Medium",
        category: "Work", done: false, doing: false, archived: false,
        reminder: null, recurrence: "None", estimate_minutes: null,
        recur_from_completion: false, recur_skip_missed: false, recur_end: null,
        tags: [], subtasks: [], attachments: [], completed_at: null,
        tracked_seconds: 0, tracking_since: null,
      });
      return ok({ tasks: m.tasks, imported: 1, skipped: 0 });
    }
    case "get_templates":
      return ok(m.templates);
    case "save_template": {
      const tpl = args.template;
      // Same rules as the Rust backend: a template needs a name, and
      // the estimate must be in range.
      if (!tpl.name || !tpl.name.trim()) fail("Give the template a name.");
      if (tpl.estimate_minutes !== null && tpl.estimate_minutes !== undefined) {
        const n = Number(tpl.estimate_minutes);
        if (!Number.isInteger(n) || n < 1 || n > 1440) fail("Estimate must be between 1 and 1440 minutes.");
      }
      const clean = {
        name: tpl.name.trim(),
        title: tpl.title || "",
        description: tpl.description || "",
        priority: tpl.priority || "Medium",
        category: tpl.category || "Other",
        tags: normalizeTags(tpl.tags || []),
        estimate_minutes: tpl.estimate_minutes ?? null,
        subtasks: (tpl.subtasks || []).map((t) => String(t)),
        recurrence: tpl.recurrence || "None",
        recur_limit: tpl.recur_limit ?? null,
        due_offset_days: tpl.due_offset_days ?? null,
        items: (tpl.items || []).map((item) => ({
          title: item.title || "",
          description: item.description || "",
          priority: item.priority || "Medium",
          category: item.category || "Other",
          tags: normalizeTags(item.tags || []),
          estimate_minutes: item.estimate_minutes ?? null,
          subtasks: (item.subtasks || []).map((t) => String(t)),
          due_offset_days: item.due_offset_days ?? null,
        })),
      };
      // Same name overwrites the template that is there; a new name
      // appends it.
      const at = m.templates.findIndex((t) => t.name === clean.name);
      if (at >= 0) m.templates[at] = clean;
      else m.templates.push(clean);
      return ok(m.templates);
    }
    case "delete_template":
      m.templates = m.templates.filter((t) => t.name !== args.name);
      return ok(m.templates);
    case "use_template": {
      const tpl = m.templates.find((t) => t.name === args.name);
      if (!tpl) fail("That template is no longer there.");
      if (tpl.items && tpl.items.length) {
        for (const item of tpl.items) {
          m.tasks.push(templateToTask({ ...item, recurrence: "None", recur_limit: null }));
        }
      } else {
        m.tasks.push(templateToTask(tpl));
      }
      return ok(m.tasks);
    }
    case "start_timer": {
      const t = m.tasks[args.index];
      if (!t) fail("That task is no longer there.");
      // Local naive time ("YYYY-MM-DDTHH:MM:SS"), like the Rust
      // backend sends — the page parses it as local time.
      if (!t.tracking_since) {
        const n = new Date();
        const p = (x) => String(x).padStart(2, "0");
        t.tracking_since = `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}T${p(n.getHours())}:${p(n.getMinutes())}:${p(n.getSeconds())}`;
      }
      return ok({ tasks: m.tasks, settings: m.settings });
    }
    case "stop_timer": {
      const t = m.tasks[args.index];
      if (!t) fail("That task is no longer there.");
      const now = new Date();
      if (t.tracking_since) {
        const since = new Date(t.tracking_since);
        const secs = Math.max(0, Math.floor((now - since) / 1000));
        t.tracked_seconds = (t.tracked_seconds || 0) + secs;
        // Only today's part counts toward today.
        const dayStart = new Date();
        dayStart.setHours(0, 0, 0, 0);
        const todaySecs = Math.max(0, Math.floor((now - Math.max(since, dayStart)) / 1000));
        if (m.settings.tracked_today_date !== todayStr()) {
          m.settings.tracked_today_date = todayStr();
          m.settings.tracked_today_seconds = 0;
        }
        m.settings.tracked_today_seconds += todaySecs;
        t.tracking_since = null;
      }
      return ok({ tasks: m.tasks, settings: m.settings });
    }
    case "export_tasks_csv":
      return ok("/home/youss/.local/share/todo-app/tasks-export.csv");
    case "get_views":
      return ok(m.views || []);
    case "save_view": {
      const v = args.view;
      if (!v.name || !v.name.trim()) fail("Give the view a name.");
      if (!["today", "upcoming", "overdue", "all", "completed", "board", "archive", "calendar", "stats", "review", "habits", "planner"].includes(v.view)) fail("That view does not exist.");
      if (!["all", "active", "done"].includes(v.filter)) fail("That filter does not exist.");
      m.views = m.views || [];
      const clean = {
        name: v.name.trim(),
        view: v.view,
        filter: v.filter,
        category: v.category || "All",
        tag: v.tag || null,
        sort_mode: v.sort_mode || "Priority",
      };
      const at = m.views.findIndex((x) => x.name === clean.name);
      if (at >= 0) m.views[at] = clean;
      else m.views.push(clean);
      return ok(m.views);
    }
    case "delete_view":
      m.views = (m.views || []).filter((v) => v.name !== args.name);
      return ok(m.views);
    case "set_quick_add_shortcut": {
      const s = (args.shortcut || "").trim();
      if (!s) fail("Type a shortcut first.");
      m.settings.quick_add_shortcut = s;
      return ok(null);
    }
    case "check_for_updates":
      // The preview is always up to date.
      return ok({ available: false, version: null, notes: null });
    case "install_update":
      return ok(null);
    default:
      fail("Unknown command: " + cmd);
  }
}

// ---------- Wire up ----------
function init() {
  $("add-form").addEventListener("submit", submitAdd);
  $("new-title").addEventListener("input", () => {
    showError($("add-error"), null);
    updateQuickPreview();
  });
  $("new-due").addEventListener("input", () => { showError($("add-date-error"), null); showError($("add-error"), null); });
  $("new-reminder").addEventListener("input", () => { showError($("add-date-error"), null); showError($("add-error"), null); });
  // Quick due dates: Today / Tomorrow / Next week (both the quick row
  // under the add bar and the ones inside Details).
  document.querySelectorAll("[data-due-days]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("new-due").value = dateOffset(Number(btn.dataset.dueDays));
      showError($("add-date-error"), null);
    });
  });
  // Quick: set the new task's priority to High.
  $("quick-high").addEventListener("click", () => {
    $("new-priority").value = "High";
    $("quick-high").classList.add("on");
  });
  $("new-priority").addEventListener("change", () => {
    $("quick-high").classList.toggle("on", $("new-priority").value === "High");
  });
  // Templates menu: open it from the button next to the add bar.
  $("btn-templates").addEventListener("click", (e) => {
    e.stopPropagation();
    toggleTemplateMenu();
  });
  // Clicking anywhere else closes the Templates menu.
  document.addEventListener("click", (e) => {
    const menu = $("template-menu");
    if (!menu.hidden && !e.target.closest("#template-menu") && !e.target.closest("#btn-templates")) {
      menu.hidden = true;
    }
  });
  // Quick: put the cursor in the reminder field.
  $("quick-remind").addEventListener("click", () => {
    $("new-reminder").focus();
  });
  // Keyboard shortcuts: / focuses search, n starts a new task.
  // Ignored while typing in any field.
  document.addEventListener("keydown", (e) => {
    // Ctrl+K / Cmd+K opens the quick search from anywhere.
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openPalette();
      return;
    }
    if (e.key === "Escape" && !$("palette-backdrop").hidden) {
      closePalette();
      return;
    }
    if (e.key === "Escape" && !$("image-preview-backdrop").hidden) {
      closeImagePreview();
      return;
    }
    if (e.key === "Escape" && !$("shortcuts-backdrop").hidden) {
      $("shortcuts-backdrop").hidden = true;
      return;
    }
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable) return;
    // Keyboard navigation + shortcut help. Plain keys only (no
    // Ctrl/Cmd/Alt), and never while a dialog or palette is open.
    if (!e.ctrlKey && !e.metaKey && !e.altKey
        && $("palette-backdrop").hidden
        && !document.querySelector("dialog[open]")) {
      if (e.key === "?") {
        e.preventDefault();
        $("shortcuts-backdrop").hidden = false;
        return;
      }
      if (e.key === "j" || e.key === "ArrowDown") { e.preventDefault(); kbMove(1); return; }
      if (e.key === "k" || e.key === "ArrowUp") { e.preventDefault(); kbMove(-1); return; }
      if (kbIndex !== null && tasks[kbIndex]) {
        if (e.key === " " || e.key === "x") { e.preventDefault(); kbToggle(); return; }
        if (e.key === "e") { e.preventDefault(); openEdit(kbIndex); return; }
        if (e.key === "Enter") { e.preventDefault(); openFocus(kbIndex); return; }
        if (e.key === "d") { e.preventDefault(); doDelete(kbIndex); return; }
        if (e.key === "1") { e.preventDefault(); kbSetPriority("High"); return; }
        if (e.key === "2") { e.preventDefault(); kbSetPriority("Medium"); return; }
        if (e.key === "3" || e.key === "4") { e.preventDefault(); kbSetPriority("Low"); return; }
      }
    }
    if (e.key === "/") {
      e.preventDefault();
      if (view !== "all") setView("all");
      $("search").focus();
    }
    // Undo / redo: Ctrl+Z takes an action back, Ctrl+Shift+Z (or
    // Ctrl+Y) puts it back. Ignored while typing, so text fields
    // keep their own undo.
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if (e.key === "n") {
      e.preventDefault();
      if (view === "settings" || view === "stats" || view === "review" || view === "habits") setView("today");
      if (focusIndex !== null) closeFocus();
      $("new-title").focus();
    }
    if (e.key === "Escape") {
      // The Templates menu closes first, then the bulk selection,
      // then the Focus view.
      if (!$("template-menu").hidden) $("template-menu").hidden = true;
      else if (selected.size) { clearSelection(); render(); }
      else if (focusIndex !== null) closeFocus();
    }
  });
  $("new-category").addEventListener("change", () => {
    $("custom-category-wrap").hidden = $("new-category").value !== "__custom";
    if ($("new-category").value === "__custom") $("new-custom-category").focus();
  });
  // The repeat options show only when the task actually repeats.
  $("new-recurrence").addEventListener("change", () => syncRecurOptions("new"));
  $("edit-recurrence").addEventListener("change", () => syncRecurOptions("edit"));
  // A new habit is a task that repeats Daily, due today.
  $("habit-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("habit-add-title").value.trim();
    if (!title) return;
    try {
      tasks = await invoke("add_task", {
        input: {
          title, due: todayStr(),
          priority: settings.default_priority || "Medium",
          category: settings.default_category || "Other",
          description: "", reminder: "", recurrence: "Daily",
          recurFromCompletion: false, recurSkipMissed: false, recurEnd: "",
          estimateMinutes: null, tags: [], attachSources: [],
        },
      });
      $("habit-add-title").value = "";
      render();
    } catch (err) { alert(String(err)); }
  });
  $("btn-attach").addEventListener("click", async () => {
    try {
      const path = await invoke("pick_file", {});
      if (!path) return;
      pendingAttachments.push({ path, name: path.split("/").pop() });
      renderPendingAttachments();
    } catch (e) { alert(String(e)); }
  });

  document.querySelectorAll(".filter-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".filter-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      filter = btn.dataset.filter;
      render();
    });
  });
  $("search").addEventListener("input", debounce((e) => { searchText = e.target.value; render(); }, 120));
  // Quick search palette: typing filters, arrows move, Enter opens.
  $("btn-quick-search").addEventListener("click", openPalette);
  $("palette-input").addEventListener("input", () => { paletteSelected = 0; renderPaletteResults(); });
  $("palette-input").addEventListener("keydown", (e) => {
    const rows = document.querySelectorAll(".palette-row");
    if (e.key === "ArrowDown") { e.preventDefault(); paletteSelected = Math.min(paletteSelected + 1, rows.length - 1); renderPaletteResults(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); paletteSelected = Math.max(paletteSelected - 1, 0); renderPaletteResults(); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const item = paletteItems($("palette-input").value).flat[paletteSelected];
      if (item) runPaletteItem(item);
    }
  });
  $("palette-backdrop").addEventListener("click", (e) => {
    if (e.target === $("palette-backdrop")) closePalette();
  });
  $("shortcuts-backdrop").addEventListener("click", (e) => {
    if (e.target === $("shortcuts-backdrop")) $("shortcuts-backdrop").hidden = true;
  });
  // The photo preview: close, or open the original file.
  $("image-preview-close").addEventListener("click", closeImagePreview);
  $("image-preview-open").addEventListener("click", () => {
    if (previewAttachment) openAttachment(previewAttachment);
  });
  $("image-preview-backdrop").addEventListener("click", (e) => {
    if (e.target === $("image-preview-backdrop")) closeImagePreview();
  });
  $("sort-by").addEventListener("change", (e) => { sortMode = e.target.value; render(); });
  $("category-filter").addEventListener("change", (e) => { categoryFilter = e.target.value; render(); });
  // Clear the tag filter (the ✕ in the bar above the task list).
  $("tag-filter-clear").addEventListener("click", () => { tagFilter = null; render(); });
  // Search the Archive view (title or description).
  $("archive-search").addEventListener("input", debounce((e) => { archiveSearchText = e.target.value; render(); }, 120));
  $("btn-clear-completed").addEventListener("click", async () => {
    await clearCompleted();
  });
  // Save the current filters as a view in the sidebar.
  $("btn-save-view").addEventListener("click", saveCurrentView);

  // Bulk action bar (multi-select).
  $("btn-print-list").addEventListener("click", printCurrentList);
  $("btn-export-list").addEventListener("click", () => exportCurrentList("md"));
  $("bulk-complete").addEventListener("click", () => bulkAction("complete", "", "Completed"));
  $("bulk-template").addEventListener("click", saveSelectedAsTemplate);
  $("bulk-delete").addEventListener("click", () => bulkAction("delete", "", "Deleted"));
  $("bulk-move").addEventListener("click", () => {
    const v = $("bulk-category").value.trim();
    if (!v) { $("bulk-category").focus(); return; }
    bulkAction("category", v, "Moved");
  });
  $("bulk-add-tag").addEventListener("click", () => {
    const v = $("bulk-tag").value.trim();
    if (!v) { $("bulk-tag").focus(); return; }
    bulkAction("tag", v, "Tagged");
  });
  $("bulk-set-priority").addEventListener("click", () =>
    bulkAction("priority", $("bulk-priority").value, "Set priority on"));
  $("bulk-clear").addEventListener("click", () => { clearSelection(); render(); });

  // Sidebar views.
  document.querySelectorAll(".side-item[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });

  // Focus view.
  $("focus-exit").addEventListener("click", closeFocus);

  // Pomodoro timer controls (Focus view).
  $("timer-pause").addEventListener("click", pomoToggle);
  $("timer-add").addEventListener("click", pomoAddFive);
  $("timer-skip").addEventListener("click", pomoSkipBreak);
  $("timer-restart").addEventListener("click", pomoRestartRound);
  setInterval(pomoTick, 250);
  // Time-tracking timers tick once a second (labels + sidebar).
  setInterval(updateLiveTimers, 1000);
  // Global quick-add (feature 2): the backend emits "quick-add"
  // when the shortcut is pressed anywhere. Focus the add bar.
  if (hasTauri && window.__TAURI__ && window.__TAURI__.event
      && typeof window.__TAURI__.event.listen === "function") {
    window.__TAURI__.event.listen("quick-add", () => {
      if (view === "settings" || view === "stats" || view === "review" || view === "habits") setView("today");
      if (focusIndex !== null) closeFocus();
      $("new-title").focus();
    }).catch(() => { /* the event is optional */ });
  }
["set-theme","set-accent","set-default-priority","set-default-category","set-default-sort","set-confirm-delete","set-minimize-to-tray","set-notifications","set-auto-check-updates"]
    .forEach((id) => $(id).addEventListener("change", saveSettingsFromForm));
  // The colour picker previews live while dragging, and saves on change.
  $("set-accent").addEventListener("input", () => applyAccent($("set-accent").value));
  document.querySelectorAll("#accent-swatches button").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("set-accent").value = btn.dataset.color;
      applyAccent(btn.dataset.color);
      saveSettingsFromForm();
    });
  });
  $("accent-reset").addEventListener("click", () => {
    $("set-accent").value = DEFAULT_ACCENT;
    applyAccent(DEFAULT_ACCENT);
    saveSettingsFromForm();
  });
  // The quick-add shortcut is applied through its own command: the
  // backend unregisters the old shortcut and registers the new one.
  $("set-quick-shortcut").addEventListener("change", async (e) => {
    const shortcut = e.target.value.trim();
    try {
      await invoke("set_quick_add_shortcut", { shortcut });
      settings.quick_add_shortcut = shortcut;
      showToast(`Quick-add shortcut set to ${shortcut}.`);
    } catch (err) {
      alert(String(err));
      e.target.value = settings.quick_add_shortcut || "Ctrl+Shift+T";
    }
  });
  $("btn-export").addEventListener("click", async () => {
    try {
      const path = await invoke("export_tasks", {});
      const note = $("export-note");
      note.hidden = false;
      note.textContent = "Exported to " + path;
    } catch (e) { alert(String(e)); }
  });
  $("btn-export-csv").addEventListener("click", async () => {
    try {
      const path = await invoke("export_tasks_csv", {});
      const note = $("export-note");
      note.hidden = false;
      note.textContent = "Exported to " + path;
    } catch (e) { alert(String(e)); }
  });
  $("btn-check-updates").addEventListener("click", () => checkForUpdates(true));
  $("btn-import").addEventListener("click", async () => {
    try {
      const path = await invoke("pick_file", {});
      if (!path) return;
      const before = tasks.length;
      const note = $("export-note");
      note.hidden = false;
      // A CSV file takes the CSV import; anything else takes the
      // JSON import. Both add tasks — neither wipes the list.
      if (path.toLowerCase().endsWith(".csv")) {
        const res = await invoke("import_tasks_csv", { path });
        tasks = res.tasks;
        const plural = (n) => (n === 1 ? "" : "s");
        note.textContent = `Imported ${res.imported} task${plural(res.imported)} from ${path.split("/").pop()}.` +
          (res.skipped > 0 ? ` Skipped ${res.skipped} row${plural(res.skipped)} with no title.` : "");
      } else {
        tasks = await invoke("import_tasks", { path });
        note.textContent = `Imported ${tasks.length - before} task${tasks.length - before === 1 ? "" : "s"} from ${path.split("/").pop()}.`;
      }
      render();
    } catch (e) { alert(String(e)); }
  });
  $("btn-clear-all").addEventListener("click", async () => {
    if (!window.confirm("Delete every task? This cannot be undone.")) return;
    try { tasks = await invoke("clear_all", {}); clearSelection(); render(); }
    catch (e) { alert(String(e)); }
  });

  $("edit-form").addEventListener("submit", saveEdit);
  $("edit-cancel").addEventListener("click", () => $("edit-dialog").close());
  $("edit-save-template").addEventListener("click", saveEditAsTemplate);
  // The Archive button in the Edit dialog is only for a done task:
  // it follows the Status select, and it archives the task as the
  // dialog describes it (unsaved edits included), then closes.
  $("edit-status").addEventListener("change", () => {
    $("edit-archive").hidden = $("edit-status").value !== "done";
  });
  $("edit-archive").addEventListener("click", async () => {
    const task = buildTaskFromEditForm();
    task.archived = true;
    try {
      tasks = await invoke("update_task", { index: editIndex, task });
      $("edit-dialog").close();
      render();
    } catch (err) { showError($("edit-error"), String(err)); }
  });
  // Snooze from the Edit dialog: set the due date to tomorrow or
  // next week (the Save button still writes the rest of the form).
  $("edit-snooze-tomorrow").addEventListener("click", () => {
    $("edit-due").value = dateOffset(1);
  });
  $("edit-snooze-week").addEventListener("click", () => {
    $("edit-due").value = dateOffset(7);
  });
  $("edit-attach").addEventListener("click", async () => {
    try {
      const path = await invoke("pick_file", {});
      if (!path) return;
      if (hasTauri) {
        tasks = await invoke("attach_to_task", { index: editIndex, source: path });
        const task = tasks[editIndex];
        editAttachments = (task.attachments || []).map((a) => ({ ...a }));
      } else {
        editAttachments.push({
          stored_name: path.split("/").pop(),
          original_name: path.split("/").pop(),
        });
      }
      renderEditAttachments();
    } catch (e) { alert(String(e)); }
  });
  $("edit-subtask-add").addEventListener("click", () => {
    const title = $("edit-subtask-input").value.trim();
    if (!title) return;
    editSubtasks.push({ title, done: false });
    $("edit-subtask-input").value = "";
    renderEditSubtasks();
  });
  $("edit-subtask-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); $("edit-subtask-add").click(); }
  });

  $("confirm-yes").addEventListener("click", () => {
    if (pendingDeleteIndex !== null) doDelete(pendingDeleteIndex);
    pendingDeleteIndex = null;
  });

  // Load the real state, then render.
  (async () => {
    try {
      const state = await invoke("get_state", {});
      tasks = state.tasks || [];
      loadError = state.load_error || null;
      latestBackup = state.latest_backup || null;
      settings = { ...settings, ...(state.settings || {}) };
      sortMode = settings.default_sort || "Priority";
      try { dataPaths = await invoke("get_data_paths", {}); } catch (_) {}
      try { userName = (await invoke("get_user_name", {})) || ""; } catch (_) { userName = ""; }
      try { templates = await invoke("get_templates", {}); } catch (_) { templates = []; }
      try { savedViews = await invoke("get_views", {}); } catch (_) { savedViews = []; }
    } catch (e) {
      tasks = [];
    }
    render();
    // Automatic update check on launch (feature 4), when enabled.
    if (settings.auto_check_updates !== false) checkForUpdates(false);
  })();
  window.__todoReady = true;
}

// The page is parsed by the time this script runs, but be safe: if the
// event already fired, start now instead of waiting for one that
// never comes.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
