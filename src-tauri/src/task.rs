// The data model for the to-do app: one task, plus loading and saving
// the list to a JSON file.
//
// This file has no window code in it — the window itself is drawn in
// `main.rs`. Keeping the model separate makes both files easier to read.

use std::fs;
use std::path::PathBuf;

use chrono::{NaiveDate, NaiveDateTime};
use serde::{Deserialize, Serialize};

// A fresh stable task id. Time + process + a counter: unique
// enough for one person's task list, no extra dependency needed.
pub fn new_task_id() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("t{:x}-{:x}-{:x}", nanos, std::process::id(), n)
}

// How important a task is. High sorts before Medium, Medium before Low.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum Priority {
    High,
    #[default]
    Medium,
    Low,
}

#[allow(dead_code)]
impl Priority {
    // A small number used for sorting: High (0) first, then Medium (1),
    // then Low (2).
    pub fn rank(self) -> u8 {
        match self {
            Priority::High => 0,
            Priority::Medium => 1,
            Priority::Low => 2,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Priority::High => "High",
            Priority::Medium => "Medium",
            Priority::Low => "Low",
        }
    }

    // The colour of the dot shown next to the task, as a CSS hex
    // string (the web UI colours the dot itself).
    pub fn color_hex(self) -> &'static str {
        match self {
            Priority::High => "#dc4646",   // red
            Priority::Medium => "#e6a028", // amber
            Priority::Low => "#46aa5a",    // green
        }
    }
}

// How the list is ordered. This lives here (not in `main.rs`)
// because it is part of the settings: the default sort order is saved.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum SortMode {
    #[default]
    Priority,
    DueDate,
    // The order the tasks are stored in. This is the only mode where
    // drag-to-reorder makes sense: with Priority or DueDate sorting,
    // the list is re-sorted every frame anyway.
    Manual,
}

#[allow(dead_code)]
impl SortMode {
    pub fn label(self) -> &'static str {
        match self {
            SortMode::Priority => "Priority",
            SortMode::DueDate => "Due date",
            SortMode::Manual => "Manual",
        }
    }
}

// How often a task repeats. When a recurring task is ticked done, the
// app creates the next occurrence with the due date moved forward.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum Recurrence {
    #[default]
    None,
    Daily,
    Weekly,
    Monthly,
}

#[allow(dead_code)]
impl Recurrence {
    pub fn label(self) -> &'static str {
        match self {
            Recurrence::None => "None",
            Recurrence::Daily => "Daily",
            Recurrence::Weekly => "Weekly",
            Recurrence::Monthly => "Monthly",
        }
    }

    // Move a date forward by one interval. Monthly clamps to the last
    // day of the month when the day does not exist there
    // (31 January + 1 month = 28 February).
    pub fn advance_date(self, date: NaiveDate) -> Option<NaiveDate> {
        match self {
            Recurrence::None => None,
            Recurrence::Daily => date.checked_add_days(chrono::Days::new(1)),
            Recurrence::Weekly => date.checked_add_days(chrono::Days::new(7)),
            Recurrence::Monthly => date.checked_add_months(chrono::Months::new(1)),
        }
    }

    // Same as `advance_date`, but for a date and time: the time of day
    // stays the same, only the date moves.
    pub fn advance_datetime(self, dt: NaiveDateTime) -> Option<NaiveDateTime> {
        self.advance_date(dt.date())
            .map(|date| date.and_time(dt.time()))
    }
}

// Light, dark, or follow the system theme.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum ThemeChoice {
    Light,
    Dark,
    #[default]
    System,
}

#[allow(dead_code)]
impl ThemeChoice {
    pub fn label(self) -> &'static str {
        match self {
            ThemeChoice::Light => "Light",
            ThemeChoice::Dark => "Dark",
            ThemeChoice::System => "System",
        }
    }
}

// App settings, saved as JSON next to the tasks file.
//
// `#[serde(default)]` on the struct is what makes a missing or partial
// settings file load cleanly: any field the file does not mention is
// filled in from `Default` instead of failing to load.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub theme: ThemeChoice,
    pub default_priority: Priority,
    pub default_category: String,
    pub default_sort: SortMode,
    // When true, deleting a task asks first. On by default.
    pub confirm_delete: bool,
    // Focus sessions finished today (a Pomodoro work session that ran
    // to the end). The date is YYYY-MM-DD; when it is not today the
    // count belongs to another day and reads as 0.
    #[serde(default)]
    pub focus_today_date: Option<String>,
    #[serde(default)]
    pub focus_today_count: u32,
    // Focus minutes finished today (same date gate as the count).
    // Completed sessions also log their minutes into the focused
    // task's tracked time.
    #[serde(default)]
    pub focus_today_minutes: u32,
    // Tray + notifications (feature 1): when true, closing the
    // window hides the app to the tray instead of quitting it, so
    // reminders keep firing; when false, closing quits the app.
    // Notifications can be switched off on their own.
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
    #[serde(default = "default_true")]
    pub notifications_enabled: bool,
    // Global quick-add shortcut (feature 2), e.g. "Ctrl+Shift+T".
    // Shown in Settings; the backend re-registers it when it
    // changes.
    #[serde(default = "default_quick_add_shortcut")]
    pub quick_add_shortcut: String,
    // Auto-update (feature 4): check for a new release when the app
    // starts. The check itself never installs anything on its own.
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
    // Time tracked today, across all tasks (feature 7): the date is
    // YYYY-MM-DD, the count is seconds. When the date is not today
    // the count belongs to another day and reads as 0.
    #[serde(default)]
    pub tracked_today_date: Option<String>,
    #[serde(default)]
    pub tracked_today_seconds: u64,
    // A custom accent colour, as #rrggbb. Empty means the built-in
    // teal. Old files have no such field, so they keep the teal.
    #[serde(default)]
    pub accent_color: String,
}

fn default_true() -> bool {
    true
}

// A finished Focus session: count it, add its minutes to today's
// focus total, and log the minutes into the task's tracked time.
// The date gate resets both counters on a new day.
pub fn apply_focus_session(settings: &mut Settings, task: &mut Task, today: &str, minutes: u32) {
    if settings.focus_today_date.as_deref() == Some(today) {
        settings.focus_today_count += 1;
        settings.focus_today_minutes += minutes;
    } else {
        settings.focus_today_date = Some(today.to_string());
        settings.focus_today_count = 1;
        settings.focus_today_minutes = minutes;
    }
    task.tracked_seconds += u64::from(minutes) * 60;
}

fn default_quick_add_shortcut() -> String {
    "Ctrl+Shift+T".to_string()
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: ThemeChoice::System,
            default_priority: Priority::Medium,
            default_category: "Work".to_string(),
            default_sort: SortMode::Priority,
            confirm_delete: true,
            focus_today_date: None,
            focus_today_count: 0,
            focus_today_minutes: 0,
            minimize_to_tray: true,
            notifications_enabled: true,
            quick_add_shortcut: default_quick_add_shortcut(),
            auto_check_updates: true,
            tracked_today_date: None,
            tracked_today_seconds: 0,
            accent_color: String::new(),
        }
    }
}

impl Settings {
    // Parse settings from JSON text. A broken file just means the
    // defaults — the app never refuses to start over this.
    pub fn from_json(text: &str) -> Settings {
        serde_json::from_str(text).unwrap_or_default()
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string_pretty(self).unwrap_or_else(|_| "{}".to_string())
    }
}

// One sub-task: a small step inside a task.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubTask {
    pub title: String,
    #[serde(default)]
    pub done: bool,
}

impl SubTask {
    pub fn new(title: String) -> Self {
        Self { title, done: false }
    }
}

// A file attached to a task: a photo, a document, anything the user
// picked. The file itself is copied into the attachments folder, so
// the task still opens it even if the original file is moved or
// deleted.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Attachment {
    // The file name inside the attachments folder.
    pub stored_name: String,
    // The file name the user picked (shown in the app).
    pub original_name: String,
}

#[allow(dead_code)]
impl Attachment {
    pub fn new(stored_name: String, original_name: String) -> Self {
        Self {
            stored_name,
            original_name,
        }
    }

    // Is this an image? Only images get a thumbnail; other files are
    // shown by name. Decided by the file extension.
    pub fn is_image(&self) -> bool {
        let name = self.original_name.to_lowercase();
        name.ends_with(".png")
            || name.ends_with(".jpg")
            || name.ends_with(".jpeg")
            || name.ends_with(".gif")
            || name.ends_with(".webp")
            || name.ends_with(".bmp")
    }

    // The full path of the stored copy, if the data folder is known.
    pub fn stored_path(&self) -> Option<PathBuf> {
        attachments_dir().map(|dir| dir.join(&self.stored_name))
    }
}

// Where attachments live: <data dir>/todo-app/attachments/
// (on Linux that is ~/.local/share/todo-app/attachments/).
pub fn attachments_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join("todo-app").join("attachments"))
}

// Copy a picked file into the attachments folder and return the
// Attachment that describes it. The stored name is made unique (a
// timestamp is added) so two files with the same name do not
// overwrite each other. Returns None when the file cannot be read
// or the data folder is not known.
pub fn store_attachment(source: &std::path::Path) -> Option<Attachment> {
    let dir = attachments_dir()?;
    store_attachment_in(source, &dir)
}

// The same, but with the folder given — used by the tests so they
// can use a temporary folder instead of the real data folder.
pub fn store_attachment_in(source: &std::path::Path, dir: &std::path::Path) -> Option<Attachment> {
    let original = source.file_name()?.to_string_lossy().to_string();
    let stem = source.file_stem()?.to_string_lossy().to_string();
    let ext = source.extension().map(|e| e.to_string_lossy().to_string());
    let _ = fs::create_dir_all(dir);
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_millis();
    // A counter covers the unlikely case of two files stored in the
    // same millisecond with the same name.
    let mut n = 0;
    let stored = loop {
        let candidate = match (&ext, n) {
            (Some(e), 0) => format!("{stem}-{millis}.{e}"),
            (Some(e), _) => format!("{stem}-{millis}-{n}.{e}"),
            (None, 0) => format!("{stem}-{millis}"),
            (None, _) => format!("{stem}-{millis}-{n}"),
        };
        if !dir.join(&candidate).exists() {
            break candidate;
        }
        n += 1;
    };
    fs::copy(source, dir.join(&stored)).ok()?;
    Some(Attachment::new(stored, original))
}

// The three built-in categories. The user can also type a custom one.
#[allow(dead_code)]
pub const DEFAULT_CATEGORIES: [&str; 3] = ["Work", "Personal", "Other"];

// What a task gets as its category when the file does not say
// (that is what happens with tasks saved by v1 of the app).
fn default_category() -> String {
    "Other".to_string()
}

// A task with no stored occurrence count is the first occurrence.
fn default_recur_count() -> u32 {
    1
}

// One task.
//
// The `#[serde(default)]` on the fields is what makes old files still
// load: a v1 file only has `title` and `done`, a v2 file has no
// reminder, recurrence or sub-tasks, and a v3 file has no description
// or attachments, so the missing fields are filled in with their
// defaults instead of failing to load.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub title: String,
    #[serde(default)]
    pub done: bool,
    // Whether the task is in progress. A done task is never doing —
    // the status rules in `set_status` enforce that. Old files have
    // no such field, so they load with false.
    #[serde(default)]
    pub doing: bool,
    #[serde(default)]
    pub due: Option<NaiveDate>,
    #[serde(default)]
    pub priority: Priority,
    #[serde(default = "default_category")]
    pub category: String,
    // A longer note about the task. Optional; empty means none.
    #[serde(default)]
    pub description: String,
    // Files attached to the task (photos, documents). Stored as
    // copies in the attachments folder.
    #[serde(default)]
    pub attachments: Vec<Attachment>,
    // When to remind the user, as a local date and time.
    // Reminders only fire while the app is open.
    #[serde(default)]
    pub reminder: Option<NaiveDateTime>,
    // Whether the reminder for this task has already been shown.
    // (Set back to false whenever the reminder is changed.)
    #[serde(default)]
    pub reminder_fired: bool,
    #[serde(default)]
    pub recurrence: Recurrence,
    // Repeat from the day the task is finished, instead of from its
    // old due date — so a task done late repeats from today, not
    // from a date already past. Old files have no such field, so
    // they keep the old from-due-date behaviour.
    #[serde(default)]
    pub recur_from_completion: bool,
    // Skip occurrences that are already past: when the next due date
    // would be today or earlier, keep moving it forward by whole
    // intervals until it is after today — today itself is already
    // covered by the completion that just happened.
    #[serde(default)]
    pub recur_skip_missed: bool,
    // The last day a repeat may fall on. Once the next due date
    // would be past this day, the task stops repeating. None means
    // it repeats for ever.
    #[serde(default)]
    pub recur_end: Option<NaiveDate>,
    // How many occurrences there are in total, counting this one:
    // Some(5) means the task happens 5 times, then stops. None
    // means no count limit (the repeat-until day may still stop
    // it). Old files have no such field, so they repeat for ever.
    #[serde(default)]
    pub recur_limit: Option<u32>,
    // Which occurrence this task is, counting from 1. The next
    // occurrence carries count + 1; once the count reaches the
    // limit, no next occurrence is made.
    #[serde(default = "default_recur_count")]
    pub recur_count: u32,
    // For a daily habit: how many days a week it should happen
    // (1 to 7, e.g. Some(3) = "3 times a week"). None means no
    // weekly goal — the daily streak is the measure. Carried to
    // each next occurrence so the goal survives ticking it off.
    #[serde(default)]
    pub habit_weekly_target: Option<u32>,
    #[serde(default)]
    pub subtasks: Vec<SubTask>,
    // The day the task was completed, as a local date. Set when the
    // task is ticked done, cleared when it is unticked. Tasks that
    // were completed before this field existed have None here — they
    // count toward no day in the streaks and stats.
    #[serde(default)]
    pub completed_at: Option<NaiveDate>,
    // How long the task takes, in minutes. None means "no estimate":
    // the task contributes nothing to the day's load. Old files have
    // no such field, so they load with None.
    #[serde(default)]
    pub estimate_minutes: Option<u32>,
    // Real time tracked on this task, in seconds (feature 7) —
    // separate from the estimate above. `tracking_since` is set
    // while the timer runs: the local date and time it was started.
    // Both survive a restart: a timer left running keeps counting
    // from `tracking_since` when the app loads again.
    #[serde(default)]
    pub tracked_seconds: u64,
    #[serde(default)]
    pub tracking_since: Option<NaiveDateTime>,
    // Labels on the task, e.g. ["groceries", "sems"]. Old files have
    // no such field, so they load with an empty list.
    #[serde(default)]
    pub tags: Vec<String>,
    // Whether the task is filed away in the Archive. Only a done
    // task can be archived — the status rules in `set_status`
    // enforce that. Old files have no such field, so they load with
    // false.
    #[serde(default)]
    pub archived: bool,
    // The day the task was created. Open tasks sitting untouched
    // for more than two weeks get a gentle "sitting Xd" nudge.
    // Old files have no such field: on first load under this
    // schema the app backfills today (after a safety backup), so
    // existing tasks only become "stale" two weeks from then —
    // never instantly.
    #[serde(default)]
    pub created_at: Option<NaiveDate>,
    // A stable identity that survives reordering, editing and
    // deletion of other tasks — dependencies point at ids, never
    // at list positions. Old files have no id; on first load each
    // task gets one (after a safety backup).
    #[serde(default)]
    pub id: String,
    // Ids of tasks that must be finished before this one can
    // start. Empty means nothing blocks it. A blocker that is
    // done (or deleted) no longer blocks.
    #[serde(default)]
    pub blocked_by: Vec<String>,
    // Day planner: the day this task is planned for and the start
    // time as minutes from midnight (9:30 = 570). Both None means
    // not planned. The duration comes from the estimate.
    #[serde(default)]
    pub planned_date: Option<NaiveDate>,
    #[serde(default)]
    pub planned_minutes: Option<u32>,
}

