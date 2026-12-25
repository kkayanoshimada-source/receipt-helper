const uploadArea = document.getElementById("uploadArea");
const receiptInput = document.getElementById("receiptInput");
const scanBtn = document.getElementById("scanBtn");
const addEmptyBtn = document.getElementById("addEmptyBtn");
const statusMessage = document.getElementById("statusMessage");
const newGroupInput = document.getElementById("newGroupInput");
const addGroupBtn = document.getElementById("addGroupBtn");
const itemList = document.getElementById("itemList");
const emptyState = document.getElementById("emptyState");
const itemCount = document.getElementById("itemCount");
const confirmBtn = document.getElementById("confirmBtn");
const resultSection = document.getElementById("resultSection");
const resultGroups = document.getElementById("resultGroups");
const toast = document.getElementById("toast");

const STORAGE_KEY_GROUPS = "receipt_helper_groups_v1";
const DEFAULT_GROUPS = ["食費", "日用品", "お菓子・飲料", "その他", "Aグループ", "Bグループ"];

let groupOptions = loadGroups();
let selectedFile = null;
let items = [];

function loadGroups() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_GROUPS) || "null");
    if (Array.isArray(saved) && saved.length > 0) {
      return saved;
    }
  } catch (_) {}
  return [...DEFAULT_GROUPS];
}

function saveGroups() {
  try {
    localStorage.setItem(STORAGE_KEY_GROUPS, JSON.stringify(groupOptions));
  } catch (_) {}
}

function addCustomGroup(rawName) {
  const name = (rawName || "").trim().slice(0, 12);
  if (!name) {
    showToast("グループ名を入力してください");
    return;
  }
  if (groupOptions.includes(name)) {
    showToast(`「${name}」はすでにあります`);
    return;
  }
  groupOptions.push(name);
  saveGroups();
  newGroupInput.value = "";
  renderItems();
  showToast(`グループ「${name}」を追加しました！`);
}

addGroupBtn.addEventListener("click", () => addCustomGroup(newGroupInput.value));
newGroupInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addCustomGroup(newGroupInput.value);
  }
});

uploadArea.addEventListener("click", () => receiptInput.click());

receiptInput.addEventListener("change", (e) => {
  if (e.target.files.length > 0) {
    setFile(e.target.files[0]);
  }
});

uploadArea.addEventListener("dragover", (e) => {
  e.preventDefault();
  uploadArea.classList.add("dragover");
});

uploadArea.addEventListener("dragleave", () => {
  uploadArea.classList.remove("dragover");
});

uploadArea.addEventListener("drop", (e) => {
  e.preventDefault();
  uploadArea.classList.remove("dragover");
  if (e.dataTransfer.files.length > 0) {
    setFile(e.dataTransfer.files[0]);
  }
});

function setFile(file) {
  selectedFile = file;
  scanBtn.disabled = false;
  statusMessage.textContent = `選択中: ${file.name}`;
}

scanBtn.addEventListener("click", async () => {
  if (!selectedFile) return;

  scanBtn.disabled = true;
  statusMessage.textContent = "レシートを読み取り中...";

  const uploadTarget = croppedBlob || selectedFile;
  const uploadName = croppedBlob ? "cropped_receipt.jpg" : selectedFile.name;
  const formData = new FormData();
  formData.append("receipt", uploadTarget, uploadName);

  try {
    const res = await fetch("/api/scan", {
      method: "POST",
      body: formData
    });
    const data = await res.json();

    if (!res.ok) {
      statusMessage.textContent = data.error || "エラーが発生しました";
      return;
    }

    const scanned = (data.items || []).map((it) => ({
      ...it,
      group: groupOptions.includes(it.group) ? it.group : groupOptions[0]
    }));
    items = items.concat(scanned);
    renderItems();
    statusMessage.textContent = data.message;
  } catch (_) {
    statusMessage.textContent = "通信エラーが発生しました";
  } finally {
    scanBtn.disabled = false;
  }
});

