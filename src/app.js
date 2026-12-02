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

// ---------- Language ----------
// English is the source language: the keys below are the English
// strings themselves, so a missing translation safely falls back to
// English. The choice is saved with the other settings, so it survives
// restarts; localStorage mirrors it for the browser preview.
const FR = {
  // Navigation and common labels
  "Today": "Aujourd'hui",
  "Upcoming": "À venir",
  "Overdue": "En retard",
  "All tasks": "Toutes les tâches",
  "Completed": "Terminées",
  "Board": "Tableau",
  "Archive": "Archives",
  "Calendar": "Calendrier",
  "Statistics": "Statistiques",
  "Settings": "Paramètres",
  "Views": "Vues",
  "Lists": "Listes",
  "No lists yet.": "Aucune liste pour l'instant.",
  "Your day, in order.": "Votre journée, dans l'ordre.",
  "Nothing due today.": "Rien à faire aujourd'hui.",
  "done today —": "faites aujourd'hui —",
  "{n} to go.": "{n} à faire.",
  "No streak yet — finish one task today.": "Aucune série — terminez une tâche aujourd'hui.",
  " — keep it going.": " — continuez.",
  "Done this week: {n}": "Terminées cette semaine : {n}",
  "Tasks completed in the last 7 days": "Tâches terminées ces 7 derniers jours",

  // Add form
  "Add a task — try “Call mom tomorrow 9am”": "Ajouter une tâche — essayez « Appeler Sara demain 9h »",
  "Attach a file": "Joindre un fichier",
  "Attach": "Joindre",
  "Create a task from a saved template": "Créer une tâche à partir d'un modèle enregistré",
  "Templates": "Modèles",
  "Press <kbd>n</kbd> for a new task": "Appuyez sur <kbd>n</kbd> pour une nouvelle tâche",
  "Due today": "Aujourd'hui",
  "Due tomorrow": "Demain",
  "Next week": "La semaine prochaine",
  "+ High priority": "+ Priorité haute",
  "+ Reminder": "+ Rappel",
  "Description": "Description",
  "Description (optional)...": "Description (facultatif)…",
  "Details — due, priority, category, reminder, repeat, estimate, tags": "Détails — échéance, priorité, catégorie, rappel, répétition, estimation, tags",
  "Due": "Échéance",
  "Tomorrow": "Demain",
  "Priority": "Priorité",
  "High": "Haute",
  "Medium": "Moyenne",
  "Low": "Basse",
  "Category": "Catégorie",
  "Work": "Travail",
  "Personal": "Personnel",
  "Other": "Autre",
  "Custom...": "Personnalisée…",
  "Custom category": "Catégorie personnalisée",
  "Category name": "Nom de la catégorie",
  "Remind": "Rappel",
  "Repeat": "Répétition",
  "None": "Aucune",
  "Daily": "Quotidienne",
  "Weekly": "Hebdomadaire",
  "Monthly": "Mensuelle",
  "Estimate": "Estimation",
  "No estimate": "Sans estimation",
  "15 min": "15 min",
  "30 min": "30 min",
  "45 min": "45 min",
  "1 hour": "1 heure",
  "1.5 hours": "1,5 heure",
  "2 hours": "2 heures",
  "Tags": "Tags",
  "#groceries, urgent": "#courses, urgent",

  // Filters and lists
  "All": "Toutes",
  "Active": "Actives",
  "Done": "Terminé",
  "Search...": "Rechercher…",
  "Search tasks": "Rechercher des tâches",
  "Filter tasks": "Filtrer les tâches",
  "Sort by": "Trier par",
  "Priority (High first)": "Priorité (haute d'abord)",
  "Due date (earliest first)": "Échéance (la plus proche d'abord)",
  "Manual (drag to reorder)": "Manuel (glisser pour réordonner)",
  "Tip: drag a task by its grip to reorder it — that switches the sort to Manual. Press / to search, n for a new task.": "Astuce : faites glisser une tâche par sa poignée pour la réordonner — le tri passe en Manuel. Appuyez sur / pour rechercher, n pour une nouvelle tâche.",
  "No tasks here yet": "Aucune tâche ici pour l'instant",
  "Add your first task above — a name is all it needs.": "Ajoutez votre première tâche ci-dessus — un nom suffit.",
  "Clear completed": "Effacer les terminées",
  "Search the archive...": "Rechercher dans les archives…",
  "Search archived tasks": "Rechercher des tâches archivées",

  // Settings
  "General": "Général",
  "Language": "Langue",
  "Theme": "Thème",
  "System": "Système",
  "Light": "Clair",
  "Dark": "Sombre",
  "Default priority": "Priorité par défaut",
  "Default category": "Catégorie par défaut",
  "Default sort": "Tri par défaut",
  "Due date": "Échéance",
  "Manual": "Manuel",
  "Ask before deleting a task": "Demander avant de supprimer une tâche",
  "Data": "Données",
  "Tasks file": "Fichier des tâches",
  "Settings file": "Fichier des paramètres",
  "Attachments folder": "Dossier des pièces jointes",
  "Export tasks to JSON": "Exporter les tâches en JSON",
  "Clear all tasks": "Effacer toutes les tâches",
  "No templates yet — save one from a task.": "Aucun modèle — enregistrez-en un depuis une tâche.",
  "About": "À propos",
  "Built with Rust and Tauri.": "Construit avec Rust et Tauri.",
  "By Youness Eddahby.": "Par Youness Eddahby.",
  "MIT licensed — free and open source.": "Sous licence MIT — libre et open source.",

  // Focus
  "✕ Exit focus": "✕ Quitter le focus",
  "Focus · Pomodoro 1 of 4": "Focus · Pomodoro 1 sur 4",
  "left in this session": "restant dans cette session",
  "▶ Resume": "▶ Reprendre",
  "Skip break": "Passer la pause",
  "Only during a break": "Seulement pendant une pause",
  "↻ Start a new round": "↻ Nouveau cycle",
  "25 minutes left in this session": "25 minutes restantes dans cette session",

  // Edit dialog
  "Edit task": "Modifier la tâche",
  "Task name": "Nom de la tâche",
  "Status": "Statut",
  "To do": "À faire",
  "Doing": "En cours",
  "Attachments": "Pièces jointes",
  "Sub-tasks": "Sous-tâches",
  "Add a step...": "Ajouter une étape…",
  "Add step": "Ajouter",
  "Save as template": "Enregistrer comme modèle",
  "Cancel": "Annuler",
  "Save": "Enregistrer",
  "Archive task": "Archiver",
  "Delete this task?": "Supprimer cette tâche ?",
  "Delete": "Supprimer",
};
Object.assign(FR, {
  // Greetings, dates and common words
  "Good morning": "Bonjour",
  "Good afternoon": "Bon après-midi",
  "Good evening": "Bonsoir",
  "Good night": "Bonne nuit",
  "today": "aujourd'hui",
  "tomorrow": "demain",
  "less": "moins",
  "more": "plus",
  "done": "terminé",
  "of tasks done": "des tâches terminées",
  "Done today": "Terminées aujourd'hui",
  "Last 7 days": "7 derniers jours",
  "Current streak": "Série actuelle",
  "Best streak": "Meilleure série",
  "personal best": "record personnel",
  "no history yet": "aucun historique",
  "finish one task to start": "terminez une tâche pour commencer",
  "Same as the previous 7 days": "Comme les 7 jours précédents",
  "{delta} vs the previous 7 days": "{delta} par rapport aux 7 jours précédents",
  "Nothing due today": "Rien à faire aujourd'hui",
  "{done} of {total} due today done": "{done} sur {total} tâches du jour terminées",
  "Due {date}": "Échéance {date}",
  "Due {weekday}": "Pour {weekday}",
  "Due in {hours}h": "Dans {hours} h",
  "Due in {mins}m": "Dans {mins} min",
  "Overdue · {date}": "En retard · {date}",
  "Done {date}": "Terminée le {date}",

  // Header and view headings
  "Nothing due today — you're all clear.": "Rien à faire aujourd'hui — tout est clair.",
  "You have <b>{n} task today</b> and <b>{overdue} overdue</b>.": "Vous avez <b>{n} tâche aujourd'hui</b> et <b>{overdue} en retard</b>.",
  "You have <b>{n} tasks today</b> and <b>{overdue} overdue</b>.": "Vous avez <b>{n} tâches aujourd'hui</b> et <b>{overdue} en retard</b>.",
  " The big one is <b>{title}</b> — it goes first.": " La plus importante est <b>{title}</b> — commencez par elle.",
  "{pct}% of today done": "{pct} % du jour terminé",
  "Nothing scheduled after today.": "Rien de prévu après aujourd'hui.",
  "{n} task scheduled after today.": "{n} tâche prévue après aujourd'hui.",
  "{n} tasks scheduled after today.": "{n} tâches prévues après aujourd'hui.",
  "{n} overdue task — oldest first.": "{n} tâche en retard — la plus ancienne d'abord.",
  "{n} overdue tasks — oldest first.": "{n} tâches en retard — les plus anciennes d'abord.",
  "Nothing overdue — nice.": "Rien en retard — parfait.",
  "Nothing completed yet.": "Rien de terminé pour l'instant.",
  "{n} done task.": "{n} tâche terminée.",
  "{n} done tasks.": "{n} tâches terminées.",
  "Nothing archived yet.": "Rien d'archivé pour l'instant.",
  "{n} archived task.": "{n} tâche archivée.",
  "{n} archived tasks.": "{n} tâches archivées.",
  "Nothing due in {month}.": "Rien à faire en {month}.",
  "{n} task due in {month}.": "{n} tâche prévue en {month}.",
  "{n} tasks due in {month}.": "{n} tâches prévues en {month}.",
  "Finish a task and the numbers start here.": "Terminez une tâche et les chiffres commencent ici.",
  "{n} task finished so far, archive included.": "{n} tâche terminée, archives comprises.",
  "{n} tasks finished so far, archive included.": "{n} tâches terminées, archives comprises.",
  "Today's load: <b>{load}</b>": "Charge du jour : <b>{load}</b>",
  "Nothing due — add a task above and it will show up here.": "Rien à faire — ajoutez une tâche ci-dessus et elle apparaîtra ici.",
  "No due date": "Sans échéance",
  "No tasks with #{tag} here.": "Aucune tâche avec #{tag} ici.",
  "No tasks with #{tag} scheduled after today.": "Aucune tâche avec #{tag} prévue après aujourd'hui.",
  "No overdue tasks with #{tag}.": "Aucune tâche en retard avec #{tag}.",
  "No tasks with #{tag} match.": "Aucune tâche avec #{tag} ne correspond.",
  "No tasks match this filter.": "Aucune tâche ne correspond à ce filtre.",
  "No completed tasks with #{tag}.": "Aucune tâche terminée avec #{tag}.",
  "Nothing done yet.": "Rien de terminé pour l'instant.",
  "Nothing to do.": "Rien à faire.",
  "Nothing in progress.": "Rien en cours.",
  "No archived tasks match “{query}”.": "Aucune tâche archivée ne correspond à « {query} ».",
  "No archived tasks with #{tag}.": "Aucune tâche archivée avec #{tag}.",
  "Nothing due this day.": "Rien à faire ce jour-là.",
  "no tasks": "aucune tâche",
  "all done": "tout est fait",

  // Counts and plurals
  "{n} task": "{n} tâche",
  "{n} tasks": "{n} tâches",
  "{n} task · {done}": "{n} tâche · {done}",
  "{n} tasks · {done}": "{n} tâches · {done}",
  "{n} task · {done}.": "{n} tâche · {done}.",
  "{n} tasks · {done}.": "{n} tâches · {done}.",
  "{n} task done on {date}": "{n} tâche terminée le {date}",
  "{n} tasks done on {date}": "{n} tâches terminées le {date}",
  "Nothing done on {date}": "Rien de terminé le {date}",
  "{done} of {total}": "{done} sur {total}",
  "{done} of {total} task done": "{done} sur {total} tâche terminée",
  "{done} of {total} tasks done": "{done} sur {total} tâches terminées",
  "{done}/{total} step": "{done}/{total} étape",
  "{done}/{total} steps": "{done}/{total} étapes",
  "{done}/{total} step · {pct}%": "{done}/{total} étape · {pct} %",
  "{done}/{total} steps · {pct}%": "{done}/{total} étapes · {pct} %",
  "{open} open · {archived}": "{open} · {archived}",
  "{todo} to do · {doing} doing · {done}.": "{todo} à faire · {doing} en cours · {done}.",

  // Statistics view
  "Activity": "Activité",
  "Completion": "Progression",
  "Momentum": "Tendance",
  "By list": "Par liste",
  "No completions in the last 30 days yet.": "Aucune tâche terminée ces 30 derniers jours.",
  "{activity} in the last 30 days": "{activity} ces 30 derniers jours",
  "Mon": "Lun",
  "Wed": "Mer",
  "Fri": "Ven",
  "Less": "Moins",
  "More": "Plus",
  "Today's progress": "Progression du jour",
  "done today —<br><b>{n} to go.</b>": "faites aujourd'hui —<br><b>{n} à faire.</b>",
  "Previous 7": "7 précédents",
  "+{n} more": "+{n} de plus",
  "+{n} more list": "+{n} autre liste",
  "+{n} more lists": "+{n} autres listes",
  "Counts include archived tasks. Deleting a task also removes its history.": "Les comptes incluent les tâches archivées. Supprimer une tâche efface aussi son historique.",

  // Task cards and actions
  "Drag to reorder": "Glisser pour réordonner",
  "Mark as done": "Marquer comme terminée",
  "Mark as not done": "Marquer comme non terminée",
  "Mark step as done": "Marquer l'étape comme terminée",
  "Mark step as not done": "Marquer l'étape comme non terminée",
  "Restore": "Restaurer",
  "Restore task": "Restaurer la tâche",
  "Bring this task back to the Completed list": "Remettre cette tâche dans les terminées",
  "Start": "Démarrer",
  "Stop": "Arrêter",
  "Start working on this task": "Commencer cette tâche",
  "Stop working on this task": "Arrêter cette tâche",
  "Template": "Modèle",
  "Save this task as a template": "Enregistrer cette tâche comme modèle",
  "Move this task to the Archive": "Déplacer cette tâche vers les archives",
  "Focus on this task": "Se concentrer sur cette tâche",
  "Edit": "Modifier",
  "Delete task": "Supprimer la tâche",
  "Clear the tag filter": "Effacer le filtre par tag",
  "Show only #{tag} tasks": "Afficher uniquement les tâches #{tag}",
  "Filter by tag {tag}": "Filtrer par tag {tag}",
  "Remove attachment": "Retirer la pièce jointe",
  "Open": "Ouvrir",
  "Remove": "Retirer",
  "Delete step": "Supprimer l'étape",
  "Repeats: {recurrence}": "Répétition : {recurrence}",
  "due today": "aujourd'hui",
  "due in {n} day": "dans {n} jour",
  "due in {n} days": "dans {n} jours",
  "High priority": "Priorité haute",
  "Low priority": "Priorité basse",

  // Add form, quick add and calendar
  "Add": "Ajouter",
  "Add task": "Ajouter",
  "Clear tag filter": "Effacer le filtre par tag",
  "Quick add options": "Options d'ajout rapide",
  "Quick due date": "Échéance rapide",
  "Tag:": "Tag :",
  "Add a task for {date}": "Ajouter une tâche pour le {date}",
  "Add a task for {date} — try “Call mom 9am”": "Ajouter une tâche pour le {date} — essayez « Appeler Sara 9h »",
  "Reminder {time}": "Rappel {time}",
  "‹ Prev": "‹ Préc.",
  "Next ›": "Suiv. ›",
  "Previous month": "Mois précédent",
  "Next month": "Mois suivant",
  "Search": "Rechercher",
  "Search tasks — title, description, #tag...": "Rechercher des tâches — titre, description, #tag…",
  "↑↓ to move · Enter to open · Esc to close": "↑↓ pour se déplacer · Entrée pour ouvrir · Échap pour fermer",
  "Type to search all your tasks.": "Tapez pour rechercher dans toutes vos tâches.",
  "No task matches \"{query}\".": "Aucune tâche ne correspond à « {query} ».",
  "Remove this step": "Retirer cette étape",
  "Remove step": "Retirer l'étape",
  "+ Add a step...": "+ Ajouter une étape…",
  "Add a step": "Ajouter une étape",
  "Imported {n} task from {file}.": "Importation de {n} tâche depuis {file}.",
  "Imported {n} tasks from {file}.": "Importation de {n} tâches depuis {file}.",
  "That file is too large to be a task list.": "Ce fichier est trop volumineux pour être une liste de tâches.",
  "That file is not a task list.": "Ce fichier n'est pas une liste de tâches.",
  "No tasks found in that file.": "Aucune tâche trouvée dans ce fichier.",
  "That attachment cannot be opened.": "Cette pièce jointe ne peut pas être ouverte.",
  "That attachment cannot be read.": "Cette pièce jointe ne peut pas être lue.",
  "Import tasks from JSON": "Importer les tâches depuis un JSON",
  "Source code on GitHub": "Code source sur GitHub",
  "Email Youness": "Envoyer un e-mail à Youness",
  "Made with ❤️ for the global open-source community.": "Fait avec ❤️ pour la communauté open source mondiale.",
  "Type a task name first.": "Saisissez d'abord un nom de tâche.",
  "Use YYYY-MM-DD for the due date.": "Utilisez AAAA-MM-JJ pour l'échéance.",
  "Pick a valid reminder date and time.": "Choisissez une date et une heure de rappel valides.",
  "Delete \"{title}\"?": "Supprimer « {title} » ?",
  "Delete every task? This cannot be undone.": "Supprimer toutes les tâches ? Cette action est irréversible.",
  "Exported to {path}": "Exporté vers {path}",

  // Focus and Pomodoro
  "ALL 4 SESSIONS DONE": "LES 4 SESSIONS SONT TERMINÉES",
  "BREAK · POMODORO {n} OF {total} DONE": "PAUSE · POMODORO {n} SUR {total} TERMINÉS",
  "FOCUS · POMODORO {n} OF {total}": "FOCUS · POMODORO {n} SUR {total}",
  "break — breathe": "pause — respirez",
  "round complete": "cycle terminé",
  "Pomodoro round complete": "Cycle Pomodoro terminé",
  "{time} left in this session": "{time} restant dans cette session",
  "❚❚ Pause": "❚❚ Pause",
  "▶ Focus this one": "▶ Focus sur celle-ci",
  "Focus": "Focus",
  "Focus today: {n} session": "Focus aujourd'hui : {n} session",
  "Focus today: {n} sessions": "Focus aujourd'hui : {n} sessions",
  "Next up: <b>{title}</b>": "À suivre : <b>{title}</b>",
  "Nothing next — you're clear.": "Rien ensuite — tout est clair.",
  "✓ Mark done": "✓ Marquer comme terminée",
  "✓ Mark not done": "✓ Marquer comme non terminée",
  "Round complete — nice work.": "Cycle terminé — beau travail.",
  "Session done — take a 5-minute break.": "Session terminée — faites une pause de 5 minutes.",
  "Break over — back to it.": "Pause terminée — on reprend.",

  // Backend errors (shown in alerts and form error lines)
  "Use YYYY-MM-DD HH:MM for the reminder.": "Utilisez AAAA-MM-JJ HH:MM pour le rappel.",
  "Estimate must be between 1 and 1440 minutes.": "L'estimation doit être comprise entre 1 et 1440 minutes.",
  "That task is no longer there.": "Cette tâche n'existe plus.",
  "That step is no longer there.": "Cette étape n'existe plus.",
  "That attachment is no longer there.": "Cette pièce jointe n'existe plus.",
  "Could not read that file.": "Impossible de lire ce fichier.",
  "Could not open that file.": "Impossible d'ouvrir ce fichier.",
  "The attachments folder is not known.": "Le dossier des pièces jointes est introuvable.",
  "Not an image.": "Ce n'est pas une image.",
  "Could not make a thumbnail.": "Impossible de créer la miniature.",
  "Could not write the export file.": "Impossible d'écrire le fichier d'export.",
  "Type a step first.": "Saisissez d'abord une étape.",
  "Give the template a name.": "Donnez un nom au modèle.",
  "That template is no longer there.": "Ce modèle n'existe plus.",
  "Unknown command: ": "Commande inconnue : ",
});
function storedLanguage() {
  try {
    const saved = localStorage.getItem("todo.language");
    if (saved === "fr" || saved === "en") return saved;
  } catch (_) { /* storage can be unavailable; English is fine */ }
  return "en";
}
let language = storedLanguage();
function tr(text, vars) {
  let out = language === "fr" ? (FR[text] ?? text) : text;
  if (vars) {
    for (const key of Object.keys(vars)) {
      out = out.split(`{${key}}`).join(String(vars[key]));
    }
  }
  return out;
}
// French treats 0 as singular ("0 tâche"); English does not.
function trn(n, one, many, vars) {
  const useOne = n === 1 || (language === "fr" && n === 0);
  return tr(useOne ? one : many, { n, ...(vars || {}) });
}
function streakLabel(n) {
  return language === "fr"
    ? `série de ${n} ${n === 1 ? "jour" : "jours"}`
    : `${n}-day streak`;
}
function localeTag() {
  return language === "fr" ? "fr-FR" : "en-GB";
}
function setLanguage(next) {
  language = (next === "fr" || next === "French") ? "fr" : "en";
  settings.language = language === "fr" ? "French" : "English";
  // localStorage keeps the preview responsive; settings.json is the
  // real home for the choice, so it also travels with the data folder.
  try { localStorage.setItem("todo.language", language); } catch (_) { /* no preview storage */ }
  applyLanguage();
  render();
  try {
    Promise.resolve(invoke("save_settings", { settings })).catch(() => {});
  } catch (_) { /* the UI still switches for this session */ }
}
function applyLanguage() {
  document.documentElement.lang = language;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = tr(el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-html]").forEach((el) => {
    el.innerHTML = tr(el.dataset.i18nHtml);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    el.placeholder = tr(el.dataset.i18nPlaceholder);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.title = tr(el.dataset.i18nTitle);
  });
  document.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
    el.setAttribute("aria-label", tr(el.dataset.i18nAriaLabel));
  });
}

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
let settings = {
  theme: "System",
  default_priority: "Medium",
  default_category: "Work",
  default_sort: "Priority",
  confirm_delete: true,
  focus_today_date: null,
  focus_today_count: 0,
  language: "English",
};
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

