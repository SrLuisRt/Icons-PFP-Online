import atexit
import glob
import os
import shutil
import tempfile
from pathlib import Path

TEMP_PREFIX = "icons_roulette_cache_"


class TempManager:
    def __init__(self):
        self.cleanup_old_sessions()
        self.temp_dir = Path(tempfile.mkdtemp(prefix=TEMP_PREFIX))
        atexit.register(self.cleanup)

    @staticmethod
    def cleanup_old_sessions():
        """Elimina carpetas temporales huérfanas de cierres forzados anteriores."""
        pattern = os.path.join(tempfile.gettempdir(), f"{TEMP_PREFIX}*")
        for path in glob.glob(pattern):
            shutil.rmtree(path, ignore_errors=True)

    def get_file_path(self, filename: str) -> Path:
        return self.temp_dir / filename

    def clear_contents(self):
        """Vacía el caché actual sin eliminar la carpeta base (útil al cambiar de categoría)."""
        if not self.temp_dir.exists():
            return
        for item in self.temp_dir.iterdir():
            if item.is_file():
                try:
                    item.unlink()
                except OSError:
                    pass
            elif item.is_dir():
                shutil.rmtree(item, ignore_errors=True)

    def cleanup(self):
        """Borra por completo la carpeta temporal al cerrar la aplicación."""
        if self.temp_dir.exists():
            shutil.rmtree(self.temp_dir, ignore_errors=True)