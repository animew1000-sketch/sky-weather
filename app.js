// =========================================================================
// 1. PWA MANIFEST + SERVICE WORKER FOR OFFLINE FALLBACK
// =========================================================================
(function setupPWAAndOfflineWorker() {
  const iconUrl = new URL("./favicon.svg", window.location.href).href;
  const manifest = {
    name: "Sky-weather",
    short_name: "Sky-weather",
    start_url: ".",
    display: "standalone",
    background_color: "#0f172a",
    theme_color: "#0ea5e9",
    icons: [{ src: iconUrl, sizes: "128x128", type: "image/svg+xml" }]
  };
  const manifestBlob = new Blob([JSON.stringify(manifest)], { type: "application/manifest+json" });
  document.getElementById("pwa-manifest").href = URL.createObjectURL(manifestBlob);

  let deferredPrompt = null;
  const installDesktop = document.getElementById("install-pwa-btn");
  const installMobile = document.getElementById("install-pwa-mobile");
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installDesktop.classList.remove("hidden");
    installMobile.classList.remove("hidden");
  });
  const handleInstall = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installDesktop.classList.add("hidden");
    installMobile.classList.add("hidden");
  };
  installDesktop.addEventListener("click", handleInstall);
  installMobile.addEventListener("click", handleInstall);

  if ("serviceWorker" in navigator) {
    const swCode = `
      const CACHE = "skyweather-v3";
      self.addEventListener("install", (e) => {
        e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["./", "./style.css", "./app.js", "./favicon.svg"]).catch(() => {})));
      });
      self.addEventListener("fetch", (e) => {
        if (e.request.method !== "GET") return;
        e.respondWith(
          fetch(e.request).then((res) => {
            if (res.ok && e.request.url.startsWith(self.location.origin)) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(e.request, copy));
            }
            return res;
          }).catch(() => caches.match(e.request))
        );
      });
    `;
    const swBlob = new Blob([swCode], { type: "application/javascript" });
    navigator.serviceWorker.register(URL.createObjectURL(swBlob)).catch(() => {});
  }
})();

// =========================================================================
// 2. WEB AUDIO AMBIENT WEATHER SOUNDSCAPES
// =========================================================================
class WeatherSoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.activeNodes = [];
    this.thunderTimer = null;
    this.currentMode = "sunny";
  }
  initContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  }
  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.initContext();
      this.playSoundscape(this.currentMode);
    } else {
      this.stopAll();
    }
    return this.enabled;
  }
  stopAll() {
    clearInterval(this.thunderTimer);
    this.activeNodes.forEach((n) => {
      try { n.stop && n.stop(); } catch (e) {}
      try { n.disconnect && n.disconnect(); } catch (e) {}
    });
    this.activeNodes = [];
  }
  createNoiseBuffer(seconds = 3) {
    const len = this.ctx.sampleRate * seconds;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const out = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.04;
      b6 = w * 0.115926;
    }
    return buf;
  }
  playSoundscape(mode) {
    this.currentMode = mode;
    this.stopAll();
    if (!this.enabled) return;
    this.initContext();
    const now = this.ctx.currentTime;

    if (mode === "rainy" || mode === "storm") {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(4);
      noise.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = mode === "storm" ? 950 : 1200;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(mode === "storm" ? 0.32 : 0.22, now + 0.8);
      noise.connect(filter).connect(gain).connect(this.ctx.destination);
      noise.start();
      this.activeNodes.push(noise, filter, gain);

      if (mode === "storm") {
        const rumbleNow = () => {
          if (!this.enabled || this.currentMode !== "storm") return;
          const t = this.ctx.currentTime;
          const src = this.ctx.createBufferSource();
          src.buffer = this.createNoiseBuffer(3);
          const lp = this.ctx.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.setValueAtTime(140, t);
          lp.frequency.exponentialRampToValueAtTime(45, t + 2.4);
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.65, t + 0.18);
          g.gain.exponentialRampToValueAtTime(0.001, t + 2.6);
          src.connect(lp).connect(g).connect(this.ctx.destination);
          src.start(t);
          src.stop(t + 2.7);
        };
        rumbleNow();
        this.thunderTimer = setInterval(rumbleNow, 7500);
      }
    } else if (mode === "windy") {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(4);
      noise.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 420;
      bp.Q.value = 5;
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 0.22;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 220;
      lfo.connect(lfoGain).connect(bp.frequency);
      const gain = this.ctx.createGain();
      gain.gain.value = 0.28;
      noise.connect(bp).connect(gain).connect(this.ctx.destination);
      noise.start();
      lfo.start();
      this.activeNodes.push(noise, bp, lfo, lfoGain, gain);
    } else {
      [261.63, 329.63, 392.0].forEach((freq) => {
        const osc = this.ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = freq;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.02, now + 1);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start();
        this.activeNodes.push(osc, gain);
      });
    }
  }
}

const soundEngine = new WeatherSoundEngine();
function syncAudioButtons() {
  const on = soundEngine.enabled;
  document.getElementById("audio-toggle").textContent = on ? "🔊 Sound On" : "🔇 Sound Off";
  document.getElementById("audio-toggle-mobile").textContent = on ? "🔊 On" : "🔇 Sound";
}
document.getElementById("audio-toggle").addEventListener("click", () => { soundEngine.toggle(); syncAudioButtons(); });
document.getElementById("audio-toggle-mobile").addEventListener("click", () => { soundEngine.toggle(); syncAudioButtons(); });

// =========================================================================
// 3. VOICE WEATHER ANNOUNCER (WEB SPEECH API)
// =========================================================================
function speakForecast() {
  if (!("speechSynthesis" in window)) {
    return alert("Voice synthesis is not supported in this browser.");
  }
  window.speechSynthesis.cancel();
  const loc = document.getElementById("location-name").textContent;
  const temp = document.getElementById("current-temp").textContent;
  const feels = document.getElementById("feels-like").textContent;
  const cond = document.getElementById("condition-badge").textContent;
  const humidity = document.getElementById("metric-humidity").textContent;
  const wind = document.getElementById("metric-wind").textContent;
  const outfit = document.getElementById("outfit-recommendation").textContent;

  const utterance = new SpeechSynthesisUtterance(
    `Sky-weather report for ${loc}. Currently ${temp}, ${feels}, with ${cond}. Humidity is ${humidity} and wind speed is ${wind}. ${outfit}`
  );
  utterance.rate = 1.02;
  window.speechSynthesis.speak(utterance);
}
document.getElementById("speak-btn").addEventListener("click", speakForecast);

