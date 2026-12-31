# To Do

A small desktop to-do app for Linux, Windows, and macOS. The data
model is Rust; the window is a web page (HTML, CSS, JavaScript)
shown through Tauri — so the UI is a real, designed interface
instead of a drawn one, and the app stays small and fast.

![Today view](docs/screenshots/today.png)
![Kanban board](docs/screenshots/board.png)
![Calendar view](docs/screenshots/calendar.png)
![Focus mode](docs/screenshots/focus.png)
![Statistics](docs/screenshots/stats.png)

## The interface

A dark sidebar holds the views — Today, Upcoming, Overdue, All tasks,
Completed, Board, Archive, Calendar, Statistics — plus your lists (categories) and
a streak line with a weekly chart. The main area opens on Today: a
greeting, how much of today is done, and your tasks grouped into
Overdue, Today, Upcoming, and No due date, so nothing undated
disappears. Light, dark, and system themes.

## Tasks

Adding a task is simple: type a name, add a description if you want,
and press Add. The description field is always there under the name.
The rest — due date, priority, category, reminder, repeat,
attachments, estimate, tags — live behind the "Details" link, so the
form stays out of the way and the task list is always visible.

- Add a task: name, optional description, optional attachments.
  Descriptions are markdown notes: **bold**, *italic*, headings,
  lists, links, code, and tickable `- [ ]` checklists you can tick
  right on the card
- Attachments: pick a photo or any file. Photos show as a small
  thumbnail on the card, other files by name. Click one to open it
  with your usual app for that kind of file. Attached files are
  copied into the app's data folder, so they still open even if the
  original file is moved or deleted.
- Edit a task (the pencil on its card): one dialog with everything —
  name, description, due date, priority, category,
  reminder, repeat, sub-tasks, attachments, estimate, tags, status.
  Due dates and reminders use the system date picker; the add form
  also has quick buttons for Today / Tomorrow / Next week.
- Tick a task done — done tasks are dimmed and crossed out
- Priorities: High / Medium / Low, shown as a coloured left edge on
  the card
- Due dates: overdue tasks are highlighted in red, due today in amber
- Categories: Work, Personal, Other, or any custom one you type
- Reminders: set a date and time and the app pops a desktop
  notification when it comes due — but only while the app is open
- Recurring tasks: Daily / Weekly / Monthly. Ticking one done keeps it
  done and creates the next occurrence with the due date moved forward.
  A repeat can run from the day you finish it, stop after a date, or
  run exactly N times in total ("Repeat how many times in total?")
