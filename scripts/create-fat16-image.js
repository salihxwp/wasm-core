import fs from "node:fs";
import path from "node:path";

const [mediaPath, outputPath] = process.argv.slice(2);
if (!mediaPath || !outputPath) {
  throw new Error("Usage: node create-fat16-image.js <media-directory> <output-image>");
}

const bytesPerSector = 512;
const partitionStart = 2048;
const partitionSectors = 32768;
const totalSectors = partitionStart + partitionSectors;
const rootEntryCount = 512;
const rootDirectorySectors = (rootEntryCount * 32) / bytesPerSector;
const reservedSectors = 1;
const fatCount = 2;
let fatSectors = 1;
let clusterCount = 0;

while (true) {
  clusterCount = partitionSectors - reservedSectors - fatCount * fatSectors - rootDirectorySectors;
  const requiredFatSectors = Math.ceil(((clusterCount + 2) * 2) / bytesPerSector);
  if (requiredFatSectors === fatSectors) break;
  fatSectors = requiredFatSectors;
}

if (clusterCount < 4085 || clusterCount > 65524) {
  throw new Error(`Invalid FAT16 data cluster count: ${clusterCount}`);
}

const root = readDirectory(mediaPath, "");
prepareDirectory(root);

let nextCluster = 2;
const allocated = [];
for (const node of walk(root)) {
  if (node === root || (node.type === "file" && node.size === 0)) continue;
  const clusterCountForNode = node.type === "directory"
    ? Math.max(1, Math.ceil((node.entries.length + 2) / 16))
    : Math.ceil(node.size / bytesPerSector);
  node.clusters = [];
  for (let index = 0; index < clusterCountForNode; index += 1) {
    if (nextCluster >= clusterCount + 2) {
      throw new Error("TinyCore extensions exceed the FAT16 image capacity.");
    }
    node.clusters.push(nextCluster++);
  }
  allocated.push(node);
}

const image = Buffer.alloc(totalSectors * bytesPerSector);
const partitionOffset = partitionStart * bytesPerSector;
writeMbr(image);
writeBootSector(image, partitionOffset);

const firstFatSector = reservedSectors;
const rootDirectorySector = reservedSectors + fatCount * fatSectors;
const firstDataSector = rootDirectorySector + rootDirectorySectors;
for (let copy = 0; copy < fatCount; copy += 1) {
  const fatOffset = partitionOffset + (firstFatSector + copy * fatSectors) * bytesPerSector;
  image.writeUInt16LE(0xfff8, fatOffset);
  image.writeUInt16LE(0xffff, fatOffset + 2);

  for (const node of allocated) {
    for (let index = 0; index < node.clusters.length; index += 1) {
      image.writeUInt16LE(
        node.clusters[index + 1] ?? 0xffff,
        fatOffset + node.clusters[index] * 2
      );
    }
  }
}

for (const node of allocated) {
  const firstCluster = node.clusters[0];
  if (node.type === "directory") {
    writeClusterData(node.clusters, entriesToBuffer(directoryEntries(node)));
  } else {
    const contents = fs.readFileSync(node.fullPath);
    if (contents.length !== node.size) throw new Error(`File changed while building image: ${node.name}`);
    writeClusterData(node.clusters, contents);
  }
}

const rootDirectoryEntries = directoryEntries(root);
const rootEntries = [
  ...rootDirectoryEntries,
  ...Array.from({ length: rootEntryCount - rootDirectoryEntries.length }, () => Buffer.alloc(32)),
];
const rootOffset = partitionOffset + rootDirectorySector * bytesPerSector;
entriesToBuffer(rootEntries).copy(image, rootOffset);
fs.writeFileSync(outputPath, image);
console.log(`Created FAT16 TinyCore extension disk: ${outputPath} (${image.length} bytes)`);

function readDirectory(directoryPath, name, parent = null) {
  const node = {
    type: "directory",
    name,
    parent,
    entries: [],
    children: [],
    fullPath: directoryPath,
  };
  for (const entry of fs.readdirSync(directoryPath, { withFileTypes: true })) {
    const fullPath = path.join(directoryPath, entry.name);
    node.children.push(entry.isDirectory()
      ? readDirectory(fullPath, entry.name, node)
      : {
          type: "file",
          name: entry.name,
          fullPath,
          size: fs.statSync(fullPath).size,
          parent: node,
        });
  }
  node.children.sort((left, right) => left.name.localeCompare(right.name));
  return node;
}

function prepareDirectory(directory) {
  const aliases = new Set();
  for (const child of directory.children) {
    child.shortName = makeShortName(child.name, aliases);
    const longEntries = child.name.toUpperCase() === shortNameText(child.shortName)
      ? []
      : longNameEntries(child.name, child.shortName).map((buffer) => ({ kind: "buffer", buffer }));
    directory.entries.push(...longEntries, { kind: "short", node: child });
    if (child.type === "directory") prepareDirectory(child);
  }
}

function* walk(node) {
  yield node;
  for (const child of node.children ?? []) {
    yield child;
    if (child.type === "directory") {
      for (const descendant of walkChildren(child)) yield descendant;
    }
  }
}

function* walkChildren(node) {
  for (const child of node.children) {
    yield child;
    if (child.type === "directory") {
      for (const descendant of walkChildren(child)) yield descendant;
    }
  }
}

