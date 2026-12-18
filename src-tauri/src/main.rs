// The Tauri backend for the to-do app: the window is a web page
// (see src/index.html), and this file is the part that owns the data.
// It loads the tasks and settings from JSON, and the page calls these
// commands to read and change them. Every command that changes the
// list saves it and returns the new list, so the page always renders
// from the fresh state.

mod task;

use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use task::{
    export_list_file, export_tasks as export_tasks_to_file,
    export_tasks_csv as export_tasks_csv_to_file,
    load_settings, load_templates, load_views, normalize_tags, parse_due_date,
    parse_reminder, save_settings as save_settings_to_disk, save_tasks,
    save_templates as save_templates_to_disk, save_views as save_views_to_disk,
    seconds_today_since, store_attachment, upsert_view, Priority, Recurrence, SavedView, Settings,
    Task, Template,
};
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_updater::UpdaterExt;

// The tasks, settings and templates, held behind a lock. The web
// page never touches the files directly — it goes through the
// commands below.
struct AppState {
    tasks: Vec<Task>,
    settings: Settings,
    templates: Vec<Template>,
    views: Vec<SavedView>,
    // Set when tasks.json was corrupt at load: the name the bad
    // file was moved aside to. The page shows a restore offer.
    load_error: Option<String>,
}

type SharedState = Arc<Mutex<AppState>>;

impl AppState {
    fn load() -> Self {
        // Schema migration: tasks from before `created_at` existed
        // get today as their creation date. A safety backup of the
        // pre-migration list is written first, so the old file can
        // always be restored from Settings.
        let loaded = task::load_tasks_detailed();
        let mut tasks = loaded.tasks;
        let needs_migration = tasks.iter().any(|t| t.created_at.is_none() || t.id.trim().is_empty());
        if needs_migration {
            // Backup first, while the list is still pre-migration.
            let _ = task::write_safety_backup(&tasks);
            task::backfill_created_at(&mut tasks, task::today());
            task::backfill_ids(&mut tasks);
            save_tasks(&tasks);
        }
        Self {
            tasks,
            settings: load_settings(),
            templates: load_templates(),
            views: load_views(),
            load_error: loaded.corrupt_file,
        }
    }

    fn save_tasks(&self) {
        save_tasks(&self.tasks);
    }

    fn save_settings(&self) {
        save_settings_to_disk(&self.settings);
    }

    fn save_templates(&self) {
        save_templates_to_disk(&self.templates);
    }

    fn save_views(&self) {
        save_views_to_disk(&self.views);
    }
}

// What `get_state` returns: the whole list plus the settings, so the
// page can render everything from one call.
#[derive(Serialize)]
struct StateDto {
    tasks: Vec<Task>,
    settings: Settings,
    // Corrupt tasks.json at load (moved-aside file name), if any.
    load_error: Option<String>,
    // The newest automatic backup, so the page can offer a
    // restore and warn when backups go stale.
    latest_backup: Option<task::BackupInfo>,
}

// Where the data files live, shown on the Settings page.
#[derive(Serialize)]
struct DataPaths {
    tasks: Option<String>,
    settings: Option<String>,
    attachments: Option<String>,
}

// The fields of the add form, as the page sends them. Dates and
// reminders arrive as text ("YYYY-MM-DD" / "YYYY-MM-DD HH:MM") and
// are parsed here, so a bad date comes back as a plain error message
// the page can show. The page sends camelCase (attachSources), so the
// struct renames its snake_case fields to match.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewTaskInput {
    title: String,
    due: String,
    priority: Priority,
    category: String,
    description: String,
    reminder: String,
    recurrence: Recurrence,
    // Repeat from the day the task is finished, instead of from its
    // old due date. The page sends `recurFromCompletion`; absent
    // means the old from-due-date behaviour.
    #[serde(default)]
    recur_from_completion: bool,
    // Skip occurrences that are already past. The page sends
    // `recurSkipMissed`; absent means no skipping.
    #[serde(default)]
    recur_skip_missed: bool,
    // The last day a repeat may fall on, as YYYY-MM-DD. The page
    // sends `recurEnd`; "" means it repeats for ever. Parsed in
    // `add_task` like the due date.
    #[serde(default)]
    recur_end: String,
    // Total occurrences, counting the first ("repeat 5 times").
    // The page sends `recurLimit`; absent or null means for ever.
    #[serde(default)]
    recur_limit: Option<u32>,
    // How long the task takes, in minutes. The page sends
    // `estimateMinutes`; absent or null means "no estimate".
    // Validated in `add_task` (1..=1440 minutes).
    #[serde(default)]
    estimate_minutes: Option<u32>,
    // Labels on the task. The page sends `tags`; absent means none.
    // Normalised in `add_task` (lowercase, '#' dropped, duplicates
    // dropped, at most 10).
    #[serde(default)]
    tags: Vec<String>,
    // Files the user picked with Attach, as full paths. They are
    // copied into the attachments folder here.
    attach_sources: Vec<String>,
}

#[tauri::command]
fn get_state(state: State<'_, SharedState>) -> StateDto {
    let state = state.lock().unwrap();
    StateDto {
        tasks: state.tasks.clone(),
        settings: state.settings.clone(),
        load_error: state.load_error.clone(),
        latest_backup: task::list_backups().into_iter().next(),
    }
}