- Habits: daily-repeating tasks get a Habits view with streaks and the
  last 14 days. A habit can aim for a weekly goal instead ("3× per
  week") with this week's progress and a weekly streak
- Stale-task nudge: a task open for more than two weeks gets a
  "sitting Xd" badge, and the weekly review lists stale tasks with
  one-click reschedule/delete
- Backup safety net: a backup is saved automatically once a day
  (last 10 kept, restorable in Settings). If the tasks file is ever
  corrupt, it is moved aside untouched and the app offers to restore
  the latest backup instead of starting empty; a warning appears if
  no backup has been made in over a week
- Dependencies: in the Edit dialog, mark a task "Blocked by" others.
  Blocked tasks are dimmed, wait in a Blocked section in Today, and
  unblock automatically when their blockers are done. Circles
  (A blocks B blocks A) are refused
- Day planner: a 06:00–22:00 timeline for today. Click an unplanned
  task, then a time slot to place it; block length comes from the
  estimate (30 minutes by default). Shows planned time vs the day,
  with a "now" line
- Drag a task by the grip on the left of its card to reorder the list
  (that switches the sort to Manual)
- Sub-tasks: break a task into steps, tick them off, see `2/3` on the card
- Filter by All / Active / Done, search (title and description),
  filter by category. Search understands operators, in the search
  box and in Ctrl+K: `tag:work`, `#work`, `due:today`,
  `due:overdue`, `due:week`, `p1`/`p2`/`p3` (High/Medium/Low),
  `cat:work`, `is:done`, `is:open`, `has:attachment`, `has:note` —
  mixed freely with plain words, all of which must match
- Bulk actions: tick the small box on several cards (or Ctrl+click,
  Shift+click for a range), then complete, move, tag, reprioritise
  or delete them all at once from the bar at the bottom. Ctrl+Z
  undoes a bulk action like any other
- Print / export a list: the Print and Export .md buttons in the
  header print or save exactly what the current view shows (or the
  multi-selected tasks) as a clean checklist; Ctrl+K also has
  "Export list as text"
- Keyboard: `j`/`k` (or arrows) move through the list, `Space`/`x`
  completes, `e` edits, `Enter` opens Focus, `1`/`2`/`3` set
  priority, `d` deletes, `/` focuses search, `n` starts a new task,
  `?` shows all shortcuts
- Sort by priority, by due date, or Manual (the order you dragged them into)
- Delete a task; Clear completed removes all done tasks
- A counter shows what is still open, e.g. `2 remaining · 1 done`

## Quick add in plain words

Type a task the way you'd say it and the app pulls out the details —
no form needed. A live preview under the add bar shows what it
understood before you press Enter.

- `Call Sara tomorrow 9am` → due tomorrow, reminder 09:00
- `Pay rent in 3 days` → due in 3 days
- `Dentist in 2 weeks` → due in 14 days
- `Review notes friday` → due this Friday (or next, if today is Friday)
- `Buy milk #groceries urgent` → tagged #groceries, High priority
- `Gym @personal tomorrow` → filed under Personal, due tomorrow
- `Submit report 5 dec` → due 5 December

Dates, times, weekdays, and tags work in English and French
(`demain`, `après-demain`, `dans 3 jours`, `vendredi prochain`,
`semaine prochaine`, `demain soir`, `ce soir`, `5 déc`). What you
set by hand in the Details form always wins over what the parser
guessed.

## Focus mode and Pomodoro

Open a task in Focus and the whole window becomes that one task, with
a 25-minute timer ring. Work 25 minutes, break 5, four sessions per
round — Pause, Resume, +5 min, Skip break. Leaving Focus pauses the
timer; picking a different task starts a fresh one. A finished work
session logs its minutes into that task's tracked time, and the
day's focus total shows in the sidebar and Statistics.

## Streaks and stats

The sidebar shows your current streak (consecutive days with at least
one task done) and a 7-day chart of completed tasks, plus how many you
finished today and this week. Archived tasks still count toward the
history — deleting one removes its completion from the stats.

## Statistics

The Statistics view turns the same completion dates into a wider
picture: done today, the last 7 days, current and best streak, a
26-week activity heatmap with your best weekday, a completion ring,
a week-over-week comparison, and a done-per-list breakdown. Counts
include archived tasks; deleting a task removes its completion from
the history, so the numbers always match the tasks the app still has.

## Time estimates

Give a task an estimate (1 minute to 24 hours) and the card shows
`~45 min`. The Today header adds up the estimates of everything due
today or overdue and shows the day's load, e.g. `Today's load: 1h 15m`.

## Tags

Tag a task with `#word` in the quick add or the Tags field — tags are
lowercased, at most 10 per task, and shown as chips on the card. Click
a chip to filter the whole list by that tag. `#urgent` also sets High
priority.

## Kanban board

The Board view shows three columns — To do, Doing, Done. Drag a card
between columns to change its status, or use the Start / Stop button
on the card. Cards can be reordered inside a column by dragging.

## Templates

Turn any task into a template — from the card, from the Edit dialog,
or save a new one from the Templates menu by the add bar. Using a
template creates the task immediately, with its due date shifted
forward by the same number of days it had when you saved it, so a
template never creates an overdue task. Templates are managed in
Settings.

Project templates: multi-select several tasks and choose "Save as
template" in the bulk bar. The whole set is saved with relative due
dates (+1d, +3d, +1w…); applying it recreates every task with dates
relative to that day.

## Archive

Done tasks can be archived instead of deleted — they leave every view
and count, but stay searchable in the Archive view, where you can
restore or delete them. Unticking an archived task brings it back
automatically.

## Calendar

The Calendar view is a month grid (Monday first) with your tasks on
their due dates — priority-coloured dots, done tasks struck through,
overdue in red. Click a day to see its full tasks and add a new one
straight onto that day.

## Settings

Settings live in the sidebar: the theme (Light, Dark, or follow the
system), the defaults for new tasks (priority, category, sort order),
and whether deleting a task asks first. It also shows where your tasks
and attachments live, exports your tasks as JSON, and can clear them
all (that one always asks first). The About section shows the version
and a link to the repo. Templates are managed here too.

Settings are saved in `~/.local/share/todo-app/settings.json`, next to
the tasks file. If it is missing, the app just uses the defaults.

## Where tasks are saved

Tasks are saved as JSON on every change, so they survive closing the app:

```
~/.local/share/todo-app/tasks.json
```

Attachments are copied into:

```
~/.local/share/todo-app/attachments/
```

Templates live in `templates.json` in the same folder. If the tasks
file is missing or broken, the app just starts with an empty list.
Files saved by v1 (title and done flag only), v2 and v3 still load —
the fields they don't have get their defaults: no due date, Medium
priority, category "Other", no description, no attachments, no
reminder, no repeat, no sub-tasks, no tags, no estimate.

## How it is built

- `src/` — the window: `index.html`, `styles.css`, `app.js`. Plain
  HTML/CSS/JS, no framework. When the page is opened in a plain
  browser (no Tauri), a small mock in `app.js` answers the same
  commands with sample tasks, so the UI can be previewed and checked
  without building the app.
- `src-tauri/` — the Rust backend: `src/task.rs` (the data model —
  tasks, priorities, recurrence, sub-tasks, attachments, tags,
  templates, settings, JSON storage; 81 tests) and `src/main.rs`
  (the Tauri commands the page calls, plus the reminder thread).
  `tauri.conf.json` is the app config, `capabilities/default.json`
  the permissions.

## Run it

Install Rust with rustup if you haven't yet, then the system
libraries Tauri needs and the Tauri CLI:

```sh
sudo pacman -S webkit2gtk-4.1 gtk3 base-devel
cargo install tauri-cli --version 2
```

Then, from the repo root:

```sh
cargo tauri dev
```

The first build takes a few minutes, Tauri pulls in a lot of crates.
Later builds are fast. On a hot laptop, keep temperatures down with
fewer build jobs:

```sh
cargo tauri dev -j 2
```

The data model on its own (no window) has tests:

```sh
cd src-tauri && cargo test
```

## Install it

Build the release bundle and put the binary somewhere on your PATH.
The app icons are generated from the logo SVG first (the PNGs are
not stored in the repo):

```sh
cargo tauri icon packaging/todo-app.svg
cargo tauri build
cp src-tauri/target/release/todo-app ~/.local/bin/
```

Copy the launcher and the icon so it shows up in your app menu:

```sh
cp packaging/todo-app.desktop ~/.local/share/applications/
cp packaging/todo-app.svg ~/.local/share/icons/hicolor/scalable/apps/todo-app.svg
```

The launcher runs the binary from `~/.local/bin/todo-app`, so it works whatever your username is.

## License

GPL-3.0-or-later — see [LICENSE](LICENSE).
