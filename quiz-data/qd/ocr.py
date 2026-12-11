"""Focused lazy OCR and Unicode script/corruption detection helpers."""

from __future__ import annotations

import io
import os
import re
import shutil
import unicodedata
from pathlib import Path

import pymupdf

try:
    import pytesseract
    from PIL import Image
except ImportError:  # pragma: no cover - optional in pure unit envs
    pytesseract = None  # type: ignore[assignment]
    Image = None  # type: ignore[assignment]

SCRIPT_RANGES = {
    "ml": re.compile(r"[\u0D00-\u0D7F]"),
    "hi": re.compile(r"[\u0900-\u097F]"),
    "sa": re.compile(r"[\u0900-\u097F]"),
    "ar": re.compile(r"[\u0600-\u06FF]"),
}

TESSERACT_LANGS = {
    "ml": "mal+eng",
    "hi": "hin+eng",
    "sa": "san+eng",
    "ar": "ara+eng",
    "en": "eng",
}

KRUTIDEV_MARKERS_RE = re.compile(r"(?:Ê½|±É|ºÉ|\|É|¨É|Eò|<EòÉ|aebmf|bqWnäv)")
REPEATED_GLYPH_RE = re.compile(r"([^\W\d_.\-_*])\1{3,}", re.UNICODE)
PUA_RE = re.compile(r"[\uE000-\uF8FF]")


def infer_course_lang(code: str, default_lang: str = "auto") -> str:
    """Infer primary language from SGOU course code (`B21ML01LC`, `SGB24HD101AC`, etc.)."""
    if default_lang != "auto":
        return default_lang
    c = code.upper()
    tag = ""
    if c.startswith("SGB24") and len(c) >= 7:
        tag = c[5:7]
    elif len(c) >= 5:
        tag = c[3:5]
    return {"ML": "ml", "HD": "hi", "SN": "sa", "AR": "ar"}.get(tag, "en")


def normalize_unicode(text: str) -> str:
    """Normalize text to NFC while preserving Malayalam ZWJ/ZWNJ and cleaning control chars."""
    if not text:
        return ""
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+", " ", text)
    return unicodedata.normalize("NFC", cleaned)


def detect_text_corruption(text: str, language: str = "en") -> tuple[bool, str | None]:
    """Detect broken ToUnicode CMap, KrutiDev/ML-TT legacy ASCII, PUA, or missing script."""
    if not text:
        return False, None

    if text.count("\ufffd") >= 2:
        return True, "replacement_char"

    if len(PUA_RE.findall(text)) >= 2:
        return True, "pua_glyphs"

    if KRUTIDEV_MARKERS_RE.search(text):
        return True, "legacy_ascii_font"

    stripped = re.sub(r"\s+", "", text)
    if len(stripped) >= 24:
        rep_hits = sum(len(m.group(0)) for m in REPEATED_GLYPH_RE.finditer(stripped))
        if rep_hits >= 10 and (rep_hits / len(stripped)) >= 0.12:
            return True, "repeated_glyph_cmap"

    script_re = SCRIPT_RANGES.get(language)
    if script_re and len(stripped) >= 160 and not script_re.search(text):
        return True, f"missing_{language}_script"

    return False, None


def find_tesseract_cmd() -> str | None:
    """Locate tesseract binary on PATH or standard Windows install directories."""
    on_path = shutil.which("tesseract")
    if on_path:
        return on_path
    for candidate in (
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
        str(Path.home() / "AppData" / "Local" / "Programs" / "Tesseract-OCR" / "tesseract.exe"),
    ):
        if Path(candidate).exists():
            return candidate
    return None


def find_tessdata_dir() -> Path | None:
    """Prefer repo-local `quiz-data/.tessdata/` when populated with multilingual models."""
    local_dir = Path(__file__).resolve().parent.parent / ".tessdata"
    if local_dir.exists() and any(local_dir.glob("*.traineddata")):
        return local_dir
    env_dir = os.environ.get("TESSDATA_PREFIX")
    if env_dir and Path(env_dir).exists():
        return Path(env_dir)
    return None


def ocr_pdf_pages(
    pdf_path: Path,
    page_indices: list[int],
    language: str = "en",
    dpi: int = 260,
    psm: int = 6,
) -> dict[int, str]:
    """Lazily rasterize and OCR only the specified 0-based page indices."""
    if pytesseract is None or Image is None:
        raise RuntimeError("pytesseract and pillow are required for OCR")
    tess_cmd = find_tesseract_cmd()
    if not tess_cmd:
        raise RuntimeError("tesseract executable not found")

    pytesseract.pytesseract.tesseract_cmd = tess_cmd
    tess_lang = TESSERACT_LANGS.get(language, "eng")
    tessdata_dir = find_tessdata_dir()
    config = f"--psm {psm}"
    if tessdata_dir is not None:
        os.environ["TESSDATA_PREFIX"] = str(tessdata_dir)

    results: dict[int, str] = {}
    doc = pymupdf.open(str(pdf_path))
    try:
        total = len(doc)
        for idx in page_indices:
            if not (0 <= idx < total):
                continue
            pix = doc[idx].get_pixmap(dpi=dpi, alpha=False)
            with Image.open(io.BytesIO(pix.tobytes("png"))) as img:
                raw = pytesseract.image_to_string(img, lang=tess_lang, config=config)
            results[idx] = normalize_unicode(raw)
    finally:
        doc.close()
    return results