// ---------- Small helpers ----------
function todayStr() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}
const MONTHS_SHORT = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  fr: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
};
function fmtDay(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[language][m - 1]}`;
}
function fmtReminder(iso) {
  if (!iso) return "";
  const [date, time] = iso.split("T");
  return `${fmtDay(date)}, ${time.slice(0, 5)}`;
}
// A duration in minutes, as a human would say it: 45 → "45 min",
// 60 → "1h", 90 → "1h 30m", 120 → "2h".
function percentText(n) {
  return language === "fr" ? `${n} %` : `${n}%`;
}
function fmtMinutes(mins) {
  if (mins == null) return "";
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60), m = mins % 60;
  if (language === "fr") return m === 0 ? `${h} h` : `${h} h ${m}`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
// The file name from a path, on Linux/macOS ("/") and Windows ("\").
function fileName(path) {
  return String(path || "").split(/[\\/]/).pop() || "";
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
function priorityLabel(p) {
  return tr(p || "Medium");
}
function recurrenceLabel(r) {
  return tr(r || "None");
}
function categoryLabel(name) {
  if (language !== "fr") return name;
  if (name === "Work") return "Travail";
  if (name === "Personal") return "Personnel";
  if (name === "Other") return "Autre";
  return name;
}
function categoryStored(label) {
  if (language !== "fr") return label;
  if (label === "Travail") return "Work";
  if (label === "Personnel") return "Personal";
  if (label === "Autre") return "Other";
  return label;
}
function remainingLabel(active, done) {
  if (language !== "fr") return `${active} remaining · ${done} done`;
  return `${active} ${active === 1 ? "restante" : "restantes"} · ${done} ${done === 1 ? "terminée" : "terminées"}`;
}
function subLeftLabel(n) {
  if (language !== "fr") return `${n} left`;
  return `${n} restante${n === 1 ? "" : "s"}`;
}
function subProgressLabel(done, total, pct) {
  return trn(total,
    "{done}/{total} step · {pct}%",
    "{done}/{total} steps · {pct}%",
    { done, total, pct });
}
function taskCountLabel(n) {
  return trn(n, "{n} task", "{n} tasks", { n });
}
function doneCountLabel(n) {
  if (language === "fr") return `${n} ${n === 1 ? "terminée" : "terminées"}`;
  return `${n} done`;
}
function openCountLabel(n) {
  return language === "fr" ? `${n} en cours` : `${n} open`;
}
function archivedCountLabel(n) {
  if (language === "fr") return `${n} ${n === 1 ? "archivée" : "archivées"}`;
  return `${n} archived`;
}
function streakNote(n) {
  if (language === "fr") return n === 1 ? "jour d'affilée" : "jours d'affilée";
  return n === 1 ? "day in a row" : "days in a row";
}
function activityPhrase(done, days) {
  if (language === "fr") {
    return `${done} ${done === 1 ? "tâche terminée" : "tâches terminées"} sur ${days} ${days === 1 ? "jour actif" : "jours actifs"}`;
  }
  return `${done} ${done === 1 ? "task" : "tasks"} finished on ${days} ${days === 1 ? "active day" : "active days"}`;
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
        if (hours >= 1) return tr("Due in {hours}h", { hours });
        const mins = Math.max(1, Math.round((dt - new Date()) / 60000));
        return tr("Due in {mins}m", { mins });
      }
    }
    return tr("Due today");
  }
  if (due < todayStr()) return tr("Overdue · {date}", { date: fmtDay(due) });
  if (due === dateOffset(1)) return tr("Due tomorrow");
  const d = new Date(due + "T12:00:00");
  const days = Math.round((d - new Date(todayStr() + "T12:00:00")) / 86400000);
  if (days <= 7) {
    const weekday = d.toLocaleDateString(localeTag(), { weekday: "short" });
    return tr("Due {weekday}", { weekday });
  }
  return tr("Due {date}", { date: fmtDay(due) });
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
  el.textContent = tr(String(msg));
}
function alertError(e) {
  alert(tr(String(e)));
}
function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return tr("Good morning");
  if (h >= 12 && h < 18) return tr("Good afternoon");
  if (h >= 18 && h < 23) return tr("Good evening");
  return tr("Good night");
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
  const task = { ...tasks[index], done, doing };
  try { tasks = await invoke("update_task", { index, task }); render(); }
  catch (e) { alertError(e); }
}

// Archive a done task: it leaves every list and lives in the Archive
// view until it is restored (or deleted). No confirmation —
// archiving is reversible. Only a done task can be archived: the
// backend (and the mock) ignores the flag on a task that is not done.
async function archiveTask(index) {
  if (!tasks[index]) return;
  const task = { ...tasks[index], archived: true };
  try { tasks = await invoke("update_task", { index, task }); render(); }
  catch (e) { alertError(e); }
}

// Restore an archived task: it comes back to the Completed list,
// done, with the completion date it had.
async function restoreTask(index) {
  if (!tasks[index]) return;
  const task = { ...tasks[index], archived: false };
  try { tasks = await invoke("update_task", { index, task }); render(); }
  catch (e) { alertError(e); }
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
    const initials = language === "fr" ? "DLMMJVS" : "SMTWTFS";
    out.push({ date: ds, label: initials[weekday], count: counts[ds] || 0 });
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
    b.textContent = streakLabel(streak);
    line.appendChild(b);
    line.appendChild(document.createTextNode(tr(" — keep it going.")));
  } else {
    line.textContent = tr("No streak yet — finish one task today.");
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
    bar.title = `${doneCountLabel(w.count)} · ${fmtDay(w.date)}`;
    col.appendChild(bar);
    const lab = document.createElement("div");
    lab.className = "week-lbl";
    lab.textContent = w.label;
    col.appendChild(lab);
    chart.appendChild(col);
  });
  $("week-cap").textContent = tr("Done this week: {n}", { n: doneWeek });
  renderFocusCap();
}

// Focus sessions finished today (a Pomodoro work session that ran to
// the end). The count lives in settings so it survives a restart;
// when the stored date is not today it reads as 0.
function focusTodayCount() {
  return settings.focus_today_date === todayStr() ? (settings.focus_today_count || 0) : 0;
}
function renderFocusCap() {
  const n = focusTodayCount();
  $("focus-cap").textContent = trn(n,
    "Focus today: {n} session",
    "Focus today: {n} sessions",
    { n });
}
async function recordFocusSession() {
  const today = todayStr();
  if (settings.focus_today_date === today) {
    settings.focus_today_count = (settings.focus_today_count || 0) + 1;
  } else {
    settings.focus_today_date = today;
    settings.focus_today_count = 1;
  }
  renderFocusCap();
  try { await invoke("save_settings", { settings }); } catch (_) { /* stats only — never block the timer */ }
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
  const done30 = sum(days30);
  const doneToday = counts[today] || 0;
  const activeDays = days30.filter((d) => d.count > 0).length;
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
    ? tr("Same as the previous 7 days")
    : tr("{delta} vs the previous 7 days", { delta: `${delta > 0 ? "+" : ""}${delta}` });

  // Heatmap: 30 days, Monday-first, one column per week.
  const start = days30[0].date;
  const startWeekday = new Date(start + "T12:00:00").getDay(); // 0 = Sunday
  const lead = (startWeekday + 6) % 7; // empty cells before the first day
  let heatCells = "";
  for (let i = 0; i < lead; i++) {
    heatCells += '<div class="heat-cell heat-empty" aria-hidden="true"></div>';
  }
  for (const d of days30) {
    const level = d.count === 0 ? 0 : d.count === 1 ? 1 : d.count <= 3 ? 2 : d.count <= 5 ? 3 : 4;
    const label = d.count === 0
      ? tr("Nothing done on {date}", { date: fmtDay(d.date) })
      : trn(d.count, "{n} task done on {date}", "{n} tasks done on {date}", { date: fmtDay(d.date) });
    heatCells += `<div class="heat-cell l${level}${d.date === today ? " today" : ""}" title="${esc(label)}" aria-label="${esc(label)}"></div>`;
  }
  const heatLabel = tr("{activity} in the last 30 days", { activity: activityPhrase(done30, activeDays) });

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
      <span class="name"><i class="dot" style="background:${catColor(name)}"></i>${esc(categoryLabel(name))}</span>
      <span class="num">${st.done}/${st.total}</span>
      <div class="bar"><i style="width:${pct}%"></i></div>
    </div>`;
  }).join("");
  const moreLists = lists.length > 5
    ? `<p class="stats-sub">${trn(lists.length - 5, "+{n} more list", "+{n} more lists", { n: lists.length - 5 })}</p>`
    : "";

  const topPace = Math.max(1, doneWeek, donePrev);
  const weekBar = (label, value, cls) => `<div class="stats-bar-row${cls ? " " + cls : ""}">
    <span>${esc(label)}</span>
    <div class="bar"><i style="width:${Math.round((value / topPace) * 100)}%"></i></div>
    <b>${value}</b>
  </div>`;

  box.innerHTML = `
    <div class="stats-kpis">
      ${statKpi(tr("Done today"), doneToday, dueToday.length ? tr("{done} of {total} due today done", { done: dueDone, total: dueToday.length }) : tr("Nothing due today"))}
      ${statKpi(tr("Last 7 days"), doneWeek, deltaNote)}
      ${statKpi(tr("Current streak"), streak, streak ? streakNote(streak) : tr("finish one task to start"))}
      ${statKpi(tr("Best streak"), best, best ? tr("personal best") : tr("no history yet"))}
    </div>

    <div class="stats-panels">
      <section class="settings-card stats-activity">
        <div class="stats-card-head">
          <h2>${esc(tr("Activity"))}</h2>
          <span class="stats-range">${esc(fmtDay(start))} – ${esc(fmtDay(today))}</span>
        </div>
        <p class="stats-sub">${done30 === 0
          ? tr("No completions in the last 30 days yet.")
          : activityPhrase(done30, activeDays) + "."}</p>
        <div class="heatmap-wrap">
          <div class="heatmap-days" aria-hidden="true">
            <span>${esc(tr("Mon"))}</span><span></span><span>${esc(tr("Wed"))}</span><span></span><span>${esc(tr("Fri"))}</span><span></span><span></span>
          </div>
          <div class="heatmap" role="img" aria-label="${esc(heatLabel)}">${heatCells}</div>
        </div>
        <div class="heatmap-legend" aria-hidden="true">
          <span>${esc(tr("Less"))}</span>
          <span class="heat-cell l0"></span><span class="heat-cell l1"></span><span class="heat-cell l2"></span><span class="heat-cell l3"></span><span class="heat-cell l4"></span>
          <span>${esc(tr("More"))}</span>
        </div>
      </section>

      <section class="settings-card stats-completion">
        <h2>${esc(tr("Completion"))}</h2>
        <div class="completion-ring" style="--pct:${rate}" role="img" aria-label="${esc(percentText(rate))} ${esc(tr("of tasks done"))}">
          <div class="completion-hole"><b>${esc(percentText(rate))}</b><span>${esc(tr("done"))}</span></div>
        </div>
        <p class="stats-sub">${trn(total, "{done} of {total} task done", "{done} of {total} tasks done", { done: totalDone, total })}</p>
        <p class="stats-sub">${tr("{open} open · {archived}", { open: openCountLabel(open), archived: archivedCountLabel(archived) })}</p>
      </section>
    </div>

    <div class="stats-bottom">
      <section class="settings-card">
        <h2>${esc(tr("Momentum"))}</h2>
        <div class="stats-bars">
          ${weekBar(tr("Last 7 days"), doneWeek)}
          ${weekBar(tr("Previous 7"), donePrev, "prev")}
        </div>
        <p class="stats-sub">${deltaNote}.</p>
      </section>

      <section class="settings-card">
        <h2>${esc(tr("By list"))}</h2>
        ${listRows ? `<div class="stats-list">${listRows}</div>${moreLists}` : `<p class="stats-sub">${esc(tr("No lists yet."))}</p>`}
      </section>
    </div>

    <p class="stats-foot">${esc(tr("Counts include archived tasks. Deleting a task also removes its history."))}</p>
  `;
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

