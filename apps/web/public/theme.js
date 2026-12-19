// Apply the saved or system theme before first paint. A file rather than an inline script,
// because the page's Content-Security-Policy runs no inline script (public/_headers).
try {
  var t = localStorage.getItem("apv:theme");
  if (t !== "light" && t !== "dark") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
} catch (e) {}
