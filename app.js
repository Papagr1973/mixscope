const trackInput = document.querySelector("#track-input");
const projectInput = document.querySelector("#project-input");
const projectNotice = document.querySelector("#project-notice");
const trackList = document.querySelector("#track-list");
const trackCount = document.querySelector("#track-count");
const trackDrop = document.querySelector("#track-drop");
const customRoleSuggestions = document.querySelector("#custom-role-suggestions");
const customRoleNames = new Set();
const trackRecords = [];
const adviceStates = new Map();
let nextTrackId = 0;
let projectReady = false;
const LOCAL_PROJECT_KEY = "mixscope.project.v1";
let decodeQueue = Promise.resolve();
const trackRoles = ["Voix", "Bass", "Guitare", "Batterie", "Kick", "Snare", "Claviers", "Cordes", "Vents", "Cuivres", "Chœurs"];
const roleFamilies = ["Vents", "Cordes", "Cuivres", "Claviers", "Percussions", "Voix", "Autre"];
const FFT_SIZE = 4096;
const FREQUENCY_ZONES = [
  { name: "Sub", min: 20, max: 60, className: "sub" },
  { name: "Bass", min: 60, max: 120, className: "bass" },
  { name: "Low-Mid", min: 120, max: 300, className: "lowmid" },
  { name: "Mid", min: 300, max: 2000, className: "mid" },
  { name: "Presence", min: 2000, max: 5000, className: "presence" },
  { name: "Brilliance", min: 5000, max: 10000, className: "brilliance" },
  { name: "Air", min: 10000, max: Infinity, className: "air" }
];
const SEVERITY_LABELS = { forte: "fort", moyenne: "moyen", légère: "léger" };
const SEVERITY_CUTS = { légère: "-1 à -2 dB", moyenne: "-2 à -3 dB", forte: "-3 à -5 dB" };
const ZONE_STARTING_POINTS = {
  Sub: { center: "40 Hz" },
  Bass: { center: "90 Hz" },
  "Low-Mid": { center: "200 Hz" },
  Mid: { center: "800 Hz" },
  Presence: { center: "3,5 kHz" },
  Brilliance: { center: "7 kHz" },
  Air: { highShelf: true }
};
const STYLE_PROFILES = {
  Rock: {
    priorityRoles: ["Batterie", "Guitare", "Voix"],
    target: "Voix intégrée au groupe, soutenue par la batterie et les guitares.",
    statements: [
      "Gardez la voix lisible sans la détacher de l’ensemble.",
      "Laissez la batterie et les guitares porter l’énergie du morceau.",
      "Une certaine densité dans les bas-médiums peut participer à la couleur."
    ]
  },
  Pop: {
    priorityRoles: ["Voix", "Kick", "Bass"],
    target: "Paroles claires, grave propre et dynamique maîtrisée.",
    statements: [
      "Placez la voix au premier plan tout en gardant les paroles naturelles.",
      "Gardez le kick et la basse distincts pour préserver un grave propre.",
      "Visez une dynamique régulière sans effacer les attaques."
    ]
  },
  Rap: {
    priorityRoles: ["Voix", "Kick", "Bass"],
    target: "Voix, kick et basse au premier plan ; Sub/Bass dominant et centre resserré.",
    statements: [
      "Gardez les paroles nettes et présentes.",
      "Donnez au Sub/Bass l’assise du morceau sans brouiller le kick.",
      "Conservez un centre solide pour la voix, le kick et le grave."
    ]
  },
  Folk: {
    priorityRoles: ["Voix", "Guitare", "Cordes"],
    target: "Voix et instruments acoustiques devant, avec une dynamique large.",
    statements: [
      "Laissez la voix et les instruments acoustiques respirer ensemble.",
      "Préservez les nuances et les écarts naturels de niveau.",
      "Une chaleur modérée dans les bas-médiums peut convenir."
    ]
  },
  Métal: {
    priorityRoles: ["Guitare", "Batterie", "Bass"],
    target: "Guitares et batterie devant, avec des bas-médiums étroitement contrôlés.",
    statements: [
      "Contrôlez fortement la zone Low-Mid pour limiter l’accumulation.",
      "Préservez les attaques de guitare et de batterie dans la densité.",
      "Gardez la basse lisible sans épaissir davantage les bas-médiums."
    ]
  },
  Électronique: {
    priorityRoles: ["Kick", "Bass", "Claviers"],
    target: "Kick et basse portent le groove ; Sub centré et éléments stéréo larges.",
    statements: [
      "Gardez le Sub propre et centré.",
      "Élargissez les éléments stéréo sans brouiller le centre du grave.",
      "Faites primer la relation kick-basse pour préserver le groove."
    ]
  }
};

function isWav(file) {
  return file.name.toLowerCase().endsWith(".wav") || file.type === "audio/wav";
}

function formatBytes(bytes) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} Ko`
    : `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function updateTrackCount() {
  const count = trackList.querySelectorAll(".track-item").length;
  trackCount.textContent = `${count} ${count > 1 ? "PISTES" : "PISTE"}`;
  if (count === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-track";
    empty.textContent = "Vos pistes apparaîtront ici.";
    trackList.replaceChildren(empty);
  }
}

function displayDb(value) {
  return value === 0 ? "−∞ dBFS" : `${(20 * Math.log10(value)).toFixed(2)} dBFS`;
}

function calculateMeasurements(buffer) {
  let peak = 0;
  let sumSquares = 0;
  let sampleCount = 0;
  let silentSamples = 0;
  let clippedSamples = 0;
  const silenceThreshold = 10 ** (-60 / 20);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < samples.length; i += 1) {
      const magnitude = Math.abs(samples[i]);
      if (magnitude > peak) peak = magnitude;
      sumSquares += samples[i] * samples[i];
      if (magnitude < silenceThreshold) silentSamples += 1;
      if (magnitude >= 0.999) clippedSamples += 1;
      sampleCount += 1;
    }
  }
  const rms = sampleCount ? Math.sqrt(sumSquares / sampleCount) : 0;
  return {
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    peak: displayDb(peak),
    rms: displayDb(rms),
    crest: rms === 0 ? "—" : `${(20 * Math.log10(peak / rms)).toFixed(2)} dB`,
    silence: sampleCount ? `${(100 * silentSamples / sampleCount).toFixed(2)} %` : "—",
    clipped: clippedSamples
  };
}

