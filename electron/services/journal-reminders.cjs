// Stable daily jitter means polling and app restarts cannot reshuffle prompts.
const crypto = require('node:crypto');

function localDate(now) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function slots(date, count, salt) {
  const windows = count >= 3 ? [[9, 12], [13, 16], [17, 20]] : [[10, 14], [15, 20]];
  return windows.slice(0, Math.max(0, Math.min(3, count))).map(([start, end], index) => {
    const digest = crypto.createHash('sha256').update(`${salt}:${date}:${index}`).digest();
    return start * 60 + digest.readUInt32BE(0) % ((end - start) * 60);
  });
}
function dueSlot(now, times, fired = []) {
  const minute = now.getHours() * 60 + now.getMinutes();
  return times.findIndex((at, index) => !fired.includes(index) && minute >= at && minute < at + 10);
}
module.exports = { localDate, slots, dueSlot };
