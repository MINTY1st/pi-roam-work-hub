// The hub beside a session's chat, on stand-ins: who gets the pane, and what it shows and does there.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { WorkHubSidePane } from "../src/web/side-pane-route.ts";
import { aHub, aProject, askedForHub, closed, opened, SidePaneAlone, SideParts, shows } from "./web-kit.tsx";

afterEach(closed);

const SOON = { timeout: 5000 };
const searchHub = aHub({ projects: [aProject()] });
/** The hub's entries beside a chat, as the page's "+" menu finds them. */
const offered = () => document.querySelector("[data-side-parts]")?.textContent;

it("T148 only an owner's session offers the hub beside its chat", async () => {
	const beside = `${WorkHubSidePane.part} beside menu one commands`;
	await opened(searchHub, { node: <SideParts /> });
	await waitFor(() => assert.equal(offered(), beside), SOON);
	await closed();
	const other = await opened(searchHub, { owner: false, node: <SideParts /> });
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(offered(), "");
	assert.equal(askedForHub(other), false);
});

it("T148 the pane itself shows anyone else that it is not available, and asks for nothing", async () => {
	const other = await opened(searchHub, { owner: false, address: "/", node: <SidePaneAlone /> });
	await waitFor(() => assert.match(document.body.textContent ?? "", /not available/i), SOON);
	assert.equal(shows("Search revamp"), false);
	assert.equal(askedForHub(other), false);
});