// =========================================================================
// 4. SHAREABLE PNG WEATHER SNAPSHOT CARD (HTML5 CANVAS)
// =========================================================================
document.getElementById("share-card-btn").addEventListener("click", () => {
  if (!currentWeatherData) return;
  const { current, daily } = currentWeatherData;
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 480;
  const g = c.getContext("2d");

  // Gradient card background
  const grad = g.createLinearGradient(0, 0, 900, 480);
  grad.addColorStop(0, "#0ea5e9");
  grad.addColorStop(0.55, "#1e3a8a");
  grad.addColorStop(1, "#0f172a");
  g.fillStyle = grad;
  g.fillRect(0, 0, 900, 480);

  // Subtle glass panel
  g.fillStyle = "rgba(15, 23, 42, 0.45)";
  g.beginPath();
  g.roundRect(32, 32, 836, 416, 28);
  g.fill();
  g.strokeStyle = "rgba(255, 255, 255, 0.22)";
  g.lineWidth = 2;
  g.stroke();

  // Header & City
  g.fillStyle = "#38bdf8";
  g.font = "700 22px Outfit, sans-serif";
  g.fillText("⛅ SKY-WEATHER SNAPSHOT", 64, 84);

  g.fillStyle = "#ffffff";
  g.font = "800 44px Outfit, sans-serif";
  g.fillText(`${currentLocation.name}, ${currentLocation.country}`, 64, 145);

  g.fillStyle = "#cbd5e1";
  g.font = "500 22px Outfit, sans-serif";
  g.fillText(`${describeWMO(current.weather_code)} • ${current.time.replace("T", " ")}`, 64, 182);

  // Big Temperature
  g.fillStyle = "#fbbf24";
  g.font = "800 108px Outfit, sans-serif";
  g.fillText(formatTemp(current.temperature_2m), 64, 305);

  g.fillStyle = "#e2e8f0";
  g.font = "600 24px Outfit, sans-serif";
  g.fillText(
    `Feels like ${formatTemp(current.apparent_temperature)}  |  High ${formatTemp(daily.temperature_2m_max[0])} / Low ${formatTemp(daily.temperature_2m_min[0])}`,
    64,
    350
  );

  // Bottom Stats Strip
  const aqiVal = currentAirData?.current?.us_aqi ?? "--";
  g.fillStyle = "#94a3b8";
  g.font = "600 20px Outfit, sans-serif";
  g.fillText(
    `💧 Humidity: ${current.relative_humidity_2m}%    🌬️ Wind: ${formatSpeed(current.wind_speed_10m)} (${degreesToCardinal(current.wind_direction_10m)})    🌿 US AQI: ${aqiVal}`,
    64,
    408
  );

  // Trigger download
  const link = document.createElement("a");
  link.download = `Sky-weather-${currentLocation.name.replace(/\s+/g, "_")}.png`;
  link.href = c.toDataURL("image/png");
  link.click();
});

// =========================================================================
// 5. APP STATE, SAVED CITIES & SIDE-BY-SIDE COMPARISON
// =========================================================================
let useFahrenheit = true;
let currentWeatherData = null;
let currentAirData = null;
const FALLBACK_LOCATION = { name: "Los Angeles", country: "United States", lat: 34.0522, lon: -118.2437 };
let currentLocation = { ...FALLBACK_LOCATION };
let activeOverrideMode = "live";

const DEFAULT_SAVED = [
  { name: "Los Angeles", country: "United States", lat: 34.0522, lon: -118.2437 },
  { name: "Tokyo", country: "Japan", lat: 35.6762, lon: 139.6503 },
  { name: "London", country: "United Kingdom", lat: 51.5072, lon: -0.1276 },
  { name: "New York", country: "United States", lat: 40.7128, lon: -74.0060 }
];
let savedCities = JSON.parse(localStorage.getItem("skyweather_saved_cities") || "null") || DEFAULT_SAVED;
let compareTargetCity = null;
let compareWeatherData = null;
let compareAirData = null;

// =========================================================================
// 6. WIND COMPASS, DEW POINT, OUTFIT ADVISOR & MOON PHASE HELPERS
// =========================================================================
function degreesToCardinal(deg) {
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round(((deg % 360) / 22.5)) % 16];
}

function getDewPointComfort(dewF) {
  if (dewF < 50) return "Dry & Crisp";
  if (dewF < 60) return "Comfortable";
  if (dewF < 65) return "Slightly Humid";
  if (dewF < 70) return "Muggy";
  return "Oppressive";
}

function renderAdvisorAndMoon(current, uv, rainProb, clouds) {
  const feelsF = current.apparent_temperature;
  const windMph = current.wind_speed_10m;
  const code = current.weather_code;
  const isRaining = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(code) || rainProb >= 50;

  let tag = "Mild & Pleasant";
  let advice = "Light breathable layers or a t-shirt with a light overshirt will keep you comfortable.";

  if (feelsF <= 35) {
    tag = "Bundle Up";
    advice = "Heavy insulated coat, gloves, and warm layers recommended—temperatures are near or below freezing.";
  } else if (feelsF <= 55) {
    tag = "Cool Layers";
    advice = "Wear a medium jacket, hoodie, or sweater—especially if staying out after sunset.";
  } else if (feelsF >= 88) {
    tag = "Beat the Heat";
    advice = "Lightweight, loose light-colored clothing, sunglasses, and plenty of water are essential.";
  }

  if (isRaining) {
    tag = "Rain Gear Needed";
    advice += " Pack a waterproof jacket or umbrella and wear water-resistant footwear.";
  } else if (uv >= 6) {
    advice += " High UV levels—apply SPF 30+ sunscreen and wear UV-blocking sunglasses.";
  } else if (windMph >= 20) {
    advice += " Gusty winds outside—a windbreaker is recommended.";
  }

  document.getElementById("outfit-tag").textContent = tag;
  document.getElementById("outfit-recommendation").textContent = advice;

  // Outdoor Activity Scores
  const runScore = isRaining ? "Poor (Wet)" : feelsF >= 45 && feelsF <= 78 && windMph < 18 ? "Ideal" : "Fair";
  const carWashScore = rainProb >= 35 || isRaining ? "Skip (Rain)" : "Great Day";
  const starScore = clouds <= 25 ? "Excellent" : clouds <= 55 ? "Partial" : "Cloudy";

  document.getElementById("score-run").textContent = runScore;
  document.getElementById("score-carwash").textContent = carWashScore;
  document.getElementById("score-stargaze").textContent = starScore;

  // Moon Phase Calculation (Synodic Month = 29.53058867 days from known New Moon Jan 6, 2000)
  const dateObj = new Date(current.time);
  const synodic = 29.53058867;
  const knownNewMoon = Date.UTC(2000, 0, 6, 18, 14, 0);
  const daysSince = (dateObj.getTime() - knownNewMoon) / 86400000;
  const phase = ((daysSince % synodic) + synodic) % synodic;
  const illumination = Math.round((1 - Math.cos((2 * Math.PI * phase) / synodic)) * 50);

  let phaseName = "New Moon", emoji = "🌑";
  if (phase < 1.85) { phaseName = "New Moon"; emoji = "🌑"; }
  else if (phase < 5.53) { phaseName = "Waxing Crescent"; emoji = "🌒"; }
  else if (phase < 9.22) { phaseName = "First Quarter"; emoji = "🌓"; }
  else if (phase < 12.91) { phaseName = "Waxing Gibbous"; emoji = "🌔"; }
  else if (phase < 16.61) { phaseName = "Full Moon"; emoji = "🌕"; }
  else if (phase < 20.30) { phaseName = "Waning Gibbous"; emoji = "🌖"; }
  else if (phase < 23.99) { phaseName = "Last Quarter"; emoji = "🌗"; }
  else if (phase < 27.68) { phaseName = "Waning Crescent"; emoji = "🌘"; }

  document.getElementById("moon-emoji").textContent = emoji;
  document.getElementById("moon-phase-name").textContent = phaseName;
  document.getElementById("moon-illumination").textContent = `${illumination}% Lit`;
  document.getElementById("metric-clouds").textContent = `${clouds}%`;
  document.getElementById("sky-clarity-label").textContent = starScore;
  document.getElementById("moon-sky-summary").textContent =
    clouds <= 25
      ? `Clear skies (${clouds}% clouds) with ${illumination}% lunar illumination—great visibility tonight.`
      : `Cloud cover is currently ${clouds}%, which may partially obscure stars and moonlight.`;
}

