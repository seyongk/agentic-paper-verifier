// Answers a caller's runtime on the nsdeploy-actions-v1 protocol with an empty action catalog.
// It reads no storage and runs no site code, so a framing site can learn nothing from it.
const PROTOCOL = "nsdeploy-actions-v1";
const peer = window.opener || (window.parent !== window ? window.parent : null);
if (!peer) {
  document.body.textContent = "This page answers other agent sites. It shares no actions.";
} else {
  let connected = false;
  const ready = () => peer.postMessage({ protocol: PROTOCOL, type: "ready" }, "*");
  const timer = setInterval(ready, 250);
  ready();
  window.addEventListener("message", (event) => {
    if (connected || event.source !== peer || event.origin === "null") return;
    if (event.data?.protocol !== PROTOCOL || event.data?.type !== "connect" || event.ports.length !== 1) return;
    connected = true;
    clearInterval(timer);
    const port = event.ports[0];
    port.onmessage = ({ data }) => {
      const id = data?.id;
      if (!Number.isSafeInteger(id)) return;
      if (data.type === "catalog") port.postMessage({ id, ok: true, value: [] });
      else port.postMessage({ id, ok: false, error: "This site shares no actions with other sites." });
    };
  });
}
