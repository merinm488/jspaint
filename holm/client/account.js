import { showMessageBox } from "/src/msgbox.js";
import { show_error_message } from "/src/functions.js";

let mode = "checking";
export const storageMode = () => mode;

let control;
let avatar;
let initials;
let member = null;
let busy = false;

function render() {
	control.disabled = busy || mode === "checking";
	control.classList.toggle("holm-account-avatar", !!member);
	if (!member) {
		control.textContent = mode === "checking" ? "Checking storage…" : "Sign in";
		control.removeAttribute("aria-label");
		control.title = "Sign in to use your private drawing library";
		avatar.removeAttribute("src");
		return;
	}

	const name = member.name?.trim();
	const label = name ? `Holm account: ${name}` : "Holm account";
	control.setAttribute("aria-label", label);
	control.title = label;
	initials.textContent = name?.split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase() || "?";
	const picture = member.picture || null;
	if (avatar.getAttribute("src") !== picture) {
		avatar.hidden = true;
		initials.hidden = false;
		if (picture) avatar.src = picture;
		else avatar.removeAttribute("src");
	}
	if (avatar.parentNode !== control) control.replaceChildren(initials, avatar);
}

export async function refreshAccount() {
	const url = new URL("/api/me", location.origin);
	if (location.hash.startsWith("#local:")) url.searchParams.set("resume", location.hash);
	const response = await fetch(url, { signal: AbortSignal.timeout?.(8000) });
	if (response.status !== 401 && !response.ok) throw new Error(`Server returned ${response.status}.`);
	const info = await response.json();
	member = response.ok ? info : null;
	mode = member ? "server" : "device";
	render();
	return info;
}

async function openAccount() {
	busy = true;
	render();
	try {
		const info = await refreshAccount();
		if (mode !== "server") {
			location.assign(info.loginURL);
			return;
		}

		const dialog = showMessageBox({
			title: "Holm account",
			message: `Signed in as ${info.name || "a Holm member"}.\n\nFile → Open and Save use your private library. Each save creates a new PNG snapshot.`,
			iconID: "info",
			buttons: [
				{ label: "Your Sign-Ins", value: "account" },
				{ label: "Sign out", value: "out" },
				{ label: "Close", value: "close", default: true },
			],
		});
		const choice = await dialog;
		if (choice === "account") location.assign(info.accountURL);
		if (choice === "out") {
			const result = await fetch(info.logoutURL, { method: "POST", headers: { Accept: "application/json" } });
			if (!result.ok) throw new Error(`Sign-out returned ${result.status}.`);
			member = null;
			mode = "device";
		}
	} catch (error) {
		show_error_message("Couldn't manage Holm sign-in. Try again.", error);
	} finally {
		busy = false;
		render();
	}
}

if (window === window.top) {
	const menu = window.menu_bar.element;
	const row = document.createElement("div");
	row.className = "holm-menu-row";
	control = document.createElement("button");
	control.type = "button";
	control.addEventListener("click", openAccount);
	initials = document.createElement("span");
	initials.setAttribute("aria-hidden", "true");
	avatar = document.createElement("img");
	avatar.alt = "";
	avatar.hidden = true;
	avatar.addEventListener("load", () => {
		avatar.hidden = false;
		initials.hidden = true;
	});
	avatar.addEventListener("error", () => {
		avatar.hidden = true;
		initials.hidden = false;
	});
	menu.before(row);
	row.append(menu, control);
	render();
	refreshAccount().catch(() => {
		if (mode === "checking") mode = "unavailable";
		render();
	});
}
