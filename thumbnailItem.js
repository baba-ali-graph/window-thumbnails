/**
 * thumbnailItem.js
 *
 * One window card in the thumbnail panel.
 *
 * Visual design:
 *  - Completely invisible container — only the live clone pixels are visible.
 *  - App icon overlaid at the bottom-right corner of the thumbnail.
 *  - Hover: card scales up from its centre via notify::hover (more reliable
 *    than raw enter/leave events which can misfire across child actors).
 *  - Active (focused): clone at full opacity; others dimmed.
 *  - Perspective tilt: DISABLED — commented out pending tuning.
 */

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

const FALLBACK_RATIO = 9 / 16;
const HOVER_SCALE    = 1.10;
const ICON_SIZE      = 22;   // app icon px
const ICON_MARGIN    = 5;    // px from bottom-right corner of clone

// Perspective constants (disabled):
// const PERSPECTIVE_Y = 12;
// const PERSPECTIVE_X = 2;

export class ThumbnailItem {
    /**
     * @param {import('gi://Meta').Window} metaWindow
     * @param {number}  panelWidth
     * @param {boolean} _showTitle       Ignored — title replaced by app icon overlay.
     * @param {'left'|'right'} side
     * @param {number}  thumbnailScale   Width as % of panelWidth (40–95), default 65.
     * @param {number}  inactiveOpacity  Opacity 0–255 for non-focused thumbnails, default 255.
     */
    constructor(metaWindow, panelWidth, _showTitle, side = 'right', thumbnailScale = 65, inactiveOpacity = 255) {
        this._metaWindow      = metaWindow;
        this._panelWidth      = panelWidth;
        this._side            = side;
        this._thumbnailScale  = thumbnailScale;
        this._inactiveOpacity = inactiveOpacity;
        this._clone           = null;
        this._retryTimer      = 0;
        this._destroyed       = false;

        // Invisible container — layout + event surface only.
        this.actor = new St.BoxLayout({
            vertical: true,
            style_class: 'wtp-thumbnail-item',
            reactive: true,
            track_hover: true,
        });
        // Pivot at centre so hover-scale expands symmetrically.
        this.actor.set_pivot_point(0.5, 0.5);

        // Build clone (defers if compositor actor not ready yet).
        this._buildClone();

        // Hover via notify::hover — avoids spurious enter/leave from child actors.
        this.actor.connect('notify::hover', () => {
            this.actor.ease({
                scale_x: this.actor.hover ? HOVER_SCALE : 1.0,
                scale_y: this.actor.hover ? HOVER_SCALE : 1.0,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        });

        // Click: activate the window using the exact event timestamp.
        this.actor.connect('button-press-event', (_a, event) => {
            if (event.get_button() === 1) {
                this._metaWindow.activate(event.get_time());
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
    }

    // ── Public ────────────────────────────────────────────────────────────────

    setActive(isActive) {
        if (this._clone) {
            this._clone.ease({
                opacity: isActive ? 255 : this._inactiveOpacity,
                duration: 160,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
    }

    matchesWindow(win) { return this._metaWindow === win; }
    getWindowId()      { return this._metaWindow.get_id(); }

    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;

        if (this._retryTimer) {
            GLib.source_remove(this._retryTimer);
            this._retryTimer = 0;
        }
        if (this._clone) {
            this._clone.set_source(null);
            this._clone = null;
        }
        this.actor.destroy();
    }

    // ── Private ───────────────────────────────────────────────────────────────

    _buildClone() {
        const windowActor = this._metaWindow.get_compositor_private();

        // Compositor actor may not exist yet when window-added fires — retry.
        if (!windowActor) {
            this._retryTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
                this._retryTimer = 0;
                if (!this._destroyed)
                    this._buildClone();
                return GLib.SOURCE_REMOVE;
            });
            return;
        }

        if (this._clone) return; // guard against double-build

        const innerWidth  = Math.round(this._panelWidth * (this._thumbnailScale / 100));
        const rect        = this._metaWindow.get_frame_rect();
        const ratio       = rect.width > 0 ? rect.height / rect.width : FALLBACK_RATIO;
        const cloneHeight = Math.max(1, Math.round(innerWidth * ratio));

        // ── Overlay container (clone + icon stacked) ──────────────────────────
        const thumbContainer = new Clutter.Actor({
            width:    innerWidth,
            height:   cloneHeight,
            reactive: false,
        });

        this._clone = new Clutter.Clone({
            source:   windowActor,
            width:    innerWidth,
            height:   cloneHeight,
            reactive: false,
            opacity:  this._inactiveOpacity,
        });

        // Perspective tilt — DISABLED pending tuning.
        // const isRight = this._side === 'right';
        // this._clone.set_pivot_point(isRight ? 1.0 : 0.0, 0.5);
        // this._clone.rotation_angle_y = isRight ? -PERSPECTIVE_Y : PERSPECTIVE_Y;
        // this._clone.rotation_angle_x = PERSPECTIVE_X;

        thumbContainer.add_child(this._clone);

        // ── App icon overlay (bottom-right) ───────────────────────────────────
        const app = Shell.WindowTracker.get_default().get_window_app(this._metaWindow);
        if (app) {
            const icon = new St.Icon({
                gicon:     app.get_icon(),
                icon_size: ICON_SIZE,
                style_class: 'wtp-thumb-icon',
            });
            icon.set_position(
                innerWidth  - ICON_SIZE - ICON_MARGIN,
                cloneHeight - ICON_SIZE - ICON_MARGIN
            );
            thumbContainer.add_child(icon);
        }

        this.actor.insert_child_at_index(thumbContainer, 0);
    }
}
