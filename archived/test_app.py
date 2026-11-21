import asyncio
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import flet as ft

import main as app
from archive import decrypt_archive, encrypt_archive
from store import Note, NoteBook


class FakeClipboard:
    value = ""

    async def get(self):
        return self.value


class FakePage:
    def __init__(self):
        self.services = []
        self.controls = []
        self.dialogs = []
        self.platform_brightness = ft.Brightness.LIGHT
        self.clipboard = FakeClipboard()

    def add(self, *controls):
        self.controls.extend(controls)

    def update(self):
        pass

    def show_dialog(self, dialog):
        dialog.open = True
        self.dialogs.append(dialog)

    def pop_dialog(self):
        if not self.dialogs:
            return None
        dialog = self.dialogs.pop()
        dialog.open = False
        return dialog

    def run_task(self, handler, *args, **kwargs):
        return asyncio.run(handler(*args, **kwargs))


class FakePicker:
    def __init__(self, data, export_path):
        self.data, self.export_path, self.saved = data, export_path, None

    async def pick_files(self, **_kwargs):
        return [SimpleNamespace(path=None, bytes=self.data)]

    async def save_file(self, **kwargs):
        self.saved = kwargs.get("src_bytes")
        return str(self.export_path)


def walk(control):
    yield control
    for child in getattr(control, "controls", []) or []:
        yield from walk(child)
    content = getattr(control, "content", None)
    if content is not None and not isinstance(content, str):
        yield from walk(content)
    for child in getattr(control, "actions", []) or []:
        yield from walk(child)


def find(page, predicate):
    return next(c for c in walk(page.controls[0]) if predicate(c))


def panel_item(page, label):
    return find(page, lambda c: getattr(c, "data", None) == label)


class MobileAppTests(unittest.TestCase):
    def launch(self, directory, picker=None):
        page = FakePage()
        patches = [
            patch.object(app, "data_file", return_value=Path(directory) / "notes.json"),
            patch.object(app, "settings_file", return_value=Path(directory) / "settings.json"),
            patch.object(app.ft, "Clipboard", return_value=page.clipboard),
        ]
        if picker is not None:
            patches.append(patch.object(app.ft, "FilePicker", return_value=picker))
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        app.main(page)
        return page

    def test_notes_folders_silent_paste_and_autosave_on_back(self):
        with tempfile.TemporaryDirectory() as directory:
            page = self.launch(directory)
            notes_path = Path(directory) / "notes.json"

            find(page, lambda c: getattr(c, "content", None) == "New note").on_click(None)
            title = find(page, lambda c: isinstance(c, ft.TextField) and c.hint_text == "Title")
            text = find(page, lambda c: isinstance(c, ft.TextField) and c.hint_text == "Write something…")
            title.value, text.value = "Mobile note", "Written on a phone"
            find(page, lambda c: getattr(c, "tooltip", None) == "Back").on_click(None)  # back saves
            self.assertEqual(NoteBook(notes_path).items[0].title, "Mobile note")

            panel_item(page, "New folder").on_click(None)
            dialog = page.dialogs[-1]
            dialog.content.content.value = "Ideas"
            dialog.actions[1].on_click(None)
            self.assertEqual(NoteBook(notes_path).folder_names(), ["Ideas"])

            before = len(page.dialogs)
            page.clipboard.value = "Quick thought. More text."
            panel_item(page, "Paste from clipboard").on_click(None)
            self.assertEqual(len(page.dialogs), before)  # silent
            pasted = NoteBook(notes_path).items[0]
            self.assertEqual((pasted.title, pasted.folder), ("Quick thought.", "Ideas"))

    def test_import_summary_and_export(self):
        with tempfile.TemporaryDirectory() as directory:
            export_path = Path(directory) / "out.ron"
            data = encrypt_archive([Note.create("A", "one"), Note.create("B", "two")], "archive password")
            picker = FakePicker(data, export_path)
            page = self.launch(directory, picker)

            for expected in ("Imported 2 notes.", "Imported 0 notes, skipped 2 already here."):
                panel_item(page, "Import notes…").on_click(None)
                dialog = page.dialogs[-1]
                dialog.content.content.controls[0].value = "archive password"
                dialog.actions[1].on_click(None)
                self.assertEqual(page.dialogs[-1].content.value, expected)
                page.pop_dialog()

            panel_item(page, "Export notes…").on_click(None)
            dialog = page.dialogs[-1]
            password, confirm = dialog.content.content.controls[:2]
            password.value = confirm.value = "another archive password"
            dialog.actions[1].on_click(None)
            exported = decrypt_archive(export_path.read_bytes(), "another archive password")
            self.assertEqual(sorted(n.title for n in exported), ["A", "B"])


if __name__ == "__main__":
    unittest.main()
