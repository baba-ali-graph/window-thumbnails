/**
 * windowTracker.js
 *
 * Manages workspace and window lifecycle signals. Fires callbacks into the
 * extension without owning any UI. All signals are disconnected in disable().
 */

import Meta from 'gi://Meta';

// Window types we care about — normal app windows and their dialogs.
const INCLUDED_TYPES = new Set([
    Meta.WindowType.NORMAL,
    Meta.WindowType.DIALOG,
    Meta.WindowType.MODAL_DIALOG,
    Meta.WindowType.UTILITY,
]);

export class WindowTracker {
    /**
     * @param {object} callbacks
     * @param {function(Meta.Window): void} callbacks.onWindowAdded
     * @param {function(Meta.Window): void} callbacks.onWindowRemoved
     * @param {function(): void}            callbacks.onWorkspaceChanged
     * @param {function(Meta.Window|null): void} callbacks.onFocusChanged
     */
    constructor(callbacks) {
        this._onWindowAdded    = callbacks.onWindowAdded;
        this._onWindowRemoved  = callbacks.onWindowRemoved;
        this._onWorkspaceChanged = callbacks.onWorkspaceChanged;
        this._onFocusChanged   = callbacks.onFocusChanged;

        this._wsManagerSignals = [];
        this._workspaceSignals = [];
        this._displaySignals   = [];
        this._activeWorkspace  = null;
    }

    enable() {
        // Global workspace switch
        this._wsManagerSignals.push(
            global.workspace_manager.connect('active-workspace-changed', () => {
                this._rewireWorkspaceSignals();
                this._onWorkspaceChanged();
            })
        );

        // Focus tracking
        this._displaySignals.push(
            global.display.connect('notify::focus-window', () => {
                this._onFocusChanged(global.display.focus_window);
            })
        );

        // Wire up the initial workspace
        this._rewireWorkspaceSignals();
    }

    disable() {
        // Disconnect active-workspace window signals
        this._disconnectWorkspaceSignals();

        // Disconnect workspace manager signals
        for (const id of this._wsManagerSignals)
            global.workspace_manager.disconnect(id);
        this._wsManagerSignals = [];

        // Disconnect display signals
        for (const id of this._displaySignals)
            global.display.disconnect(id);
        this._displaySignals = [];
    }

    /**
     * Returns windows for the current workspace, sorted by creation order
     * (ascending Meta.Window id — stable, never changes on focus/move).
     *
     * @returns {Meta.Window[]}
     */
    getWindowsForCurrentWorkspace() {
        const workspace = global.workspace_manager.get_active_workspace();
        return workspace.list_windows()
            .filter(w => this._shouldInclude(w))
            .sort((a, b) => a.get_id() - b.get_id());
    }

    // ── Private ──────────────────────────────────────────────────────────────

    _rewireWorkspaceSignals() {
        // Drop old per-workspace connections
        this._disconnectWorkspaceSignals();

        this._activeWorkspace = global.workspace_manager.get_active_workspace();

        this._workspaceSignals.push(
            this._activeWorkspace.connect('window-added', (_ws, win) => {
                if (this._shouldInclude(win))
                    this._onWindowAdded(win);
            }),
            this._activeWorkspace.connect('window-removed', (_ws, win) => {
                this._onWindowRemoved(win);
            })
        );
    }

    _disconnectWorkspaceSignals() {
        if (this._activeWorkspace) {
            for (const id of this._workspaceSignals)
                this._activeWorkspace.disconnect(id);
        }
        this._workspaceSignals = [];
        this._activeWorkspace  = null;
    }

    _shouldInclude(win) {
        if (win.is_skip_taskbar())
            return false;
        return INCLUDED_TYPES.has(win.get_window_type());
    }
}