#[allow(dead_code)]
impl Task {
    pub fn new(
        title: String,
        due: Option<NaiveDate>,
        priority: Priority,
        category: String,
        reminder: Option<NaiveDateTime>,
        recurrence: Recurrence,
    ) -> Self {
        Self {
            title,
            done: false,
            doing: false,
            due,
            priority,
            category,
            description: String::new(),
            attachments: Vec::new(),
            reminder,
            reminder_fired: false,
            recurrence,
            recur_from_completion: false,
            recur_skip_missed: false,
            recur_end: None,
            recur_limit: None,
            recur_count: 1,
            habit_weekly_target: None,
            subtasks: Vec::new(),
            completed_at: None,
            estimate_minutes: None,
            tracked_seconds: 0,
            tracking_since: None,
            tags: Vec::new(),
            archived: false,
            created_at: Some(today()),
            id: new_task_id(),
            blocked_by: Vec::new(),
            planned_date: None,
            planned_minutes: None,
        }
    }

    // Which column of the board this task belongs to: "todo",
    // "doing" or "done". Done wins over doing — a done task is
    // never doing (see `set_status`).
    pub fn status(&self) -> &'static str {
        if self.done {
            "done"
        } else if self.doing {
            "doing"
        } else {
            "todo"
        }
    }

    // Set the task's status, keeping the fields consistent — this is
    // the one place the rules live:
    // - done: not doing, and the completion date is kept (or stamped
    //   today when it has none);
    // - doing: not done, no completion date;
    // - to do: neither done nor doing, no completion date — and not
    //   archived either, because only a done task can be archived.
    pub fn set_status(&mut self, done: bool, doing: bool, today: NaiveDate) {
        if done {
            self.done = true;
            self.doing = false;
            if self.completed_at.is_none() {
                self.completed_at = Some(today);
            }
        } else {
            self.done = false;
            self.doing = doing;
            self.completed_at = None;
            self.archived = false;
        }
    }

    // Tick the task done (or back to not done), and stamp the day it
    // was completed. Unticking clears the stamp, so a task only ever
    // counts toward the day it was actually finished on. A done task
    // is never doing, and unticking cannot start it.
    pub fn toggle_done(&mut self, today: NaiveDate) {
        self.set_status(!self.done, false, today);
    }

    // Is this task overdue? A task is overdue when it has a due date
    // in the past and it is not done yet.
    pub fn is_overdue(&self, today: NaiveDate) -> bool {
        !self.done && self.due.map_or(false, |due| due < today)
    }

    // How many sub-tasks are done, out of how many there are.
    // Returns (done, total), e.g. (2, 3) for "2/3 done".
    pub fn subtask_progress(&self) -> (usize, usize) {
        let total = self.subtasks.len();
        let done = self.subtasks.iter().filter(|s| s.done).count();
        (done, total)
    }

    // Is the time-tracking timer running on this task?
    pub fn is_tracking(&self) -> bool {
        self.tracking_since.is_some()
    }

    // Start the timer. Starting a timer that is already running does
    // nothing — the start time is kept, so no time is lost.
    pub fn start_tracking(&mut self, at: NaiveDateTime) {
        if self.tracking_since.is_none() {
            self.tracking_since = Some(at);
        }
    }

    // Stop the timer and bank the time since it started. Returns the
    // seconds banked this stop (0 when the timer was not running).
    // A stop time before the start (clock moved backwards) banks
    // nothing, instead of going negative.
    pub fn stop_tracking(&mut self, at: NaiveDateTime) -> u64 {
        let Some(since) = self.tracking_since else {
            return 0;
        };
        self.tracking_since = None;
        let secs = (at - since).num_seconds().max(0) as u64;
        self.tracked_seconds += secs;
        secs
    }

    // Total tracked time in seconds, including the session running
    // right now (counted from `tracking_since` up to `at`).
    pub fn tracked_total(&self, at: NaiveDateTime) -> u64 {
        match self.tracking_since {
            Some(since) => {
                self.tracked_seconds + (at - since).num_seconds().max(0) as u64
            }
            None => self.tracked_seconds,
        }
    }

    // The next occurrence of this task, for when it is ticked done.
    // Returns None when the task does not repeat, or when the next
    // due date would fall past its repeat-until day. The new task is
    // a fresh copy: not done, due date moved forward by one interval,
    // reminder moved forward the same way, sub-tasks reset to undone,
    // and no completion date (it has not been done yet). The
    // completed task itself is left as it is. The repeat options
    // carry over, so the chain keeps the same rules.
    pub fn next_occurrence(&self, today: NaiveDate) -> Option<Task> {
        if self.recurrence == Recurrence::None {
            return None;
        }
        // From the completion day when asked, else from the old due
        // date (or today when there is none).
        let base_due = if self.recur_from_completion {
            today
        } else {
            self.due.unwrap_or(today)
        };
        let mut next_due = self.recurrence.advance_date(base_due)?;
        let mut next_reminder = match self.reminder {
            Some(dt) => self.recurrence.advance_datetime(dt),
            None => None,
        };
        // Skip missed occurrences: keep moving forward by whole
        // intervals until the next due date is after today. Today
        // itself is covered by the completion that just happened, so
        // a next occurrence due today would ask for the task twice
        // in one day. The reminder follows the same way, so a stale
        // reminder from a missed occurrence never fires at once.
        if self.recur_skip_missed {
            while next_due <= today {
                next_due = self.recurrence.advance_date(next_due)?;
            }
            while let Some(dt) = next_reminder {
                if dt.date() > today {
                    break;
                }
                next_reminder = self.recurrence.advance_datetime(dt);
            }
        }
        // The occurrence limit: this task is occurrence
        // `recur_count` of `recur_limit` in total, so once the
        // count reaches the limit there is no next occurrence.
        if let Some(limit) = self.recur_limit {
            if self.recur_count >= limit {
                return None;
            }
        }
        // Past the repeat-until day, the task stops repeating.
        if let Some(end) = self.recur_end {
            if next_due > end {
                return None;
            }
        }
        Some(Task {
            title: self.title.clone(),
            done: false,
            // A fresh occurrence has not been started yet.
            doing: false,
            due: Some(next_due),
            priority: self.priority,
            category: self.category.clone(),
            description: self.description.clone(),
            // The next occurrence refers to the same stored files:
            // the copies in the attachments folder are shared, and
            // removing an attachment from one task never deletes the
            // file itself.
            attachments: self.attachments.clone(),
            reminder: next_reminder,
            reminder_fired: false,
            recurrence: self.recurrence,
            recur_from_completion: self.recur_from_completion,
            recur_skip_missed: self.recur_skip_missed,
            recur_end: self.recur_end,
            recur_limit: self.recur_limit,
            recur_count: self.recur_count + 1,
            habit_weekly_target: self.habit_weekly_target,
            subtasks: self
                .subtasks
                .iter()
                .map(|s| SubTask::new(s.title.clone()))
                .collect(),
            // Not done yet, so no completion date.
            completed_at: None,
            // The next occurrence takes the same time as this one.
            estimate_minutes: self.estimate_minutes,
            // A fresh occurrence has no tracked time yet.
            tracked_seconds: 0,
            tracking_since: None,
            // The next occurrence keeps the same labels.
            tags: self.tags.clone(),
            // A fresh occurrence is not filed away.
            archived: false,
            // A fresh occurrence is new, not stale.
            created_at: Some(today),
            // A fresh occurrence is its own task, and completing
            // the old one means it is not blocked any more.
            id: new_task_id(),
            blocked_by: Vec::new(),
            planned_date: None,
            planned_minutes: None,
        })
    }
}

// ---- Bulk actions (feature: multi-select) ----
// The page sends a set of indices; these apply one action to all of
// them. Indices are validated by the caller (the command) — the
// functions below assume every index exists. Duplicates are
// harmless: each action is idempotent per task, and delete sorts
// descending so earlier removals never shift later indices.

// Spawn the next occurrence of a just-completed recurring task,
// unless it is already waiting (same title, same repeat, same next
// due date, not done yet) — one completion, one next occurrence,
// however often the task is ticked back and forth.
pub fn spawn_next_occurrence(tasks: &mut Vec<Task>, index: usize, today: NaiveDate) {
    let Some(next) = tasks[index].next_occurrence(today) else {
        return;
    };
    let exists = tasks.iter().any(|t| {
        !t.done
            && !t.archived
            && t.title == next.title
            && t.recurrence == next.recurrence
            && t.due == next.due
    });
    if !exists {
        tasks.push(next);
    }
}

// Complete every selected task. Already-done tasks are left alone
// (no second completion date, no extra occurrence). Recurring
// tasks spawn their next occurrence, like a single tick does.
pub fn bulk_complete(tasks: &mut Vec<Task>, indices: &[usize], today: NaiveDate) {
    // Collect first: spawning appends to the list, and the indices
    // must keep pointing at the tasks the user selected.
    let targets: Vec<usize> = indices
        .iter()
        .copied()
        .filter(|&i| i < tasks.len() && !tasks[i].done)
        .collect();
    for i in targets {
        tasks[i].set_status(true, false, today);
        spawn_next_occurrence(tasks, i, today);
    }
}

// Delete every selected task.
pub fn bulk_delete(tasks: &mut Vec<Task>, indices: &[usize]) {
    let mut sorted: Vec<usize> = indices
        .iter()
        .copied()
        .filter(|&i| i < tasks.len())
        .collect();
    sorted.sort_unstable();
    sorted.dedup();
    for i in sorted.into_iter().rev() {
        tasks.remove(i);
    }
}

// Move every selected task to a category (list).
pub fn bulk_set_category(tasks: &mut [Task], indices: &[usize], category: &str) {
    let category = category.trim();
    if category.is_empty() {
        return;
    }
    for &i in indices {
        if let Some(t) = tasks.get_mut(i) {
            t.category = category.to_string();
        }
    }
}

// Add one tag to every selected task (normalised like everywhere;
// a task that already carries it keeps a single copy).
pub fn bulk_add_tag(tasks: &mut [Task], indices: &[usize], tag: &str) {
    let tag = normalize_tags(&[tag.to_string()]);
    let Some(tag) = tag.into_iter().next() else {
        return;
    };
    for &i in indices {
        if let Some(t) = tasks.get_mut(i) {
            if !t.tags.contains(&tag) {
                t.tags.push(tag.clone());
                t.tags = normalize_tags(&t.tags);
            }
        }
    }
}

// Set the priority of every selected task.
pub fn bulk_set_priority(tasks: &mut [Task], indices: &[usize], priority: Priority) {
    for &i in indices {
        if let Some(t) = tasks.get_mut(i) {
            t.priority = priority;
        }
    }
}

// A reusable task shape: the fields of a task, saved on their own so
// the user can create a new task from them again and again. Stored in
// templates.json next to tasks.json. The name is the template's key —
// saving a template with a name that already exists overwrites it.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Template {
    pub name: String,
    pub title: String,
    pub description: String,
    pub priority: Priority,
    pub category: String,
    pub tags: Vec<String>,
    pub estimate_minutes: Option<u32>,
    // Sub-task titles, all not-done when a task is created from the
    // template.
    pub subtasks: Vec<String>,
    pub recurrence: Recurrence,
    // Total occurrences for a repeating template task, like the
    // task's own limit. None means it repeats for ever.
    #[serde(default)]
    pub recur_limit: Option<u32>,
    // Days from today when a task is created from the template
    // (7 = due next week). None means "no due date".
    pub due_offset_days: Option<i64>,
    // Project templates: several tasks at once, each with its own
    // relative due date (+1d, +3d, +1w…). Empty means a classic
    // single-task template (the fields above). Old template files
    // have no items and keep working as single tasks.
    #[serde(default)]
    pub items: Vec<TemplateItem>,
}

// One task inside a project template. Its due date is relative:
// due_offset_days from the day the template is applied.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct TemplateItem {
    pub title: String,
    pub description: String,
    pub priority: Priority,
    pub category: String,
    pub tags: Vec<String>,
    pub estimate_minutes: Option<u32>,
    pub subtasks: Vec<String>,
    pub due_offset_days: Option<i64>,
}

#[allow(dead_code)]
impl Template {
    // Build a template from a task: the template keeps the task's
    // shape, and the due date becomes "N days from today" so the
    // template stays reusable. A task due in the past counts as due
    // today (an overdue template would create overdue tasks).
    pub fn from_task(name: String, task: &Task, today: NaiveDate) -> Self {
        let due_offset_days = task.due.map(|due| (due - today).num_days().max(0));
        Self {
            name,
            title: task.title.clone(),
            description: task.description.clone(),
            priority: task.priority,
            category: task.category.clone(),
            tags: normalize_tags(&task.tags),
            estimate_minutes: task.estimate_minutes,
            subtasks: task.subtasks.iter().map(|s| s.title.clone()).collect(),
            recurrence: task.recurrence,
            recur_limit: task.recur_limit,
            due_offset_days,
            items: Vec::new(),
        }
    }

    // Check a template before it is stored: it needs a name, and the
    // estimate must be a positive amount of minutes, at most a day.
    pub fn validate(&self) -> Result<(), String> {
        if self.name.trim().is_empty() {
            return Err("Give the template a name.".to_string());
        }
        validate_estimate_minutes(self.estimate_minutes)
            .map_err(|_| "Estimate must be between 1 and 1440 minutes.".to_string())?;
        for item in &self.items {
            if item.title.trim().is_empty() {
                return Err("Every template task needs a name.".to_string());
            }
            validate_estimate_minutes(item.estimate_minutes)
                .map_err(|_| "Estimate must be between 1 and 1440 minutes.".to_string())?;
        }
        Ok(())
    }

    // Create a fresh task from this template. The due date is today
    // plus the offset (or none); the reminder is none; the task is
    // not done, not doing, and has no completion date or attachments.
    pub fn to_task(&self, today: NaiveDate) -> Task {
        let due = self
            .due_offset_days
            .and_then(|days| today.checked_add_days(chrono::Days::new(days.max(0) as u64)));
        let mut task = Task::new(
            self.title.clone(),
            due,
            self.priority,
            if self.category.trim().is_empty() {
                "Other".to_string()
            } else {
                self.category.trim().to_string()
            },
            None,
            self.recurrence,
        );
        task.description = self.description.clone();
        task.recur_limit = self.recur_limit.filter(|&n| n >= 1);
        task.tags = normalize_tags(&self.tags);
        // A template saved by hand with a bad estimate still makes a
        // task — it just gets no estimate, instead of failing.
        task.estimate_minutes = validate_estimate_minutes(self.estimate_minutes).unwrap_or(None);
        task.subtasks = self
            .subtasks
            .iter()
            .map(|t| SubTask::new(t.clone()))
            .collect();
        task
    }

    // Build a project template from several tasks: each keeps its
    // shape, and its due date becomes "N days from today" (a past
    // due date counts as today, no due date stays none).
    pub fn from_tasks(name: String, tasks: &[Task], today: NaiveDate) -> Self {
        let items = tasks
            .iter()
            .map(|task| TemplateItem {
                title: task.title.clone(),
                description: task.description.clone(),
                priority: task.priority,
                category: task.category.clone(),
                tags: normalize_tags(&task.tags),
                estimate_minutes: task.estimate_minutes,
                subtasks: task.subtasks.iter().map(|s| s.title.clone()).collect(),
                due_offset_days: task.due.map(|due| (due - today).num_days().max(0)),
            })
            .collect();
        Self {
            name,
            items,
            ..Self::default()
        }
    }

