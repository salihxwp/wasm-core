import V86 from "v86";
import v86Wasm from "v86/build/v86.wasm?url";
import "./style.css";
import { applyTranslations, supportedLanguages, translate } from "./i18n.js";
import { deleteAutosave, getSnapshot, listSnapshots, saveSnapshot as persistSnapshot } from "./storage.js";

const v86Revision = "3d290f2fcdde31e41a70374fc87fc6ba19bc6849";
const assets = {
  bios: `https://raw.githubusercontent.com/copy/v86/${v86Revision}/bios/seabios.bin`,
  vgaBios: `https://raw.githubusercontent.com/copy/v86/${v86Revision}/bios/vgabios.bin`,
  linux: "/tinycore-11.0.iso",
  linuxSize: 19_922_944,
  extensionStore: "/tinycore-jwm-store.img",
  extensionStoreSize: 17_825_792,
  relay: "wisps://wisp.freewisp.org/",
};

const screen = document.querySelector("#screen-container");
const screenCanvas = screen.querySelector("canvas");
const startButton = document.querySelector("#start-button");
const restoreLastButton = document.querySelector("#restore-last-button");
const pauseButton = document.querySelector("#pause-button");
const restartButton = document.querySelector("#restart-button");
const statusLabel = document.querySelector("#status-label");
const statusText = document.querySelector("#status-text");
const progress = document.querySelector("#download-progress");
const helperText = document.querySelector("#helper-text");
const overlay = document.querySelector("#screen-overlay");
const languageSelect = document.querySelector("#language-select");
const languageSelectAnchor = document.querySelector("#language-select-anchor");
const setupLanguageSlot = document.querySelector("#setup-language-slot");
const themeToggle = document.querySelector("#theme-toggle");
const setupDialog = document.querySelector("#setup-dialog");
const setupForm = document.querySelector("#setup-form");
const snapshotSelect = document.querySelector("#snapshot-select");
const saveButton = document.querySelector("#save-button");
const restoreButton = document.querySelector("#restore-button");
const exportButton = document.querySelector("#export-button");
const importButton = document.querySelector("#import-button");
const importInput = document.querySelector("#import-input");
const resetButton = document.querySelector("#reset-button");

const languageCodes = new Set(supportedLanguages.map(({ code }) => code));
const savedLanguage = readCookie("weblinux_language");
let language = languageCodes.has(savedLanguage)
  ? savedLanguage
  : (languageCodes.has(navigator.language.split("-")[0]) ? navigator.language.split("-")[0] : "en");
let theme = readCookie("weblinux_theme") === "dark" ? "dark" : "light";
let emulator;
let isPaused = false;
let isReady = false;
let bootSelectionSent = false;
let mouseLockUnavailable = false;
let snapshotInProgress;
const screenLines = new Map();

function readCookie(name) {
  const item = document.cookie.split("; ").find((cookie) => cookie.startsWith(`${name}=`));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : undefined;
}

function writeCookie(name, value) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

function populateLanguageSelect(select) {
  select.replaceChildren(...supportedLanguages.map(({ code, label }) => {
    const option = document.createElement("option");
    option.value = code;
    option.textContent = label;
    return option;
  }));
}

function setLanguage(nextLanguage, persist = true) {
  if (!languageCodes.has(nextLanguage)) return;
  language = nextLanguage;
  applyTranslations(language);
  document.title = translate(language, "pageTitle");
  document.querySelector('meta[name="description"]').content = translate(language, "pageDescription");
  languageSelect.value = language;
  if (persist) writeCookie("weblinux_language", language);
  updateSnapshotControls();
  refreshStatusText();
  refreshHelperText();
}

function setTheme(nextTheme, persist = true) {
  theme = nextTheme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
  themeToggle.querySelector("span").textContent = theme === "dark" ? "☀" : "☾";
  themeToggle.setAttribute("aria-label", language === "tr" ? "Temayı değiştir" : "Toggle theme");
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#111621" : "#f5f7fb";
  if (persist) writeCookie("weblinux_theme", theme);
}

