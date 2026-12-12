import { bindLinkCommand } from './account-link-copy.js?v=1';
import { renderExactAccount } from './exact-account.js?v=10';
const API = "/api/competitions/auth";
const root = document.querySelector("#account-session");
let pollTimer = null;
let turnstileScriptPromise = null;

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function signInHref() {
  return `${API}/discord/start?returnTo=${encodeURIComponent("/account.html")}`;
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      accept: "application/json",
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.headers ?? {})
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || `HTTP_${response.status}`);
    error.status = response.status;
    error.code = payload.error || null;
    throw error;
  }
  return payload;
}

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileScriptPromise) return turnstileScriptPromise;
  turnstileScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile unavailable")), { once: true });
    script.addEventListener("error", () => reject(new Error("Turnstile unavailable")), { once: true });
    document.head.append(script);
  });
  return turnstileScriptPromise;
}

function discordName(session) {
  return session.discord?.globalName || session.discord?.username || "Discord account";
}

function showAccountLoadError() {
  root.replaceChildren(element("p", "account-error", "Your account could not be loaded. Refresh the page to try again."));
}

function confirmAllDevices(button) {
  if(root.querySelector('#account-signout-confirm'))return;
  const confirmation=element('section','panel account-signout-confirm');
  confirmation.id='account-signout-confirm';confirmation.setAttribute('role','group');
  confirmation.setAttribute('aria-label','Confirm sign out all devices');
  const explanation=element('p','','Sign out of this website on every device? Your Minecraft links will stay linked.');
  const confirm=element('button',button.className,'Confirm sign out'),cancel=element('button',button.className,'Cancel');
  confirm.type=cancel.type='button';cancel.dataset.signoutCancel='true';
  confirm.addEventListener('click',()=>performSignOut(confirm,true));
  cancel.addEventListener('click',()=>{confirmation.remove();button.focus();});
  confirmation.append(explanation,confirm,cancel);button.parentElement.append(confirmation);cancel.focus();
}

function signOut(button,allDevices=false) {
  if(allDevices){confirmAllDevices(button);return;}
  performSignOut(button,false);
}

function performSignOut(button,allDevices) {
  button.disabled = true;
  const cancel=root.querySelector('[data-signout-cancel]');if(cancel)cancel.disabled=true;
  request(`${API}/${allDevices?'logout-all':'logout'}`, { method: "POST", body: "{}" })
    .then(() => window.location.reload())
    .catch(() => {
      button.disabled = false;
      if(cancel)cancel.disabled=false;
      let feedback = root.querySelector('#account-signout-status');
      if (!feedback) {
        feedback = element('p', 'account-error');
        feedback.id = 'account-signout-status';
        feedback.setAttribute('role', 'status');
        root.append(feedback);
      }
      feedback.textContent = 'Sign out failed. Try again.';
    });
}

async function unlink(account, button) {
  if (!window.confirm(`Unlink ${account.name} from this Discord account?`)) return;
  button.disabled = true;
  try {
    await request(`${API}/link`, {
      method: "POST",
      body: JSON.stringify({ action: "UNLINK", minecraftUuid: account.uuid })
    });
    await render();
  } catch (error) {
    button.disabled = false;
    window.alert("That Minecraft account could not be unlinked.");
  }
}

async function pollLink(requestId, expiresAt, status, button, commandControl) {
  if (pollTimer) clearTimeout(pollTimer);
  if (Date.now() >= Date.parse(expiresAt)) {
    commandControl.setCommand("");
    status.textContent = "The link code expired. Generate a new one when you are ready.";
    button.disabled = false;
    return;
  }
  try {
    const payload = await request(`${API}/link`, {
      method: "POST",
      body: JSON.stringify({ action: "POLL", requestId })
    });
    if (["LINKED", "ALREADY_LINKED_TO_YOU"].includes(payload.status)) {
      await render();
      return;
    }
    if (payload.status === "WAITING_FOR_MINECRAFT") {
      pollTimer = setTimeout(() => pollLink(requestId, expiresAt, status, button, commandControl), 1800);
      return;
    }
    commandControl.setCommand("");
    status.textContent = "The link code is no longer active.";
    button.disabled = false;
  } catch (error) {
    if (error.status === 410) {
      commandControl.setCommand("");
      status.textContent = "The link code expired. Generate a new one when you are ready.";
      button.disabled = false;
      return;
    }
    status.textContent = "Waiting for the server…";
    pollTimer = setTimeout(() => pollLink(requestId, expiresAt, status, button, commandControl), 3000);
  }
}

