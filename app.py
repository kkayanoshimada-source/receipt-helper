import difflib
import io
import json
import os
import re
import unicodedata
from flask import Flask, jsonify, render_template, request
from PIL import Image, ImageEnhance, ImageOps

try:
    import pytesseract
    TESSERACT_AVAILABLE = True
except ImportError:
    TESSERACT_AVAILABLE = False

app = Flask(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DICT_PATH = os.path.join(BASE_DIR, "data", "item_dictionary.json")

FALLBACK_ITEMS = [
    "牛乳", "たまご", "食パン", "キャベツ", "にんじん", "玉ねぎ",
    "豚肉", "鶏もも肉", "豆腐", "納豆", "醤油", "みそ",
    "コーヒー", "お茶", "お菓子", "チョコレート", "ティッシュ", "トイレットペーパー"
]

IGNORE_KEYWORDS = [
    "合計", "小計", "税", "預り", "釣", "電話", "TEL", "領収", "レシート",
    "年", "月", "日", "店", "No.", "対象", "軽減", "レジ", "担当", "ポイント", "クレジット", "IC"
]

DEPT_PREFIX_RE = re.compile(
    r"^(?:\d{1,2}\s*[*＊]\s*|(?:緑|赤|青|黄|黒|白)\s+|x(?=[ァ-ヶー一-龠]))",
    re.IGNORECASE,
)

def load_dictionary() -> tuple[dict, list]:
    aliases = {}
    items = list(FALLBACK_ITEMS)
    try:
        with open(DICT_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        aliases = data.get("aliases", {}) or {}
        loaded_items = data.get("items", []) or []
        merged = []
        for name in loaded_items + items:
            if name and name not in merged:
                merged.append(name)
        items = merged
    except Exception:
        pass
    return aliases, items


ALIASES, ITEM_DICTIONARY = load_dictionary()


def normalize_text(text: str) -> str:
    normalized = unicodedata.normalize("NFKC", text or "")
    normalized = re.sub(r"[ \t]+", " ", normalized).strip()
    return normalized


def suggest_candidates(raw_name: str) -> list:
    cleaned = normalize_text(raw_name)
    cleaned_no_prefix = DEPT_PREFIX_RE.sub("", cleaned).strip()
    if len(cleaned_no_prefix) <= 1:
        return []

    candidates = []

    # 1. 完全一致または別名一致の場合は、すでに確定済みなので候補を出さない
    if cleaned in ALIASES or cleaned_no_prefix in ALIASES:
        return []
    if cleaned in ITEM_DICTIONARY or cleaned_no_prefix in ITEM_DICTIONARY:
        return []

    # 2. 辞書語・別名が品名に含まれている場合のみ優先採用
    scored = []
    for alias, target in ALIASES.items():
        alias_norm = normalize_text(alias)
        if len(alias_norm) >= 2 and (alias_norm in cleaned or alias_norm in cleaned_no_prefix):
            if target != cleaned_no_prefix:
                scored.append((0.90, target))

    for word in ITEM_DICTIONARY:
        if word == cleaned_no_prefix:
            continue
        if len(cleaned_no_prefix) <= 2:
            # 短い語は誤ヒット防止のため完全/前方一致に近いものだけ
            if word.startswith(cleaned_no_prefix) and len(word) <= len(cleaned_no_prefix) + 2:
                scored.append((0.75, word))
            continue

        if word in cleaned_no_prefix:
            scored.append((0.85, word))
        else:
            ratio = difflib.SequenceMatcher(None, cleaned_no_prefix, word).ratio()
            if ratio >= 0.55:
                scored.append((ratio, word))

    scored.sort(key=lambda x: x[0], reverse=True)
    for _, word in scored:
        if word not in candidates:
            candidates.append(word)
        if len(candidates) >= 3:
            break

    return candidates


def clean_receipt_lines(text: str) -> list:
    items = []
    for line in text.splitlines():
        norm_line = normalize_text(line)
        if not norm_line or len(norm_line) < 2:
            continue
        if any(kw in norm_line for kw in IGNORE_KEYWORDS):
            continue

        # 割引・値引き表記の除去と末尾金額の除去
        name = re.sub(r"(値引|割引|▲|△|\d+%?OFF)", "", norm_line, flags=re.IGNORECASE).strip()
        name = re.sub(r"[¥￥]?\s*\d{1,3}(,\d{3})*円?\s*[*※外内軽]?\s*$", "", name).strip()
        name = re.sub(r"^[*※・■\-\d]+\s*", "", name).strip()
        name = DEPT_PREFIX_RE.sub("", name).strip()


        if len(name) >= 2:
            group = "日用品" if any(k in name for k in ["ペーパー", "ティッシュ", "洗剤", "ゴミ袋", "歯ブラシ", "シャンプー"]) else "食費"
            items.append({
                "raw": norm_line,
                "name": name,
                "group": group,
                "candidates": suggest_candidates(name)
            })
    return items


def preprocess_for_ocr(image: Image.Image) -> Image.Image:
    # メモリ節約のため最大幅を1600pxに制限
    max_width = 1600
    if image.width > max_width:
        ratio = max_width / float(image.width)
        new_height = max(1, int(image.height * ratio))
        image = image.resize((max_width, new_height), Image.Resampling.LANCZOS)

    gray = ImageOps.grayscale(image)
    gray = ImageOps.autocontrast(gray)
    return ImageEnhance.Contrast(gray).enhance(1.8)


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/scan", methods=["POST"])
def scan_receipt():
    if "receipt" not in request.files:
        return jsonify({"error": "画像ファイルが選択されていません"}), 400

    file = request.files["receipt"]
    if file.filename == "":
        return jsonify({"error": "ファイル名が空です"}), 400

    try:
        img_bytes = file.read()
        image = Image.open(io.BytesIO(img_bytes))
        processed = preprocess_for_ocr(image)

        extracted_text = ""
        used_ocr = False

        if TESSERACT_AVAILABLE:
            try:
                extracted_text = pytesseract.image_to_string(
                    processed,
                    lang="jpn",
                    config="--psm 6"
                )
                used_ocr = True
            except Exception:
                used_ocr = False

        items = clean_receipt_lines(extracted_text) if (used_ocr and extracted_text.strip()) else []

        if items:
            message = f"{len(items)}件の品名候補を読み取りました！"
        else:
            sample_raw = ["ｷﾔﾍﾞﾂ 198", "たまご10個 268", "牛孔 1000ml 228", "ﾄｲﾚｯﾄﾍﾟｰﾊﾟｰ 398", "食ﾊﾟﾝ6枚 158", "ﾁｮｺﾚｰﾄ 128"]
            items = []
            for s in sample_raw:
                norm_s = normalize_text(s)
                name = re.sub(r"\s*\d+.*$", "", norm_s).strip()
                items.append({
                    "raw": norm_s,
                    "name": name,
                    "group": "日用品" if "ペーパー" in name else "食費",
                    "candidates": suggest_candidates(name)
                })
            message = "OCR未検出またはデモモードのためサンプルを表示しました"

        return jsonify({"items": items, "message": message})

    except Exception as e:
        return jsonify({"error": f"画像の処理中にエラーが発生しました: {str(e)}"}), 500


@app.route("/api/suggest", methods=["POST"])
def api_suggest():
    data = request.get_json() or {}
    name = data.get("name", "")
    return jsonify({"candidates": suggest_candidates(name)})


if __name__ == "__main__":
    app.run(debug=True)