    // Create the fresh tasks this template makes: one per item
    // (due dates relative to today), or the single classic task
    // when there are no items.
    pub fn to_tasks(&self, today: NaiveDate) -> Vec<Task> {
        if self.items.is_empty() {
            return vec![self.to_task(today)];
        }
        self.items
            .iter()
            .map(|item| {
                let due = item.due_offset_days.and_then(|days| {
                    today.checked_add_days(chrono::Days::new(days.max(0) as u64))
                });
                let mut task = Task::new(
                    item.title.clone(),
                    due,
                    item.priority,
                    if item.category.trim().is_empty() {
                        "Other".to_string()
                    } else {
                        item.category.trim().to_string()
                    },
                    None,
                    Recurrence::None,
                );
                task.description = item.description.clone();
                task.tags = normalize_tags(&item.tags);
                task.estimate_minutes =
                    validate_estimate_minutes(item.estimate_minutes).unwrap_or(None);
                task.subtasks = item
                    .subtasks
                    .iter()
                    .map(|t| SubTask::new(t.clone()))
                    .collect();
                task
            })
            .collect()
    }
}

// Save a template: a template with the same name overwrites the one
// that is there (the name is the key); a new name appends it.
pub fn upsert_template(templates: &mut Vec<Template>, template: Template) {
    if let Some(existing) = templates.iter_mut().find(|t| t.name == template.name) {
        *existing = template;
    } else {
        templates.push(template);
    }
}

// Where the templates file lives: <data dir>/todo-app/templates.json
pub fn templates_path() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join("todo-app").join("templates.json"))
}

// Load the templates. A missing or broken file just means "no
// templates yet".
pub fn load_templates() -> Vec<Template> {
    let Some(path) = templates_path() else {
        return Vec::new();
    };
    let Ok(contents) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str(&contents).unwrap_or_default()
}

// Write the templates to the JSON file.
pub fn save_templates(templates: &[Template]) {
    if let Some(path) = templates_path() {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(templates) {
            let _ = write_atomic(&path, &json);
        }
    }
}

// A saved filter view (feature 9): the filter state as the user left
// it, under a name, so it can be applied again from the sidebar.
// `view` is the view name ("today", "upcoming", "overdue", "all",
// "completed", "board", "archive", "calendar", "stats"); `filter`
// is the All-view tab ("all", "active", "done"); `category` is a
// category name or "All"; `tag` is a tag without '#' or None.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct SavedView {
    pub name: String,
    pub view: String,
    pub filter: String,
    pub category: String,
    pub tag: Option<String>,
    pub sort_mode: SortMode,
}

#[allow(dead_code)]
impl SavedView {
    // Check a view before it is stored: it needs a name, and the
    // view and filter must be ones the app knows.
    pub fn validate(&self) -> Result<(), String> {
        if self.name.trim().is_empty() {
            return Err("Give the view a name.".to_string());
        }
        const VIEWS: [&str; 12] = [
            "today", "upcoming", "overdue", "all", "completed", "board", "archive", "calendar",
            "stats", "review", "habits", "planner",
        ];
        if !VIEWS.contains(&self.view.as_str()) {
            return Err("That view does not exist.".to_string());
        }
        if !["all", "active", "done"].contains(&self.filter.as_str()) {
            return Err("That filter does not exist.".to_string());
        }
        Ok(())
    }
}

// Save a view: a view with the same name overwrites the one that is
// there (the name is the key); a new name appends it.
pub fn upsert_view(views: &mut Vec<SavedView>, view: SavedView) {
    if let Some(existing) = views.iter_mut().find(|v| v.name == view.name) {
        *existing = view;
    } else {
        views.push(view);
    }
}

// Where the saved views file lives: <data dir>/todo-app/views.json
pub fn views_path() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join("todo-app").join("views.json"))
}

// Load the saved views. A missing or broken file just means "no
// saved views yet".
pub fn load_views() -> Vec<SavedView> {
    let Some(path) = views_path() else {
        return Vec::new();
    };
    let Ok(contents) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str(&contents).unwrap_or_default()
}

// Write the saved views to the JSON file.
pub fn save_views(views: &[SavedView]) {
    if let Some(path) = views_path() {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(views) {
            let _ = write_atomic(&path, &json);
        }
    }
}

// The most tags a task may carry, and the longest a tag may be.
// Extra tags (or extra characters) are dropped, never an error.
pub const MAX_TAGS: usize = 10;
pub const MAX_TAG_LEN: usize = 30;

// Clean up tags before they are stored, the same way everywhere:
// trim, lowercase, drop a leading '#', keep only letters, digits,
// '-' and '_', drop empties and duplicates (first occurrence wins),
// at most 10 tags, each at most 30 characters. Never an error — a
// messy tag is tidied up, never rejected.
pub fn normalize_tags(tags: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for raw in tags {
        let mut tag = raw.trim().to_lowercase();
        if let Some(stripped) = tag.strip_prefix('#') {
            tag = stripped.to_string();
        }
        let tag: String = tag
            .chars()
            .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        let tag: String = tag.chars().take(MAX_TAG_LEN).collect();
        if tag.is_empty() || out.contains(&tag) {
            continue;
        }
        out.push(tag);
        if out.len() >= MAX_TAGS {
            break;
        }
    }
    out
}

// Check an estimate before it is stored: None means "no estimate",
// and a number must be a positive amount of minutes, at most a full
// day (1440). Anything else is rejected, so a bad value can never be
// saved on a task.
pub fn validate_estimate_minutes(value: Option<u32>) -> Result<Option<u32>, ()> {
    match value {
        None => Ok(None),
        Some(minutes) if (1..=1440).contains(&minutes) => Ok(Some(minutes)),
        Some(_) => Err(()),
    }
}

// Today's date (local time), used for the header and for "overdue".
pub fn today() -> NaiveDate {
    chrono::Local::now().date_naive()
}

// Fill in a creation date for tasks that have none (files from
// before the field existed). Returns true when anything changed,
// so the caller can take a safety backup before saving the new
// schema. Backfilled tasks get `today`, so they only count as
// stale two weeks from the upgrade — never instantly.
pub fn backfill_created_at(tasks: &mut [Task], today: NaiveDate) -> bool {
    let mut changed = false;
    for task in tasks.iter_mut() {
        if task.created_at.is_none() {
            task.created_at = Some(today);
            changed = true;
        }
    }
    changed
}

// How many days an open task has been sitting: created more than
// 14 days ago and still not done. None when the task is done,
// archived, young, or has no creation date.
pub fn stale_days(task: &Task, today: NaiveDate) -> Option<i64> {
    if task.done || task.archived {
        return None;
    }
    let created = task.created_at?;
    let days = (today - created).num_days();
    if days > 14 {
        Some(days)
    } else {
        None
    }
}

// Give every task a unique stable id: fill in missing ones and
// reassign duplicates (the first task keeps the id, later copies
// get a fresh one). Returns true when anything changed.
pub fn backfill_ids(tasks: &mut [Task]) -> bool {
    let mut seen = std::collections::HashSet::new();
    let mut changed = false;
    for task in tasks.iter_mut() {
        if task.id.trim().is_empty() || !seen.insert(task.id.clone()) {
            task.id = new_task_id();
            seen.insert(task.id.clone());
            changed = true;
        }
    }
    changed
}

// Is this task waiting on an unfinished blocker? A blocker that
// is done or no longer exists does not block. Done tasks are
// never blocked.
pub fn is_blocked(task: &Task, tasks: &[Task]) -> bool {
    if task.done || task.blocked_by.is_empty() {
        return false;
    }
    task.blocked_by.iter().any(|id| {
        tasks
            .iter()
            .find(|t| &t.id == id)
            .map(|blocker| !blocker.done)
            .unwrap_or(false)
    })
}

// Would giving `task_id` these blockers make tasks block each
// other in a circle? Follows blocked_by edges from each proposed
// blocker; reaching task_id again means a cycle. A task blocking
// itself is a cycle of one.
pub fn would_create_cycle(tasks: &[Task], task_id: &str, blocked_by: &[String]) -> bool {
    let mut stack: Vec<&str> = blocked_by.iter().map(|s| s.as_str()).collect();
    let mut visited = std::collections::HashSet::new();
    while let Some(id) = stack.pop() {
        if id == task_id {
            return true;
        }
        if !visited.insert(id) {
            continue;
        }
        if let Some(task) = tasks.iter().find(|t| t.id == id) {
            for next in &task.blocked_by {
                stack.push(next.as_str());
            }
        }
    }
    false
}

// Clean a proposed blocked_by list: drop blanks, duplicates, the
// task itself, and ids that do not exist.
pub fn clean_blocked_by(tasks: &[Task], task_id: &str, blocked_by: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for id in blocked_by {
        let id = id.trim();
        if id.is_empty() || id == task_id || out.iter().any(|x| x == id) {
            continue;
        }
        if tasks.iter().any(|t| t.id == id) {
            out.push(id.to_string());
        }
    }
    out
}

// The current local date and time, used for reminders.
pub fn now() -> NaiveDateTime {
    chrono::Local::now().naive_local()
}

// How many seconds of the span [start, end] fall on end's own day
// (from midnight to end). A timer started yesterday and stopped
// today only counts today's part toward today — the rest belongs to
// yesterday. A span ending before it starts counts as 0.
pub fn seconds_today_since(start: NaiveDateTime, end: NaiveDateTime) -> u64 {
    let Some(day_start) = end.date().and_hms_opt(0, 0, 0) else {
        return 0;
    };
    let from = start.max(day_start);
    if end <= from {
        return 0;
    }
    (end - from).num_seconds().max(0) as u64
}

// Read a due date typed as "YYYY-MM-DD", e.g. "2026-12-05".
// - empty text means "no due date"       -> Ok(None)
// - a valid date                        -> Ok(Some(date))
// - anything else                       -> Err, the text is not a date
pub fn parse_due_date(text: &str) -> Result<Option<NaiveDate>, ()> {
    let text = text.trim();
    if text.is_empty() {
        return Ok(None);
    }
    NaiveDate::parse_from_str(text, "%Y-%m-%d")
        .map(Some)
        .map_err(|_| ())
}

// Read a reminder typed as "YYYY-MM-DD HH:MM", e.g. "2026-12-01 09:30".
// - empty text means "no reminder"       -> Ok(None)
// - a valid date and time               -> Ok(Some(datetime))
// - anything else                       -> Err, the text is not a reminder
pub fn parse_reminder(text: &str) -> Result<Option<NaiveDateTime>, ()> {
    let text = text.trim();
    if text.is_empty() {
        return Ok(None);
    }
    NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M")
        .map(Some)
        .map_err(|_| ())
}

// Where the tasks file lives: <data dir>/todo-app/tasks.json
// (on Linux that is ~/.local/share/todo-app/tasks.json).
pub fn tasks_path() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join("todo-app").join("tasks.json"))
}

// Load the task list from the JSON file.
// A missing or broken file just means "start with an empty list".
// Parse a tasks file's contents. Kept separate from the file
// reading so the corrupt-file path is testable.
pub fn parse_tasks(text: &str) -> Result<Vec<Task>, String> {
    serde_json::from_str(text).map_err(|e| e.to_string())
}

// What loading the tasks file found. `corrupt_file` is set when
// the file existed but could not be read as a task list: the bad
// file is moved aside (never overwritten by a later save) and the
// page offers to restore the latest automatic backup instead of
// silently starting empty.
pub struct LoadResult {
    pub tasks: Vec<Task>,
    pub corrupt_file: Option<String>,
}

pub fn load_tasks_detailed() -> LoadResult {
    let Some(path) = tasks_path() else {
        return LoadResult { tasks: Vec::new(), corrupt_file: None };
    };
    let contents = match fs::read_to_string(&path) {
        Ok(c) => c,
        // No file yet (first run) is not corruption.
        Err(_) => return LoadResult { tasks: Vec::new(), corrupt_file: None },
    };
    match parse_tasks(&contents) {
        Ok(tasks) => LoadResult { tasks, corrupt_file: None },
        Err(_) => {
            // Move the corrupt file aside with a timestamp, so the
            // next save cannot destroy whatever might be recovered
            // from it by hand.
            let stamp = now().format("%Y%m%d-%H%M%S");
            let moved_name = format!("tasks-corrupt-{stamp}.json");
            let moved_path = path.with_file_name(&moved_name);
            let shown = if fs::rename(&path, &moved_path).is_ok() {
                moved_name
            } else {
                "tasks.json (could not be moved aside)".to_string()
            };
            LoadResult { tasks: Vec::new(), corrupt_file: Some(shown) }
        }
    }
}

pub fn load_tasks() -> Vec<Task> {
    load_tasks_detailed().tasks
}

// Write a file atomically: write to a temp file beside it, then
// rename over the target. A crash or power loss mid-write can
// never leave a half-written (corrupt) tasks/settings file —
// the old file stays intact until the new one is complete.
pub fn write_atomic(path: &std::path::Path, contents: &str) -> std::io::Result<()> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, contents)?;
    fs::rename(&tmp, path)
}

// Write the current task list to the JSON file.
pub fn save_tasks(tasks: &[Task]) {
    if let Some(path) = tasks_path() {
        // Make sure the folder exists, e.g. ~/.local/share/todo-app/
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        // If writing fails we just ignore it: the app keeps working,
        // the tasks just won't be saved this time.
        if let Ok(json) = serde_json::to_string_pretty(tasks) {
            let _ = write_atomic(&path, &json);
        }
    }
    // A backup costs nothing when one was already made today, and
    // it is the only copy when tasks.json itself is lost or broken.
    maybe_backup_tasks(tasks);
}

// Where automatic backups live: <data dir>/todo-app/backups/
pub fn backups_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join("todo-app").join("backups"))
}

// How many backups to keep. Older ones are deleted.
pub const MAX_BACKUPS: usize = 10;

// Write a timestamped backup of the task list — but at most one per
// day: if a backup for today already exists, nothing is written and
// the existing path is returned. Returns the backup path on success.
// Failures are silent (a backup must never break saving).
pub fn maybe_backup_tasks(tasks: &[Task]) -> Option<PathBuf> {
    let dir = backups_dir()?;
    let today = today().format("%Y-%m-%d").to_string();
    backup_tasks_in(tasks, &dir, &today)
}

// The same, but with the folder and the day given — used by the
// tests so they can use a temporary folder and a fixed day.
pub fn backup_tasks_in(tasks: &[Task], dir: &std::path::Path, today: &str) -> Option<PathBuf> {
    let _ = fs::create_dir_all(dir);
    let prefix = format!("tasks-{today}");
    // One backup per day: if today's is already there, keep it.
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            if entry
                .file_name()
                .to_string_lossy()
                .starts_with(&prefix)
            {
                return Some(entry.path());
            }
        }
    }
    // The file name carries the day (from the caller) and the time
    // of day (from the clock): two different days never share a
    // name, and two backups on the same day never happen — the
    // prefix check above returns the existing one first.
    let time = now().format("%H%M%S").to_string();
    let path = dir.join(format!("tasks-{today}-{time}.json"));
    let json = serde_json::to_string_pretty(tasks).ok()?;
    fs::write(&path, json).ok()?;
    prune_backups_in(dir, MAX_BACKUPS);
    Some(path)
}

// Delete the oldest backups until only `keep` remain (newest first
// by file name — the names carry the timestamp, so sorting the names
// sorts by time). A folder that cannot be read is left alone.
pub fn prune_backups_in(dir: &std::path::Path, keep: usize) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut names: Vec<String> = entries
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| n.starts_with("tasks-") && n.ends_with(".json"))
        .collect();
    names.sort();
    if names.len() <= keep {
        return;
    }
    for old in names.iter().take(names.len() - keep) {
        let _ = fs::remove_file(dir.join(old));
    }
}

// One automatic backup, as listed on the Settings page.
#[derive(Debug, Clone, Serialize)]
pub struct BackupInfo {
    // The file name, e.g. "tasks-2026-12-06-093015.json".
    pub name: String,
    // The day the backup was made, from the file name.
    pub date: String,
    pub size_bytes: u64,
    // How many tasks the backup holds, when the file still parses.
    pub task_count: Option<usize>,
}

// List the automatic backups, newest first. A backup that cannot
// be read is skipped — the list is informational, never fatal.
pub fn list_backups() -> Vec<BackupInfo> {
    let Some(dir) = backups_dir() else {
        return Vec::new();
    };
    list_backups_in(&dir)
}