function fft(real, imaginary) {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i += 1) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imaginary[i], imaginary[j]] = [imaginary[j], imaginary[i]];
    }
  }
  for (let length = 2; length <= size; length <<= 1) {
    const angle = -2 * Math.PI / length;
    const stepReal = Math.cos(angle);
    const stepImaginary = Math.sin(angle);
    for (let start = 0; start < size; start += length) {
      let twiddleReal = 1;
      let twiddleImaginary = 0;
      for (let offset = 0; offset < length / 2; offset += 1) {
        const even = start + offset;
        const odd = even + length / 2;
        const oddReal = real[odd] * twiddleReal - imaginary[odd] * twiddleImaginary;
        const oddImaginary = real[odd] * twiddleImaginary + imaginary[odd] * twiddleReal;
        real[odd] = real[even] - oddReal;
        imaginary[odd] = imaginary[even] - oddImaginary;
        real[even] += oddReal;
        imaginary[even] += oddImaginary;
        const nextReal = twiddleReal * stepReal - twiddleImaginary * stepImaginary;
        twiddleImaginary = twiddleReal * stepImaginary + twiddleImaginary * stepReal;
        twiddleReal = nextReal;
      }
    }
  }
}

async function calculateFrequencyShares(buffer) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
  const frameCount = Math.max(0, Math.floor((buffer.length - FFT_SIZE) / (FFT_SIZE / 2)) + 1);
  const binEnergies = new Float64Array(FFT_SIZE / 2 + 1);
  const real = new Float64Array(FFT_SIZE);
  const imaginary = new Float64Array(FFT_SIZE);
  const hann = Float64Array.from({ length: FFT_SIZE }, (_, index) =>
    0.5 * (1 - Math.cos(2 * Math.PI * index / (FFT_SIZE - 1))));
  let analyzedFrames = 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const offset = frame * FFT_SIZE / 2;
    let silent = true;
    for (let index = 0; index < FFT_SIZE; index += 1) {
      let sample = 0;
      for (const channel of channels) sample += channel[offset + index];
      sample /= channels.length;
      if (sample !== 0) silent = false;
      real[index] = sample * hann[index];
      imaginary[index] = 0;
    }
    if (!silent) {
      fft(real, imaginary);
      for (let bin = 0; bin < binEnergies.length; bin += 1) {
        binEnergies[bin] += real[bin] * real[bin] + imaginary[bin] * imaginary[bin];
      }
      analyzedFrames += 1;
    }
    if ((frame + 1) % 16 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const zoneEnergies = FREQUENCY_ZONES.map((zone) => {
    let energy = 0;
    for (let bin = 0; bin < binEnergies.length; bin += 1) {
      const frequency = bin * buffer.sampleRate / FFT_SIZE;
      if (frequency >= zone.min && frequency < zone.max) energy += binEnergies[bin];
    }
    return energy;
  });
  const totalEnergy = zoneEnergies.reduce((total, energy) => total + energy, 0);
  if (!analyzedFrames || totalEnergy === 0) return FREQUENCY_ZONES.map(() => 0);
  return zoneEnergies.map((energy) => energy / totalEnergy * 100);
}

function trackRole(record) {
  if (record.role.value === "other") {
    const name = record.customName.value.trim();
    const family = record.family.value;
    return name ? `${name}${family ? ` (${family})` : ""}` : "Autre";
  }
  return record.role.value || "—";
}

function updateStylePriorities() {
  const profile = STYLE_PROFILES[document.querySelector("#style").value];
  document.querySelector("#priority-target").textContent = profile.target;
  const roles = document.querySelector("#priority-roles");
  roles.replaceChildren();
  for (const role of profile.priorityRoles) {
    const item = document.createElement("li");
    item.textContent = role;
    roles.append(item);
  }
  const statements = document.querySelector("#priority-statements");
  statements.replaceChildren();
  for (const statement of profile.statements) {
    const item = document.createElement("li");
    item.textContent = statement;
    statements.append(item);
  }
}

function rolePriority(record) {
  const priorities = STYLE_PROFILES[document.querySelector("#style").value].priorityRoles;
  const role = trackRole(record);
  const index = priorities.findIndex((priority) => role === priority || role.endsWith(` (${priority})`));
  return index < 0 ? priorities.length : index;
}

function rolePairPriority(finding) {
  return [rolePriority(finding.first), rolePriority(finding.second)].sort((a, b) => a - b);
}

function compareFindingPriority(first, second) {
  const firstPair = rolePairPriority(first);
  const secondPair = rolePairPriority(second);
  return firstPair[0] - secondPair[0] || firstPair[1] - secondPair[1];
}

function adviceKey(first, second, zoneName) {
  const pair = [trackRole(first), trackRole(second)].sort((a, b) => a.localeCompare(b, "fr"));
  return JSON.stringify([pair, zoneName]);
}

