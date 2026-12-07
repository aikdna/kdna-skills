import path from "node:path";
import { createRequire } from "node:module";

const defaultRequire = createRequire(import.meta.url);

// The installed Read package owns the projection function; this adapter calls
// the same official entry the CLI uses and never reshapes fields itself. When
// given the CLI-resolved Read directory, projection is guaranteed to load the
// exact same @aikdna/kdna-read installation as the spawned CLI session.
export function loadModelView(readDirectory = null) {
  try {
    const module = readDirectory
      ? createRequire(path.join(readDirectory, "package.json"))(".")
      : defaultRequire("@aikdna/kdna-read");
    return typeof module.projectModelView === "function" &&
      typeof module.MODEL_VIEW_CONTRACT === "string"
      ? module
      : null;
  } catch {
    return null;
  }
}

export function loadCompactView(readDirectory = null) {
  try {
    let module;
    if (readDirectory) {
      const readRequire = createRequire(path.join(readDirectory, "package.json"));
      try {
        module = readRequire("@aikdna/kdna-read/compact-view");
      } catch {
        module = readRequire("./src/compact-view.js");
      }
    } else {
      module = defaultRequire("@aikdna/kdna-read/compact-view");
    }
    return typeof module.compactReadResult === "function" &&
      typeof module.projectAssetOverview === "function" &&
      typeof module.COMPACT_READ_CONTRACT === "string" &&
      typeof module.OVERVIEW_READ_CONTRACT === "string"
      ? module
      : null;
  } catch {
    return null;
  }
}

export function projectBody(modelView, value) {
  // A channel that is not a read envelope, a rejection and a no-body control
  // pass through the projection unchanged; the official function decides.
  return modelView.projectModelView(value, {
    view: "body",
    ...(typeof value?.envelope?.mode === "string" && value.envelope.mode
      ? { mode: value.envelope.mode }
      : {}),
  });
}
