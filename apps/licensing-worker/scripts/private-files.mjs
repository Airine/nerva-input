import { closeSync, constants, fstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const checkout = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../.."));

function privatePath(file) {
  if (!file || !isAbsolute(file)) throw new Error("Use an absolute path outside the checkout.");
  const directory = realpathSync(dirname(file));
  if (directory === checkout || directory.startsWith(checkout + "/")) {
    throw new Error("Keep operational credentials outside the checkout.");
  }
  return join(directory, basename(file));
}

export function makeSecretDirectory(path) {
  const dir = privatePath(path);
  mkdirSync(dir, { mode: 0o700 });
  return dir;
}

export function writeSecret(file, data) {
  writeFileSync(privatePath(file), data + "\n", { flag: "wx", mode: 0o600, encoding: "utf8" });
}

export function readSecret(file) {
  const target = privatePath(file);
  const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || (info.mode & 0o077) || info.size > 4096 || info.uid !== process.getuid()) {
      throw new Error("Use a private, regular file (mode 0600).");
    }
    const value = readFileSync(fd, "utf8").trim();
    if (!value || /[\n\r\0]/.test(value)) throw new Error("Expected one non-empty line.");
    return value;
  } finally {
    closeSync(fd);
  }
}
