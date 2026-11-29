import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioStatus } from "expo-audio";

export interface NowPlayingTrack {
  uri: string;
  name: string;
  noteId?: string;
}

interface NPState {
  track: NowPlayingTrack | null;
  playing: boolean;
  position: number;
  duration: number;
}

let state: NPState = { track: null, playing: false, position: 0, duration: 0 };
const subs = new Set<() => void>();
let player: AudioPlayer | null = null;
let modeConfigured = false;

function emit() { subs.forEach((fn) => fn()); }
function set(patch: Partial<NPState>) { state = { ...state, ...patch }; emit(); }

function ensureAudioMode() {
  if (modeConfigured) return;
  modeConfigured = true;
  setAudioModeAsync({
    playsInSilentMode: true,
    allowsRecording: false,
    shouldPlayInBackground: true,
    interruptionMode: "doNotMixPersistent",
  }).catch(() => {});
}

export const nowPlaying = {
  subscribe(fn: () => void) { subs.add(fn); return () => { subs.delete(fn); }; },
  get(): NPState { return state; },

  /** Play a track globally — survives navigation, note exits, and app backgrounding. */
  play(uri: string, name: string, noteId?: string) {
    ensureAudioMode();
    if (!player) {
      player = createAudioPlayer({ uri }, { keepAudioSessionActive: true });
      try { player.addListener("playbackStatusUpdate", (st: AudioStatus) => {
        set({ playing: !!st.playing, position: st.currentTime ?? 0, duration: st.duration ?? 0 });
        if (st.didJustFinish) set({ playing: false, position: 0 });
      }); } catch {}
    } else if (state.track?.uri !== uri) {
      player.replace({ uri });
    }
    set({ track: { uri, name, noteId } });
    try {
      player.setActiveForLockScreen(true, { title: name, artist: "Rama Notes" });
    } catch {}
    try { player.play(); } catch {}
    set({ playing: true });
  },

  pause() { try { player?.pause(); } catch {} set({ playing: false }); },
  resume() {
    ensureAudioMode();
    try { player?.play(); } catch {} set({ playing: true });
  },
  toggle() { if (state.playing) nowPlaying.pause(); else nowPlaying.resume(); },
  seek(sec: number) { void player?.seekTo(sec).catch(() => {}); },
  setRate(r: number) { try { (player as any)?.setPlaybackRate?.(r); } catch {} },

  stop() {
    try { player?.pause(); } catch {}
    try { player?.clearLockScreenControls(); } catch {}
    set({ track: null, playing: false, position: 0, duration: 0 });
  },
};
