import { Engine } from "../runtime/engine.js";
import { TraceBus } from "../runtime/trace.js";
import { installScriptedModel, reportedTest } from "./scripted-model.js";

const $ = (id) => document.getElementById(id);
const here = new URL("./", location.href).href.replace(/\/$/, "");
// The manifest's mock router address. No server is there: this page answers it.
installScriptedModel("https://apv-methods-critic.pages.dev/caller/scripted-model/v1");
$("origin").textContent = location.origin;

let declined = false;
/** What the verifier's own tool said this time; only that text is credited to its site. */
let verified = null;

function step(title, detail) {
  const li = document.createElement("li");
  li.textContent = title;
  if (detail) {
    const small = document.createElement("small");
    small.textContent = detail;
    li.append(small);
  }
  $("steps").append(li);
}

/** Asks the visitor before the runtime contacts the other site; closing the dialog declines. */
function askConsent(info) {
  const dialog = $("consent");
  $("peer").textContent = info.peerOrigin;
  $("request").textContent = info.requestText;
  dialog.returnValue = "decline";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const decision = dialog.returnValue === "allow" ? "allow" : "decline";
      declined = decision === "decline";
      step(decision === "allow" ? `You allowed the call to ${info.peerOrigin}` : `You declined the call to ${info.peerOrigin}`);
      resolve(decision);
    }, { once: true });
  });
}

/** The runtime's own trace events that show the other site's work. */
function follow(event) {
  const e = event.detail;
  if (e.kind === "remote_fetch" && e.phase === "end" && e.fetchedUrls) step(`Loaded the network ${e.network} from ${e.peerOrigin}`, Object.values(e.fetchedUrls).filter(Boolean).map((u) => new URL(u).href).join("\n"));
  if (e.kind === "tool_call" && e.toolKind === "coded (sandbox)" && e.phase === "end") {
    if (e.status === "ok") verified = e.result?.explanation ?? null;
    if (e.status === "ok") step(`Ran its ${e.tool} in a sandboxed worker here`, `${JSON.stringify(e.args)} → ${JSON.stringify(e.result)}`);
    else step(`Its ${e.tool} failed`, e.error);
  }
}

$("ask").addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = $("result").value.trim();
  declined = false;
  verified = null;
  $("from").textContent = "Answer";
  $("steps").replaceChildren();
  $("steps-box").hidden = true;
  $("answer").classList.remove("failed");
  $("answer").hidden = false;
  if (!reportedTest(text)) {
    $("text").textContent = "Enter one result in this form: t(58) = 2.10, p = .02. F, r and χ² work too.";
    return;
  }
  $("text").textContent = "Asking…";
  $("send").disabled = true;
  $("steps-box").hidden = false;
  try {
    const trace = new TraceBus();
    trace.addEventListener("event", follow);
    const engine = new Engine({ originUrl: here, trace, sandboxWorkerUrl: new URL("../runtime/sandbox-worker.js", location.href).href });
    engine.onConsent = askConsent;
    const { text: answer } = await engine.runTurn(text);
    engine.sandbox.dispose();
    if (verified && answer === verified) $("from").textContent = "Answer from agentic-paper-verifier.pages.dev";
    $("text").textContent = declined ? "You declined, so nothing was sent and this page cannot check the result by itself." : answer;
  } catch (error) {
    $("answer").classList.add("failed");
    $("text").textContent = `The call did not finish: ${error instanceof Error ? error.message : error}`;
  } finally {
    $("send").disabled = false;
  }
});
for (const b of document.querySelectorAll(".example")) b.addEventListener("click", () => { $("result").value = b.textContent; $("ask").requestSubmit(); });
