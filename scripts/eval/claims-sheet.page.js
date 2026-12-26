// Runs in the page that claims-sheet.mjs writes. Paper text is untrusted: it only ever becomes text nodes.
const { key, claims, papers } = JSON.parse(document.getElementById("data").textContent);
const ANSWERS = [["confirmed", "맞다"], ["false", "틀리다"], ["unclear", "판단할 수 없다"]];
const RULE = {
  differs: ["코드가 논문과 다르다", "맞다: 그 줄의 코드가 주장대로 하고, 그것이 논문이 말하는 것과 어긋난다.", "틀리다: 코드나 논문을 잘못 읽었거나, 다른 줄이나 문장이 있어 어긋나지 않는다."],
  missing: ["논문에 없는 단계다", "맞다: 코드가 그 줄에서 그 일을 하고, 논문 어디에도 그 말이 없다.", "틀리다: 코드가 그 일을 하지 않거나, 논문이 다른 말로라도 적었다."],
};
let kept = true;
let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(key) ?? "{}");
} catch {}
const state = { at: Math.max(0, claims.findIndex((c, i) => !saved[i]?.answer)), file: 0, find: "" };

const el = (tag, props = {}, ...kids) => {
  const { data, ...rest } = props;
  const e = Object.assign(document.createElement(tag), rest);
  for (const [k, v] of Object.entries(data ?? {})) e.setAttribute(k, v);
  e.append(...kids.filter((k) => k !== null));
  return e;
};
const store = (i, change) => {
  saved[i] = { ...saved[i], ...change };
  try {
    localStorage.setItem(key, JSON.stringify(saved));
  } catch {
    kept = false;
  }
};
/** "analysis.R 12-15, 20번째 줄" */
const cited = (lines) =>
  [...new Set(lines.map((l) => l.path))]
    .map((path) => {
      const n = [...new Set(lines.filter((l) => l.path === path).map((l) => l.line))].sort((a, b) => a - b);
      const runs = n.flatMap((x, i) => (n[i - 1] === x - 1 ? [] : [[x, n.slice(i).findLast((y, k) => y === x + k)]]));
      return `${path} ${runs.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(", ")}번째 줄`;
    })
    .join(", ");
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** `text` with the parts that match one of `marks` ([regex source, class]) marked. */
function marked(text, marks) {
  const out = [];
  const all = marks.filter(([m]) => m).map(([m]) => `(${m})`);
  if (!all.length) return [text];
  let from = 0;
  for (const m of text.matchAll(new RegExp(all.join("|"), "gi"))) {
    if (!m[0]) continue;
    out.push(text.slice(from, m.index), el("mark", { className: marks.filter(([x]) => x)[m.slice(1).findIndex((x) => x !== undefined)][1] }, m[0]));
    from = m.index + m[0].length;
  }
  return [...out, text.slice(from)];
}

function result() {
  return claims.map((c, i) => ({ paper: c.paper, n: c.n, type: c.type, answer: saved[i]?.answer ?? null, memo: saved[i]?.memo ?? "" }));
}

const go = (i) => {
  state.at = Math.min(claims.length - 1, Math.max(0, i));
  state.find = "";
  draw();
};