// =========================================================================
// 7. HISTORICAL "ON THIS DAY" COMPARISON (1 YEAR & 5 YEARS AGO)
// =========================================================================
async function loadHistoricalComparison(lat, lon, currentIso, todayMaxF, todayMinF, todayCode) {
  const datePart = currentIso.slice(0, 10); // YYYY-MM-DD
  const [yearStr, monthStr, dayStr] = datePart.split("-");
  const year = Number(yearStr);

  // Avoid Feb 29 edge cases by clamping day to 28 if Feb 29
  const safeDay = monthStr === "02" && dayStr === "29" ? "28" : dayStr;
  const date1Y = `${year - 1}-${monthStr}-${safeDay}`;
  const date5Y = `${year - 5}-${monthStr}-${safeDay}`;

  document.getElementById("hist-today-temps").textContent = `${formatTemp(todayMaxF)} / ${formatTemp(todayMinF)}`;
  document.getElementById("hist-today-cond").textContent = describeWMO(todayCode);
  document.getElementById("hist-1y-label").textContent = `${year - 1} (${monthStr}/${safeDay})`;
  document.getElementById("hist-5y-label").textContent = `${year - 5} (${monthStr}/${safeDay})`;

  try {
    const url1Y = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${date1Y}&end_date=${date1Y}&daily=weather_code,temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=auto`;
    const url5Y = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${date5Y}&end_date=${date5Y}&daily=weather_code,temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=auto`;

    const [res1, res5] = await Promise.all([fetch(url1Y), fetch(url5Y)]);
    const data1 = res1.ok ? await res1.json() : null;
    const data5 = res5.ok ? await res5.json() : null;

    if (data1?.daily?.temperature_2m_max?.[0] !== undefined) {
      const max1 = data1.daily.temperature_2m_max[0];
      const min1 = data1.daily.temperature_2m_min[0];
      const code1 = data1.daily.weather_code[0];
      document.getElementById("hist-1y-temps").textContent = `${formatTemp(max1)} / ${formatTemp(min1)}`;
      document.getElementById("hist-1y-cond").textContent = `${wmoEmoji(code1, 1)} ${describeWMO(code1)}`;

      const diffF = Math.round(todayMaxF - max1);
      const diffDisplay = useFahrenheit ? Math.abs(diffF) : Math.round((Math.abs(diffF) * 5) / 9);
      const deltaBadge = document.getElementById("history-delta-badge");
      if (diffF === 0) deltaBadge.textContent = "Same high as last year";
      else deltaBadge.textContent = `${diffDisplay}° ${diffF > 0 ? "warmer" : "cooler"} than ${year - 1}`;
    }

    if (data5?.daily?.temperature_2m_max?.[0] !== undefined) {
      const max5 = data5.daily.temperature_2m_max[0];
      const min5 = data5.daily.temperature_2m_min[0];
      const code5 = data5.daily.weather_code[0];
      document.getElementById("hist-5y-temps").textContent = `${formatTemp(max5)} / ${formatTemp(min5)}`;
      document.getElementById("hist-5y-cond").textContent = `${wmoEmoji(code5, 1)} ${describeWMO(code5)}`;
    }
  } catch (e) {
    document.getElementById("history-delta-badge").textContent = "Archive unavailable";
  }
}