// A Pomodoro work session finished on a task: log its minutes
// into the task's tracked time and today's focus totals.
#[tauri::command]
fn log_focus(
    state: State<'_, SharedState>,
    index: usize,
    minutes: u32,
) -> Result<StateDto, String> {
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() {
        return Err("That task is no longer there.".to_string());
    }
    if minutes == 0 || minutes > 600 {
        return Err("Focus minutes out of range.".to_string());
    }
    let today = task::today().format("%Y-%m-%d").to_string();
    // Split the borrow: settings and the task are separate fields.
    let AppState { tasks, settings, .. } = &mut *state;
    task::apply_focus_session(settings, &mut tasks[index], &today, minutes);
    state.save_tasks();
    state.save_settings();
    Ok(StateDto {
        tasks: state.tasks.clone(),
        settings: state.settings.clone(),
        load_error: state.load_error.clone(),
        latest_backup: task::list_backups().into_iter().next(),
    })
}

// First name for the greeting, from the system account — never
// hardcoded, so every user sees their own name. Generic accounts
// (live session, root, ...) return empty and the page greets
// without a name.
#[tauri::command]
fn get_user_name() -> String {
    // Prefer the account's full name (GECOS field) on Unix.
    #[cfg(unix)]
    {
        if let Ok(user) = std::env::var("USER") {
            if let Ok(passwd) = std::fs::read_to_string("/etc/passwd") {
                for line in passwd.lines() {
                    let fields: Vec<&str> = line.split(':').collect();
                    if fields.len() >= 5 && fields[0] == user {
                        let full = fields[4].split(',').next().unwrap_or("").trim();
                        if let Some(first) = full.split_whitespace().next() {
                            if !first.is_empty() {
                                return first.to_string();
                            }
                        }
                    }
                }
            }
        }
    }
    let user = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_default();
    let user = user.trim();
    if user.is_empty()
        || matches!(
            user.to_ascii_lowercase().as_str(),
            "live" | "user" | "debian" | "root" | "ubuntu" | "administrator"
        )
    {
        return String::new();
    }
    let mut chars = user.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

#[tauri::command]
fn get_data_paths() -> DataPaths {
    DataPaths {
        tasks: task::tasks_path().map(|p| p.to_string_lossy().to_string()),
        settings: task::settings_path().map(|p| p.to_string_lossy().to_string()),
        attachments: task::attachments_dir().map(|p| p.to_string_lossy().to_string()),
    }
}

#[tauri::command]
fn add_task(state: State<'_, SharedState>, input: NewTaskInput) -> Result<Vec<Task>, String> {
    let title = input.title.trim().to_string();
    if title.is_empty() {
        return Err("Type a task name first.".to_string());
    }
    let due =
        parse_due_date(&input.due).map_err(|_| "Use YYYY-MM-DD for the due date.".to_string())?;
    let reminder = parse_reminder(&input.reminder)
        .map_err(|_| "Use YYYY-MM-DD HH:MM for the reminder.".to_string())?;
    let estimate = task::validate_estimate_minutes(input.estimate_minutes)
        .map_err(|_| "Estimate must be between 1 and 1440 minutes.".to_string())?;
    let recur_end = parse_due_date(&input.recur_end)
        .map_err(|_| "Use YYYY-MM-DD for the repeat-until date.".to_string())?;
    if input.recur_limit == Some(0) {
        return Err("Repeat count must be at least 1.".to_string());
    }
    let category = if input.category.trim().is_empty() {
        "Other".to_string()
    } else {
        input.category.trim().to_string()
    };
    let mut new_task = Task::new(
        title,
        due,
        input.priority,
        category,
        reminder,
        input.recurrence,
    );
    new_task.description = input.description.trim().to_string();
    new_task.recur_from_completion = input.recur_from_completion;
    new_task.recur_skip_missed = input.recur_skip_missed;
    new_task.recur_end = recur_end;
    new_task.recur_limit = input.recur_limit;
    new_task.estimate_minutes = estimate;
    new_task.tags = normalize_tags(&input.tags);
    for source in &input.attach_sources {
        if let Some(att) = store_attachment(std::path::Path::new(source)) {
            new_task.attachments.push(att);
        }
    }
    let mut state = state.lock().unwrap();
    state.tasks.push(new_task);
    state.save_tasks();
    Ok(state.tasks.clone())
}

#[tauri::command]
fn update_task(
    state: State<'_, SharedState>,
    index: usize,
    task: Task,
) -> Result<Vec<Task>, String> {
    if task.title.trim().is_empty() {
        return Err("Type a task name first.".to_string());
    }
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() {
        return Err("That task is no longer there.".to_string());
    }
    // A changed reminder has not fired yet.
    let mut task = task;
    if task.reminder != state.tasks[index].reminder {
        task.reminder_fired = false;
    }
    // An edited estimate must be valid too — the same range as when
    // the task was added.
    task.estimate_minutes = task::validate_estimate_minutes(task.estimate_minutes)
        .map_err(|_| "Estimate must be between 1 and 1440 minutes.".to_string())?;
    // Edited tags get the same clean-up as new ones.
    task.tags = normalize_tags(&task.tags);
    // A repeat limit of 0 would mean "never happens" — refuse it,
    // and keep the occurrence count sane.
    if task.recur_limit == Some(0) {
        return Err("Repeat count must be at least 1.".to_string());
    }
    if task.recur_count == 0 {
        task.recur_count = 1;
    }
    // The creation date is history, not an editable field: if the
    // page sends none, keep the stored one.
    if task.created_at.is_none() {
        task.created_at = state.tasks[index].created_at;
    }
    // Same for the stable id: dependencies point at it.
    if task.id.trim().is_empty() {
        task.id = state.tasks[index].id.clone();
    }
    // Dependencies: clean the list, and refuse a circle (A blocked
    // by B blocked by A could never start).
    task.blocked_by = task::clean_blocked_by(&state.tasks, &task.id, &task.blocked_by);
    if task::would_create_cycle(&state.tasks, &task.id, &task.blocked_by) {
        return Err("That would make the tasks block each other in a circle.".to_string());
    }
    // A planned start is minutes from midnight: 0..1440.
    if let Some(minutes) = task.planned_minutes {
        if minutes >= 1440 {
            return Err("Planned time must be within the day.".to_string());
        }
    }
    // The status rules live on Task (one place): a done task is
    // never doing and keeps (or gains) its completion date; a task
    // that is not done has no completion date. The same call also
    // enforces the archive rule — only a done task can be archived,
    // so a task that arrives not done has its flag cleared there.
    task.set_status(task.done, task.doing, task::today());
    state.tasks[index] = task;
    state.save_tasks();
    Ok(state.tasks.clone())
}

#[tauri::command]
fn delete_task(state: State<'_, SharedState>, index: usize) -> Result<Vec<Task>, String> {
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() {
        return Err("That task is no longer there.".to_string());
    }
    state.tasks.remove(index);
    state.save_tasks();
    Ok(state.tasks.clone())
}

// Tick a task done (or back to not done). A recurring task that is
// ticked done spawns its next occurrence — but only once: if the
// next occurrence is already waiting (the task was ticked, unticked
// and ticked again), no second copy is made. Unticking takes back
// the pending occurrence the completion created, so a task never
// multiplies from being ticked back and forth. One task, one
// completion, one next occurrence.
#[tauri::command]
fn toggle_task(state: State<'_, SharedState>, index: usize) -> Result<Vec<Task>, String> {
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() {
        return Err("That task is no longer there.".to_string());
    }
    let today = task::today();
    let was_done = state.tasks[index].done;
    state.tasks[index].toggle_done(today);
    if state.tasks[index].done {
        // Ticked done: spawn the next occurrence, unless it is
        // already waiting (see task::spawn_next_occurrence).
        task::spawn_next_occurrence(&mut state.tasks, index, today);
    } else if was_done {
        // Unticked: take back the pending occurrence this completion
        // created, so the task is a single task again. Only the
        // still-pending one is removed — a completed or edited
        // occurrence is the user's own work and stays.
        if let Some(next) = state.tasks[index].next_occurrence(today) {
            if let Some(pos) = state.tasks.iter().position(|t| {
                !t.done
                    && !t.archived
                    && t.title == next.title
                    && t.recurrence == next.recurrence
                    && t.due == next.due
            }) {
                // Never remove the task itself.
                if pos != index {
                    state.tasks.remove(pos);
                }
            }
        }
    }
    state.save_tasks();
    Ok(state.tasks.clone())
}

// Bulk actions: one action applied to every selected task
// (multi-select in the page). `action` is "complete", "delete",
// "category", "tag" or "priority"; `value` carries the category
// name, the tag, or the priority ("High" / "Medium" / "Low").
// Every index must exist — a stale selection is a plain error,
// never a partial apply.
#[tauri::command]
fn bulk_action(
    state: State<'_, SharedState>,
    indices: Vec<usize>,
    action: String,
    value: String,
) -> Result<Vec<Task>, String> {
    let mut state = state.lock().unwrap();
    if indices.iter().any(|&i| i >= state.tasks.len()) {
        return Err("That task is no longer there.".to_string());
    }
    match action.as_str() {
        "complete" => task::bulk_complete(&mut state.tasks, &indices, task::today()),
        "delete" => task::bulk_delete(&mut state.tasks, &indices),
        "category" => {
            if value.trim().is_empty() {
                return Err("Type a list name first.".to_string());
            }
            task::bulk_set_category(&mut state.tasks, &indices, &value);
        }
        "tag" => {
            if normalize_tags(&[value.clone()]).is_empty() {
                return Err("Type a tag first.".to_string());
            }
            task::bulk_add_tag(&mut state.tasks, &indices, &value);
        }
        "priority" => {
            let priority = match value.as_str() {
                "High" => Priority::High,
                "Low" => Priority::Low,
                _ => Priority::Medium,
            };
            task::bulk_set_priority(&mut state.tasks, &indices, priority);
        }
        _ => return Err("That action does not exist.".to_string()),
    }
    state.save_tasks();
    Ok(state.tasks.clone())
}

// Replace the whole list — the frontend's Undo for a bulk action
// puts back the snapshot it took before the action (and Redo
// re-applies the after snapshot). Titles are validated like
// everywhere else; nothing else is reinterpreted.
#[tauri::command]
fn replace_tasks(
    state: State<'_, SharedState>,
    tasks: Vec<Task>,
) -> Result<Vec<Task>, String> {
    if tasks.iter().any(|t| t.title.trim().is_empty()) {
        return Err("Type a task name first.".to_string());
    }
    let mut state = state.lock().unwrap();
    state.tasks = tasks;
    state.save_tasks();
    Ok(state.tasks.clone())
}

#[tauri::command]
fn clear_completed(state: State<'_, SharedState>) -> Vec<Task> {
    let mut state = state.lock().unwrap();
    // Archived tasks are filed away on purpose — clearing the
    // completed list must not wipe the archive with it.
    state.tasks.retain(|t| !t.done || t.archived);
    state.save_tasks();
    state.tasks.clone()
}

#[tauri::command]
fn clear_all(state: State<'_, SharedState>) -> Vec<Task> {
    let mut state = state.lock().unwrap();
    state.tasks.clear();
    state.save_tasks();
    state.tasks.clone()
}

// Drag-to-reorder: take the task at `from` and put it at `to`.
#[tauri::command]
fn move_task(state: State<'_, SharedState>, from: usize, to: usize) -> Result<Vec<Task>, String> {
    let mut state = state.lock().unwrap();
    if from >= state.tasks.len() || to >= state.tasks.len() {
        return Err("That task is no longer there.".to_string());
    }
    let task = state.tasks.remove(from);
    state.tasks.insert(to, task);
    state.save_tasks();
    Ok(state.tasks.clone())
}

#[tauri::command]
fn add_subtask(
    state: State<'_, SharedState>,
    index: usize,
    title: String,
) -> Result<Vec<Task>, String> {
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("Type a step first.".to_string());
    }
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() {
        return Err("That task is no longer there.".to_string());
    }
    state.tasks[index].subtasks.push(task::SubTask::new(title));
    state.save_tasks();
    Ok(state.tasks.clone())
}

