/**
 * panel.js
 *
 * SlidingPanel — owns the chrome widget that slides in/out from a screen edge,
 * the invisible hot-zone strip that triggers hover-to-show, the auto-hide
 * timer, and the ordered list of ThumbnailItem children.
 *
 * Height: the panel is sized dynamically to its content (capped at 80% of the
 * usable screen area below the top bar). This means the panel never covers the
 * GNOME top-bar controls and never wastes input-region space.
 *
 * Centering: the panel Y position is recomputed after every height change so
 * the list stays vertically centred in the usable screen area.
 *
 * Scrolling: when the content natural height exceeds the cap, the scroll view
 * overflows and mouse-wheel events scroll it. The scrollbar widget is hidden
 * (St.PolicyType.NEVER) but scrolling is fully functional.
 */

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const SLIDE_DURATION_MS = 250;
const HOT_ZONE_WIDTH_PX = 4;

export class SlidingPanel {
    constructor(settings) {
        this._settings       = settings;
        this._visible        = false;
        this._hideTimer      = 0;
        this._heightUpdateId = 0;
        this._items          = [];

        this._panelEnterHandler   = 0;
        this._panelLeaveHandler   = 0;
        this._hotZoneEnterHandler = 0;
        this._hotZoneLeaveHandler = 0;

        this._buildPanel();
        this._buildHotZone();
        this._placeOffscreen();
    }

    // ── Public API ────────────────────────────────────────────────────────────

