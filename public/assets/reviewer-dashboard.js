import {staffCapabilities, hasStaffTools} from './staff-capabilities.js?v=appeals-access';
const authRoot = document.querySelector("#staff-dashboard-auth");
const accessStatus = document.querySelector("#staff-dashboard-access");
const signIn = document.querySelector("#staff-dashboard-sign-in");
const dashboard = document.querySelector("#staff-dashboard");
const refreshButton = document.querySelector("#staff-dashboard-refresh");
const appealWork = document.querySelector("#staff-appeal-work");
const appealOpen = document.querySelector("#staff-appeals-open");
const appealReplied = document.querySelector("#staff-appeals-replied");
const appealWaiting = document.querySelector("#staff-appeals-waiting");
const appealStatus = document.querySelector("#staff-appeal-status");
const competitionWork = document.querySelector("#staff-competition-work");
const competitionState = document.querySelector("#staff-competition-state");
const competitionStatus = document.querySelector("#staff-competition-status");
let dashboardRevision = 0;

async function requestJson(path) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { accept: "application/json" }
  });
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

function appealsFrom(result, status) {
  const rows = result?.payload?.appeals;
  if (!result?.response.ok || !Array.isArray(rows)) return null;
  return rows.every(appeal => appeal?.status === status) ? rows : null;
}

function conversationKnown({ detailsState, comments }) {
  if (!Array.isArray(comments)) return false;
  // LEGACY means a successful lookup without a site conversation. UNAVAILABLE
  // uses the same empty array when the lookup failed.
  if (detailsState === "LEGACY") return comments.length === 0;
  return detailsState === "COMPLETE" && comments.every(note => ["PLAYER", "STAFF"].includes(note?.authorType));
}

function showReplyCounts(rows) {
  if (!rows?.every(conversationKnown)) return false;
  const replies = rows.filter(appeal => appeal.comments.at(-1)?.authorType === "PLAYER").length;
  appealReplied.textContent = String(replies);
  appealWaiting.textContent = String(rows.length - replies);
  return true;
}

function queueNotice(openRows, repliesKnown, limited) {
  const notices = [];
  if (!openRows && !repliesKnown) return "The appeal queue could not be loaded. Refresh to try again.";
  if (!repliesKnown) notices.push("Reply counts are unavailable. Refresh to try again.");
  else if (!openRows?.every(conversationKnown)) notices.push("Some appeal details are unavailable. Refresh to try again.");
  if (limited) notices.push("Counts show the first 50 appeals in each queue. Open the queue to continue.");
  return notices.join(" ") || "Appeal queue is up to date.";
}

async function loadAppealQueue(revision) {
  appealStatus.textContent = "Loading appeal queue…";
  const pages = await Promise.all([
    requestJson("/api/reviewer/appeals?status=OPEN").catch(() => null),
    requestJson("/api/reviewer/appeals?status=INFORMATION_REQUESTED").catch(() => null)
  ]);
  if (revision !== dashboardRevision) return;
  if (pages.some(page => page?.response.redirected || [401, 403].includes(page?.response.status))) {
    appealStatus.textContent = "The appeal queue could not be loaded. Refresh to try again.";
    return;
  }
  const openRows = appealsFrom(pages[0], "OPEN");
  if (openRows) appealOpen.textContent = String(openRows.length);
  const repliesKnown = showReplyCounts(appealsFrom(pages[1], "INFORMATION_REQUESTED"));
  const limited = pages.some(page => page?.response.ok && page.payload?.nextCursor);
  appealStatus.textContent = queueNotice(openRows, repliesKnown, limited);
}

async function loadCompetitionStatus(revision) {
  competitionState.textContent = "Checking competition services…";
  competitionStatus.textContent = "";
  try {
    const { response, payload } = await requestJson("/api/competitions/admin/status");
    if (revision !== dashboardRevision) return;
    if (![200, 503].includes(response.status) || typeof payload.ok !== "boolean") {
      throw new Error("competition_status_unavailable");
    }
    competitionState.textContent = payload.ok
      ? "Competition services are ready."
      : "Competition setup still needs attention before an event can go live.";
    competitionState.classList.toggle("is-ready", payload.ok);
    competitionState.classList.toggle("needs-attention", !payload.ok);
    competitionStatus.textContent = payload.ok
      ? "Open the competition tools to manage entries, judging, and results."
      : "Open the competition tools to see the current development status.";
  } catch {
    if (revision !== dashboardRevision) return;
    competitionState.textContent = "Competition status is unavailable.";
    competitionState.classList.remove("is-ready", "needs-attention");
    competitionStatus.textContent = "Refresh to try again.";
  }
}

function showStaffSignIn(message) {
  accessStatus.textContent = message;
  signIn.href = "/api/competitions/auth/discord/start?returnTo=%2Freviewer%2F";
  signIn.hidden = false;
}

async function showDashboard(access, revision) {
  if (!hasStaffTools(access)) {
    if (access.staffSignInRequired || access.signedOut) {
      showStaffSignIn(access.staffSignInRequired
        ? "Your staff session expired. Sign in again with Discord to restore staff access."
        : "Sign in with Discord to open the staff dashboard.");
    } else {
      accessStatus.textContent = access.unavailable ? "Staff access could not be checked. Refresh to try again." : "This account does not have access to staff website tools.";
    }
    return;
  }
  const { appeals, competitions } = access;
  document.querySelector('#staff-news-work').hidden = !access.publishing;
  document.querySelector('#staff-gallery-work').hidden = !access.gallery;
  authRoot.hidden = !(access.staffSignInRequired || access.reviewerUnavailable);
  if (access.staffSignInRequired) showStaffSignIn("Sign in again with Discord to restore Appeals and other expired staff tools.");
  else if (access.reviewerUnavailable) accessStatus.textContent = "Appeals access could not be checked. Use Refresh to try again.";
  dashboard.hidden = false;
  appealWork.hidden = !appeals;
  competitionWork.hidden = !competitions;
  const jobs = [];
  if (appeals) jobs.push(loadAppealQueue(revision));
  if (competitions) jobs.push(loadCompetitionStatus(revision));
  await Promise.allSettled(jobs);
}

async function loadDashboard(event) {
  const revision = ++dashboardRevision;
  // A restored page can still contain the previous session's dashboard.
  dashboard.hidden = true;
  authRoot.hidden = false;
  refreshButton.disabled = true;
  accessStatus.textContent = "Checking staff access…";
  signIn.hidden = true;
  appealStatus.textContent = "";
  appealOpen.textContent = "—";
  appealReplied.textContent = "—";
  appealWaiting.textContent = "—";
  try {
    const access = await staffCapabilities(event?.type === 'click' || event?.persisted);
    if (revision !== dashboardRevision) return;
    await showDashboard(access, revision);
  } catch {
    if (revision !== dashboardRevision) return;
    dashboard.hidden = true;
    authRoot.hidden = false;
    accessStatus.textContent = "Staff access could not be checked. Refresh the page to try again.";
  } finally {
    if (revision === dashboardRevision) refreshButton.disabled = false;
  }
}

refreshButton.addEventListener("click", loadDashboard);
window.addEventListener("pageshow", event => { if (event.persisted) loadDashboard(event); });
loadDashboard();
