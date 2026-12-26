import { smallestDetectableEffect, type SensitivityRequest } from "./sensitivity.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

$("addr").textContent = new URL("./methods_critic", document.baseURI).href;

const form = $<HTMLFormElement>("sensitivity");
const design = $<HTMLSelectElement>("design");
const n1 = $<HTMLInputElement>("n1");
const n2 = $<HTMLInputElement>("n2");
const twoGroups = () => design.value === "independent";

function showFields(): void {
  $("n2-field").hidden = !twoGroups();
  // Disabled as well as hidden: a hidden field with a value out of range would block the form without a word.
  n2.disabled = !twoGroups();
  $("n1-label").textContent = twoGroups() ? "People in group 1" : design.value === "paired" ? "Pairs of measurements" : "People";
}

function compute(): void {
  const answer = smallestDetectableEffect({
    design: design.value as SensitivityRequest["design"],
    n1: n1.valueAsNumber,
    ...(twoGroups() ? { n2: n2.valueAsNumber } : {}),
  });
  // The number as the sentence rounds it (up, so that it does reach 80%), not a second rounding beside it.
  const d = answer.ok ? /effects of d = (\S+) or larger/.exec(answer.explanation)?.[1] : undefined;
  $("detectable-d").textContent = d ? `d ≥ ${d}` : "";
  $("detectable").textContent = answer.ok ? answer.explanation : answer.reason;
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  compute();
});
// The answer under the form is always the one for the numbers in it.
form.addEventListener("input", () => {
  showFields();
  if (form.checkValidity()) return compute();
  for (const id of ["detectable-d", "detectable"]) $(id).textContent = "";
});
showFields();
compute();

/** The reference runtime's own chat, loaded by address: it is served as copied, not bundled. */
async function mountChat(): Promise<void> {
  const base = new URL("./", document.baseURI).href;
  try {
    const { boot } = await import(/* @vite-ignore */ `${base}runtime/index.js`);
    await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: `${base}runtime/sandbox-worker.js` });
    // The runtime's message list scrolls but takes no focus, so a keyboard could not reach its end.
    document.getElementById("ns-msgs")?.setAttribute("tabindex", "0");
    $("assistant-status").textContent = "The chat runs in this browser on your own AI key, which you add under “AI model settings”.";
  } catch (err) {
    $("assistant-status").textContent = "The chat could not load. The calculator above still works.";
    console.error(err);
  }
}
void mountChat();
