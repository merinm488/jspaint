import { save_as_prompt, show_error_message } from "/src/functions.js";
import { showMessageBox } from "/src/msgbox.js";

import { storageMode, refreshAccount } from "./account.js";

const PNG = "image/png";
const MAX_BYTES = 1_000_000;
const defaults = window.systemHookDefaults;

async function request(path, init) {
	const response = await fetch(path, init);
	if (response.status === 401) {
		refreshAccount().catch(() => {});
		throw new Error("Use Sign in beside the menu bar, then try again. Your canvas has not changed.");
	}
	if (response.status === 413) throw new Error("This drawing is too large to save on the server (1 MB maximum). Reduce its size or sign out to save it to your device.");
	if (!response.ok) throw new Error(`Server returned ${response.status}.`);
	return response;
}

async function pickDrawing() {
	const { drawings } = await (await request("/api/drawings")).json();
	if (!drawings.length) {
		await showMessageBox({ title: "Open", message: "No drawings saved on this server yet.", iconID: "info" });
		return;
	}
	// Use an in-dialog dropdown instead of opening the browser's native select popup.
	let drawing = drawings[0];
	const picker = document.createElement("details");
	const summary = document.createElement("summary");
	summary.style.cssText = "cursor: pointer; padding: 4px; overflow-wrap: anywhere;";
	summary.textContent = drawing.name;
	summary.setAttribute("aria-label", `Saved drawings: ${drawing.name}`);
	const options = document.createElement("div");
	options.setAttribute("role", "group");
	options.setAttribute("aria-label", "Saved drawings");
	options.style.cssText = "max-height: min(12em, 30vh); overflow: auto; overscroll-behavior: contain; padding: 2px;";
	const choices = drawings.map((entry) => {
		const button = document.createElement("button");
		button.type = "button";
		button.style.cssText = "display: block; width: 100%; height: auto; min-width: 0; text-align: start; white-space: normal; overflow-wrap: anywhere;";
		button.textContent = entry.name;
		button.addEventListener("click", () => {
			drawing = entry;
			summary.textContent = entry.name;
			summary.setAttribute("aria-label", `Saved drawings: ${entry.name}`);
			picker.open = false;
			summary.focus();
		});
		return button;
	});
	options.append(...choices);
	picker.append(summary, options);
	picker.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && picker.open) {
			event.preventDefault();
			event.stopPropagation();
			picker.open = false;
			summary.focus();
		} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			event.stopPropagation();
			picker.open = true;
			const step = event.key === "ArrowDown" ? 1 : -1;
			const index = choices.indexOf(document.activeElement);
			choices[index === -1 ? drawings.indexOf(drawing) : Math.max(0, Math.min(choices.length - 1, index + step))].focus();
		}
	});
	const dialog = showMessageBox({
		title: "Open",
		message: "Choose a saved drawing:",
		iconID: "info",
		buttons: [
			{ label: "Open", value: "open", default: true },
			{ label: "Cancel", value: "cancel" },
		],
	});
	dialog.$message.append(picker);
	if (await dialog !== "open") return;
	const blob = await (await request(`/api/drawings/${encodeURIComponent(drawing.id)}`)).blob();
	return { file: new File([blob], drawing.name, { type: PNG }), fileHandle: null };
}

function requireServerMode() {
	if (storageMode() === "checking") throw new Error("Checking your storage. Try again in a moment.");
	if (storageMode() !== "server") throw new Error("Couldn’t check your storage. Use Sign in beside the menu bar to retry.");
}

async function openDrawing(options) {
	if (options.holmPurpose !== "open-drawing" || storageMode() === "device") return defaults.showOpenFileDialog(options);
	try {
		requireServerMode();
		return await pickDrawing() || {};
	} catch (error) {
		show_error_message("Couldn't open a drawing from the server.", error);
		return {};
	}
}

async function saveDrawing(options) {
	if (options.holmPurpose !== "save-drawing" || storageMode() === "device") return defaults.showSaveFileDialog(options);
	try {
		requireServerMode();
		await request("/api/me");
		const { newFileName } = await save_as_prompt({
			...options,
			formats: options.formats.filter((format) => format.formatID === PNG),
			defaultFileFormatID: PNG,
		});
		const blob = await options.getBlob(PNG);
		if (blob.size > MAX_BYTES) throw new Error("This drawing is too large to save on the server (1 MB maximum).");
		const url = new URL("/api/drawings", location.origin);
		url.searchParams.set("name", newFileName);
		await request(url, { method: "POST", headers: { "Content-Type": PNG }, body: blob });
		options.savedCallbackUnreliable?.({ newFileName, newFileFormatID: PNG, newFileHandle: null, newBlob: blob });
	} catch (error) {
		show_error_message("Couldn't save the drawing to the server.", error);
	}
}

if (window === window.top) {
	window.systemHooks.holmUseSaveAs = () => storageMode() !== "device";
	window.systemHooks.showOpenFileDialog = openDrawing;
	window.systemHooks.showSaveFileDialog = saveDrawing;
}
