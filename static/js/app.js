const uploadArea = document.getElementById("uploadArea");
const receiptInput = document.getElementById("receiptInput");
const scanBtn = document.getElementById("scanBtn");
const addEmptyBtn = document.getElementById("addEmptyBtn");
const statusMessage = document.getElementById("statusMessage");
const itemList = document.getElementById("itemList");
const emptyState = document.getElementById("emptyState");
const itemCount = document.getElementById("itemCount");
const confirmBtn = document.getElementById("confirmBtn");
const resultSection = document.getElementById("resultSection");
const resultGroups = document.getElementById("resultGroups");
const toast = document.getElementById("toast");

const GROUP_OPTIONS = ["食費", "日用品", "お菓子・飲料", "その他", "Aグループ", "Bグループ"];

let selectedFile = null;
let items = [];

// ファイル選択エリアのイベント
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

// 読み取りボタン（Pythonの /api/scan に送信）
scanBtn.addEventListener("click", async () => {
  if (!selectedFile) return;

  scanBtn.disabled = true;
  statusMessage.textContent = "レシートを読み取り中...";

  const formData = new FormData();
  formData.append("receipt", selectedFile);

  try {
    const res = await fetch("/api/scan", {
      method: "POST",
      body: formData
    });
    const data = await res.json();

    if (!res.ok) {
      statusMessage.textContent = data.error || "エラーが発生しました";
      scanBtn.disabled = false;
      return;
    }

    items = items.concat(data.items);
    renderItems();
    statusMessage.textContent = data.message;
  } catch (err) {
    statusMessage.textContent = "通信エラーが発生しました";
  } finally {
    scanBtn.disabled = false;
  }
});

// 手動追加
addEmptyBtn.addEventListener("click", () => {
  items.push({ name: "", group: "食費", candidates: [] });
  renderItems();
});

// 品物リストの描画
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
    GROUP_OPTIONS.forEach((g) => {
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

    // 推測候補チップ（タップで上書き）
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
          // ふわっと反応させるアニメーション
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

// 確定ボタン（グループごとに「、」でまとめる）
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