// =========================================================================
// 8. 24-HOUR SVG TEMPERATURE & RAIN TREND CHART
// =========================================================================
function renderTrendChart(hourly, startIdx) {
  const container = document.getElementById("trend-chart-container");
  const sliceLen = Math.min(24, hourly.time.length - startIdx);
  if (sliceLen <= 1) return;

  const tempsF = hourly.temperature_2m.slice(startIdx, startIdx + sliceLen);
  const rains = hourly.precipitation_probability.slice(startIdx, startIdx + sliceLen);
  const labels = hourly.time.slice(startIdx, startIdx + sliceLen).map((t) => t.slice(11, 16));

  const displayTemps = tempsF.map((t) => (useFahrenheit ? t : ((t - 32) * 5) / 9));
  const minT = Math.min(...displayTemps) - 2;
  const maxT = Math.max(...displayTemps) + 2;
  const spanT = Math.max(1, maxT - minT);

  const width = 760;
  const height = 175;
  const padLeft = 36;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const pts = displayTemps.map((val, i) => {
    const x = padLeft + (i / (sliceLen - 1)) * plotW;
    const y = padTop + plotH - ((val - minT) / spanT) * plotH;
    return { x, y, val, label: labels[i], rain: rains[i] ?? 0 };
  });

  const barsSvg = pts
    .map((p) => {
      const barH = ((p.rain ?? 0) / 100) * plotH * 0.65;
      const barY = padTop + plotH - barH;
      return `<rect x="${(p.x - 6).toFixed(1)}" y="${barY.toFixed(1)}" width="12" height="${barH.toFixed(1)}" rx="3" fill="rgba(56, 189, 248, 0.28)" />`;
    })
    .join("");

  const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const dotsSvg = pts
    .filter((_, i) => i % 3 === 0 || i === pts.length - 1)
    .map(
      (p) => `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="#fbbf24" stroke="#0f172a" stroke-width="1.5" />
      <text x="${p.x.toFixed(1)}" y="${(p.y - 8).toFixed(1)}" text-anchor="middle" fill="#fde68a" font-size="10" font-weight="700">${Math.round(p.val)}°</text>
      <text x="${p.x.toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="#cbd5e1" font-size="10">${p.label}</text>
    `
    )
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" class="w-full min-w-[540px] h-auto">
      <line x1="${padLeft}" y1="${padTop + plotH}" x2="${width - padRight}" y2="${padTop + plotH}" stroke="rgba(255,255,255,0.18)" stroke-width="1.5" />
      ${barsSvg}
      <path d="${linePath}" fill="none" stroke="#fbbf24" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
      ${dotsSvg}
    </svg>
  `;
}

// =========================================================================
// 9. SEVERE WEATHER & UV ALERT BANNER
// =========================================================================
function renderWeatherAlert(code, tempF, windMph, uv) {
  const banner = document.getElementById("alert-banner");
  let alert = null;

  if ([95, 96, 99].includes(code)) {
    alert = {
      title: "Thunderstorm Warning",
      msg: "Lightning and heavy gusts detected in the area.",
      tip: "Stay indoors & away from open areas"
    };
  } else if (tempF <= 32) {
    alert = {
      title: "Freezing Temperature Advisory",
      msg: `Current temperature (${formatTemp(tempF)}) is at or below freezing.`,
      tip: "Bundle up & watch for ice"
    };
  } else if (windMph >= 25) {
    alert = {
      title: "Strong Wind Gust Alert",
      msg: `Winds are blowing at ${formatSpeed(windMph)}.`,
      tip: "Secure loose outdoor items"
    };
  } else if (uv >= 8) {
    alert = {
      title: "High UV Radiation Alert",
      msg: `UV index is ${uv.toFixed(1)}—sunburn can occur quickly.`,
      tip: "Wear SPF 30+ & sunglasses"
    };
  }

  if (!alert) {
    banner.classList.add("hidden");
    return;
  }
  banner.classList.remove("hidden");
  document.getElementById("alert-title").textContent = alert.title;
  document.getElementById("alert-message").textContent = alert.msg;
  document.getElementById("alert-tip").textContent = alert.tip;
}

// =========================================================================
// 10. LEAFLET + OPENSTREETMAP + RAINVIEWER RADAR MAP (NO API KEY)
// =========================================================================
let radarMap = null;
let radarMarker = null;
let radarLayer = null;
let radarFrames = [];
let radarFrameIdx = 0;
let radarTimer = null;
let radarPlaying = true;

function initRadarMap(lat, lon) {
  if (!radarMap) {
    radarMap = L.map("radar-map", { zoomControl: true }).setView([lat, lon], 7);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18,
      className: "osm-dark-tiles"
    }).addTo(radarMap);
    radarMarker = L.circleMarker([lat, lon], {
      radius: 7,
      color: "#fbbf24",
      fillColor: "#f59e0b",
      fillOpacity: 0.9
    }).addTo(radarMap);
    fetchRainViewerFrames();
  } else {
    radarMap.setView([lat, lon], 7);
    radarMarker.setLatLng([lat, lon]);
  }
}

async function fetchRainViewerFrames() {
  try {
    const res = await fetch("https://api.rainviewer.com/public/weather-maps.json");
    const data = await res.json();
    const past = data?.radar?.past || [];
    const host = data?.host || "https://tilecache.rainviewer.com";
    if (!past.length) {
      document.getElementById("radar-frame-label").textContent = "Radar unavailable";
      return;
    }
    radarFrames = past.map((f) => ({
      url: `${host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`,
      timeStr: new Date(f.time * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    }));
    radarFrameIdx = radarFrames.length - 1;
    showRadarFrame(radarFrameIdx);
    startRadarLoop();
  } catch (e) {
    document.getElementById("radar-frame-label").textContent = "Radar offline";
  }
}

function showRadarFrame(idx) {
  if (!radarMap || !radarFrames.length) return;
  const frame = radarFrames[idx];
  if (radarLayer) radarMap.removeLayer(radarLayer);
  radarLayer = L.tileLayer(frame.url, {
    opacity: 0.65,
    maxNativeZoom: 7,
    zIndex: 10
  }).addTo(radarMap);
  document.getElementById("radar-frame-label").textContent = `Frame: ${frame.timeStr}`;
}

function startRadarLoop() {
  clearInterval(radarTimer);
  if (!radarPlaying || !radarFrames.length) return;
  radarTimer = setInterval(() => {
    radarFrameIdx = (radarFrameIdx + 1) % radarFrames.length;
    showRadarFrame(radarFrameIdx);
  }, 850);
}

document.getElementById("radar-play-btn").addEventListener("click", () => {
  radarPlaying = !radarPlaying;
  document.getElementById("radar-play-btn").textContent = radarPlaying ? "⏸️ Pause Loop" : "▶️ Play Loop";
  if (radarPlaying) startRadarLoop();
  else clearInterval(radarTimer);
});

// =========================================================================
// 11. MASCOTS, PARTICLES, SOLAR ARC, AIR QUALITY & FORECAST RENDERERS
// =========================================================================
const MASCOTS = {
  sunny: { title: "Cool-Guy Sun", caption: "Sunglasses on, UV rays blazing. Don't forget SPF 50!", svg: `<svg viewBox="0 0 140 140" class="w-24 h-24 anim-float"><g stroke="#fbbf24" stroke-width="6" stroke-linecap="round"><line x1="70" y1="8" x2="70" y2="24"/><line x1="70" y1="116" x2="70" y2="132"/><line x1="8" y1="70" x2="24" y2="70"/><line x1="116" y1="70" x2="132" y2="70"/><line x1="26" y1="26" x2="38" y2="38"/><line x1="102" y1="102" x2="114" y2="114"/><line x1="114" y1="26" x2="102" y2="38"/><line x1="38" y1="102" x2="26" y2="114"/></g><circle cx="70" cy="70" r="38" fill="#f59e0b"/><circle cx="70" cy="70" r="33" fill="#fbbf24"/><rect x="44" y="56" width="22" height="14" rx="4" fill="#0f172a"/><rect x="74" y="56" width="22" height="14" rx="4" fill="#0f172a"/><line x1="66" y1="61" x2="74" y2="61" stroke="#0f172a" stroke-width="3"/><path d="M56 82 Q70 94 84 82" stroke="#78350f" stroke-width="4" fill="none" stroke-linecap="round"/><path class="anim-sweat" d="M104 48 Q109 58 104 62 Q99 58 104 48 Z" fill="#38bdf8"/></svg>` },
  rainy: { title: "Raincloud", caption: "Steady showers moving through—keep an umbrella handy.", svg: `<svg viewBox="0 0 140 140" class="w-24 h-24 anim-float"><path d="M38 88 H104 A22 22 0 0 0 100 45 A28 28 0 0 0 47 38 A24 24 0 0 0 38 88 Z" fill="#94a3b8"/><path d="M40 84 H102 A20 20 0 0 0 98 46 A25 25 0 0 0 49 40 A21 21 0 0 0 40 84 Z" fill="#cbd5e1"/><circle cx="57" cy="60" r="4" fill="#1e293b"/><circle cx="83" cy="60" r="4" fill="#1e293b"/><path d="M60 76 Q70 67 80 76" stroke="#1e293b" stroke-width="3.5" fill="none" stroke-linecap="round"/><rect class="anim-tear" x="54" y="65" width="5" height="18" rx="2.5" fill="#38bdf8"/><rect class="anim-tear" x="81" y="65" width="5" height="18" rx="2.5" fill="#38bdf8"/></svg>` },
  storm: { title: "Thundercloud", caption: "Active lightning and thunder in the area—stay indoors.", svg: `<svg viewBox="0 0 140 140" class="w-24 h-24 anim-float"><path d="M36 84 H106 A22 22 0 0 0 102 42 A28 28 0 0 0 46 35 A24 24 0 0 0 36 84 Z" fill="#334155"/><path d="M50 54 L62 60 L50 66" stroke="#f8fafc" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M90 54 L78 60 L90 66" stroke="#f8fafc" stroke-width="3" fill="none" stroke-linecap="round"/><ellipse cx="70" cy="72" rx="8" ry="6" fill="#0f172a"/><polygon class="anim-bolt" points="72,82 58,104 70,104 62,128 88,98 74,98" fill="#facc15"/></svg>` },
  snow: { title: "Snowman", caption: "Freezing temperatures and snow—bundle up in warm layers.", svg: `<svg viewBox="0 0 140 140" class="w-24 h-24 anim-shiver"><circle cx="70" cy="96" r="28" fill="#f8fafc"/><circle cx="70" cy="54" r="20" fill="#ffffff"/><rect x="52" y="70" width="36" height="8" rx="4" fill="#ef4444"/><rect x="76" y="74" width="8" height="20" rx="3" fill="#dc2626"/><circle cx="63" cy="49" r="3" fill="#0f172a"/><circle cx="77" cy="49" r="3" fill="#0f172a"/><polygon points="70,53 88,57 70,60" fill="#f97316"/><path d="M60 63 L64 61 L68 63 L72 61 L76 63 L80 61" stroke="#0f172a" stroke-width="2" fill="none"/></svg>` },
  windy: { title: "Gusty Gale Cloud", caption: "Breezy to gusty winds—secure loose outdoor gear.", svg: `<svg viewBox="0 0 140 140" class="w-24 h-24 anim-float"><path d="M34 84 H98 A20 20 0 0 0 94 45 A26 26 0 0 0 44 38 A22 22 0 0 0 34 84 Z" fill="#e2e8f0"/><path class="anim-toupee" d="M52 24 Q70 10 88 24 Q70 28 52 24 Z" fill="#78350f"/><circle cx="58" cy="56" r="3.5" fill="#0f172a"/><circle cx="76" cy="56" r="3.5" fill="#0f172a"/><circle cx="84" cy="68" r="5" fill="#0f172a"/><path d="M94 68 H126 M98 76 H132" stroke="#38bdf8" stroke-width="3" stroke-linecap="round"/></svg>` },
  cloudy: { title: "Cumulus Cloud", caption: "Partly to mostly cloudy skies with filtered sunlight.", svg: `<svg viewBox="0 0 140 140" class="w-24 h-24 anim-float"><path d="M36 88 H106 A23 23 0 0 0 102 44 A29 29 0 0 0 46 37 A24 24 0 0 0 36 88 Z" fill="#e2e8f0"/><circle cx="58" cy="60" r="4" fill="#1e293b"/><circle cx="84" cy="60" r="4" fill="#1e293b"/><path d="M62 72 Q71 79 80 72" stroke="#1e293b" stroke-width="3.5" fill="none" stroke-linecap="round"/></svg>` }
};

const canvas = document.getElementById("weather-canvas");
const ctx = canvas.getContext("2d");
let particles = [];
let currentParticleMode = "sunny";
function resizeCanvas() { canvas.width = window.innerWidth; canvas.height = window.innerHeight; }
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

function initParticles(mode) {
  currentParticleMode = mode;
  particles = [];
  const count = mode === "rainy" || mode === "storm" ? 90 : mode === "snow" ? 65 : mode === "windy" ? 40 : 25;
  for (let i = 0; i < count; i++) {
    particles.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: Math.random() * 3 + 1.5,
      vx: mode === "windy" ? Math.random() * 7 + 5 : mode === "rainy" || mode === "storm" ? -1.5 : (Math.random() - 0.5) * 0.8,
      vy: mode === "rainy" || mode === "storm" ? Math.random() * 9 + 8 : mode === "snow" ? Math.random() * 2 + 1 : -0.4,
      len: Math.random() * 16 + 10
    });
  }
}
function animateParticles() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  particles.forEach((p) => {
    if (currentParticleMode === "rainy" || currentParticleMode === "storm") {
      ctx.strokeStyle = "rgba(147, 197, 253, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.vx * 2, p.y + p.len); ctx.stroke();
    } else if (currentParticleMode === "snow") {
      ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    } else if (currentParticleMode === "windy") {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 35, p.y); ctx.stroke();
    } else {
      ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 1.4, 0, Math.PI * 2); ctx.fill();
    }
    p.x += p.vx; p.y += p.vy;
    if (p.y > canvas.height) { p.y = -10; p.x = Math.random() * canvas.width; }
    if (p.y < -15) { p.y = canvas.height + 10; }
    if (p.x > canvas.width) { p.x = -20; }
    if (p.x < -20) { p.x = canvas.width + 20; }
  });
  requestAnimationFrame(animateParticles);
}
animateParticles();

