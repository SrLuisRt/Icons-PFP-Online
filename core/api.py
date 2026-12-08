import base64
import gc
import http.server
import random
import socketserver
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Optional

import webview

from core.drive_service import DriveService
from core.image_processor import is_valid_image
from core.temp_manager import TempManager

# Curva dinámica fija (no editable): 30% -> 55% -> 80% -> 100%
PITY_CURVE = (0.30, 0.55, 0.80, 1.00)


class ThumbnailServer:
    """Servidor HTTP local solo en 127.0.0.1 para servir miniaturas temporales sin cargar base64 en RAM."""

    def __init__(self, temp_dir: Path):
        self.temp_dir = temp_dir
        self.httpd: Optional[socketserver.TCPServer] = None
        self.port: int = 0
        self._thread: Optional[threading.Thread] = None

    def start(self):
        directory = str(self.temp_dir)

        class QuietHandler(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, directory=directory, **kwargs)

            def end_headers(self):
                self.send_header("Cache-Control", "no-store, must-revalidate")
                self.send_header("Access-Control-Allow-Origin", "*")
                super().end_headers()

            def log_message(self, format, *args):
                pass

        class ThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
            daemon_threads = True
            allow_reuse_address = True

        self.httpd = ThreadingServer(("127.0.0.1", 0), QuietHandler)
        self.port = self.httpd.server_address[1]
        self._thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self._thread.start()

    def get_url(self, filename: str) -> str:
        return f"http://127.0.0.1:{self.port}/{filename}"

    def stop(self):
        if self.httpd:
            try:
                self.httpd.shutdown()
                self.httpd.server_close()
            except Exception:
                pass
            self.httpd = None


