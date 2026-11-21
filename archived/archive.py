"""Password-protected .ron archives: AES-256-GCM with a scrypt-derived key.

Same byte format as the desktop app and v0.1. `cryptography` is imported on first
use, so it costs nothing at startup.
"""

from __future__ import annotations

import os

from store import Note, dump_notes, parse_notes

MAGIC = b"RAMA-RON\x01"
SALT_SIZE = 16
NONCE_SIZE = 12
TAG_SIZE = 16
KEY_SIZE = 32
SCRYPT_N = 2**15
SCRYPT_R = 8
SCRYPT_P = 1


def _derive_key(password: str, salt: bytes) -> bytes:
    from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

    if not password:
        raise ValueError("Enter an archive password.")
    kdf = Scrypt(salt=salt, length=KEY_SIZE, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P)
    return kdf.derive(password.encode("utf-8"))


def encrypt_archive(notes: list[Note], password: str) -> bytes:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    salt = os.urandom(SALT_SIZE)
    nonce = os.urandom(NONCE_SIZE)
    key = _derive_key(password, salt)
    ciphertext = AESGCM(key).encrypt(nonce, dump_notes(notes).encode("utf-8"), MAGIC)
    return MAGIC + salt + nonce + ciphertext


def decrypt_archive(payload: bytes, password: str) -> list[Note]:
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    salt_end = len(MAGIC) + SALT_SIZE
    nonce_end = salt_end + NONCE_SIZE
    if len(payload) < nonce_end + TAG_SIZE or not payload.startswith(MAGIC):
        raise ValueError("This is not a valid .ron archive.")
    key = _derive_key(password, payload[len(MAGIC):salt_end])
    try:
        plaintext = AESGCM(key).decrypt(payload[salt_end:nonce_end], payload[nonce_end:], MAGIC)
    except InvalidTag as error:
        raise ValueError("Incorrect password, or the .ron archive was modified.") from error
    try:
        return parse_notes(plaintext.decode("utf-8"))
    except UnicodeDecodeError as error:
        raise ValueError("The .ron archive contents are invalid.") from error
