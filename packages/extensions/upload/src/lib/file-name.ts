const limit = 200;

function basename(name: string): string {
  return name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
}

function truncate(name: string): string {
  let bytes = 0;
  let end = 0;
  for (const character of name) {
    const point = character.codePointAt(0)!;
    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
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

export function fileName(name: string): string {
  const cleaned = printable(basename(name).normalize("NFC")).replace(/[\s.]+$/, "");
  return truncate(cleaned) || "file";
}
