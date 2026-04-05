/**
 * extension.js
 *
 * Entry point for the Window Thumbnail Panel GNOME Shell extension.
 * Wires together SlidingPanel, WindowTracker, and the keybinding.
 *
 * Compatible with GNOME Shell 45–50 (ESM extension class pattern).
 */

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { SlidingPanel } from './panel.js';
import { ThumbnailItem } from './thumbnailItem.js';
import { WindowTracker } from './windowTracker.js';

export default class WindowThumbnailPanelExtension extends Extension {
    enable() {
        this._settings = this.getSettings();

        this._panel = new SlidingPanel(this._settings);

        this._tracker = new WindowTracker({
            onWindowAdded:      win => this._onWindowAdded(win),
            onWindowRemoved:    win => this._onWindowRemoved(win),
            onWorkspaceChanged: ()  => this._onWorkspaceChanged(),
            onFocusChanged:     win => this._onFocusChanged(win),
        });
        this._tracker.enable();

        Main.wm.addKeybinding(
            'toggle-shortcut',
            this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => this._panel.toggle()
        );

        this._rebuildWindowList();
        this._onFocusChanged(global.display.focus_window);
    }

    disable() {
        Main.wm.removeKeybinding('toggle-shortcut');
        this._tracker.disable();
        this._tracker = null;
        this._panel.destroy();
        this._panel = null;
        this._settings = null;
    }

    // ── Window list ───────────────────────────────────────────────────────────

    /** Read all item-relevant settings and construct one ThumbnailItem. */
    _makeItem(win) {
        const panelWidth      = this._settings.get_int('panel-width');
        const side            = this._settings.get_string('panel-side');
        const thumbnailScale  = this._settings.get_int('thumbnail-scale');
        const opacityPct      = this._settings.get_int('inactive-thumbnail-opacity');
        const inactiveOpacity = Math.round((opacityPct / 100) * 255);
        return new ThumbnailItem(win, panelWidth, false, side, thumbnailScale, inactiveOpacity);
    }

    _rebuildWindowList() {
        this._panel.clearItems();
        for (const win of this._tracker.getWindowsForCurrentWorkspace())
            this._panel.addItem(this._makeItem(win));
    }

    _onWindowAdded(win)    { this._panel.addItem(this._makeItem(win)); }

    _onWindowRemoved(win) {
        const item = this._panel.getItems().find(i => i.matchesWindow(win));
        if (item) this._panel.removeItem(item);
    }

    _onWorkspaceChanged() {
        this._rebuildWindowList();
        this._onFocusChanged(global.display.focus_window);
    }

    _onFocusChanged(win) { this._panel.updateFocus(win); }
}