#[tauri::command]
fn toggle_subtask(
    state: State<'_, SharedState>,
    index: usize,
    sub_index: usize,
) -> Result<Vec<Task>, String> {
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() || sub_index >= state.tasks[index].subtasks.len() {
        return Err("That step is no longer there.".to_string());
    }
    let sub = &mut state.tasks[index].subtasks[sub_index];
    sub.done = !sub.done;
    state.save_tasks();
    Ok(state.tasks.clone())
}

#[tauri::command]
fn delete_subtask(
    state: State<'_, SharedState>,
    index: usize,
    sub_index: usize,
) -> Result<Vec<Task>, String> {
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() || sub_index >= state.tasks[index].subtasks.len() {
        return Err("That step is no longer there.".to_string());
    }
    state.tasks[index].subtasks.remove(sub_index);
    state.save_tasks();
    Ok(state.tasks.clone())
}

// Open the file picker and return the picked file's path. The file is
// not copied here — the page sends the path back with `add_task` (for
// a new task) or `attach_to_task` (for an existing one), and the copy
// happens there. Cancel returns null.
#[tauri::command]
fn pick_file() -> Option<String> {
    rfd::FileDialog::new()
        .pick_file()
        .map(|p| p.to_string_lossy().to_string())
}

// Copy a picked file into the attachments folder and attach it to a
// task (used by the Edit form).
#[tauri::command]
fn attach_to_task(
    state: State<'_, SharedState>,
    index: usize,
    source: String,
) -> Result<Vec<Task>, String> {
    let att = store_attachment(std::path::Path::new(&source))
        .ok_or_else(|| "Could not read that file.".to_string())?;
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() {
        return Err("That task is no longer there.".to_string());
    }
    state.tasks[index].attachments.push(att);
    state.save_tasks();
    Ok(state.tasks.clone())
}