function setStatus(key, state = "idle", values) {
  statusText.removeAttribute("data-i18n");
  statusText.textContent = translate(language, key, values);
  statusLabel.dataset.state = state;
}

function refreshStatusText() {
  const state = statusLabel.dataset.state;
  const text = statusText.dataset.messageKey;
  if (text) setStatus(text, state);
}

function setHelperText(key, values) {
  helperText.dataset.messageKey = key;
  helperText.textContent = translate(language, key, values);
}

function setDynamicHelperText(text) {
  delete helperText.dataset.messageKey;
  helperText.textContent = text;
}

function refreshHelperText() {
  const key = helperText.dataset.messageKey;
  if (key) helperText.textContent = translate(language, key);
}

function showError(messageKey, retryable = false) {
  delete statusText.dataset.messageKey;
  setStatus("connectionError", "error");
  setHelperText(messageKey);

  if (retryable) {
    overlay.hidden = false;
    startButton.disabled = false;
    startButton.innerHTML = `<span aria-hidden="true">↻</span><span>${translate(language, "startLinux")}</span>`;
    restoreLastButton.disabled = false;
    pauseButton.disabled = true;
    restartButton.disabled = true;
    saveButton.disabled = true;
  }
}

function setStatusKey(key, state = "idle") {
  statusText.dataset.messageKey = key;
  setStatus(key, state);
}

async function discardFailedEmulator() {
  const failedEmulator = emulator;
  emulator = undefined;
  isReady = false;

  if (failedEmulator) {
    try {
      await failedEmulator.destroy();
    } catch (error) {
      console.error("Hatalı emülatör kapatılamadı.", error);
    }
  }
}

async function fetchImage(url, expectedSize, progressStart, progressEnd, label) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${label} indirilemedi: HTTP ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("Tarayıcı Linux imajı akışını okuyamıyor.");
  }

  const chunks = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    const percent = progressStart + Math.round((loaded / expectedSize) * (progressEnd - progressStart));
    progress.style.width = `${Math.min(progressEnd, percent)}%`;
    setDynamicHelperText(translate(language, "downloadSize", {
      label,
      loaded: (loaded / 1_000_000).toFixed(1),
      total: (expectedSize / 1_000_000).toFixed(1),
    }));
  }

  if (loaded !== expectedSize) {
    throw new Error(`${label} boyutu beklenenden farklı: ${loaded} bayt.`);
  }

  const image = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    image.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return image.buffer;
}