function currentProjectData() {
  const tracks = trackRecords.filter((record) => record.item.isConnected).map((record) => {
    let role;
    if (record.role.value === "other") {
      role = { type: "custom", name: record.customName.value.trim(), family: record.family.value };
    } else if (record.role.value) {
      role = { type: "standard", name: record.role.value };
    } else {
      role = { type: "none" };
    }
    return {
      name: record.file.name,
      role,
      metrics: record.metrics,
      frequencyShares: record.frequencyShares || null
    };
  });
  const adviceStatesByRole = {};
  for (const [key, state] of adviceStates) adviceStatesByRole[key] = state;
  return {
    schemaVersion: 1,
    projectName: document.querySelector('[aria-label="Nom du projet"]').value,
    analyzedVersion: document.querySelector('[aria-label="Version analysée"]').value,
    style: document.querySelector("#style").value,
    duration: document.querySelector("#duration").value,
    markers: Array.from(document.querySelector("#marker-list").children, (marker) => ({
      name: marker.querySelector("span").textContent,
      time: marker.querySelector("time").textContent
    })),
    tracks,
    adviceStates: adviceStatesByRole
  };
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateProjectData(data) {
  if (!isObject(data) || data.schemaVersion !== 1 ||
      typeof data.projectName !== "string" || typeof data.analyzedVersion !== "string" ||
      typeof data.style !== "string" || typeof data.duration !== "string" ||
      !Array.isArray(data.markers) || !Array.isArray(data.tracks) || !isObject(data.adviceStates)) {
    throw new Error("Structure de projet invalide.");
  }
  if (!Array.from(document.querySelector("#style").options).some((option) => option.value === data.style)) {
    throw new Error("Style de référence non reconnu.");
  }
  for (const marker of data.markers) {
    if (!isObject(marker) || typeof marker.name !== "string" || typeof marker.time !== "string") {
      throw new Error("Un repère de section est invalide.");
    }
  }
  for (const track of data.tracks) {
    if (!isObject(track) || typeof track.name !== "string" || !track.name.trim() || !isObject(track.role)) {
      throw new Error("Une piste du projet est invalide.");
    }
    if (track.role.type === "standard") {
      if (typeof track.role.name !== "string" || !trackRoles.includes(track.role.name)) {
        throw new Error("Un rôle de piste standard est invalide.");
      }
    } else if (track.role.type === "custom") {
      if (typeof track.role.name !== "string" || typeof track.role.family !== "string" ||
          (track.role.family && !roleFamilies.includes(track.role.family))) {
        throw new Error("Un rôle personnalisé est invalide.");
      }
    } else if (track.role.type !== "none") {
      throw new Error("Un type de rôle est invalide.");
    }
    if (track.metrics !== null) {
      const metrics = track.metrics;
      if (!isObject(metrics) || !["duration", "sampleRate", "channels", "clipped"].every((key) =>
        Number.isFinite(metrics[key]) && metrics[key] >= 0) ||
        !["peak", "rms", "crest", "silence"].every((key) => typeof metrics[key] === "string")) {
        throw new Error("Les mesures d’une piste sont invalides.");
      }
    }
    if (track.frequencyShares !== null && (!Array.isArray(track.frequencyShares) ||
        track.frequencyShares.length !== FREQUENCY_ZONES.length ||
        track.frequencyShares.some((share) => !Number.isFinite(share) || share < 0 || share > 100))) {
      throw new Error("Les parts de fréquence d’une piste sont invalides.");
    }
  }
  for (const [key, state] of Object.entries(data.adviceStates)) {
    let keyData;
    try {
      keyData = JSON.parse(key);
    } catch (error) {
      throw new Error("Une clé d’état de conseil est invalide.");
    }
    if (!Array.isArray(keyData) || keyData.length !== 2 ||
        !Array.isArray(keyData[0]) || keyData[0].length !== 2 ||
        keyData[0].some((role) => typeof role !== "string" || !role) ||
        !FREQUENCY_ZONES.some((zone) => zone.name === keyData[1]) ||
        (state !== "to-fix" && state !== "ignored")) {
      throw new Error("Un état de conseil est invalide.");
    }
  }
  return data;
}

function setProjectNotice(message, isError = false) {
  projectNotice.textContent = message;
  projectNotice.classList.toggle("hidden", !message);
  projectNotice.classList.toggle("error", isError);
}

function saveLocalProject() {
  if (!projectReady) return;
  try {
    localStorage.setItem(LOCAL_PROJECT_KEY, JSON.stringify(currentProjectData()));
  } catch (error) {
    setProjectNotice("Enregistrement local impossible. Vérifiez l’espace de stockage du navigateur.", true);
  }
}

function updateMeasurements() {
  const body = document.querySelector("#measurement-rows");
  const zones = document.querySelector("#frequency-measurements");
  const warnings = document.querySelector("#measurement-warnings");
  body.replaceChildren();
  for (const record of trackRecords) {
    if (!record.item.isConnected) continue;
    record.statusLabel.textContent = record.restored ? "Restaurée · sans audio" : record.error || record.status;
    const row = document.createElement("tr");
    const values = [record.file.name, trackRole(record), record.metrics ? `${record.metrics.duration.toFixed(2)} s` : "—",
      record.metrics ? `${record.metrics.sampleRate} Hz` : "—", record.metrics ? record.metrics.channels : "—",
      record.metrics ? record.metrics.peak : "—", record.metrics ? record.metrics.rms : "—",
      record.metrics ? record.metrics.crest : "—", record.metrics ? record.metrics.silence : "—",
      record.metrics ? record.metrics.clipped : "—"];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    const status = document.createElement("td");
    status.className = `measurement-status${record.error ? " error" : ""}`;
    status.textContent = record.error || record.status;
    row.append(status);
    body.append(row);
  }

  zones.replaceChildren();
  for (const record of trackRecords) {
    if (!record.item.isConnected) continue;
    const group = document.createElement("section");
    group.className = "frequency-track";
    const heading = document.createElement("h3");
    heading.textContent = `${record.file.name} · ${trackRole(record)}`;
    group.append(heading);
    for (const [index, zone] of FREQUENCY_ZONES.entries()) {
      const share = record.frequencyShares ? record.frequencyShares[index] : null;
      const row = document.createElement("div");
      row.className = "frequency-measurement";
      const label = document.createElement("span");
      label.className = `freq-dot ${zone.className}`;
      const name = document.createElement("span");
      name.textContent = zone.name;
      const track = document.createElement("div");
      track.className = "frequency-bar-track";
      const bar = document.createElement("div");
      bar.className = `frequency-bar ${zone.className}`;
      bar.style.width = `${share === null ? 0 : share}%`;
      track.append(bar);
      const value = document.createElement("span");
      value.className = "frequency-share";
      value.textContent = share === null ? "—" : `${share.toFixed(1)} %`;
      row.append(label, name, track, value);
      group.append(row);
    }
    zones.append(group);
  }

  warnings.replaceChildren();
  const measured = trackRecords.filter((record) => record.item.isConnected && record.metrics);
  if (new Set(measured.map((record) => record.metrics.sampleRate)).size > 1) {
    const warning = document.createElement("div");
    warning.textContent = "Attention : les pistes n’ont pas toutes la même fréquence d’échantillonnage.";
    warnings.append(warning);
  }
  const durations = measured.map((record) => record.metrics.duration).filter((duration) => duration > 0);
  if (durations.length > 1 && Math.max(...durations) / Math.min(...durations) > 1.1) {
    const warning = document.createElement("div");
    warning.textContent = "Attention : les durées des pistes sont très différentes.";
    warnings.append(warning);
  }
  updateAdvice();
  updateComparison();
  saveLocalProject();
}

function getMaskingFindings(records) {
  const ready = records.filter((record) =>
    record.item.isConnected && record.metrics && record.frequencyShares &&
    record.role && (record.role.value !== "" && (record.role.value !== "other" || record.customName.value.trim())));
  const findings = [];
  for (let firstIndex = 0; firstIndex < ready.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < ready.length; secondIndex += 1) {
      const first = ready[firstIndex];
      const second = ready[secondIndex];
      const candidates = FREQUENCY_ZONES.map((zone, zoneIndex) => ({
        zone,
        firstShare: first.frequencyShares[zoneIndex],
        secondShare: second.frequencyShares[zoneIndex]
      })).filter((item) => item.firstShare >= 25 && item.secondShare >= 25)
        .map((item) => ({
          ...item,
          severity: item.firstShare >= 40 && item.secondShare >= 40 ? "forte"
            : item.firstShare >= 30 && item.secondShare >= 30 ? "moyenne" : "légère",
          rank: item.firstShare >= 40 && item.secondShare >= 40 ? 3
            : item.firstShare >= 30 && item.secondShare >= 30 ? 2 : 1,
          smallerShare: Math.min(item.firstShare, item.secondShare)
        })).sort((a, b) => b.rank - a.rank || b.smallerShare - a.smallerShare);
      if (candidates.length) findings.push({ first, second, ...candidates[0] });
    }
  }
  return findings;
}

