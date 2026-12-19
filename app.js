"use strict";

const VERSION = "8.5";
const STORAGE_KEY = "od-v8";
const ALGORITHM_VERSION = "priority-hybrid-1.0";
const ITEM_VERSION = "1.1";

const {
  coreItems,
  supplementalItems,
  baselineItems,
  milestoneItems,
  experienceItems,
  mockComparatorItems,
  allItems,
  itemsById,
  recoveryEventLabels,
} = questionnaireCatalog;
const app = document.querySelector("#app");
const HTML_ENTITIES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) => HTML_ENTITIES[character],
  );

const dateWithOffset = (offset = 0) => {
  let d = new Date();
  d.setDate(d.getDate() + offset);
  return localDate(d);
};
function localDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const daysBetween = (a, b) =>
  Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const addDays = (d, n) => {
  let x = new Date(d + "T12:00:00");
  x.setDate(x.getDate() + n);
  return localDate(x);
};
function anniversary(d) {
  let x = new Date(d + "T12:00:00"),
    m = x.getMonth();
  x.setFullYear(x.getFullYear() + 1);
  if (x.getMonth() !== m) x.setDate(0);
  return localDate(x);
}
const formatDate = (d) =>
  new Date(d + "T12:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const fullDate = (d) =>
  new Date(d + "T12:00:00").toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

// Local data uses the same schema and storage key as earlier v8 releases.
const createInitialState = () => ({
  version: VERSION,
  profile: null,
  entries: [],
  drafts: {},
  opportunities: {},
  baseline: null,
  baselineDraft: null,
  milestones: {},
  milestoneDrafts: {},
  notes: [],
  words: {},
  events: [],
  offset: 0,
  preferences: {
    length: "standard",
    reminders: true,
    time: "19:00",
    optOut: [],
    withdrawn: false,
  },
  debug: { force: 0 },
  disengagement: [],
  disengagementOffers: [],
  enrollmentComparator: null,
  comparatorDraft: null,
});
let state;
try {
  state = JSON.parse(localStorage.getItem(STORAGE_KEY)) || createInitialState();
} catch {
  state = createInitialState();
}
function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    alert("Local storage is unavailable. This demo may not save changes.");
  }
}
const today = () => dateWithOffset(state.offset),
  recoveryDay = (d = today()) =>
    state.profile ? 1 + daysBetween(d, state.profile.start) : 1,
  studyEndDate = () =>
    state.profile ? anniversary(state.profile.start) : today(),
  canParticipate = () =>
    state.profile && !state.preferences.withdrawn && today() <= studyEndDate(),
  hasCheckIn = (d = today()) => state.entries.some((e) => e.date === d),
  sortedEntries = () =>
    [...state.entries].sort((a, b) => a.date.localeCompare(b.date));

const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches ||
  navigator.standalone === true;
const params = new URLSearchParams(location.search);
let page = params.has("welcome")
  ? "Install"
  : state.profile?.agreement
    ? "Home"
    : isStandalone() || params.has("demo")
      ? "Welcome"
      : "Install";
let device = "";
let installPrompt = null;
let metric = "C01";
let month = 0;
let historyDate = "";
let current = null;
let step = 0;
let activeSince = null;

// Assessment answers and scheduling
const isValidAnswer = (q, a) =>
  a != null &&
  a.status === "answered" &&
  (Array.isArray(a.value)
    ? a.value.length > 0 && !a.value.every((v) => q.special?.includes(v))
    : !q.special?.includes(a.value));
function createAnswer(q, v) {
  return {
    value: v,
    label: Array.isArray(v)
      ? v.map((i) => q.options[i]).join("; ")
      : q.options[v],
    status: (
      Array.isArray(v)
        ? v.length && v.every((x) => q.special?.includes(x))
        : q.special?.includes(v)
    )
      ? "special"
      : "answered",
    at: new Date().toISOString(),
  };
}
const createSkippedAnswer = () => ({
  value: null,
  label: "Skipped",
  status: "skipped",
  at: new Date().toISOString(),
});

function isScheduledDate(date) {
  if (!state.profile || date < state.profile.enrolled || date > studyEndDate())
    return false;
  if (date === state.profile.enrolled || date === studyEndDate()) return true;

  const day = recoveryDay(date);
  if (day <= 42) return true;
  if (day <= 90) return (day - 43) % 2 === 0;
  if (day <= 180) return (day - 91) % 4 === 0;
  return (day - 181) % 7 === 0;
}
function syncOpportunities() {
  if (!state.profile) return;
  let limit = today() < studyEndDate() ? today() : studyEndDate();
  if (state.preferences.withdrawn && state.preferences.withdrawalDate < limit)
    limit = state.preferences.withdrawalDate;
  for (let d = state.profile.enrolled; d <= limit; d = addDays(d, 1)) {
    if (!isScheduledDate(d)) continue;
    if (!state.opportunities[d])
      state.opportunities[d] = {
        date: d,
        status: "scheduled",
        scheduleVersion: "taper-1",
        day: recoveryDay(d),
      };
    let o = state.opportunities[d];
    if (d < today()) {
      if (o.status === "scheduled") o.status = "not_opened";
      else if (o.status === "started") o.status = "interrupted";
    }
  }
  for (const [d, x] of Object.entries(state.drafts))
    if (d < today() && !x.submitted) x.status = "interrupted";
  state.disengagementOffers ??= [];
  if (
    canParticipate() &&
    engagement().missed >= 5 &&
    (!state.disengagementOffers.length ||
      daysBetween(today(), state.disengagementOffers.at(-1).date) >= 30)
  )
    state.disengagementOffers.push({ date: today(), status: "offered" });
  saveState();
}
function pastOpportunities() {
  return Object.values(state.opportunities)
    .filter((o) => o.date < today())
    .sort((a, b) => a.date.localeCompare(b.date));
}
const isCompleted = (o) =>
  ["completed", "partially_completed"].includes(o.status);
function engagement() {
  let os = pastOpportunities(),
    last = os.slice(-10),
    miss = 0;
  for (let i = os.length - 1; i >= 0 && !isCompleted(os[i]); i--) miss++;
  let e = sortedEntries()
      .filter((x) => x.date < today())
      .slice(-5),
    present = e.reduce((n, x) => n + x.plan.length, 0),
    answered = e.reduce(
      (n, x) =>
        n +
        Object.values(x.answers).filter((a) => a.status !== "skipped").length,
      0,
    ),
    times = e.map((x) => x.activeSeconds).sort((a, b) => a - b),
    med = times.length
      ? times.length % 2
        ? times[(times.length - 1) / 2]
        : (times[times.length / 2 - 1] + times[times.length / 2]) / 2
      : null;
  return {
    opportunities: last.length,
    rate: last.length ? last.filter(isCompleted).length / last.length : null,
    missed: miss,
    completed: e.length,
    itemRate: present ? answered / present : null,
    medianSeconds: med,
    daysSinceLast: e.length ? daysBetween(today(), e.at(-1).date) : null,
  };
}