#[tauri::command]
fn remove_attachment(
    state: State<'_, SharedState>,
    index: usize,
    att_index: usize,
) -> Result<Vec<Task>, String> {
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() || att_index >= state.tasks[index].attachments.len() {
        return Err("That attachment is no longer there.".to_string());
    }
    // The file itself stays in the attachments folder — removing it
    // from one task never deletes the copy.
    state.tasks[index].attachments.remove(att_index);
    state.save_tasks();
    Ok(state.tasks.clone())
}

// Open an attached file with the system's default app (xdg-open).
// The attachments folder path for a stored name. A stored name is
// a plain file name the backend made when the file was stored
// ("name-1234567890.png") — it never contains a folder. Anything
// with a separator or ".." in it is rejected, so a crafted task
// file (for example one loaded through Import) cannot make the app
// open or read a file outside the attachments folder.
fn attachment_path(stored_name: &str) -> Option<std::path::PathBuf> {
    if stored_name.is_empty()
        || stored_name.contains('/')
        || stored_name.contains('\\')
        || stored_name.contains("..")
    {
        return None;
    }
    task::attachments_dir().map(|d| d.join(stored_name))
}

#[tauri::command]
fn open_attachment(stored_name: String) -> Result<(), String> {
    let Some(path) = attachment_path(&stored_name) else {
        return Err("That attachment cannot be opened.".to_string());
    };
    open::that(path).map_err(|_| "Could not open that file.".to_string())
}