function makeShortName(name, used) {
  const pieces = name.toUpperCase().split(".");
  const extension = pieces.length > 1 ? pieces.pop().replace(/[^A-Z0-9_$~!-]/g, "") : "";
  const base = pieces.join(".").replace(/[^A-Z0-9_$~!-]/g, "");
  const exact = base.length > 0 && base.length <= 8 && extension.length <= 3
    ? `${base.padEnd(8, " ")}${extension.padEnd(3, " ")}`
    : "";
  if (exact && !used.has(exact)) {
    used.add(exact);
    return exact;
  }

  for (let suffix = 1; suffix < 10_000; suffix += 1) {
    const tail = `~${suffix}`;
    const alias = `${base.slice(0, 8 - tail.length)}${tail}`.padEnd(8, " ")
      + extension.slice(0, 3).padEnd(3, " ");
    if (!used.has(alias)) {
      used.add(alias);
      return alias;
    }
  }
  throw new Error(`Unable to create a unique FAT short name for ${name}`);
}

function shortNameText(name) {
  const base = name.slice(0, 8).trimEnd();
  const extension = name.slice(8).trimEnd();
  return extension ? `${base}.${extension}` : base;
}

function longNameEntries(name, shortName) {
  const units = Array.from({ length: name.length }, (_, index) => name.charCodeAt(index));
  const count = Math.ceil(units.length / 13);
  const checksum = shortName.split("").reduce((value, character) => {
    const byte = character.charCodeAt(0);
    return (((value & 1) ? 0x80 : 0) + (value >> 1) + byte) & 0xff;
  }, 0);
  const entries = [];
  for (let order = count; order >= 1; order -= 1) {
    const entry = Buffer.alloc(32, 0xff);
    entry[0] = order | (order === count ? 0x40 : 0);
    entry[11] = 0x0f;
    entry[12] = 0;
    entry[13] = checksum;
    entry.writeUInt16LE(0, 26);
    const start = (order - 1) * 13;
    const chunk = units.slice(start, start + 13);
    if (chunk.length < 13) chunk.push(0);
    const offsets = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30];
    chunk.forEach((unit, index) => entry.writeUInt16LE(unit, offsets[index]));
    entries.push(entry);
  }
  return entries;
}

function shortEntry(node) {
  const entry = Buffer.alloc(32);
  Buffer.from(node.shortName, "ascii").copy(entry, 0);
  entry[11] = node.type === "directory" ? 0x10 : 0x20;
  entry.writeUInt16LE(0x21, 24);
  if (node.clusters?.length) entry.writeUInt16LE(node.clusters[0], 26);
  if (node.type === "file") entry.writeUInt32LE(node.size, 28);
  return entry;
}

function specialEntry(name, cluster) {
  const entry = Buffer.alloc(32);
  const alias = name === "." ? ".          " : "..         ";
  Buffer.from(alias, "ascii").copy(entry, 0);
  entry[11] = 0x10;
  entry.writeUInt16LE(0x21, 24);
  entry.writeUInt16LE(cluster, 26);
  return entry;
}

function entriesToBuffer(entries) {
  return Buffer.concat(entries);
}

function directoryEntries(directory) {
  const entries = directory === root
    ? []
    : [
        specialEntry(".", directory.clusters[0]),
        specialEntry("..", directory.parent === root ? 0 : directory.parent.clusters[0]),
      ];
  for (const entry of directory.entries) {
    entries.push(entry.kind === "buffer" ? entry.buffer : shortEntry(entry.node));
  }
  return entries;
}

function writeClusterData(clusters, contents) {
  const dataOffset = partitionOffset + firstDataSector * bytesPerSector;
  const padded = Buffer.alloc(clusters.length * bytesPerSector);
  contents.copy(padded);
  for (let index = 0; index < clusters.length; index += 1) {
    const offset = dataOffset + (clusters[index] - 2) * bytesPerSector;
    padded.copy(image, offset, index * bytesPerSector, (index + 1) * bytesPerSector);
  }
}

function writeMbr(buffer) {
  buffer[510] = 0x55;
  buffer[511] = 0xaa;
  const entryOffset = 446;
  buffer[entryOffset] = 0;
  buffer.fill(0xfe, entryOffset + 1, entryOffset + 4);
  buffer[entryOffset + 4] = 0x06;
  buffer.fill(0xfe, entryOffset + 5, entryOffset + 8);
  buffer.writeUInt32LE(partitionStart, entryOffset + 8);
  buffer.writeUInt32LE(partitionSectors, entryOffset + 12);
  buffer[partitionOffset + 510] = 0x55;
  buffer[partitionOffset + 511] = 0xaa;
}

function writeBootSector(buffer, offset) {
  buffer[offset] = 0xeb;
  buffer[offset + 1] = 0x3c;
  buffer[offset + 2] = 0x90;
  buffer.write("MSWIN4.1", offset + 3, 8, "ascii");
  buffer.writeUInt16LE(bytesPerSector, offset + 11);
  buffer[offset + 13] = 1;
  buffer.writeUInt16LE(reservedSectors, offset + 14);
  buffer[offset + 16] = fatCount;
  buffer.writeUInt16LE(rootEntryCount, offset + 17);
  buffer.writeUInt16LE(partitionSectors, offset + 19);
  buffer[offset + 21] = 0xf8;
  buffer.writeUInt16LE(fatSectors, offset + 22);
  buffer.writeUInt16LE(63, offset + 24);
  buffer.writeUInt16LE(255, offset + 26);
  buffer.writeUInt32LE(partitionStart, offset + 28);
  buffer.writeUInt32LE(0, offset + 32);
  buffer[offset + 36] = 0x80;
  buffer[offset + 38] = 0x29;
  buffer.writeUInt32LE(0x54434a57, offset + 39);
  buffer.write("TCJWM      ", offset + 43, 11, "ascii");
  buffer.write("FAT16   ", offset + 54, 8, "ascii");
  buffer[offset + 510] = 0x55;
  buffer[offset + 511] = 0xaa;
}
