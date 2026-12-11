import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkPackageMetadata, checkReadmeLinks } from "../scripts/check-pack.js";

const serverDir = fileURLToPath(new URL("..", import.meta.url));

describe("npm package checks", () => {
  it("accepts the server package.json metadata", async () => {
    const pkg = JSON.parse(await readFile(join(serverDir, "package.json"), "utf8"));
    expect(checkPackageMetadata(pkg)).toEqual([]);
  });

  it("reports missing description, homepage, bugs or keywords", () => {
    const problems = checkPackageMetadata({});
    expect(problems).toEqual([
      "package.json is missing description",
      "package.json is missing an https:// homepage",
      "package.json is missing an https:// bugs URL",
      "package.json is missing keywords",
    ]);
  });

  it("accepts bugs as an object with an https URL and rejects empty keywords", () => {
    expect(
      checkPackageMetadata({
        description: "Test",
        homepage: "https://example.com/",
        bugs: { url: "https://example.com/issues" },
        keywords: ["media-server"],
      }),
    ).toEqual([]);

    expect(
      checkPackageMetadata({
        description: "Test",
        homepage: "https://example.com/",
        bugs: "https://example.com/issues",
        keywords: [],
      }),
    ).toEqual(["package.json is missing keywords"]);
  });

  it("accepts the server README.md with absolute image and page URLs", async () => {
    const readme = await readFile(join(serverDir, "README.md"), "utf8");
    expect(checkReadmeLinks(readme)).toEqual([]);
  });

  it("rejects relative image links in Markdown, HTML and reference definitions", () => {
    const markdown = [
      "![Home](website/assets/screens/tv-home.jpg)",
      '<img src="./logo.svg" alt="logo">',
      "![Ref][shot]",
      "[shot]: assets/shot.png",
      "[Guide](mac.html)",
    ].join("\n");

    expect(checkReadmeLinks(markdown)).toEqual([
      "README.md has a relative or non-HTTPS image link: website/assets/screens/tv-home.jpg",
      "README.md has a relative or non-HTTPS image link: ./logo.svg",
      "README.md has a relative link: mac.html",
      "README.md has a relative or non-HTTPS image link: assets/shot.png",
    ]);
  });

  it("ignores link-like syntax inside fenced or inline code", () => {
    const markdown = [
      "Run `![example](relative.png)` in a test.",
      "```md",
      "![shot](local/image.jpg)",
      "```",
    ].join("\n");

    expect(checkReadmeLinks(markdown)).toEqual([]);
  });
});