function describeWMO(code) {
  if (code === 0) return "Clear Sky";
  if ([1, 2].includes(code)) return "Partly Cloudy";
  if (code === 3) return "Overcast";
  if ([45, 48].includes(code)) return "Foggy";
  if ([51, 53, 55, 56, 57].includes(code)) return "Light Drizzle";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "Rain Showers";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "Snowfall";
  if ([95, 96, 99].includes(code)) return "Thunderstorm";
  return "Variable Sky";
}
function wmoEmoji(code, isDay = 1) {
  if (code === 0) return isDay ? "☀️" : "🌙";
  if ([1, 2].includes(code)) return isDay ? "⛅" : "☁️";
  if (code === 3) return "☁️";
  if ([45, 48].includes(code)) return "🌫️";
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) return "🌧️";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "❄️";
  if ([95, 96, 99].includes(code)) return "⛈️";
  return "🌤️";
}
function formatTemp(tempF) { return useFahrenheit ? `${Math.round(tempF)}°` : `${Math.round(((tempF - 32) * 5) / 9)}°`; }
function formatSpeed(mph) { return useFahrenheit ? `${Math.round(mph)} mph` : `${Math.round(mph * 1.60934)} km/h`; }
function getTimeOfDayLabel(iso) {
  const h = new Date(iso).getHours();
  if (h >= 5 && h < 12) return "Morning";
  if (h >= 12 && h < 17) return "Afternoon";
  if (h >= 17 && h < 21) return "Evening";
  return "Night";
}
function formatClock(iso) { return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); }

