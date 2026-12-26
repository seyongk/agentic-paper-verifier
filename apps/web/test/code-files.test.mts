// Attaching analysis code to a pasted paper: which files are taken, and the note for each that is not.
import { readCodeFiles, MAX_CODE_BYTES } from "../../../apps/web/src/lib/code-files.ts";

let fail = 0;
const ok = (name: string, cond: boolean, info = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${name} ${cond ? "" : info}`);
  if (!cond) fail++;
};
const file = (name: string, text: string | Uint8Array) => new File([text], name);

const a = await readCodeFiles([file("analysis.py", "a = 1\r\nb = 2\r\n"), file("models.R", "lm(y ~ x)\n"), file("notes.txt", "x"), file("R", "x"), file("x.constructor", "x"), file("x.__proto__", "x")], () => []);
ok("code files are taken by extension", JSON.stringify(a.code.map((c) => [c.path, c.language])) === JSON.stringify([["analysis.py", "python"], ["models.R", "r"]]), JSON.stringify(a.code));
ok("Windows line ends and the final newline add no line", a.code[0]!.content === "a = 1\nb = 2", JSON.stringify(a.code[0]!.content));
ok("other files are named", a.notes.length === 4 && a.notes.every((n) => /is not a code file this page reads\.$/.test(n)), JSON.stringify(a.notes));

const utf16 = new Uint8Array([0xff, 0xfe, 0x61, 0x00, 0x0a, 0x00]);
const b = await readCodeFiles([file("wide.py", utf16)], () => []);
ok("a file with NUL characters is refused", b.code.length === 0 && b.notes[0] === "wide.py is not a UTF-8 text file.", JSON.stringify(b.notes));

const cp949 = await readCodeFiles([file("분석.do", new Uint8Array([0xb0, 0xa1, 0x0a]))], () => []);
ok("a file that is not UTF-8 is named", cp949.code.length === 0 && cp949.notes[0] === "분석.do is not a UTF-8 text file.", JSON.stringify(cp949.notes));

const big = await readCodeFiles([file("big.py", "x".repeat(MAX_CODE_BYTES + 1))], () => []);
ok("a file over the limit is refused", big.code.length === 0 && big.notes[0] === "big.py is larger than 100 KB.", JSON.stringify(big.notes));

const half = "y".repeat(60_000);
const c = await readCodeFiles([file("one.py", half), file("two.py", half)], () => []);
ok("files past 100 KB in all are refused", c.code.length === 1 && /two\.py was not added: attached code is limited to 100 KB in all\./.test(c.notes[0] ?? ""), JSON.stringify(c.notes));
const d = await readCodeFiles([file("one.py", "z".repeat(90_000))], () => c.code);
ok("a same-name file replaces the old one and counts once", d.code.length === 1 && d.code[0]!.content.length === 90_000 && d.notes[0] === "one.py replaced the attached file of the same name.", JSON.stringify(d.notes));

const five = await readCodeFiles(["1", "2", "3", "4", "5", "6"].map((n) => file(`f${n}.py`, n)), () => []);
ok("at most five files", five.code.length === 5 && five.notes[0] === "f6.py was not added: at most 5 files.", JSON.stringify(five.notes));
const swap = await readCodeFiles([file("f1.py", "new")], () => five.code);
ok("a sixth file of a taken name replaces", swap.code.length === 5 && swap.code[0]!.content === "new", JSON.stringify(swap.code.map((c) => c.content)));

// Two picks in a row, or a removal while a file is read: the slower read used to put back the list it started from.
let attached = five.code.slice(0, 2);
const reading = readCodeFiles([file("late.py", "late")], () => attached);
attached = attached.filter((c) => c.path !== "f1.py");
ok("a file removed while another is read stays removed", (await reading).code.map((c) => c.path).join() === "f2.py,late.py");

console.log(fail ? `FAILURES: ${fail}` : "ALL PASS");
process.exit(fail ? 1 : 0);