// A small thumbnail for an image attachment, as a base64 PNG data URL
// the page can put straight into an <img>. Other files return an
// error (the page shows those by name instead).
#[tauri::command]
fn attachment_thumbnail(stored_name: String) -> Result<String, String> {
    let Some(path) = attachment_path(&stored_name) else {
        return Err("That attachment cannot be read.".to_string());
    };
    let img = image::open(&path).map_err(|_| "Not an image.".to_string())?;
    let thumb = img.thumbnail(192, 192);
    let mut bytes: Vec<u8> = Vec::new();
    let mut cursor = std::io::Cursor::new(&mut bytes);
    thumb
        .write_to(&mut cursor, image::ImageFormat::Png)
        .map_err(|_| "Could not make a thumbnail.".to_string())?;
    use base64::Engine;
    Ok(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&bytes)
    ))
}

// The full image for an attachment, as a base64 data URL, for the
// in-app preview. Large photos are refused — the preview is a
// nicety, and the original still opens with the system viewer.
// Only image files are previewed; anything else is opened by name.
#[tauri::command]
fn attachment_image(stored_name: String) -> Result<String, String> {
    let Some(path) = attachment_path(&stored_name) else {
        return Err("That attachment cannot be read.".to_string());
    };
    const MAX_PREVIEW_BYTES: u64 = 8 * 1024 * 1024;
    let meta = std::fs::metadata(&path).map_err(|_| "That attachment cannot be read.".to_string())?;
    if meta.len() > MAX_PREVIEW_BYTES {
        return Err("That photo is too large to preview — open it instead.".to_string());
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => return Err("Not an image.".to_string()),
    };
    let bytes = std::fs::read(&path).map_err(|_| "That attachment cannot be read.".to_string())?;
    use base64::Engine;
    Ok(format!(
        "data:{};base64,{}",
        mime,
        base64::engine::general_purpose::STANDARD.encode(&bytes)
    ))
}

#[tauri::command]
fn save_settings(state: State<'_, SharedState>, settings: Settings) -> Result<(), String> {
    let mut state = state.lock().unwrap();
    state.settings = settings;
    save_settings_to_disk(&state.settings);
    Ok(())
}

// Export the current list as a Markdown or plain-text file. The
// page composes the content from what it is showing; the file
// name is checked so it can only ever land in the data folder.
#[tauri::command]
fn export_list(name: String, content: String) -> Result<String, String> {
    export_list_file(&name, &content)
        .map(|p| p.to_string_lossy().to_string())
        .ok_or_else(|| "Could not write the export file.".to_string())
}

#[tauri::command]
fn export_tasks(state: State<'_, SharedState>) -> Result<String, String> {
    let state = state.lock().unwrap();
    export_tasks_to_file(&state.tasks)
        .map(|p| p.to_string_lossy().to_string())
        .ok_or_else(|| "Could not write the export file.".to_string())
}

// Import tasks from a JSON file (the same shape Export writes). The
// imported tasks are ADDED to the list — nothing is wiped, so a
// backup can be restored on top of the current tasks, or after
// Clear all for a clean restore. A file that is not a task list, or
// a task with an empty title, is rejected with a plain error.
#[tauri::command]
fn import_tasks(state: State<'_, SharedState>, path: String) -> Result<Vec<Task>, String> {
    // A task list is small. Refuse anything absurd before reading it
    // into memory, so a huge or wrong file cannot stall the app.
    const MAX_IMPORT_BYTES: u64 = 10 * 1024 * 1024;
    let meta = std::fs::metadata(&path).map_err(|_| "Could not read that file.".to_string())?;
    if meta.len() > MAX_IMPORT_BYTES {
        return Err("That file is too large to be a task list.".to_string());
    }
    let text = std::fs::read_to_string(&path)
        .map_err(|_| "Could not read that file.".to_string())?;
    let mut imported: Vec<Task> =
        serde_json::from_str(&text).map_err(|_| "That file is not a task list.".to_string())?;
    imported.retain(|t| !t.title.trim().is_empty());
    if imported.is_empty() {
        return Err("No tasks found in that file.".to_string());
    }
    let mut state = state.lock().unwrap();
    // Imported tasks keep their ids unless one collides with an
    // existing task (or is missing) — then they get a fresh id,
    // and dependency references inside the import follow along.
    let mut taken: std::collections::HashSet<String> =
        state.tasks.iter().map(|t| t.id.clone()).collect();
    let mut remap: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    for task in imported.iter_mut() {
        if task.id.trim().is_empty() || taken.contains(&task.id) {
            let fresh = task::new_task_id();
            if !task.id.trim().is_empty() {
                remap.insert(task.id.clone(), fresh.clone());
            }
            task.id = fresh;
        }
        taken.insert(task.id.clone());
        if task.created_at.is_none() {
            task.created_at = Some(task::today());
        }
    }
    for task in imported.iter_mut() {
        for blocker in task.blocked_by.iter_mut() {
            if let Some(fresh) = remap.get(blocker) {
                *blocker = fresh.clone();
            }
        }
    }
    state.tasks.append(&mut imported);
    // Drop dependency references that point at nothing (and any
    // circle an import might have carried in).
    let all = state.tasks.clone();
    for task in state.tasks.iter_mut() {
        task.blocked_by = task::clean_blocked_by(&all, &task.id, &task.blocked_by);
        if task::would_create_cycle(&all, &task.id, &task.blocked_by) {
            task.blocked_by.clear();
        }
    }
    state.save_tasks();
    Ok(state.tasks.clone())
}

