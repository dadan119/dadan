(() => {
  "use strict";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const STORAGE = { tasks: "lifeos_tasks_v1", notes: "lifeos_notes_v1", focus: "lifeos_focus_v1", theme: "lifeos_theme_v1" };
  const REMINDER_STORAGE = "lifeos_task_reminders_sent_v1";
  const todayKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
  const safeLoad = (key, fallback) => { try { const value = JSON.parse(localStorage.getItem(key)); return value ?? fallback; } catch { return fallback; } };
  const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { toast("Penyimpanan browser tidak tersedia. Periksa ruang penyimpanan perangkat, lalu coba lagi."); } };
  let tasks = safeLoad(STORAGE.tasks, []);
  if (!Array.isArray(tasks)) tasks = [];
  let notes = safeLoad(STORAGE.notes, []);
  if (!Array.isArray(notes)) notes = [];
  let focusData = safeLoad(STORAGE.focus, {});
  if (!focusData || typeof focusData !== "object" || Array.isArray(focusData)) focusData = {};
  let currentMonth = new Date(); currentMonth.setDate(1);
  let timerInterval = null, timerRemaining = 25 * 60, selectedMinutes = 25, timerEndAt = null, running = false;
  let toastTimer = null, editingNoteId = null;

  function toast(message, symbol = "✳") {
    const region = $("#toastRegion"); if (!region) return;
    const node = document.createElement("div"); node.className = "toast";
    const icon = document.createElement("span"); icon.textContent = symbol;
    const text = document.createElement("div"); text.textContent = message;
    node.append(icon, text); region.append(node);
    window.setTimeout(() => { node.style.opacity = "0"; node.style.transform = "translateY(8px)"; window.setTimeout(() => node.remove(), 260); }, 2800);
  }
  function escapeText(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
  }
  function formatDate(dateString, options = { day:"numeric", month:"short" }) {
    if (!dateString) return "Tanpa tenggat";
    const date = new Date(`${dateString}T12:00:00`);
    return Number.isNaN(date.getTime()) ? "Tanpa tenggat" : new Intl.DateTimeFormat("id-ID", options).format(date);
  }
  function todayFocus() { const key = todayKey(); if (!focusData[key]) focusData[key] = { sessions: 0, minutes: 0 }; return focusData[key]; }
  function getGreeting() {
    const hour = new Date().getHours();
    return hour < 11 ? "Selamat pagi" : hour < 15 ? "Selamat siang" : hour < 19 ? "Selamat sore" : "Selamat malam";
  }
  function updateDateLabels() {
    const now = new Date();
    $("#topDate").textContent = new Intl.DateTimeFormat("id-ID", { weekday:"short", month:"short", day:"2-digit" }).format(now).toUpperCase();
    $("#heroDate").textContent = new Intl.DateTimeFormat("id-ID", { weekday:"long", month:"long", day:"numeric" }).format(now).toUpperCase();
    $("#greetingTitle").innerHTML = `${getGreeting()}<span class="title-period">.</span>`;
    document.title = "LifeOS — " + new Intl.DateTimeFormat("id-ID", { day:"numeric", month:"long" }).format(now);
  }

  function showPage(target) {
    const valid = ["overview", "tasks", "notes", "focus"].includes(target) ? target : "overview";
    $$(".page-section").forEach(section => section.classList.toggle("active-section", section.id === valid));
    $$(".nav-link").forEach(link => link.classList.toggle("active", link.dataset.target === valid));
    $("#currentPageLabel").textContent = ({overview:"Beranda",tasks:"Tugas",notes:"Catatan cepat",focus:"Ruang fokus"})[valid];
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (valid === "tasks") renderTasks();
    if (valid === "notes") renderNotes();
    if (valid === "focus") updateFocusStats();
  }
  function reminderStatusText() {
    const status = $("#reminderStatus");
    const button = $("#enableReminders");
    if (!status || !button) return;
    if (!("Notification" in window)) {
      status.textContent = "Browser ini belum mendukung notifikasi. Buka LifeOS di browser yang mendukung notifikasi.";
      button.textContent = "Tidak tersedia";
      button.disabled = true;
    } else if (Notification.permission === "granted") {
      status.textContent = "Notifikasi aktif. Pengingat tanggal tugas akan muncul saat LifeOS dibuka.";
      button.textContent = "Notifikasi aktif";
      button.disabled = true;
    } else if (Notification.permission === "denied") {
      status.textContent = "Izin notifikasi diblokir. Ubah izin situs dari pengaturan browser untuk mengaktifkannya.";
      button.textContent = "Periksa izin browser";
      button.disabled = false;
    } else {
      status.textContent = "Aktifkan notifikasi agar LifeOS mengingatkan saat tanggal tugas tiba.";
      button.textContent = "Aktifkan pengingat";
      button.disabled = false;
    }
  }
  function checkTaskReminders() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const today = todayKey();
    const sent = safeLoad(REMINDER_STORAGE, []);
    const sentKeys = new Set(Array.isArray(sent) ? sent : []);
    let changed = false;
    tasks.filter(task => !task.done && task.due === today).forEach(task => {
      const key = `${task.id}:${task.due}`;
      if (sentKeys.has(key)) return;
      const notification = new Notification("Pengingat tugas — LifeOS", {
        body: `Hari ini tenggat tugas: ${task.title}`,
        tag: `lifeos-task-${task.id}`,
        icon: "./favicon.ico"
      });
      notification.onclick = () => {
        window.focus();
        showPage("tasks");
        notification.close();
      };
      toast(`Pengingat: hari ini tenggat "${task.title}".`, "♧");
      sentKeys.add(key);
      changed = true;
    });
    if (changed) save(REMINDER_STORAGE, [...sentKeys]);
  }
  async function enableTaskReminders() {
    if (!("Notification" in window)) {
      toast("Browser ini belum mendukung notifikasi.", "!");
      reminderStatusText();
      return;
    }
    if (Notification.permission === "denied") {
      toast("Izin notifikasi diblokir. Aktifkan izin situs melalui pengaturan browser.", "!");
      reminderStatusText();
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      reminderStatusText();
      if (permission === "granted") {
        toast("Pengingat aktif. Tugas yang jatuh tempo hari ini akan diingatkan.", "✓");
        checkTaskReminders();
      } else {
        toast("Izin notifikasi belum diberikan.", "!");
      }
    } catch {
      toast("Tidak dapat meminta izin notifikasi dari browser ini.", "!");
      reminderStatusText();
    }
  }

  function taskMarkup(task, full = false) {
    const due = task.due ? formatDate(task.due) : "Tanpa tenggat";
    return `<article class="task-row ${task.done ? "is-complete" : ""}" data-task-id="${escapeText(task.id)}">
      <input class="task-check" type="checkbox" aria-label="Tandai tugas selesai" ${task.done ? "checked" : ""} data-action="toggle">
      <div class="task-copy"><strong>${escapeText(task.title)}</strong><small>${escapeText(task.category || "Personal")} · ${escapeText(due)}</small></div>
      <span class="category-tag">${escapeText(task.category || "Personal")}</span>
      ${full ? `<div class="task-row-actions"><button type="button" data-action="edit" aria-label="Edit tugas" title="Edit">✎</button><button type="button" data-action="delete" aria-label="Hapus tugas" title="Hapus">×</button></div>` : ""}
    </article>`;
  }
  function emptyState(title, subtitle, symbol = "✓") {
    return `<div class="empty-state"><span>${symbol}</span><strong>${escapeText(title)}</strong><br>${escapeText(subtitle)}</div>`;
  }
  function renderTasks() {
    const active = tasks.filter(t => !t.done);
    const done = tasks.filter(t => t.done);
    $("#navTaskCount").textContent = active.length;
    $("#completedStat").textContent = done.length;
    $("#totalStat").textContent = `/ ${tasks.length} tugas`;
    const pct = tasks.length ? Math.round(done.length / tasks.length * 100) : 0;
    $("#taskProgressBar").style.width = pct + "%";
    $("#taskPercent").textContent = pct + "%";
    $("#taskProgressText").textContent = tasks.length ? `${active.length} tugas tersisa` : "Mulai dengan satu tugas sederhana";
    $("#managerTaskCount").textContent = tasks.length;
    $("#activeBreakdown").textContent = active.length;
    $("#doneBreakdown").textContent = done.length;
    $("#bigProgressValue").textContent = pct + "%";
    $("#bigProgressRing").style.background = `conic-gradient(var(--cyan) ${pct*3.6}deg, #24415c ${pct*3.6}deg)`;
    const overview = $("#overviewTaskList");
    const priority = [...active, ...done].slice(0, 4);
    overview.innerHTML = priority.length ? priority.map(t => taskMarkup(t)).join("") : emptyState("Belum ada tugas", "Tambahkan tugas pertamamu untuk mulai.", "＋");
    const filter = $("#taskFilter")?.value || "all";
    const query = ($("#taskSearch")?.value || "").trim().toLowerCase();
    let filtered = tasks.filter(t => (filter === "all" || (filter === "active" && !t.done) || (filter === "completed" && t.done)) && `${t.title} ${t.category}`.toLowerCase().includes(query));
    filtered.sort((a,b) => Number(a.done) - Number(b.done) || (a.due || "9999").localeCompare(b.due || "9999"));
    $("#fullTaskList").innerHTML = filtered.length ? filtered.map(t => taskMarkup(t, true)).join("") : emptyState(tasks.length ? "Tugas tidak ditemukan" : "Belum ada tugas", tasks.length ? "Coba gunakan kata kunci atau filter yang berbeda." : "Pilih tombol “Tugas baru” untuk mulai membuat daftar tugas.", "✓");
    renderCalendar(); renderStats();
  }
  function renderStats() {
    $("#notesStat").textContent = notes.length;
    $("#latestNotePreview").textContent = notes[0]?.title || "Ide hebat dapat dimulai dari satu catatan kecil.";
    const data = todayFocus();
    $("#focusStat").textContent = data.sessions;
    $("#focusMinutesToday").textContent = `${data.minutes} menit`;
    $("#focusSessionsToday").textContent = `${data.sessions} sesi`;
  }
  function renderCalendar() {
    const year = currentMonth.getFullYear(), month = currentMonth.getMonth();
    $("#calendarMonth").textContent = new Intl.DateTimeFormat("id-ID", { month:"long", year:"numeric" }).format(currentMonth);
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = todayKey();
    const dueDates = new Set(tasks.filter(t => t.due && !t.done).map(t => t.due));
    const names = ["Min","Sen","Sel","Rab","Kam","Jum","Sab"];
    let html = names.map(n => `<div class="calendar-day-name">${n}</div>`).join("");
    for (let i=0; i<firstDay; i++) html += `<div class="calendar-day empty"></div>`;
    for (let day=1; day<=daysInMonth; day++) {
      const key = `${year}-${String(month+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
      const classes = ["calendar-day", key === today ? "today" : "", dueDates.has(key) ? "has-task" : ""].filter(Boolean).join(" ");
      html += `<button type="button" class="${classes}" data-calendar-date="${key}" aria-label="${day} ${new Intl.DateTimeFormat("id-ID",{month:"long"}).format(currentMonth)}${dueDates.has(key) ? ", ada tugas" : ""}" title="${dueDates.has(key) ? "Ada tugas dengan tenggat" : "Pilih tanggal"}">${day}</button>`;
    }
    $("#calendarGrid").innerHTML = html;
  }
  function handleCalendarDateClick(event) {
    const dayButton = event.target.closest("[data-calendar-date]");
    if (!dayButton) return;
    const selectedDate = dayButton.dataset.calendarDate;
    const dueTasks = tasks.filter(task => task.due === selectedDate && !task.done);
    if (dueTasks.length) {
      toast(`${dueTasks.length} tugas: ${dueTasks.map(task => task.title).join(", ")}`, "•");
      return;
    }
    openTaskDialog();
    $("#taskDueInput").value = selectedDate;
    toast("Tanggal target berhasil dipilih. Sekarang masukkan nama tugas.", "＋");
  }

  function openTaskDialog(task = null) {
    $("#taskForm").reset();
    $("#taskIdInput").value = task?.id || "";
    $("#taskTitleInput").value = task?.title || "";
    $("#taskCategoryInput").value = task?.category || "Personal";
    $("#taskDueInput").value = task?.due || "";
    $("#taskDialogTitle").textContent = task ? "Edit tugas" : "Tambah tugas";
    const dialog = $("#taskDialog");
    if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
    window.setTimeout(() => $("#taskTitleInput").focus(), 80);
  }
  function closeTaskDialog() {
    const dialog = $("#taskDialog");
    if (dialog.open && typeof dialog.close === "function") dialog.close(); else dialog.removeAttribute("open");
  }
  function handleTaskSubmit(event) {
    event.preventDefault();
    const title = $("#taskTitleInput").value.trim();
    if (!title) { toast("Nama tugas wajib diisi.", "!"); return; }
    const id = $("#taskIdInput").value;
    const values = { title, category: $("#taskCategoryInput").value, due: $("#taskDueInput").value };
    if (id) {
      const existing = tasks.find(t => t.id === id);
      if (existing) Object.assign(existing, values);
      toast("Perubahan tugas berhasil disimpan.", "✓");
    } else {
      tasks.unshift({ id: cryptoId(), ...values, done: false, createdAt: Date.now() });
      toast("Tugas baru berhasil ditambahkan ke daftar.", "＋");
    }
    save(STORAGE.tasks, tasks); closeTaskDialog(); renderTasks();
  }
  function cryptoId() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2,9)}`; }
  function handleTaskAction(event) {
    const row = event.target.closest("[data-task-id]"); if (!row) return;
    const task = tasks.find(t => t.id === row.dataset.taskId); if (!task) return;
    const action = event.target.dataset.action;
    if (event.target.matches('[data-action="toggle"]')) {
      task.done = event.target.checked;
      save(STORAGE.tasks, tasks); renderTasks();
      toast(task.done ? "Bagus! Satu tugas berhasil diselesaikan." : "Tugas dipindahkan kembali ke daftar belum selesai.", task.done ? "✓" : "↺");
    } else if (action === "edit") openTaskDialog(task);
    else if (action === "delete") {
      tasks = tasks.filter(t => t.id !== task.id); save(STORAGE.tasks, tasks); renderTasks(); toast("Tugas berhasil dihapus.", "×");
    }
  }

  function renderNotes() {
    const query = ($("#noteSearch").value || "").trim().toLowerCase();
    const filtered = notes.filter(note => `${note.title} ${note.body}`.toLowerCase().includes(query));
    $("#notesCountPill").textContent = notes.length;
    $("#notesList").innerHTML = filtered.length ? filtered.map(note => `<article class="note-card" data-note-id="${escapeText(note.id)}"><div class="note-card-top"><span>${escapeText(formatDate(note.createdAtDate, {day:"numeric",month:"short",year:"numeric"}))}</span><div class="note-card-actions"><button data-note-action="edit" title="Edit catatan" aria-label="Edit catatan">✎</button><button data-note-action="delete" title="Hapus catatan" aria-label="Hapus catatan">×</button></div></div><h4>${escapeText(note.title)}</h4><p>${escapeText(note.body)}</p></article>`).join("") : emptyState(notes.length ? "Catatan tidak ditemukan" : "Belum ada catatan", notes.length ? "Coba gunakan kata kunci pencarian lain." : "Ide pertamamu bisa dimulai di panel sebelah.", "✎");
    renderStats();
  }
  function saveNote() {
    const title = $("#noteTitle").value.trim() || "Catatan tanpa judul";
    const body = $("#noteBody").value.trim();
    if (!body) { toast("Isi catatan belum diisi.", "!"); $("#noteBody").focus(); return; }
    if (editingNoteId) {
      const existing = notes.find(note => note.id === editingNoteId);
      if (existing) { existing.title = title; existing.body = body; existing.updatedAt = Date.now(); }
      editingNoteId = null;
      toast("Perubahan catatan berhasil disimpan.", "✓");
    } else {
      notes.unshift({ id: cryptoId(), title, body, createdAt: Date.now(), createdAtDate: todayKey() });
      toast("Catatan berhasil disimpan di browser perangkat ini.", "✓");
    }
    save(STORAGE.notes, notes); $("#noteTitle").value = ""; $("#noteBody").value = ""; $("#noteCharCount").textContent = "0 / 2000";
    $("#saveNoteButton").innerHTML = "<span>＋</span> Simpan catatan";
    renderNotes();
  }
  function handleNoteAction(event) {
    const button = event.target.closest("[data-note-action]"); if (!button) return;
    const card = button.closest("[data-note-id]"); const note = notes.find(n => n.id === card?.dataset.noteId); if (!note) return;
    if (button.dataset.noteAction === "delete") {
      notes = notes.filter(n => n.id !== note.id);
      if (editingNoteId === note.id) {
        editingNoteId = null; $("#noteTitle").value = ""; $("#noteBody").value = "";
        $("#noteCharCount").textContent = "0 / 2000";
        $("#saveNoteButton").innerHTML = "<span>＋</span> Simpan catatan";
      }
      save(STORAGE.notes, notes); renderNotes(); toast("Catatan berhasil dihapus.", "×");
    } else if (button.dataset.noteAction === "edit") {
      editingNoteId = note.id;
      $("#noteTitle").value = note.title; $("#noteBody").value = note.body; $("#noteCharCount").textContent = `${note.body.length} / 2000`;
      $("#saveNoteButton").innerHTML = "<span>✓</span> Simpan perubahan";
      $("#noteTitle").focus();
      toast("Catatan dibuka di editor. Catatan sebelumnya tetap tersimpan sampai kamu menyimpan perubahan.", "✎");
    }
  }

  function updateTimerDisplay() {
    const mins = Math.floor(Math.max(0, timerRemaining) / 60), secs = Math.max(0, timerRemaining) % 60;
    $("#timerDisplay").textContent = `${String(mins).padStart(2,"0")}:${String(secs).padStart(2,"0")}`;
    const ring = $(".focus-ring");
    const progress = 1 - timerRemaining / (selectedMinutes * 60);
    ring.style.background = `conic-gradient(from -90deg, #4aaeff ${progress*360}deg, #203a5c ${progress*360}deg 360deg)`;
    document.title = running ? `${$("#timerDisplay").textContent} — Fokus LifeOS` : "LifeOS — Dasbor Pribadi";
  }
  function setTimerMode(minutes) {
    pauseTimer(false); selectedMinutes = minutes; timerRemaining = minutes * 60;
    $$(".preset").forEach(button => button.classList.toggle("active", Number(button.dataset.minutes) === minutes));
    $("#focusModeLabel").textContent = minutes === 25 ? "SESI FOKUS" : minutes === 5 ? "ISTIRAHAT SINGKAT" : "ISTIRAHAT PANJANG";
    $("#timerStart").innerHTML = "<span>▶</span> Mulai " + (minutes === 25 ? "fokus" : "istirahat");
    $("#timerStatus").classList.remove("running"); $("#timerStatus").innerHTML = "<i></i> SIAP KAPAN SAJA";
    updateTimerDisplay();
  }
  function startTimer() {
    if (running) { pauseTimer(); return; }
    if (timerRemaining <= 0) timerRemaining = selectedMinutes * 60;
    running = true; timerEndAt = Date.now() + timerRemaining * 1000;
    $("#timerStart").innerHTML = "<span>Ⅱ</span> Jeda timer";
    $("#timerStatus").classList.add("running"); $("#timerStatus").innerHTML = "<i></i> SEDANG FOKUS";
    timerInterval = window.setInterval(tickTimer, 250); tickTimer();
  }
  function pauseTimer(showToast = true) {
    if (timerInterval) window.clearInterval(timerInterval);
    timerInterval = null; running = false; timerEndAt = null;
    if ($("#timerStart")) $("#timerStart").innerHTML = "<span>▶</span> Mulai " + (selectedMinutes === 25 ? "fokus" : "istirahat");
    if ($("#timerStatus")) { $("#timerStatus").classList.remove("running"); $("#timerStatus").innerHTML = "<i></i> DIJEDA / SIAP DILANJUTKAN"; }
    if (showToast) toast("Timer dijeda.", "Ⅱ");
    updateTimerDisplay();
  }
  function tickTimer() {
    if (!running || !timerEndAt) return;
    timerRemaining = Math.max(0, Math.ceil((timerEndAt - Date.now()) / 1000));
    updateTimerDisplay();
    if (timerRemaining <= 0) {
      window.clearInterval(timerInterval); timerInterval = null; running = false; timerEndAt = null;
      if (selectedMinutes === 25) {
        const data = todayFocus(); data.sessions += 1; data.minutes += 25; save(STORAGE.focus, focusData);
        $("#focusNextTip").textContent = "Bagus sekali!";
      }
      $("#timerStart").innerHTML = "<span>▶</span> Mulai lagi";
      $("#timerStatus").classList.remove("running"); $("#timerStatus").innerHTML = "<i></i> SESI TELAH SELESAI";
      renderStats(); updateFocusStats(); toast(selectedMinutes === 25 ? "Sesi fokus selesai. Bagus sekali!" : "Waktu istirahat telah selesai.", "✳");
      if ("Notification" in window && Notification.permission === "granted") new Notification("LifeOS", { body: selectedMinutes === 25 ? "Sesi fokus selesai. Saatnya istirahat." : "Istirahat selesai. Siap fokus lagi?" });
      try { const ctx = new (window.AudioContext || window.webkitAudioContext)(); const osc = ctx.createOscillator(); const gain = ctx.createGain(); osc.connect(gain); gain.connect(ctx.destination); osc.frequency.value = 660; gain.gain.value = .04; osc.start(); osc.stop(ctx.currentTime + .18); osc.onended = () => ctx.close(); } catch {}
    }
  }
  function updateFocusStats() {
    const data = todayFocus(); $("#focusMinutesToday").textContent = `${data.minutes} menit`; $("#focusSessionsToday").textContent = `${data.sessions} sesi`;
    $("#focusNextTip").textContent = data.sessions >= 4 ? "Luar biasa!" : data.sessions ? "Pertahankan konsistensi" : "Mulai sesi fokus pertamamu";
  }

  function setTheme(light) {
    document.body.classList.toggle("light-mode", light);
    document.documentElement.classList.toggle("lifeos-white-theme", light);
    const defaultButton = $("#themeDefaultButton");
    const whiteButton = $("#themeWhiteButton");
    if (defaultButton) {
      defaultButton.classList.toggle("active", !light);
      defaultButton.setAttribute("aria-pressed", String(!light));
    }
    if (whiteButton) {
      whiteButton.classList.toggle("active", light);
      whiteButton.setAttribute("aria-pressed", String(light));
    }
    let themeStyle = document.getElementById("lifeos-forced-theme-style");
    if (!themeStyle) {
      themeStyle = document.createElement("style");
      themeStyle.id = "lifeos-forced-theme-style";
      document.head.appendChild(themeStyle);
    }
    themeStyle.textContent = light ? `
      html, html body, html body.light-mode { background:#f3f5f7 !important; background-color:#f3f5f7 !important; color:#172b3d !important; }
      html body.light-mode .app-shell, html body.light-mode .main-content, html body.light-mode .page-section, html body.light-mode .welcome-row, html body.light-mode header { background:transparent !important; color:#172b3d !important; }
      html body.light-mode .sidebar, html body.light-mode .mobile-nav, html body.light-mode .glass, html body.light-mode .panel, html body.light-mode .stat-card, html body.light-mode .hero-panel, html body.light-mode .about-lifeos, html body.light-mode .task-reminder-panel, html body.light-mode .task-row, html body.light-mode .note-card, html body.light-mode .tool-tile, html body.light-mode .task-dialog, html body.light-mode .modal-content, html body.light-mode .calendar-panel, html body.light-mode .focus-panel { background:#fff !important; background-color:#fff !important; background-image:none !important; color:#172b3d !important; border-color:#dce3ea !important; box-shadow:0 4px 18px rgba(20,35,50,.06) !important; }
      html body.light-mode h1, html body.light-mode h2, html body.light-mode h3, html body.light-mode h4, html body.light-mode strong, html body.light-mode label, html body.light-mode .hero-copy *, html body.light-mode .breadcrumb { color:#172b3d !important; -webkit-text-fill-color:#172b3d !important; text-shadow:none !important; }
      html body.light-mode p, html body.light-mode small, html body.light-mode .subtitle, html body.light-mode .muted, html body.light-mode .task-copy small, html body.light-mode .stat-label, html body.light-mode .stat-foot, html body.light-mode .section-kicker, html body.light-mode .eyebrow, html body.light-mode .calendar-hint, html body.light-mode .focus-hint { color:#526579 !important; }
      html body.light-mode .nav-link { color:#40566b !important; }
      html body.light-mode .nav-link.active { background:#e5f1fa !important; color:#123d5c !important; border-color:#c8ddeb !important; }
      html body.light-mode input, html body.light-mode textarea, html body.light-mode select, html body.light-mode .field, html body.light-mode .search-wrap { background:#fff !important; color:#172b3d !important; border-color:#d5dfe8 !important; }
      html body.light-mode .ambient, html body.light-mode .hero-glow { display:none !important; opacity:0 !important; }
      html body.light-mode .theme-switch { background:#edf1f5 !important; }
      html body.light-mode .theme-choice { color:#526579 !important; }
      html body.light-mode .theme-choice.active { background:#dceeff !important; color:#123d5c !important; }
    ` : "";
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.setAttribute("content", light ? "#f3f5f7" : "#071426");
    save(STORAGE.theme, light ? "light" : "dark");
  }
  function resetAll() {
    if (!window.confirm("Apakah kamu yakin ingin menghapus seluruh tugas, catatan, dan riwayat fokus yang tersimpan di browser perangkat ini? Tindakan ini tidak dapat dibatalkan.")) return;
    pauseTimer(false); timerRemaining = 25 * 60; selectedMinutes = 25;
    $$(".preset").forEach(button => button.classList.toggle("active", Number(button.dataset.minutes) === 25));
    $("#focusModeLabel").textContent = "SESI FOKUS";
    $("#timerStatus").innerHTML = "<i></i> SIAP KAPAN SAJA";
    $("#timerStart").innerHTML = "<span>▶</span> Mulai fokus";
    tasks = []; notes = []; focusData = {}; editingNoteId = null;
    $("#noteTitle").value = ""; $("#noteBody").value = ""; $("#noteCharCount").textContent = "0 / 2000";
    $("#saveNoteButton").innerHTML = "<span>＋</span> Simpan catatan";
    save(STORAGE.tasks, tasks); save(STORAGE.notes, notes); save(STORAGE.focus, focusData);
    renderTasks(); renderNotes(); updateFocusStats(); updateTimerDisplay();
    toast("Semua data LifeOS berhasil dihapus dari browser ini.", "↻");
  }

  $$(".nav-link").forEach(link => link.addEventListener("click", () => showPage(link.dataset.target)));
  $$("[data-go]").forEach(button => button.addEventListener("click", () => showPage(button.dataset.go)));
  $("#enableReminders").addEventListener("click", enableTaskReminders);
  $("#themeDefaultButton").addEventListener("click", () => setTheme(false));
  $("#themeWhiteButton").addEventListener("click", () => setTheme(true));
  $("#addTaskTop").addEventListener("click", () => openTaskDialog());
  $("#addTaskInline").addEventListener("click", () => openTaskDialog());
  $("#addTaskManager").addEventListener("click", () => openTaskDialog());
  $("#focusShortcut").addEventListener("click", () => showPage("focus"));
  $("#taskForm").addEventListener("submit", handleTaskSubmit);
  $("#closeTaskDialog").addEventListener("click", closeTaskDialog);
  $("#cancelTask").addEventListener("click", closeTaskDialog);
  $("#overviewTaskList").addEventListener("change", handleTaskAction);
  $("#fullTaskList").addEventListener("change", handleTaskAction);
  $("#fullTaskList").addEventListener("click", handleTaskAction);
  $("#taskFilter").addEventListener("change", renderTasks);
  $("#taskSearch").addEventListener("input", renderTasks);
  $("#calendarGrid").addEventListener("click", handleCalendarDateClick);
  $("#prevMonth").addEventListener("click", () => { currentMonth.setMonth(currentMonth.getMonth()-1); renderCalendar(); });
  $("#nextMonth").addEventListener("click", () => { currentMonth.setMonth(currentMonth.getMonth()+1); renderCalendar(); });
  $("#saveNoteButton").addEventListener("click", saveNote);
  $("#noteBody").addEventListener("input", () => { $("#noteCharCount").textContent = `${$("#noteBody").value.length} / 2000`; });
  $("#noteSearch").addEventListener("input", renderNotes);
  $("#notesList").addEventListener("click", handleNoteAction);
  $$(".preset").forEach(button => button.addEventListener("click", () => setTimerMode(Number(button.dataset.minutes))));
  $("#timerStart").addEventListener("click", () => running ? pauseTimer() : startTimer());
  $("#timerReset").addEventListener("click", () => { pauseTimer(false); timerRemaining = selectedMinutes * 60; updateTimerDisplay(); $("#timerStatus").innerHTML = "<i></i> SIAP KAPAN SAJA"; toast("Timer berhasil diatur ulang.", "↻"); });
  $("#themeButton").addEventListener("click", () => setTheme(!document.body.classList.contains("light-mode")));
  $("#greetingButton").addEventListener("click", () => toast(`${getGreeting()}! Siap bikin hari ini produktif?`, "✳"));
  $("#resetButton").addEventListener("click", resetAll);
  $("#taskDialog").addEventListener("click", event => { if (event.target === $("#taskDialog")) closeTaskDialog(); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeTaskDialog();
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); showPage("tasks"); $("#taskSearch").focus(); }
  });

  // Keep a local reminder option without requesting notification permission automatically.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && running) tickTimer(); });
  reminderStatusText();
  checkTaskReminders();
  window.setInterval(checkTaskReminders, 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkTaskReminders(); });
  updateDateLabels();
  setTheme(safeLoad(STORAGE.theme, "dark") === "light");
  renderTasks(); renderNotes(); updateFocusStats(); renderCalendar(); updateTimerDisplay();
})();