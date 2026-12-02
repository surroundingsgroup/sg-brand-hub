// Ranking proof for Footage Finder, no DB or NAS needed.
//
// Builds an in-memory index from real folder-name strings (the five known
// answers plus distractors) and asserts each of the five test queries ranks its
// expected project in the top results. Run: node scripts/footage-match-test.mjs
//
// Imports the SAME pure modules the live search uses, so a pass here means the
// live ranking ranks these the same way once the index is populated.

import { rankMatches } from "../lib/footage/match.ts";
import { buildSearchText } from "../lib/footage/parse.ts";

// [client, projectFolderName]
const FIXTURE = [
  ["World Cat", "World Cat 2025 DM & New Model Launch Content Created On 08.28.2025"],
  ["Allied Marine", "Allied Marine | 2026 Custom Line Saetta 120' Created On 05.07.2026"],
  ["Scout Boats", "Scout | 435 LXF Li-Ion and 288 Dorado Created On 04.01.2026"],
  ["Mystic Powerboats", "Mystic Powerboats | AOA M5200 X C4000 Created On 01.19.2026"],
  ["Mystic Powerboats", "C4000 and M5200"],
  ["Francisco Gonzalez", "Francisco Gonzalez | 126 San Lorenzo SD Professional Listing Content | December 2025 Created On 12.11.2025"],
  // Distractors so the ranking has to actually discriminate.
  ["World Cat", "World Cat 400DC Sea Trial Created On 03.02.2024"],
  ["Allied Marine", "Allied Marine | 2025 Ferretti 500 Walkthrough Created On 09.10.2025"],
  ["Scout Boats", "Scout | 530 LXF Miami Boat Show Created On 02.01.2026"],
  ["Nautical Ventures", "Nautical Ventures | Spring Open House Created On 04.15.2025"],
  ["AER Tampa", "AER Tampa | Office Headshots Created On 06.01.2025"],
  ["Mystic Powerboats", "Mystic Powerboats | C5000 Lake Test Created On 07.19.2026"],
  ["Pier 66", "Pier 66 | Marina Reopening Created On 11.11.2025"],
  ["Sanlorenzo Americas", "Sanlorenzo Americas | SL120 Yacht Tour Created On 05.20.2025"],
  // Common-word distractors: these are the junk that a loose matcher floats up
  // for "... content ... 2025" when the real target is not indexed/typed well.
  ["Alexa Abbate", "Alexa Abbate | Home Listing Style Content - Feb 2026 Created On 02.26.2026"],
  ["Arcadia 331", "Arcadia 331 | October Content Shoot Created On 10.14.2025"],
  ["Arcadia 331", "Arcadia 331 | December Content Shoot Created On 12.16.2025"],
];

const rows = FIXTURE.map(([client, project], i) => ({
  id: String(i),
  client,
  project,
  ...buildSearchText({ client, project }),
}));

// query -> a substring that must appear in the project folder of the top hit
const CASES = [
  ["World Cat 2025 DM", "World Cat 2025 DM & New Model Launch"],
  ["Custom Line Saetta 120", "Custom Line Saetta 120"],
  ["Scout 435", "435 LXF Li-Ion and 288 Dorado"],
  ["AOA Mystic C4000 M5200", "AOA M5200 X C4000"],
  ["Sanlorenzo Captain Francisco", "126 San Lorenzo SD Professional Listing"],
  // Half-sentence, real-world phrasing with filler ("pull … links from") and
  // common words ("content", "2025") — must still land on the Mystic project,
  // not the Alexa Abbate / Arcadia "content 2025" distractors.
  ["pull mystic 5200 content links from 2025", "AOA M5200 X C4000"],
  ["get me the world cat dealer meeting footage", "World Cat 2025 DM & New Model Launch"],
];

let failed = 0;
for (const [query, mustContain] of CASES) {
  const ranked = rankMatches(query, rows, 10);
  const topThree = ranked.slice(0, 3);
  const top = ranked[0];
  const hitInTop = topThree.some((r) => r.project.includes(mustContain));
  const isTop = top && top.project.includes(mustContain);
  const status = isTop ? "PASS (top)" : hitInTop ? "PASS (top 3)" : "FAIL";
  if (!hitInTop) failed++;
  console.log(`\n${status}  "${query}"`);
  ranked.slice(0, 3).forEach((r, i) => console.log(`   ${i + 1}. [${r.score.toFixed(3)}] ${r.client} / ${r.project}`));
  if (!hitInTop) console.log(`   expected a project containing: ${mustContain}`);
}

// The AOA Mystic case must also surface the older "C4000 and M5200" as a result.
const aoa = rankMatches("AOA Mystic C4000 M5200", rows, 10);
const hasOlder = aoa.some((r) => r.project === "C4000 and M5200");
console.log(`\n${hasOlder ? "PASS" : "FAIL"}  older "C4000 and M5200" also appears for the AOA query`);
if (!hasOlder) failed++;

// A query whose distinctive words match nothing in the index must return NO
// results, not a page of common-word junk ("content 2025").
const junk = rankMatches("pull the zelmont 9900 content links from 2025", rows, 10);
console.log(`\n${junk.length === 0 ? "PASS" : "FAIL"}  no-match query returns nothing (got ${junk.length})`);
if (junk.length !== 0) {
  failed++;
  junk.slice(0, 3).forEach((r, i) => console.log(`   ${i + 1}. [${r.score.toFixed(3)}] ${r.client} / ${r.project}`));
}

console.log(`\n${failed === 0 ? "ALL PASS" : failed + " FAILED"}`);
process.exit(failed === 0 ? 0 : 1);