// What a CSV import returns: the full list (like import_tasks),
// plus how many tasks were added and how many rows were skipped,
// so the page can say what happened instead of just a new count.
#[derive(Serialize)]
struct CsvImportResult {
    tasks: Vec<Task>,
    imported: usize,
    skipped: usize,
}

// Import tasks from a CSV file — the same shape Export CSV writes,
// and the shape other apps' exports usually have. Like the JSON
// import, tasks are ADDED: nothing is wiped. Rows with an empty
// title are skipped and counted, so one bad row never blocks the
// rest of the file.
#[tauri::command]
fn import_tasks_csv(state: State<'_, SharedState>, path: String) -> Result<CsvImportResult, String> {
    const MAX_IMPORT_BYTES: u64 = 10 * 1024 * 1024;
    let meta = std::fs::metadata(&path).map_err(|_| "Could not read that file.".to_string())?;
    if meta.len() > MAX_IMPORT_BYTES {
        return Err("That file is too large to be a task list.".to_string());
    }
    let text = std::fs::read_to_string(&path)
        .map_err(|_| "Could not read that file.".to_string())?;
    let (mut imported, skipped) = task::tasks_from_csv(&text);
    if imported.is_empty() {
        return Err("No tasks found in that file.".to_string());
    }
    let mut state = state.lock().unwrap();
    let n = imported.len();
    state.tasks.append(&mut imported);
    state.save_tasks();
    Ok(CsvImportResult {
        tasks: state.tasks.clone(),
        imported: n,
        skipped,
    })
}

// Backups: list the automatic daily backups, newest first.
#[tauri::command]
fn list_backups() -> Vec<task::BackupInfo> {
    task::list_backups()
}

// Restore a backup: the tasks in the backup replace the current
// list. Before anything is replaced, the current list is saved as
// a safety backup, so a restore can never wipe tasks without a
// copy. The name is a plain file name — the backend refuses any
// path, so only a real backup inside the backups folder can be
// restored.
#[tauri::command]
fn restore_backup(state: State<'_, SharedState>, name: String) -> Result<Vec<Task>, String> {
    let path = task::backup_file_path(&name)
        .ok_or_else(|| "That backup is not available.".to_string())?;
    let text =
        std::fs::read_to_string(&path).map_err(|_| "Could not read that backup.".to_string())?;
    let restored: Vec<Task> =
        serde_json::from_str(&text).map_err(|_| "That file is not a task list.".to_string())?;
    let mut state = state.lock().unwrap();
    let _ = task::write_safety_backup(&state.tasks);
    state.tasks = restored;
    state.save_tasks();
    Ok(state.tasks.clone())
}

// Templates: reusable task shapes, stored in templates.json next to
// tasks.json. The name is the template's key.
#[tauri::command]
fn get_templates(state: State<'_, SharedState>) -> Vec<Template> {
    state.lock().unwrap().templates.clone()
}

#[tauri::command]
fn save_template(
    state: State<'_, SharedState>,
    template: Template,
) -> Result<Vec<Template>, String> {
    let mut template = template;
    // A template needs a name, and the estimate must be valid.
    template.validate()?;
    template.name = template.name.trim().to_string();
    // Tags get the same clean-up as on a task.
    template.tags = normalize_tags(&template.tags);
    for item in template.items.iter_mut() {
        item.tags = normalize_tags(&item.tags);
    }
    let mut state = state.lock().unwrap();
    // Same name overwrites the template that is there; a new name
    // appends it.
    task::upsert_template(&mut state.templates, template);
    state.save_templates();
    Ok(state.templates.clone())
}

#[tauri::command]
fn delete_template(state: State<'_, SharedState>, name: String) -> Vec<Template> {
    let mut state = state.lock().unwrap();
    state.templates.retain(|t| t.name != name);
    state.save_templates();
    state.templates.clone()
}

// Create a task from a template: the new task appears in the list,
// due today plus the template's offset. Returns the task list, like
// add_task does.
#[tauri::command]
fn use_template(state: State<'_, SharedState>, name: String) -> Result<Vec<Task>, String> {
    let mut state = state.lock().unwrap();
    let template = state
        .templates
        .iter()
        .find(|t| t.name == name)
        .ok_or_else(|| "That template is no longer there.".to_string())?;
    // A project template creates all its tasks at once, due
    // dates relative to today; a classic template creates one.
    let mut created = template.to_tasks(task::today());
    state.tasks.append(&mut created);
    state.save_tasks();
    Ok(state.tasks.clone())
}

