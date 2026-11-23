var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
/**
 * Dev-host installer for the core pane extension.
 *
 * The web app's extensions are owned by the host that serves it — in dev that is
 * this Vite server. The desktop shell has the equivalent Rust installer
 * (`src-tauri/src/extension_install.rs`); this module gives the browser the same
 * capability so the "core extension missing" notice can install it in place.
 *
 * The release publishes a bundle (`index.js`), its pane manifest, the
 * bundle's font files and the standalone terminal WASM core. GitHub asset
 * names cannot contain `/`, so the build flattens `dist/assets/*` to their base
 * names; they are written back under `assets/` to match the bundle's
 * `new URL("assets/<name>", import.meta.url)`.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
var CORE_REPOSITORY = 'zem-sh/base';
/** Must match `CORE_EXTENSION_ID` in core-extension.ts (and the desktop installer). */
var CORE_EXTENSION_ID = 'sh.zem.base';
var USER_AGENT = 'zem-dev-host';
/** Install the newest compatible core extension into `extensionsDir`. */
export function installCoreExtension(extensionsDir, major) {
    return __awaiter(this, void 0, void 0, function () {
        var directory, release, _a, _b, files, _i, _c, asset, relative, response, _d, _e, _f, _g, files_1, _h, relative, bytes, target;
        var _j;
        var _k;
        return __generator(this, function (_l) {
            switch (_l.label) {
                case 0:
                    directory = path.join(extensionsDir, CORE_EXTENSION_ID);
                    _a = selectRelease;
                    return [4 /*yield*/, fetchReleases()];
                case 1:
                    release = _a.apply(void 0, [_l.sent(), major]);
                    if (!release)
                        throw new Error('no compatible base release found');
                    return [4 /*yield*/, readInstalledVersion(directory)];
                case 2:
                    _b = (_l.sent()) === release.tag_name;
                    if (!_b) return [3 /*break*/, 4];
                    return [4 /*yield*/, exists(path.join(directory, 'index.js'))];
                case 3:
                    _b = (_l.sent());
                    _l.label = 4;
                case 4:
                    if (_b) {
                        return [2 /*return*/, { version: release.tag_name, files: 0 }];
                    }
                    files = [];
                    _i = 0, _c = (_k = release.assets) !== null && _k !== void 0 ? _k : [];
                    _l.label = 5;
                case 5:
                    if (!(_i < _c.length)) return [3 /*break*/, 9];
                    asset = _c[_i];
                    relative = extensionPath(asset.name);
                    if (!relative)
                        return [3 /*break*/, 8]; // addon binaries / addon manifest belong to the server
                    return [4 /*yield*/, fetch(asset.browser_download_url, {
                            headers: { 'User-Agent': USER_AGENT },
                            redirect: 'follow',
                        })];
                case 6:
                    response = _l.sent();
                    if (!response.ok)
                        throw new Error("failed to download ".concat(asset.name, ": ").concat(response.status));
                    _e = (_d = files).push;
                    _j = { relative: relative };
                    _f = Uint8Array.bind;
                    return [4 /*yield*/, response.arrayBuffer()];
                case 7:
                    _e.apply(_d, [(_j.bytes = new (_f.apply(Uint8Array, [void 0, _l.sent()]))(), _j)]);
                    _l.label = 8;
                case 8:
                    _i++;
                    return [3 /*break*/, 5];
                case 9:
                    if (!files.some(function (file) { return file.relative === 'index.js'; })) {
                        throw new Error("release ".concat(release.tag_name, " has no index.js extension bundle"));
                    }
                    _g = 0, files_1 = files;
                    _l.label = 10;
                case 10:
                    if (!(_g < files_1.length)) return [3 /*break*/, 14];
                    _h = files_1[_g], relative = _h.relative, bytes = _h.bytes;
                    target = path.join(directory, relative);
                    return [4 /*yield*/, mkdir(path.dirname(target), { recursive: true })];
                case 11:
                    _l.sent();
                    return [4 /*yield*/, writeFile(target, bytes)];
                case 12:
                    _l.sent();
                    _l.label = 13;
                case 13:
                    _g++;
                    return [3 /*break*/, 10];
                case 14: return [4 /*yield*/, writeFile(path.join(directory, '.metadata.json'), JSON.stringify({ version: release.tag_name, source: "github:".concat(CORE_REPOSITORY) }, null, 2))];
                case 15:
                    _l.sent();
                    return [2 /*return*/, { version: release.tag_name, files: files.length }];
            }
        });
    });
}
function fetchReleases() {
    return __awaiter(this, void 0, void 0, function () {
        var response;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0: return [4 /*yield*/, fetch("https://api.github.com/repos/".concat(CORE_REPOSITORY, "/releases?per_page=100"), {
                        headers: {
                            'User-Agent': USER_AGENT,
                            Accept: 'application/vnd.github+json',
                        },
                    })];
                case 1:
                    response = _a.sent();
                    if (!response.ok)
                        throw new Error("failed to list releases: ".concat(response.status, " ").concat(response.statusText));
                    return [4 /*yield*/, response.json()];
                case 2: return [2 /*return*/, (_a.sent())];
            }
        });
    });
}
/** Map a release asset name to its path inside the extension directory. */
function extensionPath(name) {
    if (name === 'index.js')
        return 'index.js';
    if (name === 'pane-manifest.toml')
        return 'pane-manifest.toml';
    // The terminal core is a standalone asset (`new URL("assets/terminal.wasm")`
    // from the bundle), not embedded in index.js.
    if (name === 'terminal.wasm')
        return "assets/".concat(name);
    if (isFont(name))
        return "assets/".concat(name);
    return null;
}
function isFont(name) {
    return ['.ttf', '.otf', '.woff', '.woff2'].some(function (extension) { return name.endsWith(extension); });
}
/**
 * Newest stable release whose major matches `major`, else the newest stable.
 * Matches the store's rule (see crates/zem/src/bootstrap.rs and the desktop
 * installer): pre-releases never win.
 */
