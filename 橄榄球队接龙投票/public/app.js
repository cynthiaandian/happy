const state = {
  weekends: [],
  selectedWeekend: 0,
  selectedDay: "sat",
  signups: [],
  editingId: null,
  ownerId: getOwnerId(),
};

const els = {
  weekSelect: document.querySelector("#weekSelect"),
  satLabel: document.querySelector("#satLabel"),
  sunLabel: document.querySelector("#sunLabel"),
  dayButtons: document.querySelectorAll(".day-button"),
  yesCount: document.querySelector("#yesCount"),
  maybeCount: document.querySelector("#maybeCount"),
  noCount: document.querySelector("#noCount"),
  signupForm: document.querySelector("#signupForm"),
  formTitle: document.querySelector("#formTitle"),
  cancelEditButton: document.querySelector("#cancelEditButton"),
  childNameInput: document.querySelector("#childNameInput"),
  parentNameInput: document.querySelector("#parentNameInput"),
  noteInput: document.querySelector("#noteInput"),
  submitButton: document.querySelector("#submitButton span"),
  signupList: document.querySelector("#signupList"),
  copyButton: document.querySelector("#copyButton"),
  toast: document.querySelector("#toast"),
};

function getOwnerId() {
  const existing = localStorage.getItem("rugbySignupOwnerId");
  if (existing) return existing;

  const next =
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  localStorage.setItem("rugbySignupOwnerId", next);
  return next;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function toYmd(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dateFromYmd(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatMonthDay(value) {
  const date = typeof value === "string" ? dateFromYmd(value) : value;
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function weekdayText(value) {
  return dateFromYmd(value).toLocaleDateString("zh-CN", { weekday: "short" });
}

function buildWeekends(count = 8) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = today.getDay();
  const diffToSaturday = day === 0 ? -1 : (6 - day + 7) % 7;
  const firstSaturday = addDays(today, diffToSaturday);

  return Array.from({ length: count }, (_, index) => {
    const saturday = addDays(firstSaturday, index * 7);
    const sunday = addDays(saturday, 1);
    return {
      sat: toYmd(saturday),
      sun: toYmd(sunday),
      label: `${formatMonthDay(saturday)} - ${formatMonthDay(sunday)}`,
    };
  });
}

function currentDate() {
  const weekend = state.weekends[state.selectedWeekend];
  return weekend[state.selectedDay];
}

function statusClass(status) {
  if (status === "参加") return "yes";
  if (status === "待定") return "maybe";
  return "no";
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || "操作失败");
  }
  return payload;
}

async function loadSignups() {
  const date = currentDate();
  const payload = await api(`/api/signups?date=${encodeURIComponent(date)}`);
  state.signups = payload.signups || [];
  render();
}

function renderDateControls() {
  els.weekSelect.innerHTML = state.weekends
    .map((weekend, index) => {
      const selected = index === state.selectedWeekend ? "selected" : "";
      return `<option value="${index}" ${selected}>${escapeHtml(weekend.label)}</option>`;
    })
    .join("");

  const weekend = state.weekends[state.selectedWeekend];
  els.satLabel.textContent = formatMonthDay(weekend.sat);
  els.sunLabel.textContent = formatMonthDay(weekend.sun);

  els.dayButtons.forEach((button) => {
    const active = button.dataset.day === state.selectedDay;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
}

function renderSummary() {
  const counts = state.signups.reduce(
    (acc, signup) => {
      acc[signup.status] = (acc[signup.status] || 0) + 1;
      return acc;
    },
    { 参加: 0, 待定: 0, 请假: 0 }
  );

  els.yesCount.textContent = counts.参加;
  els.maybeCount.textContent = counts.待定;
  els.noCount.textContent = counts.请假;
}

function signupMeta(signup) {
  const parts = [];
  if (signup.parentName) parts.push(signup.parentName);
  if (signup.note) parts.push(signup.note);
  return parts.join(" · ");
}

function renderList() {
  if (!state.signups.length) {
    els.signupList.innerHTML = `<div class="empty-state">暂无名单</div>`;
    return;
  }

  els.signupList.innerHTML = state.signups
    .map((signup, index) => {
      const tagClass = statusClass(signup.status);
      const meta = signupMeta(signup);
      return `
        <article class="signup-row" data-id="${escapeHtml(signup.id)}">
          <div class="signup-main">
            <div class="signup-title">
              <span class="status-tag ${tagClass}">${escapeHtml(signup.status)}</span>
              <strong>${index + 1}. ${escapeHtml(signup.childName)}</strong>
            </div>
            ${meta ? `<div class="signup-meta">${escapeHtml(meta)}</div>` : ""}
          </div>
          <div class="row-actions">
            <button class="icon-button edit" type="button" title="编辑" aria-label="编辑 ${escapeHtml(signup.childName)}">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>
            <button class="icon-button delete" type="button" title="删除" aria-label="删除 ${escapeHtml(signup.childName)}">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 6h18" />
                <path d="M8 6V4h8v2" />
                <path d="M19 6l-1 14H6L5 6" />
                <path d="M10 11v5M14 11v5" />
              </svg>
            </button>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderForm() {
  const editing = Boolean(state.editingId);
  els.formTitle.textContent = editing ? "编辑报名" : "新增报名";
  els.cancelEditButton.classList.toggle("hidden", !editing);
  els.submitButton.textContent = editing ? "保存修改" : "加入接龙";
}

function render() {
  renderDateControls();
  renderSummary();
  renderList();
  renderForm();
}

function selectedStatus() {
  return new FormData(els.signupForm).get("status") || "参加";
}

function formPayload() {
  return {
    date: currentDate(),
    childName: els.childNameInput.value,
    parentName: els.parentNameInput.value,
    status: selectedStatus(),
    note: els.noteInput.value,
    ownerId: state.ownerId,
  };
}

function setStatus(status) {
  const input = els.signupForm.querySelector(`input[name="status"][value="${status}"]`);
  if (input) input.checked = true;
}

function resetForm() {
  state.editingId = null;
  els.signupForm.reset();
  setStatus("参加");
  renderForm();
}

function editSignup(id) {
  const signup = state.signups.find((item) => item.id === id);
  if (!signup) return;

  state.editingId = id;
  els.childNameInput.value = signup.childName;
  els.parentNameInput.value = signup.parentName || "";
  els.noteInput.value = signup.note || "";
  setStatus(signup.status);
  renderForm();
  els.childNameInput.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function deleteSignup(id) {
  const signup = state.signups.find((item) => item.id === id);
  if (!signup) return;

  const confirmed = window.confirm(`删除 ${signup.childName} 的接龙吗？`);
  if (!confirmed) return;

  await api(`/api/signups/${encodeURIComponent(id)}`, { method: "DELETE" });
  showToast("已删除");
  if (state.editingId === id) resetForm();
  await loadSignups();
}

function buildShareText() {
  const date = currentDate();
  const title = `橄榄球队${formatMonthDay(date)}${weekdayText(date)}课程接龙`;
  const groups = ["参加", "待定", "请假"].map((status) => {
    const names = state.signups
      .filter((signup) => signup.status === status)
      .map((signup, index) => `${index + 1}. ${signup.childName}${signup.note ? `（${signup.note}）` : ""}`);
    return `${status}（${names.length}）\n${names.length ? names.join("\n") : "暂无"}`;
  });
  return [title, ...groups].join("\n\n");
}

async function copyShareText() {
  const text = buildShareText();
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    showToast("已复制接龙文本");
    return;
  }

  window.prompt("复制接龙文本", text);
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    els.toast.classList.remove("show");
  }, 1800);
}

els.weekSelect.addEventListener("change", async (event) => {
  state.selectedWeekend = Number(event.target.value);
  resetForm();
  await loadSignups();
});

els.dayButtons.forEach((button) => {
  button.addEventListener("click", async () => {
    state.selectedDay = button.dataset.day;
    resetForm();
    await loadSignups();
  });
});

els.signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = formPayload();
  const id = state.editingId;

  if (id) {
    await api(`/api/signups/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    showToast("已保存");
  } else {
    await api("/api/signups", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    showToast("已加入");
  }

  resetForm();
  await loadSignups();
});

els.signupList.addEventListener("click", async (event) => {
  const row = event.target.closest(".signup-row");
  if (!row) return;

  if (event.target.closest(".edit")) {
    editSignup(row.dataset.id);
  }

  if (event.target.closest(".delete")) {
    await deleteSignup(row.dataset.id);
  }
});

els.cancelEditButton.addEventListener("click", resetForm);
els.copyButton.addEventListener("click", copyShareText);

state.weekends = buildWeekends();
renderDateControls();
loadSignups().catch((error) => {
  showToast(error.message);
});