// Adaptive routine planning
function determineLength() {
  let e = engagement(),
    n = 6,
    reason = "default";
  if (state.debug.force) {
    n = state.debug.force;
    reason = "demo_override";
  } else if (!state.entries.length) {
    reason = "first_checkin";
  } else if (state.preferences.length === "short") {
    n = 5;
    reason = "short_preference";
  } else if (e.missed >= 3) {
    n = 5;
    reason = "three_missed";
  } else if (e.opportunities >= 5 && e.rate < 0.4) {
    n = 5;
    reason = "low_completion";
  } else if (
    state.preferences.length === "extra" &&
    e.rate >= 0.8 &&
    e.completed >= 5 &&
    e.itemRate >= 0.9 &&
    e.medianSeconds <= 60
  ) {
    n = 7;
    reason = "high_engagement_opt_in";
  }
  return { length: n, reason, engagement: e };
}
function lastAnswer(id) {
  return (
    sortedEntries()
      .filter(
        (e) => e.date < today() && isValidAnswer(itemsById[id], e.answers[id]),
      )
      .at(-1)?.date || null
  );
}
function lastPresented(id) {
  return (
    Object.values(state.drafts)
      .filter((e) => e.date < today() && e.presented?.[id])
      .map((e) => e.date)
      .sort()
      .at(-1) || null
  );
}
function eligibility(q) {
  if (state.preferences.optOut.includes(q.id)) return "opted_out";
  if (q.condition === "med") return "requires_current_medication_yes";
  if (q.condition && !state.profile.flags[q.condition]) return "not_applicable";
  return "eligible";
}
function candidates() {
  return supplementalItems.map((q) => {
    let last = lastAnswer(q.id),
      presented = lastPresented(q.id),
      d = last ? daysBetween(today(), last) : null;
    return {
      id: q.id,
      pool: q.pool,
      weight: q.w,
      targetDays: q.t,
      lastAnswered: last,
      lastPresented: presented,
      daysSinceAnswer: d,
      urgency: q.w * (d === null ? 3 : Math.min(Math.max(d, 0) / q.t, 3)),
      eligibility: eligibility(q),
    };
  });
}
function compareCandidates(a, b) {
  return (
    b.urgency - a.urgency ||
    (a.lastPresented || "0000").localeCompare(b.lastPresented || "0000") ||
    a.id.localeCompare(b.id)
  );
}
function randomPick(set) {
  let den = set.reduce((n, x) => n + x.urgency + 0.1, 0),
    p = set.map((x) => ({
      id: x.id,
      p: (0.85 * (x.urgency + 0.1)) / den + 0.15 / set.length,
    })),
    r = Math.random(),
    sum = 0;
  let picked = p.at(-1).id;
  for (let x of p) {
    sum += x.p;
    if (r < sum) {
      picked = x.id;
      break;
    }
  }
  return { picked, probabilities: p, draw: r };
}
function dueMilestones() {
  if (!state.profile) return [];
  return [
    {
      id: "w6",
      name: "6-week recovery survey",
      date: addDays(state.profile.start, 41),
    },
    {
      id: "m3",
      name: "3-month recovery survey",
      date: addDays(state.profile.start, 89),
    },
    {
      id: "m6",
      name: "6-month recovery survey",
      date: addDays(state.profile.start, 179),
    },
    { id: "y1", name: "One-year recovery survey", date: studyEndDate() },
  ]
    .filter((x) => x.date >= state.profile.enrolled)
    .map((x) => ({
      ...x,
      open: addDays(x.date, x.id === "y1" ? -14 : -7),
      close: x.id === "y1" ? studyEndDate() : addDays(x.date, 14),
      status: state.milestones[x.id]
        ? "completed"
        : today() > (x.id === "y1" ? studyEndDate() : addDays(x.date, 14))
          ? "expired"
          : today() >= addDays(x.date, x.id === "y1" ? -14 : -7)
            ? "due"
            : "upcoming",
    }));
}
function createRoutineDraft() {
  let info = determineLength(),
    bank = candidates(),
    eligible = bank.filter((x) => x.eligibility === "eligible"),
    plan = coreItems.map((x) => x.id),
    decisions = coreItems.map((x) => ({
      slot: plan.indexOf(x.id) + 1,
      method: "fixed_core",
      selected: x.id,
      probabilities: [{ id: x.id, p: 1 }],
    }));
  for (let pool of ["physical", "psychosocial"]) {
    let list = eligible
      .filter((x) => x.pool === pool && !plan.includes(x.id))
      .sort(compareCandidates);
    if (!list.length) continue;
    let sel = list[0];
    plan.push(sel.id);
    decisions.push({
      slot: plan.length,
      method: "highest_urgency",
      selected: sel.id,
      candidates: list.map((x) => ({ ...x })),
      probabilities: list.map((x) => ({
        id: x.id,
        p: x.id === sel.id ? 1 : 0,
      })),
    });
  }
  while (plan.length < info.length) {
    let list = eligible.filter((x) => !plan.includes(x.id));
    if (!list.length) break;
    let pick = randomPick(list);
    plan.push(pick.picked);
    decisions.push({
      slot: plan.length,
      method: "weighted_random",
      selected: pick.picked,
      candidates: list.map((x) => ({ ...x })),
      probabilities: pick.probabilities,
      draw: pick.draw,
    });
  }
  let d = {
    id: "A-" + today(),
    date: today(),
    day: recoveryDay(),
    daysSinceInjury: recoveryDay() - 1,
    daysSinceEnrollment: daysBetween(today(), state.profile.enrolled),
    type: isScheduledDate(today()) ? "scheduled" : "voluntary",
    plannedLength: info.length,
    lengthReason: info.reason,
    engagement: info.engagement,
    algorithmVersion: ALGORITHM_VERSION,
    itemVersion: ITEM_VERSION,
    plan,
    originalPlan: [...plan],
    decisions,
    originalDecisions: JSON.parse(JSON.stringify(decisions)),
    candidates: bank,
    answers: {},
    presented: {},
    branchLog: [],
    status: "started",
    step: 0,
    activeMs: 0,
    startedAt: new Date().toISOString(),
  };
  state.drafts[today()] = d;
  if (d.type === "scheduled") state.opportunities[today()].status = "started";
  saveState();
  return d;
}
function branchMedication(d) {
  let idx = d.originalPlan.indexOf("S03");
  if (idx < 0) return;
  let slot = Math.max(idx + 1, 5);
  if (slot >= d.originalPlan.length) {
    if (d.answers.S03?.value === 1)
      d.branchLog.push({
        at: new Date().toISOString(),
        reason: "medication_type_no_available_slot",
      });
    return;
  }
  let yes =
    d.answers.S03?.value === 1 &&
    d.answers.S03?.status === "answered" &&
    !state.preferences.optOut.includes("Q04");
  let desired = yes ? "Q04" : d.originalPlan[slot];
  if (d.plan[slot] !== desired) {
    let old = d.plan[slot];
    d.branchLog.push({
      at: new Date().toISOString(),
      slot: slot + 1,
      from: old,
      to: desired,
      reason: yes ? "current_medication_yes" : "medication_answer_changed",
      previousResponse: d.answers[old] || null,
    });
    delete d.answers[old];
    d.plan[slot] = desired;
    d.decisions[slot] = yes
      ? {
          slot: slot + 1,
          selected: "Q04",
          method: "conditional_medication",
          probabilities: [{ id: "Q04", p: 1 }],
          replaced: old,
        }
      : JSON.parse(JSON.stringify(d.originalDecisions[slot]));
  }
}
// Survey lifecycle
function addTime() {
  if (current?.kind === "routine" && activeSince !== null) {
    current.data.activeMs += Math.min(
      Math.max(0, performance.now() - activeSince),
      120000,
    );
    activeSince = performance.now();
  }
}
function openRoutine() {
  syncOpportunities();
  if (!canParticipate() || hasCheckIn()) return navigateTo("Home");
  let d = state.drafts[today()] || createRoutineDraft();
  current = { kind: "routine", data: d };
  step = Math.min(d.step || 0, d.plan.length - 1);
  activeSince = performance.now();
  page = "Survey";
  render();
  window.scrollTo(0, 0);
}
function createInstrument(kind, id, ids, title) {
  return {
    id,
    kind,
    title,
    date: today(),
    startedAt: new Date().toISOString(),
    plan: ids,
    answers: {},
    presented: {},
    step: 0,
    itemVersion: ITEM_VERSION,
    status: "started",
  };
}
function openInstrument(kind, id) {
  if (!canParticipate()) return navigateTo("Home");
  let d;
  if (kind === "baseline") {
    if (state.baseline) return navigateTo("Home");
    d = state.baselineDraft ||= createInstrument(
      kind,
      "baseline",
      baselineItems.map((q) => q.id),
      "Getting to know you",
    );
  } else if (kind === "comparator") {
    if (state.enrollmentComparator) return navigateTo("Home");
    d = state.comparatorDraft ||= createInstrument(
      kind,
      "enrollment-comparator",
      mockComparatorItems.map((q) => q.id),
      "Enrollment research questionnaire",
    );
  } else if (kind === "milestone") {
    let m = dueMilestones().find((x) => x.id === id && x.status === "due");
    if (!m) return navigateTo("Home");
    if (!state.milestoneDrafts[id]) {
      let merge =
        state.enrollmentComparator &&
        Math.abs(daysBetween(state.enrollmentComparator.date, m.date)) <= 14;
      let ids = [
        ...(merge ? [] : mockComparatorItems.map((q) => q.id)),
        ...milestoneItems
          .filter(
            (q) =>
              q.id !== "M03" ||
              ![2, 3, 4].includes(state.baseline?.answers.B06?.value),
          )
          .map((q) => q.id),
        ...(id === "m3" || id === "y1" ? experienceItems.map((q) => q.id) : []),
      ];
      if (!merge && !hasCheckIn()) ids.unshift("S01");
      else if (
        !merge &&
        !isValidAnswer(
          itemsById.S01,
          sortedEntries().find((e) => e.date === today())?.answers.S01,
        )
      )
        ids.unshift("S01");
      d = createInstrument(kind, id, ids, m.name);
      d.mergedComparator = !!merge;
      d.targetDate = m.date;
      state.milestoneDrafts[id] = d;
    } else d = state.milestoneDrafts[id];
  } else if (kind === "disengage") {
    d = createInstrument(
      kind,
      "disengage-" + today(),
      ["D01"],
      "Help us improve your check-ins",
    );
  }
  if (!d) return;
  current = { kind, data: d };
  step = Math.min(d.step || 0, d.plan.length - 1);
  page = "Survey";
  saveState();
  render();
  window.scrollTo(0, 0);
}
function navigateTo(destination) {
  if (state.onboardingPending && !state.baseline) return;
  addTime();
  if (page === "Survey" && current) {
    current.data.step = step;
    saveState();
  }
  activeSince = null;
  current = null;
  page = destination;
  if (destination === "History") {
    page = "Progress";
    historyDate = today();
    month = 0;
  }
  syncOpportunities();
  render();
  if (destination === "History")
    requestAnimationFrame(() =>
      document
        .querySelector("#recovery-calendar")
        ?.scrollIntoView({ block: "start" }),
    );
  else window.scrollTo(0, 0);
}
function completeSurvey() {
  let d = current.data;
  addTime();
  d.completedAt = new Date().toISOString();
  d.status = d.plan.some(
    (id) => !d.answers[id] || d.answers[id].status === "skipped",
  )
    ? "partially_completed"
    : "completed";
  d.submitted = true;
  d.date = today();
  if (current.kind === "routine") {
    d.activeSeconds = Math.round(d.activeMs / 1000);
    if (!hasCheckIn()) {
      let previous = streakInfo();
      d.reignited = previous.extinguished;
      state.entries.push(JSON.parse(JSON.stringify(d)));
      if (d.type === "scheduled") state.opportunities[d.date].status = d.status;
      page = "Celebrate";
    } else page = "Home";
  } else if (current.kind === "baseline") {
    state.baseline = JSON.parse(JSON.stringify(d));
    state.baselineDraft = null;
    state.onboardingPending = false;
    page = "Home";
  } else if (current.kind === "comparator") {
    state.enrollmentComparator = JSON.parse(JSON.stringify(d));
    state.comparatorDraft = null;
    page = "Home";
  } else if (current.kind === "milestone") {
    state.milestones[d.id] = JSON.parse(JSON.stringify(d));
    delete state.milestoneDrafts[d.id];
    page = "Home";
  } else {
    state.disengagement.push(JSON.parse(JSON.stringify(d)));
    let offer = state.disengagementOffers.at(-1);
    if (offer) offer.status = "completed";
    page = "Home";
  }
  current = null;
  activeSince = null;
  saveState();
  render();
  window.scrollTo(0, 0);
}
function advanceSurvey(skip = false) {
  let d = current.data,
    q = itemsById[d.plan[step]];
  if (skip) d.answers[q.id] = createSkippedAnswer();
  if (!d.answers[q.id]) return;
  if (current.kind === "routine" && q.id === "S03") branchMedication(d);
  addTime();
  if (step < d.plan.length - 1) {
    step++;
    d.step = step;
    saveState();
    render();
    window.scrollTo(0, 0);
  } else completeSurvey();
}

