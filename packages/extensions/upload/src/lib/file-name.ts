const limit = 200;

function basename(name: string): string {
  return name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
}

function truncate(name: string): string {
  let bytes = 0;
  let end = 0;
  for (const character of name) {
    const point = character.codePointAt(0)!;
    if (point < 0x80) {
      bytes += 1;
    } else if (point < 0x800) {
      bytes += 2;
    } else if (point < 0x10000) {
      bytes += 3;
    } else {
      bytes += 4;
    }
    if (bytes > limit) {
      break;
    }
    end += character.length;
  }
  return name.slice(0, end);
}

/**
 * Reduces an untrusted file name to a plain file name: no directory, control
 * character or trailing dot and space, and at most 200 UTF-8 bytes. A name
 * with nothing left becomes `file`.
 */
/** The name without control characters, such as NUL, newlines and DEL. */
function printable(name: string): string {
  let text = "";
  for (const character of name) {
    const point = character.codePointAt(0)!;
    if (point > 0x1f && point !== 0x7f) {
      text += character;
    }
  }
  return text;
}

function trimTrailing(name: string): string {
  let end = name.length;
  while (end > 0 && /[\s.]/.test(name.charAt(end - 1))) {
    end--;
  }
  return name.slice(0, end);
}

export function fileName(name: string): string {
  const cleaned = trimTrailing(printable(basename(name).normalize("NFC")));
  return truncate(cleaned) || "file";
}
