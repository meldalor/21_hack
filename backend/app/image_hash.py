from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

PHASH_BITS = 64
PHASH_MAX_DISTANCE = 8


def compute_dhash(raw_bytes: bytes | None) -> str | None:
    """Compute a 64-bit difference hash (dHash) as 16-char lowercase hex.

    Returns None when bytes do not represent a valid raster image.
    """
    if not raw_bytes:
        return None
    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            gray = ImageOps.exif_transpose(img).convert("L").resize((9, 8), Image.Resampling.LANCZOS)
            getter = getattr(gray, "get_flattened_data", gray.getdata)
            pixels = list(getter())
    except (UnidentifiedImageError, OSError, ValueError):
        return None

    bits = 0
    for row in range(8):
        row_start = row * 9
        for col in range(8):
            bits = (bits << 1) | (1 if pixels[row_start + col] > pixels[row_start + col + 1] else 0)
    return f"{bits:016x}"


def hamming_distance(hash_a: str, hash_b: str) -> int:
    return (int(hash_a, 16) ^ int(hash_b, 16)).bit_count()


def similarity_percent(distance: int) -> int:
    return max(0, min(100, round((1 - distance / PHASH_BITS) * 100)))
