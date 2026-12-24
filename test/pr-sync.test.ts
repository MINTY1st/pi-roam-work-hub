// Which pull request links the host's `gh` may be asked about, and what its answers come to.
import assert from "node:assert/strict";
import { it } from "node:test";
import { allowedHosts, normalizeGhPrView, parseGitHubPrUrl, prLinksOf } from "../src/domain/pr-sync.ts";

it("T119 a pull request's address is read, and written anew from its parts", () => {
	const parsed = {
		host: "github.com",
		owner: "example",
		repository: "search.js",
		number: 42,
		canonicalUrl: "https://github.com/example/search.js/pull/42",
	};
	assert.deepEqual(parseGitHubPrUrl(parsed.canonicalUrl), parsed);
	assert.deepEqual(parseGitHubPrUrl(`${parsed.canonicalUrl}/`), parsed);
	const other = "https://git.example.com/example/search/pull/7";
	assert.equal(parseGitHubPrUrl(other), null);
	assert.equal(parseGitHubPrUrl(other, ["git.example.com"])?.canonicalUrl, other);
});

it("T119 any other address is refused, so that nothing in it reaches a command line", () => {
	const refused = [
		"",
		"http://github.com/example/search/pull/1",
		"javascript:alert(1)",
		"https://ann:secret@github.com/example/search/pull/1",
		"https://ann@github.com/example/search/pull/1",
		"https://github.com:8443/example/search/pull/1",
		"https://github.com/example/search/pull/1?tab=files",
		"https://github.com/example/search/pull/1?",
		"https://github.com/example/search/pull/1#top",
		"https://github.com/example/search/pull/1#",
		"https://github.com/-example/search/pull/1",
		"https://github.com/example/--repo/pull/1",
		"https://github.com/example/../pull/1",
		"https://github.com/example/se..arch/pull/1",
		"https://github.com/x/../example/search/pull/1",
		"https://github.com/example/search/pull/0",
		"https://github.com/example/search/pull/-1",
		"https://github.com/example/search/pull/123456789",
		"https://github.com/example/search/pull/1/files",
		"https://github.com/example/search/issues/1",
		"https://github.com/example/%2e%2e/pull/1",
		"https://github.com.example.com/example/search/pull/1",
		"https://gist.github.com/example/search/pull/1",
		"https://git.example.com/example/search/pull/1",
	];
	for (const url of refused) assert.equal(parseGitHubPrUrl(url), null, url);
});

it("T119 a further host is taken only when it is spelled as one", () => {
	assert.deepEqual(allowedHosts(" git.example.com, ,GIT2.example.com "), ["git.example.com", "git2.example.com"]);
	assert.deepEqual(allowedHosts(undefined), []);
	assert.deepEqual(allowedHosts("localhost,-git.example.com,git.example.com/x,git.example.com:80,a..b,*"), []);
});

const view = (more: object = {}) => ({
	state: "OPEN",
	isDraft: false,
	mergeable: "MERGEABLE",
	headRefOid: "abc123",
	statusCheckRollup: [],
	...more,
});

it("T120 a pull request's state, draft and conflicts are read from what gh answers", () => {
	assert.deepEqual(normalizeGhPrView(view(), 9), {
		status: "synced",
		prState: "open",
		isDraft: false,
		ciStatus: "none",
		checksPassed: 0,
		checksFailed: 0,
		checksPending: 0,
		checksTotal: 0,
		mergeConflict: "clean",
		headSha: "abc123",
		checkedAtMs: 9,
	});
	for (const [state, prState] of [
		["OPEN", "open"],
		["CLOSED", "closed"],
		["MERGED", "merged"],
	])
		assert.equal(normalizeGhPrView(view({ state }), 9).prState, prState);
	for (const [mergeable, conflict] of [
		["MERGEABLE", "clean"],
		["CONFLICTING", "conflicting"],
		["UNKNOWN", "unknown"],
		[undefined, "unknown"],
	])
		assert.equal(normalizeGhPrView(view({ mergeable }), 9).mergeConflict, conflict);
	assert.equal(normalizeGhPrView(view({ isDraft: true }), 9).isDraft, true);
});

it("T120 the checks come to one status, and none is never a success", () => {
	const run = (conclusion: string) => ({ status: "COMPLETED", conclusion });
	const under = (status: string) => ({ status, conclusion: "" });
	const context = (state: string) => ({ state });
	const cases = [
		[undefined, "unknown", [0, 0, 0, 0]],
		["SUCCESS", "unknown", [0, 0, 0, 0]],
		[[], "none", [0, 0, 0, 0]],
		[[run("SUCCESS"), run("NEUTRAL"), run("SKIPPED"), context("SUCCESS")], "passing", [4, 0, 0, 4]],
		[[run("SUCCESS"), under("IN_PROGRESS"), context("EXPECTED")], "pending", [1, 0, 2, 3]],
		[[run("SUCCESS"), under("QUEUED"), run("TIMED_OUT")], "failing", [1, 1, 1, 3]],
		[[context("ERROR")], "failing", [0, 1, 0, 1]],
		[[run("SUCCESS"), run("SOMETHING_NEW")], "unknown", [1, 0, 0, 2]],
		[[null, "text"], "unknown", [0, 0, 0, 2]],
	] as const;
	for (const [statusCheckRollup, ciStatus, counts] of cases) {
		const shown = normalizeGhPrView(view({ statusCheckRollup }), 9);
		const { checksPassed, checksFailed, checksPending, checksTotal } = shown;
		assert.deepEqual(
			[shown.ciStatus, [checksPassed, checksFailed, checksPending, checksTotal]],
			[ciStatus, counts],
			JSON.stringify(statusCheckRollup),
		);
	}
});

it("T120 an answer that is no pull request is an error, not an empty one", () => {
	for (const raw of [null, "text", [], {}, { state: "ODD" }]) {
		const shown = normalizeGhPrView(raw, 9);
		assert.deepEqual([shown.status, shown.ciStatus, shown.prState], ["error", "unknown", undefined]);
	}
});

it("T201 a pull request's pages are named only for an address read whole", () => {
	const pull = "https://github.com/o/r/pull/12";
	const links = { number: 12, pull, files: `${pull}/files`, checks: `${pull}/checks` };
	assert.deepEqual(prLinksOf(pull), links);
	assert.deepEqual(prLinksOf(`${pull}/`), links);
	const refused = [
		"http://github.com/o/r/pull/12",
		"https://git.example.com/o/r/pull/12",
		`${pull}/files`,
		`${pull}?tab=files`,
		"https://github.com/o/../pull/12",
		"https://github.com/o/r/pull/0",
	];
	for (const address of refused) assert.equal(prLinksOf(address), null, address);
});