// Check-in streaks
function streakInfo() {
  const entries = new Set(
    state.entries.filter((e) => e.date <= today()).map((e) => e.date),
  );
  const misses = new Set(
    Object.values(state.opportunities)
      .filter(
        (o) =>
          o.date < today() &&
          ["not_opened", "interrupted", "technical_failure"].includes(
            o.status,
          ) &&
          !entries.has(o.date),
      )
      .map((o) => o.date),
  );
  const dates = [...new Set([...entries, ...misses])].sort();
  let run = 0,
    best = 0;
  for (const d of dates) {
    if (entries.has(d)) {
      run++;
      best = Math.max(best, run);
    } else run = 0;
  }
  return {
    run,
    best,
    extinguished: run === 0 && entries.size > 0,
    total: entries.size,
  };
}
const streakLabel = (n) => `Streak: ${n} check-in${n === 1 ? "" : "s"}`;
const flameMessages = [
  "Keep the spark alive.",
  "Small steps, bright sparks.",
  "Look at you showing up.",
  "One spark at a time.",
  "Every check-in counts.",
  "You’re keeping it glowing.",
];
function streakMessage(st) {
  return st.extinguished
    ? "Complete a check-in to restart your streak."
    : !st.run
      ? "Complete your first check-in to start a streak."
      : flameMessages[(st.run - 1) % flameMessages.length];
}
function canDisengage() {
  const offer = state.disengagementOffers?.at(-1);
  return offer?.date === today() && offer.status === "offered";
}

// Shared markup and page views
function phoneIcon() {
  return /* HTML */ `<svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
  >
    <rect x="6" y="2" width="12" height="20" rx="3" />
    <path d="M10 18h4" />
  </svg>`;
}
const brand = () =>
  /* HTML */ `<div class="row brandbar">
    <div class="brand"><img src="icon.png" alt="" />OrthoDiary</div>
    <small>v${VERSION}</small>
  </div>`;
function coldFire() {
  return /* HTML */ `<svg
    class="fireart coldfire"
    viewBox="0 0 60 70"
    aria-hidden="true"
  >
    <ellipse cx="30" cy="60" rx="21" ry="5" fill="#d9d3c5" />
    <path
      d="M15 54l28 6M17 60l26-6"
      stroke="#a59a86"
      stroke-width="7"
      stroke-linecap="round"
    />
    <path
      d="M28 42c-7-7 8-9 1-17m8 10c6-7-5-9 0-16"
      stroke="#bdb7ab"
      stroke-width="2"
      fill="none"
      stroke-linecap="round"
      stroke-dasharray="4 5"
    />
  </svg>`;
}
const agreementText =
  "<h2>OrthoDiary study information</h2>" +
  "<p>This study is designed to understand recovery after orthopaedic injuries through brief recovery check-ins.</p>" +
  "<h3>What participation involves</h3>" +
  "<p>Participants answer five to seven short questions as often as daily until one year after injury. " +
  "One-time enrollment questions and optional recovery events may also be collected. A separate personal written diary is available. " +
  "The research design includes linkage to relevant medical records following institutional approval.</p>" +
  "<h3>Privacy and safety</h3>" +
  "<p>Your entries are stored locally on this device in the current version. They are not sent to clinicians or REDCap. " +
  "Responses are not monitored and the app does not give medical advice. Contact your care team for medical concerns or call 911 in an emergency.</p>" +
  "<h3>Voluntary participation</h3>" +
  "<p>You may skip questions, change reminder preferences, or stop using the app at any time. There is no guaranteed medical benefit.</p>" +
  '<p class="notice">Preview of study information. This is not an approved research consent form and does not enroll you in research. Do not enter real patient information.</p>';
