# The agent loop runs in the extension, behind an Agent interface

A research agent is a loop: look at the **Run**, decide the next **Action**, carry it out, record the **Step**, repeat. We run that loop in the extension's background service worker, and the model is only asked "what next?" through `Agent.decide(run) → Action`. The reasons are prototype ones: anyone can load it unpacked and run it in 30 seconds with no account and no hosting (`MockAgent`), or with their own key (`BYOKAgent`), and all run state stays local, where it is easy to inspect and recover. Because the client drives every turn, each step is a plain request and response, so no two-way channel is needed.

## Considered Options

- **Loop on a server, extension as tool executor** (the usual shape of a vendor-hosted research agent). The server needs a two-way channel (WebSocket) to ask the client to act. This is the right shape for a product where the vendor pays for the model: the key and prompts can't ship in the browser, and rate limiting, abuse control and model choice must be central. Rejected for the prototype only because it adds hosting, auth and cost without changing what the prototype demonstrates.

## Consequences

Three questions are kept separate: where runs are stored, who holds the model key, and where the loop runs. For a production product all three move to the server. The `Agent` interface is the seam: a `RemoteAgent` over a WebSocket (with a ~20s keepalive, Chrome 116+) would replace the local Agents without changing the UI or the run state machine.
