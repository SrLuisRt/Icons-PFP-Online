import io
from pathlib import Path
from PIL import Image

ALLOWED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


def is_valid_image(file_path: str) -> bool:
    path = Path(file_path)
    if not path.is_file() or path.suffix.lower() not in ALLOWED_EXTENSIONS:
        return False
    try:
        with Image.open(path) as img:
            img.verify()
        return True
    except Exception:
        return False


def create_thumbnail_from_bytes(image_bytes: bytes, output_path: Path, size: int = 240) -> Path:
    """Redimensiona una imagen en memoria y la guarda como WebP liviana en la carpeta temporal."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        converted = img.convert("RGBA") if img.mode in ("RGBA", "LA", "P") else img.convert("RGB")
        converted.thumbnail((size, size), Image.Resampling.LANCZOS)
        converted.save(output_path, format="WEBP", quality=82, method=4)
    return output_path


def get_clean_extension(file_path: str) -> str:
    ext = Path(file_path).suffix.lower().lstrip(".")
    return "jpg" if ext == "jpeg" else (ext or "png")