function updateAdvice() {
  const view = document.querySelector("#advice-view");
  const empty = document.querySelector("#analysis-empty");
  const tab = document.querySelector(".tab.active");
  if (!view || !tab || tab.dataset.tab !== "analysis") return;
  const readyCount = trackRecords.filter((record) =>
    record.item.isConnected && record.metrics && record.frequencyShares &&
    record.role && record.role.value && (record.role.value !== "other" || record.customName.value.trim())).length;
  view.replaceChildren();
  empty.classList.toggle("hidden", readyCount >= 2);
  view.classList.toggle("hidden", readyCount < 2);
  if (readyCount < 2) {
    document.querySelector("#empty-title").textContent = "Conseils de masquage";
    document.querySelector("#empty-copy").textContent =
      "Décodez au moins deux pistes et choisissez leur rôle pour comparer leurs zones de fréquence.";
    return;
  }
  const findings = getMaskingFindings(trackRecords);
  findings.sort((a, b) => b.rank - a.rank ||
    compareFindingPriority(a, b) ||
    b.smallerShare - a.smallerShare);
  const heading = document.createElement("h2");
  heading.className = "advice-heading";
  heading.textContent = findings.length
    ? `Masquages possibles · ${findings.length} paire${findings.length > 1 ? "s" : ""}`
    : "Aucun masquage fréquentiel détecté";
  view.append(heading);
  if (!findings.length) {
    const note = document.createElement("p");
    note.className = "advice-empty";
    note.textContent = "Aucune paire ne dépasse le seuil de 25 % d’énergie partagée dans une zone.";
    view.append(note);
    return;
  }
  const shown = findings.slice(0, 10);
  const cards = document.createElement("div");
  cards.className = "advice-cards";
  for (const finding of shown) {
    const key = adviceKey(finding.first, finding.second, finding.zone.name);
    const state = adviceStates.get(key) || "";
    const card = document.createElement("article");
    card.className = `advice-card${state ? ` ${state}` : ""}`;
    const title = document.createElement("h3");
    title.textContent = `${trackRole(finding.first)} + ${trackRole(finding.second)} · ${finding.zone.name}`;
    const severity = document.createElement("span");
    severity.className = `severity severity-${finding.severity}`;
    severity.textContent = `Masquage ${SEVERITY_LABELS[finding.severity]}`;
    const proof = document.createElement("p");
    proof.className = "advice-proof";
    proof.textContent = `${trackRole(finding.first)} : ${finding.firstShare.toFixed(1)} % · RMS ${finding.first.metrics.rms}  /  ${trackRole(finding.second)} : ${finding.secondShare.toFixed(1)} % · RMS ${finding.second.metrics.rms}`;
    const effect = document.createElement("p");
    effect.textContent = "Ces pistes peuvent se concurrencer dans cette zone, ce qui risque de rendre le mix moins lisible.";
    const suggestion = document.createElement("p");
    suggestion.className = "advice-suggestion";
    const startingPoint = ZONE_STARTING_POINTS[finding.zone.name];
    const technique = startingPoint.highShelf
      ? `un filtre en plateau haut de ${SEVERITY_CUTS[finding.severity]} au-dessus de 10 kHz`
      : `une cloche d’égalisation de ${SEVERITY_CUTS[finding.severity]} autour de ${startingPoint.center}`;
    suggestion.textContent = `Comme point de départ, essayez ${technique} (zone ${finding.zone.name}) sur la piste qui doit passer derrière, puis réécoutez.`;
    const actions = document.createElement("div");
    actions.className = "advice-actions";
    for (const [value, label] of [["to-fix", "À corriger"], ["ignored", "Ignorer"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `button advice-state${state === value ? " selected" : ""}`;
      button.textContent = label;
      button.setAttribute("aria-pressed", String(state === value));
      button.addEventListener("click", () => {
        if (adviceStates.get(key) === value) adviceStates.delete(key);
        else adviceStates.set(key, value);
        updateAdvice();
        saveLocalProject();
      });
      actions.append(button);
    }
    card.append(title, severity, proof, effect, suggestion, actions);
    cards.append(card);
  }
  view.append(cards);
  if (findings.length > shown.length) {
    const rest = document.createElement("p");
    rest.className = "advice-rest";
    rest.textContent = `Et ${findings.length - shown.length} autre${findings.length - shown.length > 1 ? "s" : ""} paire${findings.length - shown.length > 1 ? "s" : ""} non affichée${findings.length - shown.length > 1 ? "s" : ""}.`;
    view.append(rest);
  }
}

async function measureAudioFile(file) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error("Web Audio n’est pas disponible dans ce navigateur.");
  const context = new AudioContextClass();
  try {
    const audioData = await file.arrayBuffer();
    const sourceSampleRate = wavSampleRate(audioData);
    const buffer = await context.decodeAudioData(audioData);
    return {
      metrics: calculateMeasurements(buffer),
      frequencyShares: await calculateFrequencyShares(buffer),
      sourceSampleRate
    };
  } finally {
    await context.close();
  }
}

function decodeTrack(record) {
  record.status = "Décodage…";
  updateMeasurements();
  decodeQueue = decodeQueue.then(async () => {
    if (!record.item.isConnected) return;
    try {
      const measurements = await measureAudioFile(record.file);
      record.metrics = measurements.metrics;
      record.frequencyShares = measurements.frequencyShares;
      record.sourceSampleRate = measurements.sourceSampleRate;
      record.status = "Prêt";
    } catch (error) {
      record.error = `Erreur de décodage : ${error.message === "Web Audio n’est pas disponible dans ce navigateur."
        ? error.message
        : "fichier WAV illisible ou non pris en charge."}`;
    }
    updateMeasurements();
  });
  decodeQueue = decodeQueue.catch((error) => {
    record.error = "Erreur de décodage : échec inattendu.";
    updateMeasurements();
  });
}

function addSelectOptions(select, values) {
  for (const value of values) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.append(option);
  }
}

