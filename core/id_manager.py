import re
from typing import Dict, List, Optional, Tuple

PAIR_PATTERN = re.compile(r"^(\d+)(\.1)?\.([a-zA-Z0-9]+)$")


def parse_icon_filename(filename: str) -> Optional[Tuple[int, str, str]]:
    """
    Analiza un nombre como '12.png' o '12.1.jpg'.
    Devuelve (id_numerico, lado 'a'|'b', extension) o None si no cumple el formato.
    """
    match = PAIR_PATTERN.match(filename.strip())
    if not match:
        return None
    pair_id = int(match.group(1))
    side = "b" if match.group(2) == ".1" else "a"
    ext = match.group(3).lower()
    return pair_id, side, ext


def group_pairs(files: List[dict]) -> Tuple[List[dict], List[int]]:
    """
    Agrupa una lista de archivos de Drive en conjuntos completos (N y N.1).
    Retorna:
      - lista de pares completos listos para la ruleta
      - lista ordenada de todos los IDs numéricos ocupados (incluso incompletos)
    """
    grouped: Dict[int, dict] = {}
    used_ids = set()

    for file_item in files:
        parsed = parse_icon_filename(file_item.get("name", ""))
        if not parsed:
            continue

        pair_id, side, _ = parsed
        used_ids.add(pair_id)

        if pair_id not in grouped:
            grouped[pair_id] = {
                "id": pair_id,
                "category": file_item.get("category", "Sin categoría"),
                "folder_id": file_item.get("folder_id", ""),
                "a": None,
                "b": None,
            }

        grouped[pair_id][side] = {
            "file_id": file_item["id"],
            "name": file_item["name"],
            "thumbnail_link": file_item.get("thumbnailLink"),
            "mime_type": file_item.get("mimeType", ""),
        }

    complete_pairs = [
        pair for pair in grouped.values()
        if pair["a"] is not None and pair["b"] is not None
    ]
    complete_pairs.sort(key=lambda item: item["id"])

    return complete_pairs, sorted(used_ids)


def get_next_free_id(used_ids: List[int]) -> int:
    """Devuelve el entero positivo más bajo que no esté en uso (rellena huecos)."""
    used_set = set(used_ids)
    candidate = 1
    while candidate in used_set:
        candidate += 1
    return candidate