// The same, but with the folder given — used by the tests.
pub fn list_backups_in(dir: &std::path::Path) -> Vec<BackupInfo> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| n.starts_with("tasks-") && n.ends_with(".json"))
        .collect();
    // The names carry the timestamp, so sorting them sorts by time.
    names.sort();
    names.reverse();
    names
        .iter()
        .filter_map(|name| {
            let path = dir.join(name);
            let meta = fs::metadata(&path).ok()?;
            let date = backup_date(name).to_string();
            let task_count = fs::read_to_string(&path)
                .ok()
                .and_then(|text| serde_json::from_str::<Vec<serde_json::Value>>(&text).ok())
                .map(|list| list.len());
            Some(BackupInfo {
                name: name.clone(),
                date,
                size_bytes: meta.len(),
                task_count,
            })
        })
        .collect()
}

// The day a backup file name carries: "tasks-2026-12-06-093015.json"
// is 2026-12-06; a safety backup ("tasks-before-restore-2026-12-07-…")
// carries its day after the "before-restore-" part.
fn backup_date(name: &str) -> &str {
    let rest = name.strip_prefix("tasks-").unwrap_or(name);
    let rest = rest.strip_prefix("before-restore-").unwrap_or(rest);
    if rest.len() >= 10 {
        &rest[..10]
    } else {
        rest
    }
}

// The path of a backup by file name — but only a plain file name
// inside the backups folder. Anything with a separator, "..", or a
// name that is not a "tasks-*.json" backup is rejected, so a crafted
// name cannot make the app read or replace a file elsewhere.
pub fn backup_file_path(name: &str) -> Option<PathBuf> {
    if name.is_empty()
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
        || !name.starts_with("tasks-")
        || !name.ends_with(".json")
    {
        return None;
    }
    backups_dir().map(|d| d.join(name))
}

// Write a safety copy of the current tasks before a restore
// replaces them. Unlike the daily backup this always writes a new
// file, so the state being replaced is never lost. The name keeps it
// out of the one-per-day rule (it is not "tasks-YYYY-MM-DD-…").
pub fn write_safety_backup(tasks: &[Task]) -> Option<PathBuf> {
    let dir = backups_dir()?;
    write_safety_backup_in(tasks, &dir)
}

// The same, but with the folder given — used by the tests.
pub fn write_safety_backup_in(tasks: &[Task], dir: &std::path::Path) -> Option<PathBuf> {
    let _ = fs::create_dir_all(dir);
    let stamp = now().format("%Y-%m-%d-%H%M%S").to_string();
    let path = dir.join(format!("tasks-before-restore-{stamp}.json"));
    let json = serde_json::to_string_pretty(tasks).ok()?;
    fs::write(&path, json).ok()?;
    Some(path)
}

// Where the settings file lives: <data dir>/todo-app/settings.json
pub fn settings_path() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join("todo-app").join("settings.json"))
}

// Load the settings. A missing or broken file just means the defaults.
pub fn load_settings() -> Settings {
    let Some(path) = settings_path() else {
        return Settings::default();
    };
    let Ok(contents) = fs::read_to_string(path) else {
        return Settings::default();
    };
    Settings::from_json(&contents)
}

// Write the settings to the JSON file.
pub fn save_settings(settings: &Settings) {
    if let Some(path) = settings_path() {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = write_atomic(&path, &settings.to_json());
    }
}

// Where an export goes: <data dir>/todo-app/tasks-export.json
pub fn export_path() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join("todo-app").join("tasks-export.json"))
}

// Write all tasks to the export file. Returns the path on success,
// so the app can tell the user where the file went.
pub fn export_tasks(tasks: &[Task]) -> Option<PathBuf> {
    let path = export_path()?;
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let json = serde_json::to_string_pretty(tasks).ok()?;
    fs::write(&path, json).ok()?;
    Some(path)
}

// A list export file name from the page: only a plain file name
// ending in .md or .txt, no folders, no leading dot. Anything
// else is refused, so the page can never write outside the data
// folder through this command.
pub fn valid_list_export_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    (lower.ends_with(".md") || lower.ends_with(".txt"))
        && name.len() > 3
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

// Write one exported list (Markdown or plain text, composed by the
// page from the current view) into the data folder.
pub fn export_list_file(name: &str, content: &str) -> Option<PathBuf> {
    if !valid_list_export_name(name) {
        return None;
    }
    let dir = dirs::data_dir()?.join("todo-app");
    fs::create_dir_all(&dir).ok()?;
    let path = dir.join(name);
    fs::write(&path, content).ok()?;
    Some(path)
}

// One CSV field: quoted (with doubled quotes) when it contains a
// comma, a quote or a line break, plain otherwise.
pub fn csv_field(value: &str) -> String {
    if value.contains(',') || value.contains('"') || value.contains('\n') || value.contains('\r')
    {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

// The task list as CSV text: one task per line, with a header row.
// Tags are joined with "; " so the comma separator is never
// confused. The same quoting rule as `csv_field` applies.
pub fn tasks_to_csv(tasks: &[Task]) -> String {
    let mut out = String::from(
        "Title,Done,Due,Priority,Category,Description,Estimate (minutes),Tags,Completed at,Archived\n",
    );
    for t in tasks {
        let row = [
            csv_field(&t.title),
            csv_field(if t.done { "yes" } else { "no" }),
            csv_field(&t.due.map(|d| d.to_string()).unwrap_or_default()),
            csv_field(t.priority.label()),
            csv_field(&t.category),
            csv_field(&t.description),
            csv_field(
                &t.estimate_minutes
                    .map(|m| m.to_string())
                    .unwrap_or_default(),
            ),
            csv_field(&t.tags.join("; ")),
            csv_field(&t.completed_at.map(|d| d.to_string()).unwrap_or_default()),
            csv_field(if t.archived { "yes" } else { "no" }),
        ];
        out.push_str(&row.join(","));
        out.push('\n');
    }
    out
}

// Where the CSV export goes: <data dir>/todo-app/tasks-export.csv
pub fn export_csv_path() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join("todo-app").join("tasks-export.csv"))
}

// Write all tasks to the CSV export file. Returns the path on
// success, so the app can tell the user where the file went.
pub fn export_tasks_csv(tasks: &[Task]) -> Option<PathBuf> {
    let path = export_csv_path()?;
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(&path, tasks_to_csv(tasks)).ok()?;
    Some(path)
}

// ---- CSV import (the reverse of `tasks_to_csv`) ----
// A CSV row parser: fields split on commas outside quotes, a quote
// inside a quoted field is doubled (""), and a quoted field may hold
// commas, quotes and line breaks — the export writes exactly that.
// A line break inside quotes belongs to the field, not the row.
pub fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(c);
            }
        } else if c == '"' && field.is_empty() {
            in_quotes = true;
        } else if c == ',' {
            row.push(std::mem::take(&mut field));
        } else if c == '\r' {
            // CRLF: the \n that follows ends the row; a lone \r does too.
            if chars.peek() == Some(&'\n') {
                chars.next();
            }
            row.push(std::mem::take(&mut field));
            rows.push(std::mem::take(&mut row));
        } else if c == '\n' {
            row.push(std::mem::take(&mut field));
            rows.push(std::mem::take(&mut row));
        } else {
            field.push(c);
        }
    }
    // The last row, when the file does not end with a line break.
    if in_quotes || !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows
}

// One yes/no cell: "yes" (and the lenient "true"/"1"/"x") means yes.
fn csv_yes(value: &str) -> bool {
    matches!(
        value.trim().to_ascii_lowercase().as_str(),
        "yes" | "true" | "1" | "x"
    )
}

fn parse_csv_date(value: &str) -> Option<NaiveDate> {
    let v = value.trim();
    if v.is_empty() {
        return None;
    }
    NaiveDate::parse_from_str(v, "%Y-%m-%d").ok()
}

fn parse_csv_priority(value: &str) -> Priority {
    match value.trim().to_ascii_lowercase().as_str() {
        "high" => Priority::High,
        "low" => Priority::Low,
        _ => Priority::Medium,
    }
}

fn parse_csv_estimate(value: &str) -> Option<u32> {
    let n: u32 = value.trim().parse().ok()?;
    if (1..=1440).contains(&n) {
        Some(n)
    } else {
        None
    }
}

// The export's column order, used when a file has no header row.
const CSV_COLUMNS: [&str; 10] = [
    "title",
    "done",
    "due",
    "priority",
    "category",
    "description",
    "estimate (minutes)",
    "tags",
    "completed at",
    "archived",
];

// Tasks from CSV text, plus how many rows were skipped. The header
// row (when present) names the columns, so files from other apps
// work as long as they use the same column names in any order; a
// file without a header is read in the export's column order. A row
// with an empty title is skipped and counted — one bad row never
// blocks the rest of the file. Bad dates or estimates fall back to
// empty instead of dropping the row.
pub fn tasks_from_csv(text: &str) -> (Vec<Task>, usize) {
    let rows = parse_csv(text);
    if rows.is_empty() {
        return (Vec::new(), 0);
    }
    // A header row names its columns — it holds "title" plus at
    // least one other known column name, in any order. A plain task
    // row never holds two column names, so a task actually titled
    // "Title" is still read as a task. Without a header, the
    // export's column order applies.
    let first = &rows[0];
    let known = |c: &str| {
        let c = c.trim().to_ascii_lowercase();
        c == "estimate" || CSV_COLUMNS.contains(&c.as_str())
    };
    let has_header = first.iter().filter(|c| known(c)).count() >= 2
        && first
            .iter()
            .any(|c| c.trim().eq_ignore_ascii_case("title"));
    let columns: Vec<String> = if has_header {
        first.iter().map(|c| c.trim().to_ascii_lowercase()).collect()
    } else {
        CSV_COLUMNS.iter().map(|c| c.to_string()).collect()
    };
    let col = |row: &[String], name: &str| -> String {
        columns
            .iter()
            .position(|c| c == name)
            .and_then(|i| row.get(i))
            .cloned()
            .unwrap_or_default()
    };
    let start = if has_header { 1 } else { 0 };
    let mut tasks = Vec::new();
    let mut skipped = 0;
    for row in rows.iter().skip(start) {
        // A row of empty cells (a blank line) is not a task.
        if row.iter().all(|c| c.trim().is_empty()) {
            continue;
        }
        let title = col(row, "title").trim().to_string();
        if title.is_empty() {
            skipped += 1;
            continue;
        }
        let done = csv_yes(&col(row, "done"));
        let completed_at = parse_csv_date(&col(row, "completed at"))
            .or_else(|| if done { Some(today()) } else { None });
        let tags = col(row, "tags")
            .split(';')
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect();
        tasks.push(Task {
            title,
            done,
            doing: false,
            due: parse_csv_date(&col(row, "due")),
            priority: parse_csv_priority(&col(row, "priority")),
            category: {
                let c = col(row, "category").trim().to_string();
                if c.is_empty() {
                    default_category()
                } else {
                    c
                }
            },
            description: col(row, "description"),
            attachments: Vec::new(),
            reminder: None,
            reminder_fired: false,
            recurrence: Recurrence::None,
            recur_from_completion: false,
            recur_skip_missed: false,
            recur_end: None,
            recur_limit: None,
            recur_count: 1,
            habit_weekly_target: None,
            subtasks: Vec::new(),
            completed_at,
            estimate_minutes: parse_csv_estimate(&col(row, "estimate (minutes)"))
                .or_else(|| parse_csv_estimate(&col(row, "estimate"))),
            tracked_seconds: 0,
            tracking_since: None,
            tags,
            archived: csv_yes(&col(row, "archived")),
            created_at: Some(today()),
            id: new_task_id(),
            blocked_by: Vec::new(),
            planned_date: None,
            planned_minutes: None,
        });
    }
    (tasks, skipped)
}

#[cfg(test)]
mod tests {
    use super::*;

    // A file saved by v1 of the app only has `title` and `done`.
    // It must still load, with the new fields filled in by default.
    #[test]
    fn v1_file_still_loads() {
        let json =
            r#"[{"title": "Buy milk", "done": false}, {"title": "Call Sara", "done": true}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert_eq!(tasks.len(), 2);
        assert_eq!(tasks[0].title, "Buy milk");
        assert!(!tasks[0].done);
        assert_eq!(tasks[0].due, None);
        assert_eq!(tasks[0].priority, Priority::Medium);
        assert_eq!(tasks[0].category, "Other");
        assert_eq!(tasks[0].description, "");
        assert!(tasks[0].attachments.is_empty());
        assert_eq!(tasks[0].reminder, None);
        assert!(!tasks[0].reminder_fired);
        assert_eq!(tasks[0].recurrence, Recurrence::None);
        assert!(tasks[0].subtasks.is_empty());
        // A v1 file has no completion date either.
        assert_eq!(tasks[0].completed_at, None);
        // And no time estimate either.
        assert_eq!(tasks[0].estimate_minutes, None);
        // And no tracked time either.
        assert_eq!(tasks[0].tracked_seconds, 0);
        assert_eq!(tasks[0].tracking_since, None);
        // And no tags either.
        assert!(tasks[0].tags.is_empty());
        // And not archived either.
        assert!(!tasks[0].archived);
        assert!(!tasks[1].archived);
        assert!(tasks[1].done);
        // And neither of them is doing.
        assert!(!tasks[0].doing);
        assert!(!tasks[1].doing);
    }