addEmptyBtn.addEventListener("click", () => {
  items.push({ name: "", group: groupOptions[0] || "食費", candidates: [] });
  renderItems();
});

function renderItems() {
  itemList.innerHTML = "";
  itemCount.textContent = `${items.length}件`;

  if (items.length === 0) {
    itemList.appendChild(emptyState);
    return;
  }

  items.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "item-row";

    const top = document.createElement("div");
    top.className = "item-top";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "item-input";
    input.value = item.name;
    input.placeholder = "品名を入力";
    input.addEventListener("input", (e) => {
      items[index].name = e.target.value;
    });

    const select = document.createElement("select");
    select.className = "group-select";
    const currentGroups = groupOptions.includes(item.group)
      ? groupOptions
      : [item.group, ...groupOptions];

    currentGroups.forEach((g) => {
      const opt = document.createElement("option");
      opt.value = g;
      opt.textContent = g;
      if (item.group === g) opt.selected = true;
      select.appendChild(opt);
    });
    select.addEventListener("change", (e) => {
      items[index].group = e.target.value;
    });

    const delBtn = document.createElement("button");
    delBtn.className = "btn-delete";
    delBtn.textContent = "×";
    delBtn.title = "この行を削除";
    delBtn.addEventListener("click", () => {
      items.splice(index, 1);
      renderItems();
    });

    top.appendChild(input);
    top.appendChild(select);
    top.appendChild(delBtn);
    row.appendChild(top);

    if (item.candidates && item.candidates.length > 0) {
      const candDiv = document.createElement("div");
      candDiv.className = "candidates";

      item.candidates.forEach((cand) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.textContent = `もしかして: ${cand}`;
        chip.addEventListener("click", () => {
          items[index].name = cand;
          input.value = cand;
          input.style.backgroundColor = "#fff8e3";
          setTimeout(() => { input.style.backgroundColor = "#ffffff"; }, 300);
        });
        candDiv.appendChild(chip);
      });

      row.appendChild(candDiv);
    }

    itemList.appendChild(row);
  });
}

confirmBtn.addEventListener("click", () => {
  const validItems = items.filter((it) => it.name.trim() !== "");
  if (validItems.length === 0) {
    showToast("品名が入力されていません");
    return;
  }

  const grouped = {};
  validItems.forEach((it) => {
    const g = it.group || "その他";
    if (!grouped[g]) grouped[g] = [];
    grouped[g].push(it.name.trim());
  });

  resultGroups.innerHTML = "";
  Object.entries(grouped).forEach(([groupName, names]) => {
    const joined = names.join("、");

    const box = document.createElement("div");
    box.className = "result-box";

    const header = document.createElement("div");
    header.className = "result-box-header";

    const title = document.createElement("span");
    title.className = "result-group-name";
    title.textContent = `${groupName}（${names.length}件）`;

    const copyBtn = document.createElement("button");
    copyBtn.className = "btn-copy";
    copyBtn.textContent = "コピー";
    copyBtn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(joined);
      showToast(`「${groupName}」をコピーしました！`);
    });

    header.appendChild(title);
    header.appendChild(copyBtn);

    const textDiv = document.createElement("div");
    textDiv.className = "result-text";
    textDiv.textContent = joined;

    box.appendChild(header);
    box.appendChild(textDiv);
    resultGroups.appendChild(box);
  });

  resultSection.classList.remove("hidden");
  resultSection.scrollIntoView({ behavior: "smooth" });
});

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2000);
}

const fileInput = document.querySelector('input[type="file"]');
const cropSection = document.getElementById('crop-section');
const cropCanvas = document.getElementById('crop-canvas');
const cropCtx = cropCanvas.getContext('2d');
const applyCropBtn = document.getElementById('apply-crop-btn');
const resetCropBtn = document.getElementById('reset-crop-btn');

