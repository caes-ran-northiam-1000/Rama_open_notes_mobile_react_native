"""Tiny JSON note store: pinned/newest first, folders, cached search text, atomic writes.

The on-disk format is a JSON array of
{id, title, body, created_at, updated_at, pinned, color, folder}. Files written by
v0.1 (no color/folder) load fine, and v0.1 ignores the extra fields in v0.2 files.
Empty folders are remembered in a small `folders.json` next to the notes file.
"""

from __future__ import annotations

import json
import os
import tempfile
import uuid
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

COLORS = ("", "yellow", "green", "blue", "pink", "purple", "orange")
MAX_FOLDER_NAME = 40


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class Note:
    id: str
    title: str
    body: str
    created_at: str
    updated_at: str
    pinned: bool = False
    color: str = ""
    folder: str = ""

    @classmethod
    def create(cls, title: str = "", body: str = "", folder: str = "") -> "Note":
        now = _now()
        return cls(str(uuid.uuid4()), title, body, now, now, folder=folder)

    def edited(self, title: str, body: str, *, color: str | None = None, folder: str | None = None) -> "Note":
        """A copy with new content and a fresh timestamp; the stored note is only replaced after a save."""
        return replace(
            self,
            title=title,
            body=body,
            updated_at=_now(),
            color=self.color if color is None else color,
            folder=self.folder if folder is None else folder,
        )


def _note_from_dict(data: Any) -> Note:
    if not isinstance(data, dict):
        raise ValueError("Each note must be an object.")
    if not all(isinstance(data.get(key), str) for key in ("id", "title", "body")):
        raise ValueError("Each note needs string id, title, and body fields.")
    created_at = data.get("created_at") or _now()
    updated_at = data.get("updated_at") or created_at
    if not isinstance(created_at, str) or not isinstance(updated_at, str):
        raise ValueError("Note timestamps must be strings.")
    pinned = data.get("pinned", False)
    if not isinstance(pinned, bool):
        raise ValueError("Note pinned status must be a boolean.")
    color = data.get("color", "")
    folder = data.get("folder", "")
    if not isinstance(color, str) or not isinstance(folder, str):
        raise ValueError("Note color and folder must be strings.")
    if color not in COLORS:
        color = ""
    return Note(data["id"], data["title"], data["body"], created_at, updated_at, pinned, color, folder.strip())


def parse_notes(contents: str) -> list[Note]:
    try:
        data = json.loads(contents)
    except json.JSONDecodeError as error:
        raise ValueError(f"Invalid notes file: {error.msg}.") from error
    if not isinstance(data, list):
        raise ValueError("A notes file must contain a JSON array.")
    notes = [_note_from_dict(item) for item in data]
    if len({note.id for note in notes}) != len(notes):
        raise ValueError("A notes file contains duplicate note IDs.")
    return notes


def dump_notes(notes: list[Note]) -> str:
    return json.dumps([asdict(note) for note in notes], ensure_ascii=False, separators=(",", ":"))


def write_atomic(path: Path, data: bytes) -> None:
    """Write via a temp file + rename so a crash can never leave a half-written file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temp_name = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    try:
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, path)
    except BaseException:
        try:
            os.unlink(temp_name)
        except FileNotFoundError:
            pass
        raise


def _haystack(note: Note) -> str:
    return f"{note.title}\n{note.body}".casefold()


def _ordered(notes: list[Note]) -> list[Note]:
    """Pinned first, then most recently updated (the sorts are stable)."""
    ordered = sorted(notes, key=lambda note: note.updated_at, reverse=True)
    ordered.sort(key=lambda note: not note.pinned)
    return ordered


def clean_folder_name(name: str) -> str:
    cleaned = " ".join(name.split())
    if not cleaned:
        raise ValueError("Enter a folder name.")
    if len(cleaned) > MAX_FOLDER_NAME:
        raise ValueError(f"Folder names can be at most {MAX_FOLDER_NAME} characters.")
    return cleaned


class NoteBook:
    """All notes in memory (pinned, then newest first) with a cached lowercase copy for search."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.items: list[Note] = []
        self.error: str | None = None  # set if the file exists but can't be read
        self._text: dict[str, str] = {}
        self._folders_path = path.with_name("folders.json")
        self._folders: list[str] = []
        self._load()

    def _load(self) -> None:
        try:
            raw = json.loads(self._folders_path.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                self._folders = [name for name in raw if isinstance(name, str) and name.strip()]
        except (OSError, ValueError):
            pass
        try:
            notes = parse_notes(self.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return
        except (OSError, ValueError) as error:
            self.error = str(error)
            return
        self.items = _ordered(notes)
        self._text = {note.id: _haystack(note) for note in notes}

    # --- reading -----------------------------------------------------------

    def find(self, query: str = "", folder: str | None = None) -> list[Note]:
        """Notes (optionally in one folder) containing every word of the query. Don't mutate the result."""
        items = self.items if folder is None else [n for n in self.items if n.folder == folder]
        words = query.casefold().split()
        if not words:
            return items
        text = self._text
        return [n for n in items if all(word in text[n.id] for word in words)]

    def folder_names(self) -> list[str]:
        names = set(self._folders) | {note.folder for note in self.items if note.folder}
        return sorted(names, key=str.casefold)

    # --- notes -------------------------------------------------------------

    def put(self, note: Note) -> None:
        """Add or replace a note, keeping pinned-first / newest-first order."""
        self._commit(_ordered([note] + [n for n in self.items if n.id != note.id]))
        self._text[note.id] = _haystack(note)

    def remove(self, note_id: str) -> None:
        self._commit([n for n in self.items if n.id != note_id])
        self._text.pop(note_id, None)

    def merge(self, incoming: list[Note]) -> tuple[int, int]:
        """Add archive notes; returns (added, skipped).

        A note already here with the same id and text is skipped (so importing the
        same archive twice is harmless); same id but different text is kept as a
        separate note under a fresh id.
        """
        known = {note.id: note for note in self.items}
        added: list[Note] = []
        skipped = 0
        for note in incoming:
            existing = known.get(note.id)
            if existing is not None:
                if (existing.title, existing.body) == (note.title, note.body):
                    skipped += 1
                    continue
                note = replace(note, id=str(uuid.uuid4()))
            known[note.id] = note
            added.append(note)
        if added:
            self._commit(_ordered(self.items + added))
            for note in added:
                self._text[note.id] = _haystack(note)
        return len(added), skipped

    # --- folders -----------------------------------------------------------

    def add_folder(self, name: str) -> str:
        cleaned = clean_folder_name(name)
        if cleaned.casefold() in {existing.casefold() for existing in self.folder_names()}:
            raise ValueError(f"A folder named “{cleaned}” already exists.")
        self._write_folders(self._folders + [cleaned])
        return cleaned

    def delete_folder(self, name: str) -> None:
        """Remove a folder; its notes are kept and become unfiled."""
        if any(note.folder == name for note in self.items):
            self._commit(_ordered([replace(n, folder="") if n.folder == name else n for n in self.items]))
        self._write_folders([existing for existing in self._folders if existing != name])

    def _write_folders(self, folders: list[str]) -> None:
        write_atomic(self._folders_path, json.dumps(folders, ensure_ascii=False).encode("utf-8"))
        self._folders = folders

    # --- persistence -------------------------------------------------------

    def _commit(self, items: list[Note]) -> None:
        """Write to disk first; memory only changes if the write succeeded."""
        if self.error:
            raise OSError(f"the existing notes file is unreadable ({self.error}) so it won't be overwritten")
        write_atomic(self.path, dump_notes(items).encode("utf-8"))
        self.items = items
