/** A tiny stand-in for api.anthropic.com, so the AI check can be tested without a key or costs. */

import { createServer } from "node:http";

export const GOOD_KEY = "sk-ant-test-good";

/** Calls accounts with no posts and a username like "xkrtz123" fake, everyone else real. */
export const judge = (p) => (/^xkrtz/.test(p.username)
  ? { n: p.n, verdict: "bot", confidence: 95, reason: "Random username, no name, follows thousands" }
  : { n: p.n, verdict: "real", confidence: 88, reason: "Normal name and activity" });

export async function startMockAnthropic(options = {}) {
  const state = { requests: [], error: null, stop: "end_turn", answer: (people) => people.map(judge), ...options };
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    // "Don't retry" keeps the tests quick: the SDK would otherwise wait and try again.
    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json", "x-should-retry": "false" });
      res.end(JSON.stringify(body));
    };
    const fail = (status, type, message) => send(status, { type: "error", error: { type, message } });
    const body = JSON.parse(raw || "{}");
    state.requests.push({ path: req.url, headers: req.headers, body });
    if (!req.url.startsWith("/v1/messages")) return fail(404, "not_found_error", "Not found");
    if (req.headers.authorization !== `Bearer ${GOOD_KEY}`) return fail(401, "authentication_error", "invalid x-api-key");
    if (state.error) return fail(...state.error);
    const people = body.messages[0].content.split("\n").map((line) => JSON.parse(line));
    send(200, {
      id: "msg_1", type: "message", role: "assistant", model: body.model, stop_reason: state.stop, stop_sequence: null,
      content: [
        { type: "thinking", thinking: "", signature: "x" },
        { type: "text", text: JSON.stringify({ results: state.answer(people) }) },
      ],
      usage: { input_tokens: 400 + people.length * 60, output_tokens: people.length * 40 },
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