    // A file saved by v2 has due dates, priorities and categories but
    // no reminder, recurrence or sub-tasks. Those get their defaults.
    #[test]
    fn v2_file_still_loads() {
        let json = r#"[{"title": "Pay rent", "done": false, "due": "2026-12-01", "priority": "High", "category": "Personal"}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(
            tasks[0].due,
            Some(NaiveDate::from_ymd_opt(2026, 12, 1).unwrap())
        );
        assert_eq!(tasks[0].priority, Priority::High);
        assert_eq!(tasks[0].category, "Personal");
        assert_eq!(tasks[0].description, "");
        assert!(tasks[0].attachments.is_empty());
        assert_eq!(tasks[0].reminder, None);
        assert_eq!(tasks[0].recurrence, Recurrence::None);
        assert!(tasks[0].subtasks.is_empty());
    }

    // A file saved by v3 has a description and attachments. One
    // saved by v1/v2 has neither — those get their defaults, and a
    // description round-trips when it is there.
    #[test]
    fn description_and_attachment_defaults() {
        let json = r#"[{"title": "Old task", "done": false}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert_eq!(tasks[0].description, "");
        assert!(tasks[0].attachments.is_empty());

        let json = r#"[{"title": "New task", "done": false, "description": "Bring the charger", "attachments": [{"stored_name": "photo-123.jpg", "original_name": "photo.jpg"}]}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert_eq!(tasks[0].description, "Bring the charger");
        assert_eq!(tasks[0].attachments.len(), 1);
        assert_eq!(tasks[0].attachments[0].original_name, "photo.jpg");
        assert_eq!(tasks[0].attachments[0].stored_name, "photo-123.jpg");
        // The round trip keeps both fields.
        let back: Vec<Task> =
            serde_json::from_str(&serde_json::to_string(&tasks).unwrap()).unwrap();
        assert_eq!(back[0].description, "Bring the charger");
        assert_eq!(back[0].attachments.len(), 1);
    }

    #[test]
    fn attachment_is_image() {
        let image = Attachment::new("a-1.jpg".to_string(), "Photo.JPG".to_string());
        assert!(image.is_image());
        let png = Attachment::new("b-2.png".to_string(), "scan.png".to_string());
        assert!(png.is_image());
        let doc = Attachment::new("c-3.pdf".to_string(), "notes.pdf".to_string());
        assert!(!doc.is_image());
        let plain = Attachment::new("d-4".to_string(), "README".to_string());
        assert!(!plain.is_image());
    }

    #[test]
    fn store_attachment_copies_the_file() {
        // A temporary folder stands in for the real attachments folder.
        let dir = std::env::temp_dir().join("todo-app-test-attachments");
        let _ = std::fs::remove_dir_all(&dir);
        let source = dir.join("source.txt");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&source, "hello").unwrap();

        let stored = store_attachment_in(&source, &dir).unwrap();
        assert_eq!(stored.original_name, "source.txt");
        // The copy is in the folder, under a different (unique) name.
        assert_ne!(stored.stored_name, "source.txt");
        assert_eq!(
            std::fs::read_to_string(dir.join(&stored.stored_name)).unwrap(),
            "hello"
        );
        // Storing the same file again gives another, different name —
        // the first copy is not overwritten.
        let stored_again = store_attachment_in(&source, &dir).unwrap();
        assert_ne!(stored.stored_name, stored_again.stored_name);
        assert_eq!(
            std::fs::read_to_string(dir.join(&stored_again.stored_name)).unwrap(),
            "hello"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn due_date_parsing() {
        assert_eq!(
            parse_due_date("2026-12-05").unwrap(),
            Some(NaiveDate::from_ymd_opt(2026, 12, 5).unwrap())
        );
        assert_eq!(parse_due_date("").unwrap(), None);
        assert_eq!(parse_due_date("  ").unwrap(), None);
        assert!(parse_due_date("05/12/2026").is_err());
        assert!(parse_due_date("2026-13-01").is_err());
    }

    #[test]
    fn reminder_parsing() {
        assert_eq!(
            parse_reminder("2026-12-01 09:30").unwrap(),
            Some(
                NaiveDate::from_ymd_opt(2026, 12, 1)
                    .unwrap()
                    .and_hms_opt(9, 30, 0)
                    .unwrap()
            )
        );
        assert_eq!(parse_reminder("").unwrap(), None);
        assert_eq!(parse_reminder("  ").unwrap(), None);
        // A date on its own is not a reminder: it needs a time too.
        assert!(parse_reminder("2026-12-01").is_err());
        assert!(parse_reminder("2026-12-01 25:00").is_err());
        assert!(parse_reminder("tomorrow 9am").is_err());
    }

    #[test]
    fn recurrence_advances_dates() {
        let day = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        assert_eq!(
            Recurrence::Daily.advance_date(day),
            Some(NaiveDate::from_ymd_opt(2026, 12, 2).unwrap())
        );
        assert_eq!(
            Recurrence::Weekly.advance_date(day),
            Some(NaiveDate::from_ymd_opt(2026, 12, 8).unwrap())
        );
        assert_eq!(
            Recurrence::Monthly.advance_date(day),
            Some(NaiveDate::from_ymd_opt(2027, 1, 1).unwrap())
        );
        // No recurrence means no next date.
        assert_eq!(Recurrence::None.advance_date(day), None);
        // 31 January + 1 month clamps to the last day of February.
        let jan31 = NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        assert_eq!(
            Recurrence::Monthly.advance_date(jan31),
            Some(NaiveDate::from_ymd_opt(2026, 2, 28).unwrap())
        );
    }

    #[test]
    fn recurrence_advances_datetimes_keeping_time() {
        let dt = NaiveDate::from_ymd_opt(2026, 12, 1)
            .unwrap()
            .and_hms_opt(9, 30, 0)
            .unwrap();
        let next = Recurrence::Daily.advance_datetime(dt).unwrap();
        assert_eq!(next.date(), NaiveDate::from_ymd_opt(2026, 12, 2).unwrap());
        assert_eq!(next.time(), dt.time()); // still 09:30
    }

    #[test]
    fn next_occurrence_moves_forward() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 11, 30).unwrap()),
            Priority::Low,
            "Personal".to_string(),
            Some(
                NaiveDate::from_ymd_opt(2026, 11, 30)
                    .unwrap()
                    .and_hms_opt(8, 0, 0)
                    .unwrap(),
            ),
            Recurrence::Daily,
        );
        task.subtasks.push(SubTask::new("Balcony".to_string()));
        task.subtasks[0].done = true;
        task.done = true;
        task.description = "Use the green can".to_string();
        task.attachments.push(Attachment::new(
            "can-1.jpg".to_string(),
            "can.jpg".to_string(),
        ));

        let next = task.next_occurrence(today).unwrap();
        assert!(!next.done);
        assert_eq!(next.title, "Water the plants");
        // The description and the attachments carry over to the next
        // occurrence (the stored files are shared).
        assert_eq!(next.description, "Use the green can");
        assert_eq!(next.attachments.len(), 1);
        assert_eq!(next.attachments[0].original_name, "can.jpg");
        assert_eq!(
            next.due,
            Some(NaiveDate::from_ymd_opt(2026, 12, 1).unwrap())
        );
        // The reminder moves forward by the same interval, same time.
        assert_eq!(
            next.reminder,
            Some(
                NaiveDate::from_ymd_opt(2026, 12, 1)
                    .unwrap()
                    .and_hms_opt(8, 0, 0)
                    .unwrap()
            )
        );
        assert!(!next.reminder_fired);
        assert_eq!(next.recurrence, Recurrence::Daily);
        // Sub-tasks carry over, but reset to undone.
        assert_eq!(next.subtasks.len(), 1);
        assert_eq!(next.subtasks[0].title, "Balcony");
        assert!(!next.subtasks[0].done);
    }

    #[test]
    fn next_occurrence_without_recurrence_is_none() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let task = Task::new(
            "One-off".to_string(),
            None,
            Priority::Medium,
            "Other".to_string(),
            None,
            Recurrence::None,
        );
        assert!(task.next_occurrence(today).is_none());
    }

    #[test]
    fn next_occurrence_from_completion_date() {
        let day = |y: i32, m: u32, d: u32| NaiveDate::from_ymd_opt(y, m, d).unwrap();
        // Daily, due 1 Dec, finished 5 Dec: the next one is 6 Dec —
        // counted from the finish, not from the old due date.
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(day(2026, 12, 1)),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        task.recur_from_completion = true;
        let next = task.next_occurrence(day(2026, 12, 5)).unwrap();
        assert_eq!(next.due, Some(day(2026, 12, 6)));
        // Weekly and monthly count from the finish the same way.
        task.recurrence = Recurrence::Weekly;
        assert_eq!(
            task.next_occurrence(day(2026, 12, 5)).unwrap().due,
            Some(day(2026, 12, 12))
        );
        task.recurrence = Recurrence::Monthly;
        assert_eq!(
            task.next_occurrence(day(2026, 12, 5)).unwrap().due,
            Some(day(2027, 1, 5))
        );
    }

    #[test]
    fn next_occurrence_skip_missed_jumps_past() {
        let day = |y: i32, m: u32, d: u32| NaiveDate::from_ymd_opt(y, m, d).unwrap();
        // Daily, due 1 Dec, finished 5 Dec: 2, 3, 4 and 5 Dec are
        // already past, so the next one is 6 Dec.
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(day(2026, 12, 1)),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        task.recur_skip_missed = true;
        let next = task.next_occurrence(day(2026, 12, 5)).unwrap();
        assert_eq!(next.due, Some(day(2026, 12, 6)));
        // Weekly, due 1 Dec, finished 20 Dec: 8 and 15 Dec are past,
        // so the next one is 22 Dec.
        task.recurrence = Recurrence::Weekly;
        assert_eq!(
            task.next_occurrence(day(2026, 12, 20)).unwrap().due,
            Some(day(2026, 12, 22))
        );
        // Monthly, due 1 Nov, finished 20 Dec: 1 Dec is past, so the
        // next one is 1 Jan.
        task.recurrence = Recurrence::Monthly;
        task.due = Some(day(2026, 11, 1));
        assert_eq!(
            task.next_occurrence(day(2026, 12, 20)).unwrap().due,
            Some(day(2027, 1, 1))
        );
    }

    #[test]
    fn next_occurrence_without_skip_missed_keeps_old_date() {
        // The default is the old behaviour: a daily task due 1 Dec,
        // finished 5 Dec, repeats on 2 Dec — even though that is
        // already past. Skipping is opt-in, never a surprise.
        let day = |y: i32, m: u32, d: u32| NaiveDate::from_ymd_opt(y, m, d).unwrap();
        let task = Task::new(
            "Water the plants".to_string(),
            Some(day(2026, 12, 1)),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        let next = task.next_occurrence(day(2026, 12, 5)).unwrap();
        assert_eq!(next.due, Some(day(2026, 12, 2)));
    }

    #[test]
    fn next_occurrence_stops_at_end_date() {
        let day = |y: i32, m: u32, d: u32| NaiveDate::from_ymd_opt(y, m, d).unwrap();
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(day(2026, 12, 5)),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        // The next one falls on the end day itself: it still happens.
        task.recur_end = Some(day(2026, 12, 6));
        assert_eq!(
            task.next_occurrence(day(2026, 12, 5)).unwrap().due,
            Some(day(2026, 12, 6))
        );
        // Past the end day, the task stops repeating.
        task.recur_end = Some(day(2026, 12, 5));
        assert!(task.next_occurrence(day(2026, 12, 5)).is_none());
        // The end day also stops a repeat counted from completion.
        task.recur_from_completion = true;
        task.recur_end = Some(day(2026, 12, 5));
        assert!(task.next_occurrence(day(2026, 12, 5)).is_none());
    }

    #[test]
    fn next_occurrence_carries_repeat_options() {
        let day = |y: i32, m: u32, d: u32| NaiveDate::from_ymd_opt(y, m, d).unwrap();
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(day(2026, 12, 1)),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        task.recur_from_completion = true;
        task.recur_skip_missed = true;
        task.recur_end = Some(day(2026, 12, 31));
        let next = task.next_occurrence(day(2026, 12, 5)).unwrap();
        // The chain keeps the same rules — otherwise the second
        // occurrence would silently fall back to the old behaviour.
        assert!(next.recur_from_completion);
        assert!(next.recur_skip_missed);
        assert_eq!(next.recur_end, Some(day(2026, 12, 31)));
    }

    #[test]
    fn next_occurrence_skip_missed_moves_reminder_too() {
        let day = |y: i32, m: u32, d: u32| NaiveDate::from_ymd_opt(y, m, d).unwrap();
        // Reminder 1 Dec 08:00, daily, finished 5 Dec with skipping:
        // the reminder lands on 6 Dec 08:00, not 2 Dec — a stale
        // reminder must never fire the moment the app opens.
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(day(2026, 12, 1)),
            Priority::Low,
            "Personal".to_string(),
            Some(day(2026, 12, 1).and_hms_opt(8, 0, 0).unwrap()),
            Recurrence::Daily,
        );
        task.recur_skip_missed = true;
        let next = task.next_occurrence(day(2026, 12, 5)).unwrap();
        assert_eq!(next.due, Some(day(2026, 12, 6)));
        assert_eq!(
            next.reminder,
            Some(day(2026, 12, 6).and_hms_opt(8, 0, 0).unwrap())
        );
    }

    #[test]
    fn old_file_loads_without_repeat_options() {
        // A file saved before this feature has no repeat options:
        // it loads with the old behaviour (from due date, no
        // skipping, no end day).
        let json = r#"[{"title": "Water the plants", "done": false, "due": "2026-12-01", "recurrence": "Daily"}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert!(!tasks[0].recur_from_completion);
        assert!(!tasks[0].recur_skip_missed);
        assert_eq!(tasks[0].recur_end, None);
    }

    #[test]
    fn next_occurrence_without_due_date_uses_today() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let task = Task::new(
            "Weekly report".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::Weekly,
        );
        let next = task.next_occurrence(today).unwrap();
        assert_eq!(
            next.due,
            Some(NaiveDate::from_ymd_opt(2026, 12, 7).unwrap())
        );
    }

    #[test]
    fn subtask_defaults() {
        // A sub-task saved without a `done` flag loads as not done.
        let sub: SubTask = serde_json::from_str(r#"{"title": "Step one"}"#).unwrap();
        assert_eq!(sub.title, "Step one");
        assert!(!sub.done);

        let task = Task::new(
            "With steps".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        assert_eq!(task.subtask_progress(), (0, 0));
        let mut task = task;
        task.subtasks.push(SubTask::new("A".to_string()));
        task.subtasks.push(SubTask::new("B".to_string()));
        task.subtasks.push(SubTask::new("C".to_string()));
        task.subtasks[0].done = true;
        task.subtasks[2].done = true;
        assert_eq!(task.subtask_progress(), (2, 3));
    }

    #[test]
    fn completed_at_round_trips() {
        // A task saved without the field loads with no completion date.
        let tasks: Vec<Task> =
            serde_json::from_str(r#"[{"title": "Old task", "done": true}]"#).unwrap();
        assert_eq!(tasks[0].completed_at, None);

        // One saved with the field keeps it through a round trip.
        let day = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let json = r#"[{"title": "Done task", "done": true, "completed_at": "2026-12-01"}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert_eq!(tasks[0].completed_at, Some(day));
        let back: Vec<Task> =
            serde_json::from_str(&serde_json::to_string(&tasks).unwrap()).unwrap();
        assert_eq!(back[0].completed_at, Some(day));
    }

    #[test]
    fn toggle_done_stamps_and_clears_completed_at() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let mut task = Task::new(
            "Buy milk".to_string(),
            None,
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::None,
        );
        assert!(!task.done);
        assert_eq!(task.completed_at, None);
        // Ticking it done stamps today.
        task.toggle_done(today);
        assert!(task.done);
        assert_eq!(task.completed_at, Some(today));
        // Unticking clears the stamp again.
        task.toggle_done(today);
        assert!(!task.done);
        assert_eq!(task.completed_at, None);
    }

    #[test]
    fn next_occurrence_clears_completed_at() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 11, 30).unwrap()),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        // The completed task is stamped today.
        task.toggle_done(today);
        assert_eq!(task.completed_at, Some(today));
        // Its next occurrence starts fresh: not done, no stamp.
        let next = task.next_occurrence(today).unwrap();
        assert!(!next.done);
        assert_eq!(next.completed_at, None);
        // And the completed task keeps its stamp.
        assert_eq!(task.completed_at, Some(today));
    }

    #[test]
    fn doing_defaults_false() {
        // A file saved before the board existed has no `doing`
        // field: it loads as not doing, in the To do column.
        let tasks: Vec<Task> =
            serde_json::from_str(r#"[{"title": "Old task", "done": false}]"#).unwrap();
        assert!(!tasks[0].doing);
        assert_eq!(tasks[0].status(), "todo");

        // A fresh task is not doing either, and it round-trips.
        let task = Task::new(
            "New task".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        assert!(!task.doing);
        let back: Vec<Task> =
            serde_json::from_str(&serde_json::to_string(&vec![task]).unwrap()).unwrap();
        assert!(!back[0].doing);
        assert_eq!(back[0].status(), "todo");
    }

    #[test]
    fn toggle_done_clears_doing() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let mut task = Task::new(
            "Started task".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        task.doing = true;
        assert_eq!(task.status(), "doing");
        // Ticking a doing task done clears the doing flag and stamps it.
        task.toggle_done(today);
        assert!(task.done);
        assert!(!task.doing);
        assert_eq!(task.completed_at, Some(today));
        assert_eq!(task.status(), "done");
        // Unticking leaves it to do, still not doing.
        task.toggle_done(today);
        assert!(!task.done);
        assert!(!task.doing);
        assert_eq!(task.completed_at, None);
        assert_eq!(task.status(), "todo");
    }

    #[test]
    fn set_status_rules() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let mut task = Task::new(
            "Any task".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        // Doing: not done, no completion date.
        task.set_status(false, true, today);
        assert!(!task.done);
        assert!(task.doing);
        assert_eq!(task.completed_at, None);
        assert_eq!(task.status(), "doing");
        // Done wins over doing: a done task is never doing, and it is
        // stamped with today.
        task.set_status(true, true, today);
        assert!(task.done);
        assert!(!task.doing);
        assert_eq!(task.completed_at, Some(today));
        assert_eq!(task.status(), "done");
        // Back to to do: nothing set.
        task.set_status(false, false, today);
        assert!(!task.done);
        assert!(!task.doing);
        assert_eq!(task.completed_at, None);
        assert_eq!(task.status(), "todo");
        // A done task keeps the completion date it already has.
        let old_day = NaiveDate::from_ymd_opt(2026, 11, 28).unwrap();
        task.completed_at = Some(old_day);
        task.set_status(true, false, today);
        assert_eq!(task.completed_at, Some(old_day));
    }

    #[test]
    fn next_occurrence_starts_not_doing() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 11, 30).unwrap()),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        // The started task's next occurrence has not been started yet.
        task.doing = true;
        let next = task.next_occurrence(today).unwrap();
        assert!(!next.doing);
        assert_eq!(next.status(), "todo");
        // The started task itself keeps its doing flag.
        assert!(task.doing);
    }

    #[test]
    fn estimate_round_trips() {
        // A file saved before estimates existed loads with no estimate.
        let tasks: Vec<Task> =
            serde_json::from_str(r#"[{"title": "Old task", "done": false}]"#).unwrap();
        assert_eq!(tasks[0].estimate_minutes, None);

        // One saved with an estimate keeps it through a round trip.
        let json = r#"[{"title": "Timed task", "done": false, "estimate_minutes": 45}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert_eq!(tasks[0].estimate_minutes, Some(45));
        let back: Vec<Task> =
            serde_json::from_str(&serde_json::to_string(&tasks).unwrap()).unwrap();
        assert_eq!(back[0].estimate_minutes, Some(45));

        // A fresh task has no estimate.
        let task = Task::new(
            "New task".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        assert_eq!(task.estimate_minutes, None);
    }

    #[test]
    fn estimate_validation() {
        // No estimate is fine, and so is any positive amount of
        // minutes up to a full day.
        assert_eq!(validate_estimate_minutes(None).unwrap(), None);
        assert_eq!(validate_estimate_minutes(Some(1)).unwrap(), Some(1));
        assert_eq!(validate_estimate_minutes(Some(30)).unwrap(), Some(30));
        assert_eq!(validate_estimate_minutes(Some(1440)).unwrap(), Some(1440));
        // Zero minutes and more than a day are rejected.
        assert!(validate_estimate_minutes(Some(0)).is_err());
        assert!(validate_estimate_minutes(Some(1441)).is_err());
    }

    #[test]
    fn next_occurrence_carries_estimate() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 11, 30).unwrap()),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        // A recurring task takes the same time each time.
        task.estimate_minutes = Some(45);
        let next = task.next_occurrence(today).unwrap();
        assert_eq!(next.estimate_minutes, Some(45));
        // And one with no estimate stays that way.
        task.estimate_minutes = None;
        let next = task.next_occurrence(today).unwrap();
        assert_eq!(next.estimate_minutes, None);
    }

    #[test]
    fn tags_round_trip() {
        // A file saved before tags existed loads with an empty list.
        let tasks: Vec<Task> =
            serde_json::from_str(r#"[{"title": "Old task", "done": false}]"#).unwrap();
        assert!(tasks[0].tags.is_empty());

        // One saved with tags keeps them through a round trip.
        let json = r#"[{"title": "Tagged task", "done": false, "tags": ["groceries", "sems"]}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert_eq!(tasks[0].tags, vec!["groceries", "sems"]);
        let back: Vec<Task> =
            serde_json::from_str(&serde_json::to_string(&tasks).unwrap()).unwrap();
        assert_eq!(back[0].tags, vec!["groceries", "sems"]);

        // A fresh task has no tags.
        let task = Task::new(
            "New task".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        assert!(task.tags.is_empty());
    }

    #[test]
    fn tags_normalise() {
        let norm =
            |tags: &[&str]| normalize_tags(&tags.iter().map(|t| t.to_string()).collect::<Vec<_>>());
        // Trim, lowercase, drop a leading '#', drop duplicates.
        assert_eq!(
            norm(&[" Groceries ", "#URGENT", "groceries", "#", "", "  "]),
            vec!["groceries", "urgent"]
        );
        // Only letters, digits, '-' and '_' survive.
        assert_eq!(
            norm(&["a-b_c", "café!", "to do", "a/b"]),
            vec!["a-b_c", "café", "todo", "ab"]
        );
        // A tag longer than 30 characters is cut down, not rejected.
        let long = "x".repeat(35);
        assert_eq!(norm(&[&long]), vec!["x".repeat(30)]);
        // Nothing left after cleaning means no tag at all.
        assert!(norm(&["###", "!!!"]).is_empty());
    }

    #[test]
    fn tags_cap_at_ten() {
        let many: Vec<String> = (0..12).map(|i| format!("tag{i}")).collect();
        let normed = normalize_tags(&many);
        assert_eq!(normed.len(), 10);
        assert_eq!(normed[0], "tag0");
        assert_eq!(normed[9], "tag9");
    }

    #[test]
    fn next_occurrence_carries_tags() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 11, 30).unwrap()),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        // A recurring task keeps its labels.
        task.tags = vec!["home".to_string(), "plants".to_string()];
        let next = task.next_occurrence(today).unwrap();
        assert_eq!(next.tags, vec!["home", "plants"]);
        // And one with no tags stays that way.
        task.tags = Vec::new();
        let next = task.next_occurrence(today).unwrap();
        assert!(next.tags.is_empty());
    }

    #[test]
    fn archived_defaults_false() {
        // A file saved before the archive existed has no `archived`
        // field: it loads as not archived.
        let tasks: Vec<Task> =
            serde_json::from_str(r#"[{"title": "Old task", "done": true}]"#).unwrap();
        assert!(!tasks[0].archived);

        // A fresh task is not archived either, and it round-trips.
        let task = Task::new(
            "New task".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        assert!(!task.archived);
        let back: Vec<Task> =
            serde_json::from_str(&serde_json::to_string(&vec![task]).unwrap()).unwrap();
        assert!(!back[0].archived);

        // One saved with the flag keeps it through a round trip,
        // with its completion date.
        let json = r#"[{"title": "Archived task", "done": true, "archived": true, "completed_at": "2026-12-01"}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert!(tasks[0].archived);
        assert_eq!(
            tasks[0].completed_at,
            Some(NaiveDate::from_ymd_opt(2026, 12, 1).unwrap())
        );
    }

    #[test]
    fn archive_and_restore_keeps_completed_at() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 2).unwrap();
        let old_day = NaiveDate::from_ymd_opt(2026, 11, 28).unwrap();
        let mut task = Task::new(
            "Done task".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        // Finished a few days ago, then filed away.
        task.set_status(true, false, today);
        task.completed_at = Some(old_day);
        task.archived = true;
        assert!(task.done);
        assert!(task.archived);
        assert_eq!(task.completed_at, Some(old_day));
        // Restoring it brings it back done, with the completion
        // date it already had — not re-stamped as today.
        task.set_status(true, false, today);
        task.archived = false;
        assert!(task.done);
        assert!(!task.archived);
        assert_eq!(task.completed_at, Some(old_day));
    }

    #[test]
    fn archive_not_done_is_ignored() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 2).unwrap();
        let mut task = Task::new(
            "Open task".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        // Archiving a task that is not done is ignored: going back
        // to to do clears the flag.
        task.archived = true;
        task.set_status(false, false, today);
        assert!(!task.done);
        assert!(!task.archived);
        // The same on the way back: unticking an archived done task
        // clears the flag along with the completion date.
        task.set_status(true, false, today);
        task.archived = true;
        assert!(task.done);
        assert!(task.archived);
        task.toggle_done(today);
        assert!(!task.done);
        assert!(!task.archived);
        assert_eq!(task.completed_at, None);
    }

    #[test]
    fn next_occurrence_starts_not_archived() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 11, 30).unwrap()),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        // The archived task's next occurrence is not filed away.
        task.set_status(true, false, today);
        task.archived = true;
        let next = task.next_occurrence(today).unwrap();
        assert!(!next.archived);
        assert_eq!(next.status(), "todo");
        // The archived task itself stays archived.
        assert!(task.archived);
    }

    #[test]
    fn template_round_trips() {
        // A template saved with all fields keeps them through a round trip.
        let json = r#"[{"name": "Weekly review", "title": "Weekly review", "description": "Look back at the week", "priority": "Medium", "category": "Work", "tags": ["review"], "estimate_minutes": 30, "subtasks": ["Wins", "Blockers"], "recurrence": "None", "due_offset_days": 7}]"#;
        let templates: Vec<Template> = serde_json::from_str(json).unwrap();
        assert_eq!(templates.len(), 1);
        let t = &templates[0];
        assert_eq!(t.name, "Weekly review");
        assert_eq!(t.title, "Weekly review");
        assert_eq!(t.description, "Look back at the week");
        assert_eq!(t.priority, Priority::Medium);
        assert_eq!(t.category, "Work");
        assert_eq!(t.tags, vec!["review"]);
        assert_eq!(t.estimate_minutes, Some(30));
        assert_eq!(t.subtasks, vec!["Wins", "Blockers"]);
        assert_eq!(t.recurrence, Recurrence::None);
        assert_eq!(t.due_offset_days, Some(7));
        let back: Vec<Template> =
            serde_json::from_str(&serde_json::to_string(&templates).unwrap()).unwrap();
        assert_eq!(back[0].name, "Weekly review");
        assert_eq!(back[0].subtasks, vec!["Wins", "Blockers"]);
        assert_eq!(back[0].due_offset_days, Some(7));

        // A partial template loads with defaults for the missing fields.
        let templates: Vec<Template> = serde_json::from_str(r#"[{"name": "Bare"}]"#).unwrap();
        assert_eq!(templates[0].title, "");
        assert_eq!(templates[0].priority, Priority::Medium);
        assert!(templates[0].tags.is_empty());
        assert_eq!(templates[0].estimate_minutes, None);
        assert_eq!(templates[0].due_offset_days, None);
    }

    #[test]
    fn template_to_task() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let template = Template {
            name: "Weekly review".to_string(),
            title: "Weekly review".to_string(),
            description: "Look back".to_string(),
            priority: Priority::High,
            category: "Work".to_string(),
            tags: vec!["review".to_string(), " #URGENT ".to_string()],
            estimate_minutes: Some(30),
            subtasks: vec!["Wins".to_string(), "Blockers".to_string()],
            recurrence: Recurrence::Weekly,
            recur_limit: None,
            due_offset_days: Some(7),
            items: Vec::new(),
        };
        let task = template.to_task(today);
        assert_eq!(task.title, "Weekly review");
        assert_eq!(task.description, "Look back");
        assert_eq!(task.priority, Priority::High);
        assert_eq!(task.category, "Work");
        // Tags are cleaned up on the way in.
        assert_eq!(task.tags, vec!["review", "urgent"]);
        assert_eq!(task.estimate_minutes, Some(30));
        // Sub-tasks carry over as titles, all not done.
        assert_eq!(task.subtasks.len(), 2);
        assert_eq!(task.subtasks[0].title, "Wins");
        assert!(!task.subtasks[0].done);
        assert_eq!(task.subtasks[1].title, "Blockers");
        assert!(!task.subtasks[1].done);
        assert_eq!(task.recurrence, Recurrence::Weekly);
        // Due today + 7 days.
        assert_eq!(
            task.due,
            Some(NaiveDate::from_ymd_opt(2026, 12, 8).unwrap())
        );
        // A fresh task: not done, not doing, no reminder, no stamp.
        assert!(!task.done);
        assert!(!task.doing);
        assert_eq!(task.reminder, None);
        assert_eq!(task.completed_at, None);
        assert!(task.attachments.is_empty());
    }

    #[test]
    fn template_to_task_no_offset() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let template = Template {
            name: "Quick note".to_string(),
            title: "Quick note".to_string(),
            ..Template::default()
        };
        let task = template.to_task(today);
        assert_eq!(task.due, None);
        // An empty category becomes "Other", like a new task.
        assert_eq!(task.category, "Other");
        assert_eq!(task.priority, Priority::Medium);
        assert!(task.subtasks.is_empty());
    }

    #[test]
    fn template_from_task() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let mut task = Task::new(
            "Prepare the deck".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 12, 4).unwrap()),
            Priority::High,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        task.description = "Slides".to_string();
        task.estimate_minutes = Some(45);
        task.tags = vec!["SEMS".to_string()];
        task.subtasks.push(SubTask::new("Outline".to_string()));
        task.subtasks.push(SubTask::new("Rehearse".to_string()));
        task.subtasks[0].done = true; // done-ness does not carry over

        let template = Template::from_task(task.title.clone(), &task, today);
        assert_eq!(template.name, "Prepare the deck");
        assert_eq!(template.title, "Prepare the deck");
        assert_eq!(template.description, "Slides");
        assert_eq!(template.estimate_minutes, Some(45));
        assert_eq!(template.tags, vec!["sems"]); // cleaned up
                                                 // Sub-tasks become titles only.
        assert_eq!(template.subtasks, vec!["Outline", "Rehearse"]);
        // Due in 3 days from today.
        assert_eq!(template.due_offset_days, Some(3));

        // A task with no due date makes a template with no offset.
        let task = Task::new(
            "No due".to_string(),
            None,
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::None,
        );
        let template = Template::from_task(task.title.clone(), &task, today);
        assert_eq!(template.due_offset_days, None);

        // A task due in the past counts as due today.
        let task = Task::new(
            "Overdue".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 11, 28).unwrap()),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::None,
        );
        let template = Template::from_task(task.title.clone(), &task, today);
        assert_eq!(template.due_offset_days, Some(0));
    }

    #[test]
    fn template_upsert_replaces_by_name() {
        let mut list: Vec<Template> = Vec::new();
        let a = Template {
            name: "A".to_string(),
            title: "First".to_string(),
            ..Template::default()
        };
        upsert_template(&mut list, a);
        assert_eq!(list.len(), 1);
        let b = Template {
            name: "B".to_string(),
            title: "Second".to_string(),
            ..Template::default()
        };
        upsert_template(&mut list, b);
        assert_eq!(list.len(), 2);
        // Same name overwrites in place — no duplicate, order kept.
        let a2 = Template {
            name: "A".to_string(),
            title: "First, revised".to_string(),
            ..Template::default()
        };
        upsert_template(&mut list, a2);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].title, "First, revised");
        assert_eq!(list[1].name, "B");
    }

    #[test]
    fn template_validate() {
        let ok = Template {
            name: "Weekly review".to_string(),
            estimate_minutes: Some(30),
            ..Template::default()
        };
        assert!(ok.validate().is_ok());
        // A template with no name is rejected.
        let no_name = Template {
            name: "   ".to_string(),
            ..Template::default()
        };
        assert!(no_name.validate().is_err());
        // A bad estimate is rejected.
        let bad_est = Template {
            name: "Bad".to_string(),
            estimate_minutes: Some(0),
            ..Template::default()
        };
        assert!(bad_est.validate().is_err());
        let bad_est = Template {
            name: "Bad".to_string(),
            estimate_minutes: Some(1441),
            ..Template::default()
        };
        assert!(bad_est.validate().is_err());
        // No estimate is fine.
        let no_est = Template {
            name: "No estimate".to_string(),
            ..Template::default()
        };
        assert!(no_est.validate().is_ok());
    }

    #[test]
    fn settings_defaults() {
        let s = Settings::default();
        assert_eq!(s.theme, ThemeChoice::System);
        assert_eq!(s.default_priority, Priority::Medium);
        assert_eq!(s.default_category, "Work");
        assert_eq!(s.default_sort, SortMode::Priority);
        assert!(s.confirm_delete);
        // The tray, notifications, shortcut and update check are on
        // by default; nothing is tracked yet.
        assert!(s.minimize_to_tray);
        assert!(s.notifications_enabled);
        assert_eq!(s.quick_add_shortcut, "Ctrl+Shift+T");
        assert!(s.auto_check_updates);
        assert_eq!(s.tracked_today_date, None);
        assert_eq!(s.tracked_today_seconds, 0);
        // No custom accent: the built-in teal applies.
        assert_eq!(s.accent_color, "");
    }

    #[test]
    fn settings_load_from_json() {
        // An empty file means all defaults.
        assert_eq!(Settings::from_json("{}"), Settings::default());
        // A partial file fills in just what it says, the rest defaults.
        let s = Settings::from_json(r#"{"theme": "Dark", "confirm_delete": false}"#);
        assert_eq!(s.theme, ThemeChoice::Dark);
        assert!(!s.confirm_delete);
        assert_eq!(s.default_priority, Priority::Medium);
        assert_eq!(s.default_category, "Work");
        assert_eq!(s.default_sort, SortMode::Priority);
        // A broken file means defaults, not a crash.
        assert_eq!(Settings::from_json("not json at all"), Settings::default());
        // An unknown theme value also falls back to defaults.
        assert_eq!(
            Settings::from_json(r#"{"theme": "Neon"}"#),
            Settings::default()
        );
    }

    #[test]
    fn settings_round_trip() {
        let mut s = Settings::default();
        s.theme = ThemeChoice::Light;
        s.default_priority = Priority::High;
        s.default_category = "Personal".to_string();
        s.default_sort = SortMode::DueDate;
        s.confirm_delete = false;
        s.minimize_to_tray = false;
        s.notifications_enabled = false;
        s.quick_add_shortcut = "Ctrl+Alt+T".to_string();
        s.auto_check_updates = false;
        s.tracked_today_date = Some("2026-12-03".to_string());
        s.tracked_today_seconds = 5400;
        s.accent_color = "#9a6b00".to_string();
        let back = Settings::from_json(&s.to_json());
        assert_eq!(back, s);
    }

    #[test]
    fn settings_new_fields_default_when_missing() {
        // A settings file saved before the new fields existed loads
        // with their defaults — the tray on, notifications on, the
        // default shortcut, the update check on, nothing tracked.
        let s = Settings::from_json(r#"{"theme": "Dark"}"#);
        assert_eq!(s.theme, ThemeChoice::Dark);
        assert!(s.minimize_to_tray);
        assert!(s.notifications_enabled);
        assert_eq!(s.quick_add_shortcut, "Ctrl+Shift+T");
        assert!(s.auto_check_updates);
        assert_eq!(s.tracked_today_date, None);
        assert_eq!(s.tracked_today_seconds, 0);
        // And no custom accent: the built-in teal applies.
        assert_eq!(s.accent_color, "");
    }

    #[test]
    fn time_tracking_start_stop() {
        let mut task = Task::new(
            "Timed task".to_string(),
            None,
            Priority::Medium,
            "Work".to_string(),
            None,
            Recurrence::None,
        );
        assert!(!task.is_tracking());
        assert_eq!(task.tracked_seconds, 0);
        assert_eq!(task.tracked_total(now()), 0);

        // Start at 10:00, stop at 10:30: 30 minutes banked.
        let start = NaiveDate::from_ymd_opt(2026, 12, 3)
            .unwrap()
            .and_hms_opt(10, 0, 0)
            .unwrap();
        let stop = NaiveDate::from_ymd_opt(2026, 12, 3)
            .unwrap()
            .and_hms_opt(10, 30, 0)
            .unwrap();
        task.start_tracking(start);
        assert!(task.is_tracking());
        // While running, the total already includes the running time.
        assert_eq!(task.tracked_total(stop), 1800);
        // Starting again does not reset the start time.
        task.start_tracking(stop);
        assert_eq!(task.tracking_since, Some(start));
        let banked = task.stop_tracking(stop);
        assert_eq!(banked, 1800);
        assert_eq!(task.tracked_seconds, 1800);
        assert!(!task.is_tracking());
        assert_eq!(task.tracked_total(stop), 1800);
        // Stopping a stopped timer banks nothing.
        assert_eq!(task.stop_tracking(stop), 0);
        assert_eq!(task.tracked_seconds, 1800);

        // A second session adds on top.
        let start2 = NaiveDate::from_ymd_opt(2026, 12, 3)
            .unwrap()
            .and_hms_opt(11, 0, 0)
            .unwrap();
        let stop2 = NaiveDate::from_ymd_opt(2026, 12, 3)
            .unwrap()
            .and_hms_opt(11, 15, 0)
            .unwrap();
        task.start_tracking(start2);
        assert_eq!(task.stop_tracking(stop2), 900);
        assert_eq!(task.tracked_seconds, 2700);
    }

    #[test]
    fn time_tracking_survives_restart() {
        // A timer left running when the app closed keeps counting
        // from its start time when the app loads again.
        let json = r#"[{"title": "Running task", "done": false, "tracked_seconds": 600, "tracking_since": "2026-12-03T10:00:00"}]"#;
        let tasks: Vec<Task> = serde_json::from_str(json).unwrap();
        assert!(tasks[0].is_tracking());
        let at = NaiveDate::from_ymd_opt(2026, 12, 3)
            .unwrap()
            .and_hms_opt(10, 10, 0)
            .unwrap();
        assert_eq!(tasks[0].tracked_total(at), 1200);
        // And it round-trips through JSON.
        let back: Vec<Task> =
            serde_json::from_str(&serde_json::to_string(&tasks).unwrap()).unwrap();
        assert_eq!(back[0].tracked_seconds, 600);
        assert!(back[0].is_tracking());
    }

    #[test]
    fn seconds_today_counts_only_today() {
        // Started yesterday at 23:00, stopped today at 01:00: only
        // the hour after midnight counts toward today.
        let start = NaiveDate::from_ymd_opt(2026, 12, 2)
            .unwrap()
            .and_hms_opt(23, 0, 0)
            .unwrap();
        let end = NaiveDate::from_ymd_opt(2026, 12, 3)
            .unwrap()
            .and_hms_opt(1, 0, 0)
            .unwrap();
        assert_eq!(seconds_today_since(start, end), 3600);
        // Started and stopped today: the whole span counts.
        let start = NaiveDate::from_ymd_opt(2026, 12, 3)
            .unwrap()
            .and_hms_opt(9, 0, 0)
            .unwrap();
        let end = NaiveDate::from_ymd_opt(2026, 12, 3)
            .unwrap()
            .and_hms_opt(9, 45, 0)
            .unwrap();
        assert_eq!(seconds_today_since(start, end), 2700);
        // Ending before starting counts as nothing.
        assert_eq!(seconds_today_since(end, start), 0);
    }

#[test]
    fn write_atomic_replaces_and_leaves_no_tmp() {
        let dir = std::env::temp_dir().join("todo-app-test-atomic");
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("tasks.json");
        write_atomic(&path, "[1]").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "[1]");
        write_atomic(&path, "[2]").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "[2]");
        assert!(!dir.join("tasks.json.tmp").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_list_newest_first_with_counts() {
        let dir = std::env::temp_dir().join("todo-app-test-backup-list");
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::create_dir_all(&dir);
        let tasks = vec![
            Task::new(
                "Buy milk".to_string(),
                None,
                Priority::Medium,
                "Personal".to_string(),
                None,
                Recurrence::None,
            ),
            Task::new(
                "Call Sara".to_string(),
                None,
                Priority::Medium,
                "Work".to_string(),
                None,
                Recurrence::None,
            ),
        ];
        let _ = backup_tasks_in(&tasks, &dir, "2026-12-05");
        let _ = backup_tasks_in(&tasks, &dir, "2026-12-06");
        // A file that is not a backup is ignored.
        std::fs::write(dir.join("notes.txt"), "not a backup").unwrap();
        let list = list_backups_in(&dir);
        assert_eq!(list.len(), 2);
        // Newest first, with the day from the file name and the
        // number of tasks inside.
        assert!(list[0].name.starts_with("tasks-2026-12-06"));
        assert_eq!(list[0].date, "2026-12-06");
        assert_eq!(list[0].task_count, Some(2));
        assert!(list[0].size_bytes > 0);
        assert!(list[1].name.starts_with("tasks-2026-12-05"));
        assert_eq!(list[1].date, "2026-12-05");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_file_path_rejects_crafted_names() {
        assert!(backup_file_path("tasks-2026-12-06-093015.json").is_some());
        assert!(backup_file_path("../tasks.json").is_none());
        assert!(backup_file_path("tasks-2026-12-06-093015.json/../../tasks.json").is_none());
        assert!(backup_file_path("tasks-2026-12-06-093015.txt").is_none());
        assert!(backup_file_path("other-2026-12-06.json").is_none());
        assert!(backup_file_path("").is_none());
    }

    #[test]
    fn safety_backup_writes_a_copy_of_the_current_tasks() {
        let dir = std::env::temp_dir().join("todo-app-test-safety-backup");
        let _ = std::fs::remove_dir_all(&dir);
        let tasks = vec![Task::new(
            "Buy milk".to_string(),
            None,
            Priority::Medium,
            "Personal".to_string(),
            None,
            Recurrence::None,
        )];
        let path = write_safety_backup_in(&tasks, &dir).unwrap();
        assert!(path
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("tasks-before-restore-"));
        let back: Vec<Task> =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].title, "Buy milk");
        // The safety copy is a backup too, so the list shows it.
        let list = list_backups_in(&dir);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].task_count, Some(1));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_date_from_file_names() {
        assert_eq!(backup_date("tasks-2026-12-06-093015.json"), "2026-12-06");
        assert_eq!(
            backup_date("tasks-before-restore-2026-12-07-101530.json"),
            "2026-12-07"
        );
    }

    #[test]
    fn backup_one_per_day_and_prunes() {
        let dir = std::env::temp_dir().join("todo-app-test-backups");
        let _ = std::fs::remove_dir_all(&dir);
        let tasks = vec![Task::new(
            "Buy milk".to_string(),
            None,
            Priority::Medium,
            "Personal".to_string(),
            None,
            Recurrence::None,
        )];
        // First backup of the day is written.
        let first = backup_tasks_in(&tasks, &dir, "2026-12-03").unwrap();
        assert!(first.exists());
        // A second call the same day writes nothing new — it returns
        // the backup that is already there.
        let second = backup_tasks_in(&tasks, &dir, "2026-12-03").unwrap();
        assert_eq!(first, second);
        // A new day writes a new file.
        let third = backup_tasks_in(&tasks, &dir, "2026-12-04").unwrap();
        assert_ne!(first, third);
        // Pruning keeps only the newest 10.
        for day in 5..=16 {
            let _ = backup_tasks_in(&tasks, &dir, &format!("2026-12-{day:02}"));
        }
        let mut names: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        names.sort();
        assert_eq!(names.len(), 10);
        // The oldest days are gone, the newest kept.
        assert!(names[0].starts_with("tasks-2026-12-07"));
        assert!(names[9].starts_with("tasks-2026-12-16"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn csv_export_quotes_and_header() {
        let mut task = Task::new(
            "Buy milk, eggs".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 12, 5).unwrap()),
            Priority::High,
            "Personal".to_string(),
            None,
            Recurrence::None,
        );
        task.description = "Say \"hi\"\nto Sara".to_string();
        task.tags = vec!["groceries".to_string()];
        task.estimate_minutes = Some(30);
        let csv = tasks_to_csv(&vec![task]);
        let lines: Vec<&str> = csv.lines().collect();
        assert_eq!(
            lines[0],
            "Title,Done,Due,Priority,Category,Description,Estimate (minutes),Tags,Completed at,Archived"
        );
        // The comma in the title and the quote + newline in the
        // description are quoted, so the row survives a round trip.
        assert!(csv.contains("\"Buy milk, eggs\""));
        assert!(csv.contains("\"Say \"\"hi\"\"\nto Sara\""));
        assert!(csv.contains("2026-12-05"));
        assert!(csv.contains("High"));
        assert!(csv.contains("groceries"));
        // An empty list is just the header.
        assert_eq!(tasks_to_csv(&[]).lines().count(), 1);
    }

    #[test]
    fn csv_parser_quotes_crlf_and_newlines() {
        // Quoted commas, doubled quotes, CRLF endings, and a line
        // break inside a quoted field (the export writes those).
        let text = "Title,Description\r\n\"Buy milk, eggs\",\"Say \"\"hi\"\"\nto Sara\"\r\nPlain,Simple\r\n";
        let rows = parse_csv(text);
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0], vec!["Title", "Description"]);
        assert_eq!(rows[1], vec!["Buy milk, eggs", "Say \"hi\"\nto Sara"]);
        assert_eq!(rows[2], vec!["Plain", "Simple"]);
        // No trailing line break: the last row still parses.
        assert_eq!(parse_csv("a,b"), vec![vec!["a", "b"]]);
        // An empty file has no rows at all.
        assert!(parse_csv("").is_empty());
    }

    #[test]
    fn csv_import_round_trips_export() {
        let mut task = Task::new(
            "Buy milk, eggs".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 12, 5).unwrap()),
            Priority::High,
            "Personal".to_string(),
            None,
            Recurrence::None,
        );
        task.description = "Say \"hi\"\nto Sara".to_string();
        task.tags = vec!["groceries".to_string(), "weekly".to_string()];
        task.estimate_minutes = Some(30);
        task.done = true;
        task.completed_at = Some(NaiveDate::from_ymd_opt(2026, 12, 6).unwrap());
        let csv = tasks_to_csv(&vec![task]);
        let (back, skipped) = tasks_from_csv(&csv);
        assert_eq!(skipped, 0);
        assert_eq!(back.len(), 1);
        let t = &back[0];
        assert_eq!(t.title, "Buy milk, eggs");
        assert!(t.done);
        assert_eq!(t.due, Some(NaiveDate::from_ymd_opt(2026, 12, 5).unwrap()));
        assert_eq!(t.priority, Priority::High);
        assert_eq!(t.category, "Personal");
        assert_eq!(t.description, "Say \"hi\"\nto Sara");
        assert_eq!(t.estimate_minutes, Some(30));
        assert_eq!(t.tags, vec!["groceries", "weekly"]);
        assert_eq!(
            t.completed_at,
            Some(NaiveDate::from_ymd_opt(2026, 12, 6).unwrap())
        );
        assert!(!t.archived);
    }

    #[test]
    fn csv_import_skips_empty_titles_and_counts() {
        let text = "Title,Done,Due,Priority,Category,Description,Estimate (minutes),Tags,Completed at,Archived\n\
            Good task,no,,Medium,Work,,30,,,\n\
            ,no,,Medium,Work,,,,,\n\
            \n\
            Another task,yes,2026-12-06,Low,Personal,,,\"a; b\",2026-12-06,no\n";
        let (tasks, skipped) = tasks_from_csv(text);
        assert_eq!(skipped, 1);
        assert_eq!(tasks.len(), 2);
        assert_eq!(tasks[0].title, "Good task");
        assert_eq!(tasks[1].title, "Another task");
        assert!(tasks[1].done);
        assert_eq!(tasks[1].tags, vec!["a", "b"]);
    }

    #[test]
    fn csv_import_headerless_and_reordered_columns() {
        // No header: the export's column order applies.
        let (tasks, _) = tasks_from_csv("Plain task,no,2026-12-07,Low,Personal,,15,,,\n");
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].title, "Plain task");
        assert_eq!(tasks[0].estimate_minutes, Some(15));
        // A header names the columns, so any order works.
        let text = "Category,Title,Done\nWork,Reordered task,yes\n";
        let (tasks, _) = tasks_from_csv(text);
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].title, "Reordered task");
        assert_eq!(tasks[0].category, "Work");
        assert!(tasks[0].done);
    }

    #[test]
    fn csv_import_bad_dates_and_estimates_fall_back() {
        let text = "Title,Done,Due,Priority,Category,Description,Estimate (minutes),Tags,Completed at,Archived\n\
            Wonky task,yes,not-a-date,Urgent,Work,,99999,,,\n";
        let (tasks, skipped) = tasks_from_csv(text);
        assert_eq!(skipped, 0);
        assert_eq!(tasks.len(), 1);
        let t = &tasks[0];
        // The bad date and estimate fall back to empty; the row stays.
        assert_eq!(t.due, None);
        assert_eq!(t.estimate_minutes, None);
        // An unknown priority falls back to Medium.
        assert_eq!(t.priority, Priority::Medium);
        // Done with no completion date is stamped today, like a tick.
        assert_eq!(t.completed_at, Some(today()));
    }

    #[test]
    fn saved_view_round_trips_and_validates() {
        let view = SavedView {
            name: "High this week".to_string(),
            view: "all".to_string(),
            filter: "active".to_string(),
            category: "Work".to_string(),
            tag: Some("urgent".to_string()),
            sort_mode: SortMode::Priority,
        };
        assert!(view.validate().is_ok());
        let back: Vec<SavedView> =
            serde_json::from_str(&serde_json::to_string(&vec![view.clone()]).unwrap()).unwrap();
        assert_eq!(back[0].name, "High this week");
        assert_eq!(back[0].view, "all");
        assert_eq!(back[0].filter, "active");
        assert_eq!(back[0].category, "Work");
        assert_eq!(back[0].tag, Some("urgent".to_string()));

        // No name is rejected, and so are unknown views and filters.
        let no_name = SavedView {
            name: "   ".to_string(),
            ..SavedView::default()
        };
        assert!(no_name.validate().is_err());
        let bad_view = SavedView {
            name: "X".to_string(),
            view: "nowhere".to_string(),
            ..SavedView::default()
        };
        assert!(bad_view.validate().is_err());
        let bad_filter = SavedView {
            name: "X".to_string(),
            view: "all".to_string(),
            filter: "weird".to_string(),
            ..SavedView::default()
        };
        assert!(bad_filter.validate().is_err());

        // A partial view loads with defaults for the missing fields.
        let views: Vec<SavedView> = serde_json::from_str(r#"[{"name": "Bare"}]"#).unwrap();
        assert_eq!(views[0].view, "");
        assert_eq!(views[0].filter, "");
        assert_eq!(views[0].category, "");
        assert_eq!(views[0].tag, None);
    }

    #[test]
    fn saved_view_upsert_replaces_by_name() {
        let mut list: Vec<SavedView> = Vec::new();
        let a = SavedView {
            name: "A".to_string(),
            view: "today".to_string(),
            ..SavedView::default()
        };
        upsert_view(&mut list, a);
        assert_eq!(list.len(), 1);
        let b = SavedView {
            name: "B".to_string(),
            view: "all".to_string(),
            ..SavedView::default()
        };
        upsert_view(&mut list, b);
        assert_eq!(list.len(), 2);
        // Same name overwrites in place — no duplicate, order kept.
        let a2 = SavedView {
            name: "A".to_string(),
            view: "upcoming".to_string(),
            ..SavedView::default()
        };
        upsert_view(&mut list, a2);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].view, "upcoming");
        assert_eq!(list[1].name, "B");
    }

    #[test]
    fn next_occurrence_starts_untracked() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let mut task = Task::new(
            "Water the plants".to_string(),
            Some(NaiveDate::from_ymd_opt(2026, 11, 30).unwrap()),
            Priority::Low,
            "Personal".to_string(),
            None,
            Recurrence::Daily,
        );
        // The completed task has tracked time; its next occurrence
        // starts fresh.
        let at = NaiveDate::from_ymd_opt(2026, 11, 30)
            .unwrap()
            .and_hms_opt(9, 0, 0)
            .unwrap();
        task.start_tracking(at);
        task.tracked_seconds = 3600;
        let next = task.next_occurrence(today).unwrap();
        assert_eq!(next.tracked_seconds, 0);
        assert_eq!(next.tracking_since, None);
        assert!(!next.is_tracking());
    }

    fn bulk_fixture() -> Vec<Task> {
        let mk = |title: &str, recurrence: Recurrence| {
            Task::new(
                title.to_string(),
                Some(NaiveDate::from_ymd_opt(2026, 12, 15).unwrap()),
                Priority::Medium,
                "Work".to_string(),
                None,
                recurrence,
            )
        };
        vec![
            mk("A", Recurrence::None),
            mk("B", Recurrence::Daily),
            mk("C", Recurrence::None),
        ]
    }

    #[test]
    fn bulk_complete_marks_done_and_spawns_once() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 15).unwrap();
        let mut tasks = bulk_fixture();
        tasks[2].set_status(true, false, today);
        // Complete A and B; C is already done and not selected.
        bulk_complete(&mut tasks, &[0, 1], today);
        assert!(tasks[0].done);
        assert!(tasks[1].done);
        assert_eq!(tasks[0].completed_at, Some(today));
        // B repeats Daily: exactly one next occurrence, due tomorrow.
        assert_eq!(tasks.len(), 4);
        assert!(!tasks[3].done);
        assert_eq!(
            tasks[3].due,
            Some(NaiveDate::from_ymd_opt(2026, 12, 16).unwrap())
        );
        // Completing again spawns nothing new (already done).
        bulk_complete(&mut tasks, &[1], today);
        assert_eq!(tasks.len(), 4);
    }

    #[test]
    fn bulk_delete_removes_selected_only() {
        let mut tasks = bulk_fixture();
        // Unsorted with a duplicate: still exactly A and C removed.
        bulk_delete(&mut tasks, &[2, 0, 2]);
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].title, "B");
    }

    #[test]
    fn bulk_category_tag_priority() {
        let mut tasks = bulk_fixture();
        bulk_set_category(&mut tasks, &[0, 2], " Personal ");
        assert_eq!(tasks[0].category, "Personal");
        assert_eq!(tasks[1].category, "Work");
        assert_eq!(tasks[2].category, "Personal");
        // Empty category changes nothing.
        bulk_set_category(&mut tasks, &[1], "  ");
        assert_eq!(tasks[1].category, "Work");

        bulk_add_tag(&mut tasks, &[0, 1], "#Urgent");
        assert_eq!(tasks[0].tags, vec!["urgent".to_string()]);
        assert_eq!(tasks[1].tags, vec!["urgent".to_string()]);
        assert!(tasks[2].tags.is_empty());
        // Adding the same tag again keeps one copy.
        bulk_add_tag(&mut tasks, &[0], "urgent");
        assert_eq!(tasks[0].tags.len(), 1);

        bulk_set_priority(&mut tasks, &[1], Priority::High);
        assert_eq!(tasks[1].priority, Priority::High);
        assert_eq!(tasks[0].priority, Priority::Medium);
    }

    #[test]
    fn recur_limit_stops_after_n_occurrences() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 15).unwrap();
        let mut task = Task::new(
            "Gym".to_string(),
            Some(today),
            Priority::Medium,
            "Personal".to_string(),
            None,
            Recurrence::Weekly,
        );
        task.recur_limit = Some(3);
        // Occurrence 1 of 3 spawns occurrence 2...
        let second = task.next_occurrence(today).unwrap();
        assert_eq!(second.recur_count, 2);
        assert_eq!(second.recur_limit, Some(3));
        // ...which spawns occurrence 3...
        let third = second.next_occurrence(today).unwrap();
        assert_eq!(third.recur_count, 3);
        // ...which is the last: no fourth.
        assert!(third.next_occurrence(today).is_none());
        // A limit of 1 means it happens once and never repeats.
        task.recur_limit = Some(1);
        assert!(task.next_occurrence(today).is_none());
    }

    #[test]
    fn old_file_loads_without_recur_limit() {
        let tasks: Vec<Task> = serde_json::from_str(
            r#"[{"title":"Old","recurrence":"Daily"}]"#,
        )
        .unwrap();
        assert_eq!(tasks[0].recur_limit, None);
        assert_eq!(tasks[0].recur_count, 1);
    }

    #[test]
    fn list_export_name_is_a_plain_md_or_txt_file() {
        assert!(valid_list_export_name("today-2026-12-15.md"));
        assert!(valid_list_export_name("list.txt"));
        assert!(!valid_list_export_name("../tasks.json"));
        assert!(!valid_list_export_name("a/b.md"));
        assert!(!valid_list_export_name(".hidden.md"));
        assert!(!valid_list_export_name("tasks.json"));
        assert!(!valid_list_export_name("no-extension"));
        assert!(!valid_list_export_name("sp ace.md"));
    }

    #[test]
    fn stale_after_fourteen_days_open() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 15).unwrap();
        let mut task = Task::new(
            "Old".to_string(),
            None,
            Priority::Medium,
            "Other".to_string(),
            None,
            Recurrence::None,
        );
        task.created_at = Some(NaiveDate::from_ymd_opt(2026, 11, 25).unwrap());
        assert_eq!(stale_days(&task, today), Some(20));
        task.created_at = Some(NaiveDate::from_ymd_opt(2026, 12, 1).unwrap());
        assert_eq!(stale_days(&task, today), None); // exactly 14: not yet
        task.created_at = Some(NaiveDate::from_ymd_opt(2026, 11, 1).unwrap());
        task.done = true;
        assert_eq!(stale_days(&task, today), None); // done is never stale
        task.done = false;
        task.created_at = None;
        assert_eq!(stale_days(&task, today), None); // unknown age
    }

    #[test]
    fn backfill_created_at_fills_only_missing() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 15).unwrap();
        let mut tasks: Vec<Task> = serde_json::from_str(
            r#"[{"title":"Old"},{"title":"Dated","created_at":"2026-01-01"}]"#,
        )
        .unwrap();
        assert!(backfill_created_at(&mut tasks, today));
        assert_eq!(tasks[0].created_at, Some(today));
        assert_eq!(
            tasks[1].created_at,
            Some(NaiveDate::from_ymd_opt(2026, 1, 1).unwrap())
        );
        assert!(!backfill_created_at(&mut tasks, today));
    }

    #[test]
    fn parse_tasks_rejects_corrupt_content() {
        assert!(parse_tasks(r#"[{"title":"Ok"}]"#).is_ok());
        assert!(parse_tasks("not json at all").is_err());
        assert!(parse_tasks(r#"{"title":"not a list"}"#).is_err());
        assert!(parse_tasks("").is_err());
        // An empty list is valid — a fresh start, not corruption.
        assert_eq!(parse_tasks("[]").unwrap().len(), 0);
    }

    fn dep_task(title: &str, id: &str, blocked_by: &[&str]) -> Task {
        let mut task = Task::new(
            title.to_string(),
            None,
            Priority::Medium,
            "Other".to_string(),
            None,
            Recurrence::None,
        );
        task.id = id.to_string();
        task.blocked_by = blocked_by.iter().map(|s| s.to_string()).collect();
        task
    }

    #[test]
    fn blocked_until_blockers_done() {
        let mut a = dep_task("A", "a", &[]);
        let b = dep_task("B", "b", &["a"]);
        let tasks = vec![a.clone(), b.clone()];
        assert!(is_blocked(&b, &tasks));
        a.done = true;
        let tasks = vec![a, b.clone()];
        assert!(!is_blocked(&b, &tasks));
        // A deleted blocker does not block.
        let tasks = vec![b.clone()];
        assert!(!is_blocked(&b, &tasks));
        // A done task is never blocked.
        let mut done_b = b.clone();
        done_b.done = true;
        let tasks = vec![dep_task("A", "a", &[]), done_b.clone()];
        assert!(!is_blocked(&done_b, &tasks));
    }

    #[test]
    fn cycles_are_detected() {
        // A <- B <- C (C blocked by B, B blocked by A).
        let tasks = vec![
            dep_task("A", "a", &[]),
            dep_task("B", "b", &["a"]),
            dep_task("C", "c", &["b"]),
        ];
        // Making A blocked by C closes the circle.
        assert!(would_create_cycle(&tasks, "a", &["c".to_string()]));
        // Self-block is a cycle.
        assert!(would_create_cycle(&tasks, "a", &["a".to_string()]));
        // A blocked by an unrelated task is fine.
        assert!(!would_create_cycle(&tasks, "c", &["a".to_string()]));
        assert!(!would_create_cycle(&tasks, "a", &[]));
    }

    #[test]
    fn backfill_ids_fills_and_dedupes() {
        let mut tasks: Vec<Task> = serde_json::from_str(
            r#"[{"title":"Old"},{"title":"Dup","id":"same"},{"title":"Dup2","id":"same"}]"#,
        )
        .unwrap();
        assert!(backfill_ids(&mut tasks));
        assert!(!tasks[0].id.is_empty());
        assert_eq!(tasks[1].id, "same");
        assert_ne!(tasks[2].id, "same");
        assert!(!backfill_ids(&mut tasks));
    }

    #[test]
    fn clean_blocked_by_drops_junk() {
        let tasks = vec![dep_task("A", "a", &[]), dep_task("B", "b", &[])];
        let cleaned = clean_blocked_by(
            &tasks,
            "b",
            &["a".into(), "a".into(), "b".into(), "ghost".into(), " ".into()],
        );
        assert_eq!(cleaned, vec!["a".to_string()]);
    }

    #[test]
    fn focus_session_logs_minutes_to_task_and_day() {
        let mut settings = Settings::default();
        let mut task = dep_task("Deep work", "x", &[]);
        apply_focus_session(&mut settings, &mut task, "2026-12-15", 25);
        assert_eq!(settings.focus_today_count, 1);
        assert_eq!(settings.focus_today_minutes, 25);
        assert_eq!(task.tracked_seconds, 25 * 60);
        apply_focus_session(&mut settings, &mut task, "2026-12-15", 30);
        assert_eq!(settings.focus_today_count, 2);
        assert_eq!(settings.focus_today_minutes, 55);
        assert_eq!(task.tracked_seconds, 55 * 60);
        // A new day resets the daily counters, not the task total.
        apply_focus_session(&mut settings, &mut task, "2026-12-16", 25);
        assert_eq!(settings.focus_today_count, 1);
        assert_eq!(settings.focus_today_minutes, 25);
        assert_eq!(task.tracked_seconds, 80 * 60);
    }

    #[test]
    fn project_template_relative_dates() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 15).unwrap();
        let mut a = dep_task("Outline", "a", &[]);
        a.due = Some(NaiveDate::from_ymd_opt(2026, 12, 16).unwrap()); // +1d
        let mut b = dep_task("Slides", "b", &[]);
        b.due = Some(NaiveDate::from_ymd_opt(2026, 12, 22).unwrap()); // +7d
        let c = dep_task("Rehearse", "c", &[]); // no due date
        let tpl = Template::from_tasks("Soutenance".to_string(), &[a, b, c], today);
        assert_eq!(tpl.items.len(), 3);
        assert_eq!(tpl.items[0].due_offset_days, Some(1));
        assert_eq!(tpl.items[1].due_offset_days, Some(7));
        assert_eq!(tpl.items[2].due_offset_days, None);
        // Applied a week later, dates shift with it.
        let later = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        let created = tpl.to_tasks(later);
        assert_eq!(created.len(), 3);
        assert_eq!(created[0].due, Some(NaiveDate::from_ymd_opt(2026, 12, 23).unwrap()));
        assert_eq!(created[1].due, Some(NaiveDate::from_ymd_opt(2026, 12, 29).unwrap()));
        assert_eq!(created[2].due, None);
        // Fresh ids, none done.
        assert!(created.iter().all(|t| !t.done && !t.id.is_empty()));
        assert_ne!(created[0].id, created[1].id);
    }

    #[test]
    fn old_template_without_items_still_single() {
        let tpl: Template = serde_json::from_str(
            r#"{"name":"Weekly","title":"Review","due_offset_days":7}"#,
        )
        .unwrap();
        assert!(tpl.items.is_empty());
        let today = NaiveDate::from_ymd_opt(2026, 12, 15).unwrap();
        let created = tpl.to_tasks(today);
        assert_eq!(created.len(), 1);
        assert_eq!(created[0].due, Some(NaiveDate::from_ymd_opt(2026, 12, 22).unwrap()));
    }
}
