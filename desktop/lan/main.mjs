// Explicit local GTK entrypoint. Optional startup reads never start discovery.
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';
import {parseIdentity} from './panel.mjs';
import {launch} from './transport.mjs';
import {launchPair} from './pair-transport.mjs';
import {createWindow} from './window.mjs';
import {identityPreference} from './identity-preference.mjs';

const usage = 'gjs -m desktop/lan/main.mjs --uid N --gid N --groups CSV|none';
if (ARGV.length === 1 && ARGV[0] === '--help') {
    print(usage);
    System.exit(0);
}
let identity;
try {
    identity = parseIdentity(ARGV);
} catch {
    printerr(usage);
    System.exit(64);
}
Gtk.init();
const loop = new GLib.MainLoop(null, false);
const ui = createWindow(identity, launch, GLib.get_language_names(), () => loop.quit(), launchPair,
    undefined, identityPreference());
ui.window.present();
loop.run();
