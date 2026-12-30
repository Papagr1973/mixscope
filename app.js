const trackInput = document.querySelector("#track-input");
const trackList = document.querySelector("#track-list");
const trackCount = document.querySelector("#track-count");
const trackDrop = document.querySelector("#track-drop");

function formatBytes(bytes) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} Ko`
    : `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function addTracks(files) {
  const wavFiles = Array.from(files).filter((file) =>
    file.name.toLowerCase().endsWith(".wav") || file.type === "audio/wav"
  );
  if (!wavFiles.length) return;
  if (trackList.querySelector(".empty-track")) trackList.replaceChildren();
  for (const file of wavFiles) {
    const item = document.createElement("li");
    item.className = "track-item";
    const name = document.createElement("span");
    name.className = "track-name";
    name.textContent = file.name;
    const size = document.createElement("span");
    size.className = "track-size";
    size.textContent = formatBytes(file.size);
    item.append(name, size);
    trackList.append(item);
  }
  const count = trackList.querySelectorAll(".track-item").length;
  trackCount.textContent = `${count} ${count > 1 ? "PISTES" : "PISTE"}`;
}

trackInput.addEventListener("change", () => addTracks(trackInput.files));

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

function showCorrectedFile(file) {
  if (file && (file.name.toLowerCase().endsWith(".wav") || file.type === "audio/wav")) {
    document.querySelector("#corrected-label").textContent = file.name;
  }
}

correctedInput.addEventListener("change", (event) => {
  const file = event.target.files[0];
  showCorrectedFile(file);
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
correctedDrop.addEventListener("drop", (event) => showCorrectedFile(event.dataTransfer.files[0]));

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
