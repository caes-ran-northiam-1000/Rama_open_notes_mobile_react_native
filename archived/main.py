"""Rama Open Notes (mobile) 2.0.0: local-first notes for phones and tablets, built with Flet.

The main screen is only your notes. Every control (search, new note, paste, folders,
import/export, appearance) lives in the side panel opened by the menu button.
"""

from __future__ import annotations

import json
import os
import re
import sys
from dataclasses import dataclass, replace
from datetime import datetime
from pathlib import Path

import flet as ft

from archive import decrypt_archive, encrypt_archive
from store import COLORS, Note, NoteBook, write_atomic

__version__ = "2.0.0"
APP_NAME = "Rama Open Notes"
APPEARANCES = ("system", "light", "dark")
PANEL_WIDTH = 304
COLOR_LABELS = {
    "": "No color",
    "yellow": "Yellow",
    "green": "Green",
    "blue": "Blue",
    "pink": "Pink",
    "purple": "Purple",
    "orange": "Orange",
}
DANGER = "#D6453D"


@dataclass(frozen=True)
class Palette:
    background: str
    sidebar: str
    panel: str
    input: str
    hover: str
    selected: str
    border: str
    text: str
    secondary_text: str
    supporting_text: str
    disabled_text: str
    accent: str
    accent_pressed: str
    accent_text: str
    focus: str
    tints: dict


LIGHT = Palette(
    background="#F7F7F7",
    sidebar="#F3F3F3",
    panel="#FFFFFF",
    input="#EAEAEA",
    hover="#E5E5E5",
    selected="#E8EFFB",
    border="#E5E5E5",
    text="#202020",
    secondary_text="#626262",
    supporting_text="#858585",
    disabled_text="#A5A5A5",
    accent="#3269B1",
    accent_pressed="#204D88",
    accent_text="#FFFFFF",
    focus="#7FA9E5",
    tints={
        "yellow": "#FFF4BF",
        "green": "#DDF3DF",
        "blue": "#DCEBFF",
        "pink": "#FFE0EA",
        "purple": "#EADFFF",
        "orange": "#FFE5CC",
    },
)
DARK = Palette(
    background="#171717",
    sidebar="#202020",
    panel="#292929",
    input="#363636",
    hover="#414141",
    selected="#26364D",
    border="#353535",
    text="#F2F2F2",
    secondary_text="#A1A1A1",
    supporting_text="#858585",
    disabled_text="#686868",
    accent="#78A9F5",
    accent_pressed="#6697E4",
    accent_text="#101820",
    focus="#78A9F5",
    tints={
        "yellow": "#4A4222",
        "green": "#254029",
        "blue": "#223A57",
        "pink": "#573046",
        "purple": "#3F3158",
        "orange": "#583B22",
    },
)


def data_file() -> Path:
    """Flet sets FLET_APP_STORAGE_DATA to the app's private storage on Android and iOS."""
    base = os.environ.get("FLET_APP_STORAGE_DATA")
    if base:
        return Path(base) / "notes.json"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / APP_NAME / "notes.json"
    return Path.home() / ".local" / "share" / "rama-open-notes" / "notes.json"


def settings_file() -> Path:
    return data_file().with_name("settings.json")


def title_from_text(text: str) -> str:
    first_line = re.split(r"\r?\n", text, maxsplit=1)[0].strip()
    return re.split(r"(?<=[.!?])\s+", first_line, maxsplit=1)[0].strip()


def friendly_date(stamp: str) -> str:
    """Today / Yesterday / weekday for the last week / 'Mar 4' / 'Mar 4, 2025'."""
    try:
        moment = datetime.fromisoformat(stamp).astimezone()
    except ValueError:
        return stamp[:10]
    days = (datetime.now().astimezone().date() - moment.date()).days
    if days == 0:
        return "Today"
    if days == 1:
        return "Yesterday"
    if 1 < days < 7:
        return moment.strftime("%A")
    label = f"{moment.strftime('%b')} {moment.day}"
    return label if moment.year == datetime.now().year else f"{label}, {moment.year}"


