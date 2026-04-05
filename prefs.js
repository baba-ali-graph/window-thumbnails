/**
 * prefs.js
 *
 * Preferences window for the Window Thumbnail Panel extension.
 * Uses Adw widgets (libadwaita ≥ 1.4, GNOME 45+).
 */

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gtk from 'gi://Gtk';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class WindowThumbnailPanelPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        window.set_default_size(620, 540);

        const page = new Adw.PreferencesPage({
            title: 'Window Thumbnail Panel',
            icon_name: 'view-grid-symbolic',
        });
        window.add(page);

        // ── Panel group ───────────────────────────────────────────────────────
        const panelGroup = new Adw.PreferencesGroup({ title: 'Panel' });
        page.add(panelGroup);

        // Side
        const sideRow = new Adw.ComboRow({
            title: 'Panel Side',
            subtitle: 'Which screen edge the panel slides in from',
            model: new Gtk.StringList({ strings: ['Left', 'Right'] }),
        });
        sideRow.selected = settings.get_string('panel-side') === 'left' ? 0 : 1;
        sideRow.connect('notify::selected', () => {
            settings.set_string('panel-side', sideRow.selected === 0 ? 'left' : 'right');
        });
        panelGroup.add(sideRow);

        // Panel width
        const widthRow = new Adw.SpinRow({
            title: 'Panel Width',
            subtitle: 'Total panel width in pixels — requires re-enable to apply',
            adjustment: new Gtk.Adjustment({
                lower: 180, upper: 400, step_increment: 8, page_increment: 32,
                value: settings.get_int('panel-width'),
            }),
        });
        widthRow.connect('notify::value', () =>
            settings.set_int('panel-width', widthRow.value));
        panelGroup.add(widthRow);

        // Edge spacing
        const edgeSpacingRow = new Adw.SpinRow({
            title: 'Edge Spacing',
            subtitle: 'Gap in pixels between the thumbnail and the screen edge',
            adjustment: new Gtk.Adjustment({
                lower: 0, upper: 32, step_increment: 1, page_increment: 4,
                value: settings.get_int('edge-spacing'),
            }),
        });
        edgeSpacingRow.connect('notify::value', () =>
            settings.set_int('edge-spacing', edgeSpacingRow.value));
        panelGroup.add(edgeSpacingRow);

        // Panel height
        const heightRow = new Adw.SpinRow({
            title: 'Panel Height',
            subtitle: 'Visible panel height as % of usable screen height — content scrolls when taller',
            adjustment: new Gtk.Adjustment({
                lower: 30, upper: 95, step_increment: 5, page_increment: 10,
                value: settings.get_int('panel-height-percent'),
            }),
        });
        heightRow.connect('notify::value', () =>
            settings.set_int('panel-height-percent', heightRow.value));
        panelGroup.add(heightRow);

        // Thumbnail scale
        const scaleRow = new Adw.SpinRow({
            title: 'Thumbnail Size',
            subtitle: 'Thumbnail width as % of panel width (requires re-enable)',
            adjustment: new Gtk.Adjustment({
                lower: 40, upper: 95, step_increment: 5, page_increment: 10,
                value: settings.get_int('thumbnail-scale'),
            }),
        });
        scaleRow.connect('notify::value', () =>
            settings.set_int('thumbnail-scale', scaleRow.value));
        panelGroup.add(scaleRow);

        // ── Appearance group ──────────────────────────────────────────────────
        const appearanceGroup = new Adw.PreferencesGroup({ title: 'Appearance' });
        page.add(appearanceGroup);

        // Inactive thumbnail opacity
        const opacityRow = new Adw.SpinRow({
            title: 'Inactive Thumbnail Opacity',
            subtitle: '100 = fully opaque (default). Lower values dim non-focused windows.',
            adjustment: new Gtk.Adjustment({
                lower: 0, upper: 100, step_increment: 5, page_increment: 20,
                value: settings.get_int('inactive-thumbnail-opacity'),
            }),
        });
        opacityRow.connect('notify::value', () =>
            settings.set_int('inactive-thumbnail-opacity', opacityRow.value));
        appearanceGroup.add(opacityRow);

        // ── Behavior group ────────────────────────────────────────────────────
        const behaviorGroup = new Adw.PreferencesGroup({ title: 'Behavior' });
        page.add(behaviorGroup);

        // Auto-hide delay
        const hideDelayRow = new Adw.SpinRow({
            title: 'Auto-hide Delay',
            subtitle: 'Milliseconds before the panel hides after the pointer leaves (0 = instant)',
            adjustment: new Gtk.Adjustment({
                lower: 0, upper: 2000, step_increment: 50, page_increment: 200,
                value: settings.get_int('hide-delay-ms'),
            }),
        });
        hideDelayRow.connect('notify::value', () =>
            settings.set_int('hide-delay-ms', hideDelayRow.value));
        behaviorGroup.add(hideDelayRow);

        // ── Shortcut group ────────────────────────────────────────────────────
        const shortcutGroup = new Adw.PreferencesGroup({ title: 'Keyboard Shortcut' });
        page.add(shortcutGroup);

        const shortcutRow = new Adw.ActionRow({
            title: 'Toggle Panel',
            subtitle: 'Show/hide the thumbnail panel',
            activatable: false,
        });

        const currentShortcuts = settings.get_strv('toggle-shortcut');
        const shortcutLabel = new Gtk.ShortcutLabel({
            disabled_text: 'Disabled',
            accelerator: currentShortcuts.length > 0 ? currentShortcuts[0] : '',
            valign: Gtk.Align.CENTER,
        });
        shortcutRow.add_suffix(shortcutLabel);

        const clearBtn = new Gtk.Button({
            label: 'Clear',
            valign: Gtk.Align.CENTER,
            css_classes: ['destructive-action'],
        });
        clearBtn.connect('clicked', () => {
            settings.set_strv('toggle-shortcut', []);
            shortcutLabel.accelerator = '';
        });
        shortcutRow.add_suffix(clearBtn);

        const captureBtn = new Gtk.Button({
            label: 'Set…',
            valign: Gtk.Align.CENTER,
            css_classes: ['suggested-action'],
        });
        captureBtn.connect('clicked', () =>
            this._openShortcutDialog(window, settings, shortcutLabel));
        shortcutRow.add_suffix(captureBtn);

        shortcutGroup.add(shortcutRow);
    }

    // ── Shortcut capture dialog ───────────────────────────────────────────────

    _openShortcutDialog(parentWindow, settings, shortcutLabel) {
        const dialog = new Gtk.Dialog({
            title: 'Set Shortcut',
            transient_for: parentWindow,
            modal: true,
            resizable: false,
        });

        const content = dialog.get_content_area();
        content.set_spacing(12);
        content.set_margin_top(24);
        content.set_margin_bottom(24);
        content.set_margin_start(24);
        content.set_margin_end(24);

        content.append(new Gtk.Label({
            label: 'Press the desired key combination, then close this dialog.\nEscape cancels.',
            justify: Gtk.Justification.CENTER,
            wrap: true,
        }));

        const captureLabel = new Gtk.ShortcutLabel({
            disabled_text: 'Waiting…',
            accelerator: '',
            halign: Gtk.Align.CENTER,
        });
        content.append(captureLabel);

        let capturedAccel = '';

        const keyCtrl = new Gtk.EventControllerKey();
        keyCtrl.connect('key-pressed', (_ctrl, keyval, _keycode, state) => {
            const modifiers = [
                Gdk.KEY_Shift_L, Gdk.KEY_Shift_R,
                Gdk.KEY_Control_L, Gdk.KEY_Control_R,
                Gdk.KEY_Alt_L, Gdk.KEY_Alt_R,
                Gdk.KEY_Super_L, Gdk.KEY_Super_R,
                Gdk.KEY_Meta_L, Gdk.KEY_Meta_R,
            ];
            if (modifiers.includes(keyval))
                return Gdk.EVENT_PROPAGATE;

            if (keyval === Gdk.KEY_Escape) {
                dialog.close();
                return Gdk.EVENT_STOP;
            }

            const cleanState = state &
                (Gdk.ModifierType.SHIFT_MASK | Gdk.ModifierType.CONTROL_MASK |
                 Gdk.ModifierType.ALT_MASK   | Gdk.ModifierType.SUPER_MASK);

            capturedAccel = Gtk.accelerator_name(keyval, cleanState);
            captureLabel.accelerator = capturedAccel;
            return Gdk.EVENT_STOP;
        });
        dialog.add_controller(keyCtrl);

        dialog.connect('close-request', () => {
            if (capturedAccel) {
                settings.set_strv('toggle-shortcut', [capturedAccel]);
                shortcutLabel.accelerator = capturedAccel;
            }
        });

        dialog.present();
    }
}