function visibleTasks() {
  let list = activeIndexed();
  if (filter === "active") list = list.filter(({ task }) => !task.done);
  if (filter === "done") list = list.filter(({ task }) => task.done);
  if (categoryFilter !== "All") list = list.filter(({ task }) => task.category === categoryFilter);
  list = tagged(list);
  if (searchText) {
    const q = searchText.toLowerCase();
    list = list.filter(({ task }) =>
      task.title.toLowerCase().includes(q) ||
      (task.description || "").toLowerCase().includes(q)
    );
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

function render() {
  applyTheme();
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
  $("footer-counts").textContent = remainingLabel(active, done);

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
  sel.innerHTML = `<option value="All">${esc(tr("All"))}</option>` + cats.map((c) => `<option value="${esc(c)}">${esc(categoryLabel(c))}</option>`).join("");
  sel.value = cats.includes(current) ? current : "All";
  categoryFilter = sel.value;

  renderSideLists();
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
    p.textContent = tr("No lists yet.");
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
    lbl.textContent = categoryLabel(c);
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

// The "Today" ring: how much of what's due today (or overdue) is done.
function renderRing() {
  const scope = todayScope();
  const doneN = scope.filter(({ task }) => task.done).length;
  const total = scope.length;
  const pct = total === 0 ? 0 : Math.round((doneN / total) * 100);
  const C = 150.8; // 2 * PI * 24
  $("ring-arc").style.strokeDashoffset = String(C * (1 - pct / 100));
  $("ring-pct").textContent = percentText(pct);
  $("ring-num").textContent = tr("{done} of {total}", { done: doneN, total });
  $("ring-lbl").innerHTML = total === 0
    ? tr("Nothing due today.")
    : tr("done today —<br><b>{n} to go.</b>", { n: total - doneN });
}

function renderHeader() {
  const now = new Date();
  $("head-date").textContent = now.toLocaleDateString(localeTag(), {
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
    head.textContent = `${greeting()}, Youness.`;
    if (overdueN === 0 && todayN === 0) {
      sub.textContent = tr("Nothing due today — you're all clear.");
    } else {
      const big = bigOne();
      let html = trn(todayN,
        "You have <b>{n} task today</b> and <b>{overdue} overdue</b>.",
        "You have <b>{n} tasks today</b> and <b>{overdue} overdue</b>.",
        { overdue: overdueN });
      if (big) {
        const title = big.task.title.length > 48
          ? big.task.title.slice(0, 48) + "…"
          : big.task.title;
        html += tr(" The big one is <b>{title}</b> — it goes first.", { title: esc(title) });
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
    $("head-progress-cap").textContent = tr("{pct}% of today done", { pct });
  } else if (view === "upcoming") {
    head.textContent = tr("Upcoming");
    sub.textContent = upcomingN === 0
      ? tr("Nothing scheduled after today.")
      : trn(upcomingN, "{n} task scheduled after today.", "{n} tasks scheduled after today.");
    prog.hidden = true;
  } else if (view === "overdue") {
    head.textContent = tr("Overdue");
    head.classList.add("overdue-title");
    sub.textContent = overdueN === 0
      ? tr("Nothing overdue — nice.")
      : trn(overdueN, "{n} overdue task — oldest first.", "{n} overdue tasks — oldest first.");
    prog.hidden = true;
  } else if (view === "all") {
    head.textContent = tr("All tasks");
    sub.textContent = trn(total, "{n} task · {done}.", "{n} tasks · {done}.", { done: doneCountLabel(done) });
    prog.hidden = true;
  } else if (view === "completed") {
    head.textContent = tr("Completed");
    sub.textContent = done === 0
      ? tr("Nothing completed yet.")
      : trn(done, "{n} done task.", "{n} done tasks.", { n: done });
    prog.hidden = true;
  } else if (view === "board") {
    head.textContent = tr("Board");
    const todoN = activeList.filter(({ task }) => !task.done && !task.doing).length;
    const doingN = activeList.filter(({ task }) => !task.done && task.doing).length;
    sub.textContent = tr("{todo} to do · {doing} doing · {done}.", { todo: todoN, doing: doingN, done: doneCountLabel(done) });
    prog.hidden = true;
  } else if (view === "archive") {
    head.textContent = tr("Archive");
    const n = tasks.filter((t) => t.archived).length;
    sub.textContent = n === 0
      ? tr("Nothing archived yet.")
      : trn(n, "{n} archived task.", "{n} archived tasks.");
    prog.hidden = true;
  } else if (view === "calendar") {
    head.textContent = tr("Calendar");
    const prefix = `${calYear}-${String(calMonth + 1).padStart(2, "0")}`;
    const n = activeList.filter(({ task }) => task.due && task.due.startsWith(prefix)).length;
    sub.textContent = n === 0
      ? tr("Nothing due in {month}.", { month: calMonthLabel(calYear, calMonth) })
      : trn(n, "{n} task due in {month}.", "{n} tasks due in {month}.", { month: calMonthLabel(calYear, calMonth) });
    prog.hidden = true;
  } else if (view === "stats") {
    head.textContent = tr("Statistics");
    const allDone = tasks.filter((t) => t.done).length;
    sub.textContent = allDone === 0
      ? tr("Finish a task and the numbers start here.")
      : trn(allDone, "{n} task finished so far, archive included.", "{n} tasks finished so far, archive included.");
    prog.hidden = true;
  }
  // Day load: only on the Today view, and only when at least one
  // task today carries an estimate. It is re-rendered with every
  // state change, so it stays live as tasks are added, ticked or edited.
  const load = dayLoadMinutes();
  const loadEl = $("head-load");
  if (view === "today" && load > 0) {
    loadEl.hidden = false;
    loadEl.innerHTML = tr("Today's load: <b>{load}</b>", { load: fmtMinutes(load) });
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
    fb.textContent = tr("▶ Focus this one");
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
  const overdue = tagged(all.filter(({ task }) => isOverdue(task)));
  const today = tagged(all.filter(({ task }) => isDueToday(task)));
  const upcoming = tagged(all.filter(({ task }) => isUpcoming(task)));
  const noDue = tagged(all.filter(({ task }) => !task.due));
  if (overdue.length) {
    box.appendChild(groupSection(tr("Overdue"), taskCountLabel(overdue.length), true, sortedByPriorityThenDue(overdue), true));
  }
  const doneToday = today.filter(({ task }) => task.done).length;
  // The Today group always shows — except when a tag filter leaves
  // it empty, where a "0 tasks" heading would just be noise.
  if (today.length || !tagFilter) {
    box.appendChild(groupSection(
      tr("Today"),
      trn(today.length, "{n} task · {done}", "{n} tasks · {done}", { done: doneCountLabel(doneToday) }),
      false, sortedByPriorityThenDue(today), false));
  }
  if (upcoming.length) {
    box.appendChild(groupSection(tr("Upcoming"), taskCountLabel(upcoming.length), false, sortedByPriorityThenDue(upcoming), false));
  }
  if (noDue.length) {
    box.appendChild(groupSection(tr("No due date"), taskCountLabel(noDue.length), false, sortedByPriorityThenDue(noDue), false));
  }
  if (!overdue.length && !today.length && !upcoming.length && !noDue.length) {
    box.appendChild(emptyNote(tagFilter
      ? tr("No tasks with #{tag} here.", { tag: tagFilter })
      : tr("Nothing due — add a task above and it will show up here.")));
  }
}

function renderUpcoming() {
  const box = $("view-upcoming");
  box.innerHTML = "";
  const list = tagged(activeIndexed().filter(({ task }) => isUpcoming(task)));
  if (!list.length) {
    box.appendChild(emptyNote(tagFilter
      ? tr("No tasks with #{tag} scheduled after today.", { tag: tagFilter })
      : tr("Nothing scheduled after today.")));
    return;
  }
  const byDate = {};
  for (const item of list) (byDate[item.task.due] = byDate[item.task.due] || []).push(item);
  for (const d of Object.keys(byDate).sort()) {
    const items = sortedByPriorityThenDue(byDate[d]);
    let label = new Date(d + "T12:00:00").toLocaleDateString(localeTag(), {
      weekday: "long", day: "numeric", month: "short",
    });
    label = label.charAt(0).toUpperCase() + label.slice(1);
    box.appendChild(groupSection(label, taskCountLabel(items.length), false, items, false));
  }
}

function renderOverdue() {
  const box = $("view-overdue");
  box.innerHTML = "";
  const list = sortedByPriorityThenDue(tagged(activeIndexed().filter(({ task }) => isOverdue(task))));
  if (!list.length) {
    box.appendChild(emptyNote(tagFilter
      ? tr("No overdue tasks with #{tag}.", { tag: tagFilter })
      : tr("Nothing overdue — nice.")));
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
      ? tr("No tasks with #{tag} match.", { tag: tagFilter })
      : tr("No tasks match this filter.")));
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
      ? tr("No completed tasks with #{tag}.", { tag: tagFilter })
      : tr("Nothing completed yet.")));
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
  btn.textContent = tr("Clear completed");
  btn.addEventListener("click", async () => {
    try { tasks = await invoke("clear_completed", {}); render(); }
    catch (e) { alertError(e); }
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
    { status: "todo", title: tr("To do"), empty: tr("Nothing to do."),
      items: activeIndexed().filter(({ task }) => taskStatus(task) === "todo") },
    { status: "doing", title: tr("Doing"), empty: tr("Nothing in progress."),
      items: activeIndexed().filter(({ task }) => taskStatus(task) === "doing") },
    { status: "done", title: tr("Done"), empty: tr("Nothing done yet."),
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
    const q = archiveSearchText.toLowerCase();
    list = list.filter(({ task }) =>
      task.title.toLowerCase().includes(q) ||
      (task.description || "").toLowerCase().includes(q)
    );
  }
  // Newest completed first; a task with no completion date goes last.
  list.sort((a, b) => {
    const da = a.task.completed_at || "", db = b.task.completed_at || "";
    return da < db ? 1 : da > db ? -1 : 0;
  });
  if (!list.length) {
    box.appendChild(emptyNote(archiveSearchText
      ? tr("No archived tasks match “{query}”.", { query: archiveSearchText })
      : tagFilter
        ? tr("No archived tasks with #{tag}.", { tag: tagFilter })
        : tr("Nothing archived yet.")));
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
const CAL_WEEKDAYS = {
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  fr: ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"],
};
const CAL_MONTHS = {
  en: ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"],
  fr: ["janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
};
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
  return `${CAL_MONTHS[language][m]} ${y}`;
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
  prev.textContent = tr("‹ Prev");
  prev.setAttribute("aria-label", tr("Previous month"));
  prev.addEventListener("click", () => calShift(-1));
  nav.appendChild(prev);
  const title = document.createElement("h2");
  title.className = "cal-title";
  title.textContent = calMonthLabel(calYear, calMonth);
  nav.appendChild(title);
  const next = document.createElement("button");
  next.className = "cal-nav-btn";
  next.type = "button";
  next.textContent = tr("Next ›");
  next.setAttribute("aria-label", tr("Next month"));
  next.addEventListener("click", () => calShift(1));
  nav.appendChild(next);
  const todayBtn = document.createElement("button");
  todayBtn.className = "cal-nav-btn cal-today-btn";
  todayBtn.type = "button";
  todayBtn.textContent = tr("Today");
  todayBtn.addEventListener("click", calGoToday);
  nav.appendChild(todayBtn);
  box.appendChild(nav);

  const weekRow = document.createElement("div");
  weekRow.className = "cal-weekdays";
  for (const w of CAL_WEEKDAYS[language]) {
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
    cell.setAttribute("aria-label", new Date(dateStr + "T12:00:00").toLocaleDateString(localeTag(), {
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
      more.textContent = tr("+{n} more", { n: items.length - 3 });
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
      catch (err) { alertError(err); }
    });
    grid.appendChild(cell);
  }
  box.appendChild(grid);

  // The selected day, below the grid: full cards + a quick add.
  const panel = document.createElement("section");
  panel.className = "cal-day";
  let selLabel = new Date(calSelected + "T12:00:00").toLocaleDateString(localeTag(), {
    weekday: "long", day: "numeric", month: "long",
  });
  selLabel = selLabel.charAt(0).toUpperCase() + selLabel.slice(1);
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
    ? tr("no tasks")
    : taskCountLabel(items.length);
  head.appendChild(n);
  panel.appendChild(head);
  if (!items.length) {
    panel.appendChild(emptyNote(tr("Nothing due this day.")));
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
  input.placeholder = tr("Add a task for {date} — try “Call mom 9am”", { date: fmtDay(calSelected) });
  input.setAttribute("aria-label", tr("Add a task for {date}", { date: selLabel }));
  const addBtn = document.createElement("button");
  addBtn.className = "btn btn-small";
  addBtn.type = "submit";
  addBtn.textContent = tr("Add");
  form.append(input, addBtn);
  panel.appendChild(form);
  const err = document.createElement("p");
  err.className = "form-error";
  err.hidden = true;
  err.setAttribute("role", "alert");
  panel.appendChild(err);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const parsed = parseQuickAdd(input.value);
    if (!parsed.title) { showError(err, tr("Type a task name first.")); return; }
    try {
      tasks = await invoke("add_task", {
        input: {
          title: parsed.title,
          due: calSelected,
          priority: parsed.priority || settings.default_priority,
          category: settings.default_category,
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
  cat.textContent = categoryLabel(task.category);
  chips.appendChild(cat);
  const prio = document.createElement("span");
  prio.className = "chip";
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.style.background = priorityHex(task.priority);
  prio.appendChild(dot);
  prio.appendChild(document.createTextNode(priorityLabel(task.priority)));
  chips.appendChild(prio);
  if (task.estimate_minutes) {
    const est = document.createElement("span");
    est.className = "chip";
    est.textContent = "~" + fmtMinutes(task.estimate_minutes);
    chips.appendChild(est);
  }
  // Tag chips: clicking one filters the list to that tag (clicking
  // the active one again clears it). A lighter outline than the
  // category chip, with the '#' prefix.
  for (const tag of task.tags || []) {
    const t = document.createElement("button");
    t.className = "chip chip-tag" + (tagFilter === tag ? " active" : "");
    t.type = "button";
    t.textContent = "#" + tag;
    t.title = tagFilter === tag ? tr("Clear the tag filter") : tr("Show only #{tag} tasks", { tag });
    t.setAttribute("aria-label", tr("Filter by tag {tag}", { tag }));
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
    rec.textContent = "↻ " + recurrenceLabel(task.recurrence);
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
  card.className = "task-card prio-" + task.priority.toLowerCase() + (task.done ? " done" : "");
  card.draggable = !isArchive;
  card.dataset.index = index;

  const grip = document.createElement("span");
  grip.className = "grip";
  grip.title = tr("Drag to reorder");
  grip.textContent = "⠿";
  card.appendChild(grip);

  if (!isArchive) {
    const check = document.createElement("button");
    check.className = "check" + (task.done ? " on" : "");
    check.type = "button";
    check.setAttribute("aria-label", task.done ? tr("Mark as not done") : tr("Mark as done"));
    check.innerHTML = task.done
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
      : "";
    check.addEventListener("click", async () => {
      // One click = one toggle. While a toggle is in flight the
      // button is dead, so rapid clicks cannot race and toggle the
      // task back and forth (or count the same task twice).
      if (check.disabled) return;
      check.disabled = true;
      try { tasks = await invoke("toggle_task", { index }); render(); }
      catch (e) { alertError(e); }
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
    doneLine.textContent = task.completed_at
      ? tr("Done {date}", { date: fmtDay(task.completed_at) })
      : tr("Done");
    body.appendChild(doneLine);
  }

  if (task.description) {
    const desc = document.createElement("p");
    desc.className = "task-desc";
    const full = task.description;
    const shown = expandedDesc.has(index) || full.length <= 140 ? full : full.slice(0, 140) + "…";
    desc.textContent = shown;
    if (full.length > 140) {
      const link = document.createElement("button");
      link.className = "more-link";
      link.type = "button";
      link.textContent = expandedDesc.has(index) ? tr("less") : tr("more");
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
        img.addEventListener("click", () => openAttachment(att.stored_name));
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
    a.textContent = subProgressLabel(doneCount, subs.length, pct);
    line.appendChild(a);
    const bar = document.createElement("span");
    bar.className = "bar";
    const fill = document.createElement("i");
    fill.style.width = pct + "%";
    bar.appendChild(fill);
    line.appendChild(bar);
    const b = document.createElement("span");
    b.textContent = subs.length - doneCount === 0 ? tr("all done") : subLeftLabel(subs.length - doneCount);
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
      catch (e) { box.checked = !box.checked; alertError(e); }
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
    del.title = tr("Remove this step");
    del.setAttribute("aria-label", tr("Remove step"));
    del.addEventListener("click", async (e) => {
      e.preventDefault();
      try { tasks = await invoke("delete_subtask", { index, subIndex: si }); render(); }
      catch (err) { alertError(err); }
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
      catch (err) { alertError(err); }
    });
    body.appendChild(line);
  }
  // Inline add-a-step, right under the steps.
  {
    const addRow = document.createElement("div");
    addRow.className = "subtask-add";
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = tr("+ Add a step...");
    input.setAttribute("aria-label", tr("Add a step"));
    input.addEventListener("keydown", async (e) => {
      if (e.key !== "Enter") return;
      const title = input.value.trim();
      if (!title) return;
      try { tasks = await invoke("add_subtask", { index, title }); render(); }
      catch (err) { alertError(err); }
    });
    addRow.appendChild(input);
    body.appendChild(addRow);
  }

  card.appendChild(body);

  const actions = document.createElement("div");
  actions.className = "task-actions";
  if (isArchive) {
    // Restore: back to the Completed list, done, with the
    // completion date it had. Delete: permanent, with the usual
    // confirm dialog.
    const restoreBtn = document.createElement("button");
    restoreBtn.className = "status-btn";
    restoreBtn.type = "button";
    restoreBtn.textContent = tr("Restore");
    restoreBtn.title = tr("Bring this task back to the Completed list");
    restoreBtn.setAttribute("aria-label", tr("Restore task"));
    restoreBtn.addEventListener("click", async () => { await restoreTask(index); });
    actions.appendChild(restoreBtn);
  } else {
    // Start / Stop: set the task doing (or back to to do) without
    // dragging. A done task has no Start button — it cannot be doing.
    if (!task.done) {
      const startBtn = document.createElement("button");
      startBtn.className = "status-btn" + (task.doing ? " on" : "");
      startBtn.type = "button";
      startBtn.textContent = task.doing ? tr("Stop") : tr("Start");
      startBtn.title = task.doing ? tr("Stop working on this task") : tr("Start working on this task");
      startBtn.setAttribute("aria-label", task.doing ? tr("Stop working on this task") : tr("Start working on this task"));
      startBtn.addEventListener("click", async () => {
        await setTaskStatus(index, false, !task.doing);
      });
      actions.appendChild(startBtn);
    }
    // Save as template: keep this task's shape so it can be created
    // again. The Templates menu opens afterwards, showing the saved
    // template in the list.
    const tplBtn = document.createElement("button");
    tplBtn.className = "status-btn";
    tplBtn.type = "button";
    tplBtn.textContent = tr("Template");
    tplBtn.title = tr("Save this task as a template");
    tplBtn.setAttribute("aria-label", tr("Save this task as a template"));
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
      archBtn.textContent = tr("Archive task");
      archBtn.title = tr("Move this task to the Archive");
      archBtn.setAttribute("aria-label", tr("Archive task"));
      archBtn.addEventListener("click", async () => { await archiveTask(index); });
      actions.appendChild(archBtn);
    }
    const focusBtn = document.createElement("button");
    focusBtn.className = "status-btn focus-action";
    focusBtn.type = "button";
    focusBtn.title = tr("Focus on this task");
    focusBtn.setAttribute("aria-label", tr("Focus on this task"));
    focusBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> ' + esc(tr("Focus"));
    focusBtn.addEventListener("click", () => openFocus(index));
    actions.appendChild(focusBtn);
    const editBtn = document.createElement("button");
    editBtn.className = "icon-btn";
    editBtn.type = "button";
    editBtn.title = tr("Edit");
    editBtn.setAttribute("aria-label", tr("Edit task"));
    editBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
    editBtn.addEventListener("click", () => openEdit(index));
    actions.appendChild(editBtn);
  }
  const delBtn = document.createElement("button");
  delBtn.className = "icon-btn danger";
  delBtn.type = "button";
  delBtn.title = tr("Delete");
  delBtn.setAttribute("aria-label", tr("Delete task"));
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
        sortMode = "Manual";
        render();
      } catch (err) { alertError(err); }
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
  catch (e) { alertError(e); }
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
    num.textContent = tr("Done");
    lbl.textContent = tr("round complete");
    arc.style.strokeDashoffset = String(POMO_RING_C);
    $("focus-eyebrow").textContent = tr("ALL 4 SESSIONS DONE");
  } else {
    num.textContent = fmtMs(remaining);
    lbl.textContent = pomo.phase === "break" ? tr("break — breathe") : tr("left in this session");
    const frac = pomo.lengthMs > 0
      ? Math.min(1, Math.max(0, remaining / pomo.lengthMs))
      : 0;
    arc.style.strokeDashoffset = String(POMO_RING_C * (1 - frac));
    $("focus-eyebrow").textContent = pomo.phase === "break"
      ? tr("BREAK · POMODORO {n} OF {total} DONE", { n: pomo.session, total: POMO_ROUNDS })
      : tr("FOCUS · POMODORO {n} OF {total}", { n: pomo.session, total: POMO_ROUNDS });
  }
  const pauseBtn = $("timer-pause");
  pauseBtn.disabled = done;
  pauseBtn.textContent = pomo.running ? tr("❚❚ Pause") : tr("▶ Resume");
  $("timer-add").disabled = done;
  const skipBtn = $("timer-skip");
  skipBtn.disabled = done || pomo.phase !== "break";
  skipBtn.title = pomo.phase === "break" ? "" : tr("Only during a break");
  $("timer-restart").hidden = !done;
  const note = $("timer-note");
  if (pomo.note) {
    note.hidden = false;
    note.textContent = pomo.note;
  } else {
    note.hidden = true;
  }
  $("focus-timer-svg").setAttribute("aria-label", done
    ? tr("Pomodoro round complete")
    : tr("{time} left in this session", { time: fmtMs(remaining) }));
}
// One tick (every 250 ms): refresh the display, and move to the next
// phase when the current session runs out.
function pomoTick() {
  if (!pomo || !pomo.running) return;
  if (pomoRemainingMs() > 0) { updateTimerDisplay(); return; }
  if (pomo.phase === "work") {
    // A work session ran to the end — that is one finished Focus
    // session for today, counted in the sidebar.
    recordFocusSession();
    if (pomo.session >= POMO_ROUNDS) {
      pomo.phase = "done";
      pomo.running = false;
      pomo.endAt = null;
      pomo.remainingMs = 0;
      pomo.note = tr("Round complete — nice work.");
    } else {
      pomo.phase = "break";
      pomo.lengthMs = POMO_BREAK_MS;
      pomo.remainingMs = POMO_BREAK_MS;
      pomo.endAt = Date.now() + POMO_BREAK_MS;
      pomo.running = true;
      pomo.note = tr("Session done — take a 5-minute break.");
    }
  } else {
    pomo.session += 1;
    pomo.phase = "work";
    pomo.lengthMs = POMO_WORK_MS;
    pomo.remainingMs = POMO_WORK_MS;
    pomo.endAt = Date.now() + POMO_WORK_MS;
    pomo.running = true;
    pomo.note = tr("Break over — back to it.");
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
  pomo.note = tr("Break over — back to it.");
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
    const p = document.createElement("p");
    p.textContent = task.description;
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
    prog.textContent = subProgressLabel(doneCount, subs.length, pct);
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
      b.setAttribute("aria-label", sub.done ? tr("Mark step as not done") : tr("Mark step as done"));
      b.addEventListener("click", async () => {
        try { tasks = await invoke("toggle_subtask", { index: focusIndex, subIndex: si }); render(); }
        catch (e) { alertError(e); }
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
  doneBtn.textContent = task.done ? tr("✓ Mark not done") : tr("✓ Mark done");
  doneBtn.addEventListener("click", async () => {
    try {
      tasks = await invoke("toggle_task", { index: focusIndex });
      pomo = null; // marking the focused task done stops and resets the timer
      closeFocus();
    } catch (e) { alertError(e); }
  });
  box.appendChild(doneBtn);
  const next = nextUp(focusIndex);
  $("focus-next").innerHTML = next
    ? tr("Next up: <b>{title}</b>", { title: esc(next.task.title) })
    : tr("Nothing next — you're clear.");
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
    x.setAttribute("aria-label", tr("Remove attachment"));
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
// reminder: "2026-12-02 09:00", priority: null, tags: [] }.
// "#word" tokens become tags: "Buy milk #groceries tomorrow" gives
// tags ["groceries"] and the token is stripped from the title.
// Pure: no DOM, no Tauri. "Today" is the local date at call time.
// Rules: matching is case-insensitive and word-boundary aware, so
// "tomorrow" inside "tomorrowland" never matches and "may" only
// matches as a month next to a day number ("may 5"); the FIRST date
// in the text wins; a time with no date means today; a time sets the
// reminder to that time on the parsed date; if stripping leaves the
// title empty, the whole text is the title and the date is ignored
// (never drop a task, never error).
function parseQuickAdd(text) {
  const original = (text || "").trim();
  if (!original) return { title: "", due: "", reminder: "", priority: null, tags: [] };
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
  const TIME_OF_DAY = { morning: [9, 0], afternoon: [14, 0], evening: [18, 0], night: [21, 0] };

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
    [/\btomorrow\b/g, () => addDays(today, 1)],
    [/\bdemain\b/g, () => addDays(today, 1)],
    [/\btoday\b/g, () => today],
    [/\btonight\b/g, () => today],
    [/\baujourd['\u2019]hui\b/g, () => today],
  ];
  for (const [re, fn] of relRes) {
    while ((m = re.exec(lower))) pushDate(fn(m), m.index, m.index + m[0].length);
  }
  const weekdayRe = new RegExp(`\\b(${weekdayAlt})\\b`, "g");
  while ((m = weekdayRe.exec(lower))) {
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
  const todRe = /\b(morning|afternoon|evening|night)\b/g;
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

  // --- build the result ---
  let dueDate = chosenDate ? chosenDate.date : null;
  if (!dueDate && chosenTime) dueDate = today; // a time with no date means today
  const due = dueDate ? fmtDate(dueDate) : "";
  const reminder = chosenTime
    ? `${fmtDate(dueDate)} ${pad2(chosenTime.h)}:${pad2(chosenTime.m)}`
    : "";
  const priority = chosenPrio ? chosenPrio.value : null;
  const tags = normalizeTags(tagCands.map((c) => c.tag));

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
  if (chosenTime) spans.push([chosenTime.start, chosenTime.end]);
  if (chosenPrio) spans.push([chosenPrio.start, chosenPrio.end]);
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
  if (!title) return { title: original, due: "", reminder: "", priority: null, tags: [] };
  return { title, due, reminder, priority, tags };
}
// --- end quick-add parser ---

// A short label for a due date in the quick-add preview.
function quickDueLabel(due) {
  if (!due) return "";
  if (due === todayStr()) return tr("today");
  if (due === dateOffset(1)) return tr("tomorrow");
  return fmtDay(due);
}

// The live hint under the add bar: what the quick-add parser
// understood ("→ Due tomorrow · Reminder 09:00 · #groceries"). Only
// shown when the parser found a date, a time, a priority word or a tag.
function updateQuickPreview() {
  const el = $("quick-preview");
  if (!el) return;
  const parsed = parseQuickAdd($("new-title").value);
  const parts = [];
  if (parsed.due) parts.push(tr("Due {date}", { date: quickDueLabel(parsed.due) }));
  if (parsed.reminder) parts.push(tr("Reminder {time}", { time: parsed.reminder.slice(11) }));
  if (parsed.priority) {
    parts.push(parsed.priority === "High" ? tr("High priority") : tr("Low priority"));
  }
  if (parsed.tags && parsed.tags.length) parts.push(parsed.tags.map((t) => "#" + t).join(" "));
  if (!parts.length) { el.hidden = true; el.textContent = ""; return; }
  el.hidden = false;
  el.textContent = "→ " + parts.join(" · ");
}

async function submitAdd(e) {
  e.preventDefault();
  const rawTitle = $("new-title").value;
  const parsed = parseQuickAdd(rawTitle);
  const category = $("new-category").value === "__custom"
    ? categoryStored($("new-custom-category").value.trim()) || "Other"
    : $("new-category").value;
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
  $("confirm-text").textContent = tr('Delete "{title}"?', { title: tasks[index].title });
  $("confirm-dialog").showModal();
}
async function doDelete(index) {
  try { tasks = await invoke("delete_task", { index }); render(); }
  catch (e) { alertError(e); }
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
  $("edit-category").value = categoryLabel(task.category);
  $("edit-reminder").value = isoToPicker(task.reminder);
  $("edit-recurrence").value = task.recurrence;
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
      row.appendChild(img);
    }
    const name = document.createElement("span");
    name.textContent = att.original_name;
    row.appendChild(name);
    const openBtn = document.createElement("button");
    openBtn.className = "btn btn-ghost btn-small";
    openBtn.type = "button";
    openBtn.textContent = tr("Open");
    openBtn.addEventListener("click", () => openAttachment(att.stored_name));
    row.appendChild(openBtn);
    const rm = document.createElement("button");
    rm.className = "btn btn-ghost btn-small";
    rm.type = "button";
    rm.textContent = tr("Remove");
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
    span.textContent = sub.title;
    line.appendChild(span);
    const rm = document.createElement("button");
    rm.className = "icon-btn danger";
    rm.type = "button";
    rm.textContent = "×";
    rm.setAttribute("aria-label", tr("Delete step"));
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
  if (!title) return tr("Type a task name first.");
  const due = $("edit-due").value.trim();
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return tr("Use YYYY-MM-DD for the due date.");
  const reminderSpace = pickerToSpace($("edit-reminder").value.trim());
  if (reminderSpace && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(reminderSpace)) {
    return tr("Pick a valid reminder date and time.");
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
    category: categoryStored($("edit-category").value.trim()) || "Other",
    description: $("edit-description").value,
    attachments: editAttachments,
    reminder: pickerToIso($("edit-reminder").value.trim()),
    reminder_fired: old.reminder_fired,
    recurrence: $("edit-recurrence").value,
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
  const parts = [];
  if (t.category) parts.push(categoryLabel(t.category));
  const tags = (t.tags || []).map((tag) => "#" + tag);
  if (tags.length) parts.push(tags.join(" "));
  if (t.estimate_minutes) parts.push("~" + fmtMinutes(t.estimate_minutes));
  if (t.due_offset_days != null) {
    parts.push(t.due_offset_days === 0
      ? tr("due today")
      : trn(t.due_offset_days, "due in {n} day", "due in {n} days", { n: t.due_offset_days }));
  }
  if (t.recurrence && t.recurrence !== "None") {
    parts.push(tr("Repeats: {recurrence}", { recurrence: recurrenceLabel(t.recurrence) }));
  }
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
    due_offset_days: offset == null ? null : Math.max(0, offset),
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
    subtasks: (tpl.subtasks || []).map((title) => ({ title, done: false })),
    completed_at: null,
    estimate_minutes: tpl.estimate_minutes ?? null,
    tags: normalizeTags(tpl.tags || []),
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
    else alertError(err);
    return false;
  }
}

async function useTemplate(name) {
  try {
    tasks = await invoke("use_template", { name });
    $("template-menu").hidden = true;
    render();
  } catch (e) { alertError(e); }
}

async function deleteTemplate(name) {
  try {
    templates = await invoke("delete_template", { name });
    renderTemplateMenu();
    renderTemplateList();
  } catch (e) { alertError(e); }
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
    p.textContent = tr("No templates yet — save one from a task.");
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
    del.textContent = tr("Delete");
    del.addEventListener("click", () => deleteTemplate(tpl.name));
    row.appendChild(del);
    list.appendChild(row);
  }
}

// ---------- Settings ----------
function renderSettings() {
  $("set-language").value = language === "fr" ? "French" : "English";
  $("set-theme").value = settings.theme;
  $("set-default-priority").value = settings.default_priority;
  $("set-default-category").value = categoryLabel(settings.default_category);
  $("set-default-sort").value = settings.default_sort;
  $("set-confirm-delete").checked = settings.confirm_delete;
  $("path-tasks").textContent = dataPaths.tasks || "—";
  $("path-settings").textContent = dataPaths.settings || "—";
  $("path-attachments").textContent = dataPaths.attachments || "—";
  renderTemplateList();
}

async function saveSettingsFromForm() {
  settings = {
    ...settings,
    theme: $("set-theme").value,
    default_priority: $("set-default-priority").value,
    default_category: categoryStored($("set-default-category").value.trim()) || "Work",
    default_sort: $("set-default-sort").value,
    confirm_delete: $("set-confirm-delete").checked,
    language: language === "fr" ? "French" : "English",
  };
  try {
    await invoke("save_settings", { settings });
    applyTheme();
  } catch (e) { alertError(e); }
}

// ---------- Quick search (Ctrl+K) ----------
// A palette that searches every task — title, description, tags,
// category — from any view. Picking a result jumps to it in the All
// view with the search filter set, so the task is right there.
let paletteSelected = 0;
function paletteMatches(q) {
  const query = q.trim().toLowerCase();
  if (!query) return [];
  const needle = query.replace(/^#/, "");
  return allIndexed().filter(({ task }) => {
    const hay = [task.title, task.description || "", task.category, ...(task.tags || [])].join(" ").toLowerCase();
    return hay.includes(needle);
  }).slice(0, 8);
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
function renderPaletteResults() {
  const q = $("palette-input").value;
  const box = $("palette-results");
  box.innerHTML = "";
  const matches = paletteMatches(q);
  if (!q.trim()) {
    box.innerHTML = `<p class="palette-empty">${esc(tr("Type to search all your tasks."))}</p>`;
    return;
  }
  if (!matches.length) {
    box.innerHTML = `<p class="palette-empty">${esc(tr('No task matches "{query}".', { query: q }))}</p>`;
    return;
  }
  paletteSelected = Math.max(0, Math.min(paletteSelected, matches.length - 1));
  matches.forEach(({ task, index }, i) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "palette-row" + (i === paletteSelected ? " selected" : "");
    const t = document.createElement("span");
    t.className = "palette-title";
    t.textContent = task.title;
    row.appendChild(t);
    const meta = document.createElement("span");
    meta.className = "palette-meta";
    meta.textContent = [categoryLabel(task.category), task.due ? fmtDay(task.due) : "", task.done ? tr("Done") : ""].filter(Boolean).join(" · ");
    row.appendChild(meta);
    row.addEventListener("click", () => jumpToTask(index));
    box.appendChild(row);
  });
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
        title: "Prepare the SEMS soutenance deck",
        // Due today (not in 4 days) so its 45-minute estimate counts
        // toward the day's load in the preview: 45 + 30 = 1h 15m.
        // Started, so the board has a task in the Doing column.
        done: false, doing: true, due: d(0), priority: "High", category: "Work",
        description: "15 minutes, decision-support first: the dashboard is the cockpit. Keep the payroll numbers from November (brute 31 700, nette 26 928,09) on one slide.",
        attachments: [{ stored_name: "deck-notes-1.png", original_name: "deck-notes.png" }],
        reminder: null, reminder_fired: false, recurrence: "None",
        completed_at: null, estimate_minutes: 45, tags: ["sems"],
        archived: false,
        subtasks: [
          { title: "Outline: problem, decision-support, demo", done: true },
          { title: "Payroll slide with the November figures", done: false },
          { title: "Rehearse once out loud", done: false },
        ],
      },
      {
        title: "Review BD Chapter 1 before class",
        done: false, doing: false, due: d(0), priority: "Medium", category: "Work",
        description: "BD vs SGBD, the 7 functions, Sara's file-based example. The trap: WHERE never filters an aggregate.",
        attachments: [], reminder: null, reminder_fired: false, recurrence: "None",
        completed_at: null, estimate_minutes: 30, tags: [],
        archived: false,
        subtasks: [],
      },
      {
        title: "Water the plants",
        done: false, doing: false, due: d(0), priority: "Low", category: "Personal",
        description: "Use the green can.",
        attachments: [], reminder: d(0) + "T08:00:00", reminder_fired: false, recurrence: "Daily",
        completed_at: null, estimate_minutes: null, tags: [],
        archived: false,
        subtasks: [{ title: "Balcony", done: false }],
      },
      {
        title: "Buy milk",
        done: true, doing: false, due: null, priority: "Low", category: "Personal",
        description: "", attachments: [], reminder: null, reminder_fired: false,
        recurrence: "None", subtasks: [],
        // Finished today, so the stats have something to show.
        completed_at: d(0), estimate_minutes: null, tags: ["groceries"],
        archived: false,
      },
    ],
    settings: {
      theme: "System", default_priority: "Medium", default_category: "Work",
      default_sort: "Priority", confirm_delete: true,
      focus_today_date: null, focus_today_count: 0, language: "English",
    },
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
      return ok({ tasks: m.tasks, settings: m.settings });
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
          stored_name: fileName(p), original_name: fileName(p),
        })),
        reminder: inp.reminder.trim() ? inp.reminder.trim().replace(" ", "T") + ":00" : null,
        reminder_fired: false, recurrence: inp.recurrence, subtasks: [],
        completed_at: null, estimate_minutes: est,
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
      const nextDueFor = (task) => {
        const base = task.due ? new Date(task.due + "T12:00:00") : new Date();
        if (task.recurrence === "Daily") base.setDate(base.getDate() + 1);
        if (task.recurrence === "Weekly") base.setDate(base.getDate() + 7);
        if (task.recurrence === "Monthly") base.setMonth(base.getMonth() + 1);
        return base.toISOString().slice(0, 10);
      };
      const pendingOccurrence = (task) => m.tasks.findIndex((o, i) =>
        i !== args.index && !o.done && !o.archived
        && o.title === task.title && o.recurrence === task.recurrence
        && o.due === nextDueFor(task));
      if (t.done && t.recurrence !== "None") {
        if (pendingOccurrence(t) === -1) {
          const next = JSON.parse(JSON.stringify(t));
          next.done = false;
          // The new occurrence has not been started yet.
          next.doing = false;
          next.reminder_fired = false;
          // The new occurrence has not been done yet, and it is not
          // filed away.
          next.completed_at = null;
          next.archived = false;
          next.subtasks = next.subtasks.map((s) => ({ title: s.title, done: false }));
          next.due = nextDueFor(t);
          m.tasks.push(next);
        }
      } else if (!t.done && wasDone && t.recurrence !== "None") {
        const pos = pendingOccurrence(t);
        if (pos !== -1) m.tasks.splice(pos, 1);
      }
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
      return ok("/home/youss/Pictures/note.png");
    case "attach_to_task":
      m.tasks[args.index].attachments.push({
        stored_name: fileName(args.source),
        original_name: fileName(args.source),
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
    case "save_settings":
      m.settings = args.settings;
      return ok(null);
    case "export_tasks":
      return ok("/home/youss/.local/share/todo-app/tasks-export.json");
    case "import_tasks": {
      // Mock: pretend the picked file holds one task, and add it.
      m.tasks.push({
        title: "Imported task", description: "", due: null, priority: "Medium",
        category: "Work", done: false, doing: false, archived: false,
        reminder: null, recurrence: "None", estimate_minutes: null,
        tags: [], subtasks: [], attachments: [], completed_at: null,
      });
      return ok(m.tasks);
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
        due_offset_days: tpl.due_offset_days ?? null,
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
      m.tasks.push(templateToTask(tpl));
      return ok(m.tasks);
    }
    default:
      fail("Unknown command: " + cmd);
  }
}

// ---------- Wire up ----------
function init() {
  applyLanguage();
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
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select" || e.target.isContentEditable) return;
    if (e.key === "/") {
      e.preventDefault();
      if (view !== "all") setView("all");
      $("search").focus();
    }
    if (e.key === "n") {
      e.preventDefault();
      if (view === "settings" || view === "stats") setView("today");
      if (focusIndex !== null) closeFocus();
      $("new-title").focus();
    }
    if (e.key === "Escape") {
      // The Templates menu closes first, then the Focus view.
      if (!$("template-menu").hidden) $("template-menu").hidden = true;
      else if (focusIndex !== null) closeFocus();
    }
  });
  $("new-category").addEventListener("change", () => {
    $("custom-category-wrap").hidden = $("new-category").value !== "__custom";
    if ($("new-category").value === "__custom") $("new-custom-category").focus();
  });
  $("btn-attach").addEventListener("click", async () => {
    try {
      const path = await invoke("pick_file", {});
      if (!path) return;
      pendingAttachments.push({ path, name: fileName(path) });
      renderPendingAttachments();
    } catch (e) { alertError(e); }
  });

  document.querySelectorAll(".filter-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".filter-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      filter = btn.dataset.filter;
      render();
    });
  });
  $("search").addEventListener("input", (e) => { searchText = e.target.value; render(); });
  // Quick search palette: typing filters, arrows move, Enter opens.
  $("btn-quick-search").addEventListener("click", openPalette);
  $("palette-input").addEventListener("input", () => { paletteSelected = 0; renderPaletteResults(); });
  $("palette-input").addEventListener("keydown", (e) => {
    const rows = document.querySelectorAll(".palette-row");
    if (e.key === "ArrowDown") { e.preventDefault(); paletteSelected = Math.min(paletteSelected + 1, rows.length - 1); renderPaletteResults(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); paletteSelected = Math.max(paletteSelected - 1, 0); renderPaletteResults(); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const m = paletteMatches($("palette-input").value);
      if (m[paletteSelected]) jumpToTask(m[paletteSelected].index);
    }
  });
  $("palette-backdrop").addEventListener("click", (e) => {
    if (e.target === $("palette-backdrop")) closePalette();
  });
  $("sort-by").addEventListener("change", (e) => { sortMode = e.target.value; render(); });
  $("category-filter").addEventListener("change", (e) => { categoryFilter = e.target.value; render(); });
  // Clear the tag filter (the ✕ in the bar above the task list).
  $("tag-filter-clear").addEventListener("click", () => { tagFilter = null; render(); });
  // Search the Archive view (title or description).
  $("archive-search").addEventListener("input", (e) => { archiveSearchText = e.target.value; render(); });
  $("btn-clear-completed").addEventListener("click", async () => {
    try { tasks = await invoke("clear_completed", {}); render(); }
    catch (e) { alertError(e); }
  });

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
  $("set-language").addEventListener("change", (e) => setLanguage(e.target.value));
["set-theme","set-default-priority","set-default-category","set-default-sort","set-confirm-delete"]
    .forEach((id) => $(id).addEventListener("change", saveSettingsFromForm));
  $("btn-export").addEventListener("click", async () => {
    try {
      const path = await invoke("export_tasks", {});
      const note = $("export-note");
      note.hidden = false;
      note.textContent = tr("Exported to {path}", { path });
    } catch (e) { alertError(e); }
  });
  $("btn-import").addEventListener("click", async () => {
    try {
      const path = await invoke("pick_file", {});
      if (!path) return;
      const before = tasks.length;
      tasks = await invoke("import_tasks", { path });
      const note = $("export-note");
      note.hidden = false;
      const count = tasks.length - before;
      note.textContent = trn(count,
        "Imported {n} task from {file}.",
        "Imported {n} tasks from {file}.",
        { n: count, file: fileName(path) });
      render();
    } catch (e) { alertError(e); }
  });
  $("btn-clear-all").addEventListener("click", async () => {
    if (!window.confirm(tr("Delete every task? This cannot be undone."))) return;
    try { tasks = await invoke("clear_all", {}); render(); }
    catch (e) { alertError(e); }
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
          stored_name: fileName(path),
          original_name: fileName(path),
        });
      }
      renderEditAttachments();
    } catch (e) { alertError(e); }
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
      settings = { ...settings, ...(state.settings || {}) };
      language = settings.language === "French" ? "fr" : "en";
      try { localStorage.setItem("todo.language", language); } catch (_) {}
      applyLanguage();
      sortMode = settings.default_sort || "Priority";
      try { dataPaths = await invoke("get_data_paths", {}); } catch (_) {}
      try { templates = await invoke("get_templates", {}); } catch (_) { templates = []; }
    } catch (e) {
      tasks = [];
    }
    render();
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