def main(page: ft.Page) -> None:
    page.title = APP_NAME
    page.padding = 0
    page.spacing = 0

    book = NoteBook(data_file())
    settings_path = settings_file()
    settings_error: str | None = None
    appearance = "system"
    search_query = ""
    current_folder: str | None = None  # None = All Notes
    editor_save = None  # set while the editor is open; used to autosave when the app is backgrounded

    if book.error:
        page.show_dialog(ft.SnackBar(ft.Text(f"Couldn't load notes: {book.error}")))
    try:
        stored = json.loads(settings_path.read_text(encoding="utf-8"))
        if isinstance(stored, dict) and stored.get("appearance") in APPEARANCES:
            appearance = stored["appearance"]
    except FileNotFoundError:
        pass
    except (OSError, ValueError) as error:
        settings_error = f"Couldn't load appearance preference: {error}"

    picker = ft.FilePicker()
    page.services.append(picker)
    clipboard = ft.Clipboard()
    page.services.append(clipboard)

    palette = LIGHT
    search_field: ft.TextField
    header_label: ft.Text
    subtitle_label: ft.Text
    clear_button: ft.IconButton
    note_grid: ft.GridView
    folder_column: ft.Column
    body: ft.Container
    panel: ft.Container
    scrim: ft.Container

    # ---- theme and helpers -------------------------------------------------

    def effective_palette() -> Palette:
        is_dark = appearance == "dark" or (
            appearance == "system" and page.platform_brightness == ft.Brightness.DARK
        )
        return DARK if is_dark else LIGHT

    def apply_theme() -> None:
        nonlocal palette
        palette = effective_palette()
        page.theme_mode = {
            "system": ft.ThemeMode.SYSTEM,
            "light": ft.ThemeMode.LIGHT,
            "dark": ft.ThemeMode.DARK,
        }[appearance]
        for attribute, source in (("theme", LIGHT), ("dark_theme", DARK)):
            setattr(
                page,
                attribute,
                ft.Theme(
                    color_scheme_seed=source.accent,
                    use_material3=True,
                    scaffold_bgcolor=source.background,
                    canvas_color=source.background,
                    card_bgcolor=source.panel,
                    divider_color=source.border,
                    hover_color=source.hover,
                    focus_color=source.focus,
                    hint_color=source.supporting_text,
                    disabled_color=source.disabled_text,
                ),
            )
        page.bgcolor = palette.background

    def notify(message: str) -> None:
        page.show_dialog(ft.SnackBar(ft.Text(message)))

    def dismiss_dialog(dialog: ft.DialogControl) -> None:
        while dialog.open:
            if page.pop_dialog() is None:
                break

    def alert(title: str, content: ft.Control, actions: list[ft.Control]) -> ft.AlertDialog:
        dialog = ft.AlertDialog(
            modal=True,
            bgcolor=palette.panel,
            title=ft.Text(title, color=palette.text, weight=ft.FontWeight.W_600),
            content=content,
            actions=actions,
            actions_alignment=ft.MainAxisAlignment.END,
            shape=ft.RoundedRectangleBorder(radius=18),
        )
        page.show_dialog(dialog)
        return dialog

    def notify_modal(title: str, message: str) -> None:
        dialog = alert(title, ft.Text(message, color=palette.secondary_text), [])
        dialog.actions = [
            ft.TextButton("Done", on_click=lambda _: dismiss_dialog(dialog),
                          style=ft.ButtonStyle(color=palette.accent))
        ]
        page.update()

    def styled_field(**kwargs) -> ft.TextField:
        options = dict(
            filled=True,
            fill_color=palette.input,
            color=palette.text,
            label_style=ft.TextStyle(color=palette.supporting_text),
            cursor_color=palette.accent,
            selection_color=palette.selected,
            border=ft.InputBorder.OUTLINE,
            border_color=palette.border,
            focused_border_color=palette.focus,
            focused_border_width=1.5,
            border_radius=12,
        )
        options.update(kwargs)
        return ft.TextField(**options)

    def primary_style() -> ft.ButtonStyle:
        return ft.ButtonStyle(
            bgcolor={
                ft.ControlState.DEFAULT: palette.accent,
                ft.ControlState.PRESSED: palette.accent_pressed,
                ft.ControlState.DISABLED: palette.disabled_text,
            },
            color=palette.accent_text,
            shape=ft.RoundedRectangleBorder(radius=12),
            padding=ft.Padding.symmetric(horizontal=18, vertical=14),
        )

    def attempt(action, *args) -> bool:
        try:
            action(*args)
        except (OSError, ValueError) as error:
            notify(f"Couldn't save: {error}")
            return False
        return True

    # ---- side panel --------------------------------------------------------

    def set_panel(opened: bool) -> None:
        panel.left = 0 if opened else -(PANEL_WIDTH + 24)
        scrim.visible = opened
        page.update()

    def open_panel(_: ft.ControlEvent | None = None) -> None:
        set_panel(True)

    def close_panel(_: ft.ControlEvent | None = None) -> None:
        set_panel(False)

    def select_folder(name: str | None) -> None:
        nonlocal current_folder
        current_folder = name
        refresh_all()
        set_panel(False)

    def refresh_all() -> None:
        render_folders()
        refresh_grid()

    # ---- notes list --------------------------------------------------------

    def toggle_pin(note: Note) -> None:
        if attempt(book.put, replace(note, pinned=not note.pinned)):
            refresh_grid()

    def add_note_from_text(text: str) -> None:
        """Silent: no dialog and no toast. The new note simply appears at the top."""
        text = text.strip()
        if not text:
            return
        if attempt(book.put, Note.create(title_from_text(text), text, folder=current_folder or "")):
            refresh_all()

    def paste_from_clipboard(_: ft.ControlEvent | None = None) -> None:
        set_panel(False)

        async def read_clipboard() -> None:
            add_note_from_text(await clipboard.get() or "")

        page.run_task(read_clipboard)

    def refresh_grid(*, update_page: bool = True) -> None:
        shown = book.find(search_query, current_folder)
        query = search_query.strip()
        header_label.value = current_folder or "All Notes"
        clear_button.visible = bool(query)
        if query:
            subtitle_label.value = (
                f"{len(shown)} result{'s' if len(shown) != 1 else ''} for “{query}”"
                if shown
                else f"No results for “{query}”"
            )
        else:
            subtitle_label.value = f"{len(shown)} note{'s' if len(shown) != 1 else ''}"
        note_grid.controls = [note_card(note) for note in shown]
        if not shown:
            note_grid.controls = [
                ft.Container(
                    alignment=ft.Alignment.CENTER,
                    padding=ft.Padding.only(top=80),
                    content=ft.Column(
                        [
                            ft.Icon(ft.Icons.EDIT_NOTE, size=48, color=palette.disabled_text),
                            ft.Text(
                                "Nothing matches your search" if query else "A quiet place for your thoughts",
                                size=16,
                                weight=ft.FontWeight.W_500,
                                color=palette.secondary_text,
                                text_align=ft.TextAlign.CENTER,
                            ),
                            ft.Text(
                                "Open the menu to change your search."
                                if query
                                else "Open the menu to write a note.",
                                size=13,
                                color=palette.supporting_text,
                                text_align=ft.TextAlign.CENTER,
                            ),
                        ],
                        horizontal_alignment=ft.CrossAxisAlignment.CENTER,
                        spacing=8,
                    ),
                )
            ]
        if update_page:
            page.update()

    def note_card(note: Note) -> ft.Control:
        preview = note.body.strip() or "No additional text"
        preview = preview if len(preview) <= 180 else preview[:177].rstrip() + "…"
        footer: list[ft.Control] = [
            ft.Text(friendly_date(note.updated_at), size=11, color=palette.supporting_text, expand=True)
        ]
        if note.folder and current_folder is None:
            footer.append(
                ft.Container(
                    padding=ft.Padding.symmetric(horizontal=8, vertical=2),
                    border_radius=8,
                    bgcolor=palette.input,
                    content=ft.Text(note.folder, size=10, color=palette.secondary_text, max_lines=1,
                                    overflow=ft.TextOverflow.ELLIPSIS),
                )
            )
        return ft.Container(
            bgcolor=palette.tints.get(note.color) or palette.panel,
            border=ft.Border.all(1, palette.border),
            border_radius=16,
            padding=ft.Padding.only(left=16, right=6, top=8, bottom=12),
            ink=True,
            on_click=lambda _: open_editor(note),
            tooltip="Open note",
            content=ft.Column(
                [
                    ft.Row(
                        [
                            ft.Text(
                                note.title or "Untitled",
                                size=16,
                                weight=ft.FontWeight.W_600,
                                color=palette.text,
                                max_lines=1,
                                overflow=ft.TextOverflow.ELLIPSIS,
                                expand=True,
                            ),
                            ft.IconButton(
                                icon=ft.Icons.PUSH_PIN if note.pinned else ft.Icons.PUSH_PIN_OUTLINED,
                                icon_size=19,
                                tooltip="Unpin note" if note.pinned else "Pin note",
                                icon_color=palette.accent if note.pinned else palette.disabled_text,
                                on_click=lambda _: toggle_pin(note),
                            ),
                        ],
                        spacing=0,
                    ),
                    ft.Container(
                        padding=ft.Padding.only(right=10),
                        expand=True,
                        content=ft.Text(preview, size=14, color=palette.secondary_text, max_lines=3,
                                        overflow=ft.TextOverflow.ELLIPSIS),
                    ),
                    ft.Container(padding=ft.Padding.only(right=10), content=ft.Row(footer, spacing=8)),
                ],
                spacing=2,
                expand=True,
            ),
        )

    # ---- editor (full screen) ---------------------------------------------

    def show_list() -> None:
        nonlocal editor_save
        editor_save = None
        body.content = list_screen
        page.update()

    def open_editor(note: Note | None = None) -> None:
        nonlocal editor_save
        set_panel(False)
        is_new = note is None
        base = Note.create(folder=current_folder or "") if note is None else note
        state = {"color": base.color, "folder": base.folder, "pinned": base.pinned}

        title_field = ft.TextField(
            value=base.title,
            hint_text="Title",
            hint_style=ft.TextStyle(color=palette.disabled_text),
            color=palette.text,
            cursor_color=palette.accent,
            selection_color=palette.selected,
            text_size=24,
            border=ft.InputBorder.NONE,
            filled=False,
            content_padding=ft.Padding.symmetric(horizontal=0, vertical=8),
            autofocus=is_new,
        )
        body_field = ft.TextField(
            value=base.body,
            hint_text="Write something…",
            hint_style=ft.TextStyle(color=palette.disabled_text),
            color=palette.text,
            cursor_color=palette.accent,
            selection_color=palette.selected,
            text_size=16,
            multiline=True,
            expand=True,
            border=ft.InputBorder.NONE,
            filled=False,
            content_padding=ft.Padding.symmetric(horizontal=0, vertical=4),
        )
        pin_button = ft.IconButton(icon=ft.Icons.PUSH_PIN_OUTLINED, tooltip="Pin note")
        swatch_row = ft.Row(spacing=10, scroll=ft.ScrollMode.AUTO)
        folder_row = ft.Row(spacing=8, scroll=ft.ScrollMode.AUTO)

        def render_pin() -> None:
            pin_button.icon = ft.Icons.PUSH_PIN if state["pinned"] else ft.Icons.PUSH_PIN_OUTLINED
            pin_button.icon_color = palette.accent if state["pinned"] else palette.secondary_text
            pin_button.tooltip = "Unpin note" if state["pinned"] else "Pin note"

        def toggle_editor_pin(_: ft.ControlEvent) -> None:
            state["pinned"] = not state["pinned"]
            render_pin()
            page.update()

        def pick_color(key: str) -> None:
            state["color"] = key
            render_swatches()
            page.update()

        def pick_folder(name: str) -> None:
            state["folder"] = name
            render_chips()
            page.update()

        def render_swatches() -> None:
            controls = []
            for key in COLORS:
                selected = state["color"] == key
                controls.append(
                    ft.Container(
                        width=36,
                        height=36,
                        border_radius=18,
                        bgcolor=palette.tints.get(key) or palette.panel,
                        border=ft.Border.all(2 if selected else 1, palette.accent if selected else palette.border),
                        tooltip=COLOR_LABELS[key],
                        alignment=ft.Alignment.CENTER,
                        on_click=lambda _, k=key: pick_color(k),
                        content=ft.Icon(ft.Icons.CHECK, size=17, color=palette.text) if selected else None,
                    )
                )
            swatch_row.controls = controls

        def render_chips() -> None:
            controls = []
            for name in ["", *book.folder_names()]:
                selected = state["folder"] == name
                controls.append(
                    ft.Container(
                        padding=ft.Padding.symmetric(horizontal=14, vertical=8),
                        border_radius=16,
                        bgcolor=palette.selected if selected else palette.input,
                        border=ft.Border.all(1, palette.accent if selected else palette.border),
                        on_click=lambda _, n=name: pick_folder(n),
                        content=ft.Text(name or "No folder", size=13, color=palette.text),
                    )
                )
            folder_row.controls = controls

        render_pin()
        render_swatches()
        render_chips()
        pin_button.on_click = toggle_editor_pin

        def pending() -> Note | None:
            title, text = title_field.value or "", body_field.value or ""
            if not title.strip() and not text.strip():
                return None
            same = (title, text, state["color"], state["folder"], state["pinned"]) == (
                base.title, base.body, base.color, base.folder, base.pinned,
            )
            if same and not is_new:
                return None
            return replace(
                base.edited(title, text, color=state["color"], folder=state["folder"]),
                pinned=state["pinned"],
            )

        def save() -> bool:
            edited = pending()
            if edited is None:
                return True
            return attempt(book.put, edited)

        def finish(_: ft.ControlEvent | None = None) -> None:
            if save():
                show_list()
                refresh_all()

        def copy_text(_: ft.ControlEvent) -> None:
            title, text = (title_field.value or "").strip(), (body_field.value or "").strip()
            payload = f"{title}\n\n{text}".strip() if title else text

            async def set_clipboard() -> None:
                await clipboard.set(payload)
                notify("Copied to clipboard")

            page.run_task(set_clipboard)

        def confirm_delete(_: ft.ControlEvent) -> None:
            def delete(_: ft.ControlEvent) -> None:
                if attempt(book.remove, base.id):
                    dismiss_dialog(confirm)
                    show_list()
                    refresh_all()

            confirm = alert(
                "Delete this note?",
                ft.Text(f"“{base.title or 'Untitled'}” will be permanently deleted.", color=palette.secondary_text),
                [
                    ft.TextButton("Cancel", on_click=lambda _: dismiss_dialog(confirm),
                                  style=ft.ButtonStyle(color=palette.secondary_text)),
                    ft.TextButton("Delete", on_click=delete, style=ft.ButtonStyle(color=DANGER)),
                ],
            )

        top_bar: list[ft.Control] = [
            ft.IconButton(icon=ft.Icons.ARROW_BACK, tooltip="Back", icon_color=palette.text, on_click=finish),
            ft.Container(expand=True),
            pin_button,
            ft.IconButton(icon=ft.Icons.CONTENT_COPY, tooltip="Copy note",
                          icon_color=palette.secondary_text, on_click=copy_text),
        ]
        if not is_new:
            top_bar.append(
                ft.IconButton(icon=ft.Icons.DELETE_OUTLINE, tooltip="Delete note",
                              icon_color=DANGER, on_click=confirm_delete)
            )
        editor_save = save
        body.content = ft.Container(
            expand=True,
            bgcolor=palette.background,
            padding=ft.Padding.only(left=12, right=20, top=4, bottom=8),
            content=ft.Column(
                [
                    ft.Row(top_bar, spacing=0),
                    ft.Container(padding=ft.Padding.only(left=8), content=title_field),
                    ft.Container(padding=ft.Padding.only(left=8), expand=True, content=body_field),
                    ft.Divider(color=palette.border, height=1),
                    ft.Container(padding=ft.Padding.only(left=8), content=swatch_row),
                    ft.Container(padding=ft.Padding.only(left=8, bottom=4), content=folder_row),
                ],
                expand=True,
                spacing=6,
            ),
        )
        page.update()

    # ---- folders -----------------------------------------------------------

    def render_folders() -> None:
        def row(label, icon, count, selected, on_click, on_delete=None) -> ft.Control:
            trailing: list[ft.Control] = [ft.Text(str(count), size=12, color=palette.supporting_text)]
            if on_delete is not None:
                trailing.append(
                    ft.IconButton(icon=ft.Icons.CLOSE, icon_size=16, padding=4, tooltip="Delete folder",
                                  icon_color=palette.supporting_text, on_click=lambda _: on_delete())
                )
            return ft.Container(
                padding=ft.Padding.symmetric(horizontal=14, vertical=11),
                border_radius=12,
                bgcolor=palette.selected if selected else None,
                ink=True,
                on_click=lambda _: on_click(),
                content=ft.Row(
                    [
                        ft.Icon(icon, size=21, color=palette.accent if selected else palette.secondary_text),
                        ft.Text(label, size=15, weight=ft.FontWeight.W_600 if selected else ft.FontWeight.W_400,
                                color=palette.text, expand=True, max_lines=1, overflow=ft.TextOverflow.ELLIPSIS),
                        *trailing,
                    ],
                    spacing=12,
                ),
            )

        rows = [row("All Notes", ft.Icons.STICKY_NOTE_2_OUTLINED, len(book.items), current_folder is None,
                    lambda: select_folder(None))]
        for name in book.folder_names():
            rows.append(
                row(
                    name,
                    ft.Icons.FOLDER_OUTLINED,
                    sum(1 for note in book.items if note.folder == name),
                    current_folder == name,
                    lambda n=name: select_folder(n),
                    lambda n=name: confirm_delete_folder(n),
                )
            )
        folder_column.controls = rows

    def open_new_folder_dialog(_: ft.ControlEvent | None = None) -> None:
        name_field = styled_field(label="Folder name", autofocus=True)

        def create(_: ft.ControlEvent) -> None:
            nonlocal current_folder
            try:
                created = book.add_folder(name_field.value or "")
            except ValueError as error:
                name_field.error_text = str(error)
                page.update()
                return
            except OSError as error:
                notify(f"Couldn't save: {error}")
                return
            dismiss_dialog(dialog)
            current_folder = created
            refresh_all()
            set_panel(False)

        name_field.on_submit = create
        dialog = alert(
            "New folder",
            ft.Container(width=280, content=name_field),
            [
                ft.TextButton("Cancel", on_click=lambda _: dismiss_dialog(dialog),
                              style=ft.ButtonStyle(color=palette.secondary_text)),
                ft.FilledButton("Create", on_click=create, style=primary_style()),
            ],
        )

    def confirm_delete_folder(name: str) -> None:
        def delete(_: ft.ControlEvent) -> None:
            nonlocal current_folder
            if attempt(book.delete_folder, name):
                if current_folder == name:
                    current_folder = None
                dismiss_dialog(dialog)
                refresh_all()

        count = sum(1 for note in book.items if note.folder == name)
        dialog = alert(
            f"Delete “{name}”?",
            ft.Text(f"Its {count} note{'s' if count != 1 else ''} will be kept and moved to All Notes.",
                    color=palette.secondary_text),
            [
                ft.TextButton("Cancel", on_click=lambda _: dismiss_dialog(dialog),
                              style=ft.ButtonStyle(color=palette.secondary_text)),
                ft.TextButton("Delete folder", on_click=delete, style=ft.ButtonStyle(color=DANGER)),
            ],
        )

    # ---- import / export ---------------------------------------------------

    def request_archive_password(title: str, confirm_password: bool, on_submit) -> None:
        """on_submit(password) returns (title, message) to show, True to just close, or None to stay open."""
        password_field = styled_field(label="Archive password", password=True, can_reveal_password=True,
                                      autofocus=True)
        fields: list[ft.Control] = [password_field]
        confirm_field = None
        if confirm_password:
            confirm_field = styled_field(label="Confirm password", password=True, can_reveal_password=True)
            fields.append(confirm_field)
        fields.append(ft.Text("Use at least 8 characters. This password is never saved.", size=12,
                              color=palette.supporting_text))

        def submit(_: ft.ControlEvent) -> None:
            password = password_field.value or ""
            if len(password) < 8:
                password_field.error_text = "Use at least 8 characters."
                page.update()
                return
            if confirm_field is not None and password != (confirm_field.value or ""):
                confirm_field.error_text = "Passwords do not match."
                page.update()
                return
            try:
                outcome = on_submit(password)
            except (OSError, ValueError) as error:
                notify(str(error))
                return
            if outcome:
                dismiss_dialog(dialog)
                if isinstance(outcome, tuple):
                    notify_modal(*outcome)

        dialog = alert(
            title,
            ft.Container(width=280, content=ft.Column(fields, tight=True, spacing=12)),
            [
                ft.TextButton("Cancel", on_click=lambda _: dismiss_dialog(dialog),
                              style=ft.ButtonStyle(color=palette.secondary_text)),
                ft.FilledButton("Continue", on_click=submit, style=primary_style()),
            ],
        )

    def import_file(_: ft.ControlEvent | None = None) -> None:
        set_panel(False)

        async def pick_result() -> None:
            try:
                files = await picker.pick_files(
                    dialog_title="Import encrypted notes",
                    file_type=ft.FilePickerFileType.ANY,
                    allow_multiple=False,
                    with_data=True,
                )
            except TypeError:
                files = await picker.pick_files(dialog_title="Import encrypted notes", allow_multiple=False)
            if not files:
                return
            picked = files[0]
            data = getattr(picked, "bytes", None)
            if not data and getattr(picked, "path", None):
                try:
                    data = Path(picked.path).read_bytes()
                except OSError:
                    data = None
            if not data:
                notify("Couldn't read that file.")
                return

            def import_archive(password: str):
                added, skipped = book.merge(decrypt_archive(bytes(data), password))
                refresh_all()
                message = f"Imported {added} note{'s' if added != 1 else ''}"
                message += f", skipped {skipped} already here." if skipped else "."
                return "Import complete", message

            request_archive_password("Unlock archive", confirm_password=False, on_submit=import_archive)

        page.run_task(pick_result)

    def export_file(_: ft.ControlEvent | None = None) -> None:
        set_panel(False)

        async def save_export(data: bytes) -> None:
            try:
                path = await picker.save_file(dialog_title="Export encrypted notes",
                                              file_name="rama-open-notes.ron", src_bytes=data)
            except TypeError:
                path = await picker.save_file(dialog_title="Export encrypted notes",
                                              file_name="rama-open-notes.ron")
            if not path:
                return
            target = Path(path)
            try:  # desktop pickers only return a path; mobile pickers write src_bytes themselves
                if not target.exists() or target.stat().st_size == 0:
                    write_atomic(target, data)
            except OSError:
                pass
            notify_modal("Saved", f"Encrypted archive saved as {target.name}.")

        def encrypt(password: str):
            data = encrypt_archive(book.items, password)
            page.run_task(save_export, data)
            return True

        request_archive_password("Encrypt archive", confirm_password=True, on_submit=encrypt)

    # ---- appearance and lifecycle -----------------------------------------

    def set_appearance(selected: str) -> None:
        nonlocal appearance
        if selected not in APPEARANCES:
            return
        appearance = selected
        try:
            settings_path.parent.mkdir(parents=True, exist_ok=True)
            settings_path.write_text(json.dumps({"appearance": appearance}, indent=2), encoding="utf-8")
        except OSError as error:
            notify(f"Appearance changed for this session but couldn't be saved: {error}")
        if editor_save is not None:
            editor_save()
        render_ui(keep_panel=True)

    def on_system_appearance_change(_: ft.ControlEvent) -> None:
        if appearance == "system" and editor_save is None:
            render_ui()

    def on_lifecycle(event) -> None:
        state = getattr(event, "state", "")
        state = str(getattr(state, "value", state)).lower()
        if editor_save is not None and any(word in state for word in ("pause", "hidden", "inactive", "detach")):
            editor_save()  # never lose a draft when the app is backgrounded

    page.on_platform_brightness_change = on_system_appearance_change
    page.on_app_lifecycle_state_change = on_lifecycle

    # ---- layout ------------------------------------------------------------

    def render_ui(keep_panel: bool = False) -> None:
        nonlocal search_field, header_label, subtitle_label, clear_button, note_grid, folder_column
        nonlocal body, panel, scrim, list_screen, editor_save
        editor_save = None
        apply_theme()

        def on_search(event: ft.ControlEvent) -> None:
            nonlocal search_query
            search_query = event.control.value or ""
            refresh_grid()

        def clear_search(_: ft.ControlEvent) -> None:
            nonlocal search_query
            search_query = ""
            search_field.value = ""
            refresh_grid()

        search_field = ft.TextField(
            hint_text="Search your notes",
            prefix_icon=ft.Icons.SEARCH,
            border=ft.InputBorder.OUTLINE,
            border_color=palette.border,
            focused_border_color=palette.focus,
            focused_border_width=1.5,
            filled=True,
            fill_color=palette.input,
            color=palette.text,
            hint_style=ft.TextStyle(color=palette.supporting_text),
            cursor_color=palette.accent,
            selection_color=palette.selected,
            border_radius=12,
            text_size=15,
            content_padding=ft.Padding.symmetric(horizontal=14, vertical=12),
            value=search_query,
            on_change=on_search,
            on_submit=close_panel,
        )
        header_label = ft.Text("All Notes", size=28, weight=ft.FontWeight.W_700, color=palette.text,
                               max_lines=1, overflow=ft.TextOverflow.ELLIPSIS)
        subtitle_label = ft.Text("", size=13, color=palette.supporting_text)
        clear_button = ft.IconButton(icon=ft.Icons.CLOSE, tooltip="Clear search",
                                     icon_color=palette.secondary_text, visible=False, on_click=clear_search)
        note_grid = ft.GridView(
            expand=True,
            max_extent=520,
            child_aspect_ratio=2.0,
            spacing=12,
            run_spacing=12,
            padding=ft.Padding.only(top=6, bottom=16),
        )
        folder_column = ft.Column(spacing=2)
        render_folders()
        refresh_grid(update_page=False)

        def section(label: str) -> ft.Control:
            return ft.Container(
                padding=ft.Padding.only(left=14, top=14, bottom=2),
                content=ft.Text(label, size=11, weight=ft.FontWeight.W_600, color=palette.supporting_text),
            )

        def item(icon, label: str, handler) -> ft.Control:
            return ft.Container(
                data=label,
                padding=ft.Padding.symmetric(horizontal=14, vertical=12),
                border_radius=12,
                ink=True,
                on_click=handler,
                content=ft.Row(
                    [ft.Icon(icon, size=21, color=palette.secondary_text),
                     ft.Text(label, size=15, color=palette.text)],
                    spacing=12,
                ),
            )

        def appearance_chip(label: str, value: str) -> ft.Control:
            selected = appearance == value
            return ft.Container(
                expand=True,
                alignment=ft.Alignment.CENTER,
                padding=ft.Padding.symmetric(vertical=10),
                border_radius=12,
                bgcolor=palette.selected if selected else palette.input,
                border=ft.Border.all(1, palette.accent if selected else palette.border),
                data=label,
                on_click=lambda _: set_appearance(value),
                content=ft.Text(label, size=13, color=palette.text,
                                weight=ft.FontWeight.W_600 if selected else ft.FontWeight.W_400),
            )

        panel_column = ft.Column(
            [
                ft.Row(
                    [
                        ft.Container(
                            width=34, height=34, border_radius=10, bgcolor=palette.accent,
                            alignment=ft.Alignment.CENTER,
                            content=ft.Icon(ft.Icons.EDIT_NOTE, color=palette.accent_text, size=21),
                        ),
                        ft.Text("Rama Notes", size=18, weight=ft.FontWeight.W_700, color=palette.text, expand=True),
                        ft.IconButton(icon=ft.Icons.CLOSE, tooltip="Close menu",
                                      icon_color=palette.secondary_text, on_click=close_panel),
                    ],
                    spacing=10,
                ),
                search_field,
                ft.FilledButton("New note", icon=ft.Icons.ADD, style=primary_style(),
                                on_click=lambda _: open_editor()),
                item(ft.Icons.CONTENT_PASTE, "Paste from clipboard", paste_from_clipboard),
                section("FOLDERS"),
                folder_column,
                item(ft.Icons.CREATE_NEW_FOLDER_OUTLINED, "New folder", open_new_folder_dialog),
                section("NOTES FILE"),
                item(ft.Icons.FILE_DOWNLOAD_OUTLINED, "Import notes…", import_file),
                item(ft.Icons.FILE_UPLOAD_OUTLINED, "Export notes…", export_file),
                section("APPEARANCE"),
                ft.Row([appearance_chip("System", "system"), appearance_chip("Light", "light"),
                        appearance_chip("Dark", "dark")], spacing=8),
                ft.Container(
                    padding=ft.Padding.only(left=14, top=16, bottom=8),
                    content=ft.Text(f"Saved on this device · v{__version__}", size=11,
                                    color=palette.supporting_text),
                ),
            ],
            spacing=8,
            scroll=ft.ScrollMode.AUTO,
            horizontal_alignment=ft.CrossAxisAlignment.STRETCH,
        )
        panel = ft.Container(
            left=0 if keep_panel else -(PANEL_WIDTH + 24),
            top=0,
            bottom=0,
            width=PANEL_WIDTH,
            bgcolor=palette.sidebar,
            border=ft.Border.only(right=ft.BorderSide(1, palette.border)),
            padding=ft.Padding.only(left=14, right=14, top=16, bottom=8),
            animate_position=ft.Animation(duration=220, curve=ft.AnimationCurve.EASE_OUT),
            content=panel_column,
        )
        scrim = ft.Container(left=0, top=0, right=0, bottom=0, bgcolor="#000000", opacity=0.45,
                             visible=keep_panel, on_click=close_panel)

        list_screen = ft.Container(
            expand=True,
            bgcolor=palette.background,
            padding=ft.Padding.only(left=8, right=16, top=8),
            content=ft.Column(
                [
                    ft.Row(
                        [
                            ft.IconButton(icon=ft.Icons.MENU, icon_size=26, tooltip="Menu",
                                          icon_color=palette.text, on_click=open_panel),
                            ft.Column([header_label, subtitle_label], spacing=0, expand=True),
                            clear_button,
                        ],
                        spacing=4,
                    ),
                    ft.Container(padding=ft.Padding.only(left=8), expand=True, content=note_grid),
                ],
                expand=True,
                spacing=6,
            ),
        )
        body = ft.Container(expand=True, content=list_screen)
        page.controls.clear()
        page.add(ft.SafeArea(expand=True, content=ft.Stack([body, scrim, panel], expand=True)))
        page.update()

    list_screen: ft.Control
    render_ui()
    if settings_error:
        notify(settings_error)


if __name__ == "__main__":
    ft.run(main)