// Insert a task at a position, for the frontend's Undo: a deleted
// task comes back where it was. An index past the end clamps to the
// end, like appending.
#[tauri::command]
fn insert_task(
    state: State<'_, SharedState>,
    index: usize,
    task: Task,
) -> Result<Vec<Task>, String> {
    if task.title.trim().is_empty() {
        return Err("Type a task name first.".to_string());
    }
    let mut state = state.lock().unwrap();
    let mut task = task;
    if task.id.trim().is_empty() || state.tasks.iter().any(|t| t.id == task.id) {
        task.id = task::new_task_id();
    }
    let index = index.min(state.tasks.len());
    state.tasks.insert(index, task);
    state.save_tasks();
    Ok(state.tasks.clone())
}

// Start the time-tracking timer on a task. Starting a timer that is
// already running keeps its start time (see Task::start_tracking).
#[tauri::command]
fn start_timer(state: State<'_, SharedState>, index: usize) -> Result<StateDto, String> {
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() {
        return Err("That task is no longer there.".to_string());
    }
    let now = task::now();
    state.tasks[index].start_tracking(now);
    state.save_tasks();
    Ok(StateDto {
        tasks: state.tasks.clone(),
        settings: state.settings.clone(),
        load_error: state.load_error.clone(),
        latest_backup: task::list_backups().into_iter().next(),
    })
}

// Stop the time-tracking timer on a task and add the time to today's
// total. Only the part of the session that falls on today counts
// toward today (a timer started yesterday and stopped today banks
// just today's part). A timer that is not running changes nothing.
#[tauri::command]
fn stop_timer(state: State<'_, SharedState>, index: usize) -> Result<StateDto, String> {
    let mut state = state.lock().unwrap();
    if index >= state.tasks.len() {
        return Err("That task is no longer there.".to_string());
    }
    let now = task::now();
    let Some(since) = state.tasks[index].tracking_since else {
        return Ok(StateDto {
            tasks: state.tasks.clone(),
            settings: state.settings.clone(),
            load_error: state.load_error.clone(),
            latest_backup: task::list_backups().into_iter().next(),
        });
    };
    let today = task::today().to_string();
    if state.settings.tracked_today_date.as_deref() != Some(today.as_str()) {
        state.settings.tracked_today_seconds = 0;
        state.settings.tracked_today_date = Some(today);
    }
    state.settings.tracked_today_seconds += seconds_today_since(since, now);
    state.tasks[index].stop_tracking(now);
    state.save_tasks();
    state.save_settings();
    Ok(StateDto {
        tasks: state.tasks.clone(),
        settings: state.settings.clone(),
        load_error: state.load_error.clone(),
        latest_backup: task::list_backups().into_iter().next(),
    })
}

// Export the task list as CSV (tasks-export.csv), like export_tasks
// does for JSON. Returns the file path.
#[tauri::command]
fn export_tasks_csv(state: State<'_, SharedState>) -> Result<String, String> {
    let state = state.lock().unwrap();
    export_tasks_csv_to_file(&state.tasks)
        .map(|p| p.to_string_lossy().to_string())
        .ok_or_else(|| "Could not write the export file.".to_string())
}

// Saved views: named filter states, stored in views.json next to
// tasks.json. The name is the view's key.
#[tauri::command]
fn get_views(state: State<'_, SharedState>) -> Vec<SavedView> {
    state.lock().unwrap().views.clone()
}

#[tauri::command]
fn save_view(state: State<'_, SharedState>, view: SavedView) -> Result<Vec<SavedView>, String> {
    let mut view = view;
    // A view needs a name and a view/filter the app knows.
    view.validate()?;
    view.name = view.name.trim().to_string();
    let mut state = state.lock().unwrap();
    // Same name overwrites the view that is there; a new name
    // appends it.
    upsert_view(&mut state.views, view);
    state.save_views();
    Ok(state.views.clone())
}

#[tauri::command]
fn delete_view(state: State<'_, SharedState>, name: String) -> Vec<SavedView> {
    let mut state = state.lock().unwrap();
    state.views.retain(|v| v.name != name);
    state.save_views();
    state.views.clone()
}

// Register the global quick-add shortcut: pressing it shows the main
// window and tells the page to open the quick-add box. Only the
// press counts — the release is ignored. An invalid shortcut string
// is a plain error, never a crash.
fn register_quick_add_shortcut(app: &AppHandle, shortcut: &str) -> Result<(), String> {
    let parsed = shortcut
        .parse::<Shortcut>()
        .map_err(|e| format!("That shortcut is not valid: {e}"))?;
    app.global_shortcut()
        .on_shortcut(parsed, |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                let _ = app.emit("quick-add", ());
            }
        })
        .map_err(|e| format!("Could not register that shortcut: {e}"))
}

// Change the global quick-add shortcut: the new one is registered
// first, so if it fails (invalid, or taken by another app) the old
// one keeps working. The new shortcut is saved to settings.
#[tauri::command]
fn set_quick_add_shortcut(
    app: AppHandle,
    state: State<'_, SharedState>,
    shortcut: String,
) -> Result<(), String> {
    let shortcut = shortcut.trim().to_string();
    let old_shortcut = state.lock().unwrap().settings.quick_add_shortcut.clone();
    if shortcut != old_shortcut {
        register_quick_add_shortcut(&app, &shortcut)?;
        if let Ok(old) = old_shortcut.parse::<Shortcut>() {
            let _ = app.global_shortcut().unregister(old);
        }
    }
    let mut state = state.lock().unwrap();
    state.settings.quick_add_shortcut = shortcut;
    state.save_settings();
    Ok(())
}