function renderSolarArc(currentIso, sunriseIso, sunsetIso) {
  if (!sunriseIso || !sunsetIso) return;
  const nowMs = new Date(currentIso).getTime();
  const riseMs = new Date(sunriseIso).getTime();
  const setMs = new Date(sunsetIso).getTime();
  document.getElementById("sunrise-time").textContent = formatClock(sunriseIso);
  document.getElementById("sunset-time").textContent = formatClock(sunsetIso);

  const totalMins = Math.max(1, Math.round((setMs - riseMs) / 60000));
  document.getElementById("daylight-duration").textContent = `${Math.floor(totalMins / 60)}h ${totalMins % 60}m`;

  const clamped = Math.min(1, Math.max(0, (nowMs - riseMs) / Math.max(1, setMs - riseMs)));
  const angle = Math.PI * (1 - clamped);
  const cx = 150 + 120 * Math.cos(angle);
  const cy = 115 - 100 * Math.sin(angle);
  document.getElementById("solar-orb").setAttribute("transform", `translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`);
  document.getElementById("solar-progress-arc").setAttribute("stroke-dashoffset", (350 * (1 - clamped)).toFixed(1));

  const goldenStart = setMs - 3600000;
  const badge = document.getElementById("golden-hour-badge");
  if (nowMs >= goldenStart && nowMs <= setMs) {
    badge.textContent = `✨ Golden Hour Now (${Math.max(1, Math.round((setMs - nowMs) / 60000))}m left)`;
  } else if (nowMs < goldenStart && nowMs >= riseMs) {
    const diff = Math.round((goldenStart - nowMs) / 60000);
    badge.textContent = `📸 Golden Hour in ${Math.floor(diff / 60) > 0 ? Math.floor(diff / 60) + "h " : ""}${diff % 60}m`;
  } else {
    badge.textContent = `🌙 Night • Next Sunrise ${formatClock(sunriseIso)}`;
  }
}

function renderAirQualityAndPollen(airData) {
  if (!airData?.current) return;
  const c = airData.current;
  const aqi = c.us_aqi ?? 0;
  document.getElementById("aq-us-aqi").textContent = aqi;
  document.getElementById("aq-pm25").innerHTML = `${(c.pm2_5 ?? 0).toFixed(1)} <span class="text-xs font-normal text-slate-300">µg/m³</span>`;
  document.getElementById("aq-ozone").innerHTML = `${Math.round(c.ozone ?? 0)} <span class="text-xs font-normal text-slate-300">µg/m³</span>`;

  let label = "Good", cls = "bg-emerald-500/25 border-emerald-400/40 text-emerald-200";
  if (aqi > 150) { label = "Unhealthy"; cls = "bg-rose-500/25 border-rose-400/40 text-rose-200"; }
  else if (aqi > 100) { label = "Sensitive"; cls = "bg-orange-500/25 border-orange-400/40 text-orange-200"; }
  else if (aqi > 50) { label = "Moderate"; cls = "bg-amber-500/25 border-amber-400/40 text-amber-200"; }

  const pill = document.getElementById("aqi-status-pill");
  pill.className = `px-3.5 py-1 rounded-full border text-xs font-bold ${cls}`;
  pill.textContent = `US AQI: ${aqi} (${label})`;

  const fmt = (v) => (v === null || v === undefined ? "0.0" : v.toFixed(1));
  document.getElementById("pollen-grass").textContent = fmt(c.grass_pollen);
  document.getElementById("pollen-birch").textContent = fmt(c.birch_pollen);
  document.getElementById("pollen-ragweed").textContent = fmt(c.ragweed_pollen);
  document.getElementById("pollen-alder").textContent = fmt(c.alder_pollen);
  document.getElementById("pollen-olive").textContent = fmt(c.olive_pollen);
  document.getElementById("pollen-mugwort").textContent = fmt(c.mugwort_pollen);
}

function renderSavedCities() {
  document.getElementById("saved-cities-list").innerHTML = savedCities
    .map((city, i) => {
      const isCur = Math.abs(city.lat - currentLocation.lat) < 0.05 && Math.abs(city.lon - currentLocation.lon) < 0.05;
      return `<div class="shrink-0 inline-flex items-center rounded-full border ${isCur ? "bg-white text-slate-900 border-white font-bold" : "bg-white/10 hover:bg-white/20 text-white border-white/15"} text-xs transition"><button onclick="loadSavedCity(${i})" class="pl-3 pr-2 py-1.5">📍 ${city.name}</button><button onclick="removeSavedCity(${i})" class="pr-2.5 pl-1 py-1.5 opacity-60 hover:opacity-100">×</button></div>`;
    })
    .join("");
}
window.loadSavedCity = (i) => {
  if (savedCities[i]) {
    activeOverrideMode = "live";
    updateModeButtons();
    loadAllLocationData(savedCities[i].lat, savedCities[i].lon, savedCities[i].name, savedCities[i].country);
  }
};
window.removeSavedCity = (i) => {
  savedCities.splice(i, 1);
  localStorage.setItem("skyweather_saved_cities", JSON.stringify(savedCities));
  renderSavedCities();
  populateCompareDropdown();
};
document.getElementById("save-current-btn").addEventListener("click", () => {
  if (!savedCities.some((c) => Math.abs(c.lat - currentLocation.lat) < 0.05 && Math.abs(c.lon - currentLocation.lon) < 0.05)) {
    savedCities.unshift({ ...currentLocation });
    localStorage.setItem("skyweather_saved_cities", JSON.stringify(savedCities));
    renderSavedCities();
    populateCompareDropdown();
  }
});

