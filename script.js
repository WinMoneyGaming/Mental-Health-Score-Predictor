/* ==========================================================
   Screen Time & Wellbeing Predictor: behaviour
   Flow: configure -> build 24h strip -> sync sliders -> submit -> render result
   ========================================================== */

// Change this if your API runs elsewhere.
const API_URL = "https://mental-health-score-predictor-p7fp.onrender.com";
// Assumed output scale of the model; adjust to match your training target.
const SCORE_MAX = 10;

const form = document.getElementById("form");
const submitBtn = document.getElementById("submit");
const sliders = [...document.querySelectorAll("input[type=range]")];

const SEGMENTS = [
  { key: "sleep",  label: "Sleep",        color: "var(--sleep)",  id: "Sleep_Hours_Per_Night" },
  { key: "study",  label: "Study",        color: "var(--study)",  id: "Study_Hours" },
  { key: "social", label: "Social media", color: "var(--social)", id: "Avg_Daily_Usage_Hour" },
  { key: "move",   label: "Activity",     color: "var(--move)",   id: "Physical_Activity_Hours" },
];

const dayEl = document.getElementById("day");
const legendEl = document.getElementById("legend");
const overflowEl = document.getElementById("overflow");

// build day strip + legend once
SEGMENTS.forEach(s => {
  const d = document.createElement("div");
  d.id = "seg-" + s.key; d.style.background = s.color; d.style.width = "0%";
  dayEl.appendChild(d);
  legendEl.insertAdjacentHTML("beforeend",
    `<li><i class="dot" style="background:${s.color}"></i>${s.label}<b id="lg-${s.key}"></b></li>`);
});
legendEl.insertAdjacentHTML("beforeend",
  `<li><i class="dot" style="background:var(--free)"></i>Everything else<b id="lg-free"></b></li>`);

const fmt = n => (Number.isInteger(n) ? n : n.toFixed(1)) + " h";

function updateDay() {
  let total = 0;
  SEGMENTS.forEach(s => {
    const v = parseFloat(document.getElementById(s.id).value) || 0;
    total += v;
    document.getElementById("lg-" + s.key).textContent = fmt(v);
  });
  const scale = Math.max(total, 24); // keep bars inside the strip even if overflowing
  SEGMENTS.forEach(s => {
    const v = parseFloat(document.getElementById(s.id).value) || 0;
    document.getElementById("seg-" + s.key).style.width = (v / scale * 100) + "%";
  });
  const free = Math.max(24 - total, 0);
  document.getElementById("lg-free").textContent = fmt(free);
  const over = total > 24;
  overflowEl.hidden = !over;
  submitBtn.disabled = over;
}

sliders.forEach(r => {
  const out = r.closest(".slider").querySelector("output");
  const sync = () => { out.textContent = fmt(parseFloat(r.value)); updateDay(); };
  r.addEventListener("input", sync);
  sync();
});

// result rendering
const ARC_LEN = Math.PI * 90;
const bar = document.getElementById("bar");
bar.style.strokeDasharray = ARC_LEN;
bar.style.strokeDashoffset = ARC_LEN;

function band(score) {
  const r = score / SCORE_MAX;
  if (r < 0.4)  return { color: "var(--coral)", text: "Lower than typical. Sleep, stress and screen time are the usual levers." };
  if (r < 0.65) return { color: "var(--sun)",   text: "Middle of the range." };
  return { color: "var(--teal)", text: "Higher than typical." };
}

function showResult(score) {
  const clamped = Math.min(Math.max(score, 0), SCORE_MAX);
  const b = band(clamped);
  document.getElementById("empty").hidden = true;
  document.getElementById("result").hidden = false;
  bar.style.stroke = b.color;
  requestAnimationFrame(() => {
    bar.style.strokeDashoffset = ARC_LEN * (1 - clamped / SCORE_MAX);
  });
  document.getElementById("scoreNum").textContent = score.toFixed(2);
  document.getElementById("verdict").textContent = b.text;
}

const errorEl = document.getElementById("error");
function showError(html) { errorEl.innerHTML = html; errorEl.hidden = false; }
function clearError() { errorEl.hidden = true; errorEl.innerHTML = ""; }

function buildPayload() {
  const f = new FormData(form);
  const num = k => Number(f.get(k));
  return {
    Age: parseInt(f.get("Age"), 10),
    Gender: f.get("Gender"),
    Country: f.get("Country"),
    Academic_Level: f.get("Academic_Level"),
    Most_Used_Platform: f.get("Most_Used_Platform"),
    Purpose_Of_Use: f.get("Purpose_Of_Use"),
    Avg_Daily_Usage_Hour: num("Avg_Daily_Usage_Hour"), // key matches the backend's field name exactly
    Daily_Unlocks: parseInt(f.get("Daily_Unlocks"), 10),
    Study_Hours: num("Study_Hours"),
    Physical_Activity_Hours: num("Physical_Activity_Hours"),
    Sleep_Hours_Per_Night: num("Sleep_Hours_Per_Night"),
    Stress_Level: f.get("Stress_Level"),
  };
}

form.addEventListener("submit", async e => {
  e.preventDefault();
  clearError();

  // basic client-side checks mirroring the Pydantic constraints
  const age = document.getElementById("Age");
  const unlocks = document.getElementById("Daily_Unlocks");
  const ageOk = age.value !== "" && +age.value >= 10 && +age.value <= 100;
  const unlocksOk = unlocks.value !== "" && +unlocks.value >= 0;
  age.setAttribute("aria-invalid", !ageOk);
  unlocks.setAttribute("aria-invalid", !unlocksOk);
  if (!ageOk || !unlocksOk) {
    showError("Check your entries: age must be between 10 and 100, and unlocks can't be negative.");
    return;
  }

  const label = submitBtn.textContent;
  submitBtn.disabled = true; submitBtn.textContent = "Predicting…";
  try {
    const res = await fetch(`${API_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildPayload()),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // FastAPI validation errors arrive as {detail: [{loc, msg}, ...]}
      const detail = Array.isArray(data.detail)
        ? data.detail.map(d => `<code>${d.loc.slice(1).join(".")}</code>: ${d.msg}`).join("<br>")
        : (data.detail || `Server returned ${res.status}.`);
      showError(`The API rejected the request.<br>${detail}`);
      return;
    }
    showResult(data.predicted_mental_health_score);
  } catch (err) {
    showError(`Can't reach the API at <code>${API_URL}</code>. Check that the server is running (<code>uvicorn main:app --reload</code>) and the URL above is correct.`);
  } finally {
    submitBtn.textContent = label;
    updateDay(); // re-evaluates whether the button should be enabled
  }
});
