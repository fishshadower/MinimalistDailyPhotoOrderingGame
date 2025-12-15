import fs from "fs";
import path from "path";

const root = process.cwd();
const imgDir = path.join(root, "img");
const outFile = path.join(imgDir, "images.json");

const exts = new Set([".jpg", ".jpeg", ".png", ".webp"]);

function isImage(file) {
  return exts.has(path.extname(file).toLowerCase());
}

function walk(dir) {
  const items = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const it of items) {
    if (it.name.startsWith(".")) continue;
    const full = path.join(dir, it.name);
    if (it.isDirectory()) {
      files.push(...walk(full));
    } else if (it.isFile() && isImage(it.name)) {
      files.push(full);
    }
  }
  return files;
}

function toWebPath(abs) {
  const rel = path.relative(root, abs).split(path.sep).join("/");
  return `./${rel}`;
}

if (!fs.existsSync(imgDir)) {
  console.error("❌ img/ folder not found");
  process.exit(1);
}

const files = walk(imgDir)
  .filter(f => path.basename(f).toLowerCase() !== "images.json")
  .map(toWebPath)
  .sort((a, b) => a.localeCompare(b, "en"));

fs.writeFileSync(outFile, JSON.stringify(files, null, 2) + "\n", "utf-8");
console.log(`✅ Generated img/images.json (${files.length} images)`);