class AppAPI:
    def __init__(self, drive: DriveService, temp_manager: TempManager, thumb_server: ThumbnailServer):
        # Atributos internos con "_" para que pywebview no los serialice hacia JS
        self._drive = drive
        self._temp = temp_manager
        self._thumb_server = thumb_server
        self._window: Optional[webview.Window] = None
        self._catalog = {"categories": [], "pairs": [], "used_ids": [], "next_id": 1}
        self._max_pool = int(drive.settings.get("max_roulette_pool", 30))
        self._last_winner_id: Optional[int] = None

    def _set_window(self, window: webview.Window):
        self._window = window

    def _cleanup(self):
        self._catalog.clear()
        self._last_winner_id = None

    def _build_summary(self) -> dict:
        counts = {}
        for pair in self._catalog["pairs"]:
            cat = pair["category"]
            counts[cat] = counts.get(cat, 0) + 1

        categories_out = [
            {
                "id": c["id"],
                "name": c["name"],
                "count": counts.get(c["name"], 0),
            }
            for c in self._catalog["categories"]
        ]

        return {
            "ok": True,
            "is_guest": self._drive.is_guest,
            "categories": categories_out,
            "total_pairs": len(self._catalog["pairs"]),
            "next_id": self._catalog["next_id"],
        }

    def get_initial_data(self) -> dict:
        try:
            self._catalog = self._drive.scan_catalog()
            return self._build_summary()
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def refresh_catalog(self) -> dict:
        try:
            self._temp.clear_contents()
            self._catalog = self._drive.scan_catalog()
            gc.collect()
            return self._build_summary()
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def _generate_rounds(self, pool_payload: list) -> tuple:
        """
        Genera la secuencia completa de intentos (fallos + match final) usando la curva dinámica
        y el filtro anti-repetición para evitar re-descargar miniaturas durante los re-giros.
        """
        can_miss = len(pool_payload) > 1
        eligible_winners = [p for p in pool_payload if p["id"] != self._last_winner_id]
        if not eligible_winners:
            eligible_winners = list(pool_payload)

        rounds = []
        winner = None

        for idx, match_prob in enumerate(PITY_CURVE):
            attempt = idx + 1
            is_match = (not can_miss) or (random.random() < match_prob)

            if is_match:
                winner = random.choice(eligible_winners)
                rounds.append(
                    {
                        "attempt": attempt,
                        "matched": True,
                        "a_id": winner["id"],
                        "b_id": winner["id"],
                        "a_thumb": winner["a"]["thumb_url"],
                        "b_thumb": winner["b"]["thumb_url"],
                        "category": winner["category"],
                    }
                )
                break

            pair_a = random.choice(pool_payload)
            other_pairs = [p for p in pool_payload if p["id"] != pair_a["id"]]
            pair_b = random.choice(other_pairs)

            rounds.append(
                {
                    "attempt": attempt,
                    "matched": False,
                    "a_id": pair_a["id"],
                    "b_id": pair_b["id"],
                    "a_thumb": pair_a["a"]["thumb_url"],
                    "b_thumb": pair_b["b"]["thumb_url"],
                }
            )

        self._last_winner_id = winner["id"]
        return rounds, winner

    def prepare_roulette(self, category_name: str = "Todas") -> dict:
        try:
            pairs = self._catalog.get("pairs", [])
            if category_name and category_name != "Todas":
                filtered = [p for p in pairs if p["category"] == category_name]
            else:
                filtered = list(pairs)

            if not filtered:
                return {
                    "ok": False,
                    "error": f"No hay pares completos en '{category_name}'. Sube al menos un conjunto primero.",
                }

            self._temp.clear_contents()
            gc.collect()

            pool_size = min(len(filtered), self._max_pool)
            pool = random.sample(filtered, pool_size)

            self._drive._ensure_token_fresh()

            download_tasks = []
            for pair in pool:
                pair_id = pair["id"]
                download_tasks.append((pair["a"], self._temp.get_file_path(f"thumb_{pair_id}_a.webp")))
                download_tasks.append((pair["b"], self._temp.get_file_path(f"thumb_{pair_id}_b.webp")))

            with ThreadPoolExecutor(max_workers=6) as executor:
                futures = [
                    executor.submit(self._drive.download_thumbnail, info, path)
                    for info, path in download_tasks
                ]
                for future in futures:
                    future.result()

            cache_buster = random.randint(10000, 99999)
            pool_payload = []

            for pair in pool:
                pair_id = pair["id"]
                url_a = self._thumb_server.get_url(f"thumb_{pair_id}_a.webp")
                url_b = self._thumb_server.get_url(f"thumb_{pair_id}_b.webp")
                pool_payload.append(
                    {
                        "id": pair_id,
                        "category": pair["category"],
                        "a": {
                            "file_id": pair["a"]["file_id"],
                            "name": pair["a"]["name"],
                            "thumb_url": f"{url_a}?v={cache_buster}",
                        },
                        "b": {
                            "file_id": pair["b"]["file_id"],
                            "name": pair["b"]["name"],
                            "thumb_url": f"{url_b}?v={cache_buster}",
                        },
                    }
                )

            rounds, winner_payload = self._generate_rounds(pool_payload)

            return {
                "ok": True,
                "pool": pool_payload,
                "rounds": rounds,
                "winner": winner_payload,
                "total_in_category": len(filtered),
            }
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def _decode_data_url_to_temp(self, data_url: str, original_name: str, tag: str) -> Path:
        if "," in data_url:
            data_url = data_url.split(",", 1)[1]
        raw_bytes = base64.b64decode(data_url)
        ext = Path(original_name).suffix.lower() or ".png"
        temp_path = self._temp.get_file_path(f"upload_{tag}_{random.randint(1000, 9999)}{ext}")
        with open(temp_path, "wb") as f:
            f.write(raw_bytes)
        return temp_path

    def upload_pair(
        self,
        folder_id: str,
        name_a: str,
        data_a: str,
        name_b: str,
        data_b: str,
    ) -> dict:
        temp_a: Optional[Path] = None
        temp_b: Optional[Path] = None
        if self._drive.is_guest:
            return {"ok": False, "error": "Modo invitado: solo lectura."}
        try:
            temp_a = self._decode_data_url_to_temp(data_a, name_a, "a")
            temp_b = self._decode_data_url_to_temp(data_b, name_b, "b")

            if not is_valid_image(str(temp_a)) or not is_valid_image(str(temp_b)):
                return {
                    "ok": False,
                    "error": "Una de las imágenes no es válida. Usa PNG, JPG o WEBP.",
                }

            uploaded = self._drive.upload_pair(folder_id, str(temp_a), str(temp_b))
            self._catalog = self._drive.scan_catalog()
            summary = self._build_summary()
            summary["uploaded"] = {
                "id": uploaded["id"],
                "name_a": uploaded["a"]["name"],
                "name_b": uploaded["b"]["name"],
            }
            return summary
        except Exception as e:
            return {"ok": False, "error": str(e)}
        finally:
            for path in (temp_a, temp_b):
                if path and path.exists():
                    try:
                        path.unlink()
                    except OSError:
                        pass
            gc.collect()

    def download_winner(
        self,
        pair_id: int,
        file_a_id: str,
        file_a_name: str,
        file_b_id: str,
        file_b_name: str,
    ) -> dict:
        try:
            target_dir = None
            if self._window:
                folder_type = getattr(
                    getattr(webview, "FileDialog", None),
                    "FOLDER",
                    getattr(webview, "FOLDER_DIALOG", 20),
                )
                selected = self._window.create_file_dialog(folder_type)
                if selected and len(selected) > 0:
                    target_dir = Path(selected[0])
                else:
                    return {"ok": False, "cancelled": True}

            if not target_dir:
                target_dir = Path.home() / "Downloads"

            bytes_a = self._drive.download_original_bytes(file_a_id)
            bytes_b = self._drive.download_original_bytes(file_b_id)

            with open(target_dir / file_a_name, "wb") as f:
                f.write(bytes_a)
            with open(target_dir / file_b_name, "wb") as f:
                f.write(bytes_b)

            del bytes_a, bytes_b
            gc.collect()

            return {
                "ok": True,
                "folder": str(target_dir),
                "files": [file_a_name, file_b_name],
            }
        except Exception as e:
            return {"ok": False, "error": str(e)}

    def trash_pair(self, file_a_id: str, file_b_id: str) -> dict:
        if self._drive.is_guest:
            return {"ok": False, "error": "Modo invitado: solo lectura."}
        try:
            self._drive.trash_pair(file_a_id, file_b_id)
            self._temp.clear_contents()
            self._catalog = self._drive.scan_catalog()
            gc.collect()
            return self._build_summary()
        except Exception as e:
            return {"ok": False, "error": str(e)}