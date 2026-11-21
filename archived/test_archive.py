import unittest
from dataclasses import replace

from archive import decrypt_archive, encrypt_archive
from store import Note


class ArchiveTests(unittest.TestCase):
    def test_round_trip_hides_note_content_and_keeps_metadata(self):
        notes = [
            replace(Note.create("Personal idea", "Keep this private."), pinned=True, color="pink", folder="Home"),
            Note.create("Second", "More private text."),
        ]
        payload = encrypt_archive(notes, "a long archive passphrase")
        self.assertNotIn(b"Personal idea", payload)
        self.assertNotIn(b"Keep this private.", payload)
        self.assertEqual(decrypt_archive(payload, "a long archive passphrase"), notes)

    def test_wrong_password_is_rejected(self):
        payload = encrypt_archive([Note.create("Private", "Text")], "correct password")
        with self.assertRaisesRegex(ValueError, "Incorrect password"):
            decrypt_archive(payload, "wrong password")

    def test_invalid_archive_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "valid .ron archive"):
            decrypt_archive(b"not an archive", "some password")


if __name__ == "__main__":
    unittest.main()
