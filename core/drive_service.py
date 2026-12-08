import io
import json
import mimetypes
import threading
from pathlib import Path
from typing import List, Optional

import requests
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload, MediaIoBaseDownload

from core.id_manager import get_next_free_id, group_pairs
from core.image_processor import create_thumbnail_from_bytes, get_clean_extension

SCOPES = ["https://www.googleapis.com/auth/drive"]


class DriveService:
    def __init__(self, app_dir: Path, bundle_dir: Optional[Path] = None):
        self.app_dir = app_dir
        self.bundle_dir = bundle_dir or app_dir

        local_creds = self.app_dir / "config" / "credentials.json"
        bundled_creds = self.bundle_dir / "config" / "credentials.json"
        self.credentials_path = local_creds if local_creds.exists() else bundled_creds

        self.token_path = self.app_dir / "config" / "token.json"

        local_settings = self.app_dir / "config" / "settings.json"
        bundled_settings = self.bundle_dir / "config" / "settings.json"
        self.settings_path = local_settings if local_settings.exists() else bundled_settings

        self.settings = self._load_settings()
        self.root_folder_id = self.settings["root_folder_id"]
        self.api_key = self.settings.get("api_key", "").strip()
        self.thumbnail_size = int(self.settings.get("thumbnail_size", 240))

        self.creds: Optional[Credentials] = None
        self.service = None
        self.is_guest: bool = False
        self._lock = threading.Lock()

    def _load_settings(self) -> dict:
        if not self.settings_path.exists():
            raise FileNotFoundError(f"No se encontró configuración en {self.settings_path}.")
        with open(self.settings_path, "r", encoding="utf-8") as f:
            return json.load(f)

    def authenticate(self):
        """
        Si existe config/credentials.json, entra en Modo Admin (OAuth).
        Si no existe, entra automáticamente en Modo Invitado (solo lectura con API Key).
        """
        if self.credentials_path.exists():
            creds = None
            if self.token_path.exists():
                creds = Credentials.from_authorized_user_file(str(self.token_path), SCOPES)

            if not creds or not creds.valid:
                if creds and creds.expired and creds.refresh_token:
                    creds.refresh(Request())
                else:
                    flow = InstalledAppFlow.from_client_secrets_file(
                        str(self.credentials_path), SCOPES
                    )
                    creds = flow.run_local_server(port=0)

                self.token_path.parent.mkdir(parents=True, exist_ok=True)
                with open(self.token_path, "w", encoding="utf-8") as token_file:
                    token_file.write(creds.to_json())

            self.creds = creds
            self.is_guest = False
            self.service = build("drive", "v3", credentials=creds, cache_discovery=False)
            return

        if self.api_key:
            self.creds = None
            self.is_guest = True
            self.service = build("drive", "v3", developerKey=self.api_key, cache_discovery=False)
            return

        raise FileNotFoundError(
            "No se encontró config/credentials.json ni una 'api_key' en settings.json."
        )

    def _ensure_token_fresh(self):
        if self.is_guest:
            return
        if self.creds and self.creds.expired and self.creds.refresh_token:
            self.creds.refresh(Request())
            with open(self.token_path, "w", encoding="utf-8") as token_file:
                token_file.write(self.creds.to_json())

    def list_categories(self) -> List[dict]:
        query = (
            f"'{self.root_folder_id}' in parents "
            "and mimeType = 'application/vnd.google-apps.folder' "
            "and trashed = false"
        )
        categories = []
        page_token = None

        with self._lock:
            while True:
                response = (
                    self.service.files()
                    .list(
                        q=query,
                        spaces="drive",
                        fields="nextPageToken, files(id, name)",
                        orderBy="name",
                        pageToken=page_token,
                    )
                    .execute()
                )
                categories.extend(response.get("files", []))
                page_token = response.get("nextPageToken")
                if not page_token:
                    break

        return categories

    def list_files_in_folder(self, folder_id: str, category_name: str) -> List[dict]:
        query = (
            f"'{folder_id}' in parents "
            "and mimeType contains 'image/' "
            "and trashed = false"
        )
        files = []
        page_token = None

        with self._lock:
            while True:
                response = (
                    self.service.files()
                    .list(
                        q=query,
                        spaces="drive",
                        fields="nextPageToken, files(id, name, mimeType, thumbnailLink)",
                        pageSize=1000,
                        pageToken=page_token,
                    )
                    .execute()
                )
                for item in response.get("files", []):
                    item["category"] = category_name
                    item["folder_id"] = folder_id
                    files.append(item)
                page_token = response.get("nextPageToken")
                if not page_token:
                    break

        return files

    def scan_catalog(self) -> dict:
        categories = self.list_categories()
        all_files = []
        for cat in categories:
            all_files.extend(self.list_files_in_folder(cat["id"], cat["name"]))

        pairs, used_ids = group_pairs(all_files)
        next_id = get_next_free_id(used_ids)

        return {
            "categories": categories,
            "pairs": pairs,
            "used_ids": used_ids,
            "next_id": next_id,
        }

    def upload_pair(self, folder_id: str, path_a: str, path_b: str) -> dict:
        if self.is_guest:
            raise PermissionError("Modo invitado: no se pueden subir archivos.")

        catalog = self.scan_catalog()
        pair_id = catalog["next_id"]

        ext_a = get_clean_extension(path_a)
        ext_b = get_clean_extension(path_b)
        name_a = f"{pair_id}.{ext_a}"
        name_b = f"{pair_id}.1.{ext_b}"

        uploaded_a = self._upload_single_file(folder_id, path_a, name_a)
        uploaded_b = self._upload_single_file(folder_id, path_b, name_b)

        return {
            "id": pair_id,
            "a": uploaded_a,
            "b": uploaded_b,
        }

    def _upload_single_file(self, folder_id: str, local_path: str, drive_name: str) -> dict:
        mime_type, _ = mimetypes.guess_type(local_path)
        mime_type = mime_type or "image/png"

        metadata = {"name": drive_name, "parents": [folder_id]}
        media = MediaFileUpload(local_path, mimetype=mime_type, resumable=True)

        with self._lock:
            result = (
                self.service.files()
                .create(
                    body=metadata,
                    media_body=media,
                    fields="id, name, mimeType, thumbnailLink",
                )
                .execute()
            )
        return result

    def download_thumbnail(self, file_info: dict, dest_path: Path) -> Path:
        if dest_path.exists():
            return dest_path

        self._ensure_token_fresh()
        thumb_url = file_info.get("thumbnail_link")

        if thumb_url:
            sized_url = thumb_url.replace("=s220", f"=s{self.thumbnail_size}")
            headers = {}
            if not self.is_guest and self.creds and self.creds.token:
                headers["Authorization"] = f"Bearer {self.creds.token}"

            try:
                resp = requests.get(sized_url, headers=headers, timeout=10)
                if resp.status_code == 200 and resp.content:
                    return create_thumbnail_from_bytes(
                        resp.content, dest_path, size=self.thumbnail_size
                    )
            except requests.RequestException:
                pass

        raw_bytes = self.download_original_bytes(file_info["file_id"])
        return create_thumbnail_from_bytes(raw_bytes, dest_path, size=self.thumbnail_size)

    def download_original_bytes(self, file_id: str) -> bytes:
        buffer = io.BytesIO()
        with self._lock:
            request = self.service.files().get_media(fileId=file_id)
            downloader = MediaIoBaseDownload(buffer, request)
            done = False
            while not done:
                _, done = downloader.next_chunk()
        return buffer.getvalue()

    def trash_pair(self, file_id_a: str, file_id_b: str):
        if self.is_guest:
            raise PermissionError("Modo invitado: no se pueden eliminar archivos.")

        with self._lock:
            self.service.files().update(fileId=file_id_a, body={"trashed": True}).execute()
            self.service.files().update(fileId=file_id_b, body={"trashed": True}).execute()