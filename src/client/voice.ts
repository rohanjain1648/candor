/**
 * The spoken coach. A full-length photo is taken from two metres away, where the screen is
 * too small to read, so the coach says the one thing to fix next. It waits until advice has
 * been stable for a moment and never repeats itself in quick succession.
 */
export class VoiceCoach {
  enabled = false;
  private pending: { line: string; since: number } | null = null;
  private last: { line: string; at: number } | null = null;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.stop();
  }

  static supported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  /** Offer a line; it is spoken once it has been the advice for `settleMs`. */
  offer(line: string | null, now = performance.now(), settleMs = 700): void {
    if (!line) {
      this.pending = null;
      return;
    }
    if (this.pending?.line !== line) {
      this.pending = { line, since: now };
      return;
    }
    if (now - this.pending.since < settleMs) return;
    const repeatAfter = this.last?.line === line ? 6000 : 1800;
    if (this.last && now - this.last.at < repeatAfter) return;
    this.say(line, now);
  }

  /** Speak now, interrupting whatever is being said. */
  say(line: string, now = performance.now()): void {
    this.last = { line, at: now };
    if (!this.enabled || !VoiceCoach.supported()) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(line);
    utterance.rate = 1.02;
    utterance.pitch = 1;
    synth.speak(utterance);
  }

  stop(): void {
    this.pending = null;
    if (VoiceCoach.supported()) window.speechSynthesis.cancel();
  }
}
