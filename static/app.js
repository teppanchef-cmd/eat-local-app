let DATA = null;
let center = null; // {lat,lng,label}

function haversine(a, b, c, d) {
  const R = 3958.8, rad = Math.PI / 180;
  const dLat = (c - a) * rad, dLng = (d - b) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function card(d, dist) {
  const price = d.price ? `<span class="price">${esc(d.price)}</span>` : "";
  const distTxt = (dist != null && isFinite(dist)) ? `<span class="dist">${dist.toFixed(1)} mi</span>` : "";
  let addr = d.address || "";
  if (d.nearest) {
    const nearZip = nearestZipFor(d);
    if (nearZip) addr = "Nearest: " + d.nearest[nearZip];
  }
  return `<article class="card deal">
    <div class="row"><strong>${esc(d.business)}</strong>${price}</div>
    <div class="title">${esc(d.title)}</div>
    ${d.priceNote ? `<div class="muted">${esc(d.priceNote)}</div>` : ""}
    <p>${esc(d.description || "")}</p>
    ${addr ? `<div class="addr">📍 ${esc(addr)} ${distTxt}</div>` : ""}
    ${d.hours ? `<div class="muted">🕐 ${esc(d.hours)}</div>` : ""}
    ${d.note ? `<div class="muted">${esc(d.note)}</div>` : ""}
    <div class="src">${esc(d.tag || "")} · Source: ${esc(d.source || "")}</div>
  </article>`;
}

// nearest addresses on file are keyed by a coverage ZIP; show one only when
// the searched ZIP is that exact ZIP (the address was verified for it).
let currentZip = "";
function nearestZipFor(d) {
  if (d.nearest && d.nearest[currentZip]) return currentZip;
  return null;
}

function render() {
  if (!DATA) return;
  const cuisine = document.getElementById("cuisineFilter").value;
  const cat = document.getElementById("catFilter").value;
  const radius = parseFloat(document.getElementById("radiusFilter").value);
  const matches = (d, dist) =>
    (!cuisine || d.cuisine === cuisine) &&
    (!cat || d.category === cat) &&
    (dist == null || dist <= radius);

  const locals = [], chains = [];
  for (const d of DATA.deals) {
    let dist = null;
    if (center && d.lat != null) dist = haversine(center.lat, center.lng, d.lat, d.lng);
    if (d.kind === "franchise" && d.lat == null) dist = null; // nationwide: always show
    if (!matches(d, dist)) continue;
    (d.kind === "local" ? locals : chains).push({ d, dist });
  }
  locals.sort((a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9));
  document.getElementById("localDeals").innerHTML =
    locals.length ? locals.map(x => card(x.d, x.dist)).join("") :
    `<div class="card muted">No verified local deals within this distance yet.</div>`;
  document.getElementById("chainDeals").innerHTML =
    chains.length ? chains.map(x => card(x.d, x.dist)).join("") :
    `<div class="card muted">No chain offers match these filters.</div>`;
  const hasLocalCoverage = center && DATA.deals.some(d => d.kind === "local" && d.lat != null &&
    haversine(center.lat, center.lng, d.lat, d.lng) <= 15);
  document.getElementById("comingSoon").hidden = !(center && !hasLocalCoverage);
  document.getElementById("areaLabel").textContent = center ? ("Showing deals near " + center.label) : "";
}

async function init() {
  const r = await fetch("/deals.json");
  DATA = await r.json();
  const cuisines = [...new Set(DATA.deals.map(d => d.cuisine).filter(Boolean))].sort();
  const sel = document.getElementById("cuisineFilter");
  cuisines.forEach(c => { const o = document.createElement("option"); o.value = c; o.textContent = c; sel.appendChild(o); });

  const cfg = await (await fetch("/api/config")).json().catch(() => ({ googleEnabled: false }));
  if (!cfg.googleEnabled) {
    document.getElementById("googleBtn").classList.add("disabled");
    document.getElementById("googleNote").hidden = false;
  }
  const q = new URLSearchParams(location.search);
  if (q.get("google") === "success") showSignupMsg("You're on the list — welcome! (signed in with Google)", true);
  if (q.get("google") === "unavailable") showSignupMsg("Google sign-in is coming soon — email sign-up works today.", false);
  if (q.get("google") === "error") showSignupMsg("Google sign-in didn't finish — please try email sign-up.", false);

  // default view: Eastvale / Mira Loma coverage area
  setZip("91752", false);
  render();
}

function setZip(zip, doRender = true) {
  currentZip = zip;
  const c = DATA.zipCenters[zip];
  center = c ? { lat: c.lat, lng: c.lng, label: c.label + " " + zip } : null;
  if (!c && /^\d{5}$/.test(zip)) center = null; // unknown ZIP: national offers + coming-soon
  if (doRender) render();
}

document.getElementById("searchForm").addEventListener("submit", e => {
  e.preventDefault();
  const zip = document.getElementById("zipInput").value.trim();
  if (!/^\d{5}$/.test(zip)) { document.getElementById("areaLabel").textContent = "Please enter a 5-digit ZIP."; return; }
  setZip(zip);
});
["cuisineFilter", "radiusFilter", "catFilter"].forEach(id =>
  document.getElementById(id).addEventListener("change", render));

function showSignupMsg(text, ok) {
  const m = document.getElementById("signupMsg");
  m.textContent = text;
  m.className = "msg " + (ok ? "ok" : "err");
}

document.getElementById("signupForm").addEventListener("submit", async e => {
  e.preventDefault();
  const payload = {
    email: document.getElementById("suEmail").value.trim(),
    name: document.getElementById("suName").value.trim(),
    zip: document.getElementById("suZip").value.trim()
  };
  try {
    const r = await fetch("/api/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const j = await r.json();
    if (r.ok) { showSignupMsg("You're on the list! 🎉", true); e.target.reset(); }
    else showSignupMsg(j.error || "Something went wrong — try again.", false);
  } catch { showSignupMsg("Network error — try again.", false); }
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
init();
