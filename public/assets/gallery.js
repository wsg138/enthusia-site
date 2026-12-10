(() => {
  const grid = document.querySelector("#galleryGrid");
  const dialog = document.querySelector("#submissionDialog");
  const form = document.querySelector("#submissionForm");
  const account = document.querySelector("#submissionAccount");
  const status = document.querySelector("#submissionStatus");
  const history = document.querySelector("#submissionHistory");
  const reviewGrid = document.querySelector("#reviewGrid");
  const submitCategory = form.elements.namedItem("category");
  const categories = document.querySelectorAll(".gallery-tabs button");
  const labels = {
    COMMUNITY_BUILDS: "Community Builds",
    PVP: "PvP",
    BETA_1: "Beta 1",
    BETA_2: "Beta 2",
    BETA_3: "Beta 3",
    MAPART: "Mapart"
  };
  let session = { authenticated: false, staff: {} };
  let galleryGeneration = 0;

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text ?? "");
    return node;
  }

  async function requestJson(path, options) {
    try {
      const response = await fetch(path, { credentials: "same-origin", ...options });
      let body;
      try { body = await response.json(); } catch { return { response: { ok: false }, body: { error: "The service returned an invalid response. Try again." } }; }
      if (!body || typeof body !== "object") return { response: { ok: false }, body: { error: "The service returned an invalid response. Try again." } };
      return { response, body };
    } catch {
      return { response: { ok: false }, body: { error: "Connection failed. Check your connection and try again." } };
    }
  }

  function emptyPanel(message, heading) {
    const panel = element("div", "gallery-empty");
    if (heading) panel.append(element("h3", null, heading));
    panel.append(element("p", null, message));
    return panel;
  }

  function showEmpty(category) {
    const categoryName = labels[category] ?? "Gallery";
    const canSubmit = Array.from(submitCategory.options).some((option) => option.value === category);
    const panel = emptyPanel(canSubmit ? "Share a screenshot for staff to review." : "Find screenshots from earlier seasons in the archive.",
      `No ${categoryName} images yet`);
    if (canSubmit) {
      const button = element("button", "btn ghost", "Submit a screenshot");
      button.type = "button";
      button.addEventListener("click", () => openSubmission(category));
      panel.append(button);
    } else {
      const archive = element("a", "btn ghost", "Browse the archive");
      archive.href = document.querySelector("#galleryArchive").href;
      panel.append(archive);
    }
    grid.replaceChildren(panel);
  }

  function openSubmission(category) {
    if (Array.from(submitCategory.options).some((option) => option.value === category)) {
      submitCategory.value = category;
    }
    dialog.showModal();
  }

  function galleryImage(item, sourceField) {
    const image = document.createElement("img");
    image.src = String(item[sourceField] ?? "");
    image.alt = String(item.title ?? "Gallery submission");
    image.loading = "lazy";
    return image;
  }

  function galleryCopy(item, staffView) {
    const copy = element("div", "gallery-entry-copy");
    if (staffView) {
      const categoryName = labels[item.category] ?? "Gallery";
      copy.append(element("p", "eyebrow", `${item.status ?? "UNKNOWN"} · ${categoryName}`));
    }
    copy.append(
      element("h3", null, item.title),
      element("p", null, item.description),
      element("p", "gallery-entry-meta", `${staffView ? "Submitted" : "Shared"} by ${item.submitterDisplayName ?? "Unknown player"}`)
    );
    return copy;
  }

  function publicEntry(item) {
    const entry = element("article", "gallery-entry card");
    entry.append(galleryImage(item, "imageUrl"), galleryCopy(item, false));
    return entry;
  }

  function reviewButton(label, action, submissionId, primary = false) {
    const button = element("button", primary ? "btn btn-primary" : "btn btn-secondary", label);
    button.type = "button";
    button.dataset.review = action;
    button.dataset.id = String(submissionId ?? "");
    return button;
  }

  function reviewEntry(item) {
    const entry = element("article", "gallery-entry card");
    const copy = galleryCopy(item, true);
    const actions = element("div", "review-actions");
    if (item.status === "PENDING") {
      actions.append(
        reviewButton("Approve", "APPROVE", item.id, true),
        reviewButton("Deny", "DENY", item.id)
      );
    }
    if (session.staff?.manage && item.status === "APPROVED") {
      actions.append(
        reviewButton("Edit description", "EDIT_DESCRIPTION", item.id),
        reviewButton("Remove", "REMOVE", item.id)
      );
    }
    copy.append(actions);
    entry.append(galleryImage(item, "previewUrl"), copy);
    return entry;
  }

  async function load(category) {
    const generation = ++galleryGeneration;
    grid.replaceChildren(emptyPanel("Loading gallery…"));
    const { response, body } = await requestJson(`/api/gallery/submissions?category=${encodeURIComponent(category)}`);
    if (generation !== galleryGeneration) return;
    if (!response.ok) {
      grid.replaceChildren(emptyPanel(body.error || "Gallery data is unavailable. Try again.", "Gallery unavailable"));
      return;
    }
    if (!body.submissions?.length) {
      showEmpty(category);
      return;
    }
    grid.replaceChildren(...body.submissions.map(publicEntry));
  }

  async function loadSession() {
    const result = await requestJson("/api/gallery/session");
    if (!result.response.ok) { account.textContent = "Account access is unavailable. Refresh to try again."; return; }
    session = result.body;
    if (session.authenticated) {
      const name = session.discord?.globalName || session.discord?.username || "Discord user";
      account.replaceChildren("Signed in as ", element("strong", null, name), ".");
      void loadSubmissionHistory();
    } else {
      const link = element("a", null, "sign in with Discord");
      link.href = "/api/competitions/auth/discord/start?returnTo=%2Fgallery%2Fsubmit.html%23submit";
      account.replaceChildren("You need to ", link, " before submitting.");
    }
    if (session.staff?.review) void loadReview();
  }

  async function loadSubmissionHistory() {
    const { response, body } = await requestJson("/api/gallery/mine");
    const labels = { PENDING: "Waiting for staff review", APPROVED: "Published", DENIED: "Declined", REMOVED: "Removed" };
    const rows = response.ok ? body.submissions ?? [] : [];
    history.replaceChildren(...rows.map((item) => {
      const row = element("li");
      row.append(element("strong", null, item.title), ` · ${labels[item.status] ?? "Status unavailable"}`);
      if (item.decisionNote) row.append(element("p", null, item.decisionNote));
      return row;
    }));
    if (!response.ok) history.append(element("li", null, "Your submission history is temporarily unavailable."));
    document.querySelector("#mySubmissions").hidden = response.ok && !rows.length;
  }

  async function loadReview() {
    const { response, body } = await requestJson("/api/gallery/staff/submissions");
    document.querySelector("#staffReview").hidden = false;
    if (!response.ok) { reviewGrid.replaceChildren(emptyPanel(body.error || "Review data is unavailable. Try again.")); return; }
    if (!body.submissions?.length) {
      reviewGrid.replaceChildren(emptyPanel("There are no submissions waiting for review."));
      return;
    }
    reviewGrid.replaceChildren(...body.submissions.map(reviewEntry));
  }

  async function submitGalleryEntry(event) {
    event.preventDefault();
    if (!session.authenticated) {
      status.textContent = "Sign in with Discord first.";
      return;
    }
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    status.textContent = "Uploading and checking your image…";
    const { response, body } = await requestJson("/api/gallery/submissions", {
      method: "POST",
      body: new FormData(form)
    });
    submit.disabled = false;
    if (response.ok) {
      form.reset();
      status.textContent = "Submitted. Staff will review it before it appears in the gallery.";
      void loadSubmissionHistory();
      return;
    }
    status.textContent = body.error === "rate_limited"
      ? "Upload limit reached. Try again later."
      : `Could not submit: ${body.error || "please try again"}.`;
  }

  async function reviewSubmission(event) {
    const button = event.target.closest("[data-review]");
    if (!button || button.disabled) return;
    const action = button.dataset.review;
    const payload = { action };
    if (action === "DENY" || action === "REMOVE") {
      const note = prompt(action === "DENY" ? "Reason for denial:" : "Reason for removal:");
      if (!note) return;
      payload.note = note;
    }
    if (action === "EDIT_DESCRIPTION") {
      const description = prompt("New description:");
      if (!description) return;
      payload.description = description;
    }
    button.disabled = true;
    const { response, body } = await requestJson(`/api/gallery/staff/submissions/${encodeURIComponent(button.dataset.id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      button.disabled = false;
      let feedback = button.closest(".review-actions").querySelector('[role="status"]');
      if (!feedback) { feedback = element("p"); feedback.setAttribute("role", "status"); button.parentElement.append(feedback); }
      feedback.textContent = body.error || "The review could not be saved. Try again.";
      return;
    }
    await loadReview();
    await load(document.querySelector(".gallery-tabs button.active").dataset.category);
  }

  categories.forEach((button) => button.addEventListener("click", () => {
    categories.forEach((candidate) => {
      candidate.classList.toggle("active", candidate === button);
      candidate.setAttribute("aria-pressed", String(candidate === button));
    });
    void load(button.dataset.category);
  }));
  document.querySelector("#openSubmission").addEventListener("click", () => openSubmission());
  document.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", submitGalleryEntry);
  reviewGrid.addEventListener("click", reviewSubmission);
  if (window.location.hash === "#submit") openSubmission();
  void load("COMMUNITY_BUILDS");
  void loadSession();
})();