let sourceImage = null;
let isDragging = false;
let startX = 0, startY = 0;
let cropRect = null; // { x, y, w, h }
let croppedBlob = null;

function drawCropPreview() {
  if (!sourceImage) return;
  cropCtx.clearRect(0, 0, cropCanvas.width, cropCanvas.height);
  cropCtx.drawImage(sourceImage, 0, 0, cropCanvas.width, cropCanvas.height);

  if (cropRect && Math.abs(cropRect.w) > 5 && Math.abs(cropRect.h) > 5) {
    // 枠外をうっすら暗くする
    cropCtx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    cropCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);

    const x = cropRect.w >= 0 ? cropRect.x : cropRect.x + cropRect.w;
    const y = cropRect.h >= 0 ? cropRect.y : cropRect.y + cropRect.h;
    const w = Math.abs(cropRect.w);
    const h = Math.abs(cropRect.h);

    cropCtx.drawImage(sourceImage, x, y, w, h, x, y, w, h);
    cropCtx.strokeStyle = '#6da67a';
    cropCtx.lineWidth = 3;
    cropCtx.strokeRect(x, y, w, h);
  }
}

function getCanvasPoint(e) {
  const rect = cropCanvas.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return {
    x: (clientX - rect.left) * (cropCanvas.width / rect.width),
    y: (clientY - rect.top) * (cropCanvas.height / rect.height),
  };
}

fileInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  croppedBlob = null;
  cropRect = null;

  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      sourceImage = img;
      // 表示＆送信を軽くするため最大幅を 1200px に制限
      const scale = Math.min(1, 1200 / img.width);
      cropCanvas.width = Math.round(img.width * scale);
      cropCanvas.height = Math.round(img.height * scale);
      cropSection.style.display = 'block';
      drawCropPreview();
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
});

const startDrag = (e) => {
  if (!sourceImage) return;
  e.preventDefault();
  isDragging = true;
  const pt = getCanvasPoint(e);
  startX = pt.x;
  startY = pt.y;
  cropRect = { x: startX, y: startY, w: 0, h: 0 };
};

const moveDrag = (e) => {
  if (!isDragging) return;
  e.preventDefault();
  const pt = getCanvasPoint(e);
  cropRect = { x: startX, y: startY, w: pt.x - startX, h: pt.y - startY };
  drawCropPreview();
};

const endDrag = () => {
  isDragging = false;
};

cropCanvas.addEventListener('mousedown', startDrag);
cropCanvas.addEventListener('mousemove', moveDrag);
window.addEventListener('mouseup', endDrag);
cropCanvas.addEventListener('touchstart', startDrag, { passive: false });
cropCanvas.addEventListener('touchmove', moveDrag, { passive: false });
window.addEventListener('touchend', endDrag);

resetCropBtn.addEventListener('click', () => {
  cropRect = null;
  croppedBlob = null;
  drawCropPreview();
});

applyCropBtn.addEventListener('click', () => {
  if (!sourceImage || !cropRect || Math.abs(cropRect.w) < 10 || Math.abs(cropRect.h) < 10) return;
  const x = cropRect.w >= 0 ? cropRect.x : cropRect.x + cropRect.w;
  const y = cropRect.h >= 0 ? cropRect.y : cropRect.y + cropRect.h;
  const w = Math.abs(cropRect.w);
  const h = Math.abs(cropRect.h);

  const out = document.createElement('canvas');
  out.width = Math.round(w);
  out.height = Math.round(h);
  out.getContext('2d').drawImage(sourceImage, x, y, w, h, 0, 0, w, h);

  out.toBlob((blob) => {
    croppedBlob = blob;
    selectedFile = new File([blob], "cropped_receipt.jpg", { type: "image/jpeg" });
    // 既存の送信処理で `croppedBlob || fileInput.files[0]` を送るようにする
    applyCropBtn.textContent = '切り抜き済み（読み取りへ）';
  }, 'image/jpeg', 0.92);
});

