#!/usr/bin/env node
'use strict';

const { readdirSync, readFileSync } = require('fs');
const path = require('path');

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parseAllSnapshots(dir) {
  const byDate = new Map();
  for (const file of readdirSync(dir).filter(f => f.endsWith('.ndjson')).sort()) {
    const records = readFileSync(path.join(dir, file), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => {
        const r = JSON.parse(line);
        return { polledAt: new Date(r.polledAt), date: r.date, slots: r.slots };
      })
      .sort((a, b) => a.polledAt - b.polledAt);
    if (records.length) byDate.set(records[0].date, records);
  }
  return byDate;
}

// When slots actually sold out: how many days before the round?
function reportSoldOutLeadTimes(allData) {
  console.log('\n=== SOLD-OUT LEAD TIMES BY DAY OF WEEK ===');
  const byDow = {};
  for (const [date, records] of allData) {
    // Find last poll that still had any slots
    let lastWithSlots = null;
    for (const r of records) {
      if (r.slots.length > 0) lastWithSlots = r;
    }
    if (!lastWithSlots) continue;

    // Parse golf date (MM-DD-YYYY)
    const [mm, dd, yyyy] = date.split('-').map(Number);
    const golfDate = new Date(yyyy, mm - 1, dd);
    const leadMs = golfDate - lastWithSlots.polledAt;
    if (leadMs < 0) continue; // already past

    const leadDays = leadMs / 86400000;
    const dow = DAYS[golfDate.getDay()];
    if (!byDow[dow]) byDow[dow] = [];
    byDow[dow].push(leadDays);
  }

  if (!Object.keys(byDow).length) {
    console.log('  (No sold-out events observed yet — need more data)');
    return;
  }

  const header = 'Day'.padEnd(12) + 'Samples'.padEnd(10) + 'Avg lead'.padEnd(12) + 'Min lead'.padEnd(12) + 'Max lead';
  console.log(header);
  console.log('-'.repeat(header.length));
  for (const dow of DAYS) {
    if (!byDow[dow]) continue;
    const vals = byDow[dow];
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const fmt = d => `${d.toFixed(1)}d`;
    console.log(dow.padEnd(12) + String(vals.length).padEnd(10) + fmt(avg).padEnd(12) + fmt(min).padEnd(12) + fmt(max));
  }
}

// Histogram of when NEW slots appear — reveals restocking patterns
function reportInventoryRestockByHour(allData) {
  console.log('\n=== NEW SLOT APPEARANCES BY HOUR (UTC) ===');
  const buckets = new Array(24).fill(0);

  for (const records of allData.values()) {
    for (let i = 1; i < records.length; i++) {
      const prev = new Set(records[i - 1].slots.map(s => s.time));
      const curr = records[i].slots.map(s => s.time);
      const newSlots = curr.filter(t => !prev.has(t));
      if (newSlots.length) {
        buckets[records[i].polledAt.getUTCHours()] += newSlots.length;
      }
    }
  }

  const max = Math.max(...buckets, 1);
  for (let h = 0; h < 24; h++) {
    const bar = '█'.repeat(Math.round((buckets[h] / max) * 40));
    console.log(`${String(h).padStart(2)}:00  ${bar} ${buckets[h]}`);
  }
}

// Full lifecycle for every observed tee time
function reportSlotLifecycle(allData) {
  console.log('\n=== SLOT LIFECYCLE (first seen → last seen) ===');
  const rows = [];

  for (const [date, records] of allData) {
    const firstSeen = new Map();
    const lastSeen = new Map();
    const minSpots = new Map();

    for (const r of records) {
      for (const s of r.slots) {
        const key = s.time;
        if (!firstSeen.has(key)) firstSeen.set(key, r.polledAt);
        lastSeen.set(key, r.polledAt);
        minSpots.set(key, Math.min(minSpots.get(key) ?? Infinity, s.available_spots));
      }
    }

    for (const [slotTime, first] of firstSeen) {
      const last = lastSeen.get(slotTime);
      const spanH = ((last - first) / 3600000).toFixed(1);
      rows.push({ date, slotTime, first: first.toISOString(), last: last.toISOString(), spanH, minSpots: minSpots.get(slotTime) });
    }
  }

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.slotTime.localeCompare(b.slotTime));

  const header = 'Date'.padEnd(14) + 'Tee time'.padEnd(28) + 'Span (h)'.padEnd(12) + 'Min spots'.padEnd(12) + 'Last seen';
  console.log(header);
  console.log('-'.repeat(header.length));
  for (const r of rows) {
    console.log(
      r.date.padEnd(14) +
      r.slotTime.padEnd(28) +
      r.spanH.padEnd(12) +
      String(r.minSpots).padEnd(12) +
      r.last
    );
  }
}

function main() {
  const dir = process.argv[2] || './snapshots';
  console.log(`Reading snapshots from: ${path.resolve(dir)}`);
  const allData = parseAllSnapshots(dir);
  console.log(`Loaded ${allData.size} golf date(s), ${[...allData.values()].reduce((n, r) => n + r.length, 0)} total poll records`);

  reportSoldOutLeadTimes(allData);
  reportInventoryRestockByHour(allData);
  reportSlotLifecycle(allData);
}

main();
