// Chrome can reject a cross-document transition on the incoming page even
// though navigation succeeds. Keep that cosmetic failure out of Paint's
// global error dialog; unrelated promise rejections still reach it.
window.addEventListener("unhandledrejection", (event) => {
	const error = event.reason;
	if (error?.name === "InvalidStateError" &&
		/^Transition was aborted because of invalid state\. (ViewTransition opt-in disabled|Page already revealed)\.?$/.test(error.message)) {
		event.preventDefault();
		event.stopImmediatePropagation();
	}
});
