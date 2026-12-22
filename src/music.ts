// Is Apple Music playing, and how fast? One osascript per poll, same shape as
// flexbar-apple-music. The `is running` guard matters: a bare `tell
// application "Music"` would launch Music every poll.

export const MUSIC_SCRIPT = `if application "Music" is running then
	tell application "Music"
		set pstate to (player state as text)
		if pstate is "playing" then return "playing|" & (bpm of current track)
		return pstate
	end tell
else
	return "notrunning"
end if`;

export type Music = { playing: boolean; bpm: number };

// ponytail: most tracks carry bpm 0 (untagged), so a playing track with no
// tempo gets a middling default rather than no pulse at all.
const DEFAULT_BPM = 110;

export function parseMusic(stdout: string): Music {
  const [state, bpm] = stdout.trim().split('|');
  if (state !== 'playing') return { playing: false, bpm: 0 };
  const n = Number(bpm);
  return { playing: true, bpm: n > 40 && n < 240 ? n : DEFAULT_BPM };
}