async function createEmulator(initialState) {
  setStatusKey("loadingFiles", "loading");
  setHelperText("imageLoading");
  startButton.disabled = true;
  restoreLastButton.disabled = true;
  progress.style.width = "0%";

  try {
    const linuxImage = await fetchImage(assets.linux, assets.linuxSize, 0, 45, "TinyCore");
    const extensionStore = await fetchImage(
      assets.extensionStore,
      assets.extensionStoreSize,
      45,
      70,
      "JWM"
    );
    progress.style.width = "70%";
    setHelperText("emulatorLoading");

    emulator = new V86({
      wasm_path: v86Wasm,
      memory_size: 256 * 1024 * 1024,
      vga_memory_size: 8 * 1024 * 1024,
      screen: {
        container: screen,
        scaling: 1,
      },
      bios: { url: assets.bios },
      vga_bios: { url: assets.vgaBios },
      cdrom: { buffer: linuxImage },
      hda: { buffer: extensionStore },
      net_device: { relay_url: assets.relay },
      boot_order: 0x213,
      initial_state: initialState,
      autostart: true,
    });

    emulator.add_listener("screen-put-char", ([row, column, character]) => {
      if (bootSelectionSent) return;

      const line = screenLines.get(row) ?? [];
      line[column] = String.fromCharCode(character);
      screenLines.set(row, line);

      if (line.join("").includes("Press ENTER to boot")) {
        bootSelectionSent = true;
        const bootLanguage = supportedLanguages.find(({ code }) => code === language);
        emulator.keyboard_send_scancodes([0x0f, 0x8f]);
        window.setTimeout(() => {
          const currentEmulator = emulator;
          if (!currentEmulator) return;

          void currentEmulator.keyboard_send_text(
            ` tce=sda1/tce desktop=jwm lang=${bootLanguage.guestLocale} kmap=${bootLanguage.keymap}`,
            10
          ).then(() => {
            if (emulator === currentEmulator) {
              currentEmulator.keyboard_send_scancodes([0x1c, 0x9c]);
            }
          }).catch((error) => {
            console.error("TinyCore boot options could not be sent.", error);
          });
        }, 150);
      }
    });

    emulator.add_listener("download-progress", ({ file_name, loaded, total, lengthComputable }) => {
      if (lengthComputable && total > 0) {
        progress.style.width = `${70 + Math.round((loaded / total) * 30)}%`;
      }
      setDynamicHelperText(`${translate(language, "loading")}: ${file_name}`);
    });

    emulator.add_listener("download-error", ({ file_name }) => {
      discardFailedEmulator();
      console.error(`Emülatör dosyası indirilemedi: ${file_name}`);
      showError("bootError", true);
    });

    emulator.add_listener("emulator-ready", () => {
      isReady = true;
      overlay.hidden = true;
      progress.style.width = "100%";
      setHelperText("guestRunning");
      startButton.disabled = true;
      startButton.innerHTML = `<span>${translate(language, "running")}</span>`;
      restoreLastButton.hidden = true;
      pauseButton.disabled = false;
      restartButton.disabled = false;
      setStatusKey("running", "running");
      updateSnapshotControls();
      window.setTimeout(() => {
        if (isReady) saveCurrentState({ id: "autosave", name: translate(language, "autosave"), isAutosave: true }).catch(handleStorageError);
      }, 45_000);
    });

    emulator.add_listener("screen-set-size", ([, , bitsPerPixel]) => {
      if (bitsPerPixel > 0) {
        screen.style.setProperty("--guest-screen-width", `${screenCanvas.width}px`);
        screen.style.setProperty(
          "--guest-screen-aspect",
          `${screenCanvas.width} / ${screenCanvas.height}`
        );
        setHelperText("desktopReady");
        setStatusKey("desktopStatus", "running");
      }
    });

    emulator.add_listener("emulator-started", () => {
      isPaused = false;
      pauseButton.setAttribute("aria-label", translate(language, "pause"));
      pauseButton.innerHTML = "<span aria-hidden=\"true\">Ⅱ</span>";
      setStatusKey("running", "running");
    });

    emulator.add_listener("emulator-stopped", () => {
      if (isReady) {
        isPaused = true;
        pauseButton.setAttribute("aria-label", translate(language, "resume"));
        pauseButton.innerHTML = "<span aria-hidden=\"true\">▶</span>";
        setStatusKey("paused", "paused");
      }
    });
  } catch (error) {
    console.error("Linux emülatörü başlatılamadı.", error);
    await discardFailedEmulator();
    showError("bootError", true);
  }
}

async function refreshSnapshots() {
  const snapshots = await listSnapshots();
  const selectedId = snapshotSelect.value;
  snapshotSelect.replaceChildren();

  if (snapshots.length === 0) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = translate(language, "noSnapshots");
    snapshotSelect.append(option);
  } else {
    for (const snapshot of snapshots) {
      const option = document.createElement("option");
      option.value = snapshot.id;
      const dateLocale = supportedLanguages.find(({ code }) => code === language).locale;
      const date = new Intl.DateTimeFormat(dateLocale, {
        dateStyle: "short",
        timeStyle: "short",
      }).format(snapshot.createdAt);
      option.textContent = `${snapshot.isAutosave ? `${translate(language, "autosave")} · ` : ""}${snapshot.name} · ${date}`;
      snapshotSelect.append(option);
    }
  }

  if (snapshots.some((snapshot) => snapshot.id === selectedId)) snapshotSelect.value = selectedId;
  updateSnapshotControls();
  restoreLastButton.hidden = !snapshots.some((snapshot) => snapshot.id === "autosave");
}

