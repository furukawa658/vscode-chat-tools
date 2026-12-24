import type { MoveDirection, StructureItem, StructureModel, StructuredLanguage } from "./mover";

interface VsCodeApi {
  postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

interface DocumentMessage {
  type: "document";
  reason: string;
  revision: number;
  text: string;
  language: StructuredLanguage;
  structure: StructureModel;
  fileName: string;
  cursorOffset?: number;
  dirty: boolean;
}

const vscode = acquireVsCodeApi();
const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Block Move root is missing.");

app.innerHTML = `
  <main class="workspace">
    <header class="toolbar">
      <div class="document-title">
        <strong id="file-name">Block Move</strong>
        <span id="language" class="language-badge"></span>
        <span id="dirty" class="dirty-indicator" aria-label="Unsaved changes"></span>
      </div>
      <div class="actions">
        <button id="move-up" class="icon-button" type="button" title="Move selected block up" aria-label="Move selected block up">&#8593;</button>
        <button id="move-down" class="icon-button" type="button" title="Move selected block down" aria-label="Move selected block down">&#8595;</button>
        <span class="toolbar-divider" aria-hidden="true"></span>
        <button id="reload" class="text-button" type="button" hidden>Reload</button>
        <button id="save" class="text-button" type="button">Save</button>
        <button id="open-source" class="text-button" type="button">Open Source</button>
      </div>
    </header>
    <section class="statusbar">
      <span id="status" role="status" aria-live="polite">Loading document...</span>
      <span id="position" aria-live="off"></span>
    </section>
    <section class="content">
      <aside class="outline-pane" aria-label="Structural outline">
        <div class="pane-heading">
          <span>Blocks</span>
          <span id="block-count" class="count"></span>
        </div>
        <div id="outline" class="outline"></div>
      </aside>
      <section class="source-pane" aria-label="Document source">
        <div class="pane-heading">
          <span>Source</span>
          <span class="source-hint">Alt+Up / Alt+Down to move a block</span>
        </div>
        <textarea id="source" spellcheck="false" wrap="off" aria-label="Document source"></textarea>
      </section>
    </section>
  </main>
`;

const fileName = document.querySelector<HTMLElement>("#file-name")!;
const languageLabel = document.querySelector<HTMLElement>("#language")!;
const dirtyIndicator = document.querySelector<HTMLElement>("#dirty")!;
const status = document.querySelector<HTMLElement>("#status")!;
const position = document.querySelector<HTMLElement>("#position")!;
const blockCount = document.querySelector<HTMLElement>("#block-count")!;
const outline = document.querySelector<HTMLDivElement>("#outline")!;
const source = document.querySelector<HTMLTextAreaElement>("#source")!;
const moveUp = document.querySelector<HTMLButtonElement>("#move-up")!;
const moveDown = document.querySelector<HTMLButtonElement>("#move-down")!;
const reload = document.querySelector<HTMLButtonElement>("#reload")!;
const save = document.querySelector<HTMLButtonElement>("#save")!;
const openSource = document.querySelector<HTMLButtonElement>("#open-source")!;

let revision = -1;
let structure: StructureModel = { items: [] };
let currentLanguage: StructuredLanguage = "json";
let syncedText = "";
let updateTimer: number | undefined;
let pendingText: string | undefined;
let awaitingAck = false;
let externalConflict = false;

function activeItem(): StructureItem | undefined {
  const offset = source.selectionStart;
  return structure.items
    .filter((item) => offset >= item.start && offset <= item.end)
    .sort((left, right) => (left.end - left.start) - (right.end - right.start))[0];
}

function setStatus(detail: string, kind = "normal"): void {
  status.textContent = detail;
  status.dataset.kind = kind;
}

function updatePosition(): void {
  const before = source.value.slice(0, source.selectionStart);
  const line = before.split("\n").length;
  const column = source.selectionStart - before.lastIndexOf("\n");
  position.textContent = `Ln ${line}, Col ${column}`;
}

function updateControls(): void {
  const selected = externalConflict || awaitingAck || pendingText !== undefined ? undefined : activeItem();
  moveUp.disabled = !selected || selected.index === 0;
  moveDown.disabled = !selected || selected.index >= selected.count - 1;
  updatePosition();
  for (const button of outline.querySelectorAll<HTMLButtonElement>("[data-item-start]")) {
    const selectedButton = selected?.start === Number(button.dataset.itemStart);
    button.setAttribute("aria-current", selectedButton ? "true" : "false");
  }
}

function renderOutline(): void {
  outline.replaceChildren();
  if (structure.error) {
    const error = document.createElement("div");
    error.className = "outline-state error-state";
    error.textContent = structure.error;
    outline.append(error);
    blockCount.textContent = "0";
    return;
  }
  if (structure.items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "outline-state";
    empty.textContent = "No array or sequence items found. Edit the source or add a block.";
    outline.append(empty);
    blockCount.textContent = "0";
    return;
  }

  blockCount.textContent = String(structure.items.length);
  let currentArray = "";
  for (const item of structure.items) {
    if (item.arrayPath !== currentArray) {
      currentArray = item.arrayPath;
      const heading = document.createElement("div");
      heading.className = "array-heading";
      heading.textContent = item.arrayPath;
      heading.style.setProperty("--depth", String(item.depth));
      outline.append(heading);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "block-item";
    button.dataset.itemStart = String(item.start);
    button.style.setProperty("--depth", String(item.depth));
    button.innerHTML = `<span class="block-index">${item.index + 1}</span><span class="block-label"></span>`;
    button.querySelector<HTMLElement>(".block-label")!.textContent = item.label;
    button.addEventListener("click", () => {
      source.focus();
      source.setSelectionRange(item.start, item.end);
      updateControls();
    });
    outline.append(button);
  }
}

function clearUpdateTimer(): void {
  if (updateTimer === undefined) return;
  window.clearTimeout(updateTimer);
  updateTimer = undefined;
}

function flushUpdate(): void {
  if (pendingText === undefined || awaitingAck || externalConflict) return;
  const text = pendingText;
  pendingText = undefined;
  awaitingAck = true;
  vscode.postMessage({ type: "update", revision, text });
  setStatus("Applying edit...", "loading");
  updateControls();
}

function queueUpdate(): void {
  pendingText = source.value;
  clearUpdateTimer();
  if (!awaitingAck && !externalConflict) updateTimer = window.setTimeout(flushUpdate, 160);
  dirtyIndicator.hidden = false;
  setStatus(externalConflict ? "Local edits kept. Save to replace the external change, or Reload." : "Editing...", externalConflict ? "warning" : "loading");
  updateControls();
}

function move(direction: MoveDirection): void {
  const selected = activeItem();
  if (externalConflict) {
    setStatus("Resolve the external change with Save or Reload before moving blocks.", "warning");
    return;
  }
  if (!selected) {
    setStatus("Place the cursor inside an array or sequence item.", "warning");
    return;
  }
  clearUpdateTimer();
  pendingText = undefined;
  awaitingAck = true;
  vscode.postMessage({
    type: "move",
    revision,
    text: source.value,
    offset: source.selectionStart,
    direction,
    itemPath: selected.path,
  });
  setStatus("Moving block...", "loading");
  updateControls();
}

function applyDocument(message: DocumentMessage): void {
  const localChanged = source.value !== syncedText;
  const preserveForAck = message.reason === "edited" && localChanged && source.value !== message.text;
  const conflict = (message.reason === "external" || message.reason === "documentChanged") && localChanged;

  revision = message.revision;
  currentLanguage = message.language;
  fileName.textContent = message.fileName;
  languageLabel.textContent = message.language.toUpperCase();
  awaitingAck = false;
  clearUpdateTimer();

  if (conflict) {
    externalConflict = true;
    pendingText = source.value;
    reload.hidden = false;
    dirtyIndicator.hidden = false;
    updateControls();
    setStatus("External change detected. Save keeps this editor; Reload keeps the external change.", "warning");
    return;
  }

  if (preserveForAck) {
    syncedText = message.text;
    externalConflict = false;
    pendingText = source.value;
    reload.hidden = true;
    dirtyIndicator.hidden = !message.dirty;
    updateTimer = window.setTimeout(flushUpdate, 0);
    updateControls();
    setStatus("Applying the latest local edit...", "loading");
    return;
  }

  externalConflict = false;
  pendingText = undefined;
  reload.hidden = true;
  dirtyIndicator.hidden = !message.dirty;
  structure = message.structure;
  syncedText = message.text;
  const oldStart = source.selectionStart;
  const oldEnd = source.selectionEnd;
  source.value = message.text;
  const next = message.cursorOffset ?? oldStart;
  source.setSelectionRange(Math.min(next, source.value.length), Math.min(message.cursorOffset ?? oldEnd, source.value.length));
  renderOutline();
  updateControls();

  if (structure.error) {
    setStatus(structure.error, "error");
  } else if (structure.items.length === 0) {
    setStatus(`No movable ${currentLanguage.toUpperCase()} blocks found.`, "warning");
  } else if (message.reason === "moved") {
    setStatus("Block moved. Undo is available from VS Code.");
  } else if (message.reason === "saved") {
    setStatus("File saved.");
  } else {
    setStatus(`${structure.items.length} movable blocks`);
  }
}

source.addEventListener("input", queueUpdate);
source.addEventListener("click", updateControls);
source.addEventListener("keyup", updateControls);
source.addEventListener("select", updateControls);
moveUp.addEventListener("click", () => move("up"));
moveDown.addEventListener("click", () => move("down"));
reload.addEventListener("click", () => {
  clearUpdateTimer();
  pendingText = undefined;
  externalConflict = false;
  reload.hidden = true;
  vscode.postMessage({ type: "ready" });
});
save.addEventListener("click", () => {
  clearUpdateTimer();
  pendingText = undefined;
  awaitingAck = true;
  vscode.postMessage({ type: "save", revision, text: source.value });
  updateControls();
});
openSource.addEventListener("click", () => {
  clearUpdateTimer();
  pendingText = undefined;
  awaitingAck = true;
  vscode.postMessage({ type: "openSource", revision, text: source.value });
  updateControls();
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && event.target === source) {
    event.preventDefault();
    source.setRangeText("  ", source.selectionStart, source.selectionEnd, "end");
    source.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "  " }));
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    clearUpdateTimer();
    pendingText = undefined;
    awaitingAck = true;
    vscode.postMessage({ type: "save", revision, text: source.value });
    updateControls();
  }
  if (event.altKey && event.key === "ArrowUp") {
    event.preventDefault();
    if (awaitingAck || externalConflict || pendingText !== undefined) {
      setStatus("Complete the current operation first.", "warning");
      return;
    }
    move("up");
  }
  if (event.altKey && event.key === "ArrowDown") {
    event.preventDefault();
    if (awaitingAck || externalConflict || pendingText !== undefined) {
      setStatus("Complete the current operation first.", "warning");
      return;
    }
    move("down");
  }
});

window.addEventListener("message", (event) => {
  const message = event.data as {
    type?: string;
    detail?: string;
    revision?: number;
  };
  if (message.type === "document") applyDocument(event.data as DocumentMessage);
  if (message.type === "moveError" || message.type === "updateError") setStatus(message.detail ?? "Block Move could not apply the edit.", "error");
  if (message.type === "stale") {
    awaitingAck = false;
    setStatus("The document changed outside this editor. Checking the local edit...", "warning");
    vscode.postMessage({ type: "ready" });
  }
});

vscode.postMessage({ type: "ready" });
