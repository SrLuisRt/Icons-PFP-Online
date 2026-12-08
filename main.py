import gc
import sys
from pathlib import Path
import webview

from core.api import AppAPI, ThumbnailServer
from core.drive_service import DriveService
from core.temp_manager import TempManager


def get_paths():
    if getattr(sys, "frozen", False):
        app_dir = Path(sys.executable).resolve().parent
        bundle_dir = Path(sys._MEIPASS)
    else:
        app_dir = Path(__file__).resolve().parent
        bundle_dir = app_dir
    return app_dir, bundle_dir


def main():
    app_dir, bundle_dir = get_paths()

    temp_manager = TempManager()
    drive = DriveService(app_dir, bundle_dir)
    drive.authenticate()

    thumb_server = ThumbnailServer(temp_manager.temp_dir)
    thumb_server.start()

    api = AppAPI(drive, temp_manager, thumb_server)
    ui_path = (bundle_dir / "ui" / "index.html").resolve()

    window = webview.create_window(
        title="Icons Roulette",
        url=str(ui_path),
        js_api=api,
        width=1040,
        height=760,
        min_size=(860, 640),
        background_color="#0b0d13",
    )
    api._set_window(window)

    def on_closed():
        thumb_server.stop()
        temp_manager.cleanup()
        api._cleanup()
        gc.collect()

    window.events.closed += on_closed
    webview.start(debug=False)


if __name__ == "__main__":
    main()