import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

import store
from store import Note, NoteBook, dump_notes, parse_notes


def make_book(directory, notes=None):
    path = Path(directory) / "notes.json"
    if notes is not None:
        path.write_text(dump_notes(notes), encoding="utf-8")
    return NoteBook(path)


class NoteBookTests(unittest.TestCase):
    def test_round_trip_and_multi_word_search(self):
        with tempfile.TemporaryDirectory() as directory:
            book = make_book(directory)
            book.put(Note.create("Meeting", "Talk about the launch plan"))
            book.put(Note.create("Idea", "Green UI"))
            reloaded = NoteBook(book.path)
            self.assertEqual(len(reloaded.items), 2)
            self.assertEqual([n.title for n in reloaded.find("LAUNCH meeting")], ["Meeting"])
            self.assertEqual([n.title for n in reloaded.find("plan launch")], ["Meeting"])
            self.assertEqual(reloaded.find("launch green"), [])
            self.assertEqual(len(reloaded.find("  ")), 2)

    def test_old_files_default_new_fields_and_state_persists(self):
        contents = '[{"id":"a","title":"Note","body":"Text","created_at":"2026-01-01","updated_at":"2026-01-01"}]'
        note = parse_notes(contents)[0]
        self.assertEqual((note.pinned, note.color, note.folder), (False, "", ""))
        with tempfile.TemporaryDirectory() as directory:
            book = make_book(directory)
            book.put(replace(note, pinned=True, color="blue", folder="Work"))
            saved = NoteBook(book.path).items[0]
            self.assertEqual((saved.pinned, saved.color, saved.folder), (True, "blue", "Work"))

    def test_unknown_color_is_ignored_and_bad_pinned_rejected(self):
        note = parse_notes('[{"id":"a","title":"t","body":"b","color":"chartreuse"}]')[0]
        self.assertEqual(note.color, "")
        with self.assertRaises(ValueError):
            parse_notes('[{"id":"a","title":"t","body":"b","pinned":"yes"}]')

    def test_pinned_first_then_newest(self):
        old = Note("1", "old", "", "2026-01-01", "2026-01-01")
        new = Note("2", "new", "", "2026-02-01", "2026-02-01")
        pinned_old = Note("3", "pinned", "", "2025-01-01", "2025-01-01", pinned=True)
        with tempfile.TemporaryDirectory() as directory:
            book = make_book(directory, [old, new, pinned_old])
            self.assertEqual([n.title for n in book.items], ["pinned", "new", "old"])
            book.put(replace(old, pinned=True))
            self.assertEqual([n.title for n in book.items], ["old", "pinned", "new"])

    def test_merge_is_idempotent_and_collisions_get_new_ids(self):
        current = Note.create("Existing", "local")
        same = replace(current)
        clash = Note(current.id, "Imported", "different", current.created_at, current.updated_at)
        fresh = Note.create("Fresh", "new")
        with tempfile.TemporaryDirectory() as directory:
            book = make_book(directory, [current])
            self.assertEqual(book.merge([same, clash, fresh]), (2, 1))
            self.assertEqual(len(book.items), 3)
            self.assertEqual(len({n.id for n in book.items}), 3)
            self.assertEqual(book.merge([same, clash, fresh]), (1, 2))  # clash is new text-wise only once
            self.assertEqual(book.merge([fresh]), (0, 1))

    def test_unreadable_file_is_never_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "notes.json"
            path.write_text("{not json", encoding="utf-8")
            book = NoteBook(path)
            self.assertIsNotNone(book.error)
            with self.assertRaises(OSError):
                book.put(Note.create("x", "y"))
            self.assertEqual(path.read_text(encoding="utf-8"), "{not json")

    def test_failed_write_leaves_memory_unchanged(self):
        with tempfile.TemporaryDirectory() as directory:
            book = make_book(directory, [Note.create("Keep", "me")])
            with patch.object(store, "write_atomic", side_effect=OSError("disk full")):
                with self.assertRaises(OSError):
                    book.put(Note.create("New", "note"))
            self.assertEqual([n.title for n in book.items], ["Keep"])

    def test_remove(self):
        keep, drop = Note.create("Keep", "a"), Note.create("Drop", "b")
        with tempfile.TemporaryDirectory() as directory:
            book = make_book(directory, [keep, drop])
            book.remove(drop.id)
            self.assertEqual([n.title for n in NoteBook(book.path).items], ["Keep"])
            self.assertEqual(book.find("drop"), [])

    def test_folders(self):
        with tempfile.TemporaryDirectory() as directory:
            book = make_book(directory)
            self.assertEqual(book.add_folder("  Work   stuff "), "Work stuff")
            with self.assertRaises(ValueError):
                book.add_folder("work STUFF")
            with self.assertRaises(ValueError):
                book.add_folder("   ")
            note = Note.create("In folder", "text", folder="Work stuff")
            book.put(note)
            book.put(Note.create("Loose", "text"))
            self.assertEqual([n.title for n in book.find(folder="Work stuff")], ["In folder"])
            self.assertEqual(NoteBook(book.path).folder_names(), ["Work stuff"])
            book.delete_folder("Work stuff")
            reloaded = NoteBook(book.path)
            self.assertEqual(reloaded.folder_names(), [])
            self.assertEqual(len(reloaded.items), 2)
            self.assertTrue(all(n.folder == "" for n in reloaded.items))

    def test_invalid_import_is_rejected(self):
        with self.assertRaises(ValueError):
            parse_notes('{"not": "an array"}')


if __name__ == "__main__":
    unittest.main()
