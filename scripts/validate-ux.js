const fs = require("fs");
const path = require("path");

function fail(message) {
  console.error("UX validation failed: " + message);
  process.exitCode = 1;
}
function assert(condition, message) {
  if (!condition) fail(message);
}
function read(file) {
  try { return fs.readFileSync(file, "utf8"); }
  catch (error) { fail("Missing or unreadable file: " + file); return ""; }
}

const index = read("docs/index.html");
const app = read("docs/js/app.js");
const ux = read("docs/js/ux-redesign.js");
const academic = read("docs/js/program-akademik.js");
const quickInput = read("docs/js/input-cepat.js");
const css = read("docs/css/redesign.css");
const sw = read("docs/sw.js");

assert(index.includes('href="./css/redesign.css?v='), "redesign stylesheet must be loaded by index.html");
assert(index.includes('src="./js/ux-redesign.js?v='), "UX enhancement script must be loaded by index.html");
assert(fs.existsSync("docs/css/redesign.css"), "redesign.css must exist");
assert(fs.existsSync("docs/js/ux-redesign.js"), "ux-redesign.js must exist");

const localAssets = Array.from(index.matchAll(/(?:src|href)="\.\/(js|css)\/([^"]+)"/g));
localAssets.forEach(match => {
  const relative = match[2].split("?")[0];
  const target = path.join("docs", match[1], relative);
  assert(fs.existsSync(target), "index.html references missing asset: " + target);
});

[
  'id="nav-santri"',
  'id="nav-bottom-santri"',
  'id="nav-bottom-more"',
  'id="rhs-mobile-more-panel"'
].forEach(value => assert(index.includes(value), "missing navigation element: " + value));

assert(app.includes("'view-santri'"), "app navigation must register view-santri");
assert(ux.includes("function ensureStudentView()"), "student workspace view must be created");
assert(ux.includes("function renderStudentDirectory()"), "student directory renderer missing");
assert(ux.includes("function renderStudentDetail(student)"), "student profile detail renderer missing");
assert(ux.includes('window.currentUser.role==="Admin"'), "mobile more menu must be role-aware");
assert(ux.includes("function renderConnectionState()"), "backend connection-state indicator missing");
assert(ux.includes("watchAppShellVisibility()"), "mobile navigation must follow authenticated shell visibility");
assert(ux.includes('window.currentUser.role === "Admin"'), "student quick-create action must be Admin-only");
assert(css.includes(".mobile-nav { display:none!important; }"), "mobile navigation must be hidden before login");
assert(ux.includes('window.addEventListener("rhs:data-load-failed"'), "backend load failure state must be handled");

assert(quickInput.includes("const form = card.querySelector('.quick-form');"), "Quick Input form initialization must remain present");
assert(quickInput.includes("Formulir belum dapat dibuka. Tombol santri lain tetap tersedia."), "Quick Input must preserve card actions if one form fails");
assert(quickInput.includes("Tutup & Coba Ulang"), "Quick Input must offer a real retry action");
assert(quickInput.includes("formInitStage"), "Quick Input must track which initialization stage failed");
assert(quickInput.includes("const categoryWrap = form.querySelector('.fm-kat-wrap');"), "Quick Input type initializer must resolve category wrapper locally");
assert(quickInput.indexOf("const categoryWrap = form.querySelector('.fm-kat-wrap');") < quickInput.indexOf("updateQuickFormType_();"), "Quick Input category wrapper must not be initialized after the type initializer call");
assert(quickInput.includes("errorMessage"), "Quick Input must expose the safe initialization error detail");
assert(quickInput.includes("Tahap: ' + formInitStage"), "Quick Input must expose a safe initialization diagnostic");
const quickCategoryDeclaration = quickInput.indexOf("const categoryWrap = form.querySelector('.fm-kat-wrap');");
const quickTypeInitialization = quickInput.indexOf("updateQuickFormType_();");
assert(quickCategoryDeclaration >= 0 && quickTypeInitialization > quickCategoryDeclaration, "Quick Input form wrappers must be initialized before setting the form type");
assert(quickInput.includes("fragment.appendChild(card);"), "Quick Input cards must still be appended after guarded form initialization");
assert(css.includes("#view-input #list-input-cepat .btn-open-form"), "Quick Input action visibility styles missing");
assert(css.includes("#view-input #list-input-cepat .quick-form .btn-simpan"), "Quick Input submit button visibility styles missing");

assert(academic.includes('class="rhs-gradebook-table w-full text-sm"'), "Gradebook must use responsive table class");
assert(academic.includes('data-label="Santri"'), "Gradebook rows must have mobile data labels");
assert(css.includes(".rhs-gradebook-table tbody tr"), "responsive Gradebook card styles missing");
assert(css.includes("#nav-bottom-presensi,#nav-bottom-agenda,#nav-bottom-admin"), "mobile more-menu compact navigation styles missing");

assert(sw.includes("'./css/redesign.css'"), "PWA cache must include redesign stylesheet");
assert(sw.includes("'./js/ux-redesign.js'"), "PWA cache must include UX enhancement script");
assert(/CACHE_NAME\s*=\s*'rhs-app-v\d+'/.test(sw), "service worker cache version must be set");

if (process.exitCode) process.exit(process.exitCode);
console.log("UX structure validation passed.");
