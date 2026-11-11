import { moveVisibleEntry, sortEntries } from "./queue.mjs";

const queue = [];
const fileList = document.querySelector("#file-list");
const rowTemplate = document.querySelector("#file-row");
const dropZone = document.querySelector("#drop-zone");
const filePicker = document.querySelector("#file-picker");
const folderPicker = document.querySelector("#folder-picker");
const folderButton = document.querySelector("#choose-folder");
const ordering = document.querySelector("#ordering");
const sortButton = document.querySelector("#sort");
const todayOnly = document.querySelector("#today");
const exportButton = document.querySelector("#export");
const filename = document.querySelector("#filename");
const tilesButton = document.querySelector("#tiles");
const moveDialog = document.querySelector("#move-dialog");
const movePosition = document.querySelector("#move-position");
const imageDialog = document.querySelector("#image-dialog");
const largeImage = document.querySelector("#large-image");
const status = document.querySelector("#status");

const dateLabel = new Intl.DateTimeFormat("ru", { dateStyle: "short", timeStyle: "short" });

let visibleEntries = [];
let draggedEntry = null;
let entryToMove = null;
let exporting = false;

function showStatus(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
}

function render() {
  const active = document.activeElement;
  const today = new Date().toDateString();
  visibleEntries = queue.filter(entry =>
    !todayOnly.checked || new Date(entry.file.lastModified).toDateString() === today
  );
  if (moveDialog.open) {
    if (visibleEntries.length < 2 || !visibleEntries.includes(entryToMove)) moveDialog.close();
    else movePosition.max = visibleEntries.length;
  }
  for (const [index, { row, file }] of visibleEntries.entries()) {
    row.querySelector(".position").textContent = index + 1;
    row.querySelector('[data-action="up"]').disabled = index === 0;
    const downButton = row.querySelector('[data-action="down"]');
    downButton.disabled = visibleEntries.length < 2;
    downButton.title = index === visibleEntries.length - 1 ? "Переместить на первое место" : "Опустить";
    downButton.setAttribute("aria-label", downButton.title + " " + file.name);
    row.querySelector('[data-action="move"]').disabled = visibleEntries.length < 2;
  }
  fileList.replaceChildren(...visibleEntries.map(entry => entry.row));
  if (fileList.contains(active)) {
    const focusTarget = active.disabled ? active.closest(".file-row").querySelector(".preview") : active;
    focusTarget.focus({ preventScroll: true });
  }
  document.querySelector("#count").textContent = visibleEntries.length;
  const empty = document.querySelector("#empty");
  empty.hidden = visibleEntries.length > 0;
  empty.textContent = todayOnly.checked && queue.length
    ? "Нет файлов, изменённых сегодня."
    : "Добавьте файлы, чтобы задать порядок страниц.";
  ordering.disabled = queue.length < 2;
  sortButton.disabled = ordering.disabled || ordering.value === "manual";
  exportButton.disabled = exporting || visibleEntries.length === 0;
}

function moveEntry(from, to) {
  if (!moveVisibleEntry(queue, visibleEntries, from, to)) return;
  ordering.value = "manual";
  render();
}

function clearDropMarker() {
  const marker = fileList.querySelector(".drop-before, .drop-after");
  marker?.classList.remove("drop-before", "drop-after");
}

function isAfterMidpoint(row, event) {
  const bounds = row.getBoundingClientRect();
  if (fileList.classList.contains("tiles")) {
    return event.clientX >= bounds.left + bounds.width / 2;
  }
  return event.clientY >= bounds.top + bounds.height / 2;
}

function openMoveDialog(entry, index) {
  entryToMove = entry;
  document.querySelector("#move-name").textContent = entry.file.name;
  movePosition.max = visibleEntries.length;
  movePosition.value = index + 1;
  moveDialog.showModal();
  movePosition.select();
}

