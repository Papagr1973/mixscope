const trackInput = document.querySelector("#track-input");
const trackList = document.querySelector("#track-list");
const trackCount = document.querySelector("#track-count");
const trackDrop = document.querySelector("#track-drop");
const customRoleSuggestions = document.querySelector("#custom-role-suggestions");
const customRoleNames = new Set();
const trackRoles = ["Voix", "Bass", "Guitare", "Batterie", "Kick", "Snare", "Claviers", "Cordes", "Vents", "Cuivres", "Chœurs"];
const roleFamilies = ["Vents", "Cordes", "Cuivres", "Claviers", "Percussions", "Voix", "Autre"];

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

function createTrackRow(file) {
  const item = document.createElement("li");
  item.className = "track-item";

  const fileInfo = document.createElement("div");
  fileInfo.className = "track-file";
  const name = document.createElement("span");
  name.className = "track-name";
  name.textContent = file.name;
  const size = document.createElement("span");
  size.className = "track-size";
  size.textContent = formatBytes(file.size);
  fileInfo.append(name, size);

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
  role.addEventListener("change", () => custom.classList.toggle("hidden", role.value !== "other"));

  const remove = document.createElement("button");
  remove.className = "remove-track";
  remove.type = "button";
  remove.textContent = "×";
  remove.setAttribute("aria-label", `Supprimer ${file.name}`);
  remove.addEventListener("click", () => {
    item.remove();
    updateTrackCount();
  });

  controls.append(role, custom);
  item.append(fileInfo, controls, remove);
  return item;
}

function addTracks(files) {
  const wavFiles = Array.from(files).filter(isWav);
  if (!wavFiles.length) return;
  if (trackList.querySelector(".empty-track")) trackList.replaceChildren();
  for (const file of wavFiles) trackList.append(createTrackRow(file));
  updateTrackCount();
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

function addCorrectedFiles(files) {
  const wavFiles = Array.from(files).filter(isWav);
  const correctedList = document.querySelector("#corrected-list");
  for (const file of wavFiles) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = file.name;
    const size = document.createElement("span");
    size.textContent = formatBytes(file.size);
    item.append(name, size);
    correctedList.append(item);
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
  analysis: ["Votre espace d’analyse", "Ajoutez vos pistes pour préparer votre session.<br>MixScope ne modifie jamais vos fichiers audio."],
  comparison: ["Comparaison des versions", "Ajoutez une version corrigée pour préparer une comparaison.<br>Aucune mesure audio n’est calculée dans cette version."],
  tracks: ["Mesures par piste", "Les mesures seront disponibles dans une version ultérieure.<br>Aucune analyse audio n’est effectuée pour le moment."]
};

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => {
      const active = item === tab;
      item.classList.toggle("active", active);
      item.setAttribute("aria-selected", String(active));
    });
    const [title, copy] = tabContent[tab.dataset.tab];
    document.querySelector("#empty-title").textContent = title;
    document.querySelector("#empty-copy").innerHTML = copy;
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
  nameInput.focus();
});
