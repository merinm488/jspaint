import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// Import Holm's standalone ESM handler without changing the package type of JS Paint.
const source = await readFile(new URL("../api/main.js", import.meta.url));
const { default: api } = await import(`data:text/javascript;base64,${source.toString("base64")}`);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQImWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64");
const createLibrary = () => ({ rows: [], blobs: new Map() });

function harness() {
	const libraries = new Map();
	const calls = [];
	return {
		libraries, calls,
		request(path, member, init) {
			const auth = {
				getMember: () => member && { name: member, picture: "/avatar.png" },
				getLoginURL: resume => `/auth/login?redirect=${encodeURIComponent(resume)}`,
				getAccountURL: resume => `/auth/account?redirect=${encodeURIComponent(resume)}`,
				getLogoutURL: () => "/auth/logout",
			};
			const app = { get member() {
				assert.ok(member, "storage must not be accessed without authentication");
				if (!libraries.has(member)) libraries.set(member, createLibrary());
				const { rows, blobs } = libraries.get(member);
				return {
					ds: {
						insert: (collection, row) => { assert.equal(collection, "drawings"); rows.push(row); },
						find: (collection, query, options) => {
							calls.push({ collection, query, options });
							// The live node returns a plain array, not a pagination object.
							return rows.slice().reverse().slice(0, options.limit);
						},
						findOne: (collection, { key }) => { assert.equal(collection, "drawings"); return rows.find(row => row.key === key); },
					},
					s3: {
						put: (key, data) => blobs.set(key, { data }),
						get: key => blobs.get(key),
						delete: key => blobs.delete(key),
					},
				};
			} };
			return api.fetch(new Request(`https://paint.example${path}`, init), { holm: { auth, app, web: { fetch: () => new Response("editor") } } });
		},
	};
}

const drawings = "/api/drawings";
const item = id => `${drawings}/${id}`;
const upload = (body = png, type = "image/png") => ({ method: "POST", headers: { "Content-Type": type }, body });

test("root, legacy redirects and signed-out storage routes", async () => {
	const { request, libraries } = harness();
	assert.equal(await (await request("/")).text(), "editor");
	for (const path of ["/server", "/server.html"]) {
		const response = await request(path);
		assert.equal(response.status, 302);
		assert.equal(response.headers.get("Location"), "/");
	}
	const me = await request("/api/me?resume=%23local%3Aabc");
	assert.equal(me.status, 401);
	assert.equal((await me.json()).loginURL, "/auth/login?redirect=%2F%23local%3Aabc");
	for (const [path, init] of [[drawings], [item("0".repeat(36))], [`${drawings}?name=Test`, upload()]]) {
		assert.equal((await request(path, null, init)).status, 401);
	}
	assert.equal(libraries.size, 0);
});

test("server saves create independent PNG snapshots and use member storage", async () => {
	const { request } = harness();
	const ids = [];
	for (let i = 0; i < 2; ++i) {
		const response = await request(`${drawings}?name=Test.png`, "A", upload());
		assert.equal(response.status, 201);
		ids.push((await response.json()).id);
	}
	assert.notEqual(...ids);
	const list = await request(drawings, "A");
	assert.deepEqual(await list.json(), { drawings: ids.slice().reverse().map(id => ({ id, name: "Test.png", size: png.length })) });
	const own = await request(item(ids[0]), "A");
	assert.equal(own.status, 200);
	assert.equal(own.headers.get("Content-Type"), "image/png");
	assert.equal(own.headers.get("Cache-Control"), "private, no-store");
	assert.deepEqual(Buffer.from(await own.arrayBuffer()), png);
	assert.deepEqual(await (await request(drawings, "B")).json(), { drawings: [] });
	const other = await request(item(ids[0]), "B");
	assert.equal(other.status, 404);
	assert.deepEqual(await other.json(), { error: "drawing_not_found" });
});

test("drawing list uses the bounded array response", async () => {
	const { request, libraries, calls } = harness();
	const library = createLibrary();
	library.rows = Array.from({ length: 101 }, (_, i) => ({ key: String(i), name: `${i}.png`, size: png.length }));
	libraries.set("A", library);
	const response = await request(drawings, "A");
	assert.equal(response.status, 200);
	const { drawings: rows } = await response.json();
	assert.deepEqual(rows.map(row => row.id), Array.from({ length: 100 }, (_, i) => String(100 - i)));
	assert.deepEqual(calls, [{ collection: "drawings", query: {}, options: { limit: 100, order: "desc" } }]);
});

test("invalid and oversized uploads do not write snapshots", async () => {
	const { request, libraries } = harness();
	for (const [path, init, status] of [
		[drawings, upload(), 400],
		[`${drawings}?name=Test`, upload(png, "image/jpeg"), 415],
		[`${drawings}?name=Test`, upload(Buffer.from("not a PNG")), 400],
		[`${drawings}?name=Test`, upload(Buffer.alloc(1_000_001)), 413],
	]) {
		assert.equal((await request(path, "A", init)).status, status);
	}
	assert.equal(libraries.get("A").rows.length, 0);
	assert.equal(libraries.get("A").blobs.size, 0);
});