const comparePanel = document.getElementById("compare-panel");
const compareSelect = document.getElementById("compare-select");
function populateCompareDropdown() {
  compareSelect.innerHTML = `<option value="">Choose a pinned city to compare...</option>` + savedCities.map((c, idx) => `<option value="${idx}">${c.name}, ${c.country}</option>`).join("");
}
document.getElementById("compare-toggle").addEventListener("click", () => {
  comparePanel.classList.toggle("hidden");
  if (!comparePanel.classList.contains("hidden")) {
    populateCompareDropdown();
    if (!compareTargetCity && savedCities.length > 1) {
      loadComparisonCity(savedCities.find((c) => c.name !== currentLocation.name) || savedCities[0]);
    } else renderComparisonCards();
  }
});
document.getElementById("close-compare-btn").addEventListener("click", () => comparePanel.classList.add("hidden"));
compareSelect.addEventListener("change", (e) => { if (e.target.value !== "") loadComparisonCity(savedCities[Number(e.target.value)]); });
async function loadComparisonCity(city) {
  compareTargetCity = city;
  const [wRes, aRes] = await Promise.all([
    fetch(`https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto`),
    fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${city.lat}&longitude=${city.lon}&current=us_aqi`)
  ]);
  compareWeatherData = await wRes.json();
  compareAirData = await aRes.json();
  renderComparisonCards();
}
function renderComparisonCards() {
  const build = (loc, w, a, tag) => !loc || !w?.current
    ? `<div class="bg-white/10 rounded-2xl p-4 flex items-center justify-center text-sm text-slate-300">Select a city above</div>`
    : `<div class="bg-slate-950/40 border border-white/15 rounded-2xl p-4"><div class="flex items-center justify-between mb-2"><span class="text-[11px] uppercase font-bold text-sky-300">${tag}</span><span class="text-xs px-2.5 py-0.5 rounded-full bg-white/10">US AQI: ${a?.current?.us_aqi ?? "--"}</span></div><div class="flex items-center justify-between"><div><h4 class="text-xl font-bold">${loc.name}</h4><p class="text-xs text-slate-300">${wmoEmoji(w.current.weather_code, w.current.is_day)} ${describeWMO(w.current.weather_code)}</p></div><div class="text-right"><p class="text-3xl font-extrabold">${formatTemp(w.current.temperature_2m)}</p><p class="text-xs text-slate-300">Feels ${formatTemp(w.current.apparent_temperature)}</p></div></div></div>`;
  document.getElementById("compare-grid").innerHTML = build(currentLocation, currentWeatherData, currentAirData, "Active") + build(compareTargetCity, compareWeatherData, compareAirData, "Challenger");
}

function applyVisualMode(mode, isDay = 1) {
  document.body.className = "";
  if (mode === "storm") document.body.classList.add("theme-storm");
  else if (mode === "rainy") document.body.classList.add("theme-rainy");
  else if (mode === "snow") document.body.classList.add("theme-snow");
  else if (mode === "windy") document.body.classList.add("theme-windy");
  else if (mode === "cloudy") document.body.classList.add("theme-cloudy");
  else document.body.classList.add(isDay ? "theme-sunny" : "theme-night");

  const m = MASCOTS[mode] || MASCOTS.sunny;
  document.getElementById("mascot-container").innerHTML = m.svg;
  document.getElementById("mascot-title").textContent = m.title;
  document.getElementById("mascot-caption").textContent = m.caption;
  initParticles(mode);
  soundEngine.playSoundscape(mode);
}

function deriveModeFromWeather(code, windMph, tempF) {
  if ([95, 96, 99].includes(code)) return "storm";
  if ([71, 73, 75, 77, 85, 86].includes(code) || tempF <= 33) return "snow";
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "rainy";
  if (windMph >= 20) return "windy";
  if ([1, 2, 3, 45, 48].includes(code)) return "cloudy";
  return "sunny";
}

function renderDashboard() {
  if (!currentWeatherData) return;
  const { current, hourly, daily } = currentWeatherData;
  const tempF = current.temperature_2m;
  const feelsF = current.apparent_temperature;
  const humidity = current.relative_humidity_2m;
  const windMph = current.wind_speed_10m;
  const windDeg = current.wind_direction_10m ?? 0;
  const clouds = current.cloud_cover ?? 0;
  const pressure = current.surface_pressure;
  const code = current.weather_code;
  const isDay = current.is_day;
  const timeOfDay = getTimeOfDayLabel(current.time);

  const hIdx = hourly.time.findIndex((t) => t.slice(0, 13) === current.time.slice(0, 13));
  const idx = hIdx >= 0 ? hIdx : 0;
  const uv = hourly.uv_index[idx] ?? 0;
  const rainProb = hourly.precipitation_probability[idx] ?? 0;
  const visMeters = hourly.visibility[idx] ?? 16093;
  const dewF = hourly.dew_point_2m?.[idx] ?? (tempF - ((100 - humidity) / 5));

  document.getElementById("location-name").textContent = `${currentLocation.name}, ${currentLocation.country}`;
  document.getElementById("local-time").textContent = `Local Time: ${current.time.replace("T", " • ")} (${timeOfDay})`;
  document.getElementById("condition-badge").textContent = `${wmoEmoji(code, isDay)} ${describeWMO(code)}`;
  document.getElementById("current-temp").textContent = formatTemp(tempF);
  document.getElementById("feels-like").textContent = `Feels like ${formatTemp(feelsF)}`;

  document.getElementById("metric-humidity").textContent = `${humidity}%`;
  document.getElementById("metric-dewpoint").textContent = formatTemp(dewF);
  document.getElementById("metric-comfort").textContent = getDewPointComfort(dewF);
  document.getElementById("metric-wind").textContent = formatSpeed(windMph);
  document.getElementById("metric-wind-dir").textContent = `${degreesToCardinal(windDeg)} (${Math.round(windDeg)}°)`;
  document.getElementById("wind-arrow").setAttribute("transform", `rotate(${windDeg} 32 32)`);
  document.getElementById("metric-uv").textContent = uv.toFixed(1);
  document.getElementById("metric-rain").textContent = `${rainProb}%`;
  document.getElementById("metric-pressure").textContent = `${Math.round(pressure)} hPa`;
  document.getElementById("metric-visibility").textContent = useFahrenheit ? `${(visMeters / 1609.34).toFixed(1)} mi` : `${(visMeters / 1000).toFixed(1)} km`;

  renderWeatherAlert(code, tempF, windMph, uv);
  renderAdvisorAndMoon(current, uv, rainProb, clouds);
  renderTrendChart(hourly, idx);
  renderSolarArc(current.time, daily.sunrise?.[0], daily.sunset?.[0]);
  renderAirQualityAndPollen(currentAirData);
  renderSavedCities();
  if (!comparePanel.classList.contains("hidden")) renderComparisonCards();

  if (activeOverrideMode === "live") {
    applyVisualMode(deriveModeFromWeather(code, windMph, tempF), isDay);
  } else {
    applyVisualMode(activeOverrideMode, 1);
  }

  document.getElementById("hourly-list").innerHTML = Array.from({ length: Math.min(24, hourly.time.length - idx) }, (_, offset) => {
    const i = idx + offset;
    return `<div class="shrink-0 w-24 bg-white/10 border border-white/10 rounded-2xl p-3 text-center"><p class="text-xs text-slate-300 font-medium">${offset === 0 ? "Now" : hourly.time[i].slice(11, 16)}</p><div class="text-2xl my-1.5">${wmoEmoji(hourly.weather_code[i], 1)}</div><p class="text-base font-bold">${formatTemp(hourly.temperature_2m[i])}</p><p class="text-[11px] text-sky-300 mt-0.5">💧 ${hourly.precipitation_probability[i]}%</p></div>`;
  }).join("");

  document.getElementById("daily-list").innerHTML = daily.time.map((dayStr, d) => {
    const label = d === 0 ? "Today" : new Date(dayStr + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    return `<div class="py-3 flex items-center justify-between gap-2 text-sm"><span class="font-semibold w-32">${label}</span><span class="flex items-center gap-2 text-slate-200"><span class="text-xl">${wmoEmoji(daily.weather_code[d], 1)}</span><span class="hidden sm:inline">${describeWMO(daily.weather_code[d])}</span></span><span class="text-sky-300 text-xs font-medium">💧 ${daily.precipitation_probability_max[d]}%</span><div class="font-bold text-right w-24"><span>${formatTemp(daily.temperature_2m_max[d])}</span><span class="text-slate-400 font-normal ml-1.5">${formatTemp(daily.temperature_2m_min[d])}</span></div></div>`;
  }).join("");
}

async function loadAllLocationData(lat, lon, name, country) {
  currentLocation = { lat, lon, name, country };
  const locEl = document.getElementById("location-name");
  locEl.textContent = "Loading forecast...";
  initRadarMap(lat, lon);

  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,dew_point_2m,precipitation_probability,weather_code,visibility,uv_index&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto`;
  const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5,ozone,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen&timezone=auto`;

  try {
    const [wRes, aRes] = await Promise.all([fetch(weatherUrl), fetch(airUrl)]);
    if (!wRes.ok) throw new Error(`HTTP ${wRes.status}`);
    currentWeatherData = await wRes.json();
    currentAirData = aRes.ok ? await aRes.json() : null;
    locEl.onclick = null;
    locEl.classList.remove("cursor-pointer", "underline");
    renderDashboard();

    // Load historical comparison for today's date
    const { current, daily } = currentWeatherData;
    loadHistoricalComparison(
      lat,
      lon,
      current.time,
      daily.temperature_2m_max[0],
      daily.temperature_2m_min[0],
      daily.weather_code[0]
    );
  } catch (err) {
    locEl.textContent = "Network Error — Click to Retry";
    locEl.classList.add("cursor-pointer", "underline");
    locEl.onclick = () => loadAllLocationData(lat, lon, name, country);
    document.getElementById("local-time").textContent = `Could not reach Open-Meteo (${err.message}).`;
  }
}

// =========================================================================
// 12. EXACT GEOLOCATION & REVERSE GEOCODING
// =========================================================================
async function reverseGeocodeCoords(lat, lon) {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=14`
    );
    if (!res.ok) throw new Error("Reverse geocode failed");
    const data = await res.json();
    const addr = data.address || {};
    const placeName =
      addr.neighbourhood ||
      addr.suburb ||
      addr.city ||
      addr.town ||
      addr.village ||
      data.name ||
      `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`;
    const regionOrCountry = addr.state || addr.country || "GPS";
    return { name: placeName, country: regionOrCountry };
  } catch (e) {
    return { name: `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`, country: "Exact GPS" };
  }
}

