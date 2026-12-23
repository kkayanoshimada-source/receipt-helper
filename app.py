import difflib
import io
import re
from flask import Flask, jsonify, render_template, request
from PIL import Image, ImageEnhance, ImageOps

# RenderやローカルでTesseractが入っていない場合でもエラーで落ちないように配慮
try:
    import pytesseract
    TESSERACT_AVAILABLE = True
except ImportError:
    TESSERACT_AVAILABLE = False

app = Flask(__name__)

# よくあるレシート表記ゆれ・略称から推測するための辞書（自由に追加できます）
ITEM_DICTIONARY = [
    "牛乳", "たまご", "卵", "食パン", "バター", "ヨーグルト", "チーズ",
    "キャベツ", "にんじん", "玉ねぎ", "じゃがいも", "トマト", "きゅうり",
    "もやし", "ほうれん草", "レタス", "バナナ", "りんご", "みかん",
    "豚肉", "牛肉", "鶏もも肉", "鶏むね肉", "ひき肉", "ウインナー",
    "ハム", "ベーコン", "豆腐", "納豆", "油揚げ", "こんにゃく",
    "醤油", "みそ", "砂糖", "塩", "マヨネーズ", "ケチャップ", "サラダ油",
    "コーヒー", "お茶", "水", "ジュース", "お菓子", "チョコレート", "アイス",
    "ティッシュ", "トイレットペーパー", "洗剤", "シャンプー", "ゴミ袋"
]

# レシート内の不要な行（合計・日時・電話など）を弾くためのキーワード
IGNORE_KEYWORDS = [
    "合計", "小計", "税", "預り", "釣", "電話", "TEL", "領収", "レシート",
    "年", "月", "日", "店", "No.", "対象", "軽減", "レジ", "担当", "ポイント"
]

def suggest_candidates(raw_name: str) -> list:
    """読み取った品名から、修正候補を最大3つ推測して返す（Pythonならではの処理）"""
    cleaned = raw_name.strip()
    candidates = []

    # 1. 部分一致・略称補正
    for word in ITEM_DICTIONARY:
        if word in cleaned or cleaned in word:
            if word != cleaned and word not in candidates:
                candidates.append(word)

    # 2. difflibによるあいまい検索（OCRの1文字違いなどを吸収）
    close_matches = difflib.get_close_matches(cleaned, ITEM_DICTIONARY, n=3, cutoff=0.4)
    for match in close_matches:
        if match != cleaned and match not in candidates:
            candidates.append(match)

    return candidates[:3]

def clean_receipt_lines(text: str) -> list:
    """OCRの生テキストから品名らしい行だけを抽出し、金額や記号を取り除く"""
    items = []
    for line in text.splitlines():
        line = line.strip()
        if not line or len(line) < 2:
            continue
        # 無視するキーワードが含まれていたらスキップ
        if any(kw in line for kw in IGNORE_KEYWORDS):
            continue
        # 末尾の金額（例: 198, ¥198, 198円, ※など）を正規表現で除去
        name = re.sub(r'[¥￥]?\s*\d{1,3}(,\d{3})*円?\s*[*※外内軽]?\s*$', '', line).strip()
        name = re.sub(r'^[*※・■\-\d]+\s*', '', name).strip()

        if len(name) >= 2:
            items.append({
                "raw": line,
                "name": name,
                "group": "食費",
                "candidates": suggest_candidates(name)
            })
    return items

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

        # 画像の前処理（グレースケール化＆コントラスト強調で読み取り精度UP）
        gray = ImageOps.grayscale(image)
        enhanced = ImageEnhance.Contrast(gray).enhance(2.0)

        extracted_text = ""
        used_ocr = False

        if TESSERACT_AVAILABLE:
            try:
                extracted_text = pytesseract.image_to_string(enhanced, lang="jpn")
                used_ocr = True
            except Exception:
                # Tesseract本体が未インストールの環境用フォールバック
                used_ocr = False

        if used_ocr and extracted_text.strip():
            items = clean_receipt_lines(extracted_text)
            message = f"{len(items)}件の品名候補を読み取りました！"
        else:
            # OCRエンジン未導入時のデモデータ（動作確認用）
            sample_raw = ["ｷﾔﾍﾞﾂ 198", "たまご10個 268", "牛孔 1000ml 228", "ﾄｲﾚｯﾄﾍﾟｰﾊﾟｰ 398", "食ﾊﾟﾝ6枚 158", "ﾁｮｺﾚｰﾄ 128"]
            items = []
            for s in sample_raw:
                name = re.sub(r'\s*\d+\s*$', '', s).strip()
                items.append({
                    "raw": s,
                    "name": name,
                    "group": "日用品" if "ﾍﾟｰﾊﾟｰ" in name else "食費",
                    "candidates": suggest_candidates(name)
                })
            message = "デモモードでサンプルを読み込みました（Tesseract導入で実画像OCRが有効になります）"

        return jsonify({"items": items, "message": message})

    except Exception as e:
        return jsonify({"error": f"画像の処理中にエラーが発生しました: {str(e)}"}), 500

@app.route("/api/suggest", methods=["POST"])
def api_suggest():
    """手動入力した品名に対しても候補を返すAPI"""
    data = request.get_json() or {}
    name = data.get("name", "")
    return jsonify({"candidates": suggest_candidates(name)})

if __name__ == "__main__":
    app.run(debug=True)
