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

function mapsDir(dest) {
  return "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(dest);
}
function mapsSearch(q) {
  return "https://www.google.com/maps/search/" + encodeURIComponent(q);
}

function card(d, dist) {
  const price = d.price ? `<span class="price">${esc(d.price)}</span>` : "";
  const distTxt = (dist != null && isFinite(dist)) ? `<span class="dist">${dist.toFixed(1)} mi</span>` : "";
  // Address block: the displayed address is ALWAYS a clickable Google Maps
  // directions link. Chains with a verified nearest address on file for the
  // searched ZIP show that address; chains without one show a "Find the
  // nearest … near <ZIP>" Maps search link instead of a fake address.
  let addrHtml = "";
  const nearZip = nearestZipFor(d);
  if (nearZip && d.nearest && d.nearest[nearZip]) {
    const na = d.nearest[nearZip];
    addrHtml = `<div class="addr">📍 <a class="dir-link" href="${mapsDir(d.business + " " + na)}" target="_blank" rel="noopener">Nearest: ${esc(na)} — Get directions</a> ${distTxt}</div>`;
  } else if (d.address && d.address !== "Participating locations · Nationwide") {
    addrHtml = `<div class="addr">📍 <a class="dir-link" href="${mapsDir(d.business + " " + d.address)}" target="_blank" rel="noopener">${esc(d.address)} — Get directions</a> ${distTxt}</div>`;
  } else if (d.kind === "franchise" && currentZip) {
    addrHtml = `<div class="addr">📍 <a class="dir-link" href="${mapsSearch(d.business + " near " + currentZip)}" target="_blank" rel="noopener">Find the nearest ${esc(d.business)} near ${esc(currentZip)} →</a></div>`;
  } else if (d.address) {
    addrHtml = `<div class="addr">📍 ${esc(d.address)} ${distTxt}</div>`;
  }
  const dealLink = d.url ? `<div class="deal-link-row"><a class="deal-link" href="${esc(d.url)}" target="_blank" rel="noopener">View deal →</a></div>` : "";
  const photo = d.image ? `<img class="photo" src="/${esc(d.image)}" alt="${esc(d.business)} — ${esc(d.title)}" loading="lazy">` : "";
  const photocap = d.image ? `<div class="photocap">Photo of the items in this offer.</div>` : "";
  return `<article class="card deal${d.image ? " has-photo" : ""}">
    ${photo}
    <div class="card-body">
    ${photocap}
    <div class="row"><strong>${esc(d.business)}</strong>${price}</div>
    <div class="title">${esc(d.title)}</div>
    ${d.priceNote ? `<div class="muted">${esc(d.priceNote)}</div>` : ""}
    <p>${esc(d.description || "")}</p>
    ${addrHtml}
    ${d.hours ? `<div class="muted">🕐 ${esc(d.hours)}</div>` : ""}
    ${d.note ? `<div class="muted">${esc(d.note)}</div>` : ""}
    ${dealLink}
    <div class="src">${esc(d.tag || "")} · Source: ${esc(d.source || "")}</div>
    </div>
  </article>`;
}

// City-area aliases for the coverage rule: a deal counts toward a ZIP's
// coverage when its business city is the searched city (or a paired
// twin-city area the ZIP actually belongs to).
const AREA_ALIASES = {
  "Chino": ["Chino", "Chino Hills"], "Chino Hills": ["Chino Hills", "Chino"],
  // Mira Loma is a Jurupa Valley neighborhood; Eastvale/Norco are its
  // immediate restaurant area (Toro is ~2.5 mi from the 91752 center).
  "Mira Loma": ["Mira Loma", "Eastvale", "Norco", "Jurupa Valley"],
  "Eastvale": ["Eastvale", "Mira Loma", "Norco", "Jurupa Valley"],
  "Norco": ["Norco", "Eastvale", "Mira Loma", "Jurupa Valley"],
  "Jurupa Valley": ["Jurupa Valley", "Mira Loma", "Eastvale", "Norco"],
  // Hollywood is a neighborhood of Los Angeles.
  "Los Angeles": ["Los Angeles", "Hollywood"], "Hollywood": ["Hollywood", "Los Angeles"]
};