function requestExactLocation(onFallback) {
  if (!navigator.geolocation) {
    if (onFallback) onFallback();
    return;
  }
  document.getElementById("location-name").textContent = "Getting exact GPS...";
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const { latitude, longitude } = pos.coords;
      const place = await reverseGeocodeCoords(latitude, longitude);
      activeOverrideMode = "live";
      updateModeButtons();
      loadAllLocationData(latitude, longitude, place.name, place.country);
    },
    () => {
      if (onFallback) {
        onFallback();
      } else {
        alert("Location access denied or timed out. Search for a city or enable GPS permissions.");
      }
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

// =========================================================================
// 13. SEARCH AUTOCOMPLETE, GPS BUTTON, PLAYGROUND & KEYBOARD SHORTCUTS
// =========================================================================
const cityInput = document.getElementById("city-input");
const searchResults = document.getElementById("search-results");
let searchTimeout = null;

cityInput.addEventListener("input", () => {
  clearTimeout(searchTimeout);
  const q = cityInput.value.trim();
  if (q.length < 2) { searchResults.classList.add("hidden"); return; }
  searchTimeout = setTimeout(async () => {
    try {
      const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`);
      const data = await res.json();
      if (!data.results?.length) {
        searchResults.innerHTML = `<div class="p-3.5 text-sm text-slate-400">No cities found for "${q}"</div>`;
        searchResults.classList.remove("hidden");
        return;
      }
      searchResults.innerHTML = data.results.map((p) => `<button type="button" class="w-full text-left px-4 py-3 hover:bg-white/10 transition flex items-center justify-between border-b border-white/10 last:border-none" onclick="selectCity(${p.latitude}, ${p.longitude}, '${p.name.replace(/'/g, "\\'")}', '${(p.country || "").replace(/'/g, "\\'")}')"><div><div class="font-bold text-white text-sm">${p.name}</div><div class="text-xs text-slate-400">${[p.admin1, p.country].filter(Boolean).join(", ")}</div></div><span class="text-xs text-slate-400 font-mono">${p.latitude.toFixed(1)}°, ${p.longitude.toFixed(1)}°</span></button>`).join("");
      searchResults.classList.remove("hidden");
    } catch (e) {}
  }, 280);
});

window.selectCity = (lat, lon, name, country) => {
  cityInput.value = "";
  searchResults.classList.add("hidden");
  activeOverrideMode = "live";
  updateModeButtons();
  loadAllLocationData(lat, lon, name, country);
};
document.addEventListener("click", (e) => { if (!e.target.closest(".search-container")) searchResults.classList.add("hidden"); });

document.getElementById("geo-btn").addEventListener("click", () => requestExactLocation(null));

document.getElementById("unit-toggle").addEventListener("click", () => {
  useFahrenheit = !useFahrenheit;
  renderDashboard();
  if (currentWeatherData) {
    const { current, daily } = currentWeatherData;
    loadHistoricalComparison(
      currentLocation.lat,
      currentLocation.lon,
      current.time,
      daily.temperature_2m_max[0],
      daily.temperature_2m_min[0],
      daily.weather_code[0]
    );
  }
});

function updateModeButtons() {
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.className = btn.dataset.mode === activeOverrideMode
      ? "mode-btn px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white text-slate-900 shadow transition"
      : "mode-btn px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/10 hover:bg-white/20 text-white transition";
  });
}
document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => { activeOverrideMode = btn.dataset.mode; updateModeButtons(); renderDashboard(); });
});

document.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    if (e.key === "Escape") document.activeElement.blur();
    return;
  }
  if (e.key === "/") { e.preventDefault(); cityInput.focus(); }
  else if (e.key.toLowerCase() === "m") { soundEngine.toggle(); syncAudioButtons(); }
  else if (e.key.toLowerCase() === "u") { document.getElementById("unit-toggle").click(); }
  else if (e.key.toLowerCase() === "v") { speakForecast(); }
});

// --- Initial Startup ---
applyVisualMode("sunny", 1);
renderSavedCities();
populateCompareDropdown();
requestExactLocation(() => {
  loadAllLocationData(FALLBACK_LOCATION.lat, FALLBACK_LOCATION.lon, FALLBACK_LOCATION.name, FALLBACK_LOCATION.country);
});