import { describe, expect, it } from "vitest";
import { fileName } from "../src/lib/file-name.js";

describe("fileName", () => {
  it("keeps a plain file name", () => {
    expect(fileName("photo.png")).toBe("photo.png");
    expect(fileName("a b.txt")).toBe("a b.txt");
    expect(fileName("résumé.pdf")).toBe("résumé.pdf");
  });

  it("drops every directory of an untrusted name", () => {
    expect(fileName("../../etc/passwd")).toBe("passwd");
    expect(fileName("..\\..\\windows\\system32\\config")).toBe("config");
    expect(fileName("/tmp/upload.txt")).toBe("upload.txt");
    expect(fileName("C:\\users\\photo.jpg")).toBe("photo.jpg");
  });

  it("strips control characters and trailing dots and spaces", () => {
    expect(fileName("a\u0000b\u001f.txt")).toBe("ab.txt");
    expect(fileName("photo.png...")).toBe("photo.png");
    expect(fileName("name. . ")).toBe("name");
  });

  it("falls back to file when nothing is left", () => {
    expect(fileName("")).toBe("file");
    expect(fileName("..")).toBe("file");
    expect(fileName("/")).toBe("file");
    expect(fileName("\u007f")).toBe("file");
  });

  it("keeps at most 200 UTF-8 bytes", () => {
    expect(fileName("a".repeat(500))).toHaveLength(200);
    const truncated = fileName("é".repeat(150));
    expect(truncated).toHaveLength(100);
    expect(new TextEncoder().encode(truncated)).toHaveLength(200);
  });
});