const cheers = [
  "You showed up today!",
  "Small steps count, too.",
  "One day at a time.",
  "Every check-in counts.",
];
const cheer = () => cheers[Math.abs(recoveryDay()) % cheers.length];
function mascot(happy = false) {
  return /* HTML */ `<svg
    class="mascot"
    viewBox="0 0 100 110"
    aria-hidden="true"
  >
    <g transform="rotate(20 50 55)">
      <path
        d="M39 29C17 35 13 9 30 8Q43 5 50 18Q61 2 75 12C90 24 73 36 62 29L62 79C83 70 88 97 70 101Q57 104 50 90Q39 106 25 98C10 85 26 72 39 79Z"
        fill="#fff5df"
        stroke="#b9b6a4"
        stroke-width="1.5"
      />
      <circle cx="43" cy="48" r="2.6" fill="#43584b" />
      <circle cx="57" cy="48" r="2.6" fill="#43584b" />
      <path
        d="${happy ? "M43 55Q50 72 57 55Z" : "M44 55Q50 62 56 55"}"
        fill="${happy ? "#43584b" : "none"}"
        stroke="#43584b"
        stroke-width="2"
      />
      <circle cx="38" cy="54" r="3" fill="#e8b7a7" />
      <circle cx="62" cy="54" r="3" fill="#e8b7a7" />
    </g>
  </svg>`;
}
function icon(n) {
  let paths = {
    Milestones: '<path d="M5 21V4m0 1c5-4 9 4 14 0v11c-5 4-9-4-14 0"/>',
    Home: '<path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
    Diary:
      '<rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18M12 8h5M12 12h5M3 7h4M3 12h4M3 17h4"/>',
    Progress: '<path d="M3 3v18h18M7 15l5-5 4 3 5-7M16 6h5v5"/>',
    Profile:
      '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2z"/>',
  };
  return /* HTML */ `<svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    ${paths[n]}
  </svg>`;
}
function fire() {
  return /* HTML */ `<svg
    class="fireart"
    viewBox="0 0 60 70"
    aria-hidden="true"
  >
    <ellipse cx="30" cy="63" rx="20" ry="4" fill="#e9c99a" opacity=".5" />
    <path
      class="outer"
      d="M30 5C35 22 50 25 49 43C48 57 39 63 29 63C15 63 8 53 10 41C11 32 17 28 19 20C20 30 25 31 26 25C29 18 28 12 30 5Z"
      fill="#df8740"
    />
    <path
      class="inner"
      d="M31 30C33 40 40 43 39 51C38 58 33 61 28 60C20 59 17 53 20 47C22 43 26 41 31 30Z"
      fill="#ffda80"
    />
    <circle class="ember" cx="47" cy="15" r="2.5" fill="#e9a34d" />
    <circle
      class="ember"
      cx="13"
      cy="12"
      r="2"
      fill="#e9a34d"
      style="animation-delay:.5s"
    />
  </svg>`;
}
function installPage() {
  let h = "";
  if (page === "Install") {
    h += /* HTML */ `<section class="hero installcard">
        ${mascot()}
        <h1>Make recovery part of your day.</h1>
        <p>Add OrthoDiary to your home screen for easy access.</p>
        <h2>Which device are you using?</h2>
        <div class="grid">
          <button
            class="device ${device === "iphone" ? "selected" : ""}"
            data-act="iphone"
          >
            ${phoneIcon()}iPhone</button
          ><button
            class="device ${device === "android" ? "selected" : ""}"
            data-act="android"
          >
            ${phoneIcon()}Android
          </button>
        </div>
        ${device === "iphone"
          ? /* HTML */ `<div class="installsteps">
              <h2>Install on your iPhone</h2>
              <p>Open this page in Safari, then follow these steps.</p>
              <div class="installstep">
                <div class="stepart">
                  <svg
                    viewBox="0 0 80 64"
                    fill="none"
                    stroke="#007aff"
                    stroke-width="2.6"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <rect
                      x="3"
                      y="3"
                      width="74"
                      height="58"
                      rx="12"
                      fill="#f5f5f7"
                      stroke="#d1d1d6"
                      stroke-width="1"
                    />
                    <path
                      d="M33 25H27a3 3 0 0 0-3 3v23a3 3 0 0 0 3 3h26a3 3 0 0 0 3-3V28a3 3 0 0 0-3-3h-6"
                    />
                    <g class="sharepulse">
                      <path d="M40 37V10m-9 9 9-9 9 9" />
                    </g>
                  </svg>
                </div>
                <div>
                  <strong>1. Tap Share</strong>
                  <p>
                    Find the square with an upward arrow in Safari's toolbar or
                    menu.
                  </p>
                </div>
              </div>
              <div class="installstep">
                <div class="stepart">
                  <svg viewBox="0 0 80 64">
                    <rect
                      x="3"
                      y="3"
                      width="74"
                      height="58"
                      rx="10"
                      fill="#f2f2f7"
                      stroke="#d1d1d6"
                    />
                    <rect
                      x="9"
                      y="9"
                      width="62"
                      height="46"
                      rx="8"
                      fill="white"
                    />
                    <rect
                      x="29"
                      y="14"
                      width="22"
                      height="22"
                      rx="4"
                      fill="none"
                      stroke="#202124"
                      stroke-width="1.8"
                    />
                    <path
                      d="M40 19v12m-6-6h12"
                      stroke="#202124"
                      stroke-width="1.8"
                      stroke-linecap="round"
                    />
                    <text
                      x="40"
                      y="44"
                      text-anchor="middle"
                      font-size="7"
                      fill="#202124"
                    >
                      Add to
                    </text>
                    <text
                      x="40"
                      y="52"
                      text-anchor="middle"
                      font-size="7"
                      fill="#202124"
                    >
                      Home Screen
                    </text>
                  </svg>
                </div>
                <div>
                  <strong>2. Add to Home Screen</strong>
                  <p>
                    Scroll through the Share menu and tap this option. If shown,
                    enable Open as Web App.
                  </p>
                </div>
              </div>
              <div class="installstep">
                <div class="stepart">
                  <svg viewBox="0 0 80 64">
                    <rect
                      x="3"
                      y="3"
                      width="74"
                      height="58"
                      rx="9"
                      fill="white"
                      stroke="#cbd8d0"
                    />
                    <text x="12" y="16" font-size="8" fill="#007aff">
                      Cancel
                    </text>
                    <text
                      x="56"
                      y="16"
                      font-size="9"
                      font-weight="bold"
                      fill="#007aff"
                    >
                      Add
                    </text>
                    <defs>
                      <clipPath id="appiconclip">
                        <rect x="27" y="22" width="26" height="26" rx="6" />
                      </clipPath>
                    </defs>
                    <image
                      href="icon.png"
                      x="27"
                      y="22"
                      width="26"
                      height="26"
                      clip-path="url(#appiconclip)"
                    />
                    <text
                      x="40"
                      y="55"
                      text-anchor="middle"
                      font-size="7"
                      fill="#203c32"
                    >
                      OrthoDiary
                    </text>
                  </svg>
                </div>
                <div>
                  <strong>3. Tap Add</strong>
                  <p>Open OrthoDiary from its new home screen icon.</p>
                </div>
              </div>
            </div>`
          : device === "android"
            ? /* HTML */ `<button class="primary" data-act="install">
                  Install OrthoDiary
                </button>
                <p id="installhelp" class="notice">
                  If no prompt appears, open your browser menu (⋮) and choose
                  Install app or Add to Home screen.
                </p>`
            : ""}
      </section>
      ${!isStandalone() && !/iPhone|iPad|Android/i.test(navigator.userAgent)
        ? '<p class="notice">Testing on a computer? <a class="mutedlink" href="?demo=1">Open browser demo</a></p>'
        : ""}`;
  }
  return h;
}
function calendar() {
  let d = new Date(today() + "T12:00:00");
  d.setDate(1);
  d.setMonth(d.getMonth() + month);
  let y = d.getFullYear(),
    m = d.getMonth(),
    n = new Date(y, m + 1, 0).getDate();
  return /* HTML */ `<section id="recovery-calendar">
    <h2>Recovery calendar</h2>
    <div class="row">
      <button data-act="prevmonth" aria-label="Previous month">‹</button
      ><strong
        >${d.toLocaleDateString(undefined, {
          month: "long",
          year: "numeric",
        })}</strong
      ><button data-act="nextmonth" aria-label="Next month">›</button>
    </div>
    <div class="calendar">
      ${["S", "M", "T", "W", "T", "F", "S"]
        .map((x) => /* HTML */ `<small>${x}</small>`)
        .join("")}${"<span></span>".repeat(d.getDay())}${Array.from(
        { length: n },
        (_, i) => {
          let dt = `${y}-${String(m + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`,
            due = isScheduledDate(dt),
            hit = hasCheckIn(dt);
          return /* HTML */ `<button
            type="button"
            data-date="${dt}"
            aria-pressed="${dt === historyDate}"
            class="cell ${hit ? "logged" : ""} ${dt === today()
              ? "today"
              : ""} ${dt === historyDate ? "picked" : ""}"
            aria-label="${formatDate(dt)}${hit
              ? ", completed"
              : due
                ? ", scheduled"
                : ""}"
          >
            ${i + 1}${!hit && due
              ? '<small style="display:block;font-size:9px">•</small>'
              : ""}
          </button>`;
        },
      ).join("")}
    </div>
    <div class="callegend">
      <div class="legendrow">
        <span class="legenditem"><span class="legendbox"></span>Recorded</span
        ><span class="legenditem"><span class="legenddot"></span>Scheduled</span
        ><span class="legenditem"
          ><span class="legendoutline"></span>Today</span
        >
      </div>
      <p class="notice">Tap any day to revisit your answers.</p>
    </div>
  </section>`;
}
function plot(id, from = null) {
  const q = itemsById[id],
    max = q.max || 4,
    es = sortedEntries().filter(
      (e) =>
        (!from || e.date >= from) &&
        e.date <= today() &&
        isValidAnswer(q, e.answers[id]) &&
        Number.isInteger(e.answers[id].value),
    );
  if (!es.length)
    return '<div class="emptychart"><svg viewBox="0 0 300 66" aria-hidden="true"><path d="M12 15H288M12 36H288M12 57H288" stroke="#dfe7df" stroke-dasharray="4 5"/></svg><p>Your responses will appear here.</p></div>';
  const values = es.map((e) => ({
    date: e.date,
    x: recoveryDay(e.date),
    y: e.answers[id].value,
    label: e.answers[id].label,
  }));
  const x0 = from ? Math.max(1, recoveryDay(from)) : values[0].x,
    x1 = Math.max(
      x0,
      Math.min(recoveryDay(today()), recoveryDay(studyEndDate())),
      values.at(-1).x,
    );
  const left = q.numeric ? 28 : 108,
    right = 328,
    top = 18,
    bottom = 151;
  const X = (x) =>
      left +
      (x1 === x0
        ? (right - left) / 2
        : ((x - x0) / (x1 - x0)) * (right - left)),
    Y = (y) => top + (q.numeric ? 1 - y / max : y / max) * (bottom - top);
  const ticks = q.numeric
    ? [0, 2, 4, 6, 8, 10]
    : Array.from({ length: max + 1 }, (_, i) => i);
  const segments = [];
  let segment = [];
  for (const v of values) {
    const prev = segment.at(-1);
    let gap = false;
    if (prev) {
      for (let d = addDays(prev.date, 1); d < v.date; d = addDays(d, 1)) {
        if (isScheduledDate(d) || hasCheckIn(d)) {
          gap = true;
          break;
        }
      }
    }
    if (gap) {
      segments.push(segment);
      segment = [];
    }
    segment.push(v);
  }
  if (segment.length) segments.push(segment);
  const gid = "recovery-fill-" + id;
  const paths = segments
    .filter((a) => a.length > 1)
    .map((a) => {
      let line = a
        .map(
          (v, i) => `${i ? "L" : "M"}${X(v.x).toFixed(2)},${Y(v.y).toFixed(2)}`,
        )
        .join(" ");
      return `<path d="${line} L${X(a.at(-1).x)},${bottom} L${X(a[0].x)},${bottom} Z" fill="url(#${gid})"/><path d="${line}" fill="none" stroke="#43876a" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`;
    })
    .join("");
  const xticks =
    x1 === x0
      ? [x0]
      : [x0, ...(x1 - x0 >= 6 ? [Math.round((x0 + x1) / 2)] : []), x1];
  return /* HTML */ `<svg
      class="chartdots recoveryplot"
      viewBox="0 0 340 181"
      role="img"
      aria-label="${escapeHtml(
        q.label,
      )} recorded responses; gaps at missed assessments"
    >
      <defs>
        <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#7caf91" stop-opacity=".34" />
          <stop offset="100%" stop-color="#7caf91" stop-opacity=".04" />
        </linearGradient>
      </defs>
      ${ticks
        .map(
          (v) =>
            `<line x1="${left}" x2="${right}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e5ebe4" stroke-dasharray="${v === max ? "0" : "3 4"}"/><text x="${left - 7}" y="${Y(v) + 3}" text-anchor="end" fill="#63776c" font-size="9">${escapeHtml(q.numeric ? v : q.options[v])}</text>`,
        )
        .join("")}${paths}${values
        .map(
          (v) =>
            `<circle cx="${X(v.x)}" cy="${Y(v.y)}" r="${values.length > 60 ? 2.4 : 3.6}" fill="#43876a" stroke="white" stroke-width="1.1"><title>Day ${v.x}: ${escapeHtml(v.label)}</title></circle>`,
        )
        .join("")}${xticks
        .map(
          (x, i) =>
            `<text x="${X(x)}" y="172" text-anchor="${xticks.length === 1 ? "middle" : i === 0 ? "start" : i === xticks.length - 1 ? "end" : "middle"}" font-size="9" fill="#63776c">Day ${x}</text>`,
        )
        .join("")}
    </svg>
    <p class="notice chartmeta">
      ${values.length} recorded response${values.length === 1 ? "" : "s"} ·
      Lines connect check-ins; missed assessments stay blank.
    </p>`;
}
function history() {
  let e = sortedEntries().find((x) => x.date === historyDate),
    word = state.words[historyDate],
    events = state.events.filter((x) => x.date === historyDate);
  return /* HTML */ `<section id="history">
    <h2>${formatDate(historyDate)}</h2>
    ${e
      ? e.plan
          .map(
            (id) =>
              /* HTML */ `<div class="historyrow">
                <span>${escapeHtml(itemsById[id].label)}</span
                ><span
                  >${escapeHtml(e.answers[id]?.label || "Not answered")}${id ===
                    "C01" && isValidAnswer(itemsById[id], e.answers[id])
                    ? "/10"
                    : ""}</span
                >
              </div>`,
          )
          .join("")
      : '<p class="muted">No check-in recorded for this date.</p>'}${word
      ? /* HTML */ `<p><strong>One word:</strong> ${escapeHtml(word.text)}</p>`
      : ""}${events
      .map(
        (x) =>
          /* HTML */ `<p>
            <strong>Milestone:</strong> ${escapeHtml(x.label)}
          </p>`,
      )
      .join("")}
  </section>`;
}
function instrumentCard(title, description, action, id = "", cls = "") {
  return /* HTML */ `<section class="${cls}">
    <h2>${escapeHtml(title)}</h2>
    <p class="smalltext">${escapeHtml(description)}</p>
    <button class="primary" data-instrument="${action}" data-id="${id}">
      Open questionnaire
    </button>
  </section>`;
}
function home() {
  let last = sortedEntries()
      .filter((e) => isValidAnswer(itemsById.C01, e.answers.C01))
      .at(-1),
    st = streakInfo(),
    todayDone = hasCheckIn(),
    isDue = isScheduledDate(today()),
    nextLength =
      state.drafts[today()]?.plannedLength || determineLength().length,
    week = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 6)),
    endText = state.preferences.withdrawn
      ? "Your participation has ended."
      : today() > studyEndDate()
        ? "Your one-year follow-up is complete."
        : "";
  return /* HTML */ `<p class="dateheading">${fullDate(today())}</p>
    <h1 class="greeting">
      ${new Date().getHours() < 12
        ? "Good morning"
        : new Date().getHours() < 18
          ? "Good afternoon"
          : "Good evening"},
      ${escapeHtml(state.profile.name)}.
    </h1>
    <p class="muted subtitle">Day ${recoveryDay()} of your recovery</p>
    <section class="hero homehero">
      <div class="row">
        <div>
          <h2>
            ${endText
              ? "Your recovery diary"
              : todayDone
                ? cheer()
                : st.extinguished
                  ? "Welcome back."
                  : "How are you feeling today?"}
          </h2>
          <p>
            ${endText ||
            (todayDone
              ? "Recovery isn’t always linear. Take it one day at a time."
              : st.extinguished
                ? "Your next check-in is a fresh start."
                : isDue
                  ? "Take a moment to reflect on the last 24 hours."
                  : "No scheduled check-in today. You can still record how you feel.")}
          </p>
        </div>
        ${mascot(todayDone)}
      </div>
      ${todayDone
        ? '<button class="primary" data-go="History">Review check-in</button>'
        : canParticipate()
          ? /* HTML */ `<button class="primary" data-act="routine">
                ${state.drafts[today()]
                  ? "Resume check-in"
                  : isDue
                    ? "Start daily check-in"
                    : "Start voluntary check-in"}
              </button>
              <p class="herofoot">${nextLength} questions · About 1 minute</p>`
          : ""}
    </section>
    <div class="streakcard ${st.run ? "" : "cool"}">
      ${st.run ? fire() : coldFire()}
      <div class="streakcopy">
        <strong
          >${st.run
            ? streakLabel(st.run)
            : st.extinguished
              ? "Reignite your flame!"
              : "Ignite your flame!"}</strong
        >
        <p>${streakMessage(st)}</p>
      </div>
    </div>
    <div class="row consistency">
      <strong>Your consistency</strong
      ><small
        >${week.filter((d) => hasCheckIn(d)).length} check-ins this week</small
      >
    </div>
    <div class="week">
      ${week
        .map(
          (dt) =>
            /* HTML */ `<div>
              <small
                >${new Date(dt + "T12:00:00").toLocaleDateString(undefined, {
                  weekday: "narrow",
                })}</small
              ><span
                class="weekdot ${hasCheckIn(dt) ? "logged" : ""} ${dt ===
                today()
                  ? "today"
                  : ""}"
                >${hasCheckIn(dt) ? "✓" : isScheduledDate(dt) ? "·" : "–"}</span
              >
            </div>`,
        )
        .join("")}
    </div>
    <section class="trendcard">
      <small>YOUR RECOVERY · LAST 14 DAYS</small>
      <div class="row charttitle">
        <div>
          <h2>Pain trend</h2>
          <div class="metric">
            ${last ? last.answers.C01.value + "/10" : "—"}
          </div>
          <small>${last ? "Last reported pain" : "No check-ins yet"}</small>
        </div>
        <button data-go="Progress" data-metric="C01">Details ›</button>
      </div>
      ${plot("C01", addDays(today(), -13))}
    </section>
    <p class="notice">Entries are not clinically monitored.</p>
    <div class="bottomspace"></div>`;
}
function intro() {
  return /* HTML */ `<section class="hero introcard">
    ${mascot(true)}
    <h1>Welcome to OrthoDiary!</h1>
    <p>Let's get to know you a little better before we begin.</p>
    <p>
      You'll now answer a one-time questionnaire about your health before your
      injury and your recovery. It takes about 3–5 minutes.
    </p>
    <p>
      After this, your regular check-ins will take about a minute. You can skip
      any question you prefer not to answer.
    </p>
    <button class="primary" data-instrument="baseline">
      Let's get started
    </button>
  </section>`;
}
function survey() {
  let d = current.data,
    q = itemsById[d.plan[step]],
    a = d.answers[q.id],
    total = d.plan.length,
    isRoutine = current.kind === "routine";
  d.presented[q.id] ??= { firstAt: new Date().toISOString(), slot: step + 1 };
  d.step = step;
  saveState();
  let label = current.kind === "routine" ? "Recovery check-in" : d.title;
  let mock = q.mock
    ? '<div class="demoBanner">Mock item for testing only — not an official PROMIS item or validated score.</div>'
    : "";
  let instr =
    current.kind === "baseline" && step < 5
      ? '<p class="muted">Think about a typical week before your injury.</p>'
      : "";
  let options = q.options
    .map(
      (v, i) =>
        /* HTML */ `<button
          type="button"
          class="choice ${a?.status !== "skipped" &&
          (Array.isArray(a?.value) ? a.value.includes(i) : a?.value === i)
            ? "selected"
            : ""}"
          data-val="${i}"
          aria-pressed="${a?.status !== "skipped" &&
          (Array.isArray(a?.value) ? a.value.includes(i) : a?.value === i)}"
        >
          ${q.multiple
            ? Array.isArray(a?.value) && a.value.includes(i)
              ? "☑ "
              : "☐ "
            : ""}${escapeHtml(v)}
        </button>`,
    )
    .join("");
  let pain = q.numeric
    ? /* HTML */ `<section class="paincard">
        <div class="metric" id="painvalue">
          ${a?.status === "answered"
            ? a.value + " / 10"
            : "Select your pain score"}
        </div>
        <div class="pain-grid">
          ${q.options
            .map(
              (v, i) =>
                /* HTML */ `<button
                  type="button"
                  data-val="${i}"
                  aria-pressed="${a?.value === i && a?.status === "answered"}"
                  class="${a?.value === i && a?.status === "answered"
                    ? "selected"
                    : ""}"
                >
                  ${v}
                </button>`,
            )
            .join("")}
        </div>
        <div class="row endpoints">
          <small>0 · No pain</small><small>10 · Worst pain imaginable</small>
        </div>
      </section>`
    : /* HTML */ `<section class="paincard">${options}</section>`;
  return /* HTML */ `<div
      class="questionhead ${current.kind === "baseline" &&
      state.onboardingPending
        ? "introhead"
        : ""}"
    >
      ${current.kind === "baseline" && state.onboardingPending
        ? /* HTML */ `<small
            >Getting to know you · ${step + 1} of ${total}</small
          >`
        : /* HTML */ `<button data-act="back">‹ Back</button
            ><small>${step + 1} of ${total}</small
            ><button data-act="closeSurvey">
              ${isRoutine ? "Close" : "Do later"}
            </button>`}
    </div>
    <div class="track">
      <div class="fill" style="width:${(100 * (step + 1)) / total}%"></div>
    </div>
    <p class="tag">${escapeHtml(label)}</p>
    ${mock}${instr}
    <h1>${escapeHtml(q.text)}</h1>
    ${q.hint
      ? /* HTML */ `<p class="notice">${escapeHtml(q.hint)}</p>`
      : ""}${q.multiple
      ? '<p class="muted">Select all that apply.</p>'
      : ""}${pain}<button
      id="continue"
      class="primary"
      data-act="next"
      ${a && a.status !== "skipped" ? "" : "disabled"}
    >
      ${step === total - 1
        ? isRoutine
          ? "Save check-in"
          : "Submit questionnaire"
        : "Continue"}</button
    ><button class="secondary" data-act="skip">Skip question</button
    >${isRoutine && q.pool
      ? '<button class="subtle" data-act="optout">Don’t ask me this question again</button>'
      : ""}
    <p class="notice">
      There are no right or wrong answers. This is not clinical monitoring.
    </p>`;
}
function celebrate() {
  let st = streakInfo(),
    entry = sortedEntries().at(-1);
  return /* HTML */ `<section class="celebrate">
    <div class="spark">✦　✧　✦</div>
    ${mascot(true)}
    <h1>${entry?.reignited ? "You reignited the fire!" : cheer()}</h1>
    <p>
      ${entry?.reignited
        ? "Welcome back. Your previous progress is still yours."
        : "Every check-in counts, even on the hard days."}
    </p>
    <div class="flame">${fire()}</div>
    <div class="metric">${streakLabel(st.run)}</div>
    <p class="muted">${st.total} total check-in${st.total === 1 ? "" : "s"}</p>
    <button class="primary" data-go="Home">Continue</button>
  </section>`;
}
function diary() {
  return /* HTML */ `<section class="diaryhero">
      <div class="diaryart">${icon("Diary")}</div>
      <h1>My diary</h1>
      <p>A little space for everything you feel along the way.</p>
    </section>
    ${canParticipate()
      ? '<button class="primary" data-go="Write">+ New diary entry</button>'
      : ""}${!state.notes.length
      ? "<section><h2>A fresh start</h2><p>Your personal reflections will appear here.</p></section>"
      : ""}${[...state.notes]
      .reverse()
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(
        (e) =>
          /* HTML */ `<section>
            <small>${formatDate(e.date)} · Reflection</small>
            <h2 style="margin-top:8px">
              ${escapeHtml(e.title || "My reflection")}
            </h2>
            <p class="entry">${escapeHtml(e.body)}</p>
          </section>`,
      )
      .join("")}
    <p class="notice">Your diary is not monitored by clinicians.</p>
    <div class="bottomspace"></div>`;
}
function milestones() {
  return /* HTML */ `<h1>Milestones</h1>
    <p class="muted">Celebrate the moments that matter to you.</p>
    <section>
      <h2>Recovery milestones</h2>
      ${state.events.length
        ? [...state.events]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map(
              (e) =>
                /* HTML */ `<div class="historyrow">
                  <span>${formatDate(e.date)}</span
                  ><span>${escapeHtml(e.label)}</span>
                </div>`,
            )
            .join("")
        : '<p class="muted">Nothing recorded yet.</p>'}${canParticipate()
        ? '<button class="choice" data-go="Event">+ Record recovery event</button>'
        : ""}
    </section>
    <p class="notice">Record events that have already happened.</p>
    <div class="bottomspace"></div>`;
}
function writePage() {
  return /* HTML */ `<h1>New diary entry</h1>
    <form id="write">
      <label for="diarytitle">Title (optional)</label
      ><input
        id="diarytitle"
        name="title"
        maxlength="100"
        placeholder="A small milestone"
      /><label for="diarybody">Your reflection</label>
      <p class="notice">
        This diary is stored locally, is not monitored, and is not a way to
        request medical care.
      </p>
      <textarea
        id="diarybody"
        name="body"
        required
        maxlength="10000"
        placeholder="What would you like to remember?"
      ></textarea
      ><button class="primary">Save diary entry</button
      ><button type="button" class="secondary" data-go="Diary">Cancel</button>
    </form>`;
}
function eventPage() {
  return /* HTML */ `<h1>Record a recovery event</h1>
    <p class="muted">What would you like to record?</p>
    <form id="event">
      <label for="eventdate">When did it happen?</label
      ><input
        type="date"
        id="eventdate"
        name="date"
        value="${today()}"
        required
      /><label for="eventtype">Event</label
      ><select id="eventtype" name="event" required>
        <option value="">Choose an event</option>
        ${recoveryEventLabels
          .map((e, i) => `<option value="${i}">${escapeHtml(e)}</option>`)
          .join("")}
      </select>
      <p class="notice">
        Record what has already happened. Follow your care team's activity
        instructions.
      </p>
      <button class="primary">Save event</button
      ><button type="button" class="secondary" data-go="Milestones">
        Cancel
      </button>
    </form>`;
}
function progress() {
  let metrics = coreItems;
  if (!metrics.some((x) => x.id === metric)) metric = "C01";
  let q = itemsById[metric],
    es = sortedEntries().filter((e) => isValidAnswer(q, e.answers[q.id]));
  return /* HTML */ `<h1>Your recovery</h1>
    <p class="muted">Your own responses, over time.</p>
    <section>
      <label for="metricselect">Recovery measurement</label
      ><select id="metricselect" class="metricselect">
        ${metrics
          .map(
            (q) =>
              `<option value="${q.id}" ${metric === q.id ? "selected" : ""}>${escapeHtml(q.label)}</option>`,
          )
          .join("")}</select
      ><small>LATEST RESPONSE</small>
      <div class="metric">
        ${es.length
          ? escapeHtml(es.at(-1).answers[q.id].label) + (q.numeric ? "/10" : "")
          : "—"}
      </div>
      ${plot(q.id)}
    </section>
    ${calendar()}${historyDate ? history() : ""}
    <p class="notice">
      These are your recorded responses, not a diagnosis or prediction of
      healing.
    </p>
    <div class="bottomspace"></div>`;
}
function profile() {
  let st = streakInfo(),
    e = engagement(),
    flags = state.profile.flags;
  return /* HTML */ `<h1>Profile & settings</h1>
    <section class="profilehero">
      <div class="row">
        <div>
          <small>YOUR RECOVERY JOURNEY</small>
          <h2>${escapeHtml(state.profile.name)}</h2>
        </div>
        ${mascot(hasCheckIn())}
      </div>
      <div class="journeyday">
        <strong>Day ${recoveryDay()}</strong
        ><span>Follow-up ends ${formatDate(studyEndDate())}</span>
      </div>
      <p>
        <small>INJURY DATE</small><br /><strong
          >${formatDate(state.profile.start)}</strong
        >
      </p>
      <p>
        <small>ENROLLMENT DATE</small><br /><strong
          >${formatDate(state.profile.enrolled)}</strong
        >
      </p>
    </section>
    <div class="statgrid">
      <section class="statcard">
        <div class="statcheck">${icon("Diary")}<span>✓</span></div>
        <strong>${st.total} Check-In${st.total === 1 ? "" : "s"}</strong
        ><small>Total Check-Ins</small>
      </section>
      <section class="statcard">
        ${fire()}<strong>${st.best} Check-In${st.best === 1 ? "" : "s"}</strong
        ><small>Longest Streak</small>
      </section>
    </div>
    <section>
      <h2>Check-in preferences</h2>
      <label for="lengthPref">Questionnaire length</label
      ><select id="lengthPref">
        <option
          value="standard"
          ${state.preferences.length === "standard" ? "selected" : ""}
        >
          Standard (about 6 questions)
        </option>
        <option
          value="short"
          ${state.preferences.length === "short" ? "selected" : ""}
        >
          Shorter (about 5 questions)
        </option>
        <option
          value="extra"
          ${state.preferences.length === "extra" ? "selected" : ""}
        >
          Happy to answer more
        </option></select
      ><label class="checklabel"
        ><input
          type="checkbox"
          id="reminders"
          ${state.preferences.reminders ? "checked" : ""}
        /><span>Enable reminders</span></label
      ><label for="reminderTime">Preferred reminder time</label
      ><input
        type="time"
        id="reminderTime"
        value="${escapeHtml(state.preferences.time)}"
      />
      <p class="notice">
        Reminder preferences are saved. Notifications are not yet enabled.
      </p>
      ${state.preferences.optOut.length
        ? '<button data-act="restoreItems">Restore skipped supplementary questions</button>'
        : ""}
    </section>
    <section>
      <h2>Consent &amp; enrollment</h2>
      <p class="muted">Review your original acknowledgment at any time.</p>
      <button class="primary" data-go="Agreement">View consent form</button>
    </section>
    <button class="primary developerlink" data-go="Developer">
      Developer Tools
    </button>
    <div class="bottomspace"></div>`;
}
function developer() {
  let e = engagement(),
    flags = state.profile.flags;
  return /* HTML */ `<button class="primary returnbanner" data-go="Profile">
      Return to Profile
    </button>
    <h1>Developer Tools</h1>
    <p class="notice">
      Prototype testing only. Do not enter real patient information. Not
      approved for research enrollment.
    </p>
    <section>
      <h2>Presentation tools</h2>
      <p class="notice">
        Fictional-data testing only. Advance the local demonstration clock to
        test missed check-ins, tapering and milestones.
      </p>
      <div class="split">
        ${[1, 7, 21, 30]
          .map(
            (n) =>
              /* HTML */ `<button data-advance="${n}">
                +${n} day${n === 1 ? "" : "s"}
              </button>`,
          )
          .join("")}
      </div>
      <label style="margin-top:12px">Jump forward to recovery day</label>
      <div class="split">
        ${[42, 90, 180, 365]
          .map(
            (n) =>
              /* HTML */ `<button
                data-jump="${n}"
                ${recoveryDay() >= n ? "disabled" : ""}
              >
                Day ${n}
              </button>`,
          )
          .join("")}<button
          data-act="anniversary"
          ${today() >= studyEndDate() ? "disabled" : ""}
        >
          One year
        </button>
      </div>
      <p class="notice">
        Simulated offset: ${state.offset} days · Next routine length:
        ${determineLength().length} · Consecutive missed opportunities:
        ${e.missed}
      </p>
      <label for="forceLength"
        >Override next new questionnaire (demo only)</label
      ><select id="forceLength">
        ${[0, 5, 6, 7]
          .map(
            (n) =>
              `<option value="${n}" ${state.debug.force === n ? "selected" : ""}>${n ? n + " questions (forced)" : "Use adaptive rules"}</option>`,
          )
          .join("")}
      </select>
      <p class="notice">
        An existing same-day questionnaire stays fixed. Overrides are explicitly
        logged.
      </p>
      <h3>Simulated clinical applicability</h3>
      <div class="checklist">
        ${[
          ["lower", "Relevant lower-extremity injury"],
          ["upper", "Relevant upper-extremity injury"],
          ["rehab", "Prescribed recovery exercises"],
        ]
          .map(
            ([k, v]) =>
              /* HTML */ `<label
                ><input
                  type="checkbox"
                  data-flag="${k}"
                  ${flags[k] ? "checked" : ""}
                />${v}</label
              >`,
          )
          .join("")}
      </div>
      <button class="choice" data-go="Research">Research dashboard ›</button>
      <h3>Research instrument testing</h3>
      ${!state.enrollmentComparator && canParticipate()
        ? '<button class="choice" data-instrument="comparator">Test enrollment comparator</button>'
        : ""}${canParticipate()
        ? dueMilestones()
            .filter((x) => x.status === "due")
            .map(
              (x) =>
                /* HTML */ `<button
                  class="choice"
                  data-instrument="milestone"
                  data-id="${x.id}"
                >
                  ${escapeHtml(x.name)}
                </button>`,
            )
            .join("")
        : ""}<button class="choice" data-act="exportJSON">
        Export complete demo JSON</button
      ><button class="choice" data-act="exportCSV">
        Export item-level CSV
      </button>
    </section>
    <section>
      <h2>Privacy & safety</h2>
      <p>
        Use fictional information only. Data are stored locally, not sent to
        REDCap or clinicians.
      </p>
      ${!state.preferences.withdrawn
        ? '<button data-act="withdraw">End demo participation</button>'
        : '<p class="notice">Participation ended. No new assessments will be scheduled.</p>'}<button
        class="choice"
        data-act="reset"
      >
        Reset all demo data
      </button>
    </section>`;
}
function research() {
  let os = pastOpportunities(),
    completed = os.filter(isCompleted).length,
    st = streakInfo(),
    d = state.drafts[today()],
    scores = candidates().sort(compareCandidates);
  return /* HTML */ `<h1>Research dashboard</h1>
    <p class="tag">Local fictional data · no authentication</p>
    <div class="grid">
      <section>
        <small>Submitted check-ins</small>
        <div class="metric">${st.total}</div>
      </section>
      <section>
        <small>Past scheduled completion</small>
        <div class="metric">
          ${os.length ? Math.round((completed / os.length) * 100) + "%" : "—"}
        </div>
        <small>${completed}/${os.length} opportunities</small>
      </section>
      <section>
        <small>Current day</small>
        <div class="metric">${recoveryDay()}</div>
      </section>
      <section>
        <small>Next routine length</small>
        <div class="metric">
          ${d?.plannedLength || determineLength().length}
        </div>
      </section>
    </div>
    <section>
      <h2>Adaptive selection</h2>
      <p class="notice">
        Score = weight × min(days since last answer / target interval, 3). Never
        answered = 3 × weight.
      </p>
      <p class="smalltext">
        Length reason:
        ${escapeHtml(d?.lengthReason || determineLength().reason)} · Algorithm
        ${ALGORITHM_VERSION}
      </p>
      ${d
        ? /* HTML */ `<p>
              <strong>Saved selection:</strong> ${d.plan
                .map((id) => escapeHtml(itemsById[id].label))
                .join(" · ")}
            </p>
            <details>
              <summary>Selection decisions</summary>
              ${d.decisions
                .map(
                  (v) =>
                    /* HTML */ `<p class="smalltext">
                      ${v.slot}. ${escapeHtml(itemsById[v.selected].label)} —
                      ${escapeHtml(v.method)}
                    </p>`,
                )
                .join("")}
            </details>`
        : ""}
      <div class="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Score</th>
              <th>Days</th>
              <th>Eligibility</th>
            </tr>
          </thead>
          <tbody>
            ${scores
              .map(
                (x) =>
                  /* HTML */ `<tr>
                    <td>${escapeHtml(itemsById[x.id].label)}</td>
                    <td>${x.urgency.toFixed(2)}</td>
                    <td>${x.daysSinceAnswer ?? "Never"}</td>
                    <td>${escapeHtml(x.eligibility)}</td>
                  </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </section>
    <section>
      <h2>Item coverage</h2>
      <div class="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Valid</th>
              <th>Presented</th>
            </tr>
          </thead>
          <tbody>
            ${[...coreItems, ...supplementalItems]
              .map(
                (q) =>
                  /* HTML */ `<tr>
                    <td>${escapeHtml(q.label)}</td>
                    <td>
                      ${state.entries.filter((e) =>
                        isValidAnswer(q, e.answers[q.id]),
                      ).length}
                    </td>
                    <td>
                      ${Object.values(state.drafts).filter(
                        (e) => e.presented[q.id],
                      ).length}
                    </td>
                  </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </section>
    <section>
      <h2>Scheduled opportunities</h2>
      ${Object.values(state.opportunities)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 20)
        .map(
          (o) =>
            /* HTML */ `<div class="historyrow">
              <span>${formatDate(o.date)}</span
              ><span>${escapeHtml(o.status.replaceAll("_", " "))}</span>
            </div>`,
        )
        .join("") || '<p class="muted">None yet.</p>'}
    </section>
    <section>
      <h2>Research export</h2>
      <p>
        JSON includes the full question dictionary, schedule, item eligibility,
        selection probabilities, answers, drafts, baseline, mock comparator
        responses, and events. Personal diary text is excluded. CSV provides
        item-level responses and assessment opportunities.
      </p>
      <button class="primary" data-act="exportJSON">
        Download complete JSON</button
      ><button class="choice" data-act="exportCSV">
        Download item-level CSV
      </button>
    </section>`;
}
function welcome() {
  return /* HTML */ `<section class="hero">
      ${mascot()}
      <h1>Recovery, one day at a time.</h1>
      <p>
        A personal diary to reflect on your recovery and see your own responses
        over time.
      </p>
    </section>
    <form id="onboard">
      <label for="name">Your name</label
      ><input
        id="name"
        name="name"
        placeholder="Alex"
        maxlength="80"
        required
      /><label for="start">When did your injury happen?</label
      ><input
        id="start"
        name="start"
        type="date"
        min="${addDays(today(), -90)}"
        max="${today()}"
        value="${today()}"
        required
      />
      <p class="notice">Enrollment is within 90 days of injury.</p>
      <section class="agreement">
        ${agreementText}<label class="checklabel"
          ><input type="checkbox" name="understand" required /><span
            >I understand that OrthoDiary is not a clinical monitoring
            tool.</span
          ></label
        ><label for="signature">Typed acknowledgment</label
        ><input
          id="signature"
          name="signature"
          required
          maxlength="80"
          placeholder="Type your name"
        /><button class="primary">Agree &amp; begin my diary</button>
      </section>
    </form>`;
}
function agreement() {
  let g = state.profile.agreement;
  return /* HTML */ `<button class="primary returnbanner" data-go="Profile">
      Return to Profile
    </button>
    <h1 class="agreementtitle">Your consent form</h1>
    <section class="agreement">
      ${g.text}
      <div class="signedbox">
        <label class="checklabel"
          ><input type="checkbox" checked disabled /><span
            >I acknowledge the study information and understand that this is not
            a clinical monitoring tool.</span
          ></label
        ><label for="signedname">Typed acknowledgment</label
        ><input id="signedname" disabled value="${escapeHtml(g.signature)}" />
        <p class="notice">
          ${escapeHtml(new Date(g.at).toLocaleString())} · Version
          ${escapeHtml(g.version)}
        </p>
      </div>
    </section>`;
}
function render() {
  let h = brand();
  if (page === "Install") h += installPage();
  else if (page === "Welcome") h += welcome();
  else if (!state.profile) {
    page = "Welcome";
    h += welcome();
  } else if (page === "Intro") h += intro();
  else if (page === "Survey" && current) h = survey();
  else if (page === "Home") h += home();
  else if (page === "Celebrate") h += celebrate();
  else if (page === "Diary") h += diary();
  else if (page === "Milestones") h += milestones();
  else if (page === "Developer") h += developer();
  else if (page === "Write") h += writePage();
  else if (page === "Event") h += eventPage();
  else if (page === "Progress") h += progress();
  else if (page === "Research") h += research();
  else if (page === "Agreement") h += agreement();
  else h += profile();
  app.innerHTML =
    h +
    (![
      "Install",
      "Welcome",
      "Intro",
      "Agreement",
      "Survey",
      "Event",
      "Write",
      "Celebrate",
    ].includes(page)
      ? /* HTML */ `<nav>
          ${["Home", "Milestones", "Diary", "Progress", "Profile"]
            .map(
              (n) =>
                /* HTML */ `<button
                  data-go="${n}"
                  class="${page === n ? "active" : ""} ${n === "Diary"
                    ? "diarynav"
                    : ""}"
                >
                  <span class="navicon">${icon(n)}</span>${n === "Progress"
                    ? "Recovery"
                    : n}
                </button>`,
            )
            .join("")}
        </nav>`
      : "");
}

// Research exports
function download(name, body, type) {
  let url = URL.createObjectURL(new Blob([body], { type })),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportJSON() {
  syncOpportunities();
  download(
    "orthodiary-v8.5-demo.json",
    JSON.stringify(
      {
        demo: true,
        exportedAt: new Date().toISOString(),
        appVersion: VERSION,
        algorithmVersion: ALGORITHM_VERSION,
        items: allItems,
        participant: { id: "LOCAL-DEMO", ...state.profile },
        state: { ...state, notes: [], words: {} },
      },
      null,
      2,
    ),
    "application/json",
  );
}
function exportCSV() {
  syncOpportunities();
  let rows = [
    [
      "participant",
      "instrument",
      "assessment_id",
      "date",
      "days_since_injury",
      "assessment_type",
      "assessment_status",
      "planned_length",
      "item_id",
      "item_version",
      "selection_method",
      "conditional_probability",
      "eligible",
      "presented",
      "response_status",
      "response_code",
      "response_label",
      "algorithm_version",
    ],
  ];
  let addRow = (d, id, kind) => {
    let a = d.answers?.[id],
      dec = d.decisions?.find((x) => x.selected === id),
      candidate = d.candidates?.find((x) => x.id === id),
      p = dec?.probabilities?.find((x) => x.id === id)?.p;
    rows.push([
      "LOCAL-DEMO",
      kind,
      d.id,
      d.date,
      recoveryDay(d.date) - 1,
      d.type || kind,
      d.status,
      d.plannedLength || d.plan.length,
      id,
      ITEM_VERSION,
      dec?.method || "",
      p ?? "",
      candidate?.eligibility || "",
      d.presented?.[id] ? "yes" : "no",
      a?.status || (d.presented?.[id] ? "not_answered" : "not_presented"),
      a?.value == null
        ? ""
        : Array.isArray(a.value)
          ? a.value.join(";")
          : a.value,
      a?.label || "",
      d.algorithmVersion || "",
    ]);
  };
  for (let o of Object.values(state.opportunities))
    rows.push([
      "LOCAL-DEMO",
      "opportunity",
      "A-" + o.date,
      o.date,
      o.day - 1,
      "scheduled",
      o.status,
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ]);
  for (let d of Object.values(state.drafts)) {
    let ids = new Set([
      ...d.plan,
      ...Object.keys(d.presented),
      ...d.candidates.map((x) => x.id),
    ]);
    for (let id of ids) addRow(d, id, "routine");
  }
  for (let d of [
    state.baseline,
    state.baselineDraft,
    state.enrollmentComparator,
    state.comparatorDraft,
    ...Object.values(state.milestones),
    ...Object.values(state.milestoneDrafts),
    ...state.disengagement,
  ].filter(Boolean))
    for (let id of d.plan) addRow(d, id, d.kind);
  let quote = (v) =>
    '"' +
    String(v ?? "")
      .replace(/^[=+\-@\t\r]/, "'$&")
      .replace(/"/g, '""') +
    '"';
  download(
    "orthodiary-v8.5-items.csv",
    rows.map((r) => r.map(quote).join(",")).join("\r\n"),
    "text/csv",
  );
}

// The app replaces its markup on render, so events are handled at the root.
app.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  if (event.target.id === "onboard") {
    const name = String(form.get("name")).trim();
    const signature = String(form.get("signature")).trim();
    const start = String(form.get("start"));
    const daysSinceInjury = daysBetween(today(), start);
    if (
      !name ||
      name.toLowerCase() !== signature.toLowerCase() ||
      !form.get("understand") ||
      daysSinceInjury < 0 ||
      daysSinceInjury > 90
    ) {
      alert(
        "Please enter matching names, acknowledge the study information, and choose an injury date within 90 days.",
      );
      return;
    }
    state.profile = {
      name,
      start,
      enrolled: today(),
      flags: { lower: false, upper: false, rehab: false },
      agreement: {
        version: VERSION,
        text: agreementText,
        signature,
        at: new Date().toISOString(),
      },
    };
    state.onboardingPending = true;
    syncOpportunities();
    page = "Intro";
    render();
    window.scrollTo(0, 0);
  } else if (event.target.id === "write" && canParticipate()) {
    const body = String(form.get("body")).trim();
    if (!body) return;
    state.notes.push({
      date: today(),
      title: String(form.get("title")).trim(),
      body,
      at: new Date().toISOString(),
    });
    saveState();
    navigateTo("Diary");
  } else if (event.target.id === "event" && canParticipate()) {
    const date = String(form.get("date"));
    const eventIndex = Number(form.get("event"));
    if (!date) {
      alert("Please choose the date when this happened.");
      return;
    }
    if (date > today()) {
      alert(
        "That date hasn't happened yet. Please choose today or an earlier date.",
      );
      return;
    }
    if (date < state.profile.start) {
      alert(
        "That date is before your injury date. Please choose a date on or after " +
          formatDate(state.profile.start) +
          ".",
      );
      return;
    }
    if (form.get("event") === "") {
      alert("Please choose which recovery event you want to record.");
      return;
    }
    if (!recoveryEventLabels[eventIndex]) return;
    state.events.push({
      id: "EV" + String(eventIndex + 1).padStart(2, "0"),
      label: recoveryEventLabels[eventIndex],
      date,
      reportedDate: today(),
      at: new Date().toISOString(),
    });
    saveState();
    navigateTo("Milestones");
  }
});
app.addEventListener("change", (e) => {
  let t = e.target;
  if (t.id === "metricselect") {
    metric = t.value;
    render();
  } else if (t.id === "lengthPref") {
    state.preferences.length = t.value;
    saveState();
    render();
  } else if (t.id === "reminders") {
    state.preferences.reminders = t.checked;
    saveState();
  } else if (t.id === "reminderTime") {
    state.preferences.time = t.value;
    saveState();
  } else if (t.id === "forceLength") {
    state.debug.force = Number(t.value);
    saveState();
    render();
  } else if (t.dataset.flag) {
    state.profile.flags[t.dataset.flag] = t.checked;
    saveState();
  }
});
app.addEventListener("click", (e) => {
  let b = e.target.closest("button");
  if (!b || b.disabled) return;
  let d = b.dataset;
  if (d.val !== undefined && current) {
    let q = itemsById[current.data.plan[step]],
      v = Number(d.val),
      a = current.data.answers[q.id];
    if (q.multiple) {
      let vs = Array.isArray(a?.value) ? [...a.value] : [];
      if (vs.includes(v)) vs = vs.filter((x) => x !== v);
      else if (q.exclusive?.includes(v) || (q.id === "Q04" && v === 4))
        vs = [v];
      else {
        vs = vs.filter(
          (x) => !q.exclusive?.includes(x) && !(q.id === "Q04" && x === 4),
        );
        vs.push(v);
      }
      if (vs.length) current.data.answers[q.id] = createAnswer(q, vs);
      else delete current.data.answers[q.id];
    } else current.data.answers[q.id] = createAnswer(q, v);
    saveState();
    render();
    return;
  }
  if (d.go) {
    if (d.metric) metric = d.metric;
    navigateTo(d.go);
    return;
  }
  if (d.instrument) {
    openInstrument(d.instrument, d.id);
    return;
  }
  if (d.date) {
    historyDate = d.date;
    render();
    document
      .querySelector("#history")
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return;
  }
  if (d.advance || d.jump) {
    let n = d.advance
      ? Number(d.advance)
      : Math.max(0, Number(d.jump) - recoveryDay());
    state.offset += n;
    syncOpportunities();
    saveState();
    navigateTo("Home");
    return;
  }
  if (!d.act) return;
  switch (d.act) {
    case "iphone":
    case "android":
      device = d.act;
      render();
      break;
    case "install":
      if (installPrompt) {
        installPrompt.prompt();
        installPrompt = null;
      } else
        alert(
          "Open your browser menu (⋮), then choose Install app or Add to Home screen.",
        );
      break;
    case "routine":
      openRoutine();
      break;
    case "next":
      advanceSurvey();
      break;
    case "skip":
      advanceSurvey(true);
      break;
    case "optout":
      if (
        current &&
        confirm(
          "Skip this question and remove it from future check-ins? You can restore it in Profile.",
        )
      ) {
        let id = current.data.plan[step];
        if (!state.preferences.optOut.includes(id))
          state.preferences.optOut.push(id);
        advanceSurvey(true);
      }
      break;
    case "back":
      if (current?.kind === "baseline" && state.onboardingPending) break;
      if (step > 0) {
        addTime();
        step--;
        current.data.step = step;
        saveState();
        render();
        window.scrollTo(0, 0);
      } else navigateTo("Home");
      break;
    case "closeSurvey":
      navigateTo("Home");
      break;
    case "prevmonth":
      month--;
      render();
      break;
    case "nextmonth":
      month++;
      render();
      break;
    case "anniversary":
      state.offset += Math.max(0, daysBetween(studyEndDate(), today()));
      syncOpportunities();
      saveState();
      navigateTo("Home");
      break;
    case "restoreItems":
      state.preferences.optOut = [];
      saveState();
      render();
      break;
    case "dismissDisengage":
      if (state.disengagementOffers.at(-1))
        state.disengagementOffers.at(-1).status = "dismissed";
      saveState();
      render();
      break;
    case "exportJSON":
      exportJSON();
      break;
    case "exportCSV":
      exportCSV();
      break;
    case "withdraw":
      if (
        confirm(
          "End fictional demo participation? Prior data will remain, but new assessments will stop.",
        )
      ) {
        state.preferences.withdrawn = true;
        state.preferences.withdrawalDate = today();
        state.preferences.reminders = false;
        saveState();
        navigateTo("Home");
      }
      break;
    case "reset":
      if (confirm("Delete all v8 demo entries and profile?")) {
        state = createInitialState();
        saveState();
        current = null;
        step = 0;
        month = 0;
        historyDate = "";
        device = "";
        page = "Welcome";
        render();
        window.scrollTo(0, 0);
      }
      break;
  }
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener("pagehide", () => {
  addTime();
  if (current?.data) current.data.step = step;
  saveState();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    addTime();
    activeSince = null;
    saveState();
  } else {
    if (current?.kind === "routine") activeSince = performance.now();
    if (current?.kind === "routine" && current.data.date !== today()) {
      navigateTo("Home");
    } else if (page !== "Survey") {
      syncOpportunities();
      render();
    }
  }
});

// Resume onboarding when a returning participant has not submitted baseline.
syncOpportunities();
if (
  page === "Home" &&
  state.onboardingPending &&
  !state.baseline &&
  canParticipate()
) {
  if (state.baselineDraft) openInstrument("baseline");
  else {
    page = "Intro";
    render();
  }
} else render();
if ("serviceWorker" in navigator && location.protocol !== "file:")
  navigator.serviceWorker.register("./sw.js").catch(console.warn);
