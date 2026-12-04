const MAX_PNG_BYTES = 1_000_000; // Fits Holm's default 1 MiB request limit.
const COLLECTION = "drawings";
const PRIVATE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const PNG_HEADER = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];

function json(body, status = 200) {
	return Response.json(body, { status, headers: PRIVATE });
}

function isPng(buffer) {
	if (buffer.byteLength < 33) return false;
	const header = new Uint8Array(buffer, 0, PNG_HEADER.length);
	if (!PNG_HEADER.every((byte, index) => byte === header[index])) return false;
	const view = new DataView(buffer);
	const width = view.getUint32(16);
	const height = view.getUint32(20);
	return width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 16_777_216;
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const { auth, app, web } = env.holm;
		if (url.pathname === "/server" || url.pathname === "/server.html") {
			return new Response(null, { status: 302, headers: { ...PRIVATE, Location: "/" } });
		}
		const item = /^\/api\/drawings\/([0-9a-f-]{36})$/.exec(url.pathname);
		const collection = url.pathname === "/api/drawings";
		const me = url.pathname === "/api/me";
		if (!item && !collection && !me) return web.fetch(request);

		const method = request.method;
		if (method !== "GET" && !(collection && method === "POST")) {
			return new Response(null, { status: 405, headers: { ...PRIVATE, Allow: collection ? "GET, POST" : "GET" } });
		}
		const member = auth.getMember();
		// Resume only a local Paint session, never an arbitrary redirect or a collaboration URL.
		const resume = me ? url.searchParams.get("resume") : null;
		const hash = resume?.match(/^#local:[a-f0-9]{1,24}$/i)?.[0] || "";
		if (!member) return json({ error: "sign_in_required", loginURL: auth.getLoginURL(`/${hash}`) }, 401);
		if (me) {
			return json({
				name: member.name,
				picture: member.picture || null,
				accountURL: auth.getAccountURL(`/${hash}`),
				logoutURL: auth.getLogoutURL(),
			});
		}

		const { ds, s3 } = app.member;
		if (item) {
			const drawing = ds.findOne(COLLECTION, { key: item[1] });
			const blob = drawing && s3.get(`drawings/${drawing.key}.png`);
			if (!blob) return json({ error: "drawing_not_found" }, 404);
			return new Response(blob.data, { headers: { ...PRIVATE, "Content-Type": "image/png" } });
		}
		if (method === "GET") {
			// The member DS returns a plain array on the target node. Use its bounded list API.
			const drawings = ds.find(COLLECTION, {}, { limit: 100, order: "desc" });
			return json({ drawings: drawings.map(({ key, name, size }) => ({ id: key, name, size })) });
		}

		const name = (url.searchParams.get("name") || "").trim();
		if (!name || name.length > 120) return json({ error: "invalid_name" }, 400);
		if (request.headers.get("content-type") !== "image/png") return json({ error: "png_required" }, 415);
		if (Number(request.headers.get("content-length")) > MAX_PNG_BYTES) return json({ error: "png_too_large" }, 413);
		const data = await request.arrayBuffer();
		if (data.byteLength > MAX_PNG_BYTES) return json({ error: "png_too_large" }, 413);
		if (!isPng(data)) return json({ error: "invalid_png_header_or_dimensions" }, 400);

		const key = crypto.randomUUID();
		const path = `drawings/${key}.png`;
		s3.put(path, data, "image/png");
		try {
			ds.insert(COLLECTION, { key, name, size: data.byteLength });
		} catch (error) {
			try { s3.delete(path); } catch (cleanupError) { console.error("Drawing cleanup failed", cleanupError); }
			throw error;
		}
		return json({ id: key, name, size: data.byteLength }, 201);
	},
};