function selectRelease(releases, major) {
    var _a, _b, _c, _d;
    var candidates = releases
        .filter(function (release) { return !release.prerelease && !release.draft; })
        .map(function (release) { return ({ release: release, version: parseStable(release.tag_name) }); })
        .filter(function (entry) { return entry.version !== null; });
    var newest = function (entries) {
        return entries.sort(function (a, b) { return compareVersions(b.version, a.version); })[0];
    };
    return (_d = (_b = (_a = newest(candidates.filter(function (entry) { return entry.version[0] === major; }))) === null || _a === void 0 ? void 0 : _a.release) !== null && _b !== void 0 ? _b : (_c = newest(candidates)) === null || _c === void 0 ? void 0 : _c.release) !== null && _d !== void 0 ? _d : null;
}
/** Parse a stable `v1.2.3` / `1.2.3` tag; anything else (incl. pre-releases) is skipped. */
function parseStable(tag) {
    var match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}
function compareVersions(a, b) {
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
function readInstalledVersion(directory) {
    return __awaiter(this, void 0, void 0, function () {
        var raw, _a;
        var _b;
        return __generator(this, function (_c) {
            switch (_c.label) {
                case 0:
                    _c.trys.push([0, 2, , 3]);
                    return [4 /*yield*/, readFile(path.join(directory, '.metadata.json'), 'utf8')];
                case 1:
                    raw = _c.sent();
                    return [2 /*return*/, (_b = JSON.parse(raw).version) !== null && _b !== void 0 ? _b : null];
                case 2:
                    _a = _c.sent();
                    return [2 /*return*/, null];
                case 3: return [2 /*return*/];
            }
        });
    });
}
function exists(target) {
    return __awaiter(this, void 0, void 0, function () {
        var _a;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    _b.trys.push([0, 2, , 3]);
                    return [4 /*yield*/, stat(target)];
                case 1:
                    _b.sent();
                    return [2 /*return*/, true];
                case 2:
                    _a = _b.sent();
                    return [2 /*return*/, false];
                case 3: return [2 /*return*/];
            }
        });
    });
}
