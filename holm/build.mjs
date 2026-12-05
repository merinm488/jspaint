import { execFileSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const here = fileURLToPath(new URL("./", import.meta.url));
const target = join(here, "web");
const tracked = execFileSync("git", ["ls-files", "-z", "--",
	"index.html", "about.html", "privacy.html", "browserconfig.xml", "manifest.webmanifest",
	"favicon.ico", "LICENSE.txt", "audio", "help", "images", "lib", "localization", "src", "styles",
], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);

function replaceOnce(path, original, replacement) {
	const source = readFileSync(path, "utf8");
	const offset = source.indexOf(original);
	if (offset === -1 || offset !== source.lastIndexOf(original)) throw new Error(`Holm integration marker changed in ${path}`);
	writeFileSync(path, source.replace(original, replacement));
}

const staged = mkdtempSync(join(here, ".web-"));
let count = 0;
try {
	for (const path of tracked) {
		// Keep generated browser translations, not the Windows resource dumps or generator.
		if (path.startsWith("localization/") && !/^localization\/[^/]+\/localizations\.js$/.test(path)) continue;
		if (path.startsWith("lib/tracky-mouse/website/") || path.startsWith("lib/tracky-mouse/desktop-app/")) continue;
		// The editor uses the head-tracking library and its logo, not the related artwork.
		if (path.startsWith("lib/tracky-mouse/images/") && path !== "lib/tracky-mouse/images/tracky-mouse-logo-512.png") continue;
		// Keep the PDF character maps, not the standalone PDF.js viewer or sample PDF.
		if (path.startsWith("lib/pdf.js/web/") && !path.startsWith("lib/pdf.js/web/cmaps/")) continue;
		if (path === "images/bubblegum/options-transparency-overwrought.svg" || /\.(psd|blend)$/.test(path)) continue;
		if (path.endsWith(".map") || path.split("/").some((part) => part.startsWith("."))) continue;
		const source = join(root, path);
		if (!lstatSync(source).isFile()) throw new Error(`Not a regular file: ${path}`);
		const destination = join(staged, path);
		mkdirSync(dirname(destination), { recursive: true });
		copyFileSync(source, destination);
		count++;
	}

	// Mark only document Open/Save As calls in the staged copy. Other hooks (palettes,
	// paste, wallpaper, and exports) still use the device implementation.
	const functions = join(staged, "src/functions.js");
	replaceOnce(functions,
		"const { file, fileHandle } = await systemHooks.showOpenFileDialog({ formats: image_formats });\n\topen_from_file(file, fileHandle);",
		'const { file, fileHandle } = await systemHooks.showOpenFileDialog({ formats: image_formats, holmPurpose: "open-drawing" });\n\tif (file) open_from_file(file, fileHandle);');
	replaceOnce(functions,
		'dialogTitle: localize("Save As"),\n\t\tformats: image_formats,\n\t\tdefaultFileName: file_name,',
		'dialogTitle: localize("Save As"),\n\t\tholmPurpose: "save-drawing",\n\t\tformats: image_formats,\n\t\tdefaultFileName: file_name,');
	// Switching to server storage must not overwrite a previously opened device file.
	replaceOnce(functions,
		String.raw`if (!save_file_handle || file_name.match(/\.(svg|pdf)$/i)) {`,
		String.raw`if (systemHooks.holmUseSaveAs?.() || !save_file_handle || file_name.match(/\.(svg|pdf)$/i)) {`);
	const index = join(staged, "index.html");
	// Let the browser fetch the editor's ordered classic scripts in parallel. Keep
	// the script tags in place: localization uses document.write while parsing.
	const html = readFileSync(index, "utf8");
	const startupScripts = [...html.matchAll(/<script src="((?:lib\/[\w./$-]+|src\/app-localization\.js))"><\/script>/g)].map(([, path]) => path);
	if (!startupScripts.includes("src/app-localization.js") || !startupScripts.includes("lib/jquery-3.4.1.min.js")) {
		throw new Error("Holm startup script markers changed");
	}
	const preloads = startupScripts.map((path) => `<link rel="preload" as="script" href="${path}">`);
	preloads.push('<link rel="modulepreload" href="src/app.js">');
	// The view-transition opt-in must be available when Chrome reveals this document.
	replaceOnce(index, "<head>", `<head>\n<style>@view-transition { navigation: auto; }</style>\n${preloads.join("\n")}\n<script src="/holm-storage/navigation.js"></script>`);
	replaceOnce(index, "</head>", '<link rel="stylesheet" href="/holm-storage/account.css">\n</head>');
	replaceOnce(index, "</body>", '<script type="module" src="/holm-storage/editor.js"></script>\n</body>');
	mkdirSync(join(staged, "holm-storage"));
	for (const file of ["editor.js", "account.js", "account.css", "navigation.js"]) copyFileSync(join(here, "client", file), join(staged, "holm-storage", file));
	count += 4;
	rmSync(target, { recursive: true, force: true });
	renameSync(staged, target);
	console.log(`Staged ${count} files in holm/web/`);
} finally {
	rmSync(staged, { recursive: true, force: true });
}
