// Level and trim a generated clip so every voice plays at about the same loudness.
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function duration(file) {
  const probe = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number(Number(probe.stdout).toFixed(2));
}

/** Trim silence, bring to a common level, and return the duration in seconds. */
export async function master(mp3, out) {
  const tmp = out + '.in.mp3';
  fs.writeFileSync(tmp, mp3);
  const trim = 'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.06,areverse,silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.12,areverse';
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-i', tmp, '-af', `${trim},volumedetect`, '-f', 'null', '-']);
  const mean = Number(stderr.match(/mean_volume: (-?[\d.]+) dB/)[1]);
  const peak = Number(stderr.match(/max_volume: (-?[\d.]+) dB/)[1]);
  const gain = Math.min(-19 - mean, -1 - peak);
  await run('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-af', `${trim},volume=${gain.toFixed(1)}dB`, '-ac', '1', '-ar', '24000', '-b:a', '48k', out]);
  fs.rmSync(tmp);
  return duration(out);
}