    show() {
        if (this._visible) return;
        this._visible = true;
        this._cancelHideTimer();
        this._panel.ease({
            x: this._geometry().targetX,
            duration: SLIDE_DURATION_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    hide() {
        if (!this._visible) return;
        this._visible = false;
        this._panel.ease({
            x: this._geometry().offscreenX,
            duration: SLIDE_DURATION_MS,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
        });
    }

    toggle()    { this._visible ? this.hide() : this.show(); }
    isVisible() { return this._visible; }

    addItem(item) {
        const newId = item.getWindowId();
        let insertIdx = this._items.length;
        for (let i = 0; i < this._items.length; i++) {
            if (this._items[i].getWindowId() > newId) { insertIdx = i; break; }
        }
        this._items.splice(insertIdx, 0, item);

        // Flush the thumbnail to the screen-edge side of the list.
        item.actor.x_align = this._side() === 'right'
            ? Clutter.ActorAlign.END
            : Clutter.ActorAlign.START;

        // Apply configurable edge spacing as the edge-side padding.
        this._applyEdgePadding(item);

        this._list.insert_child_at_index(item.actor, insertIdx);
        this._scheduleHeightUpdate();
    }

    removeItem(item) {
        const idx = this._items.indexOf(item);
        if (idx === -1) return;
        this._items.splice(idx, 1);
        item.destroy();
        this._scheduleHeightUpdate();
    }

    clearItems() {
        for (let i = this._items.length - 1; i >= 0; i--)
            this._items[i].destroy();
        this._items = [];
        this._scheduleHeightUpdate();
    }

    getItems()  { return this._items; }

    updateFocus(focusedWindow) {
        for (const item of this._items)
            item.setActive(focusedWindow !== null && item.matchesWindow(focusedWindow));
    }

    destroy() {
        this._cancelHideTimer();
        this._cancelHeightUpdate();
        this.clearItems();

        this._panel.disconnect(this._panelEnterHandler);
        this._panel.disconnect(this._panelLeaveHandler);
        this._hotZone.disconnect(this._hotZoneEnterHandler);
        this._hotZone.disconnect(this._hotZoneLeaveHandler);

        Main.layoutManager.removeChrome(this._panel);
        Main.layoutManager.removeChrome(this._hotZone);
        this._panel.destroy();
        this._hotZone.destroy();
        this._panel = this._hotZone = null;
    }

    // ── Private — construction ────────────────────────────────────────────────

    _buildPanel() {
        const panelWidth = this._settings.get_int('panel-width');

        // Transparent container — sized to content, not full screen height.
        // This prevents the input region from covering the GNOME top bar.
        this._panel = new St.BoxLayout({
            vertical: true,
            style_class: 'wtp-panel',
            width: panelWidth,
            reactive: true,
        });

        // Scroll view: viewport height is set explicitly in _applyScrollViewHeight().
        // EXTERNAL policy keeps the scrollbar widget out of the tree entirely
        // while still honouring scroll events — content taller than the viewport
        // is reachable via mouse-wheel / touchpad.
        this._scrollView = new St.ScrollView({
            style_class: 'wtp-scroll',
            x_expand: true,
            y_expand: false,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.EXTERNAL,
        });

        this._list = new St.BoxLayout({
            vertical: true,
            style_class: 'wtp-list',
            x_expand: true,
        });

        this._scrollView.add_child(this._list);
        this._panel.add_child(this._scrollView);

        Main.layoutManager.addChrome(this._panel, {
            affectsStruts: false,
            affectsInputRegion: true,
        });

        this._panelEnterHandler = this._panel.connect('enter-event', () => {
            this._cancelHideTimer();
            return Clutter.EVENT_PROPAGATE;
        });
        this._panelLeaveHandler = this._panel.connect('leave-event', () => {
            this._scheduleHide();
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _buildHotZone() {
        const monitor = Main.layoutManager.primaryMonitor;

        this._hotZone = new St.Widget({
            style_class: 'wtp-hot-zone',
            reactive: true,
            width: HOT_ZONE_WIDTH_PX,
            height: monitor.height,
        });

        Main.layoutManager.addChrome(this._hotZone, {
            affectsStruts: false,
            affectsInputRegion: true,
        });

        this._positionHotZone();

        this._hotZoneEnterHandler = this._hotZone.connect('enter-event', () => {
            this._cancelHideTimer();
            this.show();
            return Clutter.EVENT_PROPAGATE;
        });
        this._hotZoneLeaveHandler = this._hotZone.connect('leave-event', () => {
            this._scheduleHide();
            return Clutter.EVENT_PROPAGATE;
        });
    }

    // ── Private — dynamic height + centering ──────────────────────────────────

    _scheduleHeightUpdate() {
        if (this._heightUpdateId) return;
        this._heightUpdateId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._heightUpdateId = 0;
            this._applyScrollViewHeight();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelHeightUpdate() {
        if (this._heightUpdateId) {
            GLib.source_remove(this._heightUpdateId);
            this._heightUpdateId = 0;
        }
    }

    /**
     * Set the panel to a fixed percentage of the usable screen height (below
     * the top bar), as configured by the user. Content taller than this height
     * scrolls inside the viewport; shorter content leaves empty space at the
     * bottom. The panel is re-centred vertically every time this runs.
     */
    _applyScrollViewHeight() {
        if (!this._panel) return;

        const monitor  = Main.layoutManager.primaryMonitor;
        const topBarH  = Main.layoutManager.panelBox?.height ?? 0;
        const usableH  = monitor.height - topBarH;

        const pct      = this._settings.get_int('panel-height-percent') / 100;
        const panelH   = Math.max(1, Math.round(usableH * pct));

        this._scrollView.height = panelH;
        this._panel.height      = panelH;

        const centreY = monitor.y + topBarH + Math.round((usableH - panelH) / 2);
        this._panel.set_y(centreY);
    }

    // ── Private — geometry ────────────────────────────────────────────────────

    _side()       { return this._settings.get_string('panel-side'); }
    _panelWidth() { return this._settings.get_int('panel-width'); }

    _geometry() {
        const monitor = Main.layoutManager.primaryMonitor;
        const w       = this._panelWidth();
        if (this._side() === 'right') {
            return {
                targetX:    monitor.x + monitor.width - w,
                offscreenX: monitor.x + monitor.width,
            };
        }
        return {
            targetX:    monitor.x,
            offscreenX: monitor.x - w,
        };
    }

    _placeOffscreen() {
        const monitor = Main.layoutManager.primaryMonitor;
        const topBarH = Main.layoutManager.panelBox?.height ?? 0;
        const usableH = monitor.height - topBarH;

        const pct     = this._settings.get_int('panel-height-percent') / 100;
        const initH   = Math.max(1, Math.round(usableH * pct));
        const centreY = monitor.y + topBarH + Math.round((usableH - initH) / 2);

        this._panel.set_position(this._geometry().offscreenX, centreY);
        this._panel.height = initH;
    }

    _positionHotZone() {
        const monitor = Main.layoutManager.primaryMonitor;
        const hzX     = this._side() === 'right'
            ? monitor.x + monitor.width - HOT_ZONE_WIDTH_PX
            : monitor.x;
        this._hotZone.set_position(hzX, monitor.y);
        this._hotZone.height = monitor.height;
    }

    // ── Private — edge spacing ────────────────────────────────────────────────

    /** Apply the configured edge-spacing as padding on the screen-edge side. */
    _applyEdgePadding(item) {
        const s      = this._settings.get_int('edge-spacing');
        const isRight = this._side() === 'right';
        // Keep 4 px on the interior side; use the setting for the edge side.
        item.actor.style = isRight
            ? `padding: 4px ${s}px 4px 4px;`
            : `padding: 4px 4px 4px ${s}px;`;
    }

    // ── Private — auto-hide timer ─────────────────────────────────────────────

    _scheduleHide() {
        this._cancelHideTimer();
        const delay = this._settings.get_int('hide-delay-ms');
        if (delay <= 0) { this.hide(); return; }
        this._hideTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._hideTimer = 0;
            this.hide();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelHideTimer() {
        if (this._hideTimer) {
            GLib.source_remove(this._hideTimer);
            this._hideTimer = 0;
        }
    }
}
