// 구간 반복 엔진. 화면(DOM)은 건드리지 않고 show 값과 알림만 바꾼다.
// 유튜브는 이동할 때마다 제목과 버튼을 4~5초 띄운다. 그래서 멈췄다 트는 대신
// 구간보다 조금 앞에서부터 틀고, 그 사이에 3·2·1을 센다.
const LEAD = 0.3;     // 첫 박을 놓치지 않게 시작을 이만큼 앞당긴다
const RUNUP = 5;      // 구간 앞에서 미리 트는 시간(실제 시간 기준, 초)
const YT_ENDED = 0, YT_PLAYING = 1, YT_PAUSED = 2, YT_BUFFERING = 3;

class Looper {
  constructor(player, onChange) {
    this.p = player; this.onChange = onChange;
    this.seg = null; this.videoId = null; this.ready = true; this.rate = 1; this.count = 0;
    this.show = '';                 // '' | 'ready' | 3 | 2 | 1 | 'go'
    this.armed = false; this.movedAt = 0; this.counting = 0; this.timer = 0;
  }
  from() { return Math.max(0, this.seg[1] - LEAD); }
  end() {                           // 영상 맨 끝에 닿으면 추천 화면이 뜨므로 조금 앞에서 돌아간다
    const d = this.p.getDuration?.() || 0;
    return d ? Math.min(this.seg[2], d - 0.5) : this.seg[2];
  }
  // 앞에 3초 이상 여유가 없으면(영상 맨 앞 구간) 멈춘 채로 센다
  hasRunup() { return this.ready && this.from() >= 3 * this.rate; }
  entry() { return this.hasRunup() ? Math.max(0, this.from() - RUNUP * this.rate) : this.from(); }

  start(videoId, seg) {
    this.cancelCount();
    const loaded = this.videoId === videoId &&
      [YT_ENDED, YT_PLAYING, YT_PAUSED, YT_BUFFERING].includes(this.p.getPlayerState());
    this.videoId = videoId; this.seg = seg; this.count = 0;
    this.moved();
    if (loaded) { this.p.seekTo(this.entry(), true); this.p.playVideo(); }
    else this.p.loadVideoById({ videoId, startSeconds: this.entry() });
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 60);
  }
  // armed: 구간 안으로 돌아온 것을 확인한 뒤에만 다음 반복을 센다.
  // 휴대폰이 느려 그 순간을 놓쳤을 때를 위해, 이동 후 2초가 지나면 그냥 켠다.
  moved() { this.armed = false; this.movedAt = Date.now(); }
  tick() {
    if (!this.seg || this.counting || !this.p.getCurrentTime) return;
    const state = this.p.getPlayerState(), t = this.p.getCurrentTime();
    if (state !== YT_PLAYING && state !== YT_ENDED) return;
    if (!this.armed) {
      const inside = state === YT_PLAYING && t >= this.entry() - 1 && t < this.end() - 0.05;
      if (!inside && Date.now() - this.movedAt < 2000) return;
      this.armed = true;
    }
    if (state === YT_ENDED || t >= this.end()) return this.again();
    const left = (this.from() - t) / this.rate;
    this.say(!this.ready ? '' : left > 3 ? 'ready' : left > 0 ? Math.ceil(left)
      : left > -1 && (this.show === 1 || this.show === 'go') ? 'go' : '');
  }
  again() {
    this.count++; this.moved();
    if (!this.ready || this.hasRunup()) {
      this.p.seekTo(this.entry(), true); this.p.playVideo();
      this.say(this.ready ? 'ready' : '', true);
      return;
    }
    this.p.pauseVideo(); this.p.seekTo(this.entry(), true);
    let n = 3;
    const step = () => {
      if (!n) { this.counting = 0; this.moved(); this.p.playVideo(); this.say('go'); return; }
      this.say(n--, true); this.counting = setTimeout(step, 1000);
    };
    step();
  }
  say(v, force) { if (force || v !== this.show) { this.show = v; this.onChange(); } }
  cancelCount() { clearTimeout(this.counting); this.counting = 0; this.show = ''; }
  pause() { this.cancelCount(); this.p.pauseVideo(); this.onChange(); }
  resume() { this.p.playVideo(); }
  release() { this.cancelCount(); clearInterval(this.timer); this.seg = null; }  // 반복만 풀고 영상은 그대로
  stop() { this.release(); this.p.pauseVideo?.(); }
  cue(videoId) { this.release(); this.videoId = null; this.p.cueVideoById(videoId); }
  setRate(r) { this.rate = r; this.p.setPlaybackRate(r); }
}