/** `keep`: the same claim again, so the reader's place in the paper and the script stays. */
function draw(keep) {
  const was = keep ? [...document.querySelectorAll("section > div")].map((d) => d.scrollTop) : [];
  const c = claims[state.at];
  const p = papers[c.paper];
  const mine = saved[state.at] ?? {};
  const [what, yes, no] = RULE[c.type];
  const done = claims.filter((_, i) => saved[i]?.answer).length;
  if (!keep) state.file = Math.max(0, p.code.findIndex((f) => f.path === c.lines[0]?.path));

  const memo = el("textarea", { value: mine.memo ?? "", placeholder: "근거로 본 문장이나 줄, 헷갈린 점(선택)", oninput: (e) => store(state.at, { memo: e.target.value }) });
  memo.setAttribute("aria-label", "메모");
  const left = el("section", {},
    el("header", {}, el("h1", {}, `주장 ${state.at + 1} / ${claims.length}`), el("span", { className: "muted" }, `판정함 ${done}`)),
    el("div", {},
      el("p", { className: "muted" }, what),
      el("p", { className: "claim" }, c.claim),
      el("p", { className: "muted" }, cited(c.lines), c.lines.some((l) => l.changed) ? " (심은 차이 때문에 모델이 본 줄과 다르다)" : ""),
      el("div", { className: "answers" }, ...ANSWERS.map(([v, label], i) => el("button", { data: { "aria-pressed": String(mine.answer === v) }, onclick: () => (store(state.at, { answer: v }), draw(true)) }, `${i + 1}  ${label}`))),
      memo,
      el("p", { className: "muted" }, yes),
      el("p", { className: "muted" }, no),
      el("p", { className: "muted" }, "판단할 수 없다: 논문과 스크립트로는 가릴 수 없다."),
      el("p", { className: "muted" }, "얼마나 중요한 차이인지는 따지지 않는다. 표, 그림, 주석, 부록은 여기에 없으므로, “맞다”를 고르기 전에 언제나 원문에서 그 부분도 본다."),
      el("p", {}, el("a", { href: `https://pmc.ncbi.nlm.nih.gov/articles/${encodeURIComponent(c.paper)}/`, target: "_blank", rel: "noreferrer noopener" }, `원문 열기 (${c.paper})`)),
      el("nav", {}, el("button", { onclick: () => go(state.at - 1) }, "← 앞"), el("button", { onclick: () => go(state.at + 1) }, "뒤 →"),
        el("button", { onclick: () => {
          const url = URL.createObjectURL(new Blob([JSON.stringify(result(), null, 1)], { type: "application/json" }));
          el("a", { href: url, download: "claims-answers.json" }).click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } }, `결과 내려받기 (${done}/${claims.length})`)),
      el("p", { className: "muted" }, `단축키: 1, 2, 3으로 판정하고 ←, →로 옮긴다. ${kept ? "판정은 이 브라우저에 저장된다." : "판정이 저장되지 않는다. 닫기 전에 결과를 내려받는다."}`),
    ));

  const quoted = c.sentences.map((s) => [s.trim().split(/\s+/).map(escaped).join("\\s+"), "own"]);
  const find = el("input", { value: state.find, placeholder: "논문에서 찾기", type: "search", oninput: (e) => {
    state.find = e.target.value;
    text.replaceChildren(...paperText());
    text.querySelector("mark.hit")?.scrollIntoView({ block: "center" });
  } });
  find.setAttribute("aria-label", "논문에서 찾기");
  const paperText = () => p.sections.flatMap((s) => [el("h3", {}, s.heading), ...s.text.split(/\n+/).map((t) => el("p", {}, ...marked(t, [...quoted, [state.find.trim().length > 1 ? escaped(state.find.trim()) : "", "hit"]])))]);
  const text = el("div", { tabIndex: 0 }, ...paperText());
  const paper = el("section", {}, el("header", {}, el("h2", {}, "논문"), find), text);

  const on = new Set(c.lines.filter((l) => l.path === p.code[state.file].path).map((l) => l.line));
  const pick = el("select", { onchange: (e) => {
    state.file = Number(e.target.value);
    draw(true);
    document.querySelector(".on")?.scrollIntoView({ block: "center" });
  } }, ...p.code.map((f, i) => el("option", { value: String(i), selected: i === state.file }, f.path)));
  pick.setAttribute("aria-label", "스크립트");
  const code = el("div", { tabIndex: 0 }, el("pre", {}, ...p.code[state.file].lines.map((l, i) => el("div", { className: on.has(i + 1) ? "on" : "" }, el("span", {}, String(i + 1)), el("code", {}, l || " ")))));
  const script = el("section", {}, el("header", {}, el("h2", {}, "스크립트"), pick), code);

  document.getElementById("app").replaceChildren(left, paper, script);
  if (keep) [left.lastElementChild, text, code].forEach((d, i) => (d.scrollTop = was[i] ?? 0));
  else {
    text.querySelector("mark.own")?.scrollIntoView({ block: "center" });
    code.querySelector(".on")?.scrollIntoView({ block: "center" });
  }
}

addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const answer = ANSWERS[Number(e.key) - 1]?.[0];
  if (answer) {
    store(state.at, { answer });
    draw(true);
  } else if (e.key === "ArrowRight") go(state.at + 1);
  else if (e.key === "ArrowLeft") go(state.at - 1);
  else return;
  e.preventDefault();
});
draw();