// What `check_for_updates` returns: whether a newer release exists,
// and when it does, its version and release notes.
#[derive(Serialize)]
struct UpdateCheck {
    available: bool,
    version: Option<String>,
    notes: Option<String>,
}

// Check the release endpoint for a newer version. Nothing is
// downloaded or installed here — that is `install_update`.
#[tauri::command]
async fn check_for_updates(app: AppHandle) -> Result<UpdateCheck, String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await.map_err(|e| e.to_string())? {
        Some(update) => Ok(UpdateCheck {
            available: true,
            version: Some(update.version),
            notes: update.body,
        }),
        None => Ok(UpdateCheck {
            available: false,
            version: None,
            notes: None,
        }),
    }
}

// Download and install the newest release, then restart into it.
// Re-checks first, so calling it when already up to date does
// nothing. On Windows the app exits as part of the install (the
// installer's limitation); on macOS/Linux the restart below runs
// the new version.
#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    if let Some(update) = updater.check().await.map_err(|e| e.to_string())? {
        update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?;
        app.restart();
    }
    Ok(())
}

// Reminders only fire while the app is open: a thread checks every 30
// seconds for tasks whose reminder time has come and shows a desktop
// notification for each, once.
fn start_reminder_thread(state: SharedState) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(30));
        let now = task::now();
        let mut due: Vec<String> = Vec::new();
        // Notifications can be switched off: due reminders are still
        // marked fired (so they do not pile up) but nothing is shown.
        let notifications_enabled;
        {
            let mut state = state.lock().unwrap();
            notifications_enabled = state.settings.notifications_enabled;
            for t in state.tasks.iter_mut() {
                if !t.done && !t.reminder_fired {
                    if let Some(when) = t.reminder {
                        if when <= now {
                            due.push(t.title.clone());
                            t.reminder_fired = true;
                        }
                    }
                }
            }
            if !due.is_empty() {
                state.save_tasks();
            }
        }
        if notifications_enabled {
            for title in due {
                let _ = notify_rust::Notification::new()
                    .summary("To Do — reminder")
                    .body(&title)
                    .show();
            }
        }
    });
}

fn main() {
    let state: SharedState = Arc::new(Mutex::new(AppState::load()));
    start_reminder_thread(Arc::clone(&state));
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(state)
        .setup(|app| {
            // System tray: the app keeps running in the tray when the
            // window is closed (see on_window_event below). No icon
            // file is referenced — the tray reuses the app icon, and
            // when there is none (icons are generated on the user's
            // machine) the tray is skipped instead of crashing.
            // The built tray icon is kept alive by the app's resource
            // table, so dropping the local binding here is safe.
            if let Some(icon) = app.default_window_icon() {
                let show = MenuItemBuilder::new("Show").id("show").build(app)?;
                let quit = MenuItemBuilder::new("Quit").id("quit").build(app)?;
                let menu = MenuBuilder::new(app).items(&[&show, &quit]).build()?;
                let _tray = TrayIconBuilder::with_id("main-tray")
                    .icon((*icon).clone())
                    .tooltip("To Do")
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| match event.id().as_ref() {
                        "show" => {
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                        "quit" => app.exit(0),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            let app = tray.app_handle();
                            if let Some(window) = app.get_webview_window("main") {
                                if window.is_visible().unwrap_or(false) {
                                    let _ = window.hide();
                                } else {
                                    let _ = window.show();
                                    let _ = window.set_focus();
                                }
                            }
                        }
                    })
                    .build(app)?;
            }
            // Global quick-add shortcut, from settings. A bad or
            // taken shortcut must not stop the app starting.
            let shortcut = app
                .state::<SharedState>()
                .lock()
                .unwrap()
                .settings
                .quick_add_shortcut
                .clone();
            let _ = register_quick_add_shortcut(app.handle(), &shortcut);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let minimize_to_tray = window
                    .state::<SharedState>()
                    .lock()
                    .unwrap()
                    .settings
                    .minimize_to_tray;
                if minimize_to_tray {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            log_focus,
            get_data_paths,
            get_user_name,
            add_task,
            update_task,
            delete_task,
            toggle_task,
            bulk_action,
            replace_tasks,
            clear_completed,
            clear_all,
            move_task,
            add_subtask,
            toggle_subtask,
            delete_subtask,
            pick_file,
            attach_to_task,
            remove_attachment,
            open_attachment,
            attachment_thumbnail,
            attachment_image,
            save_settings,
            export_tasks,
            export_list,
            import_tasks,
            list_backups,
            restore_backup,
            get_templates,
            save_template,
            delete_template,
            use_template,
            insert_task,
            start_timer,
            stop_timer,
            export_tasks_csv,
            import_tasks_csv,
            get_views,
            save_view,
            delete_view,
            set_quick_add_shortcut,
            check_for_updates,
            install_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running the To Do app");
}
