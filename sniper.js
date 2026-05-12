const CONFIG = {
  FACILITY_ID: '21903',
  SCHEDULE_ID: '9285',
  TARGET_DATES: ['05-23-2026'],
  PLAYERS: 2,
  HOLES: 18,
  EARLIEST_TIME: '08:00',
  LATEST_TIME: '13:00',
  TELEGRAM_TOKEN: process.env.TELEGRAM_TOKEN,
  TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
};

function getDatesToCheck() {
  const dates = [];
  const today = new Date();
  for (let i = 1; i <= 14; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const day = d.getDay();
    if (day === 0 || day === 6) {
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const yyyy = d.getFullYear();
      dates.push(`${mm}-${dd}-${yyyy}`);
    }
  }
  return dates;
}

async function fetchTeeTimes(date) {
  const url = new URL('https://foreupsoftware.com/index.php/api/booking/times');
  url.searchParams.set('time', 'all');
  url.searchParams.set('date', date);
  url.searchParams.set('holes', CONFIG.HOLES);
  url.searchParams.set('players', CONFIG.PLAYERS);
  url.searchParams.set('schedule_id', CONFIG.SCHEDULE_ID);
  url.searchParams.append('schedule_ids[]', CONFIG.SCHEDULE_ID);
  url.searchParams.set('api_key', 'no_limits');
  url.searchParams.set('booking_class_id', CONFIG.FACILITY_ID);

  const res = await fetch(url.toString(), {
    headers: {
      'Referer': `https://foreupsoftware.com/index.php/booking/${CONFIG.FACILITY_ID}/${CONFIG.SCHEDULE_ID}`,
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    }
  });

  if (!res.ok) throw new Error(`HTTP ${res.status} for date ${date}`);
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

function getHHMM(timeStr) {
  // API returns "YYYY-MM-DD HH:MM" — extract just "HH:MM"
  return timeStr.includes(' ') ? timeStr.split(' ')[1] : timeStr;
}

function filterTimes(times) {
  return times.filter(slot => {
    const t = getHHMM(slot.time);
    return t >= CONFIG.EARLIEST_TIME && t <= CONFIG.LATEST_TIME && slot.available_spots >= CONFIG.PLAYERS;
  });
}

async function sendNotification(date, slots) {
  const lines = slots.map(s => `• ${getHHMM(s.time)} — ${s.available_spots} spots ($${s.green_fee + s.cart_fee}/pp)`).join('\n');
  const text = `⛳ *Tee Time Available — Rustic Canyon*\n${date}\n${lines}\n\n[Book now](https://foreupsoftware.com/index.php/booking/21903/9285)`;

  await fetch(`https://api.telegram.org/bot${CONFIG.TELEGRAM_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: CONFIG.TELEGRAM_CHAT_ID,
      text,
      parse_mode: 'Markdown',
    }),
  });

  console.log(`Notification sent for ${date}: ${slots.length} slot(s) found`);
}

async function main() {
  console.log(`Running tee time sniper — ${new Date().toISOString()}`);

  if (!CONFIG.TELEGRAM_TOKEN || !CONFIG.TELEGRAM_CHAT_ID) {
    console.error('Error: TELEGRAM_TOKEN and TELEGRAM_CHAT_ID environment variables must be set.');
    process.exit(1);
  }

  if (new Date() >= new Date('2026-05-24')) {
    console.log('Past target date 05-23-2026 — exiting.');
    process.exit(0);
  }

  for (const date of CONFIG.TARGET_DATES) {
    try {
      const times = await fetchTeeTimes(date);
      const matches = filterTimes(times);

      if (matches.length > 0) {
        console.log(`✅ Found ${matches.length} match(es) on ${date}`);
        await sendNotification(date, matches);
      } else {
        console.log(`❌ No matches on ${date}`);
      }

      await new Promise(r => setTimeout(r, 1500));

    } catch (err) {
      console.error(`Error checking ${date}:`, err.message);
    }
  }
}

main();
