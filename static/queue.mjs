const nameOrder = new Intl.Collator("ru", { numeric: true, sensitivity: "accent" });
const numericPatterns = {
  "first-number": /(\d+)/,
  "parenthesized-number": /\((\d+)\)/,
};

function compareNames(left, right) {
  const byName = nameOrder.compare(left.file.name, right.file.name);
  if (byName || left.file.name === right.file.name) return byName;
  return left.file.name < right.file.name ? -1 : 1;
}

export function sortEntries(queue, mode) {
  if (mode === "name") {
    queue.sort(compareNames);
  } else if (mode === "time") {
    queue.sort((left, right) => left.file.lastModified - right.file.lastModified || compareNames(left, right));
  } else {
    const numbers = new Map();
    for (const entry of queue) {
      const stem = entry.file.name.slice(0, entry.file.name.lastIndexOf("."));
      const match = stem.match(numericPatterns[mode]);
      numbers.set(entry, match ? BigInt(match[1]) : null);
    }
    queue.sort((left, right) => {
      const a = numbers.get(left);
      const b = numbers.get(right);
      if (a === b) return compareNames(left, right);
      if (a === null) return 1;
      if (b === null) return -1;
      return a < b ? -1 : 1;
    });
  }
}

export function moveVisibleEntry(queue, visibleEntries, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from === to ||
      from < 0 || from >= visibleEntries.length || to < 0 || to >= visibleEntries.length) {
    return false;
  }
  const reordered = [...visibleEntries];
  const [entry] = reordered.splice(from, 1);
  reordered.splice(to, 0, entry);
  const visible = new Set(visibleEntries);
  let next = 0;
  for (const [index, item] of queue.entries()) {
    if (visible.has(item)) queue[index] = reordered[next++];
  }
  return true;
}