function createEntry(file, extension) {
  const row = rowTemplate.content.firstElementChild.cloneNode(true);
  const preview = row.querySelector(".preview");
  const isPdf = extension === "pdf";
  const previewSource = isPdf && file.type !== "application/pdf"
    ? file.slice(0, file.size, "application/pdf")
    : file;
  const url = URL.createObjectURL(previewSource);
  const entry = { file, row, url, rotation: 0 };

  preview.href = url;
  preview.setAttribute("aria-label", "Открыть " + file.name);
  preview.title = "Открыть файл";
  if (isPdf) {
    preview.textContent = "PDF";
    preview.classList.add("pdf-preview");
    row.querySelector('[data-action="rotate"]').hidden = true;
  } else {
    const image = document.createElement("img");
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = "";
    image.addEventListener("error", () => {
      preview.textContent = extension.toUpperCase();
    });
    image.src = url;
    preview.append(image);
    preview.addEventListener("click", event => {
      if (!image.naturalWidth || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      document.querySelector("#image-name").textContent = file.name;
      largeImage.src = url;
      largeImage.style.setProperty("--rotation", entry.rotation + "deg");
      largeImage.classList.toggle("quarter-turn", entry.rotation % 180 !== 0);
      imageDialog.showModal();
    });
  }
  row.querySelector(".file-name").textContent = file.name;
  row.querySelector(".file-detail").textContent = dateLabel.format(file.lastModified);
  for (const button of row.querySelectorAll(".row-actions button")) {
    button.setAttribute("aria-label", button.title + " " + file.name);
    button.addEventListener("click", () => {
      const index = visibleEntries.indexOf(entry);
      const action = button.dataset.action;
      if (action === "remove") {
        const neighbor = visibleEntries[index + 1] ?? visibleEntries[index - 1];
        queue.splice(queue.indexOf(entry), 1);
        URL.revokeObjectURL(entry.url);
        if (!exporting && status.classList.contains("error")) showStatus("");
        render();
        (neighbor?.row.querySelector('[data-action="remove"]') ?? document.querySelector("#choose-files")).focus();
      } else if (action === "rotate") {
        entry.rotation = (entry.rotation + 90) % 360;
        preview.style.setProperty("--rotation", entry.rotation + "deg");
      } else if (action === "move") {
        openMoveDialog(entry, index);
      } else {
        const destination = action === "up" ? index - 1 : (index + 1) % visibleEntries.length;
        moveEntry(index, destination);
      }
    });
  }
  row.draggable = true;
  row.addEventListener("dragstart", event => {
    draggedEntry = entry;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", file.name);
    row.classList.add("dragging");
  });
  row.addEventListener("dragend", () => {
    draggedEntry = null;
    row.classList.remove("dragging");
    clearDropMarker();
  });
  row.addEventListener("dragover", event => {
    if (!draggedEntry) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    clearDropMarker();
    if (draggedEntry !== entry) {
      row.classList.add(isAfterMidpoint(row, event) ? "drop-after" : "drop-before");
    }
  });
  row.addEventListener("drop", event => {
    if (!draggedEntry) return;
    event.preventDefault();
    clearDropMarker();
    const source = draggedEntry;
    draggedEntry = null;
    source.row.classList.remove("dragging");
    const from = visibleEntries.indexOf(source);
    let to = visibleEntries.indexOf(entry);
    if (source !== entry) {
      if (isAfterMidpoint(row, event)) to++;
      if (from < to) to--;
      moveEntry(from, to);
    }
  });
  return entry;
}

function addFiles(files) {
  let skipped = 0;
  for (const file of files) {
    const extension = /\.(jpe?g|png|pdf)$/i.exec(file.name)?.[1].toLowerCase();
    if (extension) {
      queue.push(createEntry(file, extension));
    } else {
      skipped++;
    }
  }
  ordering.value = "manual";
  showStatus(skipped ? "Файлы неподдерживаемого формата пропущены: " + skipped + "." : "");
  render();
}

document.querySelector("#choose-files").addEventListener("click", () => filePicker.click());
folderButton.disabled = !("webkitdirectory" in folderPicker);
folderButton.addEventListener("click", () => folderPicker.click());

filePicker.addEventListener("change", () => {
  if (filePicker.files.length) addFiles(filePicker.files);
  filePicker.value = "";
});

folderPicker.addEventListener("change", () => {
  const files = Array.from(folderPicker.files).filter(file =>
    file.webkitRelativePath.split("/").length === 2
  );
  if (files.length) {
    addFiles(files);
  } else if (folderPicker.files.length) {
    showStatus("На верхнем уровне папки нет файлов.");
  }
  folderPicker.value = "";
});

function isFileDrop(event) {
  return event.dataTransfer.types.includes("Files");
}

document.addEventListener("dragover", event => {
  if (isFileDrop(event)) event.preventDefault();
});
document.addEventListener("drop", event => {
  if (!isFileDrop(event)) return;
  event.preventDefault();
  dropZone.classList.remove("drop-active");
  addFiles(event.dataTransfer.files);
});
dropZone.addEventListener("dragover", event => {
  if (!isFileDrop(event)) return;
  event.dataTransfer.dropEffect = "copy";
  dropZone.classList.add("drop-active");
});
dropZone.addEventListener("dragleave", event => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove("drop-active");
});
fileList.addEventListener("dragleave", event => {
  if (!fileList.contains(event.relatedTarget)) clearDropMarker();
});

tilesButton.addEventListener("click", () => {
  tilesButton.setAttribute("aria-pressed", fileList.classList.toggle("tiles"));
});
document.querySelector("#move-form").addEventListener("submit", event => {
  event.preventDefault();
  const entry = entryToMove;
  moveDialog.close();
  moveEntry(visibleEntries.indexOf(entry), movePosition.valueAsNumber - 1);
  entry.row.scrollIntoView({ block: "nearest" });
});
document.querySelector("#cancel-move").addEventListener("click", () => moveDialog.close());
moveDialog.addEventListener("close", () => { entryToMove = null; });
imageDialog.addEventListener("close", () => largeImage.removeAttribute("src"));

todayOnly.addEventListener("change", render);
window.addEventListener("focus", () => {
  if (todayOnly.checked) render();
});
ordering.addEventListener("change", () => {
  sortButton.disabled = ordering.value === "manual";
});
sortButton.addEventListener("click", () => {
  sortEntries(queue, ordering.value);
  render();
});

exportButton.addEventListener("click", async () => {
  const files = new FormData();
  for (const { file } of visibleEntries) files.append("files", file);
  files.append("rotations", JSON.stringify(visibleEntries.map(entry => entry.rotation)));
  files.append("filename", filename.value);
  exporting = true;
  exportButton.disabled = true;
  exportButton.textContent = "Собираем…";
  showStatus("Идёт сборка PDF.");

  try {
    const response = await fetch("/merge", { method: "POST", body: files });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error ?? "Не удалось собрать PDF.");
    }
    const url = URL.createObjectURL(await response.blob());
    const download = document.createElement("a");
    download.href = url;
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    download.download = encoded
      ? decodeURIComponent(encoded)
      : disposition.match(/filename="?([^";]+)/i)?.[1] ?? "Scan.pdf";
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    showStatus("PDF готов.");
  } catch (error) {
    showStatus(error instanceof TypeError ? "Не удалось связаться с локальным приложением." : error.message, true);
  } finally {
    exporting = false;
    exportButton.textContent = "Собрать PDF";
    exportButton.disabled = visibleEntries.length === 0;
  }
});