// One coverage request per ZIP per session — the server dedupes the rest.
const coverageRequested = new Set();
function requestCoverage(zip) {
  if (!zip || coverageRequested.has(zip)) return;
  coverageRequested.add(zip);
  fetch("/api/request-coverage", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ zip })
  }).then(r => r.json()).then(j => {
    const el = document.getElementById("scanStatus");
    if (el && j && j.ok) el.textContent = "✓ " + zip + " is in the research queue — deals for this area are being researched and verified. Check back shortly; the chain offers below already apply near you.";
  }).catch(() => { /* panel already explains the scan state */ });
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
  const filterOK = d => (!cuisine || d.cuisine === cuisine) && (!cat || d.category === cat);

  const locals = [], chains = [];
  for (const d of DATA.deals) {
    if (!filterOK(d)) continue;
    if (d.kind === "local") {
      // Local deals show ONLY when the searched ZIP resolved to a real place
      // and the deal is actually within the chosen radius of it.
      if (!center || d.lat == null) continue;
      const dist = haversine(center.lat, center.lng, d.lat, d.lng);
      if (dist > radius) continue;
      locals.push({ d, dist });
    } else {
      // Franchise: with a verified location, it must be within radius too;
      // nationwide offers (no location) always show.
      if (d.lat == null) { chains.push({ d, dist: null }); continue; }
      if (!center) continue;
      const dist = haversine(center.lat, center.lng, d.lat, d.lng);
      if (dist > radius) continue;
      chains.push({ d, dist });
    }
  }
  locals.sort((a, b) => a.dist - b.dist);
  chains.sort((a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9));
  document.getElementById("localDeals").innerHTML =
    locals.length ? locals.map(x => card(x.d, x.dist)).join("") :
    `<div class="card muted">No verified local deals within this distance yet.</div>`;
  document.getElementById("chainDeals").innerHTML =
    chains.length ? chains.map(x => card(x.d, x.dist)).join("") :
    `<div class="card muted">No chain offers match these filters.</div>`;
  // Coverage rule (fixed Dec 21, 2026): a ZIP is covered ONLY when at least 3
  // verified local deals sit within 10 mi AND their businesses are in the
  // searched ZIP's own city area. Nearby deals from other cities may still
  // list below, but they never count as this ZIP's coverage.
  const areaCities = center ? [center.city, ...(AREA_ALIASES[center.city] || [])].filter(Boolean) : [];
  const areaDeals = center ? DATA.deals.filter(d => d.kind === "local" && d.lat != null &&
    haversine(center.lat, center.lng, d.lat, d.lng) <= 10 &&
    (!areaCities.length || areaCities.includes(d.city || ""))) : [];
  const hasLocalCoverage = areaDeals.length >= 3;
  const cs = document.getElementById("comingSoon");
  cs.hidden = hasLocalCoverage || !center;
  if (!hasLocalCoverage && center) {
    cs.querySelector("h2").textContent = "Scanning " + center.label + " now";
    requestCoverage(currentZip);
  }
  if (center) document.getElementById("areaLabel").textContent = "Showing deals near " + center.label;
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

async function setZip(zip, doRender = true) {
  currentZip = zip;
  const c = (DATA.zipCenters || {})[zip];
  if (c) {
    center = { lat: c.lat, lng: c.lng, label: c.label + " " + zip, city: (c.label || "").split(",")[0].trim(), state: (c.label || "").split(",")[1]?.trim() || "" };
  } else {
    // Resolve ANY US ZIP against the full server-side ZIP database.
    center = null;
    try {
      const r = await fetch("/api/zip?zip=" + encodeURIComponent(zip));
      if (r.ok) {
        const j = await r.json();
        if (j.found) center = { lat: j.lat, lng: j.lng, label: j.city + ", " + j.state + " " + zip, city: j.city, state: j.state };
      }
    } catch { /* offline: center stays null, locals stay hidden */ }
    if (!center) {
      document.getElementById("areaLabel").textContent = "ZIP " + zip + " not found — check the number and try again.";
      // still render: no locals without a resolved center, chains nationwide only
      const cs = document.getElementById("comingSoon");
      if (DATA) { /* render() below shows the empty-local state */ }
    }
  }
  if (doRender) render();
}

document.getElementById("locateBtn").addEventListener("click", () => {
  const label = document.getElementById("areaLabel");
  if (!navigator.geolocation) { label.textContent = "Location isn't available on this device — type your ZIP instead."; return; }
  label.textContent = "Finding your location…";
  navigator.geolocation.getCurrentPosition(async pos => {
    try {
      const r = await fetch("/api/nearest-zip?lat=" + pos.coords.latitude + "&lng=" + pos.coords.longitude);
      const j = await r.json();
      if (j.found) {
        document.getElementById("zipInput").value = j.zip;
        await setZip(j.zip);
      } else label.textContent = "Couldn't match your location to a ZIP — type it instead.";
    } catch { label.textContent = "Couldn't match your location to a ZIP — type it instead."; }
  }, () => { label.textContent = "Location permission wasn't given — type your ZIP instead."; });
});

document.getElementById("searchForm").addEventListener("submit", async e => {
  e.preventDefault();
  const zip = document.getElementById("zipInput").value.trim();
  if (!/^\d{5}$/.test(zip)) { document.getElementById("areaLabel").textContent = "Please enter a 5-digit ZIP."; return; }
  document.getElementById("areaLabel").textContent = "Finding deals near " + zip + "…";
  await setZip(zip);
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