function addCustomRoleSuggestion(name) {
  const normalizedName = name.trim();
  if (!normalizedName || customRoleNames.has(normalizedName.toLocaleLowerCase())) return;
  customRoleNames.add(normalizedName.toLocaleLowerCase());
  const option = document.createElement("option");
  option.value = normalizedName;
  customRoleSuggestions.append(option);
}

function createTrackRow(file, restoredData = null, roleData = null) {
  const item = document.createElement("li");
  item.className = "track-item";
  const record = {
    id: nextTrackId++, file, item, status: restoredData ? "Restaurée · sans audio" : "En attente",
    error: "", metrics: restoredData ? restoredData.metrics : null,
    frequencyShares: restoredData ? restoredData.frequencyShares : null,
    restored: Boolean(restoredData)
  };
  trackRecords.push(record);

  const fileInfo = document.createElement("div");
  fileInfo.className = "track-file";
  const name = document.createElement("span");
  name.className = "track-name";
  name.textContent = file.name;
  const size = document.createElement("span");
  size.className = "track-size";
  size.textContent = restoredData ? "Audio à relier" : formatBytes(file.size);
  const statusLabel = document.createElement("span");
  statusLabel.className = "track-size";
  statusLabel.textContent = record.status;
  fileInfo.append(name, size, statusLabel);
  record.statusLabel = statusLabel;

  const controls = document.createElement("div");
  controls.className = "track-role-controls";
  const role = document.createElement("select");
  role.className = "track-role";
  role.setAttribute("aria-label", `Rôle de ${file.name}`);
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Choisir…";
  role.append(placeholder);
  addSelectOptions(role, trackRoles);
  const otherOption = document.createElement("option");
  otherOption.value = "other";
  otherOption.textContent = "Autre (écrire…)";
  role.append(otherOption);

  const custom = document.createElement("div");
  custom.className = "custom-role-controls hidden";
  const customName = document.createElement("input");
  customName.type = "text";
  customName.placeholder = "Nom du rôle";
  customName.setAttribute("aria-label", `Nom personnalisé du rôle pour ${file.name}`);
  customName.setAttribute("list", "custom-role-suggestions");
  customName.addEventListener("input", () => addCustomRoleSuggestion(customName.value));
  const family = document.createElement("select");
  family.className = "role-family";
  family.setAttribute("aria-label", `Famille du rôle pour ${file.name}`);
  const familyPlaceholder = document.createElement("option");
  familyPlaceholder.value = "";
  familyPlaceholder.textContent = "Famille…";
  family.append(familyPlaceholder);
  addSelectOptions(family, roleFamilies);
  custom.append(customName, family);
  role.addEventListener("change", () => {
    custom.classList.toggle("hidden", role.value !== "other");
    updateMeasurements();
  });
  customName.addEventListener("input", updateMeasurements);
  family.addEventListener("change", updateMeasurements);
  record.role = role;
  record.customName = customName;
  record.family = family;
  const savedRole = restoredData ? restoredData.role : roleData;
  if (savedRole) {
    if (savedRole.type === "standard") {
      role.value = savedRole.name;
    } else if (savedRole.type === "custom") {
      role.value = "other";
      customName.value = savedRole.name;
      family.value = savedRole.family;
      custom.classList.remove("hidden");
      addCustomRoleSuggestion(customName.value);
    }
  }

  const remove = document.createElement("button");
  remove.className = "remove-track";
  remove.type = "button";
  remove.textContent = "×";
  remove.setAttribute("aria-label", `Supprimer ${file.name}`);
  remove.addEventListener("click", () => {
    item.remove();
    updateTrackCount();
    updateMeasurements();
  });

  controls.append(role, custom);
  item.append(fileInfo, controls, remove);
  if (!restoredData) decodeTrack(record);
  return item;
}

function addTracks(files) {
  const wavFiles = Array.from(files).filter(isWav);
  if (!wavFiles.length) return;
  if (trackList.querySelector(".empty-track")) trackList.replaceChildren();
  for (const file of wavFiles) {
    const restored = trackRecords.find((record) =>
      record.restored && record.item.isConnected && record.file.name === file.name);
    const restoredRole = restored ? {
      type: restored.role.value === "other" ? "custom" : restored.role.value ? "standard" : "none",
      name: restored.role.value === "other" ? restored.customName.value.trim() : restored.role.value,
      family: restored.role.value === "other" ? restored.family.value : ""
    } : null;
    if (restored) {
      restored.item.remove();
      trackRecords.splice(trackRecords.indexOf(restored), 1);
    }
    trackList.append(createTrackRow(file, null, restoredRole));
  }
  updateTrackCount();
  updateMeasurements();
}

function applyProjectData(data) {
  projectReady = false;
  document.querySelector('[aria-label="Nom du projet"]').value = data.projectName;
  document.querySelector('[aria-label="Version analysée"]').value = data.analyzedVersion;
  document.querySelector("#style").value = data.style;
  updateStylePriorities();
  document.querySelector("#duration").value = data.duration;
  document.querySelector("#marker-list").replaceChildren();
  for (const savedMarker of data.markers) {
    const marker = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = savedMarker.name;
    const time = document.createElement("time");
    time.textContent = savedMarker.time;
    marker.append(name, time);
    document.querySelector("#marker-list").append(marker);
  }
  for (const record of trackRecords) record.item.remove();
  trackRecords.length = 0;
  trackList.replaceChildren();
  customRoleNames.clear();
  customRoleSuggestions.replaceChildren();
  adviceStates.clear();
  for (const [key, state] of Object.entries(data.adviceStates)) adviceStates.set(key, state);
  for (const savedTrack of data.tracks) {
    const item = createTrackRow({ name: savedTrack.name, size: 0 }, savedTrack);
    trackList.append(item);
  }
  updateTrackCount();
  updateMeasurements();
  projectReady = true;
  saveLocalProject();
  setProjectNotice(data.tracks.length
    ? "Session restaurée. Les pistes sont des entrées restaurées sans audio ; réajoutez les WAV pour les décoder."
    : "Session restaurée depuis le projet enregistré.");
}