async function startLink(button, commandControl, status) {
  try {
    button.disabled = true;
    commandControl.setCommand("");
    status.textContent = "Generating a link code…";
    const payload = await request(`${API}/link`, {
      method: "POST",
      body: JSON.stringify({ action: "START" })
    });
    commandControl.setCommand(payload.command || `/competitionlink ${payload.code}`);
    status.textContent = "Run the full command in-game on the Minecraft account you want to add. This page updates automatically; there is no extra Discord step.";
    await pollLink(payload.requestId, payload.expiresAt, status, button, commandControl);
  } catch (error) {
    commandControl.setCommand("");
    status.textContent = "Account linking is unavailable right now.";
    button.disabled = false;
  }
}

function accountRow(account) {
  const row = element("li", "account-link-row");
  const copy = element("div");
  copy.append(element("strong", "", account.name), element("span", "", account.uuid));
  const button = element("button", "account-text-button", "Unlink");
  button.type = "button";
  button.addEventListener("click", () => unlink(account, button));
  row.append(copy, button);
  return row;
}

const CLAIM_ERROR_RULES = [
  [error=>error.code === "turnstile_required","Complete the verification and try again."],
  [error=>error.code === "PUNISHMENT_CODE_INVALID" || error.status === 404,"That punishment code and username could not be verified."],
  [error=>error.code === "PUNISHMENT_ALREADY_BOUND" || error.status === 409,"That punishment is already bound to another website account."],
  [error=>error.code === "PUNISHMENT_INELIGIBLE" || error.status === 422,"That punishment is not currently eligible for an appeal."],
  [error=>error.status === 429,"Too many attempts were made. Wait a few minutes and try again."],
  [error=>error.status === 503,"The punishment service is unavailable right now."]
];
function punishmentClaimError(error) {
  return CLAIM_ERROR_RULES.find(([matches])=>matches(error))?.[1] ?? "That punishment code could not be verified right now.";
}

async function configureClaimTurnstile(container, button, status) {
  const configuration = await request("/api/appeals/turnstile");
  const turnstile = await loadTurnstile();
  let token = "";
  const widgetId = turnstile.render(container, {
    sitekey: configuration.siteKey,
    action: configuration.action,
    theme: "auto",
    callback(value) {
      token = value;
      button.disabled = false;
    },
    "expired-callback"() {
      token = "";
      button.disabled = true;
    },
    "error-callback"() {
      token = "";
      button.disabled = true;
      status.textContent = "Verification could not be loaded. Try refreshing the page.";
    }
  });
  return {
    token: () => token,
    reset() {
      token = "";
      button.disabled = true;
      turnstile.reset(widgetId);
    }
  };
}

function punishmentClaimSection(session) {
  const section = element("section", "account-linker");
  section.append(
    element("h3", "", "Bind a punishment code"),
    element("p", "", "If a punishment message gave you an appeal code, bind it to this website account before submitting an appeal.")
  );

  const accounts = Array.isArray(session.linkedMinecraftAccounts) ? session.linkedMinecraftAccounts : [];
  if (!accounts.length) {
    section.append(element("p", "account-link-status", "Link the punished Minecraft account first, then enter its punishment code here."));
    return section;
  }

  const form = element("form", "account-punishment-claim");
  const accountLabel = element("label");
  accountLabel.append(element("span", "", "Minecraft account"));
  const accountSelect = document.createElement("select");
  for (const account of accounts) accountSelect.append(new Option(account.name, account.uuid));
  accountLabel.append(accountSelect);

  const codeLabel = element("label");
  codeLabel.append(element("span", "", "Punishment code"));
  const code = document.createElement("input");
  code.type = "text";
  code.name = "punishmentCode";
  code.required = true;
  code.autocomplete = "off";
  code.autocapitalize = "characters";
  code.spellcheck = false;
  code.maxLength = 32;
  code.placeholder = "Enter the code from your punishment message";
  codeLabel.append(code);

  const challenge = element("div", "account-turnstile");
  const button = element("button", "btn", "Bind punishment");
  button.type = "submit";
  button.disabled = true;
  const status = element("p", "account-link-status", "Loading verification…");
  status.setAttribute("role", "status");
  let verification = null;

  form.append(accountLabel, codeLabel, challenge, button, status);
  configureClaimTurnstile(challenge, button, status)
    .then((value) => {
      verification = value;
      status.textContent = "Complete the verification, then bind your punishment code.";
    })
    .catch(() => {
      status.textContent = "Punishment-code verification is unavailable right now.";
      button.disabled = true;
    });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const selected = accounts.find((account) => account.uuid === accountSelect.value);
    const turnstileToken = verification?.token() || "";
    if (!selected) {
      status.textContent = "Choose a linked Minecraft account.";
      return;
    }
    if (!turnstileToken) {
      status.textContent = "Complete the verification before binding the punishment.";
      return;
    }
    button.disabled = true;
    accountSelect.disabled = true;
    code.disabled = true;
    status.textContent = "Verifying punishment code…";
    try {
      await request("/api/appeals/claim", {
        method: "POST",
        body: JSON.stringify({ punishmentCode: code.value, username: selected.name, turnstileToken })
      });
      code.value = "";
      status.replaceChildren(
        document.createTextNode("Punishment verified and bound. "),
        Object.assign(element("a", "", "Open appeals"), { href: "/appeal.html#new" })
      );
    } catch (error) {
      status.textContent = punishmentClaimError(error);
    } finally {
      accountSelect.disabled = false;
      code.disabled = false;
      verification?.reset();
    }
  });
  section.append(form);
  return section;
}