function updateSnapshotControls() {
  const hasSelection = Boolean(snapshotSelect.value);
  saveButton.disabled = !isReady;
  restoreButton.disabled = !isReady || !hasSelection;
  exportButton.disabled = !hasSelection;
}

function handleStorageError(error) {
  console.error("Oturum kaydı başarısız.", error);
  delete statusText.dataset.messageKey;
  setHelperText("storageError");
  setStatus(language === "tr" ? "Kayıt hatası" : "Save error", "error");
}

function saveCurrentState(metadata) {
  if (!emulator || !isReady) return Promise.reject(new Error("Linux oturumu henüz hazır değil."));
  if (snapshotInProgress) return snapshotInProgress;

  snapshotInProgress = (async () => {
    const buffer = await emulator.save_state();
    await persistSnapshot({ ...metadata, createdAt: Date.now() }, buffer);
    await refreshSnapshots();
    return buffer;
  })();

  return snapshotInProgress.finally(() => {
    snapshotInProgress = undefined;
  });
}

function makeSnapshotId() {
  return `save-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
}

function isValidState(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 16) return false;
  const view = new DataView(buffer);
  return view.getInt32(0, true) === -2039052682 && view.getInt32(8, true) === buffer.byteLength;
}

function downloadBuffer(buffer, filename) {
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportSelectedSnapshot() {
  const id = snapshotSelect.value;
  if (!id) return;

  try {
    const buffer = await getSnapshot(id);
    if (!buffer) throw new Error(`Kayıt bulunamadı: ${id}`);
    const selected = snapshotSelect.selectedOptions[0]?.textContent ?? "session";
    const safeName = selected.replace(/[^\w.-]+/g, "-").slice(0, 60) || "session";
    downloadBuffer(buffer, `${safeName}.v86state`);
  } catch (error) {
    console.error("Kayıt dışa aktarılamadı.", error);
    handleStorageError(error);
  }
}

startButton.addEventListener("click", () => {
  if (!emulator) void createEmulator();
});

restoreLastButton.addEventListener("click", async () => {
  try {
    const state = await getSnapshot("autosave");
    if (!state) throw new Error("Otomatik kayıt bulunamadı.");
    await createEmulator(state);
  } catch (error) {
    console.error("Otomatik kayıt yüklenemedi.", error);
    handleStorageError(error);
    restoreLastButton.disabled = false;
  }
});

pauseButton.addEventListener("click", async () => {
  if (!emulator || !isReady) return;

  try {
    if (isPaused) {
      await emulator.run();
    } else {
      await emulator.stop();
      await saveCurrentState({ id: "autosave", name: translate(language, "autosave"), isAutosave: true });
    }
  } catch (error) {
    console.error("Emülatör durumu değiştirilemedi.", error);
    showError("pauseFailed");
  }
});

restartButton.addEventListener("click", () => {
  if (!emulator || !isReady) return;

  try {
    bootSelectionSent = false;
    screenLines.clear();
    emulator.restart();
    setStatusKey("loadingFiles", "loading");
  } catch (error) {
    console.error("Linux yeniden başlatılamadı.", error);
    showError("bootError");
  }
});

saveButton.addEventListener("click", async () => {
  const dateLocale = supportedLanguages.find(({ code }) => code === language).locale;
  const name = window.prompt(translate(language, "saveNamePrompt"), new Date().toLocaleString(dateLocale));
  if (!name?.trim()) return;

  try {
    await saveCurrentState({ id: makeSnapshotId(), name: name.trim(), isAutosave: false });
    setHelperText("snapshotSaved");
  } catch (error) {
    handleStorageError(error);
  }
});

restoreButton.addEventListener("click", async () => {
  const id = snapshotSelect.value;
  if (!id || !emulator || !isReady) return;

  try {
    const state = await getSnapshot(id);
    if (!state) throw new Error(`Kayıt bulunamadı: ${id}`);
    const shouldResume = !isPaused;
    if (shouldResume) await emulator.stop();
    await emulator.restore_state(state);
    if (shouldResume) await emulator.run();
    setHelperText("snapshotRestored");
  } catch (error) {
    console.error("Kayıt geri yüklenemedi.", error);
    showError("restoreFailed");
  }
});

exportButton.addEventListener("click", () => void exportSelectedSnapshot());
importButton.addEventListener("click", () => importInput.click());

importInput.addEventListener("change", async () => {
  const file = importInput.files?.[0];
  importInput.value = "";
  if (!file) return;

  try {
    if (file.size > 512 * 1024 * 1024) throw new Error("Yedek dosyası 512 MB sınırını aşıyor.");
    const buffer = await file.arrayBuffer();
    if (!isValidState(buffer)) throw new Error(translate(language, "importError"));
    const baseName = file.name.replace(/\.v86state$/i, "").trim() || translate(language, "snapshotName");
    await persistSnapshot({ id: makeSnapshotId(), name: baseName, createdAt: Date.now(), isAutosave: false }, buffer);
    await refreshSnapshots();
    setHelperText("snapshotSaved");
  } catch (error) {
    console.error("Yedek içe aktarılamadı.", error);
    setHelperText(error.message === translate(language, "importError") ? "importError" : "storageError");
  }
});

resetButton.addEventListener("click", async () => {
  if (!window.confirm(translate(language, "resetConfirm"))) return;

  try {
    await deleteAutosave();
    if (emulator) {
      const oldEmulator = emulator;
      emulator = undefined;
      isReady = false;
      await oldEmulator.destroy();
    }
    bootSelectionSent = false;
    screenLines.clear();
    isPaused = false;
    overlay.hidden = false;
    startButton.disabled = false;
    startButton.innerHTML = `<span aria-hidden="true">▶</span><span>${translate(language, "startLinux")}</span>`;
    restoreLastButton.hidden = true;
    pauseButton.disabled = true;
    restartButton.disabled = true;
    saveButton.disabled = true;
    setHelperText("clickToStart");
    setStatusKey("ready", "idle");
    await refreshSnapshots();
  } catch (error) {
    console.error("Temiz oturum başlatılamadı.", error);
    handleStorageError(error);
  }
});

screen.addEventListener("mousedown", (event) => {
  screen.focus();
  if (
    event.button !== 0
    || !emulator
    || !isReady
    || document.pointerLockElement
    || mouseLockUnavailable
  ) return;

  void emulator.lock_mouse().catch((error) => {
    mouseLockUnavailable = true;
    console.error("Fare yakalama başlatılamadı.", error);
    setHelperText("mouseLockFallback");
  });
});

languageSelect.addEventListener("change", () => setLanguage(languageSelect.value));
themeToggle.addEventListener("click", () => setTheme(theme === "dark" ? "light" : "dark"));

setupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setLanguage(languageSelect.value);
  languageSelectAnchor.before(languageSelect);
  setupDialog.close();
});

snapshotSelect.addEventListener("change", updateSnapshotControls);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && emulator && isReady) {
    saveCurrentState({ id: "autosave", name: translate(language, "autosave"), isAutosave: true }).catch(handleStorageError);
  }
});

window.addEventListener("pagehide", () => {
  if (emulator && isReady) {
    saveCurrentState({ id: "autosave", name: translate(language, "autosave"), isAutosave: true }).catch((error) => {
      console.error("Sayfa kapanırken son oturum kaydedilemedi.", error);
    });
  }
});

populateLanguageSelect(languageSelect);
setLanguage(language, Boolean(savedLanguage));
setTheme(theme, Boolean(readCookie("weblinux_theme")));
if (!savedLanguage) {
  setupLanguageSlot.append(languageSelect);
  setupDialog.showModal();
}
refreshSnapshots().catch((error) => {
  console.error("Oturum kayıtları okunamadı.", error);
  helperText.textContent = translate(language, "storageError");
});

window.setInterval(() => {
  if (emulator && isReady) {
    saveCurrentState({ id: "autosave", name: translate(language, "autosave"), isAutosave: true }).catch(handleStorageError);
  }
}, 120_000);