function openProjectFile(file) {
  if (!file) return;
  file.text().then((text) => {
    const data = validateProjectData(JSON.parse(text));
    applyProjectData(data);
  }).catch((error) => {
    setProjectNotice(`Impossible d’ouvrir ce projet : ${error instanceof SyntaxError
      ? "JSON invalide."
      : error.message || "fichier illisible."}`, true);
  });
}

function startNewProject() {
  if (!window.confirm("Créer un nouveau projet vide ? Les changements non sauvegardés seront perdus.")) return;
  applyProjectData({
    schemaVersion: 1,
    projectName: "Nouveau projet",
    analyzedVersion: "Mix 01",
    style: "Rock",
    duration: "",
    markers: [],
    tracks: [],
    adviceStates: {}
  });
  setProjectNotice("Nouveau projet vide.");
}

document.querySelector("#save-project").addEventListener("click", async () => {
  try {
    const json = JSON.stringify(currentProjectData(), null, 2);
    const safeName = document.querySelector('[aria-label="Nom du projet"]').value
      .trim().replace(/[<>:"/\\|?*]+/g, "-") || "mixscope";
    if (typeof window.showSaveFilePicker === "function") {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: `${safeName}.json`,
          types: [{ description: "Projet MixScope", accept: { "application/json": [".json"] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(json);
        await writable.close();
        setProjectNotice("Projet enregistré à l’emplacement choisi. Aucune donnée audio n’est incluse.");
      } catch (error) {
        if (error.name !== "AbortError") {
          setProjectNotice(`L’enregistrement du projet a échoué : ${error.message || "erreur inconnue."}`, true);
        }
      }
      return;
    }

    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setProjectNotice("Votre navigateur ne permet pas de choisir l'emplacement : le fichier du projet a été téléchargé dans votre dossier de téléchargements.");
  } catch (error) {
    setProjectNotice(`La sauvegarde du projet a échoué : ${error.message || "erreur inconnue."}`, true);
  }
});

document.querySelector("#open-project").addEventListener("click", () => projectInput.click());
projectInput.addEventListener("change", () => {
  openProjectFile(projectInput.files[0]);
  projectInput.value = "";
});
document.querySelector("#new-project").addEventListener("click", startNewProject);

for (const selector of ['[aria-label="Nom du projet"]', '[aria-label="Version analysée"]', "#duration"]) {
  document.querySelector(selector).addEventListener("input", saveLocalProject);
}
document.querySelector("#style").addEventListener("change", () => {
  updateStylePriorities();
  updateAdvice();
  updateComparison();
  saveLocalProject();
});
updateStylePriorities();

try {
  const savedProject = localStorage.getItem(LOCAL_PROJECT_KEY);
  if (savedProject) {
    try {
      applyProjectData(validateProjectData(JSON.parse(savedProject)));
    } catch (error) {
      projectReady = true;
      setProjectNotice(`La session locale n’a pas pu être restaurée : ${error instanceof SyntaxError
        ? "JSON invalide."
        : error.message || "structure invalide."}`, true);
    }
  } else {
    projectReady = true;
    saveLocalProject();
  }
} catch (error) {
  projectReady = true;
  setProjectNotice("Le stockage local est indisponible dans ce navigateur.", true);
}

trackInput.addEventListener("change", () => {
  addTracks(trackInput.files);
  trackInput.value = "";
});

for (const eventName of ["dragenter", "dragover"]) {
  trackDrop.addEventListener(eventName, (event) => {
    event.preventDefault();
    trackDrop.classList.add("drag-over");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  trackDrop.addEventListener(eventName, (event) => {
    event.preventDefault();
    trackDrop.classList.remove("drag-over");
  });
}
trackDrop.addEventListener("drop", (event) => addTracks(event.dataTransfer.files));

const correctedDrop = document.querySelector("#corrected-drop");
const correctedInput = document.querySelector("#corrected-input");
const correctedRecords = [];
let correctedDecodeQueue = Promise.resolve();

function addCorrectedFiles(files) {
  const wavFiles = Array.from(files).filter(isWav);
  const correctedList = document.querySelector("#corrected-list");
  for (const file of wavFiles) {
    const item = document.createElement("li");
    const fileInfo = document.createElement("div");
    fileInfo.className = "corrected-file";
    const name = document.createElement("span");
    name.textContent = file.name;
    const detail = document.createElement("span");
    const role = document.createElement("select");
    role.className = "track-role corrected-role";
    role.setAttribute("aria-label", `Rôle de la version corrigée ${file.name}`);
    const record = {
      file, item, name, detail, role, status: "En attente", error: "",
      metrics: null, frequencyShares: null
    };
    role.addEventListener("change", updateComparison);
    const remove = document.createElement("button");
    remove.className = "remove-track";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Supprimer la version corrigée ${file.name}`);
    remove.addEventListener("click", () => {
      item.remove();
      updateComparison();
    });
    fileInfo.append(name, detail);
    item.append(fileInfo, role, remove);
    correctedList.append(item);
    correctedRecords.push(record);
    updateCorrectedRoleOptions(record);
    decodeCorrectedTrack(record);
  }
  updateComparison();
}

function updateCorrectedRoleOptions(record) {
  const originals = trackRecords.filter((track) => track.item.isConnected);
  const selectedRole = record.role.value;
  const sameName = originals.filter((track) =>
    track.file.name.toLocaleLowerCase() === record.file.name.toLocaleLowerCase());
  const inheritedRole = sameName.length === 1 ? trackRole(sameName[0]) : "";
  const roles = [...new Set(originals.map(trackRole).filter((role) => role && role !== "—" && role !== "Autre"))];
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Rôle…";
  record.role.replaceChildren(placeholder);
  for (const roleName of roles) {
    const option = document.createElement("option");
    option.value = roleName;
    option.textContent = roleName;
    record.role.append(option);
  }
  record.role.value = inheritedRole || (roles.includes(selectedRole) ? selectedRole : "");
  record.detail.textContent = `${formatBytes(record.file.size)} · ${record.error || record.status}`;
}

function decodeCorrectedTrack(record) {
  record.status = "Décodage…";
  updateCorrectedRoleOptions(record);
  correctedDecodeQueue = correctedDecodeQueue.then(async () => {
    if (!record.item.isConnected) return;
    try {
      const measurements = await measureAudioFile(record.file);
      record.metrics = measurements.metrics;
      record.frequencyShares = measurements.frequencyShares;
      record.sourceSampleRate = measurements.sourceSampleRate;
      record.status = "Prêt";
    } catch (error) {
      record.error = `Erreur de décodage : ${error.message === "Web Audio n’est pas disponible dans ce navigateur."
        ? error.message
        : "fichier WAV illisible ou non pris en charge."}`;
      record.status = "Erreur";
    }
    updateCorrectedRoleOptions(record);
    updateComparison();
  });
  correctedDecodeQueue = correctedDecodeQueue.catch((error) => {
    record.error = "Erreur de décodage : échec inattendu.";
    record.status = "Erreur";
    updateCorrectedRoleOptions(record);
    updateComparison();
  });
}

function matchCorrectedRecords(originals, corrected) {
  const matches = new Map();
  const usedOriginals = new Set();
  const byName = (record) => record.file.name.toLocaleLowerCase();
  for (const record of corrected) {
    const candidates = originals.filter((original) => byName(original) === byName(record));
    if (candidates.length === 1 && !usedOriginals.has(candidates[0])) {
      matches.set(record, candidates[0]);
      usedOriginals.add(candidates[0]);
    }
  }
  const unmatched = [];
  const pending = corrected.filter((record) => !matches.has(record));
  for (const record of pending) {
    const roleName = record.role.value;
    if (!roleName) {
      unmatched.push({ record, reason: "choisissez un rôle pour tenter une correspondance" });
      continue;
    }
    const roleOriginals = originals.filter((original) =>
      !usedOriginals.has(original) && trackRole(original) === roleName);
    const roleCorrected = pending.filter((candidate) => candidate.role.value === roleName);
    if (roleOriginals.length === 1 && roleCorrected.length === 1) {
      matches.set(record, roleOriginals[0]);
      usedOriginals.add(roleOriginals[0]);
    } else {
      unmatched.push({
        record,
        reason: roleOriginals.length > 1 || roleCorrected.length > 1
          ? "rôle ambigu, correspondance non déterminée"
          : "aucune piste originale correspondante"
      });
    }
  }
  return {
    matches,
    unmatched,
    missing: originals.filter((original) => !usedOriginals.has(original))
  };
}

function compareFindingStatus(before, after) {
  if (!before) return "Nouveau";
  if (!after) return "Réglé";
  if (after.rank < before.rank) return "Amélioré";
  if (after.rank > before.rank) return "Empiré";
  const difference = after.smallerShare - before.smallerShare;
  if (difference <= -5) return "Amélioré";
  if (difference >= 5) return "Empiré";
  return "Inchangé";
}

function comparisonFindingMap(findings) {
  const result = new Map();
  for (const finding of findings) {
    const key = adviceKey(finding.first, finding.second, finding.zone.name);
    const existing = result.get(key);
    if (!existing || finding.rank > existing.rank ||
        (finding.rank === existing.rank && finding.smallerShare > existing.smallerShare)) {
      result.set(key, finding);
    }
  }
  return result;
}

function describeFindingSide(finding) {
  if (!finding) return "Aucun constat";
  return [
    { record: finding.first, share: finding.firstShare },
    { record: finding.second, share: finding.secondShare }
  ].sort((a, b) => trackRole(a.record).localeCompare(trackRole(b.record), "fr"))
    .map(({ record, share }) => `${trackRole(record)} : ${share.toFixed(1)} % · RMS ${record.metrics.rms}`)
    .join(" / ");
}

function wavSampleRate(audioData) {
  if (audioData.byteLength < 12) return null;
  const view = new DataView(audioData);
  const fourCC = (offset) => String.fromCharCode(
    view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
  if (fourCC(0) !== "RIFF" || fourCC(8) !== "WAVE") return null;
  for (let offset = 12; offset + 8 <= view.byteLength;) {
    const chunkSize = view.getUint32(offset + 4, true);
    const payload = offset + 8;
    if (chunkSize > view.byteLength - payload) return null;
    if (fourCC(offset) === "fmt " && chunkSize >= 16) return view.getUint32(payload + 4, true);
    offset = payload + chunkSize + (chunkSize % 2);
  }
  return null;
}

function updateComparison() {
  const view = document.querySelector("#comparison-view");
  const tab = document.querySelector(".tab.active");
  if (!view || !tab || tab.dataset.tab !== "comparison") return;
  view.replaceChildren();
  for (const record of correctedRecords) {
    if (record.item.isConnected) updateCorrectedRoleOptions(record);
  }
  const heading = document.createElement("h2");
  heading.className = "advice-heading";
  heading.textContent = "Comparaison des versions";
  view.append(heading);
  const originals = trackRecords.filter((record) => record.item.isConnected);
  const corrected = correctedRecords.filter((record) => record.item.isConnected);
  if (!originals.length || !corrected.length) {
    const empty = document.createElement("p");
    empty.className = "comparison-empty";
    empty.textContent = !originals.length
      ? "Ajoutez d’abord des pistes originales pour comparer les versions."
      : "Ajoutez une version corrigée pour afficher la comparaison.";
    view.append(empty);
    return;
  }

  const pairing = matchCorrectedRecords(originals, corrected.filter((record) => record.status !== "Erreur"));
  const readyMatches = [...pairing.matches].filter(([correctedTrack, originalTrack]) =>
    correctedTrack.metrics && correctedTrack.frequencyShares && originalTrack.metrics && originalTrack.frequencyShares);
  const warnings = [];
  if (readyMatches.some(([fixed, original]) => {
    if (Number.isFinite(fixed.sourceSampleRate) && Number.isFinite(original.sourceSampleRate)) {
      return fixed.sourceSampleRate !== original.sourceSampleRate;
    }
    return fixed.metrics.sampleRate !== original.metrics.sampleRate;
  })) {
    warnings.push("Attention : la fréquence d’échantillonnage diffère entre les versions.");
  }
  if (readyMatches.some(([fixed, original]) => fixed.metrics.duration !== original.metrics.duration)) {
    warnings.push("Attention : la durée diffère entre les versions.");
  }
  if (warnings.length) {
    const warningGroup = document.createElement("div");
    warningGroup.className = "comparison-warnings";
    for (const text of warnings) {
      const warning = document.createElement("p");
      warning.textContent = text;
      warningGroup.append(warning);
    }
    view.append(warningGroup);
  }

  const matchedCorrected = new Set(pairing.matches.keys());
  const matchedOriginals = new Set(pairing.matches.values());
  const originalFindings = comparisonFindingMap(getMaskingFindings(originals).filter((finding) =>
    matchedOriginals.has(finding.first) && matchedOriginals.has(finding.second)));
  const correctedFindings = comparisonFindingMap(getMaskingFindings(corrected).filter((finding) =>
    matchedCorrected.has(finding.first) && matchedCorrected.has(finding.second)));
  const keys = [...new Set([...originalFindings.keys(), ...correctedFindings.keys()])];
  if (keys.length) {
    const cards = document.createElement("div");
    cards.className = "comparison-cards";
    for (const key of keys) {
      const before = originalFindings.get(key);
      const after = correctedFindings.get(key);
      const finding = after || before;
      const status = compareFindingStatus(before, after);
      const card = document.createElement("article");
      card.className = `comparison-card comparison-${status.toLocaleLowerCase()}`;
      const title = document.createElement("h3");
      title.textContent = `${JSON.parse(key)[0].join(" + ")} · ${finding.zone.name}`;
      const state = document.createElement("span");
      state.className = "comparison-state";
      state.textContent = status;
      const proof = document.createElement("p");
      proof.className = "advice-proof";
      proof.textContent = `Avant : ${describeFindingSide(before)} · Après : ${describeFindingSide(after)}`;
      card.append(title, state, proof);
      cards.append(card);
    }
    view.append(cards);
  } else {
    const empty = document.createElement("p");
    empty.className = "comparison-empty";
    empty.textContent = "Aucun masquage fréquentiel détecté dans les versions mesurées.";
    view.append(empty);
  }

  if (!readyMatches.length) {
    const note = document.createElement("p");
    note.className = "comparison-note";
    note.textContent = "Aucune paire correspondante ne dispose encore de mesures dans les deux versions.";
    view.append(note);
  }
  const pending = corrected.filter((record) => record.status === "Décodage…" || record.status === "En attente");
  if (pending.length) {
    const message = document.createElement("p");
    message.className = "comparison-note";
    message.textContent = `${pending.length} piste${pending.length > 1 ? "s sont" : " est"} en cours de décodage.`;
    view.append(message);
  }
  const unmatched = pairing.unmatched.filter((entry) => entry.record.status === "Prêt");
  if (unmatched.length) {
    const section = document.createElement("section");
    section.className = "comparison-unmatched";
    const title = document.createElement("h3");
    title.textContent = "Pistes corrigées sans correspondance";
    const list = document.createElement("ul");
    for (const entry of unmatched) {
      const item = document.createElement("li");
      item.textContent = `${entry.record.file.name} : ${entry.reason}.`;
      list.append(item);
    }
    section.append(title, list);
    view.append(section);
  }
  if (pairing.missing.length) {
    const section = document.createElement("section");
    section.className = "comparison-unmatched";
    const title = document.createElement("h3");
    title.textContent = "Pistes originales manquantes";
    const list = document.createElement("ul");
    for (const original of pairing.missing) {
      const item = document.createElement("li");
      item.textContent = `${original.file.name} · ${trackRole(original)}`;
      list.append(item);
    }
    section.append(title, list);
    view.append(section);
  }
}

correctedInput.addEventListener("change", (event) => {
  addCorrectedFiles(event.target.files);
  correctedInput.value = "";
});

for (const eventName of ["dragenter", "dragover"]) {
  correctedDrop.addEventListener(eventName, (event) => {
    event.preventDefault();
    correctedDrop.classList.add("drag-over");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  correctedDrop.addEventListener(eventName, (event) => {
    event.preventDefault();
    correctedDrop.classList.remove("drag-over");
  });
}
correctedDrop.addEventListener("drop", (event) => addCorrectedFiles(event.dataTransfer.files));

const tabContent = {
  analysis: ["Votre espace d’analyse", "Ajoutez vos pistes pour préparer votre session.<br>MixScope ne modifie jamais vos fichiers audio."]
};

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => {
      const active = item === tab;
      item.classList.toggle("active", active);
      item.setAttribute("aria-selected", String(active));
    });
    const measurementsView = document.querySelector(".measurements-view");
    const isMeasurements = tab.dataset.tab === "tracks";
    const isComparison = tab.dataset.tab === "comparison";
    measurementsView.classList.toggle("hidden", !isMeasurements);
    document.querySelector("#advice-view").classList.add("hidden");
    document.querySelector("#comparison-view").classList.toggle("hidden", !isComparison);
    document.querySelector(".empty-state").classList.toggle("hidden",
      isMeasurements || tab.dataset.tab === "analysis" || isComparison);
    if (isMeasurements) {
      updateMeasurements();
    } else if (isComparison) {
      updateComparison();
    } else {
      const [title, copy] = tabContent[tab.dataset.tab];
      document.querySelector("#empty-title").textContent = title;
      document.querySelector("#empty-copy").innerHTML = copy;
      updateAdvice();
    }
  });
});

document.querySelector("#add-marker").addEventListener("click", () => {
  const nameInput = document.querySelector("#marker-name");
  const timeInput = document.querySelector("#marker-time");
  const name = nameInput.value.trim();
  const time = timeInput.value.trim();
  if (!name || !time) {
    (name ? timeInput : nameInput).focus();
    return;
  }
  const marker = document.createElement("li");
  const label = document.createElement("span");
  label.textContent = name;
  const position = document.createElement("time");
  position.textContent = time;
  marker.append(label, position);
  document.querySelector("#marker-list").append(marker);
  nameInput.value = "";
  timeInput.value = "";
  saveLocalProject();
  nameInput.focus();
});