function signedOut() {
  root.replaceChildren();
  const section = element("div", "account-signed-out");
  section.append(
    element("p", "card-kicker", "Your account"),
    element("h2", "", "Sign in with Discord"),
    element("p", "", "Sign in to view or change your linked Minecraft accounts.")
  );
  const link = element("a", "btn", "Sign in");
  link.href = signInHref();
  section.append(link);
  root.append(section);
}

function signedIn(session) {
  root.replaceChildren();
  const header = element("header", "account-session-header");
  const identity = element("div");
  identity.append(
    element("p", "card-kicker", "Signed in with Discord"),
    element("h2", "", discordName(session)),
    element("p", "", `@${session.discord.username}`)
  );
  const signOutButton = element("button", "btn ghost", "Sign out");
  signOutButton.type = "button";
  signOutButton.addEventListener("click", () => signOut(signOutButton));
  const controls=element('div','account-session-actions');
  const allDevicesButton=element('button',signOutButton.className,'Sign out all devices');
  allDevicesButton.type='button';allDevicesButton.addEventListener('click',()=>signOut(allDevicesButton,true));
  controls.append(signOutButton,allDevicesButton);header.append(identity,controls);

  const links = element("section", "account-links");
  links.append(element("h3", "", "Linked Minecraft accounts"));
  const list = element("ul", "account-link-list");
  if (session.networkAccountsUnavailable) {
    list.append(element("li", "account-link-empty", "Minecraft account information is temporarily unavailable."));
  } else if (session.linkedMinecraftAccounts?.length) {
    list.append(...session.linkedMinecraftAccounts.map(accountRow));
  } else {
    list.append(element("li", "account-link-empty", "No Minecraft accounts are linked."));
  }
  links.append(list);

  const linker = element("section", "account-linker");
  linker.append(element("h3", "", "Link another account"));
  const copy = element("p", "", "Generate a code when you are ready to finish the link in-game.");
  const button = element("button", "btn", "Generate link code");
  button.type = "button";
  if (session.networkAccountsUnavailable || session.networkAccountsPending) {
    button.disabled = true;
    copy.textContent = "Minecraft account linking is temporarily unavailable. Please try again later.";
  }
  const command = element("button", "account-link-command account-link-copy");
  command.type = "button";
  command.append(element("code"), element("span", "", "Copy command"));
  const copyFeedback = element("p", "account-link-copy-feedback");
  copyFeedback.setAttribute("role", "status");
  const commandControl = bindLinkCommand(command, copyFeedback);
  const status = element("p", "account-link-status");
  status.setAttribute("role", "status");
  button.addEventListener("click", () => {
    void startLink(button, commandControl, status);
  });
  linker.append(copy, button, command, copyFeedback, status);

  root.append(header, links, linker);  if (session.linkedPunishmentAppeals) {    for (const [id, title] of [["account-active-punishments", "Active punishments"], ["account-expired-punishments", "Expired punishments"]]) {      const panel = element("section", "account-links");      panel.id = id;      panel.append(element("h3", "", title));      root.append(panel);    }    window.dispatchEvent(new Event("enthusia:account-rendered"));  } else root.append(punishmentClaimSection(session));
}

async function render() {
  if (pollTimer) clearTimeout(pollTimer);
  try {
    const session = await request(`${API}/session?view=account`);
    if(document.body.hasAttribute("data-exact-account")) renderExactAccount(root,session,{signInHref,signOut,unlink,startLink,bindLinkCommand,punishmentClaimSection});
    else if (session.authenticated) signedIn(session);
    else signedOut();
  } catch (error) {
    showAccountLoadError();
  }
}

render().catch(showAccountLoadError);
