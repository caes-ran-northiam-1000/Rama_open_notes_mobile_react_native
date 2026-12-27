const { withDangerousMod } = require("@expo/config-plugins");
const fs = require("node:fs/promises");
const path = require("node:path");

const SOURCE_PATH = path.join(
  "node_modules",
  "react-native-enriched-html",
  "android",
  "src",
  "main",
  "java",
  "com",
  "swmansion",
  "enriched",
  "textinput",
  "EnrichedTextInputView.kt",
);

const FILTER_HELPER = `  private fun retainStandardTextSelectionActions(menu: Menu): Boolean {
    val allowedIds = setOf(android.R.id.selectAll, android.R.id.copy, android.R.id.paste, android.R.id.cut)
    var changed = false
    for (index in menu.size() - 1 downTo 0) {
      val item = menu.getItem(index)
      if (item.itemId !in allowedIds) {
        menu.removeItem(item.itemId)
        changed = true
      }
    }
    return changed
  }

`;
const LEGACY_FILTER_HELPER = "  private fun removeUnwantedContextMenuItems(menu: Menu): Boolean {";
const SET_CONTEXT_MENU_ITEMS = "  fun setContextMenuItems(items: ReadableArray?) {";
const ACTION_MODE_SIGNATURE = `  override fun startActionMode(
    callback: ActionMode.Callback?,
    type: Int,
  ): ActionMode? {
`;
const CALLBACK_GUARD = `    if (callback == null) {
      return super.startActionMode(callback, type)
    }

`;
const OLD_ACTION_ROUTING = `          if (itemId < CONTEXT_MENU_ITEM_ID) {
            return callback?.onActionItemClicked(mode, menuItem) ?: false
          }
`;
const NEW_ACTION_ROUTING = `          val customIndex = itemId - CONTEXT_MENU_ITEM_ID
          val customItem = contextMenuItems.firstOrNull { it.first == customIndex }
          if (customItem == null) {
            return callback?.onActionItemClicked(mode, menuItem) ?: false
          }
`;

function replaceOnce(source, target, replacement, label) {
  const index = source.indexOf(target);
  if (index < 0 || source.indexOf(target, index + target.length) >= 0) {
    throw new Error(`Unable to apply Android editor context-menu patch: ${label}.`);
  }
  return source.slice(0, index) + replacement + source.slice(index + target.length);
}

function replaceThrough(source, startMarker, endMarker, replacement, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) {
    throw new Error(`Unable to apply Android editor context-menu patch: ${label}.`);
  }
  return source.slice(0, start) + replacement + source.slice(end);
}

function updateLegacyFilterCalls(source) {
  const oldCall = "removeUnwantedContextMenuItems(menu)";
  const count = source.split(oldCall).length - 1;
  if (count === 0) return source;
  if (count !== 2) {
    throw new Error("Unable to apply Android editor context-menu patch: legacy filter calls.");
  }
  return source.replaceAll(oldCall, "retainStandardTextSelectionActions(menu)");
}

function patchCustomActionRouting(source) {
  if (source.includes("val customItem = contextMenuItems.firstOrNull")) return source;
  source = replaceOnce(source, OLD_ACTION_ROUTING, NEW_ACTION_ROUTING, "built-in action routing");
  return replaceOnce(
    source,
    "          val itemText = contextMenuItems.getOrNull(itemId - CONTEXT_MENU_ITEM_ID)?.second ?: return false\n",
    "          val itemText = customItem.second\n",
    "custom action lookup",
  );
}

function patchContextMenuSource(source) {
  if (source.includes("private fun retainStandardTextSelectionActions(menu: Menu)")) {
    source = updateLegacyFilterCalls(source);
    source = patchCustomActionRouting(source);
    return source.includes(CALLBACK_GUARD)
      ? source
      : replaceOnce(source, ACTION_MODE_SIGNATURE, ACTION_MODE_SIGNATURE + CALLBACK_GUARD, "null callback guard");
  }

  if (source.includes(LEGACY_FILTER_HELPER)) {
    source = replaceThrough(source, LEGACY_FILTER_HELPER, SET_CONTEXT_MENU_ITEMS, FILTER_HELPER, "selection action allowlist");
    source = updateLegacyFilterCalls(source);
    source = patchCustomActionRouting(source);
    if (!source.includes(CALLBACK_GUARD)) {
      source = replaceOnce(source, ACTION_MODE_SIGNATURE, ACTION_MODE_SIGNATURE + CALLBACK_GUARD, "null callback guard");
    }
    return source;
  }

  source = replaceOnce(
    source,
    `    if (contextMenuItems.isEmpty()) {
      return super.startActionMode(callback, type)
    }

`,
    CALLBACK_GUARD,
    "startActionMode wrapper",
  );
  source = replaceOnce(
    source,
    `          val result = callback?.onCreateActionMode(mode, menu) ?: false
          for ((index, text) in contextMenuItems) {
`,
    `          val result = callback?.onCreateActionMode(mode, menu) ?: false
          retainStandardTextSelectionActions(menu)
          for ((index, text) in contextMenuItems) {
`,
    "action creation filter",
  );
  source = replaceOnce(
    source,
    `        override fun onPrepareActionMode(
          mode: ActionMode,
          menu: Menu,
        ) = callback?.onPrepareActionMode(mode, menu) ?: false
`,
    `        override fun onPrepareActionMode(
          mode: ActionMode,
          menu: Menu,
        ): Boolean {
          val prepared = callback?.onPrepareActionMode(mode, menu) ?: false
          return retainStandardTextSelectionActions(menu) || prepared
        }
`,
    "action preparation filter",
  );
  source = replaceOnce(
    source,
    "  fun setContextMenuItems(items: ReadableArray?) {\n",
    FILTER_HELPER + "  fun setContextMenuItems(items: ReadableArray?) {\n",
    "menu filter helper",
  );
  source = patchCustomActionRouting(source);
  return source;
}

const withEditorContextMenu = (config) =>
  withDangerousMod(config, [
    "android",
    async (cfg) => {
      const sourcePath = path.join(cfg.modRequest.projectRoot, SOURCE_PATH);
      const source = await fs.readFile(sourcePath, "utf8");
      const patchedSource = patchContextMenuSource(source);
      if (patchedSource !== source) await fs.writeFile(sourcePath, patchedSource);
      return cfg;
    },
  ]);

module.exports = withEditorContextMenu;
