const INTERESTS = [
  "Culture", "Food & Dining", "History", "Adventure", "Nature",
  "Shopping", "Art & Museums", "Nightlife", "Beaches", "Wellness",
];

const CURRENCIES = {
  USD: { rate: 1, locale: "en-US" },
  INR: { rate: 85, locale: "en-IN" },
  EUR: { rate: 0.92, locale: "de-DE" },
  GBP: { rate: 0.79, locale: "en-GB" },
  JPY: { rate: 150, locale: "ja-JP" },
  AED: { rate: 3.67, locale: "en-AE" },
  SGD: { rate: 1.34, locale: "en-SG" },
  AUD: { rate: 1.54, locale: "en-AU" },
  CAD: { rate: 1.40, locale: "en-CA" },
  THB: { rate: 34.5, locale: "th-TH" },
};

const state = {
  user: null,
  currency: localStorage.getItem("tp_currency") || "USD",
  budget: "Moderate",
  companions: "Solo",
  interests: ["Culture", "Food & Dining"],
  itinerary: null,
  savedTripId: null,
  shareToken: null,
  activeDay: 1,
  mobileView: "list",
  authMode: "login",
  pendingSaveAfterAuth: false,
  map: null,
  markers: {},
  polyline: null,
};

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", async () => {
  const currSel = document.getElementById("currency-select");
  if (currSel) currSel.value = state.currency;
  updateBudgetLabels();
  initInterests();
  initOptionGroups();
  initDurationSlider();
  initAutocomplete();
  initForms();
  await fetchCurrentUser();

  const path = window.location.pathname;
  if (path.startsWith("/share/")) {
    const token = path.replace("/share/", "").trim();
    if (token) await loadSharedTrip(token);
  }
});

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------
function showToast(title, desc = "", type = "info") {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  const colors =
    type === "error"
      ? "bg-red-50 border-red-200 text-red-900"
      : type === "success"
      ? "bg-green-50 border-green-200 text-green-900"
      : "bg-white border-gray-200 text-gray-900";
  el.className = `rounded-xl border p-3.5 shadow-lg text-sm cursor-pointer ${colors}`;
  el.innerHTML = `<div class="font-bold">${escapeHtml(title)}</div>${
    desc ? `<div class="text-xs opacity-80 mt-0.5">${escapeHtml(desc)}</div>` : ""
  }`;
  el.onclick = () => el.remove();
  container.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

function formatMoney(usdAmount, baseCurrency = "USD") {
  const num = Number(usdAmount || 0);
  const baseRate = (CURRENCIES[baseCurrency] || CURRENCIES.USD).rate;
  const target = CURRENCIES[state.currency] || CURRENCIES.USD;
  const converted = (num / baseRate) * target.rate;
  return new Intl.NumberFormat(target.locale, {
    style: "currency",
    currency: state.currency,
    maximumFractionDigits: 0,
  }).format(converted);
}

function setCurrency(code) {
  if (!CURRENCIES[code]) return;
  state.currency = code;
  localStorage.setItem("tp_currency", code);
  updateBudgetLabels();
  if (state.itinerary && !document.getElementById("view-workspace").classList.contains("hidden")) {
    renderWorkspace(!state.savedTripId && Boolean(state.shareToken));
  }
  if (!document.getElementById("view-trips").classList.contains("hidden")) {
    loadSavedTrips();
  }
}

function updateBudgetLabels() {
  const group = document.getElementById("budget-group");
  if (!group) return;
  const labels = {
    Budget: `< ${formatMoney(80)}/day`,
    Moderate: `${formatMoney(120)}–${formatMoney(250)}/day`,
    Luxury: `${formatMoney(400)}+/day`,
  };
  group.querySelectorAll("button").forEach((btn) => {
    const sub = btn.querySelector("div:last-child");
    if (sub && labels[btn.dataset.value]) {
      sub.textContent = labels[btn.dataset.value];
    }
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
function navigate(view) {
  ["planner", "workspace", "trips"].forEach((v) => {
    document.getElementById(`view-${v}`).classList.add("hidden");
    document.getElementById(`view-${v}`).classList.remove("flex");
  });
  const target = document.getElementById(`view-${view}`);
  target.classList.remove("hidden");
  if (view === "workspace") {
    target.classList.add("flex");
    setTimeout(() => state.map && state.map.invalidateSize(), 150);
  }
  if (view === "trips") loadSavedTrips();
}

function setMobileView(mode) {
  state.mobileView = mode;
  const listCol = document.getElementById("itinerary-list-col");
  const mapCol = document.getElementById("itinerary-map-col");
  const btnList = document.getElementById("toggle-list");
  const btnMap = document.getElementById("toggle-map");

  if (mode === "map") {
    listCol.classList.add("hidden", "lg:block");
    mapCol.classList.remove("hidden");
    btnMap.classList.add("bg-white", "shadow-sm", "text-gray-900");
    btnMap.classList.remove("text-gray-500");
    btnList.classList.remove("bg-white", "shadow-sm", "text-gray-900");
    btnList.classList.add("text-gray-500");
    setTimeout(() => state.map && state.map.invalidateSize(), 150);
  } else {
    listCol.classList.remove("hidden");
    mapCol.classList.add("hidden", "lg:block");
    btnList.classList.add("bg-white", "shadow-sm", "text-gray-900");
    btnList.classList.remove("text-gray-500");
    btnMap.classList.remove("bg-white", "shadow-sm", "text-gray-900");
    btnMap.classList.add("text-gray-500");
  }
}

// ---------------------------------------------------------------------------
// Planner Form Controls
// ---------------------------------------------------------------------------
function quickPick(city, country) {
  document.getElementById("input-destination").value = city;
  document.getElementById("input-country").value = country;
}

function initInterests() {
  const container = document.getElementById("interests-group");
  container.innerHTML = "";
  INTERESTS.forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    const active = state.interests.includes(item);
    btn.className = `px-3.5 py-1.5 rounded-full text-xs font-semibold border-2 transition ${
      active
        ? "border-blue-500 bg-blue-600 text-white"
        : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
    }`;
    btn.textContent = item;
    btn.onclick = () => {
      if (state.interests.includes(item)) {
        state.interests = state.interests.filter((i) => i !== item);
      } else {
        state.interests.push(item);
      }
      initInterests();
    };
    container.appendChild(btn);
  });
}

function initOptionGroups() {
  ["budget", "companions"].forEach((group) => {
    const container = document.getElementById(`${group}-group`);
    container.querySelectorAll("button").forEach((btn) => {
      btn.onclick = () => {
        state[group] = btn.dataset.value;
        container.querySelectorAll("button").forEach((b) => {
          b.classList.remove("border-blue-500", "bg-blue-50", "active");
          b.classList.add("border-gray-200");
        });
        btn.classList.add("border-blue-500", "bg-blue-50", "active");
        btn.classList.remove("border-gray-200");
      };
    });
  });
}

function initDurationSlider() {
  const slider = document.getElementById("input-duration");
  const label = document.getElementById("duration-label");
  slider.oninput = () => {
    const val = Number(slider.value);
    label.textContent = `${val} ${val === 1 ? "day" : "days"}`;
  };
}

function initAutocomplete() {
  const input = document.getElementById("input-destination");
  const countryInput = document.getElementById("input-country");
  const dropdown = document.getElementById("places-dropdown");
  let timer = null;

  const loadPlaces = async (q) => {
    try {
      const res = await fetch(`/api/places?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const places = data.places || [];
      if (places.length === 0) {
        dropdown.classList.add("hidden");
        return;
      }
      dropdown.innerHTML = places
        .map(
          (p) => `
          <button type="button" class="w-full px-4 py-2.5 text-left text-sm hover:bg-blue-50 flex items-center justify-between border-b last:border-b-0 border-gray-100">
            <span class="font-semibold text-gray-800">📍 ${escapeHtml(p.city)}</span>
            <span class="text-xs text-gray-400">${escapeHtml(p.country)}</span>
          </button>
        `
        )
        .join("");
      dropdown.querySelectorAll("button").forEach((btn, idx) => {
        btn.onmousedown = () => {
          input.value = places[idx].city;
          countryInput.value = places[idx].country || "";
          dropdown.classList.add("hidden");
        };
      });
      dropdown.classList.remove("hidden");
    } catch {
      dropdown.classList.add("hidden");
    }
  };

  input.onfocus = () => loadPlaces(input.value);
  input.onblur = () => setTimeout(() => dropdown.classList.add("hidden"), 180);
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => loadPlaces(input.value), 250);
  };
}

function initForms() {
  document.getElementById("planner-form").onsubmit = async (e) => {
    e.preventDefault();
    const destination = document.getElementById("input-destination").value.trim();
    const country = document.getElementById("input-country").value.trim();
    const duration = Number(document.getElementById("input-duration").value);
    const startDate = document.getElementById("input-start-date").value || null;

    if (!destination) return showToast("Missing destination", "Please enter a city", "error");
    if (state.interests.length === 0) return showToast("Select interests", "Pick at least one interest", "error");

    document.getElementById("loading-overlay").classList.remove("hidden");
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          destination,
          country: country || null,
          startDate,
          duration,
          budget: state.budget,
          companions: state.companions,
          interests: state.interests,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Generation failed");

      state.itinerary = data.itinerary;
      state.savedTripId = null;
      state.shareToken = null;
      state.activeDay = 1;
      renderWorkspace();
      navigate("workspace");
    } catch (err) {
      showToast("Generation Failed", err.message, "error");
    } finally {
      document.getElementById("loading-overlay").classList.add("hidden");
    }
  };

  document.getElementById("auth-form").onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById("auth-name").value.trim();
    const email = document.getElementById("auth-email").value.trim();
    const password = document.getElementById("auth-password").value;

    const endpoint = state.authMode === "register" ? "/api/auth/register" : "/api/auth/login";
    const payload = state.authMode === "register" ? { name, email, password } : { email, password };

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Server error (${res.status})`);
      
      state.user = data.user;
      renderAuthArea();
      closeAuthModal();
      showToast("Signed in", `Welcome, ${state.user.name}!`, "success");

      if (state.pendingSaveAfterAuth && state.itinerary) {
        state.pendingSaveAfterAuth = false;
        await handleSaveTrip();
      }
    } catch (err) {
      showToast("Auth Error", err.message, "error");
    }
  };
}

// ---------------------------------------------------------------------------
// Workspace & Map Rendering
// ---------------------------------------------------------------------------
function renderWorkspace(readOnly = false) {
  const it = state.itinerary;
  if (!it) return;

  const badgeColors = {
    Budget: "bg-green-100 text-green-800",
    Moderate: "bg-blue-100 text-blue-800",
    Luxury: "bg-purple-100 text-purple-800",
  };

  document.getElementById("trip-header-info").innerHTML = `
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="text-2xl font-black text-gray-900">${escapeHtml(it.destination)}${it.country ? `, ${escapeHtml(it.country)}` : ""}</h2>
      <span class="text-xs font-semibold px-2.5 py-0.5 rounded-full ${badgeColors[it.budget] || "bg-gray-100"}">${escapeHtml(it.budget)}</span>
      <span class="text-xs font-medium px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-700">${escapeHtml(it.companions)}</span>
    </div>
    <p class="text-xs text-gray-500 mt-1">${it.duration} Days • Est. Total ${formatMoney(it.totalEstimatedCost || 0, it.currency || "USD")}</p>
  `;

  const saveBtn = document.getElementById("btn-save-trip");
  const shareBtn = document.getElementById("btn-share-trip");
  if (readOnly) {
    saveBtn.classList.add("hidden");
  } else {
    saveBtn.classList.remove("hidden");
    saveBtn.textContent = state.savedTripId ? "✓ Saved" : "🔖 Save Trip";
    saveBtn.disabled = Boolean(state.savedTripId);
  }
  shareBtn.classList.toggle("hidden", !state.savedTripId && !state.shareToken);

  // Day tabs
  const tabsEl = document.getElementById("day-tabs");
  tabsEl.innerHTML = it.days
    .map(
      (d) => `
      <button type="button" onclick="selectDay(${d.day})" class="px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap border transition ${
        d.day === state.activeDay
          ? "bg-blue-600 text-white border-blue-600 shadow-sm"
          : "bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100"
      }">
        Day ${d.day}
      </button>
    `
    )
    .join("");

  renderDayDetails();
}

function selectDay(day) {
  state.activeDay = day;
  renderWorkspace(false);
}

function renderDayDetails() {
  const it = state.itinerary;
  const dayPlan = it.days.find((d) => d.day === state.activeDay) || it.days[0];
  if (!dayPlan) return;

  // Build ordered stops for numbered markers + route polyline
  const stops = [];
  let stopNum = 1;
  const stopMap = {};

  const addActStop = (a, slot) => {
    if (typeof a.lat === "number" && typeof a.lng === "number") {
      stopMap[a.id] = stopNum;
      stops.push({ id: a.id, num: stopNum++, name: a.name, subtitle: `${slot} • ${a.duration}`, address: a.address, lat: a.lat, lng: a.lng, type: "activity" });
    }
  };
  const addDiningStop = (d, meal) => {
    if (d && typeof d.lat === "number" && typeof d.lng === "number") {
      const id = `d${dayPlan.day}-${meal.toLowerCase()}`;
      stopMap[id] = stopNum;
      stops.push({ id, num: stopNum++, name: d.name, subtitle: `${meal} • ${d.cuisine}`, address: d.address, lat: d.lat, lng: d.lng, type: "dining" });
    }
  };

  (dayPlan.morning || []).forEach((a) => addActStop(a, "Morning"));
  addDiningStop(dayPlan.lunch, "Lunch");
  (dayPlan.afternoon || []).forEach((a) => addActStop(a, "Afternoon"));
  addDiningStop(dayPlan.dinner, "Dinner");
  (dayPlan.evening || []).forEach((a) => addActStop(a, "Evening"));

  const renderActivity = (a) => `
    <div
      id="card-${a.id}"
      onmouseenter="highlightStop('${a.id}', true)"
      onmouseleave="highlightStop('${a.id}', false)"
      onclick="focusStop('${a.id}')"
      class="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm hover:border-blue-300 transition cursor-pointer"
    >
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-start gap-3">
          ${stopMap[a.id] ? `<span class="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">${stopMap[a.id]}</span>` : ""}
          <div>
            <h4 class="font-bold text-gray-900 text-sm sm:text-base">${escapeHtml(a.name)}</h4>
            <p class="text-xs sm:text-sm text-gray-600 mt-1">${escapeHtml(a.description)}</p>
          </div>
        </div>
        <span class="text-[11px] font-semibold bg-blue-50 text-blue-700 px-2.5 py-1 rounded-full flex-shrink-0">${escapeHtml(a.category)}</span>
      </div>
      <div class="mt-3 pt-2.5 border-t border-gray-100 flex flex-wrap gap-4 text-xs text-gray-500">
        <span>⏱ ${escapeHtml(a.duration)}</span>
        <span>💵 ${a.estimatedCost === 0 ? "Free" : formatMoney(a.estimatedCost, it.currency || "USD")}</span>
        <span class="truncate">📍 ${escapeHtml(a.address)}</span>
      </div>
      ${a.tips ? `<div class="mt-2 bg-amber-50 border border-amber-100 rounded-xl px-3 py-1.5 text-xs text-amber-900">💡 ${escapeHtml(a.tips)}</div>` : ""}
    </div>
  `;

  const renderDining = (meal, d) => {
    if (!d) return "";
    const id = `d${dayPlan.day}-${meal.toLowerCase()}`;
    return `
      <div
        id="card-${id}"
        onmouseenter="highlightStop('${id}', true)"
        onmouseleave="highlightStop('${id}', false)"
        onclick="focusStop('${id}')"
        class="bg-gradient-to-br from-orange-50/70 to-red-50/40 rounded-2xl border border-orange-100 p-4 cursor-pointer hover:border-red-300 transition"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            ${stopMap[id] ? `<span class="w-6 h-6 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center flex-shrink-0">${stopMap[id]}</span>` : "🍽️"}
            <div>
              <span class="text-[11px] font-bold uppercase text-red-600">${meal} • ${escapeHtml(d.cuisine)}</span>
              <h5 class="font-bold text-gray-900 text-sm">${escapeHtml(d.name)}</h5>
            </div>
          </div>
          <span class="text-xs font-bold bg-white px-2 py-0.5 rounded-full border border-orange-200">${escapeHtml(d.priceRange)}</span>
        </div>
        <p class="text-xs text-gray-600 mt-1.5">${escapeHtml(d.description)}</p>
        ${d.mustTry ? `<p class="text-xs text-red-700 font-medium mt-1">Must try: ${escapeHtml(d.mustTry)}</p>` : ""}
      </div>
    `;
  };

  const listEl = document.getElementById("itinerary-list-col");
  listEl.innerHTML = `
    ${state.activeDay === 1 && it.summary ? `
      <div class="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm">
        <div class="text-xs font-bold uppercase text-blue-600 mb-1">Trip Overview</div>
        <p class="text-sm text-gray-700">${escapeHtml(it.summary)}</p>
      </div>` : ""}
    <div class="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm flex items-center justify-between">
      <div>
        <span class="text-xs font-bold uppercase text-blue-600">Day ${dayPlan.day}</span>
        <h3 class="text-lg font-bold text-gray-900">${escapeHtml(dayPlan.theme)}</h3>
      </div>
      <div class="text-right">
        <span class="text-xs text-gray-400 block">Daily Cost</span>
        <span class="text-base font-bold text-gray-900">${formatMoney(dayPlan.dailyCost || 0, it.currency || "USD")}</span>
      </div>
    </div>
    ${renderDining("Breakfast", dayPlan.breakfast)}
    ${(dayPlan.morning || []).length ? `<div class="space-y-3"><h4 class="text-xs font-bold uppercase text-amber-600">☀️ Morning</h4>${dayPlan.morning.map(renderActivity).join("")}</div>` : ""}
    ${renderDining("Lunch", dayPlan.lunch)}
    ${(dayPlan.afternoon || []).length ? `<div class="space-y-3"><h4 class="text-xs font-bold uppercase text-orange-600">🌤️ Afternoon</h4>${dayPlan.afternoon.map(renderActivity).join("")}</div>` : ""}
    ${renderDining("Dinner", dayPlan.dinner)}
    ${(dayPlan.evening || []).length ? `<div class="space-y-3"><h4 class="text-xs font-bold uppercase text-indigo-600">🌙 Evening</h4>${dayPlan.evening.map(renderActivity).join("")}</div>` : ""}
  `;

  document.getElementById("map-title").textContent = `Day ${dayPlan.day} Route (${stops.length} stops)`;
  renderLeafletMap(stops);
}

function renderLeafletMap(stops) {
  if (typeof L === "undefined") return;
  const mapEl = document.getElementById("leaflet-map");
  if (!state.map) {
    state.map = L.map(mapEl).setView([48.8566, 2.3522], 13);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(state.map);
  }

  Object.values(state.markers).forEach((m) => m.remove());
  state.markers = {};
  if (state.polyline) state.polyline.remove();

  if (stops.length === 0) return;

  const latlngs = [];
  stops.forEach((s) => {
    latlngs.push([s.lat, s.lng]);
    const icon = L.divIcon({
      className: "",
      html: `<div id="pin-${s.id}" class="custom-pin ${s.type}">${s.num}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
    const marker = L.marker([s.lat, s.lng], { icon })
      .addTo(state.map)
      .bindPopup(
        `<div style="min-width:180px;">
          <div style="font-size:11px;font-weight:700;color:#2563eb;">Stop #${s.num}</div>
          <div style="font-weight:700;font-size:13px;margin:2px 0;">${escapeHtml(s.name)}</div>
          <div style="font-size:11px;color:#4b5563;">${escapeHtml(s.subtitle)}</div>
          <div style="font-size:11px;color:#6b7280;margin-top:4px;">📍 ${escapeHtml(s.address)}</div>
        </div>`
      );

    marker.on("mouseover", () => highlightStop(s.id, true));
    marker.on("mouseout", () => highlightStop(s.id, false));
    marker.on("click", () => {
      const card = document.getElementById(`card-${s.id}`);
      if (card) card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    state.markers[s.id] = marker;
  });

  state.polyline = L.polyline(latlngs, {
    color: "#2563eb",
    weight: 3,
    opacity: 0.75,
    dashArray: "6 6",
  }).addTo(state.map);

  state.map.fitBounds(L.latLngBounds(latlngs), { padding: [40, 40] });
}

function highlightStop(id, active) {
  const card = document.getElementById(`card-${id}`);
  const pin = document.getElementById(`pin-${id}`);
  if (card) card.classList.toggle("activity-card-active", active);
  if (pin) pin.classList.toggle("highlighted", active);
}

function focusStop(id) {
  const marker = state.markers[id];
  if (marker && state.map) {
    state.map.panTo(marker.getLatLng());
    marker.openPopup();
  }
}

// ---------------------------------------------------------------------------
// Auth & Saved Trips
// ---------------------------------------------------------------------------
async function fetchCurrentUser() {
  try {
    const res = await fetch("/api/auth/me");
    const data = await res.json();
    state.user = data.user;
  } catch {
    state.user = null;
  }
  renderAuthArea();
}

function renderAuthArea() {
  const el = document.getElementById("auth-area");
  if (state.user) {
    el.innerHTML = `
      <span class="hidden sm:inline text-xs font-semibold text-gray-600">${escapeHtml(state.user.name)}</span>
      <button onclick="logout()" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50">Sign out</button>
    `;
  } else {
    el.innerHTML = `
      <button onclick="openAuthModal('login')" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-100">Sign in</button>
      <button onclick="openAuthModal('register')" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold hero-gradient text-white">Sign up</button>
    `;
  }
}

function openAuthModal(mode = "login") {
  state.authMode = mode;
  document.getElementById("auth-modal-title").textContent = mode === "register" ? "Create Account" : "Sign In";
  document.getElementById("auth-name-wrap").classList.toggle("hidden", mode !== "register");
  document.getElementById("auth-name").required = mode === "register";
  document.getElementById("auth-switch-text").textContent = mode === "register" ? "Already have an account?" : "Don't have an account?";
  document.getElementById("auth-switch-btn").textContent = mode === "register" ? "Sign in" : "Sign up";
  document.getElementById("auth-modal").classList.remove("hidden");
}

function closeAuthModal() {
  document.getElementById("auth-modal").classList.add("hidden");
}

function toggleAuthMode() {
  openAuthModal(state.authMode === "login" ? "register" : "login");
}

async function logout() {
  await fetch("/api/auth/logout", { method: "POST" });
  state.user = null;
  renderAuthArea();
  showToast("Signed out");
  navigate("planner");
}

async function handleSaveTrip() {
  if (!state.user) {
    state.pendingSaveAfterAuth = true;
    openAuthModal("register");
    return;
  }
  const it = state.itinerary;
  if (!it) return;

  try {
    const res = await fetch("/api/trips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        destination: it.destination,
        country: it.country,
        startDate: it.startDate || null,
        duration: it.duration,
        budget: it.budget,
        companions: it.companions,
        interests: it.interests,
        itinerary: it,
        totalCost: it.totalEstimatedCost,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Could not save trip");

    state.savedTripId = data.trip.id;
    state.shareToken = data.trip.shareToken;
    renderWorkspace();
    showToast("Trip saved!", "Added to your Saved Trips dashboard.", "success");
  } catch (err) {
    showToast("Save Failed", err.message, "error");
  }
}

async function handleShareCurrentTrip() {
  if (!state.savedTripId) return;
  await fetch(`/api/trips/${state.savedTripId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isPublic: true }),
  });
  const url = `${window.location.origin}/share/${state.shareToken}`;
  await navigator.clipboard.writeText(url);
  showToast("Share link copied!", url, "success");
}

async function loadSavedTrips() {
  const grid = document.getElementById("trips-grid");
  if (!state.user) {
    grid.innerHTML = `
      <div class="col-span-full bg-white rounded-3xl border border-gray-100 p-10 text-center shadow-sm">
        <h3 class="text-xl font-bold text-gray-900 mb-2">Sign in to view Saved Trips</h3>
        <p class="text-sm text-gray-500 mb-5">Your saved itineraries are stored securely in SQLite.</p>
        <button onclick="openAuthModal('login')" class="px-6 py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">Sign In</button>
      </div>
    `;
    return;
  }

  const res = await fetch("/api/trips");
  const data = await res.json();
  const trips = data.trips || [];

  if (trips.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full bg-white rounded-3xl border border-gray-100 p-10 text-center shadow-sm">
        <h3 class="text-xl font-bold text-gray-900 mb-2">No saved trips yet</h3>
        <p class="text-sm text-gray-500 mb-5">Generate an itinerary and click Save Trip to keep it here.</p>
        <button onclick="navigate('planner')" class="px-6 py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm">Plan a Trip</button>
      </div>
    `;
    return;
  }

  grid.innerHTML = trips
    .map(
      (t) => `
      <div class="bg-white rounded-2xl border border-gray-100 overflow-hidden shadow-sm flex flex-col">
        <div class="h-36 hero-gradient relative p-4 flex flex-col justify-between text-white">
          <div class="flex justify-end">
            <span class="text-xs font-bold bg-white/20 backdrop-blur-sm px-2.5 py-0.5 rounded-full">${escapeHtml(t.budget)}</span>
          </div>
          <div>
            <h3 class="text-xl font-bold">📍 ${escapeHtml(t.destination)}</h3>
            <p class="text-xs opacity-85">${escapeHtml(t.country || "")}</p>
          </div>
        </div>
        <div class="p-4 flex-1 flex flex-col justify-between">
          <div class="text-xs text-gray-500 space-y-1 mb-4">
            <div>📅 ${t.duration} Days ${t.startDate ? `• ${escapeHtml(t.startDate)}` : ""}</div>
            <div>👥 ${escapeHtml(t.companions)} ${t.totalCost ? `• Est. ${formatMoney(t.totalCost, t.itinerary?.currency || "USD")}` : ""}</div>
          </div>
          <div class="flex items-center gap-2 pt-3 border-t border-gray-100">
            <button onclick='viewSavedTrip(${JSON.stringify(t.id)})' class="flex-1 py-2 rounded-xl bg-blue-50 text-blue-700 font-semibold text-xs hover:bg-blue-100">View</button>
            <button onclick='shareSavedTrip(${JSON.stringify(t.id)}, ${JSON.stringify(t.shareToken)})' class="px-3 py-2 rounded-xl border border-gray-200 text-gray-600 font-semibold text-xs hover:bg-gray-50">Share</button>
            <button onclick='deleteSavedTrip(${JSON.stringify(t.id)})' class="px-3 py-2 rounded-xl border border-gray-200 text-red-500 font-semibold text-xs hover:bg-red-50">Delete</button>
          </div>
        </div>
      </div>
    `
    )
    .join("");
}

async function viewSavedTrip(id) {
  const res = await fetch(`/api/trips/${id}`);
  const data = await res.json();
  if (!res.ok) return showToast("Error", "Could not load trip", "error");
  state.itinerary = data.trip.itinerary;
  state.savedTripId = data.trip.id;
  state.shareToken = data.trip.shareToken;
  state.activeDay = 1;
  renderWorkspace();
  navigate("workspace");
}

async function shareSavedTrip(id, token) {
  await fetch(`/api/trips/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isPublic: true }),
  });
  const url = `${window.location.origin}/share/${token}`;
  await navigator.clipboard.writeText(url);
  showToast("Share link copied!", url, "success");
}

async function deleteSavedTrip(id) {
  const res = await fetch(`/api/trips/${id}`, { method: "DELETE" });
  if (res.ok) {
    showToast("Trip deleted", "", "success");
    loadSavedTrips();
  }
}

async function loadSharedTrip(token) {
  try {
    const res = await fetch(`/api/share/${token}`);
    const data = await res.json();
    if (!res.ok) throw new Error("Shared trip not found");
    state.itinerary = data.trip.itinerary;
    state.savedTripId = data.trip.id;
    state.shareToken = token;
    state.activeDay = 1;
    renderWorkspace(true);
    navigate("workspace");
  } catch (err) {
    showToast("Unavailable", err.message, "error");
  }
